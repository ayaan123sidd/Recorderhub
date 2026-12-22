/**
 * Pharmlly CRM Lead Verification Service
 * Handles MongoDB caching, call tagging, and 1-week backfill synchronization.
 */

import { connectToDatabase } from '@/lib/db';
import { CallModel, PharmllyLeadCacheModel } from '@/lib/models';
import { searchLeadByPhone, getPhoneSearchCandidates, PharmllyLead } from '@/lib/pharmlly-client';
import { isPhoneNumberLike } from '@/lib/call-contact';

export interface VerificationResult {
  phoneNumber: string;
  isCrmLead: boolean;
  leadId?: string;
  leadName?: string;
  leadEmail?: string;
  leadStage?: string;
  leadSource?: string;
  fromCache?: boolean;
  /** Pharmlly could not be reached or errored: the number's CRM status is unknown, not "not a lead". */
  lookupFailed?: boolean;
}

export function getCanonicalPhoneKey(rawPhone: string): string {
  const candidates = getPhoneSearchCandidates(rawPhone);
  return candidates[0] || (rawPhone || '').trim().replace(/[\s\(\)\.\-]/g, '');
}

/**
 * Verifies a single phone number against Pharmlly CRM with MongoDB caching
 */
export async function verifyPhoneNumberWithCache(rawPhone: string): Promise<VerificationResult> {
  const canonicalKey = getCanonicalPhoneKey(rawPhone);
  if (!canonicalKey || canonicalKey.length < 5) {
    return {
      phoneNumber: rawPhone,
      isCrmLead: false,
    };
  }

  await connectToDatabase();

  // 1. Check local MongoDB cache (Valid for 7 days)
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  try {
    const cached = await (PharmllyLeadCacheModel as any)
      .findOne({
        phoneNumber: canonicalKey,
        checkedAt: { $gte: sevenDaysAgo },
      })
      .lean()
      .exec();

    if (cached) {
      return {
        phoneNumber: rawPhone,
        isCrmLead: Boolean(cached.isCrmLead),
        leadId: cached.leadId,
        leadName: cached.leadName,
        leadEmail: cached.leadEmail,
        leadStage: cached.leadStage,
        leadSource: cached.leadSource,
        fromCache: true,
      };
    }
  } catch (cacheErr) {
    console.warn('Pharmlly cache lookup error:', cacheErr);
  }

  // 2. Query Pharmlly API
  const apiResult = await searchLeadByPhone(rawPhone);

  const isCrmLead = Boolean(apiResult.success && apiResult.found && apiResult.lead);
  const lead: PharmllyLead | undefined = apiResult.lead;

  // 3. Upsert into MongoDB Cache (Only if API was successful, avoid caching transient auth errors)
  if (apiResult.success) {
    try {
      await (PharmllyLeadCacheModel as any).findOneAndUpdate(
        { phoneNumber: canonicalKey },
        {
          $set: {
            phoneNumber: canonicalKey,
            isCrmLead,
            leadId: lead?.id,
            leadName: lead?.name,
            leadEmail: lead?.email,
            leadStage: lead?.stage,
            leadSource: lead?.source,
            rawLeadData: apiResult.raw || null,
            checkedAt: new Date(),
          },
        },
        { upsert: true, new: true }
      ).exec();
    } catch (saveErr) {
      console.warn('Error saving Pharmlly lead cache:', saveErr);
    }
  }

  return {
    phoneNumber: rawPhone,
    isCrmLead,
    leadId: lead?.id,
    leadName: lead?.name,
    leadEmail: lead?.email,
    leadStage: lead?.stage,
    leadSource: lead?.source,
    fromCache: false,
    lookupFailed: !apiResult.success,
  };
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
  failedLookups?: number;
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
      .select('_id phoneNumber startTime isCrmLead crmLeadName')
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

    // Separate valid phone numbers from calls missing a valid phone number
    const uniquePhones: string[] = Array.from(
      new Set(
        callsInWeek
          .map((c: any) => String(c.phoneNumber || '').trim())
          .filter((p: string) => Boolean(p) && isPhoneNumberLike(p))
      )
    );
    const nonPhoneCallIds = callsInWeek
      .filter((c: any) => !isPhoneNumberLike(String(c.phoneNumber || '').trim()))
      .map((c: any) => c._id);

    let verifiedLeadsCalls = 0;
    let unverifiedCalls = 0;
    let failedLookups = 0;

    if (nonPhoneCallIds.length > 0) {
      const noPhoneRes = await (CallModel as any).updateMany(
        { _id: { $in: nonPhoneCallIds } },
        {
          $set: {
            isCrmLead: false,
            crmVerifiedAt: new Date(),
          },
          $unset: {
            crmLeadId: '',
            crmLeadName: '',
            crmLeadEmail: '',
            crmLeadStage: '',
            crmLeadSource: '',
          },
        }
      ).exec();
      unverifiedCalls += noPhoneRes.matchedCount ?? nonPhoneCallIds.length;
    }

    // Process unique numbers with parallel batching
    const BATCH_SIZE = 15;
    for (let i = 0; i < uniquePhones.length; i += BATCH_SIZE) {
      const batch = uniquePhones.slice(i, i + BATCH_SIZE);

      await Promise.all(
        batch.map(async (phone) => {
          const res = await verifyPhoneNumberWithCache(phone);
          if (res.lookupFailed) {
            // Leave these calls as they are so a later run can verify them
            failedLookups++;
            return;
          }

          // Update all calls in the 1-week window matching this phone number
          const updateData: any = {
            isCrmLead: res.isCrmLead,
            crmVerifiedAt: new Date(),
          };

          if (res.isCrmLead) {
            if (res.leadId) updateData.crmLeadId = res.leadId;
            if (res.leadName) updateData.crmLeadName = res.leadName;
            if (res.leadEmail) updateData.crmLeadEmail = res.leadEmail;
            if (res.leadStage) updateData.crmLeadStage = res.leadStage;
            if (res.leadSource) updateData.crmLeadSource = res.leadSource;
          }

          const updateResult = await (CallModel as any).updateMany(
            {
              phoneNumber: phone,
              startTime: { $gte: oneWeekAgo },
            },
            { $set: updateData }
          ).exec();

          const count = updateResult.matchedCount ?? updateResult.modifiedCount ?? 0;
          if (res.isCrmLead) {
            verifiedLeadsCalls += count;
          } else {
            unverifiedCalls += count;
          }
        })
      );

      // Brief pause between batches
      if (i + BATCH_SIZE < uniquePhones.length) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }

    return {
      success: true,
      totalCallsInWeek,
      uniqueNumbersChecked: uniquePhones.length,
      verifiedLeadsCalls,
      unverifiedCalls,
      failedLookups,
      message: `Successfully verified past 7 days of calls with Pharmlly! ${verifiedLeadsCalls} calls matched real CRM leads, and ${unverifiedCalls} calls identified as non-CRM contacts.` +
        (failedLookups > 0 ? ` ${failedLookups} numbers could not be checked because Pharmlly did not respond; run verification again later.` : ''),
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
