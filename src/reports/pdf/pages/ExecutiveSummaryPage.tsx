import React from 'react';
import { Page } from '@react-pdf/renderer';
import { AttendanceReportData } from '../types/attendanceReport.types';
import { reportStyles } from '../styles/reportStyles';
import { ReportHeader } from '../components/ReportHeader';
import { ReportFooter } from '../components/ReportFooter';
import { ExecutiveSummarySection } from '../components/ExecutiveSummarySection';

interface ExecutiveSummaryPageProps {
  data: AttendanceReportData;
}

export const ExecutiveSummaryPage: React.FC<ExecutiveSummaryPageProps> = ({ data }) => (
  <Page size="A4" orientation="portrait" style={reportStyles.portraitPage} wrap>
    <ReportHeader metadata={data.metadata} />
    <ExecutiveSummarySection data={data} />
    <ReportFooter metadata={data.metadata} />
  </Page>
);
