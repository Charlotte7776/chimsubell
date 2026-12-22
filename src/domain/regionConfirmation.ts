// Do not confirm a placeholder/default address as the device's current region.
export function gpsRegionLabel(address?: string): string | null {
  const value = address?.trim();
  return value && !/미확인|확인 불가|확인 중|기본 조회|선택 위치|선택한 조회/.test(value) ? value : null;
}
