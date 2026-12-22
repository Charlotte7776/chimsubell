// Fictional citizen statements for a local exercise. No real reports or identities.
export type ReviewState='대기'|'확인 중'|'보류'|'검토 완료';
export type ReviewItem={id:string;title:string;kind:'침수'|'지하차도'|'통제';state:ReviewState;note:string;description:string;location:string;time:string;priority:'우선 확인'|'일반 확인';unknown:string;history:Array<{state:ReviewState;note:string}>};
export function demoReviews(region:string):ReviewItem[]{return [
 {id:'demo-report-1',title:'시장 앞 횡단보도에 물이 차올라요',kind:'침수',state:'대기',priority:'우선 확인',location:region+' · 가상 시장 앞 교차로',time:'T+12분',
  description:'시장 앞 횡단보도와 인도 경계가 물에 가려지고 있어요. 물이 도로 쪽으로 계속 흘러옵니다. 건물 안에서 보았고, 물 깊이나 반대편 통행 상태는 확인하지 못했어요.',
  unknown:'침수 깊이·정확한 범위·차량 통행 여부 미확인',note:'접수 후 위치와 현장 상황 대조 필요',history:[{state:'대기',note:'가상 시민 제보 접수 · 아직 사실 확인 전'}]},
 {id:'demo-report-2',title:'지하차도 입구로 빗물이 흘러들어요',kind:'지하차도',state:'대기',priority:'우선 확인',location:region+' · 가상 지하차도 진입부',time:'T+09분',
  description:'지하차도 입구로 빗물이 흘러드는 모습을 멀리서 봤어요. 안쪽은 보이지 않고 차량이 들어갈 수 있는지도 모르겠어요. 입구에 가까이 가지는 않았어요.',
  unknown:'지하차도 내부 수심·공식 통제 여부 미확인',note:'도로 관리기관 또는 승인된 현장 자료 대조 필요',history:[{state:'대기',note:'가상 시민 제보 접수 · 관측 내용만 기록'}]},
 {id:'demo-report-3',title:'하천변 진입로에 차단봉이 보여요',kind:'통제',state:'보류',priority:'일반 확인',location:region+' · 가상 하천변 진입로',time:'T+05분',
  description:'산책로로 내려가는 길에 차단봉이 놓여 있었어요. 안내문은 멀어서 읽지 못했고 누가 설치했는지, 언제부터 막혔는지는 모르겠어요.',
  unknown:'설치 주체·통제 시작/해제 시각·적용 구간 미확인',note:'공식 통제 자료와 일치하는지 추가 확인',history:[{state:'대기',note:'가상 시민 제보 접수'},{state:'보류',note:'통제 주체·시각 근거 부족'}]},
];}
export function reviewDemo(items:ReviewItem[],id:string,state:ReviewState,note:string):ReviewItem[]{
 const text=note.trim();
 if(!text||text.length>200||!['대기','확인 중','보류','검토 완료'].includes(state)||!id.startsWith('demo-')||!items.some(i=>i.id===id))return items;
 return items.map(i=>i.id===id?{...i,state,note:text,history:[...i.history,{state,note:text}]}:i);
}
export function filterDemoReports(items:ReviewItem[],state:string,kind:string,query:string){
 const q=query.trim().toLocaleLowerCase('ko');
 return items.filter(i=>(!state||i.state===state)&&(!kind||i.kind===kind)&&(!q||(i.title+' '+i.location+' '+i.description).toLocaleLowerCase('ko').includes(q)));
}
