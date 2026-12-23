import { hasMath, mathToText, normalizeMath } from "../math";
import { noteBodyHtml } from "../note-html";
import { toSpeak } from "../speech";

test("formulas become readable letters", () => {
  expect(mathToText("What is the guide wavelength ($\\lambda_g$)?")).toBe("What is the guide wavelength (λ_g)?");
  expect(mathToText("$\\lambda_0 = \\frac{c}{f}$ and $E^2$")).toBe("λ₀ = c/f and E²");
  expect(mathToText("$\\frac{\\lambda_0}{\\sqrt{1-(f_c/f)^2}}$")).toBe("λ₀/(√(1-(f_c/f)²))");
  expect(mathToText("$\\nabla \\times \\vec{E}$")).toBe("∇ × E");
});

test("every way a model writes a formula is understood", () => {
  for (const s of ["\\(\\lambda_g\\)", "$ \\lambda_g $", "\\lambda_g", "$\\lambda_g$"]) {
    expect(normalizeMath(s)).toBe("$\\lambda_g$");
    expect(hasMath(s)).toBe(true);
  }
  expect(normalizeMath("\\[x^2\\]")).toBe("$$x^2$$");
  expect(normalizeMath("$a$ is not $b$")).toBe("$a$ is not $b$");
});

test("money and code are not formulas", () => {
  for (const s of ["It costs $5 and $10", "`$HOME/$USER`", "cp $HOME/$USER/x"]) {
    expect(hasMath(s.replace(/`/g, ""))).toBe(false);
    expect(mathToText(s)).toBe(s);
  }
});

test("a drawn note accepts formulas without dollars", () => {
  expect(noteBodyHtml("The value \\(\\lambda_g\\) matters")).toContain("<math");
});

test("formulas are spoken as words, other text as it is", () => {
  expect(toSpeak("Find $\\lambda_g$")).toBe("Find lambda sub g");
  expect(toSpeak("It is 3.5 metres.")).toBe("It is 3.5 metres.");
});
