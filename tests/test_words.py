from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

DATA_PATH = Path(__file__).resolve().parent.parent / "data" / "words.json"

ALLOWED_TYPES = {"word", "phrase"}
ALLOWED_LEVELS = {1, 2, 3}
ALLOWED_PHONETIC_CHANGES = {
    "linking",
    "elision",
    "assimilation",
    "weak_form",
    "flapping",
}
WORD_ID_RE = re.compile(r"^w_\d{3,}$")
PHRASE_ID_RE = re.compile(r"^p_\d{3,}$")


@pytest.fixture(scope="module")
def words_data() -> dict:
    assert DATA_PATH.exists(), f"Data file not found: {DATA_PATH}"
    with DATA_PATH.open(encoding="utf-8") as f:
        return json.load(f)


def test_top_level_schema(words_data: dict) -> None:
    assert words_data.get("schema_version") == "1.0"
    assert words_data.get("accent") == "en-US"
    items = words_data.get("items")
    assert isinstance(items, list) and len(items) > 0, "items must be a non-empty list"


def test_unique_ids_and_mode_coverage(words_data: dict) -> None:
    items = words_data["items"]
    ids = [item.get("id") for item in items]
    assert len(ids) == len(set(ids)), f"Duplicate IDs found: {ids}"

    types = {item.get("type") for item in items}
    assert "word" in types, "At least one 'word' item is required"
    assert "phrase" in types, "At least one 'phrase' item is required"


def _assert_valid_ipa(ipa_str: object, field_name: str, item_id: str) -> None:
    assert isinstance(ipa_str, str), f"{item_id}: {field_name} must be a string"
    assert len(ipa_str) >= 3, f"{item_id}: {field_name} is too short"
    assert ipa_str.startswith("/") and ipa_str.endswith("/"), (
        f"{item_id}: {field_name} must be wrapped in slashes '/.../' (got {ipa_str!r})"
    )
    inner = ipa_str[1:-1].strip()
    assert inner, f"{item_id}: {field_name} cannot be empty inside slashes"
    assert "/" not in inner, (
        f"{item_id}: {field_name} must not contain extra '/' inside slashes (got {ipa_str!r})"
    )


def test_each_item_schema(words_data: dict) -> None:
    for item in words_data["items"]:
        item_id = item.get("id", "<missing-id>")
        item_type = item.get("type")
        assert item_type in ALLOWED_TYPES, f"{item_id}: invalid type {item_type!r}"

        if item_type == "word":
            assert WORD_ID_RE.match(item_id), (
                f"Word item id must match 'w_XXX', got {item_id!r}"
            )
        else:
            assert PHRASE_ID_RE.match(item_id), (
                f"Phrase item id must match 'p_XXX', got {item_id!r}"
            )

        for str_field in ("text", "pos", "meaning", "hint"):
            val = item.get(str_field)
            assert isinstance(val, str) and val.strip(), (
                f"{item_id}: {str_field} must be a non-empty string"
            )

        assert item.get("level") in ALLOWED_LEVELS, (
            f"{item_id}: level must be one of {ALLOWED_LEVELS}"
        )

        # IPA checks
        ipa = item.get("ipa")
        assert isinstance(ipa, dict), f"{item_id}: ipa must be an object"
        _assert_valid_ipa(ipa.get("standard"), "ipa.standard", item_id)

        if item_type == "phrase":
            _assert_valid_ipa(ipa.get("dictionary"), "ipa.dictionary", item_id)
            assert ipa["standard"] != ipa["dictionary"], (
                f"{item_id}: phrase ipa.standard must reflect connected speech and differ from ipa.dictionary"
            )

        if "fast" in ipa and ipa["fast"] is not None:
            _assert_valid_ipa(ipa["fast"], "ipa.fast", item_id)
            if item_type == "phrase":
                assert ipa["fast"] != ipa["dictionary"], (
                    f"{item_id}: phrase ipa.fast must differ from ipa.dictionary"
                )

        # phonetic_changes checks
        if "phonetic_changes" in item:
            changes = item["phonetic_changes"]
            assert isinstance(changes, list), (
                f"{item_id}: phonetic_changes must be a list"
            )
            if item_type == "phrase":
                assert len(changes) > 0, (
                    f"{item_id}: phrase items should list at least one phonetic_change"
                )
            assert len(changes) == len(set(changes)), (
                f"{item_id}: duplicate tags in phonetic_changes"
            )
            invalid_tags = set(changes) - ALLOWED_PHONETIC_CHANGES
            assert not invalid_tags, (
                f"{item_id}: invalid phonetic_changes tags: {invalid_tags}"
            )

        # homophones checks
        homophones = item.get("homophones", [])
        assert isinstance(homophones, list), f"{item_id}: homophones must be a list"
        normalized_text = item["text"].strip().lower()
        normalized_homophones = set()
        for h in homophones:
            assert isinstance(h, str) and h.strip(), (
                f"{item_id}: homophone entries must be non-empty strings"
            )
            assert h.strip().lower() != normalized_text, (
                f"{item_id}: homophones must not contain the answer text itself"
            )
            normalized_homophones.add(h.strip().lower())

        # distractors checks
        distractors = item.get("distractors")
        assert isinstance(distractors, list) and len(distractors) == 3, (
            f"{item_id}: distractors must be a list of exactly 3 strings"
        )
        normalized_distractors = [
            d.strip().lower() for d in distractors if isinstance(d, str) and d.strip()
        ]
        assert len(normalized_distractors) == 3, (
            f"{item_id}: all 3 distractors must be non-empty strings"
        )
        assert len(set(normalized_distractors)) == 3, (
            f"{item_id}: distractors must be unique"
        )
        assert normalized_text not in normalized_distractors, (
            f"{item_id}: distractors must not include the correct text"
        )
        overlap_homophones = normalized_homophones & set(normalized_distractors)
        assert not overlap_homophones, (
            f"{item_id}: distractors must not include homophones {overlap_homophones} (ambiguous 4-choice)"
        )

        # example checks (including cloze mask compatibility)
        example = item.get("example")
        assert isinstance(example, dict), f"{item_id}: example must be an object"
        sentence = example.get("sentence")
        translation = example.get("translation")
        assert isinstance(sentence, str) and sentence.strip(), (
            f"{item_id}: example.sentence must be a non-empty string"
        )
        assert isinstance(translation, str) and translation.strip(), (
            f"{item_id}: example.translation must be a non-empty string"
        )
        target_clean = normalized_text.rstrip(".?!")
        assert target_clean in sentence.lower(), (
            f"{item_id}: example.sentence should contain text {item['text']!r} for cloze hints"
        )
