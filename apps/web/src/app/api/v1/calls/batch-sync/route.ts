import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db';
import { CallModel, DeviceModel, UserModel } from '@/lib/models';
import {
  updateCallsCacheWithNewBatch,
  normalizeCallContactFields,
  patchCallInCache,
  DASHBOARD_SUMMARY_CACHE_KEY,
} from '@/lib/cache-service';
import { cacheDelPrefix } from '@/lib/cache';
import { getS3Client } from '@/lib/aws';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { crmCallProjection, getCanonicalPhoneKey, scheduleCallCrmVerification, unverifiedCrmCallFields } from '@/lib/pharmlly-service';
import { getCallClientContact } from '@/lib/call-contact';
import { getRecordingFallbackUploadUrl, getStoredRecordingId } from '@/lib/recording-complete';
import { requireSession } from '@/lib/require-session';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 45;

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}

export async function POST(req: Request) {
  const authHeader = req.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const auth = await requireSession(req);
    if (!auth.ok) return auth.response;
  }
  let callsChanged = false;
  try {
    await connectToDatabase();
    const body = await req.json().catch(() => ({}));
    const callEvents = Array.isArray(body) ? body : (body.callEvents || body.events || []);
    const completedRecordingIds = Array.isArray(body.completedRecordingIds) ? body.completedRecordingIds : [];

    // Mark any finished uploads confirmed by batch payload
    if (completedRecordingIds.length > 0) {
      try {
        const result = await (CallModel as any).updateMany(
          {
            $or: [
              { idempotencyKey: { $in: completedRecordingIds } },
              { s3Key: { $in: completedRecordingIds } }
            ]
          },
          { $set: { recordingStatus: 'COMPLETED' } }
        );
        callsChanged = result.modifiedCount > 0;
      } catch (markErr) {
        console.warn('Error marking completed recordings in batch-sync:', markErr);
      }
    }

    if (!callEvents || callEvents.length === 0) {
      return NextResponse.json({
        syncedCount: 0,
        duplicateCount: 0,
        syncedIds: [],
        duplicates: [],
        uploadUrls: [],
      });
    }

    const syncedIds: string[] = [];
    const duplicates: string[] = [];
    const newlyCreatedDocs: any[] = [];
    const callsToVerify = new Map<string, any>();
    const uploadUrls: Array<{
      idempotencyKey: string;
      recordingId: string;
      s3Key: string;
      presignedPutUrl: string;
      fallbackUploadUrl?: string;
    }> = [];
    const deviceUpdates = new Map<string, { agentName: string; email: string }>();

    // 1. Pre-fetch existing keys and counselor account creation dates in bulk queries
    const incomingKeys = callEvents.map((e: any) => e.idempotencyKey).filter(Boolean);
    const counselorEmails = Array.from(new Set(callEvents.map((e: any) => (e.counselorEmail || e.email || '').trim().toLowerCase()).filter(Boolean)));
    const emailRegexList = counselorEmails.map((em: string) => new RegExp(`^${em.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));
    const [existingCalls, userAccounts] = await Promise.all([
      (CallModel as any).find(
        { idempotencyKey: { $in: incomingKeys } },
        `idempotencyKey agentName s3Key audioUrl recordingStatus status durationSeconds endTime ${crmCallProjection}`
      ).lean().exec(),
      counselorEmails.length > 0
        ? (UserModel as any).find(
            { email: { $in: emailRegexList } },
            { email: 1, createdAt: 1, isActive: 1 }
          ).lean().exec()
        : [],
    ]);
    const existingKeyMap = new Map<string, any>(existingCalls.map((c: any) => [c.idempotencyKey, c]));

    if (counselorEmails.length > 0 && (!userAccounts || userAccounts.length === 0)) {
      return NextResponse.json(
        { message: 'Counselor account has been deleted by administrator. Session revoked.', revoked: true },
        { status: 401 }
      );
    }

    const userCreatedAtMap = new Map<string, number>();
    for (const u of (userAccounts || [])) {
      if (u.email && u.createdAt) {
        userCreatedAtMap.set(u.email.toLowerCase(), new Date(u.createdAt).getTime());
      }
    }

    const s3Info = getS3Client();
    for (const evt of callEvents) {
      if (!evt || !evt.idempotencyKey) continue;

      // Reject text/chat message notification noise without dropping real calls whose contact name contains "message"
      const rawContactText = `${evt.phoneNumber || ''} ${evt.leadName || ''}`.toLowerCase();
      const isCallDisposition = /call/i.test(evt.disposition || '');
      const hasExplicitNonCall = !isCallDisposition && /\b(?:message|messages|chat|unread)\b/i.test(`${rawContactText} ${evt.disposition || ''}`);
      if (hasExplicitNonCall || (isCallDisposition && /\b\d+\s+(?:new\s+)?messages?\b|\bunread\b|\bmentioned you\b|\bgroup:/i.test(rawContactText))) {
        syncedIds.push(evt.idempotencyKey);
        continue;
      }

      const email = evt.counselorEmail || evt.email;
      const derivedName = email ? email.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase()) : null;
      const resolvedAgentName = evt.agentName || derivedName || 'Counselor Agent';
      const evtStartTime = evt.startTime ? new Date(evt.startTime) : new Date();

      // Enforce strict cutoff: Reject calls that occurred prior to counselor account creation date
      if (email && userCreatedAtMap.has(email.toLowerCase())) {
        const accountCreatedAtMs = userCreatedAtMap.get(email.toLowerCase())!;
        if (evtStartTime.getTime() < (accountCreatedAtMs - 60000)) {
          syncedIds.push(evt.idempotencyKey);
          continue;
        }
      }

      if (evt.deviceId && resolvedAgentName && resolvedAgentName !== 'Counselor Agent') {
        deviceUpdates.set(evt.deviceId, { agentName: resolvedAgentName, email: email || '' });
      }

      // Helper function to generate (or refresh) S3 Presigned URL for direct APK upload
      const generatePresignedUploadInfo = async (
        key: string,
        deviceIdVal: string,
        mimeTypeVal?: string,
        existingS3Key?: string | null,
        existingAudioUrl?: string | null,
      ) => {
        const rawDigits = (key || '').replace(/\D/g, '');
        const cleanP = rawDigits.length >= 10 ? rawDigits.slice(-10) : 'CALL';
        const dateString = evtStartTime.toISOString().replace(/\D/g, '').slice(0, 14);
        const uniqueSuffix = Math.random().toString(36).substring(2, 6);

        // Format folder name with the Counselor Name as seen on Web Dashboard
        const counselorFolder = (resolvedAgentName && resolvedAgentName !== 'Counselor Agent')
          ? resolvedAgentName.trim().replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_-]/g, '')
          : (email ? email.split('@')[0].replace(/[._]/g, '_').replace(/[^a-zA-Z0-9_-]/g, '') : (deviceIdVal ? deviceIdVal.replace(/[^a-zA-Z0-9_-]/g, '_') : 'AGENT'));

        const reusedRecId = existingS3Key
          ? (getStoredRecordingId(existingAudioUrl) || existingS3Key.split('/').pop()?.replace(/\.[^/.]+$/, ''))
          : undefined;
        const recId = reusedRecId || `${counselorFolder}_${cleanP}_${dateString}_${uniqueSuffix}`;

        const mime = mimeTypeVal || 'audio/mp4';
        const ext = mime.includes('mpeg') || mime.includes('mp3') ? 'mp3'
                  : mime.includes('wav') ? 'wav'
                  : mime.includes('webm') ? 'webm'
                  : mime.includes('3gpp') || mime.includes('3gp') ? '3gp'
                  : mime.includes('ogg') || mime.includes('opus') ? 'ogg'
                  : mime.includes('amr') ? 'amr' : 'm4a';

        const s3KeyTarget = existingS3Key || `recordings/${counselorFolder}/${recId}.${ext}`;
        const audioUrlTarget = `/api/v1/recordings/${recId}/audio`;
        const fallbackUrl = getRecordingFallbackUploadUrl(req, recId);

        let presignedUrl = fallbackUrl;
        if (s3Info) {
          try {
            const cmd = new PutObjectCommand({
              Bucket: s3Info.bucket,
              Key: s3KeyTarget,
              ContentType: mime,
            });
            presignedUrl = await getSignedUrl(s3Info.client, cmd, { expiresIn: 900 });
          } catch (e) {
            console.warn('S3 presign generation error in batch sync:', e);
            presignedUrl = fallbackUrl;
          }
        }

        return {
          recordingId: recId,
          s3Key: s3KeyTarget,
          audioUrl: audioUrlTarget,
          presignedPutUrl: presignedUrl,
          fallbackUploadUrl: fallbackUrl,
        };
      };

      // Check 1: Exact idempotencyKey already in DB
      const isWaWebEvt = (evt.channel || '').toUpperCase() === 'WHATSAPP_WEB' ||
                         (evt.disposition || '').toLowerCase().includes('web') ||
                         (evt.idempotencyKey || '').includes('WA_WEB') ||
                         (evt.idempotencyKey || '').includes('WEB');

      const isWaExisting = isWaWebEvt ||
                           (evt.channel || '').toUpperCase() === 'WHATSAPP' ||
                           (evt.disposition || '').toLowerCase().includes('whatsapp') || 
                           (evt.idempotencyKey || '').startsWith('WA_');

      if (existingKeyMap.has(evt.idempotencyKey)) {
        const existingDoc = existingKeyMap.get(evt.idempotencyKey);
        const updateFields: any = {};
        let uploadInfo: Awaited<ReturnType<typeof generatePresignedUploadInfo>> | null = null;

        const isExistingAnswered = (existingDoc?.status || '').toUpperCase() === 'ANSWERED';
        const existingDuration = Number(existingDoc?.durationSeconds || 0);
        const isExistingFinished = isExistingAnswered || Boolean(existingDoc?.endTime) || existingDuration > 0 || (existingDoc?.recordingStatus === 'COMPLETED');
        const isAndroidCall = !isWaWebEvt && /^(SYS-LOG-|WA_|WA_LOG-)/.test(evt.idempotencyKey);
        const status = (evt.status || '').toUpperCase();
        const hasFinalAndroidTiming = isAndroidCall && evt.endTime &&
          ['ANSWERED', 'UNANSWERED'].includes(status) && Number.isSafeInteger(evt.durationSeconds) && evt.durationSeconds >= 0;

        let resolvedDuration = typeof evt.durationSeconds === 'number' ? evt.durationSeconds : 0;
        if (status === 'ANSWERED' && resolvedDuration <= 0 && evt.endTime) {
          const elapsed = Math.round((new Date(evt.endTime).getTime() - evtStartTime.getTime()) / 1000);
          if (elapsed > 0) resolvedDuration = elapsed;
        }

        // Never downgrade an already completed/answered call back to IN_PROGRESS or 0s/1s stub
        if (evt.status) {
          if (isExistingAnswered && existingDuration > 1 && (status !== 'ANSWERED' || resolvedDuration <= 1)) {
            // Preserve valid answered duration
          } else if (!isExistingFinished || status !== 'IN_PROGRESS') {
            updateFields.status = evt.status;
          }
        }

        if (!(isExistingAnswered && existingDuration > 1 && (status !== 'ANSWERED' || resolvedDuration <= 1))) {
          if (resolvedDuration > 0 && (resolvedDuration > existingDuration || existingDuration <= 1)) {
            updateFields.durationSeconds = resolvedDuration;
          } else if (hasFinalAndroidTiming && status === 'UNANSWERED' && existingDuration <= 0) {
            updateFields.durationSeconds = 0;
          }
        }

        if (evt.endTime) {
          updateFields.endTime = new Date(evt.endTime);
          const hasDur = resolvedDuration > 0 || existingDuration > 0;
          if (isExistingAnswered && existingDuration > 1) {
            updateFields.status = 'ANSWERED';
          } else {
            updateFields.status = hasFinalAndroidTiming && status === 'ANSWERED'
              ? 'ANSWERED'
              : (hasDur ? 'ANSWERED' : (hasFinalAndroidTiming ? status : 'UNANSWERED'));
          }
        }

        if (evt.idempotencyKey.startsWith('SYS-LOG-') && Number.isSafeInteger(evt.simSlot) && evt.simSlot >= 0) {
          updateFields.simSlot = evt.simSlot;
        }

        const normalizedIncoming = normalizeCallContactFields(evt.phoneNumber, evt.leadName);
        const normalizedExisting = getCallClientContact({ ...existingDoc, crmLeadName: undefined });
        const finalPhone = normalizedIncoming.phoneNumber || normalizedExisting.phoneNumber;
        const phoneChanged = getCanonicalPhoneKey(finalPhone) !== getCanonicalPhoneKey(normalizedExisting.phoneNumber);
        const finalLeadName =
          normalizedIncoming.leadName !== 'Unknown' || phoneChanged
            ? normalizedIncoming.leadName
            : normalizedExisting.leadName;

        if (phoneChanged) Object.assign(updateFields, unverifiedCrmCallFields);
        if (finalPhone !== existingDoc?.phoneNumber) {
          updateFields.phoneNumber = finalPhone;
          updateFields.phoneNumberMasked = finalPhone;
        }
        if (finalLeadName !== existingDoc?.leadName) {
          updateFields.leadName = finalLeadName;
        }

        if (evt.direction) {
          updateFields.direction = evt.direction;
        }

        if (evt.channel) {
          updateFields.channel = evt.channel;
        } else if (isWaWebEvt) {
          updateFields.channel = 'WHATSAPP_WEB';
        }

        if (evt.disposition) {
          updateFields.disposition = evt.disposition;
        } else if (isWaWebEvt) {
          updateFields.disposition = 'WhatsApp Web Call';
        }

        // Never downgrade a COMPLETED/existing recording back to NONE or overwrite its audio links
        const alreadyCompletedRec =
          existingDoc?.recordingStatus === 'COMPLETED' && Boolean(existingDoc?.audioUrl || existingDoc?.s3Key);
        const alreadyHasPendingOrFailed =
          existingDoc?.recordingStatus === 'FAILED' ||
          (existingDoc?.recordingStatus === 'PENDING_UPLOAD' && Boolean(existingDoc?.s3Key));

        if (evt.recordingStatus === 'COMPLETED' && evt.audioUrl) {
          updateFields.recordingStatus = 'COMPLETED';
          if (evt.s3Key) updateFields.s3Key = evt.s3Key;
          if (evt.audioUrl) updateFields.audioUrl = evt.audioUrl;
          updateFields.diagnosticReason = null;
        } else if (evt.recordingStatus === 'FAILED') {
          if (!alreadyCompletedRec) {
            updateFields.recordingStatus = 'FAILED';
            if (evt.diagnosticReason) updateFields.diagnosticReason = evt.diagnosticReason;
          }
        } else if (evt.recordingStatus === 'NONE' || (!evt.hasRecording && !evt.audioUrl)) {
          if (isWaWebEvt && !alreadyCompletedRec && !alreadyHasPendingOrFailed) {
            updateFields.recordingStatus = 'NONE';
            updateFields.audioUrl = null;
            updateFields.s3Key = null;
          }
        } else if (
          evt.hasRecording &&
          !alreadyCompletedRec &&
          (isWaWebEvt || !isWaExisting || ((evt.idempotencyKey || '').startsWith('WA_') && !(evt.idempotencyKey || '').includes('WEB')))
        ) {
          // Issue or refresh presigned upload URL whenever the device has an unconfirmed audio recording
          uploadInfo = await generatePresignedUploadInfo(
            evt.idempotencyKey,
            evt.deviceId || 'ANDROID-DEVICE-PROD',
            evt.mimeType,
            existingDoc?.s3Key,
            existingDoc?.audioUrl,
          );
          updateFields.recordingStatus = 'PENDING_UPLOAD';
          updateFields.s3Key = uploadInfo.s3Key;
          updateFields.audioUrl = uploadInfo.audioUrl;
          updateFields.diagnosticReason = null;
        }

        if (Object.keys(updateFields).length > 0) {
          const filter = uploadInfo
            ? { _id: existingDoc._id, recordingStatus: { $ne: 'COMPLETED' } }
            : { _id: existingDoc._id };
          try {
            const result = await (CallModel as any).updateOne(filter, { $set: updateFields });
            if (!result.matchedCount) continue;
            callsChanged ||= result.modifiedCount > 0;
          } catch (err) {
            console.error(`Error updating individual call event ${evt.idempotencyKey}:`, err);
            continue;
          }
          Object.assign(existingDoc, updateFields);
          await patchCallInCache(evt.idempotencyKey, updateFields).catch(() => {});
        }
        callsToVerify.set(evt.idempotencyKey, existingDoc);
        duplicates.push(evt.idempotencyKey);
        if (uploadInfo) {
          uploadUrls.push({
            idempotencyKey: evt.idempotencyKey,
            recordingId: uploadInfo.recordingId,
            s3Key: uploadInfo.s3Key,
            presignedPutUrl: uploadInfo.presignedPutUrl,
            fallbackUploadUrl: uploadInfo.fallbackUploadUrl,
          });
        }

        continue;
      }

      try {
        const rawPhone = (evt.phoneNumber || '').trim();
        const normalizedContact = normalizeCallContactFields(rawPhone, evt.leadName);

        const isWaWeb = 
          (evt.channel || '').toUpperCase() === 'WHATSAPP_WEB' ||
          (evt.disposition || '').toLowerCase().includes('web') || 
          (evt.idempotencyKey || '').includes('WA_WEB') ||
          (evt.idempotencyKey || '').includes('WEB');

        const isWhatsApp = 
          isWaWeb ||
          (evt.channel || '').toUpperCase() === 'WHATSAPP' ||
          (evt.disposition || '').toLowerCase().includes('whatsapp') || 
          (evt.idempotencyKey || '').startsWith('WA_');

        const formattedPhone = normalizedContact.phoneNumber;
        const resolvedLeadName = normalizedContact.leadName;
        const channelType = evt.channel ? evt.channel : (isWaWeb ? 'WHATSAPP_WEB' : (isWhatsApp ? 'WHATSAPP' : 'CELLULAR'));
        const cleanKey = evt.idempotencyKey || `SYNC_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

        const isOngoing = (evt.status || '').toUpperCase() === 'IN_PROGRESS' || (evt.status || '').toUpperCase() === 'CALLING';
        const isAnswered = (evt.status || 'ANSWERED').toUpperCase() === 'ANSWERED';
        let effectiveDuration = (isAnswered || isOngoing) ? Number(evt.durationSeconds || 0) : 0;
        if (isAnswered && effectiveDuration <= 0 && evt.endTime) {
          const elapsed = Math.round((new Date(evt.endTime).getTime() - evtStartTime.getTime()) / 1000);
          if (elapsed > 0) effectiveDuration = elapsed;
        }

        // Cross-key WhatsApp Android deduplication: avoid creating a 0s WA_LOG duplicate or repair an existing 0s WA_LOG doc
        if (isWhatsApp && !isWaWeb && /^(WA_|WA_LOG-)/.test(cleanKey)) {
          const incomingPhoneKey = getCanonicalPhoneKey(formattedPhone);
          const ownerFilter = evt.deviceId
            ? { deviceId: evt.deviceId }
            : (email ? { counselorEmail: new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } : null);

          if (ownerFilter) {
            const nearbyWaCalls = await (CallModel as any).find({
              ...ownerFilter,
              channel: 'WHATSAPP',
              startTime: {
                $gte: new Date(evtStartTime.getTime() - 120_000),
                $lte: new Date(evtStartTime.getTime() + 120_000),
              },
            }).lean().exec();

            const matchedNearby = nearbyWaCalls.find((c: any) => {
              const existingPhoneKey = getCanonicalPhoneKey(getCallClientContact({ ...c, crmLeadName: undefined }).phoneNumber);
              const delta = Math.abs(new Date(c.startTime).getTime() - evtStartTime.getTime());
              if (incomingPhoneKey && existingPhoneKey) {
                return incomingPhoneKey === existingPhoneKey && delta <= 120_000;
              }
              return delta <= 30_000;
            });

            if (matchedNearby) {
              const matchedDur = Number(matchedNearby.durationSeconds || 0);
              if (matchedNearby.status === 'ANSWERED' && matchedDur > 1 && (!isAnswered || effectiveDuration <= 1)) {
                duplicates.push(cleanKey);
                continue;
              }
              if (isAnswered && effectiveDuration > 1 && matchedDur <= 1) {
                const targetKey = (matchedNearby.idempotencyKey || '').startsWith('WA_LOG-') && cleanKey.startsWith('WA_') && !cleanKey.startsWith('WA_LOG-')
                  ? cleanKey
                  : (matchedNearby.idempotencyKey || cleanKey);
                const upgradeFields: any = {
                  status: 'ANSWERED',
                  durationSeconds: effectiveDuration,
                  endTime: evt.endTime ? new Date(evt.endTime) : new Date(evtStartTime.getTime() + effectiveDuration * 1000),
                };
                if (targetKey !== matchedNearby.idempotencyKey) {
                  upgradeFields.idempotencyKey = targetKey;
                }
                if (formattedPhone && !matchedNearby.phoneNumber) {
                  upgradeFields.phoneNumber = formattedPhone;
                  upgradeFields.phoneNumberMasked = formattedPhone;
                }
                if (resolvedLeadName && resolvedLeadName !== 'Unknown' && (!matchedNearby.leadName || matchedNearby.leadName === 'Unknown')) {
                  upgradeFields.leadName = resolvedLeadName;
                }
                let upgradeUploadInfo = null;
                if (evt.hasRecording && matchedNearby.recordingStatus !== 'COMPLETED') {
                  upgradeUploadInfo = await generatePresignedUploadInfo(
                    targetKey,
                    evt.deviceId || 'ANDROID-DEVICE-PROD',
                    evt.mimeType,
                    matchedNearby.s3Key,
                    matchedNearby.audioUrl,
                  );
                  upgradeFields.recordingStatus = 'PENDING_UPLOAD';
                  upgradeFields.s3Key = upgradeUploadInfo.s3Key;
                  upgradeFields.audioUrl = upgradeUploadInfo.audioUrl;
                  upgradeFields.diagnosticReason = null;
                }
                await (CallModel as any).updateOne({ _id: matchedNearby._id }, { $set: upgradeFields });
                callsChanged = true;
                await patchCallInCache(matchedNearby._id.toString(), upgradeFields).catch(() => {});
                if (upgradeUploadInfo) {
                  uploadUrls.push({
                    idempotencyKey: cleanKey,
                    recordingId: upgradeUploadInfo.recordingId,
                    s3Key: upgradeUploadInfo.s3Key,
                    presignedPutUrl: upgradeUploadInfo.presignedPutUrl,
                    fallbackUploadUrl: upgradeUploadInfo.fallbackUploadUrl,
                  });
                }
                syncedIds.push(cleanKey);
                continue;
              }
            }
          }
        }

        let uploadInfo = null;
        const isPreUploaded = evt.recordingStatus === 'COMPLETED' && evt.audioUrl;
        const isFailedRec = evt.recordingStatus === 'FAILED';
        if (!isPreUploaded && !isFailedRec && evt.hasRecording && (!isWhatsApp || isWaWeb || (cleanKey.startsWith('WA_') && !cleanKey.includes('WEB')))) {
          uploadInfo = await generatePresignedUploadInfo(cleanKey, evt.deviceId || 'ANDROID-DEVICE-PROD', evt.mimeType);
        }

        const createdDoc = {
          organizationId: evt.organizationId || '65c1f0000000000000000001',
          deviceId: evt.deviceId || 'ANDROID-DEVICE-PROD',
          idempotencyKey: cleanKey,
          phoneNumber: formattedPhone,
          phoneNumberMasked: formattedPhone,
          direction: evt.direction || 'INCOMING',
          status: evt.status || 'ANSWERED',
          startTime: evtStartTime,
          endTime: evt.endTime ? new Date(evt.endTime) : (isOngoing ? null : new Date(evtStartTime.getTime() + (effectiveDuration * 1000))),
          durationSeconds: effectiveDuration,
          simSlot: evt.simSlot || 0,
          isPrivate: evt.isPrivate || false,
          disposition: evt.disposition || (isWaWeb ? 'WhatsApp Web Call' : (isWhatsApp ? 'WhatsApp Call' : 'Imported Phone Call')),
          channel: channelType,
          agentName: resolvedAgentName,
          counselorEmail: email,
          leadName: resolvedLeadName,
          recordingStatus: evt.recordingStatus || (uploadInfo ? 'PENDING_UPLOAD' : 'NONE'),
          diagnosticReason: evt.diagnosticReason || null,
          s3Key: evt.s3Key || uploadInfo?.s3Key || null,
          audioUrl: evt.audioUrl || uploadInfo?.audioUrl || null,
        };

        const savedCall = await (CallModel as any).create(createdDoc);
        if (!savedCall) continue;
        callsChanged = true;
        const savedDoc = savedCall.toObject ? savedCall.toObject() : savedCall;
        newlyCreatedDocs.push(savedDoc);

        existingKeyMap.set(cleanKey, savedDoc);
        callsToVerify.set(cleanKey, savedDoc);
        syncedIds.push(cleanKey);
        if (uploadInfo) {
          uploadUrls.push({
            idempotencyKey: cleanKey,
            recordingId: uploadInfo.recordingId,
            s3Key: uploadInfo.s3Key,
            presignedPutUrl: uploadInfo.presignedPutUrl,
            fallbackUploadUrl: uploadInfo.fallbackUploadUrl,
          });
        }
      } catch (evtErr: any) {
        console.error(`Error saving individual call event ${evt.idempotencyKey}:`, evtErr);
      }
    }

    // 2. Perform bulk device/agent update ONCE outside the loop
    if (deviceUpdates.size > 0) {
      for (const [deviceId, info] of Array.from(deviceUpdates.entries())) {
        try {
          const updateSet: any = {
            agentName: info.agentName,
            counselorEmail: info.email,
            lastSyncTimestamp: new Date(),
          };
          if (body.appVersion) updateSet.appVersion = body.appVersion;
          if (body.deviceModel) updateSet.deviceModel = body.deviceModel;
          if (body.androidVersion) updateSet.androidVersion = body.androidVersion;

          await (DeviceModel as any).updateOne(
            { deviceId },
            { $set: updateSet },
            { upsert: true }
          );
        } catch (e) {
          console.warn('Error updating device agent mapping in batch sync:', e);
        }
      }
    }

    // 3. Update in-memory calls cache incrementally (0ms MongoDB overhead)
    if (newlyCreatedDocs.length > 0) {
      await updateCallsCacheWithNewBatch(newlyCreatedDocs);
    }

    await scheduleCallCrmVerification(Array.from(callsToVerify.values()));

    console.log(`Batch sync completed: ${syncedIds.length} synced, ${duplicates.length} dups, ${uploadUrls.length} S3 presigned URLs generated.`);

    return NextResponse.json({
      syncedCount: syncedIds.length,
      duplicateCount: duplicates.length,
      syncedIds,
      duplicates,
      uploadUrls,
    });
  } catch (err: any) {
    console.error('Critical error in batch-sync API route:', err);
    return NextResponse.json({ message: err.message || 'Error syncing calls' }, { status: 500 });
  } finally {
    if (callsChanged) cacheDelPrefix(DASHBOARD_SUMMARY_CACHE_KEY);
  }
}
