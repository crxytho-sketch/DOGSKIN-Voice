#!/usr/bin/env python3
"""Package the DOGSKIN Bedrock addon into ready-to-import .mcaddon files.

Usage: python3 package_addon.py <DOGSKIN.Addon dir> <output dir>

Creates:
  DOGSKIN-Voice-Server.mcaddon  Basic + Server Link (HTTP)   -> Bedrock Dedicated Server / VPS
  DOGSKIN-Voice-World.mcaddon   Basic + Server Link (WSS)    -> singleplayer / LAN worlds (/wsserver)
  DOGSKIN-BDS-Kit.zip           extract over a BDS folder (packs + world json + permissions.json)
"""
import sys
import zipfile
from pathlib import Path

SKIP_SUFFIXES = (".d.ts", ".tsbuildinfo")

BUNDLES = {
    "DOGSKIN-Voice-Server.mcaddon": [("Basic", "DOGSKIN_Basic"), ("Core.McHttp", "DOGSKIN_ServerLink_HTTP")],
    "DOGSKIN-Voice-World.mcaddon": [("Basic", "DOGSKIN_Basic"), ("Core.McWss", "DOGSKIN_ServerLink_WSS")],
}


def add_pack(zf: zipfile.ZipFile, src: Path, arc_root: str):
    for f in sorted(src.rglob("*")):
        if f.is_file() and not f.name.endswith(SKIP_SUFFIXES):
            zf.write(f, f"{arc_root}/{f.relative_to(src).as_posix()}")


def main(addon: Path, out: Path):
    out.mkdir(parents=True, exist_ok=True)
    for name, parts in BUNDLES.items():
        with zipfile.ZipFile(out / name, "w", zipfile.ZIP_DEFLATED) as zf:
            for proj, label in parts:
                for kind in ("BP", "RP"):
                    pack = addon / proj / "packs" / kind
                    if pack.exists():
                        add_pack(zf, pack, f"{label}_{kind}")
        print(f"built {out / name}")

    # Ready-to-extract kit for Bedrock Dedicated Server
    bds = Path(__file__).resolve().parent.parent / "bds"
    readme = Path(__file__).resolve().parent.parent / "server-README.txt"
    kit = out / "DOGSKIN-BDS-Kit.zip"
    with zipfile.ZipFile(kit, "w", zipfile.ZIP_DEFLATED) as zf:
        for proj, label in BUNDLES["DOGSKIN-Voice-Server.mcaddon"]:
            add_pack(zf, addon / proj / "packs" / "BP", f"behavior_packs/{label}_BP")
            add_pack(zf, addon / proj / "packs" / "RP", f"resource_packs/{label}_RP")
        zf.write(bds / "world_behavior_packs.json", "worlds/YOUR_WORLD/world_behavior_packs.json")
        zf.write(bds / "world_resource_packs.json", "worlds/YOUR_WORLD/world_resource_packs.json")
        zf.write(bds / "permissions.json", "config/default/permissions.json")
        zf.write(readme, "DOGSKIN-README-TH.txt")
    print(f"built {kit}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(2)
    main(Path(sys.argv[1]), Path(sys.argv[2]))
