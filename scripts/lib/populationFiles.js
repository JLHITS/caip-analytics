const POPULATION_MONTH_NAMES = Object.freeze({
  jan: 'January',
  feb: 'February',
  mar: 'March',
  apr: 'April',
  may: 'May',
  jun: 'June',
  jul: 'July',
  aug: 'August',
  sep: 'September',
  oct: 'October',
  nov: 'November',
  dec: 'December',
});

export function populationMonthFromFilename(filename) {
  const match = String(filename).match(/^PracPop([A-Za-z]+)(\d{2})?\.csv$/i);
  if (!match) throw new Error(`Unrecognised population filename: ${filename}`);

  const suppliedMonth = match[1].toLowerCase();
  const monthEntry = Object.entries(POPULATION_MONTH_NAMES).find(
    ([abbreviation, name]) => suppliedMonth === abbreviation || suppliedMonth === name.toLowerCase(),
  );
  if (!monthEntry) throw new Error(`Unrecognised population month in ${filename}`);

  const [monthToken, monthName] = monthEntry;

  // The source publisher omitted the year suffix from the first three files.
  // They accompany the October-December 2025 telephony releases; later files
  // carry their two-digit year explicitly (for example, PracPopJan26.csv).
  const year = match[2]
    ? 2000 + Number(match[2])
    : ['oct', 'nov', 'dec'].includes(monthToken) ? 2025 : null;
  if (!year) throw new Error(`Population filename does not identify a year: ${filename}`);
  return `${monthName} ${year}`;
}
