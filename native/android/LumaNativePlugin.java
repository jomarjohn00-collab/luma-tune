package com.lumatune.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.PowerManager;
import android.view.WindowManager;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkInfo;
import androidx.work.WorkManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.util.List;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/**
 * LUMA TUNE native helper (Capacitor local plugin).
 *  - download/pause/cancel/status/remove/storage: background downloads run as WorkManager jobs (DownloadWorker) with a
 *    foreground "data sync" notification, so they continue with the app minimised, the phone locked or the screen off,
 *    survive process death, wait for the network and retry with back-off. Files are verified before success is reported.
 *  - setPlaybackLock: partial wake lock + Wi-Fi lock while a song STREAMS, so the stream keeps flowing with the screen off.
 *    (The media notification / lock-screen controls / mediaPlayback foreground service come from @jofr/capacitor-media-session.)
 *  - v4.7 setPlaying: tells MainActivity a song is playing, so the WebView (and its Web Audio graph: karaoke, EQ, pitch) keeps
 *    running when the app is minimised or the screen is off. setSecure: FLAG_SECURE ("Disable screenshots" setting).
 */
@CapacitorPlugin(name = "LumaNative")
public class LumaNativePlugin extends Plugin {
    static volatile LumaNativePlugin instance;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    static volatile boolean playing = false;

    @Override
    public void load() { instance = this; }

    static void emit(String event, JSObject data, boolean retain) {
        LumaNativePlugin p = instance;
        if (p != null) p.notifyListeners(event, data, retain);
    }

    static String workName(String id) { return "luma-dl-" + id; }
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("luma_downloads", Context.MODE_PRIVATE); }
    static File musicDir(Context c) { File d = new File(c.getFilesDir(), "music"); if (!d.exists()) d.mkdirs(); return d; }
    static String safe(String id) { return id.replaceAll("[^A-Za-z0-9_-]", "_"); }

    @PluginMethod
    public void download(PluginCall call) {
        String id = call.getString("id"), url = call.getString("url");
        if (id == null || url == null || !url.startsWith("https://")) { call.reject("id and an https url are required"); return; }
        DownloadWorker.STOP.remove(id);
        prefs(getContext()).edit().remove(id).apply();
        Data input = new Data.Builder().putString("id", id).putString("url", url)
                .putString("title", call.getString("title", "")).putString("artist", call.getString("artist", "")).build();
        Constraints c = new Constraints.Builder()
                .setRequiredNetworkType(Boolean.TRUE.equals(call.getBoolean("wifiOnly", false)) ? NetworkType.UNMETERED : NetworkType.CONNECTED).build();
        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(DownloadWorker.class).setInputData(input).setConstraints(c)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS).addTag("luma-dl").build();
        WorkManager.getInstance(getContext()).enqueueUniqueWork(workName(id), ExistingWorkPolicy.KEEP, req);
        JSObject r = new JSObject(); r.put("id", id); r.put("queued", true); call.resolve(r);
    }

    @PluginMethod
    public void pause(PluginCall call) {
        String id = call.getString("id"); if (id == null) { call.reject("id required"); return; }
        DownloadWorker.STOP.put(id, "pause");
        WorkManager.getInstance(getContext()).cancelUniqueWork(workName(id));
        call.resolve();
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        String id = call.getString("id"); if (id == null) { call.reject("id required"); return; }
        DownloadWorker.STOP.put(id, "cancel");
        WorkManager.getInstance(getContext()).cancelUniqueWork(workName(id));
        new File(musicDir(getContext()), safe(id) + ".part").delete();
        prefs(getContext()).edit().remove(id).apply();
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        String id = call.getString("id"); if (id == null) { call.reject("id required"); return; }
        JSObject r = new JSObject(); r.put("id", id); r.put("state", "NONE");
        try {
            String done = prefs(getContext()).getString(id, null);
            if (done != null) {
                JSONObject o = new JSONObject(done);
                if ("done".equals(o.optString("st")) && new File(o.optString("path")).exists()) {
                    r.put("state", "SUCCEEDED"); r.put("path", o.optString("path")); r.put("size", o.optLong("size")); r.put("mime", o.optString("mime")); r.put("kind", o.optString("kind"));
                    call.resolve(r); return;
                }
                if ("failed".equals(o.optString("st"))) { r.put("state", "FAILED"); r.put("error", o.optString("error")); }
            }
            List<WorkInfo> l = WorkManager.getInstance(getContext()).getWorkInfosForUniqueWork(workName(id)).get();
            if (l != null && !l.isEmpty()) {
                WorkInfo w = l.get(l.size() - 1);
                r.put("state", w.getState().name());
                r.put("got", w.getProgress().getLong("got", 0)); r.put("total", w.getProgress().getLong("total", 0));
                if (w.getState() == WorkInfo.State.FAILED) r.put("error", w.getOutputData().getString("error"));
            }
            File part = new File(musicDir(getContext()), safe(id) + ".part");
            if (part.exists()) r.put("partial", part.length());
        } catch (Exception e) { r.put("error", String.valueOf(e.getMessage())); }
        call.resolve(r);
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String path = call.getString("path"); boolean ok = false;
        try {
            File f = new File(path == null ? "" : path);
            if (f.getCanonicalPath().startsWith(musicDir(getContext()).getCanonicalPath() + File.separator)) ok = f.delete();
        } catch (Exception ignored) { }
        JSObject r = new JSObject(); r.put("removed", ok); call.resolve(r);
    }

    @PluginMethod
    public void storage(PluginCall call) {
        long bytes = 0; int files = 0; File[] l = musicDir(getContext()).listFiles();
        if (l != null) for (File f : l) if (f.isFile() && !f.getName().endsWith(".part")) { bytes += f.length(); files++; }
        JSObject r = new JSObject(); r.put("bytes", bytes); r.put("files", files); call.resolve(r);
    }

    @PluginMethod
    public void requestNotifications(PluginCall call) {
        String perm = "android.permission.POST_NOTIFICATIONS";
        if (Build.VERSION.SDK_INT >= 33 && getActivity() != null && ContextCompat.checkSelfPermission(getContext(), perm) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(getActivity(), new String[] { perm }, 7301);
        }
        call.resolve();
    }

    @SuppressWarnings("deprecation")
    @PluginMethod
    public void setPlaybackLock(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        try {
            if (on) {
                if (wakeLock == null) {
                    PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "LumaTune:playback");
                    wakeLock.setReferenceCounted(false);
                }
                if (!wakeLock.isHeld()) wakeLock.acquire(4 * 60 * 60 * 1000L);
                if (wifiLock == null) {
                    WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                    if (wm != null) { wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "LumaTune:stream"); wifiLock.setReferenceCounted(false); }
                }
                if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire();
            } else {
                if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
                if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
            }
        } catch (Exception ignored) { }
        JSObject r = new JSObject(); r.put("on", on); call.resolve(r);
    }

    @PluginMethod
    public void setPlaying(PluginCall call) {
        playing = Boolean.TRUE.equals(call.getBoolean("on", false));
        JSObject r = new JSObject(); r.put("on", playing); call.resolve(r);
    }

    @PluginMethod
    public void setSecure(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        if (getActivity() == null) { call.reject("no activity"); return; }
        getActivity().runOnUiThread(() -> {
            try {
                if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            } catch (Exception ignored) { }
        });
        JSObject r = new JSObject(); r.put("on", on); call.resolve(r);
    }

    @Override
    protected void handleOnDestroy() {
        try { if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); if (wifiLock != null && wifiLock.isHeld()) wifiLock.release(); } catch (Exception ignored) { }
        if (instance == this) instance = null;
    }
}
