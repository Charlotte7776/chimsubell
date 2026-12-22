import {ReportMediaStore} from './reportMediaStore';
import { json, Router, type RequestHandler } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { OperationsStore } from './operationsStore';
import type { IncidentStore } from './incidentStore';
import { RequestWindow, eventLimit } from './limits';
import { validPoint } from '../domain/routing';
import { ReportReceiptError } from './reportReceipts';
import { OperationInputError,OperationUnavailableError } from './operationErrors';
import { draftSummary } from './reportSummaryDraft';
import { draftDailyReport } from './dailyReportDraft';
import { draftIncidentReport } from './incidentReportDraft';
import { cleanDemoIncident, ruleIncidentReport } from '../domain/incidentReport';
import { kstDay, type Incident } from '../domain/incidentRules';
import { clusterSignals, type Signal } from '../domain/signalClusters';
import { summarizeClusters } from './clusterSummary';
import { geojeDemoSignals, GEOJE_DEMO_NOTE } from '../control/geojeClusterDemo';
import { camerasNear, cameraClip, knownCamera } from './itsCctv';
import { imageFromDataUrl, judgeCctvFrame, previousFrame, rememberFrame } from './cctvJudge';
import { readBaseline, saveBaseline, baselineInfo } from './cctvBaseline';
import { summarizeSituation } from './situationBrief';
import { riskOpinion } from './riskOpinion';
import { publicIncidentSnapshot } from '../domain/publicIncidents';
import { cleanFacts } from '../domain/situationBrief';

export function createOperationsRouter(store: OperationsStore, options: { publicOrigin: string; operatorToken?: string; mediaStore?:ReportMediaStore; incidents?:IncidentStore; refreshIncidents?:()=>Promise<unknown>; intakeReports?:()=>Promise<unknown>; previewAlertPlaces?:(text:string,regions:string[])=>Promise<unknown>; facilityChecks?:(incident:Incident)=>Promise<unknown> }) {
  // 11-11 제보 접수·검토 직후 사건 보드에 바로 반영. 실패해도 제보 접수 자체는 완료로 응답한다.
  const intake=async()=>{await options.intakeReports?.().catch(()=>console.warn('Report incident intake failed; next board refresh retries.'));await options.incidents?.expireAuto().catch(()=>console.warn('Auto incident expiry failed; next refresh retries.'));};
  // 11-24 부하 시험: 이 라우터는 /api 전체를 거치므로 접속 주소 5,000개 상한이 다른 조회까지 429로 막았다 → 5만.
  const router = Router(), limits = new RequestWindow(50_000), media=options.mediaStore??new ReportMediaStore(store);
  const jsonError = (status: number, message: string, response: any) => response.status(status).json({ok:false,message});
  router.use((_request,response,next) => { response.set('Cache-Control','no-store'); next(); });
  router.use((request,response,next) => {
    // Express routes are case-insensitive and tolerate a trailing slash. Their
    // aliases must not accidentally create separate rate-limit buckets.
    const normalizedPath=request.path.toLowerCase().replace(/\/+$/,'')||'/';
    const intake=['/reports','/reports/v1','/reports/v2'].includes(normalizedPath);
    // 12/15 행사 날: 조회 60→600, 저장·AI 20→150, 접수증 10→30. 실제 제보 접수(3)는 그대로.
    const limit = request.method === 'GET' ? eventLimit(60,600) : intake ? 3 : normalizedPath === '/reports/receipt' ? eventLimit(10,30) : eventLimit(20,150);
    if (!limits.allow(request.ip + ':' + (intake?'/reports':normalizedPath),limit)) { response.set('Retry-After','60'); return jsonError(429,'요청이 많습니다. 1분 뒤 다시 시도하세요.',response); }
    if (request.method !== 'GET' && (request.get('Origin') !== options.publicOrigin || request.get('X-RainPath-Action') !== '1' || !request.is('application/json') || request.get('Sec-Fetch-Site') === 'cross-site')) return jsonError(403,'동일 RainPath 화면에서 요청해 주세요.',response);
    next();
  });
  router.use('/operator',(request,response,next) => {
    const expected = options.operatorToken;
    if (!expected || expected.length < 32) return jsonError(503,'운영자 인증이 설정되지 않아 검토 기능이 잠겨 있습니다.',response);
    const authorization = request.get('Authorization') ?? '', supplied = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const hash = (s: string) => createHash('sha256').update(s).digest();
    if (!supplied || !timingSafeEqual(hash(supplied),hash(expected))) return jsonError(401,'운영자 인증이 필요합니다.',response);
    next();
  });
  const run = (fn: RequestHandler): RequestHandler => (request,response,next) => {
    Promise.resolve(fn(request,response,next)).catch(error => {
      if (error instanceof ReportReceiptError) return response.status(error.status).json({ok:false,code:error.code,message:error.message});
      if(error instanceof OperationInputError)return jsonError(400,error.message,response);
      if(error instanceof OperationUnavailableError)return jsonError(503,error.message,response);
      return jsonError(503,'요청을 처리하지 못했습니다. 접수·저장 여부를 확인한 뒤 다시 시도해 주세요.',response);
    });
  };
  // 11-23 관제 AI 상황 요약. 실데이터 상황판은 로그인 없이 보이므로 공개 경로(같은 화면 확인·IP 1분 20회·10분 캐시·서버 시간당 60회).
  router.post('/situation-brief',run(async(request,response) => {
    const facts = cleanFacts(request.body?.facts);
    if (!facts) return jsonError(400,'상황 자료를 확인하세요.',response);
    response.json({ ok: true, brief: await summarizeSituation(facts), checkedAt: new Date().toISOString() });
  }));
  // 12-07 관제 AI 의견(규칙 단계·점수는 AI에게 보내지 않음). 공개 경로 조건은 상황 요약과 같다.
  router.post('/risk-opinion',run(async(request,response) => {
    const facts = cleanFacts(request.body?.facts);
    if (!facts) return jsonError(400,'상황 자료를 확인하세요.',response);
    response.json({ ok: true, ...(await riskOpinion(facts)), checkedAt: new Date().toISOString() });
  }));
  // 11-19 관제 묶음 분석: 거제 시연(고정 시연 자료만, 결과 캐시 → AI 호출은 서버당 한 번)과 운영자용(로그인 필요).
  let geojeDemoCache: { at: number; body: unknown } | null = null;
  router.get('/demo/geoje-clusters',run(async(_request,response) => {
    if (!geojeDemoCache || Date.now() - geojeDemoCache.at > 6 * 3600_000) {
      const now = Date.now(), clusters = clusterSignals(geojeDemoSignals(now), now);
      geojeDemoCache = { at: now, body: { ok: true, note: GEOJE_DEMO_NOTE, summaries: await summarizeClusters(clusters) } };
    }
    response.json(geojeDemoCache.body);
  }));
  // 11-27 묶음 AI 정리는 관리자 키 없이도(심사·견학). 입력은 공개 재난문자·승인 제보뿐. 같은 묶음은 10분 재사용, 공개 경로는 서버 전체 시간당 120회.
  const clusterCache = new Map<string,{at:number;body:unknown}>(); let clusterHour = {start:0,count:0};
  const clusterSummary = (capped: boolean): RequestHandler => run(async(request,response) => {
    const raw = Array.isArray(request.body?.signals) ? request.body.signals.slice(0, 60) : null;
    if (!raw) return jsonError(400,'묶음 자료를 확인하세요.',response);
    const signals: Signal[] = raw.filter((s: any) => s && typeof s.id === 'string' && ['report','alert'].includes(s.kind) && typeof s.at === 'string' && Number.isFinite(Date.parse(s.at)) && validPoint({lat:Number(s.lat),lng:Number(s.lng)}) && typeof s.label === 'string' && typeof s.text === 'string')
      .map((s: any) => ({ id: String(s.id).slice(0, 80), kind: s.kind, at: s.at, lat: Number(s.lat), lng: Number(s.lng), label: String(s.label).slice(0, 20), text: String(s.text).slice(0, 300), ...(typeof s.place === 'string' ? { place: s.place.slice(0, 40) } : {}), ...(Number.isInteger(s.photos) ? { photos: Math.min(10, s.photos) } : {}) }));
    const key = createHash('sha256').update(JSON.stringify(signals)).digest('hex'), hit = clusterCache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60_000) return response.json(hit.body);
    if (capped) {
      if (Date.now() - clusterHour.start > 3600_000) clusterHour = {start:Date.now(),count:0};
      if (clusterHour.count >= eventLimit(120,400)) return jsonError(429,'AI 정리 한도에 도달했습니다. 잠시 뒤 다시 시도하세요.',response);
      clusterHour.count++;
    }
    const body = { ok: true, summaries: await summarizeClusters(clusterSignals(signals)) };
    clusterCache.set(key, {at:Date.now(), body}); if (clusterCache.size > 200) clusterCache.delete(clusterCache.keys().next().value!);
    response.json(body);
  });
  router.post('/operator/clusters/summary', clusterSummary(false));
  router.post('/clusters/summary', clusterSummary(true));
  // 11-20 대피시설 주변 도로 CCTV(ITS). 목록·영상은 공개 교통 CCTV라 누구나, AI 판독은 운영자(또는 거제 시연 제한).
  router.get('/cctv/near',run(async(request,response) => {
    const point = {lat:Number(request.query.lat),lng:Number(request.query.lng)};
    if (!validPoint(point)) return jsonError(400,'조회 위치를 확인하세요.',response);
    const near = await camerasNear(point).catch(()=>({enabled:true as const,items:[],unavailable:true}));
    response.json({ok:true,...near,items:near.items.map(c=>({...c,baselineAt:baselineInfo(c.id)?.savedAt??null}))});
  }));
  router.get('/cctv/clip/:id',run(async(request,response) => {
    const id = String(request.params.id);
    if (!/^[0-9a-f]{16}$/.test(id)) return jsonError(400,'카메라를 확인하세요.',response);
    const clip = await cameraClip(id).catch(()=>null);
    if (!clip) return jsonError(503,'CCTV 영상을 받지 못했습니다. 잠시 뒤 다시 시도하세요.',response);
    response.set('Content-Type',clip.type).send(clip.body);
  }));
  const judge = async (request:any,response:any) => {
    const cam = knownCamera(String(request.body?.id ?? '')), image = imageFromDataUrl(request.body?.image);
    if (!cam || !image) return null;
    // 12-07 판독 상향: 연속 화면(최대 2장)·도로 확대 한 장을 받는다. 형식이 틀린 것은 빼고 지금 화면만으로 판독한다.
    const frames = (Array.isArray(request.body?.frames) ? request.body.frames : []).slice(0, 2).map(imageFromDataUrl).filter((f: string | null): f is string => !!f);
    const crop = imageFromDataUrl(request.body?.crop);
    const previous = previousFrame(cam.id);
    // 11-24 gray: 브라우저가 잰 흑백(밤 적외선) 여부. 흑백이면 적외선 안내를 붙이고 "물 안 보임"을 "판단 어려움"으로 둔다.
    const judgement = await judgeCctvFrame(image, cam.name, readBaseline(cam.id)?.base64, request.body?.gray === true, { frames, crop, previous });
    if (judgement) rememberFrame(cam.id, image);
    return { cam, judgement };
  };
  // 11-20 B. 평상시(마른 날) 화면 저장. 운영자는 덮어쓰기 가능, 거제 시연은 처음 한 번만(덮어쓰기 방지).
  const geojeCam = (cam?: {lat:number;lng:number}) => !!cam && cam.lat >= 34.70 && cam.lat <= 35.05 && cam.lng >= 128.45 && cam.lng <= 128.75;
  router.post('/operator/cctv/baseline',run(async(request,response) => {
    const cam = knownCamera(String(request.body?.id ?? '')), image = imageFromDataUrl(request.body?.image);
    if (!cam || !image) return jsonError(400,'카메라와 화면을 확인하세요.',response);
    const r = saveBaseline(cam.id, image, true);
    if (r === 'unavailable') return jsonError(503,'평상시 화면을 저장하지 못했습니다.',response);
    response.json({ok:true,result:r,savedAt:baselineInfo(cam.id)?.savedAt??null});
  }));
  // 11-30 Codex 점검: 키 없는 시연 저장이 운영 판독의 비교 기준(같은 파일)이 됐다 → 평상시 화면 저장은 관리자만.
  void geojeCam;
  router.post('/demo/cctv/baseline',run(async(_request,response) => jsonError(403,'평상시 화면 저장은 관리자만 할 수 있습니다.',response)));
  router.post('/operator/cctv/judge',run(async(request,response) => {
    const r = await judge(request,response);
    if (!r) return jsonError(400,'카메라와 화면을 확인하세요.',response);
    response.json({ok:true,judgement:r.judgement,checkedAt:new Date().toISOString()});
  }));
  // 시연·체험 판독: 11-27부터 관리자 키 없이도 목록에 있는 모든 카메라(심사·견학용). 카메라당 10분 캐시, 서버 전체 시간당 120회.
  const demoJudged = new Map<string,{at:number;body:unknown}>(); let demoHour = {start:0,count:0};
  router.post('/demo/cctv/judge',run(async(request,response) => {
    const cam = knownCamera(String(request.body?.id ?? ''));
    if (!cam) return jsonError(400,'목록에 있는 CCTV만 판독합니다.',response);
    const hit = demoJudged.get(cam.id);
    if (hit && Date.now() - hit.at < 10 * 60_000) return response.json(hit.body);
    if (Date.now() - demoHour.start > 3600_000) demoHour = {start:Date.now(),count:0};
    if (demoHour.count >= eventLimit(120,400)) return jsonError(429,'시연 판독 한도에 도달했습니다. 잠시 뒤 다시 시도하세요.',response);
    // 11-30 Codex 점검: AI 호출이 끝난 뒤 세면 한도 직전 동시 요청이 모두 통과했다 → 호출 전에 예약, 입력 오류면 되돌림.
    if (!imageFromDataUrl(request.body?.image)) return jsonError(400,'카메라와 화면을 확인하세요.',response);
    demoHour.count++;
    const r = await judge(request,response);
    if (!r) { demoHour.count = Math.max(0, demoHour.count - 1); return jsonError(400,'카메라와 화면을 확인하세요.',response); }
    const body = {ok:true,judgement:r.judgement,checkedAt:new Date().toISOString()};
    if (r.judgement) demoJudged.set(cam.id,{at:Date.now(),body});
    response.json(body);
  }));
  router.get('/community',run(async(request,response) => {
    const location = {lat:Number(request.query.lat),lng:Number(request.query.lng)};
    if (!validPoint(location)) return jsonError(400,'조회 위치를 확인하세요.',response);
    response.json({...await store.publicSnapshot(location),reviewEnabled:!!options.operatorToken&&options.operatorToken.length>=32});
  }));
  router.post(['/reports','/reports/v1'],run(async(request,response) => {
    if(!options.operatorToken||options.operatorToken.length<32)return jsonError(503,'운영자 검토 설정 전이므로 제보 접수를 보류합니다. 긴급 신고를 대신하지 않습니다.',response);
    if(request.body?.attachments!==undefined)return jsonError(400,'첨부 지원 버전으로 다시 확인하세요. 첨부를 제외하고 접수하지 않았습니다.',response);
    const receipt = await store.submitOnce(request.body);
    if(!receipt.replayed)await intake();
    response.status(receipt.replayed ? 200 : 201).json({ok:true,...receipt,message:'접수 기록입니다. 운영자 승인과 현장 안전 확인을 뜻하지 않습니다.'});
  }));
  router.post('/reports/v2',(request,response,next)=>{
    if(!options.operatorToken||options.operatorToken.length<32)return jsonError(503,'운영자 검토 설정 전이므로 접수를 보류합니다.',response);
    json({limit:'12mb'})(request,response,error=>error?jsonError(400,'첨부 전체 크기·입력 형식을 확인하세요.',response):next());
  },run(async(request,response)=>{
    const receipt=await media.submit(request.body);
    if(!receipt.replayed)await intake();
    response.status(receipt.replayed?200:201).json({ok:true,...receipt});
  }));
  router.get('/operator/reports/:id/media/:mediaId',run(async(request,response)=>{
    const item=await media.read(request.params.id,request.params.mediaId);
    if(!item)return jsonError(404,'첨부를 찾을 수 없습니다.',response);
    response.set({'Content-Type':item.meta.mime,'Content-Length':String(item.meta.bytes),'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Content-Disposition':'inline'}).send(item.data);
  }));
  // 11-23 시민 제보 사진 AI 판독(관제 담당자 전용). 화면은 담당자 브라우저가 첨부를 640px JPEG로 줄여 보낸다(서버엔 이미지 도구가 없음).
  // 첨부가 실제로 그 제보의 것인지 확인한 뒤 CCTV와 같은 판독 지시문으로 판독. 사진마다 결과 저장(메모리), 서버 전체 시간당 60회.
  const photoJudged = new Map<string,{judgement:unknown;checkedAt:string}>(); let photoHour = {start:0,count:0};
  router.post('/operator/reports/:id/photo-judge',run(async(request,response)=>{
    const mediaId = String(request.body?.mediaId ?? ''), image = imageFromDataUrl(request.body?.image);
    if (!image || !/^[\w-]{6,80}$/.test(mediaId)) return jsonError(400,'사진을 확인하세요.',response);
    const item = await media.read(request.params.id, mediaId);
    if (!item) return jsonError(404,'첨부를 찾을 수 없습니다.',response);
    const key = request.params.id + ':' + mediaId, hit = photoJudged.get(key);
    if (hit) return response.json({ ok: true, ...hit, cached: true });
    if (Date.now() - photoHour.start > 3600_000) photoHour = {start:Date.now(),count:0};
    if (photoHour.count >= eventLimit(60,200)) return jsonError(429,'사진 판독 한도에 도달했습니다. 잠시 뒤 다시 시도하세요.',response);
    photoHour.count++;
    const judgement = await judgeCctvFrame(image, '시민 제보 사진(휴대폰 촬영, 평상시 화면 없음)', null);
    const body = { judgement, checkedAt: new Date().toISOString() };
    if (judgement) { photoJudged.set(key, body); if (photoJudged.size > 500) photoJudged.delete(photoJudged.keys().next().value!); }
    response.json({ ok: true, ...body });
  }));
  // Secrets go in the POST body, never a URL/referrer/access-log query string.
  router.post('/reports/receipt',run(async(request,response) => {
    response.json({ok:true,...await store.findReceipt(request.body)});
  }));
  router.get('/operator',run(async(_request,response) => { response.json(await store.operatorSnapshot()); }));
  router.post('/operator/reports/:id',run(async(request,response) => {
    const result=await store.review(request.params.id,request.body);
    // 제보 검토 결과를 해당 사건 이력에 남긴다. 사건 상태는 담당자가 직접 바꾼다.
    const label={approved:'승인',rejected:'반려',withdrawn:'철회'}[String(request.body?.state)]??String(request.body?.state);
    await options.incidents?.annotateByKey(`report:${request.params.id}`,`제보 검토 ${label} · ${String(request.body?.source??'').slice(0,200)}`).catch(()=>console.warn('Report review note could not be added to its incident.'));
    response.json({ok:true,...result});
  }));
  // 11-11 공개 요약 초안(AI 또는 규칙). 저장하지 않고 초안만 돌려준다. 공개는 운영자가 '검토 후 반영'을 눌러야 한다.
  router.post('/operator/reports/:id/summary-draft',run(async(request,response) => {
    const report=(await store.operatorSnapshot()).reports.find(r=>r.id===request.params.id);
    if(!report)return jsonError(404,'제보를 찾을 수 없습니다.',response);
    response.json({ok:true,...await draftSummary({type:report.type,description:report.description})});
  }));
  // 11-11 재난문자 해석 미리보기(운영자 점검·정확도 측정용). 저장하지 않는다.
  router.post('/operator/alert-places/preview',run(async(request,response) => {
    const text=typeof request.body?.text==='string'?request.body.text.slice(0,1000):'';const regions=Array.isArray(request.body?.regions)?request.body.regions.filter((r:unknown)=>typeof r==='string').slice(0,5):[];
    if(text.trim().length<5)return jsonError(400,'문자 본문을 확인하세요.',response);
    const places=await options.previewAlertPlaces?.(text,regions);
    if(places===null||places===undefined)return jsonError(503,'AI 해석이 설정되지 않았습니다.',response);
    response.json({ok:true,places});
  }));
  router.post('/operator/facilities',run(async(request,response) => { response.json({ok:true,item:await store.saveFacility(request.body)}); }));
  router.post('/operator/controls',run(async(request,response) => { response.json({ok:true,...await store.saveControl(request.body)}); }));
  router.post('/operator/controls/:id/withdraw',run(async(request,response) => { response.json({ok:true,...await store.withdrawControl(request.params.id)}); }));
  // 11-20 관제가 확인한 제보 묶음 → 시민 지도 "확인된 위험 구간"(3시간, 담당자 해제 가능).
  router.post('/operator/zones',run(async(request,response) => { response.json({ok:true,...await store.saveConfirmedZone(request.body)}); }));
  router.post('/operator/zones/:id/withdraw',run(async(request,response) => { response.json({ok:true,...await store.withdrawConfirmedZone(request.params.id)}); }));
  // 12-07 담당자 단계 올리기(올리기만, 3시간, 다시 확인하면 연장, 누가·언제·왜 기록). 시민 앱은 /community 의 levelOverride 로 본다.
  router.get('/operator/level-override',run(async(request,response) => {
    const location = {lat:Number(request.query.lat),lng:Number(request.query.lng)};
    if (!validPoint(location)) return jsonError(400,'위치를 확인하세요.',response);
    response.json({ok:true,item:await store.activeLevelOverride(location)});
  }));
  router.post('/operator/level-override',run(async(request,response) => { response.json({ok:true,...await store.saveLevelOverride(request.body)}); }));
  router.post('/operator/level-override/:id/release',run(async(request,response) => { response.json({ok:true,...await store.releaseLevelOverride(request.params.id,request.body)}); }));
  // 11-01 관제 P2 사건 대응 보드(운영자 인증 뒤). 조회 때 자동 접수 후보를 먼저 갱신한다.
  if(options.incidents){const incidents=options.incidents;
    // 11-01 관제 '지금 할 일'·알림용 공개 요약: 사건·제보 건수만(내용 없음).
    router.get('/incidents/summary',run(async(_request,response)=>{await incidents.expireAuto().catch(()=>{});const [summary,community]=await Promise.all([incidents.summary(),store.publicSnapshot()]);response.json({...summary,pendingReports:community.pendingCount});}));
    // 11-27 관리자 키 없이 보는 읽기 전용 사건 목록(제보 원문·담당자 이름·메모 제외). 자동 접수는 서버 주기 작업이 한다.
    router.get('/incidents/public',run(async(_request,response)=>{response.json(publicIncidentSnapshot(await incidents.snapshot()));}));
    router.get('/operator/incidents',run(async(_request,response)=>{await intake();await options.refreshIncidents?.().catch(()=>{});response.json(await incidents.snapshot());}));
    router.post('/operator/incidents',run(async(request,response)=>{response.json({ok:true,item:await incidents.create(request.body)});}));
    // 11-11 시설 연계: 사건 주변 지하차도·지하주차장 확인 항목(저장 안 함, 서버 6시간 캐시). 확인 결과는 처리 이력 메모로 남긴다.
    router.get('/operator/incidents/:id/facilities',run(async(request,response)=>{
      const incident=(await incidents.snapshot()).incidents.find(i=>i.id===request.params.id);
      if(!incident)return jsonError(404,'사건을 찾을 수 없습니다.',response);
      if(!options.facilityChecks)return jsonError(503,'시설 조회가 설정되지 않았습니다.',response);
      response.json({ok:true,...(await options.facilityChecks(incident) as object)});
    }));
    router.post('/operator/incidents/:id',run(async(request,response)=>{response.json({ok:true,item:await incidents.update(request.params.id,request.body)});}));
    router.post('/operator/journal',run(async(request,response)=>{response.json({ok:true,item:await incidents.addJournal(request.body)});}));
    // 11-11 일일 상황보고 AI 초안(저장 안 함).
    router.post('/operator/report/draft',run(async(request,response)=>{
      const day=String(request.body?.date??'');const report=await incidents.report(day);
      response.json({ok:true,...await draftDailyReport(report,day===kstDay(new Date().toISOString()))});
    }));
    router.get('/operator/report',run(async(request,response)=>{response.json(await incidents.report(String(request.query.date??'')));}));
    // 11-23 사건 보고서 AI 초안(종료·중간, 저장 안 함). 이름은 보내지 않는다.
    router.post('/operator/incidents/:id/report-draft',run(async(request,response)=>{
      const snap=await incidents.snapshot();const incident=snap.incidents.find(i=>i.id===request.params.id);
      if(!incident)return jsonError(404,'사건을 찾을 수 없습니다.',response);
      response.json({ok:true,...await draftIncidentReport({incident,journal:snap.journal})});
    }));
  }
  // 11-23 시연 화면용 사건 보고서 초안: 합성 사건만, 서버 전체 시간당 30회(넘으면 규칙 초안).
  let demoReportHour={start:0,count:0};
  router.post('/demo/incident-report-draft',run(async(request,response)=>{
    const input=cleanDemoIncident(request.body);
    if(!input)return jsonError(400,'합성 시연 사건만 초안을 만듭니다.',response);
    if(Date.now()-demoReportHour.start>3600_000)demoReportHour={start:Date.now(),count:0};
    if(demoReportHour.count>=30)return response.json({ok:true,draft:ruleIncidentReport(input),source:'rule',note:'시연 AI 한도 · 규칙 초안'});
    demoReportHour.count++;
    response.json({ok:true,...await draftIncidentReport(input)});
  }));
  return router;
}
