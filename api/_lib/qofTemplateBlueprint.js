import { TEMPLATE_GENERATION_SCHEMA, suppliedBindings } from './systmOneTemplate.js';

// These concept references are checked against active memberships on EVERY
// request. No SNOMED identifier is assumed to be a direct SystmOne XML binding.
const OBSERVATIONS = {
  BMI_COD: ['Body mass index', 'bmi', '60621009'],
  BP_COD: ['Clinic blood pressure', 'bp', ''],
  IFCCHBAM_COD: ['IFCC HbA1c', 'qofReadCode', '999791000000106'],
  CHOL2_COD: ['Total cholesterol', 'qofReadCode', '853681000000104'],
  APCR_COD: ['Urine albumin:creatinine ratio', 'qofReadCode', '1023491000000104'],
  EGFR_COD: ['Estimated glomerular filtration rate', 'qofReadCode', '1107411000000104'],
};
const DIABETES_FIELDS = {
  'diabetes.bmi': ['BMI_COD', 'Measurements'],
  'diabetes.bp': ['BP_COD', 'Measurements'],
  'diabetes.hba1c': ['IFCCHBAM_COD', 'Measurements'],
  'diabetes.cholesterol': ['CHOL2_COD', 'Measurements'],
  'diabetes.smoking': ['SMOK_COD', 'Care processes', 'Smoking status'],
  'diabetes.foot.left': ['FRC_COD', 'Care processes', 'Left foot risk classification'],
  'diabetes.foot.right': ['FRC_COD', 'Care processes', 'Right foot risk classification'],
  'diabetes.acr': ['APCR_COD', 'Measurements'],
  'diabetes.egfr': ['EGFR_COD', 'Measurements'],
  'diabetes.frailty.moderate': ['MODFRAILTY_COD', 'Population context'],
  'diabetes.frailty.severe': ['SEVFRAILTY_COD', 'Population context'],
  'diabetes.homeAmbulatoryBp': ['HOMEAMBBP_COD', 'Measurements', 'Home or ambulatory blood pressure'],
  'diabetes.educationReferral': ['DSEP_COD', 'Education'],
  'diabetes.cvdRisk': ['CVDASS2_COD', 'Population context'],
};
const REQUIRED_BY_INDICATOR = {
  DM006: [], // Medication/history evidence belongs to the existing record.
  DM014: ['diabetes.educationReferral'],
  DM020: ['diabetes.hba1c', 'diabetes.frailty.moderate', 'diabetes.frailty.severe'],
  DM021: ['diabetes.hba1c', 'diabetes.frailty.moderate', 'diabetes.frailty.severe'],
  DM034: ['diabetes.cvdRisk', 'diabetes.frailty.moderate', 'diabetes.frailty.severe'],
  DM035: [],
  DM036: ['diabetes.bp', 'diabetes.homeAmbulatoryBp', 'diabetes.frailty.moderate', 'diabetes.frailty.severe'],
  DM037: ['diabetes.bmi', 'diabetes.bp', 'diabetes.hba1c', 'diabetes.cholesterol', 'diabetes.smoking', 'diabetes.foot.left', 'diabetes.foot.right', 'diabetes.acr', 'diabetes.egfr'],
};
const CHECKLIST_VERSION = 'England 2026/27 · Diabetes v51.1';

export function getQofBlueprint(context, prompt) {
  const fields = Object.create(null);
  const clusterFields = new Map();
  const add = (id, clusterId, section = 'Source-backed fields', label) => {
    const cluster = context.clusters[clusterId];
    if (!cluster) throw new Error('Blueprint cluster is absent from the selected release.');
    const observation = OBSERVATIONS[clusterId];
    const single = cluster.kind !== 'Drug Refset' && cluster.codes.filter((row) => row[2]);
    const conceptId = label ? '' : observation?.[2] || (single?.length === 1 ? single[0][0] : '');
    const concept = conceptId && cluster.codes.find(([code, , active]) => code === conceptId && active);
    if (conceptId && !concept) throw new Error('Blueprint concept is absent or inactive in the selected source cluster.');
    fields[id] = {
      type: observation?.[1] || 'qofReadCode', label: label || observation?.[0] || cluster.description.slice(0, 180),
      code: '', snomedCode: concept ? concept[0] : '', qofClusterId: clusterId,
      qofIndicators: context.indicators.filter((indicator) => indicator.clusters.includes(clusterId)).map((indicator) => indicator.id),
      section,
    };
    clusterFields.set(clusterId, id);
  };
  if (context.areas.includes('Diabetes')) {
    if (context.source?.year !== '2026/27' || context.source.areas.find((area) => area.name === 'Diabetes')?.version !== '51.1') throw new Error('Diabetes checklist needs review for the selected source version.');
    for (const [id, [cluster, section, label]] of Object.entries(DIABETES_FIELDS)) add(id, cluster, section, label);
    // Foot controls must keep neutral labels and both lateralities. Neither
    // a "low risk" nor a "high risk" finding is a default reference.
    for (const id of ['diabetes.foot.left', 'diabetes.foot.right']) fields[id].qofIndicators = ['DM037'];
  }
  for (const id of Object.keys(context.clusters || {})) if (!clusterFields.has(id)) add(`qof.${id}`, id);
  const explicit = context.indicators.filter((indicator) => new RegExp(`\\b${indicator.id}\\b`, 'i').test(prompt));
  const requestedIndicators = explicit.length ? explicit : /\bqof\b/i.test(prompt) ? context.indicators : [];
  const requiredFields = [...new Set(requestedIndicators.flatMap((indicator) => REQUIRED_BY_INDICATOR[indicator.id] || []))];
  const enforcedAreas = context.areas.includes('Diabetes') && requestedIndicators.some((item) => item.area === 'Diabetes') ? ['Diabetes'] : [];
  return { fields, requiredFields, requestedIndicators, enforcedAreas, checklistVersion: enforcedAreas.length ? CHECKLIST_VERSION : null };
}

export function structuredTemplateSchema(blueprint, prompt) {
  if (!Object.keys(blueprint.fields).length) return TEMPLATE_GENERATION_SCHEMA;
  // The base schema shares JS leaf objects; break those aliases so constraining
  // code does not accidentally constrain labels, names and every other string.
  const schema = JSON.parse(JSON.stringify(TEMPLATE_GENERATION_SCHEMA));
  const supplied = [...suppliedBindings(prompt).codes];
  function constrain(node) {
    if (!node || typeof node !== 'object') return;
    for (const [key, property] of Object.entries(node.properties || {})) {
      if (key === 'snomedCode' || key === 'qofClusterId') property.enum = [''];
      if (key === 'qofIndicators') property.maxItems = 0;
      // Keep enum counts within the Structured Outputs global limit even for
      // unusually large explicitly annotated CTV3 lists; the compiler verifies
      // all bindings independently in either case.
      if (['code', 'qualifierHeader'].includes(key) && supplied.length <= 40) property.enum = ['', '.....', ...supplied];
      if (key === 'type') property.enum = property.enum.filter((type) => type !== 'qofReadCode');
    }
    for (const value of Object.values(node)) if (value && typeof value === 'object') {
      if (Array.isArray(value)) value.forEach(constrain);
      else constrain(value);
    }
  }
  constrain(schema);
  schema.properties.reviewNotes.maxItems = 36; // Reserve space for server notes.
  schema.properties.pages.minItems = 1;
  schema.properties.pages.maxItems = 8;
  const reservedSections = new Set(blueprint.requiredFields.map((id) => blueprint.fields[id].section)).size + (blueprint.requestedIndicators.length ? 1 : 0);
  schema.properties.pages.items.properties.sections.maxItems = 20 - reservedSections;
  schema.$defs.control.anyOf.unshift({
    type: 'object', additionalProperties: false, required: ['type', 'fieldId'],
    properties: { type: { type: 'string', enum: ['catalogueField'] }, fieldId: { type: 'string', enum: Object.keys(blueprint.fields) } },
  });
  return schema;
}

export function blueprintInstructions(blueprint) {
  if (!Object.keys(blueprint.fields).length) return '';
  return `\nUse catalogueField controls for all source-backed QOF fields: {"type":"catalogueField","fieldId":"an ID from the field library"}. This is a plan reference, resolved by the server into a demonstrated XML control. The server supplies immutable labels, control types, cluster identities, source-verified concept references and indicator links. Do not output code, label, SNOMED, cluster or other overrides on these controls. Generic cluster selectors deliberately have no individual concept reference; do not narrow them to an arbitrary diagnosis, severity, risk outcome or laterality. Numeric cluster selectors still require value/date configuration in SystmOne.
Place all REQUIRED_FIELD_IDS in clinically logical sections. The server will add any omitted requirements and the exact published descriptions of requested indicators. Use both left and right foot selectors for a full diabetes QOF review. Do not restate QOF targets or population rules from memory in prose; the server supplies the published specification. Keep model-authored prose to layout, consultation context and configuration notes. Review existing diagnoses and prescribing evidence; do not recode history or prescribe through a template.
Limit your plan to ${180 - blueprint.requiredFields.length - blueprint.requestedIndicators.length} controls including children, reserving room for server additions. Maximum 36 review notes. Do not duplicate catalogue field IDs. Non-catalogue controls must have empty source bindings and empty qofIndicators.
REQUIRED_FIELD_IDS: ${JSON.stringify(blueprint.requiredFields)}
SOURCE_FIELD_LIBRARY: ${JSON.stringify(Object.entries(blueprint.fields).map(([fieldId, field]) => ({ fieldId, label: field.label, controlType: field.type, clusterId: field.qofClusterId, snomedReference: field.snomedCode, indicators: field.qofIndicators, suggestedSection: field.section })))}`;
}

export function resolveBlueprintPlan(plan, blueprint) {
  const seen = new Set();
  const resolve = (field) => {
    if (field.type === 'catalogueField') {
      if (Object.keys(field).some((key) => !['type', 'fieldId'].includes(key)) || !Object.hasOwn(blueprint.fields, field.fieldId)) throw new Error('Invalid catalogue field reference or override.');
      seen.add(field.fieldId);
      const definition = blueprint.fields[field.fieldId];
      return { type: definition.type, label: definition.label, code: definition.code, snomedCode: definition.snomedCode, qofClusterId: definition.qofClusterId, qofIndicators: [...definition.qofIndicators] };
    }
    if (Object.keys(blueprint.fields).length && (field.qofClusterId || field.snomedCode || field.qofIndicators?.length || field.type === 'qofReadCode')) throw new Error('Source-backed bindings must use a catalogue field ID.');
    return { ...field, ...(field.children ? { children: field.children.map(resolve) } : {}) };
  };
  const resolved = { ...plan, reviewNotes: [...plan.reviewNotes], pages: plan.pages.map((page) => ({ ...page, sections: page.sections.map((section) => ({ ...section, fields: section.fields.map(resolve) })) })) };
  if (!Object.keys(blueprint.fields).length) return { plan: resolved, coverage: null };
  const selectedFieldIds = [...seen];
  const missing = blueprint.requiredFields.filter((id) => !seen.has(id));
  const additions = new Map();
  for (const id of missing) {
    const section = blueprint.fields[id].section;
    if (!additions.has(section)) additions.set(section, []);
    additions.get(section).push(resolve({ type: 'catalogueField', fieldId: id }));
  }
  const requiredSections = [...additions].map(([title, fields]) => ({ title: `Required QOF fields: ${title}`, fields }));
  if (blueprint.requestedIndicators.length) requiredSections.push({ title: 'Published QOF requirements', fields: blueprint.requestedIndicators.map((indicator) => ({ type: 'formattedText', label: `${indicator.id} — ${indicator.area}`, text: `${indicator.id}: ${indicator.description}` })) });
  if (requiredSections.length) {
    if (!resolved.pages.length) throw new Error('No layout pages for required QOF fields.');
    resolved.pages.at(-1).sections.push(...requiredSections);
  }
  if (missing.length) resolved.reviewNotes.push('The server added omitted required QOF fields from its versioned checklist. Review their placement in the preview.');
  if (blueprint.enforcedAreas.length) resolved.reviewNotes.push('A server checklist covers selected diabetes data entry items, including both feet. It does not calculate QOF eligibility, extraction, achievement or personalised care adjustments.');
  return { plan: resolved, coverage: { checklistVersion: blueprint.checklistVersion, enforcedAreas: blueprint.enforcedAreas, requiredFieldIds: blueprint.requiredFields, addedFieldIds: missing, addedFields: missing.map((id) => ({ id, label: blueprint.fields[id].label })), selectedFieldIds, publishedIndicatorIds: blueprint.requestedIndicators.map((item) => item.id) } };
}
