# TODO / Removed from the original KickHub dashboard

The DosaClick client keeps the authentication shell, responsive layout, shared modals/toasts, access helpers, formatting/CSV utilities, and the 19 frontend tests. The following source-specific modules were removed when creating this standalone dashboard:

- Football-specific routes and navigation entries: arena profile, fields, add-field, manual slots, bookings, calendar, KYC pages, pending arenas, pending fields, arena reports, wallet, and withdraw.
- Football-specific components and helpers: `QuickAddBookings`, `KycModal`, `ArenaRejectionModal`, booking time/grouping helpers, booking user resolver, `ReceiptModal`, `LocationPicker`, `FirstLoginGuard`/`TermsGuard`, and related modals.
- Hardcoded third-party API and socket URLs and branding; configuration now comes from `VITE_API_URL`, `VITE_SOCKET_URL`, and `VITE_USE_MOCK`.
- Old football-oriented management pages were replaced with neutral placeholder pages using the same routes/shell.

## Next steps

- Re-enable login/role guards in `ProtectedRoute` and `AuthContext` when the auth backend is ready.
- Define DosaClick's domain routes, data models, and API contracts.
- Re-enable any management workflows needed against a real backend.
- Replace placeholder dashboard/report cards with real metrics once the backend exists.
