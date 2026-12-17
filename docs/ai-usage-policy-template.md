# Template: AI usage policy and AI impact note for IRAP assessment work

PRD SR-14 · P6-T5 (#57)

This is a starting point for a firm that uses Assessor Agent (`aa`) in IRAP assessments. Adapt it
to your firm's own obligations: an AI usage policy where the ISM's AI controls (ISM-2074 and
related) apply to your firm, and what agency customers ask of suppliers under the DTA Policy for
the responsible use of AI in government. It is not legal advice and has not been reviewed by ASD,
the DTA or an IRAP adviser. Check the current ISM and DTA text before you rely on any of it.

Replace everything in `<angle brackets>`. Delete what does not apply.

---

## Part A: AI usage policy

**Owner:** `<role>` · **Approved by:** `<role>` · **Review date:** `<date>`

### A1. Purpose and scope

This policy covers the use of AI tools by `<firm>` staff in Infosec Registered Assessors Program
(IRAP) assessments and related advice. It applies to every assessor, associate and reviewer, and
to every engagement, whatever the client's classification.

### A2. Approved tools

| Tool | Version | Approved for | Model servers allowed |
|---|---|---|---|
| Assessor Agent (`aa`) | `<version>`, installed from a signed offline bundle whose signature was checked | Preparing assessment working papers: evidence registers, coverage, gap lists, RFIs, draft proposals for the assessor to decide | `<local server, firm GPU server>`; hosted providers only as in A5 |

No other AI tool may receive client information. Staff may not use personal AI accounts or
consumer subscriptions for client work.

### A3. Human decision

- AI output is a proposal. The assessor named on the engagement decides every outcome, rating and
  finding, and is accountable for it.
- The assessor reads the cited evidence before accepting a proposal, and records a reason when
  editing or rejecting one.
- AI is not used to decide outcomes on its own, conduct interviews, perform technical testing, or
  describe risk impact for the authorising officer.

### A4. Client agreement and disclosure

- AI is used on an engagement only with the client's written agreement, recorded in the
  engagement plan. If the client declines, the engagement is done without it.
- The assessment report states that AI-assisted tools were used, in the words of Part C.

### A5. Data handling

- Client evidence is ingested only into `aa`, on a `<firm-managed device or server>` with
  full-disk encryption, an up-to-date OS and a locked screen when unattended.
- Model servers run on that device or on the firm's own network. Hosted AI services are not used
  for any engagement classified OFFICIAL: Sensitive, PROTECTED, SECRET or TOP SECRET (`aa`
  refuses them for these classifications). For non-classified engagements they are used only if
  `<approver>` approves the provider and its data-retention terms in writing, and the client
  agrees.
- Passphrases, recovery codes and API keys are kept as `<firm's secrets procedure>` says, never
  in email, tickets or chat.
- Files exported with `--out` are client documents and are handled under `<firm's document
  handling procedure>`.
- At the end of the engagement, the engagement is destroyed with `aa destroy` within `<period>`,
  after any retention the contract requires; backups that hold it are handled under `<backup
  procedure>`.

### A6. Records

- The `aa` audit log of each engagement, checked with `aa audit verify` against the audit key
  recorded at `aa init`, is kept with the working papers `<for the retention period>`.
- The `aa` version, model server, model name and version used are recorded in the engagement
  file.

### A7. Incidents

Suspected exposure of client data through an AI tool is handled as a security incident under
`<firm's incident procedure>`. Defects in `aa` that could expose client data are reported
privately to its maintainers (`SECURITY.md`), never in a public issue.

### A8. Training and review

Staff complete `<training>` before using `aa` on an engagement. This policy is reviewed at least
`<annually>` and whenever the ISM, the DTA policy or the approved tools change.

---

## Part B: AI impact note (one per engagement)

| Item | Entry |
|---|---|
| Engagement | `<id or reference; not the client's name if this note leaves the firm>` |
| Classification of the evidence | `<NC, OS, P, S or TS>` |
| Client agreement | `<date, who agreed, where recorded>` |
| Tool and version | Assessor Agent `<version>` |
| Model server and model | `<server>`, `<model and version>`; `<local / firm network / hosted (NC only)>` |
| What the AI did | `<for example: drafted evidence-to-control mappings and gap lists for the assessor to decide>` |
| What it did not do | Decide outcomes, ratings or findings; interview staff; test systems; describe risk impact |
| Data that left the device | `<none / chunks sent to the firm's model server / chunks sent to <provider> (NC only)>` |
| Human review | `<who reviewed, how many proposals accepted, edited, rejected>` |
| Known limitations | AI proposals can be wrong or incomplete; every outcome in this report was decided by the assessor from the cited evidence |
| Audit trail | `aa audit verify` result `<intact, entries, head hash>`, checked against audit key `<fingerprint>` on `<date>` |

---

## Part C: Disclosure wording for the assessment report

> `<Firm>` used Assessor Agent, an AI-assisted tool, to help prepare working papers for this
> assessment. The tool ran on `<firm-managed systems>`; `<no client information was sent to a
> hosted AI service | describe>`. It proposed mappings and gaps from the evidence provided; every
> outcome, rating and finding in this report was decided by the IRAP assessor from the cited
> evidence. A record of the tool's use is kept with the assessment's working papers.
