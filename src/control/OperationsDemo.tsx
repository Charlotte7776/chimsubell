import React from 'react';
import {ControlReviews} from './ControlPanels';
import './control.css';
export function OperationsDemo(){return <main className="operations-workspace control-main"><header><a href="/dashboard?scenario=침수위험&view=reviews">← 관제 시연으로</a><h1>시민 제보</h1><p>인증 없이 확인하는 합성 시연입니다. 실제 운영 자료는 읽거나 변경하지 않습니다.</p></header><ControlReviews region="거제시"/><details className="control-more-card desk-card"><summary>실제 시민 제보 검토</summary><div><p>운영 자료를 조회·수정하는 화면은 기존 인증을 유지합니다.</p><a href="/operations?mode=live">인증이 필요한 실제 운영 화면 열기 ↗</a></div></details></main>;}
