// Achievement stats for Yahtzee (sheet games); see src/games/stats.js.

// Faces noted for a player's Yahtzees: the Yahtzee box (if 50) and each bonus check.
const yahtzeeFaces = (c) => [...(c.st.scores[c.p].yahtzee > 0 ? [c.st.faces[c.p].yahtzee] : []), ...(c.st.counterFaces[c.p].yahtzeeBonus ?? [])];

export const YAHTZEE_STATS = {
  yahtzees: (c) => (c.sheet ? (c.st.scores[c.p].yahtzee > 0 ? 1 : 0) + (c.st.counters[c.p].yahtzeeBonus ?? 0) : undefined),
  upperTotal: (c) => c.st.derived?.[c.p].upperTotal,
  scratches: (c) => (c.sheet ? c.def.categories.filter((k) => c.st.scores[c.p][k.id] === 0).length : undefined),
  filled: (c) => (c.sheet ? c.st.filled[c.p] : undefined),
};
// Stats named with a part after the colon.
export const YAHTZEE_NAMED_STATS = {
  // 'box:<category>': the number in that box
  box: {ok: /^\w+$/, of: (c, id) => (c.sheet ? c.st.scores[c.p][id] : undefined)},
  // 'yahtzeesOf:<face>': Yahtzees of that face in the game (box and bonus), where the face was noted
  yahtzeesOf: {ok: /^[1-6]$/, of: (c, face) => (c.sheet ? yahtzeeFaces(c).filter((f) => f === Number(face)).length : undefined)},
};
