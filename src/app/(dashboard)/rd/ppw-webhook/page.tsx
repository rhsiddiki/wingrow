'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useAuth, isHod } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import { copyTextToClipboard } from '@/lib/clipboard';

type QueueStatus = {
  running: boolean;
  timerActive: boolean;
  queueCount: number;
  lastRunTime: string | null;
  lastResult: {
    timestamp: string;
    processed: number;
    success: number;
    failed: number;
    error?: string;
  } | null;
};

type PpwLog = {
  id: number;
  wo_id: number;
  comment_id: number | null;
  wo_number: string;
  llc_name: string | null;
  endpoint_url: string;
  response_status: number | null;
  response_body: string | null;
  success: number;
  error_message: string | null;
  created_at: string;
};

type TestResult = {
  success: boolean;
  status?: number;
  body?: string;
  error?: string;
};

const SAMPLE_PAYLOAD = `{
  "event": "wo_comment_added",
  "department": "RESIDENTIAL_DEVELOPMENT",
  "wo_id": 2154,
  "wo_number": "10025902",
  "llc_name": "Residential LLC",
  "client_name": "Sample Client",
  "rd_stage": "In progress",
  "ppw_number": "123456",
  "address": "123 Main St, Dallas, TX 75201",
  "work_type": "Interior Renovation",
  "comment_id": 5120,
  "comment": "[Author Name]: Contractor arrived on site.",
  "note": "[Author Name]: Contractor arrived on site.",
  "job_note": "[Author Name]: Contractor arrived on site.",
  "raw_comment": "Contractor arrived on site.",
  "comment_type": "general",
  "author_name": "Author Name",
  "posted_by": "Author Name",
  "user_name": "Author Name",
  "author": {
    "id": 48,
    "name": "Author Name",
    "email": "user@wingrow.com",
    "role": "CRO"
  },
  "created_at": "2026-12-21 11:00:00",
  "timestamp": "2026-12-21T16:00:00.000Z"
}`;

export default function RdPpwWebhookPage() {
  const { user } = useAuth();
  const { activeDepartment } = useDepartment();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [enabled, setEnabled] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [queueStatus, setQueueStatus] = useState<QueueStatus | null>(null);
  const [logs, setLogs] = useState<PpwLog[]>([]);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [processingQueue, setProcessingQueue] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const userDept = (user?.department || 'PRESERVATION').toUpperCase();
  const canAccess = Boolean(
    user &&
      isHod(user.role) &&
      (user.role === 'SUPER_ADMIN' || userDept === 'RESIDENTIAL_DEVELOPMENT' || userDept === 'ALL')
  );

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const fetchSettings = useCallback(async () => {
    if (!canAccess) {
      setLoading(false);
      return;
    }
    setError('');
    try {
      const res = await fetch('/api/rd/ppw-webhook');
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load Residential PPW webhook settings');
      }
      setEnabled(Boolean(data.enabled));
      setWebhookUrl(data.webhookUrl || '');
      setApiKey(data.apiKey || '');
      setQueueStatus(data.queueStatus || null);
      setLogs(Array.isArray(data.logs) ? data.logs : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load webhook configuration');
    } finally {
      setLoading(false);
    }
  }, [canAccess]);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await fetch('/api/rd/ppw-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save',
          enabled,
          webhookUrl: webhookUrl.trim(),
          apiKey: apiKey.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save settings');
      }
      setEnabled(Boolean(data.enabled));
      setWebhookUrl(data.webhookUrl || '');
      setApiKey(data.apiKey || '');
      if (data.queueStatus) setQueueStatus(data.queueStatus);
      showToast('success', 'Residential PPW webhook settings saved.');
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    const targetUrl = webhookUrl.trim();
    if (!targetUrl) {
      showToast('error', 'Enter a webhook endpoint URL first.');
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/rd/ppw-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test',
          url: targetUrl,
          apiKey: apiKey.trim(),
        }),
      });
      const data = await res.json();
      setTestResult(data);
      if (data.success) {
        showToast('success', `Test ping succeeded (HTTP ${data.status ?? 200}).`);
      } else {
        showToast('error', data.error || 'Test ping failed.');
      }
    } catch (err: any) {
      setTestResult({ success: false, error: err?.message || 'Network error' });
      showToast('error', err?.message || 'Network error');
    } finally {
      setTesting(false);
    }
  };

  const handleGenerateKey = async () => {
    setGenerating(true);
    try {
      const res = await fetch('/api/rd/ppw-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'generate_key' }),
      });
      const data = await res.json();
      if (!res.ok || !data.apiKey) {
        throw new Error(data.error || 'Failed to generate key');
      }
      setApiKey(data.apiKey);
      setShowKey(true);
      showToast('success', 'Generated a new secret key — click Save Settings to apply.');
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to generate key');
    } finally {
      setGenerating(false);
    }
  };

  const handleProcessQueue = async () => {
    setProcessingQueue(true);
    try {
      const res = await fetch('/api/rd/ppw-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'process_queue' }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to process queue');
      }
      setQueueStatus(data.queueStatus || null);
      setLogs(Array.isArray(data.logs) ? data.logs : []);
      const q = data.queueResult || { processed: 0, success: 0, failed: 0 };
      showToast('success', `Processed ${q.processed}: ${q.success} synced, ${q.failed} failed.`);
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to process queue');
    } finally {
      setProcessingQueue(false);
    }
  };

  const handleCopy = (value: string, field: string) => {
    copyTextToClipboard(value).then(ok => {
      if (ok) {
        setCopiedField(field);
        setTimeout(() => setCopiedField(null), 2000);
      }
    });
  };

  if (!user) return null;

  if (!canAccess) {
    return (
      <div className="page-container">
        <div className="card" style={{ padding: '28px', maxWidth: '640px' }}>
          <h2 style={{ margin: '0 0 8px 0', color: 'var(--text-primary)' }}>Restricted Access</h2>
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            Only the Residential Development Head of Department (HOD) or Super Admin can configure the Residential PPW Job Note webhook.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      {toast && (
        <div
          style={{
            position: 'fixed',
            top: '20px',
            right: '20px',
            zIndex: 9999,
            padding: '10px 16px',
            borderRadius: 'var(--radius-md)',
            background: toast.type === 'success' ? 'var(--success-bg)' : 'var(--error-bg)',
            border: `1px solid ${toast.type === 'success' ? 'var(--success)' : 'var(--error)'}`,
            color: toast.type === 'success' ? 'var(--text-emerald)' : 'var(--text-red)',
            fontWeight: 600,
            fontSize: '13px',
            boxShadow: 'var(--shadow-md)',
          }}
        >
          {toast.type === 'success' ? '✅ ' : '⚠️ '}
          {toast.text}
        </div>
      )}

      {/* Header */}
      <div
        className="page-header"
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          marginBottom: '20px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 800, color: 'var(--text-primary)' }}>
              ⚡ Residential PPW Job Note Webhook
            </h1>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: '12px',
                background: enabled && webhookUrl ? 'rgba(16, 185, 129, 0.16)' : 'var(--tint-badge-bg)',
                color: enabled && webhookUrl ? 'var(--text-emerald)' : 'var(--text-secondary)',
                border: `1px solid ${enabled && webhookUrl ? 'rgba(16, 185, 129, 0.4)' : 'var(--border-primary)'}`,
              }}
            >
              {enabled && webhookUrl ? '● ACTIVE' : enabled ? '● ENABLED (NO URL)' : '○ DISABLED'}
            </span>
          </div>
          <p style={{ margin: '6px 0 0 0', fontSize: '13px', color: 'var(--text-secondary)' }}>
            Single common outbound PUSH webhook for <strong>Residential Development only</strong>. Automatically pushes <strong>all</strong> Residential work order comments (manual notes and system/workflow updates) to your 3rd-party PPW automation — completely isolated from Preservation.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={fetchSettings}
            disabled={loading}
          >
            🔄 Refresh
          </button>
        </div>
      </div>

      {activeDepartment && activeDepartment !== 'RESIDENTIAL_DEVELOPMENT' && user.role === 'SUPER_ADMIN' && (
        <div
          style={{
            padding: '10px 14px',
            marginBottom: '16px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--info-bg)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-blue)',
            fontSize: '12px',
          }}
        >
          ℹ️ These settings apply strictly to <strong>RESIDENTIAL_DEVELOPMENT</strong> work orders and do not affect Preservation LLC webhooks.
        </div>
      )}

      {error && (
        <div
          style={{
            padding: '12px 16px',
            marginBottom: '16px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--error-bg)',
            border: '1px solid var(--error)',
            color: 'var(--text-red)',
            fontSize: '13px',
          }}
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="loading-spinner"><div className="spinner" /></div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {/* Configuration Card */}
          <form className="card" onSubmit={handleSave} style={{ padding: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '16px', paddingBottom: '12px', borderBottom: '1px solid var(--border-secondary)' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Common Endpoint Configuration
                </h2>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  One shared endpoint receives comments from every Residential Development LLC and work order.
                </span>
              </div>
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  cursor: 'pointer',
                  fontSize: '13px',
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-md)',
                  background: enabled ? 'rgba(16, 185, 129, 0.12)' : 'var(--bg-tertiary)',
                  border: `1px solid ${enabled ? 'rgba(16, 185, 129, 0.4)' : 'var(--border-primary)'}`,
                }}
              >
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={e => setEnabled(e.target.checked)}
                  style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                />
                Enable Residential PPW Comment Push
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '16px' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" htmlFor="rd-ppw-url" style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                  Webhook Endpoint URL (POST)
                </label>
                <input
                  id="rd-ppw-url"
                  type="url"
                  className="form-input"
                  value={webhookUrl}
                  onChange={e => setWebhookUrl(e.target.value)}
                  placeholder="https://your-automation.example.com/webhook/rd-ppw"
                  style={{ width: '100%', fontFamily: 'monospace', fontSize: '13px' }}
                />
                <span style={{ display: 'block', marginTop: '4px', fontSize: '11px', color: 'var(--text-muted)' }}>
                  Must start with <code>http://</code> or <code>https://</code>. WinGrow queues comments asynchronously so saving comments never slows down users.
                </span>
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" htmlFor="rd-ppw-key" style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                  Shared API Key / Secret (Optional)
                </label>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <input
                    id="rd-ppw-key"
                    type={showKey ? 'text' : 'password'}
                    className="form-input"
                    value={apiKey}
                    onChange={e => setApiKey(e.target.value)}
                    placeholder="Optional secret sent as x-api-key and Authorization: Bearer"
                    style={{ flex: '1 1 280px', fontFamily: 'monospace', fontSize: '13px' }}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowKey(prev => !prev)}
                  >
                    {showKey ? '🙈 Hide' : '👁️ Show'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleCopy(apiKey, 'apiKey')}
                    disabled={!apiKey}
                  >
                    {copiedField === 'apiKey' ? '✓ Copied' : '📋 Copy'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleGenerateKey}
                    disabled={generating}
                  >
                    {generating ? 'Generating...' : '🔑 Generate Key'}
                  </button>
                </div>
                <span style={{ display: 'block', marginTop: '4px', fontSize: '11px', color: 'var(--text-muted)' }}>
                  When set, every outbound POST includes both <code>x-api-key: &lt;key&gt;</code> and <code>Authorization: Bearer &lt;key&gt;</code> headers.
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '18px' }}>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : '💾 Save Settings'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleTest}
                disabled={testing || !webhookUrl.trim()}
              >
                {testing ? 'Sending Ping...' : '🧪 Send Test Ping'}
              </button>
            </div>

            {testResult && (
              <div
                style={{
                  marginTop: '14px',
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-md)',
                  background: testResult.success ? 'var(--success-bg)' : 'var(--error-bg)',
                  border: `1px solid ${testResult.success ? 'var(--success)' : 'var(--error)'}`,
                  fontSize: '12px',
                  color: 'var(--text-primary)',
                }}
              >
                <div style={{ fontWeight: 700, color: testResult.success ? 'var(--text-emerald)' : 'var(--text-red)', marginBottom: '4px' }}>
                  {testResult.success
                    ? `✅ Test Ping Succeeded${testResult.status ? ` (HTTP ${testResult.status})` : ''}`
                    : `⚠️ Test Ping Failed${testResult.status ? ` (HTTP ${testResult.status})` : ''}`}
                </div>
                {testResult.error && (
                  <div style={{ color: 'var(--text-red)', marginBottom: '4px' }}>{testResult.error}</div>
                )}
                {testResult.body && (
                  <pre
                    style={{
                      margin: 0,
                      padding: '8px',
                      background: 'var(--bg-input)',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-secondary)',
                      overflowX: 'auto',
                      fontSize: '11px',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {testResult.body}
                  </pre>
                )}
              </div>
            )}
          </form>

          {/* Queue Status Card */}
          <div className="card" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Background Queue Status
                </h2>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  The WinGrow queue worker drains pending comments sequentially every 30 seconds (and immediately after posting).
                </span>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleProcessQueue}
                disabled={processingQueue}
              >
                {processingQueue ? 'Processing...' : '▶ Process Queue Now'}
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: '12px',
                marginTop: '14px',
              }}
            >
              <div style={{ padding: '12px 14px', borderRadius: 'var(--radius-md)', background: 'var(--bg-tertiary)', border: '1px solid var(--border-secondary)' }}>
                <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>Worker State</div>
                <div style={{ fontSize: '16px', fontWeight: 700, color: queueStatus?.running ? 'var(--text-amber)' : queueStatus?.timerActive ? 'var(--text-emerald)' : 'var(--text-secondary)', marginTop: '4px' }}>
                  {queueStatus?.running ? 'Running' : queueStatus?.timerActive ? 'Active (30s)' : 'Idle'}
                </div>
              </div>
              <div style={{ padding: '12px 14px', borderRadius: 'var(--radius-md)', background: 'var(--bg-tertiary)', border: '1px solid var(--border-secondary)' }}>
                <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>RD Pending Queue</div>
                <div style={{ fontSize: '20px', fontWeight: 800, color: (queueStatus?.queueCount || 0) > 0 ? 'var(--text-blue)' : 'var(--text-primary)', marginTop: '2px' }}>
                  {queueStatus?.queueCount ?? 0}
                </div>
              </div>
              <div style={{ padding: '12px 14px', borderRadius: 'var(--radius-md)', background: 'var(--bg-tertiary)', border: '1px solid var(--border-secondary)' }}>
                <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>Last Run (US Time)</div>
                <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '6px' }}>
                  {queueStatus?.lastRunTime || 'Not run yet'}
                </div>
              </div>
              <div style={{ padding: '12px 14px', borderRadius: 'var(--radius-md)', background: 'var(--bg-tertiary)', border: '1px solid var(--border-secondary)' }}>
                <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>Last Result</div>
                <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '6px' }}>
                  {queueStatus?.lastResult
                    ? `${queueStatus.lastResult.success} ok · ${queueStatus.lastResult.failed} failed`
                    : '—'}
                </div>
              </div>
            </div>
          </div>

          {/* Integration Contract Reference */}
          <div className="card" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  3rd-Party Integration Contract
                </h2>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Build your receiver to accept HTTP <code>POST</code> JSON requests and return <code>2xx</code> once accepted or posted to PPW.
                </span>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleCopy(SAMPLE_PAYLOAD, 'payload')}
              >
                {copiedField === 'payload' ? '✓ Copied JSON' : '📋 Copy Sample JSON'}
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px', marginBottom: '12px', fontSize: '12px' }}>
              <div style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', background: 'var(--bg-tertiary)', border: '1px solid var(--border-secondary)' }}>
                <strong style={{ color: 'var(--text-primary)' }}>Method & Content-Type:</strong>
                <div style={{ color: 'var(--text-secondary)', fontFamily: 'monospace', marginTop: '3px' }}>POST · application/json</div>
              </div>
              <div style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', background: 'var(--bg-tertiary)', border: '1px solid var(--border-secondary)' }}>
                <strong style={{ color: 'var(--text-primary)' }}>Auth Headers (when key set):</strong>
                <div style={{ color: 'var(--text-secondary)', fontFamily: 'monospace', marginTop: '3px' }}>x-api-key · Authorization: Bearer</div>
              </div>
              <div style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', background: 'var(--bg-tertiary)', border: '1px solid var(--border-secondary)' }}>
                <strong style={{ color: 'var(--text-primary)' }}>Expected Response:</strong>
                <div style={{ color: 'var(--text-secondary)', marginTop: '3px' }}>Any HTTP <code>2xx</code> marks comment <code>PPW Synced</code></div>
              </div>
            </div>

            <pre
              style={{
                margin: 0,
                padding: '14px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-input)',
                border: '1px solid var(--border-secondary)',
                color: 'var(--text-primary)',
                fontSize: '12px',
                lineHeight: 1.5,
                overflowX: 'auto',
              }}
            >
              {SAMPLE_PAYLOAD}
            </pre>
          </div>

          {/* Delivery Logs Table */}
          <div className="card" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Recent Residential Delivery Logs ({logs.length})
                </h2>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Shows only outbound attempts for Residential Development work orders.
                </span>
              </div>
            </div>

            {logs.length === 0 ? (
              <div
                style={{
                  padding: '28px 16px',
                  textAlign: 'center',
                  color: 'var(--text-muted)',
                  border: '1px dashed var(--tint-border-dashed)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '13px',
                }}
              >
                No Residential PPW webhook deliveries recorded yet. Configure an endpoint URL above and click <strong>Send Test Ping</strong> or post a comment on a Residential work order.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="table-compact" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th>Time (US)</th>
                      <th>WO #</th>
                      <th>LLC</th>
                      <th>Endpoint</th>
                      <th>Status</th>
                      <th>Result</th>
                      <th>Response / Error</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map(log => (
                      <tr key={log.id}>
                        <td style={{ whiteSpace: 'nowrap', fontSize: '12px', color: 'var(--text-secondary)' }}>
                          {log.created_at}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <Link
                            href={`/work-orders/${log.wo_id}`}
                            style={{ color: 'var(--text-emerald)', fontWeight: 700, textDecoration: 'none' }}
                          >
                            {log.wo_number}
                          </Link>
                        </td>
                        <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                          {log.llc_name || '—'}
                        </td>
                        <td style={{ maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '12px', fontFamily: 'monospace', color: 'var(--text-secondary)' }} title={log.endpoint_url}>
                          {log.endpoint_url}
                        </td>
                        <td style={{ whiteSpace: 'nowrap', fontSize: '12px', fontFamily: 'monospace' }}>
                          {log.response_status ?? 'ERR'}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: '10px',
                              background: log.success ? 'var(--success-bg)' : 'var(--error-bg)',
                              color: log.success ? 'var(--text-emerald)' : 'var(--text-red)',
                            }}
                          >
                            {log.success ? 'SYNCED' : 'FAILED'}
                          </span>
                        </td>
                        <td style={{ maxWidth: '280px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '12px', color: log.success ? 'var(--text-secondary)' : 'var(--text-red)' }} title={log.error_message || log.response_body || ''}>
                          {log.error_message || log.response_body || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
