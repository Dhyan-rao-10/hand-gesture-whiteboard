import type { BoardSize } from '../input/types';
import { pathToSvgD, strokePath, tracePath } from './path';
import type { Stroke } from './stroke';

/** Board background colour; also used for exports (the original filled black under a "white" comment). */
export const BOARD_BACKGROUND = '#fbfaf7';

function escapeAttr(v: string): string {
  return v.replace(/[&"<>]/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

/** Serialises the board as a standalone SVG document (vector, infinitely scalable). */
export function toSvg(strokes: readonly Stroke[], board: BoardSize, background = BOARD_BACKGROUND) {
  const paths = strokes
    .map(
      (s) =>
        `<path d="${pathToSvgD(strokePath(s.points))}" stroke="${escapeAttr(s.color)}" stroke-width="${s.width}"/>`,
    )
    .join('\n    ');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${board.width} ${board.height}" width="${board.width}" height="${board.height}">
  <rect width="100%" height="100%" fill="${escapeAttr(background)}"/>
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    ${paths}
  </g>
</svg>
`;
}

/** Renders the board to a PNG blob at its native board resolution, on an opaque background. */
export async function toPngBlob(
  strokes: readonly Stroke[],
  board: BoardSize,
  background = BOARD_BACKGROUND,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = board.width;
  canvas.height = board.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, board.width, board.height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    tracePath(ctx, strokePath(s.points));
    ctx.stroke();
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png'),
  );
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function timestampedName(ext: string, prefix = 'whiteboard'): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${prefix}-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.${ext}`;
}
