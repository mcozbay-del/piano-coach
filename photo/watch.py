"""Runs homr on one picture and notes, from outside, what the app needs besides the MusicXML:
how sure the network was of every symbol, where the staves are, and whether their lines can be seen."""
import numpy as np

try:
    from js import tell  # says how many staves there are to read
except ImportError:
    def tell(count):
        pass


class FaintLines(Exception):
    pass


def surest(logits):
    logits = np.asarray(logits, dtype=np.float64).reshape(-1)
    return float(1 / np.exp(logits - logits.max()).sum())


class Watched:
    """Stands in front of the decoder network and keeps the probability of every choice."""
    def __init__(self, net):
        self.net, self.sure = net, []

    def run_with_iobinding(self, iobinding):
        self.net.run_with_iobinding(iobinding=iobinding)
        self.sure.append([surest(v.numpy()) for v in iobinding.get_outputs()[:4]])  # rhythm, pitch, sharp or flat, hand


def watch_decoder():
    from homr.transformer.decoder_inference import ScoreDecoder
    if hasattr(ScoreDecoder, 'plain'):
        return
    ScoreDecoder.plain = ScoreDecoder.generate

    def generate(self, *args, **kwargs):
        net = self.net
        self.net = Watched(net)
        try:
            symbols = self.plain(*args, **kwargs)
            for symbol, sure in zip(symbols, self.net.sure):
                symbol.sure = min(sure) if symbol.rhythm.startswith('note') else sure[0]
        finally:
            self.net = net
        return symbols
    ScoreDecoder.generate = generate


def seen_lines(staff, image):
    """For each of the five lines, on how much of its length there is ink."""
    image = image if image.ndim == 2 else image.mean(axis=2)
    height, width = image.shape
    found = [[] for _ in range(5)]
    for point in staff.grid:
        x = int(point.x)
        if not 1 <= x < width - 1:
            continue
        gap = max(3, point.average_unit_size)
        for k, y in enumerate(point.y[:5]):
            near, half = int(max(2, gap * 0.2)), int(gap * 0.5)
            if y - half < 0 or y + half >= height:
                continue
            strip = image[int(y) - half:int(y) + half + 1, x - 1:x + 2].mean(axis=1)
            found[k].append(strip[half - near:half + near + 1].min() < np.median(strip) - 25)
    return [float(np.mean(f)) if f else 1.0 for f in found]


def bar_lines(grid, image):
    """Bar lines inside one line of music, seen straight in the picture: columns where ink runs from the top
    line of the top staff to the bottom line of the bottom staff. The ends of the line are left out."""
    if len(grid) < 3:
        return []
    height, width = image.shape
    xs, top, bottom = (np.array(v) for v in ([p.x for p in grid], [p.y[0] for p in grid], [p.y[-1] for p in grid]))
    unit = float(np.median([p.average_unit_size for p in grid]))
    slope = np.polyfit(xs, (top + bottom) / 2, 1)[0]
    columns = np.arange(int(xs[0]), int(xs[-1]))
    down = np.linspace(0.02, 0.98, 160)[:, None]
    above, below = np.interp(columns, xs, top)[None], np.interp(columns, xs, bottom)[None]
    y = above + (below - above) * down
    wide = np.pad(image, 1, constant_values=255)
    near = np.minimum(np.minimum(wide[1:-1, :-2], wide[1:-1, 2:]), image)  # a line may wander one pixel
    best = np.zeros(len(columns))
    for lean in np.linspace(-0.06, 0.06, 7):
        x = columns[None] - (slope + lean) * (y - (above + below) / 2)
        seen = near[np.clip(np.round(y).astype(int), 0, height - 1), np.clip(np.round(x).astype(int), 0, width - 1)].astype(np.int16)
        ink = (np.percentile(seen, 75) + np.percentile(seen, 2)) / 2 + 10
        best = np.maximum(best, (seen < ink).mean(axis=0))
    found = []
    for column in columns[best >= 0.93]:
        if found and column - found[-1][1] < unit * 1.6:  # a double line is one bar line
            found[-1][1] = column
        else:
            found.append([column, column])
    return [(a + b) / 2 for a, b in found if a - xs[0] > unit * 2 and xs[-1] - b > unit * 2]


def read_page(path):
    from homr import main, music_xml_generator
    watch_decoder()
    extra = {'staves': [], 'symbols': [], 'bars': {}}
    plain = main.parse_staffs

    def parse(debug, staffs, image, *args, **kwargs):
        back = kwargs.get('page_to_input_image') or (lambda p: p)
        gray = image if image.ndim == 2 else image.mean(axis=2).astype(np.uint8)
        for system, row in enumerate(staffs):
            # Stems can be as long as one staff, so only two staves joined by their bar lines can be counted.
            if len(row.staffs) == 1 and row.staffs[0].is_grandstaff:
                grid = row.staffs[0].grid
                xs, middle = [p.x for p in grid], [(p.y[0] + p.y[-1]) / 2 for p in grid]
                extra['bars'][system] = [float(back((x, np.interp(x, xs, middle)))[0]) for x in bar_lines(grid, gray)]
            for staff in row.staffs:
                for half in (staff.split() or (staff,)) if staff.is_grandstaff else (staff,):
                    corners = [back((p.x, y)) for p in (half.grid[0], half.grid[-1]) for y in (p.y[0], p.y[-1])]
                    xs, ys = zip(*corners)
                    extra['staves'].append({'system': system, 'x0': float(min(xs)), 'x1': float(max(xs)), 'top': float(min(ys)), 'bottom': float(max(ys)), 'gap': float(back((half.grid[0].x, half.grid[0].y[1]))[1] - back((half.grid[0].x, half.grid[0].y[0]))[1]), 'seen': seen_lines(half, image)})
        weak = [min(s['seen'][1:4]) for s in extra['staves']]
        extra['weak'] = float(np.median(weak))
        if check and extra['weak'] < 0.35:
            raise FaintLines('lines')
        tell(sum(len(row.staffs) for row in staffs))
        result = plain(debug, staffs, image, *args, **kwargs)
        for voice in result:
            for symbol in voice:
                if symbol.image_coordinates is not None:
                    x, y = symbol.image_coordinates
                    extra['symbols'].append([round(x), round(y), round(getattr(symbol, 'sure', 1.0), 4), symbol.rhythm.split('_')[0]])
        return result

    config = main.ProcessingConfig(enable_debug=False, enable_cache=False, write_staff_positions=False, read_staff_positions=False, selected_staff=-1,
                                   transformer_use_gpu=False, segnet_use_gpu=False, coreml_encoder=False, title_detection=False)
    main.parse_staffs = parse
    try:
        with open(main.process_image(path, config, music_xml_generator.XmlGeneratorArguments(False, None, None))) as file:
            extra['xml'] = file.read()
    except FaintLines:
        return {'problem': 'lines', **extra}
    except main.NoStaffDetectedError:
        return {'problem': 'none'}
    finally:
        main.parse_staffs = plain
    return extra


check = True
