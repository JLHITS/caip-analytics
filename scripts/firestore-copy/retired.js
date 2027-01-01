/** Keep a collection nothing uses any more exactly as it was. */
export const retired = (collection) => ({
  collection,
  held: `app.retired_documents WHERE collection = '${collection}'`,
  save: async (db, documents) => {
    await db.query(
      `INSERT INTO app.retired_documents (collection, id, data)
       SELECT $1, input.id, input.data FROM jsonb_to_recordset($2::jsonb) AS input (id text, data jsonb)
       ON CONFLICT (collection, id) DO NOTHING`,
      [collection, JSON.stringify(documents.map(({ id, data }) => ({ id, data })))],
    );
  },
});
