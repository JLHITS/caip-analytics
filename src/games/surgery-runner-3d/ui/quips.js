/**
 * Hard mode's script. The joke is always on the system: the funding, the
 * blame, the paperwork. Never on the patients, who only wanted an appointment.
 */

/** What people in the queue are saying. Short, to fit a speech bubble. */
export const PATIENT_LINES = [
  'Just a quick one!',
  'While I am here...',
  'I have a list',
  'Caller number 97',
  'Been on hold since 8',
  'I was told to ask you',
  'The hospital sent me',
  'It has been 18 weeks',
  'They said GP to chase',
  'Is that the doctor?',
  'Google says 3 days',
  'My letter got lost',
  'Can you squeeze me in?',
  'It might be nothing',
  'I did try the app',
  'The app said 111',
  '111 said ring you',
  'Out of stock again',
  'Any cancellations?',
  'I hate to bother you',
];

/** Under the level's name, in place of the usual line. */
export const HARD_BLURBS = {
  '1-1': 'Two doctors off sick, no locum budget, and a queue round the building. Good morning.',
  '1-2': 'Four hundred calls. Two phone lines. One receptionist, who has not sat down since Tuesday.',
  '1-3': 'A new phone system was promised. This is the old one, with a sticker on it.',
  '2-1': 'The digitisation money ran out at the letter C. Bring a torch, the bulbs were not approved.',
  '2-2': 'The hospital has discharged 4,312 letters into your care. Every one ends "GP to kindly action".',
  '2-3': 'The replacement printer was in the budget. The budget was for a different year.',
  '3-1': 'Cohort dates changed overnight. You found out from the news, like everybody else.',
  '3-2': 'The vaccine fridge is older than the registrar. Nobody will pay for either.',
  '3-3': 'It read the winter plan. It was not worried.',
  '4-1': 'Mileage is paid at the 2011 rate. The potholes are current.',
  '4-2': 'Out of stock. Out of stock. Out of stock. Have you tried ringing round?',
  '4-3': 'An independent review has found that you need more forms.',
  '5-1': 'Winter funding has been confirmed. It arrives in April.',
  '5-2': 'Built for 6,000 patients. Now serving 14,000. The roof is a bucket.',
  '5-3': 'It has a waiting list of its own now.',
};

/** At the bottom of the level card. */
export const HARD_TIPS = [
  'There is no tea at checkpoints. The tea fund was a cost pressure.',
  'Every third box is out of stock. Try another pharmacy.',
  'Patients are not enemies. Land on one and they have been seen, which is all they wanted.',
  'Every fourth crowd is double. That one is usually a Monday.',
  'Stay past the target time and the rest is unpaid. The crowds come faster too.',
  'Save your power for a rush. Nobody is coming to help.',
  'Red paper falling from above is a new target. Stand somewhere else.',
  'Everything you score here counts double. It is the only pay rise on offer.',
  'You start with three locums. Two of them have already accepted jobs in Australia.',
  'The safe limit is 25 patients a day. Ignore this tip, everyone else does.',
];

/** When a new crowd comes through the door. */
export const HORDE_LINES = [
  ['The doors are open', 'They were never really closed'],
  ['More in the waiting room', 'Standing room only'],
  ['Extras added to your list', 'Just the eleven'],
  ['The coach party is here', 'All registered as of this morning'],
  ['Next door has closed', 'Their 4,000 patients are now yours'],
  ['Online requests are open', 'All of them, all day, by order'],
  ['A celebrity mentioned a symptom', 'Everybody now has it'],
  ['The hospital cancelled clinic', 'Letters say to see the GP'],
];
export const RUSH_LINES = [
  ['8.00am: phone lines open', '8.01am: all appointments gone'],
  ['Bank holiday Tuesday', 'Four days of demand, one of you'],
  ['Same-day access target', 'Same day. Same staff. Same chairs'],
  ['It is on the breakfast news', '"See your GP," says everyone'],
];
export const OVERTIME = ['Unpaid overtime', 'Your contract says "and any other duties"'];

/** Every so often, just when things are going well. */
export const NEWS = [
  'Funding update: there is no funding',
  'Minister "fully supports" GPs, declines to say how',
  'Working group formed to discuss forming a working group',
  'New money announced. It is the old money',
  'Report blames GPs. Full report to follow',
  'Your complaint has been answered with a complaint',
  'Staff wellbeing webinar moved to your lunch break',
  'You do not have a lunch break',
  'Practice awarded one (1) resilience poster',
  'Columnist: "What do GPs even do all day?"',
  'Consultant letter: "GP to kindly do my job"',
  'Inspection next Tuesday. Please laminate everything',
  'Energy bill up 60%. Global sum up a biscuit',
  'Roof repair declined. Second bucket approved',
  'Your locum has emigrated',
  'Urgent email: please read fewer emails',
  'IT outage. Have you tried being the computer?',
  'You are now also the dentist',
  'New target replaces target you just met',
  'Computer update 1 of 847. Do not turn off',
  'You are being asked to do more with less. Less has now run out',
  'Hospital has bounced your referral for lack of a hat',
  'Survey: 9 in 10 GPs tired. The other was asleep',
  'Applause has been cancelled to save money',
  'Independent inquiry confirms: it was you',
];

/** Shown when a box turns out to have nothing in it. */
export const EMPTY_LINES = ['OUT OF STOCK', 'BACK ORDER', 'NO FUNDING', 'TRY ELSEWHERE', 'NOT IN BUDGET'];

/** Losing a life. */
export const BLAME = [
  'The inquiry found it was your fault',
  'Lessons will be learned, by you',
  'Please complete an incident form about yourself',
  'Head office says you should have been more resilient',
  'The papers have asked for a comment. And your photo',
  'No cover available. Up you get',
  'Reflect on this in your appraisal, 500 words',
  'A spokesperson said GPs must do better',
];

export const HARD_BURNOUT = [
  'You worked through lunch for eleven years. The advert for your job has gone up. Nobody has applied.',
  'You have been signed off with stress. The fit note needs signing by a GP. There is no GP.',
  'Your leaving card says "sorry you are not resilient". The cake was not funded.',
];

/** Above the results, depending on nothing at all. */
export const HARD_RESULTS = [
  'Everyone was seen. The headline says otherwise.',
  'Outstanding work. The target has been raised.',
  'You finished at 9.40pm. Tomorrow starts at 7.',
  'Your reward is the next surgery.',
  'Thank you for going above and beyond. It is now the baseline.',
];

/** Under each level's name on the map. */
export const MAP_LINES = [
  'Forecast: rain, then more rain, then an audit',
  'No help is on its way',
  'Funding decision expected "in due course"',
  'You have 312 unread tasks',
  'The nearest dentist is in another county',
  'Average wait: yes',
];

export const HARD_CAFE = {
  title: 'The kettle has been condemned',
  text: 'Three mugs, all chipped. Two were clean last week. Pick one.',
  shut: 'Closed. The tea fund was a cost pressure',
};

export const HARD_SIGNS = {
  move: 'STAFF CAR PARK\nCLOSED (SOLD)',
  jump: 'LIFT BROKEN\nPLEASE JUMP',
  pound: 'REPORT FAULTS TO\nNOBODY',
  run: 'PHONE LINES\nNOW OPEN. RUN',
  swim: 'POOL FUNDING\nWITHDRAWN',
  climb: '4,312 UNREAD\nAND RISING',
  ride: 'MILEAGE FROZEN\nSINCE 2011',
  wind: 'ROOF REPAIR\nDUE 2019',
};

export const HARD_STORY = [
  {
    title: 'The Isle of Wellbeing, revised',
    text: 'For years the Heart of Primary Care kept the island well. Then it was asked to find some efficiencies.',
  },
  {
    title: 'The funding stopped',
    text: 'The Backlog came. Help was requested. A leaflet was sent. The leaflet said to ask your GP.',
    shatter: true,
  },
  {
    title: 'It is all on you',
    text: 'Three lives. No tea breaks. Half the boxes empty and the whole town in the waiting room. This is also your fault. Good luck.',
  },
];

export const HARD_ENDING = {
  title: 'You actually did it',
  text: 'No funding, no support, no lunch, and the Heart beats anyway. It always did run on the people. The rain has eased slightly. Same time tomorrow?',
};

export const HARD_BOSS_LINES = {
  switchboard: 'You are caller number one. It does not care',
  printzilla: 'The engineer can come in six to eight weeks',
  superbug: 'It has read the winter plan and is not worried',
  titan: 'Section 14, part B: you may not win',
  backlog: 'It heard the lines were open',
};

export const pick = (list, n = Math.floor(Math.random() * list.length)) => list[((n % list.length) + list.length) % list.length];
