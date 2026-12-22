/** Background refresh never interrupts an in-flight manual/location request. */
export function startBackgroundRefresh(
  refresh: () => Promise<void>,
  paused: () => boolean,
  intervalMs: number,
  schedule: typeof setInterval = setInterval,
  cancel: typeof clearInterval = clearInterval,
) {
  let stopped = false, running = false;
  const timer = schedule(() => {
    if (stopped || running || paused()) return;
    running = true;
    // The caller presents request errors; keep the timer alive after a failure.
    void Promise.resolve().then(refresh).catch(() => {}).finally(() => { running = false; });
  }, intervalMs);
  return () => { stopped = true; cancel(timer); };
}
