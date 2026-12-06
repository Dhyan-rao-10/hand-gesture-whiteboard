import type { EngineStatus } from '../app/engine';
import type { Tool } from '../board/store';

export function statusText(status: EngineStatus, tool: Tool): { text: string; tone: string } {
  if (status.mode === 'starting') return { text: 'Starting camera…', tone: 'busy' };
  if (status.mode === 'idle') return { text: 'Camera off', tone: 'off' };
  const prefix = status.mode === 'replay' ? 'Demo · ' : '';
  switch (status.phase) {
    case 'absent':
      return { text: `${prefix}No hand in view`, tone: 'warn' };
    case 'hover':
      return {
        text: `${prefix}${status.hovered ? 'Pinch to press' : 'Ready, pinch to draw'}`,
        tone: 'ready',
      };
    case 'pressing':
      if (status.pressed) return { text: `${prefix}Pressing button`, tone: 'active' };
      return { text: `${prefix}${tool === 'eraser' ? 'Erasing' : 'Drawing'}`, tone: 'active' };
  }
}

export function StatusPill({ status, tool }: { status: EngineStatus; tool: Tool }) {
  const { text, tone } = statusText(status, tool);
  return (
    <div
      className={`status-pill tone-${tone}`}
      role="status"
      aria-live="polite"
      data-testid="status"
    >
      <span className="status-dot" aria-hidden="true" />
      {text}
    </div>
  );
}
