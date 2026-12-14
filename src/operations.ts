import { createHash } from 'node:crypto';
import { z } from 'zod';
import pino from 'pino';
import type { Config } from './config.js';
import { FigError } from './errors.js';
import { readJSON, writeJSON } from './storage.js';

const eventSchema = z.strictObject({
  at: z.number().int().nonnegative(),
  operation: z.enum(['sessão', 'pedido', 'figurinha', 'comando', 'fila']),
  status: z.enum(['OK', 'INFO', 'ERRO']),
  format: z.enum(['WebP', 'WebP animado']).optional(),
  bytes: z.number().int().nonnegative().optional(),
  ms: z.number().int().nonnegative().optional(),
  detail: z
    .string()
    .max(240)
    .regex(/^[^\p{C}]+$/u)
    .optional(),
});
export type Activity = z.infer<typeof eventSchema>;

const statsSchema = z.strictObject({
  stickers: z.number().nonnegative(),
  animated: z.number().nonnegative(),
  failed: z.number().nonnegative(),
  bytes: z.number().nonnegative(),
  ms: z.number().nonnegative(),
});
const operationSchema = z.strictObject({ stats: statsSchema, events: z.array(eventSchema).max(120) });

export class Operations {
  private pending = Promise.resolve();
  private damaged = false;
  private readonly logger;
  readonly started = Date.now();

  private constructor(
    private readonly path: string,
    readonly config: Config,
    readonly state: z.infer<typeof operationSchema>,
    stdout: boolean,
    private readonly changed: () => void,
  ) {
    this.logger = pino({ level: stdout ? config.logLevel : 'silent', base: undefined });
  }

  static async open(path: string, config: Config, stdout = false, changed = () => {}) {
    const raw = await readJSON(path);
    const stored = operationSchema.safeParse(raw);
    if (raw !== undefined && !stored.success) throw new FigError('storage');
    return new Operations(
      path,
      config,
      stored.success
        ? stored.data
        : {
            events: [],
            stats: { stickers: 0, animated: 0, failed: 0, bytes: 0, ms: 0 },
          },
      stdout,
      changed,
    );
  }

  record(info: Omit<Activity, 'at'>) {
    const event = eventSchema.parse({ at: Date.now(), ...info });
    const { stats, events } = this.state;
    if (event.operation === 'figurinha') {
      if (event.status === 'ERRO') stats.failed++;
      if (event.status === 'OK') {
        stats.stickers++;
        if (event.format === 'WebP animado') stats.animated++;
        stats.bytes += event.bytes ?? 0;
        stats.ms += event.ms ?? 0;
      }
    }
    const level = event.status === 'ERRO' ? 'warn' : event.operation === 'pedido' ? 'debug' : 'info';
    if (
      (this.config.logLevel !== 'warn' || level === 'warn') &&
      (level !== 'debug' || this.config.logLevel === 'debug')
    ) {
      events.push(event);
      if (events.length > 120) events.shift();
    }
    this.logger[level](event);
    const snapshot = structuredClone(this.state);
    this.pending = this.pending
      .then(() => writeJSON(this.path, snapshot))
      .catch(() => {
        this.damaged = true;
        this.changed();
      });
    this.changed();
  }

  get storageFailed() {
    return this.damaged;
  }
  flush() {
    return this.pending;
  }
}

const ttl = 24 * 60 * 60 * 1000;
const maxIds = 2048;
const idSchema = z
  .array(z.tuple([z.string().regex(/^[a-f0-9]{64}$/), z.number().int().nonnegative()]))
  .max(maxIds);

export class RecentMessages {
  private pending = Promise.resolve();
  private constructor(
    private readonly path: string,
    private readonly ids: Map<string, number>,
  ) {}

  static async open(path: string) {
    const value = await readJSON(path);
    const result = idSchema.safeParse(value === undefined ? [] : value);
    if (!result.success) throw new FigError('storage');
    return new RecentMessages(path, new Map(result.data));
  }

  claim(id: string): Promise<void> | undefined {
    const now = Date.now();
    const key = createHash('sha256').update(id).digest('hex');
    if ((this.ids.get(key) ?? 0) > now) return;
    for (const [saved, expires] of this.ids) {
      if (expires <= now) this.ids.delete(saved);
    }
    this.ids.set(key, now + ttl);
    while (this.ids.size > maxIds) this.ids.delete(this.ids.keys().next().value!);
    const snapshot = [...this.ids];
    this.pending = this.pending.catch(() => {}).then(() => writeJSON(this.path, snapshot));
    return this.pending;
  }

  flush() {
    return this.pending;
  }
}
