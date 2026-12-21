/** Símbolo oficial do Fokus (REI-890). Decorativo ao lado do nome; sozinho, use alt="Fokus". */
export function FokusSymbol({ height, alt = '' }: { height: number; alt?: '' | 'Fokus' }) {
  return <img className="fokus-symbol" src="/fokus-law-symbol.png" alt={alt} width={Math.round(height * 0.86)} height={height} />;
}
