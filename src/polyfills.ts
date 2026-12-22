// 11-26 오래된 브라우저 대비. 아래 기능이 없으면 관제 웹·/demo가 "화면을 불러오지 못했습니다"로 막혔다
// (헤드리스 Chrome에서 AbortSignal.timeout을 지우고 /dashboard를 열어 재현).
// AbortSignal.timeout: Chrome 103·Safari 16, AbortSignal.any: Chrome 116·Safari 17.4,
// Object.hasOwn·Array/String.prototype.at: Chrome 92~93·Safari 15.4. main.tsx에서 가장 먼저 불러온다.
type AbortSignalStatics = { timeout?: (ms: number) => AbortSignal; any?: (signals: AbortSignal[]) => AbortSignal };

export function installPolyfills(g: typeof globalThis = globalThis) {
  const AS = (g as unknown as { AbortSignal?: AbortSignalStatics }).AbortSignal;
  const AC = (g as unknown as { AbortController?: typeof AbortController }).AbortController;
  if (AS && AC && typeof AS.timeout !== 'function') {
    AS.timeout = (ms: number) => {
      const c = new AC();
      setTimeout(() => {
        let reason: unknown;
        try { reason = new DOMException('signal timed out', 'TimeoutError'); } catch { reason = new Error('TimeoutError'); }
        c.abort(reason);
      }, ms);
      return c.signal;
    };
  }
  if (AS && AC && typeof AS.any !== 'function') {
    AS.any = (signals: AbortSignal[]) => {
      const c = new AC();
      for (const s of signals) {
        if (s.aborted) { c.abort(s.reason); return c.signal; }
      }
      const onAbort = (e: Event) => {
        const s = e.target as AbortSignal;
        for (const x of signals) x.removeEventListener('abort', onAbort);
        c.abort(s.reason);
      };
      for (const s of signals) s.addEventListener('abort', onAbort);
      return c.signal;
    };
  }
  const O = g.Object as unknown as { hasOwn?: (o: object, k: PropertyKey) => boolean };
  if (typeof O.hasOwn !== 'function') O.hasOwn = (o: object, k: PropertyKey) => Object.prototype.hasOwnProperty.call(o, k);
  const atImpl = function (this: { length: number; [i: number]: unknown }, n: number) {
    n = Math.trunc(n) || 0;
    if (n < 0) n += this.length;
    return n < 0 || n >= this.length ? undefined : this[n];
  };
  for (const P of [g.Array?.prototype, g.String?.prototype] as unknown as Array<{ at?: unknown } | undefined>) {
    if (P && typeof P.at !== 'function') Object.defineProperty(P, 'at', { value: atImpl, writable: true, configurable: true });
  }
  // signal.throwIfAborted: Chrome 100·Safari 15.4. 없으면 실시간 자료 수신(liveStream)이 조용히 0건이 된다(Codex 11-26).
  const ASP = (g as unknown as { AbortSignal?: { prototype?: { throwIfAborted?: unknown } } }).AbortSignal?.prototype;
  if (ASP && typeof ASP.throwIfAborted !== 'function') {
    Object.defineProperty(ASP, 'throwIfAborted', { configurable: true, writable: true, value(this: AbortSignal) {
      if (!this.aborted) return;
      let reason: unknown = this.reason;
      if (reason === undefined) { try { reason = new DOMException('signal is aborted', 'AbortError'); } catch { reason = new Error('AbortError'); } }
      throw reason;
    } });
  }
  // <dialog>.showModal/show/close: Safari 15.4 미만에는 없다. 없으면 위치 안내·알림 창을 열다 시민 앱 전체가 멈춘다(Codex 11-26).
  // 단순 대체: open 속성을 켜고 화면 가운데 고정. 바깥 클릭·초점 가두기 같은 세부 동작은 없다.
  const doc = (g as unknown as { document?: Document }).document;
  const HTMLEl = (g as unknown as { HTMLElement?: typeof HTMLElement }).HTMLElement;
  if (doc && HTMLEl) {
    const DialogProto = ((g as unknown as { HTMLDialogElement?: typeof HTMLDialogElement }).HTMLDialogElement?.prototype ?? HTMLEl.prototype) as unknown as Record<string, unknown>;
    if (typeof DialogProto.showModal !== 'function') {
      const open = function (this: HTMLElement) {
        this.setAttribute('open', '');
        Object.assign(this.style, { display: 'block', position: 'fixed', inset: '0', margin: 'auto', zIndex: '2147483000', maxWidth: 'calc(100vw - 32px)', maxHeight: 'calc(100vh - 32px)', overflow: 'auto', background: '#fff' });
      };
      Object.defineProperty(DialogProto, 'showModal', { configurable: true, writable: true, value: open });
      if (typeof DialogProto.show !== 'function') Object.defineProperty(DialogProto, 'show', { configurable: true, writable: true, value: open });
      if (typeof DialogProto.close !== 'function') Object.defineProperty(DialogProto, 'close', { configurable: true, writable: true, value(this: HTMLElement) {
        if (!this.hasAttribute('open')) return;
        this.removeAttribute('open'); this.style.display = 'none';
        this.dispatchEvent(new Event('close'));
      } });
    }
  }
  installHasShim(g);
}
// 11-26 Codex P2: :has()를 모르는 브라우저(Chrome 105·Safari 15.4 미만)에서는 알림 아래 여백·지도 실패 배치·훈련 배치 보정이 사라졌다.
// 빌드가 :has(.x) 규칙마다 .has-x 대체 규칙을 덧붙이고(src/build/legacySupport.ts), 여기서 .x를 품은 조상 요소에 has-x를 붙인다.
export const HAS_TRACKED_CLASSES = ['danger-alarm-bar', 'shelter-cctv', 'senior-demo-notice', 'map-empty', 'training-live-banner'];
export function markHasAncestors(root: ParentNode & { querySelectorAll: Document['querySelectorAll'] }, classes = HAS_TRACKED_CLASSES, marked = new Set<Element>()) {
  const next = new Map<Element, Set<string>>();
  for (const cls of classes) {
    for (const el of Array.from(root.querySelectorAll('.' + cls))) {
      for (let p = el.parentElement; p; p = p.parentElement) {
        const set = next.get(p) ?? new Set<string>(); set.add('has-' + cls); next.set(p, set);
      }
    }
  }
  // 이미 같은 상태면 건드리지 않는다(classList.remove는 없는 이름이어도 속성 변경 신호를 내서 감시가 끝없이 돈다).
  const drop = (el: Element, name: string) => { if (el.classList.contains(name)) el.classList.remove(name); };
  for (const el of marked) if (!next.has(el)) for (const cls of classes) drop(el, 'has-' + cls);
  for (const [el, set] of next) {
    for (const cls of classes) { const name = 'has-' + cls; if (set.has(name)) { if (!el.classList.contains(name)) el.classList.add(name); } else drop(el, name); }
  }
  marked.clear(); for (const el of next.keys()) marked.add(el);
  return marked;
}
function installHasShim(g: typeof globalThis) {
  const doc = (g as unknown as { document?: Document }).document;
  const CSSApi = (g as unknown as { CSS?: { supports?: (q: string) => boolean } }).CSS;
  const MO = (g as unknown as { MutationObserver?: typeof MutationObserver }).MutationObserver;
  if (!doc || !MO) return;
  try { if (CSSApi?.supports?.('selector(:has(a))')) return; } catch { /* supports 자체가 없으면 대체 사용 */ }
  const marked = new Set<Element>(); let queued = false;
  const run = () => { queued = false; try { markHasAncestors(doc, HAS_TRACKED_CLASSES, marked); } catch { /* 표시 보정 실패는 무시 */ } };
  const schedule = () => { if (queued) return; queued = true; setTimeout(run, 50); };
  const start = () => { run(); new MO(schedule).observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] }); };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start, { once: true }); else start();
}
// 저장소 getter 자체가 예외를 던지는 환경(일부 시크릿·사파리 제한)에서도 렌더가 멈추지 않게.
export function safeLocalStorage(): Storage | undefined {
  try { return typeof localStorage === 'undefined' ? undefined : localStorage; } catch { return undefined; }
}
installPolyfills();
