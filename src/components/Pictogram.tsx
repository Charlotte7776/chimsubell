import React from 'react';

export type PictogramName = 'home' | 'map' | 'shelter' | 'senior' | 'standard' | 'speech' | 'warning' | 'phone' | 'change' | 'consent' | 'accessible';
const shapes: Record<PictogramName, React.ReactNode> = {
  home: <><path d="M64 228L230 72L380 220" fill="#1D6FD1"/><path d="M96 208V424H326V208" fill="#EAF3FF"/><path d="M184 424V312H248V424" fill="#F0B429"/><path d="M376 442S292 358 292 298A84 84 0 0 1 460 298C460 358 376 442 376 442Z" fill="#1D6FD1"/><circle cx="376" cy="298" r="22" fill="white" stroke="none"/></>,
  map: <><path d="M64 112L190 64L322 112L448 64V400L322 448L190 400L64 448Z" fill="#EAF3FF"/><path d="M190 64L322 112V448L190 400Z" fill="#1D6FD1"/><path d="M64 284L190 232L322 280L448 232" stroke="#243B53"/><path d="M190 64V400M322 112V448"/></>,
  shelter: <><path d="M80 448V64H310V448" fill="white" stroke="#157347"/><path d="M80 448L236 404V108L80 64Z" fill="#157347" stroke="#157347"/><circle cx="192" cy="260" r="14" fill="white" stroke="none"/><path d="M302 248H454M394 188L454 248L394 308" stroke="#157347"/><path d="M48 448H354"/></>,
  // 10-31 사용자 선택 ① 친근한 얼굴(흰머리·큰 안경·미소·파란 상의). 원본 output/senior-icon-options-20261031/01-friendly-face.svg(viewBox 64)를 8배로 맞춤.
  senior: <g transform="scale(8)" strokeWidth="3.5"><path d="M9 61C10 51 20 47 32 47S54 51 55 61" fill="#1D6FD1"/><path d="M12 25C12 13 20 8 32 8S52 13 52 25V34C52 46 44 54 32 54S12 46 12 34Z" fill="#FFE7CC"/><path d="M12 26C8 16 14 8 23 8C28 3 37 5 42 9C52 9 56 18 52 26C46 25 42 21 39 17C33 24 22 26 12 26Z" fill="#EEF3F8"/><rect x="15" y="28" width="14" height="12" rx="5" fill="#EAF3FF"/><rect x="35" y="28" width="14" height="12" rx="5" fill="#EAF3FF"/><path d="M29 32H35M12 30H15M49 30H52"/><path d="M27 45Q32 49 37 45"/></g>,
  standard: <><path d="M208 104L80 232L208 360" stroke="#1D6FD1" strokeWidth="48"/><path d="M88 232H306Q432 232 432 360V408" strokeWidth="48"/></>,
  speech: <><path d="M64 200H146L266 104V408L146 312H64Z" fill="#1D6FD1"/><path d="M336 188Q392 256 336 324M398 120Q500 256 398 392"/></>,
  warning: <><path d="M256 54L458 388H54Z" fill="#F0B429"/><path d="M256 174V252" strokeWidth="38"/><circle cx="256" cy="312" r="19" fill="#243B53" stroke="none"/><path d="M64 450Q112 414 160 450Q208 486 256 450Q304 414 352 450Q400 486 448 450" stroke="#1D6FD1"/></>,
  phone: <><path d="M146 72L218 166L164 226Q204 304 284 346L346 290L440 362C430 416 402 450 356 446C214 432 80 298 66 156C62 110 96 82 146 72Z" fill="#B3261E"/><path d="M302 78Q402 90 434 190M298 148Q352 156 366 208" stroke="#B3261E"/></>,
  change: <><g transform="translate(-24 -16) scale(.84)"><path d="M256 448S104 302 104 194A152 152 0 0 1 408 194C408 302 256 448 256 448Z" fill="#1D6FD1"/><circle cx="256" cy="192" r="48" fill="white"/></g><path d="M306 338H452L414 300M452 414H306L344 452" stroke="#243B53"/></>,
  consent: <><g transform="translate(-28 -24) scale(.88)"><path d="M256 448S104 302 104 194A152 152 0 0 1 408 194C408 302 256 448 256 448Z" fill="#1D6FD1"/><circle cx="256" cy="192" r="48" fill="white"/></g><path d="M290 384L340 434L450 314" stroke="white" strokeWidth="60"/><path d="M290 384L340 434L450 314" stroke="#157347" strokeWidth="34"/></>,
  // 11-21 사용자 선택 S1: 국제 장애인 기호(휠체어)를 같은 선 굵기·색으로 다시 그림. 장애인 모드(음성 안내·단계별 진동) 표시.
  accessible: <><circle cx="230" cy="86" r="38" fill="#1D6FD1" stroke="#1D6FD1"/><path d="M220 150V290H340L380 400"/><path d="M220 210H320"/><path d="M160 250A110 110 0 1 0 330 390"/></>,
};
export function Pictogram({name,size=32,className,title}: {name:PictogramName;size?:number;className?:string;title?:string}) {
 return <svg viewBox="0 0 512 512" width={size} height={size} className={['bigeuman-pictogram',className].filter(Boolean).join(' ')} fill="none" stroke="#243B53" strokeWidth="32" strokeLinecap="round" strokeLinejoin="round" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} focusable="false">{shapes[name]}</svg>;
}
