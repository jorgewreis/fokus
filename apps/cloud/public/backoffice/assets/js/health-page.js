import { C as e, S as t, a as n, b as r, d as i, g as a, h as o, i as s, l as c, m as l, n as u, p as d, r as f, s as p, u as m, v as h, w as g, x as _, y as v } from "./react-shared-BWFN48VQ.js";
import { t as y } from "./react-shared-DYLYHxjJ.js";
import { t as b } from "./react-shared-DdE0tX5E.js";
// resources/js/backoffice/health/format.ts
var x = e(), S = (e) => {
	let t = Math.max(0, Math.floor((Date.now() - Date.parse(e)) / 6e4));
	return t < 60 ? `${t} min` : t < 2880 ? `${Math.floor(t / 60)} h` : `${Math.floor(t / 1440)} dias`;
}, ee = {
	law_resumo: ["Fokus Law: plano e módulos", "Envio a cada 15 minutos"],
	law_lotacao: ["Fokus Law: lotações", "Envio a cada mudança"],
	mercado_pago: ["Mercado Pago", "Avisos de pagamento"],
	email: ["E-mail", "Convites, códigos e avisos"],
	lead_uso: ["Fokus Lead: uso", "Recebido uma vez por dia"]
}, C = {
	manutencao: "Manutenção programada",
	instabilidade: "Instabilidade",
	comunicado: "Comunicado"
}, te = {
	customer: "Pessoa da empresa",
	anonymous: "Não identificado",
	gateway: "Mercado Pago",
	system: "Rotina do sistema"
}, w = ({ actor: e, actor_type: t }) => e ?? te[t] ?? "Conta removida", ne = {
	scheduler: "Rotina agendada",
	webhook: "Aviso do Mercado Pago",
	cli: "Comando interno",
	http: "Requisição ao servidor"
}, re = {
	billing_checkout_attempt: "Tentativa de cobrança",
	catalog_publication: "Publicação do catálogo",
	company: "Empresa",
	company_membership: "Vínculo com a empresa",
	law_notice: "Aviso no Law",
	law_unit: "Unidade",
	module: "Módulo",
	payment: "Pagamento",
	payment_reconciliation_alert: "Divergência",
	plan: "Plano",
	platform_admin: "Administrador",
	platform_support_session: "Acesso de suporte",
	product: "Produto",
	product_interest: "Interessado",
	refund_request: "Reembolso",
	subscription: "Assinatura",
	support_ticket: "Chamado",
	usage_ingestion_credential: "Credencial de uso",
	user: "Usuário",
	voucher: "Voucher",
	voucher_code_batch: "Lote de códigos"
}, T = (e) => re[e] ?? _(e), E = {
	active: "Ativo",
	amount: "Valor",
	available_standalone: "Vendido separado",
	base_amount: "Valor de base",
	base_name: "Nome base",
	benefit_duration: "Duração do benefício",
	benefit_ends_at: "Fim do benefício",
	capability_codes: "Funções",
	capability_custom_names: "Nomes das funções",
	category: "Categoria",
	code: "Código",
	commercial_content: "Texto comercial",
	commercial_description: "Descrição comercial",
	context_code: "Contexto",
	deactivated_at: "Desativação",
	dependency_ids: "Módulos exigidos",
	description: "Descrição",
	discount_amount: "Desconto",
	discount_type: "Tipo de desconto",
	discount_value: "Valor do desconto",
	display_order: "Ordem de exibição",
	email: "E-mail",
	ends_at: "Fim",
	featured: "Destaque",
	fields: "Campos alterados",
	grace_ends_at: "Fim da tolerância",
	impact: "Alcance",
	incompatibility_ids: "Módulos incompatíveis",
	internal_status: "Situação no Cloud",
	kind: "Tipo",
	law_unit_id: "Unidade",
	legal_name: "Razão social",
	locked_until: "Bloqueio até",
	manual_blocked_at: "Bloqueio pela equipe",
	mercado_pago_status: "Situação no Mercado Pago",
	message: "Texto",
	module_code: "Código do módulo",
	module_ids: "Módulos",
	monthly_amount: "Valor mensal",
	monthly_price: "Preço mensal",
	name: "Nome",
	notes: "Observações",
	origin: "Origem",
	personalizations: "Personalizações",
	plan_id: "Plano",
	price_is_estimate: "Preço estimado",
	product_id: "Produto",
	public_name: "Nome público",
	published_version: "Versão publicada",
	redemption_limit: "Limite de resgates",
	redemption_limit_per_company: "Limite por empresa",
	refund_amount: "Valor do reembolso",
	role: "Papel",
	role_id: "Papel",
	segment: "Segmento",
	segments: "Segmentos",
	starts_at: "Início",
	status: "Situação",
	subscription_id: "Assinatura",
	system: "Sistema",
	technical_description: "Descrição técnica",
	trade_name: "Nome fantasia",
	type: "Tipo"
}, D = (e) => E[e] ?? _(e), ie = /* @__PURE__ */ new Set([
	"amount",
	"base_amount",
	"discount_amount",
	"monthly_amount",
	"monthly_price",
	"refund_amount"
]), ae = {
	true: "Sim",
	false: "Não"
}, O = (e, t) => t ? ie.has(e) && Number.isFinite(Number(t)) ? r(Number(t)) : /^\d{4}-\d\d-\d\dT.+(Z|[+-]\d\d:\d\d)$/.test(t) ? v(t) : ae[t] ?? t : "Vazio", k = d();
function oe({ context: e }) {
	let n = u(e, "/backoffice/health", "Não foi possível carregar a situação dos serviços."), r = u(e, "/backoffice/health/law", "Não foi possível consultar o Fokus Law."), i = u(e, "/backoffice/audit?per_page=5", "Não foi possível carregar a trilha."), a = () => {
		n.retry(), r.retry(), i.retry();
	}, o = y(e, a, "a situação dos envios ao Law"), c = n.loading || r.loading, { data: l } = n, d = async () => {
		await window.BackofficeDialog.confirm({
			title: "Reenviar tudo ao Law?",
			message: "Plano, módulos e lotações de todas as unidades ligadas são enviados de novo, começando pelas que pararam. O Law só atualiza os dados, sem duplicar nada.",
			confirmText: "Reenviar tudo"
		}) && await o.run("/backoffice/health/law-units/resend", { done: se });
	};
	return /* @__PURE__ */ (0, k.jsxs)(k.Fragment, { children: [
		/* @__PURE__ */ (0, k.jsx)(s, {
			context: e,
			area: "Auditoria e saúde",
			title: "Saúde",
			description: "Os serviços ligados à plataforma e o que parou.",
			children: /* @__PURE__ */ (0, k.jsx)("button", {
				className: "fs-btn fs-btn-primary",
				type: "button",
				disabled: c,
				onClick: a,
				children: c ? "Verificando…" : "Verificar agora"
			})
		}),
		o.notice && /* @__PURE__ */ (0, k.jsx)(f, { ...o.notice }),
		l?.scheduler.state === "parado" && l.scheduler.last_run_at && /* @__PURE__ */ (0, k.jsx)(f, {
			tone: "danger",
			text: `O agendador do servidor parou: nenhuma rotina roda desde ${t(l.scheduler.last_run_at)}. Envios ao Law, conciliação e prazos ficam sem atualização até ele voltar.`
		}),
		/* @__PURE__ */ (0, k.jsx)(m, {
			id: "health-services-title",
			title: "Serviços",
			subtitle: l ? `${A(l.services)} Verificado: ${t(l.checked_at)}.` : void 0,
			action: l?.can_resend && /* @__PURE__ */ (0, k.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				disabled: o.busy,
				onClick: () => void d(),
				children: o.busy ? "Reenviando…" : "Reenviar tudo ao Law"
			}),
			children: n.error ? /* @__PURE__ */ (0, k.jsx)(p, {
				message: n.error,
				onRetry: n.retry
			}) : l ? /* @__PURE__ */ (0, k.jsx)("div", {
				className: "fs-table-responsive backoffice-data-table",
				"aria-busy": n.loading,
				children: /* @__PURE__ */ (0, k.jsxs)("table", {
					className: "fs-table fs-table-records fs-table-hover",
					"aria-labelledby": "health-services-title",
					children: [/* @__PURE__ */ (0, k.jsx)(j, {
						first: "Serviço",
						action: !0
					}), /* @__PURE__ */ (0, k.jsxs)("tbody", { children: [/* @__PURE__ */ (0, k.jsx)(le, { law: r }), l.services.map((t) => /* @__PURE__ */ (0, k.jsx)(M, {
						context: e,
						service: t
					}, t.code))] })]
				})
			}) : /* @__PURE__ */ (0, k.jsx)("p", {
				className: "backoffice-list-note",
				role: "status",
				children: "Carregando…"
			})
		}),
		/* @__PURE__ */ (0, k.jsx)(F, {
			context: e,
			law: r
		}),
		l && /* @__PURE__ */ (0, k.jsx)(L, {
			routines: l.routines,
			loading: n.loading
		}),
		/* @__PURE__ */ (0, k.jsx)(R, {
			context: e,
			trail: i
		})
	] });
}
var se = ({ accepted: e, refused: t, remaining: n }) => {
	let r = [
		`${a(e, "unidade atualizada", "unidades atualizadas")} no Law.`,
		t > 0 && `${a(t, "não foi aceita", "não foram aceitas")}: veja quais na tabela abaixo.`,
		n > 0 && `${a(n, "ficou", "ficaram")} para a próxima vez, porque o Law demorou a responder.`
	].filter(Boolean).join(" ");
	return {
		tone: t || n ? "danger" : "success",
		text: r
	};
}, A = (e) => {
	let t = e.filter(({ state: e }) => e === "atencao").length;
	return t === 0 ? "Nenhum pede atenção." : `${a(t, "pede atenção", "pedem atenção")}.`;
}, j = ({ first: e, action: t = !1 }) => /* @__PURE__ */ (0, k.jsx)("thead", { children: /* @__PURE__ */ (0, k.jsxs)("tr", { children: [
	/* @__PURE__ */ (0, k.jsx)("th", {
		className: "backoffice-col--primary",
		scope: "col",
		children: e
	}),
	/* @__PURE__ */ (0, k.jsx)("th", {
		scope: "col",
		children: "Situação"
	}),
	/* @__PURE__ */ (0, k.jsx)("th", {
		scope: "col",
		children: "Último sucesso"
	}),
	/* @__PURE__ */ (0, k.jsx)("th", {
		scope: "col",
		children: "Falhas em 24 h"
	}),
	t && /* @__PURE__ */ (0, k.jsx)("th", {
		className: "backoffice-col--action",
		scope: "col",
		children: /* @__PURE__ */ (0, k.jsx)("span", {
			className: "fs-u-visually-hidden",
			children: "Ações"
		})
	})
] }) }), ce = {
	normal: ["Normal", "success"],
	sem_resposta: ["Sem resposta", "danger"],
	recusado: ["Recusou a consulta", "danger"],
	sem_configuracao: ["Sem configuração", "secondary"],
	sem_unidade: ["Sem uso", "secondary"]
};
function le({ law: { data: e, error: t, loading: n } }) {
	return /* @__PURE__ */ (0, k.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, k.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Serviço",
			children: [/* @__PURE__ */ (0, k.jsx)("strong", { children: "Fokus Law: sistema" }), /* @__PURE__ */ (0, k.jsx)("small", { children: "Perguntado nesta verificação" })]
		}),
		/* @__PURE__ */ (0, k.jsx)("td", {
			"data-label": "Situação",
			children: n ? "Verificando…" : t || !e ? "Não verificado" : /* @__PURE__ */ (0, k.jsx)(i, {
				value: e.state,
				labels: ce
			})
		}),
		/* @__PURE__ */ (0, k.jsx)("td", {
			"data-label": "Último sucesso",
			children: !n && e?.state === "normal" ? "Agora" : "Não medido"
		}),
		/* @__PURE__ */ (0, k.jsx)("td", {
			"data-label": "Falhas em 24 h",
			children: "Não medido"
		}),
		/* @__PURE__ */ (0, k.jsx)("td", {
			className: "backoffice-col--action",
			"data-label": "Ações"
		})
	] });
}
function M({ context: e, service: n }) {
	let [r, a] = ee[n.code] ?? [n.code, ""], { units: o } = n;
	return /* @__PURE__ */ (0, k.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, k.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Serviço",
			children: [/* @__PURE__ */ (0, k.jsx)("strong", { children: r }), /* @__PURE__ */ (0, k.jsx)("small", { children: a })]
		}),
		/* @__PURE__ */ (0, k.jsx)("td", {
			"data-label": "Situação",
			children: /* @__PURE__ */ (0, k.jsx)(i, {
				value: n.state,
				labels: l
			})
		}),
		/* @__PURE__ */ (0, k.jsx)("td", {
			"data-label": "Último sucesso",
			children: n.last_success_at ? t(n.last_success_at) : "Nenhum"
		}),
		/* @__PURE__ */ (0, k.jsxs)("td", {
			"data-label": "Falhas em 24 h",
			children: [n.failures.toLocaleString("pt-BR"), o && o.total > 0 && /* @__PURE__ */ (0, k.jsxs)("small", { children: [o.first.map((e) => e.name).join(", "), o.total > o.first.length && ` e mais ${o.total - o.first.length}`] })]
		}),
		/* @__PURE__ */ (0, k.jsx)("td", {
			className: "backoffice-col--action",
			"data-label": "Ações",
			children: /* @__PURE__ */ (0, k.jsx)(N, {
				context: e,
				service: n,
				name: r
			})
		})
	] });
}
function N({ context: e, service: { code: t, units: n }, name: r }) {
	let [i] = n?.first ?? [];
	if (i && e.permissions.has("platform.companies.view")) return /* @__PURE__ */ (0, k.jsxs)(c, {
		className: "backoffice-link",
		context: e,
		page: "company-record",
		href: "/backoffice/empresa",
		search: `?id=${encodeURIComponent(i.company_id)}&aba=unidades&unidade=${encodeURIComponent(i.id)}`,
		children: ["Ver unidade", /* @__PURE__ */ (0, k.jsxs)("span", {
			className: "fs-u-visually-hidden",
			children: [" ", i.name]
		})]
	});
	let a = {
		mercado_pago: "?origem=gateway",
		lead_uso: "?q=uso"
	}[t];
	return a ? /* @__PURE__ */ (0, k.jsxs)(c, {
		className: "backoffice-link",
		context: e,
		page: "health-events",
		href: "/backoffice/eventos-do-sistema",
		search: a,
		children: ["Ver eventos", /* @__PURE__ */ (0, k.jsxs)("span", {
			className: "fs-u-visually-hidden",
			children: [" de ", r]
		})]
	}) : null;
}
var P = {
	sem_unidade: "Nenhuma unidade está ligada ao Law.",
	sem_configuracao: "A ligação com o Law não está configurada neste ambiente.",
	sem_resposta: "O Law não respondeu. Tente verificar de novo em alguns minutos.",
	recusado: "O Law recusou a consulta. A versão dele pode ser anterior a este quadro, ou a chave entre os dois sistemas pode estar diferente."
};
function F({ context: e, law: { data: t, error: r, loading: i, retry: o } }) {
	let s = t && P[t.state];
	return /* @__PURE__ */ (0, k.jsxs)(m, {
		id: "health-queue-title",
		title: "Consultas aos tribunais, por unidade",
		subtitle: "Somente números. Os processos ficam no Law.",
		children: [t?.worker_enabled === !1 && /* @__PURE__ */ (0, k.jsx)("p", {
			className: "health-notice",
			children: "As consultas aos tribunais estão desligadas no Law: os pedidos esperam até serem ligadas."
		}), r ? /* @__PURE__ */ (0, k.jsx)(p, {
			message: r,
			onRetry: o
		}) : t ? s ? /* @__PURE__ */ (0, k.jsx)(n, { children: s }) : /* @__PURE__ */ (0, k.jsxs)(k.Fragment, { children: [/* @__PURE__ */ (0, k.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			"aria-busy": i,
			children: /* @__PURE__ */ (0, k.jsxs)("table", {
				className: "fs-table fs-table-records fs-table-hover",
				"aria-labelledby": "health-queue-title",
				children: [/* @__PURE__ */ (0, k.jsx)("thead", { children: /* @__PURE__ */ (0, k.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, k.jsx)("th", {
						className: "backoffice-col--primary",
						scope: "col",
						children: "Unidade"
					}),
					/* @__PURE__ */ (0, k.jsx)("th", {
						scope: "col",
						children: "Na fila"
					}),
					/* @__PURE__ */ (0, k.jsx)("th", {
						scope: "col",
						children: "Falhas"
					}),
					/* @__PURE__ */ (0, k.jsx)("th", {
						scope: "col",
						children: "Mais antiga na fila"
					})
				] }) }), /* @__PURE__ */ (0, k.jsx)("tbody", { children: t.units.map((t) => /* @__PURE__ */ (0, k.jsx)(I, {
					context: e,
					unit: t
				}, t.id)) })]
			})
		}), t.total > t.units.length && /* @__PURE__ */ (0, k.jsx)("div", {
			className: "backoffice-list-panel__footer",
			children: /* @__PURE__ */ (0, k.jsxs)("span", { children: [
				t.units.length.toLocaleString("pt-BR"),
				" de ",
				a(t.total, "unidade ligada", "unidades ligadas"),
				"."
			] })
		})] }) : /* @__PURE__ */ (0, k.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})]
	});
}
function I({ context: e, unit: t }) {
	let n = `?id=${encodeURIComponent(t.company_id)}&aba=unidades&unidade=${encodeURIComponent(t.id)}`;
	return /* @__PURE__ */ (0, k.jsxs)("tr", { children: [
		/* @__PURE__ */ (0, k.jsxs)("th", {
			className: "backoffice-col--primary",
			scope: "row",
			"data-label": "Unidade",
			children: [e.permissions.has("platform.companies.view") ? /* @__PURE__ */ (0, k.jsx)(c, {
				className: "backoffice-link",
				context: e,
				page: "company-record",
				href: "/backoffice/empresa",
				search: n,
				children: t.name
			}) : /* @__PURE__ */ (0, k.jsx)("strong", { children: t.name }), /* @__PURE__ */ (0, k.jsx)("small", { children: t.company_name })]
		}),
		/* @__PURE__ */ (0, k.jsx)("td", {
			"data-label": "Na fila",
			children: t.waiting.toLocaleString("pt-BR")
		}),
		/* @__PURE__ */ (0, k.jsx)("td", {
			"data-label": "Falhas",
			children: t.failed > 0 ? /* @__PURE__ */ (0, k.jsx)(i, {
				value: "failed",
				labels: { failed: [t.failed.toLocaleString("pt-BR"), "danger"] }
			}) : "0"
		}),
		/* @__PURE__ */ (0, k.jsx)("td", {
			"data-label": "Mais antiga na fila",
			children: t.oldest_waiting_at ? S(t.oldest_waiting_at) : "Nenhuma"
		})
	] });
}
function L({ routines: e, loading: n }) {
	let r = [...e].sort((e, t) => Number(t.state === "atencao") - Number(e.state === "atencao"));
	return /* @__PURE__ */ (0, k.jsx)(m, {
		id: "health-routines-title",
		title: "Rotinas agendadas",
		subtitle: `${A(e)} Sem registro: a rotina ainda não rodou desde que este quadro existe.`,
		children: /* @__PURE__ */ (0, k.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			"aria-busy": n,
			children: /* @__PURE__ */ (0, k.jsxs)("table", {
				className: "fs-table fs-table-records fs-table-hover",
				"aria-labelledby": "health-routines-title",
				children: [/* @__PURE__ */ (0, k.jsx)(j, { first: "Rotina" }), /* @__PURE__ */ (0, k.jsx)("tbody", { children: r.map((e) => /* @__PURE__ */ (0, k.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, k.jsxs)("th", {
						className: "backoffice-col--primary",
						scope: "row",
						"data-label": "Rotina",
						children: [/* @__PURE__ */ (0, k.jsx)("strong", { children: e.name }), /* @__PURE__ */ (0, k.jsx)("small", { children: e.schedule })]
					}),
					/* @__PURE__ */ (0, k.jsx)("td", {
						"data-label": "Situação",
						children: /* @__PURE__ */ (0, k.jsx)(i, {
							value: e.state,
							labels: l
						})
					}),
					/* @__PURE__ */ (0, k.jsx)("td", {
						"data-label": "Último sucesso",
						children: e.last_success_at ? t(e.last_success_at) : "Nenhum"
					}),
					/* @__PURE__ */ (0, k.jsxs)("td", {
						"data-label": "Falhas em 24 h",
						children: [e.failures.toLocaleString("pt-BR"), e.failures > 0 && e.last_failure_at && /* @__PURE__ */ (0, k.jsxs)("small", { children: ["Última: ", t(e.last_failure_at)] })]
					})
				] }, e.code)) })]
			})
		})
	});
}
function R({ context: e, trail: { data: r, error: i, retry: a } }) {
	return /* @__PURE__ */ (0, k.jsx)(m, {
		id: "health-recent-title",
		title: "Trilha recente",
		action: /* @__PURE__ */ (0, k.jsx)(c, {
			className: "backoffice-link",
			context: e,
			page: "health-trail",
			href: "/backoffice/auditoria",
			children: "Ver a trilha completa"
		}),
		children: i ? /* @__PURE__ */ (0, k.jsx)(p, {
			message: i,
			onRetry: a
		}) : r ? r.data.length === 0 ? /* @__PURE__ */ (0, k.jsx)(n, { children: "Nenhuma ação registrada ainda." }) : /* @__PURE__ */ (0, k.jsx)("ol", {
			className: "backoffice-timeline",
			children: r.data.map((e) => /* @__PURE__ */ (0, k.jsxs)("li", { children: [/* @__PURE__ */ (0, k.jsx)("time", {
				dateTime: e.created_at,
				children: t(e.created_at)
			}), /* @__PURE__ */ (0, k.jsxs)("div", { children: [/* @__PURE__ */ (0, k.jsx)("strong", { children: e.title }), /* @__PURE__ */ (0, k.jsx)("span", { children: [
				w(e),
				e.company?.name,
				e.ticket && `chamado ${e.ticket}`
			].filter(Boolean).join(", ") })] })] }, e.id))
		}) : /* @__PURE__ */ (0, k.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	});
}
// resources/js/backoffice/health/notice-form.tsx
var z = g(), B = 240, V = (e) => `${o(e.slice(0, 10))}, ${e.slice(11, 16)}`;
function H({ context: e, action: { busy: t, run: n }, awaiting: r, onPublished: i, onCancel: o }) {
	let { data: s, error: c, retry: l } = u(e, "/backoffice/law-notices/companies", "Não foi possível carregar as empresas."), [d, f] = (0, z.useState)("manutencao"), [h, g] = (0, z.useState)(""), _ = async (e) => {
		e.preventDefault();
		let t = new FormData(e.currentTarget), a = (e) => String(t.get(e) ?? ""), [o, c, l] = [
			a("company_id"),
			a("starts_at"),
			a("ends_at")
		], u = s?.data.find(({ id: e }) => e === o)?.name ?? "todas as empresas";
		await window.BackofficeDialog.confirm({
			title: "Publicar este aviso no Law?",
			confirmText: "Publicar aviso",
			message: `Quem usa o Law em ${u} verá o aviso ${c ? `de ${V(c)}` : "a partir de agora"} até ${V(l)}. O texto não pode ser alterado depois; para corrigir, encerre e publique outro.`
		}) && await n("/backoffice/law-notices", {
			body: {
				kind: d,
				message: h,
				company_id: o || null,
				starts_at: c || null,
				ends_at: l
			},
			done: ({ notice: e }) => ({
				tone: "success",
				text: e.awaiting_law ? `Aviso publicado no Cloud. ${r}` : e.state === "agendado" ? "Aviso agendado." : "Aviso publicado. Aparece no Law em até um minuto."
			}),
			onDone: i
		});
	};
	return /* @__PURE__ */ (0, k.jsx)(m, {
		id: "health-notice-form-title",
		title: "Novo aviso",
		subtitle: "Escreva no texto o dia, a hora e o que muda para quem usa. Não inclua nome de pessoa nem dado de processo.",
		children: c ? /* @__PURE__ */ (0, k.jsx)(p, {
			message: c,
			onRetry: l
		}) : s ? /* @__PURE__ */ (0, k.jsxs)("form", {
			className: "health-form",
			"aria-labelledby": "health-notice-form-title",
			onSubmit: (e) => void _(e),
			children: [
				/* @__PURE__ */ (0, k.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "health-notice-kind",
					children: [/* @__PURE__ */ (0, k.jsx)("span", { children: "Tipo" }), /* @__PURE__ */ (0, k.jsx)("select", {
						className: "fs-form-select",
						id: "health-notice-kind",
						value: d,
						onChange: (e) => f(e.target.value),
						autoFocus: !0,
						children: Object.entries(C).map(([e, t]) => /* @__PURE__ */ (0, k.jsx)("option", {
							value: e,
							children: t
						}, e))
					})]
				}),
				/* @__PURE__ */ (0, k.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "health-notice-company",
					children: [/* @__PURE__ */ (0, k.jsx)("span", { children: "Destino" }), /* @__PURE__ */ (0, k.jsxs)("select", {
						className: "fs-form-select",
						id: "health-notice-company",
						name: "company_id",
						children: [/* @__PURE__ */ (0, k.jsx)("option", {
							value: "",
							children: "Todas as empresas"
						}), s.data.map(({ id: e, name: t, units: n }) => /* @__PURE__ */ (0, k.jsx)("option", {
							value: e,
							children: `${t} (${a(n, "unidade", "unidades")})`
						}, e))]
					})]
				}),
				/* @__PURE__ */ (0, k.jsxs)("div", {
					className: "backoffice-field health-form__wide",
					children: [
						/* @__PURE__ */ (0, k.jsx)("label", {
							htmlFor: "health-notice-message",
							children: "Texto"
						}),
						/* @__PURE__ */ (0, k.jsx)("textarea", {
							className: "fs-form-control",
							id: "health-notice-message",
							rows: 3,
							minLength: 10,
							maxLength: B,
							value: h,
							onChange: (e) => g(e.target.value),
							"aria-describedby": "health-notice-count",
							required: !0
						}),
						/* @__PURE__ */ (0, k.jsxs)("small", {
							id: "health-notice-count",
							children: [
								h.length,
								" de ",
								B,
								" caracteres"
							]
						})
					]
				}),
				/* @__PURE__ */ (0, k.jsxs)("div", {
					className: "backoffice-field",
					children: [
						/* @__PURE__ */ (0, k.jsx)("label", {
							htmlFor: "health-notice-start",
							children: "Início (opcional)"
						}),
						/* @__PURE__ */ (0, k.jsx)("input", {
							className: "fs-form-control",
							id: "health-notice-start",
							name: "starts_at",
							type: "datetime-local",
							"aria-describedby": "health-notice-start-hint"
						}),
						/* @__PURE__ */ (0, k.jsx)("small", {
							id: "health-notice-start-hint",
							children: "Em branco, começa ao publicar."
						})
					]
				}),
				/* @__PURE__ */ (0, k.jsxs)("div", {
					className: "backoffice-field",
					children: [
						/* @__PURE__ */ (0, k.jsx)("label", {
							htmlFor: "health-notice-end",
							children: "Fim"
						}),
						/* @__PURE__ */ (0, k.jsx)("input", {
							className: "fs-form-control",
							id: "health-notice-end",
							name: "ends_at",
							type: "datetime-local",
							"aria-describedby": "health-notice-end-hint",
							required: !0
						}),
						/* @__PURE__ */ (0, k.jsx)("small", {
							id: "health-notice-end-hint",
							children: "Horário de Brasília. Até 30 dias depois do início."
						})
					]
				}),
				/* @__PURE__ */ (0, k.jsxs)("figure", {
					className: "backoffice-field health-form__wide",
					children: [/* @__PURE__ */ (0, k.jsx)("figcaption", { children: "Como aparece no Law" }), /* @__PURE__ */ (0, k.jsxs)("p", {
						className: "health-band",
						"data-kind": d,
						children: [
							/* @__PURE__ */ (0, k.jsxs)("strong", { children: [C[d], "."] }),
							" ",
							h.trim() || "O texto do aviso aparece aqui."
						]
					})]
				}),
				/* @__PURE__ */ (0, k.jsxs)("div", {
					className: "health-form__actions",
					children: [/* @__PURE__ */ (0, k.jsx)("button", {
						className: "fs-btn fs-btn-primary",
						type: "submit",
						disabled: t,
						children: t ? "Enviando…" : "Publicar aviso"
					}), /* @__PURE__ */ (0, k.jsx)("button", {
						className: "fs-btn fs-btn-outline-primary",
						type: "button",
						onClick: o,
						children: "Cancelar"
					})]
				})
			]
		}) : /* @__PURE__ */ (0, k.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	});
}
// resources/js/backoffice/health/law-notices.tsx
var U = {
	agendado: ["Agendado", "info"],
	no_ar: ["No ar", "success"],
	encerrado: ["Encerrado", "secondary"]
}, W = "O Law ainda não confirmou; o envio se repete a cada 5 minutos.";
function ue({ context: e }) {
	let [t, r] = (0, z.useState)(1), [i, o] = (0, z.useState)(!1), c = (0, z.useRef)(null), { data: l, error: d, loading: h, retry: g } = u(e, `/backoffice/law-notices?page=${t}`, "Não foi possível carregar os avisos."), _ = y(e, g, "a lista de avisos"), v = () => {
		o(!1), c.current?.focus();
	}, x = () => {
		r(1), v();
	};
	return /* @__PURE__ */ (0, k.jsxs)(k.Fragment, { children: [
		/* @__PURE__ */ (0, k.jsx)(s, {
			context: e,
			area: "Auditoria e saúde",
			title: "Avisos no Law",
			description: "A faixa que aparece no topo de todas as telas do Fokus Law, no período marcado.",
			children: /* @__PURE__ */ (0, k.jsxs)("button", {
				ref: c,
				className: "fs-btn fs-btn-primary",
				id: "notice-new",
				type: "button",
				"aria-expanded": i,
				onClick: () => {
					_.clear(), o(!0);
				},
				children: [/* @__PURE__ */ (0, k.jsx)("img", {
					src: "/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png",
					alt: ""
				}), "Novo aviso"]
			})
		}),
		_.notice && /* @__PURE__ */ (0, k.jsx)(f, { ..._.notice }),
		i && /* @__PURE__ */ (0, k.jsx)(H, {
			context: e,
			action: _,
			awaiting: W,
			onPublished: x,
			onCancel: v
		}),
		/* @__PURE__ */ (0, k.jsxs)(m, {
			id: "health-notices-title",
			title: l ? a(l.meta.total, "aviso", "avisos") : "Avisos",
			subtitle: "Do mais recente ao mais antigo. Ninguém recebe e-mail nem mensagem.",
			children: [d ? /* @__PURE__ */ (0, k.jsx)(p, {
				message: d,
				onRetry: g
			}) : l ? l.data.length === 0 ? /* @__PURE__ */ (0, k.jsx)(n, { children: "Nenhum aviso publicado ainda. Use “Novo aviso” para informar uma manutenção ou uma instabilidade." }) : /* @__PURE__ */ (0, k.jsx)(de, {
				notices: l.data,
				loading: h,
				action: _
			}) : /* @__PURE__ */ (0, k.jsx)("p", {
				className: "backoffice-list-note",
				role: "status",
				children: "Carregando…"
			}), l && /* @__PURE__ */ (0, k.jsx)(b, {
				label: "Páginas de avisos",
				meta: l.meta,
				loading: h,
				onPage: r
			})]
		})
	] });
}
function de({ notices: e, loading: t, action: { busy: n, run: r } }) {
	let a = async ({ id: e, state: t, company: n }) => {
		await window.BackofficeDialog.confirm(t === "agendado" ? {
			title: "Cancelar este aviso?",
			message: "Ele não chega a aparecer no Law. Para voltar atrás, publique outro.",
			confirmText: "Cancelar aviso"
		} : {
			title: "Encerrar este aviso?",
			message: `Ele sai do topo do Law para ${n ? n.name : "todas as empresas"}. Para voltar atrás, publique outro.`,
			confirmText: "Encerrar aviso"
		}) && await r(`/backoffice/law-notices/${e}/end`, {
			done: ({ notice: e }) => ({
				tone: "success",
				text: e.awaiting_law ? `Aviso encerrado no Cloud. ${W}` : t === "agendado" ? "Aviso cancelado." : "Aviso encerrado."
			}),
			onDone: () => document.getElementById("health-notices-title")?.focus()
		});
	};
	return /* @__PURE__ */ (0, k.jsx)("div", {
		className: "fs-table-responsive backoffice-data-table",
		"aria-busy": t,
		children: /* @__PURE__ */ (0, k.jsxs)("table", {
			className: "fs-table fs-table-records fs-table-hover health-notices",
			"aria-labelledby": "health-notices-title",
			children: [/* @__PURE__ */ (0, k.jsx)("thead", { children: /* @__PURE__ */ (0, k.jsxs)("tr", { children: [
				/* @__PURE__ */ (0, k.jsx)("th", {
					className: "backoffice-col--primary",
					scope: "col",
					children: "Aviso"
				}),
				/* @__PURE__ */ (0, k.jsx)("th", {
					scope: "col",
					children: "Destino"
				}),
				/* @__PURE__ */ (0, k.jsx)("th", {
					scope: "col",
					children: "Início"
				}),
				/* @__PURE__ */ (0, k.jsx)("th", {
					scope: "col",
					children: "Fim"
				}),
				/* @__PURE__ */ (0, k.jsx)("th", {
					scope: "col",
					children: "Situação"
				}),
				/* @__PURE__ */ (0, k.jsx)("th", {
					className: "backoffice-col--action",
					scope: "col",
					children: /* @__PURE__ */ (0, k.jsx)("span", {
						className: "fs-u-visually-hidden",
						children: "Ações"
					})
				})
			] }) }), /* @__PURE__ */ (0, k.jsx)("tbody", { children: e.map((e) => {
				let t = C[e.kind] ?? _(e.kind);
				return /* @__PURE__ */ (0, k.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, k.jsxs)("th", {
						className: "backoffice-col--primary",
						scope: "row",
						"data-label": "Aviso",
						children: [/* @__PURE__ */ (0, k.jsx)("strong", { children: t }), /* @__PURE__ */ (0, k.jsx)("small", { children: e.message })]
					}),
					/* @__PURE__ */ (0, k.jsx)("td", {
						"data-label": "Destino",
						children: e.company?.name ?? "Todas as empresas"
					}),
					/* @__PURE__ */ (0, k.jsxs)("td", {
						"data-label": "Início",
						children: [/* @__PURE__ */ (0, k.jsx)("time", {
							dateTime: e.starts_at,
							children: v(e.starts_at)
						}), e.created_by && /* @__PURE__ */ (0, k.jsxs)("small", { children: ["Por ", e.created_by] })]
					}),
					/* @__PURE__ */ (0, k.jsxs)("td", {
						"data-label": "Fim",
						children: [/* @__PURE__ */ (0, k.jsx)("time", {
							dateTime: e.ends_at,
							children: v(e.ends_at)
						}), e.ended_by && /* @__PURE__ */ (0, k.jsxs)("small", { children: ["Encerrado por ", e.ended_by] })]
					}),
					/* @__PURE__ */ (0, k.jsxs)("td", {
						"data-label": "Situação",
						children: [/* @__PURE__ */ (0, k.jsx)(i, {
							value: e.state,
							labels: U
						}), e.awaiting_law && /* @__PURE__ */ (0, k.jsx)("small", { children: "Aguardando o Law" })]
					}),
					/* @__PURE__ */ (0, k.jsx)("td", {
						className: "backoffice-col--action",
						"data-label": "Ações",
						children: e.state !== "encerrado" && /* @__PURE__ */ (0, k.jsx)("button", {
							className: "backoffice-link",
							type: "button",
							disabled: n,
							"aria-label": `${e.state === "agendado" ? "Cancelar" : "Encerrar"} o aviso: ${e.message}`,
							onClick: () => void a(e),
							children: e.state === "agendado" ? "Cancelar" : "Encerrar"
						})
					})
				] }, e.id);
			}) })]
		})
	});
}
// resources/js/backoffice/health/event-table.tsx
function G({ labelledBy: e, loading: t, events: n, columns: r, cells: i, facts: a }) {
	let [o, s] = (0, z.useState)(null);
	return /* @__PURE__ */ (0, k.jsx)("div", {
		className: "fs-table-responsive backoffice-data-table",
		"aria-busy": t,
		children: /* @__PURE__ */ (0, k.jsxs)("table", {
			className: "fs-table fs-table-records fs-table-hover health-events",
			"aria-labelledby": e,
			children: [/* @__PURE__ */ (0, k.jsx)("thead", { children: /* @__PURE__ */ (0, k.jsxs)("tr", { children: [r.map((e, t) => /* @__PURE__ */ (0, k.jsx)("th", {
				className: t === 0 ? "backoffice-col--primary" : void 0,
				scope: "col",
				children: e
			}, e)), /* @__PURE__ */ (0, k.jsx)("th", {
				className: "backoffice-col--action",
				scope: "col",
				children: /* @__PURE__ */ (0, k.jsx)("span", {
					className: "fs-u-visually-hidden",
					children: "Ações"
				})
			})] }) }), /* @__PURE__ */ (0, k.jsx)("tbody", { children: n.map((e) => {
				let [t, ...n] = i(e), c = o === e.id;
				return /* @__PURE__ */ (0, k.jsxs)(z.Fragment, { children: [/* @__PURE__ */ (0, k.jsxs)("tr", {
					"data-selected": c || void 0,
					children: [
						/* @__PURE__ */ (0, k.jsx)("th", {
							className: "backoffice-col--primary",
							scope: "row",
							"data-label": r[0],
							children: t
						}),
						n.map((e, t) => /* @__PURE__ */ (0, k.jsx)("td", {
							"data-label": r[t + 1],
							children: e
						}, r[t + 1])),
						/* @__PURE__ */ (0, k.jsx)("td", {
							className: "backoffice-col--action",
							"data-label": "Ações",
							children: /* @__PURE__ */ (0, k.jsx)("button", {
								className: "backoffice-link",
								type: "button",
								"aria-expanded": c,
								"aria-controls": c ? `evento-${e.id}` : void 0,
								"aria-label": `${c ? "Fechar os detalhes" : "Detalhes"} de ${e.title}`,
								onClick: () => s(c ? null : e.id),
								children: c ? "Fechar" : "Detalhes"
							})
						})
					]
				}), c && /* @__PURE__ */ (0, k.jsx)("tr", {
					className: "health-detail",
					id: `evento-${e.id}`,
					children: /* @__PURE__ */ (0, k.jsx)("td", {
						colSpan: r.length + 1,
						children: /* @__PURE__ */ (0, k.jsx)("dl", { children: a(e).map(([e, t]) => /* @__PURE__ */ (0, k.jsxs)("div", { children: [/* @__PURE__ */ (0, k.jsx)("dt", { children: e }), /* @__PURE__ */ (0, k.jsx)("dd", { children: t })] }, e)) })
					})
				})] }, e.id);
			}) })]
		})
	});
}
// resources/js/backoffice/health/use-filters.ts
function K(e) {
	let [t, n] = (0, z.useState)(() => {
		let t = new URLSearchParams(location.search);
		return {
			filters: Object.fromEntries(e.map((e) => [e, t.get(e)?.trim() ?? ""])),
			page: Math.max(1, Math.trunc(Number(t.get("page"))) || 1)
		};
	}), r = (t, r = 1) => {
		let i = new URLSearchParams(e.filter((e) => t[e]).map((e) => [e, t[e]]));
		r > 1 && i.set("page", String(r)), history.replaceState(history.state, "", `${location.pathname}${i.size ? `?${i}` : ""}`), n({
			filters: t,
			page: r
		});
	};
	return {
		...t,
		filtered: e.some((e) => t.filters[e]),
		apply: r
	};
}
var q = (e) => new URLSearchParams(Object.entries(e).filter(([, e]) => e).map(([e, t]) => [e, String(t)])), fe = {
	true: ["Falha", "danger"],
	false: ["Sucesso", "success"]
}, J = [
	"q",
	"tipo",
	"resultado",
	"de",
	"ate",
	"consultas"
];
function pe({ context: e }) {
	let t = e.admin?.role === "superadministrador", { filters: r, page: o, filtered: c, apply: l } = K(J), [d, f] = (0, z.useState)(r.tipo), h = (0, z.useRef)(null), g = q({
		q: r.q,
		kind: t && r.tipo,
		result: t && r.tipo === "acessos" && r.resultado,
		from: r.de,
		to: r.ate,
		views: r.consultas && 1
	}), { data: _, error: y, loading: x, retry: S } = u(e, `/backoffice/audit?${new URLSearchParams([...g, ["page", String(o)]])}`, "Não foi possível carregar a trilha.");
	return /* @__PURE__ */ (0, k.jsxs)(k.Fragment, { children: [/* @__PURE__ */ (0, k.jsx)(s, {
		context: e,
		area: "Auditoria e saúde",
		title: "Trilha de auditoria",
		description: t ? "O que a equipe e as pessoas fizeram, e quem entrou." : "O que a equipe e as pessoas fizeram.",
		children: /* @__PURE__ */ (0, k.jsxs)("a", {
			className: "fs-btn fs-btn-outline-primary",
			href: `/api/backoffice/audit/export${g.size ? `?${g}` : ""}`,
			download: !0,
			children: [/* @__PURE__ */ (0, k.jsx)("img", {
				src: "/backoffice/assets/icons/Download-Square-3--Streamline-Ultimate.png",
				alt: ""
			}), "Exportar"]
		})
	}), /* @__PURE__ */ (0, k.jsxs)(m, {
		id: "health-trail-title",
		title: _ ? a(_.meta.total, "registro", "registros") : "Registros",
		subtitle: "Do mais recente ao mais antigo. As ações ficam guardadas por 180 dias, e a exportação traz até 5.000 registros.",
		children: [/* @__PURE__ */ (0, k.jsxs)("form", {
			ref: h,
			className: "fs-filter-form backoffice-list-toolbar",
			role: "search",
			"aria-label": "Filtrar a trilha",
			onSubmit: (e) => {
				e.preventDefault();
				let t = new FormData(e.currentTarget);
				l(Object.fromEntries(J.map((e) => [e, String(t.get(e) ?? "").trim()])));
			},
			children: [
				/* @__PURE__ */ (0, k.jsxs)("label", {
					className: "fs-form-label backoffice-list-field backoffice-list-field--search",
					htmlFor: "health-trail-q",
					children: [/* @__PURE__ */ (0, k.jsx)("span", { children: "Busca" }), /* @__PURE__ */ (0, k.jsx)("input", {
						className: "fs-form-control",
						id: "health-trail-q",
						name: "q",
						type: "search",
						placeholder: "Pessoa, empresa ou ação",
						maxLength: 150,
						autoComplete: "off",
						defaultValue: r.q
					})]
				}),
				t && /* @__PURE__ */ (0, k.jsxs)("label", {
					className: "fs-form-label backoffice-list-field",
					htmlFor: "health-trail-kind",
					children: [/* @__PURE__ */ (0, k.jsx)("span", { children: "Tipo" }), /* @__PURE__ */ (0, k.jsxs)("select", {
						className: "fs-form-select",
						id: "health-trail-kind",
						name: "tipo",
						value: d,
						onChange: (e) => f(e.target.value),
						children: [
							/* @__PURE__ */ (0, k.jsx)("option", {
								value: "",
								children: "Ações e acessos"
							}),
							/* @__PURE__ */ (0, k.jsx)("option", {
								value: "acoes",
								children: "Só ações"
							}),
							/* @__PURE__ */ (0, k.jsx)("option", {
								value: "acessos",
								children: "Só acessos"
							})
						]
					})]
				}),
				t && d === "acessos" && /* @__PURE__ */ (0, k.jsxs)("label", {
					className: "fs-form-label backoffice-list-field",
					htmlFor: "health-trail-result",
					children: [/* @__PURE__ */ (0, k.jsx)("span", { children: "Resultado" }), /* @__PURE__ */ (0, k.jsxs)("select", {
						className: "fs-form-select",
						id: "health-trail-result",
						name: "resultado",
						defaultValue: r.resultado,
						children: [
							/* @__PURE__ */ (0, k.jsx)("option", {
								value: "",
								children: "Todos"
							}),
							/* @__PURE__ */ (0, k.jsx)("option", {
								value: "sucesso",
								children: "Sucesso"
							}),
							/* @__PURE__ */ (0, k.jsx)("option", {
								value: "falha",
								children: "Falha"
							})
						]
					})]
				}),
				/* @__PURE__ */ (0, k.jsx)(Y, {
					id: "health-trail-from",
					name: "de",
					label: "De",
					value: r.de
				}),
				/* @__PURE__ */ (0, k.jsx)(Y, {
					id: "health-trail-to",
					name: "ate",
					label: "Até",
					value: r.ate
				}),
				/* @__PURE__ */ (0, k.jsxs)("label", {
					className: "fs-check health-views",
					children: [/* @__PURE__ */ (0, k.jsx)("input", {
						className: "fs-check-input",
						type: "checkbox",
						name: "consultas",
						value: "1",
						defaultChecked: !!r.consultas
					}), /* @__PURE__ */ (0, k.jsx)("span", {
						className: "fs-check-label",
						children: "Mostrar consultas"
					})]
				}),
				/* @__PURE__ */ (0, k.jsxs)("div", {
					className: "backoffice-list-toolbar__actions",
					children: [/* @__PURE__ */ (0, k.jsx)("button", {
						className: "fs-btn fs-btn-outline-primary",
						type: "submit",
						children: "Filtrar"
					}), c && /* @__PURE__ */ (0, k.jsx)("button", {
						className: "fs-btn backoffice-btn-ghost",
						type: "button",
						onClick: () => {
							h.current?.querySelector("input")?.focus(), f(""), l({
								q: "",
								tipo: "",
								resultado: "",
								de: "",
								ate: "",
								consultas: ""
							});
						},
						children: "Limpar filtros"
					})]
				})
			]
		}, JSON.stringify(r)), y ? /* @__PURE__ */ (0, k.jsx)(p, {
			message: y,
			onRetry: S
		}) : _ ? _.data.length === 0 ? /* @__PURE__ */ (0, k.jsx)(n, { children: c ? "Nenhum registro encontrado com estes filtros." : "Nenhuma ação registrada ainda." }) : /* @__PURE__ */ (0, k.jsxs)(k.Fragment, { children: [/* @__PURE__ */ (0, k.jsx)(G, {
			labelledBy: "health-trail-title",
			loading: x,
			events: _.data,
			columns: [
				"O que aconteceu",
				"Quem",
				"Empresa",
				"Quando"
			],
			cells: (e) => [
				/* @__PURE__ */ (0, k.jsxs)(k.Fragment, { children: [e.title, e.failed && /* @__PURE__ */ (0, k.jsxs)(k.Fragment, { children: [" ", /* @__PURE__ */ (0, k.jsx)(i, {
					value: "true",
					labels: fe
				})] })] }),
				w(e),
				e.company?.name ?? "Nenhuma",
				/* @__PURE__ */ (0, k.jsx)("time", {
					dateTime: e.created_at,
					children: v(e.created_at)
				})
			],
			facts: (t) => he(e, t)
		}), /* @__PURE__ */ (0, k.jsxs)("div", {
			className: "backoffice-list-panel__footer",
			children: [/* @__PURE__ */ (0, k.jsx)("span", { children: a(_.meta.total, "registro", "registros") }), /* @__PURE__ */ (0, k.jsx)(b, {
				label: "Páginas da trilha",
				meta: _.meta,
				loading: x,
				onPage: (e) => l(r, e)
			})]
		})] }) : /* @__PURE__ */ (0, k.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})]
	})] });
}
var Y = ({ id: e, name: t, label: n, value: r }) => /* @__PURE__ */ (0, k.jsxs)("label", {
	className: "fs-form-label backoffice-list-field backoffice-list-field--date",
	htmlFor: e,
	children: [/* @__PURE__ */ (0, k.jsx)("span", { children: n }), /* @__PURE__ */ (0, k.jsx)("input", {
		className: "fs-form-control",
		id: e,
		name: t,
		type: "date",
		defaultValue: r
	})]
});
function me({ context: e, code: t }) {
	let n = /^CH-0*(\d+)$/.exec(t)?.[1];
	return !n || !e.permissions.has("platform.companies.manage") ? t : /* @__PURE__ */ (0, k.jsx)(c, {
		className: "backoffice-link",
		context: e,
		page: "team-support",
		href: "/backoffice/suporte",
		search: `?chamado=${n}`,
		children: t
	});
}
function X({ context: e, id: t, name: n }) {
	return e.permissions.has("platform.companies.view") ? /* @__PURE__ */ (0, k.jsx)(c, {
		className: "backoffice-link",
		context: e,
		page: "company-record",
		href: "/backoffice/empresa",
		search: `?id=${encodeURIComponent(t)}`,
		children: n
	}) : n;
}
var Z = (e, t) => e || t ? [["Registro", /* @__PURE__ */ (0, k.jsxs)(k.Fragment, { children: [e && T(e), t && /* @__PURE__ */ (0, k.jsx)("span", {
	className: "backoffice-mono",
	children: t
})] })]] : [], he = (e, t) => [
	...t.failed === null ? [] : [["Resultado", t.failed ? "Falha" : "Sucesso"]],
	["Motivo", t.reason ?? "Não informado"],
	...t.ticket ? [["Chamado", /* @__PURE__ */ (0, k.jsx)(me, {
		context: e,
		code: t.ticket
	})]] : [],
	...t.company ? [["Empresa", /* @__PURE__ */ (0, k.jsx)(X, {
		context: e,
		...t.company
	})]] : [],
	...Z(t.entity_type, t.entity_id),
	...t.changes.map(({ field: e, before: t, after: n }) => [D(e), /* @__PURE__ */ (0, k.jsxs)(k.Fragment, { children: [O(e, n), t !== null && /* @__PURE__ */ (0, k.jsxs)("span", { children: ["Antes: ", O(e, t)] })] })]),
	...t.email ? [["E-mail", t.email]] : [],
	...t.ip_address ? [["Endereço IP", t.ip_address]] : [],
	...t.user_agent ? [["Aparelho", h(t.user_agent)]] : []
], ge = {
	system: ["Rotina", "secondary"],
	gateway: ["Mercado Pago", "info"]
}, Q = [
	"q",
	"origem",
	"de",
	"ate"
];
function $({ context: e }) {
	let { filters: t, page: r, filtered: o, apply: c } = K(Q), l = (0, z.useRef)(null), d = q({
		action: t.q,
		actor_type: t.origem,
		from: t.de,
		to: t.ate,
		page: r
	}), { data: f, error: h, loading: g, retry: _ } = u(e, `/backoffice/audit/system-events?${d}`, "Não foi possível carregar os eventos.");
	return /* @__PURE__ */ (0, k.jsxs)(k.Fragment, { children: [/* @__PURE__ */ (0, k.jsx)(s, {
		context: e,
		area: "Auditoria e saúde",
		title: "Eventos do sistema",
		description: "O que as rotinas agendadas e o Mercado Pago mudaram, sem ação da equipe."
	}), /* @__PURE__ */ (0, k.jsxs)(m, {
		id: "health-events-title",
		title: f ? a(f.meta.total, "evento", "eventos") : "Eventos",
		subtitle: "Do mais recente ao mais antigo.",
		children: [/* @__PURE__ */ (0, k.jsxs)("form", {
			ref: l,
			className: "fs-filter-form backoffice-list-toolbar",
			role: "search",
			"aria-label": "Filtrar os eventos",
			onSubmit: (e) => {
				e.preventDefault();
				let t = new FormData(e.currentTarget);
				c(Object.fromEntries(Q.map((e) => [e, String(t.get(e) ?? "").trim()])));
			},
			children: [
				/* @__PURE__ */ (0, k.jsxs)("label", {
					className: "fs-form-label backoffice-list-field backoffice-list-field--search",
					htmlFor: "health-events-q",
					children: [/* @__PURE__ */ (0, k.jsx)("span", { children: "Busca" }), /* @__PURE__ */ (0, k.jsx)("input", {
						className: "fs-form-control",
						id: "health-events-q",
						name: "q",
						type: "search",
						placeholder: "O que aconteceu",
						maxLength: 100,
						autoComplete: "off",
						defaultValue: t.q
					})]
				}),
				/* @__PURE__ */ (0, k.jsxs)("label", {
					className: "fs-form-label backoffice-list-field",
					htmlFor: "health-events-origin",
					children: [/* @__PURE__ */ (0, k.jsx)("span", { children: "Origem" }), /* @__PURE__ */ (0, k.jsxs)("select", {
						className: "fs-form-select",
						id: "health-events-origin",
						name: "origem",
						defaultValue: t.origem,
						children: [
							/* @__PURE__ */ (0, k.jsx)("option", {
								value: "",
								children: "Todas"
							}),
							/* @__PURE__ */ (0, k.jsx)("option", {
								value: "system",
								children: "Rotina"
							}),
							/* @__PURE__ */ (0, k.jsx)("option", {
								value: "gateway",
								children: "Mercado Pago"
							})
						]
					})]
				}),
				/* @__PURE__ */ (0, k.jsx)(Y, {
					id: "health-events-from",
					name: "de",
					label: "De",
					value: t.de
				}),
				/* @__PURE__ */ (0, k.jsx)(Y, {
					id: "health-events-to",
					name: "ate",
					label: "Até",
					value: t.ate
				}),
				/* @__PURE__ */ (0, k.jsxs)("div", {
					className: "backoffice-list-toolbar__actions",
					children: [/* @__PURE__ */ (0, k.jsx)("button", {
						className: "fs-btn fs-btn-outline-primary",
						type: "submit",
						children: "Filtrar"
					}), o && /* @__PURE__ */ (0, k.jsx)("button", {
						className: "fs-btn backoffice-btn-ghost",
						type: "button",
						onClick: () => {
							l.current?.querySelector("input")?.focus(), c({
								q: "",
								origem: "",
								de: "",
								ate: ""
							});
						},
						children: "Limpar filtros"
					})]
				})
			]
		}, JSON.stringify(t)), h ? /* @__PURE__ */ (0, k.jsx)(p, {
			message: h,
			onRetry: _
		}) : f ? f.data.length === 0 ? /* @__PURE__ */ (0, k.jsx)(n, { children: o ? "Nenhum evento encontrado com estes filtros." : "Nenhum evento registrado ainda." }) : /* @__PURE__ */ (0, k.jsxs)(k.Fragment, { children: [/* @__PURE__ */ (0, k.jsx)(G, {
			labelledBy: "health-events-title",
			loading: g,
			events: f.data,
			columns: [
				"O que aconteceu",
				"Origem",
				"Empresa",
				"Quando"
			],
			cells: (e) => [
				e.title,
				/* @__PURE__ */ (0, k.jsx)(i, {
					value: e.actor_type,
					labels: ge
				}),
				e.company_name ?? "Nenhuma",
				/* @__PURE__ */ (0, k.jsx)("time", {
					dateTime: e.created_at,
					children: v(e.created_at)
				})
			],
			facts: (t) => [
				["Motivo", t.reason ?? "Não informado"],
				...t.company_id && t.company_name ? [["Empresa", /* @__PURE__ */ (0, k.jsx)(X, {
					context: e,
					id: t.company_id,
					name: t.company_name
				})]] : [],
				...Z(t.entity_type, t.entity_id),
				["Canal", /* @__PURE__ */ (0, k.jsxs)(k.Fragment, { children: [ne[t.origin_channel ?? ""] ?? "Não informado", t.origin_context && /* @__PURE__ */ (0, k.jsx)("span", {
					className: "backoffice-mono",
					children: t.origin_context
				})] })],
				...t.correlation_id ? [["Código da requisição", /* @__PURE__ */ (0, k.jsx)("span", {
					className: "backoffice-mono",
					children: t.correlation_id
				})]] : []
			]
		}), /* @__PURE__ */ (0, k.jsxs)("div", {
			className: "backoffice-list-panel__footer",
			children: [/* @__PURE__ */ (0, k.jsx)("span", { children: a(f.meta.total, "evento", "eventos") }), /* @__PURE__ */ (0, k.jsx)(b, {
				label: "Páginas de eventos",
				meta: f.meta,
				loading: g,
				onPage: (e) => c(t, e)
			})]
		})] }) : /* @__PURE__ */ (0, k.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})]
	})] });
}
// resources/js/backoffice/health/index.tsx
var _e = {
	health: oe,
	"health-trail": pe,
	"health-events": $,
	"health-notices": ue
};
function ve(e, t) {
	let n = e.querySelector("[data-health]"), r = _e[t.page];
	if (!n || !r) throw Error("A área Auditoria e saúde não encontrou a página pedida.");
	let i = (0, x.createRoot)(n);
	return i.render(/* @__PURE__ */ (0, k.jsx)(r, { context: t })), () => i.unmount();
}
export { ve as mount };
