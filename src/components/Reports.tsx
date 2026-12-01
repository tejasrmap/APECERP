import React, { useState, useEffect, useMemo } from 'react';
import { flushSync } from 'react-dom';
import { useOutletContext, Navigate } from 'react-router-dom';
import { collection, onSnapshot } from 'firebase/firestore';
import {
  FileText,
  Clock,
  Users,
  MapPin,
  Download,
  Printer,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ShieldAlert,
  Building2,
  Activity,
  ExternalLink,
} from 'lucide-react';
import { db } from '../firebase';
import SearchBar from './common/SearchBar';
import {
  buildAttendanceCsvContent,
  buildAttendanceReport,
  DEFAULT_REPORT_TIMEZONE,
  filterAttendanceLogs,
  formatReportDate,
  formatReportTime,
  toReportDateKey,
} from '../utils/attendanceReportEngine';
import { ExecutiveAttendancePrintView } from './reports/ExecutiveAttendancePrintView';

export default function Reports() {
  const { isAdmin, userPermissions } = useOutletContext<any>();

  // Silently redirect non-authorized users to /dashboard
  if (!isAdmin && !userPermissions?.viewReports) {
    return <Navigate to="/dashboard" replace />;
  }

  // Filter States (using authoritative report timezone)
  const [startDateStr, setStartDateStr] = useState(() =>
    toReportDateKey(new Date(), DEFAULT_REPORT_TIMEZONE)
  );
  const [endDateStr, setEndDateStr] = useState(() =>
    toReportDateKey(new Date(), DEFAULT_REPORT_TIMEZONE)
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState<string>('All');

  // Firebase Collections States
  const [attendanceLogs, setAttendanceLogs] = useState<any[]>([]);
  const [teamList, setTeamList] = useState<any[]>([]);
  const [schedulesList, setSchedulesList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [generatedAt, setGeneratedAt] = useState<Date>(() => new Date());

  // Fetch collections
  useEffect(() => {
    if (!db) {
      setTeamList([
        {
          id: '1',
          name: 'Rahul Sharma',
          email: 'rahul@apecpowersolutions.com',
          employeeId: 'APEC-1002',
          department: 'Operations',
          role: 'Lead Electrician',
        },
        {
          id: '2',
          name: 'Sanjay Kumar',
          email: 'sanjay@apecpowersolutions.com',
          employeeId: 'APEC-1003',
          department: 'Safety & QA',
          role: 'Safety Engineer',
        },
      ]);
      setAttendanceLogs([
        {
          id: 'mock-1',
          employeeId: 'APEC-1002',
          userName: 'Rahul Sharma',
          userEmail: 'rahul@apecpowersolutions.com',
          type: 'punch_in',
          timestamp: new Date().toISOString(),
          location: {
            latitude: 15.3647,
            longitude: 75.124,
            address: 'Hubli Substation Entry',
          },
        },
      ]);
      setLoading(false);
      return;
    }

    const unsubTeam = onSnapshot(collection(db, 'team'), (snap) => {
      setTeamList(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    const unsubSchedules = onSnapshot(
      collection(db, 'schedules'),
      (snap) => {
        setSchedulesList(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      (err) => {
        console.warn('Schedules enrichment listener error in Reports:', err);
      }
    );

    const unsubAttendance = onSnapshot(collection(db, 'attendance'), (snap) => {
      const list = snap.docs.map((d) => {
        const data = d.data();
        let tsString = new Date().toISOString();
        if (data.timestamp) {
          if (typeof data.timestamp.toDate === 'function') {
            tsString = data.timestamp.toDate().toISOString();
          } else if (data.timestamp.seconds) {
            tsString = new Date(data.timestamp.seconds * 1000).toISOString();
          } else if (typeof data.timestamp === 'string') {
            tsString = data.timestamp;
          }
        }
        return {
          id: d.id,
          ...data,
          timestamp: tsString,
        };
      });
      setAttendanceLogs(list);
      setLoading(false);
    });

    return () => {
      unsubTeam();
      unsubSchedules();
      unsubAttendance();
    };
  }, []);

  // Quick preset ranges in report timezone
  const applyPreset = (preset: 'today' | 'yesterday' | 'week' | 'month') => {
    const now = new Date();
    const start = new Date(now);
    const end = new Date(now);

    if (preset === 'yesterday') {
      start.setDate(now.getDate() - 1);
      end.setDate(now.getDate() - 1);
    } else if (preset === 'week') {
      start.setDate(now.getDate() - 7);
    } else if (preset === 'month') {
      start.setDate(now.getDate() - 30);
    }

    setStartDateStr(toReportDateKey(start, DEFAULT_REPORT_TIMEZONE));
    setEndDateStr(toReportDateKey(end, DEFAULT_REPORT_TIMEZONE));
  };

  // Single authoritative filtered attendance dataset shared across UI, Print/PDF, and CSV
  const filteredAttendance = useMemo(
    () =>
      filterAttendanceLogs({
        logs: attendanceLogs,
        teamList,
        startDateStr,
        endDateStr,
        employeeFilter,
        searchTerm,
        timeZone: DEFAULT_REPORT_TIMEZONE,
      }),
    [attendanceLogs, teamList, startDateStr, endDateStr, employeeFilter, searchTerm]
  );

  // Single authoritative executive report model
  const report = useMemo(
    () =>
      buildAttendanceReport({
        filteredLogs: filteredAttendance,
        teamList,
        schedulesList,
        startDateStr,
        endDateStr,
        timeZone: DEFAULT_REPORT_TIMEZONE,
      }),
    [filteredAttendance, teamList, schedulesList, startDateStr, endDateStr]
  );

  const employeeFilterLabel = useMemo(() => {
    if (employeeFilter === 'All') return 'All Employees';
    const found = teamList.find((t) => t.id === employeeFilter);
    return found ? `${found.name}${found.employeeId ? ` (${found.employeeId})` : ''}` : 'Selected Employee';
  }, [employeeFilter, teamList]);

  const generatedAtDisplay = useMemo(() => {
    return `${formatReportDate(generatedAt, DEFAULT_REPORT_TIMEZONE)}, ${formatReportTime(
      generatedAt,
      DEFAULT_REPORT_TIMEZONE
    )}`;
  }, [generatedAt]);

  // Export reconciled report dataset to CSV
  const handleExportCSV = () => {
    const csvBody = buildAttendanceCsvContent(report);
    const blob = new Blob([csvBody], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `APEC_Attendance_Report_${startDateStr}_to_${endDateStr}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    flushSync(() => {
      setGeneratedAt(new Date());
    });
    window.print();
  };

  if (loading) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-[#070a13]/50 backdrop-blur-sm z-30">
        <Loader2 className="w-10 h-10 animate-spin text-cyan-400" />
      </div>
    );
  }

  const { summary, departmentBreakdown, siteBreakdown, auditItems, sessions } = report;

  return (
    <div className="space-y-6 pb-20 sm:pb-12 print:block print:space-y-0 print:bg-white print:text-slate-900 print:p-0 print:m-0">
      {/* Executive A4 Landscape Print & PDF Overrides */}
      <style
        dangerouslySetInnerHTML={{
          __html: `
        @media print {
          @page {
            size: A4 landscape;
            margin: 12mm 12mm 16mm 12mm;
            @bottom-left {
              content: "APEC Power Solutions Pvt. Ltd. — Confidential / Internal Use";
              font-family: Inter, system-ui, sans-serif;
              font-size: 8.5pt;
              color: #475569;
            }
            @bottom-center {
              content: "Reporting Period: ${startDateStr} to ${endDateStr}";
              font-family: Inter, system-ui, sans-serif;
              font-size: 8.5pt;
              color: #475569;
            }
            @bottom-right {
              content: "Page " counter(page) " of " counter(pages);
              font-family: Inter, system-ui, sans-serif;
              font-size: 8.5pt;
              font-weight: 700;
              color: #0f294a;
            }
          }
          html, body, #root, .apec-app-shell, main, .apec-scroll-container, .apec-content-wrap, .max-w-7xl {
            background: #ffffff !important;
            background-color: #ffffff !important;
            color: #0f172a !important;
            width: 100% !important;
            max-width: none !important;
            height: auto !important;
            min-height: 0 !important;
            max-height: none !important;
            overflow: visible !important;
            overflow-x: visible !important;
            overflow-y: visible !important;
            position: static !important;
            display: block !important;
            margin: 0 !important;
            padding: 0 !important;
            transform: none !important;
            box-shadow: none !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          aside, nav, main > header, .sidebar, .apec-bg-ambience, .print\\:hidden, .apec-festive-no-print {
            display: none !important;
            visibility: hidden !important;
          }
          .apec-executive-print-root {
            display: block !important;
            width: 100% !important;
            background: #ffffff !important;
            color: #0f172a !important;
          }
          .apec-page-break-before {
            break-before: page !important;
            page-break-before: always !important;
          }
          .apec-executive-print-root table thead {
            display: table-header-group !important;
          }
          .apec-executive-print-root table tr {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
        }
      `,
        }}
      />

      {/* Dedicated Executive Print / PDF Document View (Hidden on screen, active on print/PDF) */}
      <ExecutiveAttendancePrintView
        report={report}
        generatedAtDisplay={generatedAtDisplay}
        employeeFilterLabel={employeeFilterLabel}
        searchTerm={searchTerm}
      />

      {/* ────────────── ON-SCREEN INTERACTIVE REPORTS CONSOLE (Hidden in Print/PDF) ────────────── */}
      <div className="space-y-5 print:hidden">
        {/* Top Action Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 p-4 lg:p-6 rounded-2xl glass-card border border-white/10">
          <div>
            <span className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest font-mono">
              Operations Center
            </span>
            <h3 className="text-xl font-bold text-slate-100 flex items-center gap-2 mt-0.5">
              <FileText className="w-5 h-5 text-cyan-400" />
              Operational &amp; Attendance Reports
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Period:{' '}
              <span className="font-mono text-cyan-400 font-bold">{startDateStr}</span> to{' '}
              <span className="font-mono text-cyan-400 font-bold">{endDateStr}</span>{' '}
              <span className="text-slate-500">• {report.timezoneLabel}</span>
            </p>
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={handlePrint}
              className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-cyan-500/40 text-slate-200 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4 text-cyan-400" />
              Print / Export PDF
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-cyan-400 hover:from-cyan-400 hover:to-cyan-300 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Export to CSV
            </button>
          </div>
        </div>

        {/* Date Presets, Employee Dropdown & Search Filters */}
        <div className="p-4 sm:p-5 rounded-2xl glass-card border border-white/10 space-y-3.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider shrink-0">
                Presets:
              </span>
              <div className="grid grid-cols-4 sm:flex items-center gap-1.5">
                {(['today', 'yesterday', 'week', 'month'] as const).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-900 border border-slate-800 hover:border-slate-700 text-[10px] font-semibold text-slate-400 hover:text-slate-200 transition-colors uppercase tracking-wider cursor-pointer text-center"
                  >
                    {preset === 'week' ? '7 Days' : preset === 'month' ? '30 Days' : preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:flex items-center gap-2 sm:gap-3 w-full lg:w-auto">
              <div className="flex items-center gap-1.5 bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-1.5">
                <span className="text-[10px] font-bold text-slate-500 uppercase font-mono">From:</span>
                <input
                  type="date"
                  value={startDateStr}
                  onChange={(e) => setStartDateStr(e.target.value)}
                  className="bg-transparent text-slate-200 text-xs focus:outline-none font-mono w-full"
                />
              </div>
              <div className="flex items-center gap-1.5 bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-1.5">
                <span className="text-[10px] font-bold text-slate-500 uppercase font-mono">To:</span>
                <input
                  type="date"
                  value={endDateStr}
                  onChange={(e) => setEndDateStr(e.target.value)}
                  className="bg-transparent text-slate-200 text-xs focus:outline-none font-mono w-full"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3 pt-3 border-t border-slate-900/60 items-center">
            <div className="relative h-11 sm:h-12 w-full lg:col-span-2">
              <select
                value={employeeFilter}
                onChange={(e) => setEmployeeFilter(e.target.value)}
                className="w-full h-full appearance-none bg-slate-900/70 border border-slate-800/90 hover:border-slate-700/80 focus:border-cyan-500/60 rounded-xl sm:rounded-2xl pl-3.5 pr-9 text-xs sm:text-[13px] text-slate-200 focus:outline-none cursor-pointer"
              >
                <option value="All">All Employees</option>
                {teamList.map((emp) => (
                  <option key={emp.id} value={emp.id} className="bg-slate-900 text-slate-200">
                    {emp.name} {emp.employeeId ? `(${emp.employeeId})` : ''}
                  </option>
                ))}
              </select>
              <div className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500">
                <ChevronDown className="w-4 h-4" />
              </div>
            </div>

            <div className="col-span-1 md:col-span-1 lg:col-span-4">
              <SearchBar
                placeholder="Search by employee name, ID, email, department, site, or location..."
                value={searchTerm}
                onChange={setSearchTerm}
                onClear={() => setSearchTerm('')}
                resultCount={filteredAttendance.length}
              />
            </div>
          </div>
        </div>

        {/* Executive Summary KPIs + Narrative (Reconciled with Register & PDF) */}
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Total Records', value: summary.totalRecords, sub: `${summary.rawLogCount} raw punches`, icon: FileText, color: 'text-slate-100' },
              { label: 'Unique Employees', value: summary.uniqueEmployees, sub: 'Active identities', icon: Users, color: 'text-cyan-400' },
              { label: 'Completed', value: summary.completedSessions, sub: 'In & Out verified', icon: CheckCircle2, color: 'text-emerald-400' },
              { label: 'Active Sessions', value: summary.activeSessions, sub: 'Punch Out Pending', icon: Activity, color: 'text-cyan-300' },
              { label: 'Missing Punch-Out', value: summary.missingPunchOuts, sub: 'Incomplete prior shifts', icon: Clock, color: 'text-amber-400' },
              { label: 'Audit Exceptions', value: summary.attendanceExceptions, sub: 'Require review', icon: ShieldAlert, color: summary.attendanceExceptions > 0 ? 'text-rose-400' : 'text-slate-300' },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.label}
                  className="p-3.5 rounded-xl bg-[#0b1220] border border-slate-800/90 flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[11px] font-semibold text-slate-400 truncate">{card.label}</span>
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${card.color}`} />
                  </div>
                  <div className={`text-xl font-bold font-mono ${card.color}`}>{card.value}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5 truncate">{card.sub}</div>
                </div>
              );
            })}
          </div>

          <div className="p-3.5 rounded-xl bg-[#0b1322] border border-cyan-500/20 text-xs text-slate-300 leading-relaxed">
            <span className="font-bold text-cyan-300">Executive Summary: </span>
            {report.narrative}
          </div>
        </div>

        {/* Analytics Overview (Department & Site) */}
        {summary.totalRecords > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-[#0b1220] border border-slate-800/90">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-200 uppercase tracking-wider mb-3">
                <Building2 className="w-4 h-4 text-cyan-400" />
                Department Breakdown
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                      <th className="py-2 pr-2">Department</th>
                      <th className="py-2 px-2 text-right">Staff</th>
                      <th className="py-2 px-2 text-right">Sessions</th>
                      <th className="py-2 px-2 text-right">Done</th>
                      <th className="py-2 pl-2 text-right">Active</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {departmentBreakdown.map((d) => (
                      <tr key={d.department}>
                        <td className="py-2 pr-2 font-semibold text-slate-200">{d.department}</td>
                        <td className="py-2 px-2 text-right font-mono text-slate-400">{d.uniqueEmployees}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-slate-100">{d.sessions}</td>
                        <td className="py-2 px-2 text-right font-mono text-emerald-400">{d.completed}</td>
                        <td className="py-2 pl-2 text-right font-mono text-cyan-300">{d.active}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#0b1220] border border-slate-800/90">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-200 uppercase tracking-wider mb-3">
                <MapPin className="w-4 h-4 text-cyan-400" />
                Site Breakdown
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                      <th className="py-2 pr-2">Site / Project</th>
                      <th className="py-2 px-2 text-right">Count</th>
                      <th className="py-2 px-2 text-right">Staff</th>
                      <th className="py-2 pl-2 text-right">Active</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {siteBreakdown.map((st) => (
                      <tr key={st.site}>
                        <td className="py-2 pr-2 font-semibold text-slate-200">{st.site}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-slate-100">{st.sessions}</td>
                        <td className="py-2 px-2 text-right font-mono text-slate-400">{st.uniqueEmployees}</td>
                        <td className="py-2 pl-2 text-right font-mono text-cyan-300">{st.active}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Audit Review Panel (When Flagged Sessions Exist) */}
        {auditItems.length > 0 && (
          <div className="p-4 rounded-xl bg-rose-950/15 border border-rose-500/25 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-rose-300 uppercase tracking-wider">
              <AlertTriangle className="w-4 h-4 text-rose-400" />
              Session Audit Review ({auditItems.length} Flag{auditItems.length > 1 ? 's' : ''})
            </div>
            <div className="space-y-2">
              {auditItems.map((item) => (
                <div
                  key={item.id}
                  className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-100">{item.employeeName}</span>{' '}
                    <span className="text-[11px] font-mono text-slate-400">({item.employeeId})</span>
                    <span className="mx-1.5 text-slate-600">•</span>
                    <span className="text-[11px] font-mono text-cyan-300">{item.timestamps}</span>
                    <p className="text-[11px] text-slate-400 mt-0.5">{item.reason}</p>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0 w-fit">
                    {item.reviewStatus}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Detailed Attendance Register (On-Screen Mobile Cards + Desktop Table) */}
        <div className="rounded-2xl glass-card border border-white/10 overflow-hidden p-4 sm:p-5">
          <h4 className="text-xs font-bold text-slate-100 uppercase tracking-wider mb-4 border-b border-slate-900 pb-3 font-mono flex items-center justify-between">
            <span>Detailed Attendance Register</span>
            <span className="text-[10px] text-cyan-400 font-mono font-normal">
              {sessions.length} records
            </span>
          </h4>

          {sessions.length === 0 ? (
            <div className="p-12 text-center text-slate-500 italic text-sm">
              No matching attendance log entries found in the specified range.
            </div>
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="block lg:hidden space-y-3">
                {sessions.map((s) => (
                  <div key={s.id} className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-bold text-sm text-slate-100 block truncate">{s.employeeName}</span>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 text-cyan-400 font-mono font-bold border border-slate-800">
                            {s.employeeId}
                          </span>
                          <span className="text-[10px] text-slate-400 truncate">
                            {s.department}
                            {s.designation ? ` • ${s.designation}` : ''}
                          </span>
                        </div>
                        {s.email && <span className="text-[10px] text-slate-500 font-mono block truncate mt-0.5">{s.email}</span>}
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-xs font-mono font-bold text-cyan-300 block">{s.durationDisplay}</span>
                        <span
                          className={`text-[9.5px] font-bold px-2 py-0.5 rounded inline-block mt-1 border ${
                            s.status === 'COMPLETED'
                              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                              : s.status === 'ACTIVE'
                              ? 'bg-cyan-500/12 text-cyan-300 border-cyan-500/30'
                              : 'bg-amber-500/12 text-amber-300 border-amber-500/30'
                          }`}
                        >
                          {s.statusLabel}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/80 text-xs">
                      <div className="bg-slate-900/50 p-2.5 rounded-lg border border-slate-800">
                        <span className="text-[9px] font-bold text-cyan-400 uppercase tracking-wider block font-mono">
                          Check-In
                        </span>
                        {s.checkIn ? (
                          <>
                            <span className="font-mono text-slate-100 text-[11px] block mt-0.5">
                              {s.checkInTimeDisplay} • {s.checkInDateDisplay}
                            </span>
                            <span className="text-[10px] text-slate-400 block mt-1 break-words">
                              {s.checkInLocation.address ||
                                (s.checkInLocation.coordinatesOnly ? 'Coordinates Only' : 'GPS Recorded')}
                            </span>
                            {s.checkInLocation.coordinates && (
                              <span className="text-[9px] font-mono text-slate-500 block mt-0.5">
                                {s.checkInLocation.coordinates}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-slate-500 font-mono">-</span>
                        )}
                      </div>

                      <div className="bg-slate-900/50 p-2.5 rounded-lg border border-slate-800">
                        <span className="text-[9px] font-bold text-indigo-400 uppercase tracking-wider block font-mono">
                          Check-Out
                        </span>
                        {s.checkOut ? (
                          <>
                            <span className="font-mono text-slate-100 text-[11px] block mt-0.5">
                              {s.checkOutTimeDisplay} • {s.checkOutDateDisplay}
                            </span>
                            <span className="text-[10px] text-slate-400 block mt-1 break-words">
                              {s.checkOutLocation.address ||
                                (s.checkOutLocation.coordinatesOnly ? 'Coordinates Only' : 'GPS Recorded')}
                            </span>
                            {s.checkOutLocation.coordinates && (
                              <span className="text-[9px] font-mono text-slate-500 block mt-0.5">
                                {s.checkOutLocation.coordinates}
                              </span>
                            )}
                          </>
                        ) : s.status === 'ACTIVE' ? (
                          <div className="mt-1">
                            <span className="text-cyan-300 font-bold text-[10px] block">ACTIVE SESSION</span>
                            <span className="text-slate-400 text-[9.5px] block">Punch Out Pending</span>
                          </div>
                        ) : (
                          <span className="text-amber-300 text-[10px] font-mono block mt-1">Not Recorded</span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Register Table */}
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 uppercase text-[10px] font-mono tracking-wider">
                      <th className="py-3 px-3">Employee</th>
                      <th className="py-3 px-2">Emp ID</th>
                      <th className="py-3 px-2">Dept / Role</th>
                      <th className="py-3 px-2">Check-In</th>
                      <th className="py-3 px-2">Check-In Location</th>
                      <th className="py-3 px-2">Check-Out</th>
                      <th className="py-3 px-2">Check-Out Location</th>
                      <th className="py-3 px-2 text-center">Duration</th>
                      <th className="py-3 px-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {sessions.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-900/35 text-slate-200 align-top">
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-100">{s.employeeName}</div>
                          {s.email && (
                            <div className="text-[10px] text-slate-400 font-mono break-all mt-0.5">
                              {s.email}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-2 font-mono text-cyan-400 font-semibold whitespace-nowrap">
                          {s.employeeId}
                        </td>
                        <td className="py-3 px-2">
                          <div className="text-slate-200 font-medium">{s.department}</div>
                          {s.designation && (
                            <div className="text-[10px] text-slate-400">{s.designation}</div>
                          )}
                        </td>
                        <td className="py-3 px-2 font-mono whitespace-nowrap">
                          {s.checkIn ? (
                            <>
                              <div className="text-cyan-300 font-semibold">{s.checkInTimeDisplay}</div>
                              <div className="text-[10px] text-slate-500">{s.checkInDateDisplay}</div>
                            </>
                          ) : (
                            <span className="text-slate-600">-</span>
                          )}
                        </td>
                        <td className="py-3 px-2 max-w-[200px]">
                          {s.checkIn ? (
                            <div className="space-y-0.5">
                              <div className="text-[11px] text-slate-300 break-words">
                                {s.checkInLocation.address ||
                                  (s.checkInLocation.coordinatesOnly ? 'Coordinates Only' : 'GPS Recorded')}
                              </div>
                              {s.checkInLocation.coordinates && (
                                <div className="text-[10px] font-mono text-slate-500 flex items-center gap-1">
                                  <span>{s.checkInLocation.coordinates}</span>
                                  {s.checkInLocation.mapUrl && (
                                    <a
                                      href={s.checkInLocation.mapUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-cyan-400 hover:text-cyan-300"
                                      title="Open Check-In Map"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-600">-</span>
                          )}
                        </td>
                        <td className="py-3 px-2 font-mono whitespace-nowrap">
                          {s.checkOut ? (
                            <>
                              <div className="text-indigo-300 font-semibold">{s.checkOutTimeDisplay}</div>
                              <div className="text-[10px] text-slate-500">{s.checkOutDateDisplay}</div>
                            </>
                          ) : s.status === 'ACTIVE' ? (
                            <div>
                              <span className="text-cyan-300 font-bold text-[10px] block">ACTIVE SESSION</span>
                              <span className="text-slate-400 text-[10px] block">Punch Out Pending</span>
                            </div>
                          ) : (
                            <span className="text-amber-300 text-[10px]">Not Recorded</span>
                          )}
                        </td>
                        <td className="py-3 px-2 max-w-[200px]">
                          {s.checkOut ? (
                            <div className="space-y-0.5">
                              <div className="text-[11px] text-slate-300 break-words">
                                {s.checkOutLocation.address ||
                                  (s.checkOutLocation.coordinatesOnly ? 'Coordinates Only' : 'GPS Recorded')}
                              </div>
                              {s.checkOutLocation.coordinates && (
                                <div className="text-[10px] font-mono text-slate-500 flex items-center gap-1">
                                  <span>{s.checkOutLocation.coordinates}</span>
                                  {s.checkOutLocation.mapUrl && (
                                    <a
                                      href={s.checkOutLocation.mapUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-cyan-400 hover:text-cyan-300"
                                      title="Open Check-Out Map"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-600">-</span>
                          )}
                        </td>
                        <td className="py-3 px-2 text-center font-mono font-bold text-slate-100 whitespace-nowrap">
                          {s.durationDisplay}
                        </td>
                        <td className="py-3 px-2 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border inline-block ${
                              s.status === 'COMPLETED'
                                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                                : s.status === 'ACTIVE'
                                ? 'bg-cyan-500/12 text-cyan-300 border-cyan-500/30'
                                : 'bg-amber-500/12 text-amber-300 border-amber-500/30'
                            }`}
                          >
                            {s.statusLabel}
                          </span>
                          {s.auditFlags.length > 0 && (
                            <div className="text-[9.5px] text-rose-400 font-semibold mt-1">
                              Review Flagged
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
