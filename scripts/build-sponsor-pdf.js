import fs from 'node:fs/promises';
import { jsPDF } from 'jspdf';

const CONTACT_EMAIL = 'jayleathen@gmail.com';

const metrics = [
  ['2,231', 'active web users'],
  ['5,533', 'sessions'],
  ['4,684', 'practice lookups'],
  ['1,083', 'users looked up practices'],
  ['8,277', 'tab views'],
  ['3,161', 'data-source selections'],
  ['702', 'practice-comparison actions'],
  ['256', 'CAIP AI analysis requests'],
];

const packages = [
  [
    'Supporter',
    'Logo/name on About/supporters area, sponsor link and monthly aggregate usage report.',
    'GBP 350/month\nGBP 1,000/quarter',
  ],
  [
    'Founding Sponsor',
    'Supporter package plus non-intrusive "supported by" site credit, one labelled credit in platform/data-release emails when sent, and quarterly sponsor summary.',
    'GBP 750/month\nGBP 2,000/quarter',
  ],
  [
    'Category Partner',
    'Founding Sponsor package plus category exclusivity, optional co-authored resource or webinar, and sponsor CTA on supporters page.',
    'GBP 1,250/month\nGBP 3,500/quarter',
  ],
  [
    'Annual Founding Partner',
    'Founding Sponsor package for 12 months, annual impact summary and first refusal on renewal.',
    'From GBP 8,000/year',
  ],
];

const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
const pageWidth = doc.internal.pageSize.getWidth();
const margin = 14;
const blue = [0, 94, 184];
const ink = [23, 32, 51];
const muted = [95, 107, 122];
const line = [217, 226, 236];
const softBlue = [238, 246, 255];
const softGreen = [248, 251, 251];
const green = [15, 118, 110];
const softAmber = [255, 247, 237];
const amber = [180, 83, 9];

function setColor(color) {
  doc.setTextColor(color[0], color[1], color[2]);
}

function fillRect(x, y, w, h, color) {
  doc.setFillColor(color[0], color[1], color[2]);
  doc.rect(x, y, w, h, 'F');
}

function strokeRect(x, y, w, h, color = line) {
  doc.setDrawColor(color[0], color[1], color[2]);
  doc.rect(x, y, w, h, 'S');
}

function sectionTitle(text, x, y) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  setColor(ink);
  doc.text(text.toUpperCase(), x, y);
}

function bodyText(text, x, y, maxWidth, size = 8.3, color = muted, lineHeight = 4.2) {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(size);
  setColor(color);
  const lines = doc.splitTextToSize(text, maxWidth);
  doc.text(lines, x, y, { lineHeightFactor: lineHeight / size });
  return y + lines.length * lineHeight;
}

function boldText(text, x, y, size = 8.5, color = ink) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(size);
  setColor(color);
  doc.text(text, x, y);
}

// Header
boldText('CAIP.app Sponsorship Pack', margin, 18, 20, blue);
boldText('Keeping free primary-care analytics available without disrupting the user experience', margin, 26, 9.2, ink);
doc.setFont('helvetica', 'normal');
doc.setFontSize(7.8);
setColor(muted);
doc.text('Metrics: 20 Jan-19 Apr 2026', pageWidth - margin, 17, { align: 'right' });
doc.text('Prepared: Apr 2026', pageWidth - margin, 21, { align: 'right' });
doc.setDrawColor(blue[0], blue[1], blue[2]);
doc.setLineWidth(1.2);
doc.line(margin, 30, pageWidth - margin, 30);

// Intro
let y = 38;
const introWidth = 116;
bodyText(
  'CAIP.app is a free analytics tool for UK primary care teams. It helps GP practices, PCNs and ICB teams understand capacity, access, appointments, telephony, online consultation, workforce and demand data using local extracts and NHS England open data.',
  margin,
  y,
  introWidth,
  8.7,
  ink,
  4.3,
);
bodyText(
  'Sponsorship supports ongoing development while keeping the tool free and avoiding intrusive advertising, popups, retargeting or sponsor messages inside analysis outputs.',
  margin,
  51,
  introWidth,
  8.1,
  muted,
  4.1,
);

fillRect(138, 36, 58, 29, softGreen);
strokeRect(138, 36, 58, 29, line);
doc.setFillColor(green[0], green[1], green[2]);
doc.rect(138, 36, 1.6, 29, 'F');
boldText('Audience'.toUpperCase(), 143, 43, 7.7, green);
bodyText(
  'GP partners, practice managers, operations leads, PCN staff, ICB primary care teams, digital access leads, analysts and other primary-care colleagues.',
  143,
  49,
  48,
  7.3,
  muted,
  3.6,
);

// Metrics
y = 75;
sectionTitle('90-Day Engagement Snapshot', margin, y);
y += 5;
const cardW = 42.5;
const cardH = 17;
const gap = 4;
metrics.forEach(([value, label], index) => {
  const col = index % 4;
  const row = Math.floor(index / 4);
  const x = margin + col * (cardW + gap);
  const top = y + row * (cardH + 4);
  fillRect(x, top, cardW, cardH, softBlue);
  strokeRect(x, top, cardW, cardH, [215, 230, 246]);
  boldText(value, x + 3, top + 7, 13.5, blue);
  bodyText(label, x + 3, top + 12, cardW - 6, 6.6, muted, 3.1);
});
y += 42;
bodyText(
  'Additional signals: 5,280 page views, 2,420 new users, 213 average weekly active users excluding the final partial week, 387 peak weekly active users, and 1,039 disclaimer acceptances. Source: Google Analytics exports.',
  margin,
  y,
  pageWidth - margin * 2,
  7.2,
  muted,
  3.5,
);

// Packages table
y = 127;
sectionTitle('Sponsorship Packages', margin, y);
y += 5;
const tableX = margin;
const colW = [35, 102, 45];
const headerH = 8;
fillRect(tableX, y, colW[0] + colW[1] + colW[2], headerH, blue);
boldText('Package', tableX + 2.5, y + 5.4, 7.2, [255, 255, 255]);
boldText('Includes', tableX + colW[0] + 2.5, y + 5.4, 7.2, [255, 255, 255]);
boldText('Introductory price', tableX + colW[0] + colW[1] + 2.5, y + 5.4, 7.2, [255, 255, 255]);
y += headerH;

packages.forEach(([name, includes, price]) => {
  const rowH = name === 'Founding Sponsor' || name === 'Category Partner' ? 22 : 18;
  strokeRect(tableX, y, colW[0], rowH);
  strokeRect(tableX + colW[0], y, colW[1], rowH);
  strokeRect(tableX + colW[0] + colW[1], y, colW[2], rowH);
  boldText(name, tableX + 2.5, y + 5.4, 7.2, ink);
  bodyText(includes, tableX + colW[0] + 2.5, y + 5.4, colW[1] - 5, 6.8, muted, 3.3);
  boldText(price, tableX + colW[0] + colW[1] + 2.5, y + 5.4, 7, ink);
  y += rowH;
});

fillRect(margin, y + 3, pageWidth - margin * 2, 14, softAmber);
strokeRect(margin, y + 3, pageWidth - margin * 2, 14, [254, 215, 170]);
fillRect(margin, y + 3, 1.8, 14, amber);
boldText('Recommended starting offer:', margin + 4, y + 8.3, 7.3, [124, 45, 18]);
bodyText(
  'a 3-month Founding Sponsor pilot at GBP 2,000. Move to Category Partner pricing where a sponsor wants exclusivity or additional resource/webinar activity. Prices are exclusive of VAT if applicable.',
  margin + 42,
  y + 8.3,
  pageWidth - margin * 2 - 47,
  7.1,
  [124, 45, 18],
  3.4,
);
y += 26;

// Fit and guardrails
const leftX = margin;
const rightX = 108;
sectionTitle('Good Sponsor Fit', leftX, y);
sectionTitle('Trust Guardrails', rightX, y);
y += 6;
const bulletsLeft = [
  'Primary-care technology, cloud telephony and online consultation suppliers.',
  'Analytics, workforce, training, digital access and transformation organisations.',
  'Companies comfortable with transparent, non-endorsement sponsorship.',
];
const bulletsRight = [
  'Sponsors have no control over CAIP.app content, methodology, rankings, AI analysis or product decisions.',
  'No personal data, email lists, practice-level leads or identifiable usage data are shared.',
  'Not suitable for direct product advertising or performance-management messaging.',
];
let leftY = y;
let rightY = y;
bulletsLeft.forEach((text) => {
  boldText('-', leftX, leftY, 7.4, muted);
  leftY = bodyText(text, leftX + 4, leftY, 77, 7.1, muted, 3.5) + 1.2;
});
bulletsRight.forEach((text) => {
  boldText('-', rightX, rightY, 7.4, muted);
  rightY = bodyText(text, rightX + 4, rightY, 82, 7.1, muted, 3.5) + 1.2;
});
y = Math.max(leftY, rightY) + 4;

// Reporting
sectionTitle('Reporting And Disclosure', margin, y);
y += 6;
y = bodyText(
  'Sponsors receive aggregate monthly or quarterly reporting covering active users, sessions, page views, practice lookup volume, sponsor placement impressions/clicks where available, and relevant engagement trends.',
  margin,
  y,
  pageWidth - margin * 2,
  7.6,
  muted,
  3.7,
) + 2;
fillRect(margin, y, pageWidth - margin * 2, 17, [248, 250, 252]);
strokeRect(margin, y, pageWidth - margin * 2, 17, line);
boldText('Suggested disclosure:', margin + 3, y + 5.2, 7.3, ink);
bodyText(
  'CAIP.app is supported by [Sponsor]. Sponsorship does not imply endorsement of [Sponsor] or its products. Sponsors have no control over CAIP.app content, methodology, analysis or user data.',
  margin + 36,
  y + 5.2,
  pageWidth - margin * 2 - 40,
  7,
  muted,
  3.4,
);

// Footer
doc.setDrawColor(line[0], line[1], line[2]);
doc.setLineWidth(0.2);
doc.line(margin, 283, pageWidth - margin, 283);
boldText('Contact:', margin, 290, 7.5, ink);
boldText(CONTACT_EMAIL, margin + 14, 290, 7.5, blue);
bodyText('caip.app/sponsorship', pageWidth - margin - 42, 290, 42, 7.5, muted, 3.5);

const pdfBuffer = Buffer.from(doc.output('arraybuffer'));
await fs.mkdir('public/sponsorship', { recursive: true });
await fs.mkdir('docs', { recursive: true });
await fs.writeFile('public/sponsorship/caip-sponsor-pack.pdf', pdfBuffer);
await fs.writeFile('docs/caip-sponsor-pack.pdf', pdfBuffer);

console.log('Wrote public/sponsorship/caip-sponsor-pack.pdf');
console.log('Wrote docs/caip-sponsor-pack.pdf');
