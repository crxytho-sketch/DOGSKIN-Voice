// DOGSKIN Mic.
//   Hold the mic (main hand or off hand)        -> your mic is ON. Put it away -> OFF. Nothing to press.
//   Hold the group mic                           -> only your voice group hears you, anywhere in the world.
//   Sneak + use the mic, or /mic                 -> range menu: presets 4-64, custom, whole world, ring colour
//   Sneak + use the group mic                    -> your group (admins: add / kick / manage)
//   Group menu item, /dogskin:groups (operators) -> create and manage voice groups
// HUD: your mic state above the hotbar, who is talking at the top-left, a status icon after every name tag.
// No sounds and no chat messages.
//
// Voice routing: the mic mode, range and group of every player go to the DOGSKIN Bridge (see Report), the voice
// apps (Mumble + DOGSKIN plugin on PC, DOGSKIN Voice on Android) decide from that who they hear and how loud.
import {
    CommandPermissionLevel,
    CustomCommandOrigin,
    CustomCommandStatus,
    EntityEquippableComponent,
    EntityInventoryComponent,
    EquipmentSlot,
    ItemStack,
    MolangVariableMap,
    Player,
    system,
    world
} from "@minecraft/server";
import {ActionFormData, ModalFormData} from "@minecraft/server-ui";
import {Bridge} from "../Bridge";
import {DogskinGroups, IsOperator} from "./DogskinGroups";

/** Set by DogskinVolume: opens the "how loud do I hear this player" form. */
export let VolumeForm: ((viewer: Player, target: Player) => void) | undefined;
export function SetVolumeForm(fn: (viewer: Player, target: Player) => void) {
    VolumeForm = fn;
}

export const MIC = "dogskin:mic_on";
export const MIC_OFF = "dogskin:mic_off";
export const MIC_GROUP = "dogskin:mic_group";
export const MIC_GROUP_OFF = "dogskin:mic_group_off";
const MIC_ITEMS = [MIC, MIC_OFF];
const GROUP_ITEMS = [MIC_GROUP, MIC_GROUP_OFF];
const MIC_ON_KEY = "dogskin:micOn"; // player: boolean, the normal mic is switched on
const GROUP_ON_KEY = "dogskin:groupMicOn"; // player: boolean, the group mic is switched on
export const GROUP_MENU = "dogskin:group_menu";
export const ADMIN_MUTED_KEY = "dogskin:adminMuted";
export const ADMIN_DEAFENED_KEY = "dogskin:adminDeafened";

export const MODE = {off: 0, near: 1, world: 2, group: 3};
const RANGE_KEY = "dogskin:micRange"; // player: number, unset = server default
const WORLD_KEY = "dogskin:micWorld"; // player: boolean, talk to the whole world
const COLOR_KEY = "dogskin:ringColor";
const RING_KEY = "dogskin:ringShow";
const LIST_KEY = "dogskin:listMax"; // player: how many talking names the top-left list shows (0 = hide)
const GOT_MIC_KEY = "dogskin:gotMic";
const GOT_MENU_KEY = "dogskin:gotGroupMenu";
const DEFAULT_RANGE = 30;
const MAX_RANGE = 64;
const PRESETS = [4, 8, 12, 15, 24, 32, 64];
const LIST_DEFAULT = 4;
const LIST_CHOICES = [0, 1, 2, 3, 4, 5, 6, 8, 10];
const NAME_MAX = 20; // visible characters of a name in the talking list
const HUD_PREFIX = "dskn:";
const RING_PARTICLE = "dogskin:ring_dot";

const G = {
    idle: "\uF005", talk: "\uF006", offline: "\uF007", muted: "\uF008", group: "\uF009", world: "\uF00A", deaf: "\uF00B",
};
/** Every DOGSKIN name-tag glyph, so we can strip ours and keep what other add-ons put in the name tag. */
const OUR_TAG_GLYPHS = /(\s?[\uF005-\uF00B])+$/u;

const COLORS: { name: string, code: string, rgb: { red: number, green: number, blue: number } }[] = [
    {name: "แดง DOGSKIN", code: "§c", rgb: {red: 0.9, green: 0.08, blue: 0.1}},
    {name: "เขียว", code: "§a", rgb: {red: 0.3, green: 1.0, blue: 0.3}},
    {name: "ฟ้า", code: "§b", rgb: {red: 0.25, green: 0.85, blue: 1.0}},
    {name: "น้ำเงิน", code: "§9", rgb: {red: 0.2, green: 0.4, blue: 1.0}},
    {name: "ม่วง", code: "§d", rgb: {red: 0.75, green: 0.35, blue: 1.0}},
    {name: "ชมพู", code: "§d", rgb: {red: 1.0, green: 0.4, blue: 0.7}},
    {name: "ส้ม", code: "§6", rgb: {red: 1.0, green: 0.55, blue: 0.1}},
    {name: "เหลือง", code: "§e", rgb: {red: 1.0, green: 0.92, blue: 0.2}},
    {name: "ขาว", code: "§f", rgb: {red: 1.0, green: 1.0, blue: 1.0}},
];

type Channel = "none" | "proximity" | "world" | "group";

interface PlayerState {
    /** The bridge on the VPS answers. */
    online: boolean;
    /** This player's voice app ("pc" / "android") is linked, undefined = not linked (or iPhone). */
    app: string | undefined;
    /** Mic mode sent to the bridge (MODE). */
    mode: number;
    /** What the HUD / name tag shows. Group wins over world, world over proximity. */
    channel: Channel;
    /** Normal mic is on and talks to people nearby. */
    proximity: boolean;
    /** Normal mic is on in world mode. */
    world: boolean;
    /** Group mic is on (and the player is in a group). */
    group: boolean;
    muted: boolean;
    deafened: boolean;
    talking: boolean;
    groupId: number;
}

export class DogskinMic {
    private readonly _groups = new DogskinGroups();
    private readonly _hud = new Map<string, { text: string, at: number }>();
    private readonly _tags = new Map<string, string>();
    private readonly _showRingUntil = new Map<string, number>();
    private readonly _wasHolding = new Map<string, { mic: boolean, group: boolean }>();
    private _tick = 0;

    constructor(private readonly _bridge: Bridge) {
        system.beforeEvents.startup.subscribe(ev => {
            ev.customCommandRegistry.registerCommand({
                name: "dogskin:mic",
                description: "รับไมค์ DOGSKIN / เปิดเมนูวงไมค์",
                permissionLevel: CommandPermissionLevel.Any,
            }, origin => this.FromCommand(origin, false));
            ev.customCommandRegistry.registerCommand({
                name: "dogskin:groups",
                description: "เมนูกลุ่มเสียง (แอดมิน)",
                permissionLevel: CommandPermissionLevel.GameDirectors,
            }, origin => this.FromCommand(origin, true));
        });

        world.afterEvents.itemUse.subscribe(ev => {
            const player = ev.source;
            const id = ev.itemStack?.typeId;
            if (!(player instanceof Player) || !id) return;
            if ((id === MIC || id === MIC_OFF) && player.isSneaking) {
                // Looking at someone? -> how loud you hear them. Otherwise -> your range menu.
                const target = DogskinMic.LookedAtPlayer(player);
                if (target && VolumeForm) VolumeForm(player, target);
                else this.ShowRangeMenu(player);
            }
            else if ((id === MIC_GROUP || id === MIC_GROUP_OFF) && player.isSneaking) void this._groups.ShowMyGroup(player).catch(() => undefined);
            else if (id === GROUP_MENU) void this._groups.ShowMainMenu(player).catch(() => undefined);
        });

        world.afterEvents.playerSpawn.subscribe(ev => {
            if (!ev.initialSpawn) return;
            // Every session starts with both mics switched off.
            ev.player.setDynamicProperty(MIC_ON_KEY, false);
            ev.player.setDynamicProperty(GROUP_ON_KEY, false);
            system.runTimeout(() => this.GiveStarterItems(ev.player), 60);
        });
        world.afterEvents.playerLeave.subscribe(ev => {
            this._hud.delete(ev.playerId);
            this._tags.delete(ev.playerId);
            this._showRingUntil.delete(ev.playerId);
            this._wasHolding.delete(ev.playerId);
        });

        system.runInterval(() => this.Update(), 2);
    }

    // ---------------------------------------------------------------- settings
    private static Range(player: Player): number | null {
        const v = player.getDynamicProperty(RANGE_KEY);
        return typeof v === "number" ? Math.min(MAX_RANGE, Math.max(1, v)) : null;
    }

    private static WorldMode(player: Player): boolean {
        return player.getDynamicProperty(WORLD_KEY) === true;
    }

    private static HearRange(player: Player): number {
        return DogskinMic.Range(player) ?? DEFAULT_RANGE;
    }

    private static Color(player: Player) {
        const i = player.getDynamicProperty(COLOR_KEY);
        return COLORS[typeof i === "number" && COLORS[i] ? i : 0];
    }

    private static ListMax(player: Player): number {
        const v = player.getDynamicProperty(LIST_KEY);
        return typeof v === "number" && v >= 0 ? Math.min(10, Math.floor(v)) : LIST_DEFAULT;
    }

    private static RingEnabled(player: Player): boolean {
        return player.getDynamicProperty(RING_KEY) !== false;
    }

    // ---------------------------------------------------------------- items
    private static Container(player: Player) {
        return (player.getComponent("minecraft:inventory") as EntityInventoryComponent | undefined)?.container;
    }

    private static Held(player: Player): { main?: string, off?: string } {
        const main = DogskinMic.Container(player)?.getItem(player.selectedSlotIndex)?.typeId;
        let off: string | undefined;
        try {
            off = (player.getComponent("minecraft:equippable") as EntityEquippableComponent | undefined)
                ?.getEquipment(EquipmentSlot.Offhand)?.typeId;
        } catch {
            //Do Nothing
        }
        return {main, off};
    }

    private static Has(player: Player, ...ids: string[]): boolean {
        const inv = DogskinMic.Container(player);
        if (!inv) return false;
        for (let i = 0; i < inv.size; i++) {
            const id = inv.getItem(i)?.typeId;
            if (id && ids.includes(id)) return true;
        }
        const held = DogskinMic.Held(player);
        return !!held.off && ids.includes(held.off);
    }

    private static Give(player: Player, id: string) {
        try {
            DogskinMic.Container(player)?.addItem(new ItemStack(id, 1));
        } catch {
            //Do Nothing
        }
    }

    private GiveStarterItems(player: Player) {
        if (player.getDynamicProperty(GOT_MIC_KEY) !== true && !DogskinMic.Has(player, MIC, MIC_OFF)) {
            DogskinMic.Give(player, MIC_OFF);
            player.setDynamicProperty(GOT_MIC_KEY, true);
        }
        if (IsOperator(player) && player.getDynamicProperty(GOT_MENU_KEY) !== true && !DogskinMic.Has(player, GROUP_MENU)) {
            DogskinMic.Give(player, GROUP_MENU);
            player.setDynamicProperty(GOT_MENU_KEY, true);
        }
    }

    private FromCommand(origin: CustomCommandOrigin, groups: boolean) {
        const player = origin.sourceEntity;
        if (!(player instanceof Player))
            return {status: CustomCommandStatus.Failure, message: "Players only"};
        system.run(() => {
            if (groups) {
                if (!DogskinMic.Has(player, GROUP_MENU)) DogskinMic.Give(player, GROUP_MENU);
                void this._groups.ShowMainMenu(player).catch(() => undefined);
            } else if (!DogskinMic.Has(player, MIC, MIC_OFF)) {
                DogskinMic.Give(player, MIC_OFF);
                player.setDynamicProperty(GOT_MIC_KEY, true);
            } else {
                this.ShowRangeMenu(player);
            }
        });
        return undefined;
    }

    /**
     * The group mic belongs to admins, and to players an admin put in a group. Anyone else (kicked, left, group
     * deleted) has it taken away.
     */
    private MaintainItems(player: Player) {
        const allowed = IsOperator(player) || !!this._groups.Of(player.id);
        if (allowed) {
            if (!DogskinMic.Has(player, MIC_GROUP, MIC_GROUP_OFF)) DogskinMic.Give(player, MIC_GROUP_OFF);
            return;
        }
        const inv = DogskinMic.Container(player);
        if (inv) {
            for (let i = 0; i < inv.size; i++) {
                const id = inv.getItem(i)?.typeId;
                if (id && GROUP_ITEMS.includes(id)) {
                    try {
                        inv.setItem(i, undefined);
                    } catch {
                        //Do Nothing
                    }
                }
            }
        }
        try {
            const eq = player.getComponent("minecraft:equippable") as EntityEquippableComponent | undefined;
            const off = eq?.getEquipment(EquipmentSlot.Offhand)?.typeId;
            if (off && GROUP_ITEMS.includes(off)) eq!.setEquipment(EquipmentSlot.Offhand, undefined);
        } catch {
            //Do Nothing
        }
        if (DogskinMic.GroupOn(player)) player.setDynamicProperty(GROUP_ON_KEY, false);
    }

    /**
     * Toggle on pick-up: every time a mic is brought into the hand (hotbar slot selected, or put in the off hand)
     * its mic flips OFF -> ON or ON -> OFF, and stays that way after you switch to something else, until the
     * next time you pick it up. The group mic can only be switched on while you are in a group.
     */
    private UpdateToggles(player: Player) {
        const {main, off} = DogskinMic.Held(player);
        const holds = (ids: string[]) => (!!main && ids.includes(main)) || (!!off && ids.includes(off));
        const now = {mic: holds(MIC_ITEMS), group: holds(GROUP_ITEMS)};
        const was = this._wasHolding.get(player.id);
        this._wasHolding.set(player.id, now);
        const inGroup = !!this._groups.Of(player.id);
        let changed = false;

        if (was && now.mic && !was.mic) {
            player.setDynamicProperty(MIC_ON_KEY, !DogskinMic.MicOn(player));
            changed = true;
        }
        if (was && now.group && !was.group) {
            player.setDynamicProperty(GROUP_ON_KEY, inGroup && !DogskinMic.GroupOn(player));
            changed = true;
        }
        if (!inGroup && DogskinMic.GroupOn(player)) {
            player.setDynamicProperty(GROUP_ON_KEY, false); // left / kicked from the group
            changed = true;
        }
        return changed;
    }

    private static MicOn(player: Player): boolean {
        return player.getDynamicProperty(MIC_ON_KEY) === true;
    }

    private static GroupOn(player: Player): boolean {
        return player.getDynamicProperty(GROUP_ON_KEY) === true;
    }

    /** Makes every mic item show its mic's state: lit = ON, grey with a red slash = OFF. */
    private UpdateItemStates(player: Player, full: boolean) {
        const inv = DogskinMic.Container(player);
        if (!inv) return;
        const want = (id: string): string | undefined => {
            if (MIC_ITEMS.includes(id)) return DogskinMic.MicOn(player) ? MIC : MIC_OFF;
            if (GROUP_ITEMS.includes(id)) return DogskinMic.GroupOn(player) ? MIC_GROUP : MIC_GROUP_OFF;
            return undefined;
        };
        const fixSlot = (i: number) => {
            const id = inv.getItem(i)?.typeId;
            const w = id ? want(id) : undefined;
            if (w && w !== id) {
                try {
                    inv.setItem(i, new ItemStack(w, 1));
                } catch {
                    //Do Nothing
                }
            }
        };

        fixSlot(player.selectedSlotIndex);
        try {
            const eq = player.getComponent("minecraft:equippable") as EntityEquippableComponent | undefined;
            const offId = eq?.getEquipment(EquipmentSlot.Offhand)?.typeId;
            const w = offId ? want(offId) : undefined;
            if (w && w !== offId) eq!.setEquipment(EquipmentSlot.Offhand, new ItemStack(w, 1));
        } catch {
            //Do Nothing
        }
        if (full) for (let i = 0; i < inv.size; i++) fixSlot(i);
    }

    // ---------------------------------------------------------------- range menu
    private ShowRangeMenu(player: Player) {
        const range = DogskinMic.Range(player);
        const worldMode = DogskinMic.WorldMode(player);
        const color = DogskinMic.Color(player);
        this._showRingUntil.set(player.id, Date.now() + 15_000);
        const current = worldMode ? "§aทั้งโลก" : `§e${range ?? DEFAULT_RANGE} บล็อก`;
        const app = this._bridge.Linked.get(player.name.toLowerCase());
        const link = !this._bridge.Connected() ? "§cเซิร์ฟเสียงยังไม่เชื่อม"
            : app === "pc" ? "§aPC (Mumble + ปลั๊กอิน) ✔" : app === "android" ? "§aAndroid ✔"
                : "§7ยังไม่เชื่อม (หรือใช้ iPhone)";

        const form = new ActionFormData()
            .title("§l§cDOG§eSKIN§r §r- วงไมค์")
            .body(`ตอนนี้: ${current}§r\nสีวงกลม: ${color.code}${color.name}§r\nแอปเสียง: ${link}`);
        for (const p of PRESETS) form.button(`${!worldMode && p === range ? "§a» " : ""}${p} บล็อก`);
        form.button(`${worldMode ? "§a» " : ""}§2ไมค์โลก §r(ทุกคนได้ยิน ไม่ว่าอยู่ที่ไหน)`)
            .button("§eใส่จำนวนบล็อกเอง (1-64)")
            .button(`สีวงกลม: ${color.code}${color.name}`)
            .button(`แสดงวงกลมตอนถือไมค์: ${DogskinMic.RingEnabled(player) ? "§aเปิด" : "§cปิด"}`)
            .button(`ชื่อคนพูดมุมซ้ายบน: ${DogskinMic.ListText(DogskinMic.ListMax(player))}`)
            .button("§7ค่าเริ่มต้นของเซิร์ฟ");

        form.show(player).then(res => {
            if (res.canceled || res.selection === undefined) return;
            const s = res.selection;
            if (s < PRESETS.length) return this.SetRange(player, PRESETS[s]);
            switch (s - PRESETS.length) {
                case 0:
                    player.setDynamicProperty(WORLD_KEY, true);
                    return;
                case 1:
                    return this.ShowCustomRange(player);
                case 2:
                    return this.ShowColorMenu(player);
                case 3:
                    player.setDynamicProperty(RING_KEY, !DogskinMic.RingEnabled(player));
                    return this.ShowRangeMenu(player);
                case 4:
                    return this.ShowListMenu(player);
                case 5:
                    player.setDynamicProperty(WORLD_KEY, false);
                    player.setDynamicProperty(RANGE_KEY, undefined);
                    this._showRingUntil.set(player.id, Date.now() + 6_000);
            }
        }).catch(() => undefined);
    }

    private ShowCustomRange(player: Player) {
        new ModalFormData()
            .title("§l§cDOG§eSKIN§r §r- ใส่ระยะเอง")
            .textField("ระยะเสียง (1-64 บล็อก)", "เช่น 20", {defaultValue: String(DogskinMic.Range(player) ?? "")})
            .show(player)
            .then(res => {
                if (res.canceled || !res.formValues) return;
                const value = Math.round(Number(String(res.formValues[0]).trim()));
                if (Number.isFinite(value) && value >= 1) this.SetRange(player, Math.min(MAX_RANGE, value));
            })
            .catch(() => undefined);
    }

    private static ListText(n: number): string {
        return n === 0 ? "§cไม่แสดง" : `§e${n} คน`;
    }

    /** How many talking names the top-left list may show, so it never covers the screen. */
    private ShowListMenu(player: Player) {
        const cur = DogskinMic.ListMax(player);
        const form = new ActionFormData()
            .title("§l§cDOG§eSKIN§r §r- ชื่อคนพูด")
            .body("ให้มุมซ้ายบนแสดงชื่อคนที่กำลังพูดได้มากสุดกี่คน\nเกินจากนี้จะขึ้นเป็น §7+จำนวนคน§r แทน");
        for (const n of LIST_CHOICES) form.button(`${n === cur ? "§a» " : ""}${n === 0 ? "ไม่แสดงเลย" : `${n} คน`}`);
        form.show(player).then(res => {
            if (res.canceled || res.selection === undefined) return;
            player.setDynamicProperty(LIST_KEY, LIST_CHOICES[res.selection]);
            this._hud.delete(player.id); // redraw now
            this.ShowRangeMenu(player);
        }).catch(() => undefined);
    }

    private ShowColorMenu(player: Player) {
        const form = new ActionFormData().title("§l§cDOG§eSKIN§r §r- สีวงกลม");
        for (const c of COLORS) form.button(`${c.code}■ §r${c.name}`);
        form.show(player).then(res => {
            if (res.canceled || res.selection === undefined) return;
            player.setDynamicProperty(COLOR_KEY, res.selection);
            this._showRingUntil.set(player.id, Date.now() + 6_000);
            this.ShowRangeMenu(player);
        }).catch(() => undefined);
    }

    private SetRange(player: Player, blocks: number) {
        player.setDynamicProperty(WORLD_KEY, false);
        player.setDynamicProperty(RANGE_KEY, blocks);
        this._showRingUntil.set(player.id, Date.now() + 6_000);
    }

    // ---------------------------------------------------------------- state
    private State(player: Player): PlayerState {
        const online = this._bridge.Connected();
        const app = this._bridge.Linked.get(player.name.toLowerCase());
        const g = this._groups.Of(player.id);
        const groupId = g ? g.id : -1;
        const micOn = DogskinMic.MicOn(player);
        const worldMode = DogskinMic.WorldMode(player);
        const proximity = micOn && !worldMode;
        const worldOn = micOn && worldMode;
        const group = DogskinMic.GroupOn(player) && groupId >= 0;

        const channel: Channel = group ? "group" : worldOn ? "world" : proximity ? "proximity" : "none";
        const muted = channel === "none" || player.getDynamicProperty(ADMIN_MUTED_KEY) === true;
        const mode = muted ? MODE.off : channel === "group" ? MODE.group : channel === "world" ? MODE.world : MODE.near;
        const talking = online && !muted && this._bridge.Talking.has(player.name.toLowerCase());
        const deafened = player.getDynamicProperty(ADMIN_DEAFENED_KEY) === true;
        return {online, app, mode, channel, proximity, world: worldOn, group, muted, deafened, talking, groupId};
    }

    /** What the bridge needs to know about this player's mic. */
    public Report(player: Player): { m: number, g: number, r: number, df: boolean } {
        const st = this.State(player);
        return {m: st.mode, g: st.groupId, r: DogskinMic.HearRange(player), df: st.deafened};
    }

    // ---------------------------------------------------------------- loop
    private Update() {
        this._tick++;
        if (this._tick % 2 !== 0) return; // every 4 game ticks
        const players = world.getAllPlayers();
        const states = new Map<string, PlayerState>();
        const full = this._tick % 10 === 0; // once a second
        for (const p of players) {
            try {
                const toggled = this.UpdateToggles(p);
                this.UpdateItemStates(p, full || toggled);
            } catch {
                //Do Nothing
            }
            try {
                states.set(p.id, this.State(p));
            } catch {
                //Do Nothing
            }
        }

        for (const p of players) {
            const st = states.get(p.id);
            if (!st) continue;
            try {
                this.UpdateNameTag(p, st);
                this.UpdateHud(p, st, players, states);
            } catch {
                //Do Nothing
            }
        }

        if (this._tick % 5 === 0) this.DrawRings(players, states); // every 10 game ticks
        if (full) for (const p of players) this.MaintainItems(p); // every second
    }

    private static LookedAtPlayer(player: Player): Player | undefined {
        try {
            for (const hit of player.getEntitiesFromViewDirection({maxDistance: 8})) {
                if (hit.entity instanceof Player && hit.entity.id !== player.id) return hit.entity;
            }
        } catch {
            //Do Nothing
        }
        return undefined;
    }

    /**
     * The name shown in the who's-talking list: the name tag (so names set by other add-ons, like a rename item,
     * show up) without our icons, or the gamertag when the name tag is empty.
     */
    private static DisplayName(player: Player): string {
        let tag = "";
        try {
            tag = (player.nameTag ?? "").replace(/[\uF005-\uF00B]/gu, "").replace(/\s*\n+\s*/g, " ").trim();
        } catch {
            //Do Nothing
        }
        if (tag.replace(/§./g, "").trim() === "") tag = player.name;
        // Keep colour codes, cut after NAME_MAX visible characters so long names do not run across the screen.
        let out = "", visible = 0;
        for (let i = 0; i < tag.length; i++) {
            if (tag[i] === "§" && i + 1 < tag.length) {
                out += tag[i] + tag[i + 1];
                i++;
                continue;
            }
            if (visible >= NAME_MAX) {
                out += "…";
                break;
            }
            out += tag[i];
            visible++;
        }
        return out + "§r";
    }

    private static TagGlyph(st: PlayerState): string {
        if (!st.online) return G.offline;
        if (st.deafened) return G.deaf;
        if (st.muted) return G.muted;
        // Talking in the group is private: people outside the group must not see you talk.
        return st.talking && st.channel !== "group" ? G.talk : G.idle; // speaker with green waves / faded speaker
    }

    /** Adds our status icon at the end of the name tag and keeps whatever other add-ons (ranks, roles) put before it. */
    private UpdateNameTag(player: Player, st: PlayerState) {
        const current = player.nameTag ?? "";
        const glyph = DogskinMic.TagGlyph(st);
        if (this._tags.get(player.id) === current && current.endsWith(glyph)) return;
        let base = current.replace(OUR_TAG_GLYPHS, "").trimEnd();
        if (base === "") base = player.name;
        const tag = `${base} ${glyph}`;
        if (tag !== current) player.nameTag = tag;
        this._tags.set(player.id, tag);
    }

    private UpdateHud(viewer: Player, st: PlayerState, players: Player[], states: Map<string, PlayerState>) {
        // Texture name in textures/ui/dogskin/: [mic mode][speaker] or a single icon.
        let status: string;
        if (!st.online) status = "offline";
        else if (st.deafened) status = "deaf";
        else if (st.muted) status = "muted";
        else {
            const mode = st.channel === "group" ? "group" : st.channel === "world" ? "world" : "on";
            status = `${mode}_${st.talking ? "talk" : "idle"}`;
        }

        // Who is talking that this player can hear: you first while you talk, then the others.
        // Only what you can really hear is listed: a group talk shows up only for that group.
        const names: string[] = [];
        if (st.online && st.talking && !st.deafened) {
            const icon = st.channel === "group" ? `§b${G.group}` : st.channel === "world" ? `§a${G.world}` : `§a${G.talk}`;
            names.push(`${icon} §e${DogskinMic.DisplayName(viewer)}`);
        }
        if (st.online && !st.deafened) {
            for (const s of players) {
                if (s.id === viewer.id) continue;
                const ss = states.get(s.id);
                if (!ss || !ss.talking) continue;
                if (ss.channel === "group") {
                    if (st.groupId >= 0 && ss.groupId === st.groupId) names.push(`§b${G.group} §f${DogskinMic.DisplayName(s)}`);
                } else if (ss.channel === "world") {
                    names.push(`§a${G.world} §f${DogskinMic.DisplayName(s)}`);
                } else if (ss.channel === "proximity" && s.dimension.id === viewer.dimension.id) {
                    const a = s.location, b = viewer.location;
                    const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
                    if (dist <= DogskinMic.HearRange(s) + 1) names.push(`§a${G.talk} §f${DogskinMic.DisplayName(s)}`);
                }
            }
        }
        const max = DogskinMic.ListMax(viewer);
        const lines = names.length > max ? names.slice(0, max) : names;
        if (max > 0 && names.length > max) lines.push(`§7+${names.length - max} คน`);

        const text = `${lines.join("\n")}|${status}`;
        const last = this._hud.get(viewer.id);
        const now = Date.now();
        // Only re-send when something changed (plus a slow refresh), so titles from other add-ons are left alone.
        if (last && last.text === text && now - last.at < 50_000) return;
        viewer.onScreenDisplay.setTitle(HUD_PREFIX + lines.join("\n"), {
            subtitle: HUD_PREFIX + status,
            fadeInDuration: 0,
            stayDuration: 20 * 60,
            fadeOutDuration: 0,
        });
        this._hud.set(viewer.id, {text, at: now});
    }

    private DrawRings(players: Player[], states: Map<string, PlayerState>) {
        const now = Date.now();
        for (const player of players) {
            try {
                const st = states.get(player.id);
                const main = DogskinMic.Held(player).main;
                const holdingMic = !!main && MIC_ITEMS.includes(main);
                const show = (this._showRingUntil.get(player.id) ?? 0) > now || (holdingMic && DogskinMic.RingEnabled(player));
                if (!show || DogskinMic.WorldMode(player)) continue;

                const radius = DogskinMic.HearRange(player);
                const molang = new MolangVariableMap();
                molang.setColorRGB("variable.color", DogskinMic.Color(player).rgb);
                const {x, y, z} = player.location;
                for (const r of [radius - 0.25, radius + 0.25]) {
                    const points = Math.min(220, Math.max(32, Math.round(Math.PI * 2 * r / 0.5)));
                    for (let i = 0; i < points; i++) {
                        const a = (i / points) * Math.PI * 2;
                        try {
                            player.spawnParticle(RING_PARTICLE, {x: x + Math.cos(a) * r, y: y + 0.1, z: z + Math.sin(a) * r}, molang);
                        } catch {
                            //Out of range / unloaded: skip this point
                        }
                    }
                }
            } catch {
                //Do Nothing
            }
        }
    }
}
