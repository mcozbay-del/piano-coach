# Piano Coach

Shows you which keys to play and how long to hold them, and checks every note as you play it on your own piano. It is a web app made for iPhone, with no account and no server: nothing you play leaves the phone.

## How it hears the piano

| Input | Where it works | What it can check |
|---|---|---|
| Microphone | Safari on iPhone | One note at a time: which key, and when. Not chords, not both hands, not when you let go. |
| USB or Bluetooth MIDI | Browsers with Web MIDI. On iPhone that means an app such as MIDIWeb Browser, because Safari has none. | Everything: chords, both hands, how long each key is held. |

When the microphone cannot tell which key was played, the app says so and does not count it.

## Finding a song

The search box looks through about 550 pieces that come with the app: carols, folk tunes, hymns, easy versions and piano classics. It searches titles, composers and other names, among them Turkish ones, and forgives typing mistakes and missing accents. A piece is fetched when you open it and stays on the phone after that. Each one shows where its notes come from and under which licence.

When a song is not there, “Add a song” takes a file, and two links look for the title elsewhere.

## Adding your own file

- **MusicXML** (`.musicxml`, `.mxl`): exact, with both hands.
- **MIDI** (`.mid`): if the file does not say which hand plays what, the app shares the notes itself.
- **PDF**: read from the drawing itself, so it must come from a notation program (MuseScore, LilyPond, Verovio and similar), not from a scanner or camera. The app marks the bars it is not sure about, shows every bar beside the printed page, and lets you correct, move, add or remove notes there. It also says where a hand has nothing written and when a bar is shorter than its neighbours.

The file and your corrections stay on the phone.

A MIDI file does not always say where bars begin. The app guesses an upbeat, and you can move the bar lines in the song's settings.

Known limits: repeat signs are not followed, pieces without bar lines are mostly marked as unsure in a PDF, and finger numbers are suggestions unless the source prints them.

## Run it

```
npm start     # then open http://localhost:8080
npm test
```

There is no build step. `js/engine.js` judges the playing, `js/pitch.js` names notes from audio, `js/input.js` joins MIDI, microphone and screen keys, and `js/songs.js` holds the pieces. `js/score/` reads PDFs: `extract.js` pulls the drawing out of a page, `shapes.js` and `known.js` recognise symbols, `read.js` turns them into notes; `midi.js` and `musicxml.js` read those files. `js/words.js` holds the Turkish texts. `js/search.js` and `js/catalogue.js` find and open the pieces in `library/`, which `tools/catalogue/` builds.

## Not tested yet

A real iPhone and a real piano in a room. The microphone path is tested with synthetic tones, and by hand with piano recordings fed to a desktop browser as its microphone.

## Credits

PDF files are opened with [PDF.js](https://mozilla.github.io/pdf.js/) by Mozilla, Apache License 2.0, in `vendor/pdfjs`. The symbol shapes in `js/score/known.js` are measured from Bravura, Leland, Petaluma, Leipzig, Finale Maestro, Gootville and Emmentaler.

Piano sound: Salamander Grand Piano by Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), shortened and converted to mono.

Gnossienne No. 1 follows the [Mutopia Project edition](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2035) by Knute Snortum, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Its notes in `js/songs.js` stay under that licence. The other songs are own arrangements of public domain tunes.

The pieces in `library/` come from two free collections. Every file names its source, the person who typed it and its licence (public domain, CC0, CC BY or CC BY-SA), and stays under that licence:

- the [Mutopia Project](https://www.mutopiaproject.org/), typeset by its volunteers;
- [PDMX](https://github.com/pnlong/PDMX) by Phillip Long, Zachary Novack, Taylor Berg-Kirkpatrick and Julian McAuley, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): scores that MuseScore users released into the public domain. Which hand plays what is the app's own guess there.
