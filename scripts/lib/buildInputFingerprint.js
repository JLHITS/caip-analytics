import {
  existsSync,
  readFileSync,
  readdirSync,
} from 'node:fs';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { writeJsonAtomic } from './artifactWriter.js';

export const BUILD_INPUT_FINGERPRINT_SCHEMA = 'caip.app/national-data-build-inputs';
export const BUILD_INPUT_FINGERPRINT_VERSION = 1;
export const BUILD_INPUT_FINGERPRINT_PATH = join('public', 'data', 'v2', 'build-inputs.json');

const __dirname = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_PROJECT_ROOT = resolve(__dirname, '..', '..');

// These are the complete source-data inputs plus every shared producer/parser
// module that can change emitted national-data JSON. Runtime-only modules are
// deliberately excluded so an unrelated UI change does not force an 8-minute
// preprocessing pass.
export const BUILD_INPUT_DIRECTORIES = Object.freeze([
  'src/assets/appt',
  'src/assets/telephony',
  'src/assets/oc',
  'src/assets/workforce',
  'src/assets/population',
  'src/assets/qof',
]);

export const BUILD_INPUT_FILES = Object.freeze([
  'package-lock.json',
  'scripts/preprocess-data.js',
  'scripts/lib/artifactWriter.js',
  'scripts/lib/appointmentTrendArtifacts.js',
  'scripts/lib/buildInputFingerprint.js',
  'scripts/lib/populationFiles.js',
  'scripts/lib/preprocessOptions.js',
  'scripts/lib/qofArtifacts.js',
  'scripts/lib/supplementalArtifacts.js',
  'src/data/appointmentTrendSchema.js',
  'src/data/qofDataSchema.js',
  'src/data/supplementalDataSchema.js',
  'src/utils/gpadUrgencyTables.js',
  'src/utils/odsCodes.js',
  'src/utils/telephonyTimeOfDay.js',
  'src/utils/workforceParser.js',
  'src/utils/workforceSchema.js',
]);

const TEXT_INPUT_EXTENSIONS = new Set(['.csv', '.js', '.json']);

const canonicalInputContent = (filePath, content) => {
  if (!TEXT_INPUT_EXTENSIONS.has(extname(filePath).toLowerCase())) return content;
  // Git may check text files out as CRLF on Windows and LF on Vercel/Linux.
  // The parsers treat those line endings equivalently, so fingerprint their
  // canonical LF representation while leaving XLSX bytes untouched.
  return Buffer.from(content.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
};

const normalizeRelativePath = (projectRoot, filePath) => (
  relative(projectRoot, filePath).split(sep).join('/')
);

const walkFiles = (directory, files) => {
  const entries = readdirSync(directory, { withFileTypes: true })
    .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  entries.forEach((entry) => {
    const entryPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      walkFiles(entryPath, files);
    } else if (entry.isFile()) {
      files.push(entryPath);
    } else {
      throw new Error(`Unsupported national-data build input: ${entryPath}`);
    }
  });
};

export function collectBuildInputFiles(
  projectRoot = DEFAULT_PROJECT_ROOT,
  {
    directories = BUILD_INPUT_DIRECTORIES,
    files = BUILD_INPUT_FILES,
  } = {},
) {
  const root = resolve(projectRoot);
  const collected = [];

  directories.forEach((directory) => {
    const absoluteDirectory = resolve(root, directory);
    if (!existsSync(absoluteDirectory)) {
      throw new Error(`Missing national-data build input directory: ${directory}`);
    }
    walkFiles(absoluteDirectory, collected);
  });

  files.forEach((file) => {
    const absoluteFile = resolve(root, file);
    if (!existsSync(absoluteFile)) {
      throw new Error(`Missing national-data build input file: ${file}`);
    }
    collected.push(absoluteFile);
  });

  const uniqueByPath = new Map(collected.map((filePath) => [
    normalizeRelativePath(root, filePath),
    filePath,
  ]));
  return [...uniqueByPath.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([relativePath, absolutePath]) => ({ relativePath, absolutePath }));
}

export function computeBuildInputFingerprint(projectRoot = DEFAULT_PROJECT_ROOT, options = {}) {
  const inputs = collectBuildInputFiles(projectRoot, options);
  const digest = createHash('sha256');
  digest.update(`${BUILD_INPUT_FINGERPRINT_SCHEMA}\0${BUILD_INPUT_FINGERPRINT_VERSION}\0`);
  let bytes = 0;

  inputs.forEach(({ relativePath, absolutePath }) => {
    const content = canonicalInputContent(absolutePath, readFileSync(absolutePath));
    bytes += content.length;
    // Length-prefix both path and content so distinct input sets cannot produce
    // the same byte stream through ambiguous concatenation.
    digest.update(`${Buffer.byteLength(relativePath, 'utf8')}:`);
    digest.update(relativePath, 'utf8');
    digest.update(`:${content.length}:`);
    digest.update(content);
    digest.update('\0');
  });

  return {
    schema: BUILD_INPUT_FINGERPRINT_SCHEMA,
    version: BUILD_INPUT_FINGERPRINT_VERSION,
    sha256: digest.digest('hex'),
    fileCount: inputs.length,
    bytes,
  };
}

export function buildInputFingerprintPath(projectRoot = DEFAULT_PROJECT_ROOT) {
  return resolve(projectRoot, BUILD_INPUT_FINGERPRINT_PATH);
}

export function readBuildInputFingerprint(projectRoot = DEFAULT_PROJECT_ROOT) {
  const filePath = buildInputFingerprintPath(projectRoot);
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`Invalid national-data input fingerprint ${filePath}: ${error.message}`);
  }
}

export function compareBuildInputFingerprints(recorded, current) {
  if (!recorded) return { matches: false, reason: 'no committed input fingerprint exists' };
  if (recorded.schema !== BUILD_INPUT_FINGERPRINT_SCHEMA) {
    return { matches: false, reason: 'the committed input fingerprint schema is unsupported' };
  }
  if (recorded.version !== BUILD_INPUT_FINGERPRINT_VERSION) {
    return { matches: false, reason: 'the committed input fingerprint version is unsupported' };
  }
  for (const field of ['sha256', 'fileCount', 'bytes']) {
    if (recorded[field] !== current[field]) {
      return { matches: false, reason: `national-data build input ${field} changed` };
    }
  }
  return { matches: true, reason: 'national-data build inputs are unchanged' };
}

export function inspectBuildInputFingerprint(projectRoot = DEFAULT_PROJECT_ROOT, options = {}) {
  const current = computeBuildInputFingerprint(projectRoot, options);
  const recorded = readBuildInputFingerprint(projectRoot);
  return { current, recorded, ...compareBuildInputFingerprints(recorded, current) };
}

export function writeBuildInputFingerprint(projectRoot = DEFAULT_PROJECT_ROOT, options = {}) {
  const fingerprint = computeBuildInputFingerprint(projectRoot, options);
  writeJsonAtomic(buildInputFingerprintPath(projectRoot), fingerprint);
  return fingerprint;
}

export default {
  BUILD_INPUT_FINGERPRINT_PATH,
  BUILD_INPUT_FINGERPRINT_SCHEMA,
  BUILD_INPUT_FINGERPRINT_VERSION,
  BUILD_INPUT_DIRECTORIES,
  BUILD_INPUT_FILES,
  collectBuildInputFiles,
  computeBuildInputFingerprint,
  readBuildInputFingerprint,
  compareBuildInputFingerprints,
  inspectBuildInputFingerprint,
  writeBuildInputFingerprint,
};
