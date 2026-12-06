import type { PipelineOutput } from '../input/pipeline';
import { roiRect, type Roi } from '../input/mapping';
import type { BoardSize, HandFrame } from '../input/types';
import { DEFAULT_GESTURE } from '../input/config';

const HAND_CONNECTIONS: readonly [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [0, 17],
  [17, 18],
  [18, 19],
  [19, 20],
];

export interface PreviewInput {
  video: HTMLVideoElement | null;
  frame: HandFrame;
  output: PipelineOutput;
  roi: Roi;
  board: BoardSize;
  pinchEnter?: number;
  pinchExit?: number;
}

/**
 * Draws the picture-in-picture camera view: mirrored video (or a dark placeholder during
 * replays), the region that maps onto the board, the tracked hand, and a pinch meter that
 * shows the live ratio against the hysteresis band. It is a debugging aid that doubles as
 * user feedback ("am I being tracked? how close am I to a pinch?").
 */
export function drawPreview(canvas: HTMLCanvasElement, input: PreviewInput): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { frame, output, video } = input;
  const aspect = frame.width / frame.height;
  const W = canvas.width;
  const H = Math.round(W / aspect);
  if (canvas.height !== H) canvas.height = H;

  ctx.save();
  ctx.clearRect(0, 0, W, H);
  if (video && video.readyState >= 2) {
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, W, H);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = 'rgba(15, 17, 21, 0.25)';
    ctx.fillRect(0, 0, W, H);
  } else {
    ctx.fillStyle = '#161a22';
    ctx.fillRect(0, 0, W, H);
  }

  // Region of interest (already in mirrored coordinates).
  const r = roiRect(input.roi, aspect, input.board.width / input.board.height);
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.8)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(r.x0 * W, r.y0 * H, (r.x1 - r.x0) * W, (r.y1 - r.y0) * H);
  ctx.setLineDash([]);

  const hand = output.hand;
  if (hand) {
    const px = (i: number) => (1 - hand.landmarks[i]!.x) * W;
    const py = (i: number) => hand.landmarks[i]!.y * H;
    const active = output.phase === 'pressing';
    ctx.strokeStyle = active ? '#f472b6' : '#7dd3fc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.moveTo(px(a), py(a));
      ctx.lineTo(px(b), py(b));
    }
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < hand.landmarks.length; i++) {
      ctx.beginPath();
      ctx.arc(px(i), py(i), i === 4 || i === 8 ? 3.5 : 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Pinch meter: 0 (closed) on the left, 1 (open-ish) on the right.
  const enter = input.pinchEnter ?? DEFAULT_GESTURE.pinchEnter;
  const exit = input.pinchExit ?? DEFAULT_GESTURE.pinchExit;
  const mx = 8;
  const my = H - 14;
  const mw = W - 16;
  const scale = (v: number) => mx + Math.min(Math.max(v, 0), 1) * mw;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fillRect(mx, my, mw, 6);
  ctx.fillStyle = 'rgba(244, 114, 182, 0.35)';
  ctx.fillRect(scale(enter), my, scale(exit) - scale(enter), 6);
  if (output.pinch !== null) {
    ctx.fillStyle = output.phase === 'pressing' ? '#f472b6' : '#e5e7eb';
    ctx.fillRect(scale(output.pinch) - 1.5, my - 3, 3, 12);
  }
  ctx.restore();
}
