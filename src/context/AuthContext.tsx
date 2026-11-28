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
import { 
  collection, 
  query, 
  where, 
  getDocs, 
  getDoc,
  limit,
  onSnapshot, 
  doc, 
  updateDoc, 
  Timestamp, 
  addDoc 
} from 'firebase/firestore';
import { auth, db } from '../firebase';

export type AuthStatus = 
  | 'INITIALIZING'
  | 'UNAUTHENTICATED'
  | 'AUTHENTICATING'
  | 'AUTHENTICATED'
  | 'LOADING_PROFILE'
  | 'READY'
  | 'PROFILE_ERROR'
  | 'ERROR';

export type ProfileErrorCode = 
  | 'NETWORK_TIMEOUT'
  | 'NETWORK_OFFLINE'
  | 'PROFILE_NOT_FOUND'
  | 'ACCOUNT_INACTIVE'
  | 'ACCOUNT_REVOKED'
  | 'PERMISSION_DENIED'
  | 'MALFORMED_DATA'
  | 'UNKNOWN_ERROR';

export interface AuthDiagnostic {
  errorCode: ProfileErrorCode | null;
  message: string;
  stage: string;
  timestamp: string;
  correlationId: string;
  isOnline: boolean;
  uid?: string;
  email?: string;
}

export interface AuthContextType {
  status: AuthStatus;
  user: User | null;
  userProfile: any | null;
  isAdmin: boolean;
  userPermissions: Record<string, boolean>;
  rolesList: any[];
  authError: string | null;
  profileErrorCode: ProfileErrorCode | null;
  diagnosticInfo: AuthDiagnostic | null;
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

/**
 * Bounds any Promise with an absolute timeout limit.
 * Used to prevent Firebase network calls or IndexedDB transaction locks from stalling indefinitely.
 */
function withTimeout<T>(promise: Promise<T>, timeoutMs: number, operationLabel = 'Operation'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const timeoutErr: any = new Error(`TIMEOUT: ${operationLabel} exceeded ${timeoutMs}ms limit.`);
      timeoutErr.code = 'NETWORK_TIMEOUT';
      reject(timeoutErr);
    }, timeoutMs);

    promise
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [status, setStatus] = useState<AuthStatus>('INITIALIZING');
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<any | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(() => {
    return localStorage.getItem('apec_isAdmin') === 'true';
  });
  const [rolesList, setRolesList] = useState<any[]>([]);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profileErrorCode, setProfileErrorCode] = useState<ProfileErrorCode | null>(null);
  const [diagnosticInfo, setDiagnosticInfo] = useState<AuthDiagnostic | null>(null);
  const [correlationId, setCorrelationId] = useState<string>(() => `auth-${Date.now().toString(36)}`);

  // Active profile listener cleanup ref
  const profileUnsubRef = useRef<(() => void) | null>(null);
  const isAuthenticatingRef = useRef<boolean>(false);
  
  // Stale-execution & race-condition cancellation counter
  const profileResolutionCounterRef = useRef<number>(0);
  const loadingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Safe Diagnostic Logger: Never logs passwords, auth tokens, or private medical details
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
    setProfileErrorCode(null);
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

  /**
   * Authoritative Employee Profile Resolution:
   * Resolves the verified employee profile from Firestore `team` collection.
   * Employs a multi-strategy lookup: Direct doc(team, uid) -> where('uid', uid) -> where('email', email) -> where('phone', phone) -> Scan.
   * All network calls are strictly bounded by timeout to prevent permanent UI lockup.
   */
  const resolveUserProfile = useCallback(async (authUser: User): Promise<{ profile: any; isAdm: boolean }> => {
    // Check if network is offline
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const offlineErr: any = new Error('NETWORK_OFFLINE: Device is currently offline. Please check your internet connection.');
      offlineErr.code = 'NETWORK_OFFLINE';
      throw offlineErr;
    }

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

    // If Firestore database is not configured (e.g. mock or test environment)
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

    let matchedDoc: any = null;

    // Strategy 1: Direct document lookup by authUser.uid (Fastest, O(1), no collection scan)
    if (authUser.uid) {
      try {
        const directDocRef = doc(db, 'team', authUser.uid);
        const directSnap = await withTimeout(getDoc(directDocRef), 3500, 'Direct UID document lookup');
        if (directSnap.exists()) {
          matchedDoc = directSnap;
        }
      } catch (err: any) {
        if (err?.code === 'permission-denied') {
          const permErr: any = new Error('PERMISSION_DENIED: Access to employee directory denied by security rules.');
          permErr.code = 'PERMISSION_DENIED';
          throw permErr;
        }
        logAuthEvent('DIRECT_UID_LOOKUP_FAILED', { error: err?.message });
      }
    }

    // Strategy 2: Query by uid field in team collection
    if (!matchedDoc && authUser.uid) {
      try {
        const qUid = query(collection(db, 'team'), where('uid', '==', authUser.uid), limit(1));
        const snapUid = await withTimeout(getDocs(qUid), 3500, 'Query by uid field');
        if (!snapUid.empty) {
          matchedDoc = snapUid.docs[0];
        }
      } catch (err: any) {
        if (err?.code === 'permission-denied') {
          const permErr: any = new Error('PERMISSION_DENIED: Access to employee directory denied by security rules.');
          permErr.code = 'PERMISSION_DENIED';
          throw permErr;
        }
        logAuthEvent('UID_FIELD_QUERY_FAILED', { error: err?.message });
      }
    }

    // Strategy 3: Query by email (for standard Email login or Google Sign-In)
    if (!matchedDoc && emailLower && !isVirtual) {
      try {
        const qEmail = query(collection(db, 'team'), where('email', '==', emailLower), limit(1));
        const snapEmail = await withTimeout(getDocs(qEmail), 3500, 'Query by email');
        if (!snapEmail.empty) {
          matchedDoc = snapEmail.docs[0];
        }
      } catch (err: any) {
        if (err?.code === 'permission-denied') {
          const permErr: any = new Error('PERMISSION_DENIED: Access to employee directory denied by security rules.');
          permErr.code = 'PERMISSION_DENIED';
          throw permErr;
        }
        logAuthEvent('EMAIL_QUERY_FAILED', { error: err?.message });
      }
    }

    // Strategy 4: Query by phone number variations (for Phone Login / Virtual Auth)
    if (!matchedDoc && cleanPhone) {
      const candidates = [
        '+' + cleanPhone,
        cleanPhone,
        cleanPhone.slice(-10)
      ].filter(Boolean);

      for (const candidate of candidates) {
        try {
          const qPhone = query(collection(db, 'team'), where('phone', '==', candidate), limit(1));
          const snapPhone = await withTimeout(getDocs(qPhone), 3000, `Query by phone candidate ${candidate}`);
          if (!snapPhone.empty) {
            matchedDoc = snapPhone.docs[0];
            break;
          }
        } catch (err: any) {
          if (err?.code === 'permission-denied') {
            const permErr: any = new Error('PERMISSION_DENIED: Access to employee directory denied by security rules.');
            permErr.code = 'PERMISSION_DENIED';
            throw permErr;
          }
        }
      }
    }

    // Strategy 5: Normalized scan fallback (only if exact queries missed and phone is available)
    if (!matchedDoc && cleanPhone.length >= 10) {
      try {
        const allSnap = await withTimeout(getDocs(collection(db, 'team')), 5000, 'Team collection scan fallback');
        const last10 = cleanPhone.slice(-10);
        for (const docSnap of allSnap.docs) {
          const phoneVal = docSnap.data().phone;
          const storedClean = (phoneVal !== undefined && phoneVal !== null ? String(phoneVal) : '').replace(/[\s+-]/g, '');
          if (storedClean.length >= 10 && storedClean.slice(-10) === last10) {
            matchedDoc = docSnap;
            break;
          }
        }
      } catch (err: any) {
        if (err?.code === 'permission-denied') {
          const permErr: any = new Error('PERMISSION_DENIED: Access to employee directory denied by security rules.');
          permErr.code = 'PERMISSION_DENIED';
          throw permErr;
        }
        logAuthEvent('PHONE_SCAN_FALLBACK_FAILED', { error: err?.message });
      }
    }

    // If an employee profile document was matched
    if (matchedDoc) {
      const data = matchedDoc.data() || {};
      
      // Verification of account active status
      const isRevoked = Boolean(data.accessRevoked || data.isAccessRevoked || data.terminated || data.isTerminated);
      if (isRevoked) {
        const revokedErr: any = new Error('ACCOUNT_REVOKED: Access denied. Your employee portal access has been revoked by administration.');
        revokedErr.code = 'ACCOUNT_REVOKED';
        throw revokedErr;
      }

      if (data.status === 'Inactive') {
        const inactiveErr: any = new Error('ACCOUNT_INACTIVE: Access denied. Your employee account is currently inactive. Please contact administration.');
        inactiveErr.code = 'ACCOUNT_INACTIVE';
        throw inactiveErr;
      }

      const docEmail = data.email ? data.email.toLowerCase() : '';
      const isDocAdmin = ADMIN_EMAILS.includes(docEmail) || data.accessRole === 'Admin' || data.roleType === 'Admin';
      const finalIsAdmin = Boolean(isAdminEmail || isAdminPhone || isDocAdmin);

      // Asynchronously update lastActive timestamp without blocking the login flow
      updateDoc(doc(db, 'team', matchedDoc.id), {
        lastActive: Timestamp.now()
      }).catch(e => console.warn('Non-blocking lastActive update:', e));

      return {
        profile: {
          id: matchedDoc.id,
          name: data.name || data.fullName || authUser.displayName || 'Staff Member',
          role: data.role || data.accessRole || 'Staff Member',
          ...data
        },
        isAdm: finalIsAdmin
      };
    }

    // Fallback for designated system administrators without an explicit team record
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

    // No matching employee profile exists
    const notFoundErr: any = new Error('PROFILE_NOT_FOUND: Authenticated successfully, but no matching employee profile was found in the workforce directory. Please contact your administrator.');
    notFoundErr.code = 'PROFILE_NOT_FOUND';
    throw notFoundErr;
  }, [logAuthEvent]);

  // Single Authoritative onAuthStateChanged Listener with Stale-Request Guard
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
        const currentResId = ++profileResolutionCounterRef.current;
        logAuthEvent('AUTH_USER_DETECTED', { uid: currentUser.uid, email: currentUser.email, resId: currentResId });
        setUser(currentUser);
        setStatus('LOADING_PROFILE');
        setAuthError(null);
        setProfileErrorCode(null);

        // Safety timeout guard: transition to PROFILE_ERROR if resolveUserProfile stalls > 14 seconds
        if (loadingTimerRef.current) clearTimeout(loadingTimerRef.current);
        loadingTimerRef.current = setTimeout(() => {
          if (profileResolutionCounterRef.current === currentResId) {
            logAuthEvent('PROFILE_TIMEOUT_SAFETY_TRIGGERED', { uid: currentUser.uid });
            const isOff = typeof navigator !== 'undefined' && navigator.onLine === false;
            const code: ProfileErrorCode = isOff ? 'NETWORK_OFFLINE' : 'NETWORK_TIMEOUT';
            const msg = isOff 
              ? 'Your device is currently offline. Please reconnect to the internet.' 
              : 'Profile resolution timed out. Network connection may be slow or unstable.';
            
            setProfileErrorCode(code);
            setAuthError(msg);
            setDiagnosticInfo({
              errorCode: code,
              message: msg,
              stage: 'SAFETY_TIMEOUT_EXCEEDED',
              timestamp: new Date().toISOString(),
              correlationId,
              isOnline: !isOff,
              uid: currentUser.uid,
              email: currentUser.email || undefined
            });
            setStatus('PROFILE_ERROR');
          }
        }, 14000);

        try {
          const result = await resolveUserProfile(currentUser);

          // Clear safety timer
          if (loadingTimerRef.current) {
            clearTimeout(loadingTimerRef.current);
            loadingTimerRef.current = null;
          }

          // Guard against stale asynchronous resolution
          if (profileResolutionCounterRef.current !== currentResId) {
            logAuthEvent('STALE_AUTH_RESULT_DISCARDED', { currentResId });
            return;
          }

          setUserProfile(result.profile);
          setIsAdmin(result.isAdm);
          localStorage.setItem('isAuthenticated', 'true');
          localStorage.setItem('apec_isAdmin', result.isAdm ? 'true' : 'false');
          setStatus('READY');
          setAuthError(null);
          setProfileErrorCode(null);
          setDiagnosticInfo(null);
          logAuthEvent('SESSION_READY', { role: result.profile.role, isAdmin: result.isAdm });
        } catch (profileErr: any) {
          if (loadingTimerRef.current) {
            clearTimeout(loadingTimerRef.current);
            loadingTimerRef.current = null;
          }

          if (profileResolutionCounterRef.current !== currentResId) return;

          logAuthEvent('PROFILE_RESOLUTION_ERROR', { error: profileErr.message, code: profileErr.code });
          
          const rawCode = profileErr?.code || '';
          let resolvedCode: ProfileErrorCode = 'UNKNOWN_ERROR';
          if (rawCode === 'NETWORK_TIMEOUT' || profileErr.message?.includes('TIMEOUT')) resolvedCode = 'NETWORK_TIMEOUT';
          else if (rawCode === 'NETWORK_OFFLINE' || profileErr.message?.includes('NETWORK_OFFLINE')) resolvedCode = 'NETWORK_OFFLINE';
          else if (rawCode === 'PROFILE_NOT_FOUND' || profileErr.message?.includes('PROFILE_NOT_FOUND')) resolvedCode = 'PROFILE_NOT_FOUND';
          else if (rawCode === 'ACCOUNT_INACTIVE' || profileErr.message?.includes('ACCOUNT_INACTIVE')) resolvedCode = 'ACCOUNT_INACTIVE';
          else if (rawCode === 'ACCOUNT_REVOKED' || profileErr.message?.includes('ACCOUNT_REVOKED')) resolvedCode = 'ACCOUNT_REVOKED';
          else if (rawCode === 'PERMISSION_DENIED' || profileErr.message?.includes('PERMISSION_DENIED')) resolvedCode = 'PERMISSION_DENIED';

          const friendlyMsg = profileErr.message?.replace(/^[A-Z_]+:\s*/, '') || 'Failed to retrieve employee profile data.';
          setProfileErrorCode(resolvedCode);
          setAuthError(friendlyMsg);
          setDiagnosticInfo({
            errorCode: resolvedCode,
            message: friendlyMsg,
            stage: 'PROFILE_RESOLUTION_ERROR',
            timestamp: new Date().toISOString(),
            correlationId,
            isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
            uid: currentUser.uid,
            email: currentUser.email || undefined
          });
          setStatus('PROFILE_ERROR');
        }
      } else {
        logAuthEvent('NO_AUTH_USER');
        profileResolutionCounterRef.current++;
        if (loadingTimerRef.current) {
          clearTimeout(loadingTimerRef.current);
          loadingTimerRef.current = null;
        }
        setUser(null);
        setUserProfile(null);
        setIsAdmin(false);
        setProfileErrorCode(null);
        setDiagnosticInfo(null);
        setStatus('UNAUTHENTICATED');
      }
    });

    return () => {
      unsubscribe();
      if (profileUnsubRef.current) {
        profileUnsubRef.current();
      }
      if (loadingTimerRef.current) {
        clearTimeout(loadingTimerRef.current);
      }
    };
  }, [resolveUserProfile, logAuthEvent, correlationId]);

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
    setProfileErrorCode(null);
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
            const q = query(collection(db, 'team'), where('phone', '==', candidate), limit(1));
            const snap = await withTimeout(getDocs(q), 3500, `Phone lookup ${candidate}`);
            if (!snap.empty) {
              matchedDoc = snap.docs[0];
              break;
            }
          } catch (_) {}
        }

        if (!matchedDoc && cleanUserPhone.length >= 10) {
          try {
            const allSnap = await withTimeout(getDocs(collection(db, 'team')), 5000, 'Team collection scan');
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
    setProfileErrorCode(null);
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
      await signInWithEmailAndPassword(auth, cleanEmail, portalPass.trim());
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
    setProfileErrorCode(null);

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
      console.warn('Password reset response:', err.code);
    }
  };

  // ── Complete & Immediate Logout ──
  const logout = async (): Promise<void> => {
    logAuthEvent('LOGOUT_INITIATED');
    
    // Invalidate any pending asynchronous resolutions
    profileResolutionCounterRef.current++;
    if (loadingTimerRef.current) {
      clearTimeout(loadingTimerRef.current);
      loadingTimerRef.current = null;
    }
    if (profileUnsubRef.current) {
      profileUnsubRef.current();
      profileUnsubRef.current = null;
    }

    // Immediately clear all authentication state and session caches
    localStorage.removeItem('isAuthenticated');
    localStorage.removeItem('apec_isAdmin');
    setUser(null);
    setUserProfile(null);
    setIsAdmin(false);
    setAuthError(null);
    setProfileErrorCode(null);
    setDiagnosticInfo(null);
    setStatus('UNAUTHENTICATED');

    if (auth) {
      try {
        await signOut(auth);
      } catch (err) {
        console.warn('Firebase signOut error:', err);
      }
    }
    logAuthEvent('LOGOUT_COMPLETED');
  };

  // ── Refresh / Retry Profile Load ──
  const refreshProfile = async (): Promise<void> => {
    if (!user) {
      setStatus('UNAUTHENTICATED');
      return;
    }

    const currentResId = ++profileResolutionCounterRef.current;
    setStatus('LOADING_PROFILE');
    setAuthError(null);
    setProfileErrorCode(null);

    // Timeout guard for retry operation
    if (loadingTimerRef.current) clearTimeout(loadingTimerRef.current);
    loadingTimerRef.current = setTimeout(() => {
      if (profileResolutionCounterRef.current === currentResId) {
        const isOff = typeof navigator !== 'undefined' && navigator.onLine === false;
        const code: ProfileErrorCode = isOff ? 'NETWORK_OFFLINE' : 'NETWORK_TIMEOUT';
        const msg = isOff 
          ? 'Device is offline. Please check your network connection.'
          : 'Profile reload timed out after 14 seconds. Please check your connection and try again.';
        setProfileErrorCode(code);
        setAuthError(msg);
        setStatus('PROFILE_ERROR');
      }
    }, 14000);

    try {
      const result = await resolveUserProfile(user);
      
      if (loadingTimerRef.current) {
        clearTimeout(loadingTimerRef.current);
        loadingTimerRef.current = null;
      }

      if (profileResolutionCounterRef.current !== currentResId) return;

      setUserProfile(result.profile);
      setIsAdmin(result.isAdm);
      localStorage.setItem('isAuthenticated', 'true');
      localStorage.setItem('apec_isAdmin', result.isAdm ? 'true' : 'false');
      setStatus('READY');
      setAuthError(null);
      setProfileErrorCode(null);
      setDiagnosticInfo(null);
    } catch (err: any) {
      if (loadingTimerRef.current) {
        clearTimeout(loadingTimerRef.current);
        loadingTimerRef.current = null;
      }

      if (profileResolutionCounterRef.current !== currentResId) return;

      const rawCode = err?.code || '';
      let resolvedCode: ProfileErrorCode = 'UNKNOWN_ERROR';
      if (rawCode === 'NETWORK_TIMEOUT' || err.message?.includes('TIMEOUT')) resolvedCode = 'NETWORK_TIMEOUT';
      else if (rawCode === 'NETWORK_OFFLINE' || err.message?.includes('NETWORK_OFFLINE')) resolvedCode = 'NETWORK_OFFLINE';
      else if (rawCode === 'PROFILE_NOT_FOUND' || err.message?.includes('PROFILE_NOT_FOUND')) resolvedCode = 'PROFILE_NOT_FOUND';
      else if (rawCode === 'ACCOUNT_INACTIVE' || err.message?.includes('ACCOUNT_INACTIVE')) resolvedCode = 'ACCOUNT_INACTIVE';
      else if (rawCode === 'ACCOUNT_REVOKED' || err.message?.includes('ACCOUNT_REVOKED')) resolvedCode = 'ACCOUNT_REVOKED';
      else if (rawCode === 'PERMISSION_DENIED' || err.message?.includes('PERMISSION_DENIED')) resolvedCode = 'PERMISSION_DENIED';

      const friendlyMsg = err.message?.replace(/^[A-Z_]+:\s*/, '') || 'Failed to reload employee profile.';
      setProfileErrorCode(resolvedCode);
      setAuthError(friendlyMsg);
      setDiagnosticInfo({
        errorCode: resolvedCode,
        message: friendlyMsg,
        stage: 'REFRESH_PROFILE_ERROR',
        timestamp: new Date().toISOString(),
        correlationId,
        isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
        uid: user.uid,
        email: user.email || undefined
      });
      setStatus('PROFILE_ERROR');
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
        profileErrorCode,
        diagnosticInfo,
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
