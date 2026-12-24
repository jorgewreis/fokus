import Link from 'next/link';
import { FokusSymbol } from '../fokus-symbol';

/** Marca no alto do menu: símbolo oficial, nome e subtítulo. O link cobre o conjunto. */
export function NavBrand({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="law-navigation__brand">
      <FokusSymbol height={48} />
      <div>
        <Link href="/" aria-label="Fokus Law, início" onClick={onNavigate}>FOKUS LAW</Link>
        <small>Gestão Jurídica • SaaS Penal</small>
      </div>
    </div>
  );
}
