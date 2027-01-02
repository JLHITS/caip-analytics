// Small files laid out the way NHS England lays out the real ones, and a stand-in
// for the two websites they come from.

import { Buffer } from 'node:buffer';
import { crc32, deflateRawSync } from 'node:zlib';
import * as XLSX from 'xlsx';
import { isoMonthToLabel } from '../../src/data/appointmentTrendSchema.js';
import { CATEGORY_COLUMNS } from '../../api/_lib/national/records.js';
import { publicationPage } from '../../api/_lib/releases/datasets.js';
import { sampleCodes } from './nationalMonths.js';

const PLACE = ['U00001', 'EXAMPLE PCN', '00A', 'Example Sub-ICB', 'QAA', 'Example ICB', 'Y00', 'Example Region'];
const WAITS = ['Same_Day', '1_Day', '2_to_7_Days', '8_to_14_Days', '15_to_21_Days', '22_to_28_Days', 'More_than_28_Days', 'Unknown'];
const CATEGORIES = Object.keys(CATEGORY_COLUMNS);

const blank = (count) => Array.from({ length: count }, () => []);
const workbook = (sheets) => {
  const book = XLSX.utils.book_new();
  Object.entries(sheets).forEach(([name, rows]) => XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name));
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
};

/** A ZIP holding `files`, each `[name, content]`. */
export function zip(files) {
  const parts = [];
  const list = [];
  let offset = 0;
  files.forEach(([name, content]) => {
    const title = Buffer.from(name);
    const plain = Buffer.from(content);
    const packed = deflateRawSync(plain);
    const details = Buffer.alloc(26);
    details.writeUInt16LE(20, 0);
    details.writeUInt16LE(0x0800, 2);
    details.writeUInt16LE(8, 4);
    details.writeUInt32LE(crc32(plain), 10);
    details.writeUInt32LE(packed.length, 14);
    details.writeUInt32LE(plain.length, 18);
    details.writeUInt16LE(title.length, 22);
    const local = Buffer.concat([Buffer.from('504b0304', 'hex'), details, title, packed]);
    const position = Buffer.alloc(14);
    position.writeUInt32LE(offset, 10);
    parts.push(local);
    list.push(Buffer.concat([Buffer.from('504b01021400', 'hex'), details, position, title]));
    offset += local.length;
  });
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

export const populationFile = (month, { codes = sampleCodes(40) } = {}) => Buffer.from([
  'PUBLICATION,EXTRACT_DATE,TYPE,CCG_CODE,ONS_CCG_CODE,CODE,POSTCODE,SEX,AGE,NUMBER_OF_PATIENTS',
  ...codes.map((code, index) => `GP_PRAC_PAT_LIST,${month}-01,GP,00A,E38000001,${code},AB1 2CD,ALL,ALL,${7001 + index}`),
].join('\n'));

export const workforceCsv = ({ codes = sampleCodes(40) } = {}) => [
  'PRAC_CODE,PRAC_NAME,PCN_CODE,PCN_NAME,SUB_ICB_CODE,SUB_ICB_NAME,ICB_CODE,ICB_NAME,REGION_CODE,REGION_NAME,TOTAL_PATIENTS,'
  + 'TOTAL_GP_HC,TOTAL_GP_FTE,TOTAL_NURSES_HC,TOTAL_NURSES_FTE,TOTAL_ADMIN_HC,TOTAL_ADMIN_FTE',
  ...codes.map((code, index) => [code, `${code} SURGERY`, ...PLACE, 7001 + index, 4, 3.2, 3, 2.5, 9, 7.1].join(',')),
].join('\n');

/** The workforce file is published inside a ZIP, beside one CAIP does not use. */
export const workforceFile = (month, options) => zip([
  [`1 General Practice – ${isoMonthToLabel(month)} Practice Level - Detailed.csv`, workforceCsv(options)],
  [`2 General Practice – ${isoMonthToLabel(month)} Practice Level - High level.csv`, 'PRAC_CODE\n'],
]);

export function telephonyFile(month, { codes = sampleCodes(40), scale = 1 } = {}) {
  const shares = (fields, of) => fields.map(Math.round).flatMap((value) => [value, value / of]);
  const row = (code, index, figures) => [isoMonthToLabel(month), code, `${code} SURGERY`, ...PLACE, ...figures(Math.round(1000 * scale * (index + 1)))];
  const waits = (code, index) => row(code, index, () => [700, '', '', '', ...shares([300, 200, 100, 100], 700), '', ...shares([150, 250, 200, 100], 700)]);
  const calls = (total) => [total, '', ...shares([total * 0.7, total * 0.1, total * 0.05], total), '', ...shares([total * 0.15], total), '', ...shares([total * 0.04], total)];
  return workbook({
    'Table 3': [
      ['Cloud Based Telephony'], [`Practice level, ${isoMonthToLabel(month)}`], ...blank(9), ['Month', 'GP_CODE'],
      ['Total', 'National', '', ...PLACE.map(() => ''), ...calls(1000 * scale * codes.length)],
      ...codes.map((code, index) => row(code, index, calls)),
    ],
    'Table 4a': [...blank(5), ...codes.map(waits)],
    'Table 5': [...blank(5), ...codes.map(waits)],
  });
}

export const onlineConsultationsFile = (month, { codes = sampleCodes(40) } = {}) => workbook({
  'Table 2': [
    ['Submissions via Online Consultation Systems'], ...blank(8), [isoMonthToLabel(month)], [],
    ['Month', 'GP_CODE', ...Array(16).fill(''), 'Participation'],
    ...codes.map((code, index) => [isoMonthToLabel(month), code, `${code} SURGERY`, ...PLACE, 'eConsult', 300, 200, 70, 30, 7001 + index, 42.8, 1]),
  ],
});

export function appointmentsFile(month, { codes = sampleCodes(40), scale = 1 } = {}) {
  const table = (columns, figures) => [
    [`Appointments in General Practice, ${isoMonthToLabel(month)}`], [],
    ['Month', 'GP_CODE', 'GP_NAME', 'SUPPLIER', 'PCN_CODE', 'PCN_NAME', 'SUB_ICB_LOCATION_CODE', 'SUB_ICB_LOCATION_NAME', ...columns],
    ['Total', ...Array(7).fill(''), ...figures(codes.length)],
    ...codes.map((code, index) => [isoMonthToLabel(month), code, `${code} SURGERY`, 'TPP', ...PLACE.slice(0, 4), ...figures(index + 1)]),
  ];
  const counts = (values) => (size) => values.map((count) => Math.round(count * size * scale));
  return workbook({
    'Table 1': table(['APPOINTMENTS', 'PATIENTS', 'PER_1000'], (size) => [...counts([89])(size), 7000 + size, 12.5]),
    'Table 2a': table(WAITS, counts([41, 7, 19, 11, 5, 3, 2, 1])),
    'Table 3a': table(CATEGORIES, counts(CATEGORIES.map((_, index) => index))),
    'Table 4': table(['Face-to-Face', 'Home_Visit', 'Telephone', 'Video', 'Unknown'], counts([50, 3, 31, 1, 4])),
    'Table 5': table(['GP', 'Other_Practice_staff', 'Unknown'], counts([40, 47, 2])),
    'Table 6': table(['Attended', 'DNA', 'Unknown'], counts([80, 4, 5])),
  });
}

/** The name and contents of each dataset's file for a month, as NHS England names them. */
export const nhsFiles = (month, options) => {
  const label = isoMonthToLabel(month);
  return {
    population: ['gp-reg-pat-prac-all.csv', populationFile(month, options)],
    telephony: [`Cloud Based Telephony Publication Summary ${label}.xlsx`, telephonyFile(month, options)],
    'online-consultations': [`Submissions via OC Systems in General Practice - ${label}.xlsx`, onlineConsultationsFile(month, options)],
    workforce: [`GPWPracticeCSV.${month.slice(5)}${month.slice(0, 4)}.zip`, workforceFile(month, options)],
    appointments: [`GPAD_Annex1_Practice_Level_Breakdown_Summary_${label.replace(' ', '_')}.xlsx`, appointmentsFile(month, options)],
  };
};

const TITLES = {
  population: (label) => `Patients Registered at a GP Practice, ${label}`,
  telephony: (label) => `Cloud Based Telephony Data in General Practice, ${label}`,
  'online-consultations': (label) => `Submissions via Online Consultation Systems in General Practice, ${label}`,
  workforce: (label) => `General Practice Workforce, 30 ${label}`,
  appointments: (label) => `Appointments in General Practice, ${label}`,
};

/**
 * Stands in for `fetch`, answering for GOV.UK and NHS England. `releases` are
 * `{ dataset, month, at, isOut, file: [name, content] }`; a publication has no
 * page until it is out. `refuses` makes NHS England turn CAIP away.
 */
export function nhsWebsites(releases, { refuses = false } = {}) {
  const sites = { releases, refuses, requests: [] };
  const fetchImpl = async (input) => {
    const url = new URL(input);
    sites.requests.push(url.href);
    const slug = ({ dataset, month }) => `/government/statistics/${dataset}-${month}`;
    if (url.pathname === '/api/search.json') {
      const isAnnouncements = url.searchParams.has('filter_format');
      return Response.json({
        results: sites.releases.filter((release) => isAnnouncements || release.isOut).map((release) => ({
          title: TITLES[release.dataset](isoMonthToLabel(release.month)),
          ...(isAnnouncements
            ? { link: `${slug(release)}-announcement`, release_timestamp: release.at, statistics_announcement_state: 'confirmed' }
            : { link: slug(release), public_timestamp: release.at }),
        })),
      });
    }
    if (url.pathname.startsWith('/api/content/')) return new Response('', { status: 404 });
    if (sites.refuses) return new Response('Are you a robot?', { status: 403 });
    const release = sites.releases.find(({ dataset, month, isOut }) => isOut && publicationPage(dataset, month) === url.href);
    if (release) {
      const link = `https://files.digital.nhs.uk/AB/CD12/${encodeURIComponent(release.file[0])}`;
      return new Response(`<h1>Publication</h1><a href="/other">Other</a><a href="${link}">${release.file[0]}</a>`);
    }
    const file = sites.releases.find((item) => url.pathname.endsWith(`/${encodeURIComponent(item.file[0])}`));
    return file ? new Response(file.file[1]) : new Response('', { status: 404 });
  };
  return Object.assign(sites, { fetchImpl });
}
