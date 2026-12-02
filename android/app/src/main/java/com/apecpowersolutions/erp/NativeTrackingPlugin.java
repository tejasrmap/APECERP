package com.apecpowersolutions.erp;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "NativeTracking",
    permissions = {
        @Permission(
            strings = {
                Manifest.permission.ACCESS_COARSE_LOCATION,
                Manifest.permission.ACCESS_FINE_LOCATION
            },
            alias = "location"
        )
    }
)
public class NativeTrackingPlugin extends Plugin {
    private static final String TAG = "APEC_NativeTracking";

    @PluginMethod
    public void requestLocationPermission(PluginCall call) {
        if (getPermissionState("location") == PermissionState.GRANTED) {
            JSObject res = new JSObject();
            res.put("granted", true);
            call.resolve(res);
            return;
        }
        requestPermissionForAlias("location", call, "locationPermsCallback");
    }

    @PermissionCallback
    private void locationPermsCallback(PluginCall call) {
        boolean granted = getPermissionState("location") == PermissionState.GRANTED;
        JSObject res = new JSObject();
        res.put("granted", granted);
        call.resolve(res);
    }

    @PluginMethod
    public void startTracking(PluginCall call) {
        try {
            String employeeId = call.getString("employeeId");
            String userName = call.getString("userName");
            String userEmail = call.getString("userEmail");
            String authUid = call.getString("authUid");
            String apiKey = call.getString("apiKey");
            String idToken = call.getString("idToken");
            String refreshToken = call.getString("refreshToken");
            String projectId = call.getString("projectId");

            if (employeeId == null || projectId == null) {
                call.reject("Failed: employeeId and projectId are required parameters.");
                return;
            }

            Context ctx = getContext();
            boolean hasFine = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            boolean hasCoarse = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            if (!hasFine && !hasCoarse) {
                Log.w(TAG, "Location permission not granted yet; skipping native foreground service start to prevent crash.");
                call.reject("Location permission required before starting tracking service.");
                return;
            }

            SharedPreferences prefs = ctx.getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
            SharedPreferences.Editor editor = prefs.edit()
                .putString("employeeId", employeeId)
                .putString("userName", userName != null ? userName : "")
                .putString("userEmail", userEmail != null ? userEmail : "")
                .putString("apiKey", apiKey != null ? apiKey : "")
                .putString("projectId", projectId)
                .putLong("last_bg_update_time", 0);

            if (authUid != null && !authUid.trim().isEmpty()) {
                editor.putString("authUid", authUid.trim());
            }
            if (idToken != null && !idToken.trim().isEmpty()) {
                editor.putString("idToken", idToken)
                      .putLong("idTokenExpiry", System.currentTimeMillis() + (50 * 60 * 1000L));
            }
            if (refreshToken != null && !refreshToken.trim().isEmpty()) {
                editor.putString("refreshToken", refreshToken);
            }
            editor.commit(); // commit synchronously so LocationService reads active session immediately

            // Avoid Android 12+ ForegroundServiceStartNotAllowedException if called while backgrounded without bg permission
            boolean hasBgLocation = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
                ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
            boolean isActivityForeground = getActivity() != null && !getActivity().isFinishing();

            if (LocationService.isRunning()) {
                // Already running cleanly; startService refreshes notification/timers without background FGS violation
                Intent serviceIntent = new Intent(ctx, LocationService.class);
                ctx.startService(serviceIntent);
                Log.d(TAG, "Native LocationService refreshed for: " + employeeId);
                call.resolve();
                return;
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !hasBgLocation && !isActivityForeground) {
                Log.w(TAG, "Activity not foreground and missing background permission; deferring FGS start.");
                call.reject("App must be in foreground or have background location permission.");
                return;
            }

            Intent serviceIntent = new Intent(ctx, LocationService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(serviceIntent);
            } else {
                ctx.startService(serviceIntent);
            }
            Log.d(TAG, "Native LocationService started for: " + employeeId);
            call.resolve();
        } catch (Throwable t) {
            Log.e(TAG, "Failed to start LocationService safely", t);
            call.reject("Failed to start location tracking: " + t.getMessage());
        }
    }

    @PluginMethod
    public void stopTracking(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
        prefs.edit().clear().commit();

        try {
            Intent serviceIntent = new Intent(getContext(), LocationService.class);
            getContext().stopService(serviceIntent);
            Log.d(TAG, "Native LocationService stopped.");
            call.resolve();
        } catch (Exception e) {
            Log.e(TAG, "Failed to stop LocationService", e);
            call.reject("Failed to stop location tracking: " + e.getMessage());
        }
    }

    @PluginMethod
    public void getTrackingIntegrityStatus(PluginCall call) {
        try {
            Context ctx = getContext();
            LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);

            boolean gpsEnabled = false;
            boolean networkLocationEnabled = false;
            if (lm != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    gpsEnabled = lm.isLocationEnabled();
                } else {
                    gpsEnabled = lm.isProviderEnabled(LocationManager.GPS_PROVIDER);
                }
                networkLocationEnabled = lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
            }

            boolean fineLocation = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            boolean coarseLocation = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            boolean bgLocation = true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                bgLocation = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
            }

            String permStatus = "REVOKED";
            if (fineLocation && bgLocation) {
                permStatus = "BACKGROUND";
            } else if (fineLocation) {
                permStatus = "FINE";
            } else if (coarseLocation) {
                permStatus = "COARSE";
            }

            SharedPreferences prefs = ctx.getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
            String empId = prefs.getString("employeeId", null);
            boolean isTrackingActive = empId != null && LocationService.isRunning();
            long lastLocationTime = prefs.getLong("last_bg_update_time", 0);
            long lastHeartbeatTime = prefs.getLong("last_heartbeat_time", 0);

            int batteryLevel = -1;
            BatteryManager bm = (BatteryManager) ctx.getSystemService(Context.BATTERY_SERVICE);
            if (bm != null) {
                batteryLevel = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
            }

            JSObject ret = new JSObject();
            ret.put("gpsEnabled", gpsEnabled);
            ret.put("networkLocationEnabled", networkLocationEnabled);
            ret.put("permissionStatus", permStatus);
            ret.put("isTrackingActive", isTrackingActive);
            ret.put("serviceRunning", LocationService.isRunning());
            ret.put("hasSessionConfig", empId != null);
            ret.put("batteryLevel", batteryLevel);
            ret.put("lastLocationTime", lastLocationTime);
            ret.put("lastHeartbeatTime", lastHeartbeatTime);

            call.resolve(ret);
        } catch (Exception e) {
            Log.e(TAG, "Error checking tracking integrity status", e);
            call.reject("Error retrieving tracking integrity status: " + e.getMessage());
        }
    }

    @PluginMethod
    public void openLocationSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            Log.e(TAG, "Failed to open location settings", e);
            call.reject("Failed to open location settings: " + e.getMessage());
        }
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            Uri uri = Uri.fromParts("package", getContext().getPackageName(), null);
            intent.setData(uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            Log.e(TAG, "Failed to open app settings", e);
            call.reject("Failed to open app settings: " + e.getMessage());
        }
    }
}
