"""API entry point: `uvicorn listenup.main:app`."""

import importlib
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI

from listenup import __version__
from listenup import models as _models  # noqa: F401  (registers every table)
from listenup.job_modules import JOB_MODULES
from listenup.modules.admin import api as admin_api
from listenup.modules.blind import api as blind_api
from listenup.modules.cards import api as cards_api
from listenup.modules.content import api as content_api
from listenup.modules.content.service import build_uploads
from listenup.modules.dictation import api as dictation_api
from listenup.modules.export import api as export_api
from listenup.modules.export.service import build_exports
from listenup.modules.grading import api as grading_api
from listenup.modules.identity import api as identity_api
from listenup.modules.identity import google_api
from listenup.modules.identity.oidc import GoogleOIDC
from listenup.modules.identity.service import build_accounts, signed_in_learner
from listenup.modules.library import api as library_api
from listenup.modules.practice import api as practice_api
from listenup.modules.review import api as review_api
from listenup.modules.shadow import api as shadow_api
from listenup.platform.config import Settings, get_settings
from listenup.platform.csrf import CsrfMiddleware
from listenup.platform.database import Database
from listenup.platform.errors import install_error_handlers
from listenup.platform.events import EventHub, EventListener, events_router
from listenup.platform.log import RequestIdMiddleware, configure_logging
from listenup.platform.rate_limit import RateLimiter
from listenup.platform.storage import S3Storage
from listenup.platform.telemetry import (
    TelemetryMiddleware,
    configure_telemetry,
    shutdown_telemetry,
)


def health() -> dict[str, str]:
    return {"status": "ok", "version": __version__}


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level, settings.log_json)
    for module in JOB_MODULES:  # so that `enqueue` knows every job
        importlib.import_module(module)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        configure_telemetry(settings, "api")
        app.state.database = Database(settings.database_url, settings.database_pool_size)
        app.state.transcript_database = Database(settings.transcript_read_database_url, 2)
        app.state.admin_report_database = (
            Database(settings.admin_report_database_url, 2)
            if settings.admin_report_database_url
            else None
        )
        app.state.storage = S3Storage(settings)
        app.state.rate_limiter = RateLimiter(app.state.database)
        app.state.accounts = build_accounts(app.state.database, app.state.rate_limiter, settings)
        app.state.uploads = build_uploads(settings, app.state.storage, app.state.rate_limiter)
        app.state.exports = build_exports(settings, app.state.storage, app.state.rate_limiter)
        app.state.google = GoogleOIDC(settings, app.state.database)
        app.state.events = EventHub()
        app.state.event_listener = EventListener(settings.database_url, app.state.events)
        app.state.event_listener.start()
        try:
            yield
        finally:
            # Flush telemetry even when a step of the shutdown fails.
            try:
                app.state.events.close()
                await app.state.event_listener.stop()
                await app.state.database.dispose()
            finally:
                try:
                    await app.state.transcript_database.dispose()
                finally:
                    try:
                        if app.state.admin_report_database is not None:
                            await app.state.admin_report_database.dispose()
                    finally:
                        shutdown_telemetry()

    app = FastAPI(title="ListenUp API", version=__version__, lifespan=lifespan)
    app.state.settings = settings
    install_error_handlers(app)
    app.add_middleware(CsrfMiddleware, secure=settings.cookies_secure)
    app.add_middleware(TelemetryMiddleware)  # inside RequestIdMiddleware, to see the id
    app.add_middleware(RequestIdMiddleware)  # added last, so it wraps everything
    api = APIRouter(prefix="/api/v1")
    api.add_api_route("/health", health, methods=["GET"])
    api.include_router(identity_api.router)
    api.include_router(google_api.router)
    api.include_router(content_api.router)
    api.include_router(library_api.router)
    api.include_router(practice_api.router)
    api.include_router(review_api.router)
    api.include_router(cards_api.router)
    api.include_router(shadow_api.router)
    api.include_router(grading_api.router)
    api.include_router(blind_api.router)
    api.include_router(dictation_api.router)
    api.include_router(export_api.router)
    api.include_router(admin_api.router)
    api.include_router(events_router(signed_in_learner))
    app.include_router(api)
    return app


app = create_app()
