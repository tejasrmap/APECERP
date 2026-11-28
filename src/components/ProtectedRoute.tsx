import React, { useState, useEffect } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { 
  Loader2, 
  AlertTriangle, 
  ShieldAlert, 
  RefreshCw, 
  LogOut, 
  Mail, 
  ChevronDown, 
  ChevronUp, 
  Wifi, 
  WifiOff, 
  CheckCircle2,
  Server
} from 'lucide-react';

export default function ProtectedRoute() {
  const { 
    status, 
    user, 
    authError, 
    profileErrorCode, 
    diagnosticInfo, 
    correlationId, 
    refreshProfile, 
    logout 
  } = useAuth();

  const [isRetrying, setIsRetrying] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [loadingElapsedSeconds, setLoadingElapsedSeconds] = useState(0);

  // Track elapsed loading time to offer escape hatches if network is slow
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    if (status === 'INITIALIZING' || status === 'LOADING_PROFILE') {
      setLoadingElapsedSeconds(0);
      timer = setInterval(() => {
        setLoadingElapsedSeconds(prev => prev + 1);
      }, 1000);
    } else {
      setLoadingElapsedSeconds(0);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [status]);

  const handleRetry = async () => {
    if (isRetrying) return;
    setIsRetrying(true);
    try {
      await refreshProfile();
    } catch (_) {
      // Handled in AuthContext
    } finally {
      setIsRetrying(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
      window.location.href = '/';
    } catch (_) {
      window.location.href = '/';
    }
  };

  // ── State 1 & 2: Initializing Firebase or Loading Profile ──
  if (status === 'INITIALIZING' || status === 'LOADING_PROFILE') {
    const isProlonged = loadingElapsedSeconds >= 8;

    return (
      <div className="h-screen w-full bg-[#05070c] flex flex-col items-center justify-center p-4 select-none">
        <div className="w-full max-w-sm flex flex-col items-center text-center space-y-4">
          <div className="relative">
            <div className="w-14 h-14 rounded-2xl bg-cyan-950/40 border border-cyan-500/30 flex items-center justify-center shadow-lg shadow-cyan-950/50">
              <Loader2 className="w-7 h-7 animate-spin text-cyan-400" />
            </div>
            {isProlonged && (
              <span className="absolute -top-1 -right-1 flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-500"></span>
              </span>
            )}
          </div>

          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-200 tracking-wide font-mono">
              {status === 'LOADING_PROFILE' ? 'Loading employee profile...' : 'Restoring secure session...'}
            </h3>
            <p className="text-xs text-slate-400">
              {isProlonged 
                ? 'Network latency detected. Verifying workforce credentials...' 
                : 'Verifying session and permission credentials.'}
            </p>
          </div>

          {/* Escape hatch appears if loading exceeds 8 seconds */}
          {isProlonged && (
            <div className="pt-2 flex items-center gap-2 animate-fadeIn">
              <button
                type="button"
                onClick={handleRetry}
                disabled={isRetrying}
                className="px-3 py-1.5 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/40 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRetrying ? 'animate-spin' : ''}`} />
                {isRetrying ? 'Retrying...' : 'Force Reload'}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 border border-slate-700 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Return to Login
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── State 3 & 4: Profile Resolution Error or Auth Error ──
  if (status === 'PROFILE_ERROR' || status === 'ERROR') {
    const isOffline = profileErrorCode === 'NETWORK_OFFLINE' || (typeof navigator !== 'undefined' && !navigator.onLine);
    const isTimeout = profileErrorCode === 'NETWORK_TIMEOUT';
    const isNotFound = profileErrorCode === 'PROFILE_NOT_FOUND';
    const isInactive = profileErrorCode === 'ACCOUNT_INACTIVE' || profileErrorCode === 'ACCOUNT_REVOKED';
    const isPermDenied = profileErrorCode === 'PERMISSION_DENIED';

    // Badge styling & label
    let badgeText = 'Verification Failed';
    let badgeColor = 'bg-rose-500/10 text-rose-400 border-rose-500/30';
    if (isOffline) {
      badgeText = 'Network Offline';
      badgeColor = 'bg-amber-500/10 text-amber-400 border-amber-500/30';
    } else if (isTimeout) {
      badgeText = 'Connection Timeout';
      badgeColor = 'bg-amber-500/10 text-amber-400 border-amber-500/30';
    } else if (isNotFound) {
      badgeText = 'Employee Profile Missing';
      badgeColor = 'bg-rose-500/10 text-rose-400 border-rose-500/30';
    } else if (isInactive) {
      badgeText = 'Portal Access Inactive';
      badgeColor = 'bg-rose-500/10 text-rose-400 border-rose-500/30';
    } else if (isPermDenied) {
      badgeText = 'Database Access Restricted';
      badgeColor = 'bg-rose-500/10 text-rose-400 border-rose-500/30';
    }

    // Explanatory guidance
    let userExplanation = authError || 'Your employee record could not be loaded.';
    if (isTimeout) {
      userExplanation = 'The profile verification request timed out after 14 seconds. The ERP database took too long to respond. Please check your connectivity and retry.';
    } else if (isOffline) {
      userExplanation = 'Your device currently has no active internet connection. Please verify your Wi-Fi or mobile data connectivity and click Try Again.';
    } else if (isNotFound) {
      userExplanation = 'Your authentication was recognized, but no matching employee record was found in the APEC workforce directory. Please contact your system administrator to register your profile.';
    } else if (isInactive) {
      userExplanation = 'Your employee portal account is currently marked inactive or access has been suspended. Please contact the administrator or HR department.';
    } else if (isPermDenied) {
      userExplanation = 'Access to the employee database was denied by system security rules. Please verify your credentials or contact administrator.';
    }

    return (
      <div className="min-h-screen w-full bg-[#05070c] flex flex-col items-center justify-center p-4 select-none">
        <div className="w-full max-w-md bg-slate-900/90 border border-slate-800 rounded-2xl p-6 sm:p-7 shadow-2xl backdrop-blur-md space-y-6">
          
          {/* Header & Status Indicator */}
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-6 h-6 text-rose-400" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold uppercase tracking-wider border ${badgeColor}`}>
                  {badgeText}
                </span>
              </div>
              <h2 className="text-base font-bold text-slate-100">
                Unable to Load Employee Profile
              </h2>
            </div>
          </div>

          {/* Description */}
          <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs text-slate-300 leading-relaxed font-sans">
            {userExplanation}
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={handleRetry}
              disabled={isRetrying}
              className="w-full py-2.5 px-4 bg-gradient-to-r from-cyan-600 to-cyan-500 hover:from-cyan-500 hover:to-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-xs rounded-xl shadow-lg shadow-cyan-950/50 flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${isRetrying ? 'animate-spin' : ''}`} />
              {isRetrying ? 'Verifying Profile...' : 'Try Again'}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleLogout}
                className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs rounded-xl border border-slate-700 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 text-slate-400" />
                Return to Login
              </button>

              <a
                href={`mailto:admin@apecpowersolutions.com?subject=APEC%20ERP%20Profile%20Resolution%20Issue%20[${correlationId}]&body=UID:%20${user?.uid || 'N/A'}%0AEmail:%20${user?.email || 'N/A'}%0AError:%20${profileErrorCode || 'UNKNOWN'}`}
                className="py-2.5 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs rounded-xl border border-slate-700 flex items-center justify-center gap-1.5 transition-colors text-center cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5 text-cyan-400" />
                Contact Admin
              </a>
            </div>
          </div>

          {/* Collapsible Technical Diagnostics */}
          <div className="border-t border-slate-800/80 pt-4">
            <button
              type="button"
              onClick={() => setShowDiagnostics(!showDiagnostics)}
              className="w-full flex items-center justify-between text-slate-400 hover:text-slate-300 text-xs font-mono transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-slate-500" />
                Technical Diagnostics
              </span>
              {showDiagnostics ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {showDiagnostics && (
              <div className="mt-3 p-3 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-400 space-y-1.5 overflow-x-auto">
                <div className="flex justify-between py-0.5 border-b border-slate-900">
                  <span className="text-slate-500">Correlation ID:</span>
                  <span className="text-slate-200">{correlationId}</span>
                </div>
                <div className="flex justify-between py-0.5 border-b border-slate-900">
                  <span className="text-slate-500">Error Code:</span>
                  <span className="text-rose-400">{profileErrorCode || 'UNKNOWN'}</span>
                </div>
                <div className="flex justify-between py-0.5 border-b border-slate-900">
                  <span className="text-slate-500">Firebase UID:</span>
                  <span className="text-slate-300">{user?.uid || 'Not Set'}</span>
                </div>
                <div className="flex justify-between py-0.5 border-b border-slate-900">
                  <span className="text-slate-500">Email:</span>
                  <span className="text-slate-300">{user?.email || 'N/A'}</span>
                </div>
                <div className="flex justify-between py-0.5 border-b border-slate-900">
                  <span className="text-slate-500">Connectivity:</span>
                  <span className={typeof navigator !== 'undefined' && navigator.onLine ? 'text-emerald-400' : 'text-rose-400'}>
                    {typeof navigator !== 'undefined' && navigator.onLine ? 'Online' : 'Offline'}
                  </span>
                </div>
                <div className="flex justify-between py-0.5">
                  <span className="text-slate-500">Timestamp:</span>
                  <span className="text-slate-400">{new Date().toISOString()}</span>
                </div>
              </div>
            )}
          </div>

        </div>
      </div>
    );
  }

  // ── State 5: Ready & Authenticated ──
  const isAuthorized = (status === 'READY' && !!user);
  return isAuthorized ? <Outlet /> : <Navigate to="/" replace />;
}
