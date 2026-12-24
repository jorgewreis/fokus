import { a as e, b as t, f as n, g as r, h as i, i as a, l as o, m as s, n as c, o as l, r as u, t as d, u as f, v as p, y as m } from "./react-shared--t8ZLAtA.js";
// resources/js/backoffice/team/format.ts
var h = t(), g = m(), _ = {
	superadministrador: "Superadministrador",
	administrador_comercial: "Administrador comercial"
}, v = (e) => e ? _[e] ?? p(e) : "Sem papel", y = {
	ativo: ["Ativo", "success"],
	convite_enviado: ["Convite enviado", "info"],
	convite_vencido: ["Convite vencido", "warning"],
	suspenso: ["Suspenso", "warning"],
	bloqueado: ["Bloqueado", "warning"],
	bloqueio_temporario: ["Bloqueado por tentativas", "warning"],
	desativado: ["Desativado", "secondary"]
}, b = ({ status: e, awaiting_activation: t, invitation_expires_at: n }) => t ? n && new Date(n) > /* @__PURE__ */ new Date() ? "convite_enviado" : "convite_vencido" : e, x = {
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
}, S = (e) => x[e] ?? p(e.replace(/^[a-z]+\./, "")), C = (e) => e.endsWith("_viewed"), w = [
	[/Edg/, "Edge"],
	[/OPR\//, "Opera"],
	[/Firefox|FxiOS/, "Firefox"],
	[/Chrome|CriOS/, "Chrome"],
	[/Safari/, "Safari"]
], T = [
	[/iPhone/, "iPhone"],
	[/iPad/, "iPad"],
	[/Android/, "Android"],
	[/Windows/, "Windows"],
	[/Mac OS X|Macintosh/, "Mac"],
	[/Linux/, "Linux"]
], E = (e, t) => e.find(([e]) => e.test(t))?.[1], D = (e) => {
	let [t, n] = [E(w, e ?? ""), E(T, e ?? "")];
	return !t && !n ? "Aparelho não identificado" : [t ?? "Navegador não identificado", n && `no ${n}`].filter(Boolean).join(" ");
}, O = [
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
], k = !1;
function A(e, t) {
	let [n, r] = (0, h.useState)(!1), [i, a] = (0, h.useState)(null);
	return {
		busy: n,
		notice: i,
		run: async (n, { method: i = "POST", body: o, done: s }) => {
			if (k) return a({
				tone: "danger",
				text: "Há uma alteração em andamento. Aguarde o resultado antes de enviar outra."
			}), !1;
			k = !0, r(!0), a(null);
			try {
				let { message: r } = await e.api.request(n, {
					method: i,
					body: o
				});
				return !e.signal.aborted && (a({
					tone: "success",
					text: r ?? s
				}), t(), !0);
			} catch (n) {
				if (e.signal.aborted) return !1;
				let r = n.status, i = r && r < 500 && r !== 408;
				return a({
					tone: "danger",
					text: i ? d(n, "O servidor recusou a alteração.") : "Não houve confirmação do servidor. Antes de tentar de novo, confira a situação da conta."
				}), i || t(), !1;
			} finally {
				k = !1, e.signal.aborted || r(!1);
			}
		},
		clear: () => a(null)
	};
}
// resources/js/backoffice/team/law-support.tsx
var j = n();
function M({ context: t, adminId: n, support: r, onChange: a }) {
	let s = `/backoffice/directory/platform-admins/${encodeURIComponent(n)}/law-support`, { busy: c, notice: l, run: d } = A(t, a), [f, p] = (0, h.useState)(!1), m = async ({ id: e }) => {
		await d(s, {
			method: "PUT",
			body: { user_id: e },
			done: "Conta vinculada."
		}) && (p(!1), document.getElementById("team-law-title")?.focus());
	}, g = async () => {
		await window.BackofficeDialog.confirm({
			title: "Desvincular a conta do Law?",
			message: "A pessoa deixa de entrar como suporte nas unidades, e a sessão de suporte aberta no Law é encerrada.",
			confirmText: "Desvincular"
		}) && await d(s, {
			method: "DELETE",
			done: "Vínculo removido."
		}) && document.getElementById("team-law-title")?.focus();
	};
	return /* @__PURE__ */ (0, j.jsxs)(o, {
		id: "team-law-title",
		title: "Suporte no Fokus Law",
		subtitle: "A conta com que esta pessoa entra nas unidades para atender um chamado.",
		children: [l && /* @__PURE__ */ (0, j.jsx)(u, { ...l }), r.linked && r.account ? /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsxs)("dl", {
			className: "backoffice-facts",
			children: [/* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: "Conta" }), /* @__PURE__ */ (0, j.jsxs)("dd", { children: [r.account.name, /* @__PURE__ */ (0, j.jsx)("span", { children: r.account.email })] })] }), /* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: "Segundo fator" }), /* @__PURE__ */ (0, j.jsx)("dd", { children: r.account.totp_enabled_at ? `Ativo desde ${i(r.account.totp_enabled_at)}` : "Não cadastrado" })] })]
		}), /* @__PURE__ */ (0, j.jsx)("div", {
			className: "team-actions",
			children: /* @__PURE__ */ (0, j.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				disabled: c,
				onClick: () => void g(),
				children: "Desvincular"
			})
		})] }) : f ? /* @__PURE__ */ (0, j.jsx)(N, {
			context: t,
			base: s,
			busy: c,
			onChoose: (e) => void m(e),
			onCancel: () => p(!1)
		}) : /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsx)(e, { children: "Sem conta vinculada, esta pessoa não entra como suporte nas unidades do Law." }), /* @__PURE__ */ (0, j.jsx)("div", {
			className: "team-actions",
			children: /* @__PURE__ */ (0, j.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				onClick: () => p(!0),
				children: "Vincular uma conta"
			})
		})] })]
	});
}
function N({ context: e, base: t, busy: n, onChoose: r, onCancel: i }) {
	let [a, o] = (0, h.useState)(""), { data: s, error: u, retry: d } = c(e, `${t}/candidates?${new URLSearchParams({ q: (0, h.useDeferredValue)(a.trim()) })}`, "Não foi possível buscar as contas.");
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
					value: a,
					onChange: (e) => o(e.target.value),
					autoFocus: !0
				})]
			}),
			u ? /* @__PURE__ */ (0, j.jsx)(l, {
				message: u,
				onRetry: d
			}) : s && (s.data.length === 0 ? /* @__PURE__ */ (0, j.jsx)("p", { children: "Nenhuma conta disponível. Ela precisa estar ativa, com e-mail confirmado, segundo fator cadastrado e sem outro vínculo." }) : /* @__PURE__ */ (0, j.jsx)("ul", {
				className: "backoffice-entries",
				children: s.data.map((e) => /* @__PURE__ */ (0, j.jsxs)("li", { children: [/* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("strong", { children: e.name }), /* @__PURE__ */ (0, j.jsx)("span", { children: e.email })] }), /* @__PURE__ */ (0, j.jsx)("button", {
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
	let i = `/backoffice/admins/${encodeURIComponent(t.id)}`, a = c(e, `/backoffice/directory/users/plataforma/${encodeURIComponent(t.id)}`, "Não foi possível carregar a conta."), s = c(e, `${i}/security-events`, "Não foi possível carregar os eventos."), d = () => {
		n(), a.retry(), s.retry();
	}, { busy: p, notice: m, run: g, clear: _ } = A(e, d), [x, S] = (0, h.useState)(null), C = (e) => {
		_(), S(e === x ? null : e);
	}, w = () => {
		document.getElementById(`team-action-${x}`)?.focus(), _(), S(null);
	}, T = async (e) => {
		if (e.preventDefault(), !x) return;
		let { path: t, method: n, done: r } = P[x];
		await g(`${i}/${t}`, {
			method: n,
			body: Object.fromEntries(new FormData(e.currentTarget)),
			done: r
		}) && (S(null), document.getElementById("team-admin-title")?.focus());
	}, E = x && P[x], D = a.data;
	return /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsxs)(o, {
		id: "team-admin-title",
		title: t.name,
		subtitle: v(t.role),
		action: /* @__PURE__ */ (0, j.jsx)(f, {
			value: b(t),
			labels: y
		}),
		children: [
			m && /* @__PURE__ */ (0, j.jsx)(u, { ...m }),
			a.error ? /* @__PURE__ */ (0, j.jsx)(l, {
				message: a.error,
				onRetry: a.retry
			}) : /* @__PURE__ */ (0, j.jsxs)("dl", {
				className: "backoffice-facts team-facts",
				children: [
					/* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: "E-mail" }), /* @__PURE__ */ (0, j.jsxs)("dd", { children: [D?.email ?? t.email, D?.pending_email && /* @__PURE__ */ (0, j.jsxs)("span", { children: ["Aguarda confirmação: ", D.pending_email] })] })] }),
					/* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: "Autenticador" }), /* @__PURE__ */ (0, j.jsx)("dd", { children: t.mfa_enabled ? "Cadastrado" : "Cadastra no próximo acesso" })] }),
					/* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: "Último acesso" }), /* @__PURE__ */ (0, j.jsx)("dd", { children: t.last_login_at ? r(t.last_login_at) : "Nunca entrou" })] }),
					t.awaiting_activation && /* @__PURE__ */ (0, j.jsxs)("div", { children: [/* @__PURE__ */ (0, j.jsx)("dt", { children: "Convite" }), /* @__PURE__ */ (0, j.jsx)("dd", { children: t.invitation_expires_at ? `${b(t) === "convite_enviado" ? "Vale até" : "Venceu em"} ${r(t.invitation_expires_at)}` : "Vencido" })] })
				]
			}),
			/* @__PURE__ */ (0, j.jsxs)("div", {
				className: "team-actions",
				children: [
					t.awaiting_activation && /* @__PURE__ */ (0, j.jsx)("button", {
						className: "fs-btn fs-btn-primary",
						type: "button",
						disabled: p,
						onClick: () => void g(`${i}/invitation`, { done: "Convite enviado." }),
						children: "Reenviar convite"
					}),
					F(t).map((e) => /* @__PURE__ */ (0, j.jsx)("button", {
						className: "fs-btn fs-btn-outline-primary",
						id: `team-action-${e}`,
						type: "button",
						"aria-expanded": e === x,
						disabled: e === "edit" && !D,
						onClick: () => C(e),
						children: P[e].open
					}, e)),
					t.is_self && /* @__PURE__ */ (0, j.jsx)("p", { children: "O papel, o bloqueio e a desativação da sua conta ficam com outro superadministrador." })
				]
			}),
			x && E && /* @__PURE__ */ (0, j.jsxs)("form", {
				className: "team-form",
				"aria-label": E.open,
				onSubmit: (e) => void T(e),
				children: [
					/* @__PURE__ */ (0, j.jsx)("p", { children: E.effect }),
					x === "edit" && D && /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "team-edit-name",
						children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Nome" }), /* @__PURE__ */ (0, j.jsx)("input", {
							className: "fs-form-control",
							id: "team-edit-name",
							name: "name",
							maxLength: 255,
							defaultValue: D.name,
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
							defaultValue: D.pending_email ?? D.email,
							required: !0
						})]
					})] }),
					x === "role" && /* @__PURE__ */ (0, j.jsx)(B, {
						id: "team-edit-role",
						value: t.role ?? "",
						autoFocus: !0
					}),
					x !== "edit" && /* @__PURE__ */ (0, j.jsxs)("label", {
						className: "backoffice-field",
						htmlFor: "team-reason",
						children: [/* @__PURE__ */ (0, j.jsx)("span", { children: "Motivo" }), /* @__PURE__ */ (0, j.jsx)("textarea", {
							className: "fs-form-control",
							id: "team-reason",
							name: "reason",
							rows: 3,
							maxLength: 1e3,
							placeholder: "Fica registrado na auditoria",
							autoFocus: x !== "role",
							required: !0
						})]
					}),
					/* @__PURE__ */ (0, j.jsxs)("div", {
						className: "team-actions",
						children: [/* @__PURE__ */ (0, j.jsx)("button", {
							className: `fs-btn ${E.danger ? "fs-btn-danger" : "fs-btn-primary"}`,
							type: "submit",
							disabled: p,
							children: p ? "Enviando…" : E.submit
						}), /* @__PURE__ */ (0, j.jsx)("button", {
							className: "fs-btn fs-btn-outline-primary",
							type: "button",
							onClick: w,
							children: "Cancelar"
						})]
					})
				]
			}, x)
		]
	}), /* @__PURE__ */ (0, j.jsxs)("div", {
		className: "backoffice-columns",
		children: [/* @__PURE__ */ (0, j.jsx)(L, { ...s }), D && t.status !== "desativado" && !t.awaiting_activation && /* @__PURE__ */ (0, j.jsx)(M, {
			context: e,
			adminId: t.id,
			support: D.law_support,
			onChange: d
		})]
	})] });
}
function L({ data: t, error: n, retry: i }) {
	let [a, s] = (0, h.useState)(!1), c = t?.events.filter(({ action: e }) => !C(e)) ?? [], u = a ? c : c.slice(0, 10);
	return /* @__PURE__ */ (0, j.jsxs)(o, {
		id: "team-events-title",
		title: "Eventos de segurança",
		subtitle: "Entradas, recusas e alterações desta conta.",
		children: [n ? /* @__PURE__ */ (0, j.jsx)(l, {
			message: n,
			onRetry: i
		}) : t ? c.length === 0 ? /* @__PURE__ */ (0, j.jsx)(e, { children: "Nenhum evento registrado." }) : /* @__PURE__ */ (0, j.jsx)("ul", {
			className: "backoffice-timeline",
			children: u.map(({ id: e, action: t, created_at: n, actor_name: i, reason: a }) => /* @__PURE__ */ (0, j.jsxs)("li", { children: [/* @__PURE__ */ (0, j.jsx)("time", {
				dateTime: R(n),
				children: r(R(n))
			}), /* @__PURE__ */ (0, j.jsxs)("div", { children: [
				/* @__PURE__ */ (0, j.jsx)("strong", { children: S(t) }),
				i && /* @__PURE__ */ (0, j.jsxs)("span", { children: ["Por ", i] }),
				a && /* @__PURE__ */ (0, j.jsx)("span", { children: a })
			] })] }, e))
		}) : /* @__PURE__ */ (0, j.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		}), c.length > u.length && /* @__PURE__ */ (0, j.jsx)("div", {
			className: "team-actions",
			children: /* @__PURE__ */ (0, j.jsxs)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				onClick: () => s(!0),
				children: ["Ver mais ", c.length - u.length]
			})
		})]
	});
}
var R = (e) => /[zZ]|[+-]\d\d:\d\d$/.test(e) ? e : `${e.replace(" ", "T")}Z`;
// resources/js/backoffice/team/admins.tsx
function z({ context: e }) {
	let { data: t, error: n, loading: r, retry: i } = c(e, "/backoffice/admins", "Não foi possível carregar os administradores."), { busy: s, notice: d, run: f, clear: p } = A(e, i), [m, g] = (0, h.useState)(() => new URLSearchParams(location.search).get("conta")), [_, v] = (0, h.useState)(!1), y = (0, h.useRef)(null), b = (0, h.useRef)(!1);
	(0, h.useEffect)(() => {
		b.current && document.getElementById("team-admin-title")?.focus(), b.current = !1;
	}, [m]);
	let x = (e) => {
		history.replaceState(history.state, "", `${location.pathname}?${new URLSearchParams({ conta: e })}`), b.current = !0, p(), g(e), e === m && document.getElementById("team-admin-title")?.focus();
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
	return /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [
		/* @__PURE__ */ (0, j.jsx)(a, {
			context: e,
			area: "Equipe e acessos",
			title: "Administradores",
			description: "Quem da equipe entra no backoffice, com que papel e com quais proteções.",
			children: /* @__PURE__ */ (0, j.jsxs)("button", {
				ref: y,
				className: "fs-btn fs-btn-primary",
				id: "admin-invite",
				type: "button",
				"aria-expanded": _,
				onClick: () => {
					p(), v(!0);
				},
				children: [/* @__PURE__ */ (0, j.jsx)("img", {
					src: "/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png",
					alt: ""
				}), "Convidar administrador"]
			})
		}),
		d && /* @__PURE__ */ (0, j.jsx)(u, { ...d }),
		_ && /* @__PURE__ */ (0, j.jsx)(o, {
			id: "team-invite-title",
			title: "Convidar administrador",
			subtitle: "A pessoa recebe um link válido por 24 horas para criar a senha. No primeiro acesso, cadastra o autenticador.",
			children: /* @__PURE__ */ (0, j.jsxs)("form", {
				className: "team-form",
				"aria-labelledby": "team-invite-title",
				onSubmit: (e) => void C(e),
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
							onClick: S,
							children: "Cancelar"
						})]
					})
				]
			})
		}),
		n ? /* @__PURE__ */ (0, j.jsx)(l, {
			message: n,
			onRetry: i
		}) : t ? /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsx)(V, {
			admins: t.admins,
			loading: r,
			selected: m,
			onSelect: x
		}), w && /* @__PURE__ */ (0, j.jsx)(I, {
			context: e,
			admin: w,
			onChange: i
		}, w.id)] }) : /* @__PURE__ */ (0, j.jsx)("p", {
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
			children: Object.entries(_).map(([e, t]) => /* @__PURE__ */ (0, j.jsx)("option", {
				value: e,
				children: t
			}, e))
		})]
	});
}
function V({ admins: e, loading: t, selected: n, onSelect: i }) {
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
								onClick: () => i(e.id),
								children: e.name
							}), /* @__PURE__ */ (0, j.jsx)("small", { children: e.is_self ? "Você" : e.email })]
						}),
						/* @__PURE__ */ (0, j.jsx)("td", {
							"data-label": "Papel",
							children: v(e.role)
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
							children: e.last_login_at ? r(e.last_login_at) : /* @__PURE__ */ (0, j.jsx)("span", {
								className: "team-muted",
								children: "Nunca entrou"
							})
						}),
						/* @__PURE__ */ (0, j.jsx)("td", {
							className: "backoffice-col--status",
							"data-label": "Situação",
							children: /* @__PURE__ */ (0, j.jsx)(f, {
								value: b(e),
								labels: y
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
	let { data: t, error: n, retry: r } = c(e, "/backoffice/admins/roles", "Não foi possível carregar os papéis.");
	return /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [/* @__PURE__ */ (0, j.jsx)(a, {
		context: e,
		area: "Equipe e acessos",
		title: "Papéis",
		description: "O que cada papel pode consultar e fazer no backoffice."
	}), n ? /* @__PURE__ */ (0, j.jsx)(l, {
		message: n,
		onRetry: r
	}) : t ? /* @__PURE__ */ (0, j.jsx)(U, { ...t }) : /* @__PURE__ */ (0, j.jsx)("p", {
		className: "backoffice-list-note",
		role: "status",
		children: "Carregando…"
	})] });
}
function U({ roles: e, permissions: t }) {
	let n = new Set(O.flatMap(([, e]) => Object.keys(e))), r = new Map(t.map((e) => [e.code, e.roles])), i = [...O.map(([e, t]) => ({
		name: e,
		items: Object.entries(t).filter(([e]) => r.has(e))
	})), {
		name: "Outras",
		items: t.filter(({ code: e }) => !n.has(e)).map(({ code: e, name: t }) => [e, t])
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
				}), e.map(({ code: e, name: t, admins: n }) => /* @__PURE__ */ (0, j.jsxs)("th", {
					scope: "col",
					children: [t, /* @__PURE__ */ (0, j.jsx)("small", { children: s(n, "conta", "contas") })]
				}, e))] }) }), /* @__PURE__ */ (0, j.jsx)("tbody", { children: i.map(({ name: t, items: n }) => /* @__PURE__ */ (0, j.jsxs)(h.Fragment, { children: [/* @__PURE__ */ (0, j.jsx)("tr", {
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
					let n = r.get(t)?.includes(e.code) ?? !1;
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
	let { data: t, error: n, loading: i, retry: d } = c(e, "/backoffice/admins/sessions", "Não foi possível carregar as sessões."), { busy: f, notice: p, run: m } = A(e, d), h = async ({ id: e, admin: t }) => {
		await window.BackofficeDialog.confirm({
			title: `Encerrar a sessão de ${t.name}?`,
			message: "O navegador sai do backoffice no próximo clique. Para impedir uma nova entrada, bloqueie a conta em Administradores.",
			confirmText: "Encerrar sessão"
		}) && await m(`/backoffice/admins/sessions/${encodeURIComponent(e)}/end`, { done: "Sessão encerrada." }) && document.getElementById("team-sessions-title")?.focus();
	}, g = new Set(t?.data.map(({ admin: e }) => e.id)).size;
	return /* @__PURE__ */ (0, j.jsxs)(j.Fragment, { children: [
		/* @__PURE__ */ (0, j.jsx)(a, {
			context: e,
			area: "Equipe e acessos",
			title: "Sessões",
			description: "Quem está conectado ao backoffice, de onde e desde quando."
		}),
		p && /* @__PURE__ */ (0, j.jsx)(u, { ...p }),
		n ? /* @__PURE__ */ (0, j.jsx)(l, {
			message: n,
			onRetry: d
		}) : t ? /* @__PURE__ */ (0, j.jsx)(o, {
			id: "team-sessions-title",
			title: "Sessões abertas",
			subtitle: `${s(t.data.length, "sessão", "sessões")} de ${s(g, "pessoa", "pessoas")}. Sem uso, a sessão se encerra sozinha.`,
			children: /* @__PURE__ */ (0, j.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				"aria-busy": i,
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
							children: [/* @__PURE__ */ (0, j.jsx)("strong", { children: e.admin.name }), /* @__PURE__ */ (0, j.jsx)("small", { children: v(e.admin.role) })]
						}),
						/* @__PURE__ */ (0, j.jsxs)("td", {
							"data-label": "Aparelho",
							children: [D(e.user_agent), e.ip_address && /* @__PURE__ */ (0, j.jsxs)("small", { children: ["IP ", e.ip_address] })]
						}),
						/* @__PURE__ */ (0, j.jsx)("td", {
							"data-label": "Entrada",
							children: r(e.started_at)
						}),
						/* @__PURE__ */ (0, j.jsx)("td", {
							"data-label": "Última atividade",
							children: r(e.last_seen_at)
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
								onClick: () => void h(e),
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
// resources/js/backoffice/team/index.tsx
var G = {
	"team-admins": z,
	"team-roles": H,
	"team-sessions": W
};
function K(e, t) {
	let n = e.querySelector("[data-team]"), r = G[t.page];
	if (!n || !r) throw Error("A área Equipe e acessos não encontrou a página pedida.");
	let i = (0, g.createRoot)(n);
	return i.render(/* @__PURE__ */ (0, j.jsx)(r, { context: t })), () => i.unmount();
}
export { K as mount };
