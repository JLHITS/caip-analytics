import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import CAIPConsentModal from '../src/components/modals/CAIPConsentModal.jsx';
import EmailAnalysisModal from '../src/components/modals/EmailAnalysisModal.jsx';

describe('Email analysis modal', () => {
  it('refuses addresses outside nhs.net and nhs.uk without sending', async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    render(<EmailAnalysisModal isOpen onClose={() => {}} onSend={onSend} practiceName="Example Medical Practice" />);

    const input = screen.getByLabelText('NHS email address');
    for (const address of ['someone@gmail.com', 'a.person@nhs.scot']) {
      await user.clear(input);
      await user.type(input, address);
      await user.click(screen.getByRole('button', { name: 'Send email' }));
      expect(screen.getByRole('alert').textContent).toMatch(/Enter an @nhs\.net or nhs\.uk email address/);
    }
    expect(onSend).not.toHaveBeenCalled();
  });

  it('sends to an NHS address, confirms it and remembers it for next time', async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockResolvedValue(undefined);
    const { unmount } = render(<EmailAnalysisModal isOpen onClose={() => {}} onSend={onSend} />);

    await user.type(screen.getByLabelText('NHS email address'), '  jo.bloggs@stoke.nhs.uk ');
    await user.click(screen.getByRole('button', { name: 'Send email' }));

    expect(onSend).toHaveBeenCalledWith('jo.bloggs@stoke.nhs.uk');
    expect((await screen.findByRole('status')).textContent).toMatch(/Sent to jo\.bloggs@stoke\.nhs\.uk/);
    unmount();

    render(<EmailAnalysisModal isOpen onClose={() => {}} onSend={onSend} />);
    expect(screen.getByLabelText('NHS email address').value).toBe('jo.bloggs@stoke.nhs.uk');
  });

  it('shows the server’s message when sending fails', async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockRejectedValue(new Error('Too many analysis emails have been sent recently. Please try again later.'));
    render(<EmailAnalysisModal isOpen onClose={() => {}} onSend={onSend} />);

    await user.type(screen.getByLabelText('NHS email address'), 'jo.bloggs@nhs.net');
    await user.click(screen.getByRole('button', { name: 'Send email' }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/Too many analysis emails/);
    expect(screen.getByRole('button', { name: 'Send email' })).toBeTruthy();
  });
});

describe('CAIP consent modal email option', () => {
  it('proceeds without an email by default', async () => {
    const user = userEvent.setup();
    const onProceed = vi.fn();
    render(<CAIPConsentModal isOpen onClose={() => {}} onProceed={onProceed} practiceName="Example Medical Practice" />);

    expect(screen.queryByLabelText('NHS email address')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'I Understand, Proceed' }));
    expect(onProceed).toHaveBeenCalledWith({ emailTo: null });
  });

  it('generates and emails only once a valid NHS address is given', async () => {
    const user = userEvent.setup();
    const onProceed = vi.fn();
    render(<CAIPConsentModal isOpen onClose={() => {}} onProceed={onProceed} />);

    await user.click(screen.getByRole('checkbox', { name: /Email me the analysis when it’s ready/ }));
    const proceed = screen.getByRole('button', { name: 'I Understand, Generate & Email' });
    const input = screen.getByLabelText('NHS email address');

    await user.type(input, 'someone@gmail.com');
    await user.click(proceed);
    expect(screen.getByRole('alert').textContent).toMatch(/Enter an @nhs\.net or nhs\.uk email address/);
    expect(onProceed).not.toHaveBeenCalled();

    await user.clear(input);
    await user.type(input, 'jo.bloggs@nhs.net');
    await user.click(proceed);
    expect(onProceed).toHaveBeenCalledWith({ emailTo: 'jo.bloggs@nhs.net' });
  });

  it('prefills the address last used on this browser', async () => {
    window.localStorage.setItem('caip-analysis-email', 'jo.bloggs@nhs.net');
    const user = userEvent.setup();
    render(<CAIPConsentModal isOpen onClose={() => {}} onProceed={() => {}} />);
    await user.click(screen.getByRole('checkbox', { name: /Email me the analysis/ }));
    expect(screen.getByLabelText('NHS email address').value).toBe('jo.bloggs@nhs.net');
  });
});
