# 🌙 Dusk Browser

**A calm, private desktop browser for Windows.**  
Dusk is built for focus. It has a quiet start page, deep theme control, your own backgrounds, and a Spotify player that lives inside the browser.

[![Download](https://img.shields.io/badge/Download-Dusk--Browser--Setup--0.1.0--x64.exe-6f5bd4?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/GITUser123-bit/Dusk-Browser/releases/latest)
[![Feedback](https://img.shields.io/badge/Feedback-Send%20a%20suggestion%2C%20bug%20or%20review-b9a3ff?style=for-the-badge&logo=maildotru&logoColor=1b1430)](https://gituser123-bit.github.io/Dusk-Browser/feedback.html)

---

## ✨ Highlights

- **A start page that feels like home.** Big clock, date, search, notes, weather, calendar, shortcut tiles and a private notes card. Turn each piece on or off.
- **Themes that are truly yours.** Dark, Light, System and Custom modes. Three theme slots, eight ready-made palettes, and full HEX/RGB control over 22 colors.
- **Backgrounds for your start page.** Five built-in backgrounds, plus your own image. Images stay on your device and are never uploaded.
- **Spotify inside the browser.** Open the Spotify web player in a docked panel and control playback from the sidebar.
- **Private by design.** Your browsing data stays on this device. Tracking protection, HTTPS-only mode, cookie and popup blocking, and a privacy dashboard.
- **Fast and light.** Tab suspension, background throttling and hardware acceleration controls keep the browser quick.
- **Spaces (profiles) with verified accounts.** Each space keeps its own tabs, bookmarks, history and colors. Add an account with a one-time email code. Gmail accounts can also use an authenticator app (TOTP).
- **Everything a browser needs.** Tabs, tab groups, workspaces, split view, bookmarks, history, downloads, extensions, password vault, and import from Chrome, Edge, Firefox and more.

---

## 📸 Screenshots

All screenshots were taken on the **Personal** profile of Dusk Browser.

### Start page
![Dusk start page](screenshots/02-start-page.png)

*The Dusk start page: clock, date, search, notes, weather, calendar, shortcuts and the sidebar with Spotify.*

### Profile picker
![Profile picker](screenshots/01-profile-picker.png)

*Pick your space. Each profile keeps its own pages, bookmarks and colors.*

### Customize your start page — backgrounds and widgets
![Customize start page](screenshots/03-customize-backgrounds.png)

*Choose a background (Default, Dusk violet, Still water, Warm ash, Night sky or your own image), set the sidebar and tab bar position, and switch widgets on or off.*

### Themes
![Appearance and theme slots](screenshots/04-appearance-themes.png)

*Three independent theme slots. Switch between them instantly without a restart. Rename, copy, export or import themes.*

### Theme palettes and colors
![Theme palettes](screenshots/05-themes-and-palettes.png)

*Eight palettes — Dusk, Moss, Tide, Ember, Rose, Gold, Sky and Graphite — plus exact color fields for every part of the interface.*

### Spotify inside Dusk
![Spotify web player panel](screenshots/06-spotify-panel.png)

*The Spotify web player opens in a docked panel. Play, pause and skip from the sidebar while you browse.*

---

## 📦 Download and install

1. Go to the **[Releases page](https://github.com/GITUser123-bit/Dusk-Browser/releases/latest)**.
2. Download **`Dusk-Browser-Setup-0.1.0-x64.exe`**.
3. Run the installer. It installs Dusk Browser for all users in `C:\Program Files\Dusk_Browser`.
4. Start **Dusk Browser** from the desktop shortcut, the Start menu, or the install folder.

**Good to know**

- Windows 10 or 11, 64-bit.
- The installer adds a **Dusk Browser** entry in Windows Settings → Apps. It also puts `uninstall.exe` in the install folder.
- When you uninstall, Dusk asks if you want to keep your browsing data. Choose **Yes** to keep it, or **No** to delete it too.
- The app is a modified Electron build and is VMP-signed.

---

## 🎨 Customization in detail

| Area | What you can change |
| --- | --- |
| **Theme mode** | Dark, Light, System (follows Windows), Custom |
| **Theme slots** | 3 slots, each with its own colors and name. Copy, reset, export and import |
| **Palettes** | Dusk, Moss, Tide, Ember, Rose, Gold, Sky, Graphite |
| **Colors** | Accent, window background, toolbar, tab strip, active and inactive tabs, address bar, buttons, cards, borders, text and more |
| **Start page** | 5 backgrounds plus image upload, clock, date, 24-hour clock, search, shortcuts, adaptive tile colors, site logos, frequently visited, calendar, notes and weather |
| **Layout** | Tab bar on top, bottom, left or right. Sidebar on any side. Compact or comfortable density. Corner radius and tab height |
| **Typography** | System, humanist, rounded or mono font |

---

## 🎧 Music

Dusk has a small music panel that opens on top of the browser. It stays loaded when you close it, so your place is kept.

- Open the **Spotify web player** from the sidebar.
- Use the sidebar controls to **play or pause** and go to the **next song**.
- Your desktop music app is never brought to the front by the panel.

---

## 🔐 Accounts and verification

- Each profile can link an account. The email is verified with a **6-digit one-time code**.
- An account may not choose or see a sender address. All codes are sent from **Dusk Browser <duskbrowser@gmail.com>**.
- Codes are sent through a trusted Google Apps Script service that runs in the same Gmail account. This keeps SPF, DKIM and DMARC valid, so codes reach the inbox and do not go to Spam.
- Codes expire after 10 minutes. Five wrong tries cancel the code. Sending is limited per email.

---

## 🛠️ Built with

- **Electron** (castlabs build with Widevine support) for the desktop shell
- **React 19 + TypeScript + Vite** for the interface
- **Node.js** for the main process and browser control
- **Google Apps Script** for the verification mail service

### Project layout

```
dusk-browser/
├─ electron/            Main process, browser control, accounts and mail client
│  └─ lib/accounts.mjs  Verification codes and server calls
├─ src/                 React interface (start page, settings, sidebar, panels)
├─ dusk-mail-server/    Verification mail service (Apps Script source and template)
├─ build/               Icons and the NSIS installer script
└─ scripts/             Helper scripts
```

### Run from source

```bash
npm install
npm run dev       # start the interface and Electron in development
npm run build     # typecheck and build the interface
npm run dist      # build the Windows installer
```

---

## 💬 Feedback

Found a bug? Have a suggestion, an idea or a review? We would love to hear it.

**Feedback page:** **[Send feedback →](https://gituser123-bit.github.io/Dusk-Browser/feedback.html)**

On the feedback page you can:

- Pick a topic: **Suggestion**, **Bug**, **Idea**, **Review** or **Other**.
- Add your name, email and Dusk version if you want a reply. All are optional.
- Give a star rating and write your message.
- Send it by email, or post it on GitHub with one click.

**Other ways to reach us**

- [Report a bug on GitHub](https://github.com/GITUser123-bit/Dusk-Browser/issues/new?template=bug_report.yml)
- [Share a suggestion or idea on GitHub](https://github.com/GITUser123-bit/Dusk-Browser/issues/new?template=suggestion.yml)
- Email: [duskbrowser@gmail.com](mailto:duskbrowser@gmail.com)

---

## 📄 License

MIT
