import { ChartColumnIncreasing, ClipboardList, Compass, FileSearch, Globe, Route, UserRoundCheck } from 'lucide-react';

export const inspector = { dataSource: 'practice-access', mainTab: 'inspector' };
export const qofCompass = { dataSource: 'qof', mainTab: 'qof' };

// A separate page with its own administrator sign-in, unlike the in-app tools.
export const reportMaker = {
  title: 'SystmOne Report Maker',
  description: 'Build a SystmOne report (.rpt) with AI, QOF registers, individual clinical codes and OpenCodelists. Review suggested terms before building.',
  icon: FileSearch, tone: 'teal', href: '/systmone-report-maker',
};

export const practiceTools = [
  {
    title: 'QOF Compass',
    description: 'See what QOF is worth, who to see next and who may be missing from your registers.',
    icon: Compass, tone: 'pink', destination: qofCompass,
  },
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
