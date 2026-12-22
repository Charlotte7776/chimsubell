import { createHash, timingSafeEqual } from 'node:crypto';
import { validReportRequestRef, reportStatus, type CitizenReport, type ReportReceipt } from '../domain/operations';

export class ReportReceiptError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export const receiptHash = (value: string) => createHash('sha256').update(value).digest('hex');
export function requestCredentials(value: unknown) {
  if (!validReportRequestRef(value)) throw new ReportReceiptError(400, 'receipt_credentials_required', '접수 확인 정보가 필요합니다. 앱을 새로고침한 뒤 다시 확인해 주세요.');
  return { requestId: value.requestId, receiptToken: value.receiptToken };
}
export const receiptNotFound = () => new ReportReceiptError(404, 'receipt_not_found', '이 기기의 조회 정보에 해당하는 접수 기록을 확인할 수 없습니다.');
export function ownsReceipt(report: CitizenReport, token: string) {
  const stored = report.submission?.tokenHash;
  return !!stored && /^[a-f0-9]{64}$/.test(stored) && timingSafeEqual(Buffer.from(stored, 'hex'), Buffer.from(receiptHash(token), 'hex'));
}
export function receiptView(report: CitizenReport, now: number): ReportReceipt {
  return { id: report.id, state: reportStatus(report, now), receivedAt: report.receivedAt, expiresAt: report.expiresAt,
    ...(report.reviewedAt ? { reviewedAt: report.reviewedAt } : {}) };
}
