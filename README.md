# Case diary and Running Case Diary

Two diaries for an advocate's Supreme Court of Bangladesh practice, each as an Android app, an installable web app and a page inside Claude.

| Folder | What it is |
|---|---|
| `android/case-diary` | Case diary Android app (`bd.casediary.app`): all cases, calendar, Appellate Division details, Judge-in-Chamber cause list watch |
| `android/running-case-diary` | Running Case Diary Android app (`bd.runningdiary.app`): running cases with interim orders, extension reminders, calls, contacts, daily drafts, nightly Supreme Court cause list check |
| `web/case-diary`, `web/running-case-diary` | The same diaries as installable web apps (data saved on the device) |
| `claude-pages/` | The versions that run as Claude artifacts. `claude-pages/running-case-diary/build.py` rebuilds that page from `web/running-case-diary` |
| `store-listing/` | Play Store text, privacy policy, icon and feature graphic |

Both diaries remind you 30 and 15 days before an interim order (bail, stay, Rule, other) ends. In the Android apps, `automsg.js` and `AutoMessages.java` send automatic SMS (or WhatsApp Business) reminders to the petitioner and the reference with the petitioner's name, the G.R. number and the end date.

## Building the Android apps

Android SDK 36, build-tools 36.0.0, JDK 17. In either `android/...` folder:

```
./gradlew bundleRelease assembleRelease
```

Release signing reads `keystore.properties` (and the `.jks` file it names) from the project folder. These are not in the repository: keep them safe, because Play Store updates must be signed with the same key. `local.properties` must point `sdk.dir` at your Android SDK.

The web code inside each app is in `app/src/main/assets/www`. After changing the files under `web/`, copy them there.
