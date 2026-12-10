/**
 * Trusted Admin Endpoint (`/api/auth/sync-access`)
 *
 * Enforces Firebase Auth `disabled` + refresh token revocation in lockstep with
 * `team` and `user_access` status changes made by Administrators in TeamControl.
 */
import { applyPortalCorsHeaders, getFirebaseAdmin, TRUSTED_ADMIN_EMAILS } from './_admin.js';
import type { HttpReq, HttpRes } from './_admin.js';

export default async function handler(req: HttpReq, res: HttpRes) {
  res.setHeader('Cache-Control', 'no-store');
  applyPortalCorsHeaders(req, res);

  if (req.method === 'OPTIONS') {
    const r = res.status(204);
    if (typeof r.end === 'function') r.end();
    else r.json({ ok: true });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ code: 'METHOD_NOT_ALLOWED', error: 'Only POST requests are permitted.' });
    return;
  }

  const authHeaderRaw = req.headers?.authorization;
  const authHeader = Array.isArray(authHeaderRaw) ? authHeaderRaw[0] : String(authHeaderRaw || '');
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!idToken) {
    res.status(401).json({ code: 'UNAUTHORIZED', error: 'Missing Authorization Bearer token.' });
    return;
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const teamDocId = String(body.teamDocId || '').trim();
  const explicitUid = String(body.authUid || '').trim();
  const targetEmail = String(body.email || '').trim().toLowerCase();
  const targetPhone = String(body.phone || '').replace(/\D/g, '').slice(-10);
  const active = Boolean(body.active);

  if (!teamDocId && !explicitUid) {
    res.status(400).json({ code: 'INVALID_INPUT', error: 'teamDocId or authUid is required.' });
    return;
  }

  try {
    const { adminAuth, adminDb } = await getFirebaseAdmin();
    const caller = await adminAuth.verifyIdToken(idToken);
    if (caller.disabled) {
      res.status(403).json({ code: 'ACCOUNT_REVOKED', error: 'Caller account is disabled.' });
      return;
    }

    const callerEmail = String(caller.email || '').trim().toLowerCase();
    const callerAccessSnap = await adminDb.collection('user_access').doc(caller.uid).get();
    const callerAccess = callerAccessSnap.exists ? callerAccessSnap.data() : null;
    const callerActive = callerAccess ? callerAccess.active !== false : true;
    const isAdminCaller =
      callerActive &&
      (TRUSTED_ADMIN_EMAILS.has(callerEmail) ||
        caller.admin === true ||
        String(caller.role || '').toUpperCase() === 'ADMIN' ||
        callerAccess?.role === 'ADMIN');

    if (!isAdminCaller) {
      res.status(403).json({ code: 'FORBIDDEN', error: 'Administrator privileges required.' });
      return;
    }

    const candidateUids = new Set<string>();
    if (explicitUid) candidateUids.add(explicitUid);

    if (teamDocId) {
      const teamSnap = await adminDb.collection('team').doc(teamDocId).get();
      if (teamSnap.exists) {
        const tData = teamSnap.data() || {};
        if (tData.authUid) candidateUids.add(String(tData.authUid).trim());
        if (tData.userId) candidateUids.add(String(tData.userId).trim());
      }

      const uaSnap = await adminDb.collection('user_access').where('teamDocId', '==', teamDocId).limit(10).get();
      for (const d of uaSnap.docs || []) candidateUids.add(d.id);
    }

    if (targetEmail && targetEmail.includes('@') && !targetEmail.endsWith('@apec-erp.local')) {
      try {
        const teamEmailSnap = await adminDb.collection('team').where('email', '==', targetEmail).limit(2).get();
        if (teamEmailSnap.docs.length <= 1) {
          const u = await adminAuth.getUserByEmail(targetEmail);
          if (u?.uid) candidateUids.add(u.uid);
        }
      } catch {}
    }

    if (targetPhone.length === 10) {
      try {
        const u = await adminAuth.getUserByEmail(`91${targetPhone}@apec-erp.local`);
        if (u?.uid) candidateUids.add(u.uid);
      } catch {}
    }

    const updatedUids: string[] = [];
    for (const uid of candidateUids) {
      if (!uid) continue;
      // Never lock out primary system administrators
      if (!active) {
        try {
          const u = await adminAuth.getUser(uid);
          if (u?.email && TRUSTED_ADMIN_EMAILS.has(String(u.email).toLowerCase())) continue;
        } catch {}
      }

      try {
        await adminAuth.updateUser(uid, { disabled: !active });
        if (!active && typeof adminAuth.revokeRefreshTokens === 'function') {
          await adminAuth.revokeRefreshTokens(uid);
        }
        updatedUids.push(uid);
      } catch {
        // Non-fatal if UID doesn't exist in Auth
      }

      try {
        const uaRef = adminDb.collection('user_access').doc(uid);
        const uaSnap = await uaRef.get();
        if (uaSnap.exists) {
          await uaRef.set({ active, updatedAt: new Date().toISOString() }, { merge: true });
        }
      } catch {}
    }

    if (teamDocId && updatedUids.length > 0) {
      try {
        const teamRef = adminDb.collection('team').doc(teamDocId);
        const teamSnap = await teamRef.get();
        if (teamSnap.exists && !teamSnap.data()?.authUid) {
          await teamRef.update({ authUid: updatedUids[0] });
        }
      } catch {}
    }

    res.status(200).json({ ok: true, active, updatedUids });
  } catch (err: any) {
    res.status(500).json({
      code: 'SYNC_ACCESS_FAILED',
      error: err?.message || 'Failed to synchronize Firebase Auth access state.',
    });
  }
}
