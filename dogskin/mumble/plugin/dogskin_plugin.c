/*
 * DOGSKIN Voice - Mumble plugin (Mumble 1.4 or newer, Windows / macOS / Linux)
 *
 * Talks to the DOGSKIN Bridge on the voice server (the add-on sends Minecraft Bedrock positions there) and
 *  - mixes every voice itself in stereo (like the DOGSKIN Android app): left / right from where the speaker
 *    stands relative to where you look, the far ear a little later and duller, quieter and duller from behind,
 *  - fades every voice by distance and the speaker's range, lets you hear the whole-world mic anywhere and
 *    your group's mic only in your group, silences people whose mic item is off,
 *  - applies your personal volumes (0-500 %, set in game by tapping a player), room echo and the
 *    under-water muffle,
 *  - mutes your Mumble mic while your mic item is off and tells the add-on when you talk.
 *
 * Mumble's own positional audio is not used (it read past the part of the buffer a plugin may change, which
 * crackled and leaked sound from far away players), so "Link to game" / "Positional audio" do not matter.
 *
 * Your Mumble user name must be your Xbox gamertag. The bridge address comes from the voice server's root
 * channel name ("DOGSKIN @ 1.2.3.4:9060", set by the DOGSKIN installer) or its description
 * ("dogskin-bridge=1.2.3.4:9060").
 *
 * GPL-3.0 - part of DOGSKIN Voice. MumblePlugin.h is (c) The Mumble Developers, BSD-3-Clause.
 */
#ifndef MUMBLE_PLUGIN_API_MINOR_MACRO
#	define MUMBLE_PLUGIN_API_MINOR_MACRO 0 /* API 1.0 = works with Mumble 1.4, 1.5 and newer */
#endif
#ifdef _WIN32
#	define _CRT_RAND_S /* rand_s */
#endif
#include "MumblePlugin.h"

#include <ctype.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#	define WIN32_LEAN_AND_MEAN
#	include <winsock2.h>
#	include <ws2tcpip.h>
#	include <windows.h>
typedef SOCKET sock_t;
#	define BAD_SOCK INVALID_SOCKET
#	define closesock closesocket
typedef CRITICAL_SECTION lock_t;
#	define LOCK_INIT(l) InitializeCriticalSection(&(l))
#	define LOCK(l) EnterCriticalSection(&(l))
#	define UNLOCK(l) LeaveCriticalSection(&(l))
#	define LOCK_FREE(l) DeleteCriticalSection(&(l))
#	define TRYLOCK(l) (TryEnterCriticalSection(&(l)) != 0)
static void sleep_ms(int ms) { Sleep((DWORD) ms); }
static double now_s(void) { return (double) GetTickCount64() / 1000.0; }
#else
#	include <arpa/inet.h>
#	include <errno.h>
#	include <fcntl.h>
#	include <netdb.h>
#	include <netinet/in.h>
#	include <netinet/tcp.h>
#	include <pthread.h>
#	include <sys/select.h>
#	include <sys/socket.h>
#	include <sys/time.h>
#	include <time.h>
#	include <unistd.h>
typedef int sock_t;
#	define BAD_SOCK (-1)
#	define closesock close
typedef pthread_mutex_t lock_t;
#	define LOCK_INIT(l) pthread_mutex_init(&(l), NULL)
#	define LOCK(l) pthread_mutex_lock(&(l))
#	define UNLOCK(l) pthread_mutex_unlock(&(l))
#	define LOCK_FREE(l) pthread_mutex_destroy(&(l))
#	define TRYLOCK(l) (pthread_mutex_trylock(&(l)) == 0)
static void sleep_ms(int ms) {
	struct timespec ts;
	ts.tv_sec  = ms / 1000;
	ts.tv_nsec = (long) (ms % 1000) * 1000000L;
	nanosleep(&ts, NULL);
}
static double now_s(void) {
	struct timespec ts;
	clock_gettime(CLOCK_MONOTONIC, &ts);
	return (double) ts.tv_sec + (double) ts.tv_nsec / 1e9;
}
#endif

#define DS_VERSION_MAJOR 2
#define DS_VERSION_MINOR 3
#define DS_VERSION_PATCH 0

#define MAX_USERS 256   /* Mumble sessions we keep a name for (by user id) */
#define MAX_OTHERS 160  /* players the bridge says we may hear */
#define MAX_VOL 160
#define NAME_LEN 64
#define POLL_MS 120
#define ECHO_MAX 28800 /* 0.6 s at 48 kHz */
#define ITD_MAX 64      /* history for the far-ear delay, > 0.7 ms at 48 kHz */

#define MODE_OFF 0
#define MODE_NEAR 1
#define MODE_WORLD 2
#define MODE_GROUP 3

static MumbleAPI api;
static mumble_plugin_id_t ownID;
static lock_t g_lock;
static volatile int g_run = 0;
#ifdef _WIN32
static HANDLE g_thread = NULL;
#else
static pthread_t g_thread;
static int g_thread_started = 0;
#endif

/* ------------------------------------------------------------------ shared state (g_lock) */
typedef struct {
	char name[NAME_LEN]; /* lower case */
	float p[3];
	int mode;
	float range;
	float e[3];
} Other;

typedef struct {
	char name[NAME_LEN];
	int pct;
} Vol;

static struct {
	int connected;          /* synchronized with a Mumble server */
	mumble_connection_t conn;
	mumble_userid_t localId;
	char myName[NAME_LEN];  /* as typed in Mumble */
	char key[33];           /* made up for this connection, told only to the voice server: it is really us who ask */
	char host[128];
	int port;
	int talking;            /* local user is talking right now */
	/* from the bridge */
	int valid;              /* last poll returned ok */
	double validAt;
	int fx;
	float p[3], yaw, pitch;
	int mode, group, deaf;
	float e[3];
	Other others[MAX_OTHERS];
	int nOthers;
	Vol vols[MAX_VOL];
	int nVols;
	char status[160];
	/* user id -> lower-case name */
	char users[MAX_USERS][NAME_LEN];
	mumble_userid_t userIds[MAX_USERS];
	int nUsers;
	/* mute requests (done by the poll thread) */
	int lastModeApplied;    /* -1 = never */
} S;

/* lower case, "%20" and "_" as spaces, no double spaces: the same player whatever an app did to the name */
static void lower_copy(char *dst, const char *src, size_t n) {
	size_t k = 0;
	int space = 1;
	for (; src && *src && k + 1 < n; src++) {
		char c = *src;
		if (c == '%' && src[1] == '2' && src[2] == '0') {
			c = ' ';
			src += 2;
		}
		if (c == '_') c = ' ';
		if (c == ' ') {
			if (space) continue;
			space = 1;
		} else
			space = 0;
		dst[k++] = (char) tolower((unsigned char) c);
	}
	while (k > 0 && dst[k - 1] == ' ') k--;
	dst[k] = 0;
}

/* written by the audio thread, read by the poll thread for the status lines in Mumble's log */
static volatile long g_cntDone   = 0; /* voice frames mixed in 3D by this plugin */
static volatile long g_cntBypass = 0; /* voice frames left to Mumble (bridge not ready) */

static void log_msg(const char *msg) {
	if (api.log)
		api.log(ownID, msg);
}

/* ------------------------------------------------------------------ tiny JSON reader (only what the bridge sends) */
typedef struct {
	const char *s;
	const char *end;
} J;

static void j_ws(J *j) {
	while (j->s < j->end && (*j->s == ' ' || *j->s == '\n' || *j->s == '\r' || *j->s == '\t'))
		j->s++;
}
static int j_lit(J *j, char c) {
	j_ws(j);
	if (j->s < j->end && *j->s == c) {
		j->s++;
		return 1;
	}
	return 0;
}
/* reads a string into out (UTF-8 kept, simple escapes decoded); returns 1 on success */
static int j_str(J *j, char *out, size_t n) {
	size_t k = 0;
	j_ws(j);
	if (j->s >= j->end || *j->s != '"')
		return 0;
	j->s++;
	while (j->s < j->end && *j->s != '"') {
		char c = *j->s++;
		if (c == '\\' && j->s < j->end) {
			char e = *j->s++;
			if (e == 'u') { /* \uXXXX -> '?' (names are ASCII gamertags) */
				j->s += (j->end - j->s >= 4) ? 4 : (j->end - j->s);
				c = '?';
			} else if (e == 'n') c = '\n';
			else if (e == 't') c = '\t';
			else c = e;
		}
		if (out && k + 1 < n)
			out[k++] = c;
	}
	if (out && n)
		out[k] = 0;
	if (j->s < j->end)
		j->s++;
	return 1;
}
static double j_num(J *j) {
	char buf[48];
	size_t k = 0;
	j_ws(j);
	while (j->s < j->end && k + 1 < sizeof(buf) && strchr("+-0123456789.eE", *j->s))
		buf[k++] = *j->s++;
	buf[k] = 0;
	return atof(buf);
}
static void j_skip(J *j);
static void j_skip_container(J *j, char open, char close) {
	int depth = 0;
	j_ws(j);
	while (j->s < j->end) {
		char c = *j->s;
		if (c == '"') {
			j_str(j, NULL, 0);
			continue;
		}
		j->s++;
		if (c == open) depth++;
		else if (c == close && --depth == 0) return;
	}
}
static void j_skip(J *j) {
	j_ws(j);
	if (j->s >= j->end) return;
	switch (*j->s) {
		case '"': j_str(j, NULL, 0); break;
		case '{': j_skip_container(j, '{', '}'); break;
		case '[': j_skip_container(j, '[', ']'); break;
		default:
			while (j->s < j->end && !strchr(",}] \n\r\t", *j->s))
				j->s++;
	}
}
static int j_bool(J *j) {
	j_ws(j);
	if (j->end - j->s >= 4 && strncmp(j->s, "true", 4) == 0) {
		j->s += 4;
		return 1;
	}
	j_skip(j);
	return 0;
}
static void j_numarr(J *j, float *out, int n) {
	int i = 0;
	if (!j_lit(j, '[')) {
		j_skip(j);
		return;
	}
	while (!j_lit(j, ']')) {
		double v = j_num(j);
		if (i < n) out[i++] = (float) v;
		j_lit(j, ',');
		if (j->s >= j->end) return;
	}
}

/* parses the /v1/me answer into S (caller holds g_lock) */
static void parse_me(const char *body, size_t len) {
	J j = { body, body + len };
	char key[24];
	int ok = 0;
	S.nOthers = 0;
	S.nVols   = 0;
	if (!j_lit(&j, '{')) return;
	while (!j_lit(&j, '}') && j.s < j.end) {
		if (!j_str(&j, key, sizeof(key))) return;
		j_lit(&j, ':');
		if (!strcmp(key, "ok")) ok = j_bool(&j);
		else if (!strcmp(key, "fx")) S.fx = j_bool(&j);
		else if (!strcmp(key, "why")) j_str(&j, S.status, sizeof(S.status));
		else if (!strcmp(key, "me") && j_lit(&j, '{')) {
			while (!j_lit(&j, '}') && j.s < j.end) {
				char k2[8];
				j_str(&j, k2, sizeof(k2));
				j_lit(&j, ':');
				if (!strcmp(k2, "p")) j_numarr(&j, S.p, 3);
				else if (!strcmp(k2, "y")) S.yaw = (float) j_num(&j);
				else if (!strcmp(k2, "pt")) S.pitch = (float) j_num(&j);
				else if (!strcmp(k2, "m")) S.mode = (int) j_num(&j);
				else if (!strcmp(k2, "g")) S.group = (int) j_num(&j);
				else if (!strcmp(k2, "df")) S.deaf = j_bool(&j);
				else if (!strcmp(k2, "e")) j_numarr(&j, S.e, 3);
				else j_skip(&j);
				j_lit(&j, ',');
			}
		} else if (!strcmp(key, "o") && j_lit(&j, '[')) {
			/* [["name", x, y, z, mode, range, [echo, delay, muffle]], ...] */
			while (!j_lit(&j, ']') && j.s < j.end) {
				Other o;
				char nm[NAME_LEN];
				memset(&o, 0, sizeof(o));
				if (!j_lit(&j, '[')) { j_skip(&j); j_lit(&j, ','); continue; }
				j_str(&j, nm, sizeof(nm));
				lower_copy(o.name, nm, sizeof(o.name));
				j_lit(&j, ','); o.p[0] = (float) j_num(&j);
				j_lit(&j, ','); o.p[1] = (float) j_num(&j);
				j_lit(&j, ','); o.p[2] = (float) j_num(&j);
				j_lit(&j, ','); o.mode = (int) j_num(&j);
				j_lit(&j, ','); o.range = (float) j_num(&j);
				if (j_lit(&j, ',')) j_numarr(&j, o.e, 3);
				while (!j_lit(&j, ']') && j.s < j.end) { j_lit(&j, ','); j_skip(&j); }
				if (S.nOthers < MAX_OTHERS) S.others[S.nOthers++] = o;
				j_lit(&j, ',');
			}
		} else if (!strcmp(key, "v") && j_lit(&j, '{')) {
			while (!j_lit(&j, '}') && j.s < j.end) {
				char nm[NAME_LEN];
				j_str(&j, nm, sizeof(nm));
				j_lit(&j, ':');
				if (S.nVols < MAX_VOL) {
					lower_copy(S.vols[S.nVols].name, nm, NAME_LEN);
					S.vols[S.nVols].pct = (int) j_num(&j);
					S.nVols++;
				} else j_skip(&j);
				j_lit(&j, ',');
			}
		} else j_skip(&j);
		j_lit(&j, ',');
	}
	S.valid = ok;
	if (ok) {
		S.validAt   = now_s();
		S.status[0] = 0;
	}
}

/* ------------------------------------------------------------------ HTTP (keep-alive) */
static sock_t g_sock = BAD_SOCK;
static char g_sockHost[128];
static int g_sockPort;

static void http_close(void) {
	if (g_sock != BAD_SOCK) closesock(g_sock);
	g_sock = BAD_SOCK;
}

static int set_timeouts(sock_t s, int ms) {
#ifdef _WIN32
	DWORD t = (DWORD) ms;
	setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, (const char *) &t, sizeof(t));
	setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, (const char *) &t, sizeof(t));
#else
	struct timeval tv;
	tv.tv_sec  = ms / 1000;
	tv.tv_usec = (ms % 1000) * 1000;
	setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
	setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));
#endif
	{
		int one = 1;
		setsockopt(s, IPPROTO_TCP, TCP_NODELAY, (const char *) &one, sizeof(one));
	}
	return 0;
}

static int http_connect(const char *host, int port) {
	struct addrinfo hints, *res = NULL, *ai;
	char portStr[16];
	memset(&hints, 0, sizeof(hints));
	hints.ai_family   = AF_UNSPEC;
	hints.ai_socktype = SOCK_STREAM;
	snprintf(portStr, sizeof(portStr), "%d", port);
	if (getaddrinfo(host, portStr, &hints, &res) != 0) return 0;
	for (ai = res; ai; ai = ai->ai_next) {
		sock_t s = socket(ai->ai_family, ai->ai_socktype, ai->ai_protocol);
		if (s == BAD_SOCK) continue;
		set_timeouts(s, 1500);
		if (connect(s, ai->ai_addr, (int) ai->ai_addrlen) == 0) {
			g_sock = s;
			break;
		}
		closesock(s);
	}
	freeaddrinfo(res);
	if (g_sock == BAD_SOCK) return 0;
	snprintf(g_sockHost, sizeof(g_sockHost), "%s", host);
	g_sockPort = port;
	return 1;
}

static int send_all(const char *buf, int len) {
	while (len > 0) {
		int n = (int) send(g_sock, buf, len, 0);
		if (n <= 0) return 0;
		buf += n;
		len -= n;
	}
	return 1;
}

/* GET path; body (NUL-terminated) into out; returns body length or -1 */
static int http_get(const char *host, int port, const char *path, char *out, int outSize) {
	static char buf[65536];
	char req[600];
	int have = 0, tries;
	for (tries = 0; tries < 2; tries++) {
		int headerEnd = -1, contentLength = -1, i;
		if (g_sock != BAD_SOCK && (strcmp(g_sockHost, host) || g_sockPort != port)) http_close();
		if (g_sock == BAD_SOCK && !http_connect(host, port)) return -1;
		snprintf(req, sizeof(req),
				 "GET %s HTTP/1.1\r\nHost: %s:%d\r\nUser-Agent: DOGSKIN-Mumble-Plugin/%d.%d\r\nConnection: keep-alive\r\n\r\n",
				 path, host, port, DS_VERSION_MAJOR, DS_VERSION_MINOR);
		if (!send_all(req, (int) strlen(req))) { http_close(); continue; }
		have = 0;
		for (;;) {
			int n = (int) recv(g_sock, buf + have, (int) sizeof(buf) - 1 - have, 0);
			if (n <= 0) break;
			have += n;
			buf[have] = 0;
			if (headerEnd < 0) {
				char *e = strstr(buf, "\r\n\r\n");
				if (e) {
					char *cl;
					headerEnd = (int) (e - buf) + 4;
					for (i = 0; i < headerEnd; i++) buf[i] = (char) tolower((unsigned char) buf[i]);
					cl = strstr(buf, "content-length:");
					contentLength = cl ? atoi(cl + 15) : -1;
				}
			}
			if (headerEnd >= 0 && contentLength >= 0 && have >= headerEnd + contentLength) break;
			if (have >= (int) sizeof(buf) - 1) break;
		}
		if (headerEnd < 0 || contentLength < 0 || have < headerEnd + contentLength) { http_close(); continue; }
		if (contentLength >= outSize) contentLength = outSize - 1;
		memcpy(out, buf + headerEnd, (size_t) contentLength);
		out[contentLength] = 0;
		return contentLength;
	}
	return -1;
}

static void url_encode(const char *in, char *out, size_t n) {
	static const char *hex = "0123456789ABCDEF";
	size_t k = 0;
	for (; *in && k + 4 < n; in++) {
		unsigned char c = (unsigned char) *in;
		if (isalnum(c) || c == '-' || c == '_' || c == '.' || c == '~') out[k++] = (char) c;
		else {
			out[k++] = '%';
			out[k++] = hex[c >> 4];
			out[k++] = hex[c & 15];
		}
	}
	out[k] = 0;
}

/* ------------------------------------------------------------------ poll thread */
static void poll_once(void) {
	static char body[65536];
	char host[128], name[NAME_LEN], enc[3 * NAME_LEN + 1], path[300], key[33];
	int port, talking, n, wantMute = -1;

	LOCK(g_lock);
	if (!S.connected || !S.host[0] || !S.myName[0]) {
		S.valid = 0;
		UNLOCK(g_lock);
		http_close();
		return;
	}
	snprintf(host, sizeof(host), "%s", S.host);
	snprintf(name, sizeof(name), "%s", S.myName);
	snprintf(key, sizeof(key), "%s", S.key);
	port    = S.port;
	talking = S.talking;
	UNLOCK(g_lock);

	url_encode(name, enc, sizeof(enc));
	snprintf(path, sizeof(path), "/v1/me?n=%s&t=%d&c=pc%s%s", enc, talking ? 1 : 0, key[0] ? "&k=" : "", key);
	n = http_get(host, port, path, body, (int) sizeof(body));

	LOCK(g_lock);
	if (n < 0) {
		S.valid = 0;
		snprintf(S.status, sizeof(S.status), "cannot reach the DOGSKIN Bridge at %s:%d", host, port);
	} else {
		parse_me(body, (size_t) n);
		if (S.valid && S.mode != S.lastModeApplied) {
			/* mic item switched: mute Mumble while it is off, unmute when it comes on */
			if (S.lastModeApplied == -1 || (S.mode == MODE_OFF) != (S.lastModeApplied == MODE_OFF))
				wantMute = S.mode == MODE_OFF;
			S.lastModeApplied = S.mode;
		}
	}
	UNLOCK(g_lock);

	if (wantMute >= 0 && g_run && api.requestLocalUserMute)
		api.requestLocalUserMute(ownID, wantMute ? true : false);
}

#ifdef _WIN32
static DWORD WINAPI poll_thread(LPVOID arg) {
#else
static void *poll_thread(void *arg) {
#endif
	char lastStatus[160] = "";
	int loops = 0, lastAudio = 0, lastFx = 1, lastEnv = -1;
	long seenDone = 0, seenBypass = 0;
	(void) arg;
	while (g_run) {
		double t0 = now_s();
		int wait;
		poll_once();
		if (++loops % 25 == 0) { /* every ~3 s: tell the player whether 3D sound really runs */
			long d = g_cntDone - seenDone, b = g_cntBypass - seenBypass;
			int audio = d > 0 ? 1 : (b > 0 ? 2 : lastAudio);
			int fx, env;
			seenDone   = g_cntDone;
			seenBypass = g_cntBypass;
			LOCK(g_lock);
			fx  = S.fx;
			env = !S.valid ? -1 : (S.e[2] > 0.5f ? 2 : (S.e[0] > 0.01f ? 1 : 0));
			UNLOCK(g_lock);
			if (audio != lastAudio) {
				lastAudio = audio;
				log_msg(audio == 1 ? "DOGSKIN: ✔ เสียง 3D ทำงานแล้ว (เสียงคนอื่นผ่านปลั๊กอิน)"
								   : "DOGSKIN: ✖ ได้ยินเสียงคนอื่นแบบธรรมดา ไม่มี 3D เพราะปลั๊กอินยังเชื่อม Bridge ไม่ได้ "
									 "(เข้าเกมหรือยัง? ชื่อ Mumble ตรงกับชื่อ Xbox ไหม?)");
			}
			if (fx != lastFx) {
				lastFx = fx;
				log_msg(fx ? "DOGSKIN: เปิดเสียง 3D และเสียงก้องแล้ว"
						   : "DOGSKIN: แอดมินปิดเสียง 3D และเสียงก้องไว้ (พิมพ์ /dogskin:fx on ในเกมเพื่อเปิด)");
			}
			if (env != lastEnv && env >= 0) {
				log_msg(env == 2 ? "DOGSKIN: อยู่ใต้น้ำ เสียงจะอู้อี้"
						: env == 1 ? "DOGSKIN: อยู่ในอาคาร / ถ้ำ เสียงจะก้อง" : "DOGSKIN: อยู่ที่โล่ง เสียงปกติ");
			}
			if (env >= 0) lastEnv = env;
		}
		LOCK(g_lock);
		if (strcmp(lastStatus, S.status)) {
			snprintf(lastStatus, sizeof(lastStatus), "%s", S.status);
			UNLOCK(g_lock);
			if (lastStatus[0]) {
				char msg[220];
				if (!strcmp(lastStatus, "notInGame"))
					snprintf(msg, sizeof(msg), "DOGSKIN: เข้าเกมก่อน (ชื่อ Mumble ต้องตรงกับชื่อ Xbox)");
				else if (!strcmp(lastStatus, "noGame"))
					snprintf(msg, sizeof(msg), "DOGSKIN: เซิร์ฟเกมยังไม่ส่งข้อมูลมา (/dogskin:setup)");
				else if (!strcmp(lastStatus, "otherDevice"))
					snprintf(msg, sizeof(msg), "DOGSKIN: ชื่อนี้เคยใช้กับเครื่องอื่น ถ้าเป็นคุณ พิมพ์ /dogskin:voice ในเกม");
				else if (!strcmp(lastStatus, "notInVoice") || !strcmp(lastStatus, "identity"))
					msg[0] = 0; /* for a moment, until the voice server has told the bridge about us */
				else
					snprintf(msg, sizeof(msg), "DOGSKIN: %s", lastStatus);
				if (msg[0]) log_msg(msg);
			}
		} else {
			UNLOCK(g_lock);
		}
		wait = POLL_MS - (int) ((now_s() - t0) * 1000.0);
		sleep_ms(wait > 10 ? wait : 10);
	}
	http_close();
	return 0;
}

/* ------------------------------------------------------------------ server info (main thread) */
static void parse_bridge_address(const char *text) {
	const char *at;
	char host[128];
	int port = 9060, k = 0;
	if (!text) return;
	at = strstr(text, "dogskin-bridge=");
	if (at) at += 15;
	else {
		at = strrchr(text, '@');
		if (!at) return;
		at++;
	}
	while (*at == ' ') at++;
	while (*at && k + 1 < (int) sizeof(host) && (isalnum((unsigned char) *at) || *at == '.' || *at == '-'))
		host[k++] = *at++;
	host[k] = 0;
	if (*at == ':') port = atoi(at + 1);
	if (!k || port <= 0 || port > 65535) return;
	LOCK(g_lock);
	snprintf(S.host, sizeof(S.host), "%s", host);
	S.port = port;
	UNLOCK(g_lock);
}

static void read_server(mumble_connection_t conn) {
	const char *text = NULL;
	LOCK(g_lock);
	S.host[0] = 0;
	UNLOCK(g_lock);
	if (api.getChannelName(ownID, conn, 0, &text) == MUMBLE_STATUS_OK && text) {
		parse_bridge_address(text);
		api.freeMemory(ownID, text);
	}
	LOCK(g_lock);
	text = S.host[0] ? "" : NULL;
	UNLOCK(g_lock);
	if (!text && api.getChannelDescription(ownID, conn, 0, &text) == MUMBLE_STATUS_OK && text) {
		parse_bridge_address(text);
		api.freeMemory(ownID, text);
	}
}

static void remember_user(mumble_connection_t conn, mumble_userid_t id) {
	const char *name = NULL;
	int i, slot = -1;
	if (api.getUserName(ownID, conn, id, &name) != MUMBLE_STATUS_OK || !name) return;
	LOCK(g_lock);
	for (i = 0; i < S.nUsers; i++)
		if (S.userIds[i] == id) { slot = i; break; }
	if (slot < 0 && S.nUsers < MAX_USERS) slot = S.nUsers++;
	if (slot >= 0) {
		S.userIds[slot] = id;
		lower_copy(S.users[slot], name, NAME_LEN);
	}
	if (id == S.localId) snprintf(S.myName, sizeof(S.myName), "%s", name);
	UNLOCK(g_lock);
	api.freeMemory(ownID, name);
}

static void read_users(mumble_connection_t conn) {
	mumble_userid_t *users = NULL;
	size_t count = 0, i;
	mumble_userid_t local = 0;
	if (api.getLocalUserID(ownID, conn, &local) == MUMBLE_STATUS_OK) {
		LOCK(g_lock);
		S.localId = local;
		UNLOCK(g_lock);
	}
	if (api.getAllUsers(ownID, conn, &users, &count) != MUMBLE_STATUS_OK || !users) return;
	for (i = 0; i < count; i++) remember_user(conn, users[i]);
	api.freeMemory(ownID, users);
}

static void voices_free(void);

/* ------------------------------------------------------------------ plugin entry points */
mumble_error_t mumble_init(mumble_plugin_id_t pluginID) {
	ownID = pluginID;
	LOCK_INIT(g_lock);
	memset(&S, 0, sizeof(S));
	voices_free();
	S.lastModeApplied = -1;
	S.fx              = 1;
#ifdef _WIN32
	{
		WSADATA wsa;
		WSAStartup(MAKEWORD(2, 2), &wsa);
	}
#endif
	g_run = 1;
#ifdef _WIN32
	g_thread = CreateThread(NULL, 0, poll_thread, NULL, 0, NULL);
#else
	g_thread_started = pthread_create(&g_thread, NULL, poll_thread, NULL) == 0;
#endif
	{
		mumble_connection_t conn;
		bool sync = false;
		if (api.getActiveServerConnection(ownID, &conn) == MUMBLE_STATUS_OK
			&& api.isConnectionSynchronized(ownID, conn, &sync) == MUMBLE_STATUS_OK && sync)
			mumble_onServerSynchronized(conn);
	}
	{
		char msg[160];
		snprintf(msg, sizeof(msg), "DOGSKIN Voice plugin %d.%d.%d พร้อมแล้ว (ชื่อ Mumble ต้องตรงกับชื่อ Xbox)", DS_VERSION_MAJOR,
				 DS_VERSION_MINOR, DS_VERSION_PATCH);
		log_msg(msg);
	}
	return MUMBLE_STATUS_OK;
}

void mumble_shutdown(void) {
	g_run = 0;
#ifdef _WIN32
	if (g_thread) {
		WaitForSingleObject(g_thread, 3000);
		CloseHandle(g_thread);
		g_thread = NULL;
	}
	WSACleanup();
#else
	if (g_thread_started) pthread_join(g_thread, NULL);
	g_thread_started = 0;
#endif
	voices_free();
	LOCK_FREE(g_lock);
}

struct MumbleStringWrapper mumble_getName(void) {
	static const char *name = "DOGSKIN Voice";
	struct MumbleStringWrapper w;
	w.data            = name;
	w.size            = strlen(name);
	w.needsReleasing  = false;
	return w;
}

struct MumbleStringWrapper mumble_getAuthor(void) {
	static const char *author = "DOGSKIN";
	struct MumbleStringWrapper w;
	w.data           = author;
	w.size           = strlen(author);
	w.needsReleasing = false;
	return w;
}

struct MumbleStringWrapper mumble_getDescription(void) {
	static const char *desc = "Minecraft Bedrock proximity voice for DOGSKIN servers: 3D voices, range, world and "
							  "group mic, personal volumes, room echo. Mumble name = Xbox gamertag.";
	struct MumbleStringWrapper w;
	w.data           = desc;
	w.size           = strlen(desc);
	w.needsReleasing = false;
	return w;
}

mumble_version_t mumble_getAPIVersion(void) {
	return MUMBLE_PLUGIN_API_VERSION;
}

mumble_version_t mumble_getVersion(void) {
	mumble_version_t v;
	v.major = DS_VERSION_MAJOR;
	v.minor = DS_VERSION_MINOR;
	v.patch = DS_VERSION_PATCH;
	return v;
}

void mumble_registerAPIFunctions(void *apiStruct) {
	api = *((MumbleAPI *) apiStruct);
}

void mumble_releaseResource(const void *pointer) {
	(void) pointer; /* we never hand out memory that needs releasing */
}

uint32_t mumble_getFeatures(void) {
	return MUMBLE_FEATURE_AUDIO;
}

uint32_t mumble_deactivateFeatures(uint32_t features) {
	(void) features;
	return MUMBLE_FEATURE_NONE;
}

static void new_key(char out[33]) {
	static const char abc[] = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
	unsigned char r[32];
	int i, ok = 1;
#ifdef _WIN32
	for (i = 0; i < 32; i++) {
		unsigned int v;
		if (rand_s(&v)) ok = 0;
		r[i] = (unsigned char) v;
	}
#else
	FILE *f = fopen("/dev/urandom", "rb");
	ok = f && fread(r, 1, sizeof(r), f) == sizeof(r);
	if (f) fclose(f);
#endif
	for (i = 0; ok && i < 32; i++) out[i] = abc[r[i] % (sizeof(abc) - 1)];
	out[ok ? 32 : 0] = 0;
}

void mumble_onServerSynchronized(mumble_connection_t connection) {
	char key[33];
	new_key(key);
	LOCK(g_lock);
	memcpy(S.key, key, sizeof(S.key));
	S.conn            = connection;
	S.connected       = 1;
	S.valid           = 0;
	S.nUsers          = 0;
	S.myName[0]       = 0;
	S.lastModeApplied = -1;
	UNLOCK(g_lock);
	read_users(connection);
	if (key[0] && api.sendData) {
		/* the DOGSKIN voice server keeps this to itself; addressed to us, so no other server shows it to anybody */
		mumble_userid_t self = S.localId;
		api.sendData(ownID, connection, &self, 1, (const uint8_t *) key, 32, "dogskin.key");
	}
	read_server(connection);
	LOCK(g_lock);
	if (!S.host[0]) {
		UNLOCK(g_lock);
		log_msg("DOGSKIN: เซิร์ฟนี้ไม่ใช่เซิร์ฟ DOGSKIN (ไม่เจอที่อยู่ Bridge ในชื่อห้องหลัก)");
	} else {
		char msg[220];
		snprintf(msg, sizeof(msg), "DOGSKIN: เชื่อม Bridge %s:%d ในชื่อ \"%s\"", S.host, S.port, S.myName);
		UNLOCK(g_lock);
		log_msg(msg);
	}
}

void mumble_onServerDisconnected(mumble_connection_t connection) {
	(void) connection;
	LOCK(g_lock);
	S.connected = 0;
	S.valid     = 0;
	S.host[0]   = 0;
	S.nUsers    = 0;
	UNLOCK(g_lock);
}

void mumble_onUserAdded(mumble_connection_t connection, mumble_userid_t userID) {
	remember_user(connection, userID);
}

void mumble_onUserRemoved(mumble_connection_t connection, mumble_userid_t userID) {
	int i;
	(void) connection;
	LOCK(g_lock);
	for (i = 0; i < S.nUsers; i++)
		if (S.userIds[i] == userID) {
			S.nUsers--;
			S.userIds[i] = S.userIds[S.nUsers];
			memcpy(S.users[i], S.users[S.nUsers], NAME_LEN);
			break;
		}
	UNLOCK(g_lock);
}

void mumble_onChannelRenamed(mumble_connection_t connection, mumble_channelid_t channelID) {
	if (channelID == 0) read_server(connection);
}

void mumble_onUserTalkingStateChanged(mumble_connection_t connection, mumble_userid_t userID,
									  mumble_talking_state_t talkingState) {
	(void) connection;
	LOCK(g_lock);
	if (userID == S.localId)
		S.talking = talkingState == MUMBLE_TS_TALKING || talkingState == MUMBLE_TS_WHISPERING
					|| talkingState == MUMBLE_TS_SHOUTING;
	UNLOCK(g_lock);
}

/* ------------------------------------------------------------------ audio
 *
 * Mumble hands every voice to mumble_onAudioSourceFetched (mono, before it is mixed). We copy it, silence
 * Mumble's copy, and mix all voices ourselves in mumble_onAudioOutputAboutToPlay, which Mumble calls in the
 * same pass right after. Both run on Mumble's audio thread, never at the same time, so the voice state below
 * needs no lock. Bridge data is read with a try-lock: the audio thread never waits for the poll thread.
 */
typedef struct {
	mumble_userid_t id;
	int used;
	unsigned long lastSeen; /* g_mixNo when we last got audio */
	/* this pass */
	float *cap;
	uint32_t capSize, capFrames;
	int fresh;
	/* targets from the bridge */
	float tL, tR, tShL, tShR, tItdL, tItdR, tDull, tMuffle, tEcho, tDelay;
	/* smoothed values and filter state */
	int started;
	float gL, gR, shL, shR, itdL, itdR, dull, muf;
	float lpMuffle, lpMuffle2, lpL, lpR, lpDull, lpEcho;
	float hist[ITD_MAX];
	int histPos;
	float *echo;
	int echoPos, echoOn;
} Voice;

static Voice g_voices[MAX_USERS];
static unsigned long g_mixNo = 1;
static int g_anyFresh  = 0;
static int g_bridgeOk  = 0; /* audio thread's copy of "bridge data is fresh" */
static mumble_userid_t g_localId = (mumble_userid_t) -1; /* audio thread's copy of our own user id */
static float *g_mix    = NULL;
static uint32_t g_mixSize = 0;

static void voices_free(void) {
	int i;
	for (i = 0; i < MAX_USERS; i++) {
		free(g_voices[i].cap);
		free(g_voices[i].echo);
	}
	memset(g_voices, 0, sizeof(g_voices));
	free(g_mix);
	g_mix     = NULL;
	g_mixSize = 0;
	g_anyFresh = 0;
}

static Voice *voice_for(mumble_userid_t id) {
	int i, slot = -1;
	unsigned long oldest = (unsigned long) -1;
	for (i = 0; i < MAX_USERS; i++)
		if (g_voices[i].used && g_voices[i].id == id) return &g_voices[i];
	for (i = 0; i < MAX_USERS; i++) {
		if (!g_voices[i].used) {
			slot = i;
			break;
		}
		if (g_voices[i].lastSeen < oldest) {
			oldest = g_voices[i].lastSeen;
			slot   = i;
		}
	}
	{
		Voice *v   = &g_voices[slot];
		float *cap = v->cap, *echo = v->echo;
		uint32_t capSize = v->capSize;
		memset(v, 0, sizeof(Voice));
		v->cap     = cap; /* keep the memory, it is reused */
		v->capSize = capSize;
		v->echo    = echo;
		v->used    = 1;
		v->id      = id;
		return v;
	}
}

static const char *name_of(mumble_userid_t id) {
	int i;
	for (i = 0; i < S.nUsers; i++)
		if (S.userIds[i] == id) return S.users[i];
	return NULL;
}

/* targets for one speaker, same rules as the Android app (caller holds g_lock) */
static void compute_targets(Voice *v, mumble_userid_t id, float sr) {
	const char *name = name_of(id);
	const Other *o   = NULL;
	float level = 0.0f;
	int i;
	v->tL = v->tR = 0.0f;
	v->tShL = v->tShR = v->tItdL = v->tItdR = v->tDull = 0.0f;
	v->tMuffle = v->tEcho = v->tDelay = 0.0f;
	if (!name || S.deaf) return;
	for (i = 0; i < S.nOthers; i++)
		if (!strcmp(S.others[i].name, name)) {
			o = &S.others[i];
			break;
		}
	if (!o) return; /* not allowed to hear them now: too far, mic off, other group, not in game */

	level = 1.0f;
	v->tL = v->tR = 1.0f;
	if (o->mode == MODE_NEAR) {
		float dx = o->p[0] - S.p[0], dy = o->p[1] - S.p[1], dz = o->p[2] - S.p[2];
		float d = sqrtf(dx * dx + dy * dy + dz * dz), r = o->range > 1.01f ? o->range : 1.01f;
		float h = sqrtf(dx * dx + dz * dz);
		level   = d <= 1.0f ? 1.0f : (d >= r ? 0.0f : powf(1.0f - (d - 1.0f) / (r - 1.0f), 1.6f));
		if (S.fx && d > 0.75f && h > 0.01f) {
			const float yaw = S.yaw * 3.14159265f / 180.0f;
			/* Minecraft: facing (-sin yaw, cos yaw) on x / z, right hand side (-cos yaw, -sin yaw) */
			float fxv = -sinf(yaw), fzv = cosf(yaw), rxv = -cosf(yaw), rzv = -sinf(yaw);
			float side  = (dx * rxv + dz * rzv) / h; /* +1 right, -1 left */
			float front = (dx * fxv + dz * fzv) / h; /* +1 ahead, -1 behind */
			float back  = front < 0.0f ? 1.0f + 0.22f * front : 1.0f;
			float s     = side < 0.0f ? -side : side;
			/* lean on a near-level sound less when it is far above / below you */
			float flat = h / (d > 0.01f ? d : 0.01f);
			float farEar = 1.0f - 0.65f * s * flat;
			float shad = 0.7f * s * flat;
			float itd  = 0.00066f * sr * s * flat;
			if (side > 0.0f) { /* right side: the left ear is the far one */
				v->tL = farEar; v->tShL = shad; v->tItdL = itd;
			} else {
				v->tR = farEar; v->tShR = shad; v->tItdR = itd;
			}
			v->tL *= back;
			v->tR *= back;
			v->tDull = front < 0.0f ? -0.35f * front : 0.0f;
		}
		if (S.fx) {
			v->tMuffle = S.e[2] > o->e[2] ? S.e[2] : o->e[2];
			v->tEcho   = S.e[0];
			v->tDelay  = S.e[1];
		}
	}
	for (i = 0; i < S.nVols; i++)
		if (!strcmp(S.vols[i].name, name)) {
			int pct = S.vols[i].pct < 0 ? 0 : (S.vols[i].pct > 500 ? 500 : S.vols[i].pct);
			level *= (float) pct / 100.0f;
			break;
		}
	v->tL *= level;
	v->tR *= level;
	if (v->tMuffle > 1.0f) v->tMuffle = 1.0f;
	if (v->tEcho > 0.8f) v->tEcho = 0.8f;
}

bool mumble_onAudioSourceFetched(float *pcm, uint32_t sampleCount, uint16_t channelCount, uint32_t sampleRate,
								 bool isSpeech, mumble_userid_t userID) {
	Voice *v;
	uint32_t f;
	int haveLock;

	if (!isSpeech || !pcm || !sampleCount || !channelCount) return false;

	haveLock = TRYLOCK(g_lock);
	if (haveLock) {
		g_bridgeOk = S.valid && now_s() - S.validAt <= 3.0;
		g_localId  = S.connected ? S.localId : (mumble_userid_t) -1;
	}
	if (userID == g_localId) {
		/* our own voice (Mumble's loopback test): play it as it is */
		if (haveLock) UNLOCK(g_lock);
		return false;
	}
	if (!g_bridgeOk) {
		/* bridge not reachable: leave Mumble alone so people can still talk */
		g_cntBypass++;
		if (haveLock) UNLOCK(g_lock);
		return false;
	}
	v = voice_for(userID);
	if (haveLock) {
		compute_targets(v, userID, (float) (sampleRate ? sampleRate : 48000));
		UNLOCK(g_lock);
	} /* else: keep last pass's targets */

	if (v->capSize < sampleCount) {
		float *n = (float *) realloc(v->cap, sizeof(float) * sampleCount);
		if (!n) return false;
		v->cap     = n;
		v->capSize = sampleCount;
	}
	if (g_mixNo - v->lastSeen > 2) {
		/* starts talking again: forget the old filter / delay state */
		v->started = 0;
		v->fresh   = 0;
	}
	if (!v->fresh || v->capFrames != sampleCount) {
		memset(v->cap, 0, sizeof(float) * sampleCount);
		v->capFrames = sampleCount;
	}
	for (f = 0; f < sampleCount; f++) {
		float x = 0.0f;
		uint16_t c;
		for (c = 0; c < channelCount; c++) x += pcm[f * channelCount + c];
		v->cap[f] += x / (float) channelCount;
	}
	v->fresh    = 1;
	v->lastSeen = g_mixNo;
	g_cntDone++;
	g_anyFresh  = 1;
	memset(pcm, 0, sizeof(float) * sampleCount * channelCount);
	return true;
}

static float flush(float x) {
	return (x > -1e-15f && x < 1e-15f) ? 0.0f : x; /* no denormals: they make some CPUs stutter */
}

/* sample at "delay" samples back (fractional) */
static float hist_read(const Voice *v, float delay) {
	int di   = (int) delay;
	float fr = delay - (float) di;
	int a    = v->histPos - 1 - di, b = a - 1;
	while (a < 0) a += ITD_MAX;
	while (b < 0) b += ITD_MAX;
	return v->hist[a] + fr * (v->hist[b] - v->hist[a]);
}

static void mix_voice(Voice *v, float *mix, uint32_t frames, float sr) {
	const float kGain  = 1.0f - expf(-1.0f / (0.035f * sr)); /* ~35 ms glide for volume / pan */
	const float kSlow  = 1.0f - expf(-1.0f / (0.08f * sr));  /* ~80 ms for delays and filters */
	const float aMuf   = 1.0f - expf(-2.0f * 3.14159265f * 450.0f / sr);
	const float aEcho  = 1.0f - expf(-2.0f * 3.14159265f * 2500.0f / sr); /* walls swallow the highs */
	const float aShad  = 1.0f - expf(-2.0f * 3.14159265f * 1600.0f / sr);
	const float aDull  = 1.0f - expf(-2.0f * 3.14159265f * 3500.0f / sr);
	int delay          = (int) (v->tDelay * sr);
	int echoWanted     = v->tEcho > 0.01f && delay > 200;
	uint32_t i;

	if (!v->started) {
		v->gL = v->tL; v->gR = v->tR;
		v->shL = v->tShL; v->shR = v->tShR;
		v->itdL = v->tItdL; v->itdR = v->tItdR;
		v->dull = v->tDull; v->muf = v->tMuffle;
		v->lpMuffle = v->lpMuffle2 = v->lpL = v->lpR = v->lpDull = v->lpEcho = 0.0f;
		memset(v->hist, 0, sizeof(v->hist));
		v->histPos = 0;
		v->echoOn  = 0;
		v->started = 1;
	}
	if (v->gL < 0.0001f && v->gR < 0.0001f && v->tL < 0.0001f && v->tR < 0.0001f) {
		v->started = 0; /* silent and staying silent */
		return;
	}
	if (delay >= ECHO_MAX) delay = ECHO_MAX - 1;
	if (echoWanted && !v->echo) v->echo = (float *) malloc(sizeof(float) * ECHO_MAX);
	if (echoWanted && v->echo && !v->echoOn) {
		memset(v->echo, 0, sizeof(float) * ECHO_MAX);
		v->echoPos = 0;
	}
	v->echoOn = echoWanted && v->echo;

	for (i = 0; i < frames; i++) {
		float x = v->cap[i], l, r;
		v->muf  += kSlow * (v->tMuffle - v->muf);
		v->dull += kSlow * (v->tDull - v->dull);
		v->shL  += kSlow * (v->tShL - v->shL);
		v->shR  += kSlow * (v->tShR - v->shR);
		v->itdL += kSlow * (v->tItdL - v->itdL);
		v->itdR += kSlow * (v->tItdR - v->itdR);
		v->gL   += kGain * (v->tL - v->gL);
		v->gR   += kGain * (v->tR - v->gR);

		if (v->muf > 0.005f) { /* under water / behind blocks */
			v->lpMuffle += aMuf * (x - v->lpMuffle);
			v->lpMuffle2 += aMuf * (v->lpMuffle - v->lpMuffle2);
			x += v->muf * (v->lpMuffle2 - x);
			x *= 1.0f - 0.3f * v->muf;
		}
		if (v->dull > 0.005f) { /* from behind: a little less bright */
			v->lpDull += aDull * (x - v->lpDull);
			x += v->dull * (v->lpDull - x);
		}
		if (v->echoOn) { /* room / hall / cave: three reflections, fed back through a low-pass */
			int d2 = delay * 137 / 100, d3 = delay * 183 / 100, r1, r2, r3;
			float wet;
			if (d2 >= ECHO_MAX) d2 = ECHO_MAX - 1;
			if (d3 >= ECHO_MAX) d3 = ECHO_MAX - 1;
			r1 = v->echoPos - delay;
			r2 = v->echoPos - d2;
			r3 = v->echoPos - d3;
			if (r1 < 0) r1 += ECHO_MAX;
			if (r2 < 0) r2 += ECHO_MAX;
			if (r3 < 0) r3 += ECHO_MAX;
			wet = 0.6f * v->echo[r1] + 0.45f * v->echo[r2] + 0.35f * v->echo[r3];
			v->lpEcho += aEcho * (wet - v->lpEcho);
			v->echo[v->echoPos] = flush(x + v->tEcho * 0.5f * v->lpEcho);
			x += v->tEcho * 0.9f * v->lpEcho;
			if (++v->echoPos >= ECHO_MAX) v->echoPos = 0;
		}

		v->hist[v->histPos] = x;
		if (++v->histPos >= ITD_MAX) v->histPos = 0;
		l = v->itdL > 0.01f ? hist_read(v, v->itdL) : x;
		r = v->itdR > 0.01f ? hist_read(v, v->itdR) : x;
		/* head shadow: the far ear hears fewer highs */
		v->lpL += aShad * (l - v->lpL);
		v->lpR += aShad * (r - v->lpR);
		l += v->shL * (v->lpL - l);
		r += v->shR * (v->lpR - r);

		mix[2 * i] += l * v->gL;
		mix[2 * i + 1] += r * v->gR;
	}
	v->lpMuffle  = flush(v->lpMuffle);
	v->lpMuffle2 = flush(v->lpMuffle2);
	v->lpEcho    = flush(v->lpEcho);
	v->lpDull   = flush(v->lpDull);
	v->lpL      = flush(v->lpL);
	v->lpR      = flush(v->lpR);
}

static float soft_clip(float x) {
	if (x > 0.8f) return 0.8f + 0.2f * tanhf((x - 0.8f) / 0.2f);
	if (x < -0.8f) return -0.8f + 0.2f * tanhf((x + 0.8f) / 0.2f);
	return x;
}

bool mumble_onAudioOutputAboutToPlay(float *out, uint32_t sampleCount, uint16_t channelCount, uint32_t sampleRate) {
	const float sr = (float) (sampleRate ? sampleRate : 48000);
	int k, mixed = 0;
	uint32_t i;

	g_mixNo++;
	if (!g_anyFresh) return false;
	g_anyFresh = 0;
	if (!out || !sampleCount || !channelCount) goto done;

	if (g_mixSize < sampleCount * 2) {
		float *n = (float *) realloc(g_mix, sizeof(float) * sampleCount * 2);
		if (!n) goto done;
		g_mix     = n;
		g_mixSize = sampleCount * 2;
	}
	memset(g_mix, 0, sizeof(float) * sampleCount * 2);

	for (k = 0; k < MAX_USERS; k++) {
		Voice *v = &g_voices[k];
		if (!v->used || !v->fresh) continue;
		if (v->capFrames == sampleCount) {
			mix_voice(v, g_mix, sampleCount, sr);
			mixed = 1;
		}
	}
	if (mixed) {
		if (channelCount >= 2) {
			for (i = 0; i < sampleCount; i++) {
				float *o = out + (size_t) i * channelCount;
				o[0]     = soft_clip(o[0] + g_mix[2 * i]);
				o[1]     = soft_clip(o[1] + g_mix[2 * i + 1]);
			}
		} else {
			for (i = 0; i < sampleCount; i++) out[i] = soft_clip(out[i] + 0.5f * (g_mix[2 * i] + g_mix[2 * i + 1]));
		}
	}

done:
	for (k = 0; k < MAX_USERS; k++) {
		Voice *v = &g_voices[k];
		if (!v->used) continue;
		v->fresh = 0;
		if (g_mixNo - v->lastSeen > 3000) { /* gone for ~30 s: free the slot */
			free(v->echo);
			v->echo = NULL;
			v->used = 0;
		}
	}
	return mixed ? true : false;
}
