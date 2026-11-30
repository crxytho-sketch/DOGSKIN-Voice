"""Draw the DOGSKIN voice icons (original pixel art) for the Bedrock addon.

Outputs into the Basic resource pack:
  font/glyph_F0.png             name-tag / speaker-list / item-name glyphs (U+F005..)
  textures/ui/dogskin/*.png     HUD mic status icons (32x32)
  textures/items/*.png          item textures
  textures/particle/dogskin_ring.png
"""
import sys
from pathlib import Path
from PIL import Image

K = (20, 20, 24, 255)      # outline
W = (245, 245, 245, 255)   # white
G = (150, 150, 158, 255)   # grey
D = (90, 90, 98, 255)      # dark grey
R = (235, 60, 50, 255)     # red
O = (245, 140, 40, 255)    # DOGSKIN orange
C = (80, 200, 255, 255)    # cyan (group)
N = (110, 225, 90, 255)    # green (world / on)

MIC = [
    "......KKKK......",
    ".....KWWWWK.....",
    ".....KWWWWK.....",
    ".....KWWWWK.....",
    ".....KWWWWK.....",
    "...K.KWWWWK.K...",
    "...K.KWWWWK.K...",
    "...KK.KKKK.KK...",
    "....KK....KK....",
    ".....KKKKKK.....",
    ".......KK.......",
    ".......KK.......",
    ".....KKKKKK.....",
    "................",
    "................",
    "................",
]
SPEAKER = [
    "................",
    "......K.........",
    ".....KK.....W...",
    "....KWK..W...W..",
    "KKKKWWK...W..W..",
    "KWWWWWK.W.W...W.",
    "KWWWWWK.W..W..W.",
    "KWWWWWK.W..W..W.",
    "KWWWWWK.W.W...W.",
    "KKKKWWK...W..W..",
    "....KWK..W...W..",
    ".....KK.....W...",
    "......K.........",
    "................",
    "................",
    "................",
]
PLUG = [
    "................",
    ".....K....K.....",
    ".....K....K.....",
    "....KKKKKKKK....",
    "....KWWWWWWK....",
    "....KWWWWWWK....",
    ".....KWWWWK.....",
    "......KWWK......",
    ".......KK.......",
    ".......KK.......",
    ".......KK.......",
    "................",
    "................",
    "................",
    "................",
    "................",
]


def sprite(rows, recolor=None):
    im = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    pal = {"K": K, "W": W}
    if recolor:
        pal.update(recolor)
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch in pal:
                im.putpixel((x, y), pal[ch])
    return im


def slash(im, color=R):
    for i in range(13):
        x, y = 2 + i, 13 - i
        for dx in (0, 1):
            if 0 <= x + dx < 16:
                im.putpixel((x + dx, y), color)
    return im


def waves(im, color):
    for p in [(13, 3), (14, 4), (14, 5), (14, 6), (13, 7), (2, 3), (1, 4), (1, 5), (1, 6), (2, 7)]:
        im.putpixel(p, color)
    return im


def badge(im, color):
    for x in range(11, 16):
        for y in range(11, 16):
            if (x - 13) ** 2 + (y - 13) ** 2 <= 5:
                im.putpixel((x, y), color)
    return im


def icons():
    mic_talk = waves(sprite(MIC), O)
    mic_idle = sprite(MIC, {"W": G})
    mic_muted = slash(sprite(MIC, {"W": D}))
    offline = slash(sprite(PLUG, {"W": G}))
    spk = sprite(SPEAKER)
    spk_group = sprite(SPEAKER, {"W": C})
    spk_world = sprite(SPEAKER, {"W": N})
    talk_group = badge(waves(sprite(MIC, {"W": C}), C), C)
    talk_world = badge(waves(sprite(MIC, {"W": N}), N), N)
    return dict(mic_talk=mic_talk, mic_idle=mic_idle, mic_muted=mic_muted, offline=offline,
                spk=spk, spk_group=spk_group, spk_world=spk_world,
                talk_group=talk_group, talk_world=talk_world)


def items():
    base = sprite(MIC)
    mic = waves(base.copy(), O)
    for p in [(12, 0), (13, 0), (12, 1), (13, 1)]:
        mic.putpixel(p, N)
    group_mic = badge(waves(sprite(MIC, {"W": C}), C), C)
    mic_off = slash(sprite(MIC, {"W": G}))
    group_off = slash(badge(sprite(MIC, {"W": G}), C))
    menu = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    # clipboard with three heads = group menu
    for x in range(3, 13):
        for y in range(2, 15):
            menu.putpixel((x, y), K if x in (3, 12) or y in (2, 14) else (230, 210, 170, 255))
    for x in range(6, 10):
        menu.putpixel((x, 1), K)
        menu.putpixel((x, 2), D)
    for i, (hx, hy) in enumerate([(6, 5), (9, 8), (6, 11)]):
        col = [O, C, N][i]
        for dx in (0, 1):
            for dy in (0, 1):
                menu.putpixel((hx + dx - 1, hy + dy - 1), col)
        for x in range(hx + 1, 11):
            menu.putpixel((x, hy), D)
    return dict(mic=mic, group_mic=group_mic, group_menu=menu, mic_off=mic_off, group_off=group_off)


# glyph code points (U+F0xx) -> sprite names
GLYPHS = {
    0x05: "mic_idle",     # name tag: linked, silent
    0x06: "spk",          # name tag / list: talking nearby
    0x07: "offline",      # name tag: app not linked
    0x08: "mic_muted",    # name tag: mic off
    0x09: "spk_group",    # list: talking in group
    0x0A: "spk_world",    # name tag / list: talking to the whole world
    0x20: "item:mic",
    0x21: "item:group_mic",
    0x22: "item:group_menu",
}

HUD = ["mic_talk", "mic_idle", "mic_muted", "offline", "talk_group", "talk_world"]


def main(rp: Path):
    ic, it = icons(), items()
    sheet = Image.open(rp / "font/glyph_F0.png").convert("RGBA") if (rp / "font/glyph_F0.png").exists() \
        else Image.new("RGBA", (256, 256), (0, 0, 0, 0))
    for code, name in GLYPHS.items():
        img = it[name[5:]] if name.startswith("item:") else ic[name]
        col, row = code % 16, code // 16
        sheet.paste((0, 0, 0, 0), (col * 16, row * 16, col * 16 + 16, row * 16 + 16))
        sheet.alpha_composite(img, (col * 16, row * 16))
    sheet.save(rp / "font/glyph_F0.png")

    (rp / "textures/ui/dogskin").mkdir(parents=True, exist_ok=True)
    for name in HUD:
        ic[name].resize((32, 32), Image.NEAREST).save(rp / f"textures/ui/dogskin/{name}.png")

    (rp / "textures/items").mkdir(parents=True, exist_ok=True)
    it["mic"].save(rp / "textures/items/dogskin_mic_on.png")
    it["mic_off"].save(rp / "textures/items/dogskin_mic_off.png")
    it["group_mic"].save(rp / "textures/items/dogskin_mic_group.png")
    it["group_off"].save(rp / "textures/items/dogskin_mic_group_off.png")
    it["group_menu"].save(rp / "textures/items/dogskin_group_menu.png")

    (rp / "textures/particle").mkdir(parents=True, exist_ok=True)
    ring = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    for x in range(16):
        for y in range(16):
            d = ((x - 7.5) ** 2 + (y - 7.5) ** 2) ** 0.5
            a = 255 if d < 6 else max(0, int(255 * (8 - d) / 2)) if d < 8 else 0
            ring.putpixel((x, y), (255, 255, 255, a))
    ring.save(rp / "textures/particle/dogskin_ring.png")

    preview = Image.new("RGBA", (16 * 15 * 4, 16 * 4), (40, 34, 52, 255))
    for i, img in enumerate(list(ic.values()) + list(it.values())):
        preview.alpha_composite(img.resize((64, 64), Image.NEAREST), (i * 64, 0))
    preview.save("/tmp/dogskin_icons_preview.png")
    print("icons written")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
