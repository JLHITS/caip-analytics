import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import ReportChat from '../src/components/report-maker/ReportChat';
import ClinicalKnowledge from '../src/components/admin/sections/ClinicalKnowledge';
import { adminFetch, callPrivateApi } from '../src/utils/account';

vi.mock('../src/utils/account', async (original) => ({
  ...(await original()),
  adminFetch: vi.fn(),
  callPrivateApi: vi.fn(),
}));

const body = {
  title: 'Shingles vaccination',
  aliases: ['shingles'],
  from: '2025-09-01',
  until: '2027-12-31',
  summary: 'First dose review.',
  invitation: '@Invitation',
  sources: ['https://www.nhs.uk/vaccinations/shingles-vaccine/'],
  routes: [],
  sets: [],
  tests: [],
};
const review = {
  body,
  topic: 'shingles',
  revision: 1,
  day: '2027-01-02',
  active: false,
  initial: { mode: 'exactly', n: 1, when: 'today', days: 7 },
  problems: ['Map and verify @Invitation in SystmOne.'],
};
const row = { ...review, state: 'draft', issues: review.problems, cases: [] };
const btn = (name) => screen.getByRole('button', { name });
beforeEach(() => {
  vi.resetAllMocks();
});

it('shows the dated invitation interpretation, mappings and source links without releasing an unapproved draft', async () => {
  const user = userEvent.setup();
  adminFetch.mockResolvedValueOnce(Response.json({ clinical: review }));
  render(<ReportChat />);
  await user.click(btn(/Eligibility review/));
  await user.click(btn('Send request'));
  await screen.findByText('Shingles vaccination');
  expect(screen.getByText(/27 Dec 2026 to 2 Jan 2027/)).toBeTruthy();
  expect(screen.getByLabelText(/Recorded invitations/).value).toBe('exactly');
  expect(screen.getByLabelText('Number').value).toBe('1');
  expect(screen.getByRole('link', { name: 'Review definition' }).getAttribute('href')).toBe(
    '/admin/clinical-knowledge?topic=shingles',
  );
  expect(screen.queryByRole('button', { name: /Build review/ })).toBeNull();
  await user.click(btn('Edit request'));
  expect(screen.getByRole('textbox').value).toMatch(/shingles/);
});

it('requires explicit confirmation after changing the assessment date and sends no client rules', async () => {
  const user = userEvent.setup();
  adminFetch
    .mockResolvedValueOnce(
      Response.json({ clinical: { ...review, ticket: 'signed', problems: [], active: true } }),
    )
    .mockResolvedValueOnce(Response.json({ error: 'Approval changed.' }, { status: 409 }));
  render(<ReportChat />);
  await user.click(btn(/Eligibility review/));
  await user.click(btn('Send request'));
  await screen.findByText('Shingles vaccination');
  const build = btn('Build review report');
  expect(build.disabled).toBe(true);
  const confirm = screen.getByLabelText(/These are all/);
  await user.click(confirm);
  expect(build.disabled).toBe(false);
  await user.selectOptions(screen.getByLabelText(/Eligible when/), 'invitation');
  expect(build.disabled).toBe(true);
  await user.click(confirm);
  await user.click(build);
  await screen.findByText('Approval changed.');
  expect(JSON.parse(adminFetch.mock.calls[1][1].body).clinical).toEqual({
    ...review.initial,
    when: 'invitation',
    confirmed: true,
    ticket: 'signed',
  });
  expect(screen.queryByText(/Download/)).toBeNull();
});

it('locks research behind topic confirmation, displays approval blockers and runs draft checks without saving', async () => {
  const user = userEvent.setup();
  callPrivateApi.mockResolvedValue({ definitions: [row], clusters: [], totals: [], today: review.day });
  render(<ClinicalKnowledge />);
  await screen.findByText('Shingles vaccination · v1');
  expect(btn('Approve version').disabled).toBe(true);
  expect(btn('Research guidance').disabled).toBe(true);
  await user.click(screen.getByLabelText(/I confirm “Shingles/));
  expect(btn('Research guidance').disabled).toBe(false);
  await user.click(btn('Edit definition'));
  const editor = screen.getByRole('heading', { name: 'Draft version 2' }).closest('section');
  await user.click(within(editor).getByText('Add code set'));
  expect(screen.getByLabelText('Set name').value).toBe('@Invitation');
  callPrivateApi.mockResolvedValueOnce({ cases: [], issues: ['Missing codes'] });
  await user.click(btn('Run checks'));
  await screen.findByText('Missing codes');
  expect(callPrivateApi.mock.calls[1][1].action).toBe('validate');
  expect(callPrivateApi).toHaveBeenCalledTimes(2);
});
