import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Calendar,
  Clock,
  CheckCircle2,
  XCircle,
  Plus,
  Loader2,
  Search,
  User,
  AlertCircle,
  FileText,
  ChevronDown,
  Eye,
  Trash2,
  Download,
  Filter,
  Paperclip,
  Building,
  Briefcase,
  X,
  Check,
  ArrowRight,
  ShieldCheck,
  AlertTriangle,
  RotateCcw,
  SquarePen,
  Ban,
  Phone,
  Mail,
  ChevronLeft
} from 'lucide-react';
import {
  collection,
  onSnapshot,
  addDoc,
  doc,
  updateDoc,
  deleteDoc,
  Timestamp,
  query,
  where
} from 'firebase/firestore';
import { useOutletContext } from 'react-router-dom';
import { db, auth } from '../firebase';
import { supabase } from '../supabase';
import SearchBar from './common/SearchBar';
import ImageViewerModal from './ImageViewerModal';
import { buildScopedQueries, classifyErpError, recordStructuredDiagnostic } from '../utils/firestoreQueryScope';

export interface LeaveTimelineEvent {
  action: string;
  actor: string;
  actorEmail?: string;
  timestamp: any;
  note?: string;
}

export interface LeaveRecord {
  id: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  employeeEmail: string;
  department?: string;
  designation?: string;
  photoUrl?: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  durationDays: number;
  reason: string;
  attachmentUrl?: string;
  attachmentName?: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';
  appliedBy?: string;
  appliedByEmail?: string;
  reviewedBy?: string;
  reviewerEmail?: string;
  reviewedAt?: any;
  rejectionReason?: string;
  cancelledBy?: string;
  cancelledByEmail?: string;
  cancelledAt?: any;
  cancellationReason?: string;
  updatedBy?: string;
  updatedAt?: any;
  timestamp: any;
  timeline?: LeaveTimelineEvent[];
}

export const LEAVE_TYPES = [
  { value: 'Casual', label: 'Casual Leave', desc: 'Short personal time off' },
  { value: 'Sick', label: 'Sick Leave', desc: 'Medical ailments and recovery' },
  { value: 'Annual', label: 'Annual Leave', desc: 'Planned yearly vacation' },
  { value: 'Emergency', label: 'Emergency Leave', desc: 'Urgent family / unexpected events' },
  { value: 'Medical', label: 'Medical Leave', desc: 'Extended medical conditions' },
  { value: 'Unpaid', label: 'Unpaid Leave', desc: 'Leave without pay' },
  { value: 'Other', label: 'Other', desc: 'Special circumstances' }
];

export default function Leaves() {
  const {
    setFirestoreError,
    isDbActionLoading,
    setIsDbActionLoading,
    isAdmin,
    isManager,
    userAccess,
    userProfile,
    userPermissions
  } = useOutletContext<any>();

  const activeEmail = (userProfile?.email || auth?.currentUser?.email || '').toLowerCase();
  const ADMIN_PHONES = ['+918499903275', '918499903275', '8499903275', '+919999999999'];
  const userPhone = (userProfile?.phone || auth?.currentUser?.phoneNumber || (activeEmail.endsWith('@apec-erp.local') ? activeEmail.split('@')[0] : '')).replace(/[\s+-]/g, '');
  const isPhoneAdmin = ADMIN_PHONES.some(p => p.replace(/[\s+-]/g, '') === userPhone);

  const isUserAdmin = Boolean(
    isAdmin ||
    isPhoneAdmin ||
    localStorage.getItem('apec_isAdmin') === 'true' ||
    activeEmail === 'admin@apecpowersolutions.com' ||
    activeEmail === 'managingdirector@apecpowersolutions.com' ||
    userProfile?.accessRole?.toLowerCase() === 'admin' ||
    userProfile?.roleType?.toLowerCase() === 'admin' ||
    userProfile?.role?.toLowerCase() === 'admin' ||
    userPermissions?.deleteLeaves === true ||
    userPermissions?.manageTeam === true
  );

  const isUserManager = Boolean(
    isUserAdmin ||
    userPermissions?.manageTeam ||
    userPermissions?.manageSchedules
  );

  // Real-time Data
  const [leavesList, setLeavesList] = useState<LeaveRecord[]>([]);
  const [teamList, setTeamList] = useState<any[]>([]);
  const [isLeavesLoading, setIsLeavesLoading] = useState(true);

  // Search & Filter
  const [searchTerm, setSearchTerm] = useState('');
  const [statusTab, setStatusTab] = useState<'all' | 'Pending' | 'Approved' | 'Rejected' | 'Cancelled'>('all');
  const [leaveTypeFilter, setLeaveTypeFilter] = useState<string>('all');
  const [departmentFilter, setDepartmentFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const rowsPerPage = 10;

  // Active Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [viewingLeave, setViewingLeave] = useState<LeaveRecord | null>(null);
  const [editingLeave, setEditingLeave] = useState<LeaveRecord | null>(null);
  const [approvingLeave, setApprovingLeave] = useState<LeaveRecord | null>(null);
  const [rejectingLeave, setRejectingLeave] = useState<LeaveRecord | null>(null);
  const [cancellingLeave, setCancellingLeave] = useState<LeaveRecord | null>(null);
  const [deletingLeave, setDeletingLeave] = useState<LeaveRecord | null>(null);

  // ImageViewerModal state
  const [viewerImage, setViewerImage] = useState<{ url: string; name: string } | null>(null);

  // Form states - Create
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [createLeaveType, setCreateLeaveType] = useState('Casual');
  const [createStartDate, setCreateStartDate] = useState('');
  const [createEndDate, setCreateEndDate] = useState('');
  const [createReason, setCreateReason] = useState('');
  const [createAttachment, setCreateAttachment] = useState<File | null>(null);
  const [createAttachmentPreview, setCreateAttachmentPreview] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Form states - Edit
  const [editLeaveType, setEditLeaveType] = useState('Casual');
  const [editStartDate, setEditStartDate] = useState('');
  const [editEndDate, setEditEndDate] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editAttachment, setEditAttachment] = useState<File | null>(null);
  const [editAttachmentUrl, setEditAttachmentUrl] = useState<string | null>(null);
  const [editAttachmentName, setEditAttachmentName] = useState<string | null>(null);
  const [editFormError, setEditFormError] = useState<string | null>(null);

  // Rejection, Cancellation & Deletion Reason inputs
  const [rejectionReasonInput, setRejectionReasonInput] = useState('');
  const [cancellationReasonInput, setCancellationReasonInput] = useState('');
  const [deletionReasonInput, setDeletionReasonInput] = useState('');

  // Toast Notification
  const [toast, setToast] = useState<{ type: 'success' | 'error'; title: string; message: string } | null>(null);

  const showToast = (type: 'success' | 'error', title: string, message: string) => {
    setToast({ type, title, message });
    setTimeout(() => {
      setToast(null);
    }, 4500);
  };

  // 1. Fetch team members from Firestore
  useEffect(() => {
    if (!db) {
      // Offline fallback
      setTeamList([
        {
          id: userProfile?.id || 'admin-1',
          name: userProfile?.name || 'Teja Ganugula',
          email: activeEmail || 'admin@apecpowersolutions.com',
          employeeId: userProfile?.employeeId || 'GT-001',
          role: 'Technical Intern',
          branch: 'Operations Control',
          department: 'Operations Control'
        }
      ]);
      return;
    }

    const sourceCol = isUserAdmin ? 'team' : 'team_directory';
    const unsubTeam = onSnapshot(collection(db, sourceCol), (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setTeamList(list);
    }, (err) => {
      recordStructuredDiagnostic(classifyErpError(err, 'Leaves', 'team-directory-listener'));
      console.error('Error subscribing to directory in Leaves:', err?.code);
    });

    return () => unsubTeam();
  }, [activeEmail, userProfile, isUserAdmin]);

  // Resolve current active employee profile
  const currentEmployee = useMemo(() => {
    if (!teamList.length) {
      return {
        id: userProfile?.id || auth?.currentUser?.uid || 'user-1',
        name: userProfile?.name || auth?.currentUser?.displayName || 'APEC Employee',
        email: activeEmail,
        employeeId: userProfile?.employeeId || 'APEC-MEMBER',
        branch: userProfile?.branch || userProfile?.department || 'Operations Control',
        role: userProfile?.role || 'Staff Member'
      };
    }
    const matched = teamList.find(t => t.email?.toLowerCase() === activeEmail);
    if (matched) return matched;
    return teamList[0];
  }, [teamList, activeEmail, userProfile]);

  // Set default selected employee when opening create modal
  useEffect(() => {
    if (isAddModalOpen && !selectedEmpId) {
      setSelectedEmpId(currentEmployee?.id || '');
    }
  }, [isAddModalOpen, selectedEmpId, currentEmployee]);

  // 2. Fetch leaves records from Firestore
  useEffect(() => {
    if (!db) {
      const mockLeaves: LeaveRecord[] = [
        {
          id: '1',
          employeeId: currentEmployee?.id || 'emp-1',
          employeeCode: currentEmployee?.employeeId || 'GT-001',
          employeeName: currentEmployee?.name || 'Teja Ganugula',
          employeeEmail: activeEmail || 'admin@apecpowersolutions.com',
          department: 'Operations Control',
          designation: 'Technical Intern',
          leaveType: 'Sick',
          startDate: new Date().toISOString().slice(0, 10),
          endDate: new Date().toISOString().slice(0, 10),
          durationDays: 1,
          reason: 'Medical recovery and health checkup',
          status: 'Approved',
          appliedBy: currentEmployee?.name || 'Teja Ganugula',
          reviewedBy: 'Pradeep Moses (Managing Director)',
          reviewedAt: Timestamp.now(),
          timestamp: Timestamp.now(),
          timeline: [
            {
              action: 'Submitted',
              actor: 'Teja Ganugula',
              timestamp: Timestamp.now(),
              note: 'Initial application'
            },
            {
              action: 'Approved',
              actor: 'Pradeep Moses',
              timestamp: Timestamp.now(),
              note: 'Approved by Managing Director'
            }
          ]
        }
      ];
      setLeavesList(mockLeaves);
      setIsLeavesLoading(false);
      return;
    }

    const leavesRef = collection(db, 'leaves');
    const { queries } = buildScopedQueries(
      leavesRef,
      {
        isAdmin: isUserAdmin,
        userAccess: userAccess || (isUserManager ? { role: 'MANAGER' } : undefined),
        userProfile,
        authUid: auth?.currentUser?.uid,
        authEmail: activeEmail,
      },
      { emailField: 'employeeEmail', employeeIdField: 'employeeId', scopedLimit: 120, adminLimit: 250 }
    );

    if (queries.length === 0) {
      setLeavesList([]);
      setIsLeavesLoading(false);
      return;
    }

    const docsMap = new Map<string, LeaveRecord>();
    const unsubs = queries.map((scopedQ) =>
      onSnapshot(scopedQ, (snapshot) => {
        snapshot.docs.forEach(docSnap => {
          const data = docSnap.data();
          const start = data.startDate || '';
          const end = data.endDate || start;
          let days = data.durationDays;
          if (!days && start && end) {
            const s = new Date(start);
            const e = new Date(end);
            days = Math.max(1, Math.ceil((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1);
          }

          docsMap.set(docSnap.id, {
            id: docSnap.id,
            ...data,
            durationDays: days || 1,
            timestamp: data.timestamp
          } as LeaveRecord);
        });

        const list = Array.from(docsMap.values());
        list.sort((a, b) => {
          const tA = a.timestamp?.seconds || 0;
          const tB = b.timestamp?.seconds || 0;
          return tB - tA;
        });

        setLeavesList(list);
        setIsLeavesLoading(false);
      }, (err) => {
        recordStructuredDiagnostic(classifyErpError(err, 'Leaves', 'leaves-listener'));
        console.error('Leaves listener error:', err?.code);
        setIsLeavesLoading(false);
      })
    );

    return () => unsubs.forEach(u => u());
  }, [isUserAdmin, isUserManager, userAccess, userProfile, activeEmail]);

  // Duration Helper
  const calculateDuration = (startStr: string, endStr: string): number => {
    if (!startStr || !endStr) return 0;
    const start = new Date(startStr);
    const end = new Date(endStr);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return 0;
    const diff = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    return Math.max(1, diff);
  };

  // Date Range Formatter
  const formatDateRange = (startStr: string, endStr: string) => {
    if (!startStr) return 'N/A';
    try {
      const s = new Date(startStr);
      const startFormatted = s.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      if (!endStr || endStr === startStr) return startFormatted;
      const e = new Date(endStr);
      const endFormatted = e.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      return `${startFormatted} – ${endFormatted}`;
    } catch {
      return `${startStr} – ${endStr}`;
    }
  };

  // Overlap Validation Check
  const checkOverlap = (empEmail: string, startStr: string, endStr: string, excludeId?: string): LeaveRecord | null => {
    const start = new Date(startStr);
    start.setHours(0, 0, 0, 0);
    const end = new Date(endStr);
    end.setHours(23, 59, 59, 999);

    return leavesList.find(leave => {
      if (excludeId && leave.id === excludeId) return false;
      if (leave.status !== 'Approved' && leave.status !== 'Pending') return false;
      if (leave.employeeEmail?.toLowerCase() !== empEmail.toLowerCase()) return false;

      const lStart = new Date(leave.startDate);
      lStart.setHours(0, 0, 0, 0);
      const lEnd = new Date(leave.endDate);
      lEnd.setHours(23, 59, 59, 999);

      // Overlap formula: (start <= lEnd) && (end >= lStart)
      return start <= lEnd && end >= lStart;
    }) || null;
  };

  // Upload Attachment Helper
  const uploadAttachment = async (file: File, empId: string): Promise<{ url: string; name: string } | null> => {
    try {
      const ext = file.name.split('.').pop() || 'file';
      const path = `leave-attachments/${empId}-${Date.now()}.${ext}`;

      if (supabase) {
        const { error } = await supabase.storage
          .from('APECERP')
          .upload(path, file, { cacheControl: '3600', upsert: true });

        if (!error) {
          const { data } = supabase.storage.from('APECERP').getPublicUrl(path);
          return { url: data.publicUrl, name: file.name };
        }
      }

      // Base64 Fallback
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          resolve({ url: reader.result as string, name: file.name });
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      });
    } catch (err) {
      console.warn('Attachment upload fallback warning:', err);
      return null;
    }
  };

  // CREATE LEAVE
  const handleCreateLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const targetEmp = teamList.find(t => t.id === selectedEmpId) || currentEmployee;
    if (!targetEmp) {
      setFormError('Please select a valid employee.');
      return;
    }

    if (!createStartDate || !createEndDate) {
      setFormError('Start date and end date are required.');
      return;
    }

    const duration = calculateDuration(createStartDate, createEndDate);
    if (duration <= 0) {
      setFormError('End date cannot be earlier than start date.');
      return;
    }

    if (!createReason.trim()) {
      setFormError('Please provide a reason for the leave.');
      return;
    }

    // Overlap validation
    const overlap = checkOverlap(targetEmp.email, createStartDate, createEndDate);
    if (overlap) {
      setFormError(`Date conflict: ${targetEmp.name} already has a ${overlap.status} ${overlap.leaveType} leave from ${overlap.startDate} to ${overlap.endDate}.`);
      return;
    }

    setIsDbActionLoading(true);
    try {
      let attachmentData: { url: string; name: string } | null = null;
      if (createAttachment) {
        attachmentData = await uploadAttachment(createAttachment, targetEmp.employeeId || targetEmp.id);
      }

      const activeName = userProfile?.name || auth?.currentUser?.displayName || 'User';

      const newLeave: Omit<LeaveRecord, 'id'> = {
        employeeId: targetEmp.id,
        employeeCode: targetEmp.employeeId || 'APEC-MEMBER',
        employeeName: targetEmp.name,
        employeeEmail: targetEmp.email,
        department: targetEmp.department || targetEmp.branch || 'Operations Control',
        designation: targetEmp.role || 'Staff Member',
        photoUrl: targetEmp.photoUrl || '',
        leaveType: createLeaveType,
        startDate: createStartDate,
        endDate: createEndDate,
        durationDays: duration,
        reason: createReason.trim(),
        attachmentUrl: attachmentData?.url || '',
        attachmentName: attachmentData?.name || '',
        status: 'Pending',
        ...(auth?.currentUser?.uid ? { authUid: auth.currentUser.uid, userId: auth.currentUser.uid } : {}),
        appliedBy: activeName,
        appliedByEmail: activeEmail,
        timestamp: Timestamp.now(),
        timeline: [
          {
            action: 'Request Submitted',
            actor: activeName,
            actorEmail: activeEmail,
            timestamp: Timestamp.now(),
            note: `Submitted ${createLeaveType} leave for ${duration} day(s)`
          }
        ]
      };

      if (db) {
        const docRef = await addDoc(collection(db, 'leaves'), newLeave);

        // Audit Activity
        await addDoc(collection(db, 'activities'), {
          title: 'New Leave Request',
          desc: `${targetEmp.name} applied for ${createLeaveType} leave (${createStartDate} to ${createEndDate})`,
          type: 'settings',
          timestamp: Timestamp.now(),
          actorId: userProfile?.id || auth?.currentUser?.uid || 'unknown',
          actorName: activeName,
          leaveId: docRef.id
        });
      } else {
        // Local state fallback
        const mockItem: LeaveRecord = {
          id: `local-${Date.now()}`,
          ...newLeave
        };
        setLeavesList(prev => [mockItem, ...prev]);
      }

      // Reset Form & Close Modal
      setCreateStartDate('');
      setCreateEndDate('');
      setCreateReason('');
      setCreateAttachment(null);
      setCreateAttachmentPreview(null);
      setIsAddModalOpen(false);
      showToast('success', 'Leave Request Created', 'Your leave request has been submitted successfully for review.');
    } catch (err: any) {
      console.error('Error submitting leave:', err);
      setFormError('Failed to submit leave application. Please try again.');
    } finally {
      setIsDbActionLoading(false);
    }
  };

  // OPEN EDIT MODAL
  const openEditModal = (leave: LeaveRecord) => {
    setEditingLeave(leave);
    setEditLeaveType(leave.leaveType);
    setEditStartDate(leave.startDate);
    setEditEndDate(leave.endDate);
    setEditReason(leave.reason);
    setEditAttachmentUrl(leave.attachmentUrl || null);
    setEditAttachmentName(leave.attachmentName || null);
    setEditAttachment(null);
    setEditFormError(null);
  };

  // UPDATE LEAVE
  const handleUpdateLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLeave) return;
    setEditFormError(null);

    if (!editStartDate || !editEndDate) {
      setEditFormError('Start date and end date are required.');
      return;
    }

    const duration = calculateDuration(editStartDate, editEndDate);
    if (duration <= 0) {
      setEditFormError('End date cannot be earlier than start date.');
      return;
    }

    if (!editReason.trim()) {
      setEditFormError('Reason is required.');
      return;
    }

    // Overlap validation excluding current leave
    const overlap = checkOverlap(editingLeave.employeeEmail, editStartDate, editEndDate, editingLeave.id);
    if (overlap) {
      setEditFormError(`Date conflict: An active or pending leave already exists for ${editingLeave.employeeName} from ${overlap.startDate} to ${overlap.endDate}.`);
      return;
    }

    setIsDbActionLoading(true);
    try {
      let attachmentUrl = editAttachmentUrl || '';
      let attachmentName = editAttachmentName || '';

      if (editAttachment) {
        const uploaded = await uploadAttachment(editAttachment, editingLeave.employeeCode || editingLeave.employeeId);
        if (uploaded) {
          attachmentUrl = uploaded.url;
          attachmentName = uploaded.name;
        }
      }

      const activeName = userProfile?.name || auth?.currentUser?.displayName || 'User';

      const updatedTimeline = [
        ...(editingLeave.timeline || []),
        {
          action: 'Request Modified',
          actor: activeName,
          actorEmail: activeEmail,
          timestamp: Timestamp.now(),
          note: `Modified dates to ${editStartDate} – ${editEndDate} (${duration} days)`
        }
      ];

      const updates: Partial<LeaveRecord> = {
        leaveType: editLeaveType,
        startDate: editStartDate,
        endDate: editEndDate,
        durationDays: duration,
        reason: editReason.trim(),
        attachmentUrl,
        attachmentName,
        updatedBy: activeName,
        updatedAt: Timestamp.now(),
        timeline: updatedTimeline
      };

      if (db) {
        await updateDoc(doc(db, 'leaves', editingLeave.id), updates);

        // Audit Activity
        await addDoc(collection(db, 'activities'), {
          title: 'Leave Request Updated',
          desc: `Leave request for ${editingLeave.employeeName} was modified by ${activeName}`,
          type: 'settings',
          timestamp: Timestamp.now(),
          actorId: userProfile?.id || auth?.currentUser?.uid || 'unknown',
          actorName: activeName,
          leaveId: editingLeave.id
        });
      } else {
        setLeavesList(prev => prev.map(l => l.id === editingLeave.id ? { ...l, ...updates } : l));
      }

      setEditingLeave(null);
      if (viewingLeave && viewingLeave.id === editingLeave.id) {
        setViewingLeave(prev => prev ? { ...prev, ...updates } : null);
      }
      showToast('success', 'Leave Request Updated', 'Changes were saved successfully.');
    } catch (err) {
      console.error('Error updating leave:', err);
      setEditFormError('Failed to update leave record. Please try again.');
    } finally {
      setIsDbActionLoading(false);
    }
  };

  // APPROVE LEAVE
  const handleConfirmApprove = async () => {
    if (!approvingLeave || !isUserManager) return;
    setIsDbActionLoading(true);
    try {
      const activeName = userProfile?.name || auth?.currentUser?.displayName || 'Admin';

      const updatedTimeline = [
        ...(approvingLeave.timeline || []),
        {
          action: 'Approved',
          actor: activeName,
          actorEmail: activeEmail,
          timestamp: Timestamp.now(),
          note: 'Leave request approved'
        }
      ];

      const updates: Partial<LeaveRecord> = {
        status: 'Approved',
        reviewedBy: activeName,
        reviewerEmail: activeEmail,
        reviewedAt: Timestamp.now(),
        timeline: updatedTimeline
      };

      if (db) {
        await updateDoc(doc(db, 'leaves', approvingLeave.id), updates);

        // Audit Activity
        await addDoc(collection(db, 'activities'), {
          title: 'Leave Approved',
          desc: `Leave for ${approvingLeave.employeeName} (${approvingLeave.startDate} to ${approvingLeave.endDate}) approved by ${activeName}`,
          type: 'settings',
          timestamp: Timestamp.now(),
          actorId: userProfile?.id || auth?.currentUser?.uid || 'admin',
          actorName: activeName,
          leaveId: approvingLeave.id
        });
      } else {
        setLeavesList(prev => prev.map(l => l.id === approvingLeave.id ? { ...l, ...updates } : l));
      }

      if (viewingLeave && viewingLeave.id === approvingLeave.id) {
        setViewingLeave(prev => prev ? { ...prev, ...updates } : null);
      }
      setApprovingLeave(null);
      showToast('success', 'Leave Approved', `Leave request for ${approvingLeave.employeeName} has been approved.`);
    } catch (err) {
      console.error('Error approving leave:', err);
      showToast('error', 'Approval Failed', 'Unable to approve leave. Please try again.');
    } finally {
      setIsDbActionLoading(false);
    }
  };

  // REJECT LEAVE
  const handleConfirmReject = async () => {
    if (!rejectingLeave || !isUserManager) return;
    if (!rejectionReasonInput.trim()) {
      showToast('error', 'Reason Required', 'Please provide a valid reason for rejecting this leave request.');
      return;
    }

    setIsDbActionLoading(true);
    try {
      const activeName = userProfile?.name || auth?.currentUser?.displayName || 'Admin';

      const updatedTimeline = [
        ...(rejectingLeave.timeline || []),
        {
          action: 'Rejected',
          actor: activeName,
          actorEmail: activeEmail,
          timestamp: Timestamp.now(),
          note: `Rejected: ${rejectionReasonInput.trim()}`
        }
      ];

      const updates: Partial<LeaveRecord> = {
        status: 'Rejected',
        rejectionReason: rejectionReasonInput.trim(),
        reviewedBy: activeName,
        reviewerEmail: activeEmail,
        reviewedAt: Timestamp.now(),
        timeline: updatedTimeline
      };

      if (db) {
        await updateDoc(doc(db, 'leaves', rejectingLeave.id), updates);

        // Audit Activity
        await addDoc(collection(db, 'activities'), {
          title: 'Leave Rejected',
          desc: `Leave for ${rejectingLeave.employeeName} rejected by ${activeName}. Reason: ${rejectionReasonInput.trim()}`,
          type: 'settings',
          timestamp: Timestamp.now(),
          actorId: userProfile?.id || auth?.currentUser?.uid || 'admin',
          actorName: activeName,
          leaveId: rejectingLeave.id
        });
      } else {
        setLeavesList(prev => prev.map(l => l.id === rejectingLeave.id ? { ...l, ...updates } : l));
      }

      if (viewingLeave && viewingLeave.id === rejectingLeave.id) {
        setViewingLeave(prev => prev ? { ...prev, ...updates } : null);
      }
      setRejectingLeave(null);
      setRejectionReasonInput('');
      showToast('success', 'Leave Rejected', `Leave request for ${rejectingLeave.employeeName} has been rejected.`);
    } catch (err) {
      console.error('Error rejecting leave:', err);
      showToast('error', 'Rejection Failed', 'Unable to reject leave. Please try again.');
    } finally {
      setIsDbActionLoading(false);
    }
  };

  // CANCEL LEAVE
  const handleConfirmCancel = async () => {
    if (!cancellingLeave) return;
    if (!cancellationReasonInput.trim()) {
      showToast('error', 'Reason Required', 'Please provide a cancellation reason.');
      return;
    }

    setIsDbActionLoading(true);
    try {
      const activeName = userProfile?.name || auth?.currentUser?.displayName || 'User';

      const updatedTimeline = [
        ...(cancellingLeave.timeline || []),
        {
          action: 'Cancelled',
          actor: activeName,
          actorEmail: activeEmail,
          timestamp: Timestamp.now(),
          note: `Cancelled: ${cancellationReasonInput.trim()}`
        }
      ];

      const updates: Partial<LeaveRecord> = {
        status: 'Cancelled',
        cancellationReason: cancellationReasonInput.trim(),
        cancelledBy: activeName,
        cancelledByEmail: activeEmail,
        cancelledAt: Timestamp.now(),
        timeline: updatedTimeline
      };

      if (db) {
        await updateDoc(doc(db, 'leaves', cancellingLeave.id), updates);

        // Audit Activity
        await addDoc(collection(db, 'activities'), {
          title: 'Leave Cancelled',
          desc: `Leave for ${cancellingLeave.employeeName} cancelled by ${activeName}. Reason: ${cancellationReasonInput.trim()}`,
          type: 'settings',
          timestamp: Timestamp.now(),
          actorId: userProfile?.id || auth?.currentUser?.uid || 'unknown',
          actorName: activeName,
          leaveId: cancellingLeave.id
        });
      } else {
        setLeavesList(prev => prev.map(l => l.id === cancellingLeave.id ? { ...l, ...updates } : l));
      }

      if (viewingLeave && viewingLeave.id === cancellingLeave.id) {
        setViewingLeave(prev => prev ? { ...prev, ...updates } : null);
      }
      setCancellingLeave(null);
      setCancellationReasonInput('');
      showToast('success', 'Leave Cancelled', `Leave request has been cancelled.`);
    } catch (err) {
      console.error('Error cancelling leave:', err);
      showToast('error', 'Cancellation Failed', 'Unable to cancel leave. Please try again.');
    } finally {
      setIsDbActionLoading(false);
    }
  };

  // DELETE LEAVE
  const handleConfirmDelete = async () => {
    if (!deletingLeave) return;

    // Strict Authorization check: Administrators can delete any eligible record; Staff only their own pending
    const isOwn = Boolean(
      (deletingLeave.employeeEmail && activeEmail && deletingLeave.employeeEmail.toLowerCase() === activeEmail) ||
      (currentEmployee?.id && deletingLeave.employeeId === currentEmployee.id) ||
      (currentEmployee?.employeeId && deletingLeave.employeeCode === currentEmployee.employeeId)
    );
    const isAuthorized = isUserAdmin || (deletingLeave.status === 'Pending' && isOwn);

    if (!isAuthorized) {
      showToast('error', 'Unauthorized', 'You do not have permission to delete this leave request.');
      setDeletingLeave(null);
      setDeletionReasonInput('');
      return;
    }

    setIsDbActionLoading(true);
    try {
      const activeName = userProfile?.name || auth?.currentUser?.displayName || (isUserAdmin ? 'Administrator' : 'Employee');
      const deletionReason = deletionReasonInput.trim() || 'Leave record removed';

      if (db) {
        // 1. Record immutable audit activity in Firestore BEFORE deleting the record
        await addDoc(collection(db, 'activities'), {
          title: 'Leave Request Deleted',
          desc: `Leave request for ${deletingLeave.employeeName} (${deletingLeave.leaveType} Leave, ${deletingLeave.startDate} to ${deletingLeave.endDate}, Previous Status: ${deletingLeave.status}) was permanently deleted by ${activeName}. Reason: ${deletionReason}`,
          type: 'settings',
          timestamp: Timestamp.now(),
          actorId: userProfile?.id || auth?.currentUser?.uid || 'admin',
          actorName: activeName,
          actorEmail: activeEmail,
          leaveId: deletingLeave.id,
          employeeId: deletingLeave.employeeId,
          employeeCode: deletingLeave.employeeCode || '',
          employeeName: deletingLeave.employeeName,
          leaveType: deletingLeave.leaveType,
          startDate: deletingLeave.startDate,
          endDate: deletingLeave.endDate,
          durationDays: deletingLeave.durationDays,
          statusBeforeDeletion: deletingLeave.status,
          deletionReason: deletionReason,
          deletedAt: new Date().toISOString()
        });

        // 2. Permanently delete the document from Firestore
        await deleteDoc(doc(db, 'leaves', deletingLeave.id));
      }

      // 3. Update local state immediately
      setLeavesList(prev => prev.filter(l => l.id !== deletingLeave.id));

      if (viewingLeave && viewingLeave.id === deletingLeave.id) {
        setViewingLeave(null);
      }
      setDeletingLeave(null);
      setDeletionReasonInput('');
      showToast('success', 'Leave Deleted', 'Leave request deleted successfully.');
    } catch (err: any) {
      console.error('Error deleting leave:', err);
      showToast('error', 'Deletion Failed', err?.message || 'Unable to delete leave request. Please try again.');
    } finally {
      setIsDbActionLoading(false);
    }
  };

  // EXPORT TO CSV
  const handleExportCSV = () => {
    if (!filteredLeaves.length) {
      showToast('error', 'No Records', 'There are no leave records to export.');
      return;
    }

    const headers = [
      'Leave ID',
      'Employee Code',
      'Employee Name',
      'Department',
      'Leave Type',
      'Start Date',
      'End Date',
      'Duration (Days)',
      'Status',
      'Reason',
      'Reviewed By',
      'Rejection Reason',
      'Cancelled By',
      'Cancellation Reason'
    ];

    const rows = filteredLeaves.map(l => [
      `"${l.id}"`,
      `"${l.employeeCode || ''}"`,
      `"${l.employeeName || ''}"`,
      `"${l.department || ''}"`,
      `"${l.leaveType || ''}"`,
      `"${l.startDate || ''}"`,
      `"${l.endDate || ''}"`,
      `"${l.durationDays || 1}"`,
      `"${l.status || ''}"`,
      `"${(l.reason || '').replace(/"/g, '""')}"`,
      `"${l.reviewedBy || ''}"`,
      `"${(l.rejectionReason || '').replace(/"/g, '""')}"`,
      `"${l.cancelledBy || ''}"`,
      `"${(l.cancellationReason || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `APEC_ERP_Leaves_Export_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('success', 'Export Complete', `Exported ${filteredLeaves.length} leave records.`);
  };

  // Unique Departments for filter
  const departmentOptions = useMemo(() => {
    const set = new Set<string>();
    teamList.forEach(t => {
      const dep = t.department || t.branch;
      if (dep) set.add(dep);
    });
    leavesList.forEach(l => {
      if (l.department) set.add(l.department);
    });
    return Array.from(set).sort();
  }, [teamList, leavesList]);

  // Dynamic Statistics
  const stats = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const today = new Date(todayStr);

    const pending = leavesList.filter(l => l.status === 'Pending').length;
    const approved = leavesList.filter(l => l.status === 'Approved').length;
    const rejected = leavesList.filter(l => l.status === 'Rejected').length;
    const cancelled = leavesList.filter(l => l.status === 'Cancelled').length;

    // Active leaves today
    const activeToday = leavesList.filter(l => {
      if (l.status !== 'Approved') return false;
      const start = new Date(l.startDate);
      const end = new Date(l.endDate);
      return today >= start && today <= end;
    }).length;

    return {
      total: leavesList.length,
      pending,
      approved,
      rejected,
      cancelled,
      activeToday
    };
  }, [leavesList]);

  // Filtered Leaves List
  const filteredLeaves = useMemo(() => {
    return leavesList.filter(leave => {
      // 1. Status Tab
      if (statusTab !== 'all' && leave.status !== statusTab) {
        return false;
      }

      // 2. Search Term
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        const nameMatch = leave.employeeName?.toLowerCase().includes(term);
        const codeMatch = leave.employeeCode?.toLowerCase().includes(term);
        const reasonMatch = leave.reason?.toLowerCase().includes(term);
        const typeMatch = leave.leaveType?.toLowerCase().includes(term);
        const depMatch = leave.department?.toLowerCase().includes(term);
        if (!nameMatch && !codeMatch && !reasonMatch && !typeMatch && !depMatch) {
          return false;
        }
      }

      // 3. Leave Type Filter
      if (leaveTypeFilter !== 'all' && leave.leaveType !== leaveTypeFilter) {
        return false;
      }

      // 4. Department Filter
      if (departmentFilter !== 'all' && leave.department !== departmentFilter) {
        return false;
      }

      // 5. Date Range Filter
      if (dateFrom && leave.endDate < dateFrom) {
        return false;
      }
      if (dateTo && leave.startDate > dateTo) {
        return false;
      }

      return true;
    });
  }, [leavesList, statusTab, searchTerm, leaveTypeFilter, departmentFilter, dateFrom, dateTo]);

  // Paginated Slices
  const totalPages = Math.max(1, Math.ceil(filteredLeaves.length / rowsPerPage));
  const paginatedLeaves = useMemo(() => {
    const startIdx = (currentPage - 1) * rowsPerPage;
    return filteredLeaves.slice(startIdx, startIdx + rowsPerPage);
  }, [filteredLeaves, currentPage, rowsPerPage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusTab, searchTerm, leaveTypeFilter, departmentFilter, dateFrom, dateTo]);

  const clearAllFilters = () => {
    setSearchTerm('');
    setStatusTab('all');
    setLeaveTypeFilter('all');
    setDepartmentFilter('all');
    setDateFrom('');
    setDateTo('');
  };

  const hasActiveFilters = searchTerm !== '' || statusTab !== 'all' || leaveTypeFilter !== 'all' || departmentFilter !== 'all' || dateFrom !== '' || dateTo !== '';

  if (isLeavesLoading) {
    return (
      <div className="min-h-[500px] flex flex-col items-center justify-center p-8">
        <Loader2 className="w-10 h-10 animate-spin text-cyan-400 mb-3" />
        <p className="text-xs font-mono uppercase tracking-widest text-slate-400">Loading Leaves Database...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 lg:space-y-8 pb-12">
      {/* ── HEADER ── */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 p-6 rounded-[2rem] glass-card shadow-sm relative overflow-hidden border border-slate-800/80">
        <div className="absolute inset-0 cyber-grid opacity-10 pointer-events-none" />
        <div className="relative z-10">
          <h2 className="text-xl font-bold text-slate-100 flex items-center gap-2">
            <Calendar className="w-5 h-5 text-cyan-400" />
            Leaves Management Center
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Review, manage and monitor employee leave requests.
          </p>
        </div>

        <div className="relative z-10 flex items-center gap-3 w-full sm:w-auto">
          <button
            type="button"
            onClick={handleExportCSV}
            className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-750 hover:border-slate-650 text-slate-200 hover:text-white text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setSelectedEmpId(currentEmployee?.id || '');
              setIsAddModalOpen(true);
            }}
            className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-cyan-400 hover:from-cyan-400 hover:to-cyan-300 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-[0_4px_12px_rgba(6,182,212,0.2)] hover:shadow-lg cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>+ Add Leave Request</span>
          </button>
        </div>
      </div>

      {/* ── 4 DYNAMIC STATISTICS CARDS (Responsive 2x2 on Mobile) ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3 lg:gap-4">
        {/* Pending Requests */}
        <div
          onClick={() => setStatusTab('Pending')}
          className={`p-3 sm:p-4 rounded-xl sm:rounded-2xl glass-card border transition-all duration-300 cursor-pointer relative overflow-hidden group hover:-translate-y-0.5 ${statusTab === 'Pending'
              ? 'border-amber-500/60 ring-2 ring-amber-500/20 bg-amber-500/[0.04]'
              : 'border-slate-800/80 hover:border-amber-500/40'
            }`}
        >
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-400 group-hover:scale-105 transition-transform">
              <Clock className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <span className="text-[8px] sm:text-[10px] font-mono uppercase font-bold text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded-md border border-amber-500/20">
              Pending
            </span>
          </div>
          <div className="mt-2 sm:mt-3">
            <p className="text-[9px] sm:text-[10px] uppercase font-mono text-slate-400 tracking-wider font-bold truncate">Pending</p>
            <h3 className="text-lg sm:text-2xl font-black text-slate-100 mt-0.5">{stats.pending}</h3>
          </div>
        </div>

        {/* On Leave Today */}
        <div
          onClick={() => setStatusTab('Approved')}
          className={`p-3 sm:p-4 rounded-xl sm:rounded-2xl glass-card border transition-all duration-300 cursor-pointer relative overflow-hidden group hover:-translate-y-0.5 ${statusTab === 'Approved'
              ? 'border-cyan-500/60 ring-2 ring-cyan-500/20 bg-cyan-500/[0.04]'
              : 'border-slate-800/80 hover:border-cyan-500/40'
            }`}
        >
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center text-cyan-400 group-hover:scale-105 transition-transform">
              <Calendar className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <span className="text-[8px] sm:text-[10px] font-mono uppercase font-bold text-cyan-400 bg-cyan-500/10 px-1.5 py-0.5 rounded-md border border-cyan-500/20">
              Today
            </span>
          </div>
          <div className="mt-2 sm:mt-3">
            <p className="text-[9px] sm:text-[10px] uppercase font-mono text-slate-400 tracking-wider font-bold truncate">On Leave Today</p>
            <h3 className="text-lg sm:text-2xl font-black text-slate-100 mt-0.5">{stats.activeToday}</h3>
          </div>
        </div>

        {/* Approved Requests */}
        <div
          onClick={() => setStatusTab('Approved')}
          className={`p-3 sm:p-4 rounded-xl sm:rounded-2xl glass-card border transition-all duration-300 cursor-pointer relative overflow-hidden group hover:-translate-y-0.5 ${statusTab === 'Approved'
              ? 'border-emerald-500/60 ring-2 ring-emerald-500/20 bg-emerald-500/[0.04]'
              : 'border-slate-800/80 hover:border-emerald-500/40'
            }`}
        >
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-400 group-hover:scale-105 transition-transform">
              <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <span className="text-[8px] sm:text-[10px] font-mono uppercase font-bold text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded-md border border-emerald-500/20">
              Approved
            </span>
          </div>
          <div className="mt-2 sm:mt-3">
            <p className="text-[9px] sm:text-[10px] uppercase font-mono text-slate-400 tracking-wider font-bold truncate">Approved</p>
            <h3 className="text-lg sm:text-2xl font-black text-slate-100 mt-0.5">{stats.approved}</h3>
          </div>
        </div>

        {/* Rejected / Cancelled */}
        <div
          onClick={() => setStatusTab('Rejected')}
          className={`p-3 sm:p-4 rounded-xl sm:rounded-2xl glass-card border transition-all duration-300 cursor-pointer relative overflow-hidden group hover:-translate-y-0.5 ${statusTab === 'Rejected'
              ? 'border-rose-500/60 ring-2 ring-rose-500/20 bg-rose-500/[0.04]'
              : 'border-slate-800/80 hover:border-rose-500/40'
            }`}
        >
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-center text-rose-400 group-hover:scale-105 transition-transform">
              <XCircle className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <span className="text-[8px] sm:text-[10px] font-mono uppercase font-bold text-rose-400 bg-rose-500/10 px-1.5 py-0.5 rounded-md border border-rose-500/20">
              Closed
            </span>
          </div>
          <div className="mt-2 sm:mt-3">
            <p className="text-[9px] sm:text-[10px] uppercase font-mono text-slate-400 tracking-wider font-bold truncate">Rejected</p>
            <h3 className="text-lg sm:text-2xl font-black text-slate-100 mt-0.5">{stats.rejected}</h3>
          </div>
        </div>
      </div>

      {/* ── STATUS TABS ── */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none border-b border-slate-800/80 touch-pan-x -mx-1 px-1">
        {[
          { key: 'all', label: 'All Leaves', count: stats.total },
          { key: 'Pending', label: 'Pending', count: stats.pending, color: 'text-amber-400' },
          { key: 'Approved', label: 'Approved', count: stats.approved, color: 'text-emerald-400' },
          { key: 'Rejected', label: 'Rejected', count: stats.rejected, color: 'text-rose-400' },
          { key: 'Cancelled', label: 'Cancelled', count: stats.cancelled, color: 'text-slate-400' }
        ].map(tab => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusTab(tab.key as any)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${statusTab === tab.key
                ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 shadow-[0_0_12px_rgba(6,182,212,0.15)]'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40 border border-transparent'
              }`}
          >
            <span>{tab.label}</span>
            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${statusTab === tab.key ? 'bg-cyan-500/20 text-cyan-300' : 'bg-slate-800 text-slate-400'
              }`}>
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* ── SEARCH & FILTER CONTROLS ── */}
      <div className="p-4 sm:p-5 rounded-2xl glass-card border border-slate-800/80 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-center">
          {/* Search Input */}
          <div className="lg:col-span-2">
            <SearchBar
              value={searchTerm}
              onChange={setSearchTerm}
              placeholder="Search employee name, ID, reason, department..."
              onClear={() => setSearchTerm('')}
              resultCount={filteredLeaves.length}
            />
          </div>

          {/* Leave Type Selector */}
          <div className="relative h-11 sm:h-12">
            <select
              value={leaveTypeFilter}
              onChange={(e) => setLeaveTypeFilter(e.target.value)}
              className="w-full h-full appearance-none bg-slate-900/70 border border-slate-800/90 hover:border-slate-700/80 focus:border-cyan-500/60 focus:ring-2 focus:ring-cyan-500/20 text-slate-200 rounded-xl sm:rounded-2xl pl-3.5 pr-9 text-xs sm:text-[13px] focus:outline-none transition-all cursor-pointer shadow-[inset_0_2px_4px_rgba(0,0,0,0.2)]"
            >
              <option value="all">All Leave Types</option>
              {LEAVE_TYPES.map(t => (
                <option key={t.value} value={t.value} className="bg-slate-900 text-slate-200">{t.label}</option>
              ))}
            </select>
            <div className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500">
              <ChevronDown className="w-4 h-4" />
            </div>
          </div>

          {/* Department Filter */}
          <div className="relative h-11 sm:h-12">
            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="w-full h-full appearance-none bg-slate-900/70 border border-slate-800/90 hover:border-slate-700/80 focus:border-cyan-500/60 focus:ring-2 focus:ring-cyan-500/20 text-slate-200 rounded-xl sm:rounded-2xl pl-3.5 pr-9 text-xs sm:text-[13px] focus:outline-none transition-all cursor-pointer shadow-[inset_0_2px_4px_rgba(0,0,0,0.2)]"
            >
              <option value="all">All Departments</option>
              {departmentOptions.map(dep => (
                <option key={dep} value={dep} className="bg-slate-900 text-slate-200">{dep}</option>
              ))}
            </select>
            <div className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500">
              <ChevronDown className="w-4 h-4" />
            </div>
          </div>

          {/* Clear Filters Button */}
          <div className="flex items-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="w-full py-2.5 px-3 bg-slate-800/70 hover:bg-slate-700/60 text-slate-300 hover:text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer border border-slate-700/60"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Clear Filters</span>
              </button>
            )}
          </div>
        </div>

        {/* Date Range Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-800/60 text-xs text-slate-400">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-semibold text-slate-300 flex items-center gap-1.5 shrink-0">
              <Filter className="w-3.5 h-3.5 text-cyan-400" />
              Dates:
            </span>
            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto">
              <div className="flex items-center gap-1.5 bg-slate-900/80 border border-slate-800 rounded-xl px-2.5 py-1">
                <span className="text-[10px] text-slate-500 font-mono">From</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="bg-transparent text-slate-200 text-xs focus:outline-none w-full"
                />
              </div>
              <div className="flex items-center gap-1.5 bg-slate-900/80 border border-slate-800 rounded-xl px-2.5 py-1">
                <span className="text-[10px] text-slate-500 font-mono">To</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="bg-transparent text-slate-200 text-xs focus:outline-none w-full"
                />
              </div>
            </div>
            {(dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => { setDateFrom(''); setDateTo(''); }}
                className="text-[11px] text-cyan-400 hover:underline cursor-pointer ml-1"
              >
                Reset
              </button>
            )}
          </div>
          <span className="text-[11px] font-mono text-slate-500">
            Showing {filteredLeaves.length} record{filteredLeaves.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {/* ── LEAVES TABLE / LIST ── */}
      <div className="glass-card rounded-[2rem] overflow-hidden shadow-sm border border-slate-800/80">
        {filteredLeaves.length === 0 ? (
          <div className="py-20 text-center flex flex-col items-center">
            <div className="w-16 h-16 rounded-full bg-slate-900/80 border border-slate-800 flex items-center justify-center text-slate-600 mb-4">
              <FileText className="w-8 h-8" />
            </div>
            <p className="text-base font-bold text-slate-300">No leave requests found</p>
            <p className="text-xs text-slate-500 mt-1 max-w-sm">
              {hasActiveFilters
                ? 'Try adjusting your filters or search keywords to view matching records.'
                : 'No employee leave applications have been submitted yet.'}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={clearAllFilters}
                className="mt-4 px-4 py-2 rounded-xl bg-slate-800 text-cyan-400 text-xs font-bold hover:bg-slate-700 transition-all cursor-pointer"
              >
                Reset All Filters
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsAddModalOpen(true)}
                className="mt-4 px-4 py-2 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 text-xs font-bold hover:bg-cyan-500/20 transition-all cursor-pointer flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Submit First Request</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Card-Based Representation */}
            <div className="block md:hidden space-y-3 p-3">
              {paginatedLeaves.map((leave) => {
                const isPending = leave.status === 'Pending';
                const isApproved = leave.status === 'Approved';
                const isRejected = leave.status === 'Rejected';
                const isCancelled = leave.status === 'Cancelled';

                const isOwnRecord = Boolean(
                  (leave.employeeEmail && activeEmail && leave.employeeEmail.toLowerCase() === activeEmail) ||
                  (currentEmployee?.id && leave.employeeId === currentEmployee.id) ||
                  (currentEmployee?.employeeId && leave.employeeCode === currentEmployee.employeeId)
                );

                const canEdit = isPending && (isUserAdmin || isOwnRecord);
                const canCancel = (isPending || isApproved) && (isUserAdmin || isOwnRecord);
                const canReview = isPending && isUserManager;
                const canDelete = isUserAdmin || (isPending && isOwnRecord);

                return (
                  <div
                    key={leave.id}
                    onClick={() => setViewingLeave(leave)}
                    className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800/80 space-y-3 shadow-md active:bg-slate-900/60 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {leave.photoUrl ? (
                          <img
                            src={leave.photoUrl}
                            alt={leave.employeeName}
                            className="w-10 h-10 rounded-full object-cover border border-slate-700 shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-cyan-500/20 to-blue-500/10 border border-cyan-500/30 flex items-center justify-center text-xs font-black text-cyan-400 shrink-0 shadow-sm">
                            {(leave.employeeName || 'A').slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <h4 className="font-bold text-sm text-slate-100 truncate">{leave.employeeName}</h4>
                          <p className="font-mono text-[11px] text-cyan-400 font-semibold">{leave.employeeCode || 'APEC-EMP'}</p>
                        </div>
                      </div>

                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider shrink-0 border ${isPending ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' :
                          isApproved ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' :
                            isRejected ? 'bg-rose-500/10 text-rose-400 border-rose-500/20' :
                              'bg-slate-800 text-slate-400 border-slate-700'
                        }`}>
                        {leave.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-900">
                      <div>
                        <span className="text-[9px] uppercase tracking-wider text-slate-500 font-mono block">Leave Type</span>
                        <span className="text-slate-300 font-medium block">{leave.leaveType} Leave</span>
                      </div>
                      <div>
                        <span className="text-[9px] uppercase tracking-wider text-slate-500 font-mono block">Duration</span>
                        <span className="font-mono text-cyan-400 font-bold block">{leave.durationDays} Day{leave.durationDays === 1 ? '' : 's'}</span>
                      </div>
                      <div className="col-span-2 pt-1">
                        <span className="text-[9px] uppercase tracking-wider text-slate-500 font-mono block">Date Range</span>
                        <span className="font-mono text-slate-300 text-[11px] block">{formatDateRange(leave.startDate, leave.endDate)}</span>
                      </div>
                      {leave.reason && (
                        <div className="col-span-2 pt-1">
                          <span className="text-[9px] uppercase tracking-wider text-slate-500 font-mono block">Reason</span>
                          <p className="text-slate-400 text-xs line-clamp-2 leading-relaxed">{leave.reason}</p>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-2.5 border-t border-slate-900" onClick={(e) => e.stopPropagation()}>
                      <span className="text-[10px] text-slate-500 font-mono">{leave.department || 'Operations'}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewingLeave(leave)}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-cyan-400 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>View</span>
                        </button>
                        {canReview && (
                          <>
                            <button
                              type="button"
                              onClick={() => setApprovingLeave(leave)}
                              className="p-1.5 rounded-lg bg-slate-900 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20 cursor-pointer mobile-touch-target flex items-center justify-center"
                              title="Approve"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectingLeave(leave);
                                setRejectionReasonInput('');
                              }}
                              className="p-1.5 rounded-lg bg-slate-900 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 cursor-pointer mobile-touch-target flex items-center justify-center"
                              title="Reject"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEditModal(leave)}
                            className="p-1.5 rounded-lg bg-slate-900 border border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/20 cursor-pointer"
                            title="Edit"
                          >
                            <SquarePen className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canCancel && (
                          <button
                            type="button"
                            onClick={() => { setCancellingLeave(leave); setCancellationReasonInput(''); }}
                            className="p-1.5 rounded-lg bg-slate-900 border border-amber-500/30 text-amber-400 hover:bg-amber-500/20 cursor-pointer"
                            title="Cancel"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => { setDeletingLeave(leave); setDeletionReasonInput(''); }}
                            className="p-1.5 rounded-lg bg-slate-900 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (hidden md:block) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800/80 bg-slate-900/60 text-[10px] uppercase tracking-wider text-slate-400 font-black">
                    <th className="p-4 px-6">Employee</th>
                    <th className="p-4 px-6">Department</th>
                    <th className="p-4 px-6">Leave Type</th>
                    <th className="p-4 px-6">Duration</th>
                    <th className="p-4 px-6 hidden lg:table-cell">Reason</th>
                    <th className="p-4 px-6">Status</th>
                    <th className="p-4 px-6 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-xs text-slate-300">
                  {paginatedLeaves.map((leave) => {
                    const isPending = leave.status === 'Pending';
                    const isApproved = leave.status === 'Approved';
                    const isRejected = leave.status === 'Rejected';
                    const isCancelled = leave.status === 'Cancelled';

                    const isOwnRecord = Boolean(
                      (leave.employeeEmail && activeEmail && leave.employeeEmail.toLowerCase() === activeEmail) ||
                      (currentEmployee?.id && leave.employeeId === currentEmployee.id) ||
                      (currentEmployee?.employeeId && leave.employeeCode === currentEmployee.employeeId)
                    );

                    const canEdit = isPending && (isUserAdmin || isOwnRecord);
                    const canCancel = (isPending || isApproved) && (isUserAdmin || isOwnRecord);
                    const canReview = isPending && isUserManager;

                    // Administrators can delete any leave request (Pending, Rejected, Cancelled, and Approved).
                    // Non-admin employees can only delete their own Pending leave requests.
                    const canDelete = isUserAdmin || (isPending && isOwnRecord);

                    return (
                      <tr
                        key={leave.id}
                        className="hover:bg-slate-900/40 transition-colors cursor-pointer group"
                        onClick={() => setViewingLeave(leave)}
                      >
                        {/* Employee Column */}
                        <td className="p-4 px-6">
                          <div className="flex items-center gap-3">
                            {leave.photoUrl ? (
                              <img
                                src={leave.photoUrl}
                                alt={leave.employeeName}
                                className="w-9 h-9 rounded-full object-cover border border-slate-700 shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-cyan-500/20 to-blue-500/10 border border-cyan-500/30 flex items-center justify-center text-xs font-black text-cyan-400 shrink-0 shadow-sm">
                                {leave.employeeName?.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-bold text-slate-100 text-xs truncate group-hover:text-cyan-300 transition-colors">
                                {leave.employeeName}
                              </p>
                              <p className="text-[10px] text-slate-400 font-mono leading-none mt-0.5 tracking-wide">
                                {leave.employeeCode || 'APEC-MEMBER'}
                              </p>
                            </div>
                          </div>
                        </td>

                        {/* Department Column */}
                        <td className="p-4 px-6">
                          <span className="text-xs text-slate-300 font-medium block">
                            {leave.department || 'Operations'}
                          </span>
                          <span className="text-[10px] text-slate-500 block">
                            {leave.designation || 'Staff'}
                          </span>
                        </td>

                        {/* Leave Type */}
                        <td className="p-4 px-6">
                          <span className="font-bold text-slate-200 bg-slate-800/80 px-2.5 py-1 rounded-lg border border-slate-750 text-[11px] inline-flex items-center gap-1.5">
                            <span className={`w-1.5 h-1.5 rounded-full ${leave.leaveType === 'Sick' || leave.leaveType === 'Medical' ? 'bg-rose-400' :
                                leave.leaveType === 'Emergency' ? 'bg-amber-400' :
                                  leave.leaveType === 'Annual' || leave.leaveType === 'Vacation' ? 'bg-cyan-400' :
                                    'bg-emerald-400'
                              }`} />
                            {leave.leaveType}
                          </span>
                        </td>

                        {/* Duration */}
                        <td className="p-4 px-6 font-medium text-xs">
                          <div className="font-mono text-slate-200">
                            {formatDateRange(leave.startDate, leave.endDate)}
                          </div>
                          <div className="text-[10px] font-bold text-cyan-400 mt-0.5">
                            {leave.durationDays} Day{leave.durationDays === 1 ? '' : 's'}
                          </div>
                        </td>

                        {/* Reason */}
                        <td className="p-4 px-6 hidden lg:table-cell text-xs max-w-xs truncate text-slate-400" title={leave.reason}>
                          {leave.reason}
                          {leave.attachmentUrl && (
                            <Paperclip className="w-3.5 h-3.5 text-cyan-400 inline ml-1.5" />
                          )}
                        </td>

                        {/* Status Badge */}
                        <td className="p-4 px-6">
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${leave.status === 'Approved' ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' :
                              leave.status === 'Rejected' ? 'bg-rose-500/10 text-rose-400 border-rose-500/30' :
                                leave.status === 'Cancelled' ? 'bg-slate-500/10 text-slate-400 border-slate-600/30' :
                                  'bg-amber-500/10 text-amber-400 border-amber-500/30'
                            }`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${leave.status === 'Approved' ? 'bg-emerald-400' :
                                leave.status === 'Rejected' ? 'bg-rose-400' :
                                  leave.status === 'Cancelled' ? 'bg-slate-400' :
                                    'bg-amber-400 animate-pulse'
                              }`} />
                            {leave.status}
                          </span>
                        </td>

                        {/* Action Menu */}
                        <td className="p-4 px-6 text-center" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-center gap-1.5">
                            {/* View Action */}
                            <button
                              type="button"
                              onClick={() => setViewingLeave(leave)}
                              title="View Leave Details"
                              className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-cyan-400 transition-colors cursor-pointer border border-slate-700/60"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>

                            {/* Approval Actions for Pending */}
                            {canReview && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setApprovingLeave(leave)}
                                  title="Approve Request"
                                  className="p-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500 hover:text-slate-950 transition-all cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRejectingLeave(leave);
                                    setRejectionReasonInput('');
                                  }}
                                  title="Reject Request"
                                  className="p-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500 hover:text-white transition-all cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}

                            {/* Edit Action */}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => openEditModal(leave)}
                                title="Edit Leave"
                                className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-amber-400 transition-colors cursor-pointer border border-slate-700/60"
                              >
                                <SquarePen className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* Cancel Action */}
                            {canCancel && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCancellingLeave(leave);
                                  setCancellationReasonInput('');
                                }}
                                title="Cancel Leave"
                                className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-amber-500/20 text-slate-400 hover:text-amber-400 transition-colors cursor-pointer border border-slate-700/60"
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* Delete Action (Admin on all records; Staff on own pending) */}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDeletingLeave(leave);
                                  setDeletionReasonInput('');
                                }}
                                title="Delete Leave Request"
                                className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-rose-600/30 text-slate-400 hover:text-rose-400 transition-colors cursor-pointer border border-slate-700/60"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* ── PAGINATION BAR ── */}
        {filteredLeaves.length > 0 && totalPages > 1 && (
          <div className="flex items-center justify-between p-4 px-6 bg-slate-900/60 border-t border-slate-800/80 text-xs text-slate-400">
            <div>
              Showing {((currentPage - 1) * rowsPerPage) + 1} to {Math.min(currentPage * rowsPerPage, filteredLeaves.length)} of {filteredLeaves.length} entries
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="p-1.5 rounded-lg bg-slate-800 border border-slate-750 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono px-3 py-1 bg-slate-950 rounded-md border border-slate-800 text-slate-200">
                {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="p-1.5 rounded-lg bg-slate-800 border border-slate-750 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
              >
                <ChevronDown className="w-4 h-4 -rotate-90" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── CREATE LEAVE MODAL ── */}
      <AnimatePresence>
        {isAddModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
              onClick={() => setIsAddModalOpen(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="relative z-10 w-full max-w-xl bg-[#0c1427] border border-slate-800 rounded-2xl sm:rounded-3xl p-4 sm:p-6 sm:p-8 shadow-2xl overflow-y-auto max-h-[90vh]"
            >
              <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center text-cyan-400">
                    <Calendar className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-100">Add Leave Request</h3>
                    <p className="text-xs text-slate-400">Submit an employee absence request for management approval</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800/80 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleCreateLeave} className="space-y-5 mt-5">
                {/* Employee Selector (Locked for regular staff, searchable for Admin) */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center justify-between">
                    <span>Employee</span>
                    {!isUserAdmin && <span className="text-[10px] text-cyan-400 font-normal">Autofilled for your profile</span>}
                  </label>
                  {isUserAdmin ? (
                    <select
                      value={selectedEmpId}
                      onChange={(e) => setSelectedEmpId(e.target.value)}
                      required
                      className="w-full bg-slate-900 border border-slate-800 text-slate-200 rounded-xl py-3 px-4 focus:outline-none focus:border-cyan-500 transition-all text-xs"
                    >
                      {teamList.map(member => (
                        <option key={member.id} value={member.id}>
                          {member.name} ({member.employeeId || member.id}) — {member.department || member.branch || 'Staff'}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-xl flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-cyan-500/20 text-cyan-400 flex items-center justify-center text-xs font-bold">
                          {currentEmployee?.name?.slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-100">{currentEmployee?.name}</p>
                          <p className="text-[10px] text-slate-400 font-mono">{currentEmployee?.employeeId} • {currentEmployee?.branch || currentEmployee?.department}</p>
                        </div>
                      </div>
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    </div>
                  )}
                </div>

                {/* Leave Type Selector */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">Leave Type</label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {LEAVE_TYPES.map(t => (
                      <button
                        key={t.value}
                        type="button"
                        onClick={() => setCreateLeaveType(t.value)}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${createLeaveType === t.value
                            ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300 shadow-sm'
                            : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:border-slate-700'
                          }`}
                      >
                        <p className="text-xs font-bold">{t.label}</p>
                        <p className="text-[10px] text-slate-500 truncate">{t.desc}</p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Date Selectors & Duration Calculation */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">Start Date</label>
                    <input
                      type="date"
                      value={createStartDate}
                      onChange={(e) => setCreateStartDate(e.target.value)}
                      required
                      className="w-full bg-slate-900 border border-slate-800 text-slate-200 rounded-xl py-2.5 px-3 focus:outline-none focus:border-cyan-500 transition-all text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">End Date</label>
                    <input
                      type="date"
                      value={createEndDate}
                      onChange={(e) => setCreateEndDate(e.target.value)}
                      required
                      className="w-full bg-slate-900 border border-slate-800 text-slate-200 rounded-xl py-2.5 px-3 focus:outline-none focus:border-cyan-500 transition-all text-xs"
                    />
                  </div>
                </div>

                {/* Live Duration Calculation Banner */}
                {createStartDate && createEndDate && (
                  <div className="p-3 bg-cyan-950/40 border border-cyan-500/30 rounded-xl flex items-center justify-between">
                    <div className="flex items-center gap-2 text-cyan-300 text-xs">
                      <Clock className="w-4 h-4 text-cyan-400" />
                      <span>Total Leave Duration:</span>
                    </div>
                    <span className="font-mono text-sm font-black text-cyan-400">
                      {calculateDuration(createStartDate, createEndDate)} Day{calculateDuration(createStartDate, createEndDate) === 1 ? '' : 's'}
                    </span>
                  </div>
                )}

                {/* Reason Textarea */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">Reason for Leave *</label>
                  <textarea
                    value={createReason}
                    onChange={(e) => setCreateReason(e.target.value)}
                    placeholder="Provide justification and specific context for this absence request..."
                    required
                    rows={3}
                    className="w-full bg-slate-900 border border-slate-800 text-slate-200 rounded-xl p-3 focus:outline-none focus:border-cyan-500 transition-all text-xs placeholder:text-slate-500"
                  />
                </div>

                {/* Attachment Upload (Optional) */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center justify-between">
                    <span>Supporting Attachment (Optional)</span>
                    <span className="text-[10px] text-slate-500">Max 5MB (PDF, PNG, JPG)</span>
                  </label>
                  <div className="p-4 border-2 border-dashed border-slate-800 hover:border-cyan-500/40 rounded-xl bg-slate-900/40 flex flex-col items-center justify-center text-center transition-colors">
                    {createAttachment ? (
                      <div className="flex items-center justify-between w-full p-2 bg-slate-800/80 rounded-lg">
                        <div className="flex items-center gap-2 truncate">
                          <Paperclip className="w-4 h-4 text-cyan-400 shrink-0" />
                          <span className="text-xs text-slate-200 truncate">{createAttachment.name}</span>
                          <span className="text-[10px] text-slate-400 font-mono">({(createAttachment.size / 1024).toFixed(0)} KB)</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setCreateAttachment(null);
                            setCreateAttachmentPreview(null);
                          }}
                          className="p-1 hover:text-rose-400 text-slate-400"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <label className="cursor-pointer flex flex-col items-center gap-1.5">
                        <Paperclip className="w-6 h-6 text-slate-500 hover:text-cyan-400 transition-colors" />
                        <span className="text-xs text-slate-300 font-semibold">Click to upload medical certificate or document</span>
                        <span className="text-[10px] text-slate-500">Supports PDF, JPEG, PNG</span>
                        <input
                          type="file"
                          accept="image/*,.pdf,.doc,.docx"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              if (file.size > 5 * 1024 * 1024) {
                                setFormError('Attachment exceeds 5MB size limit.');
                                return;
                              }
                              setCreateAttachment(file);
                              if (file.type.startsWith('image/')) {
                                setCreateAttachmentPreview(URL.createObjectURL(file));
                              }
                            }
                          }}
                        />
                      </label>
                    )}
                  </div>
                </div>

                {/* Form Error Banner */}
                {formError && (
                  <div className="p-3 bg-rose-950/40 border border-rose-500/30 rounded-xl text-rose-400 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                {/* Submit Button */}
                <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsAddModalOpen(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-all cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isDbActionLoading}
                    className="px-6 py-2.5 bg-gradient-to-r from-cyan-500 to-cyan-400 hover:from-cyan-400 hover:to-cyan-300 text-slate-950 rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer shadow-md disabled:opacity-50"
                  >
                    {isDbActionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Submit Request'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── VIEW LEAVE DETAILS MODAL ── */}
      <AnimatePresence>
        {viewingLeave && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
              onClick={() => setViewingLeave(null)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="relative z-10 w-full max-w-2xl bg-[#0c1427] border border-slate-800 rounded-2xl sm:rounded-3xl p-4 sm:p-6 sm:p-8 shadow-2xl overflow-y-auto max-h-[90vh] space-y-6"
            >
              {/* Header */}
              <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                <div className="flex items-center gap-3">
                  {viewingLeave.photoUrl ? (
                    <img
                      src={viewingLeave.photoUrl}
                      alt={viewingLeave.employeeName}
                      className="w-12 h-12 rounded-full object-cover border border-slate-700"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-gradient-to-br from-cyan-500/20 to-blue-500/10 border border-cyan-500/30 flex items-center justify-center text-sm font-black text-cyan-400">
                      {viewingLeave.employeeName?.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div>
                    <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
                      <span>{viewingLeave.employeeName}</span>
                      <span className="text-[11px] font-mono text-slate-400 bg-slate-800 px-2 py-0.5 rounded-md">
                        {viewingLeave.employeeCode || 'APEC-MEMBER'}
                      </span>
                    </h3>
                    <p className="text-xs text-slate-400">
                      {viewingLeave.department} • {viewingLeave.designation}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${viewingLeave.status === 'Approved' ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' :
                      viewingLeave.status === 'Rejected' ? 'bg-rose-500/10 text-rose-400 border-rose-500/30' :
                        viewingLeave.status === 'Cancelled' ? 'bg-slate-500/10 text-slate-400 border-slate-600/30' :
                          'bg-amber-500/10 text-amber-400 border-amber-500/30'
                    }`}>
                    {viewingLeave.status}
                  </span>
                  <button
                    type="button"
                    onClick={() => setViewingLeave(null)}
                    className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Leave Meta Details Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4 bg-slate-900/60 rounded-2xl border border-slate-800/80">
                <div>
                  <p className="text-[10px] uppercase font-mono text-slate-500 font-bold">Leave Type</p>
                  <p className="text-xs font-bold text-slate-200 mt-0.5">{viewingLeave.leaveType} Leave</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase font-mono text-slate-500 font-bold">Duration</p>
                  <p className="text-xs font-bold text-cyan-400 mt-0.5">{viewingLeave.durationDays} Day{viewingLeave.durationDays === 1 ? '' : 's'}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase font-mono text-slate-500 font-bold">Date Range</p>
                  <p className="text-xs font-mono text-slate-200 mt-0.5">{formatDateRange(viewingLeave.startDate, viewingLeave.endDate)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase font-mono text-slate-500 font-bold">Applied By</p>
                  <p className="text-xs text-slate-300 mt-0.5">{viewingLeave.appliedBy || viewingLeave.employeeName}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase font-mono text-slate-500 font-bold">Submitted At</p>
                  <p className="text-xs font-mono text-slate-400 mt-0.5">
                    {viewingLeave.timestamp?.toDate ? viewingLeave.timestamp.toDate().toLocaleDateString('en-GB') : 'Recorded'}
                  </p>
                </div>
                {viewingLeave.reviewedBy && (
                  <div>
                    <p className="text-[10px] uppercase font-mono text-slate-500 font-bold">Reviewed By</p>
                    <p className="text-xs text-slate-300 mt-0.5">{viewingLeave.reviewedBy}</p>
                  </div>
                )}
              </div>

              {/* Reason */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-slate-300 uppercase tracking-wider">Leave Justification / Reason</p>
                <div className="p-4 bg-slate-900/80 rounded-2xl border border-slate-800 text-xs text-slate-200 leading-relaxed">
                  "{viewingLeave.reason}"
                </div>
              </div>

              {/* Rejection / Cancellation alerts if applicable */}
              {viewingLeave.status === 'Rejected' && viewingLeave.rejectionReason && (
                <div className="p-4 bg-rose-950/30 border border-rose-500/30 rounded-2xl space-y-1">
                  <p className="text-xs font-bold text-rose-400 flex items-center gap-1.5">
                    <XCircle className="w-4 h-4" />
                    <span>Rejection Reason:</span>
                  </p>
                  <p className="text-xs text-slate-300">{viewingLeave.rejectionReason}</p>
                  {viewingLeave.reviewedBy && (
                    <p className="text-[10px] font-mono text-slate-500 mt-1">Reviewed by {viewingLeave.reviewedBy}</p>
                  )}
                </div>
              )}

              {viewingLeave.status === 'Cancelled' && viewingLeave.cancellationReason && (
                <div className="p-4 bg-slate-900 border border-slate-750 rounded-2xl space-y-1">
                  <p className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <Ban className="w-4 h-4 text-slate-400" />
                    <span>Cancellation Reason:</span>
                  </p>
                  <p className="text-xs text-slate-300">{viewingLeave.cancellationReason}</p>
                  {viewingLeave.cancelledBy && (
                    <p className="text-[10px] font-mono text-slate-500 mt-1">Cancelled by {viewingLeave.cancelledBy}</p>
                  )}
                </div>
              )}

              {/* Attachment Preview / Download Link */}
              {viewingLeave.attachmentUrl && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-slate-300 uppercase tracking-wider">Attached Document</p>
                  <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between">
                    <div className="flex items-center gap-2 truncate">
                      <Paperclip className="w-4 h-4 text-cyan-400 shrink-0" />
                      <span className="text-xs text-slate-200 truncate">{viewingLeave.attachmentName || 'Supporting_Document'}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {viewingLeave.attachmentUrl.match(/\.(jpeg|jpg|gif|png|webp)($|\?)/i) || viewingLeave.attachmentUrl.startsWith('data:image/') ? (
                        <button
                          type="button"
                          onClick={() => setViewerImage({ url: viewingLeave.attachmentUrl!, name: viewingLeave.attachmentName || 'Document' })}
                          className="px-3 py-1 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                        >
                          View Image
                        </button>
                      ) : (
                        <a
                          href={viewingLeave.attachmentUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Open File</span>
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Audit Timeline */}
              {viewingLeave.timeline && viewingLeave.timeline.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-800">
                  <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Audit History & Timeline</p>
                  <div className="space-y-3 pl-2 border-l-2 border-slate-800">
                    {viewingLeave.timeline.map((event, idx) => (
                      <div key={idx} className="relative pl-4 text-xs">
                        <div className="absolute -left-[17px] top-1 w-2.5 h-2.5 rounded-full bg-cyan-500 ring-4 ring-slate-900" />
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-200">{event.action}</span>
                          <span className="text-[10px] font-mono text-slate-500">
                            {event.timestamp?.toDate ? event.timestamp.toDate().toLocaleString('en-GB') : 'Logged'}
                          </span>
                        </div>
                        <p className="text-slate-400 text-[11px] mt-0.5">By {event.actor} {event.note ? `— ${event.note}` : ''}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Footer Quick Action Buttons */}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-4 border-t border-slate-800">
                {viewingLeave.status === 'Pending' && isUserManager && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setApprovingLeave(viewingLeave);
                        setViewingLeave(null);
                      }}
                      className="px-4 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500 hover:text-slate-950 text-xs font-bold transition-all cursor-pointer"
                    >
                      Approve Request
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRejectingLeave(viewingLeave);
                        setRejectionReasonInput('');
                        setViewingLeave(null);
                      }}
                      className="px-4 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 hover:bg-rose-500 hover:text-white text-xs font-bold transition-all cursor-pointer"
                    >
                      Reject Request
                    </button>
                  </>
                )}

                {viewingLeave.status === 'Pending' && (isUserAdmin || viewingLeave.employeeEmail?.toLowerCase() === activeEmail) && (
                  <button
                    type="button"
                    onClick={() => {
                      openEditModal(viewingLeave);
                      setViewingLeave(null);
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-750 text-slate-200 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5"
                  >
                    <SquarePen className="w-3.5 h-3.5" />
                    <span>Edit Request</span>
                  </button>
                )}

                {(viewingLeave.status === 'Approved' || viewingLeave.status === 'Pending') && (isUserAdmin || viewingLeave.employeeEmail?.toLowerCase() === activeEmail) && (
                  <button
                    type="button"
                    onClick={() => {
                      setCancellingLeave(viewingLeave);
                      setCancellationReasonInput('');
                      setViewingLeave(null);
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-850 hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 text-xs font-bold transition-all cursor-pointer border border-slate-750 flex items-center gap-1.5"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>Cancel Leave</span>
                  </button>
                )}

                {(isUserAdmin || (viewingLeave.status === 'Pending' && (
                  (viewingLeave.employeeEmail && activeEmail && viewingLeave.employeeEmail.toLowerCase() === activeEmail) ||
                  (currentEmployee?.id && viewingLeave.employeeId === currentEmployee.id) ||
                  (currentEmployee?.employeeId && viewingLeave.employeeCode === currentEmployee.employeeId)
                ))) && (
                    <button
                      type="button"
                      onClick={() => {
                        setDeletingLeave(viewingLeave);
                        setDeletionReasonInput('');
                        setViewingLeave(null);
                      }}
                      className="px-4 py-2 rounded-xl bg-slate-850 hover:bg-rose-600/30 text-slate-400 hover:text-rose-400 text-xs font-bold transition-all cursor-pointer border border-slate-750 flex items-center gap-1.5"
                      title="Delete Leave Request"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Request</span>
                    </button>
                  )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── EDIT LEAVE MODAL ── */}
      <AnimatePresence>
        {editingLeave && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
              onClick={() => setEditingLeave(null)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="relative z-10 w-full max-w-xl bg-[#0c1427] border border-slate-800 rounded-2xl sm:rounded-3xl p-4 sm:p-6 sm:p-8 shadow-2xl overflow-y-auto max-h-[90vh]"
            >
              <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-400">
                    <SquarePen className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-100">Edit Leave Request</h3>
                    <p className="text-xs text-slate-400">Update dates or details for {editingLeave.employeeName}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingLeave(null)}
                  className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleUpdateLeave} className="space-y-4 mt-5">
                {/* Leave Type */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">Leave Type</label>
                  <select
                    value={editLeaveType}
                    onChange={(e) => setEditLeaveType(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 text-slate-200 rounded-xl py-2.5 px-3 focus:outline-none focus:border-cyan-500 transition-all text-xs"
                  >
                    {LEAVE_TYPES.map(t => (
                      <option key={t.value} value={t.value}>{t.label}</option>
                    ))}
                  </select>
                </div>

                {/* Dates */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">Start Date</label>
                    <input
                      type="date"
                      value={editStartDate}
                      onChange={(e) => setEditStartDate(e.target.value)}
                      required
                      className="w-full bg-slate-900 border border-slate-800 text-slate-200 rounded-xl py-2.5 px-3 focus:outline-none focus:border-cyan-500 transition-all text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">End Date</label>
                    <input
                      type="date"
                      value={editEndDate}
                      onChange={(e) => setEditEndDate(e.target.value)}
                      required
                      className="w-full bg-slate-900 border border-slate-800 text-slate-200 rounded-xl py-2.5 px-3 focus:outline-none focus:border-cyan-500 transition-all text-xs"
                    />
                  </div>
                </div>

                {/* Duration Banner */}
                {editStartDate && editEndDate && (
                  <div className="p-3 bg-cyan-950/40 border border-cyan-500/30 rounded-xl flex items-center justify-between text-xs">
                    <span className="text-slate-300">Updated Duration:</span>
                    <span className="font-mono font-bold text-cyan-400">
                      {calculateDuration(editStartDate, editEndDate)} Day(s)
                    </span>
                  </div>
                )}

                {/* Reason */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">Reason *</label>
                  <textarea
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    required
                    rows={3}
                    className="w-full bg-slate-900 border border-slate-800 text-slate-200 rounded-xl p-3 focus:outline-none focus:border-cyan-500 transition-all text-xs"
                  />
                </div>

                {/* Error banner */}
                {editFormError && (
                  <div className="p-3 bg-rose-950/40 border border-rose-500/30 rounded-xl text-rose-400 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{editFormError}</span>
                  </div>
                )}

                <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setEditingLeave(null)}
                    className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-all cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isDbActionLoading}
                    className="px-6 py-2.5 bg-gradient-to-r from-cyan-500 to-cyan-400 hover:from-cyan-400 hover:to-cyan-300 text-slate-950 rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer shadow-md disabled:opacity-50"
                  >
                    {isDbActionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Save Changes'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── APPROVE CONFIRMATION DIALOG ── */}
      <AnimatePresence>
        {approvingLeave && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
              onClick={() => setApprovingLeave(null)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative z-10 w-full max-w-md bg-[#0c1427] border border-emerald-500/30 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-2xl space-y-4"
            >
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="text-center">
                <h3 className="text-base font-bold text-slate-100">Approve Leave Request?</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Approve leave request for <strong className="text-slate-200">{approvingLeave.employeeName}</strong> ({approvingLeave.leaveType} Leave, {approvingLeave.durationDays} day(s)) from {formatDateRange(approvingLeave.startDate, approvingLeave.endDate)}.
                </p>
              </div>

              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setApprovingLeave(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmApprove}
                  disabled={isDbActionLoading}
                  className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer shadow-lg transition-all flex items-center gap-1.5"
                >
                  {isDbActionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Confirm Approval'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── REJECT MODAL (WITH REASON) ── */}
      <AnimatePresence>
        {rejectingLeave && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
              onClick={() => setRejectingLeave(null)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative z-10 w-full max-w-md bg-[#0c1427] border border-rose-500/30 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-2xl space-y-4"
            >
              <div className="w-12 h-12 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400 mx-auto">
                <XCircle className="w-6 h-6" />
              </div>
              <div className="text-center">
                <h3 className="text-base font-bold text-slate-100">Reject Leave Request</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Rejecting leave application for <strong className="text-slate-200">{rejectingLeave.employeeName}</strong>. Please provide a mandatory rejection reason for audit records.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">Rejection Reason *</label>
                <textarea
                  value={rejectionReasonInput}
                  onChange={(e) => setRejectionReasonInput(e.target.value)}
                  placeholder="State the reason for rejection (e.g., Critical project deadline, staffing shortage)..."
                  required
                  rows={3}
                  className="w-full bg-slate-900 border border-slate-800 text-slate-200 rounded-xl p-3 focus:outline-none focus:border-rose-500 transition-all text-xs placeholder:text-slate-500"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setRejectingLeave(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmReject}
                  disabled={isDbActionLoading || !rejectionReasonInput.trim()}
                  className="px-5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold cursor-pointer shadow-lg transition-all flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isDbActionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Confirm Rejection'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── CANCEL MODAL (WITH REASON) ── */}
      <AnimatePresence>
        {cancellingLeave && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
              onClick={() => setCancellingLeave(null)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative z-10 w-full max-w-md bg-[#0c1427] border border-slate-700 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-2xl space-y-4"
            >
              <div className="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 mx-auto">
                <Ban className="w-6 h-6" />
              </div>
              <div className="text-center">
                <h3 className="text-base font-bold text-slate-100">Cancel Leave Request</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Are you sure you want to cancel this leave for <strong className="text-slate-200">{cancellingLeave.employeeName}</strong>?
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">Cancellation Reason *</label>
                <textarea
                  value={cancellationReasonInput}
                  onChange={(e) => setCancellationReasonInput(e.target.value)}
                  placeholder="Provide context for why this leave is being withdrawn/cancelled..."
                  required
                  rows={3}
                  className="w-full bg-slate-900 border border-slate-800 text-slate-200 rounded-xl p-3 focus:outline-none focus:border-cyan-500 transition-all text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCancellingLeave(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={handleConfirmCancel}
                  disabled={isDbActionLoading || !cancellationReasonInput.trim()}
                  className="px-5 py-2 rounded-xl bg-slate-700 hover:bg-slate-650 text-white text-xs font-bold cursor-pointer transition-all flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isDbActionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Confirm Cancellation'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── DELETE CONFIRMATION DIALOG ── */}
      <AnimatePresence>
        {deletingLeave && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
              onClick={() => setDeletingLeave(null)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative z-10 w-full max-w-md bg-[#0c1427] border border-rose-500/40 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-2xl space-y-4 text-center"
            >
              <div className="w-12 h-12 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400 mx-auto">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-100">Delete Leave Request?</h3>
                <p className="text-xs text-slate-400 mt-1">
                  You are about to permanently delete the leave request submitted by <strong className="text-slate-200">{deletingLeave.employeeName}</strong> for <span className="text-cyan-400 font-mono font-medium">{formatDateRange(deletingLeave.startDate, deletingLeave.endDate)}</span>. This action may not be reversible.
                </p>
              </div>

              {/* Record Summary Card */}
              <div className="p-3.5 bg-slate-900/90 rounded-2xl border border-slate-800 text-xs space-y-2 text-left">
                <div className="flex justify-between items-center pb-2 border-b border-slate-800/80">
                  <span className="text-slate-400">Employee:</span>
                  <span className="font-bold text-slate-200">{deletingLeave.employeeName} ({deletingLeave.employeeCode || 'APEC-MEMBER'})</span>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-slate-800/80">
                  <span className="text-slate-400">Leave Type:</span>
                  <span className="font-bold text-slate-200">{deletingLeave.leaveType} Leave</span>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-slate-800/80">
                  <span className="text-slate-400">Duration:</span>
                  <span className="font-mono text-cyan-400 font-bold">{deletingLeave.durationDays} Day{deletingLeave.durationDays === 1 ? '' : 's'}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Current Status:</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${deletingLeave.status === 'Approved' ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' :
                      deletingLeave.status === 'Rejected' ? 'bg-rose-500/10 text-rose-400 border-rose-500/30' :
                        deletingLeave.status === 'Cancelled' ? 'bg-slate-500/10 text-slate-400 border-slate-600/30' :
                          'bg-amber-500/10 text-amber-400 border-amber-500/30'
                    }`}>
                    {deletingLeave.status}
                  </span>
                </div>
              </div>

              {/* Attendance Warning if previously Approved */}
              {deletingLeave.status === 'Approved' && (
                <div className="p-3 bg-amber-950/40 border border-amber-500/30 rounded-xl text-amber-300 text-xs flex items-start gap-2 text-left">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                  <p className="text-[11px] leading-relaxed">
                    <strong>Notice:</strong> This leave was approved and may have affected attendance. Deletion permanently removes this record. Consider <em>Cancelling</em> instead if you wish to preserve the audit trail.
                  </p>
                </div>
              )}

              {/* Deletion Reason (Optional for Admin audit) */}
              <div className="space-y-1 text-left">
                <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Deletion Reason / Audit Note (Optional)</label>
                <input
                  type="text"
                  value={deletionReasonInput}
                  onChange={(e) => setDeletionReasonInput(e.target.value)}
                  placeholder="e.g. Duplicate entry, administrative removal..."
                  className="w-full bg-slate-900 border border-slate-800 text-slate-200 rounded-xl py-2 px-3 text-xs focus:outline-none focus:border-rose-500 transition-all placeholder:text-slate-500"
                />
              </div>

              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setDeletingLeave(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  disabled={isDbActionLoading}
                  className="px-5 py-2.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold cursor-pointer shadow-lg transition-all flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isDbActionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Delete Leave Request'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── IMAGE VIEWER MODAL FOR ATTACHMENTS ── */}
      {viewerImage && (
        <ImageViewerModal
          isOpen={true}
          imageUrl={viewerImage.url}
          imageName={viewerImage.name}
          onClose={() => setViewerImage(null)}
        />
      )}

      {/* ── FLOATING TOAST NOTIFICATION ── */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 40, scale: 0.9 }}
            className={`fixed bottom-4 left-3 right-3 sm:bottom-6 sm:right-6 sm:left-auto sm:max-w-sm z-50 p-3.5 sm:p-4 rounded-2xl shadow-2xl flex items-center gap-3 backdrop-blur-md border ${toast.type === 'success'
                ? 'bg-emerald-950/90 border-emerald-500/40 text-emerald-300'
                : 'bg-rose-950/90 border-rose-500/40 text-rose-300'
              }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-100">{toast.title}</p>
              <p className="text-[11px] text-slate-300 leading-snug">{toast.message}</p>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-slate-400 hover:text-white p-1 ml-auto"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
