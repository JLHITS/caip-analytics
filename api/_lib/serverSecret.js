// Keyed hashes, for values that must be comparable but never readable: sign-in
// codes and visitors' network addresses.

import { Buffer } from 'node:buffer';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import process from 'node:process';
import { databaseUrl } from './db/client.js';

// Any secret only the server knows will do. Changing it simply voids the codes
// sent in the last few minutes.
const secret = () => process.env.CRON_SECRET || databaseUrl() || 'local development';

export const keyedHash = (purpose, value) => (
  createHmac('sha256', secret()).update(`${purpose}\0${value}`).digest('hex')
);

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export function sameHash(first, second) {
  const [a, b] = [first, second].map((value) => Buffer.from(String(value), 'hex'));
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}
