export interface RenderPythonClientOptions {
  generatedDate: string;
  defaultBaseUrl?: string;
}

export function renderPythonClient(options: RenderPythonClientOptions): string {
  const defaultBaseUrl = (options.defaultBaseUrl ?? "https://business.pcific.ai").replace(
    /\/+$/u,
    "",
  );

  const generatedDate = options.generatedDate.trim();

  return `# @pcific-generated ${generatedDate} mode=copy lang=python
"""Zero-dependency PCIFIC Business API client for Python 3.10+.

Uses only the Python standard library. Copy this file into your project and
configure PCIFIC_TEST_KEY (and optionally PCIFIC_LIVE_KEY, PCIFIC_MODE,
PCIFIC_MARKETPLACE_ID).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import hashlib
import hmac
import json
import os
import random
import time
from typing import Any, Callable, Mapping, Sequence
import urllib.error
import urllib.parse
import urllib.request
import uuid
import warnings

DEFAULT_BASE_URL = ${JSON.stringify(defaultBaseUrl)}
DEFAULT_WEBHOOK_TOLERANCE_SECONDS = 300
MUTATING_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
RETRYABLE_STATUSES = frozenset({408, 429, 500, 502, 503, 504})
SAFEGUARD_TERMINAL_STATUSES = frozenset({"done", "questions", "failed"})
ORBIT_TERMINAL_STATUSES = frozenset({"listing", "questions", "failed", "cancelled"})


class PcificConfigError(Exception):
    """Raised when PCIFIC client configuration or environment variables are invalid."""

    def __init__(
        self,
        message: str,
        *,
        code: str = "CONFIG_ERROR",
        try_this: str | None = None,
    ) -> None:
        self.code = code
        self.error = message
        self.try_this = try_this
        super().__init__(self._format())

    def _format(self) -> str:
        parts = [f"[{self.code}] {self.error}"]
        if self.try_this:
            parts.append(f"Next step: {self.try_this}")
        return " ".join(parts)


class PcificApiError(Exception):
    """Raised when the PCIFIC API returns a non-2xx HTTP status."""

    def __init__(
        self,
        message: str,
        *,
        status: int,
        code: str,
        try_this: str | None = None,
        problems: list[dict[str, Any]] | None = None,
        request_id: str | None = None,
        raw_body: Any = None,
    ) -> None:
        self.status = status
        self.code = code
        self.error = message
        self.try_this = try_this
        self.problems: list[dict[str, Any]] = problems or []
        self.request_id = request_id
        self.raw_body = raw_body
        super().__init__(self._format())

    def _format(self) -> str:
        lines = [f"{self.code} (HTTP {self.status}): {self.error}"]
        if self.try_this:
            lines.append(f"Next step: {self.try_this}")
        if self.request_id:
            lines.append(f"Request ID: {self.request_id}")
        if self.problems:
            for item in self.problems:
                where = item.get("path") or item.get("where") or "(root)"
                detail = item.get("problem") or "Invalid field"
                fix = item.get("tryThis")
                suffix = f" -> {fix}" if fix else ""
                lines.append(f"  - {where}: {detail}{suffix}")
        return "\\n".join(lines)


@dataclass(frozen=True)
class ResolvedPcificAuth:
    api_key: str
    mode: str
    source: str
    marketplace_id: str | None = None


@dataclass(frozen=True)
class WebhookVerificationResult:
    valid: bool
    timestamp: int | None = None
    reason: str | None = None

    def __bool__(self) -> bool:
        return self.valid


def _non_empty(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    return stripped if stripped else None


def _is_production(env: Mapping[str, str]) -> bool:
    for var_name in ("NODE_ENV", "ENVIRONMENT", "PYTHON_ENV", "APP_ENV"):
        if _non_empty(env.get(var_name)) == "production":
            return True
    return False


def _resolve_mode(explicit_mode: str | None, env: Mapping[str, str]) -> str:
    raw = _non_empty(explicit_mode) or _non_empty(env.get("PCIFIC_MODE"))
    if raw is None:
        return "live" if _is_production(env) else "test"
    if raw in ("test", "live"):
        return raw
    raise PcificConfigError(
        f'Invalid PCIFIC_MODE "{raw}". Expected "test" or "live".',
        code="INVALID_PCIFIC_MODE",
        try_this='Set PCIFIC_MODE to "test" or "live", or leave it unset to default to "live" in production and "test" elsewhere.',
    )


def resolve_pcific_auth(
    *,
    api_key: str | None = None,
    test_key: str | None = None,
    live_key: str | None = None,
    mode: str | None = None,
    marketplace_id: str | None = None,
    env: Mapping[str, str] | None = None,
    warn: Callable[[str], None] | None = None,
) -> ResolvedPcificAuth:
    """Resolve PCIFIC API credentials, mirroring @pcific/sdk auth rules."""
    source_env = env if env is not None else os.environ
    is_prod = _is_production(source_env)
    emit_warn = warn if warn is not None else (lambda msg: warnings.warn(msg, UserWarning, stacklevel=2))
    resolved_marketplace = _non_empty(marketplace_id) or _non_empty(source_env.get("PCIFIC_MARKETPLACE_ID"))

    direct = _non_empty(api_key)
    if direct is not None:
        if direct.startswith("pcific_live_"):
            inferred_mode = "live"
        elif direct.startswith("pcific_test_"):
            inferred_mode = "test"
        else:
            inferred_mode = _resolve_mode(mode, source_env)
        if inferred_mode == "live" and not is_prod:
            emit_warn("[pcific] Using a live API key outside production.")
        return ResolvedPcificAuth(
            api_key=direct,
            mode=inferred_mode,
            source="api_key",
            marketplace_id=resolved_marketplace,
        )

    resolved_mode = _resolve_mode(mode, source_env)

    if resolved_mode == "live":
        explicit_live = _non_empty(live_key)
        env_live = _non_empty(source_env.get("PCIFIC_LIVE_KEY"))
        key = explicit_live or env_live
        if not key:
            raise PcificConfigError(
                'Missing PCIFIC live API key for mode "live". Set PCIFIC_LIVE_KEY or pass live_key.',
                code="MISSING_LIVE_KEY",
                try_this='Set PCIFIC_LIVE_KEY or set PCIFIC_MODE="test" to use PCIFIC_TEST_KEY.',
            )
        if not is_prod:
            emit_warn("[pcific] Using PCIFIC_LIVE_KEY outside production (PCIFIC_MODE=live).")
        return ResolvedPcificAuth(
            api_key=key,
            mode="live",
            source="live_key" if explicit_live else "PCIFIC_LIVE_KEY",
            marketplace_id=resolved_marketplace,
        )

    explicit_test = _non_empty(test_key)
    env_test = _non_empty(source_env.get("PCIFIC_TEST_KEY"))
    key = explicit_test or env_test
    if not key:
        raise PcificConfigError(
            'Missing PCIFIC test API key for mode "test". Set PCIFIC_TEST_KEY or pass test_key.',
            code="MISSING_TEST_KEY",
            try_this="Set PCIFIC_TEST_KEY in your environment, or pass test_key / api_key when constructing PcificClient.",
        )
    return ResolvedPcificAuth(
        api_key=key,
        mode="test",
        source="test_key" if explicit_test else "PCIFIC_TEST_KEY",
        marketplace_id=resolved_marketplace,
    )


def _parse_retry_after_seconds(header_value: str | None, now_fn: Callable[[], float]) -> float | None:
    if not header_value:
        return None
    trimmed = header_value.strip()
    if trimmed.isdigit():
        return float(int(trimmed))
    try:
        parsed_dt = parsedate_to_datetime(trimmed)
        if parsed_dt.tzinfo is None:
            parsed_dt = parsed_dt.replace(tzinfo=timezone.utc)
        delta = parsed_dt.timestamp() - now_fn()
        return max(0.0, delta)
    except Exception:
        return None


def _encode_multipart(
    fields: Mapping[str, str],
    files: Sequence[tuple[str, str, bytes, str]],
) -> tuple[bytes, str]:
    boundary = f"----pcific-{uuid.uuid4().hex}"
    chunks: list[bytes] = []

    for name, value in fields.items():
        chunks.append(f"--{boundary}\\r\\n".encode("utf-8"))
        chunks.append(
            f'Content-Disposition: form-data; name="{name}"\\r\\n\\r\\n'.encode("utf-8")
        )
        chunks.append(value.encode("utf-8"))
        chunks.append(b"\\r\\n")

    for field_name, filename, data, content_type in files:
        safe_name = filename.replace('"', "")
        chunks.append(f"--{boundary}\\r\\n".encode("utf-8"))
        chunks.append(
            f'Content-Disposition: form-data; name="{field_name}"; filename="{safe_name}"\\r\\n'.encode(
                "utf-8"
            )
        )
        chunks.append(f"Content-Type: {content_type}\\r\\n\\r\\n".encode("utf-8"))
        chunks.append(data)
        chunks.append(b"\\r\\n")

    chunks.append(f"--{boundary}--\\r\\n".encode("utf-8"))
    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"


def _parse_api_error(status: int, headers: Mapping[str, str], raw_bytes: bytes) -> PcificApiError:
    request_id_header = headers.get("x-request-id") or headers.get("X-Request-Id")
    raw_text = raw_bytes.decode("utf-8", errors="replace") if raw_bytes else ""
    parsed: Any = None
    if raw_text:
        try:
            parsed = json.loads(raw_text)
        except json.JSONDecodeError:
            parsed = raw_text

    if isinstance(parsed, dict):
        return PcificApiError(
            str(parsed.get("error") or f"PCIFIC API request failed with HTTP {status}."),
            status=status,
            code=str(parsed.get("code") or f"HTTP_{status}"),
            try_this=(
                str(parsed["tryThis"])
                if isinstance(parsed.get("tryThis"), str)
                else "Inspect the status code and request parameters, then try again."
            ),
            problems=parsed.get("problems") if isinstance(parsed.get("problems"), list) else [],
            request_id=(
                str(parsed["requestId"])
                if isinstance(parsed.get("requestId"), str)
                else request_id_header
            ),
            raw_body=parsed,
        )

    return PcificApiError(
        f"PCIFIC API request failed with HTTP {status}.",
        status=status,
        code=f"HTTP_{status}",
        try_this="Retry if this is a transient server error, or contact PCIFIC support with the request ID.",
        request_id=request_id_header,
        raw_body=parsed,
    )


def verify_webhook_signature(
    raw_body: str | bytes,
    signature_header: str | None,
    secret: str,
    *,
    tolerance_seconds: int = DEFAULT_WEBHOOK_TOLERANCE_SECONDS,
    now: int | None = None,
) -> WebhookVerificationResult:
    """Verify a PCIFIC webhook PCIFIC-Signature header (t=<unix>,v1=<hex>)."""
    if not signature_header or not isinstance(signature_header, str):
        return WebhookVerificationResult(valid=False, reason="invalid_header")

    timestamp: int | None = None
    sig_hex: str | None = None
    t_count = 0
    v1_count = 0

    for segment in signature_header.split(","):
        part = segment.strip()
        if not part or "=" not in part:
            continue
        key, value = part.split("=", 1)
        key = key.strip()
        value = value.strip()
        if key == "t":
            t_count += 1
            try:
                timestamp = int(value)
            except ValueError:
                timestamp = None
        elif key == "v1":
            v1_count += 1
            if len(value) == 64:
                try:
                    bytes.fromhex(value)
                    sig_hex = value.lower()
                except ValueError:
                    sig_hex = None

    if t_count != 1 or v1_count != 1 or timestamp is None or sig_hex is None:
        return WebhookVerificationResult(valid=False, reason="invalid_header")

    current_ts = int(time.time()) if now is None else int(now)
    if abs(current_ts - timestamp) > tolerance_seconds:
        return WebhookVerificationResult(
            valid=False,
            timestamp=timestamp,
            reason="timestamp_out_of_range",
        )

    body_bytes = raw_body.encode("utf-8") if isinstance(raw_body, str) else bytes(raw_body)
    signed_payload = f"{timestamp}.".encode("utf-8") + body_bytes
    expected_hex = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()

    if not hmac.compare_digest(expected_hex, sig_hex):
        return WebhookVerificationResult(
            valid=False,
            timestamp=timestamp,
            reason="signature_mismatch",
        )

    return WebhookVerificationResult(valid=True, timestamp=timestamp)


class PcificClient:
    """Zero-dependency HTTP client for the PCIFIC Business API."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        test_key: str | None = None,
        live_key: str | None = None,
        mode: str | None = None,
        base_url: str = DEFAULT_BASE_URL,
        marketplace_id: str | None = None,
        timeout: float = 30.0,
        max_retries: int = 3,
        base_delay: float = 0.25,
        max_delay: float = 10.0,
        env: Mapping[str, str] | None = None,
        warn: Callable[[str], None] | None = None,
        sleep: Callable[[float], None] | None = None,
        now: Callable[[], float] | None = None,
    ) -> None:
        auth = resolve_pcific_auth(
            api_key=api_key,
            test_key=test_key,
            live_key=live_key,
            mode=mode,
            marketplace_id=marketplace_id,
            env=env,
            warn=warn,
        )
        self.api_key = auth.api_key
        self.mode = auth.mode
        self.base_url = base_url.rstrip("/")
        self.marketplace_id = auth.marketplace_id
        self.timeout = timeout
        self.max_retries = max_retries
        self.base_delay = base_delay
        self.max_delay = max_delay
        self._sleep = sleep if sleep is not None else time.sleep
        self._now = now if now is not None else time.time

    def _build_url(
        self,
        path: str,
        query: Mapping[str, Any] | None = None,
        marketplace_id: str | None = None,
    ) -> str:
        params: list[tuple[str, str]] = []
        effective_marketplace = marketplace_id or self.marketplace_id
        has_marketplace_param = bool(query and "marketplaceId" in query and query["marketplaceId"] is not None)
        if effective_marketplace and not has_marketplace_param:
            params.append(("marketplaceId", effective_marketplace))
        if query:
            for key, value in query.items():
                if value is not None:
                    params.append((key, str(value)))
        qs = urllib.parse.urlencode(params)
        return f"{self.base_url}{path}?{qs}" if qs else f"{self.base_url}{path}"

    def _compute_backoff(self, attempt: int, retry_after: str | None) -> float:
        retry_after_secs = _parse_retry_after_seconds(retry_after, self._now)
        if retry_after_secs is not None:
            return retry_after_secs
        exp = min(self.max_delay, self.base_delay * (2**attempt))
        jitter = exp * 0.25 * random.random()
        return min(self.max_delay, exp + jitter)

    def _request_json(
        self,
        method: str,
        path: str,
        *,
        query: Mapping[str, Any] | None = None,
        json_body: Any = None,
        raw_body: bytes | None = None,
        content_type: str | None = None,
        marketplace_id: str | None = None,
        idempotency_key: str | None | bool = None,
        extra_headers: Mapping[str, str] | None = None,
    ) -> dict[str, Any]:
        url = self._build_url(path, query=query, marketplace_id=marketplace_id)

        # Serialize body ONCE before retries so retries send identical bytes.
        body_bytes: bytes | None = raw_body
        resolved_content_type = content_type
        if json_body is not None:
            body_bytes = json.dumps(json_body, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
            resolved_content_type = resolved_content_type or "application/json"

        resolved_idempotency: str | None
        if idempotency_key is False:
            resolved_idempotency = None
        elif isinstance(idempotency_key, str):
            resolved_idempotency = idempotency_key
        elif method in MUTATING_METHODS:
            resolved_idempotency = str(uuid.uuid4())
        else:
            resolved_idempotency = None

        attempt = 0
        while True:
            headers: dict[str, str] = {
                "Authorization": f"Bearer {self.api_key}",
                "Accept": "application/json",
                "User-Agent": "pcific-python/copy",
            }
            if resolved_content_type:
                headers["Content-Type"] = resolved_content_type
            if resolved_idempotency:
                headers["Idempotency-Key"] = resolved_idempotency
            if extra_headers:
                headers.update(extra_headers)

            req = urllib.request.Request(url=url, data=body_bytes, headers=headers, method=method)

            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                    payload = resp.read()
                    if not payload:
                        return {}
                    decoded = json.loads(payload.decode("utf-8"))
                    return decoded if isinstance(decoded, dict) else {"data": decoded}
            except urllib.error.HTTPError as exc:
                err_bytes = exc.read()
                retry_after = exc.headers.get("Retry-After") if exc.headers else None
                if exc.code in RETRYABLE_STATUSES and attempt < self.max_retries:
                    delay = self._compute_backoff(attempt, retry_after)
                    attempt += 1
                    self._sleep(delay)
                    continue
                header_map = dict(exc.headers.items()) if exc.headers else {}
                raise _parse_api_error(exc.code, header_map, err_bytes) from None
            except urllib.error.URLError:
                if attempt < self.max_retries:
                    delay = self._compute_backoff(attempt, None)
                    attempt += 1
                    self._sleep(delay)
                    continue
                raise

    # --- Account & Catalogue -------------------------------------------------

    def account_get_key(self) -> dict[str, Any]:
        return self._request_json("GET", "/api/v1/key")

    def account_get_me(self) -> dict[str, Any]:
        return self._request_json("GET", "/api/v1/me")

    def account_get_usage(
        self,
        *,
        key_kind: str | None = None,
        from_date: str | None = None,
        to_date: str | None = None,
        marketplace_id: str | None = None,
    ) -> dict[str, Any]:
        return self._request_json(
            "GET",
            "/api/v1/usage",
            query={"keyKind": key_kind, "from": from_date, "to": to_date},
            marketplace_id=marketplace_id,
        )

    def account_list_marketplaces(self) -> dict[str, Any]:
        return self._request_json("GET", "/api/v1/marketplaces")

    def catalogue_status(self, *, marketplace_id: str | None = None) -> dict[str, Any]:
        return self._request_json("GET", "/api/v1/catalogue/status", marketplace_id=marketplace_id)

    # --- Embed ---------------------------------------------------------------

    def embed_create_session(
        self,
        *,
        origin: str,
        tools: Sequence[str],
        minutes: int | None = None,
        chat: Mapping[str, Any] | None = None,
        marketplace_id: str | None = None,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        body: dict[str, Any] = {"origin": origin, "tools": list(tools)}
        if minutes is not None:
            body["minutes"] = minutes
        if chat is not None:
            body["chat"] = dict(chat)
        return self._request_json(
            "POST",
            "/api/v1/embed-sessions",
            json_body=body,
            marketplace_id=marketplace_id,
            idempotency_key=idempotency_key,
        )

    # --- Safeguard -----------------------------------------------------------

    def safeguard_create_review(
        self,
        payload: Mapping[str, Any],
        *,
        marketplace_id: str | None = None,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        return self._request_json(
            "POST",
            "/api/v1/safeguard/reviews",
            json_body=dict(payload),
            marketplace_id=marketplace_id,
            idempotency_key=idempotency_key,
        )

    def safeguard_get_review(
        self,
        review_id: str,
        *,
        marketplace_id: str | None = None,
    ) -> dict[str, Any]:
        encoded = urllib.parse.quote(review_id, safe="")
        return self._request_json(
            "GET",
            f"/api/v1/safeguard/reviews/{encoded}",
            marketplace_id=marketplace_id,
        )

    def safeguard_wait_for_review(
        self,
        id_or_payload: str | Mapping[str, Any],
        *,
        poll_interval: float = 1.0,
        timeout: float = 180.0,
        marketplace_id: str | None = None,
    ) -> dict[str, Any]:
        if isinstance(id_or_payload, str):
            review_id = id_or_payload
        else:
            created = self.safeguard_create_review(id_or_payload, marketplace_id=marketplace_id)
            if created.get("status") in SAFEGUARD_TERMINAL_STATUSES:
                return created
            review_id = str(created.get("reviewId") or created.get("id") or "")

        deadline = self._now() + timeout
        while True:
            snapshot = self.safeguard_get_review(review_id, marketplace_id=marketplace_id)
            if snapshot.get("status") in SAFEGUARD_TERMINAL_STATUSES:
                return snapshot
            if self._now() >= deadline:
                return snapshot
            self._sleep(poll_interval)

    # --- Orbit ---------------------------------------------------------------

    def orbit_create_listing(
        self,
        payload: Mapping[str, Any],
        *,
        marketplace_id: str | None = None,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        return self._request_json(
            "POST",
            "/api/v1/listings",
            json_body=dict(payload),
            marketplace_id=marketplace_id,
            idempotency_key=idempotency_key,
        )

    def orbit_get_listing(
        self,
        listing_id: str,
        *,
        marketplace_id: str | None = None,
    ) -> dict[str, Any]:
        encoded = urllib.parse.quote(listing_id, safe="")
        return self._request_json(
            "GET",
            f"/api/v1/listings/{encoded}",
            marketplace_id=marketplace_id,
        )

    def orbit_wait_for_listing(
        self,
        id_or_payload: str | Mapping[str, Any],
        *,
        poll_interval: float = 1.0,
        timeout: float = 180.0,
        marketplace_id: str | None = None,
    ) -> dict[str, Any]:
        if isinstance(id_or_payload, str):
            run_id = id_or_payload
        else:
            created = self.orbit_create_listing(id_or_payload, marketplace_id=marketplace_id)
            if created.get("status") in ORBIT_TERMINAL_STATUSES and created.get("processing") is not True:
                return created
            run_id = str(created.get("runId") or created.get("id") or "")

        deadline = self._now() + timeout
        while True:
            snapshot = self.orbit_get_listing(run_id, marketplace_id=marketplace_id)
            if snapshot.get("status") in ORBIT_TERMINAL_STATUSES and snapshot.get("processing") is not True:
                return snapshot
            if self._now() >= deadline:
                return snapshot
            self._sleep(poll_interval)

    # --- Ask PCIFIC & Message Check ------------------------------------------

    def ask_pcific(
        self,
        payload: Mapping[str, Any],
        *,
        marketplace_id: str | None = None,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        return self._request_json(
            "POST",
            "/api/v1/ask-pcific",
            json_body=dict(payload),
            marketplace_id=marketplace_id,
            idempotency_key=idempotency_key,
        )

    def message_check(
        self,
        payload: Mapping[str, Any],
        *,
        marketplace_id: str | None = None,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        return self._request_json(
            "POST",
            "/api/v1/message-check",
            json_body=dict(payload),
            marketplace_id=marketplace_id,
            idempotency_key=idempotency_key,
        )

    # --- Dispute Pack --------------------------------------------------------

    def dispute_pack_push_listing(
        self,
        *,
        listing_ref: str,
        listing: Mapping[str, Any] | str,
        occurred_at: str | None = None,
        photos: Sequence[tuple[str, bytes, str]] | None = None,
        marketplace_id: str | None = None,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        fields: dict[str, str] = {
            "listingRef": listing_ref,
            "listing": listing if isinstance(listing, str) else json.dumps(listing, ensure_ascii=False),
        }
        if occurred_at is not None:
            fields["occurredAt"] = occurred_at
        file_parts: list[tuple[str, str, bytes, str]] = []
        if photos:
            for filename, data, content_type in photos:
                file_parts.append(("photos", filename, data, content_type))
        body_bytes, content_type = _encode_multipart(fields, file_parts)
        return self._request_json(
            "POST",
            "/api/v1/dispute-pack/listings",
            raw_body=body_bytes,
            content_type=content_type,
            marketplace_id=marketplace_id,
            idempotency_key=idempotency_key,
        )

    def dispute_pack_create_dispute(
        self,
        payload: Mapping[str, Any],
        *,
        marketplace_id: str | None = None,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        return self._request_json(
            "POST",
            "/api/v1/dispute-pack/disputes",
            json_body=dict(payload),
            marketplace_id=marketplace_id,
            idempotency_key=idempotency_key,
        )

    # --- Schemas & Webhooks --------------------------------------------------

    def schema_put_category(
        self,
        category: str,
        schema: Mapping[str, Any],
        *,
        parent: str | None = None,
        marketplace_id: str | None = None,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        encoded = urllib.parse.quote(category, safe="")
        return self._request_json(
            "PUT",
            f"/api/v1/schema-draft/categories/{encoded}",
            query={"parent": parent} if parent else None,
            json_body=dict(schema),
            marketplace_id=marketplace_id,
            idempotency_key=idempotency_key,
        )

    def schema_publish(
        self,
        *,
        about: str | None = None,
        marketplace_id: str | None = None,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        body: dict[str, Any] = {"about": about} if about is not None else {}
        return self._request_json(
            "POST",
            "/api/v1/schema-versions",
            json_body=body,
            marketplace_id=marketplace_id,
            idempotency_key=idempotency_key,
        )

    def webhooks_list(self, *, marketplace_id: str | None = None) -> dict[str, Any]:
        return self._request_json("GET", "/api/v1/webhooks", marketplace_id=marketplace_id)


def create_pcific_client(**kwargs: Any) -> PcificClient:
    """Create a configured PcificClient instance."""
    return PcificClient(**kwargs)
`;
}
