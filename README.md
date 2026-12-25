# Piano Coach

Shows you which keys to play and how long to hold them, and checks every note as you play it on your own piano. It is a web app made for iPhone, with no account and no server: nothing you play leaves the phone.

## How it hears the piano

| Input | Where it works | What it can check |
|---|---|---|
| Microphone | Safari on iPhone | One note at a time: which key, and when. Not chords, not both hands, not when you let go. |
| USB or Bluetooth MIDI | Browsers with Web MIDI. On iPhone that means an app such as MIDIWeb Browser, because Safari has none. | Everything: chords, both hands, how long each key is held. |

When the microphone cannot tell which key was played, the app says so and does not count it.

## Run it

```
npm start     # then open http://localhost:8080
npm test
```

There is no build step. `js/engine.js` judges the playing, `js/pitch.js` names notes from audio, `js/input.js` joins MIDI, microphone and screen keys, and `js/songs.js` holds the pieces.

## Not tested yet

A real iPhone and a real piano in a room. The microphone path is tested with synthetic tones, and by hand with piano recordings fed to a desktop browser as its microphone.

## Credits

Piano sound: Salamander Grand Piano by Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), shortened and converted to mono.

Gnossienne No. 1 follows the [Mutopia Project edition](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2035) by Knute Snortum, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Its notes in `js/songs.js` stay under that licence. The other songs are own arrangements of public domain tunes.
