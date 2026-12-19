package com.apecpowersolutions.erp;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Log;

/**
 * ServiceRestartReceiver
 * 
 * Receives broadcasts to restart the LocationService when it is killed by Android.
 * Triggered by:
 *   1. BOOT_COMPLETED - after phone restarts
 *   2. MY_PACKAGE_REPLACED - after app update
 *   3. Custom "APEC_RESTART_SERVICE" - fired by AlarmManager heartbeat in LocationService
 */
public class ServiceRestartReceiver extends BroadcastReceiver {
    private static final String TAG = "APEC_RestartReceiver";

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        Log.d(TAG, "Received broadcast: " + action);

        // Only restart if tracking was previously active (user had punched in)
        SharedPreferences prefs = context.getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
        String employeeId = prefs.getString("employeeId", null);

        if (!LocationService.isSessionActive(prefs)) {
            Log.d(TAG, "No active tracking session - skipping service restart.");
            LocationService.cancelRestartAlarms(context);
            return;
        }

        // If LocationService is already running, reschedule the next watchdog alarm and nudge any Doze-paused tick
        if (LocationService.isRunning()) {
            Log.d(TAG, "LocationService already running - keeping watchdog alarm armed.");
            LocationService.notifyWatchdogTick(context);
            return;
        }

        // Validate location permissions prior to restarting foreground service
        boolean hasFine = androidx.core.content.ContextCompat.checkSelfPermission(
            context, android.Manifest.permission.ACCESS_FINE_LOCATION
        ) == android.content.pm.PackageManager.PERMISSION_GRANTED;
        boolean hasCoarse = androidx.core.content.ContextCompat.checkSelfPermission(
            context, android.Manifest.permission.ACCESS_COARSE_LOCATION
        ) == android.content.pm.PackageManager.PERMISSION_GRANTED;
        if (!hasFine && !hasCoarse) {
            Log.w(TAG, "Location permission missing on broadcast receive. Not restarting service.");
            return;
        }

        // On Android 12+ (API 31+), starting a location foreground service from a background
        // broadcast receiver without ACCESS_BACKGROUND_LOCATION throws ForegroundServiceStartNotAllowedException
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S) {
            boolean hasBg = androidx.core.content.ContextCompat.checkSelfPermission(
                context, android.Manifest.permission.ACCESS_BACKGROUND_LOCATION
            ) == android.content.pm.PackageManager.PERMISSION_GRANTED;
            if (!hasBg) {
                Log.w(TAG, "Background location permission not granted on Android 12+; skipping background FGS restart to prevent crash.");
                return;
            }
        }

        Log.d(TAG, "Active tracking session found for: " + employeeId + " - restarting LocationService.");

        try {
            Intent serviceIntent = new Intent(context, LocationService.class);
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                context.startForegroundService(serviceIntent);
            } else {
                context.startService(serviceIntent);
            }
            Log.d(TAG, "LocationService restarted successfully.");
        } catch (Throwable t) {
            // Catch ForegroundServiceStartNotAllowedException / SecurityException / IllegalStateException safely
            Log.e(TAG, "Failed to restart LocationService safely from background", t);
        }
    }
}
