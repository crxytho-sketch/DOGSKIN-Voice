"""Generate the original DOGSKIN pixel-art logo in every size the apps and addon need."""
import sys
from PIL import Image, ImageDraw

DOG = [
    "................",
    ".OO..........OO.",
    ".ODO........ODO.",
    ".ODDO......ODDO.",
    ".OOOOOOOOOOOOOO.",
    "OOOOOOOOOOOOOOOO",
    "OOOWKOOOOOOWKOOO",
    "OOOKKOOOOOOKKOOO",
    "OOOOOOWWWWOOOOOO",
    "OOOOOWWWWWWOOOOO",
    ".OOOWWWKKWWWOOO.",
    ".OOWWWWKKWWWWOO.",
    "..OWWWKWWKWWWO..",
    "...WWWWPPWWWW...",
    "....WWWWWWWW....",
    "................",
]
COLORS = {
    "O": (245, 140, 40, 255),   # orange fur
    "D": (178, 84, 20, 255),    # inner ear
    "W": (255, 240, 220, 255),  # cream
    "K": (24, 20, 22, 255),     # eyes / nose
    "P": (240, 96, 120, 255),   # tongue
}
BG_TOP = (34, 30, 44)
BG_BOTTOM = (16, 14, 22)
RING = (245, 140, 40)


def dog_sprite(px: int) -> Image.Image:
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    for y, row in enumerate(DOG):
        for x, c in enumerate(row):
            if c in COLORS:
                img.putpixel((x, y), COLORS[c])
    return img.resize((px, px), Image.NEAREST)


def gradient(size: int) -> Image.Image:
    g = Image.new("RGBA", (size, size))
    d = ImageDraw.Draw(g)
    for y in range(size):
        t = y / max(1, size - 1)
        col = tuple(int(BG_TOP[i] + (BG_BOTTOM[i] - BG_TOP[i]) * t) for i in range(3)) + (255,)
        d.line([(0, y), (size, y)], fill=col)
    return g


def icon(size: int, rounded: bool, transparent_bg: bool = False) -> Image.Image:
    S = 1024
    canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    if not transparent_bg:
        bg = gradient(S)
        mask = Image.new("L", (S, S), 0)
        md = ImageDraw.Draw(mask)
        if rounded:
            md.rounded_rectangle([0, 0, S - 1, S - 1], radius=220, fill=255)
        else:
            md.rectangle([0, 0, S, S], fill=255)
        canvas.paste(bg, (0, 0), mask)
        # accent ring
        ring = ImageDraw.Draw(canvas)
        inset = 70
        if rounded:
            ring.rounded_rectangle([inset, inset, S - inset, S - inset], radius=170, outline=RING + (255,), width=18)
    sprite_px = 16 * 40  # 640px
    sprite = dog_sprite(sprite_px)
    off = (S - sprite_px) // 2
    canvas.alpha_composite(sprite, (off, off + 10))
    return canvas.resize((size, size), Image.LANCZOS if size < S else Image.NEAREST)


if __name__ == "__main__":
    out = sys.argv[1]
    icon(1024, True).save(f"{out}/dogskin-icon-rounded.png")
    icon(1024, False).save(f"{out}/dogskin-icon-square.png")
    icon(1024, True, transparent_bg=True).save(f"{out}/dogskin-dog.png")
    print("ok")
