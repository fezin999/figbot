export type StickerOptions = { crop: boolean; hd: boolean; rm: boolean; gif: boolean };
export type Command =
  { name: 'fig'; options: StickerOptions } | { name: 'help' | 'ping' | 'cancel' | 'invalid' };

export function parseCommand(input: string, prefix = '!'): Command | undefined {
  const [command, ...args] = input.trim().toLowerCase().split(/\s+/u);
  switch (command) {
    case prefix + 'help':
      return { name: args.length ? 'invalid' : 'help' };
    case prefix + 'ping':
      return { name: args.length ? 'invalid' : 'ping' };
    case prefix + 'cancel':
      return { name: args.length ? 'invalid' : 'cancel' };
    case prefix + 'fig': {
      const options = { crop: false, hd: false, rm: false, gif: false };
      for (const arg of args) {
        if (!Object.hasOwn(options, arg) || options[arg as keyof StickerOptions])
          return { name: 'invalid' };
        options[arg as keyof StickerOptions] = true;
      }
      if (options.gif && options.rm) return { name: 'invalid' };
      return { name: 'fig', options };
    }
  }
}

export function help(prefix: string) {
  const fig = prefix + 'fig';
  return [
    `${fig} — imagem na legenda, em resposta ou na próxima mensagem.`,
    `${fig} crop — preenche o quadrado. ${fig} hd — prioriza qualidade.`,
    `${fig} rm [hd] — remove o fundo localmente.`,
    `${fig} gif — GIF, MP4 ou WebP animado.`,
    `${prefix}ping — estado. ${prefix}cancel — cancela a espera.`,
  ].join('\n');
}
