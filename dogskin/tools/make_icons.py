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


# ---------------------------------------------------------------- DOGSKIN art (dogskin/brand/icons, 32x32)
BRAND = Path(__file__).resolve().parents[1] / "brand" / "icons"


def art(name):
    return Image.open(BRAND / f"{name}.png").convert("RGBA").resize((32, 32), Image.NEAREST)


def red_x():
    """The red cross from mic_muted.png, on its own."""
    src = art("mic_muted")
    out = Image.new("RGBA", src.size, (0, 0, 0, 0))
    for x in range(src.width):
        for y in range(src.height):
            r, g, b, a = src.getpixel((x, y))
            if a and r > g + 40 and r > b + 40:
                out.putpixel((x, y), (r, g, b, a))
    return out


def dim(im, k=0.55):
    out = im.copy()
    px = out.load()
    for x in range(out.width):
        for y in range(out.height):
            r, g, b, a = px[x, y]
            grey = (r + g + b) // 3
            px[x, y] = (int(r * k + grey * (1 - k)), int(g * k + grey * (1 - k)), int(b * k + grey * (1 - k)), a)
    return out


def ui_set():
    up = lambda im: im.resize((32, 32), Image.NEAREST)
    legacy = icons()
    s = dict(
        muted=art("mic_muted"), on=art("mic_on"), world=art("mic_world"), group=art("mic_group"),
        hear_on=art("hear_on"), deaf=art("hear_off"), group_menu=art("group_menu"),
        talk=art("speaker_talk"), idle=art("speaker_idle"), offline=up(legacy["offline"]),
    )
    g_off = dim(s["group"])
    g_off.alpha_composite(red_x())
    s["group_off"] = g_off
    return s


# glyph code points (U+F0xx) -> icon names (32px cells, 512x512 sheet)
GLYPHS = {
    0x05: "idle",       # name tag: linked, not talking
    0x06: "talk",       # name tag / list: talking nearby
    0x07: "offline",    # name tag: app not linked
    0x08: "muted",      # name tag: mic off
    0x09: "group",      # list: talking in group
    0x0A: "world",      # list: talking to the whole world
    0x0B: "deaf",       # name tag: deafened by an admin
    0x20: "on",         # item name: mic
    0x21: "group",      # item name: group mic
    0x22: "group_menu", # item name: group settings
}


def hud_textures(s):
    """HUD icon above the hotbar: [mic mode][speaker], 64x32."""
    out = {}
    for mode in ("on", "world", "group"):
        for talk in ("talk", "idle"):
            im = Image.new("RGBA", (64, 32), (0, 0, 0, 0))
            im.alpha_composite(s[mode], (0, 0))
            im.alpha_composite(s[talk], (32, 0))
            out[f"{mode}_{talk}"] = im
    for single in ("muted", "offline", "deaf"):
        im = Image.new("RGBA", (64, 32), (0, 0, 0, 0))
        im.alpha_composite(s[single], (16, 0))
        out[single] = im
    return out


def main(rp: Path):
    s = ui_set()
    old = rp / "font/glyph_F0.png"
    sheet = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    if old.exists():
        prev = Image.open(old).convert("RGBA")
        if prev.size == (256, 256):
            prev = prev.resize((512, 512), Image.NEAREST)
        sheet.alpha_composite(prev.resize((512, 512), Image.NEAREST))
    for code, name in GLYPHS.items():
        col, row = code % 16, code // 16
        sheet.paste((0, 0, 0, 0), (col * 32, row * 32, col * 32 + 32, row * 32 + 32))
        sheet.alpha_composite(s[name], (col * 32, row * 32))
    sheet.save(old)

    ui = rp / "textures/ui/dogskin"
    ui.mkdir(parents=True, exist_ok=True)
    for f in ui.glob("*.png"):
        f.unlink()
    for name, im in hud_textures(s).items():
        im.save(ui / f"{name}.png")

    items_dir = rp / "textures/items"
    items_dir.mkdir(parents=True, exist_ok=True)
    s["on"].save(items_dir / "dogskin_mic_on.png")
    s["muted"].save(items_dir / "dogskin_mic_off.png")
    s["group"].save(items_dir / "dogskin_mic_group.png")
    s["group_off"].save(items_dir / "dogskin_mic_group_off.png")
    s["group_menu"].save(items_dir / "dogskin_group_menu.png")

    (rp / "textures/particle").mkdir(parents=True, exist_ok=True)
    ring = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    for x in range(16):
        for y in range(16):
            d = ((x - 7.5) ** 2 + (y - 7.5) ** 2) ** 0.5
            a = 255 if d < 6 else max(0, int(255 * (8 - d) / 2)) if d < 8 else 0
            ring.putpixel((x, y), (255, 255, 255, a))
    ring.save(rp / "textures/particle/dogskin_ring.png")

    preview = Image.new("RGBA", (64 * 6 + 70, 32 * 6), (60, 60, 60, 255))
    for k, (name, im) in enumerate(hud_textures(s).items()):
        preview.alpha_composite(im, ((k % 6) * 70, (k // 6) * 40))
    for k, name in enumerate(["on", "muted", "group", "group_off", "group_menu", "talk", "idle", "deaf"]):
        preview.alpha_composite(s[name], (k * 40, 100))
    preview.save("/tmp/dogskin_icons_preview.png")
    print("icons written")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
