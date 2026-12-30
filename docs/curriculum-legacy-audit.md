# Curriculum Legacy & Collision Audit

Generated: 2026-12-30

## Summary

- Old `public/data/topics.js` topics: **612**
- Current curriculum items: **1406** (477 topics, 929 subtopics)
- Old topics linked to a current item via `legacyId`: **585**
- Current items with the same ID as their legacy ID: **533**
- Safe legacy aliases (legacy ID differs and does not collide): **44**
- Colliding legacy IDs (legacy ID is another current item's canonical ID): **8**
- Ambiguous legacy keys (`subject:code`, multiple old topics): **19** keys / **38** old topics
- Old topics not linked to any current item by `legacyId`: **27**

Current curriculum canonical IDs are unique. The collisions below are cross-scheme overlaps: an old identifier from `public/data/topics.js` equals the new canonical ID of a different item after the new syllabus renumbered or shifted topics.

## Why the collisions exist

IDs are built as `subject:form:syllabusCode`. The new syllabus source renumbered some topics relative to the old `topics.js` data. The legacy matcher then records the old ID as `legacyId`; when the new code of one item equals the old code of another, an old stored tag and a new canonical ID share the same string but mean different topics. Examples:

- Biology Form 1 swapped cell-structure codes `1.2.2` and `1.2.3`.
- Biology Form 1 inserted/moved `The Soil - Composition and Fertility` to `1.6.4`; old `1.6.3` is now `Waste Management` in the new data.
- Computer Science Form 3 inserted `Database` at `3.7`, shifting Artificial Intelligence, IoT, Mobile application, Cloud computing, and Robotics down one position (`3.8`-`3.12`).

Do **not** change the current syllabus display codes just to avoid this: they are the official curriculum codes shown to students and used by the curriculum data. Changing old codes would also break historical records. The correct safeguard is to distinguish ID schemes explicitly (for example `past_questions.topic_scheme`, already implemented) and migrate ambiguous rows only after checking live data.

## Colliding IDs (manual decision required)

| New item ID | New item title | Mapped legacy ID | Old title stored at legacy ID | Conflicting current title at same ID |
| --- | --- | --- | --- | --- |
| bio:1:1.2.2 | Basic Cell Structure | bio:1:1.2.3 | Basic Cell Structure and Function | Types of Cells |
| bio:1:1.2.3 | Types of Cells | bio:1:1.2.2 | Types of Cells | Basic Cell Structure |
| bio:1:1.6.4 | The Soil - Composition and Fertility | bio:1:1.6.3 | The Soil: Composition and Fertility | Waste Management |
| cs:3:3.8 | Artificial intelligence | cs:3:3.7 | Artificial Intelligence | Database |
| cs:3:3.9 | Internet of things (IoT) | cs:3:3.8 | Internet of Things IOT | Artificial intelligence |
| cs:3:3.10 | Mobile application | cs:3:3.9 | Mobile Application | Internet of things (IoT) |
| cs:3:3.11 | Cloud computing | cs:3:3.10 | Cloud Computing | Mobile application |
| cs:3:3.12 | Robotics | cs:3:3.11 | Robotics | Cloud computing |

## Safe legacy aliases

These legacy IDs differ from the new canonical ID and do not collide with another current item. Lesson lookup may safely fall back to them after trying the canonical ID.

| Current ID | Current title | Legacy ID | Old title |
| --- | --- | --- | --- |
| chem:1:1.4.4 | Chemical Symbols and Nuclide Notation | chem:1:1.5.1 | Chemical Symbols and Nuclide Notation |
| chem:1:1.4.5 | Electronic Configuration | chem:1:1.5.2 | Electronic Configuration |
| chem:1:1.4.6 | Isotopic Nature of Elements | chem:1:1.5.3 | Isotopic Nature of Elements |
| commerce:1:1.1 | Commerce | comm:1:1.1:commerce | Commerce |
| commerce:1:1.2 | Production | comm:1:1.2:production | Production |
| commerce:1:1.3 | Home trade | comm:1:1.3:home-trade | Home Trade |
| commerce:1:1.4 | Contracts | comm:1:1.4:contracts | Contracts |
| commerce:1:1.5 | Entrepreneurship | comm:1:1.5:entrepreneurship | Entrepreneurship |
| commerce:2:2.1 | Entrepreneurship | comm:2:2.1:entrepreneurship | Entrepreneurship |
| commerce:2:2.2 | Buying and selling on credit | comm:2:2.2:buying-and-selling-on-credit | Buying and Selling On Credit |
| commerce:2:2.3 | International trade | comm:2:2.3:international-trade | International Trade |
| commerce:2:2.4 | Customs and excise authority | comm:2:2.4:customs-and-excise-authority | Customs and Excise Authority |
| commerce:2:2.5 | Online business | comm:2:2.5:online-business | Online Business |
| commerce:2:2.6 | Consumer protection | comm:2:2.6 | Consumer Protection |
| commerce:3:3.1 | Business units | comm:3:3.1:business-units | Business Units |
| commerce:3:3.2 | Capital markets | comm:3:3.2:capital-markets | Capital Markets |
| commerce:3:3.3 | Banking and finance | comm:3:3.3:banking-and-finance | Banking and Finance |
| commerce:3:3.4 | Insurance | comm:3:3.4:insurance | Insurance |
| commerce:4:4.1 | Communication | comm:4:4.1:communication | Communication |
| commerce:4:4.2 | Transport | comm:4:4.2:transport | Transport |
| commerce:4:4.3 | Warehousing | comm:4:4.3:warehousing | Warehousing |
| commerce:4:4.4 | Advertising | comm:4:4.4:advertising | Advertising |
| cs:3:3.6 | Web development | cs:3:3.6:web-development | Web Development |
| cs:3:3.7 | Database | cs:3:3.6:database | Database |
| accounts:1:1.1 | Principles of accounts | comm:1:1.1:principles-of-accounts | Principles of Accounts |
| accounts:1:1.2 | Ethics | comm:1:1.2:ethics | Ethics |
| accounts:1:1.3 | Business transactions | comm:1:1.3:business-transactions | Business Transactions |
| accounts:1:1.4 | The ledger | comm:1:1.4:the-ledger | The Ledger |
| accounts:1:1.5 | Books of prime entry | comm:1:1.5:books-of-prime-entry | Books of Prime Entry |
| accounts:2:2.1 | Books of prime entry | comm:2:2.1:books-of-prime-entry | Books of Prime Entry |
| accounts:2:2.2 | Trial balance | comm:2:2.2:trial-balance | Trial Balance |
| accounts:2:2.3 | Capital and revenue receipts and expenditure | comm:2:2.3:capital-and-revenue-receipts-and-expenditure | Capital and Revenue Receipts and Expenditure |
| accounts:2:2.4 | Financial statements of a sole trader | comm:2:2.4:financial-statements-of-a-sole-trader | Financial Statements of A Sole Trader |
| accounts:2:2.5 | Introduction to accounting ratios | comm:2:2.5:introduction-to-accounting-ratios | Introduction To Accounting Ratios |
| accounts:3:3.1 | Adjustments to financial statements | comm:3:3.1:adjustments-to-financial-statements | Adjustments To Financial Statements |
| accounts:3:3.2 | Bank reconciliation | comm:3:3.2:bank-reconciliation | Bank Reconciliation |
| accounts:3:3.3 | Limitations of the trial balance | comm:3:3.3:limitations-of-the-trial-balance | Limitations of The Trial Balance |
| accounts:3:3.4 | Control accounts | comm:3:3.4:control-accounts | Control Accounts |
| accounts:3:3.5 | Adjustments to financial statements | comm:3:3.5 | Adjustments To Financial Statements |
| accounts:4:4.1 | Accounts of non-profit making organisations/club accounts | comm:4:4.1:accounts-of-non-profit-making-organisations-club-accounts | Accounts of Non-Profit Making Organisations/Club Accounts |
| accounts:4:4.2 | Partnership accounts | comm:4:4.2:partnership-accounts | Partnership Accounts |
| accounts:4:4.3 | Incomplete records and single entry | comm:4:4.3:incomplete-records-and-single-entry | Incomplete Records and Single Entry |
| accounts:4:4.4 | Manufacturing accounts | comm:4:4.4:manufacturing-accounts | Manufacturing Accounts |
| accounts:4:4.5 | Data processing systems in accounting | comm:4:4.5 | Data Processing Systems In Accounting |

## Ambiguous legacy keys

Bare `subject:code` keys that match more than one old topic. The old `topics.js` unique IDs with slug suffixes remain unique; bare keys must not be guessed.

| Ambiguous key | Old unique IDs and titles |
| --- | --- |
| comm:1.1 | comm:1:1.1:commerce — Commerce; comm:1:1.1:principles-of-accounts — Principles of Accounts |
| comm:1.2 | comm:1:1.2:production — Production; comm:1:1.2:ethics — Ethics |
| comm:1.3 | comm:1:1.3:home-trade — Home Trade; comm:1:1.3:business-transactions — Business Transactions |
| comm:1.4 | comm:1:1.4:contracts — Contracts; comm:1:1.4:the-ledger — The Ledger |
| comm:1.5 | comm:1:1.5:entrepreneurship — Entrepreneurship; comm:1:1.5:books-of-prime-entry — Books of Prime Entry |
| comm:2.1 | comm:2:2.1:entrepreneurship — Entrepreneurship; comm:2:2.1:books-of-prime-entry — Books of Prime Entry |
| comm:2.2 | comm:2:2.2:buying-and-selling-on-credit — Buying and Selling On Credit; comm:2:2.2:trial-balance — Trial Balance |
| comm:2.3 | comm:2:2.3:international-trade — International Trade; comm:2:2.3:capital-and-revenue-receipts-and-expenditure — Capital and Revenue Receipts and Expenditure |
| comm:2.4 | comm:2:2.4:customs-and-excise-authority — Customs and Excise Authority; comm:2:2.4:financial-statements-of-a-sole-trader — Financial Statements of A Sole Trader |
| comm:2.5 | comm:2:2.5:online-business — Online Business; comm:2:2.5:introduction-to-accounting-ratios — Introduction To Accounting Ratios |
| comm:3.1 | comm:3:3.1:business-units — Business Units; comm:3:3.1:adjustments-to-financial-statements — Adjustments To Financial Statements |
| comm:3.2 | comm:3:3.2:capital-markets — Capital Markets; comm:3:3.2:bank-reconciliation — Bank Reconciliation |
| comm:3.3 | comm:3:3.3:banking-and-finance — Banking and Finance; comm:3:3.3:limitations-of-the-trial-balance — Limitations of The Trial Balance |
| comm:3.4 | comm:3:3.4:insurance — Insurance; comm:3:3.4:control-accounts — Control Accounts |
| comm:4.1 | comm:4:4.1:communication — Communication; comm:4:4.1:accounts-of-non-profit-making-organisations-club-accounts — Accounts of Non-Profit Making Organisations/Club Accounts |
| comm:4.2 | comm:4:4.2:transport — Transport; comm:4:4.2:partnership-accounts — Partnership Accounts |
| comm:4.3 | comm:4:4.3:warehousing — Warehousing; comm:4:4.3:incomplete-records-and-single-entry — Incomplete Records and Single Entry |
| comm:4.4 | comm:4:4.4:advertising — Advertising; comm:4:4.4:manufacturing-accounts — Manufacturing Accounts |
| cs:3.6 | cs:3:3.6:web-development — Web Development; cs:3:3.6:database — Database |

## Unmapped old topics

Old topics with no `legacyId` on any current item. These are candidates for review/retirement; old data tagged with these IDs will not resolve to a current topic automatically.

| Subject | Form | Code | Old ID | Old title |
| --- | --- | --- | --- | --- |
| eng | 3 | 3.3.6 | eng:3:3.3.6 | Minutes |
| bio | 1 | 1.3.1 | bio:1:1.3.1 | Types of Nutrition |
| bio | 1 | 1.6.2 | bio:1:1.6.2 | Biotic and Abiotic Factors |
| bio | 2 | 2.2.2 | bio:2:2.2.2 | Staining Specimens |
| bio | 2 | 2.6.1 | bio:2:2.6.1 | Classification of Living Things |
| bio | 3 | 3.1.2 | bio:3:3.1.2 | Food Tests |
| bio | 3 | 3.3.4 | bio:3:3.3.4 | Gaseous Exchange |
| bio | 3 | 3.4.1 | bio:3:3.4.1 | Reproduction in Frogs |
| bio | 3 | 3.4.2 | bio:3:3.4.2 | Reproduction in Humans |
| bio | 4 | 4.1.1 | bio:4:4.1.1 | Research |
| bio | 4 | 4.3.2 | bio:4:4.3.2 | Homeostasis in Humans |
| bio | 4 | 4.5.1 | bio:4:4.5.1 | Sense Organs |
| bio | 4 | 4.5.2 | bio:4:4.5.2 | Support and Locomotion |
| bio | 4 | 4.6.2 | bio:4:4.6.2 | Conservation |
| chem | 1 | 1.4.3 | chem:1:1.4.3 | Atomic Number and Mass Number |
| chem | 3 | 3.2 | chem:3:3.2 | Thermo Chemistry |
| chem | 3 | 3.4.2 | chem:3:3.4.2 | Conductors |
| chem | 4 | 4.1.4 | chem:4:4.1.4 | Electronic Waste Management |
| chem | 4 | 4.4.2 | chem:4:4.4.2 | Pollution |
| phys | 1 | 1.1.3 | phys:1:1.1.3 | Safety and Waste Management |
| phys | 1 | 1.2.2 | phys:1:1.2.2 | Kinetic Theory of Matter |
| phys | 1 | 1.5.3 | phys:1:1.5.3 | Isotopic Nature of Elements |
| cs | 2 | 2.5 | cs:2:2.5 | Cybersecurity |
| pe | 1 | 1.9 | pe:1:1.9 | Sports Skills and Activity Development |
| pe | 2 | 2.8 | pe:2:2.8 | Sports Skills and Activities Development |
| pe | 3 | 3.7 | pe:3:3.7 | Sports Skills and Activities Development |
| pe | 4 | 4.4 | pe:4:4.4 | Sports Skills and Activities Development |

## Database cross-check

Not completed: database host `127.0.0.1:55432` failed with `ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:55432`.

Re-run in an environment with database access:

```bash
node tools/audit-legacy-topics.js --db --markdown
```
