import { User } from 'firebase/auth';
import { Course, CourseModule, PaymentRecordClient } from '../types/lms';

async function authHeaders(user: User): Promise<Record<string, string>> {
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

export interface PaymentStatusResponse {
  coursePaid: boolean;
  certificatePaid: boolean;
  payments: PaymentRecordClient[];
  xenditConfigured: boolean;
}

export interface UnlockedCourseContentResponse {
  unlocked: boolean;
  liveSessionUrl: string;
  modules: Record<
    string,
    {
      moduleId: string;
      contentMarkdown: string;
      meetingUrl: string;
    }
  >;
}

export interface IssuedCertificateResponse {
  serialCode: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  instructorId: string;
  instructorName: string;
  studentId: string;
  studentName: string;
  completionSummary: string;
  verificationSignature: string;
  issuedAtIso: string;
}

export async function syncCoursePolicyToServer(
  user: User,
  course: Pick<
    Course,
    | 'id'
    | 'code'
    | 'title'
    | 'coursePrice'
    | 'certificateEnabled'
    | 'certificatePrice'
    | 'certificateRequirementMode'
    | 'certificateRequiredModuleIds'
    | 'certificateMinModulePercentage'
    | 'certificateMinQuizScore'
    | 'certificateRequireLiveAttendance'
    | 'liveSessionUrl'
  >,
  protectedModules?: Array<Pick<CourseModule, 'id' | 'contentMarkdown' | 'meetingUrl'>>
): Promise<void> {
  const headers = await authHeaders(user);
  const res = await fetch(`/api/courses/${encodeURIComponent(course.id)}/policy`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      courseCode: course.code,
      courseTitle: course.title,
      coursePrice: course.coursePrice,
      certificateEnabled: course.certificateEnabled,
      certificatePrice: course.certificatePrice,
      certificateRequirementMode: course.certificateRequirementMode,
      certificateRequiredModuleIds: course.certificateRequiredModuleIds,
      certificateMinModulePercentage: course.certificateMinModulePercentage,
      certificateMinQuizScore: course.certificateMinQuizScore,
      certificateRequireLiveAttendance: course.certificateRequireLiveAttendance,
      liveSessionUrl: course.liveSessionUrl,
      protectedModules: protectedModules?.map((m) => ({
        moduleId: m.id,
        contentMarkdown: m.contentMarkdown,
        meetingUrl: m.meetingUrl,
      })),
    }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Gagal menyinkronkan kebijakan kelas ke server.');
  }
}

export async function fetchCoursePaymentStatus(
  user: User,
  courseId: string
): Promise<PaymentStatusResponse> {
  const headers = await authHeaders(user);
  const res = await fetch(
    `/api/payments/status?courseId=${encodeURIComponent(courseId)}`,
    { headers }
  );
  if (!res.ok) {
    throw new Error('Gagal memeriksa status pembayaran.');
  }
  return (await res.json()) as PaymentStatusResponse;
}

export async function fetchUnlockedCourseContent(
  user: User,
  courseId: string
): Promise<UnlockedCourseContentResponse> {
  const headers = await authHeaders(user);
  const res = await fetch(
    `/api/courses/${encodeURIComponent(courseId)}/unlocked-content`,
    { headers }
  );
  if (res.status === 402) {
    return { unlocked: false, liveSessionUrl: '', modules: {} };
  }
  if (!res.ok) {
    throw new Error('Gagal memuat konten kelas terlindungi.');
  }
  return (await res.json()) as UnlockedCourseContentResponse;
}

export async function createXenditInvoice(
  user: User,
  payload: {
    courseId: string;
    courseCode: string;
    courseTitle: string;
    paymentType: 'course' | 'certificate';
    amount: number;
  }
): Promise<{
  externalId: string;
  invoiceId: string;
  invoiceUrl: string;
  amount: number;
  status: string;
}> {
  const headers = await authHeaders(user);
  const res = await fetch('/api/payments/xendit/create-invoice', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
    externalId?: string;
    invoiceId?: string;
    invoiceUrl?: string;
    amount?: number;
    status?: string;
  };
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Gagal membuat invoice Xendit.');
  }
  return {
    externalId: data.externalId!,
    invoiceId: data.invoiceId!,
    invoiceUrl: data.invoiceUrl!,
    amount: data.amount!,
    status: data.status!,
  };
}

export async function verifyXenditPayment(
  user: User,
  externalId: string
): Promise<{ paid: boolean; status?: string; payment?: PaymentRecordClient }> {
  const headers = await authHeaders(user);
  const res = await fetch('/api/payments/xendit/verify', {
    method: 'POST',
    headers,
    body: JSON.stringify({ externalId }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    paid?: boolean;
    status?: string;
    payment?: PaymentRecordClient;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Gagal memverifikasi pembayaran Xendit.');
  }
  return {
    paid: Boolean(data.paid),
    status: data.status,
    payment: data.payment,
  };
}

export async function requestCertificateIssuance(
  user: User,
  payload: {
    course: Course;
    studentName?: string;
    completedModuleIds: string[];
    totalModules: number;
    bestQuizScore: number;
    attendedCount: number;
    completionSummary: string;
    forceRegenerateSerial?: boolean;
  }
): Promise<IssuedCertificateResponse> {
  const headers = await authHeaders(user);
  const res = await fetch('/api/certificates/issue', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      courseId: payload.course.id,
      courseCode: payload.course.code,
      courseTitle: payload.course.title,
      instructorId: payload.course.instructorId,
      instructorName: payload.course.instructorName,
      studentName:
        (payload.studentName || '').trim() ||
        user.displayName ||
        user.email?.split('@')[0] ||
        'Peserta',
      completedModuleIds: payload.completedModuleIds,
      totalModules: payload.totalModules,
      bestQuizScore: payload.bestQuizScore,
      attendedCount: payload.attendedCount,
      completionSummary: payload.completionSummary,
      forceRegenerateSerial: Boolean(payload.forceRegenerateSerial),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as IssuedCertificateResponse & {
    error?: string;
    message?: string;
  };
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Gagal menerbitkan sertifikat.');
  }
  return data;
}

export async function deleteCoursePolicyOnServer(
  user: User,
  courseId: string
): Promise<void> {
  const headers = await authHeaders(user);
  const res = await fetch(`/api/admin/courses/${encodeURIComponent(courseId)}`, {
    method: 'DELETE',
    headers,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    throw new Error(
      err.message || err.error || 'Gagal membersihkan kebijakan kelas di server.'
    );
  }
}

export async function verifyCertificateSerial(
  user: User,
  serialCode: string
): Promise<{
  valid: boolean;
  certificate?: {
    serialCode: string;
    courseCode: string;
    courseTitle: string;
    studentName: string;
    instructorName: string;
    completionSummary: string;
    issuedAtIso: string;
  };
  error?: string;
}> {
  const headers = await authHeaders(user);
  const res = await fetch(
    `/api/certificates/verify/${encodeURIComponent(serialCode.trim())}`,
    { headers }
  );
  const data = (await res.json().catch(() => ({}))) as {
    valid?: boolean;
    certificate?: {
      serialCode: string;
      courseCode: string;
      courseTitle: string;
      studentName: string;
      instructorName: string;
      completionSummary: string;
      issuedAtIso: string;
    };
    error?: string;
  };
  if (!res.ok) {
    return { valid: false, error: data.error || 'Sertifikat tidak ditemukan.' };
  }
  return { valid: Boolean(data.valid), certificate: data.certificate };
}

export interface AdminPaymentLedgerItem extends PaymentRecordClient {
  userId: string;
  userEmail: string;
  userName: string;
}

export interface AdminCourseRevenueAgg {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  totalRevenueIdr: number;
  courseRevenueIdr: number;
  certificateRevenueIdr: number;
  courseBuyersCount: number;
  certificateBuyersCount: number;
  pendingCount: number;
}

export interface AdminAnalyticsResponse {
  summary: {
    totalRevenueIdr: number;
    courseRevenueIdr: number;
    certificateRevenueIdr: number;
    paidTransactionsCount: number;
    pendingTransactionsCount: number;
    failedOrExpiredCount: number;
    uniquePayingUsersCount: number;
    totalCertificatesIssued: number;
  };
  revenueByCourse: Record<string, AdminCourseRevenueAgg>;
  certificatesByCourse: Record<string, number>;
  channelBreakdown: Array<{
    channel: string;
    count: number;
    totalAmountIdr: number;
  }>;
  payments: AdminPaymentLedgerItem[];
}

export async function fetchAdminAnalytics(
  user: User
): Promise<AdminAnalyticsResponse> {
  const headers = await authHeaders(user);
  const res = await fetch('/api/admin/analytics', { headers });
  const data = (await res.json().catch(() => ({}))) as AdminAnalyticsResponse & {
    error?: string;
    message?: string;
  };
  if (!res.ok) {
    throw new Error(
      data.message || data.error || 'Gagal memuat laporan analitik admin.'
    );
  }
  return data;
}

