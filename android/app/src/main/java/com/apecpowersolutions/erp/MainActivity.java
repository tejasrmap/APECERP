package com.apecpowersolutions.erp;

import android.content.ComponentCallbacks2;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import androidx.appcompat.app.ActionBar;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "APEC_MainActivity";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        try {
            EdgeToEdge.enable(
                this,
                SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
                SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
            );
        } catch (Throwable t) {
            Log.w(TAG, "EdgeToEdge setup skipped safely", t);
        }

        registerPlugin(MinimizePlugin.class);
        registerPlugin(NativeTrackingPlugin.class);
        registerPlugin(BatteryOptPlugin.class);
        super.onCreate(savedInstanceState);

        // Enforce white system bar icons after BridgeActivity applies theme
        try {
            WindowInsetsControllerCompat insetsController =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (insetsController != null) {
                insetsController.setAppearanceLightStatusBars(false);
                insetsController.setAppearanceLightNavigationBars(false);
            }
        } catch (Throwable ignored) {}

        // Ensure Android ActionBar is never displayed over WebView content
        try {
            ActionBar actionBar = getSupportActionBar();
            if (actionBar != null) {
                actionBar.hide();
            }
        } catch (Throwable ignored) {}

        // Register WebView render-process crash recovery so OOM/GPU renderer kills on OxygenOS/Mali
        // recover gracefully instead of terminating the entire app with "APEC ERP keeps stopping".
        if (this.bridge != null) {
            try {
                WebView webView = this.bridge.getWebView();
                if (webView != null) {
                    webView.setOverScrollMode(android.view.View.OVER_SCROLL_NEVER);
                    webView.setScrollbarFadingEnabled(true);
                    webView.setScrollBarStyle(android.view.View.SCROLLBARS_INSIDE_OVERLAY);
                    webView.setHorizontalScrollBarEnabled(false);
                }
            } catch (Throwable ignored) {}

            this.bridge.addWebViewListener(new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                    boolean didCrash = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && detail != null && detail.didCrash();
                    Log.e(TAG, "WebView render process gone (didCrash=" + didCrash + "). Recovering activity cleanly.");
                    if (!isFinishing() && !isDestroyed()) {
                        runOnUiThread(() -> {
                            try {
                                recreate();
                            } catch (Throwable t) {
                                Log.e(TAG, "Activity recreate after WebView crash failed", t);
                            }
                        });
                    }
                    // Returning true prevents Android from killing the host application process
                    return true;
                }
            });
        }
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) {
            try {
                if (this.bridge != null && this.bridge.getWebView() != null) {
                    this.bridge.getWebView().clearCache(false);
                }
            } catch (Throwable ignored) {}
        }
    }
}
