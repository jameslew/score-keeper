# Third-party notices

This project's own code is under the license in `LICENSE`. It includes:

## qrcode-generator

- Source: https://github.com/kazuhikoarase/qrcode-generator (npm `qrcode-generator` 2.0.4)
- Copyright (c) 2009 Kazuhiko Arase, MIT License (`vendor/qrcode-generator/LICENSE`)
- Use: draws the sync setup QR code in the iPad app. Vendored unmodified as
  `vendor/qrcode-generator/qrcode.js` and bundled into `dist/ipad/index.html` by `build-ipad.js`.
- "QR Code" is a registered trademark of DENSO WAVE INCORPORATED.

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

## Inter

- Source: https://github.com/rsms/inter (Latin subset via Fontsource, `@fontsource-variable/inter` 5.3.2)
- Copyright 2016 The Inter Project Authors, SIL Open Font License 1.1 (`vendor/fonts/inter/OFL.txt`)
- Use: text and numbers in the iPad app. Unmodified; `build-ipad.js` inlines it into `dist/ipad/index.html`.

## Fraunces

- Source: https://github.com/undercasetype/Fraunces (Latin subset via Fontsource, `@fontsource-variable/fraunces` 5.3.2)
- Copyright 2020 The Fraunces Project Authors, SIL Open Font License 1.1 (`vendor/fonts/fraunces/OFL.txt`)
- Use: player names and titles in the iPad app. Unmodified; `build-ipad.js` inlines it into `dist/ipad/index.html`.
