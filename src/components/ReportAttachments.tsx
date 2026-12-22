import React,{useEffect,useRef,useState} from 'react';
import {Camera,Trash2} from 'lucide-react';
import {MEDIA_TYPES,REPORT_MEDIA,type ReportMediaUpload,type ReportMediaType} from '../domain/reportMedia';
type Preview={url:string;name:string;bytes:number;upload:ReportMediaUpload};
export function ReportAttachments({disabled,onChange,onBusy}:{disabled:boolean;onChange:(files:ReportMediaUpload[])=>void;onBusy:(busy:boolean)=>void}){
 const [items,setItems]=useState<Preview[]>([]),[error,setError]=useState(''),[reading,setReading]=useState(false);
 const current=useRef<Preview[]>([]),alive=useRef(true),locked=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;current.current.forEach(v=>URL.revokeObjectURL(v.url));};},[]);
 const update=(next:Preview[])=>{current.current=next;setItems(next);onChange(next.map(v=>v.upload));};
 async function select(files:File[]){
  if(disabled||locked.current||!files.length)return;
  const previous=current.current;setError('');
  if(previous.length+files.length>REPORT_MEDIA.count){setError('사진·영상은 최대 3개까지 선택하세요.');return;}
  if(files.some(f=>!MEDIA_TYPES.includes(f.type as ReportMediaType)||!f.size||f.size>REPORT_MEDIA.fileBytes)){setError('JPG·PNG·WEBP 사진, MP4·WEBM 영상만 가능해요. 파일당 6MB 이하여야 해요.');return;}
  if(previous.reduce((n,v)=>n+v.bytes,0)+files.reduce((n,f)=>n+f.size,0)>REPORT_MEDIA.totalBytes){setError('첨부 전체 크기는 8MB 이하여야 해요.');return;}
  locked.current=true;setReading(true);onBusy(true);
  const added:Preview[]=[];
  try{
   for(const file of files){
    const data=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(new Error('읽기 실패'));r.readAsDataURL(file);});
    if(previous.concat(added).some(v=>v.upload.data===data))throw new Error('같은 첨부는 한 번만 선택하세요.');
    added.push({url:URL.createObjectURL(file),name:file.name,bytes:file.size,upload:{mime:file.type as ReportMediaType,data}});
   }
   if(alive.current)update([...previous,...added]);else added.forEach(v=>URL.revokeObjectURL(v.url));
  }catch(e){added.forEach(v=>URL.revokeObjectURL(v.url));if(alive.current)setError((e as Error).message||'파일을 읽지 못했어요. 다시 선택하세요.');}
  finally{locked.current=false;if(alive.current){setReading(false);onBusy(false);}}
 }
 return <section className="report-attachments" aria-label="사진·영상 첨부">
  <label className="attachment-picker"><Camera size={24}/><span><strong>{reading?'첨부 읽는 중…':'사진·영상 첨부'}</strong><small>선택 사항 · 최대 3개 / 전체 8MB</small></span><input aria-label="사진 또는 영상 선택" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" multiple disabled={disabled||reading} onChange={e=>{void select(Array.from(e.target.files??[]));e.target.value='';}}/></label>
  {!!items.length&&<div className="attachment-previews">{items.map((v,i)=><figure key={v.url}>{v.upload.mime.startsWith('image/')?<img src={v.url} alt={`첨부 사진 ${i+1}`}/>:<video src={v.url} controls muted preload="metadata" aria-label={`첨부 영상 ${i+1}`}/>}<figcaption><span>{v.name}</span><button type="button" disabled={disabled||reading} aria-label={`첨부 ${i+1} 삭제`} onClick={()=>{URL.revokeObjectURL(v.url);update(current.current.filter(x=>x!==v));}}><Trash2 size={18}/>삭제</button></figcaption></figure>)}</div>}
  <small>운영자만 확인해요. 얼굴·차량번호·개인정보가 없는 자료를 첨부하세요.</small>
  {error&&<p role="alert">{error}</p>}
 </section>;
}
