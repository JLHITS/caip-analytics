import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SurgeryRunnerDialog from '../src/components/ui/SurgeryRunnerDialog';

vi.mock('../src/utils/gameLeaderboard', () => ({
  NAME_MAX_LEN: 10,
  cleanName: (v) => v,
  listTopScores: async () => [],
  submitScore: vi.fn(),
  isHighScore: () => false,
  recordPlay: vi.fn(),
}));

beforeEach(() => {
  // The classic game sizes its canvas with this; jsdom does not have it.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
// Unmounting closes the dialog, so it has to happen before the stubs go.
afterEach(() => {
  cleanup();
  delete HTMLDialogElement.prototype.showModal;
  delete HTMLDialogElement.prototype.close;
  vi.unstubAllGlobals();
});

// jsdom has no WebGL, which is exactly the case the fallback exists for.
describe('Surgery Runner dialog', () => {
  it('opens Surgery Runner 3D by default and offers the classic game when 3D cannot run', async () => {
    const user = userEvent.setup();
    render(<SurgeryRunnerDialog onClose={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'Surgery Runner 3D' }).open).toBe(true);
    await screen.findByText('This browser cannot draw the 3D game', {}, { timeout: 8000 });
    await user.click(screen.getByRole('button', { name: 'Play the classic game' }));
    expect(screen.getByRole('dialog', { name: 'Surgery Runner Classic' }).open).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Back to Surgery Runner 3D' }));
    expect(screen.getByRole('dialog', { name: 'Surgery Runner 3D' }).open).toBe(true);
  });

  it('closes from the button, and from Escape on the first screen', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<SurgeryRunnerDialog onClose={onClose} />);
    await user.click(await screen.findByRole('button', { name: 'Close Surgery Runner 3D' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await screen.findByText('This browser cannot draw the 3D game', {}, { timeout: 8000 });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
  });
});
