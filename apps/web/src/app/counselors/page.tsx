'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { Navigation, useUserRole } from '@/components/Navigation';
import { UserProfileMenu } from '@/components/UserProfileMenu';
import { useSearchParams } from 'next/navigation';
import { 
  Users, 
  Plus, 
  Edit2, 
  Trash2, 
  UserCheck, 
  UserMinus,
  UserX,
  RefreshCw, 
  X, 
  CheckCircle2, 
  XCircle,
  Pencil,
  Search, 
  ChevronDown, 
  User, 
  ArrowUpDown, 
  ArrowDown,
  Info,
  Shield,
  KeyRound,
  Mail,
  Lock,
  Eye,
  EyeOff,
  Check,
  Smartphone,
  Sparkles
} from 'lucide-react';
import Link from 'next/link';
import { ApkReleaseManagerModal } from '@/components/ApkReleaseManagerModal';

function CounselorsAndTeamsInner() {
  const { role: userRole, email: userEmail, isSuperAdmin, isAdmin, isManager, isCounselor } = useUserRole();
  // Only Super Admin can create/edit users and teams; Admin and Managers are view-only
  const hasAdminAccess = isSuperAdmin;
  const searchParams = useSearchParams();
  const currentView = searchParams.get('view') || 'teams';

  const [counselors, setCounselors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isAddTeamModalOpen, setIsAddTeamModalOpen] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState<any | null>(null);
  const [activeDrawerTab, setActiveDrawerTab] = useState<'current' | 'invited'>('current');
  const [editingCounselor, setEditingCounselor] = useState<any | null>(null);
  const [passwordCounselor, setPasswordCounselor] = useState<any | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [editNewPassword, setEditNewPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resendingWelcomeEmail, setResendingWelcomeEmail] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isApkModalOpen, setIsApkModalOpen] = useState(false);

  // Teams State (Persisted in localStorage)
  const [teamsList, setTeamsList] = useState<any[]>([]);

  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamAdmin, setNewTeamAdmin] = useState('');
  const [newTeamAppCount, setNewTeamAppCount] = useState('0 / 0');
  const [newTeamSelectedMembers, setNewTeamSelectedMembers] = useState<string[]>([]);
  const [counselorSearchInModal, setCounselorSearchInModal] = useState('');

  // Team Leads & Admins Dropdown Options (All counselors and provisioned admins)
  const teamLeadsOptions = React.useMemo(() => {
    const list = counselors
      .map((c) => {
        const full = `${c.firstName || ''} ${c.lastName || ''}`.trim();
        return full || c.name || c.email?.split('@')[0];
      })
      .filter(Boolean);

    return Array.from(new Set(list));
  }, [counselors]);

  // Counselor Selection for Active Team Modal
  const [isAddCounselorModalOpen, setIsAddCounselorModalOpen] = useState(false);
  const [selectedCounselorsToAdd, setSelectedCounselorsToAdd] = useState<string[]>([]);
  const [addCounselorSearchQuery, setAddCounselorSearchQuery] = useState('');

  // Filters for Teams
  const [teamRoleFilter, setTeamRoleFilter] = useState('Your team role');
  const [teamStatusFilter, setTeamStatusFilter] = useState('Status');
  const [teamSearchQuery, setTeamSearchQuery] = useState('');

  // Filters for Users
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('All');
  const [userStatusFilter, setUserStatusFilter] = useState('All');

  // Form State for User Management
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [role, setRole] = useState('SALES');
  const [isActiveStatus, setIsActiveStatus] = useState(true);
  const [password, setPassword] = useState('');

  const fetchCounselors = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/v1/auth/counselors', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setCounselors(data);
        }
      }
    } catch (err) {
      console.error('Error fetching counselors:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchTeams = async () => {
    try {
      const res = await fetch('/api/v1/teams', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setTeamsList(data);
        }
      }
    } catch (err) {
      console.error('Error fetching teams:', err);
    }
  };

  useEffect(() => {
    fetchCounselors();
    fetchTeams();
  }, []);

  const getAvailableCounselorObjects = () => {
    const map = new Map<string, { name: string; email: string; role: string }>();
    counselors.forEach((c) => {
      const fullName = `${c.firstName || ''} ${c.lastName || ''}`.trim() || c.email || 'Counselor';
      if (fullName) {
        map.set(fullName.toLowerCase(), {
          name: fullName,
          email: c.email || '',
          role: c.role || 'COUNSELOR'
        });
      }
    });
    return Array.from(map.values());
  };

  // Hierarchy level labels shown in the user forms and list
  /** The value the role dropdown has for a stored role: older names have no option of their own. */
  const toRoleOption = (r?: string) => {
    const v = (r || '').toUpperCase();
    if (v === 'COMPANY_ADMIN') return 'ADMIN';
    if (v === 'SALES_MANAGER' || v === 'TEAM_LEAD') return 'MANAGER';
    return ['ADMIN', 'HEAD_OF_SALES', 'MANAGER', 'GUEST'].includes(v) ? v : 'SALES';
  };

  const getHierarchyRoleLabel = (r?: string) => {
    const v = (r || '').toUpperCase();
    if (v === 'ADMIN' || v === 'COMPANY_ADMIN') return 'Admin (L2)';
    if (v === 'HEAD_OF_SALES') return 'Head of Sales (L3)';
    if (v === 'MANAGER' || v === 'SALES_MANAGER' || v === 'TEAM_LEAD') return 'Sales Manager (L4)';
    if (v === 'GUEST') return 'Guest';
    return 'Counselor (L5)';
  };

  const getCounselorDisplayName = (c: any) =>
    `${c?.firstName || ''} ${c?.lastName || ''}`.trim() || c?.email || 'Unknown';

  const getCounselorId = (counselor: any) => {
    if (!counselor) return '';
    if (typeof counselor._id === 'string') return counselor._id;
    if (counselor._id?.$oid) return counselor._id.$oid;
    if (counselor._id?.toString) return counselor._id.toString();
    if (counselor.id) return counselor.id;
    if (counselor.email) return counselor.email;
    return '';
  };

  const handleDeleteTeam = async (teamId: string, teamName: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!confirm(`Are you sure you want to delete team "${teamName}"?`)) return;

    try {
      const res = await fetch(`/api/v1/teams?id=${encodeURIComponent(teamId)}&name=${encodeURIComponent(teamName)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        await fetchTeams();
      }
    } catch (err) {
      console.error('Error deleting team:', err);
    }

    if (selectedTeam && (selectedTeam.id === teamId || selectedTeam._id === teamId)) {
      setSelectedTeam(null);
    }

    setToastMessage(`Deleted team "${teamName}"`);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const openCreateTeamModal = () => {
    setNewTeamName('');
    const defaultLead = teamLeadsOptions[0] || '';
    setNewTeamAdmin(defaultLead);
    setNewTeamSelectedMembers([]);
    setCounselorSearchInModal('');
    setIsAddTeamModalOpen(true);
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTeamName.trim()) return;
    const adminSelected = newTeamAdmin.trim() || teamLeadsOptions[0] || '';
    const members = newTeamSelectedMembers;

    // Resolve counselor user object for team lead
    const matchedCounselor = counselors.find((c) => {
      const full = `${c.firstName || ''} ${c.lastName || ''}`.trim().toLowerCase();
      const first = (c.firstName || '').trim().toLowerCase();
      const email = (c.email || '').toLowerCase().trim();
      const pref = email.split('@')[0];
      const target = adminSelected.toLowerCase().trim();
      return (
        email === target ||
        full === target ||
        first === target ||
        pref === target
      );
    });

    const newTeamPayload = {
      name: newTeamName.trim(),
      admin: adminSelected,
      admins: [adminSelected],
      teamLeadEmail: matchedCounselor?.email || (adminSelected.includes('@') ? adminSelected : undefined),
      teamLeadId: matchedCounselor?._id ? (typeof matchedCounselor._id === 'string' ? matchedCounselor._id : matchedCounselor._id.toString()) : undefined,
      members: members,
      installedRatio: `${members.length} / ${members.length}`,
    };

    try {
      const res = await fetch('/api/v1/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newTeamPayload),
      });
      if (res.ok) {
        await fetchTeams();
        await fetchCounselors();
        setToastMessage(`Successfully created team "${newTeamPayload.name}" with admin "${adminSelected}"!`);

        import('@/lib/activity-tracker').then(({ trackClientActivity }) => {
          trackClientActivity({
            action: 'CREATE_TEAM',
            actionCategory: 'TEAM_MANAGEMENT',
            description: `Created new team "${newTeamPayload.name}" with lead "${adminSelected}"`,
            path: '/counselors?view=teams',
            details: { teamName: newTeamPayload.name, admin: adminSelected },
          });
        }).catch(() => {});
      }
    } catch (err) {
      console.error('Error creating team:', err);
    }

    setIsAddTeamModalOpen(false);
    setNewTeamName('');
    setNewTeamAdmin('');
    setNewTeamSelectedMembers([]);
    setCounselorSearchInModal('');
    setTimeout(() => setToastMessage(null), 4000);
  };

  const [isAddingAdminInDrawer, setIsAddingAdminInDrawer] = useState(false);
  const [selectedAdminToAdd, setSelectedAdminToAdd] = useState('');

  const handleAddAdminToTeam = async (adminName: string) => {
    if (!selectedTeam || !adminName) return;
    const currentAdmins = selectedTeam.admins || (selectedTeam.admin ? [selectedTeam.admin] : []);
    const updatedAdmins = Array.from(new Set([...currentAdmins, adminName]));
    const primaryAdmin = updatedAdmins[0] || adminName;

    const matchedCounselor = counselors.find((c) => {
      const full = `${c.firstName || ''} ${c.lastName || ''}`.trim().toLowerCase();
      const first = (c.firstName || '').trim().toLowerCase();
      const email = (c.email || '').toLowerCase().trim();
      const pref = email.split('@')[0];
      const target = primaryAdmin.toLowerCase().trim();
      return (
        email === target ||
        full === target ||
        first === target ||
        pref === target
      );
    });

    const updatedTeam = {
      ...selectedTeam,
      admin: primaryAdmin,
      admins: updatedAdmins,
      teamLeadEmail: matchedCounselor?.email || (primaryAdmin.includes('@') ? primaryAdmin : selectedTeam.teamLeadEmail),
      teamLeadId: matchedCounselor?._id ? (typeof matchedCounselor._id === 'string' ? matchedCounselor._id : matchedCounselor._id.toString()) : selectedTeam.teamLeadId,
    };
    setSelectedTeam(updatedTeam);

    try {
      await fetch('/api/v1/teams', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selectedTeam.id || selectedTeam._id,
          name: selectedTeam.name,
          admin: updatedTeam.admin,
          admins: updatedTeam.admins,
          teamLeadEmail: updatedTeam.teamLeadEmail,
          teamLeadId: updatedTeam.teamLeadId,
        }),
      });
      await fetchTeams();
      await fetchCounselors();
    } catch (err) {
      console.error('Error adding admin to team:', err);
    }

    setIsAddingAdminInDrawer(false);
    setSelectedAdminToAdd('');
    setToastMessage(`Assigned team admin "${adminName}" to ${selectedTeam.name}!`);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleSetPrimaryAdmin = async (adminName: string) => {
    if (!selectedTeam) return;
    const currentAdmins = selectedTeam.admins || (selectedTeam.admin ? [selectedTeam.admin] : []);
    const reordered = [adminName, ...currentAdmins.filter((a: string) => a !== adminName)];

    const matchedCounselor = counselors.find((c) => {
      const full = `${c.firstName || ''} ${c.lastName || ''}`.trim().toLowerCase();
      const first = (c.firstName || '').trim().toLowerCase();
      const email = (c.email || '').toLowerCase().trim();
      const pref = email.split('@')[0];
      const target = adminName.toLowerCase().trim();
      return (
        email === target ||
        full === target ||
        first === target ||
        pref === target
      );
    });

    const updatedTeam = {
      ...selectedTeam,
      admin: adminName,
      admins: reordered,
      teamLeadEmail: matchedCounselor?.email || (adminName.includes('@') ? adminName : selectedTeam.teamLeadEmail),
      teamLeadId: matchedCounselor?._id ? (typeof matchedCounselor._id === 'string' ? matchedCounselor._id : matchedCounselor._id.toString()) : selectedTeam.teamLeadId,
    };
    setSelectedTeam(updatedTeam);

    try {
      await fetch('/api/v1/teams', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selectedTeam.id || selectedTeam._id,
          name: selectedTeam.name,
          admin: adminName,
          admins: reordered,
          teamLeadEmail: updatedTeam.teamLeadEmail,
          teamLeadId: updatedTeam.teamLeadId,
        }),
      });
      await fetchTeams();
      await fetchCounselors();
    } catch (err) {
      console.error('Error setting primary admin:', err);
    }

    setToastMessage(`Set "${adminName}" as primary lead for ${selectedTeam.name}`);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleRemoveMemberFromTeam = async (memberName: string) => {
    if (!selectedTeam) return;
    const updatedMembers = selectedTeam.members.filter((m: string) => m !== memberName);
    const updatedTeam = { 
      ...selectedTeam, 
      members: updatedMembers, 
      installedRatio: `${updatedMembers.length} / ${updatedMembers.length}` 
    };
    setSelectedTeam(updatedTeam);

    try {
      await fetch('/api/v1/teams', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selectedTeam.id || selectedTeam._id,
          name: selectedTeam.name,
          members: updatedMembers,
        }),
      });
      await fetchTeams();
    } catch (err) {
      console.error('Error removing member:', err);
    }

    setToastMessage(`Removed ${memberName} from ${selectedTeam.name}`);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleRemoveAdminFromTeam = async (adminName: string) => {
    if (!selectedTeam) return;
    const currentAdmins = selectedTeam.admins || (selectedTeam.admin ? [selectedTeam.admin] : []);
    const updatedAdmins = currentAdmins.filter((a: string) => a !== adminName);
    const updatedTeam = {
      ...selectedTeam,
      admin: updatedAdmins[0] || (updatedAdmins.length > 0 ? updatedAdmins[0] : 'Unassigned'),
      admins: updatedAdmins
    };
    setSelectedTeam(updatedTeam);

    try {
      await fetch('/api/v1/teams', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selectedTeam.id || selectedTeam._id,
          name: selectedTeam.name,
          admin: updatedTeam.admin,
          admins: updatedTeam.admins,
        }),
      });
      await fetchTeams();
    } catch (err) {
      console.error('Error removing admin:', err);
    }

    setToastMessage(`Removed admin ${adminName} from ${selectedTeam.name}`);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleOpenAddCounselorsModal = () => {
    if (!selectedTeam) return;
    setSelectedCounselorsToAdd([]);
    setAddCounselorSearchQuery('');
    setIsAddCounselorModalOpen(true);
  };

  const handleConfirmAddCounselorsToTeam = async () => {
    if (!selectedTeam || selectedCounselorsToAdd.length === 0) return;
    const updatedMembers = Array.from(new Set([...selectedTeam.members, ...selectedCounselorsToAdd]));
    const updatedTeam = {
      ...selectedTeam,
      members: updatedMembers,
      installedRatio: `${updatedMembers.length} / ${updatedMembers.length}`
    };
    setSelectedTeam(updatedTeam);

    try {
      await fetch('/api/v1/teams', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selectedTeam.id || selectedTeam._id,
          name: selectedTeam.name,
          members: updatedMembers,
        }),
      });
      await fetchTeams();
    } catch (err) {
      console.error('Error adding counselors to team:', err);
    }

    setToastMessage(`Added ${selectedCounselorsToAdd.length} counselor(s) to ${selectedTeam.name}!`);
    setIsAddCounselorModalOpen(false);
    setSelectedCounselorsToAdd([]);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleCreateCounselor = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const response = await fetch('/api/v1/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName, lastName, email, role, pass: password,
          phoneNumber: phoneNumber.trim() || undefined,
        }),
      });
      const saved = await response.json();
      if (!response.ok) throw new Error(saved.message || 'Could not create counselor.');

      const newEntry = {
        _id: saved._id,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim().toLowerCase(),
        phoneNumber: saved.phoneNumber || '',
        role: role,
        welcomeEmailPending: saved.welcomeEmailPending === true,
      };

      setCounselors((prev) => [newEntry, ...prev.filter((item) => item.email !== newEntry.email)]);
      const createdMessage = `Successfully provisioned Counselor ID for ${firstName}!`;
      setToastMessage(saved.message || (saved.welcomeEmailStatus === 'sent' ? `${createdMessage} Welcome email sent.` : createdMessage));
      setIsCreateModalOpen(false);
      resetForm();

      try {
        import('@/lib/activity-tracker').then(({ trackClientActivity }) => {
          trackClientActivity({
            action: 'CREATE_USER',
            actionCategory: 'USER_MANAGEMENT',
            description: `Created new user ${firstName} ${lastName} (${email}, Role: ${role})`,
            path: '/counselors?view=users',
            details: { createdEmail: email, role },
          });
        }).catch(() => {});
      } catch (e) {}
    } catch (err: any) {
      console.error('Error creating counselor:', err);
      setToastMessage(err.message || 'Could not create counselor.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendWelcomeEmail = async (counselor: any) => {
    setResendingWelcomeEmail(true);
    try {
      const id = getCounselorId(counselor);
      const response = await fetch(`/api/v1/auth/counselors/${encodeURIComponent(id)}/welcome-email`, { method: 'POST' });
      const result = await response.json();
      if (response.status === 409) {
        await fetchCounselors();
      }
      setToastMessage(result.message || 'Could not resend the welcome email.');
    } catch {
      setToastMessage('Could not resend the welcome email.');
    } finally {
      setResendingWelcomeEmail(false);
      setTimeout(() => setToastMessage(null), 5000);
    }
  };

  const handleUpdateCounselor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCounselor) return;
    const targetId = getCounselorId(editingCounselor);
    const isGuestRole = role === 'GUEST';

    try {
      setSubmitting(true);
      const response = await fetch(`/api/v1/auth/counselors?id=${encodeURIComponent(targetId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: email.trim().toLowerCase(),
          phoneNumber: phoneNumber.trim(),
          role,
          isGuest: isGuestRole,
          isActive: isGuestRole ? false : isActiveStatus,
          password: editNewPassword.trim() || undefined,
        }),
      });
      const saved = await response.json();
      if (!response.ok || !saved) throw new Error(saved?.message || 'Could not save counselor details.');
    } catch (err: any) {
      setToastMessage(err.message || 'Could not save counselor details.');
      return;
    } finally {
      setSubmitting(false);
    }

    setCounselors((prev) =>
      prev.map((item) => {
        if (getCounselorId(item) === targetId || item.email === editingCounselor.email) {
          return {
            ...item,
            firstName: firstName.trim() || item.firstName,
            lastName: lastName.trim() || item.lastName,
            email: email.trim().toLowerCase() || item.email,
            phoneNumber: phoneNumber.trim(),
            role: role || item.role,
            isGuest: isGuestRole,
            isActive: isGuestRole ? false : isActiveStatus,
            resignedAt: isGuestRole ? (item.resignedAt || new Date()) : null,
          };
        }
        return item;
      })
    );

    setToastMessage(`Updated details${editNewPassword.trim() ? ' & password' : ''} for ${firstName || email}!`);
    setEditingCounselor(null);
    setEditNewPassword('');
    setShowEditPassword(false);
    resetForm();

    try {
      import('@/lib/activity-tracker').then(({ trackClientActivity }) => {
        trackClientActivity({
          action: 'UPDATE_USER',
          actionCategory: 'USER_MANAGEMENT',
          description: `Updated profile for user ${firstName} ${lastName} (${email}, Role: ${role})`,
          path: '/counselors?view=users',
          details: { updatedEmail: email, role, isGuest: isGuestRole },
        });
      }).catch(() => {});
    } catch (err: any) {
      console.error('Error updating counselor:', err);
    }
  };

  const handleToggleGuest = async (counselor: any) => {
    const targetId = getCounselorId(counselor);
    const displayName = `${counselor.firstName || ''} ${counselor.lastName || ''}`.trim() || counselor.email || 'Counselor';
    const isCurrentlyGuest = Boolean(counselor.isGuest || (counselor.role || '').toUpperCase() === 'GUEST');

    if (isCurrentlyGuest) {
      if (!confirm(`Restore "${displayName}" as an Active Counselor?\n\n- Re-enables account login access\n- Includes counselor calls in future daily email reports\n- Restores profile status to Active`)) return;

      setCounselors((prev) =>
        prev.map((c) => {
          if (getCounselorId(c) === targetId || c.email === counselor.email) {
            return { ...c, role: 'SALES', isGuest: false, isActive: true, resignedAt: null };
          }
          return c;
        })
      );
      setToastMessage(`Restored ${displayName} as Active Counselor!`);

      try {
        await fetch(`/api/v1/auth/counselors?id=${encodeURIComponent(targetId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'SALES', isGuest: false, isActive: true }),
        });

        import('@/lib/activity-tracker').then(({ trackClientActivity }) => {
          trackClientActivity({
            action: 'RESTORE_USER',
            actionCategory: 'USER_MANAGEMENT',
            description: `Restored user ${displayName} (${counselor.email}) from Guest profile to Active Counselor`,
            path: '/counselors?view=users',
            details: { email: counselor.email },
          });
        }).catch(() => {});
      } catch (err) {
        console.error('Error restoring counselor:', err);
      }
    } else {
      if (!confirm(`Mark "${displayName}" as Guest (Resigned)?\n\n✅ Call logs and S3 recordings will NOT be deleted\n✅ Historical data remains safely preserved in dashboard\n⛔ User credentials CANNOT be used to log in\n⛔ Data will be EXCLUDED from future daily email reports`)) return;

      setCounselors((prev) =>
        prev.map((c) => {
          if (getCounselorId(c) === targetId || c.email === counselor.email) {
            return { ...c, role: 'GUEST', isGuest: true, isActive: false, resignedAt: new Date() };
          }
          return c;
        })
      );
      setToastMessage(`Marked ${displayName} as Guest (Resigned - Historical data preserved)`);

      try {
        await fetch(`/api/v1/auth/counselors?id=${encodeURIComponent(targetId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'GUEST', isGuest: true, isActive: false }),
        });

        import('@/lib/activity-tracker').then(({ trackClientActivity }) => {
          trackClientActivity({
            action: 'MARK_GUEST_USER',
            actionCategory: 'USER_MANAGEMENT',
            description: `Marked user ${displayName} (${counselor.email}) as Guest profile (resigned)`,
            path: '/counselors?view=users',
            details: { email: counselor.email },
          });
        }).catch(() => {});
      } catch (err) {
        console.error('Error marking counselor as guest:', err);
      }
    }
  };

  // Manual Selection State for Profiles (Bulk Operations & Guest Management)
  const [selectedCounselorIds, setSelectedCounselorIds] = useState<Set<string>>(new Set());
  const [isBulkUpdating, setIsBulkUpdating] = useState(false);

  const handleToggleSelectOne = (id: string) => {
    setSelectedCounselorIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleToggleSelectAll = () => {
    const visibleIds = filteredCounselors.map((c) => getCounselorId(c)).filter(Boolean);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedCounselorIds.has(id));

    if (allSelected) {
      setSelectedCounselorIds((prev) => {
        const next = new Set(prev);
        visibleIds.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      setSelectedCounselorIds((prev) => {
        const next = new Set(prev);
        visibleIds.forEach((id) => next.add(id));
        return next;
      });
    }
  };

  const handleBulkMarkGuest = async () => {
    const ids = Array.from(selectedCounselorIds);
    if (ids.length === 0) return;

    if (
      !confirm(
        `Mark ${ids.length} selected profile(s) as Guest (Resigned)?\n\n` +
        `✅ All call logs and S3 recordings will NOT be deleted\n` +
        `✅ Historical data remains safely preserved in dashboard\n` +
        `⛔ User credentials CANNOT be used to log in\n` +
        `⛔ Data will be EXCLUDED from future daily email reports`
      )
    ) return;

    setIsBulkUpdating(true);
    try {
      const res = await fetch('/api/v1/auth/counselors', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, action: 'MARK_GUEST' }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setCounselors((prev) =>
          prev.map((c) => {
            const cid = getCounselorId(c);
            if (selectedCounselorIds.has(cid) || selectedCounselorIds.has(c.email)) {
              return { ...c, role: 'GUEST', isGuest: true, isActive: false, resignedAt: new Date() };
            }
            return c;
          })
        );
        setToastMessage(`✓ Successfully marked ${ids.length} profile(s) as Guest (Resigned - Historical data preserved)!`);
        setSelectedCounselorIds(new Set());
      } else {
        alert(data.message || 'Failed to update profiles');
      }
    } catch (err: any) {
      console.error('Error in bulk mark guest:', err);
      alert('Error updating profiles: ' + err.message);
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const handleBulkRestoreActive = async () => {
    const ids = Array.from(selectedCounselorIds);
    if (ids.length === 0) return;

    if (
      !confirm(
        `Restore ${ids.length} selected profile(s) as Active Counselors?\n\n` +
        `- Re-enables account login access\n` +
        `- Includes calls in future daily email reports\n` +
        `- Sets profile role to SALES and status to Active`
      )
    ) return;

    setIsBulkUpdating(true);
    try {
      const res = await fetch('/api/v1/auth/counselors', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, action: 'RESTORE_ACTIVE' }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setCounselors((prev) =>
          prev.map((c) => {
            const cid = getCounselorId(c);
            if (selectedCounselorIds.has(cid) || selectedCounselorIds.has(c.email)) {
              return { ...c, role: 'SALES', isGuest: false, isActive: true, resignedAt: null };
            }
            return c;
          })
        );
        setToastMessage(`✓ Restored ${ids.length} profile(s) as Active Counselors!`);
        setSelectedCounselorIds(new Set());
      } else {
        alert(data.message || 'Failed to restore profiles');
      }
    } catch (err: any) {
      console.error('Error in bulk restore:', err);
      alert('Error restoring profiles: ' + err.message);
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const handleBulkSetInactive = async () => {
    const ids = Array.from(selectedCounselorIds);
    if (ids.length === 0) return;

    if (!confirm(`Set ${ids.length} selected profile(s) to Inactive?`)) return;

    setIsBulkUpdating(true);
    try {
      const res = await fetch('/api/v1/auth/counselors', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, action: 'SET_INACTIVE' }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setCounselors((prev) =>
          prev.map((c) => {
            const cid = getCounselorId(c);
            if (selectedCounselorIds.has(cid) || selectedCounselorIds.has(c.email)) {
              return { ...c, isActive: false };
            }
            return c;
          })
        );
        setToastMessage(`✓ Set ${ids.length} profile(s) to Inactive.`);
        setSelectedCounselorIds(new Set());
      }
    } catch (err: any) {
      console.error('Error setting inactive:', err);
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const openChangePasswordModal = (counselor: any) => {
    setPasswordCounselor(counselor);
    setNewPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordCounselor) return;

    if (!newPassword.trim()) {
      alert('Please enter a new password.');
      return;
    }
    if (newPassword.length < 6) {
      alert('Password must be at least 6 characters long.');
      return;
    }
    if (confirmPassword && newPassword !== confirmPassword) {
      alert('Passwords do not match. Please verify and confirm your new password.');
      return;
    }

    const targetId = getCounselorId(passwordCounselor);
    const targetEmail = passwordCounselor.email;
    const displayName = `${passwordCounselor.firstName || ''} ${passwordCounselor.lastName || ''}`.trim() || passwordCounselor.email || 'Counselor';

    try {
      setSubmitting(true);
      const res = await fetch(`/api/v1/auth/counselors?id=${encodeURIComponent(targetId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmail, password: newPassword.trim() }),
      });

      if (res.ok) {
        setToastMessage(`Password successfully updated for ${displayName}!`);
        setPasswordCounselor(null);
        setNewPassword('');
        setConfirmPassword('');

        import('@/lib/activity-tracker').then(({ trackClientActivity }) => {
          trackClientActivity({
            action: 'CHANGE_PASSWORD',
            actionCategory: 'USER_MANAGEMENT',
            description: `Reset password for user ${displayName} (${targetEmail})`,
            path: '/counselors?view=users',
            details: { targetEmail },
          });
        }).catch(() => {});
      } else {
        const data = await res.json();
        alert(data.message || 'Failed to update password');
      }
    } catch (err: any) {
      console.error('Error updating password:', err);
      alert('Failed to update password');
    } finally {
      setSubmitting(false);
      setTimeout(() => setToastMessage(null), 4000);
    }
  };

  const handleDeleteCounselor = async (counselor: any) => {
    const targetId = getCounselorId(counselor);
    const displayName = (counselor.firstName || counselor.email || 'Counselor').trim();
    if (!confirm(`⚠️ PERMANENT DELETE WARNING for "${displayName}":\n\nAre you sure you want to PERMANENTLY delete this user?\n\nThis will permanently remove:\n- Counselor Account\n- All associated Call Logs from database\n- All associated Audio Recordings from AWS S3 storage\n\n💡 TIP: If the user has resigned from the company, click Cancel and use "Mark as Guest" instead! Guest profiles keep all historical recordings and call logs safely preserved forever while disabling login and excluding them from daily reports.`)) return;

    setCounselors((prev) =>
      prev.filter((item) => getCounselorId(item) !== targetId && item.email !== counselor.email)
    );

    setToastMessage(`Deleting ${displayName}, call logs, and S3 recordings...`);

    try {
      const res = await fetch(`/api/v1/auth/counselors?id=${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        const data = await res.json();
        setToastMessage(`Deleted ${displayName} (${data.deletedCallsCount || 0} call logs & ${data.deletedS3RecordingsCount || 0} S3 recordings removed)`);

        import('@/lib/activity-tracker').then(({ trackClientActivity }) => {
          trackClientActivity({
            action: 'DELETE_USER',
            actionCategory: 'USER_MANAGEMENT',
            description: `Deleted user ${displayName} (${counselor.email})`,
            path: '/counselors?view=users',
            details: { deletedEmail: counselor.email },
          });
        }).catch(() => {});
      }
    } catch (err: any) {
      console.error('Error deleting counselor:', err);
    }
  };

  const openEditModal = (counselor: any) => {
    setEditingCounselor(counselor);
    setFirstName(counselor.firstName || '');
    setLastName(counselor.lastName || '');
    setEmail(counselor.email || '');
    setPhoneNumber(counselor.phoneNumber || '');
    const isG = Boolean(counselor.isGuest || (counselor.role || '').toUpperCase() === 'GUEST');
    setRole(isG ? 'GUEST' : toRoleOption(counselor.role));
    setIsActiveStatus(!isG && counselor.isActive !== false);
    setEditNewPassword('');
    setShowEditPassword(false);
  };

  const resetForm = () => {
    setFirstName('');
    setLastName('');
    setEmail('');
    setPhoneNumber('');
    setRole('SALES');
    setIsActiveStatus(true);
    setPassword('');
    setEditNewPassword('');
    setShowEditPassword(false);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const filteredTeams = teamsList.filter((t) =>
    t.name.toLowerCase().includes(teamSearchQuery.toLowerCase()) ||
    t.admin.toLowerCase().includes(teamSearchQuery.toLowerCase())
  );

  const filteredCounselors = counselors.filter((c) => {
    // Super Admin is never displayed in user management list
    if ((c.role || '').toUpperCase() === 'SUPER_ADMIN') {
      return false;
    }

    const fullName = `${c.firstName || ''} ${c.lastName || ''}`.trim() || c.name || '';
    const query = userSearchQuery.toLowerCase();
    const matchesSearch =
      fullName.toLowerCase().includes(query) ||
      (c.email && c.email.toLowerCase().includes(query)) ||
      (c.role && c.role.toLowerCase().includes(query));

    const roleUpper = (c.role || '').toUpperCase();
    const isGuestUser = Boolean(c.isGuest || roleUpper === 'GUEST');

    const matchesRole =
      userRoleFilter === 'All' ||
      (userRoleFilter === 'GUEST' && isGuestUser) ||
      (!isGuestUser && (
        roleUpper === userRoleFilter.toUpperCase() ||
        (userRoleFilter === 'SALES' && (roleUpper === 'COUNSELOR' || roleUpper === 'AGENT' || roleUpper === 'SALES_AGENT')) ||
        (userRoleFilter === 'ADMIN' && roleUpper === 'COMPANY_ADMIN') ||
        (userRoleFilter === 'MANAGER' && (roleUpper === 'MANAGER' || roleUpper === 'SALES_MANAGER' || roleUpper === 'TEAM_LEAD'))
      ));

    const matchesStatus =
      userStatusFilter === 'All' ||
      (userStatusFilter === 'Guest' && isGuestUser) ||
      (userStatusFilter === 'Active' && !isGuestUser && c.isActive !== false) ||
      (userStatusFilter === 'Inactive' && !isGuestUser && c.isActive === false);

    return matchesSearch && matchesRole && matchesStatus;
  });

  const userCounts = React.useMemo(() => {
    const nonAdminUsers = counselors.filter((c) => {
      return (c.role || '').toUpperCase() !== 'SUPER_ADMIN';
    });
    const total = nonAdminUsers.length;
    const guest = nonAdminUsers.filter((c) => Boolean(c.isGuest || (c.role || '').toUpperCase() === 'GUEST')).length;
    const active = nonAdminUsers.filter((c) => !Boolean(c.isGuest || (c.role || '').toUpperCase() === 'GUEST') && c.isActive !== false).length;
    const inactive = nonAdminUsers.filter((c) => !Boolean(c.isGuest || (c.role || '').toUpperCase() === 'GUEST') && c.isActive === false).length;
    return { total, guest, active, inactive };
  }, [counselors]);

  if (isCounselor) {
    return (
      <div className="flex min-h-screen bg-[#f8fafc] text-slate-900 font-sans">
        <Navigation />
        <main className="flex-1 p-8 flex items-center justify-center">
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-5 max-w-lg mx-auto shadow-sm">
            <div className="w-16 h-16 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-100 shadow-sm">
              <Shield className="w-8 h-8 text-rose-600" />
            </div>
            <div className="space-y-2">
              <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Access Restricted</h2>
              <p className="text-xs text-slate-500 leading-relaxed max-w-sm mx-auto">
                Team and User Management are restricted to Administrators and Sales Managers. Sales users have access exclusively to their Call Logs and Analytics.
              </p>
            </div>
            <div className="pt-2">
              <Link
                href="/calls"
                className="inline-flex items-center space-x-2 bg-[#242938] hover:bg-[#1a1e29] text-white font-semibold text-xs px-5 py-2.5 rounded-xl transition-all shadow-md"
              >
                <span>Go to My Call Logs</span>
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#f8fafc] text-slate-900 font-sans">
      <Navigation />

      <main className="flex-1 p-8 space-y-8 overflow-y-auto">
        {/* Top Notification Toast */}
        {toastMessage && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 p-4 rounded-xl flex items-center justify-between shadow-sm">
            <div className="flex items-center space-x-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              <span className="text-sm font-semibold">{toastMessage}</span>
            </div>
            <button onClick={() => setToastMessage(null)} className="text-slate-400 hover:text-slate-700">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Header Right Bar: Profile Menu */}
        <div className="flex items-center justify-end">
          <UserProfileMenu />
        </div>

        {/* VIEW 1: TEAMS (Team Management) */}
        {currentView === 'teams' ? (
          <div className="space-y-6">
            <h1 className="text-3xl font-bold text-slate-900 tracking-tight">Teams</h1>

            {/* Primary Action Button: + Add team */}
            <div>
              {hasAdminAccess ? (
                <button
                  onClick={openCreateTeamModal}
                  className="inline-flex items-center space-x-3 bg-[#242938] hover:bg-[#1a1e29] text-white font-semibold text-sm px-6 py-3 rounded-xl transition-all shadow-md cursor-pointer"
                >
                  <div className="w-5 h-5 rounded-full border-2 border-white/80 flex items-center justify-center">
                    <Plus className="w-3.5 h-3.5 text-white stroke-[3]" />
                  </div>
                  <span>Add team</span>
                </button>
              ) : (
                <div className="inline-flex items-center space-x-2 bg-amber-50 border border-amber-200 text-amber-800 px-4 py-2.5 rounded-xl text-xs font-semibold shadow-xs">
                  <Info className="w-4 h-4 text-amber-600" />
                  <span>Manager View • Only System Admin can create new teams or edit team members</span>
                </div>
              )}
            </div>

            {/* Filter and Search Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <div className="flex items-center space-x-4 text-xs font-semibold text-slate-700">
                <div className="flex items-center space-x-2 text-slate-900 font-bold text-sm">
                  <span className="text-slate-400 text-lg">≡</span>
                  <span>Filter teams where you</span>
                </div>

                <div className="relative">
                  <select
                    value={teamRoleFilter}
                    onChange={(e) => setTeamRoleFilter(e.target.value)}
                    className="appearance-none bg-white border border-slate-200 text-slate-800 text-xs font-medium rounded-lg px-4 py-2.5 pr-8 shadow-sm focus:outline-none"
                  >
                    <option>Your team role</option>
                    <option>Team Admin</option>
                    <option>Member</option>
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-3 pointer-events-none" />
                </div>

                <div className="relative">
                  <select
                    value={teamStatusFilter}
                    onChange={(e) => setTeamStatusFilter(e.target.value)}
                    className="appearance-none bg-white border border-slate-200 text-slate-800 text-xs font-medium rounded-lg px-4 py-2.5 pr-8 shadow-sm focus:outline-none"
                  >
                    <option>Status</option>
                    <option>Active</option>
                    <option>Archived</option>
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-3 pointer-events-none" />
                </div>
              </div>

              {/* Search Box */}
              <div className="relative w-full max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  placeholder="Search"
                  value={teamSearchQuery}
                  onChange={(e) => setTeamSearchQuery(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-lg pl-9 pr-4 py-2 text-xs font-medium text-slate-800 placeholder-slate-400 shadow-sm focus:outline-none"
                />
              </div>
            </div>

            {/* Teams Table Container */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm text-slate-800">
                  <thead className="bg-white text-slate-900 font-extrabold border-b border-slate-200">
                    <tr>
                      <th className="p-4 pl-12 font-bold w-1/4">
                        <div className="flex items-center justify-center space-x-1">
                          <span>Team</span>
                          <ArrowDown className="w-3.5 h-3.5 text-slate-900" />
                        </div>
                      </th>
                      <th className="p-4 font-bold text-center w-1/4">
                        <div className="flex items-center justify-center space-x-1">
                          <span>Team admins</span>
                          <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                        </div>
                      </th>
                      <th className="p-4 font-bold text-center w-1/4">
                        <div className="flex items-center justify-center space-x-1">
                          <span>App installed</span>
                          <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                        </div>
                      </th>
                      <th className="p-4 pr-12 font-bold text-center w-1/4">
                        <span>Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {filteredTeams.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="p-12 text-center text-slate-500 font-medium">
                          No teams created yet. Click <span className="font-bold text-slate-800">"+ Add team"</span> above to create your first team!
                        </td>
                      </tr>
                    ) : (
                      filteredTeams.map((t) => (
                        <tr 
                          key={t.id} 
                          onClick={() => setSelectedTeam(t)}
                          className="hover:bg-slate-50 cursor-pointer transition-colors"
                        >
                          <td className="p-5 pl-12 font-semibold text-slate-900 text-center">{t.name}</td>
                          <td className="p-5 text-center text-slate-800 font-medium">{t.admin}</td>
                          <td className="p-5 text-center font-semibold text-slate-900">{t.installedRatio}</td>
                          <td className="p-5 pr-12 text-center">
                            {hasAdminAccess ? (
                              <button
                                onClick={(e) => handleDeleteTeam(t.id, t.name, e)}
                                className="inline-flex items-center space-x-1 text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all shadow-sm"
                                title="Delete Team"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete</span>
                              </button>
                            ) : (
                              <span className="text-[11px] font-semibold text-slate-400">Read-only</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : !hasAdminAccess ? (
          /* RESTRICTED ACCESS: Non-Admin trying to access User Management */
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-5 max-w-lg mx-auto my-12 shadow-sm">
            <div className="w-16 h-16 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-100 shadow-sm">
              <Shield className="w-8 h-8 text-rose-600" />
            </div>
            <div className="space-y-2">
              <h2 className="text-2xl font-bold text-slate-900 tracking-tight">System Admin Access Only</h2>
              <p className="text-xs text-slate-500 leading-relaxed max-w-sm mx-auto">
                User Management and credential provisioning are strictly restricted to System Administrators. Your current role is <span className="font-semibold text-slate-700 font-mono">[{userRole}]</span>.
              </p>
            </div>
            <div className="pt-2">
              <Link
                href="/counselors?view=teams"
                className="inline-flex items-center space-x-2 bg-[#242938] hover:bg-[#1a1e29] text-white font-semibold text-xs px-5 py-2.5 rounded-xl transition-all shadow-md"
              >
                <span>Return to Team Management</span>
              </Link>
            </div>
          </div>
        ) : (
          /* VIEW 2: USER MANAGEMENT (Matches User Screenshot) */
          <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h1 className="text-3xl font-bold text-slate-900 tracking-tight">User Management</h1>
                <p className="text-xs text-slate-500 mt-1">Admin Console • Provision, Update & Revoke User Accounts & Credentials</p>
              </div>

              <div className="flex items-center space-x-3 shrink-0">
                <button
                  onClick={() => setIsApkModalOpen(true)}
                  className="inline-flex items-center space-x-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-xs px-4 py-2.5 rounded-xl transition-all shadow-2xs cursor-pointer"
                  title="Manage APK Releases & Auto-Updates"
                >
                  <Smartphone className="w-4 h-4 text-rose-600" />
                  <span>APK Auto-Update</span>
                </button>

                <button
                  onClick={() => {
                    resetForm();
                    setIsCreateModalOpen(true);
                  }}
                  className="inline-flex items-center space-x-2 bg-[#242938] hover:bg-[#1a1e29] text-white font-semibold text-xs px-5 py-2.5 rounded-xl transition-all shadow-md cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create New User</span>
                </button>
              </div>
            </div>

            {/* Quick Status Filter Tabs */}
            <div className="flex flex-wrap items-center gap-2 pt-1 pb-1">
              <button
                onClick={() => {
                  setUserStatusFilter('All');
                  setUserRoleFilter('All');
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                  userStatusFilter === 'All' && userRoleFilter === 'All'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                All Profiles ({userCounts.total})
              </button>
              <button
                onClick={() => {
                  setUserStatusFilter('Active');
                  if (userRoleFilter === 'GUEST') setUserRoleFilter('All');
                }}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                  userStatusFilter === 'Active'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Active Counselors ({userCounts.active})</span>
              </button>
              <button
                onClick={() => {
                  setUserStatusFilter('Guest');
                  setUserRoleFilter('GUEST');
                }}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                  userStatusFilter === 'Guest' || userRoleFilter === 'GUEST'
                    ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                    : 'bg-purple-50 text-purple-800 border-purple-200 hover:bg-purple-100'
                }`}
                title="Profiles of resigned counselors - call logs preserved, excluded from daily email reports, login disabled"
              >
                <UserMinus className="w-3.5 h-3.5" />
                <span>Guest / Resigned Profiles ({userCounts.guest})</span>
              </button>
              <button
                onClick={() => {
                  setUserStatusFilter('Inactive');
                  if (userRoleFilter === 'GUEST') setUserRoleFilter('All');
                }}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                  userStatusFilter === 'Inactive'
                    ? 'bg-slate-700 text-white border-slate-700 shadow-xs'
                    : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                }`}
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Inactive ({userCounts.inactive})</span>
              </button>
            </div>

            {/* Bulk Selection Floating Action Bar */}
            {selectedCounselorIds.size > 0 && (
              <div className="bg-gradient-to-r from-purple-900 to-indigo-900 text-white p-3.5 px-6 rounded-2xl shadow-lg flex flex-wrap items-center justify-between gap-4 animate-in fade-in slide-in-from-top-2 duration-200 border border-purple-700/50">
                <div className="flex items-center space-x-3">
                  <span className="flex items-center justify-center bg-purple-500/40 text-purple-100 font-extrabold px-3 py-1 rounded-full text-xs border border-purple-400/40 shadow-xs">
                    {selectedCounselorIds.size} profile{selectedCounselorIds.size > 1 ? 's' : ''} selected
                  </span>
                  <span className="text-xs text-purple-200 font-medium">Bulk profile actions:</span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    onClick={handleBulkMarkGuest}
                    disabled={isBulkUpdating}
                    className="flex items-center space-x-1.5 bg-purple-600 hover:bg-purple-500 text-white font-bold px-3.5 py-2 rounded-xl transition-all shadow-md shadow-purple-600/30 cursor-pointer disabled:opacity-50"
                    title="Mark selected profiles as Guest (resigned) - preserves historical logs, disables login & excludes from daily reports"
                  >
                    <UserMinus className="w-4 h-4" />
                    <span>{isBulkUpdating ? 'Updating...' : 'Mark as Guest (Resigned)'}</span>
                  </button>

                  <button
                    onClick={handleBulkRestoreActive}
                    disabled={isBulkUpdating}
                    className="flex items-center space-x-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3.5 py-2 rounded-xl transition-all shadow-md shadow-emerald-600/30 cursor-pointer disabled:opacity-50"
                    title="Restore selected profiles as Active Counselors (re-enables login and daily reports)"
                  >
                    <UserCheck className="w-4 h-4" />
                    <span>Restore Active</span>
                  </button>

                  <button
                    onClick={handleBulkSetInactive}
                    disabled={isBulkUpdating}
                    className="flex items-center space-x-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold px-3 py-2 rounded-xl transition-all cursor-pointer disabled:opacity-50 border border-slate-700"
                    title="Set selected profiles to Inactive"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Set Inactive</span>
                  </button>

                  <button
                    onClick={() => setSelectedCounselorIds(new Set())}
                    className="text-xs text-purple-300 hover:text-white px-2.5 py-1.5 underline transition-colors cursor-pointer"
                  >
                    Clear selection
                  </button>
                </div>
              </div>
            )}

            {/* Filter and Search Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="flex items-center space-x-4 text-xs font-semibold text-slate-700">
                <div className="relative">
                  <select
                    value={userRoleFilter}
                    onChange={(e) => setUserRoleFilter(e.target.value)}
                    className="appearance-none bg-white border border-slate-200 text-slate-800 text-xs font-medium rounded-lg px-4 py-2.5 pr-8 shadow-xs focus:outline-none cursor-pointer"
                  >
                    <option value="All">All Roles</option>
                    <option value="SALES">Sales</option>
                    <option value="ADMIN">Admin</option>
                    <option value="HEAD_OF_SALES">Head of Sales</option>
                    <option value="MANAGER">Sales Manager</option>
                    <option value="GUEST">Guest (Resigned)</option>
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-3 pointer-events-none" />
                </div>

                <div className="relative">
                  <select
                    value={userStatusFilter}
                    onChange={(e) => setUserStatusFilter(e.target.value)}
                    className="appearance-none bg-white border border-slate-200 text-slate-800 text-xs font-medium rounded-lg px-4 py-2.5 pr-8 shadow-xs focus:outline-none cursor-pointer"
                  >
                    <option value="All">All Statuses</option>
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                    <option value="Guest">Guest (Resigned)</option>
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-3 pointer-events-none" />
                </div>
              </div>

              <div className="flex items-center space-x-3">
                <div className="relative w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search name or email..."
                    value={userSearchQuery}
                    onChange={(e) => setUserSearchQuery(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-lg pl-9 pr-4 py-2 text-xs font-medium text-slate-800 placeholder-slate-400 shadow-xs focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>

                <button
                  onClick={fetchCounselors}
                  className="flex items-center space-x-1.5 bg-white hover:bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 px-3 py-2 rounded-lg transition-all shadow-xs cursor-pointer"
                  title="Refresh Directory"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-rose-500' : 'text-slate-500'}`} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            {/* Counselors Table (Pixel-perfect matching screenshot) */}
            <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-white border-b border-slate-100">
                    <tr>
                      <th className="py-4 pl-6 pr-2 w-10 text-center">
                        <input
                          type="checkbox"
                          checked={filteredCounselors.length > 0 && filteredCounselors.every((c) => selectedCounselorIds.has(getCounselorId(c)))}
                          onChange={handleToggleSelectAll}
                          className="w-4 h-4 rounded border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                          title="Select or deselect all visible profiles"
                        />
                      </th>
                      <th className="py-4 pl-4 font-semibold text-slate-500 uppercase text-xs tracking-wider w-[20%]">
                        NAME
                      </th>
                      <th className="py-4 px-4 font-semibold text-slate-500 uppercase text-xs tracking-wider w-[22%]">
                        EMAIL
                      </th>
                      <th className="py-4 px-4 font-semibold text-slate-500 uppercase text-xs tracking-wider w-[12%]">
                        ROLE
                      </th>
                      <th className="py-4 px-4 font-semibold text-slate-500 uppercase text-xs tracking-wider w-[11%]">
                        STATUS
                      </th>
                      <th className="py-4 px-4 font-semibold text-slate-500 uppercase text-xs tracking-wider w-[15%]">
                        APP VERSION
                      </th>
                      <th className="py-4 px-4 font-semibold text-slate-500 uppercase text-xs tracking-wider w-[11%]">
                        CREATED AT
                      </th>
                      <th className="py-4 pr-8 font-semibold text-slate-500 uppercase text-xs tracking-wider text-right w-[9%]">
                        ACTIONS
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {filteredCounselors.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="p-12 text-center text-slate-500 font-medium">
                          {loading ? 'Loading user directory...' : 'No users match the selected criteria.'}
                        </td>
                      </tr>
                    ) : (
                      filteredCounselors.map((c) => {
                        const targetId = getCounselorId(c);
                        const isSelected = selectedCounselorIds.has(targetId);
                        const fullName = `${c.firstName || ''} ${c.lastName || ''}`.trim() || c.name || c.email?.split('@')[0] || 'User';
                        const roleUpper = (c.role || '').toUpperCase();
                        const isGuestUser = Boolean(c.isGuest || roleUpper === 'GUEST');
                        const isRoleAdmin = roleUpper === 'ADMIN' || roleUpper === 'COMPANY_ADMIN';
                        const isRoleSales = roleUpper === 'SALES' || roleUpper === 'COUNSELOR' || roleUpper === 'AGENT' || roleUpper === 'SALES_AGENT';
                        const isRoleManager = roleUpper === 'MANAGER' || roleUpper === 'SALES_MANAGER' || roleUpper === 'TEAM_LEAD';

                        return (
                          <tr
                            key={c._id || c.email || c.id}
                            className={`transition-colors ${
                              isSelected
                                ? 'bg-purple-50/70 border-l-4 border-purple-500'
                                : 'hover:bg-slate-50/50'
                            }`}
                          >
                            {/* SELECTION CHECKBOX */}
                            <td className="py-5 pl-6 pr-2 w-10 text-center" onClick={(e) => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => handleToggleSelectOne(targetId)}
                                className="w-4 h-4 rounded border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                              />
                            </td>

                            {/* NAME */}
                            <td className="py-5 pl-4 font-bold text-slate-900 text-sm whitespace-nowrap">
                              <div className="flex items-center space-x-2">
                                <span>{fullName}</span>
                                {isGuestUser && (
                                  <span className="text-[10px] bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded font-extrabold uppercase">
                                    Resigned
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* EMAIL */}
                            <td className="py-5 px-4 text-slate-500 text-sm whitespace-nowrap">
                              {c.email}
                            </td>

                            {/* ROLE */}
                            <td className="py-5 px-4 whitespace-nowrap">
                              {isGuestUser ? (
                                <span className="inline-flex items-center justify-center bg-purple-50 text-purple-700 border border-purple-200 px-3 py-0.5 rounded text-xs font-bold uppercase tracking-wide">
                                  GUEST
                                </span>
                              ) : isRoleAdmin ? (
                                <span className="inline-flex items-center justify-center bg-[#e0f2fe]/70 text-[#0284c7] border border-[#bae6fd] px-3 py-0.5 rounded text-xs font-bold uppercase tracking-wide">
                                  ADMIN
                                </span>
                              ) : isRoleSales ? (
                                <span className="inline-flex items-center justify-center bg-[#fff7ed] text-[#ea580c] border border-[#fed7aa] px-3 py-0.5 rounded text-xs font-bold uppercase tracking-wide">
                                  SALES
                                </span>
                              ) : roleUpper === 'HEAD_OF_SALES' ? (
                                <span className="inline-flex items-center justify-center bg-[#f0fdfa] text-[#0f766e] border border-[#99f6e4] px-3 py-0.5 rounded text-xs font-bold uppercase tracking-wide">
                                  HEAD OF SALES
                                </span>
                              ) : isRoleManager ? (
                                <span className="inline-flex items-center justify-center bg-[#faf5ff] text-[#9333ea] border border-[#e9d5ff] px-3 py-0.5 rounded text-xs font-bold uppercase tracking-wide">
                                  SALES MANAGER
                                </span>
                              ) : (
                                <span className="inline-flex items-center justify-center bg-slate-100 text-slate-700 border border-slate-200 px-3 py-0.5 rounded text-xs font-bold uppercase tracking-wide">
                                  {c.role}
                                </span>
                              )}
                              {c.reportsTo && (() => {
                                const ids = (Array.isArray(c.reportsTo) ? c.reportsTo : [c.reportsTo]).map(String);
                                const managers = counselors.filter((m) => ids.includes(getCounselorId(m)));
                                return managers.length > 0 ? (
                                  <div className="mt-1 text-[11px] text-slate-500" title="Reports to">
                                    ↳ {managers.map(getCounselorDisplayName).join(', ')}
                                  </div>
                                ) : null;
                              })()}
                            </td>

                            {/* STATUS */}
                            <td className="py-5 px-4 whitespace-nowrap">
                              {isGuestUser ? (
                                <span
                                  className="inline-flex items-center space-x-1.5 px-3.5 py-1 rounded-lg border border-purple-200 bg-purple-50 text-purple-700 text-xs font-bold shadow-2xs"
                                  title={c.resignedAt ? `Resigned on ${new Date(c.resignedAt).toLocaleDateString()} (Data preserved, login disabled)` : 'Guest user (Data preserved, login disabled)'}
                                >
                                  <UserMinus className="w-4 h-4 stroke-[2.2]" />
                                  <span>Guest (Resigned)</span>
                                </span>
                              ) : isRoleAdmin ? (
                                <span className="text-slate-300 font-medium text-sm select-none pl-1">—</span>
                              ) : c.isActive !== false ? (
                                <span className="inline-flex items-center space-x-1.5 px-3.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50/50 text-emerald-600 text-xs font-bold shadow-2xs">
                                  <CheckCircle2 className="w-4 h-4 stroke-[2.2]" />
                                  <span>Active</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center space-x-1.5 px-3.5 py-1 rounded-lg border border-slate-300/80 bg-slate-100 text-slate-500 text-xs font-bold shadow-2xs">
                                  <XCircle className="w-4 h-4 stroke-[2.2]" />
                                  <span>Inactive</span>
                                </span>
                              )}
                            </td>

                            {/* APP VERSION */}
                            <td className="py-5 px-4 whitespace-nowrap">
                              {c.appVersion ? (
                                <div className="flex flex-col space-y-1">
                                  <div className="flex items-center space-x-1.5">
                                    <span
                                      className={`inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                                        c.isAppOutdated
                                          ? 'bg-amber-50 text-amber-800 border-amber-300'
                                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      }`}
                                      title={c.isAppOutdated ? `Outdated! Installed: ${c.appVersion}, Latest: ${c.latestAppVersion || 'Newer'}` : `Up to date: ${c.appVersion}`}
                                    >
                                      <span className={`w-1.5 h-1.5 rounded-full ${c.isAppOutdated ? 'bg-amber-500' : 'bg-emerald-500 animate-pulse'}`}></span>
                                      <span>{c.appVersion}</span>
                                      {c.isAppOutdated && (
                                        <span className="text-[9px] bg-amber-200 text-amber-900 px-1 py-0.2 rounded font-extrabold uppercase">
                                          Outdated
                                        </span>
                                      )}
                                    </span>
                                  </div>
                                  {c.deviceModel && (
                                    <span className="text-[11px] text-slate-400 font-medium truncate max-w-[140px]" title={c.deviceModel}>
                                      📱 {c.deviceModel}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium text-slate-400 bg-slate-100">
                                  Not Installed
                                </span>
                              )}
                            </td>

                            {/* ACCOUNT CREATED DATE */}
                            <td className="py-5 px-4 whitespace-nowrap">
                              <div className="flex flex-col">
                                <span className="text-xs font-semibold text-slate-800">
                                  {c.createdAt
                                    ? new Date(c.createdAt).toLocaleDateString('en-US', {
                                        month: 'short',
                                        day: '2-digit',
                                        year: 'numeric',
                                      })
                                    : 'Aug 10, 2026'}
                                </span>
                                <span className="text-[11px] text-slate-400 font-mono">
                                  {c.createdAt
                                    ? new Date(c.createdAt).toLocaleTimeString('en-US', {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                        hour12: true,
                                      })
                                    : '06:06 PM'}
                                </span>
                              </div>
                            </td>

                            {/* ACTIONS */}
                            <td className="py-5 pr-8 text-right whitespace-nowrap">
                              {hasAdminAccess ? (
                                <div className="flex items-center justify-end space-x-3">
                                  {/* Quick Toggle Guest Status (Resigned vs Active) */}
                                  {isGuestUser ? (
                                    <button
                                      onClick={() => handleToggleGuest(c)}
                                      title="Restore Active Counselor (Re-enable login & daily reports)"
                                      className="text-purple-600 hover:text-purple-800 transition-colors p-1.5 rounded-md hover:bg-purple-100 cursor-pointer"
                                    >
                                      <UserCheck className="w-4 h-4 stroke-[2]" />
                                    </button>
                                  ) : !isRoleAdmin ? (
                                    <button
                                      onClick={() => handleToggleGuest(c)}
                                      title="Mark as Guest (Resigned - Preserves all call logs & recordings)"
                                      className="text-slate-400 hover:text-purple-600 transition-colors p-1.5 rounded-md hover:bg-purple-50 cursor-pointer"
                                    >
                                      <UserMinus className="w-4 h-4 stroke-[1.75]" />
                                    </button>
                                  ) : null}

                                  <button
                                    onClick={() => openEditModal(c)}
                                    title="Edit User"
                                    className="text-slate-400 hover:text-slate-700 transition-colors p-1.5 rounded-md hover:bg-slate-100 cursor-pointer"
                                  >
                                    <Pencil className="w-4 h-4 stroke-[1.75]" />
                                  </button>
                                  <button
                                    onClick={() => openChangePasswordModal(c)}
                                    title="Change Password"
                                    className="text-slate-400 hover:text-slate-700 transition-colors p-1.5 rounded-md hover:bg-slate-100 cursor-pointer"
                                  >
                                    <Shield className="w-4 h-4 stroke-[1.75]" />
                                  </button>
                                  {c.welcomeEmailPending && !isGuestUser && c.isActive !== false && (
                                    <button
                                      type="button"
                                      onClick={() => handleResendWelcomeEmail(c)}
                                      disabled={resendingWelcomeEmail}
                                      title="Resend welcome email"
                                      aria-label="Resend welcome email"
                                      className="text-slate-400 hover:text-slate-700 transition-colors p-1.5 rounded-md hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                                    >
                                      <Mail className="w-4 h-4 stroke-[1.75]" />
                                    </button>
                                  )}
                                  <button
                                    onClick={() => handleDeleteCounselor(c)}
                                    title="Delete User"
                                    className="text-slate-400 hover:text-rose-600 transition-colors p-1.5 rounded-md hover:bg-rose-50 cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4 stroke-[1.75]" />
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[11px] font-semibold text-slate-400">Read-only</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* SLIDE-OVER DRAWER: Team Details */}
        {selectedTeam && (
          <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex justify-end">
            <div className="bg-white w-full max-w-lg h-full p-8 shadow-2xl overflow-y-auto flex flex-col justify-between animate-in slide-in-from-right duration-300">
              <div className="space-y-6">
                {/* Header */}
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">{selectedTeam.name}</h2>
                    <p className="text-xs text-slate-400">Admin: {selectedTeam.admin}</p>
                  </div>
                  <div className="flex items-center space-x-2">
                    <button
                      onClick={() => handleDeleteTeam(selectedTeam.id, selectedTeam.name)}
                      className="flex items-center space-x-1 text-rose-600 hover:bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer"
                      title="Delete Team"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Team</span>
                    </button>
                    <button onClick={() => setSelectedTeam(null)} className="text-slate-400 hover:text-slate-900 p-1 cursor-pointer">
                      <X className="w-6 h-6" />
                    </button>
                  </div>
                </div>

                {/* Tabs */}
                <div className="flex items-center justify-end space-x-6 border-b border-slate-100 pb-2 text-sm">
                  <button
                    onClick={() => setActiveDrawerTab('current')}
                    className={`font-bold pb-2 border-b-2 transition-all cursor-pointer ${
                      activeDrawerTab === 'current'
                        ? 'text-slate-900 border-[#ff5c75]'
                        : 'text-slate-400 border-transparent hover:text-slate-700'
                    }`}
                  >
                    Current user
                  </button>
                  <button
                    onClick={() => setActiveDrawerTab('invited')}
                    className={`font-bold pb-2 border-b-2 transition-all cursor-pointer ${
                      activeDrawerTab === 'invited'
                        ? 'text-slate-900 border-[#ff5c75]'
                        : 'text-slate-400 border-transparent hover:text-slate-700'
                    }`}
                  >
                    Invited users
                  </button>
                </div>

                {/* Team Members List Section */}
                <div className="space-y-2">
                  <div className="flex items-center space-x-1.5 text-sm font-bold text-slate-900">
                    <span>Team members</span>
                    <Info className="w-4 h-4 text-slate-400" />
                  </div>

                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-64 overflow-y-auto">
                    {selectedTeam.members && selectedTeam.members.length > 0 ? (
                      selectedTeam.members.map((member: string, idx: number) => (
                        <div key={idx} className="flex items-center justify-between p-3.5 text-sm text-slate-800 font-medium hover:bg-slate-50 transition-colors">
                          <div className="flex items-center space-x-2">
                            <div className="w-6 h-6 rounded-full bg-rose-100 text-rose-600 font-bold text-xs flex items-center justify-center">
                              {member.charAt(0)}
                            </div>
                            <span>{member}</span>
                          </div>
                          {hasAdminAccess && (
                            <button 
                              onClick={() => handleRemoveMemberFromTeam(member)}
                              className="text-rose-400 hover:text-rose-600 font-bold p-1 rounded-full hover:bg-rose-50 cursor-pointer"
                              title="Remove member"
                            >
                              <X className="w-4 h-4 text-rose-400" />
                            </button>
                          )}
                        </div>
                      ))
                    ) : (
                      <div className="p-4 text-xs text-slate-400 text-center">No members in this team yet.</div>
                    )}
                  </div>
                </div>

                {/* Team Admins Section */}
                <div className="space-y-2 pt-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-1.5 text-sm font-bold text-slate-900">
                      <span>Team admins</span>
                      <Info className="w-4 h-4 text-slate-400" />
                    </div>

                    {hasAdminAccess && !isAddingAdminInDrawer && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAdminToAdd(teamLeadsOptions[0] || '');
                          setIsAddingAdminInDrawer(true);
                        }}
                        className="text-xs font-bold text-rose-600 hover:text-rose-700 flex items-center space-x-1 hover:underline cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add / Change Admin</span>
                      </button>
                    )}
                  </div>

                  {/* Inline Add Admin Form */}
                  {isAddingAdminInDrawer && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 animate-in fade-in duration-150">
                      <label className="block text-xs font-bold text-slate-700">Select Counselor / Lead to Assign</label>
                      <div className="flex items-center space-x-2">
                        <select
                          value={selectedAdminToAdd}
                          onChange={(e) => setSelectedAdminToAdd(e.target.value)}
                          className="flex-1 bg-white border border-slate-300 text-slate-900 text-xs font-medium rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                        >
                          {teamLeadsOptions.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleAddAdminToTeam(selectedAdminToAdd)}
                          className="bg-slate-900 hover:bg-black text-white px-3.5 py-2 rounded-lg text-xs font-bold shadow-xs cursor-pointer"
                        >
                          Assign
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsAddingAdminInDrawer(false)}
                          className="text-slate-400 hover:text-slate-600 px-2 py-2 text-xs font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-52 overflow-y-auto">
                    {selectedTeam.admins && selectedTeam.admins.length > 0 ? (
                      selectedTeam.admins.map((admin: string, idx: number) => {
                        const isPrimary = selectedTeam.admin === admin || (idx === 0 && !selectedTeam.admin);
                        return (
                          <div key={idx} className="flex items-center justify-between p-3.5 text-sm text-slate-800 font-medium hover:bg-slate-50 transition-colors">
                            <div className="flex items-center space-x-2">
                              <div className="w-6 h-6 rounded-full bg-amber-100 text-amber-700 font-bold text-xs flex items-center justify-center">
                                {admin.charAt(0)}
                              </div>
                              <span className="font-semibold text-slate-900">{admin}</span>
                              {isPrimary ? (
                                <span className="bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold px-2 py-0.5 rounded-md">
                                  Primary Lead
                                </span>
                              ) : (
                                hasAdminAccess && (
                                  <button
                                    type="button"
                                    onClick={() => handleSetPrimaryAdmin(admin)}
                                    className="text-[10px] text-slate-400 hover:text-slate-700 hover:underline cursor-pointer"
                                  >
                                    (Set as Primary)
                                  </button>
                                )
                              )}
                            </div>
                            {hasAdminAccess && (
                              <button 
                                onClick={() => handleRemoveAdminFromTeam(admin)}
                                className="text-rose-400 hover:text-rose-600 font-bold p-1 rounded-full hover:bg-rose-50 cursor-pointer"
                                title="Remove admin"
                              >
                                <X className="w-4 h-4 text-rose-400" />
                              </button>
                            )}
                          </div>
                        );
                      })
                    ) : (
                      <div className="p-4 text-xs text-slate-400 text-center">
                        No team admin assigned. Click &quot;Add / Change Admin&quot; above.
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Bottom Action Button: Add users */}
              <div className="pt-6">
                {hasAdminAccess ? (
                  <button
                    onClick={handleOpenAddCounselorsModal}
                    className="w-full bg-[#ff5c75] hover:bg-[#ef4c65] text-white font-bold text-sm py-3.5 rounded-xl shadow-md transition-all text-center cursor-pointer"
                  >
                    Add users
                  </button>
                ) : (
                  <div className="w-full bg-slate-100 border border-slate-200 text-slate-500 font-semibold text-xs py-3 rounded-xl text-center">
                    Read-only mode • Only System Admin can add or remove team members
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Modal 1: Add Team Modal */}
        {isAddTeamModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 space-y-6 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Add New Team</h3>
                  <p className="text-xs text-slate-500">Create a regional counselor team</p>
                </div>
                <button onClick={() => setIsAddTeamModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleCreateTeam} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Team Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Dehradun Team"
                    value={newTeamName}
                    onChange={(e) => setNewTeamName(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Team Admin / Sales Manager</label>
                  <select
                    value={newTeamAdmin}
                    onChange={(e) => setNewTeamAdmin(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 text-slate-900 text-xs font-medium rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer shadow-xs"
                  >
                    {teamLeadsOptions.map((tl) => (
                      <option key={tl} value={tl}>
                        {tl}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Counselor Multi-Select Checklist */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Select Counselors / Members</label>
                  <div className="relative mb-2">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      placeholder="Search counselors..."
                      value={counselorSearchInModal}
                      onChange={(e) => setCounselorSearchInModal(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-rose-500/20"
                    />
                  </div>
                  <div className="border border-slate-200 rounded-lg p-2 max-h-36 overflow-y-auto space-y-1 bg-slate-50/50">
                    {getAvailableCounselorObjects().length === 0 ? (
                      <div className="p-3 text-center space-y-1">
                        <p className="text-xs text-slate-500 font-medium">No registered counselors found.</p>
                        {hasAdminAccess ? (
                          <p className="text-[11px] text-slate-400">Go to User Management tab to provision Counselor IDs first.</p>
                        ) : (
                          <p className="text-[11px] text-slate-400">Please contact your System Admin to provision Counselor IDs.</p>
                        )}
                      </div>
                    ) : (
                      getAvailableCounselorObjects()
                        .filter((c) => c.name.toLowerCase().includes(counselorSearchInModal.toLowerCase()) || c.email.toLowerCase().includes(counselorSearchInModal.toLowerCase()))
                        .map((c) => {
                          const isSelected = newTeamSelectedMembers.includes(c.name);
                          return (
                            <label
                              key={c.name}
                              className={`flex items-center justify-between p-2 rounded-md cursor-pointer text-xs transition-colors ${
                                isSelected ? 'bg-rose-50 text-rose-700 font-semibold border border-rose-200/60' : 'hover:bg-slate-100 text-slate-700'
                              }`}
                            >
                              <div className="flex items-center space-x-2">
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => {
                                    if (isSelected) {
                                      setNewTeamSelectedMembers(newTeamSelectedMembers.filter((m) => m !== c.name));
                                    } else {
                                      setNewTeamSelectedMembers([...newTeamSelectedMembers, c.name]);
                                    }
                                  }}
                                  className="rounded text-rose-600 focus:ring-rose-500 w-3.5 h-3.5 accent-rose-500 cursor-pointer"
                                />
                                <span>{c.name}</span>
                              </div>
                              <span className="text-[10px] text-slate-400 font-mono">{c.email}</span>
                            </label>
                          );
                        })
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 font-medium">{newTeamSelectedMembers.length} counselor(s) selected</p>
                </div>

                <div className="pt-2 flex items-center justify-end space-x-3">
                  <button
                    type="button"
                    onClick={() => setIsAddTeamModalOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="bg-[#242938] hover:bg-[#1a1e29] text-white text-xs font-bold px-5 py-2 rounded-xl transition-all shadow-md cursor-pointer"
                  >
                    Create Team
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal 1.5: Add Counselors to Team Modal (From Drawer) */}
        {isAddCounselorModalOpen && selectedTeam && (
          <div className="fixed inset-0 z-[60] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 space-y-5 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Add Counselors to {selectedTeam.name}</h3>
                  <p className="text-xs text-slate-500">Select counselors to assign to this team</p>
                </div>
                <button onClick={() => setIsAddCounselorModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search counselors by name or email..."
                  value={addCounselorSearchQuery}
                  onChange={(e) => setAddCounselorSearchQuery(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-9 pr-4 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                />
              </div>

              {(() => {
                const availableToAdd = getAvailableCounselorObjects().filter(
                  (c) => !selectedTeam.members.includes(c.name)
                );
                const filteredAvailable = availableToAdd.filter(
                  (c) => c.name.toLowerCase().includes(addCounselorSearchQuery.toLowerCase()) || c.email.toLowerCase().includes(addCounselorSearchQuery.toLowerCase())
                );
                return (
                  <>
                    <div className="flex items-center justify-between text-xs text-slate-600 px-1">
                      <span>Available Counselors ({availableToAdd.length})</span>
                      <div className="space-x-2">
                        <button
                          type="button"
                          onClick={() => setSelectedCounselorsToAdd(availableToAdd.map((c) => c.name))}
                          className="text-rose-600 hover:underline font-semibold cursor-pointer"
                        >
                          Select All
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedCounselorsToAdd([])}
                          className="text-slate-400 hover:underline cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    <div className="border border-slate-200 rounded-xl p-2 max-h-56 overflow-y-auto space-y-1.5 bg-slate-50/30">
                      {availableToAdd.length === 0 ? (
                        <p className="text-xs text-slate-400 text-center py-6">All available counselors are already added to this team!</p>
                      ) : (
                        filteredAvailable.map((c) => {
                          const isChecked = selectedCounselorsToAdd.includes(c.name);
                          return (
                            <label
                              key={c.name}
                              className={`flex items-center justify-between p-2.5 rounded-lg cursor-pointer text-xs transition-all ${
                                isChecked ? 'bg-rose-50 text-rose-700 font-semibold border border-rose-200' : 'hover:bg-slate-100 text-slate-700 border border-transparent'
                              }`}
                            >
                              <div className="flex items-center space-x-2.5">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => {
                                    if (isChecked) {
                                      setSelectedCounselorsToAdd(selectedCounselorsToAdd.filter((n) => n !== c.name));
                                    } else {
                                      setSelectedCounselorsToAdd([...selectedCounselorsToAdd, c.name]);
                                    }
                                  }}
                                  className="rounded text-rose-600 focus:ring-rose-500 w-4 h-4 accent-rose-500 cursor-pointer"
                                />
                                <div>
                                  <p className="font-bold">{c.name}</p>
                                  <p className="text-[10px] text-slate-400">{c.email}</p>
                                </div>
                              </div>
                              <span className="text-[10px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full font-medium">{c.role}</span>
                            </label>
                          );
                        })
                      )}
                    </div>

                    <div className="pt-2 flex items-center justify-end space-x-3 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setIsAddCounselorModalOpen(false)}
                        className="px-4 py-2 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={selectedCounselorsToAdd.length === 0}
                        onClick={handleConfirmAddCounselorsToTeam}
                        className="bg-rose-500 hover:bg-rose-600 disabled:opacity-50 text-white text-xs font-bold px-5 py-2 rounded-xl transition-all shadow-md shadow-rose-500/20 cursor-pointer"
                      >
                        Add {selectedCounselorsToAdd.length} Counselor(s)
                      </button>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        )}

        {/* Modal 2: Create User Modal */}
        {isCreateModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 space-y-5 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Create New User</h3>
                  <p className="text-xs text-slate-500">Provision credentials and system access</p>
                </div>
                <button onClick={() => setIsCreateModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleCreateCounselor} className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">First Name</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Lekshmi"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Last Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Raj"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Work Email</label>
                  <input
                    type="email"
                    required
                    placeholder="e.g. lekshmi.raj@academically.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>

                <div>
                  <label htmlFor="create-counselor-phone" className="block text-xs font-bold text-slate-700 mb-1">Counselor Number</label>
                  <input
                    id="create-counselor-phone"
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Assigned Role</label>
                    <select
                      value={role}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRole(val);
                        if (val === 'GUEST') {
                          setIsActiveStatus(false);
                        }
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                    >
                      <option value="ADMIN">Admin (L2) – sees own branch, view only</option>
                      <option value="HEAD_OF_SALES">Head of Sales (L3) – sees own branch, view only</option>
                      <option value="MANAGER">Sales Manager (L4) – sees own team, view only</option>
                      <option value="SALES">Counselor (L5) – sees own calls</option>
                      <option value="GUEST">Guest (Resigned)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Account Status</label>
                    <select
                      value={role === 'GUEST' ? 'GUEST' : isActiveStatus ? 'ACTIVE' : 'INACTIVE'}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'GUEST') {
                          setRole('GUEST');
                          setIsActiveStatus(false);
                        } else {
                          if (role === 'GUEST') setRole('SALES');
                          setIsActiveStatus(val === 'ACTIVE');
                        }
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                    >
                      <option value="ACTIVE">Active</option>
                      <option value="INACTIVE">Inactive</option>
                      <option value="GUEST">Guest (Resigned - Preserves Data)</option>
                    </select>
                  </div>
                </div>

                {role === 'GUEST' && (
                  <div className="bg-purple-50 border border-purple-200 text-purple-900 p-3 rounded-xl text-xs space-y-1">
                    <div className="flex items-center space-x-1.5 font-bold text-purple-800">
                      <UserMinus className="w-4 h-4 text-purple-600" />
                      <span>Guest Profile (Resigned Employee)</span>
                    </div>
                    <p className="text-[11px] text-purple-700 leading-relaxed">
                      • All historical call logs and S3 recordings remain safely preserved.<br />
                      • Account login credentials cannot be used to log in.<br />
                      • User data will be excluded from future daily email reports.
                    </p>
                  </div>
                )}

                <div>
                  <label htmlFor="create-user-password" className="block text-xs font-bold text-slate-700 mb-1">Initial Password (Optional)</label>
                  <input
                    id="create-user-password"
                    type="password"
                    autoComplete="new-password"
                    placeholder="Leave blank to let the user set it by email"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>

                <div className="pt-2 flex items-center justify-end space-x-3">
                  <button
                    type="button"
                    onClick={() => setIsCreateModalOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="bg-[#242938] hover:bg-[#1a1e29] text-white text-xs font-bold px-5 py-2 rounded-xl transition-all shadow-md cursor-pointer"
                  >
                    {submitting ? 'Creating...' : 'Create User'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal 3: Edit User Modal */}
        {editingCounselor && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 space-y-5 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">Update User Profile & Role</h3>
                  <p className="text-xs text-slate-500">
                    Modify role permissions, account status, or credentials
                    {editingCounselor?.createdAt && (
                      <span className="block mt-0.5 text-slate-400 font-mono text-[11px]">
                        Account created on {new Date(editingCounselor.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} at {new Date(editingCounselor.createdAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })}
                      </span>
                    )}
                  </p>
                </div>
                <button onClick={() => setEditingCounselor(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleUpdateCounselor} className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">First Name</label>
                    <input
                      type="text"
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Last Name</label>
                    <input
                      type="text"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Work Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>

                <div>
                  <label htmlFor="edit-counselor-phone" className="block text-xs font-bold text-slate-700 mb-1">Counselor Number</label>
                  <input
                    id="edit-counselor-phone"
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Assigned Role</label>
                    <select
                      value={role}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRole(val);
                        if (val === 'GUEST') {
                          setIsActiveStatus(false);
                        }
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                    >
                      <option value="ADMIN">Admin (L2) – sees own branch, view only</option>
                      <option value="HEAD_OF_SALES">Head of Sales (L3) – sees own branch, view only</option>
                      <option value="MANAGER">Sales Manager (L4) – sees own team, view only</option>
                      <option value="SALES">Counselor (L5) – sees own calls</option>
                      <option value="GUEST">Guest (Resigned)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Account Status</label>
                    <select
                      value={role === 'GUEST' ? 'GUEST' : isActiveStatus ? 'ACTIVE' : 'INACTIVE'}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'GUEST') {
                          setRole('GUEST');
                          setIsActiveStatus(false);
                        } else {
                          if (role === 'GUEST') setRole('SALES');
                          setIsActiveStatus(val === 'ACTIVE');
                        }
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                    >
                      <option value="ACTIVE">Active</option>
                      <option value="INACTIVE">Inactive</option>
                      <option value="GUEST">Guest (Resigned - Preserves Data)</option>
                    </select>
                  </div>
                </div>

                {role === 'GUEST' && (
                  <div className="bg-purple-50 border border-purple-200 text-purple-900 p-3 rounded-xl text-xs space-y-1">
                    <div className="flex items-center space-x-1.5 font-bold text-purple-800">
                      <UserMinus className="w-4 h-4 text-purple-600" />
                      <span>Guest Profile (Resigned Employee)</span>
                    </div>
                    <p className="text-[11px] text-purple-700 leading-relaxed">
                      • All historical call logs and S3 recordings remain safely preserved.<br />
                      • Account login credentials cannot be used to log in.<br />
                      • User data will be excluded from future daily email reports.
                    </p>
                  </div>
                )}

                {/* Optional Change Password in Edit Modal */}
                <div className="pt-1 border-t border-slate-100">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">Change Password (Optional)</label>
                    <span className="text-[10px] text-slate-400">Leave blank to keep current</span>
                  </div>
                  <div className="relative">
                    <input
                      type={showEditPassword ? 'text' : 'password'}
                      placeholder="Enter new password (optional)"
                      value={editNewPassword}
                      onChange={(e) => setEditNewPassword(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 pr-10 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEditPassword(!showEditPassword)}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 focus:outline-none cursor-pointer"
                    >
                      {showEditPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-end space-x-3">
                  <button
                    type="button"
                    onClick={() => setEditingCounselor(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-5 py-2 rounded-xl transition-all shadow-md cursor-pointer"
                  >
                    {submitting ? 'Saving Changes...' : 'Update Role & Profile'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal 4: Dedicated Change Password Modal */}
        {passwordCounselor && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 space-y-5 shadow-2xl">
              {/* Modal Header */}
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shadow-2xs">
                    <Shield className="w-5 h-5 text-amber-600" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-slate-900">Change Password</h3>
                    <p className="text-xs text-slate-500">Update login credentials for user</p>
                  </div>
                </div>
                <button 
                  onClick={() => setPasswordCounselor(null)} 
                  className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Target User Info Card */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <div className="w-9 h-9 rounded-full bg-slate-200 text-slate-700 font-bold text-xs flex items-center justify-center">
                    {(passwordCounselor.firstName || passwordCounselor.email || 'U').charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      {passwordCounselor.firstName || ''} {passwordCounselor.lastName || ''}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500">{passwordCounselor.email}</p>
                  </div>
                </div>
                <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded text-[10px] font-bold">
                  {passwordCounselor.role || 'SALES'}
                </span>
              </div>

              <form onSubmit={handleChangePassword} className="space-y-4">
                {/* New Password Field */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">New Password</label>
                    <button
                      type="button"
                      onClick={() => setNewPassword('Academically@01')}
                      className="text-[11px] text-amber-700 hover:text-amber-800 font-semibold hover:underline cursor-pointer"
                    >
                      Use Default (Academically@01)
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      placeholder="Enter new password (min 6 characters)"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 pr-10 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 focus:outline-none cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Confirm Password Field */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Confirm New Password</label>
                  <div className="relative">
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      placeholder="Re-enter new password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 pr-10 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 focus:outline-none cursor-pointer"
                    >
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {confirmPassword && newPassword && (
                    <div className="mt-1.5 flex items-center space-x-1 text-[11px]">
                      {newPassword === confirmPassword ? (
                        <span className="text-emerald-600 font-semibold flex items-center space-x-1">
                          <Check className="w-3.5 h-3.5" />
                          <span>Passwords match</span>
                        </span>
                      ) : (
                        <span className="text-rose-500 font-semibold flex items-center space-x-1">
                          <X className="w-3.5 h-3.5" />
                          <span>Passwords do not match</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Helper Info Notice */}
                <div className="bg-amber-50/70 border border-amber-200/70 rounded-xl p-3 text-[11px] text-amber-900 space-y-1">
                  <div className="flex items-center space-x-1.5 font-bold">
                    <Lock className="w-3.5 h-3.5 text-amber-700" />
                    <span>Instant Sync</span>
                  </div>
                  <p className="text-amber-800/90 leading-relaxed">
                    The user will immediately be able to log in to the RecordHub mobile Android APK and Web Dashboard using this new password.
                  </p>
                </div>

                {/* Modal Actions */}
                <div className="pt-2 flex items-center justify-end space-x-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setPasswordCounselor(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || (newPassword.length < 6) || (confirmPassword.length > 0 && newPassword !== confirmPassword)}
                    className="bg-[#242938] hover:bg-[#1a1e29] disabled:opacity-50 text-white text-xs font-bold px-5 py-2 rounded-xl transition-all shadow-md flex items-center space-x-1.5 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>{submitting ? 'Updating...' : 'Update Password'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* APK Release & Auto-Update Manager Modal */}
        <ApkReleaseManagerModal
          isOpen={isApkModalOpen}
          onClose={() => setIsApkModalOpen(false)}
          onReleaseUpdated={fetchCounselors}
        />
      </main>
    </div>
  );
}

export default function CounselorsAndTeamsPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen bg-[#f8fafc] text-slate-900 font-sans"><main className="flex-1 p-8">Loading teams...</main></div>}>
      <CounselorsAndTeamsInner />
    </Suspense>
  );
}
