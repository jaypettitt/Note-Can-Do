import { useState, type ComponentType } from 'react';
import { SidebarClassic } from './sidebar/SidebarClassic';
import { SidebarCurrent } from './sidebar/SidebarCurrent';
import { SidebarVariantSwitcher } from './sidebar/SidebarVariantSwitcher';
import {
  SIDEBAR_VARIANTS,
  type DocSidebarProps,
  type EditorVariantId,
  type SidebarVariantId,
  type SidebarVariantProps,
} from './sidebar/types';

export type { DocSidebarProps, EditorVariantId, SidebarVariantId };

const VARIANT_STORAGE_KEY = 'draftline_sidebar_variant_v1';

const VARIANT_COMPONENTS: Record<
  SidebarVariantId,
  ComponentType<SidebarVariantProps>
> = {
  classic: SidebarClassic,
  current: SidebarCurrent,
};

function loadInitialVariant(): SidebarVariantId {
  try {
    const saved = window.localStorage.getItem(VARIANT_STORAGE_KEY);
    if (saved && SIDEBAR_VARIANTS.some((v) => v.id === saved)) {
      return saved as SidebarVariantId;
    }
  } catch {
    // Ignore storage read restrictions
  }
  return 'current';
}

export function DocSidebar(props: DocSidebarProps) {
  const [activeVariant, setActiveVariant] = useState<SidebarVariantId>(() =>
    loadInitialVariant(),
  );

  const handleSelectVariant = (next: SidebarVariantId) => {
    setActiveVariant(next);
    try {
      window.localStorage.setItem(VARIANT_STORAGE_KEY, next);
    } catch {
      // Ignore storage write restrictions
    }
  };

  const VariantComponent =
    VARIANT_COMPONENTS[activeVariant] ?? SidebarCurrent;

  const content = (
    <VariantComponent
      {...props}
      variantSwitcher={
        <SidebarVariantSwitcher
          activeVariant={activeVariant}
          onSelectVariant={handleSelectVariant}
          editorVariant={props.editorVariant}
          onSelectEditorVariant={props.onSelectEditorVariant}
        />
      }
    />
  );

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
