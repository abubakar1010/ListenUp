"""Each process must know every table: SQLAlchemy resolves foreign keys when it first
writes, and a parent table nobody imported fails that write. The rest of the suite imports
every model through the migrations, so only a fresh process shows the gap."""

import subprocess
import sys
from pathlib import Path

import pytest

import listenup

PACKAGE = Path(listenup.__file__).parent

# Taken from job_modules, not the worker: importing the worker here would load its tables
# and hide a process that forgets them.
LOAD_JOBS = """
import importlib
from listenup.job_modules import JOB_MODULES
for module in JOB_MODULES:
    importlib.import_module(module)
"""
UNRESOLVED = """
from listenup.platform.db import Base
tables = Base.metadata.tables
assert tables
print(sorted({
    f"{table.fullname} -> {key.target_fullname}"
    for table in tables.values()
    for key in table.foreign_keys
    if key.target_fullname.rsplit(".", 1)[0] not in tables
}))
"""


def run_fresh(code: str) -> str:
    result = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    return result.stdout.strip()


@pytest.mark.parametrize(
    "start",
    [
        "import listenup.main",
        "import listenup.worker" + LOAD_JOBS,
        "import listenup.platform.media_job" + LOAD_JOBS,
    ],
    ids=["api", "worker", "media-job"],
)
def test_every_foreign_key_resolves_in_a_fresh_process(start: str) -> None:
    assert run_fresh(f"{start}\n{UNRESOLVED}") == "[]"


def test_every_models_file_is_registered() -> None:
    files = {
        ".".join(("listenup", *path.relative_to(PACKAGE).with_suffix("").parts))
        for path in PACKAGE.glob("*/**/models.py")
        if path.relative_to(PACKAGE).parts[0] != "ai"  # loads its own (listenup/models.py)
    }
    loaded = run_fresh("import sys, listenup.models; print(' '.join(sys.modules))").split()
    assert files
    assert files - set(loaded) == set()
