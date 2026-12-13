package com.poornapragnya.watchtracker;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Wakes up when a new image lands in the gallery (and every few hours as a backup), uploads new
 * screenshots to the Watch Tracker server, and shows a notification for every movie it added.
 * If the server can't be reached (away from home Wi-Fi), nothing is lost: the next run retries.
 */
public class ScanJob extends JobService {
    static final int JOB_TRIGGER = 1;
    static final int JOB_PERIODIC = 2;
    private static final String CHANNEL = "finds";
    private static final long FIRST_RUN_WINDOW_SECONDS = 30L * 24 * 3600; // first scan: last 30 days

    static void schedule(Context c) {
        JobScheduler js = c.getSystemService(JobScheduler.class);
        ComponentName cn = new ComponentName(c, ScanJob.class);
        js.schedule(new JobInfo.Builder(JOB_TRIGGER, cn)
                .addTriggerContentUri(new JobInfo.TriggerContentUri(
                        MediaStore.Images.Media.EXTERNAL_CONTENT_URI, JobInfo.TriggerContentUri.FLAG_NOTIFY_FOR_DESCENDANTS))
                .setTriggerContentUpdateDelay(3000)
                .setTriggerContentMaxDelay(15000)
                .build());
        if (js.getPendingJob(JOB_PERIODIC) == null) {
            js.schedule(new JobInfo.Builder(JOB_PERIODIC, cn)
                    .setPeriodic(3 * 3600 * 1000L)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)
                    .setPersisted(true)
                    .build());
        }
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            boolean retry = false;
            try {
                retry = !scan(this);
                if (params.getJobId() == JOB_PERIODIC) {
                    checkReleases(this);
                    Updater.checkAndNotify(this);
                }
            } catch (Throwable t) {
                retry = true;
            } finally {
                if (params.getJobId() == JOB_TRIGGER) schedule(this); // content triggers are one-shot
                jobFinished(params, retry && params.getJobId() == JOB_PERIODIC);
            }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }

    /** Optional UI hook so the open app can show scan progress. */
    interface Progress {
        void update(int done, int total, int added);
    }

    static volatile Progress progress;

    private static void report(int done, int total, int added) {
        Progress p = progress;
        if (p != null) p.update(done, total, added);
    }

    /** Returns false when the server was unreachable (so the caller can retry later). */
    static synchronized boolean scan(Context c) throws Exception {
        long last = Prefs.lastId(c);
        String sel;
        String[] args;
        if (last < 0) {
            long since = System.currentTimeMillis() / 1000 - FIRST_RUN_WINDOW_SECONDS;
            sel = MediaStore.Images.Media.DATE_ADDED + " > ?";
            args = new String[] {String.valueOf(since)};
        } else {
            sel = MediaStore.Images.Media._ID + " > ?";
            args = new String[] {String.valueOf(last)};
        }
        String[] proj = {MediaStore.Images.Media._ID, MediaStore.Images.Media.RELATIVE_PATH, MediaStore.Images.Media.DISPLAY_NAME};
        List<long[]> todo = new ArrayList<>();
        long maxSeen = last;
        try (Cursor cur = c.getContentResolver().query(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, proj, sel, args,
                MediaStore.Images.Media._ID + " ASC")) {
            if (cur == null) return true;
            while (cur.moveToNext()) {
                long id = cur.getLong(0);
                String rel = cur.getString(1) == null ? "" : cur.getString(1).toLowerCase();
                String name = cur.getString(2) == null ? "" : cur.getString(2).toLowerCase();
                if (rel.contains("screenshot") || name.startsWith("screenshot")) todo.add(new long[] {id});
                if (id > maxSeen) maxSeen = id;
            }
        }
        int done = 0, addedCount = 0;
        report(0, todo.size(), 0);
        for (long[] row : todo) {
            long id = row[0];
            JSONObject res;
            try {
                res = upload(c, ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id));
            } catch (java.io.IOException e) {
                // Server unreachable: remember progress so far, retry the rest later.
                if (id - 1 > Prefs.lastId(c)) Prefs.setLastId(c, id - 1);
                return false;
            }
            Prefs.setLastId(c, id);
            if (res != null) {
                JSONArray added = res.optJSONArray("added");
                if (added != null) addedCount += added.length();
                notifyAdded(c, added);
            }
            report(++done, todo.size(), addedCount);
        }
        if (maxSeen > Prefs.lastId(c)) Prefs.setLastId(c, maxSeen);
        return true;
    }

    private static JSONObject upload(Context c, Uri uri) throws Exception {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        try (InputStream in = c.getContentResolver().openInputStream(uri)) {
            BitmapFactory.decodeStream(in, null, o);
        }
        int sample = 1;
        while (Math.max(o.outWidth, o.outHeight) / sample > 2400) sample *= 2;
        o = new BitmapFactory.Options();
        o.inSampleSize = sample;
        Bitmap bmp;
        try (InputStream in = c.getContentResolver().openInputStream(uri)) {
            bmp = BitmapFactory.decodeStream(in, null, o);
        }
        if (bmp == null) return null;
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, 90, bytes);
        bmp.recycle();
        JSONObject body = new JSONObject();
        body.put("image", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));

        HttpURLConnection http = (HttpURLConnection) new URL(Prefs.server(c) + "/api/snap").openConnection();
        http.setConnectTimeout(8000);
        http.setReadTimeout(120000);
        http.setRequestMethod("POST");
        http.setDoOutput(true);
        http.setRequestProperty("content-type", "application/json");
        try (OutputStream out = http.getOutputStream()) {
            out.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }
        int code = http.getResponseCode();
        if (code >= 500) throw new java.io.IOException("server " + code);
        if (code != 200) return null; // bad image etc.: skip it
        try (InputStream in = http.getInputStream()) {
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            int n;
            while ((n = in.read(b)) > 0) buf.write(b, 0, n);
            return new JSONObject(buf.toString("UTF-8"));
        } finally {
            http.disconnect();
        }
    }

    /** Notifies once per new season / franchise movie that came out in the last 2 weeks. */
    static void checkReleases(Context c) {
        try {
            HttpURLConnection http = (HttpURLConnection) new URL(Prefs.server(c) + "/api/upcoming").openConnection();
            http.setConnectTimeout(8000);
            http.setReadTimeout(30000);
            String body;
            try (InputStream in = http.getInputStream()) {
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] b = new byte[8192];
                int n;
                while ((n = in.read(b)) > 0) buf.write(b, 0, n);
                body = buf.toString("UTF-8");
            } finally {
                http.disconnect();
            }
            JSONArray items = new JSONObject(body).optJSONArray("items");
            if (items == null) return;
            java.util.Set<String> done = new java.util.HashSet<>(Prefs.get(c).getStringSet("notified", new java.util.HashSet<>()));
            boolean first = !Prefs.get(c).contains("notified");
            String cutoff = new java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(new java.util.Date(System.currentTimeMillis() - 14L * 86400000L));
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel("releases", "New releases", NotificationManager.IMPORTANCE_DEFAULT));
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.getJSONObject(i);
                String key = it.optString("key");
                if (!it.optBoolean("released") || it.optString("date").compareTo(cutoff) < 0 || done.contains(key)) continue;
                done.add(key);
                if (first) continue; // first run: just remember what's already out, don't spam
                Intent open = new Intent(c, MainActivity.class).putExtra("hash", "#/discover/new");
                PendingIntent pi = PendingIntent.getActivity(c, key.hashCode(), open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
                nm.notify(key.hashCode(), new Notification.Builder(c, "releases")
                        .setSmallIcon(android.R.drawable.ic_media_play)
                        .setContentTitle("Out now: " + it.optString("title"))
                        .setContentText(it.optString("what"))
                        .setContentIntent(pi)
                        .setAutoCancel(true)
                        .build());
            }
            Prefs.get(c).edit().putStringSet("notified", done).apply();
        } catch (Exception ignored) {
            // not on home Wi-Fi: try again next time
        }
    }

    private static void notifyAdded(Context c, JSONArray added) {
        if (added == null || added.length() == 0) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Added from screenshots", NotificationManager.IMPORTANCE_DEFAULT));
        StringBuilder names = new StringBuilder();
        for (int i = 0; i < added.length(); i++) {
            JSONObject t = added.optJSONObject(i);
            if (t == null) continue;
            if (names.length() > 0) names.append(", ");
            names.append(t.optString("title"));
            if (t.has("year") && !t.isNull("year")) names.append(" (").append(t.optInt("year")).append(')');
        }
        Intent open = new Intent(c, MainActivity.class).putExtra("hash", "#/collections");
        PendingIntent pi = PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(c, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_menu_add)
                .setContentTitle("Added to your watchlist")
                .setContentText(names.toString())
                .setStyle(new Notification.BigTextStyle().bigText(names.toString()))
                .setContentIntent(pi)
                .setAutoCancel(true)
                .build();
        nm.notify((int) (System.currentTimeMillis() & 0xfffffff), n);
    }
}
