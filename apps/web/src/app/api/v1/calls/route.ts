import { NextResponse } from 'next/server';
import {
  getCallsWithCache,
  rebuildCallsCache,
  formatPhoneNumber,
  normalizeCallContactFields,
  patchCallInCache,
  updateCallsCacheWithNewBatch,
  revalidateCallsCacheInBackground,
  queryCallsFromDb,
  CALLS_CACHE_KEY,
  DASHBOARD_SUMMARY_CACHE_KEY,
} from '@/lib/cache-service';
import { cacheDel, cacheDelPrefix } from '@/lib/cache';
import { connectToDatabase, withDbRetry } from '@/lib/db';
import { CallModel, DeviceModel, TeamModel, UserModel } from '@/lib/models';
import { getS3Client } from '@/lib/aws';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { buildDateMongoFilter } from '@/lib/date-range';
import { buildCallSearchOrClauses } from '@/lib/call-search';
import { getCallClientContact, INBOUND_CALL_DIRECTIONS, isUsableContactName, OUTBOUND_CALL_DIRECTIONS } from '@/lib/call-contact';
import { crmCallProjection, getCanonicalPhoneKey, hasCurrentCrmVerification, scheduleCallCrmVerification, unverifiedCrmCallFields } from '@/lib/pharmlly-service';
import mongoose from 'mongoose';
import { requireSession, requireAdmin } from '@/lib/require-session';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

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

export async function GET(req: Request) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limitParam = searchParams.get('limit') || searchParams.get('pageSize');
    const isExport = searchParams.get('export') === 'true';
    const isAll = searchParams.get('all') === 'true';
    const rowsOnly = !isExport && !isAll && searchParams.get('rowsOnly') === 'true';
    const pageSize = isExport || isAll ? 25000 : Math.min(Math.max(1, parseInt(limitParam || '10', 10)), 500);
    const skip = (page - 1) * pageSize;

    const dateRange = searchParams.get('dateRange') || searchParams.get('range') || 'All time';
    const startDateParam = searchParams.get('startDate') || searchParams.get('from');
    const endDateParam = searchParams.get('endDate') || searchParams.get('to');
    const counselorEmail = searchParams.get('counselorEmail') || searchParams.get('email');
    const agentName = searchParams.get('agentName');
    const team = searchParams.get('team');
    const search = searchParams.get('search') || searchParams.get('q');
    const channel = searchParams.get('channel');
    const anomaly = searchParams.get('anomaly') || searchParams.get('filter');
    const sortField = searchParams.get('sortField') || searchParams.get('sortBy') || 'startTime';
    const sortOrder = (searchParams.get('sortOrder') || searchParams.get('order') || 'desc').toLowerCase();

    // 1. Build MongoDB Match Filter (using andConditions to prevent filter overwrites)
    const match: any = {};
    const andConditions: any[] = [];

    // Filter out non-call text/chat message noise
    andConditions.push({ phoneNumber: { $not: /message|messages|unread|mention|group:/i } });

    // Date Range Matching
    const dateFilter = buildDateMongoFilter(dateRange, startDateParam, endDateParam);
    if (dateFilter) {
      andConditions.push({ startTime: dateFilter });
    }

    // Counselor / Agent filter (Supports single counselor or multiple manually selected profiles)
    const rawCounselorParam = (searchParams.get('counselors') || searchParams.get('agentNames') || agentName || '').trim();
    const rawEmailParam = (searchParams.get('counselorEmails') || counselorEmail || '').trim();

    const selectedCounselorNames = rawCounselorParam && rawCounselorParam !== 'All Counselors'
      ? rawCounselorParam.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    const selectedCounselorEmails = rawEmailParam
      ? rawEmailParam.split(',').map((s) => s.toLowerCase().trim()).filter(Boolean)
      : [];

    if (selectedCounselorNames.length > 0 || selectedCounselorEmails.length > 0) {
      const userQueryClauses: any[] = [];

      selectedCounselorEmails.forEach((cleanEmail) => {
        const escEmail = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        userQueryClauses.push({ email: { $regex: `^${escEmail}$`, $options: 'i' } });
      });

      selectedCounselorNames.forEach((cleanAgent) => {
        const escapedAgentPattern = cleanAgent
          .split(/\s+/)
          .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('\\s+');

        userQueryClauses.push(
          { email: { $regex: `^${cleanAgent.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } },
          {
            $expr: {
              $regexMatch: {
                input: { $concat: [{ $ifNull: ['$firstName', ''] }, ' ', { $ifNull: ['$lastName', ''] }] },
                regex: `^\\s*${escapedAgentPattern}\\s*$`,
                options: 'i',
              },
            },
          },
          {
            firstName: { $regex: `^\\s*${escapedAgentPattern}\\s*$`, $options: 'i' },
            $or: [{ lastName: { $exists: false } }, { lastName: '' }, { lastName: null }],
          }
        );
      });

      const userDocs = userQueryClauses.length > 0
        ? await (UserModel as any).find({ $or: userQueryClauses }).select('email _id firstName lastName').lean().exec()
        : [];

      const matchedEmails = new Set<string>();
      selectedCounselorEmails.forEach((em) => matchedEmails.add(em));
      userDocs.forEach((u: any) => {
        if (u.email) matchedEmails.add(u.email.toLowerCase().trim());
      });

      const matchedUserIds = userDocs.map((u: any) => u._id ? u._id.toString() : '').filter(Boolean);

      const deviceQueryClauses: any[] = [];
      if (matchedUserIds.length > 0) {
        deviceQueryClauses.push({ userId: { $in: matchedUserIds } });
      }
      if (matchedEmails.size > 0) {
        deviceQueryClauses.push({ counselorEmail: { $in: Array.from(matchedEmails) } });
      }

      selectedCounselorNames.forEach((cleanAgent) => {
        const escapedAgentPattern = cleanAgent
          .split(/\s+/)
          .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('\\s+');
        deviceQueryClauses.push({ agentName: { $regex: `^\\s*${escapedAgentPattern}\\s*$`, $options: 'i' } });
      });

      const deviceDocs = deviceQueryClauses.length > 0
        ? await (DeviceModel as any).find({ $or: deviceQueryClauses }).select('deviceId').lean().exec()
        : [];

      const matchedDeviceIds = deviceDocs.map((d: any) => d.deviceId).filter(Boolean);

      const orClauses: any[] = [];
      if (matchedEmails.size > 0) {
        Array.from(matchedEmails).forEach((em: string) => {
          const esc = em.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          orClauses.push({ counselorEmail: { $regex: `^${esc}$`, $options: 'i' } });
        });
      }

      selectedCounselorNames.forEach((cleanAgent) => {
        const escapedAgentPattern = cleanAgent
          .split(/\s+/)
          .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('\\s+');
        orClauses.push(
          { agentName: { $regex: `^\\s*${escapedAgentPattern}\\s*$`, $options: 'i' } },
          { counselorName: { $regex: `^\\s*${escapedAgentPattern}\\s*$`, $options: 'i' } }
        );
      });

      if (matchedDeviceIds.length > 0) {
        orClauses.push({ deviceId: { $in: matchedDeviceIds } });
      }

      if (orClauses.length > 0) {
        andConditions.push({ $or: orClauses });
      }
    }

    // Team filter (resolves team members dynamically from Team and User models)
    if (team && team !== 'All Teams') {
      const cleanTeam = team.trim();
      const teamDoc = await (TeamModel as any).findOne({ name: { $regex: `^${cleanTeam}$`, $options: 'i' } }).lean().exec();
      const teamMembers: string[] = [];
      if (teamDoc) {
        if (Array.isArray(teamDoc.members)) {
          teamDoc.members.forEach((m: string) => {
            if (m && m.trim()) teamMembers.push(m.trim());
          });
        }
        if (teamDoc.admin) teamMembers.push(teamDoc.admin.trim());
        if (teamDoc.teamLeadEmail) teamMembers.push(teamDoc.teamLeadEmail.trim());
      }
      const usersInTeam = await (UserModel as any).find({ team: { $regex: `^${cleanTeam}$`, $options: 'i' } }).lean().exec();
      usersInTeam.forEach((u: any) => {
        if (u.email) teamMembers.push(u.email);
        if (u.firstName) teamMembers.push(u.firstName);
        if (u.firstName && u.lastName) teamMembers.push(`${u.firstName} ${u.lastName}`.trim());
      });

      const memberRegexes = Array.from(new Set(teamMembers)).filter(Boolean).map((m) => ({
        $regex: m,
        $options: 'i',
      }));

      const teamOrClauses: any[] = [
        { team: { $regex: `^${cleanTeam}$`, $options: 'i' } },
        { teamName: { $regex: `^${cleanTeam}$`, $options: 'i' } },
        { department: { $regex: `^${cleanTeam}$`, $options: 'i' } },
      ];

      memberRegexes.forEach((r) => {
        teamOrClauses.push({ agentName: r });
        teamOrClauses.push({ counselorEmail: r });
        teamOrClauses.push({ counselorName: r });
        teamOrClauses.push({ userName: r });
      });

      andConditions.push({ $or: teamOrClauses });
    }

    if (channel) {
      andConditions.push({ channel: channel.toUpperCase().trim() });
    }

    // Tab / Anomaly Filter
    const crmStatus = (searchParams.get('crmStatus') || '').toUpperCase().trim();
    const currentCrm = {
      crmVerifiedPhone: { $type: 'string', $ne: '' },
      crmVerifiedAt: { $type: 'date' },
    };
    const currentCrmExpression = {
      $and: [
        { $eq: [{ $type: '$crmVerifiedPhone' }, 'string'] },
        { $ne: ['$crmVerifiedPhone', ''] },
        { $eq: [{ $type: '$crmVerifiedAt' }, 'date'] },
      ],
    };
    if (crmStatus === 'VERIFIED' || anomaly === 'verified_leads') {
      andConditions.push({ ...currentCrm, isCrmLead: true });
    } else if (crmStatus === 'UNVERIFIED' || crmStatus === 'NON_CRM' || anomaly === 'non_crm') {
      andConditions.push({ ...currentCrm, isCrmLead: false });
    } else if (anomaly === 'whatsapp') {
      andConditions.push({
        $or: [
          { channel: 'WHATSAPP' },
          { channel: 'WHATSAPP_WEB' },
          { disposition: { $regex: /whatsapp/i } },
          { disposition: { $regex: /web/i } },
          { idempotencyKey: { $regex: /^WA_/i } },
        ],
      });
    } else if (anomaly === 'sim') {
      andConditions.push({
        channel: { $nin: ['WHATSAPP', 'WHATSAPP_WEB'] },
        disposition: { $not: /(whatsapp|web)/i },
        idempotencyKey: { $not: /^WA_/i },
      });
    } else if (anomaly === 'unanswered') {
      andConditions.push({ status: { $ne: 'ANSWERED' } });
    } else if (anomaly === 'bookmarked') {
      andConditions.push({
        $or: [
          { isBookmarked: true },
          { rating: { $gt: 0 } },
        ],
      });
    } else if (anomaly === 'recordings') {
      andConditions.push({
        $or: [
          { recordingStatus: { $in: ['COMPLETED', 'PENDING_UPLOAD'] } },
          { s3Key: { $type: 'string', $ne: '' } },
          { audioUrl: { $type: 'string', $ne: '' } },
        ],
      });
    }

    // Search Query (Phone, Contact Name, Counselor Name)
    if (search && search.trim()) {
      andConditions.push({
        $or: buildCallSearchOrClauses(search, ['leadName', 'agentName'], ['phoneNumber', 'phoneNumberMasked']),
      });
    }

    if (andConditions.length > 0) {
      match.$and = andConditions;
    }

    // 2. Sorting Stage
    const sortStage: any = {};
    const sortDirection = sortOrder === 'asc' ? 1 : -1;

    switch (sortField) {
      case 'duration':
        sortStage.durationSeconds = sortDirection;
        break;
      case 'user':
        sortStage.agentName = sortDirection;
        break;
      case 'phone':
        sortStage.phoneNumber = sortDirection;
        break;
      case 'name':
        sortStage.leadName = sortDirection;
        break;
      case 'direction':
        sortStage.direction = sortDirection;
        break;
      case 'status':
        sortStage.status = sortDirection;
        break;
      case 'type':
        sortStage.channel = sortDirection;
        break;
      case 'startTime':
      default:
        sortStage.startTime = sortDirection;
        sortStage.createdAt = sortDirection;
        break;
    }

    const rowStages = [
      { $sort: sortStage },
      { $skip: skip },
      { $limit: pageSize },
      {
        $project: {
          idempotencyKey: 1,
          userId: 1,
          phoneNumber: 1,
          phoneNumberMasked: 1,
          phone: 1,
          direction: 1,
          status: 1,
          startTime: 1,
          endTime: 1,
          durationSeconds: 1,
          simSlot: 1,
          isPrivate: 1,
          disposition: 1,
          channel: 1,
          agentName: 1,
          counselorEmail: 1,
          counselorName: 1,
          leadName: 1,
          name: 1,
          recordingStatus: 1,
          diagnosticReason: 1,
          s3Key: 1,
          audioUrl: 1,
          notes: 1,
          rating: 1,
          isBookmarked: 1,
          team: 1,
          deviceId: 1,
          isCrmLead: 1,
          crmLeadId: 1,
          crmLeadName: 1,
          crmLeadEmail: 1,
          crmLeadStage: 1,
          crmLeadSource: 1,
          crmVerifiedAt: 1,
          crmVerifiedPhone: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      },
    ];

    const formatCalls = (calls: any[]) => calls.map((c: any) => {
      const normalized = getCallClientContact({ ...c, crmLeadName: undefined });
      c.phoneNumber = normalized.phoneNumber;
      c.phoneNumberMasked = normalized.phoneNumberMasked;
      c.crmVerificationCurrent = hasCurrentCrmVerification(c, normalized.phoneNumber);
      c.leadName = c.crmVerificationCurrent && c.isCrmLead && isUsableContactName(c.crmLeadName)
        ? c.crmLeadName
        : normalized.leadName;
      const isAns = (c.status || 'ANSWERED').toUpperCase() === 'ANSWERED';
      if (!isAns) {
        c.durationSeconds = 0;
      }
      return c;
    });

    if (rowsOnly) {
      const rows = await withDbRetry<any[]>(() => (CallModel as any).aggregate([{ $match: match }, ...rowStages]));
      return NextResponse.json({ calls: formatCalls(rows), page, pageSize }, {
        headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' },
      });
    }

    // Compute statistics alongside the call rows for the full response.
    const facetResult = await withDbRetry(async () => {
      const [res] = await (CallModel as any).aggregate([
        { $match: match },
        {
          $facet: {
            stats: [
              {
                $group: {
                  _id: null,
                  totalCount: { $sum: 1 },
                  totalDuration: {
                    $sum: {
                      $cond: [
                        { $eq: [{ $toUpper: '$status' }, 'ANSWERED'] },
                        { $ifNull: ['$durationSeconds', 0] },
                        0,
                      ],
                    },
                  },
                  outboundCount: {
                    $sum: {
                      $cond: [
                        { $in: [{ $toUpper: '$direction' }, OUTBOUND_CALL_DIRECTIONS] },
                        1,
                        0,
                      ],
                    },
                  },
                  outboundDuration: {
                    $sum: {
                      $cond: [
                        {
                          $and: [
                            { $in: [{ $toUpper: '$direction' }, OUTBOUND_CALL_DIRECTIONS] },
                            { $eq: [{ $toUpper: '$status' }, 'ANSWERED'] },
                          ],
                        },
                        { $ifNull: ['$durationSeconds', 0] },
                        0,
                      ],
                    },
                  },
                  inboundCount: {
                    $sum: {
                      $cond: [
                        { $in: [{ $toUpper: '$direction' }, INBOUND_CALL_DIRECTIONS] },
                        1,
                        0,
                      ],
                    },
                  },
                  inboundDuration: {
                    $sum: {
                      $cond: [
                        {
                          $and: [
                            { $in: [{ $toUpper: '$direction' }, INBOUND_CALL_DIRECTIONS] },
                            { $eq: [{ $toUpper: '$status' }, 'ANSWERED'] },
                          ],
                        },
                        { $ifNull: ['$durationSeconds', 0] },
                        0,
                      ],
                    },
                  },
                  answeredCount: {
                    $sum: {
                      $cond: [{ $eq: [{ $toUpper: '$status' }, 'ANSWERED'] }, 1, 0],
                    },
                  },
                  unansweredCount: {
                    $sum: {
                      $cond: [{ $ne: [{ $toUpper: '$status' }, 'ANSWERED'] }, 1, 0],
                    },
                  },
                  waCount: {
                    $sum: {
                      $cond: [
                        {
                          $or: [
                            { $eq: [{ $toUpper: '$channel' }, 'WHATSAPP'] },
                            { $eq: [{ $toUpper: '$channel' }, 'WHATSAPP_WEB'] },
                            { $regexMatch: { input: { $ifNull: ['$disposition', ''] }, regex: /whatsapp/i } },
                            { $regexMatch: { input: { $ifNull: ['$disposition', ''] }, regex: /web/i } },
                            { $regexMatch: { input: { $ifNull: ['$idempotencyKey', ''] }, regex: /^WA_/i } },
                          ],
                        },
                        1,
                        0,
                      ],
                    },
                  },
                  simCount: {
                    $sum: {
                      $cond: [
                        {
                          $and: [
                            { $ne: [{ $toUpper: '$channel' }, 'WHATSAPP'] },
                            { $ne: [{ $toUpper: '$channel' }, 'WHATSAPP_WEB'] },
                            { $not: { $regexMatch: { input: { $ifNull: ['$disposition', ''] }, regex: /whatsapp/i } } },
                            { $not: { $regexMatch: { input: { $ifNull: ['$disposition', ''] }, regex: /web/i } } },
                            { $not: { $regexMatch: { input: { $ifNull: ['$idempotencyKey', ''] }, regex: /^WA_/i } } },
                          ],
                        },
                        1,
                        0,
                      ],
                    },
                  },
                  verifiedLeadsCount: {
                    $sum: {
                      $cond: [{ $and: [currentCrmExpression, { $eq: ['$isCrmLead', true] }] }, 1, 0],
                    },
                  },
                  nonCrmCount: {
                    $sum: {
                      $cond: [{ $and: [currentCrmExpression, { $eq: ['$isCrmLead', false] }] }, 1, 0],
                    },
                  },
                  unverifiedCrmCount: {
                    $sum: {
                      $cond: [
                        {
                          $or: [{ $not: [currentCrmExpression] }, { $ne: [{ $type: '$isCrmLead' }, 'bool'] }],
                        },
                        1,
                        0,
                      ],
                    },
                  },
                },
              },
            ],
            calls: rowStages,
          },
        },
      ]);
      return res;
    });

    const rawStats = facetResult?.stats?.[0] || {
      totalCount: 0,
      totalDuration: 0,
      outboundCount: 0,
      outboundDuration: 0,
      inboundCount: 0,
      inboundDuration: 0,
      answeredCount: 0,
      unansweredCount: 0,
      waCount: 0,
      simCount: 0,
      verifiedLeadsCount: 0,
      nonCrmCount: 0,
      unverifiedCrmCount: 0,
    };

    const totalRecords = rawStats.totalCount || 0;
    const totalPages = Math.ceil(totalRecords / pageSize) || 1;

    const formatDuration = (totalSec: number) => {
      const hours = Math.floor(totalSec / 3600);
      const mins = Math.floor((totalSec % 3600) / 60);
      const secs = totalSec % 60;
      if (hours > 0) return `${hours}h ${mins}m`;
      if (mins > 0) return `${mins}m ${secs}s`;
      return `${secs}s`;
    };

    const formattedCalls = formatCalls(facetResult?.calls || []);

    const stats = {
      totalCount: totalRecords,
      totalDurSec: rawStats.totalDuration,
      totalTalkTimeStr: formatDuration(rawStats.totalDuration),
      outboundCount: rawStats.outboundCount,
      outboundDurSec: rawStats.outboundDuration,
      outboundTalkTimeStr: formatDuration(rawStats.outboundDuration),
      inboundCount: rawStats.inboundCount,
      inboundDurSec: rawStats.inboundDuration,
      inboundTalkTimeStr: formatDuration(rawStats.inboundDuration),
      answeredCount: rawStats.answeredCount,
      unansweredCount: rawStats.unansweredCount,
      simCount: rawStats.simCount,
      waCount: rawStats.waCount,
      verifiedLeadsCount: rawStats.verifiedLeadsCount || 0,
      nonCrmCount: rawStats.nonCrmCount || 0,
      unverifiedCrmCount: rawStats.unverifiedCrmCount || 0,
      mismatchCount: 0,
    };

    const responsePayload = {
      calls: formattedCalls,
      totalRecords,
      totalPages,
      page,
      pageSize,
      totalCount: totalRecords,
      stats,
    };

    const res = NextResponse.json(responsePayload);
    res.headers.set('Access-Control-Allow-Origin', '*');
    res.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.headers.set('X-Total-Count', String(totalRecords));
    return res;
  } catch (err: any) {
    console.error('Error in GET /api/v1/calls:', err);
    const errRes = NextResponse.json({ calls: [], totalRecords: 0, totalPages: 1, page: 1, pageSize: 10, totalCount: 0, stats: null }, { status: 200 });
    errRes.headers.set('Access-Control-Allow-Origin', '*');
    return errRes;
  }
}

/**
 * POST /api/v1/calls - Manually add a call log (Super Admin)
 */
export async function POST(req: Request) {
  const auth = await requireSession(req, ['SUPER_ADMIN']);
  if (!auth.ok) return auth.response;
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ message: 'Enter the call log details.' }, { status: 400 });
    }

    const rawPhone = String(body.phoneNumber || body.phone || body.phoneNumberMasked || '').trim();
    const channel = String(body.channel || 'CELLULAR').trim().toUpperCase();
    const normalized = normalizeCallContactFields(rawPhone, body.leadName || body.name);
    const formattedPhone = normalized.phoneNumber;
    if (!formattedPhone) {
      return NextResponse.json({ message: 'Enter a valid customer phone number.' }, { status: 400 });
    }

    const agentName = String(body.agentName || body.counselorName || 'Counselor Agent').trim();
    const leadName = normalized.leadName;
    const direction = String(body.direction || 'OUTGOING').trim().toUpperCase();
    const status = String(body.status || 'ANSWERED').trim().toUpperCase();
    if (!agentName || !['CELLULAR', 'WHATSAPP', 'WHATSAPP_WEB'].includes(channel) ||
      !['OUTGOING', 'INCOMING'].includes(direction) ||
      !['ANSWERED', 'UNANSWERED', 'MISSED', 'REJECTED'].includes(status)) {
      return NextResponse.json({ message: 'Enter a counselor and valid call type, direction, and status.' }, { status: 400 });
    }

    const durationSeconds = status === 'ANSWERED' ? Number(body.durationSeconds ?? 0) : 0;
    if (!Number.isSafeInteger(durationSeconds) || durationSeconds < 0) {
      return NextResponse.json({ message: 'Enter a call duration in whole seconds.' }, { status: 400 });
    }
    const startTime = body.startTime ? new Date(body.startTime) : new Date();
    const endTime = new Date(startTime.getTime() + durationSeconds * 1000);
    if (!Number.isFinite(endTime.getTime())) {
      return NextResponse.json({ message: 'Enter a valid call date, time, and duration.' }, { status: 400 });
    }
    const disposition = body.disposition || body.notes || 'Manual Call Record';
    const idempotencyKey = `MANUAL_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

    const newCallData = {
      organizationId: '65c1f0000000000000000001',
      idempotencyKey,
      phoneNumber: formattedPhone,
      phoneNumberMasked: formattedPhone,
      phoneNumberHash: '',
      agentName,
      leadName,
      channel,
      direction,
      status,
      durationSeconds,
      startTime,
      endTime,
      disposition,
      notes: body.notes || '',
      team: body.team || body.teamName || '',
      recordingStatus: 'NONE',
      deviceId: 'MANUAL-SUPERADMIN-ENTRY',
      isPrivate: false,
    };

    await connectToDatabase();
    const createdCall = await (CallModel as any).create(newCallData);
    cacheDelPrefix(DASHBOARD_SUMMARY_CACHE_KEY);

    // Update in-memory cache incrementally
    const savedCall = createdCall.toObject ? createdCall.toObject() : createdCall;
    await updateCallsCacheWithNewBatch([savedCall]);
    await scheduleCallCrmVerification([savedCall]);

    const res = NextResponse.json({
      success: true,
      call: createdCall,
    });
    res.headers.set('Access-Control-Allow-Origin', '*');
    return res;
  } catch (err: any) {
    console.error('Error creating manual call log:', err);
    return NextResponse.json({ message: err.message || 'Error creating call log' }, { status: 500 });
  }
}

/**
 * PUT /api/v1/calls - Edit any call log & edit any phone number (Super Admin)
 */
export async function PUT(req: Request) {
  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;
  try {
    await connectToDatabase();
    const { searchParams } = new URL(req.url);
    const paramId = searchParams.get('id');
    const body = await req.json().catch(() => ({}));
    const targetId = paramId || body.id || body._id || body.idempotencyKey;

    if (!targetId) {
      return NextResponse.json({ message: 'Call ID or idempotencyKey required for update' }, { status: 400 });
    }

    const updateFields: any = {};
    if (body.phoneNumber !== undefined || body.phone !== undefined) {
      const raw = (body.phoneNumber || body.phone || '').trim();
      const formatted = formatPhoneNumber(raw) || raw;
      updateFields.phoneNumber = formatted;
      updateFields.phoneNumberMasked = formatted;
    }
    if (body.leadName !== undefined || body.name !== undefined) {
      updateFields.leadName = (body.leadName || body.name || '').trim();
    }
    if (body.agentName !== undefined || body.counselorName !== undefined) {
      updateFields.agentName = (body.agentName || body.counselorName || '').trim();
    }
    if (body.channel !== undefined) {
      updateFields.channel = (body.channel || 'CELLULAR').toUpperCase();
    }
    if (body.direction !== undefined) {
      updateFields.direction = (body.direction || 'OUTGOING').toUpperCase();
    }
    if (body.status !== undefined) {
      updateFields.status = (body.status || 'ANSWERED').toUpperCase();
      if (updateFields.status !== 'ANSWERED') {
        updateFields.durationSeconds = 0;
      }
    }
    if (body.durationSeconds !== undefined) {
      updateFields.durationSeconds = Math.max(0, Number(body.durationSeconds || 0));
    }
    if (body.startTime !== undefined) {
      updateFields.startTime = new Date(body.startTime);
    }
    if (body.disposition !== undefined) {
      updateFields.disposition = body.disposition;
    }
    if (body.notes !== undefined) {
      updateFields.notes = body.notes;
    }
    if (body.team !== undefined || body.teamName !== undefined) {
      updateFields.team = body.team || body.teamName;
    }

    // Robust filter matching for ObjectId or idempotencyKey string
    const isHex24 = typeof targetId === 'string' && /^[0-9a-fA-F]{24}$/.test(targetId);
    let filter: Record<string, any> = isHex24
      ? { $or: [{ _id: new mongoose.Types.ObjectId(targetId) }, { idempotencyKey: targetId }] }
      : { idempotencyKey: targetId };

    if (updateFields.phoneNumber !== undefined) {
      const previous = await (CallModel as any).findOne(filter).select(crmCallProjection).lean().exec();
      if (!previous) {
        return NextResponse.json({ message: 'Call log not found' }, { status: 404 });
      }
      const updatedContact = getCallClientContact({ ...previous, ...updateFields });
      if (getCanonicalPhoneKey(getCallClientContact(previous).phoneNumber) !== getCanonicalPhoneKey(updatedContact.phoneNumber)) {
        Object.assign(updateFields, unverifiedCrmCallFields);
      }
      filter = { _id: previous._id, phoneNumber: previous.phoneNumber ?? null };
    }

    const updatedCall = await (CallModel as any).findOneAndUpdate(
      filter,
      { $set: updateFields },
      { new: true }
    ).lean().exec();

    if (!updatedCall) {
      return NextResponse.json({ message: 'Call log not found' }, { status: 404 });
    }

    // Patch cache incrementally
    await patchCallInCache(targetId, updateFields).catch(() => { });
    await scheduleCallCrmVerification([updatedCall]);

    const res = NextResponse.json({
      success: true,
      call: updatedCall,
    });
    res.headers.set('Access-Control-Allow-Origin', '*');
    return res;
  } catch (err: any) {
    console.error('Error updating call log:', err);
    return NextResponse.json({ message: err.message || 'Error updating call log' }, { status: 500 });
  }
}

/**
 * DELETE /api/v1/calls - Delete any call log & associated S3 audio (Super Admin)
 */
export async function DELETE(req: Request) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    await connectToDatabase();
    const { searchParams } = new URL(req.url);
    const paramId = searchParams.get('id');
    const body = await req.json().catch(() => ({}));
    const targetId = paramId || body.id || body._id || body.idempotencyKey;

    if (!targetId) {
      return NextResponse.json({ message: 'Call ID or idempotencyKey required for deletion' }, { status: 400 });
    }

    // Robust filter matching for ObjectId or idempotencyKey string
    const isHex24 = typeof targetId === 'string' && /^[0-9a-fA-F]{24}$/.test(targetId);
    const filter = isHex24
      ? { $or: [{ _id: new mongoose.Types.ObjectId(targetId) }, { idempotencyKey: targetId }] }
      : { idempotencyKey: targetId };

    const callToDelete = await (CallModel as any).findOne(filter).lean().exec();

    if (!callToDelete) {
      return NextResponse.json({ message: 'Call log not found' }, { status: 404 });
    }

    // If call has S3 audio file, delete it from AWS S3
    if (callToDelete.s3Key) {
      const s3Info = getS3Client();
      if (s3Info) {
        try {
          const delCmd = new DeleteObjectCommand({
            Bucket: s3Info.bucket,
            Key: callToDelete.s3Key,
          });
          await s3Info.client.send(delCmd);
          console.log(`Deleted S3 recording for call ${targetId}: ${callToDelete.s3Key}`);
        } catch (s3Err) {
          console.warn(`Could not delete S3 audio for call ${targetId}:`, s3Err);
        }
      }
    }

    // Delete from MongoDB
    await (CallModel as any).deleteOne(filter).exec();

    // Invalidate in-memory cache immediately
    await cacheDel(CALLS_CACHE_KEY).catch(() => { });
    revalidateCallsCacheInBackground();

    const res = NextResponse.json({
      success: true,
      deletedId: targetId,
      deletedCall: callToDelete,
    });
    res.headers.set('Access-Control-Allow-Origin', '*');
    return res;
  } catch (err: any) {
    console.error('Error deleting call log:', err);
    return NextResponse.json({ message: err.message || 'Error deleting call log' }, { status: 500 });
  }
}
