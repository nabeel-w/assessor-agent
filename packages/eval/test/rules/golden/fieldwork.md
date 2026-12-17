## RFI log (FR-45)

Produced by: rules FR-45 v1

### Findings

| Rule | Kind | Subject | Files | Quotes | Detail |
| --- | --- | --- | --- | --- | --- |
| FR-45 | overdue-rfi | RFI-003 |  |  | Open for 22 days on 2026-11-30, due 2026-11-22; would resolve ISM-1175. |
| FR-45 | overdue-rfi | RFI-004 |  |  | Open for 19 days on 2026-11-30, due 2026-11-25; would resolve ISM-1647. |
| FR-45 | overdue-rfi | RFI-005 |  |  | Open for 16 days on 2026-11-30, due 2026-11-28; no control linked. |
| FR-45 | open-rfi | RFI-006 |  |  | Open for 13 days on 2026-11-30, due 2026-12-01; would resolve ISM-0043. |
| FR-45 | open-rfi | RFI-007 |  |  | Open for 10 days on 2026-11-30, due 2026-12-04; no control linked. |
| FR-45 | open-rfi | RFI-008 |  |  | Open for 7 days on 2026-11-30, due 2026-12-07; would resolve ISM-0043. |

### RFI log

| RFI | Status | Question | Controls | Raised | Due | Closed | Days open | Answer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RFI-001 | closed | IRP-001: The expected-documents list asks for an incident response plan; none was supplied. Please supply the evidence or explain. | ISM-0043 | 2026-11-02 | 2026-11-16 | 2026-11-20 | 18 | Answered at the kick-off meeting. |
| RFI-002 | answered | ISM-0252: In scope for the assessment but absent from the client's annex. Please supply the evidence or explain. | ISM-0252 | 2026-11-05 | 2026-11-19 |  | 25 | Training records attached. |
| RFI-003 | open | ISM-1175: In scope for the assessment but absent from the client's annex. Please supply the evidence or explain. | ISM-1175 | 2026-11-08 | 2026-11-22 |  | 22 |  |
| RFI-004 | open | ISM-1647: In scope for the assessment but absent from the client's annex. Please supply the evidence or explain. | ISM-1647 | 2026-11-11 | 2026-11-25 |  | 19 |  |
| RFI-005 | open | POL-004 section 7.1: The patch management policy has no section 7.1. Please supply the evidence or explain. |  | 2026-11-14 | 2026-11-28 |  | 16 |  |
| RFI-006 | open | IRP-001 section 2: The incident response plan the system security plan cites was not supplied. Please supply the evidence or explain. | ISM-0043 | 2026-11-17 | 2026-12-01 |  | 13 |  |
| RFI-007 | open | POL-003 section 2: Section 2 of the acceptable use policy covers internet and email use, not removable media. Please supply the evidence or explain. |  | 2026-11-20 | 2026-12-04 |  | 10 |  |
| RFI-008 | open | Please supply evidence for ISM-0043: An incident response plan exists. | ISM-0043 | 2026-11-23 | 2026-12-07 |  | 7 |  |

## Interview packs (FR-46)

Produced by: rules FR-46 v1

### Findings

No findings.

### Interview packs

| Role | No. | Question | Controls | Bring | Times asked |
| --- | --- | --- | --- | --- | --- |
| Administrators | 1.1 | Please walk us through: Sessions lock after at most 15 minutes of inactivity. | ISM-0428 | configs/hosts/ws-004.txt; configs/hosts/ws-009.txt; standards/windows-hardening-standard.md | 1 |
| Administrators | 1.2 | Please walk us through: Event logs are retained for seven years. | ISM-0859 | configs/logging/log-platform-retention.txt; policies/logging-and-monitoring-policy.pdf | 1 |
| Administrators | 1.3 | Please walk us through: Application control on internet-facing servers. | ISM-1490 | configs/hosts/web-01.txt; plans/system-security-plan.docx | 1 |
| Administrators | 1.4 | Please walk us through: Internet-facing services are patched within the required timeframe. | ISM-1690 | policies/patch-management-policy.md; tickets/changes/chg-2026-0017.txt; tickets/changes/chg-2026-0033.txt; tickets/changes/chg-2026-0051.txt | 1 |
| Service desk | 2.1 | Please walk us through: Access is removed when staff leave. | ISM-0430 | tickets/offboarding/off-2026-0004.txt; tickets/offboarding/off-2026-0009.txt | 1 |
| System owner | 3.1 | Please walk us through: An incident response plan exists. | ISM-0043 |  | 1 |
| System owner | 3.2 | Please walk us through: MFA for unprivileged users. | ISM-0974 | configs/identity/conditional-access-policies.csv; mail/2026-03-09-conditional-access-change.eml | 1 |
| System owner | 3.3 | Who approves privileged access, and when was it last revalidated? | ISM-1507, ISM-1647 | minutes/security-committee-2026-08-19.md; policies/access-control-policy.docx; procedures/privileged-access-request.md; tickets/access/req-2026-0008.txt; tickets/access/req-2026-0019.txt; tickets/access/req-2026-0027.txt | 2 |

## Justification wording (FR-47)

Produced by: rules FR-47 v1

### Findings

| Rule | Kind | Subject | Files | Quotes | Detail |
| --- | --- | --- | --- | --- | --- |
| FR-47 | missing-value | ISM-1490 |  |  | The firm template for Not implemented needs a value for reviewBy; until given, the wording shows \[reviewBy\]. |
| FR-47 | missing-value | ISM-1647 |  |  | The firm template for Not implemented needs a value for reviewBy; until given, the wording shows \[reviewBy\]. |

### Justification wording

| Control | Outcome | Justification | Template | Missing values |
| --- | --- | --- | --- | --- |
| ISM-1175 | Alternate control | ISM-1175 is not implemented as written; its intent is met by an alternate control: the intent is met by network design rather than account settings; the annex omits this control. | default |  |
| ISM-1490 | Not implemented | Not implemented. ISM-1490: planned for 2027 under an accepted risk; the web servers have no application control. The system owner has accepted this until \[reviewBy\]. | firm | reviewBy |
| ISM-1647 | Not implemented | Not implemented. ISM-1647: the committee recorded that this year's revalidation was not done; the annex omits this control. The system owner has accepted this until \[reviewBy\]. | firm | reviewBy |

## Engine record (FR-50)

Produced by: rules FR-50 v1

### Findings

No findings.

### Engine record

| Step | Engine | Produced by | Status | Findings | Skipped for want of |
| --- | --- | --- | --- | --- | --- |
| FR-45 RFI log | rules | rules FR-45 v1 | done | 6 |  |
| FR-46 Interview packs | rules | rules FR-46 v1 | done | 0 |  |
| FR-47 Justification wording | rules | rules FR-47 v1 | done | 2 |  |
| Gap proposals | model | model stub (gaps@1) | skipped | 0 |  |
