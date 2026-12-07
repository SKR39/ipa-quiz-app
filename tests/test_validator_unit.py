"""Unit tests covering boundary conditions and negative cases for tests/validator.py."""

from __future__ import annotations

import copy
from typing import Any

import pytest

from validator import (
    ValidationError,
    normalize_answer_text,
    validate_dataset_consistency,
    validate_ipa_string,
    validate_item,
    validate_top_level,
)


def make_valid_word(item_id: str = "w_001", text: str = "knight", level: int = 1) -> dict[str, Any]:
    return {
        "id": item_id,
        "type": "word",
        "text": text,
        "pos": "noun",
        "meaning": "騎士",
        "level": level,
        "ipa": {"standard": "/naɪt/"},
        "homophones": ["night"],
        "distractors": ["knit", "neat", "kite"],
        "hint": "語頭の k と途中の gh は黙字です。",
        "example": {
            "sentence": f"The brave {text} protected the castle.",
            "translation": "勇敢な騎士がその城を守りました。",
            "ipa": "/ðə ˈbreɪv ˈnaɪt prəˈtektɪd ðə ˈkæsəl/",
        },
    }


def make_valid_phrase(item_id: str = "p_001", text: str = "cup of tea", level: int = 1) -> dict[str, Any]:
    return {
        "id": item_id,
        "type": "phrase",
        "text": text,
        "pos": "noun phrase",
        "meaning": "一杯の紅茶",
        "level": level,
        "ipa": {
            "dictionary": "/kʌp ɑːv tiː/",
            "standard": "/kʌp əv tiː/",
            "fast": "/kʌp ə tiː/",
        },
        "phonetic_changes": ["weak_form", "elision"],
        "homophones": [],
        "distractors": ["cap of tea", "cup on tea", "cut of tea"],
        "hint": "of が弱化し高速会話では /v/ も脱落します。",
        "example": {
            "sentence": f"Jazz isn't really my {text}.",
            "translation": "ジャズはあまり私の好みではありません。",
            "ipa": "/ˈdʒæz ˈɪzənt ˈrɪli maɪ ˈkʌp əv ˈtiː/",
        },
    }


def make_valid_dataset() -> dict[str, Any]:
    return {
        "schema_version": "1.0",
        "accent": "en-US",
        "items": [
            make_valid_word("w_001", "knight", level=1),
            make_valid_word("w_002", "subtle", level=2),
            make_valid_word("w_003", "choir", level=3),
            make_valid_phrase("p_001", "cup of tea", level=1),
            make_valid_phrase("p_002", "did you", level=2),
            make_valid_phrase("p_003", "could have", level=3),
        ],
    }


# ---------------------------------------------------------------------------
# normalize_answer_text tests
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("  Cup   of   Tea?! ", "cup of tea"),
        ("What are you doing...", "what are you doing"),
        ("Let’s   go!", "let's go"),
        ("‘Right’", "'right'"),
        ("   ...?!  ", ""),
    ],
)
def test_normalize_answer_text(raw: str, expected: str) -> None:
    assert normalize_answer_text(raw) == expected


# ---------------------------------------------------------------------------
# Top-level schema negative tests
# ---------------------------------------------------------------------------


def test_top_level_rejects_non_dict() -> None:
    with pytest.raises(ValidationError, match="JSON object"):
        validate_top_level(["not", "a", "dict"])


def test_top_level_rejects_unknown_key() -> None:
    payload = make_valid_dataset()
    payload["extra_field"] = True
    with pytest.raises(ValidationError, match="Unknown top-level keys"):
        validate_top_level(payload)


@pytest.mark.parametrize(
    ("field", "bad_value"),
    [
        ("schema_version", "2.0"),
        ("schema_version", 1.0),
        ("accent", "en-GB"),
        ("items", []),
        ("items", "not-a-list"),
    ],
)
def test_top_level_rejects_invalid_fields(field: str, bad_value: Any) -> None:
    payload = make_valid_dataset()
    payload[field] = bad_value
    with pytest.raises(ValidationError):
        validate_top_level(payload)


# ---------------------------------------------------------------------------
# IPA string validation negative tests
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("bad_ipa", "error_pattern"),
    [
        (None, "must be a string"),
        ("naɪt", "wrapped in slashes"),
        ("/naɪt", "wrapped in slashes"),
        ("naɪt/", "wrapped in slashes"),
        ("//", "wrapped in slashes"),
        ("/   /", "cannot be empty"),
        ("/kʌp / tiː/", "extra '/'"),
        ("/ naɪt/", "leading/trailing or consecutive spaces"),
        ("/kʌp  tiː/", "leading/trailing or consecutive spaces"),
        ("/'naɪt/", "invalid IPA characters"),  # ASCII apostrophe instead of ˈ
        ("/ti:/", "invalid IPA characters"),  # ASCII colon instead of ː
        ("/[naɪt]/", "invalid IPA characters"),  # Square brackets inside slashes
        ("/Work/", "invalid IPA characters"),  # Uppercase letter
        ("/wɜːrk1/", "invalid IPA characters"),  # Digit
        ("/あ/", "invalid IPA characters"),  # Japanese char
    ],
)
def test_validate_ipa_string_rejects_malformed(bad_ipa: Any, error_pattern: str) -> None:
    with pytest.raises(ValidationError, match=error_pattern):
        validate_ipa_string(bad_ipa, "ipa.standard", "w_001")


# ---------------------------------------------------------------------------
# Item-level negative tests
# ---------------------------------------------------------------------------


def test_item_rejects_unknown_key_typo() -> None:
    item = make_valid_phrase()
    item["phonetic_change"] = ["linking"]  # singular typo
    with pytest.raises(ValidationError, match="unknown item keys"):
        validate_item(item)


@pytest.mark.parametrize(
    ("item_type", "bad_id"),
    [
        ("word", "p_001"),
        ("word", "w_12"),
        ("phrase", "w_001"),
        ("phrase", "p_1"),
        ("sentence", "w_001"),
    ],
)
def test_item_rejects_mismatched_id_or_type(item_type: str, bad_id: str) -> None:
    item = make_valid_word() if item_type != "phrase" else make_valid_phrase()
    item["type"] = item_type
    item["id"] = bad_id
    with pytest.raises(ValidationError):
        validate_item(item)


@pytest.mark.parametrize("bad_level", [0, 4, "1", True, False, None])
def test_item_rejects_invalid_level_including_bool(bad_level: Any) -> None:
    item = make_valid_word()
    item["level"] = bad_level
    with pytest.raises(ValidationError, match="level"):
        validate_item(item)


@pytest.mark.parametrize("empty_field", ["text", "pos", "meaning", "hint"])
def test_item_rejects_blank_required_strings(empty_field: str) -> None:
    item = make_valid_word()
    item[empty_field] = "   "
    with pytest.raises(ValidationError, match=empty_field):
        validate_item(item)


def test_word_item_rejects_dictionary_ipa_and_phonetic_changes() -> None:
    item = make_valid_word()
    item["ipa"]["dictionary"] = "/naɪt/"
    with pytest.raises(ValidationError, match="disallowed ipa keys"):
        validate_item(item)

    item2 = make_valid_word()
    item2["phonetic_changes"] = ["linking"]
    with pytest.raises(ValidationError, match="word items must not specify"):
        validate_item(item2)


def test_phrase_item_requires_connected_speech_differences() -> None:
    # standard == dictionary
    item1 = make_valid_phrase()
    item1["ipa"]["standard"] = item1["ipa"]["dictionary"]
    with pytest.raises(ValidationError, match="differ from ipa.dictionary"):
        validate_item(item1)

    # fast == dictionary
    item2 = make_valid_phrase()
    item2["ipa"]["fast"] = item2["ipa"]["dictionary"]
    with pytest.raises(ValidationError, match="ipa.fast must differ from ipa.dictionary"):
        validate_item(item2)

    # fast == standard
    item3 = make_valid_phrase()
    item3["ipa"]["fast"] = item3["ipa"]["standard"]
    with pytest.raises(ValidationError, match="ipa.fast must differ from ipa.standard"):
        validate_item(item3)


@pytest.mark.parametrize(
    ("bad_changes", "error_pattern"),
    [
        ([], "at least one"),
        (["unknown_tag"], "invalid phonetic_changes"),
        (["linking", "linking"], "duplicate tags"),
        ("linking", "must include a phonetic_changes list"),
    ],
)
def test_phrase_item_rejects_invalid_phonetic_changes(
    bad_changes: Any, error_pattern: str
) -> None:
    item = make_valid_phrase()
    item["phonetic_changes"] = bad_changes
    with pytest.raises(ValidationError, match=error_pattern):
        validate_item(item)


@pytest.mark.parametrize(
    ("bad_distractors", "error_pattern"),
    [
        (["only_one", "two"], "exactly 3"),
        (["a", "b", "c", "d"], "exactly 3"),
        (["knit", "KNIT", "kite"], "3 distinct"),
        (["knight!", "neat", "kite"], "correct text"),  # collides after punctuation normalization
        (["Night", "neat", "kite"], "homophones"),  # collides with homophone
        (["knit", "  ", "kite"], "non-empty"),
    ],
)
def test_item_rejects_invalid_distractors(
    bad_distractors: list[str], error_pattern: str
) -> None:
    item = make_valid_word()
    item["distractors"] = bad_distractors
    with pytest.raises(ValidationError, match=error_pattern):
        validate_item(item)


@pytest.mark.parametrize(
    ("bad_homophones", "error_pattern"),
    [
        (["Knight"], "must not contain the answer text"),
        (["night", "NIGHT."], "duplicate homophone"),
        ([""], "non-empty strings"),
    ],
)
def test_item_rejects_invalid_homophones(
    bad_homophones: list[str], error_pattern: str
) -> None:
    item = make_valid_word()
    item["homophones"] = bad_homophones
    with pytest.raises(ValidationError, match=error_pattern):
        validate_item(item)


def test_item_rejects_example_without_target_for_cloze() -> None:
    item = make_valid_word()
    item["example"]["sentence"] = "A brave warrior protected the castle."
    with pytest.raises(ValidationError, match="cloze hints"):
        validate_item(item)


def test_item_rejects_unknown_example_key() -> None:
    item = make_valid_word()
    item["example"]["audio"] = "knight.mp3"
    with pytest.raises(ValidationError, match="unknown example keys"):
        validate_item(item)


@pytest.mark.parametrize(
    ("bad_example_ipa", "error_pattern"),
    [
        (None, "example.ipa must be a string"),
        ("ðə ˈbreɪv ˈnaɪt", "wrapped in slashes"),
        ("/ðə ˈbreɪv, ˈnaɪt!/", "invalid IPA characters"),
        ("/ˈnaɪt/", "full multi-word sentence"),
    ],
)
def test_item_rejects_invalid_example_ipa(
    bad_example_ipa: Any, error_pattern: str
) -> None:
    item = make_valid_word()
    item["example"]["ipa"] = bad_example_ipa
    with pytest.raises(ValidationError, match=error_pattern):
        validate_item(item)


# ---------------------------------------------------------------------------
# Dataset cross-item consistency negative tests
# ---------------------------------------------------------------------------


def test_dataset_valid_baseline_passes() -> None:
    payload = make_valid_dataset()
    validate_dataset_consistency(payload)


def test_dataset_rejects_duplicate_id() -> None:
    payload = make_valid_dataset()
    dup = copy.deepcopy(payload["items"][1])
    dup["id"] = "w_001"
    dup["text"] = "island"
    dup["example"]["sentence"] = "A small island."
    payload["items"].append(dup)
    with pytest.raises(ValidationError, match="Duplicate item id"):
        validate_dataset_consistency(payload)


def test_dataset_rejects_duplicate_text_in_same_mode() -> None:
    payload = make_valid_dataset()
    dup = make_valid_word("w_099", "Knight", level=2)
    payload["items"].append(dup)
    with pytest.raises(ValidationError, match="duplicate word text"):
        validate_dataset_consistency(payload)


def test_dataset_rejects_missing_level_coverage() -> None:
    payload = make_valid_dataset()
    # Remove the only level-3 word item
    payload["items"] = [it for it in payload["items"] if it["id"] != "w_003"]
    with pytest.raises(ValidationError, match="missing items for levels"):
        validate_dataset_consistency(payload)


def test_dataset_rejects_asymmetric_or_mismatched_homophone_pair() -> None:
    payload = make_valid_dataset()
    # w_001 is 'knight' (/naɪt/) with homophones=['night'].
    # Add 'night' without listing 'knight' back -> asymmetric error
    night_item = make_valid_word("w_010", "night", level=1)
    night_item["homophones"] = []
    payload["items"].append(night_item)
    with pytest.raises(ValidationError, match="does not list 'knight'"):
        validate_dataset_consistency(payload)

    # Fix symmetry, but break IPA agreement
    night_item["homophones"] = ["knight"]
    night_item["ipa"]["standard"] = "/nɪt/"
    with pytest.raises(ValidationError, match="different ipa.standard"):
        validate_dataset_consistency(payload)


def test_item_structural_type_and_normalization_edge_cases() -> None:
    with pytest.raises(ValidationError, match="Each item must be a JSON object"):
        validate_item("not-an-object")

    with pytest.raises(ValidationError, match="missing a valid string 'id'"):
        validate_item({"id": "   "})

    bad_ipa = make_valid_word()
    bad_ipa["ipa"] = "/naɪt/"
    with pytest.raises(ValidationError, match="'ipa' must be an object"):
        validate_item(bad_ipa)

    bad_word_changes = make_valid_word()
    bad_word_changes["phonetic_changes"] = None
    with pytest.raises(ValidationError, match="phonetic_changes must be a list"):
        validate_item(bad_word_changes)

    bad_phrase_change_elem = make_valid_phrase()
    bad_phrase_change_elem["phonetic_changes"] = [123]
    with pytest.raises(ValidationError, match="entries must be strings"):
        validate_item(bad_phrase_change_elem)

    punct_only_text = make_valid_word()
    punct_only_text["text"] = "?!."
    with pytest.raises(ValidationError, match="empty after normalization"):
        validate_item(punct_only_text)

    non_list_homophones = make_valid_word()
    non_list_homophones["homophones"] = "night"
    with pytest.raises(ValidationError, match="'homophones' must be a list"):
        validate_item(non_list_homophones)

    punct_homophone = make_valid_word()
    punct_homophone["homophones"] = ["..."]
    with pytest.raises(ValidationError, match="empty after normalization"):
        validate_item(punct_homophone)

    punct_distractor = make_valid_word()
    punct_distractor["distractors"] = ["knit", "?!", "kite"]
    with pytest.raises(ValidationError, match="empty after normalization"):
        validate_item(punct_distractor)

    non_dict_example = make_valid_word()
    non_dict_example["example"] = "The brave knight."
    with pytest.raises(ValidationError, match="'example' must be an object"):
        validate_item(non_dict_example)

    blank_sentence = make_valid_word()
    blank_sentence["example"]["sentence"] = "   "
    with pytest.raises(ValidationError, match="example.sentence"):
        validate_item(blank_sentence)

    blank_translation = make_valid_word()
    blank_translation["example"]["translation"] = "   "
    with pytest.raises(ValidationError, match="example.translation"):
        validate_item(blank_translation)


def test_dataset_rejects_missing_entire_mode() -> None:
    payload = make_valid_dataset()
    payload["items"] = [it for it in payload["items"] if it["type"] == "word"]
    with pytest.raises(ValidationError, match="Dataset must include items for all modes"):
        validate_dataset_consistency(payload)

