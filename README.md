# Piano Coach

Shows you which keys to play and how long to hold them, and checks every note as you play it on your own piano. It is a web app made for iPhone, with no account and no server: nothing you play leaves the phone.

## How it hears the piano

| Input | Where it works | What it can check |
|---|---|---|
| Microphone | Safari on iPhone | One note at a time: which key, and when. Not chords, not both hands, not when you let go. |
| USB or Bluetooth MIDI | Browsers with Web MIDI. On iPhone that means an app such as MIDIWeb Browser, because Safari has none. | Everything: chords, both hands, how long each key is held. |

When the microphone cannot tell which key was played, the app says so and does not count it.

## Adding a PDF

Choose “Add a PDF of notes”. The app reads the notes from the drawing itself, so the file must come from a notation program (MuseScore, LilyPond, Verovio and similar), not from a scanner or camera. It marks the bars it is not sure about, shows every bar beside the printed page, and lets you correct a note by tapping it. The file and your corrections stay on the phone.

Known limits: repeat signs are not followed, a missing note cannot be added yet, pieces without bar lines are mostly marked as unsure, and finger numbers are the app's own suggestions.

## Run it

```
npm start     # then open http://localhost:8080
npm test
```

There is no build step. `js/engine.js` judges the playing, `js/pitch.js` names notes from audio, `js/input.js` joins MIDI, microphone and screen keys, and `js/songs.js` holds the pieces. `js/score/` reads PDFs: `extract.js` pulls the drawing out of a page, `shapes.js` and `known.js` recognise symbols, `read.js` turns them into notes.

## Not tested yet

A real iPhone and a real piano in a room. The microphone path is tested with synthetic tones, and by hand with piano recordings fed to a desktop browser as its microphone.

## Credits

PDF files are opened with [PDF.js](https://mozilla.github.io/pdf.js/) by Mozilla, Apache License 2.0, in `vendor/pdfjs`. The symbol shapes in `js/score/known.js` are measured from Bravura, Leland, Petaluma, Leipzig, Finale Maestro, Gootville and Emmentaler.

Piano sound: Salamander Grand Piano by Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), shortened and converted to mono.

Gnossienne No. 1 follows the [Mutopia Project edition](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2035) by Knute Snortum, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Its notes in `js/songs.js` stay under that licence. The other songs are own arrangements of public domain tunes.
