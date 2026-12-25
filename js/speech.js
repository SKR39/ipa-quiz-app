/**
 * Web Speech API (`window.speechSynthesis`) wrapper for en-US pronunciation.
 */

let cachedUsVoice = null;
let activeUtterance = null;
let speechRunId = 0;
let activeCleanup = null;

function finishRun(runId) {
  if (runId !== speechRunId) return;
  const cb = activeCleanup;
  activeCleanup = null;
  activeUtterance = null;
  if (cb) cb();
}

export function isSpeechSupported() {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    "SpeechSynthesisUtterance" in window
  );
}

function selectBestEnUsVoice() {
  if (!isSpeechSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  const normalizeLang = (lang) => (lang || "").replace("_", "-").toLowerCase();

  const exactUsVoices = voices.filter((v) => normalizeLang(v.lang) === "en-us");
  if (exactUsVoices.length > 0) {
    const preferred =
      exactUsVoices.find((v) => /natural|google|samantha|aria|guy|jenny/i.test(v.name)) ||
      exactUsVoices.find((v) => v.default) ||
      exactUsVoices[0];
    return preferred;
  }

  return voices.find((v) => normalizeLang(v.lang).startsWith("en")) || null;
}

export function initSpeech() {
  if (!isSpeechSupported()) return;
  cachedUsVoice = selectBestEnUsVoice();
  if (typeof window.speechSynthesis.addEventListener === "function") {
    window.speechSynthesis.addEventListener("voiceschanged", () => {
      cachedUsVoice = selectBestEnUsVoice();
    });
  }
}

export function stopSpeech() {
  speechRunId += 1;
  const cb = activeCleanup;
  activeCleanup = null;
  activeUtterance = null;
  if (cb) cb();
  if (isSpeechSupported()) {
    window.speechSynthesis.cancel();
  }
}

export function speakText(text, { rate = 1.0, onEnd = null } = {}) {
  if (!isSpeechSupported() || !text) return false;

  stopSpeech();
  const runId = speechRunId;

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  utterance.rate = rate;

  const voice = cachedUsVoice || selectBestEnUsVoice();
  if (voice) {
    cachedUsVoice = voice;
    utterance.voice = voice;
  }

  activeUtterance = utterance;
  activeCleanup = typeof onEnd === "function" ? onEnd : null;
  utterance.onend = () => finishRun(runId);
  utterance.onerror = () => finishRun(runId);

  window.speechSynthesis.speak(utterance);
  return true;
}
