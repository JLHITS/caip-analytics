/**
 * Extract the official 2026/27 indicator wording for QOF Compass from the QOF
 * business-rules catalogue CAIP already holds for the template creator.
 *
 * The full catalogue is 3 MB and stays on the server; the browser only needs
 * one sentence per indicator. Run after refreshing api/_data/qof-v51.json:
 *   node scripts/build-qof-wording.js
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import process from 'node:process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const WORDING_PATH = join(root, 'src', 'utils', 'qof', 'officialWording.json');

export function buildQofWording() {
  const catalogue = JSON.parse(readFileSync(join(root, 'api', '_data', 'qof-v51.json'), 'utf8'));
  const indicators = Object.values(catalogue.rulesets)
    .flatMap((ruleset) => ruleset.indicators)
    .map(({ id, description }) => [id, description.replace(/\s+/g, ' ').trim()])
    .sort(([left], [right]) => left.localeCompare(right));
  return {
    release: catalogue.release,
    year: catalogue.year,
    rulesDate: catalogue.rulesDate,
    indicators: Object.fromEntries(indicators),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const wording = buildQofWording();
  writeFileSync(WORDING_PATH, `${JSON.stringify(wording, null, 2)}\n`);
  console.log(`${wording.release}: ${Object.keys(wording.indicators).length} indicators`);
}
