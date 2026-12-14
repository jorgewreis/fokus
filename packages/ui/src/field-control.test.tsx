import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Field } from './field-control';

describe('Field', () => {
  it('names the control by its label only and ties the hint to it', () => {
    const html = renderToStaticMarkup(
      <Field className="permissions-field" label="Perfil" hint="Pode mudar depois.">{(control) => <select {...control}><option>Servidor</option></select>}</Field>,
    );
    const id = /<label for="([^"]+)">Perfil<\/label>/.exec(html)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`<select id="${id}" aria-describedby="${id}-hint">`);
    expect(html).toContain(`<span class="field-hint" id="${id}-hint">Pode mudar depois.</span>`);
    expect(html).not.toContain('aria-invalid');
    expect(html).toMatch(/^<div class="permissions-field"><label/);
  });

  it('marks the control invalid and points it to the error, announced only when asked', () => {
    const quiet = renderToStaticMarkup(<Field label="CPF" error="Informe o CPF.">{(control) => <input {...control} />}</Field>);
    expect(quiet).toMatch(/<input id="([^"]+)" aria-invalid="true" aria-describedby="\1-error"\/>/);
    expect(quiet).toContain('class="panel-error"');
    expect(quiet).not.toContain('role="alert"');
    const loud = renderToStaticMarkup(<Field label="CPF" error="Informe o CPF." errorClassName="pf-error" announceError hint="Só números.">{(control) => <input {...control} />}</Field>);
    expect(loud).toMatch(/aria-describedby="([^"]+)-hint \1-error"/);
    expect(loud).toContain('class="pf-error"');
    expect(loud).toContain('role="alert"');
  });

  it('draws nothing extra when the error is false', () => {
    const html = renderToStaticMarkup(<Field label="Nome" error={false}>{(control) => <input {...control} />}</Field>);
    expect(html).not.toContain('aria-invalid');
    expect(html).not.toContain('aria-describedby');
  });
});
