import { ChartColumnIncreasing, ClipboardList, Globe, Route, UserRoundCheck } from 'lucide-react';

export const inspector = { dataSource: 'practice-access', mainTab: 'inspector' };

export const practiceTools = [
  {
    title: 'Practice Website Inspector',
    description: 'Check your site against NHS England’s 50 usability standards.',
    icon: Globe, tone: 'blue', destination: inspector,
  },
  {
    title: 'Triage Analysis',
    description: 'See how patient requests turn into appointment slots.',
    icon: Route, tone: 'purple', destination: { dataSource: 'local', mainTab: 'triage' },
  },
  {
    title: 'Follow-up Rates',
    description: 'Compare follow-up patterns across clinicians.',
    icon: UserRoundCheck, tone: 'teal', destination: { dataSource: 'local', mainTab: 'followup' },
  },
  {
    title: 'GSF Report',
    description: 'Review stages and indicator completion on your GSF register.',
    icon: ClipboardList, tone: 'orange', destination: { dataSource: 'local', mainTab: 'gsf' },
  },
  {
    title: 'Local Demand & Capacity',
    description: 'Upload your own appointment and call data for analysis.',
    icon: ChartColumnIncreasing, tone: 'indigo', destination: { dataSource: 'local', mainTab: 'demand' },
  },
];
