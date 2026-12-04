// DOGSKIN Voice - see DogskinRoutes.h. GPL-3.0.
#include "DogskinRoutes.h"


#include <arpa/inet.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>

#include <array>
#include <atomic>
#include <chrono>
#include <cstdlib>
#include <cctype>
#include <cstring>
#include <memory>
#include <sstream>
#include <mutex>
#include <string>
#include <thread>
#include <unordered_map>
#include <unordered_set>

namespace Dogskin {
namespace {

	struct Routes {
		std::unordered_map< std::string, std::array< float, 3 > > positions; // nearby-mode players, Mumble coords
		std::unordered_set< std::string > inGame;
		std::unordered_set< std::string > admins; // may listen to everyone from Mumble without being in the game
		std::unordered_map< std::string, std::unordered_set< std::string > > hears; // listener -> speakers
	};

	std::mutex g_routesLock;
	std::shared_ptr< const Routes > g_routes; // null = bridge not answering: no filtering
	std::mutex g_talkLock;
	std::unordered_map< std::string, std::chrono::steady_clock::time_point > g_talk;
	std::once_flag g_started;
	thread_local bool t_injecting = false;

	/// lower case, "%20" / "_" as spaces, no double spaces (same as the bridge and the apps)
	std::string norm(const std::string &name) {
		std::string out;
		bool space = true;
		for (std::size_t i = 0; i < name.size(); ++i) {
			char c = name[i];
			if (c == '%' && i + 2 < name.size() && name[i + 1] == '2' && name[i + 2] == '0') {
				c = ' ';
				i += 2;
			}
			if (c == '_' || c == '\t')
				c = ' ';
			if (c == ' ') {
				if (space)
					continue;
				space = true;
			} else {
				space = false;
			}
			out += static_cast< char >(std::tolower(static_cast< unsigned char >(c)));
		}
		while (!out.empty() && out.back() == ' ')
			out.pop_back();
		return out;
	}

	std::string norm(const QString &name) { return norm(name.toUtf8().toStdString()); }

	std::string urlEncode(const std::string &in) {
		static const char *hex = "0123456789ABCDEF";
		std::string out;
		for (char ch : in) {
			const auto c = static_cast< unsigned char >(ch);
			if (std::isalnum(c) || c == '-' || c == '_' || c == '.' || c == '~') {
				out += static_cast< char >(c);
			} else {
				out += '%';
				out += hex[c >> 4];
				out += hex[c & 15];
			}
		}
		return out;
	}

	bool httpGet(const char *host, int port, const std::string &path, std::string &body) {
		int s = socket(AF_INET, SOCK_STREAM, 0);
		if (s < 0)
			return false;
		timeval tv{};
		tv.tv_sec  = 1;
		setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
		setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));
		int one = 1;
		setsockopt(s, IPPROTO_TCP, TCP_NODELAY, &one, sizeof(one));
		sockaddr_in addr{};
		addr.sin_family = AF_INET;
		addr.sin_port   = htons(static_cast< uint16_t >(port));
		if (inet_pton(AF_INET, host, &addr.sin_addr) != 1
			|| connect(s, reinterpret_cast< sockaddr * >(&addr), sizeof(addr)) != 0) {
			close(s);
			return false;
		}
		const std::string req = "GET " + path + " HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n";
		if (send(s, req.data(), req.size(), 0) != static_cast< ssize_t >(req.size())) {
			close(s);
			return false;
		}
		std::string all;
		char buf[16384];
		for (;;) {
			ssize_t n = recv(s, buf, sizeof(buf), 0);
			if (n <= 0)
				break;
			all.append(buf, static_cast< std::size_t >(n));
			if (all.size() > 4 * 1024 * 1024)
				break;
		}
		close(s);
		const std::size_t split = all.find("\r\n\r\n");
		if (split == std::string::npos || all.compare(0, 12, "HTTP/1.1 200") != 0)
			return false;
		body = all.substr(split + 4);
		return true;
	}

	void poll() {
		std::string host = "127.0.0.1";
		int port         = 9060;
		if (const char *env = std::getenv("DOGSKIN_BRIDGE")) { // "127.0.0.1:9060"
			std::string v(env);
			const auto colon = v.find(':');
			host             = v.substr(0, colon);
			if (colon != std::string::npos)
				port = std::atoi(v.c_str() + colon + 1);
		}
		int failures = 0;
		for (;;) {
			// who talked in the last 0.4 s
			std::string talk;
			{
				const auto now = std::chrono::steady_clock::now();
				std::lock_guard< std::mutex > lock(g_talkLock);
				for (auto it = g_talk.begin(); it != g_talk.end();) {
					if (now - it->second > std::chrono::milliseconds(400)) {
						it = g_talk.erase(it);
						continue;
					}
					if (!talk.empty())
						talk += ',';
					talk += urlEncode(it->first);
					++it;
				}
			}
			std::string body;
			std::shared_ptr< const Routes > next;
			if (httpGet(host.c_str(), port, "/v1/routes?t=" + talk, body)) {
				// text answer, one line each:  "ok"  /  "in<TAB>name<TAB>..."  /  "h<TAB>listener<TAB>speaker<TAB>..."
				std::istringstream lines(body);
				std::string line;
				bool ok = false;
				auto r  = std::make_shared< Routes >();
				while (std::getline(lines, line)) {
					if (!line.empty() && line.back() == '\r')
						line.pop_back();
					if (line == "ok") {
						ok = true;
						continue;
					}
					std::istringstream cols(line);
					std::string kind, first, name;
					if (!std::getline(cols, kind, '\t'))
						continue;
					if (kind == "in") {
						while (std::getline(cols, name, '\t'))
							r->inGame.insert(norm(name));
					} else if (kind == "a") {
						while (std::getline(cols, name, '\t'))
							r->admins.insert(norm(name));
					} else if (kind == "p" && std::getline(cols, first, '\t')) {
						// "p<TAB>name<TAB>x<TAB>y<TAB>z" (Minecraft) -> Mumble: z flipped (left-handed, +z forward)
						std::string x, y, z;
						if (std::getline(cols, x, '\t') && std::getline(cols, y, '\t') && std::getline(cols, z, '\t')) {
							r->positions[norm(first)] = { std::strtof(x.c_str(), nullptr), std::strtof(y.c_str(), nullptr),
														  -std::strtof(z.c_str(), nullptr) };
						}
					} else if (kind == "h" && std::getline(cols, first, '\t')) {
						auto &set = r->hears[norm(first)];
						while (std::getline(cols, name, '\t'))
							set.insert(norm(name));
					}
				}
				if (ok)
					next = r;
				failures = 0;
			} else {
				++failures;
			}
			// keep the last routes through one or two missed polls, then stop filtering
			if (next || failures > 20) {
				std::lock_guard< std::mutex > lock(g_routesLock);
				g_routes = next;
			}
			std::this_thread::sleep_for(std::chrono::milliseconds(failures > 20 ? 1000 : 100));
		}
	}

	void startOnce() {
		std::call_once(g_started, [] {
			if (const char *off = std::getenv("DOGSKIN_ROUTES"); off && std::strcmp(off, "off") == 0)
				return;
			std::thread(poll).detach();
		});
	}

} // namespace

bool canHear(const QString &speaker, const QString &listener) {
	startOnce();
	std::shared_ptr< const Routes > r;
	{
		std::lock_guard< std::mutex > lock(g_routesLock);
		r = g_routes;
	}
	if (!r)
		return true; // no game data: plain Mumble
	const std::string l = norm(listener);
	if (!r->inGame.count(l))
		return r->admins.count(l) > 0; // not in Minecraft (or wrong name): hears nobody, unless listed as a voice admin
	const std::string s = norm(speaker);
	if (s == l)
		return true;
	const auto it = r->hears.find(l);
	return it != r->hears.end() && it->second.count(s) > 0;
}

bool positionOf(const QString &speaker, float out[3]) {
	startOnce();
	std::shared_ptr< const Routes > r;
	{
		std::lock_guard< std::mutex > lock(g_routesLock);
		r = g_routes;
	}
	if (!r)
		return false;
	const auto it = r->positions.find(norm(speaker));
	if (it == r->positions.end())
		return false;
	out[0] = it->second[0];
	out[1] = it->second[1];
	out[2] = it->second[2];
	return true;
}

void setInjecting(bool on) {
	t_injecting = on;
}

bool sameContext(const std::string &senderContext, const std::string &receiverContext) {
	if (senderContext == receiverContext)
		return true;
	if (!t_injecting)
		return false;
	// The DOGSKIN plugin's context is "<plugin name>\0DOGSKIN"
	static const std::string tail("\0DOGSKIN", 8);
	return receiverContext.size() >= tail.size()
		   && receiverContext.compare(receiverContext.size() - tail.size(), tail.size(), tail) == 0;
}

void noteTalking(const QString &speaker) {
	startOnce();
	const std::string s = norm(speaker);
	std::lock_guard< std::mutex > lock(g_talkLock);
	g_talk[s] = std::chrono::steady_clock::now();
}

} // namespace Dogskin
