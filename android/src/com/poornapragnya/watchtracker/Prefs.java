package com.poornapragnya.watchtracker;

import android.content.Context;
import android.content.SharedPreferences;

/** Small settings store: server address and how far the screenshot scan has got. */
final class Prefs {
    static final String DEFAULT_SERVER = "http://192.168.93.146:3000";

    private Prefs() {}

    static SharedPreferences get(Context c) {
        return c.getSharedPreferences("wt", Context.MODE_PRIVATE);
    }

    static String server(Context c) {
        String s = get(c).getString("server", DEFAULT_SERVER).trim();
        while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
        return s;
    }

    static void setServer(Context c, String url) {
        get(c).edit().putString("server", url.trim()).apply();
    }

    /** Highest MediaStore image id already handled; -1 = never scanned. */
    static long lastId(Context c) {
        return get(c).getLong("lastId", -1);
    }

    static void setLastId(Context c, long id) {
        get(c).edit().putLong("lastId", id).apply();
    }
}
