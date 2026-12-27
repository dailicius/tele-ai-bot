import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_INPUT_BYTES,
  MediaTooLargeError,
  chooseDelivery,
  detectMime,
  downloadTelegramFile,
  extractMedia,
  resultFilename,
} from '../src/media.js';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const MP4_SIG = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom')]);

test('extractMedia mengambil foto terbesar dari message.photo', () => {
  const media = extractMedia({
    photo: [
      { file_id: 'small', width: 90, height: 90, file_size: 100 },
      { file_id: 'large', width: 1280, height: 1280, file_size: 5000 },
    ],
  });
  assert.deepEqual(media, {
    media: 'photo',
    fileId: 'large',
    fileSize: 5000,
    width: 1280,
    height: 1280,
    filename: 'photo.jpg',
    mime: 'image/jpeg',
  });
});

test('extractMedia menerima video MP4 dan menolak format video lain', () => {
  const video = extractMedia({
    video: {
      file_id: 'vid',
      file_size: 1234,
      width: 480,
      height: 480,
      duration: 2,
      mime_type: 'video/mp4',
    },
  });
  assert.deepEqual(video, {
    media: 'video',
    fileId: 'vid',
    fileSize: 1234,
    width: 480,
    height: 480,
    duration: 2,
    filename: 'video.mp4',
    mime: 'video/mp4',
  });

  const mov = extractMedia({ video: { file_id: 'v', mime_type: 'video/quicktime' } });
  assert.match(mov.error, /MP4/);
});

test('extractMedia menangani dokumen gambar dan video', () => {
  assert.deepEqual(extractMedia({ document: { file_id: 'd', mime_type: 'image/png', file_size: 10 } }), {
    media: 'photo',
    fileId: 'd',
    fileSize: 10,
    width: undefined,
    height: undefined,
    filename: 'photo.png',
    mime: 'image/png',
  });

  const mp4 = extractMedia({ document: { file_id: 'v', mime_type: 'video/mp4', file_size: 20 } });
  assert.equal(mp4.media, 'video');
  assert.equal(mp4.filename, 'video.mp4');
  assert.equal(mp4.mime, 'video/mp4');

  assert.match(extractMedia({ document: { file_id: 'w', mime_type: 'image/webp' } }).error, /belum didukung/);
  assert.match(extractMedia({ document: { file_id: 'p', mime_type: 'application/pdf' } }).error, /belum didukung/);
  assert.match(extractMedia({ animation: { file_id: 'g' } }).error, /GIF/);
  assert.equal(extractMedia({ text: 'halo' }), null);
});

test('detectMime membaca magic bytes lalu fallback ke header', () => {
  assert.equal(detectMime(JPEG_SIG), 'image/jpeg');
  assert.equal(detectMime(PNG_SIG), 'image/png');
  assert.equal(detectMime(Buffer.from('RIFF0000WEBPxxxx')), 'image/webp');
  assert.equal(detectMime(MP4_SIG), 'video/mp4');
  assert.equal(detectMime(Buffer.from('unknown'), 'image/jpeg; charset=binary'), 'image/jpeg');
  assert.equal(detectMime(Buffer.from('unknown'), ''), 'application/octet-stream');
  assert.equal(detectMime(null, 'video/mp4'), 'video/mp4');
});

test('chooseDelivery memilih cara kirim sesuai tipe dan ukuran', () => {
  assert.equal(chooseDelivery('image/jpeg', 1024), 'photo');
  assert.equal(chooseDelivery('image/jpeg', 9 * 1024 * 1024), 'photo');
  assert.equal(chooseDelivery('image/jpeg', 9 * 1024 * 1024 + 1), 'document');
  assert.equal(chooseDelivery('image/png', 1024), 'document');
  assert.equal(chooseDelivery('video/mp4', 60 * 1024 * 1024), 'video');
  assert.equal(chooseDelivery('application/octet-stream', 1024), 'document');
});

test('resultFilename memakai ekstensi sesuai MIME', () => {
  const photoFeature = { key: 'zawa-cutout', media: 'photo' };
  const videoFeature = { key: 'wink-video-hd', media: 'video' };
  assert.equal(resultFilename(photoFeature, 'image/png'), 'hasil-zawa-cutout.png');
  assert.equal(resultFilename(photoFeature, 'image/jpeg'), 'hasil-zawa-cutout.jpg');
  assert.equal(resultFilename(photoFeature, 'application/octet-stream'), 'hasil-zawa-cutout.jpg');
  assert.equal(resultFilename(videoFeature, 'video/mp4'), 'hasil-wink-video-hd.mp4');
  assert.equal(resultFilename(videoFeature, 'application/octet-stream'), 'hasil-wink-video-hd.mp4');
});

test('downloadTelegramFile mengunduh buffer dan menolak file kebesaran', async () => {
  const telegram = { getFileLink: async () => new URL('https://example.test/file') };
  const okFetch = async () => new Response(Buffer.from('abc'));
  assert.deepEqual(await downloadTelegramFile(telegram, 'f', { fetchImpl: okFetch }), Buffer.from('abc'));

  const tooBigFetch = async () =>
    new Response(Buffer.from('x'), { headers: { 'content-length': String(MAX_INPUT_BYTES + 1) } });
  await assert.rejects(downloadTelegramFile(telegram, 'f', { fetchImpl: tooBigFetch }), MediaTooLargeError);

  const badFetch = async () => new Response('no', { status: 400 });
  await assert.rejects(downloadTelegramFile(telegram, 'f', { fetchImpl: badFetch }), /HTTP 400/);

  const failingFetch = async () => {
    throw new Error('network down');
  };
  await assert.rejects(downloadTelegramFile(telegram, 'f', { fetchImpl: failingFetch }), /Gagal mengunduh/);
});
