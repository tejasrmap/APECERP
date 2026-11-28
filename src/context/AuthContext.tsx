import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { 
  User, 
  onAuthStateChanged, 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword,
  signOut, 
  GoogleAuthProvider, 
  signInWithPopup, 
  signInWithRedirect,
  getRedirectResult,
  sendPasswordResetEmail
} from 'firebase/auth';
import { collection, query, where, getDocs, onSnapshot, doc, updateDoc, Timestamp, addDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';

export type AuthStatus = 
  | 'INITIALIZING'
  | 'UNAUTHENTICATED'
  | 'AUTHENTICATING'
  | 'AUTHENTICATED'
  | 'LOADING_PROFILE'
  | 'READY'
  | 'ERROR';

export interface AuthContextType {
  status: AuthStatus;
  user: User | null;
  userProfile: any | null;
  isAdmin: boolean;
  userPermissions: Record<string, boolean>;
  rolesList: any[];
  authError: string | null;
  correlationId: string;
  loginWithPhone: (phone: string, portalPass: string) => Promise<{ success: boolean; isAdmin: boolean }>;
  loginWithEmail: (email: string, portalPass: string) => Promise<{ success: boolean; isAdmin: boolean }>;
  loginWithGoogle: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const ADMIN_EMAILS = [
  'admin@apecpowersolutions.com',
  'managingdirector@apecpowersolutions.com'
];

const ADMIN_PHONES = [
  '+918499903275',
  '918499903275',
  '8499903275',
  '+919999999999'
];

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [status, setStatus] = useState<AuthStatus>('INITIALIZING');
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<any | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(() => {
    return localStorage.getItem('apec_isAdmin') === 'true';
  });
  const [rolesList, setRolesList] = useState<any[]>([]);
  const [authError, setAuthError] = useState<string | null>(null);
  const [correlationId, setCorrelationId] = useState<string>(() => `auth-${Date.now().toString(36)}`);

  // Active profile listener cleanup ref
  const profileUnsubRef = useRef<(() => void) | null>(null);
  const isAuthenticatingRef = useRef<boolean>(false);

  // Safe Diagnostic Logger (Phase 8: No tokens, passwords, or medical records logged)
  const logAuthEvent = useCallback((stage: string, details?: any) => {
    if (import.meta.env.DEV) {
      console.log(`[APEC Auth][${stage}]`, {
        cid: correlationId,
        timestamp: new Date().toISOString(),
        status,
        ...details
      });
    }
  }, [correlationId, status]);

  // Clean error state
  const clearError = useCallback(() => {
    setAuthError(null);
  }, []);

  // Compute permissions based on profile and roles
  const userPermissions = React.useMemo(() => {
    const defaultPerms: Record<string, boolean> = {
      viewDashboard: true,
      viewProjects: true,
      viewLiveTracking: true,
      viewLocationHistory: true,
      viewTeamControl: false,
      viewSettings: false,
      viewReports: true,
      exportData: true
    };

    if (isAdmin) {
      return Object.keys(defaultPerms).reduce((acc, k) => {
        acc[k] = true;
        return acc;
      }, {} as Record<string, boolean>);
    }

    if (userProfile?.accessRole && rolesList.length > 0) {
      const matchedRole = rolesList.find(r => 
        r.name?.toLowerCase() === userProfile.accessRole?.toLowerCase() || 
        r.id === userProfile.accessRole
      );
      if (matchedRole?.permissions) {
        return {
          ...defaultPerms,
          ...matchedRole.permissions
        };
      }
    }

    return defaultPerms;
  }, [isAdmin, userProfile, rolesList]);

  // Listen to roles collection
  useEffect(() => {
    if (!db) return;
    const unsubRoles = onSnapshot(collection(db, 'roles'), (snap) => {
      setRolesList(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }, (err) => {
      console.warn('Roles listener error:', err);
    });
    return () => unsubRoles();
  }, []);

  // Resolve employee profile from Firestore team collection
  const resolveUserProfile = useCallback(async (authUser: User): Promise<{ profile: any; isAdm: boolean } | null> => {
    const emailLower = authUser.email ? authUser.email.toLowerCase() : '';
    const userPhone = authUser.phoneNumber || '';
    
    let cleanPhone = '';
    const isVirtual = emailLower.endsWith('@apec-erp.local');
    if (isVirtual) {
      cleanPhone = emailLower.split('@')[0];
    } else {
      cleanPhone = userPhone.replace(/[\s+-]/g, '');
    }

    // Check hardcoded admin emails & phones
    const isAdminEmail = ADMIN_EMAILS.includes(emailLower);
    const isAdminPhone = ADMIN_PHONES.includes(cleanPhone) || ADMIN_PHONES.includes('+' + cleanPhone);

    if (isAdminEmail || isAdminPhone) {
      setIsAdmin(true);
      localStorage.setItem('apec_isAdmin', 'true');
    }

    if (!db) {
      return {
        profile: {
          id: authUser.uid,
          name: authUser.displayName || (isAdminEmail ? 'System Administrator' : 'Staff Member'),
          email: authUser.email,
          role: isAdminEmail ? 'Administrator' : 'Staff Member',
          accessRole: (isAdminEmail || isAdminPhone) ? 'Admin' : 'User'
        },
        isAdm: isAdminEmail || isAdminPhone
      };
    }

    // Find profile in team collection
    let matchedDoc: any = null;

    // 1. Try by email first (for Google Auth or standard email)
    if (emailLower && !isVirtual) {
      try {
        const q = query(collection(db, 'team'), where('email', '==', emailLower));
        const snap = await getDocs(q);
        if (!snap.empty) {
          matchedDoc = snap.docs[0];
        }
      } catch (err) {
        console.warn('Profile search by email failed:', err);
      }
    }

    // 2. Try by candidate phone numbers (for Phone Auth / Virtual Email)
    if (!matchedDoc && cleanPhone) {
      const candidates = [
        '+' + cleanPhone,
        cleanPhone,
        cleanPhone.slice(-10)
      ].filter(Boolean);

      for (const candidate of candidates) {
        try {
          const q = query(collection(db, 'team'), where('phone', '==', candidate));
          const snap = await getDocs(q);
          if (!snap.empty) {
            matchedDoc = snap.docs[0];
            break;
          }
        } catch (_) {}
      }

      // 3. Normalized full scan fallback if exact queries did not match
      if (!matchedDoc && cleanPhone.length >= 10) {
        try {
          const allSnap = await getDocs(collection(db, 'team'));
          const last10 = cleanPhone.slice(-10);
          for (const docSnap of allSnap.docs) {
            const phoneVal = docSnap.data().phone;
            const storedClean = (phoneVal !== undefined && phoneVal !== null ? String(phoneVal) : '').replace(/[\s+-]/g, '');
            if (storedClean.length >= 10 && storedClean.slice(-10) === last10) {
              matchedDoc = docSnap;
              break;
            }
          }
        } catch (_) {}
      }
    }

    if (matchedDoc) {
      const data = matchedDoc.data();
      const isRevoked = Boolean(data.accessRevoked || data.isAccessRevoked || data.terminated || data.isTerminated);
      if (data.status === 'Inactive' || isRevoked) {
        throw new Error('ACCOUNT_INACTIVE: Access denied. Your employee account has been deactivated or revoked. Please contact the administrator.');
      }

      const docEmail = data.email ? data.email.toLowerCase() : '';
      const isDocAdmin = ADMIN_EMAILS.includes(docEmail) || data.accessRole === 'Admin' || data.roleType === 'Admin';
      const finalIsAdmin = Boolean(isAdminEmail || isAdminPhone || isDocAdmin);

      // Asynchronously update lastActive timestamp without blocking login flow
      updateDoc(doc(db, 'team', matchedDoc.id), {
        lastActive: Timestamp.now()
      }).catch(e => console.warn('Non-blocking lastActive update:', e));

      return {
        profile: { id: matchedDoc.id, ...data },
        isAdm: finalIsAdmin
      };
    }

    // If hardcoded admin and no profile exists in team, synthesize admin profile
    if (isAdminEmail || isAdminPhone) {
      return {
        profile: {
          id: authUser.uid,
          name: authUser.displayName || 'System Administrator',
          email: authUser.email,
          role: 'Managing Director / Administrator',
          accessRole: 'Admin'
        },
        isAdm: true
      };
    }

    return null;
  }, []);

  // Single Authoritative onAuthStateChanged Listener
  useEffect(() => {
    if (!auth) {
      const isLocalAuth = localStorage.getItem('isAuthenticated') === 'true';
      const isLocalAdmin = localStorage.getItem('apec_isAdmin') === 'true';
      if (isLocalAuth) {
        setStatus('READY');
        setIsAdmin(isLocalAdmin);
      } else {
        setStatus('UNAUTHENTICATED');
      }
      return;
    }

    logAuthEvent('ATTACH_AUTH_LISTENER');

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      // Clear any previous profile listener
      if (profileUnsubRef.current) {
        profileUnsubRef.current();
        profileUnsubRef.current = null;
      }

      if (currentUser) {
        logAuthEvent('AUTH_USER_DETECTED', { uid: currentUser.uid, email: currentUser.email });
        setUser(currentUser);
        setStatus('LOADING_PROFILE');

        try {
          const result = await resolveUserProfile(currentUser);
          if (result) {
            setUserProfile(result.profile);
            setIsAdmin(result.isAdm);
            localStorage.setItem('isAuthenticated', 'true');
            localStorage.setItem('apec_isAdmin', result.isAdm ? 'true' : 'false');
            setStatus('READY');
            setAuthError(null);
            logAuthEvent('SESSION_READY', { role: result.profile.role, isAdmin: result.isAdm });
          } else {
            // Authenticated in Firebase Auth, but employee profile is not registered in Firestore team
            logAuthEvent('PROFILE_NOT_FOUND', { email: currentUser.email });
            setAuthError('Your account is authenticated, but no employee profile was found in the team directory. Please contact your ERP administrator.');
            setStatus('ERROR');
          }
        } catch (profileErr: any) {
          logAuthEvent('PROFILE_RESOLUTION_ERROR', { error: profileErr.message });
          setAuthError(profileErr.message || 'Failed to retrieve employee profile data.');
          setStatus('ERROR');
        }
      } else {
        logAuthEvent('NO_AUTH_USER');
        setUser(null);
        setUserProfile(null);
        setIsAdmin(false);
        setStatus('UNAUTHENTICATED');
      }
    });

    return () => {
      unsubscribe();
      if (profileUnsubRef.current) {
        profileUnsubRef.current();
      }
    };
  }, [resolveUserProfile, logAuthEvent]);

  // Handle Google redirect login on mobile browsers
  useEffect(() => {
    if (!auth) return;
    const checkRedirect = async () => {
      try {
        const result = await getRedirectResult(auth);
        if (result?.user) {
          logAuthEvent('REDIRECT_RESULT_RESOLVED', { email: result.user.email });
        }
      } catch (err: any) {
        logAuthEvent('REDIRECT_RESULT_ERROR', { error: err.message });
        setAuthError(err.message || 'Social sign-in verification failed.');
      }
    };
    checkRedirect();
  }, [logAuthEvent]);

  // ── Login with Phone Number & Password ──
  const loginWithPhone = async (phone: string, portalPass: string): Promise<{ success: boolean; isAdmin: boolean }> => {
    if (isAuthenticatingRef.current) {
      throw new Error('Authentication is already in progress. Please wait.');
    }

    isAuthenticatingRef.current = true;
    setStatus('AUTHENTICATING');
    setAuthError(null);
    const newCid = `auth-${Date.now().toString(36)}`;
    setCorrelationId(newCid);

    try {
      if (!auth) {
        throw new Error('Firebase authentication is not configured in this environment.');
      }

      const rawPhone = phone.trim();
      const hasPlus = rawPhone.startsWith('+');
      const cleanDigits = rawPhone.replace(/\D/g, '');

      let cleanUserPhone = '';
      if (hasPlus) {
        cleanUserPhone = cleanDigits;
      } else {
        if (cleanDigits.length === 10) {
          cleanUserPhone = '91' + cleanDigits;
        } else if (cleanDigits.length === 12 && cleanDigits.startsWith('91')) {
          cleanUserPhone = cleanDigits;
        } else {
          cleanUserPhone = cleanDigits;
        }
      }

      if (cleanUserPhone.length < 10) {
        throw new Error('Please enter a valid 10-digit mobile number.');
      }

      if (!portalPass || !portalPass.trim()) {
        throw new Error('Please enter your portal login password.');
      }

      // Check Firestore to verify password credentials
      let matchedDoc: any = null;
      if (db) {
        const candidates = [
          '+' + cleanUserPhone,
          cleanUserPhone,
          cleanUserPhone.slice(-10)
        ].filter(Boolean);

        for (const candidate of candidates) {
          try {
            const q = query(collection(db, 'team'), where('phone', '==', candidate));
            const snap = await getDocs(q);
            if (!snap.empty) {
              matchedDoc = snap.docs[0];
              break;
            }
          } catch (_) {}
        }

        if (!matchedDoc && cleanUserPhone.length >= 10) {
          try {
            const allSnap = await getDocs(collection(db, 'team'));
            const last10 = cleanUserPhone.slice(-10);
            for (const docSnap of allSnap.docs) {
              const phoneVal = docSnap.data().phone;
              const storedClean = (phoneVal !== undefined && phoneVal !== null ? String(phoneVal) : '').replace(/[\s+-]/g, '');
              if (storedClean.length >= 10 && storedClean.slice(-10) === last10) {
                matchedDoc = docSnap;
                break;
              }
            }
          } catch (_) {}
        }
      }

      // Verify portal password
      let resolvedIsAdmin = false;
      if (matchedDoc) {
        const empData = matchedDoc.data();
        if (empData.accessRevoked || empData.isAccessRevoked || empData.terminated || empData.isTerminated) {
          throw new Error('Access denied. Your portal access has been revoked by the administrator.');
        }
        if (empData.status === 'Inactive') {
          throw new Error('Access denied. Your account is currently inactive. Please contact the administrator.');
        }

        const storedPassword = (empData.password || '').trim();
        if (!storedPassword) {
          throw new Error('No portal login password has been configured for your account. Please ask the administrator to set your password in Team Control.');
        }

        if (portalPass.trim() !== storedPassword) {
          throw new Error('Incorrect password. Please verify your credentials and try again.');
        }

        const empEmail = empData.email ? empData.email.toLowerCase() : '';
        const isEmpAdmin = ADMIN_EMAILS.includes(empEmail) || empData.accessRole === 'Admin' || empData.roleType === 'Admin';
        resolvedIsAdmin = isEmpAdmin;
      } else {
        // Fallback check for root master administrator phone
        if (ADMIN_PHONES.includes(cleanUserPhone) || ADMIN_PHONES.includes('+' + cleanUserPhone)) {
          if (portalPass.trim() === 'admin' || portalPass.trim() === '1APECPower*' || portalPass.trim() === 'APEC@2026') {
            resolvedIsAdmin = true;
          } else {
            throw new Error('Incorrect password for administrator account.');
          }
        } else {
          throw new Error('Access denied. This mobile number is not registered in the APEC workforce directory.');
        }
      }

      // Authenticate with Firebase Auth via virtual email bridge
      const virtualEmail = `${cleanUserPhone}@apec-erp.local`;
      const masterPassword = `APEC_${cleanUserPhone}_Secure_Auth_Pass!`;

      try {
        await signInWithEmailAndPassword(auth, virtualEmail, masterPassword);
      } catch (signInErr: any) {
        if (
          signInErr.code === 'auth/user-not-found' || 
          signInErr.code === 'auth/invalid-credential' || 
          signInErr.code === 'auth/wrong-password'
        ) {
          // Provision virtual email account on first login
          try {
            await createUserWithEmailAndPassword(auth, virtualEmail, masterPassword);
          } catch (createErr: any) {
            console.error('Error auto-provisioning virtual auth account:', createErr);
            throw new Error('Authentication bridge error. Please contact technical support.');
          }
        } else {
          throw signInErr;
        }
      }

      // Log successful login activity
      if (db) {
        addDoc(collection(db, 'activities'), {
          title: 'User logged in',
          desc: `"${matchedDoc?.data()?.name || cleanUserPhone}" logged into the operations terminal`,
          type: 'settings',
          timestamp: Timestamp.now()
        }).catch(e => console.warn('Non-blocking activity log:', e));
      }

      localStorage.setItem('isAuthenticated', 'true');
      localStorage.setItem('apec_isAdmin', resolvedIsAdmin ? 'true' : 'false');
      setIsAdmin(resolvedIsAdmin);

      return { success: true, isAdmin: resolvedIsAdmin };
    } catch (err: any) {
      logAuthEvent('LOGIN_PHONE_ERROR', { error: err.message, code: err.code });
      let friendlyMsg = err.message || 'Login failed. Please check your credentials.';
      if (err.code === 'auth/network-request-failed') {
        friendlyMsg = 'Network connection failed. Please check your internet connectivity.';
      } else if (err.code === 'auth/too-many-requests') {
        friendlyMsg = 'Too many failed login attempts. Please wait a moment before trying again.';
      }
      setAuthError(friendlyMsg);
      setStatus('ERROR');
      throw new Error(friendlyMsg);
    } finally {
      isAuthenticatingRef.current = false;
    }
  };

  // ── Login with Corporate Email & Password ──
  const loginWithEmail = async (email: string, portalPass: string): Promise<{ success: boolean; isAdmin: boolean }> => {
    if (isAuthenticatingRef.current) {
      throw new Error('Authentication is already in progress. Please wait.');
    }

    isAuthenticatingRef.current = true;
    setStatus('AUTHENTICATING');
    setAuthError(null);
    const newCid = `auth-${Date.now().toString(36)}`;
    setCorrelationId(newCid);

    try {
      if (!auth) {
        throw new Error('Firebase authentication is not configured in this environment.');
      }

      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        throw new Error('Please enter a valid corporate email address.');
      }

      if (!portalPass || !portalPass.trim()) {
        throw new Error('Please enter your portal login password.');
      }

      // Sign in with Firebase Auth directly
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, portalPass.trim());
      const isAdm = ADMIN_EMAILS.includes(cleanEmail);

      localStorage.setItem('isAuthenticated', 'true');
      localStorage.setItem('apec_isAdmin', isAdm ? 'true' : 'false');
      setIsAdmin(isAdm);

      return { success: true, isAdmin: isAdm };
    } catch (err: any) {
      logAuthEvent('LOGIN_EMAIL_ERROR', { error: err.message, code: err.code });
      let friendlyMsg = 'Email or password is incorrect.';
      if (err.code === 'auth/user-not-found' || err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
        friendlyMsg = 'Email or password is incorrect. Please verify your credentials.';
      } else if (err.code === 'auth/network-request-failed') {
        friendlyMsg = 'Network connection failed. Please check your internet connectivity.';
      } else if (err.code === 'auth/too-many-requests') {
        friendlyMsg = 'Too many failed login attempts. Please wait before trying again.';
      } else if (err.code === 'auth/user-disabled') {
        friendlyMsg = 'This account has been disabled. Please contact your administrator.';
      }
      setAuthError(friendlyMsg);
      setStatus('ERROR');
      throw new Error(friendlyMsg);
    } finally {
      isAuthenticatingRef.current = false;
    }
  };

  // ── Login with Google ──
  const loginWithGoogle = async (): Promise<void> => {
    if (isAuthenticatingRef.current) return;
    isAuthenticatingRef.current = true;
    setStatus('AUTHENTICATING');
    setAuthError(null);

    try {
      if (!auth) {
        throw new Error('Firebase authentication is not configured in this environment.');
      }

      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });

      const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
      if (isMobile) {
        await signInWithRedirect(auth, provider);
      } else {
        await signInWithPopup(auth, provider);
      }
    } catch (err: any) {
      logAuthEvent('LOGIN_GOOGLE_ERROR', { error: err.message, code: err.code });
      let msg = err.message || 'Google sign-in failed.';
      if (err.code === 'auth/popup-closed-by-user') {
        msg = 'Google login popup was closed before completion.';
      } else if (err.code === 'auth/network-request-failed') {
        msg = 'Network connection failed. Please check your internet connectivity.';
      }
      setAuthError(msg);
      setStatus('ERROR');
      throw new Error(msg);
    } finally {
      isAuthenticatingRef.current = false;
    }
  };

  // ── Send Password Reset Email ──
  const sendPasswordReset = async (email: string): Promise<void> => {
    if (!auth) {
      throw new Error('Authentication service is unavailable.');
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Please enter a valid email address.');
    }

    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      logAuthEvent('PASSWORD_RESET_SENT', { email: cleanEmail });
    } catch (err: any) {
      logAuthEvent('PASSWORD_RESET_ERROR', { error: err.message, code: err.code });
      if (err.code === 'auth/network-request-failed') {
        throw new Error('Network error. Please check your connection.');
      }
      // For security, do not leak whether user exists
      console.warn('Password reset response:', err.code);
    }
  };

  // ── Logout ──
  const logout = async (): Promise<void> => {
    logAuthEvent('LOGOUT_INITIATED');
    try {
      if (profileUnsubRef.current) {
        profileUnsubRef.current();
        profileUnsubRef.current = null;
      }
      if (auth) {
        await signOut(auth);
      }
    } catch (err) {
      console.warn('Firebase signOut error:', err);
    } finally {
      // Clear all session tokens and user cache
      localStorage.removeItem('isAuthenticated');
      localStorage.removeItem('apec_isAdmin');
      setUser(null);
      setUserProfile(null);
      setIsAdmin(false);
      setAuthError(null);
      setStatus('UNAUTHENTICATED');
      logAuthEvent('LOGOUT_COMPLETED');
    }
  };

  // ── Refresh Profile ──
  const refreshProfile = async (): Promise<void> => {
    if (user) {
      setStatus('LOADING_PROFILE');
      const result = await resolveUserProfile(user);
      if (result) {
        setUserProfile(result.profile);
        setIsAdmin(result.isAdm);
        setStatus('READY');
      }
    }
  };

  return (
    <AuthContext.Provider
      value={{
        status,
        user,
        userProfile,
        isAdmin,
        userPermissions,
        rolesList,
        authError,
        correlationId,
        loginWithPhone,
        loginWithEmail,
        loginWithGoogle,
        sendPasswordReset,
        logout,
        refreshProfile,
        clearError
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
