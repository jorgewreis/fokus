import { EmptyState } from '@fokus/ui';
import Link from 'next/link';

export default function NotFound() {
  return <EmptyState illustration="search" title="Página não encontrada"><p>O endereço pode ter mudado ou não estar disponível neste piloto.</p><p><Link className="fs-btn fs-btn-primary" href="/">Voltar para o início</Link></p></EmptyState>;
}
