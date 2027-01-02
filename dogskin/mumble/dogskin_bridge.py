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
# Calls (communication crystals): "c" = who I talk to, "cm" = my crystal's mic is off, "sp" = its speaker is on. The two
# hear each other anywhere at full volume, like the world mic; with the speaker on, people around the holder hear the
# other one too, from where the holder stands. The voice apps need nothing new for it.
#
# Python 3 standard library only. Settings come from environment variables:
#   DOGSKIN_BRIDGE_PORT  (default 9060)
#   DOGSKIN_BRIDGE_KEY   or DOGSKIN_BRIDGE_KEYFILE (default /opt/dogskin/bridge-key.txt)
#
# Who is who: the DOGSKIN Mumble server tells us who is connected (session, certificate, address, and a secret the voice app
# made up). From then on a player's place is only given to the app that is connected under that name. A name belongs to the
# devices its player has used while in the game; a new device waits until the player types /dogskin:voice in the game.
#
# GPL-3.0 - part of DOGSKIN Voice.
import hmac
import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

VERSION = "2.28.0"
PORT = int(os.environ.get("DOGSKIN_BRIDGE_PORT", "9060"))
KEYFILE = os.environ.get("DOGSKIN_BRIDGE_KEYFILE", "/opt/dogskin/bridge-key.txt")
# Xbox names (one per line) that may listen to everyone from Mumble without being in the game.
ADMINFILE = os.environ.get("DOGSKIN_VOICE_ADMINS", "/opt/dogskin/voice-admins.txt")

# Which devices belong to a name: "name<TAB>certificate<TAB>certificate...". Delete a line to start afresh.
DEVICEFILE = os.environ.get("DOGSKIN_VOICE_DEVICES", os.path.join(
    os.path.dirname(KEYFILE), os.path.basename(KEYFILE).replace("bridge-key", "voice-devices", 1)
    if "bridge-key" in os.path.basename(KEYFILE) else "voice-devices.txt"))
MAX_DEVICES = 6       # per name, the oldest drops out
IDLE = 30             # seconds a silent connection is kept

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


def in_call(a, aname, b, bname):
    """Both sides must say that they talk to each other."""
    return bname in a["c"] and aname in b["c"]


def hears(me, lname, o, oname, players):
    """How `me` hears `o` right now: (mode, position, range), or None."""
    if in_call(me, lname, o, oname) and not o["cm"]:
        return MODE_WORLD, o["p"], o["r"]
    m = o["m"]
    if m == MODE_WORLD:
        return m, o["p"], o["r"]
    if m == MODE_GROUP and me["g"] >= 0 and o["g"] == me["g"]:
        return m, o["p"], o["r"]

    def far(p):
        return sum((a - b) ** 2 for a, b in zip(p, me["p"])) ** 0.5

    best = None
    if m == MODE_NEAR and o["d"] == me["d"] and far(o["p"]) <= o["r"] + RANGE_SLACK:
        best = (far(o["p"]) / o["r"], (m, o["p"], o["r"]))
    # out of the speaker of a crystal near me
    if o["c"] and not o["cm"]:
        for hname in o["c"]:
            h = players.get(hname)
            if (h is None or hname == lname or not h["sp"] or h["d"] != me["d"] or not in_call(h, hname, o, oname)
                    or far(h["p"]) > h["r"] + RANGE_SLACK):
                continue
            loud = far(h["p"]) / h["r"]
            if best is None or loud < best[0]:
                best = (loud, (MODE_NEAR, h["p"], h["r"]))
    return best[1] if best else None


class Devices:
    """Who is connected to the Mumble server and whether the name is really theirs. Used under STATE.lock."""

    def __init__(self, path):
        self.path = path
        self.members = None      # None = a Mumble server that does not tell (older build): nobody is checked
        self.known = {}          # lower name -> [certificate, ...]
        try:
            with open(path, encoding="utf-8") as f:
                for line in f:
                    cols = line.rstrip("\n").split("\t")
                    if len(cols) > 1 and cols[0]:
                        self.known[cols[0]] = [c for c in cols[1:] if c]
        except OSError:
            pass

    def save(self):
        try:
            tmp = self.path + ".new"
            with open(tmp, "w", encoding="utf-8") as f:
                for name, ids in sorted(self.known.items()):
                    f.write("\t".join([name] + ids) + "\n")
            os.replace(tmp, self.path)
        except OSError as e:
            print("DOGSKIN Bridge: cannot save %s: %s" % (self.path, e), file=sys.stderr, flush=True)

    def set_members(self, text):
        """ "session.certificate.key|ip|name,..." from the Mumble server."""
        members = {}
        for item in text.split(","):
            try:
                ids, ip, name = item.split("|", 2)
                session, cert, key = ids.split(".")
                name = norm(name)
                members.setdefault(name, []).append({"s": int(session), "id": cert or "nocert", "key": key, "ip": plain_ip(ip)})
            except ValueError:
                continue
        self.members = members

    def learn(self, players):
        """The first device a player uses while in the game is theirs."""
        changed = False
        for name, who in (self.members or {}).items():
            if name in players and name not in self.known:
                first = min(who, key=lambda m: m["s"])
                if first["id"] != "nocert":      # an app without a certificate cannot be recognised again
                    self.known[name] = [first["id"]]
                    changed = True
        if changed:
            self.save()

    def confirm(self, name, only):
        """The player says in the game: what is connected now is me."""
        ids = []
        for m in (self.members or {}).get(name, []):
            if m["id"] not in ids:
                ids.append(m["id"])
        if not ids:
            return
        old = [] if only else [i for i in self.known.get(name, []) if i not in ids]
        new = (old + ids)[-MAX_DEVICES:]
        if new != self.known.get(name):
            self.known[name] = new
            self.save()

    def fine(self, name):
        """The connections under this name that are really this player's."""
        who = (self.members or {}).get(name, [])
        ids = self.known.get(name)
        if ids is None:
            return who[:1] if len(who) < 2 else [min(who, key=lambda m: m["s"])]
        return [m for m in who if m["id"] in ids]

    def strangers(self):
        """Sessions that use somebody else's name."""
        out = []
        for name, who in (self.members or {}).items():
            good = self.fine(name)
            out += [m["s"] for m in who if m not in good]
        return out

    def refuse(self, name, key, ip):
        """Why this /v1/me caller gets no answer, or None."""
        if self.members is None:
            return None
        if name not in self.members:
            return "notInVoice"
        good = self.fine(name)
        if not good:
            return "otherDevice"
        for m in good:
            if m["key"]:
                if key and hmac.compare_digest(m["key"], key):
                    return None
            elif m["ip"] == ip:         # apps from before 2.27 send no secret: at least the same address
                return None
        return "identity"


def plain_ip(ip):
    return ip[7:] if ip.lower().startswith("::ffff:") and "." in ip else ip


class State:
    def __init__(self):
        self.dev = Devices(DEVICEFILE)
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
                    "c": [norm(x) for x in (p.get("c") or [])][:4],
                    "sp": bool(p.get("sp", False)),
                    "cm": bool(p.get("cm", False)),
                }
            except (KeyError, TypeError, ValueError, IndexError):
                continue
        now = time.monotonic()
        with self.lock:
            self.players = players
            self.game_at = now
            self.fx = bool(body.get("fx", True))
            for name, only in (body.get("ok") or {}).items():
                if norm(name) in players:
                    self.dev.confirm(norm(name), bool(only))
            self.dev.learn(players)
            talk = [c_name for c_name, c in self.clients.items()
                    if c["talk_until"] > now and c_name in players]
            linked = {c_name: c["kind"] for c_name, c in self.clients.items()
                      if now - c["at"] < CLIENT_STALE}
            stranger = []
            for n in self.dev.members or ():
                if n in players:
                    if not self.dev.fine(n):
                        stranger.append(players[n]["n"])
                    else:       # connected with an app that does not ask us itself (iPhone)
                        linked.setdefault(n, "mumble")
        return {
            "ok": True,
            "talk": [players[n]["n"] for n in talk],
            "cl": {players[n]["n"] if n in players else n: k for n, k in linked.items()},
            "nv": stranger,     # somebody is connected under this name with a device we do not know
        }

    # ------------------------------------------------------------ voice client side
    def client_poll(self, name, talking, kind, key="", ip=""):
        lname = norm(name)
        now = time.monotonic()
        with self.lock:
            no = self.dev.refuse(lname, key, ip)
            if no:
                return {"ok": False, "why": no}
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
            for oname, o in self.players.items():
                how = None if oname == lname else hears(me, lname, o, oname, self.players)
                if how is None:
                    continue
                m, p, rng = how
                row = [o["n"], round(p[0], 2), round(p[1], 2), round(p[2], 2), m,
                       round(rng, 1), [round(x, 3) for x in o["e"]]]
                if in_call(me, lname, o, oname) and not o["cm"]:
                    row.append(1)  # through the crystal: the app has its own volume for that
                others.append(row)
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

    def routes(self, talking, members=None):
        """For the Mumble server: who may hear whom right now (text, names normalized)."""
        now = time.monotonic()
        with self.lock:
            if members is not None:
                self.dev.set_members(members)
            for n in talking:
                c = self.clients.get(n)
                if c is None:
                    # an app that does not ask the bridge itself (iPhone): only its talking is known
                    self.clients[n] = {"at": 0.0, "kind": "mumble", "talk_until": now + TALK_HOLD}
                else:
                    c["talk_until"] = now + TALK_HOLD
            if not self.game_at:
                return "off\n"
            # the game went away (restart): nobody is in it, so nobody hears anybody until it is back
            players = self.players if now - self.game_at <= GAME_STALE else {}
            lines = ["ok", "\t".join(["in"] + list(players.keys()))]
            admins = voice_admins()
            if self.dev.members is not None:
                # listening to everybody: only from a device this admin has used in the game
                admins = [a for a in admins if a in self.dev.known]
                blocked = self.dev.strangers()
                if blocked:
                    lines.append("\t".join(["x"] + [str(s) for s in blocked]))
            if admins:
                lines.append("\t".join(["a"] + admins))
            for lname, o in players.items():
                # no place for somebody in a call: the other one must hear them from any distance
                if o["m"] == MODE_NEAR and not any(q in players and in_call(o, lname, players[q], q) for q in o["c"]):
                    lines.append("p\t%s\t%.2f\t%.2f\t%.2f" % (lname, o["p"][0], o["p"][1], o["p"][2]))
            for lname, me in players.items():
                heard = []
                for oname, o in players.items():
                    if oname != lname and not me["df"] and hears(me, lname, o, oname, players):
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
    timeout = IDLE  # a phone that lost its network never says goodbye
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
        q = parse_qs(url.query, keep_blank_values=True)
        if url.path == "/v1/me":
            name = (q.get("n") or [""])[0].strip()
            if not name or len(name) > 64:
                return self.send_json(400, {"ok": False, "why": "name"})
            talking = (q.get("t") or ["0"])[0] == "1"
            kind = (q.get("c") or ["pc"])[0][:12]
            return self.send_json(200, STATE.client_poll(
                name, talking, kind, (q.get("k") or [""])[0], plain_ip(self.client_address[0])))
        if url.path == "/v1/routes":
            if self.client_address[0] not in ("127.0.0.1", "::1", "::ffff:127.0.0.1"):
                return self.send_json(403, {"ok": False})
            talking = [norm(n) for n in (q.get("t") or [""])[0].split(",") if n.strip()]
            data = STATE.routes(talking, q["u"][0] if "u" in q else None).encode("utf-8")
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
        if not KEY or not hmac.compare_digest(
                self.headers.get("X-Dogskin-Key", "").encode(), KEY.encode()):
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
