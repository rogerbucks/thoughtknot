// Layout, tidy-up and command controls for the open container.

import { listLayouts } from './layout-registry.js';
import { applyAutoLayout } from './stage2-workspace-actions.js';
import { resolveEffectiveView } from './view-overrides.js';

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

export function renderStageToolbar(ctx) {
  const { doc, ui, local, slashPalette } = ctx;
  ui.toolbar.textContent = '';
  const addOptions = (sel, items) => {
    for (const [val, lbl] of items) {
      const opt = mk(doc, 'option', '', lbl);
      opt.value = val;
      sel.appendChild(opt);
    }
  };
  const layoutSel = mk(doc, 'select', 'tk-stage2-select');
  layoutSel.setAttribute('aria-label', 'Container layout');
  addOptions(
    layoutSel,
    listLayouts().map((l) => [l.mode, l.label]),
  );
  const eff = resolveEffectiveView(
    local.nodes.find((n) => n.id === local.activeContainerId),
    local.activeOverride,
  );
  layoutSel.value = eff.layout_mode;
  layoutSel.onchange = () => ctx.applyTemporaryOverride({ layout_mode: layoutSel.value });

  const autoSel = mk(doc, 'select', 'tk-stage2-select');
  autoSel.setAttribute('aria-label', '1-click auto-layout');
  addOptions(autoSel, [
    ['', 'Auto-Layout (1-click)…'],
    ['hierarchy', 'Top-Down Hierarchy'],
    ['cluster', 'Force / Cluster'],
    ['tidy_grid', 'Tidy Grid'],
    ['align_distribute', 'Align & Distribute'],
  ]);
  autoSel.onchange = async () => {
    const kind = autoSel.value;
    autoSel.value = '';
    if (kind) await applyAutoLayout(ctx, kind);
  };

  const btnCalm = mk(doc, 'button', `btn-tiny${eff.calmMode ? ' active' : ''}`, '/calm');
  btnCalm.type = 'button';
  btnCalm.onclick = () => ctx.toggleCalmMode();
  const btnSlash = mk(doc, 'button', 'btn-tiny', '/ Commands');
  btnSlash.type = 'button';
  btnSlash.onclick = () => slashPalette.open('/');
  ui.toolbar.append(layoutSel, autoSel, btnCalm, btnSlash);
}
