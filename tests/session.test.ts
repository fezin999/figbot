import { EventEmitter } from 'node:events';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test, expect, vi } from 'vitest';
import { DisconnectReason } from '@whiskeysockets/baileys';
import type { WAMessage } from '@whiskeysockets/baileys';
import { defaults } from '../src/config.js';
import { RecentMessages } from '../src/operations.js';
import { acquireLock } from '../src/storage.js';
import { AuthStore } from '../src/whatsapp/auth-store.js';
import { WhatsAppSessionManager } from '../src/whatsapp/session-manager.js';
import type { Incoming } from '../src/whatsapp/session-manager.js';

const me = { id: '5511999000000:4@s.whatsapp.net', lid: '7777:4@lid' };
let dir: string;
let path: string;
let recent: RecentMessages;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'figbot-session-'));
  path = join(dir, 'session.json');
  recent = await RecentMessages.open(join(dir, 'recent.json'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

function fixture() {
  const sockets: ReturnType<typeof mockSocket>[] = [];
  function mockSocket() {
    const ev = new EventEmitter();
    const disconnect = (statusCode: DisconnectReason) => {
      ev.emit('connection.update', {
        connection: 'close',
        lastDisconnect: { error: { output: { statusCode } } },
      });
    };
    return {
      ev,
      user: me,
      signalRepository: {},
      end: vi.fn(async () => {}),
      disconnect,
      logout: vi.fn(async () => disconnect(DisconnectReason.loggedOut)),
      sendMessage: vi.fn(async (_jid, _payload, options) => ({ key: { id: options.messageId } })),
    };
  }
  const manager = new WhatsAppSessionManager(
    path,
    defaults,
    recent,
    () => {},
    () => {
      const socket = mockSocket();
      sockets.push(socket);
      return socket as unknown as ReturnType<typeof import('@whiskeysockets/baileys').default>;
    },
    () => 5,
  );
  const login = async () => {
    await manager.start(true);
    const first = sockets[0]!;
    first.ev.emit('connection.update', { qr: 'synthetic' });
    await vi.waitFor(() => expect(manager.status).toBe('WAITING_QR'));
    first.ev.emit('creds.update', { me, registered: true });
    first.ev.emit('connection.update', { isNewLogin: true });
    first.disconnect(DisconnectReason.restartRequired);
    await vi.waitFor(() => expect(sockets).toHaveLength(2));
    const second = sockets[1]!;
    second.ev.emit('connection.update', { connection: 'open', receivedPendingNotifications: true });
    await vi.waitFor(() => expect(manager.ready).toBe(true));
    return second;
  };
  return { manager, sockets, login };
}

describe('sessão local', () => {
  test('credenciais e chaves sobrevivem a escritas concorrentes e exclusão de chave', async () => {
    const store = await AuthStore.open(path);
    await Promise.all([
      store.update({ me, registered: true }),
      store.state.keys.set({
        session: { teste: Buffer.from('material sintético') },
      }),
      store.update({ nextPreKeyId: 777 }),
    ]);
    const restored = await AuthStore.open(path);
    expect(restored.paired).toBe(true);
    expect(restored.state.creds.nextPreKeyId).toBe(777);
    expect((await restored.state.keys.get('session', ['teste'])).teste).toEqual(
      Buffer.from('material sintético'),
    );
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    await restored.state.keys.set({ session: { teste: null } });
    expect(await (await AuthStore.open(path)).state.keys.get('session', ['teste'])).toEqual({});
  });
  test.each(['{', '{}', '{"creds":null,"records":{}}'])('bloqueia estado inválido %s', async (raw) => {
    await writeFile(path, raw);
    await expect(AuthStore.open(path)).rejects.toMatchObject({ code: 'storage' });
  });
  test('exclusão mútua via flock sobre descritor e liberação', async () => {
    const lock = join(dir, 'lock');
    const release = await acquireLock(lock);
    await expect(acquireLock(lock)).rejects.toMatchObject({ code: 'lock' });
    await release();
    await (
      await acquireLock(lock)
    )();
  });
  test('login, reconexão, listeners únicos e encerramento sem logout', async () => {
    const { manager, sockets, login } = fixture();
    const socket = await login();
    expect(manager.qr).toBeUndefined();
    expect(sockets[0]!.ev.eventNames()).toEqual([]);
    socket.disconnect(DisconnectReason.connectionLost);
    await vi.waitFor(() => expect(sockets).toHaveLength(3));
    expect(socket.ev.eventNames()).toEqual([]);
    expect(sockets[2]!.ev.listenerCount('messages.upsert')).toBe(1);
    await manager.close();
    expect(sockets[2]!.ev.eventNames()).toEqual([]);
    expect((await AuthStore.open(path)).paired).toBe(true);
    expect(socket.logout).not.toHaveBeenCalled();
  });
  test('revogação interrompe tentativas e apaga sessão inválida', async () => {
    const { manager, sockets, login } = fixture();
    (await login()).disconnect(DisconnectReason.loggedOut);
    await vi.waitFor(() => expect(manager.status).toBe('LOGGED_OUT'));
    expect(sockets).toHaveLength(2);
    expect((await AuthStore.open(path)).paired).toBe(false);
    await manager.close();
  });
  test('filtra lotes, ignora histórico, revalida destino e reserva ID antes do envio', async () => {
    const { manager, login } = fixture();
    const socket = await login();
    const received: Incoming[] = [];
    manager.onMessage = (item) => received.push(item);
    const message = (id: string, jid = me.id) =>
      ({
        key: { fromMe: true, remoteJid: jid, id },
        messageTimestamp: Math.floor(Date.now() / 1000),
        message: { conversation: '!ping' },
      }) as WAMessage;
    const messages = [
      message('a'),
      message('b', '123@g.us'),
      message('c', me.lid),
      { ...message('d'), messageTimestamp: 1 },
    ];
    for (const event of [{ type: 'append' }, { type: 'notify', requestId: 'old' }, { type: 'notify' }]) {
      socket.ev.emit('messages.upsert', { ...event, messages });
    }
    expect(received).toHaveLength(2);
    await received[0]!.reply({ text: 'OK' });
    expect(recent.claim(socket.sendMessage.mock.calls[0]![2].messageId)).toBeUndefined();
    received[1]!.message.key.remoteJid = '333@s.whatsapp.net';
    await expect(received[1]!.reply({ text: 'OK' })).rejects.toMatchObject({ code: 'send' });
    expect(socket.sendMessage).toHaveBeenCalledTimes(1);
    await manager.close();
  });
});
