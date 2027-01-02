/*
 * DOGSKIN Voice - the sound settings: what I hear, its tone, my microphone, the voice changer.
 * GPL-3.0 (part of DOGSKIN Voice, based on Mumla).
 */
package se.lublin.mumla;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;

import androidx.appcompat.app.ActionBar;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.Fragment;
import androidx.preference.PreferenceManager;

/** The window around DogskinSoundView. One class for each row of the settings, they only differ in the page shown first. */
public class DogskinSoundPage extends Fragment implements DogskinSoundView.Host {
    private DogskinSoundView mView;

    public static class Hear extends DogskinSoundPage {
    }

    public static class Tone extends DogskinSoundPage {
        @Override
        int first() {
            return DogskinSoundView.TONE;
        }
    }

    public static class Mic extends DogskinSoundPage {
        @Override
        int first() {
            return DogskinSoundView.MIC;
        }
    }

    public static class Change extends DogskinSoundPage {
        @Override
        int first() {
            return DogskinSoundView.CHANGE;
        }
    }

    int first() {
        return DogskinSoundView.HEAR;
    }

    @Override
    public View onCreateView(LayoutInflater inflater, ViewGroup container, Bundle state) {
        int page = state == null ? first() : state.getInt("ds_page", first());
        mView = new DogskinSoundView(requireContext(), PreferenceManager.getDefaultSharedPreferences(requireContext()), this, page);
        return mView;
    }

    @Override
    public void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (mView != null) state.putInt("ds_page", mView.page());
    }

    @Override
    public void onResume() {
        super.onResume();
        if (mView != null) {
            title(mView.title());
            mView.resume();
        }
    }

    @Override
    public void onPause() {
        if (mView != null) mView.pause();
        super.onPause();
    }

    @Override
    public void onDestroyView() {
        mView = null;
        super.onDestroyView();
    }

    @Override
    public void title(String text) {
        if (!(getActivity() instanceof AppCompatActivity)) return;
        ActionBar bar = ((AppCompatActivity) getActivity()).getSupportActionBar();
        if (bar != null) bar.setTitle(text);
    }

    @Override
    @SuppressWarnings("deprecation")
    public boolean microphoneAllowed() {
        if (ContextCompat.checkSelfPermission(requireContext(), Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) return true;
        requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 77);
        return false;
    }

    @Override
    public void askMicButton() {
        if (getActivity() != null) DogskinPrefs.askMicButton(getActivity(), true);
    }
}
