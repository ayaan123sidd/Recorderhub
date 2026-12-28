import fs from 'fs';
import path from 'path';
import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutBucketCorsCommand,
  S3Client,
} from '@aws-sdk/client-s3';

function isPlaceholder(val?: string): boolean {
  return !val || /^<.*>$/.test(val.trim());
}

/**
 * Populates missing/placeholder AWS/MinIO env vars from `.env.local` / `.env`
 * when invoked outside `apps/web` cwd (mirrors `db.ts` behavior).
 */
function hydrateAwsEnvFromFile() {
  if (!isPlaceholder(process.env.AWS_ACCESS_KEY_ID) && !isPlaceholder(process.env.AWS_SECRET_ACCESS_KEY)) {
    return;
  }
  const candidates = [
    path.resolve(process.cwd(), '.env.local'),
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), 'apps/web/.env.local'),
    path.resolve(process.cwd(), 'apps/web/.env'),
  ];
  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        const match = line.match(/^\s*(AWS_REGION|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|S3_BUCKET_NAME|S3_ENDPOINT)\s*=\s*(.+)\s*$/);
        if (!match) continue;
        const [, key, rawVal] = match;
        const val = rawVal.trim().replace(/^['"]|['"]$/g, '');
        if (!isPlaceholder(val) && isPlaceholder(process.env[key])) {
          process.env[key] = val;
        }
      }
    } catch {
      // Ignore unreadable candidate file
    }
  }
}

export function getAwsConfig() {
  hydrateAwsEnvFromFile();
  const region = process.env.AWS_REGION || 'ap-south-1';
  const bucket = process.env.S3_BUCKET_NAME || 'recorderhub';
  const accessKeyId = isPlaceholder(process.env.AWS_ACCESS_KEY_ID) ? '' : (process.env.AWS_ACCESS_KEY_ID || '');
  const secretAccessKey = isPlaceholder(process.env.AWS_SECRET_ACCESS_KEY) ? '' : (process.env.AWS_SECRET_ACCESS_KEY || '');
  const endpoint = (process.env.S3_ENDPOINT || '').trim();

  if (endpoint && (endpoint.endsWith(':9001') || endpoint.includes(':9001/'))) {
    console.warn('[RecordHub AWS] S3_ENDPOINT targets port 9001 (MinIO Console UI). MinIO S3 API requests must target port 9000.');
  }

  return { region, bucket, accessKeyId, secretAccessKey, endpoint };
}

let minioReadyPromise: Promise<void> | null = null;

function ensureLocalMinioReadyOnce(client: S3Client, bucket: string) {
  if (minioReadyPromise) return;
  minioReadyPromise = (async () => {
    try {
      await client.send(new HeadBucketCommand({ Bucket: bucket }));
    } catch {
      try {
        await client.send(new CreateBucketCommand({ Bucket: bucket }));
      } catch {
        // Ignore if bucket already exists or creation is restricted
      }
    }
    try {
      await client.send(
        new PutBucketCorsCommand({
          Bucket: bucket,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedHeaders: ['*'],
                AllowedMethods: ['GET', 'PUT', 'POST', 'HEAD'],
                AllowedOrigins: ['*'],
                ExposeHeaders: ['ETag', 'Content-Range', 'Content-Length', 'Content-Type'],
                MaxAgeSeconds: 3600,
              },
            ],
          },
        }),
      );
    } catch {
      // Ignore if MinIO/S3 deployment does not allow runtime CORS updates
    }
  })();
}

/**
 * Credentials:
 * - If AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY are set (local dev, MinIO), use them.
 * - Otherwise fall back to the SDK default provider chain, which on EC2 resolves the
 *   attached IAM instance role via IMDS (temporary, auto-rotated credentials).
 * A custom S3_ENDPOINT (MinIO) has no instance role, so static keys stay mandatory there.
 */
export function getS3Client() {
  const config = getAwsConfig();
  const hasStaticKeys = Boolean(config.accessKeyId && config.secretAccessKey);
  if (!hasStaticKeys && config.endpoint) return null;

  const client = new S3Client({
    region: config.region,
    // Disable automatic CRC32 presigned query params in AWS SDK v3.729+ for clean MinIO/mobile PUTs
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    ...(config.endpoint
      ? {
          endpoint: config.endpoint,
          forcePathStyle: true,
        }
      : {}),
    ...(hasStaticKeys
      ? {
          credentials: {
            accessKeyId: config.accessKeyId,
            secretAccessKey: config.secretAccessKey,
          },
        }
      : {}),
  });

  // Local testing against real storage: S3_READ_ONLY=true refuses every upload, delete and settings change.
  if ((process.env.S3_READ_ONLY || '').trim().toLowerCase() === 'true') {
    client.middlewareStack.add(
      (next, context: any) => async (args) => {
        if (!/^(Get|Head|List)/.test(String(context.commandName || ''))) {
          throw new Error('Storage is read-only in this environment (S3_READ_ONLY=true).');
        }
        return next(args);
      },
      { step: 'initialize', name: 'recordhubReadOnlyGuard' },
    );
  }

  if (config.endpoint) {
    ensureLocalMinioReadyOnce(client, config.bucket);
  }

  return {
    client,
    bucket: config.bucket,
    region: config.region,
  };
}
