import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Config } from '../config.js';
import type { StickerOptions } from '../commands/parser.js';
import { classify, FigError } from '../errors.js';
import { privateDir } from '../storage.js';
import { subprocess } from '../subprocess.js';
import { animatedBudget, attachPack, validateSticker } from './webp.js';

const seconds = 10;
const pixelLimit = 8_500_000;
const inputFormats = ['gif', 'mov', 'webp_anim'] as const;

function detect(input: Buffer): (typeof inputFormats)[number] {
  if (/^GIF8[79]a$/.test(input.toString('ascii', 0, 6))) return 'gif';
  if (input.toString('ascii', 4, 8) === 'ftyp') return 'mov';
  if (
    input.toString('ascii', 0, 4) === 'RIFF' &&
    input.toString('ascii', 8, 16) === 'WEBPVP8X' &&
    (input[20] ?? 0) & 2
  )
    return 'webp_anim';
  throw new FigError('format');
}

export class AnimatedStickerEngine {
  constructor(private readonly cache: string) {}

  async convert(input: Buffer, options: StickerOptions, config: Config, signal: AbortSignal) {
    if (input.length > config.videoMB * 1_000_000) throw new FigError('large');
    const format = detect(input);
    await privateDir(this.cache);
    const dir = await mkdtemp(join(this.cache, 'animation-'));
    try {
      return await this.transcode(input, dir, format, options, config, signal);
    } catch (error) {
      signal.throwIfAborted();
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new FigError('ffmpeg');
      throw classify(error, 'corrupt');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  private async transcode(
    input: Buffer,
    dir: string,
    format: ReturnType<typeof detect>,
    options: StickerOptions,
    config: Config,
    signal: AbortSignal,
  ) {
    const path = join(dir, 'input');
    await writeFile(path, input, { mode: 0o600 });
    const inputArgs = [
      '-max_pixels',
      String(Math.min(config.megapixels * 1_000_000, pixelLimit)),
      '-max_alloc',
      '134217728',
      '-protocol_whitelist',
      'file',
      '-f',
      format,
      ...(format === 'mov' ? ['-enable_drefs', '0'] : []),
      '-i',
      path,
    ];
    const probe = JSON.parse(
      (
        await subprocess(
          'ffprobe',
          [
            '-v',
            'error',
            ...inputArgs,
            '-select_streams',
            'v:0',
            '-show_entries',
            'stream=width,height,duration:format=duration',
            '-of',
            'json',
          ],
          { signal, maxOutput: 32_000 },
        )
      ).toString(),
    ) as {
      streams?: { width: number; height: number; duration?: string }[];
      format?: { duration?: string };
    };
    const video = probe.streams?.[0];
    if (!video?.width || !video.height) throw new FigError('corrupt');
    if (video.width * video.height > Math.min(config.megapixels * 1_000_000, pixelLimit))
      throw new FigError('large');

    // Um quadro amostrado além do corte detecta truncamento também quando o contêiner omite a duração.
    let duration = Number(video.duration ?? probe.format?.duration);
    if (!Number.isFinite(duration)) {
      const timing = await subprocess(
        'ffmpeg',
        [
          '-nostdin',
          '-v',
          'error',
          '-threads',
          '1',
          ...inputArgs,
          '-map',
          '0:v:0',
          '-an',
          '-filter_threads',
          '1',
          '-vf',
          'fps=10,scale=16:16',
          '-t',
          '10.2',
          '-f',
          'framehash',
          'pipe:1',
        ],
        { signal, maxOutput: 32_000 },
      );
      duration =
        timing
          .toString()
          .split('\n')
          .filter((line) => /^0,/.test(line)).length / 10;
    }
    const fit =
      options.crop || config.fit === 'crop'
        ? 'scale=512:512:force_original_aspect_ratio=increase:reset_sar=1,crop=512:512'
        : 'scale=512:512:force_original_aspect_ratio=decrease:reset_sar=1,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0';
    const preferred = options.hd ? 95 : config.quality;
    for (const [fps, quality] of [
      [15, preferred],
      [15, Math.min(preferred - 5, 65)],
      [12, Math.min(preferred - 10, 54)],
      [10, 40],
      [8, 30],
    ] as const) {
      const output = await subprocess(
        'ffmpeg',
        [
          '-nostdin',
          '-v',
          'error',
          '-threads',
          '1',
          ...inputArgs,
          '-map',
          '0:v:0',
          '-an',
          '-sn',
          '-dn',
          '-t',
          String(seconds),
          '-filter_threads',
          '1',
          '-vf',
          `fps=${fps},format=rgba,${fit}`,
          '-c:v',
          'libwebp_anim',
          '-threads',
          '1',
          '-loop',
          '0',
          '-compression_level',
          '4',
          '-quality',
          String(quality),
          '-f',
          'webp',
          'pipe:1',
        ],
        { signal, maxOutput: 12_000_000 },
      );
      if (output.length > animatedBudget || output.length < 30) continue;
      // O muxer escreve RIFF com tamanho indefinido ao usar pipe. attachPack normaliza o tamanho.
      const packed = attachPack(output, config);
      if (packed.length > animatedBudget) continue;
      try {
        await validateSticker(packed, true, signal);
        return { buffer: packed, trimmed: duration > seconds };
      } catch {
        signal.throwIfAborted();
      }
    }
    throw new FigError('compress');
  }
}
