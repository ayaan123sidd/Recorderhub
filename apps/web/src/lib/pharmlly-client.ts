/**
 * Pharmlly CRM REST API Client
 * Used to verify whether dialed numbers belong to genuine CRM leads or non-CRM / personal contacts.
 */

import { connectToDatabase } from '@/lib/db';
import { SystemSettingModel } from '@/lib/models';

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

export type PharmllyCredentialSource = 'settings' | 'env' | 'none';

const cleanUrl = (v: unknown) => String(v || '').trim().replace(/\/+$/, '');

// Keys saved in Settings, cached briefly so checking many calls does not hit the DB each time
let savedKeysCache: { at: number; baseUrl: string; accessKey: string; secretKey: string } | null = null;
const SAVED_KEYS_TTL_MS = 30_000;

/** Call after saving new keys so they apply immediately. */
export function clearPharmllyCredentialCache() {
  savedKeysCache = null;
}

async function getSavedKeys() {
  if (savedKeysCache && Date.now() - savedKeysCache.at < SAVED_KEYS_TTL_MS) return savedKeysCache;
  await connectToDatabase();
  const [dbUrl, dbAccess, dbSecret] = await Promise.all([
    (SystemSettingModel as any).findOne({ key: 'pharmlly_base_url' }).lean().exec(),
    (SystemSettingModel as any).findOne({ key: 'pharmlly_api_access_key' }).lean().exec(),
    (SystemSettingModel as any).findOne({ key: 'pharmlly_api_secret_key' }).lean().exec(),
  ]);
  savedKeysCache = {
    at: Date.now(),
    baseUrl: cleanUrl(dbUrl?.value),
    accessKey: String(dbAccess?.value || '').trim(),
    secretKey: String(dbSecret?.value || '').trim(),
  };
  return savedKeysCache;
}

// 1. Resolve Credentials.
// Keys saved from the Settings page (MongoDB SystemSettings) win over the server env, so a new key
// can be applied without editing env files or restarting. The access and secret key are always
// taken as a pair from the same place, so a new access key is never mixed with an old secret key.
export async function getPharmllyCredentials(
  override?: Partial<PharmllyCredentials>
): Promise<PharmllyCredentials & { source: PharmllyCredentialSource }> {
  const envBaseUrl = cleanUrl(process.env.PHARMLLY_BASE_URL);
  const envAccessKey = (process.env.PHARMLLY_API_ACCESS_KEY || process.env.PHARMLLY_ACCESS_KEY || '').trim();
  const envSecretKey = (process.env.PHARMLLY_API_SECRET_KEY || process.env.PHARMLLY_SECRET_KEY || process.env.PHARMLLY_API_KEY || '').trim();

  let dbBaseUrl = '';
  let dbAccessKey = '';
  let dbSecretKey = '';
  try {
    const saved = await getSavedKeys();
    dbBaseUrl = saved.baseUrl;
    dbAccessKey = saved.accessKey;
    dbSecretKey = saved.secretKey;
  } catch (err) {
    // Ignore DB lookup errors and proceed with env credentials
  }

  let source: PharmllyCredentialSource = 'none';
  let accessKey = '';
  let secretKey = '';
  if (dbAccessKey && dbSecretKey) {
    source = 'settings';
    accessKey = dbAccessKey;
    secretKey = dbSecretKey;
  } else if (envAccessKey && envSecretKey) {
    source = 'env';
    accessKey = envAccessKey;
    secretKey = envSecretKey;
  }

  // A test with new keys passes both of them; never mix one new key with one stored key
  if (override?.accessKey && override?.secretKey) {
    accessKey = override.accessKey.trim();
    secretKey = override.secretKey.trim();
  }

  const baseUrl = cleanUrl(override?.baseUrl) || dbBaseUrl || envBaseUrl || 'https://pharmlly.com';
  return { baseUrl, accessKey, secretKey, source };
}

// 2. Clean and format phone candidates for search
export function getPhoneSearchCandidates(rawPhone: string): string[] {
  if (!rawPhone || typeof rawPhone !== 'string') return [];
  const trimmed = rawPhone.trim();
  if (trimmed.length < 5) return [];

  // Remove whitespace, dashes, parentheses, dots
  let cleaned = trimmed.replace(/[\s\(\)\.\-]/g, '');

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
  } else if (cleaned.startsWith('00')) {
    const withPlus = '+' + cleaned.substring(2);
    candidates.push(withPlus);
    candidates.push(cleaned);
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

  // A lookup that errored must not be reported as "not a lead": callers cache that answer for days.
  let lookupError: string | undefined;

  // Test the primary normalized candidate (e.g. +919876543210)
  for (const candidate of candidates.slice(0, 2)) {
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
        lookupError = `Pharmlly API returned HTTP ${res.status}`;
        continue;
      }

      const data = await res.json().catch(() => null);
      if (!data || !Array.isArray(data.leads) || data.leads.length === 0) {
        continue; // Try next candidate if available
      }

      // Find lead whose phone digits match the dialed number to prevent false positive substring matches
      const queryDigits = rawPhone.replace(/\D/g, '');
      const queryLast10 = queryDigits.length >= 10 ? queryDigits.slice(-10) : queryDigits;

      const matchedLead = data.leads.find((l: any) => {
        const leadRawPhone = String(l['Phone Number'] || l.phoneNumber || l.phone || '').trim();
        const leadDigits = leadRawPhone.replace(/\D/g, '');
        if (!leadDigits) return false;
        if (queryLast10.length >= 10 && leadDigits.includes(queryLast10)) return true;
        if (queryDigits && leadDigits === queryDigits) return true;
        return false;
      }) || (data.leads.length === 1 && data.total === 1 ? data.leads[0] : null);

      if (matchedLead) {
        const leadId = String(matchedLead._id || matchedLead.id || '').trim();
        const firstName = String(matchedLead['First Name'] || matchedLead.firstName || matchedLead.first_name || '').trim();
        const lastName = String(matchedLead['Last Name'] || matchedLead.lastName || matchedLead.last_name || '').trim();
        const leadName = `${firstName} ${lastName}`.trim() || String(matchedLead.name || matchedLead.leadName || 'Lead').trim();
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
    } catch (err: any) {
      console.warn(`Pharmlly lookup error for ${candidate}:`, err.message);
      lookupError = `Pharmlly lookup failed: ${err.message || 'network error'}`;
    }
  }

  if (lookupError) {
    return {
      success: false,
      found: false,
      error: lookupError,
    };
  }

  // Not found in Pharmlly leads
  return {
    success: true,
    found: false,
  };
}
