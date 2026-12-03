const MYANMAR_DIGITS = '၀၁၂၃၄၅၆၇၈၉';

function convertMyanmarDigits(value: string) {
  return value.replace(/[၀-၉]/g, (digit) => String(MYANMAR_DIGITS.indexOf(digit)));
}

/** Convert Myanmar mobile input to the canonical 9-digit subscriber format. */
export function normalizeMyanmarPhone(value: unknown) {
  let digits = convertMyanmarDigits(String(value ?? '').trim()).replace(/\D/g, '');
  if (digits.startsWith('0095')) digits = digits.slice(4);
  else if (digits.startsWith('95')) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}

/** Myanmar mobile numbers are stored without the leading 0, e.g. 979556238. */
export function isValidMyanmarPhone(value: unknown) {
  return /^9[2-9]\d{6,8}$/.test(normalizeMyanmarPhone(value));
}

export function getMyanmarPhoneError(value: unknown) {
  const normalized = normalizeMyanmarPhone(value);
  if (!normalized) return 'Phone No is required.';
  if (!isValidMyanmarPhone(normalized)) {
    return `Invalid Phone No (${normalized}). Use a Myanmar mobile number with 8 to 10 digits in canonical format, e.g. 979556238.`;
  }
  return null;
}
