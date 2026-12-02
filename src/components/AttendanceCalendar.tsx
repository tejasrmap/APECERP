import React, { useState, useEffect, useMemo } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  collection,
  onSnapshot,
  query,
  where,
  limit,
  orderBy,
} from 'firebase/firestore';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  QrCode,
  UserCheck,
  Download,
  FileDown,
  Loader2,
  AlertTriangle,
  Building2,
  Users,
} from 'lucide-react';
import { db } from '../firebase';
import {
  AttendanceCorrectionRequest,
  AttendanceHoliday,
  AttendanceSessionRecord,
  CalendarDayRecord,
  CalendarDayStatus,
} from '../types/attendance';
import {
  buildEmployeeMonthlyCalendar,
} from '../utils/attendanceCalendarEngine';
import {
  buildAttendanceCsvContent,
  buildAttendanceReport,
  DEFAULT_REPORT_TIMEZONE,
  filterAttendanceLogs,
} from '../utils/attendanceReportEngine';
import { BUSINESS_TIMEZONE, resolveCanonicalEmployeeKey } from '../utils/attendanceSessionEngine';
import { loadPendingOperations } from '../services/attendanceService';
import { parseTimestamp } from '../utils/liveTrackingService';

const STATUS_BADGE: Record<CalendarDayStatus, { short: string; bg: string; dot: string }> = {
  PRESENT: { short: 'Present', bg: 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300', dot: 'bg-emerald-400' },
  LATE: { short: 'Late', bg: 'bg-amber-500/12 border-amber-500/30 text-amber-300', dot: 'bg-amber-400' },
  HALF_DAY: { short: 'Half Day', bg: 'bg-cyan-500/12 border-cyan-500/30 text-cyan-300', dot: 'bg-cyan-400' },
  ABSENT: { short: 'Absent', bg: 'bg-rose-500/10 border-rose-500/25 text-rose-300', dot: 'bg-rose-400' },
  ON_LEAVE: { short: 'Leave', bg: 'bg-indigo-500/12 border-indigo-500/30 text-indigo-300', dot: 'bg-indigo-400' },
  HOLIDAY: { short: 'Holiday', bg: 'bg-purple-500/12 border-purple-500/30 text-purple-300', dot: 'bg-purple-400' },
  WEEKLY_OFF: { short: 'Off', bg: 'bg-slate-900/60 border-slate-800/80 text-slate-500', dot: 'bg-slate-600' },
  PENDING_SYNC: { short: 'Pending', bg: 'bg-amber-500/15 border-amber-500/40 text-amber-200', dot: 'bg-amber-300' },
  INCOMPLETE: { short: 'Incomplete', bg: 'bg-rose-500/15 border-rose-500/40 text-rose-200', dot: 'bg-rose-400' },
  REQUIRES_REVIEW: { short: 'Review', bg: 'bg-amber-500/15 border-amber-500/40 text-amber-200', dot: 'bg-amber-400' },
  UPCOMING: { short: 'Upcoming', bg: 'bg-slate-950/50 border-slate-800/60 text-slate-500', dot: 'bg-slate-700' },
};

export default function AttendanceCalendar() {
  const { isAdmin, userPermissions, userProfile } = useOutletContext<any>() || {};
  const isManagerOrAdmin = Boolean(isAdmin || userPermissions?.viewReports || userPermissions?.manageSchedules);

  const now = new Date();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth()); // 0-indexed
  const [selectedDateKey, setSelectedDateKey] = useState(() =>
    now.toLocaleDateString('en-CA', { timeZone: BUSINESS_TIMEZONE })
  );

  // Filters
  const [selectedEmpId, setSelectedEmpId] = useState<string>('SELF');
  const [deptFilter, setDeptFilter] = useState<string>('All');
  const [siteFilter, setSiteFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');

  // Authoritative collections
  const [teamList, setTeamList] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [sessions, setSessions] = useState<AttendanceSessionRecord[]>([]);
  const [corrections, setCorrections] = useState<AttendanceCorrectionRequest[]>([]);
  const [leaves, setLeaves] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [holidays, setHolidays] = useState<AttendanceHoliday[]>([]);
  const [loading, setLoading] = useState(true);
  const [exportingPdf, setExportingPdf] = useState(false);

  const pendingOps = useMemo(() => loadPendingOperations(), [logs, sessions]);

  useEffect(() => {
    if (!db) {
      setLoading(false);
      return;
    }

    const activeEmail = String(userProfile?.email || '').toLowerCase();
    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(collection(db, 'team'), (snap) => {
        setTeamList(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      })
    );

    const qAtt =
      !isManagerOrAdmin && activeEmail
        ? query(collection(db, 'attendance'), where('userEmail', '==', userProfile.email), limit(300))
        : query(collection(db, 'attendance'), orderBy('timestamp', 'desc'), limit(500));
    unsubs.push(
      onSnapshot(qAtt, (snap) => {
        setLogs(
          snap.docs.map((d) => {
            const data = d.data() || {};
            return {
              id: d.id,
              ...data,
              timestamp: parseTimestamp(data.timestamp)?.toISOString() || data.timestamp,
            };
          })
        );
        setLoading(false);
      })
    );

    unsubs.push(
      onSnapshot(
        !isManagerOrAdmin && activeEmail
          ? query(collection(db, 'attendance_sessions'), where('userEmail', '==', userProfile.email), limit(150))
          : query(collection(db, 'attendance_sessions'), limit(400)),
        (snap) => setSessions(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as AttendanceSessionRecord))),
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(collection(db, 'attendance_correction_requests'), (snap) => {
        setCorrections(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as AttendanceCorrectionRequest)));
      }, () => {})
    );

    unsubs.push(
      onSnapshot(collection(db, 'leaves'), (snap) => {
        setLeaves(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      }, () => {})
    );

    unsubs.push(
      onSnapshot(collection(db, 'schedules'), (snap) => {
        setSchedules(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      }, () => {})
    );

    unsubs.push(
      onSnapshot(collection(db, 'attendance_holidays'), (snap) => {
        setHolidays(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as AttendanceHoliday)));
      }, () => {})
    );

    return () => unsubs.forEach((u) => u());
  }, [isManagerOrAdmin, userProfile?.email]);

  const filteredTeam = useMemo(() => {
    return teamList.filter((m) => {
      if (deptFilter !== 'All' && (m.department || m.branch || 'Operations') !== deptFilter) return false;
      if (siteFilter !== 'All' && (m.branch || 'Headquarters') !== siteFilter) return false;
      return true;
    });
  }, [teamList, deptFilter, siteFilter]);

  const departments = useMemo(
    () => Array.from(new Set(teamList.map((m) => m.department || m.branch).filter(Boolean))),
    [teamList]
  );
  const sites = useMemo(
    () => Array.from(new Set(teamList.map((m) => m.branch).filter(Boolean))),
    [teamList]
  );

  const activeTargetEmployee = useMemo(() => {
    if (selectedEmpId === 'SELF' || !isManagerOrAdmin) {
      const matched = teamList.find(
        (m) =>
          m.id === userProfile?.id ||
          (userProfile?.email && m.email?.toLowerCase() === userProfile.email.toLowerCase())
      );
      return (
        matched || {
          id: userProfile?.id || 'self',
          employeeId: userProfile?.employeeId || 'APEC-MEMBER',
          name: userProfile?.name || 'Employee',
          email: userProfile?.email || '',
          department: userProfile?.department || 'Operations',
        }
      );
    }
    return teamList.find((m) => m.id === selectedEmpId || m.employeeId === selectedEmpId) || filteredTeam[0] || userProfile;
  }, [selectedEmpId, isManagerOrAdmin, teamList, filteredTeam, userProfile]);

  const calendarData = useMemo(() => {
    return buildEmployeeMonthlyCalendar({
      employee: activeTargetEmployee,
      year: viewYear,
      monthIndex0: viewMonth,
      logs,
      sessionDocs: sessions,
      correctionRequests: corrections,
      leaves,
      schedules,
      holidays,
      pendingOperations: pendingOps,
    });
  }, [
    activeTargetEmployee,
    viewYear,
    viewMonth,
    logs,
    sessions,
    corrections,
    leaves,
    schedules,
    holidays,
    pendingOps,
  ]);

  // Team Attendance Matrix for selected day when Manager/Admin views organization overview
  const teamSelectedDayRows = useMemo(() => {
    if (!isManagerOrAdmin) return [];
    return filteredTeam.map((member) => {
      const res = buildEmployeeMonthlyCalendar({
        employee: member,
        year: viewYear,
        monthIndex0: viewMonth,
        logs,
        sessionDocs: sessions,
        correctionRequests: corrections,
        leaves,
        schedules,
        holidays,
      });
      const dayRec = res.days.find((d) => d.date === selectedDateKey);
      return {
        member,
        day: dayRec,
      };
    }).filter((row) => statusFilter === 'All' || row.day?.status === statusFilter);
  }, [
    isManagerOrAdmin,
    filteredTeam,
    viewYear,
    viewMonth,
    logs,
    sessions,
    corrections,
    leaves,
    schedules,
    holidays,
    selectedDateKey,
    statusFilter,
  ]);

  const selectedDayDetail: CalendarDayRecord | null = useMemo(
    () => calendarData.days.find((d) => d.date === selectedDateKey) || null,
    [calendarData.days, selectedDateKey]
  );

  const monthTitle = new Date(viewYear, viewMonth, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const stepMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const monthStartStr = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-01`;
  const monthEndDay = new Date(viewYear, viewMonth + 1, 0).getDate();
  const monthEndStr = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(monthEndDay).padStart(2, '0')}`;

  const handleExportMonthCsv = () => {
    const filtered = filterAttendanceLogs({
      logs,
      teamList,
      startDateStr: monthStartStr,
      endDateStr: monthEndStr,
      employeeFilter:
        selectedEmpId === 'SELF'
          ? activeTargetEmployee?.id || 'All'
          : selectedEmpId,
    });
    const report = buildAttendanceReport({
      filteredLogs: filtered,
      teamList,
      schedulesList: schedules,
      sessionDocs: sessions,
      correctionRequests: corrections,
      startDateStr: monthStartStr,
      endDateStr: monthEndStr,
    });
    const csv = buildAttendanceCsvContent(report);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `APEC_Calendar_Attendance_${monthStartStr}_to_${monthEndStr}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportMonthPdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const empIdFilter = selectedEmpId === 'SELF' ? activeTargetEmployee?.id || 'All' : selectedEmpId;
      const filtered = filterAttendanceLogs({
        logs,
        teamList,
        startDateStr: monthStartStr,
        endDateStr: monthEndStr,
        employeeFilter: empIdFilter,
      });
      const report = buildAttendanceReport({
        filteredLogs: filtered,
        teamList,
        schedulesList: schedules,
        sessionDocs: sessions,
        correctionRequests: corrections,
        startDateStr: monthStartStr,
        endDateStr: monthEndStr,
      });
      const { downloadAttendancePdf } = await import('../reports/pdf/services/generateAttendancePDF');
      await downloadAttendancePdf({
        report,
        employeeFilterId: empIdFilter,
        employeeFilterLabel: activeTargetEmployee?.name || 'Employee',
        searchTerm: '',
        mode: 'executive',
      });
    } finally {
      setExportingPdf(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-20 sm:pb-12">
      {/* Header */}
      <div className="glass-card rounded-2xl border border-white/10 p-4 lg:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400 font-mono">
            Authoritative Attendance Timeline
          </span>
          <h2 className="text-xl font-bold text-slate-100 flex items-center gap-2 mt-0.5">
            <CalendarIcon className="w-5 h-5 text-cyan-400" />
            Attendance Calendar
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Viewing {activeTargetEmployee?.name || 'Employee'} ({activeTargetEmployee?.employeeId || 'N/A'}) • {DEFAULT_REPORT_TIMEZONE}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-xl p-1">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
              aria-label="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 text-xs font-bold text-slate-100 min-w-[130px] text-center">
              {monthTitle}
            </span>
            <button
              type="button"
              onClick={() => stepMonth(1)}
              className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
              aria-label="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              const t = new Date();
              setViewYear(t.getFullYear());
              setViewMonth(t.getMonth());
              setSelectedDateKey(t.toLocaleDateString('en-CA', { timeZone: BUSINESS_TIMEZONE }));
            }}
            className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 hover:border-cyan-500/40 text-xs font-semibold text-cyan-300 cursor-pointer"
          >
            Today
          </button>

          {isManagerOrAdmin && (
            <>
              <button
                type="button"
                onClick={handleExportMonthCsv}
                className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-600 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                CSV
              </button>
              <button
                type="button"
                onClick={handleExportMonthPdf}
                disabled={exportingPdf}
                className="px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {exportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />}
                PDF Report
              </button>
            </>
          )}
        </div>
      </div>

      {/* Manager / Admin Filters */}
      {isManagerOrAdmin && (
        <div className="glass-card rounded-2xl border border-white/10 p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Employee</label>
            <select
              value={selectedEmpId}
              onChange={(e) => setSelectedEmpId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-200"
            >
              <option value="SELF">My Attendance</option>
              {filteredTeam.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.employeeId || 'N/A'})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Department</label>
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-200"
            >
              <option value="All">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Site / Branch</label>
            <select
              value={siteFilter}
              onChange={(e) => setSiteFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-200"
            >
              <option value="All">All Sites</option>
              {sites.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Team Day Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-200"
            >
              <option value="All">All Statuses</option>
              <option value="PRESENT">Present</option>
              <option value="LATE">Late Arrival</option>
              <option value="ABSENT">Absent</option>
              <option value="INCOMPLETE">Incomplete / Missing Out</option>
              <option value="REQUIRES_REVIEW">Requires Review</option>
              <option value="ON_LEAVE">On Leave</option>
            </select>
          </div>
        </div>
      )}

      {/* Monthly KPI Strip */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
        {[
          { label: 'Present', val: calendarData.summary.presentDays, cls: 'text-emerald-400' },
          { label: 'Late', val: calendarData.summary.lateDays, cls: 'text-amber-400' },
          { label: 'Absent', val: calendarData.summary.absentDays, cls: 'text-rose-400' },
          { label: 'Leave / Holiday', val: calendarData.summary.leaveDays + calendarData.summary.holidayDays, cls: 'text-indigo-300' },
          { label: 'Review / Inc.', val: calendarData.summary.incompleteDays + calendarData.summary.reviewDays, cls: 'text-amber-300' },
          { label: 'Worked Total', val: calendarData.summary.totalWorkedDisplay, cls: 'text-cyan-300' },
        ].map((k) => (
          <div key={k.label} className="glass-card rounded-xl border border-slate-800/80 p-3">
            <span className="text-[10px] uppercase font-bold text-slate-400 block">{k.label}</span>
            <span className={`text-lg font-extrabold font-mono mt-0.5 block ${k.cls}`}>{k.val}</span>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Monthly Grid */}
        <div className="lg:col-span-8 glass-card rounded-2xl border border-white/10 p-4 space-y-3">
          <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-bold uppercase text-slate-500 font-mono">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="py-1">{d}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {calendarData.days.map((day) => {
              const badge = STATUS_BADGE[day.status];
              const isSelected = day.date === selectedDateKey;
              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => setSelectedDateKey(day.date)}
                  className={`min-h-[68px] sm:min-h-[82px] p-1.5 sm:p-2 rounded-xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                    badge.bg
                  } ${!day.isCurrentMonth ? 'opacity-35' : ''} ${
                    isSelected ? 'ring-2 ring-cyan-400' : 'hover:border-slate-500'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-xs font-bold font-mono">{day.dayOfMonth}</span>
                    <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
                  </div>
                  <div className="space-y-0.5">
                    <span className="text-[9.5px] font-bold block truncate">{badge.short}</span>
                    {day.totalDurationMs > 0 && (
                      <span className="text-[9px] font-mono opacity-85 block">{day.durationDisplay}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Weekly Summaries */}
          <div className="pt-2 border-t border-slate-800/80 grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
            {calendarData.weeklySummaries.map((w) => (
              <div key={w.weekLabel} className="p-2 rounded-lg bg-slate-950/70 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">{w.weekLabel}</span>
                <span className="font-mono font-bold text-cyan-300 block">{w.workedDisplay}</span>
                <span className="text-[10px] text-slate-500">{w.presentCount} days • {w.issueCount} flag(s)</span>
              </div>
            ))}
          </div>
        </div>

        {/* Selected Day Details Panel */}
        <div className="lg:col-span-4 glass-card rounded-2xl border border-white/10 p-4 space-y-4">
          <div className="border-b border-slate-800/80 pb-3">
            <span className="text-[10px] font-mono uppercase text-cyan-400">Daily Attendance Detail</span>
            <h3 className="text-base font-bold text-slate-100 mt-0.5">{selectedDateKey}</h3>
            {selectedDayDetail && (
              <span
                className={`inline-block mt-1.5 text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                  STATUS_BADGE[selectedDayDetail.status].bg
                }`}
              >
                {selectedDayDetail.statusLabel}
              </span>
            )}
          </div>

          {selectedDayDetail ? (
            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1.5 font-mono">
                <div className="flex justify-between">
                  <span className="text-slate-500">Assigned Shift:</span>
                  <span className="text-slate-200">{selectedDayDetail.assignedShiftText || 'Unscheduled'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Punch In:</span>
                  <span className="text-emerald-300">
                    {selectedDayDetail.firstPunchInIso
                      ? new Date(selectedDayDetail.firstPunchInIso).toLocaleTimeString('en-US', {
                          timeZone: BUSINESS_TIMEZONE,
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: true,
                        })
                      : '-'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Punch Out:</span>
                  <span className="text-indigo-300">
                    {selectedDayDetail.lastPunchOutIso
                      ? new Date(selectedDayDetail.lastPunchOutIso).toLocaleTimeString('en-US', {
                          timeZone: BUSINESS_TIMEZONE,
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: true,
                        })
                      : '-'}
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-800 pt-1.5">
                  <span className="text-slate-500">Worked Duration:</span>
                  <span className="text-cyan-300 font-bold">{selectedDayDetail.durationDisplay}</span>
                </div>
              </div>

              {selectedDayDetail.sessions.map((sess) => (
                <div key={sess.sessionId} className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between font-bold text-slate-200">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-cyan-400" />
                      Source: {sess.attendanceSource || 'MANUAL'}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">{sess.status}</span>
                  </div>
                  {sess.checkInLocation && (
                    <p className="text-slate-400 flex items-start gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                      <span>{sess.checkInLocation.address}</span>
                    </p>
                  )}
                  {sess.qrVerification && (
                    <p className="text-cyan-300 flex items-center gap-1">
                      <QrCode className="w-3.5 h-3.5 shrink-0" />
                      QR Verified: {sess.qrVerification.locationName}
                    </p>
                  )}
                  {sess.faceVerification && (
                    <p className="text-emerald-300 flex items-center gap-1">
                      <UserCheck className="w-3.5 h-3.5 shrink-0" />
                      {sess.faceVerification.method === 'BIOMETRIC_FACE_LIVENESS'
                        ? `Face + Liveness Verified (${Math.round((sess.faceVerification.confidence || 0) * 100)}%)`
                        : `Policy Alternative (${sess.faceVerification.fallbackReason})`}
                    </p>
                  )}
                  {sess.adminCorrection && (
                    <p className="text-amber-300 flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      Corrected by {sess.adminCorrection.correctedByName}: {sess.adminCorrection.correctionReason}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">Select any date on the calendar to inspect session details.</p>
          )}
        </div>
      </div>

      {/* Team Daily Status Matrix (Manager & Admin View) */}
      {isManagerOrAdmin && teamSelectedDayRows.length > 0 && (
        <div className="glass-card rounded-2xl border border-white/10 p-4 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
            <Users className="w-4 h-4 text-cyan-400" />
            Team Attendance on {selectedDateKey} ({teamSelectedDayRows.length})
          </h4>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-[10px] uppercase font-mono text-slate-400">
                  <th className="py-2 pr-3">Employee</th>
                  <th className="py-2 px-2">Dept / Site</th>
                  <th className="py-2 px-2">Status</th>
                  <th className="py-2 px-2">Check-In</th>
                  <th className="py-2 px-2">Check-Out</th>
                  <th className="py-2 pl-2 text-right">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {teamSelectedDayRows.map(({ member, day }) => (
                  <tr
                    key={member.id}
                    onClick={() => setSelectedEmpId(member.id)}
                    className="hover:bg-slate-900/40 cursor-pointer text-slate-200"
                  >
                    <td className="py-2 pr-3 font-semibold">{member.name} <span className="text-[10px] font-mono text-slate-400">({member.employeeId})</span></td>
                    <td className="py-2 px-2 text-slate-400">{member.department || 'Ops'} • {member.branch || 'HQ'}</td>
                    <td className="py-2 px-2">
                      {day && (
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${STATUS_BADGE[day.status].bg}`}>
                          {STATUS_BADGE[day.status].short}
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-2 font-mono text-[11px]">
                      {day?.firstPunchInIso ? new Date(day.firstPunchInIso).toLocaleTimeString('en-US', { timeZone: BUSINESS_TIMEZONE, hour: '2-digit', minute: '2-digit', hour12: true }) : '-'}
                    </td>
                    <td className="py-2 px-2 font-mono text-[11px]">
                      {day?.lastPunchOutIso ? new Date(day.lastPunchOutIso).toLocaleTimeString('en-US', { timeZone: BUSINESS_TIMEZONE, hour: '2-digit', minute: '2-digit', hour12: true }) : '-'}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono font-bold text-cyan-300">
                      {day?.durationDisplay || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
