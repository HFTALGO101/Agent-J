import { ChatAnthropic } from '@langchain/anthropic';

const DEFAULT_MODELS = {
  anthropic: 'claude-sonnet-4-20250514',
  openai: 'gpt-4o',
  google: 'gemini-2.5-pro',
  ollama: 'mistral',
};

const PROFILE_ENV_PREFIX = {
  chat: 'CHAT',
  code: 'CODE',
  planner: 'PLANNER',
  docs: 'DOCS',
};

function resolveProviderAndModel(options = {}) {
  const profile = options.profile || 'chat';
  const envPrefix = PROFILE_ENV_PREFIX[profile];

  const profileProvider = envPrefix ? process.env[`${envPrefix}_LLM_PROVIDER`] : null;
  const profileModel = envPrefix ? process.env[`${envPrefix}_LLM_MODEL`] : null;

  const provider = options.provider || profileProvider || process.env.LLM_PROVIDER || 'anthropic';
  const modelName =
    options.modelName ||
    profileModel ||
    process.env.LLM_MODEL ||
    DEFAULT_MODELS[provider] ||
    DEFAULT_MODELS.anthropic;

  return { provider, modelName, profile };
}

/**
 * Create a LangChain chat model based on environment configuration.
 *
 * Config env vars:
 *   LLM_PROVIDER      - "anthropic" (default), "openai", "google", "custom", "ollama"
 *   LLM_MODEL         - Model name override (e.g. "claude-sonnet-4-20250514")
 *   ANTHROPIC_API_KEY - Required for anthropic provider
 *   OPENAI_API_KEY    - Required for openai provider (optional with OPENAI_BASE_URL)
 *   OPENAI_BASE_URL   - Custom OpenAI-compatible base URL (e.g. http://localhost:11434/v1)
 *   OLLAMA_BASE_URL   - Optional Ollama base URL override (default: http://127.0.0.1:11434/v1)
 *   GOOGLE_API_KEY    - Required for google provider
 *
 * @param {object} [options]
 * @param {number} [options.maxTokens=4096] - Max tokens for the response
 * @param {string} [options.profile='chat'] - Routing profile: chat|code|planner|docs
 * @param {string} [options.provider] - Explicit provider override
 * @param {string} [options.modelName] - Explicit model override
 * @returns {import('@langchain/core/language_models/chat_models').BaseChatModel}
 */
export async function createModel(options = {}) {
  const { provider, modelName } = resolveProviderAndModel(options);
  const maxTokens = options.maxTokens || Number(process.env.LLM_MAX_TOKENS) || 4096;

  switch (provider) {
    case 'anthropic': {
      const apiKey = process.env.ANTHROPIC_API_KEY;
      if (!apiKey) {
        throw new Error('ANTHROPIC_API_KEY environment variable is required');
      }
      return new ChatAnthropic({
        modelName,
        maxTokens,
        anthropicApiKey: apiKey,
      });
    }
    case 'custom':
    case 'openai': {
      const { ChatOpenAI } = await import('@langchain/openai');
      const apiKey = provider === 'custom'
        ? (process.env.CUSTOM_API_KEY || 'not-needed')
        : process.env.OPENAI_API_KEY;
      const baseURL = process.env.OPENAI_BASE_URL;
      if (!apiKey && !baseURL) {
        throw new Error('OPENAI_API_KEY environment variable is required (or set OPENAI_BASE_URL for local models)');
      }
      const config = { modelName, maxTokens };
      config.apiKey = apiKey || 'not-needed';
      if (baseURL) {
        config.configuration = { baseURL };
      }
      return new ChatOpenAI(config);
    }
    case 'ollama': {
      const { ChatOpenAI } = await import('@langchain/openai');
      const baseURL = process.env.OLLAMA_BASE_URL || process.env.OPENAI_BASE_URL || 'http://127.0.0.1:11434/v1';
      return new ChatOpenAI({
        modelName,
        maxTokens,
        apiKey: process.env.OLLAMA_API_KEY || 'ollama',
        configuration: { baseURL },
      });
    }
    case 'google': {
      const { ChatGoogleGenerativeAI } = await import('@langchain/google-genai');
      const apiKey = process.env.GOOGLE_API_KEY;
      if (!apiKey) {
        throw new Error('GOOGLE_API_KEY environment variable is required');
      }
      return new ChatGoogleGenerativeAI({
        model: modelName,
        maxOutputTokens: maxTokens,
        apiKey,
      });
    }
    default:
      throw new Error(`Unknown LLM provider: ${provider}`);
  }
}
