import { StyleSheet } from '@react-pdf/renderer';
import { PDF_COLORS } from './colors';
import { PDF_FONTS } from './typography';

export const reportStyles = StyleSheet.create({
  portraitPage: {
    backgroundColor: PDF_COLORS.white,
    color: PDF_COLORS.ink,
    fontFamily: PDF_FONTS.regular,
    fontSize: 9.5,
    paddingTop: 32,
    paddingBottom: 46,
    paddingHorizontal: 32,
  },
  landscapePage: {
    backgroundColor: PDF_COLORS.white,
    color: PDF_COLORS.ink,
    fontFamily: PDF_FONTS.regular,
    fontSize: 9,
    paddingTop: 28,
    paddingBottom: 44,
    paddingHorizontal: 28,
  },

  // Header
  headerContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 2,
    borderBottomColor: PDF_COLORS.navy,
    paddingBottom: 10,
    marginBottom: 12,
  },
  headerBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '63%',
    paddingRight: 10,
  },
  logoBox: {
    width: 44,
    height: 44,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: PDF_COLORS.border,
    backgroundColor: PDF_COLORS.white,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 2,
    marginRight: 10,
  },
  logoImg: {
    width: 38,
    height: 38,
    objectFit: 'contain',
  },
  companyOverline: {
    fontFamily: PDF_FONTS.bold,
    fontSize: 8.2,
    letterSpacing: 0.9,
    color: PDF_COLORS.cyan,
    marginBottom: 2,
  },
  mainTitle: {
    fontFamily: PDF_FONTS.bold,
    fontSize: 16.5,
    color: PDF_COLORS.navy,
    lineHeight: 1.15,
  },
  subtitle: {
    fontSize: 9,
    color: PDF_COLORS.muted,
    marginTop: 2,
  },
  headerMetaCol: {
    alignItems: 'flex-end',
    width: '36%',
  },
  classificationBadge: {
    borderWidth: 1,
    borderColor: PDF_COLORS.red,
    backgroundColor: PDF_COLORS.redSoft,
    color: PDF_COLORS.red,
    fontFamily: PDF_FONTS.bold,
    fontSize: 7.5,
    letterSpacing: 0.7,
    paddingVertical: 2.5,
    paddingHorizontal: 7,
    borderRadius: 3,
    marginBottom: 4,
  },
  headerMetaLine: {
    fontSize: 8.2,
    color: PDF_COLORS.textSecondary,
    textAlign: 'right',
    lineHeight: 1.38,
  },
  bold: {
    fontFamily: PDF_FONTS.bold,
  },

  // Compact Banner Header for Analytics / Audit pages
  compactHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1.5,
    borderBottomColor: PDF_COLORS.navy,
    paddingBottom: 6,
    marginBottom: 12,
  },
  compactHeaderTitle: {
    fontFamily: PDF_FONTS.bold,
    fontSize: 11,
    color: PDF_COLORS.navy,
  },
  compactHeaderMeta: {
    fontSize: 8,
    color: PDF_COLORS.muted,
  },

  // Scope Grid
  scopeBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: PDF_COLORS.surface,
    borderWidth: 1,
    borderColor: PDF_COLORS.border,
    borderRadius: 5,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 14,
  },
  scopeCell: {
    flex: 1,
    paddingRight: 8,
  },
  scopeLabel: {
    fontFamily: PDF_FONTS.bold,
    fontSize: 7.2,
    color: PDF_COLORS.subtle,
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  scopeValue: {
    fontFamily: PDF_FONTS.bold,
    fontSize: 8.8,
    color: PDF_COLORS.ink,
  },

  // Section Heading
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    borderLeftWidth: 3.5,
    borderLeftColor: PDF_COLORS.cyan,
    borderBottomWidth: 1,
    borderBottomColor: PDF_COLORS.borderLight,
    paddingLeft: 8,
    paddingBottom: 4,
    marginBottom: 10,
  },
  sectionHeadingText: {
    fontFamily: PDF_FONTS.bold,
    fontSize: 13.5,
    color: PDF_COLORS.navy,
    letterSpacing: 0.4,
  },
  sectionRightMeta: {
    fontSize: 8.2,
    color: PDF_COLORS.muted,
  },

  // KPI Grid (2 rows x 3 cols)
  kpiRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  kpiCard: {
    width: '32%',
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 9,
    paddingHorizontal: 11,
  },
  kpiLabel: {
    fontFamily: PDF_FONTS.bold,
    fontSize: 7.8,
    color: PDF_COLORS.muted,
    textTransform: 'uppercase',
  },
  kpiValue: {
    fontFamily: PDF_FONTS.bold,
    fontSize: 21,
    marginTop: 3,
    marginBottom: 3,
    lineHeight: 1.05,
  },
  kpiSub: {
    fontSize: 8,
    color: PDF_COLORS.muted,
  },

  // Management Summary & Observations
  narrativeCard: {
    backgroundColor: PDF_COLORS.skySoft,
    borderWidth: 1,
    borderColor: PDF_COLORS.skyBorder,
    borderLeftWidth: 3.5,
    borderLeftColor: PDF_COLORS.navy,
    borderRadius: 5,
    paddingVertical: 9,
    paddingHorizontal: 11,
    marginTop: 4,
    marginBottom: 12,
  },
  narrativeText: {
    fontSize: 9.8,
    color: PDF_COLORS.ink,
    lineHeight: 1.45,
  },
  observationsCard: {
    borderWidth: 1,
    borderColor: PDF_COLORS.border,
    borderRadius: 5,
    paddingVertical: 9,
    paddingHorizontal: 12,
    backgroundColor: PDF_COLORS.white,
  },
  cardSubTitle: {
    fontFamily: PDF_FONTS.bold,
    fontSize: 9.5,
    color: PDF_COLORS.navy,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 3.5,
  },
  bulletDot: {
    fontFamily: PDF_FONTS.bold,
    fontSize: 9.5,
    color: PDF_COLORS.cyan,
    width: 12,
  },
  bulletText: {
    flex: 1,
    fontSize: 9.3,
    color: PDF_COLORS.textSecondary,
    lineHeight: 1.38,
  },

  // Empty State
  emptyCard: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: PDF_COLORS.subtle,
    borderRadius: 6,
    paddingVertical: 22,
    paddingHorizontal: 18,
    backgroundColor: PDF_COLORS.surface,
    alignItems: 'center',
    marginTop: 6,
  },
  emptyTitle: {
    fontFamily: PDF_FONTS.bold,
    fontSize: 12,
    color: PDF_COLORS.navy,
    marginBottom: 5,
  },
  emptySub: {
    fontSize: 9.5,
    color: PDF_COLORS.muted,
    textAlign: 'center',
    lineHeight: 1.4,
  },

  // Analytics Tables & Cards
  panelBox: {
    borderWidth: 1,
    borderColor: PDF_COLORS.border,
    borderRadius: 5,
    marginBottom: 11,
    overflow: 'hidden',
  },
  panelHeader: {
    backgroundColor: PDF_COLORS.surfaceAlt,
    borderBottomWidth: 1,
    borderBottomColor: PDF_COLORS.border,
    paddingVertical: 5.5,
    paddingHorizontal: 10,
  },
  panelHeaderTitle: {
    fontFamily: PDF_FONTS.bold,
    fontSize: 9.2,
    color: PDF_COLORS.navy,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  analyticsTableHead: {
    flexDirection: 'row',
    backgroundColor: PDF_COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: PDF_COLORS.border,
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  analyticsTableRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: PDF_COLORS.borderLight,
    paddingVertical: 5,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  analyticsTh: {
    fontFamily: PDF_FONTS.bold,
    fontSize: 8.2,
    color: PDF_COLORS.textSecondary,
  },
  analyticsTd: {
    fontSize: 8.6,
    color: PDF_COLORS.ink,
  },

  // Register Table (Landscape A4)
  registerHeadRow: {
    flexDirection: 'row',
    backgroundColor: PDF_COLORS.navy,
    paddingVertical: 6.5,
    paddingHorizontal: 5,
    alignItems: 'center',
  },
  registerTh: {
    fontFamily: PDF_FONTS.bold,
    fontSize: 7.8,
    color: PDF_COLORS.white,
    textTransform: 'uppercase',
  },
  registerRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: PDF_COLORS.border,
    paddingVertical: 5.5,
    paddingHorizontal: 5,
    alignItems: 'flex-start',
  },
  registerCellText: {
    fontSize: 8.4,
    color: PDF_COLORS.ink,
    lineHeight: 1.32,
  },
  registerCellMuted: {
    fontSize: 7.5,
    color: PDF_COLORS.muted,
    lineHeight: 1.28,
    marginTop: 1.5,
  },
  registerCellMono: {
    fontFamily: PDF_FONTS.mono,
    fontSize: 7.4,
    color: PDF_COLORS.sky,
    marginTop: 2,
    textDecoration: 'underline',
  },
  statusBadge: {
    borderWidth: 1,
    borderRadius: 3,
    paddingVertical: 2,
    paddingHorizontal: 4,
    fontFamily: PDF_FONTS.bold,
    fontSize: 7.2,
    alignSelf: 'flex-start',
  },

  // Fixed Page Footer (Portrait & Landscape)
  footer: {
    position: 'absolute',
    left: 28,
    right: 28,
    bottom: 16,
    borderTopWidth: 1,
    borderTopColor: PDF_COLORS.border,
    paddingTop: 6,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  footerText: {
    fontSize: 7.8,
    color: PDF_COLORS.subtle,
  },
  footerPageText: {
    fontFamily: PDF_FONTS.bold,
    fontSize: 8,
    color: PDF_COLORS.navy,
  },
});
