import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Telegram } from 'telegraf';
import { createBot, formatBytes, friendlyError } from '../src/bot.js';
import { MediaTooLargeError } from '../src/media.js';
import { QueueFullError } from '../src/queue.js';

const BOT_INFO = {
  id: 999,
  is_bot: true,
  first_name: 'TestBot',
  username: 'test_bot',
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
};
const USER = { id: 42, is_bot: false, first_name: 'Budi' };
const CHAT = { id: 42, type: 'private', first_name: 'Budi' };
const LOGGER = { log() {}, warn() {}, error() {} };
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x01]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.from('xx')]);

let calls;
let nextMessageId;
let originalCallApi;

beforeEach(() => {
  calls = [];
  nextMessageId = 1000;
  originalCallApi = Telegram.prototype.callApi;
  Telegram.prototype.callApi = async function fakeCallApi(method, payload) {
    calls.push({ method, payload });
    if (['sendMessage', 'sendPhoto', 'sendVideo', 'sendDocument'].includes(method)) {
      return {
        message_id: ++nextMessageId,
        date: 0,
        chat: { id: Number(payload.chat_id), type: 'private' },
        ...(method === 'sendMessage' ? { text: payload.text } : {}),
      };
    }
    if (method === 'editMessageText') {
      return {
        message_id: payload.message_id,
        date: 0,
        chat: { id: Number(payload.chat_id), type: 'private' },
        text: payload.text,
      };
    }
    if (method === 'deleteMessage' || method === 'answerCallbackQuery') return true;
    if (method === 'getMe') return BOT_INFO;
    throw new Error(`Unexpected Telegram API call: ${method}`);
  };
});

afterEach(() => {
  Telegram.prototype.callApi = originalCallApi;
});

function callsOf(method) {
  return calls.filter((call) => call.method === method);
}

function lastOf(method) {
  return callsOf(method).at(-1);
}

async function waitFor(predicate, label = 'kondisi') {
  for (let i = 0; i < 200; i++) {
    await new Promise((resolve) => setImmediate(resolve));
    if (predicate()) return;
  }
  assert.fail(`waitFor timeout: ${label}`);
}

function messageUpdate({ id = 1, from = USER, chat = CHAT, ...message } = {}) {
  return {
    update_id: id,
    message: { message_id: id, date: 1_700_000_000, chat, from, ...message },
  };
}

function commandUpdate(command, metadata = {}) {
  return messageUpdate({
    ...metadata,
    text: command,
    entities: [{ offset: 0, length: command.length, type: 'bot_command' }],
  });
}

function callbackUpdate(data, { id = 1, from = USER, chat = CHAT, messageId = 500 } = {}) {
  return {
    update_id: id,
    callback_query: {
      id: `cb-${id}`,
      from,
      chat_instance: 'test-instance',
      data,
      message: { message_id: messageId, date: 1_700_000_000, chat, from: BOT_INFO, text: 'menu' },
    },
  };
}

function photoUpdate({ id = 1, fileId = 'photo-big', fileSize = 1000, ...metadata } = {}) {
  return messageUpdate({
    id,
    ...metadata,
    photo: [
      { file_id: 'photo-small', file_unique_id: 's', width: 90, height: 90, file_size: 100 },
      { file_id: fileId, file_unique_id: 'b', width: 720, height: 720, file_size: fileSize },
    ],
  });
}

function videoUpdate({ id = 1, fileId = 'video-1', duration = 2, ...metadata } = {}) {
  return messageUpdate({
    id,
    ...metadata,
    video: {
      file_id: fileId,
      file_unique_id: 'v',
      width: 480,
      height: 480,
      duration,
      file_size: 500_000,
      mime_type: 'video/mp4',
    },
  });
}

function makeResult(feature, { mime = 'image/jpeg', buffer = JPEG } = {}) {
  return {
    url: `https://example.test/${feature.key}`,
    buffer,
    mime,
    size: buffer.length,
    tooLarge: false,
  };
}

function createTestBot({ processMedia, allowedUserIds = null, concurrency = 2, maxPending = 20 } = {}) {
  const bot = createBot({
    token: '123456:TEST-TOKEN',
    allowedUserIds,
    concurrency,
    maxPending,
    timeoutMs: 1234,
    processMedia: processMedia || (async ({ feature }) => makeResult(feature)),
    logger: LOGGER,
  });
  bot.botInfo = BOT_INFO;
  return bot;
}

test('/start menampilkan sambutan dan tiga kategori', async () => {
  const bot = createTestBot();
  await bot.handleUpdate(commandUpdate('/start'));

  const reply = lastOf('sendMessage').payload;
  assert.match(reply.text, /Halo, Budi/);
  assert.deepEqual(
    reply.reply_markup.inline_keyboard.map((row) => row[0].callback_data),
    ['cat:zawa', 'cat:wink-photo', 'cat:wink-video'],
  );
});

test('whitelist memblokir user asing dan grup diabaikan', async () => {
  const bot = createTestBot({ allowedUserIds: new Set([1]) });

  await bot.handleUpdate(commandUpdate('/start'));
  assert.match(lastOf('sendMessage').payload.text, /bersifat privat/);
  assert.equal(lastOf('sendMessage').payload.reply_markup, undefined);

  calls = [];
  const allowedUser = { ...USER, id: 1 };
  const groupChat = { id: -100123, type: 'group', title: 'Grup' };
  await bot.handleUpdate(commandUpdate('/start', { from: allowedUser, chat: groupChat }));
  assert.match(lastOf('sendMessage').payload.text, /chat pribadi/);
  assert.equal(lastOf('sendMessage').payload.reply_markup, undefined);

  calls = [];
  await bot.handleUpdate(callbackUpdate('pick:zawa-hd'));
  assert.equal(lastOf('answerCallbackQuery').payload.text, 'Akses ditolak.');
  assert.equal(callsOf('editMessageText').length, 0);
});

test('pilih fitur lalu kirim foto: diproses, hasil dikirim, pilihan tetap aktif', async () => {
  const processed = [];
  const bot = createTestBot({
    processMedia: async (args) => {
      processed.push(args);
      return makeResult(args.feature);
    },
  });

  await bot.handleUpdate(callbackUpdate('pick:zawa-uhd', { id: 1 }));
  assert.match(lastOf('editMessageText').payload.text, /Fitur dipilih: 🚀 Zawa UHD AI/);
  assert.equal(processed.length, 0);

  calls = [];
  await bot.handleUpdate(photoUpdate({ id: 2, fileId: 'big-photo' }));
  await waitFor(() => callsOf('sendPhoto').length === 1, 'foto pertama terkirim');
  assert.equal(processed.length, 1);
  assert.equal(processed[0].feature.key, 'zawa-uhd');
  assert.equal(processed[0].media.fileId, 'big-photo');
  assert.equal(processed[0].media.filename, 'photo.jpg');
  assert.equal(processed[0].media.mime, 'image/jpeg');
  assert.equal(processed[0].timeoutMs, 1234);
  assert.deepEqual(calls.map((call) => call.method), [
    'sendMessage',
    'editMessageText',
    'deleteMessage',
    'sendPhoto',
  ]);
  assert.match(calls[0].payload.text, /Menyiapkan 🚀 Zawa UHD AI/);
  assert.match(calls[1].payload.text, /Memproses 🚀 Zawa UHD AI/);
  assert.equal(calls[2].payload.message_id, 1001);
  assert.equal(calls[3].payload.caption, '✅ 🚀 Zawa UHD AI selesai • Zawa');
  assert.equal(calls[3].payload.photo.filename, 'hasil-zawa-uhd.jpg');

  calls = [];
  await bot.handleUpdate(photoUpdate({ id: 3, fileId: 'second-photo' }));
  await waitFor(() => callsOf('sendPhoto').length === 1, 'foto kedua terkirim');
  assert.equal(processed.length, 2);
  assert.equal(processed[1].media.fileId, 'second-photo');

  await bot.handleUpdate(commandUpdate('/batal', { id: 4 }));
  calls = [];
  await bot.handleUpdate(photoUpdate({ id: 5, fileId: 'third-photo' }));
  assert.equal(processed.length, 2);
  assert.match(lastOf('sendMessage').payload.text, /Pilih kategori fitur untuk foto ini/);
});

test('kirim foto dulu lalu pilih fitur: media tertunda diproses dan PNG dikirim sebagai dokumen', async () => {
  const processed = [];
  const bot = createTestBot({
    processMedia: async (args) => {
      processed.push(args);
      return makeResult(args.feature, { mime: 'image/png', buffer: PNG });
    },
  });

  await bot.handleUpdate(photoUpdate({ id: 1, fileId: 'pending-photo' }));
  const picker = lastOf('sendMessage').payload;
  assert.match(picker.text, /Pilih kategori fitur untuk foto ini/);
  assert.deepEqual(
    picker.reply_markup.inline_keyboard.map((row) => row[0].callback_data),
    ['cat:zawa', 'cat:wink-photo'],
  );

  calls = [];
  await bot.handleUpdate(callbackUpdate('cat:zawa', { id: 2 }));
  const list = lastOf('editMessageText').payload;
  assert.match(list.text, /Zawa — Foto/);
  assert.match(list.text, /media yang baru kamu kirim/);
  const buttons = list.reply_markup.inline_keyboard.flat().map((button) => button.callback_data);
  assert.ok(buttons.includes('pick:zawa-cutout'));
  assert.ok(buttons.includes('menu'));

  calls = [];
  await bot.handleUpdate(callbackUpdate('pick:zawa-cutout', { id: 3, messageId: 500 }));
  await waitFor(() => callsOf('sendDocument').length === 1, 'PNG terkirim sebagai dokumen');
  assert.equal(processed.length, 1);
  assert.equal(processed[0].feature.key, 'zawa-cutout');
  assert.equal(processed[0].media.fileId, 'pending-photo');
  assert.equal(lastOf('answerCallbackQuery').payload.text, '✂️ Hapus Background dipilih');
  assert.equal(lastOf('deleteMessage').payload.message_id, 500);
  const sent = lastOf('sendDocument').payload;
  assert.equal(sent.document.filename, 'hasil-zawa-cutout.png');
  assert.equal(sent.caption, '✅ ✂️ Hapus Background selesai • Zawa');
});

test('video: pilih fitur lewat menu, tolak durasi > 2 detik, lalu proses dan kirim video', async () => {
  const processed = [];
  const bot = createTestBot({
    processMedia: async (args) => {
      processed.push(args);
      return makeResult(args.feature, { mime: 'video/mp4', buffer: MP4 });
    },
  });

  await bot.handleUpdate(callbackUpdate('pick:wink-video-uhd', { id: 1 }));
  await bot.handleUpdate(videoUpdate({ id: 2, duration: 5 }));
  assert.match(lastOf('sendMessage').payload.text, /hanya untuk video maksimal 2 detik/);
  assert.equal(processed.length, 0);

  calls = [];
  await bot.handleUpdate(videoUpdate({ id: 3, fileId: 'video-2s', duration: 2 }));
  await waitFor(() => callsOf('sendVideo').length === 1, 'video terkirim');
  assert.equal(processed.length, 1);
  assert.equal(processed[0].media.fileId, 'video-2s');
  assert.equal(processed[0].media.duration, 2);
  const sent = lastOf('sendVideo').payload;
  assert.equal(sent.video.filename, 'hasil-wink-video-uhd.mp4');
  assert.equal(sent.supports_streaming, true);
  assert.equal(sent.caption, '✅ 🚀 Video AI UHD selesai • Wink');
});

test('video tanpa fitur aktif langsung menampilkan daftar fitur video', async () => {
  const bot = createTestBot();
  await bot.handleUpdate(videoUpdate({ id: 1 }));
  const reply = lastOf('sendMessage').payload;
  assert.match(reply.text, /Wink — Video/);
  const buttons = reply.reply_markup.inline_keyboard.flat().map((button) => button.callback_data);
  assert.ok(buttons.includes('pick:wink-video-hd'));
  assert.ok(buttons.includes('pick:wink-video-uhd'));
  assert.ok(buttons.includes('menu'));
});

test('satu user hanya boleh punya satu proses; error 1999 diterjemahkan dan slot dilepas', async () => {
  let release;
  let startedResolve;
  let count = 0;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const started = new Promise((resolve) => {
    startedResolve = resolve;
  });

  const bot = createTestBot({
    processMedia: async ({ feature }) => {
      count++;
      if (count === 1) {
        startedResolve();
        await gate;
        throw new Error('delivery failed: 1999 当前使用人数较多');
      }
      return makeResult(feature);
    },
  });

  await bot.handleUpdate(callbackUpdate('pick:zawa-hd', { id: 1 }));
  calls = [];
  const firstJob = bot.handleUpdate(photoUpdate({ id: 2, fileId: 'first' }));
  await started;

  await bot.handleUpdate(photoUpdate({ id: 3, fileId: 'second' }));
  assert.equal(count, 1);
  assert.match(lastOf('sendMessage').payload.text, /Masih ada proses yang berjalan/);

  release();
  await firstJob;
  await waitFor(
    () => callsOf('editMessageText').some((call) => /Server AI sedang sibuk/.test(call.payload.text)),
    'pesan error sibuk',
  );
  const errorText = lastOf('editMessageText').payload.text;
  assert.match(errorText, /Server AI sedang sibuk/);
  assert.match(errorText, /Kode: [0-9a-f]{6}/);
  assert.equal(callsOf('sendPhoto').length, 0);
  await new Promise((resolve) => setImmediate(resolve));

  calls = [];
  await bot.handleUpdate(photoUpdate({ id: 4, fileId: 'third' }));
  await waitFor(() => callsOf('sendPhoto').length === 1, 'job berikutnya berhasil');
  assert.equal(count, 2);
});

test('hasil terlalu besar dikirim sebagai tautan, bukan upload', async () => {
  const bot = createTestBot({
    processMedia: async ({ feature }) => ({
      url: `https://example.test/${feature.key}.mp4`,
      tooLarge: true,
      size: 60 * 1024 * 1024,
      mime: 'video/mp4',
    }),
  });

  await bot.handleUpdate(callbackUpdate('pick:wink-video-hd', { id: 1 }));
  calls = [];
  await bot.handleUpdate(videoUpdate({ id: 2 }));
  await waitFor(
    () => callsOf('sendMessage').some((call) => /melebihi batas kirim bot/.test(call.payload.text)),
    'pesan tautan hasil',
  );
  assert.equal(callsOf('sendVideo').length, 0);
  assert.equal(callsOf('sendDocument').length, 0);
  const reply = lastOf('sendMessage').payload.text;
  assert.match(reply, /melebihi batas kirim bot/);
  assert.match(reply, /https:\/\/example\.test\/wink-video-hd\.mp4/);
});

test('input tidak didukung dan file > 20 MB ditolak sebelum diproses', async () => {
  let processed = 0;
  const bot = createTestBot({
    processMedia: async ({ feature }) => {
      processed++;
      return makeResult(feature);
    },
  });

  await bot.handleUpdate(messageUpdate({ id: 1, document: { file_id: 'doc', mime_type: 'application/pdf' } }));
  assert.match(lastOf('sendMessage').payload.text, /belum didukung/);

  await bot.handleUpdate(photoUpdate({ id: 2, fileSize: 21 * 1024 * 1024 }));
  assert.match(lastOf('sendMessage').payload.text, /melebihi batas 20 MB/);

  await bot.handleUpdate(messageUpdate({ id: 3, text: 'halo' }));
  assert.match(lastOf('sendMessage').payload.text, /Kirim foto atau video/);

  assert.equal(processed, 0);
});

test('friendlyError dan formatBytes menangani kasus umum', () => {
  assert.match(friendlyError(new MediaTooLargeError(), 'abc'), /20 MB/);
  assert.match(friendlyError(new MediaTooLargeError(), 'abc'), /Kode: abc/);
  assert.match(friendlyError(new QueueFullError()), /antrean penuh/);
  assert.match(friendlyError(new Error('当前只能导入不超过2s视频')), /2 detik/);
  assert.match(friendlyError(new Error('timeout waiting for result')), /Waktu proses habis/);
  assert.match(friendlyError(new Error('UNSUPORT_FORMAT')), /tidak didukung/);
  assert.match(friendlyError(new Error('rahasia internal')), /Terjadi kesalahan/);
  assert.equal(formatBytes(1024 * 1024), '1.0 MB');
  assert.equal(formatBytes(0), '0 MB');
});
