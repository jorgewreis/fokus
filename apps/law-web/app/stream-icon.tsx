/**
 * Ícone do conjunto Streamline Ultimate (PNG, traço regular), servido de public/icons/streamline.
 * Decorativo por padrão: quem precisa de nome acessível deve usar o rótulo do próprio controle.
 */
export type StreamIconName =
  | 'Arrow-Down-1--Streamline-Ultimate.png'
  | 'Keyboard-Arrow-Right--Streamline-Ultimate.png'
  | 'Single-Man-Actions-Check-1--Streamline-Ultimate.png'
  | 'Remove-Square-1--Streamline-Ultimate.png'
  | 'Single-Neutral-Actions-Add--Streamline-Ultimate-Regular.png'
  | 'Single-Man-Actions-Information--Streamline-Ultimate.png'
  | 'Search-Bar--Streamline-Ultimate.png'
  | 'Lock-1--Streamline-Ultimate.png';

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
