// DOGSKIN Volume: how loud YOU hear each player (0% - 200%, or muted), plus "เสียงทั้งหมด" for everyone at once.
//   Mic menu -> ปรับเสียงผู้เล่น: master volume on top, then every player online.
//   Hold a mic, look at a player (8 blocks) and tap sneak twice: that player's volume (see DogskinMic).
// Saved per player. The add-on sends the result (player volume x master, max 200%) to the bridge by name and the
// listener's voice app applies it.
import {Player, world} from "@minecraft/server";
import {ActionFormData, ModalFormData} from "@minecraft/server-ui";
import {GREEN, T} from "./DogskinUi";

const VOLUME_KEY = "dogskin:volumes"; // player: JSON {"<target player id>": percent}
const MASTER_KEY = "dogskin:master"; // player: number 0-200, unset = 100
const ICON = "textures/ui/dogskin/menu/";

export function LoadVolumes(player: Player): Record<string, number> {
    try {
        const raw = player.getDynamicProperty(VOLUME_KEY);
        if (typeof raw !== "string") return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
        return {};
    }
}

function SaveVolumes(player: Player, volumes: Record<string, number>) {
    const clean: Record<string, number> = {};
    for (const [id, v] of Object.entries(volumes)) if (v !== 100) clean[id] = v;
    player.setDynamicProperty(VOLUME_KEY, Object.keys(clean).length ? JSON.stringify(clean) : undefined);
}

export function Master(player: Player): number {
    const v = player.getDynamicProperty(MASTER_KEY);
    return typeof v === "number" ? Math.max(0, Math.min(200, Math.round(v))) : 100;
}

function Values(values: (string | number | boolean | undefined)[]): (number | boolean)[] {
    return values.filter(v => typeof v === "number" || typeof v === "boolean") as (number | boolean)[];
}

export class DogskinVolume {
    private readonly _open = new Set<string>();

    /** Is this player talking right now (for the "กำลังพูด" line)? Set by DogskinMic. */
    public IsTalking: (player: Player) => boolean = () => false;

    /** Volumes this listener hears the players online now with: name -> percent (100 left out). */
    public Report(viewer: Player, online: Player[]): Record<string, number> {
        const volumes = LoadVolumes(viewer);
        const master = Master(viewer);
        const out: Record<string, number> = {};
        for (const p of online) {
            if (p.id === viewer.id) continue;
            const own = volumes[p.id] ?? 100;
            const v = Math.min(200, Math.round(own * master / 100));
            if (v !== 100) out[p.name] = v;
        }
        return out;
    }

    /** "ปรับเสียงผู้เล่น": master volume, then everyone online. */
    public async ShowPlayers(viewer: Player, back?: () => void): Promise<void> {
        const volumes = LoadVolumes(viewer);
        const others = world.getAllPlayers().filter(p => p.id !== viewer.id)
            .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
        const form = new ActionFormData().title(T("ปรับเสียงผู้เล่น"));
        const count = `ผู้เล่นออนไลน์ (${others.length})`;
        const withLabel = typeof (form as unknown as { label?: unknown }).label === "function";
        if (!withLabel) form.body(count); // older game versions: no labels between buttons
        form.button(`${GREEN}เสียงทั้งหมด: ${Master(viewer)}%`, ICON + "volume_w");
        if (withLabel) form.label(count);
        for (const p of others) {
            const v = volumes[p.id] ?? 100;
            form.button(`${p.name}\n${v === 0 ? "§cปิดเสียงอยู่" : `§8${v}%`}`, ICON + "person");
        }
        form.button("ย้อนกลับ", ICON + "back");
        const res = await form.show(viewer);
        if (res.canceled || res.selection === undefined) return;
        const s = res.selection;
        if (s === 0) {
            await this.ShowMaster(viewer);
            return this.ShowPlayers(viewer, back);
        }
        if (s - 1 < others.length) {
            const target = others[s - 1];
            if (target.isValid) await this.ShowPerson(viewer, target);
            return this.ShowPlayers(viewer, back);
        }
        back?.();
    }

    /** "เสียงทั้งหมด": scales everyone you hear. */
    public async ShowMaster(viewer: Player): Promise<void> {
        const res = await new ModalFormData()
            .title(T("เสียงทั้งหมด"))
            .slider("เสียงทั้งหมด (%)", 0, 200, {valueStep: 5, defaultValue: Master(viewer)})
            .submitButton("บันทึก")
            .show(viewer);
        if (res.canceled || !res.formValues) return;
        const v = Values(res.formValues)[0];
        if (typeof v === "number") viewer.setDynamicProperty(MASTER_KEY, Math.max(0, Math.min(200, Math.round(v))) === 100 ? undefined : Math.round(v));
    }

    /** One player's volume, for this listener only. */
    public async ShowPerson(viewer: Player, target: Player): Promise<void> {
        if (this._open.has(viewer.id)) return;
        this._open.add(viewer.id);
        try {
            const volumes = LoadVolumes(viewer);
            const current = volumes[target.id] ?? 100;
            let info = "";
            if (target.dimension.id === viewer.dimension.id) {
                const a = target.location, b = viewer.location;
                info = `ห่าง ${Math.round(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z))} บล็อก`;
            } else {
                info = "อยู่คนละมิติ";
            }
            if (this.IsTalking(target)) info += " · §aกำลังพูด";
            const res = await new ModalFormData()
                .title(T(`ปรับเสียง: ${target.name}`))
                .label(info)
                .slider("ความดังของคนนี้ (%)", 0, 200, {valueStep: 5, defaultValue: current === 0 ? 100 : current})
                .toggle("ปิดเสียงคนนี้", {defaultValue: current === 0})
                .submitButton("บันทึก")
                .show(viewer);
            if (res.canceled || !res.formValues) return;
            const values = Values(res.formValues);
            const percent = values[0] as number;
            const mute = values[1] as boolean;
            volumes[target.id] = mute ? 0 : Math.max(0, Math.min(200, Math.round(percent)));
            SaveVolumes(viewer, volumes);
        } catch {
            //Do Nothing
        } finally {
            this._open.delete(viewer.id);
        }
    }
}
