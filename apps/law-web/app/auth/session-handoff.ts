import { NextResponse } from 'next/server';

/**
 * Behind the reverse proxy request.url carries the internal origin (https://localhost:3400), so the
 * public origin is taken from the registered callback address, which is where the browser arrived.
 */
export const publicOrigin = (redirectUri: string): string => new URL(redirectUri).origin;

/**
 * Where the browser goes after a successful login. LAW_WEB_POST_LOGIN_URL lets an installation
 * embedded in another site (the Vara shell) send the user back to the page that frames the
 * module; it must be an absolute https URL. Otherwise the module's own home page is used.
 */
export function postLoginUrl(publicOrigin: string): URL {
  const configured = process.env.LAW_WEB_POST_LOGIN_URL?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === 'https:') return url;
    } catch {
      // Falls back to the module's home page below.
    }
  }
  return new URL('/', publicOrigin);
}

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const htmlPage = (html: string, status = 200): NextResponse => new NextResponse(html, {
  status,
  headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' },
});

/**
 * Leaves the callback with a page instead of an HTTP redirect. The callback is reached from the
 * Cloud's verification form, and browsers apply that form's form-action CSP to every redirect
 * in the chain, which would block the hop back to the Vara shell on another origin.
 */
export function continueTo(target: URL): NextResponse {
  const href = escapeHtml(target.href);
  return htmlPage(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${href}"><title>Entrando…</title></head><body><p>Entrando… <a href="${href}">Continuar</a></p></body></html>`);
}

/** Unidade lembrada neste dispositivo (cookie law_unit_pref, "organização|unidade"). */
export const UNIT_PREFERENCE_COOKIE = 'law_unit_pref';
export function readUnitPreference(value: string | undefined): { organizationId: string; unitId: string } | null {
  if (!value) return null;
  const [organizationId, unitId, extra] = decodeURIComponent(value).split('|');
  if (extra !== undefined || !organizationId || !unitId || organizationId.length > 64 || unitId.length > 64) return null;
  return { organizationId, unitId };
}
export const unitPreferenceValue = (organizationId: string, unitId: string): string => `${organizationId}|${unitId}`;

export type UnitChoice = { organizationId: string; unitId: string; unitName: string; organizationName: string; roleCode: string };

const roleNames: Record<string, string> = { administrator: 'Administrador', lead: 'Chefia', server: 'Servidor' };

const initials = (name: string): string => {
  const ordinal = name.match(/^\s*(\d+\s*[ªº]?)/);
  if (ordinal) return ordinal[1]!.replace(/\s+/g, '');
  return name.split(/\s+/).filter((word) => word.length > 2).slice(0, 2).map((word) => word[0]!.toUpperCase()).join('') || name.slice(0, 2).toUpperCase();
};

/**
 * Etapa de escolha da unidade, no mesmo card de vidro roxo do login do Fokus Cloud. A imagem de
 * fundo e as fontes vêm do próprio Cloud (o emissor), para a tela continuar igual à do login.
 */
export function unitChoicePage(options: {
  issuer: string; selectionToken: string; units: UnitChoice[]; preferred: { organizationId: string; unitId: string } | null; error?: string;
}): NextResponse {
  const cloud = new URL(options.issuer).origin;
  const preferredKey = options.preferred ? unitPreferenceValue(options.preferred.organizationId, options.preferred.unitId) : null;
  const keys = options.units.map((unit) => unitPreferenceValue(unit.organizationId, unit.unitId));
  const selectedKey = preferredKey && keys.includes(preferredKey) ? preferredKey : keys[0];
  const avatarColors = ['#b7be7e', '#e7ebc9', '#efe9f6', '#d9d4e3'];
  const groups = new Map<string, UnitChoice[]>();
  for (const unit of options.units) groups.set(unit.organizationName, [...(groups.get(unit.organizationName) ?? []), unit]);
  let index = 0;
  const list = [...groups].map(([organization, units]) => `<p class="grp">${escapeHtml(organization)}</p>${units.map((unit) => {
    const key = unitPreferenceValue(unit.organizationId, unit.unitId);
    const color = avatarColors[index++ % avatarColors.length];
    const last = key === preferredKey ? '<span class="last">Último acesso</span>' : '';
    return `<label class="opt"><input type="radio" name="unit" value="${escapeHtml(key)}"${key === selectedKey ? ' checked' : ''} required>`
      + `<span class="av" style="background:${color}" aria-hidden="true">${escapeHtml(initials(unit.unitName))}</span>`
      + `<span class="txt"><b>${escapeHtml(unit.unitName)}</b><small>${escapeHtml(roleNames[unit.roleCode] ?? unit.roleCode)}</small></span>${last}</label>`;
  }).join('')}`).join('');
  const error = options.error ? `<p class="err" role="alert">${escapeHtml(options.error)}</p>` : '';
  return htmlPage(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><meta name="theme-color" content="#1b1028"><title>Escolha a unidade | Fokus Cloud</title><style>
@font-face{font-family:GS;src:url('${cloud}/assets/fonts/google/google-sans-400.woff2') format('woff2');font-weight:400}
@font-face{font-family:GS;src:url('${cloud}/assets/fonts/google/google-sans-700.woff2') format('woff2');font-weight:700}
@font-face{font-family:Bebas;src:url('${cloud}/assets/fonts/google/bebas-neue-original.woff2') format('woff2')}
*{box-sizing:border-box}html{background:#1b1028}
body{margin:0;min-height:100vh;font-family:GS,system-ui,sans-serif;color:#fff;overflow-x:hidden;background:linear-gradient(115deg,rgba(7,27,45,.88),rgba(43,23,61,.74) 52%,rgba(16,42,67,.72)),url('${cloud}/assets/images/shared-auth-architecture-v1.png') center/cover fixed;display:grid;justify-items:end;align-items:center;padding:clamp(1rem,4vw,3.5rem) clamp(1rem,8vw,7.5rem)}
.card{width:min(100%,460px);padding:2.25rem;border-radius:28px;background:linear-gradient(160deg,rgba(59,31,92,.55),rgba(43,21,68,.48));border:1px solid rgba(255,255,255,.18);box-shadow:0 30px 80px rgba(10,4,20,.5);-webkit-backdrop-filter:blur(14px) saturate(140%);backdrop-filter:blur(14px) saturate(140%);animation:enter .7s cubic-bezier(.16,1,.3,1) both}
.card.is-leaving{animation:leave .45s cubic-bezier(.7,0,.84,0) both}
@keyframes enter{from{transform:translateX(calc(100% + 8vw + 2rem));opacity:.4}to{transform:none;opacity:1}}
@keyframes leave{to{transform:translateX(calc(100% + 8vw + 2rem));opacity:.4}}
@media(prefers-reduced-motion:reduce){.card,.card.is-leaving{animation:none}}
.brand{display:flex;align-items:center;gap:.75rem;margin-bottom:1.7rem;font-size:.82rem;font-weight:700;letter-spacing:.16em}
.logo{display:grid;place-items:center;width:42px;height:42px;border-radius:50%;border:1px solid rgba(255,255,255,.35);font-weight:800;letter-spacing:0}
.kick{margin:0 0 .7rem;color:#b7be7e;font-size:.68rem;font-weight:700;letter-spacing:.18em;text-transform:uppercase}
h1{margin:0;font:400 clamp(2.4rem,4vw,2.7rem)/.94 Bebas,'Arial Narrow',sans-serif;letter-spacing:.03em;text-transform:uppercase}
.d{margin:.75rem 0 1.2rem;color:rgba(255,255,255,.68);font-size:.88rem;line-height:1.55}
.grp{margin:1rem 0 .5rem;color:rgba(255,255,255,.5);font-size:.68rem;font-weight:700;letter-spacing:.14em;text-transform:uppercase}
.opt{position:relative;display:flex;align-items:center;gap:.85rem;padding:.75rem .9rem;margin-bottom:.5rem;border-radius:16px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);cursor:pointer}
.opt input{position:absolute;opacity:0;pointer-events:none}
.opt:has(input:checked){border-color:#b7be7e;background:rgba(183,190,126,.14)}
.opt:has(input:focus-visible){outline:2px solid #e7ebc9;outline-offset:2px}
.av{display:grid;place-items:center;flex:none;width:38px;height:38px;border-radius:50%;color:#2b1544;font-weight:800;font-size:.85rem}
.txt{display:grid;gap:.1rem}.txt b{font-size:.9rem}.txt small{color:rgba(255,255,255,.6);font-size:.76rem}
.last{margin-left:auto;white-space:nowrap;border-radius:999px;padding:.2rem .6rem;background:#b7be7e;color:#2b1544;font-size:.68rem;font-weight:700}
.remember{display:flex;align-items:center;gap:.6rem;margin:1rem 0;color:rgba(255,255,255,.75);font-size:.84rem;cursor:pointer}
.remember input{width:18px;height:18px;margin:0;accent-color:#b7be7e}
button{width:100%;min-height:3rem;border:0;border-radius:999px;background:#b7be7e;color:#2b1544;font:700 .9rem GS,system-ui,sans-serif;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:.6rem}
button:hover{background:#c5cb92}button:focus-visible{outline:2px solid #e7ebc9;outline-offset:3px}button:disabled{opacity:.65;cursor:wait}
button img{width:18px;height:18px;opacity:.85}
.err{margin:.2rem 0 .8rem;color:#f5b3b3;font-size:.84rem}
.foot{margin-top:1.1rem;padding-top:1rem;border-top:1px solid rgba(255,255,255,.1);color:rgba(255,255,255,.5);font-size:.76rem}
@media(max-width:620px){body{justify-items:center;padding:1rem}.card{padding:1.5rem;border-radius:22px}}
</style></head><body><main class="card" aria-labelledby="unit-title">
<div class="brand"><span class="logo" aria-hidden="true">F</span>FOKUS CLOUD</div>
<p class="kick">Acesso confirmado</p><h1 id="unit-title">Onde você quer entrar?</h1>
<p class="d">Mostramos apenas as unidades do Fokus Law a que sua conta está vinculada.</p>${error}
<form method="post" action="/auth/unit" id="unit-form"><input type="hidden" name="selectionToken" value="${escapeHtml(options.selectionToken)}">
<fieldset style="border:0;margin:0;padding:0"><legend class="kick" style="position:absolute;left:-9999px">Unidade</legend>${list}</fieldset>
<label class="remember"><input type="checkbox" name="remember" value="1" checked>Lembrar esta escolha neste dispositivo</label>
<button type="submit">Continuar <img src="${cloud}/assets/icons/Keyboard-Arrow-Right--Streamline-Ultimate.png" alt="" aria-hidden="true" width="18" height="18"></button></form>
<p class="foot">Com a escolha lembrada, os próximos acessos entram direto nesta unidade.</p></main>
<script>(()=>{const f=document.getElementById('unit-form'),c=document.querySelector('.card');f.addEventListener('submit',e=>{if(matchMedia('(prefers-reduced-motion: reduce)').matches||f.dataset.sent)return;e.preventDefault();f.dataset.sent='1';f.querySelector('button').disabled=true;let s=false;const go=()=>{if(!s){s=true;HTMLFormElement.prototype.submit.call(f)}};c.addEventListener('animationend',go,{once:true});setTimeout(go,600);c.classList.add('is-leaving')})})()</script>
</body></html>`, options.error ? 409 : 200);
}
