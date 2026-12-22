import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import DemandCapacityGuide from '../src/components/national/guide/DemandCapacityGuide';
import GuideLink from '../src/components/national/GuideLink';
import chapters from '../src/components/national/guide/chapters.json';

describe('National Demand and Capacity video guide', () => {
  it('opens the same guide without replacing the active dashboard', () => {
    render(<><GuideLink compact /><GuideLink /></>);
    const links = screen.getAllByRole('link', { name: /National Demand and Capacity video guide/ });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link.getAttribute('href')).toBe('/guides/demand-and-capacity');
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener');
    }
  });

  it('pairs the self-hosted film with captions, downloads and a transcript', async () => {
    const user = userEvent.setup();
    render(<DemandCapacityGuide />);
    const video = screen.getByLabelText('National Demand and Capacity video guide');
    expect(video.controls).toBe(true);
    expect(video.autoplay).toBe(false);
    const captions = video.querySelector('track[kind="captions"][srclang="en-GB"]');
    for (const [name, file] of [[/Download MP4/, video], [/Captions/, captions]]) {
      const link = screen.getByRole('link', { name });
      expect(link.hasAttribute('download')).toBe(true);
      expect(link.href).toBe(file.src);
      expect(link.getAttribute('href')).toMatch(/^\/videos\//);
    }
    await user.click(screen.getByText('Video transcript'));
    expect(screen.getByText(/Here's an illustrative report/)).toBeTruthy();
  });

  it('seeks on chapter selection and keeps the active chapter aligned with playback', async () => {
    const user = userEvent.setup();
    render(<DemandCapacityGuide />);
    const video = screen.getByLabelText('National Demand and Capacity video guide');
    video.play = vi.fn().mockResolvedValue(undefined);
    video.scrollIntoView = vi.fn();
    const ai = screen.getByRole('button', { name: /Use CAIP AI Analysis/ });
    await user.click(ai);
    expect(video.currentTime).toBe(chapters.find(item => item.title === 'Use CAIP AI Analysis').time);
    expect(video.play).toHaveBeenCalledOnce();
    fireEvent.timeUpdate(video);
    expect(ai.getAttribute('aria-current')).toBe('time');
    video.currentTime = 1;
    fireEvent.timeUpdate(video);
    expect(screen.getByRole('button', { current: 'time' }).textContent).toContain('The practice question');
  });
});
