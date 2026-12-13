package com.poornapragnya.watchtracker;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.provider.Settings;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Self-update from the home server: GET /api/app says which APK version the server has. If it's
 * newer than this one, show a notification; tapping it downloads the APK and hands it to Android's
 * installer (one "Install" tap). Nothing leaves the home network.
 */
final class Updater {
    static final String EXTRA_UPDATE = "update";
    private static final String CHANNEL = "updates";

    private Updater() {}

    static int myVersion(Context c) {
        try {
            PackageInfo p = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            return (int) p.getLongVersionCode();
        } catch (Exception e) {
            return 0;
        }
    }

    /** {versionCode, versionName} on the server, or null when unreachable / nothing published. */
    static JSONObject latest(Context c) {
        try {
            HttpURLConnection http = (HttpURLConnection) new URL(Prefs.server(c) + "/api/app").openConnection();
            http.setConnectTimeout(6000);
            http.setReadTimeout(15000);
            try (InputStream in = http.getInputStream()) {
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] b = new byte[4096];
                int n;
                while ((n = in.read(b)) > 0) buf.write(b, 0, n);
                JSONObject j = new JSONObject(buf.toString("UTF-8"));
                return j.optInt("versionCode", 0) > 0 ? j : null;
            } finally {
                http.disconnect();
            }
        } catch (Exception e) {
            return null;
        }
    }

    /** Background check: notify once per new version. Returns the newer version or null. */
    static JSONObject checkAndNotify(Context c) {
        JSONObject l = latest(c);
        if (l == null || l.optInt("versionCode") <= myVersion(c)) return null;
        int code = l.optInt("versionCode");
        if (Prefs.get(c).getInt("notifiedVersion", 0) == code) return l;
        Prefs.get(c).edit().putInt("notifiedVersion", code).apply();
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT));
        Intent open = new Intent(c, MainActivity.class).putExtra(EXTRA_UPDATE, true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pi = PendingIntent.getActivity(c, 7001, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        nm.notify(7001, new Notification.Builder(c, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle("Watch Tracker update available")
                .setContentText("Version " + l.optString("versionName") + " · tap to install")
                .setContentIntent(pi)
                .setAutoCancel(true)
                .build());
        return l;
    }

    /** Foreground: ask, then download + install. `quiet` = say nothing if already up to date. */
    static void offer(Activity a, boolean quiet) {
        new Thread(() -> {
            JSONObject l = latest(a);
            a.runOnUiThread(() -> {
                if (a.isFinishing()) return;
                if (l == null || l.optInt("versionCode") <= myVersion(a)) {
                    if (!quiet) Toast.makeText(a, l == null ? "Can't reach the server" : "You're on the latest version", Toast.LENGTH_SHORT).show();
                    return;
                }
                new AlertDialog.Builder(a)
                        .setTitle("Update Watch Tracker?")
                        .setMessage("Version " + l.optString("versionName") + " is ready on your home server.")
                        .setPositiveButton("Update", (d, w) -> install(a))
                        .setNegativeButton("Later", null)
                        .show();
            });
        }).start();
    }

    static void install(Activity a) {
        // Android needs a one-time "allow installs from this app" switch.
        if (!a.getPackageManager().canRequestPackageInstalls()) {
            Toast.makeText(a, "Allow Watch Tracker to install updates, then come back", Toast.LENGTH_LONG).show();
            a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + a.getPackageName())));
            return;
        }
        Toast.makeText(a, "Downloading update…", Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            try {
                PackageInstaller pi = a.getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(a.getPackageName());
                int id = pi.createSession(params);
                try (PackageInstaller.Session s = pi.openSession(id)) {
                    HttpURLConnection http = (HttpURLConnection) new URL(Prefs.server(a) + "/WatchTracker.apk").openConnection();
                    http.setConnectTimeout(8000);
                    http.setReadTimeout(60000);
                    try (InputStream in = http.getInputStream(); OutputStream out = s.openWrite("WatchTracker.apk", 0, -1)) {
                        byte[] b = new byte[65536];
                        int n;
                        while ((n = in.read(b)) > 0) out.write(b, 0, n);
                        s.fsync(out);
                    } finally {
                        http.disconnect();
                    }
                    Intent done = new Intent(a, InstallReceiver.class);
                    PendingIntent cb = PendingIntent.getBroadcast(a, id, done, PendingIntent.FLAG_MUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
                    s.commit(cb.getIntentSender());
                }
            } catch (Exception e) {
                a.runOnUiThread(() -> Toast.makeText(a, "Update failed: " + e.getMessage(), Toast.LENGTH_LONG).show());
            }
        }).start();
    }
}
