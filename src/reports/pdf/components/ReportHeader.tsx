import React from 'react';
import { Image, Text, View } from '@react-pdf/renderer';
import { AttendanceReportMetadata } from '../types/attendanceReport.types';
import { reportStyles } from '../styles/reportStyles';

interface ReportHeaderProps {
  metadata: AttendanceReportMetadata;
  compact?: boolean;
}

export const ReportHeader: React.FC<ReportHeaderProps> = ({ metadata, compact = false }) => {
  if (compact) {
    return (
      <View style={reportStyles.compactHeader} fixed>
        <Text style={[reportStyles.compactHeaderTitle, { width: '54%', fontSize: 9.5 }]}>
          APEC POWER SOLUTIONS · ATTENDANCE REPORT
        </Text>
        <Text
          style={[
            reportStyles.compactHeaderMeta,
            { width: '46%', textAlign: 'right', fontSize: 7.6 },
          ]}
        >
          Period: {metadata.reportingPeriodLabel} · {metadata.confidentialityLabel}
        </Text>
      </View>
    );
  }

  return (
    <View style={reportStyles.headerContainer}>
      <View style={reportStyles.headerBrandRow}>
        {metadata.logoSrc ? (
          <View style={reportStyles.logoBox}>
            <Image src={metadata.logoSrc} style={reportStyles.logoImg} />
          </View>
        ) : null}
        <View style={{ width: metadata.logoSrc ? '82%' : '100%' }}>
          <Text style={reportStyles.companyOverline}>{metadata.companyName}</Text>
          <Text style={reportStyles.mainTitle}>{metadata.reportTitle}</Text>
          <Text style={reportStyles.subtitle}>{metadata.reportSubtitle}</Text>
        </View>
      </View>

      <View style={reportStyles.headerMetaCol}>
        <Text style={reportStyles.classificationBadge}>{metadata.confidentialityLabel}</Text>
        <Text style={reportStyles.headerMetaLine}>
          <Text style={reportStyles.bold}>Period: </Text>
          {metadata.reportingPeriodLabel}
        </Text>
        <Text style={reportStyles.headerMetaLine}>
          <Text style={reportStyles.bold}>Generated: </Text>
          {metadata.generatedAtDisplay}
        </Text>
        <Text style={reportStyles.headerMetaLine}>
          <Text style={reportStyles.bold}>Timezone: </Text>
          {metadata.timezoneLabel}
        </Text>
        <Text style={reportStyles.headerMetaLine}>
          <Text style={reportStyles.bold}>Filter: </Text>
          {metadata.appliedFilters.employeeFilterLabel}
        </Text>
      </View>
    </View>
  );
};
