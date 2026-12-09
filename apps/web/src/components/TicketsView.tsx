import React, { useEffect, useMemo, useState } from 'react';
import { DEPARTMENT_LABELS, formatRoleTier, type DepartmentCode } from '@jps/shared';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MessageSquare,
  Plus,
  Search,
  Send,
  Ticket,
  X,
} from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';
import { UserAvatar } from './erp/UserAvatar';
import {
  ErpBanner,
  ErpField,
  ErpFormSection,
  ErpInput,
  ErpSearchSelect,
  ErpSelect,
} from './erp/ErpFormKit';
import { ErpPagination, usePagination } from './erp/ErpTableKit';

type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
type TicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
type TicketCategory =
  | 'PO_APPROVAL'
  | 'STOCK_MISMATCH'
  | 'PRODUCTION_ISSUE'
  | 'QUALITY_HOLD'
  | 'DISPATCH_URGENT'
  | 'GENERAL';

const CATEGORY_LABELS: Record<TicketCategory, string> = {
  PO_APPROVAL: 'PO Approval / Rate Query',
  STOCK_MISMATCH: 'Store Stock / Weight Mismatch',
  PRODUCTION_ISSUE: 'Production / Machine Issue',
  QUALITY_HOLD: 'Quality Hold / Rejection',
  DISPATCH_URGENT: 'Urgent Dispatch / Transport',
  GENERAL: 'General / Admin Request',
};

const PRIORITY_STYLE: Record<TicketPriority, string> = {
  LOW: 'bg-slate-100 text-slate-700 border-slate-200',
  MEDIUM: 'bg-sky-50 text-sky-700 border-sky-200',
  HIGH: 'bg-amber-50 text-amber-800 border-amber-200',
  CRITICAL: 'bg-rose-100 text-rose-800 border-rose-300',
};

const STATUS_STYLE: Record<TicketStatus, string> = {
  OPEN: 'bg-rose-50 text-rose-700 border-rose-200',
  IN_PROGRESS: 'bg-amber-50 text-amber-800 border-amber-200',
  RESOLVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CLOSED: 'bg-slate-100 text-slate-600 border-slate-200',
};

interface TicketCommentRow {
  id: string;
  message: string;
  createdAt: string;
  author: {
    id: string;
    empCode: string;
    name: string;
    tier: string;
    avatarUrl?: string | null;
    designation?: string | null;
  };
}

interface TicketRow {
  id: string;
  ticketNumber: string;
  title: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  targetDepartment: DepartmentCode | null;
  relatedRefCode: string | null;
  resolutionNote: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: {
    id: string;
    empCode: string;
    name: string;
    tier: string;
    avatarUrl?: string | null;
    designation?: string | null;
    department: { code: string };
  };
  assignedTo: {
    id: string;
    empCode: string;
    name: string;
    tier: string;
    avatarUrl?: string | null;
    designation?: string | null;
    department: { code: string };
  } | null;
  comments: TicketCommentRow[];
}

interface AssigneeOption {
  id: string;
  empCode: string;
  name: string;
  tier: string;
  avatarUrl?: string | null;
  designation?: string | null;
  departmentCode: DepartmentCode;
  departmentName: string;
}

export function TicketsView({
  user,
  onAlertsChanged,
}: {
  user: SessionUser;
  onAlertsChanged?: () => void;
}) {
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [stats, setStats] = useState({ total: 0, open: 0, inProgress: 0, resolved: 0, critical: 0 });
  const [assignees, setAssignees] = useState<AssigneeOption[]>([]);
  const [selected, setSelected] = useState<TicketRow | null>(null);

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Raise Ticket Modal state
  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TicketCategory>('GENERAL');
  const [priority, setPriority] = useState<TicketPriority>('MEDIUM');
  const [targetDept, setTargetDept] = useState<string>('');
  const [assignedToId, setAssignedToId] = useState('');
  const [relatedRefCode, setRelatedRefCode] = useState('');
  const [description, setDescription] = useState('');

  // Thread & Status Edit state
  const [replyText, setReplyText] = useState('');
  const [resNoteDraft, setResNoteDraft] = useState('');
  const [statusDraft, setStatusDraft] = useState<TicketStatus>('OPEN');

  const isManagerOrOwner =
    user.tier === 'TIER_1' || user.tier === 'TIER_2' || user.departmentCode === 'ACCOUNTS_ADMIN';

  const ticketPagination = usePagination(tickets, 15);

  async function loadTickets() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (priorityFilter !== 'ALL') qs.set('priority', priorityFilter);
      if (search.trim()) qs.set('q', search.trim());
      const res = await apiFetch<{
        tickets: TicketRow[];
        stats: { total: number; open: number; inProgress: number; resolved: number; critical: number };
      }>(`/api/v1/tickets?${qs.toString()}`);
      setTickets(res.tickets);
      setStats(res.stats);
      ticketPagination.resetPage();
      if (selected) {
        const refreshed = res.tickets.find((t) => t.id === selected.id) ?? null;
        setSelected(refreshed);
        if (refreshed) {
          setStatusDraft(refreshed.status);
          setResNoteDraft(refreshed.resolutionNote ?? '');
        }
      }
    } catch (e) {
      setBanner({ type: 'err', text: e instanceof Error ? e.message : 'Failed to load tickets' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTickets();
  }, [statusFilter, priorityFilter]);

  useEffect(() => {
    apiFetch<{ assignees: AssigneeOption[] }>('/api/v1/tickets/assignees')
      .then((res) => setAssignees(res.assignees))
      .catch(() => {
        /* optional */
      });
  }, []);

  const assigneeOptions = useMemo(
    () =>
      assignees.map((a) => ({
        value: a.id,
        label: `${a.name} (${a.empCode})`,
        sublabel: `${formatRoleTier(a.tier)} · ${a.departmentName}`,
      })),
    [assignees]
  );

  function selectTicket(t: TicketRow) {
    setSelected(t);
    setStatusDraft(t.status);
    setResNoteDraft(t.resolutionNote ?? '');
    setReplyText('');
  }

  async function handleCreateTicket(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ ticket: TicketRow }>('/api/v1/tickets', {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          category,
          priority,
          targetDepartment: targetDept ? (targetDept as DepartmentCode) : null,
          assignedToId: assignedToId || null,
          relatedRefCode: relatedRefCode.trim(),
        }),
      });
      setShowCreate(false);
      setTitle('');
      setDescription('');
      setCategory('GENERAL');
      setPriority('MEDIUM');
      setTargetDept('');
      setAssignedToId('');
      setRelatedRefCode('');
      setBanner({
        type: 'ok',
        text: `Ticket ${res.ticket.ticketNumber} raised & notification sent to department/managers!`,
      });
      await loadTickets();
      selectTicket(res.ticket);
      onAlertsChanged?.();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to raise ticket' });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setBanner(null);
    try {
      const res = await apiFetch<{ ticket: TicketRow }>(`/api/v1/tickets/${selected.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: statusDraft,
          resolutionNote: resNoteDraft.trim(),
        }),
      });
      setBanner({
        type: 'ok',
        text: `Updated ${res.ticket.ticketNumber} to ${res.ticket.status}.`,
      });
      await loadTickets();
      selectTicket(res.ticket);
      onAlertsChanged?.();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Update failed' });
    }
  }

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !replyText.trim()) return;
    setBanner(null);
    try {
      await apiFetch(`/api/v1/tickets/${selected.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ message: replyText.trim() }),
      });
      setReplyText('');
      await loadTickets();
      onAlertsChanged?.();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to post reply' });
    }
  }

  return (
    <div className="h-full min-h-0 flex flex-col gap-4">
      <ErpBanner banner={banner} />

      {/* Top Gradient KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="rounded-2xl p-3.5 bg-gradient-to-br from-rose-500 via-pink-500 to-rose-600 text-white shadow-sm flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-white/20">
            <Ticket className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] text-rose-100 font-medium">Open Tickets</div>
            <div className="text-xl font-extrabold tabular-nums">{stats.open}</div>
          </div>
        </div>
        <div className="rounded-2xl p-3.5 bg-gradient-to-br from-amber-500 via-orange-500 to-amber-600 text-white shadow-sm flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-white/20">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] text-amber-50 font-medium">In Progress</div>
            <div className="text-xl font-extrabold tabular-nums">{stats.inProgress}</div>
          </div>
        </div>
        <div className="rounded-2xl p-3.5 bg-gradient-to-br from-emerald-500 via-teal-500 to-cyan-600 text-white shadow-sm flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-white/20">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] text-emerald-50 font-medium">Resolved / Closed</div>
            <div className="text-xl font-extrabold tabular-nums">{stats.resolved}</div>
          </div>
        </div>
        <div className="rounded-2xl p-3.5 bg-gradient-to-br from-indigo-600 via-violet-500 to-purple-600 text-white shadow-sm flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-white/20">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] text-indigo-100 font-medium">High / Critical Active</div>
            <div className="text-xl font-extrabold tabular-nums">{stats.critical}</div>
          </div>
        </div>
      </div>

      {/* Fixed Filter Toolbar */}
      <div className="shrink-0 bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', 'OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`h-8 px-3 rounded-lg text-xs font-semibold transition-colors ${
                statusFilter === st ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {st === 'ALL' ? 'All Tickets' : st.replace('_', ' ')}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ErpSelect
            uiSize="sm"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="!h-9 min-w-[140px]"
          >
            <option value="ALL">All Priorities</option>
            <option value="CRITICAL">CRITICAL</option>
            <option value="HIGH">HIGH</option>
            <option value="MEDIUM">MEDIUM</option>
            <option value="LOW">LOW</option>
          </ErpSelect>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadTickets()}
              placeholder="Search Ticket, Ref Code..."
              className="h-9 w-52 rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={loadTickets}
            className="h-9 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
          >
            Filter
          </button>

          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" /> Raise Ticket
          </button>
        </div>
      </div>

      {/* Split Layout: Paginated Ticket List (Left) + Selected Thread & Resolution (Right) */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 min-h-[240px] flex flex-col overflow-hidden">
          <div className="shrink-0 px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
            <span className="font-bold text-slate-800">Department Action &amp; Issue Queue ({tickets.length})</span>
            <span>Select a ticket to inspect comments or resolve</span>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
            {loading ? (
              <div className="p-10 text-center text-xs text-slate-400">Loading tickets...</div>
            ) : ticketPagination.pagedItems.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">
                No tickets found. Click &ldquo;+ Raise Ticket&rdquo; to report an issue or request approval.
              </div>
            ) : (
              ticketPagination.pagedItems.map((t) => {
                const active = selected?.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => selectTicket(t)}
                    className={`w-full text-left p-4 transition-colors ${
                      active ? 'bg-indigo-50/60 border-l-4 border-l-indigo-600' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-bold text-indigo-700">{t.ticketNumber}</span>
                        <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${STATUS_STYLE[t.status]}`}>
                          {t.status.replace('_', ' ')}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${PRIORITY_STYLE[t.priority]}`}>
                          {t.priority}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-[10px] font-medium text-slate-700">
                          {CATEGORY_LABELS[t.category]}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {t.createdAt.slice(0, 10)}
                      </span>
                    </div>

                    <div className="mt-1.5 text-sm font-bold text-slate-900">{t.title}</div>
                    <p className="text-xs text-slate-600 line-clamp-1 mt-0.5">{t.description}</p>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1.5 flex-wrap">
                        <UserAvatar name={t.createdBy.name} avatarUrl={t.createdBy.avatarUrl} size="xs" />
                        <span>
                          By <strong>{t.createdBy.name}</strong> ({t.createdBy.empCode})
                          {t.targetDepartment ? ` → ${DEPARTMENT_LABELS[t.targetDepartment]}` : ''}
                          {t.assignedTo ? ` · Assigned: ${t.assignedTo.name}` : ''}
                        </span>
                      </span>
                      <div className="flex items-center gap-2">
                        {t.relatedRefCode && (
                          <span className="font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                            Ref: {t.relatedRefCode}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <MessageSquare className="w-3 h-3" /> {t.comments.length}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <ErpPagination pagination={ticketPagination} itemLabel="tickets" />
        </div>

        {/* Right Detail Panel */}
        <div className="bg-white rounded-2xl border border-slate-200 min-h-[240px] flex flex-col overflow-hidden">
          {!selected ? (
            <div className="flex-1 flex items-center justify-center p-6 text-center text-xs text-slate-400">
              Select any ticket from the queue to view details, post replies, or mark resolved.
            </div>
          ) : (
            <>
              <div className="shrink-0 px-4 py-3 border-b border-slate-200 bg-slate-50/80 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-indigo-700">{selected.ticketNumber}</span>
                  <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${STATUS_STYLE[selected.status]}`}>
                    {selected.status.replace('_', ' ')}
                  </span>
                </div>
                <div className="text-sm font-bold text-slate-900">{selected.title}</div>
                <div className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap pt-0.5">
                  <UserAvatar
                    name={selected.createdBy.name}
                    avatarUrl={selected.createdBy.avatarUrl}
                    size="xs"
                  />
                  <span>
                    Raised by <strong>{selected.createdBy.name}</strong> ({formatRoleTier(selected.createdBy.tier)})
                    {selected.assignedTo ? ` · Assigned: ${selected.assignedTo.name}` : ''}
                    {selected.relatedRefCode ? ` · Ref: ${selected.relatedRefCode}` : ''}
                  </span>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 whitespace-pre-wrap">
                  {selected.description}
                </div>

                {/* Status & Resolution Control */}
                {(isManagerOrOwner ||
                  selected.createdBy.id === user.userId ||
                  selected.assignedTo?.id === user.userId) && (
                  <form onSubmit={handleUpdateStatus} className="p-3 rounded-xl bg-indigo-50/40 border border-indigo-200 space-y-2.5 text-xs">
                    <div className="font-bold text-indigo-950">Update Status / Resolution</div>
                    <div className="grid grid-cols-2 gap-2">
                      <ErpSelect
                        value={statusDraft}
                        onChange={(e) => setStatusDraft(e.target.value as TicketStatus)}
                        className="!h-8 !text-xs"
                      >
                        <option value="OPEN">OPEN</option>
                        <option value="IN_PROGRESS">IN PROGRESS</option>
                        <option value="RESOLVED">RESOLVED</option>
                        <option value="CLOSED">CLOSED</option>
                      </ErpSelect>
                      <button
                        type="submit"
                        className="h-8 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs"
                      >
                        Save Status
                      </button>
                    </div>
                    <ErpInput
                      value={resNoteDraft}
                      onChange={(e) => setResNoteDraft(e.target.value)}
                      placeholder="Resolution / action note..."
                      className="!h-8 !text-xs"
                    />
                  </form>
                )}

                {/* Comment Thread */}
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Activity &amp; Comments ({selected.comments.length})
                  </div>
                  {selected.comments.length === 0 ? (
                    <div className="text-xs text-slate-400 italic">No replies yet.</div>
                  ) : (
                    <div className="space-y-2">
                      {selected.comments.map((c) => (
                        <div key={c.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                          <div className="flex items-center justify-between text-[11px] text-slate-500 gap-2">
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              <UserAvatar name={c.author.name} avatarUrl={c.author.avatarUrl} size="xs" />
                              <strong className="text-slate-800 truncate">{c.author.name}</strong>
                            </span>
                            <span className="shrink-0">
                              {new Date(c.createdAt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                            </span>
                          </div>
                          <div className="mt-1 pl-6.5 text-slate-700">{c.message}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <form onSubmit={handleSendReply} className="shrink-0 p-3 border-t border-slate-200 bg-slate-50 flex gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write update or comment..."
                  className="flex-1 h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Send className="w-3.5 h-3.5" /> Reply
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      {/* Unified ErpFormKit Modal: Raise Ticket */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-base font-bold text-slate-900">Raise Department Ticket / Action Request</h3>
                <p className="text-xs text-slate-500">
                  Sends instant notification to the target department managers &amp; Owner
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateTicket} className="flex-1 min-h-0 flex flex-col">
              <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
                <ErpFormSection step={1} title="Ticket Category, Priority & Routing">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <ErpField label="Issue / Request Category" required>
                      <ErpSelect
                        value={category}
                        onChange={(e) => setCategory(e.target.value as TicketCategory)}
                      >
                        {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </ErpSelect>
                    </ErpField>

                    <ErpField label="Priority Level" required>
                      <ErpSelect
                        value={priority}
                        onChange={(e) => setPriority(e.target.value as TicketPriority)}
                      >
                        <option value="LOW">LOW — Normal Follow-up</option>
                        <option value="MEDIUM">MEDIUM — Standard</option>
                        <option value="HIGH">HIGH — Urgent Department Action</option>
                        <option value="CRITICAL">CRITICAL — Stoppage / Blocker</option>
                      </ErpSelect>
                    </ErpField>

                    <ErpField label="Target Department" hint="Notifies dept managers">
                      <ErpSelect value={targetDept} onChange={(e) => setTargetDept(e.target.value)}>
                        <option value="">All Managers / Admin</option>
                        {Object.entries(DEPARTMENT_LABELS).map(([code, lbl]) => (
                          <option key={code} value={code}>
                            {lbl}
                          </option>
                        ))}
                      </ErpSelect>
                    </ErpField>

                    <ErpField label="Assign Directly To (Optional)">
                      <ErpSearchSelect
                        options={assigneeOptions}
                        value={assignedToId}
                        onChange={setAssignedToId}
                        placeholder="Optional: Pick specific Owner / Manager..."
                      />
                    </ErpField>
                  </div>
                </ErpFormSection>

                <ErpFormSection step={2} tinted title="Subject, Reference & Description">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <ErpField label="Subject / Title" required className="sm:col-span-2">
                      <ErpInput
                        required
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="e.g. Check PO-24-25-014 Rate / Roll Weight Difference"
                      />
                    </ErpField>
                    <ErpField label="Related Ref (PO / Job / Roll)" hint="Optional">
                      <ErpInput
                        value={relatedRefCode}
                        onChange={(e) => setRelatedRefCode(e.target.value.toUpperCase())}
                        placeholder="e.g. PO-24-25-014"
                        className="font-mono uppercase"
                      />
                    </ErpField>
                  </div>

                  <ErpField label="Detailed Description" required>
                    <textarea
                      required
                      rows={4}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Explain exact issue, material lot, quantity mismatch or urgent approval needed..."
                      className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-400 shadow-2xs focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 focus:outline-none"
                    />
                  </ErpField>
                </ErpFormSection>
              </div>

              <div className="shrink-0 px-6 py-3.5 bg-slate-50/90 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-10 px-5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold shadow-sm disabled:opacity-50"
                >
                  {submitting ? 'Submitting...' : 'Submit Ticket & Notify'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
