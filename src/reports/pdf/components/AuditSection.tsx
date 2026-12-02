import React from 'react';
import { Text, View } from '@react-pdf/renderer';
import { AttendanceReportData } from '../types/attendanceReport.types';
import { PDF_COLORS } from '../styles/colors';
import { PDF_FONTS } from '../styles/typography';
import { reportStyles } from '../styles/reportStyles';

interface AuditSectionProps {
  data: AttendanceReportData;
}

export const AuditSection: React.FC<AuditSectionProps> = ({ data }) => {
  const { audit } = data;

  return (
    <View>
      <View
        style={[
          reportStyles.sectionHeaderRow,
          { borderLeftColor: PDF_COLORS.red },
        ]}
      >
        <Text style={[reportStyles.sectionHeadingText, { color: PDF_COLORS.redDark }]}>
          AUDIT &amp; EXCEPTION REPORT ({audit.totalFlagsCount} SYSTEM{' '}
          {audit.totalFlagsCount === 1 ? 'FLAG' : 'FLAGS'})
        </Text>
        <Text style={reportStyles.sectionRightMeta}>
          Distinguishing automated SYSTEM FLAG detections from human verification
        </Text>
      </View>

      {/* Exception Summary Strip (Strict Non-Fabrication of Human Reviewed Counts) */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 }} wrap={false}>
        <View
          style={{
            width: '23%',
            borderWidth: 1,
            borderColor: PDF_COLORS.redBorder,
            backgroundColor: PDF_COLORS.redSoft,
            borderRadius: 5,
            padding: 8,
          }}
        >
          <Text style={reportStyles.kpiLabel}>Flagged Records</Text>
          <Text style={{ fontFamily: PDF_FONTS.bold, fontSize: 18, color: PDF_COLORS.red, marginTop: 2 }}>
            {audit.flaggedRecordsCount}
          </Text>
        </View>
        <View
          style={{
            width: '23%',
            borderWidth: 1,
            borderColor: PDF_COLORS.amberBorder,
            backgroundColor: PDF_COLORS.amberSoft,
            borderRadius: 5,
            padding: 8,
          }}
        >
          <Text style={reportStyles.kpiLabel}>Total System Flags</Text>
          <Text style={{ fontFamily: PDF_FONTS.bold, fontSize: 18, color: PDF_COLORS.amber, marginTop: 2 }}>
            {audit.totalFlagsCount}
          </Text>
        </View>
        <View
          style={{
            width: '23%',
            borderWidth: 1,
            borderColor: PDF_COLORS.border,
            backgroundColor: PDF_COLORS.surface,
            borderRadius: 5,
            padding: 8,
          }}
        >
          <Text style={reportStyles.kpiLabel}>Pending / Resolved Cases</Text>
          {audit.hasHumanWorkflow ? (
            <Text style={{ fontFamily: PDF_FONTS.bold, fontSize: 13.5, color: PDF_COLORS.navy, marginTop: 3 }}>
              {audit.systemPendingCount} Pending / {audit.resolvedCasesCount} Resolved
            </Text>
          ) : (
            <Text style={{ fontFamily: PDF_FONTS.bold, fontSize: 11.5, color: PDF_COLORS.muted, marginTop: 4 }}>
              {audit.uniqueAuditCasesCount} Cases Pending
            </Text>
          )}
        </View>
        <View
          style={{
            width: '28%',
            borderWidth: 1,
            borderColor: PDF_COLORS.border,
            backgroundColor: PDF_COLORS.surface,
            borderRadius: 5,
            padding: 8,
          }}
        >
          <Text style={reportStyles.kpiLabel}>Flag Categories</Text>
          <Text style={{ fontSize: 7.8, color: PDF_COLORS.textSecondary, marginTop: 3, lineHeight: 1.35 }}>
            {audit.reviewCategories
              .filter((c) => c.count > 0)
              .map((c) => `${c.label}: ${c.count}`)
              .join(' · ') || 'None'}
          </Text>
        </View>
      </View>

      {/* Classification Notice */}
      <View
        wrap={false}
        style={{
          backgroundColor: PDF_COLORS.surface,
          borderWidth: 1,
          borderColor: PDF_COLORS.border,
          borderLeftWidth: 3,
          borderLeftColor: PDF_COLORS.amberBar,
          borderRadius: 4,
          paddingVertical: 7,
          paddingHorizontal: 10,
          marginBottom: 10,
        }}
      >
        <Text style={{ fontSize: 8.4, color: PDF_COLORS.textSecondary, lineHeight: 1.4 }}>
          <Text style={reportStyles.bold}>SYSTEM FLAG vs HUMAN VERIFIED FINDING: </Text>
          {audit.classificationNote}
        </Text>
      </View>

      {/* Audit Exceptions Table */}
      <View style={{ borderWidth: 1, borderColor: PDF_COLORS.redBorder, borderRadius: 4, overflow: 'hidden' }}>
        <View
          style={[
            reportStyles.registerHeadRow,
            { backgroundColor: PDF_COLORS.redSoft, borderBottomWidth: 1, borderBottomColor: PDF_COLORS.redBorder },
          ]}
          fixed
        >
          <Text style={[reportStyles.registerTh, { width: '19%', color: PDF_COLORS.redDark }]}>Employee &amp; ID</Text>
          <Text style={[reportStyles.registerTh, { width: '13%', color: PDF_COLORS.redDark }]}>Session ID</Text>
          <Text style={[reportStyles.registerTh, { width: '17%', color: PDF_COLORS.redDark }]}>Timestamp</Text>
          <Text style={[reportStyles.registerTh, { width: '14%', color: PDF_COLORS.redDark }]}>Category</Text>
          <Text style={[reportStyles.registerTh, { width: '11%', color: PDF_COLORS.redDark }]}>Origin</Text>
          <Text style={[reportStyles.registerTh, { width: '18%', color: PDF_COLORS.redDark }]}>Review Reason</Text>
          <Text style={[reportStyles.registerTh, { width: '8%', color: PDF_COLORS.redDark }]}>Status</Text>
        </View>

        {audit.items.map((item, idx) => (
          <View
            key={item.id}
            wrap={false}
            style={[
              reportStyles.registerRow,
              {
                backgroundColor: idx % 2 === 1 ? PDF_COLORS.redSoft : PDF_COLORS.white,
                borderBottomColor: PDF_COLORS.redBorder,
              },
            ]}
          >
            <View style={{ width: '19%', paddingRight: 5 }}>
              <Text style={[reportStyles.registerCellText, { fontFamily: PDF_FONTS.bold }]}>
                {item.employeeName}
              </Text>
              <Text style={[reportStyles.registerCellMuted, { fontFamily: PDF_FONTS.mono }]}>
                {item.employeeId}
              </Text>
            </View>
            <Text style={[reportStyles.registerCellText, { width: '13%', fontFamily: PDF_FONTS.mono, fontSize: 7.6, paddingRight: 4 }]}>
              {item.sessionId}
            </Text>
            <Text style={[reportStyles.registerCellText, { width: '17%', fontFamily: PDF_FONTS.mono, fontSize: 7.8, paddingRight: 4 }]}>
              {item.timestamps}
            </Text>
            <Text style={[reportStyles.registerCellText, { width: '14%', fontFamily: PDF_FONTS.bold, color: PDF_COLORS.red, paddingRight: 4 }]}>
              {item.categoryLabel}
            </Text>
            <View style={{ width: '11%', paddingRight: 4 }}>
              <Text
                style={[
                  reportStyles.statusBadge,
                  {
                    backgroundColor: PDF_COLORS.amberSoft,
                    borderColor: PDF_COLORS.amberBorder,
                    color: PDF_COLORS.amber,
                    fontSize: 6.8,
                  },
                ]}
              >
                {item.classificationType}
              </Text>
            </View>
            <Text style={[reportStyles.registerCellText, { width: '18%', paddingRight: 4 }]}>
              {item.reason}
            </Text>
            <Text style={[reportStyles.registerCellText, { width: '8%', fontFamily: PDF_FONTS.bold, color: PDF_COLORS.amber }]}>
              {item.reviewStatus}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
};
