// Reads one of NHS England's files and saves the month in it.

import { createHash } from 'node:crypto';
import { isoMonthToLabel, monthLabelToIso } from '../../../src/data/appointmentTrendSchema.js';
import {
  parseAppointmentsWorkbook,
  parseOnlineConsultationsWorkbook,
  parsePopulationCsv,
  parseTelephonyWorkbook,
  parseWorkforceCsv,
} from '../national/parsers.js';
import { importMonth, importPopulation } from '../national/store.js';
import { isZip, readZip } from './archive.js';
import { datasetForFileName, datasetName, monthInText, plainFileName } from './datasets.js';

/** Something is wrong with the file itself, so trying it again would not help. */
export class FileProblem extends Error {
  constructor(message) {
    super(message);
    this.name = 'FileProblem';
  }
}

const PARSERS = {
  population: (content) => parsePopulationCsv(content.toString('utf8')),
  telephony: parseTelephonyWorkbook,
  'online-consultations': parseOnlineConsultationsWorkbook,
  // This is the one file that does not say which month it is about.
  workforce: (content, fileName) => {
    const month = monthInText(plainFileName(fileName));
    if (!month) {
      throw new Error('Its name does not say which month it is for. Use the name NHS England gave it, '
        + 'such as “1 General Practice – November 2026 Practice Level - Detailed.csv”.');
    }
    return parseWorkforceCsv(content.toString('utf8'), isoMonthToLabel(month));
  },
  appointments: parseAppointmentsWorkbook,
};

/** The data file inside a ZIP, or the file itself if it is not one. */
export function unpack(dataset, fileName, content) {
  if (!isZip(fileName)) return { fileName, content };
  const files = readZip(content);
  const found = files.find(({ name }) => datasetForFileName(name) === dataset);
  if (!found) throw new FileProblem(`${fileName} does not hold the practice-level file CAIP needs.`);
  return { fileName: found.name.split('/').at(-1), content: found.read() };
}

/** What is in a file: `{ dataset, month, monthData, source }`. Nothing is saved yet. */
export function readDataFile({ dataset: chosen, fileName, content, url = null }) {
  const dataset = chosen || datasetForFileName(fileName);
  if (!dataset) {
    throw new FileProblem(`CAIP does not recognise ${fileName}. Use the name NHS England gave it, or choose which dataset it is.`);
  }
  try {
    const file = unpack(dataset, fileName, content);
    const monthData = PARSERS[dataset](file.content, file.fileName);
    return {
      dataset,
      month: monthLabelToIso(monthData.dataMonth),
      monthData,
      source: {
        fileName: file.fileName,
        url,
        sha256: createHash('sha256').update(file.content).digest('hex'),
        bytes: file.content.length,
      },
    };
  } catch (error) {
    if (error instanceof FileProblem) throw error;
    throw new FileProblem(`${fileName} could not be read as ${datasetName(dataset).toLowerCase()} data. ${error.message}`);
  }
}

/** Save what `readDataFile` found. Visitors see nothing until the month is published. */
export async function saveDataFile(db, { dataset, month, monthData, source }, { importedBy }) {
  const { practices } = dataset === 'population'
    ? await importPopulation(db, { month, practices: monthData.practices, source, importedBy })
    : await importMonth(db, { dataset, monthData, source, importedBy });
  return practices;
}
