import React from 'react';
import { School, Landmark, Dumbbell, House, Building2, GraduationCap, Baby, Armchair, HandHeart, Church, Hotel, Library, Tent, Building } from 'lucide-react';
import { facilityKind, type FacilityKind } from '../domain/facilityKind';
const icons: Record<FacilityKind, React.ComponentType<{ size?: number; strokeWidth?: number; 'aria-hidden'?: boolean }>> = {
  school: School, university: GraduationCap, kids: Baby, civic: Landmark, gym: Dumbbell, elderly: Armchair, community: House,
  welfare: HandHeart, religious: Church, lodging: Hotel, library: Library, training: Tent, apartment: Building, building: Building2,
};
export function FacilityPictogram({ name, size = 40 }: { name: string; size?: number }) {
  const { kind, label } = facilityKind(name), Icon = icons[kind];
  return <span className={`facility-pictogram kind-${kind}`} style={{ width: size, height: size }} role="img" aria-label={`${label} · 시설명 기준 그림`} title={label}><Icon size={Math.round(size * .65)} strokeWidth={2.5} aria-hidden={true}/></span>;
}
