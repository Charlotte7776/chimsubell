import React,{useEffect,useRef} from 'react';
import { Pictogram } from './Pictogram';
import { ConfirmButton } from './ConfirmButton';

// 10-31 가족 이용자 의견: 설명 대신 "동의하십니까? 예/아니오". 전송·보관 안내는 접어 두되 그대로 남긴다.
// 11-01 2차 의견: 긍정(예, 동의합니다)을 앞에, 부정(아니요)은 뒤에. 질문은 한 줄로 끊고, 전송 안내는 맨 아래로.
export function LocationConsentDialog({tracking=false,onConfirm,onCancel}:{tracking?:boolean;onConfirm:()=>void;onCancel:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null),cancel=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const node=dialog.current;node?.showModal();cancel.current?.focus();
    return()=>{node?.close();if(previous?.isConnected)previous.focus();};
  },[]);
  return <dialog ref={dialog} className="location-consent-dialog" aria-labelledby="location-consent-title" aria-describedby="location-consent-description" onCancel={event=>{event.preventDefault();onCancel();}}>
    <Pictogram name="consent" size={64}/>
    <h2 id="location-consent-title">{tracking?<>이 화면에서<br/>위치를 계속 확인할까요?</>:<>위치 정보 제공에<br/>동의하십니까?</>}</h2>
    <div id="location-consent-description">
      <p className="location-consent-lead">{tracking?'경로 지도를 보는 동안만 위치 변화를 확인해요. 화면을 벗어나면 멈춰요.':'주변 침수 위험도와 대피소를 찾는 데 사용합니다.'}</p>
    </div>
    <div className="location-consent-actions"><ConfirmButton className="location-consent-allow" onConfirm={onConfirm} doneLabel="동의됐어요">{tracking?'예, 이 화면에서 사용':'예, 동의합니다'}</ConfirmButton><button ref={cancel} type="button" onClick={onCancel}>아니요</button></div>
    <details className="location-consent-details"><summary>위치 정보는 어디로 보내고 어떻게 쓰나요?</summary>
      <p>휴대폰의 현재 위치를 읽어 <strong>RainPath 서버로 보냅니다.</strong> 주변 강수·도로위험·대피시설 조회에 사용합니다.</p>
      <p>선택한 위치는 자동 새로고침과 경로검사에도 사용하며, 지도·주소·경로 조회 시 카카오 지도 서비스에 전달됩니다.</p>
      {tracking&&<p><strong>경로 지도 화면을 보는 동안만</strong> 위치 변화를 확인합니다. ‘위치 추적 종료’를 누르거나 이 화면을 벗어나거나 앱을 뒤로 보내면 GPS 추적을 멈춥니다.</p>}
      <p className="location-consent-note">GPS 버튼을 다시 누르면 매번 확인합니다. 취소하면 새 위치를 읽거나 보내지 않으며, 기존 조회 위치는 유지됩니다. 기본·직접 선택 위치로도 이용할 수 있습니다.</p>
    </details>
  </dialog>;
}
