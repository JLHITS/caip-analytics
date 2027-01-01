import fs from 'node:fs';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import DemandCapacityGuide from '../src/components/guides/DemandCapacityGuide';
import QofCompassGuide from '../src/components/guides/QofCompassGuide';
import ReportMakerGuide from '../src/components/guides/ReportMakerGuide';
import GuideLink from '../src/components/guides/GuideLink';
import { guides } from '../src/components/guides/paths';
import demandCapacity from '../src/components/guides/demandCapacityChapters.json';
import qofCompass from '../src/components/guides/qofCompassChapters.json';
import reportMaker from '../src/components/guides/reportMakerChapters.json';

const films = [
  {
    key: 'reportMaker', Page: ReportMakerGuide, chapters: reportMaker, label: 'SystmOne Report Maker',
    path: '/guides/systmone-report-maker', spoken: /create clinical reports using free text/, pick: 'Check the diagram',
  },
  {
    key: 'demandCapacity', Page: DemandCapacityGuide, chapters: demandCapacity, label: 'National Demand and Capacity',
    path: '/guides/demand-and-capacity', spoken: /Here's an illustrative report/, pick: 'Use CAIP AI Analysis',
  },
  {
    key: 'qofCompass', Page: QofCompassGuide, chapters: qofCompass, label: 'QOF Compass',
    path: '/guides/qof-compass', spoken: /Quick wins are only a few patients away/, pick: 'Focus on these first',
  },
];

const seconds = stamp => stamp.split(':').reduce((total, part) => total * 60 + Number(part), 0);

describe.each(films)('$label video guide', film => {
  const { key, chapters, label, path, spoken, pick } = film;
  it('opens the same guide without replacing the page in use', () => {
    render(<><GuideLink guide={key} variant="home" /><GuideLink guide={key} /></>);
    const links = screen.getAllByRole('link', { name: new RegExp(`${label} video guide`) });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link.getAttribute('href')).toBe(path);
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener');
    }
  });

  it('pairs the self-hosted film with captions, downloads and a transcript', async () => {
    const user = userEvent.setup();
    render(<film.Page />);
    const video = screen.getByLabelText(`${label} video guide`);
    expect(video.controls).toBe(true);
    expect(video.autoplay).toBe(false);
    const captions = video.querySelector('track[kind="captions"][srclang="en-GB"]');
    for (const [name, file] of [[/^Download MP4( · Horizontal)?$/, video], [/Captions/, captions]]) {
      const link = screen.getByRole('link', { name });
      expect(link.hasAttribute('download')).toBe(true);
      expect(link.href).toBe(file.src);
      expect(link.getAttribute('href')).toMatch(/^\/videos\//);
    }
    await user.click(screen.getByText('Video transcript'));
    expect(screen.getByText(spoken)).toBeTruthy();
  });

  it('seeks on chapter selection and keeps the active chapter aligned with playback', async () => {
    const user = userEvent.setup();
    render(<film.Page />);
    const video = screen.getByLabelText(`${label} video guide`);
    video.play = vi.fn().mockResolvedValue(undefined);
    video.scrollIntoView = vi.fn();
    const chosen = screen.getByRole('button', { name: new RegExp(pick) });
    await user.click(chosen);
    expect(video.currentTime).toBe(chapters.find(item => item.title === pick).time);
    expect(video.play).toHaveBeenCalledOnce();
    fireEvent.timeUpdate(video);
    expect(chosen.getAttribute('aria-current')).toBe('time');
    video.currentTime = 1;
    fireEvent.timeUpdate(video);
    expect(screen.getByRole('button', { current: 'time' }).textContent).toContain(chapters[0].title);
  });

  it('ships every file, with captions in order that cover each chapter', () => {
    const base = `public${guides[key].media}`;
    for (const end of ['.mp4', '.jpg', '.en-GB.vtt']) expect(fs.statSync(base + end).size).toBeGreaterThan(1000);
    const cues = [...fs.readFileSync(`${base}.en-GB.vtt`, 'utf8').matchAll(/^(\S+) --> (\S+)$/gm)].map(cue => [seconds(cue[1]), seconds(cue[2])]);
    cues.forEach(([start, end], i) => {
      expect(end).toBeGreaterThan(start);
      if (i) expect(start).toBeGreaterThanOrEqual(cues[i - 1][1]);
    });
    chapters.forEach(({ time }, i) => {
      const next = chapters[i + 1]?.time ?? Infinity;
      expect(next).toBeGreaterThan(time);
      expect(cues.some(([start]) => start >= time && start < next)).toBe(true);
    });
  });
});

it('turns the subtitles on from the start in the QOF Compass film', () => {
  render(<QofCompassGuide />);
  expect(screen.getByLabelText('QOF Compass video guide').querySelector('track').default).toBe(true);
});

it('keeps both downloads available and resumes the same scene when changing format', async () => {
  const user = userEvent.setup();
  render(<ReportMakerGuide />);
  const video = screen.getByLabelText('SystmOne Report Maker video guide');
  const { media, verticalMedia } = guides.reportMaker;
  video.currentTime = 33;
  video.play = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(video, 'paused', { value: false });
  await user.click(screen.getByRole('button', { name: 'Vertical' }));
  video.currentTime = 0;
  fireEvent.loadedMetadata(video);
  expect(video.currentTime).toBe(33);
  expect(video.play).toHaveBeenCalledOnce();
  expect(video.getAttribute('src')).toBe(verticalMedia + '.mp4');
  expect(video.getAttribute('poster')).toBe(verticalMedia + '.jpg');
  expect(video.querySelector('track').getAttribute('src')).toBe(media + '.en-GB.vtt');
  for (const [format, base] of [['Horizontal', media], ['Vertical', verticalMedia]]) {
    const link = screen.getByRole('link', { name: new RegExp(format) });
    expect(link.hasAttribute('download')).toBe(true);
    expect(link.getAttribute('href')).toBe(base + '.mp4');
    for (const ext of ['.jpg', '.mp4']) expect(fs.statSync('public' + base + ext).size).toBeGreaterThan(1000);
  }
});
