"""Shrinks the README screenshots ~60% by quantizing them to a 256-colour palette.

Optional step after `npm run screenshots` (needs Python 3 and Pillow: `pip install pillow`):

    python3 -I e2e/scripts/optimize_screenshots.py

Re-running it on already-quantized files is harmless (it skips files that wouldn't shrink).
"""

import pathlib
import sys

from PIL import Image

SCREENSHOTS = pathlib.Path(__file__).resolve().parents[2] / "docs" / "screenshots"


def main() -> int:
    before = after = 0
    for path in sorted(SCREENSHOTS.glob("*.png")):
        original = path.stat().st_size
        image = Image.open(path)
        if image.mode == "P":
            before += original
            after += original
            continue
        tmp = path.with_suffix(".tmp.png")
        image.convert("RGB").quantize(
            colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG
        ).save(tmp, optimize=True)
        if tmp.stat().st_size < original:
            tmp.replace(path)
        else:
            tmp.unlink()
        before += original
        after += path.stat().st_size
        print(f"{path.name}: {original // 1024} kB -> {path.stat().st_size // 1024} kB")
    print(f"total: {before // 1024} kB -> {after // 1024} kB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
