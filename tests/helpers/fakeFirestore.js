// A small in-memory stand-in for the Firebase Admin Firestore API, covering
// the calls the scheduled-analysis code makes: documents, sub-collections,
// equality and `in` queries, ordering, limits, batches and transactions.

const clone = value => (value === undefined ? undefined : structuredClone(value));

let autoId = 0;

function compare(a, b) {
  const left = a instanceof Date ? a.getTime() : a;
  const right = b instanceof Date ? b.getTime() : b;
  if (left === right) return 0;
  if (left === undefined || left === null) return -1;
  if (right === undefined || right === null) return 1;
  return left < right ? -1 : 1;
}

export function createFakeFirestore(initial = {}) {
  const store = new Map(Object.entries(initial).map(([path, data]) => [path, clone(data)]));
  const stats = { reads: 0, writes: 0 };

  const parentOf = path => path.split('/').slice(0, -1).join('/');

  function docSnapshot(ref) {
    stats.reads += 1;
    const data = store.get(ref.path);
    return { id: ref.id, ref, exists: data !== undefined, data: () => clone(data) };
  }

  function docRef(path) {
    const id = path.split('/').at(-1);
    const ref = {
      id,
      path,
      async get() { return docSnapshot(ref); },
      async set(data, options = {}) { writeSet(path, data, options); },
      async update(data) { writeUpdate(path, data); },
      async delete() { store.delete(path); stats.writes += 1; },
      collection: name => collectionRef(`${path}/${name}`),
    };
    return ref;
  }

  function writeSet(path, data, { merge = false } = {}) {
    stats.writes += 1;
    store.set(path, merge ? { ...(store.get(path) || {}), ...clone(data) } : clone(data));
  }

  function writeUpdate(path, data) {
    if (!store.has(path)) {
      const error = new Error(`No document to update: ${path}`);
      error.code = 5;
      throw error;
    }
    stats.writes += 1;
    store.set(path, { ...store.get(path), ...clone(data) });
  }

  function query(collectionPath, { filters = [], order = null, max = null } = {}) {
    const run = () => {
      let docs = [...store.keys()]
        .filter(path => parentOf(path) === collectionPath)
        .map(path => docRef(path))
        .filter(ref => filters.every(({ field, op, value }) => {
          const actual = store.get(ref.path)?.[field];
          if (op === '==') return compare(actual, value) === 0;
          if (op === 'in') return value.some(item => compare(actual, item) === 0);
          throw new Error(`Unsupported operator ${op}`);
        }));
      if (order) {
        docs.sort((a, b) => compare(store.get(a.path)?.[order.field], store.get(b.path)?.[order.field])
          * (order.direction === 'desc' ? -1 : 1));
      }
      if (max != null) docs = docs.slice(0, max);
      return docs;
    };
    return {
      where: (field, op, value) => query(collectionPath, { filters: [...filters, { field, op, value }], order, max }),
      orderBy: (field, direction = 'asc') => query(collectionPath, { filters, order: { field, direction }, max }),
      limit: n => query(collectionPath, { filters, order, max: n }),
      select: () => query(collectionPath, { filters, order, max }),
      count: () => ({ get: async () => ({ data: () => ({ count: run().length }) }) }),
      async get() {
        const docs = run().map(ref => docSnapshot(ref));
        return { docs, empty: docs.length === 0, size: docs.length };
      },
    };
  }

  function collectionRef(path) {
    return {
      ...query(path),
      path,
      doc: (id) => {
        autoId += 1;
        return docRef(`${path}/${id || `auto${autoId}`}`);
      },
      async add(data) {
        autoId += 1;
        const ref = docRef(`${path}/auto${autoId}`);
        writeSet(ref.path, data);
        return ref;
      },
    };
  }

  const db = {
    store,
    stats,
    collection: name => collectionRef(name),
    batch() {
      const ops = [];
      return {
        set: (ref, data, options) => ops.push(() => writeSet(ref.path, data, options)),
        update: (ref, data) => ops.push(() => writeUpdate(ref.path, data)),
        delete: ref => ops.push(() => { store.delete(ref.path); stats.writes += 1; }),
        async commit() { ops.forEach(op => op()); },
      };
    },
    async runTransaction(work) {
      const ops = [];
      const result = await work({
        get: async ref => docSnapshot(ref),
        set: (ref, data, options) => ops.push(() => writeSet(ref.path, data, options)),
        update: (ref, data) => ops.push(() => writeUpdate(ref.path, data)),
        delete: ref => ops.push(() => { store.delete(ref.path); stats.writes += 1; }),
      });
      ops.forEach(op => op());
      return result;
    },
    /** Test helper: the stored data at a path. */
    get: path => clone(store.get(path)),
    /** Test helper: every document directly inside a collection path. */
    list: collectionPath => [...store.entries()]
      .filter(([path]) => parentOf(path) === collectionPath)
      .map(([path, data]) => ({ id: path.split('/').at(-1), ...clone(data) })),
  };
  return db;
}
