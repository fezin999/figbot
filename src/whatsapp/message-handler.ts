import type { StickerOptions } from '../commands/parser.js';
import { help, parseCommand } from '../commands/parser.js';
import type { Config } from '../config.js';
import { classify, FigError } from '../errors.js';
import type { Operations, RecentMessages } from '../operations.js';
import { download, inspect } from './media.js';
import type { Media } from './media.js';
import type { Incoming } from './session-manager.js';

type Processor = (
  input: Buffer,
  options: StickerOptions,
  config: Config,
  signal: AbortSignal,
) => Promise<{ buffer: Buffer; trimmed?: boolean }>;
type Task = (signal: AbortSignal) => Promise<void>;
type Intent = { options: StickerOptions; until: number; timer: ReturnType<typeof setTimeout> };

export class MessageHandler {
  private pending?: Intent;
  private jobs: Task[] = [];
  private overflow?: Task;
  private controller?: AbortController;
  private worker?: Promise<void>;
  private cutoff = 0;
  private paused = true;

  constructor(
    private readonly config: Config,
    private readonly recent: RecentMessages,
    private readonly activity: Operations,
    private readonly convert: Processor,
    private readonly changed: () => void,
    private readonly fetchMedia = download,
  ) {}

  get depth() {
    return this.jobs.length;
  }
  get busy() {
    return !!this.worker;
  }
  get running() {
    return !this.paused;
  }
  get waiting() {
    return this.pending?.until;
  }

  resume() {
    this.cutoff = Math.floor(Date.now() / 1000);
    this.paused = false;
    this.changed();
  }

  pause() {
    this.paused = true;
    this.jobs = [];
    this.overflow = undefined;
    this.clearIntent();
    this.controller?.abort(new FigError('cancelled'));
    this.changed();
  }

  private clearIntent() {
    const pending = this.pending;
    clearTimeout(pending?.timer);
    this.pending = undefined;
    if (pending) this.changed();
    return pending;
  }

  private waitForImage(options: StickerOptions) {
    const duration = this.config.pendingSeconds * 1000;
    const timer = setTimeout(() => this.clearIntent(), duration);
    timer.unref();
    this.pending = { options, until: Date.now() + duration, timer };
    this.changed();
  }

  receive(incoming: Incoming) {
    const { message, guard } = incoming;
    const id = message.key.id;
    if (this.paused || !id || !/^[A-Za-z0-9_-]{1,128}$/.test(id) || !guard.destination(message)) return;
    const timestamp = Number(message.messageTimestamp);
    if (!Number.isSafeInteger(timestamp) || timestamp < this.cutoff) return;
    const content = inspect(message, guard);
    if (!content) return;
    const cmd = parseCommand(content.text, this.config.prefix);
    const attached = content.attached;
    const pending = this.pending && this.pending.until > Date.now() ? this.pending : undefined;
    if (!cmd && !(attached && pending)) return;
    if (this.jobs.length >= this.config.queue && cmd?.name !== 'cancel') {
      // Uma única notificação de sobrecarga, sem enfileirar outro trabalho de mídia.
      if (!this.overflow) {
        const persisted = this.recent.claim(id);
        if (persisted) {
          void persisted.catch(() => {});
          this.activity.record({
            operation: 'fila',
            status: 'ERRO',
            detail: new FigError('queue').message,
          });
          this.overflow = this.reply(incoming, persisted, new FigError('queue').message);
        }
      }
      return;
    }
    const accepted = this.recent.claim(id);
    if (!accepted) return;
    // Evita rejeição pendente caso a pausa descarte o trabalho antes que ele comece.
    void accepted.catch(() => {});
    switch (cmd?.name) {
      case 'cancel': {
        const cancelled = this.clearIntent();
        if (this.jobs.length < this.config.queue) {
          this.enqueue(
            this.reply(incoming, accepted, cancelled ? 'Espera cancelada.' : 'Nenhuma imagem pendente.'),
          );
        }
        return;
      }
      case 'help':
        return this.enqueue(this.reply(incoming, accepted, help(this.config.prefix)));
      case 'ping':
        return this.enqueue(
          this.reply(
            incoming,
            accepted,
            `FigBot ativo · ${Math.floor((Date.now() - this.activity.started) / 1000)} s · fila ${this.depth}.`,
          ),
        );
      case 'invalid':
        return this.enqueue(
          this.reply(incoming, accepted, `Opções inválidas. Use ${this.config.prefix}help.`),
        );
      case 'fig': {
        this.clearIntent();
        const media = attached ?? content.quoted;
        if (media)
          return this.enqueue((signal) => this.sticker(incoming, accepted, media, cmd.options, signal));
        if (content.hasQuote)
          return this.enqueue(this.reply(incoming, accepted, new FigError('missing').message));
        this.waitForImage(cmd.options);
        return this.enqueue(
          this.reply(
            incoming,
            accepted,
            `Envie a mídia em até ${this.config.pendingSeconds} s. Use ${this.config.prefix}cancel para cancelar.`,
          ),
        );
      }
      default:
        if (pending && attached) {
          if (!pending.options.gif && attached.kind === 'video') return;
          this.clearIntent();
          this.enqueue((signal) => this.sticker(incoming, accepted, attached, pending.options, signal));
        }
    }
  }

  private reply(incoming: Incoming, persisted: Promise<void>, text: string): Task {
    return async (signal) => {
      await persisted.catch(() => {
        throw new FigError('storage');
      });
      signal.throwIfAborted();
      try {
        await incoming.reply({ text }, signal);
        this.activity.record({
          operation: 'comando',
          status: 'OK',
          detail: 'Resposta de texto enviada',
        });
      } catch (error) {
        signal.throwIfAborted();
        throw classify(error, 'send');
      }
    };
  }

  private next() {
    const task = this.jobs.shift() ?? this.overflow;
    if (task === this.overflow) this.overflow = undefined;
    return task;
  }

  private enqueue(job: Task) {
    this.jobs.push(job);
    if (!this.worker) {
      this.worker = Promise.resolve()
        .then(async () => {
          for (let job = this.next(); job; job = this.next()) {
            this.controller = new AbortController();
            this.changed();
            try {
              await job(this.controller.signal);
            } catch (error) {
              this.activity.record({
                operation: 'comando',
                status: 'ERRO',
                detail: classify(error, 'storage').message,
              });
            }
          }
        })
        .finally(() => {
          this.worker = undefined;
          this.controller = undefined;
          this.changed();
        });
    }
    this.changed();
  }

  private async sticker(
    incoming: Incoming,
    persisted: Promise<void>,
    media: Media,
    options: StickerOptions,
    parent: AbortSignal,
  ) {
    const started = performance.now();
    const limit = options.gif ? this.config.videoMB : this.config.imageMB;
    const signal = AbortSignal.any([parent, AbortSignal.timeout(this.config.timeoutSeconds * 1000)]);
    const format = options.gif ? 'WebP animado' : 'WebP';
    this.activity.record({ operation: 'pedido', status: 'INFO', format });
    let result: Awaited<ReturnType<Processor>>;
    try {
      await persisted.catch(() => {
        throw new FigError('storage');
      });
      signal.throwIfAborted();
      if (media.kind === 'video' && !options.gif) throw new FigError('format');
      if (!incoming.guard.destination(incoming.message)) throw new FigError('cancelled');
      const original = await this.fetchMedia(media, limit * 1_000_000, signal).catch((error) => {
        throw classify(error, 'expired');
      });
      result = await this.convert(original, options, { ...this.config }, signal);
      signal.throwIfAborted();
    } catch (error) {
      const failure = parent.aborted
        ? new FigError('cancelled')
        : signal.aborted
          ? new FigError('timeout')
          : classify(error, 'corrupt');
      this.activity.record({
        operation: 'figurinha',
        status: 'ERRO',
        format,
        ms: Math.round(performance.now() - started),
        detail: failure.message,
      });
      if (failure.code !== 'storage' && failure.code !== 'cancelled' && !parent.aborted) {
        await this.reply(
          incoming,
          persisted,
          'Não consegui criar a figurinha. ' + failure.message,
        )(parent);
      }
      return;
    }
    try {
      await incoming.reply(
        { sticker: result.buffer, isAnimated: options.gif, width: 512, height: 512 },
        signal,
      );
    } catch {
      this.activity.record({
        operation: 'figurinha',
        status: 'ERRO',
        format,
        ms: Math.round(performance.now() - started),
        detail: new FigError('send').message,
      });
      return;
    }
    this.activity.record({
      operation: 'figurinha',
      status: 'OK',
      format,
      ms: Math.round(performance.now() - started),
      bytes: result.buffer.length,
    });
    if (result.trimmed && !parent.aborted) {
      await this.reply(incoming, persisted, 'Usei os primeiros 10 segundos da mídia.')(parent);
    }
  }

  async close() {
    this.pause();
    await this.worker;
  }
}
