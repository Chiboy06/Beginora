// LaTeX in study text: tidied so every screen can draw it, and a plain-letter
// version for lists, buttons and the voice's labels.

// Display $$...$$ first, then inline $...$: no space just inside the dollars
// and no digit right after, so "$5 and $10" stays money.
export const MATH = /\$\$([\s\S]+?)\$\$|\$(?!\s)((?:\\\$|[^$\n])+?)(?<!\s)\$(?!\d)/g;

const GREEK: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ",
  pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
};
const SYMBOLS: Record<string, string> = {
  times: "×", cdot: "·", div: "÷", pm: "±", leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠", approx: "≈", equiv: "≡", propto: "∝", infty: "∞",
  partial: "∂", nabla: "∇", int: "∫", oint: "∮", iint: "∬", sum: "∑", prod: "∏", to: "→", rightarrow: "→", Rightarrow: "⇒", angle: "∠", degree: "°", circ: "°",
  hbar: "ℏ", ldots: "…", cdots: "…", quad: " ", qquad: " ",
};
const WRAPPERS = "vec|hat|bar|tilde|dot|mathbf|mathrm|mathit|mathcal|boldsymbol|text|textbf|operatorname|overline|underline";
const KNOWN = [...Object.keys(GREEK), ...Object.keys(SYMBOLS), ...WRAPPERS.split("|"), "frac", "dfrac", "tfrac", "sqrt"].join("|");

const GROUP = String.raw`\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}`;
// A whole $...$ piece, or a known command the model left without dollars.
const PIECE = new RegExp(String.raw`\$\$[\s\S]+?\$\$|\$[^$\n]+\$|\\(?:${KNOWN})(?![a-zA-Z])(?:${GROUP}|[_^](?:${GROUP}|\w))*`, "g");

// Models write math as \( \), \[ \], "$ x $" or with no dollars at all.
export function normalizeMath(text: string): string {
  return text
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, m: string) => `$$${m.trim()}$$`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, m: string) => `$${m.trim()}$`)
    .replace(PIECE, (m) => {
      if (m.startsWith("$$")) return m;
      if (!m.startsWith("$")) return `$${m}$`;
      return /[\\^_]/.test(m) ? `$${m.slice(1, -1).trim()}$` : m;
    });
}

// Real math, not "$HOME/$USER" or a price.
const isMath = (tex: string) => /[\\^_={}]/.test(tex) || /^\s*[A-Za-z]'?\s*$/.test(tex);

export function hasMath(text: string): boolean {
  return [...normalizeMath(text).matchAll(MATH)].some((m) => isMath(m[1] ?? m[2] ?? ""));
}

const SUP = Object.fromEntries([..."0123456789+-=()ni"].map((c, i) => [c, [..."⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ"][i]]));
const SUB = Object.fromEntries([..."0123456789+-=()aeoxhklmnpstijruv"].map((c, i) => [c, [..."₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₕₖₗₘₙₚₛₜᵢⱼᵣᵤᵥ"][i]]));
const script = (s: string, map: Record<string, string>, mark: string) => ([...s].every((c) => map[c]) ? [...s].map((c) => map[c]).join("") : `${mark}${s.length > 1 ? `(${s})` : s}`);
const part = (s: string) => (/^[\p{L}\p{N}₀-₉⁰-⁹]*$/u.test(s.trim()) ? s.trim() : `(${s.trim()})`);

function texToText(tex: string): string {
  let s = tex.replace(/\\(?:left|right|displaystyle|limits)(?![a-zA-Z])/g, "").replace(/\\[,;:! ]/g, " ");
  s = s.replace(/\\([a-zA-Z]+)/g, (m, name: string) => GREEK[name] ?? SYMBOLS[name] ?? m);
  s = s.replace(/\^(\w)/g, (_, x: string) => script(x, SUP, "^")).replace(/_(\w)/g, (_, x: string) => script(x, SUB, "_"));
  // Innermost braces first, so nested fractions and powers unfold.
  for (let i = 0; i < 6; i++) {
    s = s
      .replace(new RegExp(String.raw`\\(?:${WRAPPERS})\s*\{([^{}]*)\}`, "g"), "$1")
      .replace(/\^\{([^{}]*)\}/g, (_, x: string) => script(x, SUP, "^"))
      .replace(/_\{([^{}]*)\}/g, (_, x: string) => script(x, SUB, "_"))
      .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_, a: string, b: string) => `${part(a)}/${part(b)}`)
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, (_, x: string) => `√${part(x)}`);
  }
  return s
    .replace(/\\([a-zA-Z]+)/g, "$1")
    .replace(/[{}\\]/g, "")
    .replace(/ {2,}/g, " ")
    .trim();
}

// "$\lambda_0 = \frac{c}{f}$" as "λ₀ = c/f". Code is left as typed.
export function mathToText(text: string): string {
  return text
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/)
    .map((p, i) => (i % 2 ? p : normalizeMath(p).replace(MATH, (m, display?: string, inline?: string) => (isMath(display ?? inline ?? "") ? texToText(display ?? inline ?? "") : m))))
    .join("");
}
