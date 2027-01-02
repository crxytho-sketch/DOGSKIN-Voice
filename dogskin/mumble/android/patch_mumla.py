#!/usr/bin/env python3
"""Turns a Mumla checkout into DOGSKIN Voice for Android.

    python3 patch_mumla.py <mumla checkout>

Copies overlay/ on top (3D mixer, DOGSKIN Bridge client, settings, icons) and edits a few Mumla files in place:
name, colours, Thai menus by default, DOGSKIN settings in the audio screen, about + reset buttons, app id.
Every edit checks its anchor, so a changed upstream file stops the build instead of building something wrong.
Mumla and Humla are GPL-3.0; so is this.
"""
import re
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP_ID = "com.dogskin.talk"
APP_NAME = "DOGSKIN Voice"
VERSION_NAME = "2.31.1"
VERSION_CODE = 23101


def patch(path: Path, pairs, count=1):
    text = path.read_text(encoding="utf-8")
    for old, new in pairs:
        n = text.count(old)
        if n < 1 or (count and n != count):
            sys.exit(f"patch_mumla: anchor not found ({n}x) in {path}:\n{old}")
        text = text.replace(old, new)
    path.write_text(text, encoding="utf-8")


def main(root: Path):
    app = root / "app"
    res = app / "src/main/res"

    # 1. overlay files
    for src in (HERE / "overlay").rglob("*"):
        if src.is_file():
            dst = root / src.relative_to(HERE / "overlay")
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)

    # 1b. build RNNoise with the voice codecs
    mk = root / "libraries/humla/src/main/jni/Android.mk"
    t = mk.read_text(encoding="utf-8")
    if "jnidogskin" not in t:
        mk.write_text(t.rstrip("\n") + """

include $(CLEAR_VARS)
LOCAL_PATH          := $(ROOT)/dogskin
LOCAL_MODULE        := jnidogskin
LOCAL_SRC_FILES     := jnidogskin.c denoise.c rnn.c rnn_data.c rnn_reader.c pitch.c kiss_fft.c celt_lpc.c
LOCAL_C_INCLUDES    := $(LOCAL_PATH)
LOCAL_CFLAGS        := -O3 -fvisibility=hidden -Wno-format
LOCAL_LDLIBS        := -llog -lm
LOCAL_LDFLAGS       += "-Wl,-z,max-page-size=16384"
include $(BUILD_SHARED_LIBRARY)
""", encoding="utf-8")

    # 2. app id, version, file name
    gradle = app / "build.gradle"
    text = gradle.read_text(encoding="utf-8")
    text, n = re.subn(r'applicationId "se\.lublin\.mumla[^"]*"', f'applicationId "{APP_ID}"', text)
    if n < 1:
        sys.exit("patch_mumla: applicationId not found")
    text = text.replace('archivesName = "mumla"', 'archivesName = "dogskin-voice"')
    text = re.sub(r"versionCode \d+", f"versionCode {VERSION_CODE}", text)
    text = text.replace("versionName gitDescribe", f'versionName "{VERSION_NAME}"')
    gradle.write_text(text, encoding="utf-8")

    # 3. name everywhere the user sees it, Thai menus by default
    patch(res / "values/strings_notranslate.xml",
          [('<string name="app_name">Mumla</string>', f'<string name="app_name">{APP_NAME}</string>')])
    for f in res.glob("values*/strings*.xml"):
        t = f.read_text(encoding="utf-8")
        t2 = re.sub(r"(<string[^>]*>)([^<]*)", lambda m: m.group(1) + m.group(2).replace("Mumla", APP_NAME), t)
        if t2 != t:
            f.write_text(t2, encoding="utf-8")
    th = (res / "values-th/strings.xml").read_text(encoding="utf-8")
    thai = {m.group(1): m.group(0) for m in re.finditer(r'<string name="([^"]+)"[^>]*>.*?</string>', th, re.S)}
    default = res / "values/strings.xml"
    t = default.read_text(encoding="utf-8")
    t = re.sub(r'<string name="([^"]+)"[^>]*>.*?</string>', lambda m: thai.get(m.group(1), m.group(0)), t, flags=re.S)
    default.write_text(t, encoding="utf-8")

    # 4. DOGSKIN colours: red / dark / gold
    colors = res / "values/colors.xml"
    t = colors.read_text(encoding="utf-8")
    for name, value in {
        "md_theme_light_primary": "#b3121a", "md_theme_light_primary_darker": "#7a0a10",
        "md_theme_light_onPrimary": "#ffffff", "md_theme_dark_primary": "#1a0607",
        "md_theme_dark_primary_lighter": "#2e0a0d", "md_theme_dark_primary_lighter_more": "#ff3b3b",
        "md_theme_dark_onPrimary": "#ffd21f", "hot_corner_highlight": "#ffd4141b",
    }.items():
        t, n = re.subn(rf'(<color name="{name}">)[^<]*(</color>)', rf"\g<1>{value}\g<2>", t)
        if n != 1:
            sys.exit(f"patch_mumla: colour {name} not found")
    colors.write_text(t, encoding="utf-8")
    patch(res / "values/ic_launcher_background.xml", [("#3949AB", "#0B0505")])

    # 5. plain-HTTP bridge on the voice server
    patch(app / "src/main/AndroidManifest.xml", [("<application", '<application\n        android:usesCleartextTraffic="true"')])

    # 6. engine settings on start
    patch(app / "src/main/java/se/lublin/mumla/app/MumlaApplication.java", [
        ("        applyTheme(preferences);\n        preferences.registerOnSharedPreferenceChangeListener(this);",
         "        applyTheme(preferences);\n        preferences.registerOnSharedPreferenceChangeListener(this);\n"
         "        se.lublin.mumla.DogskinPrefs.init(this);"),
    ])

    # 6b. show the details of a crash on the next start
    patch(app / "src/main/java/se/lublin/mumla/app/MumlaActivity.java", [
        ("        setContentView(R.layout.activity_main);\n",
         "        setContentView(R.layout.activity_main);\n        se.lublin.mumla.DogskinPrefs.showLastCrash(this);\n"
         "        se.lublin.mumla.DogskinPrefs.askMicButton(this, false);\n"),
        ("    protected void onResume() {\n        super.onResume();\n",
         "    protected void onResume() {\n        super.onResume();\n        se.lublin.mumla.DogskinMicButton.refreshCurrent();\n"),
    ])

    # 6c. mic buttons: the floating one over the game, and the app's own ones, which switch the same thing
    service = app / "src/main/java/se/lublin/mumla/service/MumlaService.java"
    patch(service, [
        ("    private BroadcastReceiver mTalkReceiver;\n",
         "    private BroadcastReceiver mTalkReceiver;\n"
         "    /** DOGSKIN: the floating mic button. */\n"
         "    private se.lublin.mumla.DogskinMicButton mMicButton;\n"),
        ("        mTalkReceiver = new TalkBroadcastReceiver(this);\n",
         "        mTalkReceiver = new TalkBroadcastReceiver(this);\n"
         "        mMicButton = new se.lublin.mumla.DogskinMicButton(this, new se.lublin.mumla.DogskinMicButton.Host() {\n"
         "            @Override\n"
         "            public boolean connected() {\n"
         "                return isConnectionEstablished();\n"
         "            }\n\n"
         "            @Override\n"
         "            public boolean muted() {\n"
         "                try {\n"
         "                    IUser me = getSessionUser();\n"
         "                    return me == null || me.isSelfMuted() || me.isMuted() || me.isSuppressed();\n"
         "                } catch (RuntimeException e) {\n"
         "                    return true;\n"
         "                }\n"
         "            }\n\n"
         "            @Override\n"
         "            public void toggle() {\n"
         "                onMuteToggled();\n"
         "            }\n\n"
         "            @Override\n"
         "            public boolean pushToTalk() {\n"
         "                return mSettings.getHumlaInputMethod() == Constants.TRANSMIT_PUSH_TO_TALK;\n"
         "            }\n\n"
         "            @Override\n"
         "            public void talk(boolean on) {\n"
         "                if (isConnectionEstablished()) setTalkingState(on);\n"
         "            }\n"
         "        });\n"),
        ("        if (mSettings.isHotCornerEnabled()) {\n            mHotCorner.setShown(true);\n        }\n",
         "        mMicButton.refresh();\n"
         "        if (mSettings.isHotCornerEnabled()) {\n            mHotCorner.setShown(true);\n        }\n"),
        ("        mHotCorner.setShown(false);\n", "        mHotCorner.setShown(false);\n        mMicButton.hide();\n"),
        ("        unregisterObserver(mObserver);\n        if(mTTS != null) mTTS.shutdown();\n",
         "        unregisterObserver(mObserver);\n        mMicButton.hide();\n        if(mTTS != null) mTTS.shutdown();\n"),
        ("            case Settings.PREF_INPUT_METHOD:\n",
         "            case se.lublin.mumla.DogskinPrefs.MIC_BUTTON:\n                mMicButton.refresh();\n                break;\n"
         "            case se.lublin.mumla.DogskinPrefs.MIC_SIZE:\n"
         "            case se.lublin.mumla.DogskinPrefs.MIC_ALPHA:\n                mMicButton.restyle();\n                break;\n"
         "            case Settings.PREF_INPUT_METHOD:\n"),
        ("            boolean muted = !user.isSelfMuted();\n",
         "            boolean muted = se.lublin.humla.dogskin.DogskinMic.press(user.isSelfMuted());\n"),
    ])
    patch(app / "src/main/java/se/lublin/mumla/channel/ChannelListFragment.java", [
        ("                boolean muted = !self.isSelfMuted();\n",
         "                boolean muted = se.lublin.humla.dogskin.DogskinMic.press(self.isSelfMuted());\n"),
    ])

    # 7. DOGSKIN settings at the top of the audio screen
    dogskin_prefs = """
    <PreferenceCategory android:title="@string/ds_other_category" app:iconSpaceReserved="false">
        <Preference android:key="ds_about" android:title="@string/ds_about" android:summary="@string/ds_about_sum"
            app:iconSpaceReserved="false"/>
        <Preference android:key="ds_reset" android:title="@string/ds_reset" android:summary="@string/ds_reset_sum"
            app:iconSpaceReserved="false"/>
    </PreferenceCategory>
"""
    settings_audio = res / "xml/settings_audio.xml"
    t = settings_audio.read_text(encoding="utf-8")
    m = re.search(r"<PreferenceScreen[^>]*>", t)
    if not m:
        sys.exit("patch_mumla: PreferenceScreen not found")
    t = t[:m.end()] + dogskin_prefs + t[m.end():]
    settings_audio.write_text(t, encoding="utf-8")

    patch(app / "src/main/java/se/lublin/mumla/preference/AudioSettingsFragment.java", [
        ("        updateAudioDependents(getPreferenceScreen(), inputPreference.getValue());\n    }",
         """        androidx.preference.Preference about = findPreference(se.lublin.mumla.DogskinPrefs.ABOUT);
        if (about != null) {
            about.setOnPreferenceClickListener(p -> {
                se.lublin.mumla.DogskinPrefs.showAbout(requireContext());
                return true;
            });
        }
        androidx.preference.Preference reset = findPreference(se.lublin.mumla.DogskinPrefs.RESET);
        if (reset != null) {
            reset.setOnPreferenceClickListener(p -> {
                new androidx.appcompat.app.AlertDialog.Builder(requireContext())
                        .setMessage(R.string.ds_reset_confirm)
                        .setPositiveButton(R.string.ds_reset_yes,
                                (dialog, which) -> se.lublin.mumla.DogskinPrefs.resetApp(requireContext()))
                        .setNegativeButton(R.string.ds_cancel, null)
                        .show();
                return true;
            });
        }

        updateAudioDependents(getPreferenceScreen(), inputPreference.getValue());
    }"""),
    ])
    # 7b. the DOGSKIN sound pages: first in the settings, and straight from the side menu
    headers = res / "xml/preference_headers.xml"
    t = headers.read_text(encoding="utf-8")
    rows = "".join(f"""
    <Preference app:key="ds_page_{key}"
        app:title="@string/ds_page_{key}"
        app:summary="@string/ds_page_{key}_sum"
        app:fragment="se.lublin.mumla.DogskinSoundPage${cls}"
        app:iconSpaceReserved="false" />""" for key, cls in
        (("hear", "Hear"), ("tone", "Tone"), ("mic", "Mic"), ("change", "Change")))
    m = re.search(r"<androidx.preference.PreferenceScreen[^>]*>", t)
    if not m or t.count('app:title="@string/audio"') != 1:
        sys.exit("patch_mumla: preference_headers.xml not as expected")
    t = t[:m.end()] + rows + t[m.end():]
    t = t.replace('app:title="@string/audio"', 'app:title="@string/ds_audio_more"\n        app:summary="@string/ds_audio_more_sum"')
    headers.write_text(t, encoding="utf-8")
    patch(app / "src/main/java/se/lublin/mumla/app/DrawerAdapter.java", [
        ("    public static final int ITEM_SETTINGS = 10;\n",
         "    public static final int ITEM_SETTINGS = 10;\n    public static final int ITEM_DOGSKIN_SOUND = 11, ITEM_DOGSKIN_VOICE = 12, ITEM_DOGSKIN_NEW = 13;\n"),
        ("        add(new DrawerAdapter.DrawerItem(ITEM_SETTINGS,",
         "        add(new DrawerAdapter.DrawerItem(ITEM_DOGSKIN_NEW, context.getString(R.string.ds_drawer_new), R.drawable.ic_action_microphone));\n"
         "        add(new DrawerAdapter.DrawerItem(ITEM_DOGSKIN_SOUND, context.getString(R.string.ds_drawer_sound), R.drawable.ic_action_headphones));\n"
         "        add(new DrawerAdapter.DrawerItem(ITEM_DOGSKIN_VOICE, context.getString(R.string.ds_page_change), R.drawable.ic_action_microphone));\n"
         "        add(new DrawerAdapter.DrawerItem(ITEM_SETTINGS,"),
    ])
    patch(app / "src/main/java/se/lublin/mumla/app/MumlaActivity.java", [
        ("            case DrawerAdapter.ITEM_SETTINGS:\n                Intent prefIntent = new Intent(this, SettingsActivity.class);\n",
         "            case DrawerAdapter.ITEM_DOGSKIN_NEW:\n                startActivity(new Intent(this, se.lublin.mumla.DogskinActivity.class));\n                finish();\n                return;\n"
         "            case DrawerAdapter.ITEM_DOGSKIN_SOUND:\n            case DrawerAdapter.ITEM_DOGSKIN_VOICE:\n"
         "            case DrawerAdapter.ITEM_SETTINGS:\n                Intent prefIntent = new Intent(this, SettingsActivity.class);\n"
         "                if (fragmentId != DrawerAdapter.ITEM_SETTINGS)\n"
         "                    prefIntent.putExtra(\"ds_voice\", fragmentId == DrawerAdapter.ITEM_DOGSKIN_VOICE);\n"),
    ])
    patch(app / "src/main/java/se/lublin/mumla/preference/SettingsActivity.java", [
        ("        if (savedInstanceState == null) {\n            getSupportFragmentManager()\n                    .beginTransaction()\n"
         "                    .replace(R.id.settings_container, new RootPreferenceFragment())\n",
         "        if (savedInstanceState == null) {\n"
         "            Fragment first = !getIntent().hasExtra(\"ds_voice\") ? new RootPreferenceFragment()\n"
         "                    : getIntent().getBooleanExtra(\"ds_voice\", false) ? new se.lublin.mumla.DogskinSoundPage.Change()\n"
         "                    : new se.lublin.mumla.DogskinSoundPage.Hear();\n"
         "            getSupportFragmentManager()\n                    .beginTransaction()\n"
         "                    .replace(R.id.settings_container, first)\n"),
    ])
    # 8. mumble://Steve%20Gamer@host/ -> user name "Steve Gamer"
    patch(root / "libraries/humla/src/main/java/se/lublin/humla/util/MumbleURLParser.java", [
        ("            String username = matcher.group(2);\n            String password = matcher.group(4);",
         "            String username = decode(matcher.group(2));\n            String password = decode(matcher.group(4));"),
        ("    public static Server parseURL(",
         "    private static String decode(String s) {\n"
         "        if (s == null) return null;\n"
         "        try {\n"
         "            return java.net.URLDecoder.decode(s.replace(\"+\", \"%2B\"), \"UTF-8\");\n"
         "        } catch (Exception e) {\n"
         "            return s;\n"
         "        }\n"
         "    }\n\n"
         "    public static Server parseURL("),
    ])
    # 9. the DOGSKIN window is the one that opens; the old one stays for what only it can do
    manifest = app / "src/main/AndroidManifest.xml"
    filters = """            <intent-filter>
                <action android:name="android.intent.action.MAIN" />

                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
"""
    links = """            <intent-filter>
                <action android:name="android.intent.action.VIEW" />

                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />

                <data android:scheme="mumble" />
            </intent-filter>
"""
    patch(manifest, [
        (filters, ""),
        (links, ""),
        ("        <activity\n            android:name=\".app.MumlaActivity\"",
         """        <activity
            android:name=".DogskinActivity"
            android:label="@string/app_name"
            android:launchMode="singleTask"
            android:screenOrientation="portrait"
            android:windowSoftInputMode="adjustResize"
            android:configChanges="orientation|screenSize|smallestScreenSize|screenLayout|keyboard|keyboardHidden|navigation|uiMode|density|fontScale|locale|layoutDirection"
            android:exported="true">
""" + filters + links + """        </activity>

        <activity\n            android:name=".app.MumlaActivity\""""),
    ])
    patch(app / "src/main/java/se/lublin/mumla/service/MumlaConnectionNotification.java",
          [("new Intent(mService, MumlaActivity.class)", "new Intent(mService, se.lublin.mumla.DogskinActivity.class)")])
    patch(app / "src/main/java/se/lublin/mumla/service/MumlaMessageNotification.java",
          [("new Intent(mContext, MumlaActivity.class)",
            "new Intent(mContext, se.lublin.mumla.DogskinActivity.class).setAction(se.lublin.mumla.DogskinActivity.CHAT)")])
    # only this app may start the voice service, no other app on the phone
    patch(manifest, [('android:name=".service.MumlaService"\n            android:exported="true"',
                      'android:name=".service.MumlaService"\n            android:exported="false"')])
    patch(root / "libraries/humla/src/main/AndroidManifest.xml", [
        ('<service android:name=".HumlaService"\n                 android:exported="true">',
         '<service android:name=".HumlaService"\n                 android:exported="false">')])
    # 10. lighter: the reading voice is only loaded when there is something to read, packets use one buffer again and again
    patch(app / "src/main/java/se/lublin/mumla/service/MumlaService.java", [
        ("            if(status == TextToSpeech.ERROR)\n                logWarning(getString(R.string.tts_failed));\n",
         "            if(status == TextToSpeech.ERROR)\n                logWarning(getString(R.string.tts_failed));\n"
         "            else if (mTTS != null && mTtsFirst != null)\n                mTTS.speak(mTtsFirst, TextToSpeech.QUEUE_ADD, null);\n            mTtsFirst = null;\n"),
        ("    private TextToSpeech mTTS;\n", "    private TextToSpeech mTTS;\n    private String mTtsFirst; // said as soon as the voice is loaded\n"),
        ("        if(mSettings.isTextToSpeechEnabled())\n            mTTS = new TextToSpeech(this, mTTSInitListener);\n", ""),
        ("                    mTTS != null &&\n                    formattedTtsMessage.length()", "                    formattedTtsMessage.length()"),
        ("                mTTS.speak(formattedTtsMessage, TextToSpeech.QUEUE_ADD, null);\n",
         "                if (mTTS == null) {\n                    mTtsFirst = formattedTtsMessage;\n                    mTTS = new TextToSpeech(MumlaService.this, mTTSInitListener);\n"
         "                } else mTTS.speak(formattedTtsMessage, TextToSpeech.QUEUE_ADD, null);\n"),
        ("                if (mTTS == null && mSettings.isTextToSpeechEnabled())\n                    mTTS = new TextToSpeech(this, mTTSInitListener);\n                else if (mTTS != null && !mSettings",
         "                if (mTTS != null && !mSettings"),
    ])
    patch(root / "libraries/humla/src/main/java/se/lublin/humla/audio/AudioOutputSpeech.java", [
        ("                    ByteBuffer packet = ByteBuffer.allocateDirect(4096);\n",
         "                    ByteBuffer packet = mPacket; // everything of the last one is used up here\n                    packet.clear();\n"),
        ("    private float[] mOut;\n", "    private float[] mOut;\n    private final ByteBuffer mPacket = ByteBuffer.allocateDirect(4096); // DOGSKIN\n"),
    ])
    patch(root / "libraries/humla/src/main/java/se/lublin/humla/audio/encoder/OpusEncoder.java", [
        ("        Opus.opus_encoder_ctl(mState, Opus.OPUS_SET_BITRATE_REQUEST, bitrate);\n",
         "        Opus.opus_encoder_ctl(mState, Opus.OPUS_SET_BITRATE_REQUEST, bitrate);\n"
         "        if (se.lublin.humla.dogskin.DogskinConfig.light) Opus.opus_encoder_ctl(mState, 4010, 3); // OPUS_SET_COMPLEXITY\n"),
    ])
    # back from the old screen to the new one without hanging up
    patch(app / "src/main/java/se/lublin/mumla/app/MumlaActivity.java", [
        ("            public void handleOnBackPressed() {\n                if (mService != null && mService.isConnected()) {",
         "            public void handleOnBackPressed() {\n                if (isTaskRoot() && mService != null && mService.isConnected()) {"),
    ])
    # the old screen is only for phones that cannot show the new one: opened any other way it goes straight on to the new one
    patch(app / "src/main/java/se/lublin/mumla/app/MumlaActivity.java", [
        ("        bindService(connectIntent, mConnection, 0);\n    }\n",
         "        bindService(connectIntent, mConnection, 0);\n"
         "        if (!getIntent().getBooleanExtra(se.lublin.mumla.DogskinActivity.OLD, false)) {\n"
         "            startActivity(new Intent(this, se.lublin.mumla.DogskinActivity.class));\n            finish();\n        }\n    }\n"),
    ])
    # the list over the game in the old look: the floating mic button took its place
    patch(app / "src/main/java/se/lublin/mumla/service/MumlaConnectionNotification.java", [
        ("            builder.addAction(R.drawable.ic_action_channels,\n"
         "                    mService.getString(R.string.overlay), PendingIntent.getBroadcast(mService, 2,\n"
         "                            overlayIntent, FLAG_CANCEL_CURRENT | FLAG_IMMUTABLE));\n", ""),
    ])
    print("patch_mumla: DOGSKIN Voice ready in", root)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]).resolve())
