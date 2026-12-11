export const MAX_SEATS = 2147483647;

export function isSeatCount(value, minimum = 0) {
  return Number.isInteger(value) && value >= minimum && value <= MAX_SEATS;
}
