import { CRITERIA } from '../../../src/utils/practiceWebsite/criteria.js';
import { RULE_SET_VERSION } from './constants.js';
import { NHSE_RULES } from './nhseRules.js';
import { SiteModel, hasPhoneNumber, squash } from './siteModel.js';
import { hostOf, linkTopics } from './topics.js';
import {
  ANY_TIME,
  NOMINATE,
  buildingAccess,
  capital,
  checkState,
  count,
  fail,
  found,
  hoursPages,
  inherit,
  isDatedPage,
  isNationalRegistration,
  isNhsPage,
  isOnlineForm,
  list,
  mentions,
  missing,
  notApplicable,
  onlineForms,
  pageHasForm,
  pass,
  quote,
  result,
  staffDetails,
  toCheck,
  unique,
} from './observations.js';

const PLENTY_OF_DOCUMENTS = 15;
const CERTIFICATE_WARNING_DAYS = 14;
const PATIENT_TASKS = new Set([
  'appointments', 'cancel_appointment', 'online_consultation', 'prescriptions', 'test_results', 'registration', 'fit_notes', 'urgent', 'online_services',
]);

// ---------------------------------------------------------------------------
// Compliance rows 71 to 104
// ---------------------------------------------------------------------------

const PRIVACY_TEXT = /\bprivacy (?:notice|policy|statement)\b|\bfair processing\b|\bhow we use your (?:information|data|personal)\b|\bconfidentiality\b/i;

const COMPLIANCE_RULES = {
  'COMP-71': (site) => {
    const page = unique([...site.topicPages('contact'), ...site.pages]).find((item) => item.postcodes?.length && item.phones?.length);
    return page ? pass(`An address (${page.postcodes[0]}) and phone number (${page.phones[0]}) are published.`, page)
      : missing(site, ['contact'], 'No page gives both an address and a phone number.', 'fail');
  },
  'COMP-72': (site) => {
    const [hours] = hoursPages(site);
    return hours ? pass(`Opening times are published: ${quote(hours.lines[0], 120)}`, hours.page)
      : missing(site, ['opening_hours', 'contact'], 'No opening times were found.', 'fail');
  },
  'COMP-73': inherit('NHSE-39'),
  'COMP-74': (site) => {
    const { names, page } = buildingAccess(site);
    return names.length ? pass(`Building access is described: ${list(names.slice(0, 5))}.`, page)
      : missing(site, ['building_access'], 'Nothing about building access was found.', 'fail');
  },
  'COMP-75': inherit('NHSE-48'),
  'COMP-76': mentions(/\b(?:gp|senior|executive) partners?\b|\bpartners?:|\(partner\)|^(?:the |our |gp )?partner(?:s|ship)$|\bpartnership of\b|\bcompany (?:number|registration)\b|\bregistered (?:office|company)\b|\bregistered in england (?:and|&) wales\b/i, [], 'Partnership or company details were found', 'No list of partners or company details was found.', /\bearnings\b|\bbirths?\b|\bmeetings?\b/i),
  'COMP-77': (site) => {
    const staff = staffDetails(site);
    return staff.page && staff.names >= 2 ? pass(`About ${staff.names} staff are named.`, staff.page)
      : missing(site, ['staff'], 'No named staff were found.', 'fail');
  },
  'COMP-78': (site) => {
    const staff = staffDetails(site);
    if (!staff.page) return missing(site, ['staff'], 'No staff page with qualifications was found.', 'fail');
    return staff.qualifications ? pass('Professional qualifications are shown on the staff page.', staff.page)
      : fail('Staff are listed, but no professional qualifications were recognised.', staff.page);
  },
  'COMP-79': mentions(/\btraining practice\b|\btraining (?:and|&) education\b|\b(?:gp|doctor|foundation) (?:registrars?|trainees?|in training)\b|\bregistrar (?:doctor|gp)\b|\b(?:medical|nursing) students?\b|\bstudent nurses?\b|\bteaching practice\b|\btrain(?:s|ing)\b.{0,40}\b(?:doctors|gps|students|nurses)\b/i, [], 'Teaching or training is mentioned', 'The site does not say whether the practice trains health professionals.', /\b(?:staff training|refuse|decline)\b/i),
  'COMP-80': (site, ratings) => {
    const page = site.topicPage('registration');
    return page ? pass('There is a page about registering as a patient.', page) : inherit('NHSE-38')(site, ratings);
  },
  'COMP-81': (site) => {
    const page = site.topicPage('services');
    if (page) return pass('There is a page about the practice’s services or clinics.', page);
    const said = site.says(site.contentPages, /\b(?:services|clinics) (?:we (?:offer|provide)|available|offered|provided)\b|\bwe (?:offer|provide|run)\b.{0,60}\b(?:services|clinics)\b/i);
    return said ? pass(`Services are described: ${quote(said.quote)}`, said.page)
      : missing(site, ['services'], 'No overview of services or clinics was found.', 'fail');
  },
  'COMP-82': inherit('NHSE-11'),
  'COMP-83': inherit('NHSE-24'),
  'COMP-84': inherit('NHSE-13'),
  'COMP-85': inherit('NHSE-42'),
  'COMP-86': mentions(/\bzero[ -]tolerance\b|\bpatients?['’]?s?['’]? (?:rights|responsibilit\w+|charter)\b|\brights and responsibilit\w+\b|\b(?:abus(?:e|ive)|violen(?:t|ce)|aggressive)\b.{0,80}\b(?:staff|patients?|behaviour|police|removed?|tolerat\w*)\b/i, ['policies'], 'Patient responsibilities or behaviour are covered', 'Nothing about patient responsibilities or abusive behaviour was found.'),
  'COMP-87': mentions(/\bwho (?:can|will|may|has access to)\b.{0,40}\b(?:information|records?|data)\b|\b(?:share|sharing|access|disclos)\w*\b.{0,60}\b(?:your|patient|personal) (?:information|data|records?|medical)\b|\bconfidentiality\b|\bprivacy (?:notice|policy)\b/i, ['privacy'], 'Use of patient information is explained', 'Nothing about who can see patient information was found.'),
  'COMP-88': (site) => {
    const board = /\bintegrated care board\b|\b[A-Z]{0,8}ICB\b/;
    const namesBoard = (text) => new RegExp(board.source, 'i').test(text);
    const named = site.says(site.contentPages, new RegExp(board.source, 'i'));
    const old = site.says(site.contentPages, /\bclinical commissioning group\b|\bCCG\b/);
    if (!named) {
      return old ? fail(`Only an old clinical commissioning group is named. CCGs closed in July 2022: ${quote(old.quote)}`, old.page)
        : missing(site, ['icb'], 'The integrated care board is not named.', 'fail');
    }
    const contact = site.contentPages.find((page) => (page.blocks || []).some((block, index, blocks) => namesBoard(block.text)
      && blocks.slice(Math.max(0, index - 2), index + 8).some((item) => (
        /@|\b[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}\b/.test(item.text) || hasPhoneNumber(item.text)
      ))));
    const stale = old ? ' An old CCG is also still mentioned.' : '';
    return contact ? pass(`The integrated care board is named with contact details.${stale}`, contact)
      : fail(`The integrated care board is named, but no contact details were found with it.${stale}`, named.page);
  },
  'COMP-89': (site) => {
    const said = site.says(site.contentPages, /\b(?:mean|average|net)\b.{0,30}\b(?:net )?(?:earnings|pay)\b|\bgp (?:net )?(?:earnings|pay)\b|\bearnings\b.{0,60}\bgps?\b/i);
    if (!said) return missing(site, ['earnings'], 'GP net earnings were not found.', 'fail');
    const years = /\b20\d\d\s?[/–-]\s?(?:20)?\d\d\b/;
    const year = years.exec(site.says([said.page], years)?.quote || '')?.[0];
    return pass(`GP net earnings are published. ${year ? `The page mentions ${year}: check it is the latest required year.` : 'No financial year was recognised, so check it is up to date.'}`, said.page);
  },
  'COMP-90': inherit('NHSE-45'),
  'COMP-91': mentions(/\b(?:access|view|see|read|look at)\w*\b.{0,50}\b(?:medical|health|gp|your|patient|coded|summary care) records?\b|\brecords? access\b/i, ['records'], 'Online access to medical records is explained', 'Nothing about seeing your medical record online was found.'),
  'COMP-92': (site) => {
    const { links, suppliers, broken } = onlineForms(site);
    if (broken.length) return fail(`The online form link is broken: ${quote(broken[0].label || broken[0].url, 80)}.`, { url: broken[0].url });
    if (links.length) return pass(`An online way to contact the practice was found${suppliers.length ? `: ${list(suppliers)}` : ''}.`, links[0].page);
    const form = site.topicPages('appointments').find(pageHasForm);
    return form ? pass('The appointments page has its own online form.', form)
      : missing(site, [], 'No online consultation tool was found.', 'fail');
  },
  'COMP-93': (site) => pass(`The website is working: ${count(site.pages.length, 'page')} opened.`, site.home, { provisional: false }),
  'COMP-94': inherit('NHSE-14'),
  'COMP-95': mentions(NOMINATE, [], 'Choosing a pharmacy is explained', 'Nothing about choosing a pharmacy was found.'),
  'COMP-96': inherit('NHSE-43'),
  'COMP-97': (site) => {
    const tool = (site.home.links || []).find(isOnlineForm);
    const health = site.links.some((link) => isNhsPage(link));
    const absent = [!tool && 'the online form is not linked from the homepage', !health && 'there are no links to nhs.uk health information'].filter(Boolean);
    return absent.length ? missing(site, [], `${capital(list(absent))}.`, 'fail')
      : pass(`The homepage links to the online form as ${quote(tool.label, 60)}, and the site links to nhs.uk.`, site.home);
  },
  'COMP-98': inherit('NHSE-26'),
  'COMP-99': () => notApplicable('NHS England sets no pass or fail test for this row.'),
  'COMP-100': () => notApplicable('NHS England sets no pass or fail test for this row.'),
  'COMP-101': (site) => {
    const page = site.topicPage('privacy');
    const privacy = page ? { page } : site.says(site.contentPages, PRIVACY_TEXT);
    const officer = site.says(site.contentPages, /\bdata protection officer\b|\bDPO\b/i);
    const cookies = site.pages.some((item) => item.overlays?.cookies) || site.says(site.contentPages, /\bcookies?\b/i)
      || site.links.some((link) => link.topics.includes('cookies'));
    const absent = [!privacy && 'a privacy notice', !officer && 'the name of the Data Protection Officer', !cookies && 'a cookie notice'].filter(Boolean);
    const unread = [(!privacy || !officer) && 'privacy', !cookies && 'cookies'].filter(Boolean);
    return absent.length ? missing(site, unread, `Not found: ${list(absent)}.`, 'fail')
      : pass('A privacy notice, the Data Protection Officer and a cookie notice were found.', officer.page);
  },
  'COMP-102': mentions(/\b(?:national data|type 1) opt[ -]?outs?\b|\bopt(?:ing)?[ -]?out\b.{0,60}\b(?:data|records?|information|research|planning)\b|\b(?:right to|your rights?)\b.{0,80}\b(?:information|data|records?|object|access|rectif)|\bhow we use your (?:information|data|medical|personal)/i, ['privacy'], 'Patients’ data rights are explained', 'Nothing about patients’ data rights was found.'),
  'COMP-103': mentions(PRIVACY_TEXT, ['privacy'], 'A privacy notice was found', 'No privacy notice was found.'),
  'COMP-104': (site, ratings) => {
    const friends = ['well', 'adequate'].includes(ratings['NHSE-41'].status);
    const group = site.links.find((link) => link.topics.includes('patient_group'))
      || site.says(site.contentPages, /\bpatient(?:s['’]?|['’]s)? (?:participation|reference) group\b|\bppg\b/i);
    const absent = [!friends && 'the Friends and Family Test', !group && 'a patient participation group'].filter(Boolean);
    return absent.length ? missing(site, [], `Not found: ${list(absent)}.`, 'fail')
      : pass('The Friends and Family Test and patient participation group are both covered.', group.page);
  },
};

// ---------------------------------------------------------------------------
// Requirements introduced since NHS England's tool was published
// ---------------------------------------------------------------------------

const YOUR_PRACTICE = /\byou[- ]and[- ]your[- ](?:general[- ]practice|gp)\b/i;
const ACCESS_MODES = Object.freeze([
  ['phone', /\b(?:phone|telephone|phone ?lines?|lines (?:are )?open)\b/i],
  ['online', /\bonline\b/i],
]);

const CONTRACT_RULES = {
  'CONTRACT-1': (site) => {
    const matches = (link) => YOUR_PRACTICE.test(link.label) || YOUR_PRACTICE.test(link.url);
    if ((site.home.links || []).some(matches)) return pass('The homepage links to “You and your general practice”.', site.home);
    const elsewhere = site.links.find(matches);
    if (elsewhere) return fail('It is linked from another page, but not from the homepage.', elsewhere.page);
    return missing(site, [], 'No link to “You and your general practice” was found on the homepage.', 'fail');
  },
  'CONTRACT-2': (site) => {
    const covered = ACCESS_MODES.map(([name, pattern]) => ({
      name,
      page: site.pages.find((page) => (
        (page.blocks || []).some((block) => block.region !== 'nav' && block.words <= 80 && pattern.test(block.text) && ANY_TIME.test(block.text))
        || (page.sections || []).some((section) => pattern.test(section.heading) && ANY_TIME.test(section.text))
      )),
    }));
    // General opening times are the times a patient can walk in.
    const absent = [...covered.filter((mode) => !mode.page).map((mode) => mode.name), !hoursPages(site).length && 'walk-in'].filter(Boolean);
    return absent.length ? missing(site, [], `No opening times were found for ${list(absent)} contact.`, 'fail')
      : pass('Times were found for phone, online and walk-in contact. Check they cover 8am to 6:30pm.', covered[0].page);
  },
  'CONTRACT-3': (site) => {
    const link = site.links.find(isNationalRegistration);
    return link ? pass(`The site links to the NHS registration service at ${hostOf(link.url)}.`, link.page)
      : missing(site, [], 'No link to the NHS “Register with a GP surgery” service was found.', 'fail');
  },
  'CONTRACT-4': (site) => {
    const limit = site.says(site.contentPages, /\b(?:online|form|requests?|submissions?)\b.{0,90}\b(?:capacity|limit(?:ed)?|closed?|closes|switched off|turned off|paused?|maximum)\b|\b(?:capacity|limit|maximum)\b.{0,60}\b(?:online|form|requests?)\b/i);
    return limit ? toCheck(`Check this wording, which may describe a cap: ${quote(limit.quote)}`, limit.page)
      : toCheck('No wording about limits was found, but only opening the form during the day can confirm it.', site.home);
  },
  'CONTRACT-5': (site) => {
    const pages = site.topicPages('registration');
    if (!pages.length) return missing(site, ['registration'], 'No registration page was found to check.', 'to_check');
    const proof = '(?:proof of (?:address|id|identity|residence)|photo(?:graphic)? id|identification|passport|utility bill|immigration status|id documents?)';
    const optional = site.says(pages, new RegExp(`(?:\\b(?:not|no|never|without|optional)\\b|n['’]t\\b).{0,60}\\b${proof}|${proof}.{0,60}\\b(?:not (?:required|needed|necessary|essential)|optional|is helpful)`, 'i'))
      || pages.map((page) => (page.blocks || []).find((block) => new RegExp(`\\b(?:do not|don['’]t) (?:need|have)\\b.{0,60}\\b${proof}`, 'i').test(block.text))
        && { page, quote: 'You do not need proof' }).find(Boolean);
    const demand = site.says(pages, new RegExp(`\\b(?:must|required?|need(?:ed)?|should|please) (?:to )?(?:\\w+ ){0,6}${proof}|${proof}.{0,40}\\b(?:is|are|will be) required\\b`, 'i'));
    if (demand && !optional) return fail(`The registration page appears to ask for proof: ${quote(demand.quote)}`, demand.page);
    return optional ? pass('The registration page says proof is optional or not required.', optional.page)
      : pass('No demand for ID or proof of address was found on the registration page.', pages[0]);
  },
};

// ---------------------------------------------------------------------------
// Links, safety and accessibility code
// ---------------------------------------------------------------------------

const isUrgentCheck = (check) => !/contracepti/i.test(check.label || '') && (check.kind === 'urgent' || /\b111\b/.test(`${check.label || ''} ${check.url || ''}`));
const isGone = (failure) => [404, 410].includes(failure.status);

function rateLinkChecks(checks, name, untested) {
  if (!checks.length) return untested;
  const broken = checks.filter((check) => checkState(check) === 'broken');
  const unknown = checks.filter((check) => checkState(check) === 'unknown').length;
  const blocked = unknown ? ` ${unknown} could not be tested automatically.` : '';
  if (broken.length) {
    const labels = unique(broken.map((check) => quote(check.label || check.url, 60))).slice(0, 3);
    return fail(`${count(broken.length, `${name} is`, `${name}s are`)} broken: ${list(labels)}.`, { url: broken[0].url });
  }
  if (unknown === checks.length) return toCheck(`${count(unknown, name)} could not be tested automatically. Open ${unknown === 1 ? 'it' : 'them'} yourself.`, { url: checks[0].url });
  return pass(`${count(checks.length - unknown, name)} opened.${blocked}`, { url: checks[0].url });
}

// Seasonal notices that name a year which has already passed.
function datedNotice(site, pages, year) {
  const pattern = /\b(?:christmas|easter|bank holidays?|flu|winter|autumn|spring|summer)\b.{0,60}\b(20\d\d)\b/i;
  for (const page of pages) {
    const block = site.mainBlocks(page).find((item) => !/\bnewsletters?\b|\bpdf\b/i.test(item.text) && Number(pattern.exec(item.text)?.[1] || year) < year - 1);
    if (block) return { page, quote: block.text };
  }
  return null;
}

const TECHNICAL_RULES = {
  'TECH-01': (site) => {
    const { checks, links } = onlineForms(site);
    return rateLinkChecks(checks, 'online form link', toCheck(links.length
      ? 'An online form was found on this website. Open it to check it works.'
      : 'No online form link was found to test.', links[0]?.page || site.home));
  },
  'TECH-02': (site) => rateLinkChecks(site.externalChecks.filter(isUrgentCheck), 'urgent care link', toCheck('No urgent care link to another website was found to test.', site.home)),
  'TECH-03': (site) => {
    const failures = site.crawl.failures || [];
    const gone = failures.filter(isGone).map((failure) => site.links.find((link) => link.url === failure.url)).filter(Boolean);
    if (gone.length) {
      const names = gone.slice(0, 3).map((link) => `${quote(link.label || link.url, 60)} on ${new URL(link.page.url).pathname}`);
      return fail(`${count(gone.length, 'link leads', 'links lead')} to a missing page: ${list(names)}.`, gone[0].page);
    }
    return pass(`${count(site.pages.length, 'page')} opened.${failures.length ? ` ${failures.length} more could not be read automatically.` : ''}`, site.home);
  },
  'TECH-04': (site) => rateLinkChecks(
    site.externalChecks.filter((check) => check.kind !== 'online_consultation' && !isUrgentCheck(check)),
    'other link', toCheck('No links to other websites were tested.', site.home),
  ),
  'TECH-05': (site) => {
    const invalid = site.pages.find((page) => page.technical?.tls && page.technical.tls.authorised === false);
    const insecure = site.pages.filter((page) => page.technical?.https === false);
    if (invalid) return fail('The security certificate is not valid.', invalid);
    return insecure.length ? fail(`${count(insecure.length, 'page')} opened without a secure connection.`, insecure[0])
      : pass('Every page opened over a secure connection.', site.home);
  },
  'TECH-06': (site, ratings, { inspectedAt }) => {
    const expiry = new Date(site.home.technical?.tls?.validTo || '');
    if (Number.isNaN(expiry.getTime())) return toCheck('The certificate’s expiry date could not be read.', site.home);
    const days = Math.max(0, Math.floor((expiry.getTime() - inspectedAt.getTime()) / 86_400_000));
    return (days >= CERTIFICATE_WARNING_DAYS ? pass : fail)(`The certificate has ${count(days, 'day')} left.`, site.home);
  },
  'TECH-07': (site) => {
    const insecure = site.links.filter((link) => link.url.startsWith('http:') && PATIENT_TASKS.has(link.kind) && !link.document);
    const addresses = unique(insecure.map((link) => link.url));
    return addresses.length ? fail(`${count(addresses.length, 'link to a patient task uses', 'links to patient tasks use')} http, for example ${addresses[0]}`, insecure[0].page)
      : pass('No link to a patient task uses an insecure address.', site.home);
  },
  'TECH-08': (site) => {
    const tested = site.pages.filter((page) => page.accessibility?.state === 'tested');
    if (!tested.length) return toCheck('The accessibility code checks could not run on these pages.', site.home);
    const serious = tested.flatMap((page) => (page.accessibility.violations || [])
      .filter((violation) => ['critical', 'serious'].includes(violation.impact)).map((violation) => ({ ...violation, page })));
    if (!serious.length) return pass(`No serious errors were found on the ${count(tested.length, 'page')} tested.`, tested[0]);
    const kinds = unique(serious.map((violation) => squash(violation.help || violation.id, 70)));
    return fail(`${count(kinds.length, 'kind')} of serious error on ${count(tested.length, 'page')} tested: ${list(kinds.slice(0, 3))}.`, serious[0].page);
  },
  'TECH-09': (site) => {
    const without = site.pages.filter((page) => !/width\s*=\s*device-width/i.test(page.viewport || ''));
    return without.length ? fail(`${count(without.length, 'page has', 'pages have')} no setting for phone screens.`, without[0])
      : pass(`All ${site.pages.length} pages are set up for phone screens.`, site.home);
  },
  'TECH-10': (site) => {
    const without = site.pages.filter((page) => !page.lang);
    return without.length ? fail(`${count(without.length, 'page does', 'pages do')} not state a language.`, without[0])
      : pass(`All ${site.pages.length} pages state their language.`, site.home);
  },
  'TECH-11': (site) => {
    const wrong = site.pages.filter((page) => page.h1Count !== 1);
    return wrong.length <= site.pages.length * 0.1
      ? pass(`${site.pages.length - wrong.length} of ${site.pages.length} pages have one main heading.`, site.home)
      : fail(`${wrong.length} of ${site.pages.length} pages have no main heading, or more than one.`, wrong[0]);
  },
  'TECH-12': (site) => {
    const vague = /^(?:click here|here|read more|more|more info(?:rmation)?|find out more|learn more|this (?:link|page)|link|view|see more|details|continue|go)[\s.…»>→]*$/i;
    const hits = site.links.filter((link) => link.region === 'main' && vague.test(link.label));
    if (hits.length <= Math.max(5, site.pages.length * 0.5)) {
      return pass(hits.length ? `Only ${count(hits.length, 'vague link was', 'vague links were')} found.` : 'No vague links were found.', hits[0]?.page || site.home);
    }
    return fail(`${hits.length} links on ${count(unique(hits.map((link) => link.page.url)).length, 'page')} have vague text such as ${quote(hits[0].label, 30)}.`, hits[0].page);
  },
  'TECH-13': (site) => {
    const documents = site.links.filter((link) => link.document);
    const total = unique(documents.map((link) => link.url)).length;
    return total > PLENTY_OF_DOCUMENTS ? fail(`${total} different PDF or Word documents are linked.`, documents[0].page)
      : pass(total ? `${count(total, 'document is', 'documents are')} linked.` : 'No linked documents were found.', site.home);
  },
  'TECH-14': mentions(/\binterpret(?:er|ers|ing)\b|\btranslat(?:ion|or|ors)\b.{0,40}\b(?:service|appointment|request|available|arrange)|\benglish is not your\b|\bsign language\b|\bBSL\b/i, ['interpreter'], 'Language support is mentioned', 'Nothing about interpreters was found.'),
  'TECH-15': (site) => {
    // These sentences are usually negative ("if you cannot get online, call
    // us"), so the blocks are read directly rather than through `says`.
    const pattern = /\b(?:you|your|patients?|people|anyone|those|who)\b.{0,30}\b(?:cannot|can['’]?t|can not|unable to|not able to|do not have|don['’]?t have|don['’]?t want|without|no access to|struggl\w+|difficult\w*)\b.{0,60}\b(?:online|internet|digital|the app|nhs app|website|smart ?phone|computer|(?:the|this|our|a) form)\b.{0,160}\b(?:call|phone|telephone|ring|reception|visit|help|assist|in person)/i;
    const assisted = /\b(?:reception|receptionists?|staff|team)\b.{0,40}\b(?:can|will|able to|happy to)\b.{0,30}\b(?:complete|fill in|fill out|go through)\b.{0,60}\b(?:for you|with you|on your behalf|over the phone)/i;
    for (const page of site.pages) {
      const block = (page.blocks || []).find((item) => pattern.test(item.text) || assisted.test(item.text));
      if (block) return pass(`Help for people who are not online is explained: ${quote((pattern.exec(block.text) || assisted.exec(block.text))[0])}`, page);
    }
    return missing(site, [], 'The site does not say what to do if you cannot use the online route.', 'fail');
  },
  'TECH-16': mentions(/\b999\b|\ba ?(?:&|and) ?e\b|\baccident and emergency\b/i, ['urgent'], 'Emergency advice is given', 'Nothing about 999 or A&E was found.'),
  'TECH-17': (site, ratings, { inspectedAt }) => {
    const pages = site.contentPages.filter((page) => !isDatedPage(site, page));
    const history = { except: /\b(?:replaced|previous(?:ly)?|former(?:ly)?|until|abolished|awards?|since 20\d\d)\b/i };
    const sign = site.says(pages, /\b[Cc]linical [Cc]ommissioning [Gg]roups?\b|\bCCGs?\b|\b[Pp]rimary [Cc]are [Tt]rusts?\b/, history)
      || site.says(pages, /\bsocial distanc\w+\b|\bcovid[ -]?19 (?:restrictions|lockdown)\b|\b(?:due to|during) (?:the )?(?:current )?(?:coronavirus|covid(?:[ -]?19)?)(?: pandemic| outbreak)?\b/i, history)
      || datedNotice(site, pages, inspectedAt.getFullYear());
    return sign ? fail(`Check whether this is still correct: ${quote(sign.quote)}`, sign.page)
      : pass('No obvious signs of out-of-date content were found.', site.home);
  },
};

// ---------------------------------------------------------------------------
// Optional extras, rows 106 to 115
// ---------------------------------------------------------------------------

const extra = (topic, pattern) => (site) => {
  const link = site.links.find((item) => linkTopics(item.label).includes(topic));
  if (link) return found(`There is a link called ${quote(link.label, 80)}.`, link.page);
  const said = site.says(site.contentPages, pattern);
  return said ? found(quote(said.quote), said.page) : missing(site, [], 'Not found on the pages checked.', 'not_found');
};

const ADVISORY_RULES = {
  'ADVISORY-106': extra('transport', /(?<!\b(?:private or|conventional) )\bpublic transport\b|\b(?:by|nearest) (?:bus(?:es)?|tram|train|tube)\b|\bbus(?:es)? (?:routes?|stops?|services?|numbers?|\d+)\b|\b(?:train|railway|tube|tram|underground) (?:station|stop)\b|\b(?:bike|bicycle|cycle) (?:racks?|parking|storage|routes?|paths?|lanes?)\b/i),
  'ADVISORY-107': extra('newsletter', /\b(?:our|practice|patients?'?|surgery|ppg|monthly|quarterly|latest) (?:\w+ )?news ?letters?\b/i),
  'ADVISORY-108': extra('useful_contacts', /\b(?:useful|helpful) (?:contacts|numbers|links)\b/i),
  'ADVISORY-109': extra('patient_group', /\bpatient(?:s['’]?|['’]s)? (?:participation|reference) group\b|\bppg\b/i),
  'ADVISORY-110': (site) => toCheck('Read the registration form to see whether it asks about online services and text messages.', site.topicPage('registration') || site.home),
  'ADVISORY-111': extra('self_referral', /(?<!\b(?:cannot|can't|can’t|can not|not|unable to) )\bself[ -]?refer/i),
  'ADVISORY-112': extra('pcn', /\bprimary care network\b|\bPCN\b/),
  'ADVISORY-113': extra('icb', /\bintegrated care (?:system|board|partnership)\b|\bICS\b|\bICB\b/),
  'ADVISORY-114': (site) => {
    const link = site.links.find((item) => isNhsPage(item));
    return link ? found(`The site links to ${link.url}`, link.page) : missing(site, [], 'No links to nhs.uk were found.', 'not_found');
  },
  'ADVISORY-115': (site) => {
    const host = hostOf(site.home.url);
    return /\.nhs\.uk$/i.test(host) ? found(`${host} is an nhs.uk address.`, site.home)
      : result('not_found', `${host} is not an nhs.uk address.`, site.home);
  },
};

// NHS England items come first because the compliance rows reuse their results.
const RULES = Object.freeze({
  ...NHSE_RULES, ...COMPLIANCE_RULES, ...CONTRACT_RULES, ...TECHNICAL_RULES, ...ADVISORY_RULES,
});
export const RULE_IDS = Object.freeze(Object.keys(RULES));

/** Rates every criterion and returns one finding for each, in rule-book order. */
export function runPracticeAccessAudit({ crawl, inspectedAt = new Date() } = {}) {
  const site = new SiteModel(crawl);
  const ratings = {};
  return CRITERIA.map((criterion) => {
    const rated = RULES[criterion.id](site, ratings, { inspectedAt });
    ratings[criterion.id] = rated;
    const settled = !['to_check', 'not_applicable'].includes(rated.status);
    return {
      id: criterion.id,
      version: RULE_SET_VERSION,
      checkName: criterion.title,
      category: criterion.category,
      section: criterion.section,
      status: rated.status,
      importance: criterion.importance,
      owner: criterion.owner,
      evidence: squash(rated.evidence, 420),
      pageUrl: rated.pageUrl,
      provisional: settled && (rated.provisional ?? criterion.method !== 'automatic'),
    };
  });
}
