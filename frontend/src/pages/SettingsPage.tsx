import { Cog, Landmark, ListChecks, Sparkles, Tags, Users } from 'lucide-react';
import { useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AccountsPanel } from '../components/AccountsPanel';
import { AiPanel } from '../components/AiPanel';
import { PRODUCT_NAME } from '../components/BrandMark';
import { CategoriesPanel } from '../components/CategoriesPanel';
import { HouseholdPanel } from '../components/HouseholdPanel';
import { PageHeader } from '../components/PageHeader';
import { RulesPanel } from '../components/RulesPanel';
import { SystemPanel } from '../components/SystemPanel';
import { Tabs, type TabItem } from '../components/Tabs';
import { LEAVE_UNSAVED_PROMPT, UnsavedChangesContext, type UnsavedChangesGuard } from '../hooks/useUnsavedChanges';

type SettingsTab = 'accounts' | 'household' | 'categories' | 'rules' | 'ai' | 'system';

const TABS: ReadonlyArray<TabItem<SettingsTab>> = [
  { id: 'accounts', label: 'Contas', icon: Landmark },
  { id: 'household', label: 'Casa', icon: Users },
  { id: 'categories', label: 'Categorias', icon: Tags },
  { id: 'rules', label: 'Regras', icon: ListChecks },
  { id: 'ai', label: 'IA', icon: Sparkles },
  { id: 'system', label: 'Sistema', icon: Cog },
];

/** The URL holds the active tab (`?tab=accounts|household|categories|rules|ai|system`); anything else means Accounts. */
function readTab(params: URLSearchParams): SettingsTab {
  const tab = params.get('tab');
  return TABS.some((t) => t.id === tab) ? (tab as SettingsTab) : 'accounts';
}

function panelFor(tab: SettingsTab) {
  switch (tab) {
    case 'household':
      return <HouseholdPanel />;
    case 'categories':
      return <CategoriesPanel />;
    case 'rules':
      return <RulesPanel />;
    case 'ai':
      return <AiPanel />;
    case 'system':
      return <SystemPanel />;
    default:
      return <AccountsPanel />;
  }
}

export function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = readTab(searchParams);
  /** The open panel reports unsaved edits here, so switching tab (which unmounts it) asks first. */
  const dirtyRef = useRef(false);
  const guard = useMemo<UnsavedChangesGuard>(
    () => ({
      setDirty: (dirty) => {
        dirtyRef.current = dirty;
      },
    }),
    [],
  );

  function switchTab(next: SettingsTab) {
    if (next === tab) return;
    if (dirtyRef.current && !window.confirm(LEAVE_UNSAVED_PROMPT)) return;
    setSearchParams({ tab: next });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Configurações"
        description={`Suas contas, casa, categorias e regras, como ${PRODUCT_NAME} usa IA, e a versão que está em execução.`}
      />
      <Tabs tabs={TABS} active={tab} label="Seções de configurações" onChange={switchTab}>
        <UnsavedChangesContext.Provider value={guard}>{panelFor(tab)}</UnsavedChangesContext.Provider>
      </Tabs>
    </div>
  );
}
