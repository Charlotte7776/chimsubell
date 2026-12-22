import React, { useRef } from 'react';
import { useAppContext } from '../AppContext';
import type { DemoState } from '../types';
import { Settings2 } from 'lucide-react';

const states: DemoState[] = ['평상시', '호우주의보', '침수위험', '도로 통제', 'GPS 권한 거부', '네트워크 연결 끊김', '대피경로 재탐색'];
export function DemoStateSwitcher() {
  const { demoState, setDemoState } = useAppContext();
  const details = useRef<HTMLDetailsElement>(null);
  return <details ref={details} className="demo-settings">
    <summary><Settings2 size={18}/>시연 시나리오 선택</summary>
    <p>기능 검토용 합성 데이터입니다. 실제 관측·경보와 구분합니다.</p>
    <div>{states.map(state => <button key={state} aria-pressed={demoState === state} onClick={() => { setDemoState(state); if (details.current) details.current.open = false; }}>
      {state === '평상시' ? '실제 공공데이터로 돌아가기' : state + ' · 합성 시연'}
    </button>)}</div>
  </details>;
}
