import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  submitPracticeAccessFeedback,
  trackPracticeAccessEvent,
} = vi.hoisted(() => ({
  submitPracticeAccessFeedback: vi.fn(),
  trackPracticeAccessEvent: vi.fn(),
}));

vi.mock('../src/utils/practiceAccessAnalytics.js', () => ({
  createPracticeAccessFeedbackId: () => 'feedback_test_123',
  PRACTICE_ACCESS_EVENT_TYPES: {
    FEEDBACK_PROMPT_SHOWN: 'feedback_prompt_shown',
    FEEDBACK_DISMISSED: 'feedback_dismissed',
  },
  PRACTICE_ACCESS_FEEDBACK_STATE_KEY: 'caip-practice-access-feedback-v1',
  submitPracticeAccessFeedback,
  trackPracticeAccessEvent,
}));

import PracticeAccessFeedbackPrompt, {
  PRACTICE_ACCESS_FEEDBACK_DELAY_MS,
  PRACTICE_ACCESS_FEEDBACK_SCROLL_PX,
} from '../src/components/practice-access/PracticeAccessFeedbackPrompt.jsx';
import { PRACTICE_ACCESS_FEEDBACK_STATE_KEY } from '../src/utils/practiceAccessAnalytics.js';

const report = { inspectionId: 'inspection-feedback-1' };

const scrollPastThreshold = () => {
  window.scrollY = PRACTICE_ACCESS_FEEDBACK_SCROLL_PX + 1;
  fireEvent.scroll(window);
};

const finishViewingDelay = () => {
  act(() => {
    vi.advanceTimersByTime(PRACTICE_ACCESS_FEEDBACK_DELAY_MS);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(window, 'scrollY', {
    configurable: true,
    writable: true,
    value: 0,
  });
  submitPracticeAccessFeedback.mockReset();
  submitPracticeAccessFeedback.mockResolvedValue({ ok: true });
  trackPracticeAccessEvent.mockReset();
  trackPracticeAccessEvent.mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('PracticeAccessFeedbackPrompt', () => {
  it('waits for both meaningful scrolling and time spent viewing the report', () => {
    render(<PracticeAccessFeedbackPrompt report={report} />);

    scrollPastThreshold();
    expect(screen.queryByRole('dialog')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(PRACTICE_ACCESS_FEEDBACK_DELAY_MS - 1);
    });
    expect(screen.queryByRole('dialog')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByRole('dialog', { name: 'Was this report useful?' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Useful' }));
    expect(trackPracticeAccessEvent).toHaveBeenCalledWith('feedback_prompt_shown', { report });
  });

  it('also opens when the user scrolls after the viewing delay has elapsed', () => {
    render(<PracticeAccessFeedbackPrompt report={report} />);
    finishViewingDelay();
    expect(screen.queryByRole('dialog')).toBeNull();

    scrollPastThreshold();
    expect(screen.getByRole('dialog', { name: 'Was this report useful?' })).toBeTruthy();
  });

  it('never interrupts someone who is rating checks, and asks once they have moved on', () => {
    render(
      <>
        <section data-report-section="findings"><button type="button">Adequate</button></section>
        <button type="button">PDF</button>
        <PracticeAccessFeedbackPrompt report={report} />
      </>,
    );
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Adequate' }));
    finishViewingDelay();
    scrollPastThreshold();
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.pointerDown(screen.getByRole('button', { name: 'PDF' }));
    scrollPastThreshold();
    expect(screen.getByRole('dialog', { name: 'Was this report useful?' })).toBeTruthy();
  });

  it('never prompts a user who has previously recorded a rating', () => {
    window.localStorage.setItem(PRACTICE_ACCESS_FEEDBACK_STATE_KEY, JSON.stringify({ usefulness: 'useful' }));
    render(<PracticeAccessFeedbackPrompt report={report} />);

    scrollPastThreshold();
    finishViewingDelay();

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('snoozes a dismissal for this report without marking feedback as provided', () => {
    render(<PracticeAccessFeedbackPrompt report={report} />);
    scrollPastThreshold();
    finishViewingDelay();

    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.localStorage.getItem(PRACTICE_ACCESS_FEEDBACK_STATE_KEY)).toBeNull();
    expect(Object.keys(window.sessionStorage).some((key) => key.includes(report.inspectionId))).toBe(true);
    expect(submitPracticeAccessFeedback).not.toHaveBeenCalled();
    expect(trackPracticeAccessEvent).toHaveBeenCalledWith('feedback_dismissed', { report });
  });

  it('records a rating in one click and sends optional text with the same anonymous feedback ID', async () => {
    render(<PracticeAccessFeedbackPrompt report={report} />);
    scrollPastThreshold();
    finishViewingDelay();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Useful' }));
      await Promise.resolve();
    });

    expect(screen.getByRole('textbox', { name: /Anything else to share/i })).toBeTruthy();
    expect(screen.getByText(/do not include patient or personal information/i)).toBeTruthy();
    const stored = JSON.parse(window.localStorage.getItem(PRACTICE_ACCESS_FEEDBACK_STATE_KEY));
    expect(stored).toMatchObject({ version: 1, usefulness: 'useful' });
    expect(stored.feedbackId).toBeTruthy();
    expect(submitPracticeAccessFeedback).toHaveBeenCalledTimes(1);
    expect(submitPracticeAccessFeedback.mock.calls[0][0]).toEqual({
      feedbackId: stored.feedbackId,
      usefulness: 'useful',
      report,
    });

    fireEvent.change(screen.getByRole('textbox', { name: /Anything else to share/i }), {
      target: { value: 'The priorities were clear and actionable.' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send comment' }));
      await Promise.resolve();
    });

    expect(submitPracticeAccessFeedback).toHaveBeenCalledTimes(2);
    expect(submitPracticeAccessFeedback.mock.calls[1][0]).toEqual({
      feedbackId: stored.feedbackId,
      usefulness: 'useful',
      feedback: 'The priorities were clear and actionable.',
      report,
    });
    expect(screen.getByText('Your comment was sent. Thank you.')).toBeTruthy();
  });

  it('does not permanently suppress the prompt when the rating request fails', async () => {
    submitPracticeAccessFeedback.mockRejectedValueOnce(new Error('Connection lost.'));
    render(<PracticeAccessFeedbackPrompt report={report} />);
    scrollPastThreshold();
    finishViewingDelay();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Not useful' }));
      await Promise.resolve();
    });

    expect(window.localStorage.getItem(PRACTICE_ACCESS_FEEDBACK_STATE_KEY)).toBeNull();
    expect(screen.getByText('Rating not yet recorded')).toBeTruthy();
    expect(screen.queryByText(/thank you .* rating recorded/i)).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('has not been recorded');
    expect(screen.getByRole('button', { name: 'Retry rating' })).toBeTruthy();
  });

  it('can be dismissed quickly with Escape or by pressing the backdrop', () => {
    const { rerender } = render(<PracticeAccessFeedbackPrompt report={report} />);
    scrollPastThreshold();
    finishViewingDelay();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.localStorage.getItem(PRACTICE_ACCESS_FEEDBACK_STATE_KEY)).toBeNull();

    const nextReport = { inspectionId: 'inspection-feedback-2' };
    rerender(<PracticeAccessFeedbackPrompt key={nextReport.inspectionId} report={nextReport} />);
    scrollPastThreshold();
    finishViewingDelay();
    const dialog = screen.getByRole('dialog', { name: 'Was this report useful?' });
    fireEvent.mouseDown(dialog.parentElement);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
