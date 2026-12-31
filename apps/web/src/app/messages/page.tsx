'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Check,
  Eye,
  MessageSquare,
  Plus,
  Send,
  Shield,
  X,
} from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
import { WS_URL, apiFetch, getStoredUser } from '@/lib/api';
import { formatIstDate, formatIstTime } from '@/lib/timers';

interface DirectoryUser {
  userId: string;
  email: string;
  fullName: string;
  employeeCode: string;
  designation: string;
  department: string;
}

interface ThreadSummary {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  requesterId?: string;
  recipientId?: string;
  requester: { userId: string; email: string; fullName: string; employeeCode: string; department: string };
  recipient: { userId: string; email: string; fullName: string; employeeCode: string; department: string };
  latestMessage?: { id: string; senderId: string; content: string; createdAt: string } | null;
  unreadCount?: number;
  messageCount?: number;
  updatedAt: string;
}

interface ChatMsg {
  id: string;
  threadId: string;
  senderId: string;
  senderName: string;
  content: string;
  createdAt: string;
}

interface ActiveConversation {
  thread: {
    id: string;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    requesterId: string;
    recipientId: string;
    isParticipant: boolean;
    isMonitorView: boolean;
    requesterName: string;
    recipientName: string;
  };
  messages: ChatMsg[];
}

export default function MessagesPage() {
  const currentUser = getStoredUser();
  const isHrOrAdmin = Boolean(
    currentUser &&
      (currentUser.isSuperAdmin ||
        currentUser.roles.some((r) => ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'].includes(r.code))),
  );

  const [view, setView] = useState<'my' | 'monitor'>('my');
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [monitorThreads, setMonitorThreads] = useState<ThreadSummary[]>([]);
  const [active, setActive] = useState<ActiveConversation | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  // New request modal
  const [newOpen, setNewOpen] = useState(false);
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [initialMsg, setInitialMsg] = useState('');

  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadThreads = () => {
    apiFetch<ThreadSummary[]>('/chat/threads').then(setThreads).catch(() => {});
    if (isHrOrAdmin) {
      apiFetch<ThreadSummary[]>('/chat/monitor').then(setMonitorThreads).catch(() => {});
    }
  };

  const openThread = async (threadId: string) => {
    setError('');
    try {
      const data = await apiFetch<ActiveConversation>(`/chat/threads/${threadId}/messages`);
      setActive(data);
      loadThreads();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    loadThreads();
    const socket = io(WS_URL, { withCredentials: true, autoConnect: true });
    socket.on('chat:updated', () => loadThreads());
    socket.on('chat:message', (ev: { payload?: ChatMsg }) => {
      const incoming = ev?.payload;
      if (!incoming) return;
      loadThreads();
      setActive((prev) => {
        if (!prev || prev.thread.id !== incoming.threadId) return prev;
        if (prev.messages.some((m) => m.id === incoming.id)) return prev;
        return { ...prev, messages: [...prev.messages, incoming] };
      });
    });
    return () => {
      socket.disconnect();
    };
  }, [isHrOrAdmin]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [active?.messages.length]);

  const openNewModal = async () => {
    setNewOpen(true);
    setSelectedUserId('');
    setInitialMsg('');
    setError('');
    try {
      const dir = await apiFetch<DirectoryUser[]>('/chat/directory');
      setDirectory(dir);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const sendRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedUserId) return;
    setError('');
    setMsg('');
    try {
      await apiFetch('/chat/requests', {
        method: 'POST',
        body: JSON.stringify({ recipientUserId: selectedUserId, initialMessage: initialMsg.trim() || undefined }),
      });
      setNewOpen(false);
      setMsg('Message request sent. You can chat once they accept.');
      loadThreads();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const respond = async (threadId: string, decision: 'APPROVED' | 'REJECTED') => {
    setError('');
    setMsg('');
    try {
      await apiFetch(`/chat/requests/${threadId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      setMsg(decision === 'APPROVED' ? 'Message request accepted.' : 'Message request declined.');
      loadThreads();
      if (active?.thread.id === threadId) void openThread(threadId);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const sendChatMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!active || !draft.trim()) return;
    setSending(true);
    setError('');
    try {
      const sent = await apiFetch<ChatMsg>(`/chat/threads/${active.thread.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: draft.trim() }),
      });
      setDraft('');
      setActive((prev) => {
        if (!prev || prev.messages.some((m) => m.id === sent.id)) return prev;
        return { ...prev, messages: [...prev.messages, sent] };
      });
      loadThreads();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const displayList = view === 'monitor' ? monitorThreads : threads;

  return (
    <ErpShell
      title="Messages"
      subtitle="Request-based employee chat • Monitored by HR & Super Admin for workplace compliance"
    >
      {msg && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">
          {msg}
        </div>
      )}
      {error && (
        <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-800">
          {error}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => { setView('my'); setActive(null); }}
            className={view === 'my' ? 'gfe-btn-primary text-xs' : 'gfe-btn-secondary text-xs'}
          >
            <MessageSquare className="h-3.5 w-3.5" /> My Chats ({threads.length})
          </button>
          {isHrOrAdmin && (
            <button
              type="button"
              onClick={() => { setView('monitor'); setActive(null); }}
              className={view === 'monitor' ? 'gfe-btn-primary text-xs' : 'gfe-btn-secondary text-xs'}
            >
              <Eye className="h-3.5 w-3.5" /> HR Monitor ({monitorThreads.length})
            </button>
          )}
        </div>

        <button type="button" onClick={() => void openNewModal()} className="gfe-btn-primary text-xs">
          <Plus className="h-3.5 w-3.5" /> New Message Request
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 min-h-[500px]">
        {/* Thread List */}
        <div className="gfe-card overflow-hidden flex flex-col">
          <div className="border-b border-slate-200 px-4 py-3 text-xs font-bold uppercase text-slate-500 flex items-center justify-between">
            <span>{view === 'monitor' ? 'All Company Conversations' : 'Requests & Chats'}</span>
            {view === 'monitor' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                <Shield className="h-3 w-3" /> MONITOR
              </span>
            )}
          </div>
          <div className="divide-y divide-slate-100 overflow-y-auto flex-1 max-h-[520px]">
            {displayList.length === 0 && (
              <div className="px-4 py-10 text-center text-xs text-slate-400">
                {view === 'monitor'
                  ? 'No employee conversations recorded yet.'
                  : 'No message requests or chats yet. Click "New Message Request" to start.'}
              </div>
            )}
            {displayList.map((t) => {
              const isIncomingPending =
                view === 'my' && t.status === 'PENDING' && t.recipientId === currentUser?.id;
              const title =
                view === 'monitor'
                  ? `${t.requester.fullName} ↔ ${t.recipient.fullName}`
                  : t.requester.userId === currentUser?.id
                    ? t.recipient.fullName
                    : t.requester.fullName;
              const isSelected = active?.thread.id === t.id;

              return (
                <div
                  key={t.id}
                  onClick={() => void openThread(t.id)}
                  className={`px-4 py-3 cursor-pointer transition hover:bg-slate-50 ${
                    isSelected ? 'bg-slate-100' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">{title}</div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                        {t.latestMessage?.content || 'No messages yet'}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                          t.status === 'APPROVED'
                            ? 'bg-emerald-100 text-emerald-700'
                            : t.status === 'REJECTED'
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {t.status}
                      </span>
                      {(t.unreadCount ?? 0) > 0 && (
                        <span className="rounded-full bg-gfe-navy px-1.5 py-0.5 text-[10px] font-bold text-white">
                          {t.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                  {isIncomingPending && (
                    <div className="mt-2 flex gap-2" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => void respond(t.id, 'APPROVED')}
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        <Check className="h-3 w-3" /> Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => void respond(t.id, 'REJECTED')}
                        className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                      >
                        <X className="h-3 w-3" /> Decline
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Conversation Pane */}
        <div className="gfe-card lg:col-span-2 flex flex-col overflow-hidden">
          {!active ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-slate-400">
              <MessageSquare className="h-10 w-10 mb-2 opacity-40" />
              <p className="text-sm">Select a conversation to view messages.</p>
            </div>
          ) : (
            <>
              <div className="border-b border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-gfe-navy">
                    {active.thread.requesterName} ↔ {active.thread.recipientName}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Status: <strong>{active.thread.status}</strong>
                    {active.thread.isMonitorView && ' • Read-Only HR/Admin Monitor View'}
                  </div>
                </div>
                {active.thread.status === 'PENDING' &&
                  active.thread.recipientId === currentUser?.id && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void respond(active.thread.id, 'APPROVED')}
                        className="gfe-btn-primary text-xs py-1 px-3 bg-emerald-600 hover:bg-emerald-700"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => void respond(active.thread.id, 'REJECTED')}
                        className="gfe-btn-secondary text-xs py-1 px-3 text-rose-600 border-rose-200"
                      >
                        Decline
                      </button>
                    </div>
                  )}
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[420px]">
                {active.messages.map((m) => {
                  const isMine = m.senderId === currentUser?.id;
                  return (
                    <div key={m.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                      <div className="text-[10px] text-slate-500 mb-0.5 px-1">
                        {m.senderName} • {formatIstDate(m.createdAt)} {formatIstTime(m.createdAt)}
                      </div>
                      <div
                        className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm whitespace-pre-wrap break-words ${
                          isMine
                            ? 'bg-gfe-navy text-white rounded-br-sm'
                            : 'bg-slate-100 text-slate-900 rounded-bl-sm'
                        }`}
                      >
                        {m.content}
                      </div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              {active.thread.isParticipant && active.thread.status === 'APPROVED' ? (
                <form onSubmit={sendChatMessage} className="border-t border-slate-200 p-3 flex gap-2">
                  <input
                    className="gfe-input flex-1 text-sm"
                    placeholder="Type a message..."
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    disabled={sending}
                  />
                  <button type="submit" disabled={sending || !draft.trim()} className="gfe-btn-primary text-xs px-4">
                    <Send className="h-4 w-4" /> Send
                  </button>
                </form>
              ) : (
                <div className="border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500 text-center">
                  {active.thread.isMonitorView
                    ? 'Monitoring mode — HR & Super Admin can view all messages read-only.'
                    : active.thread.status === 'PENDING'
                      ? 'Messaging is locked until the recipient accepts the message request.'
                      : 'This message request was declined.'}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* New Message Request Modal */}
      {newOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form onSubmit={sendRequest} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gfe-navy">Send Message Request</h3>
              <button type="button" onClick={() => setNewOpen(false)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Select Colleague *</label>
                <select
                  className="gfe-input"
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  required
                >
                  <option value="">-- Choose employee --</option>
                  {directory.map((u) => (
                    <option key={u.userId} value={u.userId}>
                      {u.fullName} {u.employeeCode ? `(${u.employeeCode})` : ''} — {u.department}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Intro Message (Optional)</label>
                <textarea
                  className="gfe-input"
                  rows={2}
                  placeholder="Hi, I'd like to discuss..."
                  value={initialMsg}
                  onChange={(e) => setInitialMsg(e.target.value)}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNewOpen(false)} className="gfe-btn-secondary text-xs">
                Cancel
              </button>
              <button type="submit" className="gfe-btn-primary text-xs">
                <Send className="h-3.5 w-3.5" /> Send Request
              </button>
            </div>
          </form>
        </div>
      )}
    </ErpShell>
  );
}
