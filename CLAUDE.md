# Piano Coach

A web app that shows which piano keys to press and checks the playing, by microphone or MIDI. Main target: Safari on iPhone. Plain JavaScript modules, no build step, no server. GitHub Pages publishes `main` as it is, so every push is a release.

What each file does: [README.md](README.md), "Run it". Song library: [tools/catalogue/README.md](tools/catalogue/README.md).

## Commands
- `npm start` opens it on http://localhost:8080, `npm test` runs all tests, `node --test tests/pitch.test.js` runs one file.

## With every change
- Raise the number in `CACHE` in `sw.js`, or phones keep the old files. Add a new file to `FILES` there.
- Large downloads have their own caches (`piano-photo-1`, `piano-record-1`). Raise those only when a model or runtime file changes.
- Screen texts are written in English in the code and translated in `js/words.js` (Turkish) and `js/dutch.js` (Dutch). Every new text needs both; `tests/words.test.js` checks most of them.
- Don't edit `library/` by hand. Correct single notes in `tools/catalogue/notes.txt` and build again.
- Colours, sizes, corners and the font are set once, in `:root` of `css/app.css`. `js/stage.js` draws with the same values, so write no colour anywhere else. Only the song pictures in `js/covers.js` have their own.
- ✓, ✕, ? and round (right hand) or square (left hand) carry the meaning, because the colours look alike to colour-blind eyes. Never drop them to save room. A note that was not checked is never a filled colour.

## Rules
- Never praise a wrong key and never blame a right one. When the sound does not tell, say so.
- Never invent notes. A piece with doubtful notes stays out. Don't scrape sheet music sites, and leave out arrangements by someone who did not release them.
- The player's files and sound stay on the device.
- `photo/homr.zip` stays unchanged and its credit line stays on the page. See `photo/LICENSES.md` and `record/LICENSES.md`.
- Recordings and soundfonts used for testing don't belong in this repository.

## Known traps
- iPhone microphones deliver very soft sound: plan for peaks of 0.002 to 0.01. In `js/pitch.js` compare with the measured room noise, never with a fixed level, and test at several levels.
- Safari on iPhone has no Web MIDI, and the Home Screen app has its own storage.
- PDMX: read its MusicXML files, not its own note files.
- The recording network needs pieces of exactly 691 frames; other lengths silently lose notes.
