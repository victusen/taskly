## Taskly / Bzade

Taskly (Bzade) is a scheduling web application that allows small business owners and developers to schedule emails, messages, and payloads at precise times in the future.

## Key Features

- **Project & Business Management**: Organize schedules across multiple business profiles and projects.
- **Asymmetric Responsive Layout**: Professional dashboard layout featuring project-level navigation (Projects, Audiences, Team members, Settings, API keys, Billing, Sign out), a 3-column desktop grid for project info, tasks, and tools, and a mobile slide-in sidebar.
- **Email & SMTP Dispatch**: Securely connect Google OAuth Gmail accounts or custom SMTP servers to automate scheduled emails.
- **Flexible Scheduling**: Support for one-time and recurring (daily, weekly, monthly, etc.) email schedules with live status tracking (Active, Paused, New).

## API-key email sending

Each API key can use one Gmail or SMTP mail account already connected to one of the owner's projects. Choose the sender from the API-key list in the dashboard. If no active sender is linked, Bzade sends the submitted template to the API-key owner's account email. Any `to` value is ignored for delivery, and the subject is used as provided or generated if omitted.

Send a direct email with:

```http
POST https://api.bzade.app/v1/emails/send
Authorization: Bearer bz_secret_YOUR_SECRET
Content-Type: application/json
```

```json
{
  "from": "Acme Support",
  "to": "person@example.com",
  "subject": "Welcome to Acme",
  "html": "<html><body><h1>Welcome!</h1><p>Your account is ready.</p></body></html>",
  "text": "Welcome! Your account is ready."
}
```

Provide at least one of `html` or `text`. With a linked sender, `to` must be one pure email address as a string and `subject` is required. The optional `from` field is only a business display name, such as `Acme Support`; do not include an email address or a complete From header. Bzade combines that name with the email address from the connected mailbox. It rejects email addresses, HTML tags, control characters, empty names, and names longer than 100 characters. Without a linked sender, `to` is optional and is never used as the delivery recipient; Bzade sends to the API-key owner's account email and ignores `from`, using Bzade's configured sender identity. Arrays, other unsupported fields, invalid addresses, and subject header-control characters are rejected. Combined `html` and `text` content is limited to 512 KiB per request. HTML is sanitized and plain-text control bytes are removed before it is stored or sent. The key's configured send delay applies to both routes.

Each account has a lifetime allowance of 3,001 provider-accepted recipients shared across all its API keys. Each API request sends to one recipient (or to the owner when no sender is linked). Requests reserve quota while queued; quota is consumed only for recipients accepted by the provider, and unused reservations are released on completion or failure. An exhausted allowance returns `429 API_RECIPIENT_LIMIT_REACHED`.

Accepted requests return `202 Accepted` with a `delivery_id` and `scheduled_for` timestamp. Check processing with `GET https://api.bzade.app/v1/emails/{delivery_id}` using the same Bearer secret. Statuses are `pending`, `processing`, `sent`, `partial`, and `failed`. A sent count means the provider accepted those recipients; it does not confirm inbox delivery. The Recipients sent total in the dashboard counts provider-accepted recipients across that API key's sends.

API-key delivery jobs are processed by the scheduler worker, so ensure the Render worker runs with `ENABLE_SCHEDULER=true`. Apply `backend/sql/api-key-email-delivery.sql` after `backend/sql/api-key-send-delay.sql` in Supabase. The original `backend/sql/api-keys.sql` is only needed if the API-key tables do not exist yet. The API server's JSON body limit is 2 MiB.

## Architecture

- **Frontend**: Vanilla JavaScript modules, responsive CSS design, UI toast notifications, and Supabase client authentication.
- **Backend**: Node.js & Express API with security middleware (Helmet, CORS, Rate Limiting), Supabase Auth middleware, and cron/scheduler integration.

## Project insights and spreadsheet access

- Project-card insight slides are presentation placeholders only. Live schedule counts, delivery activity, and performance analytics are not connected yet.
- Google OAuth scopes authorize access to Google APIs; they do not restrict access to a user's selected spreadsheet rows, columns, or tabs. Those selections must be validated and enforced by the backend whenever spreadsheet data is read or a schedule is delivered.
- Google Sheets is a separate project-level OAuth connection, stored encrypted in the existing `schedule_databases` table. It does not use or replace the project's Gmail sender connection. Spreadsheet schedules retain the selected Sheets connection ID, spreadsheet, worksheet, recipient-email column, and template-variable mappings in their schedule config.
- Configure `GOOGLE_PICKER_API_KEY` and `GOOGLE_CLOUD_PROJECT_NUMBER` on the backend to enable Google Picker. Restrict the API key to the deployed frontend origin and the Google Picker API; the cloud project number is the numeric project ID shown in Google Cloud. Keep the existing Google OAuth callback URI registered for the backend. The frontend receives only a short-lived access token for Picker; refresh tokens remain encrypted server-side.
- Google Sheets OAuth requests `drive.file`, which lets the user explicitly select a spreadsheet through Google Picker and limits Taskly to that file. The Sheets API reads the selected file using that per-file grant; no Gmail send access is requested. Account selection is independent, so a user may authorize any Google account. Disconnecting locally clears the encrypted credentials and pauses active schedules that use that connection; it does not revoke the shared OAuth grant or affect Gmail. Previously-created spreadsheet schedules without a Sheets connection are paused with a reconnect-and-edit requirement when next checked by the scheduler.

## Email image storage (Cloudflare R2)

- Create an R2 bucket and a scoped S3 API token with object-write access limited to that bucket. Configure a public custom domain for reading the uploaded images; templates store those permanent HTTPS URLs.
- Set these variables on the backend (for example, in Render), never in frontend configuration: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, and `R2_PUBLIC_BASE_URL` (the HTTPS public domain, optionally with a path prefix).
- Configure the bucket's CORS policy to allow `PUT` requests with the `Content-Type` header from `https://bzade.app` and your development frontend origin. Direct browser uploads fail until this CORS rule and the public read domain are active.
- The authenticated backend parses the template HTML, creates user-scoped object keys, and returns short-lived (150-second) signed upload URLs. Image bytes travel directly from the browser to R2; the backend receives HTML and upload metadata, never file bytes. Rewritten URLs are stored with the existing scheduled-email body; no separate template table or template ID is introduced.
