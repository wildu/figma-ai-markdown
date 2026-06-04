import type { AppConfig } from '../config.js';
import { AnthropicAdapter } from './anthropic.js';
import { OpenAIAdapter } from './openai.js';
import type { LlmAdapter } from './types.js';

export function buildAdapter(cfg: AppConfig['llm']): LlmAdapter {
  if (cfg.provider === 'anthropic') {
    if (!cfg.anthropicKey) {
      throw new Error('ANTHROPIC_API_KEY is required when LLM_PROVIDER=anthropic.');
    }
    return new AnthropicAdapter(cfg.model, cfg.anthropicKey);
  }
  if (!cfg.openaiKey) {
    throw new Error('OPENAI_API_KEY is required when LLM_PROVIDER=openai.');
  }
  return new OpenAIAdapter(cfg.model, cfg.openaiKey);
}

export type { LlmAdapter } from './types.js';
