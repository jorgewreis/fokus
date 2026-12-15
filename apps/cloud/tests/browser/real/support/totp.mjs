import { createHmac } from 'node:crypto';

// TOTP (RFC 6238): HMAC-SHA1, 6 dígitos, janela de 30 s. Mesmo algoritmo de
// App\Support\Totp, reimplementado aqui para a suíte gerar o código como um
// aplicativo autenticador faria.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const TOTP_STEP_SECONDS = 30;

export function base32Decode(secret) {
    let bits = '';
    for (const character of String(secret).toUpperCase().replace(/=+$/, '')) {
        const index = ALPHABET.indexOf(character);
        if (index === -1) throw new Error('Segredo TOTP fora do alfabeto base32.');
        bits += index.toString(2).padStart(5, '0');
    }
    const bytes = [];
    for (let offset = 0; offset + 8 <= bits.length; offset += 8) {
        bytes.push(Number.parseInt(bits.slice(offset, offset + 8), 2));
    }
    return Buffer.from(bytes);
}

export function totpCounter(now = Date.now()) {
    return Math.floor(now / 1000 / TOTP_STEP_SECONDS);
}

export function totp(secret, { now = Date.now(), digits = 6 } = {}) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(totpCounter(now)));
    const hash = createHmac('sha1', base32Decode(secret)).update(counter).digest();
    const offset = hash[hash.length - 1] & 0x0f;
    const value = ((hash[offset] & 0x7f) << 24) | (hash[offset + 1] << 16) | (hash[offset + 2] << 8) | hash[offset + 3];
    return String(value % 10 ** digits).padStart(digits, '0');
}

/** Milissegundos até o início da próxima janela de 30 s. */
export function millisecondsUntilNextWindow(now = Date.now()) {
    return TOTP_STEP_SECONDS * 1000 - (now % (TOTP_STEP_SECONDS * 1000));
}

// Vetor do apêndice B da RFC 6238 (segredo ASCII "12345678901234567890", T = 59 s,
// 94287082 com 8 dígitos). Falha cedo se a implementação divergir da norma.
export function assertRfc6238Vector() {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    if (totp(secret, { now: 59_000, digits: 8 }) !== '94287082' || totp(secret, { now: 59_000 }) !== '287082') {
        throw new Error('Implementação TOTP divergente da RFC 6238.');
    }
}
