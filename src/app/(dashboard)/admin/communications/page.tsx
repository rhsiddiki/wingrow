'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth, isAdmin } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import { formatRelativeTimeAgo } from '@/lib/timezone';
import Link from 'next/link';
import { SortableTh } from '@/components/SortableTh';
import { useTableSort, useMultiTableSort } from '@/lib/tableSort';
import { copyTextToClipboard } from '@/lib/clipboard';

type LLC = {
  id: number;
  name: string;
};

type QuoAccount = {
  id: number;
  llc_id: number;
  llc_name: string;
  api_key: string | null;
  webhook_secret: string | null;
  account_name: string | null;
  active: number;
  phone_count?: number;
};

type QuoNumber = {
  id: number;
  llc_id: number;
  llc_name: string;
  phone_number: string;
  label: string;
  openphone_id: string | null;
  active: number;
};

type GmailAccount = {
  id: number;
  llc_id: number;
  llc_name: string;
  email_address: string;
  label: string;
  app_password?: string;
  active: number;
};

type SyncStatusInfo = {
  active: boolean;
  isRunning: boolean;
  intervalMinutes: number;
  lastSyncAt: string | null;
  lastSyncAtFormatted: string;
  lastQuoSyncAtFormatted: string;
  lastGmailSyncAtFormatted: string;
  nextSyncAtFormatted: string;
  lastSyncSource: 'auto' | 'manual' | null;
  lastSyncStatus: 'success' | 'partial' | 'error' | null;
};

type CommSettings = {
  quoApiKey: string;
  quoWebhookSecret: string;
  gmailClientId: string;
  gmailClientSecret: string;
  gmailExcludedKeywords: string;
};

export default function AdminCommunicationsPage() {
  const { user } = useAuth();
  const { activeDepartment, setDepartment } = useDepartment();
  const [selectedDept, setSelectedDept] = useState<string>(activeDepartment || 'RESIDENTIAL_DEVELOPMENT');
  const [activeTab, setActiveTab] = useState<'quo_llc' | 'gmail_llc' | 'global_settings'>('quo_llc');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [testingLlcId, setTestingLlcId] = useState<number | null>(null);
  const [importingLlcId, setImportingLlcId] = useState<number | null>(null);
  const [testingGmail, setTestingGmail] = useState(false);
  const [savingLlcId, setSavingLlcId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [llcs, setLlcs] = useState<LLC[]>([]);
  const [quoAccounts, setQuoAccounts] = useState<QuoAccount[]>([]);
  const [quoNumbers, setQuoNumbers] = useState<QuoNumber[]>([]);
  const [gmailAccounts, setGmailAccounts] = useState<GmailAccount[]>([]);
  const [selectedLlcFilter, setSelectedLlcFilter] = useState<string>('all');
  const [showKeyMap, setShowKeyMap] = useState<Record<number, boolean>>({});
  const [syncStatus, setSyncStatus] = useState<SyncStatusInfo | null>(null);
  const multiSort = useMultiTableSort();
  const gmailSort = useTableSort(gmailAccounts, {
    extractors: {
      llc_name: (acc) => acc.llc_name || '',
      email_address: (acc) => acc.email_address,
      label: (acc) => acc.label || '',
      auth_status: (acc) => (acc.app_password ? 'Configured' : 'Default / OAuth'),
      status: () => 'Active',
    },
  });

  // Sync department selection with context if external change occurs
  useEffect(() => {
    if (activeDepartment && activeDepartment !== selectedDept) {
      setSelectedDept(activeDepartment);
    }
  }, [activeDepartment]);

  // Local state for editing Quo Account inputs per LLC
  const [accountFormMap, setAccountFormMap] = useState<Record<number, { apiKey: string; webhookSecret: string; accountName: string }>>({});

  const [settings, setSettings] = useState<CommSettings>({
    quoApiKey: '',
    quoWebhookSecret: '',
    gmailClientId: '',
    gmailClientSecret: '',
    gmailExcludedKeywords: 'ppw, auth code, verification code, otp, security code, login code',
  });

  // Modal states for Phone Numbers
  const [showAddNumberModal, setShowAddNumberModal] = useState(false);
  const [editingNumber, setEditingNumber] = useState<QuoNumber | null>(null);
  const [numLlcId, setNumLlcId] = useState<number>(0);
  const [numPhone, setNumPhone] = useState('');
  const [numLabel, setNumLabel] = useState('Main Line');
  const [numOpenphoneId, setNumOpenphoneId] = useState('');

  // Modal states for Gmail
  const [showAddEmailModal, setShowAddEmailModal] = useState(false);
  const [editingEmail, setEditingEmail] = useState<GmailAccount | null>(null);
  const [emailLlcId, setEmailLlcId] = useState<number>(0);
  const [emailAddress, setEmailAddress] = useState('');
  const [emailLabel, setEmailLabel] = useState('Dispatch Inbox');
  const [emailAppPassword, setEmailAppPassword] = useState('');

  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  const handleDepartmentChange = (dept: string) => {
    setSelectedDept(dept);
    if (dept !== 'ALL') {
      setDepartment(dept as any);
    }
    setSelectedLlcFilter('all');
  };

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (selectedDept && selectedDept !== 'ALL') {
        params.set('department', selectedDept);
      }
      const res = await fetch(`/api/admin/communications?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setLlcs(json.llcs || []);
        setQuoAccounts(json.quoAccounts || []);
        setQuoNumbers(json.quoNumbers || []);
        setGmailAccounts(json.gmailAccounts || []);
        if (json.settings) {
          setSettings(json.settings);
        }
        if (json.syncStatus) {
          setSyncStatus(json.syncStatus);
        }

        // Initialize per-LLC form inputs
        const initialFormMap: Record<number, { apiKey: string; webhookSecret: string; accountName: string }> = {};
        (json.quoAccounts || []).forEach((qa: QuoAccount) => {
          initialFormMap[qa.llc_id] = {
            apiKey: qa.api_key || '',
            webhookSecret: qa.webhook_secret || '',
            accountName: qa.account_name || `${qa.llc_name} Quo Workspace`,
          };
        });
        setAccountFormMap(initialFormMap);

        if (json.llcs?.length > 0) {
          setNumLlcId(json.llcs[0].id);
          setEmailLlcId(json.llcs[0].id);
        }
      }
    } catch {
      showToast('error', 'Failed to load communication settings');
    } finally {
      setLoading(false);
    }
  }, [selectedDept]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Save LLC's Quo Account (API Key & Webhook Secret)
  const handleSaveQuoAccount = async (llcId: number) => {
    const formData = accountFormMap[llcId] || { apiKey: '', webhookSecret: '', accountName: '' };
    setSavingLlcId(llcId);
    try {
      const res = await fetch('/api/admin/communications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_quo_account',
          llc_id: llcId,
          api_key: formData.apiKey,
          webhook_secret: formData.webhookSecret,
          account_name: formData.accountName,
        }),
      });

      if (res.ok) {
        showToast('success', 'Quo account credentials saved for this LLC!');
        loadData();
      } else {
        const err = await res.json();
        showToast('error', err.error || 'Failed to save Quo account');
      }
    } catch {
      showToast('error', 'Error saving Quo account');
    } finally {
      setSavingLlcId(null);
    }
  };

  // Test Quo API connectivity for a specific LLC
  const handleTestQuoConnection = async (llcId: number) => {
    setTestingLlcId(llcId);
    const formData = accountFormMap[llcId];
    try {
      const res = await fetch('/api/admin/communications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_quo_connection',
          llc_id: llcId,
          api_key: formData?.apiKey,
        }),
      });

      const json = await res.json();
      if (json.success) {
        const count = json.numbers?.length || 0;
        showToast('success', `Connection successful! Found ${count} remote Quo number(s) in this workspace.`);
      } else {
        showToast('error', json.error || 'Connection failed. Please check the API key.');
      }
    } catch {
      showToast('error', 'Error connecting to Quo API');
    } finally {
      setTestingLlcId(null);
    }
  };

  // Automatically import remote phone numbers directly from Quo
  const handleImportQuoNumbers = async (llcId: number) => {
    setImportingLlcId(llcId);
    try {
      const res = await fetch('/api/admin/communications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'import_quo_numbers',
          llc_id: llcId,
        }),
      });
      const json = await res.json();
      if (json.success) {
        showToast('success', `Imported / updated ${json.importedCount} phone line(s) from Quo!`);
        loadData();
      } else {
        showToast('error', json.error || 'Failed to import numbers from Quo');
      }
    } catch {
      showToast('error', 'Error importing numbers from Quo');
    } finally {
      setImportingLlcId(null);
    }
  };

  // Test Gmail IMAP connectivity
  const handleTestGmailConnection = async () => {
    if (!emailAddress || !emailAppPassword) {
      showToast('error', 'Please enter email address and Google App Password');
      return;
    }
    setTestingGmail(true);
    try {
      const res = await fetch('/api/admin/communications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_gmail_connection',
          email_address: emailAddress,
          app_password: emailAppPassword,
        }),
      });
      const json = await res.json();
      if (json.success) {
        showToast('success', `Gmail authenticated! Today: ${json.stats?.receivedCount ?? 0} received, ${json.stats?.sentCount ?? 0} sent, ${json.stats?.unreadCount ?? 0} unread.`);
      } else {
        showToast('error', json.error || 'Failed to authenticate with Gmail IMAP');
      }
    } catch {
      showToast('error', 'Error connecting to Gmail');
    } finally {
      setTestingGmail(false);
    }
  };

  const handleSaveNumber = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/admin/communications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_phone_number',
          id: editingNumber?.id,
          llc_id: numLlcId,
          phone_number: numPhone,
          label: numLabel,
          openphone_id: numOpenphoneId,
        }),
      });

      if (res.ok) {
        showToast('success', editingNumber ? 'Phone line updated' : 'Phone line added to LLC');
        setShowAddNumberModal(false);
        setEditingNumber(null);
        setNumPhone('');
        setNumLabel('Main Line');
        setNumOpenphoneId('');
        loadData();
      } else {
        const err = await res.json();
        showToast('error', err.error || 'Failed to save phone number');
      }
    } catch {
      showToast('error', 'Error saving phone number');
    }
  };

  const handleDeleteNumber = async (id: number) => {
    if (!confirm('Are you sure you want to remove this phone number?')) return;
    try {
      const res = await fetch(`/api/admin/communications?type=phone_number&id=${id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        showToast('success', 'Phone number removed');
        loadData();
      }
    } catch {
      showToast('error', 'Failed to delete phone number');
    }
  };

  const handleSaveEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/admin/communications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_gmail_account',
          id: editingEmail?.id,
          llc_id: emailLlcId,
          email_address: emailAddress,
          label: emailLabel,
          app_password: emailAppPassword,
        }),
      });

      if (res.ok) {
        showToast('success', editingEmail ? 'Gmail account updated' : 'Gmail account added to LLC');
        setShowAddEmailModal(false);
        setEditingEmail(null);
        setEmailAddress('');
        setEmailLabel('Dispatch Inbox');
        setEmailAppPassword('');
        loadData();
      } else {
        const err = await res.json();
        showToast('error', err.error || 'Failed to save email account');
      }
    } catch {
      showToast('error', 'Error saving email account');
    }
  };

  const handleDeleteEmail = async (id: number) => {
    if (!confirm('Are you sure you want to remove this Gmail account?')) return;
    try {
      const res = await fetch(`/api/admin/communications?type=gmail_account&id=${id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        showToast('success', 'Gmail account removed');
        loadData();
      }
    } catch {
      showToast('error', 'Failed to delete Gmail account');
    }
  };

  const handleSaveGlobalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/admin/communications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_settings',
          ...settings,
        }),
      });

      if (res.ok) {
        showToast('success', 'Global communication settings saved');
      } else {
        showToast('error', 'Failed to save global settings');
      }
    } catch {
      showToast('error', 'Error saving settings');
    }
  };

  const handleSyncMetricsNow = async () => {
    setSyncing(true);
    try {
      const res = await fetch('/api/kpi/communications/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          department: selectedDept && selectedDept !== 'ALL' ? selectedDept : undefined,
        }),
      });
      const json = await res.json();
      if (json.syncStatus) {
        setSyncStatus(json.syncStatus);
      }
      if (json.success) {
        showToast('success', json.message || `Metrics synced across LLCs for ${selectedDept === 'ALL' ? 'all departments' : selectedDept}!`);
      } else {
        showToast('error', json.error || 'Sync failed');
      }
    } catch {
      showToast('error', 'Error running sync');
    } finally {
      setSyncing(false);
    }
  };

  const handleCopyWebhookUrl = () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-domain.com';
    const webhookUrl = `${origin}/api/webhooks/quo`;
    copyTextToClipboard(webhookUrl).then((ok) => {
      if (ok) {
        setCopiedWebhook(true);
        setTimeout(() => setCopiedWebhook(false), 2500);
      }
    });
  };

  const openAddNumberModalForLlc = (llcId: number) => {
    setEditingNumber(null);
    setNumLlcId(llcId);
    setNumPhone('');
    setNumLabel('Main Line');
    setNumOpenphoneId('');
    setShowAddNumberModal(true);
  };

  const openEditNumberModal = (num: QuoNumber) => {
    setEditingNumber(num);
    setNumLlcId(num.llc_id);
    setNumPhone(num.phone_number);
    setNumLabel(num.label);
    setNumOpenphoneId(num.openphone_id || '');
    setShowAddNumberModal(true);
  };

  const openAddEmailModalForLlc = (llcId: number) => {
    setEditingEmail(null);
    setEmailLlcId(llcId);
    setEmailAddress('');
    setEmailLabel('Dispatch Inbox');
    setEmailAppPassword('');
    setShowAddEmailModal(true);
  };

  const openEditEmailModal = (acc: GmailAccount) => {
    setEditingEmail(acc);
    setEmailLlcId(acc.llc_id);
    setEmailAddress(acc.email_address);
    setEmailLabel(acc.label);
    setEmailAppPassword(acc.app_password || '');
    setShowAddEmailModal(true);
  };

  if (!user || !isAdmin(user.role)) {
    return (
      <div className="empty-state">
        <div className="icon">🔒</div>
        <h3>Access Denied</h3>
        <p>You must be an administrator or HOD to manage communication integrations.</p>
      </div>
    );
  }

  const filteredLlcs = selectedLlcFilter === 'all' 
    ? llcs 
    : llcs.filter(l => String(l.id) === selectedLlcFilter);

  return (
    <>
      {/* Toast Notification */}
      {toast && (
        <div className="toast-container">
          <div className={`toast toast-${toast.type}`}>
            {toast.type === 'success' ? '✅' : '❌'} {toast.message}
          </div>
        </div>
      )}

      {/* Page Header */}
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0 }}>Communication Integrations & KPIs</h2>
              <span
                className="tag"
                style={{
                  background: selectedDept === 'RESIDENTIAL_DEVELOPMENT' ? 'rgba(139, 92, 246, 0.2)' : 'rgba(59, 130, 246, 0.2)',
                  color: selectedDept === 'RESIDENTIAL_DEVELOPMENT' ? '#c4b5fd' : '#93c5fd',
                  fontWeight: 600,
                  fontSize: '12px',
                  border: selectedDept === 'RESIDENTIAL_DEVELOPMENT' ? '1px solid rgba(139, 92, 246, 0.4)' : '1px solid rgba(59, 130, 246, 0.4)',
                }}
              >
                {selectedDept === 'RESIDENTIAL_DEVELOPMENT' ? '🏡 Residential Development (RD)' : selectedDept === 'COMMERCIAL' ? '🏢 Commercial' : selectedDept === 'IT_SYSTEMS' ? '💻 IT & Systems' : selectedDept === 'PRESERVATION' ? '📋 Preservation' : '🌐 All Departments'}
              </span>
            </div>
            <p style={{ marginTop: '4px' }}>
              Each LLC operates distinct Quo accounts, phone lines, and Gmail dispatch inboxes per department.
            </p>
            {syncStatus && (
              <div
                style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '6px', fontSize: '12px', color: 'var(--text-muted)' }}
                title={`Quo: ${syncStatus.lastQuoSyncAtFormatted} | Gmail: ${syncStatus.lastGmailSyncAtFormatted} | Next Auto-Sync: ${syncStatus.nextSyncAtFormatted}`}
              >
                <span
                  className="tag"
                  style={{
                    fontSize: '11px',
                    padding: '2px 8px',
                    background: syncStatus.isRunning ? 'rgba(59, 130, 246, 0.14)' : 'rgba(16, 185, 129, 0.12)',
                    color: syncStatus.isRunning ? '#60a5fa' : '#34d399',
                    border: syncStatus.isRunning ? '1px solid rgba(59, 130, 246, 0.3)' : '1px solid rgba(16, 185, 129, 0.25)',
                  }}
                >
                  {syncStatus.isRunning ? '🔄 Auto-Syncing...' : `🟢 Auto-Sync: Every ${syncStatus.intervalMinutes}m`}
                </span>
                <span>
                  Last updated: <strong style={{ color: 'var(--text-primary)' }}>{syncStatus.lastSyncAtFormatted}</strong>
                  {formatRelativeTimeAgo(syncStatus.lastSyncAt) && ` (${formatRelativeTimeAgo(syncStatus.lastSyncAt)})`}
                </span>
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleSyncMetricsNow}
              disabled={syncing}
            >
              🔄 {syncing ? 'Syncing...' : 'Sync Department Live Data'}
            </button>
            <Link href="/communications" className="btn btn-primary">
              View Analytics ↗
            </Link>
          </div>
        </div>
      </div>

      {/* Department Scope Selector Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '10px 14px',
          background: 'var(--bg-secondary)',
          borderRadius: '12px',
          border: '1px solid var(--border-secondary)',
          marginBottom: 'var(--space-md)',
          flexWrap: 'wrap',
        }}
      >
        <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          🏢 Department Scope:
        </span>
        <button
          type="button"
          className={`btn btn-sm ${selectedDept === 'RESIDENTIAL_DEVELOPMENT' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => handleDepartmentChange('RESIDENTIAL_DEVELOPMENT')}
          style={{ fontSize: '12px' }}
        >
          🏡 Residential Dev (RD)
        </button>
        <button
          type="button"
          className={`btn btn-sm ${selectedDept === 'PRESERVATION' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => handleDepartmentChange('PRESERVATION')}
          style={{ fontSize: '12px' }}
        >
          📋 Preservation
        </button>
        <button
          type="button"
          className={`btn btn-sm ${selectedDept === 'COMMERCIAL' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => handleDepartmentChange('COMMERCIAL')}
          style={{ fontSize: '12px' }}
        >
          🏢 Commercial
        </button>
        <button
          type="button"
          className={`btn btn-sm ${selectedDept === 'IT_SYSTEMS' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => handleDepartmentChange('IT_SYSTEMS')}
          style={{ fontSize: '12px' }}
        >
          💻 IT & Systems
        </button>
        <button
          type="button"
          className={`btn btn-sm ${selectedDept === 'ALL' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => handleDepartmentChange('ALL')}
          style={{ fontSize: '12px' }}
        >
          🌐 All Departments
        </button>
        <div style={{ marginLeft: 'auto', fontSize: '11.5px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span>🔒</span>
          <span>
            Strict isolation: LLC phone lines and mailboxes never cross department boundaries.
          </span>
        </div>
      </div>

      {/* Global Webhook Callback Box */}
      <div
        style={{
          background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.08) 0%, rgba(59, 130, 246, 0.05) 100%)',
          border: '1px solid rgba(99, 102, 241, 0.25)',
          borderRadius: '12px',
          padding: '14px 18px',
          marginBottom: 'var(--space-lg)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ fontSize: '24px' }}>⚡</div>
          <div>
            <div style={{ fontWeight: 600, fontSize: '13.5px', color: 'var(--text-primary)' }}>
              Quo Webhook Endpoint (Works for all LLC Quo accounts)
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
              In each LLC's Quo Workspace settings, add this URL to receive real-time call and SMS events automatically.
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <code style={{ background: 'var(--bg-tertiary)', padding: '5px 10px', borderRadius: '6px', fontSize: '12px', color: '#93c5fd' }}>
            {typeof window !== 'undefined' ? `${window.location.origin}/api/webhooks/quo` : '/api/webhooks/quo'}
          </code>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleCopyWebhookUrl}
            style={{ minWidth: '90px' }}
          >
            {copiedWebhook ? '✓ Copied' : '📋 Copy URL'}
          </button>
        </div>
      </div>

      {/* Top Tabs */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: 'var(--space-lg)' }}>
        <button
          type="button"
          className={`btn ${activeTab === 'quo_llc' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveTab('quo_llc')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
        >
          <span>🏢</span> LLC Quo Accounts & Phone Lines ({quoNumbers.length} lines across {llcs.length} LLCs)
        </button>
        <button
          type="button"
          className={`btn ${activeTab === 'gmail_llc' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveTab('gmail_llc')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
        >
          <span>✉️</span> LLC Gmail Dispatch Mailboxes ({gmailAccounts.length})
        </button>
        <button
          type="button"
          className={`btn ${activeTab === 'global_settings' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveTab('global_settings')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
        >
          <span>⚙️</span> Global Filter & OAuth Settings
        </button>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: LLC QUO ACCOUNTS & PHONE LINES */}
      {/* ========================================================================= */}
      {activeTab === 'quo_llc' && (
        <div>
          {/* LLC Filter Pills */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              flexWrap: 'wrap',
              marginBottom: 'var(--space-lg)',
              padding: '10px 14px',
              background: 'var(--bg-secondary)',
              borderRadius: '10px',
              border: '1px solid var(--border-secondary)',
            }}
          >
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Jump to LLC:
            </span>
            <button
              type="button"
              className={`tag ${selectedLlcFilter === 'all' ? 'active' : ''}`}
              onClick={() => setSelectedLlcFilter('all')}
              style={{
                cursor: 'pointer',
                fontSize: '12px',
                padding: '4px 10px',
                background: selectedLlcFilter === 'all' ? 'var(--accent-primary-light)' : 'var(--bg-tertiary)',
                color: selectedLlcFilter === 'all' ? 'var(--accent-primary-hover)' : 'var(--text-secondary)',
                border: selectedLlcFilter === 'all' ? '1px solid var(--accent-primary)' : '1px solid var(--border-secondary)',
                borderRadius: '6px',
              }}
            >
              All LLCs ({llcs.length})
            </button>
            {llcs.map(llc => (
              <button
                key={llc.id}
                type="button"
                className={`tag ${selectedLlcFilter === String(llc.id) ? 'active' : ''}`}
                onClick={() => setSelectedLlcFilter(String(llc.id))}
                style={{
                  cursor: 'pointer',
                  fontSize: '12px',
                  padding: '4px 10px',
                  background: selectedLlcFilter === String(llc.id) ? 'rgba(59, 130, 246, 0.2)' : 'var(--bg-tertiary)',
                  color: selectedLlcFilter === String(llc.id) ? '#93c5fd' : 'var(--text-secondary)',
                  border: selectedLlcFilter === String(llc.id) ? '1px solid rgba(59, 130, 246, 0.5)' : '1px solid var(--border-secondary)',
                  borderRadius: '6px',
                }}
              >
                🏛️ {llc.name}
              </button>
            ))}
          </div>

          {/* List of LLC Cards */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {filteredLlcs.map(llc => {
              const account = quoAccounts.find(qa => qa.llc_id === llc.id);
              const numbers = quoNumbers.filter(pn => pn.llc_id === llc.id);
              const formData = accountFormMap[llc.id] || { apiKey: '', webhookSecret: '', accountName: `${llc.name} Quo Workspace` };
              const isConfigured = Boolean(account?.api_key || formData.apiKey);
              const showKey = showKeyMap[llc.id] || false;
              const isSaving = savingLlcId === llc.id;
              const isTesting = testingLlcId === llc.id;

              return (
                <div
                  key={llc.id}
                  className="card"
                  style={{
                    background: 'var(--bg-card)',
                    border: '1px solid var(--border-primary)',
                    borderRadius: '12px',
                    padding: '20px 24px',
                  }}
                >
                  {/* LLC Card Header */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '12px',
                      paddingBottom: '16px',
                      borderBottom: '1px solid var(--border-secondary)',
                      marginBottom: '18px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span style={{ fontSize: '20px' }}>🏛️</span>
                      <div>
                        <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {llc.name}
                        </h3>
                        <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                          Quo Account & Dedicated Lines for {llc.name} Team Members
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        className="tag"
                        style={{
                          background: isConfigured ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                          color: isConfigured ? '#34d399' : '#fbbf24',
                          border: isConfigured ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(245, 158, 11, 0.3)',
                          fontSize: '12px',
                          padding: '3px 9px',
                        }}
                      >
                        {isConfigured ? '🟢 Live API Active' : '🟡 Simulated / Key Pending'}
                      </span>
                      <span className="tag" style={{ background: 'var(--bg-tertiary)', color: 'var(--text-secondary)', fontSize: '12px' }}>
                        📞 {numbers.length} {numbers.length === 1 ? 'Line' : 'Lines'}
                      </span>
                    </div>
                  </div>

                  {/* Quo Account API Key Form for this LLC */}
                  <div
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-secondary)',
                      borderRadius: '10px',
                      padding: '16px',
                      marginBottom: '20px',
                    }}
                  >
                    <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '12px' }}>
                      🔑 {llc.name} Quo Account Credentials:
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '14px', marginBottom: '12px' }}>
                      <div>
                        <label className="form-label" style={{ fontSize: '11.5px', marginBottom: '4px' }}>
                          Quo API Key (Workspace: {llc.name})
                        </label>
                        <div style={{ position: 'relative' }}>
                          <input
                            type={showKey ? 'text' : 'password'}
                            className="form-input"
                            placeholder={`e.g. sk_live_... from ${llc.name} Quo Settings`}
                            value={formData.apiKey}
                            onChange={e => {
                              setAccountFormMap({
                                ...accountFormMap,
                                [llc.id]: { ...formData, apiKey: e.target.value },
                              });
                            }}
                            style={{ paddingRight: '40px', fontSize: '13px' }}
                          />
                          <button
                            type="button"
                            onClick={() => setShowKeyMap({ ...showKeyMap, [llc.id]: !showKey })}
                            style={{
                              position: 'absolute',
                              right: '8px',
                              top: '50%',
                              transform: 'translateY(-50%)',
                              background: 'transparent',
                              border: 'none',
                              color: 'var(--text-muted)',
                              cursor: 'pointer',
                              fontSize: '14px',
                            }}
                            title={showKey ? 'Hide key' : 'Show key'}
                          >
                            {showKey ? '🙈' : '👁️'}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="form-label" style={{ fontSize: '11.5px', marginBottom: '4px' }}>
                          Webhook Secret (Optional)
                        </label>
                        <input
                          type="password"
                          className="form-input"
                          placeholder="e.g. whsec_... for Svix webhook signature"
                          value={formData.webhookSecret}
                          onChange={e => {
                            setAccountFormMap({
                              ...accountFormMap,
                              [llc.id]: { ...formData, webhookSecret: e.target.value },
                            });
                          }}
                          style={{ fontSize: '13px' }}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '8px' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleTestQuoConnection(llc.id)}
                        disabled={isTesting}
                      >
                        {isTesting ? 'Testing Connection...' : '🔌 Test Quo Connection'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleImportQuoNumbers(llc.id)}
                        disabled={importingLlcId === llc.id}
                        title="Fetch all phone numbers from this LLC's Quo workspace automatically"
                      >
                        {importingLlcId === llc.id ? 'Importing Numbers...' : '📥 Auto-Import Numbers from Quo'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => handleSaveQuoAccount(llc.id)}
                        disabled={isSaving}
                      >
                        {isSaving ? 'Saving...' : '💾 Save Quo Credentials'}
                      </button>
                    </div>
                  </div>

                  {/* Phone Lines under this LLC's Quo Account */}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        📞 Phone Lines in {llc.name} Quo Account ({numbers.length}):
                      </div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleImportQuoNumbers(llc.id)}
                          disabled={importingLlcId === llc.id}
                          style={{ fontSize: '12px' }}
                          title="Fetch any newly added numbers from Quo"
                        >
                          {importingLlcId === llc.id ? 'Importing...' : '📥 Sync Remote Numbers'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openAddNumberModalForLlc(llc.id)}
                          style={{ fontSize: '12px' }}
                        >
                          + Add Line Manually
                        </button>
                      </div>
                    </div>

                    {numbers.length === 0 ? (
                      <div
                        style={{
                          padding: '16px',
                          textAlign: 'center',
                          background: 'var(--bg-secondary)',
                          borderRadius: '8px',
                          border: '1px dashed var(--border-secondary)',
                          color: 'var(--text-muted)',
                          fontSize: '13px',
                        }}
                      >
                        No phone lines registered for {llc.name} yet.{' '}
                        <button
                          type="button"
                          onClick={() => openAddNumberModalForLlc(llc.id)}
                          style={{ background: 'transparent', border: 'none', color: 'var(--accent-primary-hover)', cursor: 'pointer', fontWeight: 600 }}
                        >
                          Add the first number
                        </button>
                      </div>
                    ) : (
                      <div className="table-container" style={{ border: '1px solid var(--border-secondary)', borderRadius: '8px' }}>
                        {(() => {
                          const tableId = `quo_nums_${llc.id}`;
                          const ns = multiSort.getSortState(tableId);
                          const sortedNums = multiSort.sortItems(tableId, numbers, {
                            phone_number: (num) => num.phone_number,
                            label: (num) => num.label,
                            openphone_id: (num) => num.openphone_id || '',
                          });
                          return (
                        <table>
                          <thead>
                            <tr>
                              <SortableTh label="Phone Number" columnKey="phone_number" sortKey={ns.key} sortDirection={ns.direction} sortCriteria={ns.criteria} onSort={(k) => multiSort.handleSort(tableId, k)} style={{ width: '30%' }} />
                              <SortableTh label="Line Label" columnKey="label" sortKey={ns.key} sortDirection={ns.direction} sortCriteria={ns.criteria} onSort={(k) => multiSort.handleSort(tableId, k)} style={{ width: '25%' }} />
                              <SortableTh label="Quo Phone ID" columnKey="openphone_id" sortKey={ns.key} sortDirection={ns.direction} sortCriteria={ns.criteria} onSort={(k) => multiSort.handleSort(tableId, k)} style={{ width: '25%' }} />
                              <th style={{ width: '20%', textAlign: 'right' }}>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {sortedNums.map(num => (
                              <tr key={num.id}>
                                <td>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span style={{ fontSize: '14px' }}>📞</span>
                                    <strong style={{ color: 'var(--text-primary)' }}>{num.phone_number}</strong>
                                  </div>
                                </td>
                                <td>
                                  <span
                                    className="tag"
                                    style={{
                                      background: 'rgba(59, 130, 246, 0.15)',
                                      color: '#93c5fd',
                                      fontSize: '11.5px',
                                      padding: '2px 8px',
                                    }}
                                  >
                                    {num.label}
                                  </span>
                                </td>
                                <td>
                                  {num.openphone_id ? (
                                    <code style={{ fontSize: '11px', background: 'var(--bg-tertiary)', padding: '2px 6px', borderRadius: '4px' }}>
                                      {num.openphone_id}
                                    </code>
                                  ) : (
                                    <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>Auto-mapped</span>
                                  )}
                                </td>
                                <td style={{ textAlign: 'right' }}>
                                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      onClick={() => openEditNumberModal(num)}
                                      style={{ padding: '2px 8px', fontSize: '11px' }}
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-danger btn-sm"
                                      onClick={() => handleDeleteNumber(num.id)}
                                      style={{ padding: '2px 8px', fontSize: '11px' }}
                                    >
                                      Remove
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: LLC GMAIL ACCOUNTS */}
      {/* ========================================================================= */}
      {activeTab === 'gmail_llc' && (
        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 'var(--space-md)',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>LLC Gmail Dispatch Mailboxes</h3>
              <p style={{ margin: '3px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                Each LLC operates its own dispatch Gmail account for client/vendor email correspondence.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingEmail(null);
                setEmailLlcId(llcs[0]?.id || 0);
                setEmailAddress('');
                setEmailLabel('Dispatch Inbox');
                setEmailAppPassword('');
                setShowAddEmailModal(true);
              }}
            >
              + Add LLC Gmail Account
            </button>
          </div>

          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <SortableTh label="LLC" columnKey="llc_name" sortKey={gmailSort.sortKey} sortDirection={gmailSort.sortDirection} onSort={gmailSort.handleSort} />
                  <SortableTh label="Email Address" columnKey="email_address" sortKey={gmailSort.sortKey} sortDirection={gmailSort.sortDirection} onSort={gmailSort.handleSort} />
                  <SortableTh label="Label" columnKey="label" sortKey={gmailSort.sortKey} sortDirection={gmailSort.sortDirection} onSort={gmailSort.handleSort} />
                  <SortableTh label="App Password / Auth" columnKey="auth_status" sortKey={gmailSort.sortKey} sortDirection={gmailSort.sortDirection} onSort={gmailSort.handleSort} />
                  <SortableTh label="Status" columnKey="status" sortKey={gmailSort.sortKey} sortDirection={gmailSort.sortDirection} onSort={gmailSort.handleSort} />
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {gmailSort.sortedItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)' }}>
                      No Gmail accounts configured yet. Click "+ Add LLC Gmail Account" to add one.
                    </td>
                  </tr>
                ) : (
                  gmailSort.sortedItems.map(acc => (
                    <tr key={acc.id}>
                      <td>
                        <strong>🏛️ {acc.llc_name}</strong>
                      </td>
                      <td>
                        <span style={{ color: 'var(--accent-primary-hover)', fontWeight: 600 }}>{acc.email_address}</span>
                      </td>
                      <td>
                        <span className="tag">{acc.label}</span>
                      </td>
                      <td>
                        {acc.app_password ? (
                          <span style={{ color: '#34d399', fontSize: '12px' }}>●●●●●●●● (Configured)</span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>Default / OAuth</span>
                        )}
                      </td>
                      <td>
                        <span className="tag tag-success">Active</span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openEditEmailModal(acc)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDeleteEmail(acc.id)}
                          >
                            Remove
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: GLOBAL SETTINGS & FILTER RULES */}
      {/* ========================================================================= */}
      {activeTab === 'global_settings' && (
        <form onSubmit={handleSaveGlobalSettings} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-xl)' }}>
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">🔍 Gmail Filtering Rules (Excluding Automated PPW & Codes)</h3>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                  Controls which emails are filtered out when calculating Total Emails Received Today
                </p>
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: '16px' }}>
              <label className="form-label">Excluded Search Keywords (Comma-Separated)</label>
              <input
                type="text"
                className="form-input"
                value={settings.gmailExcludedKeywords}
                onChange={e => setSettings({ ...settings, gmailExcludedKeywords: e.target.value })}
              />
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                Any incoming email containing these phrases will NOT be counted towards client/vendor email totals.
              </span>
            </div>

            <div
              style={{
                background: 'var(--bg-tertiary)',
                padding: '12px 16px',
                borderRadius: '8px',
                fontSize: '12.5px',
                color: 'var(--text-secondary)',
                lineHeight: 1.5,
              }}
            >
              <strong>Active Filter Query:</strong>
              <div style={{ marginTop: '4px', color: '#93c5fd', fontFamily: 'monospace' }}>
                after:YYYY/MM/DD !from:ppw {settings.gmailExcludedKeywords.split(',').map(k => `!"${k.trim()}"`).join(' ')}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">🌐 Google Cloud OAuth Credentials (Optional)</h3>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                  If using OAuth 2.0 instead of App Passwords, configure your Google Cloud project credentials here
                </p>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px', marginBottom: '16px' }}>
              <div className="form-group">
                <label className="form-label">Google OAuth Client ID</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. 123456789-xyz.apps.googleusercontent.com"
                  value={settings.gmailClientId}
                  onChange={e => setSettings({ ...settings, gmailClientId: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Google OAuth Client Secret</label>
                <input
                  type="password"
                  className="form-input"
                  placeholder="e.g. GOCSPX-..."
                  value={settings.gmailClientSecret}
                  onChange={e => setSettings({ ...settings, gmailClientSecret: e.target.value })}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="btn btn-primary">
                Save Global Settings
              </button>
            </div>
          </div>
        </form>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT PHONE NUMBER */}
      {/* ========================================================================= */}
      {showAddNumberModal && (
        <div className="modal-backdrop">
          <div className="modal-content" style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <h3>{editingNumber ? 'Edit Quo Phone Line' : 'Add Quo Phone Line'}</h3>
              <button
                type="button"
                className="modal-close"
                onClick={() => setShowAddNumberModal(false)}
              >
                ×
              </button>
            </div>
            <form onSubmit={handleSaveNumber}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div className="form-group">
                  <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>LLC Entity *</span>
                    <span style={{ fontSize: '11px', color: 'var(--accent-primary)', fontWeight: 500 }}>
                      Dept: {selectedDept === 'RESIDENTIAL_DEVELOPMENT' ? 'Residential Dev' : selectedDept === 'PRESERVATION' ? 'Preservation' : selectedDept}
                    </span>
                  </label>
                  <select
                    className="form-select"
                    value={numLlcId}
                    onChange={e => setNumLlcId(Number(e.target.value))}
                    required
                  >
                    {llcs.map(l => (
                      <option key={l.id} value={l.id}>{l.name}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Phone Number *</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. +1 (404) 555-0111"
                    value={numPhone}
                    onChange={e => setNumPhone(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Line Label *</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Primary Dispatch, Vendor Desk, Contractor Line"
                    value={numLabel}
                    onChange={e => setNumLabel(e.target.value)}
                    required
                  />
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', display: 'block' }}>
                    Helps team members distinguish between lines when multiple numbers exist.
                  </span>
                </div>

                <div className="form-group">
                  <label className="form-label">Quo / OpenPhone ID (Optional)</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. PN_12345678"
                    value={numOpenphoneId}
                    onChange={e => setNumOpenphoneId(e.target.value)}
                  />
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', display: 'block' }}>
                    Found in Quo phone number settings or API response.
                  </span>
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowAddNumberModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  {editingNumber ? 'Update Phone Line' : 'Add Phone Line'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT GMAIL ACCOUNT */}
      {/* ========================================================================= */}
      {showAddEmailModal && (
        <div className="modal-backdrop">
          <div className="modal-content" style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <h3>{editingEmail ? 'Edit Gmail Dispatch Account' : 'Add Gmail Dispatch Account'}</h3>
              <button
                type="button"
                className="modal-close"
                onClick={() => setShowAddEmailModal(false)}
              >
                ×
              </button>
            </div>
            <form onSubmit={handleSaveEmail}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div className="form-group">
                  <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>LLC Entity *</span>
                    <span style={{ fontSize: '11px', color: 'var(--accent-primary)', fontWeight: 500 }}>
                      Dept: {selectedDept === 'RESIDENTIAL_DEVELOPMENT' ? 'Residential Dev' : selectedDept === 'PRESERVATION' ? 'Preservation' : selectedDept}
                    </span>
                  </label>
                  <select
                    className="form-select"
                    value={emailLlcId}
                    onChange={e => setEmailLlcId(Number(e.target.value))}
                    required
                  >
                    {llcs.map(l => (
                      <option key={l.id} value={l.id}>{l.name}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Email Address *</label>
                  <input
                    type="email"
                    className="form-input"
                    placeholder="e.g. dispatch.goldbrick@wingrow.com"
                    value={emailAddress}
                    onChange={e => setEmailAddress(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Mailbox Label</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Main Dispatch, Vendor Desk"
                    value={emailLabel}
                    onChange={e => setEmailLabel(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Google App Password (Optional)</label>
                  <input
                    type="password"
                    className="form-input"
                    placeholder="16-character Google App Password"
                    value={emailAppPassword}
                    onChange={e => setEmailAppPassword(e.target.value)}
                  />
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', display: 'block' }}>
                    Generate in Google Account &gt; Security &gt; 2-Step Verification &gt; App Passwords.
                  </span>
                </div>
              </div>

              <div className="modal-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleTestGmailConnection}
                  disabled={testingGmail || !emailAddress || !emailAppPassword}
                >
                  {testingGmail ? 'Testing Connection...' : '🔌 Test Connection'}
                </button>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowAddEmailModal(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary">
                    {editingEmail ? 'Update Gmail Account' : 'Add Gmail Account'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
