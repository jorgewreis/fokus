import { ProcessPage } from '../../../processes/process-page';
import '../../../tasks/tasks.css';
import '../../../processes/processes.css';

export default async function ProcessRoute({ params }: { params: Promise<{ cnj: string }> }) {
  const { cnj } = await params;
  return <ProcessPage cnj={decodeURIComponent(cnj)} />;
}
