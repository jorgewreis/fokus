import { PageHeading, PageShell } from '@fokus/ui';
import { PrefillFromCloud } from './prefill-from-cloud';
import './support.css';

export const metadata = { title: 'Entrar em modo suporte' };

/**
 * ADR-0003, proposta B aprovada: dois passos. A unidade e o motivo seguem por POST para a rota de login,
 * que os guarda em cookies de curta duração e leva ao Fokus Cloud; a sessão volta já em modo suporte.
 * Quem vem de um chamado do Fokus Cloud encontra os campos preenchidos e só confirma.
 */
export default function SupportEntryPage() {
  return (
    <PageShell>
      <PageHeading title="Entrar em modo suporte" description="Acesso temporário da plataforma a uma unidade, para suporte. Toda ação fica registrada com o seu nome e o motivo." />
      <PrefillFromCloud formId="support-entry" />
      <form className="support-entry" id="support-entry" method="post" action="/auth/support/login" target="_top">
        <section className="fs-card support-entry__card">
          <h2 className="support-entry__step"><span className="support-entry__badge">1</span> Unidade e motivo</h2>
          <label>Organização<input name="organizationId" required maxLength={64} pattern="[A-Za-z0-9_.:\-]{1,64}" autoComplete="off" /></label>
          <label>Unidade<input name="unitId" required maxLength={64} pattern="[A-Za-z0-9_.:\-]{1,64}" autoComplete="off" /></label>
          <label>Número do chamado<input name="ticket" required minLength={3} maxLength={40} pattern="[A-Za-z0-9_.:\-]{3,40}" autoComplete="off" /></label>
          <label>Motivo do acesso<textarea name="reason" required minLength={10} maxLength={500} rows={3} /></label>
        </section>
        <section className="fs-card support-entry__card">
          <h2 className="support-entry__step"><span className="support-entry__badge support-entry__badge--next">2</span> Entrar com o Fokus Cloud</h2>
          <p>Você confirma a identidade com senha e segundo fator no Cloud e volta aqui já em modo suporte.</p>
          <ul>
            <li>30 minutos por acesso, sem renovação</li>
            <li>Mais de um acesso por chamado, com limite</li>
            <li>Só esta unidade</li>
            <li>Consulta e tabela de transições</li>
            <li>Ações registradas com o motivo</li>
          </ul>
          <div><button type="submit" className="fs-btn act-advance">Continuar</button></div>
        </section>
      </form>
    </PageShell>
  );
}
