import { Setting } from 'obsidian';
import type { Controller } from '../controller';
import { message } from './text';
import { singleEmojiField } from './emoji-field';
import { PROJECT_HUES } from '../core/project-colors';
import { ManageProjectDialog, ProjectEmojiDialog, ProjectTransferDialog } from './dialogs';
import { actionFeedback, help, syncResult, openSettingsDialog, quietSettingsLabels } from './settings-feedback';

export function projectSettings(parent: HTMLElement, c: Controller): () => void {
  const root = parent.createDiv({ cls: 'planner-project-settings' });
  const tools = root.createDiv({ cls: 'planner-project-tools' });
  const search = tools.createEl('input', { type: 'search', placeholder: 'Search projects', attr: { 'aria-label': 'Search projects' } });
  const add = tools.createEl('form', { cls: 'planner-project-add-form' });
  const code = add.createEl('input', { type: 'text', placeholder: 'New code', attr: { 'aria-label': 'New project code' } });
  const emoji = singleEmojiField(add.createEl('input', { type: 'text', placeholder: 'Emoji (optional)', attr: { 'aria-label': 'New project emoji' } }));
  const submit = add.createEl('button', { type: 'submit', text: 'Add project' });
  const sync = tools.createEl('button', { text: 'Sync summaries' });
  help(sync, 'Add missing project definitions and update summary emojis.');
  tools.insertBefore(sync, add);
  const error = root.createDiv({ cls: 'planner-error', attr: { role: 'alert' } });
  const status = root.createDiv({ cls: 'planner-settings-status', attr: { role: 'status', 'aria-live': 'polite' } });
  const list = root.createDiv({ cls: 'planner-project-list' });
  const conflicts = root.createDiv({ cls: 'planner-emoji-conflicts' });
  // Always open: the group list is short and edited often, so it needs no toggle (0.2.143).
  const groups = root.createDiv({ cls: 'planner-review-settings planner-group-manager', attr: { role: 'group', 'aria-labelledby': 'planner-group-manager-title' } });
  groups.createDiv({ text: 'Groups', cls: 'planner-group-manager-title', attr: { id: 'planner-group-manager-title' } });
  const groupList = groups.createDiv({ cls: 'planner-group-list' });
  const groupForm = groups.createEl('form', { cls: 'planner-project-add-form' });
  const groupName = groupForm.createEl('input', { type: 'text', placeholder: 'New group', attr: { 'aria-label': 'New group name' } });
  groupForm.createEl('button', { type: 'submit', text: 'Add group' });
  // The project whose color swatches are open, if any; one at a time keeps the list calm.
  let palette: string | null = null;
  // After a color is chosen the swatches are gone, so focus returns to the project's color button.
  let refocus: string | null = null;
  const save = async (action: () => Promise<void | string>) => { try { error.empty(); status.empty(); status.setText(await action() ?? 'Saved.'); } catch (e) { error.setText(message(e)); } };
  const paint = () => {
    const focused = root.ownerDocument.activeElement;
    const focusName = refocus ?? (focused && root.contains(focused) ? focused.getAttribute('aria-label') ?? (focused as HTMLElement).dataset.plannerAccessibleName : null);
    refocus = null;
    list.empty(); groupList.empty(); conflicts.empty();
    if (c.issues.has('projects')) error.setText(c.issues.get('projects')!);
    for (const name of c.projectCodes().filter(value => value.toLowerCase().includes(search.value.trim().toLowerCase()))) {
      const row = list.createDiv({ cls: 'planner-project-setting-row' });
      const editEmoji = row.createEl('button', { text: c.settings.projectEmojis[name] ?? '+', attr: { 'aria-label': `Emoji for ${name}` } });
      editEmoji.onclick = () => openSettingsDialog(new ProjectEmojiDialog(c.app, c, name), editEmoji);
      help(editEmoji, 'Change project emoji');
      // A round swatch in the project's own color, beside its code shown in that color (0.3.16).
      const named = row.createDiv({ cls: 'planner-project-setting-name' });
      const hue = String(c.projectHue(name));
      const color = named.createEl('button', { cls: 'planner-color-button', attr: { type: 'button', 'aria-label': `Color for ${name}`, 'aria-expanded': String(palette === name) } });
      color.style.setProperty('--planner-project-hue', hue);
      help(color, 'Change project color');
      color.onclick = () => {
        palette = palette === name ? null : name; paint();
        list.querySelector<HTMLElement>('.planner-color-palette [aria-pressed="true"]')?.focus();
      };
      named.createEl('strong', { text: name, cls: 'planner-project-name' }).style.setProperty('--planner-project-hue', hue);
      const select = row.createEl('select', { attr: { 'aria-label': `Group for ${name}` } });
      select.createEl('option', { value: '', text: 'Unassigned' });
      c.settings.projectGroups.forEach((g, i) => select.createEl('option', { value: String(i), text: g.name }));
      const index = c.settings.projectGroups.findIndex(g => g.projects.includes(name)); select.value = index < 0 ? '' : String(index);
      select.onchange = () => {
        const selected = select.value === '' ? -1 : Number(select.value);
        // Move the project into at most one group.
        void save(() => c.setReviewPreferences(settings => ({ projectGroups: settings.projectGroups.map((g, i) => ({
          ...g, projects: [...g.projects.filter(p => p !== name), ...(i === selected ? [name] : [])]
        })) })));
      };
      const actions = row.createDiv({ cls: 'planner-project-setting-actions' });
      const transfer = actions.createEl('button', { text: 'Rename or merge', attr: { type: 'button', 'aria-label': `Rename or merge ${name}` } });
      transfer.onclick = () => openSettingsDialog(new ProjectTransferDialog(c.app, c, name), transfer);
      const remove = actions.createEl('button', { text: 'Remove', attr: { 'aria-label': `Remove ${name}` } });
      remove.onclick = () => openSettingsDialog(new ManageProjectDialog(c.app, c, name), remove);
      help(remove, 'Preview removal; choose whether activities stay.');
      if (palette === name) {
        const chosen = c.settings.projectColors[name];
        const swatches = row.createDiv({ cls: 'planner-color-palette', attr: { role: 'group', 'aria-label': `Colors for ${name}` } });
        const choose = (value: number | null) => { palette = null; refocus = `Color for ${name}`; void save(() => c.setProjectColor(name, value)); };
        for (const option of PROJECT_HUES) {
          const swatch = swatches.createEl('button', { cls: 'planner-color-swatch', attr: { type: 'button', 'aria-label': option.name, 'aria-pressed': String(chosen === option.hue) } });
          swatch.style.setProperty('--planner-project-hue', String(option.hue));
          help(swatch, `Use ${option.name} for ${name}`);
          swatch.onclick = () => choose(option.hue);
        }
        const automatic = swatches.createEl('button', { cls: 'planner-color-automatic', text: 'Automatic', attr: { type: 'button', 'aria-pressed': String(chosen === undefined) } });
        automatic.style.setProperty('--planner-project-hue', String(c.automaticProjectHue(name)));
        help(automatic, 'Use the color Planner picks for this project.');
        automatic.onclick = () => choose(null);
      }
    }
    for (const conflict of c.emojiConflicts()) {
      const row = conflicts.createDiv();
      row.createEl('p', { text: `${conflict.code}: summary ${conflict.emoji}, assigned ${conflict.assigned} (${conflict.path}:${conflict.line + 1})` });
      const source = row.createEl('button', { text: 'Open source' }); source.onclick = () => { void c.openSource(conflict.path, conflict.line); };
      const adopt = row.createEl('button', { text: 'Adopt summary emoji globally' }); adopt.onclick = () => { void save(() => c.resolveEmojiConflict(conflict, true)); };
      help(adopt, 'Use this emoji in project settings and all summaries.');
      const restore = row.createEl('button', { text: 'Restore assigned emoji' }); restore.onclick = () => { void save(() => c.resolveEmojiConflict(conflict, false)); };
      help(restore, 'Use the assigned emoji in this summary.');
    }
    for (const [index, group] of c.settings.projectGroups.entries()) {
      let name = group.name;
      new Setting(groupList).setName(group.name).addText(text => { text.setValue(name).onChange(value => { name = value; }); text.inputEl.setAttribute('aria-label', `Rename ${group.name}`); })
        .addButton(button => { button.setButtonText('Rename').onClick(() => { void save(async () => {
          name = name.trim(); if (!name || name.length > 80 || c.settings.projectGroups.some((g, i) => i !== index && g.name.toLowerCase() === name.toLowerCase())) throw new Error('Use a unique group name of 1-80 characters.');
          await c.setReviewPreferences({ projectGroups: c.settings.projectGroups.map((g, i) => i === index ? { ...g, name } : g) });
        }); }); })
        .addButton(button => { button.setButtonText('Remove').onClick(() => { void save(() => c.setReviewPreferences({ projectGroups: c.settings.projectGroups.filter((_, i) => i !== index) })); }); help(button.buttonEl, 'Remove this group; keep its projects.'); });
    }
    quietSettingsLabels(root);
    if (focusName) for (const element of root.querySelectorAll<HTMLElement>('[data-planner-accessible-name]')) if (element.dataset.plannerAccessibleName === focusName) { element.focus(); break; }
  };
  add.onsubmit = event => {
    event.preventDefault(); if (submit.disabled) return;
    submit.disabled = true;
    void save(async () => { const added = code.value.trim().toUpperCase(); const result = await c.addProjectCode(added, emoji.value); emoji.value = ''; code.value = ''; code.focus();
      return result === 'restored' ? `${added} was already a project. Its missing summary line was put back.` : `${added} added.`; })
      .finally(() => { submit.disabled = false; });
  };
  sync.onclick = () => actionFeedback(c, sync, 'Sync project summaries', () => syncResult(c));
  groupForm.onsubmit = event => { event.preventDefault(); void save(async () => {
    const name = groupName.value.trim(); if (!name || name.length > 80 || c.settings.projectGroups.some(g => g.name.toLowerCase() === name.toLowerCase())) throw new Error('Use a unique group name of 1-80 characters.');
    await c.setReviewPreferences({ projectGroups: [...c.settings.projectGroups, { name, projects: [] }] }); groupName.value = '';
  }); };
  search.oninput = paint;
  const unsubscribe = c.onChange(paint); paint(); return unsubscribe;
}
