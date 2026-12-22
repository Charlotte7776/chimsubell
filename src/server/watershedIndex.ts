// 11-23 전국 표준유역(WAMIS, 자료년도 2010, 850개) 판정. 원본 SHP(WGS84 경위도)를 그대로 읽어 "이 점이 어느 표준유역인가"만 답한다.
// 쓰임: 하천 수위를 '올리기 전용'으로 쓸지 정할 때, 조회 위치와 관측소가 같은 유역(또는 같은 중권역 + 하천 범람 예상 구역)인지 확인.
// 원본 위치: 운영 /data/cache/wamis/mgnl_sbsn_bsn.{shp,dbf} (공개 폴더 아님).
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inRecord, readDbfColumn, readPolygonShp, type ShapeRecord } from './floodZones';

export type WatershedHit = { basinId: string; basinName: string; midBasinId: string };

export class WatershedIndex {
  private recs: Array<{ id: string; name: string; rec: ShapeRecord }> = [];
  get size() { return this.recs.length; }
  static fromBuffers(shp: Buffer, dbf: Buffer) {
    const idx = new WatershedIndex(); const recs = readPolygonShp(shp), ids = readDbfColumn(dbf, 'stdbsncd'), names = readDbfColumn(dbf, 'stdbsnnm');
    recs.forEach((rec, i) => { if (rec.rings.length && /^\d{6}$/.test(ids[i] ?? '')) idx.recs.push({ id: ids[i], name: names[i] ?? '', rec }); });
    return idx;
  }
  static async open(dir: string, base = 'mgnl_sbsn_bsn') {
    const [shp, dbf] = await Promise.all([readFile(join(dir, base + '.shp')), readFile(join(dir, base + '.dbf'))]);
    return WatershedIndex.fromBuffers(shp, dbf);
  }
  /** 경위도 점 → 표준유역. 중권역 = 표준유역 코드 앞 4자리. 바다·국외면 null. */
  lookup(lat: number, lng: number): WatershedHit | null {
    for (const r of this.recs) if (inRecord(lng, lat, r.rec)) return { basinId: r.id, basinName: r.name, midBasinId: r.id.slice(0, 4) };
    return null;
  }
}
