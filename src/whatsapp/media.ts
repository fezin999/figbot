import { downloadContentFromMessage } from '@whiskeysockets/baileys';
import type { proto, WAMessage } from '@whiskeysockets/baileys';
import { FigError } from '../errors.js';
import type { SelfChatGuard } from './self-chat-guard.js';

export type Media =
  | { kind: 'image'; data: proto.Message.IImageMessage }
  | { kind: 'video'; data: proto.Message.IVideoMessage }
  | { kind: 'document'; data: proto.Message.IDocumentMessage };

function unwrap(message: proto.IMessage | null | undefined) {
  let current = message;
  for (let depth = 0; current && depth < 4; depth++) {
    if (
      current.viewOnceMessage ||
      current.viewOnceMessageV2 ||
      current.viewOnceMessageV2Extension ||
      current.protocolMessage ||
      current.editedMessage ||
      current.reactionMessage ||
      current.stickerMessage
    )
      return;
    if (current.ephemeralMessage) current = current.ephemeralMessage.message;
    else if (current.documentWithCaptionMessage) current = current.documentWithCaptionMessage.message;
    else return current;
  }
}

function pick(message: proto.IMessage | undefined): Media | undefined {
  if (message?.imageMessage && !message.imageMessage.viewOnce)
    return { kind: 'image', data: message.imageMessage };
  if (message?.videoMessage && !message.videoMessage.viewOnce)
    return { kind: 'video', data: message.videoMessage };
  if (message?.documentMessage) return { kind: 'document', data: message.documentMessage };
}

export function inspect(message: WAMessage, guard: SelfChatGuard) {
  const body = unwrap(message.message);
  if (!body || body.imageMessage?.viewOnce || body.videoMessage?.viewOnce) return;
  const content =
    body.extendedTextMessage ?? body.imageMessage ?? body.videoMessage ?? body.documentMessage;
  const quote = content?.contextInfo;
  const quoted = unwrap(quote?.quotedMessage);
  if (
    quote?.quotedMessage &&
    (!quoted || quoted.imageMessage?.viewOnce || quoted.videoMessage?.viewOnce)
  )
    return;
  return {
    text:
      body.conversation ??
      body.extendedTextMessage?.text ??
      body.imageMessage?.caption ??
      body.videoMessage?.caption ??
      body.documentMessage?.caption ??
      '',
    attached: pick(body),
    hasQuote: !!(quote?.stanzaId || quote?.quotedMessage),
    quoted:
      quote?.stanzaId &&
      guard.owns(quote.participant) &&
      (quote.remoteJid == null || guard.owns(quote.remoteJid))
        ? pick(quoted)
        : undefined,
  };
}

export async function download(media: Media, maxBytes: number, signal: AbortSignal): Promise<Buffer> {
  const length = Number(media.data.fileLength);
  if (Number.isFinite(length) && length > maxBytes) throw new FigError('large');
  signal.throwIfAborted();
  const stream = await downloadContentFromMessage(media.data, media.kind, { options: { signal } });
  const abort = () =>
    stream.destroy(signal.reason instanceof Error ? signal.reason : new FigError('cancelled'));
  signal.addEventListener('abort', abort, { once: true });
  try {
    let total = 0;
    const chunks: Buffer[] = [];
    signal.throwIfAborted();
    for await (const piece of stream as AsyncIterable<Buffer>) {
      total += piece.length;
      if (total > maxBytes) throw new FigError('large');
      chunks.push(piece);
    }
    if (!total) throw new FigError('expired');
    return Buffer.concat(chunks, total);
  } finally {
    signal.removeEventListener('abort', abort);
    stream.destroy();
  }
}
