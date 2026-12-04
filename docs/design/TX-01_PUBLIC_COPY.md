# TX-01 — Public-facing terminology

Public web copy only, after VP-12 acceptance at ccae5f5. Name availability displays the same text for positive results regardless of internal check state; occupied names and request errors remain distinct. Profile label is simply «Имя». Device help, management results, subscription history and public errors describe the customer-visible outcome without naming internal infrastructure or administrator actions. Branding and useful support/activation instructions remain intact.

No server-side checks, reserved-name rules, data, routes, permission policies, error codes, API response shape, CSS or administrative copy changes. This is copy minimization, not an API concealment or security-boundary change. Existing browser smoke covers both availability states, occupied names, the profile label and device text. Ordinary CI remains required, including responsive layout checks; no additional PNG acceptance run requested.
