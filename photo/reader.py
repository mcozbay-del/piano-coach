"""Runs homr inside the browser. homr itself is unchanged (homr.zip); this file only stands in for the
libraries that do not exist there: onnxruntime is replaced by one that asks the page's own network worker."""
import json, sys, types, typing
import numpy as np
from js import ask  # ask(what, buffers) -> [answer, buffers], waits for the network worker

TYPES = {'float32': np.float32, 'int64': np.int64}


class OrtValue:
    """A result that may still live in the network worker."""
    def __init__(self, data=None, handle=None):
        self.data, self.handle = data, handle

    @staticmethod
    def ortvalue_from_numpy(array, *_):
        return OrtValue(array)

    def numpy(self):
        return self.data

    def __del__(self):
        if self.handle is not None:
            dropped.append(self.handle)


dropped = []
KEEP = 'cache_out'  # results that only go back into the network stay where they are


def pack(name, value):
    if isinstance(value, OrtValue):
        if value.handle is not None:
            return {'name': name, 'handle': value.handle}, None
        value = value.data
    value = np.ascontiguousarray(value)
    return {'name': name, 'type': value.dtype.name, 'shape': list(value.shape)}, value.tobytes()


class Node:
    def __init__(self, name):
        self.name = name


class InferenceSession:
    def __init__(self, path, *_, **__):
        name = path.split('/')[-1]
        self.model = next(m for m in ('segnet', 'encoder', 'decoder', 'staff_pieces', 'staff_relations', 'numbers', 'title_find', 'title_read') if name.startswith(m))

    def get_providers(self):
        return ['CPUExecutionProvider']

    def get_inputs(self):
        return [Node(n) for n in json.loads(ask(json.dumps({'do': 'names', 'model': self.model}), [])[0])['inputs']]

    def io_binding(self):
        return Binding()

    def run(self, outputs, inputs, *_):
        if self.model == 'segnet':  # one square at a time needs far less memory
            batch = inputs['input']
            return [np.concatenate([self.once(outputs, {'input': batch[i:i + 1]})[0].data for i in range(len(batch))])]
        return [v.data for v in self.once(outputs, inputs)]

    def once(self, outputs, inputs):
        heads, buffers = [], []
        for name, value in inputs.items():
            head, data = pack(name, value)
            heads.append(head)
            if data is not None:
                buffers.append(data)
        drop = dropped[:]
        dropped.clear()
        answer = ask(json.dumps({'do': 'run', 'model': self.model, 'inputs': heads, 'outputs': outputs, 'keep': KEEP, 'drop': drop}), buffers)
        out, at = [], 1
        for head in json.loads(answer[0]):
            if 'handle' in head:
                out.append(OrtValue(handle=head['handle']))
            else:
                out.append(OrtValue(np.frombuffer(answer[at].to_py(), TYPES[head['type']]).reshape(head['shape'])))
                at += 1
        return out

    def run_with_iobinding(self, binding=None, iobinding=None):
        binding = binding or iobinding
        if self.model == 'segnet':
            binding.results = [OrtValue(self.run(None, binding.inputs)[0])]
        else:
            binding.results = self.once(binding.outputs or None, binding.inputs)
        binding.outputs = []


class Binding:
    def __init__(self):
        self.inputs, self.outputs, self.results = {}, [], []

    def bind_cpu_input(self, name, value):
        self.inputs[name] = value

    bind_ortvalue_input = bind_cpu_input

    def bind_output(self, name, *_):
        self.outputs.append(name)

    def get_outputs(self):
        return self.results


def module(name, **what):
    found = types.ModuleType(name)
    found.__dict__.update(what)
    sys.modules[name] = found
    return found


class Missing:
    """homr looks for titles and reads PDF files with these; the app does not use that."""
    def __init__(self, *_, **__):
        raise RuntimeError('not available in the browser')


module('onnxruntime', InferenceSession=InferenceSession, OrtValue=OrtValue, get_available_providers=lambda: ['CPUExecutionProvider'], set_default_logger_severity=lambda _: None)
module('rapidocr', RapidOCR=Missing)
module('rapidocr.utils')
module('rapidocr.utils.output', RapidOCROutput=Missing)
module('requests')
module('pypdfium2')
module('typing_extensions', Self=typing.Self)


def new_angles(cv2):
    """homr expects OpenCV 4.13 or later, which gives the angle of a rectangle from -90 to 0. Pyodide has 4.11, which gives 0 to 90."""
    plain = cv2.minAreaRect

    def min_area_rect(points):
        centre, (width, height), angle = plain(points)
        return (centre, (height, width), angle - 90) if angle > 0 else (centre, (width, height), angle)
    if tuple(int(v) for v in cv2.__version__.split('.')[:2]) < (4, 13):
        cv2.minAreaRect = min_area_rect


def read(path):
    import cv2
    new_angles(cv2)
    from watch import read_page
    found = read_page(path)
    if 'problem' not in found:
        try:
            found['title'] = title_of(cv2.imread(path), found['staves'])
        except Exception as problem:  # without a title there is still a song
            print('title:', problem, file=sys.stderr)
    return json.dumps(found)


def title_of(image, staves):
    from title import find_title
    with open('/lib/reader/letters.txt', encoding='utf-8') as file:
        letters = file.read().split('\n')
    return find_title(image, staves, InferenceSession('title_find'), InferenceSession('title_read'), letters)
