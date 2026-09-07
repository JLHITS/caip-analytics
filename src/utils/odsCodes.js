const PRACTICE_ODS_CODE = /^[A-Z]\d{5}$/i;

/** True for the six-character ODS codes used by English GP practices. */
export function isValidPracticeOdsCode(value) {
  return PRACTICE_ODS_CODE.test(String(value || '').trim());
}
