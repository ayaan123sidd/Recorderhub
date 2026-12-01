const PLACEHOLDER_CONTACT_NAMES = new Set([
  'whatsapp contact',
  'incoming call',
  'contact',
  'unknown',
  'unknown contact',
  'no number',
]);

export const INBOUND_CALL_DIRECTIONS = ['INCOMING', 'INBOUND', 'MISSED', 'REJECTED', 'BLOCKED'];
export const OUTBOUND_CALL_DIRECTIONS = ['OUTGOING', 'OUTBOUND'];

export function getCallDirection(raw?: string | null): 'INCOMING' | 'OUTGOING' | null {
  const direction = (raw || '').trim().toUpperCase();
  if (INBOUND_CALL_DIRECTIONS.includes(direction)) return 'INCOMING';
  if (OUTBOUND_CALL_DIRECTIONS.includes(direction)) return 'OUTGOING';
  return null;
}

export function stripPhoneDecorators(raw?: string | null): string {
  return String(raw || '')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/\u00a0/g, ' ')
    .trim()
    .replace(/^tel:/i, '')
    .replace(/@(?:c\.us|s\.whatsapp\.net|lid|g\.us|broadcast)$/i, '')
    .trim();
}

export function isPhoneNumberLike(raw?: string | null): boolean {
  const s = stripPhoneDecorators(raw);
  if (!s || PLACEHOLDER_CONTACT_NAMES.has(s.toLowerCase()) || /^(?:ic|wds)[-_]/i.test(s)) {
    return false;
  }
  if (!/^\+?[\d\s().-]+$/.test(s) || /@lid\s*$/i.test(raw || '')) return false;
  const digits = s.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

export function isUsableContactName(raw?: string | null): boolean {
  const s = String(raw || '').trim();
  if (!s || PLACEHOLDER_CONTACT_NAMES.has(s.toLowerCase()) || /^(?:ic|wds)[-_]/i.test(s)) {
    return false;
  }
  return /\p{L}/u.test(stripPhoneDecorators(s)) && !isPhoneNumberLike(s);
}

/**
 * Formats domestic and international phone numbers while preserving country codes.
 * Rejects plain alphabetic names so names are never formatted as phone numbers.
 */
export function formatDisplayPhoneNumber(rawPhone?: string | null): string {
  if (!rawPhone) return '';
  const trimmed = stripPhoneDecorators(rawPhone).replace(/^00(?=\d)/, '+');
  if (!trimmed) return '';
  if (/[a-zA-Z]/.test(trimmed)) return '';

  if (trimmed.startsWith('+')) {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length < 7) return '';
    if (digits.startsWith('92') && digits.length === 12) return `+92 ${digits.slice(2, 5)} ${digits.slice(5)}`;
    if (digits.startsWith('91') && digits.length === 12) return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
    if (digits.startsWith('1') && digits.length === 11) return `+1 ${digits.slice(1, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
    if (digits.startsWith('44') && digits.length >= 12) return `+44 ${digits.slice(2, 6)} ${digits.slice(6)}`;
    if (digits.startsWith('971') && digits.length >= 11) return `+971 ${digits.slice(3, 5)} ${digits.slice(5)}`;
    if (digits.startsWith('966') && digits.length >= 11) return `+966 ${digits.slice(3, 5)} ${digits.slice(5)}`;
    if (digits.startsWith('61') && digits.length >= 11) return `+61 ${digits.slice(2, 5)} ${digits.slice(5)}`;
    return `+${digits}`;
  }

  const digitsOnly = trimmed.replace(/\D/g, '');
  if (digitsOnly.startsWith('92') && digitsOnly.length === 12) return `+92 ${digitsOnly.slice(2, 5)} ${digitsOnly.slice(5)}`;
  if (digitsOnly.startsWith('91') && digitsOnly.length === 12) return `+91 ${digitsOnly.slice(2, 7)} ${digitsOnly.slice(7)}`;
  if (digitsOnly.startsWith('1') && digitsOnly.length === 11) return `+1 ${digitsOnly.slice(1, 4)} ${digitsOnly.slice(4, 7)} ${digitsOnly.slice(7)}`;
  if (digitsOnly.startsWith('0') && digitsOnly.length === 11) {
    const c10 = digitsOnly.slice(1);
    return `+91 ${c10.slice(0, 5)} ${c10.slice(5)}`;
  }
  if (digitsOnly.length === 10) return `+91 ${digitsOnly.slice(0, 5)} ${digitsOnly.slice(5)}`;
  if (digitsOnly.length > 10 && digitsOnly.length <= 15) return `+${digitsOnly}`;
  return digitsOnly.length >= 7 ? trimmed : '';
}

/**
 * Separates caller phoneNumber and saved leadName across UI, API, and cache:
 * - Never keeps a contact name inside `phoneNumber` / `phoneNumberMasked`.
 * - Marks `leadName` as `'Unknown'` whenever no saved non-numeric contact name exists.
 */
export function normalizeCallContactFields(
  rawPhone?: string | null,
  rawName?: string | null,
  crmLeadName?: string | null,
): { phoneNumber: string; phoneNumberMasked: string; leadName: string } {
  const cleanPhoneInput = stripPhoneDecorators(rawPhone);
  const cleanNameInput = String(rawName || '').trim();
  const cleanCrmName = String(crmLeadName || '').trim();

  let phoneNumber = '';
  if (isPhoneNumberLike(rawPhone)) {
    phoneNumber = formatDisplayPhoneNumber(cleanPhoneInput) || cleanPhoneInput;
  } else if (isPhoneNumberLike(cleanNameInput)) {
    const strippedName = stripPhoneDecorators(cleanNameInput);
    phoneNumber = formatDisplayPhoneNumber(strippedName) || strippedName;
  }

  let leadName = 'Unknown';
  if (isUsableContactName(cleanCrmName)) {
    leadName = cleanCrmName;
  } else if (isUsableContactName(cleanNameInput)) {
    leadName = cleanNameInput;
  } else if (!cleanNameInput && isUsableContactName(rawPhone)) {
    leadName = String(rawPhone).trim();
  }

  return {
    phoneNumber,
    phoneNumberMasked: phoneNumber,
    leadName,
  };
}

export function getCallClientContact(call: {
  phoneNumber?: string | null;
  phoneNumberMasked?: string | null;
  phone?: string | null;
  leadName?: string | null;
  name?: string | null;
  crmLeadName?: string | null;
}) {
  const phoneFields = [call.phoneNumber, call.phoneNumberMasked, call.phone];
  const nameFields = [call.leadName, call.name];
  return normalizeCallContactFields(
    [...phoneFields, ...nameFields].find(isPhoneNumberLike),
    [...nameFields, ...phoneFields].find(isUsableContactName),
    call.crmLeadName,
  );
}
