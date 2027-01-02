/*
 * DOGSKIN Voice - the ready-made voices of the voice changer.
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla / Humla).
 */
package se.lublin.humla.dogskin;

import static se.lublin.humla.dogskin.DogskinFx.*;

public final class DogskinVoices {
    public static final class Voice {
        public final String id, name;
        public final int[] values;

        Voice(String id, String name, int... pairs) {
            this.id = id;
            this.name = name;
            values = NONE.clone();
            for (int i = 0; i + 1 < pairs.length; i += 2) values[pairs[i]] = pairs[i + 1];
        }
    }

    /** The first one changes nothing. */
    public static final Voice[] ALL = {
            new Voice("normal", "เสียงเดิม"),
            new Voice("girl", "ผู้หญิง", PITCH, 15, SIZE, -32),
            new Voice("man", "ผู้ชาย", PITCH, -12, SIZE, 30),
            new Voice("child", "เด็ก", PITCH, 20, SIZE, -60),
            new Voice("squirrel", "กระรอก", PITCH, 24, SIZE, -100),
            new Voice("old", "คนแก่", PITCH, -4, SIZE, 10, VIBRATO, 55, DRIVE, 6),
            new Voice("giant", "ยักษ์", PITCH, -18, SIZE, 85, HALL, 18),
            new Voice("demon", "ปีศาจ", PITCH, -20, SIZE, 60, CHORUS, 55, DRIVE, 14, HALL, 25),
            new Voice("robot", "หุ่นยนต์", ROBOT, 100, CHORUS, 25, CRUSH, 8),
            new Voice("alien", "เอเลี่ยน", PITCH, 10, SIZE, -25, RING, 55, RING_HZ, 90, VIBRATO, 35),
            new Voice("ghost", "ผี", WHISPER, 75, PITCH, 4, ECHO, 35, ECHO_MS, 320, HALL, 55),
            new Voice("whisper", "กระซิบ", WHISPER, 100, LEVEL, 115),
            new Voice("insect", "แมลง", PITCH, 22, SIZE, -85, RING, 45, RING_HZ, 170),
            new Voice("radio", "วิทยุสื่อสาร", BAND, 1),
            new Voice("phone", "โทรศัพท์", BAND, 2, DRIVE, 10),
            new Voice("megaphone", "โทรโข่ง", BAND, 4, ECHO, 14, ECHO_MS, 130),
            new Voice("water", "ใต้น้ำ", BAND, 3, VIBRATO, 30),
            new Voice("game", "เกมตู้เก่า", CRUSH, 70, PITCH, 4),
            new Voice("crowd", "หลายคน", CHORUS, 100, PITCH, -2),
            new Voice("cave", "ในถ้ำ", ECHO, 45, ECHO_MS, 260, HALL, 45),
            new Voice("hall", "โถงใหญ่", HALL, 85),
            new Voice("dizzy", "มึนหัว", VIBRATO, 100, CHORUS, 45),
    };

    public static Voice find(String id) {
        for (Voice v : ALL) if (v.id.equals(id)) return v;
        return null;
    }

    private DogskinVoices() {
    }
}
