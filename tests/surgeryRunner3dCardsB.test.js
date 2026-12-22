import assert from 'node:assert/strict';
import test from 'node:test';
import { LEVELS } from '../src/games/surgery-runner-3d/engine/levels.js';
import { solveCard } from './helpers/surgeryRunnerSolver.js';

// Split over two files because the runner gives each file its own process.
for (const meta of LEVELS.filter((l) => l.mode !== 'boss' && l.world >= 2)) {
  test(`${meta.id} ${meta.name} has three cards that can all be collected`, () => {
    const level = meta.build();
    assert.equal(level.cardCount, 3);
    for (let n = 0; n < 3; n++) assert.ok(solveCard(level, n).solved, `card ${n + 1} is out of reach`);
  });
}
