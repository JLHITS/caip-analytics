import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import CaipScheduleModal from '../src/components/modals/CaipScheduleModal.jsx';
import AiModelCard from '../src/components/admin/AiModelCard.jsx';

const json = (status, body) => Promise.resolve({ ok: status < 400, status, json: async () => body });

function mockApi(responses) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn((url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, body });
    const next = responses[body.action]?.shift();
    return json(...(next || [500, { error: 'unexpected' }]));
  }));
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('Monthly CAIP Analysis sign-up', () => {
  it('emails a code to an NHS address, then confirms it', async () => {
    const user = userEvent.setup();
    const calls = mockApi({
      'request-code': [[200, { ok: true, expiresInMinutes: 15 }]],
      confirm: [[200, { ok: true, alreadyActive: false, joinedExisting: true, firstAnalysis: 'sent-now', practiceName: 'Queens Park Medical Centre' }]],
    });
    const onConfirmed = vi.fn();
    render(<CaipScheduleModal isOpen onClose={() => {}} onConfirmed={onConfirmed} odsCode="A81002" practiceName="Queens Park Medical Centre" alreadyScheduled />);

    expect(screen.getByText(/Colleagues already receive this practice’s analysis/)).toBeTruthy();
    await user.type(screen.getByLabelText('NHS email address'), 'jo.bloggs@nhs.net');
    await user.click(screen.getByRole('button', { name: 'Email me a code' }));

    expect(calls[0]).toEqual({
      url: '/api/caip-schedule',
      body: { action: 'request-code', email: 'jo.bloggs@nhs.net', odsCode: 'A81002', practiceName: 'Queens Park Medical Centre' },
    });
    expect(await screen.findByText(/We’ve sent a 6-digit code to/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Resend code in \d+s/ }).disabled).toBe(true);

    await user.type(screen.getByLabelText('Confirmation code'), '123 456');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(calls[1].body).toEqual({ action: 'confirm', email: 'jo.bloggs@nhs.net', odsCode: 'A81002', code: '123456' });
    const status = await screen.findByRole('status');
    expect(status.textContent).toMatch(/You’re set up for Queens Park Medical Centre/);
    expect(status.textContent).toMatch(/already had a monthly analysis, so you’ve joined it/);
    expect(status.textContent).toMatch(/on its way to your inbox now/);
    expect(onConfirmed).toHaveBeenCalledWith(expect.objectContaining({ joinedExisting: true, firstAnalysis: 'sent-now' }));
  });

  it('refuses addresses outside nhs.net and nhs.uk without calling the server', async () => {
    const user = userEvent.setup();
    const calls = mockApi({});
    render(<CaipScheduleModal isOpen onClose={() => {}} odsCode="A81002" practiceName="Queens Park Medical Centre" />);

    await user.type(screen.getByLabelText('NHS email address'), 'jo@gmail.com');
    await user.click(screen.getByRole('button', { name: 'Email me a code' }));
    expect(screen.getByRole('alert').textContent).toMatch(/@nhs\.net or nhs\.uk/);
    expect(calls).toHaveLength(0);
  });

  it('shows the server’s reason when a code is wrong and lets the person try again', async () => {
    const user = userEvent.setup();
    mockApi({
      'request-code': [[200, { ok: true }]],
      confirm: [[400, { error: 'That code isn’t right. Check the email and try again.', reason: 'invalid' }]],
    });
    render(<CaipScheduleModal isOpen onClose={() => {}} odsCode="A81002" practiceName="Queens Park Medical Centre" />);

    await user.type(screen.getByLabelText('NHS email address'), 'jo@nhs.net');
    await user.click(screen.getByRole('button', { name: 'Email me a code' }));
    await user.type(await screen.findByLabelText('Confirmation code'), '000000');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/That code isn’t right/);
    expect(screen.getByLabelText('Confirmation code').value).toBe('000000');
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeTruthy();
  });
});

describe('Admin AI model card', () => {
  it('shows the model defined in the environment and warns when the discounted window may not apply', () => {
    render(<AiModelCard config={{
      apiKeyConfigured: true,
      onDemand: { model: 'gpt-5.4', modelSource: 'OPENAI_MODEL', reasoningEffort: 'high', reasoningSource: 'OPENAI_REASONING_EFFORT', maxOutputTokens: 25000 },
      scheduled: { model: 'gpt-5.4', modelSource: 'OPENAI_MODEL', completionWindow: '8h', windowSupported: false },
    }} />);

    expect(screen.getByTestId('ai-model-on-demand').textContent).toBe('gpt-5.4');
    expect(screen.getAllByText('from OPENAI_MODEL')).toHaveLength(2);
    expect(screen.getByText('OPENAI_KEY set')).toBeTruthy();
    expect(screen.getByText(/8 hours \(40% off\)/)).toBeTruthy();
    expect(screen.getByText(/fall back to standard background priority/)).toBeTruthy();
  });
});
