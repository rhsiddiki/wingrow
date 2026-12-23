'use client';

import { useState, useEffect, FormEvent } from 'react';
import Link from 'next/link';
import { useAuth, isAdmin, isHod } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import { useTableSort, useMultiTableSort } from '@/lib/tableSort';
import { SortableTh } from '@/components/SortableTh';
import { BdoBadge } from '@/components/BdoBadge';
import Pagination from '@/components/Pagination';
import LlcDocumentsModal from '@/components/LlcDocumentsModal';

type Cro = { id: number; name: string; email: string; department?: string };
type LLCWorkOrder = {
  id: number;
  wo_number: string;
  address: string;
  client_name?: string;
  llc_name?: string;
  bdo_name?: string;
  cro_name?: string;
  priority: string;
  status: string;
  due_date?: string;
  created_at?: string;
  work_type?: string;
  invoice_amount?: number | null;
  in_field_submitted?: number;
};
type LlcClientDiscount = {
  client_id: number;
  client_name: string;
  discount_rate: number;
};

type LLC = {
  id: number;
  name: string;
  department?: string;
  active?: number;
  owner_name?: string | null;
  owner_email?: string | null;
  llc_email?: string | null;
  discount_rate?: number | null;
  client_discounts?: LlcClientDiscount[];
  ppw_automation_enabled?: number;
  ppw_webhook_url?: string | null;
  ppw_api_key?: string | null;
  created_at: string;
  wo_count?: number;
  document_count?: number;
  team_id?: number | null;
  team_name?: string | null;
  cros?: Cro[];
};

export default function LLCsPage() {
  const { user } = useAuth();
  const { activeDepartment, currentDepartment } = useDepartment();
  const [llcs, setLlcs] = useState<LLC[]>([]);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'DEACTIVATED'>('ALL');
  const [availableCros, setAvailableCros] = useState<Cro[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const isPreservation = activeDepartment === 'PRESERVATION';
  const filteredLlcs = isPreservation
    ? llcs.filter(l => {
        const isActive = l.active !== 0;
        if (statusFilter === 'ACTIVE') return isActive;
        if (statusFilter === 'DEACTIVATED') return !isActive;
        return true;
      })
    : llcs;

  const multiSort = useMultiTableSort();

  const {
    sortedItems: sortedLlcs,
    sortKey,
    sortDirection,
    handleSort,
  } = useTableSort(filteredLlcs, {
    extractors: {
      id: (l) => l.id,
      name: (l) => l.name,
      active: (l) => (l.active === 0 ? 0 : 1),
      owner_name: (l) => `${l.owner_name || ''} ${l.owner_email || l.llc_email || ''}`.trim(),
      team_name: (l) => l.team_name || '',
      cros: (l) => l.cros?.map(c => c.name).join(', ') || '',
      wo_count: (l) => l.wo_count || 0,
      created_at: (l) => new Date(l.created_at).getTime(),
    },
  });

  // Add LLC Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [addName, setAddName] = useState('');
  const [addOwnerName, setAddOwnerName] = useState('');
  const [addOwnerEmail, setAddOwnerEmail] = useState('');
  const [addLlcEmail, setAddLlcEmail] = useState('');
  const [addTeamId, setAddTeamId] = useState('');
  const [addCroIds, setAddCroIds] = useState<number[]>([]);
  const [addPpwAutomationEnabled, setAddPpwAutomationEnabled] = useState(false);
  const [addPpwWebhookUrl, setAddPpwWebhookUrl] = useState('');
  const [addPpwApiKey, setAddPpwApiKey] = useState('');
  const [addError, setAddError] = useState('');
  const [addSubmitting, setAddSubmitting] = useState(false);
  const [availableTeams, setAvailableTeams] = useState<{ id: number; name: string }[]>([]);

  // Full Edit LLC Modal State
  const [editLlc, setEditLlc] = useState<LLC | null>(null);
  const [editName, setEditName] = useState('');
  const [editOwnerName, setEditOwnerName] = useState('');
  const [editOwnerEmail, setEditOwnerEmail] = useState('');
  const [editLlcEmail, setEditLlcEmail] = useState('');
  const [editTeamId, setEditTeamId] = useState('');
  const [editCroIds, setEditCroIds] = useState<number[]>([]);
  const [editDiscountRate, setEditDiscountRate] = useState('');
  const [editClientDiscounts, setEditClientDiscounts] = useState<LlcClientDiscount[]>([]);
  const [newClientSelectId, setNewClientSelectId] = useState('');
  const [newClientDiscountRate, setNewClientDiscountRate] = useState('');
  const [editPpwAutomationEnabled, setEditPpwAutomationEnabled] = useState(false);
  const [editPpwWebhookUrl, setEditPpwWebhookUrl] = useState('');
  const [editPpwApiKey, setEditPpwApiKey] = useState('');
  const [availableClients, setAvailableClients] = useState<{ id: number; name: string }[]>([]);
  const [preservationClients, setPreservationClients] = useState<{ id: number; name: string }[]>([]);
  const [editError, setEditError] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [discountSubmitting, setDiscountSubmitting] = useState(false);

  // Global PPW Automation Settings Modal State
  const [showGlobalPpwModal, setShowGlobalPpwModal] = useState(false);
  const [globalPpwWebhookUrl, setGlobalPpwWebhookUrl] = useState('');
  const [globalPpwApiKey, setGlobalPpwApiKey] = useState('');
  const [ppwLogs, setPpwLogs] = useState<any[]>([]);
  const [testingPpw, setTestingPpw] = useState(false);
  const [savingGlobalPpw, setSavingGlobalPpw] = useState(false);

  // Quick Manage CRO Team Modal State
  const [teamModalLlc, setTeamModalLlc] = useState<LLC | null>(null);
  const [selectedCroIds, setSelectedCroIds] = useState<number[]>([]);
  const [teamSubmitting, setTeamSubmitting] = useState(false);

  // View LLC Work Orders Modal State
  const [woModalLlc, setWoModalLlc] = useState<LLC | null>(null);
  const [llcWorkOrders, setLlcWorkOrders] = useState<LLCWorkOrder[]>([]);
  const [woModalLoading, setWoModalLoading] = useState(false);
  const [woModalSearch, setWoModalSearch] = useState('');
  const [woModalPage, setWoModalPage] = useState(1);
  const [woModalPageSize, setWoModalPageSize] = useState(15);

  // Compliance Documents Modal State
  const [docModalLlc, setDocModalLlc] = useState<LLC | null>(null);

  const fetchLlcs = async () => {
    try {
      const res = await fetch(`/api/llcs?department=${activeDepartment}`);
      const data = await res.json();
      setLlcs(data.llcs || []);
    } catch {
      showToast('error', 'Failed to load LLCs');
    } finally {
      setLoading(false);
    }
  };

  const fetchCros = async () => {
    try {
      const res = await fetch(`/api/users?department=${activeDepartment}`);
      const data = await res.json();
      const users = data.users || [];
      setAvailableCros(users.filter((u: any) => u.role === 'CRO' && u.active === 1));
    } catch {
      // ignore
    }
  };

  const fetchTeams = async () => {
    try {
      const res = await fetch(`/api/cro-teams?department=${encodeURIComponent(activeDepartment)}`);
      const data = await res.json();
      setAvailableTeams(data.teams || []);
    } catch {
      // ignore
    }
  };

  const fetchClients = async () => {
    try {
      const res = await fetch(`/api/clients?department=${encodeURIComponent(activeDepartment || 'PRESERVATION')}`);
      const data = await res.json();
      setAvailableClients(data.clients || []);
    } catch {
      // ignore
    }
  };

  const fetchPreservationClients = async () => {
    try {
      const res = await fetch('/api/clients?department=PRESERVATION');
      const data = await res.json();
      if (data.clients && Array.isArray(data.clients)) {
        setPreservationClients(data.clients);
      }
    } catch {
      // ignore
    }
  };

  const fetchGlobalPpwSettings = async () => {
    try {
      const res = await fetch('/api/admin/ppw-automation');
      if (res.ok) {
        const d = await res.json();
        setGlobalPpwWebhookUrl(d.globalWebhookUrl || '');
        setGlobalPpwApiKey(d.globalApiKey || '');
        setPpwLogs(d.logs || []);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    fetchLlcs();
    fetchCros();
    fetchTeams();
    fetchClients();
    fetchPreservationClients();
    fetchGlobalPpwSettings();
  }, [activeDepartment]);

  const showToast = (type: 'success' | 'error' | 'info', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  const handleSaveGlobalPpw = async () => {
    setSavingGlobalPpw(true);
    try {
      const res = await fetch('/api/admin/ppw-automation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          globalWebhookUrl: globalPpwWebhookUrl,
          globalApiKey: globalPpwApiKey,
        }),
      });
      if (res.ok) {
        showToast('success', 'Global PPW automation settings saved');
        fetchGlobalPpwSettings();
      } else {
        const d = await res.json();
        showToast('error', d.error || 'Failed to save global PPW settings');
      }
    } catch {
      showToast('error', 'Network error saving global PPW settings');
    } finally {
      setSavingGlobalPpw(false);
    }
  };

  const handleTestPpwEndpoint = async (url: string, llcName?: string, apiKey?: string) => {
    if (!url || !url.trim()) {
      showToast('error', 'Please provide an endpoint URL to test');
      return;
    }
    setTestingPpw(true);
    try {
      const res = await fetch('/api/admin/ppw-automation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test',
          url,
          llcName,
          apiKey: apiKey !== undefined ? apiKey : undefined,
        }),
      });
      const d = await res.json();
      if (d.success) {
        showToast('success', `Connection successful! (HTTP ${d.status || 200})`);
      } else {
        showToast('error', `Connection failed: ${d.error || 'Unknown error'}`);
      }
    } catch {
      showToast('error', 'Network error testing endpoint');
    } finally {
      setTestingPpw(false);
    }
  };

  const handleToggleLlcPpw = async (llc: LLC, newEnabled: boolean) => {
    try {
      const res = await fetch(`/api/llcs/${llc.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ppw_automation_enabled: newEnabled ? 1 : 0 }),
      });
      if (res.ok) {
        showToast('success', `PPW Automation ${newEnabled ? 'enabled' : 'disabled'} for ${llc.name}`);
        setLlcs(prev => prev.map(l => l.id === llc.id ? { ...l, ppw_automation_enabled: newEnabled ? 1 : 0 } : l));
      } else {
        showToast('error', 'Failed to update PPW automation status');
      }
    } catch {
      showToast('error', 'Network error updating PPW status');
    }
  };

  // Add LLC
  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setAddSubmitting(true);
    setAddError('');

    try {
      const res = await fetch('/api/llcs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          name: addName, 
          department: activeDepartment,
          team_id: addTeamId ? Number(addTeamId) : null,
          cro_ids: addCroIds,
          owner_name: addOwnerName.trim() || null,
          owner_email: addOwnerEmail.trim() || null,
          llc_email: addLlcEmail.trim() || null,
          ppw_automation_enabled: addPpwAutomationEnabled ? 1 : 0,
          ppw_webhook_url: addPpwWebhookUrl.trim() || null,
          ppw_api_key: addPpwApiKey.trim() || null,
        }),
      });

      if (!res.ok) {
        const d = await res.json();
        setAddError(d.error || 'Failed to create LLC');
        setAddSubmitting(false);
        return;
      }

      setShowAddModal(false);
      setAddName('');
      setAddOwnerName('');
      setAddOwnerEmail('');
      setAddLlcEmail('');
      setAddTeamId('');
      setAddCroIds([]);
      setAddPpwAutomationEnabled(false);
      setAddPpwWebhookUrl('');
      setAddPpwApiKey('');
      showToast('success', `LLC created successfully in ${currentDepartment.short_name}`);
      fetchLlcs();
    } catch {
      setAddError('Network error occurred');
    } finally {
      setAddSubmitting(false);
    }
  };

  // Open Full Edit Modal
  const handleOpenEdit = (l: LLC) => {
    setEditLlc(l);
    setEditName(l.name);
    setEditOwnerName(l.owner_name || '');
    setEditOwnerEmail(l.owner_email || '');
    setEditLlcEmail(l.llc_email || '');
    setEditTeamId(String(l.team_id || ''));
    setEditCroIds((l.cros || []).map(c => c.id));
    setEditDiscountRate(l.discount_rate != null ? String(l.discount_rate) : '');
    setEditClientDiscounts(
      (l.client_discounts || []).map(cd => ({
        client_id: Number(cd.client_id),
        client_name: cd.client_name,
        discount_rate: Number(cd.discount_rate),
      }))
    );
    setEditPpwAutomationEnabled(l.ppw_automation_enabled === 1);
    setEditPpwWebhookUrl(l.ppw_webhook_url || '');
    setEditPpwApiKey(l.ppw_api_key || '');
    setNewClientSelectId('');
    setNewClientDiscountRate('');
    setEditError('');

    // Ensure Preservation clients are immediately available for discount dropdown
    fetchPreservationClients();
  };

  // Add Client Discount to LLC and persist immediately to DB
  const handleAddClientDiscount = async () => {
    if (!newClientSelectId) {
      showToast('error', 'Please select a client from the dropdown first');
      return;
    }
    const cId = Number(newClientSelectId);
    if (!cId || isNaN(cId)) {
      showToast('error', 'Invalid client selected');
      return;
    }
    if (newClientDiscountRate === '' || newClientDiscountRate === null || newClientDiscountRate === undefined) {
      showToast('error', 'Please enter a discount rate percentage');
      return;
    }
    const rate = parseFloat(newClientDiscountRate);
    if (isNaN(rate) || rate < 0 || rate > 100) {
      showToast('error', 'Discount rate must be between 0% and 100%');
      return;
    }

    const clientList = preservationClients.length > 0 ? preservationClients : availableClients;
    const clientObj = clientList.find(
      c => Number(c.id) === cId || String(c.id) === String(newClientSelectId)
    );
    const clientName = clientObj?.name || `Client #${cId}`;

    const existsIdx = editClientDiscounts.findIndex(
      cd => Number(cd.client_id) === cId || String(cd.client_id) === String(newClientSelectId)
    );
    let updatedDiscounts: LlcClientDiscount[];
    if (existsIdx >= 0) {
      updatedDiscounts = editClientDiscounts.map((item, idx) =>
        idx === existsIdx ? { ...item, discount_rate: rate, client_name: clientName } : item
      );
    } else {
      updatedDiscounts = [
        ...editClientDiscounts,
        {
          client_id: cId,
          client_name: clientName,
          discount_rate: rate,
        },
      ];
    }

    // Persist immediately if editing an existing LLC
    if (editLlc?.id) {
      setDiscountSubmitting(true);
      try {
        const res = await fetch(`/api/llcs/${editLlc.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ client_discounts: updatedDiscounts }),
        });

        if (!res.ok) {
          const d = await res.json();
          showToast('error', d.error || 'Failed to save client discount');
          return;
        }

        const data = await res.json();
        const finalDiscounts = data.client_discounts || updatedDiscounts;
        setEditClientDiscounts(finalDiscounts);
        setEditLlc(prev => prev ? { ...prev, client_discounts: finalDiscounts } : null);
        setLlcs(prev => prev.map(l => l.id === editLlc.id ? { ...l, client_discounts: finalDiscounts } : l));
        setNewClientSelectId('');
        setNewClientDiscountRate('');
        showToast('success', `Added ${rate}% discount for ${clientName}`);
      } catch {
        showToast('error', 'Network error saving client discount');
      } finally {
        setDiscountSubmitting(false);
      }
    } else {
      setEditClientDiscounts(updatedDiscounts);
      setNewClientSelectId('');
      setNewClientDiscountRate('');
      showToast('success', `Added ${rate}% discount for ${clientName}`);
    }
  };

  // Remove Client Discount from LLC and persist immediately to DB
  const handleRemoveClientDiscount = async (index: number, cd: LlcClientDiscount) => {
    const updatedDiscounts = editClientDiscounts.filter((_, i) => i !== index);

    if (editLlc?.id) {
      try {
        const res = await fetch(`/api/llcs/${editLlc.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ client_discounts: updatedDiscounts }),
        });

        if (!res.ok) {
          const d = await res.json();
          showToast('error', d.error || 'Failed to remove discount');
          return;
        }

        const data = await res.json();
        const finalDiscounts = data.client_discounts || updatedDiscounts;
        setEditClientDiscounts(finalDiscounts);
        setEditLlc(prev => prev ? { ...prev, client_discounts: finalDiscounts } : null);
        setLlcs(prev => prev.map(l => l.id === editLlc.id ? { ...l, client_discounts: finalDiscounts } : l));
        showToast('info', `Removed discount for ${cd.client_name}`);
      } catch {
        showToast('error', 'Network error removing client discount');
      }
    } else {
      setEditClientDiscounts(updatedDiscounts);
      showToast('info', `Removed discount for ${cd.client_name}`);
    }
  };

  // Inline update discount rate on blur/save
  const handleUpdateClientDiscountRate = async (index: number, newRate: number, cd: LlcClientDiscount) => {
    const validRate = isNaN(newRate) ? 0 : Math.min(100, Math.max(0, newRate));
    if (cd.discount_rate === validRate) return;

    const updatedDiscounts = editClientDiscounts.map((item, i) =>
      i === index ? { ...item, discount_rate: validRate } : item
    );

    if (editLlc?.id) {
      try {
        const res = await fetch(`/api/llcs/${editLlc.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ client_discounts: updatedDiscounts }),
        });

        if (res.ok) {
          const data = await res.json();
          const finalDiscounts = data.client_discounts || updatedDiscounts;
          setEditClientDiscounts(finalDiscounts);
          setEditLlc(prev => prev ? { ...prev, client_discounts: finalDiscounts } : null);
          setLlcs(prev => prev.map(l => l.id === editLlc.id ? { ...l, client_discounts: finalDiscounts } : l));
          showToast('success', `Updated discount for ${cd.client_name} to ${validRate}%`);
        }
      } catch {
        // network error
      }
    }
  };

  // Save Full Edit LLC
  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editLlc) return;
    setEditSubmitting(true);
    setEditError('');

    // Auto-include any client discount currently entered in the inputs if not yet added via '+'
    let finalClientDiscounts = [...editClientDiscounts];
    if (newClientSelectId && newClientDiscountRate !== '') {
      const pendingCId = Number(newClientSelectId);
      const pendingRate = parseFloat(newClientDiscountRate);
      if (pendingCId && !isNaN(pendingRate) && pendingRate >= 0 && pendingRate <= 100) {
        const clientList = preservationClients.length > 0 ? preservationClients : availableClients;
        const cObj = clientList.find(c => Number(c.id) === pendingCId || String(c.id) === String(newClientSelectId));
        const cName = cObj?.name || `Client #${pendingCId}`;
        const existingIdx = finalClientDiscounts.findIndex(cd => Number(cd.client_id) === pendingCId);
        if (existingIdx >= 0) {
          finalClientDiscounts[existingIdx] = { client_id: pendingCId, client_name: cName, discount_rate: pendingRate };
        } else {
          finalClientDiscounts.push({ client_id: pendingCId, client_name: cName, discount_rate: pendingRate });
        }
      }
    }

    try {
      const res = await fetch(`/api/llcs/${editLlc.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          name: editName, 
          team_id: editTeamId ? Number(editTeamId) : null,
          cro_ids: editCroIds,
          owner_name: editOwnerName.trim() || null,
          owner_email: editOwnerEmail.trim() || null,
          llc_email: editLlcEmail.trim() || null,
          discount_rate: editDiscountRate !== '' ? Number(editDiscountRate) : null,
          client_discounts: finalClientDiscounts,
          ppw_automation_enabled: editPpwAutomationEnabled ? 1 : 0,
          ppw_webhook_url: editPpwWebhookUrl.trim() || null,
          ppw_api_key: editPpwApiKey.trim() || null,
        }),
      });

      if (!res.ok) {
        const d = await res.json();
        setEditError(d.error || 'Failed to update LLC');
        setEditSubmitting(false);
        return;
      }

      setEditLlc(null);
      showToast('success', `LLC "${editName}" updated successfully`);
      fetchLlcs();
    } catch {
      setEditError('Network error occurred');
    } finally {
      setEditSubmitting(false);
    }
  };

  // Toggle LLC Active / Deactivated (Preservation)
  const handleToggleLlcActive = async (target: LLC) => {
    const currentlyActive = target.active !== 0;
    const nextActive = currentlyActive ? 0 : 1;
    const confirmMsg = currentlyActive
      ? `Deactivate LLC "${target.name}"?\n\nExisting work orders for "${target.name}" will remain fully available to work on, but NO new work orders can be imported or added for this LLC.`
      : `Reactivate LLC "${target.name}"?\n\nNew work orders will be allowed to be added and imported for this LLC again.`;
    if (!window.confirm(confirmMsg)) return;

    try {
      const res = await fetch(`/api/llcs/${target.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: nextActive }),
      });
      if (!res.ok) {
        const d = await res.json();
        showToast('error', d.error || 'Failed to update LLC status');
        return;
      }
      setLlcs(prev => prev.map(l => (l.id === target.id ? { ...l, active: nextActive } : l)));
      showToast(
        'success',
        nextActive === 0
          ? `LLC "${target.name}" deactivated — new work orders blocked; existing WOs stay workable.`
          : `LLC "${target.name}" reactivated.`
      );
    } catch {
      showToast('error', 'Network error updating LLC status');
    }
  };

  // Delete LLC
  const handleDeleteLlc = async (target: LLC) => {
    const warning = target.wo_count && target.wo_count > 0
      ? `This LLC has ${target.wo_count} associated work order(s). Deleting will detach the LLC from those work orders.`
      : `This will remove all CRO assignments for this LLC.`;

    if (!window.confirm(`Are you sure you want to permanently delete LLC "${target.name}"?\n\n${warning}\n\nThis action cannot be undone.`)) {
      return;
    }

    try {
      const res = await fetch(`/api/llcs/${target.id}`, {
        method: 'DELETE',
      });

      if (!res.ok) {
        const d = await res.json();
        showToast('error', d.error || 'Failed to delete LLC');
        return;
      }

      if (editLlc && editLlc.id === target.id) {
        setEditLlc(null);
      }

      showToast('success', `LLC "${target.name}" deleted successfully`);
      fetchLlcs();
    } catch {
      showToast('error', 'Network error occurred');
    }
  };

  // Quick Team Modal Handlers
  const handleOpenTeamModal = (llc: LLC) => {
    setTeamModalLlc(llc);
    setSelectedCroIds((llc.cros || []).map(c => c.id));
  };

  const toggleCroSelection = (croId: number, isEditModal: boolean = false) => {
    if (isEditModal) {
      setEditCroIds(prev =>
        prev.includes(croId) ? prev.filter(id => id !== croId) : [...prev, croId]
      );
    } else {
      setSelectedCroIds(prev =>
        prev.includes(croId) ? prev.filter(id => id !== croId) : [...prev, croId]
      );
    }
  };

  const handleSaveTeam = async (e: FormEvent) => {
    e.preventDefault();
    if (!teamModalLlc) return;
    setTeamSubmitting(true);

    try {
      const res = await fetch(`/api/llcs/${teamModalLlc.id}/cros`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cro_ids: selectedCroIds }),
      });

      if (!res.ok) {
        const d = await res.json();
        showToast('error', d.error || 'Failed to update CRO team');
        setTeamSubmitting(false);
        return;
      }

      showToast('success', `Assigned ${selectedCroIds.length} CRO(s) to ${teamModalLlc.name}`);
      setTeamModalLlc(null);
      fetchLlcs();
    } catch {
      showToast('error', 'Network error occurred');
    } finally {
      setTeamSubmitting(false);
    }
  };

  // Open View LLC Work Orders Modal
  const handleOpenWoModal = async (llc: LLC) => {
    setWoModalLlc(llc);
    setWoModalLoading(true);
    setWoModalSearch('');
    try {
      const res = await fetch(`/api/work-orders?llc_id=${llc.id}`);
      if (res.ok) {
        const data = await res.json();
        setLlcWorkOrders(data.workOrders || []);
      } else {
        showToast('error', 'Failed to load work orders for this LLC');
      }
    } catch {
      showToast('error', 'Network error loading work orders');
    } finally {
      setWoModalLoading(false);
    }
  };

  if (!user || !isAdmin(user.role)) {
    return (
      <div className="empty-state">
        <h3>Access Denied</h3>
        <p>You must be an administrator or HOD to view this page.</p>
      </div>
    );
  }

  const userIsHod = isHod(user.role);

  return (
    <>
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <h2>LLC Entities & CRO Teams</h2>
            <p>Manage LLC operational entities, assign CRO teams, and maintain coverage</p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button className="btn btn-secondary" onClick={() => setShowGlobalPpwModal(true)}>
              ⚡ PPW Automation
            </button>
            <button className="btn btn-primary" onClick={() => setShowAddModal(true)}>
              + Add LLC
            </button>
          </div>
        </div>
      </div>

      {isPreservation && llcs.length > 0 && (
        <div className="filter-bar" style={{ marginBottom: '14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${statusFilter === 'ALL' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setStatusFilter('ALL')}
            >
              All LLCs ({llcs.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${statusFilter === 'ACTIVE' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setStatusFilter('ACTIVE')}
            >
              Active ({llcs.filter(l => l.active !== 0).length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${statusFilter === 'DEACTIVATED' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setStatusFilter('DEACTIVATED')}
            >
              Deactivated ({llcs.filter(l => l.active === 0).length})
            </button>
          </div>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Deactivated LLCs keep existing work orders open for work, but block new WO imports/additions.
          </span>
        </div>
      )}

      <div className="table-container">
        {loading ? (
          <div className="loading-spinner"><div className="spinner" /></div>
        ) : sortedLlcs.length === 0 ? (
          <div className="empty-state">
            <div className="icon">🏛️</div>
            <h3>No LLC entities found</h3>
            <p>{statusFilter === 'DEACTIVATED' ? 'No deactivated LLCs in Preservation' : 'Add your first LLC to start routing work orders to CRO teams'}</p>
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <SortableTh
                  label="ID"
                  columnKey="id"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                  style={{ width: '75px' }}
                />
                <SortableTh
                  label="LLC Name"
                  columnKey="name"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                  style={{ width: '180px' }}
                />
                {isPreservation && (
                  <SortableTh
                    label="Status"
                    columnKey="active"
                    sortKey={sortKey}
                    sortDirection={sortDirection}
                    onSort={handleSort}
                    style={{ width: '115px' }}
                  />
                )}
                <SortableTh
                  label="Owner / Investor & Email"
                  columnKey="owner_name"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                />
                <SortableTh
                  label="Assigned CRO Team"
                  columnKey="team_name"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                />
                <SortableTh
                  label="Direct CRO Members"
                  columnKey="cros"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                />
                <SortableTh
                  label="Work Orders"
                  columnKey="wo_count"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                  style={{ width: '150px' }}
                />
                <SortableTh
                  label="Created"
                  columnKey="created_at"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                  style={{ width: '130px' }}
                />
                <th style={{ width: '310px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {sortedLlcs.map(l => (
                <tr key={l.id} style={isPreservation && l.active === 0 ? { opacity: 0.78 } : undefined}>
                  <td>#{l.id}</td>
                  <td style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                    <div>🏛️ {l.name}</div>
                    <div style={{ marginTop: '3px' }}>
                      {l.ppw_automation_enabled === 1 ? (
                        <span
                          style={{
                            fontSize: '10px',
                            color: '#10b981',
                            background: 'rgba(16, 185, 129, 0.12)',
                            border: '1px solid rgba(16, 185, 129, 0.3)',
                            padding: '1px 5px',
                            borderRadius: '4px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                          onClick={() => handleToggleLlcPpw(l, false)}
                          title="Click to disable PPW Job Note automation for this LLC"
                        >
                          ⚡ PPW Auto: Active
                        </span>
                      ) : (
                        <span
                          style={{
                            fontSize: '10px',
                            color: 'var(--text-muted)',
                            background: 'var(--bg-tertiary)',
                            border: '1px solid var(--border-primary)',
                            padding: '1px 5px',
                            borderRadius: '4px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                            fontWeight: 500,
                            cursor: 'pointer',
                          }}
                          onClick={() => handleToggleLlcPpw(l, true)}
                          title="Click to enable PPW Job Note automation for this LLC"
                        >
                          ⚡ PPW Auto: Off
                        </span>
                      )}
                    </div>
                  </td>
                  {isPreservation && (
                    <td>
                      <span className={`entity-status-pill ${l.active === 0 ? 'inactive' : 'active'}`}>
                        {l.active === 0 ? 'Deactivated' : 'Active'}
                      </span>
                    </td>
                  )}
                  <td>
                    {l.owner_name ? (
                      <div>
                        <div style={{ fontWeight: 600, color: '#fff' }}>{l.owner_name}</div>
                        {l.owner_email && (
                          <div style={{ fontSize: '11px', color: '#60a5fa' }}>{l.owner_email}</div>
                        )}
                        {l.llc_email && (
                          <div style={{ fontSize: '10px', color: 'var(--text-tertiary)' }}>Sender: {l.llc_email}</div>
                        )}
                        {l.client_discounts && l.client_discounts.length > 0 ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}>
                            {l.client_discounts.map(cd => (
                              <span
                                key={cd.client_id}
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 600,
                                  color: '#a78bfa',
                                  background: 'rgba(167, 139, 250, 0.12)',
                                  border: '1px solid rgba(167, 139, 250, 0.25)',
                                  padding: '1px 5px',
                                  borderRadius: '4px',
                                  whiteSpace: 'nowrap',
                                }}
                                title={`Discount for ${cd.client_name}: ${cd.discount_rate}%`}
                              >
                                🏷️ {cd.client_name}: {Number(cd.discount_rate)}%
                              </span>
                            ))}
                          </div>
                        ) : l.discount_rate != null && Number(l.discount_rate) > 0 ? (
                          <div style={{ fontSize: '10px', color: '#a78bfa', marginTop: '2px' }}>
                            🏷️ Discount: {Number(l.discount_rate)}%
                          </div>
                        ) : null}
                      </div>
                    ) : l.owner_email || l.llc_email ? (
                      <div>
                        {l.owner_email && <div style={{ fontSize: '11px', color: '#60a5fa' }}>{l.owner_email}</div>}
                        {l.llc_email && <div style={{ fontSize: '10px', color: 'var(--text-tertiary)' }}>Sender: {l.llc_email}</div>}
                        {l.client_discounts && l.client_discounts.length > 0 ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}>
                            {l.client_discounts.map(cd => (
                              <span
                                key={cd.client_id}
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 600,
                                  color: '#a78bfa',
                                  background: 'rgba(167, 139, 250, 0.12)',
                                  border: '1px solid rgba(167, 139, 250, 0.25)',
                                  padding: '1px 5px',
                                  borderRadius: '4px',
                                  whiteSpace: 'nowrap',
                                }}
                                title={`Discount for ${cd.client_name}: ${cd.discount_rate}%`}
                              >
                                🏷️ {cd.client_name}: {Number(cd.discount_rate)}%
                              </span>
                            ))}
                          </div>
                        ) : l.discount_rate != null && Number(l.discount_rate) > 0 ? (
                          <div style={{ fontSize: '10px', color: '#a78bfa', marginTop: '2px' }}>
                            🏷️ Discount: {Number(l.discount_rate)}%
                          </div>
                        ) : null}
                      </div>
                    ) : l.client_discounts && l.client_discounts.length > 0 ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                        {l.client_discounts.map(cd => (
                          <span
                            key={cd.client_id}
                            style={{
                              fontSize: '10px',
                              fontWeight: 600,
                              color: '#a78bfa',
                              background: 'rgba(167, 139, 250, 0.12)',
                              border: '1px solid rgba(167, 139, 250, 0.25)',
                              padding: '1px 5px',
                              borderRadius: '4px',
                              whiteSpace: 'nowrap',
                            }}
                            title={`Discount for ${cd.client_name}: ${cd.discount_rate}%`}
                          >
                            🏷️ {cd.client_name}: {Number(cd.discount_rate)}%
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>Not listed</span>
                    )}
                  </td>
                  <td>
                    {l.team_name ? (
                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        background: 'rgba(16, 185, 129, 0.12)',
                        border: '1px solid rgba(16, 185, 129, 0.3)',
                        borderRadius: '6px',
                        padding: '3px 8px',
                        fontSize: '12px',
                        color: 'var(--success)',
                        fontWeight: 600,
                      }}>
                        🛡️ {l.team_name}
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>No Team Assigned</span>
                    )}
                  </td>
                  <td>
                    {l.cros && l.cros.length > 0 ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {l.cros.map(c => (
                          <span
                            key={c.id}
                            className="tag"
                            style={{
                              background: 'rgba(245, 158, 11, 0.12)',
                              color: 'var(--status-follow-up)',
                              border: '1px solid rgba(245, 158, 11, 0.25)',
                              padding: '2px 8px',
                              borderRadius: '6px',
                              fontSize: '12px',
                            }}
                          >
                            🕵️ {c.name}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: '13px', fontStyle: 'italic' }}>
                        No CROs assigned
                      </span>
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="tag"
                      onClick={() => handleOpenWoModal(l)}
                      title={`Click to view all work orders for ${l.name}`}
                      style={{
                        background: l.wo_count && l.wo_count > 0 ? 'rgba(59, 130, 246, 0.12)' : 'var(--bg-tertiary)',
                        color: l.wo_count && l.wo_count > 0 ? 'var(--accent-primary)' : 'var(--text-muted)',
                        border: '1px solid var(--border-secondary)',
                        padding: '3px 8px',
                        borderRadius: '6px',
                        fontSize: '12px',
                        fontWeight: 500,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        transition: 'all var(--transition-fast)',
                      }}
                    >
                      📋 {l.wo_count || 0} order{l.wo_count === 1 ? '' : 's'}
                      {l.wo_count && l.wo_count > 0 ? ' ↗' : ''}
                    </button>
                  </td>
                  <td>{new Date(l.created_at).toLocaleDateString()}</td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button
                        className="btn btn-sm btn-secondary"
                        onClick={() => handleOpenWoModal(l)}
                        title={`View all work orders for LLC "${l.name}"`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          color: 'var(--accent-primary-hover)',
                          borderColor: 'rgba(99, 102, 241, 0.4)',
                          fontWeight: 600,
                        }}
                      >
                        📋 View WOs
                        {l.wo_count !== undefined && l.wo_count > 0 && (
                          <span
                            style={{
                              background: 'rgba(99, 102, 241, 0.25)',
                              color: 'var(--text-primary)',
                              padding: '1px 5px',
                              borderRadius: '10px',
                              fontSize: '10.5px',
                              fontWeight: 700,
                            }}
                          >
                            {l.wo_count}
                          </span>
                        )}
                      </button>
                      <button
                        className="btn btn-sm btn-secondary"
                        onClick={() => setDocModalLlc(l)}
                        title={`Compliance & Legal Documents for LLC "${l.name}"`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          color: '#10b981',
                          borderColor: 'rgba(16, 185, 129, 0.4)',
                          fontWeight: 600,
                        }}
                      >
                        📁 Docs
                        {l.document_count !== undefined && l.document_count > 0 && (
                          <span
                            style={{
                              background: 'rgba(16, 185, 129, 0.25)',
                              color: '#10b981',
                              padding: '1px 5px',
                              borderRadius: '10px',
                              fontSize: '10.5px',
                              fontWeight: 700,
                            }}
                          >
                            {l.document_count}
                          </span>
                        )}
                      </button>
                      <button
                        className="btn btn-sm btn-primary"
                        onClick={() => handleOpenEdit(l)}
                        title="Modify LLC in full (name, CRO team, deletion)"
                      >
                        ✏️ Edit
                      </button>
                      <button
                        className="btn btn-sm btn-secondary"
                        onClick={() => handleOpenTeamModal(l)}
                        title="Quickly assign CRO members"
                      >
                        👥 Team
                      </button>
                      {isPreservation && (
                        <button
                          className={`btn btn-sm ${l.active === 0 ? 'btn-success' : 'btn-warning'}`}
                          onClick={() => handleToggleLlcActive(l)}
                          title={l.active === 0 ? 'Reactivate LLC for new work orders' : 'Deactivate LLC (blocks new WOs, keeps existing)'}
                        >
                          {l.active === 0 ? '✅ Reactivate' : '⏸️ Deactivate'}
                        </button>
                      )}
                      {userIsHod && (
                        <button
                          className="btn btn-sm btn-ghost"
                          style={{ color: 'var(--error)' }}
                          onClick={() => handleDeleteLlc(l)}
                          title="Delete LLC (HOD only)"
                        >
                          🗑️
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* ========================================================================= */}
      {/* ADD LLC MODAL */}
      {/* ========================================================================= */}
      {showAddModal && (
        <div className="modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="modal" style={{ maxWidth: '520px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0 }}>Add New LLC</h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Register a new operating entity and assign CRO team</span>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowAddModal(false)}>✕</button>
            </div>
            <form onSubmit={handleCreate}>
              <div className="modal-body" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
                {addError && <div className="login-error">{addError}</div>}
                <div className="form-group">
                  <label className="form-label">LLC Entity Name *</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Edify Home Preservation LLC"
                    value={addName}
                    onChange={e => setAddName(e.target.value)}
                    required
                    autoFocus
                  />
                </div>

                <div className="form-row" style={{ marginBottom: '12px' }}>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '12px' }}>Owner / Investor Name</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. Robert Sterling"
                      value={addOwnerName}
                      onChange={e => setAddOwnerName(e.target.value)}
                    />
                  </div>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '12px' }}>Owner / Investor Email</label>
                    <input
                      type="email"
                      className="form-input"
                      placeholder="e.g. investor@edifyllc.com"
                      value={addOwnerEmail}
                      onChange={e => setAddOwnerEmail(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontSize: '12px' }}>LLC System Sender Email</label>
                  <input
                    type="email"
                    className="form-input"
                    placeholder="e.g. notifications@edifyllc.com"
                    value={addLlcEmail}
                    onChange={e => setAddLlcEmail(e.target.value)}
                  />
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    Payment request emails to investors will be sent from this custom address.
                  </span>
                </div>

                <div className="form-group">
                  <label className="form-label">Assigned CRO Team</label>
                  <select
                    className="form-select"
                    value={addTeamId}
                    onChange={e => setAddTeamId(e.target.value)}
                  >
                    <option value="">No Team Assigned</option>
                    {availableTeams.map(t => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    Assigning a team allows all members of that team to work on this LLC's orders.
                  </span>
                </div>

                <div style={{ marginTop: '16px', padding: '14px', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-secondary)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span>⚡</span> PPW Job Note Automation (Optional)
                    </div>
                    <span style={{
                      fontSize: '10px',
                      color: addPpwAutomationEnabled ? '#10b981' : 'var(--text-muted)',
                      background: addPpwAutomationEnabled ? 'rgba(16, 185, 129, 0.15)' : 'var(--bg-primary)',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      fontWeight: 600,
                      border: `1px solid ${addPpwAutomationEnabled ? 'rgba(16, 185, 129, 0.3)' : 'var(--border-primary)'}`
                    }}>
                      {addPpwAutomationEnabled ? 'Active' : 'Disabled'}
                    </span>
                  </div>
                  <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px' }}>
                    Enable automatic forwarding of work order comments to the external PPW Job Note server for this LLC.
                  </p>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', marginBottom: '10px', fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    <input
                      type="checkbox"
                      checked={addPpwAutomationEnabled}
                      onChange={e => setAddPpwAutomationEnabled(e.target.checked)}
                      style={{ width: '16px', height: '16px', accentColor: 'var(--accent-primary)' }}
                    />
                    <span>Enable PPW Job Note Automation for {addName || 'new LLC'}</span>
                  </label>

                  {addPpwAutomationEnabled && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '10px', borderTop: '1px solid var(--border-primary)' }}>
                      <div>
                        <label className="form-label" style={{ fontSize: '12px', margin: '0 0 4px' }}>
                          Custom Automation Webhook Endpoint URL (Optional)
                        </label>
                        <input
                          type="url"
                          className="form-input form-input-sm"
                          placeholder="e.g. http://192.168.0.22:5000/api/webhook/job-note (Leave empty to use Global URL)"
                          value={addPpwWebhookUrl}
                          onChange={e => setAddPpwWebhookUrl(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="form-label" style={{ fontSize: '12px', margin: '0 0 4px' }}>
                          Custom Automation API Key (Optional)
                        </label>
                        <input
                          type="password"
                          className="form-input form-input-sm"
                          placeholder="Leave empty to use Global API Key"
                          value={addPpwApiKey}
                          onChange={e => setAddPpwApiKey(e.target.value)}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div style={{ marginTop: '16px', padding: '14px', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-secondary)' }}>
                  <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px', fontSize: '13px' }}>
                    🕵️ Assign CRO Team Members (Optional)
                  </div>
                  <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '10px' }}>
                    Selected CROs will receive work orders created under this LLC entity.
                  </p>

                  {availableCros.length === 0 ? (
                    <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>No active CRO users available.</p>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '8px', maxHeight: '160px', overflowY: 'auto' }}>
                      {availableCros.map(c => {
                        const checked = addCroIds.includes(c.id);
                        return (
                          <label
                            key={c.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '10px',
                              padding: '8px 12px',
                              borderRadius: 'var(--radius-sm)',
                              background: checked ? 'var(--accent-primary-light)' : 'var(--bg-primary)',
                              border: checked ? '1px solid var(--accent-primary)' : '1px solid var(--border-secondary)',
                              cursor: 'pointer',
                              fontSize: '13px',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setAddCroIds(prev =>
                                  prev.includes(c.id) ? prev.filter(id => id !== c.id) : [...prev, c.id]
                                );
                              }}
                              style={{ accentColor: 'var(--accent-primary)' }}
                            />
                            <div>
                              <strong>🕵️ {c.name}</strong>
                              <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginLeft: '6px' }}>({c.email})</span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowAddModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={addSubmitting}>
                  {addSubmitting ? 'Creating...' : 'Create LLC'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* FULL MODIFY LLC MODAL (HOD / Admin full modification) */}
      {/* ========================================================================= */}
      {editLlc && (
        <div className="modal-overlay" onClick={() => setEditLlc(null)}>
          <div className="modal" style={{ maxWidth: '580px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0 }}>Modify LLC: {editLlc.name}</h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Update entity name, manage CRO team coverage, or delete entity</span>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setEditLlc(null)}>✕</button>
            </div>
            <form onSubmit={handleSaveEdit}>
              <div className="modal-body" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
                {editError && <div className="login-error">{editError}</div>}

                <div className="form-group">
                  <label className="form-label">LLC Entity ID</label>
                  <input
                    type="text"
                    className="form-input"
                    value={`#${editLlc.id}`}
                    disabled
                    style={{ background: 'var(--bg-tertiary)', color: 'var(--text-muted)' }}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">LLC Entity Name *</label>
                  <input
                    type="text"
                    className="form-input"
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    required
                    autoFocus
                  />
                </div>

                <div className="form-row" style={{ marginBottom: '12px' }}>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '12px' }}>Owner / Investor Name</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. Robert Sterling"
                      value={editOwnerName}
                      onChange={e => setEditOwnerName(e.target.value)}
                    />
                  </div>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '12px' }}>Owner / Investor Email</label>
                    <input
                      type="email"
                      className="form-input"
                      placeholder="e.g. investor@edifyllc.com"
                      value={editOwnerEmail}
                      onChange={e => setEditOwnerEmail(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontSize: '12px' }}>LLC System Sender Email</label>
                  <input
                    type="email"
                    className="form-input"
                    placeholder="e.g. notifications@edifyllc.com"
                    value={editLlcEmail}
                    onChange={e => setEditLlcEmail(e.target.value)}
                  />
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    Payment request emails to investors will be sent from this custom address.
                  </span>
                </div>

                {/* Preservation only: Client Discount Rates */}
                {(editLlc.department === 'PRESERVATION' || !editLlc.department) && (
                  <div style={{ marginTop: '16px', padding: '14px', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-secondary)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '13px' }}>
                        🏷️ Client Discount Rates (%)
                      </div>
                      <span style={{ fontSize: '10px', color: '#a78bfa', background: 'rgba(167, 139, 250, 0.15)', padding: '1px 6px', borderRadius: '4px', fontWeight: 600 }}>
                        Preservation
                      </span>
                    </div>
                    <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px' }}>
                      Set client-specific discount rates for this LLC (e.g. MCS: 30%, Expert: 25%). The rate will be applied to the Approval Amount on work orders to display the <strong>Discounted Approval amount</strong>.
                    </p>

                    {/* Existing Client Discounts List */}
                    {editClientDiscounts.length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
                        {editClientDiscounts.map((cd, index) => (
                          <div
                            key={cd.client_id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '10px',
                              padding: '8px 12px',
                              background: 'var(--bg-primary)',
                              border: '1px solid var(--border-primary)',
                              borderRadius: 'var(--radius-sm)',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: '140px' }}>
                              <span style={{ fontSize: '14px' }}>🏢</span>
                              <strong style={{ fontSize: '13px', color: 'var(--text-primary)' }}>{cd.client_name}</strong>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="0.01"
                                  className="form-input form-input-sm"
                                  style={{ width: '80px', textAlign: 'right', fontWeight: 600 }}
                                  value={cd.discount_rate}
                                  onChange={e => {
                                    const val = parseFloat(e.target.value);
                                    setEditClientDiscounts(prev => prev.map((item, i) => i === index ? { ...item, discount_rate: isNaN(val) ? 0 : val } : item));
                                  }}
                                  onBlur={e => {
                                    const val = parseFloat(e.target.value);
                                    handleUpdateClientDiscountRate(index, val, cd);
                                  }}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      (e.target as HTMLInputElement).blur();
                                    }
                                  }}
                                />
                                <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>%</span>
                              </div>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ color: 'var(--danger)', padding: '2px 6px', fontSize: '14px' }}
                                onClick={() => handleRemoveClientDiscount(index, cd)}
                                title="Remove discount"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div style={{ padding: '10px 12px', background: 'var(--bg-primary)', borderRadius: 'var(--radius-sm)', border: '1px dashed var(--border-secondary)', marginBottom: '12px', fontSize: '12px', color: 'var(--text-muted)', textAlign: 'center' }}>
                        No client discounts configured for this LLC yet.
                      </div>
                    )}

                    {/* Add new Client Discount row */}
                    {(() => {
                      const clientList = preservationClients.length > 0 ? preservationClients : availableClients;
                      const unassignedClients = clientList.filter(
                        ac => !editClientDiscounts.some(cd => Number(cd.client_id) === Number(ac.id))
                      );
                      return unassignedClients.length > 0 ? (
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', paddingTop: '10px', borderTop: '1px solid var(--border-primary)' }}>
                          <select
                            className="form-select form-input-sm"
                            style={{ flex: 1, minWidth: '150px' }}
                            value={newClientSelectId}
                            onChange={e => setNewClientSelectId(e.target.value)}
                          >
                            <option value="">Select Client to Add...</option>
                            {unassignedClients.map(ac => (
                              <option key={ac.id} value={ac.id}>{ac.name}</option>
                            ))}
                          </select>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.01"
                              placeholder="Rate %"
                              className="form-input form-input-sm"
                              style={{ width: '85px', textAlign: 'right' }}
                              value={newClientDiscountRate}
                              onChange={e => setNewClientDiscountRate(e.target.value)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleAddClientDiscount();
                                }
                              }}
                            />
                            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>%</span>
                          </div>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={!newClientSelectId || newClientDiscountRate === '' || discountSubmitting}
                            onClick={handleAddClientDiscount}
                          >
                            {discountSubmitting ? 'Adding...' : '+ Add Client Discount'}
                          </button>
                        </div>
                      ) : (
                        <div style={{ paddingTop: '8px', fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                          ✓ All available Preservation clients have configured discounts.
                        </div>
                      );
                    })()}
                  </div>
                )}

                <div className="form-group">
                  <label className="form-label">Assigned CRO Team</label>
                  <select
                    className="form-select"
                    value={editTeamId}
                    onChange={e => setEditTeamId(e.target.value)}
                  >
                    <option value="">No Team Assigned</option>
                    {availableTeams.map(t => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    Assigning a team allows all members of that team to work on this LLC's orders.
                  </span>
                </div>

                <div style={{ marginTop: '16px', padding: '14px', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-secondary)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span>⚡</span> PPW Job Note Automation
                    </div>
                    <span style={{
                      fontSize: '10px',
                      color: editPpwAutomationEnabled ? '#10b981' : 'var(--text-muted)',
                      background: editPpwAutomationEnabled ? 'rgba(16, 185, 129, 0.15)' : 'var(--bg-primary)',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      fontWeight: 600,
                      border: `1px solid ${editPpwAutomationEnabled ? 'rgba(16, 185, 129, 0.3)' : 'var(--border-primary)'}`
                    }}>
                      {editPpwAutomationEnabled ? 'Active' : 'Disabled'}
                    </span>
                  </div>
                  <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px' }}>
                    Whenever a comment is posted on this LLC&apos;s work orders, WinGrow will automatically push the comment to the external automation server with the WO number and LLC name to update as a Job Note in PPW.
                  </p>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', marginBottom: '10px', fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    <input
                      type="checkbox"
                      checked={editPpwAutomationEnabled}
                      onChange={e => setEditPpwAutomationEnabled(e.target.checked)}
                      style={{ width: '16px', height: '16px', accentColor: 'var(--accent-primary)' }}
                    />
                    <span>Enable PPW Job Note Automation for {editName || 'this LLC'}</span>
                  </label>

                  {editPpwAutomationEnabled && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '10px', borderTop: '1px solid var(--border-primary)' }}>
                      <div>
                        <label className="form-label" style={{ fontSize: '12px', margin: '0 0 4px' }}>
                          Custom Automation Webhook Endpoint URL (Optional)
                        </label>
                        <input
                          type="url"
                          className="form-input form-input-sm"
                          placeholder="e.g. http://192.168.0.22:5000/api/webhook/job-note (Leave empty to use Global URL)"
                          value={editPpwWebhookUrl}
                          onChange={e => setEditPpwWebhookUrl(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="form-label" style={{ fontSize: '12px', margin: '0 0 4px' }}>
                          Custom Automation API Key (Optional)
                        </label>
                        <input
                          type="password"
                          className="form-input form-input-sm"
                          placeholder="e.g. wb_... (Leave empty to use Global API Key)"
                          value={editPpwApiKey}
                          onChange={e => setEditPpwApiKey(e.target.value)}
                        />
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          {globalPpwWebhookUrl ? `Fallback: Global URL (${globalPpwWebhookUrl.length > 35 ? globalPpwWebhookUrl.substring(0, 35) + '...' : globalPpwWebhookUrl})` : '⚠️ No Global URL configured yet.'}
                        </span>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{ fontSize: '11px', padding: '3px 10px' }}
                          disabled={testingPpw || (!editPpwWebhookUrl.trim() && !globalPpwWebhookUrl)}
                          onClick={() => handleTestPpwEndpoint(editPpwWebhookUrl.trim() || globalPpwWebhookUrl, editName, editPpwApiKey.trim() || globalPpwApiKey)}
                        >
                          {testingPpw ? 'Pinging...' : '⚡ Test Connection'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div style={{ marginTop: '16px', padding: '12px', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-secondary)' }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px' }}>
                    📊 Associated Work Orders
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    Currently linked to <strong style={{ color: 'var(--text-primary)' }}>{editLlc.wo_count || 0}</strong> work order(s).
                    {editLlc.wo_count && editLlc.wo_count > 0 ? (
                      <span style={{ display: 'block', marginTop: '4px', color: 'var(--text-secondary)' }}>
                        ℹ️ If deleted, the LLC reference will be cleanly detached from existing work orders without deleting the orders themselves.
                      </span>
                    ) : (
                      <span style={{ display: 'block', marginTop: '4px', color: 'var(--text-muted)' }}>
                        No work orders currently linked to this entity.
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ marginTop: '16px', padding: '14px', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-secondary)' }}>
                  <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px', fontSize: '13px' }}>
                    🕵️ Assigned CRO Team Members
                  </div>
                  <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '10px' }}>
                    Select CROs who manage work orders routed to this LLC.
                  </p>

                  {availableCros.length === 0 ? (
                    <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>No active CRO users found.</p>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '8px', maxHeight: '180px', overflowY: 'auto' }}>
                      {availableCros.map(c => {
                        const checked = editCroIds.includes(c.id);
                        return (
                          <label
                            key={c.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '10px',
                              padding: '8px 12px',
                              borderRadius: 'var(--radius-sm)',
                              background: checked ? 'var(--accent-primary-light)' : 'var(--bg-primary)',
                              border: checked ? '1px solid var(--accent-primary)' : '1px solid var(--border-secondary)',
                              cursor: 'pointer',
                              fontSize: '13px',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCroSelection(c.id, true)}
                              style={{ accentColor: 'var(--accent-primary)' }}
                            />
                            <div>
                              <strong>🕵️ {c.name}</strong>
                              <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginLeft: '6px' }}>({c.email})</span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="modal-footer" style={{ display: 'flex', justifyContent: 'space-between' }}>
                {userIsHod ? (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => handleDeleteLlc(editLlc)}
                    title="Permanently delete LLC (HOD only)"
                  >
                    🗑️ Delete LLC
                  </button>
                ) : <div />}

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setEditLlc(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={editSubmitting}>
                    {editSubmitting ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* QUICK MANAGE CRO TEAM MODAL */}
      {/* ========================================================================= */}
      {teamModalLlc && (
        <div className="modal-overlay" onClick={() => setTeamModalLlc(null)}>
          <div className="modal" style={{ maxWidth: '520px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0 }}>Assign CRO Team: {teamModalLlc.name}</h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Quick CRO team assignment</span>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setTeamModalLlc(null)}>✕</button>
            </div>
            <form onSubmit={handleSaveTeam}>
              <div className="modal-body">
                <p style={{ color: 'var(--text-muted)', fontSize: '13px', marginBottom: '16px' }}>
                  Select the CRO team members who manage Work Orders for <strong>{teamModalLlc.name}</strong>.
                </p>

                {availableCros.length === 0 ? (
                  <div className="empty-state" style={{ padding: '16px' }}>
                    <p>No active CRO users found. Create CRO accounts in the Users section first.</p>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '250px', overflowY: 'auto' }}>
                    {availableCros.map(c => {
                      const checked = selectedCroIds.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '12px',
                            padding: '10px 14px',
                            borderRadius: 'var(--radius-sm)',
                            border: checked ? '1px solid var(--accent-primary)' : '1px solid var(--border-secondary)',
                            background: checked ? 'var(--accent-primary-light)' : 'var(--bg-tertiary)',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCroSelection(c.id, false)}
                            style={{ width: '16px', height: '16px', accentColor: 'var(--accent-primary)', cursor: 'pointer' }}
                          />
                          <div style={{ flex: 1 }}>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '14px' }}>
                              🕵️ {c.name}
                            </div>
                            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                              {c.email}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setTeamModalLlc(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={teamSubmitting}>
                  {teamSubmitting ? 'Saving Team...' : `Save Team (${selectedCroIds.length})`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* VIEW LLC WORK ORDERS MODAL */}
      {/* ========================================================================= */}
      {woModalLlc && (
        <div className="modal-overlay" onClick={() => setWoModalLlc(null)}>
          <div
            className="modal modal-lg"
            onClick={e => e.stopPropagation()}
            style={{ maxWidth: '1120px', width: '95vw', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}
          >
            {/* Modal Header */}
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '24px' }}>🏛️</span>
                <div>
                  <h3 style={{ margin: 0 }}>
                    {woModalLlc.name} — Work Orders
                  </h3>
                  <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)' }}>
                    {woModalLoading
                      ? 'Loading work orders...'
                      : `${llcWorkOrders.length} work order${llcWorkOrders.length !== 1 ? 's' : ''} assigned to this LLC entity`}
                  </p>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Link
                  href={`/work-orders?llc_id=${woModalLlc.id}`}
                  className="btn btn-sm btn-primary"
                  title="Open in full Work Orders page with complete filters and sorting"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                >
                  Open in Work Orders Page ↗
                </Link>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setWoModalLlc(null)}
                  style={{ fontSize: '18px', padding: '4px 8px', lineHeight: 1 }}
                  title="Close modal"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="modal-body" style={{ flex: 1, overflowY: 'auto', padding: 'var(--space-md) var(--space-lg)' }}>
              {/* Quick stats & search bar */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: 'var(--space-md)' }}>
                {/* Search Bar */}
                <div className="search-bar" style={{ flex: 1, minWidth: '240px', maxWidth: '400px' }}>
                  <span className="search-icon">🔍</span>
                  <input
                    type="text"
                    placeholder="Search WO#, client, address, status, BDO..."
                    value={woModalSearch}
                    onChange={e => setWoModalSearch(e.target.value)}
                  />
                  {woModalSearch && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '0 6px', fontSize: '11px' }}
                      onClick={() => setWoModalSearch('')}
                    >
                      ✕
                    </button>
                  )}
                </div>

                {/* Status distribution chips */}
                {!woModalLoading && llcWorkOrders.length > 0 && (
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', fontSize: '11px' }}>
                    <span className="tag" style={{ background: 'rgba(99, 102, 241, 0.15)', color: 'var(--accent-primary-hover)' }}>
                      Total: <strong>{llcWorkOrders.length}</strong>
                    </span>
                    <span className="tag" style={{ background: 'rgba(59, 130, 246, 0.15)', color: '#60a5fa' }}>
                      Active: <strong>{llcWorkOrders.filter(w => !['Paid & Closed', 'Closed'].includes(w.status)).length}</strong>
                    </span>
                    <span className="tag" style={{ background: 'rgba(34, 197, 94, 0.15)', color: '#4ade80' }}>
                      Closed: <strong>{llcWorkOrders.filter(w => ['Paid & Closed', 'Closed'].includes(w.status)).length}</strong>
                    </span>
                    {llcWorkOrders.some(w => w.priority === 'Urgent') && (
                      <span className="tag" style={{ background: 'rgba(239, 68, 68, 0.15)', color: '#f87171' }}>
                        Urgent: <strong>{llcWorkOrders.filter(w => w.priority === 'Urgent').length}</strong>
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Table / Empty State */}
              {woModalLoading ? (
                <div className="loading-spinner" style={{ padding: 'var(--space-2xl) 0' }}>
                  <div className="spinner" />
                </div>
              ) : llcWorkOrders.length === 0 ? (
                <div className="empty-state" style={{ padding: 'var(--space-xl) 0' }}>
                  <div className="icon">📋</div>
                  <h3>No work orders found</h3>
                  <p>There are no work orders currently associated with <strong>{woModalLlc.name}</strong>.</p>
                  {isAdmin(user.role) && (
                    <Link
                      href={`/work-orders/new?llc_id=${woModalLlc.id}`}
                      className="btn btn-primary btn-sm"
                      style={{ marginTop: '12px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                      + Create New Work Order
                    </Link>
                  )}
                </div>
              ) : (
                (() => {
                  const filtered = llcWorkOrders.filter(w => {
                    if (!woModalSearch.trim()) return true;
                    const q = woModalSearch.toLowerCase();
                    return (
                      w.wo_number?.toLowerCase().includes(q) ||
                      w.client_name?.toLowerCase().includes(q) ||
                      w.address?.toLowerCase().includes(q) ||
                      w.status?.toLowerCase().includes(q) ||
                      w.priority?.toLowerCase().includes(q) ||
                      w.bdo_name?.toLowerCase().includes(q) ||
                      w.cro_name?.toLowerCase().includes(q)
                    );
                  });

                  if (filtered.length === 0) {
                    return (
                      <div className="empty-state" style={{ padding: 'var(--space-lg) 0' }}>
                        <div className="icon">🔍</div>
                        <h4>No matching work orders</h4>
                        <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                          No work orders matched &quot;{woModalSearch}&quot;.
                        </p>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setWoModalSearch('')}
                          style={{ marginTop: '8px' }}
                        >
                          Clear Search
                        </button>
                      </div>
                    );
                  }

                  const mSort = multiSort.getSortState('llc_wo_modal');
                  const sortedModalWos = multiSort.sortItems('llc_wo_modal', filtered, {
                    wo_number: (w) => w.wo_number,
                    client_name: (w) => w.client_name || '',
                    work_type: (w) => w.work_type || 'Bid Request',
                    address: (w) => w.address || '',
                    status: (w) => w.status,
                    priority: (w) => w.priority,
                    bdo_name: (w) => w.bdo_name || '',
                    cro_name: (w) => w.cro_name || '',
                    due_date: (w) => w.due_date,
                  });

                  const totalPages = Math.max(1, Math.ceil(sortedModalWos.length / woModalPageSize));
                  const paginated = sortedModalWos.slice((woModalPage - 1) * woModalPageSize, woModalPage * woModalPageSize);

                  return (
                    <div>
                      <div className="table-responsive" style={{ maxHeight: '55vh', overflowY: 'auto' }}>
                        <table className="table-compact">
                          <thead>
                            <tr>
                              <SortableTh label="WO Number" columnKey="wo_number" sortKey={mSort.key} sortDirection={mSort.direction} sortCriteria={mSort.criteria} onSort={(k) => multiSort.handleSort('llc_wo_modal', k)} style={{ width: '130px' }} />
                              <SortableTh label="Client" columnKey="client_name" sortKey={mSort.key} sortDirection={mSort.direction} sortCriteria={mSort.criteria} onSort={(k) => multiSort.handleSort('llc_wo_modal', k)} style={{ width: '110px' }} />
                              <SortableTh label="Work Type" columnKey="work_type" sortKey={mSort.key} sortDirection={mSort.direction} sortCriteria={mSort.criteria} onSort={(k) => multiSort.handleSort('llc_wo_modal', k)} style={{ width: '110px' }} />
                              <SortableTh label="Address" columnKey="address" sortKey={mSort.key} sortDirection={mSort.direction} sortCriteria={mSort.criteria} onSort={(k) => multiSort.handleSort('llc_wo_modal', k)} style={{ width: '180px' }} />
                              <SortableTh label="Status" columnKey="status" sortKey={mSort.key} sortDirection={mSort.direction} sortCriteria={mSort.criteria} onSort={(k) => multiSort.handleSort('llc_wo_modal', k)} style={{ width: '120px' }} />
                              <SortableTh label="Priority" columnKey="priority" sortKey={mSort.key} sortDirection={mSort.direction} sortCriteria={mSort.criteria} onSort={(k) => multiSort.handleSort('llc_wo_modal', k)} style={{ width: '85px' }} />
                              <SortableTh label="BDO" columnKey="bdo_name" sortKey={mSort.key} sortDirection={mSort.direction} sortCriteria={mSort.criteria} onSort={(k) => multiSort.handleSort('llc_wo_modal', k)} style={{ width: '110px' }} />
                              <SortableTh label="CRO" columnKey="cro_name" sortKey={mSort.key} sortDirection={mSort.direction} sortCriteria={mSort.criteria} onSort={(k) => multiSort.handleSort('llc_wo_modal', k)} style={{ width: '110px' }} />
                              <SortableTh label="Due Date" columnKey="due_date" sortKey={mSort.key} sortDirection={mSort.direction} sortCriteria={mSort.criteria} onSort={(k) => multiSort.handleSort('llc_wo_modal', k)} style={{ width: '100px' }} />
                              <th style={{ width: '70px', textAlign: 'center' }}>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {paginated.map(wo => (
                            <tr key={wo.id}>
                              <td>
                                <Link
                                  href={`/work-orders/${wo.id}`}
                                  className="wo-number"
                                  title={`Open ${wo.wo_number}`}
                                  style={{ fontWeight: 600 }}
                                >
                                  {wo.wo_number}
                                </Link>
                              </td>
                              <td>
                                <span style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '12px' }}>
                                  {wo.client_name || '—'}
                                </span>
                              </td>
                              <td>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', alignItems: 'flex-start' }}>
                                  <span className="work-type-badge" style={{ fontSize: '10.5px', padding: '1px 6px' }}>
                                    {wo.work_type || 'Bid Request'}
                                  </span>
                                  {wo.invoice_amount != null && (
                                    <span className="invoice-amount-badge" style={{ fontSize: '10.5px', padding: '1px 6px' }}>
                                      ${Number(wo.invoice_amount).toFixed(2)}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td>
                                <span
                                  className="text-truncate"
                                  style={{ maxWidth: '170px', fontSize: '12px', display: 'block' }}
                                  title={wo.address}
                                >
                                  {wo.address}
                                </span>
                              </td>
                              <td>
                                <span className="status-badge" data-status={wo.status} style={{ fontSize: '11px', padding: '2px 8px' }}>
                                  {wo.status}
                                </span>
                              </td>
                              <td>
                                <span className="priority-badge" data-priority={wo.priority} style={{ fontSize: '11px' }}>
                                  {wo.priority}
                                </span>
                              </td>
                              <td>
                                <BdoBadge name={wo.bdo_name} />
                              </td>
                              <td>
                                <span style={{ fontSize: '12px', color: wo.cro_name ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                                  {wo.cro_name || '—'}
                                </span>
                              </td>
                              <td style={{ fontSize: '11.5px', whiteSpace: 'nowrap' }}>
                                {wo.due_date ? new Date(wo.due_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                <Link
                                  href={`/work-orders/${wo.id}`}
                                  className="btn btn-sm btn-ghost"
                                  style={{ padding: '2px 8px', fontSize: '11px' }}
                                  title="View Work Order details"
                                >
                                  View
                                </Link>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <Pagination
                      currentPage={woModalPage}
                      totalPages={totalPages}
                      totalItems={filtered.length}
                      pageSize={woModalPageSize}
                      onPageChange={setWoModalPage}
                      onPageSizeChange={setWoModalPageSize}
                      pageSizeOptions={[10, 15, 25, 50]}
                      itemName="work orders"
                      compact
                      style={{ borderRadius: '0 0 var(--radius-md) var(--radius-md)', border: '1px solid var(--border-secondary)', borderTop: 'none' }}
                    />
                  </div>
                  );
                })()
              )}
            </div>

            {/* Modal Footer */}
            <div className="modal-footer" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                Viewing work orders for LLC <strong>{woModalLlc.name}</strong>
              </span>
              <div style={{ display: 'flex', gap: '8px' }}>
                <Link
                  href={`/work-orders?llc_id=${woModalLlc.id}`}
                  className="btn btn-secondary btn-sm"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  Open in Full Work Orders Page ↗
                </Link>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setWoModalLlc(null)}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* GLOBAL PPW AUTOMATION SETTINGS MODAL */}
      {/* ========================================================================= */}
      {showGlobalPpwModal && (
        <div className="modal-overlay" onClick={() => setShowGlobalPpwModal(false)}>
          <div className="modal" style={{ maxWidth: '640px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>⚡</span> Global PPW Job Note Automation Settings
                </h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Configure external server endpoint to receive work order comments and update PPW Job Notes
                </span>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowGlobalPpwModal(false)}>✕</button>
            </div>

            <div className="modal-body" style={{ maxHeight: '72vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ padding: '12px 14px', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-secondary)', fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                <strong style={{ color: 'var(--text-primary)' }}>How this works:</strong> Whenever a comment is posted in any work order, WinGrow pushes a JSON payload with <code>wo_number</code>, <code>llc_name</code>, <code>comment</code>, author info, and metadata to your external automation server. Your external script receives this and creates the Job Note in Property Preservation Wizard (PPW).
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Global Automation Server Webhook URL *</label>
                <input
                  type="url"
                  className="form-input"
                  placeholder="e.g. http://192.168.1.100:8000/api/ppw/job-note or https://automation.domain.com/webhook"
                  value={globalPpwWebhookUrl}
                  onChange={e => setGlobalPpwWebhookUrl(e.target.value)}
                />
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  This URL will be used by all LLCs that have PPW automation enabled unless an LLC specifies its own custom URL.
                </span>
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Optional API Secret / Auth Token</label>
                <input
                  type="password"
                  className="form-input"
                  placeholder="Optional token sent as x-api-key and Bearer token headers"
                  value={globalPpwApiKey}
                  onChange={e => setGlobalPpwApiKey(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={testingPpw || !globalPpwWebhookUrl.trim()}
                  onClick={() => handleTestPpwEndpoint(globalPpwWebhookUrl)}
                >
                  {testingPpw ? 'Sending Ping...' : '⚡ Test Connection / Ping'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={savingGlobalPpw}
                  onClick={handleSaveGlobalPpw}
                >
                  {savingGlobalPpw ? 'Saving...' : '💾 Save Global Settings'}
                </button>
              </div>

              {/* LLC Coverage Overview */}
              <div style={{ marginTop: '8px' }}>
                <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '8px' }}>
                  🏛️ LLC Automation Coverage Status
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '180px', overflowY: 'auto', padding: '8px', background: 'var(--bg-primary)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-primary)' }}>
                  {llcs.map(l => (
                    <div key={l.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px', background: 'var(--bg-tertiary)', borderRadius: '4px', fontSize: '12px' }}>
                      <div>
                        <strong>{l.name}</strong>
                        {l.ppw_webhook_url && (
                          <span style={{ fontSize: '10px', color: '#60a5fa', marginLeft: '6px' }}>(Custom URL)</span>
                        )}
                      </div>
                      <button
                        type="button"
                        className={`btn btn-xs ${l.ppw_automation_enabled === 1 ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ fontSize: '11px', padding: '2px 8px' }}
                        onClick={() => handleToggleLlcPpw(l, l.ppw_automation_enabled !== 1)}
                      >
                        {l.ppw_automation_enabled === 1 ? '✓ Active' : 'Off'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Recent Outbound PPW Push Logs */}
              {ppwLogs.length > 0 && (
                <div style={{ marginTop: '8px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '8px' }}>
                    📋 Recent Outbound Dispatch Logs
                  </div>
                  <div style={{ maxHeight: '160px', overflowY: 'auto', fontSize: '11px', border: '1px solid var(--border-primary)', borderRadius: 'var(--radius-sm)' }}>
                    {(() => {
                      const lSort = multiSort.getSortState('llc_ppw_logs');
                      const sortedLogs = multiSort.sortItems('llc_ppw_logs', ppwLogs, {
                        created_at: (log: any) => log.created_at,
                        wo_number: (log: any) => log.wo_number || `#${log.wo_id}`,
                        llc_name: (log: any) => log.llc_name || '',
                        status: (log: any) => (log.success === 1 ? `OK (${log.response_status || 200})` : log.error_message || 'Failed'),
                      });
                      return (
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr style={{ background: 'var(--bg-tertiary)', textAlign: 'left', color: 'var(--text-muted)' }}>
                          <SortableTh label="Time" columnKey="created_at" sortKey={lSort.key} sortDirection={lSort.direction} sortCriteria={lSort.criteria} onSort={(k) => multiSort.handleSort('llc_ppw_logs', k)} style={{ padding: '6px 8px' }} />
                          <SortableTh label="WO #" columnKey="wo_number" sortKey={lSort.key} sortDirection={lSort.direction} sortCriteria={lSort.criteria} onSort={(k) => multiSort.handleSort('llc_ppw_logs', k)} style={{ padding: '6px 8px' }} />
                          <SortableTh label="LLC" columnKey="llc_name" sortKey={lSort.key} sortDirection={lSort.direction} sortCriteria={lSort.criteria} onSort={(k) => multiSort.handleSort('llc_ppw_logs', k)} style={{ padding: '6px 8px' }} />
                          <SortableTh label="Status" columnKey="status" sortKey={lSort.key} sortDirection={lSort.direction} sortCriteria={lSort.criteria} onSort={(k) => multiSort.handleSort('llc_ppw_logs', k)} style={{ padding: '6px 8px' }} />
                        </tr>
                      </thead>
                      <tbody>
                        {sortedLogs.map((log: any) => (
                          <tr key={log.id} style={{ borderTop: '1px solid var(--border-secondary)' }}>
                            <td style={{ padding: '4px 8px', color: 'var(--text-secondary)' }}>{log.created_at}</td>
                            <td style={{ padding: '4px 8px', fontWeight: 600 }}>{log.wo_number || `#${log.wo_id}`}</td>
                            <td style={{ padding: '4px 8px' }}>{log.llc_name || '—'}</td>
                            <td style={{ padding: '4px 8px' }}>
                              <span style={{
                                color: log.success === 1 ? '#10b981' : '#ef4444',
                                fontWeight: 600,
                              }}>
                                {log.success === 1 ? `✓ OK (${log.response_status || 200})` : `✕ ${log.error_message || 'Failed'}`}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                      );
                    })()}
                  </div>
                </div>
              )}
            </div>

            <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowGlobalPpwModal(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {docModalLlc && (
        <LlcDocumentsModal
          llcId={docModalLlc.id}
          llcName={docModalLlc.name}
          department={docModalLlc.department}
          onClose={() => setDocModalLlc(null)}
          onUpdated={fetchLlcs}
        />
      )}

      {toast && (
        <div className="toast-container">
          <div className={`toast toast-${toast.type}`}>
            {toast.type === 'success' ? '✅' : toast.type === 'info' ? 'ℹ️' : '❌'} {toast.message}
          </div>
        </div>
      )}
    </>
  );
}
