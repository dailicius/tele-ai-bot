import { PosterClient, cutout, enhance, removeText } from 'zawa-ai';
import { WinkHD } from 'wink-ai';
import { JOB_TIMEOUT_MS } from './config.js';
import { MAX_OUTPUT_BYTES, detectMime, downloadTelegramFile } from './media.js';

const POLL_MS = 5000;
const RESULT_FETCH_TIMEOUT_MS = 180_000;

export const CATEGORIES = [
  {
    id: 'zawa',
    label: '🎨 Zawa • Foto',
    title: '🎨 Zawa — Foto',
    provider: 'Zawa',
    media: 'photo',
    description: 'Enhancer, hapus background, teks, dan watermark.',
  },
  {
    id: 'wink-photo',
    label: '🖼️ Wink • Foto',
    title: '🖼️ Wink — Foto',
    provider: 'Wink',
    media: 'photo',
    description: 'Restorasi, perbesar resolusi, warna, dan noise.',
  },
  {
    id: 'wink-video',
    label: '🎬 Wink • Video',
    title: '🎬 Wink — Video',
    provider: 'Wink',
    media: 'video',
    description: 'HD, AI UHD, perbesar resolusi, dan perbaikan video.',
  },
];

// Menambah fitur cukup tambah satu objek di sini; menu dan validasi mengikuti otomatis.
export const FEATURES = [
  // Zawa (foto)
  {
    key: 'zawa-hd',
    category: 'zawa',
    media: 'photo',
    emoji: '✨',
    label: 'Zawa HD',
    desc: 'Perjelas foto hingga 2× dengan mode HD.',
    engine: { provider: 'zawa', op: 'enhance', gear: 'hd' },
  },
  {
    key: 'zawa-ultra',
    category: 'zawa',
    media: 'photo',
    emoji: '💎',
    label: 'Zawa Ultra HD',
    desc: 'Tingkatkan ketajaman dan detail foto dengan mode Ultra HD.',
    engine: { provider: 'zawa', op: 'enhance', gear: 'ultra' },
  },
  {
    key: 'zawa-portrait',
    category: 'zawa',
    media: 'photo',
    emoji: '🧑',
    label: 'Zawa Portrait',
    desc: 'Perbaiki dan perhalus foto portrait.',
    engine: { provider: 'zawa', op: 'enhance', gear: 'portrait' },
  },
  {
    key: 'zawa-uhd',
    category: 'zawa',
    media: 'photo',
    emoji: '🚀',
    label: 'Zawa UHD AI',
    desc: 'Upscale foto sekitar 2× dengan AI UHD.',
    engine: { provider: 'zawa', op: 'enhance', gear: 'uhd' },
  },
  {
    key: 'zawa-cutout',
    category: 'zawa',
    media: 'photo',
    emoji: '✂️',
    label: 'Hapus Background',
    desc: 'Potong objek utama dan hapus latar belakang (hasil PNG transparan).',
    engine: { provider: 'zawa', op: 'cutout' },
  },
  {
    key: 'zawa-remove-text',
    category: 'zawa',
    media: 'photo',
    emoji: '🔤',
    label: 'Hapus Teks',
    desc: 'Hapus teks atau tulisan yang menempel di foto secara otomatis.',
    engine: { provider: 'zawa', op: 'removeText', target: 'text' },
  },
  {
    key: 'zawa-remove-watermark',
    category: 'zawa',
    media: 'photo',
    emoji: '🧹',
    label: 'Hapus Watermark',
    desc: 'Hapus watermark dari foto secara otomatis.',
    engine: { provider: 'zawa', op: 'removeText', target: 'watermark' },
  },

  // Wink (foto)
  {
    key: 'wink-old-photo',
    category: 'wink-photo',
    media: 'photo',
    emoji: '🕰️',
    label: 'Restorasi Foto Lama',
    desc: 'Perbaiki foto lama yang rusak, pudar, atau baret (proses bisa lama).',
    engine: { provider: 'wink', options: { feature: 'old-photo-restore' } },
  },
  {
    key: 'wink-blur',
    category: 'wink-photo',
    media: 'photo',
    emoji: '🌫️',
    label: 'Perbaiki Foto Buram',
    desc: 'Pulihkan foto yang sangat buram atau blur.',
    engine: { provider: 'wink', options: { feature: 'high-blur-restore' } },
  },
  {
    key: 'wink-anime',
    category: 'wink-photo',
    media: 'photo',
    emoji: '🎌',
    label: 'Perbaiki Anime',
    desc: 'Tingkatkan kualitas gambar anime atau ilustrasi (hasil PNG).',
    engine: { provider: 'wink', options: { feature: 'anime-repair' } },
  },
  {
    key: 'wink-product',
    category: 'wink-photo',
    media: 'photo',
    emoji: '🛍️',
    label: 'Foto Produk',
    desc: 'Perjelas dan tingkatkan kualitas foto produk.',
    engine: { provider: 'wink', options: { feature: 'product-repair' } },
  },
  {
    key: 'wink-text-chart',
    category: 'wink-photo',
    media: 'photo',
    emoji: '📊',
    label: 'Teks & Grafik',
    desc: 'Perjelas teks, dokumen, dan grafik di dalam foto.',
    engine: { provider: 'wink', options: { feature: 'text-chart-repair' } },
  },
  {
    key: 'wink-super-1080',
    category: 'wink-photo',
    media: 'photo',
    emoji: '🔍',
    label: 'Super Res 1080p',
    desc: 'Perbesar foto hingga sisi terpanjang 1080p.',
    engine: { provider: 'wink', options: { feature: 'super-res', gear: '1080p' } },
  },
  {
    key: 'wink-super-2k',
    category: 'wink-photo',
    media: 'photo',
    emoji: '🔎',
    label: 'Super Res 2K',
    desc: 'Perbesar foto hingga sisi terpanjang 2K.',
    engine: { provider: 'wink', options: { feature: 'super-res', gear: '2k' } },
  },
  {
    key: 'wink-super-4k',
    category: 'wink-photo',
    media: 'photo',
    emoji: '🖼️',
    label: 'Super Res 4K',
    desc: 'Perbesar foto hingga sisi terpanjang 4K (proses lebih lama).',
    engine: { provider: 'wink', options: { feature: 'super-res', gear: '4k' } },
  },
  {
    key: 'wink-color',
    category: 'wink-photo',
    media: 'photo',
    emoji: '🌈',
    label: 'Color Boost',
    desc: 'Perkuat warna dan kontras foto.',
    engine: { provider: 'wink', options: { feature: 'color-enhance' } },
  },
  {
    key: 'wink-night',
    category: 'wink-photo',
    media: 'photo',
    emoji: '🌙',
    label: 'Night Enhance',
    desc: 'Cerah dan perjelas foto yang diambil di malam hari.',
    engine: { provider: 'wink', options: { feature: 'night-enhance' } },
  },
  {
    key: 'wink-denoise',
    category: 'wink-photo',
    media: 'photo',
    emoji: '🧼',
    label: 'Denoise',
    desc: 'Kurangi noise atau bercak pada foto.',
    engine: { provider: 'wink', options: { feature: 'denoise' } },
  },

  // Wink (video)
  {
    key: 'wink-video-hd',
    category: 'wink-video',
    media: 'video',
    emoji: '🎬',
    label: 'Video HD',
    desc: 'Tingkatkan kualitas video ke HD.',
    engine: { provider: 'wink', options: { scenario: 'ai_repair', video: true, level: 1 } },
  },
  {
    key: 'wink-video-super-hd',
    category: 'wink-video',
    media: 'video',
    emoji: '🎥',
    label: 'Video Super HD',
    desc: 'Tingkatkan kualitas video ke Super HD.',
    engine: { provider: 'wink', options: { scenario: 'ai_repair', video: true, level: 2 } },
  },
  {
    key: 'wink-video-uhd',
    category: 'wink-video',
    media: 'video',
    emoji: '🚀',
    label: 'Video AI UHD',
    desc: 'Upscale video sekitar 3× dengan AI UHD. Maksimal 2 detik.',
    maxDurationSec: 2,
    engine: { provider: 'wink', options: { scenario: 'ai_repair', video: true, level: 4 } },
  },
  {
    key: 'wink-video-super-res',
    category: 'wink-video',
    media: 'video',
    emoji: '🔍',
    label: 'Video Super Res 1080p',
    desc: 'Perbesar resolusi video ke 1080p.',
    engine: { provider: 'wink', options: { feature: 'super-res-video' } },
  },
  {
    key: 'wink-video-frames',
    category: 'wink-video',
    media: 'video',
    emoji: '🎞️',
    label: 'Frame Interpolation',
    desc: 'Tambah frame (misalnya 30 → 60 fps) agar gerakan lebih halus.',
    engine: { provider: 'wink', options: { feature: 'frame-interpolation' } },
  },
  {
    key: 'wink-video-color',
    category: 'wink-video',
    media: 'video',
    emoji: '🌈',
    label: 'Color Boost Video',
    desc: 'Perkuat warna dan kontras video.',
    engine: { provider: 'wink', options: { feature: 'color-enhance-video' } },
  },
  {
    key: 'wink-video-anime',
    category: 'wink-video',
    media: 'video',
    emoji: '🎌',
    label: 'Perbaiki Anime Video',
    desc: 'Tingkatkan kualitas video anime atau ilustrasi.',
    engine: { provider: 'wink', options: { feature: 'anime-repair-video' } },
  },
  {
    key: 'wink-video-product',
    category: 'wink-video',
    media: 'video',
    emoji: '🛍️',
    label: 'Video Produk',
    desc: 'Perjelas video produk untuk katalog atau iklan.',
    engine: { provider: 'wink', options: { feature: 'product-repair-video' } },
  },
];

export const CATEGORIES_BY_ID = new Map(CATEGORIES.map((category) => [category.id, category]));
export const FEATURES_BY_KEY = new Map(FEATURES.map((feature) => [feature.key, feature]));

export function categoriesForMedia(media) {
  return CATEGORIES.filter((category) => category.media === media);
}

export function featuresInCategory(categoryId) {
  return FEATURES.filter((feature) => feature.category === categoryId);
}

async function callZawa(engine, input, timeoutMs) {
  const client = new PosterClient({ timeout: 30_000 });
  if (engine.op === 'enhance') {
    const result = await enhance(client, input.buffer, { gear: engine.gear, pollMs: POLL_MS, timeoutMs });
    return result.url;
  }
  if (engine.op === 'cutout') {
    const result = await cutout(client, input.buffer);
    return result.url;
  }
  if (engine.op === 'removeText') {
    const result = await removeText(client, input.buffer, {
      target: engine.target,
      pollMs: POLL_MS,
      timeoutMs,
    });
    return result.url;
  }
  throw new Error(`Operasi zawa tidak dikenal: ${engine.op}`);
}

async function callWink(engine, input, timeoutMs) {
  const hd = new WinkHD();
  const result = await hd.render(
    { buffer: input.buffer, filename: input.filename, mime: input.mime },
    { ...engine.options, pollMs: POLL_MS, timeoutMs },
  );
  return result?.result?.media_data;
}

export async function callFeature(feature, input, { timeoutMs = JOB_TIMEOUT_MS } = {}) {
  const { engine } = feature;
  if (engine.provider === 'zawa') return callZawa(engine, input, timeoutMs);
  if (engine.provider === 'wink') return callWink(engine, input, timeoutMs);
  throw new Error(`Provider tidak dikenal: ${engine.provider}`);
}

async function fetchResult(url, { fetchImpl = fetch } = {}) {
  let response;
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(RESULT_FETCH_TIMEOUT_MS) });
  } catch {
    throw new Error('Gagal mengunduh hasil dari server AI');
  }
  if (!response.ok) {
    throw new Error(`Gagal mengunduh hasil AI (HTTP ${response.status})`);
  }

  const headerType = response.headers.get('content-type') || '';
  const declaredSize = Number(response.headers.get('content-length') || 0);
  if (declaredSize > MAX_OUTPUT_BYTES) {
    try {
      await response.body?.cancel();
    } catch {
      // body might already be consumed or unavailable
    }
    return { url, tooLarge: true, size: declaredSize, mime: detectMime(null, headerType) };
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length === 0) throw new Error('Hasil AI kosong');
  const mime = detectMime(buffer, headerType);
  if (buffer.length > MAX_OUTPUT_BYTES) {
    return { url, tooLarge: true, size: buffer.length, mime };
  }
  return { url, buffer, size: buffer.length, mime };
}

export async function runFeature(
  feature,
  input,
  { timeoutMs = JOB_TIMEOUT_MS, fetchImpl = fetch, call = callFeature } = {},
) {
  const url = await call(feature, input, { timeoutMs });
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    throw new Error(`Hasil ${feature.key} tidak berisi URL yang valid`);
  }
  return fetchResult(url, { fetchImpl });
}

export async function processMedia({ feature, media, telegram, timeoutMs = JOB_TIMEOUT_MS }) {
  const buffer = await downloadTelegramFile(telegram, media.fileId);
  return runFeature(
    feature,
    { buffer, filename: media.filename, mime: media.mime },
    { timeoutMs },
  );
}
