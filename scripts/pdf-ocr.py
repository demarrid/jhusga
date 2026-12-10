"""Read a PDF that has no text layer, for the Drive sync (lib/pdf-ocr.ts).

    python3 scripts/pdf-ocr.py FILE.pdf [--max-pages N]

Prints JSON: each page's size and its OCR lines, boxed in PDF points from the
page's top-left corner. lib/pdf-ocr.ts lays the lines out with the same code
that reads a text layer.

Windows' "Microsoft: Print To PDF" draws every letter as a filled outline, so
a browser print of a Doc or an email arrives with no text at all. Local OCR
(the rapidocr and pymupdf in .archive-local/python, as scripts/source-redact.py
uses) reads it back. The recogniser drops the space between tightly set words
("MadeRDofficesawareofthelackofTP"); on a clean render the space is still
there as blank columns between the letters, so a gap as wide as the page's
real word spaces puts it back.
"""
import json, re, statistics, sys
from pathlib import Path

BASE = Path(__file__).resolve().parents[1] / '.archive-local'
sys.path.insert(0, str(BASE / 'python'))
import numpy as np  # noqa: E402
import pymupdf  # noqa: E402
from rapidocr_onnxruntime import RapidOCR  # noqa: E402

SCALE = 2.5
MIN_SCORE = 0.5
INK = 170


def blank_runs(ink, x0, x1):
    """Runs of columns with no ink between x0 and x1, as (start, end)."""
    runs, start = [], None
    for x in range(max(x0, 0), min(x1, len(ink))):
        if not ink[x]:
            start = x if start is None else start
        elif start is not None:
            runs.append((start, x))
            start = None
    return runs


def line_gaps(gray, boxes):
    """Every blank run inside the line, with the character boundary it falls at."""
    xs0 = [min(p[0] for p in box) for box in boxes]
    xs1 = [max(p[0] for p in box) for box in boxes]
    y0 = max(min(min(p[1] for p in box) for box in boxes), 0)
    y1 = max(max(p[1] for p in box) for box in boxes)
    ink = (gray[y0:y1, :] < INK).any(axis=0)
    gaps = []
    for start, end in blank_runs(ink, min(xs0), max(xs1)):
        centre = (start + end) / 2
        # The boundary between character i and i + 1 nearest the gap.
        bounds = [((xs1[i] + xs0[i + 1]) / 2, i) for i in range(len(boxes) - 1)]
        if not bounds:
            continue
        _, at = min(bounds, key=lambda b: abs(b[0] - centre))
        gaps.append({'width': end - start, 'after': at})
    return gaps, y1 - y0


CLOSING = ',.;:!?)]'
OPENING = '(<[“"'


def needed_gap(left, right, space):
    """How wide a gap between two characters must be to be a word space, or
    None where no space belongs whatever the gap.

    A narrow "1" or a hyphen leaves a gap of its own, so "ddosunm1 @jh.edu" and
    "AM- 10" are never made; two digits need a full space ("2026 7:40", never
    "1 2 PM"); punctuation takes one after it, and a bracket one before it.
    """
    if left.isdigit() and right.isdigit():
        return space * 0.9
    if left.isalnum() and right.isalnum():
        return space * 0.65
    if left in CLOSING and (right.isalnum() or right in OPENING):
        return space * 0.65
    if left.isalnum() and right in OPENING:
        return space * 0.65
    return None


def respace(text, gaps, space):
    """Add a space wherever a word-wide gap separates two characters."""
    chars = list(text)
    widths = {}
    for gap in gaps:
        widths[gap['after']] = max(widths.get(gap['after'], 0), gap['width'])
    # Addresses are set tight and read wrong with a space in them.
    protected = set()
    for match in re.finditer(r'(?:https?://|www\.)\S+|[\w.+-]+@[\w.-]+', text):
        protected.update(range(match.start(), match.end()))
    out = []
    for i, ch in enumerate(chars):
        out.append(ch)
        if i + 1 >= len(chars) or i not in widths or i in protected or ' ' in (ch, chars[i + 1]):
            continue
        need = needed_gap(ch, chars[i + 1], space)
        if need is not None and widths[i] >= need:
            out.append(' ')
    return ''.join(out)


def overlaps(a, b):
    """Whether two line boxes are the same line: most of their height shared."""
    top, bottom = max(a[1], b[1]), min(a[3], b[3])
    shared = bottom - top
    if shared <= 0 or min(a[2], b[2]) <= max(a[0], b[0]):
        return False
    return shared / max(min(a[3] - a[1], b[3] - b[1]), 1) > 0.5


def read_page(engine, page):
    pix = page.get_pixmap(matrix=pymupdf.Matrix(SCALE, SCALE), alpha=False)
    image = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
    gray = image.mean(axis=2)
    # The detector drops a different long, tightly set line at each setting:
    # on the test pages neither the defaults nor a looser box found every
    # line, but together they did. The second pass only adds lines the first
    # did not find.
    rows = detect(engine, image, gray, {})
    for row in detect(engine, image, gray, {'box_thresh': 0.3, 'unclip_ratio': 2.0}):
        if not any(overlaps(row['box'], kept['box']) for kept in rows):
            rows.append(row)
    rows.sort(key=lambda row: (row['box'][1], row['box'][0]))
    return rows


def detect(engine, image, gray, settings):
    result, _ = engine(image, return_word_box=True, **settings)
    rows = []
    for row in result or []:
        quad, text, score = row[0], row[1], float(row[2])
        boxes = row[3] if len(row) > 3 else None
        if score < MIN_SCORE or not text.strip():
            continue
        xs = [p[0] for p in quad]
        ys = [p[1] for p in quad]
        # Sideways text in a margin is noise for a reading copy.
        if max(ys) - min(ys) > max(xs) - min(xs):
            continue
        gaps, height = line_gaps(gray, boxes) if boxes and len(boxes) == len(text) else ([], 0)
        rows.append({'text': text, 'score': score, 'gaps': gaps, 'height': height,
                     'box': [min(xs) / SCALE, min(ys) / SCALE, max(xs) / SCALE, max(ys) / SCALE]})
    return rows


def word_gap(pages):
    """How wide a real word space is in this document, from the spaces OCR kept."""
    widths = []
    for rows in pages:
        for row in rows:
            for gap in row['gaps']:
                if row['text'][gap['after'] + 1:gap['after'] + 2] == ' ':
                    widths.append(gap['width'])
    if len(widths) < 5:
        return None
    return statistics.median(widths)


def main():
    doc = pymupdf.open(sys.argv[1])
    # Past the page limit the sync stores the PDF empty, as it did before OCR.
    limit = int(sys.argv[sys.argv.index('--max-pages') + 1]) if '--max-pages' in sys.argv else None
    if limit is not None and doc.page_count > limit:
        json.dump({'pages': [], 'skipped': f'{doc.page_count} pages'}, sys.stdout)
        return
    side = max(max(p.rect.width, p.rect.height) for p in doc) if doc.page_count else 792
    engine = RapidOCR(det_limit_side_len=max(2400, int(side * SCALE * 1.2)),
                      intra_op_num_threads=4, inter_op_num_threads=1)
    pages = [read_page(engine, page) for page in doc]
    space = word_gap(pages)
    out = []
    for page, rows in zip(doc, pages):
        lines = []
        for row in rows:
            text = respace(row['text'], row['gaps'], space) if space else row['text']
            lines.append({'text': ' '.join(text.split()), 'confidence': row['score'], 'box': row['box']})
        out.append({'width': page.rect.width, 'height': page.rect.height, 'lines': lines})
    json.dump({'pages': out, 'wordGap': space}, sys.stdout, ensure_ascii=False)


if __name__ == '__main__':
    main()
