jest.mock('@aws-sdk/client-s3', () => ({
  __esModule: true,
  S3Client: jest.fn(),
  PutObjectCommand: jest.fn(),
  DeleteObjectCommand: jest.fn(),
  DeleteObjectsCommand: jest.fn(),
  GetObjectCommand: jest.fn(),
  HeadObjectCommand: jest.fn(),
  ListObjectsV2Command: jest.fn(),
}));

jest.mock('@aws-sdk/s3-request-presigner', () => ({
  __esModule: true,
  getSignedUrl: jest.fn(),
}));

import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';
import { getSignedUrl as awsGetSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  uploadFile,
  getFile,
  findFile,
  deleteFile,
  deleteFiles,
  listFiles,
  getSignedUrl,
  getSignedUploadUrl,
  headFile,
  __resetClient,
} from './s3.client';

const ACCOUNT_ID = 'test-account-id';
const BUCKET = 'test-bucket';

const setFullEnv = () => {
  process.env.R2_ACCOUNT_ID = ACCOUNT_ID;
  process.env.R2_BUCKET_NAME = BUCKET;
  process.env.R2_ACCESS_KEY_ID = 'test-access-key';
  process.env.R2_SECRET_ACCESS_KEY = 'test-secret-key';
};

const mockSend = jest.fn();
(S3Client as jest.Mock).mockImplementation(() => ({ send: mockSend }));

describe('S3 client', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    __resetClient();
    setFullEnv();
    mockSend.mockResolvedValue({ $metadata: { httpStatusCode: 200 } });
  });

  afterEach(() => {
    delete process.env.R2_ACCOUNT_ID;
    delete process.env.R2_BUCKET_NAME;
    delete process.env.R2_ACCESS_KEY_ID;
    delete process.env.R2_SECRET_ACCESS_KEY;
    delete process.env.R2_ENDPOINT;
  });

  describe('R2 configuration (R2_ENDPOINT unset)', () => {
    it('should build the S3Client against the account R2 endpoint with region auto when R2_ENDPOINT is unset', async () => {
      await deleteFile('k');
      expect(S3Client).toHaveBeenCalledWith({
        region: 'auto',
        endpoint: `https://${ACCOUNT_ID}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: 'test-access-key',
          secretAccessKey: 'test-secret-key',
        },
      });
    });

    it('should use the account R2 URL from uploadFile when R2_ENDPOINT is empty', async () => {
      process.env.R2_ENDPOINT = '';
      const url = await uploadFile('k.pdf', Buffer.from(''), 'application/pdf');
      expect(url).toBe(
        `https://${BUCKET}.${ACCOUNT_ID}.r2.cloudflarestorage.com/k.pdf`,
      );
    });
  });

  describe('S3-compatible endpoint (R2_ENDPOINT set)', () => {
    beforeEach(() => {
      process.env.R2_ENDPOINT = 'http://localhost:9000';
      delete process.env.R2_ACCOUNT_ID;
    });

    it('should skip R2_ACCOUNT_ID and use path-style addressing when R2_ENDPOINT is set', async () => {
      await expect(deleteFile('k')).resolves.toBeUndefined();
      expect(S3Client).toHaveBeenCalledWith({
        region: 'us-east-1',
        endpoint: 'http://localhost:9000',
        forcePathStyle: true,
        credentials: {
          accessKeyId: 'test-access-key',
          secretAccessKey: 'test-secret-key',
        },
      });
    });

    it('should reject a missing bucket when R2_ENDPOINT is set', async () => {
      delete process.env.R2_BUCKET_NAME;
      await expect(deleteFile('k')).rejects.toThrow(
        'R2 storage is not configured. Missing env vars: R2_BUCKET_NAME',
      );
    });

    it('should return a path-style URL from uploadFile when R2_ENDPOINT is set', async () => {
      const url = await uploadFile(
        'a/b.pdf',
        Buffer.from(''),
        'application/pdf',
      );
      expect(url).toBe(`http://localhost:9000/${BUCKET}/a/b.pdf`);
    });

    it('should omit the double slash from the uploadFile URL when R2_ENDPOINT ends with a slash', async () => {
      process.env.R2_ENDPOINT = 'http://localhost:9000/';
      const url = await uploadFile(
        'a/b.pdf',
        Buffer.from(''),
        'application/pdf',
      );
      expect(url).toBe(`http://localhost:9000/${BUCKET}/a/b.pdf`);
    });
  });

  describe('uploadFile', () => {
    it('should send PutObjectCommand with correct params', async () => {
      const key = 'invoices/file.pdf';
      const body = Buffer.from('pdf-content');
      const mimeType = 'application/pdf';

      await uploadFile(key, body, mimeType);

      expect(PutObjectCommand).toHaveBeenCalledWith({
        Bucket: BUCKET,
        Key: key,
        Body: body,
        ContentType: mimeType,
      });
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it('should return the public R2 URL for the uploaded file', async () => {
      const key = 'invoices/file.pdf';
      const url = await uploadFile(key, Buffer.from(''), 'application/pdf');
      expect(url).toBe(
        `https://${BUCKET}.${ACCOUNT_ID}.r2.cloudflarestorage.com/${key}`,
      );
    });

    it('should throw when PutObject returns a non-200 status', async () => {
      mockSend.mockResolvedValueOnce({ $metadata: { httpStatusCode: 403 } });
      await expect(
        uploadFile('key', Buffer.from(''), 'application/pdf'),
      ).rejects.toThrow('R2 upload failed: HTTP 403 for key "key"');
    });

    it('should throw with a clear message when R2_BUCKET_NAME is missing', async () => {
      delete process.env.R2_BUCKET_NAME;
      await expect(
        uploadFile('key', Buffer.from(''), 'text/plain'),
      ).rejects.toThrow(
        'R2 storage is not configured. Missing env vars: R2_BUCKET_NAME',
      );
    });

    it('should throw listing all missing env vars', async () => {
      delete process.env.R2_ACCOUNT_ID;
      delete process.env.R2_ACCESS_KEY_ID;
      await expect(
        uploadFile('key', Buffer.from(''), 'text/plain'),
      ).rejects.toThrow('Missing env vars: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID');
    });

    it('should propagate errors from the S3 send call', async () => {
      mockSend.mockRejectedValueOnce(new Error('upload failed'));
      await expect(
        uploadFile('key', Buffer.from(''), 'text/plain'),
      ).rejects.toThrow('upload failed');
    });
  });

  describe('getFile', () => {
    it('should send GetObjectCommand and return the object body as a Buffer', async () => {
      const key = 'media-uploads/post1/media-1';
      mockSend.mockResolvedValueOnce({
        Body: {
          transformToByteArray: jest
            .fn()
            .mockResolvedValue(new Uint8Array([1, 2, 3])),
        },
      });

      const result = await getFile(key);

      expect(GetObjectCommand).toHaveBeenCalledWith({
        Bucket: BUCKET,
        Key: key,
      });
      expect(result).toEqual(Buffer.from([1, 2, 3]));
    });

    it('should throw when the object has no body', async () => {
      mockSend.mockResolvedValueOnce({ Body: undefined });
      await expect(getFile('some/key')).rejects.toThrow(
        'R2 object "some/key" has no body',
      );
    });

    it('should propagate errors from the S3 send call', async () => {
      mockSend.mockRejectedValueOnce(new Error('get failed'));
      await expect(getFile('some/key')).rejects.toThrow('get failed');
    });
  });

  describe('listFiles', () => {
    it('should send ListObjectsV2Command with the prefix and return the keys', async () => {
      mockSend.mockResolvedValueOnce({
        Contents: [
          { Key: 'artifacts/a/1/document.pdf' },
          { Key: 'artifacts/a/1/cover.png' },
        ],
        IsTruncated: false,
      });

      const keys = await listFiles('artifacts/a/');

      expect(ListObjectsV2Command).toHaveBeenCalledWith({
        Bucket: BUCKET,
        Prefix: 'artifacts/a/',
        ContinuationToken: undefined,
      });
      expect(keys).toEqual([
        'artifacts/a/1/document.pdf',
        'artifacts/a/1/cover.png',
      ]);
    });

    it('should follow continuation tokens until the listing is complete', async () => {
      mockSend
        .mockResolvedValueOnce({
          Contents: [{ Key: 'p/1' }],
          IsTruncated: true,
          NextContinuationToken: 'token-1',
        })
        .mockResolvedValueOnce({
          Contents: [{ Key: 'p/2' }],
          IsTruncated: false,
        });

      await expect(listFiles('p/')).resolves.toEqual(['p/1', 'p/2']);

      expect(ListObjectsV2Command).toHaveBeenNthCalledWith(2, {
        Bucket: BUCKET,
        Prefix: 'p/',
        ContinuationToken: 'token-1',
      });
    });

    it('should return an empty list when nothing matches', async () => {
      mockSend.mockResolvedValueOnce({ IsTruncated: false });
      await expect(listFiles('none/')).resolves.toEqual([]);
    });

    it('should refuse an empty prefix, which would list the whole bucket', async () => {
      await expect(listFiles('')).rejects.toThrow('non-empty prefix');
      expect(mockSend).not.toHaveBeenCalled();
    });

    it('should throw with a clear message when env vars are missing', async () => {
      delete process.env.R2_ACCOUNT_ID;
      await expect(listFiles('p/')).rejects.toThrow(
        'R2 storage is not configured. Missing env vars: R2_ACCOUNT_ID',
      );
    });
  });

  describe('deleteFiles', () => {
    it('should return immediately without calling S3 when keys array is empty', async () => {
      await deleteFiles([]);
      expect(mockSend).not.toHaveBeenCalled();
      expect(DeleteObjectsCommand).not.toHaveBeenCalled();
    });

    it('should send DeleteObjectsCommand with correct params for keys', async () => {
      const keys = ['artifacts/a/1/document.pdf', 'artifacts/a/2/document.pdf'];
      await deleteFiles(keys);

      expect(DeleteObjectsCommand).toHaveBeenCalledWith({
        Bucket: BUCKET,
        Delete: {
          Objects: [{ Key: keys[0] }, { Key: keys[1] }],
          Quiet: true,
        },
      });
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it('should chunk into batches of 1000 when keys exceed 1000', async () => {
      const keys = Array.from(
        { length: 1500 },
        (_, i) => 'artifacts/key-' + i + '.pdf',
      );
      await deleteFiles(keys);

      expect(DeleteObjectsCommand).toHaveBeenCalledTimes(2);
      expect(DeleteObjectsCommand).toHaveBeenNthCalledWith(1, {
        Bucket: BUCKET,
        Delete: {
          Objects: keys.slice(0, 1000).map((Key) => ({ Key })),
          Quiet: true,
        },
      });
      expect(DeleteObjectsCommand).toHaveBeenNthCalledWith(2, {
        Bucket: BUCKET,
        Delete: {
          Objects: keys.slice(1000).map((Key) => ({ Key })),
          Quiet: true,
        },
      });
      expect(mockSend).toHaveBeenCalledTimes(2);
    });

    it('should throw with a clear message when env vars are missing', async () => {
      delete process.env.R2_ACCOUNT_ID;
      await expect(deleteFiles(['some/key'])).rejects.toThrow(
        'R2 storage is not configured. Missing env vars: R2_ACCOUNT_ID',
      );
    });

    it('should throw when R2 reports a per-object error in a 200 response', async () => {
      mockSend.mockResolvedValueOnce({
        $metadata: { httpStatusCode: 200 },
        Errors: [{ Key: 'artifacts/a/1/document.pdf', Code: 'AccessDenied' }],
      });
      await expect(deleteFiles(['artifacts/a/1/document.pdf'])).rejects.toThrow(
        'R2 failed to delete 1 of 1 object(s), first "artifacts/a/1/document.pdf": AccessDenied',
      );
    });

    it('should stop at the first batch that reports an error', async () => {
      const keys = Array.from({ length: 1500 }, (_, i) => `k-${i}`);
      mockSend.mockResolvedValueOnce({
        $metadata: { httpStatusCode: 200 },
        Errors: [{ Key: 'k-0', Code: 'InternalError' }],
      });
      await expect(deleteFiles(keys)).rejects.toThrow('InternalError');
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it('should propagate errors from the S3 send call', async () => {
      mockSend.mockRejectedValueOnce(new Error('batch delete failed'));
      await expect(deleteFiles(['some/key'])).rejects.toThrow(
        'batch delete failed',
      );
    });
  });

  describe('deleteFile', () => {
    it('should send DeleteObjectCommand with correct params', async () => {
      const key = 'invoices/file.pdf';
      await deleteFile(key);

      expect(DeleteObjectCommand).toHaveBeenCalledWith({
        Bucket: BUCKET,
        Key: key,
      });
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it('should resolve to undefined on success', async () => {
      await expect(deleteFile('some/key')).resolves.toBeUndefined();
    });

    it('should throw with a clear message when env vars are missing', async () => {
      delete process.env.R2_ACCOUNT_ID;
      await expect(deleteFile('some/key')).rejects.toThrow(
        'R2 storage is not configured. Missing env vars: R2_ACCOUNT_ID',
      );
    });

    it('should propagate errors from the S3 send call', async () => {
      mockSend.mockRejectedValueOnce(new Error('delete failed'));
      await expect(deleteFile('some/key')).rejects.toThrow('delete failed');
    });
  });

  describe('getSignedUrl', () => {
    it('should call awsGetSignedUrl with a GetObjectCommand', async () => {
      (awsGetSignedUrl as jest.Mock).mockResolvedValueOnce(
        'https://signed-url',
      );
      const key = 'invoices/file.pdf';

      await getSignedUrl(key);

      expect(GetObjectCommand).toHaveBeenCalledWith({
        Bucket: BUCKET,
        Key: key,
      });
      expect(awsGetSignedUrl).toHaveBeenCalledWith(
        expect.anything(),
        expect.any(Object),
        { expiresIn: 3600 },
      );
    });

    it('should default expiresIn to 3600 seconds', async () => {
      (awsGetSignedUrl as jest.Mock).mockResolvedValueOnce(
        'https://signed-url',
      );
      await getSignedUrl('some/key');
      expect(awsGetSignedUrl).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        { expiresIn: 3600 },
      );
    });

    it('should use a custom expiresIn when provided', async () => {
      (awsGetSignedUrl as jest.Mock).mockResolvedValueOnce(
        'https://signed-url',
      );
      await getSignedUrl('some/key', 900);
      expect(awsGetSignedUrl).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        { expiresIn: 900 },
      );
    });

    it('should return the signed URL string', async () => {
      const expected = 'https://presigned.example.com/file?sig=abc';
      (awsGetSignedUrl as jest.Mock).mockResolvedValueOnce(expected);
      const result = await getSignedUrl('some/key');
      expect(result).toBe(expected);
    });

    it('should throw with a clear message when env vars are missing', async () => {
      delete process.env.R2_SECRET_ACCESS_KEY;
      await expect(getSignedUrl('some/key')).rejects.toThrow(
        'R2 storage is not configured. Missing env vars: R2_SECRET_ACCESS_KEY',
      );
    });
  });

  describe('getSignedUploadUrl', () => {
    it('should presign a PutObjectCommand with signed content type and length', async () => {
      (awsGetSignedUrl as jest.Mock).mockResolvedValueOnce(
        'https://signed-put-url',
      );
      const key = 'media-uploads/post1/media-1';

      await getSignedUploadUrl(key, 'image/jpeg', 1024);

      expect(PutObjectCommand).toHaveBeenCalledWith({
        Bucket: BUCKET,
        Key: key,
        ContentType: 'image/jpeg',
        ContentLength: 1024,
      });
      expect(awsGetSignedUrl).toHaveBeenCalledWith(
        expect.anything(),
        expect.any(Object),
        { expiresIn: 1800 },
      );
    });

    it('should default expiresIn to 1800 seconds', async () => {
      (awsGetSignedUrl as jest.Mock).mockResolvedValueOnce('https://url');
      await getSignedUploadUrl('key', 'image/png', 10);
      expect(awsGetSignedUrl).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        { expiresIn: 1800 },
      );
    });

    it('should use a custom expiresIn when provided', async () => {
      (awsGetSignedUrl as jest.Mock).mockResolvedValueOnce('https://url');
      await getSignedUploadUrl('key', 'image/png', 10, 600);
      expect(awsGetSignedUrl).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        { expiresIn: 600 },
      );
    });

    it('should return the signed URL string', async () => {
      const expected = 'https://presigned.example.com/put?sig=abc';
      (awsGetSignedUrl as jest.Mock).mockResolvedValueOnce(expected);
      await expect(getSignedUploadUrl('key', 'image/png', 10)).resolves.toBe(
        expected,
      );
    });

    it('should throw with a clear message when env vars are missing', async () => {
      delete process.env.R2_BUCKET_NAME;
      await expect(getSignedUploadUrl('key', 'image/png', 10)).rejects.toThrow(
        'R2 storage is not configured. Missing env vars: R2_BUCKET_NAME',
      );
    });
  });

  describe('headFile', () => {
    it('should send HeadObjectCommand and return size and mime type when the object exists', async () => {
      const key = 'media-uploads/post1/media-1';
      mockSend.mockResolvedValueOnce({
        ContentLength: 2048,
        ContentType: 'image/jpeg',
      });

      const result = await headFile(key);

      expect(HeadObjectCommand).toHaveBeenCalledWith({
        Bucket: BUCKET,
        Key: key,
      });
      expect(result).toEqual({ sizeBytes: 2048, mimeType: 'image/jpeg' });
    });

    it('should return null when the object does not exist', async () => {
      const notFound = new Error('not found');
      notFound.name = 'NotFound';
      mockSend.mockRejectedValueOnce(notFound);

      await expect(headFile('missing/key')).resolves.toBeNull();
    });

    it('should propagate non-NotFound errors from the S3 send call', async () => {
      mockSend.mockRejectedValueOnce(new Error('access denied'));
      await expect(headFile('some/key')).rejects.toThrow('access denied');
    });
  });

  describe('findFile', () => {
    it('should return the object body as a Buffer when the object exists', async () => {
      mockSend.mockResolvedValueOnce({
        Body: {
          transformToByteArray: jest
            .fn()
            .mockResolvedValue(new Uint8Array([4, 5])),
        },
      });

      await expect(findFile('artifacts/a/1/candidate.html')).resolves.toEqual(
        Buffer.from([4, 5]),
      );
      expect(GetObjectCommand).toHaveBeenCalledWith({
        Bucket: BUCKET,
        Key: 'artifacts/a/1/candidate.html',
      });
    });

    it('should return null when the object does not exist', async () => {
      const noSuchKey = new Error('no such key');
      noSuchKey.name = 'NoSuchKey';
      mockSend.mockRejectedValueOnce(noSuchKey);

      await expect(findFile('missing/key')).resolves.toBeNull();
    });

    it('should propagate any other read failure', async () => {
      mockSend.mockRejectedValueOnce(new Error('connection reset'));

      await expect(findFile('some/key')).rejects.toThrow('connection reset');
    });
  });

  describe('client caching', () => {
    it('should construct S3Client only once across multiple calls', async () => {
      (awsGetSignedUrl as jest.Mock).mockResolvedValue('https://url');
      await uploadFile('a', Buffer.from(''), 'text/plain');
      await uploadFile('b', Buffer.from(''), 'text/plain');
      await deleteFile('c');
      expect(S3Client).toHaveBeenCalledTimes(1);
    });

    it('should reconstruct S3Client after __resetClient', async () => {
      await uploadFile('a', Buffer.from(''), 'text/plain');
      __resetClient();
      await uploadFile('b', Buffer.from(''), 'text/plain');
      expect(S3Client).toHaveBeenCalledTimes(2);
    });
  });
});
