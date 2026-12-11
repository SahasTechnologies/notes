import katex from 'katex';
import 'katex/contrib/mhchem';
import 'katex/dist/katex.min.css';

const options = (displayMode: boolean) => ({
  displayMode,
  throwOnError: false,
  strict: false as const,
  trust: false,
});

/** Draw one equation into its placeholder. */
export const renderMathElement = (element: HTMLElement) => {
  const tex = element.dataset.tex ?? '';
  if (!tex.trim()) return;

  try {
    katex.render(tex, element, options(element.classList.contains('math-block')));
    element.dataset.mathReady = 'true';
    element.setAttribute('contenteditable', 'false');
  } catch {
    element.textContent = tex;
  }
};

/** Draw every equation inside a page or a block. */
export const renderMath = (root: ParentNode) => {
  if (root instanceof HTMLElement && root.matches('[data-tex]')) renderMathElement(root);
  root.querySelectorAll?.<HTMLElement>('[data-tex]').forEach(renderMathElement);
};

/** Live preview inside the equation dialog. */
export const renderMathPreview = (element: HTMLElement, tex: string, displayMode: boolean) => {
  if (!tex.trim()) {
    element.replaceChildren();
    return;
  }

  try {
    katex.render(tex, element, options(displayMode));
  } catch {
    element.textContent = tex;
  }
};
