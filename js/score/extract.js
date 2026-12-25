// Pulls the drawing out of a PDF page made by a notation program: every symbol,
// line and filled shape with its exact position. Scanned pages have none of these.
// Coordinates come out in points, y growing downwards.

import { flatten, bounds } from './shapes.js';

const mul = (a, b) => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
];

export async function extractPage(page, OPS) {
  const list = await page.getOperatorList();
  const view = page.getViewport({ scale: 1 });
  const out = { width: view.width, height: view.height, glyphs: [], strokes: [], fills: [], images: 0 };
  let ctm = view.transform, line = [1, 0, 0, 1, 0, 0], text = line, font = null, size = 1, dir = 1;
  let lineWidth = 1, charGap = 0, wordGap = 0, stretch = 1, rise = 0, leading = 0;
  const stack = [];
  const save = () => stack.push({ ctm, lineWidth, font, size, dir, charGap, wordGap, stretch, rise, leading });
  const restore = () => { const s = stack.pop(); if (s) ({ ctm, lineWidth, font, size, dir, charGap, wordGap, stretch, rise, leading } = s); };
  const move = (x, y) => { line = mul(line, [1, 0, 0, 1, x, y]); text = line; };

  for (let i = 0; i < list.fnArray.length; i++) {
    const args = list.argsArray[i];
    switch (list.fnArray[i]) {
      case OPS.save: save(); break;
      case OPS.restore: restore(); break;
      case OPS.transform: ctm = mul(ctm, args); break;
      case OPS.paintFormXObjectBegin: save(); if (args[0]) ctm = mul(ctm, args[0]); break;
      case OPS.paintFormXObjectEnd: restore(); break;
      case OPS.setLineWidth: lineWidth = args[0]; break;
      case OPS.beginText: line = text = [1, 0, 0, 1, 0, 0]; break;
      case OPS.setFont: { let s = args[1]; dir = 1; if (s < 0) { s = -s; dir = -1; } size = s; font = page.commonObjs.get(args[0]); break; }
      case OPS.setCharSpacing: charGap = args[0]; break;
      case OPS.setWordSpacing: wordGap = args[0]; break;
      case OPS.setHScale: stretch = args[0] / 100; break;
      case OPS.setTextRise: rise = args[0]; break;
      case OPS.setLeading: leading = args[0]; break;
      case OPS.setLeadingMoveText: leading = -args[1]; move(args[0], args[1]); break;
      case OPS.moveText: move(args[0], args[1]); break;
      case OPS.nextLine: move(0, leading > 0 ? -leading : leading); break;
      case OPS.setTextMatrix: line = text = [...(args.length === 1 ? args[0] : args)]; break;
      case OPS.showText: {
        if (!font) break;
        let x = 0;
        for (const g of args[0]) {
          if (typeof g === 'number') { x -= (g * size * stretch) / 1000; continue; }
          if (!g) continue;
          const m = mul(ctm, mul(text, [size * stretch * dir, 0, 0, size * dir, x * dir, rise]));
          let path = null;
          try { path = page.commonObjs.get(`${font.loadedName}_path_${g.fontChar}`); } catch { /* blank */ }
          out.glyphs.push({ font: font.name || '', key: `${font.loadedName}|${g.fontChar}`, unicode: g.unicode || '', m, path: path?.path || path || null, x: m[4], y: m[5], size: Math.hypot(m[2], m[3]) });
          x += ((g.width * size) / 1000 + charGap + (g.isSpace ? wordGap : 0)) * stretch;
        }
        text = mul(text, [1, 0, 0, 1, x * dir, 0]);
        break;
      }
      case OPS.constructPath: {
        const op = args[0], raw = args[1]?.[0];
        if (!raw) break;
        const path = Array.from(raw);
        const filled = [OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(op);
        const stroked = [OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(op);
        if (!filled && !stroked) break;
        const loops = flatten(path, ctm);
        // Sharps have no curves in some fonts, but far more corners than a beam.
        const curved = hasCurves(path), whole = curved || loops.some((l) => l.length > 10);
        if (filled) for (const part of whole ? [loops] : loops.map((l) => [l])) out.fills.push({ loops: part, box: bounds(part), curved: whole });
        else {
          const width = lineWidth * Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]));
          if (curved) out.fills.push({ loops, box: bounds(loops), curved, outline: true });
          else for (const l of loops) for (let k = 1; k < l.length; k++) out.strokes.push({ x0: l[k - 1][0], y0: l[k - 1][1], x1: l[k][0], y1: l[k][1], width });
        }
        break;
      }
      case OPS.paintImageXObject: case OPS.paintInlineImageXObject: case OPS.paintImageMaskXObject: out.images++; break;
      default:
    }
  }
  return out;
}

function hasCurves(path) {
  const size = [3, 3, 7, 5, 1];
  for (let i = 0; i < path.length; i += size[path[i]] || 1) if (path[i] === 2 || path[i] === 3) return true;
  return false;
}
