import base64
from collections.abc import Callable
from typing import Any
from uuid import UUID

from langchain_anthropic import ChatAnthropic
from langchain_core.embeddings import Embeddings
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings
from langchain_mistralai import ChatMistralAI, MistralAIEmbeddings
from langchain_openai import ChatOpenAI, OpenAIEmbeddings

from app.common.crypto import decrypt_secret
from app.common.exceptions import ValidationError
from app.modules.providers.models import ProviderConfig


def _patch_google_genai_retry_wrappers() -> None:
    """Ensure retry-only kwargs are stripped for non-'gemini' model IDs too."""
    import langchain_google_genai.chat_models as google_chat_models

    if getattr(google_chat_models, "_pmc_retry_patched", False):
        return

    retry_only_keys = (
        "max_retries",
        "wait_exponential_multiplier",
        "wait_exponential_min",
        "wait_exponential_max",
    )
    orig_sync = google_chat_models._chat_with_retry
    orig_async = google_chat_models._achat_with_retry

    def _safe_sync_call(generation_method: Callable[..., Any], **kwargs: Any) -> Any:
        def _clean_method(**call_kwargs: Any) -> Any:
            for key in retry_only_keys:
                call_kwargs.pop(key, None)
            return generation_method(**call_kwargs)

        return orig_sync(_clean_method, **kwargs)

    async def _safe_async_call(generation_method: Callable[..., Any], **kwargs: Any) -> Any:
        async def _clean_method(**call_kwargs: Any) -> Any:
            for key in retry_only_keys:
                call_kwargs.pop(key, None)
            return await generation_method(**call_kwargs)

        return await orig_async(_clean_method, **kwargs)

    google_chat_models._chat_with_retry = _safe_sync_call
    google_chat_models._achat_with_retry = _safe_async_call
    google_chat_models._pmc_retry_patched = True  # type: ignore[attr-defined]


_patch_google_genai_retry_wrappers()


def _patch_google_genai_thought_signatures() -> None:
    """Preserve and replay Gemini `thought_signature` across tool calls."""
    import langchain_google_genai.chat_models as google_chat_models

    if getattr(google_chat_models, "_pmc_thought_sig_patched", False):
        return

    sig_key = "__pmc_thought_sigs"
    skip_marker = b"skip_thought_signature_validator"
    orig_parse_candidate = google_chat_models._parse_response_candidate
    orig_parse_history = google_chat_models._parse_chat_history

    def _parse_candidate_with_sigs(
        response_candidate: Any, streaming: bool = False
    ) -> Any:
        msg = orig_parse_candidate(response_candidate, streaming=streaming)
        content = getattr(response_candidate, "content", None)
        parts = getattr(content, "parts", None) or []
        sigs: list[str] = []
        for part in parts:
            fn_call = getattr(part, "function_call", None)
            if fn_call and getattr(fn_call, "name", None):
                raw_sig = bytes(getattr(part, "thought_signature", b"") or b"")
                sigs.append(base64.b64encode(raw_sig).decode("ascii") if raw_sig else "")
        if sigs:
            msg.additional_kwargs = {**dict(msg.additional_kwargs or {}), sig_key: sigs}
        return msg

    def _parse_history_with_sigs(
        input_messages: Any, convert_system_message_to_human: bool = False
    ) -> Any:
        sys_inst, contents = orig_parse_history(
            input_messages,
            convert_system_message_to_human=convert_system_message_to_human,
        )
        ai_tool_msgs = [
            m
            for m in input_messages
            if isinstance(m, AIMessage)
            and (m.tool_calls or (m.additional_kwargs or {}).get("function_call"))
        ]
        model_fn_contents = [
            c
            for c in contents
            if getattr(c, "role", None) == "model"
            and any(
                getattr(p, "function_call", None) and getattr(p.function_call, "name", None)
                for p in (getattr(c, "parts", None) or [])
            )
        ]
        for ai_msg, content_obj in zip(ai_tool_msgs, model_fn_contents, strict=False):
            sigs = list((ai_msg.additional_kwargs or {}).get(sig_key) or [])
            has_real_sig = any(bool(s) for s in sigs)
            fn_parts = [
                p
                for p in content_obj.parts
                if getattr(p, "function_call", None) and getattr(p.function_call, "name", None)
            ]
            for idx, part in enumerate(fn_parts):
                sig_b64 = sigs[idx] if idx < len(sigs) else ""
                if sig_b64:
                    part.thought_signature = base64.b64decode(sig_b64)
                elif idx == 0 and not has_real_sig:
                    part.thought_signature = skip_marker

        return sys_inst, contents

    google_chat_models._parse_response_candidate = _parse_candidate_with_sigs
    google_chat_models._parse_chat_history = _parse_history_with_sigs
    google_chat_models._pmc_thought_sig_patched = True  # type: ignore[attr-defined]


_patch_google_genai_thought_signatures()


def build_chat_model(
    provider: ProviderConfig,
    *,
    account_id: UUID,
    model_id: str,
    temperature: float | None = None,
    max_tokens: int | None = None,
    streaming: bool = True,
) -> BaseChatModel:
    """Instantiate a unified LangChain BaseChatModel from a decrypted ProviderConfig."""
    if not provider.is_enabled:
        raise ValidationError(f"Provider '{provider.label}' is disabled.")

    api_key = (
        decrypt_secret(provider.encrypted_api_key, account_id)
        if provider.encrypted_api_key
        else "not-required"
    )
    ptype = provider.provider_type

    if ptype == "openai":
        kwargs: dict[str, Any] = {
            "model": model_id,
            "api_key": api_key,
            "streaming": streaming,
            "stream_usage": True,
        }
        if streaming:
            kwargs["max_retries"] = 0
        if provider.base_url:
            kwargs["base_url"] = provider.base_url
        if temperature is not None:
            kwargs["temperature"] = temperature
        if max_tokens is not None:
            kwargs["max_tokens"] = max_tokens
        return ChatOpenAI(**kwargs)

    if ptype == "openai_compatible":
        if not provider.base_url:
            raise ValidationError("OpenAI-compatible provider requires a base_url.")
        kwargs = {
            "model": model_id,
            "api_key": api_key,
            "base_url": provider.base_url,
            "streaming": streaming,
            "stream_usage": True,
        }
        if streaming:
            kwargs["max_retries"] = 0
        if temperature is not None:
            kwargs["temperature"] = temperature
        if max_tokens is not None:
            kwargs["max_tokens"] = max_tokens
        return ChatOpenAI(**kwargs)

    if ptype == "anthropic":
        kwargs = {
            "model": model_id,
            "api_key": api_key,
            "streaming": streaming,
        }
        if streaming:
            kwargs["max_retries"] = 0
        if temperature is not None:
            kwargs["temperature"] = temperature
        if max_tokens is not None:
            kwargs["max_tokens"] = max_tokens
        return ChatAnthropic(**kwargs)

    if ptype == "google":
        kwargs = {
            "model": model_id,
            "google_api_key": api_key,
        }
        if streaming:
            kwargs["max_retries"] = 0
        if temperature is not None:
            kwargs["temperature"] = temperature
        if max_tokens is not None:
            kwargs["max_output_tokens"] = max_tokens
        return ChatGoogleGenerativeAI(**kwargs)

    if ptype == "mistral":
        kwargs = {
            "model": model_id,
            "api_key": api_key,
        }
        if streaming:
            kwargs["max_retries"] = 0
        if temperature is not None:
            kwargs["temperature"] = temperature
        if max_tokens is not None:
            kwargs["max_tokens"] = max_tokens
        return ChatMistralAI(**kwargs)

    raise ValidationError(f"Unsupported provider type: {ptype}")


def build_embeddings_model(
    provider: ProviderConfig,
    *,
    account_id: UUID,
    model_id: str,
) -> Embeddings:
    """Instantiate a LangChain Embeddings model from a ProviderConfig."""
    api_key = (
        decrypt_secret(provider.encrypted_api_key, account_id)
        if provider.encrypted_api_key
        else "not-required"
    )
    ptype = provider.provider_type

    if ptype in {"openai", "openai_compatible"}:
        kwargs: dict[str, Any] = {"model": model_id, "api_key": api_key}
        if provider.base_url:
            kwargs["base_url"] = provider.base_url
        return OpenAIEmbeddings(**kwargs)

    if ptype == "google":
        return GoogleGenerativeAIEmbeddings(model=model_id, google_api_key=api_key)

    if ptype == "mistral":
        return MistralAIEmbeddings(model=model_id, api_key=api_key)

    raise ValidationError(f"Provider type '{ptype}' does not support embeddings in PMC.")
