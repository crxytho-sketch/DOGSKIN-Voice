// DOGSKIN Voice for Mumble - Bedrock add-on.
// Sends every player's position, facing, mic mode, range, group, room sound and personal volumes to the
// DOGSKIN Bridge; Mumble (PC, with the DOGSKIN plugin) and the DOGSKIN Voice Android app do the 3D sound.
// Mumble user name = Xbox gamertag.
import { world } from "@minecraft/server";
import { Bridge } from "./Bridge";
import { DogskinMic } from "./Systems/DogskinMic";
import { DogskinStone } from "./Systems/DogskinStone";
import { DogskinSetup } from "./Systems/DogskinSetup";
import { DogskinSound, FxEnabled } from "./Systems/DogskinSound";
import { DogskinVolume } from "./Systems/DogskinVolume";
const round = (n, d = 100) => Math.round(n * d) / d;
let mic;
let stone;
const sound = new DogskinSound();
const volume = new DogskinVolume();
function ReportPlayer(p, online) {
    const head = p.getHeadLocation();
    const rot = p.getRotation();
    const m = mic.Report(p);
    return {
        n: p.name,
        d: p.dimension.id.replace("minecraft:", ""),
        p: [round(head.x), round(head.y), round(head.z)],
        y: round(rot.y, 10),
        pt: round(rot.x, 10),
        ...m,
        e: sound.Report(p),
        v: volume.Report(p, online),
        ...stone.Report(p, m),
    };
}
function Collect() {
    const online = world.getAllPlayers();
    const players = [];
    for (const p of online) {
        try {
            players.push(ReportPlayer(p, online));
        }
        catch {
            //Player is loading / leaving: skip this round
        }
    }
    return { fx: FxEnabled(), players };
}
const bridge = new Bridge(() => ({ ...Collect(), ok: bridge.Confirmed() }));
mic = new DogskinMic(bridge, volume);
stone = new DogskinStone({
    Talking: p => bridge.Talking.has(p.name.toLowerCase()),
    Online: () => bridge.Connected(),
    Linked: p => bridge.Linked.has(p.name.toLowerCase()),
    Name: p => DogskinMic.DisplayName(p),
    RefreshHud: id => mic.RefreshHud(id),
});
mic.Note = (p, text, ms) => stone.Tell(p, text, ms);
new DogskinSetup(bridge);
