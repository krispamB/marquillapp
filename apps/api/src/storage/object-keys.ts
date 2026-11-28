import type { Types } from 'mongoose';

const OBJECT_ID = /^[0-9a-f]{24}$/i;

/**
 * Every object of an Artifact lives under this prefix
 * (`artifacts/{id}/{version}/…`). The trailing slash keeps one Artifact's
 * prefix from matching another's. Anything but an ObjectId throws, so a bad id
 * can never widen a listing to other Artifacts.
 */
export function artifactObjectPrefix(
  artifactId: Types.ObjectId | string,
): string {
  const id = String(artifactId);
  if (!OBJECT_ID.test(id)) {
    throw new Error(`Refusing to build an R2 prefix from artifact id "${id}"`);
  }
  return `artifacts/${id}/`;
}

/** Every object of one version; the trailing slash keeps v1 apart from v10. */
export function versionObjectPrefix(
  artifactId: Types.ObjectId | string,
  version: number,
): string {
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new Error(`Refusing to build an R2 prefix from version "${version}"`);
  }
  return `${artifactObjectPrefix(artifactId)}${version}/`;
}
