import React, { useState, useEffect } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Phone,
  Mail,
  Briefcase,
  Calendar,
  Award,
  Shield,
  User,
  HeartPulse,
  MapPin,
  Loader2,
  AlertTriangle,
  Lock,
  RefreshCw,
  Activity,
  Edit,
  X,
  Check,
  Save,
  CheckCircle2,
  Eye,
  EyeOff
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { auth, db } from '../firebase';
import { collection, query, where, getDocs, getDoc, doc, limit, updateDoc, addDoc, Timestamp } from 'firebase/firestore';
import { maskSensitiveValue } from '../utils/firestoreQueryScope';
import { normalizeEmployeePhoneStorage } from '../services/teamSyncService';

export default function MyProfile() {
  const { userProfile: ctxProfile } = useOutletContext<any>();

  const [profile, setProfile] = useState<any>(ctxProfile || null);
  const [loading, setLoading] = useState(!ctxProfile);
  const [error, setError] = useState<string | null>(null);
  const [showSecureRegistration, setShowSecureRegistration] = useState(false);
  const [showBankAccount, setShowBankAccount] = useState(false);

  // Hydrate immediately from context if available, and fetch full team HR details whenever
  // the context profile is partial (cached session or synthesized fallback).
  useEffect(() => {
    const hasFullHrDetails = Boolean(
      ctxProfile &&
        !ctxProfile.isSynthesizedFallback &&
        ('pan' in ctxProfile || 'aadharNumber' in ctxProfile || 'fatherName' in ctxProfile)
    );
    if (ctxProfile) {
      setProfile(ctxProfile);
      setLoading(false);
    }
    if (hasFullHrDetails) {
      return;
    }

    const fetchOwnProfile = async () => {
      if (!ctxProfile) setLoading(true);
      setError(null);

      if (!db || !auth?.currentUser) {
        setError('not-configured');
        setLoading(false);
        return;
      }

      const user = auth.currentUser;
      const userEmail = user.email ? user.email.toLowerCase() : '';
      const userPhone = user.phoneNumber || '';
      
      let cleanPhone = '';
      const isVirtual = userEmail.endsWith('@apec-erp.local');
      if (isVirtual) {
        cleanPhone = userEmail.split('@')[0];
      } else {
        cleanPhone = userPhone.replace(/[\s+-]/g, '');
      }

      const phoneCandidates = [
        userPhone,
        '+' + cleanPhone,
        cleanPhone,
        cleanPhone.slice(-10),
      ].filter(Boolean);

      try {
        // 1. Authoritative O(1) lookup via user_access/{uid} -> team/{teamDocId}
        let teamDocId = '';
        let accessEmail = userEmail;
        try {
          const accessSnap = await getDoc(doc(db, 'user_access', user.uid));
          if (accessSnap.exists()) {
            const aData = accessSnap.data() || {};
            teamDocId = String(aData.teamDocId || '');
            if (aData.employeeEmail) accessEmail = String(aData.employeeEmail).toLowerCase();
          }
        } catch { /* fallback below */ }

        if (teamDocId) {
          const directSnap = await getDoc(doc(db, 'team', teamDocId));
          if (directSnap.exists()) {
            setProfile({ id: directSnap.id, ...directSnap.data() });
            setLoading(false);
            return;
          }
        }

        // 2. Direct UID document lookup on team/{uid}
        const uidSnap = await getDoc(doc(db, 'team', user.uid));
        if (uidSnap.exists()) {
          setProfile({ id: uidSnap.id, ...uidSnap.data() });
          setLoading(false);
          return;
        }

        // 3. Scoped corporate email query
        if (accessEmail && !accessEmail.endsWith('@apec-erp.local')) {
          const q = query(collection(db, 'team'), where('email', '==', accessEmail), limit(1));
          const snap = await getDocs(q);
          if (!snap.empty) {
            setProfile({ id: snap.docs[0].id, ...snap.docs[0].data() });
            setLoading(false);
            return;
          }
        }

        // 4. Scoped phone lookup ONLY when authorized
        for (const candidate of phoneCandidates) {
          try {
            const q = query(collection(db, 'team'), where('phone', '==', candidate), limit(1));
            const snap = await getDocs(q);
            if (!snap.empty) {
              setProfile({ id: snap.docs[0].id, ...snap.docs[0].data() });
              setLoading(false);
              return;
            }
          } catch (_) { /* try next format */ }
        }

        // Nothing found (never fall back to unscoped full-collection `team` scan)
        setError('not-found');
      } catch (err: any) {
        console.error('MyProfile fetch error:', err);
        if (err?.code === 'permission-denied') {
          setError('permission-denied');
        } else {
          setError('unknown');
        }
      } finally {
        setLoading(false);
      }
    };

    fetchOwnProfile();
  }, [ctxProfile]);

  // Update profile when context eventually loads
  useEffect(() => {
    if (ctxProfile && !profile) {
      setProfile(ctxProfile);
      setLoading(false);
    }
  }, [ctxProfile]);

  // Edit Profile States
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editPhone, setEditPhone] = useState('');
  const [editEmergencyName, setEditEmergencyName] = useState('');
  const [editEmergencyPhone, setEditEmergencyPhone] = useState('');
  const [editBloodGroup, setEditBloodGroup] = useState('');
  const [editPresentAddress, setEditPresentAddress] = useState('');
  const [editMedicalConditions, setEditMedicalConditions] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const handleOpenEdit = () => {
    if (!profile) return;
    setEditPhone(profile.phone || '');
    setEditEmergencyName(profile.emergencyName || '');
    setEditEmergencyPhone(profile.emergencyPhone || '');
    setEditBloodGroup(profile.bloodGroup || '');
    setEditPresentAddress(profile.presentAddress || '');
    setEditMedicalConditions(profile.medicalConditions || '');
    setIsEditModalOpen(true);
    setSaveSuccess(false);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.id) return;

    const cleanPhone = editPhone.replace(/[\s+-]/g, '');
    if (cleanPhone.length < 10) {
      alert('Please enter a valid phone number with at least 10 digits.');
      return;
    }
    if (editEmergencyPhone.trim()) {
      const cleanEmerg = editEmergencyPhone.replace(/[\s+-]/g, '');
      if (cleanEmerg.length < 10) {
        alert('Please enter a valid emergency contact phone number with at least 10 digits.');
        return;
      }
    }

    setIsSavingProfile(true);
    try {
      const updatedFields: any = {
        phone: normalizeEmployeePhoneStorage(editPhone) || editPhone.trim(),
        emergencyName: editEmergencyName.trim(),
        emergencyPhone: editEmergencyPhone.trim(),
        bloodGroup: editBloodGroup.trim(),
        presentAddress: editPresentAddress.trim(),
        medicalConditions: editMedicalConditions.trim(),
        lastUpdated: Timestamp.fromDate(new Date())
      };

      if (db) {
        await updateDoc(doc(db, 'team', profile.id), updatedFields);
        await addDoc(collection(db, 'activities'), {
          title: 'Profile Updated',
          desc: `${profile.name} (${profile.employeeId || 'Staff'}) updated their personal contact and medical details.`,
          type: 'settings',
          timestamp: Timestamp.fromDate(new Date())
        });
      }

      setProfile((prev: any) => ({
        ...prev,
        ...updatedFields
      }));

      setSaveSuccess(true);
      setTimeout(() => {
        setIsEditModalOpen(false);
        setSaveSuccess(false);
      }, 800);
    } catch (err) {
      console.error('Error saving profile:', err);
      alert('Failed to save profile changes. Please try again.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  // ── Loading state ──
  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-6 text-center max-w-md mx-auto p-8 bg-slate-900/40 border border-slate-800 rounded-2xl shadow-xl">
        <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
        <div>
          <h4 className="text-sm font-bold text-slate-100 uppercase tracking-wider">Loading Profile</h4>
          <p className="text-xs text-slate-400 mt-2 leading-relaxed">
            Retrieving your records from the APEC database...
          </p>
        </div>
      </div>
    );
  }

  // ── Firestore permission denied ──
  if (error === 'permission-denied') {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-4 text-center max-w-lg mx-auto p-8 bg-amber-950/10 border border-amber-500/20 rounded-2xl shadow-xl">
        <AlertTriangle className="w-10 h-10 text-amber-500" />
        <h4 className="text-sm font-bold text-slate-100 uppercase tracking-wider">Firestore Access Restricted</h4>
        <p className="text-xs text-slate-400 leading-relaxed">
          Your profile data is in the database but Firestore security rules are preventing access.
          Please ask your administrator to update the Firebase Console rules to:
        </p>
        <pre className="text-left text-[10px] bg-slate-950 border border-slate-800 rounded-xl p-4 w-full font-mono text-cyan-400 select-all leading-relaxed overflow-x-auto">
{`rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if request.auth != null;
    }
  }
}`}
        </pre>
        <button
          onClick={() => { setError(null); setLoading(true); window.location.reload(); }}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-cyan-950/30 border border-cyan-500/20 text-cyan-400 text-xs font-bold hover:bg-cyan-950/50 transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Retry After Updating Rules
        </button>
      </div>
    );
  }

  // ── Not found in team collection ──
  if (error === 'not-found' || (!loading && !profile)) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-4 text-center max-w-md mx-auto p-6 bg-slate-900/40 border border-slate-800 rounded-2xl">
        <User className="w-10 h-10 text-slate-500" />
        <h4 className="text-sm font-bold text-slate-100 uppercase tracking-wider">Profile Not Found</h4>
        <p className="text-xs text-slate-400 leading-relaxed">
          Your phone number is not linked to any team record. Please contact the administrator to add your profile in Team Control.
        </p>
      </div>
    );
  }

  const avatarGradients: Record<string, string> = {
    cyan: 'from-cyan-500/20 to-cyan-500/5 text-cyan-400 border-cyan-500/25',
    blue: 'from-blue-500/20 to-blue-500/5 text-blue-400 border-blue-500/25',
    red: 'from-rose-500/20 to-rose-500/5 text-rose-400 border-rose-500/25',
    gold: 'from-amber-500/20 to-amber-500/5 text-amber-400 border-amber-500/25'
  };
  const avatarClass = avatarGradients[profile.avatar || 'cyan'] || avatarGradients.cyan;

  return (
    <div className="space-y-8 pb-12 animate-fade-in">
      {/* Top Welcome Title */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h3 className="text-xl font-bold text-slate-100">My Profile</h3>
          <p className="text-xs text-slate-400 mt-1">Review your corporate credentials, personal records, and registry details</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleOpenEdit}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-400 text-xs font-bold transition-all shadow-sm cursor-pointer"
          >
            <Edit className="w-3.5 h-3.5" />
            Edit Profile
          </button>
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-[10px] font-bold text-slate-400 uppercase tracking-wider select-none">
            <Lock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            Secure Dashboard View
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch">

        {/* ── LEFT COLUMN (ID & Emergency) ── */}
        <div className="md:col-span-4 h-full flex flex-col space-y-5">
          <div className="glass-card flex-1 p-6 rounded-2xl flex flex-col items-center text-center relative overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-b from-cyan-500/5 to-transparent pointer-events-none" />
            
            {/* Photo / Initials */}
            <div className="relative shrink-0 mt-4 inline-block">
              {profile.photoUrl ? (
                <img
                  src={profile.photoUrl}
                  alt={profile.name}
                  className="w-28 h-28 rounded-2xl object-cover border-2 border-slate-700 shadow-md"
                />
              ) : (
                <div className={`w-28 h-28 rounded-2xl bg-gradient-to-br ${avatarClass} border-2 border-slate-700 flex items-center justify-center text-3xl font-extrabold shadow-md`}>
                  {profile.name?.slice(0, 2).toUpperCase() || 'ME'}
                </div>
              )}
              <span className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-slate-950 ${profile.status === 'Active' ? 'bg-emerald-500' : profile.status === 'Site Visit' ? 'bg-cyan-500' : profile.status === 'Inactive' ? 'bg-rose-500' : 'bg-amber-500'}`} />
            </div>

            <h4 className="text-lg font-bold text-slate-100 mt-5 leading-tight">{profile.name}</h4>
            <p className="text-xs text-cyan-400 font-bold uppercase tracking-wider mt-1.5">{profile.role || 'Staff Member'}</p>

            <div className="flex items-center gap-1.5 mt-3 text-slate-400">
              <Briefcase className="w-3.5 h-3.5 shrink-0" />
              <span className="text-xs font-semibold">{profile.branch || 'Vijayawada'}</span>
            </div>

            <hr className="border-slate-800/80 w-full my-5" />

            {/* Info Grid */}
            <div className="grid grid-cols-2 gap-4 w-full text-left font-mono">
              <div className="space-y-1">
                <span className="text-[9px] text-slate-500 uppercase tracking-wider font-bold block">Employee ID</span>
                <span className="text-xs font-bold text-slate-200 bg-slate-900 border border-slate-800 shadow-inner px-2 py-1.5 rounded-lg block text-center select-all">{profile.employeeId || 'APEC-MEMBER'}</span>
              </div>
              <div className="space-y-1">
                <span className="text-[9px] text-slate-500 uppercase tracking-wider font-bold block">Access Priority</span>
                <span className={`inline-flex w-full justify-center items-center py-1 rounded text-[10px] font-bold uppercase tracking-wider border ${
                  profile.accessRole === 'Admin' ? 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20' : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}>
                  {profile.accessRole === 'Admin' ? 'Admin' : 'User'}
                </span>
              </div>
            </div>

            <div className="mt-3.5 space-y-1 w-full text-left font-mono">
              <span className="text-[9px] text-slate-500 uppercase tracking-wider font-bold block">Last Active</span>
              <span className="text-xs font-bold text-slate-200 bg-slate-900 border border-slate-800 shadow-inner px-2 py-1.5 rounded-lg block text-center truncate">
                {profile.lastActive ? (
                  profile.lastActive.toDate ? profile.lastActive.toDate().toLocaleString() : new Date(profile.lastActive).toLocaleString()
                ) : 'Just Now'}
              </span>
            </div>

            <hr className="border-slate-800/80 w-full my-5" />

            {/* Barcode Visual */}
            <div className="flex flex-col items-center gap-1.5 select-none opacity-60 hover:opacity-85 transition-opacity w-full">
              <div className="flex items-center gap-[1.5px] h-8 bg-slate-900 border border-slate-800 p-1.5 rounded-lg w-full justify-center shadow-inner">
                {[1, 3, 1, 2, 4, 1, 2, 1, 3, 2, 1, 4, 1, 2, 3, 1, 2, 1, 4, 2, 1, 3, 1, 2, 1].map((width, idx) => (
                  <div key={idx} className="bg-slate-400 h-full rounded-[0.5px]" style={{ width: `${width}px` }} />
                ))}
              </div>
              <span className="text-[8px] font-mono text-slate-500 tracking-[0.25em]">APEC-{profile.employeeId || 'MEMBER'}-SECURE</span>
            </div>

          </div>

          {/* Emergency & Medical */}
          <div className="glass-card rounded-2xl overflow-hidden border border-rose-500/20 shrink-0">
            <div className="flex items-center gap-2 px-5 py-3.5 bg-red-950/10 border-b border-red-950/30">
              <HeartPulse className="w-4 h-4 text-[#DC2626]" />
              <span className="text-xs font-bold text-slate-200 uppercase tracking-wider">Emergency Contact & Medical</span>
            </div>
            <div className="p-5 space-y-3 font-mono text-xs">
              <div className="flex justify-between border-b border-slate-900/60 pb-1.5">
                <span className="text-[10px] text-slate-500 uppercase tracking-wider">Contact Person</span>
                <span className="text-slate-200 font-bold">{profile.emergencyName || 'N/A'}</span>
              </div>
              <div className="flex justify-between border-b border-slate-900/60 pb-1.5">
                <span className="text-[10px] text-slate-500 uppercase tracking-wider">Phone Number</span>
                <span className="text-slate-200 font-bold select-all">{profile.emergencyPhone || 'N/A'}</span>
              </div>
              <div className="flex justify-between border-b border-slate-900/60 pb-1.5">
                <span className="text-[10px] text-slate-500 uppercase tracking-wider">Blood Group</span>
                <span className="text-rose-500 font-bold">🩸 {profile.bloodGroup || 'N/A'}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase tracking-wider block mb-1">Medical Conditions</span>
                <span className="text-slate-400 block text-[11px] leading-relaxed">{profile.medicalConditions || 'None'}</span>
              </div>
            </div>
          </div>

        </div>

        {/* ── RIGHT COLUMN (Profile Details) ── */}
        <div className="md:col-span-8 space-y-5 h-full flex flex-col justify-between">

          {/* Quick contact and dates */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              { icon: Phone, label: 'Phone Number', value: profile.phone || 'N/A' },
              { icon: Mail, label: 'Official Email', value: profile.email || 'N/A', truncate: true },
              { icon: Calendar, label: 'Joined Date', value: profile.joinedDate ? new Date(profile.joinedDate).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : 'N/A' },
            ].map(({ icon: Icon, label, value, truncate }: any) => (
              <div key={label} className="glass-card p-4 rounded-2xl flex flex-col justify-between hover:scale-[1.02] transition-transform duration-300 cursor-default group">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-slate-900 border border-slate-800 shadow-inner flex items-center justify-center shrink-0 group-hover:border-cyan-500/30 transition-colors">
                    <Icon className="w-4 h-4 text-slate-400 group-hover:text-cyan-400 transition-colors" />
                  </div>
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">{label}</span>
                </div>
                <p className={`text-xs font-semibold text-slate-200 mt-2.5 ${truncate ? 'truncate' : ''}`} title={value}>{value}</p>
              </div>
            ))}
          </div>

          {/* Personal & Address Details */}
          <div className="glass-card p-6 rounded-2xl space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-800/80 pb-2.5">
              <User className="w-4 h-4 text-cyan-400" />
              <span className="text-xs font-bold text-slate-100 uppercase tracking-wider">Personal & Address Details</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
              <div>
                <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Father's Name</span>
                <span className="text-slate-200 font-bold block mt-0.5">{profile.fatherName || 'N/A'}</span>
              </div>
              <div>
                <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Gender</span>
                <span className="text-slate-200 font-bold block mt-0.5">{profile.gender || 'N/A'}</span>
              </div>
              <div>
                <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Date of Birth</span>
                <span className="text-slate-200 font-bold block mt-0.5">{profile.dob || 'N/A'}</span>
              </div>
              <div>
                <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Marital Status</span>
                <span className="text-slate-200 font-bold block mt-0.5">{profile.maritalStatus || 'N/A'}</span>
              </div>
              <div className="sm:col-span-2">
                <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Qualification</span>
                <span className="text-slate-200 font-bold block mt-0.5">{profile.qualification || 'N/A'}</span>
              </div>
              <div className="sm:col-span-2 border-t border-slate-800/80 pt-3 mt-1 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Present Address</span>
                  <span className="text-slate-300 block text-xs leading-normal select-all mt-0.5">{profile.presentAddress || 'N/A'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Permanent Address</span>
                  <span className="text-slate-300 block text-xs leading-normal select-all mt-0.5">{profile.permanentAddress || 'N/A'}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Secure Registry Details */}
          <div className="glass-card p-6 rounded-2xl space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-cyan-400" />
                <span className="text-xs font-bold text-slate-100 uppercase tracking-wider">Secure Registration & Identity Records</span>
              </div>
              <button
                type="button"
                onClick={() => setShowSecureRegistration((v) => !v)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-cyan-400 transition-colors cursor-pointer shrink-0"
                aria-label={showSecureRegistration ? 'Hide secure registration records' : 'Show secure registration records'}
              >
                {showSecureRegistration ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showSecureRegistration ? 'Hide' : 'Show'}</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-xs font-mono">
              {[
                { label: 'PAN Card', value: profile.pan },
                { label: 'Aadhar Number', value: profile.aadharNumber },
                { label: 'ESI Number', value: profile.esiNumber },
                { label: 'PF Number', value: profile.pfNumber },
              ].map(({ label, value }) => {
                const displayVal = showSecureRegistration ? (value || 'N/A') : maskSensitiveValue(value);
                return (
                  <div key={label} className="p-4 bg-slate-900 border border-slate-800 rounded-2xl shadow-sm hover:border-cyan-500/20 transition-colors">
                    <span className="text-slate-500 block uppercase tracking-wider text-[10px] font-bold">{label}</span>
                    <span className={`text-slate-200 font-bold block mt-0.5 ${showSecureRegistration ? 'select-all' : 'select-none tracking-widest'}`}>{displayVal}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bank Account Details */}
          <div className="glass-card p-6 rounded-2xl space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-cyan-400" />
                <span className="text-xs font-bold text-slate-100 uppercase tracking-wider">Bank Account Details</span>
              </div>
              <button
                type="button"
                onClick={() => setShowBankAccount((v) => !v)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-cyan-400 transition-colors cursor-pointer shrink-0"
                aria-label={showBankAccount ? 'Hide bank account details' : 'Show bank account details'}
              >
                {showBankAccount ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showBankAccount ? 'Hide' : 'Show'}</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-mono">
              <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl shadow-sm hover:border-cyan-500/20 transition-colors">
                <span className="text-slate-500 block uppercase tracking-wider text-[10px] font-bold">Account Holder Name</span>
                <span className={`text-slate-200 font-bold block mt-1 ${showBankAccount ? '' : 'select-none tracking-widest'}`}>
                  {showBankAccount ? (profile.bankAccountName || 'N/A') : maskSensitiveValue(profile.bankAccountName)}
                </span>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl shadow-sm hover:border-cyan-500/20 transition-colors">
                <span className="text-slate-500 block uppercase tracking-wider text-[10px] font-bold">Account Number</span>
                <span className={`text-slate-200 font-bold block mt-1 ${showBankAccount ? 'select-all' : 'select-none tracking-widest'}`}>
                  {showBankAccount ? (profile.bankAccountNumber || 'N/A') : maskSensitiveValue(profile.bankAccountNumber)}
                </span>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl shadow-sm hover:border-cyan-500/20 transition-colors">
                <span className="text-slate-500 block uppercase tracking-wider text-[10px] font-bold">Bank IFSC Code</span>
                <span className={`text-cyan-400 font-bold block mt-1 ${showBankAccount ? 'select-all' : 'select-none tracking-widest'}`}>
                  {showBankAccount ? (profile.bankIfsc || 'N/A') : maskSensitiveValue(profile.bankIfsc)}
                </span>
              </div>
            </div>
          </div>

          {/* Skills (Takes full width if present) */}
          {profile.skills && profile.skills.length > 0 && (
            <div className="glass-card p-6 rounded-2xl space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-800/80 pb-2.5">
                <Award className="w-4 h-4 text-cyan-400" />
                <span className="text-xs font-bold text-slate-100 uppercase tracking-wider">Professional Skills</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {profile.skills.map((skill: string, idx: number) => (
                  <span key={idx} className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 shadow-sm text-xs text-slate-200 font-medium flex items-center gap-2 hover:border-cyan-500/40 transition-colors">
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0" />
                    {skill}
                  </span>
                ))}
              </div>
            </div>
          )}

        </div>
      </div>

      {/* ── EDIT PROFILE MODAL ── */}
      <AnimatePresence>
        {isEditModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-slate-900 border border-slate-800 rounded-2xl max-w-xl w-full p-6 shadow-2xl relative space-y-5 my-8 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
                    <Edit className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-100">Edit Personal Profile</h3>
                    <p className="text-xs text-slate-400 font-mono">Employee Self-Service</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Locked Corporate Credentials Notice */}
              <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 text-slate-400 font-mono">
                  <Lock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span>Corporate fields (ID: <strong className="text-slate-200">{profile.employeeId}</strong>, Role: <strong className="text-slate-200">{profile.role}</strong>, Branch: <strong className="text-slate-200">{profile.branch}</strong>) are managed by Administration.</span>
                </div>
              </div>

              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                      Phone Number <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="tel"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      required
                      placeholder="+91 9876543210"
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-cyan-500 transition-colors"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                      Blood Group
                    </label>
                    <select
                      value={editBloodGroup}
                      onChange={(e) => setEditBloodGroup(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-cyan-500 transition-colors"
                    >
                      <option value="">Select Blood Group</option>
                      <option value="A+">A+</option>
                      <option value="A-">A-</option>
                      <option value="B+">B+</option>
                      <option value="B-">B-</option>
                      <option value="AB+">AB+</option>
                      <option value="AB-">AB-</option>
                      <option value="O+">O+</option>
                      <option value="O-">O-</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                      Emergency Contact Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={editEmergencyName}
                      onChange={(e) => setEditEmergencyName(e.target.value)}
                      required
                      placeholder="e.g. John Doe (Spouse/Parent)"
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-cyan-500 transition-colors"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                      Emergency Contact Phone <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="tel"
                      value={editEmergencyPhone}
                      onChange={(e) => setEditEmergencyPhone(e.target.value)}
                      required
                      placeholder="+91 9876543210"
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-cyan-500 transition-colors"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                    Present Address
                  </label>
                  <textarea
                    rows={2}
                    value={editPresentAddress}
                    onChange={(e) => setEditPresentAddress(e.target.value)}
                    placeholder="Residential address..."
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-cyan-500 transition-colors resize-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                    Medical Notes / Allergies <span className="text-slate-500 font-normal">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={editMedicalConditions}
                    onChange={(e) => setEditMedicalConditions(e.target.value)}
                    placeholder="e.g., None, Penicillin allergy, Asthma"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-600 focus:outline-none focus:border-cyan-500 transition-colors"
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsEditModalOpen(false)}
                    disabled={isSavingProfile}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingProfile}
                    className="px-5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold transition-colors flex items-center gap-1.5 disabled:opacity-50 shadow-lg shadow-cyan-950 cursor-pointer"
                  >
                    {isSavingProfile ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : saveSuccess ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    {saveSuccess ? 'Saved!' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
