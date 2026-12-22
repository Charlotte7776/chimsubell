import React from 'react';
// 12-10 현장 100명 동시 접속 대비: 1254px PNG(822KB)를 384px WebP(약 20KB)로. 가장 큰 쓰임이 164px라 3배 화면에서도 충분하다.
/** 침수벨 2안: 종을 든 차분한 물방울. 서비스 이름은 옆의 실제 텍스트로 표시한다. */
export function BrandLogo({size=32,title}:{size?:number;title?:string}){
 return <img src="/brand/chimsubell/chimsubell-mark-384.webp" width={size} height={size} className="bigeuman-brand-mark chimsubell-brand-mark" alt={title||''} aria-hidden={title?undefined:true} draggable={false} decoding="async" style={{objectFit:'contain'}}/>;
}
