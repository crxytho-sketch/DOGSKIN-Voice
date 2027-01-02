// DOGSKIN Mic.
//   Pick up the mic (main hand or off hand)      -> your mic switches ON / OFF and stays that way.
//   Pick up the group mic                         -> only your voice group hears you, anywhere in the world.
//   Sneak + use the mic, or /dogskin:mic          -> mic menu: range, world mic, deafen, player volumes, display, ring colour
//   Hold a mic, look at a player, sneak twice     -> how loud you hear that player
//   Sneak + use the group mic                     -> your group (admins: add / kick / manage)
//   Group menu item, /dogskin:groups (operators)  -> create and manage voice groups
// Mic items vanish when dropped or on death, come back by themselves (switched off) when they are gone (/clear, put
// in a chest, died) and never pile up as copies. A mic that is gone is switched off.
// Deafen ("ปิดหู" in the mic menu): hear nobody, both mics off and locked off until you hear again.
// HUD: who is talking and my status icon (each placed where the player picks), a status icon after every name tag,
// speakers above talkers' heads (DogskinFloat). Each player picks what they see (DogskinDisplay). No sounds.
//
// Voice routing: the mic mode, range and group of every player go to the DOGSKIN Bridge (see Report), the voice
// apps (Mumble + DOGSKIN plugin on PC, DOGSKIN Voice on Android) decide from that who they hear and how loud.
import { CommandPermissionLevel, CustomCommandStatus, EquipmentSlot, ItemStack, MolangVariableMap, Player, system, world } from "@minecraft/server";
import { ModalFormData } from "@minecraft/server-ui";
import { DogskinGroups, IsOperator } from "./DogskinGroups";
import { Hud } from "./DogskinHud";
import { ForgetDisplay, GetDisplay, HasDisplay, InitDisplay, ListFromBottom, ListMax, RingEnabled, ShowDisplayForm, ShowIconsForm } from "./DogskinDisplay";
import { DogskinFloat } from "./DogskinFloat";
import { GREEN, RED, KIND, Menu, T, Icon } from "./DogskinUi";
export const MIC = "dogskin:mic_on";
export const MIC_OFF = "dogskin:mic_off";
export const MIC_GROUP = "dogskin:mic_group";
export const MIC_GROUP_OFF = "dogskin:mic_group_off";
/** The same normal mic while "ไมค์โลก" is chosen: green, with a globe. */
export const MIC_WORLD = "dogskin:mic_world";
export const MIC_WORLD_OFF = "dogskin:mic_world_off";
const MIC_ITEMS = [MIC, MIC_OFF, MIC_WORLD, MIC_WORLD_OFF];
const GROUP_ITEMS = [MIC_GROUP, MIC_GROUP_OFF];
const MIC_ON_KEY = "dogskin:micOn"; // player: boolean, the normal mic is switched on
const GROUP_ON_KEY = "dogskin:groupMicOn"; // player: boolean, the group mic is switched on
export const GROUP_MENU = "dogskin:group_menu";
export const ADMIN_MUTED_KEY = "dogskin:adminMuted";
export const ADMIN_DEAFENED_KEY = "dogskin:adminDeafened";
export const MODE = { off: 0, near: 1, world: 2, group: 3 };
const RANGE_KEY = "dogskin:micRange"; // player: number, unset = server default
const WORLD_KEY = "dogskin:micWorld"; // player: boolean, talk to the whole world
const SELF_DEAF_KEY = "dogskin:selfDeaf"; // player: true = deafened themself (hear nobody, mics stay off)
const DEAF_PREV_KEY = "dogskin:deafPrev"; // player: JSON {mic, group}, the mics before deafening, put back after
const COLOR_KEY = "dogskin:ringColor";
const NICK_KEY = "dogskin:nick"; // player: the name tag set by another add-on (rename item), without our icons
const GOT_MIC_KEY = "dogskin:gotMic";
const GOT_MENU_KEY = "dogskin:gotGroupMenu";
const DEFAULT_RANGE = 4;
const OLD_DEFAULT_RANGE = 30; // what players from before 2.2 had when they never picked a range
const MAX_RANGE = 64;
const PRESETS = [4, 8, 12, 15, 24, 32, 64];
const MY_RANGES_KEY = "dogskin:myRanges"; // player: JSON, their own list for the quick change, unset = PRESETS
const MY_RANGES_MAX = 5;
const NAME_MAX = 20; // visible characters of a name in the talking list
const RING_PARTICLE = "dogskin:ring_dot";
const DOUBLE_SNEAK_TICKS = 12; // two sneak presses within 0.6 s
const LOOK_DISTANCE = 8;
const G = {
    idle: "", talk: "", offline: "", muted: "", group: "", world: "", deaf: "",
};
/** Every DOGSKIN name-tag glyph, so we can strip ours and keep what other add-ons put in the name tag. */
const OUR_TAG_GLYPHS = /(\s?[-])+$/u;
const COLORS = [
    { name: "แดง DOGSKIN", code: "§c", rgb: { red: 0.9, green: 0.08, blue: 0.1 } },
    { name: "เขียว", code: "§a", rgb: { red: 0.3, green: 1.0, blue: 0.3 } },
    { name: "ฟ้า", code: "§b", rgb: { red: 0.25, green: 0.85, blue: 1.0 } },
    { name: "น้ำเงิน", code: "§9", rgb: { red: 0.2, green: 0.4, blue: 1.0 } },
    { name: "ม่วง", code: "§d", rgb: { red: 0.75, green: 0.35, blue: 1.0 } },
    { name: "ชมพู", code: "§d", rgb: { red: 1.0, green: 0.4, blue: 0.7 } },
    { name: "ส้ม", code: "§6", rgb: { red: 1.0, green: 0.55, blue: 0.1 } },
    { name: "เหลือง", code: "§e", rgb: { red: 1.0, green: 0.92, blue: 0.2 } },
    { name: "ขาว", code: "§f", rgb: { red: 1.0, green: 1.0, blue: 1.0 } },
];
const ABOUT = [
    "§lDOGSKIN Voice§r ทำโดยทีม DOGSKIN",
    "ดัดแปลงจาก VoiceCraft (GPL v3) · แอป Android จาก Mumla/Humla (GPL v3) · เสียงผ่าน Mumble (BSD-3)",
    "",
    "§lข้อมูลที่ใช้§r",
    "ชื่อ Xbox, ตำแหน่ง ทิศที่หัน, สถานะไมค์ กลุ่ม ระดับเสียง และสภาพรอบตัว ใช้คำนวณเสียงแบบสด ๆ ไม่เก็บย้อนหลัง ค่าที่ตั้งเองเก็บไว้ในโลกเกม",
    "ไม่อัดเสียง ไม่ขายหรือส่งข้อมูลให้ใคร เซิร์ฟเสียงจดการเข้า-ออก (ชื่อและ IP) ไว้แก้ปัญหาและกันคนป่วน",
    "",
    "§lติดต่อ§r ผู้ดูแล DOGSKIN VoiceCraft ทาง Discord",
    "",
    "ไม่ใช่ผลิตภัณฑ์ทางการของ Minecraft ไม่ได้รับการรับรองหรือเกี่ยวข้องกับ Mojang หรือ Microsoft",
].join("\n");
export class DogskinMic {
    _bridge;
    _volume;
    _groups = new DogskinGroups();
    _tags = new Map();
    _showRingUntil = new Map();
    _wasHolding = new Map();
    _deafToldAt = new Map();
    _fullToldAt = new Map();
    _ready = new Set();
    _sneakAt = new Map();
    _wasSneaking = new Map();
    _talkers = new Map();
    _states = new Map();
    _scroll = new Map();
    _usedAt = new Map();
    _tick = 0;
    /** A short message at the top of the screen (main.js connects it to the crystal's message line). */
    Note = () => undefined;
    constructor(_bridge, _volume) {
        this._bridge = _bridge;
        this._volume = _volume;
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
            if (!(player instanceof Player) || !id)
                return;
            if (MIC_ITEMS.includes(id) && player.isSneaking)
                this.ShowMicMenu(player);
            else if (MIC_ITEMS.includes(id))
                this.NextRange(player);
            else if (GROUP_ITEMS.includes(id) && player.isSneaking)
                void this._groups.ShowMyGroup(player).catch(() => undefined);
            else if (id === GROUP_MENU)
                void this._groups.ShowMainMenu(player).catch(() => undefined);
        });
        // Double sneak while holding a mic and looking at someone -> that player's volume.
        const buttons = world.afterEvents.playerButtonInput;
        if (buttons) {
            buttons.subscribe(ev => {
                if (ev.button === "Sneak" && ev.newButtonState === "Pressed")
                    this.OnSneakPress(ev.player);
            });
        }
        else {
            system.runInterval(() => this.PollSneak(), 1);
        }
        // A dropped mic disappears; the owner gets it back (switched off) within a second.
        world.afterEvents.entitySpawn.subscribe(ev => {
            try {
                const e = ev.entity;
                if (e.typeId !== "minecraft:item")
                    return;
                const id = e.getComponent("minecraft:item")?.itemStack?.typeId;
                if (id && (MIC_ITEMS.includes(id) || GROUP_ITEMS.includes(id)))
                    e.remove();
            }
            catch {
                //Do Nothing
            }
        });
        world.afterEvents.playerSpawn.subscribe(ev => {
            if (!ev.initialSpawn)
                return;
            // Every session starts with both mics switched off.
            ev.player.setDynamicProperty(MIC_ON_KEY, false);
            ev.player.setDynamicProperty(GROUP_ON_KEY, false);
            if (DogskinMic.SelfDeaf(ev.player))
                ev.player.setDynamicProperty(DEAF_PREV_KEY, undefined);
            const player = ev.player;
            system.runTimeout(() => {
                try {
                    if (player.isValid)
                        this.OnJoined(player);
                }
                catch {
                    //Do Nothing
                }
            }, 60);
        });
        world.afterEvents.playerLeave.subscribe(ev => {
            this._tags.delete(ev.playerId);
            this._showRingUntil.delete(ev.playerId);
            this._wasHolding.delete(ev.playerId);
            this._deafToldAt.delete(ev.playerId);
            this._fullToldAt.delete(ev.playerId);
            this._ready.delete(ev.playerId);
            this._sneakAt.delete(ev.playerId);
            this._scroll.delete(ev.playerId);
            this._usedAt.delete(ev.playerId);
            this._wasSneaking.delete(ev.playerId);
            ForgetDisplay(ev.playerId);
        });
        this._volume.IsTalking = p => this._states.get(p.id)?.talking === true;
        new DogskinFloat(() => this._talkers);
        system.runInterval(() => this.Update(), 2);
        system.runInterval(() => this.QuickRange(), 1);
    }
    // ---------------------------------------------------------------- join
    OnJoined(player) {
        const isNew = player.getDynamicProperty(GOT_MIC_KEY) !== true;
        if (!HasDisplay(player)) {
            // First time on 2.2: players from before keep their range (the old default was 30 blocks).
            if (!isNew && DogskinMic.Range(player) === null)
                player.setDynamicProperty(RANGE_KEY, OLD_DEFAULT_RANGE);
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
    static Range(player) {
        const v = player.getDynamicProperty(RANGE_KEY);
        return typeof v === "number" ? Math.min(MAX_RANGE, Math.max(1, v)) : null;
    }
    /** The ranges of the quick change, from narrow to wide: the player's own list, or ours. */
    static Ranges(player) {
        try {
            const own = JSON.parse(player.getDynamicProperty(MY_RANGES_KEY) ?? "null");
            if (Array.isArray(own) && own.length && own.every(v => Number.isInteger(v) && v >= 1 && v <= MAX_RANGE))
                return own;
        }
        catch {
            //Ours
        }
        return PRESETS;
    }
    static WorldMode(player) {
        return player.getDynamicProperty(WORLD_KEY) === true;
    }
    static HearRange(player) {
        return DogskinMic.Range(player) ?? DEFAULT_RANGE;
    }
    static Color(player) {
        const i = player.getDynamicProperty(COLOR_KEY);
        return COLORS[typeof i === "number" && COLORS[i] ? i : 0];
    }
    // ---------------------------------------------------------------- items
    static Container(player) {
        return player.getComponent("minecraft:inventory")?.container;
    }
    static Equip(player) {
        try {
            return player.getComponent("minecraft:equippable");
        }
        catch {
            return undefined;
        }
    }
    static Cursor(player) {
        try {
            return player.getComponent("minecraft:cursor_inventory");
        }
        catch {
            return undefined;
        }
    }
    static Held(player) {
        const main = DogskinMic.Container(player)?.getItem(player.selectedSlotIndex)?.typeId;
        let off;
        try {
            off = DogskinMic.Equip(player)?.getEquipment(EquipmentSlot.Offhand)?.typeId;
        }
        catch {
            //Do Nothing
        }
        return { main, off };
    }
    static HoldingMic(player) {
        const { main, off } = DogskinMic.Held(player);
        const mic = (id) => !!id && (MIC_ITEMS.includes(id) || GROUP_ITEMS.includes(id));
        return mic(main) || mic(off);
    }
    /** Every place (inventory, off hand, item held by the mouse) that has one of these items. */
    static Find(player, ids) {
        const out = [];
        const inv = DogskinMic.Container(player);
        if (inv) {
            for (let i = 0; i < inv.size; i++) {
                const id = inv.getItem(i)?.typeId;
                if (id && ids.includes(id))
                    out.push({ kind: "inv", slot: i });
            }
        }
        const off = DogskinMic.Held(player).off;
        if (off && ids.includes(off))
            out.push({ kind: "off" });
        try {
            const c = DogskinMic.Cursor(player)?.item?.typeId;
            if (c && ids.includes(c))
                out.push({ kind: "cursor" });
        }
        catch {
            //Do Nothing
        }
        return out;
    }
    static Has(player, ...ids) {
        return DogskinMic.Find(player, ids).length > 0;
    }
    static Remove(player, spot) {
        try {
            if (spot.kind === "inv")
                DogskinMic.Container(player)?.setItem(spot.slot, undefined);
            else if (spot.kind === "off")
                DogskinMic.Equip(player)?.setEquipment(EquipmentSlot.Offhand, undefined);
            else
                DogskinMic.Cursor(player)?.clear();
        }
        catch {
            //Do Nothing
        }
    }
    /**
     * A plain mic item. No "keep on death" (that adds a "not lost on death" line to the item) and no game item lock
     * (that draws a yellow mark on the slot): a dropped mic vanishes (see the entitySpawn handler) and a missing one
     * comes back by itself, switched off, within a second (also after dying).
     */
    static MakeItem(id) {
        return new ItemStack(id, 1);
    }
    /**
     * Already the right kind of mic item (no "keep on death", no game item lock, no custom name)?
     * Older mic items get swapped, also the renamed ones from 2.2.15.
     */
    static Locked(item) {
        if (!item)
            return true;
        try {
            const lock = item.lockMode;
            return item.keepOnDeath !== true && !item.nameTag && (lock === undefined || lock === "none");
        }
        catch {
            return true;
        }
    }
    /** False when the inventory is full: the item did not fit. */
    static Give(player, id) {
        try {
            const inv = DogskinMic.Container(player);
            return !!inv && inv.addItem(DogskinMic.MakeItem(id)) === undefined;
        }
        catch {
            return false;
        }
    }
    /** The mic could not come back: say why, now and then. */
    TellFull(player, what) {
        if (Date.now() - (this._fullToldAt.get(player.id) ?? 0) < 30_000)
            return;
        this._fullToldAt.set(player.id, Date.now());
        player.sendMessage(`§e[DOGSKIN] กระเป๋าเต็ม ${what}กลับมาไม่ได้§f เว้นช่องว่าง 1 ช่อง แล้วจะกลับมาเอง`);
    }
    GiveStarterItems(player) {
        if (!DogskinMic.Has(player, ...MIC_ITEMS)) {
            DogskinMic.Give(player, MIC_OFF);
            this._wasHolding.delete(player.id);
        }
        player.setDynamicProperty(GOT_MIC_KEY, true);
        if (IsOperator(player) && player.getDynamicProperty(GOT_MENU_KEY) !== true && !DogskinMic.Has(player, GROUP_MENU)) {
            if (DogskinMic.Give(player, GROUP_MENU))
                player.setDynamicProperty(GOT_MENU_KEY, true); // else: again at the next visit
        }
    }
    FromCommand(origin, groups) {
        const player = origin.sourceEntity;
        if (!(player instanceof Player))
            return { status: CustomCommandStatus.Failure, message: "Players only" };
        system.run(() => {
            if (groups) {
                if (!DogskinMic.Has(player, GROUP_MENU))
                    DogskinMic.Give(player, GROUP_MENU);
                void this._groups.ShowMainMenu(player).catch(() => undefined);
            }
            else if (!DogskinMic.Has(player, ...MIC_ITEMS)) {
                if (!DogskinMic.Give(player, MIC_OFF))
                    this.TellFull(player, "ไมค์");
                this._wasHolding.delete(player.id);
                player.setDynamicProperty(GOT_MIC_KEY, true);
            }
            else {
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
    MaintainItems(player) {
        if (!this._ready.has(player.id))
            return;
        this.KeepOne(player, MIC_ITEMS, MIC_ON_KEY, MIC_OFF);
        const allowed = IsOperator(player) || !!this._groups.Of(player.id);
        if (allowed) {
            this.KeepOne(player, GROUP_ITEMS, GROUP_ON_KEY, MIC_GROUP_OFF);
        }
        else {
            for (const spot of DogskinMic.Find(player, GROUP_ITEMS))
                DogskinMic.Remove(player, spot);
            if (DogskinMic.GroupOn(player))
                player.setDynamicProperty(GROUP_ON_KEY, false);
        }
    }
    KeepOne(player, ids, onKey, give) {
        const spots = DogskinMic.Find(player, ids);
        if (spots.length === 0) {
            if (player.getDynamicProperty(onKey) === true)
                player.setDynamicProperty(onKey, false); // gone = off
            if (!DogskinMic.Give(player, give))
                this.TellFull(player, ids === GROUP_ITEMS ? "ไมค์กลุ่ม" : "ไมค์");
            this._wasHolding.delete(player.id); // a mic landing in the hand is not "picking it up": stays off
            return;
        }
        // Keep the one in the off hand, else the one in the hand, else the first one; remove the rest.
        const rank = (s) => s.kind === "off" ? 0 : s.kind === "inv" && s.slot === player.selectedSlotIndex ? 1 : s.kind === "inv" ? 2 : 3;
        spots.sort((a, b) => rank(a) - rank(b));
        for (const extra of spots.slice(1))
            DogskinMic.Remove(player, extra);
        const keep = spots[0];
        if (keep.kind === "inv") {
            const inv = DogskinMic.Container(player);
            const item = inv?.getItem(keep.slot);
            if (inv && item && !DogskinMic.Locked(item)) {
                try {
                    inv.setItem(keep.slot, DogskinMic.MakeItem(item.typeId));
                }
                catch {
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
    UpdateToggles(player) {
        const { main, off } = DogskinMic.Held(player);
        const holds = (ids) => (!!main && ids.includes(main)) || (!!off && ids.includes(off));
        const now = { mic: holds(MIC_ITEMS), group: holds(GROUP_ITEMS) };
        const was = this._wasHolding.get(player.id);
        this._wasHolding.set(player.id, now);
        const inGroup = !!this._groups.Of(player.id);
        let changed = false;
        const deaf = DogskinMic.SelfDeaf(player);
        if (was && now.mic && !was.mic) {
            if (deaf)
                this.TellDeaf(player);
            player.setDynamicProperty(MIC_ON_KEY, !deaf && !DogskinMic.MicOn(player));
            changed = true;
        }
        if (was && now.group && !was.group) {
            if (deaf)
                this.TellDeaf(player);
            player.setDynamicProperty(GROUP_ON_KEY, !deaf && inGroup && !DogskinMic.GroupOn(player));
            changed = true;
        }
        if (deaf && (DogskinMic.MicOn(player) || DogskinMic.GroupOn(player))) {
            player.setDynamicProperty(MIC_ON_KEY, false);
            player.setDynamicProperty(GROUP_ON_KEY, false);
            changed = true;
        }
        if (!inGroup && DogskinMic.GroupOn(player)) {
            player.setDynamicProperty(GROUP_ON_KEY, false); // left / kicked from the group
            changed = true;
        }
        return changed;
    }
    /** Deafened by the player themself (the admin deafen is separate: ADMIN_DEAFENED_KEY). */
    static SelfDeaf(player) {
        return player.getDynamicProperty(SELF_DEAF_KEY) === true;
    }
    TellDeaf(player) {
        const now = Date.now();
        if (now - (this._deafToldAt.get(player.id) ?? 0) < 3000)
            return;
        this._deafToldAt.set(player.id, now);
        player.sendMessage("§cปิดหูอยู่ §7· เปิดหูก่อนถึงจะเปิดไมค์ได้ (เมนูไมค์ → เปิดหู)");
    }
    /** "ปิดหู" / "เปิดหู" in the mic menu. Deafening switches both mics off; hearing again puts them back. */
    ToggleDeaf(player) {
        if (!DogskinMic.SelfDeaf(player)) {
            player.setDynamicProperty(DEAF_PREV_KEY, JSON.stringify({ mic: DogskinMic.MicOn(player), group: DogskinMic.GroupOn(player) }));
            player.setDynamicProperty(MIC_ON_KEY, false);
            player.setDynamicProperty(GROUP_ON_KEY, false);
            player.setDynamicProperty(SELF_DEAF_KEY, true);
            player.sendMessage("§eปิดหูแล้ว §7· ไม่ได้ยินใคร และไมค์ปิดจนกว่าจะเปิดหู");
            return;
        }
        if (player.getDynamicProperty(ADMIN_DEAFENED_KEY) === true) {
            player.sendMessage("§cแอดมินปิดหูคุณไว้ §7· เปิดหูเองไม่ได้จนกว่าแอดมินจะเปิดให้");
        }
        let prev = {};
        try {
            const raw = player.getDynamicProperty(DEAF_PREV_KEY);
            if (typeof raw === "string")
                prev = JSON.parse(raw);
        }
        catch {
            //Nothing to put back
        }
        player.setDynamicProperty(SELF_DEAF_KEY, undefined);
        player.setDynamicProperty(DEAF_PREV_KEY, undefined);
        player.setDynamicProperty(MIC_ON_KEY, prev.mic === true);
        player.setDynamicProperty(GROUP_ON_KEY, prev.group === true && !!this._groups.Of(player.id));
        player.sendMessage("§aเปิดหูแล้ว");
    }
    static MicOn(player) {
        return player.getDynamicProperty(MIC_ON_KEY) === true;
    }
    static GroupOn(player) {
        return player.getDynamicProperty(GROUP_ON_KEY) === true;
    }
    /** Makes every mic item show its mic's state: lit = ON, grey with a red slash = OFF. */
    UpdateItemStates(player, full) {
        const inv = DogskinMic.Container(player);
        if (!inv)
            return;
        const want = (id) => {
            if (MIC_ITEMS.includes(id)) {
                const on = DogskinMic.MicOn(player);
                return DogskinMic.WorldMode(player) ? on ? MIC_WORLD : MIC_WORLD_OFF : on ? MIC : MIC_OFF;
            }
            if (GROUP_ITEMS.includes(id))
                return DogskinMic.GroupOn(player) ? MIC_GROUP : MIC_GROUP_OFF;
            return undefined;
        };
        const fixSlot = (i) => {
            const id = inv.getItem(i)?.typeId;
            const w = id ? want(id) : undefined;
            if (w && w !== id) {
                try {
                    inv.setItem(i, DogskinMic.MakeItem(w));
                }
                catch {
                    //Do Nothing
                }
            }
        };
        fixSlot(player.selectedSlotIndex);
        try {
            const eq = DogskinMic.Equip(player);
            const offId = eq?.getEquipment(EquipmentSlot.Offhand)?.typeId;
            const w = offId ? want(offId) : undefined;
            if (w && w !== offId)
                eq.setEquipment(EquipmentSlot.Offhand, DogskinMic.MakeItem(w));
        }
        catch {
            //Do Nothing
        }
        if (full)
            for (let i = 0; i < inv.size; i++)
                fixSlot(i);
    }
    // ---------------------------------------------------------------- quick range
    /** Right click with the normal mic: the next range, after the widest the narrowest again. A held button counts once. */
    NextRange(player) {
        const now = system.currentTick, last = this._usedAt.get(player.id) ?? -99;
        this._usedAt.set(player.id, now);
        if (now - last <= 5)
            return;
        const range = DogskinMic.HearRange(player), list = DogskinMic.Ranges(player);
        // from "ไมค์โลก" the first click only goes back to the own range
        const to = DogskinMic.WorldMode(player) ? range : list.find(v => v > range) ?? list[0];
        this.SetRange(player, to);
        this.Told(player, to, "");
    }
    Told(player, range, extra) {
        this.Note(player, `§eวงไมค์ §f${range} บล็อก${extra}`, 1500);
        player.playSound("random.click", { volume: 0.4, pitch: 0.8 + Math.max(0, DogskinMic.Ranges(player).indexOf(range)) * 0.12 });
    }
    /**
     * Hold the normal mic in the hand, keep sneaking and turn the mouse wheel (or tap the slot beside it, or the shoulder
     * buttons): the range goes one step up / down and the hand stays on the mic. Only a move to a slot nearby counts, so a
     * number key still takes you to another item. Every tick, before the mic could notice that it was put away.
     */
    QuickRange() {
        for (const p of world.getAllPlayers()) {
            try {
                const slot = p.selectedSlotIndex, s = this._scroll.get(p.id), now = system.currentTick;
                if (!p.isSneaking) {
                    if (s)
                        this._scroll.delete(p.id);
                    continue;
                }
                if (!s) {
                    const id = DogskinMic.Container(p)?.getItem(slot)?.typeId;
                    this._scroll.set(p.id, { base: id && MIC_ITEMS.includes(id) ? slot : -1, last: slot, at: -99 });
                    continue;
                }
                if (s.base < 0 || slot === s.base)
                    continue;
                // while the wheel keeps turning, the game counts on from the slot it had, not from the mic
                const from = now - s.at <= 4 && s.last !== slot ? s.last : s.base;
                const step = ((slot - from + 13) % 9) - 4;
                if (Math.abs(step) > 2) {
                    s.base = -1; // a jump: they want that item
                    continue;
                }
                const id = DogskinMic.Container(p)?.getItem(s.base)?.typeId;
                if (!id || !MIC_ITEMS.includes(id)) {
                    s.base = -1;
                    continue;
                }
                p.selectedSlotIndex = s.base;
                s.last = slot;
                s.at = now;
                this.StepRange(p, -step);
            }
            catch {
                //Player is loading / leaving
            }
        }
    }
    StepRange(player, step) {
        const now = DogskinMic.HearRange(player), list = DogskinMic.Ranges(player);
        let i = step > 0 ? list.findIndex(v => v > now) : list.filter(v => v < now).length - 1;
        if (i >= 0)
            i = Math.min(list.length - 1, Math.max(0, i + step - Math.sign(step)));
        const to = i < 0 ? now : list[i];
        this.SetRange(player, to);
        this.Told(player, to, i < 0 ? step > 0 ? " §7(กว้างสุด)" : " §7(แคบสุด)" : "");
    }
    // ---------------------------------------------------------------- double sneak -> volume
    OnSneakPress(player) {
        try {
            if (!DogskinMic.HoldingMic(player))
                return;
            const now = system.currentTick;
            const last = this._sneakAt.get(player.id);
            if (last !== undefined && now - last <= DOUBLE_SNEAK_TICKS) {
                this._sneakAt.delete(player.id);
                const target = DogskinMic.LookedAtPlayer(player);
                if (target)
                    void this._volume.ShowPerson(player, target);
                return;
            }
            this._sneakAt.set(player.id, now);
        }
        catch {
            //Do Nothing
        }
    }
    /** Fallback when the game has no button event: watch sneaking every tick. */
    PollSneak() {
        for (const p of world.getAllPlayers()) {
            try {
                const s = p.isSneaking;
                if (s && this._wasSneaking.get(p.id) === false)
                    this.OnSneakPress(p);
                this._wasSneaking.set(p.id, s);
            }
            catch {
                //Do Nothing
            }
        }
    }
    static LookedAtPlayer(player) {
        try {
            for (const hit of player.getEntitiesFromViewDirection({ maxDistance: LOOK_DISTANCE })) {
                if (hit.entity instanceof Player && hit.entity.id !== player.id)
                    return hit.entity;
            }
        }
        catch {
            //Do Nothing
        }
        return undefined;
    }
    // ---------------------------------------------------------------- menus
    /** One window, five pages with their names on the left. A click is applied at once and the window closes; nothing has to open again. */
    ShowMicMenu(player) {
        const range = DogskinMic.HearRange(player), worldMode = DogskinMic.WorldMode(player);
        const color = DogskinMic.Color(player), deaf = DogskinMic.SelfDeaf(player);
        this._showRingUntil.set(player.id, Date.now() + 15_000);
        const menu = new Menu(KIND.mic, "DOGSKIN · ไมค์");
        const text = (tab, t) => menu.Text(tab, t);
        const add = (tab, t, icon, run) => menu.Add(tab, t, icon, run);
        const refresh = () => {
            Hud.Resync(player.id);
            this._tags.delete(player.id);
        };
        text(1, `ไมค์ของฉัน · ${worldMode ? "ไมค์โลก" : `วง ${range} บล็อก`}`);
        add(1, `ไมค์โลก: ${worldMode ? "§2เปิด" : "ปิด"}`, Icon("world"), () => {
            player.setDynamicProperty(WORLD_KEY, !worldMode);
            this.UpdateItemStates(player, true);
            this._showRingUntil.set(player.id, Date.now() + 6_000);
            this.Note(player, worldMode ? "§fปิดไมค์โลกแล้ว" : "§aเปิดไมค์โลกแล้ว");
        });
        add(1, deaf ? RED + "ปิดหูอยู่ · กดเพื่อเปิดหู" : "ปิดหู (ไม่ได้ยินใคร)", Icon(deaf ? "hear_w" : "deaf"), () => {
            this.ToggleDeaf(player);
            refresh();
        });
        add(1, `เสียงคนอื่น: ${this._volume.MasterOf(player)}%`, Icon("volume"), () => this._volume.ShowMaster(player));
        add(1, "การแสดงผล", Icon("display"), async () => {
            await ShowDisplayForm(player);
            refresh();
        });
        add(1, "เลือกไอคอนที่แสดง", Icon("st_on"), async () => {
            await ShowIconsForm(player);
            refresh();
        });
        text(5, "อื่นๆ");
        add(5, "ค่าเริ่มต้นของเซิร์ฟ", Icon("reset"), () => {
            player.setDynamicProperty(WORLD_KEY, false);
            player.setDynamicProperty(RANGE_KEY, undefined);
            this._showRingUntil.set(player.id, Date.now() + 6_000);
            this.Note(player, `§eวงไมค์ §f${DEFAULT_RANGE} บล็อก`);
        });
        text(5, ABOUT);
        text(2, "เปลี่ยนเร็ว: ถือไมค์แล้วคลิกขวา");
        for (const p of DogskinMic.Ranges(player)) {
            const now = !worldMode && p === range;
            add(2, now ? `${GREEN}${p} บล็อก (ใช้อยู่)` : `${p} บล็อก`, Icon(now ? "range_w" : "range"), () => {
                this.SetRange(player, p);
                this.Note(player, `§eวงไมค์ §f${p} บล็อก`);
            });
        }
        add(2, "เลือกเอง (แถบเลื่อน)", Icon("slider"), () => this.ShowCustomRange(player));
        add(2, "ตั้งชุดเปลี่ยนเร็วของฉัน", Icon("star"), () => this.ShowMyRanges(player));
        const people = this._volume.Rows(player);
        text(3, `ผู้เล่นออนไลน์ (${people.length - 1})`);
        for (const r of people)
            add(3, r.text, r.icon, r.run);
        text(4, "สีวงกลมของฉัน");
        COLORS.forEach((c, i) => add(4, `${c.name}${c === color ? "\n§2ใช้อยู่" : ""}`, Icon("c_" + i), () => {
            player.setDynamicProperty(COLOR_KEY, i);
            this._showRingUntil.set(player.id, Date.now() + 6_000);
        }));
        menu.Show(player).catch(() => undefined);
    }
    ShowCustomRange(player) {
        new ModalFormData()
            .title(T("วงไมค์ · เลือกเอง"))
            .slider("ระยะเสียง (บล็อก)", 1, MAX_RANGE, { valueStep: 1, defaultValue: DogskinMic.HearRange(player) })
            .submitButton("บันทึก")
            .show(player)
            .then(res => {
            if (res.canceled || !res.formValues)
                return;
            const value = Math.round(Number(res.formValues.find(v => typeof v === "number")));
            if (Number.isFinite(value) && value >= 1)
                this.SetRange(player, Math.min(MAX_RANGE, value));
            this.Note(player, `§eวงไมค์ §f${DogskinMic.HearRange(player)} บล็อก`);
        })
            .catch(() => undefined);
    }
    /** The player's own list for the quick change (right click, or sneak + wheel). */
    ShowMyRanges(player) {
        const list = DogskinMic.Ranges(player), own = list !== PRESETS;
        const form = new ModalFormData().title(T("ชุดเปลี่ยนเร็วของฉัน"))
            .label("§7ใช้ตอนคลิกขวาที่ไมค์ หรือย่อแล้วหมุนเมาส์\nเลื่อนเป็น 0 = ไม่ใช้ช่องนั้น ระบบเรียงจากแคบไปกว้างให้");
        for (let i = 0; i < MY_RANGES_MAX; i++)
            form.slider(`ระยะที่ ${i + 1} (บล็อก)`, 0, MAX_RANGE, { valueStep: 1, defaultValue: list[i] ?? 0 });
        form.toggle("กลับไปใช้ชุดเดิมของเซิร์ฟ\n§7" + PRESETS.join(" · "), { defaultValue: false })
            .submitButton("บันทึก")
            .show(player)
            .then(res => {
            if (res.canceled || !res.formValues)
                return;
            const picked = [...new Set(res.formValues.filter(v => typeof v === "number").map(v => Math.round(v)).filter(v => v >= 1 && v <= MAX_RANGE))].sort((a, b) => a - b);
            const reset = res.formValues.some(v => v === true);
            if (!reset && !picked.length) {
                this.Note(player, "§cต้องมีอย่างน้อย 1 ระยะ ยังใช้ชุดเดิม");
                return;
            }
            // Saved as it was opened: somebody who never made a list keeps all of ours.
            if (!reset && !own && picked.join() === PRESETS.slice(0, MY_RANGES_MAX).join())
                return;
            player.setDynamicProperty(MY_RANGES_KEY, reset ? undefined : JSON.stringify(picked));
            this.Note(player, `§eเปลี่ยนเร็ว §f${DogskinMic.Ranges(player).join(" · ")}`, 3000);
        })
            .catch(() => undefined);
    }
    SetRange(player, blocks) {
        player.setDynamicProperty(WORLD_KEY, false);
        player.setDynamicProperty(RANGE_KEY, blocks);
        this._showRingUntil.set(player.id, Date.now() + 6_000);
    }
    // ---------------------------------------------------------------- state
    State(player) {
        const online = this._bridge.Connected();
        const app = this._bridge.Linked.get(player.name.toLowerCase());
        const g = this._groups.Of(player.id);
        const groupId = g ? g.id : -1;
        const micOn = DogskinMic.MicOn(player);
        const worldMode = DogskinMic.WorldMode(player);
        const proximity = micOn && !worldMode;
        const worldOn = micOn && worldMode;
        const group = DogskinMic.GroupOn(player) && groupId >= 0;
        const channel = group ? "group" : worldOn ? "world" : proximity ? "proximity" : "none";
        const selfDeaf = DogskinMic.SelfDeaf(player);
        const muted = channel === "none" || selfDeaf || player.getDynamicProperty(ADMIN_MUTED_KEY) === true;
        const mode = muted ? MODE.off : channel === "group" ? MODE.group : channel === "world" ? MODE.world : MODE.near;
        const talking = online && !muted && this._bridge.Talking.has(player.name.toLowerCase());
        const deafened = selfDeaf || player.getDynamicProperty(ADMIN_DEAFENED_KEY) === true;
        return { online, app, mode, channel, proximity, worldMode, world: worldOn, group, muted, deafened, talking, groupId };
    }
    /** Sends everything on the game screen again (after a menu closes). */
    RefreshHud(id) {
        Hud.Resync(id);
    }
    /** What the bridge needs to know about this player's mic. */
    Report(player) {
        const st = this.State(player);
        return { m: st.mode, g: st.groupId, r: DogskinMic.HearRange(player), df: st.deafened };
    }
    // ---------------------------------------------------------------- loop
    Update() {
        this._tick++;
        if (this._tick % 2 !== 0)
            return; // every 4 game ticks
        const players = world.getAllPlayers();
        const states = new Map();
        const talkers = new Map();
        const full = this._tick % 10 === 0; // once a second
        for (const p of players) {
            try {
                const toggled = this.UpdateToggles(p);
                this.UpdateItemStates(p, full || toggled);
            }
            catch {
                //Do Nothing
            }
            try {
                const st = this.State(p);
                states.set(p.id, st);
                talkers.set(p.id, {
                    kind: DogskinMic.TagKind(st),
                    talking: st.talking, channel: st.channel, groupId: st.groupId, range: DogskinMic.HearRange(p),
                    online: st.online, deafened: st.deafened,
                });
            }
            catch {
                //Do Nothing
            }
        }
        this._states = states;
        this._talkers = talkers;
        for (const p of players) {
            const st = states.get(p.id);
            if (!st)
                continue;
            try {
                if (full)
                    this.RememberNick(p);
                this.UpdateNameTag(p, st);
                this.UpdateHud(p, st, players, states);
            }
            catch {
                //Do Nothing
            }
        }
        if (this._tick % 5 === 0)
            this.DrawRings(players); // every 10 game ticks
        if (full)
            for (const p of players) {
                try {
                    this.MaintainItems(p);
                }
                catch {
                    //Do Nothing
                }
            }
    }
    /**
     * Remembers the name another add-on (a rename item) put in the name tag, so it comes back after re-joining.
     * Back to the plain gamertag = no nickname any more.
     */
    RememberNick(player) {
        if (!this._ready.has(player.id))
            return;
        const base = (player.nameTag ?? "").replace(OUR_TAG_GLYPHS, "").trimEnd();
        if (base.replace(/§./g, "").trim() === "")
            return;
        const nick = base === player.name ? undefined : base;
        const stored = player.getDynamicProperty(NICK_KEY);
        if ((typeof stored === "string" ? stored : undefined) !== nick)
            player.setDynamicProperty(NICK_KEY, nick);
    }
    /**
     * The name shown in the who's-talking list: the name tag (so names set by other add-ons, like a rename item,
     * show up) without our icons, or the gamertag when the name tag is empty.
     */
    static DisplayName(player) {
        let tag = "";
        try {
            tag = (player.nameTag ?? "").replace(/[-]/gu, "").replace(/\s*\n+\s*/g, " ").trim();
        }
        catch {
            //Do Nothing
        }
        if (tag.replace(/§./g, "").trim() === "")
            tag = player.name;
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
    static TagKind(st) {
        if (!st.online)
            return "offline";
        if (st.deafened)
            return "deaf";
        if (st.muted)
            return "muted";
        // Talking in the group is private: people outside the group must not see you talk.
        return st.talking && st.channel !== "group" ? "talk" : "idle";
    }
    /** Adds our status icon at the end of the name tag and keeps whatever other add-ons (ranks, roles) put before it. */
    UpdateNameTag(player, st) {
        const current = player.nameTag ?? "";
        const d = GetDisplay(player);
        const kind = DogskinMic.TagKind(st);
        const glyph = d.all && d.tag && d.icons[kind] ? G[kind] : "";
        if (this._tags.get(player.id) === current && (glyph === "" ? !OUR_TAG_GLYPHS.test(current) : current.endsWith(glyph)))
            return;
        let base = current.replace(OUR_TAG_GLYPHS, "").trimEnd();
        if (base === "")
            base = player.name;
        const tag = glyph ? `${base} ${glyph}` : base;
        if (tag !== current)
            player.nameTag = tag;
        this._tags.set(player.id, tag);
    }
    UpdateHud(viewer, st, players, states) {
        const d = GetDisplay(viewer);
        // Who is talking that this player can hear: you first while you talk, then the others.
        // Only what you can really hear is listed: a group talk shows up only for that group.
        const names = [];
        const icon = (kind, color) => d.icons[kind] ? `${color}${G[kind]} ` : "";
        if (d.all && d.list && st.online && !st.deafened) {
            if (st.talking) {
                const mine = st.channel === "group" ? icon("group", "§b") : st.channel === "world" ? icon("world", "§a") : icon("talk", "§a");
                names.push(`${mine}§e${DogskinMic.DisplayName(viewer)}`);
            }
            for (const s of players) {
                if (s.id === viewer.id)
                    continue;
                const ss = states.get(s.id);
                if (!ss || !ss.talking)
                    continue;
                if (ss.channel === "group") {
                    if (st.groupId >= 0 && ss.groupId === st.groupId)
                        names.push(`${icon("group", "§b")}§f${DogskinMic.DisplayName(s)}`);
                }
                else if (ss.channel === "world") {
                    names.push(`${icon("world", "§a")}§f${DogskinMic.DisplayName(s)}`);
                }
                else if (ss.channel === "proximity" && s.dimension.id === viewer.dimension.id) {
                    const a = s.location, b = viewer.location;
                    const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
                    if (dist <= DogskinMic.HearRange(s) + 1)
                        names.push(`${icon("talk", "§a")}§f${DogskinMic.DisplayName(s)}`);
                }
            }
        }
        const max = ListMax(viewer);
        const lines = names.length > max ? names.slice(0, max) : names;
        if (names.length > max)
            lines.push(`§7+${names.length - max} คน`);
        // Bottom corners: the list stacks upwards, so the first name sits nearest the screen edge.
        if (ListFromBottom(d.listPos))
            lines.reverse();
        // The resource pack picks the place from a code right after "dskn:": "L<n>" for the list (title),
        // "S<n>." for my status icon (subtitle, followed by a texture name in textures/ui/dogskin/).
        Hud.Set(viewer.id, "L", lines.length ? `L${d.listPos}` + lines.join("\n") : "");
        // My own status icon: the player picks which statuses it shows (display menu).
        Hud.Set(viewer.id, "S", d.all && d.hud && d.mine[DogskinMic.StatusKind(st)] ? `S${d.hudPos}.` + DogskinMic.StatusTexture(st) : "");
    }
    static StatusKind(st) {
        if (!st.online)
            return "offline";
        if (st.deafened)
            return "deaf";
        if (st.muted)
            return "muted";
        if (st.channel === "group" || st.channel === "world")
            return st.channel;
        return st.talking ? "talk" : "idle";
    }
    /** [mic mode]_[talk/idle] or a single icon, as in textures/ui/dogskin/. */
    static StatusTexture(st) {
        if (!st.online)
            return "offline";
        if (st.deafened)
            return "deaf";
        if (st.muted)
            return st.worldMode ? "world_off" : "muted";
        const mode = st.channel === "group" ? "group" : st.channel === "world" ? "world" : "on";
        return `${mode}_${st.talking ? "talk" : "idle"}`;
    }
    DrawRings(players) {
        const now = Date.now();
        for (const player of players) {
            try {
                const main = DogskinMic.Held(player).main;
                const holdingMic = !!main && MIC_ITEMS.includes(main);
                const show = (this._showRingUntil.get(player.id) ?? 0) > now || (holdingMic && RingEnabled(player));
                if (!show || DogskinMic.WorldMode(player))
                    continue;
                const radius = DogskinMic.HearRange(player);
                const molang = new MolangVariableMap();
                molang.setColorRGB("variable.color", DogskinMic.Color(player).rgb);
                const { x, y, z } = player.location;
                for (const r of [radius - 0.25, radius + 0.25]) {
                    if (r <= 0)
                        continue;
                    const points = Math.min(220, Math.max(32, Math.round(Math.PI * 2 * r / 0.5)));
                    for (let i = 0; i < points; i++) {
                        const a = (i / points) * Math.PI * 2;
                        try {
                            player.spawnParticle(RING_PARTICLE, { x: x + Math.cos(a) * r, y: y + 0.1, z: z + Math.sin(a) * r }, molang);
                        }
                        catch {
                            //Out of range / unloaded: skip this point
                        }
                    }
                }
            }
            catch {
                //Do Nothing
            }
        }
    }
}
