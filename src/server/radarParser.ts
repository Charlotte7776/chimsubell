// KMA PCPH: 5-minute products. Avoid the still-publishing latest slot;
// request one explicit slot 10 minutes behind now, without retry fan-out.
export function radarProductTime(now: number) {
  const time = Math.floor((now - 10 * 60000) / 300000) * 300000;
  return { observedAt: new Date(time).toISOString(), tm: new Date(time + 9 * 3600000).toISOString().slice(0, 16).replace(/[-T:]/g, '') };
}

export function radarProductMissing(bytes: Uint8Array) {
  if (bytes.length > 128) return false;
  for (const encoding of ['utf-8', 'euc-kr']) {
    try { if (new TextDecoder(encoding, {fatal:true}).decode(bytes).trim() === '# PCP 자료가 없음') return true; }
    catch { /* KMA's short message can be EUC-KR despite a text MIME type. */ }
  }
  return false;
}

// Header and all signed int16 cells must agree. A text error/empty body is not
// a grid, regardless of HTTP status or the upstream's text/plain MIME type.
export function parseRadarGrid(bytes: Uint8Array) {
  if (bytes.length < 6 || bytes.length % 2) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (const little of [true, false]) {
    const width = view.getUint16(0, little), height = view.getUint16(2, little);
    if (!width || !height || width > 10000 || height > 10000 || 4 + width * height * 2 !== bytes.length) continue;
    let validCells = 0;
    for (let offset = 4; offset < bytes.length; offset += 2) {
      const value = view.getInt16(offset, little);
      // unit=MM is explicitly requested. -25000 is in-domain/no echo;
      // -30000 is outside radar coverage and must not become 0mm.
      if (value >= 0 || value === -25000) validCells++;
    }
    return validCells ? { width, height, validCells } : null;
  }
  return null;
}
