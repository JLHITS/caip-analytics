import { useLayoutEffect, useRef } from 'react';
import { practiceTools } from './practiceTools';

export default function ToolHeading({ tool, title, badge, actions, children, className = '' }) {
  const { icon: Icon, title: name, tone } = typeof tool === 'object' ? tool : practiceTools.find(item => item.destination.mainTab === tool);

  const heading = useRef(null);
  const hasActions = Boolean(actions);

  // Upload and example buttons can be a long way down the page. Start the
  // resulting dashboard at its heading without scrolling a hidden tool.
  useLayoutEffect(() => {
    if (hasActions && heading.current.getBoundingClientRect().top < 0) window.scrollTo(0, 0);
  }, [hasActions]);

  return (
    <div ref={heading} className={`tool-masthead tool-heading ${className}`} data-tone={tone}>
      <div className="tool-heading-copy">
        <div className="tool-heading-title">
          <span className="home-icon"><Icon aria-hidden="true" /></span>
          <h1>{title || name}</h1>
          {badge && <span className="tool-badge">{badge}</span>}
        </div>
        <div className="tool-heading-summary">{children}</div>
      </div>
      {actions && <div className="tool-heading-actions">{actions}</div>}
    </div>
  );
}
