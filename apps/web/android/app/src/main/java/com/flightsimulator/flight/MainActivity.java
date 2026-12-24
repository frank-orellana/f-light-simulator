package com.flightsimulator.flight;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ScreenTurnPlugin.class); // the game's own plugins, before the bridge starts
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this); // under the system bars: the page keeps clear of them (env(safe-area-inset-*))
    }
}
