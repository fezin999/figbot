import { randomBytes } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, test } from 'vitest';
import { defaults } from '../src/config.js';
import { StickerEngine } from '../src/stickers/sticker-engine.js';
import { AnimatedStickerEngine } from '../src/stickers/animated-sticker-engine.js';
import { subprocess } from '../src/subprocess.js';

const engine = new StickerEngine();
const flags = { crop: false, hd: false, rm: false, gif: false };
const signal = () => AbortSignal.timeout(45_000);
const sample = (width: number, height: number) =>
  sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 250, g: 252, b: 255, alpha: 1 },
    },
  });
async function raw(input: Buffer) {
  return sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
}
const alpha = (pixels: Buffer, x: number, y: number) => pixels[(y * 512 + x) * 4 + 3];

describe('figurinhas estáticas', () => {
  test.each([
    [100, 100, 256, 256],
    [320, 160, 100, 128],
    [160, 320, 128, 100],
  ])('%s × %s preserva a proporção e o alpha', async (w, h, x, y) => {
    const result = await engine.convert(await sample(w, h).png().toBuffer(), flags, defaults, signal());
    const { data, info } = await raw(result);
    expect([info.width, info.height]).toEqual([512, 512]);
    expect(alpha(data, x!, y!)).toBe(255);
    expect(alpha(data, 0, 0)).toBe(w === h ? 255 : 0);
    if (w! > h!) {
      expect(alpha(data, 256, 127)).toBe(0);
      expect(alpha(data, 256, 383)).toBe(255);
    }
    if (w! < h!) {
      expect(alpha(data, 127, 256)).toBe(0);
      expect(alpha(data, 383, 256)).toBe(255);
    }
    expect(result.length).toBeLessThanOrEqual(100_000);
  });
  test('mantém branco da foto e alpha parcial do PNG, inclui metadados sem alterar pixels', async () => {
    const input = await sharp({
      create: {
        width: 256,
        height: 128,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 0.5 },
      },
    })
      .png()
      .toBuffer();
    const result = await engine.convert(input, flags, defaults, signal());
    const { data } = await raw(result);
    expect([...data.subarray((256 * 512 + 256) * 4, (256 * 512 + 256) * 4 + 4)]).toEqual([
      255, 255, 255, 128,
    ]);
    expect(alpha(data, 0, 0)).toBe(0);
    expect(
      (await sharp(result).metadata()).exif?.includes(Buffer.from('"sticker-pack-name":"FigBot"')),
    ).toBe(true);
  });
  test('orienta JPEG do EXIF e aceita WebP', async () => {
    const jpeg = await sample(200, 100).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const bytes = await engine.convert(jpeg, flags, defaults, signal());
    const { data } = await raw(bytes);
    expect(alpha(data, 0, 256)).toBe(0);
    expect(alpha(data, 256, 0)).toBe(255);
    await expect(
      engine.convert(await sample(64, 64).webp().toBuffer(), flags, defaults, signal()),
    ).resolves.toBeInstanceOf(Buffer);
  });
  test('crop preserva a geometria e preenche todas as bordas', async () => {
    const bytes = await engine.convert(
      await sample(300, 100).png().toBuffer(),
      { ...flags, crop: true },
      defaults,
      signal(),
    );
    const { data } = await raw(bytes);
    expect(alpha(data, 0, 0)).toBe(255);
    expect(alpha(data, 511, 511)).toBe(255);
  });
  test('valida formato, corrupção, limite de bytes, limite de pixels e disponibilidade do rm', async () => {
    await expect(
      engine.convert(Buffer.from('arquivo'), flags, defaults, signal()),
    ).rejects.toMatchObject({ code: 'format' });
    const png = await sample(1100, 1100).png().toBuffer();
    await expect(engine.convert(png.subarray(0, 22), flags, defaults, signal())).rejects.toMatchObject({
      code: 'corrupt',
    });
    await expect(
      engine.convert(Buffer.alloc(1_000_001), flags, { ...defaults, imageMB: 1 }, signal()),
    ).rejects.toMatchObject({ code: 'large' });
    await expect(
      engine.convert(png, flags, { ...defaults, megapixels: 1 }, signal()),
    ).rejects.toMatchObject({ code: 'large' });
    await expect(engine.convert(png, { ...flags, rm: true }, defaults, signal())).rejects.toMatchObject({
      code: 'background',
    });
  });
  test('compressão adaptativa sai do lossless com textura e preserva alpha', async () => {
    const input = await sharp(randomBytes(512 * 380 * 3), {
      raw: {
        width: 512,
        height: 380,
        channels: 3,
      },
    })
      .png()
      .toBuffer();
    const bytes = await engine.convert(input, { ...flags, hd: true }, defaults, signal());
    expect(bytes.length).toBeLessThanOrEqual(100_000);
    const { data } = await raw(bytes);
    expect(alpha(data, 1, 1)).toBe(0);
    expect(alpha(data, 256, 256)).toBe(255);
  });
});

const temporary = await mkdtemp(join(tmpdir(), 'figbot-anim-test-'));
afterAll(() => rm(temporary, { recursive: true, force: true }));
let ffmpeg = true;
try {
  await Promise.all(
    ['ffmpeg', 'ffprobe'].map((name) =>
      subprocess(name, ['-version'], { signal: AbortSignal.timeout(3000) }),
    ),
  );
} catch {
  ffmpeg = false;
}
describe.skipIf(!ffmpeg)('figurinhas animadas com FFmpeg', () => {
  test.each(['gif', 'mp4', 'webp'])(
    'converte %s com padding transparente e loop',
    async (format) => {
      const output =
        format === 'mp4'
          ? ['-c:v', 'mpeg4', '-movflags', 'frag_keyframe+empty_moov']
          : format === 'webp'
            ? ['-c:v', 'libwebp_anim', '-loop', '0']
            : [];
      const input = await subprocess(
        'ffmpeg',
        [
          '-v',
          'error',
          '-filter_threads',
          '1',
          '-f',
          'lavfi',
          '-i',
          'testsrc2=size=96x48:rate=12',
          '-t',
          '1',
          ...output,
          '-f',
          format,
          'pipe:1',
        ],
        { signal: signal() },
      );
      const { buffer, trimmed } = await new AnimatedStickerEngine(temporary).convert(
        input,
        { ...flags, gif: true },
        defaults,
        signal(),
      );
      expect(trimmed).toBe(false);
      const metadata = await sharp(buffer, { animated: true }).metadata();
      expect(metadata.pages).toBeGreaterThan(1);
      expect(metadata.pageHeight).toBe(512);
      expect(metadata.width).toBe(512);
      expect(metadata.loop).toBe(0);
      expect(buffer.length).toBeLessThanOrEqual(500_000);
      const { data } = await raw(buffer);
      expect(alpha(data, 0, 0)).toBe(0);
      expect(alpha(data, 256, 256)).toBe(255);
      expect(await readdir(temporary)).toEqual([]);
    },
    45_000,
  );
  test('limita o tempo a dez segundos e sinaliza recorte', async () => {
    const input = await subprocess(
      'ffmpeg',
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=48x48:rate=10',
        '-t',
        '11',
        '-c:v',
        'mpeg4',
        '-movflags',
        'frag_keyframe+empty_moov',
        '-f',
        'mp4',
        'pipe:1',
      ],
      { signal: signal() },
    );
    const result = await new AnimatedStickerEngine(temporary).convert(
      input,
      { ...flags, gif: true },
      defaults,
      signal(),
    );
    expect(result.trimmed).toBe(true);
    const { delay } = await sharp(result.buffer, { animated: true }).metadata();
    expect(delay?.reduce((sum, ms) => sum + ms, 0)).toBeLessThanOrEqual(10_000);
  }, 45_000);
});
