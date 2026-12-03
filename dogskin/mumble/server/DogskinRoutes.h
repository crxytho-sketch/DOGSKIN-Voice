// DOGSKIN Voice - who may hear whom, decided on the Mumble server from Minecraft positions.
// The DOGSKIN Bridge (same machine) knows where every player stands and their mic mode; this asks it
// ten times a second and the voice router only forwards a voice to listeners in range, in the same
// group, or everyone for the whole-world mic. Works with every Mumble app (iPhone included).
// GPL-3.0 (part of DOGSKIN Voice). Patched into Mumble's server (BSD-3-Clause).
#ifndef DOGSKIN_ROUTES_H_
#define DOGSKIN_ROUTES_H_

#include <QtCore/QString>

namespace Dogskin {

/// May `listener` hear `speaker` right now? (true when the bridge is not available)
bool canHear(const QString &speaker, const QString &listener);

/// The speaker's voice just reached the server (shows "talking" in the game for every app).
void noteTalking(const QString &speaker);

} // namespace Dogskin

#endif
