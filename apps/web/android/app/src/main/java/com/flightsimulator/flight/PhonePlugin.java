package com.flightsimulator.flight;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Environment;
import android.os.PowerManager;
import android.provider.MediaStore;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** What a page in a WebView cannot do itself (apps/web/src/platform/androidApp.ts). */
@CapacitorPlugin(name = "Phone")
public class PhonePlugin extends Plugin {
    /** Puts a text file in the phone's Downloads: a WebView ignores a link that downloads. */
    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name"), text = call.getString("text");
        if (name == null || text == null) {
            call.reject("name and text are needed");
            return;
        }
        ContentResolver files = getContext().getContentResolver();
        ContentValues about = new ContentValues();
        about.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        about.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
        about.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        Uri file = null;
        try {
            file = files.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, about);
            if (file == null) throw new IOException("Downloads gives no place for it");
            try (OutputStream out = files.openOutputStream(file)) {
                if (out == null) throw new IOException("Downloads does not open it");
                out.write(text.getBytes(StandardCharsets.UTF_8));
            }
            call.resolve();
        } catch (IOException | RuntimeException e) {
            if (file != null) files.delete(file, null, null);
            call.reject("Not saved: " + e.getMessage(), e);
        }
    }

    /**
     * The battery's temperature, degrees Celsius, and how near the phone is to slowing itself down for heat
     * (1: it does), where it says. Android tells an app no other temperature, the chip's either.
     */
    @PluginMethod
    public void heat(PluginCall call) {
        JSObject heat = new JSObject();
        Intent battery = getContext().registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        int tenths = battery == null ? Integer.MIN_VALUE : battery.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Integer.MIN_VALUE);
        if (tenths != Integer.MIN_VALUE) heat.put("battery", tenths / 10.0);
        PowerManager power = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        float near = power.getThermalHeadroom(0); // no number: not known here, or asked more than once a second
        if (!Float.isNaN(near)) heat.put("near", (double) near);
        call.resolve(heat);
    }
}
