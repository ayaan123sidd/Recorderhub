// Groq's prices in US dollars. Groq has no API that returns the bill, so the cost is the usage Groq reports for each
// request times these prices. They are read from Groq's own models page, so a price change is picked up by itself.
const PRICE_PAGE = 'https://console.groq.com/docs/models.md';
const REFRESH_MS = 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 8000;

/** Shorter audio is billed as this long (console.groq.com/docs/speech-to-text). */
export const MIN_BILLED_AUDIO_SECONDS = 10;

/** These models bill repeated (cached) input at half price (console.groq.com/docs/prompt-caching). */
const CACHED_INPUT_SHARE = 0.5;
const CACHING_MODELS = new Set(['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'openai/gpt-oss-safeguard-20b']);

export type Price = { perHour: number } | { input: number; output: number };
export type PriceList = Record<string, Price>;

/** Used only until Groq's page has been read, and for models it does not list. Checked on 30 December 2026. */
const FALLBACK: PriceList = {
  'whisper-large-v3': { perHour: 0.111 },
  'whisper-large-v3-turbo': { perHour: 0.04 },
  'openai/gpt-oss-120b': { input: 0.33, output: 0.71 },
  'openai/gpt-oss-20b': { input: 0.17, output: 0.36 },
  'qwen/qwen3.8-27b': { input: 0.8, output: 4 },
};

/** Reads the prices from the table on Groq's models page. Rows without a usable price are left out. */
export function parsePrices(markdown: string): PriceList {
  const prices: PriceList = {};
  const usable = (...values: number[]) => values.every((v) => Number.isFinite(v) && v > 0 && v < 1000);
  for (const row of markdown.split('\n')) {
    const model = row.startsWith('|') && row.match(/\]\(\/docs\/model\/([^)\s]+)\)/)?.[1];
    if (!model) continue;
    const tokens = row.match(/\$([\d.]+)\s*input\s*\$([\d.]+)\s*output/i);
    const hour = row.match(/\$([\d.]+)\s*per hour/i);
    if (tokens && usable(+tokens[1], +tokens[2])) prices[model] = { input: +tokens[1], output: +tokens[2] };
    else if (hour && usable(+hour[1])) prices[model] = { perHour: +hour[1] };
  }
  return prices;
}

export interface CurrentPrices {
  prices: PriceList;
  /** When Groq's page was last read, or null when it has not been yet. */
  checkedAt: Date | null;
  /** False when the last attempt to read the page failed. */
  upToDate: boolean;
}

let current: CurrentPrices = { prices: FALLBACK, checkedAt: null, upToDate: false };
let nextCheck = 0;
let checking: Promise<void> | null = null;

async function readPricePage() {
  try {
    const res = await fetch(PRICE_PAGE, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const found = parsePrices(await res.text());
    if (Object.keys(found).length === 0) throw new Error('no prices found');
    current = { prices: { ...FALLBACK, ...found }, checkedAt: new Date(), upToDate: true };
    nextCheck = Date.now() + REFRESH_MS;
  } catch (err: any) {
    console.error(`[AI] Could not read Groq's prices: ${err?.message || 'Error'}`);
    current = { ...current, upToDate: false }; // keep the last known prices
    nextCheck = Date.now() + RETRY_MS;
  }
}

/** Groq's prices, at most an hour old while the page can be reached. Never throws. */
export async function getPrices(): Promise<CurrentPrices> {
  if (Date.now() >= nextCheck) {
    checking ??= readPricePage().finally(() => {
      checking = null;
    });
    await checking;
  }
  return current;
}

export interface BilledUse {
  model: string;
  billedAudioSeconds: number;
  promptTokens: number;
  /** The part of promptTokens that was cached. */
  cachedTokens: number;
  completionTokens: number;
}

/** Cost in US dollars, or null when the model has no price. */
export function costOf(use: BilledUse, prices: PriceList): number | null {
  const price = prices[use.model];
  if (!price) return null;
  if ('perHour' in price) return (use.billedAudioSeconds / 3600) * price.perHour;
  const cached = CACHING_MODELS.has(use.model) ? Math.min(use.cachedTokens, use.promptTokens) : 0;
  const input = use.promptTokens - cached + cached * CACHED_INPUT_SHARE;
  return (input * price.input + use.completionTokens * price.output) / 1_000_000;
}
