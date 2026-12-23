# ferese-website

Static marketing site for FÈRÈSÉ Blinds & Nets, plus an internal tools page
(frame calculator, quote generator, and invoice generator) at `/tools`.

## Protecting the tools page

`/tools` and everything under `/tools/` is gated behind HTTP Basic Auth by
[`middleware.js`](./middleware.js). The public marketing site is unaffected.

### Setup

1. In Vercel → **Project → Settings → Environment Variables**, add:

   | Name             | Value                      |
   | ---------------- | -------------------------- |
   | `TOOLS_USERNAME` | `ferese` (or your own)     |
   | `TOOLS_PASSWORD` | a strong password of yours |

2. Redeploy. Visiting `/tools` will prompt for the username and password.

The gate **fails closed**: if `TOOLS_PASSWORD` is not set, every request to
`/tools` returns `401` rather than falling open.

### Local development

`middleware.js` only runs on Vercel. To test the gate locally, use
`vercel dev` (which reads `.env.local`), or run any static server and skip the
gate — the tools page itself has no dependency on the middleware.

Copy `.env.example` to `.env.local` and fill in your values.

### What is protected

- `/tools` and `/tools.html`
- `/tools/tools.js`, `/tools/tools.css`
- `/tools/lib/*` (pricing, PDF, quote, invoice, frame-plan, cutting-list logic)
- `/tools/frame-calculator.js`, `/tools/quote-generator.js`, `/tools/invoice-generator.js`
- `/tools/assets/*`, `/tools/fonts/*`

## Quote and invoice tools

The Quote Generator stores quotes separately from invoices in the browser's
local storage. Quotes include individually named room plans, draggable frames
that can be positioned anywhere inside each room, a two-page PDF, acceptance
status, and a 14-day validity period. Marking a quote accepted enables **Use
for invoice**, which loads its customer, frame, and cost details into the
Invoice Generator for review before an invoice is created. Quote and invoice
numbers are generated automatically but can be changed before saving; duplicate
numbers are rejected. Invoices created from quotes support an optional fixed
discount in naira, shown in the invoice totals and PDF.

### Changing the password

Update `TOOLS_PASSWORD` in Vercel and redeploy. Browsers cache Basic Auth
credentials per session, so you may need to close the tab to be re-prompted.
