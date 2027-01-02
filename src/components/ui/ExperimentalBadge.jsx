import { FlaskConical } from 'lucide-react';

export default function ExperimentalBadge({ id }) {
  return (
    <span id={id} className="experimental-badge">
      <FlaskConical size={14} aria-hidden="true" />
      Experimental
    </span>
  );
}
