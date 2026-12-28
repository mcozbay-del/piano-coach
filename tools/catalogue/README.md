# Building the library

`library/` is generated. To rebuild it you need LilyPond 2.24, Python 3, Node, and:

1. The Mutopia Project as a folder (`MutopiaProject-master`, from GitHub), with `piano.json` and `hymn.json`: one entry per piece with path, title, composer, opus, licence and maintainer from its header.
2. PDMX (`PDMX.tar.gz` unpacked in `x/`), with `cand.json`: the piano scores worth a look, and `mxl/`: the MusicXML files of those scores (`mxl.tar.gz` from Zenodo, record 15571083), named like the note files.

Run `npm install` in this folder once. Then:

- `conv.sh <file.ly> <name>` runs LilyPond with `dump.ily`, which writes every note, bar and tie as text instead of drawing it.
- `sheet.sh <file.ly> <name>` does the same with `sheet.ily`, which writes how the piece is printed: staves, voices, note values, rests, ties, clefs. `lily.mjs` reads it. The files belong in `<mutopia folder>/sheet/`.
- `force.sh <file.ly> <name>` does it with `force.ily`, which writes the printed loudness, accents and pedal, for the player. The files belong in `<mutopia folder>/force/`.
- `collect.py` joins those with `mut.py` into `mut.json`.
- `node build.mjs <mutopia folder> <pdmx folder>` picks, checks and writes the pieces.

`mutopia.txt` and `pdmx.txt` hold the choices: title, composer, other names, speed. PDMX pieces are only taken when they are listed there and their MusicXML is at hand. The app's own importer reads it. PDMX's note files (`data/`) are not used for the notes: voices drift apart in them and 8va lines are ignored. `build.mjs` refuses a piece when bars are empty or do not add up, when notes fall outside the piano or when chords do not fit a hand.

Leave out: arrangements by a named person who is not the one that released them, and anything with a copyright notice.

Every tie names the two notes it joins, so ties are never guessed. The staff says which hand plays, unless that hand could not do it: then a whole voice goes to the other hand. `hands.txt` corrects guessed hands. `own/` holds simple versions put together from a score for voice and piano; they are listed at the end of `piano.json` with `own: true`. `build.mjs` also counts places that look wrong for one hand; a piece with many stays out, one with a few says "Notes not checked yet". `/tmp/cat-report.txt` and `/tmp/cat-odd.txt` list the counts and the unlikely speeds.

`library/sheets/` holds how each piece is printed, for the sheet of music. A piece gets one only when every printed key is in the song, every note of the song is in the print, and `js/check.js` reads the drawn sheet without a fault. `build.mjs` lists the others with the reason. Nothing is worked out by guess: without its print a library piece has no sheet.
