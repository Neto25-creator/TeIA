"""Testes de autenticação Firebase (RS256), gate fora do Demo e isolamento por owner_uid."""

from __future__ import annotations

from collections.abc import Generator
from datetime import UTC, datetime, timedelta

import jwt
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings, normalize_sqlalchemy_url
from app.db.database import get_db
from app.main import create_app
from app.services.firebase_auth import FirebaseAuthError, FirebaseTokenVerifier

_TEST_PROJECT_ID = "mapa-mental-test-proj"
_TEST_KID = "test-kid-1"


def _make_rsa_cert_and_key() -> tuple[rsa.RSAPrivateKey, str]:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "firebase-test")])
    now = datetime.now(UTC)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(private_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(days=1))
        .not_valid_after(now + timedelta(days=30))
        .sign(private_key, hashes.SHA256())
    )
    cert_pem = cert.public_bytes(serialization.Encoding.PEM).decode("utf-8")
    return private_key, cert_pem


def _sign_token(
    private_key: rsa.RSAPrivateKey,
    *,
    uid: str,
    email: str = "dev@example.com",
    project_id: str = _TEST_PROJECT_ID,
    exp_delta_seconds: int = 3600,
    kid: str = _TEST_KID,
) -> str:
    now = int(datetime.now(UTC).timestamp())
    payload = {
        "aud": project_id,
        "iss": f"https://securetoken.google.com/{project_id}",
        "sub": uid,
        "user_id": uid,
        "email": email,
        "name": f"User {uid}",
        "auth_time": now - 10,
        "iat": now - 5,
        "exp": now + exp_delta_seconds,
    }
    return jwt.encode(payload, private_key, algorithm="RS256", headers={"kid": kid})


def test_normalize_sqlalchemy_url_for_neon_and_sqlite() -> None:
    assert normalize_sqlalchemy_url("postgresql://user:pass@host/db?sslmode=require").startswith(
        "postgresql+psycopg://user:pass@host/db"
    )
    assert normalize_sqlalchemy_url("postgres://user:pass@host/db").startswith(
        "postgresql+psycopg://user:pass@host/db"
    )
    assert normalize_sqlalchemy_url("sqlite:///./data.db") == "sqlite:///./data.db"


def test_firebase_token_verifier_validates_rs256_and_rejects_invalid() -> None:
    private_key, cert_pem = _make_rsa_cert_and_key()
    verifier = FirebaseTokenVerifier(
        _TEST_PROJECT_ID,
        cert_fetcher=lambda: ({_TEST_KID: cert_pem}, 300.0),
    )

    valid_token = _sign_token(private_key, uid="uid-alice", email="alice@example.com")
    user = verifier.verify_id_token(valid_token)
    assert user.uid == "uid-alice"
    assert user.email == "alice@example.com"
    assert user.name == "User uid-alice"

    expired = _sign_token(private_key, uid="uid-alice", exp_delta_seconds=-120)
    with pytest.raises(FirebaseAuthError, match="expirada"):
        verifier.verify_id_token(expired)

    wrong_aud = _sign_token(private_key, uid="uid-alice", project_id="outro-projeto")
    with pytest.raises(FirebaseAuthError):
        verifier.verify_id_token(wrong_aud)

    unknown_kid = _sign_token(private_key, uid="uid-alice", kid="kid-desconhecido")
    with pytest.raises(FirebaseAuthError):
        verifier.verify_id_token(unknown_kid)


def test_auth_gate_and_strict_multi_user_isolation(
    db_session: Session,
    session_factory: sessionmaker[Session],
) -> None:
    private_key, cert_pem = _make_rsa_cert_and_key()
    verifier = FirebaseTokenVerifier(
        _TEST_PROJECT_ID,
        cert_fetcher=lambda: ({_TEST_KID: cert_pem}, 300.0),
    )
    auth_settings = Settings(
        app_env="test",
        database_url="sqlite:///:memory:",
        auto_seed_demo=False,
        enable_worker=False,
        rate_limit_enabled=False,
        firebase_project_id=_TEST_PROJECT_ID,
        require_auth_outside_demo=True,
    )
    app = create_app(
        settings=auth_settings,
        bootstrap_db=False,
        session_factory=session_factory,
        start_worker=False,
        token_verifier=verifier,
    )

    def _override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db

    token_alice = _sign_token(private_key, uid="uid-alice", email="alice@example.com")
    token_bob = _sign_token(private_key, uid="uid-bob", email="bob@example.com")
    headers_alice = {"Authorization": f"Bearer {token_alice}"}
    headers_bob = {"Authorization": f"Bearer {token_bob}"}

    with TestClient(app) as client:
        # 1. Anônimo fora do Modo Demo é bloqueado com 401 ao tentar criar nota
        blocked = client.post(
            "/api/notes",
            json={"content": "Tentativa anônima sem login e sem modo demo ativo."},
        )
        assert blocked.status_code == 401

        # 2. Token inválido retorna 401
        bad_token = client.get("/api/graph", headers={"Authorization": "Bearer token-invalido"})
        assert bad_token.status_code == 401

        # 3. Alice autenticada cria nota no seu grafo próprio (is_demo=False)
        created_alice = client.post(
            "/api/notes",
            json={
                "title": "Nota secreta da Alice",
                "content": "Arquitetura privada da Alice com Postgres no Neon e Firebase Auth.",
            },
            headers=headers_alice,
        )
        assert created_alice.status_code == 201
        alice_note_id = created_alice.json()["id"]
        assert created_alice.json()["is_demo"] is False

        # 4. Bob autenticado NÃO vê nem consegue ler/editar/apagar a nota da Alice
        bob_graph = client.get("/api/graph", headers=headers_bob)
        assert bob_graph.status_code == 200
        assert bob_graph.json()["stats"]["total_notes"] == 0

        bob_peek = client.get(f"/api/notes/{alice_note_id}", headers=headers_bob)
        assert bob_peek.status_code == 404

        bob_delete = client.delete(f"/api/notes/{alice_note_id}", headers=headers_bob)
        assert bob_delete.status_code == 404

        # 5. Bob ativa o Demo na conta dele e depois limpa; não afeta a Alice
        bob_demo = client.post("/api/demo/reset", headers=headers_bob)
        assert bob_demo.status_code == 200
        assert bob_demo.json()["notes_created"] == 15

        # Anônimo também ativa o Demo sem colisão de UUIDs com o Bob
        anon_demo = client.post("/api/demo/reset")
        assert anon_demo.status_code == 200
        assert anon_demo.json()["notes_created"] == 15

        # Anônimo com Demo ativo pode testar criação de nota demo
        anon_note = client.post(
            "/api/notes",
            json={"content": "Nota de teste criada durante o Modo Demo anônimo."},
        )
        assert anon_note.status_code == 201
        assert anon_note.json()["is_demo"] is True

        # Limpar o workspace do Bob zera apenas o Bob; Alice mantém sua nota intacta
        bob_clear = client.post("/api/workspace/clear", headers=headers_bob)
        assert bob_clear.status_code == 200
        assert bob_clear.json()["notes_deleted"] == 15

        alice_graph = client.get("/api/graph", headers=headers_alice)
        assert alice_graph.status_code == 200
        assert alice_graph.json()["stats"]["total_notes"] == 1
        assert alice_graph.json()["nodes"][0]["id"] == alice_note_id

    app.dependency_overrides.clear()
