import { booleanIntersects } from '@turf/boolean-intersects';
import { booleanValid } from '@turf/boolean-valid';
import { kinks } from '@turf/kinks';
import type { Geometry, Position, LineString, Polygon, MultiPolygon } from 'geojson';

export function positions(g: Geometry): Position[] {
  if(g.type==='GeometryCollection')return g.geometries.flatMap(positions);
  const walk=(x: any): Position[] => Array.isArray(x)&&typeof x[0]==='number'?[x]:Array.isArray(x)?x.flatMap(walk):[];
  return walk(g.coordinates);
}
export function validateGeometry(g: Geometry) {
  if(!g || !['Point','LineString','MultiLineString','Polygon','MultiPolygon'].includes(g.type))throw new Error('지원하지 않는 도형입니다. 점·선·면만 허용합니다.');
  const pts=positions(g);
  if(!pts.length || pts.some(p=>p.length<2||!p.every(Number.isFinite)||p[0]<124||p[0]>132||p[1]<32||p[1]>39))throw new Error('한국 범위 밖 또는 잘못된 좌표입니다. 원본 CRS/축 순서를 확인하세요.');
  if(!booleanValid(g))throw new Error('유효하지 않은 도형입니다. 폐합·중복점·링 구조를 확인하세요.');
  if(g.type==='Polygon'||g.type==='MultiPolygon') {
    const polys=g.type==='Polygon'?[g.coordinates]:g.coordinates;
    for(const coordinates of polys) {
      if(kinks({type:'Polygon',coordinates}).features.length)throw new Error('자기 교차 폴리곤은 정답 자료로 사용할 수 없습니다.');
    }
  }
}
export function intersects(a: Geometry,b: Geometry) { return booleanIntersects(a,b); }
export function pointInGeometry(location: Position,g: Geometry) { return intersects({type:'Point',coordinates:location},g); }
export type Surface = Polygon | MultiPolygon;
export type RoadLine = LineString;
