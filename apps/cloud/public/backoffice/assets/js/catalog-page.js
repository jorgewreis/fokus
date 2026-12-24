import { _ as e, a as t, c as n, f as r, g as i, h as a, i as o, m as s, n as c, o as l, p as u, r as d, s as f, t as p, u as m, v as h } from "./react-shared-DvN3Hcqv.js";
// resources/js/backoffice/catalog/parts.tsx
var g = e(), _ = h(), v = m(), y = {
	incluido: ["Novo", "info"],
	alterado: ["Alterado", "warning"],
	retirado: ["Sai do catálogo", "danger"]
}, b = {
	...y,
	publicado: ["Publicado", "success"],
	fora: ["Fora do catálogo", "secondary"]
}, x = {
	product: "Produto",
	plan: "Plano",
	module: "Módulo"
}, S = {
	name: "Nome",
	monthly_amount: "Preço mensal",
	module_code: "Código no Law",
	segment: "Segmento",
	segments: "Segmentos",
	modules: "Módulos",
	requires: "Depende de",
	incompatible: "Incompatível com",
	capabilities: "Recursos"
}, C = {
	description: "Descrição alterada",
	personalizations: "Personalizações alteradas"
}, w = {
	featured: ["Passa a ser destaque", "Deixa de ser destaque"],
	available_standalone: ["Passa a ser vendido avulso", "Deixa de ser vendido avulso"]
};
function T(e) {
	let [t, n] = (0, _.useState)(() => new URLSearchParams(location.search).get("produto")), r = c(e, `/backoffice/catalog/review${t ? `?product=${encodeURIComponent(t)}` : ""}`, "Não foi possível carregar o catálogo."), i = (e) => {
		E({ produto: e }), n(e);
	};
	return {
		...r,
		choose: i
	};
}
var E = (e) => history.replaceState(history.state, "", `${location.pathname}?${new URLSearchParams(e)}`);
function D({ context: e, title: t, description: n, review: r, onProduct: i, children: a }) {
	return /* @__PURE__ */ (0, v.jsxs)(v.Fragment, { children: [/* @__PURE__ */ (0, v.jsxs)("header", {
		className: "fs-page-layout backoffice-list-header",
		children: [/* @__PURE__ */ (0, v.jsxs)("div", {
			className: "fs-page-header-display",
			children: [
				/* @__PURE__ */ (0, v.jsx)("span", { children: "Catálogo" }),
				/* @__PURE__ */ (0, v.jsx)("h1", { children: t }),
				/* @__PURE__ */ (0, v.jsx)("p", { children: n })
			]
		}), /* @__PURE__ */ (0, v.jsxs)("div", {
			className: "catalog-actions",
			children: [r && r.products.length > 1 && /* @__PURE__ */ (0, v.jsxs)("label", {
				className: "catalog-field",
				htmlFor: "catalog-product",
				children: [/* @__PURE__ */ (0, v.jsx)("span", { children: "Produto" }), /* @__PURE__ */ (0, v.jsx)("select", {
					className: "fs-form-select",
					id: "catalog-product",
					value: r.product.code,
					onChange: (e) => i(e.target.value),
					children: r.products.map(({ code: e, name: t }) => /* @__PURE__ */ (0, v.jsx)("option", {
						value: e,
						children: t
					}, e))
				})]
			}), a]
		})]
	}), /* @__PURE__ */ (0, v.jsx)("div", {
		className: "catalog-tabs",
		dangerouslySetInnerHTML: { __html: e.areaTabs }
	})] });
}
function O({ changes: e, labelledBy: t }) {
	return /* @__PURE__ */ (0, v.jsx)("div", {
		className: "fs-table-responsive backoffice-data-table",
		children: /* @__PURE__ */ (0, v.jsxs)("table", {
			className: "fs-table fs-table-records fs-table-hover",
			"aria-labelledby": t,
			children: [/* @__PURE__ */ (0, v.jsx)("thead", { children: /* @__PURE__ */ (0, v.jsxs)("tr", { children: [
				/* @__PURE__ */ (0, v.jsx)("th", {
					className: "backoffice-col--primary",
					scope: "col",
					children: "Item"
				}),
				/* @__PURE__ */ (0, v.jsx)("th", {
					scope: "col",
					children: "O que muda"
				}),
				/* @__PURE__ */ (0, v.jsx)("th", {
					className: "backoffice-col--status",
					scope: "col",
					children: "Situação"
				})
			] }) }), /* @__PURE__ */ (0, v.jsx)("tbody", { children: e.map((e) => /* @__PURE__ */ (0, v.jsxs)("tr", { children: [
				/* @__PURE__ */ (0, v.jsxs)("th", {
					className: "backoffice-col--primary",
					scope: "row",
					"data-label": "Item",
					children: [/* @__PURE__ */ (0, v.jsx)("strong", { children: e.name }), /* @__PURE__ */ (0, v.jsx)("small", { children: x[e.type] })]
				}),
				/* @__PURE__ */ (0, v.jsx)("td", {
					"data-label": "O que muda",
					children: /* @__PURE__ */ (0, v.jsx)(k, { change: e })
				}),
				/* @__PURE__ */ (0, v.jsx)("td", {
					className: "backoffice-col--status",
					"data-label": "Situação",
					children: /* @__PURE__ */ (0, v.jsx)(n, {
						value: e.kind,
						labels: y
					})
				})
			] }, `${e.type}:${e.id}`)) })]
		})
	});
}
function k({ change: e }) {
	return e.kind === "incluido" ? "Entra no catálogo" : e.kind === "retirado" ? "Deixa de ser oferecido" : /* @__PURE__ */ (0, v.jsx)("ul", {
		className: "catalog-changes",
		children: e.fields.map((e) => /* @__PURE__ */ (0, v.jsx)("li", { children: A(e) }, e.field))
	});
}
function A({ field: e, from: t, to: n, added: r = [], removed: o = [] }) {
	if (C[e]) return C[e];
	if (w[e]) return w[e][+!n];
	let s = S[e] ?? i(e);
	if (t === void 0) {
		let t = e === "capabilities" || e === "segments", n = (e) => (t ? e.map(i) : e).join(", ");
		return `${s}: ${[r.length && `entra ${n(r)}`, o.length && `sai ${n(o)}`].filter(Boolean).join("; ")}`;
	}
	let c = (t) => e === "monthly_amount" ? a(Number(t)) : e === "segment" ? i(String(t)) : `“${t}”`;
	return `${s}: de ${c(t)} para ${c(n)}`;
}
var j = ({ companies: e, law_units: t }) => {
	if (!e) return "Nenhuma empresa tem contrato com o que muda.";
	let n = t ? `, e ${r(t, "unidade do Law está ligada", "unidades do Law estão ligadas")} a ${e === 1 ? "ela" : "elas"}` : "";
	return `${r(e, "empresa tem", "empresas têm")} contrato com o que muda${n}.`;
};
// resources/js/backoffice/catalog/matrix.tsx
function M({ context: e }) {
	let { data: t, error: n, loading: r, retry: i, choose: a } = T(e), s = t ? `?produto=${encodeURIComponent(t.product.code)}` : "", c = t?.product.version;
	return /* @__PURE__ */ (0, v.jsxs)(v.Fragment, { children: [/* @__PURE__ */ (0, v.jsxs)(D, {
		context: e,
		title: "Módulos por plano",
		description: "O que cada plano vende e o que ele libera no produto.",
		review: t,
		onProduct: a,
		children: [c && /* @__PURE__ */ (0, v.jsx)(l, {
			context: e,
			className: "fs-btn fs-btn-outline-primary",
			page: "catalog-publications",
			href: "/backoffice/publicacoes",
			search: `${s}&de=${c}&para=rascunho`,
			children: "Comparar versões"
		}), /* @__PURE__ */ (0, v.jsx)(l, {
			context: e,
			className: "fs-btn fs-btn-primary",
			page: "catalog-publications",
			href: "/backoffice/publicacoes",
			search: s,
			children: "Revisar e publicar"
		})]
	}), n ? /* @__PURE__ */ (0, v.jsx)(o, {
		message: n,
		onRetry: i
	}) : t ? /* @__PURE__ */ (0, v.jsxs)(v.Fragment, { children: [
		/* @__PURE__ */ (0, v.jsx)(P, { review: t }),
		/* @__PURE__ */ (0, v.jsx)(F, { review: t }),
		/* @__PURE__ */ (0, v.jsx)(f, {
			id: "catalog-matrix-title",
			title: `${t.product.name}: módulos por plano`,
			subtitle: "Como está no rascunho, com o que ainda não foi publicado.",
			children: t.modules.length === 0 ? /* @__PURE__ */ (0, v.jsx)(d, { children: "Nenhum módulo cadastrado neste produto." }) : /* @__PURE__ */ (0, v.jsx)(I, {
				review: t,
				loading: r
			})
		}),
		t.law_alerts.length > 0 && /* @__PURE__ */ (0, v.jsx)(f, {
			id: "catalog-law-title",
			title: "Conferência com o Law",
			subtitle: "Não impede a publicação, mas a unidade não recebe o que o plano promete.",
			children: /* @__PURE__ */ (0, v.jsx)("ul", {
				className: "catalog-alerts",
				children: N(t.law_alerts)
			})
		})
	] }) : /* @__PURE__ */ (0, v.jsx)("p", {
		className: "backoffice-list-note",
		role: "status",
		children: "Carregando…"
	})] });
}
function N(e) {
	let t = /* @__PURE__ */ new Map();
	for (let n of e) n.kind === "sem_correspondencia" && t.set(n.code, [...t.get(n.code) ?? [], n.module]);
	return [...[...t].map(([e, t]) => /* @__PURE__ */ (0, v.jsxs)("li", { children: [
		"O código ",
		/* @__PURE__ */ (0, v.jsx)("code", { children: e }),
		" não corresponde a nenhum módulo do Law, e quem contrata não recebe nada dele lá: ",
		t.join(", "),
		"."
	] }, e)), ...e.filter((e) => e.kind === "falta_dependencia").map(({ plan: e, module: t, requires: n }) => /* @__PURE__ */ (0, v.jsxs)("li", { children: [
		"No plano ",
		e,
		", falta ",
		n,
		": sem ele, o Law bloqueia ",
		t,
		"."
	] }, `${e}:${t}:${n}`))];
}
function P({ review: { product: e, changes: t, impact: n } }) {
	let i = {
		abertas: null,
		bloqueadas: "Enquanto a nova versão não for publicada, novas contratações ficam bloqueadas.",
		sem_versao: "Este produto ainda não tem versão publicada: ninguém consegue contratá-lo.",
		produto_inativo: "O produto está pausado: ninguém consegue contratá-lo."
	}[e.sales];
	return !i && t.length === 0 ? null : /* @__PURE__ */ (0, v.jsx)("div", {
		className: "fs-alert fs-alert-warning catalog-notice",
		children: /* @__PURE__ */ (0, v.jsxs)("p", { children: [
			t.length > 0 && /* @__PURE__ */ (0, v.jsxs)(v.Fragment, { children: [
				/* @__PURE__ */ (0, v.jsxs)("strong", { children: [
					"Rascunho com ",
					r(t.length, "alteração", "alterações"),
					"."
				] }),
				" ",
				j(n),
				" "
			] }),
			i,
			t.length > 0 && " Os contratos vigentes mantêm os módulos e o preço; a nova versão vale para novas contratações e trocas de plano."
		] })
	});
}
function F({ review: { product: e, changes: n, impact: i, law_alerts: a, modules: o } }) {
	return /* @__PURE__ */ (0, v.jsxs)("dl", {
		className: "backoffice-metrics",
		children: [
			/* @__PURE__ */ (0, v.jsx)(t, {
				label: "Versão publicada",
				value: e.release_version ?? (e.version ? `v${e.version}` : "Nenhuma"),
				note: e.published_at ? `em ${u(e.published_at)}` : "ainda não publicada"
			}),
			/* @__PURE__ */ (0, v.jsx)(t, {
				label: "Alterações no rascunho",
				value: n.length.toLocaleString("pt-BR"),
				note: i.price_changes ? `${r(i.price_changes, "plano muda", "planos mudam")} de preço` : "nenhum plano muda de preço"
			}),
			/* @__PURE__ */ (0, v.jsx)(t, {
				label: "Empresas afetadas",
				value: i.companies.toLocaleString("pt-BR"),
				note: o.some(({ law: e }) => e) ? r(i.law_units, "unidade do Law", "unidades do Law") : "com contrato do que muda"
			}),
			o.some(({ law: e }) => e) && /* @__PURE__ */ (0, v.jsx)(t, {
				label: "Alertas do Law",
				value: a.length.toLocaleString("pt-BR"),
				note: "códigos e dependências"
			})
		]
	});
}
function I({ review: { plans: e, modules: t }, loading: r }) {
	let i = t.some(({ law: e }) => e);
	return /* @__PURE__ */ (0, v.jsx)("div", {
		className: "fs-table-responsive backoffice-data-table",
		"aria-busy": r,
		children: /* @__PURE__ */ (0, v.jsxs)("table", {
			className: "fs-table fs-table-records fs-table-hover catalog-matrix",
			"aria-labelledby": "catalog-matrix-title",
			children: [/* @__PURE__ */ (0, v.jsx)("thead", { children: /* @__PURE__ */ (0, v.jsxs)("tr", { children: [
				/* @__PURE__ */ (0, v.jsx)("th", {
					className: "backoffice-col--primary",
					scope: "col",
					children: "Módulo"
				}),
				e.map((e) => /* @__PURE__ */ (0, v.jsxs)("th", {
					className: "catalog-plan",
					scope: "col",
					children: [/* @__PURE__ */ (0, v.jsx)("span", { children: e.name }), /* @__PURE__ */ (0, v.jsx)("small", { children: e.status === "ativo" ? a(e.monthly_amount) : "Pausado" })]
				}, e.id)),
				i && /* @__PURE__ */ (0, v.jsx)("th", {
					scope: "col",
					children: "O que libera no Law"
				}),
				/* @__PURE__ */ (0, v.jsx)("th", {
					className: "backoffice-col--status",
					scope: "col",
					children: "Situação"
				})
			] }) }), /* @__PURE__ */ (0, v.jsx)("tbody", { children: t.map((t) => /* @__PURE__ */ (0, v.jsxs)("tr", { children: [
				/* @__PURE__ */ (0, v.jsxs)("th", {
					className: "backoffice-col--primary",
					scope: "row",
					"data-label": "Módulo",
					children: [
						/* @__PURE__ */ (0, v.jsx)("strong", { children: t.name }),
						/* @__PURE__ */ (0, v.jsx)("small", {
							className: "backoffice-mono",
							children: t.code
						}),
						t.requires.length > 0 && /* @__PURE__ */ (0, v.jsxs)("small", { children: ["Depende de ", t.requires.join(", ")] })
					]
				}),
				e.map((e) => {
					let n = t.plan_ids.includes(e.id);
					return /* @__PURE__ */ (0, v.jsx)("td", {
						className: "catalog-plan",
						"data-label": e.name,
						"data-included": n,
						children: n ? "Incluído" : /* @__PURE__ */ (0, v.jsxs)(v.Fragment, { children: ["Não", /* @__PURE__ */ (0, v.jsx)("span", {
							className: "fs-u-visually-hidden",
							children: " incluído"
						})] })
					}, e.id);
				}),
				i && /* @__PURE__ */ (0, v.jsx)("td", {
					"data-label": "O que libera no Law",
					children: t.law && /* @__PURE__ */ (0, v.jsx)(L, { law: t.law })
				}),
				/* @__PURE__ */ (0, v.jsx)("td", {
					className: "backoffice-col--status",
					"data-label": "Situação",
					children: /* @__PURE__ */ (0, v.jsx)(n, {
						value: t.situation,
						labels: b
					})
				})
			] }, t.id)) })]
		})
	});
}
function L({ law: e }) {
	return e.status === "sem_correspondencia" ? /* @__PURE__ */ (0, v.jsx)(n, {
		value: e.status,
		labels: { sem_correspondencia: ["Sem correspondência", "danger"] }
	}) : e.status === "portal" ? /* @__PURE__ */ (0, v.jsx)("span", {
		className: "catalog-muted",
		children: "Law de advocacia, no portal"
	}) : /* @__PURE__ */ (0, v.jsxs)("div", { children: [/* @__PURE__ */ (0, v.jsx)("strong", { children: e.name }), e.requires.length > 0 && /* @__PURE__ */ (0, v.jsxs)("small", { children: ["Exige ", e.requires.join(", ")] })] });
}
// resources/js/backoffice/catalog/publications.tsx
var R = "rascunho";
function z({ context: e }) {
	let { data: t, error: n, loading: r, retry: i, choose: a } = T(e), [s, c] = (0, _.useState)(null), [l, u] = (0, _.useState)(() => {
		let e = new URLSearchParams(location.search), [t, n] = [e.get("de"), e.get("para")];
		return t && n ? {
			from: t,
			to: n
		} : null;
	}), d = (e) => {
		c(null), u(null), a(e);
	}, f = (0, _.useRef)(!1);
	(0, _.useEffect)(() => {
		f.current && document.getElementById("catalog-compare-title")?.focus(), f.current = !1;
	}, [l]);
	let p = (e) => {
		t && E({
			produto: t.product.code,
			de: e.from,
			para: e.to
		}), u(e);
	};
	return /* @__PURE__ */ (0, v.jsxs)(v.Fragment, { children: [
		/* @__PURE__ */ (0, v.jsx)(D, {
			context: e,
			title: "Publicações",
			description: "O que muda na próxima versão, quem é afetado e o que as anteriores mudaram.",
			review: t,
			onProduct: d
		}),
		s && /* @__PURE__ */ (0, v.jsx)("div", {
			className: `fs-alert fs-alert-${s.tone}`,
			role: s.tone === "danger" ? "alert" : "status",
			children: /* @__PURE__ */ (0, v.jsx)("p", { children: s.text })
		}),
		n ? /* @__PURE__ */ (0, v.jsx)(o, {
			message: n,
			onRetry: i
		}) : t ? /* @__PURE__ */ (0, v.jsxs)(v.Fragment, { children: [
			/* @__PURE__ */ (0, v.jsx)(B, {
				context: e,
				review: t,
				loading: r,
				onResult: (e) => {
					c(e), i(), document.getElementById("catalog-next-title")?.focus();
				}
			}, t.product.id),
			l && t.product.version && /* @__PURE__ */ (0, v.jsx)(U, {
				context: e,
				review: t,
				range: l,
				onRange: p
			}, t.fingerprint),
			/* @__PURE__ */ (0, v.jsx)(H, {
				review: t,
				onCompare: (e) => {
					f.current = !0, p(e);
				}
			})
		] }) : /* @__PURE__ */ (0, v.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Carregando…"
		})
	] });
}
function B({ context: e, review: t, loading: n, onResult: i }) {
	let { product: a, changes: o, blockers: s, impact: c, law_alerts: u } = t, [m, h] = (0, _.useState)(!1), g = o.length > 0 || a.sales !== "abertas", y = e.permissions.has("platform.catalog.publish"), b = async (n) => {
		if (n.preventDefault(), m) return;
		let r = new FormData(n.currentTarget);
		h(!0);
		try {
			let n = await e.api.request(`/backoffice/catalog/${encodeURIComponent(a.id)}/publish`, {
				method: "POST",
				body: {
					fingerprint: t.fingerprint,
					release_type: r.get("release_type"),
					reason: String(r.get("reason") ?? "").trim()
				}
			});
			e.signal.aborted || i({
				tone: "success",
				text: `Catálogo publicado na versão ${n.release_version ?? `v${n.version}`}.`
			});
		} catch (t) {
			e.signal.aborted || i({
				tone: "danger",
				text: p(t, "Não foi possível publicar o catálogo.")
			});
		} finally {
			e.signal.aborted || h(!1);
		}
	};
	return g ? /* @__PURE__ */ (0, v.jsxs)(f, {
		id: "catalog-next-title",
		title: "Próxima publicação",
		subtitle: V(t),
		children: [o.length > 0 && /* @__PURE__ */ (0, v.jsx)(O, {
			changes: o,
			labelledBy: "catalog-next-title"
		}), /* @__PURE__ */ (0, v.jsxs)("div", {
			className: "catalog-review",
			children: [
				o.length > 0 && /* @__PURE__ */ (0, v.jsxs)("p", { children: [
					j(c),
					" ",
					"Os contratos vigentes mantêm os módulos e o preço; a nova versão vale para novas contratações e trocas de plano."
				] }),
				u.length > 0 && /* @__PURE__ */ (0, v.jsxs)("p", { children: [
					/* @__PURE__ */ (0, v.jsx)(l, {
						context: e,
						className: "catalog-link",
						page: "catalog-matrix",
						href: "/backoffice/catalogo",
						search: `?produto=${encodeURIComponent(a.code)}`,
						children: r(u.length, "alerta do Law", "alertas do Law")
					}),
					" para conferir. Não ",
					u.length === 1 ? "impede" : "impedem",
					" a publicação."
				] }),
				s.length > 0 ? /* @__PURE__ */ (0, v.jsxs)("div", {
					className: "fs-alert fs-alert-danger",
					children: [/* @__PURE__ */ (0, v.jsx)("p", { children: "Corrija antes de publicar:" }), /* @__PURE__ */ (0, v.jsx)("ul", { children: s.map(({ message: e, item: t }) => /* @__PURE__ */ (0, v.jsx)("li", { children: t ? `${t}: ${e}` : e }, `${t}:${e}`)) })]
				}) : y ? /* @__PURE__ */ (0, v.jsxs)("form", {
					className: "catalog-publish",
					onSubmit: (e) => void b(e),
					children: [
						/* @__PURE__ */ (0, v.jsxs)("fieldset", {
							className: "release-choice",
							children: [
								/* @__PURE__ */ (0, v.jsx)("legend", { children: "Tipo de atualização" }),
								/* @__PURE__ */ (0, v.jsxs)("label", { children: [/* @__PURE__ */ (0, v.jsx)("input", {
									type: "radio",
									name: "release_type",
									value: "minor",
									defaultChecked: !0
								}), /* @__PURE__ */ (0, v.jsxs)("span", { children: [/* @__PURE__ */ (0, v.jsx)("strong", { children: "Minor" }), /* @__PURE__ */ (0, v.jsx)("small", { children: "Compatível com o que já é vendido, como um texto ou um preço." })] })] }),
								/* @__PURE__ */ (0, v.jsxs)("label", { children: [/* @__PURE__ */ (0, v.jsx)("input", {
									type: "radio",
									name: "release_type",
									value: "major"
								}), /* @__PURE__ */ (0, v.jsxs)("span", { children: [/* @__PURE__ */ (0, v.jsx)("strong", { children: "Major" }), /* @__PURE__ */ (0, v.jsx)("small", { children: "Muda a oferta, como um plano que entra, sai ou troca de módulos." })] })] })
							]
						}),
						/* @__PURE__ */ (0, v.jsxs)("label", {
							className: "catalog-field",
							htmlFor: "catalog-reason",
							children: [/* @__PURE__ */ (0, v.jsx)("span", { children: "Motivo" }), /* @__PURE__ */ (0, v.jsx)("textarea", {
								className: "fs-form-control",
								id: "catalog-reason",
								name: "reason",
								rows: 3,
								maxLength: 1e3,
								placeholder: "Aparece no histórico de versões"
							})]
						}),
						/* @__PURE__ */ (0, v.jsx)("button", {
							className: "fs-btn fs-btn-primary",
							type: "submit",
							disabled: m || n,
							children: m ? "Publicando…" : `Publicar ${a.name}`
						})
					]
				}) : /* @__PURE__ */ (0, v.jsx)("p", { children: "O seu perfil consulta o catálogo, mas não publica." })
			]
		})]
	}) : /* @__PURE__ */ (0, v.jsx)(f, {
		id: "catalog-next-title",
		title: "Próxima publicação",
		children: /* @__PURE__ */ (0, v.jsxs)(d, { children: [
			"Nada a publicar: o catálogo está igual à versão ",
			a.release_version ?? a.version,
			"."
		] })
	});
}
var V = ({ product: { sales: e, release_version: t, version: n }, changes: i }) => {
	if (e === "sem_versao") return "Este produto ainda não tem versão publicada: ninguém consegue contratá-lo.";
	let a = i.length ? `${r(i.length, "alteração", "alterações")} desde a versão ${t ?? n}.` : `Mesmo conteúdo da versão ${t ?? n}.`;
	return e === "bloqueadas" ? `${a} Novas contratações ficam bloqueadas até publicar.` : a;
};
function H({ review: { publications: e, publications_total: t }, onCompare: n }) {
	return /* @__PURE__ */ (0, v.jsx)(f, {
		id: "catalog-history-title",
		title: "Versões publicadas",
		subtitle: t > e.length ? `As ${e.length} mais recentes de ${t.toLocaleString("pt-BR")}.` : void 0,
		children: e.length === 0 ? /* @__PURE__ */ (0, v.jsx)(d, { children: "Nenhuma versão publicada." }) : /* @__PURE__ */ (0, v.jsx)("div", {
			className: "fs-table-responsive backoffice-data-table",
			children: /* @__PURE__ */ (0, v.jsxs)("table", {
				className: "fs-table fs-table-records fs-table-hover",
				"aria-labelledby": "catalog-history-title",
				children: [/* @__PURE__ */ (0, v.jsx)("thead", { children: /* @__PURE__ */ (0, v.jsxs)("tr", { children: [
					/* @__PURE__ */ (0, v.jsx)("th", {
						scope: "col",
						children: "Versão"
					}),
					/* @__PURE__ */ (0, v.jsx)("th", {
						scope: "col",
						children: "Data"
					}),
					/* @__PURE__ */ (0, v.jsx)("th", {
						scope: "col",
						children: "Quem publicou"
					}),
					/* @__PURE__ */ (0, v.jsx)("th", {
						scope: "col",
						children: "Motivo"
					}),
					/* @__PURE__ */ (0, v.jsx)("th", {
						className: "backoffice-col--actions",
						scope: "col",
						children: /* @__PURE__ */ (0, v.jsx)("span", {
							className: "fs-u-visually-hidden",
							children: "Ações"
						})
					})
				] }) }), /* @__PURE__ */ (0, v.jsx)("tbody", { children: e.map(({ version: t, release_version: r, published_at: i, published_by: a, reason: o }, c) => {
					let l = r ?? `v${t}`, u = e[c + 1];
					return /* @__PURE__ */ (0, v.jsxs)("tr", { children: [
						/* @__PURE__ */ (0, v.jsx)("th", {
							scope: "row",
							"data-label": "Versão",
							children: l
						}),
						/* @__PURE__ */ (0, v.jsx)("td", {
							"data-label": "Data",
							children: s(i)
						}),
						/* @__PURE__ */ (0, v.jsx)("td", {
							"data-label": "Quem publicou",
							children: a ?? "Não informado"
						}),
						/* @__PURE__ */ (0, v.jsx)("td", {
							"data-label": "Motivo",
							children: o ?? "Não informado"
						}),
						/* @__PURE__ */ (0, v.jsx)("td", {
							className: "backoffice-col--actions",
							"data-label": u && "Ações",
							children: u && /* @__PURE__ */ (0, v.jsxs)("button", {
								className: "catalog-link",
								type: "button",
								onClick: () => n({
									from: String(u.version),
									to: String(t)
								}),
								children: ["O que mudou", /* @__PURE__ */ (0, v.jsxs)("span", {
									className: "fs-u-visually-hidden",
									children: [" na versão ", l]
								})]
							})
						})
					] }, t);
				}) })]
			})
		})
	});
}
function U({ context: e, review: { product: t, publications: n }, range: r, onRange: i }) {
	let a = `/backoffice/catalog/${encodeURIComponent(t.id)}/compare?${new URLSearchParams({
		from: r.from,
		to: r.to
	})}`, { data: s, error: l, loading: u, retry: p } = c(e, a, "Não foi possível comparar as versões."), m = n.map(({ version: e, release_version: t }) => /* @__PURE__ */ (0, v.jsx)("option", {
		value: e,
		children: t ?? `v${e}`
	}, e));
	return /* @__PURE__ */ (0, v.jsx)(f, {
		id: "catalog-compare-title",
		title: "Comparar versões",
		action: /* @__PURE__ */ (0, v.jsxs)("div", {
			className: "catalog-range",
			children: [/* @__PURE__ */ (0, v.jsxs)("label", {
				className: "catalog-field",
				htmlFor: "catalog-from",
				children: [/* @__PURE__ */ (0, v.jsx)("span", { children: "De" }), /* @__PURE__ */ (0, v.jsx)("select", {
					className: "fs-form-select",
					id: "catalog-from",
					value: r.from,
					onChange: (e) => i({
						...r,
						from: e.target.value
					}),
					children: m
				})]
			}), /* @__PURE__ */ (0, v.jsxs)("label", {
				className: "catalog-field",
				htmlFor: "catalog-to",
				children: [/* @__PURE__ */ (0, v.jsx)("span", { children: "Com" }), /* @__PURE__ */ (0, v.jsxs)("select", {
					className: "fs-form-select",
					id: "catalog-to",
					value: r.to,
					onChange: (e) => i({
						...r,
						to: e.target.value
					}),
					children: [/* @__PURE__ */ (0, v.jsx)("option", {
						value: R,
						children: "Rascunho"
					}), m]
				})]
			})]
		}),
		children: l ? /* @__PURE__ */ (0, v.jsx)(o, {
			message: l,
			onRetry: p
		}) : s ? s.changes.length === 0 ? /* @__PURE__ */ (0, v.jsx)(d, { children: "Nenhuma diferença entre as duas." }) : /* @__PURE__ */ (0, v.jsx)("div", {
			"aria-busy": u,
			children: /* @__PURE__ */ (0, v.jsx)(O, {
				changes: s.changes,
				labelledBy: "catalog-compare-title"
			})
		}) : /* @__PURE__ */ (0, v.jsx)("p", {
			className: "backoffice-list-note",
			role: "status",
			children: "Comparando…"
		})
	});
}
// resources/js/backoffice/catalog/index.tsx
function W(e, t) {
	let n = e.querySelector("[data-catalog]");
	if (!n) throw Error("O catálogo não encontrou o seu contêiner.");
	let r = (0, g.createRoot)(n);
	return r.render(t.page === "catalog-publications" ? /* @__PURE__ */ (0, v.jsx)(z, { context: t }) : /* @__PURE__ */ (0, v.jsx)(M, { context: t })), () => r.unmount();
}
export { W as mount };
