import { pdf, renderToBuffer } from '@react-pdf/renderer';
import {
  AttendanceReportData,
  AttendanceReportExportMode,
} from '../types/attendanceReport.types';
import {
  transformToAttendanceReportData,
  TransformAttendanceReportOptions,
} from '../data/reportTransformers';
import { validateAttendanceReportData } from '../data/reportValidation';
import { buildAttendanceDocumentElement } from '../documents/AttendanceExecutiveReport';

export function buildAttendancePdfFilename(
  startDateStr: string,
  endDateStr: string,
  mode: AttendanceReportExportMode = 'executive'
): string {
  const prefix = mode === 'register_only' ? 'APEC_Attendance_Register' : 'APEC_Attendance_Report';
  if (!endDateStr || startDateStr === endDateStr) {
    return `${prefix}_${startDateStr}.pdf`;
  }
  return `${prefix}_${startDateStr}_to_${endDateStr}.pdf`;
}

async function resolveBrowserLogoDataUri(): Promise<string | undefined> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return undefined;
  }
  try {
    const res = await fetch('/logo.jpeg');
    if (!res.ok) return undefined;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new Error('Failed to encode logo data URI'));
        }
      };
      reader.onerror = () => reject(reader.error || new Error('Logo FileReader error'));
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

export function prepareValidatedAttendanceReportData(
  options: TransformAttendanceReportOptions
): AttendanceReportData {
  const data = transformToAttendanceReportData(options);
  const validation = validateAttendanceReportData(data);
  if (!validation.valid) {
    throw new Error(`Report reconciliation failed: ${validation.errors.join(' | ')}`);
  }
  return data;
}

export async function generateAttendancePdfBlob(
  data: AttendanceReportData,
  mode: AttendanceReportExportMode = 'executive'
): Promise<Blob> {
  const doc = buildAttendanceDocumentElement(data, mode);
  return await pdf(doc).toBlob();
}

export async function renderAttendancePdfToBuffer(
  data: AttendanceReportData,
  mode: AttendanceReportExportMode = 'executive'
): Promise<Buffer> {
  const doc = buildAttendanceDocumentElement(data, mode);
  return await renderToBuffer(doc);
}

export interface DownloadAttendancePdfOptions extends TransformAttendanceReportOptions {
  mode?: AttendanceReportExportMode;
}

export async function downloadAttendancePdf({
  mode = 'executive',
  logoSrc,
  ...transformOptions
}: DownloadAttendancePdfOptions): Promise<{
  filename: string;
  data: AttendanceReportData;
  byteSize: number;
}> {
  const resolvedLogoSrc = logoSrc || (await resolveBrowserLogoDataUri());
  const data = prepareValidatedAttendanceReportData({
    ...transformOptions,
    logoSrc: resolvedLogoSrc,
  });

  const blob = await generateAttendancePdfBlob(data, mode);
  const filename = buildAttendancePdfFilename(
    data.metadata.startDateStr,
    data.metadata.endDateStr,
    mode
  );

  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);

  return {
    filename,
    data,
    byteSize: blob.size,
  };
}
