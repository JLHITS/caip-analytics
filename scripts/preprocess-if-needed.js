import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import {
  inspectBuildInputFingerprint,
} from './lib/buildInputFingerprint.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__dirname, '..');
const skipPreprocess = process.env.SKIP_PREPROCESS === '1';

const runNode = (script, args = []) => spawnSync(
  process.execPath,
  [script, ...args],
  { cwd: projectRoot, stdio: 'inherit' },
).status === 0;

const verifyPublishedArtifacts = () => runNode(
  'scripts/verify-data-artifacts.js',
  ['--datasets=all'],
);

let fingerprint;
try {
  fingerprint = inspectBuildInputFingerprint(projectRoot);
} catch (error) {
  console.error(`Unable to fingerprint national-data build inputs: ${error.message}`);
  process.exit(1);
}

if (fingerprint.matches) {
  console.log('National-data inputs match the committed fingerprint; verifying published artifacts.');
  if (verifyPublishedArtifacts()) {
    console.log('Committed national-data artifacts are current and valid; preprocessing is not needed.');
    process.exit(0);
  }
  if (skipPreprocess) {
    console.error('SKIP_PREPROCESS=1 cannot bypass invalid committed national-data artifacts.');
    process.exit(1);
  }
  console.warn('Committed national-data artifacts failed verification; rebuilding all datasets.');
} else {
  console.log(`National-data preprocessing is required: ${fingerprint.reason}.`);
  if (skipPreprocess) {
    // SKIP_PREPROCESS is a strict prebuilt-artifact mode, not an integrity bypass.
    // Run the verifier for a complete diagnostic, then fail because source freshness
    // cannot be established from a stale fingerprint.
    verifyPublishedArtifacts();
    console.error('SKIP_PREPROCESS=1 cannot bypass a national-data input fingerprint mismatch.');
    process.exit(1);
  }
}

if (!runNode('scripts/preprocess-data.js', ['--datasets=all', '--verify'])) {
  process.exit(1);
}

let rebuiltFingerprint;
try {
  rebuiltFingerprint = inspectBuildInputFingerprint(projectRoot);
} catch (error) {
  console.error(`Unable to verify the rebuilt input fingerprint: ${error.message}`);
  process.exit(1);
}
if (!rebuiltFingerprint.matches) {
  console.error(`Preprocessing completed without a current input fingerprint: ${rebuiltFingerprint.reason}.`);
  process.exit(1);
}
if (!verifyPublishedArtifacts()) process.exit(1);

console.log('National-data preprocessing, fingerprinting and verification completed successfully.');
