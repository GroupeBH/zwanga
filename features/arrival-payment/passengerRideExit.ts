// The payment sheet is global. A focused passenger map must release its native
// views and location subscription before the router replaces its screen.
let activeExit: { bookingId: string; goHome: () => void } | undefined;

export function registerPassengerRideExit(bookingId: string, goHome: () => void) {
  const entry = { bookingId, goHome };
  activeExit = entry;
  return () => {
    if (activeExit === entry) activeExit = undefined;
  };
}

export function finishPassengerRide(bookingId: string, fallback: () => void) {
  if (!activeExit) fallback();
  // An older receipt must not close another ride's navigation.
  else if (activeExit.bookingId === bookingId) activeExit.goHome();
}
