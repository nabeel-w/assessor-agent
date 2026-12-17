# Evaluation report: baseline

|  |  |
|---|---|
| Run | baseline |
| Provider | llama-cpp |
| Model | synthetic-model-a |
| Server version | llama-server b9000 |
| Prompt versions | propose 1.0.0 |
| Started | 2026-12-16T01:00:00Z |
| Labels | Quillfeather Synthetic Services: 21 controls and 30 rule findings, not yet signed off by the assessor adviser, so this report does not gate a release |

## Headline metrics

| Metric | Value | Counts |
|---|---|---|
| Outcome agreement | 81.0% | 17 of 21 |
| False "Effective" rate | 20.0% | 2 of 10 |
| Citation precision | 97.0% | 32 of 33 |
| Citation recall | 78.0% | 32 of 41 |
| Gap recall (controls) | 55.6% | 5 of 9 |
| Gap recall (rule findings) | 86.7% | 26 of 30 |
| Rule finding precision | 96.3% | 26 of 27 |
| Guard failure rate | 1.7% | 2 of 120 |
| Left for the assessor | 4.8% | 1 of 21 |
| Time per control, median | 8676 ms |  |
| Time per control, 95th percentile | 12271 ms |  |
| Peak memory per control, highest | 217.0 MiB |  |

## Controls

- Scored: 21
- Missing from the run: ISM-1690
- Not labelled (ignored): none
- "Effective" with no citation: 1
- No proposal (failed): 1 of 21

### Outcome disagreements

| Control | Expected | Produced |
|---|---|---|
| ISM-0043 | No visibility | Effective |
| ISM-0974 | Ineffective | Effective |
| ISM-1647 | Not implemented | no outcome |
| ISM-1690 | Ineffective | no outcome |

### Guards

| Guard | Failed | Checks |
|---|---|---|
| citation-exists | 0.0% | 20 |
| quote-match | 0.0% | 20 |
| vocabulary | 0.0% | 20 |
| evidence-quality | 0.0% | 20 |
| unsupported-effective | 10.0% | 20 |
| injection | 0.0% | 20 |

## Rule findings

| Rule | Recall | Precision |
|---|---|---|
| FR-40 | 100.0% (4 of 4) | 100.0% (4 of 4) |
| FR-41 | 83.3% (5 of 6) | 83.3% (5 of 6) |
| FR-42 | 100.0% (3 of 3) | 100.0% (3 of 3) |
| FR-43 | 100.0% (4 of 4) | 100.0% (4 of 4) |
| FR-44 | 0.0% (0 of 3) | not measured (0 of 0) |
| FR-48 | 100.0% (8 of 8) | 100.0% (8 of 8) |
| FR-49 | 100.0% (2 of 2) | 100.0% (2 of 2) |

### Missed

- FR-41 certificate-expired: `reports.qss.example`
- FR-44 reference-missing: `IRP-001 section 2`
- FR-44 reference-missing: `POL-004 section 7.1`
- FR-44 reference-unsupported: `POL-003 section 2`

### Not in the labels

- FR-41 review-overdue: `POL-001`
