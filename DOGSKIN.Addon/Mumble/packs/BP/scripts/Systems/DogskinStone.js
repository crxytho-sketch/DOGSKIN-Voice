// DOGSKIN communication stone (2.12.0): Hold the stone up, right-click, pick who to call.
//   right-click            open the page / answer            (left hand: sneak twice quickly)
//   sneak + right-click    do not answer                     (left hand: hold sneak)
// Nobody can be called at first: two people hold their stones up, face each other and let the stones touch for a moment,
// then they know each other (like adding a friend). The page "ลืม" makes two stones forget each other.
// The stone shines while the other person speaks. A call goes over the bridge's call channel ("c", "sp", "cm"),
// so the voice server needs nothing new. Admins hand stones out: /give <name> dogskin:stone
import { EnchantmentType, ItemStack, Player, system, world } from "@minecraft/server";
import { uiManager } from "@minecraft/server-ui";
import { Hud } from "./DogskinHud";
import { GREEN, RED, KIND, Menu, Icon } from "./DogskinUi";
const COLOURS = ["yellow", "blue", "green", "red"];
/** The four houses, one for each crystal. */
const HOUSE = { yellow: ["EARTHERIS", "บ้านแห่งปฐพี"], blue: ["AQUARIS", "บ้านแห่งวารี"], green: ["WINDARIS", "บ้านแห่งวายุ"], red: ["FIRAFER", "บ้านแห่งอัคคี"] };
const BLANK = "dogskin:stone";
const ID = "dogskin:stone_";
const GEM = "textures/items/dogskin_stone_";
const RING_MS = 30_000;
const SWAP_MS = 800; // changing hands takes a moment
const LOST_MS = 5_000; // the stone may be on the mouse cursor for a moment
const HOLD_MS = 700; // the light stays through short breaths
const LINKS = "dogskin:stoneLinks"; // player: JSON Link[], whose stones mine has touched
const MAX_LINKS = 100;
const TOUCH = { far: 1.9, high: 1.2, face: 0.6, ticks: 30 };
const ADMIN_MUTED = "dogskin:adminMuted", ADMIN_DEAF = "dogskin:adminDeafened", SELF_DEAF = "dogskin:selfDeaf";
const CHIME = "chime.amethyst_block";
/** The help page of every stone menu. */
const HELP = [
    "§lทำให้รู้จักกัน§r", "ถือผลึกทั้งสองคน หันหน้าเข้าหากัน แล้วเดินเข้าไปให้ผลึกแตะกัน", "",
    "§lเรียก§r", "ถือผลึกแล้วคลิกขวา เลือกชื่อ", "",
    "§lมีคนเรียก§r", "คลิกขวา = รับ\nย่อ + คลิกขวา = ไม่รับ", "",
    "§lระหว่างคุย§r", "ต้องถือผลึกไว้ในมือ (มือไหนก็ได้) เก็บเมื่อไหร่ สายตัดทันที",
].join("\n");
const HANDS = [
    { slot: "Mainhand", key: "r", anim: "animation.dogskin.stone.arm_right", hand: "main" },
    { slot: "Offhand", key: "l", anim: "animation.dogskin.stone.arm_left", hand: "off" },
];
/**
 * The raised arm ends when the hand holds no stone any more. It must be the same text every time: a game keeps the first stop
 * text it got for a player, so an "up" after a "down" (always true) would never show. Two ways to ask, because for other
 * players one of them may answer later. (The grey stone is left out of the second: there "stone" is also the stone block.)
 */
const PutAway = (hand) => `!q.is_item_name_any('slot.weapon.${hand}hand',${[BLANK, ...COLOURS.map(c => ID + c)].map(n => `'${n}'`).join(",")})`
    + COLOURS.map(c => ` && q.get_equipped_item_name('${hand}_hand') != 'stone_${c}'`).join("");
const colourOf = (id) => {
    const c = id?.startsWith(ID) ? id.slice(ID.length) : undefined;
    return c && COLOURS.includes(c) ? c : undefined;
};
const isStone = (id) => id === BLANK || !!colourOf(id);
const wait = (t) => new Promise(r => system.runTimeout(() => r(), t));
const plain = (s) => s.replace(/§./g, "").trim();
export class DogskinStone {
    _hook;
    _calls = new Map(); // player id -> call (both sides point to the same one)
    _s = new Map();
    _open = new Set();
    _tick = 0;
    _warned = false;
    constructor(_hook) {
        this._hook = _hook;
        world.afterEvents.itemUse.subscribe(ev => {
            const p = ev.source;
            if (p instanceof Player && isStone(ev.itemStack?.typeId))
                this.Use(p, p.isSneaking);
        });
        world.afterEvents.playerLeave.subscribe(ev => {
            this.End(ev.playerId, "อีกฝ่ายออกจากเซิร์ฟแล้ว");
            this._s.delete(ev.playerId);
            this._open.delete(ev.playerId);
        });
        world.afterEvents.playerSpawn.subscribe(ev => {
            const s = this.State(ev.player.id);
            s.arms = {};
            s.lit = "";
            if (ev.initialSpawn)
                this.Tidy(ev.player);
            // their game forgot (or never got) the raised arms of the others
            for (const t of [2, 60, 200])
                system.runTimeout(() => {
                    for (const o of this._s.values())
                        for (const a of Object.values(o.arms))
                            a.seen.delete(ev.player.id);
                }, t);
        });
        system.runInterval(() => this.Tick(), 2);
    }
    State(id) {
        let s = this._s.get(id);
        if (!s)
            this._s.set(id, s = { touch: "", touchAt: 0, note: 0, glow: 0, spoke: 0, lost: 0, speaker: false, mute: false, sneakAt: -99, sneaking: false, sneakFrom: 0, lit: "", arms: {}, view: "", refresh: false });
        return s;
    }
    // ---------------------------------------------------------------- bridge
    /**
     * What the voice server must know. `base` = the normal mic. With the normal mic switched off the stone still carries
     * the voice: it is sent as "nearby" with the smallest range (1 block, fading to nothing), so only the person in the stone hears it.
     */
    Report(p, base) {
        const call = this._calls.get(p.id);
        if (!call?.start)
            return {};
        const other = this.Player(this.Other(call, p.id));
        if (!other)
            return {};
        const s = this.State(p.id);
        const out = { c: [other.name], sp: s.speaker, cm: s.mute };
        const silenced = p.getDynamicProperty(ADMIN_MUTED) === true || p.getDynamicProperty(ADMIN_DEAF) === true || p.getDynamicProperty(SELF_DEAF) === true;
        if (base.m === 0 && !s.mute && !silenced) {
            out.m = 1;
            // the range is also how far the speaker of my stone carries
            out.r = s.speaker ? base.r : 1;
        }
        return out;
    }
    // ---------------------------------------------------------------- helpers
    Player(id) {
        return world.getAllPlayers().find(p => p.id === id);
    }
    Other(call, id) {
        return call.from === id ? call.to : call.from;
    }
    Equip(p) {
        return p.getComponent("minecraft:equippable");
    }
    Box(p) {
        return p.getComponent("minecraft:inventory")?.container;
    }
    /** The coloured stone in a hand, right hand first. */
    Held(p) {
        const e = this.Equip(p);
        for (const h of HANDS) {
            const it = e?.getEquipment(h.slot), c = colourOf(it?.typeId);
            if (it && c)
                return { h, it, c };
        }
        return undefined;
    }
    /** Colour of the player's stone wherever they carry it, and the hotbar slot it lies in (-1 = not in the hotbar). */
    Carried(p) {
        const held = this.Held(p);
        if (held)
            return { c: held.c, slot: held.h.key === "r" ? p.selectedSlotIndex : -1 };
        const box = this.Box(p);
        if (!box)
            return undefined;
        for (let i = 0; i < box.size; i++) {
            const c = colourOf(box.getItem(i)?.typeId);
            if (c)
                return { c, slot: i < 9 ? i : -1 };
        }
        return undefined;
    }
    /** A message at the top of the screen (the game's own place for it covers the hotbar). */
    Tell(p, text, ms = 3500) {
        if (!p)
            return;
        this.State(p.id).note = Date.now() + ms;
        Hud.Set(p.id, "R", "R1" + text);
    }
    /** The stone is on the mouse cursor: on its way from one hand to the other. */
    Moving(p) {
        try {
            return isStone(p.getComponent("minecraft:cursor_inventory")?.item?.typeId);
        }
        catch {
            return false;
        }
    }
    Notes(p, pitches, volume = 1) {
        pitches.forEach((pitch, i) => system.runTimeout(() => {
            try {
                p?.playSound(CHIME, { volume, pitch });
            }
            catch {
                //Do Nothing
            }
        }, i * 5));
    }
    // ---------------------------------------------------------------- stones that know each other
    Read(p) {
        try {
            const raw = p.getDynamicProperty(LINKS);
            const a = typeof raw === "string" ? JSON.parse(raw) : [];
            return Array.isArray(a) ? a.filter(l => l && typeof l.i === "string") : [];
        }
        catch {
            return [];
        }
    }
    Save(p, list) {
        p.setDynamicProperty(LINKS, list.length ? JSON.stringify(list.slice(-MAX_LINKS)) : undefined);
    }
    Card(p, old) {
        return { i: p.id, n: p.name, d: this.Cut(this._hook.Name(p), 24), c: this.Carried(p)?.c ?? old?.c ?? "blue" };
    }
    /** My list with today's names and colours. Somebody who has forgotten me drops out as soon as we are both online. */
    Links(p) {
        const old = this.Read(p), now = [];
        for (const l of old) {
            const x = this.Player(l.i);
            if (!x)
                now.push(l);
            else if (this.Read(x).some(q => q.i === p.id))
                now.push(this.Card(x, l));
        }
        if (JSON.stringify(now) !== JSON.stringify(old))
            this.Save(p, now);
        return now;
    }
    Unlink(p, id) {
        this.Save(p, this.Read(p).filter(l => l.i !== id));
        const x = this.Player(id);
        if (x)
            this.Save(x, this.Read(x).filter(l => l.i !== p.id));
    }
    Know(a, b) {
        return this.Read(a).some(l => l.i === b.id) && this.Read(b).some(l => l.i === a.id);
    }
    /** Two people with raised stones, close and facing each other: the stones touch. */
    Touches(now) {
        const ready = [];
        for (const p of world.getAllPlayers()) {
            try {
                if (this._calls.has(p.id) || this._open.has(p.id) || !this.Held(p))
                    continue;
                const l = p.location, a = p.getRotation().y * Math.PI / 180;
                ready.push({ p, x: l.x, y: l.y, z: l.z, vx: -Math.sin(a), vz: Math.cos(a), d: p.dimension.id });
            }
            catch {
                //Player is loading / leaving
            }
        }
        const pair = new Map();
        for (let i = 0; i < ready.length; i++) {
            const a = ready[i];
            let best, far = TOUCH.far;
            for (let k = 0; k < ready.length; k++) {
                const b = ready[k];
                if (k === i || pair.has(a.p.id) || pair.has(b.p.id) || a.d !== b.d || Math.abs(a.y - b.y) > TOUCH.high)
                    continue;
                const dx = b.x - a.x, dz = b.z - a.z, dist = Math.hypot(dx, dz);
                if (dist > far || dist < 0.2)
                    continue;
                if ((dx * a.vx + dz * a.vz) / dist < TOUCH.face || -(dx * b.vx + dz * b.vz) / dist < TOUCH.face)
                    continue;
                if (this.Know(a.p, b.p))
                    continue;
                best = b;
                far = dist;
            }
            if (!best)
                continue;
            pair.set(a.p.id, best.p);
            pair.set(best.p.id, a.p);
        }
        for (const p of world.getAllPlayers()) {
            const s = this.State(p.id), other = pair.get(p.id);
            if (!other) {
                s.touch = "";
                continue;
            }
            if (s.touch !== other.id) {
                s.touch = other.id;
                s.touchAt = this._tick;
            }
            const t = this._tick - s.touchAt;
            if (t % 12 === 0 && t < TOUCH.ticks)
                this.Notes(p, [0.8 + t / 40], 0.7); // rises while the stones touch
            if (t < TOUCH.ticks || p.id > other.id)
                continue;
            this.Join(p, other, now);
        }
    }
    Join(a, b, now) {
        for (const [p, o] of [[a, b], [b, a]]) {
            this.Save(p, [...this.Read(p).filter(l => l.i !== o.id), this.Card(o)]);
            const s = this.State(p.id);
            s.touch = "";
            s.glow = now + 2500;
            this.Notes(p, [1.2, 1.5, 1.9]);
            this.Tell(p, `§eผลึกจำ §f${plain(this._hook.Name(o))}§e ได้แล้ว`);
        }
    }
    // ---------------------------------------------------------------- light on the stone (the item stays the same one)
    static Ench(it) {
        return it.getComponent("minecraft:enchantable");
    }
    Mark(it, on) {
        const e = DogskinStone.Ench(it);
        if (!e || on === e.getEnchantments().length > 0)
            return false;
        if (on)
            e.addEnchantment({ type: new EnchantmentType("unbreaking"), level: 1 });
        else
            e.removeAllEnchantments();
        return true;
    }
    Light(p, on) {
        const held = this.Held(p);
        const want = held ? `${on ? 1 : 0}${held.h.key}${held.c}${held.h.key === "r" ? p.selectedSlotIndex : ""}` : "";
        const s = this.State(p.id);
        if (want === s.lit)
            return;
        const was = s.lit.startsWith("1") && s.lit.slice(1) !== want.slice(1);
        s.lit = want;
        if (was)
            this.Tidy(p, false); // the shining stone went to another slot
        if (!held)
            return;
        try {
            if (this.Mark(held.it, on))
                this.Equip(p)?.setEquipment(held.h.slot, held.it);
        }
        catch (e) {
            if (!this._warned)
                console.warn("[DOGSKIN stone] light: " + e);
            this._warned = true;
        }
    }
    /** Stones that are not in the hand never shine. */
    Tidy(p, all = true) {
        const box = this.Box(p), skip = all ? -1 : p.selectedSlotIndex;
        if (box)
            for (let i = 0; i < box.size; i++) {
                if (i === skip)
                    continue;
                const it = box.getItem(i);
                if (it && colourOf(it.typeId) && this.Mark(it, false))
                    box.setItem(i, it);
            }
        if (!all)
            return;
        const e = this.Equip(p), off = e?.getEquipment("Offhand");
        if (off && colourOf(off.typeId) && this.Mark(off, false))
            e?.setEquipment("Offhand", off);
    }
    // ---------------------------------------------------------------- calls
    Start(p, to) {
        const his = this._calls.get(to.id);
        if (his && !his.start && his.from === to.id && his.to === p.id)
            return this.Answer(p); // both called each other
        if (his) {
            this.Tell(p, `§6${plain(this._hook.Name(to))} คุยอยู่กับคนอื่น`);
            return false;
        }
        if (!this.Carried(to)) {
            this.Tell(p, `§7${plain(this._hook.Name(to))} ไม่ได้พกผลึกแล้ว`);
            return false;
        }
        const call = { from: p.id, to: to.id, at: Date.now(), start: 0 };
        this._calls.set(p.id, call);
        this._calls.set(to.id, call);
        for (const id of [p.id, to.id]) {
            const s = this.State(id);
            s.speaker = s.mute = false;
            s.spoke = s.lost = 0;
        }
        return true;
    }
    Answer(p) {
        const call = this._calls.get(p.id);
        if (!call || call.start || call.to !== p.id)
            return false;
        call.start = Date.now();
        this.ClearHud(p.id);
        for (const id of [call.from, call.to]) {
            this.Notes(this.Player(id), [1.1, 1.6]);
            this.Refresh(id, "call");
        }
        return true;
    }
    /** Ends the call of this player: hang up, refuse, no answer, left the server, lost the stone. */
    End(id, why, mine = "") {
        const call = this._calls.get(id);
        if (!call)
            return;
        const other = this.Other(call, id);
        this._calls.delete(call.from);
        this._calls.delete(call.to);
        for (const x of [id, other]) {
            const s = this.State(x);
            s.speaker = s.mute = false;
            this.ClearHud(x);
            const p = this.Player(x);
            if (!p)
                continue;
            this.Notes(p, [1.5, 1.0]);
            const text = x === id ? mine : why;
            if (text)
                this.Tell(p, "§f" + text);
            this.Refresh(x, "call");
        }
    }
    ClearHud(id) {
        Hud.Set(id, "H", "");
        Hud.Set(id, "R", "");
    }
    // ---------------------------------------------------------------- using the stone
    Use(p, sneaking) {
        const call = this._calls.get(p.id);
        if (call && !call.start && call.to === p.id) {
            if (sneaking)
                this.End(p.id, `${plain(this._hook.Name(p))} ไม่รับสาย`, "ไม่รับสาย");
            else if (this.Held(p) && this.Answer(p))
                system.run(() => void this.Open(p, "call"));
            return;
        }
        const held = this.Held(p);
        system.run(() => void this.Open(p, held ? call ? "call" : "pick" : "color"));
    }
    async Open(p, first) {
        if (this._open.has(p.id) || !p.isValid)
            return;
        this._open.add(p.id);
        try {
            let next = first;
            while (next && p.isValid)
                next = next === "pick" ? await this.Pick(p) : next === "call" ? await this.Talk(p) : await this.Colour(p);
        }
        catch (e) {
            console.warn("[DOGSKIN stone] " + (e?.stack ?? e));
        }
        finally {
            this._open.delete(p.id);
            this.State(p.id).view = "";
            this._hook.RefreshHud(p.id);
        }
    }
    /** Shows a menu and does what was clicked. The answer is the next page; "" = closed. `same` = this page, when something changed. */
    async Show(p, same, menu) {
        const s = this.State(p.id);
        for (let i = 0; i < 60 && p.isValid; i++) {
            s.refresh = false;
            s.view = same;
            const r = await menu.form.show(p);
            s.view = "";
            if (!r.canceled)
                return menu.runs[r.selection]?.() ?? "";
            if (s.refresh)
                return same;
            if (r.cancelationReason !== "UserBusy")
                return "";
            await wait(2);
        }
        return "";
    }
    Refresh(id, view) {
        const s = this.State(id), p = this.Player(id);
        if (!p || s.view !== view)
            return;
        s.refresh = true;
        try {
            uiManager.closeAllForms(p);
        }
        catch {
            s.refresh = false;
        }
    }
    // The pages are ordinary DOGSKIN menus, the same window as the mic menu.
    // ---- whose stone has touched mine: call, forget, help
    async Pick(p) {
        if (this._calls.has(p.id))
            return "call";
        if (!this.Carried(p))
            return "";
        const list = this.Links(p).map(l => {
            const x = this.Player(l.i), st = x && this.Carried(x);
            const busy = !!x && this._calls.has(x.id);
            const free = !!x && !!st && !busy;
            const state = !x ? "ไม่อยู่ในเซิร์ฟ" : !st ? "ไม่ได้พกผลึก" : busy ? "§4คุยอยู่"
                : this._hook.Online() && !this._hook.Linked(x) ? "ยังไม่เปิดแอป" : "§2ว่าง";
            return { l, state, rank: free ? 0 : busy ? 1 : x ? 2 : 3 };
        }).sort((a, b) => a.rank - b.rank || a.l.d.localeCompare(b.l.d, "th"));
        const menu = new Menu(KIND.stone, "ผลึกสื่อสาร").Text(1, list.length ? "กดชื่อเพื่อเรียก" : "ผลึกของคุณยังไม่รู้จักใคร\n\nถือผลึกทั้งสองคน หันหน้าเข้าหากัน แล้วเดินเข้าไปให้ผลึกแตะกัน");
        for (const r of list)
            menu.Add(1, `${this.Cut(r.l.d, 20)}\n§8${r.l.n} · ${r.state}`, GEM + r.l.c, () => {
                const to = this.Player(r.l.i);
                if (to)
                    return this.Start(p, to) ? "call" : "";
                this.Tell(p, `§7${r.l.d} ไม่อยู่ในเซิร์ฟตอนนี้`);
                return "";
            });
        menu.Text(2, list.length ? "กดชื่อเพื่อให้ผลึกลืมคนนี้\nอยากคุยอีก ต้องเอาผลึกมาแตะกันใหม่" : "ยังไม่มีใครให้ลืม");
        for (const r of list)
            menu.Add(2, `${this.Cut(r.l.d, 20)}\n§4กดเพื่อลืม`, GEM + r.l.c, () => {
                this.Unlink(p, r.l.i);
                this.Notes(p, [1.3, 0.9]);
                return "pick";
            });
        // a form needs a button
        menu.Text(3, HELP);
        if (!list.length)
            menu.Add(1, "เข้าใจแล้ว", Icon("back"), () => "");
        return this.Show(p, "pick", menu);
    }
    Cut(n, max) {
        const t = plain(n);
        return t.length > max ? t.slice(0, max - 1) + "…" : t || "?";
    }
    // ---- the call
    async Talk(p) {
        const call = this._calls.get(p.id);
        if (!call)
            return "";
        const other = this.Player(this.Other(call, p.id));
        if (!other)
            return "";
        const s = this.State(p.id), on = !!call.start;
        const min = Math.floor((Date.now() - call.start) / 60_000);
        const again = () => this._calls.has(p.id) ? "call" : "";
        const menu = new Menu(KIND.call, on ? "กำลังคุยผ่านผลึก" : "กำลังเรียก")
            .Text(1, `§l${this.Cut(this._hook.Name(other), 20)}§r\n${on ? min < 1 ? "เพิ่งเริ่มคุย" : `คุยมาแล้ว ${min} นาที` : "รออีกฝ่ายหยิบผลึกขึ้นมา"}`);
        if (on)
            menu.Add(1, `ไมค์: ${s.mute ? "§4ปิด" : "§2เปิด"}`, Icon(s.mute ? "mic_off" : "mic"), () => {
                s.mute = !s.mute;
                return again();
            }).Add(1, `ลำโพง: ${s.speaker ? "§2เปิด" : "ปิด"}\n§8คนข้างๆ ได้ยินด้วย`, Icon("volume"), () => {
                s.speaker = !s.speaker;
                return again();
            });
        menu.Add(1, RED + (on ? "วางสาย" : "เลิกเรียก"), Icon("leave_w"), () => {
            this.End(p.id, `${plain(this._hook.Name(p))} ${call.start ? "ตัดสายแล้ว" : "เลิกเรียกแล้ว"}`, "ตัดสายแล้ว");
            return "";
        }).Text(2, HELP);
        return this.Show(p, "call", menu);
    }
    // ---- a new stone gets its colour: one page for each
    async Colour(p) {
        const menu = new Menu(KIND.colour, "เลือกบ้านของคุณ");
        COLOURS.forEach((c, i) => menu.Text(i + 1, `§l${HOUSE[c][0]}§r\n${HOUSE[c][1]}\nเลือกแล้วเปลี่ยนเองไม่ได้`)
            .Add(i + 1, `${GREEN}เลือก ${HOUSE[c][0]}`, GEM + c, () => {
            const e = this.Equip(p);
            const h = HANDS.find(x => e?.getEquipment(x.slot)?.typeId === BLANK);
            if (!h)
                return "";
            e?.setEquipment(h.slot, new ItemStack(ID + c, 1));
            this.State(p.id).lit = "";
            this.Notes(p, [1.0, 1.3, 1.7]);
            return "pick";
        }));
        return this.Show(p, "color", menu);
    }
    // ---------------------------------------------------------------- loop
    Tick() {
        this._tick += 2;
        const now = Date.now();
        if (this._tick % 4 === 0)
            this.Touches(now);
        for (const p of world.getAllPlayers()) {
            try {
                this.TickPlayer(p, now);
            }
            catch {
                //Player is loading / leaving
            }
        }
    }
    TickPlayer(p, now) {
        const s = this.State(p.id), held = this.Held(p);
        this.Arms(p, s);
        if (s.note && now > s.note) {
            s.note = 0;
            Hud.Set(p.id, "R", "");
        }
        this.Sneak(p, s, held);
        const call = this._calls.get(p.id);
        if (!call) {
            this.Light(p, s.touch !== "" || now < s.glow);
            if (this._tick % 100 === 0)
                this.Tidy(p, false);
            return;
        }
        // Talking or calling: the stone stays in a hand (either one), else the call ends. Being called: it only has to be carried.
        const must = !!call.start || call.from === p.id;
        if (must ? held || this.Moving(p) : this.Carried(p))
            s.lost = 0;
        else if (!s.lost)
            s.lost = now;
        else if (now - s.lost > (must ? SWAP_MS : LOST_MS)) {
            const name = plain(this._hook.Name(p));
            if (must)
                this.End(p.id, `${name} เก็บผลึกแล้ว สายตัดไป`, "ไม่ได้ถือผลึก สายตัดแล้ว");
            else
                this.End(p.id, `${name} ไม่มีผลึกแล้ว`, "ไม่มีผลึกอยู่กับตัว สายหลุดแล้ว");
            return;
        }
        if (call.start) {
            const other = this.Player(this.Other(call, p.id));
            if (other && this._hook.Talking(other) && !this.State(other.id).mute)
                s.spoke = now;
            this.Light(p, now - s.spoke < HOLD_MS);
            return;
        }
        if (call.from === p.id) {
            this.Light(p, false);
            if (now - call.at > RING_MS)
                this.End(p.id, "มีคนเรียก แต่ไม่ได้รับ", "ไม่มีคนรับสาย");
            else if (this._tick % 40 === 0)
                this.Notes(p, [0.9], 0.45);
            return;
        }
        // somebody calls me
        this.Light(p, true);
        if (this._tick % 36 === 0)
            this.Notes(p, [1.1, 1.5]);
        if (this._tick % 6 !== 0)
            return;
        const by = this.Player(call.from), at = this.Carried(p);
        Hud.Set(p.id, "H", at && at.slot >= 0 ? `H${at.slot + 1}.${at.c}` : "");
        const show = held && by && s.view === "";
        if (!show)
            return;
        const how = held.h.key === "r" ? ["คลิกขวา", "ย่อ+คลิกขวา"] : ["ย่อ 2 ที", "ย่อค้าง"];
        this.Tell(p, `§e${this.Cut(this._hook.Name(by), 22)} §7(${by.name})§e เรียกหาคุณ\n§a${how[0]} = รับ   §c${how[1]} = ไม่รับ`, 1000);
    }
    /** The left hand has no right-click in Bedrock: sneak twice = use, hold sneak = refuse. */
    Sneak(p, s, held) {
        const sn = p.isSneaking, left = held?.h.key === "l" || (!held && this.Equip(p)?.getEquipment("Offhand")?.typeId === BLANK);
        if (sn && !s.sneaking) {
            s.sneakFrom = this._tick;
            if (left && this._tick - s.sneakAt <= 10) {
                s.sneakAt = -99;
                this.Use(p, false);
            }
            else
                s.sneakAt = this._tick;
        }
        if (sn && left && this._tick - s.sneakFrom === 30) {
            const call = this._calls.get(p.id);
            if (call && !call.start && call.to === p.id)
                this.Use(p, true);
        }
        s.sneaking = sn;
    }
    /**
     * Raised arm. Started once for the player; everybody near is told a moment later (their game must know the item first),
     * once more after that, and again when they come much closer: a game forgets the pose of a player who was far away.
     */
    Arms(p, s) {
        const e = this.Equip(p);
        let near;
        const Near = () => near ??= p.dimension.getPlayers({ location: p.location, maxDistance: 128 });
        for (const h of HANDS) {
            const key = isStone(e?.getEquipment(h.slot)?.typeId) ? p.dimension.id : "";
            const a = s.arms[h.key] ??= { key: "?", at: 0, seen: new Map() };
            if (key !== a.key) {
                a.key = key;
                a.at = this._tick;
                a.seen.clear();
                if (key)
                    this.Arm(p, h, [p]);
            }
            const age = this._tick - a.at;
            if (!key || age < 4 || (age > 6 && this._tick % 10 !== 0))
                continue;
            const to = [];
            for (const id of a.seen.keys())
                if (!Near().some(v => v.id === id))
                    a.seen.delete(id); // went too far away
            for (const v of Near()) {
                if (v.id === p.id)
                    continue;
                const d = Math.hypot(v.location.x - p.location.x, v.location.y - p.location.y, v.location.z - p.location.z);
                const ring = d < 20 ? 0 : d < 40 ? 1 : d < 72 ? 2 : 3, was = a.seen.get(v.id);
                if (was && ring >= was.ring + 2)
                    was.ring = ring; // walked off: tell them again when they come back
                if (was && ring >= was.ring && (was.again || this._tick - was.at < 30))
                    continue;
                a.seen.set(v.id, { ring, at: this._tick, again: !!was && ring >= was.ring });
                to.push(v);
            }
            if (to.length)
                this.Arm(p, h, to);
        }
    }
    Arm(p, h, players) {
        p.playAnimation(h.anim, { controller: "dogskin_stone_hold_" + h.key, blendOutTime: 0.15, stopExpression: PutAway(h.hand), players });
    }
}
