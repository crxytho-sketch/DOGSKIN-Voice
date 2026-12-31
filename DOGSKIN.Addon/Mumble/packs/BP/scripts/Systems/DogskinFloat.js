// DOGSKIN icons above heads: what the mic of the players around me is doing, for players who switched on
// "ไอคอนบนหัวคนอื่น" (meant for people who hide player names in their Minecraft settings, so they see no name tag icons).
//   - Every viewer picks which states they want to see (Display: d.head) and only that viewer sees them: at most the 8
//     nearest players within 20 blocks.
//   - Drawn like the range ring on the ground: small particles sent to this viewer only. It needs no player file on either
//     side, so it works beside Faded Luminary and every other add-on.
//   - Smooth: a game does not jump to a new place of another player, it goes a third of the way every tick. We walk the same
//     way here, and every particle flies along that curve for two ticks. The next one takes over at the same place, just when
//     it ends: two pictures at once would be seen one behind the other.
//   - It floats above the name tag, for those who do see names.
//   - The body size (minecraft:scale) and sneaking decide how high it floats.
import { MolangVariableMap, system, world } from "@minecraft/server";
import { GetDisplay } from "./DogskinDisplay";
const RANGE = 20; // blocks
const MAX_ICONS = 8; // per viewer
const LOOK = 4; // game ticks between checks who gets which icon
const EACH = 2; // game ticks between two particles
const LIFE = 0.115; // seconds a particle lives: just longer than that
const ABOVE = 0.8; // blocks over the head
const PREVIEW = 20_000;
/** player id -> until when they see the icon above their own head (to try it alone, third person view) */
const preview = new Map();
export function PreviewHead(player) {
    preview.set(player.id, Date.now() + PREVIEW);
}
export class DogskinFloat {
    _states;
    _tick = 0;
    /** viewer -> [player, kind][] */
    _list = [];
    /** player id -> { l: place, v: speed, a: change of speed, r: where games draw the player, q: r a tick ago, d: dimension } */
    _path = new Map();
    /** states: player id -> { kind (as in the name tag), talking, channel, groupId, range, online, deafened } */
    constructor(_states) {
        this._states = _states;
        system.runInterval(() => this.Update(), 1);
        world.afterEvents.playerLeave.subscribe(ev => {
            this._path.delete(ev.playerId);
            preview.delete(ev.playerId);
        });
    }
    /** Follows a player one tick further. */
    Walk(p) {
        const l = p.location, d = p.dimension.id, o = this._path.get(p.id);
        const map = (f) => ({ x: f("x"), y: f("y"), z: f("z") });
        const zero = { x: 0, y: 0, z: 0 };
        if (!o || o.d !== d || o.tick !== this._tick - 1 || Math.hypot(l.x - o.r.x, l.y - o.r.y, l.z - o.r.z) > 8) {
            const n = { l, v: zero, a: zero, r: l, q: l, d, tick: this._tick };
            this._path.set(p.id, n);
            return n;
        }
        const v = map(k => l[k] - o.l[k]);
        const n = { l, v, a: map(k => v[k] - o.v[k]), r: map(k => o.r[k] + (l[k] - o.r[k]) / 3), q: o.r, d, tick: this._tick };
        this._path.set(p.id, n);
        return n;
    }
    /** The curve of the next two ticks above this player's head. `own` = seen by themself: their game is ahead of us, not behind. */
    static Curve(p, w, own) {
        const next = (k, n) => w.l[k] + w.v[k] * n + w.a[k] * n * (n + 1) / 2;
        const at = {}, molang = new MolangVariableMap();
        for (const k of ["x", "y", "z"]) {
            const [p0, p1, p2] = own ? [next(k, 1), next(k, 2), next(k, 3)] : [w.q[k], w.r[k], w.r[k] + (w.l[k] + w.v[k] - w.r[k]) / 3];
            const c = (p2 - 2 * p1 + p0) / 2, b = p1 - p0 - c;
            at[k] = p0;
            molang.setFloat("variable.b" + k, b);
            molang.setFloat("variable.c" + k, c);
        }
        let scale = 1;
        try {
            scale = p.getComponent("minecraft:scale")?.value ?? 1;
        }
        catch {
            //Normal size
        }
        at.y += scale * (p.isSneaking ? 1.5 : 1.8) + ABOVE;
        molang.setFloat("variable.life", LIFE);
        return { at, molang };
    }
    /** What this viewer may know about that player. A talk they cannot hear (other group, too far) looks like a silent mic. */
    static Kind(me, other, dist) {
        if (!other.talking || !other.online || other.deafened)
            return other.kind;
        if (!me.online || me.deafened)
            return "";
        if (other.channel === "group")
            return me.groupId >= 0 && me.groupId === other.groupId ? "group" : "idle";
        if (other.channel === "world")
            return "world";
        return dist <= other.range + 1 ? "talk" : "idle";
    }
    /** The icons this viewer sees now: [player, kind]. */
    Want(viewer, players, states) {
        const me = states.get(viewer.id), out = [];
        if (!me)
            return out;
        const until = preview.get(viewer.id);
        if (until !== undefined) {
            if (Date.now() < until)
                out.push([viewer, me.talking ? me.channel === "group" ? "group" : me.channel === "world" ? "world" : "talk" : me.kind]);
            else
                preview.delete(viewer.id);
        }
        const d = GetDisplay(viewer);
        if (!d.all || !d.float)
            return out;
        const a = viewer.location, dim = viewer.dimension.id, near = [];
        for (const p of players) {
            const s = states.get(p.id);
            if (p.id === viewer.id || !s || p.dimension.id !== dim)
                continue;
            const l = p.location, dist = Math.hypot(l.x - a.x, l.y - a.y, l.z - a.z);
            if (dist > RANGE)
                continue;
            const kind = DogskinFloat.Kind(me, s, dist);
            if (kind && d.head[kind])
                near.push({ p, dist, kind });
        }
        near.sort((x, y) => x.dist - y.dist);
        for (const n of near.slice(0, MAX_ICONS))
            out.push([n.p, n.kind]);
        return out;
    }
    Update() {
        this._tick++;
        if (this._tick % LOOK === 0) {
            const states = this._states(), players = world.getAllPlayers();
            this._list = [];
            for (const viewer of players) {
                try {
                    const icons = this.Want(viewer, players, states);
                    if (icons.length)
                        this._list.push([viewer, icons]);
                }
                catch {
                    //Loading / leaving
                }
            }
        }
        const curves = new Map();
        for (const [viewer, icons] of this._list) {
            for (const [p, kind] of icons) {
                try {
                    const w = this._path.get(p.id), walk = w?.tick === this._tick ? w : this.Walk(p);
                    if (this._tick % EACH !== 0)
                        continue;
                    const own = p.id === viewer.id, key = own ? "own" + p.id : p.id;
                    let c = curves.get(key);
                    if (!c)
                        curves.set(key, c = DogskinFloat.Curve(p, walk, own));
                    viewer.spawnParticle("dogskin:beat_" + kind, c.at, c.molang);
                }
                catch {
                    //Left, or the place is not loaded for them
                }
            }
        }
    }
}
