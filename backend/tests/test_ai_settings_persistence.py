"""Testes de persistência criptografada da API key BYOK por conta autenticada (/api/settings/ai)."""

from __future__ import annotations

from collections.abc import Generator

from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from app.ai.provider import AiProvider
from app.ai.schemas import (
    CandidateNoteInput,
    ConflictAdviceOutput,
    ConflictOptionInput,
    NoteAnalysisOutput,
    NotePromptInput,
    ProjectContextNoteInput,
    RagAnswerOutput,
    RagConflictContext,
    RagContextNote,
)
from app.config import Settings
from app.db.database import get_db
from app.db.models import UserAiSetting
from app.main import create_app
from app.services.firebase_auth import AuthenticatedUser, FirebaseAuthError, FirebaseTokenVerifier


class _FakeVerifier(FirebaseTokenVerifier):
    def __init__(self) -> None:
        super().__init__("test-project")

    def verify_id_token(self, token: str) -> AuthenticatedUser:
        if token == "token-alice":
            return AuthenticatedUser(uid="uid-alice", email="alice@example.com", name="Alice")
        if token == "token-bob":
            return AuthenticatedUser(uid="uid-bob", email="bob@example.com", name="Bob")
        raise FirebaseAuthError("Token inválido.")


class _CaptureKeyAiProvider(AiProvider):
    def __init__(self) -> None:
        self.calls: list[tuple[str | None, str | None]] = []

    async def embed_text(
        self,
        text: str,
        *,
        task_type: str = "RETRIEVAL_DOCUMENT",
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> list[float]:
        self.calls.append((provider_override, api_key_override))
        return [0.6, 0.8, 0.0]

    async def analyze_note(
        self,
        note: NotePromptInput,
        candidates: list[CandidateNoteInput],
        *,
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> NoteAnalysisOutput:
        self.calls.append((provider_override, api_key_override))
        return NoteAnalysisOutput(
            titulo_sugerido=note.title or "Nota da conta",
            resumo="Resumo usando chave salva na conta.",
            conceitos=["byok", "conta"],
            tema_principal="Segurança",
            relacoes=[],
        )

    async def answer_query(
        self,
        question: str,
        context_notes: list[RagContextNote],
        conflicts: list[RagConflictContext],
        *,
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> RagAnswerOutput:
        self.calls.append((provider_override, api_key_override))
        return RagAnswerOutput(
            resposta="Resposta com chave salva.",
            notas_citadas=[c.id for c in context_notes[:1]],
            alertas_de_conflito=[],
        )

    async def advise_conflict(
        self,
        option_a: ConflictOptionInput,
        option_b: ConflictOptionInput,
        conflict_justification: str,
        project_notes: list[ProjectContextNoteInput],
        *,
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> ConflictAdviceOutput:
        self.calls.append((provider_override, api_key_override))
        return ConflictAdviceOutput(
            opcao_recomendada="A",
            justificativa="Recomendação de teste.",
            pontos_de_atencao="",
            notas_de_apoio=[],
        )


def test_ai_settings_encrypts_at_rest_isolates_users_and_uses_key_automatically(
    db_session: Session,
    session_factory: sessionmaker[Session],
) -> None:
    enc_key = Fernet.generate_key().decode("ascii")
    capture_ai = _CaptureKeyAiProvider()
    settings = Settings(
        app_env="production",
        database_url="sqlite:///:memory:",
        byok_encryption_key=enc_key,
        vercel="1",
        auto_seed_demo=False,
        enable_worker=True,
        rate_limit_enabled=True,
        require_auth_outside_demo=True,
    )
    app = create_app(
        settings=settings,
        bootstrap_db=False,
        ai_provider=capture_ai,
        session_factory=session_factory,
        token_verifier=_FakeVerifier(),
    )

    def _override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db

    with TestClient(app) as test_client:
        # 1. Anônimo recebe 401
        assert test_client.get("/api/settings/ai").status_code == 401
        assert (
            test_client.put(
                "/api/settings/ai",
                json={"provider": "openai", "api_key": "sk-proj-secret-123456"},
            ).status_code
            == 401
        )

        alice_headers = {"Authorization": "Bearer token-alice"}
        bob_headers = {"Authorization": "Bearer token-bob"}

        # 2. Alice inicialmente não tem chave salva
        r_empty = test_client.get("/api/settings/ai", headers=alice_headers)
        assert r_empty.status_code == 200
        assert r_empty.json()["configured"] is False

        # 3. Alice salva chave da OpenAI — resposta nunca expõe chave em texto puro
        secret_key = "sk-proj-alice-super-secret-9988"
        r_put = test_client.put(
            "/api/settings/ai",
            headers=alice_headers,
            json={"provider": "openai", "api_key": secret_key},
        )
        assert r_put.status_code == 200
        body = r_put.json()
        assert body["configured"] is True
        assert body["provider"] == "openai"
        assert body["key_hint"] == "sk-p…9988"
        assert secret_key not in r_put.text

        # 4. No banco de dados o valor está criptografado (nunca texto puro)
        db_record = db_session.get(UserAiSetting, "uid-alice")
        assert db_record is not None
        assert secret_key not in db_record.encrypted_api_key
        assert db_record.encrypted_api_key != secret_key

        # 5. Isolamento: Bob não vê a chave da Alice
        r_bob = test_client.get("/api/settings/ai", headers=bob_headers)
        assert r_bob.status_code == 200
        assert r_bob.json()["configured"] is False

        # 6. Alice cria nota SEM enviar X-AI-Api-Key no header — backend resolve automaticamente da conta!
        r_note = test_client.post(
            "/api/notes",
            headers=alice_headers,
            json={
                "source_type": "text",
                "title": "Arquitetura segura",
                "content": "Guardando a chave de API do usuário com criptografia Fernet no PostgreSQL.",
            },
        )
        assert r_note.status_code == 201
        assert r_note.json()["status"] == "ready"
        assert ("openai", secret_key) in capture_ai.calls

        # 7. Alice consulta memória RAG SEM enviar X-AI-Api-Key — também usa automaticamente a chave salva
        capture_ai.calls.clear()
        r_query = test_client.post(
            "/api/query",
            headers=alice_headers,
            json={"question": "Como guardamos a chave de API?"},
        )
        assert r_query.status_code == 200
        assert ("openai", secret_key) in capture_ai.calls

        # 8. Alice remove a chave da conta
        r_del = test_client.delete("/api/settings/ai", headers=alice_headers)
        assert r_del.status_code == 204
        assert test_client.get("/api/settings/ai", headers=alice_headers).json()["configured"] is False

    app.dependency_overrides.clear()
