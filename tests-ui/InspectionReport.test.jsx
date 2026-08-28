import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { trackPracticeAccessEvent, trackSimpleSurgeryClick } = vi.hoisted(() => ({
  trackPracticeAccessEvent: vi.fn(() => Promise.resolve(true)),
  trackSimpleSurgeryClick: vi.fn(),
}));

vi.mock('../src/utils/practiceAccessAnalytics.js', () => ({
  createPracticeAccessFeedbackId: () => 'feedback_report_test',
  PRACTICE_ACCESS_FEEDBACK_STATE_KEY: 'caip-practice-access-feedback-v1',
  PRACTICE_ACCESS_EVENT_TYPES: {
    REPORT_VIEWED: 'report_viewed',
    REPORT_ENGAGED: 'report_engaged',
    SCROLL_DEPTH: 'scroll_depth',
    SECTION_VIEWED: 'section_viewed',
    FEEDBACK_PROMPT_SHOWN: 'feedback_prompt_shown',
    FEEDBACK_DISMISSED: 'feedback_dismissed',
  },
  submitPracticeAccessFeedback: vi.fn(() => Promise.resolve({ ok: true })),
  trackPracticeAccessEvent,
  trackSimpleSurgeryClick,
}));

import InspectionReport from '../src/components/practice-access/InspectionReport.jsx';

const buildReport = (overrides = {}) => ({
  inspectionId: 'inspection-123',
  status: 'complete',
  submittedUrl: 'examplepractice.nhs.uk',
  normalizedUrl: 'https://examplepractice.nhs.uk/',
  inspectedAt: '2026-08-05T11:30:00.000Z',
  overallScore: 71,
  scoreBand: 'Generally good',
  toolVersion: '1.0.0',
  ruleSetVersion: '2026.1',
  validation: {
    state: 'verified',
    label: 'Verified GP practice',
    practice: {
      name: 'Example Medical Practice',
      odsCode: 'A12345',
      postcode: 'NG1 1AA',
      address: '1 Example Street, Nottingham',
    },
  },
  timeContext: {
    observedAt: '5 Aug 2026, 12:30',
    timezone: 'Europe/London',
    insideCoreHours: true,
    requiresRepeatedTesting: true,
  },
  pages: {
    attempted: 4,
    succeeded: 3,
    items: [
      { url: 'https://examplepractice.nhs.uk/', status: 200 },
      { url: 'https://examplepractice.nhs.uk/contact', status: 200 },
    ],
  },
  categoryScores: [
    { id: 'identity_trust', label: 'Identity and trust', score: 92 },
    { id: 'access_routes', label: 'Access routes', score: 48 },
    { id: 'registration', label: 'Registration', score: null },
  ],
  executiveSummary: {
    strengths: ['The practice name and address are easy to find.'],
    barriers: ['Significant issue. Observed: The online consultation link returned HTTP 404. Why this matters: Patients may be unable to request help online.'],
    priorityActions: ['Repair the online consultation link.'],
    manualReviewCount: 1,
    limitations: ['Availability was observed once and requires repeated testing.'],
  },
  priorityActions: [{
    issue: 'Broken online consultation link',
    whyItMatters: 'Patients may be unable to request help online.',
    evidence: 'The destination returned HTTP 404.',
    pageUrl: 'https://examplepractice.nhs.uk/appointments',
    suggestedImprovement: 'Update the link to the current service.',
    impact: 'high',
    effort: 'small',
    manualVerificationRequired: false,
  }],
  findings: [
    {
      id: 'access.online-consultation-link',
      checkName: 'Online route destination works',
      category: 'access_routes',
      categoryLabel: 'Access routes',
      status: 'significant_issue',
      importance: 'high',
      evidence: 'HTTP 404 from the linked service.',
      pageUrl: 'https://examplepractice.nhs.uk/appointments',
      explanation: 'The main online route was broken.',
      recommendedAction: 'Repair or replace the link.',
      manualVerificationRequired: false,
    },
    {
      id: 'technical.metadata',
      checkName: 'Page description is present',
      category: 'technical_health',
      categoryLabel: 'Technical health',
      status: 'needs_attention',
      importance: 'low',
      evidence: 'No description metadata was detected.',
      pageUrl: 'https://examplepractice.nhs.uk/',
      explanation: 'A concise page description may help users recognise search results.',
      recommendedAction: 'Add a concise description.',
      manualVerificationRequired: true,
    },
    {
      id: 'accessibility.keyboard',
      checkName: 'Keyboard navigation needs a manual check',
      category: 'accessibility_usability',
      categoryLabel: 'Accessibility and usability',
      status: 'manual_review',
      importance: 'high',
      evidence: 'Static HTML cannot establish visible focus behaviour.',
      pageUrl: 'https://examplepractice.nhs.uk/',
      explanation: 'Rendered interaction was not available in this scan.',
      recommendedAction: 'Complete a keyboard-only review.',
      manualVerificationRequired: true,
    },
    {
      id: 'identity.practice-name',
      checkName: 'Practice name is clear',
      category: 'identity_trust',
      categoryLabel: 'Identity and trust',
      status: 'good',
      importance: 'high',
      evidence: 'Example Medical Practice was detected in the page heading.',
      pageUrl: 'https://examplepractice.nhs.uk/',
      explanation: 'Patients can identify the practice.',
      recommendedAction: '',
      manualVerificationRequired: false,
    },
  ],
  positiveFindings: ['Practice identity is prominent and agrees with the matched record.'],
  limitations: ['Availability was observed once and requires repeated testing.'],
  ...overrides,
});

afterEach(() => {
  vi.useRealTimers();
  delete globalThis.IntersectionObserver;
  vi.clearAllMocks();
});

describe('InspectionReport', () => {
  it('renders an evidence-backed successful report and supports keyboard restart', async () => {
    const user = userEvent.setup();
    const onNewInspection = vi.fn();
    render(<InspectionReport report={buildReport()} onNewInspection={onNewInspection} />);

    const report = screen.getByRole('article', { name: 'Practice Access Inspector report' });
    expect(within(report).getByRole('heading', { name: 'Example Medical Practice' })).toBeTruthy();
    expect(report.textContent).toContain('A12345');
    expect(report.textContent).toContain('71/100');
    expect(screen.getByRole('progressbar', { name: 'Identity and trust score' }).getAttribute('aria-valuenow')).toBe('92');
    expect(screen.queryByRole('progressbar', { name: 'Registration score' })).toBeNull();
    const unscored = screen.getByText('Registration', { selector: 'p' }).parentElement.parentElement;
    expect(unscored.textContent).toContain('—/100');
    expect(unscored.textContent).not.toContain('0/100');
    expect(unscored.className).toContain('border-slate-200');
    expect(unscored.className).not.toContain('border-red-200');
    expect(screen.getByText('Manual checks').parentElement.textContent).toContain('2');
    expect(screen.getByText(/not an official compliance assessment/i)).toBeTruthy();
    expect(screen.getByText(/Practice identity is prominent/i)).toBeTruthy();
    expect(screen.getByText(/Ongoing availability requires repeated testing/i)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Priority issues to review' })).toBeTruthy();
    expect(screen.getByText(/Observed: The online consultation link returned HTTP 404/i)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Most important barriers' })).toBeNull();

    const restart = screen.getByRole('button', { name: 'Inspect another website' });
    restart.focus();
    await user.keyboard('{Enter}');
    expect(onNewInspection).toHaveBeenCalledOnce();
  });

  it('explains a withheld headline score without presenting a misleading zero or fraction', () => {
    render(<InspectionReport report={buildReport({ overallScore: null, scoreBand: 'Not scored' })} />);

    const scorePanel = screen.getByText('Practice Access Score').parentElement;
    expect(scorePanel.textContent).toContain('Not scored');
    expect(scorePanel.textContent).toContain('Insufficient automated evidence');
    expect(scorePanel.textContent).not.toContain('/100');
    expect(scorePanel.textContent).not.toContain('0/100');
  });

  it('marks a partial result and filters findings by status and category', async () => {
    const user = userEvent.setup();
    render(<InspectionReport report={buildReport({ status: 'partial' })} onNewInspection={() => {}} />);

    expect(screen.getByText('Partial inspection').closest('[role="status"]')).toBeTruthy();
    const significant = screen.getByRole('button', { name: 'Significant issue (1)' });
    await user.click(significant);
    expect(significant.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Showing 1 of 4')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Online route destination works' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Practice name is clear' })).toBeNull();

    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Category' }),
      'accessibility_usability',
    );
    expect(screen.getByText('Showing 0 of 4')).toBeTruthy();
    expect(screen.getByText('No findings match these filters.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByText('Showing 4 of 4')).toBeTruthy();
  });

  it('offers Simple Surgery after the report without letting it reach the findings or exports', async () => {
    const user = userEvent.setup();
    render(<InspectionReport report={buildReport()} />);

    const promo = screen.getByRole('region', { name: /Simple Surgery/i });
    expect(promo.dataset.reportSection).toBe('simple-surgery');
    expect(promo.className).toContain('print:hidden');
    expect(promo.textContent).toContain('One password and simple forms');
    expect(promo.textContent).toMatch(/another product from the maker of CAIP Analytics/i);

    const free = within(promo).getByRole('link', { name: /Make your own, free/i });
    expect(free.getAttribute('href')).toBe('https://www.simplesurgery.co/free');
    expect(within(promo).getByRole('link', { name: /Hosted for £199 a year/i }).getAttribute('href'))
      .toBe('https://www.simplesurgery.co/buy');
    expect(within(promo).getByRole('link', { name: /See a sample website/i }).getAttribute('href'))
      .toBe('https://demo.simplesurgery.co');
    within(promo).getAllByRole('link').forEach((link) => {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    });

    // The block sits outside the analysis: it must not add a finding or an action.
    expect(screen.getByText('Showing 4 of 4')).toBeTruthy();
    const actions = document.querySelector('[data-report-section="actions"]');
    expect(actions.textContent).not.toMatch(/Simple Surgery/i);

    await user.click(free);
    expect(trackSimpleSurgeryClick).toHaveBeenCalledWith({
      destination: 'free',
      scoreBand: 'Generally good',
    });
  });

  it('records report views, meaningful engagement, scroll milestones and section views once', () => {
    vi.useFakeTimers();
    let observerCallback;
    const observed = [];
    globalThis.IntersectionObserver = class IntersectionObserver {
      constructor(callback) { observerCallback = callback; }
      observe(element) { observed.push(element); }
      unobserve() {}
      disconnect() {}
    };
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      value: 2_000,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 1_000,
    });
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      writable: true,
      value: 0,
    });
    const result = buildReport();

    render(<InspectionReport report={result} />);

    expect(trackPracticeAccessEvent).toHaveBeenCalledWith('report_viewed', { report: result });
    expect(observed.map((element) => element.dataset.reportSection)).toEqual(
      expect.arrayContaining(['summary', 'categories', 'actions', 'findings', 'positives', 'limitations', 'pages']),
    );

    act(() => {
      vi.advanceTimersByTime(8_000);
      window.scrollY = 250;
      fireEvent.scroll(window);
    });
    expect(trackPracticeAccessEvent).toHaveBeenCalledWith('report_engaged', {
      report: result,
      durationSeconds: 8,
    });
    expect(trackPracticeAccessEvent).toHaveBeenCalledWith('scroll_depth', { report: result, scrollDepth: 25 });

    act(() => {
      window.scrollY = 1_000;
      fireEvent.scroll(window);
      fireEvent.scroll(window);
    });
    for (const scrollDepth of [25, 50, 75, 100]) {
      expect(trackPracticeAccessEvent).toHaveBeenCalledWith('scroll_depth', { report: result, scrollDepth });
      expect(trackPracticeAccessEvent.mock.calls.filter(([type, details]) => (
        type === 'scroll_depth' && details.scrollDepth === scrollDepth
      ))).toHaveLength(1);
    }

    const summary = observed.find((element) => element.dataset.reportSection === 'summary');
    act(() => {
      observerCallback([{ target: summary, isIntersecting: true, intersectionRatio: 0.5 }]);
      observerCallback([{ target: summary, isIntersecting: true, intersectionRatio: 1 }]);
    });
    expect(trackPracticeAccessEvent.mock.calls.filter(([type, details]) => (
      type === 'section_viewed' && details.section === 'summary'
    ))).toHaveLength(1);
  });
});
