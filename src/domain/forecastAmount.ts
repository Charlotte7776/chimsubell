export type ForecastAmount = { kind: 'none' } | { kind: 'exact'; mm: number } | { kind: 'less-than'; mm: 1 } | { kind: 'range'; minMm: number; maxMm: number };

// A calculation surrogate cannot distinguish exact numbers from source ranges.
// Never infer 'less than 1 mm' merely because a legacy value happens to be 0.5.
export function forecastAmountDisplay(amount: unknown, calculated?: number | null) {
  const unknown = { label: '범주 미확인', known: false, categorical: false, exact: false };
  if (!amount || typeof amount !== 'object') return unknown;
  const a = amount as Record<string, unknown>, finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  let expected: number, label: string, categorical = false;
  if (a.kind === 'none') { expected = 0; label = '강수 없음'; }
  else if (a.kind === 'exact' && finite(a.mm)) { expected = a.mm; label = `${a.mm} mm`; }
  else if (a.kind === 'less-than' && a.mm === 1) { expected = .5; label = '1mm 미만'; categorical = true; }
  else if (a.kind === 'range' && finite(a.minMm) && finite(a.maxMm) && a.minMm <= a.maxMm) { expected = a.maxMm; label = `${a.minMm}~${a.maxMm} mm`; categorical = true; }
  else return unknown;
  if (calculated !== undefined && (!finite(calculated) || calculated !== expected)) return unknown;
  return { label, known: true, categorical, exact: !categorical };
}
