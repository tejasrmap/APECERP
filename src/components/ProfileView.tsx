import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { collection, query, where, onSnapshot, doc, getDoc, getDocs, limit } from 'firebase/firestore';
import { motion } from 'motion/react';
import {
  Phone,
  Mail,
  Briefcase,
  Calendar,
  Award,
  CheckCircle2,
  AlertTriangle,
  Activity,
  Shield,
  ShieldAlert,
  ArrowLeft,
  MapPin,
  HeartPulse,
  User,
  BadgeCheck,
  Lock,
  Eye,
  EyeOff
} from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { maskSensitiveValue } from '../utils/firestoreQueryScope';
import ImageViewerModal from './ImageViewerModal';

export default function ProfileView() {
  const { id } = useParams<{ id: string }>();
  const { user, userProfile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'pass' | 'contact' | 'medical'>('pass');
  const [isImageModalOpen, setIsImageModalOpen] = useState(false);
  const [showSecureRegistration, setShowSecureRegistration] = useState(false);
  const [showBankAccount, setShowBankAccount] = useState(false);

  useEffect(() => {
    if (!id) { setLoading(false); return; }
    const cleanedId = id.trim();

    if (cleanedId.toUpperCase().startsWith('APEC-DEMO') || cleanedId === 'demo') {
      setTimeout(() => {
        setProfile({
          id: 'demo-tech',
          name: 'Rahul Sharma',
          email: 'r.sharma@apecpowersolutions.com',
          role: 'Lead Grid Engineer',
          employeeId: 'APEC-2026-009',
          branch: 'Vijayawada',
          esiNumber: '31123456780001001',
          pfNumber: 'AP/HYD/1234567/890',
          aadharNumber: '1234 5678 9012',
          status: 'Active',
          phone: '+91 94481 02941',
          joinedDate: '2025-01-15',
          avatar: 'cyan',
          accessRole: 'User',
          skills: ['HV Substation Audit', 'LOTO Protocol', 'PLC Systems', 'Transformer Safety'],
          emergencyName: 'Priya Sharma (Spouse)',
          emergencyPhone: '+91 94481 87654',
          bloodGroup: 'B+',
          medicalConditions: 'Allergy to Penicillin',
          fatherName: 'Satish Sharma',
          maritalStatus: 'Married',
          gender: 'Male',
          qualification: 'B.Tech',
          dob: '1990-05-15',
          pan: 'ABCDE1234F',
          presentAddress: 'Flat 402, Sai Towers, Kanuru, Vijayawada',
          permanentAddress: 'Flat 402, Sai Towers, Kanuru, Vijayawada',
          bankAccountName: 'Rahul Sharma',
          bankAccountNumber: '501004342340',
          bankIfsc: 'HDFC0000109'
        });
        setLoading(false);
      }, 1000);
      return;
    }

    if (cleanedId === 'demo-terminated') {
      setTimeout(() => {
        setProfile({
          id: 'demo-terminated',
          name: 'Rahul Sharma',
          role: 'Lead Grid Engineer',
          employeeId: 'APEC-2026-009',
          status: 'Inactive',
          terminated: true,
          isTerminated: true,
          terminationDate: '2026-10-15',
        });
        setLoading(false);
      }, 500);
      return;
    }

    if (!db) {
      setError("Firebase Firestore is not initialized. Please verify that your environment variables (VITE_FIREBASE_*) are configured correctly.");
      setLoading(false);
      return;
    }

    setError(null);
    setShowSecureRegistration(false);
    setShowBankAccount(false);
    let cancelled = false;
    let unsubDoc: (() => void) | null = null;

    let passData: Record<string, any> | null = null;
    let dirData: Record<string, any> | null = null;
    let teamData: Record<string, any> | null = null;

    // Seed immediately if the signed-in user is viewing their own profile
    if (
      userProfile &&
      !userProfile.isSynthesizedFallback &&
      (String(userProfile.employeeId || '').trim().toLowerCase() === cleanedId.toLowerCase() ||
        String(userProfile.id || '').trim() === cleanedId)
    ) {
      teamData = { ...userProfile };
      setProfile({ ...userProfile });
      setLoading(false);
    }

    const publishMerged = (markLoaded = true) => {
      if (cancelled) return;
      if (!passData && !dirData && !teamData) {
        setProfile(null);
        if (markLoaded) setLoading(false);
        return;
      }
      setProfile({
        ...(passData || {}),
        ...(dirData || {}),
        ...(teamData || {}),
      });
      if (markLoaded) setLoading(false);
    };

    // Hydrate authorized details from `team_directory` and `team` whenever viewer is authenticated
    if (user?.uid) {
      (async () => {
        try {
          const dirQ = await getDocs(
            query(collection(db, 'team_directory'), where('employeeId', '==', cleanedId), limit(1))
          );
          if (!dirQ.empty) {
            dirData = { id: dirQ.docs[0].id, ...dirQ.docs[0].data() };
          } else {
            const dirDirect = await getDoc(doc(db, 'team_directory', cleanedId));
            if (dirDirect.exists()) dirData = { id: dirDirect.id, ...dirDirect.data() };
          }
          publishMerged(false);
        } catch { /* non-fatal */ }

        try {
          const teamQ = await getDocs(
            query(collection(db, 'team'), where('employeeId', '==', cleanedId), limit(1))
          );
          if (!teamQ.empty) {
            teamData = { id: teamQ.docs[0].id, ...teamQ.docs[0].data() };
          } else {
            const teamDirect = await getDoc(doc(db, 'team', cleanedId));
            if (teamDirect.exists()) teamData = { id: teamDirect.id, ...teamDirect.data() };
          }
          publishMerged(true);
        } catch {
          // Non-admin/non-owner viewers cleanly use team_directory + public_employee_passes
        }
      })();
    }

    // Fetch public non-sensitive employee pass via employeeId first (`public_employee_passes`)
    const qPass = query(collection(db, 'public_employee_passes'), where('employeeId', '==', cleanedId));
    const unsubQuery = onSnapshot(qPass, (snapshot) => {
      if (!snapshot.empty) {
        passData = { id: snapshot.docs[0].id, ...snapshot.docs[0].data() };
        publishMerged(true);
      } else {
        // Fallback to direct doc ID lookup on public_employee_passes
        try {
          const docRef = doc(db, 'public_employee_passes', cleanedId);
          unsubDoc = onSnapshot(docRef, (docSnapshot) => {
            passData = docSnapshot.exists() ? { id: docSnapshot.id, ...docSnapshot.data() } : null;
            publishMerged(true);
          }, (docErr) => {
            console.error("Direct pass lookup error:", docErr?.code || docErr);
            publishMerged(true);
          });
        } catch (err) {
          console.error("Direct pass lookup catch error:", err);
          publishMerged(true);
        }
      }
    }, (queryErr) => {
      console.error("Public employee pass query failed:", queryErr?.code || queryErr);
      if (!teamData && !dirData) {
        setError(`Verification Error: ${queryErr.code || queryErr.message || 'Unable to verify pass'}`);
        setProfile(null);
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
      unsubQuery();
      if (unsubDoc) unsubDoc();
    };
  }, [id, user?.uid, userProfile]);

  const isAdmin = profile?.accessRole === 'Admin' || profile?.roleType === 'Admin' || [
    'admin@apecpowersolutions.com',
    'managingdirector@apecpowersolutions.com'
  ].includes(profile?.email?.toLowerCase());

  const isTerminated = Boolean(
    profile?.terminated || 
    profile?.isTerminated || 
    profile?.status === 'Terminated'
  );

  const formatTerminationDate = (dateVal?: any) => {
    if (!dateVal) return '';
    if (typeof dateVal === 'object' && dateVal?.toDate) {
      return dateVal.toDate().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    }
    const parsed = new Date(dateVal);
    if (!isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    }
    return String(dateVal);
  };

  const hasPersonalDetails = Boolean(
    profile?.fatherName ||
    profile?.gender ||
    profile?.dob ||
    profile?.maritalStatus ||
    profile?.qualification ||
    profile?.presentAddress ||
    profile?.permanentAddress
  );
  const hasEmergencyDetails = Boolean(
    profile?.emergencyName ||
    profile?.emergencyPhone ||
    profile?.bloodGroup ||
    profile?.medicalConditions
  );
  const hasSecureRegistration = Boolean(
    profile?.pan || profile?.aadharNumber || profile?.esiNumber || profile?.pfNumber
  );
  const hasBankAccountDetails = Boolean(
    profile?.bankAccountName || profile?.bankAccountNumber || profile?.bankIfsc
  );

  const lastActiveDisplay = (() => {
    const rawTs = profile?.lastActive || profile?.updatedAt;
    if (!rawTs) return profile?.status === 'Active' ? 'Verified Active Pass' : 'Not recorded';
    if (typeof rawTs === 'object' && rawTs?.toDate) return rawTs.toDate().toLocaleString();
    const d = new Date(rawTs);
    return isNaN(d.getTime()) ? String(rawTs) : d.toLocaleString();
  })();

  const avatarGradients: Record<string, string> = {
    cyan: 'from-cyan-500 to-cyan-700',
    blue: 'from-blue-500 to-blue-700',
    red: 'from-rose-500 to-rose-700',
    gold: 'from-amber-400 to-amber-600',
  };
  const avatarGrad = profile ? (avatarGradients[profile.avatar || 'cyan'] || avatarGradients.cyan) : avatarGradients.cyan;

  return (
    <div 
      className="min-h-screen bg-[#05070c] text-slate-100 relative overflow-hidden font-sans pb-12 selection:bg-cyan-500/15 selection:text-cyan-400"
      style={{
        paddingTop: 'max(1rem, env(safe-area-inset-top, 0px))',
        paddingBottom: 'calc(3rem + env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'max(1rem, env(safe-area-inset-left, 0px))',
        paddingRight: 'max(1rem, env(safe-area-inset-right, 0px))'
      }}
    >
      
      {/* Background Ambience - Zero-Blur Radial Gradients */}
      <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none" style={{ contain: 'strict' }}>
        <div
          className="absolute top-[-20%] left-[-20%] w-[65%] h-[65%] rounded-full pointer-events-none"
          style={{ background: 'radial-gradient(circle, rgba(6, 182, 212, 0.14) 0%, rgba(6, 182, 212, 0.03) 45%, transparent 70%)' }}
        />
        <div
          className="absolute bottom-[-20%] right-[-20%] w-[70%] h-[70%] rounded-full pointer-events-none"
          style={{ background: 'radial-gradient(circle, rgba(244, 63, 94, 0.09) 0%, rgba(244, 63, 94, 0.02) 50%, transparent 70%)' }}
        />
        
        {/* Tech Dotted Grid */}
        <div 
          className="absolute inset-0 opacity-40" 
          style={{ 
            backgroundImage: 'radial-gradient(rgba(6, 182, 212, 0.15) 1px, transparent 1px)', 
            backgroundSize: '24px 24px' 
          }} 
        />
        
        {/* Vignette fade to center */}
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_30%,#05070c_80%)]" />
      </div>

      {/* ─── LOADING STATE ─── */}
      {loading && (
        <div className="flex flex-col items-center justify-center min-h-[80vh] gap-4">
          <div className="relative w-12 h-12">
            <div className="absolute inset-0 rounded-full border-2 border-slate-800 animate-spin border-t-[#DC2626]" />
            <Activity className="absolute inset-0 m-auto w-5 h-5 text-[#DC2626] animate-pulse" />
          </div>
          <p className="text-xs font-mono text-slate-500 tracking-wider uppercase">Loading Employee Record...</p>
        </div>
      )}

      {/* ─── NOT FOUND ─── */}
      {!loading && !profile && (
        <div className="flex flex-col items-center justify-center min-h-[80vh] gap-6 px-4 py-8">
          <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="flex flex-col items-center gap-4 text-center max-w-md bg-[#1E293B] border border-slate-800 rounded-2xl p-8 shadow-sm">
            <div className="w-16 h-16 rounded-full bg-red-950/20 border border-red-900/30 flex items-center justify-center">
              <AlertTriangle className="w-8 h-8 text-[#DC2626]" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-100 uppercase tracking-wide">Record Not Found</h3>
              <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                No active employee record in the APEC Power Solutions database matches the provided ID:
              </p>
              <span className="inline-block mt-3 font-mono text-slate-300 text-xs bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 break-all font-semibold">{id}</span>
            </div>

            {error && (
              <div className="mt-4 p-4 rounded-xl bg-red-950/10 border border-red-950/30 text-left w-full">
                <span className="text-[10px] font-mono text-[#DC2626] uppercase tracking-wider font-bold block mb-1">Database Diagnostic Alert</span>
                <p className="text-[11px] text-slate-400 leading-normal mb-3 font-mono break-words">
                  {error}
                </p>
                <div className="text-[10px] text-slate-500 leading-relaxed border-t border-slate-800 pt-2.5 font-sans">
                  💡 <span className="font-semibold text-slate-300">Tip for Administrator:</span> If this is a <code>permission-denied</code> error, ensure your Firestore Security Rules allow public read access on the <code>team</code> collection. Example rule:
                  <pre className="mt-1.5 p-2 bg-slate-950 border border-slate-900 rounded text-[9px] font-mono text-cyan-400 overflow-x-auto select-all">
{`match /team/{memberId} {
  allow read: if true;
  allow write: if request.auth != null;
}`}
                  </pre>
                </div>
              </div>
            )}

            <Link to="/" className="mt-4 px-5 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 text-xs font-semibold transition-all flex items-center gap-1.5 shadow-sm">
              <ArrowLeft className="w-4 h-4" /> Return to Portal
            </Link>
          </motion.div>
        </div>
      )}

      {/* ─── ACTIVE PROFILE VIEW ─── */}
      {!loading && profile && !isTerminated && (
        <div className="relative z-10 max-w-5xl mx-auto px-4 py-12">
          
          {/* Mobile Segmented Navigation */}
          <div className="flex md:hidden p-1 bg-slate-900/80 border border-slate-800 rounded-xl mb-6 select-none">
            {[
              { id: 'pass', label: 'Pass' },
              { id: 'contact', label: 'Contact Info' },
              { id: 'medical', label: 'Medical & Skills' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex-1 text-center py-2.5 rounded-lg text-xs font-bold transition-all ${
                  activeTab === tab.id
                    ? 'bg-[#DC2626] text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
            
            {/* ── LEFT COLUMN (ID Card & Direct Actions) ── */}
            <div className={`md:col-span-5 space-y-6 ${activeTab === 'pass' ? 'block' : 'hidden md:block'}`}>
              
              {/* HERO ID CARD */}
              <motion.div
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35 }}
                className="bg-[#1E293B] rounded-2xl border border-slate-800 overflow-hidden shadow-sm hover:shadow-md transition-all duration-300"
              >
                {/* Solid corporate header banner */}
                <div className="h-32 bg-[#070C16] relative flex items-center justify-between px-6">
                  {/* Left branding logo */}
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center p-0.5 overflow-hidden border border-slate-800 shrink-0">
                      <img src="/logo.png" alt="APEC Logo" className="w-full h-full object-contain" />
                    </div>
                    <div className="flex flex-col">
                      <span className="text-xs font-bold tracking-wider text-white uppercase leading-none">APEC Power</span>
                      <span className="text-[#DC2626] text-[8px] font-bold tracking-widest uppercase mt-0.5">Solutions</span>
                    </div>
                  </div>
                  {/* Right verification badge */}
                  <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-[9px] font-bold text-emerald-400 uppercase tracking-wider font-sans">Verified Pass</span>
                  </div>
                </div>

                {/* Profile info area */}
                <div className="px-8 pb-8 pt-8 flex flex-col items-center text-center">
                  {/* Avatar — centered and overlapping the banner */}
                  <div className="relative shrink-0 -mt-16 inline-block">
                    {profile.photoUrl ? (
                      <img
                        src={profile.photoUrl}
                        alt={profile.name}
                        className="w-32 h-32 rounded-2xl object-cover border-4 border-[#1E293B] shadow-md cursor-pointer hover:ring-2 hover:ring-[#DC2626] transition-all hover:scale-[1.03] active:scale-[0.98]"
                        onClick={() => setIsImageModalOpen(true)}
                        title="Click to view full photo"
                      />
                    ) : (
                      <div className={`w-32 h-32 rounded-2xl bg-gradient-to-br ${avatarGrad} border-4 border-[#1E293B] flex items-center justify-center text-3xl font-bold text-white shadow-md`}>
                        {profile.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    {/* Status dot */}
                    <span className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-[#1E293B] ${profile.status === 'Active' ? 'bg-emerald-500' : profile.status === 'Site Visit' ? 'bg-cyan-500' : profile.status === 'Inactive' ? 'bg-rose-500' : 'bg-amber-500'}`} />
                  </div>
                  
                  <div className="h-4" />
                  <h1 className="text-xl font-bold text-slate-100 leading-tight mt-1">{profile.name}</h1>
                  
                  <div className="flex flex-col items-center mt-1.5 gap-1.5">
                    <p className="text-xs text-[#DC2626] font-bold uppercase tracking-wider">{profile.role || 'Staff Member'}</p>
                    {isAdmin && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400 text-[9px] font-bold uppercase tracking-wider">
                        Admin
                      </span>
                    )}
                  </div>
                  
                  <div className="flex items-center gap-1.5 mt-2.5 text-slate-400">
                    <Briefcase className="w-3.5 h-3.5 shrink-0" />
                    <span className="text-xs font-medium">{profile.branch || profile.department || 'Vijayawada'}</span>
                  </div>

                  <hr className="border-slate-800 w-full my-6" />

                  {/* Employee ID + Status row */}
                  <div className="grid grid-cols-2 gap-4 w-full text-left">
                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-500 uppercase tracking-wider font-bold block">Employee ID</span>
                      <span className="font-mono text-xs font-bold text-slate-350 bg-slate-950/80 border border-slate-800 px-2.5 py-1.5 rounded-lg block text-center select-all">{profile.employeeId || 'APEC-MEMBER'}</span>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] text-slate-500 uppercase tracking-wider font-bold block">Registry Status</span>
                      <span className={`inline-flex w-full justify-center items-center py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider border ${
                        profile.status === 'Active' ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' :
                        profile.status === 'Site Visit' ? 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20' :
                        profile.status === 'Inactive' ? 'bg-rose-500/10 text-rose-500 border-rose-500/20' :
                        'bg-amber-500/10 text-amber-400 border-amber-500/20'
                      }`}>
                        {profile.status || 'Active'}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 space-y-1 w-full text-left font-mono">
                    <span className="text-[10px] text-slate-500 uppercase tracking-wider font-bold block">Last Active</span>
                    <span className="text-xs font-bold text-slate-300 bg-slate-950/80 border border-slate-800 px-2.5 py-1.5 rounded-lg block text-center truncate">
                      {lastActiveDisplay}
                    </span>
                  </div>

                  <hr className="border-slate-800 w-full my-6" />

                  {/* Mock Barcode Visual */}
                  <div className="flex flex-col items-center gap-1.5 select-none opacity-80 hover:opacity-100 transition-opacity w-full">
                    <div className="flex items-center gap-[1.5px] h-8 bg-white/5 p-1 rounded w-full justify-center">
                      {[
                        1, 3, 1, 2, 4, 1, 2, 1, 3, 2, 1, 4, 1, 2, 3, 1, 2, 1, 4, 2, 1, 3, 1, 2, 1
                      ].map((width, idx) => (
                        <div
                          key={idx}
                          className="bg-slate-400 h-full rounded-[0.5px]"
                          style={{ width: `${width}px` }}
                        />
                      ))}
                    </div>
                    <span className="text-[8px] font-mono text-slate-500 tracking-[0.25em]">APEC-{profile.employeeId || 'MEMBER'}-SECURE</span>
                  </div>

                </div>
              </motion.div>


            </div>

            {/* ── RIGHT COLUMN (Credentials & Detailed Information) ── */}
            <div className={`md:col-span-7 space-y-6 ${activeTab !== 'pass' ? 'block' : 'hidden md:block'}`}>
              
              {/* INFO GRID */}
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: 0.05 }}
                className={`${activeTab === 'contact' ? 'grid grid-cols-1 sm:grid-cols-2' : 'hidden md:grid md:grid-cols-2'} gap-4`}
              >
                {[
                  { icon: Phone, label: 'Contact Phone', value: profile.phone || (user ? 'N/A' : 'Sign in to view') },
                  { icon: Mail, label: 'Official Email', value: profile.email || (user ? 'N/A' : 'Sign in to view'), truncate: true },
                  { icon: Briefcase, label: 'Branch', value: profile.branch || profile.department || 'Vijayawada' },
                  { icon: Calendar, label: 'Joined Date', value: profile.joinedDate ? new Date(profile.joinedDate).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : 'N/A' },
                ].map(({ icon: Icon, label, value, truncate }: any) => (
                  <div key={label} className="bg-[#1E293B] border border-slate-800 rounded-xl p-5 space-y-2 hover:border-slate-700 transition-all duration-300 shadow-sm hover:shadow-md flex flex-col justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-slate-900/50 border border-slate-800/80 flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4 text-slate-400" />
                      </div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{label}</span>
                    </div>
                    <p className={`text-xs font-semibold text-slate-100 ${truncate ? 'truncate' : ''} mt-1`} title={value}>{value}</p>
                  </div>
                ))}
              </motion.div>

              {/* PERSONAL & ADDRESS DETAILS */}
              {hasPersonalDetails ? (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: 0.08 }}
                  className={`bg-[#1E293B] border border-slate-800 rounded-xl p-6 space-y-4 shadow-sm hover:shadow-md transition-all duration-300 ${activeTab === 'contact' ? 'block' : 'hidden md:block'}`}
                >
                  <div className="flex items-center gap-2 border-b border-slate-800 pb-2.5">
                    <User className="w-4 h-4 text-cyan-400" />
                    <span className="text-xs font-bold text-slate-100 uppercase tracking-wider">Personal &amp; Address Details</span>
                  </div>
                  <div className="grid grid-cols-2 gap-4 text-xs font-mono">
                    <div>
                      <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Father&apos;s Name</span>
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
                    <div className="col-span-2">
                      <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Qualification</span>
                      <span className="text-slate-200 font-bold block mt-0.5">{profile.qualification || 'N/A'}</span>
                    </div>
                    <div className="col-span-2 border-t border-slate-800 pt-2 mt-1">
                      <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Present Address</span>
                      <span className="text-slate-300 block text-xs leading-normal select-all mt-0.5">{profile.presentAddress || 'N/A'}</span>
                    </div>
                    <div className="col-span-2 border-t border-slate-800 pt-2 mt-1">
                      <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Permanent Address</span>
                      <span className="text-slate-300 block text-xs leading-normal select-all mt-0.5">{profile.permanentAddress || 'N/A'}</span>
                    </div>
                  </div>
                </motion.div>
              ) : (
                <div className={`bg-[#1E293B]/60 border border-slate-800 rounded-xl p-5 flex items-center gap-3 text-xs text-slate-400 ${activeTab === 'contact' ? 'flex' : 'hidden md:flex'}`}>
                  <Lock className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span>
                    Personal, address, and HR identity records are protected. Sign in to the APEC ERP portal with authorized credentials to view full details.
                  </span>
                </div>
              )}

              {/* SECURE REGISTRATION & IDENTITY RECORDS (Authorized Full Profile Only) */}
              {hasSecureRegistration && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: 0.09 }}
                  className={`bg-[#1E293B] border border-slate-800 rounded-xl p-6 space-y-4 shadow-sm hover:shadow-md transition-all duration-300 ${activeTab === 'contact' ? 'block' : 'hidden md:block'}`}
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                    <div className="flex items-center gap-2">
                      <Shield className="w-4 h-4 text-cyan-400" />
                      <span className="text-xs font-bold text-slate-100 uppercase tracking-wider">Secure Registration &amp; Identity Records</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowSecureRegistration((v) => !v)}
                      className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-cyan-400 transition-colors cursor-pointer shrink-0"
                    >
                      {showSecureRegistration ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{showSecureRegistration ? 'Hide' : 'Show'}</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
                    {[
                      { label: 'PAN Card', value: profile.pan },
                      { label: 'Aadhar Number', value: profile.aadharNumber },
                      { label: 'ESI Number', value: profile.esiNumber },
                      { label: 'PF Number', value: profile.pfNumber },
                    ].map(({ label, value }) => (
                      <div key={label} className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl">
                        <span className="text-slate-500 block uppercase tracking-wider text-[9.5px] font-bold">{label}</span>
                        <span className={`text-slate-200 font-bold block mt-0.5 ${showSecureRegistration ? 'select-all' : 'select-none tracking-widest'}`}>
                          {showSecureRegistration ? (value || 'N/A') : maskSensitiveValue(value)}
                        </span>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}

              {/* BANK ACCOUNT DETAILS (Authorized Full Profile Only) */}
              {hasBankAccountDetails && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: 0.095 }}
                  className={`bg-[#1E293B] border border-slate-800 rounded-xl p-6 space-y-4 shadow-sm hover:shadow-md transition-all duration-300 ${activeTab === 'contact' ? 'block' : 'hidden md:block'}`}
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                    <div className="flex items-center gap-2">
                      <Award className="w-4 h-4 text-cyan-400" />
                      <span className="text-xs font-bold text-slate-100 uppercase tracking-wider">Bank Account Details</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowBankAccount((v) => !v)}
                      className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-cyan-400 transition-colors cursor-pointer shrink-0"
                    >
                      {showBankAccount ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{showBankAccount ? 'Hide' : 'Show'}</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-mono">
                    <div className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl">
                      <span className="text-slate-500 block uppercase tracking-wider text-[9.5px] font-bold">Account Holder Name</span>
                      <span className={`text-slate-200 font-bold block mt-0.5 ${showBankAccount ? 'select-all' : 'select-none tracking-widest'}`}>
                        {showBankAccount ? (profile.bankAccountName || 'N/A') : maskSensitiveValue(profile.bankAccountName)}
                      </span>
                    </div>
                    <div className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl">
                      <span className="text-slate-500 block uppercase tracking-wider text-[9.5px] font-bold">Account Number</span>
                      <span className={`text-slate-200 font-bold block mt-0.5 ${showBankAccount ? 'select-all' : 'select-none tracking-widest'}`}>
                        {showBankAccount ? (profile.bankAccountNumber || 'N/A') : maskSensitiveValue(profile.bankAccountNumber)}
                      </span>
                    </div>
                    <div className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl">
                      <span className="text-slate-500 block uppercase tracking-wider text-[9.5px] font-bold">Bank IFSC Code</span>
                      <span className={`text-cyan-400 font-bold block mt-0.5 ${showBankAccount ? 'select-all' : 'select-none tracking-widest'}`}>
                        {showBankAccount ? (profile.bankIfsc || 'N/A') : maskSensitiveValue(profile.bankIfsc)}
                      </span>
                    </div>
                  </div>
                </motion.div>
              )}

              {/* SKILLS */}
              {profile.skills && profile.skills.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: 0.1 }}
                  className={`bg-[#1E293B] border border-slate-800 rounded-xl p-6 space-y-4 shadow-sm hover:shadow-md transition-all duration-300 ${activeTab === 'medical' ? 'block' : 'hidden md:block'}`}
                >
                  <div className="flex items-center gap-2 border-b border-slate-800 pb-2.5">
                    <Award className="w-4 h-4 text-[#DC2626]" />
                    <span className="text-xs font-bold text-slate-100 uppercase tracking-wider">Skills &amp; Certifications</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {profile.skills.map((skill: string, idx: number) => (
                      <span key={idx} className="px-2.5 py-1 rounded-lg bg-slate-900/50 border border-slate-800 text-[11px] text-slate-300 font-medium flex items-center gap-1.5 hover:border-slate-705 transition-colors">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#DC2626] shrink-0" />
                        {skill}
                      </span>
                    ))}
                  </div>
                </motion.div>
              )}

              {/* EMERGENCY & MEDICAL INFORMATION */}
              {hasEmergencyDetails && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: 0.15 }}
                  className={`bg-[#1E293B] rounded-xl overflow-hidden border border-red-950/40 shadow-sm hover:shadow-md transition-all duration-300 ${activeTab === 'medical' ? 'block' : 'hidden md:block'}`}
                >
                  {/* Header */}
                  <div className="flex items-center gap-2 px-5 py-3.5 bg-red-950/20 border-b border-red-950/40">
                    <HeartPulse className="w-4 h-4 text-[#DC2626]" />
                    <span className="text-xs font-bold text-slate-200 uppercase tracking-wider">Emergency &amp; Medical Information</span>
                  </div>
                  <div className="p-6 grid grid-cols-2 gap-6">
                    <div className="space-y-0.5">
                      <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold block">Emergency Contact</span>
                      <span className="text-xs font-bold text-slate-200">{profile.emergencyName || 'N/A'}</span>
                    </div>
                    <div className="space-y-0.5">
                      <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold block">Emergency Phone</span>
                      <span className="text-xs font-bold text-slate-200">{profile.emergencyPhone || 'N/A'}</span>
                    </div>
                    <div className="space-y-0.5">
                      <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold block">Blood Group</span>
                      <span className="text-xs font-extrabold text-[#DC2626] flex items-center gap-1">🩸 {profile.bloodGroup || 'N/A'}</span>
                    </div>
                    <div className="space-y-0.5">
                      <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold block">Medical Notes</span>
                      <span className="text-xs font-medium text-slate-300 leading-snug">{profile.medicalConditions || 'None'}</span>
                    </div>
                  </div>
                </motion.div>
              )}

              {/* EMERGENCY ACTIONS & VERIFICATION BADGE */}
              <div className={`space-y-4 ${activeTab === 'medical' ? 'block' : 'hidden md:block'}`}>
                {profile.emergencyPhone && profile.emergencyPhone !== 'N/A' && (
                  <motion.a
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, delay: 0.2 }}
                    href={`tel:${profile.emergencyPhone}`}
                    className="flex w-full items-center justify-center gap-2.5 py-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-sm transition-all shadow-sm hover:shadow active:scale-[0.99] uppercase tracking-wider font-sans"
                  >
                    <Phone className="w-4 h-4 animate-pulse" />
                    Call Emergency Contact
                  </motion.a>
                )}

                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.4, delay: 0.25 }}
                  className="bg-[#1E293B]/40 border border-slate-800/60 rounded-xl p-4 flex items-center justify-center gap-2.5 text-slate-400 font-mono text-[9px] uppercase tracking-widest"
                >
                  <Shield className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>Secure Record · APEC Registry Verified</span>
                </motion.div>
              </div>

            </div>

          </div>

          {/* ── FOOTER ── */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.35, delay: 0.25 }}
            className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-8 text-center"
          >
            <div className="flex items-center gap-1.5 text-slate-500">
              <User className="w-3.5 h-3.5" />
              <span className="text-[10px] font-medium uppercase tracking-wider">APEC Power Solutions Pvt. Ltd. · Employee Registry</span>
            </div>
            
          </motion.div>

          {/* Image Zoom Modal */}
          {profile.photoUrl && (
            <ImageViewerModal
              isOpen={isImageModalOpen}
              onClose={() => setIsImageModalOpen(false)}
              imageUrl={profile.photoUrl}
              imageName={`${profile.name}'s Profile Photo`}
            />
          )}

        </div>
      )}

      {/* ─── TERMINATED PROFILE VIEW (QR SCAN) ─── */}
      {!loading && profile && isTerminated && (
        <div className="relative z-10 max-w-2xl mx-auto px-4 py-12">
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="bg-[#1E293B] rounded-2xl border border-rose-900/40 overflow-hidden shadow-2xl"
          >
            {/* Header banner */}
            <div className="h-28 bg-[#070C16] relative flex items-center justify-between px-6 border-b border-rose-950/40">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center p-0.5 overflow-hidden border border-slate-800 shrink-0">
                  <img src="/logo.png" alt="APEC Logo" className="w-full h-full object-contain" />
                </div>
                <div className="flex flex-col">
                  <span className="text-xs font-bold tracking-wider text-white uppercase leading-none">APEC Power</span>
                  <span className="text-[#DC2626] text-[8px] font-bold tracking-widest uppercase mt-0.5">Solutions</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/10 border border-rose-500/30">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-500 animate-pulse" />
                <span className="text-[9px] font-bold text-rose-400 uppercase tracking-wider font-sans">Terminated</span>
              </div>
            </div>

            {/* Content area: just employee name, employee id, and termination notice */}
            <div className="p-8 sm:p-10 flex flex-col items-center text-center space-y-6">
              <div className="w-20 h-20 rounded-2xl bg-rose-950/30 border border-rose-500/30 flex items-center justify-center text-rose-500 shadow-[0_0_25px_rgba(244,63,94,0.15)]">
                <ShieldAlert className="w-10 h-10" />
              </div>

              <div className="space-y-2">
                <span className="text-[10px] text-slate-500 uppercase tracking-widest font-mono font-bold block">
                  Employee Record
                </span>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-100 tracking-tight">
                  {profile.name}
                </h1>
                <div className="mt-2 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-slate-950/90 border border-slate-800 font-mono text-xs">
                  <span className="text-slate-500 text-[10px] uppercase tracking-wider font-sans font-bold">Employee ID:</span>
                  <span className="font-bold text-slate-200 select-all tracking-wider">{profile.employeeId || profile.id || 'N/A'}</span>
                </div>
              </div>

              {/* Required termination notice banner */}
              <div className="w-full p-5 rounded-2xl bg-rose-950/25 border border-rose-500/30 text-center">
                <p className="text-sm sm:text-base font-bold text-rose-300 leading-relaxed">
                  Employee terminated from APEC Power Solutions Pvt. Ltd.{profile.terminationDate ? ` on ${formatTerminationDate(profile.terminationDate)}` : ''}
                </p>
              </div>

              <p className="text-xs text-slate-500 max-w-md leading-relaxed">
                This credential has been deactivated and is no longer authorized for any company operations, representation, or facility access.
              </p>

              <Link
                to="/"
                className="mt-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 hover:border-slate-700 text-xs font-semibold transition-all flex items-center gap-1.5"
              >
                <ArrowLeft className="w-4 h-4" /> Return to Portal
              </Link>
            </div>
          </motion.div>

          {/* Footer */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-8 text-center">
            <div className="flex items-center gap-1.5 text-slate-500">
              <User className="w-3.5 h-3.5" />
              <span className="text-[10px] font-medium uppercase tracking-wider">APEC Power Solutions Pvt. Ltd. · Employee Registry</span>
            </div>
            
          </div>
        </div>
      )}
    </div>
  );
}
