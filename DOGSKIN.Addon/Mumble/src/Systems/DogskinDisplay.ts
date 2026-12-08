// DOGSKIN display settings: what each player sees on their own screen and what others see on their name tag.
//   Everything on/off, the who's-talking list (on/off + how many names),
//   floating speakers above talkers' heads (for people who hide player names), the range ring, the icon after my name,
//   and which icon kinds are shown at all.
// Saved per player as JSON in one dynamic property.
import {Player} from "@minecraft/server";
import {ModalFormData} from "@minecraft/server-ui";
import {T} from "./DogskinUi";

const DISPLAY_KEY = "dogskin:display";
const LIST_KEY = "dogskin:listMax"; // older setting: how many names the list shows (0 = hidden)
const RING_KEY = "dogskin:ringShow"; // older setting: range ring while holding the mic

export const LIST_CHOICES = [1, 2, 3, 4, 5, 6, 8, 10];
const LIST_DEFAULT = 4;

export type IconKind = "talk" | "idle" | "muted" | "world" | "group" | "deaf" | "offline";
export const ICON_KINDS: IconKind[] = ["talk", "idle", "muted", "world", "group", "deaf", "offline"];

export interface Display {
    all: boolean;    // master switch
    list: boolean;   // who's-talking list, top-left
    hud: boolean;    // (no longer shown: the mic icon above the hotbar was removed in 2.2.9)
    float: boolean;  // floating speakers above talkers' heads
    tag: boolean;    // the icon after MY name, as others see it
    icons: Record<IconKind, boolean>;
}

/** New players: only talking (nearby / world / group) and "voice app not linked" are shown. */
const NEW_ICONS: Record<IconKind, boolean> = {talk: true, idle: false, muted: false, world: true, group: true, deaf: false, offline: true};
/** Players from before this version keep seeing every icon, like they did. */
const ALL_ICONS: Record<IconKind, boolean> = {talk: true, idle: true, muted: true, world: true, group: true, deaf: true, offline: true};

const GLYPH: Record<IconKind, string> = {
    talk: "", idle: "", muted: "", world: "", group: "", deaf: "", offline: "",
};
const ICON_LABEL: Record<IconKind, string> = {
    talk: "กำลังพูด", idle: "เปิดไมค์ แต่ไม่ได้พูด", muted: "ปิดไมค์", world: "ไมค์โลก", group: "ไมค์กลุ่ม",
    deaf: "ปิดหู (ไม่ได้ยินใคร)", offline: "ยังไม่เชื่อมแอปเสียง",
};

const cache = new Map<string, Display>();

export function HasDisplay(player: Player): boolean {
    return typeof player.getDynamicProperty(DISPLAY_KEY) === "string";
}

/** Creates the settings the first time (new player = new defaults, older player = everything as it was). */
export function InitDisplay(player: Player, isNew: boolean) {
    if (HasDisplay(player)) return;
    const d: Display = {all: true, list: true, hud: true, float: false, tag: true, icons: {...(isNew ? NEW_ICONS : ALL_ICONS)}};
    if (player.getDynamicProperty(LIST_KEY) === 0) d.list = false;
    SaveDisplay(player, d);
}

export function GetDisplay(player: Player): Display {
    const hit = cache.get(player.id);
    if (hit) return hit;
    let d: Display = {all: true, list: true, hud: true, float: false, tag: true, icons: {...ALL_ICONS}};
    try {
        const raw = player.getDynamicProperty(DISPLAY_KEY);
        if (typeof raw === "string") {
            const p = JSON.parse(raw);
            d = {
                all: p.all !== false, list: p.list !== false, hud: p.hud !== false, float: p.float === true, tag: p.tag !== false,
                icons: {...ALL_ICONS},
            };
            for (const k of ICON_KINDS) if (p.icons && typeof p.icons[k] === "boolean") d.icons[k] = p.icons[k];
        }
    } catch {
        //Keep the defaults
    }
    cache.set(player.id, d);
    return d;
}

export function SaveDisplay(player: Player, d: Display) {
    cache.set(player.id, d);
    player.setDynamicProperty(DISPLAY_KEY, JSON.stringify(d));
}

export function ForgetDisplay(playerId: string) {
    cache.delete(playerId);
}

export function ListMax(player: Player): number {
    const v = player.getDynamicProperty(LIST_KEY);
    return typeof v === "number" && v >= 1 ? Math.min(10, Math.floor(v)) : LIST_DEFAULT;
}

export function RingEnabled(player: Player): boolean {
    return GetDisplay(player).all && player.getDynamicProperty(RING_KEY) !== false;
}

/** Is this icon kind shown on this player's screen (list, floating speakers) / after this player's name? */
export function IconOn(player: Player, kind: IconKind): boolean {
    return GetDisplay(player).icons[kind];
}

/** Reads a ModalForm answer in order, skipping the empty slots of headers / labels / dividers. */
function Values(values: (string | number | boolean | undefined)[]): (number | boolean)[] {
    return values.filter(v => typeof v === "number" || typeof v === "boolean") as (number | boolean)[];
}

/** "การแสดงผล". Returns true when the player asked to go on to the icon page. */
export async function ShowDisplayForm(player: Player): Promise<"saved" | "icons" | "canceled"> {
    const d = GetDisplay(player);
    const max = ListMax(player);
    const maxIndex = Math.max(0, LIST_CHOICES.indexOf(max));
    const form = new ModalFormData();
    const header = (text: string) => {
        if (typeof (form as unknown as { header?: unknown }).header === "function") form.header(text);
        else form.label(`§l${text}`);
    };
    form.title(T("การแสดงผล"))
        .toggle("เปิดการแสดงผลทั้งหมด\n§7ปิดอันนี้ = ซ่อนทุกอย่างด้านล่าง", {defaultValue: d.all});
    header("บนจอของฉัน");
    form
        .toggle("รายชื่อคนพูดมุมซ้ายบน", {defaultValue: d.list})
        .dropdown("แสดงได้มากสุด", LIST_CHOICES.map(n => `${n} คน`), {defaultValueIndex: maxIndex})
        .toggle("ลำโพงลอยบนหัวคนที่พูด\n§7สำหรับคนที่ปิดชื่อผู้เล่นในตั้งค่า", {defaultValue: d.float})
        .toggle("วงกลมตอนถือไมค์", {defaultValue: player.getDynamicProperty(RING_KEY) !== false})
        .toggle("ไปหน้าเลือกไอคอนที่แสดง หลังกดบันทึก", {defaultValue: false});
    header("ที่คนอื่นเห็น");
    const res = await form
        .toggle("ไอคอนท้ายชื่อของฉัน", {defaultValue: d.tag})
        .submitButton("บันทึก")
        .show(player);
    if (res.canceled || !res.formValues) return "canceled";
    const v = Values(res.formValues);
    if (v.length < 7) return "canceled";
    const [all, list, listIndex, float, ring, icons, tag] = v;
    SaveDisplay(player, {...d, all: !!all, list: !!list, float: !!float, tag: !!tag});
    player.setDynamicProperty(LIST_KEY, LIST_CHOICES[Number(listIndex)] ?? LIST_DEFAULT);
    player.setDynamicProperty(RING_KEY, !!ring);
    return icons ? "icons" : "saved";
}

/** "เลือกไอคอนที่แสดง". */
export async function ShowIconsForm(player: Player): Promise<boolean> {
    const d = GetDisplay(player);
    const form = new ModalFormData()
        .title(T("เลือกไอคอนที่แสดง"))
        .label("ปิดไอคอนไหน จะไม่ขึ้นที่ท้ายชื่อของคุณ มุมซ้ายบน และลำโพงลอย บนจอของคุณ");
    for (const k of ICON_KINDS) form.toggle(`${GLYPH[k]} ${ICON_LABEL[k]}`, {defaultValue: d.icons[k]});
    const res = await form.submitButton("บันทึก").show(player);
    if (res.canceled || !res.formValues) return false;
    const v = Values(res.formValues);
    if (v.length < ICON_KINDS.length) return false;
    const icons = {...d.icons};
    ICON_KINDS.forEach((k, i) => icons[k] = !!v[i]);
    SaveDisplay(player, {...d, icons});
    return true;
}
