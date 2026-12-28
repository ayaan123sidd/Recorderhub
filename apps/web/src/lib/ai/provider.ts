import { getAiConfig } from './config';
import { createGroqProvider } from './groq-provider';
import { AiSummaryError, type AiProvider } from './types';

const PROVIDERS: Record<string, () => AiProvider> = {
  groq: createGroqProvider,
};

export function getAiProvider(): AiProvider {
  const create = PROVIDERS[getAiConfig().provider];
  if (!create) throw new AiSummaryError('PROVIDER_UNKNOWN', 'The configured AI provider is not supported.', 503);
  return create();
}
