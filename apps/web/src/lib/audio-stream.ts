import { NextResponse } from 'next/server';
import { getS3Client } from '@/lib/aws';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { cacheGet, cacheSet } from '@/lib/cache';
import { resolveMimeAndExt, shouldProxyStorageStream } from '@/lib/recording-complete';

export async function serveS3Audio(
  req: Request,
  s3Info: NonNullable<ReturnType<typeof getS3Client>>,
  resolvedS3Key: string,
  recordingId: string,
  headContentType?: string,
  directCacheKey?: string,
): Promise<Response> {
  const { mime, ext } = resolveMimeAndExt(resolvedS3Key, headContentType);
  const downloadFilename = `Recording_${recordingId}.${ext}`;

  // When MinIO / custom S3_ENDPOINT is active, stream through Next.js with Range support
  // so browser/mobile clients never depend on direct localhost:9000 redirects.
  if (shouldProxyStorageStream()) {
    const rangeHeader = req.headers.get('range') || undefined;
    const getCmd = new GetObjectCommand({
      Bucket: s3Info.bucket,
      Key: resolvedS3Key,
      ...(rangeHeader ? { Range: rangeHeader } : {}),
    });
    const obj = await s3Info.client.send(getCmd);
    const bodyStream =
      typeof (obj.Body as any)?.transformToWebStream === 'function'
        ? (obj.Body as any).transformToWebStream()
        : (obj.Body as any);

    const headers = new Headers({
      'Content-Type': mime,
      'Accept-Ranges': 'bytes',
      'Content-Disposition': `inline; filename="${downloadFilename}"`,
      'Cache-Control': 'private, max-age=3600',
    });
    if (obj.ContentLength !== undefined) {
      headers.set('Content-Length', String(obj.ContentLength));
    }
    if (obj.ContentRange) {
      headers.set('Content-Range', obj.ContentRange);
    }

    const status = obj.ContentRange ? 206 : 200;
    return new Response(bodyStream, { status, headers });
  }

  // Production AWS S3: fast cached 307 presigned GET redirect
  const s3CacheKey = `s3:audio:${resolvedS3Key}`;
  const cachedUrl = await cacheGet<string>(s3CacheKey);
  if (cachedUrl) {
    return NextResponse.redirect(cachedUrl, 307);
  }

  const command = new GetObjectCommand({
    Bucket: s3Info.bucket,
    Key: resolvedS3Key,
    ResponseContentType: mime,
    ResponseContentDisposition: `inline; filename="${downloadFilename}"`,
  });
  const presignedUrl = await getSignedUrl(s3Info.client, command, { expiresIn: 3600 });

  await cacheSet(s3CacheKey, presignedUrl, 3300);
  if (directCacheKey) {
    await cacheSet(directCacheKey, presignedUrl, 3300);
  }

  return NextResponse.redirect(presignedUrl, 307);
}
