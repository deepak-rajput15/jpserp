import { useEffect, useRef, useState } from 'react';
import { Bell, Check, CheckCheck, ExternalLink, Ticket, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { UserAvatar } from './erp/UserAvatar';

export interface NotificationRow {
  id: string;
  type:
    | 'PO_APPROVAL_NEEDED'
    | 'PO_APPROVED_TO_SEND'
    | 'PO_RELEASED'
    | 'PRODUCTION_STOCK_UPDATED'
    | 'BAG_STOCK_UPDATED'
    | 'TICKET_CREATED'
    | 'TICKET_UPDATED';
  title: string;
  message: string;
  targetTab: string;
  entityType: string | null;
  entityId: string | null;
  refCode: string | null;
  isRead: boolean;
  createdAt: string;
  createdBy: { empCode: string; name: string; tier: string; avatarUrl?: string | null } | null;
}

const TYPE_META: Record<NotificationRow['type'], { label: string; cls: string }> = {
  PO_APPROVAL_NEEDED: { label: 'PO Approval Needed', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  PO_APPROVED_TO_SEND: { label: 'PO Ready to Send', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  PO_RELEASED: { label: 'PO Released', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  PRODUCTION_STOCK_UPDATED: { label: 'Production Stock', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  BAG_STOCK_UPDATED: { label: 'FG Bag Stock', cls: 'bg-teal-50 text-teal-800 border-teal-200' },
  TICKET_CREATED: { label: 'New Ticket', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  TICKET_UPDATED: { label: 'Ticket Update', cls: 'bg-purple-50 text-purple-800 border-purple-200' },
};

function timeAgo(iso: string): string {
  const diffMin = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

export function NotificationBell({
  refreshTrigger,
  onNavigateTarget,
  onOpenTickets,
}: {
  refreshTrigger: number;
  onNavigateTarget: (targetTab: string) => void;
  onOpenTickets: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);

  async function fetchNotifications() {
    try {
      const res = await apiFetch<{ notifications: NotificationRow[]; unreadCount: number }>(
        '/api/v1/notifications?limit=35'
      );
      setItems(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch {
      /* ignore transient background polling errors */
    }
  }

  useEffect(() => {
    fetchNotifications();
  }, [refreshTrigger]);

  useEffect(() => {
    const timer = window.setInterval(fetchNotifications, 15000);
    const handleInstant = () => fetchNotifications();
    window.addEventListener('jps-alerts-refresh', handleInstant);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('jps-alerts-refresh', handleInstant);
    };
  }, []);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  async function markOneRead(n: NotificationRow, navigateAfter: boolean) {
    if (!n.isRead) {
      try {
        await apiFetch(`/api/v1/notifications/${n.id}/read`, { method: 'POST' });
        setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
        setUnreadCount((c) => Math.max(0, c - 1));
      } catch {
        /* ignore */
      }
    }
    if (navigateAfter) {
      setOpen(false);
      onNavigateTarget(n.targetTab);
    }
  }

  async function markAllRead() {
    try {
      await apiFetch('/api/v1/notifications/read-all', { method: 'POST' });
      setItems((prev) => prev.map((x) => ({ ...x, isRead: true })));
      setUnreadCount(0);
    } catch {
      /* ignore */
    }
  }

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) fetchNotifications();
        }}
        title="Notifications & Workflow Alerts"
        className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition-colors"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-sm ring-2 ring-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute right-3 sm:right-0 top-14 sm:top-auto sm:mt-2 w-[calc(100vw-24px)] sm:w-[400px] max-h-[75vh] bg-white rounded-2xl border border-slate-200 shadow-2xl z-50 flex flex-col overflow-hidden">
          <div className="px-4 py-3 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
            <div>
              <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                Notifications
                {unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
                    {unreadCount} unread
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-500">PO approvals, Production stock &amp; Tickets</div>
            </div>
            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                >
                  <CheckCheck className="w-3.5 h-3.5" /> Read All
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
            {items.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No notifications yet. New PO approvals, production stock updates &amp; ticket alerts appear here.
              </div>
            ) : (
              items.map((n) => {
                const meta = TYPE_META[n.type] ?? {
                  label: n.type,
                  cls: 'bg-slate-100 text-slate-700 border-slate-200',
                };
                return (
                  <div
                    key={n.id}
                    className={`p-3.5 transition-colors hover:bg-slate-50 ${
                      !n.isRead ? 'bg-indigo-50/35' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${meta.cls}`}>
                        {meta.label}
                      </span>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-400 shrink-0">
                        <span>{timeAgo(n.createdAt)}</span>
                        {!n.isRead && (
                          <button
                            type="button"
                            onClick={() => markOneRead(n, false)}
                            title="Mark read"
                            className="p-0.5 rounded hover:bg-slate-200 text-slate-500"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => markOneRead(n, true)}
                      className="mt-1.5 text-left w-full group"
                    >
                      <div className="text-xs font-bold text-slate-900 group-hover:text-indigo-700 flex items-center justify-between gap-2">
                        <span className="truncate">{n.title}</span>
                        <ExternalLink className="w-3 h-3 shrink-0 opacity-50 group-hover:opacity-100" />
                      </div>
                      <p className="text-[11px] text-slate-600 mt-0.5 leading-snug line-clamp-2">{n.message}</p>
                      {n.createdBy && (
                        <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-slate-500">
                          <UserAvatar name={n.createdBy.name} avatarUrl={n.createdBy.avatarUrl} size="xs" />
                          <span className="truncate">
                            {n.createdBy.name} ({n.createdBy.empCode})
                          </span>
                        </div>
                      )}
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs shrink-0">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenTickets();
              }}
              className="w-full h-8 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <Ticket className="w-3.5 h-3.5" /> Open Tickets &amp; Action Queue
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
