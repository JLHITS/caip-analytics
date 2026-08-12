import { CATEGORY_DEFINITIONS, CORE_HOURS, RULE_SET_VERSION } from './constants.js';

const CATEGORY_LABELS = Object.fromEntries(CATEGORY_DEFINITIONS.map((category) => [category.id, category.label]));
const clean = (value, max = 500) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function finding(id, checkName, category, status, importance, {
  evidence,
  pageUrl = null,
  explanation,
  action,
  manual = false,
} = {}) {
  return {
    id,
    version: RULE_SET_VERSION,
    checkName,
    category,
    categoryLabel: CATEGORY_LABELS[category],
    status,
    importance,
    evidence: clean(evidence || 'No machine-readable evidence was available.'),
    pageUrl,
    explanation: clean(explanation || ''),
    recommendedAction: clean(action || ''),
    manualVerificationRequired: manual || ['manual_review', 'unable_to_test'].includes(status),
  };
}

export function detectContradictoryOpeningTimes(pages) {
  const byDay = new Map();
  const dayPattern = /\b(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i;
  const timePattern = /\b(?:[01]?\d|2[0-3])[:.]\d{2}\b|\b(?:1[0-2]|0?[1-9])(?:[:.]\d{2})?\s*(?:am|pm)\b/gi;
  const normalizeTime = (raw) => {
    const match = String(raw).trim().toLowerCase().replace('.', ':')
      .match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
    if (!match) return null;
    let hour = Number(match[1]);
    const minute = Number(match[2] || 0);
    if (minute > 59 || hour > 23) return null;
    if (match[3]) {
      if (hour > 12) return null;
      if (hour === 12) hour = 0;
      if (match[3] === 'pm') hour += 12;
    }
    return hour * 60 + minute;
  };
  for (const page of pages) {
    for (const snippet of page.openingTimeSnippets || []) {
      const day = snippet.match(dayPattern)?.[1]?.slice(0, 3).toLowerCase();
      const times = (snippet.match(timePattern) || []).map(normalizeTime).filter(Number.isFinite);
      if (!day || times.length < 2) continue;
      const signature = times.join('-');
      const existing = byDay.get(day) || new Map();
      const pageSignatures = existing.get(page.url) || new Set();
      pageSignatures.add(signature);
      existing.set(page.url, pageSignatures);
      byDay.set(day, existing);
    }
  }
  for (const [day, pagesForDay] of byDay) {
    const entries = [...pagesForDay.entries()];
    for (let leftIndex = 0; leftIndex < entries.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < entries.length; rightIndex += 1) {
        const [leftUrl, leftSignatures] = entries[leftIndex];
        const [rightUrl, rightSignatures] = entries[rightIndex];
        const sharesSchedule = [...leftSignatures].some((signature) => rightSignatures.has(signature));
        if (!sharesSchedule) return { contradictory: true, day, urls: [leftUrl, rightUrl] };
      }
    }
  }
  return { contradictory: false, day: null, urls: [] };
}

const pageWithSignal = (pages, signal) => pages.find((page) => page.signals?.[signal]);
const pagesWithSignal = (pages, signal) => pages.filter((page) => page.signals?.[signal]);
const allText = (pages) => pages.map((page) => page.textLower || '').join(' ').slice(0, 500_000);
const firstEvidence = (page, signal, fallback) => page?.snippets?.[signal]?.[0] || fallback;
const clickEvidence = (page) => page ? ` Estimated ${Number(page.crawlDepth || 0)} click(s) from the homepage.` : '';

function statusForPresence(value, absent = 'manual_review') {
  return value ? 'good' : absent;
}

const externalState = (check) => {
  if (check?.state === 'reachable' || check?.reachable === true) return 'reachable';
  if (check?.state === 'unreachable' || (check?.state == null && check?.reachable === false)) return 'unreachable';
  return 'indeterminate';
};

const externalBreakdown = (checks) => ({
  reachable: checks.filter((check) => externalState(check) === 'reachable'),
  unreachable: checks.filter((check) => externalState(check) === 'unreachable'),
  indeterminate: checks.filter((check) => externalState(check) === 'indeterminate'),
});

function externalFindingStatus(checks, brokenStatus, { none = 'manual_review' } = {}) {
  if (!checks.length) return none;
  const states = externalBreakdown(checks);
  if (states.unreachable.length) return brokenStatus;
  if (states.indeterminate.length) return 'manual_review';
  return 'good';
}

export function runPracticeAccessAudit({ crawl, validation, inspectedAt = new Date() } = {}) {
  const pages = crawl?.pages || [];
  const root = pages[0] || {};
  const text = allText(pages);
  const findings = [];
  const find = (signal) => pageWithSignal(pages, signal);
  const language = find('languageHelp');
  const digitalHelp = find('digitalHelp');

  const identityPage = pages.find((page) => page.postcodes?.length && page.phones?.length);
  findings.push(finding('PAI-IDENTITY-001', 'Practice identity verified against ODS', 'identity_trust', 'good', 'high', {
    evidence: `${validation?.label || 'Validated'}: ${(validation?.evidence || []).join(' ')}`,
    pageUrl: root.url,
    explanation: 'Patients should be able to distinguish the intended NHS GP practice from unrelated websites.',
  }));
  findings.push(finding('PAI-IDENTITY-002', 'Contact details and location are visible', 'identity_trust', identityPage ? 'good' : 'manual_review', 'high', {
    evidence: identityPage ? `A telephone number and postcode were found on ${identityPage.url}.` : 'No inspected page exposed both a telephone number and postcode.',
    pageUrl: identityPage?.url || root.url,
    explanation: 'Clear contact details help patients choose a route and confirm they have reached the right practice.',
    action: 'Publish the practice address, postcode and a usable telephone number together on a prominent contact page.',
  }));
  const privacy = find('privacy');
  findings.push(finding('PAI-IDENTITY-003', 'Privacy information is signposted', 'identity_trust', statusForPresence(privacy), 'medium', {
    evidence: firstEvidence(privacy, 'privacy', 'No privacy notice wording was found on the inspected pages.'),
    pageUrl: privacy?.url || root.url,
    explanation: 'Patients need to understand how their personal and health information is handled.',
    action: 'Add a clearly labelled privacy notice link in the main navigation or footer.',
  }));

  const accessSignals = ['telephone', 'reception', 'walkIn', 'onlineConsultation', 'nhsApp'];
  const availableRoutes = accessSignals.filter((signal) => find(signal));
  findings.push(finding('PAI-ROUTES-001', 'Choice of access routes is explained', 'access_routes',
    availableRoutes.length >= 2 ? 'good' : 'manual_review', 'high', {
      evidence: availableRoutes.length ? `Detected routes: ${availableRoutes.join(', ')}.` : 'No clear patient contact routes were detected.',
      pageUrl: root.url,
      explanation: 'Patients have different needs and should not be forced into a single digital route.',
      action: 'Explain how to contact the practice online, by telephone and in person, including when each route is suitable.',
    }));
  const appointments = find('appointments');
  findings.push(finding('PAI-ROUTES-002', 'Appointment instructions are easy to find', 'access_routes', statusForPresence(appointments), 'high', {
    evidence: firstEvidence(appointments, 'appointments', 'No clear appointment instructions were detected.'),
    pageUrl: appointments?.url || root.url,
    explanation: 'A patient should quickly understand how to request, change or cancel an appointment.',
    action: 'Add a prominent appointment page with clear steps for each available contact route.',
  }));
  const phone = find('telephone');
  findings.push(finding('PAI-ROUTES-003', 'Non-digital contact remains available', 'access_routes', statusForPresence(phone), 'high', {
    evidence: firstEvidence(phone, 'telephone', 'No clear telephone contact route was detected.'),
    pageUrl: phone?.url || root.url,
    explanation: 'A non-digital route is essential for patients who cannot use online services.',
    action: 'Publish a clear telephone route and explain any call-handling or callback process.',
  }));
  findings.push(finding('PAI-ROUTES-004', 'Availability by access route needs comparison', 'access_routes',
    availableRoutes.length >= 2 ? 'manual_review' : 'not_applicable', 'high', {
      evidence: availableRoutes.length >= 2
        ? `Detected ${availableRoutes.length} different access routes, but their actual hours were not exercised.`
        : 'Fewer than two access routes were detected, so differing availability could not be compared.',
      pageUrl: root.url,
      explanation: 'Online, telephone and walk-in routes may be available at different times even when the practice is open.',
      action: 'Compare and clearly publish the current availability of online, telephone and in-person routes for each weekday.',
      manual: availableRoutes.length >= 2,
    }));
  const routeTimePages = pages.filter((page) => (page.openingTimeSnippets || []).length > 0
    && accessSignals.some((signal) => page.signals?.[signal]));
  findings.push(finding('PAI-ROUTES-005', 'Access-mode times are explicit', 'access_routes', 'manual_review', 'high', {
    evidence: `${routeTimePages.length} page(s) combined an access-route signal with published time wording; exact mode-by-mode availability was not exercised.`,
    pageUrl: routeTimePages[0]?.url || root.url,
    explanation: 'Practice opening, telephone, walk-in and online consultation availability can differ.',
    action: 'Publish a simple weekday table showing when each route opens, closes or pauses, including what to do when unavailable.',
    manual: true,
  }));

  const online = find('onlineConsultation');
  findings.push(finding('PAI-ONLINE-001', 'Online consultation route is explained', 'online_services', statusForPresence(online), 'high', {
    evidence: firstEvidence(online, 'onlineConsultation', 'No online consultation wording was detected.'),
    pageUrl: online?.url || root.url,
    explanation: 'Patients need to know what the online route can be used for and what happens next.',
    action: 'Describe the online consultation service, intended uses, availability and response expectations before linking out.',
  }));
  const nhsApp = find('nhsApp');
  findings.push(finding('PAI-ONLINE-002', 'NHS App options are signposted', 'online_services', statusForPresence(nhsApp), 'medium', {
    evidence: firstEvidence(nhsApp, 'nhsApp', 'No NHS App signposting was detected.'),
    pageUrl: nhsApp?.url || root.url,
    explanation: 'NHS App signposting can give patients a familiar route to supported services.',
    action: 'Explain which practice services are available through the NHS App and provide an official link.',
  }));
  findings.push(finding('PAI-ONLINE-004', 'Online availability and response claims need repeated observation', 'online_services', online ? 'manual_review' : 'not_applicable', 'high', {
    evidence: online ? 'An online consultation route was detected, but a single static fetch cannot prove its daily opening time, capacity or response time.'
      : 'No online consultation route was detected for time-based observation.',
    pageUrl: online?.url || root.url,
    explanation: 'Online routes can close dynamically or display different availability during the day.',
    action: 'Observe the patient-facing online route at representative times across several weekdays and compare published response expectations.',
    manual: Boolean(online),
  }));
  const onlineExternals = (crawl.externalChecks || []).filter((check) => ['online', 'appointment'].includes(check.kind) || /consult/i.test(check.kind));
  const onlineStates = externalBreakdown(onlineExternals);
  findings.push(finding('PAI-ONLINE-003', 'Linked online service is reachable', 'online_services',
    externalFindingStatus(onlineExternals, 'significant_issue'), 'high', {
      evidence: !onlineExternals.length ? 'No eligible external online-service link was tested.'
        : onlineStates.unreachable.length ? `${onlineStates.unreachable.length} checked online-service link(s) were confirmed unavailable.`
          : onlineStates.indeterminate.length ? `${onlineStates.indeterminate.length} online-service link check(s) were inconclusive because the destination blocked or could not complete the automated request.`
            : `${onlineStates.reachable.length} checked online-service link(s) responded successfully.`,
      pageUrl: onlineStates.unreachable[0]?.url || onlineStates.indeterminate[0]?.url || onlineExternals[0]?.url || online?.url || root.url,
      explanation: 'Broken or inaccessible service links can prevent patients from completing a task.',
      action: 'Open the linked service manually, confirm the patient journey and replace any broken destination.',
      manual: !onlineExternals.length || onlineStates.indeterminate.length > 0,
    }));

  const registration = find('registration');
  findings.push(finding('PAI-REGISTER-001', 'New-patient registration is signposted', 'registration', statusForPresence(registration), 'high', {
    evidence: firstEvidence(registration, 'registration', 'No registration or new-patient wording was detected.'),
    pageUrl: registration?.url || root.url,
    explanation: 'Prospective patients should be able to find registration instructions without calling first.',
    action: 'Create a clearly labelled registration page with steps, eligibility and non-digital support.',
  }));
  const catchment = find('catchment');
  findings.push(finding('PAI-REGISTER-002', 'Catchment and out-of-area rules are explained', 'registration', statusForPresence(catchment), 'medium', {
    evidence: firstEvidence(catchment, 'catchment', 'No catchment or practice-boundary guidance was detected.'),
    pageUrl: catchment?.url || registration?.url || root.url,
    explanation: 'Clear boundary information reduces failed applications and avoidable contacts.',
    action: 'Explain the practice boundary and any out-of-area registration arrangements in plain language.',
  }));
  findings.push(finding('PAI-REGISTER-003', 'Registration journey needs manual completion check', 'registration', registration ? 'manual_review' : 'not_applicable', 'medium', {
    evidence: registration ? 'Forms and third-party registration journeys were identified but were not submitted.' : 'No registration journey was identified for manual completion testing.',
    pageUrl: registration?.url || root.url,
    explanation: 'The inspector never submits forms or enters patient information.',
    action: 'Manually test the full registration journey, validation messages, confirmation and alternative route.',
    manual: Boolean(registration),
  }));
  const registrationExternals = (crawl.externalChecks || []).filter((check) => check.kind === 'register' || check.kind === 'new_patient');
  const registrationStates = externalBreakdown(registrationExternals);
  findings.push(finding('PAI-REGISTER-004', 'External registration destination is reachable', 'registration',
    externalFindingStatus(registrationExternals, 'significant_issue', { none: 'not_applicable' }), 'high', {
      evidence: !registrationExternals.length ? 'No eligible external registration destination was checked.'
        : registrationStates.unreachable.length ? `${registrationStates.unreachable.length} external registration destination(s) were confirmed unavailable.`
          : registrationStates.indeterminate.length ? `${registrationStates.indeterminate.length} registration destination check(s) were inconclusive because the destination blocked or could not complete the automated request.`
            : `${registrationStates.reachable.length} external registration destination(s) responded successfully.`,
      pageUrl: registrationStates.unreachable[0]?.url || registrationStates.indeterminate[0]?.url || registrationExternals[0]?.url || registration?.url || root.url,
      explanation: 'An unavailable registration destination prevents prospective patients completing the journey.',
      action: 'Repair or replace the external registration link and manually complete the journey end to end.',
      manual: registrationStates.indeterminate.length > 0,
    }));
  const nationalRegistration = pages.flatMap((page) => page.links || []).find((link) => {
    try {
      return new URL(link.url).hostname === 'register-with-a-gp-surgery.service.nhs.uk';
    } catch {
      return false;
    }
  });
  findings.push(finding('PAI-REGISTER-005', 'National online registration route is considered', 'registration', nationalRegistration ? 'good' : 'manual_review', 'medium', {
    evidence: nationalRegistration ? 'A link to the NHS national Register with a GP surgery service was detected.'
      : 'No link to the NHS national Register with a GP surgery service was detected; local eligibility requires review.',
    pageUrl: nationalRegistration?.url || registration?.url || root.url,
    explanation: 'Where the national service is suitable, a standard route can simplify registration.',
    action: 'Confirm whether the national registration service is appropriate and either link to it or explain the supported local route.',
    manual: !nationalRegistration,
  }));
  const restrictiveProof = /\b(?:must|required to|need to)\b.{0,45}\b(?:proof of address|photo id|identification|immigration status)\b/i.test(text);
  const inclusiveProof = /\b(?:do not|don['’]?t|not)\b.{0,45}\b(?:need|required).{0,30}\b(?:proof of address|photo id|identification|immigration status)\b/i.test(text);
  findings.push(finding('PAI-REGISTER-006', 'Registration proof wording needs policy review', 'registration', 'manual_review', 'high', {
    evidence: restrictiveProof ? 'Potentially restrictive proof or identification wording was detected.'
      : inclusiveProof ? 'Wording indicating proof is not required was detected, but context still needs review.'
        : 'No clear proof-of-address or identification statement was detected.',
    pageUrl: registration?.url || root.url,
    explanation: 'Automated text matching cannot determine whether registration evidence wording is lawful, current and applied correctly.',
    action: 'Manually review registration wording against current NHS guidance and remove unjustified proof, ID or immigration-status barriers.',
    manual: true,
  }));

  const urgent = find('urgent');
  const has111 = /\b(?:nhs\s*)?111\b/.test(text);
  const has999 = /\b999\b|\ba\s*&\s*e\b|\baccident and emergency\b/.test(text);
  const outOfHours = pages.find((page) => /\bout[ -]?of[ -]?hours\b/.test(page.textLower || ''));
  findings.push(finding('PAI-URGENT-001', 'NHS 111 is signposted for urgent help', 'urgent_out_of_hours', has111 ? 'good' : 'manual_review', 'high', {
    evidence: has111 ? 'NHS 111 wording was found.' : 'No NHS 111 wording was found on the inspected pages.',
    pageUrl: urgent?.url || root.url,
    explanation: 'Patients need a clear route when the practice cannot safely meet an urgent need.',
    action: 'Add clear NHS 111 guidance in urgent and out-of-hours information.',
  }));
  findings.push(finding('PAI-URGENT-002', 'Emergency 999 guidance is present', 'urgent_out_of_hours', has999 ? 'good' : 'manual_review', 'high', {
    evidence: has999 ? 'Emergency 999 or A&E wording was found.' : 'No emergency 999 or A&E wording was detected.',
    pageUrl: urgent?.url || root.url,
    explanation: 'Life-threatening symptoms must be routed away from routine practice contact channels.',
    action: 'Add concise 999 emergency guidance without using an exhaustive symptom list.',
  }));
  findings.push(finding('PAI-URGENT-003', 'Out-of-hours route is explained', 'urgent_out_of_hours', statusForPresence(outOfHours), 'high', {
    evidence: outOfHours ? 'Out-of-hours wording was found.' : 'No out-of-hours wording was detected.',
    pageUrl: outOfHours?.url || root.url,
    explanation: 'Patients should know what to do when the practice is closed.',
    action: 'Explain the out-of-hours route beside opening information and keep it current.',
  }));
  const hours = find('openingHours');
  const mentionsCoreHours = pages.some((page) => page.coreHoursMentioned);
  findings.push(finding('PAI-URGENT-004', 'Core-hours coverage needs confirmation', 'urgent_out_of_hours', 'manual_review', 'medium', {
      evidence: mentionsCoreHours
        ? `Published text mentioned the ${CORE_HOURS.label} window, but a static phrase match cannot prove full weekday or route coverage.`
        : hours ? `Opening times were found, but automated text checks cannot confirm coverage of ${CORE_HOURS.label}.`
          : 'No clear opening-hours information was detected.',
      pageUrl: hours?.url || root.url,
      explanation: 'Opening times and service availability may differ, and bank holidays require local confirmation.',
      action: 'Review published opening and access times against current contractual arrangements and bank-holiday plans.',
      manual: true,
    }));
  const contradictoryHours = detectContradictoryOpeningTimes(pages);
  const openingHoursDay = {
    mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday',
    fri: 'Friday', sat: 'Saturday', sun: 'Sunday',
  }[contradictoryHours.day] || contradictoryHours.day;
  findings.push(finding('PAI-URGENT-005', 'Opening-time differences need manual review', 'urgent_out_of_hours',
    'manual_review', 'high', {
      evidence: contradictoryHours.contradictory
        ? `A possible same-weekday time mismatch was detected for ${openingHoursDay} on ${contradictoryHours.urls[0]} and ${contradictoryHours.urls[1]}. These pages may describe different sites, services or access routes, so this is not a confirmed contradiction.`
        : 'No direct same-weekday contradiction was detected automatically; service hours still require owner confirmation.',
      pageUrl: contradictoryHours.urls[0] || hours?.url || root.url,
      explanation: 'Automated text matching cannot reliably distinguish practice opening times from site, service, telephone, dispensary or online-route hours.',
      action: contradictoryHours.contradictory
        ? 'Review the two cited pages, label each set of hours with its site, service or access route, and correct them only if they genuinely conflict.'
        : 'Confirm opening, telephone, online and out-of-hours times are current and clearly labelled across relevant pages.',
      manual: true,
    }));
  const urgentExternals = (crawl.externalChecks || []).filter((check) => (
    check.kind === 'urgent' || /(?:nhs\s*)?111/i.test(`${check.label || ''} ${check.url || ''}`)
  ));
  const urgentStates = externalBreakdown(urgentExternals);
  findings.push(finding('PAI-URGENT-006', 'Urgent and NHS 111 destinations are reachable', 'urgent_out_of_hours',
    externalFindingStatus(urgentExternals, 'significant_issue'), 'high', {
      evidence: !urgentExternals.length ? 'No eligible external urgent-care destination was checked.'
        : urgentStates.unreachable.length ? `${urgentStates.unreachable.length} checked urgent-care destination(s) were confirmed unavailable.`
          : urgentStates.indeterminate.length ? `${urgentStates.indeterminate.length} urgent-care destination check(s) were inconclusive because the destination blocked or could not complete the automated request.`
            : `${urgentStates.reachable.length} checked urgent-care destination(s) responded successfully.`,
      pageUrl: urgentStates.unreachable[0]?.url || urgentStates.indeterminate[0]?.url || urgentExternals[0]?.url || urgent?.url || root.url,
      explanation: 'A broken urgent-care link can delay access to time-sensitive advice.',
      action: 'Check all NHS 111 and urgent-care links manually and replace any unavailable destination.',
      manual: !urgentExternals.length || urgentStates.indeterminate.length > 0,
    }));

  for (const [id, label, signal, importance] of [
    ['PAI-TASKS-001', 'Repeat prescription route is explained', 'prescriptions', 'high'],
    ['PAI-TASKS-002', 'Test-result route is explained', 'testResults', 'medium'],
    ['PAI-TASKS-003', 'Referral information is available', 'referrals', 'medium'],
    ['PAI-TASKS-004', 'Fit-note or certificate route is explained', 'certificates', 'medium'],
    ['PAI-TASKS-005', 'Home-visit process is explained', 'homeVisit', 'medium'],
    ['PAI-TASKS-010', 'Vaccination information is available', 'vaccinations', 'medium'],
  ]) {
    const page = find(signal);
    findings.push(finding(id, label, 'common_patient_tasks', statusForPresence(page), importance, {
      evidence: `${firstEvidence(page, signal, `No ${label.toLowerCase()} wording was detected.`)}${clickEvidence(page)}`,
      pageUrl: page?.url || root.url,
      explanation: 'Clear task-based guidance reduces avoidable contact and helps patients choose the right route.',
      action: `Add or improve a clearly labelled page explaining how to ${label.toLowerCase().replace(' is available', '').replace(' is explained', '')}.`,
    }));
  }
  const updateDetailsPage = pages.find((page) => /\b(?:change|update)\b.{0,40}\b(?:address|name|contact details|personal details|phone number)\b/i.test(page.textLower || ''));
  const proxyPage = pages.find((page) => /\b(?:proxy access|carer access|on behalf of|caregiver)\b/i.test(page.textLower || ''));
  for (const [id, label, taskPage, evidence, action] of [
    ['PAI-TASKS-006', 'Complaints and feedback route is explained', find('complaints'), 'complaints or feedback', 'Explain how to give feedback or make a complaint, including escalation and advocacy support.'],
    ['PAI-TASKS-007', 'Updating personal details is explained', updateDetailsPage, 'updating personal details', 'Explain how patients can update their address, name, telephone and communication preferences safely.'],
    ['PAI-TASKS-008', 'Proxy and carer access is explained', proxyPage, 'proxy or carer access', 'Explain proxy and carer access, consent, safeguards and how to request support.'],
    ['PAI-TASKS-009', 'Interpreting support is linked to patient tasks', language, 'interpreting or translation support', 'Signpost interpreting support alongside common tasks and contact routes.'],
  ]) {
    const present = Boolean(taskPage);
    findings.push(finding(id, label, 'common_patient_tasks', present ? 'good' : 'manual_review', 'medium', {
      evidence: present ? `Wording about ${evidence} was detected.${clickEvidence(taskPage)}` : `No wording about ${evidence} was detected by the bounded text check.`,
      pageUrl: taskPage?.url || root.url,
      explanation: 'The absence of a matched phrase is not proof that the service is unavailable and requires human review.',
      action,
      manual: !present,
    }));
  }

  findings.push(finding('PAI-INCLUSION-001', 'Language and interpreting support is signposted', 'digital_inclusion', statusForPresence(language), 'medium', {
    evidence: firstEvidence(language, 'languageHelp', 'No interpreting or translation support wording was detected.'),
    pageUrl: language?.url || root.url,
    explanation: 'Language support helps patients understand and use access routes safely.',
    action: 'Explain how to request an interpreter and make key access information available in suitable formats.',
  }));
  findings.push(finding('PAI-INCLUSION-002', 'Help for people who cannot use digital routes is explained', 'digital_inclusion', statusForPresence(digitalHelp), 'high', {
    evidence: firstEvidence(digitalHelp, 'digitalHelp', 'No explicit digital support or offline alternative wording was detected.'),
    pageUrl: digitalHelp?.url || phone?.url || root.url,
    explanation: 'Digital access should complement, not replace, reasonable non-digital routes.',
    action: 'State how patients can get help or use an alternative route if they cannot complete an online journey.',
  }));
  findings.push(finding('PAI-INCLUSION-003', 'Telephone alternative is available', 'digital_inclusion', statusForPresence(phone), 'high', {
    evidence: phone ? 'A telephone contact route was detected.' : 'No telephone contact route was detected.',
    pageUrl: phone?.url || root.url,
    explanation: 'Telephone access remains important for patients experiencing digital exclusion.',
    action: 'Provide a prominent telephone alternative anywhere an online route is offered.',
  }));

  const axeTested = pages.filter((page) => page.accessibility?.state === 'tested');
  const axeUnable = pages.filter((page) => page.accessibility?.state === 'unable');
  const severeAxe = axeTested.reduce((sum, page) => sum + Number(page.accessibility.seriousOrCriticalCount || 0), 0);
  const axeRules = [...new Map(axeTested.flatMap((page) => page.accessibility?.violations || [])
    .map((violation) => [violation.id, `${violation.id}${violation.help ? ` (${violation.help})` : ''}`])).values()].slice(0, 6);
  findings.push(finding('PAI-A11Y-001', 'Static automated accessibility checks', 'accessibility_usability',
    !axeTested.length ? 'unable_to_test' : severeAxe > 5 ? 'significant_issue' : severeAxe > 0 ? 'needs_attention' : 'good', 'high', {
      evidence: axeTested.length ? `${axeTested.length} page(s) checked; ${severeAxe} serious or critical affected element(s) reported.${axeRules.length ? ` Triggered rules: ${axeRules.join('; ')}.` : ' No violation rules were returned.'}`
        : 'Static accessibility checks did not complete.',
      pageUrl: root.url,
      explanation: 'Automated checks find only a subset of accessibility barriers.',
      action: 'Review the named automated rule failures, fix the underlying templates and retest.',
      manual: !axeTested.length,
    }));
  const languagePages = pages.filter((page) => page.lang);
  findings.push(finding('PAI-A11Y-002', 'Page language is declared', 'accessibility_usability',
    languagePages.length === pages.length ? 'good' : languagePages.length ? 'needs_attention' : 'significant_issue', 'medium', {
      evidence: `${languagePages.length} of ${pages.length} successfully inspected pages declared a document language.`,
      pageUrl: root.url,
      explanation: 'A declared language helps assistive technology pronounce content correctly.',
      action: 'Add a valid lang attribute to the HTML element in every page template.',
    }));
  const badHeadings = pages.filter((page) => page.h1Count !== 1);
  findings.push(finding('PAI-A11Y-003', 'Pages have one clear main heading', 'accessibility_usability', badHeadings.length ? 'needs_attention' : 'good', 'medium', {
    evidence: badHeadings.length ? `${badHeadings.length} page(s) did not have exactly one H1 heading.` : 'Every inspected page had exactly one H1 heading.',
    pageUrl: badHeadings[0]?.url || root.url,
    explanation: 'A predictable heading structure supports scanning and assistive navigation.',
    action: 'Give each page one descriptive H1 and organise subsections with sequential heading levels.',
  }));
  findings.push(finding('PAI-A11Y-004', 'Keyboard, contrast and responsive layout need manual review', 'accessibility_usability', 'manual_review', 'high', {
    evidence: `Layout-dependent checks were intentionally not inferred from ${pages.length} static page response(s); ${axeUnable.length} page(s) lacked static results.`,
    pageUrl: root.url,
    explanation: 'Static HTML cannot prove keyboard order, zoom reflow, colour contrast or widget behaviour.',
    action: 'Test representative pages at 200% and 400% zoom, by keyboard, and with assistive technology.',
    manual: true,
  }));

  findings.push(finding('PAI-TECH-001', 'HTTPS protects the inspected website', 'technical_health', root.technical?.https ? 'good' : 'significant_issue', 'high', {
    evidence: root.technical?.https ? 'The final homepage address uses HTTPS.' : 'The final homepage address does not use HTTPS.',
    pageUrl: root.url,
    explanation: 'HTTPS protects page integrity and information sent between patients and the website.',
    action: 'Redirect all HTTP traffic to a correctly configured HTTPS service.',
  }));
  const pageFailures = crawl.failures || [];
  const confirmedPageFailures = pageFailures.filter((failure) => (
    failure.status !== undefined && failure.status !== null && Number.isFinite(Number(failure.status))
  ));
  const indeterminatePageFailures = pageFailures.filter((failure) => !confirmedPageFailures.includes(failure));
  const conclusiveAttempts = Math.max(0, (crawl.attempted?.length || 0) - indeterminatePageFailures.length);
  const failureRate = conclusiveAttempts ? confirmedPageFailures.length / conclusiveAttempts : 0;
  const internalPageStatus = confirmedPageFailures.length
    ? (failureRate > 0.25 ? 'significant_issue' : 'needs_attention')
    : indeterminatePageFailures.length ? 'unable_to_test' : 'good';
  findings.push(finding('PAI-TECH-002', 'Prioritised internal pages respond successfully', 'technical_health',
    internalPageStatus, 'medium', {
      evidence: confirmedPageFailures.length
        ? `${confirmedPageFailures.length} of ${conclusiveAttempts} conclusively checked internal pages failed or left the verified site; ${indeterminatePageFailures.length} additional request(s) were inconclusive.`
        : indeterminatePageFailures.length
          ? `${indeterminatePageFailures.length} prioritised internal page request(s) could not be assessed within the scanner limits.`
          : `All ${conclusiveAttempts} conclusively checked internal page(s) responded successfully.`,
      pageUrl: confirmedPageFailures[0]?.url || indeterminatePageFailures[0]?.url || root.url,
      explanation: 'Unavailable pages interrupt important access journeys.',
      action: 'Repair failed pages and redirects, then update navigation links to their current destinations.',
      manual: indeterminatePageFailures.length > 0,
    }));
  const allExternalChecks = crawl.externalChecks || [];
  const allExternalStates = externalBreakdown(allExternalChecks);
  findings.push(finding('PAI-TECH-003', 'Relevant external links respond', 'technical_health',
    externalFindingStatus(allExternalChecks, 'needs_attention'), 'medium', {
      evidence: !allExternalChecks.length ? 'No relevant external link could be checked within the inspection limits.'
        : allExternalStates.unreachable.length
          ? `${allExternalStates.unreachable.length} of ${allExternalChecks.length} checked external links were confirmed unavailable.`
          : allExternalStates.indeterminate.length
            ? `${allExternalStates.indeterminate.length} external link check(s) were inconclusive because the destination blocked or could not complete the automated request.`
            : `All ${allExternalStates.reachable.length} checked external link(s) responded successfully.`,
      pageUrl: allExternalStates.unreachable[0]?.url || allExternalStates.indeterminate[0]?.url || root.url,
      explanation: 'External services change independently and should be checked regularly.',
      action: 'Review unsuccessful destinations manually and replace stale links.',
      manual: !allExternalChecks.length || allExternalStates.indeterminate.length > 0,
    }));
  const viewportPages = pages.filter((page) => /\bwidth\s*=\s*device-width\b/i.test(page.viewport || ''));
  findings.push(finding('PAI-TECH-004', 'Mobile viewport is configured', 'technical_health',
    viewportPages.length === pages.length ? 'good' : viewportPages.length ? 'needs_attention' : 'significant_issue', 'medium', {
      evidence: `${viewportPages.length} of ${pages.length} inspected pages declared a device-width viewport.`,
      pageUrl: pages.find((page) => !/\bwidth\s*=\s*device-width\b/i.test(page.viewport || ''))?.url || root.url,
      explanation: 'A missing mobile viewport can make pages difficult to read and operate on a phone.',
      action: 'Add a device-width viewport declaration to every public page template and verify responsive reflow.',
    }));
  const canonicalPages = pages.filter((page) => page.canonicalUrl);
  findings.push(finding('PAI-TECH-005', 'Canonical page addresses are declared', 'technical_health',
    canonicalPages.length === pages.length ? 'good' : canonicalPages.length ? 'needs_attention' : 'manual_review', 'low', {
      evidence: `${canonicalPages.length} of ${pages.length} inspected pages declared a canonical URL.`,
      pageUrl: pages.find((page) => !page.canonicalUrl)?.url || root.url,
      explanation: 'Canonical addresses reduce duplicate indexing, but their absence is not itself a patient access failure.',
      action: 'Review canonical metadata across important page templates.',
      manual: canonicalPages.length === 0,
    }));
  const tlsExpiry = root.technical?.tls?.validTo ? new Date(root.technical.tls.validTo) : null;
  const tlsDays = tlsExpiry && !Number.isNaN(tlsExpiry.getTime())
    ? Math.floor((tlsExpiry.getTime() - new Date(inspectedAt).getTime()) / 86_400_000) : null;
  findings.push(finding('PAI-TECH-006', 'TLS certificate is authorised and current', 'technical_health',
    !root.technical?.https ? 'not_applicable'
      : root.technical?.tls?.authorised === false || (tlsDays !== null && tlsDays < 0) ? 'significant_issue'
        : tlsDays !== null && tlsDays < 30 ? 'needs_attention'
          : root.technical?.tls ? 'good' : 'unable_to_test', 'high', {
      evidence: !root.technical?.https ? 'TLS does not apply because the final page used HTTP.'
        : tlsDays === null ? 'Certificate authorisation or expiry metadata was unavailable.'
          : `Certificate metadata indicated ${tlsDays} day(s) until expiry; authorised=${root.technical.tls.authorised === true}.`,
      pageUrl: root.url,
      explanation: 'Expired or untrusted certificates can block the website or undermine patient confidence.',
      action: 'Renew and deploy the certificate before expiry and confirm the complete trust chain.',
      manual: Boolean(root.technical?.https && !root.technical?.tls),
    }));
  const insecureImportantLinks = pages.flatMap((page) => page.links || []).filter((link) => (
    link.url?.startsWith('http:') && (link.sameSite || link.kind !== 'other')
  ));
  findings.push(finding('PAI-TECH-007', 'Important links avoid insecure HTTP', 'technical_health',
    insecureImportantLinks.length ? 'needs_attention' : 'good', 'medium', {
      evidence: insecureImportantLinks.length ? `${insecureImportantLinks.length} important or same-site link(s) used HTTP.` : 'No important or same-site HTTP link was detected.',
      pageUrl: insecureImportantLinks[0]?.url || root.url,
      explanation: 'An insecure destination can expose or alter information in transit.',
      action: 'Replace HTTP destinations with their verified HTTPS equivalents.',
    }));

  const metadataPages = pages.filter((page) => page.title && page.description);
  findings.push(finding('PAI-CONTENT-001', 'Pages use descriptive titles and summaries', 'content_quality',
    metadataPages.length === pages.length ? 'good' : metadataPages.length >= Math.ceil(pages.length / 2) ? 'needs_attention' : 'significant_issue', 'medium', {
      evidence: `${metadataPages.length} of ${pages.length} inspected pages had both a title and meta description.`,
      pageUrl: pages.find((page) => !page.title || !page.description)?.url || root.url,
      explanation: 'Descriptive metadata helps patients recognise useful pages in search results and browser tabs.',
      action: 'Give each important patient page a unique, plain-language title and concise description.',
    }));
  const difficultPages = pages.filter((page) => page.metrics?.averageSentenceWords > 25 || page.metrics?.longParagraphs > 2);
  findings.push(finding('PAI-CONTENT-002', 'Content is structured for quick scanning', 'content_quality', difficultPages.length ? 'needs_attention' : 'good', 'low', {
    evidence: difficultPages.length ? `${difficultPages.length} page(s) contained long sentences or several very long paragraphs.` : 'No strong long-sentence or long-paragraph signal was detected.',
    pageUrl: difficultPages[0]?.url || root.url,
    explanation: 'Patients often need to find a route quickly, under pressure or on a small screen.',
    action: 'Use short sections, descriptive headings, concise steps and front-loaded instructions.',
  }));
  const hashCounts = new Map();
  pages.forEach((page) => hashCounts.set(page.contentHash, (hashCounts.get(page.contentHash) || 0) + 1));
  const duplicates = [...hashCounts.values()].reduce((sum, count) => sum + Math.max(0, count - 1), 0);
  findings.push(finding('PAI-CONTENT-003', 'Duplicate patient content is limited', 'content_quality', duplicates ? 'needs_attention' : 'good', 'low', {
    evidence: duplicates ? `${duplicates} inspected page(s) duplicated the full visible text of another page.` : 'No exact visible-text duplicates were found.',
    pageUrl: root.url,
    explanation: 'Duplicate content can become inconsistent and make the current route unclear.',
    action: 'Keep one authoritative page per task and redirect or consolidate duplicates.',
  }));
  findings.push(finding('PAI-CONTENT-004', 'Clinical and service information needs owner review', 'content_quality', 'manual_review', 'medium', {
    evidence: 'The inspector cannot establish clinical accuracy, local ownership or the date of the last substantive review.',
    pageUrl: root.url,
    explanation: 'Published access information must remain clinically safe and operationally current.',
    action: 'Assign an owner and review date to important patient-access content, including urgent instructions.',
    manual: true,
  }));
  const inspectedYear = new Date(inspectedAt).getUTCFullYear();
  const covidPages = pages.filter((page) => /\b(?:covid-?19|coronavirus)\b/i.test(page.textLower || ''));
  const oldAdvisoryPages = pages.filter((page) => (
    ((page.textLower || '').match(/\b20\d{2}\b/g) || []).some((year) => Number(year) <= inspectedYear - 3)
    && /\b(?:update|advice|guidance|temporary|latest)\b/i.test(page.textLower || '')
  ));
  findings.push(finding('PAI-CONTENT-005', 'Potentially stale or COVID-era advice needs review', 'content_quality',
    covidPages.length || oldAdvisoryPages.length ? 'manual_review' : 'good', 'medium', {
      evidence: covidPages.length || oldAdvisoryPages.length
        ? `${covidPages.length} page(s) mentioned COVID-19 and ${oldAdvisoryPages.length} page(s) combined older year wording with advisory terms.`
        : 'No obvious COVID-era or older dated advisory wording was detected.',
      pageUrl: covidPages[0]?.url || oldAdvisoryPages[0]?.url || root.url,
      explanation: 'A keyword or old year can be legitimate historical context, so freshness requires an owner decision.',
      action: 'Review flagged wording in context, remove superseded instructions and add a meaningful reviewed date.',
      manual: Boolean(covidPages.length || oldAdvisoryPages.length),
    }));
  const longSentencePages = pages.filter((page) => page.metrics?.averageSentenceWords > 20);
  findings.push(finding('PAI-CONTENT-006', 'Reading-age indicators are advisory', 'content_quality', 'manual_review', 'low', {
    evidence: `${longSentencePages.length} page(s) averaged more than 20 words per detected sentence; automated readability is only a proxy.`,
    pageUrl: longSentencePages[0]?.url || root.url,
    explanation: 'Reading-age formulas cannot judge medical necessity, audience familiarity or whether instructions are understood.',
    action: 'Review priority journeys with patients, shorten avoidable sentences and explain necessary clinical terms.',
    manual: true,
  }));

  return findings;
}

export { finding as createFinding, CATEGORY_LABELS, pagesWithSignal };
