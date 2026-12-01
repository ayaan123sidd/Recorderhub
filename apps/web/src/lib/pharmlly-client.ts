/**
 * Pharmlly CRM REST API Client
 * Used to verify whether dialed numbers belong to genuine CRM leads or non-CRM / personal contacts.
 */

import { connectToDatabase } from '@/lib/db';
import { SystemSettingModel } from '@/lib/models';
import { isPhoneNumberLike, stripPhoneDecorators } from '@/lib/call-contact';

export interface PharmllyCredentials {
  baseUrl: string;
  accessKey: string;
  secretKey: string;
}

export interface PharmllyLead {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  stage?: string;
  source?: string;
  createdAt?: string;
}

export interface PharmllySearchResult {
  success: boolean;
  found: boolean;
  lead?: PharmllyLead;
  raw?: any;
  error?: string;
  statusCode?: number;
}

// 1. Resolve Credentials (from process.env or MongoDB SystemSettings)
export async function getPharmllyCredentials(override?: Partial<PharmllyCredentials>): Promise<PharmllyCredentials> {
  const envBaseUrl = (process.env.PHARMLLY_BASE_URL || 'https://pharmlly.com').trim().replace(/\/+$/, '');
  const envAccessKey = (process.env.PHARMLLY_API_ACCESS_KEY || process.env.PHARMLLY_ACCESS_KEY || '').trim();
  const envSecretKey = (process.env.PHARMLLY_API_SECRET_KEY || process.env.PHARMLLY_SECRET_KEY || process.env.PHARMLLY_API_KEY || '').trim();

  let baseUrl = override?.baseUrl || envBaseUrl;
  let accessKey = override?.accessKey || envAccessKey;
  let secretKey = override?.secretKey || envSecretKey;

  // Fallback to MongoDB systemsettings if not set in environment
  if (!accessKey || !secretKey) {
    try {
      await connectToDatabase();
      const [dbUrl, dbAccess, dbSecret] = await Promise.all([
        (SystemSettingModel as any).findOne({ key: 'pharmlly_base_url' }).lean().exec(),
        (SystemSettingModel as any).findOne({ key: 'pharmlly_api_access_key' }).lean().exec(),
        (SystemSettingModel as any).findOne({ key: 'pharmlly_api_secret_key' }).lean().exec(),
      ]);

      if (!override?.baseUrl && dbUrl?.value) baseUrl = String(dbUrl.value).trim().replace(/\/+$/, '');
      if (!accessKey && dbAccess?.value) accessKey = String(dbAccess.value).trim();
      if (!secretKey && dbSecret?.value) secretKey = String(dbSecret.value).trim();
    } catch (err) {
      // Ignore DB lookup errors and proceed with available env credentials
    }
  }

  return { baseUrl, accessKey, secretKey };
}

// 2. Clean and format phone candidates for search
export function getPhoneSearchCandidates(rawPhone: string): string[] {
  if (!isPhoneNumberLike(rawPhone)) return [];
  const trimmed = stripPhoneDecorators(rawPhone);

  // Remove whitespace, dashes, parentheses, dots
  const cleaned = trimmed.replace(/[\s\(\)\.\-]/g, '').replace(/^00/, '+');

  const candidates: string[] = [];

  // If starts with + (e.g. +919876543210, +923001234567)
  if (cleaned.startsWith('+')) {
    candidates.push(cleaned);
    const withoutPlus = cleaned.substring(1);
    candidates.push(withoutPlus);
    // If Indian (+91...), also test 10-digit national number
    if (cleaned.startsWith('+91') && cleaned.length === 13) {
      candidates.push(cleaned.substring(3));
    }
  } else {
    // If starts with leading 0 (e.g. 09876543210)
    if (cleaned.startsWith('0') && cleaned.length === 11) {
      const strippedZero = cleaned.substring(1);
      candidates.push(`+91${strippedZero}`);
      candidates.push(strippedZero);
      candidates.push(cleaned);
    } else if (cleaned.length === 10) {
      // Standard Indian 10-digit mobile
      candidates.push(`+91${cleaned}`);
      candidates.push(cleaned);
    } else {
      candidates.push(`+${cleaned}`);
      candidates.push(cleaned);
    }
  }

  // Deduplicate candidates preserving priority order
  return Array.from(new Set(candidates.filter(Boolean)));
}

// 3. Test Connection
export async function testPharmllyConnection(override?: Partial<PharmllyCredentials>): Promise<{ ok: boolean; message: string; totalLeads?: number }> {
  const { baseUrl, accessKey, secretKey } = await getPharmllyCredentials(override);

  if (!accessKey || !secretKey) {
    return {
      ok: false,
      message: 'Pharmlly API Access Key or Secret Key is missing. Please configure them in .env or Settings.'
    };
  }

  try {
    const url = `${baseUrl}/api/leads?limit=1&page=1`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'x-api-access-key': accessKey,
        'x-api-secret-key': secretKey,
        'Accept': 'application/json',
      },
      cache: 'no-store',
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        message: `Pharmlly API returned HTTP ${res.status} (${res.statusText}): ${errText || 'Invalid credentials or endpoint'}`
      };
    }

    const data = await res.json().catch(() => ({}));
    return {
      ok: true,
      message: `Connected successfully to Pharmlly CRM! Total leads in database: ${data.total ?? 'Unknown'}`,
      totalLeads: typeof data.total === 'number' ? data.total : undefined
    };
  } catch (err: any) {
    return {
      ok: false,
      message: `Connection failed: ${err.message || 'Network error reaching Pharmlly domain'}`
    };
  }
}

// 4. Search Lead By Phone Number
export async function searchLeadByPhone(rawPhone: string, credentialsOverride?: Partial<PharmllyCredentials>): Promise<PharmllySearchResult> {
  const { baseUrl, accessKey, secretKey } = await getPharmllyCredentials(credentialsOverride);

  if (!accessKey || !secretKey) {
    return {
      success: false,
      found: false,
      error: 'Pharmlly API credentials not configured.'
    };
  }

  const candidates = getPhoneSearchCandidates(rawPhone);
  if (candidates.length === 0) {
    return {
      success: true,
      found: false,
      error: 'Invalid or incomplete phone number'
    };
  }

  let incompleteSearch = false;
  for (const candidate of candidates) {
    try {
      const url = `${baseUrl}/api/leads?search=${encodeURIComponent(candidate)}&limit=5&page=1`;
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          'x-api-access-key': accessKey,
          'x-api-secret-key': secretKey,
          'Accept': 'application/json',
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(3000),
      });

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          return {
            success: false,
            found: false,
            statusCode: res.status,
            error: 'Authentication failed: Invalid Pharmlly x-api-access-key or x-api-secret-key'
          };
        }
        incompleteSearch = true;
        continue;
      }

      const data = await res.json().catch(() => null);
      if (!data || !Array.isArray(data.leads)) {
        incompleteSearch = true;
        continue;
      }

      const matchedLead = data.leads.find((lead: any) =>
        getPhoneSearchCandidates(String(lead['Phone Number'] || lead.phoneNumber || lead.phone || ''))[0] === candidates[0],
      );

      if (matchedLead) {
        const leadId = String(matchedLead._id || matchedLead.id || '').trim();
        const firstName = String(matchedLead['First Name'] || matchedLead.firstName || matchedLead.first_name || '').trim();
        const lastName = String(matchedLead['Last Name'] || matchedLead.lastName || matchedLead.last_name || '').trim();
        const leadName = `${firstName} ${lastName}`.trim() || String(matchedLead.name || matchedLead.leadName || '').trim();
        const leadEmail = String(matchedLead.Email || matchedLead.email || '').trim();
        const leadPhone = String(matchedLead['Phone Number'] || matchedLead.phoneNumber || matchedLead.phone || candidate).trim();
        const leadStage = String(matchedLead.leadStage || matchedLead.stage || matchedLead.status || 'Active').trim();
        const leadSource = String(matchedLead['Lead Source'] || matchedLead.leadSource || matchedLead.source || '').trim();
        const createdAt = matchedLead.createdAt || matchedLead.created_at;

        return {
          success: true,
          found: true,
          lead: {
            id: leadId,
            name: leadName,
            email: leadEmail,
            phone: leadPhone,
            stage: leadStage,
            source: leadSource,
            createdAt: createdAt ? String(createdAt) : undefined,
          },
          raw: matchedLead
        };
      }
      if (Number(data.total) > data.leads.length) incompleteSearch = true;
    } catch (err: any) {
      incompleteSearch = true;
      console.warn('Pharmlly lookup error:', err.message);
    }
  }

  // Not found in Pharmlly leads
  return {
    success: !incompleteSearch,
    found: false,
  };
}
