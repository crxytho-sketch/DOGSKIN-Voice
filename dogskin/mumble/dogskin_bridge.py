#!/usr/bin/env python3
# DOGSKIN Bridge - links a Minecraft Bedrock world to a Mumble server.
#
#   Bedrock add-on  --POST /v1/game-->  bridge  <--GET /v1/me--  DOGSKIN Mumble plugin (PC) / DOGSKIN Voice app (Android)
#
# The add-on sends every player's position, facing, mic mode (off / nearby / whole world / group), range,
# room sound and personal volumes 10 times a second. Each voice client asks for its own player and gets back
# who it may hear right now and where they stand, so 3D sound, range, groups and world mic all happen in
# the clients. Mumble user name = Xbox gamertag (case does not matter).
#
# Python 3 standard library only. Settings come from environment variables:
#   DOGSKIN_BRIDGE_PORT  (default 9060)
#   DOGSKIN_BRIDGE_KEY   or DOGSKIN_BRIDGE_KEYFILE (default /opt/dogskin/bridge-key.txt)
#
# GPL-3.0 - part of DOGSKIN Voice.
import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

VERSION = "2.1.0"
PORT = int(os.environ.get("DOGSKIN_BRIDGE_PORT", "9060"))
KEYFILE = os.environ.get("DOGSKIN_BRIDGE_KEYFILE", "/opt/dogskin/bridge-key.txt")
# Xbox names (one per line) that may listen to everyone from Mumble without being in the game.
ADMINFILE = os.environ.get("DOGSKIN_VOICE_ADMINS", "/opt/dogskin/voice-admins.txt")

GAME_STALE = 5.0      # seconds without add-on data -> "game offline"
CLIENT_STALE = 3.0    # seconds without polls -> client counted as gone
TALK_HOLD = 0.6       # a "talking" report counts this long
RANGE_SLACK = 2.0     # extra blocks sent around a speaker's range (clients fade to 0 at the range)
MAX_BODY = 512 * 1024

MODE_OFF, MODE_NEAR, MODE_WORLD, MODE_GROUP = 0, 1, 2, 3


def norm(name):
    """Same player whatever the app did to the name: case, %20 / _ for spaces, double spaces."""
    n = str(name).replace("%20", " ").replace("_", " ").lower()
    return " ".join(n.split())


def load_key():
    key = os.environ.get("DOGSKIN_BRIDGE_KEY", "").strip()
    if key:
        return key
    try:
        with open(KEYFILE, "r", encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return ""


KEY = load_key()


class State:
    def __init__(self):
        self.lock = threading.Lock()
        self.players = {}        # lower name -> player dict from the add-on
        self.game_at = 0.0       # time of the last add-on update
        self.fx = True
        self.clients = {}        # lower name -> {"at": t, "kind": "pc"|"android", "talk_until": t}

    # ------------------------------------------------------------ add-on side
    def update_game(self, body):
        players = {}
        for p in body.get("players", []):
            try:
                name = str(p["n"])
                pos = p.get("p") or [0, 0, 0]
                players[norm(name)] = {
                    "n": name,
                    "d": str(p.get("d", "overworld")),
                    "p": [float(pos[0]), float(pos[1]), float(pos[2])],
                    "y": float(p.get("y", 0)),
                    "pt": float(p.get("pt", 0)),
                    "m": int(p.get("m", 0)),
                    "g": int(p.get("g", -1)),
                    "r": max(1.0, min(64.0, float(p.get("r", 30)))),
                    "df": bool(p.get("df", False)),
                    "e": [float(x) for x in (p.get("e") or [0, 0.05, 0])][:3],
                    "v": {norm(k): int(v) for k, v in (p.get("v") or {}).items()},
                }
            except (KeyError, TypeError, ValueError, IndexError):
                continue
        now = time.monotonic()
        with self.lock:
            self.players = players
            self.game_at = now
            self.fx = bool(body.get("fx", True))
            talk = [c_name for c_name, c in self.clients.items()
                    if c["talk_until"] > now and c_name in players]
            linked = {c_name: c["kind"] for c_name, c in self.clients.items()
                      if now - c["at"] < CLIENT_STALE}
        return {
            "ok": True,
            "talk": [players[n]["n"] for n in talk],
            "cl": {players[n]["n"] if n in players else n: k for n, k in linked.items()},
        }

    # ------------------------------------------------------------ voice client side
    def client_poll(self, name, talking, kind):
        lname = norm(name)
        now = time.monotonic()
        with self.lock:
            c = self.clients.setdefault(lname, {"at": now, "kind": kind, "talk_until": 0.0})
            c["at"] = now
            c["kind"] = kind
            if talking:
                c["talk_until"] = now + TALK_HOLD
            if not self.game_at or now - self.game_at > GAME_STALE:
                return {"ok": False, "why": "noGame"}
            me = self.players.get(lname)
            if me is None:
                return {"ok": False, "why": "notInGame"}
            others = []
            mx, my, mz = me["p"]
            for oname, o in self.players.items():
                if oname == lname:
                    continue
                m = o["m"]
                if m == MODE_WORLD:
                    pass
                elif m == MODE_GROUP:
                    if me["g"] < 0 or o["g"] != me["g"]:
                        continue
                elif m == MODE_NEAR:
                    if o["d"] != me["d"]:
                        continue
                    ox, oy, oz = o["p"]
                    if (ox - mx) ** 2 + (oy - my) ** 2 + (oz - mz) ** 2 > (o["r"] + RANGE_SLACK) ** 2:
                        continue
                else:
                    continue
                others.append([o["n"], round(o["p"][0], 2), round(o["p"][1], 2), round(o["p"][2], 2), m,
                               round(o["r"], 1), [round(x, 3) for x in o["e"]]])
            age = int((now - self.game_at) * 1000)
            return {
                "ok": True,
                "age": age,
                "fx": self.fx,
                "me": {"n": me["n"], "p": [round(x, 2) for x in me["p"]], "y": round(me["y"], 1),
                       "pt": round(me["pt"], 1), "m": me["m"], "g": me["g"], "df": me["df"],
                       "e": [round(x, 3) for x in me["e"]], "d": me["d"]},
                "o": others,
                "v": me["v"],
            }

    def routes(self, talking):
        """For the Mumble server: who may hear whom right now (text, names normalized)."""
        now = time.monotonic()
        with self.lock:
            for n in talking:
                c = self.clients.get(n)
                if c is None:
                    # an app that does not ask the bridge itself (iPhone): only its talking is known
                    self.clients[n] = {"at": 0.0, "kind": "mumble", "talk_until": now + TALK_HOLD}
                else:
                    c["talk_until"] = now + TALK_HOLD
            if not self.game_at or now - self.game_at > GAME_STALE:
                return "off\n"
            players = self.players
            lines = ["ok", "\t".join(["in"] + list(players.keys()))]
            admins = voice_admins()
            if admins:
                lines.append("\t".join(["a"] + admins))
            for lname, o in players.items():
                if o["m"] == MODE_NEAR:
                    lines.append("p\t%s\t%.2f\t%.2f\t%.2f" % (lname, o["p"][0], o["p"][1], o["p"][2]))
            for lname, me in players.items():
                heard = []
                mx, my, mz = me["p"]
                for oname, o in players.items():
                    if oname == lname or me["df"]:
                        continue
                    m = o["m"]
                    if m == MODE_WORLD:
                        heard.append(oname)
                    elif m == MODE_GROUP:
                        if me["g"] >= 0 and o["g"] == me["g"]:
                            heard.append(oname)
                    elif m == MODE_NEAR and o["d"] == me["d"]:
                        ox, oy, oz = o["p"]
                        if (ox - mx) ** 2 + (oy - my) ** 2 + (oz - mz) ** 2 <= (o["r"] + RANGE_SLACK) ** 2:
                            heard.append(oname)
                lines.append("\t".join(["h", lname] + heard))
            return "\n".join(lines) + "\n"

    def status(self):
        now = time.monotonic()
        with self.lock:
            return {
                "ok": True,
                "version": VERSION,
                "game": None if not self.game_at else round(now - self.game_at, 1),
                "players": len(self.players),
                "clients": sum(1 for c in self.clients.values() if now - c["at"] < CLIENT_STALE),
            }

    def gc(self):
        now = time.monotonic()
        with self.lock:
            for n in [n for n, c in self.clients.items() if now - c["at"] > 300]:
                del self.clients[n]


_admins = {"mtime": None, "names": []}


def voice_admins():
    """Names from ADMINFILE (re-read when the file changes), normalized like every other name."""
    try:
        mtime = os.path.getmtime(ADMINFILE)
    except OSError:
        _admins["mtime"], _admins["names"] = None, []
        return []
    if mtime != _admins["mtime"]:
        names = []
        try:
            with open(ADMINFILE, encoding="utf-8") as f:
                for line in f:
                    line = line.split("#", 1)[0].strip()
                    if line:
                        n = norm(line)
                        if n and n not in names:
                            names.append(n)
        except OSError:
            pass
        _admins["mtime"], _admins["names"] = mtime, names
    return _admins["names"]


STATE = State()


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True
    wbufsize = 64 * 1024  # headers + body leave in one packet (flushed after every request)
    server_version = "DOGSKIN-Bridge/" + VERSION

    def log_message(self, fmt, *args):  # quiet: no log line per request
        pass

    def send_json(self, code, obj):
        data = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Dogskin-Key")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        url = urlparse(self.path)
        q = parse_qs(url.query)
        if url.path == "/v1/me":
            name = (q.get("n") or [""])[0].strip()
            if not name or len(name) > 64:
                return self.send_json(400, {"ok": False, "why": "name"})
            talking = (q.get("t") or ["0"])[0] == "1"
            kind = (q.get("c") or ["pc"])[0][:12]
            return self.send_json(200, STATE.client_poll(name, talking, kind))
        if url.path == "/v1/routes":
            if self.client_address[0] not in ("127.0.0.1", "::1", "::ffff:127.0.0.1"):
                return self.send_json(403, {"ok": False})
            talking = [norm(n) for n in (q.get("t") or [""])[0].split(",") if n.strip()]
            data = STATE.routes(talking).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if url.path in ("/", "/v1/status"):
            return self.send_json(200, STATE.status())
        self.send_json(404, {"ok": False})

    def do_POST(self):
        url = urlparse(self.path)
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BODY:
            return self.send_json(413, {"ok": False})
        raw = self.rfile.read(length)
        if url.path != "/v1/game":
            return self.send_json(404, {"ok": False})
        if not KEY or self.headers.get("X-Dogskin-Key", "") != KEY:
            return self.send_json(403, {"ok": False, "why": "key"})
        try:
            body = json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return self.send_json(400, {"ok": False, "why": "json"})
        self.send_json(200, STATE.update_game(body))


def janitor():
    while True:
        time.sleep(60)
        STATE.gc()


def main():
    if not KEY:
        print("DOGSKIN Bridge: no key. Put one in %s or DOGSKIN_BRIDGE_KEY." % KEYFILE, file=sys.stderr)
        sys.exit(1)
    threading.Thread(target=janitor, daemon=True).start()
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    server.daemon_threads = True
    print("DOGSKIN Bridge %s on port %d" % (VERSION, PORT), flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
