import React from 'react';
import { Page } from '@react-pdf/renderer';
import { AttendanceReportData } from '../types/attendanceReport.types';
import { reportStyles } from '../styles/reportStyles';
import { ReportHeader } from '../components/ReportHeader';
import { ReportFooter } from '../components/ReportFooter';
import { AuditSection } from '../components/AuditSection';

interface AuditReviewPageProps {
  data: AttendanceReportData;
}

export const AuditReviewPage: React.FC<AuditReviewPageProps> = ({ data }) => (
  <Page size="A4" orientation="landscape" style={reportStyles.landscapePage} wrap>
    <ReportHeader metadata={data.metadata} compact />
    <AuditSection data={data} />
    <ReportFooter metadata={data.metadata} />
  </Page>
);
