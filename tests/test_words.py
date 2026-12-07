"""Validation tests against the production data/words.json dataset."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from validator import (
    validate_dataset_consistency,
    validate_item,
    validate_top_level,
)

DATA_PATH = Path(__file__).resolve().parent.parent / "data" / "words.json"


def _load_words_json() -> dict[str, Any]:
    assert DATA_PATH.exists(), f"Data file not found: {DATA_PATH}"
    with DATA_PATH.open(encoding="utf-8") as f:
        return json.load(f)


WORDS_PAYLOAD = _load_words_json()
WORDS_ITEMS = WORDS_PAYLOAD.get("items", [])


def test_top_level_schema() -> None:
    validate_top_level(WORDS_PAYLOAD)


def test_dataset_cross_item_consistency() -> None:
    validate_dataset_consistency(WORDS_PAYLOAD)


@pytest.mark.parametrize(
    "item",
    WORDS_ITEMS,
    ids=[
        f"{it.get('id', 'unknown')}:{it.get('text', '')}"
        for it in WORDS_ITEMS
    ],
)
def test_individual_item_schema(item: dict[str, Any]) -> None:
    validate_item(item)
