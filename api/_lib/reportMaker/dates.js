// Dates as people type them in the UK. Only dates found here can reach a report.
const names = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthOf = name => months.indexOf(name.slice(0, 3).toLowerCase()) + 1;
const pad = n => String(n).padStart(2, '0');

function iso(year, month, day) {
  const text = `${year}-${pad(month)}-${pad(day)}`;
  const date = new Date(text);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(text) ? text : null;
}

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());

// 2023-03-01 reads as 1 Mar 2023, so day and month cannot be confused.
export function friendly(text) {
  const [year, month, day] = text.split('-').map(Number);
  return `${day} ${months[month - 1][0].toUpperCase()}${months[month - 1].slice(1)} ${year}`;
}

// Every date the text states. Slashed dates are day first. A month or year on its own gives its first and last day.
export function statedDates(text, now = today()) {
  const found = new Set();
  const add = (...parts) => { const date = iso(...parts); if (date) found.add(date); };
  const span = (year, from, to) => {
    add(year, from, 1);
    add(year, to, new Date(Date.UTC(year, to, 0)).getUTCDate());
  };
  const years = [...new Set((text.match(/\b(?:19|20)\d\d\b/g) ?? []).map(Number))];
  for (const [, y, m, d] of text.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)) add(+y, +m, +d);
  for (const [, d, m, y] of text.matchAll(/\b(\d{1,2})\s?[/.-]\s?(\d{1,2})\s?[/.-]\s?(\d{4}|\d{2})\b/g)) {
    add(y.length === 4 ? +y : +y + (+y > 50 ? 1900 : 2000), +m, +d);
  }
  // "1 January to 1 March 2023" gives the year once.
  const dayFirst = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${names})\\b,?(?:\\s+(\\d{4})\\b)?`, 'gi');
  for (const [, d, m, y] of text.matchAll(dayFirst)) for (const year of y ? [+y] : years) add(year, monthOf(m), +d);
  const monthFirst = new RegExp(`\\b(${names})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b,?(?:\\s+(\\d{4})\\b)?`, 'gi');
  for (const [, m, d, y] of text.matchAll(monthFirst)) for (const year of y ? [+y] : years) add(year, monthOf(m), +d);
  const monthOnly = new RegExp(`(?<!\\d(?:st|nd|rd|th)?\\s+(?:of\\s+)?)\\b(${names})\\b(?!\\s+\\d{1,2}(?:st|nd|rd|th)?\\b)(?:\\s+(\\d{4})\\b)?`, 'gi');
  for (const [, m, y] of text.matchAll(monthOnly)) for (const year of y ? [+y] : years) span(year, monthOf(m), monthOf(m));
  const yearOnly = new RegExp(`(?<![\\d/.-]|\\b(?:${names}),?\\s+|\\b\\d{1,2}(?:st|nd|rd|th)?,\\s+)\\b((?:19|20)\\d\\d)\\b(?![/.-]\\d)`, 'gi');
  for (const [, y] of text.matchAll(yearOnly)) {
    span(+y, 1, 12);
  }
  // Financial years, such as 2025/26.
  for (const [, a, b] of text.matchAll(/(?<![\d/.-])(20\d\d)\s?[/-]\s?(?:20)?(\d\d)\b(?![/.-]\d)/g)) {
    if ((+a + 1) % 100 === +b) { add(+a, 4, 1); add(+a + 1, 3, 31); }
  }
  const thisYear = +now.slice(0, 4);
  if (/\blast (?:calendar )?year\b/i.test(text)) span(thisYear - 1, 1, 12);
  if (/\bthis (?:calendar )?year\b/i.test(text)) span(thisYear, 1, 12);
  return found;
}
