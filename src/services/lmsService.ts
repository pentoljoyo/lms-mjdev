import { updateProfile, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  AdminUserRecord,
  AppPlatformSettings,
  Assignment,
  AssignmentSubmission,
  Certificate,
  CertificateBackgroundStyle,
  CertificateLayoutId,
  CertificateRequirementMode,
  Course,
  CourseApprovalStatus,
  CourseCategory,
  CourseModule,
  DiscussionThread,
  Enrollment,
  ModuleType,
  Quiz,
  QuizQuestion,
  QuizSubmission,
  ThreadCategory,
  ThreadReply,
  UserProfile,
} from '../types/lms';
import {
  DEFAULT_CERTIFICATE_ACCENT,
  DEFAULT_CERTIFICATE_BG_STYLE,
  DEFAULT_CERTIFICATE_LAYOUT,
  DEFAULT_CERTIFICATE_LOGO_URL,
  DEFAULT_CERTIFICATE_QR_ENABLED,
  DEFAULT_CERTIFICATE_SIGNATURE_URL,
  DEFAULT_CERTIFICATE_SIGNER_TITLE,
  normalizeHexColor,
  sanitizeCertificateBackgroundUrl,
} from '../utils/certificateTheme';
import { AutoGradeResult } from '../utils/autoGrader';
import {
  deleteCoursePolicyOnServer,
  IssuedCertificateResponse,
  syncCoursePolicyToServer,
} from './paymentApi';

export const PRIMARY_ADMIN_EMAIL = 'wingkingsafitri@gmail.com';
export const DEFAULT_APP_NAME = 'Cendekia';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function makeSafeId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${random}`
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
}

export function normalizeCourse(raw: Record<string, unknown>): Course {
  const layout: CertificateLayoutId =
    raw.certificateLayout === 'editorial_split' ||
    raw.certificateLayout === 'minimal_executive'
      ? raw.certificateLayout
      : DEFAULT_CERTIFICATE_LAYOUT;

  const backgroundStyle: CertificateBackgroundStyle =
    raw.certificateBackgroundStyle === 'warm_parchment' ||
    raw.certificateBackgroundStyle === 'slate_editorial' ||
    raw.certificateBackgroundStyle === 'navy_prestige' ||
    raw.certificateBackgroundStyle === 'custom_image'
      ? raw.certificateBackgroundStyle
      : DEFAULT_CERTIFICATE_BG_STYLE;

  const approvalStatus: CourseApprovalStatus =
    raw.approvalStatus === 'pending' ||
    raw.approvalStatus === 'rejected' ||
    raw.approvalStatus === 'inactive'
      ? raw.approvalStatus
      : 'approved';

  return {
    ...(raw as unknown as Course),
    coursePrice: typeof raw.coursePrice === 'number' ? raw.coursePrice : 0,
    certificateEnabled:
      typeof raw.certificateEnabled === 'boolean' ? raw.certificateEnabled : true,
    certificatePrice:
      typeof raw.certificatePrice === 'number' ? raw.certificatePrice : 0,
    certificateRequirementMode:
      raw.certificateRequirementMode === 'specific_modules' ||
      raw.certificateRequirementMode === 'min_percentage'
        ? raw.certificateRequirementMode
        : 'all_modules',
    certificateRequiredModuleIds: Array.isArray(raw.certificateRequiredModuleIds)
      ? (raw.certificateRequiredModuleIds as string[])
      : [],
    certificateMinModulePercentage:
      typeof raw.certificateMinModulePercentage === 'number'
        ? raw.certificateMinModulePercentage
        : 100,
    certificateMinQuizScore:
      typeof raw.certificateMinQuizScore === 'number' ? raw.certificateMinQuizScore : 0,
    certificateRequireLiveAttendance:
      typeof raw.certificateRequireLiveAttendance === 'boolean'
        ? raw.certificateRequireLiveAttendance
        : false,
    certificateLayout: layout,
    certificateBackgroundStyle: backgroundStyle,
    certificateBackgroundUrl: sanitizeCertificateBackgroundUrl(
      raw.certificateBackgroundUrl
    ),
    certificateAccentColor: normalizeHexColor(
      raw.certificateAccentColor,
      DEFAULT_CERTIFICATE_ACCENT
    ),
    certificateLogoUrl: sanitizeCertificateBackgroundUrl(raw.certificateLogoUrl),
    certificateSignatureUrl: sanitizeCertificateBackgroundUrl(
      raw.certificateSignatureUrl
    ),
    certificateSignerTitle:
      typeof raw.certificateSignerTitle === 'string' && raw.certificateSignerTitle.trim()
        ? raw.certificateSignerTitle.trim().slice(0, 100)
        : DEFAULT_CERTIFICATE_SIGNER_TITLE,
    certificateQrEnabled:
      typeof raw.certificateQrEnabled === 'boolean'
        ? raw.certificateQrEnabled
        : DEFAULT_CERTIFICATE_QR_ENABLED,
    approvalStatus,
    approvalNote: typeof raw.approvalNote === 'string' ? raw.approvalNote : '',
    approvedByEmail:
      typeof raw.approvedByEmail === 'string' ? raw.approvedByEmail : '',
  };
}

export async function syncUserProfile(user: User): Promise<void> {
  const displayName = (
    user.displayName ||
    user.email?.split('@')[0] ||
    'Pengguna'
  ).slice(0, 100);
  const photoURL = (user.photoURL || '').slice(0, 500);
  const email = (user.email || '').slice(0, 200);

  const profilePath = `users/${user.uid}`;
  const privatePath = `users/${user.uid}/private/info`;

  try {
    const profileRef = doc(db, 'users', user.uid);
    const existingProfile = await getDoc(profileRef);
    if (!existingProfile.exists()) {
      await setDoc(profileRef, {
        uid: user.uid,
        displayName,
        photoURL,
        bio: 'Peserta & Pembelajar Aktif',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(profileRef, {
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }

  if (email) {
    try {
      const privateRef = doc(db, 'users', user.uid, 'private', 'info');
      const existingPrivate = await getDoc(privateRef);
      if (!existingPrivate.exists()) {
        await setDoc(privateRef, {
          uid: user.uid,
          email,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(privateRef, {
          email,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, privatePath);
    }
  }
}

export function subscribeAppSettings(
  onData: (appName: string) => void
): Unsubscribe {
  const ref = doc(db, 'appSettings', 'platform');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_APP_NAME);
        return;
      }
      const data = snap.data() as Partial<AppPlatformSettings>;
      const cleanName = typeof data.appName === 'string' ? data.appName.trim() : '';
      onData(cleanName || DEFAULT_APP_NAME);
    },
    () => {
      onData(DEFAULT_APP_NAME);
    }
  );
}

export function subscribeCurrentUserAdminAccess(
  user: User | null,
  onData: (isAdmin: boolean) => void
): Unsubscribe {
  if (!user || !user.email || !user.emailVerified) {
    onData(false);
    return () => {};
  }
  const emailLower = normalizeEmail(user.email);
  if (emailLower === PRIMARY_ADMIN_EMAIL) {
    onData(true);
    return () => {};
  }

  const ref = doc(db, 'adminUsers', emailLower);
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists());
    },
    () => {
      onData(false);
    }
  );
}

export function subscribeAdminUsers(
  onData: (admins: AdminUserRecord[]) => void
): Unsubscribe {
  const ref = collection(db, 'adminUsers');
  return onSnapshot(
    ref,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as AdminUserRecord)
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'adminUsers');
    }
  );
}

export async function addAdminUser(
  currentAdmin: User,
  targetEmail: string,
  note: string
): Promise<void> {
  if (!currentAdmin.emailVerified) {
    throw new Error('Akun Admin harus terverifikasi emailnya.');
  }
  const emailLower = normalizeEmail(targetEmail);
  if (
    emailLower.length < 3 ||
    emailLower.length > 200 ||
    !/^[^/@\s]+@[^/@\s]+\.[^/@\s]+$/.test(emailLower)
  ) {
    throw new Error('Format alamat email admin tidak valid.');
  }
  if (emailLower === PRIMARY_ADMIN_EMAIL) {
    throw new Error('Email tersebut sudah menjadi Admin Utama platform.');
  }

  const path = `adminUsers/${emailLower}`;
  const ref = doc(db, 'adminUsers', emailLower);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      throw new Error('Email tersebut sudah terdaftar sebagai Admin.');
    }
    await setDoc(ref, {
      id: emailLower,
      email: emailLower,
      note: note.trim().slice(0, 160),
      addedByUid: currentAdmin.uid,
      addedByEmail: normalizeEmail(currentAdmin.email || ''),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('terdaftar sebagai Admin')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeAdminUser(adminId: string): Promise<void> {
  const emailLower = normalizeEmail(adminId);
  if (emailLower === PRIMARY_ADMIN_EMAIL) {
    throw new Error('Admin Utama tidak dapat dihapus.');
  }
  const path = `adminUsers/${emailLower}`;
  try {
    await deleteDoc(doc(db, 'adminUsers', emailLower));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateAppNameSetting(
  user: User,
  appName: string
): Promise<void> {
  if (!user.emailVerified) {
    throw new Error('Hanya Admin terverifikasi yang dapat mengubah nama aplikasi.');
  }
  const cleanName = appName.trim();
  if (cleanName.length < 2 || cleanName.length > 60) {
    throw new Error('Nama aplikasi harus antara 2 hingga 60 karakter.');
  }

  const path = 'appSettings/platform';
  const ref = doc(db, 'appSettings', 'platform');
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        appName: cleanName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: 'platform',
        appName: cleanName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeUserProfile(
  userId: string,
  onData: (profile: UserProfile | null) => void
): Unsubscribe {
  const ref = doc(db, 'users', userId);
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserProfile) : null);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, `users/${userId}`);
    }
  );
}

export async function updateUserProfile(
  user: User,
  patch: {
    displayName: string;
    bio: string;
    photoURL: string;
  }
): Promise<void> {
  const cleanName = patch.displayName.trim();
  const cleanBio = patch.bio.trim().slice(0, 300);
  const cleanPhoto = patch.photoURL.trim().slice(0, 500);

  if (cleanName.length < 1 || cleanName.length > 100) {
    throw new Error('Nama tampilan harus antara 1 hingga 100 karakter.');
  }
  if (cleanPhoto !== '' && !/^https:\/\/.+/.test(cleanPhoto)) {
    throw new Error('URL foto profil harus diawali dengan https:// atau dikosongkan.');
  }

  const profilePath = `users/${user.uid}`;
  try {
    await updateDoc(doc(db, 'users', user.uid), {
      displayName: cleanName,
      bio: cleanBio,
      photoURL: cleanPhoto,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, profilePath);
  }

  try {
    await updateProfile(user, {
      displayName: cleanName,
      photoURL: cleanPhoto,
    });
  } catch {
    // Non-fatal if Auth token refresh lags; Firestore /users/{uid} is already updated
  }
}

function toMillis(ts?: { toMillis?: () => number }): number {
  return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

export function subscribePublicCourses(
  onData: (courses: Course[]) => void
): Unsubscribe {
  const q = query(collection(db, 'courses'), where('visibility', '==', 'public'));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => normalizeCourse(d.data() as Record<string, unknown>))
        .filter((c) => c.approvalStatus === 'approved')
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'courses');
    }
  );
}

export function subscribeInstructorCourses(
  userId: string,
  onData: (courses: Course[]) => void
): Unsubscribe {
  const q = query(collection(db, 'courses'), where('instructorId', '==', userId));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => normalizeCourse(d.data() as Record<string, unknown>))
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'courses');
    }
  );
}

export function subscribeAllCoursesForAdmin(
  onData: (courses: Course[]) => void
): Unsubscribe {
  const q = query(collection(db, 'courses'));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => normalizeCourse(d.data() as Record<string, unknown>))
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'courses');
    }
  );
}

export async function reviewCourseApproval(
  adminUser: User,
  course: Course,
  decision: 'approved' | 'rejected' | 'inactive',
  note = ''
): Promise<void> {
  const path = `courses/${course.id}`;
  try {
    await updateDoc(doc(db, 'courses', course.id), {
      approvalStatus: decision,
      visibility: decision === 'approved' ? 'public' : 'private',
      approvalNote: note.trim().slice(0, 300),
      approvedByEmail: normalizeEmail(adminUser.email || '').slice(0, 200),
      approvedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCourseCascadeAsAdmin(
  adminUser: User,
  courseId: string
): Promise<void> {
  if (!adminUser.emailVerified) {
    throw new Error('Akun Admin harus terverifikasi emailnya.');
  }
  const path = `courses/${courseId}`;
  try {
    const refsToDelete = [];

    // 1. Collect certificate registry entries before deleting course certificates
    const certsSnap = await getDocs(
      collection(db, 'courses', courseId, 'certificates')
    );
    for (const d of certsSnap.docs) {
      const data = d.data() as Partial<Certificate>;
      if (typeof data.serialCode === 'string' && data.serialCode.trim()) {
        refsToDelete.push(doc(db, 'certificateRegistry', data.serialCode.trim()));
      }
      refsToDelete.push(d.ref);
    }

    // 2. Collect discussion threads + nested replies
    const threadsSnap = await getDocs(
      collection(db, 'courses', courseId, 'threads')
    );
    for (const threadDoc of threadsSnap.docs) {
      const repliesSnap = await getDocs(
        collection(db, 'courses', courseId, 'threads', threadDoc.id, 'replies')
      );
      repliesSnap.docs.forEach((repDoc) => refsToDelete.push(repDoc.ref));
      refsToDelete.push(threadDoc.ref);
    }

    // 3. Collect remaining course subcollections
    const subNames = [
      'modules',
      'quizzes',
      'submissions',
      'enrollments',
      'assignments',
      'assignmentSubmissions',
    ] as const;

    for (const subName of subNames) {
      const snap = await getDocs(collection(db, 'courses', courseId, subName));
      snap.docs.forEach((d) => refsToDelete.push(d.ref));
    }

    // 4. Commit batched deletes cleanly (max 400 ops per Firestore batch)
    const BATCH_LIMIT = 400;
    for (let i = 0; i < refsToDelete.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      refsToDelete.slice(i, i + BATCH_LIMIT).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    // 5. Delete parent course document & clean up server policy cache
    await deleteDoc(doc(db, 'courses', courseId));
    await deleteCoursePolicyOnServer(adminUser, courseId).catch(() => {
      // Non-fatal if server policy entry did not exist
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface AdminStudentProgressItem {
  userId: string;
  studentName: string;
  status: 'active' | 'completed';
  completedCount: number;
  totalModules: number;
  progressPct: number;
  attendedCount: number;
  enrolledAtMs: number;
}

export interface AdminCourseEnrollmentMetrics {
  courseId: string;
  enrolledCount: number;
  completedCount: number;
  activeCount: number;
  averageProgressPct: number;
  totalLiveAttendances: number;
  students: AdminStudentProgressItem[];
}

export async function fetchAdminCourseEnrollmentMetrics(
  courses: Course[]
): Promise<Record<string, AdminCourseEnrollmentMetrics>> {
  const results: Record<string, AdminCourseEnrollmentMetrics> = {};
  const chunkSize = 6;

  for (let i = 0; i < courses.length; i += chunkSize) {
    const chunk = courses.slice(i, i + chunkSize);
    await Promise.all(
      chunk.map(async (course) => {
        try {
          const snap = await getDocs(
            collection(db, 'courses', course.id, 'enrollments')
          );
          const totalModules = Math.max(0, course.moduleCount || 0);
          let completedCount = 0;
          let activeCount = 0;
          let progressSum = 0;
          let totalLiveAttendances = 0;
          const students: AdminStudentProgressItem[] = [];

          snap.docs.forEach((d) => {
            const e = d.data() as Enrollment;
            const done = Array.isArray(e.completedModuleIds)
              ? e.completedModuleIds.length
              : 0;
            const attended = Array.isArray(e.attendedSessions)
              ? e.attendedSessions.length
              : 0;
            const pct =
              totalModules > 0
                ? Math.min(100, Math.round((done / totalModules) * 100))
                : e.status === 'completed'
                  ? 100
                  : 0;

            if (e.status === 'completed' || pct >= 100) {
              completedCount += 1;
            } else {
              activeCount += 1;
            }
            progressSum += pct;
            totalLiveAttendances += attended;

            students.push({
              userId: e.userId,
              studentName: e.studentName || 'Peserta',
              status: e.status || 'active',
              completedCount: done,
              totalModules,
              progressPct: pct,
              attendedCount: attended,
              enrolledAtMs: toMillis(e.enrolledAt),
            });
          });

          students.sort((a, b) => b.progressPct - a.progressPct);

          results[course.id] = {
            courseId: course.id,
            enrolledCount: snap.size,
            completedCount,
            activeCount,
            averageProgressPct:
              snap.size > 0 ? Math.round(progressSum / snap.size) : 0,
            totalLiveAttendances,
            students,
          };
        } catch {
          results[course.id] = {
            courseId: course.id,
            enrolledCount: 0,
            completedCount: 0,
            activeCount: 0,
            averageProgressPct: 0,
            totalLiveAttendances: 0,
            students: [],
          };
        }
      })
    );
  }

  return results;
}

export function subscribeCourseEnrollment(
  courseId: string,
  userId: string,
  onData: (enrollment: Enrollment | null) => void
): Unsubscribe {
  const ref = doc(db, 'courses', courseId, 'enrollments', userId);
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? (snap.data() as Enrollment) : null);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.GET,
        `courses/${courseId}/enrollments/${userId}`
      );
    }
  );
}

export function subscribeCourseEnrollmentsForInstructor(
  courseId: string,
  user: User,
  isInstructor: boolean,
  onData: (enrollments: Enrollment[]) => void,
  isAdminUser = false
): Unsubscribe {
  const adminAccess =
    isAdminUser ||
    (normalizeEmail(user.email || '') === PRIMARY_ADMIN_EMAIL &&
      user.emailVerified);
  const colRef = collection(db, 'courses', courseId, 'enrollments');
  const q = adminAccess
    ? query(colRef)
    : isInstructor
      ? query(colRef, where('instructorId', '==', user.uid))
      : query(colRef, where('userId', '==', user.uid));

  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as Enrollment));
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.LIST,
        `courses/${courseId}/enrollments`
      );
    }
  );
}

export function subscribeCourseModules(
  courseId: string,
  onData: (modules: CourseModule[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'courses', courseId, 'modules'),
    where('isPublic', '==', true)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as CourseModule)
        .sort((a, b) => a.orderIndex - b.orderIndex);
      onData(items);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.LIST,
        `courses/${courseId}/modules`
      );
    }
  );
}

export function subscribeCourseQuizzes(
  courseId: string,
  onData: (quizzes: Quiz[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'courses', courseId, 'quizzes'),
    where('isPublic', '==', true)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as Quiz)
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(items);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.LIST,
        `courses/${courseId}/quizzes`
      );
    }
  );
}

export function subscribeCourseSubmissions(
  courseId: string,
  user: User,
  isInstructor: boolean,
  onData: (submissions: QuizSubmission[]) => void,
  isAdminUser = false
): Unsubscribe {
  const adminAccess =
    isAdminUser ||
    (normalizeEmail(user.email || '') === PRIMARY_ADMIN_EMAIL &&
      user.emailVerified);
  const colRef = collection(db, 'courses', courseId, 'submissions');
  const q = adminAccess
    ? query(colRef)
    : isInstructor
      ? query(colRef, where('instructorId', '==', user.uid))
      : query(colRef, where('studentId', '==', user.uid));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as QuizSubmission)
        .sort((a, b) => toMillis(b.submittedAt) - toMillis(a.submittedAt));
      onData(items);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.LIST,
        `courses/${courseId}/submissions`
      );
    }
  );
}

export function subscribeCourseThreads(
  courseId: string,
  onData: (threads: DiscussionThread[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'courses', courseId, 'threads'),
    where('isPublic', '==', true)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as DiscussionThread)
        .sort((a, b) => {
          if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
          return toMillis(b.createdAt) - toMillis(a.createdAt);
        });
      onData(items);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.LIST,
        `courses/${courseId}/threads`
      );
    }
  );
}

export function subscribeThreadReplies(
  courseId: string,
  threadId: string,
  onData: (replies: ThreadReply[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'courses', courseId, 'threads', threadId, 'replies'),
    where('isPublic', '==', true)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as ThreadReply)
        .sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
      onData(items);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.LIST,
        `courses/${courseId}/threads/${threadId}/replies`
      );
    }
  );
}

export function subscribeUserCertificate(
  courseId: string,
  userId: string,
  onData: (cert: Certificate | null) => void
): Unsubscribe {
  const ref = doc(db, 'courses', courseId, 'certificates', userId);
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? (snap.data() as Certificate) : null);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.GET,
        `courses/${courseId}/certificates/${userId}`
      );
    }
  );
}

export function subscribeCourseCertificatesForInstructor(
  courseId: string,
  user: User,
  isInstructor: boolean,
  onData: (certs: Certificate[]) => void,
  isAdminUser = false
): Unsubscribe {
  const adminAccess =
    isAdminUser ||
    (normalizeEmail(user.email || '') === PRIMARY_ADMIN_EMAIL &&
      user.emailVerified);
  const colRef = collection(db, 'courses', courseId, 'certificates');
  const q = adminAccess
    ? query(colRef)
    : isInstructor
      ? query(colRef, where('instructorId', '==', user.uid))
      : query(colRef, where('studentId', '==', user.uid));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as Certificate)
        .sort((a, b) => toMillis(b.issuedAt) - toMillis(a.issuedAt));
      onData(items);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.LIST,
        `courses/${courseId}/certificates`
      );
    }
  );
}

export async function createCourse(
  user: User,
  payload: {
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
    certificateLayout?: CertificateLayoutId;
    certificateBackgroundStyle?: CertificateBackgroundStyle;
    certificateBackgroundUrl?: string;
    certificateAccentColor?: string;
  }
): Promise<string> {
  const courseId = makeSafeId('crs');
  const instructorName = (user.displayName || 'Pengajar').slice(0, 100);
  const safeCoursePrice = Math.max(
    0,
    Math.min(100_000_000, Math.round(payload.coursePrice || 0))
  );
  const safeCertPrice = Math.max(
    0,
    Math.min(100_000_000, Math.round(payload.certificatePrice || 0))
  );
  const isPaid = safeCoursePrice > 0;
  const liveUrl = payload.liveSessionUrl.trim().slice(0, 500);
  const safeCertLayout = payload.certificateLayout || DEFAULT_CERTIFICATE_LAYOUT;
  const safeCertBgStyle =
    payload.certificateBackgroundStyle || DEFAULT_CERTIFICATE_BG_STYLE;
  const safeCertBgUrl = sanitizeCertificateBackgroundUrl(
    payload.certificateBackgroundUrl
  );
  const safeCertAccent = normalizeHexColor(
    payload.certificateAccentColor,
    DEFAULT_CERTIFICATE_ACCENT
  );
  const starterContent =
    'Selamat datang di kelas baru! Pada pertemuan perdana ini kita akan membahas ruang lingkup materi, jadwal kelas sinkron, dan komponen penilaian otomatis.';

  try {
    const courseRef = doc(db, 'courses', courseId);
    await setDoc(courseRef, {
      id: courseId,
      code: payload.code.trim().slice(0, 20),
      title: payload.title.trim().slice(0, 120),
      subtitle: payload.subtitle.trim().slice(0, 200),
      description: payload.description.trim().slice(0, 2000),
      category: payload.category,
      instructorId: user.uid,
      instructorName,
      coverImage: sanitizeCertificateBackgroundUrl(payload.coverImage),
      scheduleText: payload.scheduleText.trim().slice(0, 120),
      liveSessionTitle: payload.liveSessionTitle.trim().slice(0, 150),
      liveSessionUrl: isPaid ? '' : liveUrl,
      liveSessionActive: true,
      visibility: 'private',
      moduleCount: 1,
      quizCount: 0,
      coursePrice: safeCoursePrice,
      certificateEnabled: payload.certificateEnabled,
      certificatePrice: safeCertPrice,
      certificateRequirementMode: payload.certificateRequirementMode,
      certificateRequiredModuleIds: [],
      certificateMinModulePercentage: Math.max(
        1,
        Math.min(100, Math.round(payload.certificateMinModulePercentage || 100))
      ),
      certificateMinQuizScore: Math.max(
        0,
        Math.min(100, Math.round(payload.certificateMinQuizScore || 0))
      ),
      certificateRequireLiveAttendance: payload.certificateRequireLiveAttendance,
      certificateLayout: safeCertLayout,
      certificateBackgroundStyle: safeCertBgStyle,
      certificateBackgroundUrl: safeCertBgUrl,
      certificateAccentColor: safeCertAccent,
      certificateLogoUrl: DEFAULT_CERTIFICATE_LOGO_URL,
      certificateSignatureUrl: DEFAULT_CERTIFICATE_SIGNATURE_URL,
      certificateSignerTitle: DEFAULT_CERTIFICATE_SIGNER_TITLE,
      certificateQrEnabled: DEFAULT_CERTIFICATE_QR_ENABLED,
      approvalStatus: 'pending',
      approvalNote: '',
      approvedByEmail: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const batch = writeBatch(db);
    const modId = makeSafeId('mod');
    const modRef = doc(db, 'courses', courseId, 'modules', modId);
    batch.set(modRef, {
      id: modId,
      courseId,
      instructorId: user.uid,
      orderIndex: 1,
      title: 'Pengenalan & Orientasi Kelas Daring',
      type: 'kelas_live',
      durationMinutes: 45,
      summary:
        'Penjelasan silabus, target capaian belajar, serta tata cara kuis dan forum diskusi.',
      contentMarkdown: isPaid
        ? 'Materi lengkap dikunci di server hingga pembayaran kelas melalui Xendit terverifikasi.'
        : starterContent,
      meetingSchedule: payload.scheduleText.trim().slice(0, 120),
      meetingUrl: isPaid ? '' : liveUrl || 'https://meet.google.com',
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const enrollRef = doc(db, 'courses', courseId, 'enrollments', user.uid);
    batch.set(enrollRef, {
      courseId,
      userId: user.uid,
      instructorId: user.uid,
      studentName: instructorName,
      status: 'active',
      completedModuleIds: [],
      attendedSessions: [],
      enrolledAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    await syncCoursePolicyToServer(
      user,
      {
        id: courseId,
        code: payload.code.trim().slice(0, 20),
        title: payload.title.trim().slice(0, 120),
        coursePrice: safeCoursePrice,
        certificateEnabled: payload.certificateEnabled,
        certificatePrice: safeCertPrice,
        certificateRequirementMode: payload.certificateRequirementMode,
        certificateRequiredModuleIds: [],
        certificateMinModulePercentage: Math.max(
          1,
          Math.min(100, Math.round(payload.certificateMinModulePercentage || 100))
        ),
        certificateMinQuizScore: Math.max(
          0,
          Math.min(100, Math.round(payload.certificateMinQuizScore || 0))
        ),
        certificateRequireLiveAttendance: payload.certificateRequireLiveAttendance,
        liveSessionUrl: liveUrl,
      },
      [
        {
          id: modId,
          contentMarkdown: starterContent,
          meetingUrl: liveUrl || 'https://meet.google.com',
        },
      ]
    );

    return courseId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `courses/${courseId}`);
  }
}

export async function updateCoursePolicySettings(
  user: User,
  course: Course,
  modules: CourseModule[],
  patch: {
    coursePrice: number;
    certificateEnabled: boolean;
    certificatePrice: number;
    certificateRequirementMode: CertificateRequirementMode;
    certificateRequiredModuleIds: string[];
    certificateMinModulePercentage: number;
    certificateMinQuizScore: number;
    certificateRequireLiveAttendance: boolean;
    certificateLayout: CertificateLayoutId;
    certificateBackgroundStyle: CertificateBackgroundStyle;
    certificateBackgroundUrl: string;
    certificateAccentColor: string;
    certificateLogoUrl?: string;
    certificateSignatureUrl?: string;
    certificateSignerTitle?: string;
    certificateQrEnabled?: boolean;
  }
): Promise<void> {
  const safeCoursePrice = Math.max(
    0,
    Math.min(100_000_000, Math.round(patch.coursePrice || 0))
  );
  const safeCertPrice = Math.max(
    0,
    Math.min(100_000_000, Math.round(patch.certificatePrice || 0))
  );
  const safeMinPct = Math.max(
    1,
    Math.min(100, Math.round(patch.certificateMinModulePercentage || 100))
  );
  const safeMinQuiz = Math.max(
    0,
    Math.min(100, Math.round(patch.certificateMinQuizScore || 0))
  );
  const safeRequiredIds = patch.certificateRequiredModuleIds.slice(0, 100);
  const safeBgUrl = sanitizeCertificateBackgroundUrl(patch.certificateBackgroundUrl);
  const safeAccent = normalizeHexColor(
    patch.certificateAccentColor,
    DEFAULT_CERTIFICATE_ACCENT
  );
  const safeLogoUrl = sanitizeCertificateBackgroundUrl(
    patch.certificateLogoUrl ?? course.certificateLogoUrl ?? ''
  );
  const safeSignatureUrl = sanitizeCertificateBackgroundUrl(
    patch.certificateSignatureUrl ?? course.certificateSignatureUrl ?? ''
  );
  const safeSignerTitle = (
    patch.certificateSignerTitle ??
    course.certificateSignerTitle ??
    DEFAULT_CERTIFICATE_SIGNER_TITLE
  )
    .trim()
    .slice(0, 100);
  const safeQrEnabled =
    typeof patch.certificateQrEnabled === 'boolean'
      ? patch.certificateQrEnabled
      : course.certificateQrEnabled ?? DEFAULT_CERTIFICATE_QR_ENABLED;

  try {
    await updateDoc(doc(db, 'courses', course.id), {
      code: course.code,
      title: course.title,
      subtitle: course.subtitle,
      description: course.description,
      category: course.category,
      instructorName: course.instructorName,
      coverImage: course.coverImage,
      scheduleText: course.scheduleText,
      liveSessionTitle: course.liveSessionTitle,
      liveSessionUrl: safeCoursePrice > 0 ? '' : course.liveSessionUrl,
      liveSessionActive: course.liveSessionActive,
      moduleCount: course.moduleCount,
      quizCount: course.quizCount,
      coursePrice: safeCoursePrice,
      certificateEnabled: patch.certificateEnabled,
      certificatePrice: safeCertPrice,
      certificateRequirementMode: patch.certificateRequirementMode,
      certificateRequiredModuleIds: safeRequiredIds,
      certificateMinModulePercentage: safeMinPct,
      certificateMinQuizScore: safeMinQuiz,
      certificateRequireLiveAttendance: patch.certificateRequireLiveAttendance,
      certificateLayout: patch.certificateLayout,
      certificateBackgroundStyle: patch.certificateBackgroundStyle,
      certificateBackgroundUrl: safeBgUrl,
      certificateAccentColor: safeAccent,
      certificateLogoUrl: safeLogoUrl,
      certificateSignatureUrl: safeSignatureUrl,
      certificateSignerTitle: safeSignerTitle,
      certificateQrEnabled: safeQrEnabled,
      updatedAt: serverTimestamp(),
    });

    await syncCoursePolicyToServer(
      user,
      {
        id: course.id,
        code: course.code,
        title: course.title,
        coursePrice: safeCoursePrice,
        certificateEnabled: patch.certificateEnabled,
        certificatePrice: safeCertPrice,
        certificateRequirementMode: patch.certificateRequirementMode,
        certificateRequiredModuleIds: safeRequiredIds,
        certificateMinModulePercentage: safeMinPct,
        certificateMinQuizScore: safeMinQuiz,
        certificateRequireLiveAttendance: patch.certificateRequireLiveAttendance,
        liveSessionUrl: course.liveSessionUrl,
      },
      modules.map((m) => ({
        id: m.id,
        contentMarkdown: m.contentMarkdown,
        meetingUrl: m.meetingUrl,
      }))
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `courses/${course.id}`);
  }
}

export async function updateCoursePriceSetting(
  user: User,
  course: Course,
  modules: CourseModule[],
  coursePrice: number
): Promise<void> {
  await updateCoursePolicySettings(user, course, modules, {
    coursePrice,
    certificateEnabled: course.certificateEnabled,
    certificatePrice: course.certificatePrice,
    certificateRequirementMode: course.certificateRequirementMode,
    certificateRequiredModuleIds: course.certificateRequiredModuleIds,
    certificateMinModulePercentage: course.certificateMinModulePercentage,
    certificateMinQuizScore: course.certificateMinQuizScore,
    certificateRequireLiveAttendance: course.certificateRequireLiveAttendance,
    certificateLayout: course.certificateLayout,
    certificateBackgroundStyle: course.certificateBackgroundStyle,
    certificateBackgroundUrl: course.certificateBackgroundUrl,
    certificateAccentColor: course.certificateAccentColor,
    certificateLogoUrl: course.certificateLogoUrl,
    certificateSignatureUrl: course.certificateSignatureUrl,
    certificateSignerTitle: course.certificateSignerTitle,
    certificateQrEnabled: course.certificateQrEnabled,
  });
}

export async function updateCourseCoverSetting(
  courseId: string,
  coverImage: string
): Promise<string> {
  const safeCover = sanitizeCertificateBackgroundUrl(coverImage);
  if (coverImage.trim() && !safeCover) {
    throw new Error(
      'URL sampul kelas tidak valid. Gunakan link HTTPS (mis. Google Drive) atau preset bawaan.'
    );
  }
  try {
    await updateDoc(doc(db, 'courses', courseId), {
      coverImage: safeCover,
      updatedAt: serverTimestamp(),
    });
    return safeCover;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `courses/${courseId}`);
  }
}

export async function saveIssuedCertificateToFirestore(
  cert: IssuedCertificateResponse,
  authoritativeInstructorId?: string
): Promise<void> {
  const safeCourseCode =
    cert.courseCode.trim().slice(0, 20).length >= 2
      ? cert.courseCode.trim().slice(0, 20)
      : 'KLS';
  const safeCourseTitle =
    cert.courseTitle.trim().slice(0, 120).length >= 3
      ? cert.courseTitle.trim().slice(0, 120)
      : 'Kelas Daring';
  const safeInstructorName =
    cert.instructorName.trim().slice(0, 100) || 'Pengajar Kelas';
  const safeStudentName = cert.studentName.trim().slice(0, 100) || 'Peserta';
  const safeSummary =
    cert.completionSummary.trim().slice(0, 240).length >= 3
      ? cert.completionSummary.trim().slice(0, 240)
      : 'Telah memenuhi seluruh prasyarat penyelesaian modul kelas daring.';
  const safeInstructorId =
    authoritativeInstructorId?.trim() || cert.instructorId;

  const docPayload = {
    id: cert.studentId,
    serialCode: cert.serialCode,
    courseId: cert.courseId,
    courseCode: safeCourseCode,
    courseTitle: safeCourseTitle,
    instructorId: safeInstructorId,
    instructorName: safeInstructorName,
    studentId: cert.studentId,
    studentName: safeStudentName,
    completionSummary: safeSummary,
    verificationSignature: cert.verificationSignature,
    issuedAt: serverTimestamp(),
  };

  const certRef = doc(db, 'courses', cert.courseId, 'certificates', cert.studentId);
  const registryRef = doc(db, 'certificateRegistry', cert.serialCode);

  let certExists = false;
  let registryExists = false;
  let registryOwnedByCurrent = false;

  try {
    const certSnap = await getDoc(certRef);
    certExists = certSnap.exists();
  } catch {
    certExists = false;
  }

  try {
    const registrySnap = await getDoc(registryRef);
    registryExists = registrySnap.exists();
    if (registryExists) {
      const regData = registrySnap.data();
      registryOwnedByCurrent =
        regData?.studentId === cert.studentId &&
        regData?.courseId === cert.courseId;
    }
  } catch {
    registryExists = false;
  }

  if (certExists && registryExists) {
    return;
  }

  if (registryExists && !registryOwnedByCurrent) {
    throw new Error('SERIAL_ALREADY_EXISTS');
  }

  try {
    if (!certExists && !registryExists) {
      const batch = writeBatch(db);
      batch.set(certRef, docPayload);
      batch.set(registryRef, {
        ...docPayload,
        id: cert.serialCode,
      });
      await batch.commit();
    } else if (!certExists) {
      await setDoc(certRef, docPayload);
    } else if (!registryExists) {
      await setDoc(registryRef, {
        ...docPayload,
        id: cert.serialCode,
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      certExists
        ? `certificateRegistry/${cert.serialCode}`
        : `courses/${cert.courseId}/certificates/${cert.studentId}`
    );
  }
}

export async function toggleCourseLiveStatus(
  courseId: string,
  liveSessionActive: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'courses', courseId), {
      liveSessionActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `courses/${courseId}`);
  }
}

export async function enrollInCourse(course: Course, user: User): Promise<void> {
  const path = `courses/${course.id}/enrollments/${user.uid}`;
  try {
    await setDoc(doc(db, 'courses', course.id, 'enrollments', user.uid), {
      courseId: course.id,
      userId: user.uid,
      instructorId: course.instructorId,
      studentName: (user.displayName || 'Peserta').slice(0, 100),
      status: 'active',
      completedModuleIds: [],
      attendedSessions: [],
      enrolledAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleModuleCompletion(
  courseId: string,
  userId: string,
  moduleId: string,
  currentCompleted: string[],
  totalModules: number
): Promise<void> {
  const next = currentCompleted.includes(moduleId)
    ? currentCompleted.filter((id) => id !== moduleId)
    : [...currentCompleted, moduleId].slice(0, 100);
  const status =
    totalModules > 0 && next.length >= totalModules ? 'completed' : 'active';

  try {
    await updateDoc(doc(db, 'courses', courseId, 'enrollments', userId), {
      completedModuleIds: next,
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `courses/${courseId}/enrollments/${userId}`
    );
  }
}

export async function checkInLiveSession(
  courseId: string,
  userId: string,
  sessionKey: string,
  currentAttended: string[]
): Promise<void> {
  if (currentAttended.includes(sessionKey)) return;
  const next = [...currentAttended, sessionKey].slice(0, 100);

  try {
    await updateDoc(doc(db, 'courses', courseId, 'enrollments', userId), {
      attendedSessions: next,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `courses/${courseId}/enrollments/${userId}`
    );
  }
}

export async function createCourseModule(
  course: Course,
  user: User,
  payload: {
    orderIndex: number;
    title: string;
    type: ModuleType;
    durationMinutes: number;
    summary: string;
    contentMarkdown: string;
    meetingSchedule: string;
    meetingUrl: string;
  }
): Promise<void> {
  const moduleId = makeSafeId('mod');
  const isPaid = course.coursePrice > 0;
  const fullContent = payload.contentMarkdown.trim().slice(0, 8000);
  const fullMeetingUrl = payload.meetingUrl.trim().slice(0, 500);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'courses', course.id, 'modules', moduleId), {
      id: moduleId,
      courseId: course.id,
      instructorId: user.uid,
      orderIndex: Math.max(1, Math.min(100, Math.round(payload.orderIndex))),
      title: payload.title.trim().slice(0, 140),
      type: payload.type,
      durationMinutes: Math.max(1, Math.min(300, Math.round(payload.durationMinutes))),
      summary: payload.summary.trim().slice(0, 500),
      contentMarkdown: isPaid
        ? 'Materi lengkap dikunci di server hingga pembayaran kelas melalui Xendit terverifikasi.'
        : fullContent,
      meetingSchedule: payload.meetingSchedule.trim().slice(0, 120),
      meetingUrl: isPaid ? '' : fullMeetingUrl,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'courses', course.id), {
      moduleCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    await syncCoursePolicyToServer(user, course, [
      {
        id: moduleId,
        contentMarkdown: fullContent,
        meetingUrl: fullMeetingUrl,
      },
    ]);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `courses/${course.id}/modules/${moduleId}`
    );
  }
}

export async function createQuiz(
  course: Course,
  user: User,
  payload: {
    title: string;
    description: string;
    passingScore: number;
    durationMinutes: number;
    questions: QuizQuestion[];
  }
): Promise<void> {
  const quizId = makeSafeId('quiz');
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'courses', course.id, 'quizzes', quizId), {
      id: quizId,
      courseId: course.id,
      instructorId: user.uid,
      title: payload.title.trim().slice(0, 140),
      description: payload.description.trim().slice(0, 1000),
      passingScore: Math.max(0, Math.min(100, Math.round(payload.passingScore))),
      durationMinutes: Math.max(1, Math.min(180, Math.round(payload.durationMinutes))),
      isPublic: true,
      questions: payload.questions.slice(0, 30),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'courses', course.id), {
      quizCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `courses/${course.id}/quizzes/${quizId}`
    );
  }
}

export async function submitAutoGradedQuiz(
  course: Course,
  quiz: Quiz,
  user: User,
  result: AutoGradeResult
): Promise<QuizSubmission> {
  const submissionId = makeSafeId('sub');
  const payload = {
    id: submissionId,
    courseId: course.id,
    quizId: quiz.id,
    quizTitle: quiz.title.slice(0, 140),
    instructorId: course.instructorId,
    studentId: user.uid,
    studentName: (user.displayName || 'Peserta').slice(0, 100),
    score: result.score,
    earnedPoints: result.earnedPoints,
    maxPoints: result.maxPoints,
    passed: result.passed,
    status: 'graded' as const,
    answers: result.answers.slice(0, 30),
    submittedAt: serverTimestamp(),
  };

  try {
    await setDoc(
      doc(db, 'courses', course.id, 'submissions', submissionId),
      payload
    );
    return payload as unknown as QuizSubmission;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `courses/${course.id}/submissions/${submissionId}`
    );
  }
}

export async function createDiscussionThread(
  course: Course,
  user: User,
  payload: {
    title: string;
    body: string;
    category: ThreadCategory;
    moduleTitle: string;
    isPinned?: boolean;
  },
  isAdminOrInstructor = false
): Promise<string> {
  const threadId = makeSafeId('thr');
  const canPin =
    isAdminOrInstructor ||
    course.instructorId === user.uid ||
    (normalizeEmail(user.email || '') === PRIMARY_ADMIN_EMAIL &&
      user.emailVerified);
  try {
    await setDoc(doc(db, 'courses', course.id, 'threads', threadId), {
      id: threadId,
      courseId: course.id,
      instructorId: course.instructorId,
      authorId: user.uid,
      authorName: (user.displayName || 'Peserta').slice(0, 100),
      title: payload.title.trim().slice(0, 160),
      body: payload.body.trim().slice(0, 5000),
      category: payload.category,
      moduleTitle: payload.moduleTitle.trim().slice(0, 140),
      isPinned: canPin ? Boolean(payload.isPinned) : false,
      isResolved: false,
      isPublic: true,
      replyCount: 0,
      upvoterIds: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return threadId;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `courses/${course.id}/threads/${threadId}`
    );
  }
}

export async function toggleThreadUpvote(
  courseId: string,
  thread: DiscussionThread,
  userId: string
): Promise<void> {
  const next = thread.upvoterIds.includes(userId)
    ? thread.upvoterIds.filter((id) => id !== userId)
    : [...thread.upvoterIds, userId].slice(0, 200);

  try {
    await updateDoc(doc(db, 'courses', courseId, 'threads', thread.id), {
      upvoterIds: next,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `courses/${courseId}/threads/${thread.id}`
    );
  }
}

export async function toggleThreadResolved(
  courseId: string,
  threadId: string,
  isResolved: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'courses', courseId, 'threads', threadId), {
      isResolved,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `courses/${courseId}/threads/${threadId}`
    );
  }
}

export async function toggleThreadPinned(
  courseId: string,
  threadId: string,
  isPinned: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'courses', courseId, 'threads', threadId), {
      isPinned,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `courses/${courseId}/threads/${threadId}`
    );
  }
}

export async function createThreadReply(
  course: Course,
  thread: DiscussionThread,
  user: User,
  body: string
): Promise<void> {
  const replyId = makeSafeId('rep');
  const isInstructor = course.instructorId === user.uid;

  try {
    const batch = writeBatch(db);
    const replyRef = doc(
      db,
      'courses',
      course.id,
      'threads',
      thread.id,
      'replies',
      replyId
    );
    const threadRef = doc(db, 'courses', course.id, 'threads', thread.id);

    batch.set(replyRef, {
      id: replyId,
      courseId: course.id,
      threadId: thread.id,
      instructorId: course.instructorId,
      authorId: user.uid,
      authorName: (user.displayName || 'Peserta').slice(0, 100),
      authorRoleLabel: isInstructor ? 'Pengajar' : 'Peserta',
      body: body.trim().slice(0, 4000),
      isAcceptedAnswer: false,
      isPublic: true,
      upvoterIds: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(threadRef, {
      replyCount: increment(1),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `courses/${course.id}/threads/${thread.id}/replies/${replyId}`
    );
  }
}

export async function toggleReplyUpvote(
  courseId: string,
  threadId: string,
  reply: ThreadReply,
  userId: string
): Promise<void> {
  const next = reply.upvoterIds.includes(userId)
    ? reply.upvoterIds.filter((id) => id !== userId)
    : [...reply.upvoterIds, userId].slice(0, 200);

  try {
    await updateDoc(
      doc(db, 'courses', courseId, 'threads', threadId, 'replies', reply.id),
      {
        upvoterIds: next,
        updatedAt: serverTimestamp(),
      }
    );
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `courses/${courseId}/threads/${threadId}/replies/${reply.id}`
    );
  }
}

export async function markAcceptedReply(
  courseId: string,
  threadId: string,
  replyId: string,
  isAcceptedAnswer: boolean
): Promise<void> {
  try {
    await updateDoc(
      doc(db, 'courses', courseId, 'threads', threadId, 'replies', replyId),
      {
        isAcceptedAnswer,
        updatedAt: serverTimestamp(),
      }
    );
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `courses/${courseId}/threads/${threadId}/replies/${replyId}`
    );
  }
}

export async function deleteThread(
  courseId: string,
  threadId: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'courses', courseId, 'threads', threadId));
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `courses/${courseId}/threads/${threadId}`
    );
  }
}

export function subscribeCourseAssignments(
  courseId: string,
  onData: (assignments: Assignment[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'courses', courseId, 'assignments'),
    where('isPublic', '==', true)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as Assignment)
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(items);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.LIST,
        `courses/${courseId}/assignments`
      );
    }
  );
}

export function subscribeCourseAssignmentSubmissions(
  courseId: string,
  user: User,
  isInstructor: boolean,
  onData: (submissions: AssignmentSubmission[]) => void,
  isAdminUser = false
): Unsubscribe {
  const adminAccess =
    isAdminUser ||
    (normalizeEmail(user.email || '') === PRIMARY_ADMIN_EMAIL &&
      user.emailVerified);
  const colRef = collection(db, 'courses', courseId, 'assignmentSubmissions');
  const q = adminAccess
    ? query(colRef)
    : isInstructor
      ? query(colRef, where('instructorId', '==', user.uid))
      : query(colRef, where('studentId', '==', user.uid));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as AssignmentSubmission)
        .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
      onData(items);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.LIST,
        `courses/${courseId}/assignmentSubmissions`
      );
    }
  );
}

export async function createAssignment(
  course: Course,
  user: User,
  payload: {
    title: string;
    description: string;
    dueDateText: string;
    maxScore: number;
    allowedFormatsHint: string;
  }
): Promise<string> {
  const assignmentId = makeSafeId('asg');
  try {
    await setDoc(doc(db, 'courses', course.id, 'assignments', assignmentId), {
      id: assignmentId,
      courseId: course.id,
      instructorId: user.uid,
      title: payload.title.trim().slice(0, 140),
      description: payload.description.trim().slice(0, 3000),
      dueDateText: payload.dueDateText.trim().slice(0, 100),
      maxScore: Math.max(1, Math.min(100, Math.round(payload.maxScore || 100))),
      allowedFormatsHint: payload.allowedFormatsHint.trim().slice(0, 140),
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return assignmentId;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `courses/${course.id}/assignments/${assignmentId}`
    );
  }
}

export async function submitDriveAssignment(
  course: Course,
  assignment: Assignment,
  user: User,
  payload: {
    driveFileId: string;
    driveFileName: string;
    driveMimeType: string;
    driveFileSize: number;
    driveViewUrl: string;
    driveDownloadUrl: string;
    studentNote: string;
    isUpdate?: boolean;
  }
): Promise<void> {
  const submissionId = `${assignment.id}_${user.uid}`;
  const path = `courses/${course.id}/assignmentSubmissions/${submissionId}`;
  const ref = doc(db, 'courses', course.id, 'assignmentSubmissions', submissionId);

  try {
    if (payload.isUpdate) {
      await updateDoc(ref, {
        driveFileId: payload.driveFileId.slice(0, 128),
        driveFileName: payload.driveFileName.slice(0, 255),
        driveMimeType: payload.driveMimeType.slice(0, 150),
        driveFileSize: Math.max(0, Math.round(payload.driveFileSize)),
        driveViewUrl: payload.driveViewUrl.slice(0, 500),
        driveDownloadUrl: payload.driveDownloadUrl.slice(0, 500),
        sharedPublicly: true,
        studentNote: payload.studentNote.trim().slice(0, 1000),
        status: 'submitted',
        score: 0,
        feedback: '',
        submittedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: submissionId,
        courseId: course.id,
        assignmentId: assignment.id,
        assignmentTitle: assignment.title.slice(0, 140),
        instructorId: course.instructorId,
        studentId: user.uid,
        studentName: (user.displayName || 'Peserta').slice(0, 100),
        driveFileId: payload.driveFileId.slice(0, 128),
        driveFileName: payload.driveFileName.slice(0, 255),
        driveMimeType: payload.driveMimeType.slice(0, 150),
        driveFileSize: Math.max(0, Math.round(payload.driveFileSize)),
        driveViewUrl: payload.driveViewUrl.slice(0, 500),
        driveDownloadUrl: payload.driveDownloadUrl.slice(0, 500),
        sharedPublicly: true,
        studentNote: payload.studentNote.trim().slice(0, 1000),
        status: 'submitted',
        score: 0,
        feedback: '',
        submittedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      payload.isUpdate ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

export async function gradeAssignmentSubmission(
  courseId: string,
  submissionId: string,
  score: number,
  feedback: string
): Promise<void> {
  const path = `courses/${courseId}/assignmentSubmissions/${submissionId}`;
  try {
    await updateDoc(
      doc(db, 'courses', courseId, 'assignmentSubmissions', submissionId),
      {
        score: Math.max(0, Math.min(100, Math.round(score))),
        feedback: feedback.trim().slice(0, 2000),
        status: 'graded',
        updatedAt: serverTimestamp(),
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAssignmentSubmission(
  courseId: string,
  submissionId: string
): Promise<void> {
  const path = `courses/${courseId}/assignmentSubmissions/${submissionId}`;
  try {
    await deleteDoc(
      doc(db, 'courses', courseId, 'assignmentSubmissions', submissionId)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

