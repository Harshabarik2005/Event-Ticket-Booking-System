# Event ticket booking

Visitors can register, sign in, browse upcoming events, and book tickets. My Bookings shows each buyer's history and lets them cancel before the event starts. Administrators can publish and edit events, add seats, and delete events that have no bookings.

The project uses JavaScript throughout, with React and Vite in the browser, Express on Node.js for the API, and PostgreSQL for persistence. I chose JavaScript so I could explain the same language across the UI, API, and tests.

## Run locally

Use Node.js 22.12 or later and a PostgreSQL 16+ database. Install packages with `npm ci`. Copy `.env.example` to `.env` and set `DATABASE_URL` to your local database. The database account needs permission to create tables in its schema. The API creates the tables on startup.

Run `npm run dev:api` and `npm run dev:web` in separate terminals, then open the URL printed by Vite, usually `http://localhost:5173`. Vite sends requests under `/api` to Express on port 3001 by default. Set `API_PORT` in `.env` to change both sides of that connection.

### Invite an administrator

1. Register a regular account. In a trusted terminal using the same `.env`, run `npm run admin:promote -- admin@example.org` with that account's email.
2. The command prints a single-use code. The operator must deliver it privately to the registered mailbox. For a local demo with your own account, copy it directly from the terminal. A new code replaces the previous one.
3. Open [the invitation page](http://localhost:5173/#admin-invite) on the running site, sign in with the invited account, and enter the code within 15 minutes. For other ports, append `/#admin-invite` to the site URL. Successful redemption opens the admin dashboard and revokes the account's other sessions.

### Use the dashboard

To book, sign in, open an upcoming event, choose **Book**, and enter the ticket count. A confirmation shows the number of tickets and their total. Once an event has a booking, use the event editor for changes such as pricing or venue.

Choose **My Bookings** to review confirmations and cancelled bookings. For an eligible booking, choose **Cancel booking** and confirm. The receipt stays in history as cancelled, and the Events page shows the returned seats.

As an admin, choose **Add seats** on an upcoming event card and enter the number of extra seats. The updated inventory appears on the card and buyers can book a reopened event.

## Screenshots

These screens show the same two sample events in Chrome. The buyer kept two concert tickets and cancelled one workshop ticket.

<details open>
<summary>Upcoming events before booking</summary>

![Two upcoming events with prices, seat counts and booking controls](docs/screenshots/catalog.png)

</details>

<details>
<summary>My Bookings after cancellation</summary>

![A confirmed concert booking and a cancelled workshop booking](docs/screenshots/bookings.png)

</details>

<details>
<summary>Admin dashboard after both transactions</summary>

![Admin controls and updated availability of 22 concert seats and 6 workshop seats](docs/screenshots/admin.png)

</details>

## Run the tests

```sh
npm ci
npx playwright install chromium
npm test
npm run build
```

The API and browser suites each start a temporary PostgreSQL server by default. To use an existing test database, set `TEST_DATABASE_URL` in your environment or `.env`. Each suite creates and drops its own randomly named schema, so the database account needs permission to create schemas. Set `PLAYWRIGHT_CHANNEL=chrome` in the environment to use an installed Google Chrome for the browser tests.

## Test report

| Check | Result |
| --- | --- |
| HTTP integration with PostgreSQL | 48 passed |
| Playwright in Chrome | 24 passed |
| React production build | Passed |
| Last-seat contention | Two HTTP buyers waited on the same PostgreSQL row. One received 201, one received 409, and one confirmed booking was stored. |
| Database upgrade | Applying the migration twice to the previous schema preserved an existing session and booking. The buyer could cancel after the upgrade. |
| Cancellation contention | Two requests waited on the same event row. One received 200, one received 409, and the seats were restored once. |
| Cancellation rollback | A failed seat update preserved the confirmed booking and inventory, so the owner could retry. |
| Seat additions | Concurrent increments both succeeded when they fit. At the limit, one succeeded and one returned 409. |
| Lost response | The server applied five extra seats, then the browser lost the response. Retrying the same form left 15 seats from an initial 10. |
| Concurrent edits | A stale venue edit received 409 and preserved another editor's price change. |
| Authentication limits | Requests over the limit received 429. A login attempt could proceed again after the window expired. |
| Admin invitation | Only the invited account could redeem a current code. Two simultaneous claims produced one 204 and one 403. |

## Design

React handles the forms and dashboard and calls the Express API. PostgreSQL stores accounts, sessions, events, and bookings. Registration normalizes email before relying on the database's uniqueness constraint. Passwords are salted and hashed with scrypt. Sign-in issues an opaque bearer token that lasts one hour. The API stores its digest, and React keeps the token in session storage so it survives a reload in the same tab.

Sign-out revokes only the current session. Before hashing passwords, the API allows 30 registration requests and 120 login requests per source IP each minute. It also limits logins to 10 per normalized email per minute. Requests over a limit receive HTTP 429 with a 60-second retry delay. These counts include successful requests. Express uses the connecting IP, so clients behind the local Vite proxy share the source limit.

The server checks the account's stored role for every event mutation. It stores prices in paise and enforces unique event codes in PostgreSQL. Browse and search share the upcoming-only rule. Search combines the supplied filters and treats date endpoints as inclusive UTC calendar days.

An event edit must include the `revision` returned by the catalog. The server checks it under the event lock and increments it on save. A stale editor receives 409 and must reload before saving. Seat changes have a separate availability check.

Booking locks the event row before checking the start time and inventory. It saves the confirmed booking and decrements inventory in one transaction. The booking stores the unit price at reservation time and PostgreSQL calculates the total in paise.

The browser sends the displayed unit price as `expectedTicketPrice` so a price change requires a fresh confirmation. Booking and Add seats each generate a `requestId` when the form opens. A retry with that ID after a successful transaction receives 409 and leaves inventory unchanged. API clients must supply these optional fields to get the same protections.

Booking history is scoped to the signed-in account. Cancellation takes the same event row lock before checking the start time. A confirmed-to-cancelled update and seat restoration form a single transaction.

Seat additions use that event row lock and check the combined total of available seats and confirmed tickets. The integer limit leaves room to restore every confirmed ticket if its owner cancels.

The acceptance examples and HTTP contracts are in the [account access spec](docs/specs/01-account-access.md), [event catalog spec](docs/specs/02-event-catalog.md), [ticket booking spec](docs/specs/03-ticket-booking.md), [My Bookings and cancellation spec](docs/specs/04-my-bookings-and-cancellation.md), and [admin seat additions spec](docs/specs/05-add-seats.md). The Git history shows the test and implementation steps.

## My AI Usage

I used OpenAI Codex to read the assessment, outline the milestone, draft the acceptance examples, and build and run the JavaScript tests and implementation. Codex also helped diagnose Windows PostgreSQL shutdown behavior and set up browser tests. The failing tests made the expected behavior reviewable before each implementation change, and the green runs showed when it was safe to refactor.

For the event catalog, Codex helped draft the admin and filtering behavior, write each failing API or browser example, and implement the changes. The PostgreSQL tests made the effect of two competing event inserts visible. The browser tests let me check duplicate-code recovery and delete confirmation through the same controls an admin uses.

For ticket booking, Codex helped specify quantity and time boundaries, implement the transaction, and test two buyers against the last seat. Holding the PostgreSQL row lock in the test ensured both requests contended before it was released. The failing case showed a database constraint error for the losing buyer, and the passing case verified a clear availability response and exactly one stored booking.

For My Bookings and cancellation, Codex helped cover ownership, the event-start boundary, and two concurrent cancellation requests. The fault-injection test verified that a seat update failure rolls back the status change. Chrome tests checked the history, cancellation confirmation, and a stale booking updated by another request.

For admin seat additions, Codex helped specify count limits, test reopening a sold-out event, and share inventory locking and validation across booking and admin actions. The capacity test added seats while a booking was confirmed, then cancelled that booking to verify its seats could still be restored.

Codex also helped implement permission recovery, isolate test data, and test stale event edits, repeated seat additions, authentication limits and admin invitations. It ran the API and Chrome suites, checked the database upgrade, captured the screenshots and updated this report.

### Conversation history

[Open the Codex conversation](prompts/Codex.txt) to read the original prompts, progress updates, answers and code examples in order. This is a plain-text copy of the user-visible conversation with local paths redacted.

### AI assistance on eight earlier commits

For these four fixes, I asked OpenAI Codex to show a failing test first, then propose the code changes and explain them. I applied and pushed the changes myself. These eight published commits lack a `Co-authored-by` trailer. The table records the assistance for each commit while keeping the original history intact.

| Commit | Step | What Codex helped me do |
| --- | --- | --- |
| [`b822cfa`](https://github.com/Harshabarik2005/Event-Ticket-Booking-System/commit/b822cfa81681a9aaea10b5b10352eaf689595316) | Test | Reproduce a stale venue edit that would erase five seats added by another admin. |
| [`58c7293`](https://github.com/Harshabarik2005/Event-Ticket-Booking-System/commit/58c72934b3ddc0f9c9984b446e8698992cb6884d) | Implementation | Send the original seat count with an edit and reject conflicting inventory changes. |
| [`439d2fc`](https://github.com/Harshabarik2005/Event-Ticket-Booking-System/commit/439d2fc7e98c7728be11e4fcaf950a4a28511465) | Test | Retry one booking with the same request ID and check that inventory decreases only once. |
| [`95d56a3`](https://github.com/Harshabarik2005/Event-Ticket-Booking-System/commit/95d56a38dabd8b3b122453f2139d8106810d246b) | Implementation | Reuse a request ID in the booking form and enforce uniqueness in PostgreSQL. |
| [`32a0069`](https://github.com/Harshabarik2005/Event-Ticket-Booking-System/commit/32a006963daae055591b106f85077fcc65c8c9ba) | Test | Confirm a ₹100 ticket after an admin raises the price to ₹120 and check that no seats are taken. |
| [`0cc6f94`](https://github.com/Harshabarik2005/Event-Ticket-Booking-System/commit/0cc6f947f2074ee3e3cc0cc577d5811bcbd85fca) | Implementation | Compare the displayed price with the locked event price and require a fresh confirmation if they differ. |
| [`7cef95d`](https://github.com/Harshabarik2005/Event-Ticket-Booking-System/commit/7cef95ddc34146e22ef2bd61f3dae682c09c7fbf) | Test | Sign in twice and verify that signing out revokes only the selected session. |
| [`bb9c193`](https://github.com/Harshabarik2005/Event-Ticket-Booking-System/commit/bb9c193ad8ddef4443c61401a4676bcd10d09db7) | Implementation | Revoke the current token on the server and let the user retry if sign-out fails. |
