// 11-26 빌드 도구(vite.config.ts)에서만 쓴다. 브라우저 코드에서 불러오지 않는다.

/** 서비스 워커가 미리 받아 둘 화면 파일 목록. version이 바뀌면 새 목록으로 받는다. */
export function assetManifestFrom(fileNames: string[]) {
  const files = fileNames.filter(f => /^assets\/[^/]+\.(js|css)$/.test(f)).map(f => '/' + f).sort();
  let h = 0;
  for (const ch of files.join('|')) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return { version: (h >>> 0).toString(36), files };
}

/**
 * dvh·svh·lvh(Chrome 108·Safari 15.4 미만에서 없음) 선언 앞에 같은 값의 vh 선언을 넣는다.
 * 모르는 브라우저는 뒤 선언을 버리고 앞의 vh를 쓰고, 아는 브라우저는 뒤의 dvh를 쓴다.
 * 사용자 정의 속성(--x)은 값이 그대로 저장돼 대체 효과가 없으므로 건드리지 않는다.
 */
export function addViewportFallbacks(css: string): string {
  return css.replace(/([{;])(\s*)([a-zA-Z-]+)(\s*):([^;{}]*)/g, (all, sep: string, sp: string, prop: string, sp2: string, value: string) => {
    if (prop.startsWith('--') || !/\d[dsl]vh\b/.test(value)) return all;
    return `${sep}${sp}${prop}${sp2}:${value.replace(/(\d)[dsl]vh\b/g, '$1vh')};${prop}:${value}`;
  });
}

/** :has(.클래스) 대체에 쓰는 클래스 접두사. 런타임(polyfills.ts)이 조상 요소에 같은 이름을 붙인다. */
export const HAS_PREFIX = 'has-';

/**
 * :has(.클래스)가 든 규칙(Chrome 105·Safari 15.4 미만에서 규칙 전체가 버려짐) 바로 뒤에
 * :has(.x) → .has-x 로 바꾼 같은 규칙을 덧붙인다. :has(input:focus-visible) 같은 복잡한 경우는 그대로 둔다.
 */
export function addHasFallbacks(css: string): string {
  return css.replace(/([^{}]+)\{([^{}]*)\}/g, (all, selector: string, body: string) => {
    if (!selector.includes(':has(')) return all;
    const alt = selector.replace(/:has\(\s*\.([a-zA-Z0-9_-]+)\s*\)/g, `.${HAS_PREFIX}$1`);
    if (alt === selector || alt.includes(':has(')) return all;
    // 맨 앞 규칙이면 @charset "..."; 같은 앞부분이 함께 잡히므로 ; 뒤만 선택자로 쓴다.
    return `${all}${alt.slice(alt.lastIndexOf(';') + 1).trim()}{${body}}`;
  });
}
