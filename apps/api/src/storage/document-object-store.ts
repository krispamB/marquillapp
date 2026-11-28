import { gunzipSync, gzipSync } from 'node:zlib';
import type { DocumentObjectStore } from '../workflow/engine/workflow.types';

/** The first two bytes of every gzip stream (RFC 1952). */
const GZIP_MAGIC = [0x1f, 0x8b] as const;

/** Only HTML is worth compressing; the PDF and PNG already are. */
const isHtml = (contentType: string): boolean =>
  contentType.toLowerCase().startsWith('text/html');

/** What a body looks like in the store. */
export interface EncodedObject {
  body: Buffer;
  contentEncoding?: 'gzip';
}

/** HTML is stored gzipped; anything else as written. */
export function encodeDocumentObject(
  body: Buffer,
  contentType: string,
): EncodedObject {
  if (!isHtml(contentType)) return { body };
  return { body: gzipSync(body), contentEncoding: 'gzip' };
}

/**
 * The bytes a caller wrote, from what the store returned: a gzip stream is
 * inflated, anything else is returned as is. HTML cannot start with `0x1f`,
 * so an object stored before compression (or one an intermediary already
 * inflated) reads unchanged, and nothing else depends on the stored headers.
 */
export function decodeDocumentObject(stored: Buffer): Buffer {
  const gzipped =
    stored.length >= 2 &&
    stored[0] === GZIP_MAGIC[0] &&
    stored[1] === GZIP_MAGIC[1];
  return gzipped ? gunzipSync(stored) : stored;
}

/** The raw object store the document store wraps. */
export interface RawObjectStore {
  upload(
    key: string,
    body: Buffer,
    contentType: string,
    options: { contentEncoding?: string },
  ): Promise<unknown>;
  find(key: string): Promise<Buffer | null>;
}

/**
 * The worker's `DocumentObjectStore`: HTML is gzipped on the way in and
 * inflated on the way out, so steps only ever see what they wrote. `put`
 * resolves to the stored (compressed) size, which is what storage counts.
 */
export function createDocumentObjectStore(
  raw: RawObjectStore,
): DocumentObjectStore {
  return {
    put: async (key, body, contentType) => {
      const encoded = encodeDocumentObject(body, contentType);
      await raw.upload(key, encoded.body, contentType, {
        ...(encoded.contentEncoding
          ? { contentEncoding: encoded.contentEncoding }
          : {}),
      });
      return encoded.body.length;
    },
    get: async (key) => {
      const stored = await raw.find(key);
      return stored === null ? null : decodeDocumentObject(stored);
    },
  };
}
