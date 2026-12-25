const count = (value, one, many) => `${Number(value).toLocaleString("pt-BR")} ${Number(value) === 1 ? one : many}`;

/** Quem tem o plano ou o módulo no contrato, para a confirmação de pausa. A falha é dita: não vira "nenhuma empresa". */
export const pauseReach = async (api, type, item, signal) => {
    const noun = type === "modules" ? "módulo" : "plano";
    try {
        const { companies, law_units: units } = await api.request(`/backoffice/catalog/${type}/${item.id}/impact`, { signal });
        if (!companies) return `Nenhuma empresa tem este ${noun} no contrato.`;
        const reach = `${count(companies, "empresa tem", "empresas têm")} este ${noun} no contrato${units ? `, com ${count(units, "unidade ligada", "unidades ligadas")} ao Law` : ""}.`;
        // O Law de advocacia, dentro do portal, só libera módulo ativo e publicado.
        return type === "modules" && item.segments?.includes("advocacia")
            ? `${reach} No Law de advocacia, dentro do portal, o acesso a ele é cortado na hora.`
            : `${reach} Os contratos vigentes continuam.`;
    } catch {
        return `Não foi possível conferir quantas empresas têm este ${noun}.`;
    }
};
