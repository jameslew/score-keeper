import {MAX_SCORE} from '../../engine/core.js';

// Hearts: one row per hand, each player's points taken; the lowest total wins once someone
// reaches the target. A normal hand hands out 26 points (13 hearts and the queen of
// spades), which only drives the "points left" hint: any number can be entered, so
// variants (jack of diamonds -10, for example) work too.
export const HEARTS = {
  id: 'hearts',
  type: 'rounds',
  name: 'Hearts',
  roundLabel: 'Hand',
  minPlayers: 1,
  maxPlayers: 4,
  minScore: -MAX_SCORE,
  maxScore: MAX_SCORE,
  maxRounds: 200,
  targetPresets: [50, 75, 100],
  defaultTarget: 100,
  maxTarget: 99999,
  dealer: true,
  lowWins: true,
  // Which way to pass cards each hand, by number of players; repeats. Display only:
  // remove this (or a player count) and the reminder is gone.
  passes: {3: ['left', 'right', 'none'], 4: ['left', 'right', 'across', 'none']},
  rowTotal: 26, // points in a normal hand (a hint, never checked)
  quickPicks: [
    {value: 0, text: '0', small: 'no points'},
    {rest: true, small: 'the rest'}, // offered to the last player: what is left of rowTotal
    // Shooting the moon fills the whole row at once: v for the shooter, o for each other player.
    {moon: {v: 0, o: 26}, text: 'Shot the moon', short: 'Moon', small: 'others +26'},
  ],
  // {t:'moon', p, r, v, o}: p shot the moon in hand r, so p gets v and everyone else o (one
  // event, so one Undo; the values are kept so a later house rule never rewrites old games).
  events: {
    moon: {
      row: (e, n) => Array.from({length: n}, (_, q) => (q === e.p ? e.v : e.o)),
      describe: (who) => `${who} shot the moon`,
    },
  },
};
