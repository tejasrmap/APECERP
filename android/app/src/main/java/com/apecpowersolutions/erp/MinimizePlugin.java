package com.apecpowersolutions.erp;

import android.app.Activity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "MinimizeApp")
public class MinimizePlugin extends Plugin {
    @PluginMethod
    public void minimize(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null || activity.isFinishing()) {
            call.reject("Activity is not available to minimize");
            return;
        }
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Activity act = getActivity();
                if (act != null && !act.isFinishing()) {
                    act.moveTaskToBack(true);
                    call.resolve();
                } else {
                    call.reject("Activity was destroyed during execution");
                }
            }
        });
    }
}
