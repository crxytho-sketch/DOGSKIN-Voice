#!/usr/bin/env python3
"""
DOGSKIN rebrand script.

Turns a clean checkout of VoiceCraft (GPL-3.0, https://github.com/AvionBlock/VoiceCraft)
and VoiceCraft.Addon into DOGSKIN Voice. Only user-facing branding changes:
names, icons, app IDs, texts. Internal namespaces and the network protocol are kept,
so DOGSKIN stays compatible with upstream updates.

Usage:
    python3 rebrand.py <voice-repo-dir> <addon-repo-dir> <brand-dir>

Every edit checks that its target text exists, so when upstream changes a file the
script stops and tells you which edit needs updating instead of silently skipping it.
"""
import json
import re
import sys
import uuid
from pathlib import Path

from PIL import Image

BRAND = "DOGSKIN"
APP_NAME = "DOGSKIN Voice"
APP_ID = "com.dogskin.voice"
URL_SCHEME = "dogskin"
# Replaced by the GitHub workflow with the real repository URL at build time.
REPO_PLACEHOLDER = "https://github.com/DOGSKIN_REPO"


def fail(msg):
    print(f"[rebrand] ERROR: {msg}")
    sys.exit(1)


def edit(path: Path, old: str, new: str, count: int | None = None):
    text = path.read_text(encoding="utf-8-sig")
    if new in text:
        return  # already applied
    if old not in text:
        fail(f"'{old[:60]}' not found in {path}")
    text = text.replace(old, new) if count is None else text.replace(old, new, count)
    path.write_text(text, encoding="utf-8")


def regex(path: Path, pattern: str, repl: str):
    text = path.read_text(encoding="utf-8-sig")
    new, n = re.subn(pattern, repl, text)
    if n == 0 and repl.replace("\\1", "") not in text:
        fail(f"pattern {pattern} not found in {path}")
    path.write_text(new, encoding="utf-8")


# ---------------------------------------------------------------- images
def save_icon(src: Image.Image, dest: Path, size: tuple[int, int], opaque=False):
    img = src.resize(size, Image.LANCZOS)
    if opaque:
        bg = Image.new("RGB", size, (16, 14, 22))
        bg.paste(img, (0, 0), img)
        img = bg
    img.save(dest)


def rebrand_images(voice: Path, addon: Path, brand: Path):
    rounded = Image.open(brand / "dogskin-icon-rounded.png").convert("RGBA")
    square = Image.open(brand / "dogskin-icon-square.png").convert("RGBA")
    client = voice / "VoiceCraft.Client"

    save_icon(rounded, client / "VoiceCraft.Client.Android/Icon.png", (1024, 1024))
    save_icon(rounded, client / "VoiceCraft.Client/Assets/vc.png", (1024, 1024))

    ios = client / "VoiceCraft.Client.iOS/Resources"
    for f in list((ios / "Assets.xcassets/AppIcon.appiconset").glob("*.png")) + list((ios / "Icons").glob("*.png")):
        size = Image.open(f).size
        save_icon(square, f, size, opaque=True)  # iOS app icons must not have transparency

    rounded.resize((1024, 1024)).save(
        client / "VoiceCraft.Client.MacOS/Resources/AppIcon.icns", format="ICNS")
    rounded.save(client / "VoiceCraft.Client.Windows/dogskin.ico",
                 sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

    for f in addon.glob("*/packs/*/pack_icon.png"):
        save_icon(rounded, f, (256, 256))


# ---------------------------------------------------------------- client + server
def rebrand_voice(voice: Path):
    client = voice / "VoiceCraft.Client"

    # Android
    edit(client / "VoiceCraft.Client.Android/Properties/AndroidManifest.xml",
         'android:label="VoiceCraft"', f'android:label="{APP_NAME}"')
    edit(client / "VoiceCraft.Client.Android/VoiceCraft.Client.Android.csproj",
         "<ApplicationId>chat.voicecraft.client</ApplicationId>",
         f"<ApplicationId>{APP_ID}</ApplicationId>\n        <ApplicationTitle>{APP_NAME}</ApplicationTitle>")
    main_activity = client / "VoiceCraft.Client.Android/MainActivity.cs"
    edit(main_activity, 'Label = "VoiceCraft"', f'Label = "{APP_NAME}"')
    edit(main_activity, 'DataScheme = "voicecraft"', f'DataScheme = "{URL_SCHEME}"')

    # iOS
    plist = client / "VoiceCraft.Client.iOS/Info.plist"
    edit(plist, "<string>VoiceCraft</string>", f"<string>{APP_NAME}</string>")
    edit(plist, "<string>chat.voicecraft.client</string>", f"<string>{APP_ID}</string>")
    edit(plist, "VoiceCraft needs microphone access for voice chat.",
         f"{APP_NAME} ต้องใช้ไมโครโฟนเพื่อคุยด้วยเสียงในเกม (needs microphone access for voice chat).")
    edit(plist, "VoiceCraft connects to VoiceCraft servers you choose",
         f"{APP_NAME} connects to the voice servers you choose")
    ios_proj = client / "VoiceCraft.Client.iOS/VoiceCraft.Client.iOS.csproj"
    edit(ios_proj, "<ApplicationTitle>VoiceCraft</ApplicationTitle>", f"<ApplicationTitle>{APP_NAME}</ApplicationTitle>")
    edit(ios_proj, "<ApplicationId>chat.voicecraft.client</ApplicationId>", f"<ApplicationId>{APP_ID}</ApplicationId>")
    xib = client / "VoiceCraft.Client.iOS/Resources/LaunchScreen.xib"
    edit(xib, 'text="Copyright © 2026 VoiceCraft"', f'text="{BRAND} · based on VoiceCraft (GPL-3.0)"')
    edit(xib, 'text="VoiceCraft"', f'text="{APP_NAME}"')

    # macOS
    mplist = client / "VoiceCraft.Client.MacOS/Info.plist"
    edit(mplist, "<string>VoiceCraft</string>", f"<string>{APP_NAME}</string>")
    edit(mplist, "<string>chat.voicecraft.client</string>", f"<string>{APP_ID}</string>")
    edit(mplist, "VoiceCraft needs microphone access for voice chat.",
         f"{APP_NAME} needs microphone access for voice chat.")
    mproj = client / "VoiceCraft.Client.MacOS/VoiceCraft.Client.MacOS.csproj"
    edit(mproj, "<AssemblyName>VoiceCraft</AssemblyName>", f"<AssemblyName>{BRAND}</AssemblyName>")
    edit(mproj, "<ApplicationTitle>VoiceCraft</ApplicationTitle>", f"<ApplicationTitle>{APP_NAME}</ApplicationTitle>")
    edit(mproj, "<ApplicationId>chat.voicecraft.client</ApplicationId>", f"<ApplicationId>{APP_ID}</ApplicationId>")

    # Windows
    wproj = client / "VoiceCraft.Client.Windows/VoiceCraft.Client.Windows.csproj"
    edit(wproj, "<ApplicationManifest>app.manifest</ApplicationManifest>",
         f"<ApplicationManifest>app.manifest</ApplicationManifest>\n        <ApplicationIcon>dogskin.ico</ApplicationIcon>\n        <Product>{APP_NAME}</Product>")
    boot = client / "VoiceCraft.Client.Windows/VcRuntimeBootstrapper.cs"
    edit(boot, 'private const string Title = "VoiceCraft";', f'private const string Title = "{APP_NAME}";')
    edit(boot, '$"VoiceCraft requires the Microsoft', f'$"{APP_NAME} requires the Microsoft')
    edit(boot, "then launch VoiceCraft again.", f"then launch {APP_NAME} again.")
    edit(boot, "or No to close VoiceCraft.", f"or No to close {APP_NAME}.")
    edit(boot, '"VoiceCraft could not start the Visual C++', f'"{APP_NAME} could not start the Visual C++')

    # Shared UI
    edit(client / "VoiceCraft.Client/Views/MainWindow.axaml", 'Title="VoiceCraft"', f'Title="{APP_NAME}"')

    # Constants: own settings folder (so it never clashes with an installed VoiceCraft) + links
    const = voice / "VoiceCraft.Core/Constants.cs"
    edit(const, 'ApplicationDirectory = "voicecraft";', 'ApplicationDirectory = "dogskin";')
    edit(const, 'SourceButton = "VoiceCraft";', f'SourceButton = "{BRAND} Source";')
    edit(const, 'SourceButtonUrl = "https://gitlab.avion.team/voicecraft/VoiceCraft";',
         f'SourceButtonUrl = "{REPO_PLACEHOLDER}";')
    edit(const, 'LargeImageText = "VoiceCraft";', f'LargeImageText = "{APP_NAME}";')

    # Locales: brand name in values only (keys stay the same).
    # Telemetry texts are left naming VoiceCraft, because that data goes to the VoiceCraft team.
    value_re = re.compile(r'^(\s*"[^"]+":\s*")(.*)(",?\s*)$')
    for loc in (voice / "VoiceCraft.Core/Locales").glob("*/*.json"):
        out, in_telemetry = [], False
        for line in loc.read_text(encoding="utf-8-sig").splitlines():
            if '"TelemetryConsent"' in line:
                in_telemetry = True
            elif in_telemetry and line.strip().startswith("}"):
                in_telemetry = False
            m = value_re.match(line)
            if m and "VoiceCraft" in m.group(2) and not in_telemetry:
                line = m.group(1) + m.group(2).replace("VoiceCraft", BRAND) + m.group(3)
            out.append(line)
        loc.write_text("\n".join(out) + "\n", encoding="utf-8")
    json.loads((voice / "VoiceCraft.Core/Locales/Client/en-US.json").read_text())  # sanity

    en = voice / "VoiceCraft.Core/Locales/Client/en-US.json"
    edit(en, '"Title": "Help Improve VoiceCraft"', f'"Title": "Help Improve {BRAND} & VoiceCraft"')
    edit(en, '"Description": "VoiceCraft can send anonymous telemetry',
         f'"Description": "{BRAND} is built on VoiceCraft. It can send anonymous telemetry to the VoiceCraft team')

    # Server console
    app = voice / "VoiceCraft.Server.Runtime/App.cs"
    edit(app, 'new FigletText("VoiceCraft").Color(Color.Aqua)', f'new FigletText("{BRAND}").Color(Color.Orange1)')
    edit(app, "Telemetry is enabled. VoiceCraft sends", "Telemetry is enabled. The server sends")
    edit(app, '"[aqua]Telemetry is disabled in config/ServerProperties.json.[/]"',
         f'"[aqua]{APP_NAME} server (based on VoiceCraft, GPL-3.0). Telemetry is off.[/]"')
    edit(app, 'SetTitle($"VoiceCraft - {VoiceCraftServer.Version}: {Localizer.Get("Title.Starting")}")',
         f'SetTitle($"{BRAND} - {{VoiceCraftServer.Version}}: {{Localizer.Get("Title.Starting")}}")')
    edit(app, 'SetTitle($"VoiceCraft - {VoiceCraftServer.Version}: {Localizer.Get("Title.Running")}")',
         f'SetTitle($"{BRAND} - {{VoiceCraftServer.Version}}: {{Localizer.Get("Title.Running")}}")')
    edit(app, '"[green]VoiceCraft[/]",', f'"[green]{BRAND} Voice[/]",')
    edit(voice / "VoiceCraft.Server.Runtime/Services/PortMappingService.cs", '"VoiceCraft",', f'"{BRAND}",', count=1)
    edit(voice / "VoiceCraft.Network/Servers/LiteNetVoiceCraftServer.cs",
         'Motd { get; set; } = "VoiceCraft Proximity Chat!";', f'Motd {{ get; set; }} = "{APP_NAME} - Proximity Chat!";')
    # Telemetry off by default on DOGSKIN servers (owners can still turn it on).
    edit(voice / "VoiceCraft.Server.Runtime/ServerProperties.cs",
         "public bool TelemetryEnabled { get; set; } = true;", "public bool TelemetryEnabled { get; set; } = false;")
    # The upstream unit test expects telemetry on by default.
    for t in (voice / "VoiceCraft.Tests").rglob("*.cs"):
        txt = t.read_text(encoding="utf-8-sig")
        if "TelemetryEnabled" in txt and "Assert.True(" in txt:
            txt = re.sub(r"Assert\.True\(([^;]*?TelemetryEnabled)\)", r"Assert.False(\1)", txt)
            t.write_text(txt, encoding="utf-8")


# ---------------------------------------------------------------- addon
ADDON_NAMES = {
    "Basic": ("Basic", "ระบบหลัก: ผูกผู้เล่น, ตั้งค่า, เอฟเฟกต์เสียง"),
    "Core.McHttp": ("Server Link (HTTP)", "ตัวเชื่อมเกมกับเซิร์ฟเวอร์เสียง สำหรับ Bedrock Dedicated Server / VPS"),
    "Core.McWss": ("Server Link (WebSocket)", "ตัวเชื่อมแบบ /wsserver สำหรับโลกเล่นคนเดียวหรือโลกเล็ก"),
}

TH_MESSAGES = """
VcMcApi.Status.Broadcast.Connected=§6[DOGSKIN] §aเชื่อมต่อระบบเสียงแล้ว!
VcMcApi.Status.Broadcast.Disconnected=§6[DOGSKIN] §cระบบเสียงหลุดการเชื่อมต่อ!
VcMcApi.Status.Broadcast.PlayerConnected=§6[DOGSKIN] §a%1 เข้าระบบเสียงแล้ว!
VcMcApi.Status.Broadcast.PlayerDisconnected=§6[DOGSKIN] §e%1 ออกจากระบบเสียง

VcMcApi.Status.Connected=§aเชื่อมต่อสำเร็จ!
VcMcApi.Status.Connecting=§eกำลังเชื่อมต่อ...
VcMcApi.Status.Disconnected=§cหลุดการเชื่อมต่อ - สาเหตุ: %1

VcMcApi.DisconnectReason.Manual=ตัดการเชื่อมต่อเอง
VcMcApi.DisconnectReason.Timeout=หมดเวลาเชื่อมต่อ
VcMcApi.DisconnectReason.InvalidLoginToken=Login Key ไม่ถูกต้อง
VcMcApi.DisconnectReason.IncompatibleVersion=เวอร์ชันไม่ตรงกัน
VcMcApi.DisconnectReason.Shutdown=เซิร์ฟเวอร์เสียงปิดอยู่
VcMcApi.DisconnectReason.Error=เกิดข้อผิดพลาดระหว่างเชื่อมต่อ
"""


def rebrand_addon(addon: Path):
    uuid_map: dict[str, str] = {}

    def new_uuid(old):
        if old not in uuid_map:
            uuid_map[old] = str(uuid.uuid5(uuid.NAMESPACE_URL, f"dogskin-voice/{old}"))
        return uuid_map[old]

    for proj, (short, th_desc) in ADDON_NAMES.items():
        packs = addon / proj / "packs"
        rp_uuid = None
        for kind in ("RP", "BP"):
            mf = packs / kind / "manifest.json"
            if not mf.exists():
                continue
            m = json.loads(mf.read_text(encoding="utf-8-sig"))
            already = m.get("metadata", {}).get("authors", [None])[0] == "DOGSKIN"
            if not already:  # fresh UUIDs so DOGSKIN never clashes with an installed VoiceCraft addon
                m["header"]["uuid"] = new_uuid(m["header"]["uuid"])
                for mod in m["modules"]:
                    mod["uuid"] = new_uuid(mod["uuid"])
            m.setdefault("metadata", {})["authors"] = ["DOGSKIN"] + [
                a for a in m["metadata"].get("authors", []) if a != "DOGSKIN"]
            m["metadata"]["license"] = "GPL-3.0 (based on VoiceCraft.Addon)"
            if kind == "RP":
                rp_uuid = m["header"]["uuid"]
            elif rp_uuid:
                deps = m.setdefault("dependencies", [])
                if not any(d.get("uuid") == rp_uuid for d in deps):
                    deps.append({"uuid": rp_uuid, "version": m["header"]["version"]})
            mf.write_text(json.dumps(m, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

            texts = packs / kind / "texts"
            if not texts.exists():
                continue
            en = texts / "en_US.lang"
            body = en.read_text(encoding="utf-8-sig")
            body = re.sub(r"^pack\.name=.*$", f"pack.name=§6DOGSKIN Voice§r - {short} ({kind})", body, flags=re.M)
            body = re.sub(r"^pack\.description=.*$",
                          f"pack.description=DOGSKIN proximity voice chat. Based on VoiceCraft (GPL-3.0)", body, flags=re.M)
            body = body.replace("§b[VoiceCraft]", "§6[DOGSKIN]")
            en.write_text(body, encoding="utf-8")

            th_lines = [f"pack.name=§6DOGSKIN Voice§r - {short} ({kind})",
                        f"pack.description={th_desc} | อิงจาก VoiceCraft (GPL-3.0)"]
            if "VcMcApi." in body:
                th_lines.append(TH_MESSAGES.strip())
            th_file = texts / "th_TH.lang"
            if th_file.exists():  # keep DOGSKIN additions such as item names
                th_lines += [l for l in th_file.read_text(encoding="utf-8").splitlines() if l.startswith("item.")]
            (texts / "th_TH.lang").write_text("\n".join(th_lines) + "\n", encoding="utf-8")
            langs = json.loads((texts / "languages.json").read_text(encoding="utf-8-sig"))
            if "th_TH" not in langs:
                langs.append("th_TH")
            (texts / "languages.json").write_text(json.dumps(langs, indent=1) + "\n", encoding="utf-8")

        cfg = addon / proj / "config.json"
        if cfg.exists():
            edit(cfg, f'"name": "VoiceCraft.Addon.{proj}"', f'"name": "DOGSKIN.Voice.{proj}"')

    # In-game text in the Basic addon (TypeScript source + compiled JS kept in sync)
    for base in ("Basic/src", "Basic/packs/BP/scripts"):
        ext = "ts" if base.endswith("src") else "js"
        edit(addon / f"{base}/Forms/SettingsForm.{ext}", '.title("Settings")', '.title("§6DOGSKIN Voice§r - Settings")')
        edit(addon / f"{base}/Managers/CommandManager.{ext}", '"Shows voicecraft settings."',
             '"Open DOGSKIN Voice settings / เปิดหน้าตั้งค่า DOGSKIN Voice"')
        edit(addon / f"{base}/Managers/CommandManager.{ext}", 'description: "Binds to an entity"',
             'description: "Link your DOGSKIN Voice app to your player / ผูกแอปเสียงกับตัวละคร"')

    # Binding text shown inside the player's app
    for f in list(addon.rglob("BindingSystem.ts")) + list(addon.rglob("BindingSystem.js")):
        if f.name.endswith(".d.ts"):
            continue
        edit(f, "`Welcome! Your binding key is ${bindingKey}`",
             "`Type in Minecraft / พิมพ์ในเกม: /vcbind ${bindingKey}`")
        edit(f, "`Bound to player ${player.name}`", "`Linked to ${player.name} / เชื่อมกับตัวละครแล้ว`")

    if uuid_map:
        (addon / "uuid-map.json").write_text(json.dumps(uuid_map, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        print(__doc__)
        sys.exit(2)
    voice, addon, brand = (Path(p).resolve() for p in sys.argv[1:])
    rebrand_images(voice, addon, brand)
    rebrand_voice(voice)
    rebrand_addon(addon)
    print("[rebrand] done")
