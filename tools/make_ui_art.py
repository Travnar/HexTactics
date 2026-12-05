"""Generates the dark-fantasy UI textures in godot/assets/ui (run from the repo root: python tools/make_ui_art.py).

Everything is drawn with Pillow alone, from a fixed seed, so the output is the same every run:
- panel.png: a 9-slice frame of hammered gunmetal with a bevel, a tarnished-gold pin line and bronze rivets at the
  corners, around a near-black iron field. Its noise repeats every TILE pixels from the slice margin, so Godot can tile
  the edges and the center (see UiTheme).
- button_{normal,hover,pressed,disabled}.png: 9-slice iron plates with a bronze rim. Hover glows burnt orange at the rim;
  pressed sinks (the bevel flips); disabled is dull.
- vignette.png: a black radial shade, clear in the middle, for the title screen.
- icon.png: the crest medallion cut from the logo, for the window and taskbar icon.
"""
import random
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

OUT = Path("godot/assets/ui")
LOGO = Path("assets/logo.png")
random.seed(7)

PANEL_SIZE, PANEL_MARGIN, TILE = 112, 28, 56
BUTTON_W, BUTTON_H, BUTTON_MARGIN = 96, 48, 14

CHARCOAL = (20, 17, 15)
GUNMETAL = (64, 62, 60)
GOLD = (186, 146, 76)
BRONZE = (132, 86, 42)
EMBER = (214, 104, 34)


def seamless_noise(size: int, blur: float, seed: int) -> Image.Image:
    """Grey noise (L) that tiles every `size` pixels: tile 3x3, blur, keep the middle."""
    rnd = random.Random(seed)
    tile = Image.new("L", (size, size))
    tile.putdata([rnd.randint(0, 255) for _ in range(size * size)])
    big = Image.new("L", (size * 3, size * 3))
    for i in range(3):
        for j in range(3):
            big.paste(tile, (i * size, j * size))
    big = big.filter(ImageFilter.GaussianBlur(blur))
    mid = big.crop((size, size, size * 2, size * 2))
    # Stretch the contrast back out after the blur.
    lo, hi = mid.getextrema()
    return mid.point(lambda v: int((v - lo) * 255 / max(1, hi - lo)))


def hammered(size: int, seed: int) -> Image.Image:
    """Hammered-metal texture: broad dents plus fine grain, tiling every `size` pixels."""
    dents = seamless_noise(size, 3.5, seed)
    grain = seamless_noise(size, 0.6, seed + 1)
    return Image.blend(dents, grain, 0.35)


def shade(color, amount: float):
    """Lightens (amount > 0) or darkens (amount < 0) an RGB color."""
    if amount >= 0:
        return tuple(int(c + (255 - c) * amount) for c in color)
    return tuple(int(c * (1 + amount)) for c in color)


def textured(color, noise: Image.Image, x: int, y: int, period: int, offset: int, strength: float):
    n = noise.getpixel(((x - offset) % period, (y - offset) % period)) / 255.0 - 0.5
    return shade(color, n * strength * 2)


def lit_face(x: int, y: int, w: int, h: int) -> bool:
    """True when the nearest edge is the top or the left one, which catch the light."""
    nearest = min(x, y, w - 1 - x, h - 1 - y)
    return nearest in (x, y)


def rivet(draw: ImageDraw.ImageDraw, cx: int, cy: int, r: int):
    draw.ellipse((cx - r - 1, cy - r - 1, cx + r + 1, cy + r + 1), fill=(10, 8, 7, 255))
    for i in range(r, 0, -1):
        t = i / r
        # Lit from the top-left: the highlight sits up and to the left of center.
        c = shade(BRONZE, 0.55 * (1 - t) - 0.25 * t)
        off = int((1 - t) * r * -0.45)
        draw.ellipse((cx - i + off, cy - i + off, cx + i + off, cy + i + off), fill=c + (255,))


def make_panel() -> Image.Image:
    s, m = PANEL_SIZE, PANEL_MARGIN
    noise = hammered(TILE, 11)
    img = Image.new("RGBA", (s, s))
    px = img.load()
    band = 15  # the iron frame's width
    for y in range(s):
        for x in range(s):
            d = min(x, y, s - 1 - x, s - 1 - y)
            if d == 0:
                px[x, y] = (6, 5, 4, 255)
            elif d < band:
                # Bevel: the top and left faces catch the light, the bottom and right fall in shadow.
                tone = 0.08 if lit_face(x, y, s, s) else -0.42
                if d <= 2 or d >= band - 2:
                    tone -= 0.25  # dark seams at both sides of the band
                c = textured(shade(GUNMETAL, tone), noise, x, y, TILE, m, 0.28)
                px[x, y] = c + (255,)
            elif d == band:
                px[x, y] = shade(GOLD, -0.1) + (255,)
            elif d == band + 1:
                px[x, y] = shade(GOLD, -0.55) + (255,)
            else:
                c = textured(CHARCOAL, noise, x, y, TILE, m, 0.1)
                px[x, y] = c + (240,)
    draw = ImageDraw.Draw(img)
    for cx, cy in ((7, 7), (s - 8, 7), (7, s - 8), (s - 8, s - 8)):
        rivet(draw, cx, cy, 5)
    return img


def make_button(state: str) -> Image.Image:
    w, h = BUTTON_W, BUTTON_H
    noise = hammered(32, 23)
    rim = {"normal": BRONZE, "hover": EMBER, "pressed": shade(BRONZE, -0.2), "disabled": (60, 54, 48)}[state]
    face = {"normal": (52, 48, 45), "hover": (66, 52, 42), "pressed": (34, 31, 29), "disabled": (36, 34, 32)}[state]
    sunk = state == "pressed"
    img = Image.new("RGBA", (w, h))
    px = img.load()
    for y in range(h):
        for x in range(w):
            d = min(x, y, w - 1 - x, h - 1 - y)
            top_left = lit_face(x, y, w, h)
            if d == 0:
                c = (8, 6, 5)
            elif d <= 2:
                c = shade(rim, (0.3 if top_left else -0.35) * (-1 if sunk else 1))
            elif d == 3:
                c = shade(rim, -0.6)
            else:
                # The face is lit from above: a little lighter at the top, darker at the bottom.
                v = (0.5 - y / (h - 1)) * (0.22 if not sunk else -0.15)
                c = textured(shade(face, v), noise, x, y, 32, 0, 0.12)
            px[x, y] = c + ((200,) if state == "disabled" else (255,))
    if state == "hover":
        # A warm glow just inside the rim.
        glow = Image.new("L", (w, h), 0)
        ImageDraw.Draw(glow).rectangle((4, 4, w - 5, h - 5), outline=255, width=3)
        glow = glow.filter(ImageFilter.GaussianBlur(2.5))
        ember = Image.new("RGBA", (w, h), EMBER + (0,))
        ember.putalpha(glow.point(lambda v: int(v * 0.55)))
        img = Image.alpha_composite(img, ember)
    return img


def make_vignette() -> Image.Image:
    size = 256
    mask = Image.new("L", (size, size), 255)  # fully dark outside the largest ellipse (the corners)
    draw = ImageDraw.Draw(mask)
    for i in range(size // 2, 0, -1):
        t = i / (size / 2)
        draw.ellipse((size / 2 - i * 1.25, size / 2 - i, size / 2 + i * 1.25, size / 2 + i), fill=int(255 * min(1, t ** 2.2)))
    mask = mask.filter(ImageFilter.GaussianBlur(6))
    img = Image.new("RGBA", (size, size), (0, 0, 0, 255))
    img.putalpha(mask.point(lambda v: int(v * 0.85)))
    return img


def make_icon() -> Image.Image:
    logo = Image.open(LOGO).convert("RGBA")
    # The crest medallion above the title (2048x768 logo): a circle about 190 px across, centered near (1024, 100).
    crest = logo.crop((924, 0, 1124, 200))
    round_mask = Image.new("L", crest.size, 0)
    ImageDraw.Draw(round_mask).ellipse((4, 4, 196, 196), fill=255)
    crest.putalpha(ImageChops.multiply(crest.getchannel("A"), round_mask))
    return crest.resize((256, 256), Image.LANCZOS)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    make_panel().save(OUT / "panel.png")
    for state in ("normal", "hover", "pressed", "disabled"):
        make_button(state).save(OUT / f"button_{state}.png")
    make_vignette().save(OUT / "vignette.png")
    make_icon().save(OUT / "icon.png")
    logo = Image.open(LOGO)
    logo.save(OUT / "logo.png")
    print("wrote", sorted(p.name for p in OUT.glob("*.png")))


if __name__ == "__main__":
    main()
