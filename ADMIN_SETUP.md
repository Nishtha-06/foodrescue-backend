# FoodRescue administrator setup

## Provision the first administrator

Public signup accepts only `USER` and `PROVIDER`. Create the first administrator from the backend using environment variables; never add an administrator password to source control.

Set these variables in the backend environment:

```text
ADMIN_NAME=
ADMIN_EMAIL=
ADMIN_PASSWORD=
ADMIN_PHONE=
ADMIN_LOCATION=
```

`ADMIN_PASSWORD` must contain at least 12 characters. After MongoDB is configured and the backend dependencies are installed, run this from `backend`:

```powershell
npm run seed:admin
```

The script hashes the password, creates an active `ADMIN` account, and prints no credentials. It is idempotent for the same existing Admin email and refuses to create a second administrator or promote an existing non-admin account. Admin setup values should be kept in the developer's local environment, not committed.

Sign in through the existing `/login` page. Successful Admin login navigates to `/admin`.

## Administrator API

Every `/api/admin` endpoint requires a valid bearer token and a database account with role `ADMIN`. The backend reloads the account on every authenticated request, so a blocked account is denied even when it still has an unexpired JWT.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/admin/dashboard` | Live summary, recent reservations/listings, monthly and category data |
| `GET` | `/api/admin/users` | Paginated Customer search and status filtering |
| `GET` | `/api/admin/users/:id` | Customer or Provider account details |
| `PATCH` | `/api/admin/users/:id/status` | Block/reactivate a Customer or Provider |
| `GET` | `/api/admin/providers` | Paginated Provider list and activity counts |
| `GET` | `/api/admin/providers/:id` | Provider details, listings, and recent reservations |
| `GET` | `/api/admin/listings` | Paginated listing search and filters |
| `GET` | `/api/admin/listings/:id` | Listing details and reservation totals |
| `PATCH` | `/api/admin/listings/:id/moderation` | Reversibly hide or reactivate a listing |
| `GET` | `/api/admin/reservations` | Paginated reservation search, filters, and status history |
| `GET` | `/api/admin/reservations/:id` | Reservation details |
| `GET` | `/api/admin/analytics/{overview,monthly,categories,providers}` | Database-backed analytics |
| `GET`, `PATCH` | `/api/admin/profile` | Read/update the signed-in Admin's profile |
| `PATCH` | `/api/admin/profile/password` | Verify current password and change it |

Account blocking is enforced at login and by authenticated API middleware. Admins cannot block their own account or change another administrator through the account-management endpoint.

Listing moderation sets a separate `adminDeactivated` flag. Deactivated listings are omitted from public discovery/detail and cannot receive new reservations. It does not delete listings, modify reservation records, or prevent the Provider from completing already-created reservations through manual pickup-code verification.

Admin reservation views intentionally omit pickup codes. The Provider-only `/api/reservations/verify` workflow remains the sole collection-verification path.

Reservation records do not currently store a price snapshot. Admin amount summaries therefore use the listing's current `rescuePrice` and are labeled as estimates; they are not historical revenue.

## Validation

From `backend`, run:

```powershell
node --test
```

From `foodrescue`, run:

```powershell
npm run build
```
