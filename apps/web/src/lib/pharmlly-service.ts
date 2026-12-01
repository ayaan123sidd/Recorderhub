/**
 * Pharmlly CRM Lead Verification Service
 * Handles MongoDB caching, call tagging, and 1-week backfill synchronization.
 */

import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { waitUntil } from '@vercel/functions';
import { connectToDatabase } from '@/lib/db';
import { CallModel, PharmllyLeadCacheModel } from '@/lib/models';
import { searchLeadByPhone, getPhoneSearchCandidates, PharmllyLead } from '@/lib/pharmlly-client';
import { formatDisplayPhoneNumber, getCallClientContact } from '@/lib/call-contact';

export interface VerificationResult {
  phoneNumber: string;
  isCrmLead: boolean;
  checkedAt: Date;
  leadId?: string;
  leadName?: string;
  leadEmail?: string;
  leadStage?: string;
  leadSource?: string;
  fromCache?: boolean;
}

const VERIFICATION_VERSION = 2;
const VERIFICATION_TTL = 7 * 24 * 60 * 60 * 1000;
const LOOKUP_RETRY_MS = 60_000;
const inFlightLookups = new Map<string, Promise<VerificationResult | null>>();

export const unverifiedCrmCallFields = {
  isCrmLead: null,
  crmVerifiedAt: null,
  crmVerifiedPhone: null,
  crmLeadId: null,
  crmLeadName: null,
  crmLeadEmail: null,
  crmLeadStage: null,
  crmLeadSource: null,
};

function crmVerificationCutoff() {
  return new Date(Date.now() - VERIFICATION_TTL);
}

export function getCanonicalPhoneKey(rawPhone: string): string {
  return getPhoneSearchCandidates(rawPhone)[0] || '';
}

export function hasCurrentCrmVerification(call: {
  isCrmLead?: boolean;
  crmVerifiedPhone?: string;
  crmVerifiedAt?: Date | string;
}, phone: string): boolean {
  return Boolean(typeof call.isCrmLead === 'boolean' &&
    call.crmVerifiedPhone && call.crmVerifiedPhone === getCanonicalPhoneKey(phone) &&
    call.crmVerifiedAt && Number.isFinite(new Date(call.crmVerifiedAt).getTime()));
}

export function crmCallUpdate(result: VerificationResult) {
  const fields = {
    crmLeadId: result.leadId,
    crmLeadName: result.leadName,
    crmLeadEmail: result.leadEmail,
    crmLeadStage: result.leadStage,
    crmLeadSource: result.leadSource,
  };
  return {
    $set: {
      isCrmLead: result.isCrmLead,
      crmVerifiedPhone: getCanonicalPhoneKey(result.phoneNumber),
      crmVerifiedAt: result.checkedAt,
      ...Object.fromEntries(Object.entries(fields).filter(([, value]) => Boolean(value))),
    },
    $unset: Object.fromEntries(Object.entries(fields).filter(([, value]) => !value).map(([key]) => [key, ''])),
  };
}

/**
 * Verifies a single phone number against Pharmlly CRM with MongoDB caching
 */
export async function verifyPhoneNumberWithCache(rawPhone: string): Promise<VerificationResult | null> {
  const canonicalKey = getCanonicalPhoneKey(rawPhone);
  if (!canonicalKey) return null;

  let pending = inFlightLookups.get(canonicalKey);
  if (!pending) {
    pending = lookupAndCachePhone(canonicalKey)
      .catch((err) => {
        console.warn('Pharmlly verification could not be saved:', err);
        return null;
      })
      .finally(() => inFlightLookups.delete(canonicalKey));
    inFlightLookups.set(canonicalKey, pending);
  }
  const result = await pending;
  return result ? { ...result, phoneNumber: rawPhone } : null;
}

async function lookupAndCachePhone(phoneNumber: string): Promise<VerificationResult | null> {
  await connectToDatabase();
  const cutoff = crmVerificationCutoff();
  const cache = PharmllyLeadCacheModel as any;
  const readResult = async () => {
    const row = await cache.findOne({
      phoneNumber,
      verificationVersion: VERIFICATION_VERSION,
      checkedAt: { $gte: cutoff },
      isCrmLead: { $type: 'bool' },
    }).lean().exec();
    if (!row) return null;
    return {
      phoneNumber,
      isCrmLead: row.isCrmLead,
      checkedAt: row.checkedAt,
      leadId: row.isCrmLead ? row.leadId : undefined,
      leadName: row.isCrmLead ? row.leadName : undefined,
      leadEmail: row.isCrmLead ? row.leadEmail : undefined,
      leadStage: row.isCrmLead ? row.leadStage : undefined,
      leadSource: row.isCrmLead ? row.leadSource : undefined,
      fromCache: true,
    };
  };

  const cached = await readResult();
  if (cached) return cached;

  const existing = await cache.findOne({ phoneNumber }).select('_id').lean().exec();
  const cacheId = existing?._id ?? new Types.ObjectId(createHash('sha256').update(phoneNumber).digest('hex').slice(0, 24));
  const now = new Date();
  const lookupAfter = new Date(now.getTime() + LOOKUP_RETRY_MS);
  try {
    // Use the built-in unique _id index to serialize lookups across instances.
    await cache.findOneAndUpdate({
      _id: cacheId,
      phoneNumber,
      $or: [{ lookupAfter: null }, { lookupAfter: { $lte: now } }],
      $nor: [{ verificationVersion: VERIFICATION_VERSION, checkedAt: { $gte: cutoff }, isCrmLead: { $type: 'bool' } }],
    }, { $set: { lookupAfter } }, { upsert: true }).exec();
  } catch (err: any) {
    if (err?.code === 11000) return readResult();
    throw err;
  }

  const apiResult = await searchLeadByPhone(phoneNumber);
  if (!apiResult.success) return null;
  const lead: PharmllyLead | undefined = apiResult.found ? apiResult.lead : undefined;
  const result: VerificationResult = {
    phoneNumber,
    isCrmLead: Boolean(lead),
    checkedAt: new Date(),
    leadId: lead?.id,
    leadName: lead?.name,
    leadEmail: lead?.email,
    leadStage: lead?.stage,
    leadSource: lead?.source,
    fromCache: false,
  };
  const leadFields = { leadId: result.leadId, leadName: result.leadName, leadEmail: result.leadEmail, leadStage: result.leadStage, leadSource: result.leadSource };
  const saved = await cache.updateOne({ _id: cacheId, phoneNumber, lookupAfter }, {
    $set: {
      isCrmLead: result.isCrmLead,
      checkedAt: result.checkedAt,
      verificationVersion: VERIFICATION_VERSION,
      rawLeadData: apiResult.raw || null,
      ...Object.fromEntries(Object.entries(leadFields).filter(([, value]) => Boolean(value))),
    },
    $unset: {
      lookupAfter: '',
      ...Object.fromEntries(Object.entries(leadFields).filter(([, value]) => !value).map(([key]) => [key, ''])),
    },
  }).exec();
  if (!saved.matchedCount) return readResult();

  // Another upload can encounter the lookup claim after saving its own call.
  // Apply this result to pending rows with the same normalized number.
  const displayPhone = formatDisplayPhoneNumber(phoneNumber) || phoneNumber;
  await (CallModel as any).updateMany({
    phoneNumber: { $in: [displayPhone, phoneNumber] },
    $nor: [{ crmVerifiedPhone: phoneNumber, crmVerifiedAt: { $type: 'date' }, isCrmLead: { $type: 'bool' } }],
  }, crmCallUpdate(result), { timestamps: false }).exec().catch((err: unknown) => {
    console.warn('Could not tag matching calls with the saved Pharmlly result:', err);
  });
  return result;
}

export const crmCallProjection = 'phoneNumber phoneNumberMasked phone leadName name isCrmLead crmVerifiedAt crmVerifiedPhone crmLeadName crmLeadStage crmLeadSource';

export async function verifyCallWithPharmlly(call: any) {
  const { phoneNumber } = getCallClientContact(call);
  const key = getCanonicalPhoneKey(phoneNumber);
  if (!call._id || !key) return null;
  const id = String(call._id);
  if (hasCurrentCrmVerification(call, phoneNumber)) {
    const { isCrmLead, crmVerifiedAt, crmVerifiedPhone, crmLeadName, crmLeadStage, crmLeadSource } = call;
    return { id, isCrmLead, crmVerifiedAt, crmVerifiedPhone, crmLeadName, crmLeadStage, crmLeadSource };
  }

  const result = await verifyPhoneNumberWithCache(phoneNumber);
  if (!result) return null;
  const saved = await (CallModel as any).updateOne({
    _id: call._id,
    phoneNumber: call.phoneNumber ?? null,
    phoneNumberMasked: call.phoneNumberMasked ?? null,
    phone: call.phone ?? null,
    leadName: call.leadName ?? null,
    name: call.name ?? null,
    crmVerifiedPhone: { $in: [call.crmVerifiedPhone ?? null, key] },
    crmVerifiedAt: { $in: [call.crmVerifiedAt ?? null, result.checkedAt] },
  }, crmCallUpdate(result), { timestamps: false }).exec();
  if (!saved.matchedCount) return null;
  return {
    id,
    isCrmLead: result.isCrmLead,
    crmVerifiedAt: result.checkedAt,
    crmVerifiedPhone: key,
    crmLeadName: result.leadName ?? '',
    crmLeadStage: result.leadStage ?? '',
    crmLeadSource: result.leadSource ?? '',
  };
}

export async function scheduleCallCrmVerification(calls: any[]) {
  const pendingCalls = calls.filter((call) => {
    const { phoneNumber } = getCallClientContact(call);
    return call._id && getCanonicalPhoneKey(phoneNumber) && !hasCurrentCrmVerification(call, phoneNumber);
  });
  if (pendingCalls.length === 0) return;

  const work = (async () => {
    const concurrency = 10;
    for (let start = 0; start < pendingCalls.length; start += concurrency) {
      const results = await Promise.allSettled(
        pendingCalls.slice(start, start + concurrency).map(verifyCallWithPharmlly),
      );
      for (const result of results) {
        if (result.status === 'rejected') console.warn('Error verifying saved call with Pharmlly:', result.reason);
      }
    }
  })();
  if (process.env.VERCEL === '1') {
    try {
      waitUntil(work);
      return;
    } catch (err) {
      console.warn('Could not schedule Pharmlly verification in the background:', err);
    }
  }
  await work;
}

/**
 * Synchronizes and verifies all calls from the past 1 week (7 days) against Pharmlly CRM
 */
export async function syncPastWeekCalls(): Promise<{
  success: boolean;
  totalCallsInWeek: number;
  uniqueNumbersChecked: number;
  verifiedLeadsCalls: number;
  unverifiedCalls: number;
  message: string;
  error?: string;
}> {
  try {
    await connectToDatabase();

    const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    // Fetch all calls from the last 7 days (including calls missing phone digits)
    const callsInWeek = await (CallModel as any)
      .find({
        startTime: { $gte: oneWeekAgo },
      })
      .select(crmCallProjection)
      .lean()
      .exec();

    const totalCallsInWeek = callsInWeek.length;
    if (totalCallsInWeek === 0) {
      return {
        success: true,
        totalCallsInWeek: 0,
        uniqueNumbersChecked: 0,
        verifiedLeadsCalls: 0,
        unverifiedCalls: 0,
        message: 'No calls found in the past 7 days to verify.',
      };
    }

    const uniquePhones = new Set<string>();
    let verifiedLeadsCalls = 0;
    let unverifiedCalls = 0;
    let failedLookups = 0;

    const batchSize = 10;
    for (let i = 0; i < callsInWeek.length; i += batchSize) {
      const batch = callsInWeek.slice(i, i + batchSize);
      await Promise.all(batch.map(async (call: any) => {
        const key = getCanonicalPhoneKey(getCallClientContact(call).phoneNumber);
        if (!key) return;
        uniquePhones.add(key);
        const result = await verifyCallWithPharmlly(call);
        if (!result) {
          failedLookups += 1;
        } else if (result.isCrmLead) {
          verifiedLeadsCalls += 1;
        } else {
          unverifiedCalls += 1;
        }
      }));
    }

    return {
      success: failedLookups === 0,
      totalCallsInWeek,
      uniqueNumbersChecked: uniquePhones.size,
      verifiedLeadsCalls,
      unverifiedCalls,
      message: `${verifiedLeadsCalls} calls matched CRM leads, ${unverifiedCalls} were Non-CRM, and ${totalCallsInWeek - verifiedLeadsCalls - unverifiedCalls} remain unverified.`,
    };
  } catch (err: any) {
    console.error('Error syncing past week calls with Pharmlly:', err);
    return {
      success: false,
      totalCallsInWeek: 0,
      uniqueNumbersChecked: 0,
      verifiedLeadsCalls: 0,
      unverifiedCalls: 0,
      message: 'Failed to verify past week calls with Pharmlly CRM',
      error: err.message,
    };
  }
}
