# Release Notes:

- **Clear All Data:** Kept the app blocked during deletion and refined Step 3 so both sentences consistently require typing the exact lowercase **“delete”**.

- **Landing page links:** Replaced remaining arrow glyphs with animated arrows, including on mobile.

- **Spotify playlists:** Prevented the retired default playlist from returning to the custom field. Updated the guide to explain opening the three-dot menu, choosing **Share → Copy link to playlist**, then pasting and saving.

- **Account panel:** Fixed the occasional scroll position when opening it; it now opens at the top.

- **Welcome guide:** Refreshed its content and version so existing users see updates, including AI/offline behavior, playlist steps, and Clear All Data.

- **Offline AI:** Added Firestore connection monitoring so connection loss can show the offline notice and badge even when the browser still reports online. ONNX reloads in the background after reconnection and takes over when ready.

- **Offline notices:** Suppressed repeated alerts during the same outage; a confirmed reconnection re-arms the notice for a later outage.

- **AI loading progress:** Matched the bar’s fill and glow to the selected theme.

- **AI model cache:** Downloads a fresh ONNX model cache every 90 days, then reuses that refreshed cache until the next refresh.

- **Loading screen:** Hides the Account button while the dashboard is loading.
