/**
 * Ícone do conjunto Streamline Ultimate (PNG, traço regular), servido de public/icons/streamline.
 * Decorativo por padrão: quem precisa de nome acessível deve usar o rótulo do próprio controle.
 */
export type StreamIconName =
  | 'Arrow-Down-1--Streamline-Ultimate.png'
  | 'Keyboard-Arrow-Right--Streamline-Ultimate.png'
  | 'Single-Man-Actions-Check-1--Streamline-Ultimate.png'
  | 'Remove-Square-1--Streamline-Ultimate.png'
  | 'Add-Square--Streamline-Ultimate.png'
  | 'Search-1--Streamline-Ultimate.png'
  | 'Information-Circle--Streamline-Ultimate.png'
  | 'Lock-1--Streamline-Ultimate.png'
  | 'Navigation-Menu-Horizontal--Streamline-Ultimate.png'
  | 'Calendar-Skull--Streamline-Ultimate.png'
  | 'Calendar-Warning--Streamline-Ultimate.png'
  | 'Calendar-Disable-1--Streamline-Ultimate.png'
  | 'Single-Man-Actions-Edit-1--Streamline-Ultimate.png'
  | 'Single-Man-Actions-Warning--Streamline-Ultimate.png'
  | 'Single-Man-Actions-Time--Streamline-Ultimate.png'
  | 'Single-Man-Actions-Check-1--Streamline-Ultimate.png'
  | 'Remove-Square--Streamline-Ultimate.png'
  | 'Navigation-Menu-Horizontal--Streamline-Ultimate.png';

/** Ícone de prazo: vencida (X), vencida crítica (caveira) ou vence hoje (alerta). Vazio para os demais. */
export function DueMark({ dueStatus, priority }: { dueStatus: string; priority?: string }) {
  if (dueStatus === 'overdue') {
    return <StreamIcon name={priority === 'critical' ? 'Calendar-Skull--Streamline-Ultimate.png' : 'Calendar-Disable-1--Streamline-Ultimate.png'} />;
  }
  if (dueStatus === 'today') return <StreamIcon name="Calendar-Warning--Streamline-Ultimate.png" />;
  return null;
}

export function StreamIcon({ name, size = 14, rotate = 0, className }: { name: StreamIconName; size?: number; rotate?: number; className?: string }) {
  return (
    <img
      className={`stream-icon${className ? ` ${className}` : ''}`}
      src={`/icons/streamline/${name}`}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      style={rotate ? { transform: `rotate(${rotate}deg)` } : undefined}
    />
  );
}
