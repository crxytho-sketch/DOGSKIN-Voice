import { ModalFormData } from "@minecraft/server-ui";
import { PreviewHead } from "./DogskinFloat";
import { T } from "./DogskinUi";
const DISPLAY_KEY = "dogskin:display";
const LIST_KEY = "dogskin:listMax"; // older setting: how many names the list shows (0 = hidden)
const RING_KEY = "dogskin:ringShow"; // older setting: range ring while holding the mic
export const LIST_CHOICES = [1, 2, 3, 4, 5, 6, 8, 10];
const LIST_DEFAULT = 4;
/** Where the who's-talking list can go (1-based, sent to the resource pack as "L<n>"). */
export const LIST_POSITIONS = ["ซ้ายบน", "ขวาบน", "กลางซ้าย", "กลางขวา", "ซ้ายล่าง", "ขวาล่าง"];
/** Where my status icon can go (1-based, sent to the resource pack as "S<n>."). */
export const HUD_POSITIONS = ["เหนือฮอตบาร์ตรงกลาง", "ซ้ายสุดของฮอตบาร์", "ขวาสุดของฮอตบาร์", "มุมซ้ายบน", "มุมขวาบน", "มุมซ้ายล่าง", "มุมขวาล่าง"];
/** Bottom list positions: names stack upwards, first name nearest the edge. */
export function ListFromBottom(pos) {
    return pos === 5 || pos === 6;
}
function Pos(v, max) {
    return typeof v === "number" && v >= 1 && v <= max ? Math.floor(v) : 1;
}
export const ICON_KINDS = ["talk", "idle", "muted", "world", "group", "deaf", "offline"];
/** New players: only talking (nearby / world / group) and "voice app not linked" are shown. */
const NEW_ICONS = { talk: true, idle: false, muted: false, world: true, group: true, deaf: false, offline: true };
/** Players from before this version keep seeing every icon, like they did. */
const ALL_ICONS = { talk: true, idle: true, muted: true, world: true, group: true, deaf: true, offline: true };
export const ICON_LABEL = {
    talk: "กำลังพูด", idle: "เปิดไมค์ แต่ไม่ได้พูด", muted: "ปิดไมค์", world: "ไมค์โลก", group: "ไมค์กลุ่ม",
    deaf: "ปิดหู (ไม่ได้ยินใคร)", offline: "ยังไม่เชื่อมแอปเสียง",
};
/** Icons above the heads of others: at first only who is talking. */
const HEAD_ICONS = { talk: true, idle: false, muted: false, world: true, group: true, deaf: false, offline: false };
const HEAD_LABEL = { ...ICON_LABEL, world: "กำลังพูดไมค์โลก", group: "กำลังพูดในกลุ่ม" };
const cache = new Map();
export function HasDisplay(player) {
    return typeof player.getDynamicProperty(DISPLAY_KEY) === "string";
}
/** Creates the settings the first time (new player = new defaults, older player = everything as it was). */
export function InitDisplay(player, isNew) {
    if (HasDisplay(player))
        return;
    const d = { all: true, list: true, hud: true, hudPos: 1, listPos: 1, float: false, tag: true, icons: { ...(isNew ? NEW_ICONS : ALL_ICONS) }, mine: { ...ALL_ICONS }, head: { ...HEAD_ICONS } };
    if (player.getDynamicProperty(LIST_KEY) === 0)
        d.list = false;
    SaveDisplay(player, d);
}
export function GetDisplay(player) {
    const hit = cache.get(player.id);
    if (hit)
        return hit;
    let d = { all: true, list: true, hud: true, hudPos: 1, listPos: 1, float: false, tag: true, icons: { ...ALL_ICONS }, mine: { ...ALL_ICONS }, head: { ...HEAD_ICONS } };
    try {
        const raw = player.getDynamicProperty(DISPLAY_KEY);
        if (typeof raw === "string") {
            const p = JSON.parse(raw);
            d = {
                all: p.all !== false, list: p.list !== false, hud: p.hud !== false, float: p.float === true, tag: p.tag !== false,
                hudPos: Pos(p.hudPos, HUD_POSITIONS.length), listPos: Pos(p.listPos, LIST_POSITIONS.length),
                icons: { ...ALL_ICONS }, mine: { ...ALL_ICONS }, head: { ...HEAD_ICONS },
            };
            for (const k of ICON_KINDS)
                if (p.icons && typeof p.icons[k] === "boolean")
                    d.icons[k] = p.icons[k];
            for (const k of ICON_KINDS)
                if (p.mine && typeof p.mine[k] === "boolean")
                    d.mine[k] = p.mine[k];
            // before 2.21 the icons above heads followed the shared list
            for (const k of ICON_KINDS) {
                if (p.head && typeof p.head[k] === "boolean")
                    d.head[k] = p.head[k];
                else if (!p.head && HEAD_ICONS[k])
                    d.head[k] = d.icons[k];
            }
        }
    }
    catch {
        //Keep the defaults
    }
    cache.set(player.id, d);
    return d;
}
export function SaveDisplay(player, d) {
    cache.set(player.id, d);
    player.setDynamicProperty(DISPLAY_KEY, JSON.stringify(d));
}
export function ForgetDisplay(playerId) {
    cache.delete(playerId);
}
export function ListMax(player) {
    const v = player.getDynamicProperty(LIST_KEY);
    return typeof v === "number" && v >= 1 ? Math.min(10, Math.floor(v)) : LIST_DEFAULT;
}
export function RingEnabled(player) {
    return GetDisplay(player).all && player.getDynamicProperty(RING_KEY) !== false;
}
/** Reads a ModalForm answer in order, skipping the empty slots of headers / labels / dividers. */
function Values(values) {
    return values.filter(v => typeof v === "number" || typeof v === "boolean");
}
/** "การแสดงผล". Returns true when the player asked to go on to the icon page. */
export async function ShowDisplayForm(player) {
    const d = GetDisplay(player);
    const max = ListMax(player);
    const maxIndex = Math.max(0, LIST_CHOICES.indexOf(max));
    const form = new ModalFormData();
    const header = (text) => {
        if (typeof form.divider === "function")
            form.divider();
        form.label(`§l§e${text}`);
    };
    form.title(T("การแสดงผล"))
        .toggle("เปิดการแสดงผลทั้งหมด\n§7ปิดอันนี้ = ซ่อนทุกอย่างด้านล่าง", { defaultValue: d.all });
    header("บนจอของฉัน");
    form
        .dropdown("ไอคอนสถานะของฉัน\n§7เลือกได้ว่าให้ขึ้นสถานะไหนบ้าง ในหน้า เลือกไอคอนที่แสดง", ["ปิด", ...HUD_POSITIONS], { defaultValueIndex: d.hud ? d.hudPos : 0 })
        .toggle("รายชื่อคนพูด", { defaultValue: d.list })
        .dropdown("ตำแหน่งรายชื่อ\n§7มุมล่าง = เรียงขึ้นข้างบน", LIST_POSITIONS, { defaultValueIndex: d.listPos - 1 })
        .dropdown("แสดงได้มากสุด", LIST_CHOICES.map(n => `${n} คน`), { defaultValueIndex: maxIndex })
        .toggle("ไอคอนบนหัวคนอื่น\n§7สำหรับคนที่ปิดชื่อผู้เล่นในตั้งค่า เลือกได้ว่าให้ขึ้นอะไรบ้าง ในหน้า เลือกไอคอนที่แสดง", { defaultValue: d.float })
        .toggle("วงกลมตอนถือไมค์", { defaultValue: player.getDynamicProperty(RING_KEY) !== false });
    header("ที่คนอื่นเห็น");
    const res = await form
        .toggle("ไอคอนท้ายชื่อของฉัน", { defaultValue: d.tag })
        .submitButton("บันทึก")
        .show(player);
    if (res.canceled || !res.formValues)
        return "canceled";
    const v = Values(res.formValues);
    if (v.length < 8)
        return "canceled";
    const [all, hudIndex, list, listPosIndex, listIndex, float, ring, tag] = v;
    const hudAt = Number(hudIndex);
    SaveDisplay(player, {
        ...d, all: !!all, list: !!list, float: !!float, tag: !!tag,
        hud: hudAt > 0, hudPos: hudAt > 0 ? hudAt : d.hudPos, listPos: Pos(Number(listPosIndex) + 1, LIST_POSITIONS.length),
    });
    player.setDynamicProperty(LIST_KEY, LIST_CHOICES[Number(listIndex)] ?? LIST_DEFAULT);
    player.setDynamicProperty(RING_KEY, !!ring);
    return "saved";
}
/** The status pictures as letters, the same ones as after a name tag. */
const GLYPH = { idle: "\uF005", talk: "\uF006", offline: "\uF007", muted: "\uF008", group: "\uF009", world: "\uF00A", deaf: "\uF00B" };
/** "เลือกไอคอนที่แสดง": every icon is a switch and all are saved at once, so the window never has to open again. */
export async function ShowIconsForm(player) {
    const d = GetDisplay(player), form = new ModalFormData().title(T("เลือกไอคอนที่แสดง"));
    const part = (text) => {
        if (typeof form.divider === "function")
            form.divider();
        form.label(text);
    };
    form.label("§l§eบนหัวคนอื่น§r\n§7เห็นเฉพาะฉัน ในระยะ 20 บล็อก")
        .toggle("เปิดไอคอนบนหัวคนอื่น", { defaultValue: d.float })
        .toggle("ลองดูไอคอนบนหัวตัวเอง\n§7ตามตัวเรา 20 วิ หลังกดบันทึก เปลี่ยนมุมกล้องดู", { defaultValue: false });
    const sets = [["head", HEAD_LABEL], ["mine", ICON_LABEL], ["icons", ICON_LABEL]];
    for (const [set, label] of sets) {
        if (set === "mine")
            part("§l§eจอของฉัน§r\n§7ไอคอนสถานะของฉัน");
        if (set === "icons")
            part("§l§eท้ายชื่อของฉัน§r\n§7และในรายชื่อคนพูด");
        for (const k of ICON_KINDS)
            form.toggle(`${GLYPH[k]} ${label[k]}`, { defaultValue: d[set][k] });
    }
    const res = await form.submitButton("บันทึก").show(player);
    const v = res.canceled || !res.formValues ? [] : Values(res.formValues);
    if (v.length < 2 + sets.length * ICON_KINDS.length)
        return;
    const next = { ...d, float: !!v[0] };
    sets.forEach(([set], i) => {
        next[set] = Object.fromEntries(ICON_KINDS.map((k, n) => [k, !!v[2 + i * ICON_KINDS.length + n]]));
    });
    SaveDisplay(player, next);
    if (v[1])
        PreviewHead(player);
}
