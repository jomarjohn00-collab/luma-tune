package com.lumatune.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.ServiceInfo;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.work.Data;
import androidx.work.ForegroundInfo;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import com.getcapacitor.JSObject;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONObject;

/**
 * One background download (LUMA TUNE v4.6). Runs as a WorkManager job with a foreground notification (type dataSync).
 *  - resumes a partial file with an HTTP Range request (pause, network loss, retry, process death)
 *  - real progress (bytes / total) reported to the app and to WorkManager
 *  - verification before success: complete length (Content-Length), not a text/JSON/HTML page, and a real audio signature
 *    (ID3 / MPEG frame, fLaC, OggS, RIFF-WAVE, MP4 ftyp, WebM). Anything else is reported as a failure, never as done.
 */
public class DownloadWorker extends Worker {
    static final String CHANNEL = "luma_downloads";
    static final ConcurrentHashMap<String, String> STOP = new ConcurrentHashMap<>();

    public DownloadWorker(@NonNull Context context, @NonNull WorkerParameters params) { super(context, params); }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        String id = getInputData().getString("id"), url = getInputData().getString("url");
        String title = getInputData().getString("title"); if (title == null || title.isEmpty()) title = "LUMA TUNE";
        if (id == null || url == null) return Result.failure();
        String base = LumaNativePlugin.safe(id);
        File dir = LumaNativePlugin.musicDir(ctx), part = new File(dir, base + ".part");
        int notifId = 41000 + (base.hashCode() & 0x7fff);
        try { setForegroundAsync(foreground(notifId, title, 0, 0)).get(); } catch (Exception ignored) { /* background start not allowed: keep going as a normal job */ }

        HttpURLConnection con = null; long got = part.exists() ? part.length() : 0, total = 0;
        try {
            con = (HttpURLConnection) new URL(url).openConnection();
            con.setInstanceFollowRedirects(true); con.setConnectTimeout(15000); con.setReadTimeout(30000);
            con.setRequestProperty("User-Agent", "LumaTune/4.6.0 (Android; +https://github.com/jomarjohn00-collab/luma-tune)"); con.setRequestProperty("Accept-Encoding", "identity");
            if (got > 0) con.setRequestProperty("Range", "bytes=" + got + "-");
            int code = con.getResponseCode();
            boolean append;
            if (code == 206) { append = true; total = got + Math.max(0, len(con)); }
            else if (code == 200) { append = false; got = 0; total = Math.max(0, len(con)); }
            else if (code == 416 && got > 0) { append = true; total = got; }
            else if (code == 429 || code >= 500) return retryOrFail(id, "The provider's server had a problem (HTTP " + code + ")");
            else return fail(id, code == 401 || code == 403 ? "The provider does not allow this download (HTTP " + code + ")"
                    : code == 404 || code == 410 ? "The provider removed this song (HTTP " + code + ")" : "HTTP " + code);
            String ct = con.getContentType();
            if (code != 416 && ct != null && (ct.startsWith("text/") || ct.contains("json") || ct.contains("xml"))) { part.delete(); return fail(id, "The provider sent a file that is not audio"); }

            if (code != 416) {
                byte[] buf = new byte[64 * 1024]; long lastEmit = 0, lastNotify = 0;
                try (InputStream in = con.getInputStream(); OutputStream out = new FileOutputStream(part, append)) {
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        if (isStopped()) break;
                        out.write(buf, 0, n); got += n;
                        long now = System.currentTimeMillis();
                        if (now - lastEmit > 500) {
                            lastEmit = now;
                            setProgressAsync(new Data.Builder().putLong("got", got).putLong("total", total).build());
                            JSObject p = new JSObject(); p.put("id", id); p.put("got", got); p.put("total", total);
                            LumaNativePlugin.emit("downloadProgress", p, false);
                        }
                        if (now - lastNotify > 1500) { lastNotify = now; notifyProgress(notifId, title, got, total); }
                    }
                }
            }
            if (isStopped()) { stopped(id, part); return Result.failure(); }
            if (total > 0 && part.length() != total) return retryOrFail(id, "The download stopped before the file was complete");
            String kind = sniff(part);
            if (kind == null || part.length() < 10000) { part.delete(); return fail(id, "The provider sent a file that is not audio"); }
            File out = new File(dir, base + "." + kind);
            if (out.exists()) out.delete();
            if (!part.renameTo(out)) return fail(id, "Could not save the file on this device");
            String mime = mime(kind);
            JSONObject rec = new JSONObject(); rec.put("st", "done"); rec.put("path", out.getAbsolutePath()); rec.put("size", out.length()); rec.put("mime", mime); rec.put("kind", kind);
            LumaNativePlugin.prefs(ctx).edit().putString(id, rec.toString()).apply();
            JSObject d = new JSObject(); d.put("id", id); d.put("path", out.getAbsolutePath()); d.put("size", out.length()); d.put("mime", mime); d.put("kind", kind);
            LumaNativePlugin.emit("downloadDone", d, true);
            return Result.success(new Data.Builder().putString("path", out.getAbsolutePath()).putLong("size", out.length()).putString("mime", mime).build());
        } catch (IOException e) {
            if (isStopped()) { stopped(id, part); return Result.failure(); }
            if (e instanceof java.io.FileNotFoundException && !String.valueOf(e.getMessage()).startsWith("http")) return fail(id, "Not enough storage space on this device");
            return retryOrFail(id, "The connection dropped during the download");
        } catch (Exception e) {
            return fail(id, "Download failed: " + e.getMessage());
        } finally {
            if (con != null) con.disconnect();
        }
    }

    // Content-Length as a long (HttpURLConnection.getContentLengthLong needs API 24; the app supports older Android).
    static long len(HttpURLConnection c) { try { String v = c.getHeaderField("Content-Length"); return v == null ? -1 : Long.parseLong(v.trim()); } catch (Exception e) { return -1; } }

    private void stopped(String id, File part) {
        if ("cancel".equals(STOP.get(id))) part.delete(); // paused downloads keep their partial file for Range resume
    }

    private Result retryOrFail(String id, String msg) {
        if (getRunAttemptCount() < 4) {
            JSObject r = new JSObject(); r.put("id", id); r.put("error", msg); r.put("attempt", getRunAttemptCount() + 1);
            LumaNativePlugin.emit("downloadRetry", r, false);
            return Result.retry();
        }
        return fail(id, msg);
    }

    private Result fail(String id, String msg) {
        try { JSONObject rec = new JSONObject(); rec.put("st", "failed"); rec.put("error", msg); LumaNativePlugin.prefs(getApplicationContext()).edit().putString(id, rec.toString()).apply(); } catch (Exception ignored) { }
        JSObject r = new JSObject(); r.put("id", id); r.put("error", msg);
        LumaNativePlugin.emit("downloadFailed", r, true);
        return Result.failure(new Data.Builder().putString("error", msg).build());
    }

    static String sniff(File f) {
        byte[] b = new byte[12]; int n;
        try (InputStream in = new FileInputStream(f)) { n = in.read(b); } catch (IOException e) { return null; }
        if (n < 4) return null;
        if (b[0] == 'I' && b[1] == 'D' && b[2] == '3') return "mp3";
        if ((b[0] & 0xFF) == 0xFF && (b[1] & 0xE0) == 0xE0) return "mp3";
        if (b[0] == 'f' && b[1] == 'L' && b[2] == 'a' && b[3] == 'C') return "flac";
        if (b[0] == 'O' && b[1] == 'g' && b[2] == 'g' && b[3] == 'S') return "ogg";
        if (n >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'A' && b[10] == 'V' && b[11] == 'E') return "wav";
        if (n >= 8 && b[4] == 'f' && b[5] == 't' && b[6] == 'y' && b[7] == 'p') return "m4a";
        if ((b[0] & 0xFF) == 0x1A && (b[1] & 0xFF) == 0x45 && (b[2] & 0xFF) == 0xDF && (b[3] & 0xFF) == 0xA3) return "webm";
        return null;
    }

    static String mime(String kind) {
        switch (kind) {
            case "flac": return "audio/flac";
            case "ogg": return "audio/ogg";
            case "wav": return "audio/wav";
            case "m4a": return "audio/mp4";
            case "webm": return "audio/webm";
            default: return "audio/mpeg";
        }
    }

    private android.app.Notification build(String title, long got, long total) {
        Context ctx = getApplicationContext();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && nm.getNotificationChannel(CHANNEL) == null) nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Downloads", NotificationManager.IMPORTANCE_LOW));
        }
        int pct = total > 0 ? (int) Math.min(100, got * 100 / total) : 0;
        return new NotificationCompat.Builder(ctx, CHANNEL).setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle(title).setContentText(total > 0 ? pct + "% · LUMA TUNE" : "Downloading · LUMA TUNE")
                .setProgress(100, pct, total <= 0).setOngoing(true).setOnlyAlertOnce(true).setSilent(true)
                .setPriority(NotificationCompat.PRIORITY_LOW).build();
    }

    private ForegroundInfo foreground(int notifId, String title, long got, long total) {
        if (Build.VERSION.SDK_INT >= 29) return new ForegroundInfo(notifId, build(title, got, total), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        return new ForegroundInfo(notifId, build(title, got, total));
    }

    private void notifyProgress(int notifId, String title, long got, long total) {
        try { setForegroundAsync(foreground(notifId, title, got, total)); } catch (Exception ignored) { }
    }
}
