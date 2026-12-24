export interface Admin {
    id: string;
    name: string;
    /** Mascarado na lista; o detalhe traz o endereço completo. */
    email: string;
    role: string | null;
    status: string;
    last_login_at: string | null;
    is_self: boolean;
    mfa_enabled: boolean;
    law_support: boolean;
    awaiting_activation: boolean;
    invitation_expires_at: string | null;
}

export interface LawSupport {
    linked: boolean;
    account: { name: string; email: string; totp_enabled_at: string | null } | null;
}

export interface AdminDetail {
    name: string;
    email: string;
    pending_email: string | null;
    law_support: LawSupport;
}

export interface SecurityEvent {
    id: string;
    action: string;
    created_at: string;
    actor_name: string | null;
    reason: string | null;
}

export interface Candidate { id: string; name: string; email: string }

export interface RolesResponse {
    roles: { code: string; name: string; admins: number }[];
    permissions: { code: string; name: string; roles: string[] }[];
}

export interface AdminSession {
    id: string;
    admin: { id: string; name: string; role: string };
    ip_address: string | null;
    user_agent: string | null;
    started_at: string;
    last_seen_at: string;
    current: boolean;
}
