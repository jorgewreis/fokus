export type DemoStatus = 'Aguardando confirmação' | 'Em andamento' | 'Concluída';

export const demoExpeditions = [
  {
    code: 'EXP-2026-0042',
    title: 'Requisição de informações · processo sintético 01',
    task: 'Revisar minuta de ofício',
    status: 'Aguardando confirmação',
    due: 'Hoje, 16:00',
    assignee: 'Equipe de secretaria',
    confidentiality: 3,
    tasks: 3,
  },
  {
    code: 'EXP-2026-0039',
    title: 'Diligência documental · processo sintético 02',
    task: 'Conferir documentos recebidos',
    status: 'Em andamento',
    due: 'Amanhã, 12:00',
    assignee: 'Marina Costa',
    confidentiality: 1,
    tasks: 2,
  },
  {
    code: 'EXP-2026-0036',
    title: 'Certidão de cumprimento · processo sintético 03',
    task: 'Preparar certidão',
    status: 'Concluída',
    due: 'Concluída ontem',
    assignee: 'Rafael Lima',
    confidentiality: 0,
    tasks: 1,
  },
] as const;

export const demoTasks = demoExpeditions.map((expedition) => ({
  id: `T-${expedition.code.slice(-4)}`,
  title: expedition.task,
  expedition: expedition.code,
  due: expedition.due,
  assignee: expedition.assignee,
  status: expedition.status,
  confidentiality: expedition.confidentiality,
}));
