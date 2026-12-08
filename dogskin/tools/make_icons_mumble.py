"""DOGSKIN Voice - Mumble add-on: art added in 2.2.

    python3 dogskin/tools/make_icons_mumble.py DOGSKIN.Addon/Mumble/packs/RP DOGSKIN.Addon/MumbleStyle/packs/RP

  - textures/ui/dogskin/none.png        empty HUD icon (player hid the mic icon)
  - textures/particle/dogskin_spk_*.png floating speakers (talking nearby / world / group), from dogskin/brand/icons
  - textures/ui/dogskin/menu/*.png      menu button icons, dark + "_w" white ones for green / red buttons
                                        (needs rsvg-convert)
  - (Menu Style pack) textures/ui/dogskin/form/*.png   DOGSKIN menu frame, title bar, green / red
                                        button fill, close button (nine-slice, with the .json next to each)
Mic item textures and status icons are the original ones (dogskin/tools/make_icons.py), not touched here.
Original art; GPL-3.0 like the rest of DOGSKIN.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

BRAND = Path(__file__).resolve().parents[1] / "brand" / "icons"

ICONS = {
    "range": '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/>',
    "world": '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    "volume": '<path d="M4 10v4h4l5 4V6L8 10H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
    "display": '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    "palette": '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-1-2 0-3 4 0 5-2a9 9 0 0 0-7-11z"/>'
               '<circle cx="8" cy="10" r="1"/><circle cx="12" cy="7" r="1"/><circle cx="16" cy="10" r="1"/>',
    "reset": '<path d="M4 12a8 8 0 1 0 3-6.2M4 4v5h5"/>',
    "info": '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    "slider": '<path d="M4 12h16"/><circle cx="14" cy="12" r="3"/>',
    "back": '<path d="M15 5l-7 7 7 7"/>',
    "person": '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
    "group": '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/>'
             '<path d="M3 20c.8-3.5 3-5 6-5s5.2 1.5 6 5M15 15c2.8 0 5 1.4 5.8 4.5"/>',
    "plus": '<path d="M12 5v14M5 12h14"/>',
    "minus": '<path d="M5 12h14"/>',
    "star": '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    "trash": '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    "leave": '<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10"/>',
}
WHITE = ["volume", "plus", "trash", "leave"]  # icons that sit on green / red buttons

# DOGSKIN menu colours (from the design)
EDGE = (30, 30, 31, 255)        # #1E1E1F borders
FRAME = (72, 73, 74, 255)       # #48494A window
DARK = (49, 50, 51, 255)        # #313233 title bar / info box
GREEN = (60, 133, 39, 255)      # #3C8527
GREEN_HI = (76, 160, 51, 255)
GREEN_LO = (42, 100, 28, 255)
RED = (195, 54, 54, 255)        # #C33636
RED_HI = (220, 72, 72, 255)
RED_LO = (140, 36, 36, 255)


def svg_png(body, stroke, dest: Path):
    """Exactly like the DOGSKIN menu drawing: 24 x 24 box, 2 wide lines, no outline."""
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="none" '
           f'stroke="{stroke}" stroke-width="2">{body}</svg>')
    with tempfile.NamedTemporaryFile("w", suffix=".svg", delete=False, encoding="utf-8") as f:
        f.write(svg)
    subprocess.run(["rsvg-convert", "-w", "64", "-h", "64", "-o", str(dest), f.name], check=True)
    Path(f.name).unlink()


def menu_icons(dest: Path):
    dest.mkdir(parents=True, exist_ok=True)
    for old in dest.glob("*.png"):
        old.unlink()
    for name, body in ICONS.items():
        svg_png(body, "#1E1E1F", dest / f"{name}.png")  # dark, on the light DOGSKIN buttons
    for name in WHITE:
        svg_png(ICONS[name], "#FFFFFF", dest / f"{name}_w.png")  # white, on the green / red buttons


def nineslice(dest: Path, name, size, draw, slices):
    im = Image.new("RGBA", size, (0, 0, 0, 0))
    draw(ImageDraw.Draw(im), size)
    im.save(dest / f"{name}.png")
    (dest / f"{name}.json").write_text(json.dumps({"nineslice_size": slices, "base_size": list(size)}) + "\n")


def boxed(fill, border=2, bottom=None):
    def draw(d, size):
        w, h = size
        d.rectangle([0, 0, w - 1, h - 1], fill=EDGE)
        d.rectangle([border, border, w - 1 - border, h - 1 - border], fill=fill)
        if bottom:
            d.rectangle([border, h - 1 - border - 2, w - 1 - border, h - 1 - border], fill=bottom)
    return draw


def flat(fill, bottom=None):
    def draw(d, size):
        w, h = size
        d.rectangle([0, 0, w - 1, h - 1], fill=fill)
        if bottom:
            d.rectangle([0, h - 3, w - 1, h - 1], fill=bottom)
    return draw


def close_icon(dest: Path, name, fill):
    s = 18 * 4
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, s - 1, s - 1], fill=EDGE)
    d.rectangle([8, 8, s - 9, s - 9], fill=fill)
    for a, b in (((22, 22), (s - 23, s - 23)), ((s - 23, 22), (22, s - 23))):
        d.line([a, b], fill=(255, 255, 255, 255), width=9)
    im.resize((18, 18), Image.LANCZOS).save(dest / f"{name}.png")


def form_textures(dest: Path):
    dest.mkdir(parents=True, exist_ok=True)
    nineslice(dest, "frame", (16, 16), boxed(FRAME), [3, 3, 3, 3])
    nineslice(dest, "titlebar", (16, 16), flat(DARK, EDGE), [1, 1, 1, 3])
    # green / red fill laid over the game's light button (it keeps its own border)
    nineslice(dest, "btn_green", (16, 16), flat(GREEN, GREEN_LO), [1, 1, 1, 3])
    nineslice(dest, "btn_red", (16, 16), flat(RED, RED_LO), [1, 1, 1, 3])
    close_icon(dest, "close", RED)
    close_icon(dest, "close_hover", RED_HI)
    close_icon(dest, "close_pressed", RED_LO)


def main(rp: Path, style: Path):
    ui = rp / "textures/ui/dogskin"
    Image.new("RGBA", (64, 32), (0, 0, 0, 0)).save(ui / "none.png")

    part = rp / "textures/particle"
    Image.open(BRAND / "speaker_talk.png").convert("RGBA").save(part / "dogskin_spk_talk.png")
    Image.open(BRAND / "mic_world.png").convert("RGBA").save(part / "dogskin_spk_world.png")
    Image.open(BRAND / "mic_group.png").convert("RGBA").save(part / "dogskin_spk_group.png")

    menu_icons(ui / "menu")
    form_textures(style / "textures/ui/dogskin/form")
    print("art written")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
