package com.poornapragnya.watchtracker;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;

/** Shows the Watch Tracker web app full screen and switches on the screenshot watcher. */
public class MainActivity extends Activity {
    private WebView web;
    private boolean errorShown;
    private LinearLayout pill;
    private ProgressBar spinner;
    private TextView pillText;
    private final Handler ui = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().setStatusBarColor(Color.parseColor("#0F1115"));
        getWindow().setNavigationBarColor(Color.parseColor("#0F1115"));
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0F1115"));
        FrameLayout root = new FrameLayout(this);
        root.addView(web);
        root.addView(buildPill());
        setContentView(root);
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
            scanWithUi(false);
            ScanJob.checkReleases(this);
            Updater.checkAndNotify(this);
        }).start();
        if (getIntent() != null && getIntent().getBooleanExtra(Updater.EXTRA_UPDATE, false)) Updater.install(this);
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (i != null && i.getBooleanExtra(Updater.EXTRA_UPDATE, false)) {
            Updater.install(this);
            return;
        }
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
        new Thread(() -> scanWithUi(false)).start();
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    /** Small floating pill with a spinner, shown while screenshots are being checked. */
    private View buildPill() {
        pill = new LinearLayout(this);
        pill.setOrientation(LinearLayout.HORIZONTAL);
        pill.setGravity(Gravity.CENTER_VERTICAL);
        pill.setPadding(dp(14), dp(8), dp(16), dp(8));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#E61B1F27"));
        bg.setCornerRadius(dp(22));
        bg.setStroke(dp(1), Color.parseColor("#33FFFFFF"));
        pill.setBackground(bg);
        pill.setElevation(dp(6));
        spinner = new ProgressBar(this, null, android.R.attr.progressBarStyleSmall);
        spinner.setIndeterminate(true);
        pill.addView(spinner, new LinearLayout.LayoutParams(dp(20), dp(20)));
        pillText = new TextView(this);
        pillText.setTextColor(Color.WHITE);
        pillText.setTextSize(13);
        LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(-2, -2);
        tp.leftMargin = dp(10);
        pill.addView(pillText, tp);
        pill.setVisibility(View.GONE);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        lp.topMargin = dp(64);
        pill.setLayoutParams(lp);
        return pill;
    }

    private void showPill(String text, boolean spinning) {
        ui.removeCallbacksAndMessages(null);
        pillText.setText(text);
        spinner.setVisibility(spinning ? View.VISIBLE : View.GONE);
        if (pill.getVisibility() != View.VISIBLE) {
            pill.setAlpha(0f);
            pill.setVisibility(View.VISIBLE);
            pill.animate().alpha(1f).setDuration(200).start();
        }
    }

    private void hidePillLater(long ms) {
        ui.postDelayed(() -> pill.animate().alpha(0f).setDuration(300).withEndAction(() -> pill.setVisibility(View.GONE)).start(), ms);
    }

    /** Runs a scan with the progress pill. "manual" also shows the result when nothing was new. */
    private void scanWithUi(boolean manual) {
        final int[] last = {0, 0, 0};
        long started = System.currentTimeMillis();
        runOnUiThread(() -> showPill("Checking screenshots…", true));
        ScanJob.progress = (done, total, added) -> {
            last[0] = done;
            last[1] = total;
            last[2] = added;
            runOnUiThread(() -> showPill(total == 0 ? "Checking screenshots…" : "Checking screenshots " + done + "/" + total, true));
        };
        boolean ok;
        try {
            ok = ScanJob.scan(this);
        } catch (Throwable t) {
            ok = false;
        } finally {
            ScanJob.progress = null;
        }
        // Keep the spinner up long enough to be noticed, even when there was nothing to check.
        long left = 1500 - (System.currentTimeMillis() - started);
        if (left > 0) {
            try {
                Thread.sleep(left);
            } catch (InterruptedException ignored) {
            }
        }
        final boolean fine = ok;
        runOnUiThread(() -> {
            String msg;
            if (!fine) msg = "Couldn't reach the server, will retry later";
            else if (last[2] > 0) msg = "Added " + last[2] + (last[2] == 1 ? " title" : " titles") + " from screenshots";
            else if (last[1] > 0) msg = "Checked " + last[1] + " screenshots, nothing new";
            else msg = "No new screenshots";
            showPill(msg, false);
            hidePillLater(fine && last[1] == 0 && !manual ? 1200 : 2500);
        });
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
        web.evaluateJavascript("(window.wtBack && window.wtBack()) ? 1 : 0", v -> {
            if (!"1".equals(v)) nativeBack();
        });
    }

    private void nativeBack() {
        if (web.canGoBack()) {
            web.goBack();
        } else {
            new AlertDialog.Builder(this)
                    .setTitle("Watch Tracker")
                    .setItems(new String[] {"Scan screenshots now", "Check for app update", "Change server address", "Close app"}, (d, which) -> {
                        if (which == 0) {
                            new Thread(() -> scanWithUi(true)).start();
                        } else if (which == 1) {
                            Updater.offer(this, false);
                        } else if (which == 2) {
                            askServer("Server address (the phone at home):");
                        } else {
                            finish();
                        }
                    })
                    .show();
        }
    }
}
