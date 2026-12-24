# TAPE

A 3D Hi8 camcorder whose LCD plays forgotten YouTube home videos. `npm install`, then
`npm run dev` and open http://localhost:5188.

- `src/camcorder.ts` model and moving parts, `src/deck.ts` rules of the machine,
  `src/sound.ts` sounds, `src/haptics.ts` what a phone in the hand feels with each of them, `src/finish.ts` what everything is made of (moulded plastic, metal, webbing, varnish, wear, dust and the screws), `src/art.ts` print and paper helpers, `src/poster.ts` the TAPE poster with its album prints and cut-out figures (frames loaded from YouTube; swap them at the top of `poster()`, scissor lines above it), `src/cassette.ts` the tapes, `src/film.ts` focus, sunlit air and grain, `src/sun.ts` leaf-dappled sunlight and dust, `src/glass.ts` reflections over the LCD and the video, `src/osd.ts` the characters on the LCD, `src/static.ts` the noise of an unread tape, `src/lens.ts` the ray-traced front of the zoom lens, `src/window.ts` the window both of them reflect, `src/shadow.ts` shadows that soften with distance, `src/room.ts` bare walls (a furnished version is kept in `extras/`, the earlier magazine wall in `extras/magazine-look/`), `src/player.ts` YouTube behind the LCD.
- The loading sheet is in `index.html` and needs no engine: the poster, and the 2008 tape as a film with a see-through
  background (`public/loading/`, HEVC for Safari and VP9 for the rest). Both are made from the site's own models by
  `scripts/loading-art.ts`; after changing the cassette, run `node scripts/loading-art.mjs` with the dev server open.
- The introduction newcomers are handed is in `index.html` too, with two saved pictures (`src/loading/flyer-*.webp`), so it is
  complete before the engine arrives. `scripts/flyer-art.ts` takes them; after changing the camcorder's looks, or to put
  another clip on its LCD, run `node scripts/loading-art.mjs flyer`.
- Keys: `L` LCD, `[` `]` dial, space play, arrows FF/REW and volume, `S` stop, `R` rec,
  `E` eject, `1`-`5` tapes, Esc full view.
- Over the YouTube player go only the glass and the camcorder's own characters (`src/osd.ts`); tape noise appears between clips. YouTube's API policies forbid overlays on the player, so expect to drop these if the site has to pass a review.

## Loading and speed on phones

- The bar on the loading sheet and the introduction is `wound()` in `index.html`: guessed from the clock while the engine
  downloads, then told by `src/main.ts` how far it is.
- A phone spends most of the first visit compiling shaders. They are all started at once (`Film.prepare`, `preparePasses`)
  and then drawn a few at a time (`Film.warm`), so the page never freezes. A new material or pass that appears later
  has to go through `film.prepare` too. Keep the number of lamps constant: hiding one, or a parent of one, recompiles
  every material in the room. `Surroundings.capture` turns lamps down instead.
- On phones the blur off the plane of focus is gathered at half size (`HALVE`, `GATHER`, `MIX` in `src/film.ts`).
  `RenderScale` in `src/rendering.ts` lowers the resolution of a phone that cannot keep up, and puts it back if that was not the reason.

## Camera finish

`src/reflections.ts` blends a local room capture into the specular
response. The probe omits the machine itself and refreshes once the tapes
settle or room assets change. The grain uses the existing mould texture.

Screen-space occlusion in `src/film.ts` only dims the room's share of the light
on a surface, since the sun casts its own shadows. `ground()` in `src/finish.ts`
darkens the desk around the machine and every tape from a few boxes (`MACHINE`,
`CASSETTE`); keep them in step with the outlines. A tape's patch follows it and
fades as it is lifted.

## Baked room lighting

`src/bounce.ts` adds light traced ahead of time to the live sun. The room's part
is small and ships inside the script. The camera's is 2 MB, so the first picture
does not wait for it: it loads once the room's pictures and the poster are there, and fades in. If it is missing or
does not match the model, the console says so and the room's light stays.

Run `npm run bake` to regenerate both lighting assets, or `npm run bake:camera`
for changes to the camera geometry, part order, paint or sun direction. The
camera bake uses Node 24 and a C++17 compiler (`CXX` or `c++`). The viewer
reads the saved data and needs no compiler.

- `scripts/bake-light.mjs` writes `src/materials/bounce.bin`. It traces five
  diffuse bounces against room proxies, averaging the foliage transmission.
  The desk map includes the fixed chassis footprint. Moving objects sample
  six directional irradiance grids at their current positions.
- `scripts/bake-camera.mjs` builds the actual camcorder and sends its opaque
  triangle positions and base pigments to `scripts/trace-camera.cpp`. The BVH
  tracer takes 96 cosine-weighted paths per sample, up to two local bounces
  and separate sun visibility rays. It stores RGB reflected light and
  occlusion in `src/materials/camera-gi.bin` (gzip). Broad faces and long
  bevels use a packed atlas. Fine details use existing vertex interpolation.
  Instanced ribs cast shadows but receive only the room and live lighting.

The LCD, cassette door, zoom ring and chassis are traced independently.
The recording button and dial use their reference pose. Other moving keys
receive socket shading and rely on live contact shadows for their travel.
Baked colour transfer is fixed within each assembly. The live camera, LCD spill,
sun and environment reflections still move. Five of the
14 screen-space occlusion samples target shorter distances. No extra draw pass
is required.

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
