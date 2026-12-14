import makeWASocket, { Browsers, DisconnectReason, generateMessageIDV2 } from '@whiskeysockets/baileys';
import type {
  AuthenticationCreds,
  BaileysEventMap,
  ConnectionState,
  WAMessage,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import type { Config } from '../config.js';
import { classify, FigError } from '../errors.js';
import type { RecentMessages } from '../operations.js';
import { AuthStore } from './auth-store.js';
import { directJid, SelfChatGuard } from './self-chat-guard.js';

export type Status =
  | 'INITIALIZING'
  | 'DISCONNECTED'
  | 'WAITING_QR'
  | 'AUTHENTICATING'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'LOGGED_OUT'
  | 'ERROR'
  | 'SHUTTING_DOWN';
type Upsert = BaileysEventMap['messages.upsert'];
type Socket = Pick<
  ReturnType<typeof makeWASocket>,
  'ev' | 'end' | 'sendMessage' | 'logout' | 'user' | 'signalRepository'
>;
type Factory = (options: Parameters<typeof makeWASocket>[0]) => Socket;

interface Connection {
  socket: Socket;
  guard?: SelfChatGuard;
  synced: boolean;
  opened: boolean;
  cutoff: number;
  detach: () => void;
}

export type Reply =
  { text: string } | { sticker: Buffer; isAnimated: boolean; width: number; height: number };
export type Incoming = {
  message: WAMessage;
  guard: SelfChatGuard;
  reply: (payload: Reply, signal?: AbortSignal) => Promise<void>;
};

export class WhatsAppSessionManager {
  status: Status = 'INITIALIZING';
  issue?: FigError;
  qr?: string;
  onMessage?: (incoming: Incoming) => void;
  private current?: Connection;
  private generation = 0;
  private tail = Promise.resolve();
  private timer?: ReturnType<typeof setTimeout>;
  private attempts = 0;
  private stopping = false;
  private allowQR = false;
  private auth?: AuthStore;

  constructor(
    private readonly authPath: string,
    private readonly config: Config,
    private readonly recent: RecentMessages,
    private readonly changed: () => void,
    private readonly factory: Factory = makeWASocket,
    private readonly backoff = (attempt: number) =>
      Math.round(Math.min(60_000, 1000 * 2 ** (attempt - 1)) * (0.75 + Math.random() * 0.5)),
  ) {}

  get account() {
    return this.current?.guard?.masked ?? '—';
  }
  get ready() {
    return this.status === 'CONNECTED' && !!this.current?.guard && this.current.synced;
  }
  get paired() {
    return this.auth?.paired ?? false;
  }

  private serialize(task: () => Promise<void>) {
    const result = this.tail.then(task);
    this.tail = result.catch((error) => {
      if (!this.stopping) this.publish('ERROR', classify(error, 'connection'));
    });
    return result;
  }

  private publish(status: Status, issue?: FigError, qr?: string) {
    this.status = status;
    this.issue = issue;
    this.qr = qr;
    this.changed();
  }

  start(manualPairing = false) {
    return this.serialize(async () => {
      if (this.stopping) return;
      if (!manualPairing && this.status === 'LOGGED_OUT') throw new FigError('session');
      if (this.current && this.status === 'CONNECTED') return;
      this.allowQR = manualPairing;
      clearTimeout(this.timer);
      this.attempts = 0;
      await this.dispose();
      await this.connect();
    });
  }

  reconnect() {
    return this.serialize(async () => {
      if (this.stopping || this.status === 'LOGGED_OUT') return;
      this.allowQR = false;
      clearTimeout(this.timer);
      this.attempts = 0;
      this.publish('RECONNECTING');
      await this.dispose();
      await this.connect();
    });
  }

  private async connect() {
    if (this.stopping) return;
    let auth: AuthStore;
    try {
      auth = this.auth ??= await AuthStore.open(this.authPath);
    } catch {
      throw new FigError('storage');
    }
    if (!auth.paired && !this.allowQR) {
      this.publish('DISCONNECTED', new FigError('loginRequired'));
      return;
    }
    this.publish(this.attempts > 0 ? 'RECONNECTING' : 'AUTHENTICATING');
    const socket = this.factory({
      auth: auth.state,
      browser: Browsers.ubuntu('Chrome'),
      logger: pino({ level: 'silent' }),
      emitOwnEvents: false,
      syncFullHistory: false,
      connectTimeoutMs: 20_000,
      defaultQueryTimeoutMs: 20_000,
      shouldSyncHistoryMessage: () => false,
      shouldIgnoreJid: (jid) => {
        if (jid === 'server@c.us' || jid === '@s.whatsapp.net') return false;
        const candidate = directJid(jid);
        if (!candidate) return true;
        const me = auth.state.creds.me;
        return (
          !this.current?.guard?.owns(candidate) &&
          ![me?.id, me?.lid, me?.phoneNumber].some((id) => directJid(id) === candidate)
        );
      },
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false,
      enableRecentMessageCache: false,
      enableAutoSessionRecreation: false,
      appStateMacVerification: { patch: true, snapshot: true },
      getMessage: async () => undefined,
    });
    this.generation++;
    const active: Connection = { socket, synced: false, opened: false, cutoff: 0, detach: () => {} };
    const update = (event: Partial<ConnectionState>) => {
      if (this.current !== active || this.stopping) return;
      if (event.connection === 'close') {
        active.opened = false;
        active.guard = undefined;
        active.synced = false;
        this.changed();
      }
      void this.serialize(() => this.update(active, event)).catch(() => {});
    };
    const credentials = (event: Partial<AuthenticationCreds>) => {
      if (this.current !== active) return;
      if (active.opened && event.me) {
        active.guard = undefined;
        void this.serialize(() => this.resolve(active)).catch(() => {});
      }
      void auth.update(event).catch(() => {
        void this.serialize(async () => {
          if (this.current !== active) return;
          await this.dispose().catch(() => {});
          this.publish('ERROR', new FigError('storage'));
        }).catch(() => {});
      });
    };
    const mapping = () => {
      if (active.opened) {
        active.guard = undefined;
        void this.serialize(() => this.resolve(active)).catch(() => {});
      }
    };
    const incoming = (event: Upsert) => {
      if (
        this.current !== active ||
        !this.ready ||
        !active.guard ||
        !active.opened ||
        event.type !== 'notify' ||
        event.requestId ||
        this.stopping
      )
        return;
      for (const message of event.messages) {
        const timestamp = Number(message.messageTimestamp);
        if (
          !message.key ||
          !Number.isSafeInteger(timestamp) ||
          timestamp < active.cutoff ||
          timestamp > Math.floor(Date.now() / 1000) + 30 ||
          !active.guard.destination(message)
        )
          continue;
        this.onMessage?.({
          message,
          guard: active.guard,
          reply: (payload, signal) => this.send(active, message, payload, signal),
        });
      }
    };
    active.detach = () => {
      socket.ev.off('connection.update', update);
      socket.ev.off('creds.update', credentials);
      socket.ev.off('messages.upsert', incoming);
      socket.ev.off('lid-mapping.update', mapping);
    };
    this.current = active;
    socket.ev.on('connection.update', update);
    socket.ev.on('creds.update', credentials);
    socket.ev.on('messages.upsert', incoming);
    socket.ev.on('lid-mapping.update', mapping);
  }

  private async resolve(active: Connection) {
    if (this.current !== active || !active.opened) return;
    const me = this.auth?.state.creds.me;
    const user = active.socket.user;
    const guard = await SelfChatGuard.resolve(
      [me?.id, me?.lid, me?.phoneNumber, user?.id, user?.lid, user?.phoneNumber],
      active.socket.signalRepository.lidMapping,
    );
    if (active.opened && this.current === active) {
      active.guard = guard;
      if (guard.masked === '—') this.publish('ERROR', new FigError('session'));
      else this.publish('CONNECTED');
    }
  }

  private async update(active: Connection, event: Partial<ConnectionState>) {
    if (active !== this.current || this.stopping) return;
    if (event.receivedPendingNotifications) {
      active.synced = true;
      active.cutoff = Math.floor(Date.now() / 1000);
      this.changed();
    }
    if (event.qr) {
      if (!this.allowQR) {
        await this.dispose();
        await this.auth?.clear();
        this.auth = undefined;
        this.publish('LOGGED_OUT', new FigError('session'));
      } else this.publish('WAITING_QR', undefined, event.qr);
    }
    if (event.isNewLogin) this.publish('AUTHENTICATING');
    if (event.connection === 'open') {
      await this.auth?.flush();
      active.opened = true;
      active.cutoff = Math.max(active.cutoff, Math.floor(Date.now() / 1000));
      this.attempts = 0;
      this.allowQR = false;
      await this.resolve(active);
    }
    if (event.connection !== 'close') return;
    const error = event.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined;
    const reason = error?.output?.statusCode;
    const wasPairing = this.status === 'WAITING_QR' && !this.paired;
    await this.dispose();
    if (reason === DisconnectReason.loggedOut || reason === DisconnectReason.multideviceMismatch) {
      await this.auth?.clear();
      this.auth = undefined;
      this.publish('LOGGED_OUT', new FigError('session'));
    } else if (reason === DisconnectReason.forbidden || reason === DisconnectReason.connectionReplaced) {
      this.publish('ERROR', new FigError('session'));
    } else if (reason === DisconnectReason.restartRequired && this.paired && this.attempts < 7) {
      this.attempts++;
      await this.connect();
    } else if (wasPairing) {
      this.publish('DISCONNECTED', new FigError('qr'));
    } else if (this.config.reconnect && this.paired && this.attempts < 7) {
      this.publish('RECONNECTING', new FigError('connection'));
      const ticket = this.generation;
      this.timer = setTimeout(() => {
        void this.serialize(async () => {
          if (this.generation === ticket) await this.connect();
        }).catch(() => {});
      }, this.backoff(++this.attempts));
    } else {
      this.publish('ERROR', new FigError('connection'));
    }
  }

  private async send(active: Connection, source: WAMessage, payload: Reply, signal?: AbortSignal) {
    const destination = active.guard?.destination(source);
    if (!destination || !active.opened || this.current !== active || !this.ready || this.stopping)
      throw new FigError('send');
    const id = generateMessageIDV2(active.socket.user?.id);
    await this.recent.claim(id);
    signal?.throwIfAborted();
    if (
      !active.opened ||
      this.current !== active ||
      this.stopping ||
      !this.ready ||
      active.guard?.destination(source) !== destination
    )
      throw new FigError('send');
    const result = await active.socket.sendMessage(destination, payload, {
      messageId: id,
      quoted: source,
      mediaUploadTimeoutMs: 20_000,
    });
    if (result?.key.id !== id) throw new FigError('send');
  }

  logout() {
    return this.serialize(async () => {
      const active = this.current;
      if (!active?.opened) throw new FigError('connection');
      // O Baileys encerra a sessão local com 401 após enviar o pedido de desvinculação.
      await active.socket.logout();
    });
  }

  private async dispose() {
    const active = this.current;
    this.current = undefined;
    this.generation++;
    if (active) {
      active.detach();
      await active.socket.end(undefined);
    }
    await this.auth?.flush();
  }

  close() {
    this.stopping = true;
    clearTimeout(this.timer);
    this.publish('SHUTTING_DOWN');
    return this.serialize(() => this.dispose());
  }
}
