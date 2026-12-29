import { S as e, T as t, _ as n, a as r, b as i, c as a, d as o, f as s, i as c, m as l, n as u, r as d, u as f, v as p, w as m, y as h } from "./react-shared-8uTN4gXr.js";
import { t as g } from "./react-shared-CjGVjaV1.js";
import { t as _ } from "./react-shared-DZ91j4MP.js";
// resources/js/backoffice/team/format.ts
var v = t(), y = m(), b = {
	superadministrador: "Superadministrador",
	administrador_comercial: "Administrador comercial"
}, x = (t) => t ? b[t] ?? e(t) : "Sem papel", S = {
	ativo: ["Ativo", "success"],
	convite_enviado: ["Convite enviado", "info"],
	convite_vencido: ["Convite vencido", "warning"],
	suspenso: ["Suspenso", "warning"],
	bloqueado: ["Bloqueado", "warning"],
	bloqueio_temporario: ["Bloqueado por tentativas", "warning"],
	desativado: ["Desativado", "secondary"]
}, C = ({ status: e, awaiting_activation: t, invitation_expires_at: n }) => t ? n && new Date(n) > /* @__PURE__ */ new Date() ? "convite_enviado" : "convite_vencido" : e, w = {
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
}, T = (t) => w[t] ?? e(t.replace(/^[a-z]+\./, "")), E = (e) => e.endsWith("_viewed"), D = {
	aberto: ["Aberto", "info"],
	resolvido: ["Resolvido", "success"]
}, O = {
	"backoffice.support_ticket_opened": "Chamado aberto",
	"backoffice.support_ticket_resolved": "Chamado resolvido",
	"backoffice.support_ticket_reopened": "Chamado reaberto",
	"backoffice.support_ticket_law_entry": "Abriu a entrada no Law"
}, k = (e) => O[e] ?? T(e), A = [
	["Geral", {
		"platform.access": "Entrar no backoffice",
		"platform.dashboard.view": "Consultar o painel"
	}],
	["Clientes", {
		"platform.companies.view": "Consultar empresas",
		"platform.companies.manage": "Gerir empresas",
		"platform.users.view": "Consultar usuários",
		"platform.product_interests.manage": "Gerir interessados",
		"platform.law_support": "Entrar como suporte no Fokus Law",
		"platform.notices.manage": "Publicar avisos no Fokus Law",
		"platform.suggestions.manage": "Avaliar sugestões e gerir o beta do Fokus Law"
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
], j = l();
function M({ context: e, adminId: t, support: n, onChange: i }) {
	let a = `/backoffice/directory/platform-admins/${encodeURIComponent(t)}/law-support`, { busy: s, notice: c, run: l } = g(e, i), [u, f] = (0, v.useState)(!1), m = async ({ id: e }) => {
		await l(a, {
			method: "PUT",
			body: { user_id: e },
			done: "Conta vinculada."
		}) && (f(!1), document.getElementById("team-law-title")?.focus());
	}, h = async () => {
		await window.BackofficeDialog.confirm({
			title: "Desvincular a conta do Law?",
			message: "A pessoa deixa de entrar como suporte nas unidades, e a sessão de suporte aberta no Law é encerrada.",
			confirmText: "Desvincular"
		}) && await l(a, {
			method: "DELETE",
			done: "Vínculo removido."
		}) && document.getElementById("team-law-title")?.focus();
	};
	return /* @__PURE__ */ (0, j.jsxs)(o, {
		id: "team-law-title",
		title: "Suporte no Fokus Law",
		subtitle: "A conta com que esta pessoa entra nas unidades para atender um chamado.",
		children: [c && /* @__PURE__ */ (0, j.jsx)(d, { ...c }), n.linked && n.account ? /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsxs)("dl", {
			className: "backoffice-facts",
			children: [/* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: "Conta" }), /* @__PURE__ */ (0, j.jsxs)("dd", { children: [n.account.name, /* @__PURE__ */ (0, j.jsx)("span", { children: n.account.email })] })] }), /* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: "Segundo fator" }), /* @__PURE__ */ (0, j.jsx)("dd", { children: n.account.totp_enabled_at ? `Ativo desde ${p(n.account.totp_enabled_at)}` : "Não cadastrado" })] })]
		}), /* @__PURE__ */ (0, j.jsx)("div", {
			className: "team-actions",
			children: /* @__PURE__ */ (0, j.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				disabled: s,
				onClick: () => void h(),
				children: "Desvincular"
			})
		})] }) : u ? /* @__PURE__ */ (0, j.jsx)(N, {
			context: e,
			base: a,
			busy: s,
			onChoose: (e) => void m(e),
			onCancel: () => f(!1)
		}) : /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsx)(r, { children: "Sem conta vinculada, esta pessoa não entra como suporte nas unidades do Law." }), /* @__PURE__ */ (0, j.jsx)("div", {
			className: "team-actions",
			children: /* @__PURE__ */ (0, j.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				onClick: () => f(!0),
				children: "Vincular uma conta"
			})
		})] })]
	});
}
function N({ context: e, base: t, busy: n, onChoose: r, onCancel: i }) {
	let [o, s] = (0, v.useState)(""), { data: c, error: l, retry: d } = u(e, `${t}/candidates?${new URLSearchParams({ q: (0, v.useDeferredValue)(o.trim()) })}`, "Não foi possível buscar as contas.");
	return /* @__PURE__ */ (0, j.jsxs)("div", {
		className: "team-form",
		children: [
			/* @__PURE__ */ (0, j.jsxs)("label", {
				className: "backoffice-field",
				htmlFor: "team-law-search",
				children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Nome ou e-mail" }), /* @__PURE__ */ (0, j.jsx)("input", {
					className: "fs-form-control",
					id: "team-law-search",
					type: "search",
					maxLength: 120,
					autoComplete: "off",
					value: o,
					onChange: (e) => s(e.target.value),
					autoFocus: !0
				})]
			}),
			l ? /* @__PURE__ */ (0, j.jsx)(a, {
				message: l,
				onRetry: d
			}) : c && (c.data.length === 0 ? /* @__PURE__ */ (0, j.jsx)("p", { children: "Nenhuma conta disponível. Ela precisa estar ativa, com e-mail confirmado, segundo fator cadastrado e sem outro vínculo." }) : /* @__PURE__ */ (0, j.jsx)("ul", {
				className: "backoffice-entries",
				children: c.data.map((e) => /* @__PURE__ */ (0, j.jsxs)("li", { children: [/* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("strong", { children: e.name }), /* @__PURE__ */ (0, j.jsx)("span", { children: e.email })] }), /* @__PURE__ */ (0, j.jsx)("button", {
					className: "backoffice-link",
					type: "button",
					"aria-label": `Vincular ${e.name}`,
					disabled: n,
					onClick: () => r(e),
					children: "Vincular"
				})] }, e.id))
			})),
			/* @__PURE__ */ (0, j.jsx)("div", {
				className: "team-actions",
				children: /* @__PURE__ */ (0, j.jsx)("button", {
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
var P = {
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
}, F = ({ status: e, is_self: t, awaiting_activation: n }) => e === "desativado" ? [] : t ? ["edit"] : n ? [
	"edit",
	"role",
	"deactivate"
] : [
	"edit",
	"role",
	e === "ativo" ? "block" : "unblock",
	"deactivate"
];
function I({ context: e, admin: t, onChange: n }) {
	let r = `/backoffice/admins/${encodeURIComponent(t.id)}`, c = u(e, `/backoffice/directory/users/plataforma/${encodeURIComponent(t.id)}`, "Não foi possível carregar a conta."), l = u(e, `${r}/security-events`, "Não foi possível carregar os eventos."), f = () => {
		n(), c.retry(), l.retry();
	}, { busy: p, notice: m, run: h, clear: _ } = g(e, f), [y, b] = (0, v.useState)(null), w = (e) => {
		_(), b(e === y ? null : e);
	}, T = () => {
		document.getElementById(`team-action-${y}`)?.focus(), _(), b(null);
	}, E = async (e) => {
		if (e.preventDefault(), !y) return;
		let { path: t, method: n, done: i } = P[y];
		await h(`${r}/${t}`, {
			method: n,
			body: Object.fromEntries(new FormData(e.currentTarget)),
			done: i
		}) && (b(null), document.getElementById("team-admin-title")?.focus());
	}, D = y && P[y], O = c.data;
	return /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsxs)(o, {
		id: "team-admin-title",
		title: t.name,
		subtitle: x(t.role),
		action: /* @__PURE__ */ (0, j.jsx)(s, {
			value: C(t),
			labels: S
		}),
		children: [
			m && /* @__PURE__ */ (0, j.jsx)(d, { ...m }),
			c.error ? /* @__PURE__ */ (0, j.jsx)(a, {
				message: c.error,
				onRetry: c.retry
			}) : /* @__PURE__ */ (0, j.jsxs)("dl", {
				className: "backoffice-facts team-facts",
				children: [
					/* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: "E-mail" }), /* @__PURE__ */ (0, j.jsxs)("dd", { children: [O?.email ?? t.email, O?.pending_email && /* @__PURE__ */ (0, j.jsxs)("span", { children: ["Aguarda confirmação: ", O.pending_email] })] })] }),
					/* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: "Autenticador" }), /* @__PURE__ */ (0, j.jsx)("dd", { children: t.mfa_enabled ? "Cadastrado" : "Cadastra no próximo acesso" })] }),
					/* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: "Último acesso" }), /* @__PURE__ */ (0, j.jsx)("dd", { children: t.last_login_at ? i(t.last_login_at) : "Nunca entrou" })] }),
					t.awaiting_activation && /* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: "Convite" }), /* @__PURE__ */ (0, j.jsx)("dd", { children: t.invitation_expires_at ? `${C(t) === "convite_enviado" ? "Vale até" : "Venceu em"} ${i(t.invitation_expires_at)}` : "Vencido" })] })
				]
			}),
			/* @__PURE__ */ (0, j.jsxs)("div", {
				className: "team-actions",
				children: [
					t.awaiting_activation && /* @__PURE__ */ (0, j.jsx)("button", {
						className: "fs-btn fs-btn-primary",
						type: "button",
						disabled: p,
						onClick: () => void h(`${r}/invitation`, { done: "Convite enviado." }),
						children: "Reenviar convite"
					}),
					F(t).map((e) => /* @__PURE__ */ (0, j.jsx)("button", {
						className: "fs-btn fs-btn-outline-primary",
						id: `team-action-${e}`,
						type: "button",
						"aria-expanded": e === y,
						disabled: e === "edit" && !O,
						onClick: () => w(e),
						children: P[e].open
					}, e)),
					t.is_self && /* @__PURE__ */ (0, j.jsx)("p", { children: "O papel, o bloqueio e a desativação da sua conta ficam com outro superadministrador." })
				]
			}),
			y && D && /* @__PURE__ */ (0, j.jsxs)("form", {
				className: "team-form",
				"aria-label": D.open,
				onSubmit: (e) => void E(e),
				children: [
					/* @__PURE__ */ (0, j.jsx)("p", { children: D.effect }),
					y === "edit" && O && /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "team-edit-name",
						children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Nome" }), /* @__PURE__ */ (0, j.jsx)("input", {
							className: "fs-form-control",
							id: "team-edit-name",
							name: "name",
							maxLength: 255,
							defaultValue: O.name,
							autoFocus: !0,
							required: !0
						})]
					}), /* @__PURE__ */ (0, j.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "team-edit-email",
						children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "E-mail" }), /* @__PURE__ */ (0, j.jsx)("input", {
							className: "fs-form-control",
							id: "team-edit-email",
							name: "email",
							type: "email",
							maxLength: 255,
							defaultValue: O.pending_email ?? O.email,
							required: !0
						})]
					})] }),
					y === "role" && /* @__PURE__ */ (0, j.jsx)(B, {
						id: "team-edit-role",
						value: t.role ?? "",
						autoFocus: !0
					}),
					y !== "edit" && /* @__PURE__ */ (0, j.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "team-reason",
						children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Motivo" }), /* @__PURE__ */ (0, j.jsx)("textarea", {
							className: "fs-form-control",
							id: "team-reason",
							name: "reason",
							rows: 3,
							maxLength: 1e3,
							placeholder: "Fica registrado na auditoria",
							autoFocus: y !== "role",
							required: !0
						})]
					}),
					/* @__PURE__ */ (0, j.jsxs)("div", {
						className: "team-actions",
						children: [/* @__PURE__ */ (0, j.jsx)("button", {
							className: `fs-btn ${D.danger ? "fs-btn-danger" : "fs-btn-primary"}`,
							type: "submit",
							disabled: p,
							children: p ? "Enviando…" : D.submit
						}), /* @__PURE__ */ (0, j.jsx)("button", {
							className: "fs-btn fs-btn-outline-primary",
							type: "button",
							onClick: T,
							children: "Cancelar"
						})]
					})
				]
			}, y)
		]
	}), /* @__PURE__ */ (0, j.jsxs)("div", {
		className: "backoffice-columns",
		children: [/* @__PURE__ */ (0, j.jsx)(L, { ...l }), O && t.status !== "desativado" && !t.awaiting_activation && /* @__PURE__ */ (0, j.jsx)(M, {
			context: e,
			adminId: t.id,
			support: O.law_support,
			onChange: f
		})]
	})] });
}
function L({ data: e, error: t, retry: n }) {
	let [s, c] = (0, v.useState)(!1), l = e?.events.filter(({ action: e }) => !E(e)) ?? [], u = s ? l : l.slice(0, 10);
	return /* @__PURE__ */ (0, j.jsxs)(o, {
		id: "team-events-title",
		title: "Eventos de segurança",
		subtitle: "Entradas, recusas e alterações desta conta.",
		children: [t ? /* @__PURE__ */ (0, j.jsx)(a, {
			message: t,
			onRetry: n
		}) : e ? l.length === 0 ? /* @__PURE__ */ (0, j.jsx)(r, { children: "Nenhum evento registrado." }) : /* @__PURE__ */ (0, j.jsx)("ul", {
			className: "backoffice-timeline",
			children: u.map(({ id: e, action: t, created_at: n, actor_name: r, reason: a }) => /* @__PURE__ */ (0, j.jsxs)("li", { children: [/* @__PURE__ */ (0, j.jsx)("time", {
				dateTime: R(n),
				children: i(R(n))
			}), /* @__PURE__ */ (0, j.jsxs)("div", { children: [
				/* @__PURE__ */ (0, j.jsx)("strong", { children: T(t) }),
				r && /* @__PURE__ */ (0, j.jsxs)("span", { children: ["Por ", r] }),
				a && /* @__PURE__ */ (0, j.jsx)("span", { children: a })
			] })] }, e))
		}) : /* @__PURE__ */ (0, j.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		}), l.length > u.length && /* @__PURE__ */ (0, j.jsx)("div", {
			className: "team-actions",
			children: /* @__PURE__ */ (0, j.jsxs)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				onClick: () => c(!0),
				children: ["Ver mais ", l.length - u.length]
			})
		})]
	});
}
var R = (e) => /[zZ]|[+-]\d\d:\d\d$/.test(e) ? e : `${e.replace(" ", "T")}Z`;
// resources/js/backoffice/team/admins.tsx
function z({ context: e }) {
	let { data: t, error: n, loading: r, retry: i } = u(e, "/backoffice/admins", "Não foi possível carregar os administradores."), { busy: s, notice: l, run: f, clear: p } = g(e, i), [m, h] = (0, v.useState)(() => new URLSearchParams(location.search).get("conta")), [_, y] = (0, v.useState)(!1), b = (0, v.useRef)(null), x = (0, v.useRef)(!1);
	(0, v.useEffect)(() => {
		x.current && document.getElementById("team-admin-title")?.focus(), x.current = !1;
	}, [m]);
	let S = (e) => {
		history.replaceState(history.state, "", `${location.pathname}?${new URLSearchParams({ conta: e })}`), x.current = !0, p(), h(e), e === m && document.getElementById("team-admin-title")?.focus();
	}, C = () => {
		y(!1), b.current?.focus();
	}, w = async (e) => {
		e.preventDefault();
		let t = Object.fromEntries(new FormData(e.currentTarget));
		await f("/backoffice/admins/invitations", {
			body: t,
			done: "Convite enviado."
		}) && C();
	}, T = t?.admins.find(({ id: e }) => e === m);
	return /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [
		/* @__PURE__ */ (0, j.jsx)(c, {
			context: e,
			title: "Administradores",
			description: "Quem da equipe entra no backoffice, com que papel e com quais proteções.",
			children: /* @__PURE__ */ (0, j.jsxs)("button", {
				ref: b,
				className: "fs-btn fs-btn-primary",
				id: "admin-invite",
				type: "button",
				"aria-expanded": _,
				onClick: () => {
					p(), y(!0);
				},
				children: [/* @__PURE__ */ (0, j.jsx)("img", {
					src: "/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png",
					alt: ""
				}), "Convidar administrador"]
			})
		}),
		l && /* @__PURE__ */ (0, j.jsx)(d, { ...l }),
		_ && /* @__PURE__ */ (0, j.jsx)(o, {
			id: "team-invite-title",
			title: "Convidar administrador",
			subtitle: "A pessoa recebe um link válido por 24 horas para criar a senha. No primeiro acesso, cadastra o autenticador.",
			children: /* @__PURE__ */ (0, j.jsxs)("form", {
				className: "team-form",
				"aria-labelledby": "team-invite-title",
				onSubmit: (e) => void w(e),
				children: [
					/* @__PURE__ */ (0, j.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "team-invite-name",
						children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Nome" }), /* @__PURE__ */ (0, j.jsx)("input", {
							className: "fs-form-control",
							id: "team-invite-name",
							name: "name",
							maxLength: 255,
							autoComplete: "off",
							autoFocus: !0,
							required: !0
						})]
					}),
					/* @__PURE__ */ (0, j.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "team-invite-email",
						children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "E-mail" }), /* @__PURE__ */ (0, j.jsx)("input", {
							className: "fs-form-control",
							id: "team-invite-email",
							name: "email",
							type: "email",
							maxLength: 255,
							autoComplete: "off",
							required: !0
						})]
					}),
					/* @__PURE__ */ (0, j.jsx)(B, {
						id: "team-invite-role",
						value: "administrador_comercial"
					}),
					/* @__PURE__ */ (0, j.jsxs)("div", {
						className: "team-actions",
						children: [/* @__PURE__ */ (0, j.jsx)("button", {
							className: "fs-btn fs-btn-primary",
							type: "submit",
							disabled: s,
							children: s ? "Enviando…" : "Enviar convite"
						}), /* @__PURE__ */ (0, j.jsx)("button", {
							className: "fs-btn fs-btn-outline-primary",
							type: "button",
							onClick: C,
							children: "Cancelar"
						})]
					})
				]
			})
		}),
		n ? /* @__PURE__ */ (0, j.jsx)(a, {
			message: n,
			onRetry: i
		}) : t ? /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsx)(V, {
			admins: t.admins,
			loading: r,
			selected: m,
			onSelect: S
		}), T && /* @__PURE__ */ (0, j.jsx)(I, {
			context: e,
			admin: T,
			onChange: i
		}, T.id)] }) : /* @__PURE__ */ (0, j.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	] });
}
function B({ id: e, value: t, autoFocus: n }) {
	return /* @__PURE__ */ (0, j.jsxs)("label", {
		className: "backoffice-field",
		htmlFor: e,
		children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Papel" }), /* @__PURE__ */ (0, j.jsx)("select", {
			className: "fs-form-select",
			id: e,
			name: "role",
			defaultValue: t,
			autoFocus: n,
			children: Object.entries(b).map(([e, t]) => /* @__PURE__ */ (0, j.jsx)("option", {
				value: e,
				children: t
			}, e))
		})]
	});
}
function V({ admins: e, loading: t, selected: n, onSelect: r }) {
	return /* @__PURE__ */ (0, j.jsx)(o, {
		id: "team-admins-title",
		title: "Contas da equipe",
		subtitle: "Abra uma conta para ver os eventos de segurança e alterar o acesso.",
		children: /* @__PURE__ */ (0, j.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			"aria-busy": t,
			children: /* @__PURE__ */ (0, j.jsxs)("table", {
				className: "fs-table fs-table-records fs-table-hover",
				"aria-labelledby": "team-admins-title",
				children: [/* @__PURE__ */ (0, j.jsx)("thead", { children: /* @__PURE__ */ (0, j.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, j.jsx)("th", {
						className: "backoffice-col--primary",
						scope: "col",
						children: "Pessoa"
					}),
					/* @__PURE__ */ (0, j.jsx)("th", {
						scope: "col",
						children: "Papel"
					}),
					/* @__PURE__ */ (0, j.jsx)("th", {
						scope: "col",
						children: "Autenticador"
					}),
					/* @__PURE__ */ (0, j.jsx)("th", {
						scope: "col",
						children: "Suporte no Law"
					}),
					/* @__PURE__ */ (0, j.jsx)("th", {
						scope: "col",
						children: "Último acesso"
					}),
					/* @__PURE__ */ (0, j.jsx)("th", {
						className: "backoffice-col--status",
						scope: "col",
						children: "Situação"
					})
				] }) }), /* @__PURE__ */ (0, j.jsx)("tbody", { children: e.map((e) => /* @__PURE__ */ (0, j.jsxs)("tr", {
					"data-selected": e.id === n || void 0,
					children: [
						/* @__PURE__ */ (0, j.jsxs)("th", {
							className: "backoffice-col--primary",
							scope: "row",
							"data-label": "Pessoa",
							children: [/* @__PURE__ */ (0, j.jsx)("button", {
								className: "backoffice-link",
								type: "button",
								"aria-pressed": e.id === n,
								onClick: () => r(e.id),
								children: e.name
							}), /* @__PURE__ */ (0, j.jsx)("small", { children: e.is_self ? "Você" : e.email })]
						}),
						/* @__PURE__ */ (0, j.jsx)("td", {
							"data-label": "Papel",
							children: x(e.role)
						}),
						/* @__PURE__ */ (0, j.jsx)("td", {
							"data-label": "Autenticador",
							children: e.mfa_enabled ? "Cadastrado" : /* @__PURE__ */ (0, j.jsx)("span", {
								className: "team-muted",
								children: "Não cadastrado"
							})
						}),
						/* @__PURE__ */ (0, j.jsx)("td", {
							"data-label": "Suporte no Law",
							children: e.law_support ? "Vinculada" : /* @__PURE__ */ (0, j.jsx)("span", {
								className: "team-muted",
								children: "Sem conta"
							})
						}),
						/* @__PURE__ */ (0, j.jsx)("td", {
							"data-label": "Último acesso",
							children: e.last_login_at ? i(e.last_login_at) : /* @__PURE__ */ (0, j.jsx)("span", {
								className: "team-muted",
								children: "Nunca entrou"
							})
						}),
						/* @__PURE__ */ (0, j.jsx)("td", {
							className: "backoffice-col--status",
							"data-label": "Situação",
							children: /* @__PURE__ */ (0, j.jsx)(s, {
								value: C(e),
								labels: S
							})
						})
					]
				}, e.id)) })]
			})
		})
	});
}
// resources/js/backoffice/team/roles.tsx
function H({ context: e }) {
	let { data: t, error: n, retry: r } = u(e, "/backoffice/admins/roles", "Não foi possível carregar os papéis.");
	return /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsx)(c, {
		context: e,
		title: "Papéis",
		description: "O que cada papel pode consultar e fazer no backoffice."
	}), n ? /* @__PURE__ */ (0, j.jsx)(a, {
		message: n,
		onRetry: r
	}) : t ? /* @__PURE__ */ (0, j.jsx)(U, { ...t }) : /* @__PURE__ */ (0, j.jsx)("p", {
		className: "backoffice-list-note",
		role: "status",
		children: "Carregando…"
	})] });
}
function U({ roles: e, permissions: t }) {
	let r = new Set(A.flatMap(([, e]) => Object.keys(e))), i = new Map(t.map((e) => [e.code, e.roles])), a = [...A.map(([e, t]) => ({
		name: e,
		items: Object.entries(t).filter(([e]) => i.has(e))
	})), {
		name: "Outras",
		items: t.filter(({ code: e }) => !r.has(e)).map(({ code: e, name: t }) => [e, t])
	}].filter(({ items: e }) => e.length > 0);
	return /* @__PURE__ */ (0, j.jsx)(o, {
		id: "team-roles-title",
		title: "O que cada papel pode fazer",
		subtitle: "Os papéis são fixos. Para mudar o de uma pessoa, abra a conta dela em Administradores.",
		children: /* @__PURE__ */ (0, j.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			children: /* @__PURE__ */ (0, j.jsxs)("table", {
				className: "fs-table fs-table-records backoffice-matrix team-roles",
				"aria-labelledby": "team-roles-title",
				children: [/* @__PURE__ */ (0, j.jsx)("thead", { children: /* @__PURE__ */ (0, j.jsxs)("tr", { children: [/* @__PURE__ */ (0, j.jsx)("th", {
					className: "backoffice-col--primary",
					scope: "col",
					children: "Permissão"
				}), e.map(({ code: e, name: t, admins: r }) => /* @__PURE__ */ (0, j.jsxs)("th", {
					scope: "col",
					children: [t, /* @__PURE__ */ (0, j.jsx)("small", { children: n(r, "conta", "contas") })]
				}, e))] }) }), /* @__PURE__ */ (0, j.jsx)("tbody", { children: a.map(({ name: t, items: n }) => /* @__PURE__ */ (0, j.jsxs)(v.Fragment, { children: [/* @__PURE__ */ (0, j.jsx)("tr", {
					className: "team-roles__group",
					children: /* @__PURE__ */ (0, j.jsx)("th", {
						colSpan: e.length + 1,
						scope: "rowgroup",
						children: t
					})
				}), n.map(([t = "", n]) => /* @__PURE__ */ (0, j.jsxs)("tr", { children: [/* @__PURE__ */ (0, j.jsx)("th", {
					className: "backoffice-col--primary",
					scope: "row",
					children: n
				}), e.map((e) => {
					let n = i.get(t)?.includes(e.code) ?? !1;
					return /* @__PURE__ */ (0, j.jsx)("td", {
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
function W({ context: e }) {
	let { data: t, error: r, loading: s, retry: l } = u(e, "/backoffice/admins/sessions", "Não foi possível carregar as sessões."), { busy: f, notice: p, run: m } = g(e, l), _ = async ({ id: e, admin: t }) => {
		await window.BackofficeDialog.confirm({
			title: `Encerrar a sessão de ${t.name}?`,
			message: "O navegador sai do backoffice no próximo clique. Para impedir uma nova entrada, bloqueie a conta em Administradores.",
			confirmText: "Encerrar sessão"
		}) && await m(`/backoffice/admins/sessions/${encodeURIComponent(e)}/end`, { done: "Sessão encerrada." }) && document.getElementById("team-sessions-title")?.focus();
	}, v = new Set(t?.data.map(({ admin: e }) => e.id)).size;
	return /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [
		/* @__PURE__ */ (0, j.jsx)(c, {
			context: e,
			title: "Sessões",
			description: "Quem está conectado ao backoffice, de onde e desde quando."
		}),
		p && /* @__PURE__ */ (0, j.jsx)(d, { ...p }),
		r ? /* @__PURE__ */ (0, j.jsx)(a, {
			message: r,
			onRetry: l
		}) : t ? /* @__PURE__ */ (0, j.jsx)(o, {
			id: "team-sessions-title",
			title: "Sessões abertas",
			subtitle: `${n(t.data.length, "sessão", "sessões")} de ${n(v, "pessoa", "pessoas")}. Sem uso, a sessão se encerra sozinha.`,
			children: /* @__PURE__ */ (0, j.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				"aria-busy": s,
				children: /* @__PURE__ */ (0, j.jsxs)("table", {
					className: "fs-table fs-table-records fs-table-hover",
					"aria-labelledby": "team-sessions-title",
					children: [/* @__PURE__ */ (0, j.jsx)("thead", { children: /* @__PURE__ */ (0, j.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, j.jsx)("th", {
							className: "backoffice-col--primary",
							scope: "col",
							children: "Pessoa"
						}),
						/* @__PURE__ */ (0, j.jsx)("th", {
							scope: "col",
							children: "Aparelho"
						}),
						/* @__PURE__ */ (0, j.jsx)("th", {
							scope: "col",
							children: "Entrada"
						}),
						/* @__PURE__ */ (0, j.jsx)("th", {
							scope: "col",
							children: "Última atividade"
						}),
						/* @__PURE__ */ (0, j.jsx)("th", {
							className: "backoffice-col--action",
							scope: "col",
							children: /* @__PURE__ */ (0, j.jsx)("span", {
								className: "fs-u-visually-hidden",
								children: "Ações"
							})
						})
					] }) }), /* @__PURE__ */ (0, j.jsx)("tbody", { children: t.data.map((e) => /* @__PURE__ */ (0, j.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, j.jsxs)("th", {
							className: "backoffice-col--primary",
							scope: "row",
							"data-label": "Pessoa",
							children: [/* @__PURE__ */ (0, j.jsx)("strong", { children: e.admin.name }), /* @__PURE__ */ (0, j.jsx)("small", { children: x(e.admin.role) })]
						}),
						/* @__PURE__ */ (0, j.jsxs)("td", {
							"data-label": "Aparelho",
							children: [h(e.user_agent), e.ip_address && /* @__PURE__ */ (0, j.jsxs)("small", { children: ["IP ", e.ip_address] })]
						}),
						/* @__PURE__ */ (0, j.jsx)("td", {
							"data-label": "Entrada",
							children: i(e.started_at)
						}),
						/* @__PURE__ */ (0, j.jsx)("td", {
							"data-label": "Última atividade",
							children: i(e.last_seen_at)
						}),
						/* @__PURE__ */ (0, j.jsx)("td", {
							className: "backoffice-col--action",
							"data-label": "Ações",
							children: e.current ? /* @__PURE__ */ (0, j.jsx)("span", {
								className: "team-muted",
								children: "Esta sessão"
							}) : /* @__PURE__ */ (0, j.jsx)("button", {
								className: "backoffice-link",
								type: "button",
								"aria-label": `Encerrar a sessão de ${e.admin.name}`,
								disabled: f,
								onClick: () => void _(e),
								children: "Encerrar"
							})
						})
					] }, e.id)) })]
				})
			})
		}) : /* @__PURE__ */ (0, j.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	] });
}
// resources/js/backoffice/team/recoveries.tsx
function G({ context: e }) {
	let { data: t, error: n, retry: s } = u(e, "/backoffice/mfa-recuperacao", "Não foi possível carregar os pedidos."), { busy: c, notice: l, run: f, clear: p } = g(e, s, "se o pedido ainda está na lista"), [m, h] = (0, v.useState)(null), _ = t?.data.find(({ id: e }) => e === m), y = () => {
		document.getElementById(`team-recovery-${m}`)?.focus(), p(), h(null);
	}, b = (e) => {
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
	return /* @__PURE__ */ (0, j.jsxs)(o, {
		id: "team-recoveries-title",
		title: "Pedidos de recuperação do segundo fator",
		subtitle: "Pessoas que perderam o autenticador. Confira a identidade por um contato que você já conhecia, nunca pelo que veio no pedido.",
		children: [
			l && /* @__PURE__ */ (0, j.jsx)(d, { ...l }),
			n ? /* @__PURE__ */ (0, j.jsx)(a, {
				message: n,
				onRetry: s
			}) : t ? t.data.length === 0 ? /* @__PURE__ */ (0, j.jsx)(r, { children: "Nenhum pedido aguarda avaliação." }) : /* @__PURE__ */ (0, j.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				children: /* @__PURE__ */ (0, j.jsxs)("table", {
					className: "fs-table fs-table-records fs-table-hover",
					"aria-labelledby": "team-recoveries-title",
					children: [/* @__PURE__ */ (0, j.jsx)("thead", { children: /* @__PURE__ */ (0, j.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, j.jsx)("th", {
							className: "backoffice-col--primary",
							scope: "col",
							children: "Pessoa"
						}),
						/* @__PURE__ */ (0, j.jsx)("th", {
							scope: "col",
							children: "Empresa"
						}),
						/* @__PURE__ */ (0, j.jsx)("th", {
							scope: "col",
							children: "Pedido"
						}),
						/* @__PURE__ */ (0, j.jsx)("th", {
							scope: "col",
							children: "Vence em"
						}),
						/* @__PURE__ */ (0, j.jsx)("th", {
							className: "backoffice-col--action",
							scope: "col",
							children: /* @__PURE__ */ (0, j.jsx)("span", {
								className: "fs-u-visually-hidden",
								children: "Ações"
							})
						})
					] }) }), /* @__PURE__ */ (0, j.jsx)("tbody", { children: t.data.map(({ id: e, person: t, company: n, requested_at: r, deadline_at: a }) => /* @__PURE__ */ (0, j.jsxs)("tr", {
						"data-selected": e === m || void 0,
						children: [
							/* @__PURE__ */ (0, j.jsxs)("th", {
								className: "backoffice-col--primary",
								scope: "row",
								"data-label": "Pessoa",
								children: [/* @__PURE__ */ (0, j.jsx)("strong", { children: t.name }), /* @__PURE__ */ (0, j.jsx)("small", { children: t.email })]
							}),
							/* @__PURE__ */ (0, j.jsx)("td", {
								"data-label": "Empresa",
								children: n.name
							}),
							/* @__PURE__ */ (0, j.jsx)("td", {
								"data-label": "Pedido",
								children: i(r)
							}),
							/* @__PURE__ */ (0, j.jsx)("td", {
								"data-label": "Vence em",
								children: i(a)
							}),
							/* @__PURE__ */ (0, j.jsx)("td", {
								className: "backoffice-col--action",
								"data-label": "Ações",
								children: /* @__PURE__ */ (0, j.jsx)("button", {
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
			}) : /* @__PURE__ */ (0, j.jsx)("p", {
				className: "backoffice-list-note",
				role: "status",
				children: "Carregando…"
			}),
			_ && /* @__PURE__ */ (0, j.jsxs)("form", {
				className: "team-form team-form--after-table",
				"aria-label": `Avaliar o pedido de ${_.person.name}`,
				onSubmit: b,
				children: [
					/* @__PURE__ */ (0, j.jsxs)("p", { children: [
						"Ao aprovar, ",
						_.person.name,
						" perde o autenticador atual e os códigos de recuperação, e cadastra outro no próximo acesso. Ao recusar, nada muda na conta."
					] }),
					/* @__PURE__ */ (0, j.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "team-recovery-note",
						children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Como a identidade foi conferida, ou por que recusar" }), /* @__PURE__ */ (0, j.jsx)("textarea", {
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
					/* @__PURE__ */ (0, j.jsxs)("div", {
						className: "team-actions",
						children: [
							/* @__PURE__ */ (0, j.jsx)("button", {
								className: "fs-btn fs-btn-primary",
								type: "submit",
								value: "aprovar",
								disabled: c,
								children: "Aprovar"
							}),
							/* @__PURE__ */ (0, j.jsx)("button", {
								className: "fs-btn fs-btn-danger",
								type: "submit",
								value: "recusar",
								disabled: c,
								children: "Recusar"
							}),
							/* @__PURE__ */ (0, j.jsx)("button", {
								className: "fs-btn fs-btn-outline-primary",
								type: "button",
								onClick: y,
								children: "Cancelar"
							})
						]
					})
				]
			}, _.id)
		]
	});
}
// resources/js/backoffice/team/ticket-form.tsx
function K({ context: e, companyId: t, unitId: n, entry: r, action: { busy: i, run: s }, onCreated: c, onCancel: l }) {
	let { data: d, error: f, retry: p } = u(e, "/backoffice/support/companies", "Não foi possível carregar as empresas."), [m, h] = (0, v.useState)(t), g = d?.data.find(({ id: e }) => e === m)?.units ?? [];
	return /* @__PURE__ */ (0, j.jsx)(o, {
		id: "team-ticket-form-title",
		title: "Abrir chamado",
		subtitle: `${r ? "O Law só abre com um chamado. Registre o que vai atender e, em seguida, confirme a entrada." : "Registre quem pediu ajuda e o que acontece."} Não inclua dados de processo, senha ou documento.`,
		children: f ? /* @__PURE__ */ (0, j.jsx)(a, {
			message: f,
			onRetry: p
		}) : d ? /* @__PURE__ */ (0, j.jsxs)("form", {
			className: "team-form",
			"aria-labelledby": "team-ticket-form-title",
			onSubmit: (e) => {
				e.preventDefault();
				let t = new FormData(e.currentTarget), n = (e) => String(t.get(e) ?? "").trim();
				s("/backoffice/support/tickets", {
					body: {
						company_id: m,
						law_unit_id: n("law_unit_id") || null,
						subject: n("subject"),
						details: n("details") || null
					},
					done: "Chamado aberto.",
					onDone: ({ ticket: e }) => c(e.id)
				});
			},
			children: [
				/* @__PURE__ */ (0, j.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "team-ticket-company",
					children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Empresa" }), /* @__PURE__ */ (0, j.jsxs)("select", {
						className: "fs-form-select",
						id: "team-ticket-company",
						name: "company_id",
						value: m,
						onChange: (e) => h(e.target.value),
						autoFocus: !n,
						required: !0,
						children: [/* @__PURE__ */ (0, j.jsx)("option", {
							value: "",
							children: "Escolha a empresa"
						}), d.data.map(({ id: e, name: t }) => /* @__PURE__ */ (0, j.jsx)("option", {
							value: e,
							children: t
						}, e))]
					})]
				}),
				/* @__PURE__ */ (0, j.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "team-ticket-unit",
					children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Unidade" }), /* @__PURE__ */ (0, j.jsxs)("select", {
						className: "fs-form-select",
						id: "team-ticket-unit",
						name: "law_unit_id",
						defaultValue: m === t ? n : "",
						disabled: g.length === 0,
						children: [/* @__PURE__ */ (0, j.jsx)("option", {
							value: "",
							children: m && g.length === 0 ? "Sem unidades cadastradas" : "Nenhuma unidade específica"
						}), g.map(({ id: e, name: t, linked: n }) => /* @__PURE__ */ (0, j.jsx)("option", {
							value: e,
							children: n ? t : `${t} (sem ligação com o Law)`
						}, e))]
					}, m)]
				}),
				/* @__PURE__ */ (0, j.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "team-ticket-subject",
					children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Assunto" }), /* @__PURE__ */ (0, j.jsx)("input", {
						className: "fs-form-control",
						id: "team-ticket-subject",
						name: "subject",
						minLength: 5,
						maxLength: 160,
						autoComplete: "off",
						autoFocus: !!n,
						required: !0
					})]
				}),
				/* @__PURE__ */ (0, j.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "team-ticket-details",
					children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Descrição (opcional)" }), /* @__PURE__ */ (0, j.jsx)("textarea", {
						className: "fs-form-control",
						id: "team-ticket-details",
						name: "details",
						rows: 4,
						maxLength: 2e3
					})]
				}),
				/* @__PURE__ */ (0, j.jsxs)("div", {
					className: "team-actions",
					children: [/* @__PURE__ */ (0, j.jsx)("button", {
						className: "fs-btn fs-btn-primary",
						type: "submit",
						disabled: i,
						children: i ? "Enviando…" : r ? "Abrir chamado e continuar" : "Abrir chamado"
					}), /* @__PURE__ */ (0, j.jsx)("button", {
						className: "fs-btn fs-btn-outline-primary",
						type: "button",
						onClick: l,
						children: "Cancelar"
					})]
				})
			]
		}) : /* @__PURE__ */ (0, j.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	});
}
// resources/js/backoffice/team/ticket-record.tsx
function q({ context: e, id: t, action: { busy: n, run: c, clear: l }, canEnter: d, entering: p, onEntering: m }) {
	let h = `/backoffice/support/tickets/${t}`, { data: g, error: _, retry: y } = u(e, h, "Não foi possível carregar o chamado."), [b, x] = (0, v.useState)(!1);
	if (_) return /* @__PURE__ */ (0, j.jsx)(o, {
		id: "team-ticket-title",
		title: "Chamado",
		children: /* @__PURE__ */ (0, j.jsx)(a, {
			message: _,
			onRetry: y
		})
	});
	if (!g) return /* @__PURE__ */ (0, j.jsx)(o, {
		id: "team-ticket-title",
		title: "Chamado",
		children: /* @__PURE__ */ (0, j.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	});
	let { ticket: S, history: C } = g, w = S.status === "aberto", T = w && d && !!S.unit?.linked && e.permissions.has("platform.law_support"), E = w ? {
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
	}, O = () => {
		x(!1), m(!1), y(), document.getElementById("team-ticket-title")?.focus();
	}, A = (e) => {
		l(), m(e === "enter" && !p), x(e === "move" && !b);
	}, M = (e) => {
		l(), x(!1), m(!1), document.getElementById(e)?.focus();
	}, N = (e) => {
		e.preventDefault(), c(`${h}/${E.path}`, {
			body: Object.fromEntries(new FormData(e.currentTarget)),
			done: E.done,
			onDone: O
		});
	}, P = async (e) => {
		e.preventDefault();
		let t = Object.fromEntries(new FormData(e.currentTarget)), n = window.open("", "_blank");
		n && (n.opener = null), await c(`${h}/law-entry`, {
			body: t,
			done: "Entrada registrada. Continue na aba do Fokus Law.",
			onDone: ({ url: e }) => {
				n ? n.location.replace(e) : location.assign(e);
			}
		}) ? O() : n?.close();
	};
	return /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsxs)(o, {
		id: "team-ticket-title",
		title: S.code,
		subtitle: S.subject,
		action: /* @__PURE__ */ (0, j.jsx)(s, {
			value: S.status,
			labels: D
		}),
		children: [
			/* @__PURE__ */ (0, j.jsxs)("dl", {
				className: "backoffice-facts team-facts",
				children: [
					/* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: "Empresa" }), /* @__PURE__ */ (0, j.jsx)("dd", { children: /* @__PURE__ */ (0, j.jsx)(f, {
						context: e,
						page: "company-record",
						href: "/backoffice/empresa",
						search: `?id=${encodeURIComponent(S.company.id)}`,
						className: "backoffice-link",
						children: S.company.name
					}) })] }),
					/* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: "Unidade" }), /* @__PURE__ */ (0, j.jsxs)("dd", { children: [S.unit?.name ?? "Nenhuma", S.unit && !S.unit.linked && /* @__PURE__ */ (0, j.jsx)("span", { children: "Sem ligação com o Law" })] })] }),
					/* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: "Aberto" }), /* @__PURE__ */ (0, j.jsxs)("dd", { children: [i(S.opened_at), S.opened_by && /* @__PURE__ */ (0, j.jsxs)("span", { children: ["Por ", S.opened_by] })] })] }),
					S.resolved_at && /* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: "Resolvido" }), /* @__PURE__ */ (0, j.jsxs)("dd", { children: [i(S.resolved_at), S.resolved_by && /* @__PURE__ */ (0, j.jsxs)("span", { children: ["Por ", S.resolved_by] })] })] })
				]
			}),
			S.details && /* @__PURE__ */ (0, j.jsx)("p", {
				className: "team-text",
				children: S.details
			}),
			S.resolution && /* @__PURE__ */ (0, j.jsxs)("p", {
				className: "team-text",
				children: [
					/* @__PURE__ */ (0, j.jsx)("strong", { children: "Solução:" }),
					" ",
					S.resolution
				]
			}),
			/* @__PURE__ */ (0, j.jsxs)("div", {
				className: "team-actions",
				children: [T && /* @__PURE__ */ (0, j.jsx)("button", {
					className: "fs-btn fs-btn-primary",
					id: "team-ticket-enter",
					type: "button",
					"aria-expanded": p,
					onClick: () => A("enter"),
					children: "Entrar no Law"
				}), /* @__PURE__ */ (0, j.jsx)("button", {
					className: "fs-btn fs-btn-outline-primary",
					id: "team-ticket-move",
					type: "button",
					"aria-expanded": b,
					onClick: () => A("move"),
					children: E.open
				})]
			}),
			T && p && /* @__PURE__ */ (0, j.jsxs)("form", {
				className: "team-form",
				"aria-label": `Entrar no Law pelo ${S.code}`,
				onSubmit: (e) => void P(e),
				children: [
					/* @__PURE__ */ (0, j.jsxs)("p", { children: [
						"Você entra em ",
						S.unit?.name,
						" por 30 minutos, sem renovar, só para tarefas e modelos. Processos sigilosos não ficam visíveis. O Law pede sua senha e o segundo fator, e a entrada fica registrada nos dois sistemas."
					] }),
					/* @__PURE__ */ (0, j.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "team-ticket-reason",
						children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Motivo" }), /* @__PURE__ */ (0, j.jsx)("textarea", {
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
					/* @__PURE__ */ (0, j.jsxs)("div", {
						className: "team-actions",
						children: [/* @__PURE__ */ (0, j.jsx)("button", {
							className: "fs-btn fs-btn-primary",
							type: "submit",
							disabled: n,
							children: n ? "Enviando…" : "Confirmar e entrar"
						}), /* @__PURE__ */ (0, j.jsx)("button", {
							className: "fs-btn fs-btn-outline-primary",
							type: "button",
							onClick: () => M("team-ticket-enter"),
							children: "Cancelar"
						})]
					})
				]
			}),
			b && /* @__PURE__ */ (0, j.jsxs)("form", {
				className: "team-form",
				"aria-label": E.open,
				onSubmit: N,
				children: [/* @__PURE__ */ (0, j.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "team-ticket-note",
					children: [/* @__PURE__ */ (0, j.jsx)("span", { children: E.label }), /* @__PURE__ */ (0, j.jsx)("textarea", {
						className: "fs-form-control",
						id: "team-ticket-note",
						name: E.name,
						rows: 3,
						minLength: 5,
						maxLength: 1e3,
						placeholder: "Fica no histórico do chamado",
						autoFocus: !0,
						required: !0
					})]
				}), /* @__PURE__ */ (0, j.jsxs)("div", {
					className: "team-actions",
					children: [/* @__PURE__ */ (0, j.jsx)("button", {
						className: "fs-btn fs-btn-primary",
						type: "submit",
						disabled: n,
						children: n ? "Enviando…" : E.submit
					}), /* @__PURE__ */ (0, j.jsx)("button", {
						className: "fs-btn fs-btn-outline-primary",
						type: "button",
						onClick: () => M("team-ticket-move"),
						children: "Cancelar"
					})]
				})]
			})
		]
	}), /* @__PURE__ */ (0, j.jsx)(o, {
		id: "team-ticket-history",
		title: "Histórico do chamado",
		children: C.length === 0 ? /* @__PURE__ */ (0, j.jsx)(r, { children: "Nada registrado ainda." }) : /* @__PURE__ */ (0, j.jsx)("ul", {
			className: "backoffice-timeline",
			children: C.map(({ id: e, action: t, actor_name: n, reason: r, created_at: a }) => /* @__PURE__ */ (0, j.jsxs)("li", { children: [/* @__PURE__ */ (0, j.jsx)("time", {
				dateTime: a,
				children: i(a)
			}), /* @__PURE__ */ (0, j.jsxs)("div", { children: [
				/* @__PURE__ */ (0, j.jsx)("strong", { children: k(t) }),
				n && /* @__PURE__ */ (0, j.jsxs)("span", { children: ["Por ", n] }),
				r && /* @__PURE__ */ (0, j.jsx)("span", { children: r })
			] })] }, e))
		})
	})] });
}
// resources/js/backoffice/team/support.tsx
var J = ({ unit: e, law_entries: t }, { account: n, limit: r }) => e ? e.linked ? n ? t === null || r === null ? "O Law não informou" : `${t} de ${r}` : "Sem conta no Law" : "Sem ligação com o Law" : "Sem unidade", Y = ({ status: e, unit: t, law_entries: n }, { account: r, limit: i }) => e === "aberto" && r && !!t?.linked && (n === null || i === null || n < i);
function X({ context: e }) {
	let t = (0, v.useRef)(new URLSearchParams(location.search)).current, [n, i] = (0, v.useState)("aberto"), [s, l] = (0, v.useState)(1), { data: m, error: h, loading: y, retry: b } = u(e, `/backoffice/support/tickets?${new URLSearchParams({
		status: n,
		page: String(s)
	})}`, "Não foi possível carregar os chamados."), x = g(e, b, "a lista de chamados"), [S, C] = (0, v.useState)(() => Number(t.get("chamado")) || null), [w, T] = (0, v.useState)(() => t.has("chamado") && t.has("entrar")), [E, D] = (0, v.useState)(() => t.has("empresa") && (t.has("entrar") ? "entry" : "ticket")), O = (0, v.useRef)(null), k = (0, v.useRef)(!1);
	(0, v.useEffect)(() => {
		k.current && !w && document.getElementById("team-ticket-title")?.focus(), k.current = !1;
	}, [S, w]);
	let A = (e, t = !1) => {
		history.replaceState(history.state, "", `${location.pathname}?${new URLSearchParams({ chamado: String(e) })}`), k.current = !0, C(e), T(t), e === S && !t && document.getElementById("team-ticket-title")?.focus();
	}, M = () => {
		D(!1), O.current?.focus();
	}, N = (e) => {
		D(!1), i("aberto"), l(1), A(e, E === "entry");
	}, P = m?.law, F = m?.data.find(({ id: e }) => e === S);
	return /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [
		/* @__PURE__ */ (0, j.jsx)(c, {
			context: e,
			title: "Suporte",
			description: "Chamados, entradas no Law e pedidos de recuperação do segundo fator.",
			children: /* @__PURE__ */ (0, j.jsxs)("button", {
				ref: O,
				className: "fs-btn fs-btn-primary",
				id: "ticket-open",
				type: "button",
				"aria-expanded": E !== !1,
				onClick: () => {
					x.clear(), D("ticket");
				},
				children: [/* @__PURE__ */ (0, j.jsx)("img", {
					src: "/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png",
					alt: ""
				}), "Abrir chamado"]
			})
		}),
		x.notice && /* @__PURE__ */ (0, j.jsx)(d, { ...x.notice }),
		E && /* @__PURE__ */ (0, j.jsx)(K, {
			context: e,
			companyId: t.get("empresa") ?? "",
			unitId: t.get("unidade") ?? "",
			entry: E === "entry",
			action: x,
			onCreated: N,
			onCancel: M
		}),
		P && !P.account && e.permissions.has("platform.law_support") && /* @__PURE__ */ (0, j.jsxs)("div", {
			className: "team-notice",
			children: [/* @__PURE__ */ (0, j.jsx)("p", { children: "Sua conta não tem uma conta de suporte no Law. Sem ela, você registra e resolve chamados, mas não entra nas unidades." }), e.permissions.has("platform.security.manage") && /* @__PURE__ */ (0, j.jsx)(f, {
				context: e,
				page: "team-admins",
				href: "/backoffice/administradores",
				search: e.admin ? `?conta=${encodeURIComponent(e.admin.id)}` : "",
				className: "backoffice-link",
				children: "Vincular em Administradores"
			})]
		}),
		/* @__PURE__ */ (0, j.jsxs)(o, {
			id: "team-tickets-title",
			title: "Chamados",
			subtitle: "Abra um chamado para ver o que foi feito, entrar na unidade ou registrar a solução.",
			action: /* @__PURE__ */ (0, j.jsxs)("label", {
				className: "backoffice-field team-filter",
				htmlFor: "team-ticket-status",
				children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Situação" }), /* @__PURE__ */ (0, j.jsxs)("select", {
					className: "fs-form-select",
					id: "team-ticket-status",
					value: n,
					onChange: (e) => {
						i(e.target.value), l(1);
					},
					children: [/* @__PURE__ */ (0, j.jsx)("option", {
						value: "aberto",
						children: "Abertos"
					}), /* @__PURE__ */ (0, j.jsx)("option", {
						value: "resolvido",
						children: "Resolvidos"
					})]
				})]
			}),
			children: [h ? /* @__PURE__ */ (0, j.jsx)(a, {
				message: h,
				onRetry: b
			}) : !m || !P ? /* @__PURE__ */ (0, j.jsx)("p", {
				className: "backoffice-list-note",
				role: "status",
				children: "Carregando…"
			}) : m.data.length === 0 ? /* @__PURE__ */ (0, j.jsx)(r, { children: n === "aberto" ? "Nenhum chamado aberto." : "Nenhum chamado resolvido." }) : /* @__PURE__ */ (0, j.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				"aria-busy": y,
				children: /* @__PURE__ */ (0, j.jsxs)("table", {
					className: "fs-table fs-table-records fs-table-hover",
					"aria-labelledby": "team-tickets-title",
					children: [/* @__PURE__ */ (0, j.jsx)("thead", { children: /* @__PURE__ */ (0, j.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, j.jsx)("th", {
							className: "backoffice-col--primary",
							scope: "col",
							children: "Chamado"
						}),
						/* @__PURE__ */ (0, j.jsx)("th", {
							scope: "col",
							children: "Unidade"
						}),
						/* @__PURE__ */ (0, j.jsx)("th", {
							scope: "col",
							children: n === "aberto" ? "Aberto em" : "Resolvido em"
						}),
						n === "aberto" && /* @__PURE__ */ (0, j.jsx)("th", {
							scope: "col",
							children: "Suas entradas no Law"
						}),
						n === "aberto" && /* @__PURE__ */ (0, j.jsx)("th", {
							className: "backoffice-col--action",
							scope: "col",
							children: /* @__PURE__ */ (0, j.jsx)("span", {
								className: "fs-u-visually-hidden",
								children: "Ações"
							})
						})
					] }) }), /* @__PURE__ */ (0, j.jsx)("tbody", { children: m.data.map((e) => /* @__PURE__ */ (0, j.jsxs)("tr", {
						"data-selected": e.id === S || void 0,
						children: [
							/* @__PURE__ */ (0, j.jsxs)("th", {
								className: "backoffice-col--primary",
								scope: "row",
								"data-label": "Chamado",
								children: [/* @__PURE__ */ (0, j.jsx)("button", {
									className: "backoffice-link",
									type: "button",
									"aria-pressed": e.id === S,
									onClick: () => {
										x.clear(), A(e.id);
									},
									children: e.code
								}), /* @__PURE__ */ (0, j.jsx)("small", { children: e.subject })]
							}),
							/* @__PURE__ */ (0, j.jsxs)("td", {
								"data-label": "Unidade",
								children: [e.unit?.name ?? "Nenhuma", /* @__PURE__ */ (0, j.jsx)("small", { children: e.company.name })]
							}),
							/* @__PURE__ */ (0, j.jsx)("td", {
								"data-label": n === "aberto" ? "Aberto em" : "Resolvido em",
								children: p(e.resolved_at ?? e.opened_at)
							}),
							n === "aberto" && /* @__PURE__ */ (0, j.jsx)("td", {
								"data-label": "Suas entradas no Law",
								children: J(e, P)
							}),
							n === "aberto" && /* @__PURE__ */ (0, j.jsx)("td", {
								className: "backoffice-col--action",
								"data-label": "Ações",
								children: Y(e, P) && /* @__PURE__ */ (0, j.jsx)("button", {
									className: "backoffice-link",
									type: "button",
									"aria-label": `Entrar no Law pelo ${e.code}`,
									onClick: () => {
										x.clear(), A(e.id, !0);
									},
									children: "Entrar no Law"
								})
							})
						]
					}, e.id)) })]
				})
			}), m && /* @__PURE__ */ (0, j.jsx)(_, {
				label: "Páginas de chamados",
				meta: m.meta,
				loading: y,
				onPage: l
			})]
		}),
		S && /* @__PURE__ */ (0, j.jsx)(q, {
			context: e,
			id: S,
			action: x,
			canEnter: !!P?.account && (!F || !P || Y(F, P)),
			entering: w,
			onEntering: T
		}, S),
		/* @__PURE__ */ (0, j.jsx)(G, { context: e })
	] });
}
// resources/js/backoffice/team/index.tsx
var Z = {
	"team-support": X,
	"team-admins": z,
	"team-roles": H,
	"team-sessions": W
};
function Q(e, t) {
	let n = e.querySelector("[data-team]"), r = Z[t.page];
	if (!n || !r) throw Error("A área Equipe e acessos não encontrou a página pedida.");
	let i = (0, y.createRoot)(n);
	return i.render(/* @__PURE__ */ (0, j.jsx)(r, { context: t })), () => i.unmount();
}
export { Q as mount };
