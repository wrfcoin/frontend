# Block train and Home

These are local captures of the public testnet build with synthetic API responses. They show presentation and interaction only. No live chain or producer was queried.

Run `node scripts/visual-qa/weather-stories.mjs --train` after building with the public testnet profile. Set `VISUAL_QA_DIST` for an alternate output directory and `VISUAL_QA_CHROME` for an installed Chromium executable.

- Normal uses 25 linked blocks.
- Late preserves the hashes and adds 135 seconds to the usual 77-second interval before the tip.
- Gap omits the penultimate block. The remaining rows keep their original heights and parent hashes.
- Home checks that the chain summary starts open. Tall windows capture the full page in the current frame.

The train checks use the initial 390 × 844 and 1280 × 900 viewports. Each verifies the search appears first, the first full row fits, there is exactly one list and clicking the latest wagon selects its row.
