/** Side-by-side figures for every practice in a network. */
import { INDICATORS, REGISTER_KEYS, REGISTERS } from './rules.js';
import { buildPrevalence } from './model.js';

const median = (values) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const sum = (values) => values.reduce((total, value) => total + (value || 0), 0);

/** @param models one buildModel() result per member practice */
export function buildNetwork(models, prevalenceOptions) {
  const members = models.map((model) => ({
    odsCode: model.practice.odsCode,
    name: model.practice.name,
    listSize: model.listSize,
    hasPublished: model.hasPublished,
    usesOwnFigures: model.usesOwnFigures,
    points: model.totals.points,
    value: model.totals.value,
    maximumValue: model.totals.maximumValue,
    gapValue: model.totals.gapValue,
    prevalence: buildPrevalence(model, prevalenceOptions),
    model,
  }));
  const measured = members.filter((member) => member.hasPublished || member.usesOwnFigures);

  const registers = REGISTER_KEYS.map((key) => {
    const cells = measured.map((member) => {
      const row = member.prevalence.rows.find((item) => item.key === key);
      return { odsCode: member.odsCode, name: member.name, rate: row.rate, count: row.count, base: row.base, missing: row.missing, value: row.value, target: row.target };
    });
    const base = sum(cells.map((cell) => cell.base));
    return {
      key,
      ...REGISTERS[key],
      cells,
      count: sum(cells.map((cell) => cell.count)),
      rate: base > 0 ? (sum(cells.map((cell) => cell.count)) / base) * 100 : null,
      englandRate: measured[0]?.model.registers[key].englandRate ?? null,
      missing: sum(cells.map((cell) => cell.missing)),
      value: sum(cells.map((cell) => cell.value)),
    };
  });

  // Only real results are compared; an England average standing in for a practice says nothing about it.
  const indicators = INDICATORS.map((indicator) => {
    const cells = measured.map((member) => {
      const row = member.model.byCode.get(indicator.code);
      const real = row.basis === 'yours' || row.basis === 'published';
      return {
        odsCode: member.odsCode,
        name: member.name,
        percentage: real ? row.percentage : null,
        toFull: row.toFull,
        gapValue: row.gapValue,
        state: row.state,
      };
    });
    const known = cells.filter((cell) => cell.percentage !== null);
    const values = known.map((cell) => cell.percentage);
    const best = known.reduce((top, cell) => (!top || cell.percentage > top.percentage ? cell : top), null);
    return {
      ...indicator,
      cells,
      measured: values.length,
      median: median(values),
      lowest: values.length ? Math.min(...values) : null,
      highest: values.length ? Math.max(...values) : null,
      spread: values.length ? Math.max(...values) - Math.min(...values) : 0,
      best,
      gapValue: sum(cells.map((cell) => cell.gapValue)),
    };
  });

  return {
    members,
    measured,
    listSize: sum(members.map((member) => member.listSize)),
    value: sum(measured.map((member) => member.value)),
    maximumValue: sum(measured.map((member) => member.maximumValue)),
    gapValue: sum(measured.map((member) => member.gapValue)),
    missing: sum(measured.map((member) => member.prevalence.missing)),
    missingValue: sum(measured.map((member) => member.prevalence.value)),
    registers,
    indicators,
  };
}
