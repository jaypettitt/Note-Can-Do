import { Sidebar } from './sidebar/Sidebar';
import type { DocSidebarProps } from './sidebar/types';

export type { DocSidebarProps };

export function DocSidebar(props: DocSidebarProps) {
  const content = <Sidebar {...props} />;

  return (
    <>
      <aside className="hidden lg:block w-72 shrink-0 h-screen sticky top-0">
        {content}
      </aside>

      {props.mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#111827]/30"
            onClick={props.onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full">
            {content}
          </aside>
        </div>
      )}
    </>
  );
}
