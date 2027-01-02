// Every page of the admin portal, in the order the menu lists them. To add one,
// write its component and add a line here.

import { lazy } from 'react';
import {
  Activity, BookOpenCheck, Building2, CalendarClock, Database, FileCode2, Gamepad2, History, LayoutDashboard,
  Mail, MailCheck, Megaphone, MonitorPlay, PenLine, Sparkles, Star, Users,
} from 'lucide-react';

export const GROUPS = [
  {
    label: 'Overview',
    sections: [
      { path: '', label: 'Dashboard', icon: LayoutDashboard, page: lazy(() => import('../AdminDashboard')) },
      { path: 'practices', label: 'Practice usage', icon: Building2, page: lazy(() => import('../sections/PracticeUsage')) },
      { path: 'game', label: 'Surgery Runner', icon: Gamepad2, page: lazy(() => import('../GameAnalytics')) },
    ],
  },
  {
    label: 'Data',
    sections: [
      { path: 'data', label: 'National data', icon: Database, page: lazy(() => import('../sections/NationalData')) },
      { path: 'database', label: 'Database health', icon: Activity, page: lazy(() => import('../sections/DatabaseHealth')) },
    ],
  },
  {
    label: 'CAIP Analysis',
    sections: [
      { path: 'analyses', label: 'Analyses', icon: Sparkles, page: lazy(() => import('../sections/Analyses')) },
      { path: 'monthly-runs', label: 'Monthly runs', icon: CalendarClock, page: lazy(() => import('../CaipMonthlyRuns')) },
    ],
  },
  {
    label: 'News and email',
    sections: [
      { path: 'news', label: 'News', icon: Megaphone, page: lazy(() => import('../sections/News')) },
      { path: 'write-email', label: 'Write an email', icon: PenLine, page: lazy(() => import('../sections/WriteEmail')) },
      { path: 'subscribers', label: 'Subscribers', icon: Mail, page: lazy(() => import('../sections/Subscribers')) },
      { path: 'test-emails', label: 'Test emails', icon: MailCheck, page: lazy(() => import('../sections/TestEmails')) },
      { path: 'testimonials', label: 'Testimonials', icon: Star, page: lazy(() => import('../sections/Testimonials')) },
    ],
  },
  {
    label: 'Tools',
    sections: [
      { path: 'systmone', label: 'SystmOne tools', icon: FileCode2, page: lazy(() => import('../sections/SystmOneTools')) },
      { path: 'clinical-knowledge', label: 'Clinical knowledge', icon: BookOpenCheck, page: lazy(() => import('../sections/ClinicalKnowledge')) },
      { path: 'surgeryscreen', label: 'SurgeryScreen', icon: MonitorPlay, page: lazy(() => import('../sections/SurgeryScreen')) },
    ],
  },
  {
    label: 'Administration',
    sections: [
      { path: 'people', label: 'People', icon: Users, page: lazy(() => import('../sections/People')) },
      { path: 'activity', label: 'Activity log', icon: History, page: lazy(() => import('../sections/ActivityLog')) },
    ],
  },
];

export const SECTIONS = GROUPS.flatMap((group) => group.sections);
