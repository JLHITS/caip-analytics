import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-chartjs-2', () => {
  const Chart = ({ data }) => <div data-testid="chart" data-chart={JSON.stringify(data.labels)} />;
  return { Bar: Chart, Line: Chart, Doughnut: Chart };
});

import { analyzeTriageData } from '../src/utils/rapidHealthParser';
import AutomationTab from '../src/components/triage/AutomationTab';
import AppointmentsTab from '../src/components/triage/AppointmentsTab';
import AccessTab from '../src/components/triage/AccessTab';

const day = (iso) => new Date(`${iso}T00:00:00Z`);

const row = (overrides) => ({
  tenant: 'Example',
  requestDate: day('2026-07-06'),
  requestDay: 'Monday',
  requestHour: 8,
  requestType: 'Medical',
  adminType: null,
  pathway: 'Triage.MSK',
  urgency: 'RED',
  automated: false,
  reasonInInbox: 'MAPPED_TO_INBOX',
  guideline: 'MSK',
  slotType: null,
  slot: null,
  appointmentDate: null,
  appointmentStatus: null,
  aeOverride: false,
  patientAge: 40,
  isAdult: true,
  minsToInvited: null,
  minsToBooking: null,
  daysToScheduled: null,
  minsToProcessed: 10,
  channel: 'PUBLIC',
  deviceType: 'Phone',
  patientPreference: null,
  ...overrides,
});

const redSlot = { label: 'RH GP F2F RED', colour: 'RED', modality: 'Face to face', role: 'GP' };

const rows = [
  row({ automated: true, reasonInInbox: null, slot: redSlot, slotType: 'RH GP F2F RED', appointmentDate: day('2026-07-06'), appointmentStatus: 'BOOKED' }),
  ...Array.from({ length: 6 }, () => row({ reasonInInbox: 'NO_APPOINTMENTS' })),
  row({ reasonInInbox: 'NO_VALID_EMAIL_ON_RECORD', patientAge: 80 }),
  ...Array.from({ length: 5 }, () => row({ urgency: 'GREEN', slot: redSlot, slotType: 'RH GP F2F RED', appointmentDate: day('2026-07-07'), appointmentStatus: 'BOOKED', minsToInvited: 20 })),
  row({ requestType: 'Patient Direct Booking', pathway: null, urgency: null, reasonInInbox: null, channel: 'PRACTICE_F2F', deviceType: 'Desktop' }),
];

const capabilities = { inboxReason: true, channel: true, deviceType: true, aeOverride: true, adminType: true, appointments: true, timings: true };
const data = analyzeTriageData(rows, { capabilities, format: 'rapidhealth-2026' });

describe('Rapid Health triage tabs', () => {
  it('explains why medical requests missed auto-booking', () => {
    render(<AutomationTab data={data} />);
    expect(screen.getByText('How medical requests left triage')).toBeTruthy();
    expect(screen.getByText('Blocked: no slots free')).toBeTruthy();
    expect(screen.getByText('When auto-booking runs out of slots')).toBeTruthy();
    // GREEN requests routed to the inbox but always booked are a quick win
    expect(screen.getByText('Quick wins: pathways to consider for auto-booking')).toBeTruthy();
    expect(screen.getAllByText('MSK').length).toBeGreaterThan(0);
  });

  it('shows lead time against target and slot colour mismatches', () => {
    render(<AppointmentsTab data={data} />);
    expect(screen.getByText('Seen within the urgency target')).toBeTruthy();
    expect(screen.getByText('Booked after clinician review')).toBeTruthy();
    expect(screen.getByText(/More urgent slot/)).toBeTruthy();
  });

  it('shows submission channel and contact details', () => {
    render(<AccessTab data={data} />);
    expect(screen.getByText('Patient self-service')).toBeTruthy();
    expect(screen.getByText('Missed auto-booking: no valid email')).toBeTruthy();
  });

  it('degrades gracefully for extracts without the 2026 columns', () => {
    const legacy = analyzeTriageData(rows.map(r => ({ ...r, reasonInInbox: null, channel: null, deviceType: null })), {
      capabilities: { appointments: true, timings: true, aeOverride: true },
      format: 'rapidhealth-legacy',
    });
    render(<AccessTab data={legacy} />);
    expect(screen.getByText('The submission channel is not included in this extract.')).toBeTruthy();
    render(<AutomationTab data={legacy} />);
    expect(screen.queryByText('Blocked: no slots free')).toBeNull();
  });

  it('renders dashboards shared before the automation breakdown existed', () => {
    const oldShare = { automationByUrgency: { GREEN: { total: 4, automated: 1, percentage: 25 } } };
    render(<AutomationTab data={oldShare} />);
    expect(screen.getByText('GREEN auto-booked')).toBeTruthy();
    render(<AppointmentsTab data={oldShare} />);
    expect(screen.getByText(/has no appointment analysis/)).toBeTruthy();
  });
});
