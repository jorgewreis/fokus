import { notFound } from 'next/navigation';
import { legacyPage, legacyPages } from '../../legacy';
import { LegacyFrame } from '../legacy-frame';
import '../legacy.css';

// Lista fechada, como a do frame.php do site: qualquer outra chave é 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return legacyPages.map((page) => ({ chave: page.key }));
}

export default async function LegacyPageRoute({ params }: { params: Promise<{ chave: string }> }) {
  const { chave } = await params;
  const page = legacyPage(chave);
  if (!page) notFound();
  return <LegacyFrame pageKey={page.key} label={page.label} group={page.group} />;
}
