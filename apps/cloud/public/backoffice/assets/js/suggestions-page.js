import { T as e, _ as t, a as n, b as r, c as i, d as a, f as o, g as s, i as c, m as l, n as u, o as d, r as f, s as p, u as m, v as h, w as g } from "./react-shared-8uTN4gXr.js";
import { t as _ } from "./react-shared-DZ91j4MP.js";
import { t as v } from "./react-shared-CjGVjaV1.js";
// resources/js/backoffice/suggestions/format.ts
var y = e(), b = g(), x = {
	problema: "Problema",
	melhoria: "Melhoria",
	funcionalidade: "Nova funcionalidade"
}, S = {
	inicio: "Início",
	expedicoes: "Expedições",
	processos: "Processos",
	pessoas: "Pessoas",
	sistema: "Gestão do Sistema",
	novo: "Módulo novo",
	geral: "O sistema todo"
}, C = {
	recebida: ["Recebida", "warning"],
	em_analise: ["Em análise", "info"],
	planejada: ["Planejada", "info"],
	em_desenvolvimento: ["Em desenvolvimento", "info"],
	concluida: ["Concluída", "success"],
	rejeitada: ["Rejeitada", "danger"],
	repetida: ["Repetida", "secondary"]
}, w = [
	"recebida",
	"em_analise",
	"planejada",
	"em_desenvolvimento",
	"concluida",
	"rejeitada"
], T = {
	ajudando: ["Está ajudando", "success"],
	pode_melhorar: ["Pode melhorar", "warning"],
	atrapalhando: ["Está atrapalhando", "danger"]
}, E = l(), D = {
	ativo: ["No beta", "success"],
	agendado: ["Agendado", "info"],
	encerrado: ["Encerrado", "secondary"]
};
function O({ context: e }) {
	let [l, d] = (0, y.useState)(1), [p, m] = (0, y.useState)(!1), h = (0, y.useRef)(null), { data: g, error: b, loading: x, retry: S } = u(e, `/backoffice/law-suggestions/beta?page=${l}`, "Não foi possível carregar o beta."), C = v(e, S, "a lista de participantes"), w = () => {
		m(!1), h.current?.focus();
	}, O = async ({ id: e, company: t }) => {
		await window.BackofficeDialog.confirm({
			title: "Encerrar a participação?",
			message: `${t.name} perde o destaque do beta e os lembretes. O acesso ao Law e a assinatura não mudam.`,
			confirmText: "Encerrar participação"
		}) && await C.run(`/backoffice/law-suggestions/beta/${e}/end`, { done: "Participação encerrada." });
	};
	return /* @__PURE__ */ (0, E.jsxs)(E.Fragment, { children: [
		/* @__PURE__ */ (0, E.jsx)(c, {
			context: e,
			title: "Beta do Law",
			description: "Quem está no período de teste e o que está achando. Incluir aqui não libera acesso nem muda a assinatura.",
			children: /* @__PURE__ */ (0, E.jsxs)("button", {
				ref: h,
				className: "fs-btn fs-btn-primary",
				id: "beta-add",
				type: "button",
				"aria-expanded": p,
				onClick: () => {
					C.clear(), m(!0);
				},
				children: [/* @__PURE__ */ (0, E.jsx)("img", {
					src: "/backoffice/assets/icons/Add-Square--Streamline-Ultimate.png",
					alt: ""
				}), "Incluir empresa"]
			})
		}),
		C.notice && /* @__PURE__ */ (0, E.jsx)(f, { ...C.notice }),
		b ? /* @__PURE__ */ (0, E.jsx)(a, {
			id: "beta-title",
			title: "Participantes",
			children: /* @__PURE__ */ (0, E.jsx)(i, {
				message: b,
				onRetry: S
			})
		}) : g ? /* @__PURE__ */ (0, E.jsxs)(E.Fragment, { children: [
			p && /* @__PURE__ */ (0, E.jsx)(k, {
				companies: g.companies,
				action: C,
				onDone: w,
				onCancel: w
			}),
			/* @__PURE__ */ (0, E.jsx)(a, {
				id: "beta-title",
				title: "Participantes",
				subtitle: "No Law, a empresa vê o destaque do beta e recebe um lembrete a cada quinzena para dizer o que está achando.",
				children: g.participants.length === 0 ? /* @__PURE__ */ (0, E.jsx)(n, { children: "Nenhuma empresa no beta ainda." }) : /* @__PURE__ */ (0, E.jsx)("div", {
					className: "fs-table-responsive backoffice-data-table",
					"aria-busy": x,
					children: /* @__PURE__ */ (0, E.jsxs)("table", {
						className: "fs-table fs-table-records fs-table-hover",
						"aria-labelledby": "beta-title",
						children: [/* @__PURE__ */ (0, E.jsx)("thead", { children: /* @__PURE__ */ (0, E.jsxs)("tr", { children: [
							/* @__PURE__ */ (0, E.jsx)("th", {
								className: "backoffice-col--primary",
								scope: "col",
								children: "Empresa"
							}),
							/* @__PURE__ */ (0, E.jsx)("th", {
								scope: "col",
								children: "Início"
							}),
							/* @__PURE__ */ (0, E.jsx)("th", {
								scope: "col",
								children: "Fim"
							}),
							/* @__PURE__ */ (0, E.jsx)("th", {
								scope: "col",
								children: "Situação"
							}),
							/* @__PURE__ */ (0, E.jsx)("th", {
								className: "backoffice-col--action",
								scope: "col",
								children: /* @__PURE__ */ (0, E.jsx)("span", {
									className: "fs-u-visually-hidden",
									children: "Ações"
								})
							})
						] }) }), /* @__PURE__ */ (0, E.jsx)("tbody", { children: g.participants.map((e) => /* @__PURE__ */ (0, E.jsxs)("tr", { children: [
							/* @__PURE__ */ (0, E.jsx)("th", {
								className: "backoffice-col--primary",
								scope: "row",
								"data-label": "Empresa",
								children: /* @__PURE__ */ (0, E.jsx)("strong", { children: e.company.name })
							}),
							/* @__PURE__ */ (0, E.jsx)("td", {
								"data-label": "Início",
								children: s(e.starts_on)
							}),
							/* @__PURE__ */ (0, E.jsx)("td", {
								"data-label": "Fim",
								children: s(e.ends_on)
							}),
							/* @__PURE__ */ (0, E.jsx)("td", {
								"data-label": "Situação",
								children: /* @__PURE__ */ (0, E.jsx)(o, {
									value: e.state,
									labels: D
								})
							}),
							/* @__PURE__ */ (0, E.jsx)("td", {
								className: "backoffice-col--action",
								"data-label": "Ações",
								children: e.state !== "encerrado" && /* @__PURE__ */ (0, E.jsx)("button", {
									className: "backoffice-link",
									type: "button",
									disabled: C.busy,
									"aria-label": `Encerrar a participação de ${e.company.name}`,
									onClick: () => void O(e),
									children: "Encerrar"
								})
							})
						] }, e.id)) })]
					})
				})
			}),
			/* @__PURE__ */ (0, E.jsxs)(a, {
				id: "beta-opinions",
				title: t(g.meta.total, "opinião", "opiniões"),
				subtitle: "Da mais recente à mais antiga.",
				children: [g.data.length === 0 ? /* @__PURE__ */ (0, E.jsx)(n, { children: "Nenhuma opinião recebida ainda." }) : /* @__PURE__ */ (0, E.jsx)("ul", {
					className: "backoffice-timeline",
					children: g.data.map((e) => /* @__PURE__ */ (0, E.jsxs)("li", { children: [/* @__PURE__ */ (0, E.jsx)("time", {
						dateTime: e.created_at,
						children: r(e.created_at)
					}), /* @__PURE__ */ (0, E.jsxs)("div", { children: [
						/* @__PURE__ */ (0, E.jsx)("strong", { children: /* @__PURE__ */ (0, E.jsx)(o, {
							value: e.rating,
							labels: T
						}) }),
						/* @__PURE__ */ (0, E.jsxs)("span", { children: [
							e.author ?? "Conta removida",
							", ",
							e.company.name
						] }),
						e.comment && /* @__PURE__ */ (0, E.jsx)("span", { children: e.comment })
					] })] }, e.id))
				}), /* @__PURE__ */ (0, E.jsx)(_, {
					label: "Páginas de opiniões",
					meta: g.meta,
					loading: x,
					onPage: d
				})]
			})
		] }) : /* @__PURE__ */ (0, E.jsx)(a, {
			id: "beta-title",
			title: "Participantes",
			children: /* @__PURE__ */ (0, E.jsx)("p", {
				className: "backoffice-list-note",
				role: "status",
				children: "Carregando…"
			})
		})
	] });
}
function k({ companies: e, action: { busy: t, run: r }, onDone: i, onCancel: o }) {
	return /* @__PURE__ */ (0, E.jsx)(a, {
		id: "beta-form-title",
		title: "Incluir empresa no beta",
		children: e.length === 0 ? /* @__PURE__ */ (0, E.jsx)(n, { children: "Nenhuma empresa tem unidade ligada ao Law." }) : /* @__PURE__ */ (0, E.jsxs)("form", {
			className: "team-form",
			"aria-labelledby": "beta-form-title",
			onSubmit: (e) => {
				e.preventDefault(), r("/backoffice/law-suggestions/beta", {
					body: Object.fromEntries(new FormData(e.currentTarget)),
					done: "Empresa incluída no beta.",
					onDone: i
				});
			},
			children: [
				/* @__PURE__ */ (0, E.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "beta-company",
					children: [/* @__PURE__ */ (0, E.jsx)("span", { children: "Empresa" }), /* @__PURE__ */ (0, E.jsx)("select", {
						className: "fs-form-select",
						id: "beta-company",
						name: "company_id",
						autoFocus: !0,
						required: !0,
						children: e.map(({ id: e, name: t }) => /* @__PURE__ */ (0, E.jsx)("option", {
							value: e,
							children: t
						}, e))
					})]
				}),
				/* @__PURE__ */ (0, E.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "beta-start",
					children: [/* @__PURE__ */ (0, E.jsx)("span", { children: "Início" }), /* @__PURE__ */ (0, E.jsx)("input", {
						className: "fs-form-control",
						id: "beta-start",
						name: "starts_on",
						type: "date",
						required: !0
					})]
				}),
				/* @__PURE__ */ (0, E.jsxs)("label", {
					className: "backoffice-field",
					htmlFor: "beta-end",
					children: [/* @__PURE__ */ (0, E.jsx)("span", { children: "Fim do período gratuito" }), /* @__PURE__ */ (0, E.jsx)("input", {
						className: "fs-form-control",
						id: "beta-end",
						name: "ends_on",
						type: "date",
						required: !0
					})]
				}),
				/* @__PURE__ */ (0, E.jsxs)("div", {
					className: "team-actions",
					children: [/* @__PURE__ */ (0, E.jsx)("button", {
						className: "fs-btn fs-btn-primary",
						type: "submit",
						disabled: t,
						children: t ? "Enviando…" : "Incluir"
					}), /* @__PURE__ */ (0, E.jsx)("button", {
						className: "fs-btn fs-btn-outline-primary",
						type: "button",
						onClick: o,
						children: "Cancelar"
					})]
				})
			]
		})
	});
}
// resources/js/backoffice/suggestions/record.tsx
function A({ context: e, id: t, action: n }) {
	let { data: s, error: c, loading: l, retry: d } = u(e, `/backoffice/law-suggestions/${t}`, "Não foi possível abrir a sugestão."), f = (0, y.useRef)(!1);
	if ((0, y.useEffect)(() => {
		s && !f.current && (f.current = !0, document.getElementById("suggestion-title")?.focus());
	}, [s]), c) return /* @__PURE__ */ (0, E.jsx)(a, {
		id: "suggestion-title",
		title: "Sugestão",
		children: /* @__PURE__ */ (0, E.jsx)(i, {
			message: c,
			onRetry: d
		})
	});
	if (!s) return /* @__PURE__ */ (0, E.jsx)(a, {
		id: "suggestion-title",
		title: "Sugestão",
		children: /* @__PURE__ */ (0, E.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	});
	let { suggestion: p } = s;
	return /* @__PURE__ */ (0, E.jsxs)(a, {
		id: "suggestion-title",
		title: p.code,
		subtitle: p.original.title,
		action: /* @__PURE__ */ (0, E.jsx)(o, {
			value: p.status,
			labels: C
		}),
		children: [
			/* @__PURE__ */ (0, E.jsxs)("dl", {
				className: "backoffice-facts team-facts",
				children: [
					/* @__PURE__ */ (0, E.jsxs)("div", { children: [/* @__PURE__ */ (0, E.jsx)("dt", { children: "Tipo" }), /* @__PURE__ */ (0, E.jsxs)("dd", { children: [x[p.kind], /* @__PURE__ */ (0, E.jsx)("span", { children: S[p.module] ?? p.module })] })] }),
					/* @__PURE__ */ (0, E.jsxs)("div", { children: [/* @__PURE__ */ (0, E.jsx)("dt", { children: "Autor" }), /* @__PURE__ */ (0, E.jsxs)("dd", { children: [p.author ?? "Conta removida", /* @__PURE__ */ (0, E.jsx)("span", { children: p.unit ?? "Unidade desligada" })] })] }),
					/* @__PURE__ */ (0, E.jsxs)("div", { children: [/* @__PURE__ */ (0, E.jsx)("dt", { children: "Empresa" }), /* @__PURE__ */ (0, E.jsx)("dd", { children: /* @__PURE__ */ (0, E.jsx)(m, {
						context: e,
						page: "company-record",
						href: "/backoffice/empresa",
						search: `?id=${encodeURIComponent(p.company.id)}`,
						className: "backoffice-link",
						children: p.company.name
					}) })] }),
					/* @__PURE__ */ (0, E.jsxs)("div", { children: [/* @__PURE__ */ (0, E.jsx)("dt", { children: "Enviada" }), /* @__PURE__ */ (0, E.jsx)("dd", { children: r(p.created_at) })] }),
					/* @__PURE__ */ (0, E.jsxs)("div", { children: [/* @__PURE__ */ (0, E.jsx)("dt", { children: "Pessoas que precisam" }), /* @__PURE__ */ (0, E.jsx)("dd", { children: p.votes })] }),
					p.page_path && /* @__PURE__ */ (0, E.jsxs)("div", { children: [/* @__PURE__ */ (0, E.jsx)("dt", { children: "Tela" }), /* @__PURE__ */ (0, E.jsxs)("dd", { children: [p.page_path, p.app_version && /* @__PURE__ */ (0, E.jsxs)("span", { children: ["Versão ", p.app_version] })] })] }),
					p.handled_by && /* @__PURE__ */ (0, E.jsxs)("div", { children: [/* @__PURE__ */ (0, E.jsx)("dt", { children: "Última avaliação" }), /* @__PURE__ */ (0, E.jsxs)("dd", { children: [r(p.status_at), /* @__PURE__ */ (0, E.jsxs)("span", { children: ["Por ", p.handled_by] })] })] })
				]
			}),
			/* @__PURE__ */ (0, E.jsxs)("p", {
				className: "team-text",
				children: [/* @__PURE__ */ (0, E.jsx)("strong", { children: "Texto original" }), `\n${p.original.text}`]
			}),
			p.merged_into && /* @__PURE__ */ (0, E.jsxs)("p", {
				className: "team-text",
				children: [
					"Unida à ",
					p.merged_into,
					". Salvar outra situação abaixo desfaz a união."
				]
			}),
			/* @__PURE__ */ (0, E.jsx)(j, {
				suggestion: p,
				action: n,
				busy: n.busy || l,
				onDone: d
			}, `${p.status}|${p.status_at}`),
			p.status !== "repetida" && /* @__PURE__ */ (0, E.jsx)(M, {
				suggestion: p,
				action: n,
				onDone: d
			})
		]
	});
}
function j({ suggestion: e, action: { run: t }, busy: n, onDone: r }) {
	let [i, a] = (0, y.useState)(e.status === "repetida" ? "recebida" : e.status), [o, s] = (0, y.useState)(e.published), c = async (n) => {
		n.preventDefault();
		let a = new FormData(n.currentTarget), s = (e) => String(a.get(e) ?? "").trim() || null;
		(!o || e.published || await window.BackofficeDialog.confirm({
			title: "Mostrar a todas as unidades?",
			confirmText: "Mostrar a todos",
			message: "O título e o texto públicos passam a aparecer para quem usa o Law em qualquer unidade. Confira se não citam pessoa, unidade ou processo."
		})) && await t(`/backoffice/law-suggestions/${e.id}/decide`, {
			body: {
				status: i,
				published: o,
				public_title: s("public_title"),
				public_text: s("public_text"),
				reply: s("reply"),
				tracker_url: s("tracker_url")
			},
			done: "Sugestão salva. O autor recebe o aviso no Law em até cinco minutos, quando a situação ou a resposta mudou.",
			onDone: r
		});
	};
	return /* @__PURE__ */ (0, E.jsxs)("form", {
		className: "team-form",
		"aria-label": `Avaliar ${e.code}`,
		onSubmit: (e) => void c(e),
		children: [
			/* @__PURE__ */ (0, E.jsxs)("label", {
				className: "backoffice-field",
				htmlFor: "suggestion-status",
				children: [/* @__PURE__ */ (0, E.jsx)("span", { children: "Situação" }), /* @__PURE__ */ (0, E.jsx)("select", {
					className: "fs-form-select",
					id: "suggestion-status",
					value: i,
					onChange: (e) => a(e.target.value),
					children: w.map((e) => /* @__PURE__ */ (0, E.jsx)("option", {
						value: e,
						children: C[e][0]
					}, e))
				})]
			}),
			/* @__PURE__ */ (0, E.jsxs)("label", {
				className: "backoffice-field",
				htmlFor: "suggestion-public-title",
				children: [/* @__PURE__ */ (0, E.jsx)("span", { children: "Título público" }), /* @__PURE__ */ (0, E.jsx)("input", {
					className: "fs-form-control",
					id: "suggestion-public-title",
					name: "public_title",
					minLength: 5,
					maxLength: 120,
					defaultValue: e.public_title ?? e.original.title,
					required: o
				})]
			}),
			/* @__PURE__ */ (0, E.jsxs)("div", {
				className: "backoffice-field",
				children: [
					/* @__PURE__ */ (0, E.jsx)("label", {
						htmlFor: "suggestion-public-text",
						children: "Texto público"
					}),
					/* @__PURE__ */ (0, E.jsx)("textarea", {
						className: "fs-form-control",
						id: "suggestion-public-text",
						name: "public_text",
						rows: 5,
						minLength: 10,
						maxLength: 1e3,
						defaultValue: e.public_text ?? e.original.text.slice(0, 1e3),
						required: o,
						"aria-describedby": "suggestion-public-hint"
					}),
					/* @__PURE__ */ (0, E.jsx)("small", {
						id: "suggestion-public-hint",
						children: "Começa com o texto do autor. Retire nome de pessoa, unidade, processo e o que for reservado."
					})
				]
			}),
			/* @__PURE__ */ (0, E.jsxs)("label", {
				className: "fs-form-check",
				htmlFor: "suggestion-published",
				children: [/* @__PURE__ */ (0, E.jsx)("input", {
					className: "fs-form-check-input",
					id: "suggestion-published",
					type: "checkbox",
					checked: o,
					onChange: (e) => s(e.target.checked)
				}), /* @__PURE__ */ (0, E.jsx)("span", {
					className: "fs-form-check-label",
					children: "Mostrar a todas as unidades, sem o nome do autor"
				})]
			}),
			/* @__PURE__ */ (0, E.jsxs)("div", {
				className: "backoffice-field",
				children: [
					/* @__PURE__ */ (0, E.jsx)("label", {
						htmlFor: "suggestion-reply",
						children: i === "rejeitada" ? "Motivo da rejeição" : "Resposta (opcional)"
					}),
					/* @__PURE__ */ (0, E.jsx)("textarea", {
						className: "fs-form-control",
						id: "suggestion-reply",
						name: "reply",
						rows: 3,
						minLength: 10,
						maxLength: 1e3,
						defaultValue: e.reply ?? "",
						required: i === "rejeitada",
						"aria-describedby": "suggestion-reply-hint"
					}),
					/* @__PURE__ */ (0, E.jsx)("small", {
						id: "suggestion-reply-hint",
						children: "Aparece junto da sugestão: para o autor e, se ela estiver visível a todos, para os demais."
					})
				]
			}),
			/* @__PURE__ */ (0, E.jsxs)("label", {
				className: "backoffice-field",
				htmlFor: "suggestion-tracker",
				children: [/* @__PURE__ */ (0, E.jsx)("span", { children: "Tarefa no Linear (opcional, só a equipe vê)" }), /* @__PURE__ */ (0, E.jsx)("input", {
					className: "fs-form-control",
					id: "suggestion-tracker",
					name: "tracker_url",
					type: "url",
					maxLength: 300,
					placeholder: "https://linear.app/…",
					defaultValue: e.tracker_url ?? ""
				})]
			}),
			/* @__PURE__ */ (0, E.jsx)("div", {
				className: "team-actions",
				children: /* @__PURE__ */ (0, E.jsx)("button", {
					className: "fs-btn fs-btn-primary",
					type: "submit",
					disabled: n,
					children: n ? "Enviando…" : "Salvar avaliação"
				})
			})
		]
	});
}
function M({ suggestion: e, action: { busy: t, run: n }, onDone: r }) {
	let [i, a] = (0, y.useState)(!1);
	return i ? /* @__PURE__ */ (0, E.jsxs)("form", {
		className: "team-form",
		"aria-label": `Unir ${e.code} a outra`,
		onSubmit: (t) => {
			t.preventDefault(), n(`/backoffice/law-suggestions/${e.id}/merge`, {
				body: { into: String(new FormData(t.currentTarget).get("into") ?? "").trim() },
				done: "Sugestões unidas. O autor passa a contar na sugestão principal.",
				onDone: r
			});
		},
		children: [/* @__PURE__ */ (0, E.jsxs)("div", {
			className: "backoffice-field",
			children: [
				/* @__PURE__ */ (0, E.jsx)("label", {
					htmlFor: "suggestion-into",
					children: "Código da sugestão principal"
				}),
				/* @__PURE__ */ (0, E.jsx)("input", {
					className: "fs-form-control",
					id: "suggestion-into",
					name: "into",
					pattern: "(SG-|sg-)?[0-9]{1,9}",
					placeholder: "SG-0012",
					autoFocus: !0,
					required: !0,
					"aria-describedby": "suggestion-into-hint"
				}),
				/* @__PURE__ */ (0, E.jsx)("small", {
					id: "suggestion-into-hint",
					children: "Esta sai da lista pública, e quem a pediu passa a contar na principal."
				})
			]
		}), /* @__PURE__ */ (0, E.jsxs)("div", {
			className: "team-actions",
			children: [/* @__PURE__ */ (0, E.jsx)("button", {
				className: "fs-btn fs-btn-primary",
				type: "submit",
				disabled: t,
				children: t ? "Enviando…" : "Unir"
			}), /* @__PURE__ */ (0, E.jsx)("button", {
				className: "fs-btn fs-btn-outline-primary",
				type: "button",
				onClick: () => a(!1),
				children: "Cancelar"
			})]
		})]
	}) : /* @__PURE__ */ (0, E.jsx)("div", {
		className: "team-actions",
		children: /* @__PURE__ */ (0, E.jsx)("button", {
			className: "fs-btn fs-btn-outline-primary",
			type: "button",
			onClick: () => a(!0),
			children: "Unir a outra igual"
		})
	});
}
// resources/js/backoffice/suggestions/suggestions.tsx
var N = {
	status: "",
	kind: "",
	search: "",
	page: 1
}, P = (e) => {
	let t = new URLSearchParams();
	for (let [n, r] of Object.entries(e)) r !== "" && t.set(n, String(r));
	return t.toString();
};
function F({ context: e }) {
	let [r, s] = (0, y.useState)({
		...N,
		status: "recebida"
	}), { data: l, error: m, loading: g, retry: b } = u(e, `/backoffice/law-suggestions?${P(r)}`, "Não foi possível carregar as sugestões."), w = v(e, b, "a situação da sugestão"), [T, D] = (0, y.useState)(() => Number(new URLSearchParams(location.search).get("sugestao")) || null), O = (e) => s((t) => ({
		...t,
		page: 1,
		...e
	})), k = (e) => {
		w.clear(), history.replaceState(history.state, "", `${location.pathname}?sugestao=${e}`), D(e);
	}, j = (e) => {
		e.preventDefault();
		let t = new FormData(e.currentTarget), n = String(t.get("search") ?? "").trim();
		O({
			search: n,
			kind: String(t.get("kind") ?? ""),
			...n ? { status: "" } : {}
		});
	}, M = l && Object.values(l.counts).reduce((e, t) => e + t, 0);
	return /* @__PURE__ */ (0, E.jsxs)(E.Fragment, { children: [
		/* @__PURE__ */ (0, E.jsx)(c, {
			context: e,
			title: "Sugestões do Law",
			description: "O que quem usa o Fokus Law sugere, pede ou informa. Só você e o autor leem o texto original."
		}),
		w.notice && /* @__PURE__ */ (0, E.jsx)(f, { ...w.notice }),
		/* @__PURE__ */ (0, E.jsxs)(a, {
			id: "suggestions-title",
			title: l ? t(l.meta.total, "sugestão", "sugestões") : "Sugestões",
			subtitle: "Da mais recente à mais antiga. Abra uma para escrever o texto público e responder.",
			children: [
				/* @__PURE__ */ (0, E.jsxs)("div", {
					className: "backoffice-filters",
					role: "group",
					"aria-label": "Situação",
					children: [/* @__PURE__ */ (0, E.jsx)(d, {
						label: "Todas",
						total: M,
						pressed: r.status === "",
						onClick: () => O({ status: "" })
					}), Object.keys(C).map((e) => /* @__PURE__ */ (0, E.jsx)(d, {
						label: C[e][0],
						total: l ? l.counts[e] ?? 0 : null,
						pressed: r.status === e,
						onClick: () => O({ status: e })
					}, e))]
				}),
				/* @__PURE__ */ (0, E.jsx)(p, {
					id: "suggestions-search",
					formKey: `${r.search}|${r.kind}`,
					label: "Buscar sugestões",
					filtered: !!(r.search || r.kind),
					applied: +!!r.kind,
					search: {
						name: "search",
						label: "Buscar",
						placeholder: "Código ou palavras do texto",
						maxLength: 120,
						value: r.search
					},
					onSubmit: j,
					onClear: () => O({
						search: "",
						kind: ""
					}),
					children: /* @__PURE__ */ (0, E.jsxs)("label", {
						className: "fs-form-label backoffice-list-field",
						htmlFor: "suggestions-kind",
						children: [/* @__PURE__ */ (0, E.jsx)("span", { children: "Tipo" }), /* @__PURE__ */ (0, E.jsxs)("select", {
							className: "fs-form-select",
							id: "suggestions-kind",
							name: "kind",
							defaultValue: r.kind,
							children: [/* @__PURE__ */ (0, E.jsx)("option", {
								value: "",
								children: "Todos"
							}), Object.entries(x).map(([e, t]) => /* @__PURE__ */ (0, E.jsx)("option", {
								value: e,
								children: t
							}, e))]
						})]
					})
				}),
				m ? /* @__PURE__ */ (0, E.jsx)(i, {
					message: m,
					onRetry: b
				}) : l ? l.data.length === 0 ? /* @__PURE__ */ (0, E.jsx)(n, { children: r.search || r.kind ? "Nenhuma sugestão com estes filtros." : r.status === "recebida" ? "Nenhuma sugestão esperando análise." : "Nenhuma sugestão nesta situação." }) : /* @__PURE__ */ (0, E.jsx)("div", {
					className: "fs-table-responsive backoffice-data-table",
					"aria-busy": g,
					children: /* @__PURE__ */ (0, E.jsxs)("table", {
						className: "fs-table fs-table-records fs-table-hover",
						"aria-labelledby": "suggestions-title",
						children: [/* @__PURE__ */ (0, E.jsx)("thead", { children: /* @__PURE__ */ (0, E.jsxs)("tr", { children: [
							/* @__PURE__ */ (0, E.jsx)("th", {
								className: "backoffice-col--primary",
								scope: "col",
								children: "Sugestão"
							}),
							/* @__PURE__ */ (0, E.jsx)("th", {
								scope: "col",
								children: "Tipo"
							}),
							/* @__PURE__ */ (0, E.jsx)("th", {
								scope: "col",
								children: "Unidade"
							}),
							/* @__PURE__ */ (0, E.jsx)("th", {
								scope: "col",
								children: "Pessoas"
							}),
							/* @__PURE__ */ (0, E.jsx)("th", {
								scope: "col",
								children: "Situação"
							})
						] }) }), /* @__PURE__ */ (0, E.jsx)("tbody", { children: l.data.map((e) => /* @__PURE__ */ (0, E.jsxs)("tr", {
							"data-selected": e.id === T || void 0,
							children: [
								/* @__PURE__ */ (0, E.jsxs)("th", {
									className: "backoffice-col--primary",
									scope: "row",
									"data-label": "Sugestão",
									children: [/* @__PURE__ */ (0, E.jsx)("button", {
										className: "backoffice-link",
										type: "button",
										"aria-pressed": e.id === T,
										onClick: () => k(e.id),
										children: e.code
									}), /* @__PURE__ */ (0, E.jsx)("small", { children: e.public_title ?? e.original.title })]
								}),
								/* @__PURE__ */ (0, E.jsxs)("td", {
									"data-label": "Tipo",
									children: [x[e.kind], /* @__PURE__ */ (0, E.jsx)("small", { children: S[e.module] ?? e.module })]
								}),
								/* @__PURE__ */ (0, E.jsxs)("td", {
									"data-label": "Unidade",
									children: [e.unit ?? "Unidade desligada", /* @__PURE__ */ (0, E.jsx)("small", { children: e.company.name })]
								}),
								/* @__PURE__ */ (0, E.jsx)("td", {
									"data-label": "Pessoas",
									children: e.votes
								}),
								/* @__PURE__ */ (0, E.jsxs)("td", {
									"data-label": "Situação",
									children: [/* @__PURE__ */ (0, E.jsx)(o, {
										value: e.status,
										labels: C
									}), /* @__PURE__ */ (0, E.jsxs)("small", { children: [
										e.published ? "Visível a todos" : "Só o autor vê",
										", ",
										h(e.status_at)
									] })]
								})
							]
						}, e.id)) })]
					})
				}) : /* @__PURE__ */ (0, E.jsx)("p", {
					className: "backoffice-list-note",
					role: "status",
					children: "Carregando…"
				}),
				l && /* @__PURE__ */ (0, E.jsx)(_, {
					label: "Páginas de sugestões",
					meta: l.meta,
					loading: g,
					onPage: (e) => O({ page: e })
				})
			]
		}),
		T && /* @__PURE__ */ (0, E.jsx)(A, {
			context: e,
			id: T,
			action: w
		}, T)
	] });
}
// resources/js/backoffice/suggestions/index.tsx
var I = {
	"law-suggestions": F,
	"law-beta": O
};
function L(e, t) {
	let n = e.querySelector("[data-suggestions]"), r = I[t.page];
	if (!n || !r) throw Error("A área de sugestões não encontrou a página pedida.");
	let i = (0, b.createRoot)(n);
	return i.render(/* @__PURE__ */ (0, E.jsx)(r, { context: t })), () => i.unmount();
}
export { L as mount };
