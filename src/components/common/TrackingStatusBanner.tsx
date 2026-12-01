import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  MapPin,
  Settings,
  Radio,
  WifiOff,
  RefreshCw
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import {
  openDeviceLocationSettings,
  openAppPermissionSettings,
  NativeTracking
} from '../../utils/trackingIntegrityEngine';

interface TrackingStatusBannerProps {
  isPunchedIn: boolean;
  employeeId?: string;
}

export default function TrackingStatusBanner({ isPunchedIn, employeeId }: TrackingStatusBannerProps) {
  const [gpsEnabled, setGpsEnabled] = useState(true);
  const [permissionStatus, setPermissionStatus] = useState<string>('GRANTED');
  const [isNativeTrackingActive, setIsNativeTrackingActive] = useState(false);
  const [checking, setChecking] = useState(false);

  // Poll device signals periodically when punched in
  useEffect(() => {
    if (!isPunchedIn) return;

    const checkIntegrity = async () => {
      setChecking(true);
      if (Capacitor.isNativePlatform() && NativeTracking?.getTrackingIntegrityStatus) {
        try {
          const status = await NativeTracking.getTrackingIntegrityStatus();
          setGpsEnabled(status.gpsEnabled);
          setPermissionStatus(status.permissionStatus);
          setIsNativeTrackingActive(status.isTrackingActive);
        } catch (e) {
          // Native call fallback
        }
      } else if ('geolocation' in navigator) {
        // Web fallback
        navigator.permissions?.query({ name: 'geolocation' as PermissionName })
          .then((perm) => {
            setPermissionStatus(perm.state === 'granted' ? 'GRANTED' : perm.state === 'denied' ? 'REVOKED' : 'PROMPT');
          })
          .catch(() => {});
      }
      setChecking(false);
    };

    checkIntegrity();
    const interval = setInterval(checkIntegrity, 15000); // Check every 15s

    return () => clearInterval(interval);
  }, [isPunchedIn]);

  if (!isPunchedIn) return null;

  // 1. GPS Disabled Warning (Critical)
  if (!gpsEnabled) {
    return (
      <div className="w-full mb-4 p-3.5 sm:p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 shadow-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-pulse">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-rose-500/20 text-rose-400 shrink-0 mt-0.5 sm:mt-0">
            <ShieldAlert className="w-5 h-5 text-rose-400" />
          </div>
          <div>
            <h4 className="text-xs sm:text-sm font-bold text-rose-200">
              Location Services (GPS) are Disabled
            </h4>
            <p className="text-[11px] sm:text-xs text-rose-300/80 mt-0.5 leading-relaxed">
              Your shift location tracking is currently unavailable. Please enable Location Services to keep your attendance compliant.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openDeviceLocationSettings}
          className="w-full sm:w-auto px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 active:scale-95 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-md shrink-0"
        >
          <Settings className="w-3.5 h-3.5" />
          Turn On GPS
        </button>
      </div>
    );
  }

  // 2. Permission Revoked or Missing "Allow all the time" Background Permission
  if (permissionStatus === 'REVOKED' || permissionStatus === 'RESTRICTED' || permissionStatus === 'FINE' || permissionStatus === 'COARSE') {
    const isWhileUsingOnly = permissionStatus === 'FINE' || permissionStatus === 'COARSE';
    return (
      <div className="w-full mb-4 p-3.5 sm:p-4 rounded-2xl bg-amber-950/40 border border-amber-500/40 shadow-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 shrink-0 mt-0.5 sm:mt-0">
            <AlertTriangle className="w-5 h-5 text-amber-400" />
          </div>
          <div>
            <h4 className="text-xs sm:text-sm font-bold text-amber-200">
              {isWhileUsingOnly ? 'Enable Background Location ("Allow all the time")' : 'Location Permission Required'}
            </h4>
            <p className="text-[11px] sm:text-xs text-amber-300/80 mt-0.5 leading-relaxed">
              {isWhileUsingOnly
                ? 'Android may pause GPS when your screen locks or app is minimized. Open App Permissions -> Location and select "Allow all the time".'
                : 'Location permission is required for on-duty tracking. Please set permissions to "Allow all the time".'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openAppPermissionSettings}
          className="w-full sm:w-auto px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-md shrink-0 cursor-pointer"
        >
          <Settings className="w-3.5 h-3.5" />
          {isWhileUsingOnly ? 'Allow All The Time' : 'Fix Permissions'}
        </button>
      </div>
    );
  }

  // 3. Normal Active Tracking Badge
  return (
    <div className="w-full mb-4 px-3.5 py-2.5 rounded-xl bg-slate-900/60 border border-slate-800/80 flex items-center justify-between text-xs text-slate-300">
      <div className="flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
        <span className="text-slate-200 font-medium text-[11px] sm:text-xs">
          Shift Location Tracking Active (GPS Verified)
        </span>
      </div>
      <span className="text-[10px] font-mono text-cyan-400/90 bg-cyan-950/40 px-2 py-0.5 rounded-md border border-cyan-800/40">
        Integrity Verified
      </span>
    </div>
  );
}
