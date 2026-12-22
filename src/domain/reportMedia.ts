export const REPORT_MEDIA = {count:3,fileBytes:6*1024*1024,totalBytes:8*1024*1024} as const;
export const MEDIA_TYPES = ['image/jpeg','image/png','image/webp','video/mp4','video/webm'] as const;
export type ReportMediaType = typeof MEDIA_TYPES[number];
export interface ReportMediaUpload {mime:ReportMediaType;data:string}
export interface ReportMediaMeta {id:string;mime:ReportMediaType;bytes:number}
export function mediaMetadata(value:unknown):ReportMediaMeta[] {
 if(!Array.isArray(value)||value.length>REPORT_MEDIA.count)throw new Error('첨부는 최대 3개까지 가능해요.');
 const items=value.map((v:any)=>{
  if(!v||typeof v.id!=='string'||!/^[a-f0-9]{64}$/.test(v.id)||!MEDIA_TYPES.includes(v.mime)||!Number.isSafeInteger(v.bytes)||v.bytes<=0||v.bytes>REPORT_MEDIA.fileBytes)throw new Error('첨부 형식·크기를 확인하세요.');
  return {id:v.id,mime:v.mime as ReportMediaType,bytes:v.bytes};
 });
 if(new Set(items.map(v=>v.id)).size!==items.length)throw new Error('같은 첨부는 한 번만 선택하세요.');
 if(items.reduce((n,v)=>n+v.bytes,0)>REPORT_MEDIA.totalBytes)throw new Error('첨부 전체 크기는 8MB 이하여야 해요.');
 return items;
}
