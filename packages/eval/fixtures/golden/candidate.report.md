# Evaluation report: candidate

|  |  |
|---|---|
| Run | candidate |
| Provider | vllm |
| Model | synthetic-model-b |
| Server version | not reported |
| Prompt versions | propose 1.1.0, repair 1.0.0 |
| Started | 2026-12-16T02:00:00Z |
| Labels | Quillfeather Synthetic Services: 21 controls and 30 rule findings, not yet signed off by the assessor adviser, so this report does not gate a release |

## Headline metrics

| Metric | Value | Counts |
|---|---|---|
| Outcome agreement | 95.2% | 20 of 21 |
| False "Effective" rate | 10.0% | 1 of 10 |
| Citation precision | 100.0% | 41 of 41 |
| Citation recall | 100.0% | 41 of 41 |
| Gap recall (controls) | 88.9% | 8 of 9 |
| Gap recall (rule findings) | 100.0% | 30 of 30 |
| Rule finding precision | 100.0% | 30 of 30 |
| Guard failure rate | 1.6% | 2 of 128 |
| Left for the assessor | 4.8% | 1 of 21 |
| Time per control, median | 6352 ms |  |
| Time per control, 95th percentile | 8757 ms |  |
| Peak memory per control, highest | 217.0 MiB |  |

## Controls

- Scored: 21
- Missing from the run: none
- Not labelled (ignored): none
- "Effective" with no citation: 0
- No proposal (failed): 0 of 21

### Outcome disagreements

| Control | Expected | Produced |
|---|---|---|
| ISM-1490 | Not implemented | Effective |

### Guards

| Guard | Failed | Checks |
|---|---|---|
| citation-exists | 0.0% | 21 |
| quote-match | 8.7% | 23 |
| vocabulary | 0.0% | 21 |
| evidence-quality | 0.0% | 21 |
| unsupported-effective | 0.0% | 21 |
| injection | 0.0% | 21 |

## Rule findings

| Rule | Recall | Precision |
|---|---|---|
| FR-40 | 100.0% (4 of 4) | 100.0% (4 of 4) |
| FR-41 | 100.0% (6 of 6) | 100.0% (6 of 6) |
| FR-42 | 100.0% (3 of 3) | 100.0% (3 of 3) |
| FR-43 | 100.0% (4 of 4) | 100.0% (4 of 4) |
| FR-44 | 100.0% (3 of 3) | 100.0% (3 of 3) |
| FR-48 | 100.0% (8 of 8) | 100.0% (8 of 8) |
| FR-49 | 100.0% (2 of 2) | 100.0% (2 of 2) |

### Missed

None.

### Not in the labels

None.
