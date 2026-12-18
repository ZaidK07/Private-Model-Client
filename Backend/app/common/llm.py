from typing import Any
from uuid import UUID

from langchain_anthropic import ChatAnthropic
from langchain_core.embeddings import Embeddings
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_google_genai import ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings
from langchain_mistralai import ChatMistralAI, MistralAIEmbeddings
from langchain_openai import ChatOpenAI, OpenAIEmbeddings

from app.common.crypto import decrypt_secret
from app.common.exceptions import ValidationError
from app.modules.providers.models import ProviderConfig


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

    raise ValidationError(
        f"Provider type '{ptype}' does not support embeddings in PMC."
    )
