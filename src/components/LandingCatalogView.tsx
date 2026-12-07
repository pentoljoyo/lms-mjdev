import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  KeyRound,
  Lock,
  LogOut,
  MessageSquare,
  Plus,
  Search,
  Share2,
  SlidersHorizontal,
  UserCog,
  Video,
} from 'lucide-react';
import { Course, CourseCategory, UserProfile } from '../types/lms';
import { formatIdr } from '../utils/formatCurrency';
import { normalizeGoogleDriveImageUrl } from '../utils/certificateTheme';
import { AccountModalSection } from './AccountProfileAdminModal';

interface LandingCatalogViewProps {
  appName: string;
  user: User | null;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  pendingApprovalCount?: number;
  courses: Course[];
  coursesLoading: boolean;
  enrolledCourseIds: Set<string>;
  seeding: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenAccountModal: (section?: AccountModalSection) => void;
  onOpenAdminDashboard?: () => void;
  onSelectCourse: (courseId: string, destination?: 'kelas' | 'penilaian' | 'forum' | 'sertifikat') => void;
  onJoinByCode?: (code: string) => Promise<{ course: Course; status: 'joined' | 'opened' | 'payment_required' }>;
  onEnrollCourse: (course: Course) => Promise<void>;
  onSeedSampleCourses: () => Promise<void>;
  onOpenCreateCourse: () => void;
}

const CATEGORIES: ('Semua' | CourseCategory)[] = [
  'Semua',
  'Rekayasa Perangkat Lunak',
  'Sains Data',
  'Desain Sistem',
  'Manajemen Proyek',
  'Umum',
];

export const LandingCatalogView: React.FC<LandingCatalogViewProps> = ({
  appName,
  user,
  userProfile,
  isAdmin,
  pendingApprovalCount = 0,
  courses,
  coursesLoading,
  enrolledCourseIds,
  seeding,
  onSignIn,
  onSignOut,
  onOpenAccountModal,
  onOpenAdminDashboard,
  onSelectCourse,
  onJoinByCode,
  onEnrollCourse,
  onSeedSampleCourses,
  onOpenCreateCourse,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'Semua' | CourseCategory>('Semua');
  const [scopeFilter, setScopeFilter] = useState<'semua' | 'diikuti' | 'dikelola'>('diikuti');
  const [enrollingId, setEnrollingId] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [profilePhotoBroken, setProfilePhotoBroken] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joiningByCode, setJoiningByCode] = useState(false);
  const [joinCodeError, setJoinCodeError] = useState('');
  const [copiedCourseId, setCopiedCourseId] = useState<string | null>(null);

  const effectiveDisplayName =
    userProfile?.displayName || user?.displayName || 'Pengguna Akademik';
  const effectivePhotoUrl = userProfile?.photoURL ?? user?.photoURL ?? '';
  const effectiveBio = userProfile?.bio || '';

  const isSearchingAcrossCatalog =
    scopeFilter === 'diikuti' && searchQuery.trim().length > 0;

  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return courses.filter((c) => {
      if (selectedCategory !== 'Semua' && c.category !== selectedCategory) return false;
      const isRegistered =
        enrolledCourseIds.has(c.id) || (user ? c.instructorId === user.uid : false);
      // When searching, include unenrolled public classes so participants can discover new classes.
      if (scopeFilter === 'diikuti' && !q && !isRegistered) return false;
      if (scopeFilter === 'dikelola' && user && c.instructorId !== user.uid) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        c.instructorName.toLowerCase().includes(q)
      );
    });
  }, [courses, selectedCategory, scopeFilter, searchQuery, enrolledCourseIds, user]);

  const totalModules = courses.reduce((sum, c) => sum + (c.moduleCount || 0), 0);
  const totalQuizzes = courses.reduce((sum, c) => sum + (c.quizCount || 0), 0);
  const liveCount = courses.filter((c) => c.liveSessionActive).length;

  const handleEnroll = async (course: Course) => {
    setEnrollingId(course.id);
    try {
      await onEnrollCourse(course);
    } finally {
      setEnrollingId(null);
    }
  };

  const handleJoinCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onJoinByCode) return;
    setJoinCodeError('');
    setJoiningByCode(true);
    try {
      await onJoinByCode(joinCodeInput);
      setJoinCodeInput('');
    } catch (err) {
      setJoinCodeError(
        err instanceof Error ? err.message : 'Gagal bergabung menggunakan kode kelas.'
      );
    } finally {
      setJoiningByCode(false);
    }
  };

  const handleShareCourseLink = async (course: Course) => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?course_id=${encodeURIComponent(
      course.id
    )}&join_code=${encodeURIComponent(course.code)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedCourseId(course.id);
      window.setTimeout(() => {
        setCopiedCourseId((prev) => (prev === course.id ? null : prev));
      }, 2500);
    } catch {
      // Clipboard fallback omitted intentionally
    }
  };

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-10">
      {/* Signed-in user context strip */}
      {user && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="flex items-center gap-3 min-w-0">
            {effectivePhotoUrl && !profilePhotoBroken ? (
              <img
                src={effectivePhotoUrl}
                alt={effectiveDisplayName}
                referrerPolicy="no-referrer"
                onError={() => setProfilePhotoBroken(true)}
                className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm font-semibold shrink-0">
                {effectiveDisplayName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 truncate">
                {effectiveDisplayName}
              </p>
              <p className="text-xs text-slate-500 truncate">
                {user.email} · {enrolledCourseIds.size} kelas diikuti
                {effectiveBio ? ` · ${effectiveBio}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 shrink-0">
            {isAdmin && courses.length === 0 && !coursesLoading && (
              <button
                type="button"
                onClick={onSeedSampleCourses}
                disabled={seeding}
                className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                {seeding ? 'Memuat Kelas Contoh...' : 'Muat 3 Kelas Contoh'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenAccountModal('profile')}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserCog className="w-3.5 h-3.5 text-[#1D4ED8]" />
              Edit Profil
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() =>
                  onOpenAdminDashboard
                    ? onOpenAdminDashboard()
                    : onOpenAccountModal('admin')
                }
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1D4ED8] bg-blue-50/80 border border-blue-200 hover:bg-blue-100/70 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Konsol Admin
              </button>
            )}
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 bg-white hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>
          </div>
        </div>
      )}

      {user && isAdmin && pendingApprovalCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-amber-900">
            Ada <strong className="font-mono">{pendingApprovalCount}</strong> pengajuan kelas baru yang menunggu persetujuan Admin sebelum terbit di katalog publik.
          </p>
          {onOpenAdminDashboard && (
            <button
              type="button"
              onClick={onOpenAdminDashboard}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              Tinjau Persetujuan Kelas
            </button>
          )}
        </div>
      )}

      {/* Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <p className="text-xs font-medium text-[#1D4ED8] tracking-wide">
              Platform Pembelajaran Terpadu
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 leading-tight [text-wrap:balance]">
              Kelas Daring Terstruktur, Penilaian Otomatis, dan Forum Diskusi Aktif.
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-2xl">
              Kelola perkuliahan dan pelatihan secara menyeluruh dalam satu ruang kerja akademik:
              ikuti sesi kelas sinkron, kerjakan kuis dengan koreksi otomatis instan berbasis rubrik,
              serta diskusikan materi bersama pengajar dan peserta lain secara real-time.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            {user ? (
              <>
                {courses.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => onSelectCourse(courses[0].id, 'kelas')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Masuk Ruang Kelas
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : isAdmin ? (
                  <button
                    type="button"
                    onClick={onSeedSampleCourses}
                    disabled={seeding}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4" />
                    {seeding ? 'Menyiapkan Katalog...' : 'Muat Katalog Kelas Contoh'}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={onOpenCreateCourse}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Buat Kelas Baru
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Masuk dengan Google untuk Memulai
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 min-h-[240px] lg:min-h-[340px] bg-slate-100 relative overflow-hidden">
          {!failedImages['hero'] ? (
            <img
              src="/src/assets/images/hero_lms_classroom_1795682234245.jpg"
              alt={`Suasana studio kelas daring dan diskusi akademik ${appName}`}
              referrerPolicy="no-referrer"
              onError={() => setFailedImages((prev) => ({ ...prev, hero: true }))}
              className="w-full h-full lg:h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-8 bg-gradient-to-br from-slate-100 to-slate-200 text-slate-600">
              <BookOpen className="w-10 h-10 mb-3 text-[#1D4ED8]" />
              <p className="text-sm font-medium text-slate-700">Studio Pembelajaran {appName}</p>
            </div>
          )}
        </div>
      </section>

      {/* 4-column Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 bg-white border border-slate-200 rounded-xl p-6">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Video className="w-4 h-4 text-[#1D4ED8]" />
            <span>Kelas Daring</span>
          </div>
          <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {user ? courses.length : 3}
          </p>
          <p className="text-xs text-slate-500">
            {user ? `${liveCount} sesi aktif tersedia` : 'Jadwal sinkron & rekaman'}
          </p>
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <BookOpen className="w-4 h-4 text-[#1D4ED8]" />
            <span>Modul Materi</span>
          </div>
          <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {user ? totalModules : 7}
          </p>
          <p className="text-xs text-slate-500">Video, bacaan, dan studi kasus</p>
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <ClipboardCheck className="w-4 h-4 text-[#059669]" />
            <span>Penilaian Otomatis</span>
          </div>
          <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {user ? totalQuizzes : 3}
          </p>
          <p className="text-xs text-slate-500">Pilihan ganda, B/S &amp; kata kunci</p>
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <MessageSquare className="w-4 h-4 text-[#1D4ED8]" />
            <span>Forum Diskusi</span>
          </div>
          <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            Real-time
          </p>
          <p className="text-xs text-slate-500">Tanya jawab &amp; jawaban terbaik</p>
        </div>
      </section>

      {/* Catalog Section */}
      {!user ? (
        <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <Video className="w-5 h-5 text-[#1D4ED8]" />
            <h2 className="font-display text-lg font-semibold text-slate-900">
              01. Kelas Daring Interaktif
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Ikuti pertemuan daring terjadwal dengan pencatatan presensi langsung, materi bacaan terstruktur, dan pelacakan progres modul per pertemuan.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <ClipboardCheck className="w-5 h-5 text-[#059669]" />
            <h2 className="font-display text-lg font-semibold text-slate-900">
              02. Penilaian Otomatis Instan
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Kuis pilihan ganda, benar/salah, dan uraian singkat dinilai seketika lengkap dengan pembahasan soal, rincian rubrik kata kunci, dan rekap nilai CSV.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <MessageSquare className="w-5 h-5 text-[#1D4ED8]" />
            <h2 className="font-display text-lg font-semibold text-slate-900">
              03. Forum Diskusi Kelas
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Ajukan pertanyaan terkait modul, sematkan pengumuman penting, dukung jawaban bermanfaat, dan tandai solusi terverifikasi pengajar.
            </p>
          </div>
        </section>
      ) : (
        <section className="space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-900">
                Daftar Kelas Daring
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Menampilkan kelas yang sudah Anda ikuti secara default. Gunakan kolom pencarian atau kode kelas untuk menemukan kelas lainnya.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* Segmented scope filter */}
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'diikuti', label: 'Kelas Terdaftar' },
                    { id: 'dikelola', label: 'Saya Ajar' },
                    { id: 'semua', label: 'Jelajahi Semua' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setScopeFilter(item.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      scopeFilter === item.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {/* Search */}
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari kelas lain atau kode kelas..."
                  className="pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] w-64 sm:w-72"
                />
              </div>
            </div>
          </div>

          {/* Join by Course Code + Category Filter */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedCategory === cat
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:text-slate-900'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {onJoinByCode && (
              <div className="shrink-0 space-y-1">
                <form
                  onSubmit={handleJoinCodeSubmit}
                  className="flex items-center gap-2"
                >
                  <div className="relative">
                    <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={joinCodeInput}
                      onChange={(e) => {
                        setJoinCodeInput(e.target.value);
                        if (joinCodeError) setJoinCodeError('');
                      }}
                      placeholder="Kode kelas (mis. IF-402)"
                      className="pl-8 pr-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] w-48"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={joiningByCode}
                    className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {joiningByCode ? 'Memeriksa...' : 'Gabung Kode'}
                  </button>
                </form>
                {joinCodeError && (
                  <p className="text-[11px] text-red-600">{joinCodeError}</p>
                )}
              </div>
            )}
          </div>

          {isSearchingAcrossCatalog && (
            <div className="bg-blue-50/70 border border-blue-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
              <span>
                Menampilkan hasil pencarian dari seluruh katalog kelas (termasuk kelas yang belum Anda ikuti).
              </span>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                Reset Pencarian
              </button>
            </div>
          )}

          {coursesLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden animate-pulse"
                >
                  <div className="aspect-[4/3] bg-slate-100" />
                  <div className="p-5 space-y-3">
                    <div className="h-3 bg-slate-100 rounded w-1/2" />
                    <div className="h-5 bg-slate-100 rounded w-3/4" />
                    <div className="h-4 bg-slate-100 rounded w-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredCourses.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
              <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="space-y-1">
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  {scopeFilter === 'diikuti' && !searchQuery.trim()
                    ? 'Belum Ada Kelas Terdaftar'
                    : 'Belum Ada Kelas yang Cocok'}
                </h3>
                <p className="text-sm text-slate-600 max-w-md mx-auto">
                  {courses.length === 0
                    ? 'Katalog kelas masih kosong. Anda dapat memuat 3 kelas contoh lengkap atau membuat kelas daring baru.'
                    : scopeFilter === 'diikuti' && !searchQuery.trim()
                      ? 'Anda belum terdaftar pada kelas mana pun. Cari kelas lain di kolom pencarian, gabung dengan kode kelas, atau jelajahi semua kelas.'
                      : 'Coba ubah filter kategori atau kata kunci pencarian Anda.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                {scopeFilter === 'diikuti' && courses.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setScopeFilter('semua')}
                    className="px-4 py-2 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors cursor-pointer"
                  >
                    Jelajahi Semua Kelas
                  </button>
                )}
                {isAdmin && courses.length === 0 && (
                  <button
                    type="button"
                    onClick={onSeedSampleCourses}
                    disabled={seeding}
                    className="px-4 py-2 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors cursor-pointer"
                  >
                    {seeding ? 'Memuat...' : 'Muat 3 Kelas Contoh'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenCreateCourse}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                >
                  Buat Kelas Baru
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredCourses.map((course) => {
                const isEnrolled = enrolledCourseIds.has(course.id);
                const isInstructor = course.instructorId === user.uid;
                const imgBroken = failedImages[course.id];

                return (
                  <article
                    key={course.id}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between hover:border-slate-300 transition-colors"
                  >
                    <div>
                      <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                        {course.coverImage && !imgBroken ? (
                          <img
                            src={normalizeGoogleDriveImageUrl(course.coverImage)}
                            alt={course.title}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImages((prev) => ({ ...prev, [course.id]: true }))
                            }
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center p-6 bg-gradient-to-br from-slate-100 to-slate-200 text-slate-600">
                            <BookOpen className="w-8 h-8 mb-2 text-[#1D4ED8]" />
                            <span className="text-xs font-medium text-slate-700 text-center">
                              {course.code}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="p-5 space-y-2.5">
                        {/* Unboxed clean metadata with separators */}
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          <span className="font-mono font-medium text-slate-700">
                            {course.code}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{course.category}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-mono font-semibold tabular-nums ${
                              course.coursePrice > 0 ? 'text-slate-900' : 'text-[#059669]'
                            }`}
                          >
                            {formatIdr(course.coursePrice)}
                          </span>
                          {course.liveSessionActive && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#059669] font-medium">
                                Sesi Live Aktif
                              </span>
                            </>
                          )}
                        </div>

                        <h3 className="font-display text-lg font-bold text-slate-900 leading-snug">
                          {course.title}
                        </h3>

                        <p className="text-sm text-slate-600 line-clamp-2 leading-relaxed">
                          {course.subtitle}
                        </p>

                        <div className="pt-2 text-xs text-slate-500 space-y-1">
                          <p>
                            Pengajar: <span className="text-slate-700 font-medium">{course.instructorName}</span>
                            {isInstructor ? ' (Anda)' : ''}
                          </p>
                          <p className="tabular-nums">
                            {course.scheduleText} · {course.moduleCount} modul · {course.quizCount} kuis
                            {course.certificateEnabled
                              ? ` · Sertifikat ${formatIdr(course.certificatePrice)}`
                              : ''}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="px-5 py-4 border-t border-slate-100 flex items-center justify-between gap-2.5">
                      {course.approvalStatus === 'pending' ? (
                        <span className="text-xs font-medium text-amber-700">
                          Menunggu Persetujuan Admin
                        </span>
                      ) : course.approvalStatus === 'inactive' ? (
                        <span className="text-xs font-medium text-slate-600">
                          Dinonaktifkan Admin
                        </span>
                      ) : course.approvalStatus === 'rejected' ? (
                        <span className="text-xs font-medium text-red-600">
                          Ditolak Admin
                        </span>
                      ) : isEnrolled || isInstructor ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#059669]">
                          <CheckCircle2 className="w-4 h-4" />
                          {isInstructor ? 'Pengajar Kelas' : 'Terdaftar'}
                        </span>
                      ) : course.coursePrice > 0 ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                          <Lock className="w-3.5 h-3.5" />
                          Terkunci · Berbayar
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500">Terbuka gratis</span>
                      )}

                      <div className="flex items-center gap-1.5 shrink-0">
                        {course.approvalStatus === 'approved' && (
                          <button
                            type="button"
                            onClick={() => handleShareCourseLink(course)}
                            title="Salin link ajakan bergabung kelas"
                            className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {copiedCourseId === course.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#059669]" />
                                <span className="text-[#059669]">Tersalin</span>
                              </>
                            ) : (
                              <>
                                <Share2 className="w-3.5 h-3.5" />
                                <span>Bagikan</span>
                              </>
                            )}
                          </button>
                        )}
                        {!isEnrolled && !isInstructor ? (
                          course.coursePrice > 0 ? (
                            <button
                              type="button"
                              onClick={() => onSelectCourse(course.id, 'kelas')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
                            >
                              <Lock className="w-3.5 h-3.5" />
                              Buka Kelas · {formatIdr(course.coursePrice)}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={enrollingId === course.id}
                              onClick={() => handleEnroll(course)}
                              className="px-3.5 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {enrollingId === course.id ? 'Mendaftar...' : 'Ikuti Kelas'}
                            </button>
                          )
                        ) : (
                          <button
                            type="button"
                            onClick={() => onSelectCourse(course.id, 'kelas')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {course.approvalStatus !== 'approved'
                              ? 'Kelola Materi'
                              : 'Masuk Kelas'}
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
