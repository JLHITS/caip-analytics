import assert from 'node:assert/strict';
import test from 'node:test';
import { LEVELS } from '../src/games/surgery-runner-3d/engine/levels.js';
import { solveHard } from './helpers/surgeryRunnerSolver.js';

// Very hard is the idea. Impossible is not, even for a hero with no power.
// Split over two files because the runner gives each file its own process.
for (const meta of LEVELS.filter((l) => l.world >= 2)) {
  test(`${meta.id} ${meta.name} can be finished in hard mode`, () => {
    assert.ok(solveHard(meta.build()).solved, 'no way through was found');
  });
}
