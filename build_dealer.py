from pathlib import Path
from PIL import Image
import numpy as np

RAW_DIR = Path(r"F:\tornblackjack\raw_dealer")
OUT_FILE = Path(r"F:\tornblackjack\dist\dealer\dealer_sprites.webp")
OUT_FILE.parent.mkdir(parents=True, exist_ok=True)

FRAME_SIZE = 256


def find_file(stem: str) -> Path:
    for ext in ("jpg", "jpeg", "png", "webp"):
        p = RAW_DIR / f"{stem}.{ext}"
        if p.exists():
            return p
    raise FileNotFoundError(f"Не найден {stem}.* в {RAW_DIR}")


def detect_2x2_boxes(img: Image.Image):
    """Находит 4 ячейки 2x2 по чистым чёрным разделителям, не задевая тёмный фон портретов."""
    arr = np.asarray(img.convert("RGB"), dtype=np.float32)
    lum = arr.mean(axis=2)

    col_hi = np.percentile(lum, 95, axis=0)
    row_hi = np.percentile(lum, 95, axis=1)

    def find_two_segments(profile):
        active = profile > 14
        segs, in_seg, start = [], False, 0
        for i, v in enumerate(active):
            if v and not in_seg:
                start, in_seg = i, True
            elif not v and in_seg:
                if i - start > len(profile) * 0.25:
                    segs.append((start, i))
                in_seg = False
        if in_seg and len(profile) - start > len(profile) * 0.25:
            segs.append((start, len(profile)))

        if len(segs) != 2:
            half = len(profile) // 2
            pad = max(4, int(len(profile) * 0.015))
            return [(pad, half - pad), (half + pad, len(profile) - pad)]
        return segs

    xs = find_two_segments(col_hi)
    ys = find_two_segments(row_hi)

    boxes = []
    for y0, y1 in ys:
        for x0, x1 in xs:
            # Срезаем 3px по периметру, чтобы убрать JPEG-артефакты чёрной рамки
            boxes.append((x0 + 3, y0 + 3, x1 - 3, y1 - 3))
    return boxes


def build():
    frames = []
    # Порядок кадров: 0:wrecked, 1:beaten, 2:nervous, 3:idle, 4:smug, 5:mocking, 6:igniting, 7:hellfire
    for name in ("sheet_a", "sheet_b"):
        img = Image.open(find_file(name)).convert("RGBA")
        for box in detect_2x2_boxes(img):
            crop = img.crop(box).resize((FRAME_SIZE, FRAME_SIZE), Image.Resampling.LANCZOS)
            frames.append(crop)

    strip = Image.new("RGBA", (FRAME_SIZE * len(frames), FRAME_SIZE), (0, 0, 0, 0))
    for i, fr in enumerate(frames):
        strip.paste(fr, (i * FRAME_SIZE, 0))

    strip.save(OUT_FILE, "WEBP", quality=92, method=6)
    print(f"OK: {OUT_FILE} ({strip.size[0]}x{strip.size[1]}, {len(frames)} кадров)")


if __name__ == "__main__":
    build()