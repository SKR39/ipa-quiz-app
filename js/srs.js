/**
 * Pure SM-2 spaced repetition (SRS) and weakness analytics helpers.
 * No DOM or storage side effects; functions accept nowMs for deterministic testing.
 */

export const MS_PER_DAY = 86_400_000;
export const DEFAULT_EASE = 2.5;
export const MIN_EASE = 1.3;
export const MAX_EASE = 3.0;
export const WEAK_ACCURACY_THRESHOLD = 0.7;

export const PHONETIC_CHANGE_ORDER = [
  "linking",
  "elision",
  "assimilation",
  "weak_form",
  "flapping",
];

export function createEmptyCardState() {
  return {
    reps: 0,
    intervalDays: 0,
    ease: DEFAULT_EASE,
    dueAt: 0,
    lapses: 0,
    attempts: 0,
    correctCount: 0,
    wrongCount: 0,
    lastReviewedAt: 0,
    lastQuality: 0,
    lastCorrect: false,
  };
}

export function deriveQuality({ isCorrect, gaveUp = false, revealedHintCount = 0 }) {
  if (!isCorrect || gaveUp) return 1;
  if (revealedHintCount === 0) return 5;
  if (revealedHintCount === 1) return 4;
  return 3;
}

export function computeNextCardState(
  prevCard,
  { isCorrect, gaveUp = false, revealedHintCount = 0 },
  nowMs = Date.now()
) {
  const base = createEmptyCardState();
  const prev = prevCard ? { ...base, ...prevCard } : base;
  const prevInterval = Math.max(0, Number(prev.intervalDays) || 0);
  const quality = deriveQuality({ isCorrect, gaveUp, revealedHintCount });
  const passed = Boolean(isCorrect && !gaveUp);

  const card = {
    ...prev,
    attempts: prev.attempts + 1,
    correctCount: prev.correctCount + (passed ? 1 : 0),
    wrongCount: prev.wrongCount + (passed ? 0 : 1),
    lastReviewedAt: nowMs,
    lastQuality: quality,
    lastCorrect: passed,
  };

  if (quality < 3) {
    card.reps = 0;
    card.lapses = prev.lapses + 1;
    card.intervalDays = 0;
    card.dueAt = nowMs;
    card.ease = Math.max(MIN_EASE, Number((prev.ease - 0.2).toFixed(2)));
  } else {
    card.reps = prev.reps + 1;
    const rawEase = prev.ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
    card.ease = Math.min(MAX_EASE, Math.max(MIN_EASE, Number(rawEase.toFixed(2))));

    if (card.reps === 1) {
      card.intervalDays = quality === 5 ? 2 : 1;
    } else if (card.reps === 2) {
      card.intervalDays = quality === 3 ? 3 : 6;
    } else {
      const multiplier = quality === 3 ? 0.8 : quality === 5 ? 1.15 : 1;
      card.intervalDays = Math.max(1, Math.round(prevInterval * card.ease * multiplier));
    }

    card.dueAt = nowMs + card.intervalDays * MS_PER_DAY;
  }

  return { card, quality };
}

export function isItemDue(card, nowMs = Date.now()) {
  return Boolean(card && card.attempts > 0 && card.dueAt <= nowMs);
}

export function isItemWeak(card) {
  if (!card || card.wrongCount <= 0 || card.attempts <= 0) return false;
  return (
    !card.lastCorrect ||
    card.correctCount / card.attempts < WEAK_ACCURACY_THRESHOLD ||
    (card.lapses > 0 && card.reps < 2)
  );
}

export function formatIntervalLabel(intervalDays) {
  if (intervalDays <= 0) return "今日中（すぐ復習）";
  if (intervalDays === 1) return "1日後";
  if (intervalDays < 30) return `${intervalDays}日後`;
  return `約${Math.round(intervalDays / 30)}ヶ月後（${intervalDays}日）`;
}

export function formatQualityLabel(quality) {
  if (quality === 5) return "完璧";
  if (quality === 4) return "良好";
  if (quality === 3) return "ヒントあり正解";
  return "要復習";
}

function padTwoDigits(value) {
  return String(value).padStart(2, "0");
}

export function getLocalDateKey(nowMs = Date.now()) {
  const date = new Date(nowMs);
  const year = date.getFullYear();
  const month = padTwoDigits(date.getMonth() + 1);
  const day = padTwoDigits(date.getDate());
  return `${year}-${month}-${day}`;
}

export function computeStreakDays(dailyLog, nowMs = Date.now()) {
  if (!dailyLog || typeof dailyLog !== "object") return 0;

  const cursor = new Date(nowMs);
  cursor.setHours(12, 0, 0, 0);

  const todayEntry = dailyLog[getLocalDateKey(cursor.getTime())];
  if (!todayEntry || !(todayEntry.answered > 0)) {
    cursor.setDate(cursor.getDate() - 1);
  }

  let streak = 0;
  while (true) {
    const key = getLocalDateKey(cursor.getTime());
    const entry = dailyLog[key];
    if (!entry || !(entry.answered > 0)) break;
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function sortDueItems(items, cardsMap, nowMs = Date.now()) {
  const cards = cardsMap || {};
  return items
    .filter((item) => isItemDue(cards[item.id], nowMs))
    .sort((a, b) => {
      const ca = cards[a.id];
      const cb = cards[b.id];
      if (ca.dueAt !== cb.dueAt) return ca.dueAt - cb.dueAt;
      return cb.lapses - ca.lapses;
    });
}

export function sortWeakItems(items, cardsMap) {
  const cards = cardsMap || {};
  return items
    .filter((item) => isItemWeak(cards[item.id]))
    .sort((a, b) => {
      const ca = cards[a.id];
      const cb = cards[b.id];
      const accA = ca.correctCount / ca.attempts;
      const accB = cb.correctCount / cb.attempts;
      if (accA !== accB) return accA - accB;
      if (cb.wrongCount !== ca.wrongCount) return cb.wrongCount - ca.wrongCount;
      return ca.lastReviewedAt - cb.lastReviewedAt;
    });
}

export function computeWeaknessStats(allItems, cardsMap, dailyLog, nowMs = Date.now()) {
  const items = Array.isArray(allItems) ? allItems : [];
  const cards = cardsMap || {};
  const daily = dailyLog || {};

  const todayEntry = daily[getLocalDateKey(nowMs)] || { answered: 0, correct: 0 };
  const todayAnswered = Number(todayEntry.answered) || 0;
  const todayCorrect = Number(todayEntry.correct) || 0;
  const streakDays = computeStreakDays(daily, nowMs);

  let totalReviewedItems = 0;
  let dueWords = 0;
  let duePhrases = 0;
  let weakWords = 0;
  let weakPhrases = 0;

  const tagTotals = {};
  PHONETIC_CHANGE_ORDER.forEach((tag) => {
    tagTotals[tag] = { tag, attempts: 0, correct: 0 };
  });

  items.forEach((item) => {
    const card = cards[item.id];
    if (card && card.attempts > 0) {
      totalReviewedItems += 1;
    }

    if (isItemDue(card, nowMs)) {
      if (item.type === "phrase") {
        duePhrases += 1;
      } else {
        dueWords += 1;
      }
    }

    if (isItemWeak(card)) {
      if (item.type === "phrase") {
        weakPhrases += 1;
      } else {
        weakWords += 1;
      }
    }

    if (
      item.type === "phrase" &&
      card &&
      card.attempts > 0 &&
      Array.isArray(item.phonetic_changes)
    ) {
      item.phonetic_changes.forEach((tag) => {
        if (!tagTotals[tag]) {
          tagTotals[tag] = { tag, attempts: 0, correct: 0 };
        }
        tagTotals[tag].attempts += card.attempts;
        tagTotals[tag].correct += card.correctCount;
      });
    }
  });

  const phoneticStats = Object.values(tagTotals)
    .map((entry) => ({
      tag: entry.tag,
      attempts: entry.attempts,
      correct: entry.correct,
      accuracy: entry.attempts > 0 ? entry.correct / entry.attempts : null,
    }))
    .sort((a, b) => {
      if (a.accuracy === null && b.accuracy === null) {
        return PHONETIC_CHANGE_ORDER.indexOf(a.tag) - PHONETIC_CHANGE_ORDER.indexOf(b.tag);
      }
      if (a.accuracy === null) return 1;
      if (b.accuracy === null) return -1;
      if (a.accuracy !== b.accuracy) return a.accuracy - b.accuracy;
      return b.attempts - a.attempts;
    });

  const topWeakItems = sortWeakItems(items, cards)
    .slice(0, 5)
    .map((item) => {
      const card = cards[item.id];
      return {
        item,
        card,
        accuracy: card.correctCount / card.attempts,
      };
    });

  return {
    todayAnswered,
    todayCorrect,
    streakDays,
    totalReviewedItems,
    totalItemsCount: items.length,
    dueTotal: dueWords + duePhrases,
    dueWords,
    duePhrases,
    weakTotal: weakWords + weakPhrases,
    weakWords,
    weakPhrases,
    phoneticStats,
    topWeakItems,
  };
}
