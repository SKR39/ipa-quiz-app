/**
 * Core quiz domain logic: shuffling, normalization, answer evaluation, and progressive hints.
 */

import { sortDueItems, sortWeakItems } from "./srs.js";

export const PHONETIC_CHANGE_LABELS = {
  linking: "連結 (Linking)",
  elision: "脱落 (Elision)",
  assimilation: "同化 (Assimilation)",
  weak_form: "弱形 (Weak Form)",
  flapping: "弾き音 (Flapping)",
};

export const LEVEL_LABELS = {
  1: "Lv.1 基本",
  2: "Lv.2 標準",
  3: "Lv.3 応用",
};

export const POS_LABELS = {
  noun: "名詞",
  verb: "動詞",
  adjective: "形容詞",
  adverb: "副詞",
  "noun phrase": "名詞句",
  "verb phrase": "動詞句",
  phrase: "フレーズ",
  clause: "文・節",
};

export function formatPos(pos) {
  return POS_LABELS[pos] ? `${POS_LABELS[pos]} (${pos})` : pos;
}

export function formatPhoneticChange(tag) {
  return PHONETIC_CHANGE_LABELS[tag] || tag;
}

export function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Normalizes English answer input:
 * - Converts curly apostrophes to straight apostrophes
 * - Ignores leading/trailing spaces and collapses multiple spaces
 * - Ignores trailing punctuation (. ? !)
 * - Case-insensitive comparison
 */
export function normalizeAnswer(raw) {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[’‘]/g, "'")
    .trim()
    .replace(/[.?!]+$/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function evaluateTextAnswer(item, rawInput) {
  const normalizedUser = normalizeAnswer(rawInput);
  if (!normalizedUser) {
    return { status: "empty" };
  }

  if (normalizedUser === normalizeAnswer(item.text)) {
    return { status: "correct" };
  }

  const homophones = Array.isArray(item.homophones) ? item.homophones : [];
  const matchedHomophone = homophones.find(
    (h) => normalizeAnswer(h) === normalizedUser
  );
  if (matchedHomophone) {
    return { status: "homophone", matched: matchedHomophone };
  }

  return { status: "wrong" };
}

export function getPromptIpa(item, phraseSpeed = "standard") {
  if (item.type === "phrase" && phraseSpeed === "fast" && item.ipa?.fast) {
    return {
      ipa: item.ipa.fast,
      stageKey: "fast",
    };
  }
  return {
    ipa: item.ipa.standard,
    stageKey: "standard",
  };
}

export function buildChoices(item) {
  return shuffleArray([item.text, ...item.distractors]);
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function buildClozeSentence(sentence, targetText) {
  const cleanedTarget = targetText.trim().replace(/[.?!]+$/g, "");
  if (!cleanedTarget) return sentence;

  const blankMask = cleanedTarget
    .split(/\s+/)
    .map(() => "____")
    .join(" ");

  const pattern = new RegExp(escapeRegExp(cleanedTarget), "gi");
  if (pattern.test(sentence)) {
    return sentence.replace(pattern, blankMask);
  }
  return sentence;
}

/**
 * Generates the 3 progressive hints per specification:
 * 1. Part of speech & phonetic change types (plus homophone count if any)
 * 2. Japanese meaning
 * 3. Cloze example sentence
 */
export function buildHints(item) {
  let step1Text = `品詞: ${formatPos(item.pos)}`;
  if (item.type === "phrase" && Array.isArray(item.phonetic_changes) && item.phonetic_changes.length > 0) {
    const labels = item.phonetic_changes.map(formatPhoneticChange).join("・");
    step1Text += ` ／ 音声変化: ${labels}`;
  }
  if (Array.isArray(item.homophones) && item.homophones.length > 0) {
    step1Text += ` （※同音異義語あり）`;
  }

  const step2Text = `日本語訳: ${item.meaning}`;
  const cloze = buildClozeSentence(item.example.sentence, item.text);
  const step3Text = `例文: ${cloze} （${item.example.translation}）`;

  return [
    { step: 1, tag: "ヒント 1", text: step1Text },
    { step: 2, tag: "ヒント 2", text: step2Text },
    { step: 3, tag: "ヒント 3", text: step3Text },
  ];
}

export class QuizSession {
  constructor(allItems, progressState = null) {
    this.allItems = allItems;
    this.progressState = progressState;

    const prefs = progressState?.prefs || {};
    this.mode = prefs.mode || "word"; // "word" | "phrase"
    this.phraseSpeed = prefs.phraseSpeed || "standard"; // "standard" | "fast"
    this.answerMode = prefs.answerMode || "choice"; // "choice" | "text"
    this.levelFilter = prefs.levelFilter || "all"; // "all" | "1" | "2" | "3"
    this.sessionLimit = prefs.sessionLimit || "20"; // "10" | "20" | "all"
    this.deckMode = prefs.deckMode || "all"; // "all" | "due" | "weak"
    this.motion = prefs.motion || "full"; // "full" | "reduced"

    this.deck = [];
    this.currentIndex = 0;
    this.answeredCount = 0;
    this.correctCount = 0;
    this.currentStreak = 0;
    this.maxStreak = 0;
    this.missedItems = [];

    this.currentChoices = [];
    this.currentHints = [];
    this.revealedHintCount = 0;
    this.answeredState = null; // null | { isCorrect, userAnswer, gaveUp, srsResult }
    this.isBonusStage = false;
    this.exampleRevealed = true;

    this.resetDeck();
  }

  getBaseFilteredItems() {
    return this.allItems.filter((item) => {
      if (item.type !== this.mode) return false;
      if (this.levelFilter !== "all" && String(item.level) !== String(this.levelFilter)) {
        return false;
      }
      return true;
    });
  }

  getDeckCounts(nowMs = Date.now()) {
    const base = this.getBaseFilteredItems();
    const cards = this.progressState?.cards || {};
    return {
      all: base.length,
      due: sortDueItems(base, cards, nowMs).length,
      weak: sortWeakItems(base, cards).length,
    };
  }

  getFilteredItems(nowMs = Date.now()) {
    const base = this.getBaseFilteredItems();
    const cards = this.progressState?.cards || {};
    if (this.deckMode === "due") {
      return sortDueItems(base, cards, nowMs);
    }
    if (this.deckMode === "weak") {
      return sortWeakItems(base, cards);
    }
    return base;
  }

  resetDeck(customItems = null) {
    if (customItems) {
      this.deck = shuffleArray(customItems);
    } else {
      const candidates =
        this.deckMode === "all"
          ? shuffleArray(this.getFilteredItems())
          : this.getFilteredItems();
      const limit = Number(this.sessionLimit);
      if (
        this.sessionLimit !== "all" &&
        Number.isInteger(limit) &&
        limit > 0
      ) {
        this.deck = candidates.slice(0, limit);
      } else {
        this.deck = candidates;
      }
    }
    this.currentIndex = 0;
    this.answeredCount = 0;
    this.correctCount = 0;
    this.currentStreak = 0;
    this.maxStreak = 0;
    this.missedItems = [];
    this._prepareCurrentQuestion();
  }

  _prepareCurrentQuestion() {
    const item = this.currentItem;
    this.revealedHintCount = 0;
    this.answeredState = null;
    this.isBonusStage = false;
    this.exampleRevealed = true;
    if (!item) {
      this.currentChoices = [];
      this.currentHints = [];
      return;
    }
    this.currentChoices = buildChoices(item);
    this.currentHints = buildHints(item);
  }

  get currentItem() {
    if (this.currentIndex < 0 || this.currentIndex >= this.deck.length) {
      return null;
    }
    return this.deck[this.currentIndex];
  }

  get isComplete() {
    return this.deck.length > 0 && this.currentIndex >= this.deck.length;
  }

  revealNextHint() {
    if (this.revealedHintCount >= this.currentHints.length) {
      return null;
    }
    this.revealedHintCount += 1;
    return this.currentHints[this.revealedHintCount - 1];
  }

  recordAnswer({ isCorrect, userAnswer = "", gaveUp = false, srsResult = null }) {
    if (this.answeredState || !this.currentItem) return this.answeredState;

    this.answeredCount += 1;
    if (isCorrect) {
      this.correctCount += 1;
      this.currentStreak += 1;
      if (this.currentStreak > this.maxStreak) {
        this.maxStreak = this.currentStreak;
      }
    } else {
      this.currentStreak = 0;
      this.missedItems.push(this.currentItem);
    }

    const eligibleForBonus = Boolean(
      isCorrect && this.revealedHintCount < 3 && this.currentItem.example?.ipa
    );
    this.isBonusStage = eligibleForBonus;
    this.exampleRevealed = !eligibleForBonus;

    this.answeredState = {
      isCorrect,
      userAnswer,
      gaveUp,
      srsResult,
      streak: this.currentStreak,
    };
    return this.answeredState;
  }

  revealExample() {
    if (!this.answeredState || this.exampleRevealed) {
      return false;
    }
    this.exampleRevealed = true;
    return true;
  }

  nextQuestion() {
    if (this.currentIndex < this.deck.length) {
      this.currentIndex += 1;
    }
    this._prepareCurrentQuestion();
  }
}
