import { permanentRedirect } from 'next/navigation';

/** O endereço antigo do processo leva à página própria (REI-843). */
export default async function ProcessRoute({ params }: { params: Promise<{ cnj: string }> }) {
  const { cnj } = await params;
  permanentRedirect(`/processos/${encodeURIComponent(decodeURIComponent(cnj))}`);
}
