# Licences of the picture reader

The files in this folder that were written for Piano Coach are `index.html`, `page.js`, `read.js`, `py.js`, `net.js`, `reader.py`, `watch.py`, `title.py` and `files.json`. They use the works below.

**homr** (`homr.zip`), version 1.0.0, copyright its authors.
Uses homr (https://github.com/liebharc/homr), licensed under AGPL-3.0, with an additional permission under section 7 for apps that call it. `homr.zip` holds the complete, unchanged source of the `homr/` directory, the licence (`LICENSE`) and the permission (`LICENSE_EXCEPTION.md`). The permission says:

> You may combine the homr Library with Independent Modules and convey the combination. You may license the Independent Modules under terms of your choice, provided that:
>
> a. The homr Library, including all your changes to it, remains licensed under the AGPL with this permission, and you provide its Corresponding Source as AGPL section 6 requires.
>
> b. The combination shows "Uses homr (https://github.com/liebharc/homr), licensed under AGPL-3.0" in its Appropriate Legal Notices, for example on an About or credits screen. If the combination has no user interface, the notice goes into its documentation.

**The trained networks** (`models/`, except the two for the title), by the authors of homr, are licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Change made here: the weights are stored as 16-bit numbers to make the download smaller. The changed files are under the same licence.

| Files | Work | Licence |
| --- | --- | --- |
| `runtime/pyodide*`, `runtime/python_stdlib.zip` | [Pyodide](https://github.com/pyodide/pyodide) 314.0.8, with Python 3.14 | MPL-2.0, PSF-2.0 |
| `runtime/numpy*` | [NumPy](https://github.com/numpy/numpy) 2.4.6 | BSD-3-Clause |
| `runtime/opencv*` | [opencv-python](https://github.com/opencv/opencv-python) 4.11 | Apache-2.0, MIT |
| `runtime/pillow*` | [Pillow](https://github.com/python-pillow/Pillow) 12.2.0 | MIT-CMU |
| `models/title_find.onnx`, `models/title_read.onnx`, `letters.txt` | [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) PP-OCRv5 mobile detection and Latin recognition, copyright PaddlePaddle Authors. Change made here: weights stored as 16-bit numbers | Apache-2.0, see `PaddleOCR-LICENSE.txt` |
| `ort/` | [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) | MIT |
