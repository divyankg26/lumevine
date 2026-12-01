# Release Notes:

AI companion

- Replaced hosted AI responses with browser-based, on-device AI. Model files download automatically, are reused on future visits, and load before the dashboard appears. No separate initialization step or unsolicited “I’m ready” greeting.

- Kept app actions such as logging, reminders, and tasks handled by Lumevine rather than asking the AI model to perform them.

- Increased the response limit to reduce cut-offs while keeping replies bounded.

- Removed filler phrases such as “In other words” and “To say it a little differently.”

- Improved follow-ups to offered choices, including “a random challenge,” “challenge,” and “joke.”

- Improved response relevance so replies focus on the current request instead of forcing in unrelated preferences.

- Reduced unrelated-topic carryover between chats while preserving relevant context for short follow-ups.

- Improved Markdown display, including numbered lists, blank lines, and spacing between list items.

- Clearing AI chats no longer clears saved memory. Clearing all app data still removes it.

- Updated the FAQ and privacy policy with the latest AI and data-handling details.


Loading screen and performance

- Redesigned the loading card with a wider, fixed position and a more natural, asymmetrical arrangement of leaves.

- Adjusted leaf placement to keep them away from the loading text and progress indicator.

- Reused the existing progress bar for AI download and initialization, changing it to lavender during the AI phase.

- Improved app scrolling to address lag without relying on manual browser-console fixes.

- Shortened internal card scrollbars so they remain clear of rounded card corners.

- Changed the Today card’s purple progress bar to lavender.


Challenges, reflections, and recommendations

- Expanded the daily challenge pool and made challenges rotate daily.

- Checked daily challenge completion against streak credit.

- Expanded stress-relief suggestions and reduced repeated activities.

- Improved sleep-challenge text formatting.

- Removed source links and source mentions from in-app recommendations. The FAQ retains NIMH, WHO, CDC, and other source information.

- Expanded recommendation pools across source-based guidance.

- Made “A gentle next step” rotate over time and after new logs, while also expanding its suggestion pool.

- Removed the extra gentle step from Recovery Outlook to avoid stacking multiple suggestions.

- Added reassurance that wellness scores can build gradually throughout the day and don't need to reach a high score immediately.


Routines and bedtime reminders

- Stopped routines from using activities that had already rested or belonged to a previous day.

- Scheduled pending activities after the current time when possible. When the day is short, routines now fit what can comfortably fit while leaving some headroom.

- Used remaining time and task count to better balance generated routines.

- Added the bedtime reminder time as the initial wind-down time when generating a routine.

- Kept generated routines stable. Later reminder changes no longer rewrite them, and app updates don't overwrite an already generated routine.

- Kept routines manually editable by the user.

- Added undo for routine generation, restoring the previous routine or a blank routine.

- Sorted newly added activities by time, including activities inserted before the first existing activity.

- Improved activity wording for entries such as “Wake Up.”

- Reworked the delete-activity selector to match the add-activity input.

- Improved time entry so 7:30 is automatically accepted as 07:30, including for bedtime reminders.

- Made reminder feedback update immediately and fixed the Set Reminder button's disabled appearance after a successful save.


Tracking and reliability

- Fixed water-goal comparisons so logging 5 glasses toward a goal of 8 no longer incorrectly reports the goal as complete.

- Made the saved water-goal field clearer when reopening the app.

- Kept an identical repeat mood visible without counting it again. A changed mood is still counted.

- Fixed gratitude notes duplicating.

- Fixed completed one-day streaks disappearing the following day.

- Fixed friends being unexpectedly removed.

- Fixed bonus XP calculations when the XP bar is already at 100%.

- Kept the app locked on a clear progress screen while all data is being deleted.


Music, sign-in, and site information

- Added Spotify playlist customization using a playlist code, instructions for finding it, and a reminder that the playlist must be public.

- Saved the selected Spotify playlist so it persists after refresh.

- Added an option to reset the Spotify playlist to the default Mood Booster playlist.

- Made the Spotify playlist use and reset buttons the same size.

- Added an “or” divider and “Continue with Google” wording to the sign-in screen.

- Added a branded 404 – Not Found page for invalid URLs.

- Fixed Terms of Service indentation and alignment without changing its update date.

- Updated the privacy policy's effective date to December 1.

- Refreshed the FAQ with general updates and new AI-related information.
