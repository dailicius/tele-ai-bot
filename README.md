# Tele AI Bot

Bot Telegram untuk memperbaiki dan meningkatkan kualitas **foto** dan **video** memakai paket npm [`zawa-ai`](https://www.npmjs.com/package/zawa-ai) dan [`wink-ai`](https://www.npmjs.com/package/wink-ai), dengan [`telegraf`](https://www.npmjs.com/package/telegraf) sebagai framework bot.

Katalog fitur bersifat deklaratif: menambah fitur baru cukup menambah satu entri di `src/features.js`, dan menu, tombol, validasi, serta pengiriman hasil mengikuti otomatis.

## Kemampuan

- 3 kategori, 26 fitur siap pakai (7 Zawa foto, 11 Wink foto, 8 Wink video).
- Dua alur pemakaian:
  1. **Pilih fitur dulu**, lalu kirim foto/video. Pilihan fitur tetap aktif untuk media berikutnya sampai diganti atau dibatalkan dengan `/batal`.
  2. **Kirim media dulu**, lalu pilih fiturnya lewat tombol. Media ditahan maksimal 30 menit sebagai "media tertunda" sampai dipilihkan fitur yang cocok.
- Input: foto Telegram, dokumen JPG/PNG, video MP4, dan dokumen MP4.
- Hasil dikirim otomatis: JPEG ≤ 9 MB sebagai foto, MP4 sebagai video, PNG (termasuk hasil hapus background transparan) dan file lain sebagai dokumen.
- Antrean global dengan batas proses paralel dan batas antrean, satu proses aktif per user, timeout 15 menit per proses.
- Pesan status diperbarui tiap ±6 detik; error umum diterjemahkan ke pesan Bahasa Indonesia dengan kode referensi singkat (detail lengkap hanya di log server).
- Hanya melayani chat pribadi. Daftar user bisa dibatasi lewat whitelist.

## Persyaratan

- Node.js **≥ 20.12** (memakai `process.loadEnvFile`; diuji di Node 24).
- npm.
- Token bot Telegram dari [@BotFather](https://t.me/BotFather).
- Koneksi internet (proses AI dan pengiriman media lewat Telegram Bot API).

## Instalasi

```bash
npm install
cp .env.example .env
```

Edit `.env` lalu isi token dari @BotFather:

```dotenv
TELEGRAM_BOT_TOKEN=123456789:AAH...tokenkamu
ALLOWED_USER_IDS=
MAX_CONCURRENT_JOBS=2
```

| Variabel | Wajib | Keterangan |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | Ya | Token bot dari @BotFather. |
| `ALLOWED_USER_IDS` | Tidak | Daftar ID user Telegram yang boleh memakai bot, pisahkan dengan koma/spasi. Kosong = semua orang boleh. ID bisa dicek lewat bot seperti @userinfobot. |
| `MAX_CONCURRENT_JOBS` | Tidak | Jumlah proses AI bersamaan, bilangan bulat 1–10, default `2`. Antrean menampung maksimal 20 job menunggu. |

## Menjalankan

```bash
npm start        # jalankan bot (long polling)
npm run dev      # jalankan dengan auto-reload saat file berubah
npm test         # jalankan unit test (node --test)
```

Saat berhasil, log menampilkan:

```
Bot aktif via polling • akses: publik • proses paralel: 2
```

Hentikan dengan `Ctrl+C`. Karena memakai long polling, tidak perlu port, domain, atau webhook. Jangan jalankan dua instance dengan token yang sama.

## Cara pakai di Telegram

Kirim `/start` ke bot. Perintah yang tersedia:

| Perintah | Fungsi |
| --- | --- |
| `/start` | Sambutan dan membuka pilih kategori fitur. |
| `/fitur` (alias `/menu`) | Membuka daftar kategori dan fitur. |
| `/bantuan` | Cara pakai dan batasan. |
| `/batal` | Menghapus fitur yang sedang dipilih dan media tertunda. |

Alur singkat:

1. `/fitur` → pilih kategori → pilih fitur → kirim foto/video.
2. Atau langsung kirim foto/video → pilih kategori → pilih fitur → media langsung diproses.
3. Jika fitur yang aktif tidak cocok dengan jenis media yang dikirim (misalnya fitur foto tapi yang dikirim video), pilihan lama dihapus dan bot menampilkan pilihan fitur yang sesuai.

## Daftar fitur

### 🎨 Zawa — Foto (`zawa-ai`)

| Tombol | Key | Fungsi |
| --- | --- | --- |
| ✨ Zawa HD | `zawa-hd` | Perjelas foto hingga 2× (mode HD). |
| 💎 Zawa Ultra HD | `zawa-ultra` | Peningkatan detail mode Ultra HD. |
| 🧑 Zawa Portrait | `zawa-portrait` | Perbaikan foto portrait. |
| 🚀 Zawa UHD AI | `zawa-uhd` | Upscale AI UHD (~2×). |
| ✂️ Hapus Background | `zawa-cutout` | Potong objek utama, hasil PNG transparan (dikirim sebagai dokumen). |
| 🔤 Hapus Teks | `zawa-remove-text` | Hapus teks/tulisan di foto. |
| 🧹 Hapus Watermark | `zawa-remove-watermark` | Hapus watermark di foto. |

### 🖼️ Wink — Foto (`wink-ai`)

| Tombol | Key | Fungsi |
| --- | --- | --- |
| 🕰️ Restorasi Foto Lama | `wink-old-photo` | Perbaiki foto lama/rusak (`old-photo-restore`). Bisa sangat lama (±8 menit pada uji coba). |
| 🌫️ Perbaiki Foto Buram | `wink-blur` | Pulihkan foto sangat blur (`high-blur-restore`). |
| 🎌 Perbaiki Anime | `wink-anime` | Perbaikan gambar anime/ilustrasi (`anime-repair`). |
| 🛍️ Foto Produk | `wink-product` | Perbaikan foto produk (`product-repair`). |
| 📊 Teks & Grafik | `wink-text-chart` | Perjelas teks, dokumen, grafik (`text-chart-repair`). |
| 🔍 Super Res 1080p | `wink-super-1080` | Perbesar hingga 1080p (`super-res`, gear `1080p`). |
| 🔎 Super Res 2K | `wink-super-2k` | Perbesar hingga 2K (`super-res`, gear `2k`). |
| 🖼️ Super Res 4K | `wink-super-4k` | Perbesar hingga 4K (`super-res`, gear `4k`). |
| 🌈 Color Boost | `wink-color` | Perkuat warna dan kontras (`color-enhance`). |
| 🌙 Night Enhance | `wink-night` | Perbaiki foto malam (`night-enhance`). |
| 🧼 Denoise | `wink-denoise` | Kurangi noise (`denoise`). |

### 🎬 Wink — Video (`wink-ai`)

| Tombol | Key | Fungsi | Catatan |
| --- | --- | --- | --- |
| 🎬 Video HD | `wink-video-hd` | Tingkatkan ke HD (`ai_repair`, level 1). | |
| 🎥 Video Super HD | `wink-video-super-hd` | Tingkatkan ke Super HD (`ai_repair`, level 2). | |
| 🚀 Video AI UHD | `wink-video-uhd` | Upscale AI UHD (`ai_repair`, level 4). | **Maksimal 2 detik**; ditolak sebelum diproses jika lebih. |
| 🔍 Video Super Res 1080p | `wink-video-super-res` | Perbesar video ke 1080p (`super-res-video`). | |
| 🎞️ Frame Interpolation | `wink-video-frames` | Tambah frame agar gerakan lebih halus (`frame-interpolation`). | |
| 🌈 Color Boost Video | `wink-video-color` | Perkuat warna dan kontras (`color-enhance-video`). | |
| 🎌 Perbaiki Anime Video | `wink-video-anime` | Perbaikan video anime (`anime-repair-video`). | |
| 🛍️ Video Produk | `wink-video-product` | Perjelas video produk (`product-repair-video`). | |

## Batasan dan perilaku

| Hal | Nilai |
| --- | --- |
| Ukuran media masuk | Maksimal 20 MB (batas unduh Bot API Telegram). Dicek dari `file_size` sebelum unduh dan dicek ulang setelah unduh. |
| Ukuran hasil | Maksimal 49 MB untuk diunggah bot. Jika lebih, bot mengirim tautan unduhan + ukuran file. |
| Format masuk | Foto JPEG/PNG (foto Telegram atau dokumen), video MP4. Format lain ditolak dengan pesan. |
| Durasi Video AI UHD | Maksimal 2 detik. Batas ini dicek dari metadata video yang dikirim Telegram. |
| Proses paralel | `MAX_CONCURRENT_JOBS` (default 2). |
| Antrean tunggu | Maksimal 20 job; lebih dari itu ditolak dengan pesan server sibuk. |
| Per user | Hanya satu proses aktif; kiriman berikutnya ditolak sampai proses selesai. |
| Timeout proses | 15 menit per panggilan AI (di luar waktu tunggu antrean); unduh hasil maksimal 3 menit. |
| Media tertunda | Disimpan di memori maksimal 30 menit. |
| Pengiriman hasil | JPEG ≤ 9 MB dikirim sebagai foto; jika gagal, dicoba sebagai dokumen lalu tautan. MP4 dikirim sebagai video (fallback dokumen lalu tautan). PNG dan lainnya sebagai dokumen. |
| Penyimpanan state | Semua state (pilihan fitur, media tertunda, antrean) ada di memori dan hilang saat bot di-restart. |
| Chat | Hanya chat pribadi; grup diabaikan. |

## Privasi

- Paket `zawa-ai` dan `wink-ai` memproses media lewat layanan pihak ketiga **Meitu** (mode tamu, tanpa akun). Artinya, foto/video yang dikirim user diunggah ke server Meitu untuk diproses. Jangan gunakan untuk media sensitif atau rahasia, dan beri tahu pengguna bot tentang hal ini.
- Bot tidak menyimpan media ke disk; file hanya berada di memori selama diproses.
- Token bot tidak dicetak ke log. Error dari layanan AI dicatat lengkap di log server (console) dengan kode referensi 6 karakter yang ditampilkan ke user.
- Tautan hasil berasal dari server Meitu dan bisa kedaluwarsa sewaktu-waktu.

## Struktur proyek

```
src/
  index.js      entry point: muat .env, setMyCommands, launch polling
  config.js     baca & validasi environment
  bot.js        semua handler Telegraf, antrean job, kirim hasil, pesan error
  features.js   KATEGORI + daftar FITUR (katalog) dan pemanggil zawa/wink
  media.js      ekstrak media Telegram, unduh, deteksi MIME, pilih cara kirim
  queue.js      antrean job sederhana dengan batas konkurensi
test/           unit test (node --test)
```

## Menambah fitur baru

Cukup tambah satu objek di array `FEATURES` pada `src/features.js`:

```js
{
  key: 'wink-super-8k',              // unik; dipakai di callback_data (maks 64 byte untuk "pick:<key>")
  category: 'wink-photo',            // harus ada di CATEGORIES
  media: 'photo',                    // 'photo' | 'video', harus sama dengan kategori
  emoji: '🔭',
  label: 'Super Res 8K',
  desc: 'Perbesar foto hingga 8K.', // tampil di pesan pemilihan fitur
  engine: { provider: 'wink', options: { feature: 'super-res', gear: '8k' } },
}
```

Catatan:

- Fitur Wink memakai `engine: { provider: 'wink', options: { feature, gear? } }` (lihat `WINK_FEATURES` di paket `wink-ai`), atau `{ scenario: 'ai_repair', video: true, level }` untuk video.
- Fitur Zawa memakai `{ provider: 'zawa', op: 'enhance', gear }`, `{ provider: 'zawa', op: 'cutout' }`, atau `{ provider: 'zawa', op: 'removeText', target: 'text' | 'watermark' }`.
- Batas durasi fitur video bisa ditambahkan dengan `maxDurationSec: 2`.
- Untuk operasi/provider baru, tambahkan cabangnya di `callZawa`/`callWink` (atau provider baru di `callFeature`), lalu tambahkan kategori baru di `CATEGORIES` bila perlu. Tombol kategori dibuat otomatis.
- Jalankan `npm test`: test katalog akan memvalidasi key unik, media cocok dengan kategori, `callback_data` ≤ 64 byte, serta fitur/gear/opsi benar-benar ada di paket `zawa-ai`/`wink-ai`.

## Pengujian

- `npm test` menjalankan 29 test: validasi config, antrean, helper media, konsistensi katalog terhadap paket asli, `runFeature`, dan alur bot lengkap (perintah, tombol, dua alur pemilihan, antrean/per-user lock, error, hasil terlalu besar, whitelist, batas durasi) dengan Telegram API distub.
- Pemanggilan langsung ke layanan AI (bukan stub) sudah diverifikasi untuk: Zawa HD, Zawa UHD, Zawa cutout, Zawa hapus teks/watermark, Wink quality HD, Wink Super Res 1080p, Wink Color Boost, Wink Restorasi Foto Lama, Wink Video HD, Video Super HD, Video AI UHD (3×), Video Super Res 1080p, dan Frame Interpolation.
- Fitur lain mengikuti katalog resmi paket dan belum diuji satu per satu ke layanan AI; beberapa fitur pihak ketiga bisa sedang tidak tersedia atau lambat di luar kendali bot.
- Bot belum diuji dengan token Telegram asli; seluruh interaksi Telegram di test memakai stub `callApi`.
