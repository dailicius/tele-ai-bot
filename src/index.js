import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { createBot } from './bot.js';

const BOT_COMMANDS = [
  { command: 'start', description: 'Mulai dan buka menu fitur' },
  { command: 'fitur', description: 'Pilih fitur AI' },
  { command: 'bantuan', description: 'Cara pakai dan batasan' },
  { command: 'batal', description: 'Batalkan pilihan fitur' },
];

function loadEnvFile() {
  try {
    process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

function startupMessage(err) {
  const text = `${err?.message || ''} ${JSON.stringify(err?.response || '')}`;
  if (/401|unauthorized/i.test(text)) {
    return 'Token bot tidak valid (401 Unauthorized). Periksa TELEGRAM_BOT_TOKEN di .env.';
  }
  if (/409|terminated by other|getUpdates/i.test(text)) {
    return 'Bot lain sedang berjalan dengan token yang sama, atau polling bentrok. Hentikan instance lain dulu.';
  }
  if (/ENOTFOUND|EAI_AGAIN|ETIMEDOUT|fetch failed|network/i.test(text)) {
    return 'Tidak bisa terhubung ke Telegram. Periksa koneksi internet lalu coba lagi.';
  }
  return err?.message || String(err);
}

async function main() {
  loadEnvFile();
  const config = loadConfig();
  const bot = createBot(config);

  await bot.telegram.setMyCommands(BOT_COMMANDS);
  await bot.launch(
    { dropPendingUpdates: true, allowedUpdates: ['message', 'callback_query'] },
    () => {
      const mode = config.allowedUserIds ? `privat (${config.allowedUserIds.size} user)` : 'publik';
      console.log(`Bot aktif via polling • akses: ${mode} • proses paralel: ${config.concurrency}`);
    },
  );
}

main().catch((err) => {
  console.error(`Gagal menjalankan bot: ${startupMessage(err)}`);
  process.exitCode = 1;
});
