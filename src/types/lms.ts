import { Timestamp } from 'firebase/firestore';

export type CourseCategory =
  | 'Rekayasa Perangkat Lunak'
  | 'Sains Data'
  | 'Desain Sistem'
  | 'Manajemen Proyek'
  | 'Umum';

export type ModuleType = 'video' | 'bacaan' | 'kelas_live';
export type QuestionType = 'multiple_choice' | 'true_false' | 'short_answer';
export type ThreadCategory = 'Tanya Jawab' | 'Diskusi Materi' | 'Tugas & Kuis' | 'Pengumuman';
export type CertificateRequirementMode =
  | 'all_modules'
  | 'specific_modules'
  | 'min_percentage';

export type CertificateLayoutId =
  | 'classic_frame'
  | 'editorial_split'
  | 'minimal_executive';

export type CertificateBackgroundStyle =
  | 'clean_paper'
  | 'warm_parchment'
  | 'slate_editorial'
  | 'navy_prestige'
  | 'custom_image';

export type CourseApprovalStatus = 'pending' | 'approved' | 'rejected' | 'inactive';

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL: string;
  bio: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AppPlatformSettings {
  id: 'platform';
  appName: string;
  updatedAt?: Timestamp;
}

export interface AdminUserRecord {
  id: string;
  email: string;
  note: string;
  addedByUid: string;
  addedByEmail: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Course {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  description: string;
  category: CourseCategory;
  instructorId: string;
  instructorName: string;
  coverImage: string;
  scheduleText: string;
  liveSessionTitle: string;
  liveSessionUrl: string;
  liveSessionActive: boolean;
  visibility: 'public' | 'private';
  moduleCount: number;
  quizCount: number;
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
  approvalStatus: CourseApprovalStatus;
  approvalNote: string;
  approvedByEmail: string;
  approvedAt?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Enrollment {
  courseId: string;
  userId: string;
  instructorId: string;
  studentName: string;
  status: 'active' | 'completed';
  completedModuleIds: string[];
  attendedSessions: string[];
  enrolledAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CourseModule {
  id: string;
  courseId: string;
  instructorId: string;
  orderIndex: number;
  title: string;
  type: ModuleType;
  durationMinutes: number;
  summary: string;
  contentMarkdown: string;
  meetingSchedule: string;
  meetingUrl: string;
  isPublic: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface QuizQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  options: string[];
  correctOptionIndex: number;
  expectedKeywords: string[];
  points: number;
  explanation: string;
}

export interface Quiz {
  id: string;
  courseId: string;
  instructorId: string;
  title: string;
  description: string;
  passingScore: number;
  durationMinutes: number;
  isPublic: boolean;
  questions: QuizQuestion[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface GradedAnswer {
  questionId: string;
  questionType: QuestionType;
  prompt: string;
  selectedOptionIndex: number | null;
  textAnswer: string;
  earnedPoints: number;
  maxPoints: number;
  isCorrect: boolean;
  matchedKeywords: string[];
  missingKeywords: string[];
  explanation: string;
}

export interface QuizSubmission {
  id: string;
  courseId: string;
  quizId: string;
  quizTitle: string;
  instructorId: string;
  studentId: string;
  studentName: string;
  score: number;
  earnedPoints: number;
  maxPoints: number;
  passed: boolean;
  status: 'graded';
  answers: GradedAnswer[];
  submittedAt?: Timestamp;
}

export interface DiscussionThread {
  id: string;
  courseId: string;
  instructorId: string;
  authorId: string;
  authorName: string;
  title: string;
  body: string;
  category: ThreadCategory;
  moduleTitle: string;
  isPinned: boolean;
  isResolved: boolean;
  isPublic: boolean;
  replyCount: number;
  upvoterIds: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ThreadReply {
  id: string;
  courseId: string;
  threadId: string;
  instructorId: string;
  authorId: string;
  authorName: string;
  authorRoleLabel: 'Pengajar' | 'Peserta';
  body: string;
  isAcceptedAnswer: boolean;
  isPublic: boolean;
  upvoterIds: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Certificate {
  id: string;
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
  issuedAt?: Timestamp;
}

export interface PaymentRecordClient {
  externalId: string;
  xenditInvoiceId: string;
  invoiceUrl: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  paymentType: 'course' | 'certificate';
  amount: number;
  status: 'PENDING' | 'PAID' | 'EXPIRED' | 'FAILED';
  paymentMethod?: string;
  paymentChannel?: string;
  createdAt: string;
  paidAt?: string;
}

export interface Assignment {
  id: string;
  courseId: string;
  instructorId: string;
  title: string;
  description: string;
  dueDateText: string;
  maxScore: number;
  allowedFormatsHint: string;
  isPublic: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AssignmentSubmission {
  id: string;
  courseId: string;
  assignmentId: string;
  assignmentTitle: string;
  instructorId: string;
  studentId: string;
  studentName: string;
  driveFileId: string;
  driveFileName: string;
  driveMimeType: string;
  driveFileSize: number;
  driveViewUrl: string;
  driveDownloadUrl: string;
  sharedPublicly: boolean;
  studentNote: string;
  status: 'submitted' | 'graded';
  score: number;
  feedback: string;
  submittedAt?: Timestamp;
  updatedAt?: Timestamp;
}

