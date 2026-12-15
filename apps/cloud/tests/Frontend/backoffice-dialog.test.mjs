// Regras de resposta do diálogo de confirmação do backoffice (REI-792 etapa 5b).
// Roda sem jsdom, em `npm run backoffice:contract:check`: um DOM mínimo, só com o
// que a primitiva usa, executa o próprio backoffice-dialog.js num contexto isolado.
// O comportamento do <dialog> no navegador é conferido em
// tests/browser/backoffice-dialog.spec.mjs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../../public/backoffice/assets/js/backoffice-dialog.js', import.meta.url), 'utf8');

class FakeEvent {
    constructor(type, init = {}) {
        Object.assign(this, { bubbles: true, ...init });
        this.type = type;
        this.defaultPrevented = false;
        this.stopped = false;
    }

    preventDefault() { this.defaultPrevented = true; }

    stopPropagation() { this.stopped = true; }
}

class FakeTarget {
    constructor() { this.listeners = []; }

    addEventListener(type, listener, options) {
        this.listeners.push({ type, listener, capture: options === true || Boolean(options?.capture) });
    }

    removeEventListener(type, listener, options) {
        const capture = options === true || Boolean(options?.capture);
        this.listeners = this.listeners.filter((entry) => !(entry.type === type && entry.listener === listener && entry.capture === capture));
    }

    invoke(event, capture) {
        for (const entry of [...this.listeners]) {
            if (entry.type === event.type && entry.capture === capture) entry.listener.call(this, event);
        }
    }
}

class FakeElement extends FakeTarget {
    constructor(document, tagName) {
        super();
        this.ownerDocument = document;
        this.tagName = tagName.toUpperCase();
        this.children = [];
        this.parentElement = null;
        this.attributes = new Map();
        this.dataset = {};
        this.className = '';
        this.id = '';
        this.textContent = '';
        this.inert = false;
        this.disabled = false;
    }

    get isConnected() {
        let node = this;
        while (node.parentElement) node = node.parentElement;
        return node === this.ownerDocument.documentElement;
    }

    setAttribute(name, value) { this.attributes.set(name, String(value)); }

    getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }

    removeAttribute(name) { this.attributes.delete(name); }

    append(...nodes) {
        for (const node of nodes) {
            node.remove();
            node.parentElement = this;
            this.children.push(node);
        }
    }

    remove() {
        if (!this.parentElement) return;
        const siblings = this.parentElement.children;
        siblings.splice(siblings.indexOf(this), 1);
        this.parentElement = null;
    }

    contains(node) {
        for (let current = node; current; current = current.parentElement) if (current === this) return true;
        return false;
    }

    focus() {
        for (let node = this; node; node = node.parentElement) if (node.inert) return;
        if (this.disabled || !this.isConnected) return;
        this.ownerDocument.activeElement = this;
    }

    getBoundingClientRect() { return { left: 100, top: 100, right: 500, bottom: 300 }; }

    find(predicate) {
        for (const child of this.children) {
            if (predicate(child)) return child;
            const match = child.find(predicate);
            if (match) return match;
        }
        return null;
    }
}

class FakeDialog extends FakeElement {
    constructor(document) {
        super(document, 'dialog');
        this.open = false;
        this.returnValue = '';
    }

    showModal() {
        assert.equal(this.isConnected, true, 'showModal() exige o diálogo no documento');
        assert.equal(this.open, false, 'showModal() num diálogo já aberto lança erro no navegador');
        this.open = true;
    }

    // Como no navegador: o evento close chega numa tarefa depois do close().
    close(value) {
        if (!this.open) return;
        this.open = false;
        if (value !== undefined) this.returnValue = value;
        setImmediate(() => this.ownerDocument.dispatch(this, new FakeEvent('close', { bubbles: false })));
    }
}

function createEnvironment() {
    const window = new FakeTarget();
    const document = new FakeTarget();
    document.createElement = (tag) => (tag === 'dialog' ? new FakeDialog(document) : new FakeElement(document, tag));
    document.documentElement = new FakeElement(document, 'html');
    document.body = new FakeElement(document, 'body');
    document.documentElement.append(document.body);
    document.activeElement = document.body;
    document.getElementById = (id) => (document.documentElement.id === id ? document.documentElement : document.documentElement.find((node) => node.id === id));
    // Captura da janela ao alvo e, se o evento borbulha, volta até a janela.
    document.dispatch = (target, event) => {
        const path = [];
        for (let node = target; node; node = node.parentElement) path.unshift(node);
        const route = [window, document, ...path];
        event.target = target;
        for (const node of route.slice(0, -1)) {
            node.invoke(event, true);
            if (event.stopped) return event;
        }
        target.invoke(event, true);
        target.invoke(event, false);
        if (event.stopped || !event.bubbles) return event;
        for (const node of route.slice(0, -1).reverse()) {
            node.invoke(event, false);
            if (event.stopped) return event;
        }
        return event;
    };
    window.event = undefined;

    const page = document.createElement('div');
    page.id = 'page-content';
    const opener = document.createElement('button');
    opener.id = 'company-remove-1';
    page.append(opener);
    document.body.append(page);
    opener.focus();

    vm.runInNewContext(source, { window, document, HTMLElement: FakeElement, setImmediate });
    const api = window.BackofficeDialog;
    const dialog = () => document.body.children.find((node) => node instanceof FakeDialog) || null;
    const button = (action) => dialog()?.find((node) => node.dataset.dialogAction === action) || null;
    const click = (target, init = {}) => document.dispatch(target, new FakeEvent('click', init));
    const key = (target, keyName, init = {}) => document.dispatch(target, new FakeEvent('keydown', { key: keyName, ...init }));
    return { window, document, page, opener, api, dialog, button, click, key };
}

const destructive = { title: 'Remover esta empresa?', message: 'A empresa sai da listagem do backoffice.', confirmText: 'Remover empresa', cancelText: 'Voltar', variant: 'danger' };
const pending = (promise) => Promise.race([promise.then(() => 'resolvido'), new Promise((resolve) => setImmediate(() => setImmediate(() => resolve('pendente'))))]);

test('só o botão de confirmar devolve true; o foco volta a quem abriu', async () => {
    const env = createEnvironment();
    const answer = env.api.confirm(destructive);
    assert.equal(env.api.isOpen(), true);
    assert.equal(env.dialog().open, true);
    env.click(env.button('confirm'));
    assert.equal(await answer, true);
    assert.equal(env.dialog(), null, 'o diálogo sai do DOM ao fechar');
    assert.equal(env.api.isOpen(), false);
    assert.equal(env.document.activeElement, env.opener);
});

test('Cancelar devolve false', async () => {
    const env = createEnvironment();
    const answer = env.api.confirm(destructive);
    env.click(env.button('cancel'));
    assert.equal(await answer, false);
    assert.equal(env.document.activeElement, env.opener);
});

test('o foco começa em Cancelar e Enter nele devolve false', async () => {
    for (const variant of ['danger', 'warning', 'primary']) {
        const env = createEnvironment();
        const answer = env.api.confirm({ ...destructive, variant });
        assert.equal(env.document.activeElement, env.button('cancel'), `${variant}: foco inicial em Cancelar`);
        assert.equal(env.button('cancel').autofocus, true);
        // Enter num botão vira o clique dele: a tecla sozinha não confirma nada.
        env.key(env.document.activeElement, 'Enter');
        assert.equal(await pending(answer), 'pendente');
        env.click(env.document.activeElement);
        assert.equal(await answer, false, variant);
    }
});

test('Esc devolve false e não chega aos ouvintes do documento', async () => {
    const env = createEnvironment();
    let documentEscapes = 0;
    env.document.addEventListener('keydown', (event) => { if (event.key === 'Escape') documentEscapes += 1; });
    const answer = env.api.confirm(destructive);
    const escape = env.key(env.button('cancel'), 'Escape');
    assert.equal(escape.defaultPrevented, false, 'o Esc continua fechando o diálogo nativo');
    assert.equal(documentEscapes, 0, 'drawer e atalhos do shell não recebem o Esc do diálogo');
    // Pedido de fechamento do navegador: close() sem valor de retorno.
    env.dialog().close();
    assert.equal(await answer, false);
    assert.equal(env.document.activeElement, env.opener);
});

test('clique no fundo devolve false; clique na caixa do diálogo não fecha', async () => {
    const env = createEnvironment();
    const answer = env.api.confirm(destructive);
    env.click(env.dialog(), { clientX: 200, clientY: 200 });
    assert.equal(await pending(answer), 'pendente');
    env.click(env.dialog(), { clientX: 20, clientY: 20 });
    assert.equal(await answer, false);
});

test('clique dentro do diálogo não chega ao "clique fora" dos overlays', async () => {
    const env = createEnvironment();
    let outside = 0;
    env.document.addEventListener('click', () => { outside += 1; }, true);
    const answer = env.api.confirm(destructive);
    env.click(env.button('cancel'));
    assert.equal(await answer, false);
    assert.equal(outside, 0);
    env.click(env.opener);
    assert.equal(outside, 1, 'fora do diálogo o clique segue normal');
});

test('Tab e Shift+Tab ficam entre os botões do diálogo', () => {
    const env = createEnvironment();
    env.api.confirm(destructive);
    const cancel = env.button('cancel');
    const confirm = env.button('confirm');
    confirm.focus();
    assert.equal(env.key(confirm, 'Tab').defaultPrevented, true);
    assert.equal(env.document.activeElement, cancel);
    assert.equal(env.key(cancel, 'Tab', { shiftKey: true }).defaultPrevented, true);
    assert.equal(env.document.activeElement, confirm);
    assert.equal(env.key(confirm, 'Tab', { shiftKey: true }).defaultPrevented, false, 'entre os botões o navegador move o foco');
});

test('semântica: alertdialog modal com título e descrição; texto nunca vira HTML', async () => {
    const env = createEnvironment();
    const answer = env.api.confirm({ ...destructive, title: '<img src=x>', variant: 'inexistente' });
    const dialog = env.dialog();
    assert.equal(dialog.getAttribute('role'), 'alertdialog');
    assert.equal(dialog.getAttribute('aria-modal'), 'true');
    const title = env.document.getElementById(dialog.getAttribute('aria-labelledby'));
    assert.equal(title.tagName, 'H2');
    assert.equal(title.textContent, '<img src=x>');
    assert.equal(env.document.getElementById(dialog.getAttribute('aria-describedby')).textContent, destructive.message);
    assert.equal(dialog.dataset.variant, 'danger', 'variante desconhecida vira perigo');
    assert.match(env.button('confirm').className, /\bfs-btn-danger\b/);
    assert.equal(env.button('confirm').textContent, 'Remover empresa');
    assert.equal(env.button('cancel').textContent, 'Voltar');
    assert.equal(env.button('cancel').type, 'button');
    env.click(env.button('cancel'));
    await answer;

    const plain = env.api.confirm({ title: 'Baixar o relatório?', variant: 'primary' });
    assert.equal(env.dialog().getAttribute('aria-describedby'), null, 'sem mensagem, sem aria-describedby');
    assert.match(env.button('confirm').className, /\bfs-btn-primary\b/);
    assert.equal(env.button('confirm').textContent, 'Confirmar');
    assert.equal(env.button('cancel').textContent, 'Cancelar');
    env.click(env.button('confirm'));
    assert.equal(await plain, true);
});

test('quem abriu saiu do DOM: foco vai para returnFocus, o mesmo id ou a página', async () => {
    const env = createEnvironment();
    const replacement = env.document.createElement('button');
    let answer = env.api.confirm({ ...destructive, returnFocus: () => replacement });
    env.page.append(replacement);
    env.opener.remove();
    env.click(env.button('confirm'));
    await answer;
    assert.equal(env.document.activeElement, replacement);

    // Lista redesenhada: o botão novo tem o mesmo id do antigo.
    const env2 = createEnvironment();
    answer = env2.api.confirm(destructive);
    env2.opener.remove();
    const redrawn = env2.document.createElement('button');
    redrawn.id = 'company-remove-1';
    env2.page.append(redrawn);
    env2.click(env2.button('cancel'));
    await answer;
    assert.equal(env2.document.activeElement, redrawn);

    const env3 = createEnvironment();
    answer = env3.api.confirm(destructive);
    env3.opener.remove();
    env3.click(env3.button('cancel'));
    await answer;
    assert.equal(env3.document.activeElement, env3.page);
});

test('um segundo pedido com um diálogo aberto devolve false sem abrir outro', async () => {
    const env = createEnvironment();
    const first = env.api.confirm(destructive);
    assert.equal(await env.api.confirm({ title: 'Outro?' }), false);
    assert.equal(env.document.body.children.filter((node) => node instanceof FakeDialog).length, 1);
    env.click(env.button('confirm'));
    assert.equal(await first, true);
});

test('a resposta sai no clique, antes do evento close do navegador', async () => {
    for (const button of ['cancel', 'confirm']) {
        const env = createEnvironment();
        let answered = null;
        const answer = env.api.confirm(destructive).then((value) => { answered = value; return value; });
        env.click(env.button(button));
        // Só microtarefas: o close do FakeDialog, como o do navegador, chega numa tarefa depois.
        for (let i = 0; i < 5; i += 1) await Promise.resolve();
        assert.equal(answered, button === 'confirm', `${button}: respondido antes do evento close`);
        assert.equal(env.api.isOpen(), false);
        await answer;
    }
});

test('pedido logo depois de fechar, antes do evento close, abre o novo diálogo', async () => {
    const env = createEnvironment();
    const first = env.api.confirm(destructive);
    // Cancelar fecha o <dialog> na hora; o evento close só chega numa tarefa seguinte.
    env.click(env.button('cancel'));
    const second = env.api.confirm({ title: 'Sair sem salvar?' });
    assert.equal(await first, false);
    assert.equal(await pending(second), 'pendente', 'o segundo pedido abriu em vez de ser recusado');
    assert.equal(env.document.body.children.filter((node) => node instanceof FakeDialog).length, 1);
    env.click(env.button('confirm'));
    assert.equal(await second, true);
});

test('guarda do bfcache: suspensão fecha com false e documento inerte não abre diálogo', async () => {
    const env = createEnvironment();
    const answer = env.api.confirm(destructive);
    env.document.documentElement.inert = true;
    env.window.invoke(new FakeEvent('fokus:backoffice-suspend'), false);
    assert.equal(await answer, false);
    assert.equal(env.dialog(), null);
    assert.equal(env.api.isOpen(), false);
    assert.equal(await env.api.confirm(destructive), false, 'suspenso: responde não sem abrir');
    assert.equal(env.dialog(), null);

    env.document.documentElement.inert = false;
    env.window.invoke(new FakeEvent('fokus:backoffice-resume'), false);
    const resumed = env.api.confirm(destructive);
    assert.equal(env.dialog().open, true);
    env.click(env.button('confirm'));
    assert.equal(await resumed, true);

    // <html> inerte sem suspensão anunciada: o diálogo também não abre.
    env.document.documentElement.inert = true;
    assert.equal(await env.api.confirm(destructive), false);
    assert.equal(env.dialog(), null);
});

test('o Esc que pediu a confirmação não fecha o diálogo recém-aberto', async () => {
    const env = createEnvironment();
    const escape = new FakeEvent('keydown', { key: 'Escape' });
    env.window.event = escape;
    const answer = env.api.confirm(destructive);
    env.window.event = undefined;
    assert.equal(escape.defaultPrevented, true);
    assert.equal(env.dialog().open, true);
    env.click(env.button('confirm'));
    assert.equal(await answer, true);

    const env2 = createEnvironment();
    const enter = new FakeEvent('keydown', { key: 'Enter' });
    env2.window.event = enter;
    const other = env2.api.confirm(destructive);
    assert.equal(enter.defaultPrevented, false, 'outras teclas não são tocadas');
    env2.click(env2.button('cancel'));
    assert.equal(await other, false);
});
