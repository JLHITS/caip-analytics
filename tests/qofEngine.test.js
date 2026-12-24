import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  AREAS, AREA_APART, CERVICAL, COMBINED_REGISTERS, ENGLAND_AVERAGE_LIST, FLAT, INDICATORS, INDICATOR_BY_CODE,
  POINT_VALUE, PREVIOUS_PAYS, PROXY_REGISTERS, REGISTERS, TOTAL_POINTS, VISITS,
} from '../src/utils/qof/rules.js';
import { achievedNeededFor, patientsToReach, patientsToStart, pointsFor } from '../src/utils/qof/money.js';
import {
  buildModel, buildPrevalence, countFor, nextSteps, patientRange, quickWins, sharesOf, valuePerRegisterPatient,
} from '../src/utils/qof/model.js';
import { balancingPayment, estimateAspiration, pointValueBreakdown } from '../src/utils/qof/income.js';
import { pointValueTable } from '../src/utils/qof/exports.js';
import { comparePace, shareBuilt, yearPosition } from '../src/utils/qof/pace.js';
import {
  DEFAULT_PLAN, FULL_TIME_HOURS, areaWorkload, assignTeam, planTeam, rosterFromWorkforce,
} from '../src/utils/qof/team.js';
import { buildNetwork } from '../src/utils/qof/pcn.js';
import { readQofReleases } from '../scripts/lib/qofArtifacts.js';
import { buildQofWording, WORDING_PATH } from '../scripts/build-qof-wording.js';
import { averagePractice, directory, index, loadPractice } from './helpers/qofData.js';

const near = (actual, expected, tolerance = 1e-6) => assert.ok(
  Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`,
);
const sum = (values) => values.reduce((total, value) => total + value, 0);

test('the 2026/27 framework adds up to 582 points: 437 clinical and 145 public health', () => {
  assert.equal(INDICATORS.length, 43);
  assert.equal(TOTAL_POINTS, 582);
  assert.equal(sum(INDICATORS.filter((row) => !AREAS[row.area].publicHealth).map((row) => row.points)), 437);
  INDICATORS.forEach((row) => {
    assert.ok(row.lower < row.upper && row.upper <= 100, row.code);
    assert.ok([FLAT, CERVICAL].includes(row.pays) || REGISTERS[row.pays] || COMBINED_REGISTERS[row.pays] || PROXY_REGISTERS[row.pays], row.code);
  });
  [...VISITS.flatMap((visit) => [...visit.codes, ...visit.apart.flat()]), ...Object.values(AREA_APART).flat(2)]
    .forEach((code) => assert.ok(INDICATOR_BY_CODE.has(code), code));
});

test('every published 2025/26 indicator has a payment rule and the official wording is current', () => {
  assert.deepEqual(Object.keys(index.years.at(-1).national.indicators).filter((code) => !PREVIOUS_PAYS[code]), []);
  assert.deepEqual(JSON.parse(readFileSync(WORDING_PATH, 'utf8')), buildQofWording());
  assert.deepEqual(Object.keys(buildQofWording().indicators).sort(), INDICATORS.map((row) => row.code).sort());
});

test('points are nothing at the lower threshold, full at the upper, and a straight line between', () => {
  assert.equal(pointsFor(20, 45, 45, 70), 0);
  assert.equal(pointsFor(20, 57.5, 45, 70), 10);
  assert.equal(pointsFor(20, 70, 45, 70), 20);
  assert.equal(pointsFor(20, 99, 45, 70), 20);
  assert.equal(pointsFor(20, null, 45, 70), 0);
});

test('the scoring gives every practice in England the 2025/26 points it was paid for', () => {
  const { meta, practices } = readQofReleases(fileURLToPath(new URL('../src/assets/qof', import.meta.url))).at(-1);
  // The one carried-over indicator whose limits moved for 2026/27.
  const upperLastYear = { AF006: 90 };
  let checked = 0;
  const carriedOver = Object.entries(meta.indicatorPoints).filter(([code, points]) => points > 0 && INDICATOR_BY_CODE.has(code));
  assert.ok(carriedOver.length >= 28);
  carriedOver.forEach(([code, points]) => {
    const { lower, upper } = INDICATOR_BY_CODE.get(code);
    practices.forEach(({ indicators }, odsCode) => {
      const { numerator, denominator, points: published } = indicators[code];
      if (!denominator || published === null) return;
      checked += 1;
      const ours = pointsFor(points, (numerator / denominator) * 100, lower, upperLastYear[code] ?? upper);
      if (Math.abs(ours - published) > 0.011) assert.fail(`${odsCode} ${code}: ${ours} is not ${published}`);
    });
  });
  assert.ok(checked > 160000);
});

test('patients needed are exact, including where floating point would ask for one too many', () => {
  // A vaccination baseline can be any fraction: 30.3 + 30 comes to 60.300000000000004.
  assert.equal(achievedNeededFor(30.3 + 30, 1000), 603);
  for (let denominator = 1; denominator <= 400; denominator += 1) {
    for (const threshold of [20, 35, 46, 57, 70, 85, 92, 97]) {
      const needed = achievedNeededFor(threshold, denominator);
      assert.ok(needed * 100 >= threshold * denominator, `${threshold}% of ${denominator}`);
      assert.ok((needed - 1) * 100 < threshold * denominator, `${threshold}% of ${denominator}`);
      // The first patient who earns anything has to go past the lower threshold.
      const start = patientsToStart(threshold, 0, denominator);
      assert.ok(start * 100 > threshold * denominator);
      assert.ok((start - 1) * 100 <= threshold * denominator);
    }
  }
  assert.equal(patientsToReach(50, 60, 100), 0);
  assert.equal(patientsToStart(40, 40, 100), 1);
});

test('a practice exactly at the England average is paid the plain point value for every point', () => {
  const model = buildModel(averagePractice());
  model.indicators.forEach((row) => near(row.pointValue, POINT_VALUE, 1e-6));
  near(model.totals.maximumValue, POINT_VALUE * TOTAL_POINTS, 1e-3);
  assert.equal(averagePractice().results.current.listSize, ENGLAND_AVERAGE_LIST);
});

test('twice the diabetes register doubles diabetes pay; list growth alone changes only the flat rates', () => {
  const base = averagePractice();
  const { count } = buildModel(base).registers.DM;
  const doubled = buildModel({ ...base, saved: { registers: { DM: { count: count * 2 } } } });
  near(doubled.byCode.get('DM020').pointValue, POINT_VALUE * 2, 1e-6);
  near(doubled.byCode.get('AST015').pointValue, POINT_VALUE, 1e-6);

  const grown = buildModel({ ...base, saved: { listSize: ENGLAND_AVERAGE_LIST * 2 } });
  near(grown.byCode.get('BP002').pointValue, POINT_VALUE * 2, 1e-6);
  near(grown.byCode.get('SMOK004').pointValue, POINT_VALUE * 2, 1e-6);
  near(grown.byCode.get('VI001').pointValue, POINT_VALUE * 2, 1e-6);
  near(grown.byCode.get('DM020').pointValue, POINT_VALUE, 1e-6);
  // Cervical screening is paid on women aged 25 to 64, not on list size.
  near(grown.byCode.get('CS005').pointValue, POINT_VALUE, 1e-6);
});

test('heart failure treatment is paid on the reduced ejection fraction register, not all heart failure', () => {
  const model = buildModel(loadPractice('A81001'));
  const { HF, HFLVSD } = model.registers;
  assert.ok(HFLVSD.count < HF.count);
  assert.equal(model.byCode.get('HF009').pays, 'HFLVSD');
  near(model.byCode.get('HF009').value + model.byCode.get('HF009').gapValue, 12 * model.pointValues.HFLVSD.value);
});

test('joined registers count people with two conditions once', () => {
  const { practice, results } = loadPractice('A81001');
  const year = results.current;
  const chol2 = countFor('CHOL2', year.registers, year);
  assert.equal(Math.round(chol2), year.indicators.CHOL004.denominator + year.indicators.CHOL004.pcas);
  const chol = countFor('CHOL', year.registers, year);
  near(chol, chol2 + 0.7 * year.registers.CKD, 1e-6);
  assert.ok(chol2 < year.registers.CHD + year.registers.STIA + year.registers.PAD, practice.name);
  assert.deepEqual(sharesOf('DM', year), { DM: 1 });
  assert.equal(countFor('CHOL2', { CHD: 10, STIA: 5 }, year), null);
});

test('replaced indicators pool patients instead of averaging percentages', () => {
  const { results, ...rest } = loadPractice('A81001');
  const { CHD015, STIA014 } = results.current.indicators;
  const row = buildModel({ results, ...rest }).byCode.get('CD001');
  assert.equal(row.numerator, CHD015.numerator + STIA014.numerator);
  assert.equal(row.denominator, CHD015.denominator + STIA014.denominator);
  near(row.percentage, (row.numerator / row.denominator) * 100);
  assert.equal(row.approximate, true);
});

test('every row and total agrees for a spread of real practices', () => {
  const sample = directory.practices.filter((practice, position) => position % 400 === 0).map((practice) => practice.odsCode);
  assert.ok(sample.length > 12);
  sample.forEach((odsCode) => {
    const model = buildModel(loadPractice(odsCode));
    near(model.totals.value + model.totals.gapValue, model.totals.maximumValue, 1e-6);
    near(sum(Object.values(model.areas).map((area) => area.value)), model.totals.value, 1e-6);
    near(sum(pointValueBreakdown(model).map((item) => item.value)), model.totals.value, 1e-6);
    near(model.clinical.points + model.publicHealth.points, model.totals.points, 1e-9);
    model.indicators.forEach((row) => {
      assert.ok(row.earned >= 0 && row.earned <= row.points + 1e-9, `${odsCode} ${row.code}`);
      assert.ok(Number.isFinite(row.value) && Number.isFinite(row.pointValue), `${odsCode} ${row.code}`);
      if (row.toFull === null) return;
      // Seeing exactly that many patients has to deliver full points.
      const reached = ((row.numerator + row.toFull) / row.denominator) * 100;
      const best = Math.max(
        pointsFor(row.points, reached, row.lower, row.upper),
        row.improvement?.available ? pointsFor(row.points, reached - row.improvement.baseline, INDICATOR_BY_CODE.get(row.code).improvement.from, INDICATOR_BY_CODE.get(row.code).improvement.to) : 0,
      );
      near(best, row.points, 1e-6);
      if (row.state === 'none') assert.ok(row.toStart >= 1 && row.toStart <= row.toFull, `${odsCode} ${row.code}`);
    });
  });
});

test('a practice with no published results is shown England averages, labelled as such', () => {
  const newcomer = directory.practices.find((practice) => !practice.shard && practice.listSize > 500);
  const model = buildModel({ practice: newcomer, results: null, index });
  assert.equal(model.hasPublished, false);
  assert.equal(model.basisCounts.published, undefined);
  assert.equal(model.byCode.get('DM020').basis, 'england');
  assert.equal(model.registers.HYP.basis, 'england');
  // Eligible patients come from England's share, never zero because a register is empty.
  ['VI001', 'BP002', 'CS005', 'SMOK002'].forEach((code) => assert.ok(model.byCode.get(code).denominator > 0, code));
  assert.equal(estimateAspiration(model), null);
  // England's own rate can't show who is missing, until the practice adds a register.
  assert.equal(buildPrevalence(model).known, false);
  assert.equal(buildPrevalence(buildModel({ practice: newcomer, results: null, index, saved: { registers: { DM: { count: 5 } } } })).known, true);
  assert.equal(buildPrevalence(buildModel(loadPractice('A81001'))).known, true);
});

test('the vaccination improvement route pays whichever is higher', () => {
  const base = averagePractice();
  base.results.current.indicators.VI003 = { numerator: 60, denominator: 100, pcas: 0, points: 0 };
  base.results.previous = { ...base.results.previous, indicators: { ...base.results.previous.indicators, VI003: { numerator: 50, denominator: 100, pcas: 0, points: 0 } } };
  // Baseline is the average of 50% and 60%. Gains pay from 5 to 30 percentage points.
  const at = (numerator) => buildModel({ ...base, saved: { indicators: { VI003: { numerator, denominator: 100, percentage: numerator } } } }).byCode.get('VI003');
  assert.equal(at(60).improvement.baseline, 55);
  assert.equal(at(60).earned, 0);
  near(at(72).earned, (18 * (17 - 5)) / 25);
  near(at(85).earned, 18);
  assert.equal(at(72).toFull, 13);
  // The standard route takes over when it is worth more.
  const high = buildModel({ ...base, saved: { baselines: { VI003: 90 }, indicators: { VI003: { numerator: 93, denominator: 100, percentage: 93 } } } }).byCode.get('VI003');
  near(high.earned, (18 * (93 - 81)) / 15);
  // No baseline in either year means no improvement route.
  base.results.previous.indicators.VI003 = undefined;
  assert.deepEqual(at(72).improvement, { available: false });
});

test('finding missing patients is worth exactly what the income model says it is', () => {
  const source = loadPractice('A81001');
  const model = buildModel(source);
  Object.keys(REGISTERS).filter((key) => REGISTERS[key].pays).forEach((key) => {
    const more = buildModel({ ...source, saved: { registers: { [key]: { count: model.registers[key].count + 10 } } } });
    // The eligible patients behind HF009 grow with its register, so only the price of a point is compared.
    const change = sum(model.indicators.map((row) => row.earned * (more.byCode.get(row.code).pointValue - row.pointValue)));
    near(change, 10 * valuePerRegisterPatient(model, key), 1e-6);
  });
  assert.ok(valuePerRegisterPatient(model, 'CHD') > 0, 'heart disease feeds blood pressure and cholesterol');
  assert.ok(valuePerRegisterPatient(model, 'PAD') > 0, 'PAD feeds cholesterol');
  assert.ok(valuePerRegisterPatient(model, 'CKD') > 0, 'CKD feeds CHOL003');
  assert.equal(valuePerRegisterPatient(model, 'DEP'), 0);
});

test('missing patients depend on the comparison chosen and the subset register is not counted twice', () => {
  const model = buildModel(loadPractice('C84023'));
  const similar = buildPrevalence(model);
  const england = buildPrevalence(model, { mode: 'england' });
  // A university practice looks far emptier against England than against other young lists.
  assert.ok(similar.missing < england.missing / 2);
  const custom = buildPrevalence(model, { mode: 'custom', custom: { DM: 10 } });
  const dm = custom.rows.find((row) => row.key === 'DM');
  assert.equal(dm.missing, Math.round(dm.base * 0.1) - dm.count);
  assert.equal(similar.missing, sum(similar.rows.filter((row) => row.pays && !row.subsetOf).map((row) => row.missing)));
  near(similar.value, sum(similar.rows.map((row) => row.value)));
});

test('registers are divided by the list they were counted against', () => {
  const { practice, results } = loadPractice('A81001');
  const { DM, AF } = buildModel({ practice, results, index }).registers;
  assert.equal(DM.base, results.current.cohorts.DM);
  assert.equal(AF.base, results.current.listSize);
  const own = buildModel({ practice, results, index, saved: { registers: { AF: { count: 120 } } } }).registers.AF;
  assert.equal(own.base, practice.listSize);
  assert.equal(own.basis, 'yours');
});

test('aspiration follows the 80% method and is calculated on last year’s results only', () => {
  const base = averagePractice();
  Object.values(base.results.current.indicators).forEach((item) => { item.points = 10; });
  const count = Object.keys(base.results.current.indicators).length;
  const { maximumPoints } = index.years.at(-1);
  const model = buildModel(base);
  const aspiration = estimateAspiration(model);
  // At the England average, prevalence is 1 and so is the population index.
  near(aspiration.annual, count * 10 * POINT_VALUE * 0.8 * (582 / maximumPoints), 1e-6);
  near(aspiration.monthly * 12, aspiration.annual);
  const edited = buildModel({ ...base, saved: { registers: { DM: { count: 5 } }, indicators: { DM020: { percentage: 0, numerator: 0, denominator: 100 } } } });
  near(estimateAspiration(edited).annual, aspiration.annual);
  assert.deepEqual(balancingPayment(100, 160), { earned: 100, balance: -60, monthlyRecovery: 5 });
  assert.equal(balancingPayment(100, 60).monthlyRecovery, 0);
});

test('pace allows for how long each record stays valid', () => {
  assert.equal(shareBuilt({ window: 12 }, 0.5), 0.5);
  assert.equal(shareBuilt({ window: 60 }, 0), 0.8);
  // Six-month windows have not opened before 1 October.
  assert.equal(shareBuilt({ window: 6 }, 0.5), 0);
  near(shareBuilt({ window: 6 }, 0.75), 0.5);
  assert.equal(shareBuilt({ window: 12, steady: true }, 0.1), 1);
  [6, 12, 24, 42, 60, 66].forEach((window) => assert.equal(shareBuilt({ window }, 1), 1));
});

test('the QOF year runs from 1 April to 31 March', () => {
  const early = yearPosition(new Date(2026, 3, 1));
  assert.equal(early.label, '2026/27');
  near(early.fraction, 0, 1e-9);
  assert.equal(early.daysLeft, 364);
  const last = yearPosition(new Date(2027, 2, 31, 18));
  assert.equal(last.label, '2026/27');
  assert.equal(last.daysLeft, 0);
  assert.equal(yearPosition(new Date(2027, 3, 1)).isToolYear, false);
});

test('pace compares uploaded figures with last year’s finish and leaves vaccinations out', () => {
  const source = loadPractice('A81001');
  const date = new Date(2026, 8, 30);
  const { fraction } = yearPosition(date);
  const finish = buildModel(source).byCode.get('AST015').percentage;
  const level = finish * shareBuilt({ window: 12 }, fraction);
  const saved = { indicators: { AST015: { percentage: level, numerator: null, denominator: null }, VI001: { percentage: 10, numerator: 1, denominator: 10 } } };
  const pace = comparePace(buildModel({ ...source, saved }), date);
  assert.deepEqual(pace.rows.map((row) => row.code), ['AST015']);
  near(pace.rows[0].difference, 0);
  assert.equal(pace.verdict, 'on');
  assert.equal(comparePace(buildModel(source), date).rows.length, 0);
});

test('visit groups add up gaps that cannot share a patient', () => {
  const rows = [{ code: 'HYP010', toFull: 40 }, { code: 'HYP011', toFull: 10 }, { code: 'DM036', toFull: 45 }];
  assert.deepEqual(patientRange(rows, [['HYP010', 'HYP011'], ['DM036', 'HYP011']]), { least: 55, most: 95 });
  assert.deepEqual(patientRange([], [['HYP010']]), { least: 0, most: 0 });
});

test('quick wins are small gaps, best value per patient first', () => {
  const rows = quickWins(buildModel(loadPractice('M85063')));
  rows.forEach((row) => assert.ok(row.toFull >= 1 && row.toFull <= 20 && !row.improvement));
  assert.deepEqual(rows.map((row) => row.code), [...rows].sort((a, b) => b.perPatient - a.perPatient).map((row) => row.code));
});

test('what to do first is always worth money, can be done, and is in value order when quick wins run out', () => {
  directory.practices.filter((_, position) => position % 500 === 0).forEach(({ odsCode }) => {
    const { rows, quick } = nextSteps(buildModel(loadPractice(odsCode)));
    assert.ok(rows.length <= 5);
    rows.forEach((row) => assert.ok(row.gapValue > 0.5 && row.toFull >= 1 && !row.improvement, `${odsCode} ${row.code}`));
    if (!quick) assert.deepEqual(rows, [...rows].sort((a, b) => b.gapValue - a.gapValue));
  });
});

test('the value of a point is a price, shown separately from the total earned at that price', () => {
  const model = buildModel(loadPractice('A81001'));
  const rows = pointValueBreakdown(model);
  const dm = rows.find((row) => row.key === 'DM');
  near(dm.pointValue, model.byCode.get('DM020').pointValue);
  near(dm.value, model.indicators.filter((row) => row.pays === 'DM').reduce((total, row) => total + row.value, 0), 1e-6);
  assert.ok(dm.value > dm.pointValue);
  const [heading, ...table] = pointValueTable(model);
  assert.equal(table.length, rows.length);
  const line = table.find(([name]) => name === 'Diabetes');
  near(line[heading.indexOf('£ per point')], dm.pointValue, 0.006);
  near(line[heading.indexOf('Worth now £')], dm.value, 0.51);
});

test('team costs follow patients, minutes, time saved and pay rates', () => {
  const model = buildModel(loadPractice('M85063'));
  const plan = { ...DEFAULT_PLAN, patients: { DM: 60 }, visits: { DM: [{ role: 'NURSE', minutes: 20 }] }, rates: { NURSE: 30 }, saving: 25 };
  const row = planTeam(model, plan).rows.find((item) => item.area === 'DM');
  assert.equal(row.hours, 15);
  assert.equal(row.cost, 450);
  // Seeing some of the patients earns only that share of the money.
  const full = areaWorkload(model, 'DM', 'gaps');
  near(row.income, full.value * (60 / full.patients));
  const extra = planTeam(model, { ...plan, patients: { DM: full.patients * 3 } }).rows.find((item) => item.area === 'DM');
  near(extra.income, full.value);
});

test('last year’s workload uses last year’s patients, whatever has been uploaded since', () => {
  const source = loadPractice('A81001');
  const before = areaWorkload(buildModel(source), 'AST', 'year').patients;
  const after = areaWorkload(buildModel({ ...source, saved: { indicators: { AST015: { percentage: 1, numerator: 2, denominator: 200 } } } }), 'AST', 'year').patients;
  assert.equal(before, source.results.current.indicators.AST007.numerator);
  assert.equal(after, before);
});

test('the rota never uses more hours than people have, and shows what is short', () => {
  const team = { rows: [
    { area: 'DM', name: 'Diabetes', visits: [{ role: 'NURSE', minutes: 20, hours: 30 }] },
    { area: 'VI', name: 'Vaccinations', visits: [{ role: 'NURSE', minutes: 15, hours: 20 }] },
    { area: 'MH', name: 'Severe mental illness', visits: [{ role: 'GP', minutes: 30, hours: 10 }] },
  ] };
  const roster = [
    { id: '1', name: 'All-rounder', role: 'NURSE', hoursPerWeek: 3, skills: ['DM', 'VI'] },
    { id: '2', name: 'Vaccinator', role: 'NURSE', hoursPerWeek: 2, skills: ['VI'] },
  ];
  const result = assignTeam(team, roster, 10);
  // The vaccinator covers vaccinations, leaving the all-rounder free for diabetes.
  assert.deepEqual(result.people.map((person) => person.used), [30, 20]);
  assert.equal(result.short, 10);
  const gp = result.roles.find((role) => role.role === 'GP');
  assert.equal(gp.short, 10);
  near(gp.wte, 10 / (10 * FULL_TIME_HOURS));
  assert.deepEqual(gp.areas, ['Severe mental illness']);
});

test('a roster can start from the published workforce', () => {
  const roster = rosterFromWorkforce([
    { roleGroup: 'NURSE', wte: 2 }, { roleGroup: 'GP_PARTNER', wte: 3 }, { roleGroup: 'GP_SALARIED', wte: 1 }, { roleGroup: 'HCA', wte: 0 },
  ]);
  assert.deepEqual(roster.map((person) => person.role), ['GP', 'NURSE']);
  assert.equal(roster[1].hoursPerWeek, 7.5);
});

test('a network compares real results only', () => {
  const pcnCode = loadPractice('A81001').practice.pcnCode;
  const members = directory.practices.filter((practice) => practice.pcnCode === pcnCode);
  const models = members.map((practice) => buildModel(loadPractice(practice.odsCode)));
  models.push(buildModel({ practice: { ...members[0], odsCode: 'Z99999', name: 'Brand New', shard: null }, results: null, index }));
  const network = buildNetwork(models);
  assert.equal(network.members.length, members.length + 1);
  assert.equal(network.measured.length, members.length);
  near(network.value, sum(models.slice(0, -1).map((model) => model.totals.value)));
  const asthma = network.indicators.find((row) => row.code === 'AST015');
  assert.equal(asthma.measured, members.length);
  assert.ok(asthma.lowest <= asthma.median && asthma.median <= asthma.highest);
  assert.equal(network.indicators.find((row) => row.code === 'OB005').measured, 0);
});
