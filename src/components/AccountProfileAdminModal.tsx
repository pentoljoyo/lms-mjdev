import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  CheckCircle2,
  HardDrive,
  LogOut,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import { UserProfile } from '../types/lms';
import {
  updateAppNameSetting,
  updateUserProfile,
} from '../services/lmsService';
import {
  clearCachedDriveAccessToken,
  getCachedDriveAccessToken,
} from '../firebase';
import {
  DriveAuthError,
  uploadProfilePhotoToDrive,
} from '../services/googleDriveService';
import { normalizeGoogleDriveImageUrl } from '../utils/certificateTheme';

export type AccountModalSection = 'profile' | 'admin';

interface AccountProfileAdminModalProps {
  isOpen: boolean;
  initialSection?: AccountModalSection;
  onClose: () => void;
  user: User;
  userProfile: UserProfile | null;
  appName: string;
  isAdmin: boolean;
  driveConnected: boolean;
  onConnectDrive: () => Promise<string>;
  onOpenAdminDashboard?: () => void;
  onSignOut: () => Promise<void>;
}

export const AccountProfileAdminModal: React.FC<
  AccountProfileAdminModalProps
> = ({
  isOpen,
  initialSection = 'profile',
  onClose,
  user,
  userProfile,
  appName,
  isAdmin,
  driveConnected,
  onConnectDrive,
  onOpenAdminDashboard,
  onSignOut,
}) => {
  const [section, setSection] = useState<AccountModalSection>(
    isAdmin && initialSection === 'admin' ? 'admin' : 'profile'
  );

  // Profile form state
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [photoURL, setPhotoURL] = useState('');
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileSuccess, setProfileSuccess] = useState('');

  // Unified Google Drive connection & photo upload state
  const [connectingDrive, setConnectingDrive] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [driveStatusMsg, setDriveStatusMsg] = useState('');
  const [driveErrorMsg, setDriveErrorMsg] = useState('');
  const photoFileInputRef = useRef<HTMLInputElement | null>(null);

  // Admin app settings form state
  const [appNameInput, setAppNameInput] = useState(appName);
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [adminError, setAdminError] = useState('');
  const [adminSuccess, setAdminSuccess] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setSection(isAdmin && initialSection === 'admin' ? 'admin' : 'profile');
    setDisplayName(
      userProfile?.displayName ||
        user.displayName ||
        user.email?.split('@')[0] ||
        'Pengguna'
    );
    setBio(userProfile?.bio || '');
    setPhotoURL(userProfile?.photoURL ?? user.photoURL ?? '');
    setAvatarBroken(false);
    setProfileError('');
    setProfileSuccess('');

    setAppNameInput(appName);
    setAdminError('');
    setAdminSuccess('');
    setDriveStatusMsg('');
    setDriveErrorMsg('');
  }, [isOpen, initialSection, isAdmin, userProfile, user, appName]);

  if (!isOpen) return null;

  const previewPhoto = normalizeGoogleDriveImageUrl(photoURL.trim());
  const hasValidHttpsPhoto = /^https:\/\/.+/.test(previewPhoto) && !avatarBroken;
  const previewAppName = appNameInput.trim() || appName;

  const handleConnectDriveInProfile = async () => {
    setDriveErrorMsg('');
    setDriveStatusMsg('');
    setConnectingDrive(true);
    try {
      await onConnectDrive();
      setDriveStatusMsg(
        'Google Drive terhubung. Koneksi ini aktif sekaligus untuk unggah foto profil, tugas kelas, dan aset sertifikat.'
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menghubungkan Google Drive.';
      if (!msg.includes('popup-closed-by-user') && !msg.includes('ditutup sebelum')) {
        setDriveErrorMsg(msg);
      }
    } finally {
      setConnectingDrive(false);
    }
  };

  const handleTriggerPhotoUpload = async () => {
    setDriveErrorMsg('');
    setDriveStatusMsg('');
    if (getCachedDriveAccessToken()) {
      photoFileInputRef.current?.click();
      return;
    }

    setConnectingDrive(true);
    try {
      await onConnectDrive();
      setDriveStatusMsg(
        'Google Drive berhasil terhubung. Pilih foto profil Anda (atau klik "Unggah Foto Drive" sekali lagi bila pemilih file belum terbuka).'
      );
      photoFileInputRef.current?.click();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menghubungkan Google Drive.';
      if (!msg.includes('popup-closed-by-user') && !msg.includes('ditutup sebelum')) {
        setDriveErrorMsg(msg);
      }
    } finally {
      setConnectingDrive(false);
    }
  };

  const handlePhotoFileChange = async (file: File) => {
    setDriveErrorMsg('');
    setDriveStatusMsg('');
    setProfileError('');
    const token = getCachedDriveAccessToken();
    if (!token) {
      setDriveErrorMsg(
        'Koneksi Google Drive belum aktif. Klik "Hubungkan Google Drive" terlebih dahulu.'
      );
      return;
    }

    setUploadingPhoto(true);
    setUploadPercent(0);
    try {
      const uploaded = await uploadProfilePhotoToDrive(token, file, {
        appName,
        userId: user.uid,
        onProgress: setUploadPercent,
      });
      setPhotoURL(uploaded.viewUrl);
      setAvatarBroken(false);
      setDriveStatusMsg(
        `Foto "${uploaded.fileName}" berhasil diunggah ke Google Drive. Klik "Simpan Profil" untuk menerapkan permanen.`
      );
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearCachedDriveAccessToken();
        setDriveErrorMsg(
          'Sesi Google Drive berakhir. Klik "Hubungkan Google Drive" sekali lagi lalu ulangi unggah foto.'
        );
      } else {
        setDriveErrorMsg(
          err instanceof Error ? err.message : 'Gagal mengunggah foto profil ke Drive.'
        );
      }
    } finally {
      setUploadingPhoto(false);
      setUploadPercent(0);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError('');
    setProfileSuccess('');

    const cleanName = displayName.trim();
    const cleanPhoto = normalizeGoogleDriveImageUrl(photoURL.trim());
    if (cleanName.length < 1 || cleanName.length > 100) {
      setProfileError('Nama tampilan wajib diisi (1–100 karakter).');
      return;
    }
    if (cleanPhoto !== '' && !/^https:\/\/.+/.test(cleanPhoto)) {
      setProfileError(
        'URL foto profil harus menggunakan protokol https:// atau dikosongkan.'
      );
      return;
    }

    setSavingProfile(true);
    try {
      await updateUserProfile(user, {
        displayName: cleanName,
        bio,
        photoURL: cleanPhoto,
      });
      setPhotoURL(cleanPhoto);
      setProfileSuccess('Profil Anda berhasil diperbarui.');
    } catch (err) {
      setProfileError(
        err instanceof Error ? err.message : 'Gagal memperbarui profil.'
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveAppName = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError('');
    setAdminSuccess('');

    const clean = appNameInput.trim();
    if (clean.length < 2 || clean.length > 60) {
      setAdminError('Nama aplikasi harus antara 2 hingga 60 karakter.');
      return;
    }

    setSavingAdmin(true);
    try {
      await updateAppNameSetting(user, clean);
      setAdminSuccess(
        `Nama aplikasi berhasil diperbarui menjadi "${clean}" dan aktif di seluruh halaman.`
      );
    } catch (err) {
      setAdminError(
        err instanceof Error ? err.message : 'Gagal menyimpan nama aplikasi.'
      );
    } finally {
      setSavingAdmin(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Pengaturan Profil dan Akun"
    >
      <div className="bg-white border border-slate-200 rounded-t-2xl sm:rounded-xl w-full max-w-lg max-h-[90dvh] overflow-y-auto shadow-xl">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white border-b border-slate-100 px-5 sm:px-6 py-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              {section === 'admin' && isAdmin
                ? 'Menu Admin Aplikasi'
                : 'Profil & Pengaturan Akun'}
            </h2>
            <p className="text-xs text-slate-500 truncate max-w-[260px] sm:max-w-xs">
              {user.email}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela akun"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Section Switcher (Only visible when Admin is signed in) */}
        {isAdmin && (
          <div className="px-5 sm:px-6 pt-4">
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setSection('profile')}
                className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  section === 'profile'
                    ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserIcon className="w-4 h-4" />
                <span>Profil Saya</span>
              </button>
              <button
                type="button"
                onClick={() => setSection('admin')}
                className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  section === 'admin'
                    ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4 text-[#1D4ED8]" />
                <span>Admin Aplikasi</span>
              </button>
            </div>
          </div>
        )}

        <div className="p-5 sm:p-6">
          {section === 'profile' ? (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              {/* Avatar preview strip */}
              <div className="flex items-center gap-4 p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                {hasValidHttpsPhoto ? (
                  <img
                    src={previewPhoto}
                    alt={displayName || 'Foto profil'}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarBroken(true)}
                    className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-slate-900 text-white flex items-center justify-center text-base font-bold shrink-0">
                    {(displayName || 'P').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {displayName.trim() || 'Pengguna Akademik'}
                  </p>
                  <p className="text-xs text-slate-500">
                    {isAdmin ? 'Admin Platform Terverifikasi' : 'Peserta & Pengajar'}
                  </p>
                </div>
              </div>

              {profileError && (
                <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  {profileError}
                </div>
              )}
              {profileSuccess && (
                <div className="p-3 text-xs text-[#059669] bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{profileSuccess}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nama Tampilan
                </label>
                <input
                  type="text"
                  required
                  minLength={1}
                  maxLength={100}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Nama lengkap untuk profil & sertifikat"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Bio Singkat
                  </label>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {bio.length}/300
                  </span>
                </div>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Ceritakan minat belajar atau bidang keahlian Anda..."
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Foto Profil (Unggah Drive atau URL HTTPS)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={photoFileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handlePhotoFileChange(f);
                      }}
                    />
                    <button
                      type="button"
                      disabled={connectingDrive || uploadingPhoto}
                      onClick={() => void handleTriggerPhotoUpload()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-md cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      <span>
                        {uploadingPhoto ? `Mengunggah ${uploadPercent}%` : 'Unggah Foto Drive'}
                      </span>
                    </button>
                    {photoURL && (
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoURL('');
                          setAvatarBroken(false);
                        }}
                        className="text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        Hapus foto
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="url"
                  maxLength={500}
                  value={photoURL}
                  onChange={(e) => {
                    setPhotoURL(e.target.value);
                    setAvatarBroken(false);
                  }}
                  onBlur={(e) =>
                    setPhotoURL(normalizeGoogleDriveImageUrl(e.target.value))
                  }
                  placeholder="https://drive.google.com/uc?export=view&id=... atau URL HTTPS"
                  className="w-full min-h-[44px] px-3.5 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>

              {/* Unified Google Drive Connection Panel in Profile Settings */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <HardDrive className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        Koneksi Google Drive Terpadu
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Satu koneksi untuk unggah foto profil, tugas kelas, dan aset sertifikat.
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-medium px-2 py-0.5 rounded-md ${
                      driveConnected
                        ? 'bg-emerald-50 text-[#059669] border border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}
                  >
                    {driveConnected ? 'Terhubung' : 'Belum Terhubung'}
                  </span>
                </div>

                {driveErrorMsg && (
                  <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                    {driveErrorMsg}
                  </div>
                )}
                {driveStatusMsg && (
                  <div className="p-2.5 text-xs text-[#059669] bg-emerald-50 border border-emerald-200 rounded-lg">
                    {driveStatusMsg}
                  </div>
                )}

                <button
                  type="button"
                  disabled={connectingDrive || uploadingPhoto}
                  onClick={() => void handleConnectDriveInProfile()}
                  className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                >
                  <HardDrive className="w-3.5 h-3.5 text-[#1D4ED8]" />
                  <span>
                    {connectingDrive
                      ? 'Menghubungkan Google Drive...'
                      : driveConnected
                        ? 'Perbarui Izin Google Drive'
                        : 'Hubungkan ke Google Drive'}
                  </span>
                </button>
              </div>

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={async () => {
                    onClose();
                    await onSignOut();
                  }}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Keluar Akun</span>
                </button>

                <button
                  type="submit"
                  disabled={savingProfile}
                  className="min-h-[44px] px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  {savingProfile ? 'Menyimpan...' : 'Simpan Profil'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSaveAppName} className="space-y-5">
              <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-[#1D4ED8] shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs text-slate-700 leading-relaxed">
                    <p className="font-semibold text-slate-900">
                      Konfigurasi Nama Aplikasi Global
                    </p>
                    <p>
                      Perubahan nama aplikasi langsung diterapkan di bilah navigasi, judul halaman, folder Google Drive tugas, serta penanda kecil di pojok kanan bawah sertifikat.
                    </p>
                  </div>
                </div>
              </div>

              {onOpenAdminDashboard && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAdminDashboard();
                  }}
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg cursor-pointer"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  <span>Buka Konsol Admin Lengkap (Persetujuan, Laporan &amp; Daftar Admin)</span>
                </button>
              )}

              {adminError && (
                <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  {adminError}
                </div>
              )}
              {adminSuccess && (
                <div className="p-3 text-xs text-[#059669] bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{adminSuccess}</span>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Nama Aplikasi Platform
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
                  placeholder="Contoh: Akademia Nusantara"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs">
                <p className="font-semibold text-slate-800">
                  Pratinjau Penanda Dinamis:
                </p>
                <div className="space-y-1 text-slate-600">
                  <p>
                    • Judul Platform:{' '}
                    <span className="font-semibold text-slate-900">
                      {previewAppName}
                    </span>
                  </p>
                  <p>
                    • Pojok Kanan Bawah Sertifikat:{' '}
                    <span className="text-slate-800 italic">
                      Diterbitkan menggunakan {previewAppName}
                    </span>
                  </p>
                  <p>
                    • Folder Google Drive:{' '}
                    <span className="font-mono text-slate-800">
                      {previewAppName} - Tugas
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={savingAdmin}
                  className="min-h-[44px] px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  {savingAdmin ? 'Menyimpan...' : 'Simpan Nama Aplikasi'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
