import { h } from '../dom';
import { t } from '../../localization';
import { type ScreenFactory } from '../app';
import { resolveDraft, rulesEditor, type RulesDraft } from '../components/rulesEditor';
import { listMaps } from '../../core/maps';
import { launchTraining } from '../launch';
import { getPrefs, updatePrefs } from '../../core/state';
import { MODE_BY_ID } from '@zf/shared/content/index';
import type { ModeId } from '@zf/shared/types/content';
import { mapChoices, modeChoices, screenHead } from '../components/visual';
import { briefing } from './play';

const screen: ScreenFactory = async ({ router }) => {
  const maps = await listMaps();
  const saved = getPrefs().lastTraining as { mapId?: string; modeId?: ModeId; overrides?: RulesDraft['overrides']; mutators?: string[]; hardcore?: boolean } | undefined;
  let mapId = maps.find((m) => m.id === saved?.mapId)?.id ?? maps[0]?.id ?? 'foundry';
  let draft: RulesDraft = { modeId: saved?.modeId && MODE_BY_ID[saved.modeId] ? saved.modeId : 'tdm', overrides: saved?.overrides ?? { botCount: 6 }, mutators: saved?.mutators ?? [], hardcore: saved?.hardcore ?? false };
  if (draft.overrides.botCount === undefined) draft.overrides = { ...draft.overrides, botCount: 6 };
  const card = h('div');
  const editorHost = h('div');
  const drawCard = (): void => {
    const info = maps.find((m) => m.id === mapId);
    card.replaceChildren(briefing(mapId, info?.name ?? mapId, draft.modeId));
  };
  const renderEditor = (): void => { editorHost.replaceChildren(rulesEditor(draft, (d) => { draft = d; })); };
  renderEditor(); drawCard();
  const start = async (): Promise<void> => {
    const rules = resolveDraft(draft);
    updatePrefs({ lastTraining: { mapId, modeId: draft.modeId, overrides: draft.overrides, mutators: draft.mutators, hardcore: draft.hardcore } });
    await launchTraining({ mapId, modeId: draft.modeId, rules, botCount: rules.botCount, botDifficulty: rules.botDifficulty, mutators: draft.mutators });
  };
  const pickMode = (m: ModeId): void => {
    draft = { modeId: m, overrides: { botCount: resolveDraft(draft).botCount }, mutators: draft.mutators, hardcore: draft.hardcore };
    renderEditor(); drawCard();
  };
  const el = h('div', null,
    screenHead(t('menu.training'), () => router.navigate('/'), { help: t('training.sub') }),
    h('div', { class: 'setup' },
      h('div', { class: 'stack' },
        h('section', null, h('h3', { class: 'sec' }, t('room.map')), mapChoices(maps.map((m) => ({ ...m })), mapId, (v) => { mapId = v; drawCard(); })),
        h('section', null, h('h3', { class: 'sec' }, t('room.mode')), modeChoices(draft.modeId, pickMode))),
      h('div', { class: 'col side' }, card, h('button', { class: 'btn primary big', onclick: () => void start() }, t('training.start')), h('section', { class: 'panel' }, editorHost))));
  return { el };
};
export default screen;
