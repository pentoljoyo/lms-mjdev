import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  FolderUp,
  Globe,
  HardDrive,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  Assignment,
  AssignmentSubmission,
  Course,
  Enrollment,
} from '../types/lms';
import {
  clearCachedDriveAccessToken,
  getCachedDriveAccessToken,
} from '../firebase';
import {
  deleteDriveFile,
  DriveAuthError,
  DriveUploadStage,
  formatFileSize,
  uploadAndShareAssignmentFile,
} from '../services/googleDriveService';
import {
  createAssignment,
  deleteAssignmentSubmission,
  gradeAssignmentSubmission,
  submitDriveAssignment,
} from '../services/lmsService';

interface AssignmentDriveSectionProps {
  user: User;
  appName: string;
  course: Course;
  assignments: Assignment[];
  assignmentSubmissions: AssignmentSubmission[];
  enrollment: Enrollment | null;
  isInstructor: boolean;
  instructorMode: boolean;
  driveConnected: boolean;
  onConnectDrive: () => Promise<string>;
  onEnroll: () => Promise<void>;
}

function getStageLabel(stage: DriveUploadStage, appName: string): string {
  switch (stage) {
    case 'preparing_folder':
      return `Menyiapkan folder ${appName} di Google Drive Anda...`;
    case 'uploading_file':
      return 'Mengunggah file langsung ke Google Drive Anda...';
    case 'sharing_public':
      return 'Membagikan izin baca publik (Anyone with the link) untuk pengajar...';
    case 'saving_submission':
      return 'Menyimpan tautan tugas untuk pengajar...';
  }
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export const AssignmentDriveSection: React.FC<AssignmentDriveSectionProps> = ({
  user,
  appName,
  course,
  assignments,
  assignmentSubmissions,
  enrollment,
  isInstructor,
  instructorMode,
  driveConnected,
  onConnectDrive,
  onEnroll,
}) => {
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>('');
  const [connectingDrive, setConnectingDrive] = useState(false);
  const [driveError, setDriveError] = useState('');

  // File submission state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [studentNote, setStudentNote] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadStage, setUploadStage] = useState<DriveUploadStage>('preparing_folder');
  const [uploadPercent, setUploadPercent] = useState(0);
  const [uploadSuccessMsg, setUploadSuccessMsg] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Explicit confirmation modal for cancelling/deleting submission & optional Drive deletion
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [alsoDeleteDriveFile, setAlsoDeleteDriveFile] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  // Create Assignment Modal (Instructor)
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newDueDate, setNewDueDate] = useState('Minggu Depan · 23:59 WIB');
  const [newFormats, setNewFormats] = useState('PDF, DOCX, PNG, atau ZIP (maks. 25 MB)');
  const [newMaxScore, setNewMaxScore] = useState(100);
  const [savingAssignment, setSavingAssignment] = useState(false);
  const [createFormError, setCreateFormError] = useState('');

  // Instructor Grading Drafts keyed by submissionId
  const [gradeDrafts, setGradeDrafts] = useState<
    Record<string, { score: string; feedback: string; saving?: boolean; saved?: boolean }>
  >({});

  useEffect(() => {
    if (assignments.length > 0 && !assignments.some((a) => a.id === selectedAssignmentId)) {
      setSelectedAssignmentId(assignments[0].id);
      setSelectedFile(null);
      setUploadSuccessMsg('');
      setDriveError('');
    }
  }, [assignments, selectedAssignmentId]);

  const activeAssignment = useMemo(
    () => assignments.find((a) => a.id === selectedAssignmentId) || assignments[0] || null,
    [assignments, selectedAssignmentId]
  );

  const mySubmission = useMemo(() => {
    if (!activeAssignment) return null;
    return (
      assignmentSubmissions.find(
        (s) => s.assignmentId === activeAssignment.id && s.studentId === user.uid
      ) || null
    );
  }, [assignmentSubmissions, activeAssignment, user.uid]);

  const submissionsForActiveAssignment = useMemo(() => {
    if (!activeAssignment) return [];
    return assignmentSubmissions.filter((s) => s.assignmentId === activeAssignment.id);
  }, [assignmentSubmissions, activeAssignment]);

  const handleConnectDriveClick = async () => {
    setDriveError('');
    setConnectingDrive(true);
    try {
      await onConnectDrive();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menghubungkan Google Drive.';
      if (!msg.includes('popup-closed-by-user')) {
        setDriveError(msg);
      }
    } finally {
      setConnectingDrive(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setDriveError('');
    setUploadSuccessMsg('');
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setDriveError('Ukuran file melebihi batas maksimal 25 MB.');
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  };

  const handleSubmitFileToDrive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAssignment) return;
    if (!selectedFile) {
      setDriveError('Pilih file tugas terlebih dahulu sebelum mengunggah.');
      return;
    }

    setDriveError('');
    setUploadSuccessMsg('');
    setUploading(true);
    setUploadPercent(0);
    setUploadStage('preparing_folder');

    try {
      let accessToken = getCachedDriveAccessToken();
      if (!accessToken) {
        accessToken = await onConnectDrive();
      }

      if (!enrollment && !isInstructor) {
        await onEnroll();
      }

      const uploaded = await uploadAndShareAssignmentFile(accessToken, selectedFile, {
        appName,
        courseCode: course.code,
        assignmentTitle: activeAssignment.title,
        onStageChange: setUploadStage,
        onProgress: setUploadPercent,
      });

      setUploadStage('saving_submission');
      await submitDriveAssignment(course, activeAssignment, user, {
        driveFileId: uploaded.fileId,
        driveFileName: uploaded.fileName,
        driveMimeType: uploaded.mimeType,
        driveFileSize: uploaded.fileSize,
        driveViewUrl: uploaded.webViewLink,
        driveDownloadUrl: uploaded.webContentLink,
        studentNote,
        isUpdate: Boolean(mySubmission),
      });

      setSelectedFile(null);
      setStudentNote('');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setUploadSuccessMsg(
        `File "${uploaded.fileName}" berhasil diunggah ke Google Drive Anda dan link akses publik telah dibagikan ke pengajar.`
      );
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearCachedDriveAccessToken();
      }
      setDriveError(
        err instanceof Error
          ? err.message
          : 'Gagal mengunggah dan membagikan file tugas.'
      );
    } finally {
      setUploading(false);
    }
  };

  const handleConfirmCancelSubmission = async () => {
    if (!mySubmission) return;
    setDriveError('');
    setCancelling(true);
    try {
      if (alsoDeleteDriveFile) {
        let token = getCachedDriveAccessToken();
        if (!token) {
          token = await onConnectDrive();
        }
        await deleteDriveFile(token, mySubmission.driveFileId);
      }
      await deleteAssignmentSubmission(course.id, mySubmission.id);
      setShowCancelModal(false);
      setAlsoDeleteDriveFile(false);
      setUploadSuccessMsg('Pengumpulan tugas berhasil dibatalkan.');
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearCachedDriveAccessToken();
      }
      setDriveError(
        err instanceof Error
          ? err.message
          : 'Gagal membatalkan pengumpulan tugas.'
      );
    } finally {
      setCancelling(false);
    }
  };

  const handleCreateAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateFormError('');
    if (newTitle.trim().length < 3) {
      setCreateFormError('Judul tugas minimal 3 karakter.');
      return;
    }
    if (newDesc.trim().length < 5) {
      setCreateFormError('Instruksi tugas minimal 5 karakter.');
      return;
    }

    setSavingAssignment(true);
    try {
      const createdId = await createAssignment(course, user, {
        title: newTitle,
        description: newDesc,
        dueDateText: newDueDate,
        maxScore: newMaxScore,
        allowedFormatsHint: newFormats,
      });
      setNewTitle('');
      setNewDesc('');
      setShowCreateModal(false);
      setSelectedAssignmentId(createdId);
    } catch (err) {
      setCreateFormError(
        err instanceof Error ? err.message : 'Gagal menerbitkan tugas.'
      );
    } finally {
      setSavingAssignment(false);
    }
  };

  const handleSaveGrade = async (sub: AssignmentSubmission) => {
    const draft = gradeDrafts[sub.id] ?? {
      score: String(sub.score || ''),
      feedback: sub.feedback || '',
    };
    const numericScore = Math.max(
      0,
      Math.min(activeAssignment?.maxScore ?? 100, Number(draft.score) || 0)
    );

    setGradeDrafts((prev) => ({
      ...prev,
      [sub.id]: { ...draft, saving: true, saved: false },
    }));

    try {
      await gradeAssignmentSubmission(course.id, sub.id, numericScore, draft.feedback);
      setGradeDrafts((prev) => ({
        ...prev,
        [sub.id]: {
          score: String(numericScore),
          feedback: draft.feedback,
          saving: false,
          saved: true,
        },
      }));
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Gagal menyimpan nilai.');
      setGradeDrafts((prev) => ({
        ...prev,
        [sub.id]: { ...draft, saving: false, saved: false },
      }));
    }
  };

  const handleCopyLink = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } catch {
      // Clipboard fallback not critical because open link is available
    }
  };

  return (
    <div className="space-y-6">
      {/* Google Drive Connection Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
              driveConnected
                ? 'bg-emerald-50 border-emerald-200 text-[#059669]'
                : 'bg-slate-50 border-slate-200 text-slate-600'
            }`}
          >
            <HardDrive className="w-4 h-4" />
          </div>
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-slate-900">
                Penyimpanan Google Drive Pribadi
              </p>
              <span
                className={`text-[11px] font-medium px-2 py-0.5 rounded-md ${
                  driveConnected
                    ? 'bg-emerald-50 text-[#059669] border border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}
              >
                {driveConnected ? 'Terhubung di Sesi Ini' : 'Perlu Otorisasi Drive'}
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed max-w-[66ch]">
              {driveConnected
                ? `File tugas yang Anda unggah akan masuk ke folder "${appName} - Tugas" di Google Drive Anda dan tautan akses publik dibagikan ke pengajar.`
                : 'Hubungkan Google Drive agar berkas tugas dapat diunggah langsung ke Drive pribadi Anda dan dibagikan otomatis ke pengajar.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {instructorMode && isInstructor && (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Buat Tugas Upload
            </button>
          )}

          <button
            type="button"
            onClick={handleConnectDriveClick}
            disabled={connectingDrive}
            className="inline-flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg shadow-2xs transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <GoogleMark />
            <span>
              {connectingDrive
                ? 'Menghubungkan...'
                : driveConnected
                  ? 'Perbarui Izin Drive'
                  : 'Hubungkan Google Drive'}
            </span>
          </button>
        </div>
      </div>

      {driveError && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5 text-xs text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{driveError}</span>
        </div>
      )}

      {uploadSuccessMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg flex items-start gap-2.5 text-xs text-[#059669]">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{uploadSuccessMsg}</span>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Assignment List Rail */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="font-display text-base font-bold text-slate-900">
            Daftar Tugas ({assignments.length})
          </h2>

          {assignments.length === 0 ? (
            <p className="text-sm text-slate-500">
              Belum ada tugas upload file pada kelas ini.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {assignments.map((asg) => {
                const isSelected = activeAssignment?.id === asg.id;
                const userSub = assignmentSubmissions.find(
                  (s) => s.assignmentId === asg.id && s.studentId === user.uid
                );
                const totalSubsForTask = assignmentSubmissions.filter(
                  (s) => s.assignmentId === asg.id
                ).length;

                return (
                  <button
                    key={asg.id}
                    type="button"
                    onClick={() => {
                      setSelectedAssignmentId(asg.id);
                      setSelectedFile(null);
                      setUploadSuccessMsg('');
                      setDriveError('');
                    }}
                    className={`w-full text-left py-3.5 px-3 rounded-lg transition-colors space-y-1.5 cursor-pointer ${
                      isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <p
                      className={`text-sm ${
                        isSelected
                          ? 'font-semibold text-slate-900'
                          : 'font-medium text-slate-700'
                      }`}
                    >
                      {asg.title}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 tabular-nums">
                      <span>Tenggat: {asg.dueDateText || 'Fleksibel'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Maks {asg.maxScore}</span>
                    </div>
                    {instructorMode && isInstructor ? (
                      <p className="text-xs font-medium text-[#1D4ED8] tabular-nums">
                        {totalSubsForTask} pengumpulan masuk
                      </p>
                    ) : userSub ? (
                      <p
                        className={`text-xs font-medium tabular-nums ${
                          userSub.status === 'graded'
                            ? 'text-[#059669]'
                            : 'text-[#1D4ED8]'
                        }`}
                      >
                        {userSub.status === 'graded'
                          ? `Dinilai: ${userSub.score}/${asg.maxScore}`
                          : 'Sudah dikumpulkan ke Drive'}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-500">Belum dikumpulkan</p>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Active Assignment Detail & Submission / Review Stage */}
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          {!activeAssignment ? (
            <div className="py-10 text-center space-y-2">
              <FolderUp className="w-8 h-8 text-slate-400 mx-auto" />
              <h3 className="font-display text-lg font-semibold text-slate-900">
                Belum Ada Tugas Upload Tersedia
              </h3>
              <p className="text-sm text-slate-600">
                Pengajar dapat menambahkan tugas pengumpulan berkas melalui Mode Pengajar.
              </p>
            </div>
          ) : (
            <>
              {/* Assignment Header & Instructions */}
              <div className="space-y-3 pb-5 border-b border-slate-200">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    Tenggat: {activeAssignment.dueDateText || 'Fleksibel'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Nilai Maksimal: {activeAssignment.maxScore}</span>
                  {activeAssignment.allowedFormatsHint && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Format: {activeAssignment.allowedFormatsHint}</span>
                    </>
                  )}
                </div>

                <h2 className="font-display text-2xl font-bold text-slate-900">
                  {activeAssignment.title}
                </h2>

                <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line max-w-[68ch]">
                  {activeAssignment.description}
                </p>
              </div>

              {instructorMode && isInstructor ? (
                /* Instructor Submissions Review & Grading Table */
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-lg font-bold text-slate-900">
                      Pengumpulan Peserta ({submissionsForActiveAssignment.length})
                    </h3>
                    <span className="text-xs text-slate-500">
                      Semua tautan otomatis dibuka dengan akses baca publik Google Drive
                    </span>
                  </div>

                  {submissionsForActiveAssignment.length === 0 ? (
                    <div className="py-10 text-center bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
                      <p className="text-sm font-medium text-slate-700">
                        Belum ada peserta yang mengumpulkan file untuk tugas ini.
                      </p>
                      <p className="text-xs text-slate-500">
                        Saat peserta mengunggah berkas ke Google Drive mereka, tautan publik akan langsung tampil di sini.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {submissionsForActiveAssignment.map((sub) => {
                        const draft = gradeDrafts[sub.id] ?? {
                          score: sub.status === 'graded' ? String(sub.score) : '',
                          feedback: sub.feedback || '',
                        };

                        return (
                          <div
                            key={sub.id}
                            className="p-4 sm:p-5 border border-slate-200 rounded-xl space-y-4 bg-slate-50/50"
                          >
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-sm font-semibold text-slate-900">
                                    {sub.studentName}
                                  </p>
                                  <span
                                    className={`text-[11px] font-medium px-2 py-0.5 rounded-md ${
                                      sub.status === 'graded'
                                        ? 'bg-emerald-50 text-[#059669] border border-emerald-200'
                                        : 'bg-blue-50 text-[#1D4ED8] border border-blue-200'
                                    }`}
                                  >
                                    {sub.status === 'graded'
                                      ? `Dinilai: ${sub.score}/${activeAssignment.maxScore}`
                                      : 'Menunggu Penilaian'}
                                  </span>
                                </div>
                                {sub.studentNote && (
                                  <p className="text-xs text-slate-600">
                                    Catatan peserta: &ldquo;{sub.studentNote}&rdquo;
                                  </p>
                                )}
                              </div>

                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#059669] shrink-0">
                                <Globe className="w-3.5 h-3.5" />
                                Link Publik Aktif
                              </span>
                            </div>

                            {/* Drive File Link Box */}
                            <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <FileText className="w-5 h-5 text-[#1D4ED8] shrink-0" />
                                <div className="min-w-0">
                                  <p className="text-sm font-medium text-slate-900 truncate">
                                    {sub.driveFileName}
                                  </p>
                                  <p className="text-xs text-slate-500 tabular-nums">
                                    {formatFileSize(sub.driveFileSize)} · Google Drive Peserta
                                  </p>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleCopyLink(sub.id, sub.driveViewUrl)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                                >
                                  {copiedId === sub.id ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-[#059669]" />
                                      <span>Tersalin</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Salin Link</span>
                                    </>
                                  )}
                                </button>
                                <a
                                  href={sub.driveViewUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg"
                                >
                                  <span>Buka File di Drive</span>
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              </div>
                            </div>

                            {/* Instructor Grading Controls */}
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end pt-1">
                              <div className="sm:col-span-3">
                                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                  Nilai (0–{activeAssignment.maxScore})
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  max={activeAssignment.maxScore}
                                  value={draft.score}
                                  onChange={(e) =>
                                    setGradeDrafts((prev) => ({
                                      ...prev,
                                      [sub.id]: {
                                        ...draft,
                                        score: e.target.value,
                                        saved: false,
                                      },
                                    }))
                                  }
                                  placeholder="0–100"
                                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                                />
                              </div>

                              <div className="sm:col-span-6">
                                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                  Umpan Balik Pengajar
                                </label>
                                <input
                                  type="text"
                                  maxLength={2000}
                                  value={draft.feedback}
                                  onChange={(e) =>
                                    setGradeDrafts((prev) => ({
                                      ...prev,
                                      [sub.id]: {
                                        ...draft,
                                        feedback: e.target.value,
                                        saved: false,
                                      },
                                    }))
                                  }
                                  placeholder="Catatan penilaian untuk peserta..."
                                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                                />
                              </div>

                              <div className="sm:col-span-3">
                                <button
                                  type="button"
                                  disabled={draft.saving}
                                  onClick={() => handleSaveGrade(sub)}
                                  className="w-full px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg cursor-pointer"
                                >
                                  {draft.saving
                                    ? 'Menyimpan...'
                                    : draft.saved
                                      ? 'Nilai Tersimpan'
                                      : 'Simpan Nilai'}
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                /* Student Upload & Current Submission View */
                <div className="space-y-6">
                  {mySubmission && (
                    <div className="p-5 border border-slate-200 rounded-xl bg-slate-50/70 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                                mySubmission.status === 'graded'
                                  ? 'text-[#059669]'
                                  : 'text-[#1D4ED8]'
                              }`}
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              {mySubmission.status === 'graded'
                                ? `Tugas Telah Dinilai (${mySubmission.score}/${activeAssignment.maxScore})`
                                : 'Tugas Berhasil Dikumpulkan ke Pengajar'}
                            </span>
                            {mySubmission.sharedPublicly && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md bg-emerald-50 text-[#059669] border border-emerald-200">
                                <Globe className="w-3 h-3" />
                                Link Publik Dibagikan
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-600">
                            File tersimpan di Google Drive Anda dan dapat langsung dibuka oleh pengajar.
                          </p>
                        </div>

                        {mySubmission.status === 'submitted' && (
                          <button
                            type="button"
                            onClick={() => {
                              setAlsoDeleteDriveFile(false);
                              setShowCancelModal(true);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Batalkan Pengumpulan
                          </button>
                        )}
                      </div>

                      <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <FileText className="w-5 h-5 text-[#1D4ED8] shrink-0" />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 truncate">
                              {mySubmission.driveFileName}
                            </p>
                            <p className="text-xs text-slate-500 tabular-nums">
                              {formatFileSize(mySubmission.driveFileSize)}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyLink(mySubmission.id, mySubmission.driveViewUrl)
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                          >
                            {copiedId === mySubmission.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#059669]" />
                                <span>Tersalin</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Salin Link</span>
                              </>
                            )}
                          </button>
                          <a
                            href={mySubmission.driveViewUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg"
                          >
                            <span>Lihat di Google Drive</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>

                      {mySubmission.studentNote && (
                        <p className="text-xs text-slate-600">
                          <span className="font-semibold text-slate-800">Catatan Anda:</span>{' '}
                          {mySubmission.studentNote}
                        </p>
                      )}

                      {mySubmission.status === 'graded' && (
                        <div className="p-3.5 bg-white border border-emerald-200 rounded-lg space-y-1">
                          <p className="text-xs font-semibold text-[#059669] tabular-nums">
                            Skor Akhir: {mySubmission.score} / {activeAssignment.maxScore}
                          </p>
                          <p className="text-xs text-slate-700">
                            <span className="font-semibold">Umpan Balik Pengajar:</span>{' '}
                            {mySubmission.feedback || 'Tidak ada catatan tambahan.'}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Upload Form (disabled if already graded by instructor) */}
                  {mySubmission?.status === 'graded' ? (
                    <p className="text-xs text-slate-500">
                      Tugas ini sudah dinilai oleh pengajar sehingga pengumpulan dikunci.
                    </p>
                  ) : (
                    <form onSubmit={handleSubmitFileToDrive} className="space-y-4">
                      <div className="space-y-2">
                        <label className="block text-xs font-semibold text-slate-800">
                          {mySubmission
                            ? 'Ganti File & Kirim Ulang ke Google Drive'
                            : 'Unggah Berkas Tugas ke Google Drive Anda'}
                        </label>

                        <div className="border-2 border-dashed border-slate-300 rounded-xl p-5 bg-slate-50/50 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <Upload className="w-5 h-5 text-[#1D4ED8] shrink-0" />
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-slate-900 truncate">
                                  {selectedFile
                                    ? selectedFile.name
                                    : 'Pilih dokumen, gambar, kode, atau arsip tugas Anda'}
                                </p>
                                <p className="text-xs text-slate-500 tabular-nums">
                                  {selectedFile
                                    ? `${formatFileSize(selectedFile.size)} · Siap diunggah & dibagikan otomatis`
                                    : activeAssignment.allowedFormatsHint || 'Maksimal 25 MB'}
                                </p>
                              </div>
                            </div>

                            <label className="inline-flex items-center justify-center px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer shrink-0">
                              <span>{selectedFile ? 'Ganti Pilihan File' : 'Pilih File'}</span>
                              <input
                                ref={fileInputRef}
                                type="file"
                                onChange={handleFileChange}
                                disabled={uploading}
                                className="sr-only"
                              />
                            </label>
                          </div>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Catatan untuk Pengajar (opsional)
                        </label>
                        <textarea
                          rows={2}
                          maxLength={1000}
                          disabled={uploading}
                          value={studentNote}
                          onChange={(e) => setStudentNote(e.target.value)}
                          placeholder="Tambahkan ringkasan singkat atau keterangan berkas jika diperlukan..."
                          className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                        />
                      </div>

                      {uploading && (
                        <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-lg space-y-2">
                          <div className="flex items-center justify-between text-xs font-medium text-[#1D4ED8]">
                            <span>{getStageLabel(uploadStage, appName)}</span>
                            {uploadStage === 'uploading_file' && (
                              <span className="font-mono tabular-nums">{uploadPercent}%</span>
                            )}
                          </div>
                          <div className="w-full h-1.5 bg-blue-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full bg-[#1D4ED8] transition-all duration-200 ${
                                uploadStage === 'preparing_folder'
                                  ? 'w-1/6'
                                  : uploadStage === 'uploading_file'
                                    ? uploadPercent >= 80
                                      ? 'w-5/6'
                                      : uploadPercent >= 50
                                        ? 'w-3/5'
                                        : 'w-1/3'
                                    : uploadStage === 'sharing_public'
                                      ? 'w-11/12'
                                      : 'w-full'
                              }`}
                            />
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <p className="text-xs text-slate-500">
                          File tetap tersimpan di Google Drive Anda dengan tautan publik otomatis bagi pengajar.
                        </p>
                        <button
                          type="submit"
                          disabled={uploading || !selectedFile}
                          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <FolderUp className="w-4 h-4" />
                          <span>
                            {uploading
                              ? 'Mengunggah ke Drive...'
                              : driveConnected
                                ? mySubmission
                                  ? 'Unggah Ulang & Bagikan Link'
                                  : 'Unggah ke Drive & Kirim ke Pengajar'
                                : 'Hubungkan Drive & Kirim Tugas'}
                          </span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Explicit Confirmation Modal for Cancelling / Deleting Drive File */}
      {showCancelModal && mySubmission && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display text-lg font-bold text-slate-900">
                Batalkan Pengumpulan Tugas?
              </h3>
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-slate-600 leading-relaxed">
              Pengumpulan tugas untuk berkas{' '}
              <span className="font-semibold text-slate-900">
                {mySubmission.driveFileName}
              </span>{' '}
              akan dihapus dari daftar pengumpulan pengajar.
            </p>

            <label className="flex items-start gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer">
              <input
                type="checkbox"
                checked={alsoDeleteDriveFile}
                onChange={(e) => setAlsoDeleteDriveFile(e.target.checked)}
                className="mt-0.5 accent-[#DC2626]"
              />
              <span className="text-xs text-slate-700 leading-relaxed">
                Hapus permanen juga file{' '}
                <span className="font-semibold">{mySubmission.driveFileName}</span> dari
                Google Drive saya.
              </span>
            </label>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setShowCancelModal(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
              >
                Pertahankan
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={handleConfirmCancelSubmission}
                className="px-4 py-2 text-xs font-medium text-white bg-[#DC2626] hover:bg-red-700 disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {cancelling ? 'Memproses...' : 'Ya, Batalkan Pengumpulan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create File Assignment Modal (Instructor) */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-lg font-bold text-slate-900">
                Buat Tugas Upload File (Google Drive)
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateAssignment} className="space-y-4">
              {createFormError && (
                <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  {createFormError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Judul Tugas
                </label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Contoh: Proyek Modul 3 - Proposal Arsitektur"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Instruksi Pengerjaan
                </label>
                <textarea
                  required
                  rows={4}
                  maxLength={3000}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Jelaskan berkas apa yang perlu disusun peserta..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Batas Waktu
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={newDueDate}
                    onChange={(e) => setNewDueDate(e.target.value)}
                    placeholder="Contoh: Jumat · 23:59 WIB"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nilai Maksimal (1–100)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={newMaxScore}
                    onChange={(e) => setNewMaxScore(Number(e.target.value) || 100)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Anjuran Format Berkas
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={newFormats}
                  onChange={(e) => setNewFormats(e.target.value)}
                  placeholder="Contoh: PDF, DOCX, atau ZIP (maks. 25 MB)"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingAssignment}
                  className="px-5 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
                >
                  {savingAssignment ? 'Menerbitkan...' : 'Terbitkan Tugas'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
