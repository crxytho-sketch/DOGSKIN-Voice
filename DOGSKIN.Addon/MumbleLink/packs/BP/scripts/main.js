// DOGSKIN Voice - Mumble Link (dedicated servers only, needs @minecraft/server-net).
// Relays what the main DOGSKIN pack measures (positions, mic modes, rooms, volumes) to the DOGSKIN Bridge on the
// VPS ten times a second, and passes the answer (who talks, whose voice app is linked) back to the main pack.
//   main -> link  script event "dogskin:rep"   link -> main  script event "dogskin:st"
//   /dogskin:setup <ip> <key> [port]   (operators)  where the bridge runs (port 9060 by default)
import { CommandPermissionLevel, CustomCommandParamType, CustomCommandStatus, system, world } from "@minecraft/server";
import { http, HttpHeader, HttpRequest, HttpRequestMethod } from "@minecraft/server-net";
const URL_KEY = "dogskin:bridgeUrl"; // world: "http://1.2.3.4:9060"
const KEY_KEY = "dogskin:bridgeKey"; // world: secret key
const PART = 1500;
// ---------------------------------------------------------------- message parts (same format as the main pack)
function SendParts(id, seq, text) {
    const count = Math.max(1, Math.ceil(text.length / PART));
    for (let i = 0; i < count; i++)
        system.sendScriptEvent(id, `${seq}/${i}/${count}/${text.slice(i * PART, (i + 1) * PART)}`);
}
class Parts {
    _seq = -1;
    _parts = [];
    _got = 0;
    Add(message) {
        const a = message.indexOf("/"), b = message.indexOf("/", a + 1), c = message.indexOf("/", b + 1);
        if (a < 0 || b < 0 || c < 0)
            return undefined;
        const seq = Number(message.slice(0, a)), index = Number(message.slice(a + 1, b)), count = Number(message.slice(b + 1, c));
        if (!Number.isFinite(seq) || !(count > 0) || index < 0 || index >= count)
            return undefined;
        if (seq !== this._seq) {
            this._seq = seq;
            this._parts = new Array(count);
            this._got = 0;
        }
        if (this._parts[index] === undefined)
            this._got++;
        this._parts[index] = message.slice(c + 1);
        if (this._got < count)
            return undefined;
        const text = this._parts.join("");
        this._seq = -1;
        return text;
    }
}
// ---------------------------------------------------------------- relay
const parts = new Parts();
let report; // newest report from the main pack
let reportFresh = false;
let busySince = 0;
let lastOk = 0;
let tick = 0;
let stSeq = 0;
function Status(st) {
    stSeq = (stSeq + 1) % 100000;
    try {
        SendParts("dogskin:st", stSeq, JSON.stringify(st));
    }
    catch {
        //Do Nothing
    }
}
system.afterEvents.scriptEventReceive.subscribe(ev => {
    if (ev.id !== "dogskin:rep")
        return;
    const text = parts.Add(ev.message);
    if (text !== undefined) {
        report = text;
        reportFresh = true;
    }
}, { namespaces: ["dogskin"] });
system.runInterval(() => {
    tick++;
    const url = world.getDynamicProperty(URL_KEY);
    const key = world.getDynamicProperty(KEY_KEY);
    if (typeof url !== "string" || typeof key !== "string") {
        if (tick % 10 === 0)
            Status({ ok: false, cfg: false, err: "ยังไม่ได้ /dogskin:setup" });
        return;
    }
    if (!report || !reportFresh) {
        if (tick % 10 === 0 && !report)
            Status({ ok: false, cfg: true, err: "รอข้อมูลจากแพ็กหลัก DOGSKIN Voice - Mumble" });
        return;
    }
    if (busySince && Date.now() - busySince < 3000)
        return; // previous request still running
    // While the bridge is unreachable only knock every 2 seconds.
    if (Date.now() - lastOk > 3000 && lastOk !== 0 && tick % 20 !== 0)
        return;
    const request = new HttpRequest(`${url}/v1/game`);
    request.setMethod(HttpRequestMethod.Post);
    request.setBody(report);
    request.setHeaders([
        new HttpHeader("Content-Type", "application/json"),
        new HttpHeader("X-Dogskin-Key", key),
    ]);
    request.setTimeout(2);
    reportFresh = false;
    busySince = Date.now();
    http.request(request).then(res => {
        busySince = 0;
        if (res.status !== 200) {
            Status({ ok: false, cfg: true, err: res.status === 403 ? "รหัสลับไม่ถูกต้อง (key)" : `HTTP ${res.status}` });
            return;
        }
        const data = JSON.parse(res.body);
        lastOk = Date.now();
        Status({ ok: true, cfg: true, talk: data.talk ?? [], cl: data.cl ?? {}, nv: data.nv ?? [] });
    }).catch(e => {
        busySince = 0;
        Status({ ok: false, cfg: true, err: `${e}` });
    });
}, 2);
// ---------------------------------------------------------------- pictures from a link (2.8.0)
//   main -> link  "dogskin:imgq" {id, ...}   link -> main  "dogskin:imgr" {id, ok, px | why}
const imgParts = new Parts();
const imgQueue = [];
let imgBusy = false;
let imgSeq = 0;
function ImgReply(obj) {
    imgSeq = (imgSeq + 1) % 100000;
    try {
        SendParts("dogskin:imgr", imgSeq, JSON.stringify(obj));
    }
    catch {
        //Do Nothing
    }
}
function ImgNext() {
    if (imgBusy)
        return;
    const text = imgQueue.shift();
    if (text === undefined)
        return;
    let id = "";
    try {
        id = String(JSON.parse(text).id ?? "");
    }
    catch {
        return ImgNext();
    }
    const url = world.getDynamicProperty(URL_KEY);
    const key = world.getDynamicProperty(KEY_KEY);
    if (typeof url !== "string" || typeof key !== "string") {
        ImgReply({ id, ok: false, why: "setup" });
        return ImgNext();
    }
    const request = new HttpRequest(`${url}/v1/img`);
    request.setMethod(HttpRequestMethod.Post);
    request.setBody(text);
    request.setHeaders([new HttpHeader("Content-Type", "application/json"), new HttpHeader("X-Dogskin-Key", key)]);
    request.setTimeout(15);
    imgBusy = true;
    http.request(request).then(res => {
        imgBusy = false;
        if (res.status === 404)
            ImgReply({ id, ok: false, why: "oldbridge" });
        else if (res.status !== 200)
            ImgReply({ id, ok: false, why: `HTTP ${res.status}` });
        else {
            try {
                ImgReply({ id, ...JSON.parse(res.body) });
            }
            catch {
                ImgReply({ id, ok: false, why: "json" });
            }
        }
        ImgNext();
    }).catch(e => {
        imgBusy = false;
        ImgReply({ id, ok: false, why: `${e}`.slice(0, 80) });
        ImgNext();
    });
}
system.afterEvents.scriptEventReceive.subscribe(ev => {
    if (ev.id !== "dogskin:imgq")
        return;
    const text = imgParts.Add(ev.message);
    if (text === undefined)
        return;
    if (imgQueue.length < 20)
        imgQueue.push(text);
    ImgNext();
}, { namespaces: ["dogskin"] });
// ---------------------------------------------------------------- /dogskin:setup
function Setup(_origin, ip, key, port) {
    const host = String(ip).trim().replace(/^https?:\/\//i, "").replace(/[\/:].*$/, "");
    const token = String(key).trim();
    const bridgePort = typeof port === "number" ? port : 9060;
    if (!/^[A-Za-z0-9.\-]+$/.test(host))
        return { status: CustomCommandStatus.Failure, message: "IP ไม่ถูกต้อง ใส่แค่ IP หรือโดเมน เช่น 203.0.113.10" };
    if (!/^[A-Za-z0-9_\-]+$/.test(token))
        return { status: CustomCommandStatus.Failure, message: "รหัสลับใช้ได้แค่ a-z, 0-9, - และ _" };
    if (bridgePort < 1 || bridgePort > 65535)
        return { status: CustomCommandStatus.Failure, message: "พอร์ตต้องอยู่ระหว่าง 1-65535" };
    system.run(() => {
        world.setDynamicProperty(URL_KEY, `http://${host}:${bridgePort}`);
        world.setDynamicProperty(KEY_KEY, token);
        lastOk = 0;
    });
    return { status: CustomCommandStatus.Success, message: `DOGSKIN: บันทึก ${host}:${bridgePort} แล้ว พิมพ์ /dogskin:status ในอีก 3 วินาทีเพื่อเช็ก` };
}
system.beforeEvents.startup.subscribe(ev => {
    ev.customCommandRegistry.registerCommand({
        name: "dogskin:setup",
        description: "ตั้งค่าเซิร์ฟเวอร์เสียง DOGSKIN ครั้งเดียว (IP, รหัสลับ, พอร์ต)",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        mandatoryParameters: [
            { name: "ip", type: CustomCommandParamType.String },
            { name: "key", type: CustomCommandParamType.String },
        ],
        optionalParameters: [
            { name: "port", type: CustomCommandParamType.Integer },
        ],
    }, (origin, ip, key, port) => Setup(origin, ip, key, port));
});
