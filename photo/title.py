"""Reads the title of a song in the picture: the largest line of print above the first staff.
Uses two small networks of PaddleOCR: one finds lines of text, the other reads one line."""
import re

import cv2
import numpy as np

SURE = 0.8  # below this the title is not used; the learner can type one
# Print right above a staff that is about playing, also on pages that go on from the one before.
PLAYING = re.compile(r'(a tempo|accel|adagi|allegr|andant|cresc|decresc|dim|dolce|grave|intro|larg|lent|maestoso|moderat|poco|prest|rall|rit|slow|tempo|vivace|\W*=)', re.I)


def upright(points):
    """The corners of a rectangle as top left, top right, bottom right, bottom left. Lines of text are wide."""
    points = points[np.argsort(points[:, 0])]
    left, right = points[:2], points[2:]
    left, right = left[np.argsort(left[:, 1])], right[np.argsort(right[:, 1])]
    return np.array([left[0], right[0], right[1], left[1]], np.float32)


def find_lines(net, image):
    """Corners of every line of text."""
    height, width = image.shape[:2]
    scale = min(1.5, 960 / max(height, width))
    size = [max(32, int(round(v * scale / 32)) * 32) for v in (width, height)]
    small = cv2.resize(image, size, interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR).astype(np.float32) / 255
    small = (small - np.array([0.485, 0.456, 0.406], np.float32)) / np.array([0.229, 0.224, 0.225], np.float32)
    seen = net.run(None, {net.get_inputs()[0].name: small.transpose(2, 0, 1)[None].astype(np.float32)})[0][0, 0]
    found = []
    for shape in cv2.findContours((seen > 0.3).astype(np.uint8), cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)[0]:
        box = upright(cv2.boxPoints(cv2.minAreaRect(shape)))
        wide, high = np.linalg.norm(box[1] - box[0]), np.linalg.norm(box[3] - box[0])
        if min(wide, high) < 3 or wide < high * 0.8:
            continue
        inside = np.zeros(seen.shape, np.uint8)
        cv2.fillPoly(inside, [box.astype(np.int32)], 1)
        if seen[inside > 0].mean() < 0.6:
            continue
        # The network marks the middle of a line, so the box grows again on every side.
        grow = wide * high * 1.5 / (2 * (wide + high))
        along, down = (box[1] - box[0]) / wide, (box[3] - box[0]) / high
        box += grow * np.array([-along - down, along - down, along + down, down - along])
        found.append(box * np.array([width / size[0], height / size[1]], np.float32))
    return found


def read_line(net, letters, image, box):
    """The text in a box and how sure the network is of it, 0 to 1."""
    wide, high = (max(np.linalg.norm(box[a] - box[b]) for a, b in pairs) for pairs in (((0, 1), (3, 2)), ((0, 3), (1, 2))))
    width = int(np.clip(np.ceil(48 * wide / high), 48, 1600))
    flat = np.array([[0, 0], [width, 0], [width, 48], [0, 48]], np.float32)
    line = cv2.warpPerspective(image, cv2.getPerspectiveTransform(box.astype(np.float32), flat), (width, 48), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)
    line = np.pad(line, ((0, 0), (0, max(0, 320 - width)), (0, 0)), constant_values=127)  # grey is zero for the network
    said = net.run(None, {net.get_inputs()[0].name: (line.astype(np.float32) / 127.5 - 1).transpose(2, 0, 1)[None]})[0][0]
    best, sure = said.argmax(axis=1), said.max(axis=1)
    new = (best != 0) & (best != np.concatenate([[0], best[:-1]]))
    text = ''.join(letters[i - 1] if i <= len(letters) else ' ' for i in best[new])
    return ' '.join(text.split()), float(sure[new].mean()) if new.any() else 0.0


def find_title(image, staves, find, read, letters):
    """image: the page in colour. staves: as in watch.py. Returns '' when there is no title or it can't be read well."""
    first = min(staves, key=lambda s: s['top'])
    gap, (x0, top0), (x1, top1) = first['gap'], first['ends'][0], first['ends'][2]  # both ends of its top line
    # The page is turned until this line is level, or a tilted title would reach below its other end.
    wide = float(np.hypot(x1 - x0, top1 - top0))
    image = cv2.warpAffine(image, cv2.getRotationMatrix2D((x0, top0), float(np.degrees(np.arctan2(top1 - top0, x1 - x0))), 1), image.shape[1::-1], borderMode=cv2.BORDER_REPLICATE)
    first = {'top': top0, 'x0': x0, 'x1': x0 + wide}
    middle = x0 + wide / 2
    # A picture can show more than the page, so only the part near the staff counts.
    top, bottom = int(max(0, first['top'] - gap * 45)), int(first['top'] - gap)
    left, right = int(max(0, first['x0'] - gap * 6)), int(min(image.shape[1], first['x1'] + gap * 6))
    if bottom - top < gap * 2:
        return ''
    part, lines = image[top:bottom, left:right], []
    for box in find_lines(find, part):
        text, sure = read_line(read, letters, part, box)
        lines.append({'text': text, 'sure': sure, 'high': float(np.linalg.norm(box[3] - box[0])) / gap, 'x0': float(box[0][0] + box[3][0]) / 2 / gap, 'x1': float(box[1][0] + box[2][0]) / 2 / gap,
                      'y': float(box[:, 1].mean()) / gap, 'above': (first['top'] - top - float(box[:, 1].mean())) / gap})
    return pick(lines, (middle - left) / gap, wide / gap)


def joined(lines):
    """Words of one line of print that were found apart."""
    out = []
    for line in sorted(lines, key=lambda l: l['x0']):
        near = [o for o in out if abs(o['y'] - line['y']) < 0.4 * line['high'] and 0.7 < o['high'] / line['high'] < 1.4 and -0.5 * line['high'] < line['x0'] - o['x1'] < 1.2 * line['high']]
        if near:
            near[0].update(text=f"{near[0]['text']} {line['text']}", x1=line['x1'], sure=min(near[0]['sure'], line['sure']), high=max(near[0]['high'], line['high']))
        else:
            out.append(dict(line))
    return out


def pick(lines, middle, wide):
    """All lengths are in gaps between two staff lines; middle and wide are those of the first staff."""
    best, most = None, 0
    for line in joined([l for l in lines if sum(c.isalnum() for c in l['text']) and l['sure'] >= 0.5]):
        off = abs((line['x0'] + line['x1']) / 2 - middle) / wide
        if sum(c.isalpha() for c in line['text']) < 3 or line['above'] < 6 and off > 0.1 and PLAYING.match(line['text']):
            continue
        # Composers and speeds stand at the sides in small print. A title there has to be large.
        if line['high'] < (3 if off < 0.25 else 4.5):
            continue
        if line['high'] * (1 - off) > most:
            best, most = line, line['high'] * (1 - off)
    return tidy(best['text']) if best and best['sure'] >= SURE else ''


def tidy(text):
    bare = text.strip(' .*-–').strip('"“”„\'’‘').strip(' .')
    return text.strip(' *-–') if re.search('["“”„]', bare) else bare  # quotes around a part of it stay
