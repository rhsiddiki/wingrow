'use client';

import { useState, useEffect } from 'react';
import { useAuth, isHod } from '@/contexts/AuthContext';
import Link from 'next/link';
import { SortableTh } from '@/components/SortableTh';
import { useTableSort } from '@/lib/tableSort';
import { copyTextToClipboard } from '@/lib/clipboard';

type PayloadAttributeSpec = {
  field: string;
  altField?: string;
  type: string;
  requirement: 'Required' | 'Recommended' | 'Optional';
  description: string;
  example: string;
};

const PAYLOAD_ATTRIBUTE_SPECS: PayloadAttributeSpec[] = [
  { field: 'wo_number', type: 'string', requirement: 'Required', description: 'Unique work order identifier', example: '"WO-2026-98765"' },
  { field: 'address', type: 'string', requirement: 'Required', description: 'Full property address', example: '"123 Main St, Dallas, TX 75201"' },
  { field: 'work_type', type: 'string', requirement: 'Recommended', description: 'Any of the 50 predefined WO Types (defaults to "Bid Request")', example: '"Initial Grass Cut"' },
  { field: 'approval_amount', type: 'number', requirement: 'Optional', description: 'Approval dollar amount (also accepts invoice_amount)', example: '250.00' },
  { field: 'received_date', type: 'string', requirement: 'Optional', description: 'Received Date of the work order (YYYY-MM-DD or ISO timestamp; also accepts created_date)', example: '"2026-11-05"' },
  { field: 'client_id', type: 'number', requirement: 'Optional', description: 'ID of client (e.g. 1 for MCS, 3 for Altisource)', example: '1' },
  { field: 'client_name', type: 'string', requirement: 'Optional', description: 'Client name string; automatically resolved to client_id if client_id is omitted', example: '"MCS"' },
  { field: 'llc_id', type: 'number', requirement: 'Optional', description: 'ID of LLC operating entity (e.g. 10 for Expert, 17 for Prime)', example: '10' },
  { field: 'llc_name', type: 'string', requirement: 'Optional', description: 'LLC operating entity name string; automatically resolved to llc_id if llc_id is omitted', example: '"Expert"' },
  { field: 'priority', type: 'string', requirement: 'Optional', description: '"Low" | "Medium" | "High" | "Urgent"', example: '"Medium"' },
  { field: 'ppw', type: 'string', requirement: 'Optional', description: 'Property preservation portal work order #', example: '"PPW-8823"' },
  { field: 'rfo_date', type: 'string', requirement: 'Optional', description: 'Ready For Operations target date (YYYY-MM-DD)', example: '"2026-10-25"' },
  { field: 'due_date', type: 'string', requirement: 'Optional', description: 'Work order completion deadline (YYYY-MM-DD)', example: '"2026-10-28"' },
  { field: 'department', type: 'string', requirement: 'Optional', description: '"PRESERVATION" | "RESIDENTIAL_DEVELOPMENT" | "COMMERCIAL"', example: '"PRESERVATION"' },
  { field: 'resident_info', type: 'string | json', requirement: 'Optional', description: 'Residential Development only — resident contact, occupancy, and access details (ignored for other departments)', example: '"Jane Doe — (555) 123-4567 — Gate #1234"' },
  { field: 'wo_item_details', type: 'string | json', requirement: 'Optional', description: 'Residential Development only — itemized work order scope/line items (ignored for other departments)', example: '"1. Replace kitchen faucet\\n2. Patch drywall"' },
  { field: 'comment', altField: 'general_comment', type: 'string', requirement: 'Optional', description: 'Initial general comment or note added to the work order discussion thread', example: '"Gate code is 4421. Call tenant before arriving."' },
];

type EndpointMeta = {
  method: string;
  url: string;
  altUrl?: string;
  headers: Record<string, string>;
  payloadExample?: any;
  curlExample: string;
};

type ApiData = {
  apiKey: string;
  baseUrl: string;
  endpoints: {
    addWorkOrder: EndpointMeta;
    getWorkOrderTypes: EndpointMeta;
  };
  workOrderTypes: string[];
  count: number;
};

export default function ApiUrlsPage() {
  const { user } = useAuth();
  const [data, setData] = useState<ApiData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [activeCodeTab, setActiveCodeTab] = useState<'curl' | 'js' | 'python'>('curl');
  const [typeSearch, setTypeSearch] = useState('');

  // Live test state
  const [testWoNumber, setTestWoNumber] = useState(`API-TEST-${Math.floor(1000 + Math.random() * 9000)}`);
  const [testAddress, setTestAddress] = useState('742 Evergreen Terrace, Springfield, OR 97477');
  const [testWorkType, setTestWorkType] = useState('Initial Grass Cut');
  const [testAmount, setTestAmount] = useState('185.00');
  const [testComment, setTestComment] = useState('Gate code is #4321. Call tenant before arriving.');
  const [testing, setTesting] = useState(false);
  const [testResponse, setTestResponse] = useState<any | null>(null);

  // Regenerate key confirmation
  const [showRegenModal, setShowRegenModal] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  const specSort = useTableSort(PAYLOAD_ATTRIBUTE_SPECS, {
    extractors: {
      field: (s) => (s.altField ? `${s.field} / ${s.altField}` : s.field),
      type: (s) => s.type,
      requirement: (s) => s.requirement,
      description: (s) => s.description,
      example: (s) => s.example,
    },
  });

  useEffect(() => {
    if (!user || !isHod(user.role)) return;

    fetch('/api/admin/api-urls')
      .then(async res => {
        if (!res.ok) {
          const err = await res.json();
          throw new Error(err.error || 'Failed to load API details');
        }
        return res.json();
      })
      .then(d => {
        setData(d);
        setLoading(false);
      })
      .catch(err => {
        setError(err.message);
        setLoading(false);
      });
  }, [user]);

  const copyToClipboard = (text: string, fieldName: string) => {
    copyTextToClipboard(text).then((ok) => {
      if (ok) {
        setCopiedField(fieldName);
        setTimeout(() => setCopiedField(null), 2500);
      }
    });
  };

  const handleRegenerateKey = async () => {
    setRegenerating(true);
    try {
      const res = await fetch('/api/admin/api-urls', { method: 'POST' });
      const resData = await res.json();
      if (res.ok && resData.apiKey) {
        if (data) {
          setData({
            ...data,
            apiKey: resData.apiKey,
            endpoints: {
              ...data.endpoints,
              addWorkOrder: {
                ...data.endpoints.addWorkOrder,
                curlExample: data.endpoints.addWorkOrder.curlExample.replace(data.apiKey, resData.apiKey),
              },
              getWorkOrderTypes: {
                ...data.endpoints.getWorkOrderTypes,
                curlExample: data.endpoints.getWorkOrderTypes.curlExample.replace(data.apiKey, resData.apiKey),
              },
            },
          });
        }
        setShowRegenModal(false);
      }
    } catch (e: any) {
      alert('Error regenerating API key: ' + e.message);
    } finally {
      setRegenerating(false);
    }
  };

  const handleRunTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setTesting(true);
    setTestResponse(null);
    try {
      const res = await fetch('/api/work-orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': data?.apiKey || '',
        },
        body: JSON.stringify({
          wo_number: testWoNumber,
          address: testAddress,
          work_type: testWorkType,
          invoice_amount: testAmount ? parseFloat(testAmount) : null,
          priority: 'Medium',
          comment: testComment || undefined,
        }),
      });
      const json = await res.json();
      setTestResponse({ status: res.status, ok: res.ok, body: json });
      if (res.ok) {
        setTestWoNumber(`API-TEST-${Math.floor(1000 + Math.random() * 9000)}`);
      }
    } catch (err: any) {
      setTestResponse({ status: 500, ok: false, error: err.message });
    } finally {
      setTesting(false);
    }
  };

  if (!user || !isHod(user.role)) {
    return (
      <div className="card" style={{ maxWidth: '600px', margin: '60px auto', textAlign: 'center', padding: '40px 24px' }}>
        <div style={{ fontSize: '54px', marginBottom: '16px' }}>🔒</div>
        <h2 style={{ fontSize: '22px', fontWeight: 700, marginBottom: '8px' }}>Access Denied</h2>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '24px', lineHeight: 1.6 }}>
          Only <strong>Head of Department (HOD)</strong> and <strong>Super Admin</strong> can view API URLs, credentials, and integration specifications.
        </p>
        <Link href="/dashboard" className="btn btn-primary">
          Return to Dashboard
        </Link>
      </div>
    );
  }

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '300px' }}>
        <div className="spinner" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="card" style={{ maxWidth: '600px', margin: '40px auto', padding: '30px' }}>
        <h3 style={{ color: 'var(--error)' }}>Error Loading API Details</h3>
        <p>{error || 'Unable to retrieve API data.'}</p>
        <button onClick={() => window.location.reload()} className="btn btn-secondary" style={{ marginTop: '16px' }}>
          Retry
        </button>
      </div>
    );
  }

  const addUrl = `${data.baseUrl}/api/work-orders`;
  const addAltUrl = `${data.baseUrl}/api/work-orders/add`;
  const typesUrl = `${data.baseUrl}/api/work-orders/types`;
  const markRfoUrl = `${data.baseUrl}/api/work-orders/mark-rfo`;
  const markRfoAltUrl = `${data.baseUrl}/api/preservation/mark-rfo`;

  const filteredTypes = data.workOrderTypes.filter(t =>
    t.toLowerCase().includes(typeSearch.toLowerCase())
  );

  const jsSnippet = `// Node.js / Browser Fetch
const response = await fetch("${addUrl}", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-API-Key": "${data.apiKey}"
  },
  body: JSON.stringify({
    wo_number: "WO-2026-98765",
    address: "123 Main Street, Dallas, TX 75201",
    client_name: "MCS",
    work_type: "Initial Grass Cut",
    approval_amount: 250.00,
    received_date: "2026-11-05",
    priority: "Medium",
    comment: "Gate code is 4421. Call tenant before arriving."
  })
});
const data = await response.json();
console.log(data);`;

  const pythonSnippet = `# Python (requests)
import requests

url = "${addUrl}"
headers = {
    "Content-Type": "application/json",
    "X-API-Key": "${data.apiKey}"
}
payload = {
    "wo_number": "WO-2026-98765",
    "address": "123 Main Street, Dallas, TX 75201",
    "client_name": "MCS",
    "work_type": "Initial Grass Cut",
    "approval_amount": 250.00,
    "received_date": "2026-11-05",
    "priority": "Medium",
    "comment": "Gate code is 4421. Call tenant before arriving."
}

response = requests.post(url, json=payload, headers=headers)
print(response.status_code, response.json())`;

  return (
    <>
      {/* Header */}
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <h2>API URLs & Third-Party Integrations</h2>
              <span className="badge" style={{ background: 'rgba(99, 102, 241, 0.15)', color: '#818cf8', border: '1px solid rgba(99, 102, 241, 0.3)', fontWeight: 600 }}>
                🔒 HOD View Only
              </span>
            </div>
            <p style={{ marginTop: '4px' }}>
              The API to add Work Orders is unrestricted and can be called by any third-party app, webhook, or external platform.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <Link href="/work-orders" className="btn btn-secondary">
              📋 View Work Orders
            </Link>
          </div>
        </div>
      </div>

      {/* Info Callout */}
      <div style={{
        background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.08) 0%, rgba(99, 102, 241, 0.08) 100%)',
        border: '1px solid rgba(16, 185, 129, 0.3)',
        borderRadius: '10px',
        padding: '16px 20px',
        marginBottom: '24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={{ fontSize: '28px' }}>🌐</span>
          <div>
            <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '14px' }}>
              Universal Third-Party App Compatibility
            </div>
            <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
              External apps (Zapier, Make.com, Power Automate, Custom Scripts, Mobile Apps, CRMs) can post directly using either <code style={{ color: 'var(--accent-primary-hover)' }}>/api/work-orders</code> or <code style={{ color: 'var(--accent-primary-hover)' }}>/api/work-orders/add</code>.
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className="tag" style={{ background: 'rgba(16, 185, 129, 0.2)', color: '#10b981', fontWeight: 600 }}>
            ● API Online & Ready
          </span>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '20px', marginBottom: '24px' }}>
        {/* API Credentials Card */}
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
            <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>🔑</span> API Secret Key
            </h3>
            <button
              className="btn btn-ghost btn-sm"
              style={{ color: 'var(--error)', fontSize: '12px' }}
              onClick={() => setShowRegenModal(true)}
            >
              🔄 Regenerate Key
            </button>
          </div>
          <p style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '12px' }}>
            Include this key in HTTP headers (<code style={{ color: 'var(--accent-primary-hover)' }}>X-API-Key</code> or <code style={{ color: 'var(--accent-primary-hover)' }}>Authorization: Bearer &lt;key&gt;</code>) when making requests from external systems.
          </p>

          <div style={{
            display: 'flex',
            alignItems: 'center',
            background: 'var(--bg-tertiary)',
            border: '1px solid var(--border-color)',
            borderRadius: '8px',
            padding: '8px 12px',
            gap: '8px'
          }}>
            <code style={{
              flex: 1,
              fontFamily: 'monospace',
              fontSize: '13px',
              color: 'var(--accent-primary-hover)',
              letterSpacing: showKey ? 'normal' : '2px',
              overflow: 'hidden',
              textOverflow: 'ellipsis'
            }}>
              {showKey ? data.apiKey : '••••••••••••••••••••••••••••••••'}
            </code>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setShowKey(!showKey)}
              title={showKey ? 'Hide key' : 'Show key'}
              style={{ fontSize: '12px', padding: '4px 8px' }}
            >
              {showKey ? '👁️ Hide' : '👁️ Reveal'}
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => copyToClipboard(data.apiKey, 'apiKey')}
              style={{ fontSize: '12px', padding: '4px 10px' }}
            >
              {copiedField === 'apiKey' ? '✓ Copied!' : '📋 Copy'}
            </button>
          </div>
        </div>

        {/* Base URL Card */}
        <div className="card">
          <h3 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 14px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span>🌐</span> Server Base URL
          </h3>
          <p style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '12px' }}>
            All third-party integration endpoints are served relative to this base URL:
          </p>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            background: 'var(--bg-tertiary)',
            border: '1px solid var(--border-color)',
            borderRadius: '8px',
            padding: '8px 12px',
            gap: '8px'
          }}>
            <code style={{ flex: 1, fontFamily: 'monospace', fontSize: '13px', color: 'var(--text-primary)' }}>
              {data.baseUrl}
            </code>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => copyToClipboard(data.baseUrl, 'baseUrl')}
              style={{ fontSize: '12px', padding: '4px 10px' }}
            >
              {copiedField === 'baseUrl' ? '✓ Copied!' : '📋 Copy'}
            </button>
          </div>
        </div>
      </div>

      {/* Endpoint 1: Add Work Order */}
      <div className="card" style={{ marginBottom: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{
              background: '#10b981',
              color: '#fff',
              fontSize: '11px',
              fontWeight: 800,
              padding: '4px 8px',
              borderRadius: '6px'
            }}>
              POST
            </span>
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
              Add Work Order API
            </h3>
          </div>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Unrestricted · Open to Third-Party Apps
          </span>
        </div>

        <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)', marginBottom: '16px' }}>
          Creates a new Work Order directly into WinGrow. Automatically assigns LLC CRO teams and initial status (<code style={{ color: 'var(--accent-primary-hover)' }}>Pending RFO</code> or <code style={{ color: 'var(--accent-primary-hover)' }}>Not in Action</code>).
        </p>

        {/* URLs Table */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '20px' }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--bg-tertiary)',
            padding: '10px 14px',
            borderRadius: '8px',
            border: '1px solid var(--border-color)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', overflow: 'hidden' }}>
              <span style={{ fontWeight: 600, fontSize: '12px', color: 'var(--text-muted)', minWidth: '110px' }}>Primary URL:</span>
              <code style={{ fontFamily: 'monospace', color: '#10b981', fontSize: '13px' }}>{addUrl}</code>
            </div>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => copyToClipboard(addUrl, 'addUrl')}
              style={{ fontSize: '12px', padding: '2px 8px' }}
            >
              {copiedField === 'addUrl' ? '✓ Copied' : '📋 Copy'}
            </button>
          </div>

          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--bg-tertiary)',
            padding: '10px 14px',
            borderRadius: '8px',
            border: '1px solid var(--border-color)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', overflow: 'hidden' }}>
              <span style={{ fontWeight: 600, fontSize: '12px', color: 'var(--text-muted)', minWidth: '110px' }}>Dedicated URL:</span>
              <code style={{ fontFamily: 'monospace', color: '#10b981', fontSize: '13px' }}>{addAltUrl}</code>
            </div>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => copyToClipboard(addAltUrl, 'addAltUrl')}
              style={{ fontSize: '12px', padding: '2px 8px' }}
            >
              {copiedField === 'addAltUrl' ? '✓ Copied' : '📋 Copy'}
            </button>
          </div>
        </div>

        {/* Code Snippets Section */}
        <div style={{ marginBottom: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                className={`btn btn-sm ${activeCodeTab === 'curl' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setActiveCodeTab('curl')}
                style={{ fontSize: '12px', padding: '3px 10px' }}
              >
                cURL
              </button>
              <button
                className={`btn btn-sm ${activeCodeTab === 'js' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setActiveCodeTab('js')}
                style={{ fontSize: '12px', padding: '3px 10px' }}
              >
                JavaScript / Node
              </button>
              <button
                className={`btn btn-sm ${activeCodeTab === 'python' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setActiveCodeTab('python')}
                style={{ fontSize: '12px', padding: '3px 10px' }}
              >
                Python
              </button>
            </div>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => {
                const code = activeCodeTab === 'curl' ? data.endpoints.addWorkOrder.curlExample : activeCodeTab === 'js' ? jsSnippet : pythonSnippet;
                copyToClipboard(code, 'codeSnippet');
              }}
              style={{ fontSize: '12px' }}
            >
              {copiedField === 'codeSnippet' ? '✓ Copied Snippet!' : '📋 Copy Snippet'}
            </button>
          </div>

          <pre style={{
            background: 'var(--bg-primary)',
            border: '1px solid var(--border-color)',
            borderRadius: '8px',
            padding: '14px 16px',
            overflowX: 'auto',
            fontSize: '12.5px',
            lineHeight: 1.5,
            color: 'var(--text-primary)',
            margin: 0
          }}>
            {activeCodeTab === 'curl' && data.endpoints.addWorkOrder.curlExample}
            {activeCodeTab === 'js' && jsSnippet}
            {activeCodeTab === 'python' && pythonSnippet}
          </pre>
        </div>

        {/* Payload Specifications */}
        <h4 style={{ fontSize: '14px', fontWeight: 700, marginBottom: '10px' }}>JSON Request Payload Attributes</h4>
        <div className="table-responsive">
          <table className="table" style={{ fontSize: '12.5px' }}>
            <thead>
              <tr>
                <SortableTh label="Field" columnKey="field" sortKey={specSort.sortKey} sortDirection={specSort.sortDirection} onSort={specSort.handleSort} />
                <SortableTh label="Type" columnKey="type" sortKey={specSort.sortKey} sortDirection={specSort.sortDirection} onSort={specSort.handleSort} />
                <SortableTh label="Requirement" columnKey="requirement" sortKey={specSort.sortKey} sortDirection={specSort.sortDirection} onSort={specSort.handleSort} />
                <SortableTh label="Description" columnKey="description" sortKey={specSort.sortKey} sortDirection={specSort.sortDirection} onSort={specSort.handleSort} />
                <SortableTh label="Example" columnKey="example" sortKey={specSort.sortKey} sortDirection={specSort.sortDirection} onSort={specSort.handleSort} />
              </tr>
            </thead>
            <tbody>
              {specSort.sortedItems.map((spec) => (
                <tr key={spec.field}>
                  <td>
                    <code>{spec.field}</code>
                    {spec.altField && (
                      <>
                        {' / '}
                        <code>{spec.altField}</code>
                      </>
                    )}
                  </td>
                  <td><code>{spec.type}</code></td>
                  <td>
                    <span
                      className={`badge ${
                        spec.requirement === 'Required'
                          ? 'badge-urgent'
                          : spec.requirement === 'Recommended'
                          ? 'badge-medium'
                          : spec.field === 'comment'
                          ? 'badge-medium'
                          : ''
                      }`}
                      style={
                        spec.requirement === 'Optional' && spec.field !== 'comment'
                          ? { fontSize: '10px', background: 'var(--bg-tertiary)' }
                          : { fontSize: '10px' }
                      }
                    >
                      {spec.requirement}
                    </span>
                  </td>
                  <td>{spec.description}</td>
                  <td><code>{spec.example}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Endpoint 2: Fetch WO Types */}
      <div className="card" style={{ marginBottom: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{
              background: '#3b82f6',
              color: '#fff',
              fontSize: '11px',
              fontWeight: 800,
              padding: '4px 8px',
              borderRadius: '6px'
            }}>
              GET
            </span>
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
              Query All 50 Work Order Types API
            </h3>
          </div>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Unrestricted · Open to Third-Party Apps
          </span>
        </div>

        <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)', marginBottom: '16px' }}>
          Returns all 50 valid work order types recognized by WinGrow along with seasonal metadata. External systems can sync this list automatically.
        </p>

        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'var(--bg-tertiary)',
          padding: '10px 14px',
          borderRadius: '8px',
          border: '1px solid var(--border-color)',
          marginBottom: '16px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', overflow: 'hidden' }}>
            <span style={{ fontWeight: 600, fontSize: '12px', color: 'var(--text-muted)' }}>URL:</span>
            <code style={{ fontFamily: 'monospace', color: '#3b82f6', fontSize: '13px' }}>{typesUrl}</code>
          </div>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => copyToClipboard(typesUrl, 'typesUrl')}
            style={{ fontSize: '12px', padding: '2px 8px' }}
          >
            {copiedField === 'typesUrl' ? '✓ Copied' : '📋 Copy'}
          </button>
        </div>

        {/* 50 Types Browser */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
            <h4 style={{ fontSize: '13px', fontWeight: 700, margin: 0 }}>
              Supported Types ({data.workOrderTypes.length} Total)
            </h4>
            <input
              type="text"
              placeholder="Search types..."
              value={typeSearch}
              onChange={e => setTypeSearch(e.target.value)}
              className="form-input"
              style={{ width: '220px', padding: '4px 8px', fontSize: '12px' }}
            />
          </div>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
            gap: '8px',
            maxHeight: '260px',
            overflowY: 'auto',
            padding: '10px',
            background: 'var(--bg-primary)',
            border: '1px solid var(--border-color)',
            borderRadius: '8px'
          }}>
            {filteredTypes.map(t => {
              const isSeasonal = ['Grass re-cut', 'Initial Grass Cut', 'Snow Removal'].includes(t);
              return (
                <div
                  key={t}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '6px',
                    background: 'var(--bg-tertiary)',
                    border: '1px solid var(--border-color)',
                    fontSize: '12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '4px'
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={t}>
                    {t}
                  </span>
                  {isSeasonal && (
                    <span style={{ fontSize: '10px', background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', padding: '1px 5px', borderRadius: '4px', fontWeight: 600, flexShrink: 0 }}>
                      🌿 Seasonal
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Endpoint 3: Mark Work Order as RFO */}
      <div className="card" style={{ marginBottom: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{
              background: '#8b5cf6',
              color: '#fff',
              fontSize: '11px',
              fontWeight: 800,
              padding: '4px 8px',
              borderRadius: '6px'
            }}>
              POST
            </span>
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
              Mark Work Order as RFO API (Preservation)
            </h3>
          </div>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Preservation · Based on WO Number
          </span>
        </div>

        <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)', marginBottom: '16px' }}>
          Transitions a Preservation work order to <code style={{ color: 'var(--accent-primary-hover)' }}>Need to Assign</code>, stamps <code style={{ color: 'var(--accent-primary-hover)' }}>rfo_date</code> in US Eastern Time (UTC - 5), assigns the CRO, logs audit history, and automatically queues comments for PPW Job Note synchronization if active.
        </p>

        {/* URLs Table */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '20px' }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--bg-tertiary)',
            padding: '10px 14px',
            borderRadius: '8px',
            border: '1px solid var(--border-color)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', overflow: 'hidden' }}>
              <span style={{ fontWeight: 600, fontSize: '12px', color: 'var(--text-muted)', minWidth: '110px' }}>Primary URL:</span>
              <code style={{ fontFamily: 'monospace', color: '#8b5cf6', fontSize: '13px' }}>{markRfoUrl}</code>
            </div>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => copyToClipboard(markRfoUrl, 'markRfoUrl')}
              style={{ fontSize: '12px', padding: '2px 8px' }}
            >
              {copiedField === 'markRfoUrl' ? '✓ Copied' : '📋 Copy'}
            </button>
          </div>

          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--bg-tertiary)',
            padding: '10px 14px',
            borderRadius: '8px',
            border: '1px solid var(--border-color)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', overflow: 'hidden' }}>
              <span style={{ fontWeight: 600, fontSize: '12px', color: 'var(--text-muted)', minWidth: '110px' }}>Dedicated URL:</span>
              <code style={{ fontFamily: 'monospace', color: '#8b5cf6', fontSize: '13px' }}>{markRfoAltUrl}</code>
            </div>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => copyToClipboard(markRfoAltUrl, 'markRfoAltUrl')}
              style={{ fontSize: '12px', padding: '2px 8px' }}
            >
              {copiedField === 'markRfoAltUrl' ? '✓ Copied' : '📋 Copy'}
            </button>
          </div>
        </div>

        {/* Payload Example */}
        <div style={{ background: 'var(--bg-primary)', borderRadius: '8px', padding: '14px', border: '1px solid var(--border-color)' }}>
          <div style={{ fontWeight: 600, fontSize: '12px', color: 'var(--text-muted)', marginBottom: '8px' }}>
            Example JSON Payload:
          </div>
          <pre style={{ margin: 0, fontSize: '12.5px', color: '#38bdf8', fontFamily: 'monospace', overflowX: 'auto' }}>
{`{
  "wo_number": "2801118-1",
  "notes": "Verified photos and ready for office assignment",
  "rfo_date": "${new Date().toISOString().slice(0, 10)}"
}`}
          </pre>
        </div>
      </div>

      {/* Interactive Live Tester Card */}
      <div className="card" style={{ marginBottom: '30px' }}>
        <h3 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 14px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span>⚡</span> Live API Test Console
        </h3>
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '16px' }}>
          Simulate a third-party app HTTP request right from this console to verify endpoint operation in real-time.
        </p>

        <form onSubmit={handleRunTest}>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">WO Number *</label>
              <input
                type="text"
                className="form-input"
                value={testWoNumber}
                onChange={e => setTestWoNumber(e.target.value)}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">Work Type *</label>
              <select
                className="form-select"
                value={testWorkType}
                onChange={e => setTestWorkType(e.target.value)}
                required
              >
                {data.workOrderTypes.map(t => (
                  <option key={t} value={t}>
                    {t}{['Grass re-cut', 'Initial Grass Cut', 'Snow Removal'].includes(t) ? ' 🌿 (Seasonal)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Approval Amount ($)</label>
              <input
                type="number"
                step="0.01"
                className="form-input"
                placeholder="250.00"
                value={testAmount}
                onChange={e => setTestAmount(e.target.value)}
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Property Address *</label>
            <input
              type="text"
              className="form-input"
              value={testAddress}
              onChange={e => setTestAddress(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">General Comment / Note (Optional)</label>
            <input
              type="text"
              className="form-input"
              placeholder="e.g. Gate code is #4321. Call tenant before arriving."
              value={testComment}
              onChange={e => setTestComment(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={testing}
            >
              {testing ? '🚀 Sending Request...' : '🚀 Execute Test Request (POST)'}
            </button>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
              Posts to <code style={{ color: 'var(--accent-primary-hover)' }}>/api/work-orders</code> using the live API Key
            </span>
          </div>
        </form>

        {testResponse && (
          <div style={{ marginTop: '16px' }}>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              marginBottom: '8px',
              fontSize: '13px',
              fontWeight: 600,
              color: testResponse.ok ? 'var(--success)' : 'var(--error)'
            }}>
              <span>{testResponse.ok ? '✓ Response Received (201 Created)' : '✕ Request Failed'}</span>
              <span className="badge" style={{
                background: testResponse.ok ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                color: testResponse.ok ? '#10b981' : '#ef4444'
              }}>
                HTTP {testResponse.status}
              </span>
            </div>
            <pre style={{
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-color)',
              borderRadius: '8px',
              padding: '12px 14px',
              fontSize: '12.5px',
              lineHeight: 1.4,
              color: testResponse.ok ? '#10b981' : '#ef4444',
              margin: 0,
              overflowX: 'auto'
            }}>
              {JSON.stringify(testResponse.body || testResponse.error, null, 2)}
            </pre>
          </div>
        )}
      </div>

      {/* Confirmation Modal for Key Regeneration */}
      {showRegenModal && (
        <div className="modal-overlay" onClick={() => !regenerating && setShowRegenModal(false)}>
          <div className="modal" style={{ maxWidth: '440px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ margin: 0, color: 'var(--error)' }}>⚠️ Regenerate API Key?</h3>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowRegenModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                Regenerating the API key will immediately invalidate the current secret key. Any external apps or scripts using the existing key will need to be updated with the new key.
              </p>
            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button className="btn btn-secondary" onClick={() => setShowRegenModal(false)} disabled={regenerating}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={handleRegenerateKey} disabled={regenerating}>
                {regenerating ? 'Regenerating...' : 'Yes, Regenerate Key'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
