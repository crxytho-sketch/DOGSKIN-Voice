// DOGSKIN Sound: makes voices sound like they are really in the world.
//   3D       - voices come from the left / right depending on where the speaker stands (directional effect, bit 0x0020).
//   Rooms    - a small room gives a short slap-back, a big hall or cave a longer echo, outdoors none.
//   Water    - head under water = muffled voice.
// Runs every 10 game ticks and only sends a value to the voice server when it changes.
import {Player, system, world} from "@minecraft/server";
import {VoiceCraft} from "../API/VoiceCraft";
import {BindingSystem} from "../API/Systems/BindingSystem";
import {McApiSetEffectRequestPacket} from "../API/Network/McApiPackets/Request/McApiSetEffectRequestPacket";
import {McApiSetEntityPropertyRequestPacket} from "../API/Network/McApiPackets/Request/McApiSetEntityPropertyRequestPacket";
import {DirectionalEffect} from "../API/Effects/DirectionalEffect";
import {PropertyType} from "../API/Data/Enums";

export const DIRECTIONAL_BIT = 0x0020;

const ECHO_FACTOR = "ProximityEchoEffect:Factor";
const ECHO_DELAY = "ProximityEchoEffect:Delay";
const ECHO_RANGE = "ProximityEchoEffect:Range";
const MUFFLE_FACTOR = "ProximityMuffleEffect:Factor";

const RAY_DISTANCE = 32;
const S = Math.SQRT1_2;
const HORIZONTAL = [
    {x: 1, y: 0, z: 0}, {x: -1, y: 0, z: 0}, {x: 0, y: 0, z: 1}, {x: 0, y: 0, z: -1},
    {x: S, y: 0, z: S}, {x: -S, y: 0, z: S}, {x: S, y: 0, z: -S}, {x: -S, y: 0, z: -S},
];
const UP = {x: 0, y: 1, z: 0};
const STONE = /stone|deepslate|tuff|granite|diorite|andesite|basalt|netherrack|calcite|dripstone|ore|bedrock|obsidian|end_stone/;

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
    private readonly _sent = new Map<number, string>();
    private _tick = 0;

    constructor(private readonly _vc: VoiceCraft, private readonly _bs: BindingSystem) {
        this._vc.OnConnected.Subscribe(() => {
            this._sent.clear();
            this.SendPresets();
        });
        system.runInterval(() => this.Update(), 10);
    }

    /** 3D voices for everyone talking nearby. */
    private SendPresets() {
        try {
            const directional = new DirectionalEffect();
            directional.WetDry = 1;
            this._vc.SendPacket(new McApiSetEffectRequestPacket(DIRECTIONAL_BIT, directional));
        } catch {
            //Do Nothing
        }
    }

    private Update() {
        if (this._vc.Token === undefined) return;
        this._tick++;
        const echoOn = world.getDynamicProperty("general:enableCaveEcho") !== false;
        const muffleOn = world.getDynamicProperty("general:enableUnderwaterMuffle") !== false;
        for (const player of world.getAllPlayers()) {
            try {
                const entityId = this._bs.GetBoundEntity(player.id);
                if (entityId === undefined) continue;
                const room = DogskinSound.Measure(player);
                const factor = echoOn ? room.factor : 0;
                const muffle = muffleOn ? room.muffle : 0;
                const key = `${factor}|${room.delay}|${room.range}|${muffle}`;
                // Re-send everything every ~10 s in case the voice server restarted.
                if (this._sent.get(entityId) === key && this._tick % 20 !== 0) continue;
                this._vc.SendPacket(new McApiSetEntityPropertyRequestPacket(entityId, ECHO_FACTOR, PropertyType.Float, factor));
                this._vc.SendPacket(new McApiSetEntityPropertyRequestPacket(entityId, ECHO_DELAY, PropertyType.Float, room.delay));
                this._vc.SendPacket(new McApiSetEntityPropertyRequestPacket(entityId, ECHO_RANGE, PropertyType.Float, room.range));
                this._vc.SendPacket(new McApiSetEntityPropertyRequestPacket(entityId, MUFFLE_FACTOR, PropertyType.Float, muffle));
                this._sent.set(entityId, key);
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
                if (!hit) return undefined;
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
