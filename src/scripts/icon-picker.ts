import { iconSvg, hasIcon, normalizeIconName, PRESET_ICONS } from '../lib/icons';

type Picker = HTMLElement;

const setup = (root: Picker) => {
  if (root.dataset.iconReady === 'true') return;
  root.dataset.iconReady = 'true';

  const hidden = root.querySelector<HTMLInputElement>('[data-icon-value]');
  const trigger = root.querySelector<HTMLButtonElement>('[data-icon-trigger]');
  const preview = root.querySelector<HTMLElement>('[data-icon-preview]');
  const label = root.querySelector<HTMLElement>('[data-icon-label]');
  const panel = root.querySelector<HTMLElement>('[data-icon-panel]');
  const search = root.querySelector<HTMLInputElement>('[data-icon-search]');
  const hint = root.querySelector<HTMLElement>('[data-icon-hint]');
  const grid = root.querySelector<HTMLElement>('[data-icon-grid]');
  const apply = root.querySelector<HTMLButtonElement>('[data-icon-apply]');

  if (!hidden || !trigger || !preview || !label || !panel || !search || !hint || !grid || !apply) return;

  // `committed` is what the form will submit; typing only changes the
  // preview, so closing without Apply can never silently change the icon.
  let committed = normalizeIconName(hidden.value);
  let candidate = '';

  const paint = () => {
    preview.innerHTML = iconSvg(committed, 18);
    label.textContent = committed;
    hidden.value = committed;
  };

  const paintPreview = (name: string) => {
    preview.innerHTML = iconSvg(name, 18);
    label.textContent = name;
  };

  const setOpen = (open: boolean) => {
    panel.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open) {
      search.value = '';
      candidate = '';
      apply.hidden = true;
      hint.textContent = 'Pick one, or type a name like “Atom”.';
      hint.classList.remove('is-missing');
      paintGrid();
      search.focus();
    }
  };

  // Closing without choosing restores the committed icon in the trigger.
  const close = () => {
    setOpen(false);
    paint();
  };

  const choose = (name: string) => {
    committed = normalizeIconName(name);
    paint();
    close();
    trigger.focus();
    hidden.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const paintGrid = () => {
    grid.innerHTML = '';
    for (const preset of PRESET_ICONS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'icon-grid-button';
      button.dataset.icon = preset;
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', String(preset === committed));
      button.setAttribute('title', preset);
      button.innerHTML = iconSvg(preset, 18);
      if (preset === committed) button.classList.add('is-active');
      grid.appendChild(button);
    }
  };

  const paintCandidate = () => {
    const raw = search.value.trim();
    const valid = raw.length > 0 && hasIcon(raw);
    candidate = valid ? normalizeIconName(raw) : '';

    apply.hidden = !valid;

    if (!raw) {
      hint.textContent = 'Pick one, or type a name like “Atom”.';
      hint.classList.remove('is-missing');
      paintPreview(committed);
      return;
    }

    if (valid) {
      hint.textContent = `${candidate} — press Enter or Use this icon.`;
      hint.classList.remove('is-missing');
      paintPreview(candidate);
    } else {
      hint.textContent = `No Lucide icon called “${raw}”. Check the name on lucide.dev/icons.`;
      hint.classList.add('is-missing');
      paintPreview(committed);
    }
  };

  grid.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-icon]');
    if (button?.dataset.icon) choose(button.dataset.icon);
  });

  search.addEventListener('input', paintCandidate);
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (candidate) choose(candidate);
    }
  });

  apply.addEventListener('click', () => {
    if (candidate) choose(candidate);
  });

  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    if (panel.hidden) setOpen(true);
    else close();
  });

  panel.addEventListener('click', (event) => event.stopPropagation());

  document.addEventListener('click', () => {
    if (!panel.hidden) close();
  });

  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden) {
      event.stopPropagation();
      close();
      trigger.focus();
    }
  });

  paint();
};

/** Turn every [data-icon-picker] in the document into a working picker. */
export function mountIconPickers(scope: ParentNode = document) {
  scope.querySelectorAll<HTMLElement>('[data-icon-picker]').forEach(setup);
}
