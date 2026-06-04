import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

import Card from '../ui/Card';

const COLUMNS = [
  { key: 'practice', label: 'Practice' },
  { key: 'gpWte', label: 'GP WTE', align: 'right' },
  { key: 'clinicalWte', label: 'Clinical WTE', align: 'right' },
  { key: 'adminWte', label: 'Admin WTE', align: 'right' },
  { key: 'totalWte', label: 'Total WTE', align: 'right' },
  { key: 'patientsPerGpWte', label: 'Patients/GP', align: 'right' },
  { key: 'patientsPerClinicalWte', label: 'Patients/Clinical', align: 'right' },
];

const getRowValue = (row, key) => {
  if (key === 'practice') return row.practice?.gpName || '';
  return row.workforce?.[key];
};

const sortRows = (rows, sort) => {
  const direction = sort.direction === 'asc' ? 1 : -1;

  return [...rows].sort((a, b) => {
    const aValue = getRowValue(a, sort.key);
    const bValue = getRowValue(b, sort.key);
    const aMissing = aValue === null || aValue === undefined || Number.isNaN(aValue);
    const bMissing = bValue === null || bValue === undefined || Number.isNaN(bValue);

    if (aMissing && bMissing) return 0;
    if (aMissing) return 1;
    if (bMissing) return -1;
    if (sort.key === 'practice') return aValue.localeCompare(bValue) * direction;
    return (aValue - bValue) * direction;
  });
};

const WorkforceComparisonTable = ({
  rows = [],
  title = 'Workforce Comparison',
  description,
  className = '',
  sort: controlledSort,
  onSortChange,
}) => {
  const [internalSort, setInternalSort] = useState({ key: 'practice', direction: 'asc' });
  const sort = controlledSort || internalSort;
  const sortedRows = useMemo(() => sortRows(rows, sort), [rows, sort]);

  const handleSort = (key) => {
    const nextSort = {
      key,
      direction: sort.key === key && sort.direction === 'asc' ? 'desc' : 'asc',
    };

    if (onSortChange) {
      onSortChange(nextSort);
    } else {
      setInternalSort(nextSort);
    }
  };

  return (
    <Card className={className}>
      <h4 className="font-bold text-slate-700">{title}</h4>
      {description && <p className="text-xs text-slate-500 mt-1 mb-4">{description}</p>}
      {!description && <div className="mb-4" />}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-slate-50">
            <tr>
              {COLUMNS.map((column) => (
                <th
                  key={column.key}
                  className={`px-3 py-2 ${column.align === 'right' ? 'text-right' : 'text-left'}`}
                >
                  <button
                    type="button"
                    onClick={() => handleSort(column.key)}
                    className={`inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900 ${
                      column.align === 'right' ? 'justify-end' : 'text-left'
                    }`}
                  >
                    {column.label}
                    {sort.key === column.key && (
                      sort.direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                    )}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedRows.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length} className="px-3 py-8 text-center text-slate-400">
                  No workforce comparison data available
                </td>
              </tr>
            ) : (
              sortedRows.map((row) => {
                const workforce = row.workforce;
                return (
                  <tr key={row.practice?.odsCode || row.practice?.gpName} className="border-b">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        {row.color && (
                          <div
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: row.color }}
                          />
                        )}
                        <span className="font-medium">{row.practice?.gpName || 'Unknown'}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {workforce?.hasData ? workforce.gpWte?.toFixed(2) : 'N/A'}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {workforce?.hasData ? workforce.clinicalWte?.toFixed(2) : 'N/A'}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {workforce?.hasData ? workforce.adminWte?.toFixed(2) : 'N/A'}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {workforce?.hasData ? workforce.totalWte?.toFixed(2) : 'N/A'}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {workforce?.hasData && workforce.patientsPerGpWte
                        ? Math.round(workforce.patientsPerGpWte).toLocaleString()
                        : 'N/A'}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {workforce?.hasData && workforce.patientsPerClinicalWte
                        ? Math.round(workforce.patientsPerClinicalWte).toLocaleString()
                        : 'N/A'}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-slate-500 mt-3">
        WTE = Whole Time Equivalent. Patients/GP and Patients/Clinical show workload ratios (lower = more capacity per patient).
      </p>
    </Card>
  );
};

export default WorkforceComparisonTable;
