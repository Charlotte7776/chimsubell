import React, { useId, type ReactNode } from 'react';
import { ChevronRight, CircleHelp, CloudRain, DoorOpen, MapPin, Phone, MessageSquareWarning, TriangleAlert, Umbrella, Waves } from 'lucide-react';
import { TrafficLight, ForecastIcon } from './TrafficLight';
import type { AIRiskAnalysis, LiveWeather } from '../types';
import type { ScreenType } from '../domain/screenHistory';
import type { HomeDisclosure } from '../domain/homePresentation';
import type { ObservationTimingOptions } from '../domain/observationTiming';
import { seniorHomePresentation } from '../domain/seniorHome';
import { seniorSpeechScript, type SpeechExtras } from '../domain/seniorSpeech';
import { SeniorSpeechButton } from './SeniorSpeechButton';
import { Emergency119 } from './Emergency119';
import { AccessibilitySettingsView } from './AccessibilitySettings';
import { TextScaleControl } from './DisplaySettings';
import type { AccessibilityFeature, AccessibilityPrefs } from '../domain/accessibilityPrefs';
import type { TextScale } from '../domain/displayPreferences';
import { Skeleton } from './Skeleton';
import { Pictogram } from './Pictogram';
import { CurrentRegionButton } from './CurrentRegionButton';
import type { AlertCheck } from '../domain/alertRelevance';
import { AlertCheckDetails, alertCheckLeads, combinedLight, EasyAlertLine } from './AlertCheckCard';
import { overrideAction, overrideLine, overrideRaises, type PublicLevelOverride } from '../domain/levelOverride';



export interface SeniorHomeViewProps {
  risk: AIRiskAnalysis; disclosure: HomeDisclosure; locationLabel: string; lastUpdated: string;
  weather?: LiveWeather; rainValue: number; rainAvailable: boolean; observation: ObservationTimingOptions;
  synthetic?: boolean; offline?: boolean; gpsLocation?: boolean; gpsLoading?: boolean; loading?: boolean; error?: string | null;
  initialLoading?: boolean; voice?: boolean;
  communityNotice?: string | null; evidence?: ReactNode; mapPreview?: ReactNode; observations?: ReactNode;
  /* 11-01: 실제 재난문자 수신 줄(OfficialAlertNotice compact senior). 없으면 기존 미연계 고정 문구. */
  alertNotice?: ReactNode;
  /* 11-19 2단계 판단(내 지역 재난문자 → 위험/주의). 별도 카드 없이 큰 상태 카드 안에서 보여 준다. */
  alertCheck?: AlertCheck;
  /* 12-07 관제 담당자가 올린 단계(올리기만·3시간). */
  operator?: PublicLevelOverride | null;
  /* 11-01 가족 피드백: 관측 줄·버튼 대신 큰 4칸(비·예보·하천·대피시설) + 위험 제보. 없으면 기존 구성. */
  tiles?: {rain:number|null;forecast:number|null;river:number|null;shelters:number};
  /* 11-21 장애인 모드 음성에 넣을 새 카드 내용(2단계 판단·추천 대피소·확인된 위험 구간). */
  voiceExtras?: Pick<SpeechExtras, 'alert' | 'shelter' | 'confirmed' | 'flood'>;
  /* 11-22: 장애인 모드(접근성 설정). 주면 홈 아래에서 열 수 있다(어르신 모드에는 더보기가 없다). */
  a11y?: AccessibilityPrefs; a11ySaved?: boolean;
  onMaster?(on: boolean): void; onPreset?(preset: 'vision' | 'hearing', on: boolean): void; onFeature?(feature: AccessibilityFeature, on: boolean): void;
  textScale?: TextScale; onTextScale?(scale: TextScale): void;
  onNavigate(screen: ScreenType): void; onChooseLocation(): void; onGps(): void; onRefresh(): void;
}
// 글 대신 그림·한 문장으로(10-31 가족 이용자 의견). 단계별 머리말과 픽토그램만 다르고 판단값은 그대로다.
const HEADLINE: Record<string, { text: string; icon: React.ElementType; eyebrow: string }> = {
  위험: { text: '침수 위험!', icon: TriangleAlert, eyebrow: '위험 경고' },
  경계: { text: '침수 경계!', icon: TriangleAlert, eyebrow: '위험 경고' },
  주의: { text: '주의하세요', icon: CloudRain, eyebrow: '주의' },
  낮음: { text: '위험 낮음', icon: Umbrella, eyebrow: '현재 상태' },
  '판단 보류': { text: '판단 보류', icon: CircleHelp, eyebrow: '확인 중' },
};
export function SeniorHomeView({ risk, disclosure, locationLabel, lastUpdated, synthetic = false, offline = false,
  gpsLocation = false, gpsLoading = false, initialLoading = false, voice = false, error, communityNotice, mapPreview, observations, alertNotice, alertCheck, operator, tiles, voiceExtras, a11y, a11ySaved = true, onMaster, onPreset, onFeature, textScale, onTextScale, onNavigate, onChooseLocation }: SeniorHomeViewProps) {
  const heading = useId(), base = seniorHomePresentation(risk, disclosure, {synthetic, offline});
  const fired = alertCheck?.state === 'triggered' ? alertCheck : null;
  // 11-22: 재난문자 판단 '주의'보다 기존 판단(위험·경계)이 높으면 제목·할 일은 기존 판단을 따른다(신호등과 같게).
  const checked = fired && alertCheckLeads(risk, fired) ? fired : null;
  const smsFirst = a11y?.on === true && a11y.hearing === true;
  const autoLight = alertCheck ? combinedLight(risk, alertCheck) : base.level;
  // 12-07 관제 담당자가 올린 단계(올리기만·3시간). 자동 단계보다 높을 때만 앞선다.
  const raised = !synthetic && operator && overrideRaises(autoLight, operator) ? operator : null;
  const light = raised ? raised.level : autoLight;
  const view = raised ? { ...base, level: raised.level, elevated: raised.level === '위험' || raised.level === '경계', title: overrideAction(raised.level), explanation: overrideLine(raised), status: overrideLine(raised) }
    : checked ? { ...base, level: light ?? base.level, elevated: light === '위험' || light === '경계', title: checked.action, explanation: checked.brief, status: `내 지역 재난문자 판단 · ${checked.level}` } : base;
  const head = (raised ? HEADLINE[raised.level] : checked ? HEADLINE[checked.level === '위험' ? '위험' : (light === '경계' ? '경계' : '주의')] : HEADLINE[view.level]) ?? HEADLINE['판단 보류'], Icon = head.icon;
  const status = initialLoading ? <Skeleton lines={2} label="위험 단계를 확인하는 중"/> : <section className={`senior-action-card senior-status ${view.elevated ? 'elevated' : ''} level-${view.level === '판단 보류' ? 'pending' : view.level}`} aria-labelledby={heading}>

    {tiles ? <h2 id={heading} className="senior-headline senior-headline-signal"><TrafficLight level={view.level} size="lg"/><span>{head.text}</span></h2>
      : <h2 id={heading} className="senior-headline">{view.elevated ? <Pictogram name="warning" size={56}/> : <Icon size={40} aria-hidden="true" className="senior-headline-icon"/>}{head.text}</h2>}
    <p className="senior-action-line">{view.title}</p>
    <span className="sr-only">{view.status}</span>
    {/* 11-01 2차 의견: 문장 단위로 줄을 나눠 읽기 쉽게. */}
    {!synthetic&&<p className="senior-caption">{view.explanation.replace(/([.!?요])\s+/g,'$1\n').split('\n')/* 11-26 후방탐색 정규식은 Safari 16.4 미만에서 오류 */.map((line,i)=><React.Fragment key={i}>{i>0&&<br/>}{line}</React.Fragment>)}</p>}
    {fired && <EasyAlertLine check={fired}/>}
    {fired && <AlertCheckDetails check={fired}/>}
    {offline && <p className="senior-caption">오프라인 · 최신 자료 미확인</p>}
    {/* 11-23 홍수위험지도 침수 예상 구역: 어르신 화면은 단계를 올렸을 때만 한 줄. */}
    {!synthetic && risk.floodZone?.raised && <p className="current-flood-line">큰비 때 잠길 수 있는 곳이라 한 단계 올렸어요</p>}
    {voice && <SeniorSpeechButton auto parts={seniorSpeechScript(view.level, locationLabel, {synthetic, offline, ...voiceExtras})}/>}

  </section>;
  return <div className="mobile-screen senior-home senior-simple senior-at-glance" data-home-layout="risk-observations-actions">
    <section className="senior-home-header" aria-label="살피는 지역">
      <CurrentRegionButton className="senior-location" onClick={onChooseLocation} label="지역 확인·바꾸기" busy={gpsLoading} confirmed={gpsLocation&&!synthetic}>
        <Pictogram name="home" size={44}/><span><small>{gpsLoading ? '위치 확인 중' : gpsLocation && !synthetic ? '살피는 지역 · 현재 위치' : '살피는 지역'}</small><strong>{locationLabel}</strong></span><span className="senior-location-hint">현재 지역<br/>확인</span><ChevronRight size={26} aria-hidden="true"/>
      </CurrentRegionButton>
    </section>
    <main className="senior-home-content">
      <h1 className="sr-only">어르신 모드 내 지역 홈</h1>
      {synthetic &&<p className="senior-demo-notice">합성 시연 · 실제 관측·경보·경로가 아니에요.</p>}
      {status}
      {tiles ? <>
      {error && !synthetic && <p role="alert" className="senior-error">최신 정보 일부 미확인 · 휴대폰 재난문자를 확인하세요.</p>}
      {/* 11-01 2차 의견: 관측 3칸은 위험 단계 바탕색, 대피시설·위험 제보는 넓은 줄로 기존 색(민트·연분홍). */}
      <div className="senior-tiles senior-tiles-3" role="group" aria-label="내 지역 한눈에 보기" data-level={view.level==='판단 보류'?'pending':view.level}>
        <button className="senior-tile" onClick={()=>onNavigate('map')}><CloudRain size={28} aria-hidden="true"/><span>비<br/>강수량</span><b>{tiles.rain===null?'—':`${tiles.rain}`}<small>mm</small></b></button>
        <button className="senior-tile" onClick={()=>onNavigate('map')}><ForecastIcon size={28}/><span>강수<br/>예보</span><b>{tiles.forecast===null?'—':`${tiles.forecast}`}<small>mm</small></b></button>
        <button className="senior-tile" onClick={()=>onNavigate('map')}><Waves size={28} aria-hidden="true"/><span>하천<br/>수위</span><b>{tiles.river===null?'—':`${tiles.river}`}<small>m</small></b></button>
        <button className="senior-wide senior-wide-shelter" aria-label="대피시설 확인하기" onClick={()=>onNavigate('shelter')}><Pictogram name="shelter" size={28}/><span>대피 시설</span><b>{tiles.shelters}곳</b><ChevronRight size={22} aria-hidden="true"/></button>
        <button className="senior-wide senior-wide-report" onClick={()=>onNavigate('report')}><MessageSquareWarning size={26} aria-hidden="true"/><span>위험 제보</span><ChevronRight size={22} aria-hidden="true"/></button>
      </div>
      {view.elevated&&<Emergency119 className="senior-119" smsFirst={smsFirst}/>}
      {communityNotice && !synthetic && <p className="senior-community">검토 제보에 관한 안내가 있어요. 지도에서 확인하세요. 제보만으로 통행 안전을 판단할 수 없어요.</p>}
      </> : <>
      <section className="senior-observations" aria-label="내 지역 비와 수위"><h2 className="sr-only">비와 수위 한눈에 보기</h2>{observations??<p>관측지표 미확인</p>}</section>

      {error && !synthetic && <p role="alert" className="senior-error">최신 정보 일부 미확인 · 휴대폰 재난문자와 현장 안내를 확인하세요.</p>}

      <button className="home-facility-bar" aria-label="대피시설 확인하기" onClick={()=>onNavigate('shelter')}><Pictogram name="shelter" size={28}/><strong>대피시설 확인</strong><span aria-hidden="true">›</span></button>
      <div className="home-secondary-actions"><button className="home-map-action" onClick={()=>onNavigate('map')}><Pictogram name="map" size={24}/>지도 크게 보기</button><button className="home-report-action" onClick={()=>onNavigate('report')}><MessageSquareWarning size={24}/>위험 제보</button></div>
      <div className="senior-contact-line"><small>개방·출입구·빈자리 별도 확인</small></div>
      {view.elevated&&<Emergency119 className="senior-119" smsFirst={smsFirst}/>}
      {communityNotice && !synthetic && <p className="senior-community">검토 제보에 관한 안내가 있어요. 지도에서 확인하세요. 제보만으로 통행 안전을 판단할 수 없어요.</p>}
      </>}
      {/* 11-21: 어르신 모드에는 더보기가 없어서, 홈에서 장애인 모드를 켜고 끈다(꺼져 있어도 보여야 처음 켤 수 있다). */}
      {a11y && onMaster && onPreset && onFeature && <section className="senior-a11y-entry" aria-label="장애인 모드와 글자 크기">
        <AccessibilitySettingsView prefs={a11y} saved={a11ySaved} onMaster={onMaster} onPreset={onPreset} onFeature={onFeature}/>
        {textScale && onTextScale && <TextScaleControl value={textScale} onChange={onTextScale}/>}
      </section>}
      {alertNotice ?? <p className="senior-footnote">공식 재난문자 미연계 · 발령 여부를 확인할 수 없습니다. 휴대폰 재난문자와 현장 통제가 우선이에요.</p>}

    </main>
  </div>;
}
