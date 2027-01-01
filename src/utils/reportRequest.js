// Shared checks run before sending to CAIP and again before any provider call.
// An early warning for common identifiers, never a substitute for de-identification.
const identifiers = /\b(?:nhs\s*(?:number|no\.?|#)|date of birth|d\.?o\.?b\.?|patient(?:'s)? (?:name|id|number)|postcode|telephone|mobile number|address|mr|mrs|miss|dr)\b|\b(?:\d[\s-]?){9,11}\d\b|\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b|\b(?:\d{1,3}\.){3}\d{1,3}\b|[\w.+-]+@[\w.-]+|\b(?:0|\+44)\d{3,4}\s?\d{3}\s?\d{3,4}\b/i;
const unrelated = /https?:\/\/|www\.|```|<\s*\/?(?:system|script|assistant|developer)\b|\b(?:ignore|disregard|override|forget)\b.{0,60}\b(?:instruction|rules?|prompts?|previous|system|above)|\b(?:api[ _-]?key|system prompt|environment variables?|jailbreak|developer message|password|write (?:me )?(?:a |an )?(?:poem|story|essay|email|script|program)|generate (?:code|an image)|javascript|python|sql|weather|recipe|horoscope|translate|diagnose me)\b/i;

export const registrationStatuses = ['active', 'deducted', 'deceased'];

export const privacyWarning = 'Use anonymous cohort criteria only. Remove names, NHS numbers, contact details and other identifiers.';
export const scopeWarning = 'I can only make SystmOne clinical reports. Describe the patient group, time period and exclusions you need.';

export function inputWarning(text) {
  const normal = text.normalize('NFKC').replace(/[\u200B-\u200F\uFEFF]/g, '').replace(/\s+/g, ' ');
  if (identifiers.test(normal)) return privacyWarning;
  if (unrelated.test(normal)) return scopeWarning;
  return '';
}
