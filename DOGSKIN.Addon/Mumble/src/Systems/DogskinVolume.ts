// DOGSKIN Volume: right-click (tap) another player to set how loud YOU hear them, 0% - 200%, or mute them for you.
// Only works with an empty hand or a DOGSKIN mic in hand, so it does not clash with other add-ons' items.
// Saved per player, sent to the bridge by name and applied by the voice app of the listener.
import {Player, world} from "@minecraft/server";
import {ModalFormData} from "@minecraft/server-ui";
import {SetVolumeForm} from "./DogskinMic";

const VOLUME_KEY = "dogskin:volumes"; // player: JSON {"<target player id>": percent}
const ALLOWED_ITEMS = ["dogskin:mic_on", "dogskin:mic_off", "dogskin:mic_group", "dogskin:mic_group_off"];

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

export class DogskinVolume {
    private readonly _open = new Set<string>();

    constructor() {
        world.afterEvents.playerInteractWithEntity.subscribe(ev => {
            try {
                if (!(ev.target instanceof Player) || ev.target.id === ev.player.id) return;
                const held = ev.itemStack?.typeId;
                if (held !== undefined && !ALLOWED_ITEMS.includes(held)) return;
                void this.ShowForm(ev.player, ev.target);
            } catch {
                //Do Nothing
            }
        });
        SetVolumeForm((viewer, target) => void this.ShowForm(viewer, target)); // sneak + use mic while looking at someone
    }

    /** Personal volumes of this listener for the players online now: name -> percent (100 left out). */
    public Report(viewer: Player, online: Player[]): Record<string, number> {
        const volumes = LoadVolumes(viewer);
        const out: Record<string, number> = {};
        for (const p of online) {
            const v = volumes[p.id];
            if (v !== undefined && v !== 100 && p.id !== viewer.id) out[p.name] = v;
        }
        return out;
    }

    private async ShowForm(viewer: Player, target: Player) {
        if (this._open.has(viewer.id)) return;
        this._open.add(viewer.id);
        try {
            const volumes = LoadVolumes(viewer);
            const current = volumes[target.id] ?? 100;
            const res = await new ModalFormData()
                .title(`§l§cDOG§eSKIN§r ปรับเสียง`)
                .label(`เสียงของ §e${target.name}§r ที่คุณได้ยิน (คนอื่นไม่เปลี่ยน)`)
                .slider("ความดัง (%)", 0, 200, {valueStep: 5, defaultValue: current === 0 ? 100 : current})
                .toggle("ปิดเสียงคนนี้", {defaultValue: current === 0})
                .submitButton("บันทึก")
                .show(viewer);
            if (res.canceled || !res.formValues) return;
            const values = res.formValues.filter(v => typeof v === "number" || typeof v === "boolean");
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
