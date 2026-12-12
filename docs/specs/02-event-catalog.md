# Event management and browsing

An administrator can publish, edit, and delete events. Signed-in users can browse upcoming events and narrow the list with filters.

## Acceptance examples

| ID | Given and when | Then |
| --- | --- | --- |
| A1 | A visitor registers with an admin role in the request | They still receive a regular account. The signed-in account endpoint reports the role stored in PostgreSQL. A trusted operator can invite an existing account. Promotion requires a signed-in account and the single-use code delivered to its registered mailbox. |
| A2 | An invited account redeems the code | Only the matching account can redeem a live code. One simultaneous submission succeeds. Expired, replaced, or previously used codes return 403. Revoke the account's other sessions on promotion. |
| E1 | An admin publishes an event with valid details | Return 201 and the saved event, including its ID. Signed-in users can see it in the upcoming list if its start is in the future. |
| E2 | An admin sends incomplete details, an invalid timestamp, a negative or over-precise price, or a non-integer seat count | Return 400 with a field-specific message and preserve stored events. |
| E3 | An admin publishes an event with a code already in use, including a case or whitespace variation | Return 409 with a clear message. Two concurrent requests for an unused code yield one success and one conflict. |
| E4 | An admin edits an existing event | Return 200 with the changed details and the same ID. Keeping the event's own code succeeds. An invalid update or another event's code leaves the original details intact. |
| E4a | An admin opens an event at 10 seats, another admin adds 5, and the first saves a venue change from the old form | Return 409. Keep 15 available seats and the original venue. |
| E5 | An admin deletes an event | Return 204. The event disappears from browse and search. A missing event ID returns 404 for edit and delete. |
| E6 | An anonymous user or a signed-in regular user attempts an event mutation | Return 401 for the anonymous user and 403 for the regular user. Preserve the event data. |
| E7 | Two editors open the same event and one saves a new price | The older edit returns 409. The newer price and other stored details survive. |
| B1 | A signed-in user browses upcoming events | Return only events starting after the current time, ordered by start time. Include code, venue, category, ticket price, and available seats in each event. |
| B2 | A signed-in user searches by name, venue, category, date range, or price range | Match name and venue by case-insensitive substring and category by case-insensitive equality. Combine supplied filters with AND and apply the upcoming-only rule. |
| B3 | A signed-in user supplies a malformed or reversed date or price range | Return 400 with a message. Dates are UTC calendar dates with inclusive endpoints. Price endpoints are inclusive. Each endpoint can be omitted independently. |
| U1 | A signed-in user browses, applies a filter, or clears the filters | Show the matching details. Distinguish an empty catalog, no matches, and a failed request. Clearing filters restores the upcoming list. |
| U2 | An admin opens the dashboard and publishes, edits, or deletes an event | Show admin controls, report the result, and refresh the list. Ask for confirmation before deleting. Invalid or duplicate details keep the form open with the error. Regular users see browse and filter controls. |
| U3 | Account permissions fail to load while the catalog is available | Keep browsing available, explain the failure, and let the user retry permissions. An expired session returns the user to sign-in. |

## HTTP contract

- `GET /api/auth/me` returns `{ "user": { "id": "...", "email": "...", "role": "user" } }` for an active session. The role values are `user` and `admin`.
- `POST /api/auth/admin-invite` accepts `{ "code": "..." }` with a bearer token. Success returns 204. Missing or expired sessions receive 401.
- `POST /api/events` and `PUT /api/events/:id` accept `code`, `name`, `venue`, `category`, `startsAt`, `ticketPrice`, and `seatsAvailable`. Each successful response includes those fields, `id` and `revision`.
- Include the catalog's `revision` in each PUT. A successful edit increments it. Missing or stale revisions return 409. Booking, cancellation and seat additions leave this revision intact.
- A PUT that changes availability must also send the original `expectedSeatsAvailable`. A mismatch or any booking history returns 409.
- `DELETE /api/events/:id` returns an empty response on success.
- `GET /api/events` and `GET /api/events/search` return arrays of event objects. The search query accepts `name`, `venue`, `category`, `fromDate`, `toDate`, `minPrice`, and `maxPrice`. Both reads require an active session.
- Errors use `{ "error": "..." }`.

## Decisions for this slice

- Event codes have 1–48 ASCII letters, numbers, hyphens, or underscores and are stored in uppercase. Names and venues are required and capped at 120 characters. Categories are required and capped at 50. Surrounding whitespace is trimmed.
- Event start instants must include a timezone. The API returns them in UTC. The editor accepts the operator's local date and time. Its browse date filters use UTC calendar days.
- Ticket prices are in INR, with up to two decimal places, from zero to 9,999,999.99. PostgreSQL stores the price in paise. Available seats are whole numbers from zero to 2,147,483,647. Zero permits sold-out events.
- Admin edit and delete controls appear on upcoming event cards. The API can edit or delete a stored event by ID. Booking records and their deletion constraints arrive in the booking milestone.
- Registration never grants admin access. The operator runs `npm run admin:promote -- <email>` and delivers the resulting invitation to that mailbox. The recipient signs in at `/#admin-invite` to redeem the code within 15 minutes.
