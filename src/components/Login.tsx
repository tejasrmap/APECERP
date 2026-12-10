import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Phone, Mail, ArrowRight, CheckCircle2, Loader2, Shield, Lock, KeyRound, X, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import SecureSessionLoader from './SecureSessionLoader';
import ErrorBoundary from './common/ErrorBoundary';
import { SantaHat, ChristmasSnowOverlay, ChristmasHeaderGarland, ChristmasTreeWidget } from './christmas';

export default function Login() {
  const navigate = useNavigate();
  const { loginWithPhone, loginWithEmail, loginWithGoogle, sendPasswordReset, logout, status, isAdmin, authError, profileErrorCode } = useAuth();
  const blockedPortalNotice =
    status === 'PROFILE_ERROR' && (profileErrorCode === 'ACCOUNT_INACTIVE' || profileErrorCode === 'ACCOUNT_REVOKED')
      ? authError || 'Your employee account has been disabled or revoked by administration.'
      : '';

  const [loginMethod, setLoginMethod] = useState<'phone' | 'email'>('phone');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localLoading, setLocalLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // Forgot password modal state
  const [isForgotOpen, setIsForgotOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(false);
  const [resetError, setResetError] = useState('');

  // Automatically route authenticated users to their authorized workspace
  useEffect(() => {
    if (status === 'READY') {
      navigate(isAdmin ? '/dashboard' : '/dashboard/my-profile', { replace: true });
    }
  }, [status, isAdmin, navigate]);

  const handlePhoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone.trim() || !password) return;
    setErrorMessage('');
    setLocalLoading(true);

    try {
      await loginWithPhone(phone, password);
    } catch (err: any) {
      setErrorMessage(err.message || 'Authentication failed. Please verify credentials.');
    } finally {
      setLocalLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setErrorMessage('');
    setLocalLoading(true);

    try {
      await loginWithEmail(email, password);
    } catch (err: any) {
      setErrorMessage(err.message || 'Authentication failed. Please verify credentials.');
    } finally {
      setLocalLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMessage('');
    setLocalLoading(true);
    try {
      await loginWithGoogle();
    } catch (err: any) {
      setErrorMessage(err.message || 'Google sign-in could not be completed.');
    } finally {
      setLocalLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmail.trim()) return;
    setResetError('');
    setResetSuccess(false);
    setResetLoading(true);

    try {
      await sendPasswordReset(resetEmail.trim());
      setResetSuccess(true);
    } catch (err: any) {
      setResetError(err.message || 'Failed to send password reset email. Verify the email address.');
    } finally {
      setResetLoading(false);
    }
  };

  if (status === 'INITIALIZING' || (status === 'LOADING_PROFILE' && !localLoading) || status === 'READY') {
    return (
      <SecureSessionLoader subTitle="Restoring your authenticated session and workspace..." />
    );
  }

  const isAuthenticating = localLoading || status === 'AUTHENTICATING' || status === 'LOADING_PROFILE';
  const isSuccess = status === 'AUTHENTICATED';

  return (
    <div 
      className="min-h-[100dvh] w-full bg-[#05070c] flex flex-col justify-center items-center px-4 py-6 sm:p-8 relative overflow-x-hidden font-sans selection:bg-cyan-500/15 selection:text-cyan-400"
      style={{
        paddingTop: 'max(1.25rem, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'max(1rem, env(safe-area-inset-left, 0px))',
        paddingRight: 'max(1rem, env(safe-area-inset-right, 0px))'
      }}
    >
      {/* Background Ambience - Zero-Blur Radial Gradients for 60fps Android WebView */}
      <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none" style={{ contain: 'strict' }}>
        <div
          className="absolute top-[-20%] left-[-20%] w-[60%] h-[60%] rounded-full pointer-events-none"
          style={{ background: 'radial-gradient(circle, rgba(6, 182, 212, 0.14) 0%, rgba(6, 182, 212, 0.03) 45%, transparent 70%)' }}
        />
        <div
          className="absolute bottom-[-20%] right-[-20%] w-[70%] h-[70%] rounded-full pointer-events-none"
          style={{ background: 'radial-gradient(circle, rgba(244, 63, 94, 0.09) 0%, rgba(244, 63, 94, 0.02) 50%, transparent 70%)' }}
        />
        <div 
          className="absolute inset-0 opacity-40" 
          style={{ 
            backgroundImage: 'radial-gradient(rgba(6, 182, 212, 0.15) 1px, transparent 1px)', 
            backgroundSize: '24px 24px' 
          }} 
        />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_30%,#05070c_80%)]" />
      </div>

      {/* Global Christmas Crystal Snowfall & Header Garland (Isolated & Print-Excluded) */}
      <div className="apec-festive-no-print print:hidden">
        <ErrorBoundary fallback={null}>
          <ChristmasHeaderGarland />
          <ChristmasSnowOverlay />
          <ChristmasTreeWidget />
        </ErrorBoundary>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="w-full max-w-md glass-card border border-white/8 rounded-2xl shadow-[0_12px_40px_rgba(0,0,0,0.4)] overflow-hidden relative z-10"
      >
        <div className="h-1.5 bg-gradient-to-r from-rose-600 via-cyan-500 to-cyan-400" />

        <div className="p-5 sm:p-8 flex flex-col justify-center">
          <AnimatePresence mode="wait">
            {!isSuccess ? (
              <motion.div
                key="login-form"
                initial={{ opacity: 0, x: -15 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 15 }}
                transition={{ duration: 0.25 }}
                className="flex-1 flex flex-col justify-center"
              >
                <div className="text-center mb-6">
                  <div className="relative w-16 h-16 rounded-full bg-slate-900 border border-slate-700/80 flex items-center justify-center mx-auto mb-3 shadow-md shrink-0">
                    <div className="w-full h-full rounded-full overflow-hidden p-1 flex items-center justify-center">
                      <img 
                        src="/logo.jpeg" 
                        alt="APEC Logo" 
                        width="64"
                        height="64"
                        className="w-full h-full object-contain" 
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src = '/logo.png';
                        }}
                      />
                    </div>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-100 tracking-tight inline-flex items-baseline justify-center">
                    <span className="relative inline-block">
                      <SantaHat size="letterALg" />
                      A
                    </span>
                    <span>PEC ERP Portal</span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">Enterprise Operations &amp; Workforce Management</p>
                </div>

                {blockedPortalNotice && (
                  <div className="mb-4 text-rose-300 text-xs font-semibold bg-rose-950/35 py-2.5 px-3 rounded-xl border border-rose-500/35 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-left">
                      <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                      <span>{blockedPortalNotice}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => logout()}
                      className="text-[10.5px] font-bold uppercase tracking-wider px-2 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 shrink-0 cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                )}

                {/* Login Method Selector */}
                <div className="flex bg-slate-900/80 p-1 rounded-xl border border-slate-800 mb-5">
                  <button
                    type="button"
                    onClick={() => { setLoginMethod('phone'); setErrorMessage(''); }}
                    className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      loginMethod === 'phone'
                        ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Phone className="w-3.5 h-3.5" />
                    Mobile Number
                  </button>
                  <button
                    type="button"
                    onClick={() => { setLoginMethod('email'); setErrorMessage(''); }}
                    className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      loginMethod === 'email'
                        ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Corporate Email
                  </button>
                </div>

                {loginMethod === 'phone' ? (
                  <form onSubmit={handlePhoneSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider ml-1">Phone Number</label>
                      <div className="relative flex items-center">
                        <Phone className="absolute left-3.5 w-5 h-5 text-slate-500 pointer-events-none" />
                        <span className="absolute left-11 text-sm text-slate-400 font-semibold select-none border-r border-slate-800/80 pr-2.5">
                          +91
                        </span>
                        <input
                          type="tel"
                          inputMode="numeric"
                          autoComplete="tel-national"
                          value={phone}
                          onChange={(e) => {
                            const rawDigits = e.target.value.replace(/\D/g, '');
                            const normalized =
                              (rawDigits.length === 12 && rawDigits.startsWith('91')) ||
                              (rawDigits.length === 11 && rawDigits.startsWith('0'))
                                ? rawDigits.slice(-10)
                                : rawDigits.slice(0, 10);
                            setPhone(normalized);
                            setErrorMessage('');
                          }}
                          placeholder="98765 43210"
                          required
                          disabled={isAuthenticating}
                          style={{ paddingLeft: '88px' }}
                          className="w-full bg-slate-950/40 border border-slate-800 text-slate-100 rounded-xl py-3.5 pr-4 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500/25 transition-all placeholder:text-slate-650 disabled:opacity-50 text-sm shadow-[0_2px_8px_rgba(0,0,0,0.2)]"
                        />
                      </div>
                      <p className="text-[10px] text-slate-500 ml-1">Enter your 10-digit registered mobile number.</p>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between ml-1">
                        <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Password</label>
                        <button
                          type="button"
                          onClick={() => {
                            setIsForgotOpen(true);
                            setResetSuccess(false);
                            setResetError('');
                          }}
                          className="text-[11px] text-cyan-400 hover:text-cyan-300 font-medium transition-colors cursor-pointer"
                        >
                          Forgot Password?
                        </button>
                      </div>
                      <div className="relative flex items-center">
                        <Lock className="absolute left-3.5 w-5 h-5 text-slate-500 pointer-events-none" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            setErrorMessage('');
                          }}
                          placeholder="Password"
                          required
                          disabled={isAuthenticating}
                          className="w-full bg-slate-950/40 border border-slate-800 text-slate-100 rounded-xl py-3.5 pl-11 pr-11 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500/25 transition-all placeholder:text-slate-650 disabled:opacity-50 text-sm shadow-[0_2px_8px_rgba(0,0,0,0.2)]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-3.5 p-1 text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                          tabIndex={-1}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {errorMessage && (
                      <div className="text-rose-400 text-xs font-semibold text-center bg-rose-950/30 py-2.5 px-3 rounded-xl border border-rose-500/30 flex items-center gap-2 justify-center">
                        <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                        <span>{errorMessage}</span>
                      </div>
                    )}

                    <div className="space-y-3 pt-2">
                      <button
                        type="submit"
                        disabled={isAuthenticating || !phone || !password}
                        className="w-full bg-gradient-to-r from-cyan-500 to-cyan-400 hover:from-cyan-400 hover:to-cyan-300 text-slate-950 font-extrabold py-3.5 rounded-xl transition-all relative overflow-hidden group flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed shadow-[0_4px_14px_rgba(6,182,212,0.3)] hover:shadow-[0_4px_20px_rgba(6,182,212,0.45)] cursor-pointer"
                      >
                        {isAuthenticating ? (
                          <Loader2 className="w-5 h-5 animate-spin text-slate-950" />
                        ) : (
                          <>
                            Sign In
                            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                          </>
                        )}
                      </button>

                      <div className="relative my-3 flex items-center justify-center">
                        <div className="absolute inset-0 flex items-center">
                          <span className="w-full border-t border-slate-800" />
                        </div>
                        <span className="relative bg-[#090d16] px-3 text-xs uppercase text-slate-500 font-bold tracking-wider">Or</span>
                      </div>

                      <button
                        type="button"
                        onClick={handleGoogleSignIn}
                        disabled={isAuthenticating}
                        className="w-full bg-slate-900/60 hover:bg-slate-900/90 border border-slate-800 hover:border-slate-700 text-slate-200 font-bold py-3.5 rounded-xl transition-all flex items-center justify-center gap-3 disabled:opacity-50 text-sm shadow-[0_2px_8px_rgba(0,0,0,0.1)] cursor-pointer"
                      >
                        <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
                          <path fill="#EA4335" d="M5.266 9.765A7.077 7.077 0 0 1 12 4.909c1.69 0 3.218.6 4.418 1.582L19.91 3C17.782 1.145 15.055 0 12 0 7.27 0 3.16 2.682 1.077 6.618l4.189 3.147z" />
                          <path fill="#4285F4" d="M24 12.273c0-.818-.082-1.609-.218-2.386H12v4.527h6.75A5.764 5.764 0 0 1 16.27 18.25l3.86 3.003c2.259-2.091 3.87-5.164 3.87-8.98z" />
                          <path fill="#FBBC05" d="M5.266 14.235L1.077 17.38c2.083 3.937 6.192 6.62 10.923 6.62 3.055 0 5.864-1.009 7.945-2.747l-3.86-3.003c-1.1.736-2.5 1.182-4.085 1.182-4.227 0-7.8-2.855-9.082-6.764z" />
                          <path fill="#34A853" d="M12 19.432c-1.585 0-2.985-.446-4.085-1.182l-3.86 3.003C6.136 22.991 8.945 24 12 24c4.73 0 8.84-2.683 10.923-6.62l-4.189-3.145c-1.282 3.909-4.855 6.764-9.082 6.764z" />
                        </svg>
                        Sign In with Google
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleEmailSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider ml-1">Email Address</label>
                      <div className="relative flex items-center">
                        <Mail className="absolute left-3.5 w-5 h-5 text-slate-500 pointer-events-none" />
                        <input
                          type="email"
                          inputMode="email"
                          autoComplete="email"
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            setErrorMessage('');
                          }}
                          placeholder="name@apecpowersolutions.com"
                          required
                          disabled={isAuthenticating}
                          className="w-full bg-slate-950/40 border border-slate-800 text-slate-100 rounded-xl py-3.5 pl-11 pr-4 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500/25 transition-all placeholder:text-slate-650 disabled:opacity-50 text-sm shadow-[0_2px_8px_rgba(0,0,0,0.2)]"
                        />
                      </div>
                      <p className="text-[10px] text-slate-500 ml-1">Enter your registered corporate or personal email.</p>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between ml-1">
                        <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Password</label>
                        <button
                          type="button"
                          onClick={() => {
                            setIsForgotOpen(true);
                            setResetEmail(email);
                            setResetSuccess(false);
                            setResetError('');
                          }}
                          className="text-[11px] text-cyan-400 hover:text-cyan-300 font-medium transition-colors cursor-pointer"
                        >
                          Forgot Password?
                        </button>
                      </div>
                      <div className="relative flex items-center">
                        <Lock className="absolute left-3.5 w-5 h-5 text-slate-500 pointer-events-none" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            setErrorMessage('');
                          }}
                          placeholder="Password"
                          required
                          disabled={isAuthenticating}
                          className="w-full bg-slate-950/40 border border-slate-800 text-slate-100 rounded-xl py-3.5 pl-11 pr-11 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500/25 transition-all placeholder:text-slate-650 disabled:opacity-50 text-sm shadow-[0_2px_8px_rgba(0,0,0,0.2)]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-3.5 p-1 text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                          tabIndex={-1}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {errorMessage && (
                      <div className="text-rose-400 text-xs font-semibold text-center bg-rose-950/30 py-2.5 px-3 rounded-xl border border-rose-500/30 flex items-center gap-2 justify-center">
                        <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                        <span>{errorMessage}</span>
                      </div>
                    )}

                    <div className="space-y-3 pt-2">
                      <button
                        type="submit"
                        disabled={isAuthenticating || !email || !password}
                        className="w-full bg-gradient-to-r from-cyan-500 to-cyan-400 hover:from-cyan-400 hover:to-cyan-300 text-slate-950 font-extrabold py-3.5 rounded-xl transition-all relative overflow-hidden group flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed shadow-[0_4px_14px_rgba(6,182,212,0.3)] hover:shadow-[0_4px_20px_rgba(6,182,212,0.45)] cursor-pointer"
                      >
                        {isAuthenticating ? (
                          <Loader2 className="w-5 h-5 animate-spin text-slate-950" />
                        ) : (
                          <>
                            Sign In with Email
                            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                          </>
                        )}
                      </button>

                      <div className="relative my-3 flex items-center justify-center">
                        <div className="absolute inset-0 flex items-center">
                          <span className="w-full border-t border-slate-800" />
                        </div>
                        <span className="relative bg-[#090d16] px-3 text-xs uppercase text-slate-500 font-bold tracking-wider">Or</span>
                      </div>

                      <button
                        type="button"
                        onClick={handleGoogleSignIn}
                        disabled={isAuthenticating}
                        className="w-full bg-slate-900/60 hover:bg-slate-900/90 border border-slate-800 hover:border-slate-700 text-slate-200 font-bold py-3.5 rounded-xl transition-all flex items-center justify-center gap-3 disabled:opacity-50 text-sm shadow-[0_2px_8px_rgba(0,0,0,0.1)] cursor-pointer"
                      >
                        <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
                          <path fill="#EA4335" d="M5.266 9.765A7.077 7.077 0 0 1 12 4.909c1.69 0 3.218.6 4.418 1.582L19.91 3C17.782 1.145 15.055 0 12 0 7.27 0 3.16 2.682 1.077 6.618l4.189 3.147z" />
                          <path fill="#4285F4" d="M24 12.273c0-.818-.082-1.609-.218-2.386H12v4.527h6.75A5.764 5.764 0 0 1 16.27 18.25l3.86 3.003c2.259-2.091 3.87-5.164 3.87-8.98z" />
                          <path fill="#FBBC05" d="M5.266 14.235L1.077 17.38c2.083 3.937 6.192 6.62 10.923 6.62 3.055 0 5.864-1.009 7.945-2.747l-3.86-3.003c-1.1.736-2.5 1.182-4.085 1.182-4.227 0-7.8-2.855-9.082-6.764z" />
                          <path fill="#34A853" d="M12 19.432c-1.585 0-2.985-.446-4.085-1.182l-3.86 3.003C6.136 22.991 8.945 24 12 24c4.73 0 8.84-2.683 10.923-6.62l-4.189-3.145c-1.282 3.909-4.855 6.764-9.082 6.764z" />
                        </svg>
                        Sign In with Google
                      </button>
                    </div>
                  </form>
                )}
              </motion.div>
            ) : (
              <motion.div
                key="login-success"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
                className="flex-1 flex flex-col items-center justify-center text-center py-6"
              >
                <div className="w-20 h-20 rounded-full bg-emerald-950/20 border border-emerald-500/20 flex items-center justify-center mb-6 relative shadow-sm">
                  <motion.div 
                    animate={{ rotate: 360 }}
                    transition={{ duration: 3, repeat: Infinity, ease: "linear" }}
                    className="absolute inset-0 rounded-full border border-emerald-500/30 border-t-transparent border-l-transparent"
                  />
                  <CheckCircle2 className="w-10 h-10 text-emerald-500" />
                </div>
                
                <h2 className="text-2xl font-bold text-slate-100 tracking-tight mb-2">Access Granted</h2>
                <p className="text-sm text-slate-400 mb-6">Welcome to APEC ERP Portal</p>
                
                <div className="flex items-center gap-2 text-slate-500 text-xs mt-4">
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                  Loading authorized workspace...
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {!isSuccess && (
            <div className="mt-6 text-center border-t border-slate-800/80 pt-3">
              <p className="text-[11px] text-slate-500 flex items-center justify-center gap-1.5 font-medium">
                <Shield className="w-3.5 h-3.5 text-slate-500" /> Secure Multi-Factor Session Verification
              </p>
            </div>
          )}
        </div>
      </motion.div>

      {/* Forgot Password Modal */}
      <AnimatePresence>
        {isForgotOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md bg-[#0a0f1d] border border-slate-800 rounded-2xl shadow-2xl p-6 relative overflow-hidden"
            >
              <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                    <KeyRound className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-100">Reset Portal Password</h3>
                    <p className="text-[11px] text-slate-400">Receive password recovery instructions</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsForgotOpen(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {resetSuccess ? (
                <div className="py-6 text-center space-y-4">
                  <div className="w-14 h-14 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 mx-auto flex items-center justify-center">
                    <CheckCircle2 className="w-7 h-7" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-200">Reset Email Dispatched</h4>
                    <p className="text-xs text-slate-400 mt-1 max-w-xs mx-auto">
                      If an account exists for <span className="text-cyan-400 font-semibold">{resetEmail}</span>, a password reset link has been dispatched.
                    </p>
                  </div>
                  <button
                    onClick={() => setIsForgotOpen(false)}
                    className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              ) : (
                <form onSubmit={handleResetPassword} className="space-y-4 pt-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider ml-1">Email Address</label>
                    <div className="relative flex items-center">
                      <Mail className="absolute left-3.5 w-4 h-4 text-slate-500 pointer-events-none" />
                      <input
                        type="email"
                        autoComplete="email"
                        value={resetEmail}
                        onChange={(e) => {
                          setResetEmail(e.target.value);
                          setResetError('');
                        }}
                        placeholder="yourname@apecpowersolutions.com"
                        required
                        disabled={resetLoading}
                        className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-3 pl-10 pr-4 text-sm focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500/20"
                      />
                    </div>
                    <p className="text-[10px] text-slate-500 ml-1">
                      For mobile login accounts, contact your administrator in Team Control to reset your password.
                    </p>
                  </div>

                  {resetError && (
                    <div className="text-rose-400 text-xs font-semibold bg-rose-950/30 py-2 px-3 rounded-lg border border-rose-500/30 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{resetError}</span>
                    </div>
                  )}

                  <div className="flex gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsForgotOpen(false)}
                      disabled={resetLoading}
                      className="flex-1 py-3 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 text-xs font-semibold hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={resetLoading || !resetEmail}
                      className="flex-1 py-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      {resetLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Send Reset Link'}
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <div className="text-[10px] text-slate-500 font-medium tracking-wider uppercase mt-6 relative z-10 flex flex-col sm:flex-row items-center gap-1.5 sm:gap-3 text-center">
        <span>&copy; {new Date().getFullYear()} APEC Power Solutions. All rights reserved.</span>
        <span className="hidden sm:inline text-slate-700">•</span>
        <a 
          href="/privacy-policy" 
          onClick={(e) => { e.preventDefault(); navigate('/privacy-policy'); }}
          className="text-slate-400 hover:text-cyan-400 transition-colors underline underline-offset-2 cursor-pointer"
        >
          Privacy Policy
        </a>
        
      </div>
    </div>
  );
}
