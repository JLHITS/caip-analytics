import { MODEL } from './planner.js';

// Standard short context USD/M plus the 30 Dec 2026 Bank of England rate.
// Output includes reasoning. Estimates exclude network/storage and tax.
export function estimateUsage(usage, searches = 0) {
  const { input_tokens: input, output_tokens: output } = usage ?? {};
  if (![input, output].every((n) => Number.isSafeInteger(n) && n >= 0)) return null;
  const cached = Math.min(input, Math.max(0, usage.input_tokens_details?.cached_tokens || 0));
  const usd = ((input - cached) * 2 + cached * 0.1 + output * 10) / 1_000_000 + searches * 0.01;
  return { model: MODEL, input, output, cached, gbp: usd / 1.2733 };
}
