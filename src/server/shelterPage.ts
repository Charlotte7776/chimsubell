export function parseShelterPage(payload:any):{totalCount:number;items:any[]} {
  if(String(payload?.header?.resultCode)!=='00')throw new Error('임시주거시설 API 오류. 목록 수신을 보류합니다.');
  const totalCount=typeof payload.totalCount==='string'&&/^\d+$/.test(payload.totalCount)?Number(payload.totalCount):payload.totalCount;
  if(!Number.isSafeInteger(totalCount)||totalCount<0||totalCount>200000||!Array.isArray(payload.body)||payload.body.length>1000||
    payload.body.some((row:any)=>!row||typeof row!=='object'||Array.isArray(row))||totalCount>0&&!payload.body.length||totalCount===0&&payload.body.length>0)
    throw new Error('임시주거시설 건수·목록 형식 확인 실패. 빈 목록으로 대체하지 않습니다.');
  return {totalCount,items:payload.body};
}
