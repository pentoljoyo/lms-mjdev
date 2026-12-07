import { User } from 'firebase/auth';
import QRCode from 'qrcode';
import { Certificate, Course } from '../types/lms';
import {
  resolveCertificateAppearance,
  ResolvedCertificateAppearance,
} from './certificateTheme';

export type CertificateAppearanceInput = Partial<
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
>;

export interface CertificateDownloadResult {
  backgroundWarning?: string;
}

interface LoadedCanvasImage {
  img: HTMLImageElement;
  objectUrl: string;
}

function blobToCanvasImage(blob: Blob): Promise<LoadedCanvasImage | null> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ img, objectUrl });
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
}

async function loadImageForCanvas(
  url: string,
  user?: User | null
): Promise<LoadedCanvasImage | null> {
  const trimmed = url.trim();
  if (!trimmed) return null;

  // 1. Local preset assets in /src/assets/images/...
  if (trimmed.startsWith('/')) {
    try {
      const resp = await fetch(trimmed, { signal: AbortSignal.timeout(6000) });
      if (resp.ok) {
        const blob = await resp.blob();
        const loaded = await blobToCanvasImage(blob);
        if (loaded) return loaded;
      }
    } catch {
      // Fallback below
    }
  }

  // 2. Try direct CORS fetch for external HTTPS URLs
  if (trimmed.startsWith('https://')) {
    try {
      const resp = await fetch(trimmed, {
        mode: 'cors',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(5000),
      });
      const contentType = resp.headers.get('content-type') || '';
      if (resp.ok && contentType.startsWith('image/') && !contentType.includes('svg')) {
        const blob = await resp.blob();
        const loaded = await blobToCanvasImage(blob);
        if (loaded) return loaded;
      }
    } catch {
      // External host likely lacks CORS headers or hits cache mismatch — use authenticated server proxy
    }

    // 3. Authenticated server-side proxy fallback (same-origin, guaranteed untainted canvas)
    if (user) {
      try {
        const idToken = await user.getIdToken();
        const proxyResp = await fetch(
          `/api/certificates/background-proxy?url=${encodeURIComponent(trimmed)}`,
          {
            headers: {
              Authorization: `Bearer ${idToken}`,
            },
            signal: AbortSignal.timeout(10000),
          }
        );
        if (proxyResp.ok) {
          const blob = await proxyResp.blob();
          const loaded = await blobToCanvasImage(blob);
          if (loaded) return loaded;
        }
      } catch {
        return null;
      }
    }
  }

  return null;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number
): void {
  const imgRatio = img.width / Math.max(1, img.height);
  const canvasRatio = width / height;
  let drawW = width;
  let drawH = height;
  let offsetX = 0;
  let offsetY = 0;

  if (imgRatio > canvasRatio) {
    drawH = height;
    drawW = height * imgRatio;
    offsetX = -(drawW - width) / 2;
  } else {
    drawW = width;
    drawH = width / imgRatio;
    offsetY = -(drawH - height) / 2;
  }

  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
}

function drawContainedImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  boxX: number,
  boxY: number,
  maxW: number,
  maxH: number,
  align: 'left' | 'center' | 'right' = 'left'
): { width: number; height: number } {
  const ratio = Math.min(
    maxW / Math.max(1, img.width),
    maxH / Math.max(1, img.height)
  );
  const drawW = Math.round(img.width * ratio);
  const drawH = Math.round(img.height * ratio);

  let x = boxX;
  if (align === 'center') {
    x = boxX + (maxW - drawW) / 2;
  } else if (align === 'right') {
    x = boxX + (maxW - drawW);
  }
  const y = boxY + (maxH - drawH) / 2;

  ctx.drawImage(img, x, y, drawW, drawH);
  return { width: drawW, height: drawH };
}

function drawQrBox(
  ctx: CanvasRenderingContext2D,
  qrCanvas: HTMLCanvasElement | null,
  theme: ResolvedCertificateAppearance,
  rightEdgeX: number,
  topY: number
): void {
  if (!qrCanvas) return;
  const boxSize = 104;
  const qrX = rightEdgeX - boxSize;
  const qrY = topY;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(qrX, qrY, boxSize, boxSize);
  ctx.strokeStyle = theme.outerFrameHex;
  ctx.lineWidth = 2;
  ctx.strokeRect(qrX, qrY, boxSize, boxSize);
  ctx.drawImage(qrCanvas, qrX + 6, qrY + 6, boxSize - 12, boxSize - 12);

  ctx.fillStyle = theme.mutedTextHex;
  ctx.font = '500 13px "IBM Plex Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText('VERIFIKASI QR', qrX - 14, qrY + 48);
  ctx.font = '400 12px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Pindai untuk cek keaslian', qrX - 14, qrY + 68);
  ctx.textAlign = 'left';
}

function renderSignerInColumn(
  ctx: CanvasRenderingContext2D,
  cert: Certificate,
  theme: ResolvedCertificateAppearance,
  signatureImg: HTMLImageElement | null,
  x: number,
  topY: number,
  align: 'left' | 'center'
): void {
  if (signatureImg) {
    if (theme.isDark) {
      const boxW = 200;
      const boxH = 68;
      const boxX = align === 'center' ? x - boxW / 2 : x;
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.fillRect(boxX, topY - 4, boxW, boxH);
    }
    drawContainedImage(
      ctx,
      signatureImg,
      align === 'center' ? x - 95 : x,
      topY,
      190,
      60,
      align
    );
  } else {
    ctx.strokeStyle = theme.dividerHex;
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (align === 'center') {
      ctx.moveTo(x - 85, topY + 54);
      ctx.lineTo(x + 85, topY + 54);
    } else {
      ctx.moveTo(x, topY + 54);
      ctx.lineTo(x + 180, topY + 54);
    }
    ctx.stroke();
  }

  ctx.textAlign = align;
  ctx.fillStyle = theme.primaryTextHex;
  ctx.font = '700 26px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(cert.instructorName, x, topY + 90);

  ctx.fillStyle = theme.mutedTextHex;
  ctx.font = '500 18px "DM Sans", system-ui, sans-serif';
  ctx.fillText(theme.signerTitle, x, topY + 118);
  ctx.textAlign = 'left';
}

function renderClassicFrame(
  ctx: CanvasRenderingContext2D,
  cert: Certificate,
  issuedDateText: string,
  theme: ResolvedCertificateAppearance,
  hasExternalBgImage: boolean,
  appName: string,
  logoImg: HTMLImageElement | null,
  signatureImg: HTMLImageElement | null,
  qrCanvas: HTMLCanvasElement | null
): void {
  const width = 1600;
  const height = 1130;

  if (hasExternalBgImage) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
    ctx.fillRect(66, 66, width - 132, height - 132);
  }

  ctx.strokeStyle = theme.outerFrameHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(48, 48, width - 96, height - 96);

  ctx.strokeStyle = theme.readableAccentColor;
  ctx.lineWidth = 3;
  ctx.strokeRect(66, 66, width - 132, height - 132);

  let headerTextX = 120;
  if (logoImg) {
    const drawn = drawContainedImage(ctx, logoImg, 120, 102, 160, 64, 'left');
    headerTextX = 120 + drawn.width + 20;
  }

  ctx.fillStyle = theme.readableAccentColor;
  ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('SERTIFIKAT KELULUSAN RESMI', headerTextX, 144);

  ctx.strokeStyle = theme.dividerHex;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(120, 185);
  ctx.lineTo(width - 120, 185);
  ctx.stroke();

  ctx.fillStyle = theme.mutedTextHex;
  ctx.font = '500 24px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Diberikan kepada', 120, 278);

  ctx.fillStyle = theme.primaryTextHex;
  ctx.font = '800 58px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(cert.studentName.slice(0, 42), 120, 355);

  ctx.fillStyle = theme.secondaryTextHex;
  ctx.font = '400 26px "DM Sans", system-ui, sans-serif';
  ctx.fillText(
    'Atas kelulusan dan penyelesaian seluruh prasyarat pembelajaran pada kelas daring:',
    120,
    435
  );

  ctx.fillStyle = theme.readableAccentColor;
  ctx.font = '700 24px "IBM Plex Mono", monospace';
  ctx.fillText(cert.courseCode, 120, 505);

  ctx.fillStyle = theme.primaryTextHex;
  ctx.font = '700 42px "Plus Jakarta Sans", system-ui, sans-serif';
  const titleLines = wrapText(ctx, cert.courseTitle, width - 240);
  let y = 562;
  for (const line of titleLines.slice(0, 2)) {
    ctx.fillText(line, 120, y);
    y += 54;
  }

  ctx.fillStyle = theme.mutedTextHex;
  ctx.font = '400 24px "DM Sans", system-ui, sans-serif';
  ctx.fillText(cert.completionSummary.slice(0, 100), 120, y + 28);

  ctx.strokeStyle = theme.dividerHex;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(120, 775);
  ctx.lineTo(width - 120, 775);
  ctx.stroke();

  renderFooterGrid(
    ctx,
    cert,
    issuedDateText,
    theme,
    120,
    620,
    1020,
    805,
    appName,
    width - 120,
    signatureImg,
    qrCanvas
  );
}

function renderEditorialSplit(
  ctx: CanvasRenderingContext2D,
  cert: Certificate,
  issuedDateText: string,
  theme: ResolvedCertificateAppearance,
  hasExternalBgImage: boolean,
  appName: string,
  logoImg: HTMLImageElement | null,
  signatureImg: HTMLImageElement | null,
  qrCanvas: HTMLCanvasElement | null
): void {
  const width = 1600;
  const height = 1130;

  if (hasExternalBgImage) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
    ctx.fillRect(80, 48, width - 128, height - 96);
  }

  ctx.fillStyle = theme.accentColor;
  ctx.fillRect(0, 0, 44, height);

  ctx.strokeStyle = theme.outerFrameHex;
  ctx.lineWidth = 2;
  ctx.strokeRect(44, 0, width - 44, height);

  const leftX = 128;

  if (logoImg) {
    drawContainedImage(ctx, logoImg, width - 110 - 180, 105, 180, 74, 'right');
  }

  ctx.fillStyle = theme.readableAccentColor;
  ctx.font = '700 20px "IBM Plex Mono", monospace';
  ctx.fillText('AKREDITASI KELULUSAN AKADEMIK', leftX, 130);

  ctx.fillStyle = theme.primaryTextHex;
  ctx.font = '800 34px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Sertifikat Penyelesaian Kelas Daring', leftX, 180);

  ctx.strokeStyle = theme.dividerHex;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(leftX, 222);
  ctx.lineTo(width - 110, 222);
  ctx.stroke();

  ctx.fillStyle = theme.mutedTextHex;
  ctx.font = '500 24px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Dengan ini menyatakan bahwa', leftX, 305);

  ctx.fillStyle = theme.primaryTextHex;
  ctx.font = '800 62px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(cert.studentName.slice(0, 38), leftX, 385);

  ctx.fillStyle = theme.secondaryTextHex;
  ctx.font = '500 28px "DM Sans", system-ui, sans-serif';
  const titleLines = wrapText(
    ctx,
    `Telah menuntaskan kelas ${cert.courseCode} — ${cert.courseTitle}`,
    width - leftX - 120
  );
  let y = 478;
  for (const line of titleLines.slice(0, 2)) {
    ctx.fillText(line, leftX, y);
    y += 44;
  }

  ctx.fillStyle = theme.mutedTextHex;
  ctx.font = '400 24px "DM Sans", system-ui, sans-serif';
  ctx.fillText(cert.completionSummary.slice(0, 100), leftX, y + 30);

  ctx.strokeStyle = theme.dividerHex;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(leftX, 770);
  ctx.lineTo(width - 110, 770);
  ctx.stroke();

  renderFooterGrid(
    ctx,
    cert,
    issuedDateText,
    theme,
    leftX,
    620,
    1020,
    800,
    appName,
    width - 110,
    signatureImg,
    qrCanvas
  );
}

function renderMinimalExecutive(
  ctx: CanvasRenderingContext2D,
  cert: Certificate,
  issuedDateText: string,
  theme: ResolvedCertificateAppearance,
  hasExternalBgImage: boolean,
  appName: string,
  logoImg: HTMLImageElement | null,
  signatureImg: HTMLImageElement | null,
  qrCanvas: HTMLCanvasElement | null
): void {
  const width = 1600;
  const height = 1130;
  const centerX = width / 2;

  if (hasExternalBgImage) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
    ctx.fillRect(80, 80, width - 160, height - 160);
  }

  ctx.strokeStyle = theme.outerFrameHex;
  ctx.lineWidth = 2;
  ctx.strokeRect(56, 56, width - 112, height - 112);

  let accentLineY = 124;
  if (logoImg) {
    drawContainedImage(ctx, logoImg, centerX - 100, 82, 200, 64, 'center');
    accentLineY = 162;
  }

  ctx.textAlign = 'center';

  ctx.fillStyle = theme.readableAccentColor;
  ctx.fillRect(centerX - 60, accentLineY, 120, 4);

  ctx.fillStyle = theme.readableAccentColor;
  ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('SERTIFIKAT KELULUSAN', centerX, accentLineY + 48);

  ctx.fillStyle = theme.mutedTextHex;
  ctx.font = '500 24px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Diberikan secara resmi kepada', centerX, accentLineY + 136);

  ctx.fillStyle = theme.primaryTextHex;
  ctx.font = '800 64px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(cert.studentName.slice(0, 36), centerX, accentLineY + 216);

  ctx.fillStyle = theme.secondaryTextHex;
  ctx.font = '400 26px "DM Sans", system-ui, sans-serif';
  ctx.fillText(
    'Atas keberhasilan memenuhi standar kelulusan dan evaluasi pembelajaran:',
    centerX,
    accentLineY + 298
  );

  ctx.fillStyle = theme.primaryTextHex;
  ctx.font = '700 40px "Plus Jakarta Sans", system-ui, sans-serif';
  const titleLines = wrapText(
    ctx,
    `${cert.courseCode} · ${cert.courseTitle}`,
    width - 280
  );
  let y = accentLineY + 365;
  for (const line of titleLines.slice(0, 2)) {
    ctx.fillText(line, centerX, y);
    y += 52;
  }

  ctx.fillStyle = theme.mutedTextHex;
  ctx.font = '400 24px "DM Sans", system-ui, sans-serif';
  ctx.fillText(cert.completionSummary.slice(0, 100), centerX, y + 24);

  ctx.strokeStyle = theme.dividerHex;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(140, 775);
  ctx.lineTo(width - 140, 775);
  ctx.stroke();

  renderSignerInColumn(ctx, cert, theme, signatureImg, 320, 800, 'center');

  ctx.textAlign = 'center';
  ctx.fillStyle = theme.mutedTextHex;
  ctx.font = '500 20px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Tanggal Terbit', centerX, 870);
  ctx.fillText('Nomor Seri Verifikasi', 1240, 870);

  ctx.fillStyle = theme.primaryTextHex;
  ctx.font = '600 26px "DM Sans", system-ui, sans-serif';
  ctx.fillText(issuedDateText, centerX, 912);

  ctx.fillStyle = theme.readableAccentColor;
  ctx.font = '600 22px "IBM Plex Mono", monospace';
  ctx.fillText(cert.serialCode, 1240, 912);

  ctx.textAlign = 'left';

  ctx.fillStyle = theme.mutedTextHex;
  ctx.font = '400 16px "IBM Plex Mono", monospace';
  ctx.fillText(
    `Sidik Verifikasi: ${cert.verificationSignature.slice(0, 28)}...`,
    120,
    1004
  );

  ctx.fillStyle = theme.mutedTextHex;
  ctx.font = '500 15px "DM Sans", system-ui, sans-serif';
  ctx.fillText(
    `Diterbitkan menggunakan ${(appName || 'Cendekia').trim().slice(0, 45)}`,
    120,
    1032
  );

  drawQrBox(ctx, qrCanvas, theme, width - 120, 946);
}

function renderFooterGrid(
  ctx: CanvasRenderingContext2D,
  cert: Certificate,
  issuedDateText: string,
  theme: ResolvedCertificateAppearance,
  col1X: number,
  col2X: number,
  col3X: number,
  rowTopY: number,
  appName: string,
  rightEdgeX: number,
  signatureImg: HTMLImageElement | null,
  qrCanvas: HTMLCanvasElement | null
): void {
  renderSignerInColumn(ctx, cert, theme, signatureImg, col1X, rowTopY, 'left');

  ctx.fillStyle = theme.mutedTextHex;
  ctx.font = '500 20px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Tanggal Terbit', col2X, rowTopY + 62);
  ctx.fillStyle = theme.primaryTextHex;
  ctx.font = '600 26px "DM Sans", system-ui, sans-serif';
  ctx.fillText(issuedDateText, col2X, rowTopY + 102);

  ctx.fillStyle = theme.mutedTextHex;
  ctx.font = '500 20px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Nomor Seri Verifikasi', col3X, rowTopY + 62);
  ctx.fillStyle = theme.readableAccentColor;
  ctx.font = '600 22px "IBM Plex Mono", monospace';
  ctx.fillText(cert.serialCode, col3X, rowTopY + 102);

  ctx.fillStyle = theme.mutedTextHex;
  ctx.font = '400 16px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(
    `Sidik Verifikasi: ${cert.verificationSignature.slice(0, 28)}...`,
    col1X,
    1006
  );

  ctx.fillStyle = theme.mutedTextHex;
  ctx.font = '500 15px "DM Sans", system-ui, sans-serif';
  ctx.fillText(
    `Diterbitkan menggunakan ${(appName || 'Cendekia').trim().slice(0, 45)}`,
    col1X,
    1034
  );

  drawQrBox(ctx, qrCanvas, theme, rightEdgeX, 944);
}

function drawLayoutBody(
  ctx: CanvasRenderingContext2D,
  cert: Certificate,
  issuedDateText: string,
  theme: ResolvedCertificateAppearance,
  hasExternalBgImage: boolean,
  appName: string,
  logoImg: HTMLImageElement | null,
  signatureImg: HTMLImageElement | null,
  qrCanvas: HTMLCanvasElement | null
): void {
  if (theme.layout === 'editorial_split') {
    renderEditorialSplit(
      ctx,
      cert,
      issuedDateText,
      theme,
      hasExternalBgImage,
      appName,
      logoImg,
      signatureImg,
      qrCanvas
    );
  } else if (theme.layout === 'minimal_executive') {
    renderMinimalExecutive(
      ctx,
      cert,
      issuedDateText,
      theme,
      hasExternalBgImage,
      appName,
      logoImg,
      signatureImg,
      qrCanvas
    );
  } else {
    renderClassicFrame(
      ctx,
      cert,
      issuedDateText,
      theme,
      hasExternalBgImage,
      appName,
      logoImg,
      signatureImg,
      qrCanvas
    );
  }
}

export async function downloadCertificatePng(
  cert: Certificate,
  issuedDateText: string,
  appearance?: CertificateAppearanceInput,
  user?: User | null,
  appName = 'Cendekia'
): Promise<CertificateDownloadResult> {
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 1130;
  const ctx = canvas.getContext('2d');
  if (!ctx) return {};

  const theme = resolveCertificateAppearance(appearance);
  let loadedBg: LoadedCanvasImage | null = null;
  let loadedLogo: LoadedCanvasImage | null = null;
  let loadedSignature: LoadedCanvasImage | null = null;
  let qrCanvas: HTMLCanvasElement | null = null;
  const warnings: string[] = [];

  try {
    ctx.fillStyle = theme.surfaceHex;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    let hasExternalBgImage = false;

    const [bgRes, logoRes, sigRes] = await Promise.all([
      theme.backgroundStyle === 'custom_image' && theme.backgroundUrl
        ? loadImageForCanvas(theme.backgroundUrl, user)
        : Promise.resolve(null),
      theme.logoUrl
        ? loadImageForCanvas(theme.logoUrl, user)
        : Promise.resolve(null),
      theme.signatureUrl
        ? loadImageForCanvas(theme.signatureUrl, user)
        : Promise.resolve(null),
    ]);

    loadedBg = bgRes;
    loadedLogo = logoRes;
    loadedSignature = sigRes;

    if (theme.backgroundStyle === 'custom_image' && theme.backgroundUrl) {
      if (loadedBg) {
        drawCoverImage(ctx, loadedBg.img, canvas.width, canvas.height);
        const isLocalAsset = theme.backgroundUrl.startsWith('/src/assets/images/');
        if (isLocalAsset) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        } else {
          hasExternalBgImage = true;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
      } else {
        warnings.push('gambar latar kustom');
      }
    }

    if (theme.logoUrl && !loadedLogo) {
      warnings.push('logo sertifikat');
    }
    if (theme.signatureUrl && !loadedSignature) {
      warnings.push('gambar tanda tangan');
    }

    if (theme.qrEnabled && cert.serialCode.trim()) {
      try {
        qrCanvas = document.createElement('canvas');
        const origin =
          typeof window !== 'undefined'
            ? window.location.origin
            : 'https://cendekia.lms';
        const verifyUrl = `${origin}/?verify_cert=${encodeURIComponent(cert.serialCode.trim())}`;
        await QRCode.toCanvas(qrCanvas, verifyUrl, {
          width: 144,
          margin: 1,
          errorCorrectionLevel: 'M',
          color: { dark: '#0F172A', light: '#FFFFFF' },
        });
      } catch {
        qrCanvas = null;
      }
    }

    drawLayoutBody(
      ctx,
      cert,
      issuedDateText,
      theme,
      hasExternalBgImage,
      appName,
      loadedLogo?.img ?? null,
      loadedSignature?.img ?? null,
      qrCanvas
    );

    const link = document.createElement('a');
    link.download = `sertifikat-${cert.courseCode.toLowerCase()}-${cert.serialCode.toLowerCase()}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();

    return {
      backgroundWarning:
        warnings.length > 0
          ? `Sebagian aset (${warnings.join(', ')}) tidak dapat dimuat dari server sumber. Sertifikat tetap diunduh dengan aset yang tersedia.`
          : undefined,
    };
  } finally {
    if (loadedBg?.objectUrl) URL.revokeObjectURL(loadedBg.objectUrl);
    if (loadedLogo?.objectUrl) URL.revokeObjectURL(loadedLogo.objectUrl);
    if (loadedSignature?.objectUrl) URL.revokeObjectURL(loadedSignature.objectUrl);
  }
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}
