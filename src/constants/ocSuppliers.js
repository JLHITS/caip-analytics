/**
 * Online consultation systems.
 *
 * NHS England publishes the *company* that reported each practice's online
 * consultation submissions ("SILICON PRACTICE LTD"), but practices know the
 * *product* (FootFall). This maps every company name seen in the collection to
 * its product, merging renamed or re-spelt companies (PATCHS Health became part
 * of OneAdvanced; Klinik appears in three spellings) into one system.
 *
 * Product names come from each vendor's own site, cross-checked against NHS
 * England's list of NHS App online consultation partners (November 2026).
 * `company` is the name NHS England publishes, tidied.
 *
 * Logos are trimmed 96px-tall PNGs in public/oc-suppliers/, so their addresses
 * stay stable. Where a vendor publishes no product mark, the company mark is
 * used. A white logo carries `logoBackground`. A company with no entry here
 * still appears, under a tidied company name.
 */

const logo = name => `/oc-suppliers/${name}.png`;

export const OC_SUPPLIERS = Object.freeze([
  { id: 'accurx', product: 'Accurx Patient Triage', company: 'Accurx', match: /accurx/i, logo: logo('accurx') },
  { id: 'econsult', product: 'eConsult', company: 'eConsult Health', match: /econsult/i, logo: logo('econsult') },
  // OneAdvanced bought PATCHS Health in December 2025; both names are one system.
  { id: 'patchs', product: 'PATCHS', company: 'OneAdvanced', match: /patchs|one\s*advanced/i, logo: logo('patchs') },
  {
    id: 'systmconnect', product: 'TPP SystmConnect', company: 'TPP', match: /^(?:tpp|the phoenix partnership)$/i,
    logo: logo('systmconnect'), logoBackground: '#2e3d5d',
  },
  { id: 'anima', product: 'Anima', company: 'Continuum Health', match: /continuum health/i, logo: logo('anima') },
  { id: 'footfall', product: 'FootFall', company: 'Silicon Practice', match: /silicon practice/i, logo: logo('footfall') },
  { id: 'smart-triage', product: 'Rapid Health Smart Triage', company: 'Rapid Health', match: /rapid health/i, logo: logo('smart-triage') },
  // Evergreen Life bought askmyGP's maker, Salvie, in 2021.
  { id: 'askmygp', product: 'askmyGP', company: 'Evergreen Health Solutions', match: /evergreen/i, logo: logo('askmygp') },
  { id: 'paco', product: 'PACO', company: 'Blinx Healthcare', match: /blinx/i, logo: logo('paco') },
  { id: 'klinik-access', product: 'Klinik Access', company: 'Klinik Healthcare Solutions', match: /klinik/i, logo: logo('klinik-access') },
  { id: 'engage-consult', product: 'Engage Consult', company: 'Engage Health Systems', match: /engage health/i, logo: logo('engage-consult') },
  { id: 'gp-triage', product: 'GP Triage', company: 'GP Triage', match: /gp triage/i, logo: logo('gp-triage') },
  { id: 'mygp-triage', product: 'myGP Triage', company: 'iPLATO Healthcare', match: /iplato/i, logo: logo('mygp-triage') },
  // A GP practice operator with its own online request form, not a vendor.
  { id: 'archvale', product: 'Archvale', company: 'Archvale', match: /archvale/i, logo: logo('archvale') },
  { id: 'smartconsult', product: 'SMARTconsult', company: 'Smart General Practice', match: /smart general practice/i, logo: logo('smartconsult') },
  // Earlier months only.
  { id: 'aireconsult', product: 'AireConsult', company: 'Aire Logic', match: /aire logic/i, logo: logo('aireconsult') },
  { id: 'patients-know-best', product: 'Patients Know Best', company: 'Patients Know Best', match: /patients know best/i, logo: logo('patients-know-best') },
  { id: 'askfirst', product: 'AskFirst', company: 'Sensely', match: /sensely/i, logo: logo('askfirst') },
  { id: 'patientpack', product: 'PatientPack', company: 'Substrakt Health', match: /substrakt/i, logo: null },
  { id: 'dr-iq', product: 'Dr iQ', company: 'AT Technology Services', match: /at technology services/i, logo: null },
  { id: 'doctorlink', product: 'Doctorlink', company: 'Doctorlink', match: /doctorlink/i, logo: null },
]);

// Placeholders the collection uses when no supplier reported for a practice.
const PLACEHOLDER = /^(?:no data|none\/unknown|unknown|none)$/i;

export const isOcPlaceholderSupplier = (name) => PLACEHOLDER.test(String(name ?? '').trim());

const LEGAL_SUFFIX = /\s*\b(?:limited|ltd\.?|plc|llp)\s*$/i;
const ACRONYMS = new Set(['AT', 'EMIS', 'GP', 'NHS', 'TPP', 'UK']);

// "GP TRIAGE LIMITED" -> "GP Triage". Mixed case is already how the company
// writes its own name, so only the legal suffix is dropped.
function tidyCompanyName(name) {
  const trimmed = String(name ?? '').trim().replace(LEGAL_SUFFIX, '').trim();
  if (trimmed !== trimmed.toUpperCase()) return trimmed;
  return trimmed.split(/\s+/)
    .map(word => (ACRONYMS.has(word) ? word : word.charAt(0) + word.slice(1).toLowerCase()))
    .join(' ');
}

const slug = (value) => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The system behind one published company name. */
export function resolveOcSupplier(name) {
  const published = String(name ?? '').trim();
  const known = OC_SUPPLIERS.find(supplier => supplier.match.test(published));
  if (known) return known;
  const tidied = tidyCompanyName(published) || published;
  return { id: `company-${slug(tidied)}`, product: tidied, company: tidied, match: null, logo: null };
}

/** The distinct published supplier names for a practice, placeholders included. */
export function practiceSupplierNames(practice) {
  const names = Array.isArray(practice?.suppliers) && practice.suppliers.length > 0
    ? practice.suppliers
    : String(practice?.supplier || '').split(',');
  return [...new Set(names.map(name => String(name).trim()).filter(Boolean))].sort();
}

/** The distinct systems a practice uses, ignoring placeholders. */
export function practiceOcSystems(practice) {
  const systems = new Map();
  for (const name of practiceSupplierNames(practice)) {
    if (isOcPlaceholderSupplier(name)) continue;
    const system = resolveOcSupplier(name);
    if (!systems.has(system.id)) systems.set(system.id, system);
  }
  return [...systems.values()];
}

/**
 * The company to show beside a product, or null when the product name already
 * says it ("Accurx Patient Triage" needs no "by Accurx").
 */
export function ocSystemCompanyLabel(system) {
  return system.product.toLowerCase().includes(system.company.toLowerCase()) ? null : system.company;
}

/** "FootFall" for one system, "Accurx and FootFall" for two, and so on. */
export function formatOcSystems(systems) {
  const names = systems.map(system => system.product);
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/**
 * One month's systems, most practices first. `practicesWithSystem` counts the
 * practices with at least one named system, so shares can be read against it;
 * practices using several systems count once for each, so shares can total
 * more than 100%.
 */
export function summariseOcSuppliers(practices = []) {
  const bySystem = new Map();
  let practicesWithSystem = 0;
  let practicesWithoutData = 0;

  for (const practice of practices) {
    const names = practiceSupplierNames(practice);
    const systems = practiceOcSystems(practice);
    if (systems.length === 0) {
      if (names.length > 0) practicesWithoutData += 1;
      continue;
    }
    practicesWithSystem += 1;
    for (const system of systems) {
      const entry = bySystem.get(system.id) || {
        ...system,
        publishedNames: new Set(),
        practiceCount: 0,
        pcns: new Set(),
        icbs: new Set(),
      };
      entry.practiceCount += 1;
      if (practice.pcnCode) entry.pcns.add(practice.pcnCode);
      if (practice.icbCode) entry.icbs.add(practice.icbCode);
      names.filter(name => resolveOcSupplier(name).id === system.id)
        .forEach(name => entry.publishedNames.add(name));
      bySystem.set(system.id, entry);
    }
  }

  const suppliers = [...bySystem.values()]
    .map(({ pcns, icbs, publishedNames, ...entry }) => ({
      ...entry,
      publishedNames: [...publishedNames].sort(),
      pcnCount: pcns.size,
      icbCount: icbs.size,
      sharePct: practicesWithSystem > 0 ? (entry.practiceCount / practicesWithSystem) * 100 : 0,
    }))
    .sort((a, b) => b.practiceCount - a.practiceCount || a.product.localeCompare(b.product));

  return { suppliers, practicesWithSystem, practicesWithoutData };
}
