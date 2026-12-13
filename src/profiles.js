// Device profiles: the panel the sheets are drawn for. Layouts use logical pixels
// (W x H); `scale` maps them to panel pixels. The 10.3" panel draws at 2x, with
// native double-size bitmap fonts where Terminus has them (12-16 px logical), and
// pixel-doubled fonts for the large headings.
//
// Timings: the E1001 values are epaper-playground's 7.5" preset (GDEY075T7).
// epaper-playground has no preset near 10.3", so the E1003 values are estimates from
// Seeed's ~3 s full-refresh figure; the partial time is a guess. Measure on hardware.
// The E1003 stands landscape on a fixed leg (middle of one long edge, keys ↻ ← → on
// the opposite edge). Lying flat with the leg at the far edge tilts it toward you but
// turns it 180°: firmware rotates the image and touch, and the keys end up nearest you.
const E1003 = {
  scale: 2,
  ppi: 227,
  panel: {partialMs: 500, fullMs: 3000, fullEvery: 5},
  hiFonts: {r12: 'terminus-24', r14: 'terminus-28', r16: 'terminus-32', b16: 'terminus-32-bold'},
  keys: 'e1003', // ↻ ← → plus on-screen Undo
};
const E1003_LANDSCAPE = {...E1003, W: 936, H: 702, sheetRowH: 36, roundRowH: 30};
export const PROFILES = {
  e1003flat: {
    ...E1003_LANDSCAPE,
    id: 'e1003flat',
    name: 'reTerminal E1003 · 10.3″ flat on the table (leg at far edge, 180°)',
    short: '10.3″ 1872×1404, lying flat',
    rotation: 180,
    keysAt: 'near',
  },
  e1003stand: {
    ...E1003_LANDSCAPE,
    id: 'e1003stand',
    name: 'reTerminal E1003 · 10.3″ standing on its leg (0°)',
    short: '10.3″ 1872×1404, standing',
    rotation: 0,
    keysAt: 'top',
  },
  e1003portrait: {
    ...E1003,
    id: 'e1003portrait',
    name: 'reTerminal E1003 · 10.3″ portrait (wall mount, 90°)',
    short: '10.3″ 1404×1872, portrait',
    W: 702,
    H: 936,
    sheetRowH: 52,
    roundRowH: 32,
    rotation: 90,
    keysAt: 'side',
  },
  e1001: {
    id: 'e1001',
    name: 'reTerminal E1001 · 7.5″ landscape',
    short: '7.5″ 800×480',
    W: 800,
    H: 480,
    scale: 1,
    ppi: 124,
    panel: {partialMs: 700, fullMs: 3500, fullEvery: 5},
    sheetRowH: 22,
    roundRowH: 24,
    hiFonts: {},
    rotation: 0,
    keysAt: 'near',
    keys: 'generic',
  },
};
export const DEFAULT_PROFILE = 'e1003flat';
