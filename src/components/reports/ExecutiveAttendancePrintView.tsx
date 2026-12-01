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
  LOCATION_INCONSISTENCY: 'Location Inconsistency',
};

const DocumentPageHeader: React.FC<{
  logoSrc: string;
  title: string;
  subtitle: string;
  report: AttendanceReportResult;
  generatedAtDisplay: string;
  employeeFilterLabel: string;
  searchTerm: string;
}> = ({
  logoSrc,
  title,
  subtitle,
  report,
  generatedAtDisplay,
  employeeFilterLabel,
  searchTerm,
}) => (
  <header
    style={{
      borderBottom: '2.5px solid #0f294a',
      paddingBottom: '9px',
      marginBottom: '10px',
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: '14px',
    }}
  >
    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
      <div
        style={{
          width: '52px',
          height: '52px',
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
          style={{ width: '100%', height: '100%', objectFit: 'contain', padding: '3px' }}
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src = '/logo.png';
          }}
        />
      </div>
      <div style={{ minWidth: 0 }}>
        <div
          style={{
            fontSize: '9.5pt',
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
            fontSize: '22pt',
            fontWeight: 800,
            color: '#0f294a',
            margin: '1px 0 0 0',
            lineHeight: 1.12,
            letterSpacing: '-0.01em',
            whiteSpace: 'nowrap',
          }}
        >
          {title}
        </h1>
        <p style={{ fontSize: '10.5pt', color: '#475569', margin: '2px 0 0 0', fontWeight: 500 }}>
          {subtitle}
        </p>
      </div>
    </div>

    <div style={{ textAlign: 'right', fontSize: '9pt', lineHeight: 1.45, color: '#334155', maxWidth: '295px' }}>
      <div
        style={{
          display: 'inline-block',
          padding: '2.5px 9px',
          borderRadius: '4px',
          border: '1px solid #991b1b',
          backgroundColor: '#fef2f2',
          color: '#991b1b',
          fontWeight: 700,
          fontSize: '8pt',
          letterSpacing: '0.08em',
          marginBottom: '4px',
        }}
      >
        CONFIDENTIAL / INTERNAL USE
      </div>
      <div>
        <strong>Reporting Period:</strong> {report.startDateStr} to {report.endDateStr}
      </div>
      <div style={{ overflowWrap: 'break-word' }}>
        <strong>Scope:</strong> {employeeFilterLabel}
        {searchTerm.trim() ? ` | Search: "${searchTerm.trim()}"` : ''}
      </div>
      <div>
        <strong>Generated:</strong> {generatedAtDisplay} · {report.timezoneLabel}
      </div>
    </div>
  </header>
);

const SectionHeading: React.FC<{ title: string; rightText?: string; accentColor?: string; textColor?: string }> = ({
  title,
  rightText,
  accentColor = '#0891b2',
  textColor = '#0f294a',
}) => (
  <div
    style={{
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      borderLeft: `4px solid ${accentColor}`,
      borderBottom: '1px solid #e2e8f0',
      paddingLeft: '10px',
      paddingBottom: '6px',
      marginBottom: '12px',
    }}
  >
    <h2
      style={{
        fontSize: '16pt',
        fontWeight: 800,
        color: textColor,
        textTransform: 'uppercase',
        letterSpacing: '0.04em',
        margin: 0,
        lineHeight: 1.2,
      }}
    >
      {title}
    </h2>
    {rightText && (
      <span style={{ fontSize: '9pt', color: '#475569', fontWeight: 500 }}>
        {rightText}
      </span>
    )}
  </div>
);

export const ExecutiveAttendancePrintView: React.FC<ExecutiveAttendancePrintViewProps> = ({
  report,
  generatedAtDisplay,
  employeeFilterLabel,
  searchTerm,
  logoSrc = '/logo.jpeg',
}) => {
  const {
    summary,
    durationAnalysis,
    departmentBreakdown,
    siteBreakdown,
    auditItems,
    sessions,
    keyObservations,
  } = report;

  const showVisualBars = summary.totalRecords >= 3;
  const totalSessionsForBar = Math.max(1, summary.totalRecords);
  const completedPct = Math.round((summary.completedSessions / totalSessionsForBar) * 100);
  const activePct = Math.round((summary.activeSessions / totalSessionsForBar) * 100);
  const missingPct = Math.max(0, 100 - completedPct - activePct);

  const deptScopeLabel =
    departmentBreakdown.length === 0
      ? 'None'
      : departmentBreakdown.length <= 3
      ? departmentBreakdown.map((d) => d.department).join(', ')
      : `${departmentBreakdown.slice(0, 2).map((d) => d.department).join(', ')} + ${
          departmentBreakdown.length - 2
        } more`;

  const siteScopeLabel =
    siteBreakdown.length === 0
      ? 'None'
      : siteBreakdown.length <= 3
      ? siteBreakdown.map((s) => s.site).join(', ')
      : `${siteBreakdown.slice(0, 2).map((s) => s.site).join(', ')} + ${
          siteBreakdown.length - 2
        } more`;

  const exceptionCategories = auditItems.reduce(
    (acc, item) => {
      acc[item.category] = (acc[item.category] || 0) + 1;
      return acc;
    },
    {} as Record<string, number>
  );

  return (
    <div
      className="apec-executive-print-root hidden print:block bg-white text-[#0f172a] font-sans"
      style={{ backgroundColor: '#ffffff', color: '#0f172a', width: '100%' }}
    >
      {/* ════════════════════════════════════════════════════════════════════════
          PAGE 1 — EXECUTIVE SUMMARY, KPIs, OBSERVATIONS & SCOPE
          ════════════════════════════════════════════════════════════════════════ */}
      <section className="apec-page-section">
        <DocumentPageHeader
          logoSrc={logoSrc}
          title="ATTENDANCE & OPERATIONS REPORT"
          subtitle="Workforce Attendance Summary & Operational Compliance Register"
          report={report}
          generatedAtDisplay={generatedAtDisplay}
          employeeFilterLabel={employeeFilterLabel}
          searchTerm={searchTerm}
        />

        {/* Report Scope Metadata Box */}
        <div
          style={{
            backgroundColor: '#f8fafc',
            border: '1px solid #cbd5e1',
            borderRadius: '6px',
            padding: '7px 12px',
            marginBottom: '10px',
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: '10px',
            fontSize: '9pt',
          }}
        >
          <div>
            <div style={{ fontSize: '7.8pt', fontWeight: 700, textTransform: 'uppercase', color: '#64748b' }}>
              Selected Period
            </div>
            <div style={{ fontWeight: 700, color: '#0f294a', marginTop: '1px' }}>
              {report.startDateStr} to {report.endDateStr}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '7.8pt', fontWeight: 700, textTransform: 'uppercase', color: '#64748b' }}>
              Employee Scope
            </div>
            <div style={{ fontWeight: 600, color: '#0f172a', marginTop: '1px' }}>
              {employeeFilterLabel}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '7.8pt', fontWeight: 700, textTransform: 'uppercase', color: '#64748b' }}>
              Departments / Sites
            </div>
            <div style={{ fontWeight: 600, color: '#0f172a', marginTop: '1px' }}>
              {deptScopeLabel} ({siteBreakdown.length} site{siteBreakdown.length === 1 ? '' : 's'})
            </div>
          </div>
          <div>
            <div style={{ fontSize: '7.8pt', fontWeight: 700, textTransform: 'uppercase', color: '#64748b' }}>
              Records &amp; Timezone
            </div>
            <div style={{ fontWeight: 700, color: '#0891b2', marginTop: '1px' }}>
              {summary.totalRecords} session(s) · {report.timezoneLabel}
            </div>
          </div>
        </div>

        {/* Executive Summary Section */}
        <SectionHeading title="Executive Summary" rightText="Reconciled with filtered register & CSV export" />

        {/* 6 Readable Executive KPI Cards (3 cols x 2 rows) */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: '9px',
            marginBottom: '10px',
          }}
        >
          {[
            {
              label: 'Total Attendance Records',
              value: summary.totalRecords,
              sub: `${summary.rawLogCount} verified punch logs processed`,
              border: '#cbd5e1',
              color: '#0f294a',
              bg: '#f8fafc',
            },
            {
              label: 'Unique Employees',
              value: summary.uniqueEmployees,
              sub: `${departmentBreakdown.length} active department(s)`,
              border: '#bae6fd',
              color: '#0369a1',
              bg: '#f0f9ff',
            },
            {
              label: 'Completed Sessions',
              value: summary.completedSessions,
              sub: `Avg duration: ${durationAnalysis.averageCompletedDisplay}`,
              border: '#bbf7d0',
              color: '#15803d',
              bg: '#f0fdf4',
            },
            {
              label: 'Active Sessions',
              value: summary.activeSessions,
              sub: 'Punch out currently pending',
              border: '#a5f3fc',
              color: '#0e7490',
              bg: '#ecfeff',
            },
            {
              label: 'Missing Punch-Outs',
              value: summary.missingPunchOuts,
              sub: 'Prior-day or >16h unclosed sessions',
              border: '#fde68a',
              color: '#b45309',
              bg: '#fffbeb',
            },
            {
              label: 'Exceptions Requiring Review',
              value: summary.attendanceExceptions,
              sub: `${auditItems.length} system-detected audit flag(s)`,
              border: summary.attendanceExceptions > 0 ? '#fecaca' : '#cbd5e1',
              color: summary.attendanceExceptions > 0 ? '#b91c1c' : '#334155',
              bg: summary.attendanceExceptions > 0 ? '#fef2f2' : '#f8fafc',
            },
          ].map((kpi) => (
            <div
              key={kpi.label}
              style={{
                border: `1.5px solid ${kpi.border}`,
                borderRadius: '7px',
                padding: '8px 12px',
                backgroundColor: kpi.bg,
                breakInside: 'avoid',
                pageBreakInside: 'avoid',
              }}
            >
              <div
                style={{
                  fontSize: '8.5pt',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  color: '#475569',
                }}
              >
                {kpi.label}
              </div>
              <div
                style={{
                  fontSize: '21pt',
                  fontWeight: 800,
                  color: kpi.color,
                  marginTop: '2px',
                  marginBottom: '2px',
                  lineHeight: 1.05,
                }}
              >
                {kpi.value}
              </div>
              <div style={{ fontSize: '8.5pt', color: '#475569' }}>{kpi.sub}</div>
            </div>
          ))}
        </div>

        {/* Management Summary Narrative */}
        <div
          style={{
            backgroundColor: '#f0f9ff',
            border: '1px solid #bae6fd',
            borderLeft: '4px solid #0f294a',
            borderRadius: '6px',
            padding: '8px 12px',
            fontSize: '10pt',
            color: '#0f172a',
            lineHeight: 1.45,
            marginBottom: '9px',
            breakInside: 'avoid',
          }}
        >
          <strong style={{ color: '#0f294a', fontSize: '10.5pt' }}>Management Summary: </strong>
          {report.narrative}
        </div>

        {/* Factual Observations OR Clean Empty Report Card */}
        {summary.totalRecords === 0 ? (
          <div
            style={{
              border: '1.5px dashed #94a3b8',
              borderRadius: '8px',
              padding: '18px 16px',
              textAlign: 'center',
              backgroundColor: '#f8fafc',
              marginTop: '8px',
            }}
          >
            <div style={{ fontSize: '13pt', fontWeight: 700, color: '#0f294a', marginBottom: '4px' }}>
              No attendance records found for this reporting period.
            </div>
            <div style={{ fontSize: '10pt', color: '#475569', marginBottom: '4px' }}>
              Period: <strong>{report.startDateStr}</strong> to <strong>{report.endDateStr}</strong> · Employee Scope:{' '}
              <strong>{employeeFilterLabel}</strong>
              {searchTerm.trim() ? (
                <>
                  {' '}
                  · Search Filter: <strong>&ldquo;{searchTerm.trim()}&rdquo;</strong>
                </>
              ) : null}
            </div>
            <div style={{ fontSize: '9pt', color: '#64748b' }}>
              Report generated on {generatedAtDisplay} · {report.timezoneLabel}
            </div>
          </div>
        ) : (
          <div
            style={{
              border: '1px solid #cbd5e1',
              borderRadius: '6px',
              padding: '8px 12px',
              backgroundColor: '#ffffff',
              breakInside: 'avoid',
            }}
          >
            <div
              style={{
                fontSize: '9.5pt',
                fontWeight: 700,
                color: '#0f294a',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                marginBottom: '4px',
              }}
            >
              Key Factual Observations
            </div>
            <ul
              style={{
                margin: 0,
                paddingLeft: '16px',
                fontSize: '9.5pt',
                color: '#1e293b',
                lineHeight: 1.42,
              }}
            >
              {keyObservations.map((obs, idx) => (
                <li key={idx} style={{ marginBottom: '2px' }}>
                  {obs}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* ════════════════════════════════════════════════════════════════════════
          PAGE 2 — ATTENDANCE ANALYTICS & WORKING DURATION ANALYSIS
          (Only rendered when records exist — no empty analytics page)
          ════════════════════════════════════════════════════════════════════════ */}
      {summary.totalRecords > 0 && (
        <section className="apec-page-break-before" style={{ breakBefore: 'page', pageBreakBefore: 'always' }}>
          <SectionHeading
            title="Attendance Analytics"
            rightText={`Period: ${report.startDateStr} to ${report.endDateStr} · Sites Represented: ${siteBreakdown.length} (${siteScopeLabel})`}
          />

          {/* Top Row Grid: Department Analysis + Site Analysis Side by Side */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1.15fr 0.85fr',
              gap: '12px',
              marginBottom: '12px',
              alignItems: 'start',
            }}
          >
            {/* Department Analysis Table */}
            <div style={{ border: '1px solid #cbd5e1', borderRadius: '8px', overflow: 'hidden', breakInside: 'avoid' }}>
              <div
                style={{
                  backgroundColor: '#f1f5f9',
                  padding: '6px 10px',
                  fontSize: '10pt',
                  fontWeight: 700,
                  color: '#0f294a',
                  borderBottom: '1px solid #cbd5e1',
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                }}
              >
                Department Analysis
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9pt' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f8fafc', color: '#334155' }}>
                    <th style={{ padding: '6px 10px', textAlign: 'left', borderBottom: '1px solid #cbd5e1' }}>
                      Department
                    </th>
                    <th style={{ padding: '6px 7px', textAlign: 'right', borderBottom: '1px solid #cbd5e1' }}>
                      Staff
                    </th>
                    <th style={{ padding: '6px 7px', textAlign: 'right', borderBottom: '1px solid #cbd5e1' }}>
                      Total
                    </th>
                    <th style={{ padding: '6px 7px', textAlign: 'right', borderBottom: '1px solid #cbd5e1' }}>
                      Done
                    </th>
                    <th style={{ padding: '6px 7px', textAlign: 'right', borderBottom: '1px solid #cbd5e1' }}>
                      Active
                    </th>
                    <th style={{ padding: '6px 10px', textAlign: 'right', borderBottom: '1px solid #cbd5e1' }}>
                      Exc.
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {departmentBreakdown.map((row, idx) => (
                    <tr key={row.department} style={{ backgroundColor: idx % 2 === 1 ? '#f8fafc' : '#ffffff' }}>
                      <td style={{ padding: '5px 10px', borderBottom: '1px solid #e2e8f0', fontWeight: 700, color: '#0f172a' }}>
                        <div>{row.department}</div>
                        {showVisualBars && (
                          <div style={{ marginTop: '3px', height: '4px', width: '100%', backgroundColor: '#e2e8f0', borderRadius: '2px' }}>
                            <div
                              style={{
                                height: '4px',
                                width: `${Math.max(4, Math.round((row.sessions / totalSessionsForBar) * 100))}%`,
                                backgroundColor: '#0891b2',
                                borderRadius: '2px',
                              }}
                            />
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '5px 7px', textAlign: 'right', borderBottom: '1px solid #e2e8f0' }}>
                        {row.uniqueEmployees}
                      </td>
                      <td style={{ padding: '5px 7px', textAlign: 'right', borderBottom: '1px solid #e2e8f0', fontWeight: 700, color: '#0f294a' }}>
                        {row.sessions}
                      </td>
                      <td style={{ padding: '5px 7px', textAlign: 'right', borderBottom: '1px solid #e2e8f0', color: '#15803d', fontWeight: 600 }}>
                        {row.completed}
                      </td>
                      <td style={{ padding: '5px 7px', textAlign: 'right', borderBottom: '1px solid #e2e8f0', color: '#0e7490', fontWeight: 600 }}>
                        {row.active}
                      </td>
                      <td
                        style={{
                          padding: '5px 10px',
                          textAlign: 'right',
                          borderBottom: '1px solid #e2e8f0',
                          color: row.exceptions > 0 ? '#b91c1c' : '#64748b',
                          fontWeight: row.exceptions > 0 ? 700 : 400,
                        }}
                      >
                        {row.exceptions}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Site Analysis Table */}
            <div style={{ border: '1px solid #cbd5e1', borderRadius: '8px', overflow: 'hidden', breakInside: 'avoid' }}>
              <div
                style={{
                  backgroundColor: '#f1f5f9',
                  padding: '6px 10px',
                  fontSize: '10pt',
                  fontWeight: 700,
                  color: '#0f294a',
                  borderBottom: '1px solid #cbd5e1',
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                }}
              >
                Site Analysis
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9pt' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f8fafc', color: '#334155' }}>
                    <th style={{ padding: '6px 10px', textAlign: 'left', borderBottom: '1px solid #cbd5e1' }}>
                      Site / Project
                    </th>
                    <th style={{ padding: '6px 7px', textAlign: 'right', borderBottom: '1px solid #cbd5e1' }}>
                      Records
                    </th>
                    <th style={{ padding: '6px 7px', textAlign: 'right', borderBottom: '1px solid #cbd5e1' }}>
                      Staff
                    </th>
                    <th style={{ padding: '6px 7px', textAlign: 'right', borderBottom: '1px solid #cbd5e1' }}>
                      Done
                    </th>
                    <th style={{ padding: '6px 10px', textAlign: 'right', borderBottom: '1px solid #cbd5e1' }}>
                      Active
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {siteBreakdown.map((row, idx) => (
                    <tr key={row.site} style={{ backgroundColor: idx % 2 === 1 ? '#f8fafc' : '#ffffff' }}>
                      <td style={{ padding: '5px 10px', borderBottom: '1px solid #e2e8f0', fontWeight: 600, color: '#0f172a' }}>
                        <div>{row.site}</div>
                        {showVisualBars && (
                          <div style={{ marginTop: '3px', height: '4px', width: '100%', backgroundColor: '#e2e8f0', borderRadius: '2px' }}>
                            <div
                              style={{
                                height: '4px',
                                width: `${Math.max(4, Math.round((row.sessions / totalSessionsForBar) * 100))}%`,
                                backgroundColor: '#1e3a5f',
                                borderRadius: '2px',
                              }}
                            />
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '5px 7px', textAlign: 'right', borderBottom: '1px solid #e2e8f0', fontWeight: 700, color: '#0f294a' }}>
                        {row.sessions}
                      </td>
                      <td style={{ padding: '5px 7px', textAlign: 'right', borderBottom: '1px solid #e2e8f0' }}>
                        {row.uniqueEmployees}
                      </td>
                      <td style={{ padding: '5px 7px', textAlign: 'right', borderBottom: '1px solid #e2e8f0', color: '#15803d', fontWeight: 600 }}>
                        {row.completed}
                      </td>
                      <td style={{ padding: '5px 10px', textAlign: 'right', borderBottom: '1px solid #e2e8f0', color: '#0e7490', fontWeight: 600 }}>
                        {row.active}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Bottom Row: Full-Width Session Distribution + Working Duration Analysis */}
          <div style={{ display: 'grid', gridTemplateColumns: '0.85fr 1.15fr', gap: '12px', alignItems: 'stretch' }}>
            {/* Session Distribution */}
            <div
              style={{
                border: '1px solid #cbd5e1',
                borderRadius: '8px',
                padding: '10px 12px',
                backgroundColor: '#f8fafc',
                breakInside: 'avoid',
              }}
            >
              <div
                style={{
                  fontSize: '10pt',
                  fontWeight: 700,
                  color: '#0f294a',
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  marginBottom: '8px',
                }}
              >
                Session Distribution
              </div>
              {showVisualBars && (
                <div
                  style={{
                    display: 'flex',
                    height: '12px',
                    borderRadius: '6px',
                    overflow: 'hidden',
                    backgroundColor: '#e2e8f0',
                    marginBottom: '10px',
                  }}
                >
                  {completedPct > 0 && <div style={{ width: `${completedPct}%`, backgroundColor: '#16a34a' }} />}
                  {activePct > 0 && <div style={{ width: `${activePct}%`, backgroundColor: '#0891b2' }} />}
                  {missingPct > 0 && <div style={{ width: `${missingPct}%`, backgroundColor: '#d97706' }} />}
                </div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '6px', fontSize: '9pt' }}>
                <div style={{ color: '#15803d', fontWeight: 700 }}>
                  ● Completed: {summary.completedSessions} ({completedPct}%)
                </div>
                <div style={{ color: '#0e7490', fontWeight: 700 }}>
                  ● Active: {summary.activeSessions} ({activePct}%)
                </div>
                <div style={{ color: '#b45309', fontWeight: 700 }}>
                  ● Missing Punch-Out: {summary.missingPunchOuts}
                </div>
                <div style={{ color: summary.attendanceExceptions > 0 ? '#b91c1c' : '#475569', fontWeight: 700 }}>
                  ● Flagged Exceptions: {summary.attendanceExceptions}
                </div>
              </div>
            </div>

            {/* Working Duration Analysis */}
            <div
              style={{
                border: '1px solid #cbd5e1',
                borderRadius: '8px',
                padding: '10px 12px',
                backgroundColor: '#ffffff',
                breakInside: 'avoid',
              }}
            >
              <div
                style={{
                  fontSize: '10pt',
                  fontWeight: 700,
                  color: '#0f294a',
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  marginBottom: '8px',
                }}
              >
                Working Duration Analysis
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px', marginBottom: '7px' }}>
                <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '6px 8px' }}>
                  <div style={{ fontSize: '7.5pt', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>
                    Total Hours
                  </div>
                  <div style={{ fontSize: '12.5pt', fontWeight: 800, color: '#0f294a', marginTop: '2px' }}>
                    {durationAnalysis.totalRecordedDisplay}
                  </div>
                </div>
                <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '6px 8px' }}>
                  <div style={{ fontSize: '7.5pt', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>
                    Avg Shift
                  </div>
                  <div style={{ fontSize: '12.5pt', fontWeight: 800, color: '#0891b2', marginTop: '2px' }}>
                    {durationAnalysis.averageCompletedDisplay}
                  </div>
                </div>
                <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '6px 8px' }}>
                  <div style={{ fontSize: '7.5pt', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>
                    Longest
                  </div>
                  <div style={{ fontSize: '11.5pt', fontWeight: 800, color: '#15803d', marginTop: '2px' }}>
                    {durationAnalysis.longestSessionDisplay}
                  </div>
                  {durationAnalysis.longestSessionEmployee && (
                    <div style={{ fontSize: '7.5pt', color: '#475569', marginTop: '1px' }}>
                      {durationAnalysis.longestSessionEmployee}
                    </div>
                  )}
                </div>
                <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '6px 8px' }}>
                  <div style={{ fontSize: '7.5pt', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>
                    Shortest
                  </div>
                  <div style={{ fontSize: '11.5pt', fontWeight: 800, color: '#334155', marginTop: '2px' }}>
                    {durationAnalysis.shortestValidSessionDisplay}
                  </div>
                  {durationAnalysis.shortestValidSessionEmployee && (
                    <div style={{ fontSize: '7.5pt', color: '#475569', marginTop: '1px' }}>
                      {durationAnalysis.shortestValidSessionEmployee}
                    </div>
                  )}
                </div>
              </div>
              <div style={{ fontSize: '8.2pt', color: '#475569', lineHeight: 1.35, borderTop: '1px solid #e2e8f0', paddingTop: '5px' }}>
                <strong>Calculation Rule:</strong> {durationAnalysis.calculationRule}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          PAGE 3 ONWARDS — DETAILED ATTENDANCE REGISTER (MANDATORY COMPLETE LOG)
          ════════════════════════════════════════════════════════════════════════ */}
      {summary.totalRecords > 0 && (
        <section className="apec-page-break-before" style={{ breakBefore: 'page', pageBreakBefore: 'always' }}>
          <SectionHeading
            title={`Detailed Attendance Register (${sessions.length} Records)`}
            rightText={`All times displayed in ${report.timezoneLabel} · Continuous record numbering`}
          />

          <table
            className="apec-register-table"
            style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontSize: '9pt' }}
          >
            <thead>
              <tr style={{ backgroundColor: '#0f294a', color: '#ffffff' }}>
                <th style={{ width: '3.5%', padding: '7px 4px', textAlign: 'center', fontSize: '8.5pt', textTransform: 'uppercase' }}>
                  #
                </th>
                <th style={{ width: '18.5%', padding: '7px 6px', textAlign: 'left', fontSize: '8.5pt', textTransform: 'uppercase' }}>
                  Employee
                </th>
                <th style={{ width: '10.5%', padding: '7px 6px', textAlign: 'left', fontSize: '8.5pt', textTransform: 'uppercase' }}>
                  Dept / Role
                </th>
                <th style={{ width: '9%', padding: '7px 5px', textAlign: 'left', fontSize: '8.5pt', textTransform: 'uppercase' }}>
                  Check-In
                </th>
                <th style={{ width: '16.5%', padding: '7px 6px', textAlign: 'left', fontSize: '8.5pt', textTransform: 'uppercase' }}>
                  Check-In Location
                </th>
                <th style={{ width: '9%', padding: '7px 5px', textAlign: 'left', fontSize: '8.5pt', textTransform: 'uppercase' }}>
                  Check-Out
                </th>
                <th style={{ width: '15.5%', padding: '7px 6px', textAlign: 'left', fontSize: '8.5pt', textTransform: 'uppercase' }}>
                  Check-Out Location
                </th>
                <th style={{ width: '6.5%', padding: '7px 4px', textAlign: 'center', fontSize: '8.5pt', textTransform: 'uppercase' }}>
                  Duration
                </th>
                <th style={{ width: '11%', padding: '7px 6px', textAlign: 'left', fontSize: '8.5pt', textTransform: 'uppercase' }}>
                  Status
                </th>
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
                    <td
                      style={{
                        padding: '6px 4px',
                        borderBottom: '1px solid #cbd5e1',
                        textAlign: 'center',
                        fontFamily: 'monospace',
                        fontSize: '9pt',
                        fontWeight: 700,
                        color: '#475569',
                      }}
                    >
                      {index + 1}
                    </td>

                    <td style={{ padding: '6px 6px', borderBottom: '1px solid #cbd5e1', overflowWrap: 'break-word' }}>
                      <div style={{ fontWeight: 700, fontSize: '9.5pt', color: '#0f172a', lineHeight: 1.25 }}>
                        {s.employeeName}
                      </div>
                      <div style={{ fontFamily: 'monospace', fontSize: '8.5pt', fontWeight: 700, color: '#0891b2', marginTop: '2px' }}>
                        {s.employeeId}
                      </div>
                      {s.email && (
                        <div style={{ fontSize: '7.8pt', color: '#64748b', overflowWrap: 'anywhere', marginTop: '2px' }}>
                          {s.email}
                        </div>
                      )}
                    </td>

                    <td style={{ padding: '6px 6px', borderBottom: '1px solid #cbd5e1', fontSize: '9pt', color: '#334155', overflowWrap: 'break-word' }}>
                      <div style={{ fontWeight: 600, color: '#0f294a' }}>{s.department}</div>
                      {s.designation && (
                        <div style={{ fontSize: '8.2pt', color: '#64748b', marginTop: '2px' }}>{s.designation}</div>
                      )}
                    </td>

                    <td style={{ padding: '6px 5px', borderBottom: '1px solid #cbd5e1', fontSize: '9pt', fontFamily: 'monospace' }}>
                      {s.checkIn ? (
                        <>
                          <div style={{ fontWeight: 700, color: '#0f172a' }}>{s.checkInTimeDisplay}</div>
                          <div style={{ fontSize: '8pt', color: '#475569', marginTop: '2px' }}>{s.checkInDateDisplay}</div>
                        </>
                      ) : (
                        <span style={{ color: '#94a3b8' }}>-</span>
                      )}
                    </td>

                    <td style={{ padding: '6px 6px', borderBottom: '1px solid #cbd5e1', fontSize: '9pt', color: '#1e293b', overflowWrap: 'break-word', lineHeight: 1.35 }}>
                      {s.checkIn ? (
                        <>
                          <div>
                            {s.checkInLocation.address ||
                              (s.checkInLocation.coordinatesOnly ? 'Coordinates Only' : 'GPS Recorded')}
                          </div>
                          {s.checkInLocation.coordinates && (
                            <div style={{ fontFamily: 'monospace', fontSize: '8pt', color: '#0369a1', marginTop: '2px' }}>
                              {s.checkInLocation.mapUrl ? (
                                <a href={s.checkInLocation.mapUrl} style={{ color: '#0369a1', textDecoration: 'underline' }}>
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

                    <td style={{ padding: '6px 5px', borderBottom: '1px solid #cbd5e1', fontSize: '9pt', fontFamily: 'monospace' }}>
                      {s.checkOut ? (
                        <>
                          <div style={{ fontWeight: 700, color: '#0f172a' }}>{s.checkOutTimeDisplay}</div>
                          <div style={{ fontSize: '8pt', color: '#475569', marginTop: '2px' }}>{s.checkOutDateDisplay}</div>
                        </>
                      ) : s.status === 'ACTIVE' ? (
                        <div style={{ fontSize: '8.5pt', fontWeight: 800, color: '#0e7490', lineHeight: 1.25 }}>
                          ACTIVE SESSION
                          <div style={{ fontWeight: 600, fontSize: '7.8pt', marginTop: '2px' }}>PUNCH OUT PENDING</div>
                        </div>
                      ) : (
                        <span style={{ color: '#b45309', fontSize: '8.5pt', fontWeight: 700 }}>Not Recorded</span>
                      )}
                    </td>

                    <td style={{ padding: '6px 6px', borderBottom: '1px solid #cbd5e1', fontSize: '9pt', color: '#1e293b', overflowWrap: 'break-word', lineHeight: 1.35 }}>
                      {s.checkOut ? (
                        <>
                          <div>
                            {s.checkOutLocation.address ||
                              (s.checkOutLocation.coordinatesOnly ? 'Coordinates Only' : 'GPS Recorded')}
                          </div>
                          {s.checkOutLocation.coordinates && (
                            <div style={{ fontFamily: 'monospace', fontSize: '8pt', color: '#0369a1', marginTop: '2px' }}>
                              {s.checkOutLocation.mapUrl ? (
                                <a href={s.checkOutLocation.mapUrl} style={{ color: '#0369a1', textDecoration: 'underline' }}>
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

                    <td
                      style={{
                        padding: '6px 4px',
                        borderBottom: '1px solid #cbd5e1',
                        textAlign: 'center',
                        fontFamily: 'monospace',
                        fontSize: '9pt',
                        fontWeight: 700,
                        color: '#0f294a',
                      }}
                    >
                      {s.durationDisplay}
                    </td>

                    <td style={{ padding: '6px 6px', borderBottom: '1px solid #cbd5e1' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '2.5px 6px',
                          borderRadius: '4px',
                          border: `1px solid ${statusBadgeStyle.border}`,
                          backgroundColor: statusBadgeStyle.bg,
                          color: statusBadgeStyle.color,
                          fontSize: '7.8pt',
                          fontWeight: 700,
                          lineHeight: 1.25,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {s.status === 'ACTIVE' ? 'ACTIVE SESSION' : s.statusLabel}
                      </span>
                      {s.statusSubLabel && (
                        <div style={{ fontSize: '8pt', color: '#475569', marginTop: '3px', lineHeight: 1.25 }}>
                          {s.status === 'ACTIVE' ? 'PUNCH OUT PENDING' : s.statusSubLabel}
                        </div>
                      )}
                      {s.auditFlags.length > 0 && (
                        <div style={{ fontSize: '8pt', color: '#b91c1c', fontWeight: 700, marginTop: '3px' }}>
                          Review Flagged
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          DEDICATED AUDIT & EXCEPTION REVIEW SECTION (When exceptions exist)
          ════════════════════════════════════════════════════════════════════════ */}
      {auditItems.length > 0 && (
        <section className="apec-page-break-before" style={{ breakBefore: 'page', pageBreakBefore: 'always' }}>
          <SectionHeading
            title={`Audit & Exception Review (${auditItems.length} System Flags)`}
            rightText="Automated anomaly detection — requires human verification"
            accentColor="#dc2626"
            textColor="#991b1b"
          />

          {/* Honest Exception Summary Bar (Does not fabricate human reviewed/resolved workflow statuses) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: '10px',
              marginBottom: '14px',
            }}
          >
            <div style={{ border: '1px solid #fecaca', backgroundColor: '#fef2f2', borderRadius: '6px', padding: '9px 12px' }}>
              <div style={{ fontSize: '8pt', fontWeight: 700, textTransform: 'uppercase', color: '#7f1d1d' }}>
                Flagged Sessions
              </div>
              <div style={{ fontSize: '18pt', fontWeight: 800, color: '#b91c1c', marginTop: '2px' }}>
                {summary.attendanceExceptions}
              </div>
            </div>
            <div style={{ border: '1px solid #fed7aa', backgroundColor: '#fff7ed', borderRadius: '6px', padding: '9px 12px' }}>
              <div style={{ fontSize: '8pt', fontWeight: 700, textTransform: 'uppercase', color: '#9a3412' }}>
                Total Audit Flags
              </div>
              <div style={{ fontSize: '18pt', fontWeight: 800, color: '#c2410c', marginTop: '2px' }}>
                {auditItems.length}
              </div>
            </div>
            <div style={{ border: '1px solid #fde68a', backgroundColor: '#fffbeb', borderRadius: '6px', padding: '9px 12px' }}>
              <div style={{ fontSize: '8pt', fontWeight: 700, textTransform: 'uppercase', color: '#92400e' }}>
                Pending Review
              </div>
              <div style={{ fontSize: '18pt', fontWeight: 800, color: '#b45309', marginTop: '2px' }}>
                {auditItems.length}
              </div>
            </div>
            <div style={{ border: '1px solid #cbd5e1', backgroundColor: '#f8fafc', borderRadius: '6px', padding: '9px 12px' }}>
              <div style={{ fontSize: '8pt', fontWeight: 700, textTransform: 'uppercase', color: '#475569' }}>
                Flag Breakdown
              </div>
              <div style={{ fontSize: '8.5pt', color: '#334155', marginTop: '4px', lineHeight: 1.35 }}>
                Dup: {exceptionCategories.POTENTIAL_DUPLICATE || 0} · Overlap: {exceptionCategories.OVERLAPPING_SESSION || 0} · Short:{' '}
                {exceptionCategories.UNUSUALLY_SHORT_SESSION || 0} · Incomplete: {exceptionCategories.INCOMPLETE_SESSION || 0} · Loc:{' '}
                {exceptionCategories.LOCATION_INCONSISTENCY || 0}
              </div>
            </div>
          </div>

          <div
            style={{
              backgroundColor: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: '6px',
              padding: '8px 12px',
              fontSize: '9.5pt',
              color: '#334155',
              marginBottom: '12px',
              lineHeight: 1.45,
            }}
          >
            <strong>Audit Disclosure:</strong> Items listed below are system-detected data-quality or policy review flags generated from timestamp and GPS checks. Separate non-overlapping shifts remain preserved in the register, and flagged GPS/timing records indicate review required rather than confirmed misconduct. Dedicated post-review sign-off status is not stored separately in Firestore.
          </div>

          <table
            className="apec-audit-table"
            style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9pt', border: '1px solid #fecaca' }}
          >
            <thead>
              <tr style={{ backgroundColor: '#fef2f2', color: '#7f1d1d' }}>
                <th style={{ padding: '7px 8px', textAlign: 'left', borderBottom: '1px solid #fecaca', width: '21%' }}>
                  Employee
                </th>
                <th style={{ padding: '7px 7px', textAlign: 'left', borderBottom: '1px solid #fecaca', width: '12%' }}>
                  Session ID
                </th>
                <th style={{ padding: '7px 7px', textAlign: 'left', borderBottom: '1px solid #fecaca', width: '18%' }}>
                  Relevant Timestamps
                </th>
                <th style={{ padding: '7px 7px', textAlign: 'left', borderBottom: '1px solid #fecaca', width: '14%' }}>
                  Category
                </th>
                <th style={{ padding: '7px 8px', textAlign: 'left', borderBottom: '1px solid #fecaca', width: '25%' }}>
                  Reason for Review
                </th>
                <th style={{ padding: '7px 8px', textAlign: 'left', borderBottom: '1px solid #fecaca', width: '10%' }}>
                  System Status
                </th>
              </tr>
            </thead>
            <tbody>
              {auditItems.map((item, idx) => (
                <tr
                  key={item.id}
                  style={{
                    backgroundColor: idx % 2 === 1 ? '#fffbfa' : '#ffffff',
                    breakInside: 'avoid',
                    pageBreakInside: 'avoid',
                    verticalAlign: 'top',
                  }}
                >
                  <td style={{ padding: '6px 8px', borderBottom: '1px solid #fee2e2', fontWeight: 700, overflowWrap: 'break-word' }}>
                    <div>{item.employeeName}</div>
                    <div style={{ fontWeight: 600, fontSize: '8.5pt', color: '#64748b', fontFamily: 'monospace' }}>
                      {item.employeeId}
                    </div>
                  </td>
                  <td style={{ padding: '6px 7px', borderBottom: '1px solid #fee2e2', fontFamily: 'monospace', fontSize: '8.5pt', overflowWrap: 'anywhere' }}>
                    {item.sessionId}
                  </td>
                  <td style={{ padding: '6px 7px', borderBottom: '1px solid #fee2e2', fontFamily: 'monospace', fontSize: '8.5pt' }}>
                    {item.timestamps}
                  </td>
                  <td style={{ padding: '6px 7px', borderBottom: '1px solid #fee2e2', fontWeight: 700, color: '#991b1b' }}>
                    {AUDIT_CATEGORY_LABEL[item.category] || item.category}
                  </td>
                  <td style={{ padding: '6px 8px', borderBottom: '1px solid #fee2e2', lineHeight: 1.4 }}>{item.reason}</td>
                  <td style={{ padding: '6px 8px', borderBottom: '1px solid #fee2e2', fontWeight: 700, color: '#b45309' }}>
                    {item.reviewStatus}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* End-of-Document Sign-off Bar */}
      <footer
        style={{
          marginTop: '10px',
          paddingTop: '7px',
          borderTop: '1.5px solid #cbd5e1',
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: '8.5pt',
          color: '#475569',
        }}
      >
        <span>End of Attendance &amp; Operations Report</span>
        <span>
          Period: {report.startDateStr} to {report.endDateStr} · {report.timezoneLabel}
        </span>
        <span>Generated: {generatedAtDisplay}</span>
      </footer>
    </div>
  );
};

export default ExecutiveAttendancePrintView;
