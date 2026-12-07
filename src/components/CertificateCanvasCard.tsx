import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import QRCode from 'qrcode';
import { Award, ShieldCheck } from 'lucide-react';
import {
  CertificateBackgroundStyle,
  CertificateLayoutId,
} from '../types/lms';
import { resolveCertificateAppearance } from '../utils/certificateTheme';

interface CertificateCanvasCardProps {
  user?: User | null;
  appName?: string;
  studentName: string;
  courseCode: string;
  courseTitle: string;
  instructorName: string;
  completionSummary: string;
  issuedDateText: string;
  serialCode: string;
  verificationSignature?: string;
  layout: CertificateLayoutId;
  backgroundStyle: CertificateBackgroundStyle;
  backgroundUrl: string;
  accentColor: string;
  logoUrl?: string;
  signatureUrl?: string;
  signerTitle?: string;
  qrEnabled?: boolean;
  isPreview?: boolean;
}

function useProxySafeImage(
  rawUrl: string,
  enabled: boolean,
  user?: User | null
): {
  src: string;
  visible: boolean;
  onError: () => void;
} {
  const [directFailed, setDirectFailed] = useState(false);
  const [proxySrc, setProxySrc] = useState('');
  const [proxyFailed, setProxyFailed] = useState(false);

  useEffect(() => {
    setDirectFailed(false);
    setProxyFailed(false);
    setProxySrc((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
  }, [rawUrl, enabled]);

  useEffect(() => {
    if (!enabled || !directFailed || !rawUrl.startsWith('https://') || !user) {
      return;
    }

    let cancelled = false;
    let createdUrl = '';

    const loadViaProxy = async () => {
      try {
        const idToken = await user.getIdToken();
        const resp = await fetch(
          `/api/certificates/background-proxy?url=${encodeURIComponent(rawUrl)}`,
          { headers: { Authorization: `Bearer ${idToken}` } }
        );
        if (!resp.ok) {
          if (!cancelled) setProxyFailed(true);
          return;
        }
        const blob = await resp.blob();
        createdUrl = URL.createObjectURL(blob);
        if (!cancelled) {
          setProxySrc(createdUrl);
        } else {
          URL.revokeObjectURL(createdUrl);
        }
      } catch {
        if (!cancelled) setProxyFailed(true);
      }
    };

    void loadViaProxy();

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [enabled, directFailed, rawUrl, user]);

  const src = directFailed ? proxySrc : rawUrl;
  const visible = enabled && Boolean(src) && !proxyFailed;

  const onError = () => {
    if (!directFailed) {
      setDirectFailed(true);
    } else {
      setProxyFailed(true);
    }
  };

  return { src, visible, onError };
}

export const CertificateCanvasCard: React.FC<CertificateCanvasCardProps> = ({
  user,
  appName = 'Cendekia',
  studentName,
  courseCode,
  courseTitle,
  instructorName,
  completionSummary,
  issuedDateText,
  serialCode,
  verificationSignature,
  layout,
  backgroundStyle,
  backgroundUrl,
  accentColor,
  logoUrl = '',
  signatureUrl = '',
  signerTitle = 'Pengajar Kelas',
  qrEnabled = true,
  isPreview = false,
}) => {
  const displayAppName = appName.trim() || 'Cendekia';
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const theme = resolveCertificateAppearance({
    certificateLayout: layout,
    certificateBackgroundStyle: backgroundStyle,
    certificateBackgroundUrl: backgroundUrl,
    certificateAccentColor: accentColor,
    certificateLogoUrl: logoUrl,
    certificateSignatureUrl: signatureUrl,
    certificateSignerTitle: signerTitle,
    certificateQrEnabled: qrEnabled,
  });

  const bgImage = useProxySafeImage(
    theme.backgroundUrl,
    theme.backgroundStyle === 'custom_image' && Boolean(theme.backgroundUrl),
    user
  );
  const logoImage = useProxySafeImage(
    theme.logoUrl,
    Boolean(theme.logoUrl),
    user
  );
  const signatureImage = useProxySafeImage(
    theme.signatureUrl,
    Boolean(theme.signatureUrl),
    user
  );

  useEffect(() => {
    if (!theme.qrEnabled || !serialCode.trim()) {
      setQrDataUrl('');
      return;
    }

    let cancelled = false;
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://cendekia.lms';
    const verifyUrl = `${origin}/?verify_cert=${encodeURIComponent(serialCode.trim())}`;

    QRCode.toDataURL(verifyUrl, {
      width: 160,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [theme.qrEnabled, serialCode]);

  const isLocalAsset = theme.backgroundUrl.startsWith('/src/assets/images/');
  const isCustomExternalImage = bgImage.visible && !isLocalAsset;

  const renderSignerBlock = (centered = false) => (
    <div className={centered ? 'flex flex-col items-center' : ''}>
      {signatureImage.visible ? (
        <div
          className={`mb-1.5 inline-flex items-center rounded px-1.5 py-0.5 ${
            theme.isDark ? 'bg-white/95' : ''
          }`}
        >
          <img
            src={signatureImage.src}
            alt="Tanda tangan pengajar"
            referrerPolicy="no-referrer"
            onError={signatureImage.onError}
            className="h-10 max-w-[140px] object-contain"
          />
        </div>
      ) : (
        <div
          className={`h-8 mb-1.5 w-28 border-b border-dashed ${
            centered ? 'mx-auto' : ''
          }`}
          style={{ borderColor: theme.dividerHex }}
        />
      )}
      <p className="font-semibold" style={{ color: theme.primaryTextHex }}>
        {instructorName}
      </p>
      <p className="text-[11px] mt-0.5" style={{ color: theme.mutedTextHex }}>
        {theme.signerTitle}
      </p>
    </div>
  );

  const renderQrAndCornerFooter = () => (
    <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
      <div className="space-y-1">
        {verificationSignature && !isPreview ? (
          <span className="block text-[10px] font-mono" style={{ color: theme.mutedTextHex }}>
            Sidik Verifikasi: {verificationSignature.slice(0, 24)}...
          </span>
        ) : (
          <span className="block text-[10px]" style={{ color: theme.mutedTextHex }}>
            Dokumen kelulusan elektronik resmi
          </span>
        )}
        <span
          className="block text-[10px] tracking-wide"
          style={{ color: theme.mutedTextHex }}
        >
          Diterbitkan menggunakan {displayAppName}
        </span>
      </div>

      {theme.qrEnabled && qrDataUrl && (
        <div className="flex items-center gap-2 shrink-0">
          <div className="text-right hidden sm:block">
            <p className="text-[10px] font-semibold" style={{ color: theme.secondaryTextHex }}>
              Tanda Tangan QR
            </p>
            <p className="text-[9px] font-mono" style={{ color: theme.mutedTextHex }}>
              Pindai untuk verifikasi
            </p>
          </div>
          <div className="p-1 bg-white rounded-md border border-slate-200 shrink-0">
            <img
              src={qrDataUrl}
              alt={`QR verifikasi ${serialCode}`}
              className="w-14 h-14 block"
            />
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div
      className="relative overflow-hidden rounded-xl border transition-colors"
      style={{
        backgroundColor: theme.surfaceHex,
        borderColor: theme.outerFrameHex,
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
      }}
    >
      {/* Background Texture / Image Layer */}
      {bgImage.visible && (
        <>
          <img
            src={bgImage.src}
            alt="Latar belakang sertifikat"
            referrerPolicy="no-referrer"
            onError={bgImage.onError}
            className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
          />
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              backgroundColor: isLocalAsset
                ? 'rgba(255, 255, 255, 0.14)'
                : 'rgba(255, 255, 255, 0.16)',
            }}
          />
        </>
      )}

      {/* Layout 1: Classic Frame */}
      {theme.layout === 'classic_frame' && (
        <div className="relative z-10 p-4 sm:p-6">
          <div
            className="border-2 rounded-lg p-5 sm:p-8 space-y-6"
            style={{
              borderColor: theme.readableAccentColor,
              backgroundColor: isCustomExternalImage
                ? 'rgba(255, 255, 255, 0.58)'
                : undefined,
            }}
          >
            <div
              className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b"
              style={{ borderColor: theme.dividerHex }}
            >
              <div className="flex items-center gap-3 min-w-0">
                {logoImage.visible ? (
                  <img
                    src={logoImage.src}
                    alt="Logo penyelenggara"
                    referrerPolicy="no-referrer"
                    onError={logoImage.onError}
                    className="h-9 max-w-[120px] object-contain shrink-0 rounded"
                  />
                ) : (
                  <Award
                    className="w-4 h-4 shrink-0"
                    style={{ color: theme.readableAccentColor }}
                  />
                )}
                <span
                  className="font-display text-xs font-bold tracking-wider"
                  style={{ color: theme.readableAccentColor }}
                >
                  SERTIFIKAT KELULUSAN RESMI
                </span>
              </div>
              {isPreview && (
                <span
                  className="text-[11px] font-mono"
                  style={{ color: theme.mutedTextHex }}
                >
                  PRATINJAU DESAIN
                </span>
              )}
            </div>

            <div className="space-y-1.5">
              <p className="text-xs" style={{ color: theme.mutedTextHex }}>
                Diberikan kepada
              </p>
              <h3
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight"
                style={{ color: theme.primaryTextHex }}
              >
                {studentName}
              </h3>
            </div>

            <div className="space-y-1.5">
              <p className="text-sm" style={{ color: theme.secondaryTextHex }}>
                Atas kelulusan dan penyelesaian seluruh prasyarat pembelajaran kelas daring:
              </p>
              <p
                className="font-mono text-xs font-semibold"
                style={{ color: theme.readableAccentColor }}
              >
                {courseCode}
              </p>
              <h4
                className="font-display text-xl font-bold"
                style={{ color: theme.primaryTextHex }}
              >
                {courseTitle}
              </h4>
              <p className="text-xs leading-relaxed" style={{ color: theme.mutedTextHex }}>
                {completionSummary}
              </p>
            </div>

            <div
              className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t text-xs items-end"
              style={{ borderColor: theme.dividerHex }}
            >
              <div>{renderSignerBlock(false)}</div>
              <div>
                <p style={{ color: theme.mutedTextHex }}>Tanggal Terbit</p>
                <p className="font-semibold mt-0.5" style={{ color: theme.primaryTextHex }}>
                  {issuedDateText}
                </p>
              </div>
              <div>
                <p style={{ color: theme.mutedTextHex }}>Nomor Seri</p>
                <p
                  className="font-mono font-semibold mt-0.5 break-all"
                  style={{ color: theme.readableAccentColor }}
                >
                  {serialCode}
                </p>
              </div>
            </div>

            {renderQrAndCornerFooter()}
          </div>
        </div>
      )}

      {/* Layout 2: Editorial Split */}
      {theme.layout === 'editorial_split' && (
        <div className="relative z-10 flex items-stretch">
          <div
            className="w-3 sm:w-4 shrink-0"
            style={{ backgroundColor: theme.accentColor }}
          />
          <div
            className="flex-1 p-6 sm:p-9 space-y-6"
            style={{
              backgroundColor: isCustomExternalImage
                ? 'rgba(255, 255, 255, 0.58)'
                : undefined,
            }}
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <p
                  className="font-mono text-[11px] font-semibold tracking-wider uppercase"
                  style={{ color: theme.readableAccentColor }}
                >
                  Akreditasi Kelulusan Akademik
                </p>
                <h3
                  className="font-display text-lg sm:text-xl font-bold"
                  style={{ color: theme.primaryTextHex }}
                >
                  Sertifikat Penyelesaian Kelas Daring
                </h3>
              </div>
              {logoImage.visible ? (
                <img
                  src={logoImage.src}
                  alt="Logo penyelenggara"
                  referrerPolicy="no-referrer"
                  onError={logoImage.onError}
                  className="h-10 max-w-[130px] object-contain shrink-0 rounded"
                />
              ) : (
                <ShieldCheck
                  className="w-6 h-6 shrink-0"
                  style={{ color: theme.readableAccentColor }}
                />
              )}
            </div>

            <div
              className="py-5 border-y space-y-2"
              style={{ borderColor: theme.dividerHex }}
            >
              <p className="text-xs" style={{ color: theme.mutedTextHex }}>
                Dengan ini menyatakan bahwa
              </p>
              <p
                className="font-display text-2xl sm:text-3xl font-bold tracking-tight"
                style={{ color: theme.primaryTextHex }}
              >
                {studentName}
              </p>
              <p className="text-sm pt-1" style={{ color: theme.secondaryTextHex }}>
                Telah menuntaskan kelas{' '}
                <span className="font-semibold">
                  {courseCode} — {courseTitle}
                </span>
              </p>
              <p className="text-xs leading-relaxed" style={{ color: theme.mutedTextHex }}>
                {completionSummary}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs items-end">
              <div>{renderSignerBlock(false)}</div>
              <div>
                <p style={{ color: theme.mutedTextHex }}>Tanggal Penerbitan</p>
                <p className="font-semibold mt-1" style={{ color: theme.primaryTextHex }}>
                  {issuedDateText}
                </p>
              </div>
              <div>
                <p style={{ color: theme.mutedTextHex }}>Kode Verifikasi</p>
                <p
                  className="font-mono font-semibold mt-1 break-all"
                  style={{ color: theme.readableAccentColor }}
                >
                  {serialCode}
                </p>
              </div>
            </div>

            {renderQrAndCornerFooter()}
          </div>
        </div>
      )}

      {/* Layout 3: Minimal Executive */}
      {theme.layout === 'minimal_executive' && (
        <div className="relative z-10 p-5 sm:p-8">
          <div
            className="rounded-lg p-4 sm:p-7 text-center space-y-6"
            style={{
              backgroundColor: isCustomExternalImage
                ? 'rgba(255, 255, 255, 0.58)'
                : undefined,
            }}
          >
            <div className="space-y-2.5">
              {logoImage.visible && (
                <img
                  src={logoImage.src}
                  alt="Logo penyelenggara"
                  referrerPolicy="no-referrer"
                  onError={logoImage.onError}
                  className="h-11 max-w-[140px] object-contain mx-auto rounded"
                />
              )}
              <div
                className="w-12 h-0.5 mx-auto"
                style={{ backgroundColor: theme.readableAccentColor }}
              />
              <p
                className="font-display text-[11px] font-bold tracking-[0.18em] uppercase"
                style={{ color: theme.readableAccentColor }}
              >
                Sertifikat Kelulusan
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-xs" style={{ color: theme.mutedTextHex }}>
                Diberikan secara resmi kepada
              </p>
              <h3
                className="font-display text-3xl sm:text-4xl font-bold tracking-tight"
                style={{ color: theme.primaryTextHex }}
              >
                {studentName}
              </h3>
            </div>

            <div className="max-w-lg mx-auto space-y-2">
              <p className="text-sm" style={{ color: theme.secondaryTextHex }}>
                Atas keberhasilan memenuhi standar kelulusan dan evaluasi pembelajaran:
              </p>
              <h4
                className="font-display text-lg sm:text-xl font-bold"
                style={{ color: theme.primaryTextHex }}
              >
                {courseCode} · {courseTitle}
              </h4>
              <p className="text-xs leading-relaxed" style={{ color: theme.mutedTextHex }}>
                {completionSummary}
              </p>
            </div>

            <div
              className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5 border-t text-xs text-left sm:text-center items-end"
              style={{ borderColor: theme.dividerHex }}
            >
              <div>{renderSignerBlock(true)}</div>
              <div>
                <p style={{ color: theme.mutedTextHex }}>Tanggal Terbit</p>
                <p className="font-semibold mt-1" style={{ color: theme.primaryTextHex }}>
                  {issuedDateText}
                </p>
              </div>
              <div>
                <p style={{ color: theme.mutedTextHex }}>Nomor Seri</p>
                <p
                  className="font-mono font-semibold mt-1 break-all"
                  style={{ color: theme.readableAccentColor }}
                >
                  {serialCode}
                </p>
              </div>
            </div>

            {renderQrAndCornerFooter()}
          </div>
        </div>
      )}
    </div>
  );
};
