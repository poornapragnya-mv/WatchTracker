package com.poornapragnya.watchtracker;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;

/** Shows the Watch Tracker web app full screen and switches on the screenshot watcher. */
public class MainActivity extends Activity {
    private WebView web;
    private boolean errorShown;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().setStatusBarColor(Color.parseColor("#0F1115"));
        getWindow().setNavigationBarColor(Color.parseColor("#0F1115"));
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0F1115"));
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setSupportZoom(false);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame() && !errorShown) {
                    errorShown = true;
                    askServer("Can't reach the server. Are you on home Wi-Fi? Server address:");
                }
            }
        });
        load(getIntent());
        askPermissions();
        ScanJob.schedule(this);
        new Thread(() -> {
            try {
                ScanJob.scan(this);
            } catch (Throwable ignored) {
            }
            ScanJob.checkReleases(this);
        }).start();
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        load(i);
    }

    private void load(Intent i) {
        String hash = i != null && i.getStringExtra("hash") != null ? i.getStringExtra("hash") : "";
        errorShown = false;
        web.loadUrl(Prefs.server(this) + "/" + hash);
    }

    private void askPermissions() {
        List<String> need = new ArrayList<>();
        String img = Build.VERSION.SDK_INT >= 33 ? Manifest.permission.READ_MEDIA_IMAGES : Manifest.permission.READ_EXTERNAL_STORAGE;
        if (checkSelfPermission(img) != PackageManager.PERMISSION_GRANTED) need.add(img);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            need.add(Manifest.permission.POST_NOTIFICATIONS);
        if (!need.isEmpty()) requestPermissions(need.toArray(new String[0]), 1);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        ScanJob.schedule(this);
        new Thread(() -> {
            try {
                ScanJob.scan(this);
            } catch (Throwable ignored) {
            }
        }).start();
    }

    private void askServer(String msg) {
        EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(Prefs.server(this));
        new AlertDialog.Builder(this)
                .setTitle("Watch Tracker server")
                .setMessage(msg)
                .setView(input)
                .setPositiveButton("Save & retry", (d, w) -> {
                    Prefs.setServer(this, input.getText().toString());
                    load(null);
                })
                .setNegativeButton("Retry", (d, w) -> load(null))
                .show();
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) {
            web.goBack();
        } else {
            new AlertDialog.Builder(this)
                    .setTitle("Watch Tracker")
                    .setItems(new String[] {"Scan screenshots now", "Change server address", "Close app"}, (d, which) -> {
                        if (which == 0) {
                            Toast.makeText(this, "Scanning…", Toast.LENGTH_SHORT).show();
                            new Thread(() -> {
                                try {
                                    ScanJob.scan(this);
                                } catch (Throwable ignored) {
                                }
                            }).start();
                        } else if (which == 1) {
                            askServer("Server address (the phone at home):");
                        } else {
                            finish();
                        }
                    })
                    .show();
        }
    }
}
