# Release Notes:

**AI loading and offline support**

- The dashboard’s loading bar now transitions into AI setup progress, uses the active theme’s colors, and no longer jumps backward between model files. It reaches 100% only when model setup finishes.

- On-device AI files refresh every 90 days and are reused from cache between refreshes.

- Offline status now depends on verified Firestore connectivity—not browser status, unrelated HTTP 400 errors, or returning to a backgrounded tab. Notices appear once per outage and can appear again after reconnection.

- The Account button stays hidden during dashboard loading. Dashboard startup waits until Terms of Service and theme setup are complete.

**Accounts and friends**

- Usernames retain their capitalization and are case-sensitive; taken-name suggestions use available numbers or allowed symbols.

- The verification-email button is hidden during signup and remains available during sign-in.

- Friend requests distinguish names such as `Alex` and `alex` and route to the correct account. Pending-request alerts wait until the dashboard appears, and acceptance status no longer briefly reverts.

- Missing friend metrics show **Not logged** rather than zero.

**Mood tracking and chat**

- Repeated latest-mood check-ins are saved and shown, but aren’t counted again in that GMT day’s totals or calculations. The count resets at the start of a new GMT day.

- Sign-offs after numbered AI responses now appear on a separate line.

**Playlists, layout, and help**

- Custom playlist saves are protected from stale loads reverting the selection. Playlist setup steps are clearer.

- The dashboard uses three columns on larger screens and one column on mobile.

- Clear All Data step 2 no longer says it is final; the FAQ explains the final typed **delete** confirmation and these updated features.
