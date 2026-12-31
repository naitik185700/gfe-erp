'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Check,
  Crown,
  Eye,
  MessageSquare,
  Plus,
  Send,
  Shield,
  User,
  Users,
  X,
} from 'lucide-react';
import { ErpShell } from '@/components/ErpShell';
import { API_URL, WS_URL, apiFetch, getAccessToken, getStoredUser } from '@/lib/api';
import { formatIstDate, formatIstTime } from '@/lib/timers';

interface DirectoryUser {
  userId: string;
  email: string;
  fullName: string;
  employeeCode: string;
  designation: string;
  department: string;
  role?: string;
}

interface ColleagueProfile {
  userId: string;
  fullName: string;
  employeeCode: string;
  designation: string;
  status: string;
  employmentType: string;
  department: string;
  team: string;
  office: string;
  shift: string;
}

interface ThreadSummary {
  id: string;
  isGroup?: boolean;
  groupName?: string | null;
  groupAdmin?: DirectoryUser | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  requesterId?: string | null;
  recipientId?: string | null;
  requester?: DirectoryUser | null;
  recipient?: DirectoryUser | null;
  members?: DirectoryUser[];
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
    isGroup: boolean;
    groupName?: string | null;
    groupAdmin?: DirectoryUser | null;
    members: DirectoryUser[];
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    requesterId?: string | null;
    recipientId?: string | null;
    isParticipant: boolean;
    isMonitorView: boolean;
    requesterName?: string | null;
    recipientName?: string | null;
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

  const [view, setView] = useState<'my' | 'people' | 'monitor'>('my');
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [monitorThreads, setMonitorThreads] = useState<ThreadSummary[]>([]);
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [active, setActive] = useState<ActiveConversation | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  // Modals
  const [newOpen, setNewOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [initialMsg, setInitialMsg] = useState('');

  const [groupOpen, setGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupMembers, setGroupMembers] = useState<string[]>([]);

  const [viewingProfile, setViewingProfile] = useState<ColleagueProfile | null>(null);
  const [viewingPhotoUrl, setViewingPhotoUrl] = useState<string | null>(null);

  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadThreads = () => {
    apiFetch<ThreadSummary[]>('/chat/threads').then(setThreads).catch(() => {});
    apiFetch<DirectoryUser[]>('/chat/directory').then(setDirectory).catch(() => {});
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

  const openColleagueProfile = async (userId: string) => {
    setError('');
    try {
      const profile = await apiFetch<ColleagueProfile>(`/chat/colleagues/${userId}`);
      setViewingProfile(profile);
      setViewingPhotoUrl(null);
      const token = getAccessToken();
      const res = await fetch(`${API_URL}/chat/colleagues/${userId}/photo`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (res.ok) {
        const blob = await res.blob();
        setViewingPhotoUrl(URL.createObjectURL(blob));
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const closeProfileModal = () => {
    if (viewingPhotoUrl) URL.revokeObjectURL(viewingPhotoUrl);
    setViewingPhotoUrl(null);
    setViewingProfile(null);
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
      setSelectedUserId('');
      setInitialMsg('');
      setMsg('Message request sent. You can chat once they accept.');
      loadThreads();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const toggleGroupMember = (userId: string) => {
    setGroupMembers((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const createGroup = async (e: FormEvent) => {
    e.preventDefault();
    if (!groupName.trim() || groupMembers.length === 0) return;
    setError('');
    setMsg('');
    try {
      const created = await apiFetch<{ id: string }>('/chat/groups', {
        method: 'POST',
        body: JSON.stringify({ groupName: groupName.trim(), memberUserIds: groupMembers }),
      });
      setGroupOpen(false);
      setGroupName('');
      setGroupMembers([]);
      setMsg('Group chat created.');
      setView('my');
      loadThreads();
      void openThread(created.id);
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
    <ErpShell title="Messages" subtitle="Direct messages & team group chats">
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
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => { setView('my'); setActive(null); }}
            className={view === 'my' ? 'gfe-btn-primary text-xs' : 'gfe-btn-secondary text-xs'}
          >
            <MessageSquare className="h-3.5 w-3.5" /> Chats ({threads.length})
          </button>
          <button
            type="button"
            onClick={() => { setView('people'); setActive(null); }}
            className={view === 'people' ? 'gfe-btn-primary text-xs' : 'gfe-btn-secondary text-xs'}
          >
            <User className="h-3.5 w-3.5" /> People ({directory.length})
          </button>
          {isHrOrAdmin && (
            <button
              type="button"
              onClick={() => { setView('monitor'); setActive(null); }}
              className={view === 'monitor' ? 'gfe-btn-primary text-xs' : 'gfe-btn-secondary text-xs'}
            >
              <Eye className="h-3.5 w-3.5" /> Monitor ({monitorThreads.length})
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setGroupOpen(true)} className="gfe-btn-secondary text-xs">
            <Users className="h-3.5 w-3.5" /> New Group
          </button>
          <button type="button" onClick={() => setNewOpen(true)} className="gfe-btn-primary text-xs">
            <Plus className="h-3.5 w-3.5" /> Message Request
          </button>
        </div>
      </div>

      {view === 'people' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {directory.map((u) => (
            <div key={u.userId} className="gfe-card p-4 flex flex-col gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-11 w-11 rounded-full bg-gfe-navy text-white flex items-center justify-center font-bold shrink-0">
                  {u.fullName.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-sm text-gfe-navy truncate">{u.fullName}</div>
                  <div className="text-xs text-slate-500 truncate">{u.designation} • {u.department}</div>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void openColleagueProfile(u.userId)}
                  className="gfe-btn-secondary text-xs flex-1 py-1.5"
                >
                  <User className="h-3.5 w-3.5" /> View Profile
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedUserId(u.userId);
                    setNewOpen(true);
                  }}
                  className="gfe-btn-primary text-xs flex-1 py-1.5"
                >
                  <MessageSquare className="h-3.5 w-3.5" /> Request Chat
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 min-h-[500px]">
          {/* Thread List */}
          <div className="gfe-card overflow-hidden flex flex-col">
            <div className="border-b border-slate-200 px-4 py-3 text-xs font-bold uppercase text-slate-500 flex items-center justify-between">
              <span>{view === 'monitor' ? 'All Chats & Groups' : 'Requests & Chats'}</span>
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
                    ? 'No conversations recorded yet.'
                    : 'No chats yet. Start a message request or create a group.'}
                </div>
              )}
              {displayList.map((t) => {
                const isIncomingPending =
                  view === 'my' && !t.isGroup && t.status === 'PENDING' && t.recipientId === currentUser?.id;
                const title = t.isGroup
                  ? t.groupName || 'Group Chat'
                  : view === 'monitor'
                    ? `${t.requester?.fullName || '—'} ↔ ${t.recipient?.fullName || '—'}`
                    : t.requester?.userId === currentUser?.id
                      ? t.recipient?.fullName || '—'
                      : t.requester?.fullName || '—';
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
                        <div className="text-sm font-semibold text-slate-900 truncate flex items-center gap-1.5">
                          {t.isGroup && <Users className="h-3.5 w-3.5 text-gfe-gold shrink-0" />}
                          <span className="truncate">{title}</span>
                        </div>
                        {t.isGroup && t.groupAdmin && (
                          <div className="text-[10px] text-amber-700 flex items-center gap-1 mt-0.5">
                            <Crown className="h-3 w-3" /> Admin: {t.groupAdmin.fullName}
                          </div>
                        )}
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {t.latestMessage?.content || 'No messages yet'}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                            t.isGroup
                              ? 'bg-indigo-100 text-indigo-700'
                              : t.status === 'APPROVED'
                                ? 'bg-emerald-100 text-emerald-700'
                                : t.status === 'REJECTED'
                                  ? 'bg-rose-100 text-rose-700'
                                  : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {t.isGroup ? 'GROUP' : t.status}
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
                    <div className="text-sm font-bold text-gfe-navy flex items-center gap-2">
                      {active.thread.isGroup ? (
                        <>
                          <Users className="h-4 w-4 text-gfe-gold" />
                          <span>{active.thread.groupName}</span>
                        </>
                      ) : (
                        <span>
                          {active.thread.requesterName} ↔ {active.thread.recipientName}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {active.thread.isGroup ? (
                        <>
                          Admin: <strong className="text-amber-700">{active.thread.groupAdmin?.fullName || '—'}</strong> •{' '}
                          {active.thread.members.length} members
                        </>
                      ) : (
                        <>Status: <strong>{active.thread.status}</strong></>
                      )}
                      {active.thread.isMonitorView && ' • Read-Only Monitor View'}
                    </div>
                  </div>
                </div>

                {active.thread.isGroup && active.thread.members.length > 0 && (
                  <div className="border-b border-slate-100 bg-slate-50 px-5 py-2 flex flex-wrap gap-1.5 text-[11px]">
                    {active.thread.members.map((m) => (
                      <button
                        key={m.userId}
                        type="button"
                        onClick={() => void openColleagueProfile(m.userId)}
                        className="inline-flex items-center gap-1 rounded-full bg-white border border-slate-200 px-2 py-0.5 hover:border-gfe-navy"
                      >
                        {m.role === 'ADMIN' && <Crown className="h-2.5 w-2.5 text-amber-600" />}
                        <span>{m.fullName}</span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[400px]">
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

                {active.thread.isParticipant && (active.thread.isGroup || active.thread.status === 'APPROVED') ? (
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
                      ? 'Read-only monitor view.'
                      : active.thread.status === 'PENDING'
                        ? 'Messaging unlocks once the request is accepted.'
                        : 'This request was declined.'}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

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
                <select className="gfe-input" value={selectedUserId} onChange={(e) => setSelectedUserId(e.target.value)} required>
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
                <textarea className="gfe-input" rows={2} placeholder="Hi, I'd like to discuss..." value={initialMsg} onChange={(e) => setInitialMsg(e.target.value)} />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNewOpen(false)} className="gfe-btn-secondary text-xs">Cancel</button>
              <button type="submit" className="gfe-btn-primary text-xs"><Send className="h-3.5 w-3.5" /> Send Request</button>
            </div>
          </form>
        </div>
      )}

      {/* New Group Modal */}
      {groupOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form onSubmit={createGroup} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gfe-navy">Create Group Chat</h3>
              <button type="button" onClick={() => setGroupOpen(false)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Group Name *</label>
                <input className="gfe-input" placeholder="e.g. Sales Team" value={groupName} onChange={(e) => setGroupName(e.target.value)} required />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Select Members ({groupMembers.length}) *</label>
                <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                  {directory.map((u) => (
                    <label key={u.userId} className="flex items-center gap-2.5 px-3 py-2 cursor-pointer hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={groupMembers.includes(u.userId)}
                        onChange={() => toggleGroupMember(u.userId)}
                        className="rounded border-slate-300"
                      />
                      <span className="truncate font-medium text-slate-800">{u.fullName}</span>
                      <span className="ml-auto text-[10px] text-slate-400">{u.department}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setGroupOpen(false)} className="gfe-btn-secondary text-xs">Cancel</button>
              <button type="submit" disabled={!groupName.trim() || groupMembers.length === 0} className="gfe-btn-primary text-xs">
                <Users className="h-3.5 w-3.5" /> Create Group
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Public Colleague Work Profile Modal (No Personal Info) */}
      {viewingProfile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl space-y-4 text-center">
            <div className="flex justify-end">
              <button onClick={closeProfileModal} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="-mt-6 mx-auto h-20 w-20 rounded-full bg-gfe-navy text-white overflow-hidden flex items-center justify-center text-2xl font-bold border-4 border-white shadow">
              {viewingPhotoUrl ? (
                <img src={viewingPhotoUrl} alt={viewingProfile.fullName} className="h-full w-full object-cover" />
              ) : (
                viewingProfile.fullName.slice(0, 1).toUpperCase()
              )}
            </div>
            <div>
              <h3 className="text-lg font-bold text-gfe-navy">{viewingProfile.fullName}</h3>
              <p className="text-xs text-slate-500">{viewingProfile.designation} • {viewingProfile.employeeCode}</p>
            </div>
            <div className="grid grid-cols-2 gap-2 text-left text-xs">
              <div className="rounded-lg bg-slate-50 p-2.5"><div className="text-slate-500">Department</div><strong>{viewingProfile.department}</strong></div>
              <div className="rounded-lg bg-slate-50 p-2.5"><div className="text-slate-500">Team</div><strong>{viewingProfile.team}</strong></div>
              <div className="rounded-lg bg-slate-50 p-2.5"><div className="text-slate-500">Office</div><strong>{viewingProfile.office}</strong></div>
              <div className="rounded-lg bg-slate-50 p-2.5"><div className="text-slate-500">Shift</div><strong>{viewingProfile.shift}</strong></div>
            </div>
          </div>
        </div>
      )}
    </ErpShell>
  );
}
