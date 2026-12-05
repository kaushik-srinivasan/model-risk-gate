# Public model documentation, screened 2026-11-30

Keyword screen plus the app's own gate and sweep planner. A gap means the document does not say; it is not a statement about the publisher's internal controls.

## PUB-1 FRB/US (Federal Reserve Board macroeconomic model)

Source: https://www.federalreserve.gov/econres/us-models-about.htm (sha256 of the saved copy 28c1cb6eb7706bb4..., 2920 characters screened)

| SR 26-2 element | In the document? | Passage |
|---|---|---|
| Statement of purpose and intended use (Section IV, Model Development and Model Use) | yes | ...economy that was developed at the Federal Reserve Board, where it has been in use since 1996 for forecasting, analysis of policy options, and research projects. The design of FR... |
| Design, theory and methodology (Section IV, Model Development and Model Use) | yes | FRB/US is a large-scale estimated general equilibrium model of the U.S. economy that was developed at the Federal Reserve Board, where it has b... |
| Data used to build the model (Section IV, Model Development and Model Use) | yes | ...more flexibly, which permits its equations to better capture patterns in historical data and facilitates modeling the economy in greater detail. For example, FRB/US contains all... |
| Assumptions and limitations (Section IV, Model Use (limitations) and Section VI (documentation)) | yes | ...distinctive feature of FRB/US is its ability to switch between alternative assumptions about how economic agents form expectations. Under the VAR-based option, expectations are... |
| Testing and outcomes analysis (performance evidence) (Section IV (model testing) and Section V (outcomes analysis)) | **not found** |  |
| Ongoing monitoring (Section V, Model Validation and Monitoring (ongoing model monitoring)) | **not found** |  |
| Version and change history (Section VI, Governance and Controls (model inventory, documentation)) | yes | ...accounts. Since its original development, the model has continuously undergone changes to reflect the evolving structure of the economy, including conceptual revisions to secto... |
| Independent validation (Section V, Model Validation and Monitoring) | **not found** |  |

Gate: refuses approval - no validation evidence attached (the Validation Evidence field is empty).
Sweep: selected, High finding - approved, but no validation report is linked.

## PUB-2 FinBERT (ProsusAI/finbert, financial sentiment)

Source: https://huggingface.co/ProsusAI/finbert (sha256 of the saved copy 32d38310f6343e42..., 4579 characters screened)

| SR 26-2 element | In the document? | Passage |
|---|---|---|
| Statement of purpose and intended use (Section IV, Model Development and Model Use) | yes | ...the British pound gained." --- # FinBERT FinBERT is a pre-trained NLP model to analyze sentiment of financial text. It is built by further training the BERT language model in t... |
| Design, theory and methodology (Section IV, Model Development and Model Use) | yes | ...model in the finance domain, using a large financial corpus and thereby fine-tuning it for financial sentiment classification. [Financial PhraseBank](https://www.research... |
| Data used to build the model (Section IV, Model Development and Model Use) | yes | ...the BERT language model in the finance domain, using a large financial corpus and thereby fine-tuning it for financial sentiment classification. [Financial PhraseBank]... |
| Assumptions and limitations (Section IV, Model Use (limitations) and Section VI (documentation)) | **not found** |  |
| Testing and outcomes analysis (performance evidence) (Section IV (model testing) and Section V (outcomes analysis)) | **not found** |  |
| Ongoing monitoring (Section V, Model Validation and Monitoring (ongoing model monitoring)) | **not found** |  |
| Version and change history (Section VI, Governance and Controls (model inventory, documentation)) | **not found** |  |
| Independent validation (Section V, Model Validation and Monitoring) | **not found** |  |

Gate: refuses approval - no validation evidence attached (the Validation Evidence field is empty); the AI Risk Class field is empty, so the AI model has not been classified.
Sweep: selected, High finding - approved, but no validation report is linked.

## PUB-3 FinBERT-tone (yiyanghkust/finbert-tone)

Source: https://huggingface.co/yiyanghkust/finbert-tone (sha256 of the saved copy 08ba7a2622be2e9c..., 1943 characters screened)

| SR 26-2 element | In the document? | Passage |
|---|---|---|
| Statement of purpose and intended use (Section IV, Model Development and Model Use) | yes | ...`FinBERT` is a BERT model pre-trained on financial communication text. The purpose is to enhance financial NLP research and practice. It is trained on the following three f... |
| Design, theory and methodology (Section IV, Model Development and Model Use) | yes | ...Link](https://github.com/yya518/FinBERT) This released `finbert-tone` model is the `FinBERT` model fine-tuned on 10,000 manually annotated (positive, negative, neutral) sentences from analyst repor... |
| Data used to build the model (Section IV, Model Development and Model Use) | yes | ...strong and we have plenty of liquidity" --- `FinBERT` is a BERT model pre-trained on financial communication text. The purpose is to enhance financial NLP research and practi... |
| Assumptions and limitations (Section IV, Model Use (limitations) and Section VI (documentation)) | **not found** |  |
| Testing and outcomes analysis (performance evidence) (Section IV (model testing) and Section V (outcomes analysis)) | **not found** |  |
| Ongoing monitoring (Section V, Model Validation and Monitoring (ongoing model monitoring)) | **not found** |  |
| Version and change history (Section VI, Governance and Controls (model inventory, documentation)) | **not found** |  |
| Independent validation (Section V, Model Validation and Monitoring) | **not found** |  |

Gate: refuses approval - no validation evidence attached (the Validation Evidence field is empty); the AI Risk Class field is empty, so the AI model has not been classified.
Sweep: selected, High finding - approved, but no validation report is linked.

## PUB-4 Fraud detection classifier (adaptive-classifier/fraud-detection)

Source: https://huggingface.co/adaptive-classifier/fraud-detection (sha256 of the saved copy e686f7398291aef7..., 1612 characters screened)

| SR 26-2 element | In the document? | Passage |
|---|---|---|
| Statement of purpose and intended use (Section IV, Model Development and Model Use) | **not found** |  |
| Design, theory and methodology (Section IV, Model Development and Model Use) | yes | ...addition. You can install it with `pip install adaptive-classifier`. ## Model Details - Base Model: answerdotai/ModernBERT-base - Number of Classes: 2 - Total Examples: 10 - E... |
| Data used to build the model (Section IV, Model Development and Model Use) | **not found** |  |
| Assumptions and limitations (Section IV, Model Use (limitations) and Section VI (documentation)) | yes | ...distribution above - Prototype Memory: Active - Neural Adaptation: Active ## Limitations This model: - Requires at least 3 examples per class - Has a maximum of 150 examples per... |
| Testing and outcomes analysis (performance evidence) (Section IV (model testing) and Section V (outcomes analysis)) | **not found** |  |
| Ongoing monitoring (Section V, Model Validation and Monitoring (ongoing model monitoring)) | **not found** |  |
| Version and change history (Section VI, Governance and Controls (model inventory, documentation)) | **not found** |  |
| Independent validation (Section V, Model Validation and Monitoring) | **not found** |  |

Gate: refuses approval - no validation evidence attached (the Validation Evidence field is empty); the AI Risk Class field is empty, so the AI model has not been classified.
Sweep: selected, High finding - approved, but no validation report is linked.

