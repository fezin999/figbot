import { z } from 'zod';
import { readJSON, writeJSON } from './storage.js';

export const settings = {
  prefix: z
    .string()
    .regex(/^[!#$%&*+.?@^~]{1,4}$/)
    .default('!'),
  pack: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[^\p{C}]+$/u)
    .default('FigBot'),
  author: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[^\p{C}]+$/u)
    .default('FigBot'),
  fit: z.enum(['contain', 'crop']).default('contain'),
  quality: z.number().int().min(50).max(95).default(84),
  imageMB: z.number().int().min(1).max(20).default(20),
  videoMB: z.number().int().min(1).max(30).default(30),
  megapixels: z.number().int().min(1).max(40).default(24),
  timeoutSeconds: z.number().int().min(5).max(180).default(60),
  queue: z.number().int().min(1).max(10).default(10),
  pendingSeconds: z.number().int().min(5).max(300).default(60),
  reconnect: z.boolean().default(true),
  autoStart: z.boolean().default(true),
  logLevel: z.enum(['info', 'warn', 'debug']).default('info'),
};

export const configSchema = z.strictObject(settings);
export type Config = z.infer<typeof configSchema>;
export const defaults = configSchema.parse({});

export async function loadConfig(path: string): Promise<Config> {
  const value = await readJSON(path);
  return configSchema.parse(value === undefined ? {} : value);
}

export async function setConfig<K extends keyof Config>(
  path: string,
  config: Config,
  key: K,
  value: string,
) {
  const previous = config[key];
  const candidate =
    typeof previous === 'number'
      ? Number(value)
      : typeof previous === 'boolean' && /^(true|false)$/.test(value)
        ? value === 'true'
        : value;
  const next = configSchema.parse({ ...config, [key]: candidate });
  await writeJSON(path, next);
  Object.assign(config, next);
}
