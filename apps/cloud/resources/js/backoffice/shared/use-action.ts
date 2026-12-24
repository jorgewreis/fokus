import { useState } from 'react';
import type { PageContext } from '../page-context';
import type { Notice } from './parts';
import { errorText } from './use-request';

/** Vale para a área inteira: quem sai da página e volta não repete um envio ainda sem resposta. */
let sending = false;

interface Options<T> { body?: unknown; method?: string; done: string | ((response: T) => Notice); onDone?: (response: T) => void }

/**
 * Envio de uma alteração. Recusa do servidor mostra o motivo; sem resposta, ou com erro interno, a
 * alteração pode ter sido feita, e a tela pede para conferir em vez de sugerir outra tentativa.
 */
export function useAction(context: PageContext, onSettled: () => void, subject = 'a situação da conta') {
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState<Notice | null>(null);

    const run = async <T = unknown>(path: string, { method = 'POST', body, done, onDone }: Options<T>) => {
        if (sending) {
            setNotice({ tone: 'danger', text: 'Há uma alteração em andamento. Aguarde o resultado antes de enviar outra.' });
            return false;
        }
        sending = true;
        setBusy(true);
        setNotice(null);
        try {
            const response = await context.api.request<T & { message?: string }>(path, { method, body });
            if (context.signal.aborted) return false;
            setNotice(typeof done === 'function' ? done(response) : { tone: 'success', text: response.message ?? done });
            onDone?.(response);
            onSettled();
            return true;
        } catch (reason) {
            if (context.signal.aborted) return false;
            const status = (reason as { status?: number }).status;
            const refused = status && status < 500 && status !== 408;
            setNotice({ tone: 'danger', text: refused ? errorText(reason, 'O servidor recusou a alteração.') : `Não houve confirmação do servidor. Antes de tentar de novo, confira ${subject}.` });
            if (!refused) onSettled();
            return false;
        } finally {
            sending = false;
            if (!context.signal.aborted) setBusy(false);
        }
    };
    return { busy, notice, run, clear: () => setNotice(null) };
}

export type Action = ReturnType<typeof useAction>;
