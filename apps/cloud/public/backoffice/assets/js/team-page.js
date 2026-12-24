import { a as e, b as t, c as n, f as r, g as i, h as a, i as o, l as s, m as c, n as l, o as u, r as d, t as f, u as p, v as m, y as h } from "./react-shared--t8ZLAtA.js";
import { t as g } from "./react-shared-Bcg67Tj8.js";
// resources/js/backoffice/team/format.ts
var _ = t(), v = h(), y = {
	superadministrador: "Superadministrador",
	administrador_comercial: "Administrador comercial"
}, b = (e) => e ? y[e] ?? m(e) : "Sem papel", x = {
	ativo: ["Ativo", "success"],
	convite_enviado: ["Convite enviado", "info"],
	convite_vencido: ["Convite vencido", "warning"],
	suspenso: ["Suspenso", "warning"],
	bloqueado: ["Bloqueado", "warning"],
	bloqueio_temporario: ["Bloqueado por tentativas", "warning"],
	desativado: ["Desativado", "secondary"]
}, S = ({ status: e, awaiting_activation: t, invitation_expires_at: n }) => t ? n && new Date(n) > /* @__PURE__ */ new Date() ? "convite_enviado" : "convite_vencido" : e, C = {
	"backoffice.admin_invited": "Convite enviado",
	"backoffice.admin_invitation_resent": "Convite reenviado",
	"backoffice.admin_invitation_accepted": "Conta ativada",
	"backoffice.admin_profile_updated": "Dados da conta alterados",
	"backoffice.admin_email_changed": "E-mail alterado",
	"backoffice.admin_role_changed": "Papel alterado",
	"backoffice.admin_blocked": "Conta bloqueada",
	"backoffice.admin_unblocked": "Conta desbloqueada",
	"backoffice.admin_deactivated": "Conta desativada",
	"backoffice.admin_session_ended": "Sessão encerrada",
	"backoffice.account_temporarily_locked": "Bloqueio temporário por tentativas",
	"backoffice.account_manually_blocked": "Conta bloqueada por tentativas",
	"backoffice.login_succeeded": "Entrou no backoffice",
	"backoffice.login_failed": "Senha recusada",
	"backoffice.login_origin_locked": "Origem bloqueada por tentativas",
	"backoffice.mfa_requested": "Senha aceita, aguardando o código",
	"backoffice.mfa_failed": "Código do autenticador recusado",
	"backoffice.mfa_enrolled": "Autenticador cadastrado",
	"backoffice.mfa_reset_requested": "Redefinição do autenticador pedida",
	"backoffice.mfa_self_reset": "Autenticador redefinido",
	"backoffice.user_detail_viewed": "Dados da conta consultados",
	"backoffice.platform_admin_security_events_viewed": "Eventos de segurança consultados"
}, w = (e) => C[e] ?? m(e.replace(/^[a-z]+\./, "")), T = (e) => e.endsWith("_viewed"), E = {
	aberto: ["Aberto", "info"],
	resolvido: ["Resolvido", "success"]
}, D = {
	"backoffice.support_ticket_opened": "Chamado aberto",
	"backoffice.support_ticket_resolved": "Chamado resolvido",
	"backoffice.support_ticket_reopened": "Chamado reaberto",
	"backoffice.support_ticket_law_entry": "Abriu a entrada no Law"
}, O = (e) => D[e] ?? w(e), k = [
	[/Edg/, "Edge"],
	[/OPR\//, "Opera"],
	[/Firefox|FxiOS/, "Firefox"],
	[/Chrome|CriOS/, "Chrome"],
	[/Safari/, "Safari"]
], A = [
	[/iPhone/, "iPhone"],
	[/iPad/, "iPad"],
	[/Android/, "Android"],
	[/Windows/, "Windows"],
	[/Mac OS X|Macintosh/, "Mac"],
	[/Linux/, "Linux"]
], j = (e, t) => e.find(([e]) => e.test(t))?.[1], M = (e) => {
	let [t, n] = [j(k, e ?? ""), j(A, e ?? "")];
	return !t && !n ? "Aparelho não identificado" : [t ?? "Navegador não identificado", n && `no ${n}`].filter(Boolean).join(" ");
}, N = [
	["Geral", {
		"platform.access": "Entrar no backoffice",
		"platform.dashboard.view": "Consultar o painel"
	}],
	["Clientes", {
		"platform.companies.view": "Consultar empresas",
		"platform.companies.manage": "Gerir empresas",
		"platform.users.view": "Consultar usuários",
		"platform.product_interests.manage": "Gerir interessados",
		"platform.law_support": "Entrar como suporte no Fokus Law"
	}],
	["Cobrança", {
		"platform.subscriptions.manage": "Gerir assinaturas",
		"platform.payments.view": "Consultar pagamentos",
		"platform.vouchers.manage": "Gerir vouchers",
		"platform.commercial.override": "Conceder condição comercial fora da regra",
		"platform.refunds.request": "Pedir reembolso",
		"platform.refunds.approve": "Aprovar reembolso",
		"platform.refunds.execute": "Executar reembolso",
		"platform.reconciliation.view": "Consultar a conciliação",
		"platform.reconciliation.manage": "Corrigir a conciliação"
	}],
	["Catálogo", {
		"platform.catalog.manage": "Gerir o catálogo",
		"platform.catalog.publish": "Publicar o catálogo"
	}],
	["Equipe e auditoria", {
		"platform.security.manage": "Gerir a segurança e os administradores",
		"platform.audit.view_commercial": "Consultar a auditoria comercial",
		"platform.audit.view_all": "Consultar a auditoria completa"
	}]
], P = !1;
function F(e, t, n = "a situação da conta") {
	let [r, i] = (0, _.useState)(!1), [a, o] = (0, _.useState)(null);
	return {
		busy: r,
		notice: a,
		run: async (r, { method: a = "POST", body: s, done: c, onDone: l }) => {
			if (P) return o({
				tone: "danger",
				text: "Há uma alteração em andamento. Aguarde o resultado antes de enviar outra."
			}), !1;
			P = !0, i(!0), o(null);
			try {
				let n = await e.api.request(r, {
					method: a,
					body: s
				});
				return !e.signal.aborted && (o({
					tone: "success",
					text: n.message ?? c
				}), l?.(n), t(), !0);
			} catch (r) {
				if (e.signal.aborted) return !1;
				let i = r.status, a = i && i < 500 && i !== 408;
				return o({
					tone: "danger",
					text: a ? f(r, "O servidor recusou a alteração.") : `Não houve confirmação do servidor. Antes de tentar de novo, confira ${n}.`
				}), a || t(), !1;
			} finally {
				P = !1, e.signal.aborted || i(!1);
			}
		},
		clear: () => o(null)
	};
}
// resources/js/backoffice/team/law-support.tsx
var I = r();
function L({ context: t, adminId: n, support: r, onChange: i }) {
	let o = `/backoffice/directory/platform-admins/${encodeURIComponent(n)}/law-support`, { busy: c, notice: l, run: u } = F(t, i), [f, p] = (0, _.useState)(!1), m = async ({ id: e }) => {
		await u(o, {
			method: "PUT",
			body: { user_id: e },
			done: "Conta vinculada."
		}) && (p(!1), document.getElementById("team-law-title")?.focus());
	}, h = async () => {
		await window.BackofficeDialog.confirm({
			title: "Desvincular a conta do Law?",
			message: "A pessoa deixa de entrar como suporte nas unidades, e a sessão de suporte aberta no Law é encerrada.",
			confirmText: "Desvincular"
		}) && await u(o, {
			method: "DELETE",
			done: "Vínculo removido."
		}) && document.getElementById("team-law-title")?.focus();
	};
	return /* @__PURE__ */ (0, I.jsxs)(s, {
		id: "team-law-title",
		title: "Suporte no Fokus Law",
		subtitle: "A conta com que esta pessoa entra nas unidades para atender um chamado.",
		children: [l && /* @__PURE__ */ (0, I.jsx)(d, { ...l }), r.linked && r.account ? /* @__PURE__ */ (0, I.jsxs)(I.Fragment, { children: [/* @__PURE__ */ (0, I.jsxs)("dl", {
			className: "backoffice-facts",
			children: [/* @__PURE__ */ (0, I.jsxs)("div", { children: [/* @__PURE__ */ (0, I.jsx)("dt", { children: "Conta" }), /* @__PURE__ */ (0, I.jsxs)("dd", { children: [r.account.name, /* @__PURE__ */ (0, I.jsx)("span", { children: r.account.email })] })] }), /* @__PURE__ */ (0, I.jsxs)("div", { children: [/* @__PURE__ */ (0, I.jsx)("dt", { children: "Segundo fator" }), /* @__PURE__ */ (0, I.jsx)("dd", { children: r.account.totp_enabled_at ? `Ativo desde ${a(r.account.totp_enabled_at)}` : "Não cadastrado" })] })]
		}), /* @__PURE__ */ (0, I.jsx)("div", {
			className: "team-actions",
			children: /* @__PURE__ */ (0, I.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				disabled: c,
				onClick: () => void h(),
				children: "Desvincular"
			})
		})] }) : f ? /* @__PURE__ */ (0, I.jsx)(R, {
			context: t,
			base: o,
			busy: c,
			onChoose: (e) => void m(e),
			onCancel: () => p(!1)
		}) : /* @__PURE__ */ (0, I.jsxs)(I.Fragment, { children: [/* @__PURE__ */ (0, I.jsx)(e, { children: "Sem conta vinculada, esta pessoa não entra como suporte nas unidades do Law." }), /* @__PURE__ */ (0, I.jsx)("div", {
			className: "team-actions",
			children: /* @__PURE__ */ (0, I.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				onClick: () => p(!0),
				children: "Vincular uma conta"
			})
		})] })]
	});
}
function R({ context: e, base: t, busy: n, onChoose: r, onCancel: i }) {
	let [a, o] = (0, _.useState)(""), { data: s, error: c, retry: d } = l(e, `${t}/candidates?${new URLSearchParams({ q: (0, _.useDeferredValue)(a.trim()) })}`, "Não foi possível buscar as contas.");
	return /* @__PURE__ */ (0, I.jsxs)("div", {
		className: "team-form",
		children: [
			/* @__PURE__ */ (0, I.jsxs)("label", {
				className: "backoffice-field",
				htmlFor: "team-law-search",
				children: [/* @__PURE__ */ (0, I.jsx)("span", { children: "Nome ou e-mail" }), /* @__PURE__ */ (0, I.jsx)("input", {
					className: "fs-form-control",
					id: "team-law-search",
					type: "search",
					maxLength: 120,
					autoComplete: "off",
					value: a,
					onChange: (e) => o(e.target.value),
					autoFocus: !0
				})]
			}),
			c ? /* @__PURE__ */ (0, I.jsx)(u, {
				message: c,
				onRetry: d
			}) : s && (s.data.length === 0 ? /* @__PURE__ */ (0, I.jsx)("p", { children: "Nenhuma conta disponível. Ela precisa estar ativa, com e-mail confirmado, segundo fator cadastrado e sem outro vínculo." }) : /* @__PURE__ */ (0, I.jsx)("ul", {
				className: "backoffice-entries",
				children: s.data.map((e) => /* @__PURE__ */ (0, I.jsxs)("li", { children: [/* @__PURE__ */ (0, I.jsxs)("div", { children: [/* @__PURE__ */ (0, I.jsx)("strong", { children: e.name }), /* @__PURE__ */ (0, I.jsx)("span", { children: e.email })] }), /* @__PURE__ */ (0, I.jsx)("button", {
					className: "backoffice-link",
					type: "button",
					"aria-label": `Vincular ${e.name}`,
					disabled: n,
					onClick: () => r(e),
					children: "Vincular"
				})] }, e.id))
			})),
			/* @__PURE__ */ (0, I.jsx)("div", {
				className: "team-actions",
				children: /* @__PURE__ */ (0, I.jsx)("button", {
					className: "fs-btn fs-btn-outline-primary",
					type: "button",
					onClick: i,
					children: "Cancelar"
				})
			})
		]
	});
}
// resources/js/backoffice/team/admin-record.tsx
var z = {
	edit: {
		open: "Editar dados",
		effect: "O nome muda na hora. O novo e-mail só passa a valer depois de confirmado pelo link enviado a ele.",
		submit: "Salvar dados",
		done: "Dados alterados.",
		path: "profile",
		method: "PATCH"
	},
	role: {
		open: "Alterar papel",
		effect: "A pessoa sai de todas as sessões e, ao entrar de novo, já encontra o novo papel.",
		submit: "Alterar papel",
		done: "Papel alterado.",
		path: "role",
		method: "PATCH"
	},
	block: {
		open: "Bloquear",
		effect: "A pessoa sai de todas as sessões e não entra até ser desbloqueada.",
		submit: "Bloquear conta",
		done: "Conta bloqueada.",
		path: "block",
		danger: !0
	},
	unblock: {
		open: "Desbloquear",
		effect: "A pessoa volta a poder entrar com a senha e o autenticador que já tem.",
		submit: "Desbloquear conta",
		done: "Conta desbloqueada.",
		path: "unblock"
	},
	deactivate: {
		open: "Desativar",
		effect: "A pessoa sai de todas as sessões e perde o acesso. Não há como reativar a conta por esta tela.",
		submit: "Desativar conta",
		done: "Conta desativada.",
		path: "deactivate",
		danger: !0
	}
}, B = ({ status: e, is_self: t, awaiting_activation: n }) => e === "desativado" ? [] : t ? ["edit"] : n ? [
	"edit",
	"role",
	"deactivate"
] : [
	"edit",
	"role",
	e === "ativo" ? "block" : "unblock",
	"deactivate"
];
function V({ context: e, admin: t, onChange: n }) {
	let r = `/backoffice/admins/${encodeURIComponent(t.id)}`, a = l(e, `/backoffice/directory/users/plataforma/${encodeURIComponent(t.id)}`, "Não foi possível carregar a conta."), o = l(e, `${r}/security-events`, "Não foi possível carregar os eventos."), c = () => {
		n(), a.retry(), o.retry();
	}, { busy: f, notice: m, run: h, clear: g } = F(e, c), [v, y] = (0, _.useState)(null), C = (e) => {
		g(), y(e === v ? null : e);
	}, w = () => {
		document.getElementById(`team-action-${v}`)?.focus(), g(), y(null);
	}, T = async (e) => {
		if (e.preventDefault(), !v) return;
		let { path: t, method: n, done: i } = z[v];
		await h(`${r}/${t}`, {
			method: n,
			body: Object.fromEntries(new FormData(e.currentTarget)),
			done: i
		}) && (y(null), document.getElementById("team-admin-title")?.focus());
	}, E = v && z[v], D = a.data;
	return /* @__PURE__ */ (0, I.jsxs)(I.Fragment, { children: [/* @__PURE__ */ (0, I.jsxs)(s, {
		id: "team-admin-title",
		title: t.name,
		subtitle: b(t.role),
		action: /* @__PURE__ */ (0, I.jsx)(p, {
			value: S(t),
			labels: x
		}),
		children: [
			m && /* @__PURE__ */ (0, I.jsx)(d, { ...m }),
			a.error ? /* @__PURE__ */ (0, I.jsx)(u, {
				message: a.error,
				onRetry: a.retry
			}) : /* @__PURE__ */ (0, I.jsxs)("dl", {
				className: "backoffice-facts team-facts",
				children: [
					/* @__PURE__ */ (0, I.jsxs)("div", { children: [/* @__PURE__ */ (0, I.jsx)("dt", { children: "E-mail" }), /* @__PURE__ */ (0, I.jsxs)("dd", { children: [D?.email ?? t.email, D?.pending_email && /* @__PURE__ */ (0, I.jsxs)("span", { children: ["Aguarda confirmação: ", D.pending_email] })] })] }),
					/* @__PURE__ */ (0, I.jsxs)("div", { children: [/* @__PURE__ */ (0, I.jsx)("dt", { children: "Autenticador" }), /* @__PURE__ */ (0, I.jsx)("dd", { children: t.mfa_enabled ? "Cadastrado" : "Cadastra no próximo acesso" })] }),
					/* @__PURE__ */ (0, I.jsxs)("div", { children: [/* @__PURE__ */ (0, I.jsx)("dt", { children: "Último acesso" }), /* @__PURE__ */ (0, I.jsx)("dd", { children: t.last_login_at ? i(t.last_login_at) : "Nunca entrou" })] }),
					t.awaiting_activation && /* @__PURE__ */ (0, I.jsxs)("div", { children: [/* @__PURE__ */ (0, I.jsx)("dt", { children: "Convite" }), /* @__PURE__ */ (0, I.jsx)("dd", { children: t.invitation_expires_at ? `${S(t) === "convite_enviado" ? "Vale até" : "Venceu em"} ${i(t.invitation_expires_at)}` : "Vencido" })] })
				]
			}),
			/* @__PURE__ */ (0, I.jsxs)("div", {
				className: "team-actions",
				children: [
					t.awaiting_activation && /* @__PURE__ */ (0, I.jsx)("button", {
						className: "fs-btn fs-btn-primary",
						type: "button",
						disabled: f,
						onClick: () => void h(`${r}/invitation`, { done: "Convite enviado." }),
						children: "Reenviar convite"
					}),
					B(t).map((e) => /* @__PURE__ */ (0, I.jsx)("button", {
						className: "fs-btn fs-btn-outline-primary",
						id: `team-action-${e}`,
						type: "button",
						"aria-expanded": e === v,
						disabled: e === "edit" && !D,
						onClick: () => C(e),
						children: z[e].open
					}, e)),
					t.is_self && /* @__PURE__ */ (0, I.jsx)("p", { children: "O papel, o bloqueio e a desativação da sua conta ficam com outro superadministrador." })
				]
			}),
			v && E && /* @__PURE__ */ (0, I.jsxs)("form", {
				className: "team-form",
				"aria-label": E.open,
				onSubmit: (e) => void T(e),
				children: [
					/* @__PURE__ */ (0, I.jsx)("p", { children: E.effect }),
					v === "edit" && D && /* @__PURE__ */ (0, I.jsxs)(I.Fragment, { children: [/* @__PURE__ */ (0, I.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "team-edit-name",
						children: [/* @__PURE__ */ (0, I.jsx)("span", { children: "Nome" }), /* @__PURE__ */ (0, I.jsx)("input", {
							className: "fs-form-control",
							id: "team-edit-name",
							name: "name",
							maxLength: 255,
							defaultValue: D.name,
							autoFocus: !0,
							required: !0
						})]
					}), /* @__PURE__ */ (0, I.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "team-edit-email",
						children: [/* @__PURE__ */ (0, I.jsx)("span", { children: "E-mail" }), /* @__PURE__ */ (0, I.jsx)("input", {
							className: "fs-form-control",
							id: "team-edit-email",
							name: "email",
							type: "email",
							maxLength: 255,
							defaultValue: D.pending_email ?? D.email,
							required: !0
						})]
					})] }),
					v === "role" && /* @__PURE__ */ (0, I.jsx)(G, {
						id: "team-edit-role",
						value: t.role ?? "",
						autoFocus: !0
					}),
					v !== "edit" && /* @__PURE__ */ (0, I.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "team-reason",
						children: [/* @__PURE__ */ (0, I.jsx)("span", { children: "Motivo" }), /* @__PURE__ */ (0, I.jsx)("textarea", {
							className: "fs-form-control",
							id: "team-reason",
							name: "reason",
							rows: 3,
							maxLength: 1e3,
							placeholder: "Fica registrado na auditoria",
							autoFocus: v !== "role",
							required: !0
						})]
					}),
					/* @__PURE__ */ (0, I.jsxs)("div", {
						className: "team-actions",
						children: [/* @__PURE__ */ (0, I.jsx)("button", {
							className: `fs-btn ${E.danger ? "fs-btn-danger" : "fs-btn-primary"}`,
							type: "submit",
							disabled: f,
							children: f ? "Enviando…" : E.submit
						}), /* @__PURE__ */ (0, I.jsx)("button", {
							className: "fs-btn fs-btn-outline-primary",
							type: "button",
							onClick: w,
							children: "Cancelar"
						})]
					})
				]
			}, v)
		]
	}), /* @__PURE__ */ (0, I.jsxs)("div", {
		className: "backoffice-columns",
		children: [/* @__PURE__ */ (0, I.jsx)(H, { ...o }), D && t.status !== "desativado" && !t.awaiting_activation && /* @__PURE__ */ (0, I.jsx)(L, {
			context: e,
			adminId: t.id,
			support: D.law_support,
			onChange: c
		})]
	})] });
}
function H({ data: t, error: n, retry: r }) {
	let [a, o] = (0, _.useState)(!1), c = t?.events.filter(({ action: e }) => !T(e)) ?? [], l = a ? c : c.slice(0, 10);
	return /* @__PURE__ */ (0, I.jsxs)(s, {
		id: "team-events-title",
		title: "Eventos de segurança",
		subtitle: "Entradas, recusas e alterações desta conta.",
		children: [n ? /* @__PURE__ */ (0, I.jsx)(u, {
			message: n,
			onRetry: r
		}) : t ? c.length === 0 ? /* @__PURE__ */ (0, I.jsx)(e, { children: "Nenhum evento registrado." }) : /* @__PURE__ */ (0, I.jsx)("ul", {
			className: "backoffice-timeline",
			children: l.map(({ id: e, action: t, created_at: n, actor_name: r, reason: a }) => /* @__PURE__ */ (0, I.jsxs)("li", { children: [/* @__PURE__ */ (0, I.jsx)("time", {
				dateTime: U(n),
				children: i(U(n))
			}), /* @__PURE__ */ (0, I.jsxs)("div", { children: [
				/* @__PURE__ */ (0, I.jsx)("strong", { children: w(t) }),
				r && /* @__PURE__ */ (0, I.jsxs)("span", { children: ["Por ", r] }),
				a && /* @__PURE__ */ (0, I.jsx)("span", { children: a })
			] })] }, e))
		}) : /* @__PURE__ */ (0, I.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		}), c.length > l.length && /* @__PURE__ */ (0, I.jsx)("div", {
			className: "team-actions",
			children: /* @__PURE__ */ (0, I.jsxs)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				onClick: () => o(!0),
				children: ["Ver mais ", c.length - l.length]
			})
		})]
	});
}
var U = (e) => /[zZ]|[+-]\d\d:\d\d$/.test(e) ? e : `${e.replace(" ", "T")}Z`;
// resources/js/backoffice/team/admins.tsx
function W({ context: e }) {
	let { data: t, error: n, loading: r, retry: i } = l(e, "/backoffice/admins", "Não foi possível carregar os administradores."), { busy: a, notice: c, run: f, clear: p } = F(e, i), [m, h] = (0, _.useState)(() => new URLSearchParams(location.search).get("conta")), [g, v] = (0, _.useState)(!1), y = (0, _.useRef)(null), b = (0, _.useRef)(!1);
	(0, _.useEffect)(() => {
		b.current && document.getElementById("team-admin-title")?.focus(), b.current = !1;
	}, [m]);
	let x = (e) => {
		history.replaceState(history.state, "", `${location.pathname}?${new URLSearchParams({ conta: e })}`), b.current = !0, p(), h(e), e === m && document.getElementById("team-admin-title")?.focus();
	}, S = () => {
		v(!1), y.current?.focus();
	}, C = async (e) => {
		e.preventDefault();
		let t = Object.fromEntries(new FormData(e.currentTarget));
		await f("/backoffice/admins/invitations", {
			body: t,
			done: "Convite enviado."
		}) && S();
	}, w = t?.admins.find(({ id: e }) => e === m);
	return /* @__PURE__ */ (0, I.jsxs)(I.Fragment, { children: [
		/* @__PURE__ */ (0, I.jsx)(o, {
			context: e,
			area: "Equipe e acessos",
			title: "Administradores",
			description: "Quem da equipe entra no backoffice, com que papel e com quais proteções.",
			children: /* @__PURE__ */ (0, I.jsxs)("button", {
				ref: y,
				className: "fs-btn fs-btn-primary",
				id: "admin-invite",
				type: "button",
				"aria-expanded": g,
				onClick: () => {
					p(), v(!0);
				},
				children: [/* @__PURE__ */ (0, I.jsx)("img", {
					src: "/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png",
					alt: ""
				}), "Convidar administrador"]
			})
		}),
		c && /* @__PURE__ */ (0, I.jsx)(d, { ...c }),
		g && /* @__PURE__ */ (0, I.jsx)(s, {
			id: "team-invite-title",
			title: "Convidar administrador",
			subtitle: "A pessoa recebe um link válido por 24 horas para criar a senha. No primeiro acesso, cadastra o autenticador.",
			children: /* @__PURE__ */ (0, I.jsxs)("form", {
				className: "team-form",
				"aria-labelledby": "team-invite-title",
				onSubmit: (e) => void C(e),
				children: [
					/* @__PURE__ */ (0, I.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "team-invite-name",
						children: [/* @__PURE__ */ (0, I.jsx)("span", { children: "Nome" }), /* @__PURE__ */ (0, I.jsx)("input", {
							className: "fs-form-control",
							id: "team-invite-name",
							name: "name",
							maxLength: 255,
							autoComplete: "off",
							autoFocus: !0,
							required: !0
						})]
					}),
					/* @__PURE__ */ (0, I.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "team-invite-email",
						children: [/* @__PURE__ */ (0, I.jsx)("span", { children: "E-mail" }), /* @__PURE__ */ (0, I.jsx)("input", {
							className: "fs-form-control",
							id: "team-invite-email",
							name: "email",
							type: "email",
							maxLength: 255,
							autoComplete: "off",
							required: !0
						})]
					}),
					/* @__PURE__ */ (0, I.jsx)(G, {
						id: "team-invite-role",
						value: "administrador_comercial"
					}),
					/* @__PURE__ */ (0, I.jsxs)("div", {
						className: "team-actions",
						children: [/* @__PURE__ */ (0, I.jsx)("button", {
							className: "fs-btn fs-btn-primary",
							type: "submit",
							disabled: a,
							children: a ? "Enviando…" : "Enviar convite"
						}), /* @__PURE__ */ (0, I.jsx)("button", {
							className: "fs-btn fs-btn-outline-primary",
							type: "button",
							onClick: S,
							children: "Cancelar"
						})]
					})
				]
			})
		}),
		n ? /* @__PURE__ */ (0, I.jsx)(u, {
			message: n,
			onRetry: i
		}) : t ? /* @__PURE__ */ (0, I.jsxs)(I.Fragment, { children: [/* @__PURE__ */ (0, I.jsx)(K, {
			admins: t.admins,
			loading: r,
			selected: m,
			onSelect: x
		}), w && /* @__PURE__ */ (0, I.jsx)(V, {
			context: e,
			admin: w,
			onChange: i
		}, w.id)] }) : /* @__PURE__ */ (0, I.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	] });
}
function G({ id: e, value: t, autoFocus: n }) {
	return /* @__PURE__ */ (0, I.jsxs)("label", {
		className: "backoffice-field",
		htmlFor: e,
		children: [/* @__PURE__ */ (0, I.jsx)("span", { children: "Papel" }), /* @__PURE__ */ (0, I.jsx)("select", {
			className: "fs-form-select",
			id: e,
			name: "role",
			defaultValue: t,
			autoFocus: n,
			children: Object.entries(y).map(([e, t]) => /* @__PURE__ */ (0, I.jsx)("option", {
				value: e,
				children: t
			}, e))
		})]
	});
}
function K({ admins: e, loading: t, selected: n, onSelect: r }) {
	return /* @__PURE__ */ (0, I.jsx)(s, {
		id: "team-admins-title",
		title: "Contas da equipe",
		subtitle: "Abra uma conta para ver os eventos de segurança e alterar o acesso.",
		children: /* @__PURE__ */ (0, I.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			"aria-busy": t,
			children: /* @__PURE__ */ (0, I.jsxs)("table", {
				className: "fs-table fs-table-records fs-table-hover",
				"aria-labelledby": "team-admins-title",
				children: [/* @__PURE__ */ (0, I.jsx)("thead", { children: /* @__PURE__ */ (0, I.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, I.jsx)("th", {
						className: "backoffice-col--primary",
						scope: "col",
						children: "Pessoa"
					}),
					/* @__PURE__ */ (0, I.jsx)("th", {
						scope: "col",
						children: "Papel"
					}),
					/* @__PURE__ */ (0, I.jsx)("th", {
						scope: "col",
						children: "Autenticador"
					}),
					/* @__PURE__ */ (0, I.jsx)("th", {
						scope: "col",
						children: "Suporte no Law"
					}),
					/* @__PURE__ */ (0, I.jsx)("th", {
						scope: "col",
						children: "Último acesso"
					}),
					/* @__PURE__ */ (0, I.jsx)("th", {
						className: "backoffice-col--status",
						scope: "col",
						children: "Situação"
					})
				] }) }), /* @__PURE__ */ (0, I.jsx)("tbody", { children: e.map((e) => /* @__PURE__ */ (0, I.jsxs)("tr", {
					"data-selected": e.id === n || void 0,
					children: [
						/* @__PURE__ */ (0, I.jsxs)("th", {
							className: "backoffice-col--primary",
							scope: "row",
							"data-label": "Pessoa",
							children: [/* @__PURE__ */ (0, I.jsx)("button", {
								className: "backoffice-link",
								type: "button",
								"aria-pressed": e.id === n,
								onClick: () => r(e.id),
								children: e.name
							}), /* @__PURE__ */ (0, I.jsx)("small", { children: e.is_self ? "Você" : e.email })]
						}),
						/* @__PURE__ */ (0, I.jsx)("td", {
							"data-label": "Papel",
							children: b(e.role)
						}),
						/* @__PURE__ */ (0, I.jsx)("td", {
							"data-label": "Autenticador",
							children: e.mfa_enabled ? "Cadastrado" : /* @__PURE__ */ (0, I.jsx)("span", {
								className: "team-muted",
								children: "Não cadastrado"
							})
						}),
						/* @__PURE__ */ (0, I.jsx)("td", {
							"data-label": "Suporte no Law",
							children: e.law_support ? "Vinculada" : /* @__PURE__ */ (0, I.jsx)("span", {
								className: "team-muted",
								children: "Sem conta"
							})
						}),
						/* @__PURE__ */ (0, I.jsx)("td", {
							"data-label": "Último acesso",
							children: e.last_login_at ? i(e.last_login_at) : /* @__PURE__ */ (0, I.jsx)("span", {
								className: "team-muted",
								children: "Nunca entrou"
							})
						}),
						/* @__PURE__ */ (0, I.jsx)("td", {
							className: "backoffice-col--status",
							"data-label": "Situação",
							children: /* @__PURE__ */ (0, I.jsx)(p, {
								value: S(e),
								labels: x
							})
						})
					]
				}, e.id)) })]
			})
		})
	});
}
// resources/js/backoffice/team/roles.tsx
function q({ context: e }) {
	let { data: t, error: n, retry: r } = l(e, "/backoffice/admins/roles", "Não foi possível carregar os papéis.");
	return /* @__PURE__ */ (0, I.jsxs)(I.Fragment, { children: [/* @__PURE__ */ (0, I.jsx)(o, {
		context: e,
		area: "Equipe e acessos",
		title: "Papéis",
		description: "O que cada papel pode consultar e fazer no backoffice."
	}), n ? /* @__PURE__ */ (0, I.jsx)(u, {
		message: n,
		onRetry: r
	}) : t ? /* @__PURE__ */ (0, I.jsx)(J, { ...t }) : /* @__PURE__ */ (0, I.jsx)("p", {
		className: "backoffice-list-note",
		role: "status",
		children: "Carregando…"
	})] });
}
function J({ roles: e, permissions: t }) {
	let n = new Set(N.flatMap(([, e]) => Object.keys(e))), r = new Map(t.map((e) => [e.code, e.roles])), i = [...N.map(([e, t]) => ({
		name: e,
		items: Object.entries(t).filter(([e]) => r.has(e))
	})), {
		name: "Outras",
		items: t.filter(({ code: e }) => !n.has(e)).map(({ code: e, name: t }) => [e, t])
	}].filter(({ items: e }) => e.length > 0);
	return /* @__PURE__ */ (0, I.jsx)(s, {
		id: "team-roles-title",
		title: "O que cada papel pode fazer",
		subtitle: "Os papéis são fixos. Para mudar o de uma pessoa, abra a conta dela em Administradores.",
		children: /* @__PURE__ */ (0, I.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			children: /* @__PURE__ */ (0, I.jsxs)("table", {
				className: "fs-table fs-table-records backoffice-matrix team-roles",
				"aria-labelledby": "team-roles-title",
				children: [/* @__PURE__ */ (0, I.jsx)("thead", { children: /* @__PURE__ */ (0, I.jsxs)("tr", { children: [/* @__PURE__ */ (0, I.jsx)("th", {
					className: "backoffice-col--primary",
					scope: "col",
					children: "Permissão"
				}), e.map(({ code: e, name: t, admins: n }) => /* @__PURE__ */ (0, I.jsxs)("th", {
					scope: "col",
					children: [t, /* @__PURE__ */ (0, I.jsx)("small", { children: c(n, "conta", "contas") })]
				}, e))] }) }), /* @__PURE__ */ (0, I.jsx)("tbody", { children: i.map(({ name: t, items: n }) => /* @__PURE__ */ (0, I.jsxs)(_.Fragment, { children: [/* @__PURE__ */ (0, I.jsx)("tr", {
					className: "team-roles__group",
					children: /* @__PURE__ */ (0, I.jsx)("th", {
						colSpan: e.length + 1,
						scope: "rowgroup",
						children: t
					})
				}), n.map(([t = "", n]) => /* @__PURE__ */ (0, I.jsxs)("tr", { children: [/* @__PURE__ */ (0, I.jsx)("th", {
					className: "backoffice-col--primary",
					scope: "row",
					children: n
				}), e.map((e) => {
					let n = r.get(t)?.includes(e.code) ?? !1;
					return /* @__PURE__ */ (0, I.jsx)("td", {
						className: "backoffice-matrix__cell",
						"data-label": e.name,
						"data-included": n,
						children: n ? "Sim" : "Não"
					}, e.code);
				})] }, t))] }, t)) })]
			})
		})
	});
}
// resources/js/backoffice/team/sessions.tsx
function Y({ context: e }) {
	let { data: t, error: n, loading: r, retry: a } = l(e, "/backoffice/admins/sessions", "Não foi possível carregar as sessões."), { busy: f, notice: p, run: m } = F(e, a), h = async ({ id: e, admin: t }) => {
		await window.BackofficeDialog.confirm({
			title: `Encerrar a sessão de ${t.name}?`,
			message: "O navegador sai do backoffice no próximo clique. Para impedir uma nova entrada, bloqueie a conta em Administradores.",
			confirmText: "Encerrar sessão"
		}) && await m(`/backoffice/admins/sessions/${encodeURIComponent(e)}/end`, { done: "Sessão encerrada." }) && document.getElementById("team-sessions-title")?.focus();
	}, g = new Set(t?.data.map(({ admin: e }) => e.id)).size;
	return /* @__PURE__ */ (0, I.jsxs)(I.Fragment, { children: [
		/* @__PURE__ */ (0, I.jsx)(o, {
			context: e,
			area: "Equipe e acessos",
			title: "Sessões",
			description: "Quem está conectado ao backoffice, de onde e desde quando."
		}),
		p && /* @__PURE__ */ (0, I.jsx)(d, { ...p }),
		n ? /* @__PURE__ */ (0, I.jsx)(u, {
			message: n,
			onRetry: a
		}) : t ? /* @__PURE__ */ (0, I.jsx)(s, {
			id: "team-sessions-title",
			title: "Sessões abertas",
			subtitle: `${c(t.data.length, "sessão", "sessões")} de ${c(g, "pessoa", "pessoas")}. Sem uso, a sessão se encerra sozinha.`,
			children: /* @__PURE__ */ (0, I.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				"aria-busy": r,
				children: /* @__PURE__ */ (0, I.jsxs)("table", {
					className: "fs-table fs-table-records fs-table-hover",
					"aria-labelledby": "team-sessions-title",
					children: [/* @__PURE__ */ (0, I.jsx)("thead", { children: /* @__PURE__ */ (0, I.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, I.jsx)("th", {
							className: "backoffice-col--primary",
							scope: "col",
							children: "Pessoa"
						}),
						/* @__PURE__ */ (0, I.jsx)("th", {
							scope: "col",
							children: "Aparelho"
						}),
						/* @__PURE__ */ (0, I.jsx)("th", {
							scope: "col",
							children: "Entrada"
						}),
						/* @__PURE__ */ (0, I.jsx)("th", {
							scope: "col",
							children: "Última atividade"
						}),
						/* @__PURE__ */ (0, I.jsx)("th", {
							className: "backoffice-col--action",
							scope: "col",
							children: /* @__PURE__ */ (0, I.jsx)("span", {
								className: "fs-u-visually-hidden",
								children: "Ações"
							})
						})
					] }) }), /* @__PURE__ */ (0, I.jsx)("tbody", { children: t.data.map((e) => /* @__PURE__ */ (0, I.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, I.jsxs)("th", {
							className: "backoffice-col--primary",
							scope: "row",
							"data-label": "Pessoa",
							children: [/* @__PURE__ */ (0, I.jsx)("strong", { children: e.admin.name }), /* @__PURE__ */ (0, I.jsx)("small", { children: b(e.admin.role) })]
						}),
						/* @__PURE__ */ (0, I.jsxs)("td", {
							"data-label": "Aparelho",
							children: [M(e.user_agent), e.ip_address && /* @__PURE__ */ (0, I.jsxs)("small", { children: ["IP ", e.ip_address] })]
						}),
						/* @__PURE__ */ (0, I.jsx)("td", {
							"data-label": "Entrada",
							children: i(e.started_at)
						}),
						/* @__PURE__ */ (0, I.jsx)("td", {
							"data-label": "Última atividade",
							children: i(e.last_seen_at)
						}),
						/* @__PURE__ */ (0, I.jsx)("td", {
							className: "backoffice-col--action",
							"data-label": "Ações",
							children: e.current ? /* @__PURE__ */ (0, I.jsx)("span", {
								className: "team-muted",
								children: "Esta sessão"
							}) : /* @__PURE__ */ (0, I.jsx)("button", {
								className: "backoffice-link",
								type: "button",
								"aria-label": `Encerrar a sessão de ${e.admin.name}`,
								disabled: f,
								onClick: () => void h(e),
								children: "Encerrar"
							})
						})
					] }, e.id)) })]
				})
			})
		}) : /* @__PURE__ */ (0, I.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	] });
}
// resources/js/backoffice/team/recoveries.tsx
function X({ context: t }) {
	let { data: n, error: r, retry: a } = l(t, "/backoffice/mfa-recuperacao", "Não foi possível carregar os pedidos."), { busy: o, notice: c, run: f, clear: p } = F(t, a, "se o pedido ainda está na lista"), [m, h] = (0, _.useState)(null), g = n?.data.find(({ id: e }) => e === m), v = () => {
		document.getElementById(`team-recovery-${m}`)?.focus(), p(), h(null);
	}, y = (e) => {
		e.preventDefault();
		let t = String(new FormData(e.currentTarget).get("note") ?? "").trim(), n = e.nativeEvent.submitter?.getAttribute("value") === "aprovar";
		f(`/backoffice/mfa-recuperacao/${m}/${n ? "aprovar" : "recusar"}`, {
			body: n ? { identity_check: t } : { reason: t },
			done: n ? "Recuperação aprovada." : "Pedido recusado.",
			onDone: () => {
				h(null), document.getElementById("team-recoveries-title")?.focus();
			}
		});
	};
	return /* @__PURE__ */ (0, I.jsxs)(s, {
		id: "team-recoveries-title",
		title: "Pedidos de recuperação do segundo fator",
		subtitle: "Pessoas que perderam o autenticador. Confira a identidade por um contato que você já conhecia, nunca pelo que veio no pedido.",
		children: [
			c && /* @__PURE__ */ (0, I.jsx)(d, { ...c }),
			r ? /* @__PURE__ */ (0, I.jsx)(u, {
				message: r,
				onRetry: a
			}) : n ? n.data.length === 0 ? /* @__PURE__ */ (0, I.jsx)(e, { children: "Nenhum pedido aguarda avaliação." }) : /* @__PURE__ */ (0, I.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				children: /* @__PURE__ */ (0, I.jsxs)("table", {
					className: "fs-table fs-table-records fs-table-hover",
					"aria-labelledby": "team-recoveries-title",
					children: [/* @__PURE__ */ (0, I.jsx)("thead", { children: /* @__PURE__ */ (0, I.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, I.jsx)("th", {
							className: "backoffice-col--primary",
							scope: "col",
							children: "Pessoa"
						}),
						/* @__PURE__ */ (0, I.jsx)("th", {
							scope: "col",
							children: "Empresa"
						}),
						/* @__PURE__ */ (0, I.jsx)("th", {
							scope: "col",
							children: "Pedido"
						}),
						/* @__PURE__ */ (0, I.jsx)("th", {
							scope: "col",
							children: "Vence em"
						}),
						/* @__PURE__ */ (0, I.jsx)("th", {
							className: "backoffice-col--action",
							scope: "col",
							children: /* @__PURE__ */ (0, I.jsx)("span", {
								className: "fs-u-visually-hidden",
								children: "Ações"
							})
						})
					] }) }), /* @__PURE__ */ (0, I.jsx)("tbody", { children: n.data.map(({ id: e, person: t, company: n, requested_at: r, deadline_at: a }) => /* @__PURE__ */ (0, I.jsxs)("tr", {
						"data-selected": e === m || void 0,
						children: [
							/* @__PURE__ */ (0, I.jsxs)("th", {
								className: "backoffice-col--primary",
								scope: "row",
								"data-label": "Pessoa",
								children: [/* @__PURE__ */ (0, I.jsx)("strong", { children: t.name }), /* @__PURE__ */ (0, I.jsx)("small", { children: t.email })]
							}),
							/* @__PURE__ */ (0, I.jsx)("td", {
								"data-label": "Empresa",
								children: n.name
							}),
							/* @__PURE__ */ (0, I.jsx)("td", {
								"data-label": "Pedido",
								children: i(r)
							}),
							/* @__PURE__ */ (0, I.jsx)("td", {
								"data-label": "Vence em",
								children: i(a)
							}),
							/* @__PURE__ */ (0, I.jsx)("td", {
								className: "backoffice-col--action",
								"data-label": "Ações",
								children: /* @__PURE__ */ (0, I.jsx)("button", {
									className: "backoffice-link",
									id: `team-recovery-${e}`,
									type: "button",
									"aria-label": `Avaliar o pedido de ${t.name}`,
									"aria-expanded": e === m,
									onClick: () => {
										p(), h(e === m ? null : e);
									},
									children: "Avaliar"
								})
							})
						]
					}, e)) })]
				})
			}) : /* @__PURE__ */ (0, I.jsx)("p", {
				className: "backoffice-list-note",
				role: "status",
				children: "Carregando…"
			}),
			g && /* @__PURE__ */ (0, I.jsxs)("form", {
				className: "team-form team-form--after-table",
				"aria-label": `Avaliar o pedido de ${g.person.name}`,
				onSubmit: y,
				children: [
					/* @__PURE__ */ (0, I.jsxs)("p", { children: [
						"Ao aprovar, ",
						g.person.name,
						" perde o autenticador atual e os códigos de recuperação, e cadastra outro no próximo acesso. Ao recusar, nada muda na conta."
					] }),
					/* @__PURE__ */ (0, I.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "team-recovery-note",
						children: [/* @__PURE__ */ (0, I.jsx)("span", { children: "Como a identidade foi conferida, ou por que recusar" }), /* @__PURE__ */ (0, I.jsx)("textarea", {
							className: "fs-form-control",
							id: "team-recovery-note",
							name: "note",
							rows: 3,
							minLength: 10,
							maxLength: 500,
							placeholder: "Fica registrado na auditoria",
							autoFocus: !0,
							required: !0
						})]
					}),
					/* @__PURE__ */ (0, I.jsxs)("div", {
						className: "team-actions",
						children: [
							/* @__PURE__ */ (0, I.jsx)("button", {
								className: "fs-btn fs-btn-primary",
								type: "submit",
								value: "aprovar",
								disabled: o,
								children: "Aprovar"
							}),
							/* @__PURE__ */ (0, I.jsx)("button", {
								className: "fs-btn fs-btn-danger",
								type: "submit",
								value: "recusar",
								disabled: o,
								children: "Recusar"
							}),
							/* @__PURE__ */ (0, I.jsx)("button", {
								className: "fs-btn fs-btn-outline-primary",
								type: "button",
								onClick: v,
								children: "Cancelar"
							})
						]
					})
				]
			}, g.id)
		]
	});
}
// resources/js/backoffice/team/ticket-form.tsx
function Z({ context: e, companyId: t, action: { busy: n, run: r }, onCreated: i, onCancel: a }) {
	let { data: o, error: c, retry: d } = l(e, "/backoffice/support/companies", "Não foi possível carregar as empresas."), [f, p] = (0, _.useState)(t), m = o?.data.find(({ id: e }) => e === f)?.units ?? [];
	return /* @__PURE__ */ (0, I.jsx)(s, {
		id: "team-ticket-form-title",
		title: "Abrir chamado",
		subtitle: "Registre quem pediu ajuda e o que acontece. Não inclua dados de processo, senha ou documento.",
		children: c ? /* @__PURE__ */ (0, I.jsx)(u, {
			message: c,
			onRetry: d
		}) : o ? /* @__PURE__ */ (0, I.jsxs)("form", {
			className: "team-form",
			"aria-labelledby": "team-ticket-form-title",
			onSubmit: (e) => {
				e.preventDefault();
				let t = new FormData(e.currentTarget), n = (e) => String(t.get(e) ?? "").trim();
				r("/backoffice/support/tickets", {
					body: {
						company_id: f,
						law_unit_id: n("law_unit_id") || null,
						subject: n("subject"),
						details: n("details") || null
					},
					done: "Chamado aberto.",
					onDone: ({ ticket: e }) => i(e.id)
				});
			},
			children: [
				/* @__PURE__ */ (0, I.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "team-ticket-company",
					children: [/* @__PURE__ */ (0, I.jsx)("span", { children: "Empresa" }), /* @__PURE__ */ (0, I.jsxs)("select", {
						className: "fs-form-select",
						id: "team-ticket-company",
						name: "company_id",
						value: f,
						onChange: (e) => p(e.target.value),
						autoFocus: !0,
						required: !0,
						children: [/* @__PURE__ */ (0, I.jsx)("option", {
							value: "",
							children: "Escolha a empresa"
						}), o.data.map(({ id: e, name: t }) => /* @__PURE__ */ (0, I.jsx)("option", {
							value: e,
							children: t
						}, e))]
					})]
				}),
				/* @__PURE__ */ (0, I.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "team-ticket-unit",
					children: [/* @__PURE__ */ (0, I.jsx)("span", { children: "Unidade" }), /* @__PURE__ */ (0, I.jsxs)("select", {
						className: "fs-form-select",
						id: "team-ticket-unit",
						name: "law_unit_id",
						disabled: m.length === 0,
						children: [/* @__PURE__ */ (0, I.jsx)("option", {
							value: "",
							children: f && m.length === 0 ? "Sem unidades cadastradas" : "Nenhuma unidade específica"
						}), m.map(({ id: e, name: t, linked: n }) => /* @__PURE__ */ (0, I.jsx)("option", {
							value: e,
							children: n ? t : `${t} (sem ligação com o Law)`
						}, e))]
					}, f)]
				}),
				/* @__PURE__ */ (0, I.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "team-ticket-subject",
					children: [/* @__PURE__ */ (0, I.jsx)("span", { children: "Assunto" }), /* @__PURE__ */ (0, I.jsx)("input", {
						className: "fs-form-control",
						id: "team-ticket-subject",
						name: "subject",
						minLength: 5,
						maxLength: 160,
						autoComplete: "off",
						required: !0
					})]
				}),
				/* @__PURE__ */ (0, I.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "team-ticket-details",
					children: [/* @__PURE__ */ (0, I.jsx)("span", { children: "Descrição (opcional)" }), /* @__PURE__ */ (0, I.jsx)("textarea", {
						className: "fs-form-control",
						id: "team-ticket-details",
						name: "details",
						rows: 4,
						maxLength: 2e3
					})]
				}),
				/* @__PURE__ */ (0, I.jsxs)("div", {
					className: "team-actions",
					children: [/* @__PURE__ */ (0, I.jsx)("button", {
						className: "fs-btn fs-btn-primary",
						type: "submit",
						disabled: n,
						children: n ? "Enviando…" : "Abrir chamado"
					}), /* @__PURE__ */ (0, I.jsx)("button", {
						className: "fs-btn fs-btn-outline-primary",
						type: "button",
						onClick: a,
						children: "Cancelar"
					})]
				})
			]
		}) : /* @__PURE__ */ (0, I.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	});
}
// resources/js/backoffice/team/ticket-record.tsx
function Q({ context: t, id: r, action: { busy: a, run: o, clear: c }, canEnter: d, entering: f, onEntering: m }) {
	let h = `/backoffice/support/tickets/${r}`, { data: g, error: v, retry: y } = l(t, h, "Não foi possível carregar o chamado."), [b, x] = (0, _.useState)(!1);
	if (v) return /* @__PURE__ */ (0, I.jsx)(s, {
		id: "team-ticket-title",
		title: "Chamado",
		children: /* @__PURE__ */ (0, I.jsx)(u, {
			message: v,
			onRetry: y
		})
	});
	if (!g) return /* @__PURE__ */ (0, I.jsx)(s, {
		id: "team-ticket-title",
		title: "Chamado",
		children: /* @__PURE__ */ (0, I.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	});
	let { ticket: S, history: C } = g, w = S.status === "aberto", T = w && d && !!S.unit?.linked && t.permissions.has("platform.law_support"), D = w ? {
		open: "Resolver",
		label: "O que resolveu",
		name: "resolution",
		submit: "Resolver chamado",
		path: "resolve",
		done: "Chamado resolvido."
	} : {
		open: "Reabrir",
		label: "Por que reabrir",
		name: "reason",
		submit: "Reabrir chamado",
		path: "reopen",
		done: "Chamado reaberto."
	}, k = () => {
		x(!1), m(!1), y(), document.getElementById("team-ticket-title")?.focus();
	}, A = (e) => {
		c(), m(e === "enter" && !f), x(e === "move" && !b);
	}, j = (e) => {
		c(), x(!1), m(!1), document.getElementById(e)?.focus();
	}, M = (e) => {
		e.preventDefault(), o(`${h}/${D.path}`, {
			body: Object.fromEntries(new FormData(e.currentTarget)),
			done: D.done,
			onDone: k
		});
	}, N = async (e) => {
		e.preventDefault();
		let t = Object.fromEntries(new FormData(e.currentTarget)), n = window.open("", "_blank");
		n && (n.opener = null), await o(`${h}/law-entry`, {
			body: t,
			done: "Entrada registrada. Continue na aba do Fokus Law.",
			onDone: ({ url: e }) => {
				n ? n.location.replace(e) : location.assign(e);
			}
		}) ? k() : n?.close();
	};
	return /* @__PURE__ */ (0, I.jsxs)(I.Fragment, { children: [/* @__PURE__ */ (0, I.jsxs)(s, {
		id: "team-ticket-title",
		title: S.code,
		subtitle: S.subject,
		action: /* @__PURE__ */ (0, I.jsx)(p, {
			value: S.status,
			labels: E
		}),
		children: [
			/* @__PURE__ */ (0, I.jsxs)("dl", {
				className: "backoffice-facts team-facts",
				children: [
					/* @__PURE__ */ (0, I.jsxs)("div", { children: [/* @__PURE__ */ (0, I.jsx)("dt", { children: "Empresa" }), /* @__PURE__ */ (0, I.jsx)("dd", { children: /* @__PURE__ */ (0, I.jsx)(n, {
						context: t,
						page: "company-record",
						href: "/backoffice/empresa",
						search: `?id=${encodeURIComponent(S.company.id)}`,
						className: "backoffice-link",
						children: S.company.name
					}) })] }),
					/* @__PURE__ */ (0, I.jsxs)("div", { children: [/* @__PURE__ */ (0, I.jsx)("dt", { children: "Unidade" }), /* @__PURE__ */ (0, I.jsxs)("dd", { children: [S.unit?.name ?? "Nenhuma", S.unit && !S.unit.linked && /* @__PURE__ */ (0, I.jsx)("span", { children: "Sem ligação com o Law" })] })] }),
					/* @__PURE__ */ (0, I.jsxs)("div", { children: [/* @__PURE__ */ (0, I.jsx)("dt", { children: "Aberto" }), /* @__PURE__ */ (0, I.jsxs)("dd", { children: [i(S.opened_at), S.opened_by && /* @__PURE__ */ (0, I.jsxs)("span", { children: ["Por ", S.opened_by] })] })] }),
					S.resolved_at && /* @__PURE__ */ (0, I.jsxs)("div", { children: [/* @__PURE__ */ (0, I.jsx)("dt", { children: "Resolvido" }), /* @__PURE__ */ (0, I.jsxs)("dd", { children: [i(S.resolved_at), S.resolved_by && /* @__PURE__ */ (0, I.jsxs)("span", { children: ["Por ", S.resolved_by] })] })] })
				]
			}),
			S.details && /* @__PURE__ */ (0, I.jsx)("p", {
				className: "team-text",
				children: S.details
			}),
			S.resolution && /* @__PURE__ */ (0, I.jsxs)("p", {
				className: "team-text",
				children: [
					/* @__PURE__ */ (0, I.jsx)("strong", { children: "Solução:" }),
					" ",
					S.resolution
				]
			}),
			/* @__PURE__ */ (0, I.jsxs)("div", {
				className: "team-actions",
				children: [T && /* @__PURE__ */ (0, I.jsx)("button", {
					className: "fs-btn fs-btn-primary",
					id: "team-ticket-enter",
					type: "button",
					"aria-expanded": f,
					onClick: () => A("enter"),
					children: "Entrar no Law"
				}), /* @__PURE__ */ (0, I.jsx)("button", {
					className: "fs-btn fs-btn-outline-primary",
					id: "team-ticket-move",
					type: "button",
					"aria-expanded": b,
					onClick: () => A("move"),
					children: D.open
				})]
			}),
			T && f && /* @__PURE__ */ (0, I.jsxs)("form", {
				className: "team-form",
				"aria-label": `Entrar no Law pelo ${S.code}`,
				onSubmit: (e) => void N(e),
				children: [
					/* @__PURE__ */ (0, I.jsxs)("p", { children: [
						"Você entra em ",
						S.unit?.name,
						" por 30 minutos, sem renovar, só para tarefas e modelos. Processos sigilosos não ficam visíveis. O Law pede sua senha e o segundo fator, e a entrada fica registrada nos dois sistemas."
					] }),
					/* @__PURE__ */ (0, I.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "team-ticket-reason",
						children: [/* @__PURE__ */ (0, I.jsx)("span", { children: "Motivo" }), /* @__PURE__ */ (0, I.jsx)("textarea", {
							className: "fs-form-control",
							id: "team-ticket-reason",
							name: "reason",
							rows: 3,
							minLength: 10,
							maxLength: 500,
							placeholder: "O que você vai conferir ou corrigir",
							autoFocus: !0,
							required: !0
						})]
					}),
					/* @__PURE__ */ (0, I.jsxs)("div", {
						className: "team-actions",
						children: [/* @__PURE__ */ (0, I.jsx)("button", {
							className: "fs-btn fs-btn-primary",
							type: "submit",
							disabled: a,
							children: a ? "Enviando…" : "Confirmar e entrar"
						}), /* @__PURE__ */ (0, I.jsx)("button", {
							className: "fs-btn fs-btn-outline-primary",
							type: "button",
							onClick: () => j("team-ticket-enter"),
							children: "Cancelar"
						})]
					})
				]
			}),
			b && /* @__PURE__ */ (0, I.jsxs)("form", {
				className: "team-form",
				"aria-label": D.open,
				onSubmit: M,
				children: [/* @__PURE__ */ (0, I.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "team-ticket-note",
					children: [/* @__PURE__ */ (0, I.jsx)("span", { children: D.label }), /* @__PURE__ */ (0, I.jsx)("textarea", {
						className: "fs-form-control",
						id: "team-ticket-note",
						name: D.name,
						rows: 3,
						minLength: 5,
						maxLength: 1e3,
						placeholder: "Fica no histórico do chamado",
						autoFocus: !0,
						required: !0
					})]
				}), /* @__PURE__ */ (0, I.jsxs)("div", {
					className: "team-actions",
					children: [/* @__PURE__ */ (0, I.jsx)("button", {
						className: "fs-btn fs-btn-primary",
						type: "submit",
						disabled: a,
						children: a ? "Enviando…" : D.submit
					}), /* @__PURE__ */ (0, I.jsx)("button", {
						className: "fs-btn fs-btn-outline-primary",
						type: "button",
						onClick: () => j("team-ticket-move"),
						children: "Cancelar"
					})]
				})]
			})
		]
	}), /* @__PURE__ */ (0, I.jsx)(s, {
		id: "team-ticket-history",
		title: "Histórico do chamado",
		children: C.length === 0 ? /* @__PURE__ */ (0, I.jsx)(e, { children: "Nada registrado ainda." }) : /* @__PURE__ */ (0, I.jsx)("ul", {
			className: "backoffice-timeline",
			children: C.map(({ id: e, action: t, actor_name: n, reason: r, created_at: a }) => /* @__PURE__ */ (0, I.jsxs)("li", { children: [/* @__PURE__ */ (0, I.jsx)("time", {
				dateTime: a,
				children: i(a)
			}), /* @__PURE__ */ (0, I.jsxs)("div", { children: [
				/* @__PURE__ */ (0, I.jsx)("strong", { children: O(t) }),
				n && /* @__PURE__ */ (0, I.jsxs)("span", { children: ["Por ", n] }),
				r && /* @__PURE__ */ (0, I.jsx)("span", { children: r })
			] })] }, e))
		})
	})] });
}
// resources/js/backoffice/team/support.tsx
var ee = ({ unit: e, law_entries: t }, { account: n, limit: r }) => e ? e.linked ? n ? t === null || r === null ? "O Law não informou" : `${t} de ${r}` : "Sem conta no Law" : "Sem ligação com o Law" : "Sem unidade", $ = ({ status: e, unit: t, law_entries: n }, { account: r, limit: i }) => e === "aberto" && r && !!t?.linked && (n === null || i === null || n < i);
function te({ context: t }) {
	let r = (0, _.useRef)(new URLSearchParams(location.search)).current, [i, c] = (0, _.useState)("aberto"), [f, p] = (0, _.useState)(1), { data: m, error: h, loading: v, retry: y } = l(t, `/backoffice/support/tickets?${new URLSearchParams({
		status: i,
		page: String(f)
	})}`, "Não foi possível carregar os chamados."), b = F(t, y, "a lista de chamados"), [x, S] = (0, _.useState)(() => Number(r.get("chamado")) || null), [C, w] = (0, _.useState)(!1), [T, E] = (0, _.useState)(() => r.has("empresa")), D = (0, _.useRef)(null), O = (0, _.useRef)(!1);
	(0, _.useEffect)(() => {
		O.current && !C && document.getElementById("team-ticket-title")?.focus(), O.current = !1;
	}, [x, C]);
	let k = (e, t = !1) => {
		history.replaceState(history.state, "", `${location.pathname}?${new URLSearchParams({ chamado: String(e) })}`), O.current = !0, S(e), w(t), e === x && !t && document.getElementById("team-ticket-title")?.focus();
	}, A = () => {
		E(!1), D.current?.focus();
	}, j = (e) => {
		E(!1), c("aberto"), p(1), k(e);
	}, M = m?.law, N = m?.data.find(({ id: e }) => e === x);
	return /* @__PURE__ */ (0, I.jsxs)(I.Fragment, { children: [
		/* @__PURE__ */ (0, I.jsx)(o, {
			context: t,
			area: "Equipe e acessos",
			title: "Suporte",
			description: "Chamados, entradas no Law e pedidos de recuperação do segundo fator.",
			children: /* @__PURE__ */ (0, I.jsxs)("button", {
				ref: D,
				className: "fs-btn fs-btn-primary",
				id: "ticket-open",
				type: "button",
				"aria-expanded": T,
				onClick: () => {
					b.clear(), E(!0);
				},
				children: [/* @__PURE__ */ (0, I.jsx)("img", {
					src: "/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png",
					alt: ""
				}), "Abrir chamado"]
			})
		}),
		b.notice && /* @__PURE__ */ (0, I.jsx)(d, { ...b.notice }),
		T && /* @__PURE__ */ (0, I.jsx)(Z, {
			context: t,
			companyId: r.get("empresa") ?? "",
			action: b,
			onCreated: j,
			onCancel: A
		}),
		M && !M.account && t.permissions.has("platform.law_support") && /* @__PURE__ */ (0, I.jsxs)("div", {
			className: "team-notice",
			children: [/* @__PURE__ */ (0, I.jsx)("p", { children: "Sua conta não tem uma conta de suporte no Law. Sem ela, você registra e resolve chamados, mas não entra nas unidades." }), t.permissions.has("platform.security.manage") && /* @__PURE__ */ (0, I.jsx)(n, {
				context: t,
				page: "team-admins",
				href: "/backoffice/administradores",
				search: t.admin ? `?conta=${encodeURIComponent(t.admin.id)}` : "",
				className: "backoffice-link",
				children: "Vincular em Administradores"
			})]
		}),
		/* @__PURE__ */ (0, I.jsxs)(s, {
			id: "team-tickets-title",
			title: "Chamados",
			subtitle: "Abra um chamado para ver o que foi feito, entrar na unidade ou registrar a solução.",
			action: /* @__PURE__ */ (0, I.jsxs)("label", {
				className: "backoffice-field team-filter",
				htmlFor: "team-ticket-status",
				children: [/* @__PURE__ */ (0, I.jsx)("span", { children: "Situação" }), /* @__PURE__ */ (0, I.jsxs)("select", {
					className: "fs-form-select",
					id: "team-ticket-status",
					value: i,
					onChange: (e) => {
						c(e.target.value), p(1);
					},
					children: [/* @__PURE__ */ (0, I.jsx)("option", {
						value: "aberto",
						children: "Abertos"
					}), /* @__PURE__ */ (0, I.jsx)("option", {
						value: "resolvido",
						children: "Resolvidos"
					})]
				})]
			}),
			children: [h ? /* @__PURE__ */ (0, I.jsx)(u, {
				message: h,
				onRetry: y
			}) : !m || !M ? /* @__PURE__ */ (0, I.jsx)("p", {
				className: "backoffice-list-note",
				role: "status",
				children: "Carregando…"
			}) : m.data.length === 0 ? /* @__PURE__ */ (0, I.jsx)(e, { children: i === "aberto" ? "Nenhum chamado aberto." : "Nenhum chamado resolvido." }) : /* @__PURE__ */ (0, I.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				"aria-busy": v,
				children: /* @__PURE__ */ (0, I.jsxs)("table", {
					className: "fs-table fs-table-records fs-table-hover",
					"aria-labelledby": "team-tickets-title",
					children: [/* @__PURE__ */ (0, I.jsx)("thead", { children: /* @__PURE__ */ (0, I.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, I.jsx)("th", {
							className: "backoffice-col--primary",
							scope: "col",
							children: "Chamado"
						}),
						/* @__PURE__ */ (0, I.jsx)("th", {
							scope: "col",
							children: "Unidade"
						}),
						/* @__PURE__ */ (0, I.jsx)("th", {
							scope: "col",
							children: i === "aberto" ? "Aberto em" : "Resolvido em"
						}),
						i === "aberto" && /* @__PURE__ */ (0, I.jsx)("th", {
							scope: "col",
							children: "Suas entradas no Law"
						}),
						i === "aberto" && /* @__PURE__ */ (0, I.jsx)("th", {
							className: "backoffice-col--action",
							scope: "col",
							children: /* @__PURE__ */ (0, I.jsx)("span", {
								className: "fs-u-visually-hidden",
								children: "Ações"
							})
						})
					] }) }), /* @__PURE__ */ (0, I.jsx)("tbody", { children: m.data.map((e) => /* @__PURE__ */ (0, I.jsxs)("tr", {
						"data-selected": e.id === x || void 0,
						children: [
							/* @__PURE__ */ (0, I.jsxs)("th", {
								className: "backoffice-col--primary",
								scope: "row",
								"data-label": "Chamado",
								children: [/* @__PURE__ */ (0, I.jsx)("button", {
									className: "backoffice-link",
									type: "button",
									"aria-pressed": e.id === x,
									onClick: () => {
										b.clear(), k(e.id);
									},
									children: e.code
								}), /* @__PURE__ */ (0, I.jsx)("small", { children: e.subject })]
							}),
							/* @__PURE__ */ (0, I.jsxs)("td", {
								"data-label": "Unidade",
								children: [e.unit?.name ?? "Nenhuma", /* @__PURE__ */ (0, I.jsx)("small", { children: e.company.name })]
							}),
							/* @__PURE__ */ (0, I.jsx)("td", {
								"data-label": i === "aberto" ? "Aberto em" : "Resolvido em",
								children: a(e.resolved_at ?? e.opened_at)
							}),
							i === "aberto" && /* @__PURE__ */ (0, I.jsx)("td", {
								"data-label": "Suas entradas no Law",
								children: ee(e, M)
							}),
							i === "aberto" && /* @__PURE__ */ (0, I.jsx)("td", {
								className: "backoffice-col--action",
								"data-label": "Ações",
								children: $(e, M) && /* @__PURE__ */ (0, I.jsx)("button", {
									className: "backoffice-link",
									type: "button",
									"aria-label": `Entrar no Law pelo ${e.code}`,
									onClick: () => {
										b.clear(), k(e.id, !0);
									},
									children: "Entrar no Law"
								})
							})
						]
					}, e.id)) })]
				})
			}), m && /* @__PURE__ */ (0, I.jsx)(g, {
				label: "Páginas de chamados",
				meta: m.meta,
				loading: v,
				onPage: p
			})]
		}),
		x && /* @__PURE__ */ (0, I.jsx)(Q, {
			context: t,
			id: x,
			action: b,
			canEnter: !!M?.account && (!N || !M || $(N, M)),
			entering: C,
			onEntering: w
		}, x),
		/* @__PURE__ */ (0, I.jsx)(X, { context: t })
	] });
}
// resources/js/backoffice/team/index.tsx
var ne = {
	"team-support": te,
	"team-admins": W,
	"team-roles": q,
	"team-sessions": Y
};
function re(e, t) {
	let n = e.querySelector("[data-team]"), r = ne[t.page];
	if (!n || !r) throw Error("A área Equipe e acessos não encontrou a página pedida.");
	let i = (0, v.createRoot)(n);
	return i.render(/* @__PURE__ */ (0, I.jsx)(r, { context: t })), () => i.unmount();
}
export { re as mount };
