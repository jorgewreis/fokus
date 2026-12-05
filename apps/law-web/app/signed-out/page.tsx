import { PageHeading, PageShell } from '@fokus/ui';

export default function SignedOutPage() {
  return (
    <PageShell>
      <PageHeading title="Você saiu do Fokus Law" description="A sessão deste aplicativo foi encerrada. A sessão do Fokus Cloud é encerrada no próprio Cloud." />
      <p><a className="fs-btn fs-btn-primary" href="/auth/login" target="_top">Entrar novamente</a></p>
    </PageShell>
  );
}
