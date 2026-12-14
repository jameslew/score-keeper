# Third-party notices

This project's own code is under the license in `LICENSE`. It includes:

## epaper-playground

- Source: https://github.com/balazsbajorics/epaper-playground
- Copyright (c) 2026 Balazs Bajorics, MIT License (`vendor/epaper-playground/LICENSE`)
- Use: the e-paper panel simulation (partial/full refresh, ghosting, texture), BDF font
  parser and 7.5" panel preset. Vendored unmodified in `vendor/epaper-playground/src/`,
  and bundled into `dist/index.html` by `build.js`.

## Terminus Font

- Copyright (C) 2020 Dimitar Toshkov Zhekov, SIL Open Font License 1.1
  (`vendor/epaper-playground/fonts/LICENSE-terminus.txt`), with Reserved Font Name "Terminus Font".
- Use: the bitmap fonts drawn on the simulated panel, as trimmed by epaper-playground.
  `build.js` further subsets them to Latin, punctuation, arrows and shapes when it embeds
  them in `dist/index.html`, and modifies the digit zero (slash removed, so 0 is not
  mistaken for 8 on e-ink). Because the embedded copies are Modified Versions, `build.js`
  renames them "ScoreKeeper Mono" (no Reserved Font Name). They remain under the
  SIL Open Font License 1.1. The vendored originals in `vendor/` are unmodified.
