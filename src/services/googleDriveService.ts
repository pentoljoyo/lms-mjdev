export class DriveAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export interface UploadedDriveAssignmentFile {
  fileId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  webViewLink: string;
  webContentLink: string;
  sharedPublicly: boolean;
}

export interface UploadedCertificateAsset {
  fileId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  viewUrl: string;
  webViewLink: string;
  sharedPublicly: boolean;
}

export type CertificateAssetKind = 'background' | 'logo' | 'signature';

export type DriveUploadStage =
  | 'preparing_folder'
  | 'uploading_file'
  | 'sharing_public'
  | 'saving_submission';

const MAX_ASSIGNMENT_FILE_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_CERTIFICATE_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const DEFAULT_DRIVE_APP_NAME = 'Cendekia';

function sanitizeFolderName(name: string): string {
  return name.replace(/['"\\]/g, '').trim().slice(0, 80) || 'Tugas Kelas';
}

function isAuthStatus(status: number, bodyText: string): boolean {
  if (status === 401) return true;
  if (
    status === 403 &&
    (bodyText.includes('insufficientPermissions') ||
      bodyText.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT') ||
      bodyText.includes('Invalid Credentials'))
  ) {
    return true;
  }
  return false;
}

async function driveJsonRequest<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.headers || {}),
    },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    if (isAuthStatus(res.status, text)) {
      throw new DriveAuthError(
        'Sesi izin Google Drive berakhir atau belum diberikan. Silakan hubungkan kembali Google Drive Anda.'
      );
    }
    throw new Error(
      `Permintaan Google Drive gagal (${res.status}): ${text.slice(0, 220) || res.statusText}`
    );
  }

  return (await res.json()) as T;
}

async function findOrCreateFolder(
  accessToken: string,
  folderName: string,
  parentId?: string
): Promise<string> {
  const safeName = sanitizeFolderName(folderName);
  const queryParts = [
    `name='${safeName}'`,
    `mimeType='application/vnd.google-apps.folder'`,
    'trashed=false',
  ];
  if (parentId) {
    queryParts.push(`'${parentId}' in parents`);
  }

  const searchUrl =
    'https://www.googleapis.com/drive/v3/files?' +
    new URLSearchParams({
      q: queryParts.join(' and '),
      fields: 'files(id,name)',
      spaces: 'drive',
      pageSize: '5',
    }).toString();

  const existing = await driveJsonRequest<{
    files?: Array<{ id: string; name: string }>;
  }>(searchUrl, accessToken, { method: 'GET' });

  if (existing.files && existing.files.length > 0) {
    return existing.files[0].id;
  }

  const created = await driveJsonRequest<{ id: string }>(
    'https://www.googleapis.com/drive/v3/files?fields=id',
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: safeName,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    }
  );

  return created.id;
}

function uploadMultipartWithProgress(
  accessToken: string,
  metadata: Record<string, unknown>,
  file: File,
  onProgress?: (percent: number) => void
): Promise<{
  id: string;
  name: string;
  mimeType?: string;
  size?: string;
  webViewLink?: string;
  webContentLink?: string;
}> {
  return new Promise((resolve, reject) => {
    const boundary = `cendekia_drive_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const delimiter = `\r\n--${boundary}\r\n`;
    const closeDelimiter = `\r\n--${boundary}--`;

    const metadataPart =
      delimiter +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(metadata);
    const mediaHeader =
      delimiter +
      `Content-Type: ${file.type || 'application/octet-stream'}\r\n\r\n`;

    const body = new Blob([metadataPart, mediaHeader, file, closeDelimiter]);

    const xhr = new XMLHttpRequest();
    xhr.open(
      'POST',
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,webContentLink'
    );
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    xhr.setRequestHeader(
      'Content-Type',
      `multipart/related; boundary=${boundary}`
    );

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0 && onProgress) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      const responseText = xhr.responseText || '';
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(responseText));
        } catch {
          reject(new Error('Respons Google Drive tidak valid setelah unggahan selesai.'));
        }
        return;
      }

      if (isAuthStatus(xhr.status, responseText)) {
        reject(
          new DriveAuthError(
            'Sesi izin Google Drive berakhir atau belum diberikan. Silakan hubungkan kembali Google Drive Anda.'
          )
        );
        return;
      }

      reject(
        new Error(
          `Gagal mengunggah file ke Google Drive (${xhr.status}): ${responseText.slice(0, 220)}`
        )
      );
    };

    xhr.onerror = () => {
      reject(new Error('Koneksi jaringan terputus saat mengunggah ke Google Drive.'));
    };

    xhr.send(body);
  });
}

function normalizeDriveUrl(raw: string | undefined, fallbackId: string): string {
  const candidate = (raw || '').trim();
  if (/^https:\/\/(drive|docs)\.google\.com\/.+/.test(candidate)) {
    return candidate.slice(0, 500);
  }
  return `https://drive.google.com/file/d/${fallbackId}/view?usp=sharing`;
}

export async function uploadAndShareAssignmentFile(
  accessToken: string,
  file: File,
  options: {
    appName?: string;
    courseCode: string;
    assignmentTitle: string;
    onStageChange?: (stage: DriveUploadStage) => void;
    onProgress?: (percent: number) => void;
  }
): Promise<UploadedDriveAssignmentFile> {
  if (!file || file.size <= 0) {
    throw new Error('File yang dipilih kosong atau tidak valid.');
  }
  if (file.size > MAX_ASSIGNMENT_FILE_BYTES) {
    throw new Error('Ukuran file maksimal 25 MB.');
  }

  const safeAppName = sanitizeFolderName(
    (options.appName || '').trim() || DEFAULT_DRIVE_APP_NAME
  );

  options.onStageChange?.('preparing_folder');
  const rootFolderId = await findOrCreateFolder(
    accessToken,
    `${safeAppName} - Tugas`
  );
  const courseFolderId = await findOrCreateFolder(
    accessToken,
    `${options.courseCode} - ${options.assignmentTitle}`,
    rootFolderId
  );

  options.onStageChange?.('uploading_file');
  const uploaded = await uploadMultipartWithProgress(
    accessToken,
    {
      name: file.name.slice(0, 255),
      parents: [courseFolderId],
      description: `Dikumpulkan melalui ${safeAppName} untuk tugas: ${options.assignmentTitle.slice(0, 120)}`,
    },
    file,
    options.onProgress
  );

  options.onStageChange?.('sharing_public');
  await driveJsonRequest<{ id: string }>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(uploaded.id)}/permissions?fields=id,type,role`,
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    }
  );

  const webViewLink = normalizeDriveUrl(uploaded.webViewLink, uploaded.id);
  const webContentLink =
    uploaded.webContentLink &&
    /^https:\/\/(drive|docs)\.google\.com\/.+/.test(uploaded.webContentLink)
      ? uploaded.webContentLink.slice(0, 500)
      : '';

  return {
    fileId: uploaded.id,
    fileName: (uploaded.name || file.name).slice(0, 255),
    mimeType: (uploaded.mimeType || file.type || 'application/octet-stream').slice(0, 150),
    fileSize: Number(uploaded.size || file.size) || file.size,
    webViewLink,
    webContentLink,
    sharedPublicly: true,
  };
}

function isAllowedRasterImageFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (
    mime === 'image/png' ||
    mime === 'image/jpeg' ||
    mime === 'image/webp' ||
    mime === 'image/gif'
  ) {
    return true;
  }
  const lowerName = (file.name || '').toLowerCase();
  return /\.(png|jpe?g|webp|gif)$/.test(lowerName);
}

export async function uploadCertificateAssetToDrive(
  accessToken: string,
  file: File,
  options: {
    appName?: string;
    courseCode: string;
    assetKind: CertificateAssetKind;
    onStageChange?: (stage: DriveUploadStage) => void;
    onProgress?: (percent: number) => void;
  }
): Promise<UploadedCertificateAsset> {
  if (!file || file.size <= 0) {
    throw new Error('File gambar yang dipilih kosong atau tidak valid.');
  }
  if (!isAllowedRasterImageFile(file)) {
    throw new Error(
      'Format gambar aset sertifikat harus berupa PNG, JPG/JPEG, WebP, atau GIF.'
    );
  }
  if (file.size > MAX_CERTIFICATE_IMAGE_BYTES) {
    throw new Error('Ukuran gambar sertifikat maksimal 5 MB.');
  }

  const safeAppName = sanitizeFolderName(
    (options.appName || '').trim() || DEFAULT_DRIVE_APP_NAME
  );
  const kindLabel =
    options.assetKind === 'logo'
      ? 'Logo'
      : options.assetKind === 'signature'
        ? 'Tanda Tangan'
        : 'Background';

  options.onStageChange?.('preparing_folder');
  const rootFolderId = await findOrCreateFolder(
    accessToken,
    `${safeAppName} - Aset Sertifikat`
  );
  const courseFolderId = await findOrCreateFolder(
    accessToken,
    `${options.courseCode} - Sertifikat`,
    rootFolderId
  );

  options.onStageChange?.('uploading_file');
  const uploaded = await uploadMultipartWithProgress(
    accessToken,
    {
      name: `${options.courseCode}_${options.assetKind}_${file.name}`.slice(0, 255),
      parents: [courseFolderId],
      description: `Aset ${kindLabel} sertifikat kelas ${options.courseCode} di ${safeAppName}`,
    },
    file,
    options.onProgress
  );

  options.onStageChange?.('sharing_public');
  await driveJsonRequest<{ id: string }>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(uploaded.id)}/permissions?fields=id,type,role`,
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    }
  );

  const viewUrl = `https://drive.google.com/uc?export=view&id=${encodeURIComponent(uploaded.id)}`;
  const webViewLink = normalizeDriveUrl(uploaded.webViewLink, uploaded.id);

  return {
    fileId: uploaded.id,
    fileName: (uploaded.name || file.name).slice(0, 255),
    mimeType: (uploaded.mimeType || file.type || 'image/png').slice(0, 150),
    fileSize: Number(uploaded.size || file.size) || file.size,
    viewUrl,
    webViewLink,
    sharedPublicly: true,
  };
}

export interface UploadedProfilePhoto {
  fileId: string;
  fileName: string;
  viewUrl: string;
  webViewLink: string;
}

export async function uploadProfilePhotoToDrive(
  accessToken: string,
  file: File,
  options: {
    appName?: string;
    userId: string;
    onProgress?: (percent: number) => void;
  }
): Promise<UploadedProfilePhoto> {
  if (!file || file.size <= 0) {
    throw new Error('File foto yang dipilih kosong atau tidak valid.');
  }
  if (!isAllowedRasterImageFile(file)) {
    throw new Error('Format foto profil harus berupa PNG, JPG/JPEG, WebP, atau GIF.');
  }
  if (file.size > MAX_CERTIFICATE_IMAGE_BYTES) {
    throw new Error('Ukuran foto profil maksimal 5 MB.');
  }

  const safeAppName = sanitizeFolderName(
    (options.appName || '').trim() || DEFAULT_DRIVE_APP_NAME
  );

  const folderId = await findOrCreateFolder(
    accessToken,
    `${safeAppName} - Foto Profil`
  );

  const uploaded = await uploadMultipartWithProgress(
    accessToken,
    {
      name: `profil_${options.userId.slice(0, 12)}_${file.name}`.slice(0, 255),
      parents: [folderId],
      description: `Foto profil pengguna di ${safeAppName}`,
    },
    file,
    options.onProgress
  );

  await driveJsonRequest<{ id: string }>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(uploaded.id)}/permissions?fields=id,type,role`,
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    }
  );

  return {
    fileId: uploaded.id,
    fileName: (uploaded.name || file.name).slice(0, 255),
    viewUrl: `https://drive.google.com/uc?export=view&id=${encodeURIComponent(uploaded.id)}`,
    webViewLink: normalizeDriveUrl(uploaded.webViewLink, uploaded.id),
  };
}

export interface UploadedCourseCover {
  fileId: string;
  fileName: string;
  viewUrl: string;
  webViewLink: string;
  sharedPublicly: boolean;
}

export async function uploadCourseCoverToDrive(
  accessToken: string,
  file: File,
  options: {
    appName?: string;
    courseCode?: string;
    onStageChange?: (stage: DriveUploadStage) => void;
    onProgress?: (percent: number) => void;
  }
): Promise<UploadedCourseCover> {
  if (!file || file.size <= 0) {
    throw new Error('File gambar sampul yang dipilih kosong atau tidak valid.');
  }
  if (!isAllowedRasterImageFile(file)) {
    throw new Error(
      'Format gambar sampul kelas harus berupa PNG, JPG/JPEG, WebP, atau GIF.'
    );
  }
  if (file.size > MAX_CERTIFICATE_IMAGE_BYTES) {
    throw new Error('Ukuran gambar sampul kelas maksimal 5 MB.');
  }

  const safeAppName = sanitizeFolderName(
    (options.appName || '').trim() || DEFAULT_DRIVE_APP_NAME
  );
  const safeCode =
    sanitizeFolderName((options.courseCode || '').trim() || 'KELAS')
      .replace(/\s+/g, '_')
      .slice(0, 20) || 'KELAS';

  options.onStageChange?.('preparing_folder');
  const folderId = await findOrCreateFolder(
    accessToken,
    `${safeAppName} - Sampul Kelas`
  );

  options.onStageChange?.('uploading_file');
  const uploaded = await uploadMultipartWithProgress(
    accessToken,
    {
      name: `cover_${safeCode}_${file.name}`.slice(0, 255),
      parents: [folderId],
      description: `Sampul kelas ${safeCode} di ${safeAppName}`,
    },
    file,
    options.onProgress
  );

  options.onStageChange?.('sharing_public');
  await driveJsonRequest<{ id: string }>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(uploaded.id)}/permissions?fields=id,type,role`,
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    }
  );

  return {
    fileId: uploaded.id,
    fileName: (uploaded.name || file.name).slice(0, 255),
    viewUrl: `https://drive.google.com/uc?export=view&id=${encodeURIComponent(uploaded.id)}`,
    webViewLink: normalizeDriveUrl(uploaded.webViewLink, uploaded.id),
    sharedPublicly: true,
  };
}

export async function deleteDriveFile(
  accessToken: string,
  fileId: string
): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  if (!res.ok && res.status !== 404) {
    const text = await res.text().catch(() => '');
    if (isAuthStatus(res.status, text)) {
      throw new DriveAuthError(
        'Izin Google Drive berakhir. Hubungkan kembali untuk menghapus file di Drive Anda.'
      );
    }
    throw new Error(`Gagal menghapus file Google Drive (${res.status}).`);
  }
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
