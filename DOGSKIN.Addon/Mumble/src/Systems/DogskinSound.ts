// DOGSKIN Sound: makes voices sound like they are really in the world.
//   3D       - voices come from the left / right depending on where the speaker stands (done by the voice apps).
//   Rooms    - a small room gives a short slap-back, a big hall or cave a longer echo, outdoors none.
//              Leaves, moss, fences, bars, chains and open doors do not make a room (sound goes through).
//   Water    - head under water = muffled voice.
// Measures every player's surroundings every 10 game ticks; the result goes to the bridge with the position.
import {CommandPermissionLevel, CustomCommandOrigin, CustomCommandParamType, CustomCommandStatus, Player, system, world} from "@minecraft/server";

const FX_KEY = "dogskin:fx"; // world: false = 3D voices and room sound switched off (/dogskin:fx off)

/** 3D voices + room sound on? (on unless an operator ran /dogskin:fx off) */
export function FxEnabled(): boolean {
    return world.getDynamicProperty(FX_KEY) !== false;
}

const RAY_DISTANCE = 32;
const S = Math.SQRT1_2;
const HORIZONTAL = [
    {x: 1, y: 0, z: 0}, {x: -1, y: 0, z: 0}, {x: 0, y: 0, z: 1}, {x: 0, y: 0, z: -1},
    {x: S, y: 0, z: S}, {x: -S, y: 0, z: S}, {x: S, y: 0, z: -S}, {x: -S, y: 0, z: -S},
];
const UP = {x: 0, y: 1, z: 0};
const STONE = /stone|deepslate|tuff|granite|diorite|andesite|basalt|netherrack|calcite|dripstone|ore|bedrock|obsidian|end_stone/;
// Blocks a voice goes through: a ray that hits one of these counts as "open" in that direction.
//   leaves (any add-on's too), moss blocks / carpets, fences + fence gates, iron / copper bars, chains
// Doors and trapdoors count as open only while they are open. Glass, stairs, slabs, roots, solid blocks = wall.
const OPEN = /leaves|moss_block|moss_carpet|fence|_bars$|(^|:|_)chain$/;
const DOOR = /door/; // doors and trapdoors

function LetsSoundThrough(block: { typeId: string, permutation: { getState(name: string): unknown } }): boolean {
    const id = block.typeId;
    if (OPEN.test(id)) return true;
    if (DOOR.test(id)) {
        try {
            return block.permutation.getState("open_bit") === true;
        } catch {
            return false;
        }
    }
    return false;
}

export interface Room {
    factor: number;
    delay: number;
    range: number;
    muffle: number;
}

/** What a room sounds like, from the distances (blocks) the rays travelled before hitting a wall. */
export function Classify(roof: boolean, horizontal: (number | undefined)[], stoneRatio: number, underwater: boolean): Room {
    const muffle = underwater ? 1 : 0;
    const hits = horizontal.filter(d => d !== undefined) as number[];
    const enclosed = roof && hits.length >= 5;
    if (!enclosed) return {factor: 0, delay: 0.05, range: 16, muffle};

    const size = horizontal.reduce<number>((sum, d) => sum + (d ?? RAY_DISTANCE), 0) / horizontal.length;
    let room: Room;
    if (size < 4) room = {factor: 0.22, delay: 0.035, range: 10, muffle};          // small room
    else if (size < 10) room = {factor: 0.32, delay: 0.07, range: 14, muffle};     // house / classroom
    else if (size < 20) room = {factor: 0.42, delay: 0.13, range: 18, muffle};     // hall
    else room = {factor: 0.5, delay: 0.22, range: 24, muffle};                     // huge hall / big cave
    if (stoneRatio > 0.5) room.factor = Math.min(0.6, room.factor + 0.1);          // bare stone = caves ring more
    return room;
}

export class DogskinSound {
    private readonly _rooms = new Map<string, Room>();

    constructor() {
        world.afterEvents.playerLeave.subscribe(ev => this._rooms.delete(ev.playerId));
        system.runInterval(() => this.Update(), 10);
        system.beforeEvents.startup.subscribe(ev => {
            ev.customCommandRegistry.registerCommand({
                name: "dogskin:fx",
                description: "DOGSKIN: 3D voices + room sound on/off / เปิดปิดเสียง 3D และเสียงก้อง",
                permissionLevel: CommandPermissionLevel.GameDirectors,
                optionalParameters: [{name: "on_or_off", type: CustomCommandParamType.String}],
            }, (_origin: CustomCommandOrigin, value?: string) => {
                const v = (value ?? "").toLowerCase();
                if (v !== "on" && v !== "off")
                    return {status: CustomCommandStatus.Success, message: `DOGSKIN fx: ${FxEnabled() ? "on" : "off"} (/dogskin:fx on | off)`};
                system.run(() => world.setDynamicProperty(FX_KEY, v === "on"));
                return {status: CustomCommandStatus.Success, message: `DOGSKIN fx: ${v}`};
            });
        });
    }

    /** Echo factor, echo delay (seconds), muffle (0..1) around this player's head. */
    public Report(player: Player): number[] {
        const room = this._rooms.get(player.id);
        if (!room || !FxEnabled()) return [0, 0.05, 0];
        const echoOn = world.getDynamicProperty("general:enableCaveEcho") !== false;
        const muffleOn = world.getDynamicProperty("general:enableUnderwaterMuffle") !== false;
        return [echoOn ? room.factor : 0, room.delay, muffleOn ? room.muffle : 0];
    }

    private Update() {
        if (!FxEnabled()) return;
        for (const player of world.getAllPlayers()) {
            try {
                this._rooms.set(player.id, DogskinSound.Measure(player));
            } catch {
                //Do Nothing
            }
        }
    }

    private static Measure(player: Player): Room {
        const dim = player.dimension;
        const head = player.getHeadLocation();
        const cast = (dir: { x: number, y: number, z: number }) => {
            try {
                const hit = dim.getBlockFromRay(head, dir, {
                    maxDistance: RAY_DISTANCE,
                    includeLiquidBlocks: false,
                    includePassableBlocks: false
                });
                if (!hit || LetsSoundThrough(hit.block)) return undefined;
                const b = hit.block.location;
                return {
                    distance: Math.hypot(b.x + 0.5 - head.x, b.y + 0.5 - head.y, b.z + 0.5 - head.z),
                    stone: STONE.test(hit.block.typeId)
                };
            } catch {
                return undefined;
            }
        };
        const up = cast(UP);
        const sides = HORIZONTAL.map(cast);
        const all = [up, ...sides].filter(x => x !== undefined);
        const stoneRatio = all.length ? all.filter(x => x!.stone).length / all.length : 0;
        let underwater = false;
        try {
            underwater = dim.getBlock(head)?.isLiquid ?? false;
        } catch {
            //Do Nothing
        }
        return Classify(up !== undefined, sides.map(x => x?.distance), stoneRatio, underwater);
    }
}
