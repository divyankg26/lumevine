# Release Notes:

## Main app redesign

- **Reorganized the dashboard into five views:** Today, Check-in, Planning, Reflect, and More. Each view groups related tools so the dashboard feels less crowded and easier to navigate. Existing features remain available; the redesign reorganizes them rather than removing them.

- **Created a consistent visual system** across the signed-in app: a deep purple-to-blue gradient backdrop, translucent panels, softly defined borders, rounded cards, and clearer contrast between the page, navigation, cards, and controls.

- **Improved the navigation layout:** Desktop uses a persistent left sidebar with a distinct active-view state; mobile uses a compact bottom navigation bar. The content grid adapts to screen size, and the main focus card receives more room than supporting cards.

- **Improved card hierarchy and spacing** so headings, descriptions, controls, and supporting details are easier to scan. The focus area gives priority to the next step, while secondary details can stay tucked away until needed.

- **Kept the Orchid, Mist, and Moss themes** and made the app’s panels, controls, and buttons coordinate with each theme. Replaced the overly bright button gradients with more restrained theme-matched colors.

- **Refined the theme selector** so a theme swatch no longer collides with its card when hovered or selected.

- **Updated key dashboard controls and icons:** restored the requested Tasks & Focus and Patterns & Progress icons, and replaced the Account text button with a custom SVG icon that retains an accessible Account label.

- **Smoothed card interactions** by removing the hover scale that caused cards to feel jumpy, using a smaller lift instead, and respecting reduced-motion preferences.

- **Fixed the task-entry layout:** narrowed the field and corrected its sizing so it no longer overlaps Schedule or Add Task. The controls rearrange at smaller widths without introducing horizontal page overflow.

## Tasks, reminders, and planning

- Added task scheduling for tomorrow and the following local calendar day. The scheduling popup presents the correct weekday based on the user’s local clock.

- Upcoming scheduled tasks remain visible in a subdued grey style but cannot be completed early and are excluded from current-day task totals, insights, and AI summaries until their scheduled day arrives.

- Added a local-midnight refresh so an open app can make a scheduled task active when its date begins. Kept date scheduling separate from existing time-slot scheduling.

- Added an **Allow this reminder during Quiet Hours** option only when a reminder falls inside the configured quiet period. The choice is saved with the reminder and recalculated if Quiet Hours are changed.

- Reminders allowed during Quiet Hours can ring at their scheduled time. Other reminders defer to the end of Quiet Hours; deferred alerts are released one at a time, with each next alert waiting for the previous one to be dismissed. Snoozing does not release the next deferred alert.

- Improved the Focus Sprint card and its duration selector to match the app’s shared dropdown styling, with clearer timer controls and a more polished layout.

## AI, reflection, and wellbeing

- Added local-calendar day separators to AI chat history and live conversations: messages are grouped under **Today**, **Yesterday**, or a date such as **26 November**.

- Routed arithmetic questions through local AI while checking its result against the deterministic calculation, retaining a reliable result if the model’s answer does not match.

- Replaced the Future Self Reflection card with Focus Sprint and removed the obsolete Future Self implementation and related UI remnants.

- Made Minimum Viable Day more practical with energy-aware plans, clearer steps, and a calmer, consistent selection style. The daily energy choice resets at 00:00 UTC without a countdown.

- Replaced invented motivational copy with real, attributed quotes linked to public-domain sources, including works by Seneca, Marcus Aurelius, Thoreau, Mary Wollstonecraft, Charlotte Brontë, and Louisa May Alcott.

- Aligned day-based resets with 00:00 UTC. The active gentle-reset checklist expires then without displaying a timer; Mood & Recovery action state resets after two hours without deleting the underlying history.

- Updated mood-log timestamps to 24-hour `HH:mm` format with no seconds. Replaced the text removal control with a centered trash icon and made deletion persistent across refreshes.

## Account, dialogs, and safeguards

- Added an email-verification gate for unverified accounts, including sessions restored on app launch. The dashboard remains blocked until verification succeeds.

- Reused the existing verification-email cooldown; the gate updates from **Send** to **Resend Verification Email** and offers **Check Verification Status**. It gives distinct pending, error, and verified-confirmation feedback, and only begins dashboard loading after the user confirms success.

- Improved Account shortcut behavior: closing Account collapses expanded shortcuts after a brief delay, while a quick reopen preserves the current state.

- Prevented the dashboard from shifting when a popup locks scrolling by keeping the scrollbar gutter stable. Active popups now block background scrolling.

- Added a second confirmation before resetting a custom Spotify playlist and an Undo action after the reset.

## Website, help, and legal text

- Redesigned the landing page with updated content and original artwork while keeping its overall section structure. Rebuilt the 404 page as a complete, responsive card layout that matches the site’s visual style.

- Reworked and expanded the FAQ to clarify current app behavior, including scheduled tasks, Quiet Hours, and UTC-based resets.

- Updated copyright notices across the app, landing page, FAQ, About, privacy policy, and terms of service to 2027. The privacy policy and terms effective dates were left unchanged.