# Release Notes:

**Quiet Hours changes stay put**

- Unsaved start and end times are now kept as a per-account draft, so leaving and returning to settings won’t discard them.

- **Unsaved changes** remain visible until you save the time window.

- Saving applies the new schedule and clears its draft. **Clear All Data** also removes it.

**Spotify playlist sync is now checked**

- Firebase is the source of truth for custom playlists; the device-only playlist fallback has been removed.

- After saving, Lumevine reads the playlist setting back from Firebase and confirms the saved ID before showing success.

- If the playlist can’t be loaded from Firebase, Lumevine now reports the problem rather than silently reverting to the default.
