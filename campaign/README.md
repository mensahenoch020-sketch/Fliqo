# Fliqo campaign kit

[Gift card market](market.png) and [crypto calculator](crypto.png) are 1080 × 1350 social posts. Their editable source is [flyers.html](flyers.html). Include the Fliqo app URL in the post caption. Buttons inside exported images are decorative.

## Transactional email previews

[Verification](verify-preview.png) · [Welcome](welcome-preview.png) · [Password change](password-preview.png) · [Wallet credit](credit-preview.png)

These examples use fictional values. The backend generates HTML and plain text in `backend/services/verification-email.js`. Wallet credit messages apply to reviewed crypto sales. Delivery is best effort. The flyers are separate and are never automatically sent.

## Resend test setup

Put the key into the backend's private environment as `RESEND_API_KEY`. Use `VERIFICATION_FROM_EMAIL=onboarding@resend.dev` and set `RESEND_TEST_TO` to the email used to open the Resend account. Only this recipient may register by email in test mode. Never redirect other users' codes to the test inbox. For public signup, verify a sending domain, choose a sender on it and remove the test recipient. Coordinate Railway deployment with MongoDB network access before applying variable changes.
