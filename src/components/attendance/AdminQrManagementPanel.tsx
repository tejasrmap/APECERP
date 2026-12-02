import React, { useState, useEffect, useCallback } from 'react';
import QRCode from 'qrcode';
import {
  collection,
  onSnapshot,
  orderBy,
  query,
  limit,
} from 'firebase/firestore';
import {
  QrCode,
  Plus,
  RefreshCw,
  Power,
  ShieldOff,
  Loader2,
  MapPin,
  Clock,
  CheckCircle2,
  X,
} from 'lucide-react';
import { db } from '../../firebase';
import { QrLocationConfig } from '../../types/attendance';
import {
  requestDynamicQrToken,
  revokeQrToken,
  saveQrLocation,
  toggleQrLocationActive,
} from '../../services/qrAttendanceService';

interface AdminQrManagementPanelProps {
  projectsList: any[];
  teamList: any[];
  adminEmail: string;
}

export default function AdminQrManagementPanel({
  projectsList,
  adminEmail,
}: AdminQrManagementPanelProps) {
  const [locations, setLocations] = useState<QrLocationConfig[]>([]);
  const [scanLogs, setScanLogs] = useState<any[]>([]);
  const [selectedLocation, setSelectedLocation] = useState<QrLocationConfig | null>(null);

  // Live rotating QR state
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [activeTokenId, setActiveTokenId] = useState<string>('');
  const [expiresAtSec, setExpiresAtSec] = useState<number>(0);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [qrError, setQrError] = useState<string | null>(null);
  const [isIssuingQr, setIsIssuingQr] = useState(false);

  // Create/Edit location modal
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [locName, setLocName] = useState('');
  const [siteName, setSiteName] = useState('');
  const [projectId, setProjectId] = useState('');
  const [deptsText, setDeptsText] = useState('');
  const [empIdsText, setEmpIdsText] = useState('');
  const [allowedActions, setAllowedActions] = useState<'BOTH' | 'punch_in' | 'punch_out'>('BOTH');
  const [ttlSec, setTtlSec] = useState(45);
  const [requireFace, setRequireFace] = useState(true);
  const [isSavingLoc, setIsSavingLoc] = useState(false);

  useEffect(() => {
    if (!db) return;
    const unsubLoc = onSnapshot(collection(db, 'attendance_qr_locations'), (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as QrLocationConfig));
      setLocations(list);
    });
    const unsubScans = onSnapshot(
      query(collection(db, 'attendance_qr_scans'), orderBy('scannedAtIso', 'desc'), limit(30)),
      (snap) => {
        setScanLogs(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      () => {}
    );
    return () => {
      unsubLoc();
      unsubScans();
    };
  }, []);

  const issueAndRenderQr = useCallback(async (loc: QrLocationConfig) => {
    setIsIssuingQr(true);
    setQrError(null);
    try {
      const res = await requestDynamicQrToken({
        locationId: loc.id,
        action: loc.allowedActions,
        ttlSeconds: loc.tokenLifetimeSeconds || 45,
      });
      if (!res.ok || !res.qrPayloadString) {
        setQrError(res.error || 'Could not issue server-signed QR token.');
        setQrDataUrl('');
        return;
      }
      const dataUrl = await QRCode.toDataURL(res.qrPayloadString, {
        width: 280,
        margin: 2,
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      setQrDataUrl(dataUrl);
      setActiveTokenId(res.tokenId || '');
      setExpiresAtSec(res.expiresAtSec || Math.floor(Date.now() / 1000) + 45);
    } finally {
      setIsIssuingQr(false);
    }
  }, []);

  // Countdown + auto-rotation strictly while a QR kiosk display location is open
  useEffect(() => {
    if (!selectedLocation || !selectedLocation.isActive) return;
    issueAndRenderQr(selectedLocation);
  }, [selectedLocation, issueAndRenderQr]);

  useEffect(() => {
    if (!selectedLocation || !expiresAtSec) return;
    const interval = setInterval(() => {
      const rem = Math.max(0, expiresAtSec - Math.floor(Date.now() / 1000));
      setSecondsLeft(rem);
      if (rem <= 3 && !isIssuingQr && selectedLocation.isActive) {
        issueAndRenderQr(selectedLocation);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [selectedLocation, expiresAtSec, isIssuingQr, issueAndRenderQr]);

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locName.trim() || !siteName.trim()) return;
    setIsSavingLoc(true);
    try {
      const res = await saveQrLocation({
        locationName: locName,
        siteName,
        projectId: projectId || null,
        allowedDepartments: deptsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        allowedEmployeeIds: empIdsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        allowedActions,
        tokenLifetimeSeconds: ttlSec,
        requireFaceVerification: requireFace,
        isActive: true,
        createdBy: adminEmail,
      });
      if (res.ok) {
        setShowCreateForm(false);
        setLocName('');
        setSiteName('');
        setProjectId('');
        setDeptsText('');
        setEmpIdsText('');
      } else {
        alert(res.error || 'Failed to create QR location.');
      }
    } finally {
      setIsSavingLoc(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-2xl border border-white/10 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div>
            <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-100 flex items-center gap-2">
              <QrCode className="w-4 h-4 text-cyan-400" />
              Admin QR Attendance Locations
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Issue dynamic server-signed rotating QR tokens (30–60s lifetime) by office or substation site
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreateForm(!showCreateForm)}
            className="px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add QR Location
          </button>
        </div>

        {showCreateForm && (
          <form onSubmit={handleSaveLocation} className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Location Name *</label>
                <input
                  required
                  value={locName}
                  onChange={(e) => setLocName(e.target.value)}
                  placeholder="e.g., Vijayawada HQ Gate A"
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Site / Office *</label>
                <input
                  required
                  value={siteName}
                  onChange={(e) => setSiteName(e.target.value)}
                  placeholder="e.g., Head Office / Hubli Substation"
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Link Project (Optional)</label>
                <select
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                >
                  <option value="">All Projects / HQ</option>
                  {projectsList.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Allowed Actions</label>
                <select
                  value={allowedActions}
                  onChange={(e) => setAllowedActions(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                >
                  <option value="BOTH">Punch In &amp; Punch Out</option>
                  <option value="punch_in">Punch In Only</option>
                  <option value="punch_out">Punch Out Only</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Authorized Departments (comma-separated, blank = all)</label>
                <input
                  value={deptsText}
                  onChange={(e) => setDeptsText(e.target.value)}
                  placeholder="Operations, Commissioning"
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Authorized Employee IDs (comma-separated, blank = all)</label>
                <input
                  value={empIdsText}
                  onChange={(e) => setEmpIdsText(e.target.value)}
                  placeholder="APEC-1002, APEC-1005"
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-4 text-xs text-slate-300">
                <label className="flex items-center gap-1.5">
                  <span>Rotation (sec):</span>
                  <input
                    type="number"
                    min={30}
                    max={60}
                    value={ttlSec}
                    onChange={(e) => setTtlSec(Number(e.target.value))}
                    className="w-16 px-2 py-1 rounded bg-slate-900 border border-slate-700 font-mono"
                  />
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requireFace}
                    onChange={(e) => setRequireFace(e.target.checked)}
                  />
                  <span>Require Face + Liveness</span>
                </label>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingLoc}
                  className="px-4 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  {isSavingLoc ? 'Saving...' : 'Save QR Location'}
                </button>
              </div>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 space-y-2.5">
            {locations.length === 0 ? (
              <div className="p-8 text-center border border-dashed border-slate-800 rounded-xl text-xs text-slate-500">
                No QR attendance locations configured yet. Click &quot;Add QR Location&quot; to create one.
              </div>
            ) : (
              locations.map((loc) => (
                <div
                  key={loc.id}
                  className={`p-3.5 rounded-xl border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    selectedLocation?.id === loc.id
                      ? 'bg-cyan-950/20 border-cyan-500/40'
                      : 'bg-slate-950/60 border-slate-800'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-100">{loc.locationName}</span>
                      <span
                        className={`text-[9.5px] font-bold px-2 py-0.5 rounded border ${
                          loc.isActive
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-slate-800 text-slate-400 border-slate-700'
                        }`}
                      >
                        {loc.isActive ? 'ACTIVE' : 'INACTIVE'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
                      <MapPin className="w-3 h-3 text-cyan-400" />
                      {loc.siteName} • {loc.tokenLifetimeSeconds}s Rotation • {loc.allowedActions}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedLocation(loc)}
                      disabled={!loc.isActive}
                      className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 text-[11px] font-bold cursor-pointer disabled:opacity-40"
                    >
                      Display Live QR
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleQrLocationActive(loc.id, !loc.isActive)}
                      className="p-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                      title={loc.isActive ? 'Deactivate location' : 'Activate location'}
                    >
                      <Power className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Dynamic Rotating QR Kiosk Preview */}
          <div className="lg:col-span-5 p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col items-center justify-center text-center space-y-3 min-h-[290px]">
            {selectedLocation ? (
              <>
                <div className="flex items-center justify-between w-full text-xs border-b border-slate-800 pb-2">
                  <span className="font-bold text-slate-100">{selectedLocation.locationName}</span>
                  <button
                    type="button"
                    onClick={() => setSelectedLocation(null)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {qrError ? (
                  <div className="p-3 rounded-lg bg-rose-950/30 border border-rose-500/40 text-[11px] text-rose-200 space-y-2">
                    <p>{qrError}</p>
                    <p className="text-[10px] text-rose-300/75">
                      Ensure `QR_SIGNING_SECRET` &amp; `FIREBASE_SERVICE_ACCOUNT_JSON` are set in Vercel environment variables.
                    </p>
                  </div>
                ) : qrDataUrl ? (
                  <div className="p-3 bg-white rounded-xl shadow-lg">
                    <img src={qrDataUrl} alt="Rotating Site QR" className="w-48 h-48" />
                  </div>
                ) : (
                  <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
                )}

                <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
                  <span className="flex items-center gap-1 text-cyan-300">
                    <Clock className="w-3.5 h-3.5" />
                    Rotates in {secondsLeft}s
                  </span>
                  {activeTokenId && (
                    <span className="truncate max-w-[130px]">{activeTokenId}</span>
                  )}
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => issueAndRenderQr(selectedLocation)}
                    disabled={isIssuingQr}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Regenerate Now
                  </button>
                  {activeTokenId && (
                    <button
                      type="button"
                      onClick={() => revokeQrToken(activeTokenId, adminEmail).then(() => issueAndRenderQr(selectedLocation))}
                      className="px-3 py-1.5 rounded-lg bg-rose-950/40 border border-rose-500/35 text-xs text-rose-300 flex items-center gap-1 cursor-pointer"
                    >
                      <ShieldOff className="w-3.5 h-3.5" />
                      Revoke &amp; Rotate
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-500">
                Select an active location to render its rotating server-signed dynamic QR display.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Scan History Table */}
      <div className="glass-card rounded-2xl border border-white/10 p-5 space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          Recent QR Scan Verification Log ({scanLogs.length})
        </h4>
        {scanLogs.length === 0 ? (
          <p className="text-xs text-slate-500">No verified QR scans recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-[10px] uppercase font-mono text-slate-400">
                  <th className="py-2 pr-3">Employee</th>
                  <th className="py-2 px-2">Location / Site</th>
                  <th className="py-2 px-2">Action</th>
                  <th className="py-2 px-2">Token ID</th>
                  <th className="py-2 pl-2">Scanned Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {scanLogs.map((s) => (
                  <tr key={s.id} className="text-slate-200">
                    <td className="py-2 pr-3 font-mono">{s.employeeId || s.employeeEmail}</td>
                    <td className="py-2 px-2">{s.locationName} ({s.siteName})</td>
                    <td className="py-2 px-2 uppercase text-cyan-300 font-bold">{s.action}</td>
                    <td className="py-2 px-2 font-mono text-[10.5px] text-slate-400">{s.tokenId}</td>
                    <td className="py-2 pl-2 font-mono text-[10.5px]">
                      {s.scannedAtIso ? new Date(s.scannedAtIso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
