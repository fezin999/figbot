import QRCode from 'qrcode';

export function qrLines(value: string, compact: boolean) {
  const { modules } = QRCode.create(value, { errorCorrectionLevel: 'L' });
  const quietZone = 4;
  const size = modules.size + quietZone * 2;
  const dark = (row: number, col: number) =>
    row >= quietZone &&
    col >= quietZone &&
    row < size - quietZone &&
    col < size - quietZone &&
    !!modules.get(row - quietZone, col - quietZone);
  return Array.from({ length: compact ? Math.ceil(size / 2) : size }, (_, row) => {
    let line = '';
    let last = '';
    for (let col = 0; col < size; col++) {
      const top = dark(compact ? 2 * row : row, col);
      const bottom = compact ? dark(2 * row + 1, col) : top;
      const color = top && bottom ? '\x1b[40m' : top !== bottom ? '\x1b[30;47m' : '\x1b[47m';
      if (color !== last) {
        line += color;
        last = color;
      }
      line += compact ? (top === bottom ? '\u00a0' : top ? '▀' : '▄') : '\u00a0\u00a0';
    }
    return line + '\x1b[0m';
  });
}
