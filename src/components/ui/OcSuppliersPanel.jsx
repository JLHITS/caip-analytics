import React, { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, Sparkles } from 'lucide-react';
import Card from './Card';
import { ocSystemCompanyLabel, practiceOcSystems, summariseOcSuppliers } from '../../constants/ocSuppliers';
import { getAffectedSuppliers, getNewSuppliers } from '../../constants/nhsDataNotes';

const DATASET = 'online-consultations';

const formatShare = (pct) => `${pct < 0.1 && pct > 0 ? '<0.1' : pct.toFixed(1)}%`;

/** A system's logo, or its initials when there is none. Decorative: the product name is always written out. */
export function OcSupplierLogo({ supplier, size = 'md' }) {
  const box = size === 'sm' ? 'h-5 max-w-[4.5rem]' : 'h-8 max-w-[8rem]';
  if (supplier.logo) {
    return (
      <span className={`inline-flex items-center ${supplier.logoBackground ? `rounded-md px-1.5 ${size === 'sm' ? 'py-0.5' : 'py-1'}` : ''}`} style={supplier.logoBackground ? { background: supplier.logoBackground } : undefined}>
        <img src={supplier.logo} alt="" loading="lazy" className={`${box} w-auto object-contain object-left`} />
      </span>
    );
  }
  const initials = supplier.product.split(/\s+/).map(word => word[0]).join('').slice(0, 2).toUpperCase();
  const tile = size === 'sm' ? 'h-5 w-5 text-[9px] rounded' : 'h-8 w-8 text-xs rounded-lg';
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center bg-slate-100 font-bold text-slate-600 ${tile}`}>
      {initials}
    </span>
  );
}

function SupplierCard({ supplier, month, isPractice }) {
  const isNew = getNewSuppliers({ month, dataset: DATASET, suppliers: supplier.publishedNames }).length > 0;
  const incomplete = getAffectedSuppliers({ month, dataset: DATASET, suppliers: supplier.publishedNames }).length > 0;
  return (
    <li
      className={`flex flex-col rounded-xl border p-4 transition-colors ${isPractice
        ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/25 shadow-sm'
        : 'border-slate-200 bg-white'}`}
      aria-current={isPractice ? 'true' : undefined}
      data-testid={`oc-supplier-${supplier.id}`}
    >
      <div className="flex min-h-[2rem] items-start justify-between gap-2">
        <OcSupplierLogo supplier={supplier} />
        {isPractice && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 text-[11px] font-semibold text-white">
            <CheckCircle2 size={12} aria-hidden="true" />
            Your practice
          </span>
        )}
      </div>
      <p className="mt-3 font-semibold leading-snug text-slate-800">{supplier.product}</p>
      {ocSystemCompanyLabel(supplier) && (
        <p className="text-xs text-slate-500" title={`Published by NHS England as ${supplier.publishedNames.join(', ')}`}>
          by {supplier.company}
        </p>
      )}
      {/* Badges sit above the figures so every card's figures line up along the bottom. */}
      {(isNew || incomplete) && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {isNew && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200">
              <Sparkles size={11} aria-hidden="true" />
              New this month
            </span>
          )}
          {incomplete && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">
              <AlertTriangle size={11} aria-hidden="true" />
              Incomplete data
            </span>
          )}
        </div>
      )}
      <div className="mt-auto pt-3">
        <div className="flex items-baseline justify-between gap-2">
          <p>
            <span className="text-2xl font-bold tabular-nums text-slate-800">{supplier.practiceCount.toLocaleString()}</span>{' '}
            <span className="text-xs text-slate-500">{supplier.practiceCount === 1 ? 'practice' : 'practices'}</span>
          </p>
          <span className="text-sm font-semibold tabular-nums text-indigo-700">{formatShare(supplier.sharePct)}</span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
          <div className="h-full rounded-full bg-indigo-400" style={{ width: `${Math.max(supplier.sharePct, 0.75)}%` }} />
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          {supplier.pcnCount.toLocaleString()} PCNs · {supplier.icbCount} ICBs
        </p>
      </div>
    </li>
  );
}

/**
 * Every online consultation system that reported to NHS England for the month,
 * by product name, with the selected practice's own system(s) highlighted.
 */
export default function OcSuppliersPanel({ practices, month, practice }) {
  const { suppliers, practicesWithSystem, practicesWithoutData } = useMemo(
    () => summariseOcSuppliers(practices),
    [practices],
  );
  const practiceSystems = useMemo(() => (practice ? practiceOcSystems(practice) : []), [practice]);
  const practiceSystemIds = new Set(practiceSystems.map(system => system.id));

  return (
    <Card data-testid="oc-suppliers">
      <div className="mb-4">
        <h3 className="text-lg font-bold text-slate-800">Online consultation systems</h3>
        <p className="text-sm text-slate-500">
          {suppliers.length} {suppliers.length === 1 ? 'system' : 'systems'} reported {month} submissions to NHS England
          for {practicesWithSystem.toLocaleString()} practices.
        </p>
      </div>

      {practice && (
        practiceSystems.length > 0 ? (
          <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-950">
            <span>{practice.gpName} uses</span>
            {practiceSystems.map(system => (
              <span key={system.id} className="inline-flex items-center gap-2 font-semibold">
                <OcSupplierLogo supplier={system} size="sm" />
                {system.product}
              </span>
            ))}
          </div>
        ) : (
          <p className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
            NHS England has no online consultation system recorded for {practice.gpName} in {month}.
          </p>
        )
      )}

      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {suppliers.map(supplier => (
          <SupplierCard
            key={supplier.id}
            supplier={supplier}
            month={month}
            isPractice={practiceSystemIds.has(supplier.id)}
          />
        ))}
      </ul>

      <p className="mt-4 text-xs leading-relaxed text-slate-500">
        Shares are of practices with a named system. Practices can use more than one system, so shares can add up to more than 100%.
        {practicesWithoutData > 0 && ` ${practicesWithoutData.toLocaleString()} practices had no supplier data for ${month}.`}
        {' '}NHS England publishes the supplier company; product names and logos belong to their owners.
      </p>
    </Card>
  );
}
