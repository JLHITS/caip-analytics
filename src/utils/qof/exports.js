/** Tables for download. The spreadsheet and the CSV files share the same rows. */
import { AREAS, INDICATOR_BY_CODE, QOF_YEAR, payerName } from './rules.js';
import { BASIS } from './model.js';
import { FOCUS_GROUPS } from './focus.js';
import { pointValueBreakdown } from './income.js';

const round = (value, places = 0) => (Number.isFinite(value) ? Number(value.toFixed(places)) : '');

export function achievementTable(model, focus = null) {
  return [
    ['Code', 'Indicator', 'Area', 'Result %', 'Patients achieved', 'Patients eligible', 'Where the result came from',
      'Points earned', 'Points available', 'Starts paying above %', 'Full points at %', 'Patients to full points',
      'Worth now £', 'Still available £', 'England %', ...(focus ? ['Focus'] : [])],
    ...model.indicators.map((row) => [
      row.code, row.title, AREAS[row.area].name, round(row.percentage, 1), round(row.numerator), round(row.denominator),
      BASIS[row.basis].label, round(row.earned, 2), row.points, round(row.startsAt, 1), round(row.fullAt, 1), round(row.toFull),
      round(row.value), round(row.gapValue), round(row.england, 1),
      ...(focus ? [focus.byCode.has(row.code) ? FOCUS_GROUPS[focus.byCode.get(row.code).focus].name : ''] : []),
    ]),
  ];
}

export function prevalenceTable(model, prevalence) {
  return [
    ['Register', 'Patients', 'Measured against', 'Rate %', 'Compared with %', 'Similar practices %', 'England %',
      'Patients expected', 'May be missing', '£ a year for each patient', '£ a year in total', 'Where the count came from'],
    ...prevalence.rows.map((row) => [
      row.name, round(row.count), `${row.base} (${row.baseLabel})`, round(row.rate, 2), round(row.target, 2), round(row.similarRate, 2),
      round(row.englandRate, 2), row.expected, row.missing, round(row.perPatient, 2), round(row.value), BASIS[row.basis].label,
    ]),
  ];
}

export function pointValueTable(model) {
  return [
    ['Paid on', 'Indicators', 'Your patients', 'Your rate %', 'England rate %', '£ per point', 'Points available', 'Worth now £', 'Most it could be £'],
    ...pointValueBreakdown(model).map((item) => [
      payerName(item.key), item.codes.join(' '), round(item.count), round(item.practiceRate, 2), round(item.englandRate, 2),
      round(item.pointValue, 2), item.points, round(item.value), round(item.maximumValue),
    ]),
  ];
}

export function teamTable(team, roleName) {
  return [
    ['Area', 'Patients', 'Staff and minutes', 'Hours', 'Staff cost £', 'QOF income £', 'Left over £'],
    ...team.rows.map((row) => [
      row.name, row.patients, row.visits.map((visit) => `${roleName(visit.role)} ${visit.minutes} min`).join(' + '),
      round(row.hours, 1), round(row.cost), round(row.income), round(row.net),
    ]),
    ['Total', team.patients, '', round(team.hours, 1), round(team.cost), round(team.income), round(team.net)],
  ];
}

export function networkAchievementTable(network) {
  return [
    ['Code', 'Indicator', ...network.measured.map((member) => `${member.name} %`), 'Middle practice %', 'Still available £'],
    ...network.indicators.map((row) => [
      row.code, INDICATOR_BY_CODE.get(row.code).title, ...row.cells.map((cell) => round(cell.percentage, 1)),
      round(row.median, 1), round(row.gapValue),
    ]),
  ];
}

export function networkPrevalenceTable(network) {
  return [
    ['Register', ...network.measured.flatMap((member) => [`${member.name} %`, `${member.name} may be missing`]), 'Network %', 'England %', 'May be missing', '£ a year'],
    ...network.registers.map((row) => [
      row.name, ...row.cells.flatMap((cell) => [round(cell.rate, 2), cell.missing]), round(row.rate, 2),
      round(row.englandRate, 2), row.missing, round(row.value),
    ]),
  ];
}

export function networkPracticeTable(network) {
  return [
    ['ODS code', 'Practice', 'List size', 'Points', 'Worth now £', 'Still available £', 'Patients who may be missing', 'Missing patients worth £ a year'],
    ...network.members.map((member) => (network.measured.includes(member) ? [
      member.odsCode, member.name, member.listSize, round(member.points, 1), round(member.value), round(member.gapValue),
      member.prevalence.missing, round(member.prevalence.value),
    ] : [member.odsCode, member.name, member.listSize, 'No published results', '', '', '', ''])),
  ];
}

const cell = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  // A name typed as "=..." must stay text when the file is opened in Excel.
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const toCsv = (rows) => `\uFEFF${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;

export const fileName = (...parts) => [
  'qof', ...parts, QOF_YEAR.id,
].join('-').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function download(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export const downloadCsv = (rows, name) => download(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }), `${name}.csv`);

/** @param sheets [{ name, rows }] */
export async function downloadWorkbook(sheets, name) {
  const XLSX = await import('xlsx');
  const workbook = XLSX.utils.book_new();
  sheets.forEach(({ name: title, rows }) => {
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet['!cols'] = rows[0].map((_, column) => ({
      wch: Math.min(48, Math.max(9, ...rows.slice(0, 60).map((row) => String(row[column] ?? '').length + 1))),
    }));
    XLSX.utils.book_append_sheet(workbook, sheet, title);
  });
  const bytes = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
  download(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${name}.xlsx`);
}
