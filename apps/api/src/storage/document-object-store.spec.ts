import { createHash } from 'node:crypto';
import { createDocumentObjectStore } from './document-object-store';

const HTML_MIME_TYPE = 'text/html; charset=utf-8';
const HTML = `<!doctype html><html><body>${'<p>Swipe through.</p>'.repeat(200)}</body></html>`;
const sha256 = (body: Buffer | string) =>
  createHash('sha256').update(body).digest('hex');

const makeStore = () => {
  const objects = new Map<string, Buffer>();
  const raw = {
    upload: jest.fn((key: string, body: Buffer) => {
      objects.set(key, body);
      return Promise.resolve();
    }),
    find: jest.fn((key: string) => Promise.resolve(objects.get(key) ?? null)),
  };
  return { store: createDocumentObjectStore(raw), raw, objects };
};

describe('createDocumentObjectStore', () => {
  describe('put', () => {
    it('should store HTML gzipped with Content-Encoding and resolve to the compressed size', async () => {
      const { store, raw, objects } = makeStore();

      const size = await store.put(
        'a/1/source.html',
        Buffer.from(HTML),
        HTML_MIME_TYPE,
      );

      const stored = objects.get('a/1/source.html')!;
      expect(stored.subarray(0, 2)).toEqual(Buffer.from([0x1f, 0x8b]));
      expect(size).toBe(stored.length);
      expect(size).toBeLessThan(Buffer.byteLength(HTML));
      expect(raw.upload).toHaveBeenCalledWith(
        'a/1/source.html',
        stored,
        HTML_MIME_TYPE,
        { contentEncoding: 'gzip' },
      );
    });

    it('should store a PDF as written', async () => {
      const { store, raw } = makeStore();
      const pdf = Buffer.from('%PDF-1.7 ...');

      await expect(
        store.put('a/1/document.pdf', pdf, 'application/pdf'),
      ).resolves.toBe(pdf.length);
      expect(raw.upload).toHaveBeenCalledWith(
        'a/1/document.pdf',
        pdf,
        'application/pdf',
        {},
      );
    });
  });

  describe('get', () => {
    it('should return the exact bytes written, so the frozen sha256 still matches', async () => {
      const { store } = makeStore();
      await store.put('a/1/candidate.html', Buffer.from(HTML), HTML_MIME_TYPE);

      const body = await store.get('a/1/candidate.html');

      expect(body!.toString('utf8')).toBe(HTML);
      expect(sha256(body!)).toBe(sha256(HTML));
    });

    it('should read an object stored uncompressed before gzip unchanged', async () => {
      const { store, objects } = makeStore();
      objects.set('a/1/candidate.html', Buffer.from(HTML));

      await expect(store.get('a/1/candidate.html')).resolves.toEqual(
        Buffer.from(HTML),
      );
    });

    it('should resolve null when the object does not exist', async () => {
      const { store } = makeStore();

      await expect(store.get('a/9/candidate.html')).resolves.toBeNull();
    });
  });
});
