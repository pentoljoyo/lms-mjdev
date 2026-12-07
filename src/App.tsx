/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { AlertCircle, BookOpen, HardDrive, KeyRound, Search, X } from 'lucide-react';
import {
  auth,
  captureGoogleCredentialToken,
  clearCachedDriveAccessToken,
  connectGoogleDriveAccount,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  subscribeDriveConnection,
} from './firebase';
import {
  Assignment,
  AssignmentSubmission,
  Certificate,
  Course,
  CourseModule,
  DiscussionThread,
  Enrollment,
  PaymentRecordClient,
  Quiz,
  QuizSubmission,
  UserProfile,
} from './types/lms';
import {
  createCourse,
  DEFAULT_APP_NAME,
  enrollInCourse,
  saveIssuedCertificateToFirestore,
  subscribeAllCoursesForAdmin,
  subscribeAppSettings,
  subscribeCourseAssignments,
  subscribeCourseAssignmentSubmissions,
  subscribeCourseCertificatesForInstructor,
  subscribeCourseEnrollmentsForInstructor,
  subscribeCourseModules,
  subscribeCourseQuizzes,
  subscribeCourseSubmissions,
  subscribeCourseThreads,
  subscribeCurrentUserAdminAccess,
  subscribeInstructorCourses,
  subscribePublicCourses,
  subscribeUserCertificate,
  subscribeUserProfile,
  syncUserProfile,
} from './services/lmsService';
import {
  fetchCoursePaymentStatus,
  fetchUnlockedCourseContent,
  requestCertificateIssuance,
  syncCoursePolicyToServer,
  UnlockedCourseContentResponse,
  verifyXenditPayment,
} from './services/paymentApi';
import { evaluateCertificateEligibility } from './utils/certificateEligibility';
import { seedSampleCatalog } from './data/seedCatalog';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ActiveTab, TopBar } from './components/TopBar';
import { LandingCatalogView } from './components/LandingCatalogView';
import { CourseWorkspaceHeader } from './components/CourseWorkspaceHeader';
import { OnlineClassroomView } from './components/OnlineClassroomView';
import { AssessmentView } from './components/AssessmentView';
import { DiscussionForumView } from './components/DiscussionForumView';
import { CertificateView } from './components/CertificateView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { CourseModal } from './components/CourseModal';
import {
  AccountModalSection,
  AccountProfileAdminModal,
} from './components/AccountProfileAdminModal';

function LmsWorkspace() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  const [activeTab, setActiveTab] = useState<ActiveTab>('beranda');
  const [publicCourses, setPublicCourses] = useState<Course[]>([]);
  const [instructorCourses, setInstructorCourses] = useState<Course[]>([]);
  const [adminCourses, setAdminCourses] = useState<Course[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [coursesLoading, setCoursesLoading] = useState(true);
  const [activeCourseId, setActiveCourseId] = useState<string>('');
  const [previewedCourseId, setPreviewedCourseId] = useState<string>('');
  const [instructorMode, setInstructorMode] = useState(false);

  // Unified Google Drive popup prompt state (login / open classroom)
  const [showDriveConnectModal, setShowDriveConnectModal] = useState(false);
  const [driveConnectDismissed, setDriveConnectDismissed] = useState(false);
  const [connectingDriveModal, setConnectingDriveModal] = useState(false);
  const [driveModalError, setDriveModalError] = useState('');

  // Quick join-by-code state for empty classroom state
  const [emptyJoinCode, setEmptyJoinCode] = useState('');
  const [emptyJoinLoading, setEmptyJoinLoading] = useState(false);
  const [emptyJoinError, setEmptyJoinError] = useState('');

  const [enrollmentsByCourse, setEnrollmentsByCourse] = useState<Record<string, Enrollment>>({});
  const [allCourseEnrollments, setAllCourseEnrollments] = useState<Enrollment[]>([]);
  const [modules, setModules] = useState<CourseModule[]>([]);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [submissions, setSubmissions] = useState<QuizSubmission[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [assignmentSubmissions, setAssignmentSubmissions] = useState<AssignmentSubmission[]>([]);
  const [threads, setThreads] = useState<DiscussionThread[]>([]);
  const [driveConnected, setDriveConnected] = useState(false);

  const [userCertificate, setUserCertificate] = useState<Certificate | null>(null);
  const [allCourseCertificates, setAllCourseCertificates] = useState<Certificate[]>([]);

  const [coursePaid, setCoursePaid] = useState(false);
  const [certificatePaid, setCertificatePaid] = useState(false);
  const [payments, setPayments] = useState<PaymentRecordClient[]>([]);
  const [xenditConfigured, setXenditConfigured] = useState(false);
  const [unlockedContent, setUnlockedContent] =
    useState<UnlockedCourseContentResponse | null>(null);

  const [seeding, setSeeding] = useState(false);
  const [enrollingActive, setEnrollingActive] = useState(false);
  const [showCreateCourse, setShowCreateCourse] = useState(false);

  const [appName, setAppName] = useState<string>(DEFAULT_APP_NAME);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountModalSection, setAccountModalSection] =
    useState<AccountModalSection>('profile');

  const autoSeedTriggeredRef = useRef(false);
  const authRedirectHandledRef = useRef(false);
  const paymentRedirectHandledRef = useRef(false);
  const verifyCertHandledRef = useRef(false);
  const sharedCourseHandledRef = useRef(false);
  const driveLoginPromptShownRef = useRef(false);
  const [initialVerifySerial] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('verify_cert')?.trim() || '';
  });
  const [initialSharedParams] = useState<{ courseId: string; joinCode: string }>(() => {
    if (typeof window === 'undefined') return { courseId: '', joinCode: '' };
    const p = new URLSearchParams(window.location.search);
    if (p.has('payment') || p.has('external_id') || p.has('verify_cert')) {
      return { courseId: '', joinCode: '' };
    }
    return {
      courseId: p.get('course_id')?.trim() || '',
      joinCode: p.get('join_code')?.trim() || '',
    };
  });
  const syncedPolicyKeyRef = useRef('');
  const autoIssuedCertKeyRef = useRef('');
  const autoEnrolledPaidRef = useRef('');

  // 0. Global App Settings Listener & Dynamic Document Title Sync
  useEffect(() => {
    const unsubAppSettings = subscribeAppSettings(setAppName);
    return () => unsubAppSettings();
  }, []);

  useEffect(() => {
    const pageTitle = `${appName} — Platform Pembelajaran Daring`;
    document.title = pageTitle;
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) {
      ogTitle.setAttribute('content', pageTitle);
    }
  }, [appName]);

  useEffect(() => {
    if (authRedirectHandledRef.current) return;
    authRedirectHandledRef.current = true;
    getRedirectResult(auth)
      .then((result) => {
        if (result) {
          captureGoogleCredentialToken(result);
        }
      })
      .catch((err) => {
        console.error('Redirect sign-in error:', err);
      });
  }, []);

  // 1. Auth State & In-Memory Drive Connection Listeners
  useEffect(() => {
    const unsubDrive = subscribeDriveConnection(setDriveConnected);
    const unsubAuth = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        try {
          await syncUserProfile(nextUser);
        } catch (err) {
          console.error('Gagal menyinkronkan profil pengguna:', err);
        }
      } else {
        clearCachedDriveAccessToken();
        driveLoginPromptShownRef.current = false;
        setDriveConnectDismissed(false);
        setShowDriveConnectModal(false);
        setPreviewedCourseId('');
        setActiveCourseId('');
        setIsAdmin(false);
        setUserProfile(null);
        setPublicCourses([]);
        setInstructorCourses([]);
        setAdminCourses([]);
        setEnrollmentsByCourse({});
        setModules([]);
        setQuizzes([]);
        setSubmissions([]);
        setAssignments([]);
        setAssignmentSubmissions([]);
        setThreads([]);
        setUserCertificate(null);
        setAllCourseCertificates([]);
        setCoursePaid(false);
        setCertificatePaid(false);
        setPayments([]);
        setUnlockedContent(null);
        setCoursesLoading(false);
      }
    });
    return () => {
      unsubDrive();
      unsubAuth();
    };
  }, []);

  // 1b. Live User Profile & Email-Allowlisted Admin Access Listeners
  useEffect(() => {
    if (!user) {
      setUserProfile(null);
      setIsAdmin(false);
      return;
    }
    const unsubProfile = subscribeUserProfile(user.uid, setUserProfile);
    const unsubAdmin = subscribeCurrentUserAdminAccess(user, setIsAdmin);
    return () => {
      unsubProfile();
      unsubAdmin();
    };
  }, [user]);

  useEffect(() => {
    if (!isAdmin && activeTab === 'admin') {
      setActiveTab('beranda');
    }
  }, [isAdmin, activeTab]);

  // 2. Public & Instructor Courses Listeners (only when authenticated)
  useEffect(() => {
    if (!authReady || !user) return;
    setCoursesLoading(true);
    const unsubPublic = subscribePublicCourses((items) => {
      setPublicCourses(items);
      setCoursesLoading(false);
    });
    const unsubInstructor = subscribeInstructorCourses(user.uid, setInstructorCourses);
    return () => {
      unsubPublic();
      unsubInstructor();
    };
  }, [authReady, user]);

  // 2b. Admin All-Courses Listener + Admin Auto-Seed when catalog is empty
  useEffect(() => {
    if (!user || !isAdmin) {
      setAdminCourses([]);
      return;
    }
    const unsubAdminCourses = subscribeAllCoursesForAdmin((items) => {
      setAdminCourses(items);
      if (items.length === 0 && !autoSeedTriggeredRef.current) {
        autoSeedTriggeredRef.current = true;
        setSeeding(true);
        void seedSampleCatalog(user).finally(() => setSeeding(false));
      }
    });
    return () => unsubAdminCourses();
  }, [user, isAdmin]);

  // Merge public approved courses + user's own pending/rejected courses for catalog
  const courses = useMemo(() => {
    const map = new Map<string, Course>();
    for (const c of publicCourses) map.set(c.id, c);
    for (const c of instructorCourses) map.set(c.id, c);
    return Array.from(map.values()).sort(
      (a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
    );
  }, [publicCourses, instructorCourses]);

  // Workspace courses include all courses for Admin preview/inspection
  const workspaceCourses = useMemo(() => {
    if (!isAdmin) return courses;
    const map = new Map<string, Course>();
    for (const c of courses) map.set(c.id, c);
    for (const c of adminCourses) map.set(c.id, c);
    return Array.from(map.values()).sort(
      (a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
    );
  }, [isAdmin, courses, adminCourses]);

  const pendingApprovalCount = useMemo(
    () => (isAdmin ? adminCourses.filter((c) => c.approvalStatus === 'pending').length : 0),
    [isAdmin, adminCourses]
  );

  const enrolledCourseIds = useMemo(
    () => new Set(Object.keys(enrollmentsByCourse)),
    [enrollmentsByCourse]
  );

  // Registered (enrolled or taught) courses only for the "Kelas" list
  const registeredCourses = useMemo(() => {
    if (!user) return [];
    return workspaceCourses.filter(
      (c) => enrolledCourseIds.has(c.id) || c.instructorId === user.uid
    );
  }, [workspaceCourses, enrolledCourseIds, user]);

  // Workspace selector shows registered courses only (+ explicit previewed course if opened by link/search/admin)
  const classSelectorCourses = useMemo(() => {
    if (!previewedCourseId) return registeredCourses;
    if (registeredCourses.some((c) => c.id === previewedCourseId)) {
      return registeredCourses;
    }
    const previewCourse = workspaceCourses.find((c) => c.id === previewedCourseId);
    return previewCourse ? [previewCourse, ...registeredCourses] : registeredCourses;
  }, [registeredCourses, previewedCourseId, workspaceCourses]);

  // Keep activeCourseId strictly scoped to registered courses or explicit previewed course
  useEffect(() => {
    const validCourses = classSelectorCourses;
    if (validCourses.length === 0) {
      if (activeCourseId) setActiveCourseId('');
      return;
    }
    if (!validCourses.some((c) => c.id === activeCourseId)) {
      setActiveCourseId(validCourses[0].id);
    }
  }, [classSelectorCourses, activeCourseId]);

  // Show Google Drive connection popup on first login (if not connected yet) or when entering classroom tabs
  useEffect(() => {
    if (!authReady || !user) return;
    if (driveConnected) {
      setShowDriveConnectModal(false);
      setDriveModalError('');
      return;
    }
    if (driveConnectDismissed) return;

    const isWorkspaceTab =
      activeTab === 'kelas' ||
      activeTab === 'penilaian' ||
      activeTab === 'sertifikat';

    if (!driveLoginPromptShownRef.current) {
      driveLoginPromptShownRef.current = true;
      setShowDriveConnectModal(true);
      return;
    }

    if (isWorkspaceTab) {
      setShowDriveConnectModal(true);
    }
  }, [authReady, user, driveConnected, driveConnectDismissed, activeTab]);

  // 3. Per-course user enrollment listeners for catalog status
  useEffect(() => {
    if (!user || courses.length === 0) return;
    const unsubs = courses.map((c) =>
      onSnapshot(
        doc(db, 'courses', c.id, 'enrollments', user.uid),
        (snap) => {
          setEnrollmentsByCourse((prev) => {
            const copy = { ...prev };
            if (snap.exists()) {
              copy[c.id] = snap.data() as Enrollment;
            } else {
              delete copy[c.id];
            }
            return copy;
          });
        },
        (error) => {
          handleFirestoreError(
            error,
            OperationType.GET,
            `courses/${c.id}/enrollments/${user.uid}`
          );
        }
      )
    );
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [user, courses]);

  const activeCourse = useMemo(
    () =>
      classSelectorCourses.find((c) => c.id === activeCourseId) ||
      classSelectorCourses[0] ||
      null,
    [classSelectorCourses, activeCourseId]
  );

  const effectiveDisplayName = useMemo(
    () =>
      userProfile?.displayName ||
      user?.displayName ||
      user?.email?.split('@')[0] ||
      'Peserta',
    [userProfile, user]
  );

  const isInstructor = useMemo(() => {
    if (!user || !activeCourse) return false;
    return activeCourse.instructorId === user.uid || isAdmin;
  }, [user, activeCourse, isAdmin]);

  // Reset instructorMode when switching to a course not taught by current user
  useEffect(() => {
    if (!isInstructor && instructorMode) {
      setInstructorMode(false);
    }
  }, [isInstructor, instructorMode]);

  // 4. Active Course Subcollection Listeners
  useEffect(() => {
    if (!user || !activeCourse) {
      setModules([]);
      setQuizzes([]);
      setSubmissions([]);
      setAssignments([]);
      setAssignmentSubmissions([]);
      setThreads([]);
      setAllCourseEnrollments([]);
      setUserCertificate(null);
      setAllCourseCertificates([]);
      return;
    }

    const unsubModules = subscribeCourseModules(activeCourse.id, setModules);
    const unsubQuizzes = subscribeCourseQuizzes(activeCourse.id, setQuizzes);
    const unsubSubmissions = subscribeCourseSubmissions(
      activeCourse.id,
      user,
      isInstructor,
      setSubmissions,
      isAdmin
    );
    const unsubAssignments = subscribeCourseAssignments(
      activeCourse.id,
      setAssignments
    );
    const unsubAssignmentSubmissions = subscribeCourseAssignmentSubmissions(
      activeCourse.id,
      user,
      isInstructor,
      setAssignmentSubmissions,
      isAdmin
    );
    const unsubThreads = subscribeCourseThreads(activeCourse.id, setThreads);
    const unsubEnrollments = subscribeCourseEnrollmentsForInstructor(
      activeCourse.id,
      user,
      isInstructor,
      setAllCourseEnrollments,
      isAdmin
    );
    const unsubCert = subscribeUserCertificate(
      activeCourse.id,
      user.uid,
      setUserCertificate
    );
    const unsubAllCerts = subscribeCourseCertificatesForInstructor(
      activeCourse.id,
      user,
      isInstructor,
      setAllCourseCertificates,
      isAdmin
    );

    return () => {
      unsubModules();
      unsubQuizzes();
      unsubSubmissions();
      unsubAssignments();
      unsubAssignmentSubmissions();
      unsubThreads();
      unsubEnrollments();
      unsubCert();
      unsubAllCerts();
    };
  }, [user, activeCourse?.id, isInstructor, isAdmin]);

  // 5. Refresh Xendit payment entitlement & server-unlocked content for activeCourse
  const refreshPaymentsAndContent = useCallback(async () => {
    if (!user || !activeCourse) {
      setCoursePaid(false);
      setCertificatePaid(false);
      setPayments([]);
      setUnlockedContent(null);
      return;
    }
    try {
      const status = await fetchCoursePaymentStatus(user, activeCourse.id);
      setCoursePaid(status.coursePaid);
      setCertificatePaid(status.certificatePaid);
      setPayments(status.payments);
      setXenditConfigured(status.xenditConfigured);

      const content = await fetchUnlockedCourseContent(user, activeCourse.id);
      setUnlockedContent(content);
    } catch {
      // Keep safe locked state if backend check temporarily fails
    }
  }, [user, activeCourse?.id]);

  useEffect(() => {
    void refreshPaymentsAndContent();
  }, [refreshPaymentsAndContent]);

  // 6. Handle Xendit redirect return (?payment=success&external_id=...&course_id=...)
  useEffect(() => {
    if (!user || paymentRedirectHandledRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const externalId = params.get('external_id');
    const courseIdParam = params.get('course_id');
    const paymentStatusParam = params.get('payment');

    if (!paymentStatusParam && !externalId) return;
    paymentRedirectHandledRef.current = true;

    const finalizeRedirect = async () => {
      if (courseIdParam) {
        setActiveCourseId(courseIdParam);
        setActiveTab(externalId?.includes('_certificate_') ? 'sertifikat' : 'kelas');
      }
      if (externalId) {
        try {
          await verifyXenditPayment(user, externalId);
        } catch {
          // User can retry verification from PaymentLockGate
        }
      }
      await refreshPaymentsAndContent();
      window.history.replaceState({}, document.title, window.location.pathname);
    };

    void finalizeRedirect();
  }, [user, refreshPaymentsAndContent]);

  // 6b. Handle QR Certificate Verification Link (?verify_cert=CERT-...)
  useEffect(() => {
    if (!user || !initialVerifySerial || verifyCertHandledRef.current || workspaceCourses.length === 0) {
      return;
    }
    verifyCertHandledRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const courseIdParam = params.get('course_id');
    if (courseIdParam && workspaceCourses.some((c) => c.id === courseIdParam)) {
      setPreviewedCourseId(courseIdParam);
      setActiveCourseId(courseIdParam);
    }
    setActiveTab('sertifikat');
    if (params.has('verify_cert')) {
      params.delete('verify_cert');
      const remaining = params.toString();
      window.history.replaceState(
        {},
        document.title,
        remaining ? `${window.location.pathname}?${remaining}` : window.location.pathname
      );
    }
  }, [user, initialVerifySerial, workspaceCourses]);

  // 6c. Handle shared class link (?course_id=... or ?join_code=...)
  useEffect(() => {
    if (
      !user ||
      sharedCourseHandledRef.current ||
      workspaceCourses.length === 0 ||
      (!initialSharedParams.courseId && !initialSharedParams.joinCode)
    ) {
      return;
    }
    const target =
      (initialSharedParams.courseId
        ? workspaceCourses.find((c) => c.id === initialSharedParams.courseId)
        : undefined) ||
      (initialSharedParams.joinCode
        ? workspaceCourses.find(
            (c) =>
              c.code.trim().toLowerCase() ===
              initialSharedParams.joinCode.toLowerCase()
          )
        : undefined);

    if (!target) return;
    sharedCourseHandledRef.current = true;
    setPreviewedCourseId(target.id);
    setActiveCourseId(target.id);
    setActiveTab('kelas');

    const params = new URLSearchParams(window.location.search);
    params.delete('course_id');
    params.delete('join_code');
    const remaining = params.toString();
    window.history.replaceState(
      {},
      document.title,
      remaining ? `${window.location.pathname}?${remaining}` : window.location.pathname
    );
  }, [user, workspaceCourses, initialSharedParams]);

  // 7. Sync instructor's existing courses to server policy store automatically
  useEffect(() => {
    if (!user || !activeCourse || !isInstructor) return;
    const syncKey = `${activeCourse.id}:${activeCourse.updatedAt?.toMillis?.() ?? 0}:${modules.length}`;
    if (syncedPolicyKeyRef.current === syncKey) return;
    syncedPolicyKeyRef.current = syncKey;

    void syncCoursePolicyToServer(
      user,
      activeCourse,
      modules.map((m) => ({
        id: m.id,
        contentMarkdown: m.contentMarkdown,
        meetingUrl: m.meetingUrl,
      }))
    ).catch(() => {
      // Non-fatal background policy hydration
    });
  }, [user, activeCourse, isInstructor, modules]);

  const activeEnrollment = activeCourse ? enrollmentsByCourse[activeCourse.id] || null : null;

  // Auto-enroll learner as soon as paid course payment is verified
  useEffect(() => {
    if (!user || !activeCourse || !coursePaid || activeCourse.coursePrice <= 0 || activeEnrollment) {
      return;
    }
    const key = `${activeCourse.id}:${user.uid}`;
    if (autoEnrolledPaidRef.current === key) return;
    autoEnrolledPaidRef.current = key;
    void enrollInCourse(activeCourse, user);
  }, [user, activeCourse, coursePaid, activeEnrollment]);

  // 8. Background automatic certificate issuance once prerequisites & payment are met
  useEffect(() => {
    if (!user || !activeCourse || !activeCourse.certificateEnabled || userCertificate) {
      return;
    }
    const isCourseLocked =
      activeCourse.coursePrice > 0 && !isInstructor && !coursePaid;
    const needsCertPay =
      activeCourse.certificatePrice > 0 && !isInstructor && !certificatePaid;
    if (isCourseLocked || needsCertPay || modules.length === 0) {
      return;
    }

    const eligibility = evaluateCertificateEligibility(
      activeCourse,
      modules,
      activeEnrollment,
      submissions,
      user.uid
    );
    if (!eligibility.eligible) return;

    const autoKey = `${activeCourse.id}:${user.uid}:${eligibility.summaryText}`;
    if (autoIssuedCertKeyRef.current === autoKey) return;
    autoIssuedCertKeyRef.current = autoKey;

    const issueInBackground = async () => {
      try {
        const issued = await requestCertificateIssuance(user, {
          course: activeCourse,
          studentName: effectiveDisplayName,
          completedModuleIds: activeEnrollment?.completedModuleIds ?? [],
          totalModules: modules.length,
          bestQuizScore: eligibility.bestQuizScore,
          attendedCount: eligibility.attendedCount,
          completionSummary: eligibility.summaryText,
        });
        await saveIssuedCertificateToFirestore(issued);
      } catch {
        // User can also inspect eligibility or retry directly in Sertifikat tab
      }
    };

    void issueInBackground();
  }, [
    user,
    effectiveDisplayName,
    activeCourse,
    activeEnrollment,
    modules,
    submissions,
    userCertificate,
    isInstructor,
    coursePaid,
    certificatePaid,
  ]);

  const handleSignIn = async () => {
    setAuthError('');
    setAuthLoading(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      captureGoogleCredentialToken(result);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      const msg = err instanceof Error ? err.message : '';
      if (code === 'auth/popup-blocked' || code === 'auth/cancelled-popup-request') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          const redirectMsg =
            redirectErr instanceof Error
              ? redirectErr.message
              : 'Gagal masuk dengan Google Redirect.';
          setAuthError(redirectMsg);
        }
      } else if (!msg.includes('popup-closed-by-user') && code !== 'auth/popup-closed-by-user') {
        setAuthError(msg || 'Gagal masuk dengan Google.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    clearCachedDriveAccessToken();
    await signOut(auth);
    setActiveTab('beranda');
  };

  const handleSelectCourse = (
    courseId: string,
    destination: 'kelas' | 'penilaian' | 'forum' | 'sertifikat' = 'kelas'
  ) => {
    const isReg =
      enrolledCourseIds.has(courseId) ||
      workspaceCourses.some((c) => c.id === courseId && c.instructorId === user?.uid);
    if (!isReg) {
      setPreviewedCourseId(courseId);
    }
    setActiveCourseId(courseId);
    setActiveTab(destination);
  };

  const handleJoinCourseByCode = async (
    rawCode: string
  ): Promise<{ course: Course; status: 'joined' | 'opened' | 'payment_required' }> => {
    if (!user) {
      throw new Error('Silakan masuk terlebih dahulu untuk bergabung dengan kode kelas.');
    }
    const cleanCode = rawCode.trim().toLowerCase();
    if (!cleanCode) {
      throw new Error('Masukkan kode kelas terlebih dahulu (contoh: IF-402).');
    }
    const found = workspaceCourses.find(
      (c) =>
        c.code.trim().toLowerCase() === cleanCode &&
        (c.approvalStatus === 'approved' ||
          c.instructorId === user.uid ||
          isAdmin)
    );
    if (!found) {
      throw new Error(
        `Kode kelas "${rawCode.trim()}" tidak ditemukan atau belum diterbitkan oleh Admin.`
      );
    }

    const alreadyJoined =
      enrolledCourseIds.has(found.id) || found.instructorId === user.uid;
    if (alreadyJoined) {
      handleSelectCourse(found.id, 'kelas');
      return { course: found, status: 'opened' };
    }

    if (found.coursePrice > 0 && !isAdmin) {
      handleSelectCourse(found.id, 'kelas');
      return { course: found, status: 'payment_required' };
    }

    await enrollInCourse(found, user);
    setPreviewedCourseId('');
    setActiveCourseId(found.id);
    setActiveTab('kelas');
    return { course: found, status: 'joined' };
  };

  const handleConnectDriveFromModal = async () => {
    setDriveModalError('');
    setConnectingDriveModal(true);
    try {
      await connectGoogleDriveAccount();
      setShowDriveConnectModal(false);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menghubungkan Google Drive.';
      if (!msg.includes('popup-closed-by-user') && !msg.includes('ditutup sebelum')) {
        setDriveModalError(msg);
      }
    } finally {
      setConnectingDriveModal(false);
    }
  };

  const handleEnrollActive = async () => {
    if (!user || !activeCourse) return;
    if (activeCourse.coursePrice > 0 && !isInstructor && !coursePaid) {
      return;
    }
    setEnrollingActive(true);
    try {
      await enrollInCourse(activeCourse, user);
    } finally {
      setEnrollingActive(false);
    }
  };

  const handleOpenAccountModal = (section: AccountModalSection = 'profile') => {
    setAccountModalSection(section);
    setAccountModalOpen(true);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900 pb-20 md:pb-0">
      <TopBar
        appName={appName}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        user={user}
        userProfile={userProfile}
        isAdmin={isAdmin}
        pendingApprovalCount={pendingApprovalCount}
        authLoading={authLoading || !authReady}
        onSignIn={handleSignIn}
        onOpenCreateCourse={() => setShowCreateCourse(true)}
        onOpenAccountModal={handleOpenAccountModal}
      />

      {authError && (
        <div className="max-w-[1360px] mx-auto w-full px-4 sm:px-8 pt-4">
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2.5 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{authError}</span>
          </div>
        </div>
      )}

      <main className="flex-1">
        {activeTab === 'beranda' ? (
          <LandingCatalogView
            appName={appName}
            user={user}
            userProfile={userProfile}
            isAdmin={isAdmin}
            pendingApprovalCount={pendingApprovalCount}
            courses={courses}
            coursesLoading={coursesLoading}
            enrolledCourseIds={enrolledCourseIds}
            seeding={seeding}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            onOpenAccountModal={handleOpenAccountModal}
            onOpenAdminDashboard={() => setActiveTab('admin')}
            onSelectCourse={handleSelectCourse}
            onJoinByCode={handleJoinCourseByCode}
            onEnrollCourse={async (course) => {
              if (!user) return;
              if (course.coursePrice > 0 && course.instructorId !== user.uid) {
                handleSelectCourse(course.id, 'kelas');
                return;
              }
              await enrollInCourse(course, user);
            }}
            onSeedSampleCourses={async () => {
              if (!user) return;
              setSeeding(true);
              try {
                await seedSampleCatalog(user);
              } finally {
                setSeeding(false);
              }
            }}
            onOpenCreateCourse={() => setShowCreateCourse(true)}
          />
        ) : activeTab === 'admin' && user ? (
          <AdminDashboardView
            user={user}
            isAdmin={isAdmin}
            appName={appName}
            onOpenCourse={(courseId) => handleSelectCourse(courseId, 'kelas')}
          />
        ) : !user ? (
          <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-4">
              <BookOpen className="w-9 h-9 text-[#1D4ED8] mx-auto" />
              <h1 className="font-display text-2xl font-bold text-slate-900">
                Masuk untuk Mengakses Ruang Belajar
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Silakan masuk menggunakan akun Google Anda untuk mengikuti kelas daring,
                mengerjakan kuis penilaian otomatis, berdiskusi di forum, dan mengunduh sertifikat.
              </p>
              <button
                type="button"
                onClick={handleSignIn}
                className="px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors cursor-pointer"
              >
                Masuk dengan Google
              </button>
            </div>
          </div>
        ) : !activeCourse ? (
          <div className="max-w-xl mx-auto px-4 py-14">
            <div className="bg-white border border-slate-200 rounded-xl p-7 sm:p-8 space-y-5 text-center">
              <BookOpen className="w-9 h-9 text-[#1D4ED8] mx-auto" />
              <div className="space-y-1.5">
                <h1 className="font-display text-xl font-bold text-slate-900">
                  Belum Ada Kelas yang Terdaftar
                </h1>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Daftar kelas hanya menampilkan kelas yang sudah Anda ikuti atau ajar. Masukkan kode kelas untuk bergabung langsung, atau cari kelas lain di halaman Beranda.
                </p>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setEmptyJoinError('');
                  setEmptyJoinLoading(true);
                  try {
                    await handleJoinCourseByCode(emptyJoinCode);
                    setEmptyJoinCode('');
                  } catch (err) {
                    setEmptyJoinError(
                      err instanceof Error ? err.message : 'Gagal bergabung dengan kode kelas.'
                    );
                  } finally {
                    setEmptyJoinLoading(false);
                  }
                }}
                className="flex flex-col sm:flex-row gap-2 max-w-md mx-auto text-left"
              >
                <div className="relative flex-1">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={emptyJoinCode}
                    onChange={(e) => setEmptyJoinCode(e.target.value)}
                    placeholder="Masukkan kode kelas (mis. IF-402)"
                    className="w-full min-h-[42px] pl-9 pr-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={emptyJoinLoading}
                  className="min-h-[42px] px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  {emptyJoinLoading ? 'Memeriksa...' : 'Gabung Kelas'}
                </button>
              </form>

              {emptyJoinError && (
                <p className="text-xs text-red-600">{emptyJoinError}</p>
              )}

              <div className="flex flex-wrap justify-center gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setActiveTab('beranda')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Cari Kelas di Beranda</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCreateCourse(true)}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Buat Kelas Baru
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="max-w-[1360px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
            <CourseWorkspaceHeader
              courses={classSelectorCourses}
              activeCourse={activeCourse}
              onSelectCourseId={(id) => {
                setPreviewedCourseId('');
                setActiveCourseId(id);
              }}
              user={user}
              enrollment={activeEnrollment}
              isInstructor={isInstructor}
              instructorMode={instructorMode}
              coursePaid={coursePaid}
              onToggleInstructorMode={setInstructorMode}
              onEnroll={handleEnrollActive}
              enrolling={enrollingActive}
              onJoinByCode={handleJoinCourseByCode}
            />

            {activeTab === 'kelas' && (
              <OnlineClassroomView
                user={user}
                appName={appName}
                course={activeCourse}
                modules={modules}
                enrollment={activeEnrollment}
                allEnrollments={allCourseEnrollments}
                isInstructor={isInstructor}
                instructorMode={instructorMode}
                coursePaid={coursePaid}
                payments={payments}
                xenditConfigured={xenditConfigured}
                unlockedContent={unlockedContent}
                driveConnected={driveConnected}
                onConnectDrive={connectGoogleDriveAccount}
                onRefreshPayments={refreshPaymentsAndContent}
                onEnroll={handleEnrollActive}
                onGoToAssessment={() => setActiveTab('penilaian')}
                onGoToForum={() => setActiveTab('forum')}
                onGoToCertificate={() => setActiveTab('sertifikat')}
              />
            )}

            {activeTab === 'penilaian' && (
              <AssessmentView
                user={user}
                appName={appName}
                course={activeCourse}
                quizzes={quizzes}
                submissions={submissions}
                assignments={assignments}
                assignmentSubmissions={assignmentSubmissions}
                driveConnected={driveConnected}
                onConnectDrive={connectGoogleDriveAccount}
                enrollment={activeEnrollment}
                isInstructor={isInstructor}
                instructorMode={instructorMode}
                coursePaid={coursePaid}
                payments={payments}
                xenditConfigured={xenditConfigured}
                onRefreshPayments={refreshPaymentsAndContent}
                onEnroll={handleEnrollActive}
              />
            )}

            {activeTab === 'forum' && (
              <DiscussionForumView
                user={user}
                course={activeCourse}
                modules={modules}
                threads={threads}
                enrollment={activeEnrollment}
                isInstructor={isInstructor}
                coursePaid={coursePaid}
                payments={payments}
                xenditConfigured={xenditConfigured}
                onRefreshPayments={refreshPaymentsAndContent}
                onEnroll={handleEnrollActive}
              />
            )}

            {activeTab === 'sertifikat' && (
              <CertificateView
                user={user}
                appName={appName}
                studentDisplayName={effectiveDisplayName}
                course={activeCourse}
                modules={modules}
                enrollment={activeEnrollment}
                submissions={submissions}
                certificate={userCertificate}
                allCertificates={allCourseCertificates}
                isInstructor={isInstructor}
                instructorMode={instructorMode}
                coursePaid={coursePaid}
                certificatePaid={certificatePaid}
                payments={payments}
                xenditConfigured={xenditConfigured}
                driveConnected={driveConnected}
                onConnectDrive={connectGoogleDriveAccount}
                initialVerifySerial={initialVerifySerial}
                onRefreshPayments={refreshPaymentsAndContent}
                onGoToClassroom={() => setActiveTab('kelas')}
                onGoToAssessment={() => setActiveTab('penilaian')}
              />
            )}
          </div>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12 print:hidden">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-8 py-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>{appName} · Platform Pembelajaran Daring</span>
          <span>Kelas Daring · Penilaian Otomatis · Forum Diskusi · Sertifikat &amp; Xendit</span>
        </div>
      </footer>

      {user && (
        <>
          <CourseModal
            isOpen={showCreateCourse}
            onClose={() => setShowCreateCourse(false)}
            appName={appName}
            driveConnected={driveConnected}
            onConnectDrive={connectGoogleDriveAccount}
            onCreate={async (payload) => {
              const newId = await createCourse(user, payload);
              setActiveCourseId(newId);
              setInstructorMode(true);
              setActiveTab('kelas');
            }}
          />
          <AccountProfileAdminModal
            isOpen={accountModalOpen}
            initialSection={accountModalSection}
            onClose={() => setAccountModalOpen(false)}
            user={user}
            userProfile={userProfile}
            appName={appName}
            isAdmin={isAdmin}
            driveConnected={driveConnected}
            onConnectDrive={connectGoogleDriveAccount}
            onOpenAdminDashboard={() => setActiveTab('admin')}
            onSignOut={handleSignOut}
          />

          {showDriveConnectModal && !driveConnected && (
            <div
              className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="drive-prompt-title"
            >
              <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0">
                      <HardDrive className="w-5 h-5 text-[#1D4ED8]" />
                    </div>
                    <div className="space-y-1">
                      <h2
                        id="drive-prompt-title"
                        className="font-display text-base font-bold text-slate-900"
                      >
                        Hubungkan ke Google Drive
                      </h2>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Hubungkan akun Google Drive Anda sekali untuk langsung digunakan pada unggah foto profil, pengumpulan file tugas kelas, dan aset sertifikat. Anda juga dapat mengelolanya kapan saja di Pengaturan Profil.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDriveConnectDismissed(true);
                      setShowDriveConnectModal(false);
                    }}
                    aria-label="Tutup"
                    className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {driveModalError && (
                  <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                    {driveModalError}
                  </div>
                )}

                <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={connectingDriveModal}
                    onClick={() => {
                      setDriveConnectDismissed(true);
                      setShowDriveConnectModal(false);
                    }}
                    className="min-h-[40px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    Nanti Saja
                  </button>
                  <button
                    type="button"
                    disabled={connectingDriveModal}
                    onClick={() => void handleConnectDriveFromModal()}
                    className="min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg cursor-pointer"
                  >
                    <HardDrive className="w-3.5 h-3.5" />
                    <span>
                      {connectingDriveModal
                        ? 'Menghubungkan...'
                        : 'Hubungkan Google Drive'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LmsWorkspace />
    </ErrorBoundary>
  );
}
