/* 11-27 지도 이름표 비키기: 위쪽 이름표부터 자리를 잡고, 이미 놓인 이름표와 겹치면 그 아래로 내린다. 좌표는 화면 px. */
export type LabelBox = {left: number; top: number; width: number; height: number};
export function declutterOffsets(boxes: LabelBox[], gap = 3): number[] {
  const order = boxes.map((_, i) => i).filter(i => boxes[i].width > 0).sort((a, b) => boxes[a].top - boxes[b].top);
  const placed: LabelBox[] = [], dy = boxes.map(() => 0);
  for (const i of order) {
    const b = boxes[i]; let d = 0;
    for (let k = 0; k < 12; k++) {
      const hit = placed.find(p => b.left < p.left + p.width + gap && b.left + b.width > p.left - gap && b.top + d < p.top + p.height + gap && b.top + d + b.height > p.top - gap);
      if (!hit) break;
      d = hit.top + hit.height + gap - b.top;
    }
    dy[i] = d; placed.push({...b, top: b.top + d});
  }
  return dy;
}
