'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import { SortableTh } from '@/components/SortableTh';
import { useTableSort } from '@/lib/tableSort';

export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'REVIEW' | 'DONE';
export type TaskPriority = 'Low' | 'Medium' | 'High' | 'Urgent';
export type BoardViewMode = 'board' | 'list' | 'priority' | 'assignee';

export type PlanningTaskItem = {
  id: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  assigned_to_id: number | null;
  assigned_to_name?: string | null;
  assigned_to_email?: string | null;
  created_by_id: number;
  created_by_name?: string | null;
  due_date: string | null;
  position: number;
  tags: string | null;
  department: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  comment_count?: number;
};

export type StaffMember = {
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

const STATUS_COLUMNS: { id: TaskStatus; name: string; icon: string; color: string; bgAccent: string }[] = [
  { id: 'TODO', name: 'To Do', icon: '📋', color: '#6366f1', bgAccent: 'rgba(99, 102, 241, 0.12)' },
  { id: 'IN_PROGRESS', name: 'In Progress', icon: '⚡', color: '#f59e0b', bgAccent: 'rgba(245, 158, 11, 0.12)' },
  { id: 'REVIEW', name: 'In Review', icon: '🔍', color: '#8b5cf6', bgAccent: 'rgba(139, 92, 246, 0.12)' },
  { id: 'DONE', name: 'Done', icon: '✅', color: '#10b981', bgAccent: 'rgba(16, 185, 129, 0.12)' },
];

const PRIORITY_COLUMNS: { id: TaskPriority; name: string; icon: string; color: string; bgAccent: string }[] = [
  { id: 'Urgent', name: 'Urgent', icon: '🚨', color: '#ef4444', bgAccent: 'rgba(239, 68, 68, 0.12)' },
  { id: 'High', name: 'High Priority', icon: '🔥', color: '#f97316', bgAccent: 'rgba(249, 115, 22, 0.12)' },
  { id: 'Medium', name: 'Medium Priority', icon: '🔷', color: '#3b82f6', bgAccent: 'rgba(59, 130, 246, 0.12)' },
  { id: 'Low', name: 'Low Priority', icon: '🟢', color: '#64748b', bgAccent: 'rgba(100, 116, 139, 0.12)' },
];

const PRIORITY_CONFIG: Record<TaskPriority, { color: string; bg: string; border: string }> = {
  Urgent: { color: '#ef4444', bg: 'rgba(239, 68, 68, 0.15)', border: 'rgba(239, 68, 68, 0.35)' },
  High: { color: '#f97316', bg: 'rgba(249, 115, 22, 0.15)', border: 'rgba(249, 115, 22, 0.35)' },
  Medium: { color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)', border: 'rgba(59, 130, 246, 0.35)' },
  Low: { color: '#64748b', bg: 'rgba(100, 116, 139, 0.15)', border: 'rgba(100, 116, 139, 0.35)' },
};

interface PlanningBoardProps {
  initialDepartment?: string;
  standalone?: boolean;
}

export default function PlanningBoard({ initialDepartment, standalone = true }: PlanningBoardProps) {
  const { user } = useAuth();
  const { currentDepartment, activeDepartment } = useDepartment();

  const deptCode = initialDepartment || activeDepartment || user?.department || 'PRESERVATION';

  const [tasks, setTasks] = useState<PlanningTaskItem[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // View Mode: board | list | priority | assignee
  const [viewMode, setViewMode] = useState<BoardViewMode>('board');

  // Filters
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals & Active State
  const [selectedTask, setSelectedTask] = useState<PlanningTaskItem | null>(null);
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  // New Task Modal
  const [showNewModal, setShowNewModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newStatus, setNewStatus] = useState<TaskStatus>('TODO');
  const [newPriority, setNewPriority] = useState<TaskPriority>('Medium');
  const [newAssignedId, setNewAssignedId] = useState<string>('');
  const [newDueDate, setNewDueDate] = useState('');
  const [newTags, setNewTags] = useState('');
  const [creating, setCreating] = useState(false);

  // Inline Quick Add per Column
  const [inlineColumn, setInlineColumn] = useState<TaskStatus | null>(null);
  const [inlineTitle, setInlineTitle] = useState('');

  // Drag and drop state
  const [draggedTaskId, setDraggedTaskId] = useState<number | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<TaskStatus | null>(null);

  // Can Delete Task Logic:
  // "For the department other than It & Systems, the tasks can be Deleted only by HOD and Manager."
  const isPrivilegedManager = useMemo(() => {
    if (!user) return false;
    return ['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER'].includes(user.role);
  }, [user]);

  const canDeleteTask = useCallback((task: PlanningTaskItem) => {
    if (!user) return false;
    if (task.department === 'IT_SYSTEMS') {
      return user.role === 'SUPER_ADMIN' || user.department === 'IT_SYSTEMS' || user.department === 'ALL';
    }
    // For non-IT departments (Preservation, RD, Commercial): HOD and Manager only (+ Super Admin)
    return isPrivilegedManager;
  }, [user, isPrivilegedManager]);

  // Fetch Tasks for the active department
  const fetchTasks = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const res = await fetch(`/api/planning/tasks?department=${encodeURIComponent(deptCode)}`);
      if (res.ok) {
        const data = await res.json();
        setTasks(data.tasks || []);
        setStaff(data.staff || []);
      } else {
        const err = await res.json();
        setError(err.error || 'Failed to load planning tasks');
      }
    } catch {
      setError('Network error fetching planning tasks');
    } finally {
      setLoading(false);
    }
  }, [deptCode]);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  // Fetch comments when task selected
  const fetchComments = async (taskId: number) => {
    try {
      const res = await fetch(`/api/planning/tasks/${taskId}/comments`);
      if (res.ok) {
        const data = await res.json();
        setComments(data.comments || []);
      }
    } catch {
      // ignore
    }
  };

  const handleOpenTask = (task: PlanningTaskItem) => {
    setSelectedTask(task);
    setNewComment('');
    fetchComments(task.id);
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTask || !newComment.trim()) return;

    setSubmittingComment(true);
    try {
      const res = await fetch(`/api/planning/tasks/${selectedTask.id}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ comment: newComment.trim() }),
      });
      if (res.ok) {
        const data = await res.json();
        setComments(data.comments || []);
        setNewComment('');
        setTasks(prev => prev.map(t => t.id === selectedTask.id ? { ...t, comment_count: (t.comment_count || 0) + 1 } : t));
        if (selectedTask) {
          setSelectedTask(prev => prev ? { ...prev, comment_count: (prev.comment_count || 0) + 1 } : null);
        }
      }
    } finally {
      setSubmittingComment(false);
    }
  };

  // Create Task via Modal
  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    setCreating(true);
    try {
      const res = await fetch('/api/planning/tasks', {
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
          department: deptCode,
        }),
      });

      if (res.ok) {
        setShowNewModal(false);
        setNewTitle('');
        setNewDesc('');
        setNewStatus('TODO');
        setNewPriority('Medium');
        setNewAssignedId('');
        setNewDueDate('');
        setNewTags('');
        fetchTasks();
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to create task');
      }
    } finally {
      setCreating(false);
    }
  };

  // Quick Inline Add Card
  const handleInlineAdd = async (status: TaskStatus) => {
    if (!inlineTitle.trim()) {
      setInlineColumn(null);
      return;
    }

    try {
      const res = await fetch('/api/planning/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: inlineTitle.trim(),
          status,
          priority: 'Medium',
          department: deptCode,
        }),
      });

      if (res.ok) {
        setInlineTitle('');
        setInlineColumn(null);
        fetchTasks();
      }
    } catch {
      // ignore
    }
  };

  // Update Task Live Field
  const handleUpdateTaskField = async (fields: Partial<PlanningTaskItem>) => {
    if (!selectedTask) return;

    // Optimistic update
    const updated = { ...selectedTask, ...fields };
    setSelectedTask(updated);
    setTasks(prev => prev.map(t => t.id === selectedTask.id ? updated : t));

    try {
      await fetch(`/api/planning/tasks/${selectedTask.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fields),
      });
      fetchTasks();
    } catch {
      // ignore
    }
  };

  // Delete Task
  const handleDeleteTask = async (taskId: number) => {
    if (!confirm('Are you sure you want to permanently delete this task?')) return;

    try {
      const res = await fetch(`/api/planning/tasks/${taskId}`, { method: 'DELETE' });
      if (res.ok) {
        setSelectedTask(null);
        setTasks(prev => prev.filter(t => t.id !== taskId));
      } else {
        const err = await res.json();
        alert(err.error || 'Failed to delete task');
      }
    } catch {
      alert('Network error deleting task');
    }
  };

  // Drag and Drop Handling
  const handleDragStart = (e: React.DragEvent, id: number) => {
    e.dataTransfer.setData('text/plain', String(id));
    setDraggedTaskId(id);
  };

  const handleDragOver = (e: React.DragEvent, status: TaskStatus) => {
    e.preventDefault();
    setDragOverColumn(status);
  };

  const handleDragLeave = () => {
    setDragOverColumn(null);
  };

  const handleDrop = async (e: React.DragEvent, newStatus: TaskStatus) => {
    e.preventDefault();
    setDragOverColumn(null);
    const taskIdStr = e.dataTransfer.getData('text/plain');
    const taskId = Number(taskIdStr) || draggedTaskId;
    if (!taskId) return;

    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    if (task.status === newStatus) return;

    // Optimistic UI update
    setTasks(prev =>
      prev.map(t => (t.id === taskId ? { ...t, status: newStatus, completed_at: newStatus === 'DONE' ? new Date().toISOString() : null } : t))
    );

    try {
      await fetch('/api/planning/tasks/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId, status: newStatus, position: 0 }),
      });
      fetchTasks();
    } catch {
      fetchTasks();
    } finally {
      setDraggedTaskId(null);
    }
  };

  // Filtered Tasks
  const filteredTasks = useMemo(() => {
    return tasks.filter(t => {
      // Assignee filter
      if (assigneeFilter === 'unassigned' && t.assigned_to_id !== null) return false;
      if (assigneeFilter === 'me' && t.assigned_to_id !== user?.id) return false;
      if (assigneeFilter !== 'all' && assigneeFilter !== 'unassigned' && assigneeFilter !== 'me') {
        if (String(t.assigned_to_id) !== assigneeFilter) return false;
      }

      // Priority filter
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;

      // Status filter (mainly for list view)
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;

      // Search query
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase().trim();
        const inTitle = t.title.toLowerCase().includes(query);
        const inDesc = t.description ? t.description.toLowerCase().includes(query) : false;
        const inTags = t.tags ? t.tags.toLowerCase().includes(query) : false;
        const inAssignee = t.assigned_to_name ? t.assigned_to_name.toLowerCase().includes(query) : false;
        if (!inTitle && !inDesc && !inTags && !inAssignee) return false;
      }

      return true;
    });
  }, [tasks, assigneeFilter, priorityFilter, statusFilter, searchQuery, user?.id]);

  const STATUS_RANK: Record<TaskStatus, number> = { TODO: 1, IN_PROGRESS: 2, REVIEW: 3, DONE: 4 };
  const listSort = useTableSort(filteredTasks, {
    extractors: {
      title: (t) => t.title,
      status: (t) => STATUS_RANK[t.status] ?? 99,
      priority: (t) => t.priority,
      assigned_to_name: (t) => t.assigned_to_name || '',
      due_date: (t) => t.due_date,
      tags: (t) => t.tags || '',
      comment_count: (t) => t.comment_count ?? 0,
    },
  });

  // Metrics
  const metrics = useMemo(() => {
    const total = tasks.length;
    const done = tasks.filter(t => t.status === 'DONE').length;
    const inProgress = tasks.filter(t => t.status === 'IN_PROGRESS').length;
    const review = tasks.filter(t => t.status === 'REVIEW').length;
    const todo = tasks.filter(t => t.status === 'TODO').length;
    const percent = total > 0 ? Math.round((done / total) * 100) : 0;
    return { total, done, inProgress, review, todo, percent };
  }, [tasks]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Top Header & View Controls */}
      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '16px',
        padding: '18px 20px',
        background: 'var(--bg-card)',
        borderRadius: '12px',
        border: '1px solid var(--border-secondary)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{
            width: '42px',
            height: '42px',
            borderRadius: '10px',
            background: 'rgba(6, 182, 212, 0.15)',
            border: '1px solid rgba(6, 182, 212, 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '22px'
          }}>
            📌
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h2 style={{ fontSize: '18px', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                {currentDepartment?.name || deptCode} Planning
              </h2>
              <span style={{
                fontSize: '11px',
                fontWeight: 700,
                color: '#06b6d4',
                background: 'rgba(6, 182, 212, 0.12)',
                padding: '2px 8px',
                borderRadius: '6px',
                border: '1px solid rgba(6, 182, 212, 0.25)'
              }}>
                Department Restricted
              </span>
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', marginTop: '2px' }}>
              {deptCode === 'IT_SYSTEMS'
                ? 'Engineering sprint tasks & internal IT infra operations'
                : `Operational planning, crew tasks & milestones for ${currentDepartment?.short_name || deptCode}`}
            </div>
          </div>
        </div>

        {/* View Mode Switcher + Action Button */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          {/* View Option Toggle */}
          <div style={{
            display: 'flex',
            background: 'var(--bg-primary)',
            borderRadius: '8px',
            padding: '3px',
            border: '1px solid var(--border-secondary)'
          }}>
            <button
              type="button"
              onClick={() => setViewMode('board')}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                border: 'none',
                background: viewMode === 'board' ? 'var(--accent-primary, #6366f1)' : 'transparent',
                color: viewMode === 'board' ? '#ffffff' : 'var(--text-secondary)',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.15s ease'
              }}
              title="Kanban Board View"
            >
              <span>📋</span> Board
            </button>

            <button
              type="button"
              onClick={() => setViewMode('list')}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                border: 'none',
                background: viewMode === 'list' ? 'var(--accent-primary, #6366f1)' : 'transparent',
                color: viewMode === 'list' ? '#ffffff' : 'var(--text-secondary)',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.15s ease'
              }}
              title="Table / List View"
            >
              <span>📑</span> List
            </button>

            <button
              type="button"
              onClick={() => setViewMode('priority')}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                border: 'none',
                background: viewMode === 'priority' ? 'var(--accent-primary, #6366f1)' : 'transparent',
                color: viewMode === 'priority' ? '#ffffff' : 'var(--text-secondary)',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.15s ease'
              }}
              title="Priority Matrix View"
            >
              <span>⚡</span> Priority
            </button>

            <button
              type="button"
              onClick={() => setViewMode('assignee')}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                border: 'none',
                background: viewMode === 'assignee' ? 'var(--accent-primary, #6366f1)' : 'transparent',
                color: viewMode === 'assignee' ? '#ffffff' : 'var(--text-secondary)',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.15s ease'
              }}
              title="Group by Assignee"
            >
              <span>👥</span> Assignee
            </button>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowNewModal(true)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              fontSize: '13px',
              fontWeight: 700,
              borderRadius: '8px',
            }}
          >
            <span>+</span> New Task
          </button>
        </div>
      </div>

      {/* Filter Bar & Progress Strip */}
      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '14px',
        padding: '12px 18px',
        background: 'var(--bg-card)',
        borderRadius: '10px',
        border: '1px solid var(--border-secondary)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {/* Search */}
          <div style={{ position: 'relative' }}>
            <input
              type="text"
              placeholder="Search tasks, tags, assignee..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-secondary)',
                borderRadius: '6px',
                padding: '6px 10px 6px 30px',
                fontSize: '12px',
                color: 'var(--text-primary)',
                minWidth: '220px',
                outline: 'none',
              }}
            />
            <span style={{ position: 'absolute', left: '9px', top: '7px', fontSize: '13px', color: 'var(--text-tertiary)' }}>
              🔍
            </span>
          </div>

          {/* Filter Assignee */}
          <select
            value={assigneeFilter}
            onChange={e => setAssigneeFilter(e.target.value)}
            style={{
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-secondary)',
              borderRadius: '6px',
              padding: '6px 10px',
              fontSize: '12px',
              color: 'var(--text-primary)',
              outline: 'none',
            }}
          >
            <option value="all">All Assignees</option>
            <option value="me">Assigned to Me</option>
            <option value="unassigned">Unassigned</option>
            {staff.map(s => (
              <option key={s.id} value={String(s.id)}>
                {s.name} ({s.role})
              </option>
            ))}
          </select>

          {/* Filter Priority */}
          <select
            value={priorityFilter}
            onChange={e => setPriorityFilter(e.target.value)}
            style={{
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-secondary)',
              borderRadius: '6px',
              padding: '6px 10px',
              fontSize: '12px',
              color: 'var(--text-primary)',
              outline: 'none',
            }}
          >
            <option value="all">All Priorities</option>
            <option value="Urgent">🚨 Urgent</option>
            <option value="High">🔥 High</option>
            <option value="Medium">🔷 Medium</option>
            <option value="Low">🟢 Low</option>
          </select>

          {/* Status Filter (List view) */}
          {viewMode === 'list' && (
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              style={{
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-secondary)',
                borderRadius: '6px',
                padding: '6px 10px',
                fontSize: '12px',
                color: 'var(--text-primary)',
                outline: 'none',
              }}
            >
              <option value="all">All Statuses</option>
              <option value="TODO">📋 To Do</option>
              <option value="IN_PROGRESS">⚡ In Progress</option>
              <option value="REVIEW">🔍 In Review</option>
              <option value="DONE">✅ Done</option>
            </select>
          )}

          {(searchQuery || assigneeFilter !== 'all' || priorityFilter !== 'all' || statusFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setAssigneeFilter('all');
                setPriorityFilter('all');
                setStatusFilter('all');
              }}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-tertiary)',
                fontSize: '11px',
                cursor: 'pointer',
                textDecoration: 'underline',
              }}
            >
              Clear filters
            </button>
          )}
        </div>

        {/* Progress Summary */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
            <strong>{metrics.done}</strong> / {metrics.total} completed ({metrics.percent}%)
          </div>
          <div style={{
            width: '120px',
            height: '7px',
            background: 'var(--bg-primary)',
            borderRadius: '4px',
            overflow: 'hidden',
            border: '1px solid var(--border-secondary)'
          }}>
            <div style={{
              width: `${metrics.percent}%`,
              height: '100%',
              background: 'linear-gradient(90deg, #6366f1, #10b981)',
              borderRadius: '4px',
              transition: 'width 0.3s ease'
            }} />
          </div>
        </div>
      </div>

      {/* Main Board View: 4 Columns */}
      {viewMode === 'board' && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(280px, 1fr))',
          gap: '16px',
          alignItems: 'start',
          overflowX: 'auto',
          paddingBottom: '16px',
        }}>
          {STATUS_COLUMNS.map(col => {
            const colTasks = filteredTasks.filter(t => t.status === col.id);
            const isDragOver = dragOverColumn === col.id;

            return (
              <div
                key={col.id}
                onDragOver={e => handleDragOver(e, col.id)}
                onDragLeave={handleDragLeave}
                onDrop={e => handleDrop(e, col.id)}
                style={{
                  background: isDragOver ? 'rgba(99, 102, 241, 0.08)' : 'var(--bg-card)',
                  borderRadius: '12px',
                  border: isDragOver ? `2px dashed ${col.color}` : '1px solid var(--border-secondary)',
                  display: 'flex',
                  flexDirection: 'column',
                  maxHeight: 'calc(100vh - 270px)',
                  transition: 'all 0.15s ease',
                }}
              >
                {/* Column Header */}
                <div style={{
                  padding: '14px 16px',
                  borderBottom: '1px solid var(--border-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  background: col.bgAccent,
                  borderRadius: '12px 12px 0 0',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '16px' }}>{col.icon}</span>
                    <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text-primary)' }}>
                      {col.name}
                    </span>
                  </div>
                  <span style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '12px',
                    background: 'var(--bg-card)',
                    color: col.color,
                    border: '1px solid var(--border-secondary)'
                  }}>
                    {colTasks.length}
                  </span>
                </div>

                {/* Cards Container */}
                <div style={{
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  overflowY: 'auto',
                  flex: 1,
                  minHeight: '140px',
                }}>
                  {colTasks.length === 0 ? (
                    <div style={{
                      textAlign: 'center',
                      padding: '30px 10px',
                      color: 'var(--text-tertiary)',
                      fontSize: '12px',
                      fontStyle: 'italic',
                    }}>
                      No tasks in this stage
                    </div>
                  ) : (
                    colTasks.map(task => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        onDragStart={handleDragStart}
                        onClick={() => handleOpenTask(task)}
                      />
                    ))
                  )}

                  {/* Inline Quick Add */}
                  {inlineColumn === col.id ? (
                    <div style={{
                      background: 'var(--bg-primary)',
                      borderRadius: '8px',
                      padding: '10px',
                      border: '1px solid var(--border-secondary)',
                    }}>
                      <input
                        type="text"
                        autoFocus
                        placeholder="Task title..."
                        value={inlineTitle}
                        onChange={e => setInlineTitle(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') handleInlineAdd(col.id);
                          if (e.key === 'Escape') setInlineColumn(null);
                        }}
                        style={{
                          width: '100%',
                          background: 'transparent',
                          border: 'none',
                          outline: 'none',
                          color: 'var(--text-primary)',
                          fontSize: '13px',
                          marginBottom: '8px',
                        }}
                      />
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setInlineColumn(null)}
                          style={{ padding: '4px 8px', fontSize: '11px' }}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleInlineAdd(col.id)}
                          style={{ padding: '4px 10px', fontSize: '11px' }}
                        >
                          Add Card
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
                        padding: '8px 10px',
                        borderRadius: '6px',
                        border: '1px dashed var(--border-secondary)',
                        background: 'transparent',
                        color: 'var(--text-tertiary)',
                        fontSize: '12px',
                        cursor: 'pointer',
                        textAlign: 'left',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        marginTop: '4px',
                        transition: 'all 0.15s ease',
                      }}
                      onMouseEnter={e => {
                        e.currentTarget.style.borderColor = col.color;
                        e.currentTarget.style.color = col.color;
                      }}
                      onMouseLeave={e => {
                        e.currentTarget.style.borderColor = 'var(--border-secondary)';
                        e.currentTarget.style.color = 'var(--text-tertiary)';
                      }}
                    >
                      <span>+</span> Add a card
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* List / Table View */}
      {viewMode === 'list' && (
        <div style={{
          background: 'var(--bg-card)',
          borderRadius: '12px',
          border: '1px solid var(--border-secondary)',
          overflow: 'hidden',
        }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr style={{ background: 'var(--bg-primary)', borderBottom: '1px solid var(--border-secondary)', textAlign: 'left' }}>
                <SortableTh label="Task Title" columnKey="title" sortKey={listSort.sortKey} sortDirection={listSort.sortDirection} onSort={listSort.handleSort} style={{ padding: '12px 16px', color: 'var(--text-secondary)', fontWeight: 600 }} />
                <SortableTh label="Status" columnKey="status" sortKey={listSort.sortKey} sortDirection={listSort.sortDirection} onSort={listSort.handleSort} style={{ padding: '12px 16px', color: 'var(--text-secondary)', fontWeight: 600, width: '130px' }} />
                <SortableTh label="Priority" columnKey="priority" sortKey={listSort.sortKey} sortDirection={listSort.sortDirection} onSort={listSort.handleSort} style={{ padding: '12px 16px', color: 'var(--text-secondary)', fontWeight: 600, width: '120px' }} />
                <SortableTh label="Assignee" columnKey="assigned_to_name" sortKey={listSort.sortKey} sortDirection={listSort.sortDirection} onSort={listSort.handleSort} style={{ padding: '12px 16px', color: 'var(--text-secondary)', fontWeight: 600, width: '180px' }} />
                <SortableTh label="Due Date" columnKey="due_date" sortKey={listSort.sortKey} sortDirection={listSort.sortDirection} onSort={listSort.handleSort} style={{ padding: '12px 16px', color: 'var(--text-secondary)', fontWeight: 600, width: '130px' }} />
                <SortableTh label="Tags" columnKey="tags" sortKey={listSort.sortKey} sortDirection={listSort.sortDirection} onSort={listSort.handleSort} style={{ padding: '12px 16px', color: 'var(--text-secondary)', fontWeight: 600 }} />
                <SortableTh label="Comments" columnKey="comment_count" align="center" sortKey={listSort.sortKey} sortDirection={listSort.sortDirection} onSort={listSort.handleSort} style={{ padding: '12px 16px', color: 'var(--text-secondary)', fontWeight: 600, width: '80px', textAlign: 'center' }} />
              </tr>
            </thead>
            <tbody>
              {listSort.sortedItems.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: '40px', textAlign: 'center', color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
                    No planning tasks found matching filters.
                  </td>
                </tr>
              ) : (
                listSort.sortedItems.map(task => {
                  const priConfig = PRIORITY_CONFIG[task.priority];
                  const col = STATUS_COLUMNS.find(c => c.id === task.status);

                  return (
                    <tr
                      key={task.id}
                      onClick={() => handleOpenTask(task)}
                      style={{
                        borderBottom: '1px solid var(--border-secondary)',
                        cursor: 'pointer',
                        transition: 'background 0.15s ease',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-tertiary, rgba(255,255,255,0.03))'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
                    >
                      <td style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span>{col?.icon}</span>
                          <span>{task.title}</span>
                        </div>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <span style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          padding: '3px 8px',
                          borderRadius: '6px',
                          background: col?.bgAccent,
                          color: col?.color,
                          border: `1px solid ${col?.color}40`,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}>
                          {col?.name}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <span style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: '4px',
                          background: priConfig.bg,
                          color: priConfig.color,
                          border: `1px solid ${priConfig.border}`,
                        }}>
                          {task.priority}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>
                        {task.assigned_to_name ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <div style={{
                              width: '22px',
                              height: '22px',
                              borderRadius: '50%',
                              background: '#6366f1',
                              color: '#fff',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '10px',
                              fontWeight: 700
                            }}>
                              {task.assigned_to_name.charAt(0)}
                            </div>
                            <span>{task.assigned_to_name}</span>
                          </div>
                        ) : (
                          <span style={{ color: 'var(--text-tertiary)', fontStyle: 'italic', fontSize: '12px' }}>
                            Unassigned
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '12px 16px', color: 'var(--text-secondary)', fontSize: '12px' }}>
                        {task.due_date ? `📅 ${task.due_date}` : '—'}
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        {task.tags ? (
                          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                            {task.tags.split(',').map((tag, i) => (
                              <span
                                key={i}
                                style={{
                                  fontSize: '10px',
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  background: 'var(--bg-primary)',
                                  border: '1px solid var(--border-secondary)',
                                  color: 'var(--text-tertiary)',
                                }}
                              >
                                #{tag.trim()}
                              </span>
                            ))}
                          </div>
                        ) : '—'}
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'center', color: 'var(--text-tertiary)', fontSize: '12px' }}>
                        {task.comment_count && task.comment_count > 0 ? (
                          <span>💬 {task.comment_count}</span>
                        ) : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Priority Matrix View */}
      {viewMode === 'priority' && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(280px, 1fr))',
          gap: '16px',
          alignItems: 'start',
          overflowX: 'auto',
          paddingBottom: '16px',
        }}>
          {PRIORITY_COLUMNS.map(pri => {
            const priTasks = filteredTasks.filter(t => t.priority === pri.id);

            return (
              <div
                key={pri.id}
                style={{
                  background: 'var(--bg-card)',
                  borderRadius: '12px',
                  border: '1px solid var(--border-secondary)',
                  display: 'flex',
                  flexDirection: 'column',
                  maxHeight: 'calc(100vh - 270px)',
                }}
              >
                <div style={{
                  padding: '14px 16px',
                  borderBottom: '1px solid var(--border-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  background: pri.bgAccent,
                  borderRadius: '12px 12px 0 0',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '16px' }}>{pri.icon}</span>
                    <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text-primary)' }}>
                      {pri.name}
                    </span>
                  </div>
                  <span style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '12px',
                    background: 'var(--bg-card)',
                    color: pri.color,
                    border: '1px solid var(--border-secondary)'
                  }}>
                    {priTasks.length}
                  </span>
                </div>

                <div style={{
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  overflowY: 'auto',
                  flex: 1,
                  minHeight: '140px',
                }}>
                  {priTasks.length === 0 ? (
                    <div style={{
                      textAlign: 'center',
                      padding: '30px 10px',
                      color: 'var(--text-tertiary)',
                      fontSize: '12px',
                      fontStyle: 'italic',
                    }}>
                      No {pri.name} tasks
                    </div>
                  ) : (
                    priTasks.map(task => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        onDragStart={handleDragStart}
                        onClick={() => handleOpenTask(task)}
                      />
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Assignee Group View */}
      {viewMode === 'assignee' && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
          gap: '16px',
          alignItems: 'start',
          paddingBottom: '16px',
        }}>
          {/* Unassigned column */}
          <div style={{
            background: 'var(--bg-card)',
            borderRadius: '12px',
            border: '1px solid var(--border-secondary)',
            display: 'flex',
            flexDirection: 'column',
            maxHeight: 'calc(100vh - 270px)',
          }}>
            <div style={{
              padding: '14px 16px',
              borderBottom: '1px solid var(--border-secondary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: 'rgba(100, 116, 139, 0.12)',
              borderRadius: '12px 12px 0 0',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span>👤</span>
                <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text-primary)' }}>
                  Unassigned
                </span>
              </div>
              <span style={{
                fontSize: '11px',
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: '12px',
                background: 'var(--bg-card)',
                color: 'var(--text-secondary)'
              }}>
                {filteredTasks.filter(t => !t.assigned_to_id).length}
              </span>
            </div>

            <div style={{
              padding: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              overflowY: 'auto',
              flex: 1,
              minHeight: '140px',
            }}>
              {filteredTasks.filter(t => !t.assigned_to_id).length === 0 ? (
                <div style={{ textAlign: 'center', padding: '30px 10px', color: 'var(--text-tertiary)', fontSize: '12px', fontStyle: 'italic' }}>
                  No unassigned tasks
                </div>
              ) : (
                filteredTasks.filter(t => !t.assigned_to_id).map(task => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    onDragStart={handleDragStart}
                    onClick={() => handleOpenTask(task)}
                  />
                ))
              )}
            </div>
          </div>

          {/* Columns for each staff member */}
          {staff.map(person => {
            const personTasks = filteredTasks.filter(t => t.assigned_to_id === person.id);

            return (
              <div
                key={person.id}
                style={{
                  background: 'var(--bg-card)',
                  borderRadius: '12px',
                  border: '1px solid var(--border-secondary)',
                  display: 'flex',
                  flexDirection: 'column',
                  maxHeight: 'calc(100vh - 270px)',
                }}
              >
                <div style={{
                  padding: '14px 16px',
                  borderBottom: '1px solid var(--border-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  background: 'rgba(99, 102, 241, 0.08)',
                  borderRadius: '12px 12px 0 0',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '50%',
                      background: '#6366f1',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '11px',
                      fontWeight: 700
                    }}>
                      {person.name.charAt(0)}
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text-primary)' }}>
                        {person.name}
                      </div>
                      <div style={{ fontSize: '10px', color: 'var(--text-tertiary)' }}>
                        {person.role}
                      </div>
                    </div>
                  </div>
                  <span style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '12px',
                    background: 'var(--bg-card)',
                    color: '#6366f1'
                  }}>
                    {personTasks.length}
                  </span>
                </div>

                <div style={{
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  overflowY: 'auto',
                  flex: 1,
                  minHeight: '140px',
                }}>
                  {personTasks.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '30px 10px', color: 'var(--text-tertiary)', fontSize: '12px', fontStyle: 'italic' }}>
                      No tasks assigned
                    </div>
                  ) : (
                    personTasks.map(task => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        onDragStart={handleDragStart}
                        onClick={() => handleOpenTask(task)}
                      />
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TASK DETAIL & COMMENTS MODAL */}
      {/* ========================================================================= */}
      {selectedTask && (
        <div
          className="modal-overlay"
          onClick={() => setSelectedTask(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '20px',
          }}
        >
          <div
            className="modal"
            onClick={e => e.stopPropagation()}
            style={{
              background: 'var(--bg-card)',
              borderRadius: '14px',
              border: '1px solid var(--border-secondary)',
              width: '100%',
              maxWidth: '680px',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 20px 40px rgba(0,0,0,0.4)',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {/* Modal Header */}
            <div style={{
              padding: '18px 24px',
              borderBottom: '1px solid var(--border-secondary)',
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: '16px',
            }}>
              <div style={{ flex: 1 }}>
                <input
                  type="text"
                  value={selectedTask.title}
                  onChange={e => handleUpdateTaskField({ title: e.target.value })}
                  style={{
                    width: '100%',
                    fontSize: '18px',
                    fontWeight: 700,
                    color: 'var(--text-primary)',
                    background: 'transparent',
                    border: '1px solid transparent',
                    borderRadius: '6px',
                    padding: '4px 6px',
                    outline: 'none',
                  }}
                  onFocus={e => { e.currentTarget.style.borderColor = 'var(--accent-primary)'; }}
                  onBlur={e => { e.currentTarget.style.borderColor = 'transparent'; }}
                />
                <div style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '4px', paddingLeft: '6px' }}>
                  in department <strong style={{ color: 'var(--text-secondary)' }}>{selectedTask.department}</strong> • created by {selectedTask.created_by_name || 'System'}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => setSelectedTask(null)}
                style={{ fontSize: '16px', padding: '6px' }}
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {/* Properties Grid */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                gap: '14px',
                padding: '16px',
                background: 'var(--bg-primary)',
                borderRadius: '10px',
                border: '1px solid var(--border-secondary)',
              }}>
                {/* Column / Status */}
                <div>
                  <label style={{ fontSize: '11px', color: 'var(--text-tertiary)', textTransform: 'uppercase', fontWeight: 600, display: 'block', marginBottom: '6px' }}>
                    Status
                  </label>
                  <select
                    value={selectedTask.status}
                    onChange={e => handleUpdateTaskField({ status: e.target.value as TaskStatus })}
                    style={{
                      width: '100%',
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-secondary)',
                      borderRadius: '6px',
                      padding: '6px 8px',
                      fontSize: '12px',
                      color: 'var(--text-primary)',
                      outline: 'none',
                    }}
                  >
                    <option value="TODO">📋 To Do</option>
                    <option value="IN_PROGRESS">⚡ In Progress</option>
                    <option value="REVIEW">🔍 In Review</option>
                    <option value="DONE">✅ Done</option>
                  </select>
                </div>

                {/* Priority */}
                <div>
                  <label style={{ fontSize: '11px', color: 'var(--text-tertiary)', textTransform: 'uppercase', fontWeight: 600, display: 'block', marginBottom: '6px' }}>
                    Priority
                  </label>
                  <select
                    value={selectedTask.priority}
                    onChange={e => handleUpdateTaskField({ priority: e.target.value as TaskPriority })}
                    style={{
                      width: '100%',
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-secondary)',
                      borderRadius: '6px',
                      padding: '6px 8px',
                      fontSize: '12px',
                      color: 'var(--text-primary)',
                      outline: 'none',
                    }}
                  >
                    <option value="Low">🟢 Low</option>
                    <option value="Medium">🔷 Medium</option>
                    <option value="High">🔥 High</option>
                    <option value="Urgent">🚨 Urgent</option>
                  </select>
                </div>

                {/* Assignee */}
                <div>
                  <label style={{ fontSize: '11px', color: 'var(--text-tertiary)', textTransform: 'uppercase', fontWeight: 600, display: 'block', marginBottom: '6px' }}>
                    Assignee
                  </label>
                  <select
                    value={selectedTask.assigned_to_id || ''}
                    onChange={e => handleUpdateTaskField({ assigned_to_id: e.target.value ? Number(e.target.value) : null })}
                    style={{
                      width: '100%',
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-secondary)',
                      borderRadius: '6px',
                      padding: '6px 8px',
                      fontSize: '12px',
                      color: 'var(--text-primary)',
                      outline: 'none',
                    }}
                  >
                    <option value="">Unassigned</option>
                    {staff.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.role})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Due Date */}
                <div>
                  <label style={{ fontSize: '11px', color: 'var(--text-tertiary)', textTransform: 'uppercase', fontWeight: 600, display: 'block', marginBottom: '6px' }}>
                    Due Date
                  </label>
                  <input
                    type="date"
                    value={selectedTask.due_date || ''}
                    onChange={e => handleUpdateTaskField({ due_date: e.target.value || null })}
                    style={{
                      width: '100%',
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-secondary)',
                      borderRadius: '6px',
                      padding: '5px 8px',
                      fontSize: '12px',
                      color: 'var(--text-primary)',
                      outline: 'none',
                    }}
                  />
                </div>
              </div>

              {/* Description */}
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: '8px' }}>
                  Description
                </label>
                <textarea
                  rows={4}
                  placeholder="Add details, notes, or implementation checklist..."
                  value={selectedTask.description || ''}
                  onChange={e => setSelectedTask(prev => prev ? { ...prev, description: e.target.value } : null)}
                  onBlur={e => handleUpdateTaskField({ description: e.target.value })}
                  style={{
                    width: '100%',
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--border-secondary)',
                    borderRadius: '8px',
                    padding: '10px 12px',
                    fontSize: '13px',
                    color: 'var(--text-primary)',
                    outline: 'none',
                    resize: 'vertical',
                    lineHeight: 1.5,
                  }}
                />
              </div>

              {/* Tags */}
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: '8px' }}>
                  Tags (comma-separated)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Permits, Inspection, Phase 1"
                  value={selectedTask.tags || ''}
                  onChange={e => setSelectedTask(prev => prev ? { ...prev, tags: e.target.value } : null)}
                  onBlur={e => handleUpdateTaskField({ tags: e.target.value })}
                  style={{
                    width: '100%',
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--border-secondary)',
                    borderRadius: '8px',
                    padding: '8px 12px',
                    fontSize: '13px',
                    color: 'var(--text-primary)',
                    outline: 'none',
                  }}
                />
              </div>

              {/* Discussion & Comments */}
              <div style={{ borderTop: '1px solid var(--border-secondary)', paddingTop: '18px' }}>
                <h4 style={{ fontSize: '14px', fontWeight: 700, margin: '0 0 14px 0', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>💬</span> Task Discussion ({comments.length})
                </h4>

                {/* Comment List */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px', maxHeight: '200px', overflowY: 'auto' }}>
                  {comments.length === 0 ? (
                    <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
                      No comments yet. Start the discussion below.
                    </div>
                  ) : (
                    comments.map(c => (
                      <div
                        key={c.id}
                        style={{
                          background: 'var(--bg-primary)',
                          borderRadius: '8px',
                          padding: '10px 12px',
                          border: '1px solid var(--border-secondary)',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                          <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)' }}>
                            {c.user_name || 'User'}
                          </span>
                          <span style={{ fontSize: '10px', color: 'var(--text-tertiary)' }}>
                            {c.created_at}
                          </span>
                        </div>
                        <div style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                          {c.comment}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Add Comment Box */}
                <form onSubmit={handleAddComment} style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    placeholder="Write a comment..."
                    value={newComment}
                    onChange={e => setNewComment(e.target.value)}
                    style={{
                      flex: 1,
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--border-secondary)',
                      borderRadius: '8px',
                      padding: '8px 12px',
                      fontSize: '13px',
                      color: 'var(--text-primary)',
                      outline: 'none',
                    }}
                  />
                  <button
                    type="submit"
                    className="btn btn-secondary btn-sm"
                    disabled={submittingComment || !newComment.trim()}
                    style={{ padding: '8px 14px' }}
                  >
                    {submittingComment ? 'Sending...' : 'Post'}
                  </button>
                </form>
              </div>
            </div>

            {/* Modal Footer */}
            <div style={{
              padding: '14px 24px',
              borderTop: '1px solid var(--border-secondary)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'var(--bg-primary)',
              borderRadius: '0 0 14px 14px',
            }}>
              {/* Delete button with RBAC enforcement */}
              {canDeleteTask(selectedTask) ? (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => handleDeleteTask(selectedTask.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '12px',
                  }}
                >
                  <span>🗑️</span> Delete Task
                </button>
              ) : (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '11px',
                  color: 'var(--text-tertiary)',
                  fontStyle: 'italic'
                }}>
                  <span>🔒</span> Deletion restricted to HOD & Managers
                </div>
              )}

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setSelectedTask(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* NEW TASK MODAL */}
      {/* ========================================================================= */}
      {showNewModal && (
        <div
          className="modal-overlay"
          onClick={() => setShowNewModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '20px',
          }}
        >
          <div
            className="modal"
            onClick={e => e.stopPropagation()}
            style={{
              background: 'var(--bg-card)',
              borderRadius: '14px',
              border: '1px solid var(--border-secondary)',
              width: '100%',
              maxWidth: '560px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.4)',
              overflow: 'hidden',
            }}
          >
            <form onSubmit={handleCreateTask}>
              <div style={{
                padding: '18px 24px',
                borderBottom: '1px solid var(--border-secondary)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)' }}>
                    + New Planning Task
                  </h3>
                  <span style={{ fontSize: '11px', color: '#06b6d4' }}>
                    Department: {currentDepartment?.name || deptCode}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  onClick={() => setShowNewModal(false)}
                >
                  ✕
                </button>
              </div>

              <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div>
                  <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: '6px' }}>
                    Task Title *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Schedule Framing Inspection for Plot 14"
                    value={newTitle}
                    onChange={e => setNewTitle(e.target.value)}
                    style={{
                      width: '100%',
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--border-secondary)',
                      borderRadius: '8px',
                      padding: '8px 12px',
                      fontSize: '13px',
                      color: 'var(--text-primary)',
                      outline: 'none',
                    }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: '6px' }}>
                    Description
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Context, checklist, or instructions..."
                    value={newDesc}
                    onChange={e => setNewDesc(e.target.value)}
                    style={{
                      width: '100%',
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--border-secondary)',
                      borderRadius: '8px',
                      padding: '8px 12px',
                      fontSize: '13px',
                      color: 'var(--text-primary)',
                      outline: 'none',
                      resize: 'vertical',
                    }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: '6px' }}>
                      Status Column
                    </label>
                    <select
                      value={newStatus}
                      onChange={e => setNewStatus(e.target.value as TaskStatus)}
                      style={{
                        width: '100%',
                        background: 'var(--bg-primary)',
                        border: '1px solid var(--border-secondary)',
                        borderRadius: '8px',
                        padding: '8px 10px',
                        fontSize: '12px',
                        color: 'var(--text-primary)',
                        outline: 'none',
                      }}
                    >
                      <option value="TODO">📋 To Do</option>
                      <option value="IN_PROGRESS">⚡ In Progress</option>
                      <option value="REVIEW">🔍 In Review</option>
                      <option value="DONE">✅ Done</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: '6px' }}>
                      Priority
                    </label>
                    <select
                      value={newPriority}
                      onChange={e => setNewPriority(e.target.value as TaskPriority)}
                      style={{
                        width: '100%',
                        background: 'var(--bg-primary)',
                        border: '1px solid var(--border-secondary)',
                        borderRadius: '8px',
                        padding: '8px 10px',
                        fontSize: '12px',
                        color: 'var(--text-primary)',
                        outline: 'none',
                      }}
                    >
                      <option value="Low">🟢 Low</option>
                      <option value="Medium">🔷 Medium</option>
                      <option value="High">🔥 High</option>
                      <option value="Urgent">🚨 Urgent</option>
                    </select>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: '6px' }}>
                      Assignee
                    </label>
                    <select
                      value={newAssignedId}
                      onChange={e => setNewAssignedId(e.target.value)}
                      style={{
                        width: '100%',
                        background: 'var(--bg-primary)',
                        border: '1px solid var(--border-secondary)',
                        borderRadius: '8px',
                        padding: '8px 10px',
                        fontSize: '12px',
                        color: 'var(--text-primary)',
                        outline: 'none',
                      }}
                    >
                      <option value="">Unassigned</option>
                      {staff.map(s => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.role})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: '6px' }}>
                      Due Date
                    </label>
                    <input
                      type="date"
                      value={newDueDate}
                      onChange={e => setNewDueDate(e.target.value)}
                      style={{
                        width: '100%',
                        background: 'var(--bg-primary)',
                        border: '1px solid var(--border-secondary)',
                        borderRadius: '8px',
                        padding: '7px 10px',
                        fontSize: '12px',
                        color: 'var(--text-primary)',
                        outline: 'none',
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: '6px' }}>
                    Tags (comma-separated)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Permits, City, Inspection"
                    value={newTags}
                    onChange={e => setNewTags(e.target.value)}
                    style={{
                      width: '100%',
                      background: 'var(--bg-primary)',
                      border: '1px solid var(--border-secondary)',
                      borderRadius: '8px',
                      padding: '8px 12px',
                      fontSize: '13px',
                      color: 'var(--text-primary)',
                      outline: 'none',
                    }}
                  />
                </div>
              </div>

              <div style={{
                padding: '14px 24px',
                borderTop: '1px solid var(--border-secondary)',
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '8px',
                background: 'var(--bg-primary)',
              }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowNewModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={creating || !newTitle.trim()}
                >
                  {creating ? 'Creating...' : 'Create Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// Reusable Task Card Component
function TaskCard({
  task,
  onDragStart,
  onClick,
}: {
  task: PlanningTaskItem;
  onDragStart: (e: React.DragEvent, id: number) => void;
  onClick: () => void;
}) {
  const priConfig = PRIORITY_CONFIG[task.priority];

  return (
    <div
      draggable
      onDragStart={e => onDragStart(e, task.id)}
      onClick={onClick}
      style={{
        background: 'var(--bg-primary)',
        border: '1px solid var(--border-secondary)',
        borderRadius: '8px',
        padding: '12px 14px',
        cursor: 'grab',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        boxShadow: '0 2px 4px rgba(0,0,0,0.12)',
        transition: 'transform 0.1s ease, border-color 0.15s ease',
      }}
      onMouseEnter={e => {
        e.currentTarget.style.borderColor = 'var(--accent-primary, #6366f1)';
        e.currentTarget.style.transform = 'translateY(-2px)';
      }}
      onMouseLeave={e => {
        e.currentTarget.style.borderColor = 'var(--border-secondary)';
        e.currentTarget.style.transform = 'translateY(0)';
      }}
    >
      {/* Priority & Due Date Row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{
          fontSize: '10px',
          fontWeight: 700,
          padding: '2px 6px',
          borderRadius: '4px',
          background: priConfig.bg,
          color: priConfig.color,
          border: `1px solid ${priConfig.border}`,
        }}>
          {task.priority}
        </span>

        {task.due_date && (
          <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>
            📅 {task.due_date}
          </span>
        )}
      </div>

      {/* Task Title */}
      <div style={{
        fontSize: '13px',
        fontWeight: 600,
        color: 'var(--text-primary)',
        lineHeight: 1.35,
      }}>
        {task.title}
      </div>

      {/* Tags */}
      {task.tags && (
        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
          {task.tags.split(',').map((tag, idx) => (
            <span
              key={idx}
              style={{
                fontSize: '10px',
                padding: '1px 6px',
                borderRadius: '4px',
                background: 'var(--bg-card)',
                color: 'var(--text-tertiary)',
                border: '1px solid var(--border-secondary)',
              }}
            >
              #{tag.trim()}
            </span>
          ))}
        </div>
      )}

      {/* Footer: Assignee & Comments */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingTop: '6px',
        borderTop: '1px solid rgba(255,255,255,0.04)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {task.assigned_to_name ? (
            <div
              title={task.assigned_to_name}
              style={{
                width: '22px',
                height: '22px',
                borderRadius: '50%',
                background: '#6366f1',
                color: '#fff',
                fontSize: '10px',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {task.assigned_to_name.charAt(0)}
            </div>
          ) : (
            <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
              Unassigned
            </span>
          )}
          {task.assigned_to_name && (
            <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
              {task.assigned_to_name.split(' ')[0]}
            </span>
          )}
        </div>

        {task.comment_count && task.comment_count > 0 ? (
          <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', display: 'flex', alignItems: 'center', gap: '3px' }}>
            💬 {task.comment_count}
          </span>
        ) : null}
      </div>
    </div>
  );
}
