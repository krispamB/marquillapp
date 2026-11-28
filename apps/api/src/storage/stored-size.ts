/** One stored object's size; `StoredObject` without the schema import. */
interface SizedObject {
  sizeBytes: number;
}

/** The total a version counts: the sum of its stored objects' sizes. */
export const sumSizes = (objects: readonly SizedObject[]): number =>
  objects.reduce((total, { sizeBytes }) => total + sizeBytes, 0);
