import { Blob as NodeBlob, Buffer } from 'node:buffer';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const answers = { respond: () => ({}) };
let share;

const json = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

describe('share links', () => {
  beforeEach(async () => {
    localStorage.clear();
    vi.resetModules();
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('fetch', vi.fn(async (path, options) => answers.respond(path, options)));
    share = await import('../src/utils/shareUtils');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sends the dashboard compressed, and returns its link', async () => {
    answers.respond = () => json({ id: 'abc12345', expiresAt: '2027-09-01T10:00:00.000Z' });
    const link = await share.shareDashboard({ config: { surgeryName: 'Oak Surgery' } }, 'demand-capacity');
    expect(link).toEqual({
      shareId: 'abc12345', shareUrl: 'http://localhost:3000/shared/abc12345', expiresAt: new Date('2027-09-01T10:00:00.000Z'),
    });
    const [path, { method, headers, body }] = fetch.mock.calls[0];
    expect([path, method, headers['Content-Type']]).toEqual(['/api/share', 'POST', 'application/octet-stream']);
    expect(JSON.parse(gunzipSync(Buffer.from(await body.arrayBuffer())))).toEqual({
      config: { surgeryName: 'Oak Surgery' }, type: 'demand-capacity',
    });
  });

  it('sends plain JSON where the browser cannot compress', async () => {
    vi.stubGlobal('CompressionStream', undefined);
    answers.respond = () => json({ id: 'abc12345', expiresAt: '2027-09-01T10:00:00.000Z' });
    await share.shareDashboard({ files: [] }, 'triage-slots');
    expect(JSON.parse(await fetch.mock.calls[0][1].body.text())).toEqual({ files: [], type: 'triage-slots' });
  });

  it('stops one browser after 15 links in an hour, comparisons included', async () => {
    answers.respond = () => json({ id: 'abc12345', expiresAt: '2027-09-01T10:00:00.000Z' });
    for (let index = 0; index < 14; index += 1) await share.shareDashboard({}, 'demand-capacity');
    await share.createComparisonSet(['a', 'b'], 'Two');
    await expect(share.shareDashboard({}, 'demand-capacity')).rejects.toThrow('Rate limit exceeded. Please wait 60 minutes before creating another share link.');
    await expect(share.createComparisonSet(['a', 'b'], 'Two')).rejects.toThrow('Rate limit exceeded. Please wait 60 minutes before creating another comparison.');
    expect(fetch).toHaveBeenCalledTimes(15);

    localStorage.setItem('caip_share_rate_limit', JSON.stringify(Array(15).fill(Date.now() - 61 * 60 * 1000)));
    await share.shareDashboard({}, 'demand-capacity');
  });

  it('does not count a link that was refused, and says why it was', async () => {
    answers.respond = () => json({ error: 'Dashboard too large (950KB). Maximum is 900KB. Use Excel export instead.' }, 413);
    await expect(share.shareDashboard({}, 'demand-capacity')).rejects.toThrow('Dashboard too large (950KB). Maximum is 900KB. Use Excel export instead.');
    answers.respond = () => json('Request Entity Too Large', 413);
    await expect(share.shareDashboard({}, 'demand-capacity')).rejects.toThrow('Dashboard too large. Maximum is 900KB. Use Excel export instead.');
    expect(localStorage.getItem('caip_share_rate_limit')).toBeNull();
  });

  it('fetches a dashboard once however many parts of the page want it, and again after a failure', async () => {
    answers.respond = () => json({ error: 'Something went wrong on our side. Please try again in a moment.' }, 503);
    await expect(share.openSharedDashboard('abc12345')).rejects.toThrow('Something went wrong on our side.');
    answers.respond = () => json({ type: 'triage-slots', files: ['a.csv'] });
    const both = await Promise.all([share.openSharedDashboard('abc12345'), share.openSharedDashboard('abc12345')]);
    expect(both[0]).toEqual({ type: 'triage-slots', files: ['a.csv'] });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('opens the dashboards of a comparison, and lists those it could not', async () => {
    const dashboards = {
      '/api/share?comparison=cmp12345': () => json({ name: 'Three', shareIds: ['aaa', 'bbb', 'ccc'], expiresAt: '2027-09-01T10:00:00.000Z' }),
      '/api/share?id=aaa': () => json({ type: 'demand-capacity', config: { surgeryName: 'Oak Surgery', odsCode: 'A12345', population: 9000 } }),
      '/api/share?id=bbb': () => json({ error: 'This share link has expired.' }, 410),
      '/api/share?id=ccc': () => json({ error: 'Something went wrong on our side. Please try again in a moment.' }, 503),
    };
    answers.respond = (path) => dashboards[path]();
    const comparison = await share.loadComparisonSet('cmp12345');
    expect(comparison).toEqual({ name: 'Three', shareIds: ['aaa', 'bbb', 'ccc'], expiresAt: new Date('2027-09-01T10:00:00.000Z') });
    const { practices, errors } = await share.loadComparisonPractices(comparison.shareIds);
    expect(practices).toEqual([expect.objectContaining({ shareId: 'aaa', surgeryName: 'Oak Surgery', odsCode: 'A12345', population: 9000 })]);
    expect(errors.map(({ shareId, status }) => [shareId, status])).toEqual([['bbb', 'expired'], ['ccc', 'error']]);
  });
});
