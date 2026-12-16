import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import {
  REPORT_NOTICE, actionListText, auditHtml, auditRows, auditsOverviewRows, buildAuditPdf, buildAuditWorkbook, copyActionList, downloadAuditCsv, downloadAuditJson, filenameFor, printAudit,
} from '../src/utils/practiceWebsite/exports.js';
import { createAudit, emptyReview, parseAuditFile } from '../src/utils/practiceWebsite/review.js';
import { buildReport } from './practiceWebsiteReport.js';

const FAULTS = {
  'NHSE-02': { status: 'inadequate', evidence: 'No link called “Appointments” was found.' },
  'NHSE-32': { status: 'inadequate', evidence: 'No search box was found.' },
  'NHSE-01': { status: 'to_check' },
};
const audit = (review = {}, report = {}) => createAudit(buildReport({ findings: FAULTS, ...report }), { ...emptyReview(), ...review });
const rowsOf = (workbook, name) => XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1 });

const blobText = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.addEventListener('load', () => resolve(String(reader.result)));
  reader.addEventListener('error', () => reject(reader.error));
  reader.readAsText(blob);
});

let blobs;
let downloads;

beforeEach(() => {
  blobs = [];
  downloads = [];
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn((blob) => `blob:${blobs.push(blob)}`) });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() { downloads.push(this.download); });
});

describe('Practice Website Inspector exports', () => {
  it('names files by practice and date so audits can be kept side by side', () => {
    expect(filenameFor(audit(), 'pdf')).toBe('Practice-Website-Audit-A12345-2026-08-05.pdf');
  });

  it('exports an audit file that the inspector can open again', async () => {
    const value = audit({ reviewer: 'Alex', ratings: { 'NHSE-01': { status: 'well', note: 'No pop-ups on a phone.' } } });
    downloadAuditJson(value);
    expect(downloads).toEqual(['Practice-Website-Audit-A12345-2026-08-05.json']);
    expect(parseAuditFile(await blobText(blobs[0]))).toEqual(value);
  });

  it('lays the spreadsheet out like the NHS England sheet, with one X per row', () => {
    const workbook = buildAuditWorkbook(audit({ ratings: { 'NHSE-01': { status: 'adequate', note: 'Cookie bar only.' } } }));
    const [headings, ...rows] = rowsOf(workbook, 'Web Audit');
    expect(headings.slice(0, 7)).toEqual(['Stakeholder', 'Item no.', 'Tasks and priorities', 'Requirement', 'Well', 'Adequate', 'Inadequate']);
    expect(rows.map((row) => row[1])).toEqual(Array.from({ length: 50 }, (_, index) => index + 1));
    expect(rows.every((row) => row.slice(4, 7).filter((cell) => cell === 'X').length === 1)).toBe(true);
    expect(rows[0].slice(4, 11)).toEqual(['', 'X', '', 'Adequate', 'Person', 'Evidence for NHSE-01.', 'Cookie bar only.']);
    expect(workbook.SheetNames).not.toContain('Changes since last audit');
  });

  it('adds what has changed when there is an earlier audit', () => {
    const earlier = createAudit(buildReport({ inspectionId: 'earlier', inspectedAt: '2026-01-05T11:30:00.000Z' }));
    const changes = rowsOf(buildAuditWorkbook(audit(), earlier), 'Changes since last audit');
    expect(changes.filter((row) => row[0] === 'Worse').map((row) => row[1])).toEqual(['NHSE-02', 'NHSE-32']);
    expect(auditHtml(audit(), earlier)).toContain('0 improved, 2 got worse');
  });

  it('neutralises text that a spreadsheet would run as a formula', async () => {
    downloadAuditCsv(audit({ ratings: { 'NHSE-02': { status: '', note: '=HYPERLINK("http://example.com")' } } }));
    const csv = await blobText(blobs[0]);
    expect(csv).toContain('"\'=HYPERLINK(""http://example.com"")"');
    expect(csv).not.toContain('"=HYPERLINK');
  });

  it('says whether each rating came from the inspector or a person', () => {
    const rows = auditRows(audit({ ratings: { 'NHSE-03': { status: 'inadequate', note: '' } } }));
    const row = (id) => rows.find(([check]) => check === id);
    expect(row('NHSE-01')[5]).toBe('Not rated yet');
    expect(row('NHSE-02')[5]).toBe('Inspector');
    expect(row('NHSE-03').slice(4, 7)).toEqual(['Inadequate', 'Person', 'Well']);
  });

  it('puts every saved audit on one row for people who look after many practices', () => {
    const rows = auditsOverviewRows([audit(), audit({ supplier: 'Example Web Ltd' })]);
    expect(rows).toHaveLength(3);
    expect(rows.every((row) => row.length === rows[0].length)).toBe(true);
    expect(rows[2].slice(0, 2)).toEqual(['Example Medical Practice', 'A12345']);
    expect(rows[2]).toContain('Example Web Ltd');
  });

  it('copies actions grouped by who can fix them', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await copyActionList(audit());
    const text = writeText.mock.calls[0][0];
    expect(text).toBe(actionListText(audit()));
    expect(text).toContain('Example Medical Practice');
    expect(text).toContain('No search box was found.');
    expect(text.indexOf('Website supplier')).toBeGreaterThan(-1);
  });

  it('prints escaped text with the notice that it is not an official assessment', () => {
    vi.useFakeTimers();
    try {
      const view = { opener: window, document: { open: vi.fn(), write: vi.fn(), close: vi.fn() }, focus: vi.fn(), print: vi.fn() };
      vi.spyOn(window, 'open').mockReturnValue(view);
      printAudit(audit({ reviewer: '<img src=x onerror=alert(1)>' }));
      const html = view.document.write.mock.calls[0][0];
      expect(html).toContain(REPORT_NOTICE);
      expect(html).toContain('&lt;img src=x');
      expect(html).not.toContain('<img');
      expect(view.opener).toBeNull();
      vi.runAllTimers();
      expect(view.print).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('builds a PDF with every check in it', () => {
    const pdf = buildAuditPdf(audit());
    expect(pdf.getNumberOfPages()).toBeGreaterThan(3);
    expect(pdf.output().length).toBeGreaterThan(10_000);
  });
});
