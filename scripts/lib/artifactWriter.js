import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import process from 'node:process';

export function serializeJson(value) {
  return JSON.stringify(value);
}

export function sha256Hex(content) {
  return createHash('sha256').update(content).digest('hex');
}

export function describeSerializedJson(serialized) {
  const bytes = Buffer.byteLength(serialized, 'utf8');
  return {
    sha256: sha256Hex(serialized),
    bytes,
    gzipBytes: gzipSync(Buffer.from(serialized, 'utf8'), { level: 6 }).length,
  };
}

export function describeJson(value) {
  const serialized = serializeJson(value);
  return { serialized, ...describeSerializedJson(serialized) };
}

export function createArtifactStagingDirectory(stagingRoot, prefix) {
  mkdirSync(stagingRoot, { recursive: true });
  return mkdtempSync(join(stagingRoot, `${prefix}-`));
}

export function stageHashedJsonArtifact({
  value,
  filenameStem,
  stagingDirectory,
  finalDirectory,
  hashLength = 12,
}) {
  if (!filenameStem || /[\\/]/.test(filenameStem)) {
    throw new Error(`Invalid artifact filename stem: ${filenameStem}`);
  }
  const description = describeJson(value);
  const fileName = `${filenameStem}.${description.sha256.slice(0, hashLength)}.json`;
  const stagedPath = join(stagingDirectory, fileName);
  writeFileSync(stagedPath, description.serialized, 'utf8');
  return {
    fileName,
    stagedPath,
    finalPath: join(finalDirectory, fileName),
    sha256: description.sha256,
    bytes: description.bytes,
    gzipBytes: description.gzipBytes,
  };
}

export function publishStagedArtifacts(stagedArtifacts) {
  stagedArtifacts.forEach((artifact) => {
    mkdirSync(dirname(artifact.finalPath), { recursive: true });
    if (existsSync(artifact.finalPath)) {
      const existing = readFileSync(artifact.finalPath);
      const staged = readFileSync(artifact.stagedPath);
      if (!existing.equals(staged)) {
        throw new Error(`Hash collision or non-deterministic artifact: ${basename(artifact.finalPath)}`);
      }
      unlinkSync(artifact.stagedPath);
      return;
    }
    renameSync(artifact.stagedPath, artifact.finalPath);
  });
}

export function writeJsonAtomic(filePath, value) {
  mkdirSync(dirname(filePath), { recursive: true });
  const serialized = serializeJson(value);
  const temporaryPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(temporaryPath, serialized, 'utf8');
  try {
    renameSync(temporaryPath, filePath);
  } catch (error) {
    // Windows does not consistently replace an existing file with renameSync.
    // The temporary file is complete before the old mutable manifest is removed.
    if ((error?.code === 'EEXIST' || error?.code === 'EPERM') && existsSync(filePath)) {
      unlinkSync(filePath);
      renameSync(temporaryPath, filePath);
    } else {
      throw error;
    }
  }
  return { serialized, ...describeSerializedJson(serialized) };
}

export function removeArtifactStagingDirectory(stagingDirectory, stagingRoot) {
  const resolvedDirectory = resolve(stagingDirectory);
  const resolvedRoot = resolve(stagingRoot);
  const relativePath = relative(resolvedRoot, resolvedDirectory);
  const isChild = relativePath && relativePath !== '..' && !relativePath.startsWith(`..${sep}`);
  if (!isChild) {
    throw new Error(`Refusing to remove staging directory outside ${resolvedRoot}: ${resolvedDirectory}`);
  }
  if (existsSync(resolvedDirectory)) rmSync(resolvedDirectory, { recursive: true, force: true });
}

export function assertNoUnexpectedMonthRemovals({
  previousIndex,
  nextEntries,
  dataset,
  allowedRemovedMonths = [],
}) {
  if (!previousIndex) return;
  if (
    previousIndex.schema !== 'caip.app/national-data-index'
    || previousIndex.dataset !== dataset
    || !Array.isArray(previousIndex.months)
  ) {
    throw new Error(`Refusing to replace an unrecognised ${dataset} v2 index`);
  }

  const previousIds = previousIndex.months.map((entry) => entry?.id);
  if (previousIds.some((id) => typeof id !== 'string' || !id)) {
    throw new Error(`Refusing to replace a ${dataset} v2 index with invalid month ids`);
  }
  const nextIds = new Set(nextEntries.map((entry) => entry.id));
  const allowed = new Set(allowedRemovedMonths);
  const unexpected = previousIds.filter((id) => !nextIds.has(id) && !allowed.has(id));
  if (unexpected.length > 0) {
    const flags = unexpected
      .map((id) => `--allow-remove-month=${dataset}:${id}`)
      .join(' ');
    throw new Error(
      `${dataset} artifact build would remove historical month(s): ${unexpected.join(', ')}. `
      + `If intentional, rerun with ${flags}`,
    );
  }
}

export default {
  serializeJson,
  sha256Hex,
  describeSerializedJson,
  describeJson,
  createArtifactStagingDirectory,
  stageHashedJsonArtifact,
  publishStagedArtifacts,
  writeJsonAtomic,
  removeArtifactStagingDirectory,
  assertNoUnexpectedMonthRemovals,
};
