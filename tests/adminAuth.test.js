import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { isAdminClaims, readBearerToken } from '../api/_lib/requireAdmin.js';

test('readBearerToken accepts a well-formed Bearer header', () => {
  assert.equal(readBearerToken({ headers: { authorization: 'Bearer signed-token' } }), 'signed-token');
  assert.equal(readBearerToken({ headers: { authorization: 'bearer another-token' } }), 'another-token');
});

test('readBearerToken rejects missing or malformed authorization headers', () => {
  assert.equal(readBearerToken({ headers: {} }), null);
  assert.equal(readBearerToken({}), null);
  assert.equal(readBearerToken({ headers: { authorization: 'Basic abc' } }), null);
  assert.equal(readBearerToken({ headers: { authorization: 'Bearer token with spaces' } }), null);
});

test('admin authorization requires both an exact boolean claim and a uid', () => {
  assert.equal(isAdminClaims({ uid: 'admin-1', admin: true }), true);
  assert.equal(isAdminClaims({ uid: 'admin-1', admin: 'true' }), false);
  assert.equal(isAdminClaims({ uid: 'admin-1' }), false);
  assert.equal(isAdminClaims({ admin: true }), false);
  assert.equal(isAdminClaims(null), false);
});

test('Firestore policy keeps admin collections behind the custom claim', async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');

  assert.match(rules, /request\.auth\.token\.admin == true/);
  assert.match(rules, /match \/usageEvents\/\{doc\}[\s\S]*?allow read: if isAdmin\(\)/);
  assert.match(rules, /match \/testimonials\/\{doc\}[\s\S]*?allow read, update, delete: if isAdmin\(\)/);
  assert.match(rules, /match \/caip-analyses\/\{analysisId\}[\s\S]*?allow list: if isAdmin\(\)/);
  assert.match(rules, /match \/practiceAccessEvents\/\{doc\}[\s\S]*?allow read: if isAdmin\(\)[\s\S]*?allow write: if false/);
  assert.match(rules, /match \/practiceAccessFeedback\/\{doc\}[\s\S]*?allow read: if isAdmin\(\)[\s\S]*?allow write: if false/);
  assert.match(rules, /match \/practiceAccessRateLimits\/\{doc\}[\s\S]*?allow read, write: if false/);
  assert.match(rules, /match \/surgeryRunner3dPlays\/\{doc\}[\s\S]*?allow read: if isAdmin\(\)[\s\S]*?allow update, delete: if false/);
  assert.match(rules, /match \/news\/\{newsId\}[\s\S]*?allow delete: if isAdmin\(\)/);
  assert.doesNotMatch(rules, /match \/news\/\{newsId\}[\s\S]*?allow delete: if true/);
});
