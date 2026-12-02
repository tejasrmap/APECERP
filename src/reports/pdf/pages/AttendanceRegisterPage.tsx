import React from 'react';
import { Page } from '@react-pdf/renderer';
import { AttendanceReportData } from '../types/attendanceReport.types';
import { reportStyles } from '../styles/reportStyles';
import { ReportHeader } from '../components/ReportHeader';
import { ReportFooter } from '../components/ReportFooter';
import { AttendanceTable } from '../components/AttendanceTable';

interface AttendanceRegisterPageProps {
  data: AttendanceReportData;
}

export const AttendanceRegisterPage: React.FC<AttendanceRegisterPageProps> = ({ data }) => (
  <Page size="A4" orientation="landscape" style={reportStyles.landscapePage} wrap>
    <ReportHeader metadata={data.metadata} compact />
    <AttendanceTable data={data} />
    <ReportFooter metadata={data.metadata} />
  </Page>
);
