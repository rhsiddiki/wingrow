'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth, isAdmin, isHod } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import Link from 'next/link';
import * as XLSX from 'xlsx';
import { useTableSort } from '@/lib/tableSort';
import { SortableTh } from '@/components/SortableTh';
import AddressHistoryModal from '@/components/AddressHistoryModal';
import { BdoBadge } from '@/components/BdoBadge';
import Pagination, { usePagination } from '@/components/Pagination';
import { formatUtcMinus5Date, formatUtcMinus5DateTime, getUtcMinus5DateStr } from '@/lib/timezone';
import { WORK_ORDER_TYPES } from '@/lib/workOrderTypes';

type WorkOrder = {
  id: number;
  wo_number: string;
  address: string;
  state?: string | null;
  client_name: string;
  llc_name: string;
  bdo_name: string;
  cro_name: string;
  priority: string;
  status: string;
  due_date: string;
  initial_due_date?: string | null;
  ecd_date?: string | null;
  rfo_date: string;
  updated_at: string;
  department?: string;
  work_type?: string;
  invoice_amount?: number | null;
  contractor_payment?: number | null;
  client_invoice_amount?: number | null;
  bid_count?: number | null;
  bid_amount?: number | null;
  in_field_submitted?: number;
  parent_wo_id?: number | null;
  parent_wo_number?: string | null;
  child_count?: number | null;
  child_scope?: string | null;
  cancellation_status?: string | null;
  cancellation_reason?: string | null;
  issue_type?: string | null;
  issue_reason?: string | null;
  llc_id?: number | null;
  vendor_name?: string | null;
  vendor_phone?: string | null;
  contractor_name?: string | null;
  contractor_phone?: string | null;
  preservation_contractor_id?: number | null;
};

type PreservationContractor = {
  id: number;
  llc_id: number;
  llc_name?: string | null;
  name: string;
  phone?: string | null;
  address?: string | null;
  status: string;
};

type GroupByKey =
  | 'none'
  | 'status'
  | 'llc_name'
  | 'client_name'
  | 'bdo_name'
  | 'cro_name'
  | 'contractor_name'
  | 'state'
  | 'work_type'
  | 'priority'
  | 'due_date';

type BulkModalType = 'assign' | 'reassign' | 'cancel' | null;

type BulkActionResult = {
  success?: boolean;
  action?: string;
  mode?: string;
  succeededCount: number;
  skippedCount: number;
  message: string;
  skipped?: Array<{ id: number; wo_number: string | null; reason: string }>;
};

const GROUP_BY_OPTIONS: Array<{ value: GroupByKey; label: string }> = [
  { value: 'none', label: 'No Grouping' },
  { value: 'status', label: 'Status' },
  { value: 'llc_name', label: 'LLC Entity' },
  { value: 'client_name', label: 'Client' },
  { value: 'bdo_name', label: 'Assigned BDO' },
  { value: 'cro_name', label: 'Assigned CRO' },
  { value: 'contractor_name', label: 'Contractor' },
  { value: 'state', label: 'State' },
  { value: 'work_type', label: 'Work Type' },
  { value: 'priority', label: 'Priority' },
  { value: 'due_date', label: 'Due Date' },
];

const PRIORITY_RANK: Record<string, number> = {
  Urgent: 1,
  High: 2,
  Medium: 3,
  Low: 4,
};

const DEFAULT_GROUP_ROW_LIMIT = 50;

type LLC = {
  id: number;
  name: string;
};

type Client = {
  id: number;
  name: string;
};

const US_STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA',
  'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
  'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ',
  'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
  'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY'
];

const STATUSES = [
  'all',
  'Cancellation Requested',
  'Pending RFO',
  'In field Submission',
  'Need to Assign',
  'In Progress',
  'In field Submitted',
  'Saved & Follow Up',
  'Completion, Submitted, and Followup',
  'Follow Up',
  'Issue',
  'Submitted',
  'Re-Submitted',
  'Completion, Submitted Only',
  'TETP',
  'Waiting For Conjunction',
  'Submitted & No charge on V360',
  'Vendor Submitted, Holding Contractor Invoice',
  'RTV',
  'Paid & Closed',
  'Cancelled',
  'Not in Action'
];

const RD_STATUSES = [
  'all',
  'Imported',
  'Assigned',
  'Scheduled',
  'In progress',
  'RFO',
  'Closed'
];

export default function WorkOrdersPage() {
  const { user } = useAuth();
  const { activeDepartment, currentDepartment } = useDepartment();
  const isPreservation = !activeDepartment || activeDepartment === 'PRESERVATION' || activeDepartment === 'ALL';
  const isPreservationOnly = (activeDepartment === 'PRESERVATION' || (!activeDepartment && (!user?.department || user.department === 'PRESERVATION'))) && activeDepartment !== 'ALL';
  const roleUpper = (user?.role || '').toUpperCase();
  const canFilterBdo = Boolean(
    user && (user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER')
  );
  const showBdoFilter = canFilterBdo && isPreservationOnly;
  const canBulkContractor = isPreservationOnly && ['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER', 'CRO'].includes(roleUpper);
  const canBulkCancel = isPreservationOnly && ['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER', 'CRO'].includes(roleUpper);
  const canDirectCancel = ['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER'].includes(roleUpper);
  const showBulkSelect = isPreservationOnly;

  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [llcs, setLlcs] = useState<LLC[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [bdos, setBdos] = useState<Array<{ id: number; name: string }>>([]);
  const [bdoFilter, setBdoFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilters, setStatusFilters] = useState<string[]>([]);
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [llcFilter, setLlcFilter] = useState('all');
  const [clientFilter, setClientFilter] = useState('all');
  const [stateFilter, setStateFilter] = useState('all');
  const [workTypeFilter, setWorkTypeFilter] = useState('all');
  const [filterParam, setFilterParam] = useState('');
  const [addressFilter, setAddressFilter] = useState('');
  const [modalAddress, setModalAddress] = useState<string | null>(null);

  // Grouping state (Preservation)
  const [groupBy, setGroupBy] = useState<GroupByKey>('none');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [groupRowLimits, setGroupRowLimits] = useState<Record<string, number>>({});

  // Persistent cross-search/cross-page selection & export state (Preservation)
  const [selectedMap, setSelectedMap] = useState<Map<number, WorkOrder>>(() => new Map());
  const [showSelectedOnly, setShowSelectedOnly] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const selectedIds = useMemo(() => new Set(selectedMap.keys()), [selectedMap]);
  const selectedOrders = useMemo(() => Array.from(selectedMap.values()), [selectedMap]);
  const isSelectionMode = showBulkSelect && selectedIds.size > 0;
  const [presContractors, setPresContractors] = useState<PreservationContractor[]>([]);
  const [contractorsLoaded, setContractorsLoaded] = useState(false);
  const [bulkModal, setBulkModal] = useState<BulkModalType>(null);
  const [contractorMode, setContractorMode] = useState<'saved' | 'custom'>('saved');
  const [selectedPresContractorId, setSelectedPresContractorId] = useState<number | ''>('');
  const [contractorSearch, setContractorSearch] = useState('');
  const [onlyMatchingLlcs, setOnlyMatchingLlcs] = useState(true);
  const [customContractorName, setCustomContractorName] = useState('');
  const [customContractorPhone, setCustomContractorPhone] = useState('');
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [bulkNote, setBulkNote] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkModalError, setBulkModalError] = useState('');
  const [bulkFeedback, setBulkFeedback] = useState<BulkActionResult | null>(null);

  // localStorage key scoped by department so each dept has independent filter memory
  const storageKey = `wo_status_filters_${activeDepartment || 'ALL'}`;

  // Write to localStorage directly in handlers (not via useEffect) to avoid
  // the race condition where the persist effect runs on mount with [] and wipes saved data
  const saveStatusFilters = (filters: string[]) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem(storageKey, JSON.stringify(filters));
    }
  };

  const fetchLlcs = async () => {
    try {
      const res = await fetch('/api/llcs');
      if (res.ok) {
        const data = await res.json();
        setLlcs(data.llcs || []);
      }
    } catch {
      // ignore
    }
  };

  const fetchClients = async () => {
    try {
      const deptParam = activeDepartment && activeDepartment !== 'ALL' ? `?department=${activeDepartment}` : '';
      const res = await fetch(`/api/clients${deptParam}`);
      if (res.ok) {
        const data = await res.json();
        setClients(data.clients || []);
      }
    } catch {
      // ignore
    }
  };

  const fetchBdos = async () => {
    try {
      const res = await fetch('/api/users?department=PRESERVATION');
      if (res.ok) {
        const data = await res.json();
        setBdos(data.bdos || []);
      }
    } catch {
      // ignore
    }
  };

  const fetchPreservationContractors = useCallback(async () => {
    if (!canBulkContractor) return;
    try {
      const res = await fetch('/api/preservation/contractors');
      if (res.ok) {
        const data = await res.json();
        setPresContractors(data.contractors || []);
      }
    } catch {
      // ignore
    } finally {
      setContractorsLoaded(true);
    }
  }, [canBulkContractor]);

  useEffect(() => {
    fetchLlcs();
    fetchClients();
    if (canFilterBdo) {
      fetchBdos();
    }
    if (canBulkContractor && !contractorsLoaded) {
      fetchPreservationContractors();
    }
    if (!isPreservationOnly && bdoFilter !== 'all') {
      setBdoFilter('all');
    }
    if (!isPreservationOnly && workTypeFilter !== 'all') {
      setWorkTypeFilter('all');
    }
    if (!isPreservationOnly) {
      setSelectedMap(new Map());
      setShowSelectedOnly(false);
    }
    if (typeof window !== 'undefined') {
      if (isPreservationOnly) {
        try {
          const savedGroupBy = localStorage.getItem('wo_group_by_PRESERVATION') as GroupByKey | null;
          if (savedGroupBy && GROUP_BY_OPTIONS.some(opt => opt.value === savedGroupBy)) {
            setGroupBy(savedGroupBy);
          }
        } catch {
          // ignore
        }
      } else {
        setGroupBy('none');
      }
      const urlParams = new URLSearchParams(window.location.search);
      const urlStatus = urlParams.get('status');
      const urlPriority = urlParams.get('priority');
      const urlLlc = urlParams.get('llc_id') || urlParams.get('llc');
      const urlClient = urlParams.get('client_id') || urlParams.get('client');
      const urlBdo = urlParams.get('bdo_id') || urlParams.get('bdo') || urlParams.get('assigned_to');
      const urlState = urlParams.get('state');
      const urlWorkType = urlParams.get('work_type');
      const urlSearch = urlParams.get('search');
      const urlFilter = urlParams.get('filter');
      const urlAddress = urlParams.get('address');
      if (urlStatus && urlStatus !== 'all') {
        // URL param takes priority (dashboard click-throughs)
        setStatusFilters(urlStatus.split('|').map((s: string) => s.trim()).filter(Boolean));
      } else {
        // Restore from localStorage if no URL param
        try {
          const saved = localStorage.getItem(storageKey);
          if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed)) {
              setStatusFilters(
                parsed.map((s: string) => (s === 'No Charge in V360' ? 'Submitted & No charge on V360' : s))
              );
            }
          }
        } catch {
          // ignore parse errors
        }
      }
      if (urlPriority) setPriorityFilter(urlPriority);
      if (urlLlc) setLlcFilter(urlLlc);
      if (urlClient) setClientFilter(urlClient);
      if (urlBdo && isPreservationOnly) setBdoFilter(urlBdo);
      if (urlState) setStateFilter(urlState);
      if (urlWorkType) setWorkTypeFilter(urlWorkType);
      if (urlSearch) setSearch(urlSearch);
      if (urlFilter) setFilterParam(urlFilter);
      if (urlAddress) setAddressFilter(urlAddress);
    }
  }, [storageKey, activeDepartment, canFilterBdo, isPreservationOnly, canBulkContractor, contractorsLoaded, fetchPreservationContractors]);

  const fetchWorkOrders = useCallback(async () => {
    const params = new URLSearchParams();
    if (activeDepartment && activeDepartment !== 'ALL') params.set('department', activeDepartment);
    if (statusFilters.length > 0) params.set('status', statusFilters.join('|'));
    if (priorityFilter !== 'all') params.set('priority', priorityFilter);
    if (llcFilter !== 'all') params.set('llc_id', llcFilter);
    if (clientFilter !== 'all') params.set('client', clientFilter);
    if (showBdoFilter && bdoFilter !== 'all') params.set('bdo_id', bdoFilter);
    if (stateFilter !== 'all') params.set('state', stateFilter);
    if (workTypeFilter !== 'all') params.set('work_type', workTypeFilter);
    if (search) params.set('search', search);
    if (filterParam) params.set('filter', filterParam);
    if (addressFilter) params.set('address', addressFilter);

    const res = await fetch(`/api/work-orders?${params}`);
    const data = await res.json();
    setWorkOrders(data.workOrders || []);
    setLoading(false);
  }, [activeDepartment, statusFilters, priorityFilter, llcFilter, clientFilter, bdoFilter, showBdoFilter, stateFilter, workTypeFilter, search, filterParam, addressFilter]);

  useEffect(() => {
    fetchWorkOrders();
  }, [fetchWorkOrders]);

  // Close export dropdown on outside click or Escape
  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [exportMenuOpen]);

  // Preserve selections across searches/filters/pages; refresh snapshot data for IDs in the new result set
  useEffect(() => {
    if (workOrders.length === 0) return;
    setSelectedMap(prev => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Map(prev);
      for (const wo of workOrders) {
        if (next.has(wo.id) && next.get(wo.id) !== wo) {
          next.set(wo.id, wo);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [workOrders]);

  // Auto-exit "View Selected" mode when selection becomes empty
  useEffect(() => {
    if (selectedMap.size === 0 && showSelectedOnly) {
      setShowSelectedOnly(false);
    }
  }, [selectedMap.size, showSelectedOnly]);

  const workTypeOptions = useMemo(() => {
    const byLower = new Map<string, string>();
    for (const wt of WORK_ORDER_TYPES) {
      byLower.set(wt.toLowerCase(), wt);
    }
    for (const wo of workOrders) {
      const wt = (wo.work_type || '').trim();
      if (wt) {
        const lower = wt.toLowerCase();
        if (!byLower.has(lower)) byLower.set(lower, wt);
      }
    }
    if (workTypeFilter && workTypeFilter !== 'all') {
      const lower = workTypeFilter.trim().toLowerCase();
      if (lower && !byLower.has(lower)) byLower.set(lower, workTypeFilter.trim());
    }
    return Array.from(byLower.values()).sort((a, b) => a.localeCompare(b));
  }, [workOrders, workTypeFilter]);

  const activeTableSource = useMemo(
    () => (showSelectedOnly && selectedOrders.length > 0 ? selectedOrders : workOrders),
    [showSelectedOnly, selectedOrders, workOrders]
  );

  const {
    sortedItems: sortedWorkOrders,
    sortKey,
    sortDirection,
    handleSort,
  } = useTableSort(activeTableSource, {
    extractors: {
      client_name: (wo) => wo.client_name,
      llc_name: (wo) => wo.llc_name,
      work_type: (wo) => wo.work_type || 'Bid Request',
      bdo_name: (wo) => wo.bdo_name,
      cro_name: (wo) => wo.cro_name,
      contractor_name: (wo) => wo.contractor_name || wo.vendor_name,
      due_date: (wo) => wo.due_date ? new Date(wo.due_date).getTime() : null,
    },
  });

  const {
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,
    totalPages,
    totalItems,
    paginatedItems: paginatedWorkOrders,
    resetPage,
  } = usePagination(sortedWorkOrders, 50);

  useEffect(() => {
    resetPage();
  }, [statusFilters, priorityFilter, llcFilter, clientFilter, bdoFilter, stateFilter, workTypeFilter, search, filterParam, addressFilter, showSelectedOnly, resetPage]);

  const isGroupingActive = isPreservationOnly && groupBy !== 'none';

  const handleGroupByChange = (value: GroupByKey) => {
    setGroupBy(value);
    setCollapsedGroups({});
    setGroupRowLimits({});
    if (typeof window !== 'undefined') {
      localStorage.setItem('wo_group_by_PRESERVATION', value);
    }
  };

  const getGroupValue = useCallback((wo: WorkOrder, key: GroupByKey): string => {
    switch (key) {
      case 'status':
        return wo.status || 'Unknown';
      case 'llc_name':
        return wo.llc_name || 'No LLC';
      case 'client_name':
        return wo.client_name || 'No Client';
      case 'bdo_name':
        return wo.bdo_name || 'Unassigned';
      case 'cro_name':
        return wo.cro_name || 'Unassigned';
      case 'contractor_name':
        return (wo.contractor_name || wo.vendor_name || '').trim() || 'No Contractor';
      case 'state':
        return wo.state || 'No State';
      case 'work_type':
        return wo.work_type || 'Bid Request';
      case 'priority':
        return wo.priority || 'Unassigned';
      case 'due_date': {
        const effectiveDate = wo.ecd_date || wo.due_date;
        return effectiveDate ? String(effectiveDate).slice(0, 10) : 'No Due Date';
      }
      default:
        return 'All';
    }
  }, []);

  const EMPTY_GROUP_LABELS = new Set([
    'Unassigned',
    'No LLC',
    'No Client',
    'No Contractor',
    'No State',
    'No Due Date',
    'Unknown',
  ]);

  const groupedWorkOrders = useMemo(() => {
    if (!isGroupingActive) return [];
    const map = new Map<string, WorkOrder[]>();
    for (const wo of sortedWorkOrders) {
      const key = getGroupValue(wo, groupBy);
      const list = map.get(key);
      if (list) {
        list.push(wo);
      } else {
        map.set(key, [wo]);
      }
    }
    const entries = Array.from(map.entries()).map(([key, items]) => ({ key, items }));
    entries.sort((a, b) => {
      const aEmpty = EMPTY_GROUP_LABELS.has(a.key);
      const bEmpty = EMPTY_GROUP_LABELS.has(b.key);
      if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
      if (groupBy === 'priority') {
        const rankA = PRIORITY_RANK[a.key] ?? 99;
        const rankB = PRIORITY_RANK[b.key] ?? 99;
        if (rankA !== rankB) return rankA - rankB;
      }
      return a.key.localeCompare(b.key);
    });
    return entries;
  }, [isGroupingActive, sortedWorkOrders, groupBy, getGroupValue]);

  const visibleIdsSet = useMemo(() => new Set(workOrders.map(wo => wo.id)), [workOrders]);
  const selectedOutsideCount = useMemo(
    () => selectedOrders.filter(wo => !visibleIdsSet.has(wo.id)).length,
    [selectedOrders, visibleIdsSet]
  );
  const allMatchingSelected = useMemo(
    () => workOrders.length > 0 && workOrders.every(wo => selectedIds.has(wo.id)),
    [workOrders, selectedIds]
  );
  const hasActiveFilters = Boolean(
    search.trim() ||
    statusFilters.length > 0 ||
    priorityFilter !== 'all' ||
    llcFilter !== 'all' ||
    clientFilter !== 'all' ||
    bdoFilter !== 'all' ||
    stateFilter !== 'all' ||
    workTypeFilter !== 'all' ||
    filterParam ||
    addressFilter.trim()
  );

  const selectedLlcIds = useMemo(() => {
    const ids = new Set<number>();
    selectedOrders.forEach(wo => {
      if (wo.llc_id) ids.add(wo.llc_id);
    });
    return ids;
  }, [selectedOrders]);

  const alreadyAssignedSelected = useMemo(
    () => selectedOrders.filter(wo => Boolean((wo.contractor_name || wo.vendor_name || '').trim())),
    [selectedOrders]
  );

  const filteredModalContractors = useMemo(() => {
    const term = contractorSearch.trim().toLowerCase();
    return presContractors.filter(c => {
      if (c.status === 'Inactive') return false;
      if (onlyMatchingLlcs && selectedLlcIds.size > 0 && !selectedLlcIds.has(c.llc_id)) {
        return false;
      }
      if (!term) return true;
      return (
        c.name.toLowerCase().includes(term) ||
        (c.llc_name || '').toLowerCase().includes(term) ||
        (c.phone || '').toLowerCase().includes(term)
      );
    });
  }, [presContractors, contractorSearch, onlyMatchingLlcs, selectedLlcIds]);

  const toggleRowSelection = (wo: WorkOrder) => {
    setSelectedMap(prev => {
      const next = new Map(prev);
      if (next.has(wo.id)) {
        next.delete(wo.id);
      } else {
        next.set(wo.id, wo);
      }
      return next;
    });
  };

  const toggleGroupSelection = (items: WorkOrder[]) => {
    setSelectedMap(prev => {
      const next = new Map(prev);
      const allSelected = items.length > 0 && items.every(item => next.has(item.id));
      if (allSelected) {
        items.forEach(item => next.delete(item.id));
      } else {
        items.forEach(item => next.set(item.id, item));
      }
      return next;
    });
  };

  const currentScopeRows = isGroupingActive ? sortedWorkOrders : paginatedWorkOrders;
  const allScopeRowsSelected =
    currentScopeRows.length > 0 && currentScopeRows.every(wo => selectedIds.has(wo.id));
  const someScopeRowsSelected =
    currentScopeRows.some(wo => selectedIds.has(wo.id)) && !allScopeRowsSelected;

  const toggleSelectAllScope = () => {
    toggleGroupSelection(currentScopeRows);
  };

  const selectAllMatching = () => {
    setSelectedMap(prev => {
      const next = new Map(prev);
      workOrders.forEach(wo => next.set(wo.id, wo));
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedMap(new Map());
    setShowSelectedOnly(false);
  };

  const openBulkModal = (type: Exclude<BulkModalType, null>) => {
    if (type === 'cancel' && !canBulkCancel) return;
    if ((type === 'assign' || type === 'reassign') && !canBulkContractor) return;
    setBulkModalError('');
    setContractorSearch('');
    setSelectedPresContractorId('');
    setCustomContractorName('');
    setCustomContractorPhone('');
    setBulkNote('');
    setOverwriteExisting(false);
    setCancelReason('');
    if ((type === 'assign' || type === 'reassign') && !contractorsLoaded) {
      fetchPreservationContractors();
    }
    const matchingAvailable = presContractors.some(
      c => c.status !== 'Inactive' && selectedLlcIds.has(c.llc_id)
    );
    setOnlyMatchingLlcs(selectedLlcIds.size > 0 && matchingAvailable);
    setContractorMode(presContractors.length > 0 || !contractorsLoaded ? 'saved' : 'custom');
    setBulkModal(type);
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkModal || selectedIds.size === 0) return;
    setBulkModalError('');

    const woIds = Array.from(selectedIds);
    let payload: Record<string, unknown>;

    if (bulkModal === 'assign' || bulkModal === 'reassign') {
      const apiAction = bulkModal === 'assign' ? 'assign_contractor' : 'reassign_contractor';
      if (contractorMode === 'saved') {
        if (!selectedPresContractorId) {
          setBulkModalError('Please select a contractor from the list or switch to Custom Entry.');
          return;
        }
        payload = {
          action: apiAction,
          wo_ids: woIds,
          preservation_contractor_id: Number(selectedPresContractorId),
          notes: bulkNote.trim(),
          overwrite_existing: bulkModal === 'assign' ? overwriteExisting : true,
        };
      } else {
        if (!customContractorName.trim()) {
          setBulkModalError('Please enter a contractor or crew name.');
          return;
        }
        payload = {
          action: apiAction,
          wo_ids: woIds,
          contractor_name: customContractorName.trim(),
          contractor_phone: customContractorPhone.trim() || null,
          notes: bulkNote.trim(),
          overwrite_existing: bulkModal === 'assign' ? overwriteExisting : true,
        };
      }
    } else {
      if (!cancelReason.trim()) {
        setBulkModalError('Please enter a cancellation reason.');
        return;
      }
      payload = {
        action: 'cancel',
        wo_ids: woIds,
        reason: cancelReason.trim(),
      };
    }

    setBulkSubmitting(true);
    try {
      const res = await fetch('/api/work-orders/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setBulkModalError(data?.error || 'Bulk operation failed.');
        return;
      }
      setBulkFeedback(data);
      setBulkModal(null);
      clearSelection();
      await fetchWorkOrders();
    } catch (err: any) {
      setBulkModalError(err?.message || 'Network error while executing bulk operation.');
    } finally {
      setBulkSubmitting(false);
    }
  };

  const formatDate = (d: string | null) => {
    return formatUtcMinus5Date(d);
  };

  const buildExportRows = (rows: WorkOrder[]) =>
    rows.map(wo => ({
      'WO Number': wo.wo_number || '',
      'Parent WO': wo.parent_wo_number || '',
      'Client': wo.client_name || '',
      'LLC': wo.llc_name || '',
      'Work Type': wo.work_type || 'Bid Request',
      'Approval Amount': wo.invoice_amount != null ? Number(wo.invoice_amount).toFixed(2) : '',
      'Client Invoice Amount': wo.client_invoice_amount != null ? Number(wo.client_invoice_amount).toFixed(2) : '',
      'Contractor Payment': wo.contractor_payment != null ? Number(wo.contractor_payment).toFixed(2) : '',
      'Bid Count': wo.bid_count != null ? wo.bid_count : '',
      'Bid Amount': wo.bid_amount != null ? Number(wo.bid_amount).toFixed(2) : '',
      'Address': wo.address || '',
      'State': wo.state || '',
      'Status': wo.status || '',
      'Issue Type': wo.issue_type || '',
      'Priority': wo.priority || '',
      'Assigned BDO': wo.bdo_name || 'Unassigned',
      'Assigned CRO': wo.cro_name || 'Unassigned',
      'Contractor': (wo.contractor_name || wo.vendor_name || '').trim(),
      'Contractor Phone': (wo.contractor_phone || wo.vendor_phone || '').trim(),
      'RFO Date': wo.rfo_date ? formatDate(wo.rfo_date) : '',
      'Due Date': wo.due_date ? formatDate(wo.due_date) : '',
      'ECD Date': wo.ecd_date ? formatDate(wo.ecd_date) : '',
      'Updated At (US Time)': wo.updated_at ? formatUtcMinus5DateTime(wo.updated_at, { includeSeconds: false, shortTz: true }) : '',
    }));

  const downloadWorkOrdersExport = (rows: WorkOrder[], format: 'csv' | 'xlsx', scopeLabel: string) => {
    if (!rows || rows.length === 0) return;
    const exportData = buildExportRows(rows);
    const ws = XLSX.utils.json_to_sheet(exportData);
    ws['!cols'] = [
      { wch: 16 }, { wch: 14 }, { wch: 20 }, { wch: 16 }, { wch: 20 },
      { wch: 15 }, { wch: 18 }, { wch: 17 }, { wch: 10 }, { wch: 12 },
      { wch: 36 }, { wch: 8 },  { wch: 26 }, { wch: 12 }, { wch: 10 },
      { wch: 18 }, { wch: 24 }, { wch: 20 }, { wch: 16 }, { wch: 14 },
      { wch: 14 }, { wch: 14 }, { wch: 24 },
    ];
    const dateStamp = getUtcMinus5DateStr();
    const baseName = `Preservation_Work_Orders_${scopeLabel}_${dateStamp}`;
    if (format === 'xlsx') {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Work Orders');
      XLSX.writeFile(wb, `${baseName}.xlsx`);
    } else {
      const csv = '\uFEFF' + XLSX.utils.sheet_to_csv(ws);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${baseName}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
    setExportMenuOpen(false);
  };

  const handleExportAllExisting = async (format: 'csv' | 'xlsx') => {
    setExportMenuOpen(false);
    if (!hasActiveFilters) {
      downloadWorkOrdersExport(workOrders, format, 'All');
      return;
    }
    setExporting(true);
    try {
      const res = await fetch('/api/work-orders?department=PRESERVATION');
      if (res.ok) {
        const data = await res.json();
        downloadWorkOrdersExport(data.workOrders || [], format, 'All');
      }
    } finally {
      setExporting(false);
    }
  };

  const isOverdue = (dueDate: string | null, status: string) => {
    if (!dueDate || status === 'Closed' || status === 'Paid & Closed' || status === 'Cancelled') return false;
    return dueDate.slice(0, 10) < getUtcMinus5DateStr();
  };

  if (!user) return <div className="loading-spinner"><div className="spinner" /></div>;

  return (
    <>
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <h2>Work Orders</h2>
              <span className="tag" style={{ background: `${currentDepartment.color}20`, color: currentDepartment.color, border: `1px solid ${currentDepartment.color}45`, fontWeight: 700 }}>
                {currentDepartment.icon} {currentDepartment.short_name}
              </span>
            </div>
            <p>{workOrders.length} work order{workOrders.length !== 1 ? 's' : ''} in {currentDepartment.name}</p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            {isPreservationOnly && (
              <div className="wo-export-dropdown" ref={exportMenuRef}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setExportMenuOpen(prev => !prev)}
                  disabled={exporting}
                  aria-haspopup="menu"
                  aria-expanded={exportMenuOpen}
                >
                  {exporting ? '⏳ Exporting...' : '📥 Export ▾'}
                </button>
                {exportMenuOpen && (
                  <div className="wo-export-menu" role="menu">
                    {selectedOrders.length > 0 && (
                      <div className="wo-export-menu-section">
                        <div className="wo-export-menu-label">Selected ({selectedOrders.length})</div>
                        <button
                          type="button"
                          className="wo-export-menu-item"
                          role="menuitem"
                          onClick={() => downloadWorkOrdersExport(selectedOrders, 'xlsx', `Selected_${selectedOrders.length}`)}
                        >
                          <span>📊</span> Export Selected ({selectedOrders.length}) — XLSX
                        </button>
                        <button
                          type="button"
                          className="wo-export-menu-item"
                          role="menuitem"
                          onClick={() => downloadWorkOrdersExport(selectedOrders, 'csv', `Selected_${selectedOrders.length}`)}
                        >
                          <span>📄</span> Export Selected ({selectedOrders.length}) — CSV
                        </button>
                      </div>
                    )}
                    <div className="wo-export-menu-section">
                      <div className="wo-export-menu-label">
                        {hasActiveFilters ? `Filtered List (${workOrders.length})` : `All Work Orders (${workOrders.length})`}
                      </div>
                      <button
                        type="button"
                        className="wo-export-menu-item"
                        role="menuitem"
                        disabled={workOrders.length === 0}
                        onClick={() => downloadWorkOrdersExport(workOrders, 'xlsx', hasActiveFilters ? 'Filtered' : 'All')}
                      >
                        <span>📊</span> {hasActiveFilters ? `Export Current List (${workOrders.length}) — XLSX` : `Export All Work Orders (${workOrders.length}) — XLSX`}
                      </button>
                      <button
                        type="button"
                        className="wo-export-menu-item"
                        role="menuitem"
                        disabled={workOrders.length === 0}
                        onClick={() => downloadWorkOrdersExport(workOrders, 'csv', hasActiveFilters ? 'Filtered' : 'All')}
                      >
                        <span>📄</span> {hasActiveFilters ? `Export Current List (${workOrders.length}) — CSV` : `Export All Work Orders (${workOrders.length}) — CSV`}
                      </button>
                    </div>
                    {hasActiveFilters && (
                      <div className="wo-export-menu-section">
                        <div className="wo-export-menu-label">Entire Preservation List</div>
                        <button
                          type="button"
                          className="wo-export-menu-item"
                          role="menuitem"
                          onClick={() => handleExportAllExisting('xlsx')}
                        >
                          <span>📊</span> Export All Existing WOs — XLSX
                        </button>
                        <button
                          type="button"
                          className="wo-export-menu-item"
                          role="menuitem"
                          onClick={() => handleExportAllExisting('csv')}
                        >
                          <span>📄</span> Export All Existing WOs — CSV
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            {isHod(user.role) && (
              <Link href="/admin/api-urls" className="btn btn-secondary">
                🔌 View API URLs
              </Link>
            )}
            {(isAdmin(user.role) || activeDepartment === 'RESIDENTIAL_DEVELOPMENT' || user.department === 'RESIDENTIAL_DEVELOPMENT') && (
              <Link href={activeDepartment === 'RESIDENTIAL_DEVELOPMENT' ? '/work-orders/new?department=RESIDENTIAL_DEVELOPMENT' : '/work-orders/new'} className="btn btn-primary">
                + New Work Order
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="table-container">
        <div className="table-toolbar">
          <div className="search-bar">
            <span className="search-icon">🔍</span>
            <input
              type="text"
              placeholder="Search WO#, address, client, LLC..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {/* LLC Filter Dropdown */}
            <select
              className="form-select form-input-sm"
              value={llcFilter}
              onChange={e => setLlcFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '160px' }}
              title="Filter by LLC Entity"
            >
              <option value="all">All LLC Entities</option>
              {llcs.map(l => (
                <option key={l.id} value={l.id}>
                  🏛️ {l.name}
                </option>
              ))}
            </select>

            {/* Client Filter Dropdown */}
            <select
              className="form-select form-input-sm"
              value={clientFilter}
              onChange={e => setClientFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '150px' }}
              title="Filter by Client"
            >
              <option value="all">All Clients</option>
              {clients.map(c => (
                <option key={c.id} value={c.id}>
                  💼 {c.name}
                </option>
              ))}
            </select>

            {/* BDO Member Filter Dropdown (Preservation Only: Manager, HOD & BDO Manager) */}
            {showBdoFilter && (
              <select
                className="form-select form-input-sm"
                value={bdoFilter}
                onChange={e => setBdoFilter(e.target.value)}
                style={{ width: 'auto', minWidth: '165px' }}
                title="Filter by Assigned BDO Member (Excludes Submitted Work Orders)"
              >
                <option value="all">All BDO Members</option>
                {bdos.map(b => (
                  <option key={b.id} value={b.id}>
                    👤 {b.name}
                  </option>
                ))}
              </select>
            )}

            {/* State Filter Dropdown */}
            <select
              className="form-select form-input-sm"
              value={stateFilter}
              onChange={e => setStateFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '110px' }}
              title="Filter by US State"
            >
              <option value="all">All States</option>
              {US_STATES.map(st => (
                <option key={st} value={st}>
                  📍 {st}
                </option>
              ))}
            </select>

            {/* Priority Filter Dropdown */}
            <select
              className="form-select form-input-sm"
              value={priorityFilter}
              onChange={e => setPriorityFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '130px' }}
              title="Filter by Priority"
            >
              <option value="all">All Priorities</option>
              <option value="Urgent">Urgent</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>

            {/* Work Type Filter Dropdown (Preservation Only) */}
            {isPreservationOnly && (
              <select
                className="form-select form-input-sm"
                value={workTypeFilter}
                onChange={e => setWorkTypeFilter(e.target.value)}
                style={{ width: 'auto', minWidth: '165px', maxWidth: '220px' }}
                title="Filter by Work Type"
                aria-label="Filter by Work Type"
              >
                <option value="all">All Work Types</option>
                {workTypeOptions.map(wt => (
                  <option key={wt} value={wt}>
                    📑 {wt}
                  </option>
                ))}
              </select>
            )}

            {/* Group By Dropdown (Preservation — All Users) */}
            {isPreservationOnly && (
              <select
                className="form-select form-input-sm"
                value={groupBy}
                onChange={e => handleGroupByChange(e.target.value as GroupByKey)}
                style={{ width: 'auto', minWidth: '165px' }}
                title="Group work orders in list"
                aria-label="Group work orders by"
              >
                {GROUP_BY_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    📂 {opt.value === 'none' ? 'Group By: None' : `Group: ${opt.label}`}
                  </option>
                ))}
              </select>
            )}

            {/* Active LLC Filter Indicator */}
            {llcFilter !== 'all' && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px 10px', background: 'var(--accent-primary-light)', border: '1px solid var(--border-subtle)', borderRadius: '6px', fontSize: '12px', color: 'var(--text-primary)' }}>
                <span>🏛️ LLC: <strong>{llcs.find(l => String(l.id) === String(llcFilter))?.name || 'Selected LLC'}</strong></span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '0 4px', fontSize: '13px', lineHeight: 1 }}
                  onClick={() => setLlcFilter('all')}
                  title="Clear LLC filter"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Active Client Filter Indicator */}
            {clientFilter !== 'all' && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px 10px', background: 'rgba(99, 102, 241, 0.12)', border: '1px solid rgba(99, 102, 241, 0.3)', borderRadius: '6px', fontSize: '12px', color: 'var(--text-primary)' }}>
                <span>💼 Client: <strong>{clients.find(c => String(c.id) === String(clientFilter) || c.name === clientFilter)?.name || clientFilter}</strong></span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '0 4px', fontSize: '13px', lineHeight: 1 }}
                  onClick={() => setClientFilter('all')}
                  title="Clear client filter"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Active BDO Filter Indicator */}
            {showBdoFilter && bdoFilter !== 'all' && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px 10px', background: 'rgba(139, 92, 246, 0.12)', border: '1px solid rgba(139, 92, 246, 0.3)', borderRadius: '6px', fontSize: '12px', color: 'var(--text-primary)' }}>
                <span>👤 BDO: <strong>{bdos.find(b => String(b.id) === String(bdoFilter))?.name || 'Selected BDO'}</strong> <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>(Active Only)</span></span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '0 4px', fontSize: '13px', lineHeight: 1 }}
                  onClick={() => setBdoFilter('all')}
                  title="Clear BDO filter"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Active State Filter Indicator */}
            {stateFilter !== 'all' && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px 10px', background: 'rgba(59, 130, 246, 0.12)', border: '1px solid rgba(59, 130, 246, 0.3)', borderRadius: '6px', fontSize: '12px', color: 'var(--text-primary)' }}>
                <span>📍 State: <strong>{stateFilter}</strong></span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '0 4px', fontSize: '13px', lineHeight: 1 }}
                  onClick={() => setStateFilter('all')}
                  title="Clear state filter"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Active Address Filter Indicator */}
            {addressFilter && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px 10px', background: 'var(--info-bg)', border: '1px solid rgba(59, 130, 246, 0.3)', borderRadius: '6px', fontSize: '12px', color: 'var(--text-primary)' }}>
                <span>🏠 Address: <strong>{addressFilter}</strong></span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '0 4px', fontSize: '13px', lineHeight: 1 }}
                  onClick={() => setAddressFilter('')}
                  title="Clear address filter"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Active Status Filter Indicator */}
            {statusFilters.length > 0 && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px 10px', background: 'var(--warning-bg)', border: '1px solid rgba(245, 158, 11, 0.3)', borderRadius: '6px', fontSize: '12px', color: 'var(--text-primary)' }}>
                <span>🔔 Status: <strong>{statusFilters.length === 1 ? statusFilters[0] : `${statusFilters.length} selected`}</strong></span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '0 4px', fontSize: '13px', lineHeight: 1 }}
                  onClick={() => {
                    saveStatusFilters([]);
                    setStatusFilters([]);
                    if (filterParam === 'need_to_assign' || filterParam === 'in_progress') {
                      setFilterParam('');
                    }
                  }}
                  title="Clear status filter"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Active Work Type Filter Indicator */}
            {workTypeFilter !== 'all' && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px 10px', background: 'var(--success-bg)', border: '1px solid rgba(16, 185, 129, 0.3)', borderRadius: '6px', fontSize: '12px', color: 'var(--text-primary)' }}>
                <span>📑 Type: <strong>{workTypeFilter}</strong></span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '0 4px', fontSize: '13px', lineHeight: 1 }}
                  onClick={() => setWorkTypeFilter('all')}
                  title="Clear work type filter"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Active Grouping Indicator & Expand/Collapse All Controls */}
            {isGroupingActive && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 10px', background: 'rgba(14, 165, 233, 0.12)', border: '1px solid rgba(14, 165, 233, 0.3)', borderRadius: '6px', fontSize: '12px', color: 'var(--text-primary)' }}>
                <span>
                  📂 Grouped by: <strong>{GROUP_BY_OPTIONS.find(o => o.value === groupBy)?.label}</strong>{' '}
                  <span style={{ color: 'var(--text-muted)' }}>({groupedWorkOrders.length} group{groupedWorkOrders.length === 1 ? '' : 's'})</span>
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '1px 6px', fontSize: '11px', lineHeight: 1.3 }}
                  onClick={() => setCollapsedGroups({})}
                  title="Expand all groups"
                >
                  Expand All
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '1px 6px', fontSize: '11px', lineHeight: 1.3 }}
                  onClick={() => {
                    const allCollapsed: Record<string, boolean> = {};
                    groupedWorkOrders.forEach(g => {
                      allCollapsed[g.key] = true;
                    });
                    setCollapsedGroups(allCollapsed);
                  }}
                  title="Collapse all groups"
                >
                  Collapse All
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '0 4px', fontSize: '13px', lineHeight: 1 }}
                  onClick={() => handleGroupByChange('none')}
                  title="Clear grouping"
                >
                  ✕
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Status filter chips */}
        <div style={{ padding: 'var(--space-sm) var(--space-lg)', borderBottom: '1px solid var(--border-secondary)' }}>
          <div className="filter-bar">
            {(activeDepartment === 'RESIDENTIAL_DEVELOPMENT' ? RD_STATUSES : STATUSES).map(s => {
              const isActive = s === 'all' ? statusFilters.length === 0 : statusFilters.includes(s);
              return (
                <button
                  key={s}
                  className={`filter-chip ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    if (filterParam === 'need_to_assign' || filterParam === 'in_progress') {
                      setFilterParam('');
                    }
                    if (s === 'all') {
                      saveStatusFilters([]);
                      setStatusFilters([]);
                    } else {
                      setStatusFilters(prev => {
                        const next = prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s];
                        saveStatusFilters(next);
                        return next;
                      });
                    }
                  }}
                >
                  {s === 'all' ? 'All' : s}
                </button>
              );
            })}
          </div>
        </div>

        {/* Bulk Feedback Banner */}
        {bulkFeedback && (
          <div className="wo-bulk-feedback" role="status">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
              <div>
                <strong>
                  {bulkFeedback.succeededCount > 0 ? '✅ ' : 'ℹ️ '}
                  {bulkFeedback.message}
                </strong>
                {bulkFeedback.skipped && bulkFeedback.skipped.length > 0 && (
                  <div style={{ marginTop: '6px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                    <strong>Skipped ({bulkFeedback.skipped.length}):</strong>{' '}
                    {bulkFeedback.skipped
                      .slice(0, 8)
                      .map(s => `${s.wo_number || `#${s.id}`} (${s.reason})`)
                      .join(' · ')}
                    {bulkFeedback.skipped.length > 8 && ` · +${bulkFeedback.skipped.length - 8} more`}
                  </div>
                )}
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setBulkFeedback(null)}
                title="Dismiss notice"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* Bulk Action Bar (Preservation) */}
        {showBulkSelect && selectedIds.size > 0 && (
          <div className="wo-bulk-bar">
            <div className="wo-bulk-bar-info">
              <span className="wo-bulk-count-pill">
                ☑️ {selectedIds.size} selected
              </span>
              {selectedOutsideCount > 0 && (
                <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                  ({selectedOutsideCount} outside current view)
                </span>
              )}
              <button
                type="button"
                className={`btn btn-sm ${showSelectedOnly ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setShowSelectedOnly(prev => !prev)}
                style={{ fontSize: '12px' }}
              >
                {showSelectedOnly ? '← Back to All Results' : `👁️ View Selected (${selectedIds.size})`}
              </button>
              {!showSelectedOnly && !allMatchingSelected && workOrders.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={selectAllMatching}
                  style={{ fontSize: '12px' }}
                >
                  + Select all {workOrders.length} matching
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={clearSelection}
                style={{ fontSize: '12px', color: 'var(--text-muted)' }}
              >
                Clear
              </button>
              <span className="wo-selection-mode-hint">
                Selection mode: open WO in a new tab (Ctrl/Cmd+Click or right-click).
              </span>
            </div>
            <div className="wo-bulk-bar-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => downloadWorkOrdersExport(selectedOrders, 'xlsx', `Selected_${selectedOrders.length}`)}
                title="Export selected work orders as Excel (.xlsx)"
              >
                📊 Export XLSX
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => downloadWorkOrdersExport(selectedOrders, 'csv', `Selected_${selectedOrders.length}`)}
                title="Export selected work orders as CSV"
              >
                📄 Export CSV
              </button>
              {canBulkContractor && (
                <>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => openBulkModal('assign')}
                  >
                    👷 Assign Contractor
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => openBulkModal('reassign')}
                  >
                    🔄 Reassign Contractor
                  </button>
                </>
              )}
              {canBulkCancel && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => openBulkModal('cancel')}
                >
                  🚫 {canDirectCancel ? 'Cancel WO' : 'Request Cancel'}
                </button>
              )}
            </div>
          </div>
        )}

        {loading ? (
          <div className="loading-spinner"><div className="spinner" /></div>
        ) : activeTableSource.length === 0 ? (
          <div className="empty-state">
            <div className="icon">📋</div>
            <h3>No work orders found</h3>
            <p>Try adjusting your search or filters to see more results</p>
          </div>
        ) : (
          (() => {
            const totalColumns =
              9 +
              (showBulkSelect ? 1 : 0) +
              (isPreservation ? 1 : 0) +
              (isPreservationOnly ? 1 : 0);

            const renderWorkOrderRow = (wo: WorkOrder) => {
              const isSelected = selectedIds.has(wo.id);
              const assignedContractor = (wo.contractor_name || wo.vendor_name || '').trim();
              const assignedContractorPhone = (wo.contractor_phone || wo.vendor_phone || '').trim();
              return (
                <tr
                  key={wo.id}
                  className={isSelected ? 'wo-row-selected' : undefined}
                  onClick={(e) => {
                    if (isSelectionMode) return;
                    if ((e.target as HTMLElement).closest('a,button,input,label')) return;
                    window.location.href = `/work-orders/${wo.id}`;
                  }}
                  style={{ cursor: isSelectionMode ? 'default' : 'pointer' }}
                >
                  {showBulkSelect && (
                    <td className="wo-checkbox-cell" onClick={e => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleRowSelection(wo)}
                        aria-label={`Select work order ${wo.wo_number}`}
                      />
                    </td>
                  )}
                  <td>
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Link
                          href={`/work-orders/${wo.id}`}
                          className="wo-number"
                          style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textDecoration: 'none', color: 'inherit' }}
                          title={isSelectionMode ? `${wo.wo_number} — Open in new tab (Ctrl/Cmd+Click or right-click)` : wo.wo_number}
                          onClick={e => {
                            e.stopPropagation();
                            if (isSelectionMode && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                              e.preventDefault();
                            }
                          }}
                        >
                          {wo.wo_number}
                        </Link>
                        {Boolean(wo.child_count && wo.child_count > 0) && (
                          <span style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            padding: '1px 5px',
                            borderRadius: '4px',
                            background: 'rgba(56, 189, 248, 0.15)',
                            color: '#38bdf8',
                            border: '1px solid rgba(56, 189, 248, 0.3)',
                            whiteSpace: 'nowrap'
                          }} title={`${wo.child_count} child work orders`}>
                            📁 {wo.child_count}
                          </span>
                        )}
                      </div>
                      {wo.parent_wo_number && (
                        <span style={{ fontSize: '10px', color: '#a5b4fc', marginTop: '2px' }} title={`Child work order of ${wo.parent_wo_number}`}>
                          ↳ Child of {wo.parent_wo_number}
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    <span
                      style={{ color: 'var(--text-primary)', fontWeight: 600, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                      title={wo.client_name}
                    >
                      {wo.client_name}
                    </span>
                  </td>
                  <td>
                    {wo.llc_name ? (
                      <span
                        className="tag"
                        title={wo.llc_name}
                        style={{
                          background: 'rgba(59, 130, 246, 0.1)',
                          color: 'var(--accent-primary)',
                          border: '1px solid rgba(59, 130, 246, 0.25)',
                          padding: '2px 6px',
                          borderRadius: '6px',
                          fontSize: '11px',
                          fontWeight: 500,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          maxWidth: '100%',
                          overflow: 'hidden',
                        }}
                      >
                        <span style={{ flexShrink: 0 }}>🏛️</span>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {wo.llc_name}
                        </span>
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>—</span>
                    )}
                  </td>
                  <td>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
                      <span className="work-type-badge" style={{ fontSize: '11px' }}>
                        {wo.work_type || 'Bid Request'}
                      </span>
                      {wo.department === 'RESIDENTIAL_DEVELOPMENT' ? (
                        wo.invoice_amount != null && (
                          <span className="invoice-amount-badge" style={{ fontSize: '11px' }} title="Approval Amount">
                            💵 ${Number(wo.invoice_amount).toFixed(2)}
                          </span>
                        )
                      ) : (
                        (wo.client_invoice_amount != null || wo.invoice_amount != null) && (
                          <span className="invoice-amount-badge" style={{ fontSize: '11px' }} title="Client Invoice Amount (After Discount)">
                            💵 ${Number(wo.client_invoice_amount ?? wo.invoice_amount).toFixed(2)}
                          </span>
                        )
                      )}
                      {wo.contractor_payment != null && (
                        <span style={{ fontSize: '10px', color: '#d97706', fontWeight: 600, background: 'rgba(245, 158, 11, 0.12)', padding: '1px 6px', borderRadius: '4px' }} title="Contractor Payment">
                          💼 ${Number(wo.contractor_payment).toFixed(2)}
                        </span>
                      )}
                      {wo.department !== 'RESIDENTIAL_DEVELOPMENT' && (wo.bid_count != null || wo.bid_amount != null) && (
                        <span style={{ fontSize: '10px', color: '#6366f1', fontWeight: 600, background: 'rgba(99, 102, 241, 0.12)', padding: '1px 6px', borderRadius: '4px' }} title="Bid Count & Amount">
                          🏷️ {wo.bid_count != null ? `${wo.bid_count} bids` : ''}{wo.bid_count != null && wo.bid_amount != null ? ' · ' : ''}{wo.bid_amount != null ? `$${Number(wo.bid_amount).toFixed(2)}` : ''}
                        </span>
                      )}
                    </div>
                  </td>
                  <td onClick={e => e.stopPropagation()}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', maxWidth: '100%' }}>
                      {wo.state && (
                        <span
                          style={{
                            flexShrink: 0,
                            fontSize: '10px',
                            fontWeight: 700,
                            padding: '1px 5px',
                            borderRadius: '4px',
                            background: 'rgba(59, 130, 246, 0.15)',
                            color: '#60a5fa',
                            border: '1px solid rgba(59, 130, 246, 0.3)',
                            letterSpacing: '0.5px',
                          }}
                          title={`State: ${wo.state}`}
                        >
                          {wo.state}
                        </span>
                      )}
                      {wo.address && wo.address.toLowerCase().includes('pending verification') ? (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            fontSize: '11px',
                            padding: '3px 8px',
                            borderRadius: '6px',
                            background: 'rgba(234, 179, 8, 0.12)',
                            color: '#eab308',
                            border: '1px solid rgba(234, 179, 8, 0.3)',
                            fontWeight: 500,
                            whiteSpace: 'nowrap'
                          }}
                          title="Address was not provided in the MS Teams chat message. Awaiting address verification."
                        >
                          ⚠️ Address Pending
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => setModalAddress(wo.address)}
                          style={{
                            padding: '0',
                            textAlign: 'left',
                            fontSize: '12px',
                            color: 'var(--text-primary)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            cursor: 'pointer',
                            maxWidth: '100%',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title="Click to view all work orders done at this address"
                        >
                          <span style={{ opacity: 0.7 }}>🏠</span>
                          <span style={{ textDecoration: 'underline', textDecorationColor: 'rgba(59, 130, 246, 0.4)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {wo.address}
                          </span>
                        </button>
                      )}
                    </div>
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <span className="status-badge" data-status={wo.status} title={wo.status}>
                        {wo.status}
                      </span>
                      {isPreservationOnly && wo.status === 'Issue' && (
                        <span
                          className="tag"
                          style={{
                            fontSize: '10px',
                            padding: '1px 6px',
                            borderRadius: '4px',
                            background: wo.issue_type === 'CRO'
                              ? 'rgba(239, 68, 68, 0.16)'
                              : (wo.issue_type === 'BDO' || wo.issue_type === 'Client')
                                ? 'rgba(245, 158, 11, 0.16)'
                                : 'rgba(148, 163, 184, 0.18)',
                            color: wo.issue_type === 'CRO'
                              ? '#ef4444'
                              : (wo.issue_type === 'BDO' || wo.issue_type === 'Client')
                                ? '#d97706'
                                : 'var(--text-secondary)',
                            border: `1px solid ${wo.issue_type === 'CRO'
                              ? 'rgba(239, 68, 68, 0.35)'
                              : (wo.issue_type === 'BDO' || wo.issue_type === 'Client')
                                ? 'rgba(245, 158, 11, 0.35)'
                                : 'rgba(148, 163, 184, 0.35)'}`,
                            fontWeight: 700,
                          }}
                          title={wo.issue_reason || (wo.issue_type ? `${wo.issue_type} Issue` : 'Issue type not classified yet')}
                        >
                          {wo.issue_type === 'CRO'
                            ? '🚨 CRO Issue'
                            : wo.issue_type === 'BDO'
                              ? '⚠️ BDO Issue'
                              : wo.issue_type === 'Client'
                                ? '⚠️ Client Issue'
                                : '⚠️ Unclassified'}
                        </span>
                      )}
                      {wo.cancellation_status === 'PENDING_APPROVAL' && (
                        <span
                          className="tag"
                          style={{
                            fontSize: '10px',
                            padding: '1px 6px',
                            borderRadius: '4px',
                            background: 'rgba(239, 68, 68, 0.15)',
                            color: '#ef4444',
                            border: '1px solid rgba(239, 68, 68, 0.3)',
                            fontWeight: 700,
                          }}
                          title={`Cancellation requested: ${wo.cancellation_reason || 'Pending Manager/HOD Approval'}`}
                        >
                          ⚠️ Cancel Req
                        </span>
                      )}
                      {wo.department !== 'RESIDENTIAL_DEVELOPMENT' && wo.in_field_submitted === 1 && (
                        <span
                          className="badge-in-field-submitted"
                          style={{ fontSize: '10px', padding: '1px 5px', borderRadius: '4px' }}
                          title="Was in-field submitted"
                        >
                          📍 In-Field
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    <span className="priority-badge" data-priority={wo.priority}>
                      {wo.priority}
                    </span>
                  </td>
                  {isPreservation && (
                    <td>
                      <div
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          maxWidth: '100%',
                        }}
                      >
                        <BdoBadge name={wo.bdo_name} />
                      </div>
                    </td>
                  )}
                  <td>
                    <div
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        maxWidth: '100%',
                      }}
                      title={wo.cro_name || 'Unassigned'}
                    >
                      {wo.cro_name || <span style={{ color: 'var(--text-muted)' }}>Unassigned</span>}
                    </div>
                  </td>
                  {isPreservationOnly && (
                    <td>
                      {assignedContractor ? (
                        <span
                          className="wo-contractor-badge"
                          title={`${assignedContractor}${assignedContractorPhone ? ` · ${assignedContractorPhone}` : ''}`}
                        >
                          <span style={{ flexShrink: 0 }}>👷</span>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {assignedContractor}
                          </span>
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>Unassigned</span>
                      )}
                    </td>
                  )}
                  <td>
                    <span
                      style={{
                        color: isOverdue(wo.ecd_date || wo.due_date, wo.status) ? 'var(--error)' : 'inherit',
                        fontWeight: isOverdue(wo.ecd_date || wo.due_date, wo.status) ? 600 : 400,
                        whiteSpace: 'nowrap',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                      }}
                      title={
                        wo.ecd_date
                          ? `ECD Approved: ${formatDate(wo.ecd_date)} (Initial: ${formatDate(wo.initial_due_date || wo.due_date)})`
                          : `Initial Client Due Date: ${formatDate(wo.initial_due_date || wo.due_date)}`
                      }
                    >
                      {wo.ecd_date ? (
                        <>
                          <span style={{ fontSize: '9px', fontWeight: 700, background: 'rgba(56, 189, 248, 0.15)', color: '#38bdf8', border: '1px solid rgba(56, 189, 248, 0.3)', padding: '1px 4px', borderRadius: '4px' }}>ECD</span>
                          <span>{formatDate(wo.ecd_date)}</span>
                        </>
                      ) : (
                        formatDate(wo.initial_due_date || wo.due_date)
                      )}
                      {isOverdue(wo.ecd_date || wo.due_date, wo.status) && ' ⚠️'}
                    </span>
                  </td>
                </tr>
              );
            };

            const renderGroupHeaderLabel = (groupKey: string) => {
              if (groupBy === 'status') {
                return (
                  <span className="status-badge" data-status={groupKey}>
                    {groupKey}
                  </span>
                );
              }
              if (groupBy === 'bdo_name') {
                return groupKey === 'Unassigned' ? (
                  <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>👤 Unassigned BDO</span>
                ) : (
                  <BdoBadge name={groupKey} />
                );
              }
              if (groupBy === 'priority') {
                return groupKey === 'Unassigned' ? (
                  <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>Unassigned Priority</span>
                ) : (
                  <span className="priority-badge" data-priority={groupKey}>
                    {groupKey}
                  </span>
                );
              }
              if (groupBy === 'due_date' && groupKey !== 'No Due Date') {
                return <span>📅 {formatDate(groupKey)}</span>;
              }
              return <span>{groupKey}</span>;
            };

            return (
              <>
                <div className="table-responsive">
                  <table className="table-compact">
                    <thead>
                      <tr>
                        {showBulkSelect && (
                          <th className="wo-checkbox-cell" style={{ width: '36px', minWidth: '36px' }}>
                            <input
                              type="checkbox"
                              checked={allScopeRowsSelected}
                              ref={(el) => {
                                if (el) el.indeterminate = someScopeRowsSelected;
                              }}
                              onChange={toggleSelectAllScope}
                              title={isGroupingActive ? 'Select all visible work orders' : 'Select all work orders on this page'}
                              aria-label="Select all visible work orders"
                            />
                          </th>
                        )}
                        <SortableTh
                          label="WO Number"
                          columnKey="wo_number"
                          sortKey={sortKey}
                          sortDirection={sortDirection}
                          onSort={handleSort}
                          style={{ width: '11%', minWidth: '115px' }}
                        />
                        <SortableTh
                          label="Client"
                          columnKey="client_name"
                          sortKey={sortKey}
                          sortDirection={sortDirection}
                          onSort={handleSort}
                          style={{ width: '8%', minWidth: '85px' }}
                        />
                        <SortableTh
                          label="LLC Entity"
                          columnKey="llc_name"
                          sortKey={sortKey}
                          sortDirection={sortDirection}
                          onSort={handleSort}
                          style={{ width: '10%', minWidth: '100px' }}
                        />
                        <SortableTh
                          label="Work Type"
                          columnKey="work_type"
                          sortKey={sortKey}
                          sortDirection={sortDirection}
                          onSort={handleSort}
                          style={{ width: '11%', minWidth: '105px' }}
                        />
                        <SortableTh
                          label="Address"
                          columnKey="address"
                          sortKey={sortKey}
                          sortDirection={sortDirection}
                          onSort={handleSort}
                          style={{ width: '15%', minWidth: '125px' }}
                        />
                        <SortableTh
                          label="Status"
                          columnKey="status"
                          sortKey={sortKey}
                          sortDirection={sortDirection}
                          onSort={handleSort}
                          style={{ width: '12%', minWidth: '115px' }}
                        />
                        <SortableTh
                          label="Priority"
                          columnKey="priority"
                          sortKey={sortKey}
                          sortDirection={sortDirection}
                          onSort={handleSort}
                          style={{ width: '7%', minWidth: '80px' }}
                        />
                        {isPreservation && (
                          <SortableTh
                            label="BDO"
                            columnKey="bdo_name"
                            sortKey={sortKey}
                            sortDirection={sortDirection}
                            onSort={handleSort}
                            style={{ width: '8%', minWidth: '95px' }}
                          />
                        )}
                        <SortableTh
                          label={isPreservation ? 'CRO' : 'Assigned Person'}
                          columnKey="cro_name"
                          sortKey={sortKey}
                          sortDirection={sortDirection}
                          onSort={handleSort}
                          style={{ width: isPreservation ? '7%' : '14%', minWidth: '80px' }}
                        />
                        {isPreservationOnly && (
                          <SortableTh
                            label="Contractor"
                            columnKey="contractor_name"
                            sortKey={sortKey}
                            sortDirection={sortDirection}
                            onSort={handleSort}
                            style={{ width: '10%', minWidth: '105px' }}
                          />
                        )}
                        <SortableTh
                          label="Due Date"
                          columnKey="due_date"
                          sortKey={sortKey}
                          sortDirection={sortDirection}
                          onSort={handleSort}
                          style={{ width: '7%', minWidth: '90px' }}
                        />
                      </tr>
                    </thead>
                    <tbody>
                      {isGroupingActive ? (
                        groupedWorkOrders.flatMap(group => {
                          const isCollapsed = Boolean(collapsedGroups[group.key]);
                          const limit = groupRowLimits[group.key] || DEFAULT_GROUP_ROW_LIMIT;
                          const visibleItems = isCollapsed ? [] : group.items.slice(0, limit);
                          const hiddenCount = Math.max(0, group.items.length - visibleItems.length);
                          const allGroupSelected = group.items.length > 0 && group.items.every(item => selectedIds.has(item.id));
                          const someGroupSelected = group.items.some(item => selectedIds.has(item.id)) && !allGroupSelected;
                          const selectedInGroupCount = group.items.filter(item => selectedIds.has(item.id)).length;

                          const rows = [
                            <tr
                              key={`group-hdr-${group.key}`}
                              className="wo-group-header-row"
                              onClick={() =>
                                setCollapsedGroups(prev => ({
                                  ...prev,
                                  [group.key]: !prev[group.key],
                                }))
                              }
                            >
                              <td colSpan={totalColumns}>
                                <div className="wo-group-header-content">
                                  {showBulkSelect && (
                                    <span onClick={e => e.stopPropagation()} style={{ display: 'inline-flex', alignItems: 'center' }}>
                                      <input
                                        type="checkbox"
                                        checked={allGroupSelected}
                                        ref={(el) => {
                                          if (el) el.indeterminate = someGroupSelected;
                                        }}
                                        onChange={() => toggleGroupSelection(group.items)}
                                        title={`Select all ${group.items.length} work orders in ${group.key}`}
                                        aria-label={`Select all in ${group.key}`}
                                      />
                                    </span>
                                  )}
                                  <span className="wo-group-chevron">{isCollapsed ? '▸' : '▾'}</span>
                                  <span className="wo-group-title">{renderGroupHeaderLabel(group.key)}</span>
                                  <span className="wo-group-count">
                                    {group.items.length} WO{group.items.length === 1 ? '' : 's'}
                                  </span>
                                  {selectedInGroupCount > 0 && (
                                    <span className="wo-group-selected-pill">
                                      {selectedInGroupCount} selected
                                    </span>
                                  )}
                                </div>
                              </td>
                            </tr>,
                            ...visibleItems.map(wo => renderWorkOrderRow(wo)),
                          ];

                          if (!isCollapsed && hiddenCount > 0) {
                            rows.push(
                              <tr key={`group-more-${group.key}`} className="wo-group-more-row">
                                <td colSpan={totalColumns}>
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                                      Showing {visibleItems.length} of {group.items.length} work orders in <strong>{group.key}</strong>
                                    </span>
                                    <div style={{ display: 'flex', gap: '8px' }}>
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() =>
                                          setGroupRowLimits(prev => ({
                                            ...prev,
                                            [group.key]: limit + 50,
                                          }))
                                        }
                                      >
                                        Show 50 more
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-sm"
                                        onClick={() =>
                                          setGroupRowLimits(prev => ({
                                            ...prev,
                                            [group.key]: group.items.length,
                                          }))
                                        }
                                      >
                                        Show all ({group.items.length})
                                      </button>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            );
                          }

                          return rows;
                        })
                      ) : (
                        paginatedWorkOrders.map(wo => renderWorkOrderRow(wo))
                      )}
                    </tbody>
                  </table>
                </div>
                {isGroupingActive ? (
                  <div
                    style={{
                      padding: '12px 18px',
                      borderTop: '1px solid var(--border-secondary)',
                      fontSize: '12px',
                      color: 'var(--text-muted)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '8px',
                    }}
                  >
                    <span>
                      Showing <strong>{groupedWorkOrders.length}</strong> group{groupedWorkOrders.length === 1 ? '' : 's'} across{' '}
                      <strong>{sortedWorkOrders.length}</strong> work order{sortedWorkOrders.length === 1 ? '' : 's'}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleGroupByChange('none')}
                    >
                      Switch to Paginated List
                    </button>
                  </div>
                ) : (
                  <Pagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalItems={totalItems}
                    pageSize={pageSize}
                    onPageChange={setCurrentPage}
                    onPageSizeChange={setPageSize}
                    pageSizeOptions={[15, 25, 50, 100]}
                    itemName="work orders"
                  />
                )}
              </>
            );
          })()
        )}
      </div>

      {/* Bulk Action Modals (Preservation) */}
      {bulkModal && (
        <div
          className="modal-overlay"
          onClick={() => {
            if (!bulkSubmitting) setBulkModal(null);
          }}
        >
          <div
            className="modal"
            style={{ maxWidth: '580px', width: '95%' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                {bulkModal === 'assign' && '👷 Bulk Assign Contractor'}
                {bulkModal === 'reassign' && '🔄 Bulk Reassign Contractor'}
                {bulkModal === 'cancel' && (canDirectCancel ? '🚫 Bulk Cancel Work Orders' : '🚫 Bulk Request Cancellation')}
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => !bulkSubmitting && setBulkModal(null)}
                disabled={bulkSubmitting}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleBulkSubmit}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {/* Selected Work Orders Summary */}
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-secondary)',
                    fontSize: '13px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                    <span>
                      Selected Work Orders: <strong>{selectedOrders.length}</strong>
                    </span>
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      {selectedOrders.slice(0, 4).map(w => w.wo_number).join(', ')}
                      {selectedOrders.length > 4 && ` +${selectedOrders.length - 4} more`}
                    </span>
                  </div>

                  {bulkModal === 'assign' && (
                    <div style={{ marginTop: '6px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                      Unassigned: <strong>{selectedOrders.length - alreadyAssignedSelected.length}</strong> · Already assigned:{' '}
                      <strong>{alreadyAssignedSelected.length}</strong>
                    </div>
                  )}

                  {bulkModal === 'reassign' && (
                    <div style={{ marginTop: '6px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                      Currently assigned: <strong>{alreadyAssignedSelected.length}</strong> of {selectedOrders.length}
                      {alreadyAssignedSelected.length > 0 && (
                        <>
                          {' '}({Array.from(new Set(alreadyAssignedSelected.map(w => (w.contractor_name || w.vendor_name || '').trim()))).slice(0, 3).join(', ')}
                          {alreadyAssignedSelected.length > 3 ? '...' : ''})
                        </>
                      )}
                    </div>
                  )}

                  {bulkModal === 'cancel' && (
                    <div style={{ marginTop: '6px', fontSize: '12px', color: canDirectCancel ? '#ef4444' : '#f59e0b' }}>
                      {canDirectCancel
                        ? 'Direct cancellation: selected active work orders will immediately move to Cancelled status.'
                        : 'Approval workflow: cancellation requests will be submitted to HOD / Manager / BDO Manager.'}
                    </div>
                  )}
                </div>

                {(bulkModal === 'assign' || bulkModal === 'reassign') && (
                  <>
                    {/* Mode Tabs */}
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        className={`btn btn-sm ${contractorMode === 'saved' ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() => setContractorMode('saved')}
                      >
                        Saved Preservation Crew
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${contractorMode === 'custom' ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() => setContractorMode('custom')}
                      >
                        Manual / Custom Contractor
                      </button>
                    </div>

                    {contractorMode === 'saved' ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                          <input
                            type="text"
                            className="form-input form-input-sm"
                            placeholder="Search crew name, LLC, or phone..."
                            value={contractorSearch}
                            onChange={e => setContractorSearch(e.target.value)}
                            style={{ flex: 1, minWidth: '180px' }}
                          />
                          {selectedLlcIds.size > 0 && (
                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: 'pointer', color: 'var(--text-secondary)' }}>
                              <input
                                type="checkbox"
                                checked={onlyMatchingLlcs}
                                onChange={e => setOnlyMatchingLlcs(e.target.checked)}
                              />
                              Matching LLC(s) only
                            </label>
                          )}
                        </div>

                        <div className="wo-contractor-picker">
                          {filteredModalContractors.length === 0 ? (
                            <div style={{ padding: '16px', textAlign: 'center', fontSize: '12px', color: 'var(--text-muted)' }}>
                              No matching Preservation contractors found.
                              {onlyMatchingLlcs && selectedLlcIds.size > 0 && (
                                <div style={{ marginTop: '6px' }}>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => setOnlyMatchingLlcs(false)}
                                  >
                                    Show all accessible LLC crews
                                  </button>
                                </div>
                              )}
                            </div>
                          ) : (
                            filteredModalContractors.map(c => {
                              const isPicked = selectedPresContractorId === c.id;
                              return (
                                <button
                                  key={c.id}
                                  type="button"
                                  className={`wo-contractor-picker-item ${isPicked ? 'selected' : ''}`}
                                  onClick={() => setSelectedPresContractorId(c.id)}
                                >
                                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '2px' }}>
                                    <span style={{ fontWeight: 600, fontSize: '13px', color: 'var(--text-primary)' }}>
                                      {isPicked ? '✓ ' : ''}👷 {c.name}
                                    </span>
                                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                      {c.llc_name ? `🏛️ ${c.llc_name}` : ''}{c.phone ? `${c.llc_name ? ' · ' : ''}📞 ${c.phone}` : ''}
                                    </span>
                                  </div>
                                  <span
                                    className="tag"
                                    style={{
                                      fontSize: '10px',
                                      padding: '2px 6px',
                                      borderRadius: '4px',
                                      background: c.status === 'Active' ? 'rgba(16, 185, 129, 0.14)' : 'rgba(245, 158, 11, 0.14)',
                                      color: c.status === 'Active' ? '#10b981' : '#f59e0b',
                                    }}
                                  >
                                    {c.status}
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                        <div className="form-group">
                          <label className="form-label">Contractor / Crew Name *</label>
                          <input
                            type="text"
                            className="form-input"
                            placeholder="e.g. Apex Rapid Crew"
                            value={customContractorName}
                            onChange={e => setCustomContractorName(e.target.value)}
                            required
                          />
                        </div>
                        <div className="form-group">
                          <label className="form-label">Phone (Optional)</label>
                          <input
                            type="text"
                            className="form-input"
                            placeholder="e.g. (555) 123-4567"
                            value={customContractorPhone}
                            onChange={e => setCustomContractorPhone(e.target.value)}
                          />
                        </div>
                      </div>
                    )}

                    {bulkModal === 'assign' && alreadyAssignedSelected.length > 0 && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={overwriteExisting}
                          onChange={e => setOverwriteExisting(e.target.checked)}
                        />
                        <span>
                          Overwrite existing contractor on {alreadyAssignedSelected.length} already-assigned work order(s) (leave unchecked to skip them)
                        </span>
                      </label>
                    )}

                    <div className="form-group">
                      <label className="form-label">
                        {bulkModal === 'reassign' ? 'Reassignment Reason / Note (Optional)' : 'Assignment Note (Optional)'}
                      </label>
                      <textarea
                        className="form-input"
                        rows={2}
                        placeholder={
                          bulkModal === 'reassign'
                            ? 'Optional reason for reassigning these work orders...'
                            : 'Optional dispatch or crew instruction note...'
                        }
                        value={bulkNote}
                        onChange={e => setBulkNote(e.target.value)}
                      />
                    </div>
                  </>
                )}

                {bulkModal === 'cancel' && (
                  <div className="form-group">
                    <label className="form-label">Shared Cancellation Reason *</label>
                    <textarea
                      className="form-input"
                      rows={3}
                      placeholder="Enter the shared reason for cancelling all selected work orders (required)..."
                      value={cancelReason}
                      onChange={e => setCancelReason(e.target.value)}
                      required
                    />
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                      Already Cancelled or Closed work orders in your selection will be automatically skipped.
                    </span>
                  </div>
                )}

                {bulkModalError && (
                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: '6px',
                      background: 'rgba(239, 68, 68, 0.14)',
                      border: '1px solid rgba(239, 68, 68, 0.35)',
                      color: '#ef4444',
                      fontSize: '12px',
                    }}
                  >
                    {bulkModalError}
                  </div>
                )}
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setBulkModal(null)}
                  disabled={bulkSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`btn ${bulkModal === 'cancel' ? 'btn-danger' : 'btn-primary'}`}
                  disabled={bulkSubmitting}
                >
                  {bulkSubmitting
                    ? 'Applying...'
                    : bulkModal === 'assign'
                      ? `Assign to Selected (${selectedOrders.length})`
                      : bulkModal === 'reassign'
                        ? `Reassign Selected (${selectedOrders.length})`
                        : canDirectCancel
                          ? `Cancel Selected (${selectedOrders.length})`
                          : `Request Cancellation (${selectedOrders.length})`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Address History Modal */}
      <AddressHistoryModal
        address={modalAddress}
        isOpen={Boolean(modalAddress)}
        onClose={() => setModalAddress(null)}
      />
    </>
  );
}
