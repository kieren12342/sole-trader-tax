# Sole Trader Tax Tracker — filing preparation

A mobile-friendly, local-first UK sole-trader ledger and tax-estimate PWA. Supported calculation and filing-preparation years: **2023/24 through 2026/27**. The Filing workspace prepares reviewed records for your accountant or compatible software; this project is **not recognised HMRC filing software** and cannot send a return or an MTD update.

## Start here

1. Open the existing GitHub Pages installation (keep the same URL/origin and browser profile). Export a full JSON backup before updating, clearing data or changing devices.
2. Use **Daily Log** to enter receipts of income, expenses and odometer readings with the correct date. Dashboard, Mileage, Expenses and Income show the recorded ledger. The raw expense labels are not determinations of tax deductibility.
3. In **Reports**, select the tax year, confirm taxpayer region, PAYE information and eligible deduction method and save your calculation settings. Reconfirm after changes to expense, mileage or PAYE records. The calculator is an earned-income estimate, not a complete tax return.
4. Open **Filing**, select the year, confirm your accounting basis and review each ledger entry. Assign consistent trade names (separate businesses must be kept separate), confirm the filing category, the business portion and the ordinary allowable portion. No suggested category is automatically accepted. Enter zero explicitly for excluded costs. For mileage, record confirmed business miles, vehicle and route/purpose. The review does not change the original ledger.
5. Attach receipt references or small files to expenses. Review outstanding warnings, correct the ledger, reconcile the filing totals with Reports and any other income, allowances or adjustments, and download the accountant ZIP. The HTML report is printable to PDF via your browser. Submit through compatible software or an accountant; never treat the ZIP as a submitted return.

## What the Filing pack contains

- `report.html`: standalone, print-friendly annual category totals, reviewed profit before further tax adjustments, cumulative quarterly figures for 2026/27, PAYE, estimate and outstanding review warnings.
- `ledger.csv`: selected-year income and expense details (and mileage references), original and reviewed category, business/allowable amounts, private portion, review status and notes. Future-dated entries are marked and excluded from totals.
- `categories.csv`: separate totals by trade, category and period, with recorded business costs distinguished from ordinary allowable costs. Quarterly summaries are cumulative, not amounts to add together.
- `mileage.csv`, `receipts.csv`, `paye.csv`: journeys, receipt evidence register and employment totals. `accountant-data.json` contains machine-readable selected-year data, reviews, stale reviews, links, exclusions and estimate settings. Keys ending in `Pence` use integer GBP pennies; CSV amounts use GBP.
- `receipts/`: optional attached original files (PDF, JPEG, PNG); generated safe filenames match the receipt register.

This is an accountant handover format, not an HMRC API payload, an SA100/SA103 form or a guaranteed import format for any named commercial product. The full restore JSON remains separate. CSV formula-leading text is neutralised for spreadsheet safety. JSON preserves original values.

## UK tax-year treatment

| Year | Class 4 main rate* | Class 2 small profits threshold | Weekly voluntary Class 2 | Car/van first 10,000 business miles** |
| --- | ---: | ---: | ---: | ---: |
| 2023/24 | 9% | £6,725 | £3.45 | 45p |
| 2024/25 | 6% | £6,725 | £3.45 | 45p |
| 2025/26 | 6% | £6,845 | £3.50 | 45p |
| 2026/27 | 6% | £7,105 | £3.65 | 55p |

*On profits over £12,570 up to £50,270; 2% above. Mixed Class 1/Class 4 annual maximum and contribution weeks may require verified inputs. In 2023/24 compulsory Class 2 applies to relevant profits above £12,570; from 2024/25 no compulsory Class 2, with contributions treated as paid at/above the small profits threshold where applicable. Voluntary contributions depend on eligibility. Personal Allowance is normally £12,570, tapered above £100,000; progressive Income Tax bands and Scottish rates apply. PAYE gross income and tax are separate from self-employment turnover. Existing engine scope is ordinary UK resident earned income; pension contributions, dividends, savings, capital gains, student loans, benefits charges, loss relief, VAT, CIS and many other adjustments require separate review.

**25p after 10,000 miles; motorcycles 24p. Rates are not an automatic claim. Use a valid deduction method per vehicle, avoid double counting, and retain mileage evidence. The existing estimate engine supports a single aggregate mileage scenario, not a full multi-vehicle method. Cash basis is the default for eligible businesses from 2024/25, not necessarily the basis for every taxpayer. Traditional accounts require accruals, stock and other adjustments not modelled here. Year-specific category profiles follow ordinary self-employment expense headings; exact form boxes and 2026/27 final forms must be checked before filing. Capital items are held out for separate review (eligible cash-basis items may be deductible; cars or traditional accounting may require capital allowances). Business entertainment is excluded from ordinary allowable costs. Private costs and unreviewed records are excluded. No automatic mileage or trading-allowance deduction is added to the Filing totals. Reports estimates remain separate.

## Records and privacy

- Storage remains `localStorage['soleTraderData']`. Filing reviews and receipts are additive under `filingV1`; unknown fields, existing records and original tax settings are preserved. No migration writes on page load. Writes use the existing validated `DataStore.commit`, which rejects conflicting tabs or quota failures. Old valid backups without `filingV1` open normally. Damaged data is left untouched and can be exported raw. Import replaces the entire ledger and filing extension after confirmation; clearing data explicitly clears filing records and attachments too.
- Review links use the original record ID and a snapshot; changes/deletions invalidate the link without deleting the evidence. Relink explicitly after checking. Duplicate ledger IDs cannot be reviewed silently. If a receipt is removed, its linked expense remains unchanged.
- Individual optional receipt attachments are limited to 512 KiB; combined base64 data is capped at 1.5 MiB to reduce browser quota risk. Store larger files externally and record stable references. Receipt references are not copies of the actual evidence. Keep secure originals and full backups. Browser storage may be cleared by the browser or user, and is not encrypted. ZIPs, JSON and reports contain confidential financial data; transfer securely and do not upload them to the public repository. This release adds no network calls or authentication. The pre-existing Chart.js CDN script remains an external dependency; review/vendoring it and stronger storage/security controls are required before commercial handling of customer financial data.
- Keep business records normally for at least five years after the 31 January online filing deadline (later filings or enquiries can extend this). Keep receipts/invoices, bank records and supporting calculations. A backup should be made before applying or rolling back an update; do not clear browser site data as troubleshooting. All report figures are drafts, including completed-year reports.

## HMRC integration status (checked 8 December 2026)

MTD for Income Tax starts 6 April 2026 if 2024/25 combined qualifying gross self-employment/property income exceeded £50,000; 2027 threshold £30,000 based on 2025/26 and 2028 threshold £20,000 based on 2026/27, subject to exceptions. PAYE does not count towards that threshold. The current filing workspace covers standard 6 April–5 April tax years only, with cumulative 2026/27 quarter ends 5 July, 5 October, 5 January and 5 April; filing deadlines 7 August, 7 November, 7 February and 7 May. Calendar-period (1 April–31 March) accounting, property, separate submissions, accounting adjustments and HMRC acknowledgement handling are not implemented. See [HMRC integration plan](docs/HMRC-INTEGRATION.md) for the verified requirements and blockers. No API endpoint, OAuth secret or live-submission button is included.

## Development and tests

This is a static PWA; run locally with `python -m http.server 8000` at the repository root and visit `http://localhost:8000/`. A separate origin has separate browser data; use a copy of a backup for testing, not your only copy. Close all old tabs/PWA windows after a release so the new scoped service worker can activate; it never clears the ledger. Existing GitHub Pages deployment workflow is unchanged.

```sh
node --test tests/*.test.js
python tests/browser-integration.py
python tests/filing-browser.py
```

Browser tests require Python Playwright and Chromium (or `CHROMIUM_PATH`). Tests use synthetic records and no HMRC traffic. Run the complete suites on the exact checked-out base plus patch before approving deployment. The repository has no new runtime dependencies. The prior v3 tax engine is untouched.

## Official references

- [HMRC allowable expenses](https://www.gov.uk/expenses-if-youre-self-employed)
- [Mileage rates](https://www.gov.uk/simpler-income-tax-simplified-expenses/vehicles)
- [National Insurance rates for self-employed](https://www.gov.uk/self-employed-tax-rates)
- [Income Tax rates and Personal Allowances](https://www.gov.uk/income-tax-rates)
- [Self-employment record retention](https://www.gov.uk/self-employed-records/how-long-to-keep-your-records)
- [Self Assessment full self-employment pages](https://www.gov.uk/government/publications/self-assessment-self-employment-full-sa103f)
- [MTD digital records](https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/create-digital-records)
- [MTD quarterly updates](https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/send-quarterly-updates)

Provided as-is for sole traders. Review with a qualified tax professional before filing.
