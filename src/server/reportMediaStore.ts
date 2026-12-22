import {createHash} from 'node:crypto';
import {mkdir,readdir,readFile,stat,rm,open} from 'node:fs/promises';
import {join} from 'node:path';
import {REPORT_MEDIA,MEDIA_TYPES,mediaMetadata,type ReportMediaMeta} from '../domain/reportMedia';
import {OperationsStore} from './operationsStore';
import {OperationInputError,OperationUnavailableError} from './operationErrors';

export function decodeReportMedia(value:unknown) {
 if(value===undefined)return [];
 if(!Array.isArray(value)||value.length>REPORT_MEDIA.count)throw new OperationInputError('사진·영상은 최대 3개까지 첨부하세요.');
 let total=0;
 const decoded=value.map(v=>{
  if(!v||!MEDIA_TYPES.includes(v.mime)||typeof v.data!=='string'||v.data.length>Math.ceil(REPORT_MEDIA.fileBytes/3)*4||!v.data.length||(/[^A-Za-z0-9+/=]/.test(v.data)||v.data.length%4!==0))throw new OperationInputError('첨부 파일 형식·크기를 확인하세요.');
  const data=Buffer.from(v.data,'base64');if(data.toString('base64')!==v.data)throw new OperationInputError('첨부 인코딩 형식을 확인하세요.');total+=data.length;
  if(!data.length||data.length>REPORT_MEDIA.fileBytes||total>REPORT_MEDIA.totalBytes)throw new OperationInputError('파일당 6MB, 전체 8MB 이내로 첨부하세요.');
  const signature=v.mime==='image/jpeg'?data.subarray(0,3).equals(Buffer.from([255,216,255])):
    v.mime==='image/png'?data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):
    v.mime==='image/webp'?data.toString('ascii',0,4)==='RIFF'&&data.toString('ascii',8,12)==='WEBP':
    v.mime==='video/mp4'?data.length>=16&&data.toString('ascii',4,8)==='ftyp':
    data.length>=8&&data.subarray(0,4).equals(Buffer.from([26,69,223,163]));
  if(!signature)throw new OperationInputError('확장자와 실제 사진·영상 형식이 다릅니다.');
  return {data,meta:{id:createHash('sha256').update(data).digest('hex'),mime:v.mime,bytes:data.length} as ReportMediaMeta};
 });
 try{mediaMetadata(decoded.map(v=>v.meta));}catch(e){throw new OperationInputError((e as Error).message);}
 return decoded;
}

// Private binary store. Only hashes/metadata enter the report JSON. One queue
// covers acceptance and retention so collection cannot remove in-flight media.
export class ReportMediaStore {
 private serial:Promise<unknown>=Promise.resolve();
 constructor(private store:OperationsStore,private maxBytes=200*1024*1024){}
 private queue<T>(fn:()=>Promise<T>):Promise<T>{const run=this.serial.then(fn);this.serial=run.catch(()=>{});return run;}
 private async collect(){
  const snapshot=await this.store.operatorSnapshot(),keep=new Set(snapshot.reports.flatMap(r=>r.attachments?.map(a=>a.id)??[]));
  let names:string[];try{names=await readdir(this.store.mediaDirectory());}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return;throw e;}
  for(const name of names)if(/^[a-f0-9]{64}$/.test(name)&&!keep.has(name))await rm(join(this.store.mediaDirectory(),name),{force:true});
 }
 async purgeRetainedRecords(){return this.queue(async()=>{await this.store.purgeRetainedRecords();await this.collect();});}
 async submit(body:any){
  // Decode before the queue, but bounded by the route body and request limits.
  const decoded=decodeReportMedia(body?.attachments);
  return this.queue(async()=>{
   try{
    await this.collect();
    if(decoded.length){
     await mkdir(this.store.mediaDirectory(),{recursive:true,mode:0o700});
     const names=await readdir(this.store.mediaDirectory());
     let bytes=0;for(const n of names)if(/^[a-f0-9]{64}$/.test(n))bytes+=(await stat(join(this.store.mediaDirectory(),n))).size;
     const added=decoded.filter(v=>!names.includes(v.meta.id)).reduce((n,v)=>n+v.data.length,0);
     if(bytes+added>this.maxBytes)throw new OperationUnavailableError('첨부 저장 공간이 부족합니다. 아직 접수되지 않았습니다.');
     for(const item of decoded){
      const path=join(this.store.mediaDirectory(),item.meta.id);
      try{const file=await open(path,'wx',0o600);try{await file.writeFile(item.data);await file.sync();}finally{await file.close();}}
      catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;}
      const saved=await readFile(path);
      if(saved.length!==item.meta.bytes||createHash('sha256').update(saved).digest('hex')!==item.meta.id)throw new Error('media-integrity');
     }
    }
    const {attachments:_ignored,...fields}=body??{};
    return await this.store.submitOnce({...fields,...(decoded.length?{attachments:decoded.map(v=>v.meta)}:{})});
   }catch(e){
    await this.collect().catch(()=>{});
    if(e instanceof OperationInputError||e instanceof OperationUnavailableError||(e as any)?.name==='ReportReceiptError'||typeof (e as any)?.status==='number')throw e;
    throw new OperationUnavailableError('첨부를 저장하지 못했습니다. 같은 요청의 접수 상태를 먼저 확인하세요.');
   }
  });
 }
 async read(reportId:string,mediaId:string){return this.queue(async()=>{
  if(!/^[a-f0-9]{64}$/.test(mediaId))return null;
  const report=(await this.store.operatorSnapshot()).reports.find(r=>r.id===reportId),meta=report?.attachments?.find(a=>a.id===mediaId);
  if(!meta)return null;
  try{const data=await readFile(join(this.store.mediaDirectory(),mediaId));if(data.length!==meta.bytes||createHash('sha256').update(data).digest('hex')!==mediaId)throw new Error('invalid');return{data,meta};}
  catch{throw new OperationUnavailableError('첨부를 확인할 수 없습니다.');}
 });}
}
