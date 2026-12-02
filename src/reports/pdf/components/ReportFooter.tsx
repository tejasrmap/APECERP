import React from 'react';
import { Text, View } from '@react-pdf/renderer';
import { AttendanceReportMetadata } from '../types/attendanceReport.types';
import { reportStyles } from '../styles/reportStyles';

interface ReportFooterProps {
  metadata: AttendanceReportMetadata;
}

export const ReportFooter: React.FC<ReportFooterProps> = ({ metadata }) => (
  <View style={reportStyles.footer} fixed>
    <Text style={reportStyles.footerText}>
      APEC Power Solutions · {metadata.confidentialityLabel}
    </Text>
    <Text style={reportStyles.footerText}>
      Period: {metadata.reportingPeriodLabel} · Generated: {metadata.generatedAtDisplay}
    </Text>
    <Text
      style={reportStyles.footerPageText}
      render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
    />
  </View>
);
