import crypto from 'node:crypto';
import { Markup, Telegraf } from 'telegraf';
import { JOB_TIMEOUT_MS } from './config.js';
import {
  CATEGORIES,
  CATEGORIES_BY_ID,
  FEATURES_BY_KEY,
  categoriesForMedia,
  featuresInCategory,
  processMedia as defaultProcessMedia,
} from './features.js';
import {
  MAX_INPUT_BYTES,
  MediaTooLargeError,
  chooseDelivery,
  extractMedia,
  resultFilename,
} from './media.js';
import { QueueFullError, createQueue } from './queue.js';

const PENDING_TTL_MS = 30 * 60 * 1000;
const PROGRESS_UPDATE_MS = 6000;

const HELP_TEXT = `📖 Bantuan

• Pilih fitur lewat /fitur, lalu kirim foto (JPG/PNG) atau video (MP4).
• Bisa juga kirim foto/video dulu, nanti pilih fiturnya lewat tombol.
• Fitur yang dipilih tetap aktif untuk media berikutnya. Ketik /batal untuk menghapus pilihan.

Batasan:
• Ukuran media masuk maksimal 20 MB (batas Bot API Telegram).
• Hasil di atas ±49 MB akan dikirim sebagai tautan.
• Video AI UHD maksimal 2 detik.
• Proses bisa memakan waktu sampai beberapa menit.
• Bot hanya melayani chat pribadi.

Privasi: media diproses lewat layanan pihak ketiga (Meitu) memakai paket zawa-ai dan wink-ai. Jangan kirim media sensitif.`;

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function friendlyError(err, ref = '') {
  let responseText = '';
  try {
    responseText = typeof err?.response === 'string' ? err.response : JSON.stringify(err?.response || '');
  } catch {
    responseText = '';
  }
  const text = `${err?.name || ''} ${err?.message || ''} ${responseText}`;

  let message;
  if (err instanceof MediaTooLargeError || /MediaTooLarge|File is too big|too large|HTTP 413/i.test(text)) {
    message = 'Ukuran media terlalu besar untuk diproses (maksimal 20 MB).';
  } else if (err instanceof QueueFullError || /QueueFull|Antrean penuh/i.test(text)) {
    message = 'Server sedang sibuk (antrean penuh). Coba lagi beberapa menit lagi ya.';
  } else if (/不超过\s*\d+s|只能导入不超过/.test(text)) {
    message = 'Durasi video melebihi batas fitur ini (AI UHD maksimal 2 detik).';
  } else if (/1999|使用人数较多|throttl/i.test(text)) {
    message = 'Server AI sedang sibuk. Coba lagi beberapa saat lagi ya.';
  } else if (/timeout/i.test(text)) {
    message = 'Waktu proses habis. Coba lagi atau gunakan media yang lebih kecil.';
  } else if (/UNSUPORT_FORMAT|unsupported|tidak didukung/i.test(text)) {
    message = 'Format media tidak didukung oleh fitur ini.';
  } else {
    message = 'Terjadi kesalahan saat memproses media. Coba lagi beberapa saat lagi ya.';
  }

  return `❌ ${message}${ref ? `\n\nKode: ${ref}` : ''}`;
}

function mediaWord(media) {
  return media === 'video' ? 'video' : 'foto';
}

function featureButtonText(feature) {
  return `${feature.emoji} ${feature.label}`;
}

function providerOf(feature) {
  return CATEGORIES_BY_ID.get(feature.category)?.provider || 'AI';
}

function categoryButton(category) {
  return Markup.button.callback(category.label, `cat:${category.id}`);
}

function categoriesKeyboard(media = null) {
  const categories = media ? categoriesForMedia(media) : CATEGORIES;
  return Markup.inlineKeyboard(categories.map((category) => [categoryButton(category)]));
}

function featureListKeyboard(categoryId) {
  const rows = featuresInCategory(categoryId).map((feature) => [
    Markup.button.callback(featureButtonText(feature), `pick:${feature.key}`),
  ]);
  rows.push([Markup.button.callback('⬅️ Kembali', 'menu')]);
  return Markup.inlineKeyboard(rows);
}

function selectionKeyboard() {
  return Markup.inlineKeyboard([[Markup.button.callback('📂 Ganti fitur', 'menu')]]);
}

function welcomeText(name) {
  const safeName = String(name || '').trim() || 'kak';
  return `Halo, ${safeName}! 👋
Saya bot AI untuk memperbaiki dan meningkatkan kualitas foto & video.

Cara pakai:
1. Pilih fitur di menu bawah, lalu kirim foto/video.
   Atau kirim foto/video dulu, nanti pilih fiturnya.
2. Tunggu proses selesai, hasil dikirim otomatis ke chat ini.

Pilih kategori fitur:`;
}

function featureListText(category, hasPending) {
  const hint = hasPending
    ? 'Pilih fitur untuk media yang baru kamu kirim:'
    : 'Pilih fitur yang ingin dipakai:';
  return `${category.title}\n${category.description}\n\n${hint}`;
}

function selectionText(feature) {
  return `✅ Fitur dipilih: ${featureButtonText(feature)}

${feature.desc}

📤 Sekarang kirim ${mediaWord(feature.media)} untuk diproses.
Ketik /batal untuk membatalkan pilihan.`;
}

function durationLimitText(feature) {
  return `⚠️ ${featureButtonText(feature)} hanya untuk video maksimal ${feature.maxDurationSec} detik. Pilih fitur lain lewat /fitur atau kirim video yang lebih pendek.`;
}

export function createBot({
  token,
  allowedUserIds = null,
  concurrency = 2,
  maxPending = 20,
  timeoutMs = JOB_TIMEOUT_MS,
  processMedia = defaultProcessMedia,
  logger = console,
} = {}) {
  if (!token) throw new Error('Token bot diperlukan');

  const bot = new Telegraf(token);
  const queue = createQueue({ concurrency, maxPending });
  const selected = new Map();
  const pending = new Map();
  const busy = new Set();

  function freshPending(userId) {
    const entry = pending.get(userId);
    if (!entry) return null;
    if (Date.now() - entry.at > PENDING_TTL_MS) {
      pending.delete(userId);
      return null;
    }
    return entry;
  }

  function takePending(userId) {
    const entry = freshPending(userId);
    pending.delete(userId);
    return entry?.media || null;
  }

  async function answer(ctx, text) {
    try {
      await ctx.answerCbQuery(text);
    } catch {
      // Callback query bisa sudah kedaluwarsa; abaikan.
    }
  }

  async function editOrReply(ctx, text, extra) {
    try {
      await ctx.editMessageText(text, extra);
    } catch (err) {
      if (/message is not modified/i.test(String(err?.description || err?.message))) return;
      await ctx.reply(text, extra);
    }
  }

  async function setStatus(ctx, chatId, statusId, text) {
    if (statusId == null) {
      try {
        const sent = await ctx.telegram.sendMessage(chatId, text);
        if (sent && sent.message_id != null) return sent.message_id;
      } catch (err) {
        logger.warn(`Gagal mengirim status: ${err.message}`);
      }
      return null;
    }
    try {
      await ctx.telegram.editMessageText(chatId, statusId, undefined, text);
    } catch (err) {
      if (!/message is not modified/i.test(String(err?.description || err?.message))) {
        logger.warn(`Gagal memperbarui status: ${err.message}`);
      }
    }
    return statusId;
  }

  async function deleteStatus(ctx, chatId, statusId) {
    if (statusId == null) return;
    try {
      await ctx.telegram.deleteMessage(chatId, statusId);
    } catch {
      // Pesan status mungkin sudah dihapus pengguna.
    }
  }

  async function sendResult(ctx, chatId, feature, result) {
    const caption = `✅ ${feature.emoji} ${feature.label} selesai • ${providerOf(feature)}`;

    if (result.tooLarge) {
      await ctx.telegram.sendMessage(
        chatId,
        `✅ ${feature.emoji} ${feature.label} selesai, tapi ukuran hasil (${formatBytes(result.size)}) melebihi batas kirim bot.\n\n🔗 Unduh hasil: ${result.url}`,
      );
      return;
    }

    const kind = chooseDelivery(result.mime, result.size);
    const filename = resultFilename(feature, result.mime);
    const file = { source: result.buffer, filename };
    const extra = { caption };

    try {
      if (kind === 'photo') await ctx.telegram.sendPhoto(chatId, file, extra);
      else if (kind === 'video') await ctx.telegram.sendVideo(chatId, file, { ...extra, supports_streaming: true });
      else await ctx.telegram.sendDocument(chatId, file, extra);
      return;
    } catch (err) {
      logger.warn(`Gagal mengirim hasil ${label} sebagai ${kind}: ${err.message}`);
    }

    if (kind !== 'document') {
      try {
        await ctx.telegram.sendDocument(chatId, file, extra);
        return;
      } catch (err) {
        logger.warn(`Gagal mengirim hasil ${label} sebagai dokumen: ${err.message}`);
      }
    }

    await ctx.telegram.sendMessage(
      chatId,
      `✅ ${label} selesai, tapi hasil gagal dikirim sebagai media.\n\n🔗 Unduh hasil: ${result.url}`,
    );
  }

  async function runJob(ctx, feature, media, statusMessageId = null) {
    const chatId = ctx.chat.id;
    const userId = ctx.from.id;
    const label = featureButtonText(feature);
    let statusId = statusMessageId;
    let timer = null;

    busy.add(userId);
    try {
      const { active, pending: waiting } = queue.stats();
      const willWait = waiting > 0 || active >= concurrency;
      statusId = await setStatus(
        ctx,
        chatId,
        statusId,
        willWait ? `🕒 ${label} masuk antrean...` : `⏳ Menyiapkan ${label}...`,
      );

      await queue.run(async () => {
        const startedAt = Date.now();
        statusId = await setStatus(ctx, chatId, statusId, `⏳ Memproses ${label}...`);
        timer = setInterval(() => {
          const seconds = Math.round((Date.now() - startedAt) / 1000);
          void setStatus(ctx, chatId, statusId, `⏳ Memproses ${label}... (${seconds} dtk)`);
        }, PROGRESS_UPDATE_MS);
        timer.unref?.();

        const result = await processMedia({ feature, media, telegram: ctx.telegram, timeoutMs });
        clearInterval(timer);
        timer = null;

        await deleteStatus(ctx, chatId, statusId);
        statusId = null;
        await sendResult(ctx, chatId, feature, result);
      });
    } catch (err) {
      if (timer) clearInterval(timer);
      const ref = crypto.randomBytes(3).toString('hex');
      logger.error(`[${feature.key}] gagal (ref ${ref}):`, err);
      await setStatus(ctx, chatId, statusId, friendlyError(err, ref));
    } finally {
      if (timer) clearInterval(timer);
      busy.delete(userId);
    }
  }

  // Hanya chat pribadi.
  bot.use(async (ctx, next) => {
    if (ctx.chat && ctx.chat.type !== 'private') {
      if (ctx.callbackQuery) {
        await answer(ctx, 'Gunakan bot ini di chat pribadi.');
        return;
      }
      if (ctx.message?.text?.startsWith('/')) {
        await ctx.reply('Silakan gunakan bot ini di chat pribadi ya.').catch(() => {});
      }
      return;
    }
    if (allowedUserIds && !allowedUserIds.has(ctx.from?.id)) {
      if (ctx.callbackQuery) {
        await answer(ctx, 'Akses ditolak.');
        return;
      }
      if (ctx.message) {
        await ctx.reply('⛔ Maaf, bot ini bersifat privat.').catch(() => {});
      }
      return;
    }
    return next();
  });

  bot.start(async (ctx) => {
    await ctx.reply(welcomeText(ctx.from?.first_name), categoriesKeyboard());
  });

  bot.command('fitur', async (ctx) => {
    await ctx.reply('Pilih kategori fitur:', categoriesKeyboard());
  });

  bot.command('menu', async (ctx) => {
    await ctx.reply('Pilih kategori fitur:', categoriesKeyboard());
  });

  bot.command('bantuan', async (ctx) => {
    await ctx.reply(HELP_TEXT);
  });

  bot.command('batal', async (ctx) => {
    selected.delete(ctx.from.id);
    pending.delete(ctx.from.id);
    await ctx.reply('❌ Pilihan fitur dibatalkan. Ketik /fitur untuk memilih lagi.');
  });

  bot.action('menu', async (ctx) => {
    await answer(ctx);
    await editOrReply(ctx, 'Pilih kategori fitur:', categoriesKeyboard());
  });

  bot.action(/^cat:(.+)$/, async (ctx) => {
    await answer(ctx);
    const category = CATEGORIES_BY_ID.get(ctx.match[1]);
    if (!category) {
      await editOrReply(ctx, 'Kategori tidak ditemukan. Ketik /fitur untuk membuka menu.', categoriesKeyboard());
      return;
    }
    const entry = freshPending(ctx.from.id);
    const hasPending = Boolean(entry && entry.media.media === category.media);
    await editOrReply(ctx, featureListText(category, hasPending), featureListKeyboard(category.id));
  });

  bot.action(/^pick:(.+)$/, async (ctx) => {
    const feature = FEATURES_BY_KEY.get(ctx.match[1]);
    if (!feature) {
      await answer(ctx, 'Fitur tidak ditemukan.');
      return;
    }

    const userId = ctx.from.id;
    const pendingMedia = takePending(userId);
    selected.set(userId, feature.key);

    if (pendingMedia && pendingMedia.media === feature.media) {
      if (busy.has(userId)) {
        await answer(ctx, 'Masih ada proses berjalan.');
        await ctx.reply('⏳ Masih ada proses yang berjalan. Tunggu sampai selesai ya.');
        return;
      }
      if (feature.maxDurationSec && pendingMedia.duration > feature.maxDurationSec) {
        await answer(ctx, 'Durasi video terlalu panjang.');
        await ctx.reply(durationLimitText(feature));
        return;
      }
      await answer(ctx, `${featureButtonText(feature)} dipilih`);
      if (busy.has(userId)) {
        await ctx.reply('⏳ Masih ada proses yang berjalan. Tunggu sampai selesai ya.');
        return;
      }
      // Jangan ditunggu di handler: proses AI bisa berjalan beberapa menit dan tidak boleh memblokir polling.
      void runJob(ctx, feature, pendingMedia, ctx.callbackQuery?.message?.message_id ?? null);
      return;
    }

    await answer(ctx, 'Fitur dipilih');
    await editOrReply(ctx, selectionText(feature), selectionKeyboard());
  });

  bot.on('message', async (ctx) => {
    const message = ctx.message;
    const media = extractMedia(message);

    if (!media) {
      if (
        message.document ||
        message.animation ||
        message.voice ||
        message.audio ||
        message.sticker ||
        message.video_note
      ) {
        await ctx.reply('Bot ini hanya memproses foto (JPG/PNG) dan video (MP4).');
      } else if (typeof message.text === 'string') {
        const active = FEATURES_BY_KEY.get(selected.get(ctx.from.id));
        await ctx.reply(
          active
            ? `Fitur aktif: ${featureButtonText(active)}.\nKirim ${mediaWord(active.media)} untuk diproses, atau ketik /fitur untuk ganti fitur.`
            : 'Kirim foto atau video untuk mulai, atau pilih fitur lewat /fitur.',
        );
      } else {
        await ctx.reply('Kirim foto atau video untuk mulai.');
      }
      return;
    }

    if (media.error) {
      await ctx.reply(media.error);
      return;
    }

    if (media.fileSize > MAX_INPUT_BYTES) {
      await ctx.reply('❌ Ukuran media melebihi batas 20 MB (batas unduh Bot API Telegram). Coba kompres atau potong dulu ya.');
      return;
    }

    const userId = ctx.from.id;
    if (busy.has(userId)) {
      await ctx.reply('⏳ Masih ada proses yang berjalan. Tunggu sampai selesai ya.');
      return;
    }

    const active = FEATURES_BY_KEY.get(selected.get(userId));
    if (active && active.media === media.media) {
      pending.delete(userId);
      if (active.maxDurationSec && media.duration > active.maxDurationSec) {
        await ctx.reply(durationLimitText(active));
        return;
      }
      // Jangan ditunggu di handler: proses AI bisa berjalan beberapa menit dan tidak boleh memblokir polling.
      void runJob(ctx, active, media);
      return;
    }

    selected.delete(userId);
    pending.set(userId, { media, at: Date.now() });
    const categories = categoriesForMedia(media.media);
    const prefix = active
      ? `Fitur ${featureButtonText(active)} hanya untuk ${mediaWord(active.media)}.\n\n`
      : '';

    if (categories.length === 1) {
      const [category] = categories;
      await ctx.reply(`${prefix}${featureListText(category, true)}`, featureListKeyboard(category.id));
      return;
    }

    await ctx.reply(
      `${prefix}Pilih kategori fitur untuk ${mediaWord(media.media)} ini:`,
      categoriesKeyboard(media.media),
    );
  });

  bot.catch(async (err, ctx) => {
    logger.error(`Error pada update ${ctx.updateType}:`, err);
    if (ctx.callbackQuery) await answer(ctx, 'Terjadi kesalahan.');
  });

  return bot;
}
