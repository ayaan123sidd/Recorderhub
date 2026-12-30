import { recordUse } from './cost-log';
import { AiSummaryError, type AiProvider, type ChatRequest } from './types';

const BASE_URL = 'https://api.groq.com/openai/v1';
/** Long calls need several requests, which have to queue for the per-minute limit. */
const MAX_QUEUE_MS = 5 * 60 * 1000;
const MAX_WAIT_SECONDS = 90;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Calls Groq, waiting and retrying on rate limits and temporary failures. */
async function groqFetch(path: string, buildInit: () => RequestInit, timeoutMs: number): Promise<any> {
  const apiKey = (process.env.GROQ_API_KEY || '').trim();
  if (!apiKey) throw new AiSummaryError('AI_NOT_CONFIGURED', 'GROQ_API_KEY is not set on the server.', 503);

  const startedAt = Date.now();
  for (let attempt = 1; ; attempt++) {
    const init = buildInit();
    let res: Response;
    try {
      res = await fetch(`${BASE_URL}${path}`, {
        ...init,
        headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(timeoutMs),
        cache: 'no-store',
      });
    } catch (err: any) {
      console.error(`[AI] Groq ${path} network error (attempt ${attempt}): ${err?.name || 'Error'}`);
      if (attempt < 3) {
        await sleep(2000 * attempt);
        continue;
      }
      throw new AiSummaryError('AI_UNREACHABLE', 'Could not reach the AI service. Please try again.', 502);
    }

    if (res.ok) return res.json();

    // Log only the status and error code: messages can contain account details or call content.
    const body = await res.json().catch(() => null);
    const code = String(body?.error?.code || body?.error?.type || 'unknown').slice(0, 60);
    console.error(`[AI] Groq ${path} failed: status=${res.status} code=${code} attempt=${attempt}`);

    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after')) || 15;
      if (wait <= MAX_WAIT_SECONDS && Date.now() - startedAt + wait * 1000 < MAX_QUEUE_MS) {
        await sleep((wait + 1) * 1000);
        attempt--; // waiting in the queue is not a failed attempt
        continue;
      }
      const minutes = Math.max(1, Math.ceil(wait / 60));
      throw new AiSummaryError(
        'AI_RATE_LIMIT',
        `The AI usage limit has been reached. Please try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`,
        429,
      );
    }
    // json_validate_failed: the model's reply broke the required format; a new try usually works.
    if ((res.status >= 500 || code === 'json_validate_failed') && attempt < 4) {
      await sleep(2000 * attempt);
      continue;
    }
    if (res.status === 401 || res.status === 403) {
      throw new AiSummaryError('AI_AUTH', 'The AI service rejected the server API key.', 502);
    }
    if (res.status === 413) {
      // Groq also answers 413 for short recordings once the hourly audio allowance is used up, so say both.
      const audioLimit = Number(res.headers.get('x-ratelimit-limit-audio-seconds'));
      if (audioLimit && code === 'rate_limit_exceeded') {
        const limit = Math.round(audioLimit / 60);
        const reset = (res.headers.get('x-ratelimit-reset-audio-seconds') || '').match(/^(?:(\d+)h)?(?:(\d+)m(?!s))?/);
        const minutes = Number(reset?.[1] || 0) * 60 + Number(reset?.[2] || 0) + 1;
        throw new AiSummaryError(
          'AI_AUDIO_LIMIT',
          `The current AI plan transcribes ${limit} minutes of audio per hour. ` +
            (minutes > 1 ? `Please try again in about ${minutes} minutes. ` : '') +
            `Recordings longer than ${limit} minutes need a higher plan.`,
          429,
        );
      }
      throw new AiSummaryError('AI_TOO_LARGE', 'This request is too large for the current AI plan.', 502);
    }
    throw new AiSummaryError('AI_FAILED', `The AI service could not process this request (${res.status}).`, 502);
  }
}

export function createGroqProvider(): AiProvider {
  return {
    name: 'groq',

    async transcribe(audio, model) {
      const data = await groqFetch(
        '/audio/transcriptions',
        () => {
          const form = new FormData();
          form.append('file', new Blob([new Uint8Array(audio.data)], { type: audio.mime }), audio.fileName);
          form.append('model', model);
          form.append('response_format', 'verbose_json');
          form.append('temperature', '0');
          // No language is sent: the model detects Hindi / English / mixed speech itself.
          return { method: 'POST', body: form };
        },
        180_000,
      );
      recordUse({ kind: 'audio', model, audioSeconds: Number(data.duration) || 0 });
      const segments = (Array.isArray(data.segments) ? data.segments : [])
        // Whisper invents text over silence; drop segments it is itself unsure about.
        .filter((s: any) => !(s.no_speech_prob > 0.8 && s.avg_logprob < -0.8))
        .map((s: any) => ({ start: Number(s.start) || 0, end: Number(s.end) || 0, text: String(s.text || '').trim() }))
        .filter((s: any) => s.text);
      return {
        text: segments.map((s: any) => s.text).join(' '),
        language: String(data.language || ''),
        durationSeconds: Number(data.duration) || 0,
        segments,
      };
    },

    async chat(request: ChatRequest, model) {
      const data = await groqFetch(
        '/chat/completions',
        () => ({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            temperature: 0,
            seed: 1, // the same call should get the same answer when it is made again
            max_completion_tokens: request.maxTokens,
            ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: request.effort || 'low' } : {}),
            messages: [
              { role: 'system', content: request.system },
              { role: 'user', content: request.user },
            ],
            ...(request.schema
              ? { response_format: { type: 'json_schema', json_schema: { ...request.schema, strict: true } } }
              : {}),
          }),
        }),
        120_000,
      );
      // Before the checks below: a reply that turns out unusable is billed too
      recordUse({
        kind: 'chat',
        model,
        promptTokens: data.usage?.prompt_tokens || 0,
        cachedTokens: data.usage?.prompt_tokens_details?.cached_tokens || 0,
        completionTokens: data.usage?.completion_tokens || 0,
      });
      const choice = data.choices?.[0];
      if (choice?.finish_reason === 'length' || !choice?.message?.content) {
        throw new AiSummaryError('AI_INCOMPLETE', 'The AI reply was incomplete. Please try again.', 502);
      }
      return {
        text: choice.message.content,
        promptTokens: data.usage?.prompt_tokens || 0,
        completionTokens: data.usage?.completion_tokens || 0,
      };
    },
  };
}
