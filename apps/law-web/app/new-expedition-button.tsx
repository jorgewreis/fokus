'use client';

import Button from '@atlaskit/button/default/button';
import { useRouter } from 'next/navigation';

export function NewExpeditionButton() {
  const router = useRouter();
  return <Button appearance="primary" onClick={() => router.push('/expeditions/new')}>Nova expedição</Button>;
}
