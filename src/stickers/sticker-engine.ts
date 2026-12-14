import sharp from 'sharp';
import type { Config } from '../config.js';
import type { StickerOptions } from '../commands/parser.js';
import { classify, FigError } from '../errors.js';
import { attachPack, side, staticBudget, validateSticker } from './webp.js';

export type BackgroundRemoval = (input: Buffer, signal: AbortSignal) => Promise<Buffer>;

export class StickerEngine {
  constructor(private readonly removeBackground?: BackgroundRemoval) {}

  async convert(input: Buffer, options: StickerOptions, config: Config, signal: AbortSignal) {
    if (input.length > config.imageMB * 1_000_000) throw new FigError('large');
    const jpeg = input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff;
    const png = input.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const webp = input.toString('ascii', 0, 4) === 'RIFF' && input.toString('ascii', 8, 12) === 'WEBP';
    if (!jpeg && !png && !webp) throw new FigError('format');
    try {
      return await this.process(input, options, config, signal, jpeg ? 'jpeg' : png ? 'png' : 'webp');
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof Error && /pixel limit/i.test(error.message)) throw new FigError('large');
      throw classify(error, 'corrupt');
    }
  }

  private async process(
    input: Buffer,
    options: StickerOptions,
    config: Config,
    signal: AbortSignal,
    expected: string,
  ) {
    signal.throwIfAborted();
    const timeout = { seconds: config.timeoutSeconds };
    const original = sharp(input, {
      limitInputPixels: config.megapixels * 1_000_000,
      failOn: 'warning',
    }).timeout(timeout);
    const meta = await original.metadata();
    if (meta.format !== expected || (meta.pages ?? 1) > 1) throw new FigError('format');
    const fit = options.crop || config.fit === 'crop' ? 'cover' : 'contain';
    const background = { r: 0, g: 0, b: 0, alpha: 0 };

    let source = original.autoOrient().toColourspace('srgb').ensureAlpha();
    if (options.rm) {
      if (!this.removeBackground) throw new FigError('background');
      const normalized = await source
        .resize(1536, 1536, { fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
      source = sharp(await this.removeBackground(normalized, signal), {
        limitInputPixels: 1536 * 1536,
      }).timeout(timeout);
    }
    const pixels = await source.resize(side, side, { fit, background }).raw().toBuffer();
    const raw = { width: side, height: side, channels: 4 as const };
    const preferred = options.hd ? 100 : config.quality;
    const floor = options.hd ? 35 : 30;
    for (const resolution of [512, 440, 360, 288, 224]) {
      signal.throwIfAborted();
      // Reduz detalhe sob pressão de tamanho e restaura a geometria, incluindo a área transparente.
      const prepared = resolution === side ? pixels : await this.reduce(pixels, resolution);
      let best: Buffer | undefined;
      const encode = async (quality: number, lossless = false) => {
        signal.throwIfAborted();
        const encoded = await sharp(prepared, { raw })
          .timeout(timeout)
          .webp({ quality, lossless, alphaQuality: 100, effort: 4, smartSubsample: true })
          .toBuffer();
        const packed = attachPack(encoded, config);
        return packed.length <= staticBudget ? packed : undefined;
      };
      if (resolution === side) best = await encode(preferred, true);
      best ??= await encode(preferred);
      if (!best) {
        let low = floor;
        let high = preferred - 1;
        for (let attempt = 0; low <= high && attempt < 8; attempt++) {
          const quality = Math.floor((low + high) / 2);
          const candidate = await encode(quality);
          if (candidate) {
            best = candidate;
            low = quality + 1;
          } else high = quality - 1;
        }
      }
      if (best) {
        await validateSticker(best, false, signal);
        return best;
      }
    }
    throw new FigError('compress');
  }

  private async reduce(pixels: Buffer, resolution: number) {
    const channels = 4 as const;
    const small = await sharp(pixels, { raw: { width: side, height: side, channels } })
      .resize(resolution, resolution)
      .raw()
      .toBuffer();
    const softened = await sharp(small, { raw: { width: resolution, height: resolution, channels } })
      .resize(side, side)
      .raw()
      .toBuffer();
    // Conserva exatamente a máscara do canvas, mesmo após a redução de detalhe.
    for (let i = 3; i < pixels.length; i += 4) softened[i] = pixels[i] ?? 0;
    return softened;
  }
}
