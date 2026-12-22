import React,{useEffect,useRef,useState} from 'react';
import {Sparkles,RefreshCw} from 'lucide-react';
import type {ReportMediaMeta} from '../domain/reportMedia';
import '../control/shelter-cctv-1120.css';
import './report-photo-1123.css';
type Judgement={stage:number|null;stageLabel:string;water:string;road:string;basis:string;note:string};
/** 11-23 사진·영상 한 장면을 640px JPEG(70KB 이하)로 줄인다. 서버에는 이미지 도구가 없어 브라우저에서 줄여 보낸다. */
export function shrinkToJpeg(source:HTMLImageElement|HTMLVideoElement,maxBytes=70_000):string|null{
 const sw=source instanceof HTMLVideoElement?source.videoWidth:source.naturalWidth,sh=source instanceof HTMLVideoElement?source.videoHeight:source.naturalHeight;
 if(!sw||!sh)return null;
 for(const width of [640,480,360]){
  const w=Math.min(width,sw),h=Math.round(w*sh/sw),c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');if(!g)return null;g.drawImage(source,0,0,w,h);
  for(const q of [0.7,0.55,0.4,0.3]){const d=c.toDataURL('image/jpeg',q);if(d.length*0.75<=maxBytes)return d;}
 }
 return null;
}
export function OperatorReportMedia({reportId,attachments,token,defaultOpen=false}:{reportId:string;attachments:ReportMediaMeta[];token:string;defaultOpen?:boolean}){
 // 11-11 검토 대기 제보는 사진을 바로 펼쳐 보여 준다. 사진을 누르면 크게 본다.
 const [open,setOpen]=useState(defaultOpen),[zoom,setZoom]=useState<string|null>(null),[items,setItems]=useState<Array<{url:string;mime:string;id:string}>>([]),[message,setMessage]=useState('');
 // 11-23 시민 제보 사진 AI 판독(제안). 담당자가 누를 때만 판독하고, 확정은 담당자가 한다.
 const [judging,setJudging]=useState<string|null>(null),[results,setResults]=useState<Record<string,Judgement|string>>({});
 const urls=useRef<string[]>([]),media=useRef<Record<string,HTMLImageElement|HTMLVideoElement|null>>({});
 useEffect(()=>{
  const abort=new AbortController();let active=true;setItems([]);setMessage('');
  if(open){setMessage('첨부를 불러오는 중…');void(async()=>{
   try{
    const next=[];
    for(const meta of attachments){
     const res=await fetch(`/api/operator/reports/${encodeURIComponent(reportId)}/media/${meta.id}`,{headers:{Authorization:'Bearer '+token},cache:'no-store',credentials:'same-origin',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(15000)])});
     if(!res.ok||res.headers.get('content-type')?.split(';')[0]!==meta.mime)throw new Error('첨부를 확인할 수 없습니다.');
     const blob=await res.blob();if(blob.size!==meta.bytes)throw new Error('첨부 크기를 확인할 수 없습니다.');
     if(!active)return;
     const url=URL.createObjectURL(blob);urls.current.push(url);next.push({url,mime:meta.mime,id:meta.id});
    }
    if(active){setItems(next);setMessage('비공개 검토 첨부 · 공개 지도에 표시하지 않습니다.');}
   }catch{if(active){urls.current.forEach(u=>URL.revokeObjectURL(u));urls.current=[];setMessage('첨부 조회 실패 · 인증 또는 보관 기간을 확인하세요.');}}
  })();}
  return()=>{active=false;abort.abort();urls.current.forEach(u=>URL.revokeObjectURL(u));urls.current=[];};
 },[open,reportId,token,attachments]);
 const judge=async(id:string)=>{const el=media.current[id];const image=el&&shrinkToJpeg(el);
  if(!image){setResults(r=>({...r,[id]:'화면을 담지 못했습니다. 사진이 열린 뒤(영상은 재생된 뒤) 다시 누르세요.'}));return;}
  setJudging(id);
  try{const res=await fetch(`/api/operator/reports/${encodeURIComponent(reportId)}/photo-judge`,{method:'POST',headers:{'Content-Type':'application/json','X-RainPath-Action':'1',Authorization:'Bearer '+token},credentials:'same-origin',signal:AbortSignal.timeout(40000),body:JSON.stringify({mediaId:id,image})});
   const v=await res.json().catch(()=>({}));if(!res.ok)throw Error(v?.message||`요청 실패(${res.status})`);
   setResults(r=>({...r,[id]:v.judgement??'AI 판독을 받지 못했습니다. 사진을 직접 확인하세요.'}));}
  catch(e){setResults(r=>({...r,[id]:e instanceof Error?e.message:'판독 실패'}));}finally{setJudging(null);}};
 const resultView=(id:string)=>{const r=results[id];if(!r)return null;if(typeof r==='string')return <p className="shelter-cctv-note" role="status">{r}</p>;
  const alert=(r.stage??0)>=2||r.road==='통행 어려워 보임'||(r.stage===null&&r.water==='보임');
  return <p className={'shelter-cctv-result'+(alert?' alert':'')} role="status"><b>AI 사진 판독(제안)</b> <span className="shelter-cctv-stage" data-stage={r.stage??(r.water==='보임'?'2':'?')}>{r.stageLabel}</span> · {r.road}{r.basis!=='기준 물체 없음'?` · 기준 ${r.basis}`:''}{r.note?` · ${r.note}`:''}<small>한 장 판독 · 촬영 시각·위치는 제보 내용으로 확인 · 확정은 담당자</small></p>;};
 return <section className="operator-report-media"><button className="secondary-button" type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'첨부 접기':`사진·영상 ${attachments.length}개 보기`}</button>{open&&<><p role="status">{message}</p><div className="attachment-previews">{items.map((item,i)=><div key={item.url} className="attachment-item">
  {item.mime.startsWith('image/')?<button type="button" className="attachment-thumb" onClick={()=>setZoom(item.url)} aria-label={`사진 ${i+1} 크게 보기`}><img ref={el=>{media.current[item.id]=el;}} src={item.url} alt={`비공개 검토 사진 ${i+1}`}/></button>:<video ref={el=>{media.current[item.id]=el;}} src={item.url} controls muted preload="auto" aria-label={`비공개 검토 영상 ${i+1}`}/>}
  <button type="button" className="secondary-button attachment-judge" disabled={judging!==null} onClick={()=>void judge(item.id)}>{judging===item.id?<RefreshCw size={14} className="animate-spin"/>:<Sparkles size={14}/>}AI 침수 판독</button>
  {resultView(item.id)}</div>)}</div></>}
  {zoom&&<div className="attachment-zoom" role="dialog" aria-label="제보 사진 크게 보기" onClick={()=>setZoom(null)}><img src={zoom} alt="제보 사진 확대"/><span>화면을 누르면 닫힙니다</span></div>}</section>;
}
