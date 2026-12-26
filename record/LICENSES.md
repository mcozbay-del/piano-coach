# Licences of the recording listener

The files in this folder that were written for Piano Coach are `index.html`, `page.js`, `net.js`, `decode.js`, `check.js`, `beats.js`, `draft.js` and `files.json`. They use the works below.

**Transkun** 2.0.1 by Yujia Yan, https://github.com/Yujia-Yan/Transkun, MIT licence, copyright (c) 2021 Yujia Yan. `models/piano.onnx`, `score.onnx`, `heads.onnx`, `filters.f32` and `windows.f32` hold its trained network, taken from the ONNX version at https://huggingface.co/TuesdayCrowd/transkun-onnx. Changes made here: the network is cut into two parts so that a phone needs less memory, and the weights are stored as 16-bit numbers. `decode.js` follows the way the original turns the network's output into notes. The authors trained the network on the MAESTRO dataset (Google, CC BY-NC-SA 4.0). No recording from it is stored here.

**Basic Pitch** 0.4.0 by Spotify, https://github.com/spotify/basic-pitch, [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), copyright 2022 Spotify AB, notice in `basic-pitch-NOTICE.txt`. `models/any.onnx` is its network, unchanged. `check.js` follows its way of finding notes.

**ONNX Runtime Web** (`../photo/ort/`), Microsoft, MIT licence.

## MIT licence of Transkun

MIT License

Copyright (c) 2021 Yujia Yan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
