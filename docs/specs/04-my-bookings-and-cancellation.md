# My Bookings and cancellation

A signed-in buyer can see their booking history and cancel a confirmed booking before its event starts.

## Acceptance examples

| ID | Given and when | Then |
| --- | --- | --- |
| H1 | Two accounts have bookings and one opens My Bookings | Return only that account's bookings, newest first. Include the event name and current start time, booking time, quantity, original total, status, and cancellation eligibility. |
| H2 | The signed-in account has no bookings | Return an empty array. An unauthenticated history request returns 401. |
| C1 | A buyer cancels their confirmed booking for two tickets before the event starts | Return 200. Keep the booking in history as cancelled and return exactly two seats to the event. |
| C2 | A regular user or an admin tries to cancel another account's booking | Return 404. The same response applies to unknown or malformed IDs. An unauthenticated request returns 401. The original booking and its seats are preserved. |
| C3 | The event has started, including while a cancellation waits on the event lock | Return 409. Keep the booking confirmed and preserve inventory. |
| C4 | The owner cancels a booking twice or sends two requests at the same time | Exactly one cancellation succeeds. Each subsequent request returns 409 and the seats are restored once. |
| C5 | Restoring the seats fails after the status update | Roll back the cancellation and preserve inventory. The owner can retry. |
| U1 | A buyer opens the My Bookings page | Show their booking history or an empty state. Show a Cancel button only on eligible confirmed bookings. |
| U2 | A buyer confirms cancellation in the browser | Show the cancelled status and keep the booking visible. The Events page shows the restored availability when the buyer returns to it. |
| U3 | A cancellation conflicts with a change made in another tab or the event reaches its start time | Explain an API conflict and refresh the history. Hide the Cancel action when its deadline passes on the open page. |

## HTTP contract

- `GET /api/bookings/me` returns an array. Each entry contains `id`, `eventId`, `eventName`, `startsAt`, `bookedAt`, `tickets`, `totalPrice`, `status`, and `canCancel`. The total remains a two-decimal INR string from the original booking.
- `POST /api/bookings/:id/cancel` requires an active session and returns `{ "id": "...", "status": "cancelled" }` on success. Both endpoints use the caller's account from the session.
- Errors use `{ "error": "..." }`. Attempts to access another buyer's booking use the same 404 response as an unknown booking.

## Consistency

Cancellation takes the same event row lock as ticket reservation. After acquiring it, the server checks the database clock and changes the booking from confirmed to cancelled. That transition and the seat restoration commit together. Cancelled bookings retain their original quantity and price as part of the owner's history.
