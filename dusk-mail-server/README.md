# Dusk mail server (Google Apps Script)

Verification codes for Dusk Browser are sent by `duskbrowser@gmail.com`. This folder holds a small mail server that runs on **Google's servers** under the `duskbrowser@gmail.com` account. The Gmail app password stays in Google's account. No user PC needs the password, and the owner's PC does not need to be on.

## What it does

- `POST { action: "send", email }`: makes a 6-digit code, stores only a hash with a 10-minute expiry, and sends the Dusk code email from `duskbrowser@gmail.com`.
- `POST { action: "verify", email, code }`: checks the code once. 5 wrong tries cancel it.
- Rate limit: 5 codes per email per hour. Tool: `LockService` stops two requests from using the same code at the same time.
- Sender name: "Dusk Browser". The code email is dark, modern, with the Dusk logo and 6 large digit boxes.

## Files

- `template.js`: the code email HTML and text (edit this to change the design).
- `gas-core.js`: the server logic (`doPost`, code store, rate limit).
- `build-gas.mjs`: joins `template.js`, `gas-core.js` and `logo.png` into `Code.gs`.
- `Code.gs`: the single file to paste into Apps Script (generated; do not edit by hand).
- `logo.png`: the Dusk mark used as the email logo and as the Gmail account photo.

## Deploy (one time, about 3 minutes)

1. Open <https://script.google.com> and sign in as `duskbrowser@gmail.com`.
2. Click **New project**. Delete the sample code. Paste all of `Code.gs` into the editor. Save.
3. Click **Deploy -> New deployment**. Pick **Web app**.
   - Description: `Dusk mail server`
   - Execute as: **Me (duskbrowser@gmail.com)**
   - Who has access: **Anyone**
4. Click **Deploy**. Allow access when Google asks (`Send email on your behalf`).
5. Copy the **Web app URL** (it starts with `https://script.google.com/macros/s/` and ends with `/exec`).
6. Put that URL into Dusk as the mail server URL, rebuild, and install (see below).
7. To test: open the URL in a browser. It must show `{"ok":true,"service":"dusk-mail",...}`.

## Set the sender photo (Gmail account picture)

Gmail shows the sender photo from the Google Account profile picture of `duskbrowser@gmail.com`. Upload `logo.png`:

1. Open <https://myaccount.google.com/personal-info> as `duskbrowser@gmail.com`.
2. Click **Profile picture** (or **Photo**) and upload `logo.png`.
3. This photo now shows next to every Dusk code email. It also helps Gmail trust the mail.

## Connect the app

The app reads the server URL from `DEFAULT_MAIL_SERVER_URL` in `electron/lib/accounts.mjs`. Set it to the Web app URL and rebuild (`npm run build`, then package and install). For a test without rebuilding, set the env var `DUSK_MAIL_SERVER_URL` to the Web app URL.

When the URL is set, `accounts:email:start` calls `requestEmailCode` and `accounts:email:verify` calls `checkEmailCode` in `electron/lib/accounts.mjs`, in both the profile picker and the in-app profile settings. While the URL is empty, the app still sends from the PC directly (owner-only fallback).

## Keep mail out of Spam

- Google-signature checks (SPF, DKIM, DMARC) pass for mail sent from the `duskbrowser@gmail.com` account through Google. The message also has a plain-text part, a real Reply-To and a List-Unsubscribe header.
- A test on 2026-12-19 with the new design landed in the **Inbox** of `onepiecewajishunda@gmail.com`.
- Do not send many test codes to one address. The server stops after 5 per hour.
- Set the account profile picture (above) and keep the account active. Gmail trusts an account with history more.
- Ask the first few users to click **Not spam** if a code ever lands in Spam.
