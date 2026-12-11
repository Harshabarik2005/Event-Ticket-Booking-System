# Event ticket booking

Visitors can register, sign in, browse upcoming events, and filter the catalog. Administrators can publish, edit, and delete events from the dashboard.

## Run locally

Use Node.js 22.12 or later and a PostgreSQL 16+ database. Install packages with `npm ci`. Copy `.env.example` to `.env` and set `DATABASE_URL` to your local database. The database account needs permission to create tables in its schema. The API creates the tables on startup.

Run `npm run dev:api` and `npm run dev:web` in separate terminals, then open the URL printed by Vite, usually `http://localhost:5173`. Vite sends requests under `/api` to Express on port 3001 by default. Set `API_PORT` in `.env` to change both sides of that connection.

Register an account before granting it admin access. Run `npm run admin:promote -- admin@example.org` using the email of that account and the same `.env`. Reload the dashboard to see the event management controls.

## Run the tests

```sh
npm ci
npx playwright install chromium
npm test
npm run build
```

The API and browser suites each start a temporary PostgreSQL server by default. To use an existing test database, set `TEST_DATABASE_URL` in your environment or `.env`. Each suite creates and drops its own randomly named schema, so the database account needs permission to create schemas. Set `PLAYWRIGHT_CHANNEL=chrome` in the environment to use an installed Google Chrome for the browser tests.

## Milestone 2 test report

| Check | Result |
| --- | --- |
| HTTP integration with PostgreSQL | 16 passed |
| Playwright in Chrome | 9 passed |
| React production build | Passed |
| Database upgrade | Existing milestone 1 users and events passed the upgrade check |

## Design

React handles the forms and dashboard and calls the Express API. PostgreSQL stores accounts, sessions, and event details. Registration normalizes email before relying on the database's uniqueness constraint. Passwords are salted and hashed with scrypt. Sign-in issues an opaque bearer token that lasts one hour. The API stores its digest, and React keeps the token in session storage so it survives a reload in the same tab.

The server checks the account's stored role for every event mutation. It stores prices in paise and enforces unique event codes in PostgreSQL. Browse and search share the upcoming-only rule. Search combines the supplied filters and treats date endpoints as inclusive UTC calendar days.

The acceptance examples and HTTP contracts are in the [account access spec](docs/specs/01-account-access.md) and [event catalog spec](docs/specs/02-event-catalog.md). The Git history shows the test and implementation steps.

## My AI Usage

I used OpenAI Codex to read the assessment, outline the milestone, draft the acceptance examples, and build and run the JavaScript tests and implementation. Codex also helped diagnose Windows PostgreSQL shutdown behavior and set up browser tests. The failing tests made the expected behavior reviewable before each implementation change, and the green runs showed when it was safe to refactor.

For the event catalog, Codex helped draft the admin and filtering behavior, write each failing API or browser example, and implement the changes. The PostgreSQL tests made the effect of two competing event inserts visible. The browser tests let me check duplicate-code recovery and delete confirmation through the same controls an admin uses.

The assessment's transcript deliverable will use the complete original conversation exports or the permitted complete conversation copies at submission.
