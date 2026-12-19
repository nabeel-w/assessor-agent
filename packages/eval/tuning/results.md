# Tuning: 3 runs on 5 controls

**Dry run.** No model was called; these numbers justify no default.

Controls: ISM-0041, ISM-0043, ISM-0428, ISM-1175, ISM-1490

| Entry | Tier | Model | Prompt | Outcome agreement | False "Effective" rate | False "Effective" rate (PRD target) | Citation precision | Citation recall | Gap recall (controls) | Gap recall (rule findings) | Rule finding precision | Guard failure rate | Left for the assessor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| weak-laptop | weak-laptop | small-model | propose@1 | 20.0% | 0.0% | 0.0% | not measured | 0.0% | 100.0% | not measured | not measured | 0.0% | 0.0% |
| laptop | laptop | medium-model | propose@1 | 20.0% | 0.0% | 0.0% | not measured | 0.0% | 100.0% | not measured | not measured | 0.0% | 0.0% |
| gpu-server | gpu-server | large-model | propose@1 | 20.0% | 0.0% | 0.0% | not measured | 0.0% | 100.0% | not measured | not measured | 0.0% | 0.0% |

## Defaults per tier

| Tier | Default | Prompt | Status | Basis | Candidates and reasons |
|---|---|---|---|---|---|
| laptop | any model the suite passes | propose@1 | provisional | BUILD-SPEC starting list: a 20B to 30B open-weight model in 4-bit; no recorded run yet | laptop propose@1: nothing-cited |
| gpu-server | any model the suite passes | propose@1 | provisional | BUILD-SPEC starting list: a 70B to 120B open-weight model; no recorded run yet | gpu-server propose@1: nothing-cited |
| weak-laptop | rules only | propose@1 | provisional | BUILD-SPEC: rules-only mode, plus a small model for aa ask; no recorded run yet | weak-laptop propose@1: nothing-cited |
| hosted | gemini-3.1-flash-lite | propose@1 | provisional | The evaluation workflow's model (NC only, --allow-hosted); no recorded run yet | none |
