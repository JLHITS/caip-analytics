import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import HomePage from '../src/components/home/HomePage';
import HomeTiles from '../src/components/ui/HomeTiles';
import { SiteHeader } from '../src/components/home/SiteChrome';

vi.mock('../src/utils/site', () => ({
  getSite: vi.fn(async () => ({ news: [{ id: 'a', headline: 'October release' }, { id: 'b', headline: 'Analysis updates' }] })),
}));
vi.mock('../src/firebase/config', () => ({ trackEvent: vi.fn() }));
vi.mock('../src/components/modals/CaipScheduleModal', () => ({
  default: ({ isOpen }) => isOpen ? <div role="dialog">Choose a practice</div> : null,
}));

// jsdom doesn't yet expose the native dialog methods.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterAll(() => {
  delete HTMLDialogElement.prototype.showModal;
  delete HTMLDialogElement.prototype.close;
});
afterEach(() => window.history.replaceState(null, '', '/'));

const renderTools = (disclaimerAccepted = true) => {
  const props = {
    onSelectTool: vi.fn(),
    disclaimerAccepted,
    onAcceptDisclaimer: vi.fn(),
    latestExtract: 'October 2026',
  };
  render(<HomeTiles {...props} />);
  return props;
};

const button = name => screen.getByRole('button', { name });

describe('Home tool selection', () => {
  it('puts the national dashboard first and lists all seven practice tools', async () => {
    const user = userEvent.setup();
    const { onSelectTool } = renderTools();
    const directory = screen.getByRole('region', { name: 'More practice tools' });
    expect(within(directory).getAllByRole('button')).toHaveLength(6);
    expect(within(directory).getByRole('link', { name: 'SystmOne Report Maker' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText('October 2026')).toBeTruthy();
    const guide = screen.getByRole('link', { name: /National Demand and Capacity video guide/ });
    expect(button('Open dashboard').parentElement.contains(guide)).toBe(true);
    expect(button('Open dashboard').contains(guide)).toBe(false);
    for (const [name, dataSource, mainTab] of [
      [/Open dashboard/, 'national', 'demand-capacity'],
      [/QOF Compass/, 'qof', 'qof'],
      [/Practice Website Inspector/, 'practice-access', 'inspector'],
      [/Triage Analysis/, 'local', 'triage'],
      [/Follow-up Rates/, 'local', 'followup'],
      [/GSF Report/, 'local', 'gsf'],
      [/Local Demand & Capacity/, 'local', 'demand'],
    ]) {
      await user.click(button(name));
      expect(onSelectTool).toHaveBeenLastCalledWith({ dataSource, mainTab });
    }
    expect(onSelectTool).toHaveBeenCalledTimes(7);
  });

  it('asks for acknowledgement at launch and only opens the selected tool after acceptance', async () => {
    const user = userEvent.setup();
    const { onSelectTool, onAcceptDisclaimer } = renderTools(false);
    expect(screen.queryByRole('dialog')).toBeNull();
    button(/Practice Website Inspector/).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog', { name: 'Before you continue' })).toBeTruthy();
    expect(screen.getByText(/never enter or upload patient-identifiable/i)).toBeTruthy();
    expect(onSelectTool).not.toHaveBeenCalled();
    await user.click(button('I understand'));
    expect(onAcceptDisclaimer).toHaveBeenCalledOnce();
    expect(onSelectTool).toHaveBeenCalledExactlyOnceWith({ dataSource: 'practice-access', mainTab: 'inspector' });
  });

  const inspector = { dataSource: 'practice-access', mainTab: 'inspector' };
  const qof = { dataSource: 'qof', mainTab: 'qof' };
  it.each([
    ['/practice-website-inspector', inspector], ['/access-inspector', inspector], ['/practice-access', inspector],
    ['/qof', qof], ['/qof-compass/A81001/prevalence', qof],
  ])('keeps %s behind the notice and clears cancelled navigation', async (path, tool) => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', path);
    const { onSelectTool, onAcceptDisclaimer } = renderTools(false);
    expect(screen.getByRole('dialog')).toBeTruthy();
    await user.click(button('Close'));
    expect(window.location.pathname).toBe('/');
    expect(onAcceptDisclaimer).not.toHaveBeenCalled();
    expect(onSelectTool).not.toHaveBeenCalled();
    act(() => {
      window.history.pushState(null, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await user.click(button('I understand'));
    expect(onSelectTool).toHaveBeenCalledExactlyOnceWith(tool);
  });

  it('applies the same notice to dashboard launches from the guide and local tools', async () => {
    const user = userEvent.setup();
    const { onSelectTool } = renderTools(false);
    await user.click(button(/Triage Analysis/));
    await user.click(button('Close'));
    await user.click(button('How it works'));
    const guide = screen.getByRole('dialog', { name: 'How Demand & Capacity works' });
    await user.click(within(guide).getByRole('button', { name: 'Open dashboard' }));
    expect(onSelectTool).not.toHaveBeenCalled();
    await user.click(button('I understand'));
    expect(onSelectTool).toHaveBeenCalledExactlyOnceWith({ dataSource: 'national', mainTab: 'demand-capacity' });
  });
});

describe('Home navigation and motion', () => {
  it('starts still for reduced motion and lets the visitor play and pause both animations', async () => {
    const user = userEvent.setup();
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    vi.spyOn(window, 'matchMedia').mockReturnValue({ ...media, matches: true });
    render(<HomePage disclaimerAccepted />);
    await screen.findByText('October release');
    await user.click(button('Play animation'));
    expect(document.querySelector('#caip-home').dataset.paused).toBe('false');
    await user.click(button('Pause animation'));
    expect(document.querySelector('#caip-home').dataset.paused).toBe('true');
  });

  it('launches Surgery Runner 3D from the header without selecting a tool', async () => {
    const user = userEvent.setup();
    const onPlay = vi.fn();
    const onSelectTool = vi.fn();
    render(<HomePage onPlay={onPlay} onSelectTool={onSelectTool} />);
    await screen.findByText('October release');
    await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Play Surgery Runner 3D' }));
    expect(onPlay).toHaveBeenCalledOnce();
    expect(onSelectTool).not.toHaveBeenCalled();
  });

  it('sends a hero chasing a villain across the header now and then, and never for reduced motion', async () => {
    vi.restoreAllMocks();
    vi.useFakeTimers();
    // jsdom has no layout, and the chase stays away once the header has scrolled off.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, bottom: 70 });
    try {
      const chase = () => document.querySelector('.home-chase-hero');
      const { unmount } = render(<SiteHeader chase />);
      expect(chase()).toBeNull();
      act(() => vi.advanceTimersByTime(20000));
      expect(chase()).toBeTruthy();
      expect(document.querySelector('.home-chase').getAttribute('aria-hidden')).toBe('true');
      const done = new Event('animationend', { bubbles: true });
      done.animationName = 'caip-chase';
      act(() => { chase().dispatchEvent(done); });
      expect(chase()).toBeNull();
      act(() => vi.advanceTimersByTime(60000));
      expect(chase()).toBeNull();
      act(() => vi.advanceTimersByTime(110000));
      expect(chase()).toBeTruthy();
      unmount();

      render(<><SiteHeader chase /><div role="dialog" /></>);
      act(() => vi.advanceTimersByTime(300000));
      expect(chase()).toBeNull();

      document.body.replaceChildren();
      const media = window.matchMedia('(prefers-reduced-motion: reduce)');
      vi.spyOn(window, 'matchMedia').mockReturnValue({ ...media, matches: true });
      render(<HomePage disclaimerAccepted />);
      act(() => vi.advanceTimersByTime(300000));
      expect(chase()).toBeNull();
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it('returns from tools to the right home section and keeps the game independent', async () => {
    const user = userEvent.setup();
    const onHome = vi.fn();
    const onPlay = vi.fn();
    render(<SiteHeader onHome={onHome} onPlay={onPlay} />);
    await user.click(button('Open menu'));
    await user.click(button('Play Surgery Runner 3D'));
    expect(button('Open menu').getAttribute('aria-expanded')).toBe('false');
    expect(onPlay).toHaveBeenCalledOnce();
    expect(onHome).not.toHaveBeenCalled();
    for (const [name, section] of [['CAIP Analytics home', ''], ['Practice tools', 'practice-tools'], ['News', 'caip-news']]) {
      const link = screen.getByRole('link', { name });
      expect(link.getAttribute('href')).toBe(section ? '/#' + section : '/');
      await user.click(link);
      expect(onHome).toHaveBeenLastCalledWith(section);
    }
  });

  it('provides navigation, news controls and a monthly email signup', async () => {
    const user = userEvent.setup();
    const onLearnMore = vi.fn();
    render(<HomePage disclaimerAccepted onLearnMore={onLearnMore} />);
    await screen.findByText('October release');
    await user.click(button('Open menu'));
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(button('Open menu'));
    await user.click(button('About CAIP'));
    expect(onLearnMore).toHaveBeenCalledOnce();
    await user.click(button('Previous update'));
    expect(screen.getByText('Analysis updates')).toBeTruthy();
    await user.click(button('Next update'));
    expect(screen.getByText('October release')).toBeTruthy();
    await user.click(button('Monthly analysis'));
    expect(screen.getByRole('dialog').textContent).toBe('Choose a practice');
  });

  it('opens at the news, and at the item a link in an email is about', async () => {
    const scrolled = [];
    Element.prototype.scrollIntoView = function () { scrolled.push(this.id); };
    try {
      for (const [address, headline, goesTo] of [
        ['/?news=b#caip-news', 'Analysis updates', ['caip-news']],
        ['/?news=deleted#caip-news', 'October release', ['caip-news']],
        ['/', 'October release', []],
      ]) {
        window.history.replaceState(null, '', address);
        const { unmount } = render(<HomePage disclaimerAccepted />);
        expect(await screen.findByText(headline)).toBeTruthy();
        expect(scrolled.splice(0)).toEqual(goesTo);
        expect(document.activeElement.id).toBe(goesTo[0] || '');
        unmount();
      }
    } finally {
      delete Element.prototype.scrollIntoView;
    }
  });
});
