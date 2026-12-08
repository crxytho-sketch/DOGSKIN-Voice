// DOGSKIN menu look. Every DOGSKIN form title starts with MARK (formatting codes only, so nothing shows); the
// "Menu Style" resource pack draws forms with that mark in the DOGSKIN style and leaves every other form (game,
// other add-ons) alone. Without that pack, or when a UI pack wins, forms simply look normal.
export const MARK = "§d§g§s§r";
/** Button colour marks, also invisible: a green or red button in the DOGSKIN style. */
export const GREEN = "§2§2§r";
export const RED = "§4§4§r";

export function T(title: string): string {
    return MARK + title;
}
