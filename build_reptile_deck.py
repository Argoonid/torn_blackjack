from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
import numpy as np

RAW_DIR = Path(r"F:\tornblackjack\raw_reptile")
OUT_DIR = Path(r"F:\tornblackjack\dist\decks\reptile_neon")
OUT_DIR.mkdir(parents=True, exist_ok=True)

# Порядок слотов на сгенерированном листе 5x3 (индексы 0..12)
GEN_ORDER = ["A", "K", "Q", "J", "10", "9", "8", "7", "6", "5", "4", "3", "2"]
# Порядок строк в вертикальном спрайте Torn сверху вниз (A -> 2)
TORN_ORDER = ["A", "K", "Q", "J", "10", "9", "8", "7", "6", "5", "4", "3", "2"]

# 3x HiDPI: в CSS остаётся 112x1976 и 90x130, реальных пикселей в 9 раз больше
SCALE = 3
SHEET_W, SLOT_H = 112 * SCALE, 152 * SCALE
CARD_W, CARD_H = 90 * SCALE, 130 * SCALE
PAD_X = (SHEET_W - CARD_W) // 2   # 11px * SCALE — родной отступ ячейки Torn
PAD_Y = (SLOT_H - CARD_H) // 2    # 11px * SCALE
CORNER_RADIUS = 6 * SCALE


def find_sheet_file(suit: str) -> Path:
    for ext in ("jpg", "jpeg", "png", "webp"):
        p = RAW_DIR / f"{suit}.{ext}"
        if p.exists():
            return p
    raise FileNotFoundError(f"Не найден файл для масти {suit} в {RAW_DIR}")


def detect_bg_color(arr: np.ndarray) -> np.ndarray:
    """Определяет цвет фона между картами по 4 углам (и чёрный, и белый у Бубен)."""
    h, w, _ = arr.shape
    p = max(4, min(h, w) // 100)
    corners = np.concatenate([
        arr[:p, :p].reshape(-1, 3),
        arr[:p, -p:].reshape(-1, 3),
        arr[-p:, :p].reshape(-1, 3),
        arr[-p:, -p:].reshape(-1, 3),
    ], axis=0)
    return np.median(corners, axis=0)


def find_segments(profile: np.ndarray, expected: int, min_len: int):
    for thr in (0.18, 0.25, 0.32, 0.12, 0.40, 0.50):
        active = profile > thr
        segs, in_seg, start = [], False, 0
        for i, val in enumerate(active):
            if val and not in_seg:
                start, in_seg = i, True
            elif not val and in_seg:
                if i - start >= min_len:
                    segs.append((start, i))
                in_seg = False
        if in_seg and len(profile) - start >= min_len:
            segs.append((start, len(profile)))
        if len(segs) == expected:
            return segs

    step = len(profile) / expected
    pad = int(step * 0.025)
    return [(int(i * step) + pad, int((i + 1) * step) - pad) for i in range(expected)]


def tight_trim(diff_cell: np.ndarray, is_light_bg: bool):
    """Дорезает остаточный зазор (белый край Бубен / мягкий ореол на тёмном) ровно до рамки карты."""
    thr = 32 if is_light_bg else 26
    mask = diff_cell > thr
    col_cov = mask.mean(axis=0)
    row_cov = mask.mean(axis=1)

    xs = np.where(col_cov > 0.30)[0]
    ys = np.where(row_cov > 0.30)[0]
    if len(xs) < 20 or len(ys) < 20:
        return 0, 0, diff_cell.shape[1], diff_cell.shape[0]

    inset = 2 if is_light_bg else 1
    x0 = min(int(xs[0]) + inset, diff_cell.shape[1] - 10)
    x1 = max(int(xs[-1]) + 1 - inset, x0 + 10)
    y0 = min(int(ys[0]) + inset, diff_cell.shape[0] - 10)
    y1 = max(int(ys[-1]) + 1 - inset, y0 + 10)
    return x0, y0, x1, y1


def detect_grid_boxes(img: Image.Image, cols: int = 5, rows: int = 3):
    arr = np.asarray(img.convert("RGB"), dtype=np.float32)
    h, w, _ = arr.shape
    bg = detect_bg_color(arr)
    is_light_bg = float(bg.mean()) > 127.0
    diff = np.abs(arr - bg).max(axis=2)

    pix_thr = 30 if is_light_bg else 24
    col_profile = (diff > pix_thr).mean(axis=0)
    row_profile = (diff > pix_thr).mean(axis=1)

    x_segs = find_segments(col_profile, cols, min_len=int(w / cols * 0.55))
    y_segs = find_segments(row_profile, rows, min_len=int(h / rows * 0.55))

    boxes = []
    for y0, y1 in y_segs:
        for x0, x1 in x_segs:
            tx0, ty0, tx1, ty1 = tight_trim(diff[y0:y1, x0:x1], is_light_bg)
            boxes.append((x0 + tx0, y0 + ty0, x0 + tx1, y0 + ty1))
    return boxes, is_light_bg


def prepare_card(crop: Image.Image) -> Image.Image:
    card = crop.resize((CARD_W, CARD_H), Image.Resampling.LANCZOS)
    card = card.filter(ImageFilter.UnsharpMask(radius=0.85, percent=105, threshold=2))

    # Скругление углов в прозрачность
    mask = Image.new("L", (CARD_W, CARD_H), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, CARD_W - 1, CARD_H - 1), radius=CORNER_RADIUS, fill=255)
    card.putalpha(mask)
    return card


def build_suit(suit: str):
    path = find_sheet_file(suit)
    img = Image.open(path).convert("RGBA")
    boxes, is_light_bg = detect_grid_boxes(img, cols=5, rows=3)

    cards_by_rank = {}
    for rank, box in zip(GEN_ORDER, boxes[:13]):
        cards_by_rank[rank] = prepare_card(img.crop(box))

    strip = Image.new("RGBA", (SHEET_W, SLOT_H * len(TORN_ORDER)), (0, 0, 0, 0))
    for idx, rank in enumerate(TORN_ORDER):
        strip.paste(cards_by_rank[rank], (PAD_X, idx * SLOT_H + PAD_Y), cards_by_rank[rank])

    strip.save(OUT_DIR / f"{suit}.webp", "WEBP", quality=94, method=6)
    b0 = boxes[0]
    print(f"OK: {suit}.webp | bg={'light' if is_light_bg else 'dark'} | card0={b0[2]-b0[0]}x{b0[3]-b0[1]} -> {CARD_W}x{CARD_H} (pad {PAD_X}px)")

    # Рубашка рендерится напрямую в 90x130 (без полей ячейки)
    if suit == "spades":
        back_card = prepare_card(img.crop(boxes[14]))
        back_card.save(OUT_DIR / "back.webp", "WEBP", quality=94, method=6)
        bb = boxes[14]
        print(f"OK: back.webp | src={bb[2]-bb[0]}x{bb[3]-bb[1]} -> {CARD_W}x{CARD_H}")


if __name__ == "__main__":
    for s in ("spades", "hearts", "diamonds", "clubs"):
        build_suit(s)
    print(f"Готово! Спрайты 3x ({SHEET_W}x{SLOT_H * len(TORN_ORDER)}) сохранены в {OUT_DIR}")