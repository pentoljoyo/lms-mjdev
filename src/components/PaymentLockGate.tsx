import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Lock,
  RefreshCw,
} from 'lucide-react';
import { Course, PaymentRecordClient } from '../types/lms';
import { formatIdr } from '../utils/formatCurrency';
import { createXenditInvoice, verifyXenditPayment } from '../services/paymentApi';

interface PaymentLockGateProps {
  user: User;
  course: Course;
  paymentType: 'course' | 'certificate';
  amount: number;
  pendingPayments: PaymentRecordClient[];
  xenditConfigured: boolean;
  onPaymentVerified: () => Promise<void>;
}

export const PaymentLockGate: React.FC<PaymentLockGateProps> = ({
  user,
  course,
  paymentType,
  amount,
  pendingPayments,
  xenditConfigured,
  onPaymentVerified,
}) => {
  const [creating, setCreating] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [activeInvoice, setActiveInvoice] = useState<{
    externalId: string;
    invoiceUrl: string;
    amount: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const latestPending =
    activeInvoice ||
    pendingPayments.find((p) => p.paymentType === paymentType && p.status === 'PENDING') ||
    null;

  const isCourseGate = paymentType === 'course';

  const handleCreateInvoice = async () => {
    setErrorMsg('');
    setInfoMsg('');
    setCreating(true);
    try {
      const created = await createXenditInvoice(user, {
        courseId: course.id,
        courseCode: course.code,
        courseTitle: course.title,
        paymentType,
        amount,
      });
      setActiveInvoice({
        externalId: created.externalId,
        invoiceUrl: created.invoiceUrl,
        amount: created.amount,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat tagihan Xendit.');
    } finally {
      setCreating(false);
    }
  };

  const handleVerifyPayment = async (externalId: string) => {
    setErrorMsg('');
    setInfoMsg('');
    setVerifyingId(externalId);
    try {
      const result = await verifyXenditPayment(user, externalId);
      if (result.paid) {
        setInfoMsg('Pembayaran terverifikasi lunas. Akses sedang dibuka...');
        await onPaymentVerified();
      } else {
        setInfoMsg(
          `Status tagihan saat ini: ${result.status || 'MENUNGGU PEMBAYARAN'}. Silakan selesaikan pembayaran melalui tautan Xendit lalu periksa kembali.`
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memeriksa status pembayaran Xendit.'
      );
    } finally {
      setVerifyingId(null);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-700">
            <Lock className="w-4 h-4" />
            <span>
              {isCourseGate
                ? 'Akses Kelas Berbayar Terkunci'
                : 'Sertifikat Berbayar Perlu Pelunasan'}
            </span>
          </div>

          <h2 className="font-display text-2xl font-bold text-slate-900">
            {isCourseGate
              ? `Buka Akses Penuh Kelas ${course.code}`
              : `Terbitkan Sertifikat Kelulusan ${course.code}`}
          </h2>

          <p className="text-sm text-slate-600 leading-relaxed">
            {isCourseGate
              ? 'Kelas ini merupakan kelas berbayar. Materi pembelajaran, tautan sesi daring langsung, kuis penilaian otomatis, dan forum diskusi akan terbuka otomatis setelah pembayaran Anda terverifikasi melalui Xendit.'
              : 'Selamat! Seluruh prasyarat modul dan evaluasi telah Anda penuhi. Selesaikan pembayaran biaya penerbitan sertifikat melalui Xendit untuk mengaktifkan dan mengunduh sertifikat resmi.'}
          </p>
        </div>

        <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 min-w-[240px] space-y-1">
          <p className="text-xs text-slate-500">
            {isCourseGate ? 'Biaya Akses Kelas' : 'Biaya Sertifikat'}
          </p>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatIdr(amount)}
          </p>
          <p className="text-xs text-slate-500">Pembayaran resmi via Xendit (IDR)</p>
        </div>
      </div>

      {!xenditConfigured && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1">
          <p className="font-semibold">Konfigurasi Gateway Xendit Diperlukan</p>
          <p>
            Variabel server <span className="font-mono">XENDIT_SECRET_KEY</span> belum
            ditambahkan pada menu Secrets. Tambahkan kunci API Xendit (mode sandbox/produksi)
            dan <span className="font-mono">XENDIT_WEBHOOK_TOKEN</span> agar pembuatan tagihan
            pembayaran aktif.
          </p>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5 text-xs text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {infoMsg && (
        <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-lg flex items-start gap-2.5 text-xs text-blue-800">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{infoMsg}</span>
        </div>
      )}

      {latestPending ? (
        <div className="border border-slate-200 rounded-xl p-5 bg-slate-50/70 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-800">
                Tagihan Xendit Menunggu Pembayaran
              </p>
              <p className="text-xs font-mono text-slate-500 mt-0.5 break-all">
                ID Referensi: {latestPending.externalId} · {formatIdr(latestPending.amount)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <a
                href={latestPending.invoiceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <CreditCard className="w-3.5 h-3.5" />
                Lanjutkan Bayar di Xendit
                <ExternalLink className="w-3.5 h-3.5" />
              </a>

              <button
                type="button"
                disabled={verifyingId === latestPending.externalId}
                onClick={() => handleVerifyPayment(latestPending.externalId)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    verifyingId === latestPending.externalId ? 'animate-spin' : ''
                  }`}
                />
                {verifyingId === latestPending.externalId
                  ? 'Memeriksa...'
                  : 'Verifikasi Status Pembayaran'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={creating}
            onClick={handleCreateInvoice}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <CreditCard className="w-4 h-4" />
            {creating
              ? 'Membuat Tagihan Xendit...'
              : `Bayar ${formatIdr(amount)} via Xendit`}
          </button>
        </div>
      )}
    </section>
  );
};
