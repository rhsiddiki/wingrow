'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useAuth, isAdmin } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import Link from 'next/link';
import { SortableTh } from '@/components/SortableTh';
import { useMultiTableSort } from '@/lib/tableSort';
import { copyTextToClipboard } from '@/lib/clipboard';

interface AnalyticsWidget {
  id: string;
  type: 'kpi' | 'bar' | 'line' | 'donut' | 'table';
  title: string;
  description?: string;
  value?: string | number;
  subtext?: string;
  icon?: string;
  xKey?: string;
  yKey?: string;
  nameKey?: string;
  valueKey?: string;
  data?: any[];
  columns?: { key: string; label: string; format?: 'currency' | 'date' | 'badge' | 'number' }[];
}

interface Message {
  id?: number;
  role: 'user' | 'assistant';
  content: string;
  sql?: string;
  widgets?: AnalyticsWidget[];
  rawData?: any[];
  executionTimeMs?: number;
  error?: string;
  createdAt?: string;
}

interface Thread {
  id: number;
  title: string;
  department: string;
  is_pinned: number;
  pinned_title?: string;
  created_at: string;
  updated_at: string;
  message_count?: number;
}

interface DrilldownOrder {
  id: number;
  wo_number: string;
  status: string;
  cancellation_status?: string | null;
  priority: string;
  work_type?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  invoice_amount?: number | null;
  due_date?: string | null;
  created_at?: string | null;
  client_name?: string | null;
  llc_name?: string | null;
  bdo_name?: string | null;
}

const STARTER_PROMPTS = [
  { icon: '📊', label: 'Approval Volume by LLC', prompt: 'Show total approved amount (sum of invoice_amount) and order count grouped by LLC for this month.' },
  { icon: '📈', label: 'Daily Ingestion Trend', prompt: 'Show daily count of new work orders created over the last 14 days.' },
  { icon: '🚫', label: 'Pending Cancellations', prompt: 'Show all pending cancellation requests with work order number, client, LLC, and requester reason.' },
  { icon: '💰', label: 'Client Revenue Breakdown', prompt: 'Show top 5 clients by total invoice amount, including their average order value.' },
  { icon: '⏳', label: 'Orders by Status', prompt: 'Show breakdown of all active work orders grouped by lifecycle status.' },
  { icon: '👷', label: 'RD Contractors Overview', prompt: 'List residential development contractors with their trades, ratings, and active sites.' },
];

const CHART_COLORS = ['#6366f1', '#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#3b82f6', '#14b8a6', '#f43f5e'];

export default function AnalyticsPage() {
  const { user } = useAuth();
  const { activeDepartment } = useDepartment();

  // Thread and Chat state
  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [promptInput, setPromptInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [ollamaOnline, setOllamaOnline] = useState<boolean | null>(null);
  const [ollamaModel, setOllamaModel] = useState<string>('qwen2.5-coder:7b');

  // Interactive UI state
  const [showSqlFor, setShowSqlFor] = useState<Record<number, boolean>>({});
  const [activeTab, setActiveTab] = useState<'chat' | 'pinned'>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(true);

  // Drilldown side drawer state
  const [drilldownOpen, setDrilldownOpen] = useState(false);
  const [drilldownLoading, setDrilldownLoading] = useState(false);
  const [drilldownTitle, setDrilldownTitle] = useState('');
  const [drilldownOrders, setDrilldownOrders] = useState<DrilldownOrder[]>([]);

  // Toast feedback
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const multiSort = useMultiTableSort();

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  // Check Ollama health
  useEffect(() => {
    fetch('/api/analytics/health')
      .then(r => r.json())
      .then(data => {
        setOllamaOnline(Boolean(data.online));
        if (data.model) setOllamaModel(data.model);
      })
      .catch(() => setOllamaOnline(false));
  }, []);

  // Fetch threads list
  const fetchThreads = async () => {
    try {
      const res = await fetch(`/api/analytics/threads?department=${activeDepartment}`);
      if (res.ok) {
        const data = await res.json();
        setThreads(data.threads || []);
      }
    } catch {}
  };

  useEffect(() => {
    fetchThreads();
  }, [activeDepartment]);

  // Load a specific thread
  const loadThread = async (id: number) => {
    setLoading(true);
    setActiveThreadId(id);
    try {
      const res = await fetch(`/api/analytics/threads/${id}`);
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages || []);
      }
    } catch {
      showToast('error', 'Failed to load thread');
    } finally {
      setLoading(false);
    }
  };

  // Start new analysis
  const handleNewAnalysis = () => {
    setActiveThreadId(null);
    setMessages([]);
    setPromptInput('');
  };

  // Scroll to bottom on new message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  // Submit Prompt
  const handleSendPrompt = async (textToSend?: string) => {
    const q = (textToSend || promptInput).trim();
    if (!q || loading) return;

    setPromptInput('');
    setLoading(true);

    // Optimistically show user message
    const tempUserMsg: Message = { role: 'user', content: q };
    setMessages(prev => [...prev, tempUserMsg]);

    try {
      const res = await fetch('/api/analytics/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: q,
          threadId: activeThreadId,
          department: activeDepartment,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Analytics query failed');
        setMessages(prev => [
          ...prev,
          {
            role: 'assistant',
            content: `Error: ${data.error || 'Failed to generate response'}`,
            error: data.error,
          },
        ]);
        return;
      }

      if (!activeThreadId && data.threadId) {
        setActiveThreadId(data.threadId);
        fetchThreads();
      }

      const assistantMsg: Message = {
        id: data.messageId,
        role: 'assistant',
        content: data.summary,
        sql: data.sql,
        widgets: data.widgets,
        rawData: data.rawData,
        executionTimeMs: data.executionTimeMs,
        error: data.error,
      };

      setMessages(prev => [...prev.slice(0, -1), tempUserMsg, assistantMsg]);
    } catch (err: any) {
      showToast('error', 'Network error reaching AI analytics engine');
    } finally {
      setLoading(false);
    }
  };

  // Pin / Unpin Thread
  const handleTogglePin = async (threadId: number, currentPinned: number) => {
    try {
      const res = await fetch('/api/analytics/threads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'pin',
          threadId,
          isPinned: currentPinned === 0,
        }),
      });
      if (res.ok) {
        showToast('success', currentPinned === 0 ? '📌 Dashboard pinned to favorites' : 'Unpinned from favorites');
        fetchThreads();
      }
    } catch {
      showToast('error', 'Failed to update pin state');
    }
  };

  // Delete Thread
  const handleDeleteThread = async (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm('Are you sure you want to delete this analysis thread?')) return;
    try {
      const res = await fetch(`/api/analytics/threads/${id}`, { method: 'DELETE' });
      if (res.ok) {
        showToast('success', 'Thread deleted');
        if (activeThreadId === id) handleNewAnalysis();
        fetchThreads();
      }
    } catch {
      showToast('error', 'Failed to delete thread');
    }
  };

  // Open drill-down drawer
  const handleDrilldown = async (filterField: string, filterValue: string, label?: string) => {
    setDrilldownOpen(true);
    setDrilldownLoading(true);
    setDrilldownTitle(label || `${filterField}: ${filterValue}`);
    setDrilldownOrders([]);

    try {
      const res = await fetch('/api/analytics/drilldown', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filterField,
          filterValue,
          department: activeDepartment,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setDrilldownOrders(data.workOrders || []);
      }
    } catch {
      showToast('error', 'Failed to load drill-down work orders');
    } finally {
      setDrilldownLoading(false);
    }
  };

  // Export current raw data to CSV
  const handleExportCsv = (data: any[], filename = 'wingrow_analytics.csv') => {
    if (!data || data.length === 0) return;
    const headers = Object.keys(data[0]);
    const csvRows = [
      headers.join(','),
      ...data.map(row => headers.map(h => JSON.stringify(row[h] ?? '')).join(',')),
    ];
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    showToast('success', 'CSV exported successfully');
  };

  const pinnedThreads = useMemo(() => threads.filter(t => t.is_pinned === 1), [threads]);
  const activeThread = useMemo(() => threads.find(t => t.id === activeThreadId), [threads, activeThreadId]);

  if (!user || !isAdmin(user.role)) {
    return (
      <div className="card" style={{ maxWidth: '600px', margin: '40px auto', textAlign: 'center', padding: '40px' }}>
        <div style={{ fontSize: '48px', marginBottom: '16px' }}>🔒</div>
        <h2>Access Restricted</h2>
        <p style={{ color: 'var(--text-muted)' }}>
          The Executive AI Analytics Hub is restricted strictly to Head of Department (HOD), Managers, and Super Administrators.
        </p>
        <Link href="/dashboard" className="btn btn-primary" style={{ marginTop: '20px' }}>
          Return to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <>
      <div className="page-header" style={{ marginBottom: 'var(--space-md)' }}>
        <div className="page-header-row">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <h2>🤖 Executive AI Analytics Hub</h2>
              <span
                className="tag"
                style={{
                  background: ollamaOnline ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                  color: ollamaOnline ? '#10b981' : '#ef4444',
                  border: `1px solid ${ollamaOnline ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`,
                  fontSize: '11px',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: ollamaOnline ? '#10b981' : '#ef4444' }} />
                {ollamaOnline ? `${ollamaModel} • Local Online` : 'Ollama Offline'}
              </span>
            </div>
            <p>
              Natural language interactive operational analytics & generative executive dashboards powered by your local Ollama engine.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            {activeThreadId && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleTogglePin(activeThreadId, activeThread?.is_pinned || 0)}
              >
                {activeThread?.is_pinned ? '★ Pinned' : '☆ Pin Dashboard'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleNewAnalysis}
            >
              + New Analysis
            </button>
          </div>
        </div>
      </div>

      {/* Main Layout Container */}
      <div style={{ display: 'grid', gridTemplateColumns: sidebarOpen ? '280px 1fr' : '0px 1fr', gap: 'var(--space-lg)', transition: 'grid-template-columns 0.25s ease' }}>
        
        {/* Left Side: Threads & Library Drawer */}
        {sidebarOpen && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
            {/* Library / Nav Tabs */}
            <div className="card" style={{ padding: '12px' }}>
              <div style={{ display: 'flex', gap: '4px', background: 'var(--bg-tertiary)', padding: '3px', borderRadius: 'var(--radius-md)' }}>
                <button
                  type="button"
                  style={{
                    flex: 1,
                    padding: '6px 8px',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '12px',
                    fontWeight: 600,
                    border: 'none',
                    cursor: 'pointer',
                    background: activeTab === 'chat' ? 'var(--bg-card)' : 'transparent',
                    color: activeTab === 'chat' ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                  onClick={() => setActiveTab('chat')}
                >
                  💬 Recent ({threads.length})
                </button>
                <button
                  type="button"
                  style={{
                    flex: 1,
                    padding: '6px 8px',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '12px',
                    fontWeight: 600,
                    border: 'none',
                    cursor: 'pointer',
                    background: activeTab === 'pinned' ? 'var(--bg-card)' : 'transparent',
                    color: activeTab === 'pinned' ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                  onClick={() => setActiveTab('pinned')}
                >
                  📌 Pinned ({pinnedThreads.length})
                </button>
              </div>

              {/* Thread List */}
              <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: 'calc(100vh - 360px)', overflowY: 'auto' }}>
                {(activeTab === 'pinned' ? pinnedThreads : threads).map(t => {
                  const isActive = t.id === activeThreadId;
                  return (
                    <div
                      key={t.id}
                      onClick={() => loadThread(t.id)}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-md)',
                        background: isActive ? 'var(--accent-primary-light)' : 'transparent',
                        border: `1px solid ${isActive ? 'var(--accent-primary)' : 'transparent'}`,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        transition: 'all var(--transition-fast)',
                      }}
                      title={t.title}
                    >
                      <div style={{ overflow: 'hidden' }}>
                        <div style={{ fontSize: '13px', fontWeight: isActive ? 700 : 500, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {t.is_pinned ? '📌 ' : '💬 '}{t.pinned_title || t.title}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                          {t.department}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteThread(t.id, e)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'var(--text-muted)',
                          cursor: 'pointer',
                          padding: '2px 4px',
                          fontSize: '12px',
                          opacity: 0.6,
                        }}
                        title="Delete thread"
                      >
                        ✕
                      </button>
                    </div>
                  );
                })}

                {(activeTab === 'pinned' ? pinnedThreads : threads).length === 0 && (
                  <div style={{ textAlign: 'center', padding: '24px 12px', color: 'var(--text-muted)', fontSize: '12px' }}>
                    {activeTab === 'pinned' ? 'No pinned dashboards yet. Click "Pin Dashboard" on any analysis to save it.' : 'No previous analyses. Type a question to start.'}
                  </div>
                )}
              </div>
            </div>

            {/* Quick Starters */}
            <div className="card" style={{ padding: '14px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '10px' }}>
                ⚡ Quick Executive Prompts
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {STARTER_PROMPTS.map((p, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => handleSendPrompt(p.prompt)}
                    disabled={loading}
                    style={{
                      background: 'var(--bg-tertiary)',
                      border: '1px solid var(--border-secondary)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '8px 10px',
                      textAlign: 'left',
                      fontSize: '12px',
                      color: 'var(--text-primary)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      transition: 'border-color var(--transition-fast)',
                    }}
                  >
                    <span>{p.icon}</span>
                    <span style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Right Side: Dashboard & Chat Canvas */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)', minHeight: '600px' }}>
          
          {/* Messages & Dashboards Area */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)' }}>
            
            {/* Empty State Banner if no messages */}
            {messages.length === 0 && (
              <div className="card" style={{ padding: '36px', textAlign: 'center', background: 'radial-gradient(circle at 50% 30%, rgba(99, 102, 241, 0.08) 0%, transparent 70%)', border: '1px dashed var(--border-primary)' }}>
                <div style={{ fontSize: '42px', marginBottom: '12px' }}>📊</div>
                <h3 style={{ margin: '0 0 8px' }}>Ask Any Operational or Financial Question</h3>
                <p style={{ color: 'var(--text-muted)', maxWidth: '580px', margin: '0 auto 20px', fontSize: '14px', lineHeight: '1.5' }}>
                  Your local Ollama model (<strong>{ollamaModel}</strong>) directly queries <strong>winbdo.db</strong> in read-only mode to generate live interactive charts, KPI metrics, and summary tables.
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center' }}>
                  {STARTER_PROMPTS.slice(0, 4).map((p, i) => (
                    <button
                      key={i}
                      type="button"
                      className="filter-chip"
                      onClick={() => handleSendPrompt(p.prompt)}
                    >
                      {p.icon} {p.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Message History */}
            {messages.map((m, idx) => (
              <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                
                {/* User Prompt Message */}
                {m.role === 'user' && (
                  <div style={{ alignSelf: 'flex-end', maxWidth: '85%', background: 'var(--accent-primary)', color: '#ffffff', padding: '12px 18px', borderRadius: '16px 16px 2px 16px', fontSize: '14px', lineHeight: '1.5' }}>
                    {m.content}
                  </div>
                )}

                {/* Assistant Analytics Dashboard Output */}
                {m.role === 'assistant' && (
                  <div className="card" style={{ padding: '20px', borderColor: 'var(--border-primary)' }}>
                    
                    {/* Assistant Header & Insight */}
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                          <span style={{ fontSize: '18px' }}>🤖</span>
                          <span style={{ fontWeight: 700, fontSize: '15px' }}>Executive Summary</span>
                          {m.executionTimeMs !== undefined && (
                            <span className="tag" style={{ background: 'var(--bg-tertiary)', color: 'var(--text-muted)', fontSize: '11px' }}>
                              ⚡ {m.executionTimeMs}ms
                            </span>
                          )}
                        </div>
                        <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-primary)', lineHeight: '1.5' }}>
                          {m.content}
                        </p>
                      </div>

                      {/* Action buttons on message */}
                      <div style={{ display: 'flex', gap: '6px' }}>
                        {m.sql && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ fontSize: '11px', padding: '4px 8px' }}
                            onClick={() => setShowSqlFor(prev => ({ ...prev, [idx]: !prev[idx] }))}
                          >
                            {showSqlFor[idx] ? 'Hide SQL ▴' : 'View SQL ▾'}
                          </button>
                        )}
                        {m.rawData && m.rawData.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ fontSize: '11px', padding: '4px 8px' }}
                            onClick={() => handleExportCsv(m.rawData || [])}
                          >
                            📥 Export CSV
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Collapsible Executed SQL Query Box */}
                    {showSqlFor[idx] && m.sql && (
                      <div style={{ marginBottom: '16px', background: 'var(--bg-primary)', border: '1px solid var(--border-secondary)', borderRadius: 'var(--radius-md)', padding: '12px 14px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                          <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                            Executed SQL Query (Read-Only)
                          </span>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ fontSize: '11px', padding: '2px 6px' }}
                            onClick={() => {
                              copyTextToClipboard(m.sql || '').then((ok) => {
                                if (ok) showToast('success', 'SQL copied to clipboard');
                              });
                            }}
                          >
                            Copy SQL
                          </button>
                        </div>
                        <pre style={{ margin: 0, fontSize: '12px', color: 'var(--accent-primary-hover)', overflowX: 'auto', fontFamily: 'monospace', lineHeight: '1.4' }}>
                          {m.sql}
                        </pre>
                      </div>
                    )}

                    {/* Generated Dashboard Widgets Canvas */}
                    {m.widgets && m.widgets.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
                        
                        {/* KPI Metric Cards Grid */}
                        {m.widgets.filter(w => w.type === 'kpi').length > 0 && (
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 'var(--space-md)' }}>
                            {m.widgets.filter(w => w.type === 'kpi').map((kpi, kIdx) => (
                              <div
                                key={kIdx}
                                className="stat-card"
                                style={{ cursor: 'pointer' }}
                                onClick={() => handleDrilldown('all', '', kpi.title)}
                                title="Click to view work order details"
                              >
                                <div className="stat-icon" style={{ background: 'rgba(99, 102, 241, 0.12)', color: 'var(--accent-primary)' }}>
                                  {kpi.icon || '💵'}
                                </div>
                                <div className="stat-content">
                                  <div className="stat-value">{kpi.value}</div>
                                  <div className="stat-label">{kpi.title}</div>
                                  {kpi.subtext && <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>{kpi.subtext}</div>}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Visual Charts Grid */}
                        <div style={{ display: 'grid', gridTemplateColumns: m.widgets.filter(w => ['bar', 'line', 'donut'].includes(w.type)).length > 1 ? '1fr 1fr' : '1fr', gap: 'var(--space-md)' }}>
                          {m.widgets.filter(w => ['bar', 'line', 'donut'].includes(w.type)).map((widget, cIdx) => (
                            <div key={cIdx} className="card" style={{ padding: '16px', background: 'var(--bg-tertiary)', border: '1px solid var(--border-secondary)' }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                                <div>
                                  <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 600 }}>{widget.title}</h4>
                                  {widget.description && <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{widget.description}</div>}
                                </div>
                                <span className="tag" style={{ fontSize: '10px' }}>{widget.type.toUpperCase()}</span>
                              </div>

                              {/* Interactive SVG Bar Chart */}
                              {widget.type === 'bar' && (
                                <InteractiveSvgBarChart
                                  data={widget.data || []}
                                  xKey={widget.xKey || 'name'}
                                  yKey={widget.yKey || 'value'}
                                  onSelect={(item) => handleDrilldown(widget.xKey || 'name', item[widget.xKey || 'name'])}
                                />
                              )}

                              {/* Interactive SVG Line Chart */}
                              {widget.type === 'line' && (
                                <InteractiveSvgLineChart
                                  data={widget.data || []}
                                  xKey={widget.xKey || 'date'}
                                  yKey={widget.yKey || 'count'}
                                  onSelect={(item) => handleDrilldown(widget.xKey || 'date', item[widget.xKey || 'date'])}
                                />
                              )}

                              {/* Interactive SVG Donut Chart */}
                              {widget.type === 'donut' && (
                                <InteractiveSvgDonutChart
                                  data={widget.data || []}
                                  nameKey={widget.nameKey || widget.xKey || 'status'}
                                  valueKey={widget.valueKey || widget.yKey || 'count'}
                                  onSelect={(name) => handleDrilldown(widget.nameKey || widget.xKey || 'status', name)}
                                />
                              )}
                            </div>
                          ))}
                        </div>

                        {/* Interactive Data Table Widget */}
                        {m.widgets.filter(w => w.type === 'table').map((widget, tIdx) => {
                          const tableId = `analytics_tbl_${m.id ?? idx}_${widget.id || tIdx}`;
                          const aSort = multiSort.getSortState(tableId);
                          const sortedRows = multiSort.sortItems(tableId, widget.data || []);
                          return (
                          <div key={tIdx} className="card" style={{ padding: '16px', background: 'var(--bg-tertiary)', border: '1px solid var(--border-secondary)', overflowX: 'auto' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                              <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 600 }}>📋 {widget.title}</h4>
                              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                                {widget.data?.length || 0} rows
                              </span>
                            </div>
                            <table style={{ width: '100%', fontSize: '12px' }}>
                              <thead>
                                <tr>
                                  {(widget.columns || []).map(col => (
                                    <SortableTh
                                      key={col.key}
                                      label={col.label}
                                      columnKey={col.key}
                                      sortKey={aSort.key}
                                      sortDirection={aSort.direction} sortCriteria={aSort.criteria}
                                      onSort={(k) => multiSort.handleSort(tableId, k)}
                                    />
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {sortedRows.slice(0, 20).map((row, rIdx) => (
                                  <tr key={rIdx}>
                                    {(widget.columns || []).map(col => {
                                      const val = row[col.key];
                                      // If column is wo_number, provide link
                                      if (col.key === 'wo_number' && row.id) {
                                        return (
                                          <td key={col.key} style={{ fontWeight: 600 }}>
                                            <Link href={`/work-orders/${row.id}`} className="table-link">
                                              {val}
                                            </Link>
                                          </td>
                                        );
                                      }
                                      // If currency
                                      if (col.key.includes('amount') || col.key.includes('payment') || col.key.includes('margin')) {
                                        return (
                                          <td key={col.key} style={{ fontWeight: 600 }}>
                                            ${Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                          </td>
                                        );
                                      }
                                      // If status
                                      if (col.key === 'status') {
                                        return (
                                          <td key={col.key}>
                                            <span className="status-badge" data-status={val} style={{ fontSize: '10px' }}>
                                              {val}
                                            </span>
                                          </td>
                                        );
                                      }
                                      return <td key={col.key}>{String(val ?? '—')}</td>;
                                    })}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {/* Loading Indicator */}
            {loading && (
              <div className="card" style={{ padding: '20px', display: 'flex', alignItems: 'center', gap: '14px', background: 'rgba(99, 102, 241, 0.05)', border: '1px solid rgba(99, 102, 241, 0.2)' }}>
                <div className="spinner" style={{ width: '24px', height: '24px', border: '3px solid rgba(99, 102, 241, 0.2)', borderTopColor: 'var(--accent-primary)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                <div>
                  <div style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-primary)' }}>
                    Generating SQL and building interactive dashboard...
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    Querying winbdo.db with {ollamaModel}
                  </div>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Sticky Conversational Refinement Input Bar */}
          <div
            className="card"
            style={{
              position: 'sticky',
              bottom: '16px',
              padding: '14px 18px',
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-primary)',
              boxShadow: 'var(--shadow-lg)',
              zIndex: 10,
            }}
          >
            {/* Quick Follow-up suggestion pills */}
            <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '8px', marginBottom: '8px', scrollbarWidth: 'none' }}>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', marginRight: '4px' }}>
                💡 Try:
              </span>
              {[
                'Filter by MCS only',
                'Show as a line trend by month',
                'Break down by work type',
                'Top 5 LLCs by total margin',
                'Compare with last month',
              ].map((s, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setPromptInput(s)}
                  style={{
                    background: 'var(--bg-tertiary)',
                    border: '1px solid var(--border-secondary)',
                    borderRadius: '12px',
                    padding: '3px 10px',
                    fontSize: '11px',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {s}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendPrompt();
              }}
              style={{ display: 'flex', gap: '10px', alignItems: 'center' }}
            >
              <input
                type="text"
                className="form-control"
                style={{ flex: 1, padding: '12px 16px', fontSize: '14px' }}
                placeholder="Ask any question, request charts, or filter data (e.g. 'Show orders by LLC this month')..."
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                disabled={loading}
              />
              <button
                type="submit"
                className="btn btn-primary"
                style={{ padding: '12px 24px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}
                disabled={loading || !promptInput.trim()}
              >
                {loading ? 'Processing...' : 'Analyze ⚡'}
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Drill-down Side Drawer */}
      {drilldownOpen && (
        <div className="modal-overlay" onClick={() => setDrilldownOpen(false)} style={{ justifyContent: 'flex-end', padding: 0 }}>
          <div
            className="modal"
            style={{ width: '650px', maxWidth: '90vw', height: '100vh', borderRadius: 0, display: 'flex', flexDirection: 'column' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0, fontSize: '16px' }}>🔍 Drill-Down Records</h3>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{drilldownTitle}</div>
              </div>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setDrilldownOpen(false)}>
                ✕
              </button>
            </div>
            <div className="modal-body" style={{ flex: 1, overflowY: 'auto', padding: '16px' }}>
              {drilldownLoading ? (
                <div style={{ textAlign: 'center', padding: '40px' }}>Loading matching work orders...</div>
              ) : drilldownOrders.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
                  No matching work orders found.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    Found <strong>{drilldownOrders.length}</strong> matching work orders:
                  </div>
                  {drilldownOrders.map(wo => (
                    <div
                      key={wo.id}
                      style={{
                        padding: '12px 14px',
                        background: 'var(--bg-tertiary)',
                        border: '1px solid var(--border-secondary)',
                        borderRadius: 'var(--radius-md)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Link href={`/work-orders/${wo.id}`} className="table-link" style={{ fontWeight: 700, fontSize: '14px', color: 'var(--accent-primary)' }}>
                          {wo.wo_number}
                        </Link>
                        <span className="status-badge" data-status={wo.status} style={{ fontSize: '10px' }}>
                          {wo.status}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                        🏠 {wo.address || 'Address pending'} {wo.city ? `· ${wo.city}, ${wo.state}` : ''}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-muted)' }}>
                        <div>🏛️ {wo.llc_name || '—'} · 🏢 {wo.client_name || '—'}</div>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                          ${Number(wo.invoice_amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleExportCsv(drilldownOrders, 'drilldown_orders.csv')}
                disabled={drilldownOrders.length === 0}
              >
                📥 Export CSV
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDrilldownOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="toast-container">
          <div className={`toast toast-${toast.type}`}>
            {toast.type === 'success' ? '✅' : '❌'} {toast.message}
          </div>
        </div>
      )}
    </>
  );
}

// =====================================================================
// INTERACTIVE SVG VISUALIZATION COMPONENTS
// =====================================================================

/** Interactive SVG Bar Chart with Hover Tooltips & Click-to-Drill */
function InteractiveSvgBarChart({
  data,
  xKey,
  yKey,
  onSelect,
}: {
  data: any[];
  xKey: string;
  yKey: string;
  onSelect?: (item: any) => void;
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const cleanData = useMemo(() => {
    return (data || [])
      .slice(0, 10)
      .map(d => ({
        ...d,
        label: String(d[xKey] ?? 'Unknown'),
        value: Number(d[yKey] ?? 0),
      }))
      .filter(d => !isNaN(d.value));
  }, [data, xKey, yKey]);

  if (cleanData.length === 0) {
    return <div style={{ height: '180px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '12px' }}>No chart data available</div>;
  }

  const maxValue = Math.max(...cleanData.map(d => d.value), 1);
  const chartHeight = 180;
  const barWidth = Math.min(36, Math.max(16, 240 / cleanData.length));
  const gap = 16;
  const totalWidth = cleanData.length * (barWidth + gap) + 40;

  return (
    <div style={{ width: '100%', overflowX: 'auto', position: 'relative' }}>
      <svg width={Math.max(totalWidth, 320)} height={chartHeight + 40} style={{ overflow: 'visible' }}>
        {/* Horizontal grid lines */}
        {[0, 0.25, 0.5, 0.75, 1].map((pct, i) => {
          const y = chartHeight - pct * chartHeight + 10;
          return (
            <g key={i}>
              <line x1={30} y1={y} x2={Math.max(totalWidth, 320)} y2={y} stroke="var(--border-secondary)" strokeDasharray="3 3" />
              <text x={24} y={y + 3} fill="var(--text-muted)" fontSize={9} textAnchor="end">
                {Math.round(maxValue * pct).toLocaleString()}
              </text>
            </g>
          );
        })}

        {/* Bars */}
        {cleanData.map((d, i) => {
          const barHeight = Math.max((d.value / maxValue) * chartHeight, 4);
          const x = 40 + i * (barWidth + gap);
          const y = chartHeight - barHeight + 10;
          const isHovered = hoveredIndex === i;

          return (
            <g
              key={i}
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHoveredIndex(i)}
              onMouseLeave={() => setHoveredIndex(null)}
              onClick={() => onSelect?.(d)}
            >
              <rect
                x={x}
                y={y}
                width={barWidth}
                height={barHeight}
                rx={4}
                fill={CHART_COLORS[i % CHART_COLORS.length]}
                opacity={isHovered ? 1 : 0.85}
                stroke={isHovered ? '#ffffff' : 'none'}
                strokeWidth={isHovered ? 2 : 0}
                style={{ transition: 'all 0.2s ease' }}
              />
              {/* Value label on top of bar if hovered */}
              {isHovered && (
                <text x={x + barWidth / 2} y={y - 6} fill="var(--text-primary)" fontSize={11} fontWeight={700} textAnchor="middle">
                  {d.value.toLocaleString()}
                </text>
              )}
              {/* Category label */}
              <text
                x={x + barWidth / 2}
                y={chartHeight + 24}
                fill="var(--text-secondary)"
                fontSize={10}
                textAnchor="middle"
                style={{ maxWidth: barWidth + gap, overflow: 'hidden' }}
              >
                {d.label.length > 8 ? `${d.label.slice(0, 7)}…` : d.label}
              </text>
            </g>
          );
        })}
      </svg>
      <div style={{ textAlign: 'right', fontSize: '10px', color: 'var(--text-muted)', marginTop: '4px' }}>
        💡 Click on any bar to inspect work orders
      </div>
    </div>
  );
}

/** Interactive SVG Line Chart with Gradient Fill & Points */
function InteractiveSvgLineChart({
  data,
  xKey,
  yKey,
  onSelect,
}: {
  data: any[];
  xKey: string;
  yKey: string;
  onSelect?: (item: any) => void;
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const cleanData = useMemo(() => {
    return (data || [])
      .slice(-14)
      .map(d => ({
        ...d,
        label: String(d[xKey] ?? ''),
        value: Number(d[yKey] ?? 0),
      }))
      .filter(d => !isNaN(d.value));
  }, [data, xKey, yKey]);

  if (cleanData.length < 2) {
    return <div style={{ height: '180px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '12px' }}>Insufficient data points for trend chart</div>;
  }

  const maxValue = Math.max(...cleanData.map(d => d.value), 1);
  const width = 340;
  const height = 160;
  const paddingLeft = 35;
  const paddingBottom = 25;
  const usableWidth = width - paddingLeft - 10;
  const usableHeight = height - 20;

  const points = cleanData.map((d, i) => {
    const x = paddingLeft + (i / (cleanData.length - 1)) * usableWidth;
    const y = 10 + usableHeight - (d.value / maxValue) * usableHeight;
    return { x, y, data: d };
  });

  const pathD = points.reduce((acc, p, i) => (i === 0 ? `M ${p.x} ${p.y}` : `${acc} L ${p.x} ${p.y}`), '');
  const areaD = `${pathD} L ${points[points.length - 1].x} ${10 + usableHeight} L ${points[0].x} ${10 + usableHeight} Z`;

  return (
    <div style={{ width: '100%', overflowX: 'auto' }}>
      <svg width={width} height={height + paddingBottom} style={{ overflow: 'visible' }}>
        <defs>
          <linearGradient id="lineGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6366f1" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#6366f1" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {/* Grid lines */}
        {[0, 0.5, 1].map((pct, i) => {
          const y = 10 + usableHeight - pct * usableHeight;
          return (
            <g key={i}>
              <line x1={paddingLeft} y1={y} x2={width - 10} y2={y} stroke="var(--border-secondary)" strokeDasharray="3 3" />
              <text x={paddingLeft - 6} y={y + 3} fill="var(--text-muted)" fontSize={9} textAnchor="end">
                {Math.round(maxValue * pct)}
              </text>
            </g>
          );
        })}

        {/* Area fill */}
        <path d={areaD} fill="url(#lineGrad)" />

        {/* Trend stroke */}
        <path d={pathD} fill="none" stroke="#6366f1" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />

        {/* Interactive Data Points */}
        {points.map((p, i) => {
          const isHovered = hoveredIndex === i;
          return (
            <g
              key={i}
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHoveredIndex(i)}
              onMouseLeave={() => setHoveredIndex(null)}
              onClick={() => onSelect?.(p.data)}
            >
              <circle
                cx={p.x}
                cy={p.y}
                r={isHovered ? 6 : 4}
                fill={isHovered ? '#ffffff' : '#6366f1'}
                stroke="#6366f1"
                strokeWidth={2}
                style={{ transition: 'all 0.15s ease' }}
              />
              {isHovered && (
                <text x={p.x} y={p.y - 10} fill="var(--text-primary)" fontSize={11} fontWeight={700} textAnchor="middle">
                  {p.data.value}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Interactive SVG Donut Chart with Slices & Legend */
function InteractiveSvgDonutChart({
  data,
  nameKey,
  valueKey,
  onSelect,
}: {
  data: any[];
  nameKey: string;
  valueKey: string;
  onSelect?: (name: string) => void;
}) {
  const [hoveredName, setHoveredName] = useState<string | null>(null);

  const cleanData = useMemo(() => {
    return (data || [])
      .slice(0, 6)
      .map(d => ({
        name: String(d[nameKey] ?? 'Other'),
        value: Number(d[valueKey] ?? 0),
      }))
      .filter(d => d.value > 0);
  }, [data, nameKey, valueKey]);

  const total = useMemo(() => cleanData.reduce((acc, d) => acc + d.value, 0), [cleanData]);

  if (cleanData.length === 0 || total === 0) {
    return <div style={{ height: '180px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '12px' }}>No breakdown data available</div>;
  }

  // Calculate SVG stroke dashes for donut segments
  const size = 150;
  const strokeWidth = 26;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  let accumulatedPercent = 0;
  const segments = cleanData.map((d, i) => {
    const percent = d.value / total;
    const strokeDasharray = `${percent * circumference} ${circumference}`;
    const strokeDashoffset = -accumulatedPercent * circumference;
    accumulatedPercent += percent;
    return {
      ...d,
      percent: Math.round(percent * 100),
      strokeDasharray,
      strokeDashoffset,
      color: CHART_COLORS[i % CHART_COLORS.length],
    };
  });

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
      <div style={{ position: 'relative', width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(-90deg)' }}>
          {segments.map((seg, i) => {
            const isHovered = hoveredName === seg.name;
            return (
              <circle
                key={i}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={isHovered ? strokeWidth + 4 : strokeWidth}
                strokeDasharray={seg.strokeDasharray}
                strokeDashoffset={seg.strokeDashoffset}
                style={{ cursor: 'pointer', transition: 'stroke-width 0.2s ease' }}
                onMouseEnter={() => setHoveredName(seg.name)}
                onMouseLeave={() => setHoveredName(null)}
                onClick={() => onSelect?.(seg.name)}
              />
            );
          })}
        </svg>
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: size,
            height: size,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)' }}>
            {total.toLocaleString()}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>TOTAL</div>
        </div>
      </div>

      {/* Legend */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1, minWidth: '120px' }}>
        {segments.map((seg, i) => (
          <div
            key={i}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '11px',
              cursor: 'pointer',
              opacity: hoveredName && hoveredName !== seg.name ? 0.4 : 1,
              transition: 'opacity 0.2s ease',
            }}
            onMouseEnter={() => setHoveredName(seg.name)}
            onMouseLeave={() => setHoveredName(null)}
            onClick={() => onSelect?.(seg.name)}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: seg.color }} />
              <span style={{ color: 'var(--text-secondary)' }}>{seg.name}</span>
            </div>
            <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{seg.percent}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}
