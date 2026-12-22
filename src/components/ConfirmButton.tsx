import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, LoaderCircle } from 'lucide-react';

// 마이크로 인터랙션: 동의·확인을 누르면 "확인 중 → 확인됐어요(녹색)"를 짧게 보여준 뒤 실제 동작을 실행한다.
// 누른 사실이 보이도록만 하고, 동작 자체는 바꾸지 않는다.
export function ConfirmButton({ children, onConfirm, className = '', disabled = false, doneLabel = '확인됐어요', busyLabel = '확인 중…' }: {
  children: ReactNode; onConfirm(): void; className?: string; disabled?: boolean; doneLabel?: string; busyLabel?: string;
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const timers = useRef<number[]>([]);
  useEffect(() => () => { timers.current.forEach(clearTimeout); }, []);
  const click = () => {
    if (state !== 'idle') return;
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return onConfirm();
    setState('busy');
    timers.current.push(window.setTimeout(() => {
      setState('done');
      timers.current.push(window.setTimeout(onConfirm, 500));
    }, 320));
  };
  return <button type="button" className={`${className} confirm-button confirm-${state}`.trim()} disabled={disabled || state !== 'idle'} aria-live="polite" onClick={click}>
    {state === 'idle' ? children : state === 'busy' ? <><LoaderCircle size={22} className="animate-spin" aria-hidden="true"/>{busyLabel}</> : <><Check size={24} aria-hidden="true"/>{doneLabel}</>}
  </button>;
}
