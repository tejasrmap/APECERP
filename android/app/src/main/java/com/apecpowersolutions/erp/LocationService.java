package com.apecpowersolutions.erp;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.util.Base64;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;
import com.google.android.gms.tasks.OnSuccessListener;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

public class LocationService extends Service {
    private static final String TAG = "APEC_LocationService";
    private static final String CHANNEL_ID = "APEC_LOCATION_SERVICE_CHANNEL";
    private static final int NOTIFICATION_ID = 8472;

    // AlarmManager restart heartbeat - every 90 seconds
    private static final long ALARM_INTERVAL_MS = 90_000L;
    public static final String ACTION_RESTART = "com.apecpowersolutions.erp.APEC_RESTART_SERVICE";

    // Tracking Heartbeat Interval: every 60 seconds
    private static final long HEARTBEAT_INTERVAL_MS = 60_000L;

    // In-memory token cache to prevent flooding Google Token endpoint on every tick
    private static volatile String cachedIdToken = null;
    private static volatile long cachedIdTokenExpiry = 0;

    // Track active running state so broadcast watchdogs never double-start from background
    private static volatile boolean isServiceRunning = false;
    private static volatile LocationService activeInstance = null;

    public static boolean isRunning() {
        return isServiceRunning;
    }

    public static void notifyWatchdogTick(Context ctx) {
        if (ctx == null) return;
        SharedPreferences prefs = ctx.getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
        if (!isServiceRunning || !isSessionActive(prefs)) {
            cancelRestartAlarms(ctx);
            return;
        }
        boolean hasBgLocation = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || hasBgLocation) {
            scheduleRestartAlarmForContext(ctx);
        }

        LocationService inst = activeInstance;
        if (inst != null) {
            long lastHb = prefs.getLong("last_heartbeat_time", 0);
            if (System.currentTimeMillis() - lastHb >= 75_000L) {
                Log.d(TAG, "Watchdog alarm nudging Doze-paused heartbeat/location fix.");
                inst.mainHandler.post(() -> {
                    SharedPreferences latestPrefs = inst.getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
                    if (isServiceRunning && isSessionActive(latestPrefs)) {
                        inst.sendHeartbeatToFirestore();
                        inst.ensureActiveLocationFix();
                    }
                });
            }
        }
    }

    public static boolean isSessionActive(SharedPreferences prefs) {
        if (prefs == null) return false;
        String empId = prefs.getString("employeeId", null);
        return prefs.getBoolean("is_tracking_active", true) && empId != null && !empId.trim().isEmpty();
    }

    public static void cancelRestartAlarms(Context ctx) {
        if (ctx == null) return;
        AlarmManager alarmManager = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) return;

        Intent restartIntent = new Intent(ctx, ServiceRestartReceiver.class);
        restartIntent.setAction(ACTION_RESTART);
        restartIntent.setPackage(ctx.getPackageName());
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getBroadcast(ctx, 9001, restartIntent, flags);
        alarmManager.cancel(pendingIntent);
        pendingIntent.cancel();

        Intent taskRemovedIntent = new Intent(ctx.getApplicationContext(), ServiceRestartReceiver.class);
        taskRemovedIntent.setAction(ACTION_RESTART);
        taskRemovedIntent.setPackage(ctx.getPackageName());
        int trFlags = PendingIntent.FLAG_ONE_SHOT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            trFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent trPendingIntent = PendingIntent.getBroadcast(
            ctx.getApplicationContext(), 9002, taskRemovedIntent, trFlags
        );
        alarmManager.cancel(trPendingIntent);
        trPendingIntent.cancel();

        Log.d(TAG, "All watchdog alarms cancelled.");
    }

    public static void forceStop(Context ctx) {
        isServiceRunning = false;
        activeInstance = null;
        if (ctx == null) return;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
            prefs.edit().clear().putBoolean("is_tracking_active", false).commit();
        } catch (Exception ignored) {}
        try {
            cancelRestartAlarms(ctx);
        } catch (Exception ignored) {}
        try {
            NotificationManager manager = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.cancel(NOTIFICATION_ID);
            }
        } catch (Exception ignored) {}
        try {
            ctx.stopService(new Intent(ctx, LocationService.class));
        } catch (Exception ignored) {}
    }

    private FusedLocationProviderClient fusedLocationClient;
    private LocationCallback locationCallback;
    private HandlerThread serviceHandlerThread;
    private android.os.PowerManager.WakeLock wakeLock;
    private LocationManager androidLocationManager;
    private LocationListener androidLocationListener;
    private BroadcastReceiver gpsStateReceiver;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Handler heartbeatHandler = new Handler(Looper.getMainLooper());
    private final java.util.concurrent.ExecutorService networkExecutor = java.util.concurrent.Executors.newSingleThreadExecutor();

    private void executeNetworkTask(Runnable task) {
        if (task == null || networkExecutor.isShutdown() || networkExecutor.isTerminated()) {
            return;
        }
        try {
            networkExecutor.execute(task);
        } catch (java.util.concurrent.RejectedExecutionException e) {
            Log.w(TAG, "Network task skipped: executor shutting down.");
        }
    }

    private final Runnable heartbeatRunnable = new Runnable() {
        @Override
        public void run() {
            SharedPreferences prefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
            if (!isServiceRunning || !isSessionActive(prefs)) {
                Log.d(TAG, "Heartbeat skipped: tracking session inactive.");
                return;
            }
            try {
                sendHeartbeatToFirestore();
                ensureActiveLocationFix();
            } catch (Throwable t) {
                Log.e(TAG, "Unexpected error in heartbeat tick", t);
            } finally {
                if (isServiceRunning && isSessionActive(prefs)) {
                    heartbeatHandler.postDelayed(this, HEARTBEAT_INTERVAL_MS);
                }
            }
        }
    };

    /**
     * Active background location watchdog: if OS/Doze paused periodic LocationCallbacks
     * for > 70 seconds, actively poll FusedLocation / LocationManager inside the heartbeat tick.
     */
    private void ensureActiveLocationFix() {
        try {
            SharedPreferences prefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
            if (!isServiceRunning || !isSessionActive(prefs)) return;
            long lastUpdate = prefs.getLong("last_bg_update_time", 0);
            if (System.currentTimeMillis() - lastUpdate < 70_000L) {
                return;
            }

            boolean hasFine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            boolean hasCoarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            if (!hasFine && !hasCoarse) return;

            if (fusedLocationClient != null) {
                fusedLocationClient.getCurrentLocation(Priority.PRIORITY_BALANCED_POWER_ACCURACY, null)
                    .addOnSuccessListener(new OnSuccessListener<Location>() {
                        @Override
                        public void onSuccess(Location location) {
                            SharedPreferences latestPrefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
                            if (location != null && isServiceRunning && isSessionActive(latestPrefs)) {
                                Log.d(TAG, "Watchdog currentLocation fix: " + location.getLatitude() + ", " + location.getLongitude());
                                sendLocationToFirestore(location, false);
                            }
                        }
                    });
            }
        } catch (SecurityException se) {
            Log.w(TAG, "Watchdog location permission missing", se);
        } catch (Exception e) {
            Log.w(TAG, "Watchdog currentLocation skipped", e);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        fusedLocationClient = LocationServices.getFusedLocationProviderClient(this);

        // Initialize standard Android LocationManager and LocationListener
        androidLocationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        androidLocationListener = new LocationListener() {
            @Override
            public void onLocationChanged(Location location) {
                if (location != null) {
                    Log.d(TAG, "LocationManager callback: " + location.getLatitude() + ", " + location.getLongitude() + " (provider=" + location.getProvider() + ")");
                    sendLocationToFirestore(location, false);
                }
            }
            @Override
            public void onStatusChanged(String provider, int status, android.os.Bundle extras) {}
            @Override
            public void onProviderEnabled(String provider) {
                Log.d(TAG, "Location provider enabled: " + provider);
                checkGpsStateAndReport();
            }
            @Override
            public void onProviderDisabled(String provider) {
                Log.d(TAG, "Location provider disabled: " + provider);
                checkGpsStateAndReport();
            }
        };

        // Start a dedicated background-priority thread for location callbacks
        serviceHandlerThread = new HandlerThread("LocationServiceThread", android.os.Process.THREAD_PRIORITY_BACKGROUND);
        serviceHandlerThread.start();

        locationCallback = new LocationCallback() {
            @Override
            public void onLocationResult(LocationResult locationResult) {
                if (locationResult != null) {
                    Location location = locationResult.getLastLocation();
                    if (location != null) {
                        Log.d(TAG, "Location callback: " + location.getLatitude() + ", " + location.getLongitude());
                        sendLocationToFirestore(location, false);
                    }
                }
            }
        };

        // Register BroadcastReceiver safely for Android 14+ (targetSdk 36)
        gpsStateReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent != null && LocationManager.PROVIDERS_CHANGED_ACTION.equals(intent.getAction())) {
                    Log.d(TAG, "PROVIDERS_CHANGED_ACTION broadcast received");
                    checkGpsStateAndReport();
                }
            }
        };
        try {
            ContextCompat.registerReceiver(
                this,
                gpsStateReceiver,
                new IntentFilter(LocationManager.PROVIDERS_CHANGED_ACTION),
                ContextCompat.RECEIVER_NOT_EXPORTED
            );
        } catch (Exception e) {
            Log.e(TAG, "Failed to register GPS state receiver", e);
            gpsStateReceiver = null;
        }

        // Acquire PARTIAL_WAKE_LOCK so CPU stays awake when screen is off
        android.os.PowerManager powerManager = (android.os.PowerManager) getSystemService(Context.POWER_SERVICE);
        if (powerManager != null) {
            wakeLock = powerManager.newWakeLock(
                android.os.PowerManager.PARTIAL_WAKE_LOCK,
                "APEC::LocationTrackingWakeLock"
            );
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        createNotificationChannel();

        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("APEC Shift Tracking Active")
                .setContentText("Recording location for on-duty field operations.")
                .setSmallIcon(R.drawable.ic_stat_location)
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setOnlyAlertOnce(true)
                .build();

        boolean hasFineLocation = ContextCompat.checkSelfPermission(
            this, Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED;
        boolean hasCoarseLocation = ContextCompat.checkSelfPermission(
            this, Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED;

        // Immediately promote to foreground when permitted to satisfy Android 8+/12+/14+ startForegroundService contract
        boolean foregroundStarted = false;
        if (hasFineLocation || hasCoarseLocation) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
                } else {
                    startForeground(NOTIFICATION_ID, notification);
                }
                foregroundStarted = true;
            } catch (Throwable t) {
                Log.e(TAG, "Failed to enter foreground state safely", t);
                isServiceRunning = false;
                cancelRestartAlarm();
                stopSelf();
                return START_NOT_STICKY;
            }
        }

        SharedPreferences prefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
        if (!isSessionActive(prefs)) {
            Log.d(TAG, "onStartCommand: No active tracking session. Stopping service safely.");
            isServiceRunning = false;
            cancelRestartAlarm();
            if (foregroundStarted) {
                stopForeground(true);
            }
            stopSelf();
            return START_NOT_STICKY;
        }

        if (!hasFineLocation && !hasCoarseLocation) {
            Log.e(TAG, "Location permissions missing. Stopping LocationService safely.");
            isServiceRunning = false;
            recordInterruptionToFirestore("PERMISSION_REVOKED", "CRITICAL");
            cancelRestartAlarm();
            stopSelf();
            return START_NOT_STICKY;
        }

        isServiceRunning = true;
        activeInstance = this;

        // Acquire wake lock (12 hour timeout as absolute safety net)
        try {
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(12 * 60 * 60 * 1000L);
                Log.d(TAG, "WakeLock acquired.");
            }
        } catch (Exception e) {
            Log.w(TAG, "WakeLock acquire skipped", e);
        }

        // Only schedule restart alarm on pre-Android 12 or when background location is granted
        boolean hasBgLocation = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || hasBgLocation) {
            scheduleRestartAlarm();
        }

        // Immediately fetch last known location
        requestImmediateLocation();

        // Check current GPS state on start
        checkGpsStateAndReport();

        // Begin FusedLocation periodic updates
        startLocationUpdates();

        // Start independent tracking heartbeat timer (first tick at 5s, then every 60s)
        heartbeatHandler.removeCallbacks(heartbeatRunnable);
        heartbeatHandler.postDelayed(heartbeatRunnable, 5000L);

        return START_STICKY;
    }

    private void checkGpsStateAndReport() {
        boolean isGpsEnabled = false;
        if (androidLocationManager != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                isGpsEnabled = androidLocationManager.isLocationEnabled();
            } else {
                isGpsEnabled = androidLocationManager.isProviderEnabled(LocationManager.GPS_PROVIDER);
            }
        }

        SharedPreferences prefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
        boolean wasGpsDisabled = prefs.getBoolean("is_gps_disabled_reported", false);

        if (!isGpsEnabled && !wasGpsDisabled) {
            // GPS was just disabled!
            Log.w(TAG, "CRITICAL: Location Services disabled during active shift!");
            prefs.edit()
                .putBoolean("is_gps_disabled_reported", true)
                .putLong("gps_disabled_start_time", System.currentTimeMillis())
                .apply();

            updateNotification("⚠️ Location Services Disabled. Please enable GPS to resume tracking.");
            recordInterruptionToFirestore("GPS_DISABLED", "CRITICAL");
        } else if (isGpsEnabled && wasGpsDisabled) {
            // GPS was restored!
            Log.i(TAG, "Location Services restored. Resuming active tracking.");
            long startTime = prefs.getLong("gps_disabled_start_time", System.currentTimeMillis());
            long duration = Math.max(0, System.currentTimeMillis() - startTime);

            prefs.edit()
                .putBoolean("is_gps_disabled_reported", false)
                .remove("gps_disabled_start_time")
                .apply();

            updateNotification("APEC Shift Tracking Active");
            closeInterruptionInFirestore("GPS_DISABLED", duration);
            startLocationUpdates();
        }
    }

    private void scheduleRestartAlarm() {
        scheduleRestartAlarmForContext(this);
    }

    public static void scheduleRestartAlarmForContext(Context ctx) {
        if (ctx == null) return;
        SharedPreferences prefs = ctx.getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
        if (!isSessionActive(prefs)) {
            cancelRestartAlarms(ctx);
            return;
        }
        AlarmManager alarmManager = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) return;

        Intent restartIntent = new Intent(ctx, ServiceRestartReceiver.class);
        restartIntent.setAction(ACTION_RESTART);
        restartIntent.setPackage(ctx.getPackageName());

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getBroadcast(ctx, 9001, restartIntent, flags);

        long triggerAt = System.currentTimeMillis() + ALARM_INTERVAL_MS;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pendingIntent);
        } else {
            alarmManager.set(AlarmManager.RTC_WAKEUP, triggerAt, pendingIntent);
        }

        Log.d(TAG, "Restart alarm scheduled in " + (ALARM_INTERVAL_MS / 1000) + "s.");
    }

    private void cancelRestartAlarm() {
        cancelRestartAlarms(this);
    }

    private void requestImmediateLocation() {
        try {
            fusedLocationClient.getLastLocation()
                .addOnSuccessListener(new OnSuccessListener<Location>() {
                    @Override
                    public void onSuccess(Location location) {
                        SharedPreferences latestPrefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
                        if (location != null && isServiceRunning && isSessionActive(latestPrefs)) {
                            Log.d(TAG, "Immediate location: " + location.getLatitude() + ", " + location.getLongitude());
                            sendLocationToFirestore(location, true);
                        } else {
                            Log.d(TAG, "No cached last-known location available or tracking stopped.");
                        }
                    }
                });
        } catch (SecurityException e) {
            Log.e(TAG, "Permission missing for immediate location", e);
        }
    }

    private void startLocationUpdates() {
        if (serviceHandlerThread == null || !serviceHandlerThread.isAlive()) {
            serviceHandlerThread = new HandlerThread("LocationServiceThread", android.os.Process.THREAD_PRIORITY_BACKGROUND);
            serviceHandlerThread.start();
        }
        Looper bgLooper = serviceHandlerThread.getLooper();
        if (bgLooper == null) {
            Log.w(TAG, "HandlerThread looper unavailable; skipping location update registration.");
            return;
        }

        try {
            LocationRequest locationRequest = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 60_000L)
                    .setMinUpdateIntervalMillis(30_000L)
                    .setMinUpdateDistanceMeters(0)
                    .setMaxUpdateDelayMillis(65_000L)
                    .setWaitForAccurateLocation(false)
                    .build();

            fusedLocationClient.requestLocationUpdates(locationRequest, locationCallback, bgLooper);
            Log.d(TAG, "FusedLocation periodic updates started (every 60s).");
        } catch (SecurityException | IllegalStateException e) {
            Log.e(TAG, "Location permission/state issue for FusedLocation", e);
        }

        if (androidLocationManager != null) {
            try {
                if (androidLocationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                    androidLocationManager.requestLocationUpdates(
                        LocationManager.GPS_PROVIDER,
                        60_000L,
                        0f,
                        androidLocationListener,
                        bgLooper
                    );
                    Log.d(TAG, "LocationManager GPS periodic updates started.");
                }
            } catch (SecurityException | IllegalArgumentException e) {
                Log.e(TAG, "Failed to start LocationManager GPS updates", e);
            }
            try {
                if (androidLocationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                    androidLocationManager.requestLocationUpdates(
                        LocationManager.NETWORK_PROVIDER,
                        60_000L,
                        0f,
                        androidLocationListener,
                        bgLooper
                    );
                    Log.d(TAG, "LocationManager Network periodic updates started.");
                }
            } catch (SecurityException | IllegalArgumentException e) {
                Log.e(TAG, "Failed to start LocationManager Network updates", e);
            }
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        SharedPreferences prefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
        if (!isServiceRunning || !isSessionActive(prefs)) {
            cancelRestartAlarm();
            super.onTaskRemoved(rootIntent);
            return;
        }

        // On Android 12+, scheduling background startForegroundService via AlarmManager
        // without background location permission causes ForegroundServiceStartNotAllowedException.
        boolean hasBgLocation = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || hasBgLocation) {
            try {
                Log.d(TAG, "Task removed - scheduling alarm-based service restart watchdog.");
                Intent restartIntent = new Intent(getApplicationContext(), ServiceRestartReceiver.class);
                restartIntent.setAction(ACTION_RESTART);
                restartIntent.setPackage(getPackageName());

                int flags = PendingIntent.FLAG_ONE_SHOT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    flags |= PendingIntent.FLAG_IMMUTABLE;
                }
                PendingIntent pendingIntent = PendingIntent.getBroadcast(
                    getApplicationContext(), 9002, restartIntent, flags
                );

                AlarmManager alarmManager = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
                if (alarmManager != null) {
                    alarmManager.set(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + 5000, pendingIntent);
                }
            } catch (Exception e) {
                Log.w(TAG, "onTaskRemoved restart alarm skipped", e);
            }
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        isServiceRunning = false;
        activeInstance = null;
        super.onDestroy();
        heartbeatHandler.removeCallbacksAndMessages(null);
        mainHandler.removeCallbacksAndMessages(null);

        if (gpsStateReceiver != null) {
            try {
                unregisterReceiver(gpsStateReceiver);
            } catch (Exception ignored) {}
            gpsStateReceiver = null;
        }
        if (fusedLocationClient != null && locationCallback != null) {
            try {
                fusedLocationClient.removeLocationUpdates(locationCallback);
            } catch (Exception ignored) {}
        }
        if (androidLocationManager != null && androidLocationListener != null) {
            try {
                androidLocationManager.removeUpdates(androidLocationListener);
                Log.d(TAG, "LocationManager updates stopped.");
            } catch (Exception ignored) {}
        }
        if (serviceHandlerThread != null) {
            try {
                serviceHandlerThread.quitSafely();
            } catch (Exception ignored) {}
        }
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
                Log.d(TAG, "WakeLock released.");
            } catch (Exception ignored) {}
        }

        try {
            networkExecutor.shutdownNow();
        } catch (Exception ignored) {}

        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) {
            try {
                manager.cancel(NOTIFICATION_ID);
            } catch (Exception ignored) {}
        }

        SharedPreferences prefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
        boolean hasBgLocation = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (isSessionActive(prefs) && (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || hasBgLocation)) {
            scheduleRestartAlarm();
            Log.d(TAG, "LocationService destroyed unexpectedly - restart alarm rescheduled.");
        } else {
            cancelRestartAlarm();
            Log.d(TAG, "LocationService destroyed - alarms cancelled.");
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void updateNotification(String text) {
        try {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;

            Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
                    .setContentTitle("APEC Shift Tracking Active")
                    .setContentText(text)
                    .setSmallIcon(R.drawable.ic_stat_location)
                    .setOngoing(true)
                    .setPriority(NotificationCompat.PRIORITY_LOW)
                    .setCategory(NotificationCompat.CATEGORY_SERVICE)
                    .setOnlyAlertOnce(true)
                    .build();

            manager.notify(NOTIFICATION_ID, notification);
        } catch (Throwable t) {
            Log.w(TAG, "Notification update skipped safely", t);
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel serviceChannel = new NotificationChannel(
                    CHANNEL_ID,
                    "APEC Shift Location Service",
                    NotificationManager.IMPORTANCE_LOW
            );
            serviceChannel.setDescription("Keeps location tracking active during shift duty");
            serviceChannel.setShowBadge(false);
            serviceChannel.enableVibration(false);
            serviceChannel.setSound(null, null);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(serviceChannel);
            }
        }
    }

    private void sendLocationToFirestore(Location location, boolean bypassThrottle) {
        SharedPreferences prefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
        if (!isServiceRunning || !isSessionActive(prefs)) {
            Log.d(TAG, "Tracking session inactive - skipping Firestore write.");
            return;
        }
        final String empId = prefs.getString("employeeId", null);
        final String empName = prefs.getString("userName", null);
        final String empEmail = prefs.getString("userEmail", null);
        final String apiKey = prefs.getString("apiKey", null);
        final String refreshToken = prefs.getString("refreshToken", null);
        final String projectId = prefs.getString("projectId", null);

        if (empId == null || projectId == null) {
            Log.d(TAG, "Tracking config missing - skipping Firestore write.");
            return;
        }

        final double latitude = location.getLatitude();
        final double longitude = location.getLongitude();
        final float accuracy = location.getAccuracy();

        boolean mock = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            mock = location.isMock();
        } else {
            mock = location.isFromMockProvider();
        }
        final boolean isMock = mock;

        // Cache last valid location in SharedPreferences for diagnostics and interruption events
        prefs.edit()
            .putString("last_valid_lat", String.valueOf(latitude))
            .putString("last_valid_lng", String.valueOf(longitude))
            .putFloat("last_valid_accuracy", accuracy)
            .putLong("last_valid_loc_time", System.currentTimeMillis())
            .putBoolean("last_valid_is_mock", isMock)
            .apply();

        // A valid GPS coordinate proves Location Services are active: clear any stuck GPS_DISABLED state
        if (prefs.getBoolean("is_gps_disabled_reported", false) || prefs.getString("last_open_interruption_doc_id", null) != null) {
            long startTime = prefs.getLong("gps_disabled_start_time", System.currentTimeMillis());
            long duration = Math.max(0, System.currentTimeMillis() - startTime);
            prefs.edit()
                .putBoolean("is_gps_disabled_reported", false)
                .remove("gps_disabled_start_time")
                .apply();
            updateNotification("APEC Shift Tracking Active");
            closeInterruptionInFirestore("GPS_DISABLED", duration);
        }

        if (!bypassThrottle) {
            long now = System.currentTimeMillis();
            long lastUpdate = prefs.getLong("last_bg_update_time", 0);
            if (now - lastUpdate < 50_000L) {
                Log.d(TAG, "Throttled: < 50s since last update.");
                return;
            }
            prefs.edit().putLong("last_bg_update_time", now).apply();
        } else {
            prefs.edit().putLong("last_bg_update_time", System.currentTimeMillis()).apply();
        }

        executeNetworkTask(new Runnable() {
            @Override
            public void run() {
                SharedPreferences activePrefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
                if (!isServiceRunning || !isSessionActive(activePrefs)) {
                    Log.d(TAG, "Aborting telemetry POST: tracking stopped before dispatch.");
                    return;
                }
                HttpURLConnection conn = null;
                try {
                    String idToken = null;
                    if (apiKey != null) {
                        idToken = getOrRefreshIdToken(apiKey, refreshToken);
                    }
                    if (idToken == null || idToken.trim().isEmpty()) {
                        Log.w(TAG, "Missing Firebase ID token; queueing telemetry offline instead of unauthenticated POST.");
                        queueOfflineLocation(latitude, longitude, accuracy);
                        return;
                    }
                    String resolvedUid = resolveAuthenticatedUid(idToken, prefs);

                    URL url = new URL("https://firestore.googleapis.com/v1/projects/" + projectId + "/databases/(default)/documents/telemetry");
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("POST");
                    conn.setRequestProperty("Content-Type", "application/json");
                    conn.setRequestProperty("Authorization", "Bearer " + idToken);
                    conn.setDoOutput(true);
                    conn.setConnectTimeout(10000);
                    conn.setReadTimeout(10000);

                    SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
                    sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
                    Date nowDate = new Date();
                    String timestamp = sdf.format(nowDate);
                    SimpleDateFormat istDateFmt = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
                    istDateFmt.setTimeZone(TimeZone.getTimeZone("Asia/Kolkata"));
                    String istDate = istDateFmt.format(nowDate);

                    org.json.JSONObject fields = new org.json.JSONObject();
                    fields.put("employeeId", new org.json.JSONObject().put("stringValue", empId));
                    if (resolvedUid != null && !resolvedUid.isEmpty()) {
                        fields.put("authUid", new org.json.JSONObject().put("stringValue", resolvedUid));
                        fields.put("userId", new org.json.JSONObject().put("stringValue", resolvedUid));
                    }
                    fields.put("userName", new org.json.JSONObject().put("stringValue", empName != null ? empName : ""));
                    fields.put("userEmail", new org.json.JSONObject().put("stringValue", empEmail != null ? empEmail : ""));
                    fields.put("type", new org.json.JSONObject().put("stringValue", "telemetry"));
                    fields.put("date", new org.json.JSONObject().put("stringValue", istDate));
                    fields.put("photoUrl", new org.json.JSONObject().put("nullValue", org.json.JSONObject.NULL));

                    org.json.JSONObject locFields = new org.json.JSONObject();
                    locFields.put("latitude", new org.json.JSONObject().put("doubleValue", latitude));
                    locFields.put("longitude", new org.json.JSONObject().put("doubleValue", longitude));
                    locFields.put("accuracy", new org.json.JSONObject().put("doubleValue", accuracy));
                    locFields.put("address", new org.json.JSONObject().put("stringValue", "Background Telemetry (Foreground Service)"));
                    locFields.put("isMock", new org.json.JSONObject().put("booleanValue", isMock));

                    org.json.JSONObject locationMap = new org.json.JSONObject();
                    locationMap.put("mapValue", new org.json.JSONObject().put("fields", locFields));
                    fields.put("location", locationMap);

                    fields.put("timestamp", new org.json.JSONObject().put("timestampValue", timestamp));

                    org.json.JSONObject requestBody = new org.json.JSONObject();
                    requestBody.put("fields", fields);
                    String jsonBody = requestBody.toString();

                    byte[] postData = jsonBody.getBytes(StandardCharsets.UTF_8);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(postData);
                    }

                    int respCode = conn.getResponseCode();
                    if (respCode == 401 || respCode == 403) {
                        Log.w(TAG, "Telemetry token rejected (" + respCode + "); invalidating cache and retrying once.");
                        invalidateCachedIdToken();
                        String freshToken = getOrRefreshIdToken(apiKey, refreshToken);
                        if (freshToken != null) {
                            conn.disconnect();
                            conn = (HttpURLConnection) url.openConnection();
                            conn.setRequestMethod("POST");
                            conn.setRequestProperty("Content-Type", "application/json");
                            conn.setRequestProperty("Authorization", "Bearer " + freshToken);
                            conn.setDoOutput(true);
                            conn.setConnectTimeout(10000);
                            conn.setReadTimeout(10000);
                            try (OutputStream osRetry = conn.getOutputStream()) {
                                osRetry.write(postData);
                            }
                            respCode = conn.getResponseCode();
                        }
                    }

                    if (respCode == 200 || respCode == 201) {
                        Log.d(TAG, "Telemetry write OK: lat=" + latitude + ", lng=" + longitude);
                        SimpleDateFormat timeFormat = new SimpleDateFormat("hh:mm:ss a", Locale.getDefault());
                        final String formattedTime = timeFormat.format(new Date());
                        updateNotification("Last update sent: " + formattedTime);

                        sendOfflineQueue(projectId, apiKey, refreshToken, empId, empName, empEmail);
                    } else {
                        Log.e(TAG, "Telemetry write failed: HTTP " + respCode);
                        queueOfflineLocation(latitude, longitude, accuracy);
                    }
                } catch (final Exception e) {
                    Log.e(TAG, "Telemetry network error", e);
                    queueOfflineLocation(latitude, longitude, accuracy);
                } finally {
                    if (conn != null) {
                        try { conn.disconnect(); } catch (Exception ignored) {}
                    }
                }
            }
        });
    }

    /**
     * Send tracking heartbeat independently of GPS coordinate fixes
     */
    private void sendHeartbeatToFirestore() {
        SharedPreferences prefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
        if (!isServiceRunning || !isSessionActive(prefs)) return;
        final String empId = prefs.getString("employeeId", null);
        final String empName = prefs.getString("userName", null);
        final String empEmail = prefs.getString("userEmail", null);
        final String apiKey = prefs.getString("apiKey", null);
        final String refreshToken = prefs.getString("refreshToken", null);
        final String projectId = prefs.getString("projectId", null);

        if (empId == null || projectId == null) return;

        boolean isGpsEnabled = false;
        boolean isNetworkLocEnabled = false;
        try {
            if (androidLocationManager != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    isGpsEnabled = androidLocationManager.isLocationEnabled();
                } else {
                    isGpsEnabled = androidLocationManager.isProviderEnabled(LocationManager.GPS_PROVIDER);
                }
                isNetworkLocEnabled = androidLocationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
            }
        } catch (Throwable t) {
            Log.w(TAG, "LocationManager status check fallback", t);
        }

        boolean finePerm = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean bgPerm = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            bgPerm = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
        }

        String permStatus = "REVOKED";
        if (finePerm && bgPerm) permStatus = "BACKGROUND";
        else if (finePerm) permStatus = "FINE";
        else if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) permStatus = "COARSE";

        // Battery level (guarded against OEM/OS quirks)
        int battery = -1;
        try {
            BatteryManager bm = (BatteryManager) getSystemService(Context.BATTERY_SERVICE);
            if (bm != null) {
                battery = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
            }
        } catch (Throwable t) {
            Log.w(TAG, "BatteryManager read skipped", t);
        }

        // Network status (guarded against SecurityException / missing state)
        boolean online = true;
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    Network activeNet = cm.getActiveNetwork();
                    NetworkCapabilities caps = activeNet != null ? cm.getNetworkCapabilities(activeNet) : null;
                    online = caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
                } else {
                    NetworkInfo activeNetwork = cm.getActiveNetworkInfo();
                    online = activeNetwork != null && activeNetwork.isConnectedOrConnecting();
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "ConnectivityManager status check skipped safely", t);
            online = true;
        }

        final boolean fGpsEnabled = isGpsEnabled;
        final boolean fNetLocEnabled = isNetworkLocEnabled;
        final String fPermStatus = permStatus;
        final int fBattery = battery;
        final boolean fOnline = online;

        // Determine classified tracking status
        String trackingStatus = "ACTIVE";
        if (!fOnline) {
            trackingStatus = "DEVICE_OFFLINE";
        } else if ("REVOKED".equals(fPermStatus)) {
            trackingStatus = "PERMISSION_REVOKED";
        } else if (!fGpsEnabled) {
            trackingStatus = "GPS_DISABLED";
        }

        final String fTrackingStatus = trackingStatus;
        final String lastLat = prefs.getString("last_valid_lat", null);
        final String lastLng = prefs.getString("last_valid_lng", null);
        final long lastLocTime = prefs.getLong("last_valid_loc_time", 0);
        final boolean lastIsMock = prefs.getBoolean("last_valid_is_mock", false);

        // Auto-recover any stuck GPS_DISABLED state once hardware confirms Location Services are active
        if (fGpsEnabled && (prefs.getBoolean("is_gps_disabled_reported", false) || prefs.getString("last_open_interruption_doc_id", null) != null)) {
            long startTime = prefs.getLong("gps_disabled_start_time", System.currentTimeMillis());
            long duration = Math.max(0, System.currentTimeMillis() - startTime);
            prefs.edit()
                .putBoolean("is_gps_disabled_reported", false)
                .remove("gps_disabled_start_time")
                .apply();
            updateNotification("APEC Shift Tracking Active");
            closeInterruptionInFirestore("GPS_DISABLED", duration);
        }

        prefs.edit().putLong("last_heartbeat_time", System.currentTimeMillis()).apply();

        executeNetworkTask(new Runnable() {
            @Override
            public void run() {
                SharedPreferences activePrefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
                if (!isServiceRunning || !isSessionActive(activePrefs)) {
                    Log.d(TAG, "Aborting heartbeat POST: tracking stopped before dispatch.");
                    return;
                }
                HttpURLConnection conn = null;
                try {
                    String idToken = null;
                    if (apiKey != null) {
                        idToken = getOrRefreshIdToken(apiKey, refreshToken);
                    }
                    if (idToken == null || idToken.trim().isEmpty()) {
                        Log.w(TAG, "Missing Firebase ID token; skipping unauthenticated heartbeat write.");
                        return;
                    }
                    String resolvedUid = resolveAuthenticatedUid(idToken, prefs);

                    URL url = new URL("https://firestore.googleapis.com/v1/projects/" + projectId + "/databases/(default)/documents/tracking_heartbeats");
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("POST");
                    conn.setRequestProperty("Content-Type", "application/json");
                    conn.setRequestProperty("Authorization", "Bearer " + idToken);
                    conn.setDoOutput(true);
                    conn.setConnectTimeout(8000);
                    conn.setReadTimeout(8000);

                    SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
                    sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
                    String timestamp = sdf.format(new Date());

                    org.json.JSONObject fields = new org.json.JSONObject();
                    fields.put("employeeId", new org.json.JSONObject().put("stringValue", empId));
                    if (resolvedUid != null && !resolvedUid.isEmpty()) {
                        fields.put("authUid", new org.json.JSONObject().put("stringValue", resolvedUid));
                        fields.put("userId", new org.json.JSONObject().put("stringValue", resolvedUid));
                    }
                    fields.put("userName", new org.json.JSONObject().put("stringValue", empName != null ? empName : ""));
                    fields.put("userEmail", new org.json.JSONObject().put("stringValue", empEmail != null ? empEmail : ""));
                    fields.put("status", new org.json.JSONObject().put("stringValue", fTrackingStatus));
                    fields.put("gpsEnabled", new org.json.JSONObject().put("booleanValue", fGpsEnabled));
                    fields.put("networkLocationEnabled", new org.json.JSONObject().put("booleanValue", fNetLocEnabled));
                    fields.put("permissionStatus", new org.json.JSONObject().put("stringValue", fPermStatus));
                    fields.put("trackingServiceRunning", new org.json.JSONObject().put("booleanValue", true));
                    fields.put("networkOnline", new org.json.JSONObject().put("booleanValue", fOnline));
                    fields.put("batteryLevel", new org.json.JSONObject().put("integerValue", String.valueOf(fBattery)));
                    fields.put("platform", new org.json.JSONObject().put("stringValue", "android"));
                    fields.put("timestamp", new org.json.JSONObject().put("timestampValue", timestamp));

                    if (lastLat != null && lastLng != null) {
                        try {
                            double parsedLat = Double.parseDouble(lastLat);
                            double parsedLng = Double.parseDouble(lastLng);
                            org.json.JSONObject locFields = new org.json.JSONObject();
                            locFields.put("latitude", new org.json.JSONObject().put("doubleValue", parsedLat));
                            locFields.put("longitude", new org.json.JSONObject().put("doubleValue", parsedLng));
                            locFields.put("isMock", new org.json.JSONObject().put("booleanValue", lastIsMock));
                            org.json.JSONObject locMap = new org.json.JSONObject();
                            locMap.put("mapValue", new org.json.JSONObject().put("fields", locFields));
                            fields.put("lastValidLocation", locMap);
                            if (lastLocTime > 0) {
                                fields.put("lastValidLocationTime", new org.json.JSONObject().put("stringValue", sdf.format(new Date(lastLocTime))));
                            }
                        } catch (NumberFormatException ignored) {}
                    }

                    org.json.JSONObject body = new org.json.JSONObject();
                    body.put("fields", fields);
                    byte[] postData = body.toString().getBytes(StandardCharsets.UTF_8);

                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(postData);
                    }

                    int code = conn.getResponseCode();
                    if (code == 401 || code == 403) {
                        Log.w(TAG, "Heartbeat token rejected (" + code + "); invalidating cache and retrying once.");
                        invalidateCachedIdToken();
                        String freshToken = getOrRefreshIdToken(apiKey, refreshToken);
                        if (freshToken != null) {
                            conn.disconnect();
                            conn = (HttpURLConnection) url.openConnection();
                            conn.setRequestMethod("POST");
                            conn.setRequestProperty("Content-Type", "application/json");
                            conn.setRequestProperty("Authorization", "Bearer " + freshToken);
                            conn.setDoOutput(true);
                            conn.setConnectTimeout(8000);
                            conn.setReadTimeout(8000);
                            try (OutputStream osRetry = conn.getOutputStream()) {
                                osRetry.write(postData);
                            }
                            code = conn.getResponseCode();
                        }
                    }
                    Log.d(TAG, "Heartbeat write response: " + code);
                } catch (Exception e) {
                    Log.w(TAG, "Heartbeat write network error (will retry next interval): " + e.getMessage());
                } finally {
                    if (conn != null) {
                        try { conn.disconnect(); } catch (Exception ignored) {}
                    }
                }
            }
        });
    }

    /**
     * Record tracking interruption event to Firestore
     */
    private void recordInterruptionToFirestore(final String eventType, final String severity) {
        final SharedPreferences prefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
        final String empId = prefs.getString("employeeId", null);
        final String empName = prefs.getString("userName", null);
        final String empEmail = prefs.getString("userEmail", null);
        final String apiKey = prefs.getString("apiKey", null);
        final String refreshToken = prefs.getString("refreshToken", null);
        final String projectId = prefs.getString("projectId", null);

        if (empId == null || projectId == null) return;

        final String lastLat = prefs.getString("last_valid_lat", null);
        final String lastLng = prefs.getString("last_valid_lng", null);

        executeNetworkTask(new Runnable() {
            @Override
            public void run() {
                HttpURLConnection conn = null;
                try {
                    String idToken = null;
                    if (apiKey != null) {
                        idToken = getOrRefreshIdToken(apiKey, refreshToken);
                    }
                    if (idToken == null || idToken.trim().isEmpty()) {
                        Log.w(TAG, "Missing Firebase ID token; skipping unauthenticated interruption write.");
                        return;
                    }
                    String resolvedUid = resolveAuthenticatedUid(idToken, prefs);

                    URL url = new URL("https://firestore.googleapis.com/v1/projects/" + projectId + "/databases/(default)/documents/tracking_integrity_events");
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("POST");
                    conn.setRequestProperty("Content-Type", "application/json");
                    conn.setRequestProperty("Authorization", "Bearer " + idToken);
                    conn.setDoOutput(true);
                    conn.setConnectTimeout(8000);

                    SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
                    sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
                    String nowISO = sdf.format(new Date());

                    org.json.JSONObject fields = new org.json.JSONObject();
                    fields.put("employeeId", new org.json.JSONObject().put("stringValue", empId));
                    if (resolvedUid != null && !resolvedUid.isEmpty()) {
                        fields.put("authUid", new org.json.JSONObject().put("stringValue", resolvedUid));
                        fields.put("userId", new org.json.JSONObject().put("stringValue", resolvedUid));
                    }
                    fields.put("userName", new org.json.JSONObject().put("stringValue", empName != null ? empName : ""));
                    fields.put("userEmail", new org.json.JSONObject().put("stringValue", empEmail != null ? empEmail : ""));
                    fields.put("eventType", new org.json.JSONObject().put("stringValue", eventType));
                    fields.put("severity", new org.json.JSONObject().put("stringValue", severity));
                    fields.put("status", new org.json.JSONObject().put("stringValue", "OPEN"));
                    fields.put("startTime", new org.json.JSONObject().put("stringValue", nowISO));
                    fields.put("detectionTime", new org.json.JSONObject().put("stringValue", nowISO));
                    fields.put("durationMs", new org.json.JSONObject().put("integerValue", "0"));
                    fields.put("recoveryStatus", new org.json.JSONObject().put("stringValue", "PENDING"));
                    fields.put("connectivityStatus", new org.json.JSONObject().put("stringValue", "ONLINE"));

                    if (lastLat != null && lastLng != null) {
                        org.json.JSONObject locFields = new org.json.JSONObject();
                        locFields.put("latitude", new org.json.JSONObject().put("doubleValue", Double.parseDouble(lastLat)));
                        locFields.put("longitude", new org.json.JSONObject().put("doubleValue", Double.parseDouble(lastLng)));
                        org.json.JSONObject locMap = new org.json.JSONObject();
                        locMap.put("mapValue", new org.json.JSONObject().put("fields", locFields));
                        fields.put("lastValidGpsLocation", locMap);
                    }

                    org.json.JSONObject body = new org.json.JSONObject();
                    body.put("fields", fields);
                    byte[] postData = body.toString().getBytes(StandardCharsets.UTF_8);

                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(postData);
                    }

                    int code = conn.getResponseCode();
                    Log.d(TAG, "Recorded interruption event " + eventType + ": HTTP " + code);

                    // If successfully recorded, parse generated document ID to enable direct native PATCH on recovery
                    if (code == 200 || code == 201) {
                        try {
                            String resp = readStream(conn.getInputStream());
                            org.json.JSONObject respObj = new org.json.JSONObject(resp);
                            String docPath = respObj.optString("name", "");
                            if (docPath.contains("/")) {
                                String docId = docPath.substring(docPath.lastIndexOf('/') + 1);
                                prefs.edit().putString("last_open_interruption_doc_id", docId).apply();
                                Log.d(TAG, "Saved open interruption docId for recovery: " + docId);
                            }
                        } catch (Exception parseEx) {
                            Log.w(TAG, "Could not parse interruption docId: " + parseEx.getMessage());
                        }
                    }

                    // Create admin alert as well
                    createAdminAlert(projectId, idToken, resolvedUid, empId, empName, empEmail, eventType, severity, nowISO);
                } catch (Exception e) {
                    Log.e(TAG, "Failed to record interruption to Firestore", e);
                } finally {
                    if (conn != null) {
                        try { conn.disconnect(); } catch (Exception ignored) {}
                    }
                }
            }
        });
    }

    private void createAdminAlert(String projectId, String idToken, String authUid, String empId, String empName, String empEmail, String eventType, String severity, String nowISO) {
        if (idToken == null || idToken.trim().isEmpty()) return;
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://firestore.googleapis.com/v1/projects/" + projectId + "/databases/(default)/documents/admin_alerts");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Authorization", "Bearer " + idToken);
            conn.setDoOutput(true);
            conn.setConnectTimeout(8000);

            String title = "GPS Disabled: " + (empName != null ? empName : empId);
            String message = "Location services were disabled on employee's device during active shift duty.";
            if ("PERMISSION_REVOKED".equals(eventType)) {
                title = "Location Permission Revoked: " + (empName != null ? empName : empId);
                message = "Location permissions were revoked or restricted on employee device.";
            }

            org.json.JSONObject fields = new org.json.JSONObject();
            fields.put("employeeId", new org.json.JSONObject().put("stringValue", empId));
            if (authUid != null && !authUid.isEmpty()) {
                fields.put("authUid", new org.json.JSONObject().put("stringValue", authUid));
            }
            fields.put("employeeName", new org.json.JSONObject().put("stringValue", empName != null ? empName : ""));
            fields.put("employeeEmail", new org.json.JSONObject().put("stringValue", empEmail != null ? empEmail : ""));
            fields.put("alertType", new org.json.JSONObject().put("stringValue", eventType));
            fields.put("severity", new org.json.JSONObject().put("stringValue", severity));
            fields.put("title", new org.json.JSONObject().put("stringValue", title));
            fields.put("message", new org.json.JSONObject().put("stringValue", message));
            fields.put("status", new org.json.JSONObject().put("stringValue", "ACTIVE"));
            fields.put("createdAt", new org.json.JSONObject().put("stringValue", nowISO));

            org.json.JSONObject body = new org.json.JSONObject();
            body.put("fields", fields);
            byte[] postData = body.toString().getBytes(StandardCharsets.UTF_8);

            try (OutputStream os = conn.getOutputStream()) {
                os.write(postData);
            }

            conn.getResponseCode();
        } catch (Exception ignored) {
        } finally {
            if (conn != null) {
                try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }
    }

    private void closeInterruptionInFirestore(final String eventType, final long durationMs) {
        final SharedPreferences prefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
        final String empId = prefs.getString("employeeId", null);
        final String empName = prefs.getString("userName", null);
        final String empEmail = prefs.getString("userEmail", null);
        final String apiKey = prefs.getString("apiKey", null);
        final String refreshToken = prefs.getString("refreshToken", null);
        final String projectId = prefs.getString("projectId", null);
        final String openDocId = prefs.getString("last_open_interruption_doc_id", null);

        if (empId == null || projectId == null) return;

        executeNetworkTask(new Runnable() {
            @Override
            public void run() {
                String idToken = null;
                if (apiKey != null) {
                    idToken = getOrRefreshIdToken(apiKey, refreshToken);
                }
                if (idToken == null || idToken.trim().isEmpty()) {
                    Log.w(TAG, "Missing Firebase ID token; skipping unauthenticated interruption close.");
                    return;
                }
                String resolvedUid = resolveAuthenticatedUid(idToken, prefs);

                SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
                sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
                String nowISO = sdf.format(new Date());

                // 1. Direct PATCH to close the original open interruption document
                if (openDocId != null) {
                    HttpURLConnection patchConn = null;
                    try {
                        URL patchUrl = new URL("https://firestore.googleapis.com/v1/projects/" + projectId + "/databases/(default)/documents/tracking_integrity_events/" + openDocId + "?updateMask.fieldPaths=status&updateMask.fieldPaths=recoveryTime&updateMask.fieldPaths=durationMs&updateMask.fieldPaths=recoveryStatus");
                        patchConn = (HttpURLConnection) patchUrl.openConnection();
                        patchConn.setRequestProperty("X-HTTP-Method-Override", "PATCH");
                        patchConn.setRequestMethod("POST");
                        patchConn.setRequestProperty("Content-Type", "application/json");
                        if (idToken != null) {
                            patchConn.setRequestProperty("Authorization", "Bearer " + idToken);
                        }
                        patchConn.setDoOutput(true);
                        patchConn.setConnectTimeout(8000);

                        org.json.JSONObject patchFields = new org.json.JSONObject();
                        patchFields.put("status", new org.json.JSONObject().put("stringValue", "CLOSED"));
                        patchFields.put("recoveryTime", new org.json.JSONObject().put("stringValue", nowISO));
                        patchFields.put("durationMs", new org.json.JSONObject().put("integerValue", String.valueOf(durationMs)));
                        patchFields.put("recoveryStatus", new org.json.JSONObject().put("stringValue", "RESTORED_BY_USER"));

                        org.json.JSONObject patchBody = new org.json.JSONObject();
                        patchBody.put("fields", patchFields);
                        byte[] patchData = patchBody.toString().getBytes(StandardCharsets.UTF_8);
                        try (OutputStream pos = patchConn.getOutputStream()) {
                            pos.write(patchData);
                        }
                        int pCode = patchConn.getResponseCode();
                        Log.d(TAG, "PATCH open interruption " + openDocId + " HTTP " + pCode);
                        if (pCode == 200 || pCode == 204 || pCode == 404) {
                            prefs.edit().remove("last_open_interruption_doc_id").apply();
                        }
                    } catch (Exception pe) {
                        Log.w(TAG, "PATCH open interruption error: " + pe.getMessage());
                    } finally {
                        if (patchConn != null) {
                            try { patchConn.disconnect(); } catch (Exception ignored) {}
                        }
                    }
                }

                // 2. Record RESTORED event
                HttpURLConnection conn = null;
                try {
                    URL url = new URL("https://firestore.googleapis.com/v1/projects/" + projectId + "/databases/(default)/documents/tracking_integrity_events");
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("POST");
                    conn.setRequestProperty("Content-Type", "application/json");
                    if (idToken != null) {
                        conn.setRequestProperty("Authorization", "Bearer " + idToken);
                    }
                    conn.setDoOutput(true);
                    conn.setConnectTimeout(8000);

                    org.json.JSONObject fields = new org.json.JSONObject();
                    fields.put("employeeId", new org.json.JSONObject().put("stringValue", empId));
                    if (resolvedUid != null && !resolvedUid.isEmpty()) {
                        fields.put("authUid", new org.json.JSONObject().put("stringValue", resolvedUid));
                        fields.put("userId", new org.json.JSONObject().put("stringValue", resolvedUid));
                    }
                    fields.put("userName", new org.json.JSONObject().put("stringValue", empName != null ? empName : ""));
                    fields.put("userEmail", new org.json.JSONObject().put("stringValue", empEmail != null ? empEmail : ""));
                    fields.put("eventType", new org.json.JSONObject().put("stringValue", "TRACKING_RESTORED"));
                    fields.put("severity", new org.json.JSONObject().put("stringValue", "INFO"));
                    fields.put("status", new org.json.JSONObject().put("stringValue", "CLOSED"));
                    fields.put("startTime", new org.json.JSONObject().put("stringValue", nowISO));
                    fields.put("recoveryTime", new org.json.JSONObject().put("stringValue", nowISO));
                    fields.put("durationMs", new org.json.JSONObject().put("integerValue", String.valueOf(durationMs)));
                    fields.put("recoveryStatus", new org.json.JSONObject().put("stringValue", "RESTORED_BY_USER"));
                    fields.put("connectivityStatus", new org.json.JSONObject().put("stringValue", "ONLINE"));

                    org.json.JSONObject body = new org.json.JSONObject();
                    body.put("fields", fields);
                    byte[] postData = body.toString().getBytes(StandardCharsets.UTF_8);

                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(postData);
                    }

                    int code = conn.getResponseCode();
                    Log.d(TAG, "Recorded recovery event: HTTP " + code);
                } catch (Exception e) {
                    Log.e(TAG, "Failed to record recovery to Firestore", e);
                } finally {
                    if (conn != null) {
                        try { conn.disconnect(); } catch (Exception ignored) {}
                    }
                }
            }
        });
    }

    private void queueOfflineLocation(double latitude, double longitude, float accuracy) {
        try {
            SharedPreferences prefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
            String queueStr = prefs.getString("offline_location_queue", "[]");
            org.json.JSONArray queue = new org.json.JSONArray(queueStr);

            org.json.JSONObject loc = new org.json.JSONObject();
            loc.put("latitude", latitude);
            loc.put("longitude", longitude);
            loc.put("accuracy", accuracy);
            loc.put("timestamp", System.currentTimeMillis());

            queue.put(loc);

            if (queue.length() > 100) {
                queue.remove(0);
            }

            prefs.edit().putString("offline_location_queue", queue.toString()).apply();
            Log.d(TAG, "Location queued offline. Total queued: " + queue.length());
        } catch (Exception e) {
            Log.e(TAG, "Failed to queue offline location", e);
        }
    }

    private void sendOfflineQueue(final String projectId, final String apiKey, final String refreshToken, final String empId, final String empName, final String empEmail) {
        SharedPreferences prefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
        String queueStr = prefs.getString("offline_location_queue", "[]");
        try {
            org.json.JSONArray queue = new org.json.JSONArray(queueStr);
            if (queue.length() == 0) return;

            Log.d(TAG, "Sending " + queue.length() + " offline queued locations...");
            String idToken = null;
            if (apiKey != null) {
                idToken = getOrRefreshIdToken(apiKey, refreshToken);
            }
            if (idToken == null || idToken.trim().isEmpty()) {
                Log.w(TAG, "Skipping offline telemetry queue flush: valid Firebase ID token unavailable.");
                return;
            }
            String resolvedUid = resolveAuthenticatedUid(idToken, prefs);

            SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
            sdf.setTimeZone(TimeZone.getTimeZone("UTC"));

            int sentCount = 0;
            for (int i = 0; i < queue.length(); i++) {
                org.json.JSONObject locObj = queue.getJSONObject(i);
                double latitude = locObj.getDouble("latitude");
                double longitude = locObj.getDouble("longitude");
                double accuracy = locObj.getDouble("accuracy");
                long timestampMs = locObj.getLong("timestamp");

                URL url = new URL("https://firestore.googleapis.com/v1/projects/" + projectId + "/databases/(default)/documents/telemetry");
                HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                try {
                    conn.setRequestMethod("POST");
                    conn.setRequestProperty("Content-Type", "application/json");
                    conn.setRequestProperty("Authorization", "Bearer " + idToken);
                    conn.setDoOutput(true);
                    conn.setConnectTimeout(8000);
                    conn.setReadTimeout(8000);

                    org.json.JSONObject fields = new org.json.JSONObject();
                    fields.put("employeeId", new org.json.JSONObject().put("stringValue", empId));
                    if (resolvedUid != null && !resolvedUid.isEmpty()) {
                        fields.put("authUid", new org.json.JSONObject().put("stringValue", resolvedUid));
                        fields.put("userId", new org.json.JSONObject().put("stringValue", resolvedUid));
                    }
                    fields.put("userName", new org.json.JSONObject().put("stringValue", empName != null ? empName : ""));
                    fields.put("userEmail", new org.json.JSONObject().put("stringValue", empEmail != null ? empEmail : ""));
                    fields.put("type", new org.json.JSONObject().put("stringValue", "telemetry"));
                    fields.put("photoUrl", new org.json.JSONObject().put("nullValue", org.json.JSONObject.NULL));

                    org.json.JSONObject locFields = new org.json.JSONObject();
                    locFields.put("latitude", new org.json.JSONObject().put("doubleValue", latitude));
                    locFields.put("longitude", new org.json.JSONObject().put("doubleValue", longitude));
                    locFields.put("accuracy", new org.json.JSONObject().put("doubleValue", accuracy));
                    locFields.put("address", new org.json.JSONObject().put("stringValue", "Offline Telemetry (Sync)"));

                    org.json.JSONObject locationMap = new org.json.JSONObject();
                    locationMap.put("mapValue", new org.json.JSONObject().put("fields", locFields));
                    fields.put("location", locationMap);

                    fields.put("timestamp", new org.json.JSONObject().put("timestampValue", sdf.format(new Date(timestampMs))));

                    org.json.JSONObject requestBody = new org.json.JSONObject();
                    requestBody.put("fields", fields);
                    String jsonBody = requestBody.toString();

                    byte[] postData = jsonBody.getBytes(StandardCharsets.UTF_8);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(postData);
                    }

                    int respCode = conn.getResponseCode();
                    if (respCode == 401 || respCode == 403) {
                        Log.w(TAG, "Telemetry token rejected (" + respCode + "); invalidating cache and retrying once.");
                        invalidateCachedIdToken();
                        String freshToken = getOrRefreshIdToken(apiKey, refreshToken);
                        if (freshToken != null) {
                            conn.disconnect();
                            conn = (HttpURLConnection) url.openConnection();
                            conn.setRequestMethod("POST");
                            conn.setRequestProperty("Content-Type", "application/json");
                            conn.setRequestProperty("Authorization", "Bearer " + freshToken);
                            conn.setDoOutput(true);
                            conn.setConnectTimeout(10000);
                            conn.setReadTimeout(10000);
                            try (OutputStream osRetry = conn.getOutputStream()) {
                                osRetry.write(postData);
                            }
                            respCode = conn.getResponseCode();
                        }
                    }

                    if (respCode == 200 || respCode == 201) {
                        sentCount++;
                    } else {
                        Log.e(TAG, "Failed to send queued location " + i + ": HTTP " + respCode);
                        break;
                    }
                } finally {
                    conn.disconnect();
                }
            }

            if (sentCount > 0) {
                org.json.JSONArray newQueue = new org.json.JSONArray();
                for (int i = sentCount; i < queue.length(); i++) {
                    newQueue.put(queue.get(i));
                }
                prefs.edit().putString("offline_location_queue", newQueue.toString()).apply();
                Log.d(TAG, "Sent " + sentCount + " offline queued locations. Remaining in queue: " + newQueue.length());
            }
        } catch (Exception e) {
            Log.e(TAG, "Error sending offline queue", e);
        }
    }

    /**
     * Extracts authenticated Firebase UID from verified Firebase ID token JWT claim (`user_id` or `sub`),
     * ensuring REST telemetry writes match `request.auth.uid` cleanly.
     */
    private String resolveAuthenticatedUid(String idToken, SharedPreferences prefs) {
        if (idToken != null) {
            try {
                String[] parts = idToken.split("\\.");
                if (parts.length >= 2) {
                    byte[] decoded = Base64.decode(parts[1], Base64.URL_SAFE | Base64.NO_WRAP);
                    String payloadJson = new String(decoded, StandardCharsets.UTF_8);
                    org.json.JSONObject claims = new org.json.JSONObject(payloadJson);
                    String uidClaim = claims.optString("user_id", "");
                    if (uidClaim.isEmpty()) {
                        uidClaim = claims.optString("sub", "");
                    }
                    if (!uidClaim.isEmpty()) {
                        return uidClaim;
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "Unable to parse UID claim from ID token; using fallback preference.");
            }
        }
        return prefs != null ? prefs.getString("authUid", null) : null;
    }

    private synchronized void invalidateCachedIdToken() {
        cachedIdToken = null;
        cachedIdTokenExpiry = 0;
        try {
            SharedPreferences prefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
            prefs.edit().remove("idToken").remove("idTokenExpiry").apply();
        } catch (Exception ignored) {}
    }

    private synchronized String getOrRefreshIdToken(String apiKey, String refreshToken) {
        long now = System.currentTimeMillis();
        // If we have an in-memory token with > 5 minutes remaining, use it directly
        if (cachedIdToken != null && now < (cachedIdTokenExpiry - 300_000L)) {
            return cachedIdToken;
        }

        // Check if SharedPreferences holds an unexpired ID token
        SharedPreferences prefs = getSharedPreferences("APEC_NATIVE_TRACKING", Context.MODE_PRIVATE);
        String storedToken = prefs.getString("idToken", null);
        long storedExpiry = prefs.getLong("idTokenExpiry", 0);
        if (cachedIdToken == null && storedToken != null && now < (storedExpiry - 300_000L)) {
            cachedIdToken = storedToken;
            cachedIdTokenExpiry = storedExpiry;
            return cachedIdToken;
        }

        // Otherwise perform a refresh call against Google token service
        if (apiKey != null && refreshToken != null && !refreshToken.trim().isEmpty()) {
            String refreshed = refreshIdToken(apiKey, refreshToken);
            if (refreshed != null) {
                cachedIdToken = refreshed;
                cachedIdTokenExpiry = now + (50 * 60 * 1000L); // 50 mins
                prefs.edit()
                    .putString("idToken", refreshed)
                    .putLong("idTokenExpiry", cachedIdTokenExpiry)
                    .apply();
                return cachedIdToken;
            }
        }

        return cachedIdToken;
    }

    private String refreshIdToken(String apiKey, String refreshToken) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://securetoken.googleapis.com/v1/token?key=" + apiKey);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            conn.setDoOutput(true);
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);

            String payload = "grant_type=refresh_token&refresh_token=" + refreshToken;
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload.getBytes(StandardCharsets.UTF_8));
            }

            if (conn.getResponseCode() == 200) {
                String response = readStream(conn.getInputStream());
                org.json.JSONObject jsonObj = new org.json.JSONObject(response);
                return jsonObj.optString("id_token", null);
            } else {
                Log.e(TAG, "Token refresh failed: HTTP " + conn.getResponseCode());
            }
        } catch (Exception e) {
            Log.e(TAG, "Token refresh exception", e);
        } finally {
            if (conn != null) {
                try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }
        return null;
    }

    private String readStream(InputStream is) throws Exception {
        BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder();
        String line;
        while ((line = reader.readLine()) != null) sb.append(line);
        reader.close();
        return sb.toString();
    }
}
