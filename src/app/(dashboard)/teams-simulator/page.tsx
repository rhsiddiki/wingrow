'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuth, isAdmin } from '@/contexts/AuthContext';
import { useRouter } from 'next/navigation';
import { formatUtcMinus5DateTime } from '@/lib/timezone';
import { copyTextToClipboard } from '@/lib/clipboard';

type TeamsMessage = {
  id: number;
  sender: string;
  raw_message: string;
  parsed_wo_number: string | null;
  action_taken: string;
  delivery_status?: string | null;
  delivery_error?: string | null;
  created_at: string;
};

type AzureConnection = {
  connected: boolean;
  tenantId?: string;
  clientId?: string;
  appName?: string;
  roles?: string[];
  canSendViaGraph?: boolean;
  hasWebhook?: boolean;
  webhookConfigured?: boolean;
  webhookPreview?: string;
  outgoingReady?: boolean;
  expiresAt?: string;
  error?: string;
};

type DetectedTeam = {
  id: string;
  name: string;
  description: string;
};

export default function TeamsSimulatorPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();

  const [messages, setMessages] = useState<TeamsMessage[]>([]);
  const [sender, setSender] = useState('robert@winbridgebd.com');
  const [systemUsers, setSystemUsers] = useState<{ id: number; name: string; email: string; role: string }[]>([]);
  const [targetGroup, setTargetGroup] = useState('WO# Import group');
  const [chatInput, setChatInput] = useState('');
  const [sending, setSending] = useState(false);
  const [lastResult, setLastResult] = useState<{
    success: boolean;
    action?: string;
    wo_number?: string;
    wo_id?: number;
    status?: string;
    assigned_user?: { id: number; name: string; email: string; role: string } | null;
    message?: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [rtvResult, setRtvResult] = useState<string | null>(null);
  const [checkingRtv, setCheckingRtv] = useState(false);
  const [originUrl, setOriginUrl] = useState('http://localhost:3000');

  // Azure & Outgoing Teams State
  const [azureStatus, setAzureStatus] = useState<AzureConnection | null>(null);
  const [detectedTeams, setDetectedTeams] = useState<DetectedTeam[]>([]);
  const [syncChatId, setSyncChatId] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [autoPoll, setAutoPoll] = useState(true);
  const [serverAutoSync, setServerAutoSync] = useState<{
    active: boolean;
    intervalSeconds: number;
    lastSyncTime: string | null;
  } | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<{
    success: boolean;
    message: string;
    count?: number;
  } | null>(null);

  // Outgoing Webhook & Test Send State
  const [webhookUrl, setWebhookUrl] = useState('');
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [webhookFeedback, setWebhookFeedback] = useState<{ success: boolean; message: string } | null>(null);
  const [testSending, setTestSending] = useState(false);
  const [testSendResult, setTestSendResult] = useState<{ success: boolean; message: string; method?: string } | null>(null);
  const [showSetupGuide, setShowSetupGuide] = useState(false);

  // Teams Watcher State
  const [watcherStatus, setWatcherStatus] = useState<{
    active: boolean;
    enabled: boolean;
    intervalMinutes: number;
    lastRunTime: string | null;
    lastResult: {
      timestamp: string;
      durationMs: number;
      success: boolean;
      messagesScanned: number;
      missedFound: number;
      recoveredCount: number;
      stillPendingCount: number;
      recoveredWorkOrders: Array<{ wo_number: string; wo_id?: number; clientName?: string; llcName?: string; sender: string }>;
      pendingItems: Array<{ wo_number: string; sender: string; missingReason: string; createdAt: string; rawSnippet: string }>;
    } | null;
  } | null>(null);
  const [watcherRunning, setWatcherRunning] = useState(false);
  const [watcherFeedback, setWatcherFeedback] = useState<{ success: boolean; message: string } | null>(null);
  const [watcherInterval, setWatcherInterval] = useState(15);
  const [updatingWatcherConfig, setUpdatingWatcherConfig] = useState(false);

  const fetchMessages = async () => {
    try {
      const res = await fetch('/api/teams/webhook');
      const data = await res.json();
      setMessages(data.messages || []);
    } catch (e) {
      console.error('Failed to fetch messages:', e);
    }
  };

  const fetchAzureStatus = async () => {
    try {
      const res = await fetch('/api/teams/azure-sync');
      const data = await res.json();
      setAzureStatus(data.connection || null);
      setDetectedTeams(data.teams || []);
      if (data.targetGroupName) setTargetGroup(data.targetGroupName);
      if (data.savedChatId) setSyncChatId(data.savedChatId);
      if (data.webhookUrl) setWebhookUrl(data.webhookUrl);
      if (data.autoSync) setServerAutoSync(data.autoSync);
    } catch (e) {
      console.error('Failed to fetch Azure status:', e);
    }
  };

  const fetchWatcherStatus = async () => {
    try {
      const res = await fetch('/api/teams/watcher');
      if (res.ok) {
        const data = await res.json();
        setWatcherStatus(data.status || null);
        if (data.status?.intervalMinutes) {
          setWatcherInterval(data.status.intervalMinutes);
        }
      }
    } catch (e) {
      console.error('Failed to fetch watcher status:', e);
    }
  };

  const handleRunWatcher = async () => {
    setWatcherRunning(true);
    setWatcherFeedback(null);
    try {
      const res = await fetch('/api/teams/watcher', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'run' }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setWatcherFeedback({
          success: true,
          message: data.message || 'Watcher check completed successfully!',
        });
        fetchWatcherStatus();
        fetchMessages();
      } else {
        setWatcherFeedback({
          success: false,
          message: data.error || 'Watcher check failed.',
        });
      }
    } catch {
      setWatcherFeedback({
        success: false,
        message: 'Network error executing watcher check.',
      });
    } finally {
      setWatcherRunning(false);
    }
  };

  const handleUpdateWatcherInterval = async (newMins: number) => {
    setUpdatingWatcherConfig(true);
    setWatcherInterval(newMins);
    try {
      const res = await fetch('/api/teams/watcher', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'configure', intervalMinutes: newMins, enabled: true }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        fetchWatcherStatus();
      }
    } catch (e) {
      console.error('Failed to update watcher interval:', e);
    } finally {
      setUpdatingWatcherConfig(false);
    }
  };

  useEffect(() => {
    if (!authLoading && (!user || !isAdmin(user.role))) {
      router.push('/dashboard');
      return;
    }
    if (user && isAdmin(user.role)) {
      fetchMessages();
      fetchAzureStatus();
      fetchWatcherStatus();
      fetch('/api/users')
        .then(r => r.json())
        .then(d => setSystemUsers(d.users || []))
        .catch(err => console.error('Failed to load users for simulator:', err));
      if (typeof window !== 'undefined') {
        setOriginUrl(window.location.origin);
      }
    }
  }, [user, authLoading, router]);

  // Periodic refresh for simulator view (every 60s)
  useEffect(() => {
    if (!autoPoll) return;
    const interval = setInterval(() => {
      fetchMessages();
      fetchAzureStatus();
      fetchWatcherStatus();
    }, 60000);
    return () => clearInterval(interval);
  }, [autoPoll]);

  const handleSendMessage = async (msgToSend?: string) => {
    const text = msgToSend || chatInput;
    if (!text.trim()) return;

    setSending(true);
    setLastResult(null);

    const emailMatch = sender.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
    const senderEmail = emailMatch ? emailMatch[1] : (sender.includes('@') ? sender.trim() : undefined);

    try {
      const res = await fetch('/api/teams/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sender: sender || 'robert@winbridgebd.com',
          sender_email: senderEmail,
          message: text,
        }),
      });

      const data = await res.json();
      setLastResult(data);
      if (!msgToSend) setChatInput('');
      fetchMessages();
    } catch {
      setLastResult({ success: false, message: 'Network error communicating with Teams webhook' });
    } finally {
      setSending(false);
    }
  };

  const handleAzureSync = async () => {
    if (!syncChatId.trim()) return;
    setSyncing(true);
    setSyncFeedback(null);

    try {
      const res = await fetch('/api/teams/azure-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId: syncChatId.trim(),
        }),
      });

      const data = await res.json();
      if (data.success) {
        setSyncFeedback({
          success: true,
          message: `Successfully synchronized ${data.processedCount} message(s) from Microsoft Teams.`,
          count: data.processedCount,
        });
        fetchMessages();
      } else {
        setSyncFeedback({
          success: false,
          message: data.error || 'Failed to sync with Microsoft Graph API',
        });
      }
    } catch {
      setSyncFeedback({
        success: false,
        message: 'Network error communicating with Azure Graph API sync endpoint',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveWebhook = async () => {
    setSavingWebhook(true);
    setWebhookFeedback(null);
    try {
      const res = await fetch('/api/teams/azure-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: webhookUrl.trim(),
          onlySaveSettings: true,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setWebhookFeedback({ success: true, message: 'Teams Webhook URL saved successfully!' });
        fetchAzureStatus();
      } else {
        setWebhookFeedback({ success: false, message: data.error || 'Failed to save webhook URL' });
      }
    } catch {
      setWebhookFeedback({ success: false, message: 'Network error saving webhook URL' });
    } finally {
      setSavingWebhook(false);
    }
  };

  const handleTestSend = async () => {
    setTestSending(true);
    setTestSendResult(null);
    try {
      const res = await fetch('/api/teams/test-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId: syncChatId.trim(),
          webhookUrl: webhookUrl.trim(),
          message: `🔔 WinGrow Test Ping: Outgoing Teams bot messaging is working! (Sent at ${formatUtcMinus5DateTime(new Date(), { shortTz: true })})`,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setTestSendResult({
          success: true,
          message: `Message posted successfully into Teams via ${data.method || 'Teams'}! Check your Microsoft Teams chat.`,
          method: data.method,
        });
        fetchMessages();
      } else {
        setTestSendResult({
          success: false,
          message: data.error || 'Failed to post message into Microsoft Teams.',
        });
      }
    } catch {
      setTestSendResult({
        success: false,
        message: 'Network error sending test message.',
      });
    } finally {
      setTestSending(false);
    }
  };

  const handleSimulateNewWO = () => {
    const randomNum = Math.floor(100 + Math.random() * 900);
    const newWo = `WO-2026-${randomNum}`;
    const text = `New Work Order Received from Client:\n` +
      `WO Number: ${newWo}\n` +
      `Address: ${randomNum} West Peachtree St, Atlanta, GA 30308\n` +
      `Client: Acme Corp\n` +
      `LLC: Goldbrick LLC\n` +
      `PPW: PPW-${randomNum}\n` +
      `PPW Date: ${new Date().toISOString().split('T')[0]}\n` +
      `Due Date: 2026-10-28\n` +
      `Priority: High\n` +
      `Please assign to BDO and CRO.`;
    setChatInput(text);
  };

  const handleSimulateBidRequestWO = () => {
    const randomNum = Math.floor(100 + Math.random() * 900);
    const newWo = `WO-2026-${randomNum}`;
    const text = `New Work Order Received from Client:\n` +
      `WO Number: ${newWo}\n` +
      `Work Type: Bid Request\n` +
      `Address: ${randomNum} Elm St, Dallas, TX 75201\n` +
      `Client: Acme Corp\n` +
      `LLC: Goldbrick LLC\n` +
      `PPW: PPW-${randomNum}\n` +
      `PPW Date: ${new Date().toISOString().split('T')[0]}\n` +
      `Due Date: 2026-10-30\n` +
      `Priority: Medium\n` +
      `Please provide bid inspection estimate.`;
    setChatInput(text);
  };

  const handleSimulateBidApprovalWO = () => {
    const randomNum = Math.floor(100 + Math.random() * 900);
    const newWo = `WO-2026-${randomNum}`;
    const text = `Client Bid Approval Received:\n` +
      `WO Number: ${newWo}\n` +
      `Work Type: Bid Approval\n` +
      `Approval Amount: $450.00\n` +
      `Address: ${randomNum} Ocean Ave, Miami, FL 33139\n` +
      `Client: MCS\n` +
      `LLC: Ezze\n` +
      `PPW: PPW-${randomNum}\n` +
      `PPW Date: ${new Date().toISOString().split('T')[0]}\n` +
      `Due Date: 2026-10-25\n` +
      `Priority: High\n` +
      `Approved amount of $450.00 for completion.`;
    setChatInput(text);
  };

  const handleSimulateUrgentWO = () => {
    const randomNum = Math.floor(100 + Math.random() * 900);
    const newWo = `WO-2026-${randomNum}`;
    const text = `🚨 URGENT WO DISPATCH:\n` +
      `WO Number: ${newWo}\n` +
      `Address: ${randomNum} Michigan Ave, Chicago, IL 60611\n` +
      `Client: MCS\n` +
      `LLC: Ezze\n` +
      `PPW: PPW-${randomNum}\n` +
      `PPW Date: ${new Date().toISOString().split('T')[0]}\n` +
      `Due Date: 2026-10-05\n` +
      `Priority: Urgent\n` +
      `Immediate attention required!`;
    setChatInput(text);
  };

  const handleSimulateMissingEntityWO = () => {
    const randomNum = Math.floor(100 + Math.random() * 900);
    const newWo = `WO-2026-${randomNum}`;
    const text = `WO Number: ${newWo}\n` +
      `Address: ${randomNum} Washington St, Boston, MA 02108\n` +
      `Client: Unregistered Bank Corp\n` +
      `LLC: Unknown Holdings LLC\n` +
      `Priority: High\n` +
      `Please assign WO.`;
    setChatInput(text);
  };

  const handleSimulateUpdateWO = () => {
    const text = `Update for WO-2026-001:\n` +
      `Address: 123 Main St, Suite 800 (Renovated), New York, NY 10001\n` +
      `Priority: Urgent\n` +
      `Due Date: 2026-10-14\n` +
      `Note: Client requested priority escalation.`;
    setChatInput(text);
  };

  const handleCheckRtv = async () => {
    setCheckingRtv(true);
    setRtvResult(null);
    try {
      const res = await fetch('/api/cron/check-rtv');
      const data = await res.json();
      setRtvResult(data.message);
    } catch {
      setRtvResult('Error triggering RTV escalation check');
    } finally {
      setCheckingRtv(false);
    }
  };

  const copyWebhookUrl = () => {
    const url = `${window.location.origin}/api/teams/webhook`;
    copyTextToClipboard(url).then((ok) => {
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      }
    });
  };

  if (authLoading || !user || !isAdmin(user.role)) {
    return <div className="loading-spinner"><div className="spinner" /></div>;
  }

  return (
    <>
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <h2>Microsoft Teams Ingestion & Live Integration</h2>
            <p>Direct Microsoft Graph API sync & Webhook ingestion for automatic Work Order creation and updates</p>
          </div>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button className="btn btn-secondary" onClick={copyWebhookUrl}>
              {copied ? '✓ Webhook Copied' : '📋 Copy Webhook URL'}
            </button>
          </div>
        </div>
      </div>

      {/* Azure AD Live Connection Status Banner */}
      <div style={{
        background: 'linear-gradient(135deg, rgba(30, 41, 69, 0.9) 0%, rgba(20, 28, 48, 0.95) 100%)',
        border: '1px solid rgba(99, 102, 241, 0.3)',
        borderRadius: 'var(--radius-lg)',
        padding: '16px 20px',
        marginBottom: 'var(--space-xl)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '14px',
        boxShadow: 'var(--shadow-md)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{
            width: '42px',
            height: '42px',
            borderRadius: '10px',
            background: 'linear-gradient(135deg, #0078d4 0%, #004578 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '22px',
            boxShadow: '0 2px 10px rgba(0, 120, 212, 0.4)'
          }}>
            ⚡
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontWeight: 700, fontSize: '15px', color: 'var(--text-primary)' }}>
                Microsoft Entra ID / Azure AD Integration
              </span>
              {azureStatus?.connected ? (
                <span style={{ fontSize: '11px', background: 'rgba(34, 197, 94, 0.2)', color: '#4ade80', padding: '2px 8px', borderRadius: '4px', border: '1px solid rgba(34, 197, 94, 0.3)', fontWeight: 600 }}>
                  ● ACTIVE: {azureStatus.appName}
                </span>
              ) : (
                <span style={{ fontSize: '11px', background: 'rgba(239, 68, 68, 0.2)', color: '#f87171', padding: '2px 8px', borderRadius: '4px', fontWeight: 600 }}>
                  ● DISCONNECTED
                </span>
              )}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '3px' }}>
              Tenant: <code style={{ color: 'var(--accent-primary-hover)' }}>{azureStatus?.tenantId || '2fd6ec37-10d6-4161-bd34-975632a7e8f5'}</code> · Client: <code style={{ color: 'var(--accent-primary-hover)' }}>{azureStatus?.clientId || 'e4126c49-36a7-4db3-afd7-9c99a035ba1f'}</code>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {(azureStatus?.roles || ['ChatMessage.Read.All', 'Chat.Read.All', 'ChannelMessage.Read.All', 'Chat.ReadWrite.All']).map((r, i) => (
            <span key={i} style={{
              fontSize: '10px',
              fontFamily: 'monospace',
              background: 'rgba(99, 102, 241, 0.15)',
              border: '1px solid rgba(99, 102, 241, 0.3)',
              color: 'var(--accent-primary-hover)',
              padding: '2px 6px',
              borderRadius: '4px'
            }}>
              ✓ {r}
            </span>
          ))}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)', gap: 'var(--space-xl)', alignItems: 'start' }}>
        
        {/* Left Column: Teams Chat Simulator & Feed */}
        <div>
          <div className="card" style={{ padding: 0, overflow: 'hidden', border: '1px solid #4a548c' }}>
            
            {/* Teams Channel Header */}
            <div style={{
              background: 'linear-gradient(135deg, #333a6b 0%, #202444 100%)',
              padding: '16px 20px',
              borderBottom: '1px solid rgba(255,255,255,0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '10px',
                  background: 'linear-gradient(135deg, #6264a7 0%, #464775 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '20px',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.3)'
                }}>
                  💬
                </div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '15px', color: '#fff', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    # {targetGroup}
                    <span style={{ fontSize: '10px', background: 'rgba(34, 197, 94, 0.2)', color: '#4ade80', padding: '1px 6px', borderRadius: '4px', border: '1px solid rgba(34, 197, 94, 0.3)' }}>
                      TARGET GROUP
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.7)' }}>
                    Teams Group Chat: &quot;{targetGroup}&quot; · Ready for WO Ingestion
                  </div>
                </div>
              </div>
              <button
                className="btn btn-ghost btn-sm"
                onClick={fetchMessages}
                title="Refresh chat messages"
                style={{ color: '#fff' }}
              >
                🔄 Refresh
              </button>
            </div>

            {/* Quick Templates Bar */}
            <div style={{
              background: 'var(--bg-tertiary)',
              padding: '12px 16px',
              borderBottom: '1px solid var(--border-secondary)',
              display: 'flex',
              gap: '8px',
              flexWrap: 'wrap',
              alignItems: 'center'
            }}>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>Quick Presets:</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ fontSize: '11px', padding: '4px 10px' }}
                onClick={handleSimulateNewWO}
              >
                🚀 New WO Preset
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ fontSize: '11px', padding: '4px 10px' }}
                onClick={handleSimulateBidRequestWO}
              >
                📋 Bid Request
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ fontSize: '11px', padding: '4px 10px', borderColor: 'rgba(16, 185, 129, 0.4)', color: '#34d399' }}
                onClick={handleSimulateBidApprovalWO}
              >
                💵 Bid Approval ($450)
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ fontSize: '11px', padding: '4px 10px' }}
                onClick={handleSimulateUrgentWO}
              >
                🔥 Urgent WO Preset
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ fontSize: '11px', padding: '4px 10px', borderColor: 'rgba(239, 68, 68, 0.4)', color: '#f87171' }}
                onClick={handleSimulateMissingEntityWO}
              >
                ⚠️ Test Unregistered LLC/Client
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ fontSize: '11px', padding: '4px 10px' }}
                onClick={handleSimulateUpdateWO}
              >
                🔄 Update WO-2026-001
              </button>
            </div>

            {/* Live Result Notification */}
            {lastResult && (
              <div style={{
                margin: '16px',
                padding: '12px 16px',
                borderRadius: '8px',
                background: lastResult.success ? 'rgba(34, 197, 94, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                border: `1px solid ${lastResult.success ? 'rgba(34, 197, 94, 0.4)' : 'rgba(239, 68, 68, 0.4)'}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px'
              }}>
                <div>
                  <span style={{ fontWeight: 600, color: lastResult.success ? 'var(--success)' : 'var(--error)' }}>
                    {lastResult.success ? (lastResult.action === 'created' ? '✨ New Work Order Created!' : '🔄 Work Order Updated!') : '❌ Ingestion Error'}
                  </span>
                  <div style={{ fontSize: '13px', color: 'var(--text-primary)', marginTop: '2px' }}>
                    {lastResult.message}
                  </div>
                  {lastResult.assigned_user && (
                    <div style={{ marginTop: '6px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span className="status-badge" data-status={lastResult.status || 'Not in Action'}>
                        {lastResult.status || 'Not in Action'}
                      </span>
                      <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                        👤 Auto-assigned to <strong>{lastResult.assigned_user.name}</strong> ({lastResult.assigned_user.email}) · Role: {lastResult.assigned_user.role}
                      </span>
                    </div>
                  )}
                </div>
                {lastResult.wo_id && (
                  <Link
                    href={`/work-orders/${lastResult.wo_id}`}
                    className="btn btn-primary btn-sm"
                    style={{ textDecoration: 'none' }}
                  >
                    View WO →
                  </Link>
                )}
              </div>
            )}

            {/* Message Feed */}
            <div style={{
              padding: '20px',
              minHeight: '280px',
              maxHeight: '420px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
              background: 'var(--bg-card)'
            }}>
              {messages.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text-muted)' }}>
                  <div style={{ fontSize: '32px', marginBottom: '8px' }}>💬</div>
                  <div style={{ fontWeight: 600 }}>No Teams messages received yet</div>
                  <div style={{ fontSize: '12px', marginTop: '4px' }}>
                    Use the presets above, type a message below, or sync from Azure Graph API to test automatic Work Order creation and updates!
                  </div>
                </div>
              ) : (
                messages.map(msg => {
                  const isBot = msg.sender.includes('Bot');
                  const isError = msg.action_taken === 'error' || msg.action_taken === 'rejected';
                  return (
                    <div key={msg.id} style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                      <div style={{
                        width: '34px',
                        height: '34px',
                        borderRadius: '50%',
                        background: isBot ? 'linear-gradient(135deg, #8b5cf6, #6d28d9)' : (msg.sender.includes('Dispatch') ? '#6366f1' : '#3b82f6'),
                        border: isBot ? '1px solid #a78bfa' : 'none',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 700,
                        fontSize: isBot ? '16px' : '12px',
                        color: '#fff',
                        flexShrink: 0
                      }}>
                        {isBot ? '🤖' : msg.sender.slice(0, 2).toUpperCase()}
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                          <span style={{ fontWeight: 600, fontSize: '13px', color: isBot ? 'var(--accent-primary-hover)' : 'var(--text-primary)' }}>
                            {msg.sender}
                          </span>
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            {formatUtcMinus5DateTime(msg.created_at, { includeSeconds: false, shortTz: true })}
                          </span>
                          {msg.action_taken && (
                            <span style={{
                              fontSize: '10px',
                              fontWeight: 600,
                              padding: '1px 6px',
                              borderRadius: '4px',
                              background: msg.action_taken === 'created' ? 'rgba(34, 197, 94, 0.15)' : isError ? 'rgba(239, 68, 68, 0.15)' : 'rgba(59, 130, 246, 0.15)',
                              color: msg.action_taken === 'created' ? 'var(--success)' : isError ? 'var(--error)' : 'var(--accent-primary)',
                              border: `1px solid ${msg.action_taken === 'created' ? 'rgba(34, 197, 94, 0.3)' : isError ? 'rgba(239, 68, 68, 0.3)' : 'rgba(59, 130, 246, 0.3)'}`
                            }}>
                              {msg.action_taken === 'error' ? 'ERROR (CONTACT HOD)' : msg.action_taken.toUpperCase()} {msg.parsed_wo_number ? `(${msg.parsed_wo_number})` : ''}
                            </span>
                          )}
                          {isBot && msg.delivery_status === 'delivered' && (
                            <span style={{
                              fontSize: '10px',
                              fontWeight: 600,
                              padding: '1px 6px',
                              borderRadius: '4px',
                              background: 'rgba(34, 197, 94, 0.2)',
                              color: '#4ade80',
                              border: '1px solid rgba(34, 197, 94, 0.4)'
                            }}>
                              ✓ POSTED TO TEAMS
                            </span>
                          )}
                          {isBot && msg.delivery_status === 'failed' && (
                            <span style={{
                              fontSize: '10px',
                              fontWeight: 600,
                              padding: '1px 6px',
                              borderRadius: '4px',
                              background: 'rgba(239, 68, 68, 0.2)',
                              color: '#f87171',
                              border: '1px solid rgba(239, 68, 68, 0.4)'
                            }}>
                              ⚠️ NOT DELIVERED TO TEAMS
                            </span>
                          )}
                        </div>
                        <div style={{
                          background: isError ? 'rgba(239, 68, 68, 0.08)' : (isBot ? 'rgba(99, 102, 241, 0.08)' : 'var(--bg-tertiary)'),
                          border: isError ? '1px solid rgba(239, 68, 68, 0.3)' : (isBot ? '1px solid rgba(99, 102, 241, 0.3)' : '1px solid var(--border-secondary)'),
                          borderRadius: '8px',
                          padding: '10px 14px',
                          fontSize: '13px',
                          whiteSpace: 'pre-wrap',
                          lineHeight: 1.5,
                          color: isError ? '#f87171' : 'var(--text-primary)',
                          fontFamily: msg.raw_message.includes('WO Number:') ? 'monospace' : 'inherit'
                        }}>
                          {msg.raw_message}
                          {isBot && msg.delivery_status === 'failed' && msg.delivery_error && (
                            <div style={{
                              marginTop: '8px',
                              padding: '8px 10px',
                              borderRadius: '6px',
                              background: 'rgba(239, 68, 68, 0.15)',
                              border: '1px solid rgba(239, 68, 68, 0.35)',
                              fontSize: '11px',
                              color: '#fca5a5',
                              lineHeight: 1.4
                            }}>
                              <strong>⚠️ Teams Chat Post Notice:</strong> {msg.delivery_error}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Input Bar */}
            <div style={{
              padding: '16px',
              background: 'var(--bg-secondary)',
              borderTop: '1px solid var(--border-secondary)'
            }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '10px' }}>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    list="users-datalist"
                    type="text"
                    className="form-input form-input-sm"
                    style={{ minWidth: '240px', flex: '1' }}
                    placeholder="Sender Email or Name (e.g. robert@winbridgebd.com)"
                    value={sender}
                    onChange={e => setSender(e.target.value)}
                  />
                  <datalist id="users-datalist">
                    {systemUsers.map(u => (
                      <option key={u.id} value={u.email}>{u.name} ({u.role})</option>
                    ))}
                  </datalist>

                  {systemUsers.length > 0 && (
                    <select
                      className="form-select form-select-sm"
                      style={{ maxWidth: '240px' }}
                      value={systemUsers.some(u => u.email === sender) ? sender : ''}
                      onChange={e => {
                        if (e.target.value) setSender(e.target.value);
                      }}
                    >
                      <option value="">Quick Pick Registered User...</option>
                      {systemUsers.map(u => (
                        <option key={u.id} value={u.email}>
                          {u.name} ({u.email}) · {u.role}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  💡 <strong>Auto-assignment:</strong> When imported from Teams, the sender&apos;s email is matched to a user in the system and automatically assigned (Status: <em>Not in Action</em>). Later HOD can re-assign if desired.
                </span>
              </div>
              <textarea
                className="form-textarea"
                rows={3}
                placeholder="Type or paste Teams group chat message containing WO details..."
                value={chatInput}
                onChange={e => setChatInput(e.target.value)}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px', gap: '8px' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => handleSendMessage()}
                  disabled={sending || !chatInput.trim()}
                >
                  {sending ? 'Sending...' : '📨 Send Message to Teams'}
                </button>
              </div>
            </div>

          </div>
        </div>

        {/* Right Column: Live Azure Sync & Webhook Docs */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)' }}>

          {/* Live Microsoft Graph Group Chat Sync */}
          <div className="card" style={{ border: '1px solid rgba(0, 120, 212, 0.4)' }}>
            <div className="card-header">
              <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                🔄 Live Teams Sync: &quot;{targetGroup}&quot;
              </h3>
            </div>
            
            <div style={{
              background: 'rgba(99, 102, 241, 0.1)',
              border: '1px solid rgba(99, 102, 241, 0.25)',
              borderRadius: '6px',
              padding: '10px 12px',
              marginBottom: '12px',
              fontSize: '12px',
              lineHeight: 1.5,
              color: 'var(--text-primary)'
            }}>
              <strong>📌 Setup for &quot;{targetGroup}&quot;:</strong>
              <ol style={{ paddingLeft: '18px', marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                <li>Open Microsoft Teams and locate the group chat <strong>&quot;{targetGroup}&quot;</strong></li>
                <li>Right-click the group chat or click <strong>...</strong> next to any message → select <strong>&quot;Copy link&quot;</strong></li>
                <li>Paste the copied link or chat ID below and click <strong>&quot;Connect &amp; Sync&quot;</strong></li>
              </ol>
            </div>

            <div className="form-group" style={{ marginBottom: '12px' }}>
              <label className="form-label" style={{ fontSize: '12px' }}>
                &quot;{targetGroup}&quot; Chat ID or Link
              </label>
              <input
                type="text"
                className="form-input form-input-sm"
                placeholder="Paste link: https://teams.microsoft.com/l/message/19:...@thread.v2/..."
                value={syncChatId}
                onChange={e => setSyncChatId(e.target.value)}
              />
            </div>

            {syncFeedback && (
              <div style={{
                padding: '10px 12px',
                borderRadius: '6px',
                background: syncFeedback.success ? 'rgba(34, 197, 94, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                border: `1px solid ${syncFeedback.success ? 'rgba(34, 197, 94, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`,
                color: syncFeedback.success ? 'var(--success)' : 'var(--error)',
                fontSize: '12px',
                marginBottom: '12px'
              }}>
                {syncFeedback.success ? '✅' : '❌'} {syncFeedback.message}
              </div>
            )}

            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={handleAzureSync}
              disabled={syncing || !syncChatId.trim()}
            >
              {syncing ? `Pulling from "${targetGroup}"...` : `📥 Connect & Sync "${targetGroup}"`}
            </button>

            {/* Server Auto-Sync Always Active (Every 60s) */}
            <div style={{ marginTop: '12px', padding: '10px 12px', background: 'rgba(34, 197, 94, 0.08)', borderRadius: '6px', border: '1px solid rgba(34, 197, 94, 0.3)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#22c55e', display: 'inline-block', boxShadow: '0 0 6px #22c55e' }}></span>
                  Server Auto-Sync Always Active (Every 60s)
                </span>
                <span style={{ fontSize: '10px', color: '#4ade80', fontWeight: 700, background: 'rgba(34, 197, 94, 0.2)', padding: '2px 6px', borderRadius: '4px' }}>
                  ● ALWAYS ACTIVE
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '11px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                The server daemon continuously pulls live messages from Microsoft Teams every 60 seconds automatically.
              </p>
              {serverAutoSync?.lastSyncTime && (
                <div style={{ marginTop: '4px', fontSize: '10px', color: 'var(--text-tertiary)' }}>
                  Last server run: {formatUtcMinus5DateTime(serverAutoSync.lastSyncTime, { shortTz: true })}
                </div>
              )}
            </div>
          </div>

          {/* Automatic Teams Chat Watcher (Missed WO Detector) */}
          <div className="card" style={{ border: '1px solid rgba(168, 85, 247, 0.4)' }}>
            <div className="card-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                🤖 Automatic Teams Chat Watcher
              </h3>
              {watcherStatus?.active ? (
                <span style={{ fontSize: '10px', background: 'rgba(168, 85, 247, 0.2)', color: '#c084fc', padding: '2px 8px', borderRadius: '4px', border: '1px solid rgba(168, 85, 247, 0.3)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#c084fc', display: 'inline-block', boxShadow: '0 0 6px #c084fc' }}></span>
                  WATCHER ACTIVE ({watcherStatus.intervalMinutes}m)
                </span>
              ) : (
                <span style={{ fontSize: '10px', background: 'rgba(239, 68, 68, 0.2)', color: '#f87171', padding: '2px 8px', borderRadius: '4px', fontWeight: 600 }}>
                  ● INACTIVE
                </span>
              )}
            </div>

            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5, marginBottom: '14px' }}>
              Continuously checks Teams chat every <strong>15–20 minutes</strong> for any missed work orders from today (e.g. employee posted with an unregistered Client or LLC). Once the client is registered in the system, the watcher automatically creates the Work Order!
            </p>

            {/* Quick Interval & Run Controls */}
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <label style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Interval:</label>
                <select
                  className="form-control"
                  style={{ width: '135px', padding: '6px 8px', fontSize: '12px' }}
                  value={watcherInterval}
                  onChange={(e) => handleUpdateWatcherInterval(Number(e.target.value))}
                  disabled={updatingWatcherConfig}
                >
                  <option value={15}>15 Minutes</option>
                  <option value={20}>20 Minutes</option>
                  <option value={30}>30 Minutes</option>
                </select>
              </div>

              <button
                type="button"
                className="btn btn-primary"
                style={{
                  flex: 1,
                  minWidth: '160px',
                  justifyContent: 'center',
                  background: 'linear-gradient(135deg, #9333ea 0%, #7e22ce 100%)',
                  borderColor: '#a855f7'
                }}
                onClick={handleRunWatcher}
                disabled={watcherRunning}
              >
                {watcherRunning ? '🔍 Checking Teams Chat...' : '🔍 Run Watcher Check Now'}
              </button>
            </div>

            {watcherFeedback && (
              <div style={{
                padding: '8px 12px',
                borderRadius: '6px',
                background: watcherFeedback.success ? 'rgba(34, 197, 94, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                border: `1px solid ${watcherFeedback.success ? 'rgba(34, 197, 94, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`,
                color: watcherFeedback.success ? 'var(--success)' : 'var(--error)',
                fontSize: '11px',
                marginBottom: '12px'
              }}>
                {watcherFeedback.success ? '✅' : '❌'} {watcherFeedback.message}
              </div>
            )}

            {/* Statistics Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', marginBottom: '12px' }}>
              <div style={{ background: 'var(--bg-input)', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-primary)', textAlign: 'center' }}>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Missed Scanned</div>
                <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
                  {watcherStatus?.lastResult?.missedFound ?? 0}
                </div>
              </div>
              <div style={{ background: 'rgba(34, 197, 94, 0.08)', padding: '8px 10px', borderRadius: '6px', border: '1px solid rgba(34, 197, 94, 0.3)', textAlign: 'center' }}>
                <div style={{ fontSize: '10px', color: '#4ade80', textTransform: 'uppercase' }}>WOs Recovered</div>
                <div style={{ fontSize: '16px', fontWeight: 700, color: '#4ade80', marginTop: '2px' }}>
                  {watcherStatus?.lastResult?.recoveredCount ?? 0}
                </div>
              </div>
              <div style={{ background: (watcherStatus?.lastResult?.stillPendingCount ?? 0) > 0 ? 'rgba(245, 158, 11, 0.1)' : 'var(--bg-input)', padding: '8px 10px', borderRadius: '6px', border: (watcherStatus?.lastResult?.stillPendingCount ?? 0) > 0 ? '1px solid rgba(245, 158, 11, 0.4)' : '1px solid var(--border-primary)', textAlign: 'center' }}>
                <div style={{ fontSize: '10px', color: (watcherStatus?.lastResult?.stillPendingCount ?? 0) > 0 ? '#fbbf24' : 'var(--text-muted)', textTransform: 'uppercase' }}>Awaiting Client</div>
                <div style={{ fontSize: '16px', fontWeight: 700, color: (watcherStatus?.lastResult?.stillPendingCount ?? 0) > 0 ? '#fbbf24' : 'var(--text-primary)', marginTop: '2px' }}>
                  {watcherStatus?.lastResult?.stillPendingCount ?? 0}
                </div>
              </div>
            </div>

            {/* Pending Items List */}
            {(watcherStatus?.lastResult?.pendingItems && watcherStatus.lastResult.pendingItems.length > 0) && (
              <div style={{ marginTop: '12px', borderTop: '1px solid var(--border-secondary)', paddingTop: '10px' }}>
                <div style={{ fontSize: '11px', fontWeight: 600, color: '#fbbf24', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  ⚠️ Messages Waiting for Registered Entities:
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '180px', overflowY: 'auto' }}>
                  {watcherStatus.lastResult.pendingItems.map((item, idx) => (
                    <div key={idx} style={{
                      padding: '8px 10px',
                      borderRadius: '6px',
                      background: 'rgba(245, 158, 11, 0.08)',
                      border: '1px solid rgba(245, 158, 11, 0.25)',
                      fontSize: '11px'
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '3px' }}>
                        <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>WO# {item.wo_number}</span>
                        <span style={{ fontSize: '10px', color: 'var(--text-tertiary)' }}>{formatUtcMinus5DateTime(item.createdAt, { shortTz: true })}</span>
                      </div>
                      <div style={{ color: '#fde047', fontSize: '11px', marginBottom: '4px' }}>
                        {item.missingReason}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>From: {item.sender}</span>
                        <Link href="/admin/clients" className="btn btn-secondary" style={{ padding: '2px 6px', fontSize: '10px' }}>
                          + Add Client
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Recovered Items List */}
            {(watcherStatus?.lastResult?.recoveredWorkOrders && watcherStatus.lastResult.recoveredWorkOrders.length > 0) && (
              <div style={{ marginTop: '12px', borderTop: '1px solid var(--border-secondary)', paddingTop: '10px' }}>
                <div style={{ fontSize: '11px', fontWeight: 600, color: '#4ade80', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  🎉 Recently Recovered & Created WOs:
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {watcherStatus.lastResult.recoveredWorkOrders.map((wo, idx) => (
                    <div key={idx} style={{
                      padding: '6px 10px',
                      borderRadius: '6px',
                      background: 'rgba(34, 197, 94, 0.08)',
                      border: '1px solid rgba(34, 197, 94, 0.25)',
                      fontSize: '11px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center'
                    }}>
                      <div>
                        <span style={{ fontWeight: 700, color: '#4ade80' }}>WO# {wo.wo_number}</span>
                        <span style={{ color: 'var(--text-secondary)', marginLeft: '6px' }}>Client: {wo.clientName}</span>
                      </div>
                      {wo.wo_id && (
                        <Link href={`/work-orders/${wo.wo_id}`} className="btn btn-secondary" style={{ padding: '2px 6px', fontSize: '10px' }}>
                          View WO →
                        </Link>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {watcherStatus?.lastRunTime && (
              <div style={{ marginTop: '10px', fontSize: '10px', color: 'var(--text-tertiary)', textAlign: 'right' }}>
                Last check: {formatUtcMinus5DateTime(watcherStatus.lastRunTime, { shortTz: true })} · Recurring: every {watcherStatus.intervalMinutes}m
              </div>
            )}
          </div>

          {/* Outgoing Teams Bot Delivery & Live Test Card */}
          <div className="card" style={{ border: '1px solid rgba(99, 102, 241, 0.4)' }}>
            <div className="card-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                📤 Outgoing Bot Delivery to Teams
              </h3>
              {azureStatus?.canSendViaGraph ? (
                <span style={{ fontSize: '10px', background: 'rgba(34, 197, 94, 0.2)', color: '#4ade80', padding: '2px 8px', borderRadius: '4px', border: '1px solid rgba(34, 197, 94, 0.3)', fontWeight: 600 }}>
                  ● GRAPH API ACTIVE
                </span>
              ) : (azureStatus?.webhookConfigured || webhookUrl) ? (
                <span style={{ fontSize: '10px', background: 'rgba(34, 197, 94, 0.2)', color: '#4ade80', padding: '2px 8px', borderRadius: '4px', border: '1px solid rgba(34, 197, 94, 0.3)', fontWeight: 600 }}>
                  ● WEBHOOK ACTIVE
                </span>
              ) : (
                <span style={{ fontSize: '10px', background: 'rgba(239, 68, 68, 0.2)', color: '#f87171', padding: '2px 8px', borderRadius: '4px', border: '1px solid rgba(239, 68, 68, 0.3)', fontWeight: 600 }}>
                  ⚠️ SETUP REQUIRED
                </span>
              )}
            </div>

            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5, marginBottom: '12px' }}>
              When a WO is rejected (e.g. unknown Client or LLC), WinGrow automatically replies into the real Microsoft Teams chat mentioning the sender.
            </p>

            {/* Outgoing Mode Status */}
            {!azureStatus?.canSendViaGraph && !azureStatus?.webhookConfigured && !webhookUrl && (
              <div style={{
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                borderRadius: '6px',
                padding: '10px 12px',
                marginBottom: '12px',
                fontSize: '12px',
                color: '#fca5a5',
                lineHeight: 1.5
              }}>
                <strong>⚠️ Why the bot couldn&apos;t post to Teams:</strong>
                <div style={{ marginTop: '4px' }}>
                  The Azure AD App <code>RnD WO Import Automation</code> has read permissions, but lacks <code>ChatMessage.Send.All</code> to send messages via Microsoft Graph API.
                </div>
                <div style={{ marginTop: '6px', color: '#fff' }}>
                  👉 <strong>Fix:</strong> Either paste a <strong>Teams Webhook URL</strong> below (1 minute, recommended), or add <strong>ChatMessage.Send.All</strong> in Azure Portal.
                </div>
              </div>
            )}

            {/* Webhook Configuration Field */}
            <div className="form-group" style={{ marginBottom: '10px' }}>
              <label className="form-label" style={{ fontSize: '12px', display: 'flex', justifyContent: 'space-between' }}>
                <span>Teams Workflows Webhook URL</span>
                <span style={{ color: 'var(--text-muted)', fontWeight: 'normal' }}>Recommended</span>
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  className="form-input form-input-sm"
                  placeholder="https://...logic.azure.com/... or Teams Webhook URL"
                  value={webhookUrl}
                  onChange={e => setWebhookUrl(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleSaveWebhook}
                  disabled={savingWebhook}
                >
                  {savingWebhook ? 'Saving...' : '💾 Save'}
                </button>
              </div>
            </div>

            {webhookFeedback && (
              <div style={{
                padding: '8px 10px',
                borderRadius: '6px',
                background: webhookFeedback.success ? 'rgba(34, 197, 94, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                border: `1px solid ${webhookFeedback.success ? 'rgba(34, 197, 94, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`,
                color: webhookFeedback.success ? 'var(--success)' : 'var(--error)',
                fontSize: '11px',
                marginBottom: '10px'
              }}>
                {webhookFeedback.success ? '✅' : '❌'} {webhookFeedback.message}
              </div>
            )}

            {/* Live Test Send to Teams Button */}
            <div style={{ marginBottom: '12px' }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={handleTestSend}
                disabled={testSending || (!syncChatId && !webhookUrl)}
              >
                {testSending ? 'Sending Test Message to Teams...' : '⚡ Test Send Ping to Real Teams Chat'}
              </button>
            </div>

            {testSendResult && (
              <div style={{
                padding: '10px 12px',
                borderRadius: '6px',
                background: testSendResult.success ? 'rgba(34, 197, 94, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                border: `1px solid ${testSendResult.success ? 'rgba(34, 197, 94, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`,
                color: testSendResult.success ? 'var(--success)' : 'var(--error)',
                fontSize: '12px',
                lineHeight: 1.5,
                marginBottom: '12px'
              }}>
                <div><strong>{testSendResult.success ? '✅ Sent Successfully!' : '❌ Send Failed:'}</strong> {testSendResult.message}</div>
              </div>
            )}

            {/* Collapsible Setup Instructions */}
            <div style={{ borderTop: '1px solid var(--border-secondary)', paddingTop: '10px' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ width: '100%', justifyContent: 'space-between', padding: '4px 6px', fontSize: '11px', color: 'var(--accent-primary-hover)' }}
                onClick={() => setShowSetupGuide(!showSetupGuide)}
              >
                <span>{showSetupGuide ? '▼ Hide Setup Guide' : '► How to Enable Teams Chat Posting (2 Options)'}</span>
                <span>{showSetupGuide ? '▲' : '▼'}</span>
              </button>

              {showSetupGuide && (
                <div style={{ marginTop: '8px', fontSize: '11px', lineHeight: 1.6, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ padding: '8px', background: 'var(--bg-tertiary)', borderRadius: '6px' }}>
                    <strong style={{ color: 'var(--text-primary)' }}>Option A: Teams Workflows Webhook (1 Min, Easiest):</strong>
                    <ol style={{ paddingLeft: '16px', marginTop: '4px' }}>
                      <li>In Microsoft Teams, open group chat <strong>&quot;{targetGroup}&quot;</strong></li>
                      <li>Click <strong>...</strong> (top right) or &quot;+&quot; → <strong>Workflows</strong></li>
                      <li>Search for template: <em>&quot;Post to a chat when a webhook request is received&quot;</em></li>
                      <li>Follow the prompt to create the flow and copy the generated Webhook URL</li>
                      <li>Paste into the box above and click <strong>&quot;Save&quot;</strong>, then click <strong>&quot;Test Send&quot;</strong>!</li>
                    </ol>
                  </div>
                  <div style={{ padding: '8px', background: 'var(--bg-tertiary)', borderRadius: '6px' }}>
                    <strong style={{ color: 'var(--text-primary)' }}>Option B: Azure Portal Direct API:</strong>
                    <ol style={{ paddingLeft: '16px', marginTop: '4px' }}>
                      <li>Open <a href="https://portal.azure.com" target="_blank" rel="noreferrer" style={{ color: 'var(--accent-primary-hover)' }}>Azure Portal</a> → <strong>Microsoft Entra ID</strong> → <strong>App registrations</strong></li>
                      <li>Open app: <code>RnD WO Import Automation</code> (ID: <code>e4126c49-36a7-4db3-afd7-9c99a035ba1f</code>)</li>
                      <li>Go to <strong>API permissions</strong> → <strong>+ Add a permission</strong> → <strong>Microsoft Graph</strong> → <strong>Application permissions</strong></li>
                      <li>Check <code>ChatMessage.Send.All</code> and click <strong>Add permissions</strong></li>
                      <li>Click <strong>&quot;Grant admin consent for winbridgebd.com&quot;</strong></li>
                    </ol>
                  </div>
                </div>
              )}
            </div>

          </div>
          
          {/* Automated 48-Hour RTV Escalation Card */}
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">⏱️ 48-Hour RTV Escalation Rule</h3>
            </div>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: '14px' }}>
              <strong>Workflow Rule:</strong> If a Work Order remains in <strong>RTV (Return to Vendor)</strong> stage for more than 48 hours, it will automatically escalate to <strong>Issue status with High priority</strong>.
            </p>
            {rtvResult && (
              <div style={{
                padding: '10px 14px',
                borderRadius: '6px',
                background: 'rgba(99, 102, 241, 0.1)',
                border: '1px solid rgba(99, 102, 241, 0.3)',
                color: 'var(--accent-primary-hover)',
                fontSize: '12px',
                marginBottom: '14px'
              }}>
                ℹ️ {rtvResult}
              </div>
            )}
            <button
              className="btn btn-secondary"
              onClick={handleCheckRtv}
              disabled={checkingRtv}
              style={{ width: '100%' }}
            >
              {checkingRtv ? 'Checking...' : '⚡ Run 48h RTV Escalation Check Now'}
            </button>
          </div>

          {/* Webhook Specification & cURL Guide */}
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">🔌 Webhook Endpoint</h3>
            </div>
            <div style={{ marginBottom: '12px' }}>
              <span className="label" style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>HTTP POST URL</span>
              <div style={{
                background: 'var(--bg-input)',
                border: '1px solid var(--border-primary)',
                padding: '8px 12px',
                borderRadius: '6px',
                fontFamily: 'monospace',
                fontSize: '12px',
                marginTop: '4px',
                wordBreak: 'break-all',
                color: 'var(--accent-primary-hover)'
              }}>
                {originUrl}/api/teams/webhook
              </div>
            </div>

            <span className="label" style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)' }}>Sample cURL Payload</span>
            <pre style={{
              background: 'var(--bg-input)',
              border: '1px solid var(--border-primary)',
              padding: '10px',
              borderRadius: '6px',
              fontFamily: 'monospace',
              fontSize: '11px',
              color: 'var(--text-primary)',
              overflowX: 'auto',
              whiteSpace: 'pre-wrap',
              marginTop: '4px'
            }}>
{`curl -X POST ${originUrl}/api/teams/webhook \\
  -H "Content-Type: application/json" \\
  -d '{
    "sender": "WO# Import group Dispatcher",
    "message": "[WO# Import group]\\nWO Number: WO-2026-110\\nAddress: 550 Broad St, Newark, NJ\\nClient: Acme Corp\\nPriority: High"
  }'`}
            </pre>
          </div>

        </div>

      </div>
    </>
  );
}
