const MYANMAR_DIGITS = '၀၁၂၃၄၅၆၇၈၉';

function convertMyanmarDigits(value: string) {
  return value.replace(/[၀-၉]/g, (digit) => String(MYANMAR_DIGITS.indexOf(digit)));
}

/** Keep phone input in the canonical Myanmar subscriber format without a 0 or +95 prefix. */
export function normalizeMyanmarPhone(value: unknown) {
  return convertMyanmarDigits(String(value ?? '').trim()).replace(/\D/g, '');
}

/** Myanmar mobile numbers must be 8–10 digits and start with 9, e.g. 95057907. */
export function isValidMyanmarPhone(value: unknown) {
  return /^9[2-9]\d{6,8}$/.test(normalizeMyanmarPhone(value));
}

export function getMyanmarPhoneError(value: unknown) {
  const normalized = normalizeMyanmarPhone(value);
  if (!normalized) return 'Phone No is required.';
  if (!isValidMyanmarPhone(normalized)) {
    return `Invalid Phone No (${normalized}). Enter 8 to 10 digits starting with 9 only, without +959 or 09, e.g. 95057907 or 979556238.`;
  }
  return null;
}
