'use client';

/**
 * Matriz de cubos: uma coluna por semana, uma linha por dia (segunda a domingo não importa aqui; a ordem é a do histórico).
 * A intensidade do verde acompanha o valor relativo ao maior dia da série. Dias sem gravação ficam vazios.
 */
export function CubeMatrix({ values, label }: { values: (number | null)[]; label: string }) {
  const max = Math.max(0, ...values.filter((value): value is number => value !== null));
  const weeks: (number | null)[][] = [];
  for (let start = 0; start < values.length; start += 7) weeks.push(values.slice(start, start + 7));
  return (
    <div className="cube-matrix" role="img" aria-label={label}>
      {weeks.map((week, column) => (
        <div className="cube-matrix__col" key={column}>
          {week.map((value, row) => (
            <i key={row} className={`cube cube--${level(value, max)}`} />
          ))}
        </div>
      ))}
    </div>
  );
}

function level(value: number | null, max: number): 'gap' | 'zero' | 'low' | 'mid' | 'high' {
  if (value === null) return 'gap';
  if (value === 0 || max === 0) return 'zero';
  const ratio = value / max;
  if (ratio <= 0.34) return 'low';
  if (ratio <= 0.67) return 'mid';
  return 'high';
}
