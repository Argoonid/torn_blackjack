from pathlib import Path
from PIL import Image
import numpy as np

RAW_DIR = Path(r"F:\tornblackjack\raw_reptile")
OUT_DIR = Path(r"F:\tornblackjack\dist\decks\reptile_neon")
OUT_DIR.mkdir(parents=True, exist_ok=True)

# Порядок слотов на сгенерированном листе 5x3 (индексы 0..12)
GEN_ORDER = ["A", "K", "Q", "J", "10", "9", "8", "7", "6", "5", "4", "3", "2"]
# Порядок строк в вертикальном спрайте Torn (112x1976, 13 слотов по 152px)
TORN_ORDER = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"]

SHEET_W, SLOT_H = 112, 152
CARD_W, CARD_H = 90, 130


def find_sheet_file(suit: str) -> Path:
    for ext in ("jpg", "jpeg", "png", "webp"):
        p = RAW_DIR / f"{suit}.{ext}"
        if p.exists():
            return p
    raise FileNotFoundError(f"Не найден файл для масти {suit} в {RAW_DIR}")


def detect_grid_boxes(img: Image.Image, cols: int = 5, rows: int = 3):
    """Находит точные границы 5x3 карточек по тёмным промежуткам между ними."""
    arr = np.asarray(img.convert("RGB"), dtype=np.float32)
    lum = arr.mean(axis=2)

    # Порог отделения карточки от чёрного/тёмного фона между ними
    col_profile = (lum > 18).mean(axis=0)
    row_profile = (lum > 18).mean(axis=1)

    def find_segments(profile, expected):
        active = profile > 0.12
        segs = []
        in_seg = False
        start = 0
        for i, val in enumerate(active):
            if val and not in_seg:
                start = i
                in_seg = True
            elif not val and in_seg:
                if i - start > 30:
                    segs.append((start, i))
                in_seg = False
        if in_seg and len(profile) - start > 30:
            segs.append((start, len(profile)))

        # Если сегментов не ровно expected, делим равномерно с небольшим отступом
        if len(segs) != expected:
            step = len(profile) / expected
            pad = int(step * 0.02)
            return [(int(i * step) + pad, int((i + 1) * step) - pad) for i in range(expected)]
        return segs

    x_segs = find_segments(col_profile, cols)
    y_segs = find_segments(row_profile, rows)

    boxes = []
    for y0, y1 in y_segs:
        for x0, x1 in x_segs:
            boxes.append((x0, y0, x1, y1))
    return boxes


def build_suit(suit: str):
    path = find_sheet_file(suit)
    img = Image.open(path).convert("RGBA")
    boxes = detect_grid_boxes(img, cols=5, rows=3)

    cards_by_rank = {}
    for rank, box in zip(GEN_ORDER, boxes[:13]):
        crop = img.crop(box).resize((CARD_W, CARD_H), Image.Resampling.LANCZOS)
        cards_by_rank[rank] = crop

    strip = Image.new("RGBA", (SHEET_W, SLOT_H * len(TORN_ORDER)), (0, 0, 0, 0))
    # Torn рисует карту в верхнем левом углу ячейки 112x152 (90x130)
    for idx, rank in enumerate(TORN_ORDER):
        strip.paste(cards_by_rank[rank], (0, idx * SLOT_H))

    strip.save(OUT_DIR / f"{suit}.webp", "WEBP", quality=92, method=6)
    print(f"OK: {suit}.webp")

    # Из Пик забираем 15-ю ячейку (индекс 14 — вторая обложка справа внизу)
    if suit == "spades":
        back_crop = img.crop(boxes[14]).resize((CARD_W, CARD_H), Image.Resampling.LANCZOS)
        back_crop.save(OUT_DIR / "back.webp", "WEBP", quality=92, method=6)
        print("OK: back.webp (из Spades #2)")


if __name__ == "__main__":
    for s in ("spades", "hearts", "diamonds", "clubs"):
        build_suit(s)
    print(f"Готово! Файлы сохранены в {OUT_DIR}")