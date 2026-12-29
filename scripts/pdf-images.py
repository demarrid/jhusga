"""List where a PDF's embedded images sit, for scripts/pdf-image-markers.ts.

    python3 scripts/pdf-images.py FILE.pdf

Prints JSON, in reading order: each image's page and that page's lines of text,
the lines above, below and to the left of it (nearest first, above and below in
its own column, or the next page's first line when nothing is below), and why it needs no marker, when it is not a picture a reader would miss: a
scan of the page, a letterhead, a repeated logo, or a plain block of colour.
"""
import json, sys
from pathlib import Path

BASE = Path(__file__).resolve().parents[1] / '.archive-local'
sys.path.insert(0, str(BASE / 'python'))
import pymupdf  # noqa: E402

MIN_POINTS = 36  # Smaller than half an inch is a bullet or a rule, not a figure.
OVERLAP = 0.15
FULL_PAGE = 0.8  # Share of the page an image covers when it is the page.
LETTERHEAD_LINES = 2  # A running header, at most, is printed above a letterhead.


def text_lines(page):
    """Non-blank lines as (middle y, text, left, right), top to bottom."""
    found = []
    for block in page.get_text('dict')['blocks']:
        for line in block.get('lines', []):
            text = ''.join(span['text'] for span in line['spans']).strip()
            if text:
                found.append(((line['bbox'][1] + line['bbox'][3]) / 2, text, line['bbox'][0], line['bbox'][2]))
    return sorted(found)


def split_at_break(document, number, info, placed):
    """Whether the image runs off the foot of this page and is drawn again at the head of the next."""
    if number + 1 >= len(document) or info['bbox'][3] <= document[number].rect.y1:
        return False
    return any(other['digest'] == info['digest'] and other['bbox'][1] < document[number + 1].rect.y0
               for other in placed[number + 1])


def left_out(document, number, info, pages, column, page_lines):
    """Why the image needs no marker, or None. `pages` holds the pages it is on."""
    page = document[number]
    box = pymupdf.Rect(info['bbox']) & page.rect
    if box.is_empty:
        return 'off the page'
    if box.get_area() >= FULL_PAGE * page.rect.get_area() or not page_lines:
        return 'full page'
    if len(pages) > 1:
        return 'repeated on several pages'
    top = info['bbox'][1]
    if number == 0 and top < page.rect.height / 3 and sum(line[0] < top for line in column) <= LETTERHEAD_LINES:
        return 'letterhead'
    try:
        if pymupdf.Pixmap(document, info['xref']).is_unicolor:
            return 'plain colour'
    except Exception:  # Bytes that cannot be decoded still mark a picture on the page.
        pass
    return None


def main():
    document = pymupdf.open(sys.argv[1])
    lines = [text_lines(page) for page in document]
    images = []
    on_page, on_pages = [], {}
    for number, page in enumerate(document):
        placed = [info for info in page.get_image_info(hashes=True, xrefs=True) if info['xref']
                  and min(info['bbox'][2] - info['bbox'][0], info['bbox'][3] - info['bbox'][1]) >= MIN_POINTS]
        on_page.append(placed)
        for info in placed:
            on_pages.setdefault(info['digest'], set()).add(number)
    for number in range(len(document)):
        # A chart cut by a page break is one figure, on the page where it starts.
        for info in on_page[number]:
            if on_pages[info['digest']] == {number, number + 1} and split_at_break(document, number, info, on_page):
                on_pages[info['digest']] = {number}
                on_page[number + 1] = [other for other in on_page[number + 1] if other['digest'] != info['digest']]
        for info in sorted(on_page[number], key=lambda info: (info['bbox'][1], info['bbox'][0])):
            # A chart's empty lower margin can overlap its caption.
            left, top, right, bottom = info['bbox']
            edge = bottom - OVERLAP * (bottom - top)
            column = [line for line in lines[number] if line[2] < right and line[3] > left]
            below = [line[1] for line in column if line[0] > edge] or [line[1] for later in lines[number + 1:] for line in later][:1]
            images.append({'page': number + 1, 'lines': [line[1] for line in lines[number]],
                           'above': [line[1] for line in reversed(column) if line[0] <= edge],
                           'below': below,
                           'beside': [line[1] for line in sorted(lines[number], key=lambda line: -line[3])
                                      if top <= line[0] <= bottom and line[3] <= left],
                           'leftOut': left_out(document, number, info, on_pages[info['digest']], column, lines[number])})
    json.dump(images, sys.stdout)


main()
