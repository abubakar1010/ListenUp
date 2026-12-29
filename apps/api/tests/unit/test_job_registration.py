"""`enqueue` refuses a job its process has not registered, so the API must register every
job the workers run. The rest of the suite imports all of them into one process, so only a
fresh process shows the gap."""

import subprocess
import sys

CODE = """
import importlib
import listenup.main
from listenup.platform.jobs import _registry
api = set(_registry)
from listenup.job_modules import JOB_MODULES
for module in JOB_MODULES:
    importlib.import_module(module)
assert "dictation.score_attempt" in _registry
print(sorted(set(_registry) - api))
"""


def test_the_api_registers_every_job_the_workers_run() -> None:
    result = subprocess.run([sys.executable, "-c", CODE], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == "[]"
