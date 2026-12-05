'use client';

import Button from '@atlaskit/button/default/button';

export default function ErrorState({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <section className="route-state fs-card" role="alert"><p className="eyebrow">NÃO FOI POSSÍVEL ABRIR ESTA ÁREA</p><h2>Algo saiu do esperado</h2><p>Tente carregar a página novamente. O restante da unidade permanece disponível.</p><Button appearance="primary" onClick={reset}>Tentar novamente</Button></section>;
}
