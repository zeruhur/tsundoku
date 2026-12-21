import type { AppContext } from '../context';
import type { Snapshot } from '../data';
import { previewLibrary, type Companion } from '../device';
import { todayLocal } from '../model';
import { download, h } from '../dom';

const button = (text: string, onclick: () => void, primary = false) =>
  h('button', { type: 'button', class: primary ? 'button primary' : 'button', onclick }, text);
const issue = (e: unknown) => h('p', { class: 'form-error', role: 'alert' }, e instanceof Error ? e.message : String(e));

export function backupButton(app: AppContext, snap: Snapshot) {
  const area = h('span', { class: 'buttons' });
  const save = button('Download tsundoku.txt', () => {
    try {
      const active = app.model?.snapshot === snap;
      download('tsundoku.txt', 'text/plain;charset=utf-8', active ? app.model!.text : snap.tsundoku);
      if (active && snap.origin === 'device' && snap.dirty) {
        area.replaceChildren(
          save,
          button('I saved the backup', async () => {
            try {
              await app.markBackup(snap);
            } catch (e) {
              area.append(issue(e));
            }
          }),
        );
      }
    } catch (e) {
      area.append(issue(e));
    }
  });
  area.append(save);
  return area;
}

async function read(file: File) {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
}

export function devicePanel(app: AppContext) {
  const current = app.device;
  const active = app.model?.snapshot.origin === 'device';
  const feedback = h('div', { 'aria-live': 'polite' });
  const section = h(
    'section',
    { class: 'device-panel' },
    h('h2', null, 'On this device'),
    h('p', null, 'Keep your library in this browser without an account. Clearing site data can erase it. Save a copy regularly.'),
  );
  if (!app.store.persistent) {
    section.append(issue('Storage is unavailable. Enable browser storage to use this option.'));
    return section;
  }
  if (current)
    section.append(
      h('p', { class: 'hint' }, (active ? 'Current library' : 'Separate device library') + (current.dirty ? ' · Backup recommended' : '')),
      backupButton(app, current),
    );
  if (!active)
    section.append(
      button(
        current ? 'Open device library' : 'Start on this device',
        async () => {
          try {
            await app.useDevice();
          } catch (e) {
            feedback.replaceChildren(issue(e));
          }
        },
        true,
      ),
    );
  const picker = h('input', { type: 'file', accept: '.txt,text/plain', 'aria-label': 'Choose library backup' });
  picker.onchange = async () => {
    const file = picker.files?.[0];
    feedback.replaceChildren();
    if (!file) return;
    try {
      const text = await read(file);
      if (picker.files?.[0] !== file) return;
      const p = previewLibrary(text, todayLocal());
      feedback.append(
        h(
          'p',
          null,
          file.name +
            ' · ' +
            p.books +
            ' books · ' +
            p.lists +
            ' lists · ' +
            p.events +
            ' events · ' +
            p.warnings +
            ' warnings · ' +
            p.errors.length +
            ' errors',
        ),
      );
      if (p.errors.length) {
        for (const { diagnostic: d } of p.errors.slice(0, 5)) feedback.append(issue('Line ' + d.line + ' · ' + d.message));
        return;
      }
      if (!p.events && current) {
        feedback.append(issue('No events found. Your existing library is unchanged.'));
        return;
      }
      const apply = button(
        current ? 'Replace device library' : 'Import on this device',
        async () => {
          if (current && !confirm('Replace the device library and its optional files? This cannot be undone.')) return;
          apply.disabled = true;
          try {
            await app.useDevice(text, current?.revision);
          } catch (e) {
            apply.disabled = false;
            feedback.append(issue(e));
          }
        },
        true,
      );
      feedback.append(h('p', { class: 'hint' }, 'Only the browser copy changes. The selected file and GitHub stay untouched.'), apply);
    } catch (e) {
      feedback.replaceChildren(issue(e));
    }
  };
  section.append(
    h(
      'details',
      null,
      h('summary', null, 'Restore from a text file'),
      h('p', { class: 'hint' }, 'Select a UTF-8 tsundoku.txt file to preview it.'),
      picker,
    ),
    feedback,
  );
  return section;
}

export function companionPanel(app: AppContext) {
  const snap = app.model?.snapshot;
  if (!snap || (snap.origin !== 'local' && snap.origin !== 'device')) return null;
  const section = h(
    'section',
    { class: 'device-panel' },
    h('h2', null, 'Optional files'),
    h(
      'p',
      { class: 'hint' },
      'Copies stay in this browser for this library. Select again after editing the original. Download them separately from tsundoku.txt.',
    ),
  );
  function field(key: Companion) {
    const name = key + '.txt';
    const file = h('input', { type: 'file', accept: '.txt,text/plain', 'aria-label': name });
    const feedback = h('div', { 'aria-live': 'polite' });
    const apply = async (value: string | null) => {
      try {
        await app.companion(key, value, snap!);
      } catch (e) {
        feedback.replaceChildren(issue(e));
      }
    };
    file.onchange = async () => {
      const value = file.files?.[0];
      if (!value) return;
      try {
        const text = await read(value);
        if (file.files?.[0] === value) await apply(text);
      } catch (e) {
        feedback.replaceChildren(issue(e));
      }
    };
    const existing = snap![key];
    return h(
      'details',
      null,
      h('summary', null, name + (existing !== null ? ' · loaded' : '')),
      file,
      existing !== null
        ? h(
            'div',
            { class: 'buttons' },
            button('Download ' + name, () => download(name, 'text/plain', existing)),
            button('Remove ' + name, () => apply(null)),
          )
        : null,
      feedback,
    );
  }
  section.append(field('recipes'), field('moods'));
  return section;
}
