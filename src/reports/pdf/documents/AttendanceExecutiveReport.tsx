import React from 'react';
import { Document, DocumentProps } from '@react-pdf/renderer';
import {
  AttendanceReportData,
  AttendanceReportExportMode,
} from '../types/attendanceReport.types';
import { ensurePdfTypographyConfigured } from '../styles/typography';
import { ExecutiveSummaryPage } from '../pages/ExecutiveSummaryPage';
import { AnalyticsPage } from '../pages/AnalyticsPage';
import { AttendanceRegisterPage } from '../pages/AttendanceRegisterPage';
import { AuditReviewPage } from '../pages/AuditReviewPage';

export interface AttendanceExecutiveReportProps {
  data: AttendanceReportData;
  mode?: AttendanceReportExportMode;
}

export function buildAttendanceDocumentElement(
  data: AttendanceReportData,
  mode: AttendanceReportExportMode = 'executive'
): React.ReactElement<DocumentProps> {
  ensurePdfTypographyConfigured();
  const hasRecords = data.summary.totalRecords > 0;
  const hasAuditItems = data.audit.items.length > 0;

  return (
    <Document
      title={`APEC Attendance & Operations Report (${data.metadata.reportingPeriodLabel})`}
      author="APEC Power Solutions Pvt. Ltd."
      subject="Workforce Attendance Summary & Operational Compliance Register"
      creator="APEC ERP Dedicated PDF Engine"
    >
      {mode === 'register_only' ? (
        <AttendanceRegisterPage data={data} />
      ) : (
        <>
          <ExecutiveSummaryPage data={data} />
          {hasRecords && <AnalyticsPage data={data} />}
          {hasRecords && <AttendanceRegisterPage data={data} />}
          {hasAuditItems && <AuditReviewPage data={data} />}
        </>
      )}
    </Document>
  );
}

export const AttendanceExecutiveReport: React.FC<AttendanceExecutiveReportProps> = ({
  data,
  mode = 'executive',
}) => buildAttendanceDocumentElement(data, mode);
