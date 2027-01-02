/*
 * DOGSKIN Voice - copies the DOGSKIN settings into the audio engine and resets the app.
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla).
 */
package se.lublin.mumla;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.util.Log;
import android.widget.Toast;

import com.google.android.material.dialog.MaterialAlertDialogBuilder;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

import org.json.JSONException;
import org.json.JSONObject;

import androidx.preference.PreferenceManager;

import se.lublin.humla.dogskin.DogskinConfig;
import se.lublin.humla.dogskin.DogskinFx;
import se.lublin.humla.dogskin.DogskinVoices;

public final class DogskinPrefs {
    public static final String SPATIAL = "ds_spatial";
    public static final String DUCK = "ds_duck";
    public static final String OUTPUT = "ds_output";
    public static final String LEVEL = "ds_level";
    public static final String SPEAKER = "ds_speaker_full";
    public static final String MIC_BUTTON = "ds_mic_button";
    public static final String MIC_SIZE = "ds_mic_button_size";
    public static final String MIC_ALPHA = "ds_mic_button_alpha";
    public static final String NOISE = "ds_noise";
    public static final String ECHO = "ds_echo";
    public static final String AGC = "ds_agc";
    public static final String HIGHPASS = "ds_highpass";
    public static final String GATE = "ds_gate";
    public static final String VOL_NEAR = "ds_vol_near", VOL_WORLD = "ds_vol_world", VOL_GROUP = "ds_vol_group", VOL_CALL = "ds_vol_call";
    public static final String BASS = "ds_bass", SPEECH = "ds_speech", TREBLE = "ds_treble";
    public static final String WIDTH = "ds_width", BALANCE = "ds_balance";
    /** JSON: normalized name -> percent. */
    public static final String PEOPLE = "ds_people";
    /** Voice changer: switched on, its values ("0,0,..."), and three saved sets. */
    public static final String FX_ON = "ds_fx_on", FX = "ds_fx";
    public static final String[] FX_MY = {"ds_fx_my1", "ds_fx_my2", "ds_fx_my3"};
    /** Names of the saved sets, and voices (ids, "a,b") that can be chosen over the game; the little mask button switched on. */
    public static final String[] FX_MY_NAME = {"ds_fx_my1_name", "ds_fx_my2_name", "ds_fx_my3_name"};
    public static final String FX_PINS = "ds_fx_pins", FX_QUICK = "ds_fx_quick";
    public static final String LIGHT = "ds_light";
    public static final String RESET = "ds_reset";
    public static final String ABOUT = "ds_about";
    private static final String DISCORD = "https://discord.com/users/1445758297985781876";
    // The source (GPL-3.0) lies next to the app on its download page; the app itself opens no page for it.
    private static final String CRASH = "ds_last_crash";

    // kept so the listener is not garbage collected
    private static SharedPreferences.OnSharedPreferenceChangeListener sListener;

    private DogskinPrefs() {
    }

    public static void init(Context context) {
        DogskinConfig.appContext = context.getApplicationContext();
        final SharedPreferences prefs = PreferenceManager.getDefaultSharedPreferences(context);
        // If the app crashes, keep the details so the next start can show them (to send to the DOGSKIN team).
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            try {
                StringWriter sw = new StringWriter();
                error.printStackTrace(new PrintWriter(sw));
                String text = "DOGSKIN Voice " + BuildConfig.VERSION_NAME + " | Android " + Build.VERSION.RELEASE
                        + " | " + Build.MANUFACTURER + " " + Build.MODEL + " | thread " + thread.getName() + "\n" + sw;
                prefs.edit().putString(CRASH, text.length() > 6000 ? text.substring(0, 6000) : text).commit();
            } catch (Throwable ignored) {
                // nothing more we can do
            }
            if (previous != null) previous.uncaughtException(thread, error);
        });
        load(prefs);
        se.lublin.humla.dogskin.DogskinMic.restore();
        sListener = (p, key) -> load(p);
        prefs.registerOnSharedPreferenceChangeListener(sListener);
    }

    /** Shows the details of the last crash once (with a copy button). */
    public static void showLastCrash(Activity activity) {
        try {
            final SharedPreferences prefs = PreferenceManager.getDefaultSharedPreferences(activity);
            final String text = prefs.getString(CRASH, null);
            if (text == null) return;
            prefs.edit().remove(CRASH).apply();
            new MaterialAlertDialogBuilder(activity)
                    .setTitle("แอปปิดไปเองรอบที่แล้ว")
                    .setMessage("กด \"คัดลอก\" แล้วส่งข้อความนี้ให้ทีม DOGSKIN จะได้แก้ให้\n\n" + text)
                    .setPositiveButton("คัดลอก", (d, w) -> {
                        ClipboardManager cm = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
                        if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("DOGSKIN crash", text));
                        Toast.makeText(activity, "คัดลอกแล้ว", Toast.LENGTH_SHORT).show();
                    })
                    .setNegativeButton("ปิด", null)
                    .show();
        } catch (Throwable t) {
            Log.w("DogskinPrefs", "crash dialog: " + t);
        }
    }

    /** The details of the last crash, once. */
    static String takeCrash(SharedPreferences prefs) {
        String text = prefs.getString(CRASH, null);
        if (text != null) prefs.edit().remove(CRASH).apply();
        return text;
    }

    static void copy(Context context, String text) {
        ClipboardManager cm = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
        if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("DOGSKIN", text));
    }

    static final String ASKED = "ds_mic_button_asked";

    /** Once, by itself, after the first start. */
    static boolean mayAskMicButton(Context context) {
        SharedPreferences prefs = PreferenceManager.getDefaultSharedPreferences(context);
        return !DogskinMicButton.allowed(context) && prefs.getBoolean(MIC_BUTTON, true) && !prefs.getBoolean(ASKED, false);
    }

    /** The page of the phone where "show over other apps" is switched on. */
    static void allowMicButton(Context context) {
        try {
            context.startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + context.getPackageName())));
        } catch (Throwable t) {
            Toast.makeText(context, "เปิดเองได้ที่ ตั้งค่า > แอป > DOGSKIN Voice > แสดงทับแอปอื่น", Toast.LENGTH_LONG).show();
        }
    }

    /** The floating mic button needs "show over other apps": ask once, and again when it is switched on in the settings. */
    public static void askMicButton(Activity activity, boolean again) {
        try {
            final SharedPreferences prefs = PreferenceManager.getDefaultSharedPreferences(activity);
            if (DogskinMicButton.allowed(activity)) return;
            if (!again && (!prefs.getBoolean(MIC_BUTTON, true) || prefs.getBoolean("ds_mic_button_asked", false))) return;
            prefs.edit().putBoolean("ds_mic_button_asked", true).apply();
            new MaterialAlertDialogBuilder(activity)
                    .setTitle("ปุ่มไมค์ลอยบนเกม")
                    .setMessage("แตะปุ่มลอยเพื่อปิด/เปิดไมค์ได้ทันทีโดยไม่ต้องออกจากเกม\n\n"
                            + "ต้องอนุญาตให้ DOGSKIN Voice \"แสดงทับแอปอื่น\" ก่อน แล้วกลับมาที่แอปนี้")
                    .setPositiveButton("ไปอนุญาต", (d, w) -> {
                        try {
                            activity.startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                    Uri.parse("package:" + activity.getPackageName())));
                        } catch (Throwable t) {
                            Toast.makeText(activity, "เปิดเองได้ที่ ตั้งค่า > แอป > DOGSKIN Voice > แสดงทับแอปอื่น", Toast.LENGTH_LONG).show();
                        }
                    })
                    .setNegativeButton("ไม่ใช้", null)
                    .show();
        } catch (Throwable t) {
            Log.w("DogskinPrefs", "mic button: " + t);
        }
    }

    public static void load(SharedPreferences p) {
        try {
            loadUnsafe(p);
        } catch (RuntimeException e) {
            Log.w("DogskinPrefs", "settings: " + e);
        }
    }

    private static void loadUnsafe(SharedPreferences p) {
        DogskinConfig.spatial = p.getBoolean(SPATIAL, true);
        DogskinConfig.duck = p.getBoolean(DUCK, true);
        DogskinConfig.light = p.getBoolean(LIGHT, false);
        DogskinConfig.outputGain = Math.max(0, Math.min(500, intPref(p, OUTPUT, 100))) / 100f;
        DogskinConfig.level = p.getBoolean(LEVEL, true);
        DogskinConfig.speakerFull = p.getBoolean(SPEAKER, true);
        int noise;
        try {
            noise = Integer.parseInt(p.getString(NOISE, "-25"));
        } catch (NumberFormatException e) {
            noise = -25;
        }
        DogskinConfig.noiseSuppressDb = Math.max(-60, Math.min(0, noise));
        DogskinConfig.echo = p.getBoolean(ECHO, true);
        DogskinConfig.agc = p.getBoolean(AGC, true);
        DogskinConfig.highPass = p.getBoolean(HIGHPASS, true);
        DogskinConfig.gate = Math.max(0, Math.min(100, intPref(p, GATE, 0)));
        DogskinConfig.volNear = part(p, VOL_NEAR, 0, 300, 100);
        DogskinConfig.volWorld = part(p, VOL_WORLD, 0, 300, 100);
        DogskinConfig.volGroup = part(p, VOL_GROUP, 0, 300, 100);
        DogskinConfig.volCall = part(p, VOL_CALL, 0, 300, 100);
        DogskinConfig.width = part(p, WIDTH, 0, 130, 100);
        float side = part(p, BALANCE, -100, 100, 0);
        DogskinConfig.balance = Math.abs(side) < 0.04f ? 0 : side;
        DogskinConfig.bass = part(p, BASS, -12, 12, 0) * 100;
        DogskinConfig.speech = part(p, SPEECH, -12, 12, 0) * 100;
        DogskinConfig.treble = part(p, TREBLE, -12, 12, 0) * 100;
        DogskinConfig.people = people(p);
        int[] fx = fx(p, FX);
        DogskinFx.Params voice = Arrays.equals(fx, DogskinFx.NONE) ? null : new DogskinFx.Params(fx);
        DogskinConfig.fxTry = voice;
        DogskinConfig.fx = p.getBoolean(FX_ON, false) ? voice : null;
    }

    private static float part(SharedPreferences p, String key, int min, int max, int def) {
        return Math.max(min, Math.min(max, intPref(p, key, def))) / 100f;
    }

    /** The values of a voice, always complete and within their limits. */
    static int[] fx(SharedPreferences p, String key) {
        int[] v = DogskinFx.NONE.clone();
        String s = p.getString(key, null);
        if (s == null) return v;
        String[] parts = s.split(",");
        for (int i = 0; i < v.length && i < parts.length; i++) {
            try {
                v[i] = Math.max(DogskinFx.MIN[i], Math.min(DogskinFx.MAX[i], Integer.parseInt(parts[i].trim())));
            } catch (NumberFormatException e) {
                // keep the neutral value
            }
        }
        return v;
    }

    static String join(int[] values) {
        StringBuilder s = new StringBuilder();
        for (int v : values) s.append(s.length() == 0 ? "" : ",").append(v);
        return s.toString();
    }

    /** One voice to choose over the game. */
    static final class Quick {
        final String picture, name; // the name of a picture, or a figure
        final int[] values;

        Quick(String picture, String name, int[] values) {
            this.picture = picture;
            this.name = name;
            this.values = values;
        }
    }

    /** Our own voice first, then the saved sets, then the pinned voices. Empty when nothing was set up. */
    static List<Quick> quick(SharedPreferences p) {
        List<Quick> all = new ArrayList<>();
        for (int i = 0; i < FX_MY.length; i++) {
            if (!p.contains(FX_MY[i])) continue;
            String name = p.getString(FX_MY_NAME[i], "");
            all.add(new Quick(String.valueOf(i + 1), name == null || name.trim().isEmpty() ? "ชุด " + (i + 1) : name.trim(), fx(p, FX_MY[i])));
        }
        String pins = p.getString(FX_PINS, "");
        for (String id : (pins == null ? "" : pins).split(",")) {
            DogskinVoices.Voice v = DogskinVoices.find(id.trim());
            if (v != null && !v.id.equals("normal") && all.size() < 8) all.add(new Quick(v.id, v.name, v.values));
        }
        if (!all.isEmpty()) all.add(0, new Quick("normal", "เสียงเดิม", DogskinFx.NONE));
        return all;
    }

    /** What the others hear at this moment. */
    static int[] voiceNow(SharedPreferences p) {
        return p.getBoolean(FX_ON, false) ? fx(p, FX) : DogskinFx.NONE.clone();
    }

    /** Heard at once: the microphone reads it with its next step of 10 ms. */
    static void useVoice(SharedPreferences p, int[] values) {
        p.edit().putString(FX, join(values)).putBoolean(FX_ON, !Arrays.equals(values, DogskinFx.NONE)).apply();
    }

    /** Volume of single people: normalized name -> 0..3. */
    static Map<String, Float> people(SharedPreferences p) {
        Map<String, Float> all = new HashMap<>();
        try {
            JSONObject o = new JSONObject(p.getString(PEOPLE, "{}"));
            for (Iterator<String> i = o.keys(); i.hasNext(); ) {
                String name = i.next();
                all.put(name, Math.max(0, Math.min(300, o.optInt(name, 100))) / 100f);
            }
        } catch (JSONException e) {
            Log.w("DogskinPrefs", "people: " + e);
        }
        return all;
    }

    static void setPerson(SharedPreferences p, String name, int percent) {
        try {
            JSONObject o = new JSONObject();
            for (Map.Entry<String, Float> e : people(p).entrySet()) o.put(e.getKey(), Math.round(e.getValue() * 100));
            if (percent == 100) o.remove(name);
            else o.put(name, percent);
            p.edit().putString(PEOPLE, o.toString()).apply();
        } catch (JSONException e) {
            Log.w("DogskinPrefs", "person: " + e);
        }
    }

    static int intPref(SharedPreferences p, String key, int def) {
        Object v = p.getAll().get(key);
        if (v instanceof Integer) return (Integer) v;
        if (v instanceof String) {
            try {
                return Integer.parseInt((String) v);
            } catch (NumberFormatException e) {
                return def;
            }
        }
        return def;
    }

    /** About: credits, licence notice (GPL-3.0 "Appropriate Legal Notices"), data used, voice rules, contact. */
    public static void showAbout(Context context) {
        String text = "DOGSKIN Voice " + BuildConfig.VERSION_NAME + "\nทำโดยทีม DOGSKIN\n\n"
                + "ซอฟต์แวร์ที่ใช้\n"
                + "• ดัดแปลงจาก VoiceCraft (GPL v3) โดย SineVector241, Miniontoby และผู้ร่วมพัฒนา\n"
                + "• แอปนี้ดัดแปลงจาก Mumla และ Humla (GPL v3) โดย Daniel Lublin, Andrew Comminos และผู้ร่วมพัฒนา\n"
                + "• เสียงผ่าน Mumble (BSD-3) โดย The Mumble Developers\n"
                + "• ตัดเสียงรบกวนด้วย RNNoise (BSD-3) โดย Mozilla, Jean-Marc Valin, Xiph.Org Foundation, Mark Borgerding\n"
                + "• รูปเสียงต่างๆ จาก Fluent Emoji (MIT) โดย Microsoft\n"
                + "• ตัวหนังสือ Kanit และ Sarabun (SIL OFL 1.1) โดย Cadson Demak และ Suppakit Chalermlarp\n\n"
                + "แอปนี้เป็นซอฟต์แวร์เสรีตามสัญญาอนุญาต GNU GPL เวอร์ชัน 3 ใช้ แก้ไข และแจกต่อได้ตามเงื่อนไขของสัญญานั้น "
                + "โดยไม่มีการรับประกันใด ๆ ทั้งสิ้น อ่านสัญญาฉบับเต็มได้ที่ https://www.gnu.org/licenses/gpl-3.0.html "
                + "ซอร์สโค้ดอยู่ที่เดียวกับที่โหลดแอปนี้ หรือขอได้ฟรีจากผู้ดูแล\n\n"
                + "ข้อมูลที่ระบบใช้\n"
                + "• ชื่อ Xbox, ตำแหน่ง ทิศที่หัน และมิติในเกม เพื่อคำนวณว่าใครได้ยินใคร ดังแค่ไหน มาจากทางไหน\n"
                + "• สถานะไมค์ วงไมค์ กลุ่มเสียง ระดับเสียงที่ตั้งไว้ และสภาพรอบตัว (ห้อง ถ้ำ ใต้น้ำ)\n"
                + "• ตำแหน่งและสถานะใช้แบบสด ๆ ไม่เก็บย้อนหลัง ค่าที่ตั้งเองเก็บไว้ในโลกเกม\n"
                + "• ไม่อัดเสียง (ปุ่มลองฟังเสียงตัวเองเก็บไว้ในเครื่องชั่วคราว ออกจากหน้านั้นแล้วหายไป) ไม่ขายหรือส่งข้อมูลให้ใคร เสียงผ่านเซิร์ฟเวอร์เสียงในไทยไปถึงคนที่ได้ยินเท่านั้น\n"
                + "• เซิร์ฟเวอร์เสียงจดการเข้า-ออก (ชื่อและ IP) ไว้แก้ปัญหาและกันคนป่วน อยากให้ลบติดต่อผู้ดูแลได้\n\n"
                + "กติกาเสียง\n"
                + "• ห้ามด่า คุกคาม เหยียด หรือพูดลามก\n"
                + "• ห้ามเปิดเพลงหรือเสียงดังรบกวนคนอื่น\n"
                + "• จะไลฟ์หรืออัดเสียงที่มีคนอื่นพูด ต้องบอกคนที่อยู่ด้วยก่อน\n"
                + "• ทำผิด แอดมินเตะหรือแบนออกจากห้องเสียงได้\n\n"
                + "ชื่อและโลโก้ DOGSKIN เป็นของทีม DOGSKIN งานที่ดัดแปลงต้องใช้ชื่ออื่น\n"
                + "ไม่ใช่ผลิตภัณฑ์ทางการของ Minecraft ไม่ได้รับการรับรองหรือเกี่ยวข้องกับ Mojang หรือ Microsoft\n\n"
                + "ติดต่อ: ผู้ดูแล DOGSKIN VoiceCraft ทาง Discord";
        new MaterialAlertDialogBuilder(context)
                .setTitle("เกี่ยวกับ DOGSKIN Voice")
                .setMessage(text)
                .setPositiveButton("Discord", (d, w) -> open(context, DISCORD))
                .setNegativeButton("ปิด", null)
                .show();
    }

    static void contact(Context context) {
        open(context, DISCORD);
    }

    private static void open(Context context, String url) {
        try {
            context.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Throwable t) {
            Toast.makeText(context, url, Toast.LENGTH_LONG).show();
        }
    }

    /** Wipes every setting, server and certificate, then closes the app (like a fresh install). */
    public static void resetApp(Context context) {
        ActivityManager am = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
        if (am != null) am.clearApplicationUserData();
    }
}
