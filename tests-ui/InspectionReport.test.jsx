import React, { useState } from 'react';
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
import { createAudit, emptyReview, rateCriterion } from '../src/utils/practiceWebsite/review.js';
import { buildReport } from './practiceWebsiteReport.js';

const FAULTS = {
  'NHSE-01': { status: 'to_check', evidence: 'Only opening the site can confirm it.' },
  'NHSE-02': { status: 'inadequate', evidence: 'No link called “Appointments” was found.' },
  'NHSE-03': { status: 'adequate', provisional: true },
  'COMP-71': { status: 'fail', evidence: 'No address was found.' },
};

function Harness({ start, ...props }) {
  const [audit, setAudit] = useState(start);
  const change = (update) => setAudit((current) => ({ ...current, review: update(current.review) }));
  return <InspectionReport audit={audit} onReviewChange={change} onRate={(id, value) => change((review) => rateCriterion(review, id, value))} {...props} />;
}
const show = (report = { findings: FAULTS }, props = {}) => render(<Harness start={createAudit(buildReport(report))} {...props} />);
const section = (name) => document.querySelector(`[data-report-section="${name}"]`);
const tally = (label) => within(section('summary')).getAllByText(label)[0].closest('div').textContent;

afterEach(() => {
  vi.useRealTimers();
  delete globalThis.IntersectionObserver;
  vi.clearAllMocks();
});

describe('InspectionReport', () => {
  it('leads with NHS England’s own counts and keeps the CAIP score separate', async () => {
    const user = userEvent.setup();
    const onNewInspection = vi.fn();
    show(undefined, { onNewInspection });

    const report = screen.getByRole('article', { name: 'Practice Website Inspector report' });
    expect(within(report).getByRole('heading', { level: 1, name: 'Example Medical Practice' })).toBeTruthy();
    expect(tally('Well')).toContain('47');
    expect(tally('Adequate')).toContain('1');
    expect(tally('Inadequate')).toContain('1');
    expect(tally('Needs a person')).toContain('1');
    expect(section('summary').textContent).toContain('97 out of 100');
    expect(section('summary').textContent).toContain('NHS England does not score websites');

    const restart = screen.getByRole('button', { name: 'Your audits and new inspection' });
    restart.focus();
    await user.keyboard('{Enter}');
    expect(onNewInspection).toHaveBeenCalledOnce();
  });

  it('explains a missing score instead of showing a zero', () => {
    const unrated = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`NHSE-${String(index + 1).padStart(2, '0')}`, { status: 'to_check' }]));
    show({ findings: unrated });
    expect(section('summary').textContent).toContain('Not scored yet. At least 30 of the 50 standards need a rating.');
    expect(section('summary').textContent).not.toContain('out of 100');
  });

  it('lists what to fix with the evidence and who can fix it', () => {
    show();
    const actions = section('actions');
    expect(within(actions).getAllByRole('listitem')).toHaveLength(2);
    expect(actions.textContent).toContain('No link called “Appointments” was found.');
    expect(actions.textContent).toContain('Who can fix it');
  });

  it('lets a person rate a check, updates the counts and puts it on the list to fix', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: 'Needs a person (1)' }));
    expect(screen.getByText('Showing 1 of 116 checks.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Check and rate/ }));
    await user.click(screen.getByRole('radio', { name: 'Inadequate' }));

    expect(tally('Inadequate')).toContain('2');
    expect(tally('Needs a person')).toContain('0');
    expect(within(section('actions')).getAllByRole('listitem')).toHaveLength(3);
    // It no longer matches the filter, but it must not vanish while being rated.
    expect(screen.getByText('Rated by you')).toBeTruthy();

    await user.click(screen.getByRole('radio', { name: 'Not rated yet' }));
    expect(tally('Needs a person')).toContain('1');
  });

  it('filters checks and offers a way back when nothing matches', async () => {
    const user = userEvent.setup();
    show({ findings: { 'NHSE-02': FAULTS['NHSE-02'] } });
    const toFix = screen.getByRole('button', { name: 'To fix (1)' });
    await user.click(toFix);
    expect(toFix.getAttribute('aria-pressed')).toBe('true');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Section' }), 'compliance');
    expect(screen.getByText('No checks match these filters.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByText('Showing 116 of 116 checks.')).toBeTruthy();
  });

  it('shows what has changed since an earlier audit and what was said last time', async () => {
    const user = userEvent.setup();
    const previous = createAudit(
      buildReport({ inspectionId: 'earlier', inspectedAt: '2026-01-05T11:30:00.000Z', findings: { 'NHSE-04': { status: 'inadequate' } } }),
      { ...emptyReview(), ratings: { 'NHSE-01': { status: 'well', note: 'No pop-ups on a phone.' } } },
    );
    show(undefined, { previous, earlier: [{ id: 'earlier', inspectedAt: '2026-01-05T11:30:00.000Z' }] });
    const comparison = section('comparison');
    expect(within(comparison).getByRole('heading', { name: 'Improved (1)' })).toBeTruthy();
    expect(within(comparison).getByRole('heading', { name: 'Got worse (3)' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Needs a person (1)' }));
    await user.click(screen.getByRole('button', { name: /Check and rate/ }));
    expect(section('findings').textContent).toContain('Last time: Well, rated by a person');
    expect(section('findings').textContent).toContain('No pop-ups on a phone.');
  });

  it('explains partial and self-declared inspections, and a problem saving', () => {
    show({ status: 'partial', validation: { state: 'self_declared', selfDeclared: true, practice: { name: 'Riverbank' } } }, { saveProblem: 'Not saved: storage is full.' });
    expect(screen.getByText('Some pages could not be read').closest('[role="status"]')).toBeTruthy();
    expect(screen.getByText('You confirmed this practice yourself')).toBeTruthy();
    expect(screen.getByText('Not saved: storage is full.')).toBeTruthy();
    expect(screen.queryByText('Saved in this browser')).toBeNull();
  });

  it('labels the Simple Surgery advert as one and makes no claim about its results', async () => {
    const user = userEvent.setup();
    show();
    const promo = section('simple-surgery');
    expect(promo.textContent).toContain('Advert from the maker of CAIP');
    expect(promo.textContent).toMatch(/does not mean a website will pass this inspection/i);
    expect(promo.textContent).not.toMatch(/already meets|legal minimum|WCAG/i);
    expect(section('actions').textContent).not.toMatch(/Simple Surgery/i);
    for (const link of within(promo).getAllByRole('link')) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
    const free = within(promo).getByRole('link', { name: /Build your own for free/i });
    expect(free.getAttribute('href')).toBe('https://www.simplesurgery.co/free');
    await user.click(free);
    expect(trackSimpleSurgeryClick).toHaveBeenCalledWith({ destination: 'free', scoreBand: 'Strong' });
  });

  it('records report views, engagement, scroll milestones and section views once, whatever the reviewer types', async () => {
    vi.useFakeTimers();
    let observerCallback;
    const observed = [];
    globalThis.IntersectionObserver = class IntersectionObserver {
      constructor(callback) { observerCallback = callback; }
      observe(element) { observed.push(element); }
      unobserve() {}
      disconnect() {}
    };
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 2_000 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1_000 });
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 0 });
    show();
    const { report } = trackPracticeAccessEvent.mock.calls.find(([type]) => type === 'report_viewed')[1];
    expect(observed.map((element) => element.dataset.reportSection)).toEqual(
      expect.arrayContaining(['summary', 'actions', 'comparison', 'findings', 'review', 'limitations', 'pages', 'simple-surgery']),
    );

    act(() => {
      vi.advanceTimersByTime(8_000);
      window.scrollY = 250;
      fireEvent.scroll(window);
    });
    expect(trackPracticeAccessEvent).toHaveBeenCalledWith('report_engaged', { report, durationSeconds: 8 });

    fireEvent.click(screen.getByRole('checkbox', { name: /checked the site on a phone/i }));
    act(() => {
      window.scrollY = 1_000;
      fireEvent.scroll(window);
      fireEvent.scroll(window);
      const summary = observed.find((element) => element.dataset.reportSection === 'summary');
      observerCallback([{ target: summary, isIntersecting: true, intersectionRatio: 0.5 }]);
      observerCallback([{ target: summary, isIntersecting: true, intersectionRatio: 1 }]);
    });
    const calls = (type, match = () => true) => trackPracticeAccessEvent.mock.calls.filter(([name, details]) => name === type && match(details));
    for (const depth of [25, 50, 75, 100]) expect(calls('scroll_depth', (details) => details.scrollDepth === depth)).toHaveLength(1);
    expect(calls('section_viewed', (details) => details.section === 'summary')).toHaveLength(1);
    expect(calls('report_viewed')).toHaveLength(1);
  });
});
