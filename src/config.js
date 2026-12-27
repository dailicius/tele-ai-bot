const DEFAULT_CONCURRENCY = 2;
const MAX_CONCURRENCY = 10;
export const JOB_TIMEOUT_MS = 15 * 60 * 1000;
const MAX_PENDING_JOBS = 20;

export function parseAllowedUserIds(raw = '') {
  const ids = new Set();
  for (const value of String(raw).split(/[\s,]+/).filter(Boolean)) {
    if (!/^\d+$/.test(value)) {
      throw new Error(`ALLOWED_USER_IDS tidak valid: "${value}" (harus berupa angka ID Telegram)`);
    }
    ids.add(Number(value));
  }
  return ids;
}

export function loadConfig(env = process.env) {
  const token = String(env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token) {
    throw new Error('TELEGRAM_BOT_TOKEN belum diisi. Salin .env.example menjadi .env lalu isi token dari @BotFather.');
  }

  const allowedUserIds = parseAllowedUserIds(env.ALLOWED_USER_IDS || '');
  const rawConcurrency = String(env.MAX_CONCURRENT_JOBS ?? '').trim();
  const concurrency = rawConcurrency === '' ? DEFAULT_CONCURRENCY : Number(rawConcurrency);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > MAX_CONCURRENCY) {
    throw new Error(`MAX_CONCURRENT_JOBS harus bilangan bulat 1-${MAX_CONCURRENCY}.`);
  }

  return {
    token,
    allowedUserIds: allowedUserIds.size > 0 ? allowedUserIds : null,
    concurrency,
    maxPending: MAX_PENDING_JOBS,
    timeoutMs: JOB_TIMEOUT_MS,
  };
}
