package com.flightsimulator.flight;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.SigningInfo;
import android.net.Uri;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * The dev app only (app/build.gradle): installs the dev and test apps built on this computer, which it gives over
 * Wi-Fi (apps/tools/app-updates; web/src/platform/appUpdates.ts). Android asks the player before each.
 */
@CapacitorPlugin(name = "Updates")
public class UpdatesPlugin extends Plugin {
    private static final String BASE = "com.flightsimulator.flight.";
    private static final List<String> CHANNELS = Arrays.asList("dev", "test");
    private boolean busy;

    /** The build number of each of the two that is on the phone. */
    @PluginMethod
    public void installed(PluginCall call) {
        JSObject builds = new JSObject();
        for (String channel : CHANNELS) {
            try {
                builds.put(channel, getContext().getPackageManager().getPackageInfo(BASE + channel, 0).getLongVersionCode());
            } catch (PackageManager.NameNotFoundException e) {
                // not on this phone
            }
        }
        call.resolve(builds);
    }

    /** Downloads one of the two and opens Android's installer. Tells "progress" how much is here, 0 to 1. */
    @PluginMethod
    public void install(PluginCall call) {
        String channel = call.getString("channel"), url = call.getString("url");
        if (url == null || !CHANNELS.contains(channel)) {
            call.reject("channel and url are needed");
            return;
        }
        synchronized (this) {
            if (busy) {
                call.reject("Another is on its way");
                return;
            }
            busy = true;
        }
        new Thread(() -> {
            try {
                File apk = new File(getContext().getCacheDir(), "update.apk");
                download(url, apk);
                check(apk, BASE + channel);
                Uri file = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                getActivity().startActivity(new Intent(Intent.ACTION_VIEW)
                    .setDataAndType(file, "application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                call.resolve();
            } catch (Exception e) {
                call.reject("Not installed: " + e.getMessage(), e);
            } finally {
                busy = false;
            }
        }).start();
    }

    private void download(String url, File to) throws IOException {
        HttpURLConnection from = (HttpURLConnection) new URL(url).openConnection();
        from.setConnectTimeout(10000);
        from.setReadTimeout(20000);
        try {
            if (from.getResponseCode() != 200) throw new IOException("the computer answered " + from.getResponseCode());
            long all = from.getContentLengthLong(), here = 0, told = 0;
            try (InputStream in = from.getInputStream(); OutputStream out = new FileOutputStream(to)) {
                byte[] part = new byte[1 << 16];
                for (int n = in.read(part); n >= 0; n = in.read(part)) {
                    out.write(part, 0, n);
                    here += n;
                    if (all > 0 && here - told > all / 50) {
                        told = here;
                        notifyListeners("progress", new JSObject().put("part", (double) here / all));
                    }
                }
            }
            if (all > 0 && here != all) throw new IOException("the download stopped");
        } finally {
            from.disconnect();
        }
    }

    /** The download is not encrypted: only the app asked for, signed with this one's own key, goes on to the installer. */
    private void check(File apk, String name) throws Exception {
        PackageManager packages = getContext().getPackageManager();
        PackageInfo got = packages.getPackageArchiveInfo(apk.getPath(), PackageManager.GET_SIGNING_CERTIFICATES);
        if (got == null || !name.equals(got.packageName)) throw new IOException("it is not " + name);
        Set<Object> own = signers(packages.getPackageInfo(getContext().getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES));
        if (own.isEmpty() || !own.equals(signers(got))) throw new IOException("it is signed with another key");
    }

    private static Set<Object> signers(PackageInfo app) {
        SigningInfo by = app.signingInfo;
        return by == null ? Collections.emptySet() : new HashSet<>(Arrays.asList(by.getApkContentsSigners()));
    }
}
