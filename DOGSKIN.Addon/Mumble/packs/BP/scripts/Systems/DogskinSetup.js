// DOGSKIN status (main pack).
//   /dogskin:status  (everyone)  is the voice server linked, whose voice app is linked
//   /dogskin:voice   (everyone)  "the phone / PC that uses my name in the voice room now is mine" (a new device)
//                                "reset" also forgets the devices used before
// /dogskin:setup <ip> <key> [port] lives in the "DOGSKIN Voice - Mumble Link" pack (dedicated servers only).
import { CommandPermissionLevel, CustomCommandParamType, CustomCommandStatus, Player, system, world } from "@minecraft/server";
/** Keep in step with the pack manifests and the dogskin.rp / dogskin.style lines in the resource packs' texts. */
export const DOGSKIN_VERSION = "2.27.5";
const KINDS = { pc: "คอม", android: "Android", mumble: "แอปอื่น/iPhone" };
const ASK_EVERY = 30_000; // ms between two messages about an unknown device
export class DogskinSetup {
    _bridge;
    _askedAt = new Map();
    constructor(_bridge) {
        this._bridge = _bridge;
        system.beforeEvents.startup.subscribe(ev => {
            ev.customCommandRegistry.registerCommand({
                name: "dogskin:status",
                description: "ดูว่าเสียงเชื่อมอยู่ไหม และใครเชื่อมแอปแล้วบ้าง",
                permissionLevel: CommandPermissionLevel.Any,
            }, origin => this.Status(origin));
            ev.customCommandRegistry.registerCommand({
                name: "dogskin:voice",
                description: "ยืนยันว่าเครื่องที่ใช้ชื่อเราในห้องเสียงตอนนี้เป็นของเรา (reset = ลืมเครื่องเก่าด้วย)",
                permissionLevel: CommandPermissionLevel.Any,
                optionalParameters: [{ name: "reset", type: CustomCommandParamType.String }],
            }, (origin, word) => this.Voice(origin, word));
        });
        system.runInterval(() => this.AskUnknown(), 40);
        world.afterEvents.playerLeave.subscribe(ev => this._askedAt.delete(ev.playerId));
    }
    /** A new device uses this player's name: it stays silent until the player says it is theirs. */
    AskUnknown() {
        if (!this._bridge.Connected() || !this._bridge.Unknown.size)
            return;
        for (const p of world.getAllPlayers()) {
            if (!this._bridge.Unknown.has(p.name.toLowerCase()) || Date.now() - (this._askedAt.get(p.id) ?? 0) < ASK_EVERY)
                continue;
            this._askedAt.set(p.id, Date.now());
            p.sendMessage("§e[DOGSKIN] มีเครื่องใหม่ใช้ชื่อคุณเข้าห้องเสียง\n§fถ้าเป็นคุณเอง พิมพ์ §a/dogskin:voice§f แล้วจะได้ยินเสียง\n§7ถ้าไม่ใช่ ไม่ต้องทำอะไร เครื่องนั้นไม่ได้ยินและพูดไม่ได้");
        }
    }
    Voice(origin, word) {
        const player = origin.sourceEntity;
        if (!(player instanceof Player))
            return { status: CustomCommandStatus.Failure, message: "ใช้ได้เฉพาะผู้เล่น" };
        if (word !== undefined && word.toLowerCase() !== "reset")
            return { status: CustomCommandStatus.Failure, message: "พิมพ์ /dogskin:voice หรือ /dogskin:voice reset" };
        if (!this._bridge.Connected())
            return { status: CustomCommandStatus.Failure, message: "เซิร์ฟเสียงยังไม่เชื่อม ลองใหม่อีกครั้ง" };
        const name = player.name.toLowerCase(), only = word !== undefined;
        // No app in the voice room: nothing to confirm (and "reset" must not look as if it worked).
        if (!this._bridge.Unknown.has(name) && !this._bridge.Linked.has(name))
            return { status: CustomCommandStatus.Failure, message: "ยังไม่เห็นแอปของคุณในห้องเสียง เข้าห้องเสียงก่อนแล้วพิมพ์ใหม่" };
        this._bridge.Confirm(player.name, only);
        return { status: CustomCommandStatus.Success, message: only ? "จำเฉพาะเครื่องที่เชื่อมอยู่ตอนนี้แล้ว" : "ยืนยันเครื่องนี้แล้ว" };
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
        const not = players.filter(p => !this._bridge.Linked.has(p.name.toLowerCase()) && !this._bridge.Unknown.has(p.name.toLowerCase()));
        if (linked.length)
            lines.push("§aเชื่อมแอปแล้ว: §f" + linked.map(p => `${p.name} (${KINDS[this._bridge.Linked.get(p.name.toLowerCase())] ?? "แอปอื่น"})`).join(", "));
        const unknown = players.filter(p => this._bridge.Unknown.has(p.name.toLowerCase()));
        if (unknown.length && this._bridge.Connected())
            lines.push("§eเครื่องใหม่ รอเจ้าของพิมพ์ /dogskin:voice: §f" + unknown.map(p => p.name).join(", "));
        if (not.length && this._bridge.Connected())
            lines.push("§7ยังไม่เชื่อม: §f" + not.map(p => p.name).join(", "));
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
