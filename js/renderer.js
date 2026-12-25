/**
 * UI rendering functions for the quiz views, controls, hints, inputs, and result panel.
 */

import { dom } from "./dom.js";
import {
  animateScoreRing,
  cancelCelebrationEffects,
  isReducedMotion,
  isSystemReducedMotion,
  launchConfetti,
} from "./effects.js";
import {
  LEVEL_LABELS,
  formatPhoneticChange,
  formatPos,
  getPromptIpa,
  normalizeAnswer,
} from "./quiz.js";
import { isSpeechSupported } from "./speech.js";
import {
  WEAK_ACCURACY_THRESHOLD,
  computeWeaknessStats,
  formatIntervalLabel,
  formatQualityLabel,
} from "./srs.js";

const retriggerCleanups = new WeakMap();
let lastPromptKey = null;
let dashboardInitialized = false;

export function prefersReducedMotion() {
  return isReducedMotion();
}

export function retriggerClass(el, className) {
  if (!el) return;
  const prev = retriggerCleanups.get(el);
  if (prev) prev();
  el.classList.remove(className);
  if (prefersReducedMotion()) return;
  void el.offsetWidth;
  el.classList.add(className);
  const done = (e) => {
    if (e.target !== el) return;
    cleanup();
  };
  function cleanup() {
    el.classList.remove(className);
    el.removeEventListener("animationend", done);
    el.removeEventListener("animationcancel", done);
    retriggerCleanups.delete(el);
  }
  el.addEventListener("animationend", done);
  el.addEventListener("animationcancel", done);
  retriggerCleanups.set(el, cleanup);
}

export function updateSegmentedActive(container, attrName, activeValue) {
  const buttons = container.querySelectorAll(`button[${attrName}]`);
  buttons.forEach((btn) => {
    const isMatch = btn.getAttribute(attrName) === activeValue;
    btn.classList.toggle("is-active", isMatch);
    btn.setAttribute("aria-pressed", String(isMatch));
  });
}

export function syncControlsFromSession(session) {
  updateSegmentedActive(dom.modeGroup, "data-mode", session.mode);
  dom.ipaSpeedWrapper.hidden = session.mode !== "phrase";
  updateSegmentedActive(dom.ipaSpeedGroup, "data-speed", session.phraseSpeed);
  updateSegmentedActive(dom.answerModeGroup, "data-answer-mode", session.answerMode);
  dom.levelSelect.value = session.levelFilter;
  dom.sessionLimitSelect.value = session.sessionLimit;
  updateSegmentedActive(dom.deckModeGroup, "data-deck-mode", session.deckMode);
  updateSegmentedActive(dom.motionGroup, "data-motion", session.motion);
  dom.motionSystemNote.hidden = !isSystemReducedMotion();
}

function buildPhoneticStatRow(entry) {
  const row = document.createElement("div");
  row.className = "phonetic-stat-row";

  const header = document.createElement("div");
  header.className = "phonetic-stat-header";

  const name = document.createElement("span");
  name.className = "phonetic-stat-name";
  name.textContent = formatPhoneticChange(entry.tag);

  const val = document.createElement("span");
  val.className = "phonetic-stat-value";
  const hasAttempts = entry.accuracy !== null;
  const pct = hasAttempts ? Math.round(entry.accuracy * 100) : 0;
  val.textContent = hasAttempts ? `${pct}% (${entry.correct}/${entry.attempts})` : "未学習";

  header.append(name, val);

  const track = document.createElement("div");
  track.className = "phonetic-bar-track";

  const fill = document.createElement("div");
  fill.className = "phonetic-bar-fill";
  if (!hasAttempts) {
    fill.classList.add("is-unpracticed");
    fill.style.width = "0%";
  } else {
    fill.style.width = `${pct}%`;
    if (entry.accuracy < WEAK_ACCURACY_THRESHOLD) {
      fill.classList.add("is-weak");
    } else if (entry.accuracy >= 0.85) {
      fill.classList.add("is-strong");
    }
  }

  track.appendChild(fill);
  row.append(header, track);
  return row;
}

function buildWeakItemRow(entry) {
  const row = document.createElement("div");
  row.className = "weak-item-row";

  const main = document.createElement("div");
  main.className = "weak-item-main";

  const text = document.createElement("span");
  text.className = "weak-item-text";
  text.lang = "en";
  text.textContent = entry.item.text;

  const ipa = document.createElement("span");
  ipa.className = "weak-item-ipa";
  ipa.lang = "en";
  ipa.textContent = entry.item.ipa.standard;

  main.append(text, ipa);

  const meta = document.createElement("span");
  meta.className = "weak-item-meta";
  const pct = Math.round(entry.accuracy * 100);
  meta.textContent = `正答率 ${pct}%・誤答 ${entry.card.wrongCount}回`;

  row.append(main, meta);
  return row;
}

export function renderLearningDashboard(session, progressState) {
  if (!session || !progressState) return;

  const stats = computeWeaknessStats(
    session.allItems,
    progressState.cards,
    progressState.daily
  );

  const updateStat = (el, newText) => {
    if (dashboardInitialized && el.textContent !== newText) {
      el.textContent = newText;
      retriggerClass(el, "is-updated");
    } else if (el.textContent !== newText) {
      el.textContent = newText;
    }
  };

  updateStat(
    dom.statToday,
    stats.todayAnswered > 0
      ? `${stats.todayAnswered}問 (正答${stats.todayCorrect})`
      : "0問"
  );
  updateStat(dom.statStreak, `${stats.streakDays}日`);
  updateStat(dom.statDue, `${stats.dueTotal}問`);
  updateStat(dom.statReviewed, `${stats.totalReviewedItems} / ${stats.totalItemsCount}`);
  dashboardInitialized = true;

  dom.headerDueBadge.hidden = stats.dueTotal === 0;
  if (stats.dueTotal > 0) {
    dom.headerDueBadge.textContent = `復習 ${stats.dueTotal}`;
  }

  const deckCounts = session.getDeckCounts();
  dom.dueCountPill.textContent = String(deckCounts.due);
  dom.weakCountPill.textContent = String(deckCounts.weak);

  dom.phoneticStatsList.replaceChildren(
    ...stats.phoneticStats.map((entry) => buildPhoneticStatRow(entry))
  );

  if (stats.topWeakItems.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-stats-note";
    empty.textContent = "苦手な問題はまだありません。";
    dom.weakItemsList.replaceChildren(empty);
  } else {
    dom.weakItemsList.replaceChildren(
      ...stats.topWeakItems.map((entry) => buildWeakItemRow(entry))
    );
  }

  dom.startWeakReviewBtn.hidden = stats.weakTotal === 0;
}

export function syncAudioButtonsSupport() {
  const supported = isSpeechSupported();
  const audioButtons = [
    dom.playPromptAudioBtn,
    dom.playAnswerBtn,
    dom.playExampleBtn,
  ];
  audioButtons.forEach((btn) => {
    btn.disabled = !supported;
    if (!supported) {
      btn.title = "お使いのブラウザは Web Speech API に対応していません";
    }
  });
}

function renderSessionProgress(session) {
  const total = session.deck.length;
  if (total === 0) {
    dom.sessionProgress.hidden = true;
    return;
  }
  const done = Math.min(session.answeredCount, total);
  const pct = Math.round((done / total) * 100);
  dom.sessionProgress.hidden = false;
  dom.sessionProgress.setAttribute("aria-valuemax", String(total));
  dom.sessionProgress.setAttribute("aria-valuenow", String(done));
  dom.sessionProgressFill.style.width = `${pct}%`;
}

export function renderStatusBar(session) {
  const total = session.deck.length;
  const currentNum = Math.min(session.currentIndex + 1, Math.max(total, 1));
  dom.progressText.textContent = `問題 ${currentNum} / ${total}`;
  dom.scoreText.textContent = `正解: ${session.correctCount} / ${session.answeredCount}`;

  const item = session.currentItem;
  if (item) {
    dom.levelBadge.hidden = false;
    dom.levelBadge.textContent = LEVEL_LABELS[item.level] || `Lv.${item.level}`;
  } else {
    dom.levelBadge.hidden = true;
  }

  renderSessionProgress(session);
}

export function renderPrompt(session) {
  const item = session.currentItem;
  if (!item) return;

  const { ipa, stageKey } = getPromptIpa(item, session.phraseSpeed);
  const promptKey = `${item.id}|${ipa}`;
  dom.ipaDisplay.textContent = ipa;
  if (promptKey !== lastPromptKey) {
    lastPromptKey = promptKey;
    retriggerClass(dom.ipaDisplay, "is-swapping");
  }

  if (item.type === "word") {
    dom.promptLabel.textContent = "この発音記号が表す英単語は？";
  } else if (stageKey === "fast") {
    dom.promptLabel.textContent = "この発音記号（高速・カジュアル会話）が表すフレーズは？";
  } else {
    dom.promptLabel.textContent = "この発音記号（標準会話）が表すフレーズは？";
  }
}

export function renderHintButtonState(session) {
  const totalHints = session.currentHints.length;
  const revealed = session.revealedHintCount;
  const isAnswered = Boolean(session.answeredState);

  if (revealed >= totalHints) {
    dom.revealHintBtn.textContent = `💡 ヒント表示済み (${totalHints}/${totalHints})`;
    dom.revealHintBtn.disabled = true;
  } else {
    dom.revealHintBtn.textContent = `💡 ヒントを見る (${revealed + 1}/${totalHints})`;
    dom.revealHintBtn.disabled = isAnswered;
  }
}

export function appendHintElement(hintObj) {
  const row = document.createElement("div");
  row.className = "hint-item";

  const tag = document.createElement("span");
  tag.className = "hint-step-tag";
  tag.textContent = hintObj.tag;

  const content = document.createElement("span");
  content.className = "hint-content";
  content.textContent = hintObj.text;

  row.append(tag, content);
  dom.hintsList.appendChild(row);
}

function buildChoiceButton(choiceText, idx, item, answered, onChoiceSelect) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "choice-btn";
  btn.dataset.choice = choiceText;

  const keySpan = document.createElement("span");
  keySpan.className = "choice-key";
  keySpan.textContent = String(idx + 1);

  const labelSpan = document.createElement("span");
  labelSpan.lang = "en";
  labelSpan.textContent = choiceText;

  btn.append(keySpan, labelSpan);

  if (answered) {
    btn.disabled = true;
    const isCorrectChoice =
      normalizeAnswer(choiceText) === normalizeAnswer(item.text);
    const isSelectedChoice =
      !answered.gaveUp &&
      normalizeAnswer(choiceText) === normalizeAnswer(answered.userAnswer);

    if (isCorrectChoice) {
      btn.classList.add("is-correct");
    } else if (isSelectedChoice && !answered.isCorrect) {
      btn.classList.add("is-wrong");
    } else {
      btn.classList.add("is-dimmed");
    }
  } else {
    btn.addEventListener("click", () => onChoiceSelect(choiceText));
  }

  return btn;
}

export function renderAnswerInputs(
  session,
  onChoiceSelect,
  { animateEntrance = false, animateFeedback = false } = {}
) {
  const isChoice = session.answerMode === "choice";
  dom.choiceArea.hidden = !isChoice;
  dom.textInputArea.hidden = isChoice;

  const item = session.currentItem;
  if (!item) return;

  const answered = session.answeredState;

  if (isChoice) {
    if (answered && animateFeedback) {
      const existingButtons = Array.from(dom.choicesGrid.querySelectorAll(".choice-btn"));
      if (existingButtons.length === session.currentChoices.length) {
        existingButtons.forEach((btn, idx) => {
          const choiceText = session.currentChoices[idx];
          btn.disabled = true;
          btn.classList.remove("is-entering");
          btn.style.removeProperty("--stagger-index");
          btn.classList.remove("is-correct", "is-wrong", "is-dimmed");

          const isCorrectChoice =
            normalizeAnswer(choiceText) === normalizeAnswer(item.text);
          const isSelectedChoice =
            !answered.gaveUp &&
            normalizeAnswer(choiceText) === normalizeAnswer(answered.userAnswer);

          if (isCorrectChoice) {
            btn.classList.add("is-correct");
            retriggerClass(btn, "is-feedback");
          } else if (isSelectedChoice && !answered.isCorrect) {
            btn.classList.add("is-wrong");
            retriggerClass(btn, "is-feedback");
          } else {
            btn.classList.add("is-dimmed");
          }
        });
        return;
      }
    }

    const shouldStagger = animateEntrance && !answered && !prefersReducedMotion();
    const buttons = session.currentChoices.map((choiceText, idx) => {
      const btn = buildChoiceButton(choiceText, idx, item, answered, onChoiceSelect);
      if (shouldStagger) {
        btn.classList.add("is-entering");
        btn.style.setProperty("--stagger-index", String(idx));
        const clearEntering = (e) => {
          if (e.target !== btn) return;
          btn.classList.remove("is-entering");
          btn.style.removeProperty("--stagger-index");
          btn.removeEventListener("animationend", clearEntering);
          btn.removeEventListener("animationcancel", clearEntering);
        };
        btn.addEventListener("animationend", clearEntering);
        btn.addEventListener("animationcancel", clearEntering);
      }
      return btn;
    });
    dom.choicesGrid.replaceChildren(...buttons);
    return;
  }

  dom.homophoneNotice.hidden = true;
  dom.homophoneNotice.textContent = "";

  const isDisabled = Boolean(answered);
  dom.textAnswerInput.disabled = isDisabled;
  dom.submitTextBtn.disabled = isDisabled;
  dom.giveUpBtn.disabled = isDisabled;

  if (!isDisabled) {
    requestAnimationFrame(() => {
      dom.textAnswerInput.focus();
    });
  }
}

function createIpaStageCard({ label, ipaValue, isPrompted }) {
  const card = document.createElement("div");
  card.className = "ipa-stage-card";
  if (isPrompted) {
    card.classList.add("is-prompted");
  }

  const header = document.createElement("div");
  header.className = "ipa-stage-label";
  const titleSpan = document.createElement("span");
  titleSpan.textContent = label;
  header.appendChild(titleSpan);

  if (isPrompted) {
    const pill = document.createElement("span");
    pill.className = "ipa-stage-pill";
    pill.textContent = "出題IPA";
    header.appendChild(pill);
  }

  const val = document.createElement("p");
  val.className = "ipa-stage-value";
  val.lang = "en";
  val.textContent = ipaValue;

  card.append(header, val);
  return card;
}

export function renderIpaComparison(session, item) {
  dom.ipaComparison.replaceChildren();
  const { stageKey } = getPromptIpa(item, session.phraseSpeed);

  if (item.type === "phrase") {
    const stages = [
      { key: "dictionary", label: "辞書形 (Dictionary)", value: item.ipa.dictionary },
      { key: "standard", label: "標準会話 (Standard)", value: item.ipa.standard },
      {
        key: "fast",
        label: "高速会話 (Fast)",
        value: item.ipa.fast || "（標準会話と共通）",
      },
    ];
    stages.forEach((st) => {
      dom.ipaComparison.appendChild(
        createIpaStageCard({
          label: st.label,
          ipaValue: st.value,
          isPrompted: st.key === stageKey,
        })
      );
    });
  } else {
    dom.ipaComparison.appendChild(
      createIpaStageCard({
        label: "標準発音 (General American)",
        ipaValue: item.ipa.standard,
        isPrompted: true,
      })
    );
  }
}

export function renderExampleBox(session) {
  const item = session.currentItem;
  if (!item) return;

  const isBonus = Boolean(session.isBonusStage);
  const isRevealed = Boolean(session.exampleRevealed);

  dom.exampleBox.classList.toggle("is-bonus", isBonus);
  dom.exampleLabel.hidden = isBonus;
  dom.exampleBonusBadge.hidden = !isBonus;
  if (isBonus && !isRevealed) {
    retriggerClass(dom.exampleBonusBadge, "is-shimmering");
  }

  dom.exampleIpa.textContent = item.example.ipa || "";
  dom.exampleSentence.textContent = item.example.sentence;
  dom.exampleTranslation.textContent = item.example.translation;

  dom.exampleBonusActions.hidden = isRevealed;
  dom.exampleRevealContent.hidden = !isRevealed;
}

export function renderResultPanel(session) {
  const item = session.currentItem;
  const answered = session.answeredState;

  if (!item || !answered) {
    dom.resultPanel.hidden = true;
    return;
  }

  dom.resultPanel.hidden = false;
  dom.resultBanner.classList.toggle("is-correct", answered.isCorrect);
  dom.resultBanner.classList.toggle("is-wrong", !answered.isCorrect);

  if (answered.isCorrect) {
    dom.resultStatus.textContent = "✓ 正解！";
    dom.userAnswerNote.textContent = "";
  } else if (answered.gaveUp) {
    dom.resultStatus.textContent = "答え合わせ";
    dom.userAnswerNote.textContent = "（スキップ）";
  } else {
    dom.resultStatus.textContent = "✕ 不正解";
    dom.userAnswerNote.textContent = answered.userAnswer
      ? `あなたの回答: "${answered.userAnswer}"`
      : "";
  }
  dom.userAnswerNote.hidden = !dom.userAnswerNote.textContent;

  if (answered.isCorrect && session.currentStreak >= 2) {
    dom.comboBadge.hidden = false;
    dom.comboBadge.textContent = `🔥 ${session.currentStreak}連続`;
    dom.comboBadge.setAttribute("aria-label", `${session.currentStreak}問連続正解`);
    dom.comboBadge.classList.toggle("is-milestone", session.currentStreak >= 5);
    retriggerClass(dom.comboBadge, "is-combo-pop");
  } else {
    dom.comboBadge.hidden = true;
    dom.comboBadge.textContent = "";
    dom.comboBadge.removeAttribute("aria-label");
    dom.comboBadge.classList.remove("is-milestone");
  }

  if (answered.srsResult?.card) {
    dom.srsNextReview.hidden = false;
    dom.srsNextReview.textContent = `次回: ${formatIntervalLabel(
      answered.srsResult.card.intervalDays
    )}（${formatQualityLabel(answered.srsResult.quality)}）`;
  } else {
    dom.srsNextReview.hidden = true;
    dom.srsNextReview.textContent = "";
  }

  dom.answerText.textContent = item.text;
  dom.answerPos.textContent = formatPos(item.pos);
  dom.answerMeaning.textContent = item.meaning;

  if (Array.isArray(item.homophones) && item.homophones.length > 0) {
    dom.homophonesRow.hidden = false;
    dom.homophonesList.textContent = item.homophones.join(", ");
  } else {
    dom.homophonesRow.hidden = true;
    dom.homophonesList.textContent = "";
  }

  renderIpaComparison(session, item);

  dom.phoneticTagsRow.replaceChildren();
  if (Array.isArray(item.phonetic_changes) && item.phonetic_changes.length > 0) {
    dom.phoneticTagsRow.hidden = false;
    item.phonetic_changes.forEach((tag) => {
      const chip = document.createElement("span");
      chip.className = "phonetic-tag";
      chip.textContent = formatPhoneticChange(tag);
      dom.phoneticTagsRow.appendChild(chip);
    });
  } else {
    dom.phoneticTagsRow.hidden = true;
  }

  dom.explanationHint.textContent = item.hint;
  renderExampleBox(session);

  const isLast = session.currentIndex + 1 >= session.deck.length;
  dom.nextQuestionBtn.textContent = isLast ? "結果を見る →" : "次の問題へ →";
}

export function renderAnswerOutcome(session, onChoiceSelect) {
  renderStatusBar(session);
  renderHintButtonState(session);
  renderAnswerInputs(session, onChoiceSelect, { animateFeedback: true });
  renderResultPanel(session);
}

export function renderQuestionView(session, onChoiceSelect) {
  cancelCelebrationEffects();

  dom.errorState.hidden = true;
  dom.errorState.classList.remove("notice-info");
  dom.errorState.classList.add("notice-error");

  if (session.deck.length === 0) {
    dom.quizCard.hidden = true;
    dom.completeCard.hidden = true;
    dom.errorState.hidden = false;
    if (session.deckMode === "due") {
      dom.errorState.classList.remove("notice-error");
      dom.errorState.classList.add("notice-info");
      dom.errorState.textContent =
        "この条件で今日復習すべき問題はありません！出題範囲を「すべて」に戻すと新しい問題を学習できます。";
    } else if (session.deckMode === "weak") {
      dom.errorState.classList.remove("notice-error");
      dom.errorState.classList.add("notice-info");
      dom.errorState.textContent =
        "この条件で苦手な問題はありません。素晴らしい調子です！出題範囲を「すべて」に戻して学習を続けましょう。";
    } else {
      dom.errorState.textContent =
        "該当する条件の問題がありません。難易度フィルタを変更してください。";
    }
    renderStatusBar(session);
    return;
  }

  if (session.isComplete) {
    dom.quizCard.hidden = true;
    dom.completeCard.hidden = false;

    const total = session.deck.length;
    const correct = session.correctCount;
    const rate = Math.round((correct / total) * 100);

    dom.finalScoreHeading.textContent =
      correct === total ? "パーフェクト！全問正解です！" : "セッション完了！";
    dom.finalScoreSummary.textContent = `${total}問中 ${correct}問正解（正答率 ${rate}%）`;
    if (session.maxStreak >= 2) {
      dom.finalStreakBadge.hidden = false;
      dom.finalStreakBadge.textContent = `🔥 最大 ${session.maxStreak}問連続正解`;
    } else {
      dom.finalStreakBadge.hidden = true;
      dom.finalStreakBadge.textContent = "";
    }
    dom.retryMissedBtn.hidden = session.missedItems.length === 0;
    if (session.missedItems.length > 0) {
      dom.retryMissedBtn.textContent = `間違えた ${session.missedItems.length} 問だけ復習する`;
    }
    animateScoreRing({
      ringCircleEl: dom.completeRingProgress,
      valueEl: dom.completeRingValue,
      rate,
    });
    launchConfetti({ rate, total });
    return;
  }

  dom.completeCard.hidden = true;
  dom.quizCard.hidden = false;

  dom.hintsList.replaceChildren();
  for (let i = 0; i < session.revealedHintCount; i += 1) {
    appendHintElement(session.currentHints[i]);
  }

  if (!session.answeredState) {
    dom.textAnswerInput.value = "";
  }

  renderStatusBar(session);
  renderPrompt(session);
  renderHintButtonState(session);
  renderAnswerInputs(session, onChoiceSelect, { animateEntrance: true });
  renderResultPanel(session);
}
