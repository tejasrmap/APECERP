import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Loader2 } from 'lucide-react';

export default function ProtectedRoute() {
  const { status, user, authError } = useAuth();

  // If still initializing Firebase auth session or loading employee profile, display clean splash
  if (status === 'INITIALIZING' || status === 'LOADING_PROFILE') {
    return (
      <div className="h-screen w-full bg-[#05070c] flex flex-col items-center justify-center gap-3 select-none">
        <Loader2 className="w-10 h-10 animate-spin text-cyan-400" />
        <span className="text-xs text-slate-400 font-mono tracking-wider">
          {status === 'LOADING_PROFILE' ? 'Loading employee profile...' : 'Restoring secure session...'}
        </span>
      </div>
    );
  }

  // If error occurred (e.g. account inactive or profile missing)
  if (status === 'ERROR') {
    return (
      <div className="h-screen w-full bg-[#05070c] flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md bg-slate-900 border border-rose-500/30 rounded-2xl p-6 space-y-4 shadow-2xl">
          <h3 className="text-base font-bold text-rose-400">Authentication Restricted</h3>
          <p className="text-xs text-slate-300 leading-relaxed font-mono">
            {authError || 'Your account could not be validated. Please contact your ERP administrator.'}
          </p>
          <a
            href="/"
            onClick={(e) => { e.preventDefault(); window.location.href = '/'; }}
            className="inline-block px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
          >
            Return to Login
          </a>
        </div>
      </div>
    );
  }

  // Allow access if READY and user is present
  const isAuthorized = (status === 'READY' && !!user);
  return isAuthorized ? <Outlet /> : <Navigate to="/" replace />;
}
