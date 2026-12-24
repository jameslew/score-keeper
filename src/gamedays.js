// Game days: on a day the Seahawks play, Automatic shows the game day theme (the one with
// "gameDay": true in its theme.json) over any holiday theme. Pure, no DOM, like events.js.
//
// The schedule comes from the sync server (GET /api/gamedays), which keeps it current:
// kickoffs move and playoff games get added. Until a device has that list it uses this
// one, the 2026 regular season as published (week 18's day wasn't set yet).
export const BUILTIN_GAMES = [
  '2026-09-10T00:20Z', '2026-09-20T20:25Z', '2026-09-27T17:00Z', '2026-10-04T20:25Z', '2026-10-11T20:25Z', '2026-10-16T00:15Z',
  '2026-10-26T00:20Z', '2026-11-03T01:15Z', '2026-11-08T21:25Z', '2026-11-15T21:05Z', '2026-11-29T21:25Z', '2026-12-08T01:15Z',
  '2026-12-13T21:25Z', '2026-12-19T22:00Z', '2026-12-26T01:15Z', '2027-01-03T18:00Z',
];

// A game day is the date in Seattle, wherever the game (or the device) is.
const SEATTLE_DAY = new Intl.DateTimeFormat('en-US', {timeZone: 'America/Los_Angeles', year: 'numeric', month: 'numeric', day: 'numeric'});

// What the server sent, checked. games is null when it has no schedule yet.
export function cleanGameDays(data) {
  const games = Array.isArray(data?.games) ? data.games.filter((g) => typeof g === 'string' && !Number.isNaN(Date.parse(g))).slice(0, 60) : null;
  const pics = Array.isArray(data?.backgrounds) ? data.backgrounds.filter((n) => typeof n === 'string' && /^[\w][\w .-]{0,80}$/.test(n)).slice(0, 50) : [];
  return {games, backgrounds: pics};
}

// Position in the schedule of the game played on `date`'s day in Seattle, or -1.
export function gameOn(games, date) {
  const today = SEATTLE_DAY.format(date);
  return (games ?? BUILTIN_GAMES).findIndex((g) => SEATTLE_DAY.format(new Date(g)) === today);
}
