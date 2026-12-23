package com.flightsimulator.flight;

import android.content.pm.ActivityInfo;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The game's Rotate button in the app (apps/web/src/ui/fullscreen.ts): the window turns to
 * landscape or portrait, either way up by the sensor, whatever the phone's rotation lock says.
 * The browser's screen.orientation.lock does nothing in a WebView.
 */
@CapacitorPlugin(name = "ScreenTurn")
public class ScreenTurnPlugin extends Plugin {
    @PluginMethod
    public void turn(PluginCall call) {
        int orientation = "portrait".equals(call.getString("to"))
            ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
            : ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE;
        getActivity().runOnUiThread(() -> {
            getActivity().setRequestedOrientation(orientation);
            call.resolve();
        });
    }
}
