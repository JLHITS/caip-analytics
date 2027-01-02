import { useState } from 'react';
import { formatNumber } from './format';
import { Button } from './ui';

const FIRST = 200;

/**
 * For a table that may run to thousands of rows, which are slow to draw: the first
 * 200, until the rest are asked for. `children(rows)` draws the table. Pass `rows`
 * that do not change on every render.
 */
export default function FirstRows({ rows, children }) {
  const [expanded, setExpanded] = useState(null);
  const all = rows.length <= FIRST || expanded === rows;
  return (
    <>
      {children(all ? rows : rows.slice(0, FIRST))}
      {!all && (
        <div className="ap-actions ap-first-rows">
          <span>The first {FIRST} are shown.</span>
          <Button kind="quiet" onClick={() => setExpanded(rows)}>Show all {formatNumber(rows.length)}</Button>
        </div>
      )}
    </>
  );
}
