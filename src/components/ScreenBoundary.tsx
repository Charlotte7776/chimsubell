import React from 'react';

/** A missing chunk after a deploy must not leave a blank emergency-information UI. */
// 11-23 사용자 의견(비행기 모드에서 '화면을 불러오지 못했습니다'가 계속 남음): 인터넷이 돌아오면 버튼을 누르지 않아도 스스로 다시 연다.
// 서버 상태 주소(/api/health)가 응답하는지 4초마다 확인하고, 'online' 신호가 오면 바로 확인한다.
export const SCREEN_RETRY_MS = 4000;
const RELOAD_KEY = 'rainpath.screen-auto-reload-at';
export const AUTO_RELOAD_GAP_MS = 60_000;
export function recentAutoReload(now = Date.now(), storage: Pick<Storage,'getItem'> | null = safeSession()) {
  try { const at = Number(storage?.getItem(RELOAD_KEY) || 0); return at > 0 && now - at < AUTO_RELOAD_GAP_MS; } catch { return false; }
}
function markAutoReload(now = Date.now()) { try { safeSession()?.setItem(RELOAD_KEY, String(now)); } catch { /* 저장 못 하면 그냥 다시 연다 */ } }
function safeSession(): Storage | null { try { return typeof window === 'undefined' ? null : window.sessionStorage; } catch { return null; } }
export class ScreenBoundary extends React.Component<{children:React.ReactNode},{failed:boolean}> {
  state={failed:false};
  private timer?: number;
  private checking=false;
  static getDerivedStateFromError(){return {failed:true};}
  componentDidUpdate(){ if(this.state.failed&&this.timer===undefined)this.startWatching(); }
  componentDidMount(){ if(this.state.failed&&this.timer===undefined)this.startWatching(); }
  private unmounted=false;
  componentWillUnmount(){ this.unmounted=true; this.stopWatching(); }
  private onOnline=()=>{ void this.check(); };
  private startWatching(){
    if(typeof window==='undefined')return;
    window.addEventListener('online',this.onOnline);
    this.timer=window.setInterval(()=>{ void this.check(); },SCREEN_RETRY_MS);
  }
  private stopWatching(){
    if(typeof window==='undefined')return;
    window.removeEventListener('online',this.onOnline);
    if(this.timer!==undefined){window.clearInterval(this.timer);this.timer=undefined;}
  }
  private async check(){
    if(this.checking||(typeof navigator!=='undefined'&&navigator.onLine===false))return;
    this.checking=true;
    try{
      // 11-26 Codex: 응답이 오래 걸리면 확인이 멈추고, 화면을 떠난 뒤 늦은 응답이 새로고침하던 문제.
      const r=await fetch('/api/health',{cache:'no-store',signal:AbortSignal.timeout(3500)});
      if(this.unmounted)return;
      if(r.ok){
        this.stopWatching();
        // 11-26 서버가 정상인데도 화면 오류가 나면(코드·브라우저 기능 문제) 다시 열어도 또 실패한다.
        // 4초마다 새로고침이 끝없이 반복되지 않게, 1분 안에 이미 한 번 자동으로 다시 열었으면 버튼만 남긴다.
        if(recentAutoReload())return;
        markAutoReload();
        window.location.reload();
      }
    }catch{/* 아직 연결 안 됨 */}finally{this.checking=false;}
  }
  render(){
    if(!this.state.failed)return this.props.children;
    return <section className="screen-loading" role="alert">
      <h1>화면을 불러오지 못했습니다</h1>
      <p>인터넷이 다시 연결되면 자동으로 다시 열어요.</p>
      <button className="primary-button" onClick={()=>window.location.reload()}>지금 다시 열기</button>
      <p>공식 재난 안내와 현장 통제를 우선하세요.</p>
    </section>;
  }
}
