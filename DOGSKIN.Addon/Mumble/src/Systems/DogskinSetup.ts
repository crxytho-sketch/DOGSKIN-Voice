// DOGSKIN status (main pack).
//   /dogskin:status  (everyone)  is the voice server linked, whose voice app is linked
// /dogskin:setup <ip> <key> [port] lives in the "DOGSKIN Voice - Mumble Link" pack (dedicated servers only).
import {CommandPermissionLevel, CustomCommandOrigin, CustomCommandStatus, Player, system, world} from "@minecraft/server";
import {Bridge} from "../Bridge";

export class DogskinSetup {
    constructor(private readonly _bridge: Bridge) {
        system.beforeEvents.startup.subscribe(ev => {
            ev.customCommandRegistry.registerCommand({
                name: "dogskin:status",
                description: "ดูว่าเสียงเชื่อมอยู่ไหม และใครเชื่อมแอปแล้วบ้าง",
                permissionLevel: CommandPermissionLevel.Any,
            }, origin => this.Status(origin));
        });
    }

    private Status(origin: CustomCommandOrigin) {
        const lines: string[] = [];
        if (!this._bridge.LinkPresent()) {
            lines.push("§cไม่มีแพ็ก DOGSKIN Voice - Mumble Link§r (ใช้ได้เฉพาะในเซิร์ฟ BDS / MCSV)");
            lines.push("§7ในโลกส่วนตัวใช้ไอเทมและเมนูได้ แต่ไม่มีเสียง เพราะต่อ VPS ไม่ได้");
        } else if (!this._bridge.Configured) {
            lines.push("§cยังไม่ได้ตั้งค่า§r: OP พิมพ์ /dogskin:setup <ip> <รหัสลับ> 9060");
        } else if (!this._bridge.Connected()) {
            lines.push(`§cเชื่อมเซิร์ฟเสียงไม่ได้§r ${this._bridge.LastError}`);
            lines.push("§7เช็ก: VPS เปิดอยู่ไหม, เปิดพอร์ต TCP 9060 หรือยัง, permissions.json อนุญาต server-net หรือยัง");
        } else {
            lines.push("§aเซิร์ฟเสียงเชื่อมแล้ว ✔");
        }
        const players = world.getAllPlayers();
        const linked = players.filter(p => this._bridge.Linked.has(p.name.toLowerCase()));
        const not = players.filter(p => !this._bridge.Linked.has(p.name.toLowerCase()));
        if (linked.length)
            lines.push("§aเชื่อมแอปแล้ว: §f" + linked.map(p => `${p.name} (${this._bridge.Linked.get(p.name.toLowerCase())})`).join(", "));
        if (not.length && this._bridge.Connected())
            lines.push("§7ยังไม่เชื่อม / ใช้ iPhone: §f" + not.map(p => p.name).join(", "));
        const message = lines.join("\n");
        const source = origin.sourceEntity;
        if (source instanceof Player) system.run(() => source.sendMessage(message));
        return {status: CustomCommandStatus.Success, message: source instanceof Player ? undefined : message};
    }
}
