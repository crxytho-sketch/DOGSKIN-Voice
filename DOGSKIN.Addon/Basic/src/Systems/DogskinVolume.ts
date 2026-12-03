// DOGSKIN Volume: right-click (tap) another player to set how loud YOU hear them, 0% - 200%, or mute them for you.
// Only works with an empty hand or a DOGSKIN mic in hand, so it does not clash with other add-ons' items.
// Saved per player, applied by the DOGSKIN Voice app (listener property "DogskinVolume:<speaker entity id>").
import {Player, system, world} from "@minecraft/server";
import {ModalFormData} from "@minecraft/server-ui";
import {VoiceCraft} from "../API/VoiceCraft";
import {BindingSystem} from "../API/Systems/BindingSystem";
import {McApiSetEntityPropertyRequestPacket} from "../API/Network/McApiPackets/Request/McApiSetEntityPropertyRequestPacket";
import {PropertyType} from "../API/Data/Enums";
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
    // "<listener entity>:<speaker entity>" -> percent last sent (100 = cleared)
    private readonly _sent = new Map<string, number>();
    private readonly _open = new Set<string>();

    constructor(private readonly _vc: VoiceCraft, private readonly _bs: BindingSystem) {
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
        this._vc.OnConnected.Subscribe(() => this._sent.clear());
        system.runInterval(() => this.Sync(), 20);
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
            this.Sync();
        } catch {
            //Do Nothing
        } finally {
            this._open.delete(viewer.id);
        }
    }

    private Sync() {
        if (this._vc.Token === undefined) return;
        const players = world.getAllPlayers();
        const ids = new Map<string, number>();
        for (const p of players) {
            const e = this._bs.GetBoundEntity(p.id);
            if (e !== undefined) ids.set(p.id, e);
        }
        for (const viewer of players) {
            const listener = ids.get(viewer.id);
            if (listener === undefined) continue;
            const volumes = LoadVolumes(viewer);
            for (const target of players) {
                const speaker = ids.get(target.id);
                if (speaker === undefined || target.id === viewer.id) continue;
                const percent = volumes[target.id] ?? 100;
                const key = `${listener}:${speaker}`;
                const last = this._sent.get(key);
                if (last === percent || (last === undefined && percent === 100)) continue;
                try {
                    const prop = `DogskinVolume:${speaker}`;
                    this._vc.SendPacket(percent === 100
                        ? new McApiSetEntityPropertyRequestPacket(listener, prop, PropertyType.Null, undefined)
                        : new McApiSetEntityPropertyRequestPacket(listener, prop, PropertyType.Float, percent / 100));
                    this._sent.set(key, percent);
                } catch {
                    //Do Nothing
                }
            }
        }
    }
}
