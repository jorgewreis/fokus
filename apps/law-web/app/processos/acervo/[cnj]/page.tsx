import { permanentRedirect } from 'next/navigation';

/** O processo não tem mais página própria: o endereço antigo abre o card do processo no Acervo. */
export default async function ProcessRoute({ params }: { params: Promise<{ cnj: string }> }) {
  const { cnj } = await params;
  permanentRedirect(`/processos/acervo?cnj=${encodeURIComponent(decodeURIComponent(cnj))}`);
}
