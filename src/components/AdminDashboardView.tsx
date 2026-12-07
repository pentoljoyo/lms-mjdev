import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  PowerOff,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { AdminUserRecord, Course } from '../types/lms';
import {
  addAdminUser,
  AdminCourseEnrollmentMetrics,
  deleteCourseCascadeAsAdmin,
  fetchAdminCourseEnrollmentMetrics,
  PRIMARY_ADMIN_EMAIL,
  removeAdminUser,
  reviewCourseApproval,
  subscribeAdminUsers,
  subscribeAllCoursesForAdmin,
  updateAppNameSetting,
} from '../services/lmsService';
import {
  AdminAnalyticsResponse,
  fetchAdminAnalytics,
} from '../services/paymentApi';
import { formatIdr } from '../utils/formatCurrency';

interface AdminDashboardViewProps {
  user: User;
  isAdmin: boolean;
  appName: string;
  onOpenCourse: (courseId: string) => void;
}

type AdminSection = 'overview' | 'approvals' | 'courses' | 'settings';

function escapeCsvCell(value: string | number): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number>>
): void {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function formatIsoDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTimestampMillis(ts?: { toMillis?: () => number }): string {
  const ms = ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
  if (!ms) return '—';
  return new Date(ms).toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  user,
  isAdmin,
  appName,
  onOpenCourse,
}) => {
  const [section, setSection] = useState<AdminSection>('overview');

  const [allCourses, setAllCourses] = useState<Course[]>([]);
  const [adminUsers, setAdminUsers] = useState<AdminUserRecord[]>([]);
  const [analytics, setAnalytics] = useState<AdminAnalyticsResponse | null>(null);
  const [enrollmentMetrics, setEnrollmentMetrics] = useState<
    Record<string, AdminCourseEnrollmentMetrics>
  >({});

  const [loadingReports, setLoadingReports] = useState(true);
  const [reportError, setReportError] = useState('');

  // Approval state
  const [approvalFilter, setApprovalFilter] = useState<
    'pending' | 'approved' | 'rejected' | 'inactive' | 'all'
  >('pending');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [approvalMessage, setApprovalMessage] = useState('');
  const [coursePendingDelete, setCoursePendingDelete] = useState<Course | null>(null);
  const [deletingCourse, setDeletingCourse] = useState(false);

  // Payment ledger filter
  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<
    'all' | 'PAID' | 'PENDING' | 'EXPIRED'
  >('all');
  const [paymentTypeFilter, setPaymentTypeFilter] = useState<
    'all' | 'course' | 'certificate'
  >('all');

  // Course report filter
  const [courseSearch, setCourseSearch] = useState('');
  const [coursePricingFilter, setCoursePricingFilter] = useState<
    'all' | 'paid' | 'free'
  >('all');
  const [expandedCourseId, setExpandedCourseId] = useState<string | null>(null);

  // Admin management state
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminNote, setNewAdminNote] = useState('');
  const [addingAdmin, setAddingAdmin] = useState(false);
  const [removingAdminId, setRemovingAdminId] = useState<string | null>(null);
  const [adminMgmtError, setAdminMgmtError] = useState('');
  const [adminMgmtSuccess, setAdminMgmtSuccess] = useState('');

  // App Name settings state
  const [appNameInput, setAppNameInput] = useState(appName);
  const [savingAppName, setSavingAppName] = useState(false);
  const [appNameFeedback, setAppNameFeedback] = useState('');

  useEffect(() => {
    setAppNameInput(appName);
  }, [appName]);

  useEffect(() => {
    if (!isAdmin) return;
    const unsubCourses = subscribeAllCoursesForAdmin(setAllCourses);
    const unsubAdmins = subscribeAdminUsers(setAdminUsers);
    return () => {
      unsubCourses();
      unsubAdmins();
    };
  }, [isAdmin]);

  const loadReports = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingReports(true);
    setReportError('');
    try {
      const [serverData, enrollData] = await Promise.all([
        fetchAdminAnalytics(user),
        fetchAdminCourseEnrollmentMetrics(allCourses),
      ]);
      setAnalytics(serverData);
      setEnrollmentMetrics(enrollData);
    } catch (err) {
      setReportError(
        err instanceof Error ? err.message : 'Gagal memuat laporan admin.'
      );
    } finally {
      setLoadingReports(false);
    }
  }, [isAdmin, user, allCourses]);

  useEffect(() => {
    if (!isAdmin) return;
    void loadReports();
  }, [loadReports, isAdmin]);

  const pendingCourses = useMemo(
    () => allCourses.filter((c) => c.approvalStatus === 'pending'),
    [allCourses]
  );

  const paidCoursesCount = useMemo(
    () =>
      allCourses.filter((c) => c.coursePrice > 0 || c.certificatePrice > 0)
        .length,
    [allCourses]
  );

  const totalEnrolledStudents = useMemo(
    () =>
      Object.values(enrollmentMetrics).reduce(
        (sum, m) => sum + m.enrolledCount,
        0
      ),
    [enrollmentMetrics]
  );

  const totalCompletedStudents = useMemo(
    () =>
      Object.values(enrollmentMetrics).reduce(
        (sum, m) => sum + m.completedCount,
        0
      ),
    [enrollmentMetrics]
  );

  const filteredApprovalCourses = useMemo(() => {
    if (approvalFilter === 'all') return allCourses;
    return allCourses.filter((c) => c.approvalStatus === approvalFilter);
  }, [allCourses, approvalFilter]);

  const filteredPayments = useMemo(() => {
    const items = analytics?.payments ?? [];
    const q = paymentSearch.trim().toLowerCase();
    return items.filter((p) => {
      if (paymentStatusFilter !== 'all' && p.status !== paymentStatusFilter) {
        return false;
      }
      if (paymentTypeFilter !== 'all' && p.paymentType !== paymentTypeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.userName.toLowerCase().includes(q) ||
        p.userEmail.toLowerCase().includes(q) ||
        p.courseTitle.toLowerCase().includes(q) ||
        p.courseCode.toLowerCase().includes(q) ||
        p.externalId.toLowerCase().includes(q)
      );
    });
  }, [analytics, paymentSearch, paymentStatusFilter, paymentTypeFilter]);

  const filteredReportCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    return allCourses.filter((c) => {
      const isPaidItem = c.coursePrice > 0 || c.certificatePrice > 0;
      if (coursePricingFilter === 'paid' && !isPaidItem) return false;
      if (coursePricingFilter === 'free' && isPaidItem) return false;
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.instructorName.toLowerCase().includes(q)
      );
    });
  }, [allCourses, courseSearch, coursePricingFilter]);

  if (!isAdmin) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-3">
          <ShieldCheck className="w-8 h-8 text-red-600 mx-auto" />
          <h1 className="font-display text-xl font-bold text-slate-900">
            Akses Terbatas untuk Admin
          </h1>
          <p className="text-sm text-slate-600">
            Halaman ini hanya dapat diakses oleh alamat email Admin yang telah didaftarkan.
          </p>
        </div>
      </div>
    );
  }

  const handleReviewCourse = async (
    course: Course,
    decision: 'approved' | 'rejected' | 'inactive'
  ) => {
    setApprovalMessage('');
    setReviewingId(course.id);
    try {
      const note =
        reviewNotes[course.id] ??
        (decision === 'approved'
          ? 'Disetujui untuk diterbitkan di katalog publik.'
          : decision === 'inactive'
            ? 'Dinonaktifkan oleh admin.'
            : 'Mohon lengkapi silabus dan deskripsi kelas.');
      await reviewCourseApproval(user, course, decision, note);
      setApprovalMessage(
        decision === 'approved'
          ? `Kelas "${course.code} — ${course.title}" disetujui dan resmi terbit di katalog.`
          : decision === 'inactive'
            ? `Kelas "${course.code} — ${course.title}" telah dinonaktifkan.`
            : `Kelas "${course.code} — ${course.title}" ditolak dari katalog publik.`
      );
    } catch (err) {
      setReportError(
        err instanceof Error ? err.message : 'Gagal memperbarui status persetujuan.'
      );
    } finally {
      setReviewingId(null);
    }
  };

  const handleDeactivateCourse = async (course: Course) => {
    setApprovalMessage('');
    setReviewingId(course.id);
    try {
      await reviewCourseApproval(user, course, 'inactive', 'Dinonaktifkan oleh admin.');
      setApprovalMessage(`Kelas "${course.code} — ${course.title}" berhasil dinonaktifkan.`);
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Gagal menonaktifkan kelas.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleDeleteCourse = (course: Course) => {
    setCoursePendingDelete(course);
  };

  const handleConfirmDeleteCourse = async () => {
    if (!coursePendingDelete) return;
    const target = coursePendingDelete;
    setDeletingCourse(true);
    setReportError('');
    try {
      await deleteCourseCascadeAsAdmin(user, target.id);
      if (expandedCourseId === target.id) {
        setExpandedCourseId(null);
      }
      setApprovalMessage(`Kelas "${target.code} — ${target.title}" berhasil dihapus permanen.`);
      setCoursePendingDelete(null);
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Gagal menghapus kelas.');
    } finally {
      setDeletingCourse(false);
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminMgmtError('');
    setAdminMgmtSuccess('');
    setAddingAdmin(true);
    try {
      await addAdminUser(user, newAdminEmail, newAdminNote);
      setAdminMgmtSuccess(
        `Akses Admin berhasil diberikan ke ${newAdminEmail.trim().toLowerCase()}.`
      );
      setNewAdminEmail('');
      setNewAdminNote('');
    } catch (err) {
      setAdminMgmtError(
        err instanceof Error ? err.message : 'Gagal menambahkan Admin baru.'
      );
    } finally {
      setAddingAdmin(false);
    }
  };

  const handleRemoveAdmin = async (adminId: string) => {
    setAdminMgmtError('');
    setAdminMgmtSuccess('');
    setRemovingAdminId(adminId);
    try {
      await removeAdminUser(adminId);
      setAdminMgmtSuccess(`Akses Admin untuk ${adminId} telah dicabut.`);
    } catch (err) {
      setAdminMgmtError(
        err instanceof Error ? err.message : 'Gagal mencabut akses Admin.'
      );
    } finally {
      setRemovingAdminId(null);
    }
  };

  const handleSaveAppName = async (e: React.FormEvent) => {
    e.preventDefault();
    setAppNameFeedback('');
    setSavingAppName(true);
    try {
      await updateAppNameSetting(user, appNameInput);
      setAppNameFeedback(
        `Nama aplikasi berhasil diperbarui menjadi "${appNameInput.trim()}".`
      );
    } catch (err) {
      setAppNameFeedback(
        err instanceof Error ? err.message : 'Gagal menyimpan nama aplikasi.'
      );
    } finally {
      setSavingAppName(false);
    }
  };

  const handleExportPaymentsCsv = () => {
    downloadCsvFile(
      `laporan-pembayaran-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'ID Transaksi',
        'Waktu Dibuat',
        'Waktu Lunas',
        'Nama Peserta',
        'Email Peserta',
        'Kode Kelas',
        'Judul Kelas',
        'Tipe Pembayaran',
        'Nominal (IDR)',
        'Status',
        'Kanal Pembayaran',
      ],
      filteredPayments.map((p) => [
        p.externalId,
        p.createdAt,
        p.paidAt || '-',
        p.userName,
        p.userEmail,
        p.courseCode,
        p.courseTitle,
        p.paymentType === 'course' ? 'Biaya Kelas' : 'Biaya Sertifikat',
        p.amount,
        p.status,
        p.paymentChannel || p.paymentMethod || 'Xendit',
      ])
    );
  };

  const handleExportCoursesCsv = () => {
    downloadCsvFile(
      `laporan-kelas-peserta-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Kode Kelas',
        'Judul Kelas',
        'Pengajar',
        'Status Terbit',
        'Harga Kelas (IDR)',
        'Harga Sertifikat (IDR)',
        'Total Peserta',
        'Peserta Selesai',
        'Rata-rata Progres (%)',
        'Pembeli Kelas',
        'Pembeli Sertifikat',
        'Sertifikat Terbit',
        'Pendapatan Masuk (IDR)',
      ],
      filteredReportCourses.map((c) => {
        const em = enrollmentMetrics[c.id];
        const rev = analytics?.revenueByCourse[c.id];
        const certCount = analytics?.certificatesByCourse[c.id] ?? 0;
        return [
          c.code,
          c.title,
          c.instructorName,
          c.approvalStatus === 'approved'
            ? 'Terbit'
            : c.approvalStatus === 'pending'
              ? 'Menunggu'
              : c.approvalStatus === 'inactive'
                ? 'Nonaktif'
                : 'Ditolak',
          c.coursePrice,
          c.certificatePrice,
          em?.enrolledCount ?? 0,
          em?.completedCount ?? 0,
          em?.averageProgressPct ?? 0,
          rev?.courseBuyersCount ?? 0,
          rev?.certificateBuyersCount ?? 0,
          certCount,
          rev?.totalRevenueIdr ?? 0,
        ];
      })
    );
  };

  const totalRevenue = analytics?.summary.totalRevenueIdr ?? 0;
  const courseRevenue = analytics?.summary.courseRevenueIdr ?? 0;
  const certRevenue = analytics?.summary.certificateRevenueIdr ?? 0;
  const courseRevPct =
    totalRevenue > 0 ? Math.round((courseRevenue / totalRevenue) * 100) : 0;
  const certRevPct = totalRevenue > 0 ? 100 - courseRevPct : 0;

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
      {/* Header & Top Breadcrumb Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" />
            <span>{appName}</span>
            <span aria-hidden="true">/</span>
            <span className="text-slate-800 font-medium">Konsol Admin Platform</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Pusat Kontrol Admin, Persetujuan &amp; Laporan
          </h1>
          <p className="text-xs text-slate-500">
            Masuk sebagai <span className="font-mono text-slate-700">{user.email}</span> · Akses terbatas email terdaftar
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={loadReports}
            disabled={loadingReports}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingReports ? 'animate-spin' : ''}`} />
            <span>{loadingReports ? 'Menyinkronkan...' : 'Segarkan Laporan'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportPaymentsCsv}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Ekspor CSV Pembayaran</span>
          </button>
        </div>
      </div>

      {/* Section Navigation */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl overflow-x-auto">
        {(
          [
            {
              id: 'overview',
              label: 'Analisa & Pembayaran',
              icon: Wallet,
            },
            {
              id: 'approvals',
              label: `Persetujuan Kelas${pendingCourses.length > 0 ? ` (${pendingCourses.length})` : ''}`,
              icon: Clock,
            },
            {
              id: 'courses',
              label: `Laporan Kelas & Peserta (${allCourses.length})`,
              icon: BarChart3,
            },
            {
              id: 'settings',
              label: 'Kelola Admin & Nama Aplikasi',
              icon: SlidersHorizontal,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-white text-slate-900 font-semibold border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'text-[#1D4ED8]' : 'text-slate-500'}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {reportError && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2.5 text-xs text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{reportError}</span>
        </div>
      )}

      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total Pembayaran Masuk</span>
            <Wallet className="w-4 h-4 text-[#059669]" />
          </div>
          <p className="font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
            {formatIdr(totalRevenue)}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            {analytics?.summary.paidTransactionsCount ?? 0} transaksi lunas ·{' '}
            {analytics?.summary.pendingTransactionsCount ?? 0} menunggu
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total Peserta Terdaftar</span>
            <Users className="w-4 h-4 text-[#1D4ED8]" />
          </div>
          <p className="font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
            {totalEnrolledStudents}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            {totalCompletedStudents} selesai modul ·{' '}
            {analytics?.summary.totalCertificatesIssued ?? 0} sertifikat terbit
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Kelas Berbayar</span>
            <BookOpen className="w-4 h-4 text-[#1D4ED8]" />
          </div>
          <p className="font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
            {paidCoursesCount} / {allCourses.length}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            {analytics?.summary.uniquePayingUsersCount ?? 0} pembayar unik terverifikasi
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Antrean Persetujuan</span>
            <Clock
              className={`w-4 h-4 ${
                pendingCourses.length > 0 ? 'text-amber-600' : 'text-[#059669]'
              }`}
            />
          </div>
          <p className="font-mono text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
            {pendingCourses.length}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            {allCourses.filter((c) => c.approvalStatus === 'approved').length} terbit ·{' '}
            {allCourses.filter((c) => c.approvalStatus === 'inactive').length} nonaktif ·{' '}
            {allCourses.filter((c) => c.approvalStatus === 'rejected').length} ditolak
          </p>
        </div>
      </section>

      {/* SECTION 1: OVERVIEW & PAYMENT ANALYTICS */}
      {section === 'overview' && (
        <div className="space-y-6">
          {/* Revenue Split & Channel Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Komposisi Pendapatan Masuk
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Perbandingan pendapatan akses kelas berbayar vs penerbitan sertifikat
                  </p>
                </div>
                <span className="font-mono text-sm font-semibold text-[#059669] tabular-nums">
                  {formatIdr(totalRevenue)}
                </span>
              </div>

              <div className="h-3 bg-slate-100 rounded-full overflow-hidden flex">
                <div
                  style={{ width: `${courseRevPct}%` }}
                  className="bg-[#1D4ED8] transition-all"
                />
                <div
                  style={{ width: `${certRevPct}%` }}
                  className="bg-[#059669] transition-all"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div className="p-3.5 border border-slate-200 rounded-lg space-y-1">
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#1D4ED8]" />
                    <span>Pembayaran Akses Kelas</span>
                  </div>
                  <p className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                    {formatIdr(courseRevenue)}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                    {courseRevPct}% dari total pendapatan
                  </p>
                </div>

                <div className="p-3.5 border border-slate-200 rounded-lg space-y-1">
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#059669]" />
                    <span>Pembayaran Sertifikat</span>
                  </div>
                  <p className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                    {formatIdr(certRevenue)}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                    {certRevPct}% dari total pendapatan
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Kanal Pembayaran Xendit
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Distribusi transaksi lunas berdasarkan metode pembayaran
                </p>
              </div>

              {loadingReports && !analytics ? (
                <div className="space-y-3 animate-pulse">
                  <div className="h-9 bg-slate-100 rounded-lg" />
                  <div className="h-9 bg-slate-100 rounded-lg" />
                </div>
              ) : (analytics?.channelBreakdown.length ?? 0) === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                  Belum ada transaksi pembayaran berstatus PAID.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {analytics!.channelBreakdown.map((ch) => {
                    const pct =
                      totalRevenue > 0
                        ? Math.round((ch.totalAmountIdr / totalRevenue) * 100)
                        : 0;
                    return (
                      <div
                        key={ch.channel}
                        className="py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">
                            {ch.channel}
                          </p>
                          <p className="text-slate-500 font-mono tabular-nums">
                            {ch.count} transaksi · {pct}%
                          </p>
                        </div>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                          {formatIdr(ch.totalAmountIdr)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Payment Transactions Ledger */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Riwayat &amp; Laporan Pembayaran Masuk
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Catatan faktur Xendit untuk akses kelas berbayar dan sertifikat
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={paymentSearch}
                    onChange={(e) => setPaymentSearch(e.target.value)}
                    placeholder="Cari peserta, kelas, atau ID..."
                    className="pl-8 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg w-56 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>

                <select
                  value={paymentTypeFilter}
                  onChange={(e) =>
                    setPaymentTypeFilter(
                      e.target.value as 'all' | 'course' | 'certificate'
                    )
                  }
                  className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="all">Semua Tipe</option>
                  <option value="course">Biaya Kelas</option>
                  <option value="certificate">Biaya Sertifikat</option>
                </select>

                <select
                  value={paymentStatusFilter}
                  onChange={(e) =>
                    setPaymentStatusFilter(
                      e.target.value as 'all' | 'PAID' | 'PENDING' | 'EXPIRED'
                    )
                  }
                  className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="all">Semua Status</option>
                  <option value="PAID">PAID (Lunas)</option>
                  <option value="PENDING">PENDING</option>
                  <option value="EXPIRED">EXPIRED</option>
                </select>
              </div>
            </div>

            {loadingReports && !analytics ? (
              <div className="p-6 space-y-3 animate-pulse">
                <div className="h-10 bg-slate-100 rounded" />
                <div className="h-10 bg-slate-100 rounded" />
                <div className="h-10 bg-slate-100 rounded" />
              </div>
            ) : filteredPayments.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Wallet className="w-7 h-7 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-900">
                  Belum Ada Transaksi Pembayaran
                </p>
                <p className="text-xs text-slate-500">
                  Transaksi Xendit dari peserta kelas berbayar atau sertifikat akan tercatat otomatis di sini.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-3 px-4">Waktu</th>
                      <th className="py-3 px-4">Peserta</th>
                      <th className="py-3 px-4">Kelas</th>
                      <th className="py-3 px-4">Tipe</th>
                      <th className="py-3 px-4">Kanal</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Nominal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPayments.map((p) => (
                      <tr key={p.externalId} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                          {formatIsoDateTime(p.paidAt || p.createdAt)}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900">{p.userName}</p>
                          <p className="text-[11px] font-mono text-slate-500">
                            {p.userEmail || p.userId}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900">{p.courseTitle}</p>
                          <p className="text-[11px] font-mono text-slate-500">
                            {p.courseCode}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                          {p.paymentType === 'course' ? 'Akses Kelas' : 'Sertifikat'}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                          {p.paymentChannel || p.paymentMethod || 'Xendit'}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`font-mono font-semibold ${
                              p.status === 'PAID'
                                ? 'text-[#059669]'
                                : p.status === 'PENDING'
                                  ? 'text-amber-700'
                                  : 'text-red-600'
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatIdr(p.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 2: COURSE APPROVAL QUEUE */}
      {section === 'approvals' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Persetujuan Penerbitan Kelas
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Setiap pendaftaran kelas baru wajib disetujui Admin sebelum tampil di katalog publik peserta.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'pending', label: `Menunggu (${pendingCourses.length})` },
                  { id: 'approved', label: 'Disetujui' },
                  { id: 'inactive', label: 'Nonaktif' },
                  { id: 'rejected', label: 'Ditolak' },
                  { id: 'all', label: 'Semua' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setApprovalFilter(f.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    approvalFilter === f.id
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {approvalMessage && (
            <div className="mx-5 sm:mx-6 mt-5 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-[#059669] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{approvalMessage}</span>
            </div>
          )}

          {filteredApprovalCourses.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-[#059669] mx-auto" />
              <p className="text-sm font-semibold text-slate-900">
                Tidak Ada Kelas pada Filter Ini
              </p>
              <p className="text-xs text-slate-500">
                Semua pengajuan kelas pada kategori ini telah diproses.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {filteredApprovalCourses.map((course) => {
                const isBusy = reviewingId === course.id;
                const noteValue =
                  reviewNotes[course.id] ?? course.approvalNote ?? '';

                return (
                  <div
                    key={course.id}
                    className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-5"
                  >
                    <div className="space-y-2 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-slate-800">
                          {course.code}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-600">{course.category}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-semibold ${
                            course.approvalStatus === 'approved'
                              ? 'text-[#059669]'
                              : course.approvalStatus === 'pending'
                                ? 'text-amber-700'
                                : course.approvalStatus === 'inactive'
                                  ? 'text-slate-600'
                                  : 'text-red-600'
                          }`}
                        >
                          {course.approvalStatus === 'approved'
                            ? 'Disetujui & Terbit'
                            : course.approvalStatus === 'pending'
                              ? 'Menunggu Persetujuan Admin'
                              : course.approvalStatus === 'inactive'
                                ? 'Dinonaktifkan Admin'
                                : 'Ditolak'}
                        </span>
                      </div>

                      <h3 className="font-display text-lg font-bold text-slate-900">
                        {course.title}
                      </h3>

                      <p className="text-xs text-slate-600 leading-relaxed">
                        {course.description}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-1 tabular-nums">
                        <span>
                          Pengajar:{' '}
                          <strong className="text-slate-800 font-medium">
                            {course.instructorName}
                          </strong>
                        </span>
                        <span>Jadwal: {course.scheduleText}</span>
                        <span>
                          Tarif Kelas:{' '}
                          <strong className="font-mono text-slate-900">
                            {formatIdr(course.coursePrice)}
                          </strong>
                        </span>
                        <span>
                          Sertifikat:{' '}
                          <strong className="font-mono text-slate-900">
                            {course.certificateEnabled
                              ? formatIdr(course.certificatePrice)
                              : 'Nonaktif'}
                          </strong>
                        </span>
                      </div>

                      {course.approvedByEmail && (
                        <p className="text-[11px] font-mono text-slate-500">
                          Ditinjau oleh {course.approvedByEmail} ({formatTimestampMillis(course.approvedAt)})
                        </p>
                      )}
                    </div>

                    <div className="w-full lg:w-80 space-y-2.5 shrink-0">
                      <input
                        type="text"
                        maxLength={300}
                        value={noteValue}
                        onChange={(e) =>
                          setReviewNotes((prev) => ({
                            ...prev,
                            [course.id]: e.target.value,
                          }))
                        }
                        placeholder="Catatan tinjauan admin (opsional)..."
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        {course.approvalStatus !== 'approved' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleReviewCourse(course, 'approved')}
                            className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#059669] hover:bg-[#047857] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Setujui &amp; Terbitkan</span>
                          </button>
                        )}

                        {course.approvalStatus !== 'rejected' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleReviewCourse(course, 'rejected')}
                            className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>
                              {course.approvalStatus === 'approved'
                                ? 'Tarik & Tolak'
                                : 'Tolak'}
                            </span>
                          </button>
                        )}

                        {course.approvalStatus !== 'inactive' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleReviewCourse(course, 'inactive')}
                            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                          >
                            <PowerOff className="w-3.5 h-3.5" />
                            <span>Nonaktifkan</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDeleteCourse(course)}
                          className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus Permanen</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onOpenCourse(course.id)}
                          className="min-h-[40px] inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                        >
                          <span>Pratinjau</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: COURSE & ENROLLMENT REPORT */}
      {section === 'courses' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Laporan Peserta per Kelas &amp; Kelas Berbayar
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Rekapitulasi jumlah peserta, rata-rata progres belajar, status tarif, dan pendapatan per kelas
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={courseSearch}
                  onChange={(e) => setCourseSearch(e.target.value)}
                  placeholder="Cari kode, judul, pengajar..."
                  className="pl-8 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg w-52 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>

              <select
                value={coursePricingFilter}
                onChange={(e) =>
                  setCoursePricingFilter(
                    e.target.value as 'all' | 'paid' | 'free'
                  )
                }
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="all">Semua Kelas</option>
                <option value="paid">Kelas / Sertifikat Berbayar</option>
                <option value="free">Sepenuhnya Gratis</option>
              </select>

              <button
                type="button"
                onClick={handleExportCoursesCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Ekspor CSV Kelas</span>
              </button>
            </div>
          </div>

          {approvalMessage && (
            <div className="mx-5 sm:mx-6 mt-5 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-[#059669] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{approvalMessage}</span>
            </div>
          )}

          {filteredReportCourses.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Tidak ada kelas yang cocok dengan filter pencarian.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-3 px-4">Kelas &amp; Pengajar</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Tarif Kelas</th>
                    <th className="py-3 px-4 text-right">Tarif Sertifikat</th>
                    <th className="py-3 px-4 text-right">Peserta</th>
                    <th className="py-3 px-4 text-right">Progres Rata-rata</th>
                    <th className="py-3 px-4 text-right">Pembeli Lunas</th>
                    <th className="py-3 px-4 text-right">Pendapatan</th>
                    <th className="py-3 px-4 text-right">Aksi &amp; Rincian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredReportCourses.map((c) => {
                    const em = enrollmentMetrics[c.id];
                    const rev = analytics?.revenueByCourse[c.id];
                    const isExpanded = expandedCourseId === c.id;
                    const isRowBusy = reviewingId === c.id;

                    return (
                      <React.Fragment key={c.id}>
                        <tr className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900">
                              <span className="font-mono text-slate-600 mr-1.5">
                                {c.code}
                              </span>
                              {c.title}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Pengajar: {c.instructorName} · {c.moduleCount} modul
                            </p>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                c.approvalStatus === 'approved'
                                  ? 'text-[#059669]'
                                  : c.approvalStatus === 'pending'
                                    ? 'text-amber-700'
                                    : c.approvalStatus === 'inactive'
                                      ? 'text-slate-600'
                                      : 'text-red-600'
                              }`}
                            >
                              {c.approvalStatus === 'approved'
                                ? 'Terbit'
                                : c.approvalStatus === 'pending'
                                  ? 'Pending'
                                  : c.approvalStatus === 'inactive'
                                    ? 'Nonaktif'
                                    : 'Ditolak'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatIdr(c.coursePrice)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            {c.certificateEnabled
                              ? formatIdr(c.certificatePrice)
                              : 'Nonaktif'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className="font-semibold text-slate-900">
                              {em?.enrolledCount ?? 0}
                            </span>
                            <span className="text-slate-500 ml-1">
                              ({em?.completedCount ?? 0} lulus)
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            {em?.averageProgressPct ?? 0}%
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            {(rev?.courseBuyersCount ?? 0) +
                              (rev?.certificateBuyersCount ?? 0)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatIdr(rev?.totalRevenueIdr ?? 0)}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {c.approvalStatus === 'inactive' ? (
                                <button
                                  type="button"
                                  disabled={isRowBusy}
                                  onClick={() => handleReviewCourse(c, 'approved')}
                                  className="px-2.5 py-1.5 text-[11px] font-medium text-white bg-[#059669] hover:bg-[#047857] disabled:opacity-60 rounded-md cursor-pointer"
                                >
                                  Aktifkan
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isRowBusy}
                                  onClick={() => handleDeactivateCourse(c)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 disabled:opacity-60 rounded-md cursor-pointer"
                                >
                                  <PowerOff className="w-3 h-3" />
                                  <span>Nonaktifkan</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() => handleDeleteCourse(c)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-60 rounded-md cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Hapus</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedCourseId(isExpanded ? null : c.id)
                                }
                                className="px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] hover:bg-blue-50 rounded-md cursor-pointer"
                              >
                                {isExpanded ? 'Tutup' : 'Peserta'}
                              </button>
                            </div>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-slate-50/90">
                            <td colSpan={9} className="p-4 sm:p-5">
                              <div className="space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                                  <div className="flex items-center gap-3">
                                    <p className="text-xs font-semibold text-slate-900">
                                      Daftar Peserta Kelas {c.code} ({em?.students.length ?? 0})
                                    </p>
                                    <div className="flex items-center gap-2">
                                      {c.approvalStatus === 'inactive' ? (
                                        <button
                                          type="button"
                                          onClick={() => handleReviewCourse(c, 'approved')}
                                          className="px-2.5 py-1 text-[11px] font-medium text-white bg-[#059669] hover:bg-[#047857] rounded-md cursor-pointer"
                                        >
                                          Aktifkan &amp; Terbitkan
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => handleDeactivateCourse(c)}
                                          className="px-2.5 py-1 text-[11px] font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-md cursor-pointer"
                                        >
                                          Nonaktifkan Kelas
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteCourse(c)}
                                        className="px-2.5 py-1 text-[11px] font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md cursor-pointer"
                                      >
                                        Hapus Permanen
                                      </button>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => onOpenCourse(c.id)}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                                  >
                                    <span>Buka Ruang Kelas</span>
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                {!em || em.students.length === 0 ? (
                                  <p className="text-xs text-slate-500">
                                    Belum ada peserta yang terdaftar pada kelas ini.
                                  </p>
                                ) : (
                                  <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
                                    <table className="w-full text-left border-collapse text-xs">
                                      <thead>
                                        <tr className="border-b border-slate-200 text-slate-500">
                                          <th className="py-2 px-3">Nama Peserta</th>
                                          <th className="py-2 px-3">Status</th>
                                          <th className="py-2 px-3 text-right">Modul Selesai</th>
                                          <th className="py-2 px-3 text-right">Presensi Live</th>
                                          <th className="py-2 px-3 text-right">Progres</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {em.students.map((st) => (
                                          <tr key={st.userId}>
                                            <td className="py-2 px-3 font-medium text-slate-900">
                                              {st.studentName}
                                            </td>
                                            <td className="py-2 px-3">
                                              <span
                                                className={
                                                  st.status === 'completed'
                                                    ? 'text-[#059669] font-semibold'
                                                    : 'text-slate-600'
                                                }
                                              >
                                                {st.status === 'completed'
                                                  ? 'Selesai'
                                                  : 'Aktif'}
                                              </span>
                                            </td>
                                            <td className="py-2 px-3 text-right font-mono tabular-nums">
                                              {st.completedCount}/{st.totalModules}
                                            </td>
                                            <td className="py-2 px-3 text-right font-mono tabular-nums">
                                              {st.attendedCount}x
                                            </td>
                                            <td className="py-2 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                                              {st.progressPct}%
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SECTION 4: ADMIN MANAGEMENT & GLOBAL APP NAME */}
      {section === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Manage Admin Email Allowlist */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Kelola Email Admin Terdaftar
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Hanya email Google terverifikasi yang terdaftar di bawah ini yang dapat mengakses Konsol Admin, menyetujui kelas, dan melihat laporan pembayaran.
              </p>
            </div>

            {adminMgmtError && (
              <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                {adminMgmtError}
              </div>
            )}
            {adminMgmtSuccess && (
              <div className="p-3 text-xs text-[#059669] bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{adminMgmtSuccess}</span>
              </div>
            )}

            <form
              onSubmit={handleAddAdmin}
              className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-xl"
            >
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Email Google Admin Baru
                </label>
                <input
                  type="email"
                  required
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="nama@domain.com"
                  className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Peran / Catatan
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={newAdminNote}
                  onChange={(e) => setNewAdminNote(e.target.value)}
                  placeholder="Mis. Admin Keuangan"
                  className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
              <div className="sm:col-span-3 flex items-end">
                <button
                  type="submit"
                  disabled={addingAdmin}
                  className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{addingAdmin ? 'Menyimpan...' : 'Tambah Admin'}</span>
                </button>
              </div>
            </form>

            <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
              {/* Primary Root Admin Row */}
              <div className="p-4 flex items-center justify-between gap-4 bg-blue-50/40">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-semibold text-slate-900 truncate">
                    {PRIMARY_ADMIN_EMAIL}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Admin Utama Platform · Permanen (tidak dapat dihapus)
                  </p>
                </div>
                <span className="text-[11px] font-semibold text-[#1D4ED8] shrink-0">
                  Admin Utama
                </span>
              </div>

              {adminUsers.map((adm) => (
                <div
                  key={adm.id}
                  className="p-4 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold text-slate-900 truncate">
                      {adm.email}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {adm.note || 'Admin Platform'} · Ditambahkan oleh{' '}
                      {adm.addedByEmail || 'Admin Utama'} (
                      {formatTimestampMillis(adm.createdAt)})
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={removingAdminId === adm.id}
                    onClick={() => handleRemoveAdmin(adm.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {removingAdminId === adm.id ? 'Menghapus...' : 'Hapus'}
                    </span>
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Global App Name Config */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5 h-fit">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Nama Aplikasi Global
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Berlaku dinamis di bilah navigasi, judul halaman, folder Google Drive tugas, dan penanda kecil di pojok kanan bawah sertifikat.
              </p>
            </div>

            {appNameFeedback && (
              <div className="p-3 text-xs text-[#059669] bg-emerald-50 border border-emerald-200 rounded-lg">
                {appNameFeedback}
              </div>
            )}

            <form onSubmit={handleSaveAppName} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Nama Aplikasi
                  </label>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {appNameInput.trim().length}/60
                  </span>
                </div>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={appNameInput}
                  onChange={(e) => setAppNameInput(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>

              <button
                type="submit"
                disabled={savingAppName}
                className="w-full min-h-[42px] px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {savingAppName ? 'Menyimpan...' : 'Simpan Nama Aplikasi'}
              </button>
            </form>
          </div>
        </div>
      )}

      {coursePendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-course-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-red-600" />
              </div>
              <div className="space-y-1">
                <h3
                  id="delete-course-modal-title"
                  className="font-display text-base font-bold text-slate-900"
                >
                  Hapus Kelas Permanen?
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Anda akan menghapus kelas{' '}
                  <strong className="text-slate-900">
                    {coursePendingDelete.code} — {coursePendingDelete.title}
                  </strong>{' '}
                  beserta seluruh modul, kuis, peserta, tugas, dan sertifikatnya. Tindakan ini tidak dapat dibatalkan.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={deletingCourse}
                onClick={() => setCoursePendingDelete(null)}
                className="min-h-[38px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingCourse}
                onClick={handleConfirmDeleteCourse}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingCourse ? 'Menghapus...' : 'Ya, Hapus Permanen'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
