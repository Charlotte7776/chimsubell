import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Cctv,RefreshCw,Radar} from 'lucide-react';
import {PATROL_POLICY,patrolAlert,patrolSummary,patrolTriggered,type PatrolCamera,type PatrolResult} from '../domain/cctvPatrol';
import {shrinkToJpeg} from '../components/OperatorReportMedia';
import {captureClipShots} from './cctvShots';
import './shelter-cctv-1120.css';
import './patrol-1123.css';
// 11-23 호우 때 CCTV 자동 순찰. 관제 화면이 열려 있는 동안 브라우저가 영상을 받아 한 장면을 AI에 보낸다(서버엔 영상 도구 없음).
const TOKEN_KEY='rainpath.operatorToken.session';
type Row={cam:PatrolCamera;result:PatrolResult|null;error?:string};
// 12-07 판독 상향: 지금 화면 + 1.5초 간격 2장 + 도로 부분 확대(cctvShots).
async function grabFrame(id:string):Promise<{image:string;frames:string[];crop:string|null;gray:boolean}|null>{
 const v=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='auto';v.src=`/api/cctv/clip/${id}`;
 try{
  await new Promise<void>((ok,fail)=>{const t=setTimeout(()=>fail(Error('timeout')),20000);v.onloadeddata=()=>{clearTimeout(t);ok();};v.onerror=()=>{clearTimeout(t);fail(Error('video'));};});
  return await captureClipShots(v,el=>shrinkToJpeg(el));
 }catch{return null;}finally{v.removeAttribute('src');v.load();}
}
export function CctvPatrolPanel({lat,lng,level,alertTexts=[],synthetic,onSummary}:{lat:number;lng:number;level?:string;alertTexts?:string[];synthetic:boolean;onSummary?:(s:string|null)=>void}){
 const [cams,setCams]=useState<PatrolCamera[]|null>(null),[radius,setRadius]=useState<number>(PATROL_POLICY.radiusKm),[disabledReason,setDisabledReason]=useState(''),[rows,setRows]=useState<Row[]>([]),[running,setRunning]=useState(false),[lastRun,setLastRun]=useState<number|null>(null),[note,setNote]=useState('');
 const busy=useRef(false);const auto=patrolTriggered(level,alertTexts);
 // 11-23 Codex 지적: 조회 실패(서버·네트워크)를 'CCTV 없음'과 구분해 보여 준다.
 const [listFailed,setListFailed]=useState(false),[reload,setReload]=useState(0);
 // 11-23 Codex 지적: 순찰 중 지역을 바꾸면 이전 지역 결과가 새 지역 요약에 섞였다 → 세대 번호로 늦은 결과를 버린다.
 const gen=useRef(0);
 useEffect(()=>{gen.current++;busy.current=false;setRunning(false);const c=new AbortController();setCams(null);setRows([]);setLastRun(null);setListFailed(false);onSummary?.(null);
  const fail=()=>{if(!c.signal.aborted){setListFailed(true);setCams([]);}};
  fetch('/api/cctv/patrol?'+new URLSearchParams({lat:String(lat),lng:String(lng)}),{signal:c.signal}).then(r=>r.ok?r.json():null).then(v=>{if(c.signal.aborted)return;if(!v||v.failed)return fail();setCams(v.enabled===false?[]:v.items??[]);setRadius(Number(v.policy?.radiusKm)||PATROL_POLICY.radiusKm);setDisabledReason(v.enabled===false?'CCTV 연결 꺼짐(서버 설정)':'');}).catch(fail);
  return()=>c.abort();
 },[lat.toFixed(4),lng.toFixed(4),reload]);// eslint-disable-line react-hooks/exhaustive-deps
 const run=useCallback(async()=>{
  if(busy.current||!cams?.length)return;busy.current=true;setRunning(true);setNote('');
  const mine=gen.current,stale=()=>gen.current!==mine;
  let token='';try{token=sessionStorage.getItem(TOKEN_KEY)??'';}catch{}
  const out:Row[]=[];
  for(const cam of cams){
   if(stale())return;
   const shot=await grabFrame(cam.id);
   if(stale())return;
   if(!shot){out.push({cam,result:null,error:'영상 받기 실패'});setRows([...out]);continue;}
   try{const r=await fetch((!synthetic&&token?'/api/operator/cctv/judge':'/api/demo/cctv/judge'),{method:'POST',headers:{'Content-Type':'application/json','X-RainPath-Action':'1',...(!synthetic&&token?{Authorization:'Bearer '+token}:{})},credentials:'same-origin',signal:AbortSignal.timeout(75000),body:JSON.stringify({id:cam.id,image:shot.image,frames:shot.frames,crop:shot.crop,gray:shot.gray})});
    const v=await r.json().catch(()=>({}));
    out.push(r.ok?{cam,result:v.judgement??null,error:v.judgement?undefined:'AI 판독 없음'}:{cam,result:null,error:r.status===400?'로그인 전에는 거제 시연 카메라만 판독':v?.message||`요청 실패(${r.status})`});
   }catch{out.push({cam,result:null,error:'판독 실패'});}
   if(stale())return;
   setRows([...out]);
  }
  if(stale())return;
  const summary=patrolSummary(out.map(r=>({name:r.cam.name,result:r.result})));
  onSummary?.(out.some(r=>r.result)?summary:null);setLastRun(Date.now());busy.current=false;setRunning(false);
  if(!out.some(r=>r.result))setNote('이번 순찰에서는 판독 결과를 받지 못했습니다. 영상은 직접 확인하세요.');
 },[cams,synthetic,onSummary]);
 // 위험 상황이면 바로 한 번, 이후 30분마다(화면이 보일 때만).
 useEffect(()=>{if(!auto||!cams?.length)return;
  if(!lastRun||Date.now()-lastRun>=PATROL_POLICY.intervalMs)void run();
  const t=setInterval(()=>{if(document.visibilityState==='visible')void run();},PATROL_POLICY.intervalMs);return()=>clearInterval(t);
 },[auto,cams,run]);// eslint-disable-line react-hooks/exhaustive-deps
 const next=lastRun&&auto?new Date(lastRun+PATROL_POLICY.intervalMs).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Seoul'}):'';
 const hits=rows.filter(r=>patrolAlert(r.result)).length;
 return <section className="desk-card cctv-patrol" data-alert={hits>0}>
  {/* 11-30 Codex UI 상의: 사례 화면의 '물 고임 안 보임'이 당시 판독처럼 읽혔다 → 지금 영상으로 판독을 시연한다는 표시. */}
  <header><h2><Radar size={18}/>CCTV 자동 순찰</h2>{synthetic&&<span className="patrol-case-tag">현재 영상 · 판독 시연(당시 영상 아님)</span>}<span className={'patrol-mode '+(auto?'on':'')}>{auto?`호우 대응 · ${PATROL_POLICY.intervalMs/60000}분마다`:'평상시 · 필요할 때'}</span>
   <button type="button" disabled={running||!cams?.length} title={!cams?.length&&cams!==null?(disabledReason||`반경 ${PATROL_POLICY.wideRadiusKm}km 안에 순찰할 국도 CCTV가 없어 꺼져 있어요`):undefined} onClick={()=>void run()}>{running?<RefreshCw size={14} className="animate-spin"/>:<Cctv size={14}/>}{running?'순찰 중':'지금 순찰'}</button></header>
  {cams===null?<p className="shelter-cctv-note"><RefreshCw size={14} className="animate-spin"/>주변 CCTV 찾는 중</p>:listFailed?<p className="shelter-cctv-note" role="alert">CCTV 목록을 불러오지 못했습니다(CCTV가 없다는 뜻 아님). <button type="button" className="link-button" onClick={()=>setReload(n=>n+1)}>다시 불러오기</button></p>:!cams.length?<p className="shelter-cctv-note patrol-empty"><b>{disabledReason||`반경 ${PATROL_POLICY.wideRadiusKm}km 안 국도 CCTV 없음`}</b> · 순찰할 카메라가 없어 '지금 순찰'이 꺼져 있어요. 지금은 국토부 ITS 국도 CCTV만 연결돼 있고, 시내 도로(지자체) CCTV는 아직 연결 전이에요.</p>:<>
   <p className="patrol-lead">{rows.length?patrolSummary(rows.map(r=>({name:r.cam.name,result:r.result}))):`반경 ${radius}km${radius>PATROL_POLICY.radiusKm?'(3km 안 없어 넓힘)':''} 국도 CCTV ${cams.length}대 · 침수 예상 구역 안 ${cams.filter(c=>c.inFloodZone).length}대부터 봅니다`}{next?` · 다음 순찰 ${next}`:''}</p>
   {(()=>{const list=<ul>{cams.map(cam=>{const row=rows.find(r=>r.cam.id===cam.id);const alert=patrolAlert(row?.result);return <li key={cam.id} data-alert={alert}>
    <strong>{cam.name.replace(/^\[[^\]]+\]\s*/,'')}</strong><small>{cam.distanceKm.toFixed(1)}km{cam.inFloodZone?` · 침수 예상 구역${cam.depthLabel?' '+cam.depthLabel:''}`:''}</small>
    <span className="patrol-result">{row?.result?<><span className="shelter-cctv-stage" data-stage={row.result.stage??(row.result.water==='보임'?'2':'?')}>{row.result.stageLabel}</span>{row.result.trend?` · 직전보다 물 ${row.result.trend}`:''}{row.result.note?` · ${row.result.note}`:''}</>:row?.error?row.error:running?'대기':'—'}</span></li>;})}</ul>;
    // 11-24 개선안 6: 순찰 전에는 '—'만 있는 행 6개 대신 한 줄로 접는다(펼치면 그대로).
    return rows.length||running?list:<details className="patrol-list-fold"><summary>카메라 {cams.length}대 보기</summary>{list}</details>;})()}</>}
  {note&&<p className="shelter-cctv-note" role="status">{note}</p>}
  <small>ITS 국도 CCTV · AI 판독은 제안이며 확정·대피소 상태 변경은 담당자{synthetic?' · 시연 화면에서도 영상은 실제 CCTV':''}</small>
 </section>;
}
