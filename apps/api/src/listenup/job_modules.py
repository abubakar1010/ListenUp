"""The modules that declare background jobs, for every process that queues or runs them.

The workers run the handlers. The API only queues, but `enqueue` needs the job registered
to know its lane and retries, so it imports the same list. Each feature story adds its
module's jobs package here.
"""

JOB_MODULES: list[str] = [
    "listenup.platform.telemetry_relay",
    "listenup.ai.jobs",
    "listenup.modules.identity.jobs",
    "listenup.modules.admin.jobs",
    "listenup.modules.content.jobs",
    "listenup.modules.library.jobs",
    "listenup.modules.cards.jobs",
    "listenup.modules.transcript.jobs",
    "listenup.modules.grading.jobs",
    "listenup.modules.blind.jobs",
    "listenup.modules.dictation.jobs",
    "listenup.modules.export.jobs",
    "listenup.ops.retention",
]
