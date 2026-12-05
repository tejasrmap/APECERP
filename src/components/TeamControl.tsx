import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Users, 
  Trash2, 
  Loader2, 
  UserPlus, 
  ShieldAlert, 
  AlertTriangle,
  Shield, 
  ArrowRight,
  TrendingUp,
  Eye,
  Phone,
  Briefcase,
  Calendar,
  Award,
  X,
  ChevronDown,
  Wifi,
  Edit,
  Camera,
  Upload,
  Activity,
  Check,
  EyeOff
} from 'lucide-react';
import { collection, onSnapshot, doc, deleteDoc, addDoc, updateDoc, getDocs, query, where, Timestamp, writeBatch } from 'firebase/firestore';
import { useOutletContext } from 'react-router-dom';
import { auth, db } from '../firebase';
import { supabase } from '../supabase';
import { AVATAR_THEMES, getAvatarTheme } from './colorUtils';
import SearchBar from './common/SearchBar';
import { maskSensitiveValue } from '../utils/firestoreQueryScope';
import {
  syncEmployeeAcrossSecurityCollections,
  syncAuthAccessState,
  reconcileAllTeamProjections,
  normalizeEmployeePhoneStorage,
  findActivePhoneConflict,
} from '../services/teamSyncService';

export default function TeamControl() {
  const { setFirestoreError, isDbActionLoading, setIsDbActionLoading, isAdmin, userPermissions, rolesList, userProfile } = useOutletContext<any>();
  const currentEmail = userProfile?.email || auth?.currentUser?.email || '';

  const [teamList, setTeamList] = useState<any[]>([]);
  const [editAccessRole, setEditAccessRole] = useState('User');
  const [isTeamLoading, setIsTeamLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [displayLimit, setDisplayLimit] = useState(30);
  const [showSensitiveProfileFields, setShowSensitiveProfileFields] = useState(false);

  useEffect(() => {
    setDisplayLimit(30);
  }, [searchTerm, statusFilter]);

  const filteredTeamList = React.useMemo(() => {
    return teamList.filter(m => {
      // 1. Status Filter
      if (statusFilter === 'active' && m.status === 'Inactive') return false;
      if (statusFilter === 'inactive' && m.status !== 'Inactive' && !m.accessRevoked && !m.isAccessRevoked && !m.terminated && !m.isTerminated) return false;

      // 2. Search Term Filter
      if (!searchTerm.trim()) return true;
      const term = searchTerm.toLowerCase().trim();

      const nameMatch = m.name?.toLowerCase().includes(term) || false;
      const empIdMatch = m.employeeId?.toLowerCase().includes(term) || false;
      const roleMatch = (m.role || m.designation || m.accessRole)?.toLowerCase().includes(term) || false;
      const deptMatch = (m.branch || m.department)?.toLowerCase().includes(term) || false;
      const phoneMatch = m.phone?.toLowerCase().includes(term) || false;
      const emailMatch = m.email?.toLowerCase().includes(term) || false;
      const siteMatch = (m.assignedProject || m.location || m.site)?.toLowerCase().includes(term) || false;
      const skillMatch = m.skills?.some((s: string) => s.toLowerCase().includes(term)) || false;

      return nameMatch || empIdMatch || roleMatch || deptMatch || phoneMatch || emailMatch || siteMatch || skillMatch;
    });
  }, [teamList, statusFilter, searchTerm]);

  const visibleTeamList = React.useMemo(() => {
    return filteredTeamList.slice(0, displayLimit);
  }, [filteredTeamList, displayLimit]);

  // Form states
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState('');
  const [newAccessRole, setNewAccessRole] = useState('User');
  const [newStatus, setNewStatus] = useState('Active');
  const [newPhone, setNewPhone] = useState('');
  const [newEmployeeId, setNewEmployeeId] = useState('');
  const [newBranch, setNewBranch] = useState('Vijayawada');
  const [newEsiNumber, setNewEsiNumber] = useState('');
  const [newPfNumber, setNewPfNumber] = useState('');
  const [newAadharNumber, setNewAadharNumber] = useState('');
  const [newJoinedDate, setNewJoinedDate] = useState(new Date().toISOString().slice(0, 10));
  const [newSkills, setNewSkills] = useState('');
  const [newAvatar, setNewAvatar] = useState('cyan');
  const [newPhotoFile, setNewPhotoFile] = useState<File | null>(null);
  const [newPhotoPreview, setNewPhotoPreview] = useState<string>('');
  const [newTerminated, setNewTerminated] = useState(false);
  const [newTerminationDate, setNewTerminationDate] = useState('');
  const [newAccessRevoked, setNewAccessRevoked] = useState(false);
  
  // Emergency & Medical States
  const [newEmergencyName, setNewEmergencyName] = useState('');
  const [newEmergencyPhone, setNewEmergencyPhone] = useState('');
  const [newBloodGroup, setNewBloodGroup] = useState('');
  const [newMedicalConditions, setNewMedicalConditions] = useState('');

  // Missing fields: personal, address, and bank details
  const [newFatherName, setNewFatherName] = useState('');
  const [newMaritalStatus, setNewMaritalStatus] = useState('Un-Married');
  const [newGender, setNewGender] = useState('Male');
  const [newQualification, setNewQualification] = useState('');
  const [newDob, setNewDob] = useState('');
  const [newPan, setNewPan] = useState('');
  const [newPresentAddress, setNewPresentAddress] = useState('');
  const [newPermanentAddress, setNewPermanentAddress] = useState('');
  const [newBankAccountName, setNewBankAccountName] = useState('');
  const [newBankAccountNumber, setNewBankAccountNumber] = useState('');
  const [newBankIfsc, setNewBankIfsc] = useState('');
  const [newPassword, setNewPassword] = useState('');
  
  // Profile Edit States
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [openEditDropdown, setOpenEditDropdown] = useState<'branch' | 'priority' | 'status' | 'avatar' | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmployeeId, setEditEmployeeId] = useState('');
  const [editBranch, setEditBranch] = useState('');
  const [editEsiNumber, setEditEsiNumber] = useState('');
  const [editPfNumber, setEditPfNumber] = useState('');
  const [editAadharNumber, setEditAadharNumber] = useState('');
  const [editStatus, setEditStatus] = useState('');
  const [editJoinedDate, setEditJoinedDate] = useState('');
  const [editSkills, setEditSkills] = useState('');
  const [editEmergencyName, setEditEmergencyName] = useState('');
  const [editEmergencyPhone, setEditEmergencyPhone] = useState('');
  const [editBloodGroup, setEditBloodGroup] = useState('');
  const [editMedicalConditions, setEditMedicalConditions] = useState('');
  const [editAvatar, setEditAvatar] = useState('cyan');
  const [editPhotoFile, setEditPhotoFile] = useState<File | null>(null);
  const [editPhotoPreview, setEditPhotoPreview] = useState<string>('');
  const [editTerminated, setEditTerminated] = useState(false);
  const [editTerminationDate, setEditTerminationDate] = useState('');
  const [editAccessRevoked, setEditAccessRevoked] = useState(false);

  const [editFatherName, setEditFatherName] = useState('');
  const [editMaritalStatus, setEditMaritalStatus] = useState('');
  const [editGender, setEditGender] = useState('');
  const [editQualification, setEditQualification] = useState('');
  const [editDob, setEditDob] = useState('');
  const [editPan, setEditPan] = useState('');
  const [editPresentAddress, setEditPresentAddress] = useState('');
  const [editPermanentAddress, setEditPermanentAddress] = useState('');
  const [editBankAccountName, setEditBankAccountName] = useState('');
  const [editBankAccountNumber, setEditBankAccountNumber] = useState('');
  const [editBankIfsc, setEditBankIfsc] = useState('');
  const [editPassword, setEditPassword] = useState('');

  // Compress image to base64 (fallback when Supabase is unavailable)
  const compressImageToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = (ev) => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const MAX = 256;
          let { width, height } = img;
          if (width > MAX || height > MAX) {
            if (width > height) { height = Math.round((height / width) * MAX); width = MAX; }
            else { width = Math.round((width / height) * MAX); height = MAX; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          canvas.getContext('2d')!.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.8));
        };
        img.src = ev.target!.result as string;
      };
      reader.readAsDataURL(file);
    });

  // Upload employee photo — Supabase Storage first, base64 fallback
  const uploadEmployeePhoto = async (file: File, empId: string): Promise<string> => {
    if (supabase) {
      const ext = file.name.split('.').pop() || 'jpg';
      const path = `team-photos/${empId}-${Date.now()}.${ext}`;
      const { error } = await supabase.storage
        .from('APECERP')
        .upload(path, file, { cacheControl: '3600', upsert: true });
      if (!error) {
        const { data } = supabase.storage.from('APECERP').getPublicUrl(path);
        return data.publicUrl;
      }
    }
    // Fallback: compress & store as base64 in Firestore
    return compressImageToBase64(file);
  };

  const getVerificationUrl = (profile: any) => {
    if (!profile) return '';
    const empId = (profile.employeeId && profile.employeeId !== 'undefined') ? profile.employeeId : profile.id;
    return `${window.location.origin}/profile/${empId}`;
  };
  
  const [isAddingUser, setIsAddingUser] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState<any | null>(null);
  const [openDropdown, setOpenDropdown] = useState<'branch' | 'priority' | 'status' | 'avatar' | null>(null);

  useEffect(() => {
    setShowSensitiveProfileFields(false);
  }, [selectedProfile?.id]);



  const handleSaveProfileChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProfile || !db) return;
    if (!editName.trim() || !editEmail.trim()) {
      alert('Name and Email are required.');
      return;
    }

    const willBeActive = !(editAccessRevoked || editTerminated || editStatus === 'Inactive');
    const normalizedEditPhone = normalizeEmployeePhoneStorage(editPhone);
    if (willBeActive && normalizedEditPhone !== 'N/A') {
      const phoneConflict = findActivePhoneConflict(teamList, normalizedEditPhone, selectedProfile.id);
      if (phoneConflict) {
        alert(
          `Mobile number "${editPhone.trim()}" is already assigned to active employee "${phoneConflict.name || phoneConflict.employeeId}". Each active employee must have a unique mobile number for portal login.`
        );
        return;
      }
    }

    setIsDbActionLoading(true);
    try {
      const formattedSkills = editSkills
        ? editSkills.split(',').map(s => s.trim()).filter(Boolean)
        : [];

      const empId = editEmployeeId.trim() || selectedProfile.employeeId || selectedProfile.id;
      const profileLink = `${window.location.origin}/profile/${empId}`;

      // Upload new photo to Supabase (base64 fallback if unavailable)
      let photoUrl = selectedProfile.photoUrl || '';
      if (editPhotoFile) {
        try { photoUrl = await uploadEmployeePhoto(editPhotoFile, empId); } catch {}
      }

      const updatedFields = {
        name: editName.trim(),
        email: editEmail.trim(),
        role: editRole.trim() || 'Staff Member',
        phone: normalizedEditPhone,
        employeeId: empId,
        branch: editBranch,
        esiNumber: editEsiNumber.trim() || 'N/A',
        pfNumber: editPfNumber.trim() || 'N/A',
        aadharNumber: editAadharNumber.trim() || 'N/A',
        status: (editAccessRevoked || editTerminated) ? 'Inactive' : editStatus,
        terminated: editTerminated,
        isTerminated: editTerminated,
        terminationDate: editTerminated ? editTerminationDate : '',
        accessRevoked: editAccessRevoked,
        isAccessRevoked: editAccessRevoked,
        joinedDate: editJoinedDate,
        skills: formattedSkills,
        avatar: editAvatar,
        photoUrl,
        emergencyName: editEmergencyName.trim() || 'N/A',
        emergencyPhone: editEmergencyPhone.trim() || 'N/A',
        bloodGroup: editBloodGroup || 'N/A',
        medicalConditions: editMedicalConditions.trim() || 'None',
        profileUrl: profileLink,
        fatherName: editFatherName.trim() || 'N/A',
        maritalStatus: editMaritalStatus || 'N/A',
        gender: editGender || 'N/A',
        qualification: editQualification.trim() || 'N/A',
        dob: editDob || 'N/A',
        pan: editPan.trim().toUpperCase() || 'N/A',
        presentAddress: editPresentAddress.trim() || 'N/A',
        permanentAddress: editPermanentAddress.trim() || 'N/A',
        bankAccountName: editBankAccountName.trim() || 'N/A',
        bankAccountNumber: editBankAccountNumber.trim() || 'N/A',
        bankIfsc: editBankIfsc.trim().toUpperCase() || 'N/A',
        password: editPassword.trim(),
        accessRole: editAccessRole
      };

      const fullMergedPayload = {
        ...selectedProfile,
        ...updatedFields,
      };

      await syncEmployeeAcrossSecurityCollections({
        db,
        teamDocId: selectedProfile.id,
        teamPayload: fullMergedPayload,
        isCreate: false,
        activityTitle: 'Profile Updated',
        activityDesc: `Administrative updates saved for "${editName.trim()}" (Role: ${editRole.trim() || 'Staff Member'}) across team, directory, pass & access`,
        activityType: 'settings',
      });

      const adminToken = await auth?.currentUser?.getIdToken().catch(() => null);
      await syncAuthAccessState({
        idToken: adminToken,
        teamDocId: selectedProfile.id,
        authUid: selectedProfile.authUid || selectedProfile.userId || null,
        email: fullMergedPayload.email,
        phone: fullMergedPayload.phone,
        active: willBeActive,
      });

      // Update local state to reflect changes
      setSelectedProfile((prev: any) => ({
        ...prev,
        ...updatedFields
      }));

      setEditPhotoFile(null);
      setIsEditingProfile(false);
      setSelectedProfile(null);
    } catch (err) {
      console.error('Error updating profile:', err);
      alert('Failed to save profile changes. Please try again.');
    } finally {
      setIsDbActionLoading(false);
    }
  };

  // Safety fallback timeout to prevent infinite loading state
  useEffect(() => {
    const timer = setTimeout(() => {
      setIsTeamLoading(false);
    }, 4000);
    return () => clearTimeout(timer);
  }, []);

  // Fetch all team members
  useEffect(() => {
    if (!db || !isAdmin) {
      setIsTeamLoading(false);
      return;
    }

    const unsubTeam = onSnapshot(collection(db, 'team'), (snapshot) => {
      const members = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
      setTeamList(members);
      setIsTeamLoading(false);
    }, (err) => {
      console.error('Team Control listener error:', err);
      setFirestoreError(err.code);
      setIsTeamLoading(false);
    });

    return () => unsubTeam();
  }, [isAdmin, setFirestoreError]);

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName || !newEmail || !db) return;

    const willBeActive = !(newAccessRevoked || newTerminated || newStatus === 'Inactive');
    const normalizedNewPhone = normalizeEmployeePhoneStorage(newPhone);
    const phoneDigits = normalizedNewPhone.replace(/\D/g, '');
    if (newPhone.trim() && normalizedNewPhone !== 'N/A' && phoneDigits.length < 10) {
      alert('Please enter a valid 10-digit mobile number or leave it blank.');
      return;
    }
    if (willBeActive && phoneDigits.length >= 10) {
      const phoneConflict = findActivePhoneConflict(teamList, normalizedNewPhone);
      if (phoneConflict) {
        alert(
          `Mobile number "${newPhone.trim()}" is already assigned to active employee "${phoneConflict.name || phoneConflict.employeeId}". Each active employee must have a unique mobile number for portal login.`
        );
        return;
      }
    }

    setIsDbActionLoading(true);
    try {
      const formattedSkills = newSkills
        ? newSkills.split(',').map(s => s.trim()).filter(Boolean)
        : [];

      const empId = newEmployeeId.trim() || `APEC-${Math.floor(1000 + Math.random() * 9000)}`;
      const profileLink = `${window.location.origin}/profile/${empId}`;

      // Upload photo to Supabase (base64 fallback if unavailable)
      let photoUrl = '';
      if (newPhotoFile) {
        try { photoUrl = await uploadEmployeePhoto(newPhotoFile, empId); } catch {}
      }

      const newTeamRef = doc(collection(db, 'team'));
      const newTeamPayload = {
        name: newName,
        email: newEmail.trim(),
        role: newRole || 'Staff Member',
        accessRole: newAccessRole,
        status: (newAccessRevoked || newTerminated) ? 'Inactive' : newStatus,
        terminated: newTerminated,
        isTerminated: newTerminated,
        terminationDate: newTerminated ? newTerminationDate : '',
        accessRevoked: newAccessRevoked,
        isAccessRevoked: newAccessRevoked,
        phone: normalizedNewPhone,
        employeeId: empId,
        branch: newBranch,
        esiNumber: newEsiNumber.trim() || 'N/A',
        pfNumber: newPfNumber.trim() || 'N/A',
        aadharNumber: newAadharNumber.trim() || 'N/A',
        joinedDate: newJoinedDate,
        skills: formattedSkills,
        avatar: newAvatar,
        photoUrl,
        emergencyName: newEmergencyName.trim() || 'N/A',
        emergencyPhone: newEmergencyPhone.trim() || 'N/A',
        bloodGroup: newBloodGroup || 'N/A',
        medicalConditions: newMedicalConditions.trim() || 'None',
        profileUrl: profileLink,
        fatherName: newFatherName.trim() || 'N/A',
        maritalStatus: newMaritalStatus || 'N/A',
        gender: newGender || 'N/A',
        qualification: newQualification.trim() || 'N/A',
        dob: newDob || 'N/A',
        pan: newPan.trim().toUpperCase() || 'N/A',
        presentAddress: newPresentAddress.trim() || 'N/A',
        permanentAddress: newPermanentAddress.trim() || 'N/A',
        bankAccountName: newBankAccountName.trim() || 'N/A',
        bankAccountNumber: newBankAccountNumber.trim() || 'N/A',
        bankIfsc: newBankIfsc.trim().toUpperCase() || 'N/A',
        password: newPassword.trim()
      };

      await syncEmployeeAcrossSecurityCollections({
        db,
        teamDocId: newTeamRef.id,
        teamPayload: newTeamPayload,
        isCreate: true,
        activityTitle: 'Team member added',
        activityDesc: `"${newName}" was registered across team, directory & badge pass with role "${newRole || 'Staff Member'}" in ${newBranch} Branch`,
        activityType: 'task',
      });

      setNewName('');
      setNewEmail('');
      setNewRole('');
      setNewAccessRole('User');
      setNewStatus('Active');
      setNewPhone('');
      setNewEmployeeId('');
      setNewBranch('Vijayawada');
      setNewEsiNumber('');
      setNewPfNumber('');
      setNewAadharNumber('');
      setNewJoinedDate(new Date().toISOString().slice(0, 10));
      setNewSkills('');
      setNewAvatar('cyan');
      setNewPhotoFile(null);
      setNewPhotoPreview('');
      setNewTerminated(false);
      setNewTerminationDate('');
      setNewAccessRevoked(false);
      setNewEmergencyName('');
      setNewEmergencyPhone('');
      setNewBloodGroup('');
      setNewMedicalConditions('');
      setNewFatherName('');
      setNewMaritalStatus('Un-Married');
      setNewGender('Male');
      setNewQualification('');
      setNewDob('');
      setNewPan('');
      setNewPresentAddress('');
      setNewPermanentAddress('');
      setNewBankAccountName('');
      setNewBankAccountNumber('');
      setNewBankIfsc('');
      setNewPassword('');
      setIsAddingUser(false);
    } catch (err) {
      console.error('Error adding user:', err);
    } finally {
      setIsDbActionLoading(false);
    }
  };


  const handleTogglePriority = async (id: string, currentRole: string, userName: string) => {
    if (!db) return;
    setIsDbActionLoading(true);
    
    // Cycle roles: User -> Admin -> Custom Roles in rolesList -> User
    const roleOrder = ['User', 'Admin', ...rolesList.map((r: any) => r.name)];
    const curIndex = roleOrder.findIndex(r => r.toLowerCase() === currentRole.toLowerCase());
    const nextIndex = curIndex === -1 ? 0 : (curIndex + 1) % roleOrder.length;
    const nextRole = roleOrder[nextIndex];
    
    // Security check: Prevent demoting the last remaining administrator
    const targetMember = teamList.find(m => m.id === id);
    const isTargetAdmin = currentRole.toLowerCase() === 'admin' || [
      'admin@apecpowersolutions.com',
      'managingdirector@apecpowersolutions.com'
    ].includes(targetMember?.email?.toLowerCase());

    if (isTargetAdmin && nextRole.toLowerCase() !== 'admin') {
      const adminCount = teamList.filter(m => 
        m.accessRole === 'Admin' || m.roleType === 'Admin' || [
          'admin@apecpowersolutions.com',
          'managingdirector@apecpowersolutions.com'
        ].includes(m.email?.toLowerCase())
      ).length;

      if (adminCount <= 1) {
        alert('Security Protection: Cannot demote the last remaining Administrator. The ERP system requires at least one active Administrator.');
        setIsDbActionLoading(false);
        return;
      }
    }

    try {
      const mergedMember = {
        ...(targetMember || { id }),
        accessRole: nextRole,
      };
      await syncEmployeeAcrossSecurityCollections({
        db,
        teamDocId: id,
        teamPayload: mergedMember,
        isCreate: false,
        activityTitle: 'User role updated',
        activityDesc: `"${userName}" was assigned to the "${nextRole}" role`,
        activityType: 'settings',
      });
    } catch (err) {
      console.error('Error updating user role:', err);
      alert('Failed to update role cleanly across access collections.');
    } finally {
      setIsDbActionLoading(false);
    }
  };



  const handleToggleStatus = async (id: string, currentStatus: string, userName: string) => {
    if (!db) return;
    setIsDbActionLoading(true);
    const nextStatus = currentStatus === 'Inactive' ? 'Active' : 'Inactive';
    const nextBlocked = nextStatus === 'Inactive';
    const targetMember = teamList.find(m => m.id === id) || { id };
    try {
      await syncEmployeeAcrossSecurityCollections({
        db,
        teamDocId: id,
        teamPayload: {
          ...targetMember,
          status: nextStatus,
          accessRevoked: nextBlocked,
          isAccessRevoked: nextBlocked,
        },
        isCreate: false,
        activityTitle: nextBlocked ? 'Portal Access Blocked (Inactive)' : 'Portal Access Restored (Active)',
        activityDesc: `"${userName}" status was changed to ${nextStatus}`,
        activityType: 'settings',
      });
      const adminToken = await auth?.currentUser?.getIdToken().catch(() => null);
      await syncAuthAccessState({
        idToken: adminToken,
        teamDocId: id,
        authUid: targetMember.authUid || targetMember.userId || null,
        email: targetMember.email || null,
        phone: targetMember.phone || null,
        active: !nextBlocked,
      });
    } catch (err) {
      console.error('Error updating user status:', err);
      alert('Failed to update user status cleanly.');
    } finally {
      setIsDbActionLoading(false);
    }
  };

  const handleToggleRevokeAccess = async (id: string, currentRevoked: boolean, userName: string) => {
    if (!db) return;
    setIsDbActionLoading(true);
    const nextRevoked = !currentRevoked;
    const targetMember = teamList.find(m => m.id === id) || selectedProfile || { id };
    try {
      await syncEmployeeAcrossSecurityCollections({
        db,
        teamDocId: id,
        teamPayload: {
          ...targetMember,
          accessRevoked: nextRevoked,
          isAccessRevoked: nextRevoked,
          status: nextRevoked ? 'Inactive' : 'Active',
        },
        isCreate: false,
        activityTitle: nextRevoked ? 'Portal Access Revoked' : 'Portal Access Restored',
        activityDesc: `Access for "${userName}" was ${nextRevoked ? 'revoked' : 'restored'} by admin`,
        activityType: 'settings',
      });

      const adminToken = await auth?.currentUser?.getIdToken().catch(() => null);
      await syncAuthAccessState({
        idToken: adminToken,
        teamDocId: id,
        authUid: targetMember.authUid || targetMember.userId || null,
        email: targetMember.email || null,
        phone: targetMember.phone || null,
        active: !nextRevoked,
      });

      setSelectedProfile((prev: any) => {
        if (prev && prev.id === id) {
          return {
            ...prev,
            accessRevoked: nextRevoked,
            isAccessRevoked: nextRevoked,
            status: nextRevoked ? 'Inactive' : 'Active'
          };
        }
        return prev;
      });
    } catch (err) {
      console.error('Error toggling revoke access:', err);
      alert('Failed to update access status. Please try again.');
    } finally {
      setIsDbActionLoading(false);
    }
  };

  const handleDeleteUser = async (id: string, userName: string) => {
    if (!db) return;

    const targetMember = teamList.find(m => m.id === id);
    if (!targetMember) return;

    // Security check: Prevent deleting own currently active administrator account
    if (currentEmail && targetMember.email?.toLowerCase() === currentEmail.toLowerCase()) {
      alert('Security Protection: You cannot delete your own currently active administrator account.');
      return;
    }

    // Security check: Prevent deleting the last remaining administrator
    const isTargetAdmin = targetMember.accessRole === 'Admin' || targetMember.roleType === 'Admin' || [
      'admin@apecpowersolutions.com',
      'managingdirector@apecpowersolutions.com'
    ].includes(targetMember.email?.toLowerCase());

    if (isTargetAdmin) {
      const adminCount = teamList.filter(m => 
        m.accessRole === 'Admin' || m.roleType === 'Admin' || [
          'admin@apecpowersolutions.com',
          'managingdirector@apecpowersolutions.com'
        ].includes(m.email?.toLowerCase())
      ).length;

      if (adminCount <= 1) {
        alert('Security Protection: Cannot delete the last remaining Administrator. The ERP system requires at least one active Administrator.');
        return;
      }
    }

    if (!window.confirm(`Are you sure you want to revoke access and delete user "${userName}"?`)) return;

    setIsDbActionLoading(true);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'team', id));
      batch.delete(doc(db, 'team_directory', id));
      if (targetMember.employeeId) {
        batch.set(
          doc(db, 'public_employee_passes', String(targetMember.employeeId).trim()),
          {
            status: 'Inactive',
            accessRevoked: true,
            terminated: true,
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );
      }
      const linkedUids = new Set<string>();
      const directUid = String(targetMember.authUid || targetMember.userId || '').trim();
      if (directUid) linkedUids.add(directUid);
      try {
        const uaSnap = await getDocs(query(collection(db, 'user_access'), where('teamDocId', '==', id)));
        uaSnap.docs.forEach((d) => linkedUids.add(d.id));
      } catch {}
      for (const uid of linkedUids) {
        batch.set(
          doc(db, 'user_access', uid),
          { active: false, updatedAt: new Date().toISOString() },
          { merge: true }
        );
      }
      batch.set(doc(collection(db, 'activities')), {
        title: 'Access credentials revoked',
        desc: `"${userName}" was removed from team & directory while preserving attendance audit history`,
        type: 'settings',
        timestamp: Timestamp.now()
      });
      await batch.commit();

      const adminToken = await auth?.currentUser?.getIdToken().catch(() => null);
      await syncAuthAccessState({
        idToken: adminToken,
        teamDocId: id,
        authUid: directUid || Array.from(linkedUids)[0] || null,
        email: targetMember.email || null,
        phone: targetMember.phone || null,
        active: false,
      });
    } catch (err) {
      console.error('Error deleting user:', err);
      alert('Failed to revoke user cleanly across security collections.');
    } finally {
      setIsDbActionLoading(false);
    }
  };

  // Gatekeeping page view
  if (!isAdmin && !userPermissions?.viewTeamControl) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center h-[calc(100vh-250px)]">
        <div className="w-16 h-16 rounded-full bg-rose-955/20 border border-rose-500/20 flex items-center justify-center text-rose-500 mb-6 shadow-[0_0_20px_rgba(244,63,94,0.15)] animate-pulse">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h3 className="text-xl font-bold text-slate-100">Restricted Operations Terminal</h3>
        <p className="text-xs text-slate-400 mt-2 max-w-sm leading-relaxed">
          Access denied. The User Management console requires administrative credentials. Contact the managing director to configure access roles.
        </p>
      </div>
    );
  }

  if (isTeamLoading) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-[#070a13]/50 backdrop-blur-sm z-30">
        <Loader2 className="w-10 h-10 animate-spin text-cyan-400" />
      </div>
    );
  }

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
      className="space-y-6"
    >
      {openDropdown && (
        <div className="fixed inset-0 z-20 cursor-default" onClick={() => setOpenDropdown(null)} />
      )}
      {openEditDropdown && (
        <div className="fixed inset-0 z-20 cursor-default" onClick={() => setOpenEditDropdown(null)} />
      )}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h3 className="text-xl font-bold text-slate-100">Team Control Panel</h3>
          <p className="text-xs text-slate-400 mt-1">Configure credentials, access priorities, and security roles</p>
        </div>
        
        {!isAddingUser && !isEditingProfile && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                if (!db) return;
                setIsDbActionLoading(true);
                try {
                  const res = await reconcileAllTeamProjections(db);
                  alert(`Synced ${res.teamCount} directory/pass projections (${res.userAccessSyncedCount} linked user_access records updated).`);
                } catch (err) {
                  console.error('Projection sync error:', err);
                  alert('Failed to sync directory projections. Verify Admin permissions.');
                } finally {
                  setIsDbActionLoading(false);
                }
              }}
              disabled={isDbActionLoading}
              className="px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-all disabled:opacity-50 cursor-pointer"
            >
              <Shield className="w-4 h-4 text-cyan-400" />
              Sync Directory Projections
            </button>
            <button 
              type="button"
              onClick={() => setIsAddingUser(true)}
              disabled={isDbActionLoading}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-cyan-400 hover:from-cyan-400 hover:to-cyan-300 text-slate-950 text-xs font-bold flex items-center gap-1.5 transition-all shadow-[0_4px_12px_rgba(6,182,212,0.15)] hover:shadow-lg disabled:opacity-50 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              Add Team Member
            </button>
          </div>
        )}

        {(isAddingUser || isEditingProfile) && (
          <button 
            type="button"
            onClick={() => {
              setIsAddingUser(false);
              setIsEditingProfile(false);
              setSelectedProfile(null);
            }}
            disabled={isDbActionLoading}
            className="px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-300 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <ArrowRight className="w-3.5 h-3.5 rotate-180" />
            {isAddingUser ? 'Back to Registry' : 'Back to Profile'}
          </button>
        )}
      </div>

      <AnimatePresence mode="wait">
        {isAddingUser ? (
          <motion.div 
            key="user-form"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="w-full max-w-5xl glass-card p-6 rounded-[2rem] relative overflow-hidden shadow-[0_12px_40px_rgba(0,0,0,0.3)] mx-auto"
          >
            <h4 className="text-sm font-bold text-slate-100 mb-4 flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-cyan-400" />
              Register Operations Account
            </h4>
            <form onSubmit={handleAddUser} className="space-y-6">
              {/* Section 1: Profile Identity */}
              <div className="space-y-3 p-4 bg-slate-950/20 rounded-xl border border-white/5">
                <h5 className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest border-b border-slate-900/60 pb-1.5 mb-3">
                  1. Profile Identity
                </h5>
                <div className="flex gap-6">
                  {/* Photo Upload */}
                  <div className="flex flex-col items-center gap-2 shrink-0">
                    <div className="relative w-20 h-20 rounded-xl overflow-hidden border-2 border-dashed border-slate-700 hover:border-cyan-500/50 transition-colors group cursor-pointer bg-slate-950/40">
                      {newPhotoPreview ? (
                        <img src={newPhotoPreview} alt="Preview" className="w-full h-full object-cover" />
                      ) : (
                        <div className="flex flex-col items-center justify-center w-full h-full gap-1 text-slate-500 group-hover:text-cyan-400 transition-colors">
                          <Camera className="w-6 h-6" />
                          <span className="text-[8px] font-bold uppercase tracking-wider">Photo</span>
                        </div>
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        className="absolute inset-0 opacity-0 cursor-pointer"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            setNewPhotoFile(file);
                            setNewPhotoPreview(URL.createObjectURL(file));
                          }
                        }}
                      />
                    </div>
                    <span className="text-[8px] text-slate-500 font-mono uppercase tracking-wider text-center">Click to<br/>upload</span>
                  </div>
                  {/* Text fields */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 flex-1">
                    <div className="space-y-1">
                      <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Full Name</label>
                      <input 
                        type="text" 
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder="e.g. Rahul Sharma"
                        required
                        className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Email Address</label>
                      <input 
                        type="email" 
                        value={newEmail}
                        onChange={(e) => setNewEmail(e.target.value)}
                        placeholder="e.g. rahul@apec.com"
                        required
                        className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Phone Number</label>
                      <input 
                        type="tel" 
                        value={newPhone}
                        onChange={(e) => setNewPhone(e.target.value)}
                        placeholder="e.g. +91 98765 43210"
                        className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Section 2: Role, Branch & IDs */}
              <div className="space-y-3 p-4 bg-slate-950/20 rounded-xl border border-white/5">
                <h5 className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest border-b border-slate-900/60 pb-1.5 mb-3">
                  2. Role, Branch & IDs
                </h5>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Role Description</label>
                    <input 
                      type="text" 
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value)}
                      placeholder="e.g. Lead Technician"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    />
                  </div>
                  <div className="space-y-1 relative">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Branch</label>
                    <button
                      type="button"
                      onClick={() => setOpenDropdown(openDropdown === 'branch' ? null : 'branch')}
                      className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:border-cyan-500/50 text-xs flex justify-between items-center transition-all shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)] focus:ring-1 focus:ring-cyan-500/10 cursor-pointer text-left"
                    >
                      <span>{newBranch}</span>
                      <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-200 ${openDropdown === 'branch' ? 'rotate-180' : ''}`} />
                    </button>
                    <AnimatePresence>
                      {openDropdown === 'branch' && (
                        <motion.div
                          initial={{ opacity: 0, y: 5 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 5 }}
                          className="absolute z-30 w-full mt-1 bg-[#090d16]/95 backdrop-blur-md border border-white/10 rounded-xl shadow-2xl overflow-hidden p-1 space-y-0.5"
                        >
                          {[
                            "Vijayawada",
                            "Karimnagar",
                            "Hyderabad",
                            "Visakhapatnam",
                            "Tirupati"
                          ].map((branch) => (
                            <button
                              key={branch}
                              type="button"
                              onClick={() => {
                                setNewBranch(branch);
                                setOpenDropdown(null);
                              }}
                              className={`w-full text-left px-3 py-2 text-xs rounded-lg transition-colors flex items-center justify-between ${
                                newBranch === branch 
                                  ? 'bg-cyan-500/10 text-cyan-400 font-semibold' 
                                  : 'text-slate-300 hover:bg-slate-800/40 hover:text-slate-100'
                              }`}
                            >
                              <span>{branch}</span>
                              {newBranch === branch && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />}
                            </button>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Employee ID</label>
                    <input 
                      type="text" 
                      value={newEmployeeId}
                      onChange={(e) => setNewEmployeeId(e.target.value)}
                      placeholder="APEC-2026-042 (Optional)"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">ESI Number</label>
                    <input 
                      type="text" 
                      value={newEsiNumber}
                      onChange={(e) => setNewEsiNumber(e.target.value)}
                      placeholder="e.g. 31123456780001001"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">PF Number</label>
                    <input 
                      type="text" 
                      value={newPfNumber}
                      onChange={(e) => setNewPfNumber(e.target.value)}
                      placeholder="e.g. AP/HYD/1234567/890"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Aadhar Number</label>
                    <input 
                      type="text" 
                      value={newAadharNumber}
                      onChange={(e) => setNewAadharNumber(e.target.value)}
                      placeholder="e.g. 1234 5678 9012"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: Access Control & Skills */}
              <div className="space-y-3 p-4 bg-slate-950/20 rounded-xl border border-white/5">
                <h5 className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest border-b border-slate-900/60 pb-1.5 mb-3">
                  3. Access Control & Skills
                </h5>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Joined Date</label>
                    <input 
                      type="date" 
                      value={newJoinedDate}
                      onChange={(e) => setNewJoinedDate(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Skills & Certifications</label>
                    <input 
                      type="text" 
                      value={newSkills}
                      onChange={(e) => setNewSkills(e.target.value)}
                      placeholder="e.g. HV Licensing, First Aid"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    />
                  </div>
                </div>

                  <div className="space-y-1 relative">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Access Priority</label>
                    <button
                      type="button"
                      onClick={() => setOpenDropdown(openDropdown === 'priority' ? null : 'priority')}
                      className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:border-cyan-500/50 text-xs flex justify-between items-center transition-all shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)] focus:ring-1 focus:ring-cyan-500/10 cursor-pointer text-left"
                    >
                      <span>
                        {newAccessRole === 'Admin' 
                          ? 'Admin (Full)' 
                          : newAccessRole === 'User' 
                            ? 'User (Standard)' 
                            : `${newAccessRole} (Custom)`}
                      </span>
                      <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-200 ${openDropdown === 'priority' ? 'rotate-180' : ''}`} />
                    </button>
                    <AnimatePresence>
                      {openDropdown === 'priority' && (
                        <motion.div
                          initial={{ opacity: 0, y: 5 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 5 }}
                          className="absolute z-30 w-full mt-1 bg-[#090d16]/95 backdrop-blur-md border border-white/10 rounded-xl shadow-2xl overflow-hidden p-1 space-y-0.5"
                        >
                          {[
                            { value: 'User', label: 'User (Standard)' },
                            { value: 'Admin', label: 'Admin (Full)' },
                            ...rolesList.map((r: any) => ({ value: r.name, label: `${r.name} (Custom)` }))
                          ].map((role) => (
                            <button
                              key={role.value}
                              type="button"
                              onClick={() => {
                                setNewAccessRole(role.value);
                                setOpenDropdown(null);
                              }}
                              className={`w-full text-left px-3 py-2 text-xs rounded-lg transition-colors flex items-center justify-between ${
                                newAccessRole === role.value 
                                  ? 'bg-cyan-500/10 text-cyan-400 font-semibold' 
                                  : 'text-slate-300 hover:bg-slate-800/40 hover:text-slate-100'
                              }`}
                            >
                              <span>{role.label}</span>
                              {newAccessRole === role.value && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />}
                            </button>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                  <div className="space-y-1 relative">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Status</label>
                    <button
                      type="button"
                      onClick={() => setOpenDropdown(openDropdown === 'status' ? null : 'status')}
                      className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:border-cyan-500/50 text-xs flex justify-between items-center transition-all shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)] focus:ring-1 focus:ring-cyan-500/10 cursor-pointer text-left"
                    >
                      <span>{newStatus}</span>
                      <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-200 ${openDropdown === 'status' ? 'rotate-180' : ''}`} />
                    </button>
                    <AnimatePresence>
                      {openDropdown === 'status' && (
                        <motion.div
                          initial={{ opacity: 0, y: 5 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 5 }}
                          className="absolute z-30 w-full mt-1 bg-[#090d16]/95 backdrop-blur-md border border-white/10 rounded-xl shadow-2xl overflow-hidden p-1 space-y-0.5"
                        >
                          {["Active", "Site Visit", "On Leave", "Inactive"].map((statusVal) => (
                            <button
                              key={statusVal}
                              type="button"
                              onClick={() => {
                                setNewStatus(statusVal);
                                setOpenDropdown(null);
                              }}
                              className={`w-full text-left px-3 py-2 text-xs rounded-lg transition-colors flex items-center justify-between ${
                                newStatus === statusVal 
                                  ? 'bg-cyan-500/10 text-cyan-400 font-semibold' 
                                  : 'text-slate-300 hover:bg-slate-800/40 hover:text-slate-100'
                              }`}
                            >
                              <span>{statusVal}</span>
                              {newStatus === statusVal && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />}
                            </button>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">
                      Route / Avatar Color
                    </label>
                    {/* Preview button */}
                    <div
                      className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2.5 px-3.5 text-xs flex items-center gap-2 cursor-default"
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/10"
                        style={{ backgroundColor: getAvatarTheme(newAvatar).hex }}
                      />
                      <span className="capitalize">{getAvatarTheme(newAvatar).label}</span>
                    </div>
                    {/* Swatch grid */}
                    <div className="grid grid-cols-5 gap-2 pt-2">
                      {AVATAR_THEMES.map((theme) => (
                        <button
                          key={theme.value}
                          type="button"
                          title={theme.label}
                          onClick={() => setNewAvatar(theme.value)}
                          className={`group flex flex-col items-center gap-1 p-1 rounded-lg transition-all ${
                            newAvatar === theme.value
                              ? 'bg-white/10 ring-2 ring-white/30'
                              : 'hover:bg-white/5'
                          }`}
                        >
                          <span
                            className="w-6 h-6 rounded-full border-2 transition-transform group-hover:scale-110"
                            style={{
                              backgroundColor: theme.hex + '33',
                              borderColor: theme.hex,
                            }}
                          />
                          <span className="text-[8px] text-slate-400 leading-none truncate w-full text-center">{theme.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Terminated Toggle & Date of Termination */}
                  <div className={`col-span-full p-4 rounded-xl border transition-all ${
                    newTerminated 
                      ? 'bg-rose-950/20 border-rose-500/40 shadow-[0_0_15px_rgba(244,63,94,0.1)]' 
                      : 'bg-slate-950/40 border-slate-800/80'
                  }`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-100 uppercase tracking-wider">Terminated</span>
                          {newTerminated && (
                            <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-widest bg-rose-500/20 text-rose-400 border border-rose-500/30">
                              Terminated
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          Toggle if employee is terminated. QR profile scan will only display employee name, employee ID, and termination notice.
                        </p>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={newTerminated}
                        onClick={() => {
                          const next = !newTerminated;
                          setNewTerminated(next);
                          if (next && !newTerminationDate) {
                            setNewTerminationDate(new Date().toISOString().slice(0, 10));
                          }
                        }}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-rose-500/30 ${
                          newTerminated ? 'bg-rose-600' : 'bg-slate-800'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                            newTerminated ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {newTerminated && (
                      <div className="mt-3 pt-3 border-t border-rose-500/20 grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[10px] font-semibold text-rose-300 uppercase tracking-wider block ml-1">
                            Date of Termination <span className="text-rose-400">*</span>
                          </label>
                          <input 
                            type="date"
                            value={newTerminationDate}
                            onChange={(e) => setNewTerminationDate(e.target.value)}
                            required={newTerminated}
                            className="w-full bg-slate-950/80 border border-rose-500/40 focus:border-rose-500 text-slate-100 rounded-xl py-2 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-rose-500/20 transition-all"
                          />
                        </div>
                        <div className="flex items-end">
                          <p className="text-[10px] text-rose-300/80 italic font-mono pb-2">
                            QR scan notice: "Employee terminated from APEC Power Solutions Pvt. Ltd. on {newTerminationDate || '...'}"
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Revoke Access Toggle */}
                  <div className={`col-span-full p-4 rounded-xl border transition-all ${
                    newAccessRevoked 
                      ? 'bg-amber-955/20 border-amber-500/40 shadow-[0_0_15px_rgba(245,158,11,0.1)]' 
                      : 'bg-slate-950/40 border-slate-800/80'
                  }`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-100 uppercase tracking-wider">Revoke Access</span>
                          {newAccessRevoked && (
                            <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-widest bg-amber-500/20 text-amber-400 border border-amber-500/30">
                              Access Revoked
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          Toggle to immediately prevent this account from logging into the portal and mobile application.
                        </p>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={newAccessRevoked}
                        onClick={() => setNewAccessRevoked(!newAccessRevoked)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-amber-500/30 ${
                          newAccessRevoked ? 'bg-amber-600' : 'bg-slate-800'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                            newAccessRevoked ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

              </div>

              {/* Section 4: Health & Emergency Credentials */}
              <div className="space-y-3 p-4 bg-slate-950/20 rounded-xl border border-white/5">
                <h5 className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest border-b border-slate-900/60 pb-1.5 mb-3">
                  4. Health & Emergency Credentials
                </h5>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Emergency Contact Name</label>
                    <input 
                      type="text" 
                      value={newEmergencyName}
                      onChange={(e) => setNewEmergencyName(e.target.value)}
                      placeholder="e.g. Jane Doe (Spouse)"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Emergency Contact Phone</label>
                    <input 
                      type="text" 
                      value={newEmergencyPhone}
                      onChange={(e) => setNewEmergencyPhone(e.target.value)}
                      placeholder="e.g. +91 98765 43210"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Blood Group</label>
                    <select
                      value={newBloodGroup}
                      onChange={(e) => setNewBloodGroup(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2.5 px-3.5 text-slate-200 focus:outline-none focus:border-cyan-500/50 text-xs cursor-pointer shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    >
                      <option value="">Select Blood Group...</option>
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
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Medical Conditions / Notes</label>
                    <input 
                      type="text" 
                      value={newMedicalConditions}
                      onChange={(e) => setNewMedicalConditions(e.target.value)}
                      placeholder="e.g. Peanut allergy, Asthma, None"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    />
                  </div>
                </div>
              </div>

              {/* Section 5: Personal Details */}
              <div className="space-y-3 p-4 bg-slate-950/20 rounded-xl border border-white/5">
                <h5 className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest border-b border-slate-900/60 pb-1.5 mb-3">
                  5. Personal Details
                </h5>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Father's Name</label>
                    <input 
                      type="text" 
                      value={newFatherName}
                      onChange={(e) => setNewFatherName(e.target.value)}
                      placeholder="e.g. Rama Swamy"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Gender</label>
                    <select
                      value={newGender}
                      onChange={(e) => setNewGender(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2.5 px-3.5 text-slate-200 focus:outline-none focus:border-cyan-500/50 text-xs cursor-pointer shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)] bg-[#090d16]"
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Date of Birth</label>
                    <input 
                      type="text" 
                      value={newDob}
                      onChange={(e) => setNewDob(e.target.value)}
                      placeholder="YYYY-MM-DD"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Marital Status</label>
                    <select
                      value={newMaritalStatus}
                      onChange={(e) => setNewMaritalStatus(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2.5 px-3.5 text-slate-200 focus:outline-none focus:border-cyan-500/50 text-xs cursor-pointer shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)] bg-[#090d16]"
                    >
                      <option value="Married">Married</option>
                      <option value="Un-Married">Un-Married</option>
                    </select>
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Qualification</label>
                    <input 
                      type="text" 
                      value={newQualification}
                      onChange={(e) => setNewQualification(e.target.value)}
                      placeholder="e.g. B.Tech / ITI Electrician"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    />
                  </div>
                </div>
              </div>

              {/* Section 6: Address Details */}
              <div className="space-y-3 p-4 bg-slate-950/20 rounded-xl border border-white/5">
                <h5 className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest border-b border-slate-900/60 pb-1.5 mb-3">
                  6. Address Details
                </h5>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Present Address</label>
                    <textarea 
                      value={newPresentAddress}
                      onChange={(e) => setNewPresentAddress(e.target.value)}
                      placeholder="Current residence address"
                      rows={2}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)] resize-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Permanent Address</label>
                    <textarea 
                      value={newPermanentAddress}
                      onChange={(e) => setNewPermanentAddress(e.target.value)}
                      placeholder="Permanent address (as in Aadhaar)"
                      rows={2}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)] resize-none"
                    />
                  </div>
                </div>
              </div>

              {/* Section 7: Bank Account Details */}
              <div className="space-y-3 p-4 bg-slate-950/20 rounded-xl border border-white/5">
                <h5 className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest border-b border-slate-900/60 pb-1.5 mb-3">
                  7. Bank Account Details & Identity
                </h5>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">PAN Card Number</label>
                    <input 
                      type="text" 
                      value={newPan}
                      onChange={(e) => setNewPan(e.target.value)}
                      placeholder="e.g. ABCDE1234F"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)] uppercase"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Bank Account Name</label>
                    <input 
                      type="text" 
                      value={newBankAccountName}
                      onChange={(e) => setNewBankAccountName(e.target.value)}
                      placeholder="As per bank record"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Account Number</label>
                    <input 
                      type="text" 
                      value={newBankAccountNumber}
                      onChange={(e) => setNewBankAccountNumber(e.target.value)}
                      placeholder="Bank Account No"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Bank IFSC Code</label>
                    <input 
                      type="text" 
                      value={newBankIfsc}
                      onChange={(e) => setNewBankIfsc(e.target.value)}
                      placeholder="IFSC Code"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)] uppercase"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Portal Login Password</label>
                    <input 
                      type="password" 
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Min 6 characters"
                      required
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all placeholder:text-slate-600 shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    />
                  </div>
                </div>
              </div>


              <div className="pt-2">
                <button
                  type="submit"
                  disabled={isDbActionLoading}
                  className="w-full py-3.5 bg-gradient-to-r from-cyan-500 to-cyan-400 hover:from-cyan-400 hover:to-cyan-300 text-slate-950 rounded-xl text-xs font-bold uppercase tracking-wider shadow-[0_4px_14px_rgba(6,182,212,0.2)] hover:shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isDbActionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Register Team Member'}
                </button>
              </div>
            </form>
          </motion.div>
        ) : isEditingProfile && selectedProfile ? (
          <motion.div 
            key="edit-form"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="w-full max-w-5xl glass-card p-6 rounded-[2rem] relative overflow-hidden shadow-[0_12px_40px_rgba(0,0,0,0.3)] mx-auto"
          >
            <h4 className="text-sm font-bold text-slate-100 mb-4 flex items-center gap-2">
              <Edit className="w-4 h-4 text-cyan-400" />
              Edit Operations Account: {selectedProfile.name}
            </h4>
            <form onSubmit={handleSaveProfileChanges} className="space-y-6">
              {/* Section 1: Profile Identity */}
              <div className="space-y-3 p-4 bg-slate-950/20 rounded-xl border border-white/5">
                <h5 className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest border-b border-slate-900/60 pb-1.5 mb-3">
                  1. Profile Identity
                </h5>
                <div className="flex gap-6">
                  {/* Photo Upload */}
                  <div className="flex flex-col items-center gap-2 shrink-0">
                    <div className="relative w-20 h-20 rounded-xl overflow-hidden border-2 border-dashed border-slate-700 hover:border-cyan-500/50 transition-colors group cursor-pointer bg-slate-950/40">
                      {editPhotoPreview ? (
                        <img src={editPhotoPreview} alt="Preview" className="w-full h-full object-cover" />
                      ) : (
                        <div className="flex flex-col items-center justify-center w-full h-full gap-1 text-slate-500 group-hover:text-cyan-400 transition-colors">
                          <Camera className="w-6 h-6" />
                          <span className="text-[8px] font-bold uppercase tracking-wider">Photo</span>
                        </div>
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        className="absolute inset-0 opacity-0 cursor-pointer"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            setEditPhotoFile(file);
                            setEditPhotoPreview(URL.createObjectURL(file));
                          }
                        }}
                      />
                    </div>
                    <span className="text-[8px] text-slate-500 font-mono uppercase tracking-wider text-center">Click to<br/>upload</span>
                  </div>
                  {/* Text fields */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 flex-1">
                    <div className="space-y-1">
                      <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Full Name</label>
                      <input 
                        type="text" 
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        required
                        className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Email Address</label>
                      <input 
                        type="email" 
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        required
                        className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Phone Number</label>
                      <input 
                        type="tel" 
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Section 2: Role, Branch & IDs */}
              <div className="space-y-3 p-4 bg-slate-950/20 rounded-xl border border-white/5">
                <h5 className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest border-b border-slate-900/60 pb-1.5 mb-3">
                  2. Role, Branch & IDs
                </h5>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Role Description</label>
                    <input 
                      type="text" 
                      value={editRole}
                      onChange={(e) => setEditRole(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                    />
                  </div>
                  <div className="space-y-1 relative">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Branch</label>
                    <button
                      type="button"
                      onClick={() => setOpenEditDropdown(openEditDropdown === 'branch' ? null : 'branch')}
                      className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:border-cyan-500/50 text-xs flex justify-between items-center transition-all shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)] focus:ring-1 focus:ring-cyan-500/10 cursor-pointer text-left"
                    >
                      <span>{editBranch}</span>
                      <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-200 ${openEditDropdown === 'branch' ? 'rotate-180' : ''}`} />
                    </button>
                    <AnimatePresence>
                      {openEditDropdown === 'branch' && (
                        <motion.div
                          initial={{ opacity: 0, y: 5 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 5 }}
                          className="absolute z-30 w-full mt-1 bg-[#090d16]/95 backdrop-blur-md border border-white/10 rounded-xl shadow-2xl overflow-hidden p-1 space-y-0.5"
                        >
                          {[
                            "Vijayawada",
                            "Karimnagar",
                            "Hyderabad",
                            "Visakhapatnam",
                            "Tirupati"
                          ].map((branch) => (
                            <button
                              key={branch}
                              type="button"
                              onClick={() => {
                                setEditBranch(branch);
                                setOpenEditDropdown(null);
                              }}
                              className={`w-full text-left px-3 py-2 text-xs rounded-lg transition-colors flex items-center justify-between ${
                                editBranch === branch 
                                  ? 'bg-cyan-500/10 text-cyan-400 font-semibold' 
                                  : 'text-slate-300 hover:bg-slate-800/40 hover:text-slate-100'
                              }`}
                            >
                               <span>{branch}</span>
                               {editBranch === branch && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />}
                            </button>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Employee ID</label>
                    <input 
                      type="text" 
                      value={editEmployeeId}
                      onChange={(e) => setEditEmployeeId(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">ESI Number</label>
                    <input 
                      type="text" 
                      value={editEsiNumber}
                      onChange={(e) => setEditEsiNumber(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">PF Number</label>
                    <input 
                      type="text" 
                      value={editPfNumber}
                      onChange={(e) => setEditPfNumber(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Aadhar Number</label>
                    <input 
                      type="text" 
                      value={editAadharNumber}
                      onChange={(e) => setEditAadharNumber(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: Access Control & Skills */}
              <div className="space-y-3 p-4 bg-slate-950/20 rounded-xl border border-white/5">
                <h5 className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest border-b border-slate-900/60 pb-1.5 mb-3">
                  3. Access Control & Skills
                </h5>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Joined Date</label>
                    <input 
                      type="date" 
                      value={editJoinedDate}
                      onChange={(e) => setEditJoinedDate(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Skills & Certifications</label>
                    <input 
                      type="text" 
                      value={editSkills}
                      onChange={(e) => setEditSkills(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="space-y-1 relative">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Access Priority</label>
                    <button
                      type="button"
                      onClick={() => setOpenEditDropdown(openEditDropdown === 'priority' ? null : 'priority')}
                      className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:border-cyan-500/50 text-xs flex justify-between items-center transition-all shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)] focus:ring-1 focus:ring-cyan-500/10 cursor-pointer text-left"
                    >
                      <span>
                        {editAccessRole === 'Admin' 
                          ? 'Admin (Full)' 
                          : editAccessRole === 'User' 
                            ? 'User (Standard)' 
                            : `${editAccessRole} (Custom)`}
                      </span>
                      <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-200 ${openEditDropdown === 'priority' ? 'rotate-180' : ''}`} />
                    </button>
                    <AnimatePresence>
                      {openEditDropdown === 'priority' && (
                        <motion.div
                          initial={{ opacity: 0, y: 5 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 5 }}
                          className="absolute z-30 w-full mt-1 bg-[#090d16]/95 backdrop-blur-md border border-white/10 rounded-xl shadow-2xl overflow-hidden p-1 space-y-0.5"
                        >
                          {[
                            { value: 'User', label: 'User (Standard)' },
                            { value: 'Admin', label: 'Admin (Full)' },
                            ...rolesList.map((r: any) => ({ value: r.name, label: `${r.name} (Custom)` }))
                          ].map((role) => (
                            <button
                              key={role.value}
                              type="button"
                              onClick={() => {
                                setEditAccessRole(role.value);
                                setOpenEditDropdown(null);
                              }}
                              className={`w-full text-left px-3 py-2 text-xs rounded-lg transition-colors flex items-center justify-between ${
                                editAccessRole === role.value 
                                  ? 'bg-cyan-500/10 text-cyan-400 font-semibold' 
                                  : 'text-slate-300 hover:bg-slate-800/40 hover:text-slate-100'
                              }`}
                            >
                              <span>{role.label}</span>
                              {editAccessRole === role.value && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />}
                            </button>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                  <div className="space-y-1 relative">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Status</label>
                    <button
                      type="button"
                      onClick={() => setOpenEditDropdown(openEditDropdown === 'status' ? null : 'status')}
                      className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:border-cyan-500/50 text-xs flex justify-between items-center transition-all shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)] focus:ring-1 focus:ring-cyan-500/10 cursor-pointer text-left"
                    >
                      <span>{editStatus}</span>
                      <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-200 ${openEditDropdown === 'status' ? 'rotate-180' : ''}`} />
                    </button>
                    <AnimatePresence>
                      {openEditDropdown === 'status' && (
                        <motion.div
                          initial={{ opacity: 0, y: 5 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 5 }}
                          className="absolute z-30 w-full mt-1 bg-[#090d16]/95 backdrop-blur-md border border-white/10 rounded-xl shadow-2xl overflow-hidden p-1 space-y-0.5"
                        >
                          {["Active", "Site Visit", "On Leave", "Inactive"].map((statusVal) => (
                            <button
                              key={statusVal}
                              type="button"
                              onClick={() => {
                                setEditStatus(statusVal);
                                setOpenEditDropdown(null);
                              }}
                              className={`w-full text-left px-3 py-2 text-xs rounded-lg transition-colors flex items-center justify-between ${
                                editStatus === statusVal 
                                  ? 'bg-cyan-500/10 text-cyan-400 font-semibold' 
                                  : 'text-slate-300 hover:bg-slate-800/40 hover:text-slate-100'
                              }`}
                            >
                              <span>{statusVal}</span>
                              {editStatus === statusVal && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />}
                            </button>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">
                      Route / Avatar Color
                    </label>
                    {/* Preview */}
                    <div className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2.5 px-3.5 text-xs flex items-center gap-2">
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/10"
                        style={{ backgroundColor: getAvatarTheme(editAvatar).hex }}
                      />
                      <span className="capitalize">{getAvatarTheme(editAvatar).label}</span>
                    </div>
                    {/* Swatch grid */}
                    <div className="grid grid-cols-5 gap-2 pt-2">
                      {AVATAR_THEMES.map((theme) => (
                        <button
                          key={theme.value}
                          type="button"
                          title={theme.label}
                          onClick={() => setEditAvatar(theme.value)}
                          className={`group flex flex-col items-center gap-1 p-1 rounded-lg transition-all ${
                            editAvatar === theme.value
                              ? 'bg-white/10 ring-2 ring-white/30'
                              : 'hover:bg-white/5'
                          }`}
                        >
                          <span
                            className="w-6 h-6 rounded-full border-2 transition-transform group-hover:scale-110"
                            style={{
                              backgroundColor: theme.hex + '33',
                              borderColor: theme.hex,
                            }}
                          />
                          <span className="text-[8px] text-slate-400 leading-none truncate w-full text-center">{theme.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Terminated Toggle & Date of Termination */}
                  <div className={`col-span-full p-4 rounded-xl border transition-all ${
                    editTerminated 
                      ? 'bg-rose-955/20 border-rose-500/40 shadow-[0_0_15px_rgba(244,63,94,0.1)]' 
                      : 'bg-slate-950/40 border-slate-800/80'
                  }`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-100 uppercase tracking-wider">Terminated</span>
                          {editTerminated && (
                            <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-widest bg-rose-500/20 text-rose-400 border border-rose-500/30">
                              Terminated
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          Toggle to mark employee as terminated. Public QR code scan will only display employee name, employee ID, and termination notice.
                        </p>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={editTerminated}
                        onClick={() => {
                          const next = !editTerminated;
                          setEditTerminated(next);
                          if (next && !editTerminationDate) {
                            setEditTerminationDate(new Date().toISOString().slice(0, 10));
                          }
                        }}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-rose-500/30 ${
                          editTerminated ? 'bg-rose-600' : 'bg-slate-800'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                            editTerminated ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {editTerminated && (
                      <div className="mt-3 pt-3 border-t border-rose-500/20 grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[10px] font-semibold text-rose-300 uppercase tracking-wider block ml-1">
                            Date of Termination <span className="text-rose-400">*</span>
                          </label>
                          <input 
                            type="date"
                            value={editTerminationDate}
                            onChange={(e) => setEditTerminationDate(e.target.value)}
                            required={editTerminated}
                            className="w-full bg-slate-950/80 border border-rose-500/40 focus:border-rose-500 text-slate-100 rounded-xl py-2 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-rose-500/20 transition-all"
                          />
                        </div>
                        <div className="flex items-end">
                          <p className="text-[10px] text-rose-300/80 italic font-mono pb-2">
                            QR scan notice: "Employee terminated from APEC Power Solutions Pvt. Ltd. on {editTerminationDate || '...'}"
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Revoke Access Toggle */}
                  <div className={`col-span-full p-4 rounded-xl border transition-all ${
                    editAccessRevoked 
                      ? 'bg-amber-955/20 border-amber-500/40 shadow-[0_0_15px_rgba(245,158,11,0.1)]' 
                      : 'bg-slate-950/40 border-slate-800/80'
                  }`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-100 uppercase tracking-wider">Revoke Access</span>
                          {editAccessRevoked && (
                            <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-widest bg-amber-500/20 text-amber-400 border border-amber-500/30">
                              Access Revoked
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          Toggle to immediately prevent this account from logging into the portal and mobile application.
                        </p>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={editAccessRevoked}
                        onClick={() => setEditAccessRevoked(!editAccessRevoked)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-amber-500/30 ${
                          editAccessRevoked ? 'bg-amber-600' : 'bg-slate-800'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                            editAccessRevoked ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                </div>
              </div>

              {/* Section 4: Health & Emergency Credentials */}
              <div className="space-y-3 p-4 bg-slate-950/20 rounded-xl border border-white/5">
                <h5 className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest border-b border-slate-900/60 pb-1.5 mb-3">
                  4. Health & Emergency Credentials
                </h5>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Emergency Contact Name</label>
                    <input 
                      type="text" 
                      value={editEmergencyName}
                      onChange={(e) => setEditEmergencyName(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Emergency Contact Phone</label>
                    <input 
                      type="text" 
                      value={editEmergencyPhone}
                      onChange={(e) => setEditEmergencyPhone(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Blood Group</label>
                    <select
                      value={editBloodGroup}
                      onChange={(e) => setEditBloodGroup(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2.5 px-3.5 text-slate-200 focus:outline-none focus:border-cyan-500/50 text-xs cursor-pointer shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)]"
                    >
                      <option value="">Select Blood Group...</option>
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
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Medical Conditions / Notes</label>
                    <input 
                      type="text" 
                      value={editMedicalConditions}
                      onChange={(e) => setEditMedicalConditions(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                    />
                  </div>
                </div>
              </div>

              {/* Section 5: Personal Details */}
              <div className="space-y-3 p-4 bg-slate-950/20 rounded-xl border border-white/5">
                <h5 className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest border-b border-slate-900/60 pb-1.5 mb-3">
                  5. Personal Details
                </h5>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Father's Name</label>
                    <input 
                      type="text" 
                      value={editFatherName}
                      onChange={(e) => setEditFatherName(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Gender</label>
                    <select
                      value={editGender}
                      onChange={(e) => setEditGender(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2.5 px-3.5 text-slate-200 focus:outline-none focus:border-cyan-500/50 text-xs cursor-pointer shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)] bg-[#090d16]"
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Date of Birth</label>
                    <input 
                      type="text" 
                      value={editDob}
                      onChange={(e) => setEditDob(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Marital Status</label>
                    <select
                      value={editMaritalStatus}
                      onChange={(e) => setEditMaritalStatus(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2.5 px-3.5 text-slate-200 focus:outline-none focus:border-cyan-500/50 text-xs cursor-pointer shadow-[inset_0_2px_4px_rgba(0,0,0,0.1)] bg-[#090d16]"
                    >
                      <option value="Married">Married</option>
                      <option value="Un-Married">Un-Married</option>
                    </select>
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Qualification</label>
                    <input 
                      type="text" 
                      value={editQualification}
                      onChange={(e) => setEditQualification(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                    />
                  </div>
                </div>
              </div>

              {/* Section 6: Address Details */}
              <div className="space-y-3 p-4 bg-slate-950/20 rounded-xl border border-white/5">
                <h5 className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest border-b border-slate-900/60 pb-1.5 mb-3">
                  6. Address Details
                </h5>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Present Address</label>
                    <textarea 
                      value={editPresentAddress}
                      onChange={(e) => setEditPresentAddress(e.target.value)}
                      rows={2}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all resize-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Permanent Address</label>
                    <textarea 
                      value={editPermanentAddress}
                      onChange={(e) => setEditPermanentAddress(e.target.value)}
                      rows={2}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all resize-none"
                    />
                  </div>
                </div>
              </div>

              {/* Section 7: Bank Account Details */}
              <div className="space-y-3 p-4 bg-slate-950/20 rounded-xl border border-white/5">
                <h5 className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest border-b border-slate-900/60 pb-1.5 mb-3">
                  7. Bank Account Details & Identity
                </h5>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">PAN Card Number</label>
                    <input 
                      type="text" 
                      value={editPan}
                      onChange={(e) => setEditPan(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all uppercase"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Bank Account Name</label>
                    <input 
                      type="text" 
                      value={editBankAccountName}
                      onChange={(e) => setEditBankAccountName(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Account Number</label>
                    <input 
                      type="text" 
                      value={editBankAccountNumber}
                      onChange={(e) => setEditBankAccountNumber(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Bank IFSC Code</label>
                    <input 
                      type="text" 
                      value={editBankIfsc}
                      onChange={(e) => setEditBankIfsc(e.target.value)}
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all uppercase"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between items-center px-1">
                      <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Portal Login Password</label>
                      {selectedProfile?.password && (
                        <span className="text-[9.5px] font-mono text-cyan-400 bg-cyan-950/45 px-1.5 py-0.5 rounded border border-cyan-500/20">
                          Current: {selectedProfile.password}
                        </span>
                      )}
                    </div>
                    <input 
                      type="password" 
                      value={editPassword}
                      onChange={(e) => setEditPassword(e.target.value)}
                      placeholder="Enter new password"
                      className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2.5 px-3.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/10 text-xs transition-all"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-2 flex gap-4">
                <button
                  type="submit"
                  disabled={isDbActionLoading}
                  className="w-full py-3.5 bg-gradient-to-r from-cyan-500 to-cyan-400 hover:from-cyan-400 hover:to-cyan-300 text-slate-950 rounded-xl text-xs font-bold uppercase tracking-wider shadow-[0_4px_14px_rgba(6,182,212,0.2)] hover:shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {isDbActionLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving Changes...</span>
                    </>
                  ) : (
                    <span>Save Profile Changes</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditingProfile(false);
                    setSelectedProfile(null);
                  }}
                  className="w-full py-3.5 bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          </motion.div>
        ) : (
          <motion.div 
            key="user-table"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="w-full glass-card rounded-[2rem] overflow-hidden shadow-[0_8px_30px_rgba(0,0,0,0.3)]"
          >            {/* Search & Filter Toolbar */}
            <div className="p-4 sm:p-5 border-b border-slate-800 bg-slate-950/40 space-y-3.5">
              <SearchBar
                value={searchTerm}
                onChange={setSearchTerm}
                resultCount={filteredTeamList.length}
                placeholder="Search employees by name, ID, designation, department, phone, email..."
                onClear={() => setSearchTerm('')}
              />
              
              {/* Filter Tabs */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold tracking-wide transition-all duration-150 cursor-pointer ${
                    statusFilter === 'all'
                      ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 shadow-[0_0_10px_rgba(6,182,212,0.1)]'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40 border border-transparent'
                  }`}
                >
                  All Members ({teamList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('active')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold tracking-wide transition-all duration-150 cursor-pointer ${
                    statusFilter === 'active'
                      ? 'bg-green-500/10 text-green-400 border border-green-500/30 shadow-[0_0_10px_rgba(34,197,94,0.1)]'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40 border border-transparent'
                  }`}
                >
                  Active ({teamList.filter(m => m.status !== 'Inactive').length})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('inactive')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold tracking-wide transition-all duration-150 cursor-pointer ${
                    statusFilter === 'inactive'
                      ? 'bg-rose-500/10 text-rose-405 border border-rose-500/30 shadow-[0_0_10px_rgba(244,63,94,0.1)]'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40 border border-transparent'
                  }`}
                >
                  Inactive / Revoked ({teamList.filter(m => m.status === 'Inactive' || m.accessRevoked || m.isAccessRevoked || m.terminated || m.isTerminated).length})
                </button>
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="ml-auto text-xs text-cyan-400 hover:underline font-bold px-2 py-1"
                  >
                    Clear Search
                  </button>
                )}
              </div>
            </div>

            {filteredTeamList.length === 0 ? (
              <div className="py-20 text-center flex flex-col items-center px-4">
                <Users className="w-14 h-14 text-slate-700 mb-3" />
                <p className="text-sm font-medium text-slate-300">
                  {teamList.length === 0 
                    ? "Database registry is empty" 
                    : searchTerm 
                      ? `No members match "${searchTerm}"` 
                      : "No matching members found"}
                </p>
                <p className="text-xs text-slate-500 mt-1 max-w-sm">
                  {teamList.length === 0 
                    ? "Populate users by clicking 'Add Team Member'." 
                    : searchTerm 
                      ? "Check your spelling or search by employee ID, designation, or department." 
                      : "Try changing the status filter."}
                </p>
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="mt-3 px-3 py-1.5 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 text-xs font-bold transition-all cursor-pointer"
                  >
                    Clear Search Filter
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Mobile Employee Cards (block md:hidden) */}
                <div className="block md:hidden space-y-3 p-3">
                  {visibleTeamList.map((m, index) => {
                    const isMemberAdmin = m.accessRole === 'Admin' || m.roleType === 'Admin' || [
                      'admin@apecpowersolutions.com',
                      'managingdirector@apecpowersolutions.com'
                    ].includes(m.email?.toLowerCase());

                    const avatarTheme = getAvatarTheme(m.avatar);
                    const avatarClass = avatarTheme.tailwind;
                    const isRevoked = Boolean(m.accessRevoked || m.isAccessRevoked || m.status === 'Inactive');

                    return (
                      <div key={m.id} className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800/80 space-y-3.5 shadow-md">
                        {/* Header: Avatar, Name, Employee ID, Priority Badge */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="relative shrink-0">
                              {m.photoUrl ? (
                                <img src={m.photoUrl} alt={m.name} className="w-10 h-10 rounded-full object-cover border border-slate-700" />
                              ) : (
                                <span className={`w-10 h-10 rounded-full bg-gradient-to-br ${avatarClass} border flex items-center justify-center text-xs font-extrabold`}>
                                  {m.name.slice(0, 2).toUpperCase()}
                                </span>
                              )}
                              <span
                                className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-slate-950"
                                style={{ backgroundColor: avatarTheme.hex }}
                              />
                            </div>
                            <div className="min-w-0">
                              <h4 className="font-bold text-sm text-slate-100 truncate">{m.name}</h4>
                              <p className="font-mono text-[11px] text-cyan-400 font-semibold">{m.employeeId || 'APEC-MEMBER'}</p>
                            </div>
                          </div>

                          <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 ${
                            isMemberAdmin 
                              ? 'bg-cyan-500/15 text-cyan-400 border border-cyan-500/30' 
                              : m.accessRole && m.accessRole !== 'User'
                                ? 'bg-indigo-500/15 text-indigo-400 border border-indigo-500/30'
                                : 'bg-slate-800 text-slate-400 border border-slate-700'
                          }`}>
                            <Shield className="w-3 h-3" />
                            {isMemberAdmin ? 'Admin' : m.accessRole || 'User'}
                          </span>
                        </div>

                        {/* Details grid: Role, Branch, Phone */}
                        <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-900">
                          <div>
                            <span className="text-[9px] uppercase tracking-wider text-slate-500 font-mono block">Role</span>
                            <span className="text-slate-300 font-medium truncate block">{m.role || 'Field Engineer'}</span>
                          </div>
                          <div>
                            <span className="text-[9px] uppercase tracking-wider text-slate-500 font-mono block">Location / Branch</span>
                            <span className="text-slate-300 font-medium truncate block">{m.branch || m.department || 'Vijayawada'}</span>
                          </div>
                          <div className="col-span-2 pt-1">
                            <span className="text-[9px] uppercase tracking-wider text-slate-500 font-mono block">Contact Phone</span>
                            <span className="font-mono text-slate-300 text-[11px]">{m.phone || 'N/A'}</span>
                          </div>
                        </div>

                        {/* Status & Action Buttons */}
                        <div className="flex items-center justify-between pt-2.5 border-t border-slate-900">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleToggleRevokeAccess(m.id, isRevoked, m.name)}
                              disabled={isDbActionLoading || ['admin@apecpowersolutions.com', 'managingdirector@apecpowersolutions.com'].includes(m.email?.toLowerCase())}
                              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                                !isRevoked ? 'bg-emerald-500' : 'bg-slate-700'
                              }`}
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-slate-950 shadow ring-0 transition duration-200 ${
                                  !isRevoked ? 'translate-x-4' : 'translate-x-0'
                                }`}
                              />
                            </button>
                            <span className={`text-[10px] font-bold uppercase tracking-wider ${
                              m.terminated || m.isTerminated ? 'text-rose-400' :
                              isRevoked ? 'text-rose-400' : 'text-emerald-400'
                            }`}>
                              {m.terminated || m.isTerminated ? 'Terminated' : isRevoked ? 'Revoked' : m.status || 'Active'}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedProfile(m)}
                              className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-cyan-400 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              View
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTogglePriority(m.id, m.accessRole || 'User', m.name)}
                              disabled={isDbActionLoading || ['admin@apecpowersolutions.com', 'managingdirector@apecpowersolutions.com'].includes(m.email?.toLowerCase())}
                              className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-cyan-400 cursor-pointer disabled:opacity-30"
                              title="Cycle role"
                            >
                              <Shield className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteUser(m.id, m.name)}
                              disabled={isDbActionLoading || ['admin@apecpowersolutions.com', 'managingdirector@apecpowersolutions.com'].includes(m.email?.toLowerCase())}
                              className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-rose-400 cursor-pointer disabled:opacity-30"
                              title="Delete user"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table Layout (hidden md:block) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/45 uppercase tracking-wider text-slate-400 font-semibold">
                      <th className="p-4 text-center">S.No</th>
                      <th className="p-4">Employee ID</th>
                      <th className="p-4">Name</th>
                      <th className="p-4">Role / Branch</th>
                      <th className="p-4">Phone</th>
                      <th className="p-4">Access Priority</th>
                      <th className="p-4">Access Status</th>
                      <th className="p-4 text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/50 text-sm text-slate-355">
                    {visibleTeamList.map((m, index) => {
                      const isMemberAdmin = m.accessRole === 'Admin' || m.roleType === 'Admin' || [
                        'admin@apecpowersolutions.com',
                        'managingdirector@apecpowersolutions.com'
                      ].includes(m.email?.toLowerCase());

                      const avatarTheme = getAvatarTheme(m.avatar);
                      const avatarClass = avatarTheme.tailwind;

                      return (
                        <tr key={m.id} className="hover:bg-slate-900/40 hover:shadow-[0_0_15px_rgba(6,182,212,0.05)] transition-all duration-300 group">
                          <td className="p-4 text-center font-mono text-xs text-slate-400">{index + 1}</td>
                          <td className="p-4 font-mono text-xs text-slate-455">{m.employeeId || 'APEC-MEMBER'}</td>
                          <td className="p-4 font-bold text-slate-100 flex items-center gap-2.5">
                            <div className="relative shrink-0">
                              {m.photoUrl ? (
                                <img src={m.photoUrl} alt={m.name} className="w-8 h-8 rounded-full object-cover border border-slate-700" />
                              ) : (
                                <span className={`w-8 h-8 rounded-full bg-gradient-to-br ${avatarClass} border flex items-center justify-center text-[10px] font-extrabold`}>
                                  {m.name.slice(0, 2).toUpperCase()}
                                </span>
                              )}
                              {/* Route color dot */}
                              <span
                                className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-slate-950"
                                style={{ backgroundColor: avatarTheme.hex }}
                                title={`Route color: ${avatarTheme.label}`}
                              />
                            </div>
                            <span className="truncate max-w-[120px]" title={m.name}>{m.name}</span>
                          </td>

                          <td className="p-4">
                            <div className="font-medium text-slate-205 truncate max-w-[150px]">{m.role}</div>
                            <div className="text-[10px] text-slate-500 font-mono mt-0.5">{m.branch || m.department || 'Vijayawada'}</div>
                          </td>
                          <td className="p-4 font-mono text-xs text-slate-400">
                            {m.phone || 'N/A'}
                          </td>
                          <td className="p-4">
                            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                              isMemberAdmin 
                                ? 'bg-cyan-955/40 text-cyan-400 border border-cyan-500/25 shadow-[0_0_10px_rgba(6,182,212,0.15)]' 
                                : m.accessRole && m.accessRole !== 'User'
                                  ? 'bg-indigo-955/40 text-indigo-400 border border-indigo-500/25 shadow-[0_0_10px_rgba(99,102,241,0.15)]'
                                  : 'bg-slate-800 text-slate-400 border border-slate-700'
                            } border`}>
                              {isMemberAdmin ? (
                                <>
                                  <Shield className="w-3 h-3 text-cyan-455" />
                                  Admin
                                  </>
                              ) : m.accessRole && m.accessRole !== 'User' ? (
                                <>
                                  <Shield className="w-3 h-3 text-indigo-455" />
                                  {m.accessRole}
                                </>
                              ) : (
                                'User'
                              )}
                            </span>
                          </td>
                          <td className="p-4">
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => handleToggleRevokeAccess(m.id, Boolean(m.accessRevoked || m.isAccessRevoked || m.status === 'Inactive'), m.name)}
                                disabled={isDbActionLoading || ['admin@apecpowersolutions.com', 'managingdirector@apecpowersolutions.com'].includes(m.email?.toLowerCase())}
                                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-1 focus:ring-cyan-500/20 disabled:opacity-30 disabled:cursor-not-allowed ${
                                  !(m.accessRevoked || m.isAccessRevoked || m.status === 'Inactive') ? 'bg-emerald-500/80 hover:bg-emerald-500' : 'bg-slate-700 hover:bg-slate-650'
                                }`}
                                title={(m.accessRevoked || m.isAccessRevoked || m.status === 'Inactive') ? 'Access Revoked - Click to Restore Access' : 'Access Active - Click to Revoke Access'}
                              >
                                <span
                                  className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-slate-950 shadow-md ring-0 transition duration-200 ease-in-out ${
                                    !(m.accessRevoked || m.isAccessRevoked || m.status === 'Inactive') ? 'translate-x-4' : 'translate-x-0'
                                  }`}
                                />
                              </button>
                              {m.terminated || m.isTerminated ? (
                                <span className="text-[10px] font-bold uppercase tracking-wider text-rose-400 whitespace-nowrap">
                                  Terminated
                                </span>
                              ) : (m.accessRevoked || m.isAccessRevoked || m.status === 'Inactive') ? (
                                <span className="text-[10px] font-bold uppercase tracking-wider text-rose-400 whitespace-nowrap">
                                  Access Revoked
                                </span>
                              ) : (
                                <span className={`text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${
                                  m.status === 'Active' ? 'text-green-400' :
                                  m.status === 'Site Visit' ? 'text-cyan-400' :
                                  'text-amber-400'
                                }`}>
                                  {m.status || 'Active'}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-4 text-center">
                            <div className="flex items-center justify-center gap-2">
                              {/* View details */}
                              <button
                                type="button"
                                onClick={() => setSelectedProfile(m)}
                                className="p-1.5 text-slate-400 hover:text-cyan-400 transition-colors rounded hover:bg-cyan-955/20"
                                title="View Complete Profile Details"
                              >
                                <Eye className="w-4 h-4" />
                              </button>

                              {/* Toggle Priority */}
                              <button
                                type="button"
                                onClick={() => handleTogglePriority(m.id, m.accessRole || 'User', m.name)}
                                disabled={isDbActionLoading || ['admin@apecpowersolutions.com', 'managingdirector@apecpowersolutions.com'].includes(m.email?.toLowerCase())}
                                className="p-1.5 text-slate-400 hover:text-cyan-400 transition-colors rounded hover:bg-cyan-955/20 disabled:opacity-30"
                                title="Cycle through security roles"
                              >
                                <Shield className="w-4 h-4" />
                              </button>

                              {/* Remove User */}
                              <button
                                type="button"
                                onClick={() => handleDeleteUser(m.id, m.name)}
                                disabled={isDbActionLoading || ['admin@apecpowersolutions.com', 'managingdirector@apecpowersolutions.com'].includes(m.email?.toLowerCase())}
                                className="p-1.5 text-slate-400 hover:text-rose-500 transition-colors rounded hover:bg-rose-955/20 disabled:opacity-30"
                                title="Revoke Credentials & Remove User"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Incremental Pagination / Load More */}
              {filteredTeamList.length > displayLimit && (
                <div className="p-4 text-center border-t border-slate-800/80 bg-slate-950/40">
                  <button
                    type="button"
                    onClick={() => setDisplayLimit(prev => prev + 30)}
                    className="px-5 py-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-cyan-500/40 text-xs font-bold text-cyan-400 hover:text-cyan-300 transition-all cursor-pointer shadow-sm hover:shadow-[0_0_15px_rgba(6,182,212,0.15)]"
                  >
                    Load More Members ({filteredTeamList.length - displayLimit} remaining)
                  </button>
                </div>
              )}
            </>
          )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Profile Detail Drawer Modal */}
      <AnimatePresence>
        {selectedProfile && !isEditingProfile && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-950/65 backdrop-blur-sm"
              onClick={() => setSelectedProfile(null)}
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="relative w-full max-w-lg glass-card p-6 rounded-[2rem] relative overflow-hidden shadow-2xl border border-white/10 z-10 space-y-6 max-h-[90vh] overflow-y-auto custom-scrollbar"
            >
              <div className="absolute top-4 right-4 flex items-center gap-2">
                {!isEditingProfile && (
                  <button 
                    onClick={() => {
                      setEditName(selectedProfile.name || '');
                      setEditEmail(selectedProfile.email || '');
                      setEditRole(selectedProfile.role || '');
                      setEditPhone(selectedProfile.phone || '');
                      setEditEmployeeId(selectedProfile.employeeId || '');
                      setEditBranch(selectedProfile.branch || selectedProfile.department || 'Vijayawada');
                      setEditEsiNumber(selectedProfile.esiNumber || '');
                      setEditPfNumber(selectedProfile.pfNumber || '');
                      setEditAadharNumber(selectedProfile.aadharNumber || '');
                      setEditStatus(selectedProfile.status || 'Active');
                      setEditTerminated(Boolean(selectedProfile.terminated || selectedProfile.isTerminated || selectedProfile.status === 'Terminated'));
                      setEditTerminationDate(selectedProfile.terminationDate || '');
                      setEditAccessRevoked(Boolean(selectedProfile.accessRevoked || selectedProfile.isAccessRevoked || selectedProfile.status === 'Inactive'));
                      setEditJoinedDate(selectedProfile.joinedDate || '');
                      setEditSkills(selectedProfile.skills ? selectedProfile.skills.join(', ') : '');
                      setEditEmergencyName(selectedProfile.emergencyName || '');
                      setEditEmergencyPhone(selectedProfile.emergencyPhone || '');
                      setEditBloodGroup(selectedProfile.bloodGroup || '');
                      setEditMedicalConditions(selectedProfile.medicalConditions || '');
                      setEditAvatar(selectedProfile.avatar || 'cyan');
                      setEditPhotoPreview(selectedProfile.photoUrl || '');
                      setEditPhotoFile(null);
                      setEditFatherName(selectedProfile.fatherName || '');
                      setEditMaritalStatus(selectedProfile.maritalStatus || 'Un-Married');
                      setEditGender(selectedProfile.gender || 'Male');
                      setEditQualification(selectedProfile.qualification || '');
                      setEditDob(selectedProfile.dob || '');
                      setEditPan(selectedProfile.pan || '');
                      setEditPresentAddress(selectedProfile.presentAddress || '');
                      setEditPermanentAddress(selectedProfile.permanentAddress || '');
                      setEditBankAccountName(selectedProfile.bankAccountName || '');
                      setEditBankAccountNumber(selectedProfile.bankAccountNumber || '');
                      setEditBankIfsc(selectedProfile.bankIfsc || '');
                      setEditPassword(selectedProfile.password || '');
                      setEditAccessRole(selectedProfile.accessRole || 'User');
                      setIsEditingProfile(true);
                    }}
                    className="px-2.5 py-1 rounded-lg text-[10px] font-bold text-cyan-400 border border-cyan-500/20 bg-cyan-950/20 hover:bg-cyan-950/40 hover:border-cyan-500/40 transition-all flex items-center gap-1 cursor-pointer"
                  >
                    <Edit className="w-3 h-3" />
                    Edit Profile
                  </button>
                )}
                <button 
                  onClick={() => {
                    setSelectedProfile(null);
                    setIsEditingProfile(false);
                  }}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 transition-all cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex items-center gap-4">
                {(isEditingProfile ? editPhotoPreview : selectedProfile.photoUrl) ? (
                  <img 
                    src={isEditingProfile ? editPhotoPreview : selectedProfile.photoUrl} 
                    alt={selectedProfile.name} 
                    className="w-12 h-12 rounded-full object-cover border-2 border-slate-700 shadow-sm shrink-0"
                  />
                ) : (
                  <span className={`w-12 h-12 rounded-full bg-gradient-to-br ${getAvatarTheme(isEditingProfile ? editAvatar : selectedProfile.avatar).tailwind} border flex items-center justify-center text-sm font-extrabold shadow-sm shrink-0`}>
                    {((isEditingProfile ? editName : selectedProfile.name) || 'AP').slice(0, 2).toUpperCase()}
                  </span>
                )}
                <div>
                  <h4 className="text-lg font-bold text-slate-100">{isEditingProfile ? (editName || 'New Profile') : selectedProfile.name}</h4>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-xs text-rose-500 font-bold">{isEditingProfile ? (editRole || 'Staff Member') : selectedProfile.role}</span>
                    <span className="text-[10px] bg-slate-950 px-2 py-0.5 rounded border border-slate-900 text-slate-400 font-mono">
                      {isEditingProfile ? (editEmployeeId || 'APEC-MEMBER') : (selectedProfile.employeeId || 'APEC-MEMBER')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Company ID Pass Card Container */}
              <div className="relative w-full max-w-sm h-48 mx-auto rounded-[2rem] p-5 overflow-hidden border border-cyan-500/30 bg-gradient-to-br from-cyan-950/20 to-slate-900/40 backdrop-blur-md shadow-2xl flex flex-col justify-between group hover:border-cyan-500/50 transition-all duration-300">
                {/* Grid Background */}
                <div className="absolute inset-0 cyber-grid opacity-10" />
                <div className="absolute inset-0 bg-gradient-to-br from-cyan-500/5 to-transparent pointer-events-none" />
                
                {/* ID Badge Shield Symbol */}
                <div className="absolute top-5 right-5 text-cyan-400/40">
                  <Shield className="w-6 h-6" />
                </div>
                
                {/* Card Header */}
                <div className="flex justify-between items-start">
                  <div>
                    <h5 className="text-[9px] font-extrabold uppercase tracking-widest text-cyan-400 font-mono">APEC Company ID</h5>
                    <span className="text-[8px] text-slate-500 uppercase tracking-widest font-mono">Digital Credential</span>
                  </div>
                  <span className={`text-[8px] font-extrabold px-2 py-0.5 rounded border ${
                    selectedProfile.accessRole === 'Admin' || selectedProfile.roleType === 'Admin' || [
                      'admin@apecpowersolutions.com',
                      'managingdirector@apecpowersolutions.com'
                    ].includes(selectedProfile.email?.toLowerCase())
                      ? 'bg-cyan-950/40 text-cyan-400 border-cyan-500/25 shadow-[0_0_8px_rgba(6,182,212,0.1)]'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  } font-mono`}>
                    {selectedProfile.accessRole === 'Admin' || selectedProfile.roleType === 'Admin' || [
                      'admin@apecpowersolutions.com',
                      'managingdirector@apecpowersolutions.com'
                    ].includes(selectedProfile.email?.toLowerCase()) ? 'ADMIN ACCESS' : 'STAFF ACCESS'}
                  </span>
                </div>

                {/* Profile Avatar / Info */}
                <div className="flex items-center gap-3">
                  {(isEditingProfile ? editPhotoPreview : selectedProfile.photoUrl) ? (
                    <img 
                      src={isEditingProfile ? editPhotoPreview : selectedProfile.photoUrl}
                      alt={selectedProfile.name}
                      className="w-12 h-12 rounded-xl object-cover border border-slate-700 shadow-sm shrink-0"
                    />
                  ) : (
                    <span className={`w-12 h-12 rounded-xl bg-gradient-to-br ${
                      getAvatarTheme(isEditingProfile ? editAvatar : selectedProfile.avatar).tailwind
                    } border flex items-center justify-center text-sm font-extrabold shadow-sm shrink-0`}>
                      {((isEditingProfile ? editName : selectedProfile.name) || 'AP').slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-slate-100 truncate">{isEditingProfile ? (editName || 'New Profile') : selectedProfile.name}</h4>
                    <p className="text-[10px] text-rose-500 font-bold truncate leading-tight">{isEditingProfile ? (editRole || 'Staff Member') : selectedProfile.role}</p>
                    <p className="text-[9px] text-slate-500 font-mono truncate mt-0.5">{isEditingProfile ? editBranch : (selectedProfile.branch || selectedProfile.department || 'Vijayawada')}</p>
                  </div>
                </div>

                {/* Company ID Info */}
                <div className="flex justify-between items-end border-t border-slate-800/60 pt-2.5 font-mono text-[9px]">
                  <div>
                    <span className="text-slate-500 block uppercase text-[7px] tracking-wider">EMPLOYEE ID</span>
                    <span className="font-bold text-cyan-400">
                      {isEditingProfile ? (editEmployeeId || 'APEC-MEMBER') : (selectedProfile.employeeId || 'APEC-MEMBER')}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block uppercase text-[7px] tracking-wider text-right">STATUS</span>
                    <span className={`font-bold uppercase block text-right ${
                      (isEditingProfile ? editTerminated : (selectedProfile.terminated || selectedProfile.isTerminated)) ? 'text-rose-400' :
                      (isEditingProfile ? editStatus : selectedProfile.status) === 'Active' ? 'text-green-400' :
                      (isEditingProfile ? editStatus : selectedProfile.status) === 'Site Visit' ? 'text-cyan-400' :
                      (isEditingProfile ? editStatus : selectedProfile.status) === 'Inactive' ? 'text-rose-400' :
                      'text-amber-400'
                    }`}>
                      {(isEditingProfile ? editTerminated : (selectedProfile.terminated || selectedProfile.isTerminated))
                        ? 'TERMINATED'
                        : (isEditingProfile ? editStatus : (selectedProfile.status || 'Active'))}
                    </span>
                  </div>
                </div>
              </div>

              {isEditingProfile ? (
                <form onSubmit={handleSaveProfileChanges} className="space-y-6">
                  {/* Section 1: Identity */}
                  <div className="space-y-3 p-4 bg-slate-950/20 rounded-xl border border-white/5">
                    <h5 className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest border-b border-slate-900/60 pb-1.5 mb-2">
                      1. Profile Identity
                    </h5>
                    {/* Photo Upload Row */}
                    <div className="flex items-center gap-4 pb-3 border-b border-slate-900/40">
                      <div className="relative w-16 h-16 rounded-xl overflow-hidden border-2 border-dashed border-slate-700 hover:border-cyan-500/50 transition-colors cursor-pointer bg-slate-950/40 group shrink-0">
                        {editPhotoPreview ? (
                          <img src={editPhotoPreview} alt="Preview" className="w-full h-full object-cover" />
                        ) : (
                          <div className="flex flex-col items-center justify-center w-full h-full gap-1 text-slate-500 group-hover:text-cyan-400 transition-colors">
                            <Camera className="w-5 h-5" />
                          </div>
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          className="absolute inset-0 opacity-0 cursor-pointer"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              setEditPhotoFile(file);
                              setEditPhotoPreview(URL.createObjectURL(file));
                            }
                          }}
                        />
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-slate-300 uppercase tracking-wider">Employee Photo</p>
                        <p className="text-[9px] text-slate-500 mt-0.5">Click the box to change photo. Uploaded to Firebase Storage.</p>
                        {editPhotoPreview && (
                          <button type="button" onClick={() => { setEditPhotoPreview(''); setEditPhotoFile(null); }} className="text-[9px] text-rose-400 hover:text-rose-300 mt-1 font-bold uppercase tracking-wider">Remove Photo</button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Full Name</label>
                        <input 
                          type="text" 
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          required
                          className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500/10 transition-all"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Role Description</label>
                        <input 
                          type="text" 
                          value={editRole}
                          onChange={(e) => setEditRole(e.target.value)}
                          className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500/10 transition-all"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Employee ID</label>
                        <input 
                          type="text" 
                          value={editEmployeeId}
                          onChange={(e) => setEditEmployeeId(e.target.value)}
                          className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500/10 transition-all font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Phone Number</label>
                        <input 
                          type="text" 
                          value={editPhone}
                          onChange={(e) => setEditPhone(e.target.value)}
                          className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500/10 transition-all"
                        />
                      </div>
                      <div className="space-y-1 col-span-2">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Email Address</label>
                        <input 
                          type="email" 
                          value={editEmail}
                          onChange={(e) => setEditEmail(e.target.value)}
                          required
                          className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500/10 transition-all"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Section 2: Branch, Status & Details */}
                  <div className="space-y-3 p-4 bg-slate-950/20 rounded-xl border border-white/5">
                    <h5 className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest border-b border-slate-900/60 pb-1.5 mb-2">
                      2. Access & Operations
                    </h5>
                    <div className="grid grid-cols-2 gap-4">
                      {/* Branch Select */}
                      <div className="space-y-1 relative">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Branch</label>
                        <button
                          type="button"
                          onClick={() => setOpenEditDropdown(openEditDropdown === 'branch' ? null : 'branch')}
                          className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2 px-3 focus:outline-none focus:border-cyan-500/50 text-xs flex justify-between items-center transition-all cursor-pointer text-left"
                        >
                          <span>{editBranch}</span>
                          <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-200 ${openEditDropdown === 'branch' ? 'rotate-180' : ''}`} />
                        </button>
                        <AnimatePresence>
                          {openEditDropdown === 'branch' && (
                            <motion.div
                              initial={{ opacity: 0, y: 5 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: 5 }}
                              className="absolute z-30 w-full mt-1 bg-[#090d16]/95 backdrop-blur-md border border-white/10 rounded-xl shadow-2xl overflow-hidden p-1 space-y-0.5"
                            >
                              {[
                                "Vijayawada",
                                "Karimnagar",
                                "Hyderabad",
                                "Visakhapatnam",
                                "Tirupati"
                              ].map((branch) => (
                                <button
                                  key={branch}
                                  type="button"
                                  onClick={() => {
                                    setEditBranch(branch);
                                    setOpenEditDropdown(null);
                                  }}
                                  className={`w-full text-left px-3 py-2 text-xs rounded-lg transition-colors flex items-center justify-between ${
                                    editBranch === branch 
                                      ? 'bg-cyan-500/10 text-cyan-400 font-semibold' 
                                      : 'text-slate-300 hover:bg-slate-800/40 hover:text-slate-100'
                                  }`}
                                >
                                  <span>{branch}</span>
                                  {editBranch === branch && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />}
                                </button>
                              ))}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>

                      {/* ESI Number */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">ESI Number</label>
                        <input 
                          type="text" 
                          value={editEsiNumber}
                          onChange={(e) => setEditEsiNumber(e.target.value)}
                          className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500/10 transition-all font-mono"
                        />
                      </div>

                      {/* PF Number */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">PF Number</label>
                        <input 
                          type="text" 
                          value={editPfNumber}
                          onChange={(e) => setEditPfNumber(e.target.value)}
                          className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500/10 transition-all font-mono"
                        />
                      </div>

                      {/* Aadhar Number */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Aadhar Number</label>
                        <input 
                          type="text" 
                          value={editAadharNumber}
                          onChange={(e) => setEditAadharNumber(e.target.value)}
                          className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500/10 transition-all font-mono"
                        />
                      </div>

                      {/* Status Select */}
                      <div className="space-y-1 relative">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Status</label>
                        <button
                          type="button"
                          onClick={() => setOpenEditDropdown(openEditDropdown === 'status' ? null : 'status')}
                          className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2 px-3 focus:outline-none focus:border-cyan-500/50 text-xs flex justify-between items-center transition-all cursor-pointer text-left"
                        >
                          <span>{editStatus}</span>
                          <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-200 ${openEditDropdown === 'status' ? 'rotate-180' : ''}`} />
                        </button>
                        <AnimatePresence>
                          {openEditDropdown === 'status' && (
                            <motion.div
                              initial={{ opacity: 0, y: 5 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: 5 }}
                              className="absolute z-30 w-full mt-1 bg-[#090d16]/95 backdrop-blur-md border border-white/10 rounded-xl shadow-2xl overflow-hidden p-1 space-y-0.5"
                            >
                              {["Active", "Site Visit", "On Leave", "Inactive"].map((st) => (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() => {
                                    setEditStatus(st);
                                    setOpenEditDropdown(null);
                                  }}
                                  className={`w-full text-left px-3 py-2 text-xs rounded-lg transition-colors flex items-center justify-between ${
                                    editStatus === st 
                                      ? 'bg-cyan-500/10 text-cyan-400 font-semibold' 
                                      : 'text-slate-300 hover:bg-slate-800/40 hover:text-slate-100'
                                  }`}
                                >
                                  <span>{st}</span>
                                  {editStatus === st && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />}
                                </button>
                              ))}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>

                      {/* Joined Date */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Joined Date</label>
                        <input 
                          type="date" 
                          value={editJoinedDate}
                          onChange={(e) => setEditJoinedDate(e.target.value)}
                          className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500/10 transition-all font-mono"
                        />
                      </div>

                      {/* Route / Avatar Color */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">
                          Route / Avatar Color
                        </label>
                        {/* Preview */}
                        <div className="w-full bg-slate-950/60 border border-slate-800 text-slate-100 rounded-xl py-2 px-3 text-xs flex items-center gap-2">
                          <span
                            className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/10"
                            style={{ backgroundColor: getAvatarTheme(editAvatar).hex }}
                          />
                          <span className="capitalize">{getAvatarTheme(editAvatar).label}</span>
                        </div>
                        {/* Swatch grid */}
                        <div className="grid grid-cols-5 gap-2 pt-2">
                          {AVATAR_THEMES.map((theme) => (
                            <button
                              key={theme.value}
                              type="button"
                              title={theme.label}
                              onClick={() => setEditAvatar(theme.value)}
                              className={`group flex flex-col items-center gap-1 p-1 rounded-lg transition-all ${
                                editAvatar === theme.value
                                  ? 'bg-white/10 ring-2 ring-white/30'
                                  : 'hover:bg-white/5'
                              }`}
                            >
                              <span
                                className="w-6 h-6 rounded-full border-2 transition-transform group-hover:scale-110"
                                style={{
                                  backgroundColor: theme.hex + '33',
                                  borderColor: theme.hex,
                                }}
                              />
                              <span className="text-[8px] text-slate-400 leading-none truncate w-full text-center">{theme.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>


                      {/* Skills & Certifications */}
                      <div className="space-y-1 col-span-2">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Skills & Certifications (comma separated)</label>
                        <input 
                          type="text" 
                          value={editSkills}
                          onChange={(e) => setEditSkills(e.target.value)}
                          placeholder="e.g. Solar, HV Safety, LOTO"
                          className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500/10 transition-all"
                        />
                      </div>

                      {/* Terminated Toggle & Date of Termination */}
                      <div className={`col-span-2 p-4 rounded-xl border transition-all ${
                        editTerminated 
                          ? 'bg-rose-955/20 border-rose-500/40 shadow-[0_0_15px_rgba(244,63,94,0.1)]' 
                          : 'bg-slate-950/40 border-slate-800/80'
                      }`}>
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-100 uppercase tracking-wider">Terminated</span>
                              {editTerminated && (
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-widest bg-rose-500/20 text-rose-400 border border-rose-500/30">
                                  Terminated
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              Toggle if employee is terminated. QR profile scan will only display employee name, employee ID, and termination notice.
                            </p>
                          </div>

                          <button
                            type="button"
                            role="switch"
                            aria-checked={editTerminated}
                            onClick={() => {
                              const next = !editTerminated;
                              setEditTerminated(next);
                              if (next && !editTerminationDate) {
                                setEditTerminationDate(new Date().toISOString().slice(0, 10));
                              }
                            }}
                            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-rose-500/30 ${
                              editTerminated ? 'bg-rose-600' : 'bg-slate-800'
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                                editTerminated ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>

                        {editTerminated && (
                          <div className="mt-3 pt-3 border-t border-rose-500/20 grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label className="text-[10px] font-semibold text-rose-300 uppercase tracking-wider block ml-1">
                                Date of Termination <span className="text-rose-400">*</span>
                              </label>
                              <input 
                                type="date"
                                value={editTerminationDate}
                                onChange={(e) => setEditTerminationDate(e.target.value)}
                                required={editTerminated}
                                className="w-full bg-slate-950/80 border border-rose-500/40 focus:border-rose-500 text-slate-100 rounded-xl py-2 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-rose-500/20 transition-all"
                              />
                            </div>
                            <div className="flex items-end">
                              <p className="text-[10px] text-rose-300/80 italic font-mono pb-2">
                                QR scan notice: "Employee terminated from APEC Power Solutions Pvt. Ltd. on {editTerminationDate || '...'}"
                              </p>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Revoke Access Toggle */}
                      <div className={`col-span-2 p-4 rounded-xl border transition-all ${
                        editAccessRevoked 
                          ? 'bg-amber-955/20 border-amber-500/40 shadow-[0_0_15px_rgba(245,158,11,0.1)]' 
                          : 'bg-slate-950/40 border-slate-800/80'
                      }`}>
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-100 uppercase tracking-wider">Revoke Access</span>
                              {editAccessRevoked && (
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-widest bg-amber-500/20 text-amber-400 border border-amber-500/30">
                                  Access Revoked
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              Toggle to immediately prevent this account from logging into the portal and mobile application.
                            </p>
                          </div>

                          <button
                            type="button"
                            role="switch"
                            aria-checked={editAccessRevoked}
                            onClick={() => setEditAccessRevoked(!editAccessRevoked)}
                            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-amber-500/30 ${
                              editAccessRevoked ? 'bg-amber-600' : 'bg-slate-800'
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                                editAccessRevoked ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Section 3: Health & Emergency */}
                  <div className="space-y-3 p-4 bg-rose-955/5 rounded-xl border border-rose-500/10">
                    <h5 className="text-[10px] font-bold text-rose-400 uppercase tracking-widest border-b border-rose-900/60 pb-1.5 mb-2">
                      3. Health & Emergency Credentials
                    </h5>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Emergency Contact Name</label>
                        <input 
                          type="text" 
                          value={editEmergencyName}
                          onChange={(e) => setEditEmergencyName(e.target.value)}
                          placeholder="Contact name"
                          className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500/10 transition-all"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Emergency Contact Phone</label>
                        <input 
                          type="text" 
                          value={editEmergencyPhone}
                          onChange={(e) => setEditEmergencyPhone(e.target.value)}
                          placeholder="Contact phone"
                          className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500/10 transition-all"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Blood Group</label>
                        <select
                          value={editBloodGroup}
                          onChange={(e) => setEditBloodGroup(e.target.value)}
                          className="w-full bg-slate-950/60 border border-slate-800 text-slate-200 focus:outline-none focus:border-cyan-500/50 text-xs cursor-pointer rounded-xl py-2 px-3 text-slate-100 bg-[#090d16]"
                        >
                          <option value="">Select Blood Group...</option>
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
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block ml-1">Medical Notes</label>
                        <input 
                          type="text" 
                          value={editMedicalConditions}
                          onChange={(e) => setEditMedicalConditions(e.target.value)}
                          placeholder="Allergies, chronic conditions"
                          className="w-full bg-slate-950/60 border border-slate-800 focus:border-cyan-500/50 text-slate-100 rounded-xl py-2 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500/10 transition-all"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 flex gap-3">
                    <button
                      type="submit"
                      disabled={isDbActionLoading}
                      className="w-full py-2.5 bg-gradient-to-r from-cyan-500 to-cyan-400 hover:from-cyan-400 hover:to-cyan-300 text-slate-950 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isDbActionLoading ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Saving Changes...</span>
                        </>
                      ) : (
                        <span>Save Profile Changes</span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsEditingProfile(false)}
                      className="w-full py-2.5 bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition-all cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  {(selectedProfile.terminated || selectedProfile.isTerminated) && (
                    <div className="p-3.5 rounded-xl bg-rose-955/20 border border-rose-500/40 text-xs flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                        <div>
                          <span className="font-bold text-rose-300 block">Employee Record Terminated</span>
                          <span className="text-slate-400 text-[10px]">
                            Date of Termination: <strong className="text-rose-200">{selectedProfile.terminationDate || 'Not recorded'}</strong>
                          </span>
                        </div>
                      </div>
                      <span className="text-[9px] font-bold text-rose-400 uppercase tracking-widest px-2 py-0.5 rounded bg-rose-500/10 border border-rose-500/20">
                        Terminated
                      </span>
                    </div>
                  )}

                  {/* Revoke / Restore Access Action Control */}
                  <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <span className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5 text-cyan-400" />
                        Portal Login Access
                      </span>
                      <p className="text-[10px] text-slate-400">
                        {(selectedProfile.accessRevoked || selectedProfile.isAccessRevoked || selectedProfile.status === 'Inactive')
                          ? 'Access is currently revoked. User cannot log in.'
                          : 'Access is active. User is authorized to log in.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleRevokeAccess(selectedProfile.id, Boolean(selectedProfile.accessRevoked || selectedProfile.isAccessRevoked || selectedProfile.status === 'Inactive'), selectedProfile.name)}
                      disabled={isDbActionLoading || ['admin@apecpowersolutions.com', 'managingdirector@apecpowersolutions.com'].includes(selectedProfile.email?.toLowerCase())}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40 shrink-0 ${
                        (selectedProfile.accessRevoked || selectedProfile.isAccessRevoked || selectedProfile.status === 'Inactive')
                          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25'
                          : 'bg-rose-500/15 text-rose-400 border border-rose-500/30 hover:bg-rose-500/25'
                      }`}
                    >
                      {(selectedProfile.accessRevoked || selectedProfile.isAccessRevoked || selectedProfile.status === 'Inactive') ? 'Restore Access' : 'Revoke Access'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-4 text-xs bg-slate-950/45 p-4 rounded-xl border border-slate-900/60 font-mono">
                    <div className="space-y-1">
                      <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Branch</span>
                      <span className="text-slate-350 font-bold flex items-center gap-1.5">
                        <Briefcase className="w-3.5 h-3.5 text-cyan-500" />
                        {selectedProfile.branch || selectedProfile.department || 'Vijayawada'}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Status</span>
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                        selectedProfile.terminated || selectedProfile.isTerminated
                          ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                          : (selectedProfile.accessRevoked || selectedProfile.isAccessRevoked || selectedProfile.status === 'Inactive')
                            ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                            : selectedProfile.status === 'Active'
                              ? 'bg-green-500/10 text-green-450 border border-green-500/20'
                              : selectedProfile.status === 'Site Visit'
                                ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/20'
                                : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                      }`}>
                        {selectedProfile.terminated || selectedProfile.isTerminated ? 'Terminated' : (selectedProfile.accessRevoked || selectedProfile.isAccessRevoked) ? 'Revoked' : (selectedProfile.status || 'Active')}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <span className="text-slate-500 block uppercase tracking-wider text-[9px]">ESI Number</span>
                      <span className={`text-slate-350 font-bold block truncate ${showSensitiveProfileFields ? 'select-all' : 'select-none tracking-widest'}`}>{showSensitiveProfileFields ? (selectedProfile.esiNumber || 'N/A') : maskSensitiveValue(selectedProfile.esiNumber)}</span>
                    </div>
                    <div className="space-y-1">
                      <span className="text-slate-500 block uppercase tracking-wider text-[9px]">PF Number</span>
                      <span className={`text-slate-350 font-bold block truncate ${showSensitiveProfileFields ? 'select-all' : 'select-none tracking-widest'}`}>{showSensitiveProfileFields ? (selectedProfile.pfNumber || 'N/A') : maskSensitiveValue(selectedProfile.pfNumber)}</span>
                    </div>
                    <div className="space-y-1">
                      <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Aadhar Number</span>
                      <span className={`text-slate-350 font-bold block truncate ${showSensitiveProfileFields ? 'select-all' : 'select-none tracking-widest'}`}>{showSensitiveProfileFields ? (selectedProfile.aadharNumber || 'N/A') : maskSensitiveValue(selectedProfile.aadharNumber)}</span>
                    </div>
                    <div className="space-y-1">
                      <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Email Address</span>
                      <span className="text-slate-350 font-bold block truncate">{selectedProfile.email}</span>
                    </div>
                    <div className="space-y-1">
                      <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Phone Number</span>
                      <span className="text-slate-350 font-bold flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-cyan-500" />
                        {selectedProfile.phone || 'N/A'}
                      </span>
                    </div>
                    <div className="space-y-1 col-span-2 border-t border-slate-900/80 pt-2 mt-1">
                      <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Joined Date</span>
                      <span className="text-slate-350 font-bold flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-cyan-500" />
                        {selectedProfile.joinedDate ? new Date(selectedProfile.joinedDate).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : 'N/A'}
                      </span>
                    </div>
                    <div className="space-y-1 col-span-2 border-t border-slate-900/80 pt-2 mt-1">
                      <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Last Active</span>
                      <span className="text-slate-350 font-bold flex items-center gap-1.5 font-mono">
                        <Activity className="w-3.5 h-3.5 text-cyan-500" />
                        {selectedProfile.lastActive ? (
                          selectedProfile.lastActive.toDate ? selectedProfile.lastActive.toDate().toLocaleString() : new Date(selectedProfile.lastActive).toLocaleString()
                        ) : 'Never'}
                      </span>
                    </div>
                    <div className="space-y-1 col-span-2 border-t border-slate-900/80 pt-2 flex justify-between items-center gap-4">
                      <div className="min-w-0 flex-1">
                        <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Verification Link</span>
                        <a 
                          href={getVerificationUrl(selectedProfile)} 
                          target="_blank" 
                          rel="noreferrer" 
                          className="text-cyan-400 hover:underline font-bold text-[10px] block truncate"
                          title="Open Profile Page"
                        >
                          {getVerificationUrl(selectedProfile).replace(/^https?:\/\//, '')}
                        </a>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(getVerificationUrl(selectedProfile));
                          alert("Employee profile verification link copied to clipboard!");
                        }}
                        className="px-2.5 py-1 bg-slate-950 border border-slate-900 hover:border-cyan-500/30 hover:text-cyan-400 text-slate-400 rounded-lg text-[9.5px] font-bold transition-all cursor-pointer font-mono shrink-0"
                      >
                        Copy Link
                      </button>
                    </div>
                  </div>

                  {/* Personal & Address Details */}
                  <div className="space-y-2">
                    <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block">Personal & Address Details</span>
                    <div className="grid grid-cols-2 gap-4 text-xs bg-slate-950/40 p-4 rounded-xl border border-slate-900/60 font-mono">
                      <div className="space-y-1">
                        <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Father's Name</span>
                        <span className="text-slate-350 font-bold block truncate">{selectedProfile.fatherName || 'N/A'}</span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Gender</span>
                        <span className="text-slate-350 font-bold block truncate">{selectedProfile.gender || 'N/A'}</span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Date of Birth</span>
                        <span className="text-slate-350 font-bold block truncate">{selectedProfile.dob || 'N/A'}</span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Marital Status</span>
                        <span className="text-slate-350 font-bold block truncate">{selectedProfile.maritalStatus || 'N/A'}</span>
                      </div>
                      <div className="space-y-1 col-span-2">
                        <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Qualification</span>
                        <span className="text-slate-355 font-semibold block">{selectedProfile.qualification || 'N/A'}</span>
                      </div>
                      <div className="space-y-1 col-span-2 border-t border-slate-900/60 pt-2 mt-1">
                        <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Present Address</span>
                        <span className="text-slate-300 block text-xs leading-normal select-all">{selectedProfile.presentAddress || 'N/A'}</span>
                      </div>
                      <div className="space-y-1 col-span-2 border-t border-slate-900/60 pt-2 mt-1">
                        <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Permanent Address</span>
                        <span className="text-slate-300 block text-xs leading-normal select-all">{selectedProfile.permanentAddress || 'N/A'}</span>
                      </div>
                    </div>
                  </div>

                  {/* Bank Account Details */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block">Bank Account Details &amp; ID</span>
                      <button
                        type="button"
                        onClick={() => setShowSensitiveProfileFields((v) => !v)}
                        className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] font-semibold text-cyan-400 cursor-pointer"
                      >
                        {showSensitiveProfileFields ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        <span>{showSensitiveProfileFields ? 'Hide' : 'Show'}</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-4 text-xs bg-slate-950/20 p-4 rounded-xl border border-white/5 font-mono">
                      <div className="space-y-1">
                        <span className="text-slate-500 block uppercase tracking-wider text-[9px]">PAN Card</span>
                        <span className={`text-slate-200 font-bold block truncate ${showSensitiveProfileFields ? 'select-all' : 'select-none tracking-widest'}`}>{showSensitiveProfileFields ? (selectedProfile.pan || 'N/A') : maskSensitiveValue(selectedProfile.pan)}</span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Bank Account Name</span>
                        <span className={`text-slate-200 font-bold block truncate ${showSensitiveProfileFields ? 'select-all' : 'select-none tracking-widest'}`}>{showSensitiveProfileFields ? (selectedProfile.bankAccountName || 'N/A') : maskSensitiveValue(selectedProfile.bankAccountName)}</span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Account Number</span>
                        <span className={`text-slate-200 font-bold block truncate ${showSensitiveProfileFields ? 'select-all' : 'select-none tracking-widest'}`}>{showSensitiveProfileFields ? (selectedProfile.bankAccountNumber || 'N/A') : maskSensitiveValue(selectedProfile.bankAccountNumber)}</span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-slate-500 block uppercase tracking-wider text-[9px]">IFSC Code</span>
                        <span className={`text-cyan-400 font-bold block truncate ${showSensitiveProfileFields ? 'select-all' : 'select-none tracking-widest'}`}>{showSensitiveProfileFields ? (selectedProfile.bankIfsc || 'N/A') : maskSensitiveValue(selectedProfile.bankIfsc)}</span>
                      </div>
                      <div className="space-y-1 col-span-2 border-t border-slate-900/60 pt-2 mt-1">
                        <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Portal Login Password</span>
                        <span className={`text-cyan-400 font-bold block ${showSensitiveProfileFields ? 'select-all' : 'select-none tracking-widest'}`}>{showSensitiveProfileFields ? (selectedProfile.password || 'N/A') : maskSensitiveValue(selectedProfile.password)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Emergency & Medical Credentials */}
                  <div className="space-y-2">
                    <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block">Emergency & Medical Info</span>
                    <div className="grid grid-cols-2 gap-4 text-xs bg-rose-955/5 p-4 rounded-xl border border-rose-500/10 font-mono">
                      <div className="space-y-1">
                        <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Emergency Contact</span>
                        <span className="text-slate-200 font-bold block truncate">{selectedProfile.emergencyName || 'N/A'}</span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Contact Phone</span>
                        <span className="text-slate-200 font-bold block truncate">{selectedProfile.emergencyPhone || 'N/A'}</span>
                      </div>
                      <div className="space-y-1 col-span-2 border-t border-slate-900/60 pt-2 mt-1 flex justify-between gap-6">
                        <div className="space-y-1">
                          <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Blood Group</span>
                          <span className="text-rose-400 font-bold flex items-center gap-1 text-rose-405">
                            <span className="text-[10px]">🩸</span> {selectedProfile.bloodGroup || 'N/A'}
                          </span>
                        </div>
                        <div className="space-y-1 flex-1">
                          <span className="text-slate-500 block uppercase tracking-wider text-[9px]">Medical Notes</span>
                          <span className="text-slate-355 font-medium block truncate" title={selectedProfile.medicalConditions}>
                            {selectedProfile.medicalConditions || 'None'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block">Skills & Certifications</span>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedProfile.skills && selectedProfile.skills.length > 0 ? (
                        selectedProfile.skills.map((skill: string, idx: number) => (
                          <span key={idx} className="px-2.5 py-1 rounded bg-slate-950 border border-slate-900 text-xs text-slate-400 font-semibold flex items-center gap-1">
                            <Award className="w-3 h-3 text-cyan-500" />
                            {skill}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-slate-500 italic">No specialized skills/certifications listed</span>
                      )}
                    </div>
                  </div>
                </>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
