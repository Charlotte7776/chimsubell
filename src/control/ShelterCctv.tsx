import React,{useRef,useState} from 'react';
import {Cctv,Sparkles,RefreshCw,ImagePlus} from 'lucide-react';
import {isGrayFrame} from './frameColor';
import {captureCrop,captureShots} from './cctvShots';
// 11-20 대피시설 주변 도로 CCTV(ITS 국도) + Claude 판독 제안. 대피소 건물이 아니라 주변 도로·다리를 비춘다.
// B(11-20): 침수 단계 0~4 판독. 카메라마다 평상시(마른 날) 화면을 한 장 저장해 두면 Claude가 평상시와 지금을 비교한다.
// 판독은 제안일 뿐이고, 대피소 상태(침수됨 등)는 담당자가 위 버튼으로 정한다.
type Near={id:string;name:string;distanceKm:number;baselineAt?:string|null};
type Judgement={stage:number|null;stageLabel:string;water:string;road:string;basis:string;note:string;compared:boolean;trend?:string;frames?:number;crop?:boolean;reviewed?:boolean};
/** 12-07 무엇을 보고 판독했는지 한 줄(평상시 비교·연속 화면·도로 확대·정밀 재판독). */
export function judgeBasis(r:{compared:boolean;frames?:number;crop?:boolean;reviewed?:boolean}){
 return [r.compared?'평상시 화면과 비교':'평상시 화면 없음',r.frames&&r.frames>1?`연속 화면 ${r.frames}장`:'한 장',r.crop?'도로 확대':'',r.reviewed?'애매해 정밀 모델로 다시 봄':''].filter(Boolean).join(' · ');
}
const TOKEN_KEY='rainpath.operatorToken.session';
// 서버 JSON 한도 100KB 안에 base64(원본의 약 4/3)가 들어가야 하므로 원본은 70KB 이하로 줄인다.
export function captureFrame(video:HTMLVideoElement,maxBytes=70_000):string|null{
 const w=Math.min(640,video.videoWidth||640),h=Math.round(w*((video.videoHeight||360)/(video.videoWidth||640)));
 const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');if(!g)return null;g.drawImage(video,0,0,w,h);
 for(const q of [0.7,0.55,0.4,0.3,0.2]){const d=c.toDataURL('image/jpeg',q);if(d.length*0.75<=maxBytes)return d;}
 // 그래도 크면 해상도를 줄인다(바다·숲처럼 무늬가 많은 화면).
 const s=document.createElement('canvas');s.width=Math.round(w*0.7);s.height=Math.round(h*0.7);const sg=s.getContext('2d');if(!sg)return null;sg.drawImage(c,0,0,s.width,s.height);
 for(const q of [0.6,0.4,0.25]){const d=s.toDataURL('image/jpeg',q);if(d.length*0.75<=maxBytes)return d;}
 return null;
}
const day=(iso?:string|null)=>{const t=Date.parse(iso??'');return Number.isFinite(t)?new Date(t).toLocaleDateString('ko-KR',{month:'numeric',day:'numeric',timeZone:'Asia/Seoul'}):'';};
// 11-27 operator=true(실데이터 + 확인된 관리자 키)면 운영자 경로. 아니면 체험 경로(/api/demo, 카메라당 10분 캐시·시간당 30회)로
// 누구나 AI 판독을 눌러 볼 수 있다. 평상시 화면 저장(덮어쓰기)은 관리자만, 합성 시연은 거제 첫 저장만.
export function ShelterCctv({lat,lng,synthetic,operator=false}:{lat:number;lng:number;synthetic:boolean;operator?:boolean}){
 const [state,setState]=useState<'idle'|'loading'|'ready'|'none'|'off'|'error'>('idle'),[cams,setCams]=useState<Near[]>([]),[pick,setPick]=useState(0);
 const [judging,setJudging]=useState(false),[result,setResult]=useState<Judgement|null>(null),[note,setNote]=useState(''),[saving,setSaving]=useState(false);
 const video=useRef<HTMLVideoElement>(null);
 const load=async()=>{setState('loading');try{const r=await fetch(`/api/cctv/near?lat=${lat}&lng=${lng}`,{cache:'no-store',signal:AbortSignal.timeout(20000)});const v=await r.json();
  if(!v.enabled)return setState('off');if(v.unavailable)return setState('error');setCams(v.items??[]);setState(v.items?.length?'ready':'none');}catch{setState('error');}};
 const cam=cams[pick];
 const post=async(path:string,body:unknown)=>{let token='';try{token=sessionStorage.getItem(TOKEN_KEY)??'';}catch{}
  const useOperator=operator&&!synthetic&&token.length>=32;
  const r=await fetch((useOperator?'/api/operator/cctv/':'/api/demo/cctv/')+path,{method:'POST',headers:{'Content-Type':'application/json','X-RainPath-Action':'1',...(useOperator?{Authorization:'Bearer '+token}:{})},credentials:'same-origin',signal:AbortSignal.timeout(75000),body:JSON.stringify(body)});
  const v=await r.json().catch(()=>({}));if(!r.ok)throw Error(v?.message||`요청 실패(${r.status})`);return v;};
 const frame=()=>{const el=video.current;const image=el&&captureFrame(el);if(!image)throw Error('화면을 담지 못했습니다. 영상이 재생된 뒤 다시 누르세요.');return image;};
 // 11-24 Codex 점검: 판독 중 카메라를 바꾸면 A의 판독이 B 화면에 붙었다 → 판독 중엔 전환 금지 + 응답이 같은 카메라일 때만 표시.
 const current=useRef<string|undefined>(undefined);current.current=cam?.id;
 const judge=async()=>{if(!cam)return;const id=cam.id;setJudging(true);setResult(null);setNote('');
  // 12-07 판독 상향: 재생 중인 영상에서 1.5초 간격 2장 + 도로 부분 확대를 함께 보낸다(약 3초 걸림).
  try{const el=video.current;const shots=el&&!el.paused?await captureShots(el,v=>captureFrame(v)):null;if(current.current!==id)return;
   const image=shots?.image??frame();const v=await post('judge',{id,image,frames:shots?.frames??[],crop:shots?.crop??(el?captureCrop(el,isGrayFrame(el)):null),gray:shots?.gray??(!!el&&isGrayFrame(el))});if(current.current!==id)return;if(v.judgement)setResult(v.judgement);else setNote('AI 판독을 받지 못했습니다. 영상을 직접 확인하세요.');}
  catch(e){if(current.current===id)setNote(e instanceof Error?e.message:'판독 실패');}finally{setJudging(false);}};
 const saveBaseline=async()=>{if(!cam)return;setSaving(true);setNote('');
  try{const v=await post('baseline',{id:cam.id,image:frame()});setCams(cs=>cs.map(c=>c.id===cam.id?{...c,baselineAt:v.savedAt}:c));setNote(v.result==='exists'?'이미 저장된 평상시 화면이 있습니다(시연은 덮어쓰지 않음).':'평상시 화면을 저장했습니다. 다음 판독부터 비교합니다.');}
  catch(e){setNote(e instanceof Error?e.message:'저장 실패');}finally{setSaving(false);}};
 if(state==='idle')return <button type="button" className="shelter-cctv-open" onClick={()=>void load()}><Cctv size={15}/>주변 도로 CCTV</button>;
 if(state==='loading')return <p className="shelter-cctv-note"><RefreshCw size={14} className="animate-spin"/>가까운 CCTV 찾는 중</p>;
 if(state==='off')return <p className="shelter-cctv-note">CCTV 연결 전(ITS 키 미설정)</p>;
 if(state==='error')return <p className="shelter-cctv-note">CCTV 목록을 받지 못했습니다 · 잠시 뒤 다시</p>;
 if(state==='none')return <p className="shelter-cctv-note">1km 안 도로 CCTV 없음 · 전화로 확인하세요</p>;
 const alert=!!result&&((result.stage??0)>=2||result.road==='통행 어려워 보임'||(result.stage===null&&result.water==='보임'));
 return <div className="shelter-cctv">
  <div className="shelter-cctv-head"><Cctv size={15}/><strong>{cam.name}</strong><small>{cam.distanceKm.toFixed(1)}km · 주변 도로(대피소 건물 아님)</small>
   {cams.length>1&&<button type="button" disabled={judging} onClick={()=>{setPick((pick+1)%cams.length);setResult(null);setNote('');}}>다른 CCTV</button>}</div>
  <video ref={video} key={cam.id} src={`/api/cctv/clip/${cam.id}`} muted autoPlay loop playsInline controls preload="auto" aria-label={cam.name+' CCTV 영상'}/>
  <div className="shelter-cctv-actions">
   <button type="button" disabled={judging} onClick={()=>void judge()}>{judging?<RefreshCw size={14} className="animate-spin"/>:<Sparkles size={14}/>}AI 침수 단계 판독</button>
   {/* 11-30 Codex 점검: 시연 화면의 '평상시로 저장'이 운영 비교 기준을 바꿀 수 있었다 → 관리자 화면에서만. */}{operator&&!synthetic&&<button type="button" className="secondary" disabled={saving} onClick={()=>void saveBaseline()}>{saving?<RefreshCw size={14} className="animate-spin"/>:<ImagePlus size={14}/>}{cam.baselineAt?'평상시 화면 다시 저장':'지금 화면을 평상시로 저장'}</button>}
   <small>{cam.baselineAt?`평상시 화면 ${day(cam.baselineAt)} 저장 · 비교 판독`:'평상시 화면 없음 · 한 장만 판독'} · ITS 국가교통정보센터{!operator&&!synthetic?' · 체험 판독(같은 카메라 10분 재사용)':''}</small>
  </div>
  {result&&<p className={'shelter-cctv-result'+(alert?' alert':'')} role="status"><b>AI 판독(제안)</b> <span className="shelter-cctv-stage" data-stage={result.stage??(result.water==='보임'?'2':'?')}>{result.stageLabel}</span> · {result.road}{result.basis!=='기준 물체 없음'?` · 기준 ${result.basis}`:''}{result.note?` · ${result.note}`:''}
   {result.trend&&<span className="shelter-cctv-trend" data-trend={result.trend}> · 직전 순찰보다 물 {result.trend}</span>}
   <small>{judgeBasis(result)} · {synthetic?'AI는 제안만 합니다 · 확정은 담당자가 영상으로 확인한 뒤':'담당자가 영상으로 확인한 뒤 위 버튼으로 상태를 정하세요.'}</small></p>}
  {note&&<p className="shelter-cctv-note" role="status">{note}</p>}
 </div>;
}
