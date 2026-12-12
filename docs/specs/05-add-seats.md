# Admin seat additions

An administrator can add seats to an upcoming event. If the event is sold out, adding seats makes it bookable again.

## Acceptance examples

| ID | Given and when | Then |
| --- | --- | --- |
| S1 | An admin adds two seats to an upcoming sold-out event | Return 200 with two seats available. Keep the existing bookings and price. A signed-in buyer can reserve the new seats. |
| S2 | The seat count is missing, zero, negative, fractional, a string, or above the integer limit | Return 400. The available count stays the same. |
| S3 | An anonymous or regular signed-in user tries to add seats | Return 401 or 403 respectively. For an admin, an invalid or unknown event ID returns 404. |
| S4 | The event has reached its start time or has no configured seat count or ticket price | Return 409 with the reason. A request that waits for the event lock uses the database clock after acquiring it. |
| S5 | Available seats plus confirmed tickets plus the requested addition would exceed 2,147,483,647 | Return 409 and preserve inventory. The exact limit is allowed. Cancelled tickets no longer count as confirmed reservations. |
| S6 | Two admins add seats to the same event at the same time | Apply both valid increments if they fit. When only one fits, return one 200 and one 409 with a final count at the limit. |
| S7 | An admin submits the same request ID twice for one event, either concurrently or after losing the response | Apply the increment once. Return 200 for the successful addition and 409 for the duplicate. A new request ID allows a separate addition. |
| U1 | On the dashboard, an admin adds seats to a sold-out event | Refresh the card and enable Book. Regular users can book the seats through the updated catalog. |

## HTTP contract

- `POST /api/events/:id/add-seats` accepts a bearer token for an admin and a JSON body such as `{ "seats": 2 }`.
- `seats` is a JSON integer from 1 to 2,147,483,647. It is an increment to the current availability.
- The optional `requestId` must be a UUID. The browser generates it once per open form. Retrying a successful request with the same ID, admin and event returns 409. Opening a new form starts a fresh addition.
- A successful response is `200` with `{ "id": "...", "seatsAvailable": 2 }`. Errors use `{ "error": "..." }`.

## Inventory

The operation uses the same PostgreSQL event row lock as booking and cancellation. The capacity check includes confirmed reservations so those seats can still be restored if their owners cancel. Admins use the dedicated Add seats action on an upcoming event card.

The request ID and the increment commit together. A rejected addition leaves the ID available for a corrected quantity.
