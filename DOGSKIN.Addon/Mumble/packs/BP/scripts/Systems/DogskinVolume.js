// DOGSKIN Volume: how loud YOU hear each player (0% - 500%, or muted), plus "เสียงทั้งหมด" for everyone at once.
//   Mic menu -> ปรับเสียงผู้เล่น: master volume on top, then every player online.
//   Hold a mic, look at a player (8 blocks) and tap sneak twice: that player's volume (see DogskinMic).
// Saved per player. The add-on sends the result (player volume x master, max 500%) to the bridge by name and the
// listener's voice app applies it.
import { world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { T, Icon } from "./DogskinUi";
const VOLUME_KEY = "dogskin:volumes"; // player: JSON {"<target player id>": percent}
const MASTER_KEY = "dogskin:master"; // player: number 0-500, unset = 100
/** Loudest setting. Voice apps from before 2.25 stop at 200. */
const MOST = 500;
export function LoadVolumes(player) {
    try {
        const raw = player.getDynamicProperty(VOLUME_KEY);
        if (typeof raw !== "string")
            return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? parsed : {};
    }
    catch {
        return {};
    }
}
function SaveVolumes(player, volumes) {
    const clean = {};
    for (const [id, v] of Object.entries(volumes))
        if (v !== 100)
            clean[id] = v;
    player.setDynamicProperty(VOLUME_KEY, Object.keys(clean).length ? JSON.stringify(clean) : undefined);
}
export function Master(player) {
    const v = player.getDynamicProperty(MASTER_KEY);
    return typeof v === "number" ? Math.max(0, Math.min(MOST, Math.round(v))) : 100;
}
/**
 * The name a player set (another add-on's name tag, like Faded Luminary), without DOGSKIN's icons and line breaks,
 * cut to a readable length. Empty when it is just the gamertag.
 */
export function SetName(player) {
    let tag = "";
    try {
        tag = (player.nameTag ?? "").replace(/[\uE000-\uF8FF]/gu, "").replace(/\s*\n+\s*/g, " ").trim();
    }
    catch {
        return "";
    }
    const plain = tag.replace(/§./g, "").trim();
    if (plain === "" || plain === player.name)
        return "";
    let out = "", visible = 0;
    for (let i = 0; i < tag.length; i++) {
        if (tag[i] === "§" && i + 1 < tag.length) {
            out += tag[i] + tag[i + 1];
            i++;
            continue;
        }
        if (visible >= 24) {
            out += "…";
            break;
        }
        out += tag[i];
        visible++;
    }
    return out + "§r";
}
/** Set name (big) and gamertag, for buttons and titles. */
function Label(player) {
    const set = SetName(player);
    return { name: set || player.name, xbox: set ? `Xbox: ${player.name}` : "", sort: (set ? set.replace(/§./g, "") : player.name).toLowerCase() };
}
function Values(values) {
    return values.filter(v => typeof v === "number" || typeof v === "boolean");
}
export class DogskinVolume {
    _open = new Set();
    /** Is this player talking right now (for the "กำลังพูด" line)? Set by DogskinMic. */
    IsTalking = () => false;
    /** Volumes this listener hears the players online now with: name -> percent (100 left out). */
    Report(viewer, online) {
        const volumes = LoadVolumes(viewer);
        const master = Master(viewer);
        const out = {};
        for (const p of online) {
            if (p.id === viewer.id)
                continue;
            const own = volumes[p.id] ?? 100;
            const v = Math.min(MOST, Math.round(own * master / 100));
            if (v !== 100)
                out[p.name] = v;
        }
        return out;
    }
    /** The players tab of the mic menu: master volume, then everyone online. */
    Rows(viewer) {
        const volumes = LoadVolumes(viewer);
        const rows = world.getAllPlayers().filter(p => p.id !== viewer.id)
            .map(p => ({ p, label: Label(p) }))
            .sort((a, b) => a.label.sort.localeCompare(b.label.sort))
            .map(({ p, label }) => {
            const v = volumes[p.id] ?? 100;
            const vol = v === 0 ? "§4ปิดเสียงอยู่" : `§8${v}%`;
            return {
                text: `${label.name}\n${label.xbox ? `§8${p.name} · ` : ""}${vol}`, icon: Icon("person"),
                run: () => p.isValid ? this.ShowPerson(viewer, p) : undefined,
            };
        });
        return [{ text: `เสียงทั้งหมด: ${Master(viewer)}%`, icon: Icon("volume"), run: () => this.ShowMaster(viewer) }, ...rows];
    }
    MasterOf(viewer) {
        return Master(viewer);
    }
    /** "เสียงทั้งหมด": scales everyone you hear. */
    async ShowMaster(viewer) {
        const res = await new ModalFormData()
            .title(T("เสียงทั้งหมด"))
            .label("เสียงของทุกคนที่คุณได้ยิน\n§7100 = ปกติ · 0 = เงียบ · ดังสุด 500")
            .slider("เสียงทั้งหมด (%)", 0, MOST, { valueStep: 10, defaultValue: Master(viewer) })
            .submitButton("บันทึก")
            .show(viewer);
        if (res.canceled || !res.formValues)
            return;
        const v = Values(res.formValues)[0];
        if (typeof v === "number")
            viewer.setDynamicProperty(MASTER_KEY, Math.max(0, Math.min(MOST, Math.round(v))) === 100 ? undefined : Math.round(v));
    }
    /** One player's volume, for this listener only. */
    async ShowPerson(viewer, target) {
        if (this._open.has(viewer.id))
            return;
        this._open.add(viewer.id);
        try {
            const volumes = LoadVolumes(viewer);
            const current = volumes[target.id] ?? 100;
            let info = "";
            if (target.dimension.id === viewer.dimension.id) {
                const a = target.location, b = viewer.location;
                info = `ห่าง ${Math.round(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z))} บล็อก`;
            }
            else {
                info = "อยู่คนละมิติ";
            }
            if (this.IsTalking(target))
                info += " · §aกำลังพูด";
            const label = Label(target);
            if (label.xbox)
                info = `${label.xbox}\n${info}`;
            const res = await new ModalFormData()
                .title(T(`ปรับเสียง: ${label.name}`))
                .label(info)
                .slider("ความดังของคนนี้ (%)", 0, MOST, { valueStep: 10, defaultValue: current === 0 ? 100 : current })
                .toggle("ปิดเสียงคนนี้", { defaultValue: current === 0 })
                .submitButton("บันทึก")
                .show(viewer);
            if (res.canceled || !res.formValues)
                return;
            const values = Values(res.formValues);
            const percent = values[0];
            const mute = values[1];
            volumes[target.id] = mute ? 0 : Math.max(0, Math.min(MOST, Math.round(percent)));
            SaveVolumes(viewer, volumes);
        }
        catch {
            //Do Nothing
        }
        finally {
            this._open.delete(viewer.id);
        }
    }
}
