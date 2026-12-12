# Ticket booking

A signed-in user can reserve tickets for an upcoming event and receive a confirmation. Available seats and the booking record form one database transaction.

## Acceptance examples

| ID | Given and when | Then |
| --- | --- | --- |
| T1 | An event has three seats at ₹295.75 and a signed-in buyer requests two | Return 201. The event has one seat left. Save one confirmed booking for the buyer and event with two tickets, a total of ₹591.50, and the booking time. |
| T2 | The ticket count is missing, zero, negative, fractional, a string, or outside the supported integer range | Return 400. Inventory and bookings stay as they were. |
| T3 | The event is sold out or the request exceeds the remaining seats | Return 409 with an availability message. Inventory and bookings stay as they were. A request for exactly the available count succeeds. |
| T4 | The event has started, or its inventory or price is missing from an older catalog entry | Return 409 with the reason. A missing event or malformed ID returns 404. An unauthenticated request returns 401. |
| T5 | Two different signed-in buyers compete for the last seat | Exactly one receives 201 and one receives 409. The event has zero seats left and one confirmed booking owned by the successful buyer. |
| T6 | Saving the booking fails after the seat update | Roll back the seat update. No confirmation or partial booking is saved. |
| T7 | An admin later reprices an event or tries to delete it or change its inventory | The confirmed booking keeps its original price. Once a booking exists, reject event deletion and changes to available seats through the general editor with 409. Other event details can still be edited. |
| T8 | One buyer sends the same booking request ID more than once for the same event, including overlapping requests | Create one booking and deduct its tickets once. Return 201 for the successful request and 409 for each repeat. Direct the buyer to My Bookings. |
| T9 | A buyer sees a ticket at ₹100, an admin changes it to ₹120, and the buyer confirms the old price | Return 409 with a price-change message. Preserve seats and create no booking. The buyer can review ₹120 and confirm again. |
| U1 | A buyer chooses a valid quantity from an event card and confirms | Show the confirmation and total, then refresh the displayed availability. Disable the Book button once the event starts or sells out. |
| U2 | The last seat sells after another buyer opens the booking form | Show that the reservation failed and refresh the card so it shows the current availability. |

## HTTP contract

- `POST /api/events/:id/book` requires a bearer token and a JSON body such as `{ "tickets": 2 }`. Quantity is a JSON integer from 1 to 2,147,483,647.
- The browser sends two optional fields. `requestId` is a UUID reused on retries of the same form. A previously successful ID for that buyer and event returns 409. `expectedTicketPrice` is the numeric INR unit price displayed to the buyer. A different price on the locked event returns 409 before seats are reserved. Invalid values return 400.
- A successful 201 response returns `id`, `userId`, `eventId`, `tickets`, `totalPrice`, `bookedAt`, `status`, and the remaining `seatsAvailable`. The buyer comes from the active session. The price uses a decimal string with two places in INR so even large totals retain every paise.
- Errors use `{ "error": "..." }`.

## Decisions for this slice

- The price comes from the locked event row. The booking stores its unit price in paise and the database derives the total using integer arithmetic.
- PostgreSQL locks the event row before checking the start time and available seats. The same transaction decrements inventory and writes the booking. The start time is checked against the database clock at the reservation step.
- The event editor can set inventory before the first booking. Once there is a booking, the separate inventory operation belongs to the seat-management milestone. Booking history and cancellation belong to the next milestone.
