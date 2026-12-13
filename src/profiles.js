// Device profiles: the panel the sheets are drawn for. Layouts use logical pixels
// (W x H); `scale` maps them to panel pixels. The 10.3" panel draws at 2x, with
// native double-size bitmap fonts where Terminus has them (12-16 px logical), and
// pixel-doubled fonts for the large headings.
//
// Timings: the E1001 values are epaper-playground's 7.5" preset (GDEY075T7).
// epaper-playground has no preset near 10.3", so the E1003 values are estimates from
// Seeed's ~3 s full-refresh figure; the partial time is a guess. Measure on hardware.
export const PROFILES = {
  e1003: {
    id: 'e1003',
    name: 'reTerminal E1003 · 10.3″ portrait',
    short: '10.3″ 1404×1872',
    W: 702,
    H: 936,
    scale: 2,
    ppi: 227,
    panel: {partialMs: 500, fullMs: 3000, fullEvery: 5},
    sheetRowH: 52,
    roundRowH: 32,
    // Logical font -> double-size native font (drawn at panel resolution).
    hiFonts: {r12: 'terminus-24', r14: 'terminus-28', r16: 'terminus-32', b16: 'terminus-32-bold'},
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
  },
};
export const DEFAULT_PROFILE = 'e1003';
