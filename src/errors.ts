export class FigError extends Error {
  constructor(readonly code: keyof typeof messages) {
    super(messages[code]);
    this.name = 'FigError';
  }
}

const messages = {
  corrupt: 'Mídia corrompida ou ilegível.',
  format: 'Formato de mídia incompatível.',
  large: 'A mídia excede os limites de processamento.',
  compress: 'Não foi possível obter qualidade aceitável dentro do limite da figurinha.',
  timeout: 'O processamento excedeu o tempo limite.',
  cancelled: 'Processamento cancelado.',
  ffmpeg: 'FFmpeg ou FFprobe indisponível.',
  background: 'Remoção de fundo indisponível. No terminal, execute figbot setup background-removal.',
  segment: 'A segmentação local falhou.',
  expired: 'Mídia indisponível ou expirada no WhatsApp.',
  missing: 'A mensagem citada não contém uma mídia compatível.',
  send: 'Não foi possível confirmar o envio da resposta.',
  queue: 'A fila está cheia. Tente novamente em instantes.',
  storage: 'Armazenamento inacessível ou inválido. Consulte figbot doctor.',
  lock: 'Outra instância está usando a sessão.',
  session: 'Sessão inválida ou revogada. Conecte o WhatsApp novamente.',
  qr: 'O QR Code expirou. Gere outro na tela Conexão.',
  connection: 'Conexão interrompida. Verifique a internet e o WhatsApp.',
  loginRequired: 'Sessão ausente. Execute figbot login em um terminal.',
  setup: 'Não foi possível instalar a remoção de fundo.',
};

export function classify(error: unknown, fallback: keyof typeof messages): FigError {
  return error instanceof FigError ? error : new FigError(fallback);
}
