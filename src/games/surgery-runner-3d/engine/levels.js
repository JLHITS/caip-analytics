import { T } from './constants.js';
import { LevelBuilder } from './builder.js';

/**
 * The fifteen levels. dy is tiles above the ground of the current segment.
 * The hero is 1.5 tall and jumps a little over 4 tiles from a standstill.
 */

const make = (meta, fn) => {
  let built;
  return {
    ...meta,
    build: () => {
      if (!built) {
        const b = new LevelBuilder(meta);
        fn(b);
        built = b.build();
      }
      return built;
    },
  };
};

const finish = (b, top = 3) =>
  b.seg(26, top, (s) => {
    s.steel(4, 0, 1, 1).steel(5, 0, 1, 2).steel(6, 0, 1, 3).steel(7, 0, 1, 4);
    s.goal(14);
  });

const bossRoom = (kind, extra) => (b) => {
  const floor = 3;
  b.seg(2, 18);
  b.seg(8, floor, (s) => {
    s.spawn(2);
    s.rx(5, 3, 'coffee', 'pills');
  });
  b.seg(24, floor, (s) => {
    s.arena = { x0: s.ox - 8, x1: s.ox + 24, floor };
    s.boss(kind, 15, kind === 'superbug' ? 5 : 0);
    if (extra) extra(s);
  });
  b.seg(2, 18);
};

// ===== World 1: Surgery Street ===============================================

const morningSurgery = make(
  {
    id: '1-1',
    name: 'Morning Surgery',
    world: 0,
    theme: 'village',
    mode: 'run',
    par: 150,
    music: 'village',
    blurb: 'A gentle start. The first patient is at 8.30, which means they arrived at 8.05.',
  },
  (b) => {
    b.seg(18, 3, (s) => {
      s.spawn(4).sign(7, 'move').sign(13, 'jump');
      s.row(10, 1, 3);
    });
    b.seg(22, 3, (s) => {
      s.rx(3, 3).crate(6, 3).rx(7, 3, 'coffee').crate(8, 3).rx(9, 3).crate(10, 3);
      s.rx(8, 7, 'coin');
      s.foe('germ', 9).foe('germ', 17);
      s.row(14, 0, 4);
    });
    b.seg(6, 5, (s) => {
      s.arc(0, 1, 6, 2);
    });
    b.gap(3, (s) => s.arc(0, 2, 3, 1));
    b.seg(16, 4, (s) => {
      s.foe('germ', 5).foe('germ', 7).foe('germ', 12);
      s.shelf(5, 3, 4).row(5, 4, 4);
      s.shelf(10, 6, 3).card(11, 7);
    });
    b.gap(4, (s) => s.arc(0, 2, 4, 2));
    b.seg(20, 3, (s) => {
      s.sign(2, 'pound');
      s.crate(6, 0, 3, 1).crate(7, 1, 1, 1);
      s.tube(12, 2, 'a', 'b').foe('phone', 17);
      s.rx(16, 3, 'coin').rx(17, 3, 'pills').rx(18, 3, 'coin');
    });
    b.seg(10, 3, (s) => {
      s.check(3);
      s.foe('letter', 9, 3);
    });
    b.gap(3);
    b.seg(4, 5, (s) => s.row(0, 1, 4));
    b.gap(4, (s) => s.mover(0.5, -1, { w: 3, up: 3, period: 4 }));
    b.seg(14, 7, (s) => {
      s.foe('clip', 8).foe('germ', 12);
      s.row(3, 1, 5).spring(1);
      s.shelf(1, 7, 4).row(1, 8, 4).card(5, 8.5);
    });
    b.seg(12, 4, (s) => {
      s.foe('germ', 5).foe('germ', 8);
      s.rx(5, 3, 'coin').rx(6, 3, 'power').rx(7, 3, 'coin');
    });
    b.gap(4, (s) => s.arc(0, 1, 4, 2));
    b.seg(16, 3, (s) => {
      s.foe('letter', 8, 2).foe('phone', 11);
      s.tube(13, 3, 'c');
      s.row(4, 0, 6);
    });
    finish(b);
    b.room('clinic');
    b.seg(1, 14);
    b.seg(20, 3, (s) => {
      s.tube(1, 1, 'b');
      s.block(5, 1, 8, 3).card(9, 5);
      s.shelf(7, 4, 5);
      s.rx(14, 3, 'locum');
      s.tube(17, 2, 'd', 'c');
    });
    b.seg(1, 14);
  },
);

const phoneRush = make(
  {
    id: '1-2',
    name: 'The 8am Phone Rush',
    world: 0,
    theme: 'clinic',
    mode: 'chase',
    scrollSpeed: 5.4,
    par: 90,
    music: 'rush',
    blurb: 'The lines open at 8. You are caller number 47. Do not let the queue catch you.',
  },
  (b) => {
    b.seg(24, 3, (s) => {
      s.spawn(12).sign(15, 'run').row(16, 0, 8);
    });
    b.seg(12, 3, (s) => {
      s.foe('phone', 6);
      s.rx(3, 3, 'coffee').crate(8, 0, 2, 1).row(8, 1, 2);
    });
    b.gap(4, (s) => s.arc(0, 1, 4, 2));
    b.seg(10, 4, (s) => {
      s.foe('germ', 6).crate(3, 0, 1, 2).row(6, 0, 3);
    });
    b.gap(3);
    b.seg(8, 6, (s) => {
      s.row(1, 0, 5).foe('phone', 6);
    });
    b.gap(5, (s) => s.shelf(1, -1, 3).row(1, 0, 3));
    b.seg(14, 3, (s) => {
      s.steel(3, 0, 1, 1).steel(7, 0, 1, 2).foe('germ', 5).row(9, 0, 4);
      s.shelf(8, 4, 3).shelf(4, 7, 3).card(5, 8);
    });
    b.gap(4, (s) => s.faller(1, -1, 2));
    b.seg(6, 3, (s) => s.foe('phone', 3));
    b.gap(9, (s) => s.mover(0.5, -1, { w: 3, dx: 2, period: 3 }).mover(5, 0, { w: 3, up: 2, period: 3.4 }).row(1, 2, 7));
    b.seg(12, 4, (s) => {
      s.check(2);
      s.foe('germ', 7).foe('germ', 9);
      s.rx(6, 3, 'coin').rx(7, 3, 'boots').rx(8, 3, 'coin');
    });
    b.gap(3);
    b.seg(10, 5, (s) => {
      s.sharps(4, 2).arc(2, 1, 6, 2);
      s.foe('letter', 9, 3);
    });
    b.gap(4, (s) => s.arc(0, 1, 4, 1));
    b.seg(6, 3, (s) => s.spring(3).col(3, 3, 5));
    b.seg(10, 8, (s) => {
      s.row(1, 0, 7).foe('phone', 6);
      s.card(4, 4);
      s.shelf(3, 3, 3);
    });
    b.gap(5, (s) => s.shelf(1, -3, 3));
    b.seg(14, 3, (s) => {
      s.crate(3, 0, 2, 2).crate(9, 0, 1, 3).foe('germ', 6).row(10, 0, 4);
    });
    b.gap(4);
    b.seg(4, 4);
    b.gap(4, (s) => s.arc(0, 1, 4, 2).shelf(1, -4, 2).card(1, -3));
    b.seg(10, 4, (s) => {
      s.sharps(5, 1).foe('phone', 8);
    });
    finish(b);
  },
);

const switchboard = make(
  {
    id: '1-3',
    name: 'The Switchboard',
    world: 0,
    theme: 'clinic',
    mode: 'boss',
    boss: 'switchboard',
    par: 90,
    music: 'boss',
    blurb: 'Your call is important to us. It is also extremely angry.',
  },
  bossRoom('switchboard', (s) => {
    s.shelf(3, 3, 3).shelf(17, 3, 3);
  }),
);

// ===== World 2: Paperwork Peaks ==============================================

const archive = make(
  {
    id: '2-1',
    name: 'The Lloyd George Archive',
    world: 1,
    theme: 'archive',
    mode: 'run',
    dark: true,
    par: 190,
    music: 'archive',
    blurb: 'Seventy years of brown envelopes, no working lights. Something down here Did Not Attend.',
  },
  (b) => {
    b.seg(14, 3, (s) => {
      s.spawn(3).row(7, 0, 4);
    });
    b.seg(16, 3, (s) => {
      s.earth(5, 0, 3, 2).earth(9, 0, 4, 3);
      s.row(5, 2, 3).row(9, 3, 4);
      s.foe('ghost', 14, 3);
    });
    b.gap(4, (s) => s.faller(1, -1, 2));
    b.seg(14, 4, (s) => {
      s.rx(4, 3, 'coin').rx(5, 3, 'coffee', 'pills').rx(6, 3, 'coin');
      s.foe('clip', 8).foe('ghost', 11, 3, { phase: 2 });
    });
    b.gap(7, (s) => s.shelf(1, 1, 2).shelf(4, 3, 2).coin(1, 2).coin(5, 4));
    b.seg(12, 7, (s) => {
      s.foe('clip', 7).row(3, 0, 3);
      s.crate(9, 0, 3, 3);
      s.shelf(2, 4, 3).card(3, 5);
    });
    b.gap(3);
    b.seg(18, 3, (s) => {
      s.foe('ghost', 6, 3).foe('ghost', 13, 4, { phase: 3 });
      s.stamp(6, { up: 6 }).stamp(12, { up: 6 });
      s.row(6, 0, 2).row(12, 0, 2);
    });
    b.seg(10, 3, (s) => {
      s.check(2);
      s.tube(6, 2, 'a', 'b');
    });
    b.gap(5, (s) => s.mover(0, 0, { w: 2, dx: 3, period: 4 }));
    b.seg(4, 5, (s) => s.foe('fax', 2));
    b.gap(5, (s) => s.faller(0, 0, 2).faller(3, 1, 2).coin(1, 2).coin(3, 3));
    b.seg(12, 6, (s) => {
      s.foe('letter', 10, 2).foe('letter', 12, 3.4, { phase: 2 });
      s.sharps(5, 2).arc(3, 1, 6, 2);
      s.rx(9, 3, 'magnet');
    });
    b.seg(14, 3, (s) => {
      s.block(3, 0, 8, 2);
      s.foe('clip', 6).foe('clip', 11);
      s.crate(6, 3, 5, 1).rx(8, 7, 'power');
    });
    b.gap(4);
    b.seg(6, 5, (s) => s.foe('ghost', 4, 3));
    b.gap(6, (s) => s.shelf(1, 1, 1).shelf(4, 2, 1).card(4, 6).mover(3, 3.5, { w: 2, up: 1, period: 4 }));
    b.seg(14, 4, (s) => {
      s.stamp(3, { up: 6 }).stamp(8, { up: 6 });
      s.foe('fax', 12);
      s.tube(10, 1, 'c');
    });
    finish(b);
    b.room('archive');
    b.seg(1, 14);
    b.seg(22, 3, (s) => {
      s.tube(1, 1, 'b');
      s.shelf(5, 2, 3).shelf(9, 4, 3).shelf(5, 6, 3);
      s.row(5, 3, 3).row(9, 5, 3).card(6, 7).block(13, 0, 4, 4);
      s.rx(6, 10, 'locum');
      s.tube(19, 2, 'd', 'c');
    });
    b.seg(1, 14);
  },
);

const inboxTower = make(
  {
    id: '2-2',
    name: 'Inbox Tower',
    world: 1,
    theme: 'tower',
    mode: 'climb',
    scrollSpeed: 0.95,
    h: 92,
    par: 130,
    music: 'climb',
    blurb: 'You have 4,312 unread documents and the pile is rising. Climb.',
  },
  (b) => {
    const W = 24;
    b.seg(2, 91);
    b.seg(W, 3, (s) => {
      s.spawn(4).sign(7, 'climb');
      const at = (row, fn) => {
        s.gy = row;
        fn();
      };
      at(3, () => {
        s.row(9, 0, 4).shelf(12, 3, 5).shelf(4, 5, 5).row(4, 6, 5).shelf(12, 8, 5).foe('germ', 14, 9);
      });
      at(11, () => {
        s.shelf(5, 3, 4).shelf(0, 6, 4).coin(1, 7).shelf(7, 8, 4).rx(8, 12, 'coffee', 'boots').foe('letter', 20, 7);
      });
      at(19, () => {
        s.shelf(14, 3, 6).foe('clip', 17, 4).col(16, 4, 3).shelf(20, 6, 4).card(22, 7).shelf(12, 7, 4);
      });
      at(27, () => {
        s.mover(4, 2, { w: 3, dx: 5, period: 5 }).shelf(1, 4, 3).row(1, 5, 3).shelf(6, 7, 5).foe('phone', 8, 8).shelf(13, 9, 4);
      });
      at(37, () => {
        s.check(15, 0).shelf(18, 2, 5).row(18, 3, 5).shelf(10, 4, 5).shelf(3, 7, 5).foe('germ', 5, 8).foe('letter', 22, 6);
      });
      at(45, () => {
        s.faller(10, 1, 3).faller(15, 3, 3).coin(11, 3).coin(16, 5).shelf(19, 6, 5).foe('fax', 22, 7).shelf(11, 8, 5);
      });
      at(54, () => {
        s.shelf(4, 2, 5)
          .foe('clip', 6, 3)
          .shelf(0, 5, 3)
          .card(1, 6)
          .mover(4, 6, { w: 3, up: 4, period: 5 })
          .col(5, 8, 4)
          .shelf(10, 9, 5);
      });
      at(64, () => {
        s.shelf(17, 2, 6)
          .foe('phone', 20, 3)
          .rx(19, 6, 'pills')
          .shelf(10, 5, 5)
          .foe('letter', 2, 6, { speed: 2.6 })
          .spring(12, 6);
      });
      at(74, () => {
        s.shelf(3, 3, 5).row(3, 4, 5).shelf(14, 5, 4).shelf(20, 3, 4).card(22, 9).shelf(19, 8, 5).shelf(8, 8, 5);
      });
    });
    b.seg(8, 82, (s) => {
      s.row(1, 0, 3);
    });
    b.seg(18, 82, (s) => {
      s.goal(6);
    });
    b.seg(1, 91);
  },
);

const printzilla = make(
  {
    id: '2-3',
    name: 'Printzilla',
    world: 1,
    theme: 'archive',
    mode: 'boss',
    boss: 'printzilla',
    par: 110,
    music: 'boss',
    blurb: 'PC LOAD LETTER. It wants A5. Nobody has ever had A5.',
  },
  bossRoom('printzilla', (s) => {
    s.shelf(1, 3, 3).shelf(18, 3, 3);
  }),
);

// ===== World 3: The Bloodstream ==============================================

const swimWalls = (b, x0, x1, profile) => {
  for (let x = x0; x < x1; x++) {
    const [lo, hi] = profile(x);
    for (let y = 0; y < lo; y++) b.put(x, y, T.GROUND);
    for (let y = hi; y < b.h; y++) b.put(x, y, T.GROUND);
  }
};

const bloodstream = make(
  {
    id: '3-1',
    name: 'Vaccine Voyage',
    world: 2,
    theme: 'blood',
    mode: 'swim',
    par: 150,
    music: 'blood',
    blurb: 'Shrunk to the size of a dose and sent in to help. Mind the viruses.',
  },
  (b) => {
    b.gap(172, (s) => {
      s.gy = 0;
      swimWalls(b, 0, 172, (x) => {
        const lo = 2 + Math.round(1.6 + Math.sin(x * 0.13) * 1.4 + (x > 60 && x < 84 ? 2 : 0));
        const hi = 16 - Math.round(1 + Math.sin(x * 0.17 + 2) * 1 + (x > 110 && x < 134 ? 2 : 0));
        return [lo, hi];
      });
      s.spawn(5, 8).sign(9, 'swim', 5);
      s.arc(12, 7, 8, 2);
      s.foe('virus', 24, 8, { dy: 2.4 }).foe('virus', 31, 9, { dy: 2.4, phase: 3 });
      s.rx(27, 8, 'coffee', 'pills');
      s.row(35, 6, 5).foe('rod', 48, 7).foe('rod', 54, 10);
      s.steel(44, 4, 2, 4).steel(44, 11, 2, 4).row(43, 9, 4);
      s.steel(56, 8, 2, 7).card(58, 12.6);
      s.foe('virus', 66, 9, { dx: 2, dy: 0 }).foe('virus', 72, 11, { dy: 2 });
      s.block(76, 9, 5, 3).foe('rod', 90, 9, { speed: -3.6 }).foe('rod', 96, 6);
      s.check(84, 6);
      s.rx(92, 9, 'pills').rx(93, 9, 'coin').rx(94, 9, 'coin');
      s.steel(102, 3, 2, 5).steel(107, 9, 2, 6).steel(112, 3, 2, 5);
      s.row(103, 9, 2).col(110, 6, 4);
      s.foe('virus', 105, 8, { dy: 3 }).foe('virus', 110, 8, { dy: 3, phase: 3.1 });
      s.card(114, 5.4);
      s.foe('virus', 121, 8, { dx: 2.4, dy: 2.4 }).foe('virus', 121, 8, { dx: 2.4, dy: 2.4, phase: 3.14 });
      s.rx(121, 8, 'magnet').arc(125, 6, 7, 3);
      s.foe('rod', 140, 6).foe('rod', 144, 9).foe('rod', 150, 11, { speed: -4 });
      s.steel(136, 3, 1, 4).steel(136, 10, 1, 5).steel(148, 3, 2, 6).card(150, 4.6);
      s.block(154, 6, 5, 3).foe('virus', 164, 8, { dy: 3 });
    });
    b.seg(28, 4, (s) => {
      b.ceiling(s.ox, s.ox + 28, 16);
      s.row(2, 3, 5);
      s.goal(14);
    });
  },
);

const coldChain = make(
  {
    id: '3-2',
    name: 'The Cold Chain',
    world: 2,
    theme: 'coldchain',
    mode: 'run',
    groundTile: T.ICE,
    par: 170,
    music: 'ice',
    blurb: 'Keep between 2 and 8 degrees. Keep your footing if you can.',
  },
  (b) => {
    b.seg(16, 3, (s) => {
      s.spawn(3).row(8, 0, 5);
    });
    b.seg(14, 3, (s) => {
      s.foe('germ', 8).rx(5, 3, 'coin').rx(6, 3, 'coffee', 'boots').rx(7, 3, 'coin');
      s.steel(12, 0, 2, 2);
    });
    b.gap(4, (s) => s.arc(0, 2, 4, 2));
    b.seg(10, 4, (s) => {
      s.foe('tape', 8).row(3, 3, 4);
    });
    b.gap(5, (s) => s.ice(1, 0, 3).row(1, 1, 3));
    b.seg(10, 3, (s) => {
      s.sharps(4, 2).arc(2, 1, 6, 2);
      s.shelf(7, 4, 3).card(8, 5);
    });
    b.gap(9, (s) => s.mover(0, 0, { w: 3, dx: 2.5, period: 4 }).mover(6, 1, { w: 3, up: 2.6, period: 4 }).row(2, 3, 5));
    b.seg(14, 5, (s) => {
      s.foe('germ', 5).foe('germ', 7).foe('letter', 13, 3);
      s.crate(9, 3, 3, 1).rx(10, 7, 'magnet');
    });
    b.seg(8, 3, (s) => {
      s.check(3);
      s.spring(6);
    });
    b.seg(10, 9, (s) => {
      s.row(1, 0, 8).foe('phone', 6);
    });
    b.gap(4);
    b.seg(5, 7, (s) => s.foe('germ', 3));
    b.gap(4);
    b.seg(5, 5, (s) => s.sharps(4, 1).coin(4, 2));
    b.gap(6, (s) => s.faller(0.5, -1, 2).faller(3.5, -1, 2).row(1, 1, 4));
    b.seg(18, 3, (s) => {
      s.stamp(4, { up: 6, auto: 3 }).stamp(9, { up: 6, auto: 3, phase: 1.5 });
      s.foe('germ', 13).row(4, 0, 2).row(9, 0, 2);
      s.steel(16, 0, 2, 3).rx(13, 3, 'pills');
    });
    b.gap(4, (s) => s.arc(0, 3, 4, 1));
    b.seg(4, 6, (s) => s.bar(2, 4, { len: 3, speed: 1.7 }));
    b.gap(4, (s) => s.card(2, 4.6).ice(1, 0, 2));
    b.seg(5, 5, (s) => s.foe('tape', 3));
    b.gap(5, (s) => s.mover(1, 0, { w: 3, up: 3, period: 4 }));
    b.seg(14, 6, (s) => {
      s.foe('germ', 4).foe('fax', 11).block(5, 0, 4, 2);
      s.shelf(5, 4, 4).shelf(1, 7, 3).card(2, 8);
    });
    b.gap(4);
    b.seg(6, 4, (s) => s.sharps(2, 2).coin(2, 2).coin(3, 2));
    finish(b);
  },
);

const superbug = make(
  {
    id: '3-3',
    name: 'The Superbug',
    world: 2,
    theme: 'blood',
    mode: 'boss',
    boss: 'superbug',
    gravity: 0.72,
    par: 120,
    music: 'boss',
    blurb: 'Resistant to everything except being jumped on. Finish the course.',
  },
  bossRoom('superbug', (s) => {
    s.shelf(2, 3, 3).shelf(10, 4, 4).shelf(19, 3, 3);
  }),
);

// ===== World 4: Community Rooftops ===========================================

const homeVisits = make(
  {
    id: '4-1',
    name: 'Home Visit Dash',
    world: 3,
    theme: 'rooftops',
    mode: 'ride',
    scrollSpeed: 8.2,
    par: 60,
    music: 'ride',
    blurb: 'Nine visits, one bicycle, twenty minutes. The parking was never going to work anyway.',
  },
  (b) => {
    b.seg(30, 4, (s) => {
      s.spawn(5).sign(12, 'ride').row(16, 0, 8);
    });
    b.seg(12, 4, (s) => {
      s.crate(6, 0).coin(6, 2);
    });
    b.gap(4, (s) => s.arc(0, 1, 4, 2));
    b.seg(16, 4, (s) => {
      s.foe('germ', 6).foe('letter', 15, 2.6).row(9, 0, 5);
    });
    b.gap(5, (s) => s.arc(0, 1, 5, 2));
    b.seg(12, 5, (s) => {
      s.sharps(6, 2).arc(4, 1, 6, 2);
    });
    b.gap(4);
    b.seg(10, 7, (s) => {
      s.row(1, 0, 6).foe('phone', 7, 0, { jump: 9 });
    });
    b.gap(5, (s) => s.card(2, 3));
    b.seg(18, 4, (s) => {
      s.crate(4, 0).crate(11, 0, 1, 2).row(5, 0, 5);
      s.rx(8, 4, 'power');
    });
    b.gap(4, (s) => s.arc(0, 1, 4, 2));
    b.seg(8, 6, (s) => s.row(1, 0, 6));
    b.gap(6, (s) => s.shelf(2, -1, 2).row(2, 0, 2));
    b.seg(20, 4, (s) => {
      s.check(3);
      s.foe('germ', 9).foe('germ', 11).sharps(16, 2).arc(14, 1, 6, 2);
    });
    b.gap(5);
    b.seg(6, 5, (s) => s.row(1, 0, 4));
    b.gap(5, (s) => s.arc(0, 1, 5, 2));
    b.seg(6, 6, (s) => s.row(1, 0, 4));
    b.gap(5);
    b.seg(16, 7, (s) => {
      s.crate(6, 0).foe('letter', 14, 1).shelf(9, 4, 4).card(11, 5).row(9, 0, 5);
    });
    b.gap(6, (s) => s.arc(0, 0, 6, 2));
    b.seg(14, 4, (s) => {
      s.spring(7).col(8, 5, 4).card(10, 9);
    });
    b.seg(10, 4, (s) => s.foe('germ', 6));
    b.gap(4);
    b.seg(10, 5, (s) => {
      s.sharps(5, 1).coin(5, 2);
    });
    b.gap(5, (s) => s.arc(0, 1, 5, 2));
    b.seg(30, 4, (s) => {
      s.crate(5, 0).crate(12, 0, 1, 2).row(14, 0, 8).goal(24);
    });
    b.seg(8, 4);
  },
);

const pharmacy = make(
  {
    id: '4-2',
    name: 'The Pharmacy Line',
    world: 3,
    theme: 'pharmacy',
    mode: 'run',
    par: 180,
    music: 'factory',
    blurb: 'Two hundred repeat prescriptions an hour. Stay off the conveyor marked OUT OF STOCK.',
  },
  (b) => {
    b.seg(14, 3, (s) => {
      s.spawn(3).row(7, 0, 4);
    });
    b.seg(12, 3, (s) => {
      s.belt(1, -1, 10, 1).foe('germ', 8).row(3, 2, 5);
    });
    b.gap(4);
    b.seg(12, 4, (s) => {
      s.belt(1, -1, 10, -1).foe('tape', 9).rx(5, 3, 'coffee', 'pills').rx(6, 3, 'coin');
    });
    b.gap(5, (s) => s.belt(1, 0, 3, -1).row(1, 1, 3));
    b.seg(16, 4, (s) => {
      s.belt(0, -1, 16, 1);
      s.stamp(4, { up: 6, auto: 2.8 }).stamp(10, { up: 6, auto: 2.8, phase: 1.4 });
      s.row(2, 0, 12);
    });
    b.gap(6, (s) => s.mover(0, -1, { w: 2, up: 4, period: 3.6 }).mover(4, 3, { w: 2, up: -4, period: 3.6 }));
    b.seg(12, 6, (s) => {
      s.foe('clip', 5).foe('fax', 10).shelf(3, 4, 3).shelf(7, 6, 3).card(8, 7);
    });
    b.gap(4);
    b.seg(10, 4, (s) => {
      s.check(3);
      s.rx(7, 3, 'boots');
    });
    b.gap(12, (s) => {
      s.belt(1, 0, 3, 1).belt(5, 1, 3, -1).belt(9, 2, 3, 1);
      s.foe('germ', 6, 2, { smart: true }).row(1, 1, 3).row(9, 3, 3);
    });
    b.seg(14, 5, (s) => {
      s.bar(4, 2, { len: 3, speed: 1.8 }).bar(10, 4, { len: 3, speed: -1.8 });
      s.row(6, 0, 3);
    });
    b.gap(5, (s) => s.faller(0, 0, 2).faller(3, 0, 2).card(2, 5));
    b.seg(10, 4, (s) => {
      s.crate(3, 0, 3, 3).rx(7, 3, 'coin').foe('phone', 8);
    });
    b.lava(9, 1, (s) => {
      s.mover(0.5, 0, { w: 2, dx: 5.5, period: 4.4 }).ember(2, { rise: 6 }).ember(6, { rise: 6, phase: 1.4 });
    });
    b.seg(18, 4, (s) => {
      s.belt(0, -1, 18, -1);
      s.foe('tape', 8).foe('tape', 15).block(5, 3, 4, 2);
      s.steel(12, 0, 1, 2);
      s.tube(15, 2, 'a', 'b');
    });
    b.gap(4);
    b.seg(6, 5, (s) => s.foe('fax', 4).tube(1, 1, 'c'));
    b.gap(4, (s) => s.arc(0, 1, 4, 2));
    finish(b, 4);
    b.room('pharmacy');
    b.seg(1, 14);
    b.seg(22, 3, (s) => {
      s.tube(1, 1, 'b').belt(5, -1, 11, -1).block(5, 0, 11, 2).card(17, 4).shelf(16, 3, 3);
      s.rx(12, 4, 'locum').rx(8, 4, 'magnet');
      s.tube(19, 2, 'd', 'c');
    });
    b.seg(1, 14);
  },
);

const titan = make(
  {
    id: '4-3',
    name: 'The Red Tape Titan',
    world: 3,
    theme: 'rooftops',
    mode: 'boss',
    boss: 'titan',
    par: 120,
    music: 'boss',
    blurb: 'Please complete form 14B to request permission to fight this boss.',
  },
  bossRoom('titan', (s) => {
    s.shelf(3, 3, 3).shelf(10, 5, 4).shelf(18, 3, 3);
  }),
);

// ===== World 5: Backlog Keep =================================================

const winterPressures = make(
  {
    id: '5-1',
    name: 'Winter Pressures',
    world: 4,
    theme: 'storm',
    mode: 'run',
    groundTile: T.ICE,
    par: 190,
    music: 'storm',
    wind: { period: 7, calm: 3.2, force: -15 },
    blurb: 'They said it would be a mild one. They say that every year.',
  },
  (b) => {
    b.seg(16, 3, (s) => {
      s.spawn(3).sign(7, 'wind').row(9, 0, 4);
    });
    b.seg(12, 3, (s) => {
      s.foe('germ', 6).foe('germ', 9).rx(4, 3, 'coffee', 'pills');
    });
    b.gap(4, (s) => s.arc(0, 1, 4, 2));
    b.seg(10, 4, (s) => {
      s.foe('letter', 9, 2).foe('letter', 12, 3.5, { phase: 2 }).row(3, 0, 5);
    });
    b.gap(5, (s) => s.mover(1, 0, { w: 3, up: 2, period: 4 }));
    b.seg(12, 5, (s) => {
      s.foe('phone', 6).foe('phone', 9).shelf(4, 4, 3).shelf(0, 7, 3).card(1, 8);
    });
    b.gap(8, (s) => s.ice(1, 0, 2).ice(5, 1, 2).coin(1, 1).coin(6, 2));
    b.seg(12, 4, (s) => {
      s.sharps(4, 2).foe('tape', 9).arc(2, 1, 6, 2);
    });
    b.seg(8, 7, (s) => {
      s.foe('clip', 4).row(2, 0, 4);
    });
    b.gap(4);
    b.seg(12, 4, (s) => {
      s.check(3);
      s.rx(7, 3, 'boots', 'pills').rx(8, 3, 'coin').spring(10);
    });
    b.seg(8, 10, (s) => {
      s.row(1, 0, 6).foe('ghost', 6, 2);
    });
    b.gap(10, (s) =>
      s.mover(0, -1, { w: 3, dx: 3, period: 4 }).mover(6, -2, { w: 3, up: -2, period: 4 }).row(2, 1, 6).card(5, 3),
    );
    b.seg(14, 5, (s) => {
      s.foe('fax', 11).foe('germ', 5).steel(8, 0, 1, 2).rx(4, 3, 'coin').rx(5, 3, 'power');
    });
    b.gap(4);
    b.seg(5, 6);
    b.gap(4, (s) => s.arc(0, 1, 4, 2));
    b.seg(5, 4, (s) => s.sharps(2, 1).coin(2, 2));
    b.gap(6, (s) => s.faller(0, 0, 2).faller(3, 1, 2));
    b.seg(18, 4, (s) => {
      s.foe('letter', 8, 2).foe('letter', 13, 1).foe('phone', 13).foe('tape', 16);
      s.crate(6, 3, 4, 1).shelf(11, 5, 3).shelf(7, 8, 3).card(8, 9).block(6, 4, 4, 1);
    });
    b.gap(5, (s) => s.ice(2, 0, 1));
    finish(b);
  },
);

const backlogKeep = make(
  {
    id: '5-2',
    name: 'Backlog Keep',
    world: 4,
    theme: 'keep',
    mode: 'run',
    par: 210,
    music: 'keep',
    blurb: 'Every form ever lost, every referral ever bounced. The burnout runs hot here.',
  },
  (b) => {
    b.seg(14, 4, (s) => {
      s.spawn(3).row(8, 0, 4);
    });
    b.lava(5, 1, (s) => {
      s.ember(2, { rise: 6.5 }).shelf(1, 0, 3);
    });
    b.seg(14, 4, (s) => {
      s.foe('clip', 6).bar(9, 3, { len: 3, speed: 1.7 }).rx(4, 3, 'coffee', 'pills');
    });
    b.lava(9, 1, (s) => {
      s.mover(0, 0, { w: 3, dx: 6, period: 5 }).ember(4, { rise: 7, phase: 1 }).row(2, 2, 5);
    });
    b.seg(18, 4, (s) => {
      s.stamp(3, { up: 6 }).stamp(8, { up: 6 }).stamp(13, { up: 6 });
      s.row(5, 0, 3).row(10, 0, 3).foe('ghost', 16, 3);
    });
    b.lava(7, 1, (s) => {
      s.shelf(1, 1, 2).shelf(4, 3, 2).ember(3, { rise: 7 }).coin(1, 2).coin(5, 4);
    });
    b.seg(12, 7, (s) => {
      s.foe('fax', 9).foe('germ', 5).shelf(2, 4, 3).shelf(6, 6, 3).card(7, 7);
    });
    b.lava(4, 1, (s) => s.ember(1, { rise: 9, dy: -5 }));
    b.seg(10, 4, (s) => {
      s.check(3);
      s.rx(7, 3, 'boots', 'pills').tube(8, 1, 'a', 'b');
    });
    b.lava(14, 1, (s) => {
      s.faller(0, 0, 2).faller(4, 1, 2).faller(8, 1, 2).faller(12, 0, 2);
      s.ember(3, { rise: 7 }).ember(7, { rise: 7, phase: 1.3 }).ember(11, { rise: 7, phase: 2 }).row(4, 3, 2).row(8, 3, 2);
    });
    b.seg(16, 4, (s) => {
      s.bar(4, 0, { len: 3, speed: 1.5 }).bar(11, 3, { len: 4, speed: -1.5 });
      s.foe('tape', 14).row(6, 0, 4);
    });
    b.lava(8, 1, (s) => {
      s.mover(0, 0, { w: 2, up: 4, period: 4 })
        .mover(3, 3, { w: 2, up: -3, period: 4 })
        .mover(6, 0, { w: 2, up: 4, period: 4 })
        .card(4, 7.4);
    });
    b.seg(18, 6, (s) => {
      s.foe('clip', 5).foe('clip', 8).foe('ghost', 13, 3).foe('phone', 15);
      s.crate(6, 3, 4, 1).rx(8, 7, 'power').block(6, 0, 5, 1);
      s.tube(2, 1, 'c');
    });
    b.lava(5, 1, (s) => s.ember(1, { rise: 8, dy: -4 }).ember(3, { rise: 8, dy: -4, phase: 1.4 }).shelf(2, 0, 1));
    b.seg(14, 4, (s) => {
      s.stamp(3, { up: 6, auto: 2.6 }).stamp(8, { up: 6, auto: 2.6, phase: 1.3 }).foe('fax', 12);
    });
    b.lava(4, 1);
    finish(b, 4);
    b.room('keep');
    b.seg(1, 14);
    b.seg(20, 3, (s) => {
      s.tube(1, 1, 'b').block(5, 0, 9, 3).card(9, 6).shelf(8, 4, 3).rx(9, 9, 'locum');
      s.tube(17, 2, 'd', 'c');
    });
    b.seg(1, 14);
  },
);

const theBacklog = make(
  {
    id: '5-3',
    name: 'The Backlog',
    world: 4,
    theme: 'keep',
    mode: 'boss',
    boss: 'backlog',
    par: 180,
    music: 'final',
    blurb: 'It began as one unread letter. Take back the last piece of the Heart.',
  },
  bossRoom('backlog', (s) => {
    s.shelf(1, 3, 4).shelf(10, 3, 4).shelf(19, 3, 4).rx(12, 7, 'pills');
  }),
);

export const LEVELS = [
  morningSurgery,
  phoneRush,
  switchboard,
  archive,
  inboxTower,
  printzilla,
  bloodstream,
  coldChain,
  superbug,
  homeVisits,
  pharmacy,
  titan,
  winterPressures,
  backlogKeep,
  theBacklog,
];

export const levelById = (id) => LEVELS.find((l) => l.id === id);

export const WORLDS = [
  { name: 'Surgery Street', piece: 'Access', line: 'The phones are quiet. Anyone who needs an appointment can get one.' },
  {
    name: 'Paperwork Peaks',
    piece: 'Time to Care',
    line: 'The paper has settled. There is time to look patients in the eye again.',
  },
  { name: 'The Bloodstream', piece: 'Prevention', line: 'The superbug is beaten. Better a jab today than a bed tomorrow.' },
  { name: 'Community Rooftops', piece: 'Teamwork', line: 'The red tape is cut. The whole team can pull together.' },
  { name: 'Backlog Keep', piece: 'Continuity', line: 'The Backlog has fallen. Everyone knows their GP by name again.' },
];
