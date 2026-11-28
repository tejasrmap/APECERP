package com.apecpowersolutions.erp;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.appcompat.app.ActionBar;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        EdgeToEdge.enable(this);
        registerPlugin(MinimizePlugin.class);
        registerPlugin(NativeTrackingPlugin.class);
        registerPlugin(BatteryOptPlugin.class);
        super.onCreate(savedInstanceState);
        
        // Ensure Android ActionBar is never displayed over WebView content
        ActionBar actionBar = getSupportActionBar();
        if (actionBar != null) {
            actionBar.hide();
        }
        
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    }
}
