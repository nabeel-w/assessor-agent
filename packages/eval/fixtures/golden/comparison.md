# Evaluation comparison: baseline to candidate

|  | Base | Head |
|---|---|---|
| Run | baseline | candidate |
| Provider | llama-cpp | vllm |
| Model | synthetic-model-a | synthetic-model-b |
| Server version | llama-server b9000 | not reported |
| Prompt versions | propose 1.0.0 | propose 1.1.0, repair 1.0.0 |
| Started | 2026-12-16T01:00:00Z | 2026-12-16T02:00:00Z |

**Release gate: passed.** Head is no worse than base on the false "Effective" rate and citation precision. This verdict does not bind: both runs must be scored on the same signed-off labels and control scope.

| Metric | Base | Head | Change | Verdict |
|---|---|---|---|---|
| Outcome agreement | 81.0% | 95.2% | +14.3 pp | better |
| False "Effective" rate | 20.0% | 10.0% | -10.0 pp | better |
| False "Effective" rate (PRD target) | 4.8% | 4.8% | ±0.0 pp | same |
| Citation precision | 97.0% | 100.0% | +3.0 pp | better |
| Citation recall | 78.0% | 100.0% | +22.0 pp | better |
| Gap recall (controls) | 55.6% | 88.9% | +33.3 pp | better |
| Gap recall (rule findings) | 86.7% | 100.0% | +13.3 pp | better |
| Rule finding precision | 96.3% | 100.0% | +3.7 pp | better |
| Guard failure rate | 1.7% | 1.6% | -0.1 pp | better |
| Left for the assessor | 4.8% | 4.8% | ±0.0 pp | same |
| Time per control, median | 8676 ms | 6352 ms | -2324 ms | better |
| Time per control, 95th percentile | 12271 ms | 8757 ms | -3514 ms | better |
| Peak memory of the run | 217.0 MiB | 217.0 MiB | ±0.0 MiB | same |

## Controls that came right

ISM-0043, ISM-0974, ISM-1647, ISM-1690

## Controls that went wrong

ISM-1490
