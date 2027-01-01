// Dates, numbers and sizes, written the same way in every admin section.

const asDate = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};
const london = (options) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...options });
const dayFormat = london({ day: 'numeric', month: 'short', year: 'numeric' });
const timeFormat = london({ day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const formatDay = (value) => (asDate(value) ? dayFormat.format(asDate(value)) : '–');
export const formatTime = (value) => (asDate(value) ? timeFormat.format(asDate(value)) : '–');
export const formatNumber = (value) => (value === null || value === undefined ? '–' : Number(value).toLocaleString('en-GB'));
export const formatPercent = (share, digits = 0) => `${(share * 100).toFixed(digits)}%`;

export function formatBytes(bytes) {
  if (bytes === null || bytes === undefined) return '–';
  const units = ['bytes', 'KB', 'MB', 'GB'];
  const power = bytes < 1 ? 0 : Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** power;
  return `${value.toLocaleString('en-GB', { maximumFractionDigits: power === 0 || value >= 100 ? 0 : 1 })} ${units[power]}`;
}

/** Save text as a file on the administrator's computer. */
export function downloadText(fileName, text, type = 'text/plain') {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(link.href);
}
