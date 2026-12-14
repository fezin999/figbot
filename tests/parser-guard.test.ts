import { describe, test, expect, vi } from 'vitest';
import { parseCommand } from '../src/commands/parser.js';
import { SelfChatGuard } from '../src/whatsapp/self-chat-guard.js';
import { qrLines } from '../src/tui/qr.js';
import { stripVTControlCharacters } from 'node:util';

describe('parser', () => {
  test.each(['!help', '!ping', '!cancel', '!fig'])('%s completo', (value) => {
    expect(parseCommand(value)?.name).toBe(value.slice(1));
  });
  test('normaliza espaços, caixa e combinações', () => {
    expect(parseCommand('   !FiG  hD\tRM   ')).toEqual({
      name: 'fig',
      options: { hd: true, rm: true, crop: false, gif: false },
    });
    expect(parseCommand('##FIG gif crop', '##')).toMatchObject({ options: { gif: true, crop: true } });
  });
  test.each(['!figx', 'texto !fig', '!fig;echo', '!fig$(id)', '', '!help!', '/fig'])(
    'ignora %s',
    (input) => {
      expect(parseCommand(input)).toBeUndefined();
    },
  );
  test.each([
    '!fig rm gif',
    '!fig crop crop',
    '!fig hd;echo',
    '!fig $(id)',
    '!fig __proto__',
    '!ping arg',
    '!fig invalido',
  ])('recusa %s', (input) => {
    expect(parseCommand(input)).toEqual({ name: 'invalid' });
  });
});

describe('SelfChatGuard', () => {
  const pn = '5511900000000@s.whatsapp.net';
  const lid = '987654321@lid';
  test('aceita dispositivos da mesma conta e mapeamento local recíproco', async () => {
    const mapping = { getPNForLID: vi.fn(async () => pn), getLIDForPN: vi.fn(async () => lid) };
    const guard = await SelfChatGuard.resolve(['5511900000000:42@s.whatsapp.net'], mapping);
    expect(guard.authorize({ fromMe: true, remoteJid: pn })).toBe(pn);
    expect(guard.authorize({ fromMe: true, remoteJid: '987654321:1@lid', remoteJidAlt: pn })).toBe(lid);
    expect(mapping.getLIDForPN).toHaveBeenCalledWith(pn, { useUSync: false });
    const reverse = await SelfChatGuard.resolve([lid], mapping);
    expect(reverse.owns(pn)).toBe(true);
  });
  test('não infere identidade de dados da mensagem ou mapeamentos ambíguos', async () => {
    const guard = await SelfChatGuard.resolve([pn], {
      getPNForLID: async () => '999@s.whatsapp.net',
      getLIDForPN: async () => lid,
    });
    expect(guard.authorize({ fromMe: true, remoteJid: lid, remoteJidAlt: pn })).toBeUndefined();
    for (const identities of [[], [undefined, 'invalido'], [pn, '123@s.whatsapp.net']]) {
      expect(
        (await SelfChatGuard.resolve(identities)).authorize({ fromMe: true, remoteJid: pn }),
      ).toBeUndefined();
    }
  });
  test('QR compacto mantém contraste, zona livre e proporção', () => {
    const lines = qrLines('figbot-synthetic-test', true);
    const width = stripVTControlCharacters(lines[0]!).length;
    expect(lines.length).toBe(Math.ceil(width / 2));
    expect(lines.every((line) => stripVTControlCharacters(line).length === width)).toBe(true);
    expect(lines.join('')).toContain('\x1b[47m');
    expect(lines.join('')).toContain('\x1b[40m');
  });
});
