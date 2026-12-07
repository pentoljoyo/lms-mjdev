import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  CreditCard,
  ExternalLink,
  FileText,
  HardDrive,
  Image as ImageIcon,
  MonitorPlay,
  Plus,
  Radio,
  Upload,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  Course,
  CourseModule,
  Enrollment,
  ModuleType,
  PaymentRecordClient,
} from '../types/lms';
import {
  checkInLiveSession,
  createCourseModule,
  toggleCourseLiveStatus,
  toggleModuleCompletion,
  updateCourseCoverSetting,
  updateCoursePriceSetting,
} from '../services/lmsService';
import {
  clearCachedDriveAccessToken,
  getCachedDriveAccessToken,
} from '../firebase';
import {
  DriveAuthError,
  uploadCourseCoverToDrive,
} from '../services/googleDriveService';
import { normalizeGoogleDriveImageUrl } from '../utils/certificateTheme';
import { formatIdr } from '../utils/formatCurrency';
import { UnlockedCourseContentResponse } from '../services/paymentApi';
import { PaymentLockGate } from './PaymentLockGate';

const COVER_PRESETS = [
  {
    label: 'Rekayasa Perangkat Lunak',
    url: '/src/assets/images/course_web_engineering_1795682234682.jpg',
  },
  {
    label: 'Sains Data & Analitik',
    url: '/src/assets/images/course_data_science_1795682235286.jpg',
  },
  {
    label: 'Desain Sistem & Tipografi',
    url: '/src/assets/images/course_ui_systems_1795682235684.jpg',
  },
];

interface OnlineClassroomViewProps {
  user: User;
  appName: string;
  course: Course;
  modules: CourseModule[];
  enrollment: Enrollment | null;
  allEnrollments: Enrollment[];
  isInstructor: boolean;
  instructorMode: boolean;
  coursePaid: boolean;
  payments: PaymentRecordClient[];
  xenditConfigured: boolean;
  unlockedContent: UnlockedCourseContentResponse | null;
  driveConnected: boolean;
  onConnectDrive: () => Promise<string>;
  onRefreshPayments: () => Promise<void>;
  onEnroll: () => Promise<void>;
  onGoToAssessment: () => void;
  onGoToForum: () => void;
  onGoToCertificate: () => void;
}

const MODULE_TYPE_LABEL: Record<ModuleType, string> = {
  video: 'Video Pembelajaran',
  bacaan: 'Materi Bacaan',
  kelas_live: 'Kelas Daring Langsung',
};

export const OnlineClassroomView: React.FC<OnlineClassroomViewProps> = ({
  user,
  appName,
  course,
  modules,
  enrollment,
  allEnrollments,
  isInstructor,
  instructorMode,
  coursePaid,
  payments,
  xenditConfigured,
  unlockedContent,
  driveConnected,
  onConnectDrive,
  onRefreshPayments,
  onEnroll,
  onGoToAssessment,
  onGoToForum,
  onGoToCertificate,
}) => {
  const [selectedModuleId, setSelectedModuleId] = useState<string>('');
  const [showAddModule, setShowAddModule] = useState(false);
  const [togglingModule, setTogglingModule] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  const [togglingLive, setTogglingLive] = useState(false);

  // Slide/video interactive stage state for lesson presentation
  const [activeSlide, setActiveSlide] = useState(0);

  // Add module form state
  const [modTitle, setModTitle] = useState('');
  const [modType, setModType] = useState<ModuleType>('video');
  const [modDuration, setModDuration] = useState(30);
  const [modSummary, setModSummary] = useState('');
  const [modContent, setModContent] = useState('');
  const [modSchedule, setModSchedule] = useState('');
  const [modMeetingUrl, setModMeetingUrl] = useState('https://meet.google.com');
  const [savingMod, setSavingMod] = useState(false);
  const [modError, setModError] = useState('');

  // Course price setting state (instructor)
  const [coursePriceInput, setCoursePriceInput] = useState(course.coursePrice);
  const [savingCoursePrice, setSavingCoursePrice] = useState(false);
  const [coursePriceSavedMsg, setCoursePriceSavedMsg] = useState('');
  const [coursePriceError, setCoursePriceError] = useState('');

  // Course cover setting state (instructor + Google Drive)
  const [coverImageInput, setCoverImageInput] = useState(course.coverImage || '');
  const [coverPreviewBroken, setCoverPreviewBroken] = useState(false);
  const [connectingDrive, setConnectingDrive] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [coverUploadPct, setCoverUploadPct] = useState(0);
  const [savingCover, setSavingCover] = useState(false);
  const [coverSavedMsg, setCoverSavedMsg] = useState('');
  const [coverErrorMsg, setCoverErrorMsg] = useState('');
  const coverFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setCoursePriceInput(course.coursePrice);
    setCoursePriceSavedMsg('');
    setCoursePriceError('');
    setCoverImageInput(course.coverImage || '');
    setCoverPreviewBroken(false);
    setCoverSavedMsg('');
    setCoverErrorMsg('');
  }, [course.id, course.coursePrice, course.coverImage]);

  useEffect(() => {
    if (modules.length > 0 && !modules.some((m) => m.id === selectedModuleId)) {
      setSelectedModuleId(modules[0].id);
      setActiveSlide(0);
    }
  }, [modules, selectedModuleId]);

  const activeModule = useMemo(
    () => modules.find((m) => m.id === selectedModuleId) || modules[0] || null,
    [modules, selectedModuleId]
  );

  const completedIds = enrollment?.completedModuleIds ?? [];
  const attendedSessions = enrollment?.attendedSessions ?? [];
  const completionPct =
    modules.length > 0 ? Math.round((completedIds.length / modules.length) * 100) : 0;

  const isModuleCompleted = activeModule ? completedIds.includes(activeModule.id) : false;
  const liveSessionKey = `live_${course.id}_${activeModule?.id || 'main'}`;
  const isAttended = attendedSessions.includes(liveSessionKey);

  const effectiveLiveUrl =
    unlockedContent?.liveSessionUrl || course.liveSessionUrl || '';
  const effectiveContentMarkdown = activeModule
    ? unlockedContent?.modules?.[activeModule.id]?.contentMarkdown ||
      activeModule.contentMarkdown
    : '';

  // Build structured presentation slides from effective lesson markdown
  const lessonParagraphs = useMemo(() => {
    if (!activeModule) return [];
    const blocks = effectiveContentMarkdown
      .split(/\n\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return blocks.length > 0 ? blocks : [activeModule.summary];
  }, [activeModule, effectiveContentMarkdown]);

  const handleToggleComplete = async () => {
    if (!activeModule) return;
    if (!enrollment) {
      await onEnroll();
      return;
    }
    setTogglingModule(true);
    try {
      await toggleModuleCompletion(
        course.id,
        user.uid,
        activeModule.id,
        completedIds,
        modules.length
      );
    } finally {
      setTogglingModule(false);
    }
  };

  const handleCheckIn = async () => {
    if (!enrollment) {
      await onEnroll();
      return;
    }
    setCheckingIn(true);
    try {
      await checkInLiveSession(course.id, user.uid, liveSessionKey, attendedSessions);
    } finally {
      setCheckingIn(false);
    }
  };

  const handleToggleLiveBanner = async () => {
    setTogglingLive(true);
    try {
      await toggleCourseLiveStatus(course.id, !course.liveSessionActive);
    } finally {
      setTogglingLive(false);
    }
  };

  const handleCreateModule = async (e: React.FormEvent) => {
    e.preventDefault();
    setModError('');
    if (modTitle.trim().length < 3) {
      setModError('Judul modul minimal 3 karakter.');
      return;
    }
    if (modSummary.trim().length < 5) {
      setModError('Ringkasan modul minimal 5 karakter.');
      return;
    }
    if (modContent.trim().length < 10) {
      setModError('Isi materi minimal 10 karakter.');
      return;
    }

    setSavingMod(true);
    try {
      await createCourseModule(course, user, {
        orderIndex: modules.length + 1,
        title: modTitle,
        type: modType,
        durationMinutes: modDuration,
        summary: modSummary,
        contentMarkdown: modContent,
        meetingSchedule: modSchedule,
        meetingUrl: modMeetingUrl,
      });
      setModTitle('');
      setModSummary('');
      setModContent('');
      setModSchedule('');
      setShowAddModule(false);
    } catch (err) {
      setModError(err instanceof Error ? err.message : 'Gagal menambahkan modul.');
    } finally {
      setSavingMod(false);
    }
  };

  const handleSaveCoursePrice = async (e: React.FormEvent) => {
    e.preventDefault();
    setCoursePriceSavedMsg('');
    setCoursePriceError('');
    const safePrice = Math.max(
      0,
      Math.min(100_000_000, Math.round(coursePriceInput || 0))
    );
    if (safePrice > 0 && safePrice < 1000) {
      setCoursePriceError(
        'Tarif kelas berbayar minimal Rp 1.000 atau isi 0 untuk kelas gratis.'
      );
      return;
    }

    setSavingCoursePrice(true);
    try {
      await updateCoursePriceSetting(user, course, modules, safePrice);
      await onRefreshPayments();
      setCoursePriceSavedMsg(
        safePrice === 0
          ? 'Kelas diatur gratis dan terbuka untuk seluruh peserta.'
          : `Tarif akses kelas (${formatIdr(safePrice)}) via Xendit berhasil disimpan.`
      );
    } catch (err) {
      setCoursePriceError(
        err instanceof Error ? err.message : 'Gagal menyimpan harga kelas.'
      );
    } finally {
      setSavingCoursePrice(false);
    }
  };

  const handleTriggerCoverUpload = async () => {
    setCoverErrorMsg('');
    setCoverSavedMsg('');
    if (getCachedDriveAccessToken()) {
      coverFileInputRef.current?.click();
      return;
    }

    setConnectingDrive(true);
    try {
      await onConnectDrive();
      setCoverSavedMsg(
        'Google Drive terhubung. Pilih gambar sampul kelas (atau klik "Unggah Cover Drive" sekali lagi bila pemilih file belum terbuka).'
      );
      coverFileInputRef.current?.click();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menghubungkan Google Drive.';
      if (!msg.includes('popup-closed-by-user') && !msg.includes('ditutup sebelum')) {
        setCoverErrorMsg(msg);
      }
    } finally {
      setConnectingDrive(false);
    }
  };

  const handleCoverFileChange = async (file: File) => {
    setCoverErrorMsg('');
    setCoverSavedMsg('');
    const token = getCachedDriveAccessToken();
    if (!token) {
      setCoverErrorMsg(
        'Izin Google Drive belum aktif di sesi ini. Klik "Unggah Cover Drive" sekali lagi untuk menghubungkan Drive.'
      );
      return;
    }
    setUploadingCover(true);
    setCoverUploadPct(0);
    try {
      const uploaded = await uploadCourseCoverToDrive(token, file, {
        appName,
        courseCode: course.code,
        onProgress: setCoverUploadPct,
      });
      setCoverImageInput(uploaded.viewUrl);
      setCoverPreviewBroken(false);
      await updateCourseCoverSetting(course.id, uploaded.viewUrl);
      setCoverSavedMsg(
        `Sampul "${uploaded.fileName}" berhasil diunggah ke Google Drive dan langsung diterapkan ke kelas.`
      );
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearCachedDriveAccessToken();
        setCoverErrorMsg(
          'Sesi izin Google Drive telah berakhir. Klik "Unggah Cover Drive" untuk menghubungkan ulang.'
        );
      } else {
        setCoverErrorMsg(
          err instanceof Error
            ? err.message
            : 'Gagal mengunggah sampul kelas ke Google Drive.'
        );
      }
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSaveCoverSetting = async (e: React.FormEvent) => {
    e.preventDefault();
    setCoverErrorMsg('');
    setCoverSavedMsg('');
    setSavingCover(true);
    try {
      const savedUrl = await updateCourseCoverSetting(course.id, coverImageInput);
      setCoverImageInput(savedUrl);
      setCoverPreviewBroken(false);
      setCoverSavedMsg('Sampul kelas berhasil diperbarui.');
    } catch (err) {
      setCoverErrorMsg(
        err instanceof Error ? err.message : 'Gagal menyimpan sampul kelas.'
      );
    } finally {
      setSavingCover(false);
    }
  };

  const isLockedPaidCourse =
    course.coursePrice > 0 && !isInstructor && !coursePaid;

  if (isLockedPaidCourse) {
    return (
      <div className="space-y-6">
        <PaymentLockGate
          user={user}
          course={course}
          paymentType="course"
          amount={course.coursePrice}
          pendingPayments={payments}
          xenditConfigured={xenditConfigured}
          onPaymentVerified={onRefreshPayments}
        />

        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Pratinjau Silabus Kurikulum ({modules.length} Modul)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Naskah materi lengkap dan tautan ruang kelas daring terbuka otomatis setelah pembayaran terverifikasi.
            </p>
          </div>
          <div className="divide-y divide-slate-100">
            {modules.map((mod) => (
              <div key={mod.id} className="py-3 flex items-center justify-between gap-4 text-sm">
                <span className="font-medium text-slate-800">
                  {String(mod.orderIndex).padStart(2, '0')}. {mod.title}
                </span>
                <span className="text-xs text-slate-500 font-mono tabular-nums shrink-0">
                  {MODULE_TYPE_LABEL[mod.type]} · {mod.durationMinutes} mnt
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Live Classroom Banner */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
            {course.liveSessionActive ? (
              <span className="inline-flex items-center gap-1.5 text-[#059669]">
                <Radio className="w-4 h-4" />
                Sesi Kelas Daring Berlangsung
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <Calendar className="w-4 h-4" />
                Sesi Terjadwal
              </span>
            )}
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-slate-600">{course.scheduleText}</span>
          </div>

          <h2 className="font-display text-lg font-bold text-slate-900">
            {course.liveSessionTitle || 'Pertemuan Daring Sinkron'}
          </h2>
          <p className="text-sm text-slate-600">
            Catat kehadiran Anda secara langsung dan buka ruang konferensi video pengajar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {instructorMode && isInstructor && (
            <button
              type="button"
              disabled={togglingLive}
              onClick={handleToggleLiveBanner}
              className="px-3.5 py-2 text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {course.liveSessionActive ? 'Tandai Sesi Selesai' : 'Aktifkan Sesi Live'}
            </button>
          )}

          <button
            type="button"
            disabled={checkingIn || isAttended}
            onClick={handleCheckIn}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isAttended
                ? 'bg-emerald-50 text-[#059669] border border-emerald-200'
                : 'bg-white text-slate-800 border border-slate-300 hover:bg-slate-50'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
            {isAttended
              ? 'Presensi Tercatat'
              : checkingIn
                ? 'Mencatat...'
                : 'Catat Presensi Kelas'}
          </button>

          {effectiveLiveUrl && (
            <a
              href={effectiveLiveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Video className="w-4 h-4" />
              Gabung Ruang Video
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </section>

      {/* Main Split: Interactive Lesson Stage (left ~65%) + Curriculum Rail (right ~35%) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Active Module Stage */}
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          {activeModule ? (
            <div>
              {/* Interactive Presentation / Video Stage */}
              <div className="bg-slate-900 text-white p-6 sm:p-8 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-300">
                  <div className="flex items-center gap-2">
                    {activeModule.type === 'video' && <MonitorPlay className="w-4 h-4 text-sky-400" />}
                    {activeModule.type === 'bacaan' && <FileText className="w-4 h-4 text-sky-400" />}
                    {activeModule.type === 'kelas_live' && <Radio className="w-4 h-4 text-emerald-400" />}
                    <span>{MODULE_TYPE_LABEL[activeModule.type]}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{activeModule.durationMinutes} menit</span>
                  </div>
                  <span className="font-mono tabular-nums text-slate-400">
                    Bagian {Math.min(activeSlide + 1, lessonParagraphs.length)} / {lessonParagraphs.length}
                  </span>
                </div>

                <div className="min-h-[160px] flex flex-col justify-center space-y-4">
                  <h3 className="font-display text-xl sm:text-2xl font-bold text-white leading-snug">
                    {String(activeModule.orderIndex).padStart(2, '0')}. {activeModule.title}
                  </h3>
                  <p className="text-sm sm:text-base text-slate-200 leading-relaxed whitespace-pre-line max-w-[70ch]">
                    {lessonParagraphs[activeSlide] || activeModule.summary}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-slate-800">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={activeSlide <= 0}
                      onClick={() => setActiveSlide((s) => Math.max(0, s - 1))}
                      className="px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white rounded-md transition-colors cursor-pointer"
                    >
                      Sebelumnya
                    </button>
                    <button
                      type="button"
                      disabled={activeSlide >= lessonParagraphs.length - 1}
                      onClick={() =>
                        setActiveSlide((s) => Math.min(lessonParagraphs.length - 1, s + 1))
                      }
                      className="px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white rounded-md transition-colors cursor-pointer"
                    >
                      Berikutnya
                    </button>
                  </div>

                  {activeModule.meetingSchedule && (
                    <span className="text-xs text-slate-300">
                      Jadwal Sinkron: {activeModule.meetingSchedule}
                    </span>
                  )}
                </div>
              </div>

              {/* Full Reading Notes & Actions */}
              <div className="p-6 sm:p-8 space-y-6">
                <div className="space-y-2">
                  <h4 className="font-display text-base font-semibold text-slate-900">
                    Ringkasan &amp; Catatan Materi
                  </h4>
                  <p className="text-sm text-slate-600 leading-relaxed max-w-[72ch]">
                    {activeModule.summary}
                  </p>
                </div>

                <div className="border-t border-slate-100 pt-5 space-y-3">
                  <h4 className="font-display text-sm font-semibold text-slate-900">
                    Naskah Lengkap Pertemuan
                  </h4>
                  <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-line max-w-[72ch]">
                    {effectiveContentMarkdown}
                  </div>
                </div>

                <div className="border-t border-slate-200 pt-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={onGoToAssessment}
                      className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                    >
                      Buka Kuis &amp; Penilaian
                    </button>
                    <button
                      type="button"
                      onClick={onGoToForum}
                      className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                    >
                      Tanya di Forum Diskusi
                    </button>
                    {course.certificateEnabled && (
                      <button
                        type="button"
                        onClick={onGoToCertificate}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1D4ED8] bg-blue-50/70 border border-blue-200 hover:bg-blue-100/70 rounded-lg transition-colors cursor-pointer"
                      >
                        <Award className="w-3.5 h-3.5" />
                        Sertifikat
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={togglingModule}
                    onClick={handleToggleComplete}
                    className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isModuleCompleted
                        ? 'bg-emerald-50 text-[#059669] border border-emerald-200 hover:bg-emerald-100'
                        : 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {isModuleCompleted
                      ? 'Selesai Dipelajari'
                      : togglingModule
                        ? 'Menyimpan...'
                        : 'Tandai Modul Selesai'}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-10 text-center space-y-3">
              <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
              <h3 className="font-display text-lg font-semibold text-slate-900">
                Belum Ada Modul Pembelajaran
              </h3>
              <p className="text-sm text-slate-600">
                Pengajar belum menambahkan modul pada kelas ini.
              </p>
            </div>
          )}
        </section>

        {/* Right: Curriculum & Instructor Roster */}
        <aside className="lg:col-span-4 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Kurikulum Kelas
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {completedIds.length} dari {modules.length} modul selesai ({completionPct}%)
                </p>
              </div>
              {instructorMode && isInstructor && (
                <button
                  type="button"
                  onClick={() => setShowAddModule(true)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Modul
                </button>
              )}
            </div>

            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#1D4ED8] transition-all duration-200"
                style={{ width: `${completionPct}%` }}
              />
            </div>

            <div className="divide-y divide-slate-100">
              {modules.map((mod) => {
                const isSelected = activeModule?.id === mod.id;
                const isDone = completedIds.includes(mod.id);
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => {
                      setSelectedModuleId(mod.id);
                      setActiveSlide(0);
                    }}
                    className={`w-full text-left py-3.5 px-3 rounded-lg transition-colors flex items-start gap-3 cursor-pointer ${
                      isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <span className="mt-0.5 shrink-0">
                      {isDone ? (
                        <CheckCircle2 className="w-4 h-4 text-[#059669]" />
                      ) : (
                        <Circle
                          className={`w-4 h-4 ${isSelected ? 'text-[#1D4ED8]' : 'text-slate-300'}`}
                        />
                      )}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p
                        className={`text-sm leading-snug ${
                          isSelected ? 'font-semibold text-slate-900' : 'font-medium text-slate-700'
                        }`}
                      >
                        {String(mod.orderIndex).padStart(2, '0')}. {mod.title}
                      </p>
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span>{MODULE_TYPE_LABEL[mod.type]}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Clock className="w-3 h-3" />
                          {mod.durationMinutes} mnt
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {instructorMode && isInstructor && (
            <>
              <form
                onSubmit={handleSaveCoverSetting}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                      <ImageIcon className="w-4 h-4 text-[#1D4ED8]" />
                      Pengaturan Sampul Kelas
                    </h3>
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                        driveConnected
                          ? 'bg-emerald-50 text-[#059669]'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {driveConnected ? 'Drive Terhubung' : 'Drive Belum Aktif'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Unggah gambar sampul ke Google Drive (dibagikan publik otomatis) atau pilih preset bawaan.
                  </p>
                </div>

                {coverErrorMsg && (
                  <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                    {coverErrorMsg}
                  </div>
                )}
                {coverSavedMsg && (
                  <div className="p-2.5 text-xs text-[#059669] bg-emerald-50 border border-emerald-200 rounded-lg">
                    {coverSavedMsg}
                  </div>
                )}

                <div className="aspect-[16/9] rounded-lg overflow-hidden bg-slate-100 border border-slate-200">
                  {coverImageInput && !coverPreviewBroken ? (
                    <img
                      src={normalizeGoogleDriveImageUrl(coverImageInput)}
                      alt={`Sampul ${course.title}`}
                      referrerPolicy="no-referrer"
                      onError={() => setCoverPreviewBroken(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-xs text-slate-400">
                      <ImageIcon className="w-6 h-6 mb-1" />
                      <span>Belum ada sampul kelas</span>
                    </div>
                  )}
                </div>

                <input
                  ref={coverFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleCoverFileChange(f);
                  }}
                />

                <div className="flex flex-wrap items-center gap-2">
                  {!driveConnected && (
                    <button
                      type="button"
                      disabled={connectingDrive || uploadingCover}
                      onClick={() => void handleTriggerCoverUpload()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                    >
                      <HardDrive className="w-3.5 h-3.5 text-[#1D4ED8]" />
                      <span>
                        {connectingDrive ? 'Menghubungkan...' : 'Hubungkan Drive'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={connectingDrive || uploadingCover}
                    onClick={() => void handleTriggerCoverUpload()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>
                      {uploadingCover
                        ? `Mengunggah ${coverUploadPct}%`
                        : 'Unggah Cover Drive'}
                    </span>
                  </button>
                </div>

                <div className="space-y-2">
                  <select
                    value={
                      COVER_PRESETS.some((p) => p.url === coverImageInput)
                        ? coverImageInput
                        : '__custom__'
                    }
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') {
                        setCoverImageInput(e.target.value);
                        setCoverPreviewBroken(false);
                      }
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {COVER_PRESETS.map((preset) => (
                      <option key={preset.url} value={preset.url}>
                        Preset: {preset.label}
                      </option>
                    ))}
                    {!COVER_PRESETS.some((p) => p.url === coverImageInput) && (
                      <option value="__custom__">Kustom (Google Drive / URL HTTPS)</option>
                    )}
                  </select>
                  <input
                    type="text"
                    maxLength={500}
                    value={coverImageInput}
                    onChange={(e) => {
                      setCoverImageInput(e.target.value);
                      setCoverPreviewBroken(false);
                    }}
                    placeholder="https://drive.google.com/uc?export=view&id=..."
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingCover || uploadingCover}
                  className="w-full px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  {savingCover ? 'Menyimpan Sampul...' : 'Simpan Sampul Kelas'}
                </button>
              </form>

              <form
                onSubmit={handleSaveCoursePrice}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div className="space-y-1">
                  <h3 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-[#1D4ED8]" />
                    Pengaturan Harga Kelas (Xendit)
                  </h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Isi <span className="font-mono">0</span> untuk kelas gratis. Jika lebih dari 0, kelas dikunci hingga pembayaran Xendit terverifikasi.
                  </p>
                </div>

                {coursePriceError && (
                  <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                    {coursePriceError}
                  </div>
                )}
                {coursePriceSavedMsg && (
                  <div className="p-2.5 text-xs text-[#059669] bg-emerald-50 border border-emerald-200 rounded-lg">
                    {coursePriceSavedMsg}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Biaya Akses Kelas (IDR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100000000}
                    step={1000}
                    value={coursePriceInput}
                    onChange={(e) =>
                      setCoursePriceInput(Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <p className="text-xs text-slate-500 mt-1.5 font-mono tabular-nums">
                    Tarif aktif: {formatIdr(coursePriceInput)}
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={savingCoursePrice}
                  className="w-full px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  {savingCoursePrice ? 'Menyimpan Tarif...' : 'Simpan Harga Kelas'}
                </button>
              </form>

              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#1D4ED8]" />
                    Peserta Terdaftar ({allEnrollments.length})
                  </h3>
                </div>
                {allEnrollments.length === 0 ? (
                  <p className="text-xs text-slate-500">Belum ada peserta terdaftar.</p>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                    {allEnrollments.map((enr) => {
                      const pct =
                        modules.length > 0
                          ? Math.round((enr.completedModuleIds.length / modules.length) * 100)
                          : 0;
                      return (
                        <div
                          key={enr.userId}
                          className="py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800 truncate">{enr.studentName}</p>
                            <p className="text-slate-500 tabular-nums">
                              Presensi: {enr.attendedSessions.length} sesi
                            </p>
                          </div>
                          <span className="font-mono font-medium text-slate-700 tabular-nums shrink-0">
                            {pct}%
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </aside>
      </div>

      {/* Add Module Modal */}
      {showAddModule && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-lg font-bold text-slate-900">
                Tambah Modul Pembelajaran
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModule(false)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateModule} className="space-y-4">
              {modError && (
                <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  {modError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Judul Modul</label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={modTitle}
                  onChange={(e) => setModTitle(e.target.value)}
                  placeholder="Contoh: Implementasi State & Efek Samping"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Format</label>
                  <select
                    value={modType}
                    onChange={(e) => setModType(e.target.value as ModuleType)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="video">Video Pembelajaran</option>
                    <option value="bacaan">Materi Bacaan</option>
                    <option value="kelas_live">Kelas Daring Langsung</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Durasi (menit)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={300}
                    value={modDuration}
                    onChange={(e) => setModDuration(Number(e.target.value) || 15)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Ringkasan</label>
                <input
                  type="text"
                  required
                  maxLength={500}
                  value={modSummary}
                  onChange={(e) => setModSummary(e.target.value)}
                  placeholder="Ringkasan capaian belajar modul ini"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Isi Materi / Catatan Pertemuan
                </label>
                <textarea
                  required
                  rows={4}
                  maxLength={8000}
                  value={modContent}
                  onChange={(e) => setModContent(e.target.value)}
                  placeholder="Pisahkan paragraf dengan baris kosong untuk membentuk slide materi otomatis..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {modType === 'kelas_live' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Jadwal Sesi
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={modSchedule}
                      onChange={(e) => setModSchedule(e.target.value)}
                      placeholder="Jumat · 14:00 WIB"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Tautan Pertemuan
                    </label>
                    <input
                      type="url"
                      maxLength={500}
                      value={modMeetingUrl}
                      onChange={(e) => setModMeetingUrl(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModule(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingMod}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
                >
                  {savingMod ? 'Menyimpan...' : 'Simpan Modul'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
