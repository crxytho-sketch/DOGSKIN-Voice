// DOGSKIN status (main pack).
//   /dogskin:status  (everyone)  is the voice server linked, whose voice app is linked
// /dogskin:setup <ip> <key> [port] lives in the "DOGSKIN Voice - Mumble Link" pack (dedicated servers only).
import { CommandPermissionLevel, CustomCommandStatus, Player, system, world } from "@minecraft/server";
/** Keep in step with the pack manifests and the dogskin.rp / dogskin.style lines in the resource packs' texts. */
export const DOGSKIN_VERSION = "2.25.0";
export class DogskinSetup {
    _bridge;
    constructor(_bridge) {
        this._bridge = _bridge;
        system.beforeEvents.startup.subscribe(ev => {
            ev.customCommandRegistry.registerCommand({
                name: "dogskin:status",
                description: "ดูว่าเสียงเชื่อมอยู่ไหม และใครเชื่อมแอปแล้วบ้าง",
                permissionLevel: CommandPermissionLevel.Any,
            }, origin => this.Status(origin));
        });
    }
    Status(origin) {
        const lines = [];
        if (!this._bridge.LinkPresent()) {
            lines.push("§cไม่มีแพ็ก DOGSKIN Voice - Mumble Link§r (ใช้ได้เฉพาะในเซิร์ฟ BDS / MCSV)");
            lines.push("§7ในโลกส่วนตัวใช้ไอเทมและเมนูได้ แต่ไม่มีเสียง เพราะต่อ VPS ไม่ได้");
        }
        else if (!this._bridge.Configured) {
            lines.push("§cยังไม่ได้ตั้งค่า§r: OP พิมพ์ /dogskin:setup <ip> <รหัสลับ> 9060");
        }
        else if (!this._bridge.Connected()) {
            lines.push(`§cเชื่อมเซิร์ฟเสียงไม่ได้§r ${this._bridge.LastError}`);
            lines.push("§7เช็ก: VPS เปิดอยู่ไหม, เปิดพอร์ต TCP 9060 หรือยัง, permissions.json อนุญาต server-net หรือยัง");
        }
        else {
            lines.push("§aเซิร์ฟเสียงเชื่อมแล้ว ✔");
        }
        const players = world.getAllPlayers();
        const linked = players.filter(p => this._bridge.Linked.has(p.name.toLowerCase()));
        const not = players.filter(p => !this._bridge.Linked.has(p.name.toLowerCase()));
        if (linked.length)
            lines.push("§aเชื่อมแอปแล้ว: §f" + linked.map(p => `${p.name} (${this._bridge.Linked.get(p.name.toLowerCase())})`).join(", "));
        if (not.length && this._bridge.Connected())
            lines.push("§7ยังไม่เชื่อม / ใช้ iPhone: §f" + not.map(p => p.name).join(", "));
        if (this._bridge.Connected()) {
            const talking = players.filter(p => this._bridge.Talking.has(p.name.toLowerCase())).map(p => p.name);
            lines.push(talking.length ? "§aกำลังพูด: §f" + talking.join(", ") : "§7กำลังพูด: §fไม่มี §7(ต้องถือไมค์ที่เปิดอยู่ แล้วพูดใส่แอป)");
        }
        const deaf = players.filter(p => p.getDynamicProperty("dogskin:selfDeaf") === true).map(p => p.name);
        if (deaf.length)
            lines.push("§7ปิดหูอยู่: §f" + deaf.join(", "));
        lines.push(`§7แอดออน ${DOGSKIN_VERSION}`);
        const message = lines.join("\n");
        const source = origin.sourceEntity;
        if (source instanceof Player) {
            // The two resource pack lines are filled in by the player's own game from the packs' language files:
            // a matching version means the pack is loaded; the raw key (dogskin.rp / dogskin.style) means it is missing.
            const raw = {
                rawtext: [
                    { text: message + "\n§7ไอคอน/HUD: §f" }, { translate: "dogskin.rp" },
                    { text: "§7  หน้าตาเมนู: §f" }, { translate: "dogskin.style" },
                    { text: `\n§7(ต้องขึ้น ${DOGSKIN_VERSION} ทั้งสองอัน ถ้าเป็นเลขอื่นหรือตัวอังกฤษ = เครื่องนี้ยังไม่ได้รีซอร์สแพ็กตัวนี้)` },
                ],
            };
            system.run(() => source.sendMessage(raw));
        }
        return { status: CustomCommandStatus.Success, message: source instanceof Player ? undefined : message };
    }
}
