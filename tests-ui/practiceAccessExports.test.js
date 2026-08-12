import { beforeEach, describe, expect, it, vi } from 'vitest';

const pdfMockState = vi.hoisted(() => ({ instances: [] }));

vi.mock('jspdf', () => ({
  default: class MockJsPdf {
    constructor(...args) {
      this.constructorArgs = args;
      this.internal = {
        pageSize: {
          getWidth: () => 210,
          getHeight: () => 297,
        },
      };
      this.addPage = vi.fn();
      this.setFont = vi.fn();
      this.setFontSize = vi.fn();
      this.setTextColor = vi.fn();
      this.splitTextToSize = vi.fn((value) => [String(value)]);
      this.text = vi.fn();
      this.getNumberOfPages = vi.fn(() => 1);
      this.setPage = vi.fn();
      this.setDrawColor = vi.fn();
      this.line = vi.fn();
      this.save = vi.fn();
      pdfMockState.instances.push(this);
    }
  },
}));

import {
  PRACTICE_ACCESS_DISCLAIMER,
  buildPracticeAccessActionList,
  copyPracticeAccessActions,
  downloadPracticeAccessCsv,
  downloadPracticeAccessJson,
  downloadPracticeAccessPdf,
  printPracticeAccessReport,
} from '../src/utils/practiceAccessExports.js';

const report = (overrides = {}) => ({
  inspectionId: 'inspection-export-1',
  status: 'complete',
  normalizedUrl: 'https://examplepractice.nhs.uk/',
  inspectedAt: '2026-08-05T10:00:00.000Z',
  overallScore: 72,
  scoreBand: 'Generally good',
  disclaimer: PRACTICE_ACCESS_DISCLAIMER,
  validation: {
    state: 'verified',
    practice: { name: 'Example Medical Practice', odsCode: 'A12345' },
  },
  executiveSummary: {
    strengths: ['The practice identity is clear.'],
    barriers: ['Significant issue. Observed: The destination returned HTTP 503. Why this matters: Patients may be unable to request help online.'],
    limitations: [],
  },
  priorityActions: [{
    issue: 'Repair the online consultation link',
    whyItMatters: 'Patients may be unable to request help online.',
    evidence: 'The destination returned HTTP 503.',
    pageUrl: 'https://examplepractice.nhs.uk/appointments',
    suggestedImprovement: 'Update the link and test the public journey.',
    impact: 'High',
    effort: 'Low to medium',
    manualVerificationRequired: true,
  }],
  findings: [{
    id: 'PAI-ONLINE-003',
    checkName: 'Linked online service is reachable',
    category: 'online_services',
    categoryLabel: 'Online services',
    status: 'significant_issue',
    importance: 'high',
    evidence: 'The destination returned HTTP 503.',
    pageUrl: 'https://examplepractice.nhs.uk/appointments',
    explanation: 'The main online route was unavailable.',
    recommendedAction: 'Repair or replace the link.',
    manualVerificationRequired: false,
  }],
  ...overrides,
});

const blobText = (blob) => {
  if (typeof blob.text === 'function') return blob.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(String(reader.result)));
    reader.addEventListener('error', () => reject(reader.error));
    reader.readAsText(blob);
  });
};

const blobBytes = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.addEventListener('load', () => resolve(new Uint8Array(reader.result)));
  reader.addEventListener('error', () => reject(reader.error));
  reader.readAsArrayBuffer(blob);
});

let blobs;
let downloads;

beforeEach(() => {
  pdfMockState.instances.length = 0;
  blobs = [];
  downloads = [];
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn((blob) => {
      blobs.push(blob);
      return `blob:practice-access-${blobs.length}`;
    }),
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: vi.fn(),
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
    downloads.push({ filename: this.download, href: this.href });
  });
});

describe('Practice Access Inspector exports', () => {
  it('downloads deterministic JSON filename and complete structured content', async () => {
    const value = report();
    downloadPracticeAccessJson(value);

    expect(downloads).toEqual([{
      filename: 'CAIP-Practice-Access-A12345.json',
      href: 'blob:practice-access-1',
    }]);
    expect(blobs[0].type).toBe('application/json;charset=utf-8');
    const exported = JSON.parse(await blobText(blobs[0]));
    expect(exported).toEqual(value);
    expect(exported.disclaimer).toBe(PRACTICE_ACCESS_DISCLAIMER);
  });

  it('downloads CSV findings and neutralises spreadsheet formula prefixes', async () => {
    const value = report({
      findings: [{
        id: '=2+2',
        checkName: ' +SUM(A1:A2)',
        category: '-online_services',
        categoryLabel: '@Online services',
        status: 'needs_attention',
        importance: 'high',
        evidence: '@malicious "quoted" evidence',
        pageUrl: 'https://examplepractice.nhs.uk/',
        explanation: '+run formula',
        recommendedAction: '-execute command',
        manualVerificationRequired: true,
      }],
    });
    downloadPracticeAccessCsv(value);

    expect(downloads[0].filename).toBe('CAIP-Practice-Access-A12345-findings.csv');
    expect(blobs[0].type).toBe('text/csv;charset=utf-8');
    expect(Array.from((await blobBytes(blobs[0])).slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const csv = await blobText(blobs[0]);
    expect(csv.startsWith('"Check ID"')).toBe(true);
    expect(csv).toContain('"\'=2+2"');
    expect(csv).toContain('"\' +SUM(A1:A2)"');
    expect(csv).toContain('"\'-online_services"');
    expect(csv).toContain('"\'@Online services"');
    expect(csv).toContain('"\'@malicious ""quoted"" evidence"');
    expect(csv).toContain('"\'+run formula"');
    expect(csv).toContain('"\'-execute command"');
    expect(csv).toContain('"Yes"');
  });

  it('builds and copies a complete action list with the automated-assessment disclaimer', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const value = report();
    const text = buildPracticeAccessActionList(value);

    expect(text).toContain('CAIP Practice Access Inspector - priority actions');
    expect(text).toContain('Practice: Example Medical Practice');
    expect(text).toContain('ODS code: A12345');
    expect(text).toContain('Practice Access Score: 72/100 (Generally good)');
    expect(text).toContain('1. Repair the online consultation link');
    expect(text).toContain('Evidence: The destination returned HTTP 503.');
    expect(text).toContain('Manual check required: Yes');
    expect(text.endsWith(PRACTICE_ACCESS_DISCLAIMER)).toBe(true);

    await copyPracticeAccessActions(value);
    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText).toHaveBeenCalledWith(text);
  });

  it('labels withheld scores clearly in action, print and PDF exports', async () => {
    const value = report({
      overallScore: null,
      scoreBand: 'Not scored',
      categoryScores: [{ id: 'registration', label: 'Registration', score: null }],
    });
    expect(buildPracticeAccessActionList(value)).toContain(
      'Practice Access Score: Not scored — insufficient automated evidence',
    );

    const printWindow = {
      opener: window,
      document: { open: vi.fn(), write: vi.fn(), close: vi.fn() },
      focus: vi.fn(),
      print: vi.fn(),
    };
    vi.spyOn(window, 'open').mockReturnValue(printWindow);
    printPracticeAccessReport(value);
    const html = printWindow.document.write.mock.calls[0][0];
    expect(html).toContain('Not scored — insufficient automated evidence');
    expect(html).toContain('<strong>Not scored</strong>');

    await downloadPracticeAccessPdf(value);
    const pdf = pdfMockState.instances.at(-1);
    const emittedText = JSON.stringify(pdf.text.mock.calls.map((call) => call[0]));
    expect(emittedText).toContain('Not scored - insufficient automated evidence');
    expect(emittedText).toContain('Registration: Not scored');
  });

  it('opens a print-safe report containing evidence and the required disclaimer', () => {
    vi.useFakeTimers();
    try {
      const printWindow = {
        opener: window,
        document: {
          open: vi.fn(),
          write: vi.fn(),
          close: vi.fn(),
        },
        focus: vi.fn(),
        print: vi.fn(),
      };
      vi.spyOn(window, 'open').mockReturnValue(printWindow);

      printPracticeAccessReport(report());

      expect(window.open).toHaveBeenCalledWith('', '_blank', 'width=1000,height=800');
      expect(printWindow.opener).toBeNull();
      expect(printWindow.document.open).toHaveBeenCalledOnce();
      expect(printWindow.document.close).toHaveBeenCalledOnce();
      const html = printWindow.document.write.mock.calls[0][0];
      expect(html).toContain('Practice Access Inspector');
      expect(html).toContain('Example Medical Practice');
      expect(html).toContain('The destination returned HTTP 503.');
      expect(html).toContain('<h3>Priority issues to review</h3>');
      expect(html).toContain('Significant issue. Observed: The destination returned HTTP 503.');
      expect(html).not.toContain('Most important barriers');
      expect(html).toContain(PRACTICE_ACCESS_DISCLAIMER);

      vi.runAllTimers();
      expect(printWindow.focus).toHaveBeenCalledOnce();
      expect(printWindow.print).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('builds the PDF through the existing exporter and uses a deterministic filename', async () => {
    await downloadPracticeAccessPdf(report());

    expect(pdfMockState.instances).toHaveLength(1);
    const pdf = pdfMockState.instances[0];
    expect(pdf.constructorArgs).toEqual(['portrait', 'mm', 'a4']);
    expect(pdf.save).toHaveBeenCalledWith('CAIP-Practice-Access-A12345.pdf');
    expect(pdf.getNumberOfPages).toHaveBeenCalledOnce();
    expect(pdf.setPage).toHaveBeenCalledWith(1);
    const emittedText = JSON.stringify(pdf.text.mock.calls.map((call) => call[0]));
    expect(emittedText).toContain('Example Medical Practice');
    expect(emittedText).toContain('The destination returned HTTP 503.');
    expect(emittedText).toContain('Priority issues to review');
    expect(emittedText).toContain('Significant issue. Observed: The destination returned HTTP 503.');
    expect(emittedText).toContain('not an official compliance assessment');
  });
});
