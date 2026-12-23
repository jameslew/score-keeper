// Yahtzee: the sheet as data. The sheet engine (engine/sheet.js) does the rest.
//
// Suggested values offered as one-tap shortcuts (any value can still be typed).
// Choice kinds (each also suggests 0 = scratch):
//   {kind:'multiples', face}   0, 1×face … 5×face   (upper section)
//   {kind:'range', min, max}   any total in min..max (sum of dice)
//   {kind:'fixed', value}      value or 0
// `keypad: false` shows only the shortcuts (no free entry) in the picker. That is a
// UI choice, not a rule: the engine still accepts any value.
export const YAHTZEE = {
  id: 'yahtzee',
  type: 'sheet',
  name: 'Yahtzee',
  minPlayers: 1,
  maxPlayers: 4,
  categories: [
    {id: 'ones', label: 'Ones', hint: 'sum of 1s', section: 'upper', choice: {kind: 'multiples', face: 1}, keypad: false},
    {id: 'twos', label: 'Twos', hint: 'sum of 2s', section: 'upper', choice: {kind: 'multiples', face: 2}, keypad: false},
    {id: 'threes', label: 'Threes', hint: 'sum of 3s', section: 'upper', choice: {kind: 'multiples', face: 3}, keypad: false},
    {id: 'fours', label: 'Fours', hint: 'sum of 4s', section: 'upper', choice: {kind: 'multiples', face: 4}, keypad: false},
    {id: 'fives', label: 'Fives', hint: 'sum of 5s', section: 'upper', choice: {kind: 'multiples', face: 5}, keypad: false},
    {id: 'sixes', label: 'Sixes', hint: 'sum of 6s', section: 'upper', choice: {kind: 'multiples', face: 6}, keypad: false},
    {id: 'threeKind', label: '3 of a kind', hint: 'sum all', section: 'lower', choice: {kind: 'range', min: 5, max: 30}},
    {id: 'fourKind', label: '4 of a kind', hint: 'sum all', section: 'lower', choice: {kind: 'range', min: 5, max: 30}},
    {id: 'fullHouse', label: 'Full house', hint: '25', section: 'lower', choice: {kind: 'fixed', value: 25}, keypad: false},
    {id: 'smStraight', label: 'Sm straight', hint: '30', section: 'lower', choice: {kind: 'fixed', value: 30}, keypad: false},
    {id: 'lgStraight', label: 'Lg straight', hint: '40', section: 'lower', choice: {kind: 'fixed', value: 40}, keypad: false},
    {id: 'yahtzee', label: 'YAHTZEE', hint: '50', section: 'lower', choice: {kind: 'fixed', value: 50}, keypad: false},
    {id: 'chance', label: 'Chance', hint: 'sum all', section: 'lower', choice: {kind: 'range', min: 5, max: 30}},
  ],
  // Bonus counters: tallies a player increments, each worth `per` points.
  counters: [
    {id: 'yahtzeeBonus', label: 'Yahtzee bonus', hint: '100 each', per: 100, max: 4, boxes: true}, // checkboxes on the sheet
  ],
  // Derived rows, evaluated in order. `sum` adds categories of a section (or listed
  // ids, which may name earlier derived rows or counters); `threshold` awards
  // `award` when `of` reaches `min`.
  derived: [
    {id: 'upperTotal', label: 'Upper total', hint: '63 = bonus', sum: {section: 'upper'}},
    {id: 'upperBonus', label: 'Upper bonus', hint: '35', threshold: {of: 'upperTotal', min: 63, award: 35}},
    {id: 'lowerTotal', label: 'Lower total', sum: {section: 'lower'}},
    {id: 'total', label: 'TOTAL', sum: {ids: ['upperTotal', 'upperBonus', 'lowerTotal', 'yahtzeeBonus']}},
  ],
  totalId: 'total',
  // Rows of the printed score sheet, top to bottom (category, derived or counter ids).
  sheet: ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes', 'upperTotal', 'upperBonus',
    'threeKind', 'fourKind', 'fullHouse', 'smStraight', 'lgStraight', 'yahtzee', 'chance',
    'yahtzeeBonus', 'total'],
};
