# CAIP admin authentication

The `/admin` panel uses Firebase Authentication with Google sign-in. Access is
granted only when the signed Firebase ID token contains the server-managed
custom claim:

```json
{ "admin": true }
```

The UI checks this claim before loading the dashboard, Firestore Security Rules
enforce it for administrator reads and writes, and every protected Vercel API
verifies the signed token again with the Firebase Admin SDK.

## One-time Firebase setup

1. In the `caipanalytics-e12a3` Firebase project, open **Authentication** and
   enable the **Google** sign-in provider.
2. In Authentication settings, confirm these authorised domains are present:
   `caip.app`, `www.caip.app` if used, and `localhost` for local development.
3. Have the intended administrator attempt Google sign-in once at `/admin`.
   Their first attempt will be denied, but it creates their Firebase Auth user.
4. From this repository, grant the claim:

   ```powershell
   npm run admin:access -- grant administrator@example.com
   ```

   The script uses `FIREBASE_SERVICE_ACCOUNT` when set, otherwise the
   gitignored `*-firebase-adminsdk-*.json` file in the project root.
5. The administrator signs in again. Granting or revoking a claim also revokes
   existing refresh tokens so the new access state is picked up promptly.

## Manage administrators

```powershell
npm run admin:access -- status administrator@example.com
npm run admin:access -- grant administrator@example.com
npm run admin:access -- revoke administrator@example.com
```

Use individual accounts rather than a shared mailbox. Administrators should
enable two-step verification on their Google account.

## Deploy Firestore rules

The repository is linked to `caipanalytics-e12a3` through `.firebaserc`:

```powershell
firebase deploy --only firestore:rules
```

Deploy the rules together with the authenticated admin UI. Until these rules
are deployed, the older production policy may still permit direct browser
writes even though the `/admin` screen requires sign-in.

## Vercel configuration

The protected APIs require the existing `FIREBASE_SERVICE_ACCOUNT` environment
variable. No new browser environment variables are required beyond the
existing `VITE_FIREBASE_*` configuration.

After the Firebase flow is confirmed in production, remove the retired
`ADMIN_PASSWORD` and `ADMIN_TOKEN_SECRET` variables from Vercel.

## Security model

- Administrators stay signed in on their browser until they choose **Sign out**.
  Firebase manages that session (local persistence). Sign out on a shared computer.
- The `admin` claim is checked again each time `/admin` opens. An account without
  it is signed out; a dropped connection shows an error and keeps the sign-in.
- Vercel endpoints verify tokens with revocation checks and require
  `admin === true`.
- Unpublished news, analytics histories, testimonials, practice usage, and game
  play analytics are readable only by administrators.
- Public event/testimonial/game writes remain append-only and are validated for
  exact fields, types, and length limits.
- Cached CAIP analyses remain publicly readable by deterministic document ID so
  the public product continues to work. Collection listing and deletion require
  administrator access.
