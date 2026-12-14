'use client';

import { Card, Spinner } from '@fokus/ui';
import { useState } from 'react';
import { legacyFrameUrl, legacyOrigin } from '../legacy';

/**
 * Tela do site antigo da Vara dentro do conteúdo do Fokus (Etapa 1 da migração). O site confere
 * sessão e perfil a cada abertura; o Fokus só escolhe qual chave abrir.
 */
export function LegacyFrame({ pageKey, label, group }: { pageKey: string; label: string; group: string }) {
  const [loaded, setLoaded] = useState(false);
  if (!legacyOrigin) {
    return (
      // h1, não o h2 do StateCard: aqui o cartão é a própria página.
      <Card className="route-state" role="status">
        <h1>{label}</h1>
        <p>As telas do site da Vara não estão ligadas nesta instalação.</p>
      </Card>
    );
  }
  const src = legacyFrameUrl(legacyOrigin, pageKey);
  return (
    <section className="legacy-page" aria-labelledby="legacy-page-title">
      <header className="legacy-page__heading">
        <div>
          <p className="legacy-page__eyebrow">{`Antigo · ${group}`}</p>
          <h1 id="legacy-page-title">{label}</h1>
        </div>
        <a className="legacy-page__open" href={src} target="_blank" rel="noopener">Abrir em nova aba</a>
      </header>
      <div className="legacy-page__frame" data-loaded={loaded}>
        {!loaded && <div className="legacy-page__loading" role="status"><Spinner /> Carregando a tela do site da Vara…</div>}
        {/* sandbox (REI-688): a tela PHP roda com scripts, formulários, downloads e janelas, mas só navega a janela de cima
            por clique do usuário; `allow-popups-to-escape-sandbox` deixa o que ela abre em nova aba sair sem a restrição. */}
        <iframe
          key={src}
          src={src}
          title={`${label} (site da Vara)`}
          onLoad={() => setLoaded(true)}
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-top-navigation-by-user-activation"
        />
      </div>
    </section>
  );
}
