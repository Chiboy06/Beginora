// Notes read aloud like a podcast: Markdown and LaTeX turned into words the
// phone's voice can say, split into sentences so playback can pause and go
// back or forward one sentence at a time.

import { hasMath, normalizeMath } from "./math";

const GREEK = "alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|chi|psi|omega";

// "\frac{a}{b}" is "a over b", "x^2" is "x squared", and so on.
export function mathToWords(tex: string): string {
  let s = tex;
  for (let i = 0; i < 4; i++) {
    s = s
      .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, " $1 over $2 ")
      .replace(/\\sqrt\{([^{}]*)\}/g, " the square root of $1 ")
      .replace(/\^\{?2\}?/g, " squared ")
      .replace(/\^\{?3\}?/g, " cubed ")
      .replace(/\^\{([^{}]*)\}/g, " to the power $1 ")
      .replace(/\^(\w)/g, " to the power $1 ")
      .replace(/_\{([^{}]*)\}/g, " sub $1 ")
      .replace(/_(\w)/g, " sub $1 ");
  }
  return s
    .replace(new RegExp(`\\\\(${GREEK})\\b`, "gi"), " $1 ")
    .replace(/\\int/g, " the integral of ")
    .replace(/\\sum/g, " the sum of ")
    .replace(/\\lim/g, " the limit ")
    .replace(/\\to\b|\\rightarrow/g, " tends to ")
    .replace(/\\infty/g, " infinity ")
    .replace(/\\(times|cdot)/g, " times ")
    .replace(/\\(leq|le)\b/g, " is at most ")
    .replace(/\\(geq|ge)\b/g, " is at least ")
    .replace(/\\neq/g, " is not equal to ")
    .replace(/\\pm/g, " plus or minus ")
    .replace(/=/g, " equals ")
    .replace(/\+/g, " plus ")
    .replace(/(\s)-(\s)/g, " minus ")
    .replace(/\\[a-zA-Z]+/g, " ")
    .replace(/[{}\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// A card or a reply as the voice should say it.
export const toSpeak = (text: string): string => (hasMath(text) ? noteToSpeech(text).join(" ") : text);

export function noteToSpeech(md: string): string[] {
  const text = normalizeMath(md)
    .replace(/\r\n/g, "\n")
    .replace(/```[\s\S]*?(```|$)/g, ". There is a code example here, shown on screen. ")
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, t: string) => `. ${mathToWords(t)}. `)
    .replace(/\$([^$\n]+?)\$/g, (_, t: string) => mathToWords(t))
    .replace(/^#{1,6}\s+(.*)$/gm, "$1.")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "")
    .replace(/[*_`>#|]/g, "")
    .replace(/\n{2,}/g, ". ")
    .replace(/\n/g, " ")
    .replace(/([.!?])(\s*\.)+/g, "$1");
  return (text.match(/[^.!?]+[.!?]*/g) ?? [])
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => /[a-z0-9]/i.test(s));
}
