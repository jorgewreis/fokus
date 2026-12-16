import { ProcessPage } from '../../processes/process-page';

/** Ficha do processo em página própria (REI-843), pelo número CNJ. */
export default async function ProcessRoute({ params }: { params: Promise<{ cnj: string }> }) {
  const { cnj } = await params;
  return <ProcessPage cnj={decodeURIComponent(cnj)} />;
}
