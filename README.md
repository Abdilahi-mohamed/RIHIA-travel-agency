# RIHLA Travel Agency

RIHLA Travel Agency is a shared travel registration workspace for the Hargeisa and Jidda teams. Both dashboards use the same Express API and MongoDB collections.

## Setup

1. Set `MONGODB_URI` in `backend/.env` to your MongoDB connection string. For a local MongoDB server, use `mongodb://127.0.0.1:27017/safa-travel-agency` and make sure the MongoDB service is running. On Windows, start it from an elevated PowerShell with `Start-Service MongoDB`.
2. Set `JWT_SECRET` and separate Hargeisa/Jidda manager credentials in `backend/.env`. Configure `SUPERADMIN_PASSWORD` and (optionally) `SUPERADMIN_EMAIL` for the additional admin dashboard account; its username defaults to `rihlasuperadmin`.
3. Run `npm install --prefix frontend` and `npm install --prefix backend`.
4. Run `npm run dev:full` from the project root for the Vite frontend and Express API together.

Use `backend/.env.example` and `frontend/.env.example` as templates. Never commit real `.env` files or MongoDB credentials.

The frontend is available at `http://localhost:5173` and the API at `http://localhost:5000`.

On first startup, the backend seeds the configured Hargeisa and Jidda manager accounts if their usernames do not already exist. When `SUPERADMIN_PASSWORD` is configured, it creates the `rihlasuperadmin` account if it does not already exist, with the Hargeisa dashboard's shared records and management tools. The admin role is separate from the Hargeisa manager account, and the Hargeisa and Jidda dashboards remain unchanged. Passwords are stored as bcrypt hashes and never returned by the API. In production, set `SUPERADMIN_PASSWORD` as a secret environment variable.

To create or reset the Hargeisa manager in the MongoDB database configured by `backend/.env`, set `HARGEISA_USERNAME` and `HARGEISA_PASSWORD`, then run `npm --prefix backend run create:hargeisa-manager`. If the account exists by username or configured Hargeisa email, the script updates that Hargeisa account; it refuses to overwrite an account from another branch.

The API starts even when MongoDB is temporarily unavailable and retries the database connection every five seconds. Database-dependent API requests return `503` until MongoDB is available. Only the superadmin dashboard can access user management and create Hargeisa or Jidda accounts; the Hargeisa dashboard does not show the Users navigation item. The API also enforces this role restriction for user creation, listing, updates, deletion, and restoring deleted user accounts. New users sign in through the existing login form with their own username.

## Available API routes

Each of `/api/cumrah`, `/api/hajj`, and `/api/visitors` supports `GET`, `POST`, `GET /:id`, `PUT /:id`, and `DELETE /:id`. Registration requests may include an optional multipart `passportScan` file (PDF, JPG/JPEG, or PNG, up to 5 MB). Passport files are stored outside the public uploads directory and can only be downloaded or viewed inline through the authenticated `GET /api/:type/:id/passport-scan` route (`?view=true` for inline viewing).

`GET /api/flights` returns separate groups per registration type and matching Go Date/Back Date, sorted by Go Date descending, including each group’s passenger count and passenger records. The manager profile image uses `PUT /api/manager/profile` with a multipart `profile` file field.

`npm run build` type-checks and builds the frontend. `npm --prefix backend run check` validates backend syntax.

## Online deployment

1. Rotate the exposed MongoDB Atlas database password and create a replacement database user.
2. Push this repository to GitHub and create a Render Blueprint using `render.yaml`. The single web service builds and serves both frontend and API.
3. Configure `MONGODB_URI` and strong Hargeisa/Jidda manager passwords in the Render environment; both manager passwords are required for production startup. Set `SUPERADMIN_PASSWORD` (and optionally `SUPERADMIN_EMAIL`) only if you want to seed the superadmin account. Render generates `JWT_SECRET`.
4. Allow the hosting provider's network IPs in MongoDB Atlas. If the provider uses dynamic outbound IPs, configure Atlas Network Access accordingly and use a strong database user password.
5. Deploy. The persistent disk stores uploaded profile images and private passport scans across service restarts.

For a Vercel frontend and Render API, `frontend/.env.production` sets `VITE_API_URL` to the Render service URL followed by `/api`; if `VITE_API_URL` is set in Vercel, make sure it has the same value and redeploy the frontend. The Render API allows `https://rihlatravel.me`, `https://www.rihlatravel.me`, and the configured Vercel production origin. Add any replacement frontend origin to `CORS_ORIGINS` in `render.yaml` and the Render service settings, without a trailing slash, then redeploy the API. If the frontend and API are deployed together on Render, no separate `VITE_API_URL` is needed.
# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
