"""List a PDF's embedded images for scripts/backfill-pdf-media.ts.

    python3 scripts/pdf-images.py FILE.pdf

Prints JSON, in reading order: each image as base64 PNG or JPEG, and the first
line of text below it (on its page, or the next page with text), which is where
the image goes in the stored text.
"""
import base64, json, sys
from pathlib import Path

BASE = Path(__file__).resolve().parents[1] / '.archive-local'
sys.path.insert(0, str(BASE / 'python'))
import pymupdf  # noqa: E402

MIN_POINTS = 36  # Smaller than half an inch is a bullet or a rule, not a figure.
OVERLAP = 0.15


def text_lines(page):
    """Non-blank lines as (middle y, text), top to bottom."""
    found = []
    for block in page.get_text('dict')['blocks']:
        for line in block.get('lines', []):
            text = ''.join(span['text'] for span in line['spans']).strip()
            if text:
                found.append(((line['bbox'][1] + line['bbox'][3]) / 2, text))
    return sorted(found)


def image_bytes(document, xref):
    source = document.extract_image(xref)
    if source['ext'] == 'jpeg' and not source.get('smask'):
        return 'image/jpeg', source['image']
    pixels = pymupdf.Pixmap(document, xref)
    if pixels.colorspace is None or pixels.colorspace.n != 3:
        pixels = pymupdf.Pixmap(pymupdf.csRGB, pixels)
    if source.get('smask'):
        if pixels.alpha:
            pixels = pymupdf.Pixmap(pixels, 0)
        pixels = pymupdf.Pixmap(pixels, pymupdf.Pixmap(document, source['smask']))
    return 'image/png', pixels.tobytes('png')


def main():
    document = pymupdf.open(sys.argv[1])
    lines = [text_lines(page) for page in document]
    images = []
    for number, page in enumerate(document):
        placed = [info for info in page.get_image_info(xrefs=True) if info['xref']
                  and min(info['bbox'][2] - info['bbox'][0], info['bbox'][3] - info['bbox'][1]) >= MIN_POINTS]
        for info in sorted(placed, key=lambda info: (info['bbox'][1], info['bbox'][0])):
            # A chart's empty lower margin can overlap its caption.
            _, top, _, bottom = info['bbox']
            below = [text for middle, text in lines[number] if middle > bottom - OVERLAP * (bottom - top)]
            below += [text for later in lines[number + 1:] for _, text in later]
            mime, data = image_bytes(document, info['xref'])
            images.append({'page': number + 1, 'before': below[0] if below else None,
                           'mimeType': mime, 'data': base64.b64encode(data).decode()})
    json.dump(images, sys.stdout)


main()
