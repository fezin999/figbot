import { jidDecode, jidNormalizedUser } from '@whiskeysockets/baileys';
import type { WAMessage, WAMessageKey } from '@whiskeysockets/baileys';

export function directJid(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{1,20}(?::\d{1,5})?@(s\.whatsapp\.net|lid)$/.test(value)) return;
  return jidDecode(value) ? jidNormalizedUser(value) : undefined;
}

type Mapping = {
  getLIDForPN(pn: string, options: { useUSync: boolean }): Promise<string | null>;
  getPNForLID(lid: string): Promise<string | null>;
};

export class SelfChatGuard {
  private constructor(private readonly identities: ReadonlySet<string>) {}

  static async resolve(authenticated: readonly unknown[], mapping?: Mapping) {
    const identities = new Set(authenticated.map(directJid).filter((jid): jid is string => !!jid));
    const pns = [...identities].filter((jid) => jid.endsWith('@s.whatsapp.net'));
    const lids = [...identities].filter((jid) => jid.endsWith('@lid'));
    if (pns.length > 1 || lids.length > 1) return new SelfChatGuard(new Set());
    const pn = pns[0];
    const lid = lids[0];
    try {
      if (mapping && pn && !lid) {
        const candidate = directJid(await mapping.getLIDForPN(pn, { useUSync: false }));
        if (candidate?.endsWith('@lid') && directJid(await mapping.getPNForLID(candidate)) === pn)
          identities.add(candidate);
      } else if (mapping && lid && !pn) {
        const candidate = directJid(await mapping.getPNForLID(lid));
        if (
          candidate?.endsWith('@s.whatsapp.net') &&
          directJid(await mapping.getLIDForPN(candidate, { useUSync: false })) === lid
        )
          identities.add(candidate);
      }
    } catch {
      // Uma consulta indisponível nunca adiciona uma identidade.
    }
    return new SelfChatGuard(identities);
  }

  owns(value: unknown): boolean {
    const normalized = directJid(value);
    return !!normalized && this.identities.has(normalized);
  }

  destination(message: WAMessage): string | undefined {
    if (message.broadcast || message.isGroupStatus || message.statusKind) return;
    if (message.participant != null && !this.owns(message.participant)) return;
    return this.authorize(message.key);
  }

  authorize(key: WAMessageKey): string | undefined {
    if (key.fromMe !== true || key.isViewOnce || !this.owns(key.remoteJid)) return;
    // cleanMessage do Baileys normaliza o participante ausente de chats diretos para ''.
    if (key.participant != null && key.participant !== '' && !this.owns(key.participant)) return;
    for (const alt of [key.remoteJidAlt, key.participantAlt]) {
      if (alt != null && !this.owns(alt)) return;
    }
    return directJid(key.remoteJid);
  }

  get masked() {
    const jid =
      [...this.identities].find((value) => value.endsWith('@s.whatsapp.net')) ??
      this.identities.values().next().value;
    if (jid) return '••••' + jid.split('@')[0]?.slice(-4);
    return '—';
  }
}
