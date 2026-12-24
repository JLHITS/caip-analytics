export const PREPROCESS_DATASETS = Object.freeze([
  'appointments',
  'telephony',
  'online-consultations',
  'workforce',
  'qof',
]);

const DATASET_ALIASES = Object.freeze({
  appointments: 'appointments',
  appointment: 'appointments',
  telephony: 'telephony',
  oc: 'online-consultations',
  'online-consultations': 'online-consultations',
  workforce: 'workforce',
  qof: 'qof',
});

const parseAllowedRemoval = (value) => {
  const match = String(value || '').trim().match(/^([^:]+):(\d{4}-(?:0[1-9]|1[0-2]))$/);
  if (!match) {
    throw new Error('--allow-remove-month must use <dataset>:YYYY-MM');
  }
  const dataset = DATASET_ALIASES[match[1].trim().toLowerCase()];
  if (!dataset) {
    throw new Error(`Unknown removal dataset "${match[1]}". Expected: ${PREPROCESS_DATASETS.join(', ')}`);
  }
  return { dataset, month: match[2] };
};

const parseDatasetList = (value) => {
  const requested = String(value || '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (requested.length === 0) throw new Error('--datasets requires at least one dataset');
  if (requested.includes('all')) return [...PREPROCESS_DATASETS];
  return requested.map((name) => {
    const canonical = DATASET_ALIASES[name];
    if (!canonical) {
      throw new Error(`Unknown dataset "${name}". Expected: ${PREPROCESS_DATASETS.join(', ')}, or all`);
    }
    return canonical;
  });
};

export function parsePreprocessOptions(argv = []) {
  let datasets = null;
  let verify = false;
  let help = false;
  const allowedRemovedMonths = Object.fromEntries(
    PREPROCESS_DATASETS.map((dataset) => [dataset, []]),
  );

  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    if (argument === '--appointments-only') {
      datasets = ['appointments'];
    } else if (argument === '--verify') {
      verify = true;
    } else if (argument === '--help' || argument === '-h') {
      help = true;
    } else if (argument === '--allow-remove-month') {
      index++;
      if (index >= argv.length) throw new Error('--allow-remove-month requires a value');
      const removal = parseAllowedRemoval(argv[index]);
      allowedRemovedMonths[removal.dataset].push(removal.month);
    } else if (argument.startsWith('--allow-remove-month=')) {
      const removal = parseAllowedRemoval(argument.slice('--allow-remove-month='.length));
      allowedRemovedMonths[removal.dataset].push(removal.month);
    } else if (argument === '--datasets') {
      index++;
      if (index >= argv.length) throw new Error('--datasets requires a value');
      datasets = parseDatasetList(argv[index]);
    } else if (argument.startsWith('--datasets=')) {
      datasets = parseDatasetList(argument.slice('--datasets='.length));
    } else {
      throw new Error(`Unknown preprocessing option: ${argument}`);
    }
  }

  const selected = [...new Set(datasets || PREPROCESS_DATASETS)];
  Object.keys(allowedRemovedMonths).forEach((dataset) => {
    allowedRemovedMonths[dataset] = [...new Set(allowedRemovedMonths[dataset])].sort();
  });
  return {
    datasets: selected,
    verify,
    help,
    allowedRemovedMonths,
    includes: (dataset) => selected.includes(dataset),
  };
}

export function preprocessUsage() {
  return [
    'Usage: node scripts/preprocess-data.js [options]',
    '',
    'Options:',
    '  --datasets=<list>       Comma-separated datasets or all',
    '  --appointments-only     Alias for --datasets=appointments',
    '  --verify                Re-read and verify published v2 artifacts',
    '  --allow-remove-month=<dataset>:YYYY-MM',
    '                          Explicitly allow one historical month removal (repeatable)',
    '  --help, -h              Show this help',
  ].join('\n');
}

export default { PREPROCESS_DATASETS, parsePreprocessOptions, preprocessUsage };
