import React from 'react';
import { Text, View } from '@react-pdf/renderer';
import { AttendanceReportData } from '../types/attendanceReport.types';
import { PDF_COLORS } from '../styles/colors';
import { reportStyles } from '../styles/reportStyles';

interface KPISectionProps {
  data: AttendanceReportData;
}

interface KPICardItem {
  label: string;
  value: string;
  sub: string;
  borderColor: string;
  bgColor: string;
  valueColor: string;
}

export const KPISection: React.FC<KPISectionProps> = ({ data }) => {
  const { summary, analytics, audit } = data;

  const row1: KPICardItem[] = [
    {
      label: 'Total Attendance Records',
      value: String(summary.totalRecords),
      sub: `${summary.rawLogCount} verified punch logs`,
      borderColor: PDF_COLORS.border,
      bgColor: PDF_COLORS.surface,
      valueColor: PDF_COLORS.navy,
    },
    {
      label: 'Unique Employees',
      value: String(summary.uniqueEmployees),
      sub: `${analytics.departments.length} active department(s)`,
      borderColor: PDF_COLORS.skyBorder,
      bgColor: PDF_COLORS.skySoft,
      valueColor: PDF_COLORS.sky,
    },
    {
      label: 'Completed Sessions',
      value: String(summary.completedSessions),
      sub: `Avg shift: ${analytics.workingDuration.averageCompletedDisplay}`,
      borderColor: PDF_COLORS.greenBorder,
      bgColor: PDF_COLORS.greenSoft,
      valueColor: PDF_COLORS.green,
    },
  ];

  const row2: KPICardItem[] = [
    {
      label: 'Active Sessions',
      value: String(summary.activeSessions),
      sub: 'Punch out pending',
      borderColor: PDF_COLORS.cyanBorder,
      bgColor: PDF_COLORS.cyanSoft,
      valueColor: PDF_COLORS.cyanDark,
    },
    {
      label: 'Missing Punch-Outs',
      value: String(summary.missingPunchOuts),
      sub: 'Prior-day / >16h unclosed',
      borderColor: PDF_COLORS.amberBorder,
      bgColor: PDF_COLORS.amberSoft,
      valueColor: PDF_COLORS.amber,
    },
    {
      label: 'Exceptions Requiring Review',
      value: String(summary.exceptions),
      sub: `${audit.totalFlagsCount} system-detected flag(s)`,
      borderColor: summary.exceptions > 0 ? PDF_COLORS.redBorder : PDF_COLORS.border,
      bgColor: summary.exceptions > 0 ? PDF_COLORS.redSoft : PDF_COLORS.surface,
      valueColor: summary.exceptions > 0 ? PDF_COLORS.red : PDF_COLORS.textSecondary,
    },
  ];

  const renderRow = (cards: KPICardItem[]) => (
    <View style={reportStyles.kpiRow} wrap={false}>
      {cards.map((kpi) => (
        <View
          key={kpi.label}
          style={[
            reportStyles.kpiCard,
            { borderColor: kpi.borderColor, backgroundColor: kpi.bgColor },
          ]}
        >
          <Text style={reportStyles.kpiLabel}>{kpi.label}</Text>
          <Text style={[reportStyles.kpiValue, { color: kpi.valueColor }]}>{kpi.value}</Text>
          <Text style={reportStyles.kpiSub}>{kpi.sub}</Text>
        </View>
      ))}
    </View>
  );

  return (
    <View>
      {renderRow(row1)}
      {renderRow(row2)}
    </View>
  );
};
