#!/usr/bin/env python3
"""Adds DOGSKIN voice routing to a Mumble 1.5 source tree (mumble-server only forwards a voice to players
who may hear it in Minecraft: in range, same group, or whole-world mic).

    python3 patch_murmur.py <mumble source dir>

Every edit checks its anchor so a changed upstream file stops the build instead of building something wrong.
"""
import re
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def main(root: Path):
    murmur = root / "src/murmur"
    for f in ("DogskinRoutes.h", "DogskinRoutes.cpp"):
        shutil.copy2(HERE / f, murmur / f)

    cmake = murmur / "CMakeLists.txt"
    t = cmake.read_text(encoding="utf-8")
    anchor = '\t"Server.h"\n'
    if t.count(anchor) != 1:
        sys.exit("patch_murmur: CMake anchor not found")
    cmake.write_text(t.replace(anchor, anchor + '\t"DogskinRoutes.cpp"\n\t"DogskinRoutes.h"\n'), encoding="utf-8")

    server = murmur / "Server.cpp"
    t = server.read_text(encoding="utf-8")
    if t.count('#include "ServerUser.h"\n') != 1:
        sys.exit("patch_murmur: include anchor not found")
    t = t.replace('#include "ServerUser.h"\n', '#include "ServerUser.h"\n#include "DogskinRoutes.h"\n')

    start = t.index("void Server::processMsg(")
    end = t.index("\n}\n", start)
    body = t[start:end]

    # 1. tell the game who is talking (also for apps that do not talk to the bridge, like iPhone)
    rate = "\tbuffer.clear();\n"
    if body.count(rate) != 1:
        sys.exit("patch_murmur: buffer.clear anchor not found")
    body = body.replace(rate, "\tDogskin::noteTalking(u->qsName, u->uiSession);\n\n"
                        "\t// Voices from apps without the DOGSKIN plugin (Android, iPhone) get their Minecraft position here,\n"
                        "\t// so PC listeners hear them from the right direction.\n"
                        "\tbool dogskinInjected = false;\n"
                        "\tif (!audioData.containsPositionalData\n"
                        "\t\t&& audioData.targetOrContext == Mumble::Protocol::ReservedTargetIDs::REGULAR_SPEECH) {\n"
                        "\t\tfloat dogskinPos[3];\n"
                        "\t\tif (Dogskin::positionOf(u->qsName, dogskinPos)) {\n"
                        "\t\t\taudioData.containsPositionalData = true;\n"
                        "\t\t\taudioData.position                = { dogskinPos[0], dogskinPos[1], dogskinPos[2] };\n"
                        "\t\t\tdogskinInjected                   = true;\n"
                        "\t\t}\n"
                        "\t}\n"
                        "\tDogskin::setInjecting(dogskinInjected);\n\n" + rate)

    # 2. only within REGULAR_SPEECH (normal talking): skip listeners that may not hear this player
    rs = body.index("ReservedTargetIDs::REGULAR_SPEECH")
    ws = body.index("// Whisper/Shout", rs)
    speech = body[rs:ws]
    n1 = speech.count("\t\t\tif (pDst) {")
    speech = speech.replace("if (pDst) {", "if (pDst && Dogskin::canHear(u->qsName, u->uiSession, pDst->qsName, pDst->uiSession)) {")
    speech, n2 = re.subn(
        r"(\t+)(ServerUser \*pDst = static_cast< ServerUser \* >\(p\);\n)",
        r"\1\2\1if (!Dogskin::canHear(u->qsName, u->uiSession, pDst->qsName, pDst->uiSession))\n\1\tcontinue;\n",
        speech)
    if n1 < 1 or n2 < 1:
        sys.exit(f"patch_murmur: routing anchors not found ({n1}, {n2})")
    # whispering / shouting follows the same rules
    whisper = body[ws:]
    for loop, who in (("\t\tfor (ServerUser *pDst : cache->channelTargets) {\n", "pDst"),
                      ("\t\tfor (ServerUser *pDst : cache->directTargets) {\n", "pDst"),
                      ("\t\t\tconst VolumeAdjustment &volumeAdjustment = it.value();\n", "user")):
        if whisper.count(loop) != 1:
            sys.exit("patch_murmur: whisper anchor not found")
        whisper = whisper.replace(loop, loop + f"\t\t\tif (!Dogskin::canHear(u->qsName, u->uiSession, {who}->qsName, {who}->uiSession))\n"
                                  "\t\t\t\tcontinue;\n")
    body = body[:rs] + speech + whisper
    t = t[:start] + body + t[end:]

    # 2b. who is connected
    left = "\t\temit userDisconnected(u);\n"
    if t.count(left) != 1:
        sys.exit("patch_murmur: userDisconnected anchor not found")
    t = t.replace(left, "\t\tDogskin::userLeft(u->uiSession);\n" + left)
    server.write_text(t, encoding="utf-8")

    messages = murmur / "Messages.cpp"
    m = messages.read_text(encoding="utf-8")
    for old, new in (
        ('#include "ServerUser.h"\n', '#include "ServerUser.h"\n#include "DogskinRoutes.h"\n'),
        ("\temit userConnected(uSource);\n",
         "\tDogskin::userJoined(uSource->uiSession, uSource->qsName, uSource->qsHash, uSource->haAddress.toString(false));\n"
         "\temit userConnected(uSource);\n"),
        # the phone app puts its secret in the plugin identity (never sent on), the PC plugin sends a plugin message
        ("\t\tpDstServerUser->qsIdentity = u8(msg.plugin_identity());\n",
         "\t\tif (msg.plugin_identity().compare(0, 8, \"dogskin:\") == 0)\n"
         "\t\t\tDogskin::userKey(pDstServerUser->uiSession, msg.plugin_identity().substr(8));\n"
         "\t\telse\n\t\t\tpDstServerUser->qsIdentity = u8(msg.plugin_identity());\n"),
        ("\tif (msg.data().size() > Mumble::Plugins::PluginMessage::MAX_DATA_LENGTH) {\n",
         "\tif (msg.dataid() == \"dogskin.key\") { // for this server only\n"
         "\t\tDogskin::userKey(uSource->uiSession, msg.data());\n\t\treturn;\n\t}\n\n"
         "\tif (msg.data().size() > Mumble::Plugins::PluginMessage::MAX_DATA_LENGTH) {\n"),
    ):
        if m.count(old) != 1:
            sys.exit("patch_murmur: Messages anchor not found: " + old.strip())
        m = m.replace(old, new)
    messages.write_text(m, encoding="utf-8")

    # 3. a position the server added goes to listeners running the DOGSKIN plugin
    arb = murmur / "AudioReceiverBuffer.cpp"
    t = arb.read_text(encoding="utf-8")
    old = "positionalDataAvailable && sender.ssContext == receiver.ssContext"
    if t.count(old) != 1 or t.count('#include "AudioReceiverBuffer.h"\n') != 1:
        sys.exit("patch_murmur: AudioReceiverBuffer anchor not found")
    t = t.replace(old, "positionalDataAvailable && Dogskin::sameContext(sender.ssContext, receiver.ssContext)")
    t = t.replace('#include "AudioReceiverBuffer.h"\n', '#include "AudioReceiverBuffer.h"\n#include "DogskinRoutes.h"\n')
    arb.write_text(t, encoding="utf-8")
    print(f"patch_murmur: DOGSKIN routing added ({n1} listener loops, {n2} channel loops)")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]).resolve())
