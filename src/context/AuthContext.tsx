import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithCustomToken,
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
import {
  classifyErpError,
  ErpRoleTier,
  getEmployeeBlockedCode,
  isEmployeeBlockedRecord,
  normalizeCanonicalEmployeeKey,
  recordStructuredDiagnostic,
  UserAccessRecord,
} from '../utils/firestoreQueryScope';
import { resolvePortalApiEndpoint } from '../utils/portalApi';
import { unregisterPushDevice } from '../services/pushNotificationService';
import { Capacitor } from '@capacitor/core';
import { NativeTracking } from '../utils/trackingIntegrityEngine';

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
  | 'MISSING_USER_ACCESS'
  | 'IDENTITY_MISMATCH'
  | 'AUTH_EXPIRED'
  | 'BACKEND_AUTH_FAILED'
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
  userAccess: UserAccessRecord | null;
  isAdmin: boolean;
  isManager: boolean;
  roleTier: ErpRoleTier;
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

const CACHED_SESSION_KEY = 'apec_cached_session_v1';

interface CachedUiSession {
  uid: string;
  profile: Record<string, any>;
  access: UserAccessRecord | null;
  isAdm: boolean;
  savedAt: number;
}

function buildSafeCachedProfile(profile: any): Record<string, any> {
  if (!profile || typeof profile !== 'object') return {};
  return {
    id: profile.id || '',
    userId: profile.userId || profile.id || '',
    employeeId: profile.employeeId || '',
    name: profile.name || profile.fullName || '',
    fullName: profile.fullName || profile.name || '',
    email: profile.email || '',
    phone: profile.phone || '',
    role: profile.role || '',
    accessRole: profile.accessRole || '',
    roleType: profile.roleType || '',
    branch: profile.branch || '',
    department: profile.department || '',
    designation: profile.designation || '',
    status: profile.status || 'Active',
    avatar: profile.avatar || 'cyan',
    photoUrl: profile.photoUrl || '',
    joinedDate: profile.joinedDate || '',
    profileUrl: profile.profileUrl || '',
  };
}

function readCachedSession(uid: string): { profile: any; access: UserAccessRecord | null; isAdm: boolean } | null {
  if (!uid || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CACHED_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedUiSession;
    if (!parsed || parsed.uid !== uid || !parsed.profile) return null;
    // Heal any previously-cached synthesized fallback so real team records load cleanly
    if (
      parsed.profile.isSynthesizedFallback ||
      (parsed.profile.id === uid &&
        !parsed.profile.employeeId &&
        parsed.profile.role === 'Managing Director / Administrator')
    ) {
      localStorage.removeItem(CACHED_SESSION_KEY);
      return null;
    }
    return {
      profile: parsed.profile,
      access: parsed.access || null,
      isAdm: Boolean(parsed.isAdm),
    };
  } catch {
    return null;
  }
}

function writeCachedSession(
  uid: string,
  result: { profile: any; access: UserAccessRecord | null; isAdm: boolean }
): void {
  if (!uid || typeof localStorage === 'undefined') return;
  if (result.profile?.isSynthesizedFallback) return;
  try {
    const payload: CachedUiSession = {
      uid,
      profile: buildSafeCachedProfile(result.profile),
      access: result.access,
      isAdm: Boolean(result.isAdm),
      savedAt: Date.now(),
    };
    localStorage.setItem(CACHED_SESSION_KEY, JSON.stringify(payload));
  } catch {
    // Non-fatal storage quota fallback
  }
}

function clearCachedSession(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(CACHED_SESSION_KEY);
  } catch {}
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [status, setStatus] = useState<AuthStatus>('INITIALIZING');
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<any | null>(null);
  const [userAccess, setUserAccess] = useState<UserAccessRecord | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [rolesList, setRolesList] = useState<any[]>([]);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profileErrorCode, setProfileErrorCode] = useState<ProfileErrorCode | null>(null);
  const [diagnosticInfo, setDiagnosticInfo] = useState<AuthDiagnostic | null>(null);
  const [correlationId, setCorrelationId] = useState<string>(() => `auth-${Date.now().toString(36)}`);

  // Ref tracking to guarantee stable callbacks without circular re-render loops
  const statusRef = useRef<AuthStatus>(status);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const correlationIdRef = useRef<string>(correlationId);
  useEffect(() => {
    correlationIdRef.current = correlationId;
  }, [correlationId]);

  const profileUnsubRef = useRef<(() => void) | null>(null);
  const isAuthenticatingRef = useRef<boolean>(false);
  const profileResolutionCounterRef = useRef<number>(0);

  // Safe Diagnostic Logger: Permanently stable reference with zero effect re-triggers
  const logAuthEvent = useCallback((stage: string, details?: any) => {
    if (import.meta.env.DEV) {
      console.log(`[APEC Auth][${stage}]`, {
        cid: correlationIdRef.current,
        timestamp: new Date().toISOString(),
        status: statusRef.current,
        ...details
      });
    }
  }, []);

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

  // Load administrative role definitions strictly AFTER auth is initialized & READY and ONLY for authorized admins.
  useEffect(() => {
    if (!db || status !== 'READY' || !user?.uid || !isAdmin) {
      setRolesList([]);
      return;
    }
    const unsubRoles = onSnapshot(collection(db, 'roles'), (snap) => {
      setRolesList(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }, (err) => {
      const diag = classifyErpError(err, 'AuthContext', 'roles-listener');
      recordStructuredDiagnostic(diag);
      console.warn('Roles listener error:', diag.code);
    });
    return () => unsubRoles();
  }, [db, status, user?.uid, isAdmin]);

  /**
   * Fast, Authoritative Employee Profile & User Access Resolution:
   * 1. Reads authoritative `user_access/{uid}` first to obtain role tier, active status, and `teamDocId`.
   * 2. Fetches own `team` profile using `teamDocId` / `uid` / `employeeEmail`.
   * 3. Falls back safely only when authorized and classifies permission vs missing-provisioning states.
   */
  const resolveUserProfile = useCallback(async (authUser: User): Promise<{
    profile: any;
    access: UserAccessRecord | null;
    isAdm: boolean;
  }> => {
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

    // Check hardcoded bootstrap admin emails & phones
    const isAdminEmail = ADMIN_EMAILS.includes(emailLower);
    const isAdminPhone = ADMIN_PHONES.includes(cleanPhone) || ADMIN_PHONES.includes('+' + cleanPhone);

    // If Firestore database is not configured (e.g. offline or test environment)
    if (!db) {
      return {
        profile: {
          id: authUser.uid,
          name: authUser.displayName || (isAdminEmail || isAdminPhone ? 'System Administrator' : 'Staff Member'),
          email: authUser.email,
          role: isAdminEmail || isAdminPhone ? 'Administrator' : 'Staff Member',
          accessRole: (isAdminEmail || isAdminPhone) ? 'Admin' : 'User'
        },
        access: null,
        isAdm: isAdminEmail || isAdminPhone
      };
    }

    // Step 0: Check authoritative Firebase Auth Custom Claims (never client storage)
    let claimsIsAdmin = false;
    try {
      const tokenRes = await withTimeout(authUser.getIdTokenResult(false), 2000, 'ID token claims check');
      claimsIsAdmin =
        tokenRes?.claims?.admin === true ||
        String(tokenRes?.claims?.role || '').toUpperCase() === 'ADMIN';
    } catch { /* non-fatal fallback to user_access doc */ }

    // Step 1: Read authoritative `user_access/{uid}` document
    let resolvedAccess: UserAccessRecord | null = null;
    let accessLookupTimedOut = false;
    try {
      const accessSnap = await withTimeout(
        getDoc(doc(db, 'user_access', authUser.uid)),
        4500,
        'User access lookup'
      );
      if (accessSnap.exists()) {
        const aData = accessSnap.data() || {};
        if (aData.active === false) {
          const revokedErr: any = new Error('ACCOUNT_REVOKED: Access denied. Your user_access permission record is marked inactive.');
          revokedErr.code = 'ACCOUNT_REVOKED';
          throw revokedErr;
        }
        resolvedAccess = {
          uid: authUser.uid,
          role: (aData.role === 'ADMIN' || aData.role === 'MANAGER' || aData.role === 'EMPLOYEE') ? aData.role : 'EMPLOYEE',
          active: aData.active !== false,
          employeeId: String(aData.employeeId || ''),
          canonicalEmployeeKey: String(aData.canonicalEmployeeKey || ''),
          employeeEmail: String(aData.employeeEmail || '').toLowerCase(),
          teamDocId: String(aData.teamDocId || ''),
          managedEmployeeIds: Array.isArray(aData.managedEmployeeIds) ? aData.managedEmployeeIds : [],
          managedEmployeeKeys: Array.isArray(aData.managedEmployeeKeys) ? aData.managedEmployeeKeys : [],
          managedDepartments: Array.isArray(aData.managedDepartments) ? aData.managedDepartments : [],
        };
      }
    } catch (accessErr: any) {
      if (accessErr?.code === 'ACCOUNT_REVOKED') throw accessErr;
      if (accessErr?.code === 'NETWORK_TIMEOUT') accessLookupTimedOut = true;
      if (accessErr?.code === 'permission-denied') {
        recordStructuredDiagnostic(classifyErpError(accessErr, 'AuthContext', 'read-user-access'));
      }
    }

    const effectiveLookupEmail =
      (resolvedAccess?.employeeEmail && !resolvedAccess.employeeEmail.endsWith('@apec-erp.local'))
        ? resolvedAccess.employeeEmail
        : (!isVirtual ? emailLower : '');

    // Fast O(1) path first when authoritative `teamDocId` is present; parallel fallback only if needed
    let matchedDoc: any = null;
    let sawPermissionDenied = false;
    let profileLookupTimedOut = false;

    try {
      if (resolvedAccess?.teamDocId) {
        try {
          const directSnap = await withTimeout(
            getDoc(doc(db, 'team', resolvedAccess.teamDocId)),
            4500,
            'Direct team profile lookup'
          );
          if (directSnap.exists()) {
            matchedDoc = directSnap;
          }
        } catch (directErr: any) {
          if (directErr?.code === 'permission-denied') sawPermissionDenied = true;
          if (directErr?.code === 'NETWORK_TIMEOUT') profileLookupTimedOut = true;
        }
      }

      if (!matchedDoc) {
        const queries: Promise<any>[] = [];

        // Query 1: Direct doc lookup by UID
        if (authUser.uid && authUser.uid !== resolvedAccess?.teamDocId) {
          queries.push(
            getDoc(doc(db, 'team', authUser.uid))
              .then(s => s.exists() ? s : null)
              .catch((e) => {
                if (e?.code === 'permission-denied') sawPermissionDenied = true;
                return null;
              })
          );
        }

        // Query 2: Email query (corporate email from Auth or `user_access.employeeEmail`)
        if (effectiveLookupEmail) {
          queries.push(
            getDocs(query(collection(db, 'team'), where('email', '==', effectiveLookupEmail), limit(1)))
              .then(s => !s.empty ? s.docs[0] : null)
              .catch((e) => {
                if (e?.code === 'permission-denied') sawPermissionDenied = true;
                return null;
              })
          );
        }

        // Query 3: Phone candidates batched query (single roundtrip)
        if (cleanPhone && (!resolvedAccess || resolvedAccess.role === 'ADMIN' || !resolvedAccess.teamDocId)) {
          const last10 = cleanPhone.slice(-10);
          const candidates = Array.from(new Set([
            cleanPhone,
            '+' + cleanPhone,
            last10,
            '+91' + last10,
            '91' + last10
          ])).filter(p => p.length >= 10);

          if (candidates.length > 0) {
            queries.push(
              getDocs(query(collection(db, 'team'), where('phone', 'in', candidates), limit(1)))
                .then(s => !s.empty ? s.docs[0] : null)
                .catch((e) => {
                  if (e?.code === 'permission-denied') sawPermissionDenied = true;
                  return null;
                })
            );
          }
        }

        if (queries.length > 0) {
          const settled = await withTimeout(Promise.allSettled(queries), 4500, 'Employee profile lookups');
          for (const res of settled) {
            if (res.status === 'fulfilled' && res.value) {
              matchedDoc = res.value;
              break;
            }
          }
        }
      }
    } catch (err: any) {
      if (err?.code === 'NETWORK_TIMEOUT') {
        profileLookupTimedOut = true;
      } else if (err?.code === 'permission-denied') {
        const diag = classifyErpError(err, 'AuthContext', 'profile-lookup');
        recordStructuredDiagnostic(diag);
        const permErr: any = new Error('PERMISSION_DENIED: Access to employee directory denied by security rules.');
        permErr.code = 'PERMISSION_DENIED';
        throw permErr;
      }
      logAuthEvent('PROFILE_LOOKUP_WARNING', { code: err?.code });
    }

    // If an employee profile document was matched in Firestore
    if (matchedDoc) {
      const data = matchedDoc.data() || {};

      if (isEmployeeBlockedRecord(data)) {
        const blockCode = getEmployeeBlockedCode(data);
        const blockErr: any = new Error(
          blockCode === 'ACCOUNT_REVOKED'
            ? 'ACCOUNT_REVOKED: Access denied. Your employee portal access has been revoked or terminated by administration.'
            : 'ACCOUNT_INACTIVE: Access denied. Your employee account is currently inactive. Please contact administration.'
        );
        blockErr.code = blockCode;
        throw blockErr;
      }

      const docEmail = data.email ? data.email.toLowerCase() : '';
      const finalIsAdmin = Boolean(
        isAdminEmail ||
        isAdminPhone ||
        claimsIsAdmin ||
        resolvedAccess?.role === 'ADMIN'
      );

      // Build synthesized in-memory access fallback only when `user_access/{uid}` has not been provisioned yet
      const effectiveAccess: UserAccessRecord = resolvedAccess || {
        uid: authUser.uid,
        role: finalIsAdmin ? 'ADMIN' : (String(data.accessRole || data.roleType || '').toLowerCase() === 'manager' ? 'MANAGER' : 'EMPLOYEE'),
        active: true,
        employeeId: String(data.employeeId || matchedDoc.id),
        canonicalEmployeeKey: normalizeCanonicalEmployeeKey(data.employeeId || docEmail || matchedDoc.id),
        employeeEmail: docEmail || effectiveLookupEmail,
        teamDocId: matchedDoc.id,
        managedEmployeeIds: Array.isArray(data.managedEmployeeIds) ? data.managedEmployeeIds : [],
        managedEmployeeKeys: [],
        managedDepartments: Array.isArray(data.managedDepartments) ? data.managedDepartments : [],
      };

      // Asynchronously record lastActive timestamp using allowed self-update field
      updateDoc(doc(db, 'team', matchedDoc.id), {
        lastActive: Timestamp.now()
      }).catch(() => { });

      return {
        profile: {
          id: matchedDoc.id,
          name: data.name || data.fullName || authUser.displayName || 'Staff Member',
          role: data.role || data.accessRole || 'Staff Member',
          ...data
        },
        access: effectiveAccess,
        isAdm: finalIsAdmin
      };
    }

    // If lookups timed out before completing, surface timeout rather than fabricating a partial admin fallback
    if (profileLookupTimedOut || accessLookupTimedOut) {
      const timeoutErr: any = new Error('NETWORK_TIMEOUT: Profile lookup timed out. Retrying will load your full employee record.');
      timeoutErr.code = 'NETWORK_TIMEOUT';
      throw timeoutErr;
    }

    // Fallback ONLY for designated system administrators without an explicit team record
    if ((isAdminEmail || isAdminPhone || claimsIsAdmin || resolvedAccess?.role === 'ADMIN') && !resolvedAccess?.teamDocId) {
      return {
        profile: {
          id: authUser.uid,
          isSynthesizedFallback: true,
          name: authUser.displayName || 'System Administrator',
          email: resolvedAccess?.employeeEmail || authUser.email || (isAdminPhone ? '+91 84999 03275' : 'admin@apecpowersolutions.com'),
          role: 'Managing Director / Administrator',
          accessRole: 'Admin'
        },
        access: resolvedAccess || {
          uid: authUser.uid,
          role: 'ADMIN',
          active: true,
          employeeId: 'APEC-ADMIN',
          canonicalEmployeeKey: 'apec-admin',
          employeeEmail: emailLower,
          teamDocId: authUser.uid,
          managedEmployeeIds: [],
          managedEmployeeKeys: [],
          managedDepartments: [],
        },
        isAdm: true
      };
    }

    // Distinguish explicit permission/provisioning failure from missing profile
    if (!resolvedAccess && sawPermissionDenied) {
      const missingAccessErr: any = new Error('MISSING_USER_ACCESS: Authenticated, but user_access/{uid} provisioning is missing or profile permissions failed.');
      missingAccessErr.code = 'MISSING_USER_ACCESS';
      recordStructuredDiagnostic(classifyErpError(missingAccessErr, 'AuthContext', 'resolve-user-access'));
      throw missingAccessErr;
    }

    // No matching employee profile exists
    const notFoundErr: any = new Error('PROFILE_NOT_FOUND: Authenticated successfully, but no matching employee profile was found in the workforce directory. Please contact your administrator.');
    notFoundErr.code = 'PROFILE_NOT_FOUND';
    throw notFoundErr;
  }, [logAuthEvent]);

  // Real-time revocation watcher: kicks out active web/Android sessions the instant Admin blocks/deactivates them
  const attachAccessRevocationWatchers = useCallback((uid: string, teamDocId?: string | null) => {
    if (profileUnsubRef.current) {
      profileUnsubRef.current();
      profileUnsubRef.current = null;
    }
    if (!db || !uid) return;

    const triggerLiveBlock = (code: 'ACCOUNT_REVOKED' | 'ACCOUNT_INACTIVE', msg: string) => {
      if (profileUnsubRef.current) {
        profileUnsubRef.current();
        profileUnsubRef.current = null;
      }
      clearCachedSession();
      unregisterPushDevice().catch(() => { });
      setUserProfile(null);
      setUserAccess(null);
      setIsAdmin(false);
      setProfileErrorCode(code);
      setAuthError(msg);
      setStatus('PROFILE_ERROR');
      logAuthEvent('LIVE_ACCESS_REVOKED', { uid, code });
    };

    const unsubs: Array<() => void> = [];
    unsubs.push(
      onSnapshot(
        doc(db, 'user_access', uid),
        (snap) => {
          if (snap.exists() && snap.data()?.active === false) {
            triggerLiveBlock(
              'ACCOUNT_REVOKED',
              'Your portal access was revoked or deactivated by administration.'
            );
          }
        },
        () => { /* non-fatal */ }
      )
    );

    if (teamDocId && teamDocId !== uid) {
      unsubs.push(
        onSnapshot(
          doc(db, 'team', teamDocId),
          (snap) => {
            if (!snap.exists()) {
              triggerLiveBlock(
                'ACCOUNT_REVOKED',
                'Your employee access profile was removed by administration.'
              );
              return;
            }
            const tData = snap.data() || {};
            if (isEmployeeBlockedRecord(tData)) {
              const code = getEmployeeBlockedCode(tData);
              triggerLiveBlock(
                code,
                code === 'ACCOUNT_REVOKED'
                  ? 'Your employee portal access has been revoked or terminated by administration.'
                  : 'Your employee account is currently inactive. Please contact administration.'
              );
            }
          },
          () => { /* non-fatal */ }
        )
      );
    }

    profileUnsubRef.current = () => {
      unsubs.forEach((u) => {
        try { u(); } catch {}
      });
    };
  }, [logAuthEvent]);

  // Single Authoritative onAuthStateChanged Listener
  // MUST have completely stable dependencies to prevent unmount/remount loops
  useEffect(() => {
    if (!auth) {
      localStorage.removeItem('apec_isAdmin');
      localStorage.removeItem('isAuthenticated');
      setIsAdmin(false);
      setStatus('UNAUTHENTICATED');
      return;
    }

    logAuthEvent('ATTACH_AUTH_LISTENER');

    let activeResId = 0;
    let safetyTimer: ReturnType<typeof setTimeout> | null = null;

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      // Clear any previous profile listener
      if (profileUnsubRef.current) {
        profileUnsubRef.current();
        profileUnsubRef.current = null;
      }

      if (currentUser) {
        const currentResId = ++activeResId;
        profileResolutionCounterRef.current = currentResId;
        logAuthEvent('AUTH_USER_DETECTED', { uid: currentUser.uid, email: currentUser.email, resId: currentResId });

        setUser(currentUser);
        setAuthError(null);
        setProfileErrorCode(null);

        const cachedSession = readCachedSession(currentUser.uid);
        if (cachedSession) {
          // Instagram-style instant session restore from cached non-sensitive UI profile while revalidating silently
          setUserProfile(cachedSession.profile);
          setUserAccess(cachedSession.access);
          setIsAdmin(cachedSession.isAdm);
          localStorage.removeItem('apec_isAdmin');
          setStatus('READY');
          setDiagnosticInfo(null);
          logAuthEvent('SESSION_HYDRATED_FROM_CACHE', { uid: currentUser.uid });
        } else {
          setStatus('LOADING_PROFILE');

          // Safety timeout guard only when blocking on cold profile load
          if (safetyTimer) clearTimeout(safetyTimer);
          safetyTimer = setTimeout(() => {
            if (activeResId === currentResId && statusRef.current === 'LOADING_PROFILE') {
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
                correlationId: correlationIdRef.current,
                isOnline: !isOff,
                uid: currentUser.uid,
                email: currentUser.email || undefined
              });
              setStatus('PROFILE_ERROR');
            }
          }, 6000);
        }

        try {
          const result = await resolveUserProfile(currentUser);

          // Guard against stale asynchronous resolution
          if (activeResId !== currentResId) {
            logAuthEvent('STALE_AUTH_RESULT_DISCARDED', { currentResId });
            return;
          }

          if (safetyTimer) {
            clearTimeout(safetyTimer);
            safetyTimer = null;
          }

          setUserProfile(result.profile);
          setUserAccess(result.access);
          setIsAdmin(result.isAdm);
          writeCachedSession(currentUser.uid, result);
          localStorage.removeItem('apec_isAdmin');
          setStatus('READY');
          setAuthError(null);
          setProfileErrorCode(null);
          setDiagnosticInfo(null);
          attachAccessRevocationWatchers(
            currentUser.uid,
            result.profile?.isSynthesizedFallback ? null : result.profile?.id
          );
          logAuthEvent('SESSION_READY', { role: result.profile?.role, isAdmin: result.isAdm });
        } catch (profileErr: any) {
          if (activeResId !== currentResId) return;

          if (safetyTimer) {
            clearTimeout(safetyTimer);
            safetyTimer = null;
          }

          const rawCode = profileErr?.code || '';
          const isTransientOfflineOrTimeout =
            rawCode === 'NETWORK_TIMEOUT' ||
            rawCode === 'NETWORK_OFFLINE' ||
            profileErr.message?.includes('TIMEOUT') ||
            profileErr.message?.includes('NETWORK_OFFLINE');

          // If hydrated from cache and only offline/timed out, stay logged in smoothly
          if (cachedSession && isTransientOfflineOrTimeout) {
            logAuthEvent('BACKGROUND_REVALIDATION_DEFERRED_OFFLINE', { uid: currentUser.uid, code: rawCode });
            return;
          }

          clearCachedSession();
          logAuthEvent('PROFILE_RESOLUTION_ERROR', { code: profileErr.code });

          let resolvedCode: ProfileErrorCode = 'UNKNOWN_ERROR';
          if (rawCode === 'NETWORK_TIMEOUT' || profileErr.message?.includes('TIMEOUT')) resolvedCode = 'NETWORK_TIMEOUT';
          else if (rawCode === 'NETWORK_OFFLINE' || profileErr.message?.includes('NETWORK_OFFLINE')) resolvedCode = 'NETWORK_OFFLINE';
          else if (rawCode === 'MISSING_USER_ACCESS' || profileErr.message?.includes('MISSING_USER_ACCESS')) resolvedCode = 'MISSING_USER_ACCESS';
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
            correlationId: correlationIdRef.current,
            isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
            uid: currentUser.uid,
            email: currentUser.email || undefined
          });
          setStatus('PROFILE_ERROR');
        }
      } else {
        activeResId++;
        profileResolutionCounterRef.current = activeResId;
        if (safetyTimer) {
          clearTimeout(safetyTimer);
          safetyTimer = null;
        }
        clearCachedSession();
        setUser(null);
        setUserProfile(null);
        setUserAccess(null);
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
        profileUnsubRef.current = null;
      }
      if (safetyTimer) {
        clearTimeout(safetyTimer);
      }
    };
  }, [resolveUserProfile, attachAccessRevocationWatchers, logAuthEvent]);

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

  // Shared helper to finalize a backend custom-token login session without duplicating activity logging
  const completeCustomTokenSession = async (
    payload: { customToken: string; uid?: string; role?: string; isAdmin?: boolean },
    portalLabel: 'phone' | 'email'
  ): Promise<{ success: boolean; isAdmin: boolean }> => {
    if (!auth) throw new Error('Firebase authentication is not configured in this environment.');
    await signInWithCustomToken(auth, payload.customToken);
    const resolvedIsAdmin = Boolean(payload.isAdmin || payload.role === 'ADMIN');

    if (db) {
      addDoc(collection(db, 'activities'), {
        title: 'User logged in',
        desc: `Authenticated user (${payload.uid}) logged into the operations terminal via ${portalLabel} portal`,
        type: 'settings',
        timestamp: Timestamp.now()
      }).catch(() => { });
    }

    localStorage.removeItem('apec_isAdmin');
    setIsAdmin(resolvedIsAdmin);

    return { success: true, isAdmin: resolvedIsAdmin };
  };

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

      // Trusted Backend Phone Authentication (/api/auth/phone-login) -> Custom Auth Token
      let response: Response;
      try {
        response = await fetch(resolvePortalApiEndpoint('/api/auth/phone-login'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: cleanUserPhone,
            password: portalPass.trim(),
          }),
        });
      } catch (netErr: any) {
        const backendErr: any = new Error(
          'BACKEND_AUTH_FAILED: Unable to reach /api/auth/phone-login. Please check your internet connection or sign in using Email / Google.'
        );
        backendErr.code = 'BACKEND_AUTH_FAILED';
        recordStructuredDiagnostic(classifyErpError(backendErr, 'AuthContext', 'phone-login-fetch'));
        throw backendErr;
      }

      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.customToken) {
        const msg =
          payload?.error ||
          (response.status === 404
            ? 'Trusted phone authentication service (/api/auth/phone-login) is not deployed on this host.'
            : 'Invalid mobile number or portal password.');
        const authFail: any = new Error(msg);
        authFail.code = payload?.code || 'BACKEND_AUTH_FAILED';
        recordStructuredDiagnostic(classifyErpError(authFail, 'AuthContext', 'phone-login-response'));
        throw authFail;
      }

      return completeCustomTokenSession(payload, 'phone');
    } catch (err: any) {
      logAuthEvent('LOGIN_PHONE_ERROR', { code: err.code });
      let friendlyMsg = err.message || 'Login failed. Please check your credentials.';
      if (err.code === 'auth/network-request-failed') {
        friendlyMsg = 'Network connection failed. Please check your internet connectivity.';
      } else if (err.code === 'auth/too-many-requests') {
        friendlyMsg = 'Too many failed login attempts. Please wait a moment before trying again.';
      } else if (err.code === 'auth/user-disabled') {
        friendlyMsg = 'Your employee account has been disabled or revoked by administration.';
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

      const trimmedPass = portalPass ? portalPass.trim() : '';
      if (!trimmedPass) {
        throw new Error('Please enter your portal login password.');
      }

      // 1. Try trusted backend portal credential verification (/api/auth/email-login -> Custom Auth Token)
      let shouldFallbackToFirebasePassword = false;
      try {
        const response = await fetch(resolvePortalApiEndpoint('/api/auth/email-login'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmail,
            password: trimmedPass,
          }),
        });

        const contentType = response.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const payload = await response.json().catch(() => ({}));
          if (response.ok && payload?.customToken) {
            return completeCustomTokenSession(payload, 'email');
          }

          // Never bypass explicit account deactivation, rate limits, or identity conflicts
          if (response.status === 403 || response.status === 429) {
            const blockedErr: any = new Error(payload?.error || 'Account access denied.');
            blockedErr.code = payload?.code || 'ACCOUNT_BLOCKED';
            throw blockedErr;
          }

          if (response.status === 404 || payload?.canFallbackFirebaseAuth) {
            shouldFallbackToFirebasePassword = true;
          } else {
            const authFail: any = new Error(payload?.error || 'Email or password is incorrect.');
            authFail.code = payload?.code || 'INVALID_CREDENTIALS';
            throw authFail;
          }
        } else {
          shouldFallbackToFirebasePassword = true;
        }
      } catch (backendErr: any) {
        if (
          backendErr?.code === 'ACCOUNT_REVOKED' ||
          backendErr?.code === 'ACCOUNT_INACTIVE' ||
          backendErr?.code === 'RATE_LIMITED' ||
          backendErr?.code === 'IDENTITY_CONFLICT' ||
          backendErr?.code === 'ACCOUNT_BLOCKED'
        ) {
          throw backendErr;
        }
        // Network / host-without-API fallback allows Firebase Email+Password accounts to proceed
        shouldFallbackToFirebasePassword = true;
      }

      if (!shouldFallbackToFirebasePassword) {
        throw new Error('Email or password is incorrect.');
      }

      // 2. Fallback to Firebase Auth Email/Password (covers Forgot-Password resets and Auth-only admins)
      await signInWithEmailAndPassword(auth, cleanEmail, trimmedPass);
      localStorage.removeItem('apec_isAdmin');

      return { success: true, isAdmin: ADMIN_EMAILS.includes(cleanEmail) };
    } catch (err: any) {
      logAuthEvent('LOGIN_EMAIL_ERROR', { error: err.message, code: err.code });
      let friendlyMsg = 'Email or password is incorrect.';
      if (
        err.code === 'ACCOUNT_REVOKED' ||
        err.code === 'ACCOUNT_INACTIVE' ||
        err.code === 'ACCOUNT_BLOCKED' ||
        err.code === 'IDENTITY_CONFLICT' ||
        err.code === 'RATE_LIMITED'
      ) {
        friendlyMsg = String(err.message || 'Your employee account has been disabled or revoked.').replace(/^[A-Z_]+:\s*/, '');
      } else if (err.code === 'auth/user-not-found' || err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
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

    // Disable device push token while auth credentials are still valid
    await unregisterPushDevice().catch(() => { });

    // Invalidate any pending asynchronous resolutions
    profileResolutionCounterRef.current++;
    if (profileUnsubRef.current) {
      profileUnsubRef.current();
      profileUnsubRef.current = null;
    }

    // Stop any active background GPS tracking on logout so LocationService never persists across sessions
    try {
      localStorage.removeItem('apec_android_tracking_active');
      const savedWatcherId = localStorage.getItem('apec_bg_watcher_id');
      localStorage.removeItem('apec_bg_watcher_id');
      if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
        await NativeTracking.stopTracking().catch(() => {});
      } else if (savedWatcherId) {
        const { registerPlugin } = await import('@capacitor/core');
        const bgGeo: any = registerPlugin('BackgroundGeolocation');
        await bgGeo?.removeWatcher?.({ id: savedWatcherId }).catch(() => {});
      }
    } catch {
      // non-fatal cleanup
    }

    // Immediately clear all authentication state and session caches
    localStorage.removeItem('isAuthenticated');
    localStorage.removeItem('apec_isAdmin');
    clearCachedSession();
    setUser(null);
    setUserProfile(null);
    setUserAccess(null);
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

    let retryTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      if (profileResolutionCounterRef.current === currentResId && statusRef.current === 'LOADING_PROFILE') {
        const isOff = typeof navigator !== 'undefined' && navigator.onLine === false;
        const code: ProfileErrorCode = isOff ? 'NETWORK_OFFLINE' : 'NETWORK_TIMEOUT';
        const msg = isOff
          ? 'Device is offline. Please check your network connection.'
          : 'Profile reload timed out. Please check your connection and try again.';
        setProfileErrorCode(code);
        setAuthError(msg);
        setStatus('PROFILE_ERROR');
      }
    }, 6000);

    try {
      const result = await resolveUserProfile(user);

      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }

      if (profileResolutionCounterRef.current !== currentResId) return;

      setUserProfile(result.profile);
      setUserAccess(result.access);
      setIsAdmin(result.isAdm);
      writeCachedSession(user.uid, result);
      localStorage.removeItem('apec_isAdmin');
      setStatus('READY');
      setAuthError(null);
      setProfileErrorCode(null);
      setDiagnosticInfo(null);
      attachAccessRevocationWatchers(
        user.uid,
        result.profile?.isSynthesizedFallback ? null : result.profile?.id
      );
    } catch (err: any) {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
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
        correlationId: correlationIdRef.current,
        isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
        uid: user.uid,
        email: user.email || undefined
      });
      setStatus('PROFILE_ERROR');
    }
  };

  const isManager = React.useMemo(() => {
    return Boolean(
      isAdmin ||
      userAccess?.role === 'ADMIN' ||
      userAccess?.role === 'MANAGER'
    );
  }, [isAdmin, userAccess]);

  const roleTier: ErpRoleTier = React.useMemo(() => {
    if (isAdmin || userAccess?.role === 'ADMIN') return 'ADMIN';
    if (isManager || userAccess?.role === 'MANAGER') return 'MANAGER';
    return 'EMPLOYEE';
  }, [isAdmin, isManager, userAccess]);

  // Memoize AuthContext provider value to eliminate unnecessary app-wide re-render cascades
  const contextValue = React.useMemo(() => ({
    status,
    user,
    userProfile,
    userAccess,
    isAdmin,
    isManager,
    roleTier,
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
  }), [
    status,
    user,
    userProfile,
    userAccess,
    isAdmin,
    isManager,
    roleTier,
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
  ]);

  return (
    <AuthContext.Provider value={contextValue}>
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
