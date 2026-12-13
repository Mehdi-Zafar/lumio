import type { Readable } from "node:stream";
import { CreateBucketCommand, DeleteObjectsCommand, GetObjectCommand, HeadBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Config } from "../config";

/** Lifetime of a presigned download link. Links are minted per request after an authorization check. */
const DOWNLOAD_LINK_SECONDS = 300;

export type Storage = ReturnType<typeof createStorage>;

/**
 * S3-compatible object storage. Uploads stream through the API (so they are authorized and size-limited);
 * downloads redirect to a short-lived presigned link on the storage origin, so user files are never served
 * from the app's own origin.
 */
export function createStorage(config: Config) {
  const credentials = { accessKeyId: config.S3_ACCESS_KEY, secretAccessKey: config.S3_SECRET_KEY };
  const client = new S3Client({
    endpoint: config.S3_ENDPOINT,
    region: config.S3_REGION,
    forcePathStyle: config.S3_FORCE_PATH_STYLE,
    credentials,
  });
  // Signing is offline, so a second client only changes the host written into presigned links.
  const publicEndpoint = config.S3_PUBLIC_ENDPOINT || config.S3_ENDPOINT;
  const signer =
    publicEndpoint === config.S3_ENDPOINT
      ? client
      : new S3Client({ endpoint: publicEndpoint, region: config.S3_REGION, forcePathStyle: config.S3_FORCE_PATH_STYLE, credentials });
  const bucket = config.S3_BUCKET;
  let ready: Promise<void> | null = null;

  async function createBucketIfMissing(): Promise<void> {
    try {
      await client.send(new HeadBucketCommand({ Bucket: bucket }));
    } catch {
      await client.send(new CreateBucketCommand({ Bucket: bucket }));
    }
  }

  /** Creates the bucket on first use. A failure is retried on the next call. */
  function ensureBucket(): Promise<void> {
    ready ??= createBucketIfMissing().catch((error: unknown) => {
      ready = null;
      throw error;
    });
    return ready;
  }

  async function upload(key: string, body: Readable, contentType: string): Promise<void> {
    await ensureBucket();
    const task = new Upload({
      client,
      params: { Bucket: bucket, Key: key, Body: body, ContentType: contentType },
      queueSize: 2,
      partSize: 5 * 1024 * 1024,
      leavePartsOnError: false,
    });
    await task.done();
  }

  async function downloadUrl(
    key: string,
    options: { fileName: string; contentType: string; inline: boolean; expiresInSeconds?: number },
  ): Promise<string> {
    const disposition = `${options.inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(options.fileName)}`;
    return getSignedUrl(
      signer,
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        ResponseContentDisposition: disposition,
        ResponseContentType: options.contentType,
      }),
      { expiresIn: options.expiresInSeconds ?? DOWNLOAD_LINK_SECONDS },
    );
  }

  async function remove(keys: string[]): Promise<void> {
    if (keys.length === 0) {
      return;
    }
    await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys.map((Key) => ({ Key })) } }));
  }

  return { upload, downloadUrl, remove, ensureBucket, close: () => client.destroy() };
}
