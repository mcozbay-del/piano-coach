# The network behind `js/score/hands.js`

`node dump.mjs` writes what is known about every note in `library/` (`X.f32`), its true hand (`Y.u8`) and its piece (`G.i32`). `python3 train.py 55` trains for 55 seconds with numpy on every second piece and writes `net.json`; its weights go into `js/score/hands-net.js`.

Measured on the pieces it was not trained on, with every note held to the end of the bar as a pedal does: 94.6% of the notes in the right hand, 86.6% before. On 36 people playing (PianoVAM, only used for checking): 88%, 83% before.
