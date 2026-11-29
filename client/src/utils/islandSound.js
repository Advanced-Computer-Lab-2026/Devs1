// Preserve the browser audio context across development hot reloads.
const audioStateKey = Symbol.for("guc.islandSound");
const audioState = globalThis[audioStateKey] ||= { context: null };

// Browsers require a real user interaction before allowing alert audio.
export function unlockIslandSound() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    if (!audioState.context || audioState.context.state === "closed") audioState.context = new AudioContext();
    if (audioState.context.state !== "running") void audioState.context.resume().catch(() => {});
  } catch { /* Visual feedback remains available when audio is unavailable. */ }
}

export async function playIslandBell() {
  try {
    const context = audioState.context;
    if (!context || context.state === "closed") return false;
    if (context.state !== "running") await context.resume();
    if (context.state !== "running") return false;
    const start = context.currentTime + 0.035;
    // One clear, lower-pitched strike, with headroom and fading overtones.
    for (const [frequency, volume, decay] of [[659, 0.24, 1], [1318, 0.07, 0.6], [2175, 0.025, 0.35]]) {
      const onset = start;
      const tone = context.createOscillator();
      const gain = context.createGain();
      tone.type = "sine";
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, onset);
      gain.gain.linearRampToValueAtTime(volume, onset + 0.012);
      gain.gain.setValueAtTime(volume, onset + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, onset + decay);
      tone.connect(gain);
      gain.connect(context.destination);
      tone.onended = () => { tone.disconnect(); gain.disconnect(); };
      tone.start(onset);
      tone.stop(onset + decay + 0.02);
    }
    return true;
  } catch { return false; }
}
