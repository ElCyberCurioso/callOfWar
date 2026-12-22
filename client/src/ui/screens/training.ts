import { h } from '../dom';
import { t } from '../../localization';
import { type ScreenFactory } from '../app';
import { field, panel, select, toast } from '../components/kit';
import { draftFromRules, modeSelect, resolveDraft, rulesEditor, type RulesDraft } from '../components/rulesEditor';
import { listMaps, loadMapDef, drawMapPreview } from '../../core/maps';
import { services } from '../../core/services';
import { launchTraining } from '../launch';
import { getPrefs, updatePrefs } from '../../core/state';
import { MODE_BY_ID } from '@zf/shared/content/index';
import type { ModeId } from '@zf/shared/types/content';

const screen: ScreenFactory = async ({ router }) => {
  const maps = await listMaps();
  const saved = getPrefs().lastTraining as { mapId?: string; modeId?: ModeId; overrides?: RulesDraft['overrides']; mutators?: string[]; hardcore?: boolean } | undefined;
  let mapId = maps.find((m) => m.id === saved?.mapId)?.id ?? maps[0]?.id ?? 'foundry';
  let draft: RulesDraft = { modeId: saved?.modeId && MODE_BY_ID[saved.modeId] ? saved.modeId : 'tdm', overrides: saved?.overrides ?? { botCount: 6 }, mutators: saved?.mutators ?? [], hardcore: saved?.hardcore ?? false };
  if (draft.overrides.botCount === undefined) draft.overrides = { ...draft.overrides, botCount: 6 };
  const canvas = h('canvas', { class: 'mappreview' });
  const editorHost = h('div');
  const mapInfo = h('p', { class: 'muted' });
  const refreshMap = async (): Promise<void> => {
    const info = maps.find((m) => m.id === mapId);
    mapInfo.textContent = info?.description ?? '';
    drawMapPreview(canvas, await loadMapDef(mapId));
  };
  const renderEditor = (): void => {
    editorHost.replaceChildren(rulesEditor(draft, (d) => { draft = d; }));
  };
  renderEditor(); void refreshMap();
  const desc = h('p', { class: 'muted' }, MODE_BY_ID[draft.modeId]?.description ?? '');
  const start = async (): Promise<void> => {
    const rules = resolveDraft(draft);
    updatePrefs({ lastTraining: { mapId, modeId: draft.modeId, overrides: draft.overrides, mutators: draft.mutators, hardcore: draft.hardcore } });
    await launchTraining({ mapId, modeId: draft.modeId, rules, botCount: rules.botCount, botDifficulty: rules.botDifficulty, mutators: draft.mutators });
  };
  void services; void toast;
  const el = h('div', null,
    h('div', { class: 'screen-head' }, h('button', { class: 'back', onclick: () => router.navigate('/') }, '← ' + t('common.back')), h('h1', null, t('menu.training')), h('span', { class: 'sub' }, t('training.sub'))),
    h('div', { class: 'split' },
      panel(t('room.map'), field(t('room.map'), select(mapId, maps.map((m) => [m.id, m.name] as [string, string]), (v) => { mapId = v; void refreshMap(); })), canvas, mapInfo),
      h('div', { class: 'col' },
        panel(t('room.mode'), modeSelect(draft.modeId, (m) => { draft = { modeId: m, overrides: { botCount: resolveDraft(draft).botCount }, mutators: draft.mutators, hardcore: draft.hardcore }; desc.textContent = MODE_BY_ID[m]?.description ?? ''; renderEditor(); }), desc),
        panel(t('room.rules'), editorHost),
        h('div', null, h('button', { class: 'btn primary', onclick: () => void start() }, t('training.start'))))));
  void draftFromRules;
  return { el };
};
export default screen;
