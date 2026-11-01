// Current prompt version - increment when prompt changes significantly
// v1.0 - Initial release
// v2.0 - Added practice model detection (Traditional/Hybrid/Total Triage),
//        GP-only metrics, same-day booking context-dependent interpretation
// v2.1 - OpenAI Responses API with GPT-5.4 xhigh reasoning
// Bumped to 2.2 when the NHS England published urgency measures (GPAD Tables 2d/2e)
// were added to the prompt, so earlier saved analyses are flagged as stale.
//
// Kept free of imports so the email endpoint can flag a stale analysis too.
export const PROMPT_VERSION = '2.2';
