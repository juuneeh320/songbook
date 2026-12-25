export function createWakeLock({ navigator, document, onState }) {
  let wanted = false, lock = null;
  async function request() {
    if (!wanted || document.visibilityState !== "visible") return;
    try {
      const got = await navigator.wakeLock.request("screen");
      if (!wanted) return void got.release();
      lock?.release();
      lock = got;
      onState("on");
    } catch { if (wanted) onState("refused"); }
  }
  document.addEventListener("visibilitychange", request);
  return {
    enable() { wanted = true; return request(); },
    disable() { wanted = false; lock?.release(); lock = null; onState("off"); },
  };
}
