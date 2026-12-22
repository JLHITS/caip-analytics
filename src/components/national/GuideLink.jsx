import { guidePath } from './guide/paths';
import { CirclePlay } from 'lucide-react';

export default function GuideLink({ compact = false }) {
  return (
    <a className={compact ? 'home-video' : 'dc-video'}
      href={guidePath} target="_blank" rel="noopener"
      aria-label="Watch the National Demand and Capacity video guide (opens in a new tab)">
      <CirclePlay size={compact ? 23 : 17} aria-hidden="true" />
      <span>Video guide</span>
    </a>
  );
}
