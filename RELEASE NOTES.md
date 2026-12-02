# Release Notes:

**AI accuracy and context**

- Stopped unsolicited tracker updates from being appended to unrelated replies. Missing mood, sleep, water, or gratitude logs are treated as **unknown**, not as negative states.

- Prevented the AI from reporting a wellness score before it has been reflected for the day.

- Improved topic relevance and chat formatting, including clearer paragraphs and spacing for status fields and lists.

- Clearing AI chats now clears short-term conversation context while preserving saved AI Memory. The FAQ distinguishes the built-in assistant’s memory commands from what the ONNX model can access.

**On-device AI and loading**

- Added automatic on-device ONNX AI loading, with WebGPU/WASM fallback and Offline AI when the model cannot load.

- Added an Offline AI badge, specific offline guidance, and background reload after connectivity returns; ONNX takes over when ready.

- Refined the shared loading bar to show dashboard loading before AI loading, with clearer file/download/cache status and progress.

- Improved response length and Markdown rendering, and updated the FAQ and privacy information for local inference and model downloads.

**Wellness and daily routines**

- Logging water now affects Wellness and recovery estimates; six glasses against the default goal no longer matches the unlogged-water risk penalty.

- Fixed bedtime entry to show the colon as you type—for example, `2200` becomes `22:00`.

- Improved water tracker spacing and button sizing, and corrected generated routines that started in the afternoon instead of the morning.

- Expanded challenges into 13 rotating categories with a larger pool, reducing repeated category types.

**Account, dialogs, and site polish**

- Kept the Google button label consistent as “Continue with Google” in sign-in and sign-up.

- Made the display-name prompt open immediately while its cooldown check runs, and added a subtle close animation to shared dialogs.

- Improved Clear All Data confirmation hierarchy and text indentation; it now requires typing exact lowercase `delete` before proceeding.

- Replaced text-glyph arrows with animated SVGs for About, Privacy, and FAQ links on the landing page.
