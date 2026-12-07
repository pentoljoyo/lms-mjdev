import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Award,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  HardDrive,
  Image as ImageIcon,
  Layout,
  Palette,
  PenTool,
  Printer,
  QrCode,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  Certificate,
  CertificateBackgroundStyle,
  CertificateLayoutId,
  CertificateRequirementMode,
  Course,
  CourseModule,
  Enrollment,
  PaymentRecordClient,
  QuizSubmission,
} from '../types/lms';
import { evaluateCertificateEligibility } from '../utils/certificateEligibility';
import { downloadCertificatePng } from '../utils/certificateRenderer';
import {
  CERTIFICATE_ACCENT_SWATCHES,
  CERTIFICATE_BACKGROUND_OPTIONS,
  CERTIFICATE_LAYOUT_OPTIONS,
  CERTIFICATE_TEXTURE_PRESETS,
  DEFAULT_CERTIFICATE_QR_ENABLED,
  DEFAULT_CERTIFICATE_SIGNER_TITLE,
  isSafeCertificateBackgroundUrl,
  isValidHexColor,
  normalizeGoogleDriveImageUrl,
  normalizeHexColor,
} from '../utils/certificateTheme';
import { formatIdr } from '../utils/formatCurrency';
import {
  requestCertificateIssuance,
  verifyCertificateSerial,
} from '../services/paymentApi';
import {
  saveIssuedCertificateToFirestore,
  updateCoursePolicySettings,
} from '../services/lmsService';
import {
  clearCachedDriveAccessToken,
  getCachedDriveAccessToken,
} from '../firebase';
import {
  CertificateAssetKind,
  DriveAuthError,
  DriveUploadStage,
  uploadCertificateAssetToDrive,
} from '../services/googleDriveService';
import { CertificateCanvasCard } from './CertificateCanvasCard';
import { PaymentLockGate } from './PaymentLockGate';

interface CertificateViewProps {
  user: User;
  appName: string;
  studentDisplayName?: string;
  course: Course;
  modules: CourseModule[];
  enrollment: Enrollment | null;
  submissions: QuizSubmission[];
  certificate: Certificate | null;
  allCertificates: Certificate[];
  isInstructor: boolean;
  instructorMode: boolean;
  coursePaid: boolean;
  certificatePaid: boolean;
  payments: PaymentRecordClient[];
  xenditConfigured: boolean;
  driveConnected: boolean;
  onConnectDrive: () => Promise<string>;
  initialVerifySerial?: string;
  onRefreshPayments: () => Promise<void>;
  onGoToClassroom: () => void;
  onGoToAssessment: () => void;
}

function formatIssuedDate(cert: Certificate): string {
  const ts = cert.issuedAt;
  if (ts && typeof ts.toDate === 'function') {
    return ts.toDate().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }
  return new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export const CertificateView: React.FC<CertificateViewProps> = ({
  user,
  appName,
  studentDisplayName,
  course,
  modules,
  enrollment,
  submissions,
  certificate,
  allCertificates,
  isInstructor,
  instructorMode,
  coursePaid,
  certificatePaid,
  payments,
  xenditConfigured,
  driveConnected,
  onConnectDrive,
  initialVerifySerial = '',
  onRefreshPayments,
  onGoToClassroom,
  onGoToAssessment,
}) => {
  const [issuing, setIssuing] = useState(false);
  const [issueError, setIssueError] = useState('');
  const autoIssueAttemptedRef = useRef<string>('');
  const autoVerifiedQrRef = useRef<string>('');

  // Instructor flexible prerequisite settings state
  const [certEnabledInput, setCertEnabledInput] = useState(course.certificateEnabled);
  const [certPriceInput, setCertPriceInput] = useState(course.certificatePrice);
  const [reqModeInput, setReqModeInput] = useState<CertificateRequirementMode>(
    course.certificateRequirementMode
  );
  const [reqModuleIdsInput, setReqModuleIdsInput] = useState<string[]>(
    course.certificateRequiredModuleIds
  );
  const [minPctInput, setMinPctInput] = useState(course.certificateMinModulePercentage);
  const [minQuizInput, setMinQuizInput] = useState(course.certificateMinQuizScore);
  const [requireLiveInput, setRequireLiveInput] = useState(
    course.certificateRequireLiveAttendance
  );
  const [layoutInput, setLayoutInput] = useState<CertificateLayoutId>(
    course.certificateLayout
  );
  const [bgStyleInput, setBgStyleInput] = useState<CertificateBackgroundStyle>(
    course.certificateBackgroundStyle
  );
  const [bgUrlInput, setBgUrlInput] = useState<string>(
    course.certificateBackgroundUrl || ''
  );
  const [accentInput, setAccentInput] = useState<string>(
    course.certificateAccentColor || '#1D4ED8'
  );
  const [logoUrlInput, setLogoUrlInput] = useState<string>(
    course.certificateLogoUrl || ''
  );
  const [signatureUrlInput, setSignatureUrlInput] = useState<string>(
    course.certificateSignatureUrl || ''
  );
  const [signerTitleInput, setSignerTitleInput] = useState<string>(
    course.certificateSignerTitle || DEFAULT_CERTIFICATE_SIGNER_TITLE
  );
  const [qrEnabledInput, setQrEnabledInput] = useState<boolean>(
    course.certificateQrEnabled ?? DEFAULT_CERTIFICATE_QR_ENABLED
  );

  // Google Drive certificate asset uploader state
  const [connectingDrive, setConnectingDrive] = useState(false);
  const [uploadingAssetKind, setUploadingAssetKind] =
    useState<CertificateAssetKind | null>(null);
  const [uploadStage, setUploadStage] = useState<DriveUploadStage | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [assetUploadError, setAssetUploadError] = useState('');
  const [assetUploadNotice, setAssetUploadNotice] = useState('');
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);
  const logoFileInputRef = useRef<HTMLInputElement | null>(null);
  const signatureFileInputRef = useRef<HTMLInputElement | null>(null);

  const [downloadingPng, setDownloadingPng] = useState(false);
  const [downloadNotice, setDownloadNotice] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState('');
  const [settingsError, setSettingsError] = useState('');

  // Serial verification state
  const [verifyInput, setVerifyInput] = useState(initialVerifySerial);
  const [verifyingSerial, setVerifyingSerial] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{
    valid: boolean;
    message: string;
    detail?: {
      serialCode: string;
      courseCode: string;
      courseTitle: string;
      studentName: string;
      instructorName: string;
      completionSummary: string;
    };
  } | null>(null);

  useEffect(() => {
    setCertEnabledInput(course.certificateEnabled);
    setCertPriceInput(course.certificatePrice);
    setReqModeInput(course.certificateRequirementMode);
    setReqModuleIdsInput(course.certificateRequiredModuleIds);
    setMinPctInput(course.certificateMinModulePercentage);
    setMinQuizInput(course.certificateMinQuizScore);
    setRequireLiveInput(course.certificateRequireLiveAttendance);
    setLayoutInput(course.certificateLayout);
    setBgStyleInput(course.certificateBackgroundStyle);
    setBgUrlInput(course.certificateBackgroundUrl || '');
    setAccentInput(course.certificateAccentColor || '#1D4ED8');
    setLogoUrlInput(course.certificateLogoUrl || '');
    setSignatureUrlInput(course.certificateSignatureUrl || '');
    setSignerTitleInput(
      course.certificateSignerTitle || DEFAULT_CERTIFICATE_SIGNER_TITLE
    );
    setQrEnabledInput(
      course.certificateQrEnabled ?? DEFAULT_CERTIFICATE_QR_ENABLED
    );
    setSettingsSavedMsg('');
    setSettingsError('');
    setAssetUploadError('');
    setAssetUploadNotice('');
  }, [course]);

  // Auto-verify if opened via QR verification link (?verify_cert=...)
  useEffect(() => {
    const clean = initialVerifySerial.trim();
    if (!clean || autoVerifiedQrRef.current === clean) return;
    autoVerifiedQrRef.current = clean;
    setVerifyInput(clean);
    setVerifyingSerial(true);
    setVerifyResult(null);
    verifyCertificateSerial(user, clean)
      .then((res) => {
        if (res.valid && res.certificate) {
          setVerifyResult({
            valid: true,
            message: 'Sertifikat terverifikasi asli melalui pemindaian QR.',
            detail: res.certificate,
          });
        } else {
          setVerifyResult({
            valid: false,
            message:
              res.error || 'Nomor seri sertifikat tidak valid atau tidak ditemukan.',
          });
        }
      })
      .finally(() => setVerifyingSerial(false));
  }, [initialVerifySerial, user]);

  const isLockedPaidCourse =
    course.coursePrice > 0 && !isInstructor && !coursePaid;

  const eligibility = useMemo(
    () =>
      evaluateCertificateEligibility(course, modules, enrollment, submissions, user.uid),
    [course, modules, enrollment, submissions, user.uid]
  );

  const needsCertificatePayment =
    course.certificateEnabled &&
    course.certificatePrice > 0 &&
    !isInstructor &&
    !certificatePaid;

  // Automatic certificate issuance when all prerequisites + payment are satisfied
  useEffect(() => {
    if (
      isLockedPaidCourse ||
      !course.certificateEnabled ||
      !eligibility.eligible ||
      needsCertificatePayment ||
      certificate ||
      issuing
    ) {
      return;
    }

    const attemptKey = `${course.id}:${user.uid}:${eligibility.summaryText}`;
    if (autoIssueAttemptedRef.current === attemptKey) return;
    autoIssueAttemptedRef.current = attemptKey;

    const runIssue = async () => {
      setIssuing(true);
      setIssueError('');
      try {
        const basePayload = {
          course,
          studentName: studentDisplayName,
          completedModuleIds: enrollment?.completedModuleIds ?? [],
          totalModules: modules.length,
          bestQuizScore: eligibility.bestQuizScore,
          attendedCount: eligibility.attendedCount,
          completionSummary: eligibility.summaryText,
        };
        const issued = await requestCertificateIssuance(user, basePayload);
        try {
          await saveIssuedCertificateToFirestore(issued, course.instructorId);
        } catch (saveErr) {
          if (
            saveErr instanceof Error &&
            saveErr.message === 'SERIAL_ALREADY_EXISTS'
          ) {
            const regenerated = await requestCertificateIssuance(user, {
              ...basePayload,
              forceRegenerateSerial: true,
            });
            await saveIssuedCertificateToFirestore(
              regenerated,
              course.instructorId
            );
          } else {
            throw saveErr;
          }
        }
      } catch (err) {
        setIssueError(
          err instanceof Error ? err.message : 'Gagal menerbitkan sertifikat otomatis.'
        );
      } finally {
        setIssuing(false);
      }
    };

    void runIssue();
  }, [
    isLockedPaidCourse,
    course,
    eligibility.eligible,
    eligibility.bestQuizScore,
    eligibility.attendedCount,
    eligibility.summaryText,
    needsCertificatePayment,
    certificate,
    issuing,
    user,
    studentDisplayName,
    enrollment?.completedModuleIds,
    modules.length,
  ]);

  const handleManualIssue = async () => {
    setIssuing(true);
    setIssueError('');
    try {
      const basePayload = {
        course,
        studentName: studentDisplayName,
        completedModuleIds: enrollment?.completedModuleIds ?? [],
        totalModules: modules.length,
        bestQuizScore: eligibility.bestQuizScore,
        attendedCount: eligibility.attendedCount,
        completionSummary: eligibility.summaryText,
      };
      const issued = await requestCertificateIssuance(user, basePayload);
      try {
        await saveIssuedCertificateToFirestore(issued, course.instructorId);
      } catch (saveErr) {
        if (
          saveErr instanceof Error &&
          saveErr.message === 'SERIAL_ALREADY_EXISTS'
        ) {
          const regenerated = await requestCertificateIssuance(user, {
            ...basePayload,
            forceRegenerateSerial: true,
          });
          await saveIssuedCertificateToFirestore(
            regenerated,
            course.instructorId
          );
        } else {
          throw saveErr;
        }
      }
    } catch (err) {
      setIssueError(
        err instanceof Error ? err.message : 'Gagal menerbitkan sertifikat.'
      );
    } finally {
      setIssuing(false);
    }
  };

  const handleConnectDriveClick = async () => {
    setAssetUploadError('');
    setAssetUploadNotice('');
    setConnectingDrive(true);
    try {
      await onConnectDrive();
      setAssetUploadNotice(
        'Google Drive berhasil terhubung. Sekarang Anda dapat langsung mengunggah background, logo, dan gambar tanda tangan.'
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menghubungkan Google Drive.';
      if (!msg.includes('popup-closed-by-user') && !msg.includes('ditutup sebelum')) {
        setAssetUploadError(msg);
      }
    } finally {
      setConnectingDrive(false);
    }
  };

  const handleTriggerDriveFilePicker = async (
    inputRef: React.RefObject<HTMLInputElement | null>
  ) => {
    setAssetUploadError('');
    setAssetUploadNotice('');
    if (getCachedDriveAccessToken()) {
      inputRef.current?.click();
      return;
    }

    setConnectingDrive(true);
    try {
      await onConnectDrive();
      setAssetUploadNotice(
        'Google Drive berhasil terhubung. Pilih gambar yang ingin diunggah (atau klik "Unggah Drive" sekali lagi bila jendela file belum terbuka).'
      );
      inputRef.current?.click();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menghubungkan Google Drive.';
      if (!msg.includes('popup-closed-by-user') && !msg.includes('ditutup sebelum')) {
        setAssetUploadError(msg);
      }
    } finally {
      setConnectingDrive(false);
    }
  };

  const handleDriveAssetUpload = async (
    assetKind: CertificateAssetKind,
    file: File
  ) => {
    setAssetUploadError('');
    setAssetUploadNotice('');
    setUploadingAssetKind(assetKind);
    setUploadStage('preparing_folder');
    setUploadProgress(0);

    try {
      const token = getCachedDriveAccessToken();
      if (!token) {
        setAssetUploadError(
          'Izin Google Drive belum aktif di sesi ini. Silakan klik tombol "Hubungkan Google Drive" terlebih dahulu lalu pilih gambar kembali.'
        );
        return;
      }
      const uploaded = await uploadCertificateAssetToDrive(token, file, {
        appName,
        courseCode: course.code,
        assetKind,
        onStageChange: setUploadStage,
        onProgress: setUploadProgress,
      });

      if (assetKind === 'background') {
        setBgStyleInput('custom_image');
        setBgUrlInput(uploaded.viewUrl);
      } else if (assetKind === 'logo') {
        setLogoUrlInput(uploaded.viewUrl);
      } else {
        setSignatureUrlInput(uploaded.viewUrl);
      }

      const label =
        assetKind === 'logo'
          ? 'Logo sertifikat'
          : assetKind === 'signature'
            ? 'Gambar tanda tangan'
            : 'Background gambar';
      setAssetUploadNotice(
        `${label} berhasil diunggah ke Google Drive (${uploaded.fileName}), dibagikan publik, dan URL gambar langsung telah diisi. Klik "Simpan Pengaturan Sertifikat" untuk menerapkan permanen.`
      );
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearCachedDriveAccessToken();
        setAssetUploadError(
          'Sesi izin Google Drive telah berakhir. Silakan klik tombol "Hubungkan Google Drive" lalu ulangi unggah gambar.'
        );
      } else {
        setAssetUploadError(
          err instanceof Error
            ? err.message
            : 'Gagal mengunggah gambar aset sertifikat ke Google Drive.'
        );
      }
    } finally {
      setUploadingAssetKind(null);
      setUploadStage(null);
      setUploadProgress(0);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsSavedMsg('');
    setSettingsError('');
    if (reqModeInput === 'specific_modules' && reqModuleIdsInput.length === 0) {
      setSettingsError(
        'Pilih minimal satu modul wajib atau ubah mode prasyarat ke Semua Modul / Persentase.'
      );
      return;
    }
    const normalizedBgUrl = normalizeGoogleDriveImageUrl(bgUrlInput);
    if (bgStyleInput === 'custom_image') {
      if (!normalizedBgUrl) {
        setSettingsError(
          'Pilih salah satu tekstur latar, unggah lewat Google Drive, atau masukkan tautan gambar HTTPS untuk background gambar.'
        );
        return;
      }
      if (!isSafeCertificateBackgroundUrl(normalizedBgUrl)) {
        setSettingsError(
          'Tautan gambar background harus menggunakan protokol https:// yang aman atau memilih preset bawaan.'
        );
        return;
      }
    }
    const normalizedLogoUrl = normalizeGoogleDriveImageUrl(logoUrlInput);
    if (normalizedLogoUrl && !isSafeCertificateBackgroundUrl(normalizedLogoUrl)) {
      setSettingsError('URL logo sertifikat harus diawali https:// yang aman.');
      return;
    }
    const normalizedSignatureUrl = normalizeGoogleDriveImageUrl(signatureUrlInput);
    if (
      normalizedSignatureUrl &&
      !isSafeCertificateBackgroundUrl(normalizedSignatureUrl)
    ) {
      setSettingsError('URL gambar tanda tangan harus diawali https:// yang aman.');
      return;
    }
    if (!isValidHexColor(accentInput)) {
      setSettingsError('Format warna aksen harus berupa kode hex 6 digit (contoh: #1D4ED8).');
      return;
    }

    setSavingSettings(true);
    try {
      await updateCoursePolicySettings(user, course, modules, {
        coursePrice: course.coursePrice,
        certificateEnabled: certEnabledInput,
        certificatePrice: certPriceInput,
        certificateRequirementMode: reqModeInput,
        certificateRequiredModuleIds: reqModuleIdsInput,
        certificateMinModulePercentage: minPctInput,
        certificateMinQuizScore: minQuizInput,
        certificateRequireLiveAttendance: requireLiveInput,
        certificateLayout: layoutInput,
        certificateBackgroundStyle: bgStyleInput,
        certificateBackgroundUrl:
          bgStyleInput === 'custom_image' ? normalizedBgUrl : '',
        certificateAccentColor: normalizeHexColor(accentInput),
        certificateLogoUrl: normalizedLogoUrl,
        certificateSignatureUrl: normalizedSignatureUrl,
        certificateSignerTitle:
          signerTitleInput.trim() || DEFAULT_CERTIFICATE_SIGNER_TITLE,
        certificateQrEnabled: qrEnabledInput,
      });
      setBgUrlInput(normalizedBgUrl);
      setLogoUrlInput(normalizedLogoUrl);
      setSignatureUrlInput(normalizedSignatureUrl);
      setSettingsSavedMsg(
        'Pengaturan sertifikat (biaya, prasyarat, background, logo, tanda tangan, QR & tata letak) berhasil disimpan.'
      );
    } catch (err) {
      setSettingsError(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.'
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleVerifySerial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyInput.trim()) return;
    setVerifyingSerial(true);
    setVerifyResult(null);
    try {
      const res = await verifyCertificateSerial(user, verifyInput);
      if (res.valid && res.certificate) {
        setVerifyResult({
          valid: true,
          message: 'Sertifikat terverifikasi asli dan tercatat resmi.',
          detail: res.certificate,
        });
      } else {
        setVerifyResult({
          valid: false,
          message: res.error || 'Nomor seri sertifikat tidak valid atau tidak ditemukan.',
        });
      }
    } finally {
      setVerifyingSerial(false);
    }
  };

  const activeAppearance = useMemo(
    () =>
      instructorMode && isInstructor
        ? {
            certificateLayout: layoutInput,
            certificateBackgroundStyle: bgStyleInput,
            certificateBackgroundUrl: bgUrlInput,
            certificateAccentColor: accentInput,
            certificateLogoUrl: logoUrlInput,
            certificateSignatureUrl: signatureUrlInput,
            certificateSignerTitle: signerTitleInput,
            certificateQrEnabled: qrEnabledInput,
          }
        : course,
    [
      instructorMode,
      isInstructor,
      layoutInput,
      bgStyleInput,
      bgUrlInput,
      accentInput,
      logoUrlInput,
      signatureUrlInput,
      signerTitleInput,
      qrEnabledInput,
      course,
    ]
  );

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
    <div className="space-y-8">
      {/* Instructor Flexible Prerequisite & Pricing Studio */}
      {instructorMode && isInstructor && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1D4ED8]">
                <Settings className="w-4 h-4" />
                <span>Pengaturan Pengajar</span>
              </div>
              <h2 className="font-display text-xl font-bold text-slate-900">
                Biaya &amp; Prasyarat Fleksibel Sertifikat
              </h2>
            </div>
          </div>

          <form onSubmit={handleSaveSettings} className="space-y-6">
            {settingsError && (
              <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                {settingsError}
              </div>
            )}
            {settingsSavedMsg && (
              <div className="p-3 text-xs text-[#059669] bg-emerald-50 border border-emerald-200 rounded-lg">
                {settingsSavedMsg}
              </div>
            )}

            <div className="max-w-md">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Biaya Penerbitan Sertifikat (IDR)
              </label>
              <input
                type="number"
                min={0}
                max={100000000}
                step={1000}
                value={certPriceInput}
                onChange={(e) => setCertPriceInput(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
              <p className="text-xs text-slate-500 mt-1">
                Isi <span className="font-mono">0</span> jika sertifikat gratis setelah lulus
                prasyarat, atau tentukan tarif sertifikat berbayar via Xendit.
              </p>
            </div>

            <div className="border-t border-slate-100 pt-5 space-y-4">
              <label className="flex items-center gap-2.5 text-sm font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={certEnabledInput}
                  onChange={(e) => setCertEnabledInput(e.target.checked)}
                  className="accent-[#1D4ED8] w-4 h-4"
                />
                Aktifkan penerbitan sertifikat kelulusan otomatis untuk kelas ini
              </label>

              {certEnabledInput && (
                <div className="space-y-5 pt-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-2">
                      Aturan Penyelesaian Modul Pembelajaran
                    </label>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {(
                        [
                          {
                            id: 'all_modules',
                            title: 'Semua Modul Selesai',
                            desc: 'Peserta harus menuntaskan 100% seluruh modul kelas.',
                          },
                          {
                            id: 'specific_modules',
                            title: 'Modul Wajib Tertentu',
                            desc: 'Pilih modul inti spesifik yang wajib diselesaikan peserta.',
                          },
                          {
                            id: 'min_percentage',
                            title: 'Persentase Minimal',
                            desc: 'Tentukan ambang persentase minimal penyelesaian modul.',
                          },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setReqModeInput(opt.id)}
                          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                            reqModeInput === opt.id
                              ? 'border-[#1D4ED8] bg-blue-50/40'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <p className="text-sm font-semibold text-slate-900">{opt.title}</p>
                          <p className="text-xs text-slate-600 mt-1 leading-relaxed">{opt.desc}</p>
                        </button>
                      ))}
                    </div>
                  </div>

                  {reqModeInput === 'specific_modules' && (
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                      <p className="text-xs font-semibold text-slate-800">
                        Pilih Modul Wajib untuk Sertifikat:
                      </p>
                      {modules.length === 0 ? (
                        <p className="text-xs text-slate-500">Belum ada modul di kelas ini.</p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {modules.map((mod) => {
                            const checked = reqModuleIdsInput.includes(mod.id);
                            return (
                              <label
                                key={mod.id}
                                className="flex items-start gap-2.5 p-2.5 bg-white border border-slate-200 rounded-lg text-xs cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setReqModuleIdsInput((prev) =>
                                      checked
                                        ? prev.filter((id) => id !== mod.id)
                                        : [...prev, mod.id]
                                    )
                                  }
                                  className="mt-0.5 accent-[#1D4ED8]"
                                />
                                <span className="text-slate-800 font-medium">
                                  {String(mod.orderIndex).padStart(2, '0')}. {mod.title}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {reqModeInput === 'min_percentage' && (
                    <div className="max-w-sm">
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Persentase Minimal Modul Selesai: {minPctInput}%
                      </label>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        step={5}
                        value={minPctInput}
                        onChange={(e) => setMinPctInput(Number(e.target.value))}
                        className="w-full accent-[#1D4ED8]"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Syarat Minimal Skor Kuis Otomatis (0 = Tanpa Syarat)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={minQuizInput}
                        onChange={(e) =>
                          setMinQuizInput(Math.max(0, Math.min(100, Number(e.target.value) || 0)))
                        }
                        className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                      />
                    </div>

                    <div className="flex items-center pt-5">
                      <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={requireLiveInput}
                          onChange={(e) => setRequireLiveInput(e.target.checked)}
                          className="accent-[#1D4ED8] w-4 h-4"
                        />
                        Wajib mencatat presensi minimal 1 sesi kelas daring live
                      </label>
                    </div>
                  </div>

                  {/* Certificate Layout & Background Studio */}
                  <div className="border-t border-slate-200 pt-6 space-y-6">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#1D4ED8]">
                        <Palette className="w-4 h-4" />
                        <span>Desain Sertifikat</span>
                      </div>
                      <h3 className="font-display text-base font-bold text-slate-900">
                        Pengaturan Background &amp; Layout Sertifikat
                      </h3>
                      <p className="text-xs text-slate-500">
                        Sesuaikan komposisi tata letak, gaya latar belakang, dan warna aksen sertifikat dengan pratinjau langsung di bawah.
                      </p>
                    </div>

                    {/* 1. Layout Selector */}
                    <div className="space-y-2">
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                        <Layout className="w-3.5 h-3.5" />
                        <span>Pilihan Tata Letak (Layout)</span>
                      </label>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {CERTIFICATE_LAYOUT_OPTIONS.map((opt) => {
                          const selected = layoutInput === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setLayoutInput(opt.id)}
                              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer space-y-3 ${
                                selected
                                  ? 'border-[#1D4ED8] bg-blue-50/40'
                                  : 'border-slate-200 hover:border-slate-300 bg-white'
                              }`}
                            >
                              {/* Miniature structural wireframe preview */}
                              <div className="h-14 rounded-lg border border-slate-200 bg-white p-2 flex items-stretch overflow-hidden">
                                {opt.id === 'classic_frame' && (
                                  <div className="w-full h-full border border-[#1D4ED8] rounded-sm p-1.5 flex flex-col justify-between">
                                    <div className="h-1.5 w-14 bg-slate-300 rounded-xs" />
                                    <div className="space-y-1">
                                      <div className="h-2 w-20 bg-slate-800 rounded-xs" />
                                      <div className="h-1 w-24 bg-slate-200 rounded-xs" />
                                    </div>
                                  </div>
                                )}
                                {opt.id === 'editorial_split' && (
                                  <div className="w-full h-full flex gap-2">
                                    <div className="w-2 bg-[#1D4ED8] rounded-xs shrink-0" />
                                    <div className="flex-1 flex flex-col justify-between py-0.5">
                                      <div className="h-1.5 w-16 bg-slate-300 rounded-xs" />
                                      <div className="h-2 w-24 bg-slate-800 rounded-xs" />
                                      <div className="h-1 w-20 bg-slate-200 rounded-xs" />
                                    </div>
                                  </div>
                                )}
                                {opt.id === 'minimal_executive' && (
                                  <div className="w-full h-full flex flex-col items-center justify-between py-1">
                                    <div className="h-0.5 w-6 bg-[#1D4ED8]" />
                                    <div className="h-2 w-20 bg-slate-800 rounded-xs" />
                                    <div className="h-1 w-24 bg-slate-200 rounded-xs" />
                                  </div>
                                )}
                              </div>
                              <div>
                                <p className="text-sm font-semibold text-slate-900">{opt.name}</p>
                                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                                  {opt.description}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 2. Background Selector */}
                    <div className="space-y-3">
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>Pilihan Background Sertifikat</span>
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                        {CERTIFICATE_BACKGROUND_OPTIONS.map((bg) => {
                          const selected = bgStyleInput === bg.id;
                          return (
                            <button
                              key={bg.id}
                              type="button"
                              onClick={() => {
                                setBgStyleInput(bg.id);
                                if (bg.id === 'custom_image' && !bgUrlInput.trim()) {
                                  setBgUrlInput(CERTIFICATE_TEXTURE_PRESETS[0].url);
                                }
                              }}
                              className={`text-left p-3 rounded-xl border transition-colors cursor-pointer space-y-2 ${
                                selected
                                  ? 'border-[#1D4ED8] bg-blue-50/40'
                                  : 'border-slate-200 hover:border-slate-300 bg-white'
                              }`}
                            >
                              <div
                                className="h-9 rounded-md border border-slate-300/80 overflow-hidden"
                                style={{ backgroundColor: bg.surfaceHex }}
                              >
                                {bg.id === 'custom_image' && (
                                  <img
                                    src={CERTIFICATE_TEXTURE_PRESETS[0].url}
                                    alt="Pratinjau tekstur"
                                    className="w-full h-full object-cover"
                                  />
                                )}
                              </div>
                              <div>
                                <p className="text-xs font-semibold text-slate-900">{bg.name}</p>
                                <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                                  {bg.description}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {bgStyleInput === 'custom_image' && (
                        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                          <div className="space-y-1.5">
                            <p className="text-xs font-semibold text-slate-800">
                              Pilih Tekstur Kertas Bawaan
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              {CERTIFICATE_TEXTURE_PRESETS.map((preset) => {
                                const isPresetSelected = bgUrlInput === preset.url;
                                return (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    onClick={() => setBgUrlInput(preset.url)}
                                    className={`flex items-center gap-3 p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                                      isPresetSelected
                                        ? 'border-[#1D4ED8] bg-white'
                                        : 'border-slate-200 bg-white hover:border-slate-300'
                                    }`}
                                  >
                                    <img
                                      src={preset.url}
                                      alt={preset.label}
                                      className="w-16 h-11 rounded object-cover border border-slate-200 shrink-0"
                                    />
                                    <span className="text-xs font-medium text-slate-800">
                                      {preset.label}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="block text-xs font-semibold text-slate-700">
                                Unggah Gambar ke Google Drive (Publik) atau Tempel Tautan HTTPS
                              </label>
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  ref={bgFileInputRef}
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp,image/gif"
                                  className="hidden"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    e.target.value = '';
                                    if (f) void handleDriveAssetUpload('background', f);
                                  }}
                                />
                                {!driveConnected && (
                                  <button
                                    type="button"
                                    disabled={connectingDrive || uploadingAssetKind !== null}
                                    onClick={() => void handleConnectDriveClick()}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                  >
                                    <HardDrive className="w-3.5 h-3.5 text-[#1D4ED8]" />
                                    <span>
                                      {connectingDrive ? 'Menghubungkan...' : 'Hubungkan Google Drive'}
                                    </span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={connectingDrive || uploadingAssetKind !== null}
                                  onClick={() => void handleTriggerDriveFilePicker(bgFileInputRef)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  <Upload className="w-3.5 h-3.5" />
                                  <span>
                                    {uploadingAssetKind === 'background'
                                      ? uploadStage === 'sharing_public'
                                        ? 'Mengatur Akses Publik...'
                                        : `Mengunggah ${uploadProgress}%`
                                      : 'Unggah ke Google Drive'}
                                  </span>
                                </button>
                              </div>
                            </div>
                            {assetUploadError && (
                              <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                                {assetUploadError}
                              </div>
                            )}
                            <input
                              type="text"
                              maxLength={500}
                              value={bgUrlInput}
                              onChange={(e) => setBgUrlInput(e.target.value)}
                              onBlur={(e) =>
                                setBgUrlInput(normalizeGoogleDriveImageUrl(e.target.value))
                              }
                              placeholder="https://drive.google.com/uc?export=view&id=... atau tautan gambar HTTPS"
                              className="w-full px-3.5 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                            />
                            <p className="text-[11px] text-slate-500">
                              File yang diunggah lewat Google Drive otomatis disetel publik (view) dan diambil direct view URL-nya agar langsung tampil di pratinjau &amp; hasil unduhan PNG (maks. 5 MB).
                            </p>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 3. Accent Color Picker */}
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        Warna Aksen &amp; Bingkai Sertifikat
                      </label>
                      <div className="flex flex-wrap items-center gap-3">
                        {CERTIFICATE_ACCENT_SWATCHES.map((swatch) => {
                          const active =
                            accentInput.toUpperCase() === swatch.hex.toUpperCase();
                          return (
                            <button
                              key={swatch.hex}
                              type="button"
                              onClick={() => setAccentInput(swatch.hex)}
                              title={swatch.label}
                              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                                active
                                  ? 'border-slate-900 bg-slate-100 text-slate-900'
                                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                              }`}
                            >
                              <span
                                className="w-3.5 h-3.5 rounded-xs border border-black/10"
                                style={{ backgroundColor: swatch.hex }}
                              />
                              <span>{swatch.label}</span>
                            </button>
                          );
                        })}

                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            aria-label="Pilih warna aksen kustom"
                            value={isValidHexColor(accentInput) ? accentInput : '#1D4ED8'}
                            onChange={(e) => setAccentInput(e.target.value.toUpperCase())}
                            className="w-8 h-8 rounded border border-slate-300 cursor-pointer bg-white p-0.5"
                          />
                          <input
                            type="text"
                            maxLength={7}
                            value={accentInput}
                            onChange={(e) => setAccentInput(e.target.value.toUpperCase())}
                            className="w-24 px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                      </div>
                    </div>

                    {/* 3b. Logo, Digital Signature & QR Signature (Google Drive Public Assets) */}
                    <div className="p-4 sm:p-5 bg-slate-50 border border-slate-200 rounded-xl space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#1D4ED8]">
                            <HardDrive className="w-4 h-4" />
                            <span>Identitas &amp; Pengesahan Resmi Sertifikat</span>
                            <span
                              className={`text-[11px] font-medium px-2 py-0.5 rounded-md ${
                                driveConnected
                                  ? 'bg-emerald-50 text-[#059669] border border-emerald-200'
                                  : 'bg-amber-50 text-amber-800 border border-amber-200'
                              }`}
                            >
                              {driveConnected ? 'Drive Terhubung' : 'Perlu Otorisasi Drive'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 mt-1">
                            Unggah logo dan gambar tanda tangan ke Google Drive Anda (otomatis akses publik &amp; direct view URL), serta aktifkan Tanda Tangan QR verifikasi.
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={connectingDrive || uploadingAssetKind !== null}
                          onClick={() => void handleConnectDriveClick()}
                          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-60 rounded-lg shadow-2xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <HardDrive className="w-3.5 h-3.5 text-[#1D4ED8]" />
                          <span>
                            {connectingDrive
                              ? 'Menghubungkan...'
                              : driveConnected
                                ? 'Perbarui Izin Drive'
                                : 'Hubungkan Google Drive'}
                          </span>
                        </button>
                      </div>

                      {assetUploadError && (
                        <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                          {assetUploadError}
                        </div>
                      )}
                      {assetUploadNotice && (
                        <div className="p-3 text-xs text-[#059669] bg-emerald-50 border border-emerald-200 rounded-lg">
                          {assetUploadNotice}
                        </div>
                      )}

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                        {/* Logo Sertifikat */}
                        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-800">
                              Logo Lembaga / Kelas
                            </span>
                            <div className="flex items-center gap-1.5">
                              <input
                                ref={logoFileInputRef}
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/gif"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = '';
                                  if (f) void handleDriveAssetUpload('logo', f);
                                }}
                              />
                              <button
                                type="button"
                                disabled={connectingDrive || uploadingAssetKind !== null}
                                onClick={() => void handleTriggerDriveFilePicker(logoFileInputRef)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Upload className="w-3.5 h-3.5" />
                                <span>
                                  {uploadingAssetKind === 'logo'
                                    ? `${uploadProgress}%`
                                    : 'Unggah Drive'}
                                </span>
                              </button>
                              {logoUrlInput && (
                                <button
                                  type="button"
                                  onClick={() => setLogoUrlInput('')}
                                  aria-label="Hapus logo sertifikat"
                                  className="p-1.5 text-slate-500 hover:text-red-600 border border-slate-200 rounded-lg cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          <input
                            type="text"
                            maxLength={500}
                            value={logoUrlInput}
                            onChange={(e) => setLogoUrlInput(e.target.value)}
                            onBlur={(e) =>
                              setLogoUrlInput(normalizeGoogleDriveImageUrl(e.target.value))
                            }
                            placeholder="https://drive.google.com/uc?export=view&id=..."
                            className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                          />

                          {logoUrlInput && (
                            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                              <span>Direct view URL siap digunakan</span>
                              <a
                                href={normalizeGoogleDriveImageUrl(logoUrlInput)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#1D4ED8] hover:underline"
                              >
                                <span>Buka Gambar</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          )}
                        </div>

                        {/* Tanda Tangan & Jabatan */}
                        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                              <PenTool className="w-3.5 h-3.5 text-[#1D4ED8]" />
                              <span>Tanda Tangan Digital Pengesah</span>
                            </span>
                            <div className="flex items-center gap-1.5">
                              <input
                                ref={signatureFileInputRef}
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/gif"
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = '';
                                  if (f) void handleDriveAssetUpload('signature', f);
                                }}
                              />
                              <button
                                type="button"
                                disabled={connectingDrive || uploadingAssetKind !== null}
                                onClick={() => void handleTriggerDriveFilePicker(signatureFileInputRef)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Upload className="w-3.5 h-3.5" />
                                <span>
                                  {uploadingAssetKind === 'signature'
                                    ? `${uploadProgress}%`
                                    : 'Unggah Drive'}
                                </span>
                              </button>
                              {signatureUrlInput && (
                                <button
                                  type="button"
                                  onClick={() => setSignatureUrlInput('')}
                                  aria-label="Hapus gambar tanda tangan"
                                  className="p-1.5 text-slate-500 hover:text-red-600 border border-slate-200 rounded-lg cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          <input
                            type="text"
                            maxLength={500}
                            value={signatureUrlInput}
                            onChange={(e) => setSignatureUrlInput(e.target.value)}
                            onBlur={(e) =>
                              setSignatureUrlInput(
                                normalizeGoogleDriveImageUrl(e.target.value)
                              )
                            }
                            placeholder="https://drive.google.com/uc?export=view&id=... (PNG transparan disarankan)"
                            className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                          />

                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Keterangan / Jabatan Penandatangan
                            </label>
                            <input
                              type="text"
                              maxLength={100}
                              value={signerTitleInput}
                              onChange={(e) => setSignerTitleInput(e.target.value)}
                              placeholder="Mis. Pengajar & Direktur Program"
                              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                            />
                          </div>
                        </div>
                      </div>

                      {/* QR Signature Toggle */}
                      <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-4">
                        <div className="flex items-start gap-3">
                          <QrCode className="w-5 h-5 text-[#1D4ED8] mt-0.5 shrink-0" />
                          <div>
                            <p className="text-xs font-semibold text-slate-900">
                              Tanda Tangan QR Verifikasi Sertifikat
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Menyematkan kode QR unik di sertifikat &amp; unduhan PNG yang terhubung langsung ke pemeriksaan nomor seri resmi.
                            </p>
                          </div>
                        </div>
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 shrink-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={qrEnabledInput}
                            onChange={(e) => setQrEnabledInput(e.target.checked)}
                            className="accent-[#1D4ED8] w-4 h-4"
                          />
                          <span>{qrEnabledInput ? 'Aktif' : 'Nonaktif'}</span>
                        </label>
                      </div>
                    </div>

                    {/* 4. Live Interactive Certificate Preview */}
                    <div className="space-y-2 pt-2">
                      <p className="text-xs font-semibold text-slate-700">
                        Pratinjau Langsung Desain Sertifikat
                      </p>
                      <CertificateCanvasCard
                        user={user}
                        appName={appName}
                        studentName={studentDisplayName || user.displayName || 'Nama Peserta Lulusan'}
                        courseCode={course.code}
                        courseTitle={course.title}
                        instructorName={course.instructorName}
                        completionSummary="Telah menuntaskan seluruh modul dan evaluasi kelas sesuai prasyarat."
                        issuedDateText={new Date().toLocaleDateString('id-ID', {
                          day: 'numeric',
                          month: 'long',
                          year: 'numeric',
                        })}
                        serialCode={`CERT-${course.code.replace(/[^A-Z0-9]/gi, '').toUpperCase()}-CONTOH`}
                        layout={layoutInput}
                        backgroundStyle={bgStyleInput}
                        backgroundUrl={bgUrlInput}
                        accentColor={accentInput}
                        logoUrl={logoUrlInput}
                        signatureUrl={signatureUrlInput}
                        signerTitle={signerTitleInput}
                        qrEnabled={qrEnabledInput}
                        isPreview
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-4 border-t border-slate-100">
              <button
                type="submit"
                disabled={savingSettings}
                className="px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {savingSettings ? 'Menyimpan Pengaturan...' : 'Simpan Pengaturan Sertifikat'}
              </button>
            </div>
          </form>

          {/* Issued Certificates Table for Instructor */}
          <div className="border-t border-slate-200 pt-6 space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900">
              Sertifikat Terbit di Kelas Ini ({allCertificates.length})
            </h3>
            {allCertificates.length === 0 ? (
              <p className="text-xs text-slate-500">
                Belum ada peserta yang menerbitkan sertifikat pada kelas ini.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                      <th className="py-2.5 pr-4">Peserta</th>
                      <th className="py-2.5 px-4">Nomor Seri</th>
                      <th className="py-2.5 pl-4">Ringkasan Capaian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {allCertificates.map((item) => (
                      <tr key={item.serialCode}>
                        <td className="py-2.5 pr-4 font-medium text-slate-900">
                          {item.studentName}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-[#1D4ED8]">
                          {item.serialCode}
                        </td>
                        <td className="py-2.5 pl-4 text-xs text-slate-600">
                          {item.completionSummary}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Student Certificate Progress & Automatic Issuance */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5 print:hidden">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Prasyarat Sertifikat Kelulusan
            </h2>
            <p className="text-xs text-slate-500">
              Sertifikat diterbitkan otomatis setelah seluruh prasyarat terpenuhi
              {course.certificatePrice > 0
                ? ` dan biaya sertifikat (${formatIdr(course.certificatePrice)}) dilunasi.`
                : '.'}
            </p>
          </div>

          <div className="divide-y divide-slate-100">
            {eligibility.checks.map((item) => (
              <div key={item.id} className="py-3.5 flex items-start gap-3">
                <span className="mt-0.5 shrink-0">
                  {item.met ? (
                    <CheckCircle2 className="w-4 h-4 text-[#059669]" />
                  ) : (
                    <Clock className="w-4 h-4 text-amber-600" />
                  )}
                </span>
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-slate-900">{item.label}</p>
                  <p className="text-xs text-slate-500">{item.detail}</p>
                </div>
              </div>
            ))}

            {course.certificateEnabled && course.certificatePrice > 0 && (
              <div className="py-3.5 flex items-start gap-3">
                <span className="mt-0.5 shrink-0">
                  {certificatePaid || isInstructor ? (
                    <CheckCircle2 className="w-4 h-4 text-[#059669]" />
                  ) : (
                    <Clock className="w-4 h-4 text-amber-600" />
                  )}
                </span>
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-slate-900">
                    Pembayaran Sertifikat ({formatIdr(course.certificatePrice)})
                  </p>
                  <p className="text-xs text-slate-500">
                    {certificatePaid || isInstructor
                      ? 'Terverifikasi lunas via Xendit'
                      : 'Menunggu pembayaran via Xendit'}
                  </p>
                </div>
              </div>
            )}
          </div>

          {!eligibility.eligible && (
            <div className="pt-2 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={onGoToClassroom}
                className="px-3.5 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
              >
                Lanjutkan Modul Belajar
              </button>
              {course.certificateMinQuizScore > 0 && (
                <button
                  type="button"
                  onClick={onGoToAssessment}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Kerjakan Kuis
                </button>
              )}
            </div>
          )}
        </section>

        <section className="lg:col-span-7 space-y-6 print:col-span-12">
          {certificate ? (
            /* Issued Certificate Display Card */
            <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6 print:border-0 print:p-0">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 print:hidden">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#059669]">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Sertifikat Resmi Terbit</span>
                </div>
                <span className="font-mono text-xs text-slate-500">
                  {certificate.serialCode}
                </span>
              </div>

              <CertificateCanvasCard
                user={user}
                appName={appName}
                studentName={certificate.studentName}
                courseCode={certificate.courseCode}
                courseTitle={certificate.courseTitle}
                instructorName={certificate.instructorName}
                completionSummary={certificate.completionSummary}
                issuedDateText={formatIssuedDate(certificate)}
                serialCode={certificate.serialCode}
                verificationSignature={certificate.verificationSignature}
                layout={activeAppearance.certificateLayout}
                backgroundStyle={activeAppearance.certificateBackgroundStyle}
                backgroundUrl={activeAppearance.certificateBackgroundUrl}
                accentColor={activeAppearance.certificateAccentColor}
                logoUrl={activeAppearance.certificateLogoUrl}
                signatureUrl={activeAppearance.certificateSignatureUrl}
                signerTitle={activeAppearance.certificateSignerTitle}
                qrEnabled={activeAppearance.certificateQrEnabled}
              />

              {downloadNotice && (
                <div className="p-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg print:hidden">
                  {downloadNotice}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
                <p className="text-xs font-mono text-slate-400 truncate max-w-xs">
                  Tanda tangan: {certificate.verificationSignature.slice(0, 20)}...
                </p>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Cetak / Simpan PDF
                  </button>
                  <button
                    type="button"
                    disabled={downloadingPng}
                    onClick={async () => {
                      setDownloadingPng(true);
                      setDownloadNotice('');
                      try {
                        const result = await downloadCertificatePng(
                          certificate,
                          formatIssuedDate(certificate),
                          activeAppearance,
                          user,
                          appName
                        );
                        if (result.backgroundWarning) {
                          setDownloadNotice(result.backgroundWarning);
                        }
                      } finally {
                        setDownloadingPng(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {downloadingPng ? 'Menyiapkan PNG...' : 'Unduh Sertifikat (PNG)'}
                  </button>
                </div>
              </div>
            </div>
          ) : eligibility.eligible && needsCertificatePayment ? (
            <PaymentLockGate
              user={user}
              course={course}
              paymentType="certificate"
              amount={course.certificatePrice}
              pendingPayments={payments}
              xenditConfigured={xenditConfigured}
              onPaymentVerified={onRefreshPayments}
            />
          ) : eligibility.eligible ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
              <Award className="w-9 h-9 text-[#1D4ED8] mx-auto" />
              <div className="space-y-1">
                <h3 className="font-display text-lg font-bold text-slate-900">
                  {issuing
                    ? 'Menerbitkan Sertifikat Otomatis...'
                    : 'Anda Memenuhi Syarat Sertifikat'}
                </h3>
                <p className="text-sm text-slate-600">
                  {issueError ||
                    'Sistem sedang menyiapkan sertifikat resmi dengan nomor seri terverifikasi.'}
                </p>
              </div>
              {!issuing && (
                <button
                  type="button"
                  onClick={handleManualIssue}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
                >
                  Terbitkan Sertifikat Sekarang
                </button>
              )}
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
              <Award className="w-9 h-9 text-slate-300 mx-auto" />
              <h3 className="font-display text-lg font-semibold text-slate-900">
                Sertifikat Belum Terbit
              </h3>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                Selesaikan seluruh prasyarat di sebelah kiri agar sertifikat kelulusan Anda
                dapat diterbitkan secara otomatis.
              </p>
            </div>
          )}

          {/* Certificate Authenticity Lookup */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 print:hidden">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                Verifikasi Keaslian Nomor Seri Sertifikat
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Masukkan nomor seri sertifikat (contoh: CERT-...) untuk memvalidasi tanda tangan digital server.
              </p>
            </div>

            <form onSubmit={handleVerifySerial} className="flex flex-wrap gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={verifyInput}
                  onChange={(e) => setVerifyInput(e.target.value)}
                  placeholder="Masukkan nomor seri sertifikat..."
                  className="w-full pl-9 pr-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
              <button
                type="submit"
                disabled={verifyingSerial}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                {verifyingSerial ? 'Memeriksa...' : 'Verifikasi'}
              </button>
            </form>

            {verifyResult && (
              <div
                className={`p-4 rounded-lg border text-xs space-y-1 ${
                  verifyResult.valid
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                <p className="font-semibold">{verifyResult.message}</p>
                {verifyResult.detail && (
                  <p>
                    Penerima: <span className="font-semibold">{verifyResult.detail.studentName}</span> ·{' '}
                    Kelas: {verifyResult.detail.courseCode} — {verifyResult.detail.courseTitle}
                  </p>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
