'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';

export type ItTaskStatus = 'TODO' | 'IN_PROGRESS' | 'REVIEW' | 'DONE';
export type ItTaskPriority = 'Low' | 'Medium' | 'High' | 'Urgent';

export type Task = {
  id: number;
  title: string;
  description: string | null;
  status: ItTaskStatus;
  priority: ItTaskPriority;
  assigned_to_id: number | null;
  assigned_to_name?: string | null;
  assigned_to_email?: string | null;
  created_by_id: number;
  created_by_name?: string | null;
  due_date: string | null;
  position: number;
  tags: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  comment_count?: number;
};

export type Officer = {
  id: number;
  name: string;
  email: string;
  role: string;
  department: string;
};

export type TaskComment = {
  id: number;
  task_id: number;
  user_id: number;
  user_name?: string;
  user_email?: string;
  comment: string;
  created_at: string;
};

const COLUMNS: { id: ItTaskStatus; name: string; icon: string; color: string; bgAccent: string }[] = [
  { id: 'TODO', name: 'To Do', icon: '📋', color: '#6366f1', bgAccent: 'rgba(99, 102, 241, 0.12)' },
  { id: 'IN_PROGRESS', name: 'In Progress', icon: '⚡', color: '#f59e0b', bgAccent: 'rgba(245, 158, 11, 0.12)' },
  { id: 'REVIEW', name: 'In Review', icon: '🔍', color: '#8b5cf6', bgAccent: 'rgba(139, 92, 246, 0.12)' },
  { id: 'DONE', name: 'Done', icon: '✅', color: '#10b981', bgAccent: 'rgba(16, 185, 129, 0.12)' },
];

const PRIORITY_CONFIG: Record<ItTaskPriority, { color: string; bg: string; border: string }> = {
  Urgent: { color: '#ef4444', bg: 'rgba(239, 68, 68, 0.15)', border: 'rgba(239, 68, 68, 0.35)' },
  High: { color: '#f97316', bg: 'rgba(249, 115, 22, 0.15)', border: 'rgba(249, 115, 22, 0.35)' },
  Medium: { color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)', border: 'rgba(59, 130, 246, 0.35)' },
  Low: { color: '#64748b', bg: 'rgba(100, 116, 139, 0.15)', border: 'rgba(100, 116, 139, 0.35)' },
};

export default function ItKanbanBoard() {
  const { user } = useAuth();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [officers, setOfficers] = useState<Officer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filters
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals & Active State
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  // New Task Modal / Quick Add
  const [showNewModal, setShowNewModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newStatus, setNewStatus] = useState<ItTaskStatus>('TODO');
  const [newPriority, setNewPriority] = useState<ItTaskPriority>('Medium');
  const [newAssignedId, setNewAssignedId] = useState<string>('');
  const [newDueDate, setNewDueDate] = useState('');
  const [newTags, setNewTags] = useState('');
  const [creating, setCreating] = useState(false);

  // Inline Quick Add per Column
  const [inlineColumn, setInlineColumn] = useState<ItTaskStatus | null>(null);
  const [inlineTitle, setInlineTitle] = useState('');

  // Drag and drop state
  const [draggedTaskId, setDraggedTaskId] = useState<number | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<ItTaskStatus | null>(null);

  // Fetch Tasks
  const fetchTasks = useCallback(async () => {
    try {
      const res = await fetch('/api/it/tasks');
      if (res.ok) {
        const data = await res.json();
        setTasks(data.tasks || []);
        setOfficers(data.officers || []);
      } else {
        const err = await res.json();
        setError(err.error || 'Failed to load IT tasks');
      }
    } catch {
      setError('Network error fetching IT tasks');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  // Fetch comments when a task is opened
  const loadComments = async (taskId: number) => {
    try {
      const res = await fetch(`/api/it/tasks/${taskId}/comments`);
      if (res.ok) {
        const data = await res.json();
        setComments(data.comments || []);
      }
    } catch (e) {
      console.warn('Failed to load task comments:', e);
    }
  };

  const handleOpenTask = (task: Task) => {
    setSelectedTask(task);
    setComments([]);
    setNewComment('');
    loadComments(task.id);
  };

  // Add Comment
  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask || !newComment.trim()) return;

    setSubmittingComment(true);
    try {
      const res = await fetch(`/api/it/tasks/${selectedTask.id}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ comment: newComment.trim() }),
      });
      if (res.ok) {
        const data = await res.json();
        setComments(data.comments || []);
        setNewComment('');
        // Update comment count on task in list
        setTasks(prev => prev.map(t => t.id === selectedTask.id ? { ...t, comment_count: (t.comment_count || 0) + 1 } : t));
      }
    } catch (e) {
      console.warn('Failed to post comment:', e);
    } finally {
      setSubmittingComment(false);
    }
  };

  // Create Task
  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    setCreating(true);
    try {
      const res = await fetch('/api/it/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newTitle.trim(),
          description: newDesc.trim() || null,
          status: newStatus,
          priority: newPriority,
          assigned_to_id: newAssignedId ? Number(newAssignedId) : null,
          due_date: newDueDate || null,
          tags: newTags.trim() || null,
        }),
      });

      if (res.ok) {
        setShowNewModal(false);
        setNewTitle('');
        setNewDesc('');
        setNewTags('');
        setNewDueDate('');
        setNewAssignedId('');
        await fetchTasks();
      }
    } catch (e) {
      console.warn('Failed to create task:', e);
    } finally {
      setCreating(false);
    }
  };

  // Inline Quick Add
  const handleInlineQuickAdd = async (columnId: ItTaskStatus) => {
    if (!inlineTitle.trim()) {
      setInlineColumn(null);
      return;
    }

    try {
      const res = await fetch('/api/it/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: inlineTitle.trim(),
          status: columnId,
          priority: 'Medium',
        }),
      });
      if (res.ok) {
        setInlineTitle('');
        setInlineColumn(null);
        await fetchTasks();
      }
    } catch (e) {
      console.warn('Failed inline add:', e);
    }
  };

  // Update Task
  const handleUpdateTaskField = async (field: keyof Task, value: any) => {
    if (!selectedTask) return;

    // Optimistic update
    const updated = { ...selectedTask, [field]: value };
    setSelectedTask(updated);
    setTasks(prev => prev.map(t => t.id === selectedTask.id ? updated : t));

    try {
      await fetch(`/api/it/tasks/${selectedTask.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: value }),
      });
    } catch (e) {
      console.warn('Update failed:', e);
    }
  };

  // Delete Task
  const handleDeleteTask = async () => {
    if (!selectedTask) return;
    if (!confirm(`Are you sure you want to delete "${selectedTask.title}"?`)) return;

    const taskId = selectedTask.id;
    setSelectedTask(null);
    setTasks(prev => prev.filter(t => t.id !== taskId));

    try {
      await fetch(`/api/it/tasks/${taskId}`, { method: 'DELETE' });
    } catch (e) {
      console.warn('Delete failed:', e);
      fetchTasks();
    }
  };

  // Drag and Drop Handlers
  const handleDragStart = (e: React.DragEvent, id: number) => {
    e.dataTransfer.setData('text/plain', String(id));
    setDraggedTaskId(id);
  };

  const handleDragOver = (e: React.DragEvent, colId: ItTaskStatus) => {
    e.preventDefault();
    if (dragOverColumn !== colId) {
      setDragOverColumn(colId);
    }
  };

  const handleDragLeave = () => {
    setDragOverColumn(null);
  };

  const handleDrop = async (e: React.DragEvent, targetStatus: ItTaskStatus) => {
    e.preventDefault();
    setDragOverColumn(null);
    const taskIdStr = e.dataTransfer.getData('text/plain');
    const taskId = Number(taskIdStr) || draggedTaskId;
    if (!taskId) return;

    const currentTask = tasks.find(t => t.id === taskId);
    if (!currentTask || currentTask.status === targetStatus) {
      setDraggedTaskId(null);
      return;
    }

    // Optimistic UI move
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, status: targetStatus } : t));
    setDraggedTaskId(null);

    try {
      await fetch('/api/it/tasks/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId, status: targetStatus, position: 0 }),
      });
    } catch (err) {
      console.warn('Reorder failed:', err);
      fetchTasks();
    }
  };

  // Filter Tasks
  const filteredTasks = useMemo(() => {
    return tasks.filter(t => {
      // Assignee filter
      if (assigneeFilter === 'me') {
        if (t.assigned_to_id !== user?.id) return false;
      } else if (assigneeFilter === 'unassigned') {
        if (t.assigned_to_id !== null) return false;
      } else if (assigneeFilter !== 'all') {
        if (t.assigned_to_id !== Number(assigneeFilter)) return false;
      }

      // Priority filter
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) {
        return false;
      }

      // Text search
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const titleMatch = t.title.toLowerCase().includes(query);
        const descMatch = (t.description || '').toLowerCase().includes(query);
        const tagsMatch = (t.tags || '').toLowerCase().includes(query);
        const assignMatch = (t.assigned_to_name || '').toLowerCase().includes(query);
        if (!titleMatch && !descMatch && !tagsMatch && !assignMatch) return false;
      }

      return true;
    });
  }, [tasks, assigneeFilter, priorityFilter, searchQuery, user?.id]);

  // Column counts & completion
  const totalCount = tasks.length;
  const doneCount = tasks.filter(t => t.status === 'DONE').length;
  const completionRate = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '60px 0' }}>
        <div className="spinner" />
      </div>
    );
  }

  return (
    <div style={{ width: '100%', paddingBottom: '30px' }}>
      {/* Top Controls & Metrics Bar */}
      <div style={{
        background: 'var(--bg-card)',
        border: '1px solid var(--border-secondary)',
        borderRadius: '12px',
        padding: '16px 20px',
        marginBottom: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '22px' }}>📌</span>
            <div>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>IT Operations Kanban Board</h2>
              <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-tertiary)' }}>
                Trello-style task management and assignment strictly for IT & Systems Officers
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setNewStatus('TODO');
                setShowNewModal(true);
              }}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}
            >
              <span>+</span> New IT Task
            </button>
          </div>
        </div>

        {/* Filter Pills & Search */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            {/* Search Input */}
            <input
              type="text"
              className="form-input"
              placeholder="🔍 Search tasks, tags, or assignees..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{ width: '240px', padding: '6px 12px', fontSize: '12px' }}
            />

            {/* Assignee Filter */}
            <select
              className="form-select"
              value={assigneeFilter}
              onChange={e => setAssigneeFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '160px', padding: '6px 10px', fontSize: '12px' }}
            >
              <option value="all">👥 All Officers</option>
              {user && <option value="me">👤 Assigned to Me</option>}
              <option value="unassigned">⚪ Unassigned</option>
              {officers.map(off => (
                <option key={off.id} value={String(off.id)}>
                  👮 {off.name} ({off.role === 'SUPER_ADMIN' ? 'Admin' : 'Officer'})
                </option>
              ))}
            </select>

            {/* Priority Filter */}
            <select
              className="form-select"
              value={priorityFilter}
              onChange={e => setPriorityFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '130px', padding: '6px 10px', fontSize: '12px' }}
            >
              <option value="all">⚡ All Priorities</option>
              <option value="Urgent">🔴 Urgent</option>
              <option value="High">🟠 High</option>
              <option value="Medium">🔵 Medium</option>
              <option value="Low">⚪ Low</option>
            </select>

            {(searchQuery || assigneeFilter !== 'all' || priorityFilter !== 'all') && (
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => {
                  setSearchQuery('');
                  setAssigneeFilter('all');
                  setPriorityFilter('all');
                }}
                style={{ fontSize: '11px', padding: '4px 8px' }}
              >
                ✕ Clear Filters
              </button>
            )}
          </div>

          {/* Quick Metrics */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
            <span style={{ color: 'var(--text-muted)' }}>Progress:</span>
            <span style={{ fontWeight: 700, color: '#10b981' }}>{doneCount}/{totalCount} Completed ({completionRate}%)</span>
            <div style={{ width: '80px', height: '6px', background: 'var(--border-secondary)', borderRadius: '3px', overflow: 'hidden' }}>
              <div style={{ width: `${completionRate}%`, height: '100%', background: '#10b981', transition: 'width 0.3s ease' }} />
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div style={{ padding: '12px', background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', borderRadius: '8px', marginBottom: '16px', fontSize: '13px' }}>
          {error}
        </div>
      )}

      {/* Kanban Board Columns Container */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
        gap: '16px',
        alignItems: 'start'
      }}>
        {COLUMNS.map(col => {
          const colTasks = filteredTasks.filter(t => t.status === col.id);
          const isOver = dragOverColumn === col.id;

          return (
            <div
              key={col.id}
              onDragOver={e => handleDragOver(e, col.id)}
              onDragLeave={handleDragLeave}
              onDrop={e => handleDrop(e, col.id)}
              style={{
                background: isOver ? `color-mix(in srgb, ${col.color} 10%, var(--bg-card))` : 'var(--bg-card)',
                border: isOver ? `2px dashed ${col.color}` : '1px solid var(--border-secondary)',
                borderRadius: '12px',
                padding: '12px',
                minHeight: '480px',
                display: 'flex',
                flexDirection: 'column',
                transition: 'all 0.15s ease',
              }}
            >
              {/* Column Header */}
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingBottom: '10px',
                marginBottom: '10px',
                borderBottom: `2px solid ${col.color}40`,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '16px' }}>{col.icon}</span>
                  <span style={{ fontWeight: 800, fontSize: '14px', color: 'var(--text-primary)' }}>
                    {col.name}
                  </span>
                </div>

                <span style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: '10px',
                  background: col.bgAccent,
                  color: col.color,
                }}>
                  {colTasks.length}
                </span>
              </div>

              {/* Cards List */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
                {colTasks.map(task => {
                  const prio = PRIORITY_CONFIG[task.priority] || PRIORITY_CONFIG.Medium;
                  const isOverdue = task.due_date && task.status !== 'DONE' && new Date(task.due_date) < new Date();
                  const isDueToday = task.due_date && task.due_date === new Date().toISOString().split('T')[0];

                  return (
                    <div
                      key={task.id}
                      draggable
                      onDragStart={e => handleDragStart(e, task.id)}
                      onClick={() => handleOpenTask(task)}
                      style={{
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-primary)',
                        borderRadius: '10px',
                        padding: '12px',
                        cursor: 'grab',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                        boxShadow: 'var(--shadow-sm)',
                        transition: 'transform 0.12s ease, box-shadow 0.12s ease, border-color 0.12s ease',
                        opacity: draggedTaskId === task.id ? 0.4 : 1,
                      }}
                      onMouseEnter={e => {
                        e.currentTarget.style.transform = 'translateY(-2px)';
                        e.currentTarget.style.borderColor = col.color;
                        e.currentTarget.style.boxShadow = 'var(--shadow-md)';
                      }}
                      onMouseLeave={e => {
                        e.currentTarget.style.transform = 'translateY(0)';
                        e.currentTarget.style.borderColor = 'var(--border-primary)';
                        e.currentTarget.style.boxShadow = 'var(--shadow-sm)';
                      }}
                    >
                      {/* Priority and Tags Row */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span style={{
                          fontSize: '10px',
                          fontWeight: 700,
                          padding: '2px 6px',
                          borderRadius: '4px',
                          background: prio.bg,
                          color: prio.color,
                          border: `1px solid ${prio.border}`,
                          textTransform: 'uppercase',
                          letterSpacing: '0.4px'
                        }}>
                          {task.priority}
                        </span>

                        {task.tags && (
                          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                            {task.tags.split(',').map((tag, idx) => (
                              <span
                                key={idx}
                                style={{
                                  fontSize: '10px',
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  background: 'var(--bg-tertiary)',
                                  color: 'var(--text-tertiary)',
                                  border: '1px solid var(--border-secondary)'
                                }}
                              >
                                #{tag.trim()}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Title */}
                      <div style={{
                        fontSize: '13px',
                        fontWeight: 700,
                        color: task.status === 'DONE' ? 'var(--text-muted)' : 'var(--text-primary)',
                        textDecoration: task.status === 'DONE' ? 'line-through' : 'none',
                        lineHeight: 1.35
                      }}>
                        {task.title}
                      </div>

                      {/* Description Preview */}
                      {task.description && (
                        <p style={{
                          margin: 0,
                          fontSize: '11.5px',
                          color: 'var(--text-tertiary)',
                          lineHeight: 1.35,
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden'
                        }}>
                          {task.description}
                        </p>
                      )}

                      {/* Card Footer: Assignee & Due Date & Comments */}
                      <div style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginTop: '4px',
                        paddingTop: '6px',
                        borderTop: '1px solid var(--border-secondary)',
                        fontSize: '11px'
                      }}>
                        {/* Assigned Officer */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                          {task.assigned_to_name ? (
                            <span
                              title={`Assigned to ${task.assigned_to_name} (${task.assigned_to_email})`}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '2px 6px',
                                borderRadius: '10px',
                                background: 'rgba(6, 182, 212, 0.12)',
                                color: '#06b6d4',
                                fontWeight: 600
                              }}
                            >
                              <span>👮</span>
                              <span>{task.assigned_to_name.split(' ')[0]}</span>
                            </span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>Unassigned</span>
                          )}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          {/* Comments Badge */}
                          {(task.comment_count || 0) > 0 && (
                            <span style={{ color: 'var(--text-tertiary)', display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                              💬 {task.comment_count}
                            </span>
                          )}

                          {/* Due Date */}
                          {task.due_date && (
                            <span
                              style={{
                                fontWeight: 600,
                                color: isOverdue ? '#ef4444' : isDueToday ? '#f59e0b' : 'var(--text-tertiary)',
                                background: isOverdue ? 'rgba(239, 68, 68, 0.1)' : 'transparent',
                                padding: isOverdue ? '1px 4px' : '0',
                                borderRadius: '4px'
                              }}
                              title={isOverdue ? 'Task is OVERDUE' : isDueToday ? 'Due today' : `Due on ${task.due_date}`}
                            >
                              📅 {task.due_date.slice(5)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {colTasks.length === 0 && (
                  <div style={{
                    padding: '24px 12px',
                    textAlign: 'center',
                    color: 'var(--text-muted)',
                    fontSize: '12px',
                    fontStyle: 'italic',
                    border: '1px dashed var(--border-secondary)',
                    borderRadius: '8px'
                  }}>
                    No tasks in {col.name}
                  </div>
                )}
              </div>

              {/* Inline Quick Add Card Button */}
              {inlineColumn === col.id ? (
                <div style={{ marginTop: '10px', background: 'var(--bg-secondary)', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-primary)' }}>
                  <textarea
                    autoFocus
                    className="form-input"
                    rows={2}
                    placeholder="Enter task title..."
                    value={inlineTitle}
                    onChange={e => setInlineTitle(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleInlineQuickAdd(col.id);
                      } else if (e.key === 'Escape') {
                        setInlineColumn(null);
                        setInlineTitle('');
                      }
                    }}
                    style={{ width: '100%', resize: 'none', marginBottom: '8px', fontSize: '12px' }}
                  />
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => handleInlineQuickAdd(col.id)}
                      style={{ fontSize: '11px' }}
                    >
                      Add Card
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={() => {
                        setInlineColumn(null);
                        setInlineTitle('');
                      }}
                      style={{ fontSize: '11px' }}
                    >
                      ✕ Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setInlineColumn(col.id);
                    setInlineTitle('');
                  }}
                  style={{
                    marginTop: '10px',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-tertiary)',
                    padding: '8px',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    fontSize: '12px',
                    textAlign: 'left',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    transition: 'background 0.12s ease'
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.background = 'var(--bg-card-hover)';
                    e.currentTarget.style.color = 'var(--text-primary)';
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.background = 'transparent';
                    e.currentTarget.style.color = 'var(--text-tertiary)';
                  }}
                >
                  <span style={{ fontSize: '14px' }}>+</span> Add a card
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* MODAL: New Task */}
      {showNewModal && (
        <div className="modal-overlay" onClick={() => setShowNewModal(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '540px' }}>
            <div className="modal-header">
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span>✨</span> Create New IT & Systems Task
              </h3>
              <button className="modal-close" onClick={() => setShowNewModal(false)}>✕</button>
            </div>

            <form onSubmit={handleCreateTask}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div className="form-group">
                  <label className="form-label">Task Title *</label>
                  <input
                    autoFocus
                    type="text"
                    className="form-input"
                    placeholder="e.g. Set up Nightly Database VACUUM Cron"
                    value={newTitle}
                    onChange={e => setNewTitle(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Description / Work Scope</label>
                  <textarea
                    className="form-input"
                    rows={3}
                    placeholder="Provide instructions, server hostnames, or troubleshooting context..."
                    value={newDesc}
                    onChange={e => setNewDesc(e.target.value)}
                  />
                </div>

                <div className="form-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="form-group">
                    <label className="form-label">Column / Status</label>
                    <select
                      className="form-select"
                      value={newStatus}
                      onChange={e => setNewStatus(e.target.value as ItTaskStatus)}
                    >
                      <option value="TODO">📋 To Do</option>
                      <option value="IN_PROGRESS">⚡ In Progress</option>
                      <option value="REVIEW">🔍 In Review</option>
                      <option value="DONE">✅ Done</option>
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label">Priority</label>
                    <select
                      className="form-select"
                      value={newPriority}
                      onChange={e => setNewPriority(e.target.value as ItTaskPriority)}
                    >
                      <option value="Urgent">🔴 Urgent</option>
                      <option value="High">🟠 High</option>
                      <option value="Medium">🔵 Medium</option>
                      <option value="Low">⚪ Low</option>
                    </select>
                  </div>
                </div>

                <div className="form-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div className="form-group">
                    <label className="form-label">Assign To IT Officer</label>
                    <select
                      className="form-select"
                      value={newAssignedId}
                      onChange={e => setNewAssignedId(e.target.value)}
                    >
                      <option value="">⚪ Unassigned</option>
                      {officers.map(off => (
                        <option key={off.id} value={String(off.id)}>
                          👮 {off.name} ({off.role === 'SUPER_ADMIN' ? 'Admin' : 'Officer'})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label">Due Date (US Time)</label>
                    <input
                      type="date"
                      className="form-input"
                      value={newDueDate}
                      onChange={e => setNewDueDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Tags / Categories (Comma separated)</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Infra, Backup, Security"
                    value={newTags}
                    onChange={e => setNewTags(e.target.value)}
                  />
                </div>
              </div>

              <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', padding: '14px 20px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowNewModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={creating}>
                  {creating ? 'Creating...' : 'Create Task Card'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Task Details, Discussion & Edit */}
      {selectedTask && (
        <div className="modal-overlay" onClick={() => setSelectedTask(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '680px' }}>
            <div className="modal-header" style={{ alignItems: 'flex-start' }}>
              <div style={{ flex: 1 }}>
                <input
                  type="text"
                  value={selectedTask.title}
                  onChange={e => handleUpdateTaskField('title', e.target.value)}
                  style={{
                    fontSize: '18px',
                    fontWeight: 800,
                    width: '100%',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-primary)',
                    outline: 'none',
                    padding: '2px 0'
                  }}
                  title="Click to edit task title"
                />
                <div style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '2px' }}>
                  In list <strong style={{ color: 'var(--text-secondary)' }}>{COLUMNS.find(c => c.id === selectedTask.status)?.name}</strong> · Created by {selectedTask.created_by_name || 'Admin'}
                </div>
              </div>
              <button className="modal-close" onClick={() => setSelectedTask(null)}>✕</button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              {/* Task Properties Grid */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: '12px',
                padding: '12px',
                background: 'var(--bg-tertiary)',
                borderRadius: '8px'
              }}>
                <div>
                  <span style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
                    Status Column
                  </span>
                  <select
                    className="form-select"
                    value={selectedTask.status}
                    onChange={e => handleUpdateTaskField('status', e.target.value as ItTaskStatus)}
                    style={{ marginTop: '4px', fontSize: '12px' }}
                  >
                    <option value="TODO">📋 To Do</option>
                    <option value="IN_PROGRESS">⚡ In Progress</option>
                    <option value="REVIEW">🔍 In Review</option>
                    <option value="DONE">✅ Done</option>
                  </select>
                </div>

                <div>
                  <span style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
                    Priority
                  </span>
                  <select
                    className="form-select"
                    value={selectedTask.priority}
                    onChange={e => handleUpdateTaskField('priority', e.target.value as ItTaskPriority)}
                    style={{ marginTop: '4px', fontSize: '12px' }}
                  >
                    <option value="Urgent">🔴 Urgent</option>
                    <option value="High">🟠 High</option>
                    <option value="Medium">🔵 Medium</option>
                    <option value="Low">⚪ Low</option>
                  </select>
                </div>

                <div>
                  <span style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
                    Assigned Officer
                  </span>
                  <select
                    className="form-select"
                    value={selectedTask.assigned_to_id ? String(selectedTask.assigned_to_id) : ''}
                    onChange={e => {
                      const val = e.target.value ? Number(e.target.value) : null;
                      const matchedOfficer = officers.find(o => o.id === val);
                      handleUpdateTaskField('assigned_to_id', val);
                      if (matchedOfficer) {
                        handleUpdateTaskField('assigned_to_name', matchedOfficer.name);
                        handleUpdateTaskField('assigned_to_email', matchedOfficer.email);
                      } else {
                        handleUpdateTaskField('assigned_to_name', null);
                        handleUpdateTaskField('assigned_to_email', null);
                      }
                    }}
                    style={{ marginTop: '4px', fontSize: '12px' }}
                  >
                    <option value="">⚪ Unassigned</option>
                    {officers.map(off => (
                      <option key={off.id} value={String(off.id)}>
                        👮 {off.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <span style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>
                    Due Date
                  </span>
                  <input
                    type="date"
                    className="form-input"
                    value={selectedTask.due_date || ''}
                    onChange={e => handleUpdateTaskField('due_date', e.target.value || null)}
                    style={{ marginTop: '4px', fontSize: '12px' }}
                  />
                </div>
              </div>

              {/* Tags Editor */}
              <div>
                <label className="form-label" style={{ fontSize: '12px' }}>Tags (Comma separated)</label>
                <input
                  type="text"
                  className="form-input"
                  value={selectedTask.tags || ''}
                  onChange={e => handleUpdateTaskField('tags', e.target.value)}
                  placeholder="e.g. Infra, Automation, Security"
                  style={{ fontSize: '12px' }}
                />
              </div>

              {/* Description */}
              <div>
                <label className="form-label" style={{ fontSize: '12px' }}>Description</label>
                <textarea
                  className="form-input"
                  rows={4}
                  value={selectedTask.description || ''}
                  onChange={e => handleUpdateTaskField('description', e.target.value)}
                  placeholder="Add detailed task scope, commands, or execution notes..."
                  style={{ fontSize: '13px' }}
                />
              </div>

              {/* Comments & Discussion Activity */}
              <div>
                <h4 style={{ fontSize: '14px', fontWeight: 700, margin: '0 0 10px 0', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span>💬</span> Officer Discussion & Activity ({comments.length})
                </h4>

                {/* Add Comment Box */}
                <form onSubmit={handleAddComment} style={{ marginBottom: '14px' }}>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="Write a comment or status note..."
                      value={newComment}
                      onChange={e => setNewComment(e.target.value)}
                      style={{ fontSize: '12px' }}
                    />
                    <button
                      type="submit"
                      className="btn btn-primary btn-sm"
                      disabled={submittingComment || !newComment.trim()}
                    >
                      {submittingComment ? 'Sending...' : 'Post'}
                    </button>
                  </div>
                </form>

                {/* Comments List */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '180px', overflowY: 'auto' }}>
                  {comments.map(c => (
                    <div
                      key={c.id}
                      style={{
                        background: 'var(--bg-tertiary)',
                        borderRadius: '8px',
                        padding: '8px 12px',
                        fontSize: '12px'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
                        <strong style={{ color: 'var(--text-primary)' }}>👮 {c.user_name}</strong>
                        <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{c.created_at}</span>
                      </div>
                      <div style={{ color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                        {c.comment}
                      </div>
                    </div>
                  ))}

                  {comments.length === 0 && (
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      No comments yet. Start the discussion with other IT officers.
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 20px' }}>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={handleDeleteTask}
                style={{ fontSize: '11px', background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.3)' }}
              >
                🗑️ Delete Task
              </button>

              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setSelectedTask(null)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
