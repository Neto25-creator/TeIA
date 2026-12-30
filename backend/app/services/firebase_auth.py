"""Validação de Firebase ID Tokens (Google Sign-In) via certificados públicos X.509."""

from __future__ import annotations

import re
import time
from collections.abc import Callable
from dataclasses import dataclass

import httpx
import jwt
from cryptography.x509 import load_pem_x509_certificate

GOOGLE_CERTS_URL = (
    "https://www.googleapis.com/robot/v1/metadata/x509/"
    "securetoken@system.gserviceaccount.com"
)
_MAX_AGE_RE = re.compile(r"max-age=(\d+)", re.IGNORECASE)
_DEFAULT_CACHE_TTL_SECONDS = 300.0


@dataclass(frozen=True, slots=True)
class AuthenticatedUser:
    """Identidade validada extraída de um Firebase ID Token."""

    uid: str
    email: str | None = None
    name: str | None = None
    picture: str | None = None


class FirebaseAuthError(Exception):
    """Token ausente, expirado, malformado ou inválido para este projeto Firebase."""


def _default_fetch_certs() -> tuple[dict[str, str], float]:
    """Busca o mapa {kid: cert_pem} oficial do Google e extrai max-age do Cache-Control."""
    with httpx.Client(timeout=5.0) as client:
        response = client.get(GOOGLE_CERTS_URL)
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, dict):
            raise FirebaseAuthError("Resposta inesperada ao obter chaves públicas do Firebase.")

        ttl = _DEFAULT_CACHE_TTL_SECONDS
        cache_control = response.headers.get("cache-control", "")
        match = _MAX_AGE_RE.search(cache_control)
        if match:
            ttl = max(30.0, min(float(match.group(1)), 21_600.0))

        certs = {str(k): str(v) for k, v in payload.items() if isinstance(k, str) and isinstance(v, str)}
        return certs, ttl


class FirebaseTokenVerifier:
    """Verifica ID Tokens RS256 emitidos pelo Firebase Auth usando apenas FIREBASE_PROJECT_ID."""

    def __init__(
        self,
        project_id: str,
        *,
        cert_fetcher: Callable[[], tuple[dict[str, str], float]] | None = None,
    ) -> None:
        self.project_id = project_id.strip()
        self._cert_fetcher = cert_fetcher or _default_fetch_certs
        self._cached_certs: dict[str, str] = {}
        self._cache_expires_at: float = 0.0

    @property
    def is_configured(self) -> bool:
        return bool(self.project_id)

    def _get_certs(self, *, force_refresh: bool = False) -> dict[str, str]:
        now = time.monotonic()
        if not force_refresh and self._cached_certs and now < self._cache_expires_at:
            return self._cached_certs
        try:
            certs, ttl = self._cert_fetcher()
        except Exception as exc:
            if self._cached_certs:
                return self._cached_certs
            raise FirebaseAuthError(
                "Não foi possível validar sua sessão com o Firebase neste momento."
            ) from exc
        self._cached_certs = certs
        self._cache_expires_at = now + ttl
        return certs

    def verify_id_token(self, token: str) -> AuthenticatedUser:
        """Valida assinatura RS256, audiência, emissor, expiração e subject do token."""
        if not self.is_configured:
            raise FirebaseAuthError("Autenticação Firebase não configurada no servidor.")

        clean_token = token.strip()
        if not clean_token:
            raise FirebaseAuthError("Token de autenticação vazio.")

        try:
            header = jwt.get_unverified_header(clean_token)
        except jwt.InvalidTokenError as exc:
            raise FirebaseAuthError("Token de autenticação malformado.") from exc

        if header.get("alg") != "RS256":
            raise FirebaseAuthError("Algoritmo de assinatura de token inválido.")

        kid = header.get("kid")
        if not isinstance(kid, str) or not kid:
            raise FirebaseAuthError("Cabeçalho 'kid' ausente no token.")

        certs = self._get_certs(force_refresh=False)
        cert_pem = certs.get(kid)
        if cert_pem is None:
            certs = self._get_certs(force_refresh=True)
            cert_pem = certs.get(kid)
        if cert_pem is None:
            raise FirebaseAuthError("Chave pública do token não reconhecida pelo Firebase.")

        try:
            cert = load_pem_x509_certificate(cert_pem.encode("utf-8"))
            public_key = cert.public_key()
            claims = jwt.decode(
                clean_token,
                key=public_key,
                algorithms=["RS256"],
                audience=self.project_id,
                issuer=f"https://securetoken.google.com/{self.project_id}",
                leeway=30,
                options={
                    "require": ["exp", "iat", "sub", "aud", "iss"],
                },
            )
        except jwt.ExpiredSignatureError as exc:
            raise FirebaseAuthError("Sessão expirada. Faça login novamente com sua conta Google.") from exc
        except jwt.InvalidTokenError as exc:
            raise FirebaseAuthError("Token de autenticação inválido.") from exc

        uid = claims.get("sub")
        if not isinstance(uid, str) or not uid.strip() or len(uid) > 128:
            raise FirebaseAuthError("Identificador de usuário (sub) inválido no token.")

        auth_time = claims.get("auth_time")
        if isinstance(auth_time, (int, float)) and auth_time > time.time() + 60:
            raise FirebaseAuthError("Carimbo de autenticação inválido.")

        email = claims.get("email")
        name = claims.get("name")
        picture = claims.get("picture")
        return AuthenticatedUser(
            uid=uid.strip(),
            email=email if isinstance(email, str) else None,
            name=name if isinstance(name, str) else None,
            picture=picture if isinstance(picture, str) else None,
        )
