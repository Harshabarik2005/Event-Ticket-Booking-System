# Account access and the empty events dashboard

A first-time visitor can create an account, sign in, and reach their upcoming events dashboard. This slice ends when the dashboard explains that there are no upcoming events.

## Acceptance examples

| ID | Given and when | Then |
| --- | --- | --- |
| R1 | A visitor registers an unused email and valid password | Return 201 and the new user's ID and normalized email. Store a salted password hash in PostgreSQL. |
| R2 | A registration omits a field, supplies an invalid email, or supplies a password outside 8–128 characters | Return 400 with a useful validation message and create no account. |
| R3 | A second registration uses the same email with different capitalization or surrounding spaces | Return 409. The original account and password still work. |
| L1 | The registered user signs in with the same credentials | Return 200 with a bearer token. Email matching ignores case and surrounding spaces. Passwords are matched exactly. |
| L2 | A visitor signs in with an unknown email or a wrong password | Return 401 with the same message in both cases. Issue no token. |
| L3 | A user signs in twice and signs out of the first session | Return 204. The first token now receives 401 on protected requests. The second token still works. |
| L4 | The login limit for an email is reached | Case and surrounding whitespace count toward the same limit. Respond with 429 until the window expires. Other accounts still work within the source limit. |
| R4 | Registration or login requests reach their per-source limit | Respond with 429 and Retry-After before password hashing, including requests for different accounts. |
| D1 | An anonymous visitor requests the events list, or presents an unrecognized or expired token | Return 401. |
| D2 | A signed-in user requests the list with an empty database | Return 200 and an empty JSON array. |
| D3 | The only stored event has already started | The authenticated list is still empty. Upcoming means the start instant is strictly in the future. |
| U1 | A new visitor registers in the browser | Show the sign-in form and acknowledge that the account is ready. |
| U2 | The visitor signs in and the events request succeeds with an empty list | Show the upcoming events dashboard and its empty state. Reloading in the same tab keeps the session. |
| U3 | Registration or sign-in is rejected, or the events request fails | Show an actionable message. A failed events request must never look like a successful empty list. An expired session returns the visitor to sign-in. |

## HTTP contract

- `POST /api/auth/register` accepts `{ "email": "...", "password": "..." }`. Its success response is `{ "user": { "id": "...", "email": "..." } }`.
- `POST /api/auth/login` accepts the same fields. Its success response is `{ "token": "..." }`.
- `POST /api/auth/logout` revokes the current session and returns 204.
- Within one minute, allow 30 registration requests and 120 login requests per IP, and 10 login requests per normalized email. Requests over these limits return 429 with `Retry-After: 60`.
- `GET /api/events` accepts `Authorization: Bearer <token>` and returns upcoming event summaries with `id`, `name`, and ISO 8601 `startsAt` fields, ordered by start time.
- Error responses use `{ "error": "..." }`. Passwords and stored credentials stay out of responses.

## Design decisions for this slice

Registration creates a regular user. The email identifies the account. The database enforces uniqueness, including competing registrations. A session lasts one hour. The server stores a digest of its opaque token, and the browser keeps the token for the tab session. Event administration and booking belong to later slices.

## Test approach

Use JavaScript HTTP integration tests against a real PostgreSQL schema for credential persistence, session checks and event queries. Drive the React forms and dashboard through a browser. Record a failing behavior before implementing it, run earlier examples again after each change, and refactor with the suite green.
