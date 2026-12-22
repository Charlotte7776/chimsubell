import React from 'react';
export class ErrorBoundary extends React.Component<{children:React.ReactNode},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){
    if(this.state.failed)return <main style={{maxWidth:480,margin:'15vh auto',padding:30}}><h1 style={{fontSize:24,fontWeight:700}}>화면을 다시 불러와 주세요</h1><p style={{margin:'20px 0',lineHeight:1.8}}>화면 오류로 현재 위험정보와 경로를 표시할 수 없습니다. 재난문자와 현장 안내를 먼저 확인하세요.</p><button className="primary-button" onClick={()=>window.location.reload()}>앱 새로고침</button></main>;
    return this.props.children;
  }
}
