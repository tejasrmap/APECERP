import React from 'react';
import { AttendanceReportResult } from '../../utils/attendanceReportEngine';

interface ExecutiveAttendancePrintViewProps {
  report: AttendanceReportResult;
  generatedAtDisplay: string;
  employeeFilterLabel: string;
  searchTerm: string;
  logoSrc?: string;
}

const AUDIT_CATEGORY_LABEL: Record<string, string> = {
  POTENTIAL_DUPLICATE: 'Potential Duplicate',
  OVERLAPPING_SESSION: 'Overlapping Session',
  UNUSUALLY_SHORT_SESSION: 'Short Session (<5m)',
  INCOMPLETE_SESSION: 'Incomplete Session',
  LOCATION_INCONSISTENCY: 'Location Review',
};

export const ExecutiveAttendancePrintView: React.FC<ExecutiveAttendancePrintViewProps> = ({
  report,
  generatedAtDisplay,
  employeeFilterLabel,
  searchTerm,
  logoSrc = '/logo.jpeg',
}) => {
  const { summary, departmentBreakdown, siteBreakdown, auditItems, sessions } = report;
  const showVisualBars = summary.totalRecords >= 3;
  const totalSessionsForBar = Math.max(1, summary.totalRecords);
  const completedPct = Math.round((summary.completedSessions / totalSessionsForBar) * 100);
  const activePct = Math.round((summary.activeSessions / totalSessionsForBar) * 100);
  const missingPct = Math.max(0, 100 - completedPct - activePct);

  return (
    <div
      className="apec-executive-print-root hidden print:block bg-white text-[#0f172a] font-sans"
      style={{ backgroundColor: '#ffffff', color: '#0f172a' }}
    >
      {/* 1. Corporate Document Header */}
      <header
        style={{
          borderBottom: '2px solid #0f294a',
          paddingBottom: '12px',
          marginBottom: '14px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              flexShrink: 0,
            }}
          >
            <img
              src={logoSrc}
              alt="APEC Power Solutions Logo"
              style={{ width: '100%', height: '100%', objectFit: 'contain', padding: '2px' }}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = '/logo.png';
              }}
            />
          </div>
          <div>
            <div
              style={{
                fontSize: '10px',
                fontWeight: 700,
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                color: '#0891b2',
              }}
            >
              APEC Power Solutions Pvt. Ltd.
            </div>
            <h1
              style={{
                fontSize: '19px',
                fontWeight: 800,
                color: '#0f294a',
                margin: '2px 0 0 0',
                lineHeight: 1.15,
              }}
            >
              ATTENDANCE &amp; OPERATIONS REPORT
            </h1>
            <p style={{ fontSize: '11px', color: '#475569', margin: '2px 0 0 0' }}>
              Workforce Attendance Summary &amp; Operational Compliance Register
            </p>
          </div>
        </div>

        <div style={{ textAlign: 'right', fontSize: '9.5px', lineHeight: 1.5, color: '#334155' }}>
          <div
            style={{
              display: 'inline-block',
              padding: '2px 8px',
              borderRadius: '4px',
              border: '1px solid #991b1b',
              backgroundColor: '#fef2f2',
              color: '#991b1b',
              fontWeight: 700,
              fontSize: '8.5px',
              letterSpacing: '0.08em',
              marginBottom: '4px',
            }}
          >
            CONFIDENTIAL / INTERNAL USE
          </div>
          <div>
            <strong>Reporting Period:</strong> {report.startDateStr} to {report.endDateStr}
          </div>
          <div>
            <strong>Scope:</strong> {employeeFilterLabel}
            {searchTerm.trim() ? ` | Search: "${searchTerm.trim()}"` : ''}
          </div>
          <div>
            <strong>Generated:</strong> {generatedAtDisplay} · {report.timezoneLabel}
          </div>
        </div>
      </header>

      {/* 2. Executive Summary KPIs + Interpretation */}
      <section style={{ breakInside: 'avoid', pageBreakInside: 'avoid', marginBottom: '14px' }}>
        <div
          style={{
            fontSize: '10.5px',
            fontWeight: 700,
            color: '#0f294a',
            textTransform: 'uppercase',
            letterSpacing: '0.08em',
            marginBottom: '8px',
            borderLeft: '3px solid #0891b2',
            paddingLeft: '8px',
          }}
        >
          Executive Summary
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
            gap: '8px',
            marginBottom: '8px',
          }}
        >
          {[
            { label: 'Total Records', value: summary.totalRecords, sub: `${summary.rawLogCount} raw punches`, border: '#cbd5e1', color: '#0f294a' },
            { label: 'Unique Employees', value: summary.uniqueEmployees, sub: 'Resolved identities', border: '#bae6fd', color: '#0369a1' },
            { label: 'Completed Sessions', value: summary.completedSessions, sub: 'Verified In & Out', border: '#bbf7d0', color: '#15803d' },
            { label: 'Active Sessions', value: summary.activeSessions, sub: 'Punch Out Pending', border: '#a5f3fc', color: '#0e7490' },
            { label: 'Missing Punch-Outs', value: summary.missingPunchOuts, sub: 'Prior / >16h open', border: '#fde68a', color: '#b45309' },
            { label: 'Exceptions', value: summary.attendanceExceptions, sub: 'Records to review', border: summary.attendanceExceptions > 0 ? '#fecaca' : '#cbd5e1', color: summary.attendanceExceptions > 0 ? '#b91c1c' : '#334155' },
          ].map((kpi) => (
            <div
              key={kpi.label}
              style={{
                border: `1px solid ${kpi.border}`,
                borderRadius: '6px',
                padding: '7px 9px',
                backgroundColor: '#f8fafc',
              }}
            >
              <div style={{ fontSize: '8px', fontWeight: 700, textTransform: 'uppercase', color: '#475569' }}>
                {kpi.label}
              </div>
              <div style={{ fontSize: '16px', fontWeight: 800, color: kpi.color, marginTop: '2px', lineHeight: 1.1 }}>
                {kpi.value}
              </div>
              <div style={{ fontSize: '7.5px', color: '#64748b', marginTop: '2px' }}>{kpi.sub}</div>
            </div>
          ))}
        </div>

        {/* Management Interpretation Narrative */}
        <div
          style={{
            backgroundColor: '#f0f9ff',
            border: '1px solid #bae6fd',
            borderRadius: '6px',
            padding: '7px 10px',
            fontSize: '9.5px',
            color: '#0f172a',
            lineHeight: 1.45,
          }}
        >
          <strong style={{ color: '#0f294a' }}>Management Summary: </strong>
          {report.narrative}
        </div>
      </section>

      {/* 3. Attendance Analytics Breakdown (Only when records exist) */}
      {summary.totalRecords > 0 && (
        <section style={{ breakInside: 'avoid', pageBreakInside: 'avoid', marginBottom: '14px' }}>
          <div
            style={{
              fontSize: '10.5px',
              fontWeight: 700,
              color: '#0f294a',
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              marginBottom: '8px',
              borderLeft: '3px solid #0891b2',
              paddingLeft: '8px',
            }}
          >
            Attendance Analytics
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: '12px',
              marginBottom: '8px',
            }}
          >
            {/* Department Breakdown */}
            <div style={{ border: '1px solid #cbd5e1', borderRadius: '6px', overflow: 'hidden' }}>
              <div
                style={{
                  backgroundColor: '#f1f5f9',
                  padding: '5px 8px',
                  fontSize: '8.5px',
                  fontWeight: 700,
                  color: '#0f294a',
                  borderBottom: '1px solid #cbd5e1',
                  textTransform: 'uppercase',
                }}
              >
                Department Overview
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '8.5px' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f8fafc', color: '#334155' }}>
                    <th style={{ padding: '4px 7px', textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>Department</th>
                    <th style={{ padding: '4px 6px', textAlign: 'right', borderBottom: '1px solid #e2e8f0' }}>Staff</th>
                    <th style={{ padding: '4px 6px', textAlign: 'right', borderBottom: '1px solid #e2e8f0' }}>Sessions</th>
                    <th style={{ padding: '4px 6px', textAlign: 'right', borderBottom: '1px solid #e2e8f0' }}>Done</th>
                    <th style={{ padding: '4px 6px', textAlign: 'right', borderBottom: '1px solid #e2e8f0' }}>Active</th>
                  </tr>
                </thead>
                <tbody>
                  {departmentBreakdown.slice(0, 8).map((row) => (
                    <tr key={row.department}>
                      <td style={{ padding: '4px 7px', borderBottom: '1px solid #f1f5f9', fontWeight: 600 }}>
                        {row.department}
                        {showVisualBars && (
                          <div style={{ marginTop: '2px', height: '3px', width: '100%', backgroundColor: '#e2e8f0', borderRadius: '2px' }}>
                            <div
                              style={{
                                height: '3px',
                                width: `${Math.max(4, Math.round((row.sessions / totalSessionsForBar) * 100))}%`,
                                backgroundColor: '#0891b2',
                                borderRadius: '2px',
                              }}
                            />
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '4px 6px', textAlign: 'right', borderBottom: '1px solid #f1f5f9' }}>{row.uniqueEmployees}</td>
                      <td style={{ padding: '4px 6px', textAlign: 'right', borderBottom: '1px solid #f1f5f9', fontWeight: 700 }}>{row.sessions}</td>
                      <td style={{ padding: '4px 6px', textAlign: 'right', borderBottom: '1px solid #f1f5f9', color: '#15803d' }}>{row.completed}</td>
                      <td style={{ padding: '4px 6px', textAlign: 'right', borderBottom: '1px solid #f1f5f9', color: '#0e7490' }}>{row.active}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Site Overview + Session Overview */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ border: '1px solid #cbd5e1', borderRadius: '6px', overflow: 'hidden' }}>
                <div
                  style={{
                    backgroundColor: '#f1f5f9',
                    padding: '5px 8px',
                    fontSize: '8.5px',
                    fontWeight: 700,
                    color: '#0f294a',
                    borderBottom: '1px solid #cbd5e1',
                    textTransform: 'uppercase',
                  }}
                >
                  Site Overview
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '8.5px' }}>
                  <thead>
                    <tr style={{ backgroundColor: '#f8fafc', color: '#334155' }}>
                      <th style={{ padding: '4px 7px', textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>Site / Project</th>
                      <th style={{ padding: '4px 6px', textAlign: 'right', borderBottom: '1px solid #e2e8f0' }}>Count</th>
                      <th style={{ padding: '4px 6px', textAlign: 'right', borderBottom: '1px solid #e2e8f0' }}>Staff</th>
                      <th style={{ padding: '4px 6px', textAlign: 'right', borderBottom: '1px solid #e2e8f0' }}>Active</th>
                    </tr>
                  </thead>
                  <tbody>
                    {siteBreakdown.slice(0, 6).map((row) => (
                      <tr key={row.site}>
                        <td style={{ padding: '4px 7px', borderBottom: '1px solid #f1f5f9', fontWeight: 600 }}>
                          {row.site}
                          {showVisualBars && (
                            <div style={{ marginTop: '2px', height: '3px', width: '100%', backgroundColor: '#e2e8f0', borderRadius: '2px' }}>
                              <div
                                style={{
                                  height: '3px',
                                  width: `${Math.max(4, Math.round((row.sessions / totalSessionsForBar) * 100))}%`,
                                  backgroundColor: '#1e3a5f',
                                  borderRadius: '2px',
                                }}
                              />
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '4px 6px', textAlign: 'right', borderBottom: '1px solid #f1f5f9', fontWeight: 700 }}>{row.sessions}</td>
                        <td style={{ padding: '4px 6px', textAlign: 'right', borderBottom: '1px solid #f1f5f9' }}>{row.uniqueEmployees}</td>
                        <td style={{ padding: '4px 6px', textAlign: 'right', borderBottom: '1px solid #f1f5f9', color: '#0e7490' }}>{row.active}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Session Distribution Bar */}
              <div style={{ border: '1px solid #cbd5e1', borderRadius: '6px', padding: '6px 8px', backgroundColor: '#f8fafc' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '8px', fontWeight: 700, color: '#0f294a', marginBottom: '4px' }}>
                  <span>SESSION DISTRIBUTION</span>
                  <span>
                    Completed: {summary.completedSessions} ({completedPct}%) | Active: {summary.activeSessions} ({activePct}%) | Incomplete/Other: {summary.missingPunchOuts + summary.missingCheckIns} ({missingPct}%)
                  </span>
                </div>
                {showVisualBars && (
                  <div style={{ display: 'flex', height: '7px', borderRadius: '4px', overflow: 'hidden', backgroundColor: '#e2e8f0' }}>
                    {completedPct > 0 && <div style={{ width: `${completedPct}%`, backgroundColor: '#16a34a' }} />}
                    {activePct > 0 && <div style={{ width: `${activePct}%`, backgroundColor: '#0891b2' }} />}
                    {missingPct > 0 && <div style={{ width: `${missingPct}%`, backgroundColor: '#d97706' }} />}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 4. Duplicate, Overlapping & Data-Quality Audit Review (Only if items exist) */}
      {auditItems.length > 0 && (
        <section style={{ marginBottom: '14px' }}>
          <div
            style={{
              fontSize: '10.5px',
              fontWeight: 700,
              color: '#991b1b',
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              marginBottom: '6px',
              borderLeft: '3px solid #dc2626',
              paddingLeft: '8px',
            }}
          >
            Audit &amp; Exception Review ({auditItems.length})
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '8.5px', border: '1px solid #fecaca' }}>
            <thead>
              <tr style={{ backgroundColor: '#fef2f2', color: '#7f1d1d' }}>
                <th style={{ padding: '5px 7px', textAlign: 'left', borderBottom: '1px solid #fecaca' }}>Employee</th>
                <th style={{ padding: '5px 6px', textAlign: 'left', borderBottom: '1px solid #fecaca' }}>Session ID</th>
                <th style={{ padding: '5px 6px', textAlign: 'left', borderBottom: '1px solid #fecaca' }}>Timestamps</th>
                <th style={{ padding: '5px 6px', textAlign: 'left', borderBottom: '1px solid #fecaca' }}>Category</th>
                <th style={{ padding: '5px 6px', textAlign: 'left', borderBottom: '1px solid #fecaca' }}>Reason for Review</th>
                <th style={{ padding: '5px 6px', textAlign: 'left', borderBottom: '1px solid #fecaca' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {auditItems.map((item) => (
                <tr key={item.id} style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                  <td style={{ padding: '4px 7px', borderBottom: '1px solid #fee2e2', fontWeight: 700 }}>
                    {item.employeeName} <span style={{ fontWeight: 400, color: '#64748b' }}>({item.employeeId})</span>
                  </td>
                  <td style={{ padding: '4px 6px', borderBottom: '1px solid #fee2e2', fontFamily: 'monospace', fontSize: '7.5px' }}>{item.sessionId}</td>
                  <td style={{ padding: '4px 6px', borderBottom: '1px solid #fee2e2', fontFamily: 'monospace', fontSize: '8px' }}>{item.timestamps}</td>
                  <td style={{ padding: '4px 6px', borderBottom: '1px solid #fee2e2', fontWeight: 600 }}>
                    {AUDIT_CATEGORY_LABEL[item.category] || item.category}
                  </td>
                  <td style={{ padding: '4px 6px', borderBottom: '1px solid #fee2e2' }}>{item.reason}</td>
                  <td style={{ padding: '4px 6px', borderBottom: '1px solid #fee2e2', fontWeight: 700, color: '#b45309' }}>{item.reviewStatus}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* 5. Detailed Attendance Register */}
      <section>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '6px',
            borderLeft: '3px solid #0891b2',
            paddingLeft: '8px',
          }}
        >
          <span
            style={{
              fontSize: '10.5px',
              fontWeight: 700,
              color: '#0f294a',
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
            }}
          >
            Detailed Attendance Register ({sessions.length} Records)
          </span>
          <span style={{ fontSize: '8.5px', color: '#475569' }}>
            All times displayed in {report.timezoneLabel}
          </span>
        </div>

        {sessions.length === 0 ? (
          <div
            style={{
              border: '1px dashed #cbd5e1',
              borderRadius: '6px',
              padding: '24px',
              textAlign: 'center',
              color: '#64748b',
              fontSize: '10.5px',
            }}
          >
            No attendance records matched the selected reporting period ({report.startDateStr} to {report.endDateStr}) and filters.
          </div>
        ) : (
          <table className="apec-register-table" style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <thead>
              <tr style={{ backgroundColor: '#0f294a', color: '#ffffff' }}>
                <th style={{ width: '14%', padding: '6px 6px', textAlign: 'left', fontSize: '8px', textTransform: 'uppercase' }}>Employee</th>
                <th style={{ width: '8%', padding: '6px 5px', textAlign: 'left', fontSize: '8px', textTransform: 'uppercase' }}>Emp ID</th>
                <th style={{ width: '11%', padding: '6px 5px', textAlign: 'left', fontSize: '8px', textTransform: 'uppercase' }}>Dept / Role</th>
                <th style={{ width: '10%', padding: '6px 5px', textAlign: 'left', fontSize: '8px', textTransform: 'uppercase' }}>Check-In</th>
                <th style={{ width: '16%', padding: '6px 5px', textAlign: 'left', fontSize: '8px', textTransform: 'uppercase' }}>Check-In Location</th>
                <th style={{ width: '10%', padding: '6px 5px', textAlign: 'left', fontSize: '8px', textTransform: 'uppercase' }}>Check-Out</th>
                <th style={{ width: '15%', padding: '6px 5px', textAlign: 'left', fontSize: '8px', textTransform: 'uppercase' }}>Check-Out Location</th>
                <th style={{ width: '7%', padding: '6px 5px', textAlign: 'center', fontSize: '8px', textTransform: 'uppercase' }}>Duration</th>
                <th style={{ width: '9%', padding: '6px 5px', textAlign: 'left', fontSize: '8px', textTransform: 'uppercase' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s, index) => {
                const rowBg = index % 2 === 1 ? '#f8fafc' : '#ffffff';
                const statusBadgeStyle =
                  s.status === 'COMPLETED'
                    ? { bg: '#f0fdf4', border: '#bbf7d0', color: '#15803d' }
                    : s.status === 'ACTIVE'
                    ? { bg: '#ecfeff', border: '#a5f3fc', color: '#0e7490' }
                    : s.status === 'MISSING_PUNCH_OUT'
                    ? { bg: '#fef3c7', border: '#fde68a', color: '#b45309' }
                    : { bg: '#fef2f2', border: '#fecaca', color: '#b91c1c' };

                return (
                  <tr
                    key={s.id}
                    style={{
                      backgroundColor: rowBg,
                      breakInside: 'avoid',
                      pageBreakInside: 'avoid',
                      verticalAlign: 'top',
                    }}
                  >
                    <td style={{ padding: '5px 6px', borderBottom: '1px solid #e2e8f0', wordBreak: 'break-word' }}>
                      <div style={{ fontWeight: 700, fontSize: '8.8px', color: '#0f172a' }}>{s.employeeName}</div>
                      {s.email && (
                        <div style={{ fontSize: '7.3px', color: '#64748b', wordBreak: 'break-all', marginTop: '1px' }}>
                          {s.email}
                        </div>
                      )}
                    </td>

                    <td style={{ padding: '5px 5px', borderBottom: '1px solid #e2e8f0', fontFamily: 'monospace', fontSize: '8px', fontWeight: 700, color: '#0f294a', wordBreak: 'break-word' }}>
                      {s.employeeId}
                    </td>

                    <td style={{ padding: '5px 5px', borderBottom: '1px solid #e2e8f0', fontSize: '8px', color: '#334155', wordBreak: 'break-word' }}>
                      <div style={{ fontWeight: 600 }}>{s.department}</div>
                      {s.designation && (
                        <div style={{ fontSize: '7.3px', color: '#64748b', marginTop: '1px' }}>{s.designation}</div>
                      )}
                    </td>

                    <td style={{ padding: '5px 5px', borderBottom: '1px solid #e2e8f0', fontSize: '8px', fontFamily: 'monospace' }}>
                      {s.checkIn ? (
                        <>
                          <div style={{ fontWeight: 700, color: '#0f172a' }}>{s.checkInTimeDisplay}</div>
                          <div style={{ fontSize: '7.3px', color: '#64748b' }}>{s.checkInDateDisplay}</div>
                        </>
                      ) : (
                        <span style={{ color: '#94a3b8' }}>-</span>
                      )}
                    </td>

                    <td style={{ padding: '5px 5px', borderBottom: '1px solid #e2e8f0', fontSize: '7.8px', color: '#334155', wordBreak: 'break-word' }}>
                      {s.checkIn ? (
                        <>
                          <div>
                            {s.checkInLocation.address ||
                              (s.checkInLocation.coordinatesOnly ? 'Coordinates Only' : 'GPS Recorded')}
                          </div>
                          {s.checkInLocation.coordinates && (
                            <div style={{ fontFamily: 'monospace', fontSize: '7px', color: '#64748b', marginTop: '1px' }}>
                              {s.checkInLocation.mapUrl ? (
                                <a href={s.checkInLocation.mapUrl} style={{ color: '#0369a1', textDecoration: 'none' }}>
                                  {s.checkInLocation.coordinates}
                                </a>
                              ) : (
                                s.checkInLocation.coordinates
                              )}
                            </div>
                          )}
                        </>
                      ) : (
                        <span style={{ color: '#94a3b8' }}>-</span>
                      )}
                    </td>

                    <td style={{ padding: '5px 5px', borderBottom: '1px solid #e2e8f0', fontSize: '8px', fontFamily: 'monospace' }}>
                      {s.checkOut ? (
                        <>
                          <div style={{ fontWeight: 700, color: '#0f172a' }}>{s.checkOutTimeDisplay}</div>
                          <div style={{ fontSize: '7.3px', color: '#64748b' }}>{s.checkOutDateDisplay}</div>
                        </>
                      ) : s.status === 'ACTIVE' ? (
                        <div style={{ fontSize: '7.5px', fontWeight: 700, color: '#0e7490' }}>
                          ACTIVE SESSION
                          <div style={{ fontWeight: 500, fontSize: '7px' }}>Punch Out Pending</div>
                        </div>
                      ) : (
                        <span style={{ color: '#b45309', fontSize: '7.5px', fontWeight: 600 }}>Not Recorded</span>
                      )}
                    </td>

                    <td style={{ padding: '5px 5px', borderBottom: '1px solid #e2e8f0', fontSize: '7.8px', color: '#334155', wordBreak: 'break-word' }}>
                      {s.checkOut ? (
                        <>
                          <div>
                            {s.checkOutLocation.address ||
                              (s.checkOutLocation.coordinatesOnly ? 'Coordinates Only' : 'GPS Recorded')}
                          </div>
                          {s.checkOutLocation.coordinates && (
                            <div style={{ fontFamily: 'monospace', fontSize: '7px', color: '#64748b', marginTop: '1px' }}>
                              {s.checkOutLocation.mapUrl ? (
                                <a href={s.checkOutLocation.mapUrl} style={{ color: '#0369a1', textDecoration: 'none' }}>
                                  {s.checkOutLocation.coordinates}
                                </a>
                              ) : (
                                s.checkOutLocation.coordinates
                              )}
                            </div>
                          )}
                        </>
                      ) : (
                        <span style={{ color: '#94a3b8' }}>-</span>
                      )}
                    </td>

                    <td style={{ padding: '5px 5px', borderBottom: '1px solid #e2e8f0', textAlign: 'center', fontFamily: 'monospace', fontSize: '8.2px', fontWeight: 700, color: '#0f294a' }}>
                      {s.durationDisplay}
                    </td>

                    <td style={{ padding: '5px 5px', borderBottom: '1px solid #e2e8f0' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '2px 5px',
                          borderRadius: '4px',
                          border: `1px solid ${statusBadgeStyle.border}`,
                          backgroundColor: statusBadgeStyle.bg,
                          color: statusBadgeStyle.color,
                          fontSize: '7.2px',
                          fontWeight: 700,
                          lineHeight: 1.2,
                        }}
                      >
                        {s.statusLabel}
                      </span>
                      {s.statusSubLabel && (
                        <div style={{ fontSize: '6.8px', color: '#64748b', marginTop: '2px' }}>
                          {s.statusSubLabel}
                        </div>
                      )}
                      {s.auditFlags.length > 0 && (
                        <div style={{ fontSize: '6.8px', color: '#b91c1c', fontWeight: 700, marginTop: '2px' }}>
                          Review Flagged
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {/* 6. Inline Document Footer Sign-off */}
      <footer
        style={{
          marginTop: '14px',
          paddingTop: '8px',
          borderTop: '1px solid #cbd5e1',
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: '7.8px',
          color: '#64748b',
        }}
      >
        <span>End of Attendance &amp; Operations Report</span>
        <span>Period: {report.startDateStr} to {report.endDateStr} · {report.timezoneLabel}</span>
        <span>Generated: {generatedAtDisplay}</span>
      </footer>
    </div>
  );
};

export default ExecutiveAttendancePrintView;
