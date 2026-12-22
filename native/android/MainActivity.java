package com.lumatune.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

// LUMA TUNE v4.6: registers the local LumaNative plugin (background downloads + playback locks).
// Copied over the generated Capacitor MainActivity by scripts/android-native.mjs.
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LumaNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
