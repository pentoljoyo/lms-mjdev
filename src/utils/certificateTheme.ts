import {
  CertificateBackgroundStyle,
  CertificateLayoutId,
  Course,
} from '../types/lms';

export interface CertificateLayoutOption {
  id: CertificateLayoutId;
  name: string;
  description: string;
}

export interface CertificateBackgroundOption {
  id: CertificateBackgroundStyle;
  name: string;
  description: string;
  surfaceHex: string;
  isDark: boolean;
}

export interface CertificateTexturePreset {
  id: string;
  label: string;
  url: string;
}

export interface CertificateAccentSwatch {
  hex: string;
  label: string;
}

export interface ResolvedCertificateAppearance {
  layout: CertificateLayoutId;
  backgroundStyle: CertificateBackgroundStyle;
  backgroundUrl: string;
  accentColor: string;
  readableAccentColor: string;
  surfaceHex: string;
  isDark: boolean;
  primaryTextHex: string;
  secondaryTextHex: string;
  mutedTextHex: string;
  dividerHex: string;
  outerFrameHex: string;
  logoUrl: string;
  signatureUrl: string;
  signerTitle: string;
  qrEnabled: boolean;
}

export const DEFAULT_CERTIFICATE_LAYOUT: CertificateLayoutId = 'classic_frame';
export const DEFAULT_CERTIFICATE_BG_STYLE: CertificateBackgroundStyle = 'clean_paper';
export const DEFAULT_CERTIFICATE_BG_URL = '';
export const DEFAULT_CERTIFICATE_ACCENT = '#1D4ED8';
export const DEFAULT_CERTIFICATE_LOGO_URL = '';
export const DEFAULT_CERTIFICATE_SIGNATURE_URL = '';
export const DEFAULT_CERTIFICATE_SIGNER_TITLE = 'Pengajar Kelas';
export const DEFAULT_CERTIFICATE_QR_ENABLED = true;

export const CERTIFICATE_LAYOUT_OPTIONS: CertificateLayoutOption[] = [
  {
    id: 'classic_frame',
    name: 'Klasik Bingkai Resmi',
    description: 'Bingkai ganda simetris dengan header lembaga dan susunan metadata sejajar.',
  },
  {
    id: 'editorial_split',
    name: 'Editorial Modern',
    description: 'Pilar aksen vertikal di sisi kiri dengan hierarki tipografi tegas dan ringkas.',
  },
  {
    id: 'minimal_executive',
    name: 'Minimalis Eksekutif',
    description: 'Ruang kosong lega, garis pembatas tipis, dan sorotan penuh pada nama penerima.',
  },
];

export const CERTIFICATE_BACKGROUND_OPTIONS: CertificateBackgroundOption[] = [
  {
    id: 'clean_paper',
    name: 'Kertas Putih Bersih',
    description: 'Latar putih murni siap cetak dengan kontras tertinggi.',
    surfaceHex: '#FFFFFF',
    isDark: false,
  },
  {
    id: 'warm_parchment',
    name: 'Krem Akademik',
    description: 'Nuansa kertas arsip hangat klasik yang elegan.',
    surfaceHex: '#FAF7F0',
    isDark: false,
  },
  {
    id: 'slate_editorial',
    name: 'Abu Arsitektural',
    description: 'Permukaan abu lembut bergaya publikasi modern.',
    surfaceHex: '#F1F5F9',
    isDark: false,
  },
  {
    id: 'navy_prestige',
    name: 'Biru Gelap Formal',
    description: 'Latar gelap resmi dengan tipografi putih berkontras tinggi.',
    surfaceHex: '#0F172A',
    isDark: true,
  },
  {
    id: 'custom_image',
    name: 'Tekstur / Gambar Latar',
    description: 'Gunakan tekstur sertifikat bawaan atau tautan gambar HTTPS Anda.',
    surfaceHex: '#FFFFFF',
    isDark: false,
  },
];

export const CERTIFICATE_TEXTURE_PRESETS: CertificateTexturePreset[] = [
  {
    id: 'guilloche',
    label: 'Kertas Klasik Ornamen',
    url: '/src/assets/images/cert_bg_guilloche_1796566134692.jpg',
  },
  {
    id: 'architectural',
    label: 'Kisi Arsitektural Modern',
    url: '/src/assets/images/cert_bg_architectural_1796566135796.jpg',
  },
];

export const CERTIFICATE_ACCENT_SWATCHES: CertificateAccentSwatch[] = [
  { hex: '#1D4ED8', label: 'Biru Akademik' },
  { hex: '#0F172A', label: 'Arang Resmi' },
  { hex: '#047857', label: 'Hijau Zamrud' },
  { hex: '#9A3412', label: 'Perunggu Klasik' },
  { hex: '#4338CA', label: 'Indigo Studio' },
];

export function isValidHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

export function normalizeHexColor(value: unknown, fallback = DEFAULT_CERTIFICATE_ACCENT): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().toUpperCase();
  return /^#[0-9A-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

export function normalizeGoogleDriveImageUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const idMatch = trimmed.match(/(?:id=|\/d\/)([a-zA-Z0-9_-]{10,128})/);
  if (idMatch?.[1]) {
    return `https://drive.google.com/uc?export=view&id=${idMatch[1]}`;
  }
  return trimmed;
}

export function isSafeCertificateBackgroundUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const normalized = normalizeGoogleDriveImageUrl(value);
  if (!normalized) return true;
  if (normalized.length > 500) return false;
  if (normalized.startsWith('/src/assets/images/')) return true;
  try {
    const parsed = new URL(normalized);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function sanitizeCertificateBackgroundUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const normalized = normalizeGoogleDriveImageUrl(value);
  return isSafeCertificateBackgroundUrl(normalized) ? normalized : '';
}

function getRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function resolveCertificateAppearance(
  source?: Partial<
    Pick<
      Course,
      | 'certificateLayout'
      | 'certificateBackgroundStyle'
      | 'certificateBackgroundUrl'
      | 'certificateAccentColor'
      | 'certificateLogoUrl'
      | 'certificateSignatureUrl'
      | 'certificateSignerTitle'
      | 'certificateQrEnabled'
    >
  > | null
): ResolvedCertificateAppearance {
  const layout: CertificateLayoutId =
    source?.certificateLayout === 'editorial_split' ||
    source?.certificateLayout === 'minimal_executive'
      ? source.certificateLayout
      : DEFAULT_CERTIFICATE_LAYOUT;

  const backgroundStyle: CertificateBackgroundStyle =
    source?.certificateBackgroundStyle === 'warm_parchment' ||
    source?.certificateBackgroundStyle === 'slate_editorial' ||
    source?.certificateBackgroundStyle === 'navy_prestige' ||
    source?.certificateBackgroundStyle === 'custom_image'
      ? source.certificateBackgroundStyle
      : DEFAULT_CERTIFICATE_BG_STYLE;

  const backgroundUrl = sanitizeCertificateBackgroundUrl(
    source?.certificateBackgroundUrl
  );

  const accentColor = normalizeHexColor(
    source?.certificateAccentColor,
    DEFAULT_CERTIFICATE_ACCENT
  );

  const logoUrl = sanitizeCertificateBackgroundUrl(source?.certificateLogoUrl);
  const signatureUrl = sanitizeCertificateBackgroundUrl(
    source?.certificateSignatureUrl
  );
  const rawSignerTitle =
    typeof source?.certificateSignerTitle === 'string'
      ? source.certificateSignerTitle.trim().slice(0, 100)
      : '';
  const signerTitle = rawSignerTitle || DEFAULT_CERTIFICATE_SIGNER_TITLE;
  const qrEnabled =
    typeof source?.certificateQrEnabled === 'boolean'
      ? source.certificateQrEnabled
      : DEFAULT_CERTIFICATE_QR_ENABLED;

  const bgOption =
    CERTIFICATE_BACKGROUND_OPTIONS.find((opt) => opt.id === backgroundStyle) ||
    CERTIFICATE_BACKGROUND_OPTIONS[0];
  const isDark = bgOption.isDark;

  // Ensure accessible contrast on dark navy background even if dark accent selected
  const readableAccentColor =
    isDark && getRelativeLuminance(accentColor) < 0.25 ? '#93C5FD' : accentColor;

  return {
    layout,
    backgroundStyle,
    backgroundUrl,
    accentColor,
    readableAccentColor,
    surfaceHex: bgOption.surfaceHex,
    isDark,
    primaryTextHex: isDark ? '#F8FAFC' : '#0F172A',
    secondaryTextHex: isDark ? '#CBD5E1' : '#334155',
    mutedTextHex: isDark ? '#94A3B8' : '#64748B',
    dividerHex: isDark ? '#334155' : '#E2E8F0',
    outerFrameHex: isDark ? '#475569' : '#CBD5E1',
    logoUrl,
    signatureUrl,
    signerTitle,
    qrEnabled,
  };
}
