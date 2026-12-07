import React, { useRef, useState } from 'react';
import { HardDrive, Image as ImageIcon, Upload, X } from 'lucide-react';
import {
  CertificateBackgroundStyle,
  CertificateLayoutId,
  CertificateRequirementMode,
  CourseCategory,
} from '../types/lms';
import {
  CERTIFICATE_BACKGROUND_OPTIONS,
  CERTIFICATE_LAYOUT_OPTIONS,
  DEFAULT_CERTIFICATE_ACCENT,
  DEFAULT_CERTIFICATE_BG_STYLE,
  DEFAULT_CERTIFICATE_LAYOUT,
  normalizeGoogleDriveImageUrl,
  sanitizeCertificateBackgroundUrl,
} from '../utils/certificateTheme';
import {
  clearCachedDriveAccessToken,
  getCachedDriveAccessToken,
} from '../firebase';
import {
  DriveAuthError,
  uploadCourseCoverToDrive,
} from '../services/googleDriveService';

interface CourseModalProps {
  isOpen: boolean;
  onClose: () => void;
  appName?: string;
  driveConnected?: boolean;
  onConnectDrive?: () => Promise<string>;
  onCreate: (payload: {
    code: string;
    title: string;
    subtitle: string;
    description: string;
    category: CourseCategory;
    coverImage: string;
    scheduleText: string;
    liveSessionTitle: string;
    liveSessionUrl: string;
    coursePrice: number;
    certificateEnabled: boolean;
    certificatePrice: number;
    certificateRequirementMode: CertificateRequirementMode;
    certificateMinModulePercentage: number;
    certificateMinQuizScore: number;
    certificateRequireLiveAttendance: boolean;
    certificateLayout: CertificateLayoutId;
    certificateBackgroundStyle: CertificateBackgroundStyle;
    certificateBackgroundUrl: string;
    certificateAccentColor: string;
  }) => Promise<void>;
}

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

export const CourseModal: React.FC<CourseModalProps> = ({
  isOpen,
  onClose,
  appName = 'Cendekia',
  driveConnected = false,
  onConnectDrive,
  onCreate,
}) => {
  const [code, setCode] = useState('IF-402');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<CourseCategory>('Rekayasa Perangkat Lunak');
  const [scheduleText, setScheduleText] = useState('Rabu & Jumat · 10:00 WIB');
  const [liveSessionTitle, setLiveSessionTitle] = useState('Kuliah Perdana & Pengenalan Silabus');
  const [liveSessionUrl, setLiveSessionUrl] = useState('https://meet.google.com');
  const [coverImage, setCoverImage] = useState(COVER_PRESETS[0].url);
  const [coverBroken, setCoverBroken] = useState(false);
  const [connectingDrive, setConnectingDrive] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [coverNotice, setCoverNotice] = useState('');
  const [coverError, setCoverError] = useState('');
  const coverFileInputRef = useRef<HTMLInputElement | null>(null);
  const [coursePrice, setCoursePrice] = useState(0);
  const [certificateEnabled, setCertificateEnabled] = useState(true);
  const [certificatePrice, setCertificatePrice] = useState(0);
  const [certificateRequirementMode, setCertificateRequirementMode] =
    useState<CertificateRequirementMode>('all_modules');
  const [certificateMinModulePercentage, setCertificateMinModulePercentage] = useState(100);
  const [certificateMinQuizScore, setCertificateMinQuizScore] = useState(0);
  const [certificateRequireLiveAttendance, setCertificateRequireLiveAttendance] = useState(false);
  const [certificateLayout, setCertificateLayout] =
    useState<CertificateLayoutId>(DEFAULT_CERTIFICATE_LAYOUT);
  const [certificateBackgroundStyle, setCertificateBackgroundStyle] =
    useState<CertificateBackgroundStyle>(DEFAULT_CERTIFICATE_BG_STYLE);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen) return null;

  const handleTriggerCoverUpload = async () => {
    setCoverError('');
    setCoverNotice('');
    if (getCachedDriveAccessToken()) {
      coverFileInputRef.current?.click();
      return;
    }
    if (!onConnectDrive) {
      setCoverError('Koneksi Google Drive belum tersedia.');
      return;
    }
    setConnectingDrive(true);
    try {
      await onConnectDrive();
      setCoverNotice(
        'Google Drive berhasil terhubung. Pilih gambar sampul kelas (atau klik "Unggah Cover Drive" sekali lagi bila pemilih file belum terbuka).'
      );
      coverFileInputRef.current?.click();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menghubungkan Google Drive.';
      if (!msg.includes('popup-closed-by-user') && !msg.includes('ditutup sebelum')) {
        setCoverError(msg);
      }
    } finally {
      setConnectingDrive(false);
    }
  };

  const handleCoverFileSelected = async (file: File) => {
    setCoverError('');
    setCoverNotice('');
    const token = getCachedDriveAccessToken();
    if (!token) {
      setCoverError(
        'Izin Google Drive belum aktif di sesi ini. Klik tombol "Unggah Cover Drive" sekali lagi untuk menghubungkan Drive.'
      );
      return;
    }
    setUploadingCover(true);
    setUploadPercent(0);
    try {
      const uploaded = await uploadCourseCoverToDrive(token, file, {
        appName,
        courseCode: code,
        onProgress: setUploadPercent,
      });
      setCoverImage(uploaded.viewUrl);
      setCoverBroken(false);
      setCoverNotice(
        `Sampul "${uploaded.fileName}" berhasil diunggah ke Google Drive dan dibagikan publik.`
      );
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearCachedDriveAccessToken();
        setCoverError(
          'Sesi izin Google Drive berakhir. Klik "Unggah Cover Drive" untuk menghubungkan ulang.'
        );
      } else {
        setCoverError(
          err instanceof Error
            ? err.message
            : 'Gagal mengunggah sampul kelas ke Google Drive.'
        );
      }
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (code.trim().length < 2) {
      setErrorMsg('Kode kelas minimal 2 karakter.');
      return;
    }
    if (title.trim().length < 3) {
      setErrorMsg('Judul kelas minimal 3 karakter.');
      return;
    }
    if (subtitle.trim().length < 3) {
      setErrorMsg('Ringkasan singkat minimal 3 karakter.');
      return;
    }
    if (description.trim().length < 10) {
      setErrorMsg('Deskripsi kelas minimal 10 karakter.');
      return;
    }
    if (coursePrice > 0 && coursePrice < 1000) {
      setErrorMsg('Tarif kelas berbayar minimal Rp 1.000 (atau isi 0 untuk gratis).');
      return;
    }
    if (certificateEnabled && certificatePrice > 0 && certificatePrice < 1000) {
      setErrorMsg('Tarif sertifikat berbayar minimal Rp 1.000 (atau isi 0 untuk gratis).');
      return;
    }

    const safeCover = sanitizeCertificateBackgroundUrl(coverImage);
    setSubmitting(true);
    try {
      await onCreate({
        code,
        title,
        subtitle,
        description,
        category,
        coverImage: safeCover || COVER_PRESETS[0].url,
        scheduleText,
        liveSessionTitle,
        liveSessionUrl,
        coursePrice,
        certificateEnabled,
        certificatePrice: certificateEnabled ? certificatePrice : 0,
        certificateRequirementMode,
        certificateMinModulePercentage,
        certificateMinQuizScore,
        certificateRequireLiveAttendance,
        certificateLayout,
        certificateBackgroundStyle,
        certificateBackgroundUrl: '',
        certificateAccentColor: DEFAULT_CERTIFICATE_ACCENT,
      });
      setTitle('');
      setSubtitle('');
      setDescription('');
      setCoursePrice(0);
      setCertificatePrice(0);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat kelas baru.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-course-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5">
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <h2 id="create-course-title" className="font-display text-xl font-bold text-slate-900">
            Buat Kelas Daring Baru
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMsg && (
            <div className="p-3 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Kode Kelas</label>
              <input
                type="text"
                required
                maxLength={20}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="IF-402"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Kategori</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as CourseCategory)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              >
                <option value="Rekayasa Perangkat Lunak">Rekayasa Perangkat Lunak</option>
                <option value="Sains Data">Sains Data</option>
                <option value="Desain Sistem">Desain Sistem</option>
                <option value="Manajemen Proyek">Manajemen Proyek</option>
                <option value="Umum">Umum</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Judul Kelas</label>
            <input
              type="text"
              required
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Arsitektur Sistem Terdistribusi"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Subjudul Singkat</label>
            <input
              type="text"
              required
              maxLength={200}
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="Ringkasan satu kalimat tujuan kelas"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Deskripsi Lengkap</label>
            <textarea
              required
              rows={3}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Jelaskan silabus, prasyarat, dan target pembelajaran peserta..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Jadwal Pertemuan</label>
            <input
              type="text"
              required
              maxLength={120}
              value={scheduleText}
              onChange={(e) => setScheduleText(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-[#1D4ED8]" />
                <span>Sampul / Cover Kelas (Google Drive atau Preset)</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  ref={coverFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleCoverFileSelected(f);
                  }}
                />
                {!driveConnected && onConnectDrive && (
                  <button
                    type="button"
                    disabled={connectingDrive || uploadingCover}
                    onClick={() => void handleTriggerCoverUpload()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer"
                  >
                    <HardDrive className="w-3 h-3 text-[#1D4ED8]" />
                    <span>{connectingDrive ? 'Menghubungkan...' : 'Hubungkan Drive'}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={connectingDrive || uploadingCover}
                  onClick={() => void handleTriggerCoverUpload()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-md cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  <span>
                    {uploadingCover
                      ? `Mengunggah ${uploadPercent}%`
                      : 'Unggah Cover Drive'}
                  </span>
                </button>
              </div>
            </div>

            {coverError && (
              <p className="text-[11px] text-red-600">{coverError}</p>
            )}
            {coverNotice && (
              <p className="text-[11px] text-[#059669]">{coverNotice}</p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
              <div className="sm:col-span-4 aspect-[16/9] rounded-lg overflow-hidden bg-slate-200 border border-slate-200">
                {coverImage && !coverBroken ? (
                  <img
                    src={normalizeGoogleDriveImageUrl(coverImage)}
                    alt="Pratinjau sampul kelas"
                    referrerPolicy="no-referrer"
                    onError={() => setCoverBroken(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[11px] text-slate-500">
                    Pratinjau sampul
                  </div>
                )}
              </div>
              <div className="sm:col-span-8 space-y-2">
                <select
                  value={
                    COVER_PRESETS.some((p) => p.url === coverImage)
                      ? coverImage
                      : '__custom__'
                  }
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') {
                      setCoverImage(e.target.value);
                      setCoverBroken(false);
                    }
                  }}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                >
                  {COVER_PRESETS.map((preset) => (
                    <option key={preset.url} value={preset.url}>
                      Preset: {preset.label}
                    </option>
                  ))}
                  {!COVER_PRESETS.some((p) => p.url === coverImage) && (
                    <option value="__custom__">Kustom (Google Drive / URL HTTPS)</option>
                  )}
                </select>
                <input
                  type="text"
                  maxLength={500}
                  value={coverImage}
                  onChange={(e) => {
                    setCoverImage(e.target.value);
                    setCoverBroken(false);
                  }}
                  placeholder="https://drive.google.com/uc?export=view&id=..."
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Judul Sesi Daring Langsung
              </label>
              <input
                type="text"
                maxLength={150}
                value={liveSessionTitle}
                onChange={(e) => setLiveSessionTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tautan Ruang Video
              </label>
              <input
                type="url"
                maxLength={500}
                value={liveSessionUrl}
                onChange={(e) => setLiveSessionUrl(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>
          </div>

          {/* Pricing & Certificate Prerequisites */}
          <div className="border-t border-slate-200 pt-4 space-y-4">
            <h3 className="font-display text-sm font-bold text-slate-900">
              Tarif Kelas &amp; Pengaturan Sertifikat Otomatis
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Biaya Kelas (IDR, 0 = Gratis)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100000000}
                  step={1000}
                  value={coursePrice}
                  onChange={(e) => setCoursePrice(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Kelas berbayar terkunci hingga pembayaran Xendit terverifikasi.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Biaya Sertifikat (IDR, 0 = Gratis)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100000000}
                  step={1000}
                  disabled={!certificateEnabled}
                  value={certificatePrice}
                  onChange={(e) => setCertificatePrice(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={certificateEnabled}
                onChange={(e) => setCertificateEnabled(e.target.checked)}
                className="accent-[#1D4ED8]"
              />
              Aktifkan penerbitan sertifikat otomatis setelah prasyarat terpenuhi
            </label>

            {certificateEnabled && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Mode Prasyarat Modul
                    </label>
                    <select
                      value={certificateRequirementMode}
                      onChange={(e) =>
                        setCertificateRequirementMode(e.target.value as CertificateRequirementMode)
                      }
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="all_modules">Semua Modul Selesai (100%)</option>
                      <option value="min_percentage">Persentase Minimal Modul</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Minimal Skor Kuis (0 = Tanpa Syarat)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={certificateMinQuizScore}
                      onChange={(e) =>
                        setCertificateMinQuizScore(
                          Math.max(0, Math.min(100, Number(e.target.value) || 0))
                        )
                      }
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono bg-white"
                    />
                  </div>
                </div>

                {certificateRequirementMode === 'min_percentage' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Persentase Minimal Modul: {certificateMinModulePercentage}%
                    </label>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      step={5}
                      value={certificateMinModulePercentage}
                      onChange={(e) => setCertificateMinModulePercentage(Number(e.target.value))}
                      className="w-full accent-[#1D4ED8]"
                    />
                  </div>
                )}

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={certificateRequireLiveAttendance}
                    onChange={(e) => setCertificateRequireLiveAttendance(e.target.checked)}
                    className="accent-[#1D4ED8]"
                  />
                  Wajib mencatat presensi minimal 1 sesi kelas daring live
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Tata Letak Sertifikat
                    </label>
                    <select
                      value={certificateLayout}
                      onChange={(e) =>
                        setCertificateLayout(e.target.value as CertificateLayoutId)
                      }
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {CERTIFICATE_LAYOUT_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Background Sertifikat
                    </label>
                    <select
                      value={certificateBackgroundStyle}
                      onChange={(e) =>
                        setCertificateBackgroundStyle(
                          e.target.value as CertificateBackgroundStyle
                        )
                      }
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {CERTIFICATE_BACKGROUND_OPTIONS.filter(
                        (opt) => opt.id !== 'custom_image'
                      ).map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <p className="text-[11px] text-slate-500">
                  Pengaturan tekstur gambar, warna aksen, serta modul wajib spesifik dapat disesuaikan dengan pratinjau langsung di tab Sertifikat.
                </p>
              </div>
            )}
          </div>

          <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 leading-relaxed">
            Kelas yang didaftarkan berstatus <strong>Menunggu Persetujuan Admin</strong> dan belum tampil di katalog publik hingga disetujui Admin. Anda tetap dapat langsung menyusun modul, kuis, dan tugas sementara menunggu persetujuan.
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {submitting ? 'Mendaftarkan...' : 'Daftarkan Kelas'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
