import test from 'node:test';
import assert from 'node:assert/strict';

import { runPracticeAccessAudit } from '../api/_lib/practiceAccess/audit.js';
import { RULE_SET_VERSION } from '../api/_lib/practiceAccess/constants.js';
import { extractPage } from '../api/_lib/practiceAccess/pageParser.js';
import { CRITERIA, CRITERIA_BY_ID, statusAllowed } from '../src/utils/practiceWebsite/criteria.js';
import { summariseFindings } from '../src/utils/practiceWebsite/scoring.js';

const SITE = 'https://www.examplepractice.nhs.uk';
const MENU = `<header><nav><ul>
  <li><a href="/">Home</a></li><li><a href="/appointments">Appointments</a></li><li><a href="/prescriptions">Prescriptions</a></li>
  <li><a href="/test-results">Test results</a></li><li><a href="/contact">Contact us</a></li><li><a href="/register">Register with us</a></li>
  <li><a href="/medicines">Questions about medicines</a></li><li><a href="/fit-notes">Fit notes</a></li><li><a href="/change-details">Change your details</a></li>
  <li><a href="/vaccinations">Flu and COVID-19 vaccinations</a></li><li><a href="/team">Our team</a></li>
</ul></nav></header>`;
const FOOTER = '<footer><a href="/accessibility">Accessibility statement</a> <a href="/privacy">Privacy notice</a> <a href="/complaints">Complaints</a></footer>';

// Enough text and links for the homepage to count as readable.
const WELCOME = `<p>Call us on 0115 123 4567. We are at 1 High Street, Nottingham, NG1 1AA.</p>
  <p>We are a team of doctors, nurses and other health professionals. We look after eight thousand people who live in the centre of the city, and we have been here since 1984.
  Our building has a large waiting room. Please tell reception when you arrive, and let us know if your plans change so that another person can be seen.</p>`;

function page(path, title, body, { menu = MENU, lang = 'en', headers = {}, status = 200 } = {}) {
  const html = `<!doctype html><html${lang ? ` lang="${lang}"` : ''}><head><title>${title} - Example Medical Practice</title>
    <meta name="viewport" content="width=device-width, initial-scale=1"></head><body>${menu}<main><h1>${title}</h1>${body}</main>${FOOTER}</body></html>`;
  const parsed = extractPage(html, `${SITE}${path}`, {
    status, headers: { 'content-type': 'text/html', ...headers }, tls: { authorised: true, validTo: '1 Jan 2028' },
  });
  parsed.crawlDepth = path === '/' ? 0 : 1;
  parsed.accessibility = { state: 'tested', violations: [], incomplete: [], passes: 25, violationNodeCount: 0, seriousOrCriticalCount: 0, manualChecks: [] };
  return parsed;
}

const GOOD = {
  '/': ['Example Medical Practice', `<h2>Popular services</h2><ul><li><a href="/appointments">Appointments</a></li><li><a href="/prescriptions">Order a prescription</a></li><li><a href="/test-results">Test results</a></li><li><a href="/fit-notes">Fit notes</a></li><li><a href="/contact">Contact us</a></li></ul>
    ${WELCOME}`],
  '/appointments': ['Appointments', `<p>You can contact us online, by phone or in person.</p>
    <h2>Urgent appointments for today</h2><p>If you need help today, <a href="https://florey.accurx.com/p/A12345">contact us online</a>, phone 0115 123 4567 or visit the practice.</p>
    <h2>Routine appointments</h2><p>To book a routine appointment, <a href="https://florey.accurx.com/p/A12345">contact us online</a>, phone us or visit us. We will reply within 2 working days.</p>
    <p>If you cannot get online, call reception and we will help you fill in the form.</p>
    <h2>Cancel or change an appointment</h2><p>To cancel or change an appointment, use the NHS App or phone us.</p>
    <h2>Home visits</h2><p>If you are too ill to visit us, phone before 10am to ask for a home visit.</p>
    <h2>When we are closed</h2><p>For urgent help use <a href="https://111.nhs.uk/">NHS 111</a>. In an emergency call 999.</p>`],
  '/prescriptions': ['Prescriptions', '<h2>Order a repeat prescription</h2><p>Order in the <a href="https://www.nhs.uk/nhs-app/">NHS App</a>. You can choose a pharmacy to collect from.</p>'],
  '/test-results': ['Test results', '<h2>Get your results</h2><p>See your test results in the NHS App, or phone us after 2pm. Results usually take 5 working days.</p>'],
  '/contact': ['Contact us', '<h2>Opening hours</h2><p>Monday to Friday 8am to 6:30pm. Closed at weekends.</p><p>1 High Street, Nottingham, NG1 1AA. Phone 0115 123 4567.</p>'],
  '/register': ['Register with us', '<p>Anyone in our practice area can register. <a href="https://gp-registration.nhs.uk/A12345">Register online</a> or ask reception for a paper form. You do not need proof of address.</p>'],
  '/accessibility': ['Accessibility statement', '<p>This website is partly compliant with WCAG 2.2 AA. It was tested in March 2026. If you find a problem, contact us. The Equality and Human Rights Commission enforces the regulations.</p>'],
  '/privacy': ['Privacy notice', '<p>We keep your health record. Our Data Protection Officer is Alex Example.</p>'],
  '/medicines': ['Questions about medicines', '<p>If you have a question about your medicine, contact us online, phone us or ask a pharmacist.</p><h2>What pharmacists can help with</h2><p>With Pharmacy First, a pharmacist can treat earache, a sore throat and shingles without a GP appointment. <a href="https://www.nhs.uk/nhs-services/pharmacies/find-a-pharmacy/">Find a pharmacy</a>.</p>'],
  '/fit-notes': ['Fit notes', '<p>You do not need a fit note for the first 7 days. You can self-certify. To ask for a fit note after that, <a href="https://florey.accurx.com/p/A12345">contact us online</a> or phone us.</p>'],
  '/change-details': ['Change your details', '<p><a href="https://florey.accurx.com/p/A12345">Update your details online</a>, use the NHS App or tell reception if you change your address or phone number.</p>'],
  '/vaccinations': ['Flu and COVID-19 vaccinations', '<p>You can get a free flu or COVID-19 vaccination if you are 65 or over. Phone us to book. Read about <a href="https://www.nhs.uk/vaccinations/flu-vaccine/">the flu vaccine on the NHS website</a>.</p>'],
  '/team': ['Our team', '<h2>GP partners</h2><ul><li>Dr Alex Example, GP Partner, MBChB MRCGP</li><li>Dr Sam Sample, GP Partner, MBBS DRCOG</li></ul><h2>Nurses</h2><ul><li>Jo Specimen, Practice Nurse, RGN</li></ul><p>Every patient has a named GP. Ask reception if you want a different one.</p>'],
  '/complaints': ['Complaints', '<p>To complain, write to the practice manager. You can also contact the Parliamentary and Health Service Ombudsman.</p>'],
};
const working = (url, kind) => ({ url, kind, label: 'Contact us online', reachable: true, state: 'reachable', status: 200 });

function audit({ menu = MENU, change = {}, without = [], externalChecks = [working('https://florey.accurx.com/p/A12345', 'online_consultation')], failures = [], adjust } = {}) {
  const content = { ...GOOD, ...change };
  const pages = Object.entries(content).filter(([path]) => !without.includes(path)).map(([path, [title, body]]) => page(path, title, body, { menu }));
  adjust?.(pages);
  return runPracticeAccessAudit({
    crawl: { pages, externalChecks, failures, attempted: pages.map((item) => item.url) },
    inspectedAt: new Date('2026-12-16T12:00:00.000Z'),
  });
}
const byId = (findings, id) => findings.find((finding) => finding.id === id) || assert.fail(`missing ${id}`);
const status = (findings, id) => byId(findings, id).status;

test('every criterion gets one finding with an allowed rating, evidence and a page', () => {
  const findings = audit();
  assert.deepEqual(findings.map((finding) => finding.id), CRITERIA.map((criterion) => criterion.id));
  for (const finding of findings) {
    assert.equal(finding.version, RULE_SET_VERSION);
    assert.equal(finding.checkName, CRITERIA_BY_ID[finding.id].title);
    assert.ok(statusAllowed(finding.id, finding.status), `${finding.id} has rating ${finding.status}`);
    assert.ok(finding.evidence.length > 5 && finding.evidence.length <= 420, `${finding.id} has no evidence`);
    assert.equal(typeof finding.provisional, 'boolean');
  }
});

test('the score separates a reasonable site from a bare one, and leaves room to improve', () => {
  const good = summariseFindings(audit());
  const names = ['News', 'Gallery', 'History', 'Our building', 'Events', 'Weather', 'Garden', 'Art', 'Charity', 'Blog', 'Jobs', 'Recipes'];
  const bare = summariseFindings(audit({
    menu: `<nav><ul>${names.map((name) => `<li><a href="/${name.toLowerCase().replace(' ', '-')}">${name}</a></li>`).join('')}</ul></nav>`,
    without: Object.keys(GOOD).slice(1),
    change: {
      '/': ['Example Medical Practice', WELCOME],
      ...Object.fromEntries(names.map((name) => [`/${name.toLowerCase().replace(' ', '-')}`, [name, '<p>There is nothing here yet. Please come back another day.</p>']])),
    },
    externalChecks: [],
  }));
  assert.ok(good.usability.well > 20, `only ${good.usability.well} rated Well`);
  assert.ok(good.overallScore >= 55 && good.overallScore <= 80, `scored ${good.overallScore}`);
  assert.ok(bare.usability.inadequate > 25, `only ${bare.usability.inadequate} rated Inadequate`);
  assert.ok(bare.overallScore < 30, `scored ${bare.overallScore}`);
});

test('the appointments page is rated on how patients find it and what it says', () => {
  const findings = audit();
  assert.equal(status(findings, 'NHSE-02'), 'well');
  assert.equal(status(findings, 'NHSE-03'), 'well');
  assert.equal(status(findings, 'NHSE-05'), 'well');
  const missing = audit({
    menu: MENU.replace('<li><a href="/appointments">Appointments</a></li>', ''),
    without: ['/appointments'],
    change: { '/': ['Example Medical Practice', WELCOME] },
  });
  assert.equal(status(missing, 'NHSE-02'), 'inadequate');
  assert.equal(status(missing, 'NHSE-03'), 'inadequate');
});

test('a broken online form is a critical fault, and a blocked check is left for a person', () => {
  const form = (extra) => audit({ externalChecks: [{ url: 'https://florey.accurx.com/p/A12345', label: 'Contact us online', kind: 'online_consultation', ...extra }] });
  assert.equal(status(form({ reachable: false, state: 'unreachable', status: 404 }), 'TECH-01'), 'fail');
  assert.equal(status(form({ reachable: null, state: 'indeterminate', status: 403 }), 'TECH-01'), 'to_check');
  assert.equal(summariseFindings(form({ reachable: false, state: 'unreachable', status: 404 })).scoreBand === 'Good', false);
});

test('a page that has gone is reported with the link that leads to it, but a timeout is not', () => {
  const change = { '/contact': ['Contact us', '<h2>Opening hours</h2><p>Monday to Friday 8am to 6:30pm. See our <a href="/bank-holidays">bank holiday times</a>.</p>'] };
  const gone = byId(audit({ change, failures: [{ url: `${SITE}/bank-holidays`, status: 404 }] }), 'TECH-03');
  assert.equal(gone.status, 'fail');
  assert.match(gone.evidence, /bank holiday times/);
  assert.equal(status(audit({ change, failures: [{ url: `${SITE}/bank-holidays`, code: 'request_timeout' }] }), 'TECH-03'), 'pass');
});

test('help for people who are not online has to be stated', () => {
  assert.equal(status(audit(), 'TECH-15'), 'pass');
  const [title, body] = GOOD['/appointments'];
  const without = body.replace(/<p>If you cannot get online.*?<\/p>/, '');
  assert.equal(status(audit({ change: { '/appointments': [title, without] } }), 'TECH-15'), 'fail');
});

test('a long cookie notice does not make the homepage wordy', () => {
  const words = `<p>${'We use cookies to measure how this website is used. '.repeat(20)}</p>`;
  const [title, body] = GOOD['/'];
  const homepage = (extra) => byId(audit({ change: { '/': [title, `${extra}${body}`] } }), 'NHSE-35');
  assert.equal(homepage(`<div class="cookie-banner">${words}</div>`).status, homepage('').status);
  assert.equal(homepage(words).status, 'inadequate');
});

test('travel vaccines and map links do not count as public transport information', () => {
  const contact = (text) => audit({ change: { '/contact': ['Contact us', `${GOOD['/contact'][1]}${text}`] } });
  assert.equal(status(contact('<p><a href="/travel">Travel vaccinations</a> <a href="https://maps.google.com/">Get directions</a></p>'), 'ADVISORY-106'), 'not_found');
  assert.equal(status(contact('<p>The nearest bus stop is on Mill Lane. Bus routes 6 and 9 stop there.</p>'), 'ADVISORY-106'), 'found');
});

test('old organisation names are flagged as out of date', () => {
  assert.equal(status(audit(), 'TECH-17'), 'pass');
  assert.equal(status(audit({ change: { '/contact': ['Contact us', `${GOOD['/contact'][1]}<p>Complaints can be sent to NHS Nottingham Clinical Commissioning Group.</p>`] } }), 'TECH-17'), 'fail');
});

test('page code faults are measured, not guessed', () => {
  const findings = audit({ adjust: (pages) => {
    pages[0].accessibility = { state: 'tested', seriousOrCriticalCount: 2, violationNodeCount: 2, violations: [{ id: 'image-alt', impact: 'critical', count: 2, help: 'Images must have alternative text' }] };
    pages[1].lang = '';
    pages[2].technical.https = false;
  } });
  assert.equal(status(findings, 'TECH-08'), 'fail');
  assert.equal(status(findings, 'TECH-10'), 'fail');
  assert.equal(status(findings, 'TECH-05'), 'fail');
  assert.equal(byId(findings, 'TECH-05').provisional, false);
});

test('a site whose menu cannot be read is left for a person, not marked down', () => {
  const scripted = page('/', 'Example Medical Practice', '<div id="root"></div>', { menu: '' });
  const findings = runPracticeAccessAudit({ crawl: { pages: [scripted], externalChecks: [], failures: [], attempted: [SITE] } });
  const summary = summariseFindings(findings);
  assert.equal(summary.overallScore, null);
  assert.ok(summary.usability.to_check > summary.usability.inadequate, JSON.stringify(summary.usability));
});
