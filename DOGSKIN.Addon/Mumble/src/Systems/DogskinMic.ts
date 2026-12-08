// DOGSKIN Mic.
//   Pick up the mic (main hand or off hand)      -> your mic switches ON / OFF and stays that way.
//   Pick up the group mic                         -> only your voice group hears you, anywhere in the world.
//   Sneak + use the mic, or /dogskin:mic          -> mic menu: range, world mic, player volumes, display, ring colour
//   Hold a mic, look at a player, sneak twice     -> how loud you hear that player
//   Sneak + use the group mic                     -> your group (admins: add / kick / manage)
//   Group menu item, /dogskin:groups (operators)  -> create and manage voice groups
// Mic items vanish when dropped, stay on death, come back by themselves when they are gone (/clear, put in a
// chest) and never pile up as copies. A mic that is gone is switched off.
// HUD: who is talking at the top-left, a status icon after every name tag,
// floating speakers (DogskinFloat). Each player picks what they see (DogskinDisplay). No sounds, no chat messages.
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
import {DogskinVolume} from "./DogskinVolume";
import {ForgetDisplay, GetDisplay, HasDisplay, IconKind, InitDisplay, ListMax, RingEnabled, ShowDisplayForm, ShowIconsForm} from "./DogskinDisplay";
import {DogskinFloat, Talker} from "./DogskinFloat";
import {GREEN, T} from "./DogskinUi";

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
const NICK_KEY = "dogskin:nick"; // player: the name tag set by another add-on (rename item), without our icons
const GOT_MIC_KEY = "dogskin:gotMic";
const GOT_MENU_KEY = "dogskin:gotGroupMenu";
const DEFAULT_RANGE = 4;
const OLD_DEFAULT_RANGE = 30; // what players from before 2.2 had when they never picked a range
const MAX_RANGE = 64;
const PRESETS = [4, 8, 12, 15, 24, 32, 64];
const NAME_MAX = 20; // visible characters of a name in the talking list
const HUD_PREFIX = "dskn:";
const RING_PARTICLE = "dogskin:ring_dot";
const ICON = "textures/ui/dogskin/menu/";
const DOUBLE_SNEAK_TICKS = 12; // two sneak presses within 0.6 s
const LOOK_DISTANCE = 8;

const G: Record<IconKind, string> = {
    idle: "", talk: "", offline: "", muted: "", group: "", world: "", deaf: "",
};
/** Every DOGSKIN name-tag glyph, so we can strip ours and keep what other add-ons put in the name tag. */
const OUR_TAG_GLYPHS = /(\s?[-])+$/u;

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

const ABOUT = [
    "§lDOGSKIN Voice§r ทำโดยทีม DOGSKIN",
    "§7ดัดแปลงจาก VoiceCraft (GPL v3) · แอป Android จาก Mumla/Humla (GPL v3) · เสียงผ่าน Mumble (BSD-3)",
    "",
    "§eข้อมูลที่ใช้§r",
    "ชื่อ Xbox, ตำแหน่ง ทิศที่หัน, สถานะไมค์ กลุ่ม ระดับเสียง และสภาพรอบตัว ใช้คำนวณเสียงแบบสด ๆ ไม่เก็บย้อนหลัง ค่าที่ตั้งเองเก็บไว้ในโลกเกม",
    "ไม่อัดเสียง ไม่ขายหรือส่งข้อมูลให้ใคร เซิร์ฟเสียงจดการเข้า-ออก (ชื่อและ IP) ไว้แก้ปัญหาและกันคนป่วน",
    "",
    "§eกติกาเสียง§r",
    "• ห้ามด่า คุกคาม เหยียด หรือพูดลามก",
    "• ห้ามเปิดเพลงหรือเสียงดังรบกวนคนอื่น",
    "• จะไลฟ์หรืออัดเสียงที่มีคนอื่นพูด ต้องบอกก่อน",
    "• ทำผิด แอดมินเตะหรือแบนออกจากห้องเสียงได้",
    "",
    "§eติดต่อ§r ผู้ดูแล DOGSKIN VoiceCraft ทาง Discord",
    "",
    "§7ไม่ใช่ผลิตภัณฑ์ทางการของ Minecraft ไม่ได้รับการรับรองหรือเกี่ยวข้องกับ Mojang หรือ Microsoft",
].join("\n");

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

/** Where a mic item sits. */
type Spot = { kind: "inv", slot: number } | { kind: "off" } | { kind: "cursor" };

export class DogskinMic {
    private readonly _groups = new DogskinGroups();
    private readonly _hud = new Map<string, { text: string, at: number }>();
    private readonly _tags = new Map<string, string>();
    private readonly _showRingUntil = new Map<string, number>();
    private readonly _wasHolding = new Map<string, { mic: boolean, group: boolean }>();
    private readonly _ready = new Set<string>();
    private readonly _sneakAt = new Map<string, number>();
    private readonly _wasSneaking = new Map<string, boolean>();
    private _talkers = new Map<string, Talker>();
    private _states = new Map<string, PlayerState>();
    private _tick = 0;

    constructor(private readonly _bridge: Bridge, private readonly _volume: DogskinVolume) {
        system.beforeEvents.startup.subscribe(ev => {
            ev.customCommandRegistry.registerCommand({
                name: "dogskin:mic",
                description: "รับไมค์ DOGSKIN / เปิดเมนูไมค์",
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
            if (MIC_ITEMS.includes(id) && player.isSneaking) this.ShowMicMenu(player);
            else if (GROUP_ITEMS.includes(id) && player.isSneaking) void this._groups.ShowMyGroup(player).catch(() => undefined);
            else if (id === GROUP_MENU) void this._groups.ShowMainMenu(player).catch(() => undefined);
        });

        // Double sneak while holding a mic and looking at someone -> that player's volume.
        const buttons = (world.afterEvents as unknown as {
            playerButtonInput?: { subscribe(cb: (ev: { player: Player, button: string, newButtonState: string }) => void): unknown }
        }).playerButtonInput;
        if (buttons) {
            buttons.subscribe(ev => {
                if (ev.button === "Sneak" && ev.newButtonState === "Pressed") this.OnSneakPress(ev.player);
            });
        } else {
            system.runInterval(() => this.PollSneak(), 1);
        }

        // A dropped mic disappears; the owner gets it back (switched off) within a second.
        world.afterEvents.entitySpawn.subscribe(ev => {
            try {
                const e = ev.entity;
                if (e.typeId !== "minecraft:item") return;
                const id = (e.getComponent("minecraft:item") as unknown as { itemStack?: ItemStack } | undefined)?.itemStack?.typeId;
                if (id && (MIC_ITEMS.includes(id) || GROUP_ITEMS.includes(id))) e.remove();
            } catch {
                //Do Nothing
            }
        });

        world.afterEvents.playerSpawn.subscribe(ev => {
            if (!ev.initialSpawn) return;
            // Every session starts with both mics switched off.
            ev.player.setDynamicProperty(MIC_ON_KEY, false);
            ev.player.setDynamicProperty(GROUP_ON_KEY, false);
            const player = ev.player;
            system.runTimeout(() => {
                try {
                    if (player.isValid) this.OnJoined(player);
                } catch {
                    //Do Nothing
                }
            }, 60);
        });
        world.afterEvents.playerLeave.subscribe(ev => {
            this._hud.delete(ev.playerId);
            this._tags.delete(ev.playerId);
            this._showRingUntil.delete(ev.playerId);
            this._wasHolding.delete(ev.playerId);
            this._ready.delete(ev.playerId);
            this._sneakAt.delete(ev.playerId);
            this._wasSneaking.delete(ev.playerId);
            ForgetDisplay(ev.playerId);
        });

        this._volume.IsTalking = p => this._states.get(p.id)?.talking === true;
        new DogskinFloat(() => this._talkers);
        system.runInterval(() => this.Update(), 2);
    }

    // ---------------------------------------------------------------- join
    private OnJoined(player: Player) {
        const isNew = player.getDynamicProperty(GOT_MIC_KEY) !== true;
        if (!HasDisplay(player)) {
            // First time on 2.2: players from before keep their range (the old default was 30 blocks).
            if (!isNew && DogskinMic.Range(player) === null) player.setDynamicProperty(RANGE_KEY, OLD_DEFAULT_RANGE);
            InitDisplay(player, isNew);
        }
        this.GiveStarterItems(player);
        // Name set by a rename item / other add-on last time -> put it back.
        const nick = player.getDynamicProperty(NICK_KEY);
        if (typeof nick === "string" && nick !== "") {
            player.nameTag = nick;
            this._tags.delete(player.id);
        }
        this._ready.add(player.id);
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

    // ---------------------------------------------------------------- items
    private static Container(player: Player) {
        return (player.getComponent("minecraft:inventory") as EntityInventoryComponent | undefined)?.container;
    }

    private static Equip(player: Player) {
        try {
            return player.getComponent("minecraft:equippable") as EntityEquippableComponent | undefined;
        } catch {
            return undefined;
        }
    }

    private static Cursor(player: Player): { item?: ItemStack, clear(): void } | undefined {
        try {
            return player.getComponent("minecraft:cursor_inventory") as unknown as { item?: ItemStack, clear(): void } | undefined;
        } catch {
            return undefined;
        }
    }

    private static Held(player: Player): { main?: string, off?: string } {
        const main = DogskinMic.Container(player)?.getItem(player.selectedSlotIndex)?.typeId;
        let off: string | undefined;
        try {
            off = DogskinMic.Equip(player)?.getEquipment(EquipmentSlot.Offhand)?.typeId;
        } catch {
            //Do Nothing
        }
        return {main, off};
    }

    private static HoldingMic(player: Player): boolean {
        const {main, off} = DogskinMic.Held(player);
        const mic = (id?: string) => !!id && (MIC_ITEMS.includes(id) || GROUP_ITEMS.includes(id));
        return mic(main) || mic(off);
    }

    /** Every place (inventory, off hand, item held by the mouse) that has one of these items. */
    private static Find(player: Player, ids: string[]): Spot[] {
        const out: Spot[] = [];
        const inv = DogskinMic.Container(player);
        if (inv) {
            for (let i = 0; i < inv.size; i++) {
                const id = inv.getItem(i)?.typeId;
                if (id && ids.includes(id)) out.push({kind: "inv", slot: i});
            }
        }
        const off = DogskinMic.Held(player).off;
        if (off && ids.includes(off)) out.push({kind: "off"});
        try {
            const c = DogskinMic.Cursor(player)?.item?.typeId;
            if (c && ids.includes(c)) out.push({kind: "cursor"});
        } catch {
            //Do Nothing
        }
        return out;
    }

    private static Has(player: Player, ...ids: string[]): boolean {
        return DogskinMic.Find(player, ids).length > 0;
    }

    private static Remove(player: Player, spot: Spot) {
        try {
            if (spot.kind === "inv") DogskinMic.Container(player)?.setItem(spot.slot, undefined);
            else if (spot.kind === "off") DogskinMic.Equip(player)?.setEquipment(EquipmentSlot.Offhand, undefined);
            else DogskinMic.Cursor(player)?.clear();
        } catch {
            //Do Nothing
        }
    }

    /**
     * A mic item that stays on death. Not locked with the game's item lock (that draws a yellow mark on the slot):
     * a dropped mic vanishes (see the entitySpawn handler) and a missing one comes back by itself instead.
     */
    private static MakeItem(id: string): ItemStack {
        const item = new ItemStack(id, 1);
        if (MIC_ITEMS.includes(id) || GROUP_ITEMS.includes(id)) {
            try {
                item.keepOnDeath = true;
            } catch {
                //Do Nothing
            }
        }
        return item;
    }

    /** Already the right kind of mic item (stays on death, no game item lock)? */
    private static Locked(item: ItemStack | undefined): boolean {
        if (!item) return true;
        try {
            const lock = (item as unknown as { lockMode?: string }).lockMode;
            return item.keepOnDeath === true && (lock === undefined || lock === "none");
        } catch {
            return true;
        }
    }

    private static Give(player: Player, id: string) {
        try {
            DogskinMic.Container(player)?.addItem(DogskinMic.MakeItem(id));
        } catch {
            //Do Nothing
        }
    }

    private GiveStarterItems(player: Player) {
        if (!DogskinMic.Has(player, ...MIC_ITEMS)) {
            DogskinMic.Give(player, MIC_OFF);
            this._wasHolding.delete(player.id);
        }
        player.setDynamicProperty(GOT_MIC_KEY, true);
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
            } else if (!DogskinMic.Has(player, ...MIC_ITEMS)) {
                DogskinMic.Give(player, MIC_OFF);
                this._wasHolding.delete(player.id);
                player.setDynamicProperty(GOT_MIC_KEY, true);
            } else {
                this.ShowMicMenu(player);
            }
        });
        return undefined;
    }

    /**
     * Once a second:
     *  - exactly one normal mic: a missing one comes back (switched off), extra copies are removed
     *  - the group mic belongs to admins and to players an admin put in a group; same rules for them, anyone
     *    else (kicked, left, group deleted) has it taken away
     *  - old unlocked mic items are swapped for locked ones
     */
    private MaintainItems(player: Player) {
        if (!this._ready.has(player.id)) return;
        this.KeepOne(player, MIC_ITEMS, MIC_ON_KEY, MIC_OFF);
        const allowed = IsOperator(player) || !!this._groups.Of(player.id);
        if (allowed) {
            this.KeepOne(player, GROUP_ITEMS, GROUP_ON_KEY, MIC_GROUP_OFF);
        } else {
            for (const spot of DogskinMic.Find(player, GROUP_ITEMS)) DogskinMic.Remove(player, spot);
            if (DogskinMic.GroupOn(player)) player.setDynamicProperty(GROUP_ON_KEY, false);
        }
    }

    private KeepOne(player: Player, ids: string[], onKey: string, give: string) {
        const spots = DogskinMic.Find(player, ids);
        if (spots.length === 0) {
            if (player.getDynamicProperty(onKey) === true) player.setDynamicProperty(onKey, false); // gone = off
            DogskinMic.Give(player, give);
            this._wasHolding.delete(player.id); // a mic landing in the hand is not "picking it up": stays off
            return;
        }
        // Keep the one in the off hand, else the one in the hand, else the first one; remove the rest.
        const rank = (s: Spot) => s.kind === "off" ? 0 : s.kind === "inv" && s.slot === player.selectedSlotIndex ? 1 : s.kind === "inv" ? 2 : 3;
        spots.sort((a, b) => rank(a) - rank(b));
        for (const extra of spots.slice(1)) DogskinMic.Remove(player, extra);
        const keep = spots[0];
        if (keep.kind === "inv") {
            const inv = DogskinMic.Container(player);
            const item = inv?.getItem(keep.slot);
            if (inv && item && !DogskinMic.Locked(item)) {
                try {
                    inv.setItem(keep.slot, DogskinMic.MakeItem(item.typeId));
                } catch {
                    //Do Nothing
                }
            }
        }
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
                    inv.setItem(i, DogskinMic.MakeItem(w));
                } catch {
                    //Do Nothing
                }
            }
        };

        fixSlot(player.selectedSlotIndex);
        try {
            const eq = DogskinMic.Equip(player);
            const offId = eq?.getEquipment(EquipmentSlot.Offhand)?.typeId;
            const w = offId ? want(offId) : undefined;
            if (w && w !== offId) eq!.setEquipment(EquipmentSlot.Offhand, DogskinMic.MakeItem(w));
        } catch {
            //Do Nothing
        }
        if (full) for (let i = 0; i < inv.size; i++) fixSlot(i);
    }

    // ---------------------------------------------------------------- double sneak -> volume
    private OnSneakPress(player: Player) {
        try {
            if (!DogskinMic.HoldingMic(player)) return;
            const now = system.currentTick;
            const last = this._sneakAt.get(player.id);
            if (last !== undefined && now - last <= DOUBLE_SNEAK_TICKS) {
                this._sneakAt.delete(player.id);
                const target = DogskinMic.LookedAtPlayer(player);
                if (target) void this._volume.ShowPerson(player, target);
                return;
            }
            this._sneakAt.set(player.id, now);
        } catch {
            //Do Nothing
        }
    }

    /** Fallback when the game has no button event: watch sneaking every tick. */
    private PollSneak() {
        for (const p of world.getAllPlayers()) {
            try {
                const s = p.isSneaking;
                if (s && this._wasSneaking.get(p.id) === false) this.OnSneakPress(p);
                this._wasSneaking.set(p.id, s);
            } catch {
                //Do Nothing
            }
        }
    }

    private static LookedAtPlayer(player: Player): Player | undefined {
        try {
            for (const hit of player.getEntitiesFromViewDirection({maxDistance: LOOK_DISTANCE})) {
                if (hit.entity instanceof Player && hit.entity.id !== player.id) return hit.entity;
            }
        } catch {
            //Do Nothing
        }
        return undefined;
    }

    // ---------------------------------------------------------------- menus
    private ShowMicMenu(player: Player) {
        const range = DogskinMic.HearRange(player);
        const worldMode = DogskinMic.WorldMode(player);
        const color = DogskinMic.Color(player);
        this._showRingUntil.set(player.id, Date.now() + 15_000);
        const form = new ActionFormData()
            .title(T("DOGSKIN · ไมค์"))
            .button(`วงไมค์: ${range} บล็อก`, ICON + "range")
            .button(`ไมค์โลก: ${worldMode ? "§2เปิด" : "ปิด"}`, ICON + "world")
            .button(GREEN + "ปรับเสียงผู้เล่น", ICON + "volume_w")
            .button("การแสดงผล", ICON + "display")
            .button(`สีวงกลม: ${color.code}${color.name}`, ICON + "palette")
            .button("ค่าเริ่มต้นของเซิร์ฟ", ICON + "reset")
            .button("เกี่ยวกับและกติกา", ICON + "info");
        form.show(player).then(async res => {
            if (res.canceled || res.selection === undefined) return;
            const back = () => this.ShowMicMenu(player);
            switch (res.selection) {
                case 0:
                    return this.ShowRangeMenu(player);
                case 1:
                    player.setDynamicProperty(WORLD_KEY, !worldMode);
                    this._showRingUntil.set(player.id, Date.now() + 6_000);
                    return back();
                case 2:
                    return this._volume.ShowPlayers(player, back);
                case 3: {
                    const r = await ShowDisplayForm(player);
                    if (r === "icons") await ShowIconsForm(player);
                    this._hud.delete(player.id);
                    this._tags.delete(player.id);
                    return r === "canceled" ? undefined : back();
                }
                case 4:
                    return this.ShowColorMenu(player);
                case 5:
                    player.setDynamicProperty(WORLD_KEY, false);
                    player.setDynamicProperty(RANGE_KEY, undefined);
                    this._showRingUntil.set(player.id, Date.now() + 6_000);
                    return back();
                case 6: {
                    const a = await new ActionFormData().title(T("เกี่ยวกับและกติกา")).body(ABOUT).button("ย้อนกลับ", ICON + "back").show(player);
                    return a.canceled ? undefined : back();
                }
            }
        }).catch(() => undefined);
    }

    private ShowRangeMenu(player: Player) {
        const range = DogskinMic.Range(player) ?? DEFAULT_RANGE;
        const worldMode = DogskinMic.WorldMode(player);
        const form = new ActionFormData().title(T("วงไมค์"));
        for (const p of PRESETS) form.button(`${!worldMode && p === range ? "» " : ""}${p} บล็อก`, ICON + "range");
        form.button("เลือกเอง (แถบเลื่อน)", ICON + "slider").button("ย้อนกลับ", ICON + "back");
        form.show(player).then(res => {
            if (res.canceled || res.selection === undefined) return;
            const s = res.selection;
            if (s < PRESETS.length) {
                this.SetRange(player, PRESETS[s]);
                return this.ShowMicMenu(player);
            }
            if (s === PRESETS.length) return this.ShowCustomRange(player);
            return this.ShowMicMenu(player);
        }).catch(() => undefined);
    }

    private ShowCustomRange(player: Player) {
        new ModalFormData()
            .title(T("วงไมค์ · เลือกเอง"))
            .slider("ระยะเสียง (บล็อก)", 1, MAX_RANGE, {valueStep: 1, defaultValue: DogskinMic.HearRange(player)})
            .submitButton("บันทึก")
            .show(player)
            .then(res => {
                if (res.canceled || !res.formValues) return;
                const value = Math.round(Number(res.formValues.find(v => typeof v === "number")));
                if (Number.isFinite(value) && value >= 1) this.SetRange(player, Math.min(MAX_RANGE, value));
                this.ShowMicMenu(player);
            })
            .catch(() => undefined);
    }

    private ShowColorMenu(player: Player) {
        const cur = DogskinMic.Color(player);
        const form = new ActionFormData().title(T("สีวงกลม"));
        for (const c of COLORS) form.button(`${c === cur ? "» " : ""}${c.code}■ §r${c.name}`);
        form.button("ย้อนกลับ", ICON + "back");
        form.show(player).then(res => {
            if (res.canceled || res.selection === undefined) return;
            if (res.selection < COLORS.length) {
                player.setDynamicProperty(COLOR_KEY, res.selection);
                this._showRingUntil.set(player.id, Date.now() + 6_000);
            }
            this.ShowMicMenu(player);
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
        const talkers = new Map<string, Talker>();
        const full = this._tick % 10 === 0; // once a second
        for (const p of players) {
            try {
                const toggled = this.UpdateToggles(p);
                this.UpdateItemStates(p, full || toggled);
            } catch {
                //Do Nothing
            }
            try {
                const st = this.State(p);
                states.set(p.id, st);
                talkers.set(p.id, {
                    talking: st.talking, channel: st.channel, groupId: st.groupId, range: DogskinMic.HearRange(p),
                    online: st.online, deafened: st.deafened,
                });
            } catch {
                //Do Nothing
            }
        }
        this._states = states;
        this._talkers = talkers;

        for (const p of players) {
            const st = states.get(p.id);
            if (!st) continue;
            try {
                if (full) this.RememberNick(p);
                this.UpdateNameTag(p, st);
                this.UpdateHud(p, st, players, states);
            } catch {
                //Do Nothing
            }
        }

        if (this._tick % 5 === 0) this.DrawRings(players); // every 10 game ticks
        if (full) for (const p of players) {
            try {
                this.MaintainItems(p);
            } catch {
                //Do Nothing
            }
        }
    }

    /**
     * Remembers the name another add-on (a rename item) put in the name tag, so it comes back after re-joining.
     * Back to the plain gamertag = no nickname any more.
     */
    private RememberNick(player: Player) {
        if (!this._ready.has(player.id)) return;
        const base = (player.nameTag ?? "").replace(OUR_TAG_GLYPHS, "").trimEnd();
        if (base.replace(/§./g, "").trim() === "") return;
        const nick = base === player.name ? undefined : base;
        const stored = player.getDynamicProperty(NICK_KEY);
        if ((typeof stored === "string" ? stored : undefined) !== nick) player.setDynamicProperty(NICK_KEY, nick);
    }

    /**
     * The name shown in the who's-talking list: the name tag (so names set by other add-ons, like a rename item,
     * show up) without our icons, or the gamertag when the name tag is empty.
     */
    private static DisplayName(player: Player): string {
        let tag = "";
        try {
            tag = (player.nameTag ?? "").replace(/[-]/gu, "").replace(/\s*\n+\s*/g, " ").trim();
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

    private static TagKind(st: PlayerState): IconKind {
        if (!st.online) return "offline";
        if (st.deafened) return "deaf";
        if (st.muted) return "muted";
        // Talking in the group is private: people outside the group must not see you talk.
        return st.talking && st.channel !== "group" ? "talk" : "idle";
    }

    /** Adds our status icon at the end of the name tag and keeps whatever other add-ons (ranks, roles) put before it. */
    private UpdateNameTag(player: Player, st: PlayerState) {
        const current = player.nameTag ?? "";
        const d = GetDisplay(player);
        const kind = DogskinMic.TagKind(st);
        const glyph = d.all && d.tag && d.icons[kind] ? G[kind] : "";
        if (this._tags.get(player.id) === current && (glyph === "" ? !OUR_TAG_GLYPHS.test(current) : current.endsWith(glyph))) return;
        let base = current.replace(OUR_TAG_GLYPHS, "").trimEnd();
        if (base === "") base = player.name;
        const tag = glyph ? `${base} ${glyph}` : base;
        if (tag !== current) player.nameTag = tag;
        this._tags.set(player.id, tag);
    }

    private UpdateHud(viewer: Player, st: PlayerState, players: Player[], states: Map<string, PlayerState>) {
        const d = GetDisplay(viewer);
        // Who is talking that this player can hear: you first while you talk, then the others.
        // Only what you can really hear is listed: a group talk shows up only for that group.
        const names: string[] = [];
        const icon = (kind: IconKind, color: string) => d.icons[kind] ? `${color}${G[kind]} ` : "";
        if (d.all && d.list && st.online && !st.deafened) {
            if (st.talking) {
                const mine = st.channel === "group" ? icon("group", "§b") : st.channel === "world" ? icon("world", "§a") : icon("talk", "§a");
                names.push(`${mine}§e${DogskinMic.DisplayName(viewer)}`);
            }
            for (const s of players) {
                if (s.id === viewer.id) continue;
                const ss = states.get(s.id);
                if (!ss || !ss.talking) continue;
                if (ss.channel === "group") {
                    if (st.groupId >= 0 && ss.groupId === st.groupId) names.push(`${icon("group", "§b")}§f${DogskinMic.DisplayName(s)}`);
                } else if (ss.channel === "world") {
                    names.push(`${icon("world", "§a")}§f${DogskinMic.DisplayName(s)}`);
                } else if (ss.channel === "proximity" && s.dimension.id === viewer.dimension.id) {
                    const a = s.location, b = viewer.location;
                    const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
                    if (dist <= DogskinMic.HearRange(s) + 1) names.push(`${icon("talk", "§a")}§f${DogskinMic.DisplayName(s)}`);
                }
            }
        }
        const max = ListMax(viewer);
        const lines = names.length > max ? names.slice(0, max) : names;
        if (names.length > max) lines.push(`§7+${names.length - max} คน`);

        const text = lines.join("\n");
        const last = this._hud.get(viewer.id);
        const now = Date.now();
        // Only re-send when something changed (plus a slow refresh), so titles from other add-ons are left alone.
        if (last && last.text === text && now - last.at < 50_000) return;
        viewer.onScreenDisplay.setTitle(HUD_PREFIX + lines.join("\n"), {
            subtitle: HUD_PREFIX,
            fadeInDuration: 0,
            stayDuration: 20 * 60,
            fadeOutDuration: 0,
        });
        this._hud.set(viewer.id, {text, at: now});
    }

    private DrawRings(players: Player[]) {
        const now = Date.now();
        for (const player of players) {
            try {
                const main = DogskinMic.Held(player).main;
                const holdingMic = !!main && MIC_ITEMS.includes(main);
                const show = (this._showRingUntil.get(player.id) ?? 0) > now || (holdingMic && RingEnabled(player));
                if (!show || DogskinMic.WorldMode(player)) continue;

                const radius = DogskinMic.HearRange(player);
                const molang = new MolangVariableMap();
                molang.setColorRGB("variable.color", DogskinMic.Color(player).rgb);
                const {x, y, z} = player.location;
                for (const r of [radius - 0.25, radius + 0.25]) {
                    if (r <= 0) continue;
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
