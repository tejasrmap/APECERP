import React from 'react';
import { Text, View } from '@react-pdf/renderer';
import { AttendanceReportData } from '../types/attendanceReport.types';
import { reportStyles } from '../styles/reportStyles';
import { KPISection } from './KPISection';

interface ExecutiveSummarySectionProps {
  data: AttendanceReportData;
}

export const ExecutiveSummarySection: React.FC<ExecutiveSummarySectionProps> = ({ data }) => {
  const { metadata, summary, analytics, managementSummary, keyObservations } = data;
  const { appliedFilters } = metadata;

  return (
    <View>
      {/* Scope Bar */}
      <View style={reportStyles.scopeBox} wrap={false}>
        <View style={reportStyles.scopeCell}>
          <Text style={reportStyles.scopeLabel}>Reporting Period</Text>
          <Text style={reportStyles.scopeValue}>{metadata.reportingPeriodLabel}</Text>
        </View>
        <View style={reportStyles.scopeCell}>
          <Text style={reportStyles.scopeLabel}>Employee Scope</Text>
          <Text style={reportStyles.scopeValue}>{appliedFilters.employeeFilterLabel}</Text>
        </View>
        <View style={reportStyles.scopeCell}>
          <Text style={reportStyles.scopeLabel}>Departments / Sites</Text>
          <Text style={reportStyles.scopeValue}>
            {appliedFilters.departmentFilterLabel || 'All'} ({analytics.sites.length} site
            {analytics.sites.length === 1 ? '' : 's'})
          </Text>
        </View>
        <View style={[reportStyles.scopeCell, { paddingRight: 0 }]}>
          <Text style={reportStyles.scopeLabel}>Search / Records</Text>
          <Text style={reportStyles.scopeValue}>
            {appliedFilters.searchTerm ? `"${appliedFilters.searchTerm}" · ` : ''}
            {summary.totalRecords} record(s)
          </Text>
        </View>
      </View>

      {/* Section Title */}
      <View style={reportStyles.sectionHeaderRow}>
        <Text style={reportStyles.sectionHeadingText}>EXECUTIVE SUMMARY</Text>
        <Text style={reportStyles.sectionRightMeta}>Reconciled with Attendance Register &amp; CSV</Text>
      </View>

      {/* KPI Grid */}
      <KPISection data={data} />

      {/* Management Summary Narrative */}
      <View style={reportStyles.narrativeCard} wrap={false}>
        <Text style={reportStyles.narrativeText}>
          <Text style={reportStyles.bold}>Management Summary: </Text>
          {managementSummary}
        </Text>
      </View>

      {/* Key Factual Observations OR Empty State */}
      {summary.totalRecords === 0 ? (
        <View style={reportStyles.emptyCard} wrap={false}>
          <Text style={reportStyles.emptyTitle}>No attendance records found for this reporting period.</Text>
          <Text style={reportStyles.emptySub}>
            Reporting Period: {metadata.reportingPeriodLabel} · Employee Filter:{' '}
            {appliedFilters.employeeFilterLabel}
            {appliedFilters.searchTerm ? ` · Search: "${appliedFilters.searchTerm}"` : ''}
            {'\n'}Generated on {metadata.generatedAtDisplay} ({metadata.timezoneLabel})
          </Text>
        </View>
      ) : (
        <View style={reportStyles.observationsCard} wrap={false}>
          <Text style={reportStyles.cardSubTitle}>Key Factual Observations</Text>
          {keyObservations.map((obs, index) => (
            <View key={index} style={reportStyles.bulletRow}>
              <Text style={reportStyles.bulletDot}>•</Text>
              <Text style={reportStyles.bulletText}>{obs}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
};
