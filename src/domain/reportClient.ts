import { OPERATIONS_POLICY, validReportRequestRef, type ReportReceipt, type ReportRequestRef } from './operations';

export const RECEIPT_STORAGE_KEY = 'rainpath:report-receipt:v1';
// A legacy server accepts /reports but ignores idempotency metadata. A distinct
// path prevents a new client from silently creating duplicates after rollback.
export const REPORT_SUBMISSION_PATH = '/api/reports/v1';
type ReceiptStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export interface ReportInput {
  attachments?: import('./reportMedia').ReportMediaUpload[];
  type: string; description: string; observedAt: string; lat: number; lng: number; consent: boolean;
}
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
export function createReportRequest(cryptoSource: Pick<Crypto, 'getRandomValues'> = globalThis.crypto, now = Date.now()): ReportRequestRef {
  if (!cryptoSource?.getRandomValues) throw new Error('이 환경에서는 안전한 접수 확인 정보를 만들 수 없습니다. HTTPS 앱에서 다시 확인해 주세요.');
  return { requestId: hex(cryptoSource.getRandomValues(new Uint8Array(16))),
    receiptToken: hex(cryptoSource.getRandomValues(new Uint8Array(32))), createdAt: new Date(now).toISOString() };
}
function validStoredRef(value: unknown, now: number): value is ReportRequestRef {
  if (!validReportRequestRef(value) || typeof value.createdAt !== 'string') return false;
  const at = Date.parse(value.createdAt);
  return Number.isFinite(at) && at <= now + OPERATIONS_POLICY.deliveryClockSkewMs && now - at < OPERATIONS_POLICY.retentionDays * 86400000;
}
export function readReceiptRef(storage: ReceiptStorage, now = Date.now()): ReportRequestRef | null {
  const raw = storage.getItem(RECEIPT_STORAGE_KEY);
  if (!raw) return null;
  let value: unknown;
  try { value = raw.length <= 512 ? JSON.parse(raw) : null; } catch { value = null; }
  if (!validStoredRef(value, now)) { storage.removeItem(RECEIPT_STORAGE_KEY); return null; }
  return { requestId: value.requestId, receiptToken: value.receiptToken, createdAt: value.createdAt };
}
export function saveReceiptRef(storage: ReceiptStorage, value: ReportRequestRef, now = Date.now()) {
  if (!validStoredRef(value, now)) throw new Error('접수 확인 정보의 유효기간을 확인하세요.');
  // Only opaque lookup credentials: no location, report text or name is saved.
  const serialized = JSON.stringify({ requestId: value.requestId, receiptToken: value.receiptToken, createdAt: value.createdAt });
  storage.setItem(RECEIPT_STORAGE_KEY, serialized);
  if (storage.getItem(RECEIPT_STORAGE_KEY) !== serialized) throw new Error('이 기기에 접수 확인 정보를 저장할 수 없습니다. 저장 설정을 확인해 주세요.');
}
export const forgetReceiptRef = (storage: ReceiptStorage) => storage.removeItem(RECEIPT_STORAGE_KEY);
export class ReceiptApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export function validReceipt(value: any): value is ReportReceipt {
  return !!value && typeof value.id === 'string' && value.id.length > 0 && value.id.length <= 100 &&
    ['pending','approved','rejected','withdrawn','expired'].includes(value.state) &&
    Number.isFinite(Date.parse(value.receivedAt)) && Number.isFinite(Date.parse(value.expiresAt)) &&
    (value.reviewedAt === undefined || Number.isFinite(Date.parse(value.reviewedAt)));
}
async function receiptRequest(path: string, body: unknown, fetcher: typeof fetch): Promise<ReportReceipt> {
  const response = await fetcher(path, { method: 'POST', headers: { 'Content-Type':'application/json', 'X-RainPath-Action':'1' },
    credentials:'same-origin', cache:'no-store', signal:AbortSignal.timeout(15000), body:JSON.stringify(body) });
  let result: any;
  try { result = await response.json(); } catch { throw new Error('접수 여부를 확인할 수 없습니다. 같은 요청의 접수 상태를 먼저 조회해 주세요.'); }
  if (!response.ok) {
    if([REPORT_SUBMISSION_PATH,'/api/reports/v2'].includes(path)&&response.status===404)throw new ReceiptApiError(404,'report_protocol_unavailable','앱과 서버의 제보 버전이 일치하지 않습니다. 자동으로 다른 경로에 재전송하지 않습니다. 잠시 후 앱을 새로고침하고 접수 상태부터 확인해 주세요.');
    throw new ReceiptApiError(response.status, result.code ?? 'request_failed', result.message ?? '접수 상태를 확인할 수 없습니다.');
  }
  if (!validReceipt(result)) throw new Error('접수 응답 형식을 확인할 수 없습니다. 중복 전송하지 말고 접수 상태를 다시 조회해 주세요.');
  return { id:result.id,state:result.state,receivedAt:result.receivedAt,expiresAt:result.expiresAt,
    ...(result.reviewedAt ? {reviewedAt:result.reviewedAt} : {}) };
}
export const sendReport = (body: ReportInput, ref: ReportRequestRef, fetcher: typeof fetch = fetch) =>
  receiptRequest(body.attachments?.length?'/api/reports/v2':REPORT_SUBMISSION_PATH, { ...body, requestId:ref.requestId, receiptToken:ref.receiptToken }, fetcher);
export const lookupReceipt = (ref: ReportRequestRef, fetcher: typeof fetch = fetch) =>
  receiptRequest('/api/reports/receipt', { requestId:ref.requestId, receiptToken:ref.receiptToken }, fetcher);
export const receiptLabels: Record<ReportReceipt['state'],string> = {
  pending:'검토 대기',approved:'운영자 승인',rejected:'반려',withdrawn:'철회',expired:'유효기간 종료',
};
