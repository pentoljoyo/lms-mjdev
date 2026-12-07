import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  reauthenticateWithPopup,
  reauthenticateWithRedirect,
  signInWithPopup,
  signInWithRedirect,
  UserCredential,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const typedFirebaseConfig = firebaseConfig as typeof firebaseConfig & {
  firestoreDatabaseId?: string;
};
export const db = typedFirebaseConfig.firestoreDatabaseId
  ? getFirestore(app, typedFirebaseConfig.firestoreDatabaseId)
  : getFirestore(app);
export const auth = getAuth(app);

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
] as const;

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
for (const scope of WORKSPACE_SCOPES) {
  googleProvider.addScope(scope);
}

// OAuth access token disimpan hanya di memori (tidak di localStorage/sessionStorage)
// dan dibersihkan otomatis saat pengguna keluar atau token kedaluwarsa.
let cachedDriveAccessToken: string | null = null;

const driveConnectionListeners = new Set<(connected: boolean) => void>();

function notifyDriveConnectionListeners() {
  const isConnected = Boolean(cachedDriveAccessToken);
  for (const listener of driveConnectionListeners) {
    listener(isConnected);
  }
}

export function getCachedDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export function setCachedDriveAccessToken(token: string | null): void {
  cachedDriveAccessToken = token && token.trim().length > 0 ? token : null;
  notifyDriveConnectionListeners();
}

export function clearCachedDriveAccessToken(): void {
  setCachedDriveAccessToken(null);
}

export function subscribeDriveConnection(
  listener: (connected: boolean) => void
): () => void {
  driveConnectionListeners.add(listener);
  listener(Boolean(cachedDriveAccessToken));
  return () => {
    driveConnectionListeners.delete(listener);
  };
}

export function captureGoogleCredentialToken(
  result: UserCredential
): string | null {
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken ?? null;
  if (token) {
    setCachedDriveAccessToken(token);
  }
  return token;
}

export async function connectGoogleDriveAccount(): Promise<string> {
  const driveProvider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    driveProvider.addScope(scope);
  }
  driveProvider.setCustomParameters({
    prompt: 'consent',
    include_granted_scopes: 'true',
  });

  try {
    const result = auth.currentUser
      ? await reauthenticateWithPopup(auth.currentUser, driveProvider)
      : await signInWithPopup(auth, driveProvider);
    const token = captureGoogleCredentialToken(result);
    if (!token) {
      throw new Error(
        'Token akses Google Drive tidak diterima. Silakan klik "Hubungkan Google Drive" sekali lagi dan pastikan izin Google Drive dicentang.'
      );
    }
    return token;
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === 'auth/popup-blocked' || code === 'auth/cancelled-popup-request') {
      const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
      if (!isInIframe) {
        if (auth.currentUser) {
          await reauthenticateWithRedirect(auth.currentUser, driveProvider);
        } else {
          await signInWithRedirect(auth, driveProvider);
        }
        throw new Error('Mengalihkan ke halaman otorisasi Google Drive...');
      }
      throw new Error(
        'Pop-up autentikasi Google Drive diblokir oleh browser. Pastikan pop-up diizinkan untuk situs ini, lalu klik tombol "Hubungkan Google Drive" terlebih dahulu sebelum memilih file.'
      );
    }
    if (code === 'auth/popup-closed-by-user') {
      throw new Error('Jendela izin Google Drive ditutup sebelum otorisasi selesai.');
    }
    if (code === 'auth/user-mismatch') {
      throw new Error(
        'Akun Google yang dipilih berbeda dengan akun masuk Anda saat ini. Silakan pilih akun Google yang sama.'
      );
    }
    throw err;
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Koneksi Firestore offline. Periksa konfigurasi Firebase Anda.');
    }
  }
}

void testConnection();
