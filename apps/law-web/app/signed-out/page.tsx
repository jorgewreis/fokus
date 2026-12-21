import { PageHeading, PageShell } from '@fokus/ui';
import { FokusSymbol } from '../fokus-symbol';

export default function SignedOutPage() {
  return (
    <PageShell>
      <FokusSymbol height={64} alt="Fokus" />
      <PageHeading title="Você saiu do Fokus Law" description="A sessão deste aplicativo foi encerrada. A sessão do Fokus Cloud é encerrada no próprio Cloud." />
      <p><a className="fs-btn fs-btn-primary" href="/auth/login" target="_top">Entrar novamente</a></p>
    </PageShell>
  );
}
