// Inserts thousands of rows in a few statements by sending each column as an
// array, which is many times quicker than a statement for every row.

const ROWS_PER_STATEMENT = 2500;

// A Postgres array cannot hold arrays of different lengths, so list columns
// travel as JSON text and are turned back into arrays on arrival.
const isList = (type) => type.endsWith('[]');

/**
 * @param columns `[{ name, type }]`, with Postgres type names
 * @param rows    arrays of values in the same order as `columns`
 * @param suffix  what follows the SELECT, such as `ON CONFLICT … DO NOTHING`
 */
export async function insertRows(db, table, columns, rows, suffix = '') {
  const names = columns.map((column) => column.name).join(', ');
  const parameters = columns.map((column, index) => `$${index + 1}::${isList(column.type) ? 'text' : column.type}[]`);
  const values = columns.map((column) => (
    isList(column.type)
      ? `ARRAY(SELECT json_array_elements_text(input.${column.name}::json))`
      : `input.${column.name}`
  ));
  const sql = `
    INSERT INTO ${table} (${names})
    SELECT ${values.join(', ')}
    FROM unnest(${parameters.join(', ')}) AS input (${names})
    ${suffix}
  `;

  let inserted = 0;
  for (let start = 0; start < rows.length; start += ROWS_PER_STATEMENT) {
    const batch = rows.slice(start, start + ROWS_PER_STATEMENT);
    const { rowCount } = await db.query(sql, columns.map((column, index) => (
      batch.map((row) => (isList(column.type) ? JSON.stringify(row[index]) : row[index]))
    )));
    inserted += rowCount;
  }
  return inserted;
}
