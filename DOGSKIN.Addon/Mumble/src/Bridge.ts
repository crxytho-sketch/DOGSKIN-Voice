// DOGSKIN Bridge link (main pack side).
// This pack works everywhere (items, menus, groups, HUD). Talking to the VPS needs @minecraft/server-net, which
// only exists on a dedicated server, so that part lives in the separate "DOGSKIN Voice - Mumble Link" pack.
// The two packs talk with script events:
//   main -> link  "dogskin:rep"  every player's position + mic state (JSON, split into parts)
//   link -> main  "dogskin:st"   bridge answer: ok / error, who is talking, whose voice app is linked
import {system} from "@minecraft/server";

export interface PlayerReport {
    n: string;          // name (gamertag)
    d: string;          // dimension
    p: number[];        // head position x, y, z
    y: number;          // yaw (degrees)
    pt: number;         // pitch (degrees)
    m: number;          // mic mode: 0 off, 1 nearby, 2 whole world, 3 group
    g: number;          // voice group id, -1 = none
    r: number;          // range in blocks
    df: boolean;        // deafened by an admin
    e: number[];        // room sound: echo factor, echo delay (s), muffle (0..1)
    v: Record<string, number>; // personal volumes: other player's name -> percent
}

export interface GameReport {
    fx: boolean;
    players: PlayerReport[];
}

const PART = 1500; // characters per script event message

/** Splits a long text into "seq/index/count/part" script events. */
export function SendParts(id: string, seq: number, text: string) {
    const count = Math.max(1, Math.ceil(text.length / PART));
    for (let i = 0; i < count; i++)
        system.sendScriptEvent(id, `${seq}/${i}/${count}/${text.slice(i * PART, (i + 1) * PART)}`);
}

/** Collects "seq/index/count/part" messages back into the full text (undefined until complete). */
export class Parts {
    private _seq = -1;
    private _parts: string[] = [];
    private _got = 0;

    public Add(message: string): string | undefined {
        const a = message.indexOf("/"), b = message.indexOf("/", a + 1), c = message.indexOf("/", b + 1);
        if (a < 0 || b < 0 || c < 0) return undefined;
        const seq = Number(message.slice(0, a)), index = Number(message.slice(a + 1, b)), count = Number(message.slice(b + 1, c));
        if (!Number.isFinite(seq) || !(count > 0) || index < 0 || index >= count) return undefined;
        if (seq !== this._seq) {
            this._seq = seq;
            this._parts = new Array(count);
            this._got = 0;
        }
        if (this._parts[index] === undefined) this._got++;
        this._parts[index] = message.slice(c + 1);
        if (this._got < count) return undefined;
        const text = this._parts.join("");
        this._seq = -1;
        return text;
    }
}

export class Bridge {
    /** Lower-case names of players whose voice app says they are talking. */
    public Talking = new Set<string>();
    /** Lower-case name -> "pc" | "android" for players whose voice app is linked right now. */
    public Linked = new Map<string, string>();
    public LastError = "";
    /** The link pack says /dogskin:setup was done. */
    public Configured = false;
    private _lastOk = 0;
    private _lastStatus = 0;
    private _tick = 0;
    private _seq = 0;
    private readonly _parts = new Parts();

    constructor(private readonly _collect: () => GameReport) {
        system.afterEvents.scriptEventReceive.subscribe(ev => {
            if (ev.id === "dogskin:st") this.OnStatus(ev.message);
        }, {namespaces: ["dogskin"]});
        system.runInterval(() => this.Tick(), 2);
    }

    /** True when the bridge on the VPS answered in the last 3 seconds. */
    public Connected(): boolean {
        return Date.now() - this._lastOk < 3000;
    }

    /** True when the link pack is running (only on a dedicated server with server-net allowed). */
    public LinkPresent(): boolean {
        return Date.now() - this._lastStatus < 5000;
    }

    private Tick() {
        this._tick++;
        // Without the link pack (singleplayer) only knock once a second.
        if (!this.LinkPresent() && this._tick % 10 !== 0) return;
        let text: string;
        try {
            text = JSON.stringify(this._collect());
        } catch {
            return;
        }
        this._seq = (this._seq + 1) % 100000;
        try {
            SendParts("dogskin:rep", this._seq, text);
        } catch {
            //Do Nothing
        }
    }

    private OnStatus(message: string) {
        const text = this._parts.Add(message);
        if (text === undefined) return;
        try {
            const st = JSON.parse(text) as { ok?: boolean, cfg?: boolean, err?: string, talk?: string[], cl?: Record<string, string> };
            this._lastStatus = Date.now();
            this.Configured = st.cfg === true;
            if (st.ok) {
                this.Talking = new Set((st.talk ?? []).map(n => n.toLowerCase()));
                this.Linked = new Map(Object.entries(st.cl ?? {}).map(([n, k]) => [n.toLowerCase(), k]));
                this._lastOk = Date.now();
                this.LastError = "";
            } else {
                this.LastError = st.err ?? "";
            }
        } catch {
            //Do Nothing
        }
    }
}
