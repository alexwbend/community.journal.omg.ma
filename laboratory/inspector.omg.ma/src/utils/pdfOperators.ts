// Operator metadata and analysis
import type { PDFOperator, OperatorMetadata, Viewport } from '../types/pdf';
import { identityMatrix, multiplyMatrix, transformPoint, pointsToBBox, pdfBBoxToCanvas } from './matrix';

// PDF.js OPS constants will be loaded at runtime
let OPS: Record<string, number> = {};

export function setOPS(ops: Record<string, number>) {
  OPS = ops;
}

// Formatting helpers
export function formatNumber(v: number): string {
  if (typeof v !== 'number') return String(v);
  return parseFloat(v.toFixed(4)).toString();
}

export function decodeBytes(bytes: Uint8Array | number[] | string): string {
  if (!bytes) return '';
  if (typeof bytes === 'string') return bytes;
  const arr = bytes instanceof Uint8Array ? bytes : Array.from(bytes);
  return Array.from(arr)
    .map((b: number) => (b >= 32 && b < 127 ? String.fromCharCode(b) : `\\x${b.toString(16).padStart(2, '0')}`))
    .join('');
}

export function escapeHtml(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function htmlSpan(cls: string, txt: string): string {
  return `<span class="${cls}">${escapeHtml(txt)}</span>`;
}

export function formatArgs(args: any[]): string {
  return args
    .map((v) => {
      if (typeof v === 'number') return htmlSpan('t-num', formatNumber(v));
      if (typeof v === 'string') return htmlSpan('t-name', '/' + v);
      if (v instanceof Uint8Array || Array.isArray(v)) return htmlSpan('t-str', '(' + decodeBytes(v) + ')');
      return htmlSpan('t-comment', String(v));
    })
    .join(' ');
}

function formatConstructPath(args: any[]): string {
  if (!args || !args[0]) return htmlSpan('t-comment', '% path');
  const ops = args[0] as number[];
  const coords = (args[1] || []) as number[];
  const parts: string[] = [];
  let ci = 0;
  for (const op of ops) {
    if (op === OPS.moveTo) {
      parts.push(`${htmlSpan('t-num', formatNumber(coords[ci] ?? 0))} ${htmlSpan('t-num', formatNumber(coords[ci + 1] ?? 0))} ${htmlSpan('t-op', 'm')}`);
      ci += 2;
    } else if (op === OPS.lineTo) {
      parts.push(`${htmlSpan('t-num', formatNumber(coords[ci] ?? 0))} ${htmlSpan('t-num', formatNumber(coords[ci + 1] ?? 0))} ${htmlSpan('t-op', 'l')}`);
      ci += 2;
    } else if (op === OPS.curveTo) {
      parts.push(
        `${[0, 1, 2, 3, 4, 5].map((j) => htmlSpan('t-num', formatNumber(coords[ci + j] ?? 0))).join(' ')} ${htmlSpan('t-op', 'c')}`
      );
      ci += 6;
    } else if (op === OPS.curveTo2) {
      parts.push(
        `${[0, 1, 2, 3].map((j) => htmlSpan('t-num', formatNumber(coords[ci + j] ?? 0))).join(' ')} ${htmlSpan('t-op', 'v')}`
      );
      ci += 4;
    } else if (op === OPS.curveTo3) {
      parts.push(
        `${[0, 1, 2, 3].map((j) => htmlSpan('t-num', formatNumber(coords[ci + j] ?? 0))).join(' ')} ${htmlSpan('t-op', 'y')}`
      );
      ci += 4;
    } else if (op === OPS.closePath) {
      parts.push(htmlSpan('t-op', 'h'));
    } else if (op === OPS.rectangle) {
      parts.push(
        `${[0, 1, 2, 3].map((j) => htmlSpan('t-num', formatNumber(coords[ci + j] ?? 0))).join(' ')} ${htmlSpan('t-op', 're')}`
      );
      ci += 4;
    }
  }
  return parts.join('<br>');
}

export const OPS_META: Record<number, OperatorMetadata> = {
  2: { pdf: 'w', cat: 'gs', desc: 'Set line width', fmt: (a) => `${htmlSpan('t-num', formatNumber(a[0]))} ${htmlSpan('t-op', 'w')}` },
  3: { pdf: 'J', cat: 'gs', desc: 'Set line cap', fmt: (a) => `${htmlSpan('t-num', a[0])} ${htmlSpan('t-op', 'J')}` },
  4: { pdf: 'j', cat: 'gs', desc: 'Set line join', fmt: (a) => `${htmlSpan('t-num', a[0])} ${htmlSpan('t-op', 'j')}` },
  5: { pdf: 'M', cat: 'gs', desc: 'Set miter limit', fmt: (a) => `${htmlSpan('t-num', formatNumber(a[0]))} ${htmlSpan('t-op', 'M')}` },
  6: { pdf: 'd', cat: 'gs', desc: 'Set dash pattern', fmt: (a) => `[${(a[0] || []).map((v: any) => htmlSpan('t-num', formatNumber(v))).join(' ')}] ${htmlSpan('t-num', formatNumber(a[1]))} ${htmlSpan('t-op', 'd')}` },
  7: { pdf: 'ri', cat: 'gs', desc: 'Set rendering intent', fmt: (a) => `${htmlSpan('t-name', '/' + a[0])} ${htmlSpan('t-op', 'ri')}` },
  9: { pdf: 'gs', cat: 'gs', desc: 'Set ext graphics state', fmt: (a) => `${htmlSpan('t-name', '/' + a[0])} ${htmlSpan('t-op', 'gs')}` },
  10: { pdf: 'q', cat: 'gs', desc: 'Save graphics state', fmt: () => htmlSpan('t-kw', 'q') },
  11: { pdf: 'Q', cat: 'gs', desc: 'Restore graphics state', fmt: () => htmlSpan('t-kw', 'Q') },
  12: { pdf: 'cm', cat: 'gs', desc: 'Concat matrix', fmt: (a) => `${a.slice(0, 6).map((v: any) => htmlSpan('t-num', formatNumber(v))).join(' ')} ${htmlSpan('t-op', 'cm')}` },
  13: { pdf: 'm', cat: 'path', desc: 'Move to', fmt: (a) => `${htmlSpan('t-num', formatNumber(a[0]))} ${htmlSpan('t-num', formatNumber(a[1]))} ${htmlSpan('t-op', 'm')}` },
  14: { pdf: 'l', cat: 'path', desc: 'Line to', fmt: (a) => `${htmlSpan('t-num', formatNumber(a[0]))} ${htmlSpan('t-num', formatNumber(a[1]))} ${htmlSpan('t-op', 'l')}` },
  15: { pdf: 'c', cat: 'path', desc: 'Bézier curve to', fmt: (a) => `${a.map((v: any) => htmlSpan('t-num', formatNumber(v))).join(' ')} ${htmlSpan('t-op', 'c')}` },
  16: { pdf: 'v', cat: 'path', desc: 'Bézier curve (v)', fmt: (a) => `${a.map((v: any) => htmlSpan('t-num', formatNumber(v))).join(' ')} ${htmlSpan('t-op', 'v')}` },
  17: { pdf: 'y', cat: 'path', desc: 'Bézier curve (y)', fmt: (a) => `${a.map((v: any) => htmlSpan('t-num', formatNumber(v))).join(' ')} ${htmlSpan('t-op', 'y')}` },
  18: { pdf: 'h', cat: 'path', desc: 'Close path', fmt: () => htmlSpan('t-op', 'h') },
  19: { pdf: 're', cat: 'path', desc: 'Rectangle', fmt: (a) => `${a.map((v: any) => htmlSpan('t-num', formatNumber(v))).join(' ')} ${htmlSpan('t-op', 're')}` },
  20: { pdf: 'S', cat: 'paint', desc: 'Stroke path', fmt: () => htmlSpan('t-op', 'S') },
  21: { pdf: 's', cat: 'paint', desc: 'Close & stroke', fmt: () => htmlSpan('t-op', 's') },
  22: { pdf: 'f', cat: 'paint', desc: 'Fill (nonzero)', fmt: () => htmlSpan('t-op', 'f') },
  23: { pdf: 'f*', cat: 'paint', desc: 'Fill (even-odd)', fmt: () => htmlSpan('t-op', 'f*') },
  24: { pdf: 'B', cat: 'paint', desc: 'Fill & stroke', fmt: () => htmlSpan('t-op', 'B') },
  25: { pdf: 'B*', cat: 'paint', desc: 'Fill & stroke (EO)', fmt: () => htmlSpan('t-op', 'B*') },
  26: { pdf: 'b', cat: 'paint', desc: 'Close, fill & stroke', fmt: () => htmlSpan('t-op', 'b') },
  27: { pdf: 'b*', cat: 'paint', desc: 'Close, fill, stroke (EO)', fmt: () => htmlSpan('t-op', 'b*') },
  28: { pdf: 'n', cat: 'paint', desc: 'End path (no paint)', fmt: () => htmlSpan('t-op', 'n') },
  29: { pdf: 'W', cat: 'clip', desc: 'Clip (nonzero)', fmt: () => htmlSpan('t-kw', 'W') },
  30: { pdf: 'W*', cat: 'clip', desc: 'Clip (even-odd)', fmt: () => htmlSpan('t-kw', 'W*') },
  31: { pdf: 'BT', cat: 'text', desc: 'Begin text', fmt: () => htmlSpan('t-grp', 'BT') },
  32: { pdf: 'ET', cat: 'text', desc: 'End text', fmt: () => htmlSpan('t-grp', 'ET') },
  33: { pdf: 'Tc', cat: 'text', desc: 'Char spacing', fmt: (a) => `${htmlSpan('t-num', formatNumber(a[0]))} ${htmlSpan('t-op', 'Tc')}` },
  34: { pdf: 'Tw', cat: 'text', desc: 'Word spacing', fmt: (a) => `${htmlSpan('t-num', formatNumber(a[0]))} ${htmlSpan('t-op', 'Tw')}` },
  35: { pdf: 'Tz', cat: 'text', desc: 'Horizontal scaling', fmt: (a) => `${htmlSpan('t-num', formatNumber(a[0]))} ${htmlSpan('t-op', 'Tz')}` },
  36: { pdf: 'TL', cat: 'text', desc: 'Text leading', fmt: (a) => `${htmlSpan('t-num', formatNumber(a[0]))} ${htmlSpan('t-op', 'TL')}` },
  37: { pdf: 'Tf', cat: 'text', desc: 'Set font', fmt: (a) => `${htmlSpan('t-name', '/' + a[0])} ${htmlSpan('t-num', formatNumber(a[1]))} ${htmlSpan('t-op', 'Tf')}` },
  38: { pdf: 'Tr', cat: 'text', desc: 'Text render mode', fmt: (a) => `${htmlSpan('t-num', a[0])} ${htmlSpan('t-op', 'Tr')}` },
  39: { pdf: 'Ts', cat: 'text', desc: 'Text rise', fmt: (a) => `${htmlSpan('t-num', formatNumber(a[0]))} ${htmlSpan('t-op', 'Ts')}` },
  40: { pdf: 'Td', cat: 'text', desc: 'Move text pos', fmt: (a) => `${htmlSpan('t-num', formatNumber(a[0]))} ${htmlSpan('t-num', formatNumber(a[1]))} ${htmlSpan('t-op', 'Td')}` },
  41: { pdf: 'TD', cat: 'text', desc: 'Move text + set leading', fmt: (a) => `${htmlSpan('t-num', formatNumber(a[0]))} ${htmlSpan('t-num', formatNumber(a[1]))} ${htmlSpan('t-op', 'TD')}` },
  42: { pdf: 'Tm', cat: 'text', desc: 'Set text matrix', fmt: (a) => `${a.slice(0, 6).map((v: any) => htmlSpan('t-num', formatNumber(v))).join(' ')} ${htmlSpan('t-op', 'Tm')}` },
  43: { pdf: 'T*', cat: 'text', desc: 'Next text line', fmt: () => htmlSpan('t-op', 'T*') },
  44: { pdf: 'Tj', cat: 'text', desc: 'Show text', fmt: (a) => `${htmlSpan('t-str', '(' + decodeBytes(a[0]) + ')')} ${htmlSpan('t-op', 'Tj')}` },
  45: { pdf: 'TJ', cat: 'text', desc: 'Show text (kerned)', fmt: (a) => `<span class="t-str">[${(a[0] || []).map((v: any) => (typeof v === 'number' ? htmlSpan('t-num', formatNumber(v)) : htmlSpan('t-str', '(' + decodeBytes(v) + ')'))).join(' ')}]</span> ${htmlSpan('t-op', 'TJ')}` },
  46: { pdf: "'", cat: 'text', desc: "Next line show text", fmt: (a) => `${htmlSpan('t-str', '(' + decodeBytes(a[0]) + ')')} ${htmlSpan('t-op', "'")}` },
  47: { pdf: '"', cat: 'text', desc: 'Set spacing & show text', fmt: (a) => `${htmlSpan('t-num', formatNumber(a[0]))} ${htmlSpan('t-num', formatNumber(a[1]))} ${htmlSpan('t-str', '(' + decodeBytes(a[2]) + ')')} ${htmlSpan('t-op', '"')}` },
  50: { pdf: 'CS', cat: 'color', desc: 'Stroke color space', fmt: (a) => `${htmlSpan('t-name', '/' + a[0])} ${htmlSpan('t-op', 'CS')}` },
  51: { pdf: 'cs', cat: 'color', desc: 'Fill color space', fmt: (a) => `${htmlSpan('t-name', '/' + a[0])} ${htmlSpan('t-op', 'cs')}` },
  52: { pdf: 'SC', cat: 'color', desc: 'Set stroke color', fmt: (a) => `${a.map((v: any) => htmlSpan('t-num', formatNumber(v))).join(' ')} ${htmlSpan('t-op', 'SC')}` },
  53: { pdf: 'SCN', cat: 'color', desc: 'Set stroke color (N)', fmt: (a) => `${a.map((v: any) => (typeof v === 'string' ? htmlSpan('t-name', '/' + v) : htmlSpan('t-num', formatNumber(v)))).join(' ')} ${htmlSpan('t-op', 'SCN')}` },
  54: { pdf: 'sc', cat: 'color', desc: 'Set fill color', fmt: (a) => `${a.map((v: any) => htmlSpan('t-num', formatNumber(v))).join(' ')} ${htmlSpan('t-op', 'sc')}` },
  55: { pdf: 'scn', cat: 'color', desc: 'Set fill color (N)', fmt: (a) => `${a.map((v: any) => (typeof v === 'string' ? htmlSpan('t-name', '/' + v) : htmlSpan('t-num', formatNumber(v)))).join(' ')} ${htmlSpan('t-op', 'scn')}` },
  56: { pdf: 'G', cat: 'color', desc: 'Stroke gray', fmt: (a) => `${htmlSpan('t-num', formatNumber(a[0]))} ${htmlSpan('t-op', 'G')}` },
  57: { pdf: 'g', cat: 'color', desc: 'Fill gray', fmt: (a) => `${htmlSpan('t-num', formatNumber(a[0]))} ${htmlSpan('t-op', 'g')}` },
  58: { pdf: 'RG', cat: 'color', desc: 'Stroke RGB', fmt: (a) => `${a.map((v: any) => htmlSpan('t-num', formatNumber(v))).join(' ')} ${htmlSpan('t-op', 'RG')}` },
  59: { pdf: 'rg', cat: 'color', desc: 'Fill RGB', fmt: (a) => `${a.map((v: any) => htmlSpan('t-num', formatNumber(v))).join(' ')} ${htmlSpan('t-op', 'rg')}` },
  60: { pdf: 'K', cat: 'color', desc: 'Stroke CMYK', fmt: (a) => `${a.map((v: any) => htmlSpan('t-num', formatNumber(v))).join(' ')} ${htmlSpan('t-op', 'K')}` },
  61: { pdf: 'k', cat: 'color', desc: 'Fill CMYK', fmt: (a) => `${a.map((v: any) => htmlSpan('t-num', formatNumber(v))).join(' ')} ${htmlSpan('t-op', 'k')}` },
  62: { pdf: 'sh', cat: 'color', desc: 'Shading fill', fmt: (a) => `${htmlSpan('t-name', '/' + a[0])} ${htmlSpan('t-op', 'sh')}` },
  66: { pdf: 'Do', cat: 'xobj', desc: 'Invoke XObject', fmt: (a) => `${htmlSpan('t-name', '/' + (a[0] || '?'))} ${htmlSpan('t-op', 'Do')}` },
  69: { pdf: 'BMC', cat: 'mc', desc: 'Begin marked content', fmt: (a) => `${htmlSpan('t-name', '/' + a[0])} ${htmlSpan('t-kw', 'BMC')}` },
  70: { pdf: 'BDC', cat: 'mc', desc: 'Begin marked content', fmt: (a) => `${htmlSpan('t-name', '/' + a[0])} ${htmlSpan('t-kw', 'BDC')}` },
  71: { pdf: 'EMC', cat: 'mc', desc: 'End marked content', fmt: () => htmlSpan('t-kw', 'EMC') },
  72: { pdf: 'BX', cat: 'mc', desc: 'Begin compatibility', fmt: () => htmlSpan('t-kw', 'BX') },
  73: { pdf: 'EX', cat: 'mc', desc: 'End compatibility', fmt: () => htmlSpan('t-kw', 'EX') },
  74: { pdf: 'Do', cat: 'xobj', desc: 'Begin form XObject', fmt: (a) => `${htmlSpan('t-grp', '% begin XObject')} ${a[0] ? htmlSpan('t-name', '/' + a[0]) : ''}` },
  75: { pdf: '', cat: 'xobj', desc: 'End form XObject', fmt: () => htmlSpan('t-grp', '% end XObject') },
  82: { pdf: 'Do', cat: 'xobj', desc: 'Paint JPEG image', fmt: (a) => `${htmlSpan('t-name', '/' + (a[0] || '?'))} ${htmlSpan('t-op', 'Do')} ${htmlSpan('t-comment', '% JPEG')}` },
  83: { pdf: 'Do', cat: 'xobj', desc: 'Paint image mask', fmt: (a) => `${htmlSpan('t-name', '/' + (a[0] || '?'))} ${htmlSpan('t-op', 'Do')} ${htmlSpan('t-comment', '% mask')}` },
  85: { pdf: 'Do', cat: 'xobj', desc: 'Paint image', fmt: (a) => `${htmlSpan('t-name', '/' + (a[0] || '?'))} ${htmlSpan('t-op', 'Do')} ${htmlSpan('t-comment', '% image')}` },
  86: { pdf: '', cat: 'xobj', desc: 'Inline image', fmt: () => htmlSpan('t-comment', '% inline image') },
  91: { pdf: '', cat: 'path', desc: 'Path operations', fmt: (a) => formatConstructPath(a) },
};

// Graphics state simulator to analyze PDF operators and compute bounding boxes
export function analyzeOperators(
  pageNum: number,
  fnArray: number[],
  argsArray: any[],
  viewport: Viewport,
  ops: Record<string, number>
): PDFOperator[] {
  const results: PDFOperator[] = [];
  const gstack: Array<{
    ctm: [number, number, number, number, number, number];
    textMat: [number, number, number, number, number, number];
    textLineMat: [number, number, number, number, number, number];
    fontSize: number;
    fontName: string | null;
  }> = [];
  let ctm = identityMatrix();
  let textMat = identityMatrix();
  let textLineMat = identityMatrix();
  let fontSize = 12;
  let fontName: string | null = null;
  let pathPts: [number, number][] = [];
  let pathStart: [number, number] | null = null;
  let inText = false;

  function pdfPtsBBox(pts: [number, number][]): [number, number, number, number] | null {
    const bb = pointsToBBox(pts);
    if (!bb) return null;
    return pdfBBoxToCanvas(bb[0], bb[1], bb[2], bb[3], viewport);
  }

  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const args = argsArray[i];
    let bbox: [number, number, number, number] | null = null;

    switch (fn) {
      case ops.save:
        gstack.push({
          ctm: [...ctm] as [number, number, number, number, number, number],
          textMat: [...textMat] as [number, number, number, number, number, number],
          textLineMat: [...textLineMat] as [number, number, number, number, number, number],
          fontSize,
          fontName,
        });
        break;
      case ops.restore:
        if (gstack.length) {
          const s = gstack.pop()!;
          ctm = s.ctm;
          textMat = s.textMat;
          textLineMat = s.textLineMat;
          fontSize = s.fontSize;
          fontName = s.fontName;
        }
        break;
      case ops.transform:
        ctm = multiplyMatrix(ctm, args);
        break;

      case ops.moveTo: {
        const pt = transformPoint(ctm, args[0], args[1]);
        pathStart = pt;
        pathPts = [pt];
        break;
      }
      case ops.lineTo: {
        pathPts.push(transformPoint(ctm, args[0], args[1]));
        break;
      }
      case ops.curveTo: {
        pathPts.push(
          transformPoint(ctm, args[0], args[1]),
          transformPoint(ctm, args[2], args[3]),
          transformPoint(ctm, args[4], args[5])
        );
        break;
      }
      case ops.curveTo2: {
        pathPts.push(transformPoint(ctm, args[0], args[1]), transformPoint(ctm, args[2], args[3]));
        break;
      }
      case ops.curveTo3: {
        pathPts.push(transformPoint(ctm, args[0], args[1]), transformPoint(ctm, args[2], args[3]));
        break;
      }
      case ops.rectangle: {
        const [rx, ry, rw, rh] = args;
        const corners: [number, number][] = [
          transformPoint(ctm, rx, ry),
          transformPoint(ctm, rx + rw, ry),
          transformPoint(ctm, rx + rw, ry + rh),
          transformPoint(ctm, rx, ry + rh),
        ];
        pathPts = corners;
        pathStart = corners[0] ?? null;
        bbox = pdfPtsBBox(corners);
        break;
      }
      case ops.closePath:
        if (pathStart) pathPts.push(pathStart);
        break;
      case ops.stroke:
      case ops.closeStroke:
      case ops.fill:
      case ops.eoFill:
      case ops.fillStroke:
      case ops.eoFillStroke:
      case ops.closeFillStroke:
      case ops.closeEoFillStroke:
        if (pathPts.length) bbox = pdfPtsBBox(pathPts);
        pathPts = [];
        pathStart = null;
        break;
      case ops.endPath:
        pathPts = [];
        pathStart = null;
        break;

      case ops.constructPath: {
        const [pops, coords] = args as [number[], number[]];
        let ci = 0;
        pathPts = [];
        pathStart = null;
        if (pops)
          for (const pop of pops) {
            if (pop === ops.moveTo) {
              const pt = transformPoint(ctm, coords[ci]!, coords[ci + 1]!);
              pathStart = pt;
              pathPts.push(pt);
              ci += 2;
            } else if (pop === ops.lineTo) {
              pathPts.push(transformPoint(ctm, coords[ci]!, coords[ci + 1]!));
              ci += 2;
            } else if (pop === ops.curveTo) {
              pathPts.push(
                transformPoint(ctm, coords[ci]!, coords[ci + 1]!),
                transformPoint(ctm, coords[ci + 2]!, coords[ci + 3]!),
                transformPoint(ctm, coords[ci + 4]!, coords[ci + 5]!)
              );
              ci += 6;
            } else if (pop === ops.curveTo2) {
              pathPts.push(transformPoint(ctm, coords[ci]!, coords[ci + 1]!), transformPoint(ctm, coords[ci + 2]!, coords[ci + 3]!));
              ci += 4;
            } else if (pop === ops.curveTo3) {
              pathPts.push(transformPoint(ctm, coords[ci]!, coords[ci + 1]!), transformPoint(ctm, coords[ci + 2]!, coords[ci + 3]!));
              ci += 4;
            } else if (pop === ops.rectangle) {
              const rx = coords[ci]!;
              const ry = coords[ci + 1]!;
              const rw = coords[ci + 2]!;
              const rh = coords[ci + 3]!;
              pathPts.push(
                transformPoint(ctm, rx, ry),
                transformPoint(ctm, rx + rw, ry),
                transformPoint(ctm, rx + rw, ry + rh),
                transformPoint(ctm, rx, ry + rh)
              );
              ci += 4;
            } else if (pop === ops.closePath) {
              if (pathStart) pathPts.push(pathStart);
            }
          }
        if (pathPts.length) bbox = pdfPtsBBox(pathPts);
        break;
      }

      case ops.beginText:
        inText = true;
        textMat = identityMatrix();
        textLineMat = identityMatrix();
        break;
      case ops.endText:
        inText = false;
        break;
      case ops.setFont:
        fontName = args[0];
        fontSize = args[1] ?? 12;
        break;
      case ops.setTextMatrix:
        textMat = [...args] as [number, number, number, number, number, number];
        textLineMat = [...args] as [number, number, number, number, number, number];
        break;
      case ops.moveText: {
        const [tx, ty] = args;
        textLineMat = multiplyMatrix([1, 0, 0, 1, tx, ty], textLineMat);
        textMat = [...textLineMat];
        break;
      }
      case ops.setLeadingMoveText: {
        const [tx, ty] = args;
        textLineMat = multiplyMatrix([1, 0, 0, 1, tx, ty], textLineMat);
        textMat = [...textLineMat];
        break;
      }
      case ops.nextLine:
        textMat = [...textLineMat];
        break;

      case ops.showText:
      case ops.showSpacedText:
      case ops.nextLineShowText:
      case ops.nextLineSetSpacingShowText: {
        // Text origin in page space
        const [ox, oy] = transformPoint(ctm, textMat[4], textMat[5]);
        // Approximate font height in page space
        const fh = Math.abs(fontSize * textMat[3]) * Math.sqrt(ctm[0] * ctm[0] + ctm[1] * ctm[1]);
        // Rough width
        let chars = 8;
        if (fn === ops.showText && args[0])
          chars =
            (args[0] instanceof Uint8Array ? args[0].length : String(args[0]).length) || 8;
        if (fn === ops.showSpacedText && args[0])
          chars =
            args[0].reduce(
              (s: number, v: any) =>
                s + (typeof v !== 'number' ? (v instanceof Uint8Array ? v.length : String(v).length) : 0),
              0
            ) || 8;
        const fw = fh * 0.55 * chars;
        // canvas bbox: note y flips in PDF→canvas
        const pts = [transformPoint(ctm, textMat[4], textMat[5])];
        const canvasPt = viewport.convertToViewportPoint(pts[0]![0], pts[0]![1]);
        bbox = [canvasPt[0] - 1, canvasPt[1] - fh, canvasPt[0] + fw, canvasPt[1] + 4];
        break;
      }

      // Images: placed in a 1x1 user-space unit box scaled by CTM
      case ops.paintImageXObject:
      case ops.paintJpegXObject:
      case ops.paintImageXObjectRepeat:
      case ops.paintImageMaskXObject:
      case ops.paintSolidColorImageMask:
      case 86: {
        // paintInlineImageXObject
        const corners: [number, number][] = [transformPoint(ctm, 0, 0), transformPoint(ctm, 1, 0), transformPoint(ctm, 1, 1), transformPoint(ctm, 0, 1)];
        bbox = pdfPtsBBox(corners);
        break;
      }
    }

    results.push({ fn: fn ?? 0, args: args ?? [], bbox, index: i, pageNum });
  }
  return results;
}
