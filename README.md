# TAPE

A 3D Hi8 camcorder whose LCD plays forgotten YouTube home videos. `npm install`, then
`npm run dev` and open http://localhost:5188.

- `src/camcorder.ts` model and moving parts, `src/deck.ts` rules of the machine,
  `src/sound.ts` sounds, `src/haptics.ts` what a phone in the hand feels with each of them, `src/finish.ts` what everything is made of (moulded plastic, metal, webbing, varnish, wear, dust and the screws), `src/art.ts` print and paper helpers, `src/flyer.ts` the pasted-up sheet that explains the place to newcomers, `src/poster.ts` the TAPE poster with its album prints and cut-out figures (frames loaded from YouTube; swap them at the top of `poster()`, scissor lines above it), `src/cassette.ts` the tapes, `src/film.ts` focus, sunlit air and grain, `src/sun.ts` leaf-dappled sunlight and dust, `src/glass.ts` reflections over the LCD and the video, `src/osd.ts` the characters on the LCD, `src/static.ts` the noise of an unread tape, `src/lens.ts` the ray-traced front of the zoom lens, `src/window.ts` the window both of them reflect, `src/shadow.ts` shadows that soften with distance, `src/room.ts` bare walls (a furnished version is kept in `extras/`, the earlier magazine wall in `extras/magazine-look/`), `src/player.ts` YouTube behind the LCD.
- The loading sheet is in `index.html` and needs no engine: the poster, and the 2008 tape as a film with a see-through
  background (`public/loading/`, HEVC for Safari and VP9 for the rest). Both are made from the site's own models by
  `scripts/loading-art.ts`; after changing the cassette, run `node scripts/loading-art.mjs` with the dev server open.
- Keys: `L` LCD, `[` `]` dial, space play, arrows FF/REW and volume, `S` stop, `R` rec,
  `E` eject, `1`-`5` tapes, Esc full view.
- Over the YouTube player go only the glass and the camcorder's own characters (`src/osd.ts`); tape noise appears between clips. YouTube's API policies forbid overlays on the player, so expect to drop these if the site has to pass a review.

## Video scraper

Collects short, barely watched home videos (2005–2012, 100 views or fewer) through the
official YouTube Data API. It searches for the file names old cameras gave their clips
(`M2U00012`, `MVI 0123`, `DSCF3770`). Half of the searches go to iPhone "Send to YouTube"
uploads (`IMG_1234`), an idea from walzr.com/IMG_0001. Needs Node 20+ and `YOUTUBE_API_KEY`.

```bash
node --env-file=../unseen/.env scraper/scrape.mjs collect --searches=80
node --env-file=../unseen/.env scraper/scrape.mjs channels
node --env-file=../unseen/.env scraper/scrape.mjs refresh
node --env-file=../unseen/.env scraper/scrape.mjs import ../unseen/public/assets/video_id.json
```

- `collect` adds new videos. YouTube allows about 100 searches a day, which
  adds roughly 2,000 videos. Progress is saved after every search.
- `channels` reads the upload lists of every channel found so far that has not been scanned.
  This is where most videos come from: it needs no searches. Run it after `collect`, and
  run it again if it stops at the daily quota; it continues where it left off.
- Add `--asia` to `collect` or `channels` for Japan, Korea, Taiwan, Hong Kong and China:
  `collect` then searches everyday words in Japanese, Korean and Chinese (`scraper/asia.mjs`).
- `refresh` updates details and removes videos that can no longer be played.
- `look` checks the preview frames of clips it has not seen yet and rebuilds the tapes. Run it
  after `collect` or `channels`: new clips stay off the site until it has. It needs a Mac with
  Xcode's command line tools, but no API key.
- `export` rebuilds the tapes without calling YouTube, for example after a filter change.
- `import` brings in the original unseen list.

Rules are in `scraper/filters.mjs`. The full data is `scraper/data/pool.json`; the site
reads `public/tapes/index.json`, which lists one tape per upload year (`2008` to `2012`),
split into files of 1,000 clips.

## Raw footage only

`isRaw` in `scraper/filters.mjs` decides what reaches the tapes: titles that are only a camera's
file name, plus East Asian titles with no word for editing, music or a performance. New clips and
`refresh` also check YouTube's category, topics, tags and description.

`look` then judges what is in the picture. YouTube keeps three frames of every clip, and
`scraper/look.swift` reads them with Apple's Vision framework: concerts, instruments and stages,
captions, filmed screens and paper, darkness, blur, still pictures, and clips of objects or empty
rooms are left out, unless a person or an animal is in view. The scores are in
`scraper/data/looks.json`; the thresholds are in `lookReason` in `scraper/filters.mjs`, so after
changing one, `export` is enough. Nothing listens to the audio, so some music still gets through.

The same scores mark the clips with a person or an animal in them (`lifeOf`). The first three clips
of a tape are always such clips (`OPENING` in `src/deck.ts`), and so are nine in ten of the rest
(`LIVELY_SHARE` in `src/library.ts`).

## Recorded sounds

`public/sounds/manifest.json` maps a sound name to recordings, for example
`{ "keyDown": { "files": ["key-1.mp3", "key-2.mp3"], "gain": 0.8 } }`. Names are in `src/sound.ts`.
Sounds without a recording are synthesised. Sources and licences are in `public/sounds/CREDITS.md`.
