CASE DIARY - installable app (PWA)

Files
  index.html            the diary (all screens)
  standalone.js         saves everything on the device (replaces Claude's storage)
  app.js                install, backup/restore, reminders, PIN lock, delete all, court links
  sw.js                 makes it work offline
  manifest.webmanifest  app name, colours and icons
  icon-*.png            app icons

1. Put it online (free, needed once)
   Upload the whole folder to any HTTPS host, for example GitHub Pages or Netlify Drop
   (drag the folder onto app.netlify.com/drop). Opening index.html straight from a file
   works for testing, but offline mode and installing need HTTPS.

2. Install on Android
   Open the link in Chrome > menu (three dots) > "Install app" / "Add to Home screen".
   Or Settings > "This app" > "Install as an app".

3. Bring your cases from Claude
   In the Case diary inside Claude: Cases > "Download full backup (.json)".
   In this app: Settings > "Restore from a backup" > choose that file.

4. Play Store (optional)
   Go to pwabuilder.com, enter your link, choose Android, and download the package.
   Upload it to the Google Play Console (one-time USD 25 developer fee).

Notes
  - Data stays on the device only. Use "Back up everything" regularly.
  - Reading orders with Claude and the automatic Supreme Court check work only inside Claude.
    Here, use "Open on the website" and "Paste from the website" in each case.
