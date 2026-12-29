# Piano Coach

Shows you which keys to play and how long to hold them, and checks every note as you play it on your own piano. It is a web app made for iPhone, with no account and no server: nothing you play leaves the phone.

## How it hears the piano

| Input | Where it works | What it can check |
|---|---|---|
| Microphone | Safari on iPhone | Which key, and when. In chords and with both hands most notes, not all: in tests with recorded piano sounds about half (big chords) to 9 of 10 (a melody over a simple bass) of the notes played right were confirmed, 6 to 8 of 10 wrong melody notes were caught, and the rest stays out of the score. It also notices when one hand is not played at all. It can't tell a note from the same note an octave away, or when you let go. |
| USB or Bluetooth MIDI | Browsers with Web MIDI. On iPhone that means an app such as MIDIWeb Browser, because Safari has none. | Everything: chords, both hands, how long each key is held. |

When the microphone cannot tell which key was played, the app says so and does not count it.

## Finding a song

The search box looks through about 450 pieces that come with the app: carols, folk tunes, hymns, easy versions and piano classics. It searches titles, composers and other names, among them Turkish ones, and forgives typing mistakes and missing accents. A piece is fetched when you open it and stays on the phone after that. Each one shows where its notes come from and under which licence.

When a song is not there, “Add a song” takes a file, and two links look for the title elsewhere.

## Adding your own file

- **MusicXML** (`.musicxml`, `.mxl`): exact, with both hands.
- **MIDI** (`.mid`): if the file does not say which hand plays what, the app shares the notes itself.
- **PDF**: read from the drawing itself, so it must come from a notation program (MuseScore, LilyPond, Verovio and similar), not from a scanner or camera. The app marks the bars it is not sure about, shows every bar beside the printed page, and lets you correct, move, add or remove notes there. It also says where a hand has nothing written and when a bar is shorter than its neighbours. When every bar adds up and the drawing reads back without a fault, the song can also be played from a sheet (`js/score/page.js`).

- **Photo or scan** (early test): one page at a time, read on the phone by [homr](https://github.com/liebharc/homr) after a single download of about 160 MB. The title is read too, with two networks of [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR), and can be changed. The result is a draft. The app opens it beside the picture, at the bar it is least sure of, and asks you to compare every bar. Pages whose staff lines can't be seen are refused.
- **Backup**: Settings saves all own songs, corrections, scores and their source files in one file and brings them back without duplicates.
- **Recording of a piano** (early test): up to 6 minutes, solo piano only, heard on the phone by [Transkun](https://github.com/Yujia-Yan/Transkun) after a single download of about 47 MB. When singing or other instruments are heard it stops. The player confirms the beat and the bars by ear or by tapping along. The result is a draft, with the recording beside it to compare.

The file and your corrections stay on the phone.

A MIDI file does not always say where bars begin. The app guesses an upbeat, and you can move the bar lines in the song's settings.

Known limits: repeat signs are not followed, pieces without bar lines are mostly marked as unsure in a PDF, and finger numbers are suggestions unless the source prints them.

## Run it

```
npm start     # then open http://localhost:8080
npm test
```

There is no build step. `js/engine.js` judges the playing, `js/pitch.js` names notes from audio, `js/verify.js` checks a chord's sound against the keys the song wants, `js/tune.js` sets how closely the microphone listens and writes a sound report, `js/input.js` joins MIDI, microphone and screen keys, and `js/songs.js` holds the pieces. `js/stage.js` draws the falling notes and the keyboard, `js/cards.js` the card above them that says what to press, `js/player.js` the buttons that let you hear the song, `js/force.js` how loud each note sounds, from the printed signs, `js/covers.js` a picture for every song, `js/icons.js` the signs, `js/first.js` the drawings for setting the microphone the first time, `js/allow.js` those for giving it back its permission, and `js/cable.js` those for the cable. `js/sheet.js` writes a song as real notes on two staves, from `js/score/printed.js`, which holds how the source prints it, and `js/check.js` reads the finished sheet back and compares it with the song: only a sheet without a fault is offered. The whole look is set at the top of `css/app.css`. `js/score/` reads PDFs: `extract.js` pulls the drawing out of a page, `shapes.js` and `known.js` recognise symbols, `read.js` turns them into notes; `midi.js` and `musicxml.js` read those files. `photo/` is the page that reads pictures: homr's Python runs in Pyodide (`py.js`, `reader.py`, `watch.py`), its networks in ONNX Runtime (`net.js`), and `js/score/picture.js` turns the result into notes. The two share memory, so `sw.js` adds the headers that isolate that page. `record/` turns a recording into notes: `decode.js` and `check.js` run the networks in a worker (`net.js`), `beats.js` guesses the beat and the bars, `draft.js` makes the song. `js/words.js` holds the Turkish texts and puts the chosen language on the screen, `js/dutch.js` holds the Dutch ones. `js/search.js` and `js/catalogue.js` find and open the pieces in `library/`, which `tools/catalogue/` builds.

## Not tested yet

Reading pictures on an iPhone: it has only run in desktop Chromium.

A real iPhone and a real piano in a room. The microphone path is tested with synthetic tones, and by hand with piano recordings fed to a desktop browser as its microphone.

## Credits

Uses homr (https://github.com/liebharc/homr), licensed under AGPL-3.0, to read pictures. Its trained networks are under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Everything in `photo/` is listed in [photo/LICENSES.md](photo/LICENSES.md). Transkun (MIT) and Basic Pitch (Apache 2.0) hear recordings; see [record/LICENSES.md](record/LICENSES.md).

PDF files are opened with [PDF.js](https://mozilla.github.io/pdf.js/) by Mozilla, Apache License 2.0, in `vendor/pdfjs`. Its decoders for scanned pages (JBIG2 and CCITT from PDFium, JPEG 2000 from OpenJPEG, colours from qcms) are in `vendor/pdfjs/wasm` with their licences. The symbol shapes in `js/score/known.js` are measured from Bravura, Leland, Petaluma, Leipzig, Finale Maestro, Gootville and Emmentaler.

Piano sound: Salamander Grand Piano by Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), shortened and converted to mono.

Gnossienne No. 1 follows the [Mutopia Project edition](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2035) by Knute Snortum, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Its notes in `js/songs.js` stay under that licence. The other songs are own arrangements of public domain tunes.

The pieces in `library/` come from two free collections. Every file names its source, the person who typed it and its licence (public domain, CC0, CC BY or CC BY-SA), and stays under that licence:

- the [Mutopia Project](https://www.mutopiaproject.org/), typeset by its volunteers;
- [PDMX](https://github.com/pnlong/PDMX) by Phillip Long, Zachary Novack, Taylor Berg-Kirkpatrick and Julian McAuley, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): scores that MuseScore users released into the public domain.
