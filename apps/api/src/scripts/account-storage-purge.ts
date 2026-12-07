/** One Artifact as the account purge sees it. */
export interface AccountArtifact {
  id: string;
  type: string;
  /** Whether it is in Trash (`deletedAt` set). */
  deleted: boolean;
  purged: boolean;
  /** The bytes its versions count against storage. */
  bytes: number;
}

export interface AccountSeriesCounts {
  series: number;
  memoryEntries: number;
}

/** What the account purge needs, narrowed so it runs without Nest. */
export interface AccountPurgeStore {
  /** The user with this id or email, if there is one. */
  findUserId(idOrEmail: string): Promise<string | undefined>;
  /** Every Artifact of the user, live, in Trash and purged. */
  listArtifacts(userId: string): Promise<AccountArtifact[]>;
  /** How many objects sit under the Artifact's prefix. */
  countObjects(artifactId: string): Promise<number>;
  /** `ArtifactPurgeService.purge`, limited to the user's own Artifact. */
  purge(userId: string, artifactId: string): Promise<void>;
  /** Deletes whatever is still under a purged Artifact's prefix. */
  deleteObjects(artifactId: string): Promise<void>;
  usedBytes(userId: string): Promise<number>;
  resetCounter(userId: string): Promise<void>;
  countSeries(userId: string): Promise<AccountSeriesCounts>;
  /** Deletes the user's Series and Memory Entries. */
  deleteSeries(userId: string): Promise<void>;
}

export interface AccountPurgeResult extends AccountSeriesCounts {
  applied: boolean;
  artifacts: number;
  objects: number;
  /** Artifacts that could not be purged; the counter is then left alone. */
  failedArtifactIds: string[];
}

export interface AccountPurgeArgs {
  user: string;
  apply: boolean;
}

export const ACCOUNT_PURGE_USAGE =
  'Usage: bun run db:purge:account-storage -- --user <id or email> [--apply]';

/**
 * Parses the script's arguments. Anything unknown throws, so a mistyped flag
 * can never change what is deleted.
 */
export function parseAccountPurgeArgs(args: string[]): AccountPurgeArgs {
  let user: string | undefined;
  let apply = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--apply') {
      apply = true;
    } else if (arg === '--user' && user === undefined) {
      i += 1;
      user = args[i];
    } else {
      throw new Error(`Unknown argument: ${arg}\n${ACCOUNT_PURGE_USAGE}`);
    }
  }
  if (!user || user.startsWith('--')) {
    throw new Error(`--user is required\n${ACCOUNT_PURGE_USAGE}`);
  }
  return { user, apply };
}

/**
 * For a manual account-deletion request (docs/storage-quotas.md): permanently
 * deletes the stored objects of every Artifact of one user, with no Trash
 * window, tombstones their versions, and zeroes the storage counter. It also
 * deletes the user's Series and Memory Entries. Without `apply` it only
 * reports. Safe to repeat.
 *
 * It does not delete the user or any other record.
 */
export async function purgeAccountStorage(
  store: AccountPurgeStore,
  args: AccountPurgeArgs,
  log: (message: string) => void = () => undefined,
): Promise<AccountPurgeResult> {
  const userId = await store.findUserId(args.user);
  if (!userId) {
    throw new Error(`No user matches "${args.user}"`);
  }
  const artifacts = await store.listArtifacts(userId);
  const result: AccountPurgeResult = {
    applied: args.apply,
    artifacts: artifacts.length,
    objects: 0,
    failedArtifactIds: [],
    ...(await store.countSeries(userId)),
  };
  log(`Mode: ${args.apply ? 'APPLY' : 'DRY RUN'}`);
  log(
    `User ${userId}: ${artifacts.length} artifact(s), storage counter ${await store.usedBytes(userId)} bytes`,
  );

  for (const artifact of artifacts) {
    try {
      const objects = await store.countObjects(artifact.id);
      result.objects += objects;
      const state = artifact.purged
        ? 'purged'
        : artifact.deleted
          ? 'in Trash'
          : 'live';
      log(
        `artifact ${artifact.id} ${artifact.type} (${state}): ${objects} object(s), ${artifact.bytes} counted bytes`,
      );
      if (!args.apply) continue;
      if (!artifact.purged) {
        await store.purge(userId, artifact.id);
      }
      // A purged Artifact, or a run that wrote while this one was purged.
      await store.deleteObjects(artifact.id);
    } catch (error: unknown) {
      result.failedArtifactIds.push(artifact.id);
      log(
        `artifact ${artifact.id}: failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  if (args.apply && result.failedArtifactIds.length === 0) {
    await store.resetCounter(userId);
    log('Storage counter set to 0');
  }
  // Whether or not every Artifact was purged: the two do not depend on each
  // other.
  if (args.apply) await store.deleteSeries(userId);
  log(
    `${result.series} Series, ${result.memoryEntries} Memory Entries ${args.apply ? 'deleted' : 'to delete'}`,
  );
  log(
    `${result.artifacts} artifact(s), ${result.objects} object(s) ${args.apply ? 'processed' : 'to delete'}, ${result.failedArtifactIds.length} failed`,
  );
  return result;
}
