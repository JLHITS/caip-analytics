// What the dashboard's views are made from.

import { formatNumber } from '../portal/format';

export function StatCard({ icon: Icon, label, value, sub, tone = 'slate' }) {
  return (
    <div className={`admin-stat admin-stat--${tone}`}>
      <div className="admin-stat-label">
        {Icon && <Icon size={15} aria-hidden="true" />}
        <span>{label}</span>
      </div>
      <p className="admin-stat-value">{formatNumber(value)}</p>
      {sub && <p className="admin-stat-detail">{sub}</p>}
    </div>
  );
}

export function TableFrame({ label, children }) {
  return (
    <div className="admin-table-scroll" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}
