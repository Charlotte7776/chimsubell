import React, { useEffect, useRef, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import { Pictogram } from './Pictogram';
import type { SpeechPart } from '../domain/seniorSpeech';
import { hasNativeAlarm, nativeScreenReaderOn, nativeSpeak, nativeStopSpeak } from './nativeAlarmBridge';


// 11-15: 안드로이드 앱(0.3.4+) 안에서는 기기 음성이 없으므로 앱의 내장 음성으로 읽는다. 옛 앱이거나 실패하면 브라우저 음성으로 넘어간다.
// 결과: done(소리 냄) | stopped(멈춤) | silent(소리를 내지 못함)
// 11-23 사용자 의견(어르신 폰은 오래된 경우가 많다): 한국어 음성 엔진이 없는 폰에서는 녹음 음성만으로 읽는다.
// 한 번 '엔진 없음'으로 확인되면 이 화면을 쓰는 동안 기억한다. 녹음과 기계 음성을 섞지 않아 목소리는 늘 하나다.
let voiceEngineMissing = false;
export const usesRecordedVoice = () => voiceEngineMissing;
export function resetVoiceEngineCheck() { voiceEngineMissing = false; }

async function speak(text: string, cancelled: () => boolean): Promise<'done' | 'stopped' | 'silent'> {
  if (cancelled()) return 'stopped';
  if (hasNativeAlarm()) {
    const result = await nativeSpeak(text);
    if (result === 'done') return 'done';
    if (result === 'stopped' || cancelled()) return 'stopped';
    if (result === 'unavailable') return 'silent'; // 앱이 '한국어 음성 없음'을 확인함
  }
  return browserSpeak(text, cancelled);
}

// 녹음 파일(public/audio/<id>.mp3) 한 개를 끝까지 튼다.
function playRecording(id: string, cancelled: () => boolean, hold: (a: HTMLAudioElement | null) => void) {
  return new Promise<'done' | 'stopped' | 'silent'>(resolve => {
    if (cancelled() || typeof Audio === 'undefined') return resolve(cancelled() ? 'stopped' : 'silent');
    const a = new Audio(`/audio/${id}.mp3`);
    let settled = false;
    const finish = (r: 'done' | 'stopped' | 'silent') => { if (!settled) { settled = true; window.clearTimeout(guard); hold(null); resolve(r); } };
    const guard = window.setTimeout(() => finish('silent'), 20000);
    hold(a);
    a.onended = () => finish('done');
    a.onerror = () => finish('silent');
    a.onpause = () => { if (cancelled()) finish('stopped'); };
    a.play().catch(() => finish('silent'));
  });
}

function browserSpeak(text: string, cancelled: () => boolean) {
  return new Promise<'done' | 'stopped' | 'silent'>(resolve => {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    if (!synth || cancelled()) return resolve(cancelled() ? 'stopped' : 'silent');
    let started = false, settled = false;
    const finish = (r: 'done' | 'stopped' | 'silent') => { if (!settled) { settled = true; window.clearTimeout(guard); resolve(r); } };
    // 11-23: 앱 화면처럼 음성 엔진이 없으면 끝 신호가 오지 않아 멈춰 버릴 수 있다. 글자 수만큼 기다린 뒤 넘어간다.
    const guard = window.setTimeout(() => finish(started ? 'done' : 'silent'), 4000 + text.length * 250);
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ko-KR'; u.rate = 0.9;
    const voice = synth.getVoices().find(v => v.lang?.toLowerCase().startsWith('ko'));
    if (voice) u.voice = voice;
    u.onstart = () => { started = true; };
    u.onend = () => finish('done'); u.onerror = () => finish(started ? 'done' : 'silent');
    synth.speak(u);
  });
}

// auto: 음성 안내(장애인 모드)에서는 화면이 열리거나 읽을 내용이 바뀌면 바로 읽는다. 브라우저가 막으면 버튼으로 다시 들을 수 있다.
// 11-22: 단계별 진동은 useLevelVibration으로 옮겼다(음성 버튼이 없어도 울리고, 같은 단계에서 다시 울리지 않게).
export function SeniorSpeechButton({ parts, auto = false }: { parts: SpeechPart[]; auto?: boolean }) {
  const [current, setCurrent] = useState<string | null>(null);
  const run = useRef(0);
  const audio = useRef<HTMLAudioElement | null>(null);
  const supported = typeof window !== 'undefined' && ('speechSynthesis' in window || 'Audio' in window);

  const stop = () => {
    run.current++;
    audio.current?.pause(); audio.current = null;
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
    if (hasNativeAlarm()) nativeStopSpeak();
    setCurrent(null);
  };
  useEffect(() => stop, []);

  // 11-22 사용자 의견: 녹음(김경화 앵커)과 기기 음성이 섞이면 목소리가 두 개로 들린다. 장소 이름은 녹음할 수 없으므로 모든 문장을 같은 음성(앱 내장 음성, 없으면 브라우저 음성)으로 읽는다.
  // 11-23 사용자 의견(자동 읽기가 안 들림): 자동으로 읽다가 소리가 하나도 안 났으면, 1.5초 뒤 한 번 더 시도하고 그래도 안 되면 버튼을 누르라고 화면에 알린다.
  const [missed, setMissed] = useState(false);
  async function play(isAuto = false, attempt = 0) {
    const id = ++run.current, cancelled = () => run.current !== id;
    setMissed(false);
    let heard = false;
    let recorded = voiceEngineMissing;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (cancelled()) return;
      if (recorded) {
        // 녹음 음성만: 장소 이름처럼 녹음이 없는 문장은 건너뛴다(화면 글자로는 보인다).
        if (!part.id) continue;
        setCurrent(part.text);
        const r = await playRecording(part.id, cancelled, a => { audio.current = a; });
        if (r === 'done') heard = true;
        if (r === 'stopped' && cancelled()) return;
        continue;
      }
      setCurrent(part.text);
      const r = await speak(part.text, cancelled);
      if (r === 'done') heard = true;
      if (r === 'stopped' && cancelled()) return;
      if (r === 'silent' && !heard) {
        // 첫 문장부터 소리가 안 났다 = 음성 엔진 없음. 처음부터 녹음 음성으로 다시 읽는다.
        // 앱에서만 기억한다(브라우저는 '눌러야 소리' 제한일 수 있어 매번 다시 확인).
        recorded = true;
        if (hasNativeAlarm()) voiceEngineMissing = true;
        i = -1;
      }
    }
    if (cancelled()) return;
    setCurrent(null);
    if (isAuto && !heard) {
      if (attempt === 0) window.setTimeout(() => { if (run.current === id) void play(true, 1); }, 1500);
      else setMissed(true);
    }
  }
  const script = parts.map(p => p.text).join('\n');
  // TalkBack(화면 읽기)이 켜져 있으면 자동으로 읽지 않는다. 두 목소리가 겹치지 않게 하고, 버튼으로는 언제든 들을 수 있다.
  useEffect(() => {
    if (!auto || !supported) return;
    let live = true;
    void (hasNativeAlarm() ? nativeScreenReaderOn() : Promise.resolve(false)).then(reader => { if (live && !reader) void play(true); });
    return () => { live = false; };
  }, [auto, script]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!supported) return null;
  return <div className="senior-speech">
    <button type="button" className="senior-speech-button" aria-pressed={current !== null} onClick={() => { if (current !== null) stop(); else void play(); }}>
      {/* 12-07 사용자: 빈 네모가 체크박스처럼 보였다 → 채운 정지 표시 + "읽기 멈추기" */}
      {current !== null ? <><Square size={22} fill="currentColor" aria-hidden="true"/>읽기 멈추기</> :<><Pictogram name="speech" size={32}/>소리로 듣기</>}
    </button>
    {current !== null && <p className="senior-speech-text" aria-live="polite">{current}</p>}
    {missed && current === null && <p className="senior-speech-missed" role="status">자동으로 읽지 못했어요. 위 버튼을 눌러 들어 보세요. 휴대폰 미디어 음량도 확인해 주세요.</p>}
  </div>;
}
