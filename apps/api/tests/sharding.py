"""Split the suite across machines: `pytest --shard 2/3` runs the second third.

Tests are dealt out one by one in collection order, so the slow tests that sit
together in one file are spread evenly and no timing data has to be maintained.
"""

import re
from collections.abc import Sequence

import pytest


def parse_shard(value: str) -> tuple[int, int]:
    match = re.fullmatch(r"(\d+)/(\d+)", value)
    index, total = (int(match[1]), int(match[2])) if match else (0, 0)
    if not 1 <= index <= total:
        raise pytest.UsageError(f"--shard must be INDEX/TOTAL, from 1/N to N/N, not {value!r}")
    return index, total


def select[T](items: Sequence[T], index: int, total: int) -> list[T]:
    return list(items[index - 1 :: total])
