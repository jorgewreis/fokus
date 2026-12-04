import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import QRCode from 'qrcode';
import { createCpfIdentityHash, isValidCpf, type SessionStore } from '@fokus/auth';
import type { LawProfileStore, TenantContextResolver } from './tenancy.js';
import { sameSiteAttributes, type CookieSite } from './auth.js';
import { MAX_TOTP_ATTEMPTS, type LegacyBridgeStore } from './legacy-bridge-store.js';
import { generateTotpSecret, matchTotp, otpauthUri, type SecretBox } from './totp.js';

/**
 * Ponte de identidade do site legado da Vara, com segundo fator TOTP no próprio módulo.
 *
 * 1. O site PHP, que já autenticou o usuário com CPF e senha, emite uma asserção HS256
 *    de curtíssima validade e a envia por POST de formulário a /auth/legacy-bridge.
 * 2. A API valida assinatura, emissor, audiência, validade, origem e uso único, resolve a
 *    unidade pelo cadastro autorizado e cria apenas uma etapa pendente (cookie próprio, 5 min).
 * 3. O law-web mostra a tela de TOTP: cadastro com QR Code no primeiro acesso, código depois.
 * 4. Só com o código correto a API cria a sessão Law, com mfaMethods ['totp'], cumprindo o REI-505.
 */

export const LEGACY_BRIDGE_AUDIENCE = 'fokus-law-legacy-bridge';
const MAX_ASSERTION_LENGTH = 4096;
const MAX_LIFETIME_SECONDS = 120;
const CLOCK_SKEW_SECONDS = 5;
const PENDING_TTL_MS = 5 * 60_000;

export type LegacyBridgeConfig = {
  issuer: string;
  secret: string;
  /** Origem exata do site legado, conferida no cabeçalho Origin do POST. */
  legacyOrigin: string;
  /** Página do law-web que pede o código TOTP (ex.: https://law.fokuscloud.com.br/auth/totp). */
  totpUrl: string;
  /** Chave AES-256 (base64) que cifra os segredos TOTP em repouso. */
  totpEncryptionKey: string;
  /** Nome exibido no aplicativo autenticador. */
  totpIssuerLabel: string;
};

export type LegacyBridgeClaims = {
  issuer: string;
  subject: string;
  cpf: string;
  displayName?: string;
  issuedAt: number;
  expiresAt: number;
  tokenId: string;
};

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

function decodeSegment(segment: string): unknown {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) return null;
  try {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

/** Lê a configuração da ponte. Retorna null quando desligada. */
export function readLegacyBridgeConfig(env: NodeJS.ProcessEnv = process.env): LegacyBridgeConfig | null {
  if (env.LAW_LEGACY_BRIDGE_ENABLED !== 'true') return null;
  const issuer = env.LAW_LEGACY_BRIDGE_ISSUER ?? '';
  const secret = env.LAW_LEGACY_BRIDGE_SECRET ?? '';
  const legacyOrigin = env.LAW_LEGACY_BRIDGE_ORIGIN ?? '';
  const totpUrl = env.LAW_LEGACY_BRIDGE_TOTP_URL ?? '';
  const totpEncryptionKey = env.LAW_TOTP_ENCRYPTION_KEY ?? '';
  const totpIssuerLabel = env.LAW_TOTP_ISSUER_LABEL || 'Fokus Vara';
  if (!/^[A-Za-z0-9:._/-]{3,255}$/.test(issuer)) throw new Error('LAW_LEGACY_BRIDGE_ISSUER inválido.');
  if (Buffer.byteLength(secret) < 32) throw new Error('LAW_LEGACY_BRIDGE_SECRET deve conter ao menos 32 bytes.');
  if (Buffer.from(totpEncryptionKey, 'base64').length !== 32) {
    throw new Error('LAW_TOTP_ENCRYPTION_KEY deve ser uma chave de 32 bytes em base64.');
  }
  if (!/^[^:]{1,64}$/.test(totpIssuerLabel)) throw new Error('LAW_TOTP_ISSUER_LABEL inválido.');
  let origin: URL;
  let target: URL;
  try {
    origin = new URL(legacyOrigin);
    target = new URL(totpUrl);
  } catch {
    throw new Error('LAW_LEGACY_BRIDGE_ORIGIN e LAW_LEGACY_BRIDGE_TOTP_URL devem ser URLs absolutas.');
  }
  if (origin.origin !== legacyOrigin || !['https:', 'http:'].includes(origin.protocol)) {
    throw new Error('LAW_LEGACY_BRIDGE_ORIGIN deve ser uma origem, sem caminho.');
  }
  if (!['https:', 'http:'].includes(target.protocol)) throw new Error('LAW_LEGACY_BRIDGE_TOTP_URL inválida.');
  return { issuer, secret, legacyOrigin, totpUrl, totpEncryptionKey, totpIssuerLabel };
}

/** Valida a asserção compacta HS256 emitida pelo site legado. Retorna null em qualquer falha. */
export function verifyLegacyAssertion(assertion: string, config: Pick<LegacyBridgeConfig, 'issuer' | 'secret'>,
  now = Date.now()): LegacyBridgeClaims | null {
  if (typeof assertion !== 'string' || assertion.length > MAX_ASSERTION_LENGTH) return null;
  const parts = assertion.split('.');
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];

  const header = decodeSegment(headerPart) as { alg?: unknown; typ?: unknown } | null;
  if (!header || header.alg !== 'HS256' || (header.typ !== undefined && header.typ !== 'JWT')) return null;

  if (!/^[A-Za-z0-9_-]+$/.test(signaturePart)) return null;
  const expected = createHmac('sha256', config.secret).update(`${headerPart}.${payloadPart}`).digest();
  const received = Buffer.from(signaturePart, 'base64url');
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;

  const claims = decodeSegment(payloadPart) as Record<string, unknown> | null;
  if (!claims || typeof claims !== 'object') return null;
  const { iss, aud, sub, cpf, name, iat, exp, jti } = claims;
  const nowSeconds = Math.floor(now / 1000);
  if (iss !== config.issuer || aud !== LEGACY_BRIDGE_AUDIENCE) return null;
  if (typeof sub !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(sub)) return null;
  if (!isValidCpf(cpf)) return null;
  if (!Number.isSafeInteger(iat) || !Number.isSafeInteger(exp)) return null;
  const issuedAt = iat as number;
  const expiresAt = exp as number;
  if (issuedAt > nowSeconds + CLOCK_SKEW_SECONDS || expiresAt <= nowSeconds) return null;
  if (expiresAt <= issuedAt || expiresAt - issuedAt > MAX_LIFETIME_SECONDS) return null;
  if (typeof jti !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(jti)) return null;
  if (name !== undefined && (typeof name !== 'string' || name.trim().length === 0 || name.length > 160)) return null;

  return {
    issuer: iss,
    subject: sub,
    cpf,
    ...(typeof name === 'string' ? { displayName: name.trim() } : {}),
    issuedAt: issuedAt * 1000,
    expiresAt: expiresAt * 1000,
    tokenId: jti,
  };
}

export type LegacyBridgeOptions = {
  config: LegacyBridgeConfig;
  store: SessionStore;
  bridgeStore: LegacyBridgeStore;
  secretBox: SecretBox;
  tenantContextResolver: TenantContextResolver;
  profileStore: LawProfileStore;
  cpfIdentitySecret: string;
  /** Origem do law-web, exigida no POST do código (mesma regra de CSRF por origem da API). */
  webOrigin: string | null;
  secureCookies: boolean;
  cookieSite?: CookieSite;
};

function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header || header.length > 8192) return undefined;
  for (const pair of header.split(';')) {
    const separator = pair.indexOf('=');
    if (separator > 0 && pair.slice(0, separator).trim() === name) return pair.slice(separator + 1).trim();
  }
  return undefined;
}

export function registerLegacyBridge(app: FastifyInstance, options: LegacyBridgeOptions): void {
  const { config, bridgeStore, secretBox } = options;
  const pendingCookie = options.secureCookies ? '__Host-law_bridge_pending' : 'law_bridge_pending';
  const cookie = (value: string, maxAge: number) =>
    `${pendingCookie}=${value}; Path=/; Max-Age=${maxAge}; ${sameSiteAttributes(options.cookieSite ?? 'strict', options.secureCookies)}; HttpOnly`;

  async function loadPending(request: FastifyRequest) {
    const id = readCookie(request.headers.cookie, pendingCookie);
    if (!id || id.length > 64 || !/^[A-Za-z0-9_-]+$/.test(id)) return null;
    const idHash = sha256(id);
    const pending = await bridgeStore.getPending(idHash);
    return pending ? { idHash, pending } : null;
  }

  const reject = (reply: FastifyReply, code: number, error: string) =>
    reply.header('Cache-Control', 'no-store').code(code).send({ error });

  app.register(async (scope) => {
    // Formulário HTML simples; evita dependência extra só para um campo.
    scope.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 8192 },
      (_request, body, done) => {
        try {
          done(null, Object.fromEntries(new URLSearchParams(body as string)));
        } catch (error) {
          done(error as Error, undefined);
        }
      });

    scope.post<{ Body: { assertion?: string } }>('/auth/legacy-bridge', {
      config: { auth: 'public' },
      schema: {
        body: {
          type: 'object', additionalProperties: false, required: ['assertion'],
          properties: { assertion: { type: 'string', minLength: 1, maxLength: MAX_ASSERTION_LENGTH } },
        },
      },
    }, async (request, reply) => {
      reply.header('Referrer-Policy', 'no-referrer');
      if (request.headers.origin !== config.legacyOrigin) return reject(reply, 403, 'request_rejected');
      const claims = verifyLegacyAssertion(request.body.assertion ?? '', config);
      if (!claims) return reject(reply, 401, 'invalid_identity_token');
      try {
        const tenant = await options.tenantContextResolver.resolve(claims.issuer, claims.subject, claims.cpf);
        if (!tenant) return reject(reply, 403, 'unit_context_unavailable');
        if (!await options.store.consumeTokenId(sha256(`legacy-bridge:${claims.tokenId}`), claims.expiresAt)) {
          return reject(reply, 401, 'invalid_identity_token');
        }
        if (claims.displayName) {
          await options.profileStore.saveDisplayName(claims.issuer, claims.subject, tenant, claims.displayName);
        }
        const id = randomBytes(32).toString('base64url');
        const now = Date.now();
        await bridgeStore.createPending(sha256(id), {
          issuer: claims.issuer,
          subject: claims.subject,
          cpfHash: createCpfIdentityHash(claims.cpf, options.cpfIdentitySecret),
          organizationId: tenant.organizationId,
          unitId: tenant.unitId,
          authenticatedAt: Math.min(claims.issuedAt, now),
          expiresAt: now + PENDING_TTL_MS,
        });
        reply.header('Cache-Control', 'no-store');
        reply.header('Set-Cookie', cookie(id, PENDING_TTL_MS / 1000));
        return reply.redirect(config.totpUrl, 303);
      } catch (error) {
        request.log.error({ err: error }, 'Legacy bridge identity context or store is unavailable');
        return reject(reply, 503, 'authentication_unavailable');
      }
    });

    scope.get('/auth/legacy-bridge/totp', { config: { auth: 'public' } }, async (request, reply) => {
      const loaded = await loadPending(request);
      if (!loaded) return reject(reply, 401, 'bridge_pending_missing');
      const { idHash, pending } = loaded;
      reply.header('Cache-Control', 'no-store');
      if (await bridgeStore.getFactor(pending.issuer, pending.subject)) {
        return { enrollmentRequired: false, attemptsLeft: Math.max(0, MAX_TOTP_ATTEMPTS - pending.attempts) };
      }
      let secret: string;
      if (pending.enrollmentSecret) {
        secret = secretBox.open(pending.enrollmentSecret);
      } else {
        secret = generateTotpSecret();
        await bridgeStore.setEnrollmentSecret(idHash, secretBox.seal(secret));
        const reread = await bridgeStore.getPending(idHash);
        if (reread?.enrollmentSecret) secret = secretBox.open(reread.enrollmentSecret);
      }
      const uri = otpauthUri(secret, config.totpIssuerLabel, `usuario-${pending.subject}`);
      const qrSvg = await QRCode.toString(uri, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 });
      return { enrollmentRequired: true, secret, otpauthUri: uri, qrSvg, attemptsLeft: Math.max(0, MAX_TOTP_ATTEMPTS - pending.attempts) };
    });

    scope.post<{ Body: { code: string } }>('/auth/legacy-bridge/totp', {
      config: { auth: 'public' },
      schema: {
        body: {
          type: 'object', additionalProperties: false, required: ['code'],
          properties: { code: { type: 'string', pattern: '^[0-9]{6}$' } },
        },
      },
    }, async (request, reply) => {
      if (options.webOrigin === null || request.headers.origin !== options.webOrigin) return reject(reply, 403, 'request_rejected');
      const loaded = await loadPending(request);
      if (!loaded) return reject(reply, 401, 'bridge_pending_missing');
      const { idHash, pending } = loaded;
      try {
        if (!await bridgeStore.registerAttempt(idHash)) {
          await bridgeStore.deletePending(idHash);
          reply.header('Set-Cookie', cookie('', 0));
          return reject(reply, 429, 'too_many_attempts');
        }
        const now = Date.now();
        const factor = await bridgeStore.getFactor(pending.issuer, pending.subject);
        let accepted = false;
        if (factor) {
          const step = matchTotp(secretBox.open(factor.secretCiphertext), request.body.code, now);
          accepted = step !== null && await bridgeStore.useStep(pending.issuer, pending.subject, step);
        } else if (pending.enrollmentSecret) {
          const step = matchTotp(secretBox.open(pending.enrollmentSecret), request.body.code, now);
          accepted = step !== null
            && await bridgeStore.createFactor(pending.issuer, pending.subject, pending.enrollmentSecret, step);
        }
        if (!accepted) return reject(reply, 401, 'invalid_totp_code');

        await bridgeStore.deletePending(idHash);
        await app.lawSessionAuthority.issueLegacyBridge({
          issuer: pending.issuer,
          subject: pending.subject,
          cpfHash: pending.cpfHash,
          authenticatedAt: pending.authenticatedAt,
          mfaVerifiedAt: Math.max(now, pending.authenticatedAt),
        }, { organizationId: pending.organizationId, unitId: pending.unitId }, reply);
        // issueLegacyBridge já definiu os cookies de sessão; acrescenta a limpeza da etapa pendente.
        const existing = reply.getHeader('Set-Cookie');
        reply.header('Set-Cookie', [...[existing ?? []].flat().map(String), cookie('', 0)]);
        return reply.code(204).send();
      } catch (error) {
        request.log.error({ err: error }, 'Legacy bridge TOTP verification is unavailable');
        return reject(reply, 503, 'authentication_unavailable');
      }
    });
  });
}


