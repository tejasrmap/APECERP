# ProGuard / R8 Rules for APEC ERP Android Application

# Preserve Line Numbers and Source File for production stack traces
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Preserve Annotations, Signatures, and Inner Classes
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# Capacitor Core, Bridge, Plugins & Native-JS Interface
-keep public class com.getcapacitor.** { *; }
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
