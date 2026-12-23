// Farkle: one row per turn, each player's banked points (0 = farkled). Players keep a
// fixed turn order (no dealer), so setup only asks who goes first and the columns
// follow it. Turn scores run to four digits; negatives allowed for penalty variants.
export const FARKLE = {
  id: 'farkle',
  type: 'rounds',
  name: 'Farkle',
  roundLabel: 'Turn',
  minPlayers: 1,
  maxPlayers: 4,
  minScore: -9999,
  maxScore: 9999,
  maxRounds: 200,
  targetPresets: [2500, 5000, 10000],
  defaultTarget: 10000,
  maxTarget: 99999,
  turnOrder: true, // ask the turn order at setup; columns follow it (display only)
  // Jim's house rules (2026-12-14), all display only:
  entryMin: 500, // "on the board" once a single turn banks this much; marked until then
  finalRound: true, // reaching the target gives everyone else one last turn, then it's over
  // One-tap entries on the keypad: a value, or keys appended to what is typed.
  quickPicks: [
    {value: 0, text: 'Farkle', small: '0'},
    {append: '00', text: '00'},
    {append: '50', text: '50'},
  ],
};
