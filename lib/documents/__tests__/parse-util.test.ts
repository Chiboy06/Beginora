import {
  classifyDocument,
  docxXmlToText,
  slideXmlToText,
  base64ToBytes,
  decodeXmlEntities,
} from "../parse-util";

describe("classifyDocument", () => {
  it("classifies by extension (case-insensitive)", () => {
    expect(classifyDocument("a.txt")).toBe("txt");
    expect(classifyDocument("notes.md")).toBe("md");
    expect(classifyDocument("a.MARKDOWN")).toBe("md");
    expect(classifyDocument("cv.docx")).toBe("docx");
    expect(classifyDocument("report.PDF")).toBe("pdf");
  });

  it("falls back to mime when the extension is unhelpful", () => {
    expect(classifyDocument("blob", "application/pdf")).toBe("pdf");
    expect(classifyDocument("blob", "text/plain")).toBe("txt");
    expect(
      classifyDocument(
        "blob",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ),
    ).toBe("docx");
  });

  it("returns null for unsupported types", () => {
    expect(classifyDocument("a.xyz")).toBeNull();
    expect(classifyDocument("a.png", "image/png")).toBeNull();
  });
});

describe("docxXmlToText", () => {
  it("extracts paragraph text, decodes entities, drops tags", () => {
    const xml =
      "<w:p><w:r><w:t>Hello &amp; welcome</w:t></w:r></w:p>" +
      "<w:p><w:r><w:t>Second line</w:t></w:r></w:p>";
    const text = docxXmlToText(xml);
    expect(text).toContain("Hello & welcome");
    expect(text).toContain("Second line");
    expect(text).not.toContain("<w:");
    // Two paragraphs → a blank line between them.
    expect(text.split("\n\n")).toHaveLength(2);
  });
});

describe("decodeXmlEntities", () => {
  it("decodes named and numeric entities", () => {
    expect(decodeXmlEntities("a &lt;b&gt; &amp; &#65;&#x42;")).toBe("a <b> & AB");
  });
});

describe("base64ToBytes", () => {
  it("round-trips ASCII bytes", () => {
    // "Man" → "TWFu"
    expect(Array.from(base64ToBytes("TWFu"))).toEqual([77, 97, 110]);
  });

  it("handles padding", () => {
    // "M" → "TQ==", "Ma" → "TWE="
    expect(Array.from(base64ToBytes("TQ=="))).toEqual([77]);
    expect(Array.from(base64ToBytes("TWE="))).toEqual([77, 97]);
  });
});

test("Word and PowerPoint equations are kept as LaTeX", () => {
  const eq = '<m:oMath><m:sSub><m:sSubPr><m:ctrlPr/></m:sSubPr><m:e><m:r><w:rPr><w:i/></w:rPr><m:t>λ</m:t></m:r></m:e><m:sub><m:r><m:t>g</m:t></m:r></m:sub></m:sSub><m:r><m:t>=</m:t></m:r><m:f><m:fPr><m:ctrlPr/></m:fPr><m:num><m:r><m:t>c</m:t></m:r></m:num><m:den><m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e><m:r><m:t>f</m:t></m:r></m:e></m:rad></m:den></m:f></m:oMath>';
  const tex = "${λ}_{g}=\\frac{c}{\\sqrt{f}}$";
  expect(docxXmlToText(`<w:p><w:r><w:t>Guide: </w:t></w:r>${eq}</w:p>`)).toBe(`Guide: ${tex}`);
  expect(slideXmlToText(`<a:p><a:r><a:t>Guide: </a:t></a:r><a14:m><m:oMathPara>${eq}</m:oMathPara></a14:m></a:p>`)).toBe(`Guide: ${tex}`);
});

test("an integral keeps its sign and limits", () => {
  const eq = '<m:oMath><m:nary><m:naryPr><m:chr m:val="∮"/></m:naryPr><m:sub><m:r><m:t>S</m:t></m:r></m:sub><m:sup/><m:e><m:r><m:t>D</m:t></m:r></m:e></m:nary></m:oMath>';
  expect(docxXmlToText(eq)).toBe("$∮_{S}^{} D$");
});
