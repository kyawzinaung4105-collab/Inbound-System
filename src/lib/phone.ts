const MYANMAR_DIGITS = '၀၁၂၃၄၅၆၇၈၉';

function convertMyanmarDigits(value: string) {
  return value.replace(/[၀-၉]/g, (digit) => String(MYANMAR_DIGITS.indexOf(digit)));
}

/** Convert local 09 or Myanmar-only +959 phone input to canonical local digits. */
export function normalizeMyanmarPhone(value: unknown) {
  let digits = convertMyanmarDigits(String(value ?? '').trim()).replace(/\D/g, '');
  if (digits.startsWith('0095')) digits = digits.slice(2);
  if (digits.startsWith('95')) digits = `0${digits.slice(2)}`;
  return digits;
}

/**
 * Myanmar customer numbers may be 09 mobile numbers or 01 Yangon landlines.
 * Mobile numbers are normally 10 or 11 digits; 01 landlines are 9 or 10.
 */
export function isValidMyanmarPhone(value: unknown) {
  return /^(?:09[2-9]\d{7,8}|01\d{7,8})$/.test(normalizeMyanmarPhone(value));
}

export function getMyanmarPhoneError(value: unknown) {
  const normalized = normalizeMyanmarPhone(value);
  if (!normalized) return 'Phone No is required.';
  if (!isValidMyanmarPhone(normalized)) {
    return `Invalid Myanmar phone number (${normalized}). Use a 09 mobile number or a 01 Yangon landline number.`;
  }
  return null;
}
