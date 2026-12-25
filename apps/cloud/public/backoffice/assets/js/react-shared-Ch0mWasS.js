// resources/js/backoffice/shared/billing-target.ts
function e({ permissions: e }, t, n, r) {
	let i = `?id=${encodeURIComponent(n)}`;
	return t === "reembolso" ? {
		page: "refunds",
		href: "/backoffice/reembolsos",
		search: i,
		text: "Abrir reembolso"
	} : t === "divergencia" ? {
		page: "reconciliation",
		href: "/backoffice/conciliacao",
		search: i,
		text: "Analisar divergência"
	} : e.has("platform.companies.view") ? {
		page: "company-record",
		href: "/backoffice/empresa",
		search: `?id=${encodeURIComponent(r.id)}&aba=contrato`,
		text: "Abrir contrato"
	} : {
		page: "subscriptions",
		href: "/backoffice/assinaturas",
		search: `?q=${encodeURIComponent(r.name)}`,
		text: "Abrir contrato"
	};
}
export { e as t };
