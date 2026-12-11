import { describe, expect, it } from 'vitest';
import { legacyFrameUrl, legacyKeyForPath, legacyPages, parseLegacyOrigin, readLegacyMessage } from './legacy';

const SITE = 'https://dev.ios1vcrime.com.br';

describe('telas do site antigo da Vara', () => {
  it('keeps a closed list of unique frame.php keys, without the old Fokus entry', () => {
    const keys = legacyPages.map((page) => page.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).not.toContain('fokusexpedicoes');
    expect(keys).not.toContain('dashboard');
    // Substituídos pelo módulo Sistema (Usuários, Agenda) e pelo modelo de tarefa (regras de alocação).
    for (const removed of ['usuarioslist', 'feriadoslist', 'regrasalocacao', 'skills', 'consultapartes', 'consultaprocessos', 'instituicoespublicas']) expect(keys).not.toContain(removed);
    expect(keys.every((key) => /^[a-z0-9]+$/.test(key))).toBe(true);
  });

  it('accepts only an https origin, or http on loopback', () => {
    expect(parseLegacyOrigin(' https://dev.ios1vcrime.com.br/home.php ')).toBe(SITE);
    expect(parseLegacyOrigin('http://localhost:8080')).toBe('http://localhost:8080');
    expect(parseLegacyOrigin('http://dev.ios1vcrime.com.br')).toBeNull();
    expect(parseLegacyOrigin('javascript:alert(1)')).toBeNull();
    expect(parseLegacyOrigin('')).toBeNull();
    expect(parseLegacyOrigin(undefined)).toBeNull();
  });

  it('builds the frame address and reads the key of a route', () => {
    expect(legacyFrameUrl(SITE, 'guias')).toBe(`${SITE}/frame.php?page=guias`);
    expect(legacyKeyForPath('/legado/guias')).toBe('guias');
    expect(legacyKeyForPath('/legado/../sistema')).toBeNull();
    expect(legacyKeyForPath('/legado')).toBeNull();
  });

  it('shows notices only from the old site', () => {
    const toast = { type: 'APP_TOAST', payload: { type: 'success', title: 'Guia', message: 'salva' } };
    expect(readLegacyMessage(SITE, { origin: SITE, data: toast })).toEqual({ kind: 'success', message: 'Guia: salva' });
    expect(readLegacyMessage(SITE, { origin: 'https://evil.example', data: toast })).toBeNull();
    expect(readLegacyMessage(null, { origin: SITE, data: toast })).toBeNull();
    expect(readLegacyMessage(SITE, { origin: SITE, data: { type: 'ce-piloto-close' } })).toBeNull();
    expect(readLegacyMessage(SITE, { origin: SITE, data: { type: 'APP_TOAST', payload: 'Pronto' } })).toEqual({ kind: 'info', message: 'Pronto' });
    expect(readLegacyMessage(SITE, { origin: SITE, data: { type: 'APP_TOAST', payload: { type: 'error', message: '' } } })).toBeNull();
  });
});
