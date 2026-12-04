# Fliqo

Fliqo is a Nigerian gift-card trading app. Customers verify their phone, submit US gift cards for review, and see approved credits in their Fliqo wallet.

## Local setup

Use Node.js 24 and a MongoDB replica set or MongoDB Atlas. Phone verification and trade approval use MongoDB transactions.

```sh
cd backend
npm ci
cp .env.example .env
npm start
```

Set `MONGODB_URI` and a long, randomly generated `JWT_SECRET` in `backend/.env`. Open http://localhost:5000. In local development the OTP is printed in the server console. In production, configure Twilio to deliver OTPs.

## Railway

Connect the service to this GitHub repository and use the **repository root** as the Railway source root. The root Dockerfile installs the API dependencies and packages the frontend with the API. If the service uses an explicit Railway config path, set it to `/railway.json`. Clear any old start-command override that targets a different directory. The app listens on Railway's `PORT`, and `/health` returns HTTP 200 once MongoDB is connected.

Set the following in the service's Railway Variables tab.

| Variable | Value |
| --- | --- |
| `MONGODB_URI` | Connection URI for a MongoDB replica set or Atlas database reachable from the service |
| `JWT_SECRET` | Long, randomly generated JWT secret |
| `TWILIO_ACCOUNT_SID` | Twilio account SID |
| `TWILIO_AUTH_TOKEN` | Twilio auth token |
| `TWILIO_PHONE_NUMBER` | Twilio sender configured to reach your users |

If you use a separate frontend origin, set `FRONTEND_URL` to that origin. The bundled frontend uses the same origin by default.

## Manage rates and trades

1. Create and verify your operator account. Set that verified user's `role` to `admin` in MongoDB, then sign in.
2. Use the admin bearer token to call `POST /api/rates/seed`. This inserts missing default rates and preserves existing rows. Review the defaults before accepting cards.
3. Review evidence using `GET /api/admin/trades?status=pending`. Approve with `PUT /api/admin/trades/:id/approve`, or reject with `PUT /api/admin/trades/:id/reject` and a JSON body containing `reason`. Use the MongoDB `_id` for these admin calls. Approval records a wallet credit in the same transaction as the status update.

## Launch status

Bank withdrawals are disabled. Live payouts still need Flutterwave transfer reconciliation, authenticated callback handling, and end-to-end testing against the provider's test environment. Trade review is manual through the admin API.
