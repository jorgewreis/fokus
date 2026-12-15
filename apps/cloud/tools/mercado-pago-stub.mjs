// Stub local da API de reembolsos do Mercado Pago para a suíte do backoffice
// com servidor real (playwright.backoffice-real.config.mjs). Escuta somente em
// 127.0.0.1 e nunca encaminha nada ao Mercado Pago de verdade.
//
// O comportamento é escolhido pelo identificador do pagamento no provedor, para
// que cada cenário seja determinístico:
//   pay-real-ok       201 com o reembolso aprovado;
//   pay-real-double   igual ao anterior, mas responde depois de 750 ms, para
//                     que um segundo clique caia enquanto a primeira chamada
//                     ainda está em andamento;
//   pay-real-pending  201 com status in_process; o GET seguinte devolve approved;
//   pay-real-timeout  recebe a chamada e não responde antes do tempo limite do
//                     cliente (use MERCADO_PAGO_TIMEOUT=2 na aplicação).
// Qualquer outro caminho ou pagamento responde 404.
//
// Rotas de controle: GET /__health, GET /__requests (registro das chamadas
// recebidas, sem cabeçalhos de autorização) e POST /__reset.
import { createServer } from 'node:http';

const port = Number(process.env.MERCADO_PAGO_STUB_PORT || 8765);
const holdMilliseconds = Number(process.env.MERCADO_PAGO_STUB_HOLD_MS || 30_000);
const BEHAVIOURS = {
    'pay-real-ok': { status: 'approved', delay: 0 },
    'pay-real-double': { status: 'approved', delay: 750 },
    'pay-real-pending': { status: 'in_process', delay: 0 },
    'pay-real-timeout': { hold: true },
};

let requests = [];
let refunds = new Map();
let sequence = 0;
const held = new Set();

const sendJson = (response, status, body) => {
    if (response.writableEnded || response.destroyed) return;
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(body));
};

const readBody = (request) => new Promise((resolve) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', () => resolve(''));
});

const parseJson = (text) => {
    try {
        return text ? JSON.parse(text) : {};
    } catch {
        return null;
    }
};

const record = (entry) => {
    requests.push({ ...entry, received_at: new Date().toISOString() });
};

const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const path = url.pathname;
    const body = await readBody(request);

    if (request.method === 'GET' && path === '/__health') {
        response.writeHead(200, { 'Content-Type': 'text/plain' });
        response.end('ok');
        return;
    }
    if (request.method === 'GET' && path === '/__requests') {
        sendJson(response, 200, requests);
        return;
    }
    if (request.method === 'POST' && path === '/__reset') {
        requests = [];
        refunds = new Map();
        sendJson(response, 200, { reset: true });
        return;
    }

    const create = path.match(/^\/v1\/payments\/([^/]+)\/refunds$/);
    const lookup = path.match(/^\/v1\/payments\/([^/]+)\/refunds\/([^/]+)$/);
    const authorized = /^Bearer \S+$/.test(String(request.headers.authorization || ''));

    if (request.method === 'POST' && create) {
        const paymentId = decodeURIComponent(create[1]);
        const payload = parseJson(body);
        const amount = payload && typeof payload.amount === 'number' ? payload.amount : null;
        record({
            method: 'POST', path, payment_id: paymentId, amount,
            idempotency_key: request.headers['x-idempotency-key'] || null, authorized,
        });
        const behaviour = BEHAVIOURS[paymentId];
        if (!behaviour) {
            sendJson(response, 404, { message: 'payment not found', status: 404 });
            return;
        }
        if (!authorized || amount === null) {
            sendJson(response, 400, { message: 'invalid request', status: 400 });
            return;
        }
        if (behaviour.hold) {
            // Mantém a conexão aberta sem responder; o cliente desiste pelo tempo limite.
            held.add(response);
            const timer = setTimeout(() => {
                held.delete(response);
                response.destroy();
            }, holdMilliseconds);
            response.on('close', () => {
                clearTimeout(timer);
                held.delete(response);
            });
            return;
        }
        sequence += 1;
        const refund = { id: 900_000 + sequence, payment_id: paymentId, amount, status: behaviour.status };
        refunds.set(String(refund.id), refund);
        setTimeout(() => sendJson(response, 201, refund), behaviour.delay);
        return;
    }

    if (request.method === 'GET' && lookup) {
        const paymentId = decodeURIComponent(lookup[1]);
        const refundId = decodeURIComponent(lookup[2]);
        record({ method: 'GET', path, payment_id: paymentId, refund_id: refundId, amount: null, idempotency_key: null, authorized });
        const refund = refunds.get(refundId);
        if (!refund || refund.payment_id !== paymentId || !authorized) {
            sendJson(response, 404, { message: 'refund not found', status: 404 });
            return;
        }
        // Na consulta, o reembolso pendente já foi processado pelo provedor.
        if (refund.status === 'in_process') refund.status = 'approved';
        sendJson(response, 200, refund);
        return;
    }

    record({ method: request.method, path, payment_id: null, amount: null, idempotency_key: null, authorized });
    sendJson(response, 404, { message: 'not found', status: 404 });
});

server.listen(port, '127.0.0.1');
for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
        for (const response of held) response.destroy();
        server.close(() => process.exit(0));
    });
}
