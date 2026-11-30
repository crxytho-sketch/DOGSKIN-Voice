// DOGSKIN one-time setup.
//   /dogskin:setup <ip> <key> [port]
// Saves the voice server address, turns on auto connect + auto reconnect and connects right away.
// After this the world always connects by itself, also after restarts of the game or voice server.
import {
    CommandPermissionLevel,
    CustomCommandOrigin,
    CustomCommandParamType,
    CustomCommandStatus,
    system,
    world
} from "@minecraft/server";
import {VoiceCraft} from "../API/VoiceCraft";

const RETRY_TICKS = 600; // try to reconnect every 30 seconds while disconnected

export class DogskinSetup {
    constructor(private readonly _vc: VoiceCraft) {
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
        });

        system.runInterval(() => this.Watchdog(), RETRY_TICKS);
    }

    private Setup(_origin: CustomCommandOrigin, ip: string, key: string, port?: number) {
        const host = String(ip).trim().replace(/^https?:\/\//i, "").replace(/[\/:].*$/, "");
        const token = String(key).trim();
        const voicePort = typeof port === "number" ? port : 9050;
        if (!/^[A-Za-z0-9.\-]+$/.test(host))
            return {status: CustomCommandStatus.Failure, message: "IP ไม่ถูกต้อง ใส่แค่ IP หรือโดเมน เช่น 203.0.113.10"};
        if (!/^[A-Za-z0-9_\-]+$/.test(token))
            return {status: CustomCommandStatus.Failure, message: "รหัสลับใช้ได้แค่ a-z, 0-9, - และ _"};
        if (voicePort < 1 || voicePort > 65535)
            return {status: CustomCommandStatus.Failure, message: "พอร์ตต้องอยู่ระหว่าง 1-65535"};

        system.run(() => {
            world.setDynamicProperty("autoConnect:ip", host);
            world.setDynamicProperty("autoConnect:port", voicePort);
            world.setDynamicProperty("autoConnect:loginKey", token);
            world.setDynamicProperty("autoConnect:startup", true);
            world.setDynamicProperty("autoConnect:reconnect", true);
            DogskinSetup.Connect();
        });
        return {status: CustomCommandStatus.Success, message: `DOGSKIN: ${host}:${voicePort} saved, connecting...`};
    }

    private static Connect() {
        const ip = world.getDynamicProperty("autoConnect:ip");
        const port = world.getDynamicProperty("autoConnect:port");
        const loginKey = world.getDynamicProperty("autoConnect:loginKey");
        if (typeof ip != "string" || typeof port != "number" || typeof loginKey != "string") return;
        try {
            world.getDimension("minecraft:overworld").runCommand(`vcconnect_raw "${ip}" ${port} "${loginKey}"`);
        } catch {
            //Do Nothing
        }
    }

    private Watchdog() {
        if (world.getDynamicProperty("autoConnect:startup") !== true) return;
        if (this._vc.ConnectionState !== 0) return; // only when fully disconnected
        DogskinSetup.Connect();
    }
}
