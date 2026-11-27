# pip install pillow
import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

RANKS = ["A", "K", "Q", "J", "10", "9", "8", "7", "6", "5", "4", "3", "2"]
SUITS = {
    "spades":   ("♠", "#f4f6fb"),
    "hearts":   ("♥", "#ff3b5c"),
    "diamonds": ("♦", "#ff3b5c"),
    "clubs":    ("♣", "#f4f6fb"),
}

CELL_W, CELL_H = 224, 304   # 2x Retina для ячейки Torn 112x152
CARD_W, CARD_H = 180, 260   # 2x Retina для самой карты 90x130
PAD_X, PAD_Y = (CELL_W - CARD_W) // 2, (CELL_H - CARD_H) // 2


def round_card(img: Image.Image, radius: int = 12) -> Image.Image:
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, img.width - 1, img.height - 1), radius=radius, fill=255
    )
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.paste(img.convert("RGBA"), (0, 0), mask)
    return out


def draw_badge(card: Image.Image, rank: str, symbol: str, color: str):
    draw = ImageDraw.Draw(card)
    try:
        font = ImageFont.truetype("arialbd.ttf", 28)
    except OSError:
        font = ImageFont.load_default()
    draw.rounded_rectangle(
        (6, 6, 56, 68), radius=8, fill=(10, 12, 20, 215), outline=(255, 255, 255, 90), width=1
    )
    draw.text((14, 9), rank, fill=color, font=font)
    draw.text((16, 36), symbol, fill=color, font=font)


def _find_segments(profile: list[float], min_val: float, min_len: int) -> list[tuple[int, int]]:
    segs = []
    start = None
    for i, v in enumerate(profile):
        if v >= min_val:
            if start is None:
                start = i
        elif start is not None:
            if i - start >= min_len:
                segs.append((start, i))
            start = None
    if start is not None and len(profile) - start >= min_len:
        segs.append((start, len(profile)))
    return segs


def _split_by_valleys(profile: list[float], count: int, min_val: float) -> list[tuple[int, int]]:
    n = len(profile)
    active = [i for i, v in enumerate(profile) if v >= min_val]
    if not active:
        step = n / count
        return [(int(k * step), int((k + 1) * step)) for k in range(count)]
    lo, hi = active[0], active[-1] + 1
    span = hi - lo
    cuts = [lo]
    for k in range(1, count):
        est = lo + int(span * k / count)
        win = max(4, int(span / count * 0.28))
        w_lo = max(cuts[-1] + 2, est - win)
        w_hi = min(hi - 2, est + win)
        valley = min(range(w_lo, w_hi + 1), key=lambda idx: profile[idx])
        cuts.append(valley)
    cuts.append(hi)
    return [(cuts[k], cuts[k + 1]) for k in range(count)]


def _tight_crop_card(patch: Image.Image, thresh: int = 24, inset: int = 0) -> Image.Image:
    gray = patch.convert("L")
    w, h = gray.size
    data = gray.tobytes()

    def row_active(y: int) -> bool:
        row = data[y * w:(y + 1) * w]
        return sum(1 for px in row if px > thresh) >= max(4, int(w * 0.10))

    def col_active(x: int) -> bool:
        col = data[x::w]
        return sum(1 for px in col if px > thresh) >= max(4, int(h * 0.10))

    top = next((y for y in range(h) if row_active(y)), 0)
    bottom = next((y for y in range(h - 1, -1, -1) if row_active(y)), h - 1) + 1
    left = next((x for x in range(w) if col_active(x)), 0)
    right = next((x for x in range(w - 1, -1, -1) if col_active(x)), w - 1) + 1

    if inset != 0:
        left = max(0, left + inset)
        top = max(0, top + inset)
        right = min(w, right - inset)
        bottom = min(h, bottom - inset)

    if right - left < 20 or bottom - top < 20:
        return patch
    return patch.crop((left, top, right, bottom))


def detect_cards_5x3(sheet_path: Path, thresh: int = 24, inset: int = 0) -> list[Image.Image]:
    im = Image.open(sheet_path).convert("RGBA")
    gray = im.convert("L")

    sw = min(600, im.width)
    sh = max(1, int(im.height * (sw / im.width)))
    small = gray.resize((sw, sh), Image.Resampling.BILINEAR)
    sdata = small.tobytes()
    sx, sy = im.width / sw, im.height / sh

    # 1. Ищем 3 горизонтальных ряда карт на чёрном фоне
    rows = None
    for t in (thresh, 32, 42, 55, 70):
        r_prof = [sum(1 for px in sdata[y * sw:(y + 1) * sw] if px > t) / sw for y in range(sh)]
        segs = _find_segments(r_prof, min_val=0.10, min_len=max(10, int(sh * 0.14)))
        if len(segs) == 3:
            rows = segs
            break
    if rows is None:
        r_prof = [sum(1 for px in sdata[y * sw:(y + 1) * sw] if px > thresh) / sw for y in range(sh)]
        rows = _split_by_valleys(r_prof, 3, min_val=0.08)

    # 2. Внутри каждого ряда независимо ищем 5 карт и плотно обрезаем каждую по рамке
    cards = []
    pad = max(2, int(sx))
    for ry0, ry1 in rows:
        rh = max(1, ry1 - ry0)
        cols = None
        for t in (thresh, 32, 42, 55, 70):
            c_prof = [
                sum(1 for y in range(ry0, ry1) if sdata[y * sw + x] > t) / rh
                for x in range(sw)
            ]
            segs = _find_segments(c_prof, min_val=0.15, min_len=max(8, int(sw * 0.06)))
            if len(segs) == 5:
                cols = segs
                break
        if cols is None:
            c_prof = [
                sum(1 for y in range(ry0, ry1) if sdata[y * sw + x] > thresh) / rh
                for x in range(sw)
            ]
            cols = _split_by_valleys(c_prof, 5, min_val=0.10)

        for cx0, cx1 in cols:
            fx0 = max(0, int(cx0 * sx) - pad)
            fy0 = max(0, int(ry0 * sy) - pad)
            fx1 = min(im.width, int(cx1 * sx) + pad)
            fy1 = min(im.height, int(ry1 * sy) + pad)
            patch = im.crop((fx0, fy0, fx1, fy1))
            tight = _tight_crop_card(patch, thresh=thresh, inset=inset)
            resized = tight.resize((CARD_W, CARD_H), Image.Resampling.LANCZOS)
            cards.append(round_card(resized))

    return cards


def build_deck(
    in_dir: Path,
    out_dir: Path,
    draw_indices: bool,
    thresh: int,
    inset: int,
    back_suit: str,
    back_slot: int,
):
    out_dir.mkdir(parents=True, exist_ok=True)

    for suit, (symbol, color) in SUITS.items():
        src = next(
            (p for p in [in_dir / f"{suit}.png", in_dir / f"{suit}.jpg", in_dir / f"{suit}.webp"] if p.exists()),
            None,
        )
        if not src:
            print(f"[SKIP] Не найден файл для {suit}")
            continue

        cells = detect_cards_5x3(src, thresh=thresh, inset=inset)
        strip = Image.new("RGBA", (CELL_W, CELL_H * 13), (0, 0, 0, 0))

        for i, rank in enumerate(RANKS):
            card = cells[i]
            if draw_indices:
                draw_badge(card, rank, symbol, color)
            strip.paste(card, (PAD_X, i * CELL_H + PAD_Y), card)

        strip.save(out_dir / f"{suit}.webp", "WEBP", quality=85, method=6)
        print(f"[OK] {suit}.webp ({strip.size[0]}x{strip.size[1]}, автодетекция {len(cells)} карт)")

        if suit == back_suit and len(cells) >= back_slot:
            cells[back_slot - 1].save(out_dir / "back.webp", "WEBP", quality=85, method=6)
            print(f"[OK] back.webp (из {suit}, ячейка #{back_slot})")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("in_dir", type=Path)
    p.add_argument("out_dir", type=Path)
    p.add_argument("--draw-indices", action="store_true", help="Нарисовать поверх карт свои индексы и масти")
    p.add_argument("--thresh", type=int, default=24, help="Порог яркости чёрного фона (20-45)")
    p.add_argument("--inset", type=int, default=0, help="Доп. подрезка в px (+ режет глубже, - оставляет чуть ореола)")
    p.add_argument("--back-suit", default="diamonds", choices=list(SUITS.keys()))
    p.add_argument("--back-slot", type=int, default=14, choices=[14, 15])
    args = p.parse_args()
    build_deck(args.in_dir, args.out_dir, args.draw_indices, args.thresh, args.inset, args.back_suit, args.back_slot)