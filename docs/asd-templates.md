# ASD templates for the exports

2026-12-17 · Spec Appendix F ("Get the current ASD IRAP report and controls-matrix templates for
the export layout"), P6-T1 (#53), P6-T2 (#54), follow-up #161

This note records which ASD documents set the layout of the two things `aa export` writes, the
controls matrix (`controls-matrix.xlsx` and `.csv`, `packages/export/src/matrix.ts`) and the report
draft (`report-draft.docx` and `.md`, `packages/export/src/report.ts`), and where our layout
differs from them. It is a reference only: the ASD files themselves are not in this repository
(see "Licence"). The column review it prepares is still the assessor adviser's (#161); nothing
here is that review or its sign-off.

## The documents

| Document | Version and date | Where | What it gives us |
|---|---|---|---|
| IRAP Assessment Report Template (Word) | "ASD Report template version V1.0 - 2025"; template history 0.1 (July 2022), 1.0 (February 2025) | <https://www.cyber.gov.au/sites/default/files/2025-02/IRAP-Assessment-Report-Template-V1.0_2025.docx> | The report's sections and its tables. Attachment A is the controls matrix, which the template points to but does not contain. |
| IRAP Common Assessment Framework (PDF) | v1.0, April 2025; replaces the IRAP Assessment Process Guide (July 2022) | <https://www.cyber.gov.au/sites/default/files/2025-04/IRAP%20common%20assessment%20framework.pdf> | What the controls matrix must hold, the outcome terms, evidence quality, assessment methods and degrees. Requirement IRAP-AR-0045 has assessors use ASD's report template. |
| Cloud Security Assessment Report Template (Word) | V1.0, 6 July 2022 | <https://www.cyber.gov.au/sites/default/files/2023-03/Cloud-Security-Assessment-Report-Template-06-July-2022.docx> | The older cloud template. The 2025 template above has taken in its system and control-overview tables; kept here only to explain older reports. |
| Cloud Controls Matrix (CCM, Excel) | Not confirmed | ASD's cloud services page says the latest CCM is on the ISM page | **Not retrieved.** cyber.gov.au refused this environment's network and browser, so the matrix file's own columns could not be read. See "Still open". |

Retrieved on 17 December 2026. The two Word templates and the framework PDF were read through a
fetched copy, because direct downloads from cyber.gov.au were refused from the build
environment. Before relying on a version above, check it on cyber.gov.au: ASD replaced the July
2022 templates without changing the old links.

## Licence

The answer is not clear enough to redistribute the files, so only this reference is committed.

- The framework PDF says that, apart from the Coat of Arms and where otherwise stated, its
  material is under Creative Commons Attribution 4.0 International, and that this applies only to
  the material in that document.
- The 2022 cloud template carries the same CC BY 4.0 statement.
- The 2025 report template, as read, carries no licence statement of its own.
- cyber.gov.au's copyright page, as last read, allows download and reproduction in unaltered form
  for personal, non-commercial or in-organisation use, and not on other websites.

A public repository is "another website", and the current report template has no CC BY
statement, so the files stay out. Assessors download them from cyber.gov.au. If ASD's terms are
confirmed as CC BY 4.0 for the templates, the files can be added under `docs/` with attribution
("© Commonwealth of Australia, Australian Signals Directorate").

## Controls matrix: what ASD asks for and what we write

The Common Assessment Framework says the matrix holds, for each ISM control: a brief description
of how the control is implemented in the system and how effective it is; the responsibilities
between the organisation and any external service providers; the assessment method used; and the
evidence gathered and its quality. Every outcome, including Not applicable and Not implemented,
needs a written justification.

| ASD asks for | Our column (`ControlsMatrixRow`) | State |
|---|---|---|
| ISM control id | Control, Revision | Matches |
| Control text | Control statement, Applicability | Matches (extra columns) |
| Effectiveness, in the framework's terms | Outcome | Matches: our seven outcomes are the framework's seven (Effective, Ineffective, Alternate control, Not assessed, Not applicable, No visibility, Not implemented) |
| Written justification for every outcome | Justification | Present, but optional in the schema; the framework wants one for every outcome |
| Description of the control's implementation in the system | none | **Missing.** The decision record has no field for it (#161) |
| Responsibility: organisation or external provider | none | **Missing** (#161) |
| Assessment method: Examine, Interview or Test | none | **Missing** (#161) |
| Evidence gathered | Evidence references | Matches |
| Evidence quality: Excellent, Good, Fair, Poor | Evidence quality | Matches the framework's four terms |
| Assessment degree: Basic, Focused, Comprehensive | none | Missing; the framework defines it, and whether the matrix carries it per control needs the CCM file |
| (not asked for) | Assessor decision, Decided by, Decided at | Ours: the audit trail of who decided what. Keep, or move to a second sheet, at the adviser's choice |

The code work for the three missing columns is #172.

## Report draft: ASD's sections and ours

Our draft is a set of sections for the assessor to paste into ASD's template, not a finished
report (its notice says so). This table maps them.

| ASD template (V1.0 2025) | Our draft section | State |
|---|---|---|
| Front matter: document details (ISM version, control classification, system type, template version), prepared by and for, reviewed and approved by (with signatures), revision history | Title and notice; ISM release and classification appear in "System overview" | Partly. Signatures and approval stay the assessor's and the entity's; `aa` never fills them |
| 1 Administrative details: conflict of interest, assessment team | none | Assessor-written; no data in `aa` |
| 2 Consumer guidance and responsibilities | none | Assessor-written |
| 3 Executive summary, 3.1 Strengths and weaknesses | Strengths, Weaknesses | Content present, under other titles and not in an executive summary |
| 4 Introduction (background, provider, platform) | none | Assessor-written |
| 5 System details (boundary, dependencies and inheritance, locations, regions, services, applications) | "System overview" note asks the assessor to describe the system | Assessor-written |
| 6 Assessment details: 6.1 methodology, 6.2 sampling and evidence collection, 6.3 boundary and exclusions | Assessment boundary (out-of-scope controls, Not applicable controls); Appendix A Documents reviewed | Partly. ASD's evidence table is Evidence name, Evidence type, Evidence description; ours is Document, Document ID, Version, Approved, Marking, SHA-256, so type and description are missing |
| 7 System overview: 7.1 strengths and weaknesses, 7.2 to 7.7 security culture, governance, environments, administration | Strengths, Weaknesses | 7.2 to 7.7 are assessor-written narrative |
| 7.8 Control overview: four tables (below) | Weaknesses, Limitations, Recommendations | **Different layout**, see below |
| 8 Detailed findings, 8.1 Assessment of ISM guidelines | none | **Missing**: findings grouped by ISM guideline |
| Annex: supporting information; Attachment A: controls matrix | Appendix A: Documents reviewed; the matrix is a separate file | Matches in substance |

ASD's 7.8 tables and ours:

| ASD table | ASD columns | Ours |
|---|---|---|
| Alternate security controls | Control number(s), Description, Description of alternate control | In "Strengths" as Control, Outcome, Evidence quality, Justification |
| Controls not implemented due to business decision | Control number(s), Description, Operational requirements rationale and mitigating factors | No split: "Not implemented" sits with Ineffective under "Weaknesses" |
| Controls requiring remediation | Control number(s), Description, Recommended remediation, Expected remediation date | "Recommendations" gives the control's statement as the intent to meet; no remediation text or date |
| Controls with no visibility | Control number(s), Description, Recommended remediation | In "Limitations" with Not assessed, as Control, Outcome, Justification |

## Issues

Gaps that need code are filed in milestone v0.2.0 under Phase 7 (#8), next to the adviser's
review in #161:

- #172: controls matrix columns for implementation, responsibility and assessment method.
- #173: report draft sections and control-overview tables in ASD's layout.

## Still open

- **Controls matrix file.** Someone with access to cyber.gov.au downloads the current Cloud
  Controls Matrix from the ISM page and checks its columns against the table above, as part of
  the adviser's review in #161. This environment could not open it.
- **Licence.** Confirm with ASD whether the 2025 templates are under CC BY 4.0 before committing
  them.
- **Review.** The assessor adviser (@nabeel-w, see `.github/CODEOWNERS`) reviews this mapping;
  until then it is the build team's reading of ASD's documents.
