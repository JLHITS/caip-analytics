// Answers Neon's HTTP requests from an in-memory database, so the tests send
// their statements through the same driver, in the same format, as production.

import { neonConfig } from '@neondatabase/serverless';
import { createNeonDatabase } from '../../api/_lib/db/client.js';

const databases = new Map();

// Neon sends and receives every value as the text Postgres itself uses.
const asText = new Proxy({}, { get: () => (value) => value });
const ERROR_FIELDS = ['severity', 'code', 'detail', 'hint', 'schema', 'table', 'column', 'constraint'];

const reply = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
});

async function answer(_url, { headers, body }) {
  const { query, params } = JSON.parse(body);
  const pglite = databases.get(new URL(headers['Neon-Connection-String']).hostname);
  try {
    const result = await pglite.query(query, params, { rowMode: 'array', parsers: asText, serializers: asText });
    return reply(200, {
      command: query.trim().split(/\s/)[0].toUpperCase(),
      rowCount: result.affectedRows || result.rows.length,
      rowAsArray: true,
      fields: result.fields,
      rows: result.rows,
    });
  } catch (error) {
    return reply(400, {
      message: error.message,
      ...Object.fromEntries(ERROR_FIELDS.map((field) => [field, error[field]])),
    });
  }
}

/** The production client, talking to this PGlite instance instead of to Neon. */
export function neonOver(pglite) {
  neonConfig.fetchFunction = answer;
  const host = `test-${databases.size + 1}.local`;
  databases.set(host, pglite);
  return createNeonDatabase(`postgresql://test:test@${host}/caip`);
}
