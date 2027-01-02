// DOGSKIN Bridge link (main pack side).
// This pack works everywhere (items, menus, groups, HUD). Talking to the VPS needs @minecraft/server-net, which
// only exists on a dedicated server, so that part lives in the separate "DOGSKIN Voice - Mumble Link" pack.
// The two packs talk with script events:
//   main -> link  "dogskin:rep"  every player's position + mic state (JSON, split into parts)
//   link -> main  "dogskin:st"   bridge answer: ok / error, who is talking, whose voice app is linked
import { system } from "@minecraft/server";
const PART = 1500; // characters per script event message
/** Splits a long text into "seq/index/count/part" script events. */
export function SendParts(id, seq, text) {
    const count = Math.max(1, Math.ceil(text.length / PART));
    for (let i = 0; i < count; i++)
        system.sendScriptEvent(id, `${seq}/${i}/${count}/${text.slice(i * PART, (i + 1) * PART)}`);
}
/** Collects "seq/index/count/part" messages back into the full text (undefined until complete). */
export class Parts {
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
export class Bridge {
    _collect;
    /** Lower-case names of players whose voice app says they are talking. */
    Talking = new Set();
    /** Lower-case name -> "pc" | "android" for players whose voice app is linked right now. */
    Linked = new Map();
    /** Lower-case names used in the voice room by a device we do not know (somebody else, or a new phone). */
    Unknown = new Set();
    _confirm = new Map();
    LastError = "";
    /** The link pack says /dogskin:setup was done. */
    Configured = false;
    _lastOk = 0;
    _lastStatus = 0;
    _tick = 0;
    _seq = 0;
    _parts = new Parts();
    constructor(_collect) {
        this._collect = _collect;
        system.afterEvents.scriptEventReceive.subscribe(ev => {
            if (ev.id === "dogskin:st")
                this.OnStatus(ev.message);
        }, { namespaces: ["dogskin"] });
        system.runInterval(() => this.Tick(), 2);
    }
    /** True when the bridge on the VPS answered in the last 3 seconds. */
    Connected() {
        return Date.now() - this._lastOk < 3000;
    }
    /** True when the link pack is running (only on a dedicated server with server-net allowed). */
    LinkPresent() {
        return Date.now() - this._lastStatus < 5000;
    }
    /** /dogskin:voice: the device that uses my name right now is mine. only = forget my older devices. */
    Confirm(name, only) {
        // Sent for a moment, not once: the link pack skips reports while a request is still running.
        this._confirm.set(name, { only, until: Date.now() + 1500 });
    }
    /** {name: only} for the report, undefined when nobody typed the command. */
    Confirmed() {
        for (const [n, c] of this._confirm) {
            if (Date.now() > c.until)
                this._confirm.delete(n);
        }
        return this._confirm.size ? Object.fromEntries([...this._confirm].map(([n, c]) => [n, c.only])) : undefined;
    }
    Tick() {
        this._tick++;
        // Without the link pack (singleplayer) only knock once a second.
        if (!this.LinkPresent() && this._tick % 10 !== 0)
            return;
        let text;
        try {
            text = JSON.stringify(this._collect());
        }
        catch {
            return;
        }
        this._seq = (this._seq + 1) % 100000;
        try {
            SendParts("dogskin:rep", this._seq, text);
        }
        catch {
            //Do Nothing
        }
    }
    OnStatus(message) {
        const text = this._parts.Add(message);
        if (text === undefined)
            return;
        try {
            const st = JSON.parse(text);
            this._lastStatus = Date.now();
            this.Configured = st.cfg === true;
            if (st.ok) {
                this.Talking = new Set((st.talk ?? []).map(n => n.toLowerCase()));
                this.Linked = new Map(Object.entries(st.cl ?? {}).map(([n, k]) => [n.toLowerCase(), k]));
                this.Unknown = new Set((st.nv ?? []).map(n => n.toLowerCase()));
                this._lastOk = Date.now();
                this.LastError = "";
            }
            else {
                this.LastError = st.err ?? "";
            }
        }
        catch {
            //Do Nothing
        }
    }
}
