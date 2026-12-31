// DOGSKIN menu look. Every DOGSKIN form title starts with MARK (formatting codes only, so nothing shows); the
// "Menu Style" resource pack draws forms with that mark in the DOGSKIN style and leaves every other form (game,
// other add-ons) alone. Without that pack, or when a UI pack wins, forms simply look normal: one list with everything.
import { ActionFormData } from "@minecraft/server-ui";
export const MARK = "§d§g§s§r";
/** Button colour marks, also invisible: green = confirm / chosen now, red = delete, leave, hang up. White text. */
export const GREEN = "§2§2§r§f";
export const RED = "§4§4§r§f";
/** Which names stand on the left (title mark) and how many. The names and their pictures are in dogskin_form.json (tab_1 ... tab_5). */
const K = (mark, tabs) => `§5§${mark}§r` + [2, 3, 4, 5].filter(i => i <= tabs).map(i => `§${i}§c§r`).join("");
export const KIND = { mic: K("1", 5), group: K("2", 5), groups: K("3", 2), mine: K("4", 2), stone: K("6", 3), call: K("7", 2), colour: K("8", 4) };
/** In front of a button or text: the page (1-5) it belongs to. */
export function P(tab) {
    return `§${tab}§b§r`;
}
export function T(title) {
    return MARK + title;
}
/** Menu icons: our own pictures (dark on light buttons, names ending in _w are white for green and red ones). */
export function Icon(name) {
    return "textures/ui/dogskin/menu/" + name;
}
/** One window with page names on the left. All pages are in one form, so changing page needs no new window. */
export class Menu {
    form;
    runs = [];
    constructor(kind, title) {
        this.form = new ActionFormData().title(MARK + kind + title);
    }
    Text(tab, text) {
        if (typeof this.form.label === "function")
            this.form.label(P(tab) + text);
        return this;
    }
    Add(tab, text, icon, run) {
        this.form.button(P(tab) + text, icon);
        this.runs.push(run);
        return this;
    }
    /** Shows it and does what was clicked. Closed = undefined. */
    async Show(player) {
        const r = await this.form.show(player);
        return r.canceled || r.selection === undefined ? undefined : await this.runs[r.selection]?.();
    }
}
