'use client';

import { useRef } from 'react';
import { FloatingMenu } from '../floating-menu';
import { StreamIcon } from '../stream-icon';
import { useToast } from '../toaster';
import { downloadChartPng, downloadChartSvg, legendOf } from './chart-export';

/** Gráficos SVG que podem ser baixados. O de colunas é HTML e já tem a tabela e o CSV auditado. */
const CHART_SELECTOR = 'svg.analytics__donut, .analytics__plot svg, svg.heatmap__svg';

/** Menu "Baixar gráfico" no cabeçalho de um cartão: PNG para documento e apresentação, SVG para editar. */
export function ChartExportMenu({ title }: { title: string }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const toast = useToast();

  const run = async (format: 'png' | 'svg') => {
    const card = anchor.current?.closest('section');
    const chart = card?.querySelector<SVGSVGElement>(CHART_SELECTOR);
    if (!card || !chart) {
      toast({ message: 'Não há gráfico para baixar neste cartão.', tone: 'alert' });
      return;
    }
    try {
      if (format === 'png') await downloadChartPng(chart, title, legendOf(card));
      else downloadChartSvg(chart, title, legendOf(card));
      toast({ message: `${title}: ${format.toUpperCase()} baixado.` });
    } catch {
      toast({ message: `Não foi possível gerar o ${format.toUpperCase()} de ${title}. Tente o outro formato.`, tone: 'alert' });
    }
  };

  return (
    <span ref={anchor} className="analytics__menu">
      <FloatingMenu label={`Baixar o gráfico ${title}`} triggerClassName="analytics__more" triggerContent={<StreamIcon name="Arrow-Down-1--Streamline-Ultimate.png" />}
        menuClassName="analytics__popover fs-card chart-export" menuRole="dialog" menuWidth={200} panelLabel={`Baixar ${title}`}>
        {({ close }) => <>
          <button type="button" className="chart-export__item" onClick={() => { close(); void run('png'); }}>Baixar PNG</button>
          <button type="button" className="chart-export__item" onClick={() => { close(); void run('svg'); }}>Baixar SVG</button>
        </>}
      </FloatingMenu>
    </span>
  );
}
