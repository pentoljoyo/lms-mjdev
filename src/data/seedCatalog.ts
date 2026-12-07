import { User } from 'firebase/auth';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CertificateBackgroundStyle,
  CertificateLayoutId,
  CertificateRequirementMode,
  CourseCategory,
  ModuleType,
  QuestionType,
  ThreadCategory,
} from '../types/lms';
import { syncCoursePolicyToServer } from '../services/paymentApi';

interface SeedCourseSpec {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  description: string;
  category: CourseCategory;
  coverImage: string;
  scheduleText: string;
  liveSessionTitle: string;
  liveSessionUrl: string;
  liveSessionActive: boolean;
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
  modules: {
    id: string;
    orderIndex: number;
    title: string;
    type: ModuleType;
    durationMinutes: number;
    summary: string;
    contentMarkdown: string;
    meetingSchedule: string;
    meetingUrl: string;
  }[];
  quizzes: {
    id: string;
    title: string;
    description: string;
    passingScore: number;
    durationMinutes: number;
    questions: {
      id: string;
      type: QuestionType;
      prompt: string;
      options: string[];
      correctOptionIndex: number;
      expectedKeywords: string[];
      points: number;
      explanation: string;
    }[];
  }[];
  threads: {
    id: string;
    title: string;
    body: string;
    category: ThreadCategory;
    moduleTitle: string;
    isPinned: boolean;
  }[];
  assignments: {
    id: string;
    title: string;
    description: string;
    dueDateText: string;
    maxScore: number;
    allowedFormatsHint: string;
  }[];
}

export const SAMPLE_COURSES: SeedCourseSpec[] = [
  {
    id: 'if301_rekayasa_web',
    code: 'IF-301',
    title: 'Rekayasa Aplikasi Web Modern',
    subtitle: 'Arsitektur komponen, manajemen state, dan keamanan aplikasi berbasis cloud.',
    description:
      'Mata kuliah ini membahas prinsip perancangan aplikasi web skala produksi mulai dari pemodelan antarmuka responsif, pola komunikasi client-server, validasi data terstruktur, hingga pengujian otomatis dan otorisasi akses berbasis aturan.',
    category: 'Rekayasa Perangkat Lunak',
    coverImage: '/src/assets/images/course_web_engineering_1795682234682.jpg',
    scheduleText: 'Selasa & Kamis · 09:00 WIB',
    liveSessionTitle: 'Sesi Sinkron: Optimasi Performa Rendering & State',
    liveSessionUrl: 'https://meet.google.com',
    liveSessionActive: true,
    coursePrice: 0,
    certificateEnabled: true,
    certificatePrice: 0,
    certificateRequirementMode: 'all_modules',
    certificateRequiredModuleIds: [],
    certificateMinModulePercentage: 100,
    certificateMinQuizScore: 0,
    certificateRequireLiveAttendance: false,
    certificateLayout: 'classic_frame',
    certificateBackgroundStyle: 'clean_paper',
    certificateBackgroundUrl: '',
    certificateAccentColor: '#1D4ED8',
    modules: [
      {
        id: 'mod_if301_01',
        orderIndex: 1,
        title: 'Arsitektur Komponen dan Aliran Data Satu Arah',
        type: 'video',
        durationMinutes: 28,
        summary: 'Memahami pemisahan tanggung jawab antara state lokal, konteks global, dan sinkronisasi data jarak jauh.',
        contentMarkdown:
          'Dalam pengembangan antarmuka modern, aliran data satu arah (unidirectional data flow) memastikan setiap perubahan tampilan berasal dari sumber kebenaran yang tunggal dan dapat diprediksi.\n\nPoin Kunci:\n1. Pisahkan komponen presentasional dari pengelola logika bisnis.\n2. Hindari duplikasi state turunan yang dapat dihitung langsung saat render.\n3. Gunakan pembersihan listener secara konsisten untuk mencegah kebocoran memori.',
        meetingSchedule: '',
        meetingUrl: '',
      },
      {
        id: 'mod_if301_02',
        orderIndex: 2,
        title: 'Kelas Daring Langsung: Pola Validasi & Keamanan Basis Data',
        type: 'kelas_live',
        durationMinutes: 60,
        summary: 'Diskusi interaktif mengenai pencegahan celah otorisasi dan penulisan aturan validasi skema.',
        contentMarkdown:
          'Agenda Sesi Kelas Daring:\n- Studi kasus isolasi data pribadi pengguna.\n- Penerapan prinsip least privilege pada pembacaan dan penulisan dokumen.\n- Simulasi audit keamanan payload dan pengujian aturan akses.\n\nPastikan Anda menekan tombol Presensi Kelas sebelum sesi dimulai.',
        meetingSchedule: 'Kamis · 09:00 – 10:00 WIB',
        meetingUrl: 'https://meet.google.com',
      },
      {
        id: 'mod_if301_03',
        orderIndex: 3,
        title: 'Strategi Caching dan Ketersediaan Antarmuka',
        type: 'bacaan',
        durationMinutes: 20,
        summary: 'Panduan lengkap merancang kondisi memuat, status kosong, dan pemulihan galat jaringan.',
        contentMarkdown:
          'Antarmuka yang andal selalu menyiapkan empat kondisi utama: data terisi, data kosong (empty state), proses memuat (loading skeleton), dan penanganan galat (error boundary).\n\nSelalu berikan umpan balik yang jelas dalam bahasa yang mudah dipahami pengguna beserta tombol aksi pemulihan yang langsung bekerja.',
        meetingSchedule: '',
        meetingUrl: '',
      },
    ],
    quizzes: [
      {
        id: 'quiz_if301_uts',
        title: 'Evaluasi Konsep Arsitektur & Keamanan Web',
        description:
          'Kuis penilaian otomatis mencakup pilihan ganda, benar/salah, dan uraian singkat berbasis kata kunci.',
        passingScore: 70,
        durationMinutes: 20,
        questions: [
          {
            id: 'q1',
            type: 'multiple_choice',
            prompt: 'Mengapa aliran data satu arah (unidirectional data flow) dianjurkan pada aplikasi React modern?',
            options: [
              'Agar perubahan state mudah dilacak dan tidak menimbulkan inkonsistensi UI',
              'Agar seluruh data otomatis tersimpan di localStorage browser',
              'Untuk menghilangkan kebutuhan validasi tipe data TypeScript',
              'Supaya komponen tidak memerlukan props sama sekali',
            ],
            correctOptionIndex: 0,
            expectedKeywords: [],
            points: 30,
            explanation: 'Aliran data satu arah membuat sumber kebenaran tunggal jelas sehingga pelacakan bug dan pemeliharaan jauh lebih terukur.',
          },
          {
            id: 'q2',
            type: 'true_false',
            prompt: 'Validasi skema di sisi klien sudah cukup untuk menjamin keamanan basis data dari manipulasi payload.',
            options: ['Benar', 'Salah'],
            correctOptionIndex: 1,
            expectedKeywords: [],
            points: 30,
            explanation: 'Salah. Klien dapat dimodifikasi pengguna; validasi dan otorisasi wajib ditegakkan di sisi server atau aturan keamanan database.',
          },
          {
            id: 'q3',
            type: 'short_answer',
            prompt: 'Jelaskan secara singkat mengapa data PII (seperti email atau nomor telepon) perlu dipisahkan dari profil publik pengguna!',
            options: [],
            correctOptionIndex: 0,
            expectedKeywords: ['privasi', 'akses', 'publik', 'pemilik'],
            points: 40,
            explanation: 'Pemisahan koleksi mencegah kebocoran data sensitif (PII) kepada pengguna lain saat profil publik dibaca, sehingga hanya pemilik atau admin yang berhak mengakses.',
          },
        ],
      },
    ],
    threads: [
      {
        id: 'thr_if301_01',
        title: 'Panduan Pengumpulan Proyek Tengah Semester & Aturan Diskusi',
        body: 'Selamat datang di kelas IF-301! Gunakan forum ini untuk berdiskusi mengenai materi arsitektur web, mengklarifikasi soal kuis, dan berbagi temuan teknis selama kelas daring berlangsung.',
        category: 'Pengumuman',
        moduleTitle: 'Arsitektur Komponen dan Aliran Data Satu Arah',
        isPinned: true,
      },
      {
        id: 'thr_if301_02',
        title: 'Perbedaan pembersihan listener onSnapshot dan fetch biasa?',
        body: 'Saat berpindah dari satu kelas ke kelas lain di halaman workspace, apakah fungsi unsubscribe dari listener real-time wajib dipanggil di dalam return useEffect?',
        category: 'Tanya Jawab',
        moduleTitle: 'Arsitektur Komponen dan Aliran Data Satu Arah',
        isPinned: false,
      },
    ],
    assignments: [
      {
        id: 'asg_if301_01',
        title: 'Tugas Praktik: Diagram Aliran State & Aturan Akses',
        description:
          'Susun dokumen ringkas (PDF atau gambar diagram) yang menggambarkan pemisahan state klien, validasi input, dan hak akses baca/tulis antar peran pengajar dan peserta. Unggah file tugas melalui tombol pengumpulan agar otomatis tersimpan di Google Drive Anda dan dibagikan ke pengajar.',
        dueDateText: 'Minggu Depan · 23:59 WIB',
        maxScore: 100,
        allowedFormatsHint: 'PDF, DOCX, PNG, atau ZIP (maks. 25 MB)',
      },
    ],
  },
  {
    id: 'sd204_sains_data',
    code: 'SD-204',
    title: 'Sains Data & Statistika Terapan',
    subtitle: 'Eksplorasi dataset, pemodelan probabilistik, dan interpretasi metrik evaluasi.',
    description:
      'Pelajari cara membersihkan data mentah, merumuskan hipotesis statistik, membaca distribusi probabilitas, serta mengevaluasi akurasi model prediksi dengan pendekatan analitis yang terukur.',
    category: 'Sains Data',
    coverImage: '/src/assets/images/course_data_science_1795682235286.jpg',
    scheduleText: 'Senin & Rabu · 13:30 WIB',
    liveSessionTitle: 'Bedah Kasus: Evaluasi Bias & Varians Model Klasifikasi',
    liveSessionUrl: 'https://meet.google.com',
    liveSessionActive: false,
    coursePrice: 0,
    certificateEnabled: true,
    certificatePrice: 49000,
    certificateRequirementMode: 'min_percentage',
    certificateRequiredModuleIds: [],
    certificateMinModulePercentage: 50,
    certificateMinQuizScore: 70,
    certificateRequireLiveAttendance: false,
    certificateLayout: 'editorial_split',
    certificateBackgroundStyle: 'custom_image',
    certificateBackgroundUrl: '/src/assets/images/cert_bg_guilloche_1796566134692.jpg',
    certificateAccentColor: '#047857',
    modules: [
      {
        id: 'mod_sd204_01',
        orderIndex: 1,
        title: 'Statistika Deskriptif dan Deteksi Anomali Data',
        type: 'bacaan',
        durationMinutes: 25,
        summary: 'Membedakan mean, median, kuartil, serta cara mendeteksi outlier menggunakan metode IQR.',
        contentMarkdown:
          'Sebelum membangun model prediktif, analis wajib memahami distribusi data dasar. Median lebih tahan terhadap nilai ekstrem dibandingkan rata-rata aritmetika.\n\nRumus Batas Pencilan (IQR):\n- IQR = Q3 - Q1\n- Batas Bawah = Q1 - 1.5 × IQR\n- Batas Atas = Q3 + 1.5 × IQR',
        meetingSchedule: '',
        meetingUrl: '',
      },
      {
        id: 'mod_sd204_02',
        orderIndex: 2,
        title: 'Kelas Daring: Validasi Silang dan Matriks Kebingungan',
        type: 'kelas_live',
        durationMinutes: 55,
        summary: 'Memahami Precision, Recall, dan F1-Score pada dataset tidak seimbang.',
        contentMarkdown:
          'Pada kelas daring minggu ini kita membandingkan akurasi mentah dengan F1-Score ketika proporsi kelas target tidak seimbang (imbalanced dataset).',
        meetingSchedule: 'Rabu · 13:30 – 14:25 WIB',
        meetingUrl: 'https://meet.google.com',
      },
    ],
    quizzes: [
      {
        id: 'quiz_sd204_01',
        title: 'Kuis Pemahaman Metrik Evaluasi Data',
        description: 'Uji pemahaman mengenai statistika deskriptif dan evaluasi model klasifikasi.',
        passingScore: 70,
        durationMinutes: 15,
        questions: [
          {
            id: 'q1',
            type: 'multiple_choice',
            prompt: 'Metrik pemusatan data manakah yang paling tahan terhadap nilai pencilan (outlier) ekstrem?',
            options: ['Median', 'Mean (Rata-rata)', 'Range (Jangkauan)', 'Varians'],
            correctOptionIndex: 0,
            expectedKeywords: [],
            points: 50,
            explanation: 'Median mengambil nilai tengah setelah data diurutkan sehingga tidak mudah tertarik oleh satu atau dua angka ekstrem.',
          },
          {
            id: 'q2',
            type: 'true_false',
            prompt: 'Akurasi tinggi selalu menjamin model bekerja baik pada dataset yang sangat tidak seimbang.',
            options: ['Benar', 'Salah'],
            correctOptionIndex: 1,
            expectedKeywords: [],
            points: 50,
            explanation: 'Salah. Jika 99% data adalah kelas negatif, model yang selalu menebak negatif akan mendapat akurasi 99% namun gagal mendeteksi kasus positif.',
          },
        ],
      },
    ],
    threads: [
      {
        id: 'thr_sd204_01',
        title: 'Kapan kita lebih mengutamakan Recall dibanding Precision?',
        body: 'Dalam konteks deteksi penyakit medis atau deteksi penipuan transaksi, apakah lebih aman meminimalkan False Negative meskipun False Positive sedikit naik?',
        category: 'Diskusi Materi',
        moduleTitle: 'Kelas Daring: Validasi Silang dan Matriks Kebingungan',
        isPinned: false,
      },
    ],
    assignments: [
      {
        id: 'asg_sd204_01',
        title: 'Laporan Eksplorasi Dataset & Deteksi Pencilan (IQR)',
        description:
          'Lampirkan laporan hasil analisis statistika deskriptif beserta grafik boxplot atau catatan identifikasi outlier menggunakan metode IQR.',
        dueDateText: 'Sabtu · 21:00 WIB',
        maxScore: 100,
        allowedFormatsHint: 'PDF, IPYNB, XLSX, atau DOCX (maks. 25 MB)',
      },
    ],
  },
  {
    id: 'ds108_sistem_desain',
    code: 'DS-108',
    title: 'Sistem Desain & Tipografi Digital',
    subtitle: 'Hierarki visual, kisi proporsional, aksesibilitas kontras, dan token desain.',
    description:
      'Kursus studio terapan untuk merancang sistem antarmuka yang konsisten, mudah dibaca, dan memenuhi standar aksesibilitas WCAG AA dengan fondasi tipografi serta tata letak terstruktur.',
    category: 'Desain Sistem',
    coverImage: '/src/assets/images/course_ui_systems_1795682235684.jpg',
    scheduleText: 'Jumat · 10:00 WIB',
    liveSessionTitle: 'Studio Review: Audit Kontras & Skala Tipografi',
    liveSessionUrl: 'https://meet.google.com',
    liveSessionActive: true,
    coursePrice: 149000,
    certificateEnabled: true,
    certificatePrice: 0,
    certificateRequirementMode: 'specific_modules',
    certificateRequiredModuleIds: ['mod_ds108_01'],
    certificateMinModulePercentage: 100,
    certificateMinQuizScore: 0,
    certificateRequireLiveAttendance: false,
    certificateLayout: 'minimal_executive',
    certificateBackgroundStyle: 'slate_editorial',
    certificateBackgroundUrl: '',
    certificateAccentColor: '#0F172A',
    modules: [
      {
        id: 'mod_ds108_01',
        orderIndex: 1,
        title: 'Ritme Spasial dan Skala Tipografi Terukur',
        type: 'video',
        durationMinutes: 22,
        summary: 'Mengatur jarak antar elemen menggunakan kelipatan 4px/8px dan menjaga panjang baris optimal.',
        contentMarkdown:
          'Keterbacaan teks sangat bergantung pada panjang baris (65–75 karakter) dan rasio tinggi baris (1.5–1.7 untuk paragraf).\n\nGunakan font tabular untuk seluruh tabel nilai dan angka statistik agar kolom sejajar rapi secara vertikal.',
        meetingSchedule: '',
        meetingUrl: '',
      },
      {
        id: 'mod_ds108_02',
        orderIndex: 2,
        title: 'Kelas Daring: Aksesibilitas & Pemetaan Warna 60-30-10',
        type: 'kelas_live',
        durationMinutes: 50,
        summary: 'Menerapkan rasio warna 60% kanvas netral, 30% permukaan struktural, dan 10% warna aksen.',
        contentMarkdown:
          'Jangan pernah menyampaikan status penting hanya dengan warna; selalu pasangkan warna dengan label teks atau ikon yang jelas bagi semua pengguna.',
        meetingSchedule: 'Jumat · 10:00 – 10:50 WIB',
        meetingUrl: 'https://meet.google.com',
      },
    ],
    quizzes: [
      {
        id: 'quiz_ds108_01',
        title: 'Evaluasi Prinsip Kontras & Tipografi',
        description: 'Penilaian otomatis mengenai standar WCAG dan aturan komposisi antarmuka.',
        passingScore: 70,
        durationMinutes: 15,
        questions: [
          {
            id: 'q1',
            type: 'multiple_choice',
            prompt: 'Berapa rasio kontras minimum WCAG AA untuk teks ukuran normal terhadap latar belakangnya?',
            options: ['4.5 : 1', '2.0 : 1', '1.5 : 1', '10.0 : 1'],
            correctOptionIndex: 0,
            expectedKeywords: [],
            points: 50,
            explanation: 'Standar WCAG AA mensyaratkan rasio kontras minimal 4.5:1 untuk teks reguler dan 3:1 untuk teks berukuran besar.',
          },
          {
            id: 'q2',
            type: 'short_answer',
            prompt: 'Sebutkan alasan utama mengapa angka pada tabel nilai sebaiknya menggunakan tabular numerals!',
            options: [],
            correctOptionIndex: 0,
            expectedKeywords: ['sejajar', 'lebar', 'kolom', 'angka'],
            points: 50,
            explanation: 'Tabular numerals memastikan setiap digit angka memiliki lebar yang seragam sehingga kolom angka sejajar lurus dari atas ke bawah.',
          },
        ],
      },
    ],
    threads: [
      {
        id: 'thr_ds108_01',
        title: 'Berbagi referensi pasangan font untuk aplikasi akademik',
        body: 'Silakan bagikan kombinasi display font dan body font yang menurut Anda paling nyaman dibaca untuk dokumen panjang dan dasbor nilai.',
        category: 'Diskusi Materi',
        moduleTitle: 'Ritme Spasial dan Skala Tipografi Terukur',
        isPinned: true,
      },
    ],
    assignments: [
      {
        id: 'asg_ds108_01',
        title: 'Audit Kontras & Skala Tipografi Antarmuka',
        description:
          'Kumpulkan berkas presentasi atau ekspor PDF hasil audit kontras WCAG AA untuk halaman kelas daring.',
        dueDateText: 'Jumat · 18:00 WIB',
        maxScore: 100,
        allowedFormatsHint: 'PDF, FIG, atau PNG (maks. 25 MB)',
      },
    ],
  },
];

export async function seedSampleCatalog(user: User): Promise<void> {
  const courseBatch = writeBatch(db);
  const childrenBatch = writeBatch(db);
  const instructorName = (user.displayName || 'Pengajar Akademik').slice(0, 100);

  for (const spec of SAMPLE_COURSES) {
    const isPaid = spec.coursePrice > 0;
    const courseRef = doc(db, 'courses', spec.id);
    courseBatch.set(courseRef, {
      id: spec.id,
      code: spec.code,
      title: spec.title,
      subtitle: spec.subtitle,
      description: spec.description,
      category: spec.category,
      instructorId: user.uid,
      instructorName,
      coverImage: spec.coverImage,
      scheduleText: spec.scheduleText,
      liveSessionTitle: spec.liveSessionTitle,
      liveSessionUrl: isPaid ? '' : spec.liveSessionUrl,
      liveSessionActive: spec.liveSessionActive,
      visibility: 'public',
      moduleCount: spec.modules.length,
      quizCount: spec.quizzes.length,
      coursePrice: spec.coursePrice,
      certificateEnabled: spec.certificateEnabled,
      certificatePrice: spec.certificatePrice,
      certificateRequirementMode: spec.certificateRequirementMode,
      certificateRequiredModuleIds: spec.certificateRequiredModuleIds,
      certificateMinModulePercentage: spec.certificateMinModulePercentage,
      certificateMinQuizScore: spec.certificateMinQuizScore,
      certificateRequireLiveAttendance: spec.certificateRequireLiveAttendance,
      certificateLayout: spec.certificateLayout,
      certificateBackgroundStyle: spec.certificateBackgroundStyle,
      certificateBackgroundUrl: spec.certificateBackgroundUrl,
      certificateAccentColor: spec.certificateAccentColor,
      approvalStatus: 'approved',
      approvalNote: 'Katalog contoh bawaan platform',
      approvedByEmail: (user.email || '').trim().toLowerCase().slice(0, 200),
      approvedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Auto-enroll creator on free courses only; paid course stays locked for testing
    if (!isPaid) {
      const enrollRef = doc(db, 'courses', spec.id, 'enrollments', user.uid);
      childrenBatch.set(enrollRef, {
        courseId: spec.id,
        userId: user.uid,
        instructorId: user.uid,
        studentName: instructorName,
        status: 'active',
        completedModuleIds: [spec.modules[0].id],
        attendedSessions: [],
        enrolledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const mod of spec.modules) {
      const modRef = doc(db, 'courses', spec.id, 'modules', mod.id);
      childrenBatch.set(modRef, {
        id: mod.id,
        courseId: spec.id,
        instructorId: user.uid,
        orderIndex: mod.orderIndex,
        title: mod.title,
        type: mod.type,
        durationMinutes: mod.durationMinutes,
        summary: mod.summary,
        contentMarkdown: isPaid
          ? 'Materi lengkap dikunci di server hingga pembayaran kelas melalui Xendit terverifikasi.'
          : mod.contentMarkdown,
        meetingSchedule: mod.meetingSchedule,
        meetingUrl: isPaid ? '' : mod.meetingUrl,
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const quiz of spec.quizzes) {
      const quizRef = doc(db, 'courses', spec.id, 'quizzes', quiz.id);
      childrenBatch.set(quizRef, {
        id: quiz.id,
        courseId: spec.id,
        instructorId: user.uid,
        title: quiz.title,
        description: quiz.description,
        passingScore: quiz.passingScore,
        durationMinutes: quiz.durationMinutes,
        isPublic: true,
        questions: quiz.questions,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const thr of spec.threads) {
      const thrRef = doc(db, 'courses', spec.id, 'threads', thr.id);
      childrenBatch.set(thrRef, {
        id: thr.id,
        courseId: spec.id,
        instructorId: user.uid,
        authorId: user.uid,
        authorName: instructorName,
        title: thr.title,
        body: thr.body,
        category: thr.category,
        moduleTitle: thr.moduleTitle,
        isPinned: thr.isPinned,
        isResolved: false,
        isPublic: true,
        replyCount: 0,
        upvoterIds: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const asg of spec.assignments) {
      const asgRef = doc(db, 'courses', spec.id, 'assignments', asg.id);
      childrenBatch.set(asgRef, {
        id: asg.id,
        courseId: spec.id,
        instructorId: user.uid,
        title: asg.title,
        description: asg.description,
        dueDateText: asg.dueDateText,
        maxScore: asg.maxScore,
        allowedFormatsHint: asg.allowedFormatsHint,
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await courseBatch.commit();
    await childrenBatch.commit();

    // Sync policies and protected paid module content to backend server
    for (const spec of SAMPLE_COURSES) {
      await syncCoursePolicyToServer(
        user,
        {
          id: spec.id,
          code: spec.code,
          title: spec.title,
          coursePrice: spec.coursePrice,
          certificateEnabled: spec.certificateEnabled,
          certificatePrice: spec.certificatePrice,
          certificateRequirementMode: spec.certificateRequirementMode,
          certificateRequiredModuleIds: spec.certificateRequiredModuleIds,
          certificateMinModulePercentage: spec.certificateMinModulePercentage,
          certificateMinQuizScore: spec.certificateMinQuizScore,
          certificateRequireLiveAttendance: spec.certificateRequireLiveAttendance,
          liveSessionUrl: spec.liveSessionUrl,
        },
        spec.modules.map((m) => ({
          id: m.id,
          contentMarkdown: m.contentMarkdown,
          meetingUrl: m.meetingUrl,
        }))
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'courses/seed');
  }
}
