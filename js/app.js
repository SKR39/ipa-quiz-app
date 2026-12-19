/**
 * Application entry point: session lifecycle, event binding, and user action handlers.
 */

import { dom } from "./dom.js";
import { QuizSession, evaluateTextAnswer, normalizeAnswer } from "./quiz.js";
import {
  appendHintElement,
  renderAnswerInputs,
  renderAnswerOutcome,
  renderExampleBox,
  renderHintButtonState,
  renderIpaComparison,
  renderPrompt,
  renderQuestionView,
  syncAudioButtonsSupport,
  updateSegmentedActive,
} from "./renderer.js";
import { initSpeech, speakText, stopSpeech } from "./speech.js";

let session = null;

function commitAnswer({ isCorrect, userAnswer = "", gaveUp = false }) {
  dom.homophoneNotice.hidden = true;
  session.recordAnswer({ isCorrect, userAnswer, gaveUp });
  renderAnswerOutcome(session, handleChoiceSelect);
}

function resetDeckAndRender(customItems = null) {
  stopSpeech();
  session.resetDeck(customItems);
  renderQuestionView(session, handleChoiceSelect);
}

function handleChoiceSelect(choiceText) {
  const item = session.currentItem;
  if (!item || session.answeredState) return;

  const isCorrect = normalizeAnswer(choiceText) === normalizeAnswer(item.text);
  commitAnswer({ isCorrect, userAnswer: choiceText, gaveUp: false });
}

function handleTextSubmit(event) {
  event.preventDefault();
  const item = session.currentItem;
  if (!item || session.answeredState) return;

  const rawValue = dom.textAnswerInput.value;
  const evaluation = evaluateTextAnswer(item, rawValue);

  if (evaluation.status === "empty") {
    dom.textAnswerInput.focus();
    return;
  }

  if (evaluation.status === "homophone") {
    dom.homophoneNotice.hidden = false;
    dom.homophoneNotice.textContent = `「${evaluation.matched}」は同音異義語です！ヒントを確認して、この問題のスペルを入力してみてください。`;
    dom.textAnswerInput.select();
    return;
  }

  commitAnswer({
    isCorrect: evaluation.status === "correct",
    userAnswer: rawValue.trim(),
    gaveUp: false,
  });
}

function handleGiveUp() {
  if (!session.currentItem || session.answeredState) return;
  commitAnswer({ isCorrect: false, userAnswer: "", gaveUp: true });
}

function handleRevealExample() {
  if (!session || !session.answeredState) return;
  if (session.revealExample()) {
    renderExampleBox(session);
  }
}

function handleNextQuestion() {
  if (!session || !session.answeredState) return;
  stopSpeech();
  session.nextQuestion();
  renderQuestionView(session, handleChoiceSelect);
}

function bindSegmentedGroup(container, attrName, onSelect) {
  container.addEventListener("click", (e) => {
    const btn = e.target.closest(`button[${attrName}]`);
    if (!btn) return;
    onSelect(btn.getAttribute(attrName));
  });
}

function bindEvents() {
  bindSegmentedGroup(dom.modeGroup, "data-mode", (newMode) => {
    if (newMode === session.mode) return;
    session.mode = newMode;
    updateSegmentedActive(dom.modeGroup, "data-mode", newMode);
    dom.ipaSpeedWrapper.hidden = newMode !== "phrase";
    resetDeckAndRender();
  });

  bindSegmentedGroup(dom.ipaSpeedGroup, "data-speed", (newSpeed) => {
    if (newSpeed === session.phraseSpeed) return;
    session.phraseSpeed = newSpeed;
    updateSegmentedActive(dom.ipaSpeedGroup, "data-speed", newSpeed);
    renderPrompt(session);
    if (session.answeredState && session.currentItem) {
      renderIpaComparison(session, session.currentItem);
    }
  });

  bindSegmentedGroup(dom.answerModeGroup, "data-answer-mode", (newAnswerMode) => {
    if (newAnswerMode === session.answerMode) return;
    session.answerMode = newAnswerMode;
    updateSegmentedActive(dom.answerModeGroup, "data-answer-mode", newAnswerMode);
    renderAnswerInputs(session, handleChoiceSelect);
  });

  dom.levelSelect.addEventListener("change", () => {
    session.levelFilter = dom.levelSelect.value;
    resetDeckAndRender();
  });

  dom.resetDeckBtn.addEventListener("click", () => resetDeckAndRender());
  dom.restartBtn.addEventListener("click", () => resetDeckAndRender());

  dom.retryMissedBtn.addEventListener("click", () => {
    if (session.missedItems.length === 0) return;
    resetDeckAndRender([...session.missedItems]);
  });

  dom.revealHintBtn.addEventListener("click", () => {
    if (session.answeredState) return;
    const nextHint = session.revealNextHint();
    if (nextHint) {
      appendHintElement(nextHint);
      renderHintButtonState(session);
    }
  });

  dom.textAnswerForm.addEventListener("submit", handleTextSubmit);
  dom.giveUpBtn.addEventListener("click", handleGiveUp);
  dom.revealExampleBtn.addEventListener("click", handleRevealExample);
  dom.nextQuestionBtn.addEventListener("click", handleNextQuestion);

  dom.playPromptAudioBtn.addEventListener("click", () => {
    if (session.currentItem) speakText(session.currentItem.text);
  });
  dom.playAnswerBtn.addEventListener("click", () => {
    if (session.currentItem) speakText(session.currentItem.text);
  });
  dom.playExampleBtn.addEventListener("click", () => {
    if (session.currentItem) speakText(session.currentItem.example.sentence);
  });

  document.addEventListener("keydown", (e) => {
    if (!session || session.isComplete || e.isComposing) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const activeEl = document.activeElement;
    const tag = activeEl?.tagName;
    const isActiveControl = Boolean(activeEl && !activeEl.disabled);
    const isTypingField =
      isActiveControl && (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT");

    if (!session.answeredState && session.answerMode === "choice" && !isTypingField) {
      if (["1", "2", "3", "4"].includes(e.key)) {
        const choice = session.currentChoices[Number(e.key) - 1];
        if (choice !== undefined) {
          e.preventDefault();
          handleChoiceSelect(choice);
        }
      }
      return;
    }

    if (session.answeredState && !isTypingField) {
      const isFocusedOtherButton =
        isActiveControl && tag === "BUTTON" && activeEl !== dom.nextQuestionBtn;

      if (
        (e.key === " " || e.code === "Space") &&
        !session.exampleRevealed &&
        !isFocusedOtherButton
      ) {
        e.preventDefault();
        handleRevealExample();
        return;
      }

      if (e.key === "Enter" && !isFocusedOtherButton) {
        e.preventDefault();
        handleNextQuestion();
      }
    }
  });
}

async function bootstrap() {
  initSpeech();
  syncAudioButtonsSupport();

  try {
    const response = await fetch("./data/words.json", { cache: "no-cache" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} (${response.statusText})`);
    }
    const payload = await response.json();
    if (!payload || !Array.isArray(payload.items) || payload.items.length === 0) {
      throw new Error("問題データが空か、不正な形式です。");
    }

    session = new QuizSession(payload.items);
    dom.loadingState.hidden = true;
    dom.quizContainer.hidden = false;

    bindEvents();
    renderQuestionView(session, handleChoiceSelect);
  } catch (err) {
    dom.loadingState.hidden = true;
    dom.errorState.hidden = false;
    dom.errorState.textContent = `問題データの読み込みに失敗しました: ${err.message}`;
  }
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const isSecureContext =
    window.location.protocol === "https:" ||
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";
  if (!isSecureContext) return;

  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

registerServiceWorker();
bootstrap();
