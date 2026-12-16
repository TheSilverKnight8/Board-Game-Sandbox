import type { ComponentType } from 'react';
import type { PanelId } from '../lib/store';
import { ConsolePanel } from './ConsolePanel';
import { DataTable } from './DataTable';
import { Designer } from './Designer';
import { Properties } from './Properties';
import { ProjectTree } from './ProjectTree';
import { RulesPanel } from './RulesPanel';

export const PANEL_COMPONENTS: Record<PanelId, ComponentType> = {
  tree: ProjectTree,
  properties: Properties,
  console: ConsolePanel,
  designer: Designer,
  table: DataTable,
  rules: RulesPanel,
};
