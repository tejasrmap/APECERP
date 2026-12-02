import React from 'react';
import { Rect, Svg, Text, View } from '@react-pdf/renderer';
import { AttendanceReportData } from '../types/attendanceReport.types';
import { PDF_COLORS } from '../styles/colors';
import { PDF_FONTS } from '../styles/typography';
import { reportStyles } from '../styles/reportStyles';

interface AnalyticsSectionProps {
  data: AttendanceReportData;
}

export const AnalyticsSection: React.FC<AnalyticsSectionProps> = ({ data }) => {
  const { summary, analytics } = data;
  const { departments, sites, sessionDistribution, workingDuration } = analytics;
  const showVisualCharts = summary.totalRecords >= 3;
  const totalRef = Math.max(1, summary.totalRecords);

  // SVG horizontal segmented bar width in pt (fits Portrait A4 531pt container with padding)
  const svgBarWidth = 490;
  const completedW = Math.round((sessionDistribution.completed / totalRef) * svgBarWidth);
  const activeW = Math.round((sessionDistribution.active / totalRef) * svgBarWidth);
  const incompleteW = Math.max(0, svgBarWidth - completedW - activeW);

  return (
    <View>
      <View style={reportStyles.sectionHeaderRow}>
        <Text style={reportStyles.sectionHeadingText}>ATTENDANCE ANALYTICS</Text>
        <Text style={reportStyles.sectionRightMeta}>
          {departments.length} department(s) · {sites.length} site(s) represented
        </Text>
      </View>

      {/* 1. Department Summary Table */}
      <View style={reportStyles.panelBox}>
        <View style={reportStyles.panelHeader} fixed>
          <Text style={reportStyles.panelHeaderTitle}>Department Summary</Text>
        </View>
        <View style={reportStyles.analyticsTableHead} fixed>
          <Text style={[reportStyles.analyticsTh, { width: '40%' }]}>Department</Text>
          <Text style={[reportStyles.analyticsTh, { width: '12%', textAlign: 'right' }]}>Employees</Text>
          <Text style={[reportStyles.analyticsTh, { width: '12%', textAlign: 'right' }]}>Sessions</Text>
          <Text style={[reportStyles.analyticsTh, { width: '12%', textAlign: 'right' }]}>Completed</Text>
          <Text style={[reportStyles.analyticsTh, { width: '12%', textAlign: 'right' }]}>Active</Text>
          <Text style={[reportStyles.analyticsTh, { width: '12%', textAlign: 'right' }]}>Exceptions</Text>
        </View>
        {departments.map((row, idx) => {
          const barWidth = Math.max(8, Math.round((row.sessions / totalRef) * 140));
          return (
            <View
              key={row.department}
              wrap={false}
              style={[
                reportStyles.analyticsTableRow,
                { backgroundColor: idx % 2 === 1 ? PDF_COLORS.surface : PDF_COLORS.white },
              ]}
            >
              <View style={{ width: '40%', paddingRight: 6 }}>
                <Text style={[reportStyles.analyticsTd, { fontFamily: PDF_FONTS.bold }]}>
                  {row.department}
                </Text>
                {showVisualCharts && (
                  <Svg width={144} height={5} style={{ marginTop: 2.5 }}>
                    <Rect x={0} y={0} width={140} height={4} rx={2} fill={PDF_COLORS.borderLight} />
                    <Rect x={0} y={0} width={barWidth} height={4} rx={2} fill={PDF_COLORS.cyan} />
                  </Svg>
                )}
              </View>
              <Text style={[reportStyles.analyticsTd, { width: '12%', textAlign: 'right' }]}>
                {row.uniqueEmployees}
              </Text>
              <Text
                style={[
                  reportStyles.analyticsTd,
                  { width: '12%', textAlign: 'right', fontFamily: PDF_FONTS.bold, color: PDF_COLORS.navy },
                ]}
              >
                {row.sessions}
              </Text>
              <Text
                style={[
                  reportStyles.analyticsTd,
                  { width: '12%', textAlign: 'right', color: PDF_COLORS.green, fontFamily: PDF_FONTS.bold },
                ]}
              >
                {row.completed}
              </Text>
              <Text
                style={[
                  reportStyles.analyticsTd,
                  { width: '12%', textAlign: 'right', color: PDF_COLORS.cyanDark, fontFamily: PDF_FONTS.bold },
                ]}
              >
                {row.active}
              </Text>
              <Text
                style={[
                  reportStyles.analyticsTd,
                  {
                    width: '12%',
                    textAlign: 'right',
                    color: row.exceptions > 0 ? PDF_COLORS.red : PDF_COLORS.subtle,
                    fontFamily: row.exceptions > 0 ? PDF_FONTS.bold : PDF_FONTS.regular,
                  },
                ]}
              >
                {row.exceptions}
              </Text>
            </View>
          );
        })}
      </View>

      {/* 2. Site Summary Table */}
      <View style={reportStyles.panelBox}>
        <View style={reportStyles.panelHeader} fixed>
          <Text style={reportStyles.panelHeaderTitle}>Site / Project Summary</Text>
        </View>
        <View style={reportStyles.analyticsTableHead} fixed>
          <Text style={[reportStyles.analyticsTh, { width: '40%' }]}>Site / Project</Text>
          <Text style={[reportStyles.analyticsTh, { width: '12%', textAlign: 'right' }]}>Employees</Text>
          <Text style={[reportStyles.analyticsTh, { width: '12%', textAlign: 'right' }]}>Records</Text>
          <Text style={[reportStyles.analyticsTh, { width: '12%', textAlign: 'right' }]}>Completed</Text>
          <Text style={[reportStyles.analyticsTh, { width: '12%', textAlign: 'right' }]}>Active</Text>
          <Text style={[reportStyles.analyticsTh, { width: '12%', textAlign: 'right' }]}>Exceptions</Text>
        </View>
        {sites.map((row, idx) => {
          const barWidth = Math.max(8, Math.round((row.sessions / totalRef) * 140));
          return (
            <View
              key={row.site}
              wrap={false}
              style={[
                reportStyles.analyticsTableRow,
                { backgroundColor: idx % 2 === 1 ? PDF_COLORS.surface : PDF_COLORS.white },
              ]}
            >
              <View style={{ width: '40%', paddingRight: 6 }}>
                <Text style={[reportStyles.analyticsTd, { fontFamily: PDF_FONTS.bold }]}>{row.site}</Text>
                {showVisualCharts && (
                  <Svg width={144} height={5} style={{ marginTop: 2.5 }}>
                    <Rect x={0} y={0} width={140} height={4} rx={2} fill={PDF_COLORS.borderLight} />
                    <Rect x={0} y={0} width={barWidth} height={4} rx={2} fill={PDF_COLORS.navyLight} />
                  </Svg>
                )}
              </View>
              <Text style={[reportStyles.analyticsTd, { width: '12%', textAlign: 'right' }]}>
                {row.uniqueEmployees}
              </Text>
              <Text
                style={[
                  reportStyles.analyticsTd,
                  { width: '12%', textAlign: 'right', fontFamily: PDF_FONTS.bold, color: PDF_COLORS.navy },
                ]}
              >
                {row.sessions}
              </Text>
              <Text
                style={[
                  reportStyles.analyticsTd,
                  { width: '12%', textAlign: 'right', color: PDF_COLORS.green, fontFamily: PDF_FONTS.bold },
                ]}
              >
                {row.completed}
              </Text>
              <Text
                style={[
                  reportStyles.analyticsTd,
                  { width: '12%', textAlign: 'right', color: PDF_COLORS.cyanDark, fontFamily: PDF_FONTS.bold },
                ]}
              >
                {row.active}
              </Text>
              <Text
                style={[
                  reportStyles.analyticsTd,
                  {
                    width: '12%',
                    textAlign: 'right',
                    color: row.exceptions > 0 ? PDF_COLORS.red : PDF_COLORS.subtle,
                    fontFamily: row.exceptions > 0 ? PDF_FONTS.bold : PDF_FONTS.regular,
                  },
                ]}
              >
                {row.exceptions}
              </Text>
            </View>
          );
        })}
      </View>

      {/* 3. Native Vector SVG Session Distribution Chart */}
      <View
        wrap={false}
        style={{
          borderWidth: 1,
          borderColor: PDF_COLORS.border,
          borderRadius: 5,
          padding: 10,
          backgroundColor: PDF_COLORS.surface,
          marginBottom: 11,
        }}
      >
        <Text style={reportStyles.cardSubTitle}>Session Status Distribution</Text>
        {showVisualCharts && (
          <Svg width={svgBarWidth} height={14} style={{ marginBottom: 8 }}>
            <Rect x={0} y={0} width={svgBarWidth} height={12} rx={4} fill={PDF_COLORS.borderLight} />
            {completedW > 0 && (
              <Rect x={0} y={0} width={completedW} height={12} rx={3} fill={PDF_COLORS.greenBar} />
            )}
            {activeW > 0 && (
              <Rect x={completedW} y={0} width={activeW} height={12} fill={PDF_COLORS.cyan} />
            )}
            {incompleteW > 0 && (
              <Rect
                x={completedW + activeW}
                y={0}
                width={incompleteW}
                height={12}
                rx={2}
                fill={PDF_COLORS.amberBar}
              />
            )}
          </Svg>
        )}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 8.8, fontFamily: PDF_FONTS.bold, color: PDF_COLORS.green }}>
            Completed: {sessionDistribution.completed} ({sessionDistribution.completedPct}%)
          </Text>
          <Text style={{ fontSize: 8.8, fontFamily: PDF_FONTS.bold, color: PDF_COLORS.cyanDark }}>
            Active: {sessionDistribution.active} ({sessionDistribution.activePct}%)
          </Text>
          <Text style={{ fontSize: 8.8, fontFamily: PDF_FONTS.bold, color: PDF_COLORS.amber }}>
            Incomplete / Missing Out: {sessionDistribution.incompleteOther} ({sessionDistribution.incompletePct}%)
          </Text>
          <Text
            style={{
              fontSize: 8.8,
              fontFamily: PDF_FONTS.bold,
              color: sessionDistribution.flaggedExceptions > 0 ? PDF_COLORS.red : PDF_COLORS.muted,
            }}
          >
            Exceptions: {sessionDistribution.flaggedExceptions}
          </Text>
        </View>
      </View>

      {/* 4. Working Duration Analysis */}
      <View
        wrap={false}
        style={{
          borderWidth: 1,
          borderColor: PDF_COLORS.border,
          borderRadius: 5,
          padding: 10,
          backgroundColor: PDF_COLORS.white,
        }}
      >
        <Text style={reportStyles.cardSubTitle}>Working Duration Analytics (Completed Shifts)</Text>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
          {[
            {
              label: 'Total Completed',
              val: workingDuration.totalRecordedDisplay,
              sub: `${workingDuration.validCompletedCount} valid shift(s)`,
              color: PDF_COLORS.navy,
            },
            {
              label: 'Average Session',
              val: workingDuration.averageCompletedDisplay,
              sub: 'Completed only',
              color: PDF_COLORS.cyanDark,
            },
            {
              label: 'Longest Valid Shift',
              val: workingDuration.longestSessionDisplay,
              sub: workingDuration.longestSessionEmployee || '-',
              color: PDF_COLORS.green,
            },
            {
              label: 'Shortest Valid Shift',
              val: workingDuration.shortestValidSessionDisplay,
              sub: workingDuration.shortestValidSessionEmployee || '-',
              color: PDF_COLORS.textSecondary,
            },
          ].map((tile) => (
            <View
              key={tile.label}
              style={{
                width: '23.8%',
                backgroundColor: PDF_COLORS.surface,
                borderWidth: 1,
                borderColor: PDF_COLORS.borderLight,
                borderRadius: 4,
                padding: 7,
              }}
            >
              <Text style={{ fontSize: 7.2, fontFamily: PDF_FONTS.bold, color: PDF_COLORS.subtle, textTransform: 'uppercase' }}>
                {tile.label}
              </Text>
              <Text style={{ fontSize: 12.5, fontFamily: PDF_FONTS.bold, color: tile.color, marginTop: 2 }}>
                {tile.val}
              </Text>
              <Text style={{ fontSize: 7.5, color: PDF_COLORS.muted, marginTop: 2 }}>{tile.sub}</Text>
            </View>
          ))}
        </View>
        <Text
          style={{
            fontSize: 8,
            color: PDF_COLORS.muted,
            borderTopWidth: 1,
            borderTopColor: PDF_COLORS.borderLight,
            paddingTop: 6,
            lineHeight: 1.35,
          }}
        >
          <Text style={reportStyles.bold}>Calculation Rule: </Text>
          {workingDuration.calculationRule}
        </Text>
      </View>
    </View>
  );
};
