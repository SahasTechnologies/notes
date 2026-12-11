/**
 * Plain-text form of a formula, for formats that cannot draw maths: DOCX and
 * inline text in the PDF. Display maths in the PDF is drawn from real SVG, so
 * this is a readable fallback, not the primary renderer.
 */

const SUB = {
  0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉',
  '+': '₊', '-': '₋', '−': '₋', '=': '₌', '(': '₍', ')': '₎',
};

const SUP = {
  0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹',
  '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ',
};

const GREEK = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε',
  zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ',
  nu: 'ν', xi: 'ξ', omicron: 'ο', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ',
  upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ',
  Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};

const SYMBOLS = {
  to: '→', rightarrow: '→', longrightarrow: '→', leftarrow: '←', longleftarrow: '←',
  leftrightarrow: '↔', rightleftharpoons: '⇌', uparrow: '↑', downarrow: '↓',
  times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', ast: '∗',
  approx: '≈', neq: '≠', ne: '≠', leq: '≤', geq: '≥', le: '≤', ge: '≥',
  infty: '∞', degree: '°', circ: '°', angle: '∠', perp: '⊥', parallel: '∥',
  sum: '∑', prod: '∏', int: '∫', partial: '∂', nabla: '∇', sqrt: '√',
  percent: '%', hash: '#', amp: '&', underscore: '_',
};

const mapOrKeep = (value, table) => {
  const chars = [...value];
  return chars.every((char) => table[char]) ? chars.map((char) => table[char]).join('') : value;
};

const sub = (value) => mapOrKeep(value, SUB);
const sup = (value) => mapOrKeep(value, SUP);

// A formula may have a subscript that has no Unicode form, such as i=1.
const markSub = (value) => {
  const text = String(value).trim();
  return [...text].every((char) => SUB[char]) ? sub(text) : `_(${text})`;
};

const markSup = (value) => {
  const text = String(value).trim();
  return [...text].every((char) => SUP[char]) ? sup(text) : `^(${text})`;
};

/** Read \ce{...} with nested braces, such as a charge: SO4^{2-}. */
const replaceChemistry = (value) => {
  const text = String(value);
  let output = '';
  for (let index = 0; index < text.length; index += 1) {
    if (!text.startsWith('\\ce{', index)) {
      output += text[index];
      continue;
    }

    let depth = 1;
    let end = index + 4;
    while (end < text.length && depth > 0) {
      if (text[end] === '{') depth += 1;
      else if (text[end] === '}') depth -= 1;
      end += 1;
    }

    if (depth === 0) {
      output += chemistryToText(text.slice(index + 4, end - 1));
      index = end - 1;
    } else {
      output += text[index];
    }
  }
  return output;
};

/** Convert the body of \ce{...} to readable Unicode chemistry. */
const chemistryToText = (tex) => {
  let text = String(tex)
    .replace(/\^\{([^{}]+)\}/g, (_match, value) => sup(value.trim()))
    .replace(/\^([0-9+\-−]+)/g, (_match, value) => sup(value))
    .replace(/_\{([^{}]+)\}/g, (_match, value) => sub(value.trim()))
    .replace(/_([0-9]+)/g, (_match, value) => sub(value))
    .replace(/<=>|<->|\\rightleftharpoons/g, '⇌')
    .replace(/->|\\rightarrow/g, '→')
    .replace(/<-|\\leftarrow/g, '←');

  let output = '';
  let tokenStart = true;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (!/[0-9]/.test(char)) {
      output += char;
      tokenStart = /[\s+→⇌←]/.test(char);
      continue;
    }

    let end = index;
    while (/[0-9]/.test(text[end + 1] ?? '')) end += 1;
    const digits = text.slice(index, end + 1);
    const next = text[end + 1] ?? '';
    const previous = output.trimEnd().slice(-1);
    const isCharge =
      /[+\-−]/.test(next) && (/[A-Za-z)\]】]/.test(previous) || tokenStart === false);

    if (tokenStart) {
      output += digits;
      index = end;
      tokenStart = false;
      continue;
    }

    if (isCharge) {
      output += sup(digits) + sup(next);
      index = end + 1;
    } else {
      output += sub(digits);
      index = end;
    }
    tokenStart = false;
  }

  return output.replace(/\s+/g, ' ').trim();
};

/** Convert simple LaTeX to readable Unicode text. */
export const texToText = (value) => {
  let text = String(value ?? '').replace(/\r\n?/g, '\n').trim();
  if (!text) return '';

  // Chemistry first: \ce{...} has its own rules.
  text = replaceChemistry(text);

  text = text
    .replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\{([^{}]*)\}/g, '$1')
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '$1/$2')
    .replace(/\\sqrt\{([^{}]*)\}/g, '√$1')
    .replace(/\^\{(\\circ|[^{}]+)\}/g, (_match, body) => (body === '\\circ' ? '°' : markSup(body)))
    // Stop at the sign and digit after a power: x^2+1 is not x^(2+1).
    .replace(/\^([+\-−]?[0-9]+)/g, (_match, body) => markSup(body))
    .replace(/_\{([^{}]+)\}/g, (_match, body) => markSub(body))
    .replace(/_([0-9]+)/g, (_match, body) => markSub(body));

  text = text.replace(/\\([A-Za-z]+)/g, (match, name) => {
    if (name === 'left' || name === 'right' || name === 'big' || name === 'Big' || name === 'bigg' || name === 'Bigg') {
      return '';
    }
    if (name === 'quad' || name === 'qquad') return '  ';
    if (name === 'circ') return '°';
    return GREEK[name] ?? SYMBOLS[name] ?? match;
  });

  return text
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/\\%/g, '%')
    .replace(/[{}]/g, '')
    .replace(/\$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};
