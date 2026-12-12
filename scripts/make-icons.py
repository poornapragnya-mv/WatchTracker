"""Generate every Watch Tracker icon from the master artwork (branding/wt-logo-source.png).

    python scripts/make-icons.py

Outputs (all replace the previous icon set):
  web/public/favicon.ico            16/32/48 px, black square
  web/public/icon-192.png           PWA "any" icon
  web/public/icon-512.png           PWA "any" icon
  web/public/icon-maskable-512.png  PWA maskable icon (logo inside the 80% safe circle)
  web/public/apple-touch-icon.png   180 px, opaque (iOS adds its own rounding)
  web/public/logo-mark.png          transparent WT mark for the header (height 96 px)
  android/res/mipmap-*/ic_launcher_foreground.png   adaptive-icon foreground per density
  android/res/mipmap-*/ic_launcher.png              legacy square icon per density

The logo is cropped to its bounding box, then only scaled uniformly (never stretched) and
centred. The near-black backdrop of the artwork (#040404 with faint noise) is flattened to pure
black so icons look clean and flat. Needs Pillow.
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "branding" / "wt-logo-source.png"
WEB = ROOT / "web" / "public"
RES = ROOT / "android" / "res"
BLACK = (0, 0, 0)


def load_mark():
    im = Image.open(SRC).convert("RGB")
    # Flatten the background: anything this dark is backdrop noise, not logo.
    im = im.point(lambda v: 0 if v < 14 else v)
    mask = im.convert("L").point(lambda v: 255 if v > 30 else 0)
    l, t, r, b = mask.getbbox()
    return im.crop((l, t, r + 1, b + 1))


def on_square(mark, size, logo_width_ratio, bg=BLACK):
    """Mark scaled to logo_width_ratio of the square's width, centred on a solid square."""
    w = round(size * logo_width_ratio)
    h = round(w * mark.height / mark.width)
    canvas = Image.new("RGB", (size, size), bg)
    canvas.paste(mark.resize((w, h), Image.LANCZOS), ((size - w) // 2, (size - h) // 2))
    return canvas


def transparent(mark, height):
    """Black -> transparent ("colour to alpha"), so the mark sits on any header colour."""
    w = round(height * mark.width / mark.height)
    rgb = mark.resize((w, height), Image.LANCZOS)
    out = Image.new("RGBA", rgb.size)
    px = []
    pixels = rgb.get_flattened_data() if hasattr(rgb, "get_flattened_data") else rgb.getdata()
    for r, g, b in pixels:
        m = max(r, g, b)
        a = 0 if m <= 14 else min(255, round((m - 14) * 255 / (150 - 14)))
        if a == 0:
            px.append((0, 0, 0, 0))
        else:
            k = 255 / a
            px.append((min(255, round(r * k)), min(255, round(g * k)), min(255, round(b * k)), a))
    out.putdata(px)
    return out


def save_png(img, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, optimize=True)
    print(f"  {path.relative_to(ROOT)}  {img.width}x{img.height}")


def main():
    mark = load_mark()
    print(f"logo {mark.width}x{mark.height} (aspect {mark.width / mark.height:.2f})")

    # ---- web ----
    # "any" icons: big and bold. Maskable: logo's half-diagonal stays inside the 40% safe radius.
    for size in (192, 512):
        save_png(on_square(mark, size, 0.84), WEB / f"icon-{size}.png")
    save_png(on_square(mark, 512, 0.70), WEB / "icon-maskable-512.png")
    save_png(on_square(mark, 180, 0.80), WEB / "apple-touch-icon.png")
    fav = on_square(mark, 256, 0.92)
    fav.save(WEB / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    print("  web/public/favicon.ico  16/32/48")
    save_png(transparent(mark, 96), WEB / "logo-mark.png")

    # ---- android ----
    # Adaptive foreground is 108dp; launchers mask to a 66dp-diameter safe circle. A logo 58dp wide
    # (aspect ~2.4) has a half-diagonal of ~31dp, so it survives circle, squircle and rounded-square masks.
    densities = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
    for name, scale in densities.items():
        fg = round(108 * scale)
        save_png(on_square(mark, fg, 58 / 108), RES / f"mipmap-{name}" / "ic_launcher_foreground.png")
        save_png(on_square(mark, round(48 * scale), 0.84), RES / f"mipmap-{name}" / "ic_launcher.png")


if __name__ == "__main__":
    main()
