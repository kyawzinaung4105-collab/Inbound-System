const MYANMAR_DIGITS = '၀၁၂၃၄၅၆၇၈၉';

function convertMyanmarDigits(value: string) {
  return value.replace(/[၀-၉]/g, (digit) => String(MYANMAR_DIGITS.indexOf(digit)));
}

/** Convert common Myanmar phone input forms to a digits-only local number. */
export function normalizeMyanmarPhone(value: unknown) {
  let digits = convertMyanmarDigits(String(value ?? '').trim()).replace(/\D/g, '');

  // Accept +95 9..., 0095 9..., and convert them to the local 09... form.
  if (digits.startsWith('0095')) digits = digits.slice(2);
  if (digits.startsWith('95')) digits = `0${digits.slice(2)}`;

  return digits;
}

/**
 * Myanmar mobile numbers use the local 09 prefix and are normally 10 or 11
 * digits long. The next digit must be a valid mobile operator prefix (2-9).
 */
export function isValidMyanmarPhone(value: unknown) {
  return /^09[2-9]\d{7,8}$/.test(normalizeMyanmarPhone(value));
}

export function getMyanmarPhoneError(value: unknown) {
  const normalized = normalizeMyanmarPhone(value);
  if (!normalized) return 'Phone No is required.';
  if (!isValidMyanmarPhone(normalized)) {
    return `Invalid Myanmar mobile number (${normalized}). Use 09 followed by 8 or 9 digits, for example 09790000000.`;
  }
  return null;
}
