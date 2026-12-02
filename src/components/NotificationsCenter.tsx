import React, { useState, useEffect, useMemo } from 'react';
import { useOutletContext, useNavigate } from 'react-router-dom';
import {
  collection,
  doc,
  onSnapshot,
  query,
  limit,
  orderBy,
  writeBatch,
} from 'firebase/firestore';
import {
  Bell,
  CheckCheck,
  Sliders,
  Loader2,
  ExternalLink,
  Smartphone,
  ShieldAlert,
  Play,
} from 'lucide-react';
import { auth, db } from '../firebase';
import {
  AttendanceNotification,
  EmployeeNotificationPreferences,
} from '../types/attendance';
import { resolveCanonicalEmployeeKey } from '../utils/attendanceSessionEngine';
import {
  createDefaultNotificationPreferences,
  filterNotificationsForUser,
} from '../utils/notificationEngine';
import {
  markNotificationAsRead,
  registerAttendancePushDevice,
  saveNotificationPreferences,
} from '../services/notificationService';
import { getApiBaseUrl } from '../utils/qrAttendanceEngine';

export default function NotificationsCenter() {
  const { isAdmin, userPermissions, userProfile } = useOutletContext<any>() || {};
  const navigate = useNavigate();
  const isManagerOrAdmin = Boolean(isAdmin || userPermissions?.viewReports || userPermissions?.manageSchedules);

  const canonicalKey = useMemo(
    () => resolveCanonicalEmployeeKey(userProfile),
    [userProfile]
  );
  const userEmail = String(userProfile?.email || auth?.currentUser?.email || '');

  const [rawNotifs, setRawNotifs] = useState<AttendanceNotification[]>([]);
  const [prefs, setPrefs] = useState<EmployeeNotificationPreferences>(() =>
    createDefaultNotificationPreferences(canonicalKey, userEmail)
  );
  const [filterCat, setFilterCat] = useState<string>('ALL');
  const [visibleLimit, setVisibleLimit] = useState(25);
  const [showPrefs, setShowPrefs] = useState(false);
  const [pushStatus, setPushStatus] = useState<string>('');
  const [isSavingPrefs, setIsSavingPrefs] = useState(false);
  const [isTriggeringSweep, setIsTriggeringSweep] = useState(false);
  const [sweepMsg, setSweepMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!db) return;
    const unsubNotifs = onSnapshot(
      query(collection(db, 'attendance_notifications'), orderBy('createdAtIso', 'desc'), limit(150)),
      (snap) => {
        setRawNotifs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as AttendanceNotification)));
      },
      () => {}
    );

    const unsubPrefs = onSnapshot(
      doc(db, 'employee_notification_preferences', canonicalKey),
      (snap) => {
        if (snap.exists()) {
          setPrefs({
            ...createDefaultNotificationPreferences(canonicalKey, userEmail),
            ...(snap.data() as any),
          });
        }
      },
      () => {}
    );

    return () => {
      unsubNotifs();
      unsubPrefs();
    };
  }, [canonicalKey, userEmail]);

  const userNotifications = useMemo(
    () =>
      filterNotificationsForUser({
        notifications: rawNotifs,
        canonicalKey,
        userEmail,
        isManagerOrAdmin,
      }),
    [rawNotifs, canonicalKey, userEmail, isManagerOrAdmin]
  );

  const unreadCount = useMemo(
    () => userNotifications.filter((n) => !n.isRead).length,
    [userNotifications]
  );

  const displayedNotifications = useMemo(() => {
    const filtered = userNotifications.filter((n) => {
      if (filterCat === 'UNREAD') return !n.isRead;
      if (filterCat !== 'ALL') return n.category === filterCat;
      return true;
    });
    return filtered.slice(0, visibleLimit);
  }, [userNotifications, filterCat, visibleLimit]);

  const handleMarkAllRead = async () => {
    if (!db || unreadCount === 0) return;
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();
    userNotifications
      .filter((n) => !n.isRead)
      .slice(0, 50)
      .forEach((n) => {
        batch.update(doc(db, 'attendance_notifications', n.id), {
          isRead: true,
          readAtIso: nowIso,
        });
      });
    await batch.commit();
  };

  const handleEnablePush = async () => {
    const res = await registerAttendancePushDevice({
      canonicalEmployeeKey: canonicalKey,
      userEmail,
      onDeepLink: (path) => navigate(path),
    });
    setPushStatus(res.status);
  };

  const handleSavePrefs = async () => {
    setIsSavingPrefs(true);
    try {
      await saveNotificationPreferences(prefs);
      setShowPrefs(false);
    } finally {
      setIsSavingPrefs(false);
    }
  };

  const handleTriggerReminderSweep = async () => {
    setIsTriggeringSweep(true);
    setSweepMsg(null);
    try {
      const resp = await fetch(`${getApiBaseUrl()}/api/notifications/reminders`, { method: 'POST' });
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok && json.ok) {
        setSweepMsg(`Reminder sweep completed: ${json.dispatchedCount} new reminder(s) queued.`);
      } else {
        setSweepMsg(json.error || `Reminder server returned HTTP ${resp.status}.`);
      }
    } catch (err: any) {
      setSweepMsg(err?.message || 'Unable to trigger reminder sweep.');
    } finally {
      setIsTriggeringSweep(false);
    }
  };

  return (
    <div className="space-y-5 pb-20 sm:pb-12">
      <div className="glass-card rounded-2xl border border-white/10 p-4 lg:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400 font-mono">
            Shift Alerts &amp; Compliance Feed
          </span>
          <h2 className="text-xl font-bold text-slate-100 flex items-center gap-2 mt-0.5">
            <Bell className="w-5 h-5 text-cyan-400" />
            Attendance Notifications Center
            {unreadCount > 0 && (
              <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/35">
                {unreadCount} unread
              </span>
            )}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleEnablePush}
            className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 hover:border-cyan-500/40 text-xs font-semibold text-cyan-300 flex items-center gap-1.5 cursor-pointer"
          >
            <Smartphone className="w-3.5 h-3.5" />
            {pushStatus ? `Push: ${pushStatus}` : 'Enable / Sync Push'}
          </button>

          <button
            type="button"
            onClick={() => setShowPrefs(!showPrefs)}
            className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-600 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5" />
            Preferences
          </button>

          <button
            type="button"
            onClick={handleMarkAllRead}
            disabled={unreadCount === 0}
            className="px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            Mark All Read
          </button>
        </div>
      </div>

      {isAdmin && (
        <div className="glass-card rounded-2xl border border-slate-800/80 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <span className="font-bold text-slate-200 block">Admin Smart Shift Reminder Engine</span>
            <span className="text-slate-400 text-[11px]">
              Evaluates scheduled shifts, missed punch-ins, and unclosed shifts via backend cron/dispatch.
            </span>
            {sweepMsg && <p className="text-cyan-300 font-mono text-[11px] mt-1">{sweepMsg}</p>}
          </div>
          <button
            type="button"
            onClick={handleTriggerReminderSweep}
            disabled={isTriggeringSweep}
            className="px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 font-bold flex items-center gap-1.5 cursor-pointer"
          >
            {isTriggeringSweep ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            Run Reminder Check Now
          </button>
        </div>
      )}

      {showPrefs && (
        <div className="glass-card rounded-2xl border border-cyan-500/30 p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h3 className="font-bold text-slate-100 uppercase tracking-wider">Notification Preferences</h3>
            <span className="text-[10px] text-amber-300 flex items-center gap-1">
              <ShieldAlert className="w-3.5 h-3.5" />
              CRITICAL compliance alerts always deliver per APEC policy
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.pushEnabled}
                onChange={(e) => setPrefs({ ...prefs, pushEnabled: e.target.checked })}
              />
              <span>Push Notifications (FCM)</span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.inAppEnabled}
                onChange={(e) => setPrefs({ ...prefs, inAppEnabled: e.target.checked })}
              />
              <span>In-App Notification Feed</span>
            </label>
            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.quietHoursEnabled}
                onChange={(e) => setPrefs({ ...prefs, quietHoursEnabled: e.target.checked })}
              />
              <span>Enable Quiet Hours ({prefs.quietHoursStart}–{prefs.quietHoursEnd})</span>
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPrefs(false)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSavePrefs}
              disabled={isSavingPrefs}
              className="px-4 py-1.5 rounded-lg bg-cyan-500 text-slate-950 font-bold cursor-pointer"
            >
              {isSavingPrefs ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'ALL', label: 'All' },
          { key: 'UNREAD', label: `Unread (${unreadCount})` },
          { key: 'SHIFT_REMINDER', label: 'Shift Reminders' },
          { key: 'PUNCH_IN', label: 'Punch In' },
          { key: 'PUNCH_OUT', label: 'Punch Out' },
          { key: 'EXCEPTION', label: 'Exceptions' },
          ...(isManagerOrAdmin ? [{ key: 'MANAGER_ESCALATION', label: 'Manager Escalations' }] : []),
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilterCat(tab.key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
              filterCat === tab.key
                ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Feed List */}
      <div className="space-y-2.5">
        {displayedNotifications.length === 0 ? (
          <div className="glass-card rounded-2xl border border-slate-800 p-10 text-center text-xs text-slate-500">
            No notifications match this filter.
          </div>
        ) : (
          displayedNotifications.map((n) => (
            <div
              key={n.id}
              onClick={() => {
                if (!n.isRead) markNotificationAsRead(n.id);
                if (n.deepLink) navigate(n.deepLink);
              }}
              className={`p-4 rounded-xl border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer ${
                !n.isRead
                  ? 'bg-cyan-950/15 border-cyan-500/35'
                  : 'bg-slate-950/60 border-slate-800/80 hover:border-slate-700'
              }`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      n.priority === 'CRITICAL'
                        ? 'bg-rose-400'
                        : n.priority === 'IMPORTANT'
                        ? 'bg-amber-400'
                        : 'bg-cyan-400'
                    }`}
                  />
                  <h4 className="text-xs font-bold text-slate-100">{n.title}</h4>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400">
                    {n.category}
                  </span>
                  {n.pushDeliveryState && (
                    <span className="text-[9.5px] font-mono text-slate-500">
                      • {n.pushDeliveryState}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-300">{n.message}</p>
                <p className="text-[10px] font-mono text-slate-500">
                  {n.createdAtIso ? new Date(n.createdAtIso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '-'}
                </p>
              </div>

              <span className="text-[11px] font-semibold text-cyan-400 flex items-center gap-1 shrink-0">
                Open <ExternalLink className="w-3.5 h-3.5" />
              </span>
            </div>
          ))
        )}

        {userNotifications.length > visibleLimit && (
          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={() => setVisibleLimit((v) => v + 25)}
              className="px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold text-cyan-300 cursor-pointer"
            >
              Load More ({userNotifications.length - visibleLimit} remaining)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
