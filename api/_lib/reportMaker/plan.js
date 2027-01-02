import { clusters, registers, source } from './planner.js';
import { friendly, statedDates } from './dates.js';
import { counted, lastDays, statedCounts } from './events.js';

const rules = 'https://digital.nhs.uk/data-and-information/data-collections-and-data-sets/data-collections/primary-care-business-rules/business-rules/quality-and-outcomes-framework-qof-business-rules-v51-2026';
const resolutions = {
  AFIB: 'AFIBRES', AST: 'ASTRES', CKD: 'CKDRES', COPDDIAG: 'COPDRES', DEP: 'DEPRES',
  DM: 'DMRES', DMTYPE2: 'DMRES', EPIL: 'EPILRES', HF: 'HFRES', HYP: 'HYPRES',
};
const units = {
  IFCCHBAM: 'mmol/mol', IFCCHBAMD: 'mmol/mol', bmi: 'kg/m²', weight: 'kg', height: 'm',
  CHOL2: 'mmol/L', LDLCCHOL: 'mmol/L', EGFR: 'mL/min/1.73m²', CLINBPSYS: 'mmHg', CLINBPDIA: 'mmHg',
};
const short = text => text.length <= 140 ? text : text.slice(0, 136).trimEnd() + '…';
const numbered = i => String(i).padStart(2, '0');

// Stops the build with a question, naming the criterion it is about.
export class Clarify extends Error {
  constructor(question, about = null) {
    super(question);
    this.about = about;
  }
}
function check(condition, question, about) {
  if (!condition) throw new Clarify(question, about);
}

const readings = { IFCCHBAM: 'HbA1c', IFCCHBAMD: 'HbA1c', bmi: 'BMI' };
function subject(term) {
  if (term.lookup) return term.lookup;
  if (term.list) return 'the attached list';
  if (term.pressure) return 'BP';
  if (term.register?.startsWith('VICC')) return registers[term.register].says.split(', ')[1].split('.')[0]; // the four differ only in the ages
  if (term.register) return registers[term.register].says.split(/[,.]| \(/)[0];
  const name = term.reading || term.code;
  return readings[name] || clusters.get(name)?.description || name;
}

function period(term, input) {
  const { window } = term;
  if (window === 'ever') return [null, ''];
  if (typeof window === 'string') return [{ ask: 'date', 'financial year': window.split(' ')[0] }, ', ' + window];
  if (window.start) {
    const { start, end } = window;
    const stated = statedDates(input);
    check([start, end].every(date => date === 'today' || stated.has(date)) && (end === 'today' || start <= end), 'dates', subject(term));
    return [{ ask: 'date', between: [start, end] }, `, ${friendly(start)} to ${end === 'today' ? end : friendly(end)}`];
  }
  const [kind, n] = Object.entries(window)[0];
  if (kind === 'days') return [lastDays(n), n === 1 ? ', today' : ', last ' + n + ' days'];
  return [{ ask: 'date', between: [{ [kind + ' ago']: n }, 'today'] }, `, last ${n} ${n === 1 ? kind.slice(0, -1) : kind}`];
}

export function describeWindow(term, input) {
  return term.window === 'ever' ? ', whole record' : period(term, input)[1];
}

const spoken = turns => turns.map(turn => turn.text).join('\n');
const unitsGiven = turns => /\bmmol\s*(?:\/|per)\s*mol\b/i.test(spoken(turns)) ||
  turns.some(turn => turn.answerTo === 'units' && /^\W*(?:1|y|yes|yep|yeah|correct)\b/i.test(turn.text));

function clinical(term, turns, attached) {
  const input = spoken(turns);
  const { which, code, noLater, reading, test, pressure, systolic, diastolic } = term;
  const [date, suffix] = period(term, input);
  const where = [];
  let label;
  if (term.list) {
    where.push({ ask: 'codes', system: 'ctv3', which, exactly: attached.codes, because: attached.because });
    const title = attached.name.replace(/[^A-Za-z0-9 ()+-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 48);
    label = `${which} code in ${title || 'attached list'} [CTV3${attached.version ? ' ' + attached.version : ''}, ${attached.codes.length} ${attached.codes.length === 1 ? 'code' : 'codes'}]`;
  } else if (code) {
    where.push({ ask: 'cluster', name: code, which });
    label = which + ' ' + code + ' code';
    if (noLater) {
      check(which === 'latest' && resolutions[code] === noLater, 'register', subject(term));
      where.push({ ask: 'no later cluster', name: noLater });
      label += ' with no later ' + noLater;
    }
  } else {
    // A dash between numbers is a range or BP, as in 140-90. Thousands may have commas.
    const numbers = input.replace(/(\d),(?=\d{3}\b)/g, '$1').match(/(?<![\d.]\s?)-?\d+(?:\.\d+)?|\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    const explicit = value => check(numbers.includes(value), 'result', subject(term));
    if (pressure) {
      explicit(systolic);
      explicit(diastolic);
      where.push({ ask: 'blood pressure', which, is: pressure, value: [systolic, diastolic] });
      label = `${which} BP ${pressure} ${systolic}/${diastolic} mmHg`;
    } else {
      const item = clusters.has(reading) ? { ask: 'reading', cluster: reading } : { ask: 'measurement', of: reading };
      item.which = which;
      item.is = test === 'any value' ? 'any' : test.between ? 'between' : test.operator;
      label = which + ' ' + reading + ' result';
      if (item.is !== 'any') {
        if (test.between) check(test.between[0] <= test.between[1], 'result', subject(term));
        item.value = test.between ?? test.value;
        const values = [item.value].flat();
        values.forEach(explicit);
        if (reading.startsWith('IFCCHBAM')) check(unitsGiven(turns), 'units', subject(term));
        label += ` ${item.is} ${values.join(' and ')} ${units[reading] || '(check units)'}`;
      }
      where.push(item);
    }
  }
  if (date) where.push(date);
  return { label: label + suffix, where };
}

function demographics({ minAge, maxAge, sex }) {
  const where = [], labels = [];
  if (minAge !== null && maxAge !== null) {
    check(minAge <= maxAge, 'age');
    where.push({ ask: 'age', between: [minAge, maxAge] });
    labels.push(`aged ${minAge} to ${maxAge} inclusive`);
  } else if (minAge !== null) {
    where.push({ ask: 'age', from: minAge });
    labels.push(`aged ${minAge} or over`);
  } else if (maxAge !== null) {
    check(maxAge < 130, 'age');
    where.push({ ask: 'age', under: maxAge + 1 });
    labels.push(`aged under ${maxAge + 1}`);
  }
  if (sex) {
    where.push({ ask: 'sex', is: sex });
    labels.push('sex recorded as ' + sex);
  }
  return { where, labels };
}

// Only identifiers from the versioned catalogue and checked scalars reach the skill.
// Derive every filename, title, condition and join here, never from model prose.
export function makePlan(decision, { unit, turns, statuses = ['active'] }, attached, selections = new Map()) {
  const retrospective = statuses.some(status => status !== 'active');
  const scope = statuses.map(s => s[0].toUpperCase() + s.slice(1)).join(' + ');
  const patients = retrospective ? `GMS patients (${scope})` : 'active GMS patients';
  const input = spoken(turns);
  const { where, labels } = demographics(decision);
  const { allOf, excludeAny, purpose } = decision;
  const positive = allOf.flat();
  const terms = [...positive, ...excludeAny];
  const referenced = terms.filter(t => t.list);
  check(referenced.length === (attached ? 1 : 0), attached ? 'codelist' : 'nolist');
  if (attached) {
    const valid = attached.role === 'include'
      ? allOf.some(items => items.length === 1 && items[0].list)
      : excludeAny.some(t => t.list);
    check(valid, 'codelist');
  }
  const finding = purpose === 'case finding';
  check(!finding || positive.length, 'finding');
  check(!finding || excludeAny.length, 'known');
  check(terms.length || where.length || retrospective, 'population');
  check(terms.length <= 14, 'limit');
  const seen = new Set();
  for (const term of terms) {
    const key = JSON.stringify(term);
    check(!seen.has(key), 'repeat', subject(term));
    seen.add(key);
  }

  const chosen = [attached, ...selections.values()].filter(Boolean);
  const verified = chosen.filter(s => !s.placeholder);
  const completion = [];
  const include = terms.map(t => t.register).filter(Boolean);
  const primary = include.find(key => key !== 'CURRENT_SMOKER');
  const area = primary?.split('_')[0] || (include.length ? 'SMOK' : (terms[0]?.reading || terms[0]?.code || (terms[0]?.pressure ? 'BP' : chosen.length ? 'CTV3' : 'GMS')).toUpperCase());
  const reports = [], titles = {}, definitions = new Map();
  const counts = {};
  const title = (role, text) => {
    counts[role] = (counts[role] || 0) + 1;
    return short(`${area} ${role}${numbered(counts[role])} - ${retrospective ? scope + ' - ' : ''}${text}`);
  };
  const registerLabel = key => key === 'CURRENT_SMOKER' ? 'current smoker' :
    registers[key].reports.find(r => r.key === 'main').title.replace(/^QOF v51 \w+ /, '').replace(/^COPD REG01 - QOF v51 - /, '');
  for (const key of include) {
    for (const part of registers[key].reports) {
      const main = part.key === 'main';
      const id = main ? key : key + '.' + part.key;
      const name = main ? registerLabel(key) : part.title.replace(/^.*? part - |^COPD \w+\d+ - /, '');
      const role = main && key !== 'CURRENT_SMOKER' ? 'REG' : / EX\d+ |Taken off/.test(part.title) ? 'EX' : 'BASE';
      titles[id] = title(role, (role === 'REG' ? 'QOF v51 - ' : '') + name);
    }
  }
  function add(role, label, conditions, join) {
    const key = 'part' + (reports.length + 1);
    const report = { key, title: title(role, label), patients: 'gms' };
    if (conditions.length) report.where = conditions;
    if (join) report.join = join;
    reports.push(report);
    return key;
  }
  // An unfilled exclusion is already a safe hold. It matches all active GMS
  // patients, so its existing NOT IN join suppresses everyone until edited.
  // A missing inclusion needs a separate guard, including for OR groups.
  const pending = chosen.filter(s => s.placeholder);
  const incomplete = pending.length > 0;
  const hold = pending.some(s => s.role === 'include')
    ? add('HOLD', `All ${patients} - safety hold only - do not use`, []) : null;
  function leaf(term, excluded) {
    if (term.register) return { key: term.register, label: registerLabel(term.register) };
    const entry = term.lookup ? selections.get(term) : term.list ? attached : null;
    if (term.lookup) check(entry, 'cluster', subject(term));
    if (entry?.placeholder) {
      check(!term.count, 'events');
      check(entry.role === (excluded ? 'exclude' : 'include'), 'logic');
      const name = entry.name;
      const label = `PLACEHOLDER - ${name}`;
      const intent = term.which + ' matching code' + describeWindow(term, input);
      const key = add('PH', `PLACEHOLDER - Complete in SystmOne Code Browser - ${name} (${excluded ? 'exclude' : 'include'}, ${term.which}${describeWindow(term, input)})`, [], excluded ? undefined : { 'not in': hold });
      const title = reports.at(-1).title;
      const action = excluded
        ? `Until edited this exclusion matches all ${patients}. Keep the exclusion join in place.`
        : 'Remove its NOT IN safety hold only after checking the code and dates.';
      completion.push(`${title} | ${excluded ? 'Exclusion' : 'Inclusion'} | ${intent}. Edit this report in place in Clinical Reporting. Add the coded entry using Code Browser and apply the period. ${action}`);
      return { key, label };
    }
    const { label, where } = clinical(term.lookup ? { ...term, list: 'attached' } : term, turns, entry);
    for (const key of [term.code, term.reading, term.noLater]) {
      if (clusters.has(key)) definitions.set(key, clusters.get(key).description);
    }
    if (term.count) {
      const { op, n } = term.count;
      check(term.which === 'any' && !term.noLater && statedCounts(input).some(c => c.op === op && c.n === n), 'events');
      return { key: counted(add, where, label, term.count), label: op + ' ' + n + ' matching entries for ' + label };
    }
    return { key: add(excluded ? 'EX' : 'TEST', label, where), label };
  }
  function group(items, operator, role) {
    if (items.length === 1) return items[0];
    const glue = operator === 'in any' ? ' OR ' : ' AND ';
    const label = '(' + items.map(item => item.label).join(glue) + ')';
    return { key: add(role, label, [], { [operator]: items.map(item => item.key) }), label };
  }
  const groups = allOf.map(items => group(items.map(t => leaf(t, false)), 'in any', 'BASE'));
  const exclusions = excludeAny.map(t => leaf(t, true));
  const includeLabels = [...groups.map(g => g.label), ...labels];
  let description = includeLabels.join(' AND ') || (retrospective ? `All ${patients}` : 'All GMS patients');
  const join = {};
  if (exclusions.length) {
    const excluded = group(exclusions, 'in any', 'EX');
    description += ' EXCLUDING ' + excluded.label;
    if (groups.length) join['in all'] = group(groups, 'in all', 'BASE').key;
    join['not in'] = excluded.key;
  } else if (groups.length) join['in all'] = groups.map(item => item.key);

  if (hold) {
    // SystmOne permits mixed joins only on the two-report page. Keep
    // every clinical dependency in a separate definition when needed.
    const positiveKeys = [join['in all']].flat().filter(Boolean);
    if (positiveKeys.length > 1 || join['not in']) {
      const original = add('BASE', description, [], { ...join });
      join['in all'] = original;
    }
    join['not in'] = hold;
  }
  check(completion.length === pending.length, 'logic');
  // A lone register already has its own final definition.
  const standalone = positive.length === 1 && positive[0].register && !where.length && !exclusions.length;
  if (!standalone) {
    add(finding ? 'CF' : 'LIST', (finding ? 'Clinical review - ' : '') + description, where, Object.keys(join).length ? join : undefined);
  }
  if (incomplete) {
    for (const report of reports) {
      if (report.join && report.key !== hold && !report.title.includes(' PLACEHOLDER - Complete')) {
        report.title = short('INCOMPLETE - DO NOT USE - ' + report.title);
      }
    }
  }
  const holdNotice = 'INCOMPLETE - DO NOT USE. Complete every placeholder in SystmOne. ' +
    (hold
      ? `The final report excludes all ${patients} as a safety hold. Keep the final hold until all missing definitions and joins are verified. Remove only the NOT IN link to HOLD01 last. `
      : `Until completed, each placeholder excludes all ${patients}. Add the missing code to the placeholder report in place. Keep all joins unchanged. `) +
    'Retain real exclusions. Rename the completed reports and validate locally before use.';
  const plan = {
    question: (includeLabels.length ? (retrospective ? patients : 'GMS patients') + ' matching ' : '') + description + '.',
    purpose: (retrospective ? 'Retrospective review only. Do not use for recall or patient contact. ' : '') +
      (incomplete ? holdNotice : finding ? 'Local case finder for clinical review only. No diagnosis is established.' : 'Local review at the run date.'),
    unit, include, titles, reports,
    folder: [`${incomplete ? 'INCOMPLETE - ' : ''}CAIP - ${area}${primary ? ' - QOF 2026-27' : ''}${retrospective ? ' - ' + scope : ''}`, finding ? '02 Case finding' : '01 Clinical review'],
    basis: 'Local draft. ' + (primary ? 'QOF v51 (2026/27) library, assessed at the run date. ' : '') + 'Unsuitable for payment claims.',
    sources: ['SystmOne Report Builder v1.6 https://github.com/JLHITS/systmone-report-builder/tree/5258acb1b2374933f5063ebc08b400e77730df6d',
      source, ...new Set(verified.map(s => s.source)), ...(primary ? [rules] : []), 'Cluster catalogue checked 1 January 2027 against QOF v51 and the 8 December 2026 code group release. Verify local membership and units.'],
    assumptions: [
      (retrospective ? `GMS registration status on every definition is ${scope}. This is a local cohort outside current QOF register counts. ` : 'Active GMS registrations only. ') +
        'Verify ages, time limits, missing results and exclusions locally.',
      'Rolling windows include both end dates. Latest means the latest matching entry across the record before applying its date filter.',
      ...completion,
      ...new Set(verified.map(s => s.caution)),
      ...[...definitions].map(([name, meaning]) => name + ' — ' + meaning),
      ...(terms.some(t => t.pressure) ? ['BP over means either value exceeds the threshold. Under requires both below.'] : []),
      ...(include.includes('CURRENT_SMOKER') ? ['Same-day conflicting codes can count. A later pack-year entry can remove a smoker.'] : []),
      ...new Set(include.map(key => registers[key].check).filter(Boolean)),
      ...(include.includes('COPD_REG') ? ['An eligible administrative code can qualify without a diagnosis. Check same-day resolutions.'] : []),
    ],
  };
  return { plan, completion, filename: `CAIP-${incomplete ? 'INCOMPLETE-' : ''}${area}-${retrospective ? scope.split(' + ').join('-') + '-' : ''}${finding ? 'Case-Finding' : standalone && primary ? 'Register' : 'Clinical-Review'}` };
}
