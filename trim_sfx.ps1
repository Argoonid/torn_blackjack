import subprocess
from pathlib import Path

SFX_DIR = Path(r"F:\tornblackjack\dist\sfx")
MAX_SEC = 7.0
FADE_SEC = 0.35
EXTS = {".mp3", ".ogg", ".wav", ".m4a", ".webm"}


def get_duration(path: Path) -> float:
    res = subprocess.run(
        [
            "ffprobe", "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        capture_output=True, text=True, check=True,
    )
    return float(res.stdout.strip())


def trim_file(path: Path):
    dur = get_duration(path)
    if dur <= MAX_SEC + 0.05:
        print(f"SKIP ({dur:.2f}s): {path.relative_to(SFX_DIR)}")
        return

    tmp = path.with_name(f"{path.stem}.tmp{path.suffix}")
    fade_start = max(0.0, MAX_SEC - FADE_SEC)

    subprocess.run(
        [
            "ffmpeg", "-y", "-v", "error",
            "-i", str(path),
            "-t", f"{MAX_SEC:.2f}",
            "-af", f"afade=t=out:st={fade_start:.2f}:d={FADE_SEC:.2f}",
            str(tmp),
        ],
        check=True,
    )
    tmp.replace(path)
    print(f"TRIM ({dur:.2f}s -> {MAX_SEC:.1f}s): {path.relative_to(SFX_DIR)}")


if __name__ == "__main__":
    files = sorted(p for p in SFX_DIR.rglob("*") if p.suffix.lower() in EXTS and ".tmp" not in p.name)
    if not files:
        print(f"Файлы не найдены в {SFX_DIR}")
    for f in files:
        try:
            trim_file(f)
        except Exception as e:
            print(f"ERR  {f.name}: {e}")