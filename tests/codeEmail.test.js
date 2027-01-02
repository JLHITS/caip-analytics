import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { scheduleCodeEmail } from '../api/_lib/caipScheduleEmails.js';
import { signInCodeEmail } from '../api/_lib/codeEmail.js';
import { keep, setSharedCache } from '../api/_lib/sharedCache.js';

const item = (id, day, details = {}) => ({ id, headline: `Headline ${id}`, body: `About ${id}.`, priority: 0, createdAt: `2026-12-${day}T09:00:00.000Z`, ...details });
const write = () => signInCodeEmail({ appUrl: 'https://caip.app/', code: '482913', minutes: 10 });
const words = (html) => html.replace(/<(style|title)[\s\S]*?<\/\1>|<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
const links = (html) => [...new Set([...html.matchAll(/href="([^"]+)"/g)].map(([, link]) => link))];

beforeEach(() => {
  const held = new Map();
  setSharedCache({ get: async (key) => held.get(key), set: async (key, value) => { held.set(key, value); }, delete: async (key) => { held.delete(key); } });
});

test('the newest three pieces of news follow the code', async () => {
  await keep('site', { latestMonth: 'October 2026', news: [item('pinned', '01', { priority: 9 }), item('b', '03'), item('d', '18'), item('c', '12')] });
  const { subject, html, text } = await write();
  assert.equal(subject, 'Your CAIP sign-in code');
  const read = words(html);
  assert.match(read, /Your sign-in code Enter this code on caip\.app to sign in\. 482913 It works once and lasts 10 minutes\./);
  assert.match(read, /Latest from CAIP All updates 18 December 2026 Headline d About d\. 12 December 2026 Headline c About c\. 3 December 2026 Headline b About b\. October 2026 data/);
  assert.doesNotMatch(read, /pinned/);
  assert.match(text, /^Your sign-in code: 482913\n[^]*Headline d \(18 December 2026\)\nAbout d\.[^]*Headline c[^]*Headline b[^]*October 2026 data/);
  assert.deepEqual(links(html), [
    'https://caip.app', 'https://caip.app/#caip-news',
    ...['d', 'c', 'b'].map((id) => `https://caip.app/?news=${id}#caip-news`), 'https://caip.app/national',
  ]);
});

test('long news is cut between words, and written as plain text', async () => {
  const body = `Compare <b>your</b> practice & PCN.\n\n${'Plenty more to say, '.repeat(10)}`;
  await keep('site', { latestMonth: null, news: [item('a&b', '18', { headline: '<script>alert(1)</script>', body })] });
  const { html, text } = await write();
  assert.match(text, /\nCompare <b>your<\/b> practice & PCN\. (Plenty more to say, )+Plenty( more)?( to)?( say)?…\n/);
  assert.ok(text.split('\n').find((line) => line.startsWith('Compare')).length <= 151);
  assert.match(html, /Compare &lt;b&gt;your&lt;\/b&gt; practice &amp; PCN\./);
  assert.match(html, /\?news=a%26b#caip-news"[^>]*>Read&nbsp;more</);
  assert.doesNotMatch(html, /<script|<b>/);
  assert.doesNotMatch(words(html), /data is in National Demand/);
});

test('a code is still sent if the news cannot be read, or there is none', async (t) => {
  const complaints = t.mock.method(console, 'error', () => {});
  const { html, text } = await write();
  assert.match(complaints.mock.calls[0].arguments[0], /^A code was sent without the news: /);
  assert.match(text, /^Your sign-in code: 482913\n/);
  assert.doesNotMatch(html + text, /latest from caip/i);

  await keep('site', { latestMonth: 'October 2026', news: [] });
  const quiet = words((await write()).html);
  assert.match(quiet, /Latest from CAIP October 2026 data is in National Demand &amp; Capacity\. Open the dashboard/);
  assert.doesNotMatch(quiet, /All updates/);
});

test('the code that confirms a monthly analysis names the practice', async () => {
  await keep('site', { latestMonth: null, news: [item('a', '18')] });
  const { subject, html, text } = await scheduleCodeEmail({
    appUrl: 'https://caip.app', code: '000123', minutes: 15, practiceName: 'Smith & Partners', odsCode: 'C84025',
  });
  assert.equal(subject, 'Your CAIP confirmation code');
  assert.match(text, /^Your confirmation code: 000123\n\nEnter this code on caip\.app to get a CAIP Analysis for Smith & Partners \(C84025\) every month/);
  assert.match(words(html), /Smith &amp; Partners \(C84025\) every month, when NHS England publishes new data\. 000123 It works once and lasts 15 minutes\./);
  assert.match(words(html), /Headline a/);
});
