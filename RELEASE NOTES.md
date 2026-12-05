# Release Notes:

**AI Companion**

- Fixed unrelated wellness prompts, random challenges, and Daily Routine questions appearing during ordinary conversation. ONNX no longer receives the app’s broad system prompt or dashboard/tracker data—only the current message and relevant recent chat context

- Removed the extra steering that was shaping ordinary replies; the ONNX model itself was not changed.

**Tracker logging**

- Replaced randomized mood confirmations—including “Thanks for logging your mood”—with a concise, single-line confirmation.

- Simplified water confirmations and made “cup”/“glass” singular and plural forms accurate.

- Standardized sleep confirmations, including “hour” vs. “hours,” and kept gratitude confirmations concise.
