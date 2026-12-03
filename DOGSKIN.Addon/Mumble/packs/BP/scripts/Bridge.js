// DOGSKIN Bridge client: sends every player's position and mic state to the DOGSKIN Bridge on the VPS
// (10 times a second) and reads back who is talking and which voice apps are linked.
// Needs @minecraft/server-net (allowed in the server's config/default/permissions.json).
import { system, world } from "@minecraft/server";
import { http, HttpHeader, HttpRequest, HttpRequestMethod } from "@minecraft/server-net";
export const URL_KEY = "dogskin:bridgeUrl"; // world: "http://1.2.3.4:9060"
export const KEY_KEY = "dogskin:bridgeKey"; // world: secret key
export class Bridge {
    _collect;
    /** Lower-case names of players whose voice app says they are talking. */
    Talking = new Set();
    /** Lower-case name -> "pc" | "android" for players whose voice app is linked right now. */
    Linked = new Map();
    LastError = "";
    _lastOk = 0;
    _busySince = 0;
    _tick = 0;
    constructor(_collect) {
        this._collect = _collect;
        system.runInterval(() => this.Tick(), 2);
    }
    static Url() {
        const v = world.getDynamicProperty(URL_KEY);
        return typeof v === "string" && v ? v : undefined;
    }
    static Configured() {
        return Bridge.Url() !== undefined && typeof world.getDynamicProperty(KEY_KEY) === "string";
    }
    /** True when the bridge answered in the last 3 seconds. */
    Connected() {
        return Date.now() - this._lastOk < 3000;
    }
    Tick() {
        this._tick++;
        const url = Bridge.Url();
        const key = world.getDynamicProperty(KEY_KEY);
        if (!url || typeof key !== "string")
            return;
        if (this._busySince && Date.now() - this._busySince < 3000)
            return; // previous request still running
        // While the bridge is unreachable only knock every 2 seconds.
        if (!this.Connected() && this._lastOk !== 0 && this._tick % 20 !== 0)
            return;
        let body;
        try {
            body = JSON.stringify(this._collect());
        }
        catch (e) {
            this.LastError = `collect: ${e}`;
            return;
        }
        const request = new HttpRequest(`${url}/v1/game`);
        request.setMethod(HttpRequestMethod.Post);
        request.setBody(body);
        request.setHeaders([
            new HttpHeader("Content-Type", "application/json"),
            new HttpHeader("X-Dogskin-Key", key),
        ]);
        request.setTimeout(2);
        this._busySince = Date.now();
        http.request(request).then(res => {
            this._busySince = 0;
            if (res.status !== 200) {
                this.LastError = res.status === 403 ? "รหัสลับไม่ถูกต้อง (key)" : `HTTP ${res.status}`;
                return;
            }
            const data = JSON.parse(res.body);
            this.Talking = new Set((data.talk ?? []).map(n => n.toLowerCase()));
            this.Linked = new Map(Object.entries(data.cl ?? {}).map(([n, k]) => [n.toLowerCase(), k]));
            this._lastOk = Date.now();
            this.LastError = "";
        }).catch(e => {
            this._busySince = 0;
            this.LastError = `${e}`;
        });
    }
}
