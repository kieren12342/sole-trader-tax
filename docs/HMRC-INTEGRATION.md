# HMRC integration verification — 8 December 2026

## Current release: filing preparation only

The application is a static GitHub Pages PWA with a local ledger; the release adds reviewed categories, receipt records, reports and exports. It sends no records, credentials, or declarations to HMRC. Accountant exports are not an approved bridging-software interface or return format. Standard periods only, no property income or calendar periods. The application does not determine whether a user is mandated or exempt.

**Production access blocker:** HMRC's Self Employment Business (MTD) API v5.0 beta (updated 2 December 2026) explicitly says the market window for new 2026–27 quarterly update products has closed and HMRC is no longer accepting production credential access requests for them. Its Business Source Adjustable Summary API v7.0 beta (updated 7 December) carries the same notice. Verify the next market-entry window and requirements directly with HMRC before seeking production access. No promise of recognition or acceptance is made. A current MTD-mandated user must continue using compatible software now.

## What was verified and implemented

| Requirement | This patch |
|---|---|
| Digital ledger amount, date and category | Original records + reviewed classifications, per trade, accounting basis and year. No automatic classification of deductibility. |
| Standard MTD cumulative summaries for each business | Draft 2026/27 cumulative summaries: 6 April to each period end, cut off at today's date for open periods. Gross business costs and reviewed allowable ordinary expenses separate; quarterly figures need review, not final tax adjustments. Calendar periods not implemented. |
| Income categories and expense headings | Internal codes aligned to HMRC's March 2026 quarterly direction, no assertion of exact API fields. Historical years use annual categories; capital/private items flagged separately. No automatic rounding to HMRC form boxes. |
| Evidence and retention | Receipt metadata, optional small attachments, references, stale links, JSON backup; normal five-year retention guidance. No automatic deletion or mandated retention guarantee. |
| Final return | Printable report and handover ZIP, **not** a return. Reconcile PAYE and other income, accounting adjustments, capital allowances, reliefs, losses, VAT, CIS, payments and final declaration separately. |

## Required next stage (not implemented or tested against HMRC)

1. Confirm target tax years, business types, user journeys and market-entry window with Developer Hub. Register an application and subscribe to the relevant sandbox APIs. Validate current supported API versions, tax-year-specific schemas and form mappings from the official mapping CSVs; do not convert this release's internal category keys blindly.
2. Implement a secure server-side integration for OAuth 2.0 user authorisation, registered callback and consent scopes, encrypted secrets/tokens, refresh/revocation and session security. Never embed HMRC client secrets or store tokens, UTRs/NINOs or authorisation material in public GitHub code or browser localStorage. Provide privacy policy, terms, access controls, data retention, secure backups, threat modelling, incident response and data protection compliance. A static site alone cannot protect a confidential OAuth client secret. Replace or audit the existing external Chart.js dependency before real customer data is handled commercially.
3. Retrieve business details/source identifiers, accounting/update periods and obligations. Maintain verified identity/business mappings; distinguish employment and self-employment; support individual business summaries and standard/calendar periods as applicable. Provide auditable correction/version history and data reconciliation, robust decimal/negative adjustments and import/export digital links. Resolve unsupported cases (VAT basis, refunds, multiple vehicles, traditional accounts, foreign income, etc.).
4. Implement the current Self Employment Business API quarterly cumulative endpoints; map categories with HMRC's official versioned schema. Implement review-before-submit, duplicate/idempotency protection, validation, correlation IDs, acknowledgement/retrieval, retry/error handling and no success claim until HMRC confirms. Handle corrections via the supported update journey. No silent filing. Complete the annual adjustment and calculation/final declaration journeys using the relevant Business Source Adjustable Summary, income, relief, calculation and finalisation APIs. A quarterly update is not a return. Confirm support for all other return components or compliant bridging arrangements.
5. Implement HMRC's legally required fraud-prevention headers for the actual architecture; validate using the Test Fraud Prevention Headers API. Test OAuth, obligations, quarterly and annual journeys, corrections, rejected payloads, outages, data protection and regression in sandbox; submit required evidence and obtain production credentials/recognition before any live use. Use the official test scenarios and service guide. Never test with a real taxpayer submission.
6. After approval, separately verify a deployment on the existing origin, backup/restore, PWA upgrade/cache coherence, browser quota, mobile UI, account data separation and rollback. The current patch intentionally has no submission functionality.

## Official sources (checked 8 December 2026)

- [MTD developer Self Employment Business v5.0](https://developer.service.hmrc.gov.uk/api-documentation/docs/api/service/self-employment-business-api/5.0) (2 Dec 2026; closed market notice, supported sandbox and production environments, fraud-prevention requirements and mapping link)
- [Business Source Adjustable Summary v7.0](https://developer.service.hmrc.gov.uk/api-documentation/docs/api/service/self-assessment-bsas-api/7.0) (7 Dec 2026; closed market notice)
- [HMRC developer terms of use](https://developer.service.hmrc.gov.uk/api-documentation/docs/terms-of-use) (fraud header testing, privacy and terms requirements)
- [OAuth credentials](https://developer.service.hmrc.gov.uk/api-documentation/docs/authorisation/credentials) (protect and rotate client secrets)
- [Get your software ready](https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/get-your-software-ready) (authorisation, periods)
- [MTD digital records](https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/create-digital-records) (amount/date/category)
- [Quarterly update direction](https://www.gov.uk/government/publications/update-notice-for-making-tax-digital-for-income-tax/making-tax-digital-for-income-tax-update-notice) (27 Mar 2026; trading income/expense headings)
- [Send quarterly updates](https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/send-quarterly-updates) (18 Nov 2026; cumulative updates, each business, no individual receipts)
- [Annual adjustments](https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/adjust-your-self-employment-and-property-income) and [submit tax return](https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/submit-your-tax-return) (18 Nov 2026)
- [Who needs MTD and when](https://www.gov.uk/guidance/get-ready-for-mtd-an-agent-toolkit/understanding-making-tax-digital-for-income-tax) (qualifying income and thresholds)
- [Business records and evidence](https://www.gov.uk/self-employed-records/what-records-to-keep) and [retention](https://www.gov.uk/self-employed-records/how-long-to-keep-your-records)
- [Simplified vehicle expenses](https://www.gov.uk/simpler-income-tax-simplified-expenses/vehicles) (2026/27 rate 55p first 10,000 car/goods-vehicle miles vs 45p before April 2026)
