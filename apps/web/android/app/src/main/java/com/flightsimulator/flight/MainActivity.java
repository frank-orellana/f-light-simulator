package com.flightsimulator.flight;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.view.Display;
import android.view.Gravity;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.ImageView;
import androidx.activity.EdgeToEdge;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ScreenTurnPlugin.class); // the game's own plugins, before the bridge starts
        registerPlugin(PhonePlugin.class);
        registerPlugin(SessionPlugin.class);
        registerUpdates();
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this); // under the system bars: the page keeps clear of them (env(safe-area-inset-*))
        // In full screen (ui/fullscreen.ts) a swipe from the edge shows them for a moment, not for good.
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView())
            .setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        askForFastestScreen();
        askForLocalNetwork();
        if (bridge != null) coverUntilPageShows();
    }

    /** The dev app's own (app/src/dev); the others are built without it. */
    private void registerUpdates() {
        try {
            registerPlugin(Class.forName("com.flightsimulator.flight.UpdatesPlugin").asSubclass(Plugin.class));
        } catch (ClassNotFoundException e) {
            // not the dev app
        }
    }

    /**
     * The dev app's maps and API are on a computer of the home network, which Android 17 closes to apps that are not
     * allowed it: what is asked of it then never answers. The other apps need nothing there, and do not ask.
     */
    private void askForLocalNetwork() {
        String permission = Manifest.permission.ACCESS_LOCAL_NETWORK;
        if (Build.VERSION.SDK_INT < 37 || !getPackageName().endsWith(".dev")
            || checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) return;
        registerForActivityResult(new ActivityResultContracts.RequestPermission(), (allowed) -> {
            if (allowed && bridge != null) bridge.reload(); // what the page asked for before got no answer
        }).launch(permission);
    }

    /** 120 Hz where the screen has it (Frank, 2026-12-26): left alone, a phone may keep a game's page at 60. */
    private void askForFastestScreen() {
        Display screen = getDisplay();
        if (screen == null) return;
        Display.Mode now = screen.getMode(), best = now;
        for (Display.Mode mode : screen.getSupportedModes()) {
            boolean same = mode.getPhysicalWidth() == now.getPhysicalWidth() && mode.getPhysicalHeight() == now.getPhysicalHeight();
            if (same && mode.getRefreshRate() > best.getRefreshRate()) best = mode;
        }
        WindowManager.LayoutParams window = getWindow().getAttributes();
        window.preferredDisplayModeId = best.getModeId();
        getWindow().setAttributes(window);
    }

    /** The opening screen's picture stays over the page until it shows: its web view can take seconds to start. */
    private void coverUntilPageShows() {
        FrameLayout cover = new FrameLayout(this);
        cover.setBackgroundColor(getColor(R.color.opening));
        ImageView icon = new ImageView(this);
        icon.setImageResource(R.mipmap.ic_launcher_foreground);
        int size = Math.round(288 * getResources().getDisplayMetrics().density); // Android's own size for it
        cover.addView(icon, new FrameLayout.LayoutParams(size, size, Gravity.CENTER));
        addContentView(cover, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        Runnable uncover = () -> {
            if (cover.getParent() instanceof ViewGroup parent) parent.removeView(cover);
        };
        bridge.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageCommitVisible(WebView view, String url) {
                uncover.run();
            }
        });
        cover.postDelayed(uncover, 10000); // a page that never shows: its error may
    }
}
