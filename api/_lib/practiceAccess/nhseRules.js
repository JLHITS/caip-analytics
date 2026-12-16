import { hasPhoneNumber, readingGrade, squash } from './siteModel.js';
import { wordCount } from './pageStructure.js';
import { hostOf, linkTopics } from './topics.js';
import {
  DAY_FULL,
  DAY_SHORT,
  JARGON,
  NOMINATE,
  REQUIRED_CONTACT,
  RESPONSE_TIME,
  TIME_12,
  TIME_RANGE_TO,
  UPDATE_DETAILS,
  accessibilityStatement,
  adequate,
  bestContactPage,
  buildingAccess,
  capital,
  count,
  hoursPages,
  inadequate,
  isNationalRegistration,
  isNhsPage,
  isOnlineForm,
  isOnlineRoute,
  isPatientPortal,
  list,
  mentionsPhone,
  missing,
  onlineForms,
  pageHasForm,
  quote,
  rateContent,
  resultsPlaces,
  staffDetails,
  toCheck,
  unique,
  well,
} from './observations.js';

// NHS England items 1 to 50. The thresholds (60-word paragraphs, 20-word
// sentences, seven menu items, reading grades 5 and 7) are NHS England's.
const LONG_PARAGRAPH_WORDS = 60;
const SHORT_SENTENCE_WORDS = 20;
const MAX_MENU_ITEMS = 7;
const GOOD_GRADE = 5;
const HIGHEST_GRADE = 7;
// These two are CAIP's: NHS England says "long" and "very little" without a number.
const LONG_PAGE_WORDS = 900;
const MIN_PAGE_WORDS = 40;

const heading1 = (page) => (page.headings || []).find((heading) => heading.level === 1)?.text || '';

function rateFindability(site, topic) {
  const name = capital(topic);
  const inMenu = site.menuItem(topic, { topLevelOnly: true });
  const nested = !inMenu && site.menuItem(topic);
  const top = site.homeBodyLink(topic, { top: true });
  if (inMenu && top) return well(`${name} is in the main menu, and linked near the top of the homepage as ${quote(top.label, 60)}.`, site.home);
  if (inMenu) return adequate(`${name} is in the main menu, but not linked near the top of the homepage.`, site.home);
  if (top && nested) return adequate(`${name} is linked near the top of the homepage, but is inside a sub-menu.`, site.home);
  if (top) return adequate(`${name} is linked near the top of the homepage, but is not in the main menu${site.menu ? '' : ' (no menu could be read)'}.`, site.home);
  if (nested) return adequate(`${name} is only inside a sub-menu, and is not linked near the top of the homepage.`, site.home);
  const lower = site.homeLink(topic);
  return missing(site, [], lower
    ? `${name} is linked as ${quote(lower.label, 60)}, but not in the main menu or near the top of the homepage.`
    : `The homepage has no link to ${topic}.`);
}

function rateScannability(site, topic) {
  const page = site.topicPage(topic);
  if (!page) return missing(site, [topic], `No ${topic} page was found to check.`);
  const words = site.mainWords(page);
  if (words < MIN_PAGE_WORDS) return toCheck(`The ${topic} page has very little text of its own (${count(words, 'word')}).`, page);
  const headings = (page.sections || []).filter((section) => section.level > 1 && section.kind !== 'bold').length;
  const long = site.mainBlocks(page).filter((block) => block.words > LONG_PARAGRAPH_WORDS).map((block) => block.words);
  const clear = headings >= 2 && words / headings <= 200;
  const shape = `${count(headings, 'sub-heading')} across ${words} words`;
  const longText = `${count(long.length, 'paragraph')} over ${LONG_PARAGRAPH_WORDS} words (the longest is ${Math.max(0, ...long)})`;
  if (clear && !long.length) return well(`${shape}, and every paragraph is ${LONG_PARAGRAPH_WORDS} words or fewer.`, page);
  if (clear) return adequate(`${shape}, but there ${long.length === 1 ? 'is' : 'are'} ${longText}.`, page);
  if (!long.length) return adequate(`Paragraphs are short, but there are few headings: ${shape}.`, page);
  return inadequate(`There are few headings (${shape}) and ${longText}.`, page);
}

function rateAppointmentSection(site, { heading, wording, label }) {
  const pages = site.topicPages('appointments');
  const [section] = site.sections(pages, heading)
    .filter((item) => wordCount(item.text) >= 8 || item.links.length)
    .map((item) => ({
      ...item,
      phone: mentionsPhone(item.text),
      online: item.links.some((link) => isOnlineRoute(link) || link.topics.includes('appointments')),
    }))
    .sort((left, right) => Number(right.phone) + Number(right.online) - Number(left.phone) - Number(left.online));
  if (section?.phone && section.online) {
    return well(`The section ${quote(section.heading, 80)} gives an online link and a phone route.`, section.page);
  }
  if (section) {
    const lacking = [!section.online && 'an online link', !section.phone && 'a phone route'].filter(Boolean);
    return adequate(`The section ${quote(section.heading, 80)} does not have ${lacking.join(' or ')}.`, section.page);
  }
  const mention = site.says(pages, wording);
  if (mention) return adequate(`${capital(label)} is mentioned without its own heading: ${quote(mention.quote)}`, mention.page);
  const elsewhere = site.sections(site.pages, heading)[0] || site.says(site.contentPages, wording);
  if (elsewhere) return adequate(`${capital(label)} is covered, but not on an appointments page.`, elsewhere.page);
  return missing(site, pages.length ? [] : ['appointments'], `No information about ${label} was found.`);
}

function updateDetails(site) {
  const page = site.topicPage('update_details');
  return page ? { page } : site.says(site.contentPages, UPDATE_DETAILS);
}

export const NHSE_RULES = {
  'NHSE-01': (site) => {
    // Code for a pop-up does not prove that a patient sees one, so this is a hint
    // for the person checking, never a rating.
    const popup = site.pages.find((page) => page.overlays?.popup && !(page.forms || []).some((form) => form.passwordField));
    const cookies = site.pages.find((page) => page.overlays?.cookies);
    const widget = site.pages.find((page) => page.overlays?.widget);
    const notes = [
      popup && `The page code includes ${popup.overlays.popup}.`,
      cookies && `The site uses ${cookies.overlays.cookies}, which may cover the page until it is dismissed.`,
      widget && `The site loads ${widget.overlays.widget}, which may float over the page.`,
    ].filter(Boolean);
    return toCheck(notes.join(' ') || 'No pop-up code was recognised, but only opening the site can confirm it.', popup || cookies || widget || site.home);
  },

  'NHSE-02': (site) => rateFindability(site, 'appointments'),

  'NHSE-03': (site) => {
    const pages = site.topicPages('appointments', 4);
    const page = pages[0] || site.topicPage('appointments');
    if (!page) return missing(site, ['appointments'], 'No appointments page was found.');
    const title = heading1(page);
    const words = site.mainWords(page);
    const competing = pages.filter((item) => (
      /^(?:(?:book|make|booking|making|request|requesting|get|getting)(?: an?)? )?appointments?$/i.test(heading1(item))
    )).length;
    const online = site.bodyLinks(page, isOnlineRoute).length > 0 || pageHasForm(page);
    const problems = [
      !/\bappointment/i.test(title) && `its main heading is ${title ? quote(title, 60) : 'missing'}`,
      competing > 1 && `${competing} pages have almost the same title`,
      words > LONG_PAGE_WORDS && `it is long (${words} words)`,
      !online && 'it does not link to an online route',
    ].filter(Boolean);
    return problems.length
      ? adequate(`There is an appointments page, but ${list(problems)}.`, page)
      : well(`One page headed ${quote(title, 60)} covers appointments in ${words} words, with an online route.`, page);
  },

  'NHSE-04': (site) => rateScannability(site, 'appointments'),

  'NHSE-05': (site) => rateAppointmentSection(site, {
    heading: /^(?!.*\bnon[ -]?urgent).*(?:\burgent(?:ly)?\b|\bsame[ -]day\b|\bon the day\b|\bemergenc(?:y|ies)\b)/i,
    wording: /\b(?:urgent|same[ -]day|emergency)\b.{0,60}\b(?:appointments?|problem|help|care|need)\b/i,
    label: 'urgent, same-day help',
  }),

  'NHSE-06': (site) => rateAppointmentSection(site, {
    heading: /\broutine\b|\bnon[ -]?urgent\b|\bpre[ -]?book\w*\b|\bin advance\b|\bfollow[ -]?up appointment/i,
    wording: /\b(?:routine|non[ -]?urgent|pre[ -]?bookable)\b.{0,60}\b(?:appointments?|problems?|request|quer)|\b(?:book|appointments?)\b.{0,50}\b(?:in advance|weeks? ahead)\b/i,
    label: 'routine appointments',
  }),

  'NHSE-07': (site) => {
    const wording = /\b(?:cancel|change|rearrange|reschedul|amend)\w*\b.{0,70}\bappointments?\b|\bappointments?\b.{0,60}\b(?:cancel|rearrange|reschedul)\w*/i;
    const pages = unique([...site.topicPages('appointments'), ...site.topicPages('cancel_appointment', 3)]);
    const [section] = site.sections(pages, /\b(?:cancel|change|rearrange|reschedul|amend)/i);
    const onPage = section ? { page: section.page, quote: section.text || section.heading } : site.says(pages, wording);
    const place = onPage || site.says(site.contentPages, wording);
    if (!place) return missing(site, ['cancel_appointment'], 'Nothing about changing or cancelling an appointment was found.');
    if (!onPage) return adequate(`Cancelling is mentioned, but not on an appointments page: ${quote(place.quote)}`, place.page);
    const links = section ? section.links : site.bodyLinks(place.page, (link) => link.topics.includes('cancel_appointment'));
    const withoutPhone = links.some((link) => isOnlineRoute(link) || link.topics.includes('cancel_appointment'))
      || /\b(?:text|sms|online|nhs app|e-?mail|form)\b/i.test(place.quote);
    return withoutPhone
      ? well(`Patients are told how to change or cancel without phoning: ${quote(place.quote)}`, place.page)
      : adequate(`Changing or cancelling is explained, but no way to do it without phoning was found: ${quote(place.quote)}`, place.page);
  },

  'NHSE-08': (site) => {
    const { links, suppliers, broken } = onlineForms(site);
    const pages = site.topicPages('appointments');
    const ownForm = pages.find(pageHasForm);
    if (!links.length) {
      return ownForm ? well('The appointments page has its own online form.', ownForm)
        : missing(site, [], 'No online form for contacting the practice was found.');
    }
    if (broken.length) return inadequate(`An online form link is broken: ${quote(broken[0].label || broken[0].url, 80)}.`, { url: broken[0].url });
    const product = suppliers.length ? ` (${list(suppliers)})` : '';
    const within = pages.map((page) => ({ page, link: site.bodyLinks(page, isOnlineForm)[0] })).find((item) => item.link);
    if (!within && !ownForm) return adequate(`An online form${product} is linked as ${quote(links[0].label, 80)}, but not from within the appointments page.`, links[0].page);
    const place = within?.page || ownForm;
    const banner = site.pages.some((page) => /consult/i.test(page.overlays?.widget || ''));
    if (banner) return adequate(`The online form${product} is linked in the appointments text, but a supplier banner may also cover the page.`, place);
    return well(within
      ? `The online form${product} is linked within the appointments text as ${quote(within.link.label, 80)}.`
      : 'The appointments page has its own online form.', place);
  },

  'NHSE-09': (site) => {
    const { links } = onlineForms(site);
    if (!links.length) return missing(site, [], 'No link to an online form was found, so none is explained.');
    const labels = unique(links.map((link) => link.label)).filter((label) => !/^https?:/i.test(label));
    const jargon = labels.filter((label) => JARGON.test(label));
    const plain = labels.filter((label) => !JARGON.test(label) && wordCount(label) >= 2);
    const opened = links.filter((link) => link.sameSite).map((link) => site.pageFor(link.url)).filter(Boolean);
    const reply = site.says(unique([...site.topicPages('appointments'), ...site.topicPages('online_consultation'), ...opened]), RESPONSE_TIME);
    if (plain.length && !jargon.length && reply) {
      return well(`The form is called ${quote(plain[0], 60)}, and patients are told what happens next: ${quote(reply.quote)}`, reply.page);
    }
    const gaps = [
      jargon.length && `a link uses jargon or a supplier’s name (${quote(jargon[0], 60)})`,
      !jargon.length && !plain.length && 'the link does not say what the form is for',
      !reply && 'the site does not say when patients will hear back',
    ].filter(Boolean);
    return plain.length || reply
      ? adequate(`The online form is described, but ${list(gaps)}.`, links[0].page)
      : inadequate(`The online form is not explained: ${list(gaps)}.`, links[0].page);
  },

  'NHSE-10': (site) => {
    const pages = site.topicPages('appointments');
    const said = site.says(pages, /\bnhs app\b|\b(?:book|cancel|manage|view)\b.{0,50}\b(?:online|app)\b|\bonline (?:booking|appointments)\b/i);
    const link = pages.flatMap((page) => site.bodyLinks(page, (item) => isPatientPortal(item) || item.topics.includes('nhs_app')))[0];
    if (said && link) return well(`The appointments page covers this, with a link: ${quote(said.quote)}`, said.page);
    if (said) return adequate(`The NHS App or online booking is mentioned, without a link: ${quote(said.quote)}`, said.page);
    if (link) return adequate(`There is a link to ${quote(link.label, 60)}, but no explanation of what it can do.`, pages[0]);
    const elsewhere = site.says(site.contentPages, /\bnhs app\b/i);
    if (elsewhere) return adequate('The NHS App is described, but not on the appointments page.', elsewhere.page);
    return missing(site, pages.length ? [] : ['appointments'], 'The site does not say what the NHS App can do for appointments.');
  },

  'NHSE-11': (site) => {
    const pages = site.topicPages('appointments');
    const subject = /\b(?:home|house) ?(?:visit|call)/i;
    const [section] = site.sections(pages, subject);
    const said = section ? { page: section.page, quote: section.text || section.heading } : site.says(pages, subject);
    if (said) {
      const explained = /\b(?:housebound|too (?:ill|unwell)|unable to|cannot (?:get|come|attend|travel)|medical(?:ly)? (?:reason|unfit|condition)|before \d|by \d|call|phone|ring|request)\b/i.test(said.quote);
      return explained
        ? well(`The appointments page explains home visits: ${quote(said.quote)}`, said.page)
        : adequate(`Home visits are mentioned on the appointments page, without saying who qualifies or how to ask: ${quote(said.quote)}`, said.page);
    }
    const elsewhere = site.topicPage('home_visits') || site.says(site.contentPages, subject)?.page;
    if (elsewhere) return adequate('Home visits are covered, but not on the appointments page.', elsewhere);
    return missing(site, ['home_visits'], 'Nothing about home visits was found.');
  },

  'NHSE-12': (site) => rateFindability(site, 'prescriptions'),

  'NHSE-13': (site) => {
    const pages = site.topicPages('prescriptions');
    const ordering = site.says(pages.length ? pages : site.pages, /\b(?:order|request|get|collect|renew)\w*\b.{0,70}\b(?:repeats?|prescriptions?|medicines?|medications?)\b|\b(?:repeat )?prescriptions?\b.{0,60}\b(?:order|request)/i);
    if (!ordering) return missing(site, ['prescriptions'], 'No instructions for ordering a repeat prescription were found.');
    if (site.says(pages, NOMINATE)) return well('Ordering a repeat prescription and choosing a pharmacy are both explained.', ordering.page);
    return adequate(site.says(site.contentPages, NOMINATE)
      ? 'Ordering is explained, but choosing a pharmacy is covered on a different page.'
      : `Ordering is explained, but not how to choose a pharmacy: ${quote(ordering.quote)}`, ordering.page);
  },

  'NHSE-14': (site) => {
    const pages = site.topicPages('prescriptions');
    const places = pages.length ? pages : [site.home];
    const online = site.says(places, /\b(?:order|request|repeat|prescription|medic)\w*\b.{0,90}\b(?:online|nhs app|app|website|form)\b|\b(?:online|nhs app|app)\b.{0,90}\b(?:order|request|repeat|prescription|medic)/i);
    const links = places.flatMap((page) => site.bodyLinks(page, (link) => (
      isOnlineRoute(link) || /\border\b.{0,25}\b(?:online|prescription|medic|repeat)/i.test(link.label)
    )).map((link) => ({ ...link, page })));
    const form = places.find(pageHasForm);
    const portals = unique(links.filter(isPatientPortal).map((link) => hostOf(link.url).replace(/^www\./, '')));
    if (online && (links.length || form)) {
      return portals.length > 2
        ? adequate(`Ordering online is explained, but there are ${portals.length} different systems to choose from.`, online.page)
        : well(`Ordering online is explained, with ${links.length ? `a link called ${quote(links[0].label, 60)}` : 'a form on the page'}.`, online.page);
    }
    if (online) return adequate(`Ordering online is mentioned, but there is no link: ${quote(online.quote)}`, online.page);
    if (links.length || form) return adequate('There is a link or form to order online, but no instructions with it.', form || links[0].page);
    return missing(site, pages.length ? [] : ['prescriptions'], 'No way to order medicine online was found.');
  },

  'NHSE-15': (site) => {
    const wording = /\b(?:quer(?:y|ies)|questions?|advice|concerns?|worried|unsure)\b.{0,15}\b(?:about|on|regarding|with|relating to|concerning)\b.{0,30}\b(?:medicines?|medications?|prescriptions?|tablets?|medicines? management)\b|\b(?:medicines?|medications?|prescriptions?) (?:related )?(?:quer(?:y|ies)|questions?|concerns?|problems?)\b|\bpharmacists?\b.{0,60}\b(?:quer(?:y|ies)|questions?)\b/i;
    const pages = unique([...site.topicPages('prescriptions'), ...site.topicPages('pharmacy')]);
    const [section] = site.sections(pages, wording).filter((item) => wordCount(item.text) >= 5);
    const said = section ? { page: section.page, quote: squash(`${section.heading}: ${section.text}`) } : site.says(pages, wording);
    if (said) {
      return hasPhoneNumber(said.quote) || /\b(?:call|phone|e-?mail|contact|speak|talk|ask|answer|available|form|message|online|pharmacists?)\b/i.test(said.quote)
        ? well(`Patients are told how to ask about medicines: ${quote(said.quote)}`, said.page)
        : adequate(`Medicine questions are mentioned without a clear contact: ${quote(said.quote)}`, said.page);
    }
    const elsewhere = site.says(site.contentPages, wording);
    if (elsewhere) return adequate(`Medicine questions are mentioned, but not on the prescriptions page: ${quote(elsewhere.quote)}`, elsewhere.page);
    return missing(site, pages.length ? [] : ['prescriptions'], 'Nothing explains how to ask about medicines.');
  },

  'NHSE-16': (site) => {
    const finderText = /\bfind (?:a|your|the) (?:local |nearby |nearest )?(?:pharmac(?:y|ist)|chemist)\b|\b(?:local|nearest|nearby) pharmac(?:y|ies)\b/i;
    const helps = site.says(site.contentPages, /\bpharmac(?:y|ies|ists?)\b.{0,140}\b(?:advice|advise|treat|minor|conditions?|illness(?:es)?|ailments?|without (?:an? )?(?:appointment|seeing|prescription))\b|\bpharmacy first\b|\b(?:minor|common) (?:illness(?:es)?|ailments?|conditions?)\b.{0,80}\bpharmac/i);
    const finder = site.links.find((link) => (
      (isNhsPage(link, /pharmac/i) && /find|service-search|near/i.test(link.url)) || finderText.test(link.label)
    ));
    if (helps && finder) return well(`The site explains what pharmacies can help with, and links to a way to find one: ${quote(helps.quote)}`, helps.page);
    if (helps) return adequate(`The site explains what pharmacies can help with, but has no link to find one: ${quote(helps.quote)}`, helps.page);
    if (finder) return adequate('There is a link to find a pharmacy, but nothing about what pharmacists can help with.', finder.page);
    return missing(site, ['pharmacy'], 'Nothing about what pharmacies can help with was found.');
  },

  'NHSE-17': (site) => rateScannability(site, 'prescriptions'),

  'NHSE-18': (site) => {
    const top = site.homeBodyLink('test_results', { top: true });
    if (top) return well(`${quote(top.label, 60)} is linked near the top of the homepage.`, site.home);
    const lower = site.homeBodyLink('test_results');
    if (lower) return adequate(`${quote(lower.label, 60)} is linked, but only lower down the homepage.`, site.home);
    const other = site.homeLink('test_results');
    if (other) return adequate(`${quote(other.label, 60)} is linked, but only in the ${other.region === 'footer' ? 'footer' : 'menu'}.`, site.home);
    return missing(site, [], 'The homepage has no link to test results.');
  },

  'NHSE-19': (site) => {
    const places = resultsPlaces(site);
    if (!places.length) {
      const said = site.says(site.contentPages, /\bresults?\b.{0,120}\b(?:call|phone|telephone|ring|text|sms)\b|\b(?:call|phone|telephone|ring|text)\b.{0,120}\b(?:your|test|blood) results?\b/i);
      return said ? adequate(`Test results are mentioned, but have no page or section of their own: ${quote(said.quote)}`, said.page)
        : missing(site, ['test_results'], 'Nothing about getting test results was found.');
    }
    const phone = places.find((place) => mentionsPhone(place.text));
    const text = places.find((place) => /\btexts?\b|\bsms\b/i.test(place.text));
    if (phone && text) return well('Getting results by phone and by text message are both covered.', phone.page);
    if (phone) return adequate('Getting results by phone is covered, but not by text message.', phone.page);
    if (text) return adequate('Getting results by text message is covered, but not by phone.', text.page);
    return inadequate('There is information about test results, but it does not mention phone or text messages.', places[0].page);
  },

  'NHSE-20': (site) => {
    const places = resultsPlaces(site);
    if (!places.length) {
      const said = site.says(site.contentPages, /\b(?:see|view|check|access|get|find|request)\w*\b.{0,60}\b(?:your|test|blood) results?\b/i);
      return said ? adequate(`Seeing results is mentioned, but has no page or section of its own: ${quote(said.quote)}`, said.page)
        : missing(site, ['test_results'], 'Nothing about getting test results was found.');
    }
    const words = places.find((place) => /\b(?:nhs app|online|patient access|systm ?online|airmid|app)\b/i.test(place.text));
    const link = places.flatMap((place) => place.links.map((item) => ({ ...item, page: place.page })))
      .find((item) => isPatientPortal(item) || linkTopics(item.label).some((topic) => ['nhs_app', 'online_services'].includes(topic)));
    if (words && link) return well(`Seeing results online is explained, with a link called ${quote(link.label, 60)}.`, words.page);
    if (words) return adequate('Seeing results online is mentioned, but there is no link.', words.page);
    if (link) return adequate(`There is a link called ${quote(link.label, 60)}, but no explanation.`, link.page);
    return inadequate('The information about test results does not mention seeing them online.', places[0].page);
  },

  'NHSE-21': (site) => {
    const item = site.menuItem('contact', { topLevelOnly: true });
    if (item) return well(`${quote(item.label, 60)} is in the main menu.`, site.home);
    const nested = site.menuItem('contact');
    if (nested) return adequate(`${quote(nested.label, 60)} is inside a sub-menu.`, site.home);
    const link = site.homeLink('contact');
    if (link) return adequate(`${quote(link.label, 60)} is linked from the homepage, but is not in the main menu.`, site.home);
    const page = site.topicPage('contact');
    if (page) return adequate('There is a contact page, but it takes more than one click to reach.', page);
    return missing(site, ['contact'], 'No contact page was found from the menu or homepage.');
  },

  'NHSE-22': (site) => {
    const best = bestContactPage(site);
    if (!best) return missing(site, ['contact', 'opening_hours'], 'No contact page was found.');
    if (!best.absent.length) return well('One page has opening times, address, phone, out-of-hours, travel and building access details.', best.page);
    return REQUIRED_CONTACT.every((name) => best.facts[name])
      ? adequate(`The contact page has the required details, but nothing about ${list(best.absent)}.`, best.page)
      : inadequate(`The contact page does not have ${list(best.absent)}.`, best.page);
  },

  'NHSE-23': (site) => {
    const [first] = hoursPages(site);
    if (!first) return missing(site, ['opening_hours', 'contact'], 'No opening hours were found.');
    const text = first.lines.join('\n');
    const met = {
      'full day names': DAY_FULL.test(text) && !DAY_SHORT.test(text),
      'the word “to”': TIME_RANGE_TO.test(text),
      'the 12-hour clock': TIME_12.test(text) && !/\b(?:1[3-9]|2[0-3])[:.][0-5]\d\b/.test(text),
    };
    const yes = Object.keys(met).filter((name) => met[name]);
    const no = Object.keys(met).filter((name) => !met[name]);
    const example = quote(first.lines[0], 90);
    if (!no.length) return well(`Opening hours use full day names, “to” and the 12-hour clock: ${example}`, first.page);
    return yes.length
      ? adequate(`Opening hours use ${list(yes)}, but not ${list(no)}: ${example}`, first.page)
      : inadequate(`Opening hours do not use ${list(no)}: ${example}`, first.page);
  },

  'NHSE-24': (site) => {
    const covers = (page) => /\b111\b/.test(page?.text || '');
    const appointments = site.topicPages('appointments').find(covers);
    const contact = unique([...site.topicPages('contact'), ...site.topicPages('opening_hours')]).find(covers);
    if (appointments && contact) return well('NHS 111 is on both the appointments page and the contact page.', appointments);
    if (appointments) return adequate('NHS 111 is on the appointments page, but not the contact page.', appointments);
    if (contact) return adequate('NHS 111 is on the contact page, but not the appointments page.', contact);
    const other = site.pages.find(covers);
    if (other) return adequate('NHS 111 is mentioned, but not on the appointments or contact page.', other);
    return missing(site, ['urgent'], 'Nothing about NHS 111 or out-of-hours care was found.');
  },

  'NHSE-25': (site) => {
    const { names, page } = buildingAccess(site);
    if (names.length >= 4) return well(`The site covers ${list(names.slice(0, 6))}.`, page);
    if (names.length >= 2) return adequate(`The site covers ${list(names)}, but little else.`, page);
    if (names.length) return inadequate(`The only building access information found is about ${names[0]}.`, page);
    return missing(site, ['building_access'], 'Nothing about building access was found.');
  },

  'NHSE-26': (site) => {
    const { page, absent } = accessibilityStatement(site);
    if (!page) {
      const elsewhere = site.links.find((link) => !link.sameSite && /\baccessibility\b/i.test(link.label) && !/\bw3\.org$/i.test(hostOf(link.url)));
      return elsewhere
        ? adequate(`The accessibility statement is on another website (${hostOf(elsewhere.url).replace(/^www\./, '')}). Check that it describes this practice’s own site.`, { url: elsewhere.url })
        : missing(site, ['accessibility'], 'No accessibility statement was found.');
    }
    const linked = Boolean(site.homeLink('accessibility'));
    if (absent.length <= 1 && linked) return well(`The accessibility statement covers ${absent.length ? `everything except ${absent[0]}` : 'all the main points'}.`, page);
    const gaps = [absent.length > 0 && `it does not cover ${list(absent)}`, !linked && 'it is not linked from the homepage'].filter(Boolean);
    return adequate(`There is an accessibility statement, but ${list(gaps)}.`, page);
  },

  'NHSE-27': (site) => {
    const { nhsLogo, nhsColours } = site.home.design || {};
    if (nhsLogo && nhsColours) return well('The NHS logo and NHS colours were found in the page code.', site.home);
    if (nhsLogo) return adequate('The NHS logo was found, but NHS colours were not recognised in the page code.', site.home);
    if (nhsColours) return adequate('NHS colours or components are used, but the NHS logo was not found in the header.', site.home);
    return toCheck('Neither the NHS logo nor NHS colours were recognised in the page code.', site.home);
  },

  'NHSE-28': (site) => {
    const components = unique(site.pages.flatMap((page) => page.design?.components || []));
    if (components.length >= 5) return well(`${components.length} kinds of NHS component are used, including ${list(components.slice(0, 4))}.`, site.home);
    if (components.length) return adequate(`A few NHS components are used: ${list(components)}.`, site.home);
    return missing(site, [], 'No NHS design system components were found in the page code.');
  },

  'NHSE-29': (site) => {
    const items = site.topMenuItems();
    if (!items.length) return toCheck('No main menu could be read from the page code.', site.home);
    const has = {
      home: items.some((item) => /^home\b/i.test(item.label)) || site.home.logoLinksHome,
      appointments: Boolean(site.menuItem('appointments', { topLevelOnly: true })),
      prescriptions: Boolean(site.menuItem('prescriptions', { topLevelOnly: true })),
    };
    const absent = Object.keys(has).filter((name) => !has[name]);
    const contents = `It has ${count(items.length, 'item')}: ${list(items.slice(0, 10).map((item) => squash(item.label, 30)))}${items.length > 10 ? ' and more' : ''}.`;
    const short = items.length <= MAX_MENU_ITEMS;
    if (short && !absent.length) return well(`The menu is short and covers the main tasks. ${contents}`, site.home);
    if (!absent.length) return adequate(`The menu has more than ${MAX_MENU_ITEMS} items. ${contents}`, site.home);
    if (short && absent.length === 1) return adequate(`The menu does not include ${absent[0]}. ${contents}`, site.home);
    return inadequate(`The menu does not include ${list(absent)}. ${contents}`, site.home);
  },

  'NHSE-30': (site) => {
    const button = site.home.menuButton;
    if (!button?.present) return toCheck('No separate phone menu button was recognised. Check the site on a phone.', site.home);
    return toCheck(button.worded
      ? 'The menu button includes the word “Menu”. Check it is visible on a phone.'
      : 'A menu button was found without the word “Menu”, so it may be only an icon.', site.home);
  },

  'NHSE-31': (site) => {
    const linked = site.pages.filter((page) => page.logoLinksHome).length;
    const share = `The name or logo links home on ${linked} of ${site.pages.length} pages.`;
    if (linked && linked >= site.pages.length * 0.9) return well(share, site.home);
    if (linked) return adequate(share, site.home);
    return missing(site, [], 'No link from the practice name or logo to the homepage was found.');
  },

  'NHSE-32': (site) => {
    const { present, open } = site.home.search || {};
    if (present && open) return well('A search box was found on the homepage. Check it is also open on a phone.', site.home);
    if (present) return adequate('A search box was found, but it appears to stay hidden until something is selected.', site.home);
    return missing(site, [], 'No search box was found.');
  },

  'NHSE-33': (site) => (site.home.search?.present
    ? toCheck('Try the five searches listed under “How to check”.', site.home)
    : missing(site, [], 'There is no search box to test.')),

  'NHSE-34': (site) => {
    const pages = ['appointments', 'prescriptions'].map((name) => ({ name, page: site.topicPage(name) }));
    const measured = pages.filter((item) => item.page)
      .map((item) => ({ ...item, score: readingGrade(site.mainBlocks(item.page)) })).filter((item) => item.score);
    if (!measured.length) return toCheck('Neither page had enough full sentences to measure.', pages.find((item) => item.page)?.page || site.home);
    const worst = measured.reduce((left, right) => (right.score.grade > left.score.grade ? right : left));
    const text = `The ${list(measured.map((item) => `${item.name} page is grade ${item.score.grade}`))}.`;
    if (worst.score.grade > HIGHEST_GRADE) return inadequate(text, worst.page);
    if (measured.length < 2) return toCheck(`${text} The other page could not be measured.`, worst.page);
    return worst.score.grade <= GOOD_GRADE ? well(text, worst.page) : adequate(text, worst.page);
  },

  'NHSE-35': (site) => {
    const blocks = site.mainBlocks(site.home);
    if (!blocks.length) return toCheck('No homepage text could be read.', site.home);
    const longest = blocks.reduce((left, right) => (right.words > left.words ? right : left));
    if (longest.words <= SHORT_SENTENCE_WORDS) return well(`The longest text on the homepage is ${longest.words} words.`, site.home);
    const example = quote(longest.text, 100);
    if (longest.words <= LONG_PARAGRAPH_WORDS) return adequate(`The longest paragraph on the homepage is ${longest.words} words: ${example}`, site.home);
    const total = blocks.filter((block) => block.words > LONG_PARAGRAPH_WORDS).length;
    return inadequate(`${count(total, 'homepage paragraph is', 'homepage paragraphs are')} over ${LONG_PARAGRAPH_WORDS} words. The longest is ${longest.words}: ${example}`, site.home);
  },

  'NHSE-36': (site) => {
    const tasks = [
      ['appointments', 'appointments'], ['prescriptions', 'prescriptions'], ['fit_notes', 'fit notes'],
      ['test_results', 'test results'], ['registration', 'joining'],
    ];
    const names = (items) => list(items.map(([, name]) => name));
    const absent = tasks.filter(([topic]) => !site.homeLink(topic));
    const lower = tasks.filter(([topic]) => !site.homeBodyLink(topic, { top: true }));
    if (absent.length) return missing(site, [], `The homepage links to ${tasks.length - absent.length} of the five tasks. Missing: ${names(absent)}.`);
    return lower.length
      ? adequate(`All five tasks are linked, but these are not near the top of the homepage: ${names(lower)}.`, site.home)
      : well('All five tasks are linked near the top of the homepage.', site.home);
  },

  'NHSE-37': (site) => {
    const link = site.homeBodyLink('registration');
    if (link) return well(`${quote(link.label, 60)} is linked on the homepage.`, site.home);
    const other = site.homeLink('registration');
    if (other) return adequate(`${quote(other.label, 60)} is linked, but only in the ${other.region === 'footer' ? 'footer' : 'menu'}.`, site.home);
    return missing(site, ['registration'], 'The homepage has no link about joining the practice.');
  },

  'NHSE-38': (site) => {
    const pages = site.topicPages('registration');
    const places = pages.length ? pages : [site.home];
    const national = site.links.find(isNationalRegistration);
    if (national) return well('Registration links to the NHS online registration service.', national.page);
    const inBody = (test) => places.flatMap((page) => site.bodyLinks(page, test).map((link) => ({ ...link, page })))[0];
    const online = inBody((link) => !link.document && !link.topics.includes('nhs_app')
      && /\bregist\w*\b.{0,30}\b(?:online|form|now|here)\b|\bonline\b.{0,20}\bregist|\bstart\b.{0,20}\bregist/i.test(link.label));
    const form = pages.find(pageHasForm);
    const steps = site.says(places, /\b(?:to|how to|can|you|please|need|complete|fill)\b.{0,60}\bregist|\bregist\w*\b.{0,80}\b(?:form|online|complete|visit|reception|steps?)\b/i);
    if (steps && (online || form)) return well(`Registration can be completed online${online ? ` through ${quote(online.label, 60)}` : ''}.`, online?.page || form);
    const download = inBody((link) => link.document);
    if (steps && download) return adequate(`Registration is explained, but the form is a download: ${quote(download.label, 60)}.`, download.page);
    if (steps) return inadequate(`Registration is mentioned, but no form was found: ${quote(steps.quote)}`, steps.page);
    return missing(site, ['registration'], 'No instructions for joining the practice were found.');
  },

  'NHSE-39': (site) => {
    const page = site.topicPage('practice_area');
    const area = page ? { page } : site.says(site.contentPages, /\b(?:catchment|practice (?:area|boundary)|boundary map|area (?:that )?we cover|live (?:within|in|inside) (?:our|the) (?:practice )?(?:area|boundary|catchment))\b/i);
    const checkerText = /\bpostcode\b.{0,60}\b(?:check|search|enter|lookup|find|see if|whether)\b|\b(?:check|enter|type|search)\b.{0,60}\bpostcode\b/i;
    const checker = site.says(site.contentPages, checkerText) || site.links.find((link) => checkerText.test(link.label));
    if (area && checker) return well('The practice area is described, with a way to check a postcode.', area.page);
    if (area) return adequate('The practice area is described, but there is no postcode check.', area.page);
    if (checker) return adequate('There is a postcode check, but no map or description of the practice area.', checker.page);
    return missing(site, ['practice_area'], 'Nothing about the practice area was found.');
  },

  'NHSE-40': (site) => rateContent(site, {
    topics: ['proxy'],
    pages: site.topicPages('proxy'),
    info: /\bproxy\b|\bservices on behalf of (?:someone|others|another)\b|\bon (?:their|someone(?: else)?['’]?s?|another person['’]?s?) behalf\b|\bmanage\w* (?:health )?services for (?:someone|others|another)\b|\baccess\b.{0,40}\b(?:for|to) (?:your |a )?(?:child|children|someone else|relative)\b|\b(?:request|appointment|contact|form|apply|ask|fill|complete|book)\w*\b.{0,50}\b(?:for|on behalf of) (?:someone else|somebody else|another person|a (?:child|relative|family member|friend))\b/i,
    action: (page) => pageHasForm(page)
      || site.bodyLinks(page, (link) => link.topics.includes('proxy') || link.document || isPatientPortal(link)).length > 0,
    lacking: 'there is no form or link',
    name: 'acting for someone else',
  }),

  'NHSE-41': (site) => {
    const link = site.links.find((item) => item.topics.includes('friends_family'));
    const said = site.says(site.contentPages, /\bfriends?(?: ?(?:and|&) ?|[ -])family\b|\bfamily ?(?:and|&) ?friends (?:test|survey|feedback)\b|\bfft\b/i);
    if (!link && !said) return missing(site, ['friends_family'], 'Nothing about the Friends and Family Test was found.');
    const resultsText = /\b(?:friends?(?: and | & )family|fft)\b.{0,80}\bresults?\b|\b\d{1,3}(?:\.\d+)?\s?%.{0,60}\b(?:recommend|very good|good|positive|likely)\b/i;
    const results = site.says(site.contentPages, resultsText) || site.links.find((item) => resultsText.test(item.label));
    const linked = Boolean(site.homeLink('friends_family'));
    const place = link?.page || said.page;
    if (linked && results) return well('The Friends and Family Test is linked from the homepage, and results are published.', results.page);
    const gaps = [!linked && 'it is not linked from the homepage', !results && 'no results were found'].filter(Boolean);
    return adequate(`The Friends and Family Test is on the site, but ${list(gaps)}.`, place);
  },

  'NHSE-42': (site) => rateContent(site, {
    topics: ['complaints'],
    pages: site.topicPages('complaints'),
    info: /\bcomplain(?:t|ts|ing)?\b/i,
    action: (page, places) => {
      const steps = site.says(places, /\b(?:acknowledge|investigat|respond|reply|response)\w*\b.{0,80}\b(?:days?|weeks?|months?|complain)|\bombudsman\b|\bwithin \w+ (?:working )?(?:days?|weeks?)\b/i);
      const route = pageHasForm(page) || /\b[\w.+-]+@[\w-]+\.[\w.]+\b/.test(page.text || '')
        || site.bodyLinks(page, (link) => link.document || link.topics.includes('complaints')).length > 0;
      return Boolean(steps && route);
    },
    lacking: 'the steps, or a way to send a complaint, are missing',
    name: 'how to complain',
  }),

  'NHSE-43': (site) => {
    const pages = site.topicPages('fit_notes');
    const wording = /\b(?:sick|fit)[ -]?(?:notes?|certificates?)\b|\bself[ -]?certif\w*\b|\bmed ?3\b/i;
    const said = site.says(pages, wording) || site.says(site.contentPages, wording);
    if (!said) return missing(site, ['fit_notes'], 'Nothing about fit notes was found.');
    const places = pages.length ? pages : [said.page];
    const online = places.some((page) => pageHasForm(page)
      || site.bodyLinks(page, (link) => isOnlineRoute(link) || link.topics.includes('fit_notes')).length > 0);
    const gaps = [
      !site.homeLink('fit_notes') && 'they are not linked from the homepage',
      !site.says(places, /\b(?:7|seven) (?:calendar )?days?\b|\bself[ -]?certif/i) && 'the site does not say when a note is needed',
      !online && 'there is no online request',
    ].filter(Boolean);
    return gaps.length
      ? adequate(`Fit notes are covered, but ${list(gaps)}.`, said.page)
      : well('Fit notes are linked from the homepage, explained, and can be requested online.', said.page);
  },

  'NHSE-44': (site) => {
    const said = updateDetails(site);
    if (!said) return missing(site, ['update_details'], 'Nothing about updating your details was found.');
    const form = pageHasForm(said.page)
      || site.bodyLinks(said.page, (link) => link.document || isOnlineRoute(link) || link.topics.includes('update_details')).length > 0;
    return form
      ? well('There is information about updating details, with a form or link.', said.page)
      : adequate(`Updating details is mentioned, but there is no form${said.quote ? `: ${quote(said.quote)}` : '.'}`, said.page);
  },

  'NHSE-45': (site) => {
    const said = updateDetails(site);
    if (!said) return missing(site, ['update_details'], 'No way to update your details was found.');
    const online = pageHasForm(said.page)
      || site.bodyLinks(said.page, (link) => isOnlineRoute(link) || (link.topics.includes('update_details') && !link.document)).length > 0;
    return online
      ? well('Details can be updated through an online form or link.', said.page)
      : adequate('Updating details is explained, but no online form was found.', said.page);
  },

  'NHSE-46': (site) => {
    const flu = site.says(site.contentPages, /\b(?:flu|influenza)\b.{0,60}\b(?:vaccin|jab|clinic|immuni)\w*|\b(?:vaccin|jab|immuni)\w*\b.{0,60}\b(?:flu|influenza)\b/i);
    const covid = site.says(site.contentPages, /\b(?:covid|coronavirus)\S*.{0,60}\b(?:vaccin|jab|booster|immuni)\w*|\b(?:vaccin|jab|immuni)\w*\b.{0,60}\b(?:covid|coronavirus)/i);
    const link = site.links.find((item) => isNhsPage(item, /vaccin|flu|covid/i));
    if (flu && covid && link) return well('Flu and COVID-19 vaccinations are covered, with a link to nhs.uk.', flu.page);
    if (flu && covid) return adequate('Flu and COVID-19 vaccinations are covered, but there is no link to nhs.uk.', flu.page);
    if (flu) return adequate(`Flu vaccination is covered, but not COVID-19: ${quote(flu.quote)}`, flu.page);
    if (covid) return adequate(`COVID-19 vaccination is covered, but not flu: ${quote(covid.quote)}`, covid.page);
    return missing(site, ['vaccinations'], 'Nothing about flu or COVID-19 vaccinations was found.');
  },

  'NHSE-47': (site) => {
    const staff = staffDetails(site);
    if (!staff.page || staff.names < 2) return missing(site, ['staff'], 'No list of named staff was found.');
    const named = `About ${staff.names} staff are named`;
    if (staff.qualifications && staff.gender) return well(`${named}, with qualifications and gender.`, staff.page);
    if (staff.qualifications) return adequate(`${named} with qualifications, but not gender.`, staff.page);
    if (staff.gender) return adequate(`${named} with gender, but not qualifications.`, staff.page);
    return inadequate(`${named}, without qualifications or gender.`, staff.page);
  },

  'NHSE-48': (site) => {
    const wording = /\b(?:named|accountable|allocated|usual)(?:,? (?:accountable|named))? (?:gps?|doctors?|general practitioner)\b/i;
    const near = site.says(unique([...site.topicPages('staff'), ...site.topicPages('registration'), ...site.topicPages('named_gp')]), wording);
    const said = near || site.says(site.contentPages, wording);
    if (!said) return missing(site, ['named_gp'], 'Nothing about named or accountable GPs was found.');
    const preference = site.says([said.page], /\b(?:prefer\w*|choose|choice|particular|specific|different|change)\b.{0,80}\b(?:gps?|doctors?)\b|\b(?:gps?|doctors?)\b.{0,80}\b(?:prefer\w*|choice|of your choosing)\b/i);
    if (near && preference) return well(`Named GPs and patient choice are explained: ${quote(said.quote)}`, said.page);
    return adequate(preference
      ? `Named GPs are explained, but not on the staff or registration page: ${quote(said.quote)}`
      : `Named GPs are mentioned, but not how to ask for a particular GP: ${quote(said.quote)}`, said.page);
  },

  'NHSE-49': (site) => {
    const link = site.links.find((item) => /find[- ]?(?:your|my)?[- ]?nhs[- ]?number|nhs-number/i.test(`${item.url} ${item.label}`));
    if (link) return well(`The site links to help with finding an NHS number: ${quote(link.label, 60)}.`, link.page);
    const said = site.says(site.contentPages, /\b(?:find|finding|don['’]?t know|do not know|what is|where)\b.{0,40}\bnhs number\b/i);
    if (said) return adequate(`Finding an NHS number is mentioned without a link: ${quote(said.quote)}`, said.page);
    return missing(site, ['nhs_number'], 'Nothing about finding your NHS number was found.');
  },

  'NHSE-50': (site) => {
    const health = site.links.find((link) => isNhsPage(link, /^\/(?:conditions|health-a-to-z|symptoms)\/?$/i));
    const medicines = site.links.find((link) => isNhsPage(link, /^\/medicines\/?$/i));
    if (health && medicines) return well('The site links to both the Health A to Z and the Medicines A to Z.', health.page);
    if (health) return adequate('The site links to the Health A to Z, but not the Medicines A to Z.', health.page);
    if (medicines) return adequate('The site links to the Medicines A to Z, but not the Health A to Z.', medicines.page);
    const topics = site.links.filter((link) => isNhsPage(link, /^\/(?:conditions|medicines|symptoms|live-well|pregnancy|mental-health|vaccinations|tests-and-treatments|nhs-services)\b/i));
    const pages = unique(topics.map((link) => link.url)).length;
    if (pages) return adequate(`The site links to ${count(pages, 'nhs.uk page')}, but not the full A to Z lists.`, topics[0].page);
    return missing(site, [], 'No links to nhs.uk health or medicines information were found.');
  },
};
