# ProGuard / R8 Rules for APEC ERP Android Application

# Preserve Line Numbers and Source File for production stack traces
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Preserve Annotations, Signatures, and Inner Classes
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# Capacitor Core, Bridge, Plugins & Native-JS Interface
-keep public class com.getcapacitor.** { *; }
-keep class com.getcapacitor.plugin.** { *; }
-keep class com.getcapacitor.cordova.** { *; }
-keep public class * extends com.getcapacitor.Plugin {
    public <init>(...);
}
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod public *;
}
-keepclassmembers class com.getcapacitor.PluginCall { *; }
-keepclassmembers class com.getcapacitor.JSObject { *; }
-keepclassmembers class com.getcapacitor.JSArray { *; }
-keep class * extends com.getcapacitor.BridgeActivity { *; }
-keep class * extends com.getcapacitor.WebViewListener { *; }

# Official & Community Capacitor Plugins (prevent R8 obfuscation of BroadcastReceivers, Services & models)
-keep class com.capacitorjs.plugins.** { *; }
-keepclassmembers class com.capacitorjs.plugins.** { *; }
-keep class com.equimaps.capacitor_background_geolocation.** { *; }
-keepclassmembers class com.equimaps.capacitor_background_geolocation.** { *; }
-dontwarn com.capacitorjs.plugins.**
-dontwarn com.equimaps.capacitor_background_geolocation.**

# WebView JavascriptInterface
-keepattributes JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# APEC ERP Application Components & Services
-keep class com.apecpowersolutions.erp.** { *; }
-keepclassmembers class com.apecpowersolutions.erp.** { *; }

# Google Play Services Location & Tasks
-keep class com.google.android.gms.location.** { *; }
-keepclassmembers class com.google.android.gms.location.** { *; }
-keep class com.google.android.gms.tasks.** { *; }
-keepclassmembers class com.google.android.gms.tasks.** { *; }
-dontwarn com.google.android.gms.**

# AndroidX Core, Splashscreen, CoordinatorLayout, Activity
-keep class androidx.core.splashscreen.** { *; }
-keep class androidx.activity.** { *; }
-keep class androidx.coordinatorlayout.** { *; }
-dontwarn androidx.**

# Cordova & Background Geolocation Plugins
-keep class org.apache.cordova.** { *; }
-keep class com.marianhello.bgloc.** { *; }
-dontwarn org.apache.cordova.**
-dontwarn com.marianhello.bgloc.**

# JSON & Network utilities
-keepclassmembers class org.json.** { *; }
-dontwarn java.lang.invoke.**
