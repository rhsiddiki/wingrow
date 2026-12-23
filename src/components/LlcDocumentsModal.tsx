'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth, isAdmin } from '@/contexts/AuthContext';

export type LLCDocItem = {
  id: number;
  llc_id: number;
  title: string;
  document_type: string;
  file_name: string;
  file_url: string;
  file_size: number;
  mime_type: string;
  uploaded_by_id: number | null;
  uploaded_by_name: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

interface LlcDocumentsModalProps {
  llcId: number;
  llcName: string;
  department?: string;
  onClose: () => void;
  onUpdated?: () => void;
}

const DOCUMENT_TYPES = [
  'Certificate of Good Standing',
  'Articles of Organization',
  'W-9 Form',
  'General Liability Insurance (COI)',
  'Workers Compensation / Exemption',
  'State Contractor License',
  'Operating Agreement',
  'EIN Confirmation Letter',
  'Bank Authorization',
  'Annual Report / Filing',
  'Other Compliance Document',
];

export default function LlcDocumentsModal({
  llcId,
  llcName,
  department,
  onClose,
  onUpdated,
}: LlcDocumentsModalProps) {
  const { user } = useAuth();
  const [documents, setDocuments] = useState<LLCDocItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Upload Form State
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [documentType, setDocumentType] = useState('Certificate of Good Standing');
  const [notes, setNotes] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const canManage = user && (isAdmin(user.role) || user.role === 'CRO' || user.role === 'ACCOUNTS');

  const fetchDocuments = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`/api/llcs/${llcId}/documents`);
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to fetch documents');
      }
      const data = await res.json();
      setDocuments(data.documents || []);
    } catch (err: any) {
      setError(err.message || 'Error loading documents');
    } finally {
      setLoading(false);
    }
  }, [llcId]);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleFileSelect = (file: File) => {
    setSelectedFile(file);
    if (!title) {
      // Auto-populate title cleanly from file name without extension
      const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
      setTitle(cleanName.charAt(0).toUpperCase() + cleanName.slice(1));
    }
    setError(null);
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Please choose a file to upload');
      return;
    }
    if (!title.trim()) {
      setError('Please enter a document title');
      return;
    }

    try {
      setUploading(true);
      setError(null);
      setSuccessMsg(null);

      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('title', title.trim());
      formData.append('document_type', documentType);
      if (notes.trim()) {
        formData.append('notes', notes.trim());
      }

      const res = await fetch(`/api/llcs/${llcId}/documents`, {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to upload document');
      }

      setSuccessMsg(`Document "${title}" uploaded successfully!`);
      // Reset form
      setSelectedFile(null);
      setTitle('');
      setNotes('');
      if (fileInputRef.current) fileInputRef.current.value = '';

      // Refresh doc list and notify parent
      await fetchDocuments();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setError(err.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (doc: LLCDocItem) => {
    if (!confirm(`Are you sure you want to delete "${doc.title}"? This cannot be undone.`)) {
      return;
    }

    try {
      setError(null);
      const res = await fetch(`/api/llcs/${llcId}/documents?document_id=${doc.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete document');
      }

      setSuccessMsg(`Document "${doc.title}" deleted.`);
      await fetchDocuments();
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setError(err.message || 'Failed to delete document');
    }
  };

  const formatFileSize = (bytes: number) => {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
  };

  const getDocTypeIcon = (type: string) => {
    if (type.includes('Good Standing')) return '🏛️';
    if (type.includes('Articles')) return '📜';
    if (type.includes('W-9')) return '📝';
    if (type.includes('Insurance') || type.includes('COI')) return '🛡️';
    if (type.includes('Workers')) return '👷';
    if (type.includes('License')) return '📑';
    if (type.includes('Operating')) return '🤝';
    if (type.includes('EIN')) return '🔢';
    if (type.includes('Bank')) return '💳';
    return '📁';
  };

  return (
    <div className="modal-overlay" onClick={onClose} style={{ zIndex: 9999 }}>
      <div
        className="modal"
        style={{
          maxWidth: '860px',
          width: '95%',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          padding: 0,
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '20px 24px',
            borderBottom: '1px solid var(--border-color)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--bg-secondary)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(99, 102, 241, 0.15)',
                color: 'var(--accent-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '20px',
              }}
            >
              🏛️
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {llcName}
                </h3>
                {department && (
                  <span
                    className="tag"
                    style={{
                      fontSize: '11px',
                      background: 'rgba(16, 185, 129, 0.15)',
                      color: '#10b981',
                      border: '1px solid rgba(16, 185, 129, 0.3)',
                    }}
                  >
                    {department}
                  </span>
                )}
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                Compliance & Legal Documents Repository ({documents.length} {documents.length === 1 ? 'file' : 'files'})
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            title="Close (Esc)"
            style={{ fontSize: '16px' }}
          >
            ✕
          </button>
        </div>

        {/* Alerts */}
        {error && (
          <div
            style={{
              padding: '10px 24px',
              background: 'rgba(239, 68, 68, 0.12)',
              color: 'var(--error)',
              fontSize: '13px',
              borderBottom: '1px solid rgba(239, 68, 68, 0.25)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span>⚠️ {error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '14px' }}
            >
              ✕
            </button>
          </div>
        )}

        {successMsg && (
          <div
            style={{
              padding: '10px 24px',
              background: 'rgba(16, 185, 129, 0.12)',
              color: 'var(--success)',
              fontSize: '13px',
              borderBottom: '1px solid rgba(16, 185, 129, 0.25)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span>✅ {successMsg}</span>
            <button
              type="button"
              onClick={() => setSuccessMsg(null)}
              style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '14px' }}
            >
              ✕
            </button>
          </div>
        )}

        {/* Modal Body: Two column or scrollable container */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px' }}>
          {/* Upload Section (Collapsible or top card for authorized roles) */}
          {canManage && (
            <div
              className="card"
              style={{
                marginBottom: '20px',
                background: 'var(--bg-tertiary)',
                borderColor: 'var(--border-color)',
                padding: '18px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  marginBottom: '14px',
                  borderBottom: '1px solid var(--border-color)',
                  paddingBottom: '8px',
                }}
              >
                <span style={{ fontSize: '16px' }}>📤</span>
                <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Upload New Compliance Document
                </h4>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginLeft: 'auto' }}>
                  Supported: PDF, Word, Excel, Images, ZIP (max 50MB)
                </span>
              </div>

              <form onSubmit={handleUpload}>
                {/* Drag and Drop Box */}
                <div
                  onDragEnter={handleDrag}
                  onDragLeave={handleDrag}
                  onDragOver={handleDrag}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    border: `2px dashed ${dragActive ? 'var(--accent-primary)' : 'var(--border-color)'}`,
                    borderRadius: 'var(--radius-md)',
                    padding: selectedFile ? '12px 16px' : '22px 16px',
                    textAlign: 'center',
                    background: dragActive
                      ? 'rgba(99, 102, 241, 0.08)'
                      : selectedFile
                        ? 'rgba(16, 185, 129, 0.05)'
                        : 'var(--bg-secondary)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    marginBottom: '14px',
                  }}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        handleFileSelect(e.target.files[0]);
                      }
                    }}
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg,.webp,.zip"
                  />
                  {selectedFile ? (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
                      <span style={{ fontSize: '24px' }}>📄</span>
                      <div style={{ textAlign: 'left' }}>
                        <div style={{ fontWeight: 600, fontSize: '13px', color: 'var(--text-primary)' }}>
                          {selectedFile.name}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          {formatFileSize(selectedFile.size)} · Click to change file
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div style={{ fontSize: '26px', marginBottom: '4px' }}>📁</div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        Drag & drop compliance document here, or <span style={{ color: 'var(--accent-primary)' }}>browse</span>
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                        W-9, Certificate of Good Standing, Insurance COI, Licenses, Operating Agreements
                      </div>
                    </div>
                  )}
                </div>

                {/* Form fields in grid */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: '12px',
                    marginBottom: '12px',
                  }}
                >
                  <div>
                    <label className="form-label" style={{ fontSize: '12px' }}>
                      Document Title *
                    </label>
                    <input
                      type="text"
                      className="form-input form-input-sm"
                      placeholder="e.g. 2026 Certificate of Good Standing"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      required
                    />
                  </div>

                  <div>
                    <label className="form-label" style={{ fontSize: '12px' }}>
                      Document Classification *
                    </label>
                    <select
                      className="form-select form-input-sm"
                      value={documentType}
                      onChange={(e) => setDocumentType(e.target.value)}
                    >
                      {DOCUMENT_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {getDocTypeIcon(type)} {type}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div style={{ marginBottom: '14px' }}>
                  <label className="form-label" style={{ fontSize: '12px' }}>
                    Notes / Policy Number / Expiration Date (Optional)
                  </label>
                  <input
                    type="text"
                    className="form-input form-input-sm"
                    placeholder="e.g. Policy #GL-99824 expires 12/31/2026 with $1M coverage"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  {selectedFile && (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => {
                        setSelectedFile(null);
                        setTitle('');
                        setNotes('');
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      disabled={uploading}
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    className="btn btn-sm btn-primary"
                    disabled={uploading || !selectedFile}
                    style={{ minWidth: '130px' }}
                  >
                    {uploading ? '⏳ Uploading...' : '💾 Upload Document'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Document Repository List */}
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '12px',
              }}
            >
              <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>
                LLC Compliance Files
              </h4>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                {documents.length} recorded
              </span>
            </div>

            {loading ? (
              <div style={{ textAlign: 'center', padding: '30px 0', color: 'var(--text-muted)' }}>
                <div className="spinner" style={{ margin: '0 auto 8px' }} />
                <span>Loading compliance documents...</span>
              </div>
            ) : documents.length === 0 ? (
              <div
                style={{
                  border: '1px dashed var(--border-color)',
                  borderRadius: 'var(--radius-md)',
                  padding: '36px 20px',
                  textAlign: 'center',
                  background: 'var(--bg-secondary)',
                }}
              >
                <div style={{ fontSize: '32px', marginBottom: '8px' }}>📂</div>
                <div style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-primary)', marginBottom: '4px' }}>
                  No Compliance Documents On File
                </div>
                <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', maxWidth: '420px', marginInline: 'auto' }}>
                  Keep <strong>{llcName}</strong> compliant and audit-ready by uploading Certificates of Good Standing,
                  W-9 tax forms, liability insurance COIs, and licensing records above.
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {documents.map((doc) => (
                  <div
                    key={doc.id}
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      borderRadius: 'var(--radius-md)',
                      padding: '12px 16px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                      transition: 'border-color 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                      <div
                        style={{
                          width: '36px',
                          height: '36px',
                          borderRadius: 'var(--radius-sm)',
                          background: 'rgba(99, 102, 241, 0.12)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '18px',
                          flexShrink: 0,
                        }}
                      >
                        {getDocTypeIcon(doc.document_type)}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 600, fontSize: '13px', color: 'var(--text-primary)' }}>
                            {doc.title}
                          </span>
                          <span
                            className="tag"
                            style={{
                              fontSize: '10.5px',
                              padding: '1px 6px',
                              background: 'rgba(99, 102, 241, 0.15)',
                              color: 'var(--accent-primary-hover)',
                            }}
                          >
                            {doc.document_type}
                          </span>
                        </div>
                        <div
                          style={{
                            fontSize: '11.5px',
                            color: 'var(--text-muted)',
                            marginTop: '2px',
                            display: 'flex',
                            gap: '8px',
                            flexWrap: 'wrap',
                          }}
                        >
                          <span>{doc.file_name}</span>
                          <span>·</span>
                          <span>{formatFileSize(doc.file_size)}</span>
                          <span>·</span>
                          <span>
                            Uploaded {new Date(doc.created_at).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })}
                            {doc.uploaded_by_name ? ` by ${doc.uploaded_by_name}` : ''}
                          </span>
                        </div>
                        {doc.notes && (
                          <div
                            style={{
                              fontSize: '11.5px',
                              color: 'var(--text-secondary)',
                              marginTop: '4px',
                              fontStyle: 'italic',
                            }}
                          >
                            💬 {doc.notes}
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                      <a
                        href={doc.file_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-sm btn-secondary"
                        style={{
                          fontSize: '11px',
                          padding: '4px 10px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                        title="Download or preview file"
                      >
                        ⬇️ View / Download
                      </a>

                      {canManage && (
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          style={{ color: 'var(--error)', padding: '4px 8px', fontSize: '12px' }}
                          onClick={() => handleDelete(doc)}
                          title="Delete document"
                        >
                          🗑️
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div
          style={{
            padding: '14px 24px',
            borderTop: '1px solid var(--border-color)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'var(--bg-secondary)',
          }}
        >
          <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            All documents are securely archived and scoped to {llcName}.
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
