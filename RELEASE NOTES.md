# Release Notes:

**1. Scrolling works more reliably**
Improved vertical scrolling behavior in Chrome on mobile-sized and desktop layouts. The app’s background no longer uses fixed attachment on small screens, which can make scrolling feel less responsive.

**2. Dashboard recovers from slow startup**
The dashboard no longer waits indefinitely for every data request or the on-device AI model to finish initializing. If some background data is still loading after 15 seconds, the dashboard opens and that data can appear when ready. Friend syncing and AI setup continue in the background.

**3. Removed an ineffective loading fallback**
Removed the old loading timer, which only kept the loading screen active instead of recovering from a stall. Startup failures are now logged while the dashboard is allowed to open.

**4. Landing-page arrows stay consistent on mobile**
Replaced text-based arrows with custom SVG icons across the landing page. They now render as drawn icons on both mobile and desktop, rather than depending on the device’s emoji or font rendering.

**5. Welcome guide matches the redesigned app**
Updated the guide for the five current sections and refreshed its explanations of planning, reminders, AI, reflections, and data controls. The guide version was advanced so returning users can see the updated walkthrough.

**6. FAQ reviewed and brought up to date**
Manually reviewed all 101 FAQ answers and updated guidance where app behavior had changed. Updates cover Quiet Hours exceptions and reminder sequencing, loading recovery, locally calculated arithmetic, Spotify playlist reset confirmation and Undo, and AI limitations.
