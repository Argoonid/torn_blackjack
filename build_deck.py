# pip install pillow
import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

RANKS = ["A", "K", "Q", "J", "10", "9", "8", "7", "6", "5", "4", "3", "2"]
SUITS = {
    "spades":   ("♠", "#f4f6fb"),
    "hearts":   ("♥", "#ff3b5c"),
    "diamonds": ("♦", "#ff3b5c"),
    "clubs":    ("♣", "#f4f6fb"),
}


def detect_bg_luma(gray: Image.Image) -> int:
    """Определяет яркость фона по 4 углам (работает и на чёрных, и на белых зазорах)."""
    w, h = gray.size
    p = max(3, min(w, h) // 80)
    samples = []
    for box in ((0, 0, p, p), (w - p, 0, w, p), (0, h - p, p, h), (w - p, h - p, w, h)):
        samples.extend(gray.crop(box).tobytes())
    samples.sort()
    return samples[len(samples) // 2]


def round_card(img: Image.Image, radius: int) -> Image.Image:
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, img.width - 1, img.height - 1), radius=radius, fill=255
    )
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.paste(img.convert("RGBA"), (0, 0), mask)
    return out


def draw_badge(card: Image.Image, rank: str, symbol: str, color: str, scale: int):
    draw = ImageDraw.Draw(card)
    k = scale / 2.0
    try:
        font = ImageFont.truetype("arialbd.ttf", max(14, int(28 * k)))
    except OSError:
        font = ImageFont.load_default()
    draw.rounded_rectangle(
        (int(6 * k), int(6 * k), int(56 * k), int(68 * k)),
        radius=max(4, int(8 * k)),
        fill=(10, 12, 20, 215),
        outline=(255, 255, 255, 90),
        width=max(1, int(k)),
    )
    draw.text((int(14 * k), int(9 * k)), rank, fill=color, font=font)
    draw.text((int(16 * k), int(36 * k)), symbol, fill=color, font=font)


def _find_segments(profile: list[float], min_val: float, min_len: int) -> list[tuple[int, int]]:
    segs, start = [], None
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


def _tight_crop_card(patch: Image.Image, bg_luma: int, thresh: int = 24, inset: int = 0) -> Image.Image:
    gray = patch.convert("L")
    w, h = gray.size
    data = gray.tobytes()
    is_light = bg_luma > 128

    def row_active(y: int) -> bool:
        row = data[y * w:(y + 1) * w]
        return sum(1 for px in row if abs(px - bg_luma) > thresh) >= max(4, int(w * 0.14))

    def col_active(x: int) -> bool:
        col = data[x::w]
        return sum(1 for px in col if abs(px - bg_luma) > thresh) >= max(4, int(h * 0.14))

    top = next((y for y in range(h) if row_active(y)), 0)
    bottom = next((y for y in range(h - 1, -1, -1) if row_active(y)), h - 1) + 1
    left = next((x for x in range(w) if col_active(x)), 0)
    right = next((x for x in range(w - 1, -1, -1) if col_active(x)), w - 1) + 1

    # На белом фоне срезаем доп. 2px, чтобы убрать светлую JPEG-бахрому
    eff_inset = inset + (2 if is_light else 0)
    if eff_inset != 0:
        left = max(0, left + eff_inset)
        top = max(0, top + eff_inset)
        right = min(w, right - eff_inset)
        bottom = min(h, bottom - eff_inset)

    if right - left < 20 or bottom - top < 20:
        return patch
    return patch.crop((left, top, right, bottom))


def detect_cards_5x3(
    sheet_path: Path,
    card_w: int,
    card_h: int,
    radius: int,
    thresh: int = 24,
    inset: int = 0,
    sharpen: bool = True,
) -> tuple[list[Image.Image], bool]:
    im = Image.open(sheet_path).convert("RGBA")
    gray = im.convert("L")

    sw = min(640, im.width)
    sh = max(1, int(im.height * (sw / im.width)))
    small = gray.resize((sw, sh), Image.Resampling.BILINEAR)
    bg_luma = detect_bg_luma(small)
    is_light = bg_luma > 128
    diff = [abs(px - bg_luma) for px in small.tobytes()]
    sx, sy = im.width / sw, im.height / sh

    # 1. Ищем 3 горизонтальных ряда карт
    rows = None
    for t in (thresh, 32, 42, 55, 70):
        r_prof = [sum(1 for d in diff[y * sw:(y + 1) * sw] if d > t) / sw for y in range(sh)]
        segs = _find_segments(r_prof, min_val=0.12, min_len=max(10, int(sh * 0.14)))
        if len(segs) == 3:
            rows = segs
            break
    if rows is None:
        r_prof = [sum(1 for d in diff[y * sw:(y + 1) * sw] if d > thresh) / sw for y in range(sh)]
        rows = _split_by_valleys(r_prof, 3, min_val=0.08)

    # 2. Внутри каждого ряда находим 5 карт и плотно обрезаем каждую по рамке
    cards = []
    pad = max(2, int(sx))
    for ry0, ry1 in rows:
        rh = max(1, ry1 - ry0)
        cols = None
        for t in (thresh, 32, 42, 55, 70):
            c_prof = [sum(1 for y in range(ry0, ry1) if diff[y * sw + x] > t) / rh for x in range(sw)]
            segs = _find_segments(c_prof, min_val=0.16, min_len=max(8, int(sw * 0.06)))
            if len(segs) == 5:
                cols = segs
                break
        if cols is None:
            c_prof = [sum(1 for y in range(ry0, ry1) if diff[y * sw + x] > thresh) / rh for x in range(sw)]
            cols = _split_by_valleys(c_prof, 5, min_val=0.10)

        for cx0, cx1 in cols:
            fx0 = max(0, int(cx0 * sx) - pad)
            fy0 = max(0, int(ry0 * sy) - pad)
            fx1 = min(im.width, int(cx1 * sx) + pad)
            fy1 = min(im.height, int(ry1 * sy) + pad)
            patch = im.crop((fx0, fy0, fx1, fy1))
            tight = _tight_crop_card(patch, bg_luma=bg_luma, thresh=thresh, inset=inset)
            resized = tight.resize((card_w, card_h), Image.Resampling.LANCZOS)
            if sharpen:
                resized = resized.filter(ImageFilter.UnsharpMask(radius=0.85, percent=105, threshold=2))
            cards.append(round_card(resized, radius=radius))

    return cards, is_light


def build_deck(
    in_dir: Path,
    out_dir: Path,
    scale: int,
    draw_indices: bool,
    thresh: int,
    inset: int,
    back_suit: str,
    back_slot: int,
    quality: int,
    no_sharpen: bool,
):
    out_dir.mkdir(parents=True, exist_ok=True)
    cell_w, cell_h = 112 * scale, 152 * scale
    card_w, card_h = 90 * scale, 130 * scale
    pad_x, pad_y = (cell_w - card_w) // 2, (cell_h - card_h) // 2
    radius = 6 * scale

    for suit, (symbol, color) in SUITS.items():
        src = next(
            (p for p in (in_dir / f"{suit}.png", in_dir / f"{suit}.jpg", in_dir / f"{suit}.webp") if p.exists()),
            None,
        )
        if not src:
            print(f"[SKIP] Не найден файл для {suit}")
            continue

        cells, is_light = detect_cards_5x3(
            src, card_w, card_h, radius, thresh=thresh, inset=inset, sharpen=not no_sharpen
        )
        strip = Image.new("RGBA", (cell_w, cell_h * 13), (0, 0, 0, 0))

        for i, rank in enumerate(RANKS):
            card = cells[i]
            if draw_indices:
                draw_badge(card, rank, symbol, color, scale=scale)
            strip.paste(card, (pad_x, i * cell_h + pad_y), card)

        strip.save(out_dir / f"{suit}.webp", "WEBP", quality=quality, method=6)
        print(f"[OK] {suit}.webp ({strip.size[0]}x{strip.size[1]}, bg={'light' if is_light else 'dark'}, {len(cells)} карт)")

        if suit == back_suit and len(cells) >= back_slot:
            cells[back_slot - 1].save(out_dir / "back.webp", "WEBP", quality=quality, method=6)
            print(f"[OK] back.webp (из {suit}, ячейка #{back_slot})")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="Сборка спрайтов колоды Torn из листов 5x3")
    p.add_argument("in_dir", type=Path)
    p.add_argument("out_dir", type=Path)
    p.add_argument("--scale", type=int, default=3, choices=[1, 2, 3], help="Множитель HiDPI (по умолч. 3x)")
    p.add_argument("--draw-indices", action="store_true", help="Нарисовать поверх карт свои индексы и масти")
    p.add_argument("--thresh", type=int, default=24, help="Порог отличия от фона (20-45)")
    p.add_argument("--inset", type=int, default=0, help="Доп. подрезка в px (+ режет глубже)")
    p.add_argument("--back-suit", default="spades", choices=list(SUITS.keys()))
    p.add_argument("--back-slot", type=int, default=15, choices=[14, 15])
    p.add_argument("--quality", type=int, default=92, help="Качество WebP (по умолч. 92)")
    p.add_argument("--no-sharpen", action="store_true", help="Отключить лёгкую резкость после ресайза")
    args = p.parse_args()
    build_deck(
        args.in_dir, args.out_dir, args.scale, args.draw_indices,
        args.thresh, args.inset, args.back_suit, args.back_slot,
        args.quality, args.no_sharpen,
    )