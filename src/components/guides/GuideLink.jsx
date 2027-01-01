import { CirclePlay } from 'lucide-react';
import { guides } from './paths';

const CLASSES = { header: 'dc-video', home: 'home-video', tool: 'home-tool-video' };

/** Opens in a new tab, so the figures someone is looking at stay where they are. */
export default function GuideLink({ guide, variant = 'header' }) {
  const { name, path } = guides[guide];
  return (
    <a className={CLASSES[variant]} href={path} target="_blank" rel="noopener"
      aria-label={`Watch the ${name} video guide (opens in a new tab)`}>
      <CirclePlay size={variant === 'home' ? 23 : 17} aria-hidden="true" />
      <span>Video guide</span>
    </a>
  );
}
