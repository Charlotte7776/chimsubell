/** A missing/object error message must never turn a service outage into a UI TypeError. */
export function responseMessage(payload:unknown,fallback:string):string {
  const value=payload&&typeof payload==='object'?(payload as {message?:unknown}).message:undefined;
  return typeof value==='string'&&value.trim()&&value.length<=200&&!/[<>\u0000-\u001f]/.test(value)?value.trim():fallback;
}
