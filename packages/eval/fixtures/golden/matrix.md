# Model matrix: 2 entries on 21 controls

Controls: ISM-0041, ISM-0043, ISM-0123, ISM-0252, ISM-0428, ISM-0430, ISM-0580, ISM-0843, ISM-0859, ISM-0974, ISM-1173, ISM-1175, ISM-1404, ISM-1490, ISM-1507, ISM-1511, ISM-1515, ISM-1546, ISM-1647, ISM-1648, ISM-1690

|  | baseline | candidate |
|---|---|---|
| Tier | laptop | gpu-server |
| Provider | llama-cpp | vllm |
| Model | synthetic-model-a | synthetic-model-b |
| Server version | llama-server b9000 | not reported |
| Prompt versions | propose 1.0.0 | propose 1.1.0, repair 1.0.0 |
| Started | 2026-12-16T01:00:00Z | 2026-12-16T02:00:00Z |
| Outcome agreement | 81.0% | 95.2% |
| False "Effective" rate | 20.0% | 10.0% |
| False "Effective" rate (PRD target) | 4.8% | 4.8% |
| Citation precision | 97.0% | 100.0% |
| Citation recall | 78.0% | 100.0% |
| Gap recall (controls) | 55.6% | 88.9% |
| Gap recall (rule findings) | 86.7% | 100.0% |
| Rule finding precision | 96.3% | 100.0% |
| Guard failure rate | 1.7% | 1.6% |
| Left for the assessor | 4.8% | 4.8% |
| Time per control, median | 8676 ms | 6352 ms |
| Time per control, 95th percentile | 12271 ms | 8757 ms |
| Peak memory of the run | 217.0 MiB | 217.0 MiB |

## Compared with baseline

| Entry | Release gate | Came right | Went wrong |
|---|---|---|---|
| candidate | passed | ISM-0043, ISM-0974, ISM-1647, ISM-1690 | ISM-1490 |
