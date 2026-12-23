export const signsFor = (touch) =>
  touch
    ? {
        move: 'USE THE ARROWS\nKEEP HOLDING TO RUN',
        jump: 'JUMP BUTTON\nHOLD TO GO HIGHER',
        pound: 'DOWN IN MID-AIR\nTO GROUND POUND',
        run: 'KEEP MOVING\nAND DO NOT STOP',
        swim: 'TAP JUMP\nTO SWIM UP',
        climb: 'CLIMB!\nTHE INBOX IS RISING',
        ride: 'JUMP THE GAPS\nARROWS TO PACE',
        wind: 'WAIT FOR\nTHE GUSTS',
      }
    : {
        move: 'ARROWS TO MOVE\nSHIFT TO SPRINT',
        jump: 'SPACE TO JUMP\nHOLD TO GO HIGHER',
        pound: 'DOWN IN MID-AIR\nTO GROUND POUND',
        run: 'HOLD SHIFT\nAND RUN!',
        swim: 'TAP SPACE\nTO SWIM UP',
        climb: 'CLIMB!\nTHE INBOX IS RISING',
        ride: 'SPACE TO JUMP\nARROWS TO PACE',
        wind: 'WAIT FOR\nTHE GUSTS',
      };

export const STORY = [
  {
    title: 'The Isle of Wellbeing',
    text: 'For years one thing kept the island healthy: the Heart of Primary Care, beating above every surgery, pharmacy and front door.',
  },
  {
    title: 'Then came The Backlog',
    text: 'It began as a single unread letter. Nobody had time to open it. It grew, and grew, and one Monday at 8am it struck.',
    shatter: true,
  },
  {
    title: 'Five pieces, five bosses',
    text: 'Access. Time to Care. Prevention. Teamwork. Continuity. Win back all five and make the Heart whole. First patient is waiting.',
  },
];

export const ENDING = {
  title: 'The Heart is whole',
  text: 'The phones are answered, the letters are read, and the island is in full colour again. Everyone knows their GP by name. Same time tomorrow?',
};

export const BOSS_LINES = {
  switchboard: 'Jump the shockwaves, then land on its head',
  printzilla: 'Let it charge into the wall. When it jams, jump on it',
  superbug: 'Dodge the burst. Once its slime is gone, jump on it',
  titan: 'Stay clear while it rolls. When it is dizzy, strike',
  backlog: 'Survive the rush. When it tires, get on top of it',
};

export const POWERS = {
  coffee: { name: 'Strong Coffee', text: 'Takes one hit for you' },
  pills: { name: 'Pill Shooter', text: 'Throw pills with X' },
  boots: { name: 'Home Visit Boots', text: 'Jump again in mid-air' },
  magnet: { name: 'QOF Magnet', text: 'Points come to you' },
  locum: { name: 'Locum Cover', text: 'One extra life' },
  battery: { name: 'Fresh Battery', text: 'Your power is charged' },
};

export const TIPS = [
  'Hold jump to go higher. Tap it for a hop.',
  'Press down in mid-air to smash cardboard boxes under you.',
  'Stand on a tube and press down. Some of them go somewhere.',
  'Land on enemies one after another without touching the floor for bigger scores.',
  'A stomped clipboard can be kicked. It does not care who it hits.',
  'Slide down a wall, then jump off it.',
  'The higher you catch the flagpole, the more it is worth.',
  'Three thank-you cards are hidden in every level that is not a boss.',
  'QOF points charge your power. When the badge glows, let it go.',
  'Every hero carries a different power. Swap on the main menu, any time.',
  'A power that hits everything hurts bosses too.',
];
