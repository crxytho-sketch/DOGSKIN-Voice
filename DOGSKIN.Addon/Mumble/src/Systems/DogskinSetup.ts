// DOGSKIN one-time setup + status.
//   /dogskin:setup <ip> <key> [port]   (operators)  saves where the DOGSKIN Bridge runs (port 9060 by default)
//   /dogskin:status                    (everyone)   is the voice server linked, whose voice app is linked
import {
    CommandPermissionLevel,
    CustomCommandOrigin,
    CustomCommandParamType,
    CustomCommandStatus,
    Player,
    system,
    world
} from "@minecraft/server";
import {Bridge, KEY_KEY, URL_KEY} from "../Bridge";

export class DogskinSetup {
    constructor(private readonly _bridge: Bridge) {
        system.beforeEvents.startup.subscribe(ev => {
            ev.customCommandRegistry.registerCommand({
                name: "dogskin:setup",
                description: "ตั้งค่าเซิร์ฟเวอร์เสียง DOGSKIN ครั้งเดียว (IP, รหัสลับ, พอร์ต)",
                permissionLevel: CommandPermissionLevel.GameDirectors,
                mandatoryParameters: [
                    {name: "ip", type: CustomCommandParamType.String},
                    {name: "key", type: CustomCommandParamType.String},
                ],
                optionalParameters: [
                    {name: "port", type: CustomCommandParamType.Integer},
                ],
            }, (origin, ip, key, port) => this.Setup(origin, ip, key, port));
            ev.customCommandRegistry.registerCommand({
                name: "dogskin:status",
                description: "ดูว่าเสียงเชื่อมอยู่ไหม และใครเชื่อมแอปแล้วบ้าง",
                permissionLevel: CommandPermissionLevel.Any,
            }, origin => this.Status(origin));
        });
    }

    private Setup(_origin: CustomCommandOrigin, ip: string, key: string, port?: number) {
        const host = String(ip).trim().replace(/^https?:\/\//i, "").replace(/[\/:].*$/, "");
        const token = String(key).trim();
        const bridgePort = typeof port === "number" ? port : 9060;
        if (!/^[A-Za-z0-9.\-]+$/.test(host))
            return {status: CustomCommandStatus.Failure, message: "IP ไม่ถูกต้อง ใส่แค่ IP หรือโดเมน เช่น 203.0.113.10"};
        if (!/^[A-Za-z0-9_\-]+$/.test(token))
            return {status: CustomCommandStatus.Failure, message: "รหัสลับใช้ได้แค่ a-z, 0-9, - และ _"};
        if (bridgePort < 1 || bridgePort > 65535)
            return {status: CustomCommandStatus.Failure, message: "พอร์ตต้องอยู่ระหว่าง 1-65535"};
        system.run(() => {
            world.setDynamicProperty(URL_KEY, `http://${host}:${bridgePort}`);
            world.setDynamicProperty(KEY_KEY, token);
        });
        return {status: CustomCommandStatus.Success, message: `DOGSKIN: บันทึก ${host}:${bridgePort} แล้ว พิมพ์ /dogskin:status ในอีก 3 วินาทีเพื่อเช็ก`};
    }

    private Status(origin: CustomCommandOrigin) {
        const lines: string[] = [];
        if (!Bridge.Configured()) {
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
        if (not.length)
            lines.push("§7ยังไม่เชื่อม / ใช้ iPhone: §f" + not.map(p => p.name).join(", "));
        const message = lines.join("\n");
        const source = origin.sourceEntity;
        if (source instanceof Player) system.run(() => source.sendMessage(message));
        return {status: CustomCommandStatus.Success, message: source instanceof Player ? undefined : message};
    }
}
