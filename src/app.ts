import { EventEmitter } from 'node:events';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { loadConfig } from './config.js';
import type { Config } from './config.js';
import { Operations, RecentMessages } from './operations.js';
import { sessionLock, privateDir } from './storage.js';
import type { Paths } from './storage.js';
import { AnimatedStickerEngine } from './stickers/animated-sticker-engine.js';
import { removeBackground } from './stickers/background-removal.js';
import { StickerEngine } from './stickers/sticker-engine.js';
import { MessageHandler } from './whatsapp/message-handler.js';
import { WhatsAppSessionManager } from './whatsapp/session-manager.js';

export class App {
  readonly events = new EventEmitter();
  private revision = 0;
  readonly messages: MessageHandler;
  readonly session: WhatsAppSessionManager;
  private operational: boolean;
  private closing?: Promise<void>;

  private constructor(
    readonly paths: Paths,
    readonly config: Config,
    readonly operations: Operations,
    private readonly recent: RecentMessages,
    private readonly unlock: () => Promise<void>,
    operation: boolean,
  ) {
    this.operational = operation && config.autoStart;
    const staticEngine = new StickerEngine((buffer, signal) =>
      removeBackground(paths.background, buffer, signal),
    );
    const animated = new AnimatedStickerEngine(paths.cache);
    this.messages = new MessageHandler(
      config,
      recent,
      operations,
      async (input, options, cfg, signal) =>
        options.gif
          ? animated.convert(input, options, cfg, signal)
          : { buffer: await staticEngine.convert(input, options, cfg, signal) },
      this.changed,
    );
    let last: string | undefined;
    this.session = new WhatsAppSessionManager(paths.auth, config, recent, () => {
      const { status, ready, issue } = this.session;
      if (ready && this.operational && !this.messages.running) this.messages.resume();
      if (!ready && this.messages.running) this.messages.pause();
      if (last !== status) {
        last = status;
        this.operations.record({
          operation: 'sessão',
          status: issue && issue.code !== 'loginRequired' ? 'ERRO' : 'INFO',
          detail: issue?.message ?? status,
        });
      }
      this.changed();
    });
    this.session.onMessage = (incoming) => this.messages.receive(incoming);
  }

  static async open(paths: Paths, stdout: boolean, operation = true) {
    let app: App | undefined;
    const unlock = await sessionLock(paths);
    try {
      await Promise.all([paths.config, paths.state, paths.cache].map(privateDir));
      for (const entry of await readdir(paths.cache, { withFileTypes: true })) {
        if (entry.isDirectory() && /^animation-[\w-]+$/.test(entry.name)) {
          await rm(join(paths.cache, entry.name), { recursive: true, force: true });
        }
      }
      const config = await loadConfig(paths.settings);
      const recent = await RecentMessages.open(paths.recent);
      const operations = await Operations.open(paths.operations, config, stdout, () => app?.changed());
      app = new App(paths, config, operations, recent, unlock, operation);
      return app;
    } catch (error) {
      await unlock();
      throw error;
    }
  }

  get enabled() {
    return this.operational;
  }

  readonly changed = () => {
    this.revision++;
    this.events.emit('change');
  };
  readonly subscribe = (callback: () => void) => {
    this.events.on('change', callback);
    return () => {
      this.events.off('change', callback);
    };
  };
  readonly snapshot = () => this.revision;

  toggle() {
    this.operational = !this.operational;
    if (this.operational && this.session.ready) this.messages.resume();
    else this.messages.pause();
    this.changed();
  }

  close() {
    this.closing ??= this.shutdown();
    return this.closing;
  }

  private async shutdown() {
    // Interrompe novos pedidos antes de aguardar o socket e a persistência.
    const workers = await Promise.allSettled([this.messages.close(), this.session.close()]);
    try {
      await Promise.all([this.recent.flush(), this.operations.flush()]);
      const failure = workers.find((result) => result.status === 'rejected');
      if (failure) throw failure.reason;
    } finally {
      await this.unlock();
    }
  }
}
