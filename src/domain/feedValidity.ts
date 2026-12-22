import type {LiveTraffic,RiskZone} from '../types';

export function validTrafficItem(item:RiskZone):boolean {
  return !!item && typeof item.id==='string' && !!item.id.trim() &&
    Number.isFinite(item.lat) && item.lat>=32 && item.lat<=39 && Number.isFinite(item.lng) && item.lng>=124 && item.lng<=132 &&
    ['침수','통제','지하차도'].includes(item.type) && (item.severity===undefined || ['blocked','warning'].includes(item.severity));
}
export function validTrafficList(traffic:LiveTraffic|undefined):boolean {
  return !!traffic?.ok && Array.isArray(traffic.items) && traffic.items.every(validTrafficItem) &&
    (traffic.omittedCount===undefined || traffic.omittedCount===0);
}
