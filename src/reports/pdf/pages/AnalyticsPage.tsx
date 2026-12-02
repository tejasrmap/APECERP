import React from 'react';
import { Page } from '@react-pdf/renderer';
import { AttendanceReportData } from '../types/attendanceReport.types';
import { reportStyles } from '../styles/reportStyles';
import { ReportHeader } from '../components/ReportHeader';
import { ReportFooter } from '../components/ReportFooter';
import { AnalyticsSection } from '../components/AnalyticsSection';

interface AnalyticsPageProps {
  data: AttendanceReportData;
}

export const AnalyticsPage: React.FC<AnalyticsPageProps> = ({ data }) => (
  <Page size="A4" orientation="portrait" style={reportStyles.portraitPage} wrap>
    <ReportHeader metadata={data.metadata} compact />
    <AnalyticsSection data={data} />
    <ReportFooter metadata={data.metadata} />
  </Page>
);
