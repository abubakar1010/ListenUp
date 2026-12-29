"""Every table definition outside the AI layer, in one place.

SQLAlchemy resolves a foreign key by looking its parent table up among the models imported
so far, and modules import only their own, so each entry point (the API, the workers and the
migrations) imports this file. A new `models.py` is added here;
tests/unit/test_table_registration.py fails when one is missing.

The AI layer loads its own tables: only grading, transcript and the worker may import it
(ADR 0028), and no other table references them.
"""

from listenup.modules.admin import models as _admin_models  # noqa: F401
from listenup.modules.analytics import models as _analytics_models  # noqa: F401
from listenup.modules.blind import models as _blind_models  # noqa: F401
from listenup.modules.cards import models as _cards_models  # noqa: F401
from listenup.modules.content import models as _content_models  # noqa: F401
from listenup.modules.dictation import models as _dictation_models  # noqa: F401
from listenup.modules.export import models as _export_models  # noqa: F401
from listenup.modules.grading import models as _grading_models  # noqa: F401
from listenup.modules.identity import models as _identity_models  # noqa: F401
from listenup.modules.practice import models as _practice_models  # noqa: F401
from listenup.modules.review import models as _review_models  # noqa: F401
from listenup.modules.shadow import models as _shadow_models  # noqa: F401
from listenup.modules.transcript import models as _transcript_models  # noqa: F401
from listenup.platform import models as _platform_models  # noqa: F401
