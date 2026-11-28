import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl as awsGetSignedUrl } from '@aws-sdk/s3-request-presigner';

const R2_ENV_KEYS = [
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET_NAME',
] as const;

// R2_ENDPOINT points the client at an S3-compatible server (MinIO locally)
// instead of Cloudflare R2. Production leaves it unset.
const customEndpoint = () =>
  process.env.R2_ENDPOINT?.replace(/\/+$/, '') || undefined;

let _client: S3Client | null = null;

function getClient(): { client: S3Client; bucket: string } {
  const required = customEndpoint()
    ? R2_ENV_KEYS.filter((k) => k !== 'R2_ACCOUNT_ID')
    : R2_ENV_KEYS;
  const missing = required.filter((k) => !process.env[k]);
  if (missing.length) {
    throw new Error(
      `R2 storage is not configured. Missing env vars: ${missing.join(', ')}`,
    );
  }

  if (!_client) {
    const credentials = {
      accessKeyId: process.env.R2_ACCESS_KEY_ID!,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
    };
    const endpoint = customEndpoint();
    _client = new S3Client(
      endpoint
        ? // MinIO has no per-bucket DNS names, so it needs path-style URLs.
          { region: 'us-east-1', endpoint, forcePathStyle: true, credentials }
        : {
            region: 'auto',
            endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
            credentials,
          },
    );
  }

  return { client: _client, bucket: process.env.R2_BUCKET_NAME! };
}

export const __resetClient = () => {
  _client = null;
};

export async function uploadFile(
  key: string,
  body: Buffer,
  mimeType: string,
  options: { contentEncoding?: string } = {},
): Promise<string> {
  const { client, bucket } = getClient();
  const response = await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: mimeType,
      ...(options.contentEncoding
        ? { ContentEncoding: options.contentEncoding }
        : {}),
    }),
  );

  if (response.$metadata.httpStatusCode !== 200) {
    throw new Error(
      `R2 upload failed: HTTP ${response.$metadata.httpStatusCode} for key "${key}"`,
    );
  }

  const endpoint = customEndpoint();
  if (endpoint) return `${endpoint}/${bucket}/${key}`;
  return `https://${bucket}.${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${key}`;
}

export async function getFile(key: string): Promise<Buffer> {
  const { client, bucket } = getClient();
  const response = await client.send(
    new GetObjectCommand({ Bucket: bucket, Key: key }),
  );

  if (!response.Body) {
    throw new Error(`R2 object "${key}" has no body`);
  }

  return Buffer.from(await response.Body.transformToByteArray());
}

/** `getFile`, except that an object that does not exist is `null`. */
export async function findFile(key: string): Promise<Buffer | null> {
  try {
    return await getFile(key);
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === 'NotFound' || error.name === 'NoSuchKey')
    ) {
      return null;
    }
    throw error;
  }
}

/** Every key that starts with `prefix`, across all pages of the listing. */
export async function listFiles(prefix: string): Promise<string[]> {
  if (!prefix) {
    throw new Error('listFiles requires a non-empty prefix');
  }
  const { client, bucket } = getClient();
  const keys: string[] = [];
  let continuationToken: string | undefined;
  do {
    const page = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
      }),
    );
    for (const object of page.Contents ?? []) {
      if (object.Key) keys.push(object.Key);
    }
    continuationToken = page.IsTruncated
      ? page.NextContinuationToken
      : undefined;
  } while (continuationToken);
  return keys;
}

const S3_BATCH_DELETE_LIMIT = 1000;

/**
 * Deletes the keys in batches. A batch answers 200 even when it could not
 * delete some objects, so a reported per-object error throws; a missing key
 * is not an error, which makes a repeated call safe.
 */
export async function deleteFiles(keys: string[]): Promise<void> {
  if (keys.length === 0) {
    return;
  }
  const { client, bucket } = getClient();
  for (let i = 0; i < keys.length; i += S3_BATCH_DELETE_LIMIT) {
    const batch = keys.slice(i, i + S3_BATCH_DELETE_LIMIT);
    const response = await client.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: {
          Objects: batch.map((Key) => ({ Key })),
          Quiet: true,
        },
      }),
    );
    const failures = response.Errors ?? [];
    if (failures.length > 0) {
      const [first] = failures;
      throw new Error(
        `R2 failed to delete ${failures.length} of ${batch.length} object(s), first "${first.Key}": ${first.Code ?? 'unknown'} ${first.Message ?? ''}`.trim(),
      );
    }
  }
}

export async function deleteFile(key: string): Promise<void> {
  const { client, bucket } = getClient();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

export async function getSignedUrl(
  key: string,
  expiresIn = 3600,
): Promise<string> {
  const { client, bucket } = getClient();
  const command = new GetObjectCommand({ Bucket: bucket, Key: key });
  return awsGetSignedUrl(client, command, { expiresIn });
}

export async function getSignedUploadUrl(
  key: string,
  mimeType: string,
  sizeBytes: number,
  expiresIn = 1800,
): Promise<string> {
  const { client, bucket } = getClient();
  // ContentType/ContentLength become signed headers, so R2 rejects a PUT
  // whose actual type or size differ from what was declared here.
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: mimeType,
    ContentLength: sizeBytes,
  });
  return awsGetSignedUrl(client, command, { expiresIn });
}

export async function headFile(
  key: string,
): Promise<{ sizeBytes: number; mimeType?: string } | null> {
  const { client, bucket } = getClient();
  try {
    const response = await client.send(
      new HeadObjectCommand({ Bucket: bucket, Key: key }),
    );
    return {
      sizeBytes: response.ContentLength ?? 0,
      mimeType: response.ContentType,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === 'NotFound' || error.name === 'NoSuchKey')
    ) {
      return null;
    }
    throw error;
  }
}
