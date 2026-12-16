/**
 * The synthetic content of the golden fixtures: an invented agency ("Example Agency") and
 * invented systems. No real client, person or evidence.
 */

export const TEXT_SOURCE = [
  "Example Agency patch management procedure",
  "Version 1.2, approved for the synthetic test pack.",
  "",
  "Critical patches are applied within 48 hours",
  "of release on internet-facing systems.",
  "",
  "",
  "Exceptions are recorded in the risk register.",
  "",
].join("\r\n");

export const MARKDOWN_SOURCE = `# Access control policy

Privileged accounts are reviewed every 90 days.
Reviews are signed off by the system owner.

## Multi-factor authentication
MFA is required for all remote access (ISM-1504).

\`\`\`text
policy: mfa-required

scope: remote-access
\`\`\`

Exceptions need written approval.
`;

export const CSV_SOURCE = [
  "Asset,Owner,Patched,Notes",
  'srv-app-01,Platform team,2025-03-01,"Rebooted after ""critical"" update"',
  'srv-db-02,Data team,,"Pending change window,',
  'second line of the note"',
  "",
  ",,,",
  "fw-edge-01,Network team,2025-02-20,",
  "",
].join("\n");

/** The text drawn into the image fixtures, line by line, in the pixel font. */
export const IMAGE_LINES = ["PATCH CRITICAL SYSTEMS", "WITHIN TWO DAYS"];

export const PDF_PAGES = [
  [
    "Example Agency system security plan",
    "Section 1: system overview",
    "The system processes OFFICIAL information.",
  ],
  ["Section 2: controls", "ISM-0974 multi-factor authentication is enforced."],
];

const paragraph = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const cell = (text: string) => `<w:tc>${paragraph(text)}</w:tc>`;

const DOCUMENT_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
${paragraph("Example Agency incident response plan")}
<w:p/>
${paragraph("Incidents are reported to the security team within one hour.")}
<w:p><w:r><w:t>Contact:</w:t></w:r><w:r><w:tab/><w:t>security@example.invalid</w:t></w:r></w:p>
<w:tbl><w:tr>${cell("Severity")}${cell("Response time")}</w:tr><w:tr>${cell("High")}${cell("1 hour")}</w:tr></w:tbl>
${paragraph("Reviewed annually.")}
</w:body></w:document>`;

export const DOCX_ENTRIES: Readonly<Record<string, string>> = {
  "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
  "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  "word/document.xml": DOCUMENT_XML,
};

/** Fixed timestamps keep the workbook's properties the same on every run. */
const FIXED_TIME = new Date(Date.UTC(2025, 0, 1));

export const XLSX_WORKBOOK = {
  properties: { created: FIXED_TIME, modified: FIXED_TIME },
  sheets: [
    {
      name: "Patching register",
      rows: [
        ["Asset", "Patched", "Days late", "Compliant"],
        ["srv-app-01", new Date(Date.UTC(2025, 2, 1)), 0, true],
        ["srv-db-02", null, { formula: "TODAY()-DATE(2025,3,1)", formulaResult: 12 }, false],
        [],
        [null, null, "Total", { formula: "SUM(C2:C3)", formulaResult: 12 }],
      ],
    },
    { name: "Empty", rows: [] },
    { name: "Notes", rows: [[null, "Reviewed by the system owner."]] },
  ],
};
