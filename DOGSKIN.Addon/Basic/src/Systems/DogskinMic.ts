// DOGSKIN Mic item.
//   Tap / use the mic item          -> mic ON  <-> mic OFF (the item icon changes too)
//   Sneak + use the mic item, /mic   -> voice range menu: presets 4-64 blocks, custom number, ring colour
//   Holding the mic                  -> a flat ring on the ground shows how far your voice reaches
// Mic OFF uses the voice server's mute for that player; admin mutes from /vcsettings are kept.
// Range uses the per-player "ProximityEffect:MaxRange" property on the voice server.
import {
    CommandPermissionLevel,
    CustomCommandOrigin,
    CustomCommandStatus,
    EntityInventoryComponent,
    ItemStack,
    MolangVariableMap,
    Player,
    system,
    world
} from "@minecraft/server";
import {ActionFormData, ModalFormData} from "@minecraft/server-ui";
import {VoiceCraft} from "../API/VoiceCraft";
import {BindingSystem} from "../API/Systems/BindingSystem";
import {McApiSetEntityPropertyRequestPacket} from "../API/Network/McApiPackets/Request/McApiSetEntityPropertyRequestPacket";
import {McApiSetEntityMuteRequestPacket} from "../API/Network/McApiPackets/Request/McApiSetEntityMuteRequestPacket";
import {PropertyType} from "../API/Data/Enums";

export const MIC_ON = "dogskin:mic_on";
export const MIC_OFF = "dogskin:mic_off";
export const ADMIN_MUTED_KEY = "dogskin:adminMuted"; // player property, set by /vcsettings > Players > Mute

const RANGE_PROPERTY = "ProximityEffect:MaxRange";
const MIC_OFF_KEY = "dogskin:micOff"; // player property: boolean
const RANGE_KEY = "dogskin:micRange"; // player property: number (blocks), unset = server default
const COLOR_KEY = "dogskin:ringColor"; // player property: index into COLORS
const RING_KEY = "dogskin:ringShow"; // player property: boolean (default true)
const GOT_MIC_KEY = "dogskin:gotMic"; // player property: first mic already given
const MAX_RANGE = 64;
const PRESETS = [4, 8, 12, 15, 24, 32, 64];
const RING_PARTICLE = "dogskin:ring_dot";

const COLORS: { name: string, code: string, rgb: { red: number, green: number, blue: number } }[] = [
    {name: "ส้ม DOGSKIN", code: "§6", rgb: {red: 0.96, green: 0.55, blue: 0.16}},
    {name: "เขียว", code: "§a", rgb: {red: 0.35, green: 0.9, blue: 0.35}},
    {name: "ฟ้า", code: "§b", rgb: {red: 0.3, green: 0.8, blue: 1.0}},
    {name: "น้ำเงิน", code: "§9", rgb: {red: 0.25, green: 0.4, blue: 1.0}},
    {name: "ม่วง", code: "§d", rgb: {red: 0.75, green: 0.4, blue: 1.0}},
    {name: "ชมพู", code: "§d", rgb: {red: 1.0, green: 0.45, blue: 0.7}},
    {name: "แดง", code: "§c", rgb: {red: 1.0, green: 0.25, blue: 0.25}},
    {name: "เหลือง", code: "§e", rgb: {red: 1.0, green: 0.9, blue: 0.25}},
    {name: "ขาว", code: "§f", rgb: {red: 1.0, green: 1.0, blue: 1.0}},
];

export class DogskinMic {
    private readonly _lastRange = new Map<number, number | null>(); // entity id -> range sent (null = server default)
    private readonly _lastMute = new Map<number, boolean>(); // entity id -> mute sent
    private readonly _showRingUntil = new Map<string, number>(); // player id -> time to keep the ring visible
    private _tick = 0;

    constructor(private readonly _vc: VoiceCraft, private readonly _bs: BindingSystem) {
        system.beforeEvents.startup.subscribe(ev => {
            ev.customCommandRegistry.registerCommand({
                name: "dogskin:mic",
                description: "รับไมค์ DOGSKIN / เปิดเมนูวงไมค์ (Mic item & voice range)",
                permissionLevel: CommandPermissionLevel.Any,
            }, origin => this.MicCommand(origin));
        });

        world.afterEvents.itemUse.subscribe(ev => {
            const player = ev.source;
            const typeId = ev.itemStack?.typeId;
            if (!(player instanceof Player) || (typeId !== MIC_ON && typeId !== MIC_OFF)) return;
            if (player.isSneaking) this.ShowRangeMenu(player);
            else this.Toggle(player);
        });

        world.afterEvents.playerSpawn.subscribe(ev => {
            if (!ev.initialSpawn) return;
            system.runTimeout(() => this.GiveFirstMic(ev.player), 60);
        });
        world.afterEvents.playerLeave.subscribe(ev => this._showRingUntil.delete(ev.playerId));

        _vc.OnDisconnected.Subscribe(() => {
            this._lastRange.clear();
            this._lastMute.clear();
        });

        system.runInterval(() => this.Update(), 2);
    }

    // ---------------------------------------------------------------- state
    private static IsMicOff(player: Player): boolean {
        return player.getDynamicProperty(MIC_OFF_KEY) === true;
    }

    private static Range(player: Player): number | null {
        const value = player.getDynamicProperty(RANGE_KEY);
        return typeof value === "number" ? Math.min(MAX_RANGE, Math.max(1, value)) : null;
    }

    private static ShownRange(player: Player): number {
        return DogskinMic.Range(player) ?? 30;
    }

    private static Color(player: Player) {
        const index = player.getDynamicProperty(COLOR_KEY);
        return COLORS[typeof index === "number" && COLORS[index] ? index : 0];
    }

    private static RingEnabled(player: Player): boolean {
        return player.getDynamicProperty(RING_KEY) !== false;
    }

    // ---------------------------------------------------------------- item
    private static Inventory(player: Player) {
        return (player.getComponent("minecraft:inventory") as EntityInventoryComponent | undefined)?.container;
    }

    private static HasMic(player: Player): boolean {
        const inv = DogskinMic.Inventory(player);
        if (!inv) return false;
        for (let i = 0; i < inv.size; i++) {
            const id = inv.getItem(i)?.typeId;
            if (id === MIC_ON || id === MIC_OFF) return true;
        }
        return false;
    }

    private static MicItem(player: Player): ItemStack {
        return new ItemStack(DogskinMic.IsMicOff(player) ? MIC_OFF : MIC_ON, 1);
    }

    private GiveFirstMic(player: Player) {
        try {
            if (player.getDynamicProperty(GOT_MIC_KEY) === true || DogskinMic.HasMic(player)) return;
            DogskinMic.Inventory(player)?.addItem(DogskinMic.MicItem(player));
            player.setDynamicProperty(GOT_MIC_KEY, true);
            player.sendMessage("§6[DOGSKIN] §fได้รับ§eไมค์ DOGSKIN§f แล้ว! แตะเพื่อเปิด/ปิดไมค์ · ย่อตัวแล้วแตะเพื่อปรับวงไมค์");
        } catch {
            //Do Nothing
        }
    }

    private MicCommand(origin: CustomCommandOrigin) {
        const player = origin.sourceEntity;
        if (!(player instanceof Player))
            return {status: CustomCommandStatus.Failure, message: "ใช้ได้เฉพาะผู้เล่น / Players only"};
        system.run(() => {
            if (!DogskinMic.HasMic(player)) {
                DogskinMic.Inventory(player)?.addItem(DogskinMic.MicItem(player));
                player.setDynamicProperty(GOT_MIC_KEY, true);
                player.sendMessage("§6[DOGSKIN] §fได้รับ§eไมค์ DOGSKIN§f แล้ว! แตะเพื่อเปิด/ปิด · ย่อตัวแล้วแตะเพื่อปรับวงไมค์");
            } else {
                this.ShowRangeMenu(player);
            }
        });
        return undefined;
    }

    private Toggle(player: Player) {
        const off = !DogskinMic.IsMicOff(player);
        player.setDynamicProperty(MIC_OFF_KEY, off);
        // swap every mic item the player carries so the icon matches
        const inv = DogskinMic.Inventory(player);
        if (inv) {
            for (let i = 0; i < inv.size; i++) {
                const id = inv.getItem(i)?.typeId;
                if (id === MIC_ON || id === MIC_OFF) inv.setItem(i, new ItemStack(off ? MIC_OFF : MIC_ON, 1));
            }
        }
        player.onScreenDisplay.setActionBar(off ? "§cไมค์: ปิด" : "§aไมค์: เปิด");
        try {
            player.playSound(off ? "random.click" : "random.orb", {volume: 0.5, pitch: off ? 0.8 : 1.4});
        } catch {
            //Do Nothing
        }
        if (this._bs.GetBoundEntity(player.id) === undefined)
            player.sendMessage("§6[DOGSKIN] §eยังไม่ได้เชื่อมแอปเสียง กดลิงก์เข้าห้องเสียงก่อนนะ");
    }

    // ---------------------------------------------------------------- menus
    private ShowRangeMenu(player: Player) {
        const current = DogskinMic.Range(player);
        const color = DogskinMic.Color(player);
        this._showRingUntil.set(player.id, Date.now() + 15_000);

        const form = new ActionFormData()
            .title("§6DOGSKIN Mic §r- วงไมค์")
            .body(`ระยะเสียงตอนนี้: §e${current ?? "ค่าเริ่มต้นของเซิร์ฟ (30)"}${current ? " บล็อก" : ""}§r\n` +
                `สีวงกลม: ${color.code}${color.name}§r\nกดพรีเซ็ตแล้วปรับให้ทันที`);
        for (const preset of PRESETS) form.button(`${preset === current ? "§a» " : ""}${preset} บล็อก`);
        form.button("§eใส่จำนวนบล็อกเอง (1-64)")
            .button(`เปลี่ยนสีวงกลม (${color.code}${color.name}§r)`)
            .button(`แสดงวงกลมตอนถือไมค์: ${DogskinMic.RingEnabled(player) ? "§aเปิด" : "§cปิด"}`)
            .button("§7กลับไปใช้ค่าเริ่มต้นของเซิร์ฟ");

        form.show(player).then(res => {
            if (res.canceled || res.selection === undefined) return;
            const s = res.selection;
            if (s < PRESETS.length) return this.SetRange(player, PRESETS[s]);
            switch (s - PRESETS.length) {
                case 0:
                    return this.ShowCustomRange(player);
                case 1:
                    return this.ShowColorMenu(player);
                case 2:
                    player.setDynamicProperty(RING_KEY, !DogskinMic.RingEnabled(player));
                    return this.ShowRangeMenu(player);
                case 3:
                    player.setDynamicProperty(RANGE_KEY, undefined);
                    this._showRingUntil.set(player.id, Date.now() + 6_000);
                    player.sendMessage("§6[DOGSKIN] §fใช้ระยะเสียงค่าเริ่มต้นของเซิร์ฟ");
            }
        }).catch(() => undefined);
    }

    private ShowCustomRange(player: Player) {
        new ModalFormData()
            .title("§6DOGSKIN Mic §r- ใส่ระยะเอง")
            .textField("ระยะเสียง (1-64 บล็อก)", "เช่น 20", {defaultValue: String(DogskinMic.Range(player) ?? "")})
            .show(player)
            .then(res => {
                if (res.canceled || !res.formValues) return;
                const value = Math.round(Number(String(res.formValues[0]).trim()));
                if (!Number.isFinite(value) || value < 1) {
                    player.sendMessage("§6[DOGSKIN] §cใส่เป็นตัวเลข 1-64 นะ");
                    return;
                }
                this.SetRange(player, Math.min(MAX_RANGE, value));
            })
            .catch(() => undefined);
    }

    private ShowColorMenu(player: Player) {
        const form = new ActionFormData().title("§6DOGSKIN Mic §r- สีวงกลม").body("เลือกสีวงกลมที่แสดงรัศมีเสียง");
        for (const c of COLORS) form.button(`${c.code}■ §r${c.name}`);
        form.show(player).then(res => {
            if (res.canceled || res.selection === undefined) return;
            player.setDynamicProperty(COLOR_KEY, res.selection);
            this._showRingUntil.set(player.id, Date.now() + 6_000);
            this.ShowRangeMenu(player);
        }).catch(() => undefined);
    }

    private SetRange(player: Player, blocks: number) {
        player.setDynamicProperty(RANGE_KEY, blocks);
        this._showRingUntil.set(player.id, Date.now() + 6_000);
        player.onScreenDisplay.setActionBar(`§fวงไมค์: §e${blocks} บล็อก`);
        player.sendMessage(`§6[DOGSKIN] §fวงไมค์ของคุณ: §e${blocks} บล็อก`);
    }

    // ---------------------------------------------------------------- loop
    private Update() {
        this._tick++;
        const players = world.getAllPlayers();
        if (this._tick % 5 === 0) this.SyncVoice(players); // every 10 ticks
        if (this._tick % 5 === 0) this.DrawRings(players);
    }

    private SyncVoice(players: Player[]) {
        if (this._vc.Token === undefined) return;
        for (const player of players) {
            try {
                const entityId = this._bs.GetBoundEntity(player.id);
                if (entityId === undefined) continue;

                const range = DogskinMic.Range(player);
                if (!this._lastRange.has(entityId) || this._lastRange.get(entityId) !== range) {
                    this._vc.SendPacket(range === null
                        ? new McApiSetEntityPropertyRequestPacket(entityId, RANGE_PROPERTY, PropertyType.Null, undefined)
                        : new McApiSetEntityPropertyRequestPacket(entityId, RANGE_PROPERTY, PropertyType.Float, range));
                    this._lastRange.set(entityId, range);
                }

                const muted = DogskinMic.IsMicOff(player) || player.getDynamicProperty(ADMIN_MUTED_KEY) === true;
                if (this._lastMute.get(entityId) !== muted) {
                    this._vc.SendPacket(new McApiSetEntityMuteRequestPacket(entityId, muted));
                    this._lastMute.set(entityId, muted);
                }
            } catch {
                //Do Nothing
            }
        }
    }

    private DrawRings(players: Player[]) {
        const now = Date.now();
        for (const player of players) {
            try {
                const held = DogskinMic.Inventory(player)?.getItem(player.selectedSlotIndex)?.typeId;
                const holding = held === MIC_ON || held === MIC_OFF;
                const until = this._showRingUntil.get(player.id) ?? 0;
                if (!(until > now || (holding && DogskinMic.RingEnabled(player)))) continue;

                const radius = DogskinMic.ShownRange(player);
                const color = DogskinMic.Color(player).rgb;
                const molang = new MolangVariableMap();
                molang.setColorRGB("variable.color", color);
                const points = Math.min(160, Math.max(24, Math.round(Math.PI * 2 * radius / 0.9)));
                const {x, y, z} = player.location;
                for (let i = 0; i < points; i++) {
                    const a = (i / points) * Math.PI * 2;
                    const location = {x: x + Math.cos(a) * radius, y: y + 0.15, z: z + Math.sin(a) * radius};
                    try {
                        player.spawnParticle(RING_PARTICLE, location, molang); // only this player sees their ring
                    } catch {
                        //Chunk not loaded or out of range: skip this point
                    }
                }
            } catch {
                //Do Nothing
            }
        }
    }
}
