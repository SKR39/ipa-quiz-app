/**
 * Versioned localStorage persistence with sanitization, fallback safety, and JSON backup/restore.
 */

import {
  DEFAULT_EASE,
  MAX_EASE,
  MIN_EASE,
  computeNextCardState,
  createEmptyCardState,
  getLocalDateKey,
} from "./srs.js";

export const STORAGE_KEY = "ipa-quiz-app:progress:v1";
export const SCHEMA_VERSION = 1;

const ALLOWED_MODES = new Set(["word", "phrase"]);
const ALLOWED_SPEEDS = new Set(["standard", "fast"]);
const ALLOWED_ANSWER_MODES = new Set(["choice", "text"]);
const ALLOWED_LEVELS = new Set(["all", "1", "2", "3"]);
const ALLOWED_SESSION_LIMITS = new Set(["10", "20", "all"]);
const ALLOWED_DECK_MODES = new Set(["all", "due", "weak"]);
const ALLOWED_MOTION_MODES = new Set(["full", "reduced"]);
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isPlainObject(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function toNonNegativeInt(value, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.floor(num);
}

function toNonNegativeNumber(value, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return num;
}

export function createDefaultProgressState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: 0,
    cards: {},
    daily: {},
    prefs: {
      mode: "word",
      phraseSpeed: "standard",
      answerMode: "choice",
      levelFilter: "all",
      sessionLimit: "20",
      deckMode: "all",
      motion: "full",
    },
  };
}

function sanitizeCard(rawCard) {
  const base = createEmptyCardState();
  if (!isPlainObject(rawCard)) return base;

  const rawEase = Number(rawCard.ease);
  const ease = Number.isFinite(rawEase)
    ? Math.min(MAX_EASE, Math.max(MIN_EASE, Number(rawEase.toFixed(2))))
    : DEFAULT_EASE;

  return {
    reps: toNonNegativeInt(rawCard.reps, 0),
    intervalDays: toNonNegativeNumber(rawCard.intervalDays, 0),
    ease,
    dueAt: toNonNegativeNumber(rawCard.dueAt, 0),
    lapses: toNonNegativeInt(rawCard.lapses, 0),
    attempts: toNonNegativeInt(rawCard.attempts, 0),
    correctCount: toNonNegativeInt(rawCard.correctCount, 0),
    wrongCount: toNonNegativeInt(rawCard.wrongCount, 0),
    lastReviewedAt: toNonNegativeNumber(rawCard.lastReviewedAt, 0),
    lastQuality: toNonNegativeInt(rawCard.lastQuality, 0),
    lastCorrect: Boolean(rawCard.lastCorrect),
  };
}

export function sanitizeProgressState(raw, { strict = false } = {}) {
  const defaults = createDefaultProgressState();

  if (!isPlainObject(raw)) {
    if (strict) {
      throw new Error("JSONの形式が不正です（オブジェクトではありません）。");
    }
    return defaults;
  }

  if (strict) {
    if (raw.schemaVersion !== undefined && raw.schemaVersion !== SCHEMA_VERSION) {
      throw new Error(`未対応のデータ形式バージョンです（schemaVersion: ${raw.schemaVersion}）。`);
    }
    if (!isPlainObject(raw.cards)) {
      throw new Error("学習データ（cards）が見つからないか、形式が不正です。");
    }
  } else if (raw.schemaVersion !== undefined && raw.schemaVersion !== SCHEMA_VERSION) {
    return defaults;
  }

  const cards = {};
  if (isPlainObject(raw.cards)) {
    Object.entries(raw.cards).forEach(([itemId, rawCard]) => {
      if (!itemId || !isPlainObject(rawCard)) return;
      cards[itemId] = sanitizeCard(rawCard);
    });
  }

  const daily = {};
  if (isPlainObject(raw.daily)) {
    Object.entries(raw.daily).forEach(([dateKey, entry]) => {
      if (!DATE_KEY_PATTERN.test(dateKey) || !isPlainObject(entry)) return;
      const answered = toNonNegativeInt(entry.answered, 0);
      const correct = Math.min(answered, toNonNegativeInt(entry.correct, 0));
      if (answered > 0) {
        daily[dateKey] = { answered, correct };
      }
    });
  }

  const rawPrefs = isPlainObject(raw.prefs) ? raw.prefs : {};
  const levelStr = String(rawPrefs.levelFilter ?? defaults.prefs.levelFilter);
  const sessionLimitStr = String(rawPrefs.sessionLimit ?? defaults.prefs.sessionLimit);
  const prefs = {
    mode: ALLOWED_MODES.has(rawPrefs.mode) ? rawPrefs.mode : defaults.prefs.mode,
    phraseSpeed: ALLOWED_SPEEDS.has(rawPrefs.phraseSpeed)
      ? rawPrefs.phraseSpeed
      : defaults.prefs.phraseSpeed,
    answerMode: ALLOWED_ANSWER_MODES.has(rawPrefs.answerMode)
      ? rawPrefs.answerMode
      : defaults.prefs.answerMode,
    levelFilter: ALLOWED_LEVELS.has(levelStr) ? levelStr : defaults.prefs.levelFilter,
    sessionLimit: ALLOWED_SESSION_LIMITS.has(sessionLimitStr)
      ? sessionLimitStr
      : defaults.prefs.sessionLimit,
    deckMode: ALLOWED_DECK_MODES.has(rawPrefs.deckMode)
      ? rawPrefs.deckMode
      : defaults.prefs.deckMode,
    motion: ALLOWED_MOTION_MODES.has(rawPrefs.motion)
      ? rawPrefs.motion
      : defaults.prefs.motion,
  };

  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: toNonNegativeNumber(raw.updatedAt, 0),
    cards,
    daily,
    prefs,
  };
}

export function loadProgress() {
  try {
    const rawText = window.localStorage.getItem(STORAGE_KEY);
    if (!rawText) return createDefaultProgressState();
    const parsed = JSON.parse(rawText);
    return sanitizeProgressState(parsed, { strict: false });
  } catch {
    return createDefaultProgressState();
  }
}

export function saveProgress(state) {
  try {
    state.updatedAt = Date.now();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || "保存に失敗しました" };
  }
}

export function resetProgress() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage removal errors (e.g. private browsing restrictions)
  }
  return createDefaultProgressState();
}

export function recordItemReview(state, itemId, outcome, nowMs = Date.now()) {
  const { card, quality } = computeNextCardState(state.cards[itemId], outcome, nowMs);
  state.cards[itemId] = card;

  const dateKey = getLocalDateKey(nowMs);
  const currentDaily = state.daily[dateKey] || { answered: 0, correct: 0 };
  const passed = Boolean(outcome.isCorrect && !outcome.gaveUp);
  state.daily[dateKey] = {
    answered: currentDaily.answered + 1,
    correct: currentDaily.correct + (passed ? 1 : 0),
  };

  const saved = saveProgress(state);
  return { card, quality, saved };
}

export function exportProgressJson(state) {
  return JSON.stringify(state, null, 2);
}

export function parseImportedProgress(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("JSON の解析に失敗しました。ファイル内容を確認してください。");
  }
  return sanitizeProgressState(parsed, { strict: true });
}
