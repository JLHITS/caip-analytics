// What patients come to a practice website for, and how links and pages about
// each task are usually named. One list drives link classification, crawl order
// and the audit, so a page the audit needs is always a page the crawl looks for.
//
// `match` is tested against a link's label and the words in its path.
// `title` is the stricter test used to decide that a page is *about* a topic.
// The order is the crawl order: the best page for every topic is opened before
// a second page for any of them.

const topic = (id, match, title = match) => Object.freeze({ id, match, title });

export const TOPICS = Object.freeze([
  topic('appointments',
    /\bappointments?\b|\bappts?\b|\bsee (?:a|your|the) (?:gp|doctor|nurse)\b|\bbook (?:online|a (?:visit|slot))\b/i,
    /\bappointments?\b/i),
  topic('prescriptions',
    /\b(?:repeat )?prescriptions?\b|\brepeat (?:medication|medicine|medicines)\b|\border (?:your |my )?(?:medication|medicines?|repeats?)\b|\bmedications?\b|\bmedicines? (?:requests?|management|queries)\b/i,
    /\bprescriptions?\b|\brepeat medic/i),
  topic('contact',
    /\bcontact(?: us| details| the (?:practice|surgery)| information)?$|^contact\b|\bcontact (?:us|details)\b|\bfind us\b|\bget in touch\b|\bwhere (?:we are|to find us)\b|\bhow to find us\b|\blocations?\b|\bour (?:locations?|sites|surgeries)\b/i,
    /\bcontact\b|\bfind us\b|\bget in touch\b|\blocations?\b/i),
  topic('online_consultation',
    /\bonline (?:consult\w*|forms?|requests?|triage|access|enquir\w+|contact)\b|\bcontact (?:us|the practice|the surgery|your (?:gp|doctor)|our (?:gp|doctor)s?) online\b|\be-?consult\w*\b|\baccurx\b|\bklinik\b|\banima\b|\bpatchs\b|\bask ?my ?gp\b|\bengage consult\b|\bsystm ?connect\b|\bsmart triage\b|\brapid health\b|\b(?:submit|send|make) (?:a|an|your) (?:\w+ )?(?:request|enquiry|query)\b|\brequest (?:help|medical help|advice)\b|\bdigital triage\b|\btotal triage\b|\bget (?:medical )?(?:help|advice) online\b|\bhealth (?:problem|request)\b/i),
  topic('urgent',
    /\burgent\b|\bemergenc(?:y|ies)\b(?! contracepti)|\bout[ -]?of[ -]?hours?\b|\bwhen (?:we are|the (?:surgery|practice) is|we're) closed\b|\b(?:nhs )?111\b|\b999\b|\bsame[ -]day\b/i),
  topic('test_results',
    /\b(?:test|blood|x-?ray|lab(?:oratory)?|my|your)(?: test)? results?\b|^results?$|\bresults of (?:tests|investigations)\b|\binvestigation results?\b/i),
  topic('registration',
    /\bregist(?:er|ers|ering|ration|rations)\b|\bnew patients?\b|\bjoin(?:ing)? (?:us|the (?:practice|surgery)|our (?:practice|surgery)|this (?:practice|surgery))\b|\bbecome a patient\b/i),
  topic('opening_hours',
    /\bopening (?:hours?|times?)\b|\b(?:surgery|practice|clinic) (?:hours|times)\b|\bwhen (?:we are|we're) open\b|\bextended (?:hours|access)\b/i),
  topic('fit_notes',
    /\b(?:sick|fit)[ -]?(?:notes?|lines?|certificates?)\b|\bsickness (?:certificates?|certification|notes?)\b|\bmedical certificates?\b|\bmed ?3\b|\bself[ -]certif\w+\b|\bstatement of fitness\b/i),
  topic('accessibility',
    /\baccessibility\b/i),
  topic('building_access',
    /\bdisabled (?:access|facilities|parking|patients|visitors)\b|\bwheelchairs?\b|\b(?:access|facilities) for (?:the |people who are |patients who are )?disabled\b|\bhearing loops?\b|\b(?:access|accessibility) (?:to|of|at|in) (?:the |our )?(?:building|surgery|practice|premises|site)\b/i),
  topic('staff',
    /\b(?:our|the|meet the|practice|surgery|clinical) (?:team|staff|people|doctors|gps|clinicians|partners)\b|^(?:staff|team|doctors|gps|people|clinicians|who we are|who's who)$|\bstaff (?:list|details|members|directory)\b|\bmeet (?:the|our) (?:team|staff|doctors)\b|\bgp partners\b/i),
  topic('home_visits', /\b(?:home|house) ?(?:visit|call)s?\b|\bhomevisits?\b/i),
  topic('cancel_appointment',
    /\b(?:cancel|change|rearrange|reschedule|amend)(?:ling|ing|lation)?\b.{0,20}\b(?:appointment|booking)s?\b/i),
  topic('practice_area',
    /\bcatchment\b|\b(?:practice|surgery|our) (?:area|boundary|boundaries)\b|\bboundary(?: map| checker)?\b|\barea we cover\b|\bout[ -]of[ -]area\b|\bpostcode (?:check|checker|search|lookup)\b/i),
  topic('update_details',
    /\b(?:chang(?:e|ing)|updat(?:e|ing)|amend)\b.{0,25}\b(?:details?|address|name|contact|personal information|phone|telephone)\b|\bchange of (?:address|name|details?|personal|contact)\b|\b(?:personal|contact) details? (?:update|change)\b/i),
  topic('complaints', /\bcomplain(?:t|ts|ing)?\b|\bcompliments?\b|\bsuggestions?\b|\braise a concern\b/i, /\bcomplain(?:t|ts|ing)?\b/i),
  topic('friends_family', /\bfriends?(?: ?(?:and|&|\+) ?|[ -])family\b|\bfamily ?(?:and|&) ?friends\b|\bfft\b|\bf&ft\b/i),
  topic('privacy',
    /\bprivacy\b|\bgdpr\b|\bdata (?:protection|sharing|security)\b|\bfair processing\b|\bconfidentiality\b|\b(?:how we use )?your (?:data|information|personal data)\b|\bdata choices\b/i),
  topic('proxy',
    /\bproxy\b|\bon behalf of\b|\baccess (?:for|to) (?:someone|carers|parents|another)\b|\b(?:someone|anyone) else'?s?\b.{0,20}\b(?:record|account|behalf)\b|\blinked profiles?\b|\bmanage(?:s|ing)? (?:health )?services for (?:someone|others|other people)\b/i),
  topic('named_gp', /\b(?:named|accountable|usual|allocated)(?: accountable)? (?:gps?|doctors?)\b/i),
  topic('vaccinations', /\bvaccin\w*\b|\bimmuni[sz]\w*\b|\bflu\b|\bcovid(?:[ -]?19)?\b|\bcoronavirus\b|\bwinter jabs?\b|\bjabs?\b/i),
  topic('patient_group',
    /\bppg\b|\bpatient(?:s'?|'s)? (?:participation|reference|forum|representative|engagement)(?: group)?\b|\bpatients?'? group\b|\bhave your say\b/i),
  topic('policies',
    /\bpolic(?:y|ies)\b|\bzero[ -]tolerance\b|\bpatients?'? (?:charter|rights|responsibilit\w+)\b|\brights (?:and|&) responsibilit\w+\b|\bviolen(?:t|ce)\b|\babus(?:e|ive)\b|\bcode of conduct\b|\bpractice charter\b/i),
  topic('earnings', /\b(?:gp|doctors?'?|net|mean|average) (?:net |mean |average )?(?:earnings|pay)\b|\bearnings\b/i),
  topic('records',
    /\b(?:medical|health|patient|gp) records?\b|\baccess(?:ing)? (?:to )?(?:your |my )?records?\b|\bsubject access\b|\brecord access\b/i),
  topic('nhs_app', /\bnhs app\b/i),
  topic('online_services', /\bonline services?\b|\bpatient (?:access|services|online)\b|\bsystm ?online\b|\bairmid\b|\bmyGP\b|\bpatient portal\b/i),
  topic('pharmacy', /\bpharmac(?:y|ies|ist|ists)\b|\bpharmacy first\b|\bminor (?:ailments?|illness)\b|\bchemists?\b/i),
  topic('services', /\bservices\b|\bclinics?\b|\btreatments?\b/i, /^(?!.*\bonline\b).*\b(?:services|clinics?)\b/i),
  topic('practice_info',
    /\babout (?:us|the (?:practice|surgery)|our (?:practice|surgery))\b|\bpractice (?:information|leaflet|details|booklet)\b|\bthe practice\b|\bpartnership\b|\btraining practice\b/i),
  topic('cookies', /\bcookies?\b/i),
  topic('nhs_number', /\bnhs[ -]?numbers?\b/i),
  topic('interpreter', /\binterpret(?:er|ers|ing|ation)\b|\btranslat(?:e|ion|ions|or)\b|\bbsl\b|\bsign language\b|\blanguage (?:support|line|help)\b/i),
  topic('self_referral', /\bself[ -]?refer(?:ral|rals|red)?\b|\brefer (?:yourself|myself)\b|\btalking therap(?:y|ies)\b/i),
  topic('health_info', /\bhealth (?:a ?(?:to|-) ?z|information|advice|topics|library|centre)\b|\ba ?(?:to|-) ?z\b|\bself[ -]care\b|\bconditions?\b/i),
  topic('pcn', /\bprimary care networks?\b|\bpcns?\b/i),
  topic('icb', /\bintegrated care (?:boards?|systems?|partnerships?)\b|\bicbs?\b|\bics\b/i),
  topic('newsletter', /\bnews ?letters?\b/i),
  topic('transport', /\b(?:public transport|getting here|how to get here|travelling to (?:us|the (?:practice|surgery))|bus(?:es)? (?:routes?|stops?|services?|times?|timetables?)|cycle (?:routes?|parking|racks?))\b/i),
  topic('useful_contacts', /\b(?:useful|helpful|other|local) (?:contacts?|numbers?|links?|organisations?|websites?|information)\b|\bsupport (?:groups?|organisations?)\b/i),
]);

export const TOPIC_BY_ID = Object.freeze(Object.fromEntries(TOPICS.map((item) => [item.id, item])));
const TOPIC_RANK = Object.freeze(Object.fromEntries(TOPICS.map((item, index) => [item.id, index])));

// "/patient-info/repeat_prescriptions.html" -> "patient info repeat prescriptions"
export function pathWords(pathname) {
  let decoded = String(pathname || '');
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // A malformed escape sequence is still readable as it stands.
  }
  return decoded.replace(/\.(?:aspx?|html?|php)$/i, '').replace(/[^\p{L}\p{N}']+/gu, ' ').trim().toLowerCase();
}

const lastSegment = (pathname) => pathWords(String(pathname || '').split('/').filter(Boolean).at(-1));

// Every topic a link is about. The label outranks the path because practice
// templates reuse paths such as /online-services/ for unrelated pages.
export function linkTopics(label, pathname = '') {
  const labelText = String(label || '').replace(/[’‘]/g, "'");
  const fromLabel = TOPICS.filter((item) => item.match.test(labelText)).map((item) => item.id);
  if (fromLabel.length) return fromLabel;
  const segment = lastSegment(pathname);
  return segment ? TOPICS.filter((item) => item.match.test(segment)).map((item) => item.id) : [];
}

export function topicRank(id) {
  return TOPIC_RANK[id] ?? TOPICS.length;
}

/**
 * Companies whose forms let patients contact a practice online. Hosts are the
 * reliable signal; names catch practices that mention a product without
 * linking to it. `name` is also used to flag jargon in link labels.
 */
export const ONLINE_CONSULTATION_SUPPLIERS = Object.freeze([
  { name: 'Accurx', host: /(?:^|\.)accurx\.(?:nhs\.uk|com)$/i, text: /\baccu?rx\b/i },
  { name: 'eConsult', host: /(?:^|\.)(?:econsult\.(?:net|health)|webgp\.com)$/i, text: /\be-?consult\b/i },
  { name: 'Klinik', host: /(?:^|\.)klinik(?:healthcaresolutions)?\.(?:co\.uk|com|fi)$/i, text: /\bklinik\b/i },
  { name: 'Anima', host: /(?:^|\.)(?:anima(?:\.thirdparty)?\.nhs\.uk|animahealth\.com)$/i, text: /\banima(?: health)?\b/i },
  { name: 'PATCHS', host: /(?:^|\.)patchs\.(?:ai|co\.uk)$/i, text: /\bpatchs\b/i },
  { name: 'askmyGP', host: /(?:^|\.)askmygp\.uk$/i, text: /\bask ?my ?gp\b/i },
  { name: 'Engage Consult', host: /(?:^|\.)(?:engagehealth\.uk|engageconsult\.(?:com|co\.uk)|wiggly-amps\.com)$/i, text: /\bengage consult\b/i },
  // SystmConnect forms share a host with SystmOnline sign-in, so the path decides.
  { name: 'SystmConnect', host: /(?:^|\.)(?:systmconnect|systmonline)\.tpp-uk\.com$/i, path: /connect|triage|consult|request/i, text: /\bsystm ?connect\b/i },
  { name: 'Rapid Health Smart Triage', host: /(?:^|\.)rapidhealth\.(?:co\.)?uk$/i, text: /\b(?:smart triage|rapid health)\b/i },
  { name: 'Footfall', host: /(?:^|\.)(?:gp-patient-triage|footfall(?:app)?|myonlinesurgery)\.(?:co\.uk|uk|net)$/i, text: /\bfootfall\b/i },
  { name: 'AskFirst', host: /(?:^|\.)(?:ask-?first|sensely)\.(?:co\.uk|com|uk)$/i, text: /\bask ?first\b/i },
  { name: 'GP Triage', host: /(?:^|\.)(?:gptriage|gp-triage|mygptriage)\.(?:co\.uk|com|uk)$/i, text: /\b(?:my)?gp ?triage\b/i },
  { name: 'Blinx PACO', host: /(?:^|\.)blinx(?:healthcare|solutions)?\.(?:com|co\.uk)$/i, text: /\bblinx\b/i },
  { name: 'Visiba', host: /(?:^|\.)visibacare\.com$/i, text: /\bvisiba\b/i },
  { name: 'Hero Health', host: /(?:^|\.)(?:herohealth\.net|hero-health\.com)$/i, text: /\bhero health\b/i },
  { name: 'Doctorlink', host: /(?:^|\.)doctorlink\.com$/i, text: /\bdoctorlink\b/i },
]);

// Sign-in pages for booking and repeat prescriptions. They are online services,
// but reaching one does not mean a patient can describe a new problem.
export const PATIENT_PORTAL_HOSTS = /(?:^|\.)(?:nhsapp\.service\.nhs\.uk|patientaccess\.com|systmonline\.tpp-uk\.com|patient-services\.co\.uk|patientservices\.co\.uk|myvisiononline\.co\.uk|evergreen-life\.co\.uk|mygp\.com|airmid\.(?:uk|co\.uk)|access\.login\.nhs\.uk|dimec\.co\.uk|healthera\.co\.uk)$/i;

// Every address that starts an NHS "Register with a GP surgery" application.
export const NATIONAL_REGISTRATION_HOSTS = /(?:^|\.)(?:gp-registration\.nhs\.uk|register-with-gp\.ht1\.uk|register-with-a-gp-surgery\.service\.nhs\.uk)$/i;

export function hostOf(value) {
  try {
    return (value instanceof URL ? value : new URL(String(value || ''))).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function onlineConsultationSupplier(value) {
  const host = hostOf(value);
  if (!host) return null;
  return ONLINE_CONSULTATION_SUPPLIERS.find((supplier) => (
    supplier.host.test(host) && (!supplier.path || supplier.path.test(String(value).replace(/^https?:\/\/[^/]+/i, '')))
  ))?.name || null;
}
