import React from 'react';
import {createRoot} from 'react-dom/client';
import {CitizenReport} from '../../../src/components/CitizenReport';
import '../../../src/operations.css';
const action=async(value:string)=>{await fetch('/__fixture/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:value})});};
createRoot(document.getElementById('root')!).render(<>
  <aside className="fixture-banner"><strong>격리 합성 시험 · 운영 서버와 연결 안 됨</strong><p>외부 API 호출 없음 · 실제 제보/침수 아님</p>
    <div className="operations-buttons"><button onClick={()=>void action('lose-response')}>다음 접수 응답 유실 시험</button><button onClick={()=>void action('ambiguous-503')}>접수 처리 후 503 응답 시험</button><button onClick={()=>void action('approve')}>합성 제보 승인</button><button onClick={()=>void action('expire')}>합성 유효기간 종료</button></div>
  </aside><CitizenReport/>
</>);
