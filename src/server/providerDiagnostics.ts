import { randomUUID } from 'node:crypto';
import { appendFile, chmod, lstat, mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';

export const DIAGNOSTIC_STAGES = ['configuration','budget','request','body','decode','validation','source_deadline'] as const;
export const DIAGNOSTIC_CODES = ['ok','configuration_missing','daily_limit','budget_unavailable','timeout','network','tls','http_error','invalid_json','invalid_payload','api_result','missing_observation','invalid_observation','forecast_unavailable','no_grid','product_unavailable','source_deadline','unexpected'] as const;
export const NETWORK_CODES = ['ENOTFOUND','EAI_AGAIN','ECONNRESET','ECONNREFUSED','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE','DEPTH_ZERO_SELF_SIGNED_CERT'] as const;
export type DiagnosticSource = 'weather' | 'radar';
export type DiagnosticOperation = 'observation' | 'forecast' | 'radar_grid' | 'source';
export type DiagnosticCode = typeof DIAGNOSTIC_CODES[number];
export interface ProviderDiagnostic {
  version: 1; requestId: string; at: string; source: DiagnosticSource; operation: DiagnosticOperation;
  stage: typeof DIAGNOSTIC_STAGES[number]; outcome: 'success' | 'failure' | 'partial'; code: DiagnosticCode;
  elapsedMs: number; timeoutMs: number; httpStatus?: number; resultCode?: string;
  networkCode?: typeof NETWORK_CODES[number]; responseKind?: 'json' | 'binary' | 'html' | 'xml' | 'text' | 'unknown'; byteCount?: number;
}
export type DiagnosticSink = (entry: ProviderDiagnostic) => Promise<unknown> | unknown;
const boundedNumber = (v: unknown, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;

// Explicit projection, not redaction of arbitrary error messages. Never persist
// URLs, coordinates, grid IDs, response bodies, headers, credentials or causes.
export function safeDiagnostic(value: unknown): ProviderDiagnostic | undefined {
  const v = value as ProviderDiagnostic;
  if (!v || v.version !== 1 || !['weather','radar'].includes(v.source) || !['observation','forecast','radar_grid','source'].includes(v.operation) ||
      v.source === 'weather' && v.operation === 'radar_grid' || v.source === 'radar' && ['observation','forecast'].includes(v.operation) ||
      !DIAGNOSTIC_STAGES.includes(v.stage) || !DIAGNOSTIC_CODES.includes(v.code) || !['success','failure','partial'].includes(v.outcome) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.requestId ?? '') ||
      typeof v.at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v.at) || !Number.isFinite(Date.parse(v.at)) ||
      !boundedNumber(v.elapsedMs, 600000) || !boundedNumber(v.timeoutMs, 600000)) return;
  return { version:1, requestId:v.requestId, at:v.at, source:v.source, operation:v.operation, stage:v.stage,
    outcome:v.outcome, code:v.code, elapsedMs:Math.round(v.elapsedMs), timeoutMs:Math.round(v.timeoutMs),
    ...(Number.isInteger(v.httpStatus) && v.httpStatus! >= 100 && v.httpStatus! <= 599 ? {httpStatus:v.httpStatus}:{}),
    ...(typeof v.resultCode === 'string' && /^\d{1,3}$/.test(v.resultCode) ? {resultCode:v.resultCode}:{}),
    ...(NETWORK_CODES.includes(v.networkCode!) ? {networkCode:v.networkCode}:{}),
    ...(['json','binary','html','xml','text','unknown'].includes(v.responseKind!) ? {responseKind:v.responseKind}:{}),
    ...(boundedNumber(v.byteCount, 1000000000) ? {byteCount:Math.round(v.byteCount!)}:{}) };
}
export class ProviderFailure extends Error {
  constructor(public diagnostic: ProviderDiagnostic) { super('제공기관 자료 확인 실패 (' + diagnostic.code + ')'); this.name = 'ProviderFailure'; }
}
export class LiveSourceDeadline extends Error {
  constructor(public source: string, public timeoutMs: number) { super('기관별 응답 제한시간 초과. 이 자료의 판단을 보류합니다.'); this.name = 'LiveSourceDeadline'; }
}
export function sourceDeadlineDiagnostic(error: LiveSourceDeadline, at = Date.now()): ProviderDiagnostic | undefined {
  if (error.source !== 'weather' && error.source !== 'radar') return;
  return safeDiagnostic({ version:1, requestId:randomUUID(), at:new Date(at).toISOString(), source:error.source,
    operation:'source', stage:'source_deadline', outcome:'failure', code:'source_deadline', elapsedMs:error.timeoutMs, timeoutMs:error.timeoutMs });
}

export class DiagnosticJournal {
  private serial: Promise<unknown> = Promise.resolve();
  private pending = 0;
  constructor(private directory: string, private maxBytes = 512 * 1024, private warn = () => console.warn('Provider diagnostic persistence unavailable; details withheld.')) {}
  record = (entry: ProviderDiagnostic): Promise<boolean> => {
    const safe = safeDiagnostic(entry);
    if (!safe || this.pending >= 100) { this.warn(); return Promise.resolve(false); }
    this.pending++;
    const operation = this.serial.then(async () => {
      await mkdir(this.directory, {recursive:true,mode:0o700});
      if (!(await lstat(this.directory)).isDirectory() || (await lstat(this.directory)).isSymbolicLink()) throw new Error('Invalid journal destination');
      await chmod(this.directory, 0o700);
      const path = join(this.directory,'events.jsonl'), line = JSON.stringify(safe) + '\n';
      let size = 0;
      try { const info = await lstat(path); if(!info.isFile() || info.isSymbolicLink()) throw new Error('Invalid journal file'); size = info.size; }
      catch(error) { if((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      if (size && size + Buffer.byteLength(line) > this.maxBytes) {
        await rm(path+'.2',{force:true});
        await rename(path+'.1',path+'.2').catch(error => {if(error.code !== 'ENOENT') throw error;});
        await rename(path,path+'.1');
      }
      await appendFile(path,line,{mode:0o600}); await chmod(path,0o600); return true;
    });
    this.serial = operation.catch(()=>{});
    return operation.catch(()=>{this.warn();return false;}).finally(()=>{this.pending--;});
  };
}

interface DiagnosticContext {
  record: ProviderDiagnostic;
  stage: (stage: ProviderDiagnostic['stage']) => void;
  fail: (code: DiagnosticCode) => never;
  partial: (code: DiagnosticCode) => void;
}
export class DiagnosticClient {
  constructor(private reserve: (source: DiagnosticSource) => Promise<void>, private sink: DiagnosticSink,
    private fetcher: typeof fetch = fetch, private clock = Date.now) {}
  async read<T>(source: DiagnosticSource, operation: DiagnosticOperation, createUrl: () => URL,
    format: 'json' | 'binary', timeoutMs: number, validate: (value: any, context: DiagnosticContext) => T) {
    const started = this.clock();
    const record: ProviderDiagnostic = {version:1,requestId:randomUUID(),at:new Date(started).toISOString(),source,operation,
      stage:'configuration',outcome:'success',code:'ok',elapsedMs:0,timeoutMs};
    let signal: AbortSignal | undefined;
    const context: DiagnosticContext = { record, stage:stage=>{record.stage=stage;},
      fail:code=>{record.code=code;throw new ProviderFailure(record);}, partial:code=>{record.outcome='partial';record.code=code;} };
    let result: T | undefined, failed = false;
    try {
      const url = createUrl();
      context.stage('budget'); await this.reserve(source);
      context.stage('request'); signal = AbortSignal.timeout(timeoutMs);
      const response = await this.fetcher(url,{signal,redirect:'error'});
      record.httpStatus=response.status;
      if (!response.ok) {await response.body?.cancel().catch(()=>{});context.fail('http_error');}
      context.stage('body');
      const bytes = new Uint8Array(await response.arrayBuffer()); record.byteCount=bytes.length;
      const kind = response.headers.get('content-type') ?? '';
      record.responseKind = /json/i.test(kind)?'json':/html/i.test(kind)?'html':/xml/i.test(kind)?'xml':/octet-stream|binary/i.test(kind)?'binary':/text/i.test(kind)?'text':'unknown';
      context.stage('decode');
      let value: any = bytes;
      if (format === 'json') {
        const text = new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/^\uFEFF/,'');
        if (/^\s*</.test(text)) record.responseKind = /^\s*(?:<!doctype\s+html|<html)/i.test(text)?'html':'xml';
        try { value=JSON.parse(text); } catch { context.fail('invalid_json'); }
      }
      context.stage('validation'); result = validate(value,context);
    } catch(error) {
      failed=true; record.outcome='failure';
      if (!(error instanceof ProviderFailure)) {
        const candidate = error as {name?:string;code?:string;cause?:{code?:string};message?:string};
        const network = candidate?.cause?.code ?? candidate?.code;
        if (NETWORK_CODES.includes(network as any)) record.networkCode=network as ProviderDiagnostic['networkCode'];
        record.code = signal?.aborted || candidate?.name === 'TimeoutError' || ['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(network??'') ? 'timeout'
          : record.networkCode?.includes('CERT') || record.networkCode?.includes('VERIFY') || record.networkCode?.includes('SELF_SIGNED') ? 'tls'
          : record.stage === 'configuration' ? 'configuration_missing'
          : record.stage === 'budget' ? candidate?.message === '시연 서버의 제공기관 일일 호출 제한에 도달했습니다. 새 자료 수신이 보류됩니다.' ? 'daily_limit':'budget_unavailable'
          : record.stage === 'request' || record.stage === 'body' ? 'network'
          : record.stage === 'decode' ? 'invalid_json'
          : candidate?.message === '기상청 강수 관측값이 없거나 중복되어 확인을 보류합니다.' ? 'missing_observation'
          : candidate?.message === '기상청 강수 관측값 또는 원본 시각이 유효하지 않습니다.' ? 'invalid_observation'
          : 'invalid_payload';
      }
    }
    record.elapsedMs=Math.max(0,Math.min(600000,Math.round(this.clock()-started)));
    const safe=safeDiagnostic(record)!;
    try { await this.sink(safe); } catch { /* Telemetry failure never converts a valid observation into zero or changes API budgets. */ }
    if (failed) throw new ProviderFailure(safe);
    return {value:result!,diagnostic:safe};
  }
}
