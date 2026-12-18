import { NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';
import { getS3Client } from '@/lib/aws';
import { connectToDatabase, withDbRetry } from '@/lib/db';
import { CallModel } from '@/lib/models';
import { cacheGet } from '@/lib/cache';
import { requireSession } from '@/lib/require-session';
import { buildCallScopeCondition, canViewAllCalls } from '@/lib/access-control';
import { findAndVerifyS3Object, shouldProxyStorageStream } from '@/lib/recording-complete';
import { serveS3Audio } from '@/lib/audio-stream';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function getUploadsDir() {
  const rootDir = process.cwd();
  if (rootDir.endsWith('apps/web') || rootDir.endsWith('apps\\web')) {
    return path.join(rootDir, 'uploads', 'recordings');
  }
  return path.join(rootDir, 'apps', 'web', 'uploads', 'recordings');
}

export async function GET(req: Request, { params }: { params: { id: string } }) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    let recordingId = decodeURIComponent(params.id || '');
    let s3KeyTarget: string | null = null;

    // Hierarchy: users who can't see every call may only play recordings in their branch
    if (!canViewAllCalls(auth.user)) {
      await connectToDatabase();
      const scopeCondition = await buildCallScopeCondition(auth.user);
      const escaped = recordingId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const idClauses: any[] = [
        { idempotencyKey: recordingId },
        { audioUrl: { $regex: escaped, $options: 'i' } },
        { s3Key: { $regex: escaped, $options: 'i' } },
      ];
      if (/^[0-9a-fA-F]{24}$/.test(recordingId)) idClauses.push({ _id: recordingId });
      const allowed = await (CallModel as any).exists({ $and: [{ $or: idClauses }, scopeCondition] });
      if (!allowed) {
        return NextResponse.json({ message: 'You do not have access to this recording.' }, { status: 403 });
      }
    }

    const directCacheKey = `s3:audio:${recordingId}`;
    if (!shouldProxyStorageStream()) {
      const directCachedUrl = await cacheGet<string>(directCacheKey);
      if (directCachedUrl) {
        return NextResponse.redirect(directCachedUrl, 307);
      }
    }

    // 1. Resolve actual recordingId or s3Key from MongoDB
    try {
      await connectToDatabase();
      const isHex24 = /^[0-9a-fA-F]{24}$/.test(recordingId);
      const escapedId = recordingId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const query: any = {
        $or: [
          { idempotencyKey: recordingId },
          { audioUrl: { $regex: escapedId, $options: 'i' } },
          { s3Key: { $regex: escapedId, $options: 'i' } },
        ],
      };
      if (isHex24) {
        query.$or.push({ _id: recordingId });
      }

      const callDoc = await withDbRetry(async () => {
        return await (CallModel as any).findOne(query).select('s3Key audioUrl agentName counselorName').lean().exec();
      });

      if (callDoc) {
        if (callDoc.s3Key) s3KeyTarget = callDoc.s3Key;
        if (callDoc.audioUrl) {
          const match = callDoc.audioUrl.match(/recordings\/([^\/]+)\/audio/);
          if (match && match[1]) recordingId = match[1];
        }
      }
    } catch (dbErr: any) {
      console.log(`[AudioRoute] DB lookup notice for ${recordingId}:`, dbErr?.message || dbErr);
    }

    // 2. Serve from S3 / MinIO
    const s3Info = getS3Client();
    if (s3Info) {
      try {
        const found = await findAndVerifyS3Object(s3Info, recordingId, s3KeyTarget);
        if (found) {
          return await serveS3Audio(req, s3Info, found.key, recordingId, found.contentType, directCacheKey);
        }
      } catch (s3Err) {
        console.warn(`S3 lookup/stream error for ${recordingId}:`, s3Err);
      }
    }

    // 3. Local Disk Storage fallback
    const uploadsDir = getUploadsDir();
    const possibleLocalFiles = [
      path.join(uploadsDir, `${recordingId}.webm`),
      path.join(uploadsDir, `${recordingId}.mp3`),
      path.join(uploadsDir, `${recordingId}.m4a`),
      path.join(uploadsDir, `${recordingId}.wav`),
      path.join(uploadsDir, `${recordingId}.3gp`),
      path.join(uploadsDir, `${recordingId}`),
    ];

    const createAudioResponse = (buffer: Buffer, mimeType: string = 'audio/mp4') => {
      const rangeHeader = req.headers.get('range');
      const totalSize = buffer.length;

      if (rangeHeader) {
        const parts = rangeHeader.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : totalSize - 1;
        const chunkSize = end - start + 1;
        const chunk = buffer.subarray(start, end + 1);

        return new Response(chunk as any, {
          status: 206,
          headers: {
            'Content-Type': mimeType,
            'Content-Range': `bytes ${start}-${end}/${totalSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': chunkSize.toString(),
            'Cache-Control': 'public, max-age=3600',
          },
        });
      }

      return new Response(buffer as any, {
        status: 200,
        headers: {
          'Content-Type': mimeType,
          'Content-Length': totalSize.toString(),
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    };

    for (const filePath of possibleLocalFiles) {
      try {
        const buffer = await fs.readFile(filePath);
        if (buffer.length > 0) {
          const mime = filePath.endsWith('.webm') ? 'audio/webm'
                     : filePath.endsWith('.wav') ? 'audio/wav'
                     : filePath.endsWith('.mp3') ? 'audio/mpeg'
                     : filePath.endsWith('.3gp') ? 'audio/3gpp'
                     : 'audio/mp4';
          return createAudioResponse(buffer, mime);
        }
      } catch {
        // try next local path
      }
    }

    return NextResponse.json({ message: 'Audio recording file not found in S3 or local storage' }, { status: 404 });
  } catch (err: any) {
    return NextResponse.json({ message: err.message || 'Error streaming audio' }, { status: 500 });
  }
}
