// Audio recording on the iPad. No transcription here: recordings go to the laptop scribe.
// Audio is written to the encrypted database every 5 seconds, so an interrupted recording is not lost.
import * as S from "./store.js";

let rec = null, stream = null, clip = null, seq = 0, t0 = 0, acc = 0, wake = null, pending = Promise.resolve();
export const supported = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
export const state = () => rec ? rec.state : "inactive";
export const elapsed = () => !rec ? 0 : acc + (rec.state === "recording" ? (Date.now() - t0) / 1000 : 0);
export const current = () => clip;

function pickMime() {
  for (const m of ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/aac", "audio/webm;codecs=opus", "audio/webm"]) if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) return m;
  return "";
}
async function keepAwake() { try { if (navigator.wakeLock) { wake = await navigator.wakeLock.request("screen"); } } catch (_) { wake = null; } }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && rec && rec.state !== "inactive") keepAwake(); });

export async function start(noteId) {
  if (rec) throw new Error("Already recording");
  stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
  const mimeType = pickMime();
  rec = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 64000 } : undefined);
  clip = { id: "clip-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6), noteId, mime: (rec.mimeType || mimeType || "audio/mp4").split(";")[0], startedAt: new Date().toISOString(), created: Date.now() };
  seq = 0; acc = 0;
  const info = { noteId, mime: clip.mime, startedAt: clip.startedAt };
  rec.ondataavailable = e => { if (!e.data || !e.data.size) return; const s = seq++; pending = pending.then(async () => S.saveChunk(clip.id, s, await e.data.arrayBuffer(), info)); };
  rec.start(5000); t0 = Date.now(); await keepAwake();
  return clip;
}
export function pause() { if (rec && rec.state === "recording") { rec.pause(); acc += (Date.now() - t0) / 1000; } }
export function resume() { if (rec && rec.state === "paused") { rec.resume(); t0 = Date.now(); } }
export async function stop() {
  if (!rec) return null;
  const r = rec, c = clip;
  const done = new Promise(res => { r.onstop = res; });
  if (r.state === "recording") acc += (Date.now() - t0) / 1000;
  r.stop(); await done; await pending;
  stream.getTracks().forEach(t => t.stop());
  try { if (wake) await wake.release(); } catch (_) { } wake = null;
  const bytes = await S.finishClip(c.id, { noteId: c.noteId, mime: c.mime, created: c.created });
  const out = { id: c.id, mime: c.mime, startedAt: c.startedAt, durationSec: Math.round(acc * 10) / 10, bytes };
  rec = null; stream = null; clip = null; acc = 0;
  return out;
}
// Recordings interrupted by the app closing: rebuild them from their saved pieces.
export async function recoverOrphans() {
  if (rec) return [];
  const chunks = await S.clipChunks(); const ids = [...new Set(chunks.map(c => c.clipId))]; const out = [];
  for (const id of ids) {
    const info = chunks.find(c => c.clipId === id).info || {};
    const n = chunks.filter(c => c.clipId === id).length;
    const bytes = await S.finishClip(id, { noteId: info.noteId, mime: info.mime || "audio/mp4", created: Date.now() });
    out.push({ noteId: info.noteId, clip: { id, mime: info.mime || "audio/mp4", startedAt: info.startedAt, durationSec: n * 5, approx: true, bytes, recovered: true } });
  }
  return out;
}
export async function blobUrl(clipId) { const b = await S.clipBytes(clipId); if (!b) return null; return URL.createObjectURL(new Blob([b.bytes], { type: b.mime })); }
