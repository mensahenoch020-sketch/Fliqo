# Fliqo

Fliqo is a Nigerian gift-card trading app. Customers verify their phone, submit supported gift cards for review, and see approved credits in their Fliqo wallet.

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
2. Sign out and back in to see **Admin console** below the wallet and profile. Publish prices per card, country, and format. Rates are expressed in naira per unit of the card currency. Zero disables that format. Existing base rates are used for US cards only.
3. Review submissions in **Pending trades**. Approval creates a wallet credit and status update in the same transaction. Rejection requires an explanation. The equivalent API endpoints remain available for operators.

Customers can browse the catalog and filter by country or category before rates go live. A supported region is available for selling when an operator publishes a positive rate.

## Launch status

Bank withdrawals are disabled. Live payouts still need Flutterwave transfer reconciliation, authenticated callback handling, and end-to-end testing against the provider's test environment. Customers can save Nigerian bank accounts in their wallet. Bank details are entered by the customer and have yet to be verified with a payout provider.

## Customer services

Support requests and replies stay in the app. Operators see unanswered requests in the Admin console. The account workspace also shows trade updates, referral rewards, and identity status. Fliqo does not collect new NIN, BVN or ID evidence until a verification provider is configured. Saved bank accounts are withdrawal destinations. Incoming transfer account numbers require a virtual account provider.

The public calculator uses only rates published by Fliqo operators. Cardtonic offers a public comparison calculator and lists a merchant API waitlist. Its consumer quotes are not imported into Fliqo.

The Amazon, Google Play, Steam and Xbox tiles use product photography from [EDEKA Dittrich's gift card display](https://edeka-dittrich.de/fileadmin/bilder/guthabenkarten-2021.jpg). Other cards use category artwork.
The Apple and PlayStation tiles use product photography from [Aral’s gift card display](https://www.aral.de/content/dam/aral/business-sites/de/global/retail/images/Geschenkkarten/160804_01_Geschenkkarten_Gaming_Internet_Bezahlen.jpg).

The expanded catalog offers country-specific choices across eight countries plus Eurozone card types. Cardtonic and Prestmit's public calculators informed the Steam and Paysafecard market priorities. The catalog adds no automatic prices or payout promises for those regions.

The public gallery and app use [MCS product photos](https://www.mcs.eu/sortiment/sortimentsuebersicht/e-loading) for Amazon, Apple, Google Play, Netflix, Nintendo eShop, PlayStation, Roblox, Steam and Xbox, and [Aral's gift card display](https://www.aral.de/de/global/retail/images/Geschenkkarten/160804_01_Geschenkkarten_Gaming_Internet_Bezahlen.jpg) for Spotify. Printed amounts in the photos are product illustrations.

For a provider feed, [register in the Prestmit sandbox](https://sandbox.prestmit.io), request API activation using the contact in [Prestmit's authentication guide](https://documentation.prestmit.io/docs/getting-started-api-keys-authentication), and retrieve the test key and secret in **Developers**. The [sell rate endpoint](https://documentation.prestmit.io/docs/about-sell-gift-card-rates) returns provider-specific variants, minimum amounts and rates. An integration must map those variants and honor their minimum amounts before any provider quote is offered to a customer. Store keys server-side only.
