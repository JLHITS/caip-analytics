// How Postgres values become JavaScript values.
//
// The node-postgres defaults return 64-bit counts and numerics as text, and turn
// a plain date into a Date at local midnight, which moves it a day during
// British Summer Time. CAIP's counts are far below the safe-integer limit, so
// numbers stay numbers and dates stay 'YYYY-MM-DD'.

import { types } from '@neondatabase/serverless';

export const INT8 = 20;
export const NUMERIC = 1700;
export const DATE = 1082;
export const DATE_ARRAY = 1182;
export const INT8_ARRAY = 1016;

const keep = (value) => value;

export const PARSERS = Object.freeze({
  [INT8]: Number,
  [NUMERIC]: Number,
  [DATE]: keep,
});

const splitArray = (convert) => (value) => (
  value === '{}' ? [] : value.slice(1, -1).split(',').map((item) => (item === 'NULL' ? null : convert(item)))
);

const ALL_PARSERS = {
  ...PARSERS,
  [INT8_ARRAY]: splitArray(Number),
  [DATE_ARRAY]: splitArray(keep),
};

export const driverTypes = {
  getTypeParser(oid, format) {
    return (format !== 'binary' && ALL_PARSERS[oid]) || types.getTypeParser(oid, format);
  },
};
