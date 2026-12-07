import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  Check,
  CheckCircle2,
  KeyRound,
  Lock,
  Share2,
  UserCheck,
} from 'lucide-react';
import { Course, Enrollment } from '../types/lms';
import { formatIdr } from '../utils/formatCurrency';

interface CourseWorkspaceHeaderProps {
  courses: Course[];
  activeCourse: Course;
  onSelectCourseId: (courseId: string) => void;
  user: User;
  enrollment: Enrollment | null;
  isInstructor: boolean;
  instructorMode: boolean;
  coursePaid: boolean;
  onToggleInstructorMode: (mode: boolean) => void;
  onEnroll: () => Promise<void>;
  enrolling: boolean;
  onJoinByCode?: (
    code: string
  ) => Promise<{ course: Course; status: 'joined' | 'opened' | 'payment_required' }>;
}

async function copyShareUrl(url: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(url);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = url;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const CourseWorkspaceHeader: React.FC<CourseWorkspaceHeaderProps> = ({
  courses,
  activeCourse,
  onSelectCourseId,
  enrollment,
  isInstructor,
  instructorMode,
  coursePaid,
  onToggleInstructorMode,
  onEnroll,
  enrolling,
  onJoinByCode,
}) => {
  const [copiedLink, setCopiedLink] = useState(false);
  const [showJoinCodeBox, setShowJoinCodeBox] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joiningCode, setJoiningCode] = useState(false);
  const [joinCodeError, setJoinCodeError] = useState('');

  const isLockedPaid =
    activeCourse.coursePrice > 0 && !isInstructor && !coursePaid;

  const handleShareCourse = async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?course_id=${encodeURIComponent(activeCourse.id)}&join_code=${encodeURIComponent(activeCourse.code)}`;
    const ok = await copyShareUrl(shareUrl);
    if (ok) {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onJoinByCode) return;
    setJoinCodeError('');
    setJoiningCode(true);
    try {
      await onJoinByCode(joinCodeInput);
      setJoinCodeInput('');
      setShowJoinCodeBox(false);
    } catch (err) {
      setJoinCodeError(
        err instanceof Error ? err.message : 'Kode kelas tidak ditemukan.'
      );
    } finally {
      setJoiningCode(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 print:hidden">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-mono font-medium text-slate-700">{activeCourse.code}</span>
            <span aria-hidden="true">·</span>
            <span>{activeCourse.category}</span>
            <span aria-hidden="true">·</span>
            <span>Pengajar: {activeCourse.instructorName}</span>
            <span aria-hidden="true">·</span>
            <span>{activeCourse.scheduleText}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono font-semibold text-slate-800 tabular-nums">
              {formatIdr(activeCourse.coursePrice)}
            </span>
            {activeCourse.certificateEnabled && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  Sertifikat {formatIdr(activeCourse.certificatePrice)}
                </span>
              </>
            )}
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 truncate">
            {activeCourse.title}
          </h1>
          {activeCourse.approvalStatus !== 'approved' && (
            <p
              className={`text-xs font-medium ${
                activeCourse.approvalStatus === 'pending'
                  ? 'text-amber-700'
                  : activeCourse.approvalStatus === 'inactive'
                    ? 'text-slate-600'
                    : 'text-red-600'
              }`}
            >
              {activeCourse.approvalStatus === 'pending'
                ? 'Status: Menunggu Persetujuan Admin (belum tampil di katalog publik)'
                : activeCourse.approvalStatus === 'inactive'
                  ? 'Status: Dinonaktifkan Admin'
                  : `Status: Ditolak Admin${activeCourse.approvalNote ? ` — ${activeCourse.approvalNote}` : ''}`}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {courses.length > 0 && (
            <select
              aria-label="Pilih kelas terdaftar"
              value={activeCourse.id}
              onChange={(e) => onSelectCourseId(e.target.value)}
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] max-w-[230px]"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.title}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => void handleShareCourse()}
            title="Salin tautan undangan kelas"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedLink ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#059669]" />
                <span className="text-[#059669]">Link Disalin</span>
              </>
            ) : (
              <>
                <Share2 className="w-3.5 h-3.5 text-[#1D4ED8]" />
                <span>Bagikan Link</span>
              </>
            )}
          </button>

          {onJoinByCode && (
            <button
              type="button"
              onClick={() => {
                setShowJoinCodeBox((prev) => !prev);
                setJoinCodeError('');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#1D4ED8]" />
              <span>Gabung Kode</span>
            </button>
          )}

          {isInstructor && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => onToggleInstructorMode(false)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  !instructorMode
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tampilan Peserta
              </button>
              <button
                type="button"
                onClick={() => onToggleInstructorMode(true)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  instructorMode
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Mode Pengajar
              </button>
            </div>
          )}

          {isLockedPaid ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 px-2 py-1.5 whitespace-nowrap shrink-0">
              <Lock className="w-3.5 h-3.5" />
              Terkunci · Perlu Pembayaran
            </span>
          ) : enrollment ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#059669] px-2 py-1.5 whitespace-nowrap shrink-0">
              <CheckCircle2 className="w-4 h-4" />
              {coursePaid && activeCourse.coursePrice > 0 ? 'Lunas & Terdaftar' : 'Terdaftar'}
            </span>
          ) : (
            <button
              type="button"
              disabled={enrolling}
              onClick={onEnroll}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5" />
              {enrolling ? 'Mendaftar...' : 'Ikuti Kelas Ini'}
            </button>
          )}
        </div>
      </div>

      {showJoinCodeBox && onJoinByCode && (
        <form
          onSubmit={handleJoinSubmit}
          className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3"
        >
          <p className="text-xs text-slate-600">
            Masukkan kode kelas (contoh: <span className="font-mono font-semibold">IF-402</span>) untuk langsung bergabung ke kelas lain:
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value)}
              placeholder="Kode kelas..."
              className="px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
            <button
              type="submit"
              disabled={joiningCode}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {joiningCode ? 'Memeriksa...' : 'Gabung Sekarang'}
            </button>
            {joinCodeError && (
              <span className="text-xs text-red-600">{joinCodeError}</span>
            )}
          </div>
        </form>
      )}
    </div>
  );
};
