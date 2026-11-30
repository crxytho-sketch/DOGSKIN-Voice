// DOGSKIN auto-link: links a player's DOGSKIN Voice app to their character without typing /vcbind.
//
// How it works:
//  1. The join link gives the app the player's Xbox gamertag.
//  2. After connecting, the app suggests that gamertag to the voice server (entity name).
//  3. Here we match it to an online player and ask THAT player to confirm with one tap.
//  4. Once confirmed, the app (its ServerUserGuid) is remembered for that player, so next time
//     it links silently: after rejoining, after a BDS restart, after switching servers and back.
// The real player always has to confirm the first time, so nobody can listen in by typing
// someone else's gamertag. /vcbind keeps working as a fallback.
import {Player, system, world} from "@minecraft/server";
import {FormCancelationReason, MessageFormData} from "@minecraft/server-ui";
import {VoiceCraft} from "../API/VoiceCraft";
import {BindingSystem} from "../API/Systems/BindingSystem";

const UNLINKED_NAME = "New Client";
const TRUST_PREFIX = "dogskin:trust:";
const DECLINE_COOLDOWN_MS = 60_000;

function normalize(name: string): string {
    return name.toLowerCase().replace(/[\s#]/g, "");
}

export class DogskinAutoLink {
    private readonly _requested = new Map<number, string>(); // entity id -> gamertag the app asked for
    private readonly _appIds = new Map<number, string>(); // entity id -> app install id (ServerUserGuid)
    private readonly _declined = new Map<number, number>(); // entity id -> time the player said "not me"
    private readonly _asking = new Set<string>(); // player ids with an open confirmation form

    constructor(private readonly _vc: VoiceCraft, private readonly _bs: BindingSystem) {
        _vc.OnNetworkEntityCreatedPacket.Subscribe(ev => {
            this._appIds.set(ev.Id, ev.ServerUserGuid.toString());
        });
        _vc.OnEntityNameUpdatedPacket.Subscribe(ev => this.OnEntityName(ev.Id, ev.Value));
        _vc.OnEntityDestroyedPacket.Subscribe(ev => {
            this._requested.delete(ev.Id);
            this._appIds.delete(ev.Id);
            this._declined.delete(ev.Id);
        });
        _vc.OnDisconnected.Subscribe(() => {
            this._requested.clear();
            this._appIds.clear();
            this._declined.clear();
        });
        world.afterEvents.playerSpawn.subscribe(ev => {
            if (ev.initialSpawn) system.runTimeout(() => this.TryAll(), 40);
        });
        system.runInterval(() => this.TryAll(), 100);
    }

    private OnEntityName(entityId: number, name: string) {
        if (!name || name === UNLINKED_NAME) return; // keep the last request so a rejoin can relink
        if (this._bs.BoundEntities.has(entityId)) return; // the addon itself renamed a linked entity
        this._requested.set(entityId, name);
        this.TryEntity(entityId);
    }

    private TryAll() {
        try {
            for (const entityId of this._requested.keys()) this.TryEntity(entityId);
        } catch {
            //Do Nothing
        }
    }

    private TryEntity(entityId: number) {
        const gamertag = this._requested.get(entityId);
        if (gamertag === undefined) return;
        const bindingKey = this._bs.UnboundEntities.get(entityId);
        if (bindingKey === undefined) return; // already linked, or not ready yet
        const wanted = normalize(gamertag);
        const player = world.getAllPlayers().find(p => normalize(p.name) === wanted);
        if (player === undefined) return; // wait until they join the game
        if (this._bs.GetBoundEntity(player.id) !== undefined) return; // linked to another app already

        const appId = this._appIds.get(entityId);
        if (appId !== undefined && world.getDynamicProperty(TRUST_PREFIX + appId) === player.id) {
            this.Link(entityId, bindingKey, player);
            return;
        }
        this.Ask(entityId, bindingKey, player);
    }

    private Ask(entityId: number, bindingKey: string, player: Player) {
        if (this._asking.has(player.id)) return;
        const declinedAt = this._declined.get(entityId);
        if (declinedAt !== undefined && Date.now() - declinedAt < DECLINE_COOLDOWN_MS) return;
        this._asking.add(player.id);

        new MessageFormData()
            .title("§6DOGSKIN Voice")
            .body(`มีแอป DOGSKIN Voice ขอเชื่อมกับตัวละคร §e${player.name}§r\n\n` +
                `ถ้าคุณเพิ่งกดลิงก์เข้าห้องเสียง ให้กด §aยืนยัน§r\n` +
                `ถ้าไม่ใช่คุณ ให้กด §cไม่ใช่ฉัน§r\n\n` +
                `§7A DOGSKIN Voice app wants to link to your player.`)
            .button1("§cไม่ใช่ฉัน / Not me")
            .button2("§aยืนยัน / Confirm")
            .show(player)
            .then(res => {
                this._asking.delete(player.id);
                if (res.canceled && res.cancelationReason === FormCancelationReason.UserBusy) return; // retry later
                if (res.selection === 1) {
                    const key = this._bs.UnboundEntities.get(entityId);
                    if (key !== undefined) this.Link(entityId, key, player);
                    return;
                }
                this._declined.set(entityId, Date.now());
                player.sendMessage("§6[DOGSKIN] §eไม่ได้เชื่อมแอปเสียง ถ้าต้องการเชื่อมเองให้พิมพ์ /vcbind ตามรหัสในแอป");
            })
            .catch(() => this._asking.delete(player.id));
    }

    private Link(entityId: number, bindingKey: string, player: Player) {
        if (!this._bs.BindPlayer(bindingKey, player)) return;
        const appId = this._appIds.get(entityId);
        if (appId !== undefined) world.setDynamicProperty(TRUST_PREFIX + appId, player.id);
        player.sendMessage("§6[DOGSKIN] §aเชื่อมแอปเสียงกับตัวละครแล้ว คุยได้เลย!");
    }
}
