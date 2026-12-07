import { Course, CourseModule, Enrollment, QuizSubmission } from '../types/lms';

export interface PrerequisiteCheckItem {
  id: string;
  label: string;
  detail: string;
  met: boolean;
}

export interface CertificateEligibilityResult {
  eligible: boolean;
  moduleProgressPct: number;
  bestQuizScore: number;
  attendedCount: number;
  checks: PrerequisiteCheckItem[];
  summaryText: string;
}

export function evaluateCertificateEligibility(
  course: Course,
  modules: CourseModule[],
  enrollment: Enrollment | null,
  submissions: QuizSubmission[],
  studentId: string
): CertificateEligibilityResult {
  const completedIds = enrollment?.completedModuleIds ?? [];
  const completedSet = new Set(completedIds);
  const totalModules = modules.length;
  const completedCount = modules.filter((m) => completedSet.has(m.id)).length;
  const moduleProgressPct =
    totalModules > 0 ? Math.round((completedCount / totalModules) * 100) : 0;

  const studentSubs = submissions.filter((s) => s.studentId === studentId);
  const bestQuizScore =
    studentSubs.length > 0 ? Math.max(...studentSubs.map((s) => s.score)) : 0;
  const attendedCount = enrollment?.attendedSessions?.length ?? 0;

  const checks: PrerequisiteCheckItem[] = [];

  if (!course.certificateEnabled) {
    return {
      eligible: false,
      moduleProgressPct,
      bestQuizScore,
      attendedCount,
      checks: [
        {
          id: 'enabled',
          label: 'Program Sertifikat Kelas',
          detail: 'Pengajar menonaktifkan penerbitan sertifikat untuk kelas ini.',
          met: false,
        },
      ],
      summaryText: 'Sertifikat tidak diaktifkan.',
    };
  }

  // 1. Module completion rule
  if (course.certificateRequirementMode === 'all_modules') {
    const met = totalModules > 0 && completedCount >= totalModules;
    checks.push({
      id: 'modules_all',
      label: 'Menyelesaikan seluruh modul pembelajaran',
      detail: `${completedCount} dari ${totalModules} modul selesai`,
      met,
    });
  } else if (course.certificateRequirementMode === 'specific_modules') {
    const requiredIds =
      course.certificateRequiredModuleIds.length > 0
        ? course.certificateRequiredModuleIds
        : modules.map((m) => m.id);
    const validRequired = modules.filter((m) => requiredIds.includes(m.id));
    const doneRequired = validRequired.filter((m) => completedSet.has(m.id));
    const missingNames = validRequired
      .filter((m) => !completedSet.has(m.id))
      .map((m) => m.title);
    const met = validRequired.length > 0 && doneRequired.length >= validRequired.length;
    checks.push({
      id: 'modules_specific',
      label: `Menyelesaikan ${validRequired.length} modul wajib pilihan pengajar`,
      detail: met
        ? `Seluruh ${validRequired.length} modul wajib telah selesai`
        : `Belum selesai: ${missingNames.slice(0, 2).join(', ')}${missingNames.length > 2 ? ` (+${missingNames.length - 2} lainnya)` : ''}`,
      met,
    });
  } else {
    const targetPct = Math.max(1, Math.min(100, course.certificateMinModulePercentage || 100));
    const met = totalModules > 0 && moduleProgressPct >= targetPct;
    checks.push({
      id: 'modules_pct',
      label: `Mencapai progres modul minimal ${targetPct}%`,
      detail: `Progres saat ini ${moduleProgressPct}% (${completedCount}/${totalModules} modul)`,
      met,
    });
  }

  // 2. Optional minimum quiz score
  if (course.certificateMinQuizScore > 0) {
    const met = bestQuizScore >= course.certificateMinQuizScore;
    checks.push({
      id: 'quiz_min',
      label: `Skor kuis penilaian otomatis minimal ${course.certificateMinQuizScore}/100`,
      detail:
        studentSubs.length > 0
          ? `Skor terbaik Anda: ${bestQuizScore}/100`
          : 'Belum ada kuis yang dikerjakan',
      met,
    });
  }

  // 3. Optional live session attendance
  if (course.certificateRequireLiveAttendance) {
    const met = attendedCount >= 1;
    checks.push({
      id: 'live_attendance',
      label: 'Mengikuti minimal 1 sesi kelas daring live',
      detail: met
        ? `${attendedCount} sesi live tercatat hadir`
        : 'Belum ada presensi sesi live yang tercatat',
      met,
    });
  }

  const eligible = checks.length > 0 && checks.every((c) => c.met);
  const summaryParts = [`${completedCount}/${totalModules} modul selesai (${moduleProgressPct}%)`];
  if (course.certificateMinQuizScore > 0) {
    summaryParts.push(`Skor terbaik ${bestQuizScore}/100`);
  }

  return {
    eligible,
    moduleProgressPct,
    bestQuizScore,
    attendedCount,
    checks,
    summaryText: summaryParts.join(' · '),
  };
}
