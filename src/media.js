export const MAX_INPUT_BYTES = 20 * 1024 * 1024;
export const MAX_OUTPUT_BYTES = 49 * 1024 * 1024;
const MAX_PHOTO_BYTES = 9 * 1024 * 1024;

const PHOTO_DOCUMENTS = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
]);

const RESULT_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
};

export class MediaTooLargeError extends Error {
  constructor() {
    super('Media melebihi batas ukuran');
    this.name = 'MediaTooLargeError';
  }
}

export function extractMedia(message) {
  if (Array.isArray(message.photo) && message.photo.length > 0) {
    const photo = message.photo[message.photo.length - 1];
    return {
      media: 'photo',
      fileId: photo.file_id,
      fileSize: photo.file_size || 0,
      width: photo.width,
      height: photo.height,
      filename: 'photo.jpg',
      mime: 'image/jpeg',
    };
  }

  if (message.video) {
    const video = message.video;
    const mime = (video.mime_type || 'video/mp4').toLowerCase();
    if (mime !== 'video/mp4') {
      return { error: 'Format video belum didukung. Kirim video dalam format MP4 ya.' };
    }
    return {
      media: 'video',
      fileId: video.file_id,
      fileSize: video.file_size || 0,
      width: video.width,
      height: video.height,
      duration: video.duration || 0,
      filename: 'video.mp4',
      mime: 'video/mp4',
    };
  }

  if (message.animation) {
    return { error: 'GIF/animasi belum didukung. Kirim sebagai video MP4 biasa ya.' };
  }

  if (message.document) {
    const document = message.document;
    const mime = (document.mime_type || '').toLowerCase();
    const photoExtension = PHOTO_DOCUMENTS.get(mime);
    if (photoExtension) {
      return {
        media: 'photo',
        fileId: document.file_id,
        fileSize: document.file_size || 0,
        width: document.width,
        height: document.height,
        filename: `photo.${photoExtension}`,
        mime,
      };
    }
    if (mime === 'video/mp4') {
      return {
        media: 'video',
        fileId: document.file_id,
        fileSize: document.file_size || 0,
        width: document.width,
        height: document.height,
        duration: 0,
        filename: 'video.mp4',
        mime: 'video/mp4',
      };
    }
    return { error: 'Format file belum didukung. Kirim foto JPG/PNG atau video MP4 ya.' };
  }

  return null;
}

export function detectMime(buffer, headerType = '') {
  if (!Buffer.isBuffer(buffer)) return normalizeMime(headerType);

  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer.readUInt32BE(0) === 0x89504e47 &&
    buffer.readUInt32BE(4) === 0x0d0a1a0a
  ) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp') {
    return 'video/mp4';
  }
  return normalizeMime(headerType);
}

function normalizeMime(headerType) {
  const mime = String(headerType || '').split(';')[0].trim().toLowerCase();
  return mime || 'application/octet-stream';
}

export function chooseDelivery(mime, size) {
  if (mime === 'image/jpeg' && size <= MAX_PHOTO_BYTES) return 'photo';
  if (mime === 'video/mp4') return 'video';
  return 'document';
}

export function resultFilename(feature, mime) {
  const fallback = feature.media === 'video' ? 'mp4' : 'jpg';
  return `hasil-${feature.key}.${RESULT_EXTENSIONS[mime] || fallback}`;
}

export async function downloadTelegramFile(telegram, fileId, { fetchImpl = fetch } = {}) {
  const link = await telegram.getFileLink(fileId);
  const fileUrl = link instanceof URL ? link.href : String(link);

  let response;
  try {
    response = await fetchImpl(fileUrl, { signal: AbortSignal.timeout(120_000) });
  } catch {
    throw new Error('Gagal mengunduh media dari Telegram');
  }
  if (!response.ok) {
    if (response.status === 413) throw new MediaTooLargeError();
    throw new Error(`Gagal mengunduh media dari Telegram (HTTP ${response.status})`);
  }

  const declaredSize = Number(response.headers.get('content-length') || 0);
  if (declaredSize > MAX_INPUT_BYTES) {
    try {
      await response.body?.cancel();
    } catch {
      // body might already be consumed or unavailable
    }
    throw new MediaTooLargeError();
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_INPUT_BYTES) throw new MediaTooLargeError();
  if (buffer.length === 0) throw new Error('Media dari Telegram kosong');
  return buffer;
}
