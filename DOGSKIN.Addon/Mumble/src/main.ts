// DOGSKIN Voice for Mumble - Bedrock add-on.
// Sends every player's position, facing, mic mode, range, group, room sound and personal volumes to the
// DOGSKIN Bridge; Mumble (PC, with the DOGSKIN plugin) and the DOGSKIN Voice Android app do the 3D sound.
// Mumble user name = Xbox gamertag.
import {Player, world} from "@minecraft/server";
import {Bridge, GameReport, PlayerReport} from "./Bridge";
import {DogskinMic} from "./Systems/DogskinMic";
import {DogskinSetup} from "./Systems/DogskinSetup";
import {DogskinSound, FxEnabled} from "./Systems/DogskinSound";
import {DogskinVolume} from "./Systems/DogskinVolume";

const round = (n: number, d = 100) => Math.round(n * d) / d;

let mic: DogskinMic;
const sound = new DogskinSound();
const volume = new DogskinVolume();

function ReportPlayer(p: Player, online: Player[]): PlayerReport {
    const head = p.getHeadLocation();
    const rot = p.getRotation();
    return {
        n: p.name,
        d: p.dimension.id.replace("minecraft:", ""),
        p: [round(head.x), round(head.y), round(head.z)],
        y: round(rot.y, 10),
        pt: round(rot.x, 10),
        ...mic.Report(p),
        e: sound.Report(p),
        v: volume.Report(p, online),
    };
}

function Collect(): GameReport {
    const online = world.getAllPlayers();
    const players: PlayerReport[] = [];
    for (const p of online) {
        try {
            players.push(ReportPlayer(p, online));
        } catch {
            //Player is loading / leaving: skip this round
        }
    }
    return {fx: FxEnabled(), players};
}

const bridge = new Bridge(Collect);
mic = new DogskinMic(bridge, volume);
new DogskinSetup(bridge);
