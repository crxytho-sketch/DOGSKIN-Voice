/*
 * DOGSKIN Voice - Mumble plugin (Mumble 1.4 or newer, Windows / macOS / Linux)
 *
 * Talks to the DOGSKIN Bridge on the voice server (the add-on sends Minecraft Bedrock positions there) and
 *  - gives Mumble your position + facing so voices come from the left / right (Mumble positional audio),
 *  - fades every voice by distance and the speaker's range, lets you hear the whole-world mic anywhere and
 *    your group's mic only in your group, silences people whose mic item is off,
 *  - applies your personal volumes (0-200 %, set in game by tapping a player), room echo and the
 *    under-water muffle,
 *  - mutes your Mumble mic while your mic item is off and tells the add-on when you talk.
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
#define DS_VERSION_MINOR 0
#define DS_VERSION_PATCH 0

#define MAX_USERS 256   /* Mumble sessions we keep a name for (by user id) */
#define MAX_OTHERS 160  /* players the bridge says we may hear */
#define MAX_VOL 160
#define NAME_LEN 64
#define POLL_MS 120
#define ECHO_MAX 14400 /* 0.3 s at 48 kHz */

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

/* per-speaker audio state, only touched by the audio thread */
typedef struct {
	mumble_userid_t id;
	int used;
	float gain;
	float lp[2];
	float *echo;
	int echoPos;
} Voice;
static Voice g_voices[MAX_USERS];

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
	char host[128], name[NAME_LEN], enc[3 * NAME_LEN + 1], path[300];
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
	port    = S.port;
	talking = S.talking;
	UNLOCK(g_lock);

	url_encode(name, enc, sizeof(enc));
	snprintf(path, sizeof(path), "/v1/me?n=%s&t=%d&c=pc", enc, talking ? 1 : 0);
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
	(void) arg;
	while (g_run) {
		double t0 = now_s();
		int wait;
		poll_once();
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
				else
					snprintf(msg, sizeof(msg), "DOGSKIN: %s", lastStatus);
				log_msg(msg);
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

/* ------------------------------------------------------------------ plugin entry points */
mumble_error_t mumble_init(mumble_plugin_id_t pluginID) {
	ownID = pluginID;
	LOCK_INIT(g_lock);
	memset(&S, 0, sizeof(S));
	memset(g_voices, 0, sizeof(g_voices));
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
	log_msg("DOGSKIN Voice plugin พร้อมแล้ว (ชื่อ Mumble ต้องตรงกับชื่อ Xbox)");
	return MUMBLE_STATUS_OK;
}

void mumble_shutdown(void) {
	int i;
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
	for (i = 0; i < MAX_USERS; i++) {
		free(g_voices[i].echo);
		g_voices[i].echo = NULL;
	}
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
	return MUMBLE_FEATURE_POSITIONAL | MUMBLE_FEATURE_AUDIO;
}

uint32_t mumble_deactivateFeatures(uint32_t features) {
	(void) features;
	return MUMBLE_FEATURE_NONE;
}

void mumble_onServerSynchronized(mumble_connection_t connection) {
	LOCK(g_lock);
	S.conn            = connection;
	S.connected       = 1;
	S.valid           = 0;
	S.nUsers          = 0;
	S.myName[0]       = 0;
	S.lastModeApplied = -1;
	UNLOCK(g_lock);
	read_users(connection);
	read_server(connection);
	/* Distance fading is done by this plugin, Mumble only does left / right. */
	if (api.setMumbleSetting_double) {
		api.setMumbleSetting_double(ownID, MUMBLE_SK_AUDIO_OUTPUT_PA_MINIMUM_VOLUME, 1.0);
		api.setMumbleSetting_double(ownID, MUMBLE_SK_AUDIO_OUTPUT_PA_BLOOM, 0.3);
		api.setMumbleSetting_double(ownID, MUMBLE_SK_AUDIO_OUTPUT_PA_MINIMUM_DISTANCE, 1.0);
		api.setMumbleSetting_double(ownID, MUMBLE_SK_AUDIO_OUTPUT_PA_MAXIMUM_DISTANCE, 100.0);
	}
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

/* ------------------------------------------------------------------ positional data */
uint8_t mumble_initPositionalData(const char *const *programNames, const uint64_t *programPIDs, size_t programCount) {
	(void) programNames;
	(void) programPIDs;
	(void) programCount;
	return MUMBLE_PDEC_OK;
}

static void look_vector(float yawDeg, float pitchDeg, float *out) {
	/* Minecraft: yaw 0 = +z (south), 90 = -x (west); pitch > 0 = looking down. Mumble wants +z = forward with x to
	 * the right, so Minecraft z is flipped. */
	const float d2r = 3.14159265f / 180.0f;
	float yaw = yawDeg * d2r, pitch = pitchDeg * d2r;
	out[0] = -sinf(yaw) * cosf(pitch);
	out[1] = -sinf(pitch);
	out[2] = -(cosf(yaw) * cosf(pitch));
}

bool mumble_fetchPositionalData(float *avatarPos, float *avatarDir, float *avatarAxis, float *cameraPos,
								float *cameraDir, float *cameraAxis, const char **context, const char **identity) {
	static char ident[NAME_LEN];
	int i;
	for (i = 0; i < 3; i++)
		avatarPos[i] = avatarDir[i] = avatarAxis[i] = cameraPos[i] = cameraDir[i] = cameraAxis[i] = 0.0f;
	*context  = "DOGSKIN";
	*identity = "";
	LOCK(g_lock);
	if (S.valid && now_s() - S.validAt < 3.0 && S.fx && !S.deaf) {
		float dir[3];
		look_vector(S.yaw, S.pitch, dir);
		cameraPos[0] = S.p[0];
		cameraPos[1] = S.p[1];
		cameraPos[2] = -S.p[2];
		for (i = 0; i < 3; i++) cameraDir[i] = dir[i];
		cameraAxis[1] = 1.0f;
		if (S.mode == MODE_NEAR) {
			/* only nearby talk carries a position; world / group mic is heard "in your head" */
			for (i = 0; i < 3; i++) {
				avatarPos[i] = cameraPos[i];
				avatarDir[i] = cameraDir[i];
			}
			avatarAxis[1] = 1.0f;
		}
		snprintf(ident, sizeof(ident), "%s", S.myName);
		*identity = ident;
	}
	UNLOCK(g_lock);
	return true;
}

void mumble_shutdownPositionalData(void) {
}

/* ------------------------------------------------------------------ audio */
static Voice *voice_for(mumble_userid_t id) {
	int i, free_slot = -1;
	for (i = 0; i < MAX_USERS; i++) {
		if (g_voices[i].used && g_voices[i].id == id) return &g_voices[i];
		if (!g_voices[i].used && free_slot < 0) free_slot = i;
	}
	if (free_slot < 0) free_slot = (int) (id % MAX_USERS);
	free(g_voices[free_slot].echo);
	memset(&g_voices[free_slot], 0, sizeof(Voice));
	g_voices[free_slot].used = 1;
	g_voices[free_slot].id   = id;
	g_voices[free_slot].gain = -1.0f;
	return &g_voices[free_slot];
}

static const char *name_of(mumble_userid_t id) {
	int i;
	for (i = 0; i < S.nUsers; i++)
		if (S.userIds[i] == id) return S.users[i];
	return NULL;
}

bool mumble_onAudioSourceFetched(float *pcm, uint32_t sampleCount, uint16_t channelCount, uint32_t sampleRate,
								 bool isSpeech, mumble_userid_t userID) {
	float target = 0.0f, muffle = 0.0f, echoF = 0.0f, echoDelay = 0.0f, start, step;
	const Other *o = NULL;
	const char *name;
	int i, mode = MODE_OFF, fx;
	uint32_t f;
	Voice *v;

	if (!isSpeech || !pcm || !sampleCount || !channelCount) return false;

	LOCK(g_lock);
	if (!S.valid || now_s() - S.validAt > 3.0) {
		/* bridge not reachable: leave Mumble alone so people can still talk */
		UNLOCK(g_lock);
		return false;
	}
	fx   = S.fx;
	name = name_of(userID);
	if (name && !S.deaf) {
		for (i = 0; i < S.nOthers; i++)
			if (!strcmp(S.others[i].name, name)) {
				o = &S.others[i];
				break;
			}
	}
	if (o) {
		mode = o->mode;
		if (mode == MODE_NEAR) {
			float dx = o->p[0] - S.p[0], dy = o->p[1] - S.p[1], dz = o->p[2] - S.p[2];
			float d = sqrtf(dx * dx + dy * dy + dz * dz), r = o->range > 1.0f ? o->range : 1.0f;
			target  = d <= 1.0f ? 1.0f : (d >= r ? 0.0f : powf(1.0f - (d - 1.0f) / (r - 1.0f), 1.6f));
			if (fx) {
				muffle    = S.e[2] > o->e[2] ? S.e[2] : o->e[2];
				echoF     = S.e[0];
				echoDelay = S.e[1];
			}
		} else {
			target = 1.0f; /* world mic / my group: everywhere at full volume */
		}
		for (i = 0; i < S.nVols; i++)
			if (!strcmp(S.vols[i].name, name)) {
				target *= (float) S.vols[i].pct / 100.0f;
				break;
			}
	}
	UNLOCK(g_lock);

	if (target > 2.0f) target = 2.0f;
	v     = voice_for(userID);
	start = v->gain < 0.0f ? target : v->gain;
	step  = (target - start) / (float) sampleCount;
	v->gain = target;

	if (start < 0.0001f && target < 0.0001f) {
		memset(pcm, 0, sizeof(float) * sampleCount * channelCount);
		return true;
	}

	/* muffle: one-pole low-pass around 700 Hz mixed in by the muffle amount */
	if (muffle > 0.01f) {
		float a = 1.0f - expf(-2.0f * 3.14159265f * 700.0f / (float) (sampleRate ? sampleRate : 48000));
		for (f = 0; f < sampleCount; f++)
			for (i = 0; i < channelCount && i < 2; i++) {
				float x = pcm[f * channelCount + i];
				v->lp[i] += a * (x - v->lp[i]);
				pcm[f * channelCount + i] = x + muffle * (v->lp[i] - x);
			}
	}

	/* room echo: feedback delay on the (mono) voice */
	if (echoF > 0.01f && echoDelay > 0.005f && channelCount == 1) {
		int delay = (int) (echoDelay * (float) (sampleRate ? sampleRate : 48000));
		if (delay > ECHO_MAX - 1) delay = ECHO_MAX - 1;
		if (!v->echo) v->echo = (float *) calloc(ECHO_MAX, sizeof(float));
		if (v->echo) {
			for (f = 0; f < sampleCount; f++) {
				int rd = v->echoPos - delay;
				float wet, x = pcm[f];
				if (rd < 0) rd += ECHO_MAX;
				wet                 = v->echo[rd];
				pcm[f]              = x + echoF * wet;
				v->echo[v->echoPos] = x + echoF * 0.45f * wet;
				if (++v->echoPos >= ECHO_MAX) v->echoPos = 0;
			}
		}
	} else if (v->echo) {
		free(v->echo);
		v->echo    = NULL;
		v->echoPos = 0;
	}

	for (f = 0; f < sampleCount; f++) {
		float g = start + step * (float) f;
		for (i = 0; i < channelCount; i++) pcm[f * channelCount + i] *= g;
	}
	return true;
}
