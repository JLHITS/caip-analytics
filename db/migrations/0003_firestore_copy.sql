-- Collections from Firestore that no part of CAIP uses any more, kept as they were.
CREATE TABLE app.retired_documents (
  collection text NOT NULL,
  id text NOT NULL,
  data jsonb NOT NULL,
  PRIMARY KEY (collection, id)
);

-- Where the one-off copy out of Firestore has got to (scripts/copy-from-firestore.js).
-- A later migration drops this once the move is complete.
CREATE TABLE app.firestore_copies (
  collection text PRIMARY KEY,
  documents integer NOT NULL DEFAULT 0,
  position jsonb,
  finished_at timestamptz
);
COMMENT ON COLUMN app.firestore_copies.position IS 'The last document copied from a collection that only ever grows, so the next run carries on from there.';
