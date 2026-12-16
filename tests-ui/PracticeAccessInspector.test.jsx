import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { trackLocalToolEvent, trackPracticeAccessEvent } = vi.hoisted(() => ({
  trackLocalToolEvent: vi.fn(),
  trackPracticeAccessEvent: vi.fn(() => Promise.resolve(true)),
}));

vi.mock('../src/utils/practiceAccessClient.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, inspectPracticeWebsite: vi.fn() };
});

vi.mock('../src/utils/localToolAnalytics.js', () => ({
  LOCAL_TOOL_IDS: { PRACTICE_ACCESS: 'practice_access' },
  trackLocalToolEvent,
}));

vi.mock('../src/utils/practiceAccessAnalytics.js', () => ({
  PRACTICE_ACCESS_EVENT_TYPES: {
    TOOL_OPENED: 'tool_opened',
    INSPECTION_STARTED: 'inspection_started',
    INSPECTION_COMPLETED: 'inspection_completed',
    INSPECTION_FAILED: 'inspection_failed',
    INSPECTION_CANCELLED: 'inspection_cancelled',
    VALIDATION_FAILED: 'validation_failed',
    SELF_VERIFICATION_USED: 'self_verification_used',
    REPORT_VIEWED: 'report_viewed',
    REPORT_ENGAGED: 'report_engaged',
    SCROLL_DEPTH: 'scroll_depth',
    SECTION_VIEWED: 'section_viewed',
    EXPORT_USED: 'export_used',
    NEW_INSPECTION_STARTED: 'new_inspection_started',
    FEEDBACK_PROMPT_SHOWN: 'feedback_prompt_shown',
    FEEDBACK_DISMISSED: 'feedback_dismissed',
  },
  PRACTICE_ACCESS_FEEDBACK_STATE_KEY: 'caip-practice-access-feedback-v1',
  createPracticeAccessFeedbackId: () => 'feedback_test_id',
  submitPracticeAccessFeedback: vi.fn(() => Promise.resolve({ ok: true })),
  trackPracticeAccessEvent,
  trackSimpleSurgeryClick: vi.fn(),
}));

import PracticeAccessInspector from '../src/components/practice-access/PracticeAccessInspector.jsx';
import { inspectPracticeWebsite } from '../src/utils/practiceAccessClient.js';
import { listSavedAudits, loadSavedAudit } from '../src/utils/practiceWebsite/savedAudits.js';
import { buildReport } from './practiceWebsiteReport.js';

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
};

const report = buildReport;

beforeEach(() => {
  localStorage.clear();
  inspectPracticeWebsite.mockReset();
  trackLocalToolEvent.mockReset();
  trackPracticeAccessEvent.mockClear();
});

describe('PracticeAccessInspector', () => {
  it('starts once from an initial URL and marks that navigation value as consumed', async () => {
    const onInitialUrlConsumed = vi.fn();
    inspectPracticeWebsite.mockResolvedValue(report());

    render(
      <PracticeAccessInspector
        initialUrl="examplepractice.nhs.uk"
        onInitialUrlConsumed={onInitialUrlConsumed}
      />,
    );

    await waitFor(() => expect(inspectPracticeWebsite).toHaveBeenCalledTimes(1));
    expect(inspectPracticeWebsite.mock.calls[0][0].url).toBe('examplepractice.nhs.uk');
    expect(onInitialUrlConsumed).toHaveBeenCalledTimes(1);
  });

  it('validates the form accessibly and never calls the service for invalid input', async () => {
    const user = userEvent.setup();
    render(<PracticeAccessInspector />);

    const input = screen.getByRole('textbox', { name: 'Enter your GP practice website' });
    await user.click(screen.getByRole('button', { name: 'Inspect website' }));

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/enter your GP practice website/i);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toContain(alert.id);
    expect(inspectPracticeWebsite).not.toHaveBeenCalled();
    expect(trackPracticeAccessEvent).toHaveBeenCalledWith('validation_failed', {
      source: 'client_url',
      errorCode: 'invalid_website_url',
    });
    await waitFor(() => expect(document.activeElement).toBe(input));
  });

  it('renders streamed stages in a live region and cancellation aborts the request', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    let requestSignal;
    inspectPracticeWebsite.mockImplementation(({ signal, onProgress }) => {
      requestSignal = signal;
      onProgress({ id: 'validate', label: 'Validating practice', message: 'Matched website evidence.' });
      onProgress({
        id: 'discover',
        label: 'Finding important pages',
        message: 'Two pages discovered.',
        completed: 2,
        total: 5,
      });
      return pending.promise;
    });
    render(<PracticeAccessInspector />);

    const input = screen.getByRole('textbox', { name: 'Enter your GP practice website' });
    await user.type(input, 'examplepractice.nhs.uk');
    await user.keyboard('{Enter}');

    expect(await screen.findByRole('heading', { name: 'Inspecting the practice website' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Finding important pages');
    expect(screen.getByText('Validating practice').closest('li').textContent).toContain('Done');
    expect(screen.getByRole('progressbar', { name: 'Finding important pages progress' }).getAttribute('aria-valuenow')).toBe('2');

    await user.click(screen.getByRole('button', { name: 'Cancel inspection' }));
    expect(requestSignal.aborted).toBe(true);
    expect(trackPracticeAccessEvent).toHaveBeenCalledWith('inspection_cancelled', expect.objectContaining({ source: 'user' }));
    expect((await screen.findByText('Inspection cancelled. You can edit the address and try again.')).getAttribute('role')).toBe('status');
    expect(screen.getByRole('textbox', { name: 'Enter your GP practice website' })).toBeTruthy();
  });

  it('offers ODS fallback after validation failure and retries with a validated code', async () => {
    const user = userEvent.setup();
    inspectPracticeWebsite
      .mockResolvedValueOnce(report({
        status: 'validation_failed',
        validation: {
          state: 'unable',
          label: 'Unable to verify',
          reason: 'No exact active practice domain match was found.',
          evidence: ['The homepage name did not match the directory record.'],
          practice: null,
        },
      }))
      .mockResolvedValueOnce(report());

    render(<PracticeAccessInspector />);
    await user.type(
      screen.getByRole('textbox', { name: 'Enter your GP practice website' }),
      'examplepractice.nhs.uk',
    );
    await user.click(screen.getByRole('button', { name: 'Inspect website' }));

    expect(await screen.findByRole('heading', {
      name: /could not confidently match this website/i,
    })).toBeTruthy();
    const odsInput = screen.getByRole('textbox', { name: 'Practice ODS code' });
    await user.type(odsInput, '**');
    await user.click(screen.getByRole('button', { name: 'Try again with ODS code' }));
    expect(screen.getByRole('alert').textContent).toMatch(/valid ODS code/i);
    expect(inspectPracticeWebsite).toHaveBeenCalledTimes(1);

    await user.clear(odsInput);
    await user.type(odsInput, 'a12345');
    await user.keyboard('{Enter}');

    expect(await screen.findByRole('article', { name: 'Practice Website Inspector report' })).toBeTruthy();
    expect(inspectPracticeWebsite).toHaveBeenCalledTimes(2);
    expect(inspectPracticeWebsite.mock.calls[1][0]).toMatchObject({
      url: 'https://examplepractice.nhs.uk/',
      odsCode: 'A12345',
    });
  });

  it('lets a user self-verify a failed match and shows the report as self-verified', async () => {
    const user = userEvent.setup();
    inspectPracticeWebsite
      .mockResolvedValueOnce(report({
        status: 'validation_failed',
        validation: {
          state: 'unable',
          label: 'Unable to verify',
          reason: 'No exact active practice domain match was found.',
          evidence: [],
          practice: null,
          canSelfVerify: true,
        },
      }))
      .mockResolvedValueOnce(report({
        validation: {
          state: 'self_declared',
          label: 'Self-verified by user',
          selfDeclared: true,
          reason: 'The person requesting this inspection confirmed the practice.',
          practice: { name: 'Riverbank Medical Centre', odsCode: '' },
        },
      }));

    render(<PracticeAccessInspector />);
    await user.type(
      screen.getByRole('textbox', { name: 'Enter your GP practice website' }),
      'examplepractice.nhs.uk',
    );
    await user.click(screen.getByRole('button', { name: 'Inspect website' }));

    expect(await screen.findByRole('heading', {
      name: /could not confidently match this website/i,
    })).toBeTruthy();

    // The declaration is refused until it is both named and confirmed.
    const selfVerifyButton = screen.getByRole('button', { name: /self-verify and run the inspection/i });
    await user.click(selfVerifyButton);
    expect(screen.getByRole('alert').textContent).toMatch(/name of the practice/i);
    expect(inspectPracticeWebsite).toHaveBeenCalledTimes(1);

    await user.type(screen.getByRole('textbox', { name: 'Practice name' }), 'Riverbank Medical Centre');
    await user.click(selfVerifyButton);
    expect(screen.getByRole('alert').textContent).toMatch(/confirm/i);
    expect(inspectPracticeWebsite).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('checkbox'));
    await user.click(selfVerifyButton);

    expect(await screen.findByRole('article', { name: 'Practice Website Inspector report' })).toBeTruthy();
    expect(inspectPracticeWebsite).toHaveBeenCalledTimes(2);
    expect(inspectPracticeWebsite.mock.calls[1][0]).toMatchObject({
      url: 'https://examplepractice.nhs.uk/',
      selfVerification: { confirmed: true, practiceName: 'Riverbank Medical Centre' },
    });
    expect(trackPracticeAccessEvent).toHaveBeenCalledWith(
      'self_verification_used',
      expect.objectContaining({ practiceName: 'Riverbank Medical Centre' }),
    );
    expect(screen.getByText('You confirmed this practice yourself')).toBeTruthy();
  });

  it('warns that a self-verification is logged with the request address', async () => {
    const user = userEvent.setup();
    inspectPracticeWebsite.mockResolvedValueOnce(report({
      status: 'validation_failed',
      validation: { state: 'unable', label: 'Unable to verify', reason: 'No match.', evidence: [], practice: null },
    }));

    render(<PracticeAccessInspector />);
    await user.type(
      screen.getByRole('textbox', { name: 'Enter your GP practice website' }),
      'examplepractice.nhs.uk',
    );
    await user.click(screen.getByRole('button', { name: 'Inspect website' }));

    expect(await screen.findByRole('heading', {
      name: /could not confidently match this website/i,
    })).toBeTruthy();
    expect(screen.getByText(/IP address of this request/i)).toBeTruthy();
  });

  it('shows a partial report without treating unavailable checks as a fatal scan', async () => {
    const user = userEvent.setup();
    inspectPracticeWebsite.mockResolvedValue(report({
      status: 'partial',
      findings: { 'TECH-01': { status: 'to_check', evidence: 'The external service timed out.' } },
    }));
    render(<PracticeAccessInspector />);

    await user.type(
      screen.getByRole('textbox', { name: 'Enter your GP practice website' }),
      'examplepractice.nhs.uk',
    );
    await user.keyboard('{Enter}');

    expect(await screen.findByText('Some pages could not be read')).toBeTruthy();
    expect(screen.getByText('The external service timed out.')).toBeTruthy();
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'auto' });
    expect(trackLocalToolEvent).toHaveBeenCalledWith({
      tool: 'practice_access',
      action: 'analysis_completed',
      eventName: 'practice_access_analysis_completed',
      surface: 'main',
      source: 'live',
      params: { type: 'partial' },
    });
    expect(JSON.stringify(trackLocalToolEvent.mock.calls)).not.toMatch(/examplepractice|a12345|ng1 1aa/i);
    expect(trackPracticeAccessEvent).toHaveBeenCalledWith('inspection_completed', expect.objectContaining({
      report: expect.objectContaining({ status: 'partial' }),
    }));
  });

  it('shows a fatal error and a keyboard retry can recover to a successful report', async () => {
    const user = userEvent.setup();
    const timeout = Object.assign(new Error('The practice website timed out. Please try again.'), {
      code: 'request_timeout',
    });
    inspectPracticeWebsite.mockRejectedValueOnce(timeout).mockResolvedValueOnce(report());
    render(<PracticeAccessInspector />);

    await user.type(
      screen.getByRole('textbox', { name: 'Enter your GP practice website' }),
      'examplepractice.nhs.uk',
    );
    await user.keyboard('{Enter}');

    const errorRegion = await screen.findByRole('alert');
    expect(within(errorRegion).getByRole('heading', { name: 'The inspection could not be completed' })).toBeTruthy();
    expect(errorRegion.textContent).toContain('request_timeout');
    expect(trackPracticeAccessEvent).toHaveBeenCalledWith('inspection_failed', expect.objectContaining({
      errorCode: 'request_timeout',
    }));

    const retry = within(errorRegion).getByRole('button', { name: 'Retry inspection' });
    retry.focus();
    await user.keyboard('{Enter}');

    expect(await screen.findByRole('article', { name: 'Practice Website Inspector report' })).toBeTruthy();
    expect(inspectPracticeWebsite).toHaveBeenCalledTimes(2);
  });

  const inspect = async (user) => {
    await user.type(screen.getByRole('textbox', { name: 'Enter your GP practice website' }), 'examplepractice.nhs.uk');
    await user.click(screen.getByRole('button', { name: 'Inspect website' }));
    return screen.findByRole('article', { name: 'Practice Website Inspector report' });
  };

  it('saves an audit, reopens it and compares it with a fresh check', async () => {
    const user = userEvent.setup();
    inspectPracticeWebsite
      .mockResolvedValueOnce(report({ inspectionId: 'january', inspectedAt: '2026-01-10T09:00:00.000Z', findings: { 'NHSE-32': { status: 'inadequate' }, 'NHSE-01': { status: 'to_check' } } }))
      .mockResolvedValueOnce(report({ inspectionId: 'july', inspectedAt: '2026-07-10T09:00:00.000Z', findings: { 'NHSE-01': { status: 'to_check' } } }));
    const { unmount } = render(<PracticeAccessInspector />);
    await inspect(user);

    await user.click(screen.getByRole('button', { name: /Check and rate No pop-ups|Check and rate.*No pop-ups/ }));
    await user.click(screen.getByRole('radio', { name: 'Adequate' }));
    await user.type(screen.getByRole('textbox', { name: 'Website supplier or template' }), 'Example Web Ltd');
    await user.tab();
    await waitFor(() => expect(loadSavedAudit('january').review).toMatchObject({ supplier: 'Example Web Ltd', ratings: { 'NHSE-01': { status: 'adequate' } } }));

    unmount();
    render(<PracticeAccessInspector />);
    await user.click(screen.getByRole('button', { name: /^Open the audit of Example Medical Practice/ }));
    expect(screen.getByText('Rated by you')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Run a fresh check' }));

    await screen.findByRole('heading', { name: 'Improved (1)' });
    expect(inspectPracticeWebsite.mock.calls[1][0]).toMatchObject({ url: 'https://examplepractice.nhs.uk/', odsCode: 'A12345', fresh: true });
    expect(screen.getByRole('textbox', { name: 'Website supplier or template' }).value).toBe('Example Web Ltd');
    // A rating is never carried over: the website may have changed.
    expect(screen.queryByText('Rated by you')).toBeNull();
    expect(listSavedAudits().map((entry) => entry.id)).toEqual(['july', 'january']);
  });

  it('keeps a review when the same recent result is served again', async () => {
    const user = userEvent.setup();
    inspectPracticeWebsite.mockResolvedValue(report({ findings: { 'NHSE-01': { status: 'to_check' } } }));
    render(<PracticeAccessInspector />);
    await inspect(user);
    await user.click(screen.getByRole('button', { name: /Check and rate.*No pop-ups/ }));
    await user.click(screen.getByRole('radio', { name: 'Well' }));
    await user.click(screen.getByRole('button', { name: 'Your audits and new inspection' }));
    await inspect(user);
    expect(screen.getByText('Rated by you')).toBeTruthy();
    expect(listSavedAudits()).toHaveLength(1);
  });

  it('opens an audit file from another computer and refuses other files', async () => {
    const user = userEvent.setup();
    render(<PracticeAccessInspector />);
    const picker = screen.getByLabelText('Audit file');
    const file = (contents) => Object.assign(new File([contents], 'audit.json', { type: 'application/json' }), { text: async () => contents });
    await user.upload(picker, file('{"hello":1}'));
    expect(await screen.findByText(/not a Practice Website Inspector audit/)).toBeTruthy();

    await user.upload(picker, file(JSON.stringify(report({ inspectionId: 'shared' }))));
    expect(await screen.findByRole('article', { name: 'Practice Website Inspector report' })).toBeTruthy();
    expect(loadSavedAudit('shared')).toBeTruthy();
  });

  it('deletes a saved audit only after a second step', async () => {
    const user = userEvent.setup();
    inspectPracticeWebsite.mockResolvedValue(report());
    render(<PracticeAccessInspector />);
    await inspect(user);
    await user.click(screen.getByRole('button', { name: 'Your audits and new inspection' }));
    await user.click(screen.getByRole('button', { name: /^Delete the audit/ }));
    expect(listSavedAudits()).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Delete for good' }));
    expect(listSavedAudits()).toHaveLength(0);
  });
});
