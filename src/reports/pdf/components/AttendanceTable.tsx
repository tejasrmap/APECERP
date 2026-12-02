import React from 'react';
import { Link, Text, View } from '@react-pdf/renderer';
import { AttendanceReportData } from '../types/attendanceReport.types';
import { PDF_COLORS } from '../styles/colors';
import { PDF_FONTS } from '../styles/typography';
import { reportStyles } from '../styles/reportStyles';

interface AttendanceTableProps {
  data: AttendanceReportData;
}

export const AttendanceTable: React.FC<AttendanceTableProps> = ({ data }) => {
  const { attendanceRecords, metadata } = data;

  return (
    <View>
      <View style={reportStyles.sectionHeaderRow}>
        <Text style={reportStyles.sectionHeadingText}>
          DETAILED ATTENDANCE REGISTER ({attendanceRecords.length}{' '}
          {attendanceRecords.length === 1 ? 'RECORD' : 'RECORDS'})
        </Text>
        <Text style={reportStyles.sectionRightMeta}>
          All timestamps in {metadata.timezoneLabel} · Continuous record numbering
        </Text>
      </View>

      {attendanceRecords.length === 0 ? (
        <View style={reportStyles.emptyCard} wrap={false}>
          <Text style={reportStyles.emptyTitle}>No attendance records found for this reporting period.</Text>
          <Text style={reportStyles.emptySub}>
            Reporting Period: {metadata.reportingPeriodLabel} · Scope: {metadata.appliedFilters.employeeFilterLabel}
          </Text>
        </View>
      ) : (
        <View style={{ borderWidth: 1, borderColor: PDF_COLORS.border, borderRadius: 4, overflow: 'hidden' }}>
          {/* Repeating Landscape Table Header */}
          <View style={reportStyles.registerHeadRow} fixed>
            <Text style={[reportStyles.registerTh, { width: '4%', textAlign: 'center' }]}>#</Text>
            <Text style={[reportStyles.registerTh, { width: '17%' }]}>Employee / ID / Dept</Text>
            <Text style={[reportStyles.registerTh, { width: '9.5%' }]}>Check-In</Text>
            <Text style={[reportStyles.registerTh, { width: '21%' }]}>Check-In Location</Text>
            <Text style={[reportStyles.registerTh, { width: '10%' }]}>Check-Out</Text>
            <Text style={[reportStyles.registerTh, { width: '20.5%' }]}>Check-Out Location</Text>
            <Text style={[reportStyles.registerTh, { width: '7%', textAlign: 'center' }]}>Duration</Text>
            <Text style={[reportStyles.registerTh, { width: '11%' }]}>Status</Text>
          </View>

          {attendanceRecords.map((s, idx) => {
            const bg = idx % 2 === 1 ? PDF_COLORS.surface : PDF_COLORS.white;
            const badgeColors =
              s.status === 'COMPLETED'
                ? { bg: PDF_COLORS.greenSoft, border: PDF_COLORS.greenBorder, text: PDF_COLORS.green }
                : s.status === 'ACTIVE'
                ? { bg: PDF_COLORS.cyanSoft, border: PDF_COLORS.cyanBorder, text: PDF_COLORS.cyanDark }
                : s.status === 'MISSING_PUNCH_OUT'
                ? { bg: PDF_COLORS.amberSoft, border: PDF_COLORS.amberBorder, text: PDF_COLORS.amber }
                : { bg: PDF_COLORS.redSoft, border: PDF_COLORS.redBorder, text: PDF_COLORS.red };

            return (
              <View
                key={s.id}
                wrap={false}
                style={[reportStyles.registerRow, { backgroundColor: bg }]}
              >
                {/* Record Number */}
                <Text
                  style={[
                    reportStyles.registerCellText,
                    { width: '4%', textAlign: 'center', fontFamily: PDF_FONTS.bold, color: PDF_COLORS.muted },
                  ]}
                >
                  {idx + 1}
                </Text>

                {/* Employee Identity & Department/Designation */}
                <View style={{ width: '17%', paddingRight: 5 }}>
                  <Text style={[reportStyles.registerCellText, { fontFamily: PDF_FONTS.bold }]}>
                    {s.employeeName}
                  </Text>
                  <Text
                    style={{
                      fontFamily: PDF_FONTS.monoBold,
                      fontSize: 7.8,
                      color: PDF_COLORS.cyanDark,
                      marginTop: 1.5,
                    }}
                  >
                    {s.employeeId}
                  </Text>
                  <Text style={reportStyles.registerCellMuted}>
                    {s.department}
                    {s.designation ? ` · ${s.designation}` : ''}
                  </Text>
                </View>

                {/* Check-In Date & Time */}
                <View style={{ width: '9.5%', paddingRight: 4 }}>
                  {s.checkIn ? (
                    <>
                      <Text style={[reportStyles.registerCellText, { fontFamily: PDF_FONTS.bold }]}>
                        {s.checkInTimeDisplay}
                      </Text>
                      <Text style={reportStyles.registerCellMuted}>{s.checkInDateDisplay}</Text>
                    </>
                  ) : (
                    <Text style={reportStyles.registerCellMuted}>-</Text>
                  )}
                </View>

                {/* Check-In Location */}
                <View style={{ width: '21%', paddingRight: 6 }}>
                  {s.checkIn ? (
                    <>
                      <Text style={reportStyles.registerCellText}>
                        {s.checkInLocation.address ||
                          (s.checkInLocation.coordinatesOnly ? 'Coordinates Only' : 'GPS Recorded')}
                      </Text>
                      {s.checkInLocation.coordinates && (
                        s.checkInLocation.mapUrl ? (
                          <Link src={s.checkInLocation.mapUrl} style={reportStyles.registerCellMono}>
                            {s.checkInLocation.coordinates}
                          </Link>
                        ) : (
                          <Text style={[reportStyles.registerCellMono, { textDecoration: 'none', color: PDF_COLORS.muted }]}>
                            {s.checkInLocation.coordinates}
                          </Text>
                        )
                      )}
                    </>
                  ) : (
                    <Text style={reportStyles.registerCellMuted}>-</Text>
                  )}
                </View>

                {/* Check-Out Date & Time or ACTIVE SESSION */}
                <View style={{ width: '10%', paddingRight: 4 }}>
                  {s.checkOut ? (
                    <>
                      <Text style={[reportStyles.registerCellText, { fontFamily: PDF_FONTS.bold }]}>
                        {s.checkOutTimeDisplay}
                      </Text>
                      <Text style={reportStyles.registerCellMuted}>{s.checkOutDateDisplay}</Text>
                    </>
                  ) : s.status === 'ACTIVE' ? (
                    <View>
                      <Text
                        style={{
                          fontFamily: PDF_FONTS.bold,
                          fontSize: 7.8,
                          color: PDF_COLORS.cyanDark,
                        }}
                      >
                        ACTIVE SESSION
                      </Text>
                      <Text
                        style={{
                          fontFamily: PDF_FONTS.bold,
                          fontSize: 7,
                          color: PDF_COLORS.muted,
                          marginTop: 1.5,
                        }}
                      >
                        PUNCH OUT PENDING
                      </Text>
                    </View>
                  ) : (
                    <Text
                      style={{
                        fontFamily: PDF_FONTS.bold,
                        fontSize: 7.8,
                        color: PDF_COLORS.amber,
                      }}
                    >
                      Not Recorded
                    </Text>
                  )}
                </View>

                {/* Check-Out Location */}
                <View style={{ width: '20.5%', paddingRight: 6 }}>
                  {s.checkOut ? (
                    <>
                      <Text style={reportStyles.registerCellText}>
                        {s.checkOutLocation.address ||
                          (s.checkOutLocation.coordinatesOnly ? 'Coordinates Only' : 'GPS Recorded')}
                      </Text>
                      {s.checkOutLocation.coordinates && (
                        s.checkOutLocation.mapUrl ? (
                          <Link src={s.checkOutLocation.mapUrl} style={reportStyles.registerCellMono}>
                            {s.checkOutLocation.coordinates}
                          </Link>
                        ) : (
                          <Text style={[reportStyles.registerCellMono, { textDecoration: 'none', color: PDF_COLORS.muted }]}>
                            {s.checkOutLocation.coordinates}
                          </Text>
                        )
                      )}
                    </>
                  ) : (
                    <Text style={reportStyles.registerCellMuted}>-</Text>
                  )}
                </View>

                {/* Session Duration */}
                <Text
                  style={[
                    reportStyles.registerCellText,
                    {
                      width: '7%',
                      textAlign: 'center',
                      fontFamily: PDF_FONTS.bold,
                      color: s.status === 'ACTIVE' ? PDF_COLORS.cyanDark : PDF_COLORS.navy,
                    },
                  ]}
                >
                  {s.status === 'ACTIVE' ? 'Pending' : s.durationDisplay}
                </Text>

                {/* Status Badge & Sub-Label */}
                <View style={{ width: '11%' }}>
                  <Text
                    style={[
                      reportStyles.statusBadge,
                      {
                        backgroundColor: badgeColors.bg,
                        borderColor: badgeColors.border,
                        color: badgeColors.text,
                      },
                    ]}
                  >
                    {s.status === 'ACTIVE' ? 'ACTIVE SESSION' : s.statusLabel}
                  </Text>
                  {s.status === 'ACTIVE' ? (
                    <Text style={[reportStyles.registerCellMuted, { fontFamily: PDF_FONTS.bold }]}>
                      PUNCH OUT PENDING
                    </Text>
                  ) : s.statusSubLabel ? (
                    <Text style={reportStyles.registerCellMuted}>{s.statusSubLabel}</Text>
                  ) : null}
                  {s.auditFlags.length > 0 && (
                    <Text
                      style={{
                        fontSize: 7.2,
                        fontFamily: PDF_FONTS.bold,
                        color: PDF_COLORS.red,
                        marginTop: 2,
                      }}
                    >
                      SYSTEM FLAG
                    </Text>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
};
