import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  Assignment,
  AssignmentSubmission,
  Course,
  Enrollment,
  PaymentRecordClient,
  QuestionType,
  Quiz,
  QuizQuestion,
  QuizSubmission,
} from '../types/lms';
import { createQuiz, submitAutoGradedQuiz } from '../services/lmsService';
import { autoGradeQuiz, StudentDraftAnswer } from '../utils/autoGrader';
import { PaymentLockGate } from './PaymentLockGate';
import { AssignmentDriveSection } from './AssignmentDriveSection';

interface AssessmentViewProps {
  user: User;
  appName: string;
  course: Course;
  quizzes: Quiz[];
  submissions: QuizSubmission[];
  assignments: Assignment[];
  assignmentSubmissions: AssignmentSubmission[];
  driveConnected: boolean;
  onConnectDrive: () => Promise<string>;
  enrollment: Enrollment | null;
  isInstructor: boolean;
  instructorMode: boolean;
  coursePaid: boolean;
  payments: PaymentRecordClient[];
  xenditConfigured: boolean;
  onRefreshPayments: () => Promise<void>;
  onEnroll: () => Promise<void>;
}

const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  multiple_choice: 'Pilihan Ganda',
  true_false: 'Benar / Salah',
  short_answer: 'Isian Kata Kunci',
};

export const AssessmentView: React.FC<AssessmentViewProps> = ({
  user,
  appName,
  course,
  quizzes,
  submissions,
  assignments,
  assignmentSubmissions,
  driveConnected,
  onConnectDrive,
  enrollment,
  isInstructor,
  instructorMode,
  coursePaid,
  payments,
  xenditConfigured,
  onRefreshPayments,
  onEnroll,
}) => {
  const [activeSubView, setActiveSubView] = useState<'kuis' | 'tugas' | 'rekap'>('kuis');
  const [selectedQuizId, setSelectedQuizId] = useState<string>('');
  const [takingQuiz, setTakingQuiz] = useState(false);
  const [draftAnswers, setDraftAnswers] = useState<Record<string, StudentDraftAnswer>>({});
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [submittingQuiz, setSubmittingQuiz] = useState(false);
  const [latestResult, setLatestResult] = useState<QuizSubmission | null>(null);
  const [gradeSearch, setGradeSearch] = useState('');

  // Quiz builder modal state
  const [showQuizBuilder, setShowQuizBuilder] = useState(false);
  const [quizTitle, setQuizTitle] = useState('');
  const [quizDesc, setQuizDesc] = useState('');
  const [passingScore, setPassingScore] = useState(70);
  const [durationMinutes, setDurationMinutes] = useState(20);
  const [builderQuestions, setBuilderQuestions] = useState<QuizQuestion[]>([
    {
      id: 'q1',
      type: 'multiple_choice',
      prompt: '',
      options: ['', '', '', ''],
      correctOptionIndex: 0,
      expectedKeywords: [],
      points: 50,
      explanation: '',
    },
  ]);
  const [savingQuiz, setSavingQuiz] = useState(false);
  const [quizFormError, setQuizFormError] = useState('');

  useEffect(() => {
    if (quizzes.length > 0 && !quizzes.some((q) => q.id === selectedQuizId)) {
      setSelectedQuizId(quizzes[0].id);
      setTakingQuiz(false);
      setLatestResult(null);
    }
  }, [quizzes, selectedQuizId]);

  const activeQuiz = useMemo(
    () => quizzes.find((q) => q.id === selectedQuizId) || quizzes[0] || null,
    [quizzes, selectedQuizId]
  );

  // Countdown timer when taking quiz
  useEffect(() => {
    if (!takingQuiz || secondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [takingQuiz, secondsLeft]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleStartQuiz = async () => {
    if (!activeQuiz) return;
    if (!enrollment && !isInstructor) {
      await onEnroll();
    }
    setDraftAnswers({});
    setLatestResult(null);
    setSecondsLeft(activeQuiz.durationMinutes * 60);
    setTakingQuiz(true);
  };

  const handleSubmitQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuiz) return;

    setSubmittingQuiz(true);
    try {
      if (!enrollment && !isInstructor) {
        await onEnroll();
      }
      const result = autoGradeQuiz(activeQuiz, draftAnswers);
      const saved = await submitAutoGradedQuiz(course, activeQuiz, user, result);
      setLatestResult(saved);
      setTakingQuiz(false);
    } finally {
      setSubmittingQuiz(false);
    }
  };

  const quizSubmissionsForActive = useMemo(() => {
    if (!activeQuiz) return [];
    return submissions.filter((s) => s.quizId === activeQuiz.id && s.studentId === user.uid);
  }, [submissions, activeQuiz, user.uid]);

  const filteredGradebook = useMemo(() => {
    const q = gradeSearch.trim().toLowerCase();
    return submissions.filter((s) => {
      if (!q) return true;
      return (
        s.studentName.toLowerCase().includes(q) ||
        s.quizTitle.toLowerCase().includes(q)
      );
    });
  }, [submissions, gradeSearch]);

  const avgScore = useMemo(() => {
    if (filteredGradebook.length === 0) return 0;
    const sum = filteredGradebook.reduce((acc, s) => acc + s.score, 0);
    return Math.round(sum / filteredGradebook.length);
  }, [filteredGradebook]);

  const passRate = useMemo(() => {
    if (filteredGradebook.length === 0) return 0;
    const passedCount = filteredGradebook.filter((s) => s.passed).length;
    return Math.round((passedCount / filteredGradebook.length) * 100);
  }, [filteredGradebook]);

  const handleExportCsv = () => {
    const header = ['Nama Peserta', 'Judul Kuis', 'Skor', 'Poin Diperoleh', 'Maks Poin', 'Status'];
    const rows = filteredGradebook.map((s) => [
      `"${s.studentName.replace(/"/g, '""')}"`,
      `"${s.quizTitle.replace(/"/g, '""')}"`,
      String(s.score),
      String(s.earnedPoints),
      String(s.maxPoints),
      s.passed ? 'Lulus' : 'Belum Lulus',
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rekap-nilai-${course.code.toLowerCase()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Builder helpers
  const addBuilderQuestion = () => {
    const idx = builderQuestions.length + 1;
    setBuilderQuestions((prev) => [
      ...prev,
      {
        id: `q${idx}_${Date.now()}`,
        type: 'multiple_choice',
        prompt: '',
        options: ['', '', '', ''],
        correctOptionIndex: 0,
        expectedKeywords: [],
        points: 25,
        explanation: '',
      },
    ]);
  };

  const updateBuilderQuestion = (index: number, patch: Partial<QuizQuestion>) => {
    setBuilderQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== index) return q;
        const next = { ...q, ...patch };
        if (patch.type === 'true_false') {
          next.options = ['Benar', 'Salah'];
          next.correctOptionIndex = 0;
        } else if (patch.type === 'multiple_choice' && q.options.length < 2) {
          next.options = ['', '', '', ''];
          next.correctOptionIndex = 0;
        } else if (patch.type === 'short_answer') {
          next.options = [];
        }
        return next;
      })
    );
  };

  const handleSaveQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuizFormError('');
    if (quizTitle.trim().length < 3) {
      setQuizFormError('Judul kuis minimal 3 karakter.');
      return;
    }
    if (quizDesc.trim().length < 5) {
      setQuizFormError('Deskripsi kuis minimal 5 karakter.');
      return;
    }
    for (let i = 0; i < builderQuestions.length; i++) {
      const q = builderQuestions[i];
      if (q.prompt.trim().length < 5) {
        setQuizFormError(`Pertanyaan nomor ${i + 1} belum diisi lengkap.`);
        return;
      }
      if (q.type === 'multiple_choice' && q.options.some((o) => o.trim().length === 0)) {
        setQuizFormError(`Seluruh opsi jawaban pertanyaan nomor ${i + 1} wajib diisi.`);
        return;
      }
      if (q.type === 'short_answer' && q.expectedKeywords.length === 0) {
        setQuizFormError(`Masukkan minimal 1 kata kunci penilaian untuk soal isian nomor ${i + 1}.`);
        return;
      }
    }

    setSavingQuiz(true);
    try {
      await createQuiz(course, user, {
        title: quizTitle,
        description: quizDesc,
        passingScore,
        durationMinutes,
        questions: builderQuestions.map((q) => ({
          ...q,
          prompt: q.prompt.trim(),
          options: q.options.map((o) => o.trim()),
          explanation: q.explanation.trim() || 'Jawaban telah dievaluasi otomatis sesuai kunci.',
        })),
      });
      setQuizTitle('');
      setQuizDesc('');
      setShowQuizBuilder(false);
    } catch (err) {
      setQuizFormError(err instanceof Error ? err.message : 'Gagal membuat kuis.');
    } finally {
      setSavingQuiz(false);
    }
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
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg max-w-full overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveSubView('kuis')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeSubView === 'kuis'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Kuis &amp; Evaluasi Otomatis
          </button>
          <button
            type="button"
            onClick={() => setActiveSubView('tugas')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeSubView === 'tugas'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tugas Upload Drive ({assignments.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubView('rekap')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeSubView === 'rekap'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Rekap Nilai ({submissions.length})
          </button>
        </div>

        {activeSubView === 'kuis' && instructorMode && isInstructor && (
          <button
            type="button"
            onClick={() => setShowQuizBuilder(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Buat Kuis Otomatis
          </button>
        )}
      </div>

      {activeSubView === 'tugas' ? (
        <AssignmentDriveSection
          user={user}
          appName={appName}
          course={course}
          assignments={assignments}
          assignmentSubmissions={assignmentSubmissions}
          enrollment={enrollment}
          isInstructor={isInstructor}
          instructorMode={instructorMode}
          driveConnected={driveConnected}
          onConnectDrive={onConnectDrive}
          onEnroll={onEnroll}
        />
      ) : activeSubView === 'kuis' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Quiz Selector Rail */}
          <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="font-display text-base font-bold text-slate-900">
              Daftar Penilaian ({quizzes.length})
            </h2>

            {quizzes.length === 0 ? (
              <p className="text-sm text-slate-500">
                Belum ada kuis pada kelas ini.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {quizzes.map((q) => {
                  const isSelected = activeQuiz?.id === q.id;
                  const bestAttempt = submissions
                    .filter((s) => s.quizId === q.id && s.studentId === user.uid)
                    .sort((a, b) => b.score - a.score)[0];

                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => {
                        setSelectedQuizId(q.id);
                        setTakingQuiz(false);
                        setLatestResult(null);
                      }}
                      className={`w-full text-left py-3.5 px-3 rounded-lg transition-colors space-y-1.5 cursor-pointer ${
                        isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <p
                        className={`text-sm ${
                          isSelected ? 'font-semibold text-slate-900' : 'font-medium text-slate-700'
                        }`}
                      >
                        {q.title}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 tabular-nums">
                        <span>{q.questions.length} soal</span>
                        <span aria-hidden="true">·</span>
                        <span>{q.durationMinutes} mnt</span>
                        <span aria-hidden="true">·</span>
                        <span>KKM {q.passingScore}</span>
                      </div>
                      {bestAttempt && (
                        <p
                          className={`text-xs font-medium tabular-nums ${
                            bestAttempt.passed ? 'text-[#059669]' : 'text-[#DC2626]'
                          }`}
                        >
                          Nilai Terbaik: {bestAttempt.score}/100 ({bestAttempt.passed ? 'Lulus' : 'Belum Lulus'})
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </aside>

          {/* Main Quiz Stage */}
          <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
            {!activeQuiz ? (
              <div className="py-10 text-center space-y-2">
                <ClipboardCheck className="w-8 h-8 text-slate-400 mx-auto" />
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  Belum Ada Kuis Tersedia
                </h3>
                <p className="text-sm text-slate-600">
                  Pengajar dapat membuat kuis pilihan ganda, benar/salah, atau isian kata kunci melalui Mode Pengajar.
                </p>
              </div>
            ) : takingQuiz ? (
              /* Active Quiz Taking Form */
              <form onSubmit={handleSubmitQuiz} className="space-y-8">
                <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
                  <div>
                    <h2 className="font-display text-xl font-bold text-slate-900">
                      {activeQuiz.title}
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Penilaian otomatis akan langsung menghitung skor begitu jawaban dikirim.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-100 rounded-lg font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    <Clock className="w-4 h-4 text-[#1D4ED8]" />
                    <span>{formatTimer(secondsLeft)}</span>
                  </div>
                </div>

                <div className="space-y-8 divide-y divide-slate-200">
                  {activeQuiz.questions.map((question, idx) => {
                    const draft = draftAnswers[question.id] || {
                      selectedOptionIndex: null,
                      textAnswer: '',
                    };
                    return (
                      <div key={question.id} className={idx > 0 ? 'pt-7 space-y-4' : 'space-y-4'}>
                        <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
                          <span>
                            Soal {String(idx + 1).padStart(2, '0')} · {QUESTION_TYPE_LABEL[question.type]}
                          </span>
                          <span className="font-mono tabular-nums">{question.points} poin</span>
                        </div>

                        <p className="text-base font-medium text-slate-900 leading-relaxed">
                          {question.prompt}
                        </p>

                        {question.type === 'short_answer' ? (
                          <div className="space-y-2">
                            <textarea
                              rows={3}
                              maxLength={1000}
                              value={draft.textAnswer}
                              onChange={(e) =>
                                setDraftAnswers((prev) => ({
                                  ...prev,
                                  [question.id]: {
                                    selectedOptionIndex: null,
                                    textAnswer: e.target.value,
                                  },
                                }))
                              }
                              placeholder="Tuliskan jawaban Anda secara jelas dan sertakan konsep kunci..."
                              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                            />
                            <p className="text-xs text-slate-500">
                              Sistem penilaian otomatis mencocokkan {question.expectedKeywords.length} konsep kata kunci dari jawaban Anda.
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {question.options.map((option, optIdx) => {
                              const isSelected = draft.selectedOptionIndex === optIdx;
                              return (
                                <label
                                  key={optIdx}
                                  className={`flex items-start gap-3 p-3.5 border rounded-lg cursor-pointer transition-colors ${
                                    isSelected
                                      ? 'border-[#1D4ED8] bg-blue-50/40'
                                      : 'border-slate-200 hover:border-slate-300'
                                  }`}
                                >
                                  <input
                                    type="radio"
                                    name={`question_${question.id}`}
                                    checked={isSelected}
                                    onChange={() =>
                                      setDraftAnswers((prev) => ({
                                        ...prev,
                                        [question.id]: {
                                          selectedOptionIndex: optIdx,
                                          textAnswer: '',
                                        },
                                      }))
                                    }
                                    className="mt-0.5 accent-[#1D4ED8]"
                                  />
                                  <span className="text-sm text-slate-800">{option}</span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="pt-6 border-t border-slate-200 flex items-center justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => setTakingQuiz(false)}
                    className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={submittingQuiz}
                    className="px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg cursor-pointer"
                  >
                    {submittingQuiz ? 'Menilai Jawaban...' : 'Kirim & Nilai Otomatis'}
                  </button>
                </div>
              </form>
            ) : latestResult ? (
              /* Instant Automated Grading Report */
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {latestResult.passed ? (
                        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#059669]">
                          <CheckCircle2 className="w-5 h-5" />
                          Lulus Evaluasi
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#DC2626]">
                          <AlertCircle className="w-5 h-5" />
                          Belum Memenuhi KKM
                        </span>
                      )}
                    </div>
                    <h2 className="font-display text-2xl font-bold text-slate-900">
                      {latestResult.quizTitle}
                    </h2>
                    <p className="text-xs text-slate-500 tabular-nums">
                      Poin diperoleh: {latestResult.earnedPoints} / {latestResult.maxPoints} · Batas lulus: {activeQuiz.passingScore}
                    </p>
                  </div>

                  <div className="text-left sm:text-right">
                    <p className="text-xs text-slate-500">Skor Akhir Otomatis</p>
                    <p className="font-mono text-4xl font-bold text-slate-900 tabular-nums">
                      {latestResult.score}
                      <span className="text-lg font-normal text-slate-400">/100</span>
                    </p>
                  </div>
                </div>

                <div className="space-y-5 divide-y divide-slate-200">
                  {latestResult.answers.map((ans, idx) => (
                    <div key={ans.questionId} className={idx > 0 ? 'pt-5 space-y-2.5' : 'space-y-2.5'}>
                      <div className="flex items-center justify-between gap-3">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                            ans.isCorrect ? 'text-[#059669]' : 'text-[#DC2626]'
                          }`}
                        >
                          {ans.isCorrect ? (
                            <CheckCircle2 className="w-4 h-4" />
                          ) : (
                            <AlertCircle className="w-4 h-4" />
                          )}
                          Soal {idx + 1}: {ans.isCorrect ? 'Tepat' : 'Perlu Perbaikan'}
                        </span>
                        <span className="font-mono text-xs text-slate-600 tabular-nums">
                          {ans.earnedPoints} / {ans.maxPoints} poin
                        </span>
                      </div>

                      <p className="text-sm font-medium text-slate-900">{ans.prompt}</p>

                      {ans.questionType === 'short_answer' ? (
                        <div className="text-xs space-y-1.5 text-slate-600 bg-slate-50 p-3.5 rounded-lg border border-slate-200">
                          <p>
                            <span className="font-semibold text-slate-800">Jawaban Anda:</span>{' '}
                            {ans.textAnswer || '(Kosong)'}
                          </p>
                          {ans.matchedKeywords.length > 0 && (
                            <p className="text-[#059669]">
                              Kata kunci terpenuhi: {ans.matchedKeywords.join(', ')}
                            </p>
                          )}
                          {ans.missingKeywords.length > 0 && (
                            <p className="text-[#D97706]">
                              Kata kunci belum tercakup: {ans.missingKeywords.join(', ')}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-600">
                          Pilihan Anda:{' '}
                          <span className="font-medium text-slate-900">
                            {ans.selectedOptionIndex !== null
                              ? activeQuiz.questions[idx]?.options[ans.selectedOptionIndex] ?? '-'
                              : '(Tidak dijawab)'}
                          </span>
                        </p>
                      )}

                      <p className="text-xs text-slate-600 leading-relaxed">
                        <span className="font-semibold text-slate-700">Pembahasan:</span> {ans.explanation}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="pt-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveSubView('rekap')}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    Lihat di Rekap Nilai
                  </button>
                  <button
                    type="button"
                    onClick={handleStartQuiz}
                    className="px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
                  >
                    Kerjakan Ulang Kuis
                  </button>
                </div>
              </div>
            ) : (
              /* Quiz Overview Before Starting */
              <div className="space-y-6">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                    <span>{activeQuiz.questions.length} butir soal</span>
                    <span aria-hidden="true">·</span>
                    <span>Durasi {activeQuiz.durationMinutes} menit</span>
                    <span aria-hidden="true">·</span>
                    <span>Batas lulus {activeQuiz.passingScore}/100</span>
                  </div>
                  <h2 className="font-display text-2xl font-bold text-slate-900">
                    {activeQuiz.title}
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed max-w-[68ch]">
                    {activeQuiz.description}
                  </p>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs text-slate-600 space-y-1.5">
                  <p className="font-semibold text-slate-800">Mekanisme Penilaian Otomatis:</p>
                  <p>
                    Soal pilihan ganda &amp; benar/salah dikoreksi langsung dengan kunci jawaban, sedangkan soal uraian singkat dinilai menggunakan pencocokan kata kunci rubrik secara otomatis.
                  </p>
                </div>

                {quizSubmissionsForActive.length > 0 && (
                  <div className="space-y-2 border-t border-slate-100 pt-4">
                    <h3 className="text-xs font-semibold text-slate-700">
                      Riwayat Pengerjaan Anda ({quizSubmissionsForActive.length})
                    </h3>
                    <div className="divide-y divide-slate-100">
                      {quizSubmissionsForActive.slice(0, 3).map((sub) => (
                        <div
                          key={sub.id}
                          className="py-2 flex items-center justify-between text-xs"
                        >
                          <span className="text-slate-600">
                            {sub.passed ? 'Lulus Evaluasi' : 'Belum Lulus'} · {sub.earnedPoints}/{sub.maxPoints} poin
                          </span>
                          <div className="flex items-center gap-3">
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {sub.score}/100
                            </span>
                            <button
                              type="button"
                              onClick={() => setLatestResult(sub)}
                              className="text-[#1D4ED8] hover:underline font-medium cursor-pointer"
                            >
                              Lihat Pembahasan
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleStartQuiz}
                    className="px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors cursor-pointer"
                  >
                    Mulai Kerjakan Kuis
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      ) : (
        /* Gradebook Table */
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900">
                {instructorMode && isInstructor
                  ? 'Rekap Nilai Seluruh Peserta'
                  : 'Transkrip Nilai Kuis Anda'}
              </h2>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                Rata-rata skor: {avgScore}/100 · Tingkat kelulusan: {passRate}%
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                type="search"
                value={gradeSearch}
                onChange={(e) => setGradeSearch(e.target.value)}
                placeholder="Cari peserta atau kuis..."
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
              {filteredGradebook.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh CSV
                </button>
              )}
            </div>
          </div>

          {filteredGradebook.length === 0 ? (
            <div className="py-10 text-center space-y-2 border-t border-slate-100">
              <p className="text-sm font-medium text-slate-700">Belum ada riwayat nilai kuis.</p>
              <p className="text-xs text-slate-500">
                Kerjakan kuis pada tab Kuis &amp; Evaluasi Otomatis untuk melihat hasil penilaian di sini.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <th className="py-3 pr-4">Peserta</th>
                    <th className="py-3 px-4">Kuis</th>
                    <th className="py-3 px-4 text-right">Poin</th>
                    <th className="py-3 px-4 text-right">Skor</th>
                    <th className="py-3 pl-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredGradebook.map((sub) => (
                    <tr key={sub.id} className="hover:bg-slate-50">
                      <td className="py-3 pr-4 font-medium text-slate-900">{sub.studentName}</td>
                      <td className="py-3 px-4 text-slate-600">{sub.quizTitle}</td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-slate-600 tabular-nums">
                        {sub.earnedPoints} / {sub.maxPoints}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {sub.score}
                      </td>
                      <td className="py-3 pl-4">
                        {sub.passed ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#059669]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Lulus
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#DC2626]">
                            <AlertCircle className="w-3.5 h-3.5" />
                            Belum Lulus
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Instructor Quiz Builder Modal */}
      {showQuizBuilder && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-lg font-bold text-slate-900">
                Buat Kuis Penilaian Otomatis
              </h3>
              <button
                type="button"
                onClick={() => setShowQuizBuilder(false)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveQuiz} className="space-y-5">
              {quizFormError && (
                <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  {quizFormError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Judul Kuis
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={quizTitle}
                    onChange={(e) => setQuizTitle(e.target.value)}
                    placeholder="Contoh: Kuis Pemahaman Konsep Modul 2"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Petunjuk Pengerjaan
                  </label>
                  <textarea
                    required
                    rows={2}
                    maxLength={1000}
                    value={quizDesc}
                    onChange={(e) => setQuizDesc(e.target.value)}
                    placeholder="Jelaskan cakupan materi kuis ini..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Batas Lulus / KKM (0–100)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={passingScore}
                    onChange={(e) => setPassingScore(Number(e.target.value) || 70)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Durasi (menit)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value) || 15)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="space-y-4 border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-display text-sm font-bold text-slate-900">
                    Daftar Soal ({builderQuestions.length})
                  </h4>
                  <button
                    type="button"
                    onClick={addBuilderQuestion}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah Soal
                  </button>
                </div>

                {builderQuestions.map((q, qIdx) => (
                  <div
                    key={q.id}
                    className="p-4 border border-slate-200 rounded-lg space-y-3 bg-slate-50/60"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-semibold text-slate-700">
                        Soal #{qIdx + 1}
                      </span>
                      <div className="flex items-center gap-2">
                        <select
                          value={q.type}
                          onChange={(e) =>
                            updateBuilderQuestion(qIdx, { type: e.target.value as QuestionType })
                          }
                          className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                        >
                          <option value="multiple_choice">Pilihan Ganda</option>
                          <option value="true_false">Benar / Salah</option>
                          <option value="short_answer">Isian Kata Kunci</option>
                        </select>
                        <input
                          type="number"
                          min={5}
                          max={100}
                          value={q.points}
                          onChange={(e) =>
                            updateBuilderQuestion(qIdx, { points: Number(e.target.value) || 10 })
                          }
                          aria-label="Bobot poin"
                          className="w-20 px-2 py-1 text-xs border border-slate-300 rounded bg-white font-mono"
                        />
                        {builderQuestions.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setBuilderQuestions((prev) => prev.filter((_, idx) => idx !== qIdx))
                            }
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <input
                      type="text"
                      required
                      value={q.prompt}
                      onChange={(e) => updateBuilderQuestion(qIdx, { prompt: e.target.value })}
                      placeholder="Tulis pertanyaan di sini..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />

                    {q.type === 'short_answer' ? (
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">
                          Kata Kunci Penilaian Otomatis (pisahkan dengan koma)
                        </label>
                        <input
                          type="text"
                          value={q.expectedKeywords.join(', ')}
                          onChange={(e) =>
                            updateBuilderQuestion(qIdx, {
                              expectedKeywords: e.target.value
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            })
                          }
                          placeholder="Contoh: validasi, privasi, otorisasi"
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {q.options.map((opt, optIdx) => (
                          <div key={optIdx} className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`correct_${q.id}`}
                              checked={q.correctOptionIndex === optIdx}
                              onChange={() =>
                                updateBuilderQuestion(qIdx, { correctOptionIndex: optIdx })
                              }
                              aria-label={`Tandai opsi ${optIdx + 1} benar`}
                            />
                            <input
                              type="text"
                              readOnly={q.type === 'true_false'}
                              value={opt}
                              onChange={(e) => {
                                const nextOpts = [...q.options];
                                nextOpts[optIdx] = e.target.value;
                                updateBuilderQuestion(qIdx, { options: nextOpts });
                              }}
                              placeholder={`Pilihan ${optIdx + 1}`}
                              className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded bg-white"
                            />
                          </div>
                        ))}
                        <p className="text-[11px] text-slate-500">
                          Pilih tombol radio di sebelah kiri untuk menandai kunci jawaban benar.
                        </p>
                      </div>
                    )}

                    <input
                      type="text"
                      value={q.explanation}
                      onChange={(e) => updateBuilderQuestion(qIdx, { explanation: e.target.value })}
                      placeholder="Pembahasan jawaban (ditampilkan setelah peserta mengirim kuis)"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    />
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowQuizBuilder(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingQuiz}
                  className="px-5 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
                >
                  {savingQuiz ? 'Menyimpan...' : 'Terbitkan Kuis'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
