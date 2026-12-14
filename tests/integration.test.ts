import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanMessage, decodeMessageNode, proto } from '@whiskeysockets/baileys';
import type { WAMessageKey } from '@whiskeysockets/baileys';
import { defaults } from '../src/config.js';
import { Operations, RecentMessages } from '../src/operations.js';
import { StickerEngine } from '../src/stickers/sticker-engine.js';
import { SelfChatGuard } from '../src/whatsapp/self-chat-guard.js';
import { MessageHandler } from '../src/whatsapp/message-handler.js';
import type { Incoming, Reply } from '../src/whatsapp/session-manager.js';
import type { Media } from '../src/whatsapp/media.js';

const pn = '5511999000000@s.whatsapp.net';
const lid = '123456789@lid';
const guard = await SelfChatGuard.resolve([pn, lid]);
const original = await sharp({
  create: {
    width: 120,
    height: 60,
    channels: 3,
    background: '#ffffff',
  },
})
  .png()
  .toBuffer();
const engine = new StickerEngine();
const fetchMedia = vi.fn(
  async (_media: Media, _maxBytes: number, _signal: AbortSignal): Promise<Buffer> => original,
);
const reply = vi.fn(async (_payload: Reply) => {});
const convert = vi.fn(async (...args: Parameters<typeof engine.convert>) => ({
  buffer: await engine.convert(...args),
}));
let dir: string;
let activity: Operations;
let recent: RecentMessages;
let handler: MessageHandler;
let sequence = 0;
const photo = { imageMessage: { caption: '!fig' } };

function incoming(body: proto.IMessage, key: WAMessageKey = {}): Incoming {
  return {
    guard,
    reply,
    message: {
      key: { id: 'm' + sequence++, remoteJid: pn, fromMe: true, ...key },
      messageTimestamp: Math.floor(Date.now() / 1000),
      message: proto.Message.decode(proto.Message.encode(body).finish()),
    },
  };
}

beforeEach(async () => {
  vi.clearAllMocks();
  dir = await mkdtemp(join(tmpdir(), 'figbot-pipeline-'));
  activity = await Operations.open(join(dir, 'ops'), { ...defaults });
  recent = await RecentMessages.open(join(dir, 'seen'));
  handler = new MessageHandler(activity.config, recent, activity, convert, () => {}, fetchMedia);
  handler.resume();
});
afterEach(async () => {
  vi.useRealTimers();
  await handler.close();
  await activity.flush();
  await recent.flush();
  await rm(dir, { recursive: true, force: true });
});
async function drained() {
  await vi.waitFor(() => expect(handler.busy).toBe(false));
}

function directMessage(from: string, recipient: string, body: proto.IMessage) {
  const { fullMessage } = decodeMessageNode(
    {
      tag: 'message',
      attrs: {
        from,
        recipient,
        type: 'text',
        id: 'direct' + sequence++,
        t: String(Math.floor(Date.now() / 1000)),
      },
    },
    pn,
    lid,
  );
  fullMessage.message = proto.Message.decode(proto.Message.encode(body).finish());
  cleanMessage(fullMessage, pn, lid);
  return fullMessage;
}

test.each([pn, lid])(
  'processa comandos após a normalização de conversa direta do Baileys (%#)',
  async (jid) => {
    const from = jid.replace('@', ':5@');
    const ping = directMessage(from, jid, { conversation: '!ping' });
    expect(ping.key.participant).toBe('');
    handler.receive({ guard, reply, message: ping });
    handler.receive({ guard, reply, message: directMessage(from, jid, photo) });
    await drained();
    expect(reply).toHaveBeenCalledTimes(2);
    expect(activity.state.events).toContainEqual(
      expect.objectContaining({ operation: 'comando', status: 'OK' }),
    );
    expect(reply.mock.calls[0]![0]).toHaveProperty('text', expect.stringContaining('FigBot ativo'));
    expect(reply.mock.calls[1]![0]).toHaveProperty('sticker');
    expect(fetchMedia).toHaveBeenCalledOnce();
  },
);

test('participante vazio não autoriza mensagem própria para outra conversa', async () => {
  const message = directMessage(pn, '111@s.whatsapp.net', photo);
  expect(message.key).toMatchObject({ fromMe: true, participant: '' });
  handler.receive({ guard, reply, message });
  await drained();
  expect(reply).not.toHaveBeenCalled();
  expect(fetchMedia).not.toHaveBeenCalled();
  expect(convert).not.toHaveBeenCalled();
});

test.each([
  { participant: '', fromMe: false },
  { participant: '', remoteJid: '' },
  { participant: '', remoteJidAlt: '999@lid' },
  { participant: '', participantAlt: '999@lid' },
  { participant: ' ' },
  { remoteJid: '111@s.whatsapp.net', remoteJidAlt: lid },
  { fromMe: false },
  { remoteJid: '3333@lid' },
  { remoteJid: '334@g.us' },
  { remoteJid: '888@newsletter' },
  { remoteJid: 'status@broadcast' },
  { remoteJid: '123@broadcast' },
  { remoteJid: '' },
  { remoteJid: '12::0@lid' },
  { remoteJid: '123@lid@lid' },
  { remoteJidAlt: '333@lid' },
  { participant: '222@lid' },
  { participantAlt: '222@lid' },
  { isViewOnce: true },
])('recusa antes de acessar conteúdo, baixar, processar ou responder %j', async (key) => {
  const request = incoming(photo, key);
  Object.defineProperty(request.message, 'message', {
    get() {
      throw new Error('Leitura indevida');
    },
  });
  handler.receive(request);
  await drained();
  expect(fetchMedia).not.toHaveBeenCalled();
  expect(convert).not.toHaveBeenCalled();
  expect(reply).not.toHaveBeenCalled();
});

test('legenda, citação e próxima mídia chegam ao WebP nativo, com deduplicação entre PN e LID e após reinício', async () => {
  const first = incoming(photo);
  handler.receive(first);
  handler.receive(incoming(photo, { id: first.message.key.id, remoteJid: lid }));
  handler.receive(
    incoming({
      extendedTextMessage: {
        text: '!fig crop',
        contextInfo: {
          participant: lid,
          stanzaId: 'anterior',
          quotedMessage: { imageMessage: { caption: '!help' } },
        },
      },
    }),
  );
  handler.receive(incoming({ conversation: '!fig hd' }));
  handler.receive(incoming(photo, { remoteJid: '999@g.us' }));
  handler.receive(
    incoming({
      documentWithCaptionMessage: {
        message: { documentMessage: { mimetype: 'application/octet-stream' } },
      },
    }),
  );
  handler.receive(incoming({ imageMessage: {} }));
  await drained();
  expect(fetchMedia).toHaveBeenCalledTimes(3);
  expect(convert.mock.calls.map((call) => [call[1].crop, call[1].hd])).toEqual([
    [false, false],
    [true, false],
    [false, true],
  ]);
  expect(reply).toHaveBeenCalledTimes(4);
  const stickers = reply.mock.calls.flatMap(([value]) => ('sticker' in value ? [value] : []));
  expect(stickers).toHaveLength(3);
  expect(stickers[0]).toMatchObject({ isAnimated: false, width: 512, height: 512 });
  expect((await sharp(stickers[0]!.sticker).metadata()).format).toBe('webp');
  expect((await RecentMessages.open(join(dir, 'seen'))).claim(first.message.key.id!)).toBeUndefined();
  expect(activity.state.stats.stickers).toBe(3);
  await activity.flush();
  expect(await readFile(join(dir, 'ops'), 'utf8')).not.toMatch(/!fig|!help|whatsapp|5511999/);
});

test('ignora protocolo, edição, visualização única, sticker, reação, texto citado e eventos antigos', async () => {
  for (const message of [
    { protocolMessage: { editedMessage: photo } },
    { editedMessage: { message: photo } },
    { viewOnceMessage: { message: photo } },
    { viewOnceMessageV2: { message: photo } },
    { imageMessage: { caption: '!fig', viewOnce: true } },
    { reactionMessage: { text: '!ping' } },
    { stickerMessage: {} },
    { extendedTextMessage: { text: 'ok', contextInfo: { quotedMessage: photo } } },
  ])
    handler.receive(incoming(message));
  const old = incoming(photo);
  old.message.messageTimestamp = 1;
  handler.receive(old);
  handler.receive({ ...incoming(photo), guard: await SelfChatGuard.resolve([]) });
  await drained();
  expect(reply).not.toHaveBeenCalled();
  expect(fetchMedia).not.toHaveBeenCalled();
  expect(convert).not.toHaveBeenCalled();
});

test('citação externa ou expirada não provoca download indevido nem abre espera', async () => {
  handler.receive(
    incoming({
      extendedTextMessage: {
        text: '!fig',
        contextInfo: {
          participant: '999@lid',
          stanzaId: 'outra',
          quotedMessage: photo,
        },
      },
    }),
  );
  await drained();
  expect(handler.waiting).toBeUndefined();
  expect(fetchMedia).not.toHaveBeenCalled();
  expect(reply).toHaveBeenCalledOnce();
  fetchMedia.mockRejectedValueOnce(new Error('privado'));
  handler.receive(incoming(photo));
  await drained();
  expect(JSON.stringify(reply.mock.calls)).not.toContain('privado');
  expect(activity.state.stats.failed).toBe(1);
});

test('cancelamento, substituição e expiração da intenção', async () => {
  handler.receive(incoming({ conversation: '!fig crop' }));
  handler.receive(incoming({ conversation: '!fig' }));
  handler.receive(incoming({ conversation: '!cancel' }));
  handler.receive(incoming({ imageMessage: {} }));
  await drained();
  expect(handler.waiting).toBeUndefined();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  handler.receive(incoming({ conversation: '!fig' }));
  expect(handler.waiting).toBeDefined();
  vi.advanceTimersByTime(60001);
  vi.useRealTimers();
  handler.receive(incoming({ imageMessage: {} }));
  await drained();
  expect(handler.waiting).toBeUndefined();
  expect(fetchMedia).not.toHaveBeenCalled();
});

test('pausa cancela o trabalho em andamento, limpa a fila e ignora mídia', async () => {
  fetchMedia.mockImplementationOnce(
    (_media, _maxBytes, signal) =>
      new Promise<Buffer>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      }),
  );
  handler.receive(incoming(photo));
  handler.receive(incoming(photo));
  await vi.waitFor(() => expect(fetchMedia).toHaveBeenCalledOnce());
  handler.pause();
  handler.receive(incoming(photo));
  await drained();
  expect(reply).not.toHaveBeenCalled();
  expect(convert).not.toHaveBeenCalled();
  expect(handler.depth).toBe(0);
});

test('envio incerto fica registrado e sem nova tentativa automática', async () => {
  reply.mockRejectedValueOnce(new Error('token privado'));
  const request = incoming(photo);
  handler.receive(request);
  await drained();
  handler.receive(request);
  await drained();
  expect(reply).toHaveBeenCalledOnce();
  expect(activity.state.stats.failed).toBe(1);
  expect(JSON.stringify(activity.state)).not.toContain('token privado');
});

test('limita rajadas, processa comandos locais e ignora eco reservado', async () => {
  activity.config.queue = 2;
  await recent.claim('echo');
  handler.receive(incoming({ conversation: '!ping' }, { id: 'echo' }));
  handler.receive(incoming({ conversation: '!ping' }));
  handler.receive(incoming({ conversation: '!help' }));
  for (let index = 0; index < 15; index++) handler.receive(incoming(photo));
  await drained();
  expect(fetchMedia).not.toHaveBeenCalled();
  expect(reply).toHaveBeenCalledTimes(3);
  expect(JSON.stringify(reply.mock.calls)).toContain('fila está cheia');
});

test('Baileys real prepara stickerMessage nativo, com mídia cifrada e referência à origem', async () => {
  const { generateWAMessage } = await import('@whiskeysockets/baileys');
  const request = incoming(photo);
  handler.receive(request);
  await drained();
  const payload = reply.mock.calls[0]![0];
  const result = await generateWAMessage(pn, payload, {
    userJid: pn,
    quoted: request.message,
    messageId: 'synthetic',
    upload: async (path, options) => {
      expect(options.mediaType).toBe('sticker');
      expect((await readFile(path)).subarray(0, 4).toString()).not.toBe('RIFF');
      return { directPath: '/synthetic', mediaUrl: 'https://mmg.whatsapp.net/synthetic' };
    },
  });
  expect(result.message?.stickerMessage).toMatchObject({
    width: 512,
    height: 512,
    mimetype: 'image/webp',
    isAnimated: false,
    contextInfo: { stanzaId: request.message.key.id },
  });
  expect(result.message?.documentMessage).toBeNull();
  expect(result.message?.imageMessage).toBeNull();
});

test('bloqueia metadados de broadcast, status e participante contraditório até em chave própria', async () => {
  for (const extra of [
    { isGroupStatus: true },
    { broadcast: true },
    { participant: '999@lid' },
    { statusKind: 'personal' as const },
  ]) {
    const request = incoming(photo);
    Object.assign(request.message, extra);
    handler.receive(request);
  }
  const changed = incoming(photo);
  handler.receive(changed);
  changed.message.key.remoteJid = '123@g.us';
  await drained();
  expect(reply).not.toHaveBeenCalled();
  expect(convert).not.toHaveBeenCalled();
  expect(fetchMedia).not.toHaveBeenCalled();
});

test('resolve citação e intenção pendente após cleanMessage de dispositivo vinculado', async () => {
  const from = '123456789:3@lid';
  for (const body of [
    {
      extendedTextMessage: {
        text: '!fig',
        contextInfo: {
          stanzaId: 'previous',
          participant: pn,
          quotedMessage: { imageMessage: {} },
        },
      },
    },
    { conversation: '!fig' },
    { imageMessage: {} },
  ]) {
    handler.receive({ guard, reply, message: directMessage(from, lid, body) });
  }
  await drained();
  expect(handler.waiting).toBeUndefined();
  expect(reply.mock.calls.map(([value]) => 'sticker' in value)).toEqual([true, false, true]);
  expect(activity.state.stats.stickers).toBe(2);
});
