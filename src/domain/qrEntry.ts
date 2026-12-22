// 12-10 발표 QR(?start=standard)로 들어왔는지 이 화면이 떠 있는 동안만 기억한다(저장하지 않음).
// QR로 온 사람에게는 긴 소개 창 대신 위치 정보 제공 동의 창을 바로 띄운다.
// 주소의 start는 동의 창에 답한 뒤에 지운다. 답하기 전에 새로고침하거나 다른 브라우저로 옮겨 열어도 같은 창이 나오고,
// 답한 뒤에는 새로고침해도 다시 묻지 않고 그 사이 바꾼 어르신 모드도 지켜진다.
let fromQr = false;
export function markQrEntry(): void { fromQr = true; }
export function isQrEntry(): boolean { return fromQr; }
export function withoutStart(search: string): string {
  const params = new URLSearchParams(search);
  params.delete('start');
  const rest = params.toString();
  return rest ? `?${rest}` : '';
}
export function clearQrEntry(): void {
  fromQr = false;
  if (typeof window === 'undefined') return;
  const { pathname, search, hash } = window.location;
  window.history.replaceState(window.history.state, '', pathname + withoutStart(search) + hash);
}
