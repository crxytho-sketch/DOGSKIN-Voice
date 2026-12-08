// DOGSKIN floating speakers: a speaker icon above the head of whoever is talking, for players who switched on
// "ลำโพงลอยบนหัวคนที่พูด" (meant for people who hide player names in their Minecraft settings).
//   - Each icon is a particle spawned for that viewer only (Player.spawnParticle), so nobody else sees it.
//   - Only talkers the viewer can really hear, within 20 blocks, at most the 8 nearest; group talk only for the group.
//   - Moving talkers: redrawn every game tick (0.05 s), a little ahead, and the particle glides with the talker's
//     speed until the next one, so it stays on the head. Standing still: redrawn a few times a second.
//   - Faster than 20 blocks/s (elytra, teleport): hidden until slower.
//   - Many icons at once: drawn every 0.2 s instead of every tick for a while, so the server never lags.
import { MolangVariableMap, system, world } from "@minecraft/server";
import { GetDisplay } from "./DogskinDisplay";
const RANGE = 20; // blocks
const MAX_ICONS = 8; // per viewer
const MAX_SPEED = 20; // blocks / second
const STILL_SPEED = 0.15; // blocks / second: below this a talker counts as standing still
const STILL_EVERY = 8; // ticks between redraws of a still talker
const LEAD_TICKS = 0.5; // draw this far ahead of a moving talker
const HEIGHT = 0.75; // blocks above the eyes (about where the name tag would be)
const BUSY_PER_TICK = 100; // more moving icons than this in one tick = slow down
const BUSY_HOLD = 100; // ticks to stay slowed down
const PARTICLE = { proximity: "dogskin:spk_talk", world: "dogskin:spk_world", group: "dogskin:spk_group" };
const KIND = { proximity: "talk", world: "world", group: "group" };
export class DogskinFloat {
    _states;
    _tick = 0;
    _busyUntil = 0;
    /** viewer id + talker id -> tick of the last draw */
    _last = new Map();
    constructor(_states) {
        this._states = _states;
        system.runInterval(() => this.Update(), 1);
        world.afterEvents.playerLeave.subscribe(ev => {
            for (const k of [...this._last.keys()])
                if (k.includes(ev.playerId))
                    this._last.delete(k);
        });
    }
    Update() {
        this._tick++;
        const states = this._states();
        if (states.size === 0)
            return;
        let players = [];
        let gotPlayers = false;
        const busy = this._tick < this._busyUntil;
        const movingEvery = busy ? 4 : 1;
        let movingDraws = 0;
        for (const [viewerId, vs] of states) {
            if (!vs.online || vs.deafened)
                continue;
            if (!gotPlayers) {
                players = world.getAllPlayers();
                gotPlayers = true;
            }
            const viewer = players.find(p => p.id === viewerId);
            if (!viewer)
                continue;
            let d;
            try {
                d = GetDisplay(viewer);
            }
            catch {
                continue;
            }
            if (!d.all || !d.float)
                continue;
            const vLoc = viewer.location;
            const vDim = viewer.dimension.id;
            const near = [];
            for (const s of players) {
                if (s.id === viewerId)
                    continue;
                const ss = states.get(s.id);
                if (!ss || !ss.talking || ss.channel === "none")
                    continue;
                if (ss.channel === "group" && !(vs.groupId >= 0 && ss.groupId === vs.groupId))
                    continue;
                if (!d.icons[KIND[ss.channel]])
                    continue;
                if (s.dimension.id !== vDim)
                    continue;
                const l = s.location;
                const dist = Math.hypot(l.x - vLoc.x, l.y - vLoc.y, l.z - vLoc.z);
                if (dist > RANGE)
                    continue;
                if (ss.channel === "proximity" && dist > ss.range + 1)
                    continue;
                near.push({ p: s, dist, channel: ss.channel });
            }
            if (near.length === 0)
                continue;
            near.sort((a, b) => a.dist - b.dist);
            for (const { p, channel } of near.slice(0, MAX_ICONS)) {
                try {
                    const v = p.getVelocity(); // blocks per tick
                    const speed = Math.hypot(v.x, v.y, v.z) * 20;
                    if (speed > MAX_SPEED)
                        continue;
                    const moving = speed > STILL_SPEED;
                    const every = moving ? movingEvery : STILL_EVERY;
                    const key = viewerId + "|" + p.id;
                    const last = this._last.get(key) ?? -9999;
                    if (this._tick - last < every)
                        continue;
                    this._last.set(key, this._tick);
                    if (moving)
                        movingDraws++;
                    const head = p.getHeadLocation();
                    const lead = moving ? LEAD_TICKS : 0;
                    const at = { x: head.x + v.x * lead, y: head.y + HEIGHT + v.y * lead, z: head.z + v.z * lead };
                    const molang = new MolangVariableMap();
                    molang.setFloat("variable.life", every / 20 + (moving ? 0.03 : 0.05));
                    if (moving)
                        molang.setSpeedAndDirection("variable.v", speed, { x: v.x * 20 / speed, y: v.y * 20 / speed, z: v.z * 20 / speed });
                    else
                        molang.setSpeedAndDirection("variable.v", 0, { x: 0, y: 1, z: 0 });
                    viewer.spawnParticle(PARTICLE[channel], at, molang);
                }
                catch {
                    //Unloaded / leaving: skip
                }
            }
        }
        if (movingDraws > BUSY_PER_TICK)
            this._busyUntil = this._tick + BUSY_HOLD;
        if (this._tick % 1200 === 0) {
            for (const [k, t] of this._last)
                if (this._tick - t > 200)
                    this._last.delete(k);
        }
    }
}
