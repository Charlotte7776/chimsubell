import {open,realpath} from 'node:fs/promises';
import {resolve,relative,isAbsolute,win32,basename} from 'node:path';

export const INTAKE_LIMITS={maxFileBytes:100*1024*1024,maxTotalBytes:200*1024*1024,maxLayers:100,maxRecords:100000} as const;
export type IntakeLimits={ -readonly [K in keyof typeof INTAKE_LIMITS]:number };
export function intakeLimits(overrides:Partial<IntakeLimits>={}):IntakeLimits {
  const limits={...INTAKE_LIMITS};
  for(const key of Object.keys(limits) as (keyof IntakeLimits)[]){const v=overrides[key];if(v!==undefined){if(!Number.isSafeInteger(v)||v<=0||v>limits[key])throw new Error('자료 수용 제한은 양의 정수이며 기본 제한 이하로 지정하세요.');(limits as IntakeLimits)[key]=v;}}
  return limits;
}
export async function boundedInput(path:string,maxBytes:number):Promise<Buffer> {
  const handle=await open(path,'r');
  try{
    const info=await handle.stat();if(!info.isFile())throw new Error('일반 자료 파일만 읽을 수 있습니다.');
    if(info.size>maxBytes)throw new Error('파일 크기 제한 초과: '+basename(path));
    const chunks:Buffer[]=[];let total=0;
    for(;;){const b=Buffer.alloc(Math.min(65536,maxBytes-total+1)),r=await handle.read(b);if(!r.bytesRead)break;total+=r.bytesRead;if(total>maxBytes)throw new Error('파일 크기 제한 초과: '+basename(path));chunks.push(b.subarray(0,r.bytesRead));}
    return Buffer.concat(chunks,total);
  }finally{await handle.close();}
}
export class IntakeFiles {
  private total=0;
  private cache=new Map<string,Buffer>();
  constructor(private root:string,private limits:IntakeLimits){}
  async read(file:string,optional=false):Promise<Buffer|null> {
    if(typeof file!=='string'||!file.trim()||file!==file.trim()||isAbsolute(file)||win32.isAbsolute(file))throw new Error('자료 묶음 폴더 안의 상대 파일 경로만 허용합니다.');
    const path=resolve(this.root,file),rel=relative(this.root,path);
    if(rel==='..'||rel.startsWith('..\\')||rel.startsWith('../')||isAbsolute(rel))throw new Error('자료 묶음 폴더 밖의 파일은 읽지 않습니다.');
    let actual:string;
    try{actual=await realpath(path);}catch(error){if(optional&&(error as NodeJS.ErrnoException).code==='ENOENT')return null;throw new Error('자료 파일을 확인할 수 없습니다: '+basename(file));}
    const resolved=relative(this.root,actual);
    if(resolved==='..'||resolved.startsWith('..\\')||resolved.startsWith('../')||isAbsolute(resolved))throw new Error('자료 묶음 폴더 밖으로 연결된 파일은 읽지 않습니다.');
    const cached=this.cache.get(actual);if(cached)return cached;
    const remaining=this.limits.maxTotalBytes-this.total;
    const bytes=await boundedInput(actual,Math.min(this.limits.maxFileBytes,remaining)).catch(error=>{if(remaining<this.limits.maxFileBytes&&(error as Error).message.includes('크기 제한'))throw new Error('전체 입력 크기 제한을 초과했습니다. 자료 묶음을 나누세요.');throw error;});
    this.total+=bytes.length;this.cache.set(actual,bytes);return bytes;
  }
}
