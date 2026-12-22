package com.lumatune.app;

import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

// LUMA TUNE v4.7: registers the local LumaNative plugin (background downloads, playback locks, screenshots setting) and keeps
// the WebView running while a song plays with the app minimised or the screen off, so the Web Audio graph (karaoke, EQ, pitch,
// crossfade, gapless, next-song logic) keeps working in the background. Copied over the generated Capacitor MainActivity by
// scripts/android-native.mjs.
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LumaNativePlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onPause() {
        super.onPause();
        keepAliveWhilePlaying();
    }

    @Override
    public void onStop() {
        super.onStop();
        keepAliveWhilePlaying();
    }

    private void keepAliveWhilePlaying() {
        try {
            if (!LumaNativePlugin.playing || getBridge() == null) return;
            WebView w = getBridge().getWebView();
            if (w != null) { w.onResume(); w.resumeTimers(); }
        } catch (Exception ignored) { }
    }
}
