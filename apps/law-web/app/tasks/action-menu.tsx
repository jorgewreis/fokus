import { Icon } from '@fokus/ui';
import type { ReactNode } from 'react';
import { FloatingMenu } from '../floating-menu';
import './action-menu.css';

/** A "⋯" menu rendered in a portal, so scroll areas and cards never clip it; closes on Escape, outside click and after an action. */
export function ActionMenu({ label, children }: { label: string; children: ReactNode }) {
  return (
    <FloatingMenu label={label} triggerClassName="task-menu-trigger" triggerContent={<Icon name="ellipsis" />}
      menuClassName="task-menu-panel" menuWidth={200}>
      {({ close }) => (
        <ul onClick={(event) => { if ((event.target as HTMLElement).closest('button')) close(); }}>{children}</ul>
      )}
    </FloatingMenu>
  );
}
