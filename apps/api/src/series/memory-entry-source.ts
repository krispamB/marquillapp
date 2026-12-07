import { parse, type DefaultTreeAdapterMap } from 'parse5';
import type { DocumentContent, PollContent } from '../artifact/schemas';
import {
  Artifact,
  ArtifactType,
  VersionStatus,
} from '../database/schemas/artifact.schema';
import type { StoredMemoryEntry } from '../database/schemas/memory-entry.schema';
import { Post, PostStatus } from '../database/schemas/post.schema';
import type { DocumentObjectStore } from '../workflow/engine/workflow.types';

type SourceArtifact = Pick<Artifact, '_id' | 'type' | 'versions'>;
type SourcePost = Pick<Post, '_id' | 'status' | 'artifacts' | 'media'>;

interface MemoryEntryInput {
  lines: (string | undefined)[];
  candidateKey?: string;
}

/** The version pinned at the first publish, independent of the Current Version. */
export function memoryEntryInput(
  entry: StoredMemoryEntry,
  artifact?: SourceArtifact | null,
  post?: SourcePost | null,
): MemoryEntryInput | undefined {
  if (entry.pasted) {
    return entry.pasted.text?.trim()
      ? { lines: [entry.pasted.text] }
      : undefined;
  }
  if (
    !entry.source ||
    !artifact ||
    !post ||
    !entry.source.post.equals(post._id) ||
    post.status !== PostStatus.PUBLISHED ||
    !post.artifacts.some(
      (pin) =>
        pin.artifact.equals(artifact._id) &&
        pin.version === entry.source?.version,
    )
  )
    return;

  const version = artifact.versions.find(
    (version) => version.version === entry.source?.version,
  );
  if (
    !version?.content ||
    version.contentDeletedAt ||
    version.status !== VersionStatus.READY
  )
    return;

  const commentary =
    typeof version.content.commentary === 'string'
      ? version.content.commentary
      : undefined;
  switch (artifact.type) {
    case ArtifactType.POST: {
      const lines = [
        commentary,
        ...(post.media ?? []).flatMap(({ altText, title }) => [altText, title]),
      ];
      return lines.some((line) => line?.trim()) ? { lines } : undefined;
    }
    case ArtifactType.POLL: {
      const { poll } = version.content as unknown as PollContent;
      if (poll?.question && poll.options?.length)
        return { lines: [commentary, poll.question, ...poll.options] };
      return;
    }
    case ArtifactType.DOCUMENT: {
      const candidateKey = (version.content as unknown as DocumentContent)
        .document?.candidateKey;
      if (candidateKey) return { lines: [commentary], candidateKey };
      return;
    }
  }
}

type Node = DefaultTreeAdapterMap['node'];

function visibleText(node: Node): string {
  if ('value' in node) return node.value;
  if ('tagName' in node && ['style', 'script'].includes(node.tagName))
    return '';
  if (!('childNodes' in node)) return '';
  const text = node.childNodes.map(visibleText).join('');
  return 'tagName' in node &&
    /^(?:section|div|p|h[1-6]|li|ul|ol|blockquote|br|hr|tr|td|th)$/.test(
      node.tagName,
    )
    ? ` ${text} `
    : text;
}

function slideText(node: Node): string[] {
  if (
    'tagName' in node &&
    node.tagName === 'section' &&
    node.attrs.some(
      ({ name, value }) =>
        name === 'class' && value.split(/\s+/).includes('page'),
    )
  ) {
    return [visibleText(node).replace(/\s+/g, ' ').trim()];
  }
  return 'childNodes' in node ? node.childNodes.flatMap(slideText) : [];
}

export async function readMemoryEntryText(
  input: MemoryEntryInput | undefined,
  objects: Pick<DocumentObjectStore, 'get'>,
): Promise<string | undefined> {
  if (!input) return;
  const lines = [...input.lines];
  if (input.candidateKey) {
    const html = await objects.get(input.candidateKey);
    if (!html) return;
    lines.push(...slideText(parse(html.toString('utf8'))));
  }
  return lines.flatMap((line) => line?.trim() || []).join('\n\n') || undefined;
}
