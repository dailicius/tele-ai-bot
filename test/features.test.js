import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENHANCE_GEARS } from 'zawa-ai';
import { FEATURES as WINK_FEATURES, resolveFeature } from 'wink-ai';
import {
  CATEGORIES,
  CATEGORIES_BY_ID,
  FEATURES,
  FEATURES_BY_KEY,
  categoriesForMedia,
  featuresInCategory,
  runFeature,
} from '../src/features.js';
import { MAX_OUTPUT_BYTES } from '../src/media.js';

test('katalog fitur konsisten dan siap dipakai menu', () => {
  assert.equal(CATEGORIES_BY_ID.size, CATEGORIES.length);
  assert.equal(FEATURES_BY_KEY.size, FEATURES.length);
  assert.ok(FEATURES.length > 0);

  for (const category of CATEGORIES) {
    assert.match(category.provider, /^(Zawa|Wink)$/);
    assert.ok(['photo', 'video'].includes(category.media));
    assert.ok(Buffer.byteLength(`cat:${category.id}`) <= 64);
    assert.ok(featuresInCategory(category.id).length > 0, `kategori ${category.id} kosong`);
  }

  for (const feature of FEATURES) {
    const category = CATEGORIES_BY_ID.get(feature.category);
    assert.ok(category, `kategori tidak ada untuk ${feature.key}`);
    assert.equal(category.media, feature.media, `media tidak cocok untuk ${feature.key}`);
    assert.ok(feature.emoji && feature.label && feature.desc, `label/desc kosong untuk ${feature.key}`);
    assert.ok(Buffer.byteLength(`pick:${feature.key}`) <= 64, `callback_data terlalu panjang: ${feature.key}`);
    assert.ok(
      feature.engine.provider === category.provider.toLowerCase(),
      `provider tidak cocok untuk ${feature.key}`,
    );
    if (feature.maxDurationSec != null) {
      assert.equal(feature.media, 'video');
      assert.ok(Number.isFinite(feature.maxDurationSec) && feature.maxDurationSec > 0);
    }
  }
});

test('kategori dan fitur difilter sesuai media', () => {
  assert.deepEqual(categoriesForMedia('photo').map((c) => c.id), ['zawa', 'wink-photo']);
  assert.deepEqual(categoriesForMedia('video').map((c) => c.id), ['wink-video']);
  assert.deepEqual(categoriesForMedia('audio'), []);

  const listed = CATEGORIES.flatMap((category) => featuresInCategory(category.id));
  assert.equal(listed.length, FEATURES.length);
  assert.equal(new Set(listed.map((feature) => feature.key)).size, FEATURES.length);
});

test('engine zawa dan wink memakai fitur, gear, dan opsi yang valid', () => {
  for (const feature of FEATURES) {
    const { engine } = feature;

    if (engine.provider === 'zawa') {
      assert.equal(feature.media, 'photo');
      if (engine.op === 'enhance') {
        assert.ok(engine.gear in ENHANCE_GEARS, `gear zawa tidak dikenal: ${engine.gear}`);
      } else if (engine.op === 'cutout') {
        assert.equal(engine.gear, undefined);
      } else if (engine.op === 'removeText') {
        assert.ok(['text', 'watermark'].includes(engine.target));
      } else {
        assert.fail(`operasi zawa tidak dikenal: ${engine.op}`);
      }
      continue;
    }

    assert.equal(engine.provider, 'wink');
    const options = engine.options;
    assert.equal(options.pollMs, undefined);
    assert.equal(options.timeoutMs, undefined);

    if (options.feature) {
      const winkFeature = WINK_FEATURES[options.feature];
      assert.ok(winkFeature, `fitur wink tidak dikenal: ${options.feature}`);
      assert.equal(winkFeature.media, feature.media, `media wink tidak cocok untuk ${feature.key}`);
      if (options.gear) {
        assert.ok(options.gear in (winkFeature.gears || {}), `gear wink tidak dikenal: ${options.gear}`);
      }
      const resolved = resolveFeature(options.feature, { gear: options.gear });
      assert.equal(resolved.media, feature.media);
    } else {
      assert.equal(options.scenario, 'ai_repair');
      assert.equal(options.video, true);
      assert.equal(feature.media, 'video');
      assert.ok(Number.isInteger(options.level) && options.level >= 1 && options.level <= 4);
    }
  }
});

test('runFeature memvalidasi URL, mengunduh hasil, dan menghormati batas ukuran', async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x01]);
  const feature = FEATURES_BY_KEY.get('zawa-uhd');
  const input = { buffer: Buffer.from('x'), filename: 'photo.jpg', mime: 'image/jpeg' };

  const ok = await runFeature(feature, input, {
    call: async () => 'https://example.test/result.jpg',
    fetchImpl: async () => new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } }),
  });
  assert.equal(ok.url, 'https://example.test/result.jpg');
  assert.equal(ok.mime, 'image/jpeg');
  assert.deepEqual(ok.buffer, jpeg);
  assert.equal(ok.size, jpeg.length);
  assert.equal(ok.tooLarge, undefined);

  await assert.rejects(
    runFeature(feature, input, { call: async () => '{"width":100}' }),
    /URL yang valid/,
  );

  const tooLarge = await runFeature(feature, input, {
    call: async () => 'https://example.test/big.jpg',
    fetchImpl: async () =>
      new Response(null, {
        headers: {
          'content-type': 'image/jpeg',
          'content-length': String(MAX_OUTPUT_BYTES + 1),
        },
      }),
  });
  assert.deepEqual(tooLarge, {
    url: 'https://example.test/big.jpg',
    tooLarge: true,
    size: MAX_OUTPUT_BYTES + 1,
    mime: 'image/jpeg',
  });

  await assert.rejects(
    runFeature(feature, input, {
      call: async () => 'https://example.test/fail.jpg',
      fetchImpl: async () => new Response('err', { status: 500 }),
    }),
    /HTTP 500/,
  );

  await assert.rejects(
    runFeature(feature, input, {
      call: async () => 'https://example.test/empty.jpg',
      fetchImpl: async () => new Response(Buffer.alloc(0)),
    }),
    /Hasil AI kosong/,
  );
});
