import { PageHeading, PageShell } from '@fokus/ui';

export default function SettingsPage() {
  return (
    <PageShell>
      <PageHeading eyebrow="ESPAÇO DE TRABALHO" title="Configurações" description="Contexto e preferências desta unidade." />
      <section className="settings-grid" aria-label="Configurações da unidade">
        <article className="panel fs-card"><p className="eyebrow">UNIDADE ATIVA</p><h2>Vara Criminal · Ambiente de demonstração</h2><dl className="detail-list"><div><dt>Organização</dt><dd>Organização sintética</dd></div><div><dt>Origem dos dados</dt><dd>Dados de demonstração</dd></div><div><dt>Integração com sistema legado</dt><dd>Desativada</dd></div></dl></article>
        <article className="panel fs-card"><p className="eyebrow">SEGURANÇA</p><h2>Escopo do piloto</h2><p>Este ambiente usa registros fictícios. A unidade e a assinatura são conferidas pelo servidor para cada sessão autenticada.</p><p className="settings-status"><span className="environment-indicator" /> Nenhuma fonte de dados real conectada</p></article>
      </section>
    </PageShell>
  );
}
