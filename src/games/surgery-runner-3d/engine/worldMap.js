/** The Isle of Wellbeing: where each level sits and how the paths join up. */
export const REGIONS = [
  { x: -42, z: 13, r: 19 },
  { x: -17, z: -9, r: 18 },
  { x: 5, z: 13, r: 18 },
  { x: 29, z: -7, r: 18 },
  { x: 53, z: 11, r: 20 },
];

export const NODES = [
  { id: 'start', kind: 'start', x: -55, z: 17, world: 0 },
  { id: '1-1', kind: 'level', x: -48, z: 15, world: 0 },
  { id: '1-2', kind: 'level', x: -40, z: 9.5, world: 0 },
  { id: '1-3', kind: 'boss', x: -31, z: 13, world: 0 },
  { id: 'cafe-1', kind: 'cafe', x: -28, z: 20, world: 0, name: 'The Coffee Room' },
  { id: '2-1', kind: 'level', x: -25, z: 1, world: 1 },
  { id: '2-2', kind: 'level', x: -18, z: -8, world: 1 },
  { id: '2-3', kind: 'boss', x: -8, z: -7, world: 1 },
  { id: '3-1', kind: 'level', x: -3, z: 4, world: 2 },
  { id: '3-2', kind: 'level', x: 3, z: 13, world: 2 },
  { id: '3-3', kind: 'boss', x: 13, z: 14, world: 2 },
  { id: 'cafe-2', kind: 'cafe', x: 20, z: 19, world: 2, name: 'The Staff Kitchen' },
  { id: '4-1', kind: 'level', x: 19, z: 4, world: 3 },
  { id: '4-2', kind: 'level', x: 26, z: -6, world: 3 },
  { id: '4-3', kind: 'boss', x: 37, z: -7, world: 3 },
  { id: '5-1', kind: 'level', x: 43, z: 3, world: 4 },
  { id: '5-2', kind: 'level', x: 49, z: 13, world: 4 },
  { id: '5-3', kind: 'boss', x: 60, z: 12, world: 4 },
];

// Each path opens once the node it leads from has been cleared.
export const EDGES = [
  ['start', '1-1'],
  ['1-1', '1-2'],
  ['1-2', '1-3'],
  ['1-3', 'cafe-1'],
  ['1-3', '2-1'],
  ['2-1', '2-2'],
  ['2-2', '2-3'],
  ['2-3', '3-1'],
  ['3-1', '3-2'],
  ['3-2', '3-3'],
  ['3-3', 'cafe-2'],
  ['3-3', '4-1'],
  ['4-1', '4-2'],
  ['4-2', '4-3'],
  ['4-3', '5-1'],
  ['5-1', '5-2'],
  ['5-2', '5-3'],
];

export const nodeById = (id) => NODES.find((n) => n.id === id);

const cleared = (id, done) => nodeById(id).kind === 'start' || nodeById(id).kind === 'cafe' || Boolean(done[id]);
export const edgeOpen = ([a], done) => cleared(a, done);

export function neighbours(id, done) {
  return EDGES.filter((e) => e.includes(id) && edgeOpen(e, done)).map(([a, b]) => (a === id ? b : a));
}

export function unlocked(id, done) {
  return id === 'start' || EDGES.some((e) => e[1] === id && edgeOpen(e, done));
}

/** The neighbour that lies closest to the pressed direction. */
export function step(id, dx, dz, done) {
  const from = nodeById(id);
  let best = null;
  let bestDot = 0.3;
  neighbours(id, done).forEach((n) => {
    const to = nodeById(n);
    const len = Math.hypot(to.x - from.x, to.z - from.z);
    const dot = ((to.x - from.x) * dx + (to.z - from.z) * dz) / len;
    if (dot > bestDot) {
      bestDot = dot;
      best = n;
    }
  });
  return best;
}

/** Shortest walk between two nodes along open paths, or null. */
export function route(from, to, done) {
  const queue = [[from]];
  const seen = new Set([from]);
  while (queue.length) {
    const path = queue.shift();
    const last = path[path.length - 1];
    if (last === to) return path;
    neighbours(last, done).forEach((n) => {
      if (!seen.has(n)) {
        seen.add(n);
        queue.push([...path, n]);
      }
    });
  }
  return null;
}
