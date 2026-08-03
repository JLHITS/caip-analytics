import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  BUILD_INPUT_FINGERPRINT_PATH,
  compareBuildInputFingerprints,
  computeBuildInputFingerprint,
  readBuildInputFingerprint,
  writeBuildInputFingerprint,
} from '../scripts/lib/buildInputFingerprint.js';

test('national-data input fingerprints are deterministic and content/path sensitive', () => {
  const root = mkdtempSync(join(tmpdir(), 'caip-build-input-fingerprint-'));
  const sourceDirectory = join(root, 'inputs');
  mkdirSync(sourceDirectory, { recursive: true });
  writeFileSync(join(sourceDirectory, 'b.csv'), 'two', 'utf8');
  writeFileSync(join(sourceDirectory, 'a.csv'), 'one', 'utf8');
  writeFileSync(join(root, 'producer.js'), 'export const version = 1;\n', 'utf8');
  const options = { directories: ['inputs'], files: ['producer.js'] };

  try {
    const first = computeBuildInputFingerprint(root, options);
    const second = computeBuildInputFingerprint(root, options);
    assert.deepEqual(second, first);
    assert.equal(first.fileCount, 3);
    assert.equal(compareBuildInputFingerprints(first, second).matches, true);

    writeFileSync(join(root, 'producer.js'), 'export const version = 1;\r\n', 'utf8');
    assert.deepEqual(computeBuildInputFingerprint(root, options), first);

    writeFileSync(join(sourceDirectory, 'a.csv'), 'changed', 'utf8');
    const contentChanged = computeBuildInputFingerprint(root, options);
    assert.notEqual(contentChanged.sha256, first.sha256);

    writeFileSync(join(sourceDirectory, 'a.csv'), 'one', 'utf8');
    renameSync(join(sourceDirectory, 'a.csv'), join(sourceDirectory, 'renamed.csv'));
    const pathChanged = computeBuildInputFingerprint(root, options);
    assert.notEqual(pathChanged.sha256, first.sha256);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('fingerprint stamps round-trip atomically and reject stale inputs', () => {
  const root = mkdtempSync(join(tmpdir(), 'caip-build-input-stamp-'));
  mkdirSync(join(root, 'inputs'), { recursive: true });
  writeFileSync(join(root, 'inputs', 'month.csv'), 'month-one', 'utf8');
  const options = { directories: ['inputs'], files: [] };

  try {
    const written = writeBuildInputFingerprint(root, options);
    const recorded = readBuildInputFingerprint(root);
    assert.deepEqual(recorded, written);
    assert.deepEqual(
      JSON.parse(readFileSync(join(root, BUILD_INPUT_FINGERPRINT_PATH), 'utf8')),
      written,
    );

    writeFileSync(join(root, 'inputs', 'month.csv'), 'month-two', 'utf8');
    const current = computeBuildInputFingerprint(root, options);
    const comparison = compareBuildInputFingerprints(recorded, current);
    assert.equal(comparison.matches, false);
    assert.match(comparison.reason, /sha256 changed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
