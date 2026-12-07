import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  CheckCircle2,
  MessageSquare,
  Pin,
  Plus,
  Search,
  Send,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import {
  Course,
  CourseModule,
  DiscussionThread,
  Enrollment,
  PaymentRecordClient,
  ThreadCategory,
  ThreadReply,
} from '../types/lms';
import {
  createDiscussionThread,
  createThreadReply,
  deleteThread,
  markAcceptedReply,
  subscribeThreadReplies,
  toggleReplyUpvote,
  toggleThreadPinned,
  toggleThreadResolved,
  toggleThreadUpvote,
} from '../services/lmsService';
import { PaymentLockGate } from './PaymentLockGate';

interface DiscussionForumViewProps {
  user: User;
  course: Course;
  modules: CourseModule[];
  threads: DiscussionThread[];
  enrollment: Enrollment | null;
  isInstructor: boolean;
  coursePaid: boolean;
  payments: PaymentRecordClient[];
  xenditConfigured: boolean;
  onRefreshPayments: () => Promise<void>;
  onEnroll: () => Promise<void>;
}

const CATEGORIES: ThreadCategory[] = [
  'Tanya Jawab',
  'Diskusi Materi',
  'Tugas & Kuis',
  'Pengumuman',
];

export const DiscussionForumView: React.FC<DiscussionForumViewProps> = ({
  user,
  course,
  modules,
  threads,
  enrollment,
  isInstructor,
  coursePaid,
  payments,
  xenditConfigured,
  onRefreshPayments,
  onEnroll,
}) => {
  const [selectedThreadId, setSelectedThreadId] = useState<string>('');
  const [replies, setReplies] = useState<ThreadReply[]>([]);
  const [statusFilter, setStatusFilter] = useState<'semua' | 'terbuka' | 'terjawab' | 'disematkan'>('semua');
  const [categoryFilter, setCategoryFilter] = useState<'Semua' | ThreadCategory>('Semua');
  const [searchQuery, setSearchQuery] = useState('');

  // New thread modal
  const [showNewThread, setShowNewThread] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newCategory, setNewCategory] = useState<ThreadCategory>('Tanya Jawab');
  const [newModuleTitle, setNewModuleTitle] = useState('');
  const [newPinned, setNewPinned] = useState(false);
  const [creatingThread, setCreatingThread] = useState(false);
  const [threadError, setThreadError] = useState('');

  // Reply composer
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return threads.filter((t) => {
      if (statusFilter === 'terbuka' && t.isResolved) return false;
      if (statusFilter === 'terjawab' && !t.isResolved) return false;
      if (statusFilter === 'disematkan' && !t.isPinned) return false;
      if (categoryFilter !== 'Semua' && t.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.body.toLowerCase().includes(q) ||
        t.authorName.toLowerCase().includes(q)
      );
    });
  }, [threads, statusFilter, categoryFilter, searchQuery]);

  useEffect(() => {
    if (filteredThreads.length > 0 && !filteredThreads.some((t) => t.id === selectedThreadId)) {
      setSelectedThreadId(filteredThreads[0].id);
    }
  }, [filteredThreads, selectedThreadId]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === selectedThreadId) || filteredThreads[0] || null,
    [threads, filteredThreads, selectedThreadId]
  );

  useEffect(() => {
    if (!activeThread) {
      setReplies([]);
      return;
    }
    const unsub = subscribeThreadReplies(course.id, activeThread.id, setReplies);
    return () => unsub();
  }, [course.id, activeThread?.id]);

  const handleCreateThread = async (e: React.FormEvent) => {
    e.preventDefault();
    setThreadError('');
    if (newTitle.trim().length < 3) {
      setThreadError('Judul topik minimal 3 karakter.');
      return;
    }
    if (newBody.trim().length < 5) {
      setThreadError('Isi pertanyaan atau diskusi minimal 5 karakter.');
      return;
    }

    setCreatingThread(true);
    try {
      if (!enrollment && !isInstructor) {
        await onEnroll();
      }
      const createdId = await createDiscussionThread(
        course,
        user,
        {
          title: newTitle,
          body: newBody,
          category: newCategory,
          moduleTitle: newModuleTitle,
          isPinned: newPinned,
        },
        isInstructor
      );
      setNewTitle('');
      setNewBody('');
      setNewModuleTitle('');
      setNewPinned(false);
      setShowNewThread(false);
      setSelectedThreadId(createdId);
    } catch (err) {
      setThreadError(err instanceof Error ? err.message : 'Gagal membuat topik.');
    } finally {
      setCreatingThread(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || replyText.trim().length === 0) return;
    setSendingReply(true);
    try {
      if (!enrollment && !isInstructor) {
        await onEnroll();
      }
      await createThreadReply(course, activeThread, user, replyText);
      setReplyText('');
    } finally {
      setSendingReply(false);
    }
  };

  const handleDeleteActiveThread = async () => {
    if (!activeThread) return;
    await deleteThread(course.id, activeThread.id);
    setSelectedThreadId('');
  };

  const isLockedPaidCourse =
    course.coursePrice > 0 && !isInstructor && !coursePaid;

  if (isLockedPaidCourse) {
    return (
      <PaymentLockGate
        user={user}
        course={course}
        paymentType="course"
        amount={course.coursePrice}
        pendingPayments={payments}
        xenditConfigured={xenditConfigured}
        onPaymentVerified={onRefreshPayments}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Forum Filter Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'semua', label: 'Semua' },
                { id: 'terbuka', label: 'Belum Terjawab' },
                { id: 'terjawab', label: 'Terjawab' },
                { id: 'disematkan', label: 'Disematkan' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setStatusFilter(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === item.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter kategori diskusi"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'Semua' | ThreadCategory)}
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-700"
          >
            <option value="Semua">Semua Kategori</option>
            {CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari topik diskusi..."
              className="pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 w-56"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowNewThread(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Buat Topik Diskusi
          </button>
        </div>
      </div>

      {/* Two-pane Forum Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Thread List */}
        <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
          {filteredThreads.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <MessageSquare className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-sm font-medium text-slate-800">Belum Ada Topik Diskusi</p>
              <p className="text-xs text-slate-500">
                Mulai diskusi pertama untuk bertanya tentang materi atau kuis kelas ini.
              </p>
            </div>
          ) : (
            filteredThreads.map((thread) => {
              const isSelected = activeThread?.id === thread.id;
              return (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() => setSelectedThreadId(thread.id)}
                  className={`w-full text-left p-4 transition-colors space-y-2 cursor-pointer ${
                    isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    <span>{thread.category}</span>
                    {thread.isPinned && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-[#1D4ED8] font-medium">
                          <Pin className="w-3 h-3" />
                          Disematkan
                        </span>
                      </>
                    )}
                    {thread.isResolved && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-[#059669] font-medium">
                          <CheckCircle2 className="w-3 h-3" />
                          Terjawab
                        </span>
                      </>
                    )}
                  </div>

                  <h3 className="font-display text-sm font-bold text-slate-900 leading-snug">
                    {thread.title}
                  </h3>

                  <p className="text-xs text-slate-600 line-clamp-2">{thread.body}</p>

                  <div className="flex items-center justify-between text-xs text-slate-500 pt-1 tabular-nums">
                    <span>{thread.authorName}</span>
                    <span>
                      {thread.upvoterIds.length} dukungan · {thread.replyCount} balasan
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </aside>

        {/* Thread Detail & Real-time Replies */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          {!activeThread ? (
            <div className="py-12 text-center space-y-2">
              <MessageSquare className="w-8 h-8 text-slate-400 mx-auto" />
              <h3 className="font-display text-lg font-semibold text-slate-900">
                Pilih Topik Diskusi
              </h3>
              <p className="text-sm text-slate-500">
                Pilih utas di sebelah kiri untuk membaca detail dan berpartisipasi dalam diskusi.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-4 pb-6 border-b border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    <span className="font-medium text-slate-700">{activeThread.category}</span>
                    {activeThread.moduleTitle && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Modul: {activeThread.moduleTitle}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>Oleh {activeThread.authorName}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {isInstructor && (
                      <button
                        type="button"
                        onClick={() =>
                          toggleThreadPinned(course.id, activeThread.id, !activeThread.isPinned)
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer"
                      >
                        <Pin className="w-3.5 h-3.5" />
                        {activeThread.isPinned ? 'Lepas Sematan' : 'Sematkan'}
                      </button>
                    )}

                    {(isInstructor || activeThread.authorId === user.uid) && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            toggleThreadResolved(
                              course.id,
                              activeThread.id,
                              !activeThread.isResolved
                            )
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border rounded-lg cursor-pointer ${
                            activeThread.isResolved
                              ? 'border-emerald-200 bg-emerald-50 text-[#059669]'
                              : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {activeThread.isResolved ? 'Terjawab' : 'Tandai Terjawab'}
                        </button>
                        <button
                          type="button"
                          onClick={handleDeleteActiveThread}
                          aria-label="Hapus topik"
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <h2 className="font-display text-xl font-bold text-slate-900 leading-snug">
                  {activeThread.title}
                </h2>

                <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line max-w-[70ch]">
                  {activeThread.body}
                </p>

                <div className="pt-2 flex items-center gap-4">
                  <button
                    type="button"
                    onClick={async () => {
                      if (!enrollment && !isInstructor) await onEnroll();
                      await toggleThreadUpvote(course.id, activeThread, user.uid);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-lg transition-colors cursor-pointer ${
                      activeThread.upvoterIds.includes(user.uid)
                        ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8]'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <ThumbsUp className="w-3.5 h-3.5" />
                    <span className="tabular-nums">
                      Dukung ({activeThread.upvoterIds.length})
                    </span>
                  </button>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {replies.length} balasan
                  </span>
                </div>
              </div>

              {/* Replies List */}
              <div className="space-y-4">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Balasan Diskusi
                </h3>

                {replies.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">
                    Belum ada balasan. Jadilah yang pertama menanggapi topik ini.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {replies.map((reply) => {
                      const canAccept = isInstructor || activeThread.authorId === user.uid;
                      return (
                        <div key={reply.id} className="py-4 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 text-slate-500">
                              <span className="font-semibold text-slate-900">
                                {reply.authorName}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  reply.authorRoleLabel === 'Pengajar'
                                    ? 'text-[#1D4ED8] font-medium'
                                    : 'text-slate-600'
                                }
                              >
                                {reply.authorRoleLabel}
                              </span>
                              {reply.isAcceptedAnswer && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1 text-[#059669] font-semibold">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Jawaban Terbaik
                                  </span>
                                </>
                              )}
                            </div>

                            {canAccept && (
                              <button
                                type="button"
                                onClick={() =>
                                  markAcceptedReply(
                                    course.id,
                                    activeThread.id,
                                    reply.id,
                                    !reply.isAcceptedAnswer
                                  )
                                }
                                className="text-xs text-slate-500 hover:text-[#059669] font-medium cursor-pointer"
                              >
                                {reply.isAcceptedAnswer
                                  ? 'Batal Jawaban Terbaik'
                                  : 'Tandai Jawaban Terbaik'}
                              </button>
                            )}
                          </div>

                          <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                            {reply.body}
                          </p>

                          <div>
                            <button
                              type="button"
                              onClick={async () => {
                                if (!enrollment && !isInstructor) await onEnroll();
                                await toggleReplyUpvote(
                                  course.id,
                                  activeThread.id,
                                  reply,
                                  user.uid
                                );
                              }}
                              className={`inline-flex items-center gap-1 text-xs font-medium cursor-pointer ${
                                reply.upvoterIds.includes(user.uid)
                                  ? 'text-[#1D4ED8]'
                                  : 'text-slate-500 hover:text-slate-800'
                              }`}
                            >
                              <ThumbsUp className="w-3.5 h-3.5" />
                              <span className="tabular-nums">{reply.upvoterIds.length}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Reply Composer */}
              <form onSubmit={handleSendReply} className="pt-4 border-t border-slate-200 space-y-3">
                <label
                  htmlFor="forum-reply-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Tulis Balasan Anda
                </label>
                <textarea
                  id="forum-reply-input"
                  rows={3}
                  required
                  maxLength={4000}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Bagikan jawaban, referensi, atau tanggapan Anda..."
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={sendingReply || replyText.trim().length === 0}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {sendingReply ? 'Mengirim...' : 'Kirim Balasan'}
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>

      {/* Create Thread Modal */}
      {showNewThread && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-lg font-bold text-slate-900">
                Buat Topik Diskusi Baru
              </h3>
              <button
                type="button"
                onClick={() => setShowNewThread(false)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateThread} className="space-y-4">
              {threadError && (
                <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  {threadError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Judul Topik
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Contoh: Cara menguji aturan akses koleksi subdokumen"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kategori
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as ThreadCategory)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Terkait Modul (Opsional)
                  </label>
                  <select
                    value={newModuleTitle}
                    onChange={(e) => setNewModuleTitle(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Umum (Semua Modul)</option>
                    {modules.map((m) => (
                      <option key={m.id} value={m.title}>
                        {m.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Isi Pertanyaan / Diskusi
                </label>
                <textarea
                  required
                  rows={4}
                  maxLength={5000}
                  value={newBody}
                  onChange={(e) => setNewBody(e.target.value)}
                  placeholder="Uraikan pertanyaan atau gagasan Anda secara rinci..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {isInstructor && (
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newPinned}
                    onChange={(e) => setNewPinned(e.target.checked)}
                    className="accent-[#1D4ED8]"
                  />
                  Sematkan topik di bagian atas forum
                </label>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowNewThread(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={creatingThread}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
                >
                  {creatingThread ? 'Mengirim...' : 'Terbitkan Topik'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
