import { useEffect, useMemo, useState } from 'react';
import { Mail, MailCheck, MailOpen, Search, Trash2 } from 'lucide-react';
import { deleteContactMessageById, markMessageRead } from '../../lib/cmsService';
import type { ContactMessage } from '../../types/cms';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';

interface AdminMessagesViewProps {
  messages: ContactMessage[];
  initialFilter?: 'all' | 'unread' | 'read';
  onClearInitialFilter?: () => void;
  onRefresh: () => Promise<void>;
}

export function AdminMessagesView({
  messages,
  initialFilter,
  onClearInitialFilter,
  onRefresh,
}: AdminMessagesViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread' | 'read'>(initialFilter || 'all');

  useEffect(() => {
    if (!initialFilter) return;
    setFilter(initialFilter);
    onClearInitialFilter?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFilter]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ContactMessage | null>(null);
  const [deleting, setDeleting] = useState(false);

  const unreadCount = messages.filter((m) => !m.read).length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return messages.filter((m) => {
      if (filter === 'unread' && m.read) return false;
      if (filter === 'read' && !m.read) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.subject.toLowerCase().includes(q) ||
        m.message.toLowerCase().includes(q)
      );
    });
  }, [messages, filter, search]);

  const handleToggleRead = async (msg: ContactMessage) => {
    setError(null);
    setNotice(null);
    try {
      await markMessageRead(msg.id, !msg.read);
      await onRefresh();
      setNotice(`Marked message from ${msg.name} as ${!msg.read ? 'read' : 'unread'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update message status.');
    }
  };

  const executeDelete = async () => {
    if (!pendingDelete) return;
    const msg = pendingDelete;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      await deleteContactMessageById(msg.id);
      await onRefresh();
      setPendingDelete(null);
      setNotice(`Deleted message from ${msg.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete message.');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="font-serif text-3xl font-semibold text-[#34312F]">Contact Messages</h1>
        <p className="text-sm text-[#6B645E] mt-1">
          Reader questions and editorial inquiries ({unreadCount} unread).
        </p>
      </div>

      {error && (
        <div className="p-3.5 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36]">
          {notice}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#8C715B] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search messages by sender, subject, or content..."
            className="w-full pl-10 pr-4 py-2 bg-white border border-[#DFD5CA] rounded-lg text-sm"
          />
        </div>
        <div className="inline-flex bg-white border border-[#DFD5CA] rounded-lg p-1 text-xs">
          {(['all', 'unread', 'read'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 rounded capitalize cursor-pointer ${
                filter === tab
                  ? 'bg-[#34312F] text-white font-medium'
                  : 'text-[#5E5751] hover:text-[#34312F]'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {filtered.length > 0 ? (
        <div className="space-y-4">
          {filtered.map((msg) => (
            <div
              key={msg.id}
              className={`border rounded-xl p-6 ${
                msg.read ? 'bg-white border-[#EAE1D8]' : 'bg-[#F4E8E5]/50 border-[#E2C9C2]'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
                <div>
                  <h2 className="font-serif text-xl font-semibold text-[#34312F]">{msg.subject}</h2>
                  <p className="text-xs text-[#7B736C] mt-0.5">
                    From <span className="font-medium text-[#34312F]">{msg.name}</span> ({msg.email}) ·{' '}
                    <span>{msg.read ? 'Read' : 'Unread'}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <a
                    href={`mailto:${encodeURIComponent(msg.email)}?subject=${encodeURIComponent(`Re: ${msg.subject}`)}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-[#34312F] hover:bg-[#FAF7F4]"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Reply</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => handleToggleRead(msg)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
                  >
                    {msg.read ? <MailOpen className="w-3.5 h-3.5" /> : <MailCheck className="w-3.5 h-3.5" />}
                    <span>{msg.read ? 'Mark Unread' : 'Mark Read'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDelete(msg)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-red-700 hover:bg-white rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
              <p className="text-sm text-[#4A4643] leading-relaxed whitespace-pre-wrap">{msg.message}</p>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-10 text-center text-sm text-[#7B736C]">
          No contact inquiries match your filters.
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete message?"
        description={`Delete inquiry from "${pendingDelete?.name || ''}"? This cannot be undone.`}
        confirmLabel="Delete message"
        busy={deleting}
        onConfirm={executeDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
