"""CI splits the suite across machines; every test must run on exactly one of them."""

import pytest

from tests.sharding import parse_shard, select


@pytest.mark.parametrize("count", [0, 1, 2, 7, 100])
@pytest.mark.parametrize("total", [1, 2, 3, 5])
def test_the_shards_together_run_every_test_exactly_once(count: int, total: int) -> None:
    tests = list(range(count))
    kept = [select(tests, index, total) for index in range(1, total + 1)]
    assert sorted(test for shard in kept for test in shard) == tests
    assert max(map(len, kept)) - min(map(len, kept)) <= 1


def test_neighbouring_tests_go_to_different_shards() -> None:
    """Slow tests sit together in a file, so whole files would make uneven shards."""
    assert select(list("abcdef"), 1, 3) == ["a", "d"]
    assert select(list("abcdef"), 3, 3) == ["c", "f"]


def test_a_valid_shard_is_parsed() -> None:
    assert parse_shard("2/3") == (2, 3)


@pytest.mark.parametrize("value", ["0/3", "4/3", "1/0", "3", "a/b", "", "-1/3"])
def test_an_invalid_shard_is_refused(value: str) -> None:
    """A shard that silently selected nothing would report success without testing."""
    with pytest.raises(pytest.UsageError):
        parse_shard(value)
