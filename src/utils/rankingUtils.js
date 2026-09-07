/**
 * Return a competition rank ("1, 2, 2, 4") so equal metric values receive
 * the same position. `items` must already contain only eligible peers.
 */
export function getCompetitionRank(
  items,
  targetId,
  getValue,
  direction = 'desc',
  getId = item => item.odsCode,
) {
  const target = items.find(item => getId(item) === targetId);
  if (!target) return null;

  const targetValue = getValue(target);
  if (!Number.isFinite(targetValue)) return null;

  const isBetter = direction === 'asc'
    ? (item) => getValue(item) < targetValue
    : (item) => getValue(item) > targetValue;
  return items.filter(isBetter).length + 1;
}

/**
 * Convert a rank into the percentage normally described as "top X%".
 * The minimum of 1 prevents a first-place practice being displayed as top 0%.
 */
export function calculateTopPercentage(rank, total, decimals = 0) {
  if (!Number.isInteger(rank) || rank < 1 || !Number.isInteger(total) || total < 1 || rank > total) {
    return null;
  }
  const factor = 10 ** decimals;
  const rounded = Math.round(((rank / total) * 100) * factor) / factor;
  const result = Math.max(1 / factor, rounded);
  return decimals > 0 ? result.toFixed(decimals) : result;
}
