"""Reusable validation functions for data/words.json schema and linguistic rules."""

from __future__ import annotations

import re
from typing import Any

ALLOWED_TOP_KEYS = {"schema_version", "accent", "items"}
ALLOWED_ITEM_KEYS = {
    "id",
    "type",
    "text",
    "pos",
    "meaning",
    "level",
    "ipa",
    "phonetic_changes",
    "homophones",
    "distractors",
    "hint",
    "example",
}
ALLOWED_IPA_KEYS_WORD = {"standard", "fast"}
ALLOWED_IPA_KEYS_PHRASE = {"dictionary", "standard", "fast"}
ALLOWED_EXAMPLE_KEYS = {"sentence", "translation", "ipa"}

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

# General American IPA character whitelist (excluding surrounding slashes):
# Lowercase Latin IPA letters, General American vowel/consonant symbols,
# IPA stress/length/linking marks (ˈ, ˌ, ː, ., ‿), syllabic/unreleased diacritics, and space.
# Deliberately excludes ASCII ':' (use 'ː'), ASCII "'" (use 'ˈ'), uppercase, digits, and brackets.
VALID_IPA_INNER_RE = re.compile(
    r"^[a-zɑæʌɔəɚɛɜɝɪʊɡŋθðʃʒɾʔɫɹʍˈˌː.‿\u0329\u031a ]+$"
)


class ValidationError(ValueError):
    """Raised when a words.json payload or item violates the schema or IPA rules."""


def normalize_answer_text(raw: str) -> str:
    """Mirrors js/quiz.js normalizeAnswer() for consistent collision checks."""
    cleaned = re.sub(r"[’‘]", "'", raw).strip()
    cleaned = re.sub(r"[.?!]+$", "", cleaned).strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned.lower()


def _require_non_empty_str(val: Any, context: str, *, plural: bool = False) -> str:
    if not isinstance(val, str) or not val.strip():
        noun = "non-empty strings" if plural else "a non-empty string"
        raise ValidationError(f"{context} must be {noun}")
    return val


def validate_top_level(payload: Any) -> None:
    if not isinstance(payload, dict):
        raise ValidationError("Root payload must be a JSON object")

    unknown_keys = set(payload.keys()) - ALLOWED_TOP_KEYS
    if unknown_keys:
        raise ValidationError(f"Unknown top-level keys: {sorted(unknown_keys)}")

    if payload.get("schema_version") != "1.0":
        raise ValidationError(
            f"schema_version must be '1.0', got {payload.get('schema_version')!r}"
        )

    if payload.get("accent") != "en-US":
        raise ValidationError(
            f"accent must be 'en-US', got {payload.get('accent')!r}"
        )

    items = payload.get("items")
    if not isinstance(items, list) or len(items) == 0:
        raise ValidationError("items must be a non-empty list")


def validate_ipa_string(ipa_str: Any, field_name: str, item_id: str) -> None:
    if not isinstance(ipa_str, str):
        raise ValidationError(f"{item_id}: {field_name} must be a string")

    if len(ipa_str) < 3 or not (ipa_str.startswith("/") and ipa_str.endswith("/")):
        raise ValidationError(
            f"{item_id}: {field_name} must be wrapped in slashes '/.../' (got {ipa_str!r})"
        )

    inner = ipa_str[1:-1]
    if not inner.strip():
        raise ValidationError(f"{item_id}: {field_name} cannot be empty inside slashes")

    if "/" in inner:
        raise ValidationError(
            f"{item_id}: {field_name} must not contain extra '/' inside slashes (got {ipa_str!r})"
        )

    if inner != inner.strip() or "  " in inner:
        raise ValidationError(
            f"{item_id}: {field_name} has leading/trailing or consecutive spaces (got {ipa_str!r})"
        )

    if not VALID_IPA_INNER_RE.match(inner):
        invalid_chars = sorted(
            {ch for ch in inner if not VALID_IPA_INNER_RE.match(ch)}
        )
        raise ValidationError(
            f"{item_id}: {field_name} contains invalid IPA characters {invalid_chars!r} in {ipa_str!r}"
        )


def _validate_item_identity(item: dict[str, Any]) -> tuple[str, str]:
    item_id = item.get("id")
    if not isinstance(item_id, str) or not item_id.strip():
        raise ValidationError("Item is missing a valid string 'id'")

    unknown_keys = set(item.keys()) - ALLOWED_ITEM_KEYS
    if unknown_keys:
        raise ValidationError(f"{item_id}: unknown item keys: {sorted(unknown_keys)}")

    item_type = item.get("type")
    if item_type not in ALLOWED_TYPES:
        raise ValidationError(f"{item_id}: invalid type {item_type!r}")

    if item_type == "word" and not WORD_ID_RE.match(item_id):
        raise ValidationError(f"{item_id}: word item id must match 'w_XXX' (3+ digits)")
    if item_type == "phrase" and not PHRASE_ID_RE.match(item_id):
        raise ValidationError(f"{item_id}: phrase item id must match 'p_XXX' (3+ digits)")

    for str_field in ("text", "pos", "meaning", "hint"):
        _require_non_empty_str(item.get(str_field), f"{item_id}: '{str_field}'")

    level = item.get("level")
    # In Python isinstance(True, int) is True, so explicitly reject bool.
    if isinstance(level, bool) or level not in ALLOWED_LEVELS:
        raise ValidationError(
            f"{item_id}: level must be an integer in {sorted(ALLOWED_LEVELS)}, got {level!r}"
        )

    return item_id, item_type


def _validate_ipa_block(item: dict[str, Any], item_id: str, item_type: str) -> None:
    ipa = item.get("ipa")
    if not isinstance(ipa, dict):
        raise ValidationError(f"{item_id}: 'ipa' must be an object")

    allowed_ipa_keys = (
        ALLOWED_IPA_KEYS_WORD if item_type == "word" else ALLOWED_IPA_KEYS_PHRASE
    )
    unknown_ipa_keys = set(ipa.keys()) - allowed_ipa_keys
    if unknown_ipa_keys:
        raise ValidationError(
            f"{item_id}: invalid or disallowed ipa keys for {item_type}: {sorted(unknown_ipa_keys)}"
        )

    validate_ipa_string(ipa.get("standard"), "ipa.standard", item_id)

    if item_type == "phrase":
        validate_ipa_string(ipa.get("dictionary"), "ipa.dictionary", item_id)
        if ipa["standard"] == ipa["dictionary"]:
            raise ValidationError(
                f"{item_id}: phrase ipa.standard must reflect connected speech and differ from ipa.dictionary"
            )

    if "fast" in ipa and ipa["fast"] is not None:
        validate_ipa_string(ipa["fast"], "ipa.fast", item_id)
        if item_type == "phrase" and ipa["fast"] == ipa["dictionary"]:
            raise ValidationError(
                f"{item_id}: phrase ipa.fast must differ from ipa.dictionary"
            )
        if ipa["fast"] == ipa["standard"]:
            raise ValidationError(
                f"{item_id}: ipa.fast must differ from ipa.standard when specified"
            )


def _validate_phonetic_changes(item: dict[str, Any], item_id: str, item_type: str) -> None:
    if item_type == "word":
        if item.get("phonetic_changes"):
            raise ValidationError(
                f"{item_id}: word items must not specify non-empty phonetic_changes"
            )
        if "phonetic_changes" in item and not isinstance(item["phonetic_changes"], list):
            raise ValidationError(f"{item_id}: phonetic_changes must be a list")
        return

    if "phonetic_changes" not in item or not isinstance(item["phonetic_changes"], list):
        raise ValidationError(
            f"{item_id}: phrase items must include a phonetic_changes list"
        )
    changes = item["phonetic_changes"]
    if len(changes) == 0:
        raise ValidationError(
            f"{item_id}: phrase items must specify at least one phonetic_changes tag"
        )
    if not all(isinstance(tag, str) for tag in changes):
        raise ValidationError(f"{item_id}: phonetic_changes entries must be strings")
    if len(changes) != len(set(changes)):
        raise ValidationError(f"{item_id}: duplicate tags in phonetic_changes: {changes}")
    invalid_tags = set(changes) - ALLOWED_PHONETIC_CHANGES
    if invalid_tags:
        raise ValidationError(
            f"{item_id}: invalid phonetic_changes tags: {sorted(invalid_tags)}"
        )


def _validate_homophones(
    item: dict[str, Any], item_id: str, normalized_text: str
) -> set[str]:
    homophones = item.get("homophones", [])
    if not isinstance(homophones, list):
        raise ValidationError(f"{item_id}: 'homophones' must be a list")

    normalized_homophones: set[str] = set()
    for h in homophones:
        _require_non_empty_str(h, f"{item_id}: homophones entries", plural=True)
        nh = normalize_answer_text(h)
        if not nh:
            raise ValidationError(
                f"{item_id}: homophone entry {h!r} is empty after normalization"
            )
        if nh == normalized_text:
            raise ValidationError(
                f"{item_id}: homophones must not contain the answer text {item['text']!r}"
            )
        if nh in normalized_homophones:
            raise ValidationError(f"{item_id}: duplicate homophone entry {h!r}")
        normalized_homophones.add(nh)
    return normalized_homophones


def _validate_distractors(
    item: dict[str, Any],
    item_id: str,
    normalized_text: str,
    normalized_homophones: set[str],
) -> None:
    distractors = item.get("distractors")
    if not isinstance(distractors, list) or len(distractors) != 3:
        raise ValidationError(
            f"{item_id}: 'distractors' must be a list of exactly 3 strings"
        )

    normalized_distractors: list[str] = []
    for d in distractors:
        _require_non_empty_str(d, f"{item_id}: distractor {d!r}")
        nd = normalize_answer_text(d)
        if not nd:
            raise ValidationError(
                f"{item_id}: distractor {d!r} is empty after normalization"
            )
        normalized_distractors.append(nd)

    if len(set(normalized_distractors)) != 3:
        raise ValidationError(f"{item_id}: distractors must contain 3 distinct options")
    if normalized_text in normalized_distractors:
        raise ValidationError(
            f"{item_id}: distractors must not contain the correct text {item['text']!r}"
        )

    homophone_collision = normalized_homophones & set(normalized_distractors)
    if homophone_collision:
        raise ValidationError(
            f"{item_id}: distractors must not include homophones {sorted(homophone_collision)}"
        )


def _validate_example(item: dict[str, Any], item_id: str) -> None:
    example = item.get("example")
    if not isinstance(example, dict):
        raise ValidationError(f"{item_id}: 'example' must be an object")

    unknown_example_keys = set(example.keys()) - ALLOWED_EXAMPLE_KEYS
    if unknown_example_keys:
        raise ValidationError(
            f"{item_id}: unknown example keys: {sorted(unknown_example_keys)}"
        )

    sentence = _require_non_empty_str(example.get("sentence"), f"{item_id}: example.sentence")
    _require_non_empty_str(example.get("translation"), f"{item_id}: example.translation")
    validate_ipa_string(example.get("ipa"), "example.ipa", item_id)

    if " " in sentence.strip() and " " not in example["ipa"][1:-1]:
        raise ValidationError(
            f"{item_id}: example.ipa must transcribe the full multi-word sentence, got {example['ipa']!r}"
        )

    cleaned_target = item["text"].strip().rstrip(".?!")
    if not re.search(re.escape(cleaned_target), sentence, flags=re.IGNORECASE):
        raise ValidationError(
            f"{item_id}: example.sentence must contain target text {cleaned_target!r} for cloze hints"
        )


def validate_item(item: Any) -> None:
    if not isinstance(item, dict):
        raise ValidationError("Each item must be a JSON object")

    item_id, item_type = _validate_item_identity(item)
    _validate_ipa_block(item, item_id, item_type)
    _validate_phonetic_changes(item, item_id, item_type)

    normalized_text = normalize_answer_text(item["text"])
    if not normalized_text:
        raise ValidationError(
            f"{item_id}: 'text' cannot become empty after normalization"
        )

    normalized_homophones = _validate_homophones(item, item_id, normalized_text)
    _validate_distractors(item, item_id, normalized_text, normalized_homophones)
    _validate_example(item, item_id)


def validate_dataset_consistency(payload: dict[str, Any]) -> None:
    """Validates cross-item invariants across the entire words.json dataset."""
    validate_top_level(payload)
    items = payload["items"]

    seen_ids: set[str] = set()
    seen_texts_by_type: dict[str, set[str]] = {"word": set(), "phrase": set()}
    types_present: set[str] = set()
    levels_by_type: dict[str, set[int]] = {"word": set(), "phrase": set()}
    word_by_norm_text: dict[str, dict[str, Any]] = {}

    for item in items:
        validate_item(item)
        item_id = item["id"]
        item_type = item["type"]
        norm_text = normalize_answer_text(item["text"])

        if item_id in seen_ids:
            raise ValidationError(f"Duplicate item id: {item_id!r}")
        seen_ids.add(item_id)

        if norm_text in seen_texts_by_type[item_type]:
            raise ValidationError(
                f"{item_id}: duplicate {item_type} text {item['text']!r} in dataset"
            )
        seen_texts_by_type[item_type].add(norm_text)

        types_present.add(item_type)
        levels_by_type[item_type].add(item["level"])
        if item_type == "word":
            word_by_norm_text[norm_text] = item

    missing_types = ALLOWED_TYPES - types_present
    if missing_types:
        raise ValidationError(
            f"Dataset must include items for all modes, missing: {sorted(missing_types)}"
        )

    for mode, levels in levels_by_type.items():
        missing_levels = ALLOWED_LEVELS - levels
        if missing_levels:
            raise ValidationError(
                f"Mode {mode!r} is missing items for levels: {sorted(missing_levels)}"
            )

    # Symmetrical homophone consistency when both words exist in the dataset
    for norm_text, item in word_by_norm_text.items():
        for h in item.get("homophones", []):
            nh = normalize_answer_text(h)
            peer = word_by_norm_text.get(nh)
            if peer is None:
                continue
            peer_homophones = {
                normalize_answer_text(ph) for ph in peer.get("homophones", [])
            }
            if norm_text not in peer_homophones:
                raise ValidationError(
                    f"{item['id']} lists {h!r} as homophone, but {peer['id']} does not list {item['text']!r}"
                )
            if item["ipa"]["standard"] != peer["ipa"]["standard"]:
                raise ValidationError(
                    f"Homophones {item['id']} and {peer['id']} have different ipa.standard"
                )
