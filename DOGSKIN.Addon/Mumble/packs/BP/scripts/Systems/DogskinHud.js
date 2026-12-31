// Everything DOGSKIN draws on the game screen goes through here (2.10.0).
// Families that share the game's title: L = who is talking, S = my mic icon (subtitle),
// and for the communication stone H = light on a hotbar slot, R = its messages (top of the screen).
// The resource pack (ui/hud_screen.json) remembers the last text of each family, so they never replace each other.
// A menu on top of the game stops the HUD from noticing new titles, so a change is sent a few times over the next seconds and
// again whenever one of our menus closes: that is what makes a notice really go away.
import { system, world } from "@minecraft/server";
const EMPTY = { L: "L0", S: "S0.none", H: "H0", R: "R0" };
/** Ticks after a change when it is sent (again). */
const REPEAT = { L: [0, 12], S: [0, 12, 60], H: [0, 8, 20, 60, 160], R: [0, 10, 24, 60, 160] };
const RESYNC = [2, 20, 60];
/** After joining, the game screen may need a long time to load: titles sent before that are lost, so keep trying. */
const JOIN = [2, 40, 100, 160, 240, 320, 440, 600, 900, 1200, 1800, 2400];
/** Later: a slow repeat, in case a title of the game or of another add-on wiped ours. */
const KEEP_ALIVE = 400;
class HudBus {
    _s = new Map();
    _tick = 0;
    constructor() {
        system.runInterval(() => this.Run(), 2);
        world.afterEvents.playerLeave.subscribe(ev => {
            this._s.delete(ev.playerId);
        });
        world.afterEvents.playerSpawn.subscribe(ev => this.Resync(ev.player.id, ev.initialSpawn ? JOIN : RESYNC));
        try {
            world.afterEvents.playerDimensionChange.subscribe(ev => this.Resync(ev.player.id));
        }
        catch {
            //Do Nothing
        }
    }
    State(id) {
        let s = this._s.get(id);
        if (!s)
            this._s.set(id, s = { now: { ...EMPTY }, due: [], sent: 0 });
        return s;
    }
    /** Text of one family, with its place code ("L1Name…"); "" = show nothing. */
    Set(id, f, text) {
        const s = this.State(id);
        const t = text || EMPTY[f];
        if (s.now[f] === t)
            return;
        s.now[f] = t;
        s.due = s.due.filter(d => d.f !== f);
        for (const k of REPEAT[f])
            s.due.push({ at: this._tick + k, f });
    }
    Send(p, s, title) {
        s.sent = this._tick;
        try {
            // one title at a time (the screen reads one per frame); the mic icon rides along as the subtitle every time
            p.onScreenDisplay.setTitle("dskn:" + title, { subtitle: "dskn:" + s.now.S, fadeInDuration: 0, stayDuration: 1200, fadeOutDuration: 0 });
        }
        catch {
            //Do Nothing
        }
    }
    /** Sends all families again (a menu closed, the player re-spawned, ...). */
    Resync(id, times = RESYNC) {
        const s = this.State(id);
        for (const k of times)
            for (const f of ["S", "H", "R", "L"]) {
                if (f !== "S" && s.now[f] === EMPTY[f])
                    continue;
                if (!s.due.some(d => d.f === f && Math.abs(d.at - this._tick - k) < 6))
                    s.due.push({ at: this._tick + k, f });
            }
    }
    Run() {
        this._tick += 2;
        for (const [id, s] of this._s) {
            if (!s.due.length) {
                if (this._tick - s.sent < KEEP_ALIVE || (s.now.S === EMPTY.S && s.now.L === EMPTY.L))
                    continue;
                s.due.push({ at: this._tick, f: "S" });
            }
            let best = -1;
            for (let i = 0; i < s.due.length; i++)
                if (s.due[i].at <= this._tick && (best < 0 || s.due[i].at < s.due[best].at))
                    best = i;
            if (best < 0)
                continue;
            const f = s.due.splice(best, 1)[0].f;
            const p = world.getAllPlayers().find(x => x.id === id);
            if (!p)
                continue;
            this.Send(p, s, f === "S" ? s.now.L : s.now[f]);
        }
    }
}
export const Hud = new HudBus();
