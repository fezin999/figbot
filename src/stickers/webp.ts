import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { Config } from '../config.js';
import { FigError } from '../errors.js';

export const side = 512;
export const staticBudget = 100_000;
export const animatedBudget = 500_000;

function chunk(tag: string, content: Buffer) {
  const result = Buffer.alloc(8 + content.length + (content.length % 2));
  result.write(tag);
  result.writeUInt32LE(content.length, 4);
  content.copy(result, 8);
  return result;
}

export function attachPack(webp: Buffer, config: Config) {
  const payload = Buffer.from(
    JSON.stringify({
      'sticker-pack-id': createHash('sha256')
        .update(JSON.stringify([config.pack, config.author]))
        .digest('hex'),
      'sticker-pack-name': config.pack,
      'sticker-pack-publisher': config.author,
    }),
  );
  const tiff = Buffer.alloc(26);
  tiff.write('II');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x5741, 10);
  tiff.writeUInt16LE(7, 12);
  tiff.writeUInt32LE(payload.length, 14);
  tiff.writeUInt32LE(tiff.length, 18);

  const extended = webp.toString('ascii', 12, 16) === 'VP8X';
  const features = extended ? Buffer.from(webp.subarray(20, 30)) : Buffer.alloc(10);
  // VP8L embute o bit de alpha no cabeçalho de pixels. VP8X já traz os flags da animação.
  const losslessAlpha = webp.toString('ascii', 12, 16) === 'VP8L' && (webp[24] ?? 0) & 0x10;
  features[0] = (features[0] ?? 0) | 0x08 | (losslessAlpha ? 0x10 : 0);
  features.writeUIntLE(side - 1, 4, 3);
  features.writeUIntLE(side - 1, 7, 3);
  const result = Buffer.concat([
    webp.subarray(0, 12),
    chunk('VP8X', features),
    webp.subarray(extended ? 30 : 12),
    chunk('EXIF', Buffer.concat([tiff, payload])),
  ]);
  result.writeUInt32LE(result.length - 8, 4);
  return result;
}

export async function validateSticker(buffer: Buffer, animated: boolean, signal: AbortSignal) {
  signal.throwIfAborted();
  if (buffer.length > (animated ? animatedBudget : staticBudget)) throw new FigError('compress');
  const source = sharp(buffer, {
    animated,
    limitInputPixels: side * side * 160,
    failOn: 'error',
  }).timeout({ seconds: 10 });
  const meta = await source.metadata();
  const frames = meta.pages ?? 1;
  if (
    meta.format !== 'webp' ||
    meta.width !== side ||
    (meta.pageHeight ?? meta.height) !== side ||
    (animated ? frames < 2 || frames > 151 : frames !== 1)
  )
    throw new FigError('compress');
  if (
    animated &&
    (meta.loop !== 0 ||
      meta.delay?.length !== frames ||
      meta.delay.some((delay) => delay < 8) ||
      meta.delay.reduce((sum, delay) => sum + delay, 0) > 10_000)
  )
    throw new FigError('compress');
  await source.stats(); // Materializa a decodificação dos pixels, inclusive dos quadros animados.
  signal.throwIfAborted();
}
