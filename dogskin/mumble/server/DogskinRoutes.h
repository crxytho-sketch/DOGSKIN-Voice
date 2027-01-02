// DOGSKIN Voice - who may hear whom, decided on the Mumble server from Minecraft positions.
// The DOGSKIN Bridge (same machine) knows where every player stands and their mic mode; this asks it
// ten times a second and the voice router only forwards a voice to listeners in range, in the same
// group, or everyone for the whole-world mic. Works with every Mumble app (iPhone included).
// GPL-3.0 (part of DOGSKIN Voice). Patched into Mumble's server (BSD-3-Clause).
#ifndef DOGSKIN_ROUTES_H_
#define DOGSKIN_ROUTES_H_

#include <QtCore/QString>

#include <string>

namespace Dogskin {

/// May `listener` hear `speaker` right now? (true when the bridge is not available)
bool canHear(const QString &speaker, unsigned int speakerSession, const QString &listener, unsigned int listenerSession);

/// Who is connected: the bridge gives a player's place only to the app that is really connected under that name, and a name
/// belongs to the devices its player used in the game (certificate hash).
void userJoined(unsigned int session, const QString &name, const QString &hash, const QString &ip);
void userLeft(unsigned int session);
/// The secret a voice app made up for this connection and told only us.
void userKey(unsigned int session, const std::string &key);

/// The speaker's voice just reached the server (shows "talking" in the game for every app).
void noteTalking(const QString &speaker, unsigned int session);

/// Minecraft position of a player talking nearby, in Mumble's coordinates (false if unknown / not nearby mode).
/// Used to give voices from apps without the DOGSKIN plugin (Android, iPhone) a position for PC listeners.
bool positionOf(const QString &speaker, float out[3]);

/// Set while the server forwards a voice whose position it added itself (see positionOf).
void setInjecting(bool on);

/// Should the receiver get the position of this voice? (same plugin context, or a position the server added
/// and the receiver runs the DOGSKIN plugin)
bool sameContext(const std::string &senderContext, const std::string &receiverContext);

} // namespace Dogskin

#endif
