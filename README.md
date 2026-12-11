# Event ticket booking

Visitors can register, sign in, browse upcoming events, and book tickets. My Bookings shows each buyer's history and lets them cancel before the event starts. Administrators can publish and edit events, and can delete events that have no bookings.

## Run locally

Use Node.js 22.12 or later and a PostgreSQL 16+ database. Install packages with `npm ci`. Copy `.env.example` to `.env` and set `DATABASE_URL` to your local database. The database account needs permission to create tables in its schema. The API creates the tables on startup.

Run `npm run dev:api` and `npm run dev:web` in separate terminals, then open the URL printed by Vite, usually `http://localhost:5173`. Vite sends requests under `/api` to Express on port 3001 by default. Set `API_PORT` in `.env` to change both sides of that connection.

Register an account before granting it admin access. Run `npm run admin:promote -- admin@example.org` using the email of that account and the same `.env`. Reload the dashboard to see the event management controls.

To book, sign in, open an upcoming event, choose **Book**, and enter the ticket count. A confirmation shows the number of tickets and their total. Once an event has a booking, use the event editor for changes such as pricing or venue.

Choose **My Bookings** to review confirmations and cancelled bookings. For an eligible booking, choose **Cancel booking** and confirm. The receipt stays in history as cancelled, and the Events page shows the returned seats.

## Run the tests

```sh
npm ci
npx playwright install chromium
npm test
npm run build
```

The API and browser suites each start a temporary PostgreSQL server by default. To use an existing test database, set `TEST_DATABASE_URL` in your environment or `.env`. Each suite creates and drops its own randomly named schema, so the database account needs permission to create schemas. Set `PLAYWRIGHT_CHANNEL=chrome` in the environment to use an installed Google Chrome for the browser tests.

## Milestone 4 test report

| Check | Result |
| --- | --- |
| HTTP integration with PostgreSQL | 33 passed |
| Playwright in Chrome | 16 passed |
| React production build | Passed |
| Last-seat contention | Two HTTP buyers waited on the same PostgreSQL row. One received 201, one received 409, and one confirmed booking was stored. |
| Database upgrade | An existing milestone 3 booking remained visible and cancellable after the upgrade |
| Cancellation contention | Two requests waited on the same event row. One received 200, one received 409, and the seats were restored once. |
| Cancellation rollback | A failed seat update preserved the confirmed booking and inventory, so the owner could retry. |

## Design

React handles the forms and dashboard and calls the Express API. PostgreSQL stores accounts, sessions, events, and bookings. Registration normalizes email before relying on the database's uniqueness constraint. Passwords are salted and hashed with scrypt. Sign-in issues an opaque bearer token that lasts one hour. The API stores its digest, and React keeps the token in session storage so it survives a reload in the same tab.

The server checks the account's stored role for every event mutation. It stores prices in paise and enforces unique event codes in PostgreSQL. Browse and search share the upcoming-only rule. Search combines the supplied filters and treats date endpoints as inclusive UTC calendar days.

Booking locks the event row before checking the start time and inventory. It saves the confirmed booking and decrements inventory in one transaction. The booking stores the unit price at reservation time and PostgreSQL calculates the total in paise.

Booking history is scoped to the signed-in account. Cancellation takes the same event row lock before checking the start time. A confirmed-to-cancelled update and seat restoration form a single transaction.

The acceptance examples and HTTP contracts are in the [account access spec](docs/specs/01-account-access.md), [event catalog spec](docs/specs/02-event-catalog.md), [ticket booking spec](docs/specs/03-ticket-booking.md), and [My Bookings and cancellation spec](docs/specs/04-my-bookings-and-cancellation.md). The Git history shows the test and implementation steps.

## My AI Usage

I used OpenAI Codex to read the assessment, outline the milestone, draft the acceptance examples, and build and run the JavaScript tests and implementation. Codex also helped diagnose Windows PostgreSQL shutdown behavior and set up browser tests. The failing tests made the expected behavior reviewable before each implementation change, and the green runs showed when it was safe to refactor.

For the event catalog, Codex helped draft the admin and filtering behavior, write each failing API or browser example, and implement the changes. The PostgreSQL tests made the effect of two competing event inserts visible. The browser tests let me check duplicate-code recovery and delete confirmation through the same controls an admin uses.

For ticket booking, Codex helped specify quantity and time boundaries, implement the transaction, and test two buyers against the last seat. Holding the PostgreSQL row lock in the test ensured both requests contended before it was released. The failing case showed a database constraint error for the losing buyer, and the passing case verified a clear availability response and exactly one stored booking.

For My Bookings and cancellation, Codex helped cover ownership, the event-start boundary, and two concurrent cancellation requests. The fault-injection test verified that a seat update failure rolls back the status change. Chrome tests checked the history, cancellation confirmation, and a stale booking updated by another request.

The assessment's transcript deliverable will use the complete original conversation exports or the permitted complete conversation copies at submission.
