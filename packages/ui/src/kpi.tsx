'use client';

import NumberFlow, { type Format, usePrefersReducedMotion } from '@number-flow/react';
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';

/** Duração padrão quando o token `--law-motion-duration-slow` não estiver no documento. */
const FALLBACK_DURATION_MS = 600;
const EASING = 'cubic-bezier(.2, .7, .2, 1)';
/** Folga depois da duração para o odômetro assentar antes de virar texto simples. */
const FLOW_SETTLE_MS = 150;

const formatNumber = (value: number, format?: Intl.NumberFormatOptions) => value.toLocaleString('pt-BR', format);

/** Lê a duração do token de movimento; os números seguem o mesmo ritmo das demais animações do módulo. */
function motionDuration(): number {
  if (typeof document === 'undefined') return FALLBACK_DURATION_MS;
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--law-motion-duration-slow').trim();
  const parsed = raw.endsWith('ms') ? Number.parseFloat(raw) : raw.endsWith('s') ? Number.parseFloat(raw) * 1000 : Number.NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : FALLBACK_DURATION_MS;
}

type KpiNumberPhase =
  /** Ainda não apareceu na tela: o valor real está no DOM, mas transparente até a contagem de entrada. */
  | { kind: 'pending' }
  /** Odômetro em movimento até `to`. */
  | { kind: 'flow'; from: number; to: number }
  /** Em repouso: texto simples, sem elemento animado. */
  | { kind: 'rest'; value: number };

/**
 * Número com transição de odômetro (NumberFlow). Ao entrar na tela conta de zero até o valor; depois, cada
 * mudança transita do valor anterior para o novo. O NumberFlow só fica montado durante a transição: em
 * repouso o número é texto simples, sem shadow DOM, para leitor de tela, busca na página, cópia e testes.
 * Durante a transição a parte animada sai da árvore de acessibilidade e o valor real segue em texto.
 */
export function KpiNumber({ value, format, className }: { value: number; format?: Format; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduceMotion = usePrefersReducedMotion();
  const [duration] = useState(motionDuration);
  const [phase, setPhase] = useState<KpiNumberPhase>({ kind: 'pending' });

  // Mudança de valor depois da entrada: atualiza a fase durante a renderização (estado derivado, sem efeito).
  if (phase.kind === 'rest' && phase.value !== value) {
    setPhase(reduceMotion ? { kind: 'rest', value } : { kind: 'flow', from: phase.value, to: value });
  } else if (phase.kind === 'flow' && phase.to !== value) {
    setPhase({ ...phase, to: value });
  }

  useEffect(() => {
    const element = ref.current;
    if (phase.kind !== 'pending' || !element) return;
    const enter = () => setPhase(reduceMotion || value === 0 ? { kind: 'rest', value } : { kind: 'flow', from: 0, to: value });
    if (typeof IntersectionObserver === 'undefined') {
      const frame = requestAnimationFrame(enter);
      return () => cancelAnimationFrame(frame);
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      enter();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [phase.kind, reduceMotion, value]);

  const finish = useCallback(() => setPhase((current) => (current.kind === 'flow' ? { kind: 'rest', value: current.to } : current)), []);
  const classes = ['kpi-number', phase.kind === 'pending' ? 'kpi-number--pending' : '', className ?? ''].filter(Boolean).join(' ');
  return (
    <span ref={ref} className={classes}>
      {phase.kind === 'flow' ? (
        <>
          <span aria-hidden="true" className="kpi-number__flow">
            <KpiFlow from={phase.from} to={phase.to} format={format} duration={duration} onDone={finish} />
          </span>
          <span className="visually-hidden">{formatNumber(value, format)}</span>
        </>
      ) : formatNumber(phase.kind === 'rest' ? phase.value : value, format)}
    </span>
  );
}

/** Monta o odômetro no valor de partida e, no quadro seguinte, pede o valor de chegada; avisa ao terminar. */
function KpiFlow({ from, to, format, duration, onDone }: { from: number; to: number; format?: Format; duration: number; onDone: () => void }) {
  const [current, setCurrent] = useState(from);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setCurrent(to));
    const done = setTimeout(onDone, duration + FLOW_SETTLE_MS);
    return () => { cancelAnimationFrame(frame); clearTimeout(done); };
  }, [to, duration, onDone]);
  const timing = { duration, easing: EASING };
  return <NumberFlow value={current} locales="pt-BR" format={format} transformTiming={timing} spinTiming={timing} />;
}

export interface KpiChangeValue {
  /** Diferença entre o último valor e o do início do período. */
  delta: number;
  /** Período por extenso, como "7 dias". */
  period: string;
  /** Verdadeiro quando subir é ruim (tarefas vencidas); define a cor semântica. */
  worseWhenUp: boolean;
}

/** Texto lido por leitor de tela, sem depender da seta nem da cor. */
export function kpiChangeText({ delta, period }: Pick<KpiChangeValue, 'delta' | 'period'>): string {
  if (delta === 0) return `Sem variação em ${period}`;
  return `${delta > 0 ? 'Subiu' : 'Caiu'} ${formatNumber(Math.abs(delta))} em ${period}`;
}

export type KpiChangeTone = 'worse' | 'better' | 'flat';

export function kpiChangeTone({ delta, worseWhenUp }: Pick<KpiChangeValue, 'delta' | 'worseWhenUp'>): KpiChangeTone {
  if (delta === 0) return 'flat';
  return (delta > 0) === worseWhenUp ? 'worse' : 'better';
}

/** Indicador de variação: seta e cor para quem vê, frase completa para quem ouve. */
export function KpiChange({ delta, period, worseWhenUp }: KpiChangeValue) {
  const tone = kpiChangeTone({ delta, worseWhenUp });
  if (tone === 'flat') return <span className="kpi-change kpi-change--flat">{kpiChangeText({ delta, period })}</span>;
  return (
    <span className={`kpi-change kpi-change--${tone}`}>
      <span aria-hidden="true">{delta > 0 ? '▲' : '▼'} {formatNumber(Math.abs(delta))} em {period}</span>
      <span className="visually-hidden">{kpiChangeText({ delta, period })}</span>
    </span>
  );
}

const SPARK_WIDTH = 100;
const SPARK_HEIGHT = 24;
const SPARK_PAD = 2;

type SparkPoint = readonly [x: number, y: number];

/** Trechos contínuos da série, em coordenadas de 100 x 24. Dias sem registro (null) separam os trechos em vez de virarem zero. */
function sparkSegments(values: (number | null)[]): SparkPoint[][] {
  const known = values.filter((value): value is number => value !== null);
  if (known.length < 2 || values.length < 2) return [];
  const min = Math.min(...known);
  const max = Math.max(...known);
  const span = max - min || 1;
  const step = SPARK_WIDTH / (values.length - 1);
  const y = (value: number) => SPARK_PAD + (SPARK_HEIGHT - SPARK_PAD * 2) * (max === min ? 0.5 : 1 - (value - min) / span);
  const segments: SparkPoint[][] = [];
  let drawing = false;
  values.forEach((value, index) => {
    if (value === null) { drawing = false; return; }
    if (!drawing) segments.push([]);
    segments[segments.length - 1]!.push([index * step, y(value)]);
    drawing = true;
  });
  return segments;
}

const straight = (points: readonly SparkPoint[]) => points.map(([x, y], index) => `${index ? 'L' : 'M'}${round(x)} ${round(y)}`).join(' ');

/** Curva monotônica: suave, passa por todos os pontos e nunca sobe acima nem desce abaixo de dois vizinhos. */
export function smoothPath(points: readonly SparkPoint[]): string {
  const slope = (index: number) => (points[index + 1]![1] - points[index]![1]) / (points[index + 1]![0] - points[index]![0]);
  const last = points.length - 1;
  const tangent = points.map((_, index) => {
    if (last === 0) return 0;
    if (index === 0 || index === last) return slope(index === 0 ? 0 : last - 1);
    const [before, after] = [slope(index - 1), slope(index)];
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  return points.map(([x, y], index) => {
    if (index === 0) return `M${round(x)} ${round(y)}`;
    const [px, py] = points[index - 1]!;
    const third = (x - px) / 3;
    return `C${round(px + third)} ${round(py + tangent[index - 1]! * third)} ${round(x - third)} ${round(y - tangent[index]! * third)} ${round(x)} ${round(y)}`;
  }).join(' ');
}

/**
 * Caminho SVG da série, em coordenadas de 100 x 24. Dias sem registro (null) interrompem a linha em vez de
 * virarem zero, para não inventar queda. Devolve vazio quando não há ao menos dois pontos.
 */
export function sparklinePath(values: (number | null)[], { smooth = false }: { smooth?: boolean } = {}): string {
  return sparkSegments(values).map(smooth ? smoothPath : straight).join(' ');
}

/** A área sob a curva suave, fechada na base; um dia isolado não tem área. */
export function sparklineArea(values: (number | null)[]): string {
  return sparkSegments(values).filter((points) => points.length > 1)
    .map((points) => `${smoothPath(points)} L${round(points[points.length - 1]![0])} ${SPARK_HEIGHT} L${round(points[0]![0])} ${SPARK_HEIGHT} Z`).join(' ');
}

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Mini-série dos últimos dias, desenhada ao entrar; a descrição resume o começo e o fim da série.
 * `area` troca os segmentos retos pela curva suave, com preenchimento que se apaga para a esquerda.
 */
export function Sparkline({ values, label, area = false }: { values: (number | null)[]; label: string; area?: boolean }) {
  const fill = useId();
  const path = sparklinePath(values, { smooth: area });
  if (!path) return null;
  const known = values.filter((value): value is number => value !== null);
  const description = `${label}: de ${formatNumber(known[0])} a ${formatNumber(known[known.length - 1])}`;
  return (
    <svg className="kpi-spark" viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={description}>
      {area && (
        <>
          <linearGradient id={fill} x1="0" y1="1" x2="1" y2="0">
            <stop offset=".25" stopColor="currentColor" stopOpacity="0" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".38" />
          </linearGradient>
          <path className="kpi-spark__area" d={sparklineArea(values)} fill={`url(#${fill})`} />
        </>
      )}
      <path d={path} pathLength={1} />
    </svg>
  );
}

export interface KpiTileProps {
  title: string;
  value: number;
  unit?: ReactNode;
  hint?: ReactNode;
  /** Destaca o número em vermelho; quem chama decide (por exemplo, só quando há vencidas). */
  alert?: boolean;
  change?: KpiChangeValue | null;
  /** Série para a sparkline, do dia mais antigo ao mais recente. */
  series?: { values: (number | null)[]; label: string } | null;
  /** Posição na fileira, para a entrada escalonada. */
  index?: number;
  className?: string;
}

/** Cartão de indicador único do módulo: título, número animado, unidade, variação, série e dica. */
export function KpiTile({ title, value, unit, hint, alert, change, series, index = 0, className }: KpiTileProps) {
  const titleId = useId();
  return (
    <article className={className ? `kpi-tile law-glass ${className}` : 'kpi-tile law-glass'} style={{ '--i': index } as CSSProperties} aria-labelledby={titleId}>
      <h2 id={titleId} className="kpi-tile__title">{title}</h2>
      <p className={alert ? 'kpi-tile__value kpi-tile__value--alert' : 'kpi-tile__value'}>
        <KpiNumber value={value} />
        {unit !== undefined && unit !== '' && <span className="kpi-tile__unit">{unit}</span>}
      </p>
      {change && <p className="kpi-tile__change"><KpiChange {...change} /></p>}
      {series && <Sparkline values={series.values} label={series.label} />}
      {hint !== undefined && hint !== '' && <p className="kpi-tile__hint">{hint}</p>}
    </article>
  );
}
