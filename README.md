# Score Keeper

(Repository: [jameslew/score-keeper](https://github.com/jameslew/score-keeper); the local folder is still einkScorer.)

An always-on, paper-like score sheet for tabletop games, aimed at a 7.5" 800x480
monochrome e-ink device built on an ESP32-S3 (for example the Seeed reTerminal E1001).
No login, no apps: the current game is always on screen.

**Status:** prototype 0.7: Yahtzee, Rummy, Farkle, Hearts, Spades, Canasta and Pinochle with game history, on a 10.3" reTerminal E1003 (default: lying flat with its leg at the far edge, so the image is rotated 180°; also standing or portrait) or a 7.5" E1001, with a home menu, running in the browser with a simulated e-ink panel.

## Try it

Open https://jameslew.github.io/score-keeper/ in Chrome or Edge. To run your own copy,
build it (below) and double-click `dist/index.html`: no server or network needed.

## Develop

Requires Node.js 20 or newer. There are no npm dependencies.

```sh
node build.js                  # build dist/index.html (the e-ink prototype)
node build-ipad.js             # build dist/ipad/ (the iPad app)
node --test                    # all tests
```

`dist/` is not in the repository. On every push to `main` GitHub runs the tests, builds the
apps and publishes them (Pages, and the home server's container).

## Layout

| Path | What it is | Ports to ESP32? |
| --- | --- | --- |
| `src/engine.js` | Front door of the pure scoring engine; apps and tests import from here. Game = data definition; game in progress = player list + event log; state is derived by replaying the log (undo = drop last event). | Yes: the logic and data shapes. |
| `src/engine/` | What games share: `core.js` (players, sides, winners, undo), `sheet.js` (fixed boxes, like Yahtzee), `rounds.js` (rows of numbers with running totals). | Yes |
| `src/games/<game>/` | Everything special to one game. `game.js` is its definition plus any scoring of its own; see "Adding a game". | `game.js`: yes, one game at a time. |
| `src/profiles.js` | Device profiles: logical size, panel scale, rotation, key placement, double-size fonts, refresh timings (E1003 timings are estimates). | Yes |
| `src/render.js`, `src/eink/` | Draws one 800x480 1-bit frame with bitmap fonts; returns touch hit regions and the button focus order. | Layout maths and fonts carry over (Terminus BDF → u8g2). |
| `src/app.js` | Browser shell: input, standby, localStorage, drives the panel simulation. | No (becomes the firmware main loop). |
| `vendor/epaper-playground/` | MIT-licensed e-paper simulator by Balazs Bajorics, unmodified (see `THIRD_PARTY_NOTICES.md`). Partial/full refresh, ghosting, texture, 7.5" preset. | No |
| `test/` | Tests. `test/golden/<game>.json` holds sample games with the scores they must give, as plain data. | The sample games: yes, to check the port gives the same answers. |
| `build.js`, `bundle.js` | Bundles everything into `dist/index.html`: `node build.js` | |

### Adding a game

Most of the work goes in a new folder, `src/games/<game>/`:

| File | What it holds | Needed? |
| --- | --- | --- |
| `game.js` | The definition. A game where people type a number per hand is just settings (see `rummy/`). One whose score is worked out from something else adds `play` (see `spades/` and the notes in `src/engine/rounds.js`). | Yes |
| `ipad.js` | The menu button, and any score sheet or entry panel of its own (`src/ipad/games.js` lists what it can bring) | Yes |
| `ipad.css` | Styles only this game uses; the build picks the file up | If it has its own panels |
| `eink.js` | The same for the e-ink screen (`src/eink/games.js`) | If it has its own screens |
| `stats.js` | Achievement stats only this game has | If any |
| `sample.js` | A random sample game, for testing | Yes |

Then add it to the lists in `src/engine.js`, `src/ipad/games.js` and `src/sample.js` (plus
`src/eink/games.js` and `src/achievements.js` if it has those files), its achievements to
`src/achievements.json`, and run `node tools/golden.js <game>` to save its sample games.
`test/build.test.js` says what is missing. Top-level names must be unique across `src/`,
because the build joins all files into one script; it stops with a message if two clash.

## Design principles

- **Behaves like paper.** The software never enforces game rules: any whole number 0-999 can go
  in any box, and any box can be filled in any order. It provides the slots and does the basic
  math (upper total, 35-point upper bonus, Yahtzee bonus x100, grand total). Common values are
  offered as one-tap shortcuts; lower-section boxes also get a keypad for anything else.
  Upper-section boxes (Ones-Sixes) show only the common values, by choice (`keypad: false`).
- Rummy: every hand is a custom number (negative allowed), with running totals. An optional
  target score (presets 100/250/500/1000 or any number) is shown and flagged when reached;
  once a full hand leaves someone at or past it, the game is over (Undo reopens it).
- Rummy: new games start with a 500 target (tap it to change or remove). Hand scores are large,
  running totals smaller beside them; the entry dialog sits over the first player column.
- Rummy tracks the dealer (display only): a new game asks for the deal order (tap players in
  order, the last fills in; columns are then arranged in that order; "Don't track" skips it); a reversed D marks the dealer in each hand and in the header, rotating one seat per hand.
  Tap a player's name at the top to make them deal the current hand (earlier hands keep theirs)
  or to change the seating order mid-game: columns and scores move, played hands keep their dealers.
- Rummy hands are entered back to back: Next (or OK) saves and moves to the next player, Back
  returns to the previous one, and the last player gets Done instead of Next. Next with nothing
  typed leaves that box as it is. Tapping outside the dialog stops early and keeps what was
  saved. Tapping an older hand edits just that box (with Cancel).
- Farkle: one row per turn, entered back to back like Rummy. Turn scores up to 9999 (negative
  allowed for penalty variants); the keypad has one-tap Farkle (0) and "00"/"50" keys, so 1500
  is 1, 5, 00. New games start at a 10,000 target (presets 2500/5000/10000). Jim's house
  rules: reaching the target starts a final round in which everyone else gets one more turn,
  then the game is over; players are marked "not on the board" until one turn banks 500.
  No three-farkle penalty (negatives are allowed if that changes). No dealer: a new game asks
  the turn order, and tapping a name changes it mid-game. Nothing is enforced.
- Hearts: one row per hand, entered back to back like Rummy, with the same dealer tracking.
  The lowest total wins; the game is over once a full hand leaves someone at 100 (tap the
  target to change it). While a hand is entered the keypad shows how many of its 26 points
  are left, and the last player can take the rest in one tap. "Shot the moon" fills the
  whole hand: 0 for the shooter, 26 for everyone else, as one entry to undo. Nothing is
  enforced: any number goes, so variants such as the jack of diamonds work.
  A reminder at the top says which way to pass cards this hand: left, right, across, none
  with 4 players; left, right, none with 3.
- Spades: one column per side, one row per hand. Four players are two partnerships (setup asks
  who plays with whom, and remembers it), or "No partners"; two or three play for themselves.
  Tapping a hand asks for what it's missing: every player's bid, starting left of the dealer,
  then the tricks taken (one tap: the other side gets the rest of the 13) and whether each nil
  held. Scoring (Jim's table, `SPADES.scoring` in `src/games/spades/game.js`): 10 per trick bid, lost if the
  side falls short; 1 per extra trick (a bag); −100 at every 10 bags; nil ±100, blind nil ±200;
  to 500. A broken nil's tricks count towards the side's bid. Bids and tricks aren't checked.
- Canasta: the classic 1950s game, one column per side, to 5,000. Four players are two
  partnerships or "No partners"; two or three play for themselves. After each hand every side
  enters, in one panel: the points of the cards it melded and of those left in hand, its
  natural (500) and mixed (300) canastas, red threes (100 each, 800 for all four, and against
  a side that melded nothing) and whether it went out (100, or 200 concealed). The values are
  `CANASTA.scoring` in `src/games/canasta/game.js`. Under each total is what that side's next
  first meld needs (15, 50, 90 or 120), as a reminder. A side's hand is one entry to undo.
- Pinochle: a new game asks which deck, single (the usual) or double, and with four players
  whether to play individually (the usual) or as partners; "Same players as last game" repeats
  the last Pinochle game's choices. Tapping a hand goes through who won the bid and at what,
  each side's meld (type the total, or tap melds to add them up), and after the hand is played
  the points in tricks, where the last side gets the rest. The iPad app asks one thing per
  screen and ends with a summary of the hand (`src/games/pinochle/flow.js`); tapping a
  finished hand shows it again, and Bid, Meld and Tricks at the top go back to correct it. A bid made scores meld plus tricks;
  a set bidder loses the bid. Taking no points in tricks loses the meld (not in a hand without
  a bid). "Threw it in" ends a hand unplayed: the bidder loses the bid, the others score their
  meld. If several sides pass the target together the bid winner wins. Two players need no
  bid. Tricks are scored by counting cards: 1 for each ace, ten and king, and for the last
  trick (2 with a double deck). The values, points and targets (150 with 25 in tricks; 500 with 50) are the two decks in
  `src/games/pinochle/game.js`. Nothing is enforced. Single-deck games started before the
  change to counting cards keep their scale, ten times as much (1,500 with 250 in tricks).
- Variants: a definition can have `variants` (Pinochle's decks), settings that replace its own;
  the game notes which in `variant`. One with `replacedBy` is only for games already played.
- Partners share one score. A game carries `teams` (a side number per player) and both partners
  are in `winners`, so a win counts for each of them in the leaderboard, records and achievements.
- Every new game starts with a setup screen: one tap for "same players as last game", or pick
  1-4 players and edit names on an on-screen keyboard.
- Long sheets page rather than scroll (each page is one e-ink refresh): swipe the sheet, tap the
  "earlier/later" rows, or use the buttons.
- Home menu shows only the most recent game (players, date, progress) with Resume, plus
  "start a new game". Starting one replaces the current game; Undo right after brings it back.
- "End game" (footer, with a confirmation showing who wins) ends any game and returns to the
  menu; a full Yahtzee sheet ends on its own. View the game and Undo to reopen it; scores can
  still be corrected after it ends.
- Game history on the home screen: one row per game, newest first, all game types together:
  date, game, each player's final score, winners (highest total, lowest in Hearts, ties included) in bold with a box.
  A game replaced while unfinished is kept with a *.
  Up to 200 games; page with the newer/older buttons or by swiping the list.
  Each row keeps the whole game: tap it to open the score sheet read only ("◀ HISTORY" or
  Back returns), with Delete to remove it from the history. Rows saved before full games
  were kept hold only the scores; tapping one offers Delete.
  Return to the menu by tapping "◀ GAME" in the header, swiping down from it, holding Undo, or Esc/M.
- "X to play" is only a hint (the player with the fewest filled boxes).
- Every entry is undoable; corrections are just new entries.
- Yahtzee: the upper section and the four fixed boxes (full house, straights, Yahtzee) offer
  just 0 or the usual score; 3/4 of a kind and Chance keep the keypad. The Yahtzee bonus is four
  checkboxes tapped right on the sheet (more than four is treated as an exception).
- Pickers for 3/4 of a kind and Chance are keypad only (no "common" values for sums of dice).
- A finished game's footer has Menu, New game and Undo.
- Name keyboard suggests recent players (last month, most recent first, de-duplicated, minus
  the lineup, narrowed by typed letters); one tap fills the name.
- No automatic every-N full refresh while a dialog is open; closing it does one full refresh.
- Testing aids in the side panel: Sample Yahtzee (12 of 13 rounds, played with real dice and
  scoring by a simple strategy), Sample Rummy (random hands to a 500 target), Sample Farkle (random turns to 10,000), Sample Hearts (random hands to 100), Sample Spades (random hands to 500), Sample Canasta (random hands to 5,000), Sample Pinochle (random hands to 150), Clear history.

## Known simplifications

- The E1003's 16 grey levels are not simulated (epaper-playground is 1-bit). Its 10.3" panel is drawn at 2x a 702x936 logical layout: text up to 16 px uses native 2x Terminus, larger headings are pixel-doubled.
- Panel timings are the simulator's approximations for a GDEY075T7 / Waveshare 7.5" V2, not measurements.
- Upstream quirk: frames submitted during the very first full refresh are also drawn as a full refresh.

## Roadmap

1. Product experience in the browser (this prototype): Yahtzee, then Rummy, Farkle, Hearts, Spades, Canasta and Pinochle as data definitions.
2. Display validation with the e-paper simulation: refresh strategy, ghosting, legibility.
3. Firmware: port the engine (one game at a time, checked against `test/golden/`) and the renderer to the ESP32; evaluate serialx/eink-qemu (its
   X4 Pro model has an 800x480 UC8179-family panel) for emulated testing.

## License

MIT for this project's code (`LICENSE`). Bundled third-party code and fonts keep their
own licenses: see `THIRD_PARTY_NOTICES.md`.

## iPad app

`dist/ipad/` is Score Keeper as an installable web app for iPad: full screen from the
home screen, works offline, keeps the screen on while open (iPadOS 18.4 or later), and
follows light and dark mode. It uses the same engine (`src/engine.js`) and the same
product decisions as the e-ink prototype, with a touch layout, color and real fonts
(Inter for numbers with tabular figures, Fraunces for names and titles).

```sh
node build-ipad.js                 # build dist/ipad/
node --test test/session.test.js test/themes.test.js test/events.test.js test/gamedays.test.js
```

| Path | What it is |
| --- | --- |
| `src/session.js` | Pure helpers shared by UIs: history rows, name suggestions, seating changes, history export/import. |
| `src/events.js` | Birthdays, events and holidays: their dates, and what shows on a day. |
| `src/admin/` | The admin page (`/admin/` on the sync server). |
| `src/ipad/` | iPad UI (`app.js`), shared pieces (`parts.js`, `rounds.js`), styles, HTML template, service worker, icons. |
| `build-ipad.js` | Builds `dist/ipad/`: a self-contained `index.html` plus `manifest.webmanifest`, `sw.js` and `icons/`. |
| `vendor/fonts/` | Inter and Fraunces (SIL OFL 1.1, Latin subsets from Fontsource), inlined by the build. |

It also has a phone layout, sized for an iPhone Pro Max upright or on its side
(`src/ipad/phone.css`, which only applies below 600 px wide or 500 px high). A change to a sheet
or an entry panel needs a look at 440 x 956 and 956 x 440 as well as at iPad size.

"Cancel game" (footer, and in the "who deals first" question) drops a game started by accident:
nothing goes into the history, and the game before it is current again. It asks first once
anything has been entered. A game that ends without a single score isn't kept either.

To install it, open https://jameslew.github.io/score-keeper/ipad/ in Safari on the iPad,
then Share > Add to Home Screen. `.github/workflows/pages.yml` builds and
publishes the apps to GitHub Pages on every push to `main` (the e-ink prototype is at
https://jameslew.github.io/score-keeper/). Opening `index.html` from disk works
for trying it out, but without https there is no offline cache.

Each history row also keeps the whole game (its event log, a few KB), so tapping a game in
the history opens its full score sheet, read only. Games saved before this change show
only their summary. The history keeps the newest 200 games on each device.
Any game can be deleted from the history (open it, Delete game; an older summary-only
row: tap it). With sync on, the delete reaches every synced device.

History export/import: the menu's Export writes `score-keeper-history-YYYY-MM-DD.json`
(`{format: 'score-keeper-history', v: 1, exportedAt, history}`, rows as in the save
format); Import merges a file in by game, keeping the newer copy of any game in both.

### Themes

The menu's Theme button picks a look: **Automatic** (the default), **Classic**, or any
theme by name. The choice is saved on each device. Automatic shows a holiday theme during
its window, and *Emerald City* (navy, action green and wolf gray) on Seahawks game days and
the rest of the year:

| Theme | Automatic window |
| --- | --- |
| Valentine's Day | the 2 weeks up to Feb 14 |
| Fourth of July | the 2 weeks up to Jul 4 |
| Halloween | the 2 weeks up to Oct 31 |
| Thanksgiving | the 2 weeks up to the 4th Thursday of November |
| Christmas | Dec 1 to Dec 31 |
| Emerald City | game days, over any holiday (`"gameDay": true`), and whenever no holiday is on (`"default": true`) |

Holiday themes have a faint background picture (original SVG art in the theme folder);
Emerald City has none, to stay clear of team trademarks.

A theme is a folder in `src/ipad/themes/` with a `theme.json` (colors for light and dark
mode, an optional header palette, title font, an optional season: a date range, or the N
days up to a fixed or moving holiday) and optional SVG art (a tiled pattern, a large
low-contrast backdrop, a small ornament beside the title on the menu). Add a folder and run
`node build-ipad.js`; the picker and Automatic pick it up, and the season repeats every
year. `src/ipad/theme-css.js` documents the format and checks it strictly (known keys, real
colors, plain SVG shapes only). When seasons overlap, the shorter one wins. Themes use
colors only: no team logos or names, since this repo is public.

### Game days

On a day the Seahawks play (the date in Seattle), Automatic shows Emerald City instead of a
holiday theme. A theme picked by hand stays, and a family birthday still comes first. The
sync server reads the schedule from ESPN's public feed when an app asks, at most every 6
hours, so moved kickoffs and playoff games show up on their own; it keeps the last copy in
`gamedays.json` in the data folder. Apps read it from `GET /api/gamedays` and keep a copy
too. Without a server, an app knows only the 2026 regular season (`src/gamedays.js`).

A picture named `Seahawks_001.jpg` (or png, webp) in the server's `Media` folder becomes the
faded backdrop on game days; with several (`_002`, ...) they take turns, one per game. Pictures
added on the admin page (below) are used instead when there are any. To
see it on any day, open the app with `?gameday`.

### Birthdays, events and holidays

On a family member's birthday the iPad app dresses up for them all day: their birthday
theme, a banner with their message at the top of the menu, the theme's ornament beside
every screen title, and confetti the first time the app opens that day (tap the banner for
more; none with Reduce Motion on). Calendar events such as Labor Day work the same way,
without the confetti, and can show for up to 60 days before and after their date.

They are edited on the **admin page**, `/admin/` on the sync server. It also changes the
built-in holidays (dates, message, pictures, priority, or off) and the game day picture. The
page needs a PIN, set as `ADMIN_PIN` on the server (at least 6 characters, in quotes in the
YAML); without one it is off. Five wrong tries lock it for 15 minutes, for everyone. It works
only over https, and closes itself 30 minutes after last use. The PIN guards changes: like
the history, the list and the pictures can be read by any device that has the sync key.

What wins on a day, highest first (`src/events.js`):

1. Entries that beat everything (birthdays, unless changed)
2. A theme picked by hand on the device
3. Entries that beat game days and holidays
4. A Seahawks game day
5. Entries that beat holidays (events, unless changed)
6. The built-in holidays
7. Entries that beat nothing
8. The everyday theme

The list is not in this repo. The server keeps it in its database, `GET /api/events` serves
it, and `server/events.py` documents an entry. The app asks every few minutes while it's
open, and keeps a copy with all the pictures, so the days still work offline.

An entry can have several pictures. On a one-day entry, such as a birthday, they all get a
turn on the day, in order: each device moves to the next when the app is opened or a new game
starts, never during a game. An entry that lasts several days shows one per day.

Pictures are redrawn on the device that adds them, then checked and rebuilt by the server
(`server/pictures.py`): JPEG or PNG only, without location or camera data. They are stored
in `EventPictures` in the data folder. One that nothing uses any more is deleted after a day.

Without a PIN, birthdays come from `birthdays.csv` in the data folder, one line per person
(see [`birthdays.example.csv`](birthdays.example.csv)), with pictures from the `Media` folder
beside it named after them (`Sam_001.jpg`). The first time the server runs with a PIN, that
list is copied into the database, pictures included. The file isn't read again.

Birthday packs are theme folders named `birthday-<pack>` (astronomy, western, blocks,
case-file, hollywood, and party). They never show in the picker. To try a day once, open the
app with `?event=<name>` or `?birthday=<name or pack>`, for example
`https://scores.example.org/ipad/?birthday=astronomy`: nothing is saved, and reloading
without it goes back to normal.

## Achievements (iPad app)

Fun milestones like "Monster Hand" (a Rummy hand over 175), "Somebody Check Those Dice"
(3 Yahtzees in one game) or "Scraping the Bottom of the Barrel, Eh?" (Chance under 10).
They pop up as they're earned, show on a finished game's banner, and have their own screen
from the menu with who has each one.

Nothing about them is stored. They're worked out from the finished games in the history
every time, so changing the list counts for past games too, and every synced device agrees.
Players are matched by name, ignoring case and spaces. A Yahtzee's face (1s to 6s) is noted
when the Yahtzee box is filled or a bonus box is checked, for "Lamest Yahtzee Ever" and "The Big One".

The built-in list is [`src/achievements.json`](src/achievements.json). To keep a house
list instead, copy it as `achievements.json` into the sync server's data folder (beside
`score-keeper.db`) and edit it there; `GET /api/achievements` serves it, the app picks it
up within the hour (or when reopened) and keeps a copy for offline. A file that doesn't
parse is reported on the Achievements screen and the last good list stays in use; entries
the app doesn't understand are skipped and named there.

Only games finished on or after the file's `"since"` date (`YYYY-MM-DD`, local time) count;
leave it out to count the whole history. The built-in list starts on 2026-12-17, the day
achievements arrived. Each entry is `{id, game, name, desc, when: [conditions], final?}`. `game` is `yahtzee`,
`rummy`, `farkle`, `hearts`, `spades`, `canasta`, `pinochle`, or `all` for career ones (earned once). Every condition must hold; a
condition is `{stat, min?, max?, eq?}` (no bounds = the stat is 1 or more). Game
achievements show as they happen unless a condition needs the game over or `final` is true.

| Game stats (per player, per game) | |
| --- | --- |
| `won`, `margin`, `lastPlace` | won outright, alone or with a partner (vs at least one other side); winning margin; alone in last |
| `total`, `players` | the player's total; number of players |
| `box:<category>` | a Yahtzee box, e.g. `box:chance` (ids in `src/games/yahtzee/game.js`) |
| `yahtzees`, `yahtzeesOf:<1-6>`, `upperTotal`, `scratches`, `filled` | Yahtzee: Yahtzees rolled (box + bonus checks), Yahtzees of one face, upper section, 0 boxes, boxes filled |
| `bestRow`, `worstRow`, `rows` | Rummy/Farkle/Hearts/Canasta/Pinochle: best and worst single hand or turn (in Hearts the best is the lowest), rows played |
| `rowOf:<n>` | hands or turns of exactly n points, e.g. `rowOf:25` |
| `moons` | Hearts: times they shot the moon |
| `zeroRun`, `negativeRun`, `topRun` | most 0s in a row (Farkle: farkles), most negatives in a row, most outright-top rows in a row |
| `ledAll`, `maxDeficit` | won after leading after every row (3+); most points behind the leader after a row |
| `stole`, `notOnBoard` | Farkle: won after someone else started the final round; never got on the board |
| `nils`, `blindNils`, `nilsBroken`, `topBid` | Spades, the player's own bids: nils made (blind included), blind nils made, nils broken, highest bid |
| `sets`, `exactRun`, `topMade`, `handBags`, `bagPenalties` | Spades, the player's side: hands short of the bid, bids made exactly in a row, highest bid made, most bags in a hand, bag penalties |
| `naturals`, `handCanastas`, `fourReds`, `redsAgainst`, `concealed`, `leftInHand` | Canasta, the player's side: natural canastas, most canastas in one hand, hands with all four red threes, hands where red threes counted against them, times out concealed, most points caught in hand |
| `bidRun`, `exactBids`, `bareBids`, `meldCovers`, `bidsSet`, `throwIns` | Pinochle, on the side's own bids: made in a row, made exactly, made with no meld, covered by meld alone, not made, thrown in |
| `sweeps`, `meldsLost` | Pinochle, the player's side: hands with every trick point, melds lost for taking none |

| Career stats (game `all`) | |
| --- | --- |
| `games`, `wins`, `games:<game>`, `wins:<game>` | finished games and outright wins, overall or for one game |
| `winStreak`, `lossStreak` | longest run of wins or losses (games with 2+ players) |
| `winsInADay`, `gamesInADay`, `days` | most wins or games on one day; days played |
| `gameTypesWon` | how many different games they've won |
| `earned:<id>` | games in which they earned that game achievement |

A new kind of stat needs code in `src/achievements.js`; new achievements from these stats
only need the file.

## Shared history on a home server (optional)

Every copy of Score Keeper keeps its history on the device. Optionally, the iPads and the
e-ink prototype can share one history through a small server on the home
network, for example a container on a TrueNAS box. Sync is in the background and
offline-first: games are saved on the device first and sent when the server can be
reached. Only the history syncs; picking up a game in progress on another device is
planned next.

| Path | What it is |
| --- | --- |
| `src/sync.js` | Pure sync logic used by the apps: what changed since the last sync, merging the server's answer, tombstones for reopened games. |
| `server/events.py`, `server/gate.py`, `server/pictures.py` | For the admin page: the birthday and event entries, the PIN lock, and the check on uploaded pictures. |
| `server/app.py` | The server (Python, FastAPI, SQLite). `POST /api/history/sync`, `GET /api/history?since=N`, `DELETE /api/history/{key}`, `GET /api/health`. Also serves `dist/` (the iPad app at `/ipad/`). |
| `Dockerfile`, `truenas/compose.yaml` | Container (runs as UID/GID 568, data in `/data`) and the TrueNAS Custom App YAML. |
| `.github/workflows/checks.yml` | On every pull request: JS and server tests, both apps build, and the container starts and answers. Dependabot security fixes merge on their own when it passes (with a comment on the PR) and wait for Jim when it fails. |
| `.github/workflows/publish-container.yml` | Builds `ghcr.io/jameslew/score-keeper` on pushes to `main` that touch the server or the apps. |

Access key: set `SYNC_TOKEN` on the server (any long random string, for example from
`openssl rand -hex 16`) and every `/api/` call except `/api/health` needs
`Authorization: Bearer <key>`. Each app asks for it once, in its Sync dialog, and keeps
it on the device. Without `SYNC_TOKEN` the server is open to anyone who can reach it.
The server also refuses request bodies over 4 MB (`MAX_BODY_BYTES`), keeps at most
20,000 games and deletes (`MAX_ROWS`), and ignores revisions more than a day in the
future, so a bad client can't pin a game above every real one.

How it syncs: each history row is keyed by game and start time, and its revision is
its `endedAt`. For each key the newest revision wins. When Undo reopens a finished game
its row leaves the history, and a tombstone (`row: null`) removes it on other devices
too. The server numbers every accepted change, so a device asks only for changes after
the last number it saw.

```sh
node --test test/*.test.js                       # includes test/sync.test.js
pip install -r server/requirements.txt pytest httpx
python -m pytest server/tests                    # server rules
uvicorn server.app:app --port 8000               # local server; open http://localhost:8000/ipad/
```

### Setting it up on TrueNAS SCALE (25.04 or later)

1. After the first `Publish container` run, make the package public in GitHub (your
   profile > Packages > score-keeper > Package settings > Change visibility), or sign
   TrueNAS in to `ghcr.io` the same way as for a private image.
2. Create a dataset for the data (for example `score-keeper`) and give UID/GID
   `568:568` write access.
3. Apps > Discover Apps > Custom App > Install via YAML, paste `truenas/compose.yaml`,
   replace the dataset path and set `SYNC_TOKEN` to a long random access key. The app
   listens on port 8010.
4. In Nginx Proxy Manager, add a proxy host such as `scores.<your domain>` with the
   Let's Encrypt certificate and an access list that allows only the home network.
   To spare the family devices from entering the key, let the proxy add it: on the
   host's Custom locations tab add location `/`, scheme `http`, the NAS address and port
   8010, and in that location's gear (advanced) box put
   `proxy_set_header Authorization "Bearer <SYNC_TOKEN>";`. A custom `/` location
   replaces NPM's default one and keeps the host's access list. (A `proxy_set_header`
   in the host's Advanced tab doesn't work: NPM's default location sets its own
   headers, so nginx ignores server-level ones.) Then only calls straight to port 8010,
   which skip the proxy and its access list, need the key. Keep the NAS off the
   internet: no router port forward.
5. On each iPad, open `https://scores.<your domain>/ipad/` in Safari and Add to Home
   Screen. A copy served by the server turns sync on by itself (if the proxy doesn't
   add the key, open History > Sync once to type it). A copy installed from
   GitHub Pages can sync too: History > Sync off > type the server address and key. Its
   existing history is uploaded on the first sync.
6. The e-ink prototype syncs the same way: `https://scores.<your domain>/index.html`
   turns sync on by itself; the GitHub Pages copy has a "History sync" section in the
   side panel for the server address and key. Its history merges with the iPads' (one shared
   history). The claude.ai preview can't reach a home server.

To update: merge to `main`, wait for the workflow, then redeploy the app in TrueNAS
(`pull_policy: always` pulls the new image). Back up by copying `score-keeper.db` from
the dataset.
