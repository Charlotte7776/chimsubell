declare global { interface Window { kakao?: any; } }

/** One shared load, with a deadline covering config, SDK download AND SDK ready. */
export function createMapLoader(timeoutMs=15000) {
  let pending:Promise<any>|null=null;
  return function loadMaps():Promise<any> {
    if(pending)return pending;
    const controller=new AbortController();
    let script:HTMLScriptElement|undefined, timer:ReturnType<typeof setTimeout>;
    const attempt=new Promise<any>((resolve,reject)=>{
      timer=setTimeout(()=>{
        controller.abort();
        reject(new Error('지도 연결 시간이 초과되었습니다. 다시 연결해 주세요.'));
      },timeoutMs);
      const ready=()=>{
        if(controller.signal.aborted)return;
        try{
          const maps=window.kakao?.maps;
          if(typeof maps?.load!=='function')throw Error();
          maps.load(()=>{if(!controller.signal.aborted)resolve(maps);});
        }catch{reject(new Error('지도 설정을 확인해 주세요.'));}
      };
      if(window.kakao?.maps){ready();return;}
      void fetch('/api/config',{signal:controller.signal}).then(async response=>{
        if(!response.ok)throw new Error('지도 설정을 불러오지 못했습니다.');
        return response.json();
      }).then(config=>{
        if(controller.signal.aborted)return;
        const kakaoMapKey=config?.kakaoMapKey;
        if(typeof kakaoMapKey!=='string'||!kakaoMapKey.trim()||kakaoMapKey.length>256)throw new Error('지도를 불러올 수 없습니다.');
        script=document.createElement('script');
        script.src=`https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(kakaoMapKey)}&autoload=false`;
        script.onload=ready;
        script.onerror=()=>reject(new Error('지도 연결 실패. 네트워크와 도메인 등록을 확인해 주세요.'));
        document.head.appendChild(script);
      }).catch(reject);
    });
    pending=attempt.catch(error=>{script?.remove();pending=null;throw error;}).finally(()=>{
      clearTimeout(timer);
      if(script){script.onload=null;script.onerror=null;}
    });
    return pending;
  };
}
export const loadMaps=createMapLoader();
