function polishGeneratedMessage(text, options = {}) {
  let next = String(text || "").replace(/\s+/g, " ").trim();
  if (!next) return "";

  next = next
    .replace(/\s+([.!?,;:])/g, "$1")
    .replace(/([.!?]){2,}/g, "$1")
    .replace(/:\s*([.!?])/g, "$1")
    .replace(/\bLogged Mood\b/g, "Mood logged:")
    .replace(/\bMood log:\s*(?:Mood logged:|Logged Mood)\s*/gi, "Mood logged: ")
    .replace(/\bMood check-in saved:\s*(?:Mood logged:|Logged Mood)\s*/gi, "Mood check-in saved: ")
    .replace(/\bMood update saved:\s*(?:Mood logged:|Logged Mood)\s*/gi, "Mood update saved: ")
    .replace(/\bMood record:\s*(?:Mood logged:|Logged Mood)\s*/gi, "Mood recorded: ")
    .replace(/\bSaved mood note:\s*(?:Mood logged:|Logged Mood)\s*/gi, "Mood saved: ")
    .replace(/\bChecked mood:\s*(?:Mood logged:|Logged Mood)\s*/gi, "Mood checked: ")
    .replace(/\bAll set:\s*(?:Mood logged:|Logged Mood)\s*/gi, "All set: mood logged as ")
    .replace(/\bMood in the log:\s*(?:Mood logged:|Logged Mood)\s*/gi, "Mood logged: ")
    .replace(/\bGood check-in:\s*(?:Mood logged:|Logged Mood)\s*/gi, "Good check-in: ")
    .replace(/\bDone\s+[—-]\s*Done\s+[—-]\s*/gi, "Done — ")
    .replace(/\bSaved:\s*Saved:\s*/gi, "Saved: ")
    .replace(/\bAll set:\s*Set:\s*/gi, "All set: ")
    .replace(/\bConfirmed:\s*Set:\s*/gi, "Confirmed: ")
    .replace(/\bLocked in:\s*Set:\s*/gi, "Locked in: ")
    .replace(/\bSaved:\s*Set:\s*/gi, "Saved: ")
    .replace(/\bDone\s+[—-]\s*Set:\s*/gi, "Done — ")
    .replace(/\s+([—-])\s+/g, " $1 ");

  next = next.replace(/\b(mood logged:)\s*([^\s].*?)(?=$|[.!?])/gi, (match, label, value) => {
    return `Mood logged: ${String(value || "").trim()}`;
  });

  next = capitalizeSentenceStarts(next);

  if (options.ensureTerminal !== false && !/[.!?)]$/.test(next)) {
    next += ".";
  }

  return next;
}

const AI_RESPONSE_VARIANT_FRAMES = [
  (text) => text
];

const AI_TASK_RESPONSE_FRAMES = [
  (text) => text,
  (text) => hasMeaningfulSentenceBody(text) ? appendActionFollowUp(text, "Momentum set.") : text,
  (text) => hasMeaningfulSentenceBody(text) ? appendActionFollowUp(text, "Next win is ready.") : text,
  (text) => hasMeaningfulSentenceBody(text) ? appendActionFollowUp(text, "Keep momentum steady.") : text
];

const AI_REMINDER_RESPONSE_FRAMES = [
  (text) => text,
  (text) => hasMeaningfulSentenceBody(text) ? appendActionFollowUp(text, "Reminder queued.") : text,
  (text) => hasMeaningfulSentenceBody(text) ? appendActionFollowUp(text, "Scheduled and ready.") : text,
  (text) => hasMeaningfulSentenceBody(text) ? appendActionFollowUp(text, "Reminder locked in.") : text
];

const AI_WATER_RESPONSE_FRAMES = [
  (text) => text,
  (text) => hasMeaningfulSentenceBody(text) ? appendActionFollowUp(text, "Hydration logged.") : text,
  (text) => hasMeaningfulSentenceBody(text) ? appendActionFollowUp(text, "Hydration steady.") : text,
  (text) => hasMeaningfulSentenceBody(text) ? appendActionFollowUp(text, "Water check-in saved.") : text
];

function expandAiResponsePool(basePool, options = {}) {
  const baseList = Array.isArray(basePool)
    ? basePool.map((entry) => String(entry || "").trim()).filter(Boolean)
    : [];
  if (!baseList.length) return [];

  const minTarget = Math.max(1, Number(options.min) || AI_RESPONSE_VARIANT_MIN);
  const maxTarget = Math.max(minTarget, Number(options.max) || AI_RESPONSE_VARIANT_MAX);
  const frames = Array.isArray(options.frames) && options.frames.length
    ? options.frames
    : AI_RESPONSE_VARIANT_FRAMES;
  const variants = [];
  const seen = new Set();

  const addVariant = (value) => {
    const cleanValue = polishGeneratedMessage(value, { ensureTerminal: false });
    const key = cleanValue.toLowerCase();
    if (!cleanValue || seen.has(key) || variants.length >= maxTarget) return;
    seen.add(key);
    variants.push(cleanValue);
  };

  baseList.forEach(addVariant);

  for (let cycle = 0; variants.length < maxTarget && cycle < 24; cycle += 1) {
    baseList.forEach((baseText, index) => {
      const frame = frames[(cycle + index) % frames.length];
      const framed = typeof frame === "function" ? frame(baseText, cycle, index) : baseText;
      addVariant(framed);
    });
  }

  return variants.length >= minTarget ? variants : variants.slice(0, maxTarget);
}

const AI_SHORT_THANKS_REPLIES = [
  "Anytime.",
  "You’re welcome.",
  "Got you.",
  "Happy to help.",
  "Always."
];

const AI_COMMAND_HELP_BASE = [
  "I can help with logging tasks, water, mood, sleep, reminders, and quick account actions.",
  "I can log tasks, water, mood, sleep, set reminders, and run quick app actions.",
  "I can help you log tasks, water, mood, sleep, set reminders, and handle quick app actions.",
  "I can log tasks, mood, water, sleep, and reminders, plus quick account actions."
];

const AI_INTENT_CLARIFY_BASE = [
  "Want quick help with {first} or {second}? You can also ask directly like: \"make me a plan\", \"log mood happy\", or \"set reminder call mom in 20 min\".",
  "Need {first} or {second}? Or say: \"make me a plan\", \"log mood happy\", or \"set reminder call mom in 20 min\".",
  "Quick help with {first} or {second}? You can also say: \"make me a plan\", \"log mood happy\", or \"set reminder call mom in 20 min\".",
  "I can do {first} or {second}. Try: \"make me a plan\", \"log mood happy\", or \"set reminder call mom in 20 min\"."
];

const AI_IDENTITY_BASE = [
  "I am Lumevine AI. I can help you plan, log, and stay on track.",
  "I am Lumevine AI — here to help you plan, log, and stay consistent.",
  "Lumevine AI here. I can help you plan, log, and stay on track.",
  "I am Lumevine AI. I help you plan, log, and stay on track."
];

const AI_CAPABILITIES_BASE = [
  "I can help with tasks, water, mood, sleep, reminders, and quick app actions. Say “generate routine” to fill your Daily Routine card.",
  "I can log tasks, water, mood, and sleep, set reminders, and run app actions. Say “generate routine” to create your schedule.",
  "I can help you log tasks, mood, water, and sleep, set reminders, and use app actions. I can also fill in your Daily Routine card.",
  "I can handle tasks, mood, water, sleep, reminders, and quick app actions. Ask me to generate a routine to update its card."
];

const AI_FALLBACK_BASE = [
  "Sorry, I’m not sure what you mean yet. Do you want advice, a task, a reminder, a log, or help understanding something? Say “generate routine” to fill in the Daily Routine card.",
  "Sorry, I may have misunderstood. What would you like me to do? For example: “generate routine” or “add a task to study”.",
  "I didn’t quite catch the request, and I don’t want to assume. Could you rephrase it or give me one more detail, such as the goal, time, or action you want?",
  "Sorry, I can’t confidently match that to an action yet. You can log something, set a reminder, compare options, ask a general question, or say “generate routine” to fill its card.",
  "I’m missing enough context to answer accurately. Should I explain something, generate a routine in its card, or perform an app action?"
];

const AI_LOW_EMOTION_BASE = [
  "hey, be kind to yourself for a sec. tiny step now: {move}",
  "go gentle for a minute — tiny step now: {move}",
  "soft reset: one tiny step now: {move}",
  "keep it light right now: {move}",
  "small and kind: {move}"
];

const AI_ABUSE_COOLDOWN_BASE = [
  "AI chat is temporarily paused for abusive language. Try again in {remaining}.",
  "AI chat is paused for abusive language. You can try again in {remaining}.",
  "Abusive language detected — AI chat is paused. Try again in {remaining}.",
  "AI chat is on cooldown for abusive language. Try again in {remaining}."
];

const LOCAL_AI_MODEL_ID = "onnx-community/LFM2.5-350M-ONNX";
const LOCAL_AI_TRANSFORMERS_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/+esm";
const LOCAL_AI_RECONNECT_DELAY_MS = 1600;
const LOCAL_AI_CACHE_REFRESH_INTERVAL_MS = 90 * 24 * 60 * 60 * 1000;
const LOCAL_AI_CACHE_STATE_STORAGE_KEY = "lumevine.localAiCacheState.v1";
const AI_LOADING_PROGRESS_START = 45;
const AI_LOADING_PROGRESS_RANGE = 50;
const AI_OFFLINE_CHAT_ERROR = "I couldn't sync that just now because Firestore could not reach its server. We've switched to Offline AI—the built-in assistant can still help with supported tasks. Your ONNX AI will reload in the background once Firestore connectivity is restored. We can keep going with Offline AI in the meantime.";
let localAiPipeline = null;
let localAiInitializationPromise = null;
let localAiFallbackNoticePending = false;
let localAiOfflineMode = false;
let localAiInitializationFailed = false;
let localAiReconnectReloadTimer = null;
let localAiReconnectReloadPending = false;
let firestoreConnectivityUnsubscribe = null;
let firestoreConnectivityUserId = "";
let firestoreConnectivityHasServerSnapshot = false;
let firestoreConnectivityOffline = false;
let firestoreConnectivityInitialTimeout = null;
let firestoreConnectivityProbeTimer = null;
let firestoreConnectivityProbeGeneration = -1;
let firestoreConnectivityGeneration = 0;
let firestoreConnectivityServerSnapshotVersion = 0;
let firestoreConnectivityPendingError = null;
const FIRESTORE_CONNECTIVITY_PROBE_RETRY_DELAY_MS = 900;
const localAiDownloadFiles = new Map();
let localAiCachedFiles = null;
let localAiLastProgressMessage = "";
let localAiLastProgressPercentage = 0;

function updateOfflineAiBadge() {
  const badge = document.getElementById("aiOfflineBadge");
  if (!badge) return;

  const isOfflineAi = firestoreConnectivityOffline;
  badge.hidden = !isOfflineAi;
  badge.setAttribute("aria-label", isOfflineAi
    ? "Offline AI is active. The built-in rule-based assistant is being used."
    : "");
}

function activateLocalAiOfflineMode() {
  if (firestoreConnectivityUserId) firestoreConnectivityOffline = true;
  if (localAiReconnectReloadTimer) {
    window.clearTimeout(localAiReconnectReloadTimer);
    localAiReconnectReloadTimer = null;
  }
  localAiReconnectReloadPending = false;
  localAiOfflineMode = true;
  localAiPipeline = null;
  localAiInitializationFailed = false;
  updateOfflineAiBadge();
}

function stopFirestoreConnectivityMonitor() {
  if (firestoreConnectivityUnsubscribe) {
    firestoreConnectivityUnsubscribe();
    firestoreConnectivityUnsubscribe = null;
  }
  if (firestoreConnectivityInitialTimeout) {
    window.clearTimeout(firestoreConnectivityInitialTimeout);
    firestoreConnectivityInitialTimeout = null;
  }
  if (firestoreConnectivityProbeTimer) {
    window.clearTimeout(firestoreConnectivityProbeTimer);
    firestoreConnectivityProbeTimer = null;
  }
  firestoreConnectivityGeneration += 1;
  firestoreConnectivityUserId = "";
  firestoreConnectivityHasServerSnapshot = false;
  firestoreConnectivityOffline = false;
  firestoreConnectivityServerSnapshotVersion = 0;
  firestoreConnectivityPendingError = null;
  resetFirestoreOfflineAlert();
  updateOfflineAiBadge();
}

function scheduleFirestoreConnectivityProbe(delay = 0, triggerError = null) {
  const userId = String(firestoreConnectivityUserId || auth.currentUser?.uid || "").trim();
  if (!firestoreConnectivityUserId && userId) startFirestoreConnectivityMonitor(userId);
  if (!userId) return;
  if (triggerError && !firestoreConnectivityPendingError) {
    firestoreConnectivityPendingError = triggerError;
  }
  if (firestoreConnectivityProbeTimer || firestoreConnectivityProbeGeneration === firestoreConnectivityGeneration) return;
  const generation = firestoreConnectivityGeneration;
  firestoreConnectivityProbeTimer = window.setTimeout(() => {
    firestoreConnectivityProbeTimer = null;
    void verifyFirestoreConnectivity(userId, generation);
  }, delay);
}

async function verifyFirestoreConnectivity(userId, generation) {
  const isCurrentCheck = () => generation === firestoreConnectivityGeneration
    && firestoreConnectivityUserId === userId
    && auth.currentUser?.uid === userId;
  if (!isCurrentCheck() || firestoreConnectivityProbeGeneration === generation) return;

  firestoreConnectivityProbeGeneration = generation;
  const startingSnapshotVersion = firestoreConnectivityServerSnapshotVersion;
  let lastOfflineError = null;
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (firestoreConnectivityServerSnapshotVersion !== startingSnapshotVersion) return;
      try {
        await getDocFromServer(doc(db, "users", userId, "settings", "timeSync"));
        if (!isCurrentCheck()) return;
        markFirestoreServerConnected(userId, generation);
        return;
      } catch (err) {
        if (
          !isCurrentCheck()
          || firestoreConnectivityServerSnapshotVersion !== startingSnapshotVersion
        ) return;
        if (!isFirestoreOfflineError(err)) {
          structuredLog("info", "firestore.connectivity_probe_non_offline", err?.message || String(err), {
            code: String(err?.code || "")
          });
          markFirestoreServerConnected(userId, generation);
          return;
        }
        lastOfflineError = err;
        if (attempt === 0) {
          await new Promise((resolve) => window.setTimeout(resolve, FIRESTORE_CONNECTIVITY_PROBE_RETRY_DELAY_MS));
        }
      }
    }

    if (lastOfflineError && isCurrentCheck()) {
      firestoreConnectivityPendingError = null;
      firestoreConnectivityOffline = true;
      notifyFirestoreError(lastOfflineError, true, { offlineVerified: true });
    }
  } finally {
    if (firestoreConnectivityProbeGeneration === generation) {
      firestoreConnectivityProbeGeneration = -1;
    }
  }
}

function flushFirestoreConnectivityPendingError() {
  const pendingError = firestoreConnectivityPendingError;
  firestoreConnectivityPendingError = null;
  if (pendingError) {
    notifyFirestoreError(pendingError, true, { connectivityProbeFailed: true });
  }
}

function markFirestoreServerConnected(userId, generation) {
  if (
    generation !== firestoreConnectivityGeneration
    || firestoreConnectivityUserId !== userId
    || auth.currentUser?.uid !== userId
  ) return;

  firestoreConnectivityHasServerSnapshot = true;
  firestoreConnectivityServerSnapshotVersion += 1;
  if (firestoreConnectivityInitialTimeout) {
    window.clearTimeout(firestoreConnectivityInitialTimeout);
    firestoreConnectivityInitialTimeout = null;
  }
  if (firestoreConnectivityProbeTimer) {
    window.clearTimeout(firestoreConnectivityProbeTimer);
    firestoreConnectivityProbeTimer = null;
  }
  const connectionRecovered = firestoreConnectivityOffline;
  firestoreConnectivityOffline = false;
  resetFirestoreOfflineAlert();
  flushFirestoreConnectivityPendingError();
  if (connectionRecovered || localAiOfflineMode) {
    localAiOfflineMode = true;
    localAiInitializationFailed = false;
    updateOfflineAiBadge();
    scheduleLocalAiReconnectReload();
  }
}

function startFirestoreConnectivityMonitor(userId) {
  const targetUid = String(userId || "").trim();
  if (!targetUid || firestoreConnectivityUserId === targetUid) return;

  stopFirestoreConnectivityMonitor();
  firestoreConnectivityUserId = targetUid;
  const generation = firestoreConnectivityGeneration;
  const isCurrentUser = () => auth.currentUser?.uid === targetUid
    && firestoreConnectivityUserId === targetUid
    && generation === firestoreConnectivityGeneration;

  firestoreConnectivityInitialTimeout = window.setTimeout(() => {
    firestoreConnectivityInitialTimeout = null;
    if (!isCurrentUser() || firestoreConnectivityHasServerSnapshot) return;
    scheduleFirestoreConnectivityProbe();
  }, 15000);

  firestoreConnectivityUnsubscribe = onSnapshot(
    doc(db, "users", targetUid, "settings", "timeSync"),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (!isCurrentUser()) return;
      if (snapshot.metadata.fromCache) {
        if (firestoreConnectivityHasServerSnapshot) {
          scheduleFirestoreConnectivityProbe();
        }
        return;
      }

      markFirestoreServerConnected(targetUid, generation);
    },
    (err) => {
      if (isFirestoreOfflineError(err)) {
        scheduleFirestoreConnectivityProbe();
      } else {
        structuredLog("warn", "firestore.connectivity_monitor", err?.message || String(err));
      }
    }
  );
}

function setDashboardAiProgress(message, percentage = null, isComplete = false) {
  const heading = document.getElementById("dashboardLoadingMessage");
  const caption = document.getElementById("dashboardLoadingCaption");
  const track = document.getElementById("dashboardLoadingTrack");
  const fill = document.getElementById("dashboardLoadingFill");
  if (!heading || !caption || !track || !fill) return;

  stopDashboardLoadingMessageSequence();
  track.classList.remove("is-dashboard-ready");
  track.classList.add("is-ai-loading");
  track.setAttribute("aria-label", "On-device AI model loading progress");
  track.setAttribute("aria-valuetext", message);
  heading.textContent = "Getting your on-device AI ready";
  caption.textContent = message;
  const requestedPercentage = Number(percentage);
  const boundedPercentage = Number.isFinite(requestedPercentage)
    ? Math.min(100, Math.max(0, Math.round(requestedPercentage)))
    : 0;
  if (isComplete) {
    localAiLastProgressPercentage = 100;
  }
  const overallPercentage = isComplete
    ? 100
    : Math.round(AI_LOADING_PROGRESS_START + (boundedPercentage * AI_LOADING_PROGRESS_RANGE) / 100);
  localAiLastProgressMessage = message;
  localAiLastProgressPercentage = boundedPercentage;
  delete fill.dataset.indeterminate;
  fill.style.width = `${overallPercentage}%`;
  track.setAttribute("aria-valuenow", String(overallPercentage));
}

function resetDashboardLoadingProgress() {
  stopDashboardLoadingMessageSequence();
  localAiLastProgressMessage = "";
  localAiLastProgressPercentage = 0;

  const heading = document.getElementById("dashboardLoadingMessage");
  const caption = document.getElementById("dashboardLoadingCaption");
  const track = document.getElementById("dashboardLoadingTrack");
  const fill = document.getElementById("dashboardLoadingFill");
  if (!heading || !caption || !track || !fill) return;

  track.classList.remove("is-dashboard-ready", "is-ai-loading");
  track.setAttribute("aria-label", "Dashboard loading progress");
  track.setAttribute("aria-valuetext", "Preparing your dashboard");
  track.removeAttribute("aria-valuenow");
  heading.textContent = "Getting your dashboard ready";
  caption.textContent = "Gathering the pieces that make today yours.";
  delete fill.dataset.indeterminate;
  fill.style.removeProperty("width");
}

function completeDashboardLoadingProgress() {
  const track = document.getElementById("dashboardLoadingTrack");
  const fill = document.getElementById("dashboardLoadingFill");
  if (!track || !fill) return;

  const currentPercentage = Number(track.getAttribute("aria-valuenow"));
  const completedPercentage = Number.isFinite(currentPercentage)
    ? Math.min(100, Math.max(AI_LOADING_PROGRESS_START, currentPercentage))
    : AI_LOADING_PROGRESS_START;
  stopDashboardLoadingMessageSequence();
  track.classList.remove("is-ai-loading");
  track.classList.add("is-dashboard-ready");
  track.setAttribute("aria-label", "Dashboard loading progress");
  track.setAttribute(
    "aria-valuetext",
    completedPercentage === 100 ? "Dashboard ready" : "Dashboard ready; preparing on-device AI"
  );
  track.setAttribute("aria-valuenow", String(completedPercentage));
  delete fill.dataset.indeterminate;
  fill.style.width = `${completedPercentage}%`;
}

async function getCachedLocalAiFiles(cacheKey) {
  if (!cacheKey || typeof caches === "undefined") return null;

  try {
    const cache = await caches.open(cacheKey);
    const requests = await cache.keys();
    const cachedFiles = new Set();

    requests.forEach((request) => {
      const file = getLocalAiCachedFilePath(request);
      if (file) cachedFiles.add(file);
    });

    return cachedFiles;
  } catch (error) {
    structuredLog("info", "ai.local.cache_inspection_failed", error?.message || String(error), {
      model: LOCAL_AI_MODEL_ID
    });
    return null;
  }
}

function getLocalAiCachedFilePath(request) {
  const pathname = decodeURIComponent(new URL(request.url).pathname);
  const modelPathMarker = `/${LOCAL_AI_MODEL_ID}/`;
  const modelPathIndex = pathname.indexOf(modelPathMarker);
  if (modelPathIndex < 0) return "";

  const resourcePath = pathname.slice(modelPathIndex + modelPathMarker.length).split("/");
  return resourcePath[0] === "resolve" && resourcePath.length > 2
    ? resourcePath.slice(2).join("/")
    : "";
}

function readLocalAiCacheState() {
  let serialized;
  try {
    serialized = window.localStorage.getItem(LOCAL_AI_CACHE_STATE_STORAGE_KEY);
  } catch (error) {
    structuredLog("warn", "ai.local.cache_state_read_failed", error?.message || String(error));
    return { available: false, state: null };
  }
  if (!serialized) return { available: true, state: null };

  try {
    const state = JSON.parse(serialized);
    return {
      available: true,
      state: state && typeof state === "object" && !Array.isArray(state) ? state : null
    };
  } catch (error) {
    structuredLog("warn", "ai.local.cache_state_invalid", error?.message || String(error));
    return { available: true, state: null };
  }
}

function writeLocalAiCacheState(state) {
  try {
    window.localStorage.setItem(LOCAL_AI_CACHE_STATE_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch (error) {
    structuredLog("warn", "ai.local.cache_state_write_failed", error?.message || String(error));
    return false;
  }
}

function configureLocalAiCache(transformers) {
  const defaultCacheKey = String(transformers.env.cacheKey || "");
  const stored = readLocalAiCacheState();
  if (!stored.available || !defaultCacheKey) {
    return { refreshPending: false };
  }

  const state = stored.state || {};
  const cacheKeyPrefix = `${defaultCacheKey}-lumevine-`;
  const storedCacheKey = typeof state.cacheKey === "string" ? state.cacheKey : "";
  const activeCacheKey = storedCacheKey === defaultCacheKey || storedCacheKey.startsWith(cacheKeyPrefix)
    ? storedCacheKey
    : defaultCacheKey;
  const refreshedAt = Number(state.refreshedAt);
  const now = Date.now();
  const refreshDue = !Number.isFinite(refreshedAt)
    || refreshedAt <= 0
    || refreshedAt > now
    || now - refreshedAt >= LOCAL_AI_CACHE_REFRESH_INTERVAL_MS;
  const storedPendingCacheKey = typeof state.pendingCacheKey === "string" ? state.pendingCacheKey : "";
  const existingPendingCacheKey = storedPendingCacheKey.startsWith(cacheKeyPrefix)
    ? storedPendingCacheKey
    : "";

  if (!refreshDue && !existingPendingCacheKey) {
    transformers.env.cacheKey = activeCacheKey;
    return { refreshPending: false };
  }

  const pendingCacheKey = existingPendingCacheKey
    || `${defaultCacheKey}-lumevine-${now}`;
  if (!existingPendingCacheKey && !writeLocalAiCacheState({
    cacheKey: activeCacheKey,
    refreshedAt: Number.isFinite(refreshedAt) && refreshedAt > 0 ? refreshedAt : 0,
    pendingCacheKey
  })) {
    transformers.env.cacheKey = activeCacheKey;
    return { refreshPending: false };
  }

  transformers.env.cacheKey = pendingCacheKey;
  return {
    refreshPending: true,
    previousCacheKey: activeCacheKey,
    pendingCacheKey
  };
}

async function removeCachedLocalAiFiles(cacheKey) {
  if (!cacheKey || typeof caches === "undefined") return;

  try {
    const cache = await caches.open(cacheKey);
    const requests = await cache.keys();
    const modelRequests = requests.filter((request) => getLocalAiCachedFilePath(request));
    await Promise.all(modelRequests.map((request) => cache.delete(request)));
    if (!(await cache.keys()).length) await caches.delete(cacheKey);
  } catch (error) {
    structuredLog("warn", "ai.local.cache_cleanup_failed", error?.message || String(error), {
      model: LOCAL_AI_MODEL_ID
    });
  }
}

async function completeLocalAiCacheRefresh(cachePlan) {
  if (!cachePlan?.refreshPending) return;

  const saved = writeLocalAiCacheState({
    cacheKey: cachePlan.pendingCacheKey,
    refreshedAt: Date.now()
  });
  if (saved && cachePlan.previousCacheKey !== cachePlan.pendingCacheKey) {
    await removeCachedLocalAiFiles(cachePlan.previousCacheKey);
  }
}

function handleLocalAiProgress(progress = {}) {
  const status = String(progress.status || "");
  const file = String(progress.file || "").split(/[?#]/, 1)[0].replace(/^\/+/, "");
  const existingFile = file ? localAiDownloadFiles.get(file) : null;
  const fileProgress = existingFile || {
    loaded: 0,
    total: 0,
    done: false,
    cached: !!localAiCachedFiles?.has(file)
  };
  if (file) {
    if (status === "initiate") {
      fileProgress.loaded = 0;
      fileProgress.total = 0;
      fileProgress.done = false;
    } else {
      const loaded = Number(progress.loaded);
      const total = Number(progress.total);
      if (Number.isFinite(loaded)) fileProgress.loaded = loaded;
      if (Number.isFinite(total)) fileProgress.total = total;
      if (status === "done") fileProgress.done = true;
    }
    localAiDownloadFiles.set(file, fileProgress);
  }

  const files = [...localAiDownloadFiles.values()];
  const completedFiles = files.filter((entry) => entry.done).length;
  const totalFiles = files.length;
  const fileLabel = file.split("/").slice(-2).join("/") || "model files";
  const fileCountMessage = totalFiles
    ? `${completedFiles} of ${totalFiles} files ready`
    : "Preparing model files";
  if (status === "progress_total") {
    const aggregatePercentage = Number(progress.progress);
    if (Number.isFinite(aggregatePercentage)) {
      const boundedPercentage = Math.min(100, Math.max(0, aggregatePercentage));
      setDashboardAiProgress(`Downloading AI model · ${Math.round(boundedPercentage)}%`, boundedPercentage);
    }
    return;
  }
  if (status === "progress") return;

  const message = status === "done"
    ? fileProgress.cached
      ? `Loaded “${fileLabel}” from cache · ${fileCountMessage}`
      : localAiCachedFiles
        ? `Downloaded “${fileLabel}” · ${fileCountMessage}`
        : `Loaded “${fileLabel}” · ${fileCountMessage}`
    : status === "initiate" || status === "download"
      ? fileProgress.cached
        ? `Loading cached AI file “${fileLabel}” · ${fileCountMessage}`
        : localAiCachedFiles
          ? `Downloading “${fileLabel}” · ${fileCountMessage}`
          : `Loading AI file “${fileLabel}” · ${fileCountMessage}`
      : `Loading AI model · ${fileCountMessage}`;
  setDashboardAiProgress(message, localAiLastProgressPercentage);
}

function notifyLocalAiFallbackIfNeeded() {
  if (!localAiFallbackNoticePending) return;
  localAiFallbackNoticePending = false;
  showToast("The on-device model is unavailable, so the built-in assistant is active.");
}

function finishLocalAiReconnectReload() {
  if (firestoreConnectivityOffline || !localAiPipeline) return;
  const wasReconnectPending = localAiReconnectReloadPending;
  localAiReconnectReloadPending = false;
  localAiOfflineMode = false;
  updateOfflineAiBadge();
  if (wasReconnectPending) showToast("Your on-device AI is ready again.");
}

function startLocalAiReconnectReload() {
  localAiReconnectReloadTimer = null;
  if (firestoreConnectivityOffline) {
    localAiReconnectReloadPending = false;
    return;
  }
  if (!auth?.currentUser?.uid || dashboard?.classList.contains("preload-shell")) return;

  if (localAiInitializationPromise) {
    const activeInitialization = localAiInitializationPromise;
    void activeInitialization.then(() => {
      if (firestoreConnectivityOffline) {
        localAiReconnectReloadPending = false;
      } else if (localAiPipeline) {
        finishLocalAiReconnectReload();
      } else {
        startLocalAiReconnectReload();
      }
    });
    return;
  }

  if (localAiPipeline) {
    finishLocalAiReconnectReload();
    return;
  }

  localAiReconnectReloadPending = false;
  void initializeLocalAiModel({ keepOfflineUntilReady: true });
}

function scheduleLocalAiReconnectReload() {
  localAiReconnectReloadPending = true;
  if (localAiReconnectReloadTimer) return;
  localAiReconnectReloadTimer = window.setTimeout(
    startLocalAiReconnectReload,
    LOCAL_AI_RECONNECT_DELAY_MS
  );
}

function initializeLocalAiModel(options = {}) {
  if (firestoreConnectivityOffline) {
    localAiOfflineMode = true;
    updateOfflineAiBadge();
    return Promise.resolve(false);
  }
  if (localAiPipeline) return Promise.resolve(true);
  if (localAiInitializationPromise) {
    return localAiInitializationPromise;
  }

  const keepOfflineUntilReady = options.keepOfflineUntilReady === true || localAiReconnectReloadPending;
  localAiReconnectReloadPending = false;
  localAiFallbackNoticePending = false;
  localAiOfflineMode = keepOfflineUntilReady;
  localAiInitializationFailed = false;
  localAiDownloadFiles.clear();
  localAiCachedFiles = null;
  updateOfflineAiBadge();
  setDashboardAiProgress("Loading the AI engine", 0);
  localAiInitializationPromise = (async () => {
    try {
      const transformers = await import(LOCAL_AI_TRANSFORMERS_URL);
      transformers.env.useBrowserCache = true;
      transformers.env.useWasmCache = true;
      const cachePlan = configureLocalAiCache(transformers);
      localAiCachedFiles = await getCachedLocalAiFiles(transformers.env.cacheKey);

      const modelOptions = {
        dtype: "q4",
        progress_callback: handleLocalAiProgress
      };
      if (typeof navigator !== "undefined" && navigator.gpu) {
        try {
          setDashboardAiProgress("Preparing the on-device model", 0);
          localAiPipeline = await transformers.pipeline(
            "text-generation",
            LOCAL_AI_MODEL_ID,
            { ...modelOptions, device: "webgpu" }
          );
        } catch (error) {
          structuredLog("info", "ai.local.webgpu_unavailable", error?.message || String(error), {
            model: LOCAL_AI_MODEL_ID
          });
        }
      }

      if (!localAiPipeline) {
        setDashboardAiProgress("Preparing the on-device CPU model", 0);
        localAiPipeline = await transformers.pipeline(
          "text-generation",
          LOCAL_AI_MODEL_ID,
          { ...modelOptions, device: "wasm" }
        );
      }

      await completeLocalAiCacheRefresh(cachePlan);

      if (firestoreConnectivityOffline) {
        localAiOfflineMode = true;
        updateOfflineAiBadge();
        return true;
      }

      localAiOfflineMode = false;
      localAiInitializationFailed = false;
      updateOfflineAiBadge();
      setDashboardAiProgress("On-device AI is ready", 100, true);
      if (keepOfflineUntilReady) showToast("Your on-device AI is ready again.");
      return true;
    } catch (error) {
      localAiPipeline = null;
      localAiOfflineMode = true;
      localAiInitializationFailed = true;
      updateOfflineAiBadge();
      localAiFallbackNoticePending = true;
      structuredLog("warn", "ai.local.initialization_failed", error?.message || String(error), {
        model: LOCAL_AI_MODEL_ID
      });
      setDashboardAiProgress("Model unavailable · switching to Offline AI", 100);
      return false;
    } finally {
      localAiInitializationPromise = null;
    }
  })();
  return localAiInitializationPromise;
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (firestoreConnectivityUserId) scheduleFirestoreConnectivityProbe();
  updateOfflineAiBadge();
  if (localAiInitializationPromise && localAiLastProgressMessage) {
    setDashboardAiProgress(localAiLastProgressMessage, localAiLastProgressPercentage);
  } else if (localAiReconnectReloadPending) {
    scheduleLocalAiReconnectReload();
  } else if (
    !localAiPipeline
    && !localAiInitializationFailed
    && !dashboard?.classList.contains("preload-shell")
  ) {
    void initializeLocalAiModel();
  }
});

// Base pools for common quick actions. These are expanded into 100-150
// response variants using `expandAiResponsePool` so replies feel diverse.
const AI_TASK_ADDED_BASE = [
  "✅ Added task: {task}.",
  "Got it — {task} is in your list.",
  "Saved: {task} — nice one.",
  "Task recorded: {task}.",
  "Done — {task} added.",
  "{task} is on your task list.",
  "Noted: {task} — you can tackle it next.",
  "{task} saved — small wins add up.",
  "Added {task} — momentum incoming.",
  "Great choice. {task} is on your list.",
  "Task captured: {task} — you're set.",
  "Alright — {task} is queued in your tasks."
];

const AI_REMINDER_ADDED_BASE = [
  "⏰ Reminder set: {text} in {minutes}.",
  "Reminder scheduled: {text} — due in {minutes}.",
  "Saved reminder: {text} (in {minutes}).",
  "All set: a reminder for {text} is set in {minutes}.",
  "Reminder queued: {text} — {minutes} from now.",
  "Your reminder for '{text}' is on the clock (in {minutes}).",
  "Scheduled: {text} — a reminder is set for {minutes}.",
  "Noted: {text}. A reminder is set for {minutes}.",
  "Reminder added: {text} (in {minutes}).",
  "Set: {text} — reminder will fire in {minutes}."
];

const AI_WATER_LOGGED_BASE = [
  "💧 Logged {amount} cup(s) of water.",
  "Nice — {amount} cup(s) added to your water log.",
  "Hydration recorded: {amount} cup(s).",
  "Got it — {amount} cup(s) logged.",
  "{amount} cup(s) saved to your hydration for today.",
  "Water logged: {amount} cup(s). Keep it up.",
  "Recorded {amount} cup(s) — you hydrated.",
  "Added {amount} cup(s) to your water intake.",
  "{amount} cup(s) of water saved.",
  "Hydration update: {amount} cup(s) logged."
];

const AI_GREETING_BASE = [
  "Hey", "Hi", "Hello", "Yo", "Hiya", "Howdy", "Greetings"
];

// Rich greeting templates (use placeholders: {name}, {score}, {pending}, {waterStatus}, {timeOfDay})
const AI_GREETING_FULL_BASE = [
  "Hey {name}! How are you doing? 😊",
  "Hi {name}, how’s your day going? 😊",
  "Hello {name}! How are things? 😊",
  "Hey {name}, good to see you. How’s it going? 😊",
  "Hi {name}! How are you feeling today? 😊",
  "Hello {name}, how have you been? 😊",
  "Hey {name}! What’s new with you? 😊",
  "Hi {name}, how’s everything going? 😊"
];

const AI_GREETING_FULL_POOL = expandAiResponsePool(AI_GREETING_FULL_BASE, {
  min: AI_GREETING_FULL_BASE.length,
  max: AI_GREETING_FULL_BASE.length,
  frames: [(text) => text]
});
const AI_CASUAL_POSITIVE_POOL = [
  "Nice 😄 Love to hear it. What are you up to?",
  "That’s good news. What’s been going well?",
  "Glad to hear it 🙂 What are you getting into today?",
  "Nice. I’m here—what do you feel like talking about?",
  "Good stuff 😄 Want to chat, brainstorm, or just hang out here?"
];
const AI_CASUAL_NEUTRAL_POOL = [
  "Got it. Tell me more.",
  "Got it. What would you like to talk about?",
  "Okay, I’m with you. What’s on your mind?",
  "Fair enough. Where do you want to take this?",
  "I hear you. Want to talk it out or keep it light?"
];
const AI_JOKE_POOL = [
  "I told my computer I needed a break. Now it won’t stop sending me vacation ads.",
  "Why did the scarecrow win an award? Because he was outstanding in his field.",
  "I only know 25 letters of the alphabet. I don’t know y.",
  "Why don’t scientists trust atoms? Because they make up everything.",
  "I tried to catch fog yesterday. Mist.",
  "What do you call fake spaghetti? An impasta.",
  "I used to be addicted to the hokey pokey, but I turned myself around.",
  "Why did the bicycle fall over? It was two-tired.",
  "I asked the librarian if the library had books on paranoia. She whispered, “They’re right behind you.”",
  "I’m reading a book about anti-gravity. It’s impossible to put down."
];
const AI_WEIRD_FACT_POOL = [
  "A day on Venus is longer than its year: Venus takes longer to rotate once than to orbit the Sun.",
  "Octopuses have three hearts, and two of them stop beating while they swim.",
  "The Eiffel Tower can grow a little taller in hot weather as its metal expands.",
  "Wombat droppings are cube-shaped.",
  "Some turtles can absorb oxygen through specialized tissues near their tails while underwater."
];
const AI_RANDOM_CHALLENGE_POOL = [
  "Pick an ordinary object near you and invent the most dramatic possible title for its autobiography.",
  "Look around and find something you have never noticed before. Give it a name like it belongs in a fantasy novel.",
  "Make up a 10-second advert for the nearest object, as if it were the most luxurious product in the world.",
  "Choose two nearby objects and invent a completely implausible story about how they met.",
  "Draw a tiny creature using only circles and give it a very serious job title."
];
const AI_CASUAL_POSITIVE_REPLIES = expandAiResponsePool(AI_CASUAL_POSITIVE_POOL, { min: 12, max: 32, frames: [(text) => text] });
const AI_CASUAL_NEUTRAL_REPLIES = expandAiResponsePool(AI_CASUAL_NEUTRAL_POOL, { min: 12, max: 32, frames: [(text) => text] });
const AI_JOKE_REPLIES = expandAiResponsePool(AI_JOKE_POOL, { min: AI_JOKE_POOL.length, max: AI_JOKE_POOL.length, frames: [(text) => text] });
const AI_BYE_BASE = [
  "See you later, {name}!",
  "Bye for now, {name}!",
  "Talk soon, {name}.",
  "Take care, {name}!",
  "Have a good one, {name}!",
  "Catch you later, {name}!",
  "Goodbye, {name}!",
  "See you next time, {name}!"
];
const AI_BYE_POOL = expandAiResponsePool(AI_BYE_BASE, {
  min: AI_BYE_BASE.length,
  max: AI_BYE_BASE.length,
  frames: [(text) => text]
});

// Expand pools to target 100-150 variants for diverse replies
const AI_TASK_ADDED_POOL = expandAiResponsePool(AI_TASK_ADDED_BASE, { min: AI_RESPONSE_VARIANT_MIN, max: AI_RESPONSE_VARIANT_MAX, frames: AI_TASK_RESPONSE_FRAMES });
const AI_REMINDER_ADDED_POOL = expandAiResponsePool(AI_REMINDER_ADDED_BASE, { min: AI_RESPONSE_VARIANT_MIN, max: AI_RESPONSE_VARIANT_MAX, frames: AI_REMINDER_RESPONSE_FRAMES });
const AI_WATER_LOGGED_POOL = expandAiResponsePool(AI_WATER_LOGGED_BASE, { min: AI_RESPONSE_VARIANT_MIN, max: AI_RESPONSE_VARIANT_MAX, frames: AI_WATER_RESPONSE_FRAMES });
const AI_GREETING_POOL = expandAiResponsePool(AI_GREETING_BASE, { min: AI_RESPONSE_VARIANT_MIN, max: AI_RESPONSE_VARIANT_MAX });
const AI_COMMAND_HELP_POOL = expandAiResponsePool(AI_COMMAND_HELP_BASE, { min: 8, max: 48 });
const AI_INTENT_CLARIFY_POOL = expandAiResponsePool(AI_INTENT_CLARIFY_BASE, { min: 8, max: 48 });
const AI_IDENTITY_POOL = expandAiResponsePool(AI_IDENTITY_BASE, { min: 8, max: 48 });
const AI_CAPABILITIES_POOL = expandAiResponsePool(AI_CAPABILITIES_BASE, { min: 8, max: 48 });
const AI_FALLBACK_POOL = expandAiResponsePool(AI_FALLBACK_BASE, { min: 12, max: 64 });
const AI_LOW_EMOTION_POOL = expandAiResponsePool(AI_LOW_EMOTION_BASE, { min: 10, max: 48 });
const AI_ABUSE_COOLDOWN_POOL = expandAiResponsePool(AI_ABUSE_COOLDOWN_BASE, { min: 6, max: 24 });

const AI_BENEFIT_PLAN_OPENERS = [
  "Here’s one way to make today feel a little easier:",
  "A few small ideas for today:",
  "You might start with this:",
  "Here are a few options to try:",
  "If it helps, take these one at a time:"
];

const AI_STRATEGIC_RESPONSE_BASE = [
  `Here’s a simple place to start, {name}:
- {plan0}
- {plan1}
- {plan2}
- {plan3}{goalLine}{why}`,
  `{name}, you could try this:
- {plan0}
- {plan1}
- {plan2}
- {plan3}{goalLine}{why}`,
  `A few things that may help today:
- {plan0}
- {plan1}
- {plan2}
- {plan3}{goalLine}{why}`,
  `Let’s keep it simple:
- {plan0}
- {plan1}
- {plan2}
- {plan3}{goalLine}{why}`,
  `If it helps, take these one at a time:
- {plan0}
- {plan1}
- {plan2}
- {plan3}{goalLine}{why}`
];

const AI_STRATEGIC_RESPONSE_POOL = expandAiResponsePool(AI_STRATEGIC_RESPONSE_BASE, { min: AI_RESPONSE_VARIANT_MIN, max: AI_RESPONSE_VARIANT_MAX });

const AI_DETAILED_EMOTION_RESPONSES_BASE = {
  angry: [
    "Pause 60 seconds first: unclench jaw, slow exhale, then do one tiny controlled action: {step}",
    "Channel the anger into structure: 3 deep breaths, water, then {step}",
    "Use anger as signal, not steering wheel: reset body first, then {step}",
    "Fast de-escalation: shoulders down, long exhale, then one focused move: {step}",
    "You need control, not force: calm your body for 1 minute, then {step}",
    "Rage-proof sequence: breathe out longer than in, drink water, then {step}",
    "Protect decisions while angry: wait 2 minutes, then do {step}",
    "Convert intensity into output: start a timer and do {step}",
    "Reset first, act second: 6 breaths, water, then {step}",
    "Keep this clean: no arguing now, just execute {step}",
    "Anger spike protocol: pause, breathe, then take this action: {step}",
    "Do not react yet. Regulate first, then run {step}",
    "Minute 1 calm, minute 2 action: {step}",
    "Ground your body, then ship one win: {step}",
    "Take control quickly: breathing reset, hydration, then {step}"
  ],
  anxious: [
    "Anxiety reset: 4-4-6 breathing for 6 rounds, then {step}",
    "Shrink uncertainty: do one concrete move now -> {step}",
    "When anxious, make scope smaller: {step}",
    "You are safe to go small: breathe, hydrate, then {step}",
    "Stop forecasting everything. Complete this one action: {step}",
    "Nervous system first: long exhale, then {step}",
    "Reduce mental load now: write next step, then execute {step}",
    "Anxiety hates clarity. Give it clarity: {step}",
    "Calm + action pairing: one breath cycle, one sip, then {step}",
    "No overthinking for 10 minutes. Just do {step}",
    "Anchor yourself in one controllable move: {step}",
    "Body calm, task small, momentum on: {step}",
    "Micro-plan now: breathe, water, {step}",
    "Pull attention from fear to execution: {step}",
    "Keep it simple under anxiety: start {step} for 10 minutes"
  ],
  overwhelmed: [
    "Overwhelm protocol: cut scope to one small task -> {step}",
    "Too much at once. Do this only: {step}",
    "Clear overload fast: breathe, pick one lane, run {step}",
    "When overloaded, sequence beats intensity. Start {step}",
    "Single-thread mode: ignore everything else and do {step}",
    "Break the freeze with one simple action: {step}",
    "Reduce pressure by shrinking target: {step}",
    "You do not need full plan now, just {step}",
    "Stabilize first, then act once: {step}",
    "Choose one thing and finish it: {step}",
    "Overwhelm exits through execution. Begin {step}",
    "Your only job for 10 minutes: {step}",
    "Keep the bar low but real: {step}",
    "One clear lane now: {step}",
    "Drop complexity. Run this: {step}"
  ],
  stressed: [
    "Stress reset: 60 seconds breathing, then {step}",
    "Lower stress load with one decisive move: {step}",
    "Stress management now: hydrate, exhale, execute {step}",
    "Treat stress like signal to simplify: {step}",
    "Regulate first, produce second: {step}",
    "Get back in control with this next action: {step}",
    "Fast stress breaker: breathe, water, then {step}",
    "Keep your pace steady: start {step}",
    "Stress gets smaller when action gets clearer: {step}",
    "One focused sprint now: {step}",
    "Use a 10-minute timer and run {step}",
    "Prevent spiral: do {step} immediately",
    "Pressure down, clarity up: execute {step}",
    "Small execution beats stress loops: {step}",
    "Reset body and finish this move: {step}"
  ],
  sad: [
    "Go very gentle: one glass of water, then {step}",
    "Low mood day plan: tiny action first -> {step}",
    "Be kind and concrete: start {step}",
    "No pressure for big wins; do this small win: {step}",
    "Stability before intensity: breathe, then {step}",
    "Mood support through momentum: {step}",
    "Tiny progress is enough right now: {step}",
    "Hold a soft pace and complete {step}",
    "You only need one doable action now: {step}",
    "A small completion can lift mood. Try {step}",
    "Today is about gentle consistency: {step}",
    "Keep the task lightweight: {step}",
    "One calm win now: {step}",
    "Mood first, performance second: do {step}",
    "Stabilize with one micro-action: {step}"
  ],
  drained: [
    "Energy is low, so use micro-steps: {step}",
    "Do the smallest useful version now: {step}",
    "Protect energy: hydrate and run {step}",
    "Low battery mode: 10-minute action -> {step}",
    "Keep effort minimal but real: {step}",
    "You do not need intensity, just consistency: {step}",
    "Recover momentum with a short move: {step}",
    "Exhaustion plan: pause, breathe, then {step}",
    "Use a soft start: {step}",
    "Energy-saving execution: {step}",
    "Do one low-friction action now: {step}",
    "Stabilize and continue gently with {step}",
    "When drained, finish one tiny task: {step}",
    "Pick the easiest win and do it: {step}",
    "Small action, real progress: {step}"
  ],
  positive: [
    "Great momentum. Lock it in with: {step}",
    "Energy is high, convert it now: {step}",
    "Perfect time to stack a win: {step}",
    "Use this motivation while it is hot: {step}",
    "If keeping a rhythm feels good, you could try: {step}",
    "Strong state. Make it tangible: {step}",
    "Momentum move: {step}",
    "Capitalize on this energy: {step}",
    "Great vibe. Ship one visible action: {step}",
    "Hold the rhythm and do {step}",
    "Turn motivation into result: {step}",
    "Nice energy. Keep it practical: {step}",
    "Now is the window. Execute {step}",
    "Good state detected. Next move: {step}",
    "Keep the upward trend by doing {step}"
  ],
  neutral: [
    "Quick progress move: {step}",
    "Stable state. Best next action: {step}",
    "Keep it simple and do {step}",
    "One practical step now: {step}",
    "Use this steady state for {step}",
    "Execution now: {step}",
    "Small but meaningful move: {step}",
    "Keep momentum clean: {step}",
    "Action first: {step}",
    "You are ready for this: {step}",
    "Next concrete step: {step}",
    "Stay consistent and do {step}",
    "Use 10 focused minutes on {step}",
    "Low-friction progress: {step}",
    "Best move right now: {step}"
  ]
};

const AI_DETAILED_EMOTION_RESPONSES = Object.fromEntries(
  Object.entries(AI_DETAILED_EMOTION_RESPONSES_BASE).map(([emotion, responses]) => [
    emotion,
    expandAiResponsePool(responses, {
      min: AI_RESPONSE_VARIANT_MIN,
      max: AI_RESPONSE_VARIANT_MAX
    })
  ])
);

function buildEmotionSupportResponse(detailedEmotion, coachingMoves = [], options = {}) {
  const supportedEmotions = new Set([
    "angry", "anxious", "overwhelmed", "stressed", "sad", "drained", "positive"
  ]);
  const safeEmotion = supportedEmotions.has(detailedEmotion) ? detailedEmotion : "neutral";
  const topMove = String(coachingMoves?.[0] || "Choose one small, comfortable action that fits what you need.");
  const opening = {
    angry: "That sounds frustrating.",
    anxious: "That sounds unsettling.",
    overwhelmed: "That sounds like a lot to hold at once.",
    stressed: "I'm sorry things feel stressful right now.",
    sad: "I'm sorry you're feeling low.",
    drained: "It sounds like your energy is running low.",
    positive: "I'm glad there's a good moment here.",
    neutral: "One practical option, if it fits:"
  }[safeEmotion];
  const supportNote = ["anxious", "overwhelmed", "stressed", "sad", "drained"].includes(safeEmotion)
    ? " If this keeps weighing on you or makes daily life difficult, reaching out to someone you trust or a healthcare professional is an option."
    : "";
  const response = `${opening} ${topMove}${supportNote}`;
  if (options.short) return response;
  return `${response} You can skip it or tell me what kind of support would fit better.`;
}

function buildDeviceLocalDateReply() {
  const now = new Date();
  const dayName = new Intl.DateTimeFormat(undefined, { weekday: "long" }).format(now);
  const dateLabel = new Intl.DateTimeFormat(undefined, {
    month: "long",
    day: "numeric",
    year: "numeric"
  }).format(now);
  const timeLabel = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit"
  }).format(now);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "local timezone";
  return `Today is ${dayName}, ${dateLabel}. Local time is ${timeLabel} (${timezone}).`;
}

function getTimeOfDayGreeting(dateValue = getServerNowDate(), timeZone = userTimeZone) {
  const now = toDateSafe(dateValue) || getServerNowDate();
  let hour = now.getHours();

  try {
    const resolvedTimeZone = String(timeZone || "").trim();
    const formatter = resolvedTimeZone && resolvedTimeZone !== "local"
      ? new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: resolvedTimeZone })
      : new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false });
    const hourPart = formatter.formatToParts(now).find((part) => part.type === "hour")?.value;
    const parsedHour = Number(hourPart);
    if (Number.isFinite(parsedHour)) hour = parsedHour;
  } catch (_) {
    // Fallback uses Date#getHours above.
  }

  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  if (hour < 21) return "Good evening";
  return "Good night";
}

function classifyIntent(input) {
  const msg = normalizeLocalIntentText(input);
  const hasAdviceHistory = Array.isArray(aiSessionState?.lastAdvice) && aiSessionState.lastAdvice.length > 0;

  const intents = [
    { key: "greeting", score: /\b(hi|hello|hey|yo|hola)\b/.test(msg) ? 0.95 : 0 },
    { key: "smalltalk-casual", score: /^(?:sup|wassup|wsg)$/.test(msg) ? 0.999 : (/\b(lol|lmao|rofl|ikr|fr|frfr|omg|sup|wassup|wsg|bro|bruh|brb|ttyl|rn|haha+|hehe+)\b/.test(msg) ? 0.965 : 0) },
    { key: "bored", score: /\b(i\s*am\s*)?bored\b|nothing\s+to\s+do|boring|i do not know\s+what\s+to\s+do/.test(msg) ? 0.97 : 0 },
    { key: "routine-missed", score: /\b(?:miss(?:ed|ing)?|skipped|forgot|fell behind on|did(?: not|n't)\s+(?:do|follow))\b[\s\S]{0,30}\b(?:routine|schedule|plan|step|activity)\b|\b(?:routine|schedule|plan)\b[\s\S]{0,24}\b(?:miss(?:ed|ing)?|skipped|forgot)\b/.test(msg) ? 0.975 : 0 },
    { key: "celebrate", score: /\b(yay+|woo+|let'?s\s+go|nice+|awesome+)\b/.test(msg) ? 0.955 : 0 },
    { key: "smalltalk-health", score: /\b(how are you|how are u|how's it going|how you doing|how r you|hru)\b/.test(msg) ? 0.98 : 0 },
    { key: "smalltalk-activity", score: /\b(what are you doing|what are u doing|wyd|wyd rn|what you doing|what you up to)\b/.test(msg) ? 0.97 : 0 },
    {
      key: "date-local",
      score: /\b(what(?:['’]s|s| is)\s+(?:the\s+)?(?:day|date|time)(?:\s+is)?(?:\s+it)?(?:\s+today)?|what\s+day\s+is\s+it|what\s+date\s+is\s+it|what\s+time\s+is\s+it|today(?:['’]s)?\s+(?:day|date)|which\s+(?:day|date)\s+is\s+it|day\s*\/\s*date\b|(?:current|local)\s+time|time\s+now|(?:tell|show)\s+me\s+(?:the\s+)?time)\b/.test(msg)
        ? 0.995
        : 0
    },
    { key: "emotional-personal", score: /\b(i feel|i am feeling|feeling very|feeling really)\b.*\b(stuck|low|sad|angry|frustrated|lonely|empty|hopeless|scared|anxious|overwhelmed|lost|confused|unmotivated|drained)\b/.test(msg) ? 0.985 : 0 },
    { key: "identity", score: /who are you|what are you|your name|are you ai|are you real/.test(msg) ? 0.94 : 0 },
    { key: "analysis", score: /analyze|analysis|report|conclude|insight|summary|score|pattern|patterns|trend/.test(msg) ? 0.93 : 0 },
    { key: "plan", score: /plan|today|what should i do/.test(msg) ? 0.92 : 0 },
    { key: "decision", score: /decide|choose|which should i|best option|priority|first/.test(msg) ? 0.925 : 0 },
    { key: "why", score: /why|reason|because|explain|what caused/.test(msg) ? 0.915 : 0 },
    { key: "optimize", score: /optimize|improve faster|maximize|best strategy|upgrade/.test(msg) ? 0.905 : 0 },
    { key: "stress", score: /stress|anxious|anxiety|overwhelm|panic|sad|depressed|down/.test(msg) ? 0.91 : 0 },
    { key: "sleep", score: /sleep|tired|exhausted|fatigue|insomnia/.test(msg) ? 0.9 : 0 },
    { key: "water", score: /water|hydrate|hydration|thirsty/.test(msg) ? 0.89 : 0 },
    { key: "productivity", score: /task|focus|productivity|procrastin|work|study/.test(msg) ? 0.88 : 0 },
    { key: "gratitude", score: /gratitude|thankful|grateful/.test(msg) ? 0.87 : 0 },
    { key: "capabilities", score: /help|what can you do|features|assist|commands/.test(msg) ? 0.86 : 0 },
    { key: "followup", score: /\b(and then|then what|what next|next step|continue|go deeper|do it|that one|same one|next one|step\s*\d+|option\s*\d+|yes|sure|okay|ok)\b/.test(msg) ? 0.9 : 0 },
    { key: "joke", score: /\b(joke|make me laugh|funny|humou?r|something hilarious)\b/.test(msg) ? 0.96 : 0 },
    {
      key: "thanks",
      score: (() => {
        const hasThanks = /\b(thanks+|thank\s+you|thx|ty|tysm|appreciate(?:\s+it|\s+you)?)\b/.test(msg);
        if (!hasThanks) return 0;
        const tokenCount = tokenizeText(msg).length;
        return tokenCount <= 10 ? 0.99 : 0.9;
      })()
    },
    { key: "bye", score: /\b(bye|goodbye|see you|cya|gn|good night)\b/.test(msg) ? 0.82 : 0 }
  ].map((entry) => {
    const templateScore = getTemplateIntentScore(msg, entry.key);
    let boostedScore = Math.min(0.995, entry.score + (templateScore * 0.35));

    if (entry.key === "followup" && hasAdviceHistory) {
      const tokenCount = tokenizeText(msg).length;
      if (tokenCount <= 7 && /\b(do it|that|same|next|continue|step|option|yes|sure|ok|okay)\b/.test(msg)) {
        boostedScore = Math.max(boostedScore, 0.975);
      }
    }

    return { ...entry, score: boostedScore };
  });

  const sorted = intents.sort((a, b) => b.score - a.score);
  const best = sorted[0];
  const second = sorted[1] || { key: "fallback", score: 0 };
  if (!best || best.score < 0.5) {
    return {
      key: "fallback",
      confidence: 0,
      secondaryKey: second.key || "fallback",
      secondaryConfidence: Number(second.score) || 0,
      ambiguous: true
    };
  }

  const confidenceGap = Number(best.score) - Number(second.score || 0);
  const ambiguous = best.key !== "followup"
    && best.score < AI_CLARIFY_INTENT_THRESHOLD
    && confidenceGap < 0.08;

  return {
    key: best.key,
    confidence: best.score,
    secondaryKey: second.key || "fallback",
    secondaryConfidence: Number(second.score) || 0,
    ambiguous
  };
}

function getIntentLabel(intentKey) {
  const labels = {
    greeting: "chat",
    "smalltalk-casual": "casual chat",
    "smalltalk-health": "status check",
    "smalltalk-activity": "status check",
    "date-local": "date/time",
    bored: "anti-bored ideas",
    celebrate: "motivation",
    "emotional-personal": "emotional support",
    analysis: "quick analysis",
    plan: "quick plan",
    decision: "decision help",
    why: "explain why",
    optimize: "optimization",
    stress: "stress reset",
    sleep: "sleep help",
    water: "water help",
    productivity: "productivity",
    gratitude: "gratitude",
    capabilities: "commands",
    "routine-missed": "routine support",
    followup: "follow-up",
    joke: "joke",
    thanks: "reply",
    bye: "sign off",
    fallback: "quick help"
  };
  return labels[intentKey] || "quick help";
}

function shouldAskIntentClarification(intentInfo, rawInput) {
  if (!AI_CASUAL_MODE) return false;
  if (!intentInfo) return true;
  const text = normalizeLocalIntentText(rawInput);
  if (!text) return false;

  if (intentInfo.key === "fallback") return true;
  if (!intentInfo.ambiguous) return false;

  const tokenCount = tokenizeText(text).length;
  if (tokenCount > 16) return false;
  if (/\b(help|what can you do|commands)\b/.test(text)) return false;
  return true;
}

function buildIntentClarificationMessage(intentInfo) {
  const first = getIntentLabel(intentInfo?.key || "fallback");
  const second = getIntentLabel(intentInfo?.secondaryKey || "plan");
  const template = pickNonRepeatingVariant(AI_INTENT_CLARIFY_POOL, "intent_clarify")
    || AI_INTENT_CLARIFY_BASE[0];
  return template
    .replaceAll("{first}", first)
    .replaceAll("{second}", second);
}

function buildAdaptiveTone(userEmotion, turnCount) {
  if (userEmotion === "low") return "supportive";
  if (turnCount > 8) return "compact";
  return "energetic";
}

function getAiModePreset() {
  return AI_MODE_PRESETS[aiReasoningMode] || AI_MODE_PRESETS.balanced;
}

function setAiMode(nextMode) {
  const normalized = String(nextMode || "").toLowerCase().trim();
  if (!AI_MODE_PRESETS[normalized]) return false;
  aiReasoningMode = normalized;
  return true;
}

function parseModeFromInput(input) {
  const match = String(input || "").toLowerCase().match(/(?:mode|style)\s*(?:to)?\s*(ultra|balanced|coach|strict|creative)/);
  return match?.[1] || null;
}

function cleanLocalAiContext(value, maxLength = 500) {
  return String(value || "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/p>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

const LOCAL_AI_CONTEXT_STOP_WORDS = new Set(
  "a about after again all also am an and any are as at be because been before being but by can could did do does doing for from get give go had has have having he her here him his how i if in into is it its just let like make may me might more most my of on one or our out please same say she should so some tell than that the their them then there these they this those through to up us use was we were what when where which who why will with would you your okay ok yeah yes yep no nope thing things item items stuff option options first second next another continue elaborating elaborate explain help helpful support advice suggest suggestion suggestions recommend recommendations think want wants wanted need needs looking look find idea ideas best good great try trying daily today wellness routine activities activity step steps personal answer question relevant related start feel feeling comfortable choice choose"
    .split(" ")
);

function getLocalAiTopicTokens(value) {
  const words = String(value || "")
    .replace(/<[^>]*>/g, " ")
    .toLowerCase()
    .match(/[a-z0-9]+/g) || [];
  const tokens = new Set();
  words.forEach((word) => {
    let token = word;
    if (token.length > 5 && token.endsWith("ing")) token = token.slice(0, -3);
    else if (token.length > 5 && token.endsWith("ed")) token = token.slice(0, -2);
    else if (token.length > 4 && token.endsWith("s")) token = token.slice(0, -1);
    if (token.length >= 3 && !LOCAL_AI_CONTEXT_STOP_WORDS.has(word)) tokens.add(token);
  });
  return tokens;
}

function getRelevantLocalAiConversation(input, memoryPairs) {
  const pairs = Array.isArray(memoryPairs) ? memoryPairs.slice(-4) : [];
  if (!pairs.length) return [];

  const normalizedInput = String(input || "").toLowerCase();
  const startsWithGreeting = /^\s*(?:hi|hey|hello|good morning|good afternoon|good evening)\b/i.test(normalizedInput);
  const explicitlyContinuesContext = /\b(?:continue|again|same|earlier|previous|remind|discussed|what about|how about)\b/i.test(normalizedInput);
  if (startsWithGreeting && !explicitlyContinuesContext) return [];

  if (/\b(?:new topic|different (?:topic|question)|separate (?:topic|question)|switch(?:ing)? topics?|moving on|unrelated|by the way|anyway|now (?:let'?s\s+)?(?:talk|discuss|ask|about)|(?:first|second|another|next)\s+(?:about|on|regarding))\b/.test(normalizedInput)) {
    return [];
  }

  const currentTokens = getLocalAiTopicTokens(input);
  const isExplicitContinuation = /\b(?:it|this|that|these|those|them|same|earlier|previous|continue|again|more|why|how so|which one|what about|how about|tell me more|go on)\b/i.test(normalizedInput);
  if (!currentTokens.size) {
    const isContextDependent = /\b(?:it|this|that|these|those|them|same|first|second|next|continue|again|more|why|how so|which one|what about that|tell me more|go on|yes|yeah|yep|no|nope|okay|ok|sure)\b/.test(normalizedInput);
    if (isContextDependent && !/\b(?:how are you|how about you|what about you|and you)\b/.test(normalizedInput)) {
      return [pairs[pairs.length - 1]];
    }
    return [];
  }

  let bestPair = null;
  let bestScore = 0;
  for (let index = pairs.length - 1; index >= 0; index -= 1) {
    const pair = pairs[index];
    const previousTokens = getLocalAiTopicTokens(`${pair?.user || ""} ${pair?.ai || ""}`);
    const overlap = [...currentTokens].filter((token) => previousTokens.has(token)).length;
    const score = overlap / currentTokens.size;
    if ((overlap >= 2 || (isExplicitContinuation && overlap > 0)) && score >= 0.3 && score > bestScore) {
      bestPair = pair;
      bestScore = score;
    }
  }
  return bestPair ? [bestPair] : [];
}

function buildLocalAiMessages(input, mathResult = null) {
  const messages = [];
  if (mathResult) {
    messages.push({
      role: "system",
      content: `Solve the user's arithmetic request. A trusted local calculation for ${mathResult.expression} is ${mathResult.result}. Use that exact result, explain briefly if useful, and end with the numeric answer ${mathResult.result}.`
    });
  }
  const recentPairs = getRelevantLocalAiConversation(input, aiSessionState.memoryPairs);
  recentPairs.forEach((pair) => {
    const previousUser = cleanLocalAiContext(pair?.user, 500);
    const previousAssistant = cleanLocalAiContext(pair?.ai, 700);
    if (previousUser) messages.push({ role: "user", content: previousUser });
    if (previousAssistant) messages.push({ role: "assistant", content: previousAssistant });
  });
  messages.push({ role: "user", content: cleanLocalAiContext(input, 1800) });
  return messages;
}

async function generateLocalAiResponse(input, mathResult = null) {
  if (
    !localAiPipeline
    || localAiOfflineMode
    || firestoreConnectivityOffline
  ) return "";
  try {
    const result = await localAiPipeline(buildLocalAiMessages(input, mathResult), {
      max_new_tokens: 512,
      do_sample: true,
      temperature: 0.1,
      top_k: 50,
      repetition_penalty: 1.05
    });
    if (localAiOfflineMode || firestoreConnectivityOffline) {
      return "";
    }
    const generated = Array.isArray(result)
      ? result[0]?.generated_text
      : result?.generated_text;
    const assistantMessage = Array.isArray(generated)
      ? [...generated].reverse().find((message) => message?.role === "assistant" && message?.content)
      : null;
    const generatedText = assistantMessage?.content || (typeof generated === "string" ? generated : "");
    let response = cleanLocalAiContext(generatedText, 6000)
      .replace(/^\s*assistant\s*:\s*/i, "")
      .trim();
    response = response.replace(
      /^\s*(?:in other words|to say it (?:a little )?differently|to put it another way|put another way|said differently|to rephrase|in simpler terms)\b[^.!?]*[.!?]?\s*/i,
      ""
    ).trim();
    if (!response || normalizeLocalIntentText(response) === normalizeLocalIntentText(input)) return "";
    if (mathResult) {
      const numericTokens = response.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) || [];
      const generatedResult = Number(numericTokens[numericTokens.length - 1]);
      if (!Number.isFinite(generatedResult) || generatedResult !== mathResult.result) return "";
    }
    return response;
  } catch (error) {
    localAiPipeline = null;
    localAiFallbackNoticePending = true;
    structuredLog("warn", "ai.local.inference_failed", error?.message || String(error), {
      model: LOCAL_AI_MODEL_ID
    });
    notifyLocalAiFallbackIfNeeded();
    return "";
  }
}

function getMemorySummary() {
  const { goal, likes, dislikes } = aiSessionState.userFacts;
  const lines = [];
  if (goal) lines.push(`Goal: ${goal}`);
  if (likes.length) lines.push(`Likes: ${likes.slice(-3).join(", ")}`);
  if (dislikes.length) lines.push(`Dislikes: ${dislikes.slice(-3).join(", ")}`);
  if (!lines.length) return "No remembered user facts yet.";
  return lines.join(" | ");
}

function parseCompareRequest(input) {
  const text = String(input || "").trim();
  const versusMatch = text.match(/(.+?)\s+(?:vs|versus|or)\s+(.+)/i);
  if (!versusMatch) return null;
  const left = versusMatch[1].replace(/^(compare|difference between|choose between)\s+/i, "").trim();
  const right = versusMatch[2].trim();
  if (!left || !right) return null;
  if (left.length > 60 || right.length > 60) return null;
  return { left, right };
}

function buildComparisonResponse(left, right) {
  return {
    summary: `If your priority is fast execution today, choose the option with lower setup friction right now.`,
    prosLeft: [
      `${left} may be easier to start immediately.`,
      `${left} can create quicker momentum if you’re low on energy.`,
      `${left} likely has lower cognitive overhead.`
    ],
    prosRight: [
      `${right} may provide stronger long-term upside.`,
      `${right} can improve skill depth if sustained consistently.`,
      `${right} might align better if your energy is high right now.`
    ],
    decisionRule: "Decision rule: choose the option that fits your priorities and capacity today; it is okay to pause before deciding."
  };
}

function buildModeAwarePrefix(tone) {
  return "";
}

function getRequestedAdviceIndex(inputText, adviceLength) {
  const text = normalizeLocalIntentText(inputText);
  if (!adviceLength || adviceLength <= 0) return 0;

  const numbered = text.match(/(?:step|option|point|number|#)\s*(\d+)/i);
  if (numbered?.[1]) {
    const index = Math.max(0, Math.min(adviceLength - 1, Number(numbered[1]) - 1));
    return Number.isFinite(index) ? index : 0;
  }

  if (/\b(last|final)\b/.test(text)) return adviceLength - 1;
  if (/\b(next|another)\b/.test(text)) return Math.min(adviceLength - 1, 1);
  if (/\b(second|2nd)\b/.test(text)) return Math.min(adviceLength - 1, 1);
  if (/\b(third|3rd)\b/.test(text)) return Math.min(adviceLength - 1, 2);
  return 0;
}

function buildLocalFollowupResponse(inputText) {
  const advice = Array.isArray(aiSessionState.lastAdvice) ? aiSessionState.lastAdvice.filter(Boolean) : [];
  if (!advice.length) return null;

  const text = normalizeLocalIntentText(inputText);
  const hasFollowupCue = /\b(do it|do this|that one|same one|next|continue|go on|step|option|yes|sure|okay|ok)\b/.test(text);
  if (!hasFollowupCue) return null;

  const selectedIndex = getRequestedAdviceIndex(text, advice.length);
  const selected = String(advice[selectedIndex] || advice[0] || "").trim();
  if (!selected) return null;

  const total = advice.length;
  return {
    lastIntent: "followup",
    advice,
    response: `Nice, let’s do this now: ${selected}${total > 1 ? ` (step ${selectedIndex + 1}/${total})` : ""}`,
    isHtml: false
  };
}

function buildBoredFollowupResponse(inputText) {
  const text = normalizeLocalIntentText(inputText);
  const lastIntent = String(aiSessionState.lastIntent || "");
  const asksForMoreOptions = /\b(?:other options|more options|something else|different options)\b/.test(text);

  if (lastIntent === "bored-game-number") {
    if (asksForMoreOptions) {
      aiSessionState.lastIntent = "bored";
      return "Pick one: joke, weird fact, mini game, or random challenge.";
    }
    const guessMatch = text.match(/\b(?:guess\s*)?([1-9]|10)\b/);
    if (guessMatch) {
      const guess = Number(guessMatch[1]);
      if (guess === aiSessionState.boredGameNumber) {
        aiSessionState.lastIntent = "bored";
        aiSessionState.boredGameNumber = null;
        return "You got it! Want another round, or pick a joke, weird fact, or random challenge?";
      }
      return `${guess < aiSessionState.boredGameNumber ? "Higher" : "Lower"} — guess again, or say “other options” to switch.`;
    }
  }

  if (lastIntent !== "bored") return null;
  if (asksForMoreOptions || /\b(?:options|what else|something different)\b/.test(text)) {
    return "Pick one: joke, weird fact, mini game, or random challenge.";
  }
  if (/\b(?:joke|make me laugh|funny)\b/.test(text)) {
    aiSessionState.lastIntent = "joke";
    return pickNonRepeatingVariant(AI_JOKE_REPLIES, "joke")
      || "Why did the scarecrow win an award? Because he was outstanding in his field.";
  }
  if (/\b(?:weird fact|random fact|fact)\b/.test(text)) {
    aiSessionState.lastIntent = "bored-fact";
    return pickNonRepeatingVariant(AI_WEIRD_FACT_POOL, "bored_fact")
      || AI_WEIRD_FACT_POOL[0];
  }
  if (/\b(?:random challenge|challenge)\b/.test(text)) {
    aiSessionState.lastIntent = "bored-challenge";
    return pickNonRepeatingVariant(AI_RANDOM_CHALLENGE_POOL, "bored_challenge")
      || AI_RANDOM_CHALLENGE_POOL[0];
  }
  if (/\b(?:mini game|game|play something)\b/.test(text)) {
    aiSessionState.boredGameNumber = Math.floor(Math.random() * 10) + 1;
    aiSessionState.lastIntent = "bored-game-number";
    return "Quick number game: I’m thinking of a number from 1 to 10. What’s your guess?";
  }
  return null;
}

function buildCasualAiResponse(context) {
  const {
    input,
    msg,
    intent,
    emotion,
    name,
    greeting,
    snapshot,
    coachingMoves,
    deepPlan,
    trendSignals,
    priorityBoard,
    sleepMoodInsight,
    behaviorPatterns,
    knowledgeAnswer,
    compareRequest,
    mathResult
  } = context;

  const pending = Number(snapshot.pendingTasks) || 0;
  const followupFromHistory = buildLocalFollowupResponse(input);

  if (mathResult) {
    return {
      lastIntent: "math",
      advice: coachingMoves.slice(0, 1),
      response: `${mathResult.expression} = ${mathResult.result} 🧮`,
      isHtml: false
    };
  }

  if (compareRequest) {
    return {
      lastIntent: "compare",
      advice: ["Pick the option you can start in under 10 minutes."],
      response: `Quick take: ${compareRequest.left} vs ${compareRequest.right} -> pick whichever you can start in under 10 min. If both are equal, go with ${compareRequest.right}.`,
      isHtml: false
    };
  }

  const key = intent?.key || "fallback";

  switch (key) {
    case "greeting":
      {
        const fullTpl = pickNonRepeatingVariant(AI_GREETING_FULL_POOL, 'greeting_full');
        if (fullTpl) {
          const filled = String(fullTpl || "")
            .replaceAll('{name}', name);
          return { lastIntent: key, advice: coachingMoves.slice(0, 2), response: filled, isHtml: false };
        }

        const greetStart = pickNonRepeatingVariant(AI_GREETING_POOL, 'greeting') || greeting || "Hey";
        return {
          lastIntent: key,
          advice: coachingMoves.slice(0, 2),
          response: `${greetStart}, ${name}! How are you doing? 😊`,
          isHtml: false
        };
      }
    case "smalltalk-health":
      return {
        lastIntent: key,
        response: `I am doing good tbh 😄 Just vibing here and tracking your dashboard. ${getAiWellnessScoreSummary(snapshot)}`,
        isHtml: false
      };
    case "smalltalk-activity":
      return {
        lastIntent: key,
        response: `Just hanging with your stats rn - tasks ${snapshot.doneTasks}/${snapshot.totalTasks}, ${getAiWaterStatusText(snapshot)}, sleep ${snapshot.sleepToday || 0}h.`,
        isHtml: false
      };
    case "date-local":
      return {
        lastIntent: key,
        response: `${buildDeviceLocalDateReply()} (Using your device local clock.)`,
        isHtml: false
      };
    case "smalltalk-casual":
      if (/\bbrb|ttyl\b/.test(msg)) {
        return { lastIntent: key, response: `Bet, catch you in a bit 👋`, isHtml: false };
      }
      if (aiSessionState.lastIntent === "date-local" && /\b(i know right|ikr|right)\b/.test(msg)) {
        return { lastIntent: key, response: `Yep, exactly 😄`, isHtml: false };
      }
      if (/\bsup|wassup|wsg\b/.test(msg)) {
        return { lastIntent: key, response: `yooo ${name} 😄 all good here. wanna do a quick best move now?`, isHtml: false };
      }
      if (/\bikr|fr|frfr|lol|lmao\b/.test(msg)) {
        return { lastIntent: key, advice: coachingMoves.slice(0, 1), response: `fr 😌 if a small next step would feel useful, one option is: ${coachingMoves[0]}`, isHtml: false };
      }
      return { lastIntent: key, response: `yep 😎 what vibe are we on - chill check-in or quick action plan?`, isHtml: false };
    case "thanks":
      {
        const pick = pickNonRepeatingVariant(AI_SHORT_THANKS_REPLIES, "thanks_short") || "Anytime.";
        return { lastIntent: key, advice: coachingMoves.slice(0, 1), response: pick, isHtml: false };
      }
    case "bye":
      {
        const farewell = pickNonRepeatingVariant(AI_BYE_POOL, "bye") || AI_BYE_BASE[0];
        return {
          lastIntent: key,
          response: farewell.replaceAll("{name}", name),
          isHtml: false
        };
      }
    case "joke":
      return { lastIntent: key, response: `why was the task calm? because it took things one checkbox at a time 😄`, isHtml: false };
    case "bored":
      return {
        lastIntent: key,
        advice: coachingMoves.slice(0, 3),
        response: `If you want a change of pace, here are a few options:<br>1) ${coachingMoves[0]}<br>2) ${coachingMoves[1]}<br>3) ${coachingMoves[2]}<br><br>Choose one, or we can just chat.`,
        isHtml: true
      };
    case "celebrate":
      return {
        lastIntent: key,
        advice: coachingMoves.slice(0, 2),
        response: `Nice! Enjoy the moment as it is. If a supportive next step would feel good, one option is: ${coachingMoves[0]}`,
        isHtml: false
      };
    case "emotional-personal":
    case "stress":
      return {
        lastIntent: key,
        advice: coachingMoves.slice(0, 3),
        response: buildEmotionSupportResponse(detectDetailedEmotionFromText(msg), coachingMoves, { short: true }),
        isHtml: false
      };
    case "analysis":
      {
        const patternLines = Array.isArray(behaviorPatterns?.summaryLines)
          ? behaviorPatterns.summaryLines.slice(0, 2)
          : [];
        const sleepMoodLine = patternLines.length
          ? `<br>• ${escapeHtml(patternLines.join(" "))}`
          : (sleepMoodInsight ? `<br>• ${escapeHtml(sleepMoodInsight.summary)}` : "");
        const waterSummary = snapshot.hasWaterGoal
          ? `${snapshot.waterToday}/${snapshot.todayGoal} on your optional tracker goal`
          : `${snapshot.waterToday} glasses logged; no goal set`;
        const suggestions = priorityBoard.slice(0, 3).map((entry) => entry.action);
        return {
          lastIntent: key,
          advice: suggestions,
          response: `Quick reflection:<br>• App tracker score: ${snapshot.scoreReflected ? `${snapshot.score}/100 (not a health assessment)` : "not yet reflected today"}<br>• Tasks: ${snapshot.doneTasks}/${snapshot.totalTasks}<br>• Water: ${escapeHtml(waterSummary)}<br>• Sleep logged today: ${snapshot.sleepToday || 0}h${sleepMoodLine}<br><br><b>Optional supports</b><br>1) ${escapeHtml(suggestions[0])}<br>2) ${escapeHtml(suggestions[1])}<br>3) ${escapeHtml(suggestions[2])}`,
          isHtml: true
        };
      }
    case "decision":
      return {
        lastIntent: key,
        advice: priorityBoard.slice(0, 3).map((entry) => entry.action),
        response: `One option, if it fits: ${priorityBoard[0].action}`,
        isHtml: false
      };
    case "why": {
      const reasonBits = buildWhySummary(snapshot, trendSignals);
      return {
        lastIntent: key,
        advice: coachingMoves.slice(0, 1),
        response: `A gentle check-in reflection:<br>• ${reasonBits.map((line) => escapeHtml(line)).join("<br>• ")}<br><br>These are observations from your check-ins, not a diagnosis.`,
        isHtml: true
      };
    }
    case "optimize":
    case "plan":
    case "followup":
      if (followupFromHistory) {
        return followupFromHistory;
      }
      return {
        lastIntent: key,
        advice: deepPlan.slice(0, 3),
        response: `Easy plan:<br>1) ${deepPlan[0]}<br>2) ${deepPlan[1]}<br>3) ${deepPlan[2]}<br><br>Want me to keep it even shorter?`,
        isHtml: true
      };
    case "sleep":
      {
        const moodMeta = getMoodStateMeta(snapshot.moodToday);
        const sleepSuggestion = getEvidenceBasedWellbeingSuggestions({
          moodLabel: moodMeta.label,
          moodLogged: moodMeta.logged,
          pendingTasks: snapshot.pendingTasks,
          topic: "sleep"
        })[0];
        return {
          lastIntent: key,
          response: `${formatWellbeingSuggestion(sleepSuggestion, { includePrompt: true })} If sleep problems keep affecting you, consider talking with a healthcare professional.`,
          isHtml: false
        };
      }
    case "water":
      {
        const waterStatus = snapshot.hasWaterGoal
          ? `You logged ${snapshot.waterToday} toward your optional personal goal of ${snapshot.todayGoal}.`
          : `You logged ${snapshot.waterToday} today and have not set a personal tracking goal.`;
      return {
        lastIntent: key,
        response: `${waterStatus} The tracker is not a medical target; follow any fluid guidance from your healthcare professional.`,
        isHtml: false
      };
      }
    case "productivity":
      {
        const moodMeta = getMoodStateMeta(snapshot.moodToday);
        const productivitySuggestion = getEvidenceBasedWellbeingSuggestions({
          moodLabel: moodMeta.label,
          moodLogged: moodMeta.logged,
          pendingTasks: snapshot.pendingTasks,
          topic: "productivity"
        })[0];
        return {
          lastIntent: key,
          response: formatWellbeingSuggestion(productivitySuggestion, { includePrompt: true }),
          isHtml: false
        };
      }
    case "gratitude":
      return {
        lastIntent: key,
        response: `Drop one line: "today i am grateful for ..." and I can save it for you 🙏`,
        isHtml: false
      };
    case "identity":
      return {
        lastIntent: key,
        response: pickNonRepeatingVariant(AI_IDENTITY_POOL, "identity") || AI_IDENTITY_BASE[0],
        isHtml: false
      };
    case "capabilities":
      return {
        lastIntent: key,
        response: pickNonRepeatingVariant(AI_CAPABILITIES_POOL, "capabilities")
          || pickNonRepeatingVariant(AI_COMMAND_HELP_POOL, "command_help")
          || AI_CAPABILITIES_BASE[0],
        isHtml: false
      };
    default:
      if (followupFromHistory) {
        return followupFromHistory;
      }
      if (knowledgeAnswer) {
        return {
          lastIntent: "knowledge",
          advice: coachingMoves.slice(0, 1),
          response: `${knowledgeAnswer} Quick move for you now: ${coachingMoves[0]}`,
          isHtml: false
        };
      }
      if (emotion === "low") {
        return {
          lastIntent: "emotional-support",
          advice: coachingMoves.slice(0, 1),
          response: buildEmotionSupportResponse(detectDetailedEmotionFromText(msg), coachingMoves),
          isHtml: false
        };
      }
      const fallbackTemplate = pickNonRepeatingVariant(AI_FALLBACK_POOL, "fallback") || AI_FALLBACK_BASE[0];
      return {
        lastIntent: "fallback",
        advice: coachingMoves.slice(0, 2),
        response: fallbackTemplate.replaceAll("{move}", coachingMoves[0]),
        isHtml: false
      };
  }
}

function buildUltraFallback(snapshot, name) {
  return pickNonRepeatingVariant(AI_FALLBACK_POOL, "fallback") || AI_FALLBACK_BASE[0];
}

function buildKnowledgeAnswer(input) {
  const text = normalizeLocalIntentText(String(input || ""));
  const knowledge = [
    {
      topic: "sleep",
      triggers: ["sleep", "insomnia", "tired", "fatigue", "bed"],
      answer: "For general sleep habits, a regular schedule, a quiet and relaxing room, and putting devices away before bed are common options. Sleep needs vary by age; if sleep problems keep affecting you, consider talking with a healthcare professional."
    },
    {
      topic: "focus",
      triggers: ["focus", "procrastination", "deep work", "study", "work"],
      answer: "Choose one concrete next step and a stopping point that feels manageable. Take a break when useful and adjust the interval to your needs; there is no single work-and-break schedule that fits everyone."
    },
    {
      topic: "stress",
      triggers: ["stress", "anxiety", "panic", "overwhelmed"],
      answer: "If it feels comfortable, try slow, unforced breathing for a short time. If focusing on breath feels worse, stop and choose another support, such as stepping away or contacting someone you trust."
    },
    {
      topic: "hydration",
      triggers: ["water", "hydration", "dehydrated", "thirsty"],
      answer: "Fluid needs vary, so Lumevine's water tracker is an optional personal goal, not a medical target. Follow any fluid guidance from your healthcare professional; the app cannot determine how much water is right for you."
    },
    {
      topic: "habits",
      triggers: ["habit", "consistency", "discipline", "routine"],
      answer: "A routine can make a helpful activity easier to remember, but it should fit your life. Start with one action you actually want to do, keep it flexible, and track it only if tracking helps."
    },
    {
      topic: "decision",
      triggers: ["decide", "decision", "choose", "which is better", "priority"],
      answer: "Name what matters most right now, decide what can wait, and choose one manageable next step. If you feel overloaded, it is okay to pause before deciding."
    },
    {
      topic: "planning",
      triggers: ["plan", "schedule", "roadmap", "organize", "what should i do"],
      answer: "Start with your saved routine if you have one. Otherwise, choose one priority that matters to you, make room for a restorative activity or break, and leave some time unplanned; you do not need to fill every block."
    },
    {
      topic: "burnout",
      triggers: ["burnout", "drained", "exhausted", "no energy", "crash"],
      answer: "This app cannot diagnose burnout. If you feel depleted, consider reducing a non-urgent demand, taking a break, or reaching out to someone supportive. If low energy or distress persists or disrupts daily life, consider speaking with a healthcare professional."
    },
    {
      topic: "exercise",
      triggers: ["exercise", "workout", "movement", "walk", "stretch", "fitness"],
      answer: "All movement counts, and any amount can be better than none. If movement is comfortable and accessible, choose an amount and type that suit your body; you do not need to hit a target in this moment."
    },
    {
      topic: "nutrition",
      triggers: ["food", "nutrition", "meal", "eat", "eating", "protein", "diet"],
      answer: "Food needs and medical guidance vary. Lumevine cannot prescribe a diet or determine what is right for you; for personal nutrition questions, a qualified healthcare professional or registered dietitian can help."
    },
    {
      topic: "money",
      triggers: ["money", "budget", "finance", "finances", "spending", "expense", "save"],
      answer: "Start with a clear monthly baseline: list fixed costs, estimate flexible spending, and give every remaining amount a job. Review the biggest category first because small repeated expenses usually matter more than one-off purchases."
    },
    {
      topic: "learning",
      triggers: ["learn", "learning", "study plan", "remember", "memory", "skill"],
      answer: "Learn faster with retrieval: choose one small concept, recall it without notes, check the gaps, and explain it in your own words. Revisit it tomorrow instead of rereading passively."
    }
  ];

  const scored = knowledge
    .map((entry) => {
      const triggerScore = entry.triggers.reduce((score, trigger) => {
        const escaped = trigger.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const regex = new RegExp(`\\b${escaped}\\b`, "i");
        return score + (regex.test(text) ? 1.15 : 0);
      }, 0);
      const similarity = jaccardSimilarity(text, `${entry.topic} ${entry.triggers.join(" ")}`);
      const conversationalBoost = /\b(explain|help|advice|tips|guide|best way|how to)\b/.test(text) ? 0.2 : 0;
      return { ...entry, score: triggerScore + similarity + conversationalBoost };
    })
    .sort((a, b) => b.score - a.score);

  if (!scored[0] || scored[0].score < 0.6) return null;

  const topMatches = scored.filter((entry) => entry.score >= 0.9).slice(0, 2);
  const selected = topMatches.length ? topMatches : [scored[0]];
  selected.forEach((entry) => pushTopicHistory(entry.topic));

  if (selected.length === 1) return selected[0].answer;
  return `${selected[0].answer} Also, ${selected[1].answer.charAt(0).toLowerCase()}${selected[1].answer.slice(1)}`;
}

function isAppComplaintMessage(input) {
  const text = normalizeLocalIntentText(String(input || ""));
  if (!text) return false;

  const complaintWords = /\b(?:bug|issue|problem|glitch|broken|bad|ugly|trash|garbage|mess|awful|horrible|terrible|stupid|useless|weird)\b/;
  const appWords = /\b(?:app|ui|interface|screen|layout|design|dashboard|site|page|thing|that|this)\b/;

  if (/^what\s+(?:is|'s)?\s+this\s+(?:app|ui|interface|screen|layout|design|dashboard|site|page|thing|that)\b/.test(text)) {
    return true;
  }

  if (/\bwhat\s+(?:is|'s)?\s+this\b/.test(text) && /\b(?:app|ui|interface|screen|layout|design|dashboard|site|page)\b/.test(text)) {
    return true;
  }

  return complaintWords.test(text) && appWords.test(text);
}

function isDirectAiCriticism(input) {
  const text = normalizeLocalIntentText(String(input || ""));
  return /\b(?:you\s+(?:are|r)|you['’]?re)\s+(?:(?:really|very|so|pretty)\s+)?(?:dumb|stupid|bad|terrible|awful|useless|unhelpful)\b|\byou\s+suck\b|\b(?:dumb|stupid|bad|terrible|awful|useless)\s+(?:ai|assistant|bot)\b/.test(text);
}

function buildActionCoaching(snapshot, emotion = "") {
  const moodMeta = getMoodStateMeta(snapshot?.moodToday);
  return getEvidenceBasedWellbeingSuggestions({
    moodLabel: moodMeta.label,
    moodLogged: moodMeta.logged,
    emotion,
    pendingTasks: snapshot?.pendingTasks
  }).map((item) => formatWellbeingSuggestion(item));
}

function buildDeepPlan(snapshot, emotion = "") {
  const moodMeta = getMoodStateMeta(snapshot?.moodToday);
  const suggestions = getEvidenceBasedWellbeingSuggestions({
    moodLabel: moodMeta.label,
    moodLogged: moodMeta.logged,
    emotion,
    pendingTasks: snapshot?.pendingTasks
  }).map((item) => formatWellbeingSuggestion(item));
  return [
    ...suggestions,
    "Later, notice whether the step helped; keep what works and change what does not."
  ].slice(0, 4);
}

function safeAvg(numbers) {
  const source = Array.isArray(numbers) ? numbers.filter((value) => Number.isFinite(Number(value))) : [];
  if (!source.length) return 0;
  return source.reduce((sum, value) => sum + Number(value), 0) / source.length;
}

function getRecentDayKeys(totalDays = 30) {
  const days = Math.max(7, Math.min(120, Number(totalDays) || 30));
  const todayDate = dateKeyToDate(getTodayKey()) || getServerNowDate();
  todayDate.setUTCHours(0, 0, 0, 0);

  const dayKeys = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const day = new Date(todayDate);
    day.setUTCDate(todayDate.getUTCDate() - offset);
    const key = dateToKey(day);
    if (key) dayKeys.push(key);
  }
  return dayKeys;
}

function buildSleepMoodPatternInsight(maxDays = 30) {
  const dayKeys = getRecentDayKeys(maxDays);
  if (!dayKeys.length) return null;
  const daySet = new Set(dayKeys);

  const moodBuckets = new Map();
  getCountedMoodEntries().forEach((entry) => {
    const key = dateToKey(entry.time);
    if (!key || !daySet.has(key)) return;
    const score = moodToScore(entry.mood);
    if (!score) return;
    const bucket = moodBuckets.get(key) || { sum: 0, count: 0 };
    bucket.sum += score;
    bucket.count += 1;
    moodBuckets.set(key, bucket);
  });

  const sleepByDay = new Map();
  sleepHistory.forEach((entry, index) => {
    const key = dateToKey(sleepDates[index]);
    if (!key || !daySet.has(key)) return;
    sleepByDay.set(key, Number(entry) || 0);
  });

  const pairs = dayKeys
    .filter((key) => sleepByDay.has(key) && moodBuckets.has(key))
    .map((key) => {
      const bucket = moodBuckets.get(key);
      const moodAvg = bucket && bucket.count ? bucket.sum / bucket.count : 0;
      return {
        key,
        sleep: Number(sleepByDay.get(key)) || 0,
        mood: Number(moodAvg) || 0
      };
    })
    .filter((entry) => entry.mood > 0);

  if (pairs.length < 5) return null;

  const thresholds = [5.5, 6, 6.5, 7, 7.5, 8];
  let best = null;

  thresholds.forEach((threshold) => {
    const lowMoods = pairs.filter((pair) => pair.sleep < threshold).map((pair) => pair.mood);
    const highMoods = pairs.filter((pair) => pair.sleep >= threshold).map((pair) => pair.mood);
    if (lowMoods.length < 2 || highMoods.length < 2) return;

    const lowAvg = safeAvg(lowMoods);
    const highAvg = safeAvg(highMoods);
    const diff = highAvg - lowAvg;
    const supportBalance = Math.min(lowMoods.length, highMoods.length) / pairs.length;
    const signalScore = diff + (supportBalance * 0.35);

    if (!best || signalScore > best.signalScore) {
      best = {
        threshold,
        lowAvg,
        highAvg,
        diff,
        lowCount: lowMoods.length,
        highCount: highMoods.length,
        pairCount: pairs.length,
        signalScore
      };
    }
  });

  if (!best || best.diff < 0.18) return null;

  const thresholdLabel = Number.isInteger(best.threshold)
    ? String(best.threshold)
    : best.threshold.toFixed(1).replace(/\.0$/, "");

  return {
    threshold: best.threshold,
    thresholdLabel,
    pairCount: best.pairCount,
    lowAvg: best.lowAvg,
    highAvg: best.highAvg,
    diff: best.diff,
    summary: `In recent entries, mood check-ins were lower on days with less than ${thresholdLabel}h sleep (based on ${best.pairCount} matched days). This is a possible pattern, not a prediction.`,
    shortSummary: "Mood check-ins were lower on days with less sleep in these entries."
  };
}

function buildPatternMetricMaps(maxDays = 30) {
  const dayKeys = getRecentDayKeys(maxDays);
  const daySet = new Set(dayKeys);
  const moodByDay = buildMoodAverageByDayMap(daySet);

  const sleepByDay = new Map();
  sleepHistory.forEach((entry, index) => {
    const key = dateToKey(sleepDates[index]);
    if (!key || !daySet.has(key)) return;
    sleepByDay.set(key, Number(entry) || 0);
  });

  const waterByDay = new Map();
  waterHistory.forEach((entry, index) => {
    const key = dateToKey(waterDates[index]);
    if (!key || !daySet.has(key)) return;
    waterByDay.set(key, Number(entry) || 0);
  });

  const tasksDoneByDay = new Map();
  taskEntries.forEach((entry) => {
    if (isTaskScheduledForFutureDate(entry)) return;
    if (!entry?.completed) return;
    const key = dateToKey(entry.completedAt || entry.time);
    if (!key || !daySet.has(key)) return;
    tasksDoneByDay.set(key, (tasksDoneByDay.get(key) || 0) + 1);
  });

  return {
    dayKeys,
    moodByDay,
    sleepByDay,
    waterByDay,
    tasksDoneByDay
  };
}

function findBestThresholdSplit(entries, thresholds, minPerSide = 2) {
  if (!Array.isArray(entries) || entries.length < (minPerSide * 2)) return null;
  let best = null;

  thresholds.forEach((threshold) => {
    const low = entries.filter((entry) => Number(entry.x) < threshold).map((entry) => Number(entry.y) || 0);
    const high = entries.filter((entry) => Number(entry.x) >= threshold).map((entry) => Number(entry.y) || 0);
    if (low.length < minPerSide || high.length < minPerSide) return;

    const lowAvg = safeAvg(low);
    const highAvg = safeAvg(high);
    const diff = highAvg - lowAvg;
    const support = Math.min(low.length, high.length) / entries.length;
    const score = Math.abs(diff) * (1 + support);

    if (!best || score > best.score) {
      best = {
        threshold,
        lowAvg,
        highAvg,
        diff,
        lowCount: low.length,
        highCount: high.length,
        total: entries.length,
        score
      };
    }
  });

  return best;
}

function buildBehaviorPatternMemoryFromLocal(maxDays = 30) {
  const { dayKeys, moodByDay, sleepByDay, waterByDay, tasksDoneByDay } = buildPatternMetricMaps(maxDays);
  const activeDays = dayKeys.filter((key) => {
    return moodByDay.has(key) || sleepByDay.has(key) || waterByDay.has(key) || tasksDoneByDay.has(key);
  }).length;

  const sleepMoodPairs = dayKeys
    .filter((key) => sleepByDay.has(key) && moodByDay.has(key))
    .map((key) => ({ x: Number(sleepByDay.get(key)) || 0, y: Number(moodByDay.get(key)) || 0 }));
  const waterMoodPairs = dayKeys
    .filter((key) => waterByDay.has(key) && moodByDay.has(key))
    .map((key) => ({ x: Number(waterByDay.get(key)) || 0, y: Number(moodByDay.get(key)) || 0 }));
  const sleepTaskPairs = dayKeys
    .filter((key) => sleepByDay.has(key) && tasksDoneByDay.has(key))
    .map((key) => ({ x: Number(sleepByDay.get(key)) || 0, y: Number(tasksDoneByDay.get(key)) || 0 }));
  const waterTaskPairs = dayKeys
    .filter((key) => waterByDay.has(key) && tasksDoneByDay.has(key))
    .map((key) => ({ x: Number(waterByDay.get(key)) || 0, y: Number(tasksDoneByDay.get(key)) || 0 }));

  const sleepMood = findBestThresholdSplit(sleepMoodPairs, [5.5, 6, 6.5, 7, 7.5, 8]);
  const waterMood = findBestThresholdSplit(waterMoodPairs, [3, 4, 5, 6, 7, 8, 10]);
  const sleepProductivity = findBestThresholdSplit(sleepTaskPairs, [5.5, 6, 6.5, 7, 7.5, 8]);
  const waterProductivity = findBestThresholdSplit(waterTaskPairs, [3, 4, 5, 6, 7, 8, 10]);

  const summaryLines = [];

  if (sleepMood && Math.abs(sleepMood.diff) >= 0.12) {
    const thresholdLabel = Number.isInteger(sleepMood.threshold)
      ? String(sleepMood.threshold)
      : String(sleepMood.threshold).replace(/\.0$/, "");
    summaryLines.push(
      `In your logs, average mood check-ins were ${sleepMood.lowAvg.toFixed(1)} on days under ${thresholdLabel}h sleep and ${sleepMood.highAvg.toFixed(1)} on days at or above it (${sleepMood.lowCount} and ${sleepMood.highCount} days). This is an observation, not proof of cause.`
    );
  }

  if (waterMood && Math.abs(waterMood.diff) >= 0.1) {
    const thresholdLabel = Number.isInteger(waterMood.threshold)
      ? String(waterMood.threshold)
      : waterMood.threshold.toFixed(1).replace(/\.0$/, "");
    summaryLines.push(
      `In your logs, average mood check-ins were ${waterMood.lowAvg.toFixed(1)} on days with under ${thresholdLabel} cups recorded and ${waterMood.highAvg.toFixed(1)} on days at or above it (${waterMood.lowCount} and ${waterMood.highCount} days). This is a tracking observation, not a hydration target or proof of cause.`
    );
  }

  if (sleepProductivity && Math.abs(sleepProductivity.diff) >= 0.2) {
    const thresholdLabel = Number.isInteger(sleepProductivity.threshold)
      ? String(sleepProductivity.threshold)
      : String(sleepProductivity.threshold).replace(/\.0$/, "");
    summaryLines.push(
      `In your logs, completed tasks averaged ${sleepProductivity.lowAvg.toFixed(1)} on days under ${thresholdLabel}h sleep and ${sleepProductivity.highAvg.toFixed(1)} on days at or above it (${sleepProductivity.lowCount} and ${sleepProductivity.highCount} days). This is an observation, not proof of cause.`
    );
  }

  if (waterProductivity && Math.abs(waterProductivity.diff) >= 0.15) {
    const thresholdLabel = Number.isInteger(waterProductivity.threshold)
      ? String(waterProductivity.threshold)
      : waterProductivity.threshold.toFixed(1).replace(/\.0$/, "");
    summaryLines.push(
      `In your logs, completed tasks averaged ${waterProductivity.lowAvg.toFixed(1)} on days with under ${thresholdLabel} cups recorded and ${waterProductivity.highAvg.toFixed(1)} on days at or above it (${waterProductivity.lowCount} and ${waterProductivity.highCount} days). This is a tracking observation, not a hydration target or proof of cause.`
    );
  }

  if (!summaryLines.length && activeDays > 0) {
    summaryLines.push(`Pattern confidence is still building from ${activeDays} active day${activeDays === 1 ? "" : "s"}.`);
  }

  return {
    source: "live",
    generatedAtMs: Date.now(),
    windowDays: maxDays,
    activeDays,
    summaryLines: summaryLines.slice(0, 5),
    sleepMood,
    waterMood,
    sleepProductivity,
    waterProductivity
  };
}

function getBehaviorPatternMemory(maxDays = 30) {
  const live = buildBehaviorPatternMemoryFromLocal(maxDays);
  if (live?.summaryLines?.length && live.activeDays >= 3) return live;

  const stored = persistedBehaviorPatterns;
  if (stored && Array.isArray(stored.summaryLines) && stored.summaryLines.length) {
    return {
      ...stored,
      source: "stored"
    };
  }

  return live;
}

function buildTrendSignals() {
  const todayKey = getTodayKey();
  const last7Keys = [];
  const anchor = dateKeyToDate(todayKey) || getServerNowDate();
  anchor.setUTCHours(0, 0, 0, 0);
  for (let index = 6; index >= 0; index -= 1) {
    const date = new Date(anchor);
    date.setUTCDate(anchor.getUTCDate() - index);
    const key = dateToKey(date);
    if (key) last7Keys.push(key);
  }

  const moodByDay = buildMoodAverageByDayMap(last7Keys);

  const waterByDay = new Map();
  waterHistory.forEach((entry, index) => {
    const key = dateToKey(waterDates[index]);
    if (!key || !last7Keys.includes(key)) return;
    waterByDay.set(key, Number(entry) || 0);
  });

  const sleepByDay = new Map();
  sleepHistory.forEach((entry, index) => {
    const key = dateToKey(sleepDates[index]);
    if (!key || !last7Keys.includes(key)) return;
    sleepByDay.set(key, Number(entry) || 0);
  });

  const tasksByDay = new Map();
  taskEntries.forEach((entry) => {
    if (isTaskScheduledForFutureDate(entry)) return;
    if (!entry?.completed) return;
    const key = dateToKey(entry.completedAt || entry.time);
    if (!key || !last7Keys.includes(key)) return;
    tasksByDay.set(key, (tasksByDay.get(key) || 0) + 1);
  });

  const firstHalf = last7Keys.slice(0, 3);
  const secondHalf = last7Keys.slice(-3);
  const avgFor = (map, keys, missingIsZero = false) => {
    const values = keys
      .filter((key) => missingIsZero || map.has(key))
      .map((key) => Number(map.get(key)) || 0);
    return values.length ? safeAvg(values) : null;
  };
  const deltaFor = (map, missingIsZero = false) => {
    const earlier = avgFor(map, firstHalf, missingIsZero);
    const later = avgFor(map, secondHalf, missingIsZero);
    return earlier === null || later === null ? null : later - earlier;
  };

  return {
    moodDelta: deltaFor(moodByDay),
    waterDelta: deltaFor(waterByDay),
    sleepDelta: deltaFor(sleepByDay),
    taskDelta: deltaFor(tasksByDay, true),
    moodAvg: avgFor(moodByDay, last7Keys),
    waterAvg: avgFor(waterByDay, last7Keys),
    sleepAvg: avgFor(sleepByDay, last7Keys),
    taskAvg: avgFor(tasksByDay, last7Keys, true)
  };
}

function formatTrendDelta(value, suffix = "") {
  return Number.isFinite(value)
    ? `${value.toFixed(2)}${suffix}`
    : "not enough logged data";
}

function buildPriorityBoard(snapshot, emotion = "") {
  const moodMeta = getMoodStateMeta(snapshot?.moodToday);
  return getEvidenceBasedWellbeingSuggestions({
    moodLabel: moodMeta.label,
    moodLogged: moodMeta.logged,
    emotion,
    pendingTasks: snapshot?.pendingTasks
  }).map((suggestion, index) => ({
    id: `wellbeing-${index + 1}`,
    action: formatWellbeingSuggestion(suggestion),
    prompt: suggestion.prompt
  }));
}

function buildWhySummary(snapshot, trends) {
  const drivers = [];
  if (Number(snapshot?.pendingTasks) > 2) {
    drivers.push("you have several open tasks; decide what truly needs attention and what can wait");
  }
  const moodMeta = getMoodStateMeta(snapshot?.moodToday);
  if (moodMeta.logged && ["Stressed", "Low", "Angry"].includes(moodMeta.label)) {
    drivers.push(`you logged feeling ${moodMeta.label.toLowerCase()} today`);
  }
  if (Number.isFinite(trends?.sleepDelta) && trends.sleepDelta < -0.35) {
    drivers.push("your recent sleep entries are lower than your earlier entries");
  }
  if (Number.isFinite(trends?.moodDelta) && trends.moodDelta < -0.35) {
    drivers.push("your recent mood check-ins are lower than your earlier check-ins");
  }
  if (!drivers.length) drivers.push("there is no clear concern in the check-ins available today");
  return drivers.slice(0, 4);
}

function getTodayWater() {
  return getWaterTotalForDate(getTodayKey());
}

function getWaterTotalForDate(dayKey) {
  const safeDayKey = String(dayKey || "");
  if (!safeDayKey) return 0;
  let latestValue = 0;
  waterHistory.forEach((value, index) => {
    if (dateToKey(waterDates[index]) === safeDayKey) {
      latestValue = Number(value) || 0;
    }
  });
  return latestValue;
}

function getTodayMood() {
  const todayKey = getTodayKey();
  return moodHistory.reduce((lastMood, value, index) => {
    const dateKey = dateToKey(moodDates[index]);
    return dateKey === todayKey ? value : lastMood;
  }, "");
}

function getTodayMoodAverageScore() {
  const todayKey = getTodayKey();
  const moodByDay = buildMoodAverageByDayMap([todayKey]);
  return Number(moodByDay.get(todayKey)) || 0;
}

function getTodaySleep() {
  const todayKey = getTodayKey();
  return sleepHistory.reduce((lastSleep, value, index) => {
    const dateKey = dateToKey(sleepDates[index]);
    return dateKey === todayKey ? value : lastSleep;
  }, 0);
}

function resetLocalWellnessTaskCompletionCache(dateKey = getTodayKey()) {
  wellnessTaskCompletionCache = {
    dateKey: String(dateKey || getTodayKey()),
    completedTaskIds: []
  };
}

function getWellnessTaskCacheGhostIds() {
  const activeTaskIds = new Set(
    taskEntries
      .map((entry) => String(entry?.id || "").trim())
      .filter(Boolean)
  );
  return wellnessTaskCompletionCache.completedTaskIds.filter((taskId) => !activeTaskIds.has(taskId));
}

function getWellnessTaskScoreCounts() {
  const ghostCompletedCount = getWellnessTaskCacheGhostIds().length;
  const availableTasks = getTaskEntriesAvailableToday();
  const completedCount = availableTasks.filter((entry) => !!entry.completed).length;
  return {
    totalTasks: availableTasks.length + ghostCompletedCount,
    doneTasks: completedCount + ghostCompletedCount
  };
}

async function saveWellnessTaskCompletionCache(userId) {
  if (!userId || wellnessTaskCompletionCache.dateKey !== getTodayKey()) return;

  await fsSetDoc(doc(db, "users", userId, "settings", "wellnessTaskCache"), {
    dateKey: wellnessTaskCompletionCache.dateKey,
    completedTaskIds: [...new Set(wellnessTaskCompletionCache.completedTaskIds)].slice(-200),
    updatedAt: serverTimestamp()
  }, "wellnessTaskCache", { merge: true });
}

async function loadWellnessTaskCompletionCache(userId) {
  const todayKey = getTodayKey();
  resetLocalWellnessTaskCompletionCache(todayKey);
  if (!userId) return;

  try {
    const snapshot = await fsGetDoc(doc(db, "users", userId, "settings", "wellnessTaskCache"), "wellnessTaskCache");
    const data = snapshot.exists ? (snapshot.data || {}) : {};
    const storedDateKey = String(data.dateKey || "");
    if (storedDateKey === todayKey) {
      wellnessTaskCompletionCache = {
        dateKey: todayKey,
        completedTaskIds: Array.isArray(data.completedTaskIds)
          ? data.completedTaskIds.map((id) => String(id || "").trim()).filter(Boolean)
          : []
      };
      return;
    }

    await saveWellnessTaskCompletionCache(userId);
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function rememberCompletedTaskForWellness(userId, taskId) {
  const safeTaskId = String(taskId || "").trim();
  if (!userId || !safeTaskId) return;
  const todayKey = getTodayKey();
  if (wellnessTaskCompletionCache.dateKey !== todayKey) resetLocalWellnessTaskCompletionCache(todayKey);
  if (!wellnessTaskCompletionCache.completedTaskIds.includes(safeTaskId)) {
    wellnessTaskCompletionCache.completedTaskIds.push(safeTaskId);
    await saveWellnessTaskCompletionCache(userId);
  }
}

async function forgetCompletedTaskForWellness(userId, taskId) {
  const safeTaskId = String(taskId || "").trim();
  if (!userId || !safeTaskId) return;
  wellnessTaskCompletionCache.completedTaskIds = wellnessTaskCompletionCache.completedTaskIds.filter((id) => id !== safeTaskId);
  await saveWellnessTaskCompletionCache(userId);
}

async function resetWellnessTaskCompletionCache(userId, dateKey = getTodayKey()) {
  resetLocalWellnessTaskCompletionCache(dateKey);
  if (!userId) return;
  await saveWellnessTaskCompletionCache(userId);
}

function getWellnessSnapshot() {
  const todayKey = getTodayKey();
  const waterToday = getTodayWater();
  const waterLogged = waterDates.some((date) => dateToKey(date) === todayKey);
  const hasWaterGoal = waterGoal > 0;
  const todayGoal = hasWaterGoal ? waterGoal : 8;
  const moodToday = getTodayMood();
  const sleepToday = getTodaySleep();
  const sleepLogged = sleepDates.some((date) => dateToKey(date) === todayKey);
  const availableTasks = getTaskEntriesAvailableToday();
  const totalTasks = availableTasks.length;
  const doneTasks = availableTasks.filter((entry) => !!entry.completed).length;
  const pendingTasks = availableTasks.filter((entry) => !entry.completed).length;
  const gratitudeToday = gratitudeEntries.some((entry) => dateToKey(entry.time) === todayKey);
  const scoreReflected = hasWellnessScoreInputToday();
  const score = scoreReflected ? calculateWellnessScoreValue() : null;

  return {
    waterToday,
    waterLogged,
    hasWaterGoal,
    todayGoal,
    moodToday,
    sleepToday,
    sleepLogged,
    totalTasks,
    doneTasks,
    pendingTasks,
    gratitudeToday,
    scoreReflected,
    score
  };
}

function getAiWellnessScoreSummary(snapshot) {
  return snapshot?.scoreReflected
    ? `Your wellness score is ${snapshot.score}/100 today.`
    : "Your wellness score has not been reflected yet today.";
}

function getAiWaterStatusText(snapshot) {
  const safeSnapshot = snapshot && typeof snapshot === "object" ? snapshot : getWellnessSnapshot();
  const waterToday = Math.max(0, Number(safeSnapshot.waterToday) || 0);
  if (!safeSnapshot.hasWaterGoal) {
    return `you logged ${waterToday} cup${waterToday === 1 ? "" : "s"}, and no water goal is set yet`;
  }
  const goal = Math.max(1, Number(safeSnapshot.todayGoal) || 8);
  const waterLeft = Math.max(0, goal - waterToday);
  return `you logged ${waterToday}/${goal} cups, with ${waterLeft} cup${waterLeft === 1 ? "" : "s"} left`;
}

function normalizeReminderUnitValue(unitRaw) {
  const unit = String(unitRaw || "minute").toLowerCase();
  if (/^(s|sec|secs|second|seconds)$/.test(unit)) return "second";
  if (/^(m|min|mins|minute|minutes)$/.test(unit)) return "minute";
  if (/^(h|hr|hrs|hour|hours)$/.test(unit)) return "hour";
  if (/^(d|day|days)$/.test(unit)) return "day";
  if (/^(w|wk|wks|week|weeks)$/.test(unit)) return "week";
  if (/^(mo|mon|mons|month|months)$/.test(unit)) return "month";
  return "minute";
}

function formatReminderAmountAndUnit(amountRaw, unitRaw) {
  const amount = Number(amountRaw);
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const unit = normalizeReminderUnitValue(unitRaw);
  const labels = {
    second: "second",
    minute: "minute",
    hour: "hour",
    day: "day",
    week: "week",
    month: "month"
  };
  const label = labels[unit] || labels.minute;
  return `${safeAmount} ${label}${safeAmount === 1 ? "" : "s"}`;
}

function parseDurationToMinutes(amountRaw, unitRaw) {
  const amount = Number(amountRaw);
  if (!Number.isFinite(amount) || amount < 1) return 0;
  const normalizedUnit = normalizeReminderUnitValue(unitRaw);
  if (normalizedUnit === "second") return amount / 60;
  if (normalizedUnit === "month") return amount * 43200;
  if (normalizedUnit === "hour") return amount * 60;
  if (normalizedUnit === "day") return amount * 1440;
  if (normalizedUnit === "week") return amount * 10080;
  return amount;
}

function restoreReminderAudioDucking() {
  if (reminderAudioDuckRestoreTimer) {
    clearTimeout(reminderAudioDuckRestoreTimer);
    reminderAudioDuckRestoreTimer = null;
  }

  if (!Array.isArray(reminderDuckedMediaEntries) || !reminderDuckedMediaEntries.length) {
    reminderDuckedMediaEntries = [];
    return;
  }

  reminderDuckedMediaEntries.forEach((entry) => {
    const media = entry?.media;
    if (!media) return;
    try {
      media.volume = Math.max(0, Math.min(1, Number(entry.originalVolume) || 1));
      media.muted = !!entry.originalMuted;
    } catch (_) {}
  });
  reminderDuckedMediaEntries = [];
}

function startReminderAudioDucking(durationMs = REMINDER_AUDIO_DUCK_DEFAULT_MS) {
  restoreReminderAudioDucking();

  const reminderAudio = document.getElementById("reminderSound");
  const mediaNodes = Array.from(document.querySelectorAll("audio, video"));
  const duckedEntries = [];

  mediaNodes.forEach((media) => {
    if (!media || media === reminderAudio) return;
    if (media.paused) return;
    const originalVolume = Number(media.volume);
    if (!Number.isFinite(originalVolume) || originalVolume <= 0) return;

    duckedEntries.push({
      media,
      originalVolume,
      originalMuted: !!media.muted
    });

    try {
      media.muted = false;
      media.volume = Math.max(0.04, Math.min(originalVolume * REMINDER_AUDIO_DUCK_FACTOR, originalVolume));
    } catch (_) {}
  });

  reminderDuckedMediaEntries = duckedEntries;
  const safeDuration = Math.max(1200, Number(durationMs) || REMINDER_AUDIO_DUCK_DEFAULT_MS);
  reminderAudioDuckRestoreTimer = setTimeout(() => {
    restoreReminderAudioDucking();
  }, safeDuration);
}

function playReminderFallbackTone() {
  try {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) return false;
    const ctx = new AudioContextCtor();
    const master = ctx.createGain();
    master.gain.value = 0.18;
    master.connect(ctx.destination);

    const beep = (startOffset, freq, duration) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.35, ctx.currentTime + startOffset + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration);
      osc.connect(gain);
      gain.connect(master);
      osc.start(ctx.currentTime + startOffset);
      osc.stop(ctx.currentTime + startOffset + duration + 0.02);
    };

    beep(0, 880, 0.17);
    beep(0.2, 1046, 0.2);
    setTimeout(() => {
      try {
        ctx.close();
      } catch (_) {}
    }, 700);
    return true;
  } catch (_) {
    return false;
  }
}

function triggerReminderAttentionSignals(reminderTextValue = "") {
  try {
    if (navigator?.vibrate) {
      navigator.vibrate([180, 120, 220, 120, 260]);
    }
  } catch (_) {}

  try {
    const speech = window.speechSynthesis;
    if (speech && typeof SpeechSynthesisUtterance === "function") {
      const utterance = new SpeechSynthesisUtterance(`Reminder. ${String(reminderTextValue || "") || "Check your reminder now."}`);
      utterance.rate = 1;
      utterance.pitch = 1;
      utterance.volume = 1;
      speech.cancel();
      speech.speak(utterance);
    }
  } catch (_) {}
}

async function playReminderChimeWithAudioDucking(reminderTextValue = "", reminderId = "", onSnooze = null) {
  showReminderAlert(reminderId, reminderTextValue, onSnooze);
  const audio = document.getElementById("reminderSound");
  const audioDurationMs = Number(audio?.duration) > 0 ? (Number(audio.duration) * 1000) : 0;
  const totalAlertWindowMs = Math.max(
    REMINDER_AUDIO_DUCK_DEFAULT_MS,
    ((audioDurationMs > 0 ? audioDurationMs : 550) * REMINDER_ALERT_REPEAT_COUNT) + (REMINDER_ALERT_REPEAT_GAP_MS * (REMINDER_ALERT_REPEAT_COUNT - 1)) + 900
  );
  startReminderAudioDucking(totalAlertWindowMs);

  let playedAtLeastOnce = false;
  for (let attempt = 0; attempt < REMINDER_ALERT_REPEAT_COUNT; attempt += 1) {
    if (audio) {
      try {
        audio.currentTime = 0;
        audio.muted = false;
        audio.volume = 1;
        await audio.play();
        playedAtLeastOnce = true;
      } catch (_) {
        playedAtLeastOnce = playReminderFallbackTone() || playedAtLeastOnce;
      }
    } else {
      playedAtLeastOnce = playReminderFallbackTone() || playedAtLeastOnce;
    }

    if (attempt < REMINDER_ALERT_REPEAT_COUNT - 1) {
      await new Promise((resolve) => setTimeout(resolve, REMINDER_ALERT_REPEAT_GAP_MS));
    }
  }

  triggerReminderAttentionSignals(reminderTextValue);
  return playedAtLeastOnce;
}

function parseTimelineFromInput(text) {
  const raw = String(text || "").toLowerCase();
  if (!raw) return null;

  if (/\btomorrow\b/.test(raw)) {
    return { minutes: 24 * 60, label: "tomorrow" };
  }
  if (/\bnext\s+week\b/.test(raw)) {
    return { minutes: 7 * 24 * 60, label: "next week" };
  }
  if (/\bnext\s+month\b/.test(raw)) {
    return { minutes: 30 * 24 * 60, label: "next month" };
  }

  const durationMatch = raw.match(/\bin\s+(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|mon|mons|month|months)\b/i);
  if (!durationMatch) return null;

  const minutes = parseDurationToMinutes(durationMatch[1], durationMatch[2]);
  if (!minutes) return null;

  return {
    minutes,
    label: `in ${durationMatch[1]} ${durationMatch[2]}`
  };
}

function extractPrepTopicFromInput(text) {
  const raw = String(text || "").trim();
  if (!raw) return "your goal";

  const timelinePattern = "(?:tomorrow|next\\s+week|next\\s+month|in\\s+\\d+(?:\\.\\d+)?\\s*(?:s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|mon|mons|month|months))";
  const patterns = [
    new RegExp(`\\b(?:study|studying|prepare|preparing|prep|revision|revise)\\s+(?:for\\s+)?(.+?)\\s+${timelinePattern}`, "i"),
    new RegExp(`\\bi\\s+(?:have|got)\\s+(?:an?\\s+)?(.+?)\\s+${timelinePattern}`, "i"),
    new RegExp(`\\bfor\\s+(.+?)\\s+${timelinePattern}`, "i")
  ];

  let topic = "";
  for (let index = 0; index < patterns.length; index += 1) {
    const match = raw.match(patterns[index]);
    if (match?.[1]) {
      topic = match[1];
      break;
    }
  }

  if (!topic) {
    const fallback = raw.match(/\b(exam|test|quiz|interview|presentation|assignment|project|deadline|meeting|course|certification|paper|module|subject)\b/i);
    if (fallback?.[1]) topic = fallback[1];
  }

  const cleaned = String(topic || "your goal")
    .replace(/\b(?:an?|the|my|for)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned || "your goal";
}

function buildHydrationPaceInsight(snapshot) {
  const source = snapshot && typeof snapshot === "object" ? snapshot : getWellnessSnapshot();
  const hasWaterGoal = !!source.hasWaterGoal;
  const goal = Math.max(1, Number(source.todayGoal) || 8);
  const logged = Math.max(0, Number(source.waterToday) || 0);
  const remaining = Math.max(0, goal - logged);

  const now = getServerNowDate();
  const dayStart = new Date(now);
  dayStart.setUTCHours(0, 0, 0, 0);
  const elapsedHours = Math.max(0.25, (now.getTime() - dayStart.getTime()) / 3600000);
  const projectedByDayEnd = logged * (24 / elapsedHours);
  const missByRaw = Math.max(0, goal - projectedByDayEnd);
  const missBy = Math.round(missByRaw * 10) / 10;
  const onTrack = projectedByDayEnd >= goal || remaining <= 0;

  const cupWord = logged === 1 ? "cup" : "cups";
  const missCupWord = missBy === 1 ? "cup" : "cups";

  const summary = !hasWaterGoal
    ? `You logged ${logged} ${cupWord} today. Set a water goal to get pace tracking.`
    : onTrack
    ? `You logged ${logged} ${cupWord} today and your pace looks on track.`
    : `You logged only ${logged} ${cupWord} today. At this pace, you may miss your goal by about ${missBy.toFixed(1)} ${missCupWord}.`;

  return {
    goal,
    logged,
    remaining,
    elapsedHours,
    projectedByDayEnd,
    missBy,
    onTrack,
    summary
  };
}

async function addReminderFromAi(text, minutes) {
  const safeText = String(text || "").trim();
  const safeMinutes = Math.max(1, Math.min(REMINDER_MAX_MINUTES, Math.round(Number(minutes) || 0)));
  if (!safeText || !safeMinutes) return false;

  const beforeCount = reminders?.querySelectorAll?.(".item-row")?.length || 0;
  const previousUnit = String(reminderUnit?.value || "minute");
  reminderText.value = safeText;
  reminderMinutes.value = String(safeMinutes);
  if (reminderUnit) reminderUnit.value = "minute";
  await addReminder();
  if (reminderUnit) reminderUnit.value = previousUnit;
  const afterCount = reminders?.querySelectorAll?.(".item-row")?.length || 0;
  return afterCount > beforeCount;
}

async function createAutoPrepPlanFromAi(user, inputText) {
  if (!user?.uid) return null;

  if (/^\s*(?:set|add|create|remind|reminder)\b/i.test(String(inputText || ""))) {
    return null;
  }

  const timeline = parseTimelineFromInput(inputText);
  if (!timeline) return null;

  const prepSignal = /\b(exam|test|quiz|interview|presentation|assignment|project|deadline|study|studying|prepare|preparing|prep|revision|course|certification|meeting|paper|module|subject)\b/i.test(inputText);
  if (!prepSignal) return null;

  const topic = extractPrepTopicFromInput(inputText);
  const totalMinutes = Math.max(30, Number(timeline.minutes) || 0);

  const taskTemplates = [
    `Plan ${topic}: outline topics and priority weak spots (timeline ${timeline.label}).`,
    `Run a 50-minute focused session for ${topic}, then review mistakes for 10 minutes.`,
    `Create a one-page revision sheet for ${topic} and revise it once daily.`,
    `Final review for ${topic} before ${timeline.label}.`
  ];

  let addedTasks = 0;
  for (let index = 0; index < taskTemplates.length; index += 1) {
    const beforeCount = taskEntries.length;
    task.value = taskTemplates[index];
    await addTask();
    if (taskEntries.length > beforeCount) addedTasks += 1;
  }

  const midpointMinutes = Math.max(60, Math.round(totalMinutes * 0.5));
  const sleepPrepMinutes = Math.max(90, totalMinutes - (8 * 60));
  const reminderTemplates = [
    { text: `Start ${topic}: first 50-minute focus block now.`, minutes: 15 },
    { text: `Break schedule: take a 10-minute reset after this ${topic} focus block.`, minutes: 55 },
    { text: `${topic} checkpoint: quick self-test and adjust weak areas.`, minutes: midpointMinutes },
    { text: `Sleep reminder for ${topic}: wind down early and protect 7-8h sleep.`, minutes: sleepPrepMinutes },
    { text: `Final prep window for ${topic} is now (${timeline.label}).`, minutes: totalMinutes }
  ];

  const seenMinutes = new Set();
  let addedReminders = 0;
  for (let index = 0; index < reminderTemplates.length; index += 1) {
    const reminder = reminderTemplates[index];
    const safeMinutes = Math.max(1, Math.min(REMINDER_MAX_MINUTES, Math.round(reminder.minutes)));
    if (seenMinutes.has(safeMinutes)) continue;
    seenMinutes.add(safeMinutes);
    const ok = await addReminderFromAi(reminder.text, safeMinutes);
    if (ok) addedReminders += 1;
  }

  return {
    topic,
    timelineLabel: timeline.label,
    addedTasks,
    addedReminders
  };
}

function parseTaskTiming(inputText) {
  const source = String(inputText || "")
    .trim()
    .toLowerCase()
    .replace(/\b(\d{1,2})\s+(\d{2})(?=\s*(?:am|pm|to|and|until|-|–|$))/g, "$1:$2");
  if (!source) return null;

  const hourValue = (hourText, meridiem = "") => {
    let hour = Number(hourText);
    if (meridiem === "pm" && hour < 12) hour += 12;
    if (meridiem === "am" && hour === 12) hour = 0;
    return hour >= 0 && hour <= 23 ? hour : null;
  };
  const patterns = [
    /\b(?:from|between)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s+(?:to|and|-|until)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i,
    /\b(?:at|time|timing|timings)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s+(?:and|to|-|until)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i,
    /\b(?:to|at|from)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s+(?:to|and|-|until)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i,
    /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*[-–]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i,
    /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s+(?:and|to|until)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i
  ];

  let match = null;
  for (let index = 0; index < patterns.length; index += 1) {
    match = source.match(patterns[index]);
    if (match) break;
  }
  if (!match) return null;

  const startMeridiem = match[3] || "";
  const endMeridiem = match[6] || (startMeridiem === "pm" && Number(match[4]) < 12 ? "pm" : startMeridiem === "am" && Number(match[4]) === 12 ? "am" : "");
  const startHour = hourValue(match[1], startMeridiem);
  const endHour = hourValue(match[4], endMeridiem);
  if (startHour === null || endHour === null) return null;

  const now = getServerNowDate();
  const start = new Date(now);
  const end = new Date(now);
  start.setHours(startHour, Number(match[2]) || 0, 0, 0);
  end.setHours(endHour, Number(match[5]) || 0, 0, 0);
  if (end.getTime() <= start.getTime()) end.setDate(end.getDate() + 1);

  return {
    startAtMs: start.getTime(),
    endAtMs: end.getTime(),
    label: `${formatRoutineHour(startHour)}–${formatRoutineHour(endHour)}`
  };
}

function formatTaskClock(timestampMs) {
  const date = new Date(Number(timestampMs) || 0);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit"
  }).format(date);
}

function getNextTaskSchedule() {
  const scheduledEnds = taskEntries
    .map((entry) => Number(entry?.scheduledEndAtMs) || 0)
    .filter((timestamp) => timestamp > 0);
  if (!scheduledEnds.length) return null;

  const startAtMs = Math.max(...scheduledEnds);
  const endAtMs = startAtMs + (60 * 60 * 1000);
  return {
    startAtMs,
    endAtMs,
    label: `${formatTaskClock(startAtMs)}–${formatTaskClock(endAtMs)}`
  };
}

function removeTaskTimingText(inputText) {
  const source = String(inputText || "").trim();
  return source
    .replace(/\s+(?:and\s+)?(?:make|set)\s+(?:it|the\s+task)?\s+(?:at|for|time|timing|timings)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s+(?:and|to|-|until)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/i, "")
    .replace(/\s+(?:from|between)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s+(?:to|and|-|until)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/i, "")
    .replace(/\s+(?:at|time|timing|timings)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s+(?:and|to|-|until)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/i, "")
    .replace(/\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*[-–]\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function findTaskForAi(query) {
  const rawQuery = stripWrappingQuotes(String(query || "").trim());
  if (!rawQuery) return null;
  const availableTasks = getTaskEntriesAvailableToday();
  if (/^\d+$/.test(rawQuery)) return availableTasks[Number(rawQuery) - 1] || null;
  const lowered = rawQuery.toLowerCase();
  return availableTasks.find((entry) => String(entry.text || "").toLowerCase().includes(lowered)) || null;
}

async function rescheduleTaskFromAi(user, query, schedule) {
  if (!user?.uid) return { ok: false, message: "Please sign in first." };
  if (!schedule) return { ok: false, message: "Tell me the start and end time, like 4 PM to 5 PM." };
  const target = findTaskForAi(query);
  if (!target || !target.id) return { ok: false, message: "No matching task found." };

  try {
    await fsUpdateDoc(doc(db, "users", user.uid, "tasks", target.id), {
      scheduledStartAtMs: schedule.startAtMs,
      scheduledEndAtMs: schedule.endAtMs,
      scheduleLabel: schedule.label
    }, 'tasks');
    await loadTasks(user.uid);
    return { ok: true, message: `✅ Scheduled “${target.text || "Task"}” for ${schedule.label}.` };
  } catch (err) {
    notifyFirestoreError(err);
    return { ok: false, message: "Could not update that task's timing right now." };
  }
}

function mapMoodFromInput(text) {
  const lower = String(text || "").toLowerCase();
  if (/😤|\bangry\b|\bfurious\b|\brage\b|\bmad\b/.test(lower)) return "😤 Angry";
  if (/😣|\bstressed\b|\bstress\b|\boverwhelmed\b|\banxious\b|\banxiety\b/.test(lower)) return "😣 Stressed";
  if (/😊|\bhappy\b|\bgood\b|\bgreat\b|\bawesome\b|\bfine\b|\benergized\b|\bpumped\b/.test(lower)) return "😊 Happy";
  if (/😔|\bsad\b|\blow\b|\bdown\b|\bdepressed\b|\btired\b|\bdrained\b/.test(lower)) return "😔 Low";
  if (/😐|\bneutral\b|\bnuetral\b|\bok\b|\bokay\b|\bmeh\b/.test(lower)) return "😐 Neutral";
  return "";
}

async function editTaskFromAi(user, query, nextText) {
  if (!user?.uid) return { ok: false, message: "Please sign in first." };
  const availableTasks = getTaskEntriesAvailableToday();
  if (!availableTasks.length) return { ok: false, message: "No tasks found." };

  const rawQuery = stripWrappingQuotes(String(query || "").trim());
  const rawNextText = stripWrappingQuotes(String(nextText || "").trim());
  if (!rawQuery || !rawNextText) return { ok: false, message: "Tell me which task and the new text." };

  let target = null;
  if (/^\d+$/.test(rawQuery)) {
    const index = Number(rawQuery) - 1;
    if (index >= 0 && index < availableTasks.length) target = availableTasks[index];
  }

  if (!target) {
    const lowered = rawQuery.toLowerCase();
    target = availableTasks.find((entry) => String(entry.text || "").toLowerCase().includes(lowered));
  }

  if (!target || !target.id) return { ok: false, message: "No matching task found." };

  try {
    await fsUpdateDoc(doc(db, "users", user.uid, "tasks", target.id), { text: rawNextText }, 'tasks');
    await loadTasks(user.uid);
    return { ok: true, message: `✅ Updated task to: ${rawNextText}` };
  } catch (err) {
    notifyFirestoreError(err);
    return { ok: false, message: "Could not update task right now." };
  }
}

async function setTaskCompletionFromAi(user, query, completed) {
  if (!user?.uid) return { ok: false, message: "Please sign in first." };
  const availableTasks = getTaskEntriesAvailableToday();
  if (!availableTasks.length) return { ok: false, message: "No tasks found." };

  const rawQuery = String(query || "").trim();
  let target = null;

  if (/^\d+$/.test(rawQuery)) {
    const index = Number(rawQuery) - 1;
    if (index >= 0 && index < availableTasks.length) {
      target = availableTasks[index];
    }
  }

  if (!target && rawQuery) {
    const lowered = rawQuery.toLowerCase();
    target = availableTasks.find((entry) => String(entry.text || "").toLowerCase().includes(lowered));
  }

  if (!target) {
    target = availableTasks.find((entry) => (!!entry.completed) !== (!!completed));
  }

  if (!target || !target.id) return { ok: false, message: "No matching task found." };

  if (!!target.completed === !!completed) {
    return {
      ok: true,
      message: completed
        ? `Task already completed: ${target.text || "Task"}`
        : `Task already open: ${target.text || "Task"}`
    };
  }

  try {
    await fsUpdateDoc(doc(db, "users", user.uid, "tasks", target.id), {
      completed: !!completed,
      completedAt: completed ? serverTimestamp() : null
    }, 'tasks');
    await loadTasks(user.uid);
    return {
      ok: true,
      message: completed
        ? `✅ Marked task done: ${target.text || "Task"}`
        : `↩️ Reopened task: ${target.text || "Task"}`
    };
  } catch (err) {
    notifyFirestoreError(err);
    return { ok: false, message: "Could not update task right now." };
  }
}

function parseGreetingAndActionText(inputText) {
  const text = String(inputText || "").trim();
  const match = text.match(/^\s*(hey|hello|hi)\b[\s,.!:-]*(?:and\s+|btw\s+|then\s+|please\s+)?([\s\S]*)$/i);
  if (!match) {
    return {
      hasGreeting: false,
      greeting: "",
      actionText: text
    };
  }

  const greetingRaw = String(match[1] || "").toLowerCase();
  const greeting = greetingRaw === "hi"
    ? "Hi"
    : greetingRaw === "hello"
      ? "Hello"
      : "Hey";

  return {
    hasGreeting: true,
    greeting,
    actionText: String(match[2] || "").trim()
  };
}

function splitAiTaskItems(taskText) {
  return String(taskText || "")
    .split(/\s*(?:,|;|\band\b|\bthen\b|&)\s*/i)
    .map((part) => stripWrappingQuotes(String(part || "").replace(/^[-*•\d.)\s]+/, "").trim()))
    .filter(Boolean)
    .slice(0, 8);
}

function stripWrappingQuotes(value) {
  let text = String(value || "").trim();
  if (!text) return "";

  const pairs = [
    ["\"", "\""],
    ["'", "'"],
    ["“", "”"],
    ["‘", "’"],
    ["`", "`"]
  ];

  let trimmed = text;
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < pairs.length; i += 1) {
      const [open, close] = pairs[i];
      if (trimmed.startsWith(open) && trimmed.endsWith(close) && trimmed.length >= 2) {
        trimmed = trimmed.slice(open.length, trimmed.length - close.length).trim();
        changed = true;
      }
    }
  }

  return trimmed;
}

function splitAiActionClauses(inputText) {
  const raw = String(inputText || "").trim();
  if (!raw) return [];

  const coarseParts = raw
    .split(/\s*(?:\n+|;|&&|\band\s+then\b|\bthen\b)\s*/i)
    .map((part) => String(part || "").trim())
    .filter(Boolean);

  const actionStarter = /^(?:add|create|new|log|save|track|set|update|play|start|open|remind|complete|done|finish|mark|reopen|undo|uncheck|delete|remove|clear|list|show|view|please|can\s+you|could\s+you|would\s+you|kindly)\b/i;
  const finerParts = [];

  for (let index = 0; index < coarseParts.length; index += 1) {
    const segment = coarseParts[index];
    const splitByAnd = segment.split(/\s+\band\b\s+/i).map((part) => part.trim()).filter(Boolean);
    if (splitByAnd.length <= 1) {
      finerParts.push(segment);
      continue;
    }

    const actionableCount = splitByAnd.reduce((total, part) => total + (actionStarter.test(part) ? 1 : 0), 0);
    if (actionableCount >= 2) {
      finerParts.push(...splitByAnd);
    } else {
      finerParts.push(segment);
    }
  }

  return finerParts
    .map((part) => part
      .replace(/^[-*•\d.)\s]+/, "")
      .replace(/^(?:please\s+|can\s+you\s+|could\s+you\s+|would\s+you\s+|kindly\s+)/i, "")
      .trim())
    .filter(Boolean)
    .slice(0, 5);
}

async function tryAiAction(input, user, options = {}) {
  const skipMultiSplit = !!options.skipMultiSplit;
  const skipGreeting = !!options.skipGreeting;
  const retryAfterPoliteStrip = !!options.retryAfterPoliteStrip;
  const rawInput = String(input || "").trim();
  const parsedInput = shouldSkipAiTypoNormalizationForPlannerInput(rawInput)
    ? rawInput
    : normalizeTyposForAi(rawInput);
  const msg = parsedInput.replace(/[!?]+$/g, "");
  const greetingInfo = parseGreetingAndActionText(msg);
  const effectiveMsg = greetingInfo.actionText || msg;
  const politeStrippedMsg = effectiveMsg.replace(/^\s*(?:please\s+|can\s+you\s+|could\s+you\s+|would\s+you\s+|kindly\s+)/i, "").trim();
  const commandMsg = politeStrippedMsg || effectiveMsg;
  const lower = commandMsg.toLowerCase();
  const isReminderIntent = /\b(remind|reminder)\b/.test(lower);
  const withGreeting = (text) => {
    const polished = polishGeneratedMessage(text);
    if (skipGreeting) return polished;
    return greetingInfo.hasGreeting ? `${greetingInfo.greeting}! ${polished}` : polished;
  };

  if (!skipMultiSplit) {
    const clauses = splitAiActionClauses(effectiveMsg);
    if (clauses.length > 1) {
      const outputs = [];
      for (let index = 0; index < clauses.length; index += 1) {
        const clause = clauses[index];
        const result = await tryAiAction(clause, user, { skipMultiSplit: true, skipGreeting: true });
        if (typeof result === "string" && result.trim()) {
          outputs.push(result.trim());
        }
      }

      if (outputs.length) {
        const deduped = [];
        for (let index = 0; index < outputs.length; index += 1) {
          const entry = outputs[index];
          if (!deduped.includes(entry)) deduped.push(entry);
        }
        return withGreeting(deduped.join(" | "));
      }
    }
  }

  if (greetingInfo.hasGreeting && !greetingInfo.actionText) {
    return null;
  }

  if (/^(?:what(?:'s|\s+is)\s+my\s+name|who\s+am\s+i)(?:\?)?$/i.test(effectiveMsg)) {
    const displayName = getPreferredAiDisplayName(user);
    if (displayName) {
      return withGreeting(`Your name is ${displayName}.`);
    }
    return withGreeting("I could not find your name yet. Set or update it from Account.");
  }

  if (isClearChatCommand(commandMsg)) {
    return withGreeting("Clearing chat now.");
  }

  const requestedMode = parseModeFromInput(commandMsg);
  if (requestedMode) {
    const changed = setAiMode(requestedMode);
    if (changed) {
      return withGreeting("✅ Response style updated.");
    }
    return withGreeting("ℹ️ Unknown mode. Use: balanced, coach, strict, creative, ultra.");
  }

  const rememberMatch = commandMsg.match(/^(?:please\s+)?remember(?:\s+that)?\s*[:,-]?\s*(.+)/i);
  if (rememberMatch?.[1]) {
    learnFromUserInput(rememberMatch[1]);
    return withGreeting(`✅ Saved memory: ${escapeHtml(rememberMatch[1].trim())}`);
  }

  if (/^(?:what do you remember|recall memory|memory|show memory)$/i.test(commandMsg)) {
    return withGreeting(`🧠 Memory: ${escapeHtml(getMemorySummary())}`);
  }

  if (/^(start\s+reset|reset\s+me|calm\s+me)$/i.test(commandMsg)) {
    const resetSuggestion = getEvidenceBasedWellbeingSuggestions({
      moodLabel: getMoodStateMeta(getTodayMood()).label,
      moodLogged: getMoodStateMeta(getTodayMood()).logged,
      pendingTasks: getTodayTaskEntries().filter((entry) => !entry?.completed).length,
      emotion: "stressed"
    })[0];
    return withGreeting(`If you want a reset, one option is: ${formatWellbeingSuggestion(resetSuggestion, { includePrompt: true })} You can stop or choose a different kind of support if it does not feel right.`);
  }

  const musicPlayIntent =
    /\b(?:play|start|put\s+on|turn\s+on|turn\s+up|open)\b[\s\S]{0,40}\b(?:music|song|songs|spotify|playlist)\b/i.test(lower)
    || /\b(?:music|song|songs|spotify|playlist)\b[\s\S]{0,20}\b(?:play|start|on)\b/i.test(lower)
    || /\bturn\s+on\s+the\s+music\b/i.test(lower);
  if (musicPlayIntent && !isReminderIntent) {
    try {
      if (document.activeElement === aiInput && aiInput && typeof aiInput.blur === "function") {
        try {
          aiInput.blur();
        } catch (_) {}
      }

      const musicCard = (wellnessMusicFrame && typeof wellnessMusicFrame.closest === "function"
        ? wellnessMusicFrame.closest(".card")
        : null)
        || document.querySelector(".wellness-music-card");

      if (musicCard) {
        scrollToCardWithShortcutAnimation(musicCard, { repeats: 6, delayMs: 120 });
      }

    } catch (_) {
      // Keep AI action resilient: never let music UI errors break chat flow.
    }

    return withGreeting("🎵 Opened Wellness Music. Tap play on the music player.");
  }

  if (/\b(?:generate|create|make|build)\b[\s\S]{0,32}\b(?:daily\s+)?routine\b/i.test(commandMsg)
    && !/\b(?:don't|do not|never|stop)\b/i.test(commandMsg)) {
    const routineCard = document.querySelector(".daily-routine-card");
    if (routineCard) scrollToCardWithShortcutAnimation(routineCard);
    const generated = await generateDailyRoutine();
    return withGreeting(generated
      ? "Your routine is ready in the Daily Routine card."
      : "I opened the Daily Routine card, but couldn’t generate the routine just now.");
  }

  if (/^(?:run|start|do|begin|trigger)\s+(?:the\s+)?(?:mood\s+)?(?:crash\s+)?rescue$/i.test(commandMsg) && !isReminderIntent) {
    const rescueResult = await runCrashRescueFlow({ showAlert: false });
    if (!rescueResult?.ok) {
      return withGreeting(`ℹ️ ${rescueResult?.message || "Could not start rescue right now."}`);
    }
    return withGreeting(`${escapeHtml(rescueResult.title || "Quick reset")} is ready. Pick any step that feels manageable and take it from there.`);
  }

  const timingChangeMatch = commandMsg.match(/^(?:change|update)\s+(?:the\s+)?(?:timing|timings|time|schedule)\s+of\s+(?:my\s+)?(?:task|todo)\s*#?\s*(.+?)\s+(?:to|from)\s+(.+)$/i)
    || commandMsg.match(/^(?:shift|move|reschedule)\s+(?:(?:the\s+)?(?:timing|timings|time|schedule)\s+of\s+)?(?:my\s+)?(?:task|todo)\s*#?\s*(.+?)\s+(?:to|from)\s+(.+)$/i);
  if (timingChangeMatch?.[1] && timingChangeMatch?.[2]) {
    const schedule = parseTaskTiming(timingChangeMatch[2]);
    const result = await rescheduleTaskFromAi(user, timingChangeMatch[1], schedule);
    return result.message;
  }

  let taskText = "";
  const taskMatch = commandMsg.match(/^(?:add|create|new|log)\s+(?:a\s+)?(?:(?:productivity|work|study)\s+)?(?:task|todo)\s*[:\-]?\s*(.+)$/i)
    || commandMsg.match(/^(?:add|create|new)\s+(.+?)\s+(?:task|todo)\b(?:\s+and\s+(?:make|set)\s+it\s+(.+))?$/i);
  if (taskMatch?.[1]) {
    taskText = taskMatch[1].trim();
    if (taskMatch[2]) taskText = `${taskText} timing ${taskMatch[2].trim()}`;
  }
  if (!taskText && /^(?:add|create|new|log)\s+(?:a\s+)?(?:(?:productivity|work|study)\s+)?(?:task|todo)\s*[:\-]?\s*$/i.test(commandMsg)) {
    return withGreeting("ℹ️ Tell me the task text too, like: add task finish assignment.");
  }
  if (!taskText) {
    const quickTaskMatch = commandMsg.match(/^(?:task|todo)\s*[:\-]\s*(.+)$/i);
    if (quickTaskMatch?.[1]) taskText = quickTaskMatch[1].trim();
  }
  if (!taskText) {
    const naturalTaskMatch = commandMsg.match(/^(?:i\s+(?:need|have|want|plan)\s+to|need\s+to|todo\s*[:\-]?|to\s*do\s*[:\-]?)\s+(.+)$/i);
    if (naturalTaskMatch?.[1]) taskText = naturalTaskMatch[1].trim();
  }
  if (taskText) {
    const schedule = parseTaskTiming(taskText);
    const cleanTaskText = removeTaskTimingText(stripWrappingQuotes(taskText));
    const taskItems = splitAiTaskItems(cleanTaskText);
    const addedTasks = [];
    const appliedSchedules = [];
    for (let index = 0; index < taskItems.length; index += 1) {
      const item = taskItems[index];
      const beforeCount = taskEntries.length;
      const itemSchedule = schedule || getNextTaskSchedule();
      task.value = item;
      await addTask({ schedule: itemSchedule });
      if (taskEntries.length > beforeCount) {
        addedTasks.push(item);
        if (itemSchedule) appliedSchedules.push(itemSchedule.label);
      }
    }
    if (!addedTasks.length) {
      return withGreeting("ℹ️ Could not add tasks right now. Please try again.");
    }
    if (addedTasks.length === 1) {
      const msg = pickNonRepeatingVariant(AI_TASK_ADDED_POOL, 'task_added').replaceAll('{task}', addedTasks[0]);
      return withGreeting(appliedSchedules[0] ? `${msg} Scheduled for ${appliedSchedules[0]}.` : msg);
    }
    const multiTemplate = pickNonRepeatingVariant(AI_TASK_ADDED_POOL, 'task_added_multi') || `✅ Added {count} tasks: {list}`;
    const multiMsg = multiTemplate.replaceAll('{count}', String(addedTasks.length)).replaceAll('{list}', addedTasks.join(' | '));
    return withGreeting(multiMsg);
  }

  if (/^(?:list|show|view)\s+(?:my\s+)?(?:tasks|todos|productivity\s+tasks)$/i.test(msg)) {
    const availableTasks = getTaskEntriesAvailableToday();
    if (!availableTasks.length) return "ℹ️ You have no tasks right now.";
    const lines = availableTasks.slice(0, 12).map((entry, index) => {
      const mark = entry.completed ? "[x]" : "[ ]";
      return `${index + 1}) ${mark} ${entry.text || "Task"}`;
    });
    return `🗂 Tasks:\n${lines.join("\n")}`;
  }

  const completeTaskMatch = msg.match(/^(?:complete|done|finish|mark)\s+(?:my\s+)?(?:(?:productivity|work|study)\s+)?(?:task|todo)\s*#?\s*(.+)$/i);
  if (completeTaskMatch?.[1]) {
    const result = await setTaskCompletionFromAi(user, completeTaskMatch[1], true);
    return result.message;
  }
  if (/^(?:complete|done|finish|mark)\s+(?:my\s+)?(?:(?:productivity|work|study)\s+)?(?:task|todo)\b/i.test(msg)) {
    return "ℹ️ Tell me which task, for example: complete task 2 or complete task gym.";
  }

  const editTaskMatch = msg.match(/^(?:edit|update|rename)\s+(?:my\s+)?(?:task|todo)\s*#?\s*(.+?)\s+(?:to|as)\s+(.+)$/i);
  if (editTaskMatch?.[1] && editTaskMatch?.[2]) {
    const result = await editTaskFromAi(user, editTaskMatch[1], editTaskMatch[2]);
    return result.message;
  }
  if (/^(?:edit|update|rename)\s+(?:my\s+)?(?:task|todo)\b/i.test(msg)) {
    return "ℹ️ Tell me which task and the new text, like: edit task 2 to Swimming.";
  }

  const reopenTaskMatch = msg.match(/^(?:reopen|undo|uncomplete|uncheck)\s+(?:my\s+)?(?:task|todo)\s*#?\s*(.+)$/i);
  if (reopenTaskMatch?.[1]) {
    const result = await setTaskCompletionFromAi(user, reopenTaskMatch[1], false);
    return result.message;
  }
  if (/^(?:reopen|undo|uncomplete|uncheck)\s+(?:my\s+)?(?:task|todo)\b/i.test(msg)) {
    return "ℹ️ Tell me which task to reopen, like: reopen task 2.";
  }

  const waterGoalMatch = lower.match(/(?:set|update)\s+(?:my\s+)?water\s+goal\s+(?:to\s+)?(\d+(?:\.\d+)?)/i)
    || lower.match(/water\s+goal\s*[:\-]?\s*(\d+(?:\.\d+)?)/i);
  if (waterGoalMatch && !isReminderIntent) {
    const nextGoal = Number(waterGoalMatch[1]) || 0;
    waterGoalInput.value = String(nextGoal);
    await setWaterGoal();
    return `✅ Water goal updated to ${nextGoal} glasses.`;
  }

  const parseWaterAmountToken = (value) => {
    const token = String(value || "").trim().toLowerCase();
    if (!token) return 0;
    const numeric = Number(token);
    if (Number.isFinite(numeric)) return numeric;
    const wordMap = {
      a: 1,
      an: 1,
      one: 1,
      two: 2,
      three: 3,
      four: 4,
      five: 5,
      six: 6,
      seven: 7,
      eight: 8,
      nine: 9,
      ten: 10,
      couple: 2,
      half: 0.5
    };
    return wordMap[token] || 0;
  };
  const waterAmountPattern = "(\\d+(?:\\.\\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|couple|half)";
  const waterLogMatch = lower.match(new RegExp(`(?:log|add|track|drink|drank|had|have\\s+had)\\s+${waterAmountPattern}\\s*(?:glass|glasses|cup|cups)?\\s*(?:of\\s+)?(?:water)?(?:\\s+just\\s+now|\\s+rn|\\s+right\\s+now)?`, "i"))
    || lower.match(new RegExp(`\\bi\\s+(?:just\\s+)?(?:drank|drink|had)\\s+${waterAmountPattern}\\s*(?:glass|glasses|cup|cups)(?:\\s+of\\s+water)?(?:\\s+just\\s+now|\\s+rn|\\s+right\\s+now)?`, "i"))
    || lower.match(new RegExp(`\\bmy\\s+(?:water|hydration)\\s+(?:was|is|totaled)\\s+${waterAmountPattern}\\s*(?:glass|glasses|cup|cups)\\b`, "i"))
    || lower.match(new RegExp(`\\b${waterAmountPattern}\\s*(?:glass|glasses|cup|cups)\\s*(?:of\\s+water)?(?:\\s+just\\s+now|\\s+rn|\\s+right\\s+now)?\\b`, "i"));
  const waterSignal = /\b(water|hydrate|hydration|glass|glasses|cup|cups|drink|drank)\b/.test(lower);
  if (waterLogMatch && waterSignal && !isReminderIntent) {
    const loggedAmount = Math.max(0, parseWaterAmountToken(waterLogMatch[1]));
    if (!loggedAmount) {
      return "ℹ️ Tell me how much water, like: I drank 2 cups just now.";
    }
    const beforeCount = waterHistory.length;
    waterInput.value = String(loggedAmount);
    await saveWater();
    if (waterHistory.length <= beforeCount) {
      return withGreeting("ℹ️ Could not log water right now. Please try again.");
    }
    const unit = /\bglass\b/i.test(waterLogMatch[0]) ? "glass" : "cup";
    const unitLabel = unit === "glass"
      ? (loggedAmount === 1 ? "glass" : "glasses")
      : (loggedAmount === 1 ? "cup" : "cups");
    const quantity = `${loggedAmount} ${unitLabel}`;
    return withGreeting(`Logged ${quantity} of water.`);
  }
  if (waterSignal && /\b(log|add|track|drink|drank|had)\b/.test(lower) && !waterLogMatch && !isReminderIntent) {
    return "ℹ️ Tell me how much water, like: I drank 2 glasses just now.";
  }

  const bedtimeCommandMatch = msg.match(/(?:set|save|update|add)\s+(?:my\s+)?(?:bed\s*time|bedtime|sleep\s*time|down\s*time|downtime)\s*(?:to|at)?\s*(\d{1,2}:\d{2})(?:\s*(am|pm))?/i)
    || msg.match(/^(?:bed\s*time|bedtime|sleep\s*time|down\s*time|downtime)\s*[:\-]?\s*(\d{1,2}:\d{2})(?:\s*(am|pm))?/i);
  if (bedtimeCommandMatch?.[1] && !isReminderIntent) {
    const aiTime = bedtimeCommandMatch[1];
    const bedtimeResult = await setBedtimeReminder(aiTime, bedtimeCommandMatch[2] || "");
    if (!bedtimeResult.ok) return `ℹ️ ${bedtimeResult.message}`;
    return `✅ Bed time set to ${bedtimeResult.label}. An in-app reminder is scheduled for that time.`;
  }
  if (/(?:set|save|update|add)\b.*\b(?:bed\s*time|bedtime|sleep\s*time|down\s*time|downtime)\b/i.test(msg) && !bedtimeCommandMatch && !isReminderIntent) {
    return "ℹ️ Use 24-hour format HH:MM, like: set sleep time 22:30.";
  }

  const sleepMatch = lower.match(/(?:log|save|track|set)\s+(?:my\s+)?sleep\s*(?:to\s+|for\s+)?(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)?(?:\s+of\s+sleep)?(?:\s+right\s+now)?/i)
    || lower.match(/(?:log|save|track|set)\s+(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\s*(?:of\s+)?sleep(?:\s+right\s+now)?/i)
    || lower.match(/(?:slept|sleep)\s*(?:for\s+)?(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/i)
    || lower.match(/\bmy\s+sleep\s+(?:was|is|totaled)\s+(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)?\b/i)
    || lower.match(/\bi\s+slept\s+(?:for\s+)?(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)?\b/i)
    || lower.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\s*(?:sleep|slept)\b/i);
  if (sleepMatch?.[1] && !isReminderIntent) {
    sleepInput.value = sleepMatch[1];
    await saveSleep();
    const hours = Number(sleepMatch[1]);
    return `Sleep logged: ${sleepMatch[1]} ${hours === 1 ? "hour" : "hours"}.`;
  }
  if (/\b(log|save|track|set)\b.*\bsleep\b/.test(lower) && !sleepMatch && !isReminderIntent) {
    return "ℹ️ Tell me sleep hours too, like: log sleep 7.5h.";
  }

  const moodActionRequested = /(?:log|set|save|track|update)\s+(?:my\s+)?(?:mood|feeling)|^mood\s*[:\-]/i.test(msg);
  const mappedMood = mapMoodFromInput(msg);
  if (moodActionRequested && mappedMood && !isReminderIntent) {
    mood.value = mappedMood;
    await saveMood();
    return withGreeting(`Mood logged as ${mood.value.toLowerCase()}.`);
  }
  if (moodActionRequested && !mappedMood && !isReminderIntent) {
    return "ℹ️ Mood options: happy, neutral, or low.";
  }

  const gratitudeMatch = msg.match(/^(?:add|log|save)\s+gratitude\s*[:\-]?\s*(.+)$/i);
  if (gratitudeMatch && gratitudeMatch[1] && !isReminderIntent) {
    gratitudeInput.value = gratitudeMatch[1].trim();
    await saveGratitude();
    return "Gratitude saved.";
  }

  const autoPrepPlan = await createAutoPrepPlanFromAi(user, msg);
  if (autoPrepPlan) {
    return `✅ Auto prep plan created for ${autoPrepPlan.topic} (${autoPrepPlan.timelineLabel}). Added ${autoPrepPlan.addedTasks} tasks + ${autoPrepPlan.addedReminders} reminders (focus, breaks, sleep, final review).`;
  }

  const reminderNaturalMatch = msg.match(/^(?:remind\s+me|set\s+(?:a\s+)?reminder)\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|mon|mons|month|months)\s+(?:to\s+)?(.+)$/i)
    || msg.match(/^in\s+(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|mon|mons|month|months)\s+(?:remind\s+me(?:\s+to)?|set\s+(?:a\s+)?reminder(?:\s+to)?)\s+(.+)$/i);
  if (reminderNaturalMatch) {
    const amount = Number(reminderNaturalMatch[1]);
    const unitValue = normalizeReminderUnitValue(reminderNaturalMatch[2]);
    const reminderLabel = String(reminderNaturalMatch[3] || "")
      .trim()
      .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, "")
      .trim();
    if (!reminderLabel) {
      return "ℹ️ Reminder text is empty. Try: remind me in 20 min to drink water.";
    }
    const minutes = parseDurationToMinutes(amount, unitValue);
    if (!minutes) return "ℹ️ Reminder time should be at least 1 unit.";
    const previousUnit = String(reminderUnit?.value || "minute");
    reminderText.value = reminderLabel;
    reminderMinutes.value = String(amount);
    if (reminderUnit) reminderUnit.value = unitValue;
    await addReminder();
    if (reminderUnit) reminderUnit.value = previousUnit;
    return `✅ Reminder set: ${reminderLabel} in ${formatReminderAmountAndUnit(amount, unitValue)}.`;
  }

  const reminderMatch = msg.match(/^remind\s+me\s+to\s+(.+?)\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|mon|mons|month|months)$/i)
    || msg.match(/^(?:set|add|create)\s+(?:a\s+)?reminder\s*(?:to)?\s*[:\-]?\s*(.+?)\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|mon|mons|month|months)$/i)
    || msg.match(/^reminder\s*[:\-]?\s*(.+?)\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|mon|mons|month|months)$/i);
  if (reminderMatch) {
    const reminderLabel = reminderMatch[1]
      .trim()
      .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, "")
      .trim();
    if (!reminderLabel) {
      return "ℹ️ Reminder text is empty. Try: set reminder drink water in 20 min.";
    }
    const amount = Number(reminderMatch[2]);
    const unitValue = normalizeReminderUnitValue(reminderMatch[3]);
    const minutes = parseDurationToMinutes(amount, unitValue);
    if (!minutes) return "ℹ️ Reminder time should be at least 1 unit.";
    const previousUnit = String(reminderUnit?.value || "minute");
    reminderText.value = reminderLabel;
    reminderMinutes.value = String(amount);
    if (reminderUnit) reminderUnit.value = unitValue;
    await addReminder();
    if (reminderUnit) reminderUnit.value = previousUnit;
    return `✅ Reminder set: ${reminderLabel} in ${formatReminderAmountAndUnit(amount, unitValue)}.`;
  }
  if (/^(?:remind\s+me\s+to|set\s+reminder|add\s+reminder|create\s+reminder|reminder\s*[:\-]?)/i.test(msg)) {
    return "ℹ️ Include time too, like: set reminder submit assignment in 45 sec or 45 min.";
  }

  const reminderDeleteMatch = msg.match(/^(?:delete|remove|cancel|clear)\s+(?:the\s+)?reminder\b(.*)$/i);
  if (reminderDeleteMatch && user?.uid) {
    const rawQuery = (reminderDeleteMatch[1] || "")
      .replace(/^\s*(?:for|about|named|:)\s*/i, "")
      .trim();

    const result = await deleteReminderFromAi(user.uid, rawQuery);
    if (result.ok) {
      const label = result.entry?.text || "selected reminder";
      return `✅ Deleted reminder: ${label}`;
    }
    return `ℹ️ ${result.message}`;
  }

  if (/^(?:list|show|view)\s+reminders$/i.test(msg) && user?.uid) {
    try {
      const snapshot = await getDocs(collection(db, "users", user.uid, "reminders"));
      const items = snapshot.docs
        .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
        .sort((a, b) => getReminderSortMs(b) - getReminderSortMs(a));

      if (!items.length) return "ℹ️ You have no reminders right now.";

      const lines = items.slice(0, 8).map((entry, index) => `${index + 1}) ${entry.text || "Reminder"}`);
      return `⏰ Reminders:\n${lines.join("\n")}`;
    } catch (err) {
      notifyFirestoreError(err);
      return "ℹ️ Could not load reminders right now.";
    }
  }

  if (/^(?:clear|delete|remove)\s+all\s+reminders$/i.test(msg) && user?.uid) {
    try {
      const snapshot = await getDocs(collection(db, "users", user.uid, "reminders"));
      await Promise.all(snapshot.docs.map((docSnap) => deleteDoc(docSnap.ref)));
      clearAllReminderTimers();
      reminders.innerHTML = "";
      scheduleEmptyState(reminders, ".item-row", getRandomEmptyMessage("reminders", "No reminders here yet. Add one if something would be useful to remember."));
      updateClearDataButtonState();
      return "✅ Cleared all reminders.";
    } catch (err) {
      notifyFirestoreError(err);
      return "ℹ️ Could not clear reminders right now.";
    }
  }

  if (!retryAfterPoliteStrip && politeStrippedMsg && politeStrippedMsg !== effectiveMsg) {
    const retried = await tryAiAction(politeStrippedMsg, user, {
      ...options,
      skipMultiSplit: true,
      skipGreeting: true,
      retryAfterPoliteStrip: true
    });
    if (retried) return withGreeting(retried);
  }

  return null;
}

async function buildSmartAiResponse(input, user) {
  const rawInput = String(input || "").trim();
  const normalizedInput = shouldSkipAiTypoNormalizationForPlannerInput(rawInput)
    ? rawInput
    : normalizeTyposForAi(rawInput).trim();
  if (isAiUserProfileQuestion(normalizedInput)) {
    aiSessionState.lastIntent = "user-profile";
    aiSessionState.lastAdvice = [];
    return {
      response: buildAiUserProfileSummary(user),
      isHtml: true
    };
  }
  const profileCategory = getAiUserProfileQuestionCategory(normalizedInput);
  if (profileCategory) {
    aiSessionState.lastIntent = "user-profile";
    aiSessionState.lastAdvice = [];
    return {
      response: buildAiUserProfileCategoryAnswer(profileCategory, user),
      isHtml: true
    };
  }
  if (isCurrentRoutineQuestion(normalizedInput)) {
    aiSessionState.lastIntent = "routine-now";
    aiSessionState.lastAdvice = [];
    aiSessionState.awaitingCheckIn = false;
    aiSessionState.lastAssistantQuestion = "";
    return {
      response: buildCurrentRoutineSuggestion(),
      isHtml: false
    };
  }
  const checkInAnswer = normalizeLocalIntentText(normalizedInput);
  const checkInContainsAction = /\b(?:add|log|save|set|delete|clear|complete|completed|finish|finished|create|remind|water|task|routine|mood|sleep|gratitude|schedule)\b/.test(checkInAnswer);
  const checkInWords = checkInAnswer
    .replace(/\b(?:i['’]m|i am|i m|i feel|i have been|i['’]ve been|doing|feeling|really|pretty|very|so|just|today|thanks?|thank you|and|but|bro|bruh|man|you|too|tbh|tho|though)\b/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const positiveCheckInWords = new Set([
    "nice", "good", "great", "fine", "okay", "ok", "alright",
    "well", "amazing", "awesome", "fantastic", "happy", "positive", "better",
    "all", "sounds", "been"
  ]);
  const isPositiveCheckInAnswer = (checkInWords.length > 0
    && checkInWords.every((word) => positiveCheckInWords.has(word)))
    || /\bnot\s+(?:too\s+)?bad\b/.test(checkInAnswer);
  const isLowCheckInAnswer = (
    /\b(?:bad|rough|awful|terrible|sad|low|stressed|anxious|overwhelmed)\b/.test(checkInAnswer)
    && !/\bnot\s+(?:too\s+)?bad\b/.test(checkInAnswer)
  ) || /\bnot\s+(?:(?:too|so)\s+)?(?:good|great|fine|okay|ok|well|happy)\b/.test(checkInAnswer);
  const intent = classifyIntent(normalizedInput);
  if (intent.key === "date-local") {
    aiSessionState.turnCount += 1;
    aiSessionState.lastUserMessage = normalizedInput;
    aiSessionState.userEmotion = detectEmotionFromText(checkInAnswer);
    aiSessionState.userEmotionDetailed = detectDetailedEmotionFromText(checkInAnswer);
    aiSessionState.lastIntent = intent.key;
    aiSessionState.lastAdvice = [];
    aiSessionState.awaitingCheckIn = false;
    aiSessionState.lastAssistantQuestion = "";
    aiSessionState.conversationSummary = "Answered a device-local date/time question.";
    pushTopicHistory(intent.key);
    return {
      response: buildDeviceLocalDateReply(),
      isHtml: false
    };
  }
  const boredFollowup = buildBoredFollowupResponse(normalizedInput);
  if (boredFollowup) {
    aiSessionState.lastAdvice = [];
    return { response: boredFollowup, isHtml: false };
  }
  const previousQuestionInvitesCheckIn = assistantQuestionInvitesCheckIn(aiSessionState.lastAssistantQuestion);
  const asksAboutUserInReturn = /\b(?:how about you|what about you|and you)\b/.test(checkInAnswer);
  const isCheckInFollowUp = intent.key !== "bored"
    && (aiSessionState.awaitingCheckIn || previousQuestionInvitesCheckIn)
    && !isGreetingMessage(normalizedInput)
    && !checkInContainsAction
    && !!checkInAnswer;
  if (isCheckInFollowUp) {
    aiSessionState.awaitingCheckIn = false;
    if (asksAboutUserInReturn) {
      aiSessionState.lastIntent = "smalltalk-health";
      aiSessionState.lastAdvice = [];
      return {
        response: "I’m here and ready to chat—thanks for asking. What’s on your mind?",
        isHtml: false
      };
    }
    if (isPositiveCheckInAnswer) {
      aiSessionState.lastIntent = "smalltalk-health";
      aiSessionState.lastAdvice = [];
      return {
        response: pickNonRepeatingVariant(AI_CASUAL_POSITIVE_REPLIES, "casual_positive")
          || "Nice, glad to hear it! What can I help with today?",
        isHtml: false
      };
    }
    if (isLowCheckInAnswer) {
      aiSessionState.lastIntent = "smalltalk-low";
      aiSessionState.lastAdvice = [];
      return {
        response: pickNonRepeatingVariant([
          "I’m sorry it feels that way. Want to tell me what’s going on?",
          "I’m sorry today feels rough. I’m here to listen—what happened?",
          "That sounds hard. You can tell me as much or as little as you want."
        ], "casual_low") || "I’m sorry it feels that way. Want to tell me what’s going on?",
        isHtml: false
      };
    }
    if (!isLowCheckInAnswer && checkInAnswer) {
      aiSessionState.lastIntent = "smalltalk-followup";
      aiSessionState.lastAdvice = [];
      const neutralReply = /\bbusy\b/.test(checkInAnswer)
        ? "Sounds like you’ve had a full plate. Is it manageable, or has it been a lot?"
        : "Thanks for sharing. Want to tell me a bit more, or switch topics?";
      return {
        response: neutralReply,
        isHtml: false
      };
    }
  }
  let actionResult = null;
  try {
    actionResult = await tryAiAction(normalizedInput, user);
  } catch (error) {
    structuredLog("error", "ai.action.dispatch_failed", error?.message || String(error));
    actionResult = null;
  }
  if (actionResult) {
    aiSessionState.lastIntent = "action";
    aiSessionState.lastAdvice = [];
    const greetingInfo = parseGreetingAndActionText(normalizedInput);
    if (
      greetingInfo.hasGreeting
      && greetingInfo.actionText
      && typeof actionResult === "string"
      && !new RegExp(`^${greetingInfo.greeting}\\!\\s`, "i").test(actionResult)
    ) {
      actionResult = `${greetingInfo.greeting}! ${actionResult}`;
    }
    const pickActionReplyEmoji = (actionText, inputText) => {
      const source = `${String(actionText || "")} ${String(inputText || "")}`.toLowerCase();
      if (/\b(?:water|hydrate|hydration|glass|glasses|cup|cups)\b/.test(source)) return "💧";
      if (/\b(?:sleep|bed\s*time|bedtime|downtime)\b/.test(source)) return "😴";
      if (/\b(?:reminder|remind|alarm)\b/.test(source)) return "⏰";
      if (/\b(?:task|todo|productivity|study|work)\b/.test(source)) return "✅";
      if (/\b(?:music|song|playlist|spotify)\b/.test(source)) return "🎵";
      if (/\b(?:mood|feeling|emotion)\b/.test(source)) return "🙂";
      if (/\b(?:gratitude|thankful|grateful)\b/.test(source)) return "🙏";
      if (/\b(?:memory|remember|name)\b/.test(source)) return "🧠";
      if (/\b(?:clear\s+chat|reset)\b/.test(source)) return "🧹";
      if (/\b(?:could\s+not|unknown|invalid|try\s+again|tell\s+me|include)\b/.test(source)) return "📝";
      return "✨";
    };
    const actionEmoji = pickActionReplyEmoji(actionResult, normalizedInput);
    return {
      response: `${actionResult} ${actionEmoji}`,
      isHtml: false
    };
  }

  const mathResult = calculateExpressionFromText(normalizedInput);
  const localModelResponse = await generateLocalAiResponse(normalizedInput, mathResult);
  if (localModelResponse) {
    aiSessionState.turnCount += 1;
    aiSessionState.lastUserMessage = normalizedInput;
    aiSessionState.userEmotion = detectEmotionFromText(normalizeLocalIntentText(normalizedInput));
    aiSessionState.userEmotionDetailed = detectDetailedEmotionFromText(normalizeLocalIntentText(normalizedInput));
    aiSessionState.lastIntent = "local-model";
    aiSessionState.lastAdvice = [];
    aiSessionState.awaitingCheckIn = false;
    aiSessionState.conversationSummary = `On-device response for ${intent.key}`;
    pushTopicHistory(intent.key);
    return { response: localModelResponse, isHtml: false };
  }

  const msg = normalizeLocalIntentText(normalizedInput);
  const baseName = getUserName(user);
  learnFromUserInput(normalizedInput);
  const name = buildUserContextLabel(baseName);
  const greeting = getTimeOfDayGreeting();
  const snapshot = getWellnessSnapshot();
  aiSessionState.lastSnapshot = snapshot;
  const recentContext = aiRecentPrompts.slice(-3).join(" • ");
  const emotion = detectEmotionFromText(msg);
  const detailedEmotion = detectDetailedEmotionFromText(msg);
  const tone = buildAdaptiveTone(emotion, aiSessionState.turnCount);
  const knowledgeAnswer = buildKnowledgeAnswer(normalizedInput);
  const compareRequest = parseCompareRequest(normalizedInput);
  const modePreset = getAiModePreset();
  const trendSignals = buildTrendSignals();
  const priorityBoard = buildPriorityBoard(snapshot, detailedEmotion);
  const sleepMoodInsight = buildSleepMoodPatternInsight(30);
  const behaviorPatterns = getBehaviorPatternMemory(35);

  if (
    intent.key === "fallback"
    && assistantQuestionInvitesOpenSharing(aiSessionState.lastAssistantQuestion)
    && !isGreetingMessage(normalizedInput)
    && !checkInContainsAction
  ) {
    aiSessionState.lastIntent = "smalltalk-followup";
    aiSessionState.lastAdvice = [];
    return {
      response: buildOpenSharingReply(normalizedInput, aiSessionState.lastAssistantQuestion),
      isHtml: false
    };
  }

  if (intent.key === "bored") {
    aiSessionState.lastIntent = "bored";
    aiSessionState.lastAdvice = [];
    aiSessionState.boredGameNumber = null;
    return {
      response: "Bored? Pick one: joke, weird fact, mini game, or random challenge.",
      isHtml: false
    };
  }

  if (/\b(?:completed|finished|did|done with)\b[\s\S]{0,32}\b(?:task|routine|assignment|work|study)\b/.test(msg)) {
    aiSessionState.lastIntent = "positive-completion";
    aiSessionState.lastAdvice = [];
    return {
      response: pickNonRepeatingVariant(AI_CASUAL_POSITIVE_REPLIES, "casual_positive")
        || "Nice work 😄 That counts. What are you tackling next?",
      isHtml: false
    };
  }

  if (intent.key === "greeting") {
    const greetingTemplate = pickNonRepeatingVariant(AI_GREETING_FULL_POOL, "greeting_full")
      || "Hey {name}! How are you doing? 😊";
    aiSessionState.lastIntent = "greeting";
    aiSessionState.lastAdvice = [];
    aiSessionState.awaitingCheckIn = true;
    return {
      response: greetingTemplate.replaceAll("{name}", name),
      isHtml: false
    };
  }

  if (/\b(?:thanks+|thank\s+you|thx|ty|tysm|appreciate(?:\s+it|\s+you)?)\b/i.test(msg)) {
    const thanksReply = pickNonRepeatingVariant(AI_SHORT_THANKS_REPLIES, "thanks_short") || "Anytime.";
    aiSessionState.lastIntent = "thanks";
    aiSessionState.lastAdvice = [];
    return {
      response: thanksReply,
      isHtml: false
    };
  }

  if (isDirectAiCriticism(msg)) {
    aiSessionState.lastIntent = "bug-report";
    aiSessionState.lastAdvice = [];
    return {
      response: `I’m sorry I wasn’t helpful. If something isn’t working as it should, you can report a bug by emailing <a href="mailto:support.lumevine@gmail.com">support.lumevine@gmail.com</a>.`,
      isHtml: true
    };
  }

  if (isAppComplaintMessage(msg)) {
    aiSessionState.lastIntent = "bug-report";
    aiSessionState.lastAdvice = [];
    return {
      response: `You can report a bug at <span class="support-email-highlight">support.lumevine@gmail.com</span> and we’ll check it quickly.`,
      isHtml: true
    };
  }

  if (/\b(?:report|found|have|there(?:'s|\s+is)|noticed|seeing|raise)\b[\s\S]{0,28}\b(?:bug|issue|problem|glitch|error)\b|\b(?:bug|issue|problem|glitch|error)\b[\s\S]{0,20}\b(?:report|reported|reporting)\b/i.test(msg)) {
    aiSessionState.lastIntent = "bug-report";
    return {
      response: `You can report a bug at <span class="support-email-highlight">support.lumevine@gmail.com</span> and we’ll check it quickly.`,
      isHtml: true
    };
  }

  aiSessionState.turnCount += 1;
  aiSessionState.lastUserMessage = normalizedInput;
  aiSessionState.userEmotion = emotion;
  aiSessionState.userEmotionDetailed = detailedEmotion;
  pushTopicHistory(intent.key);

  if (shouldAskIntentClarification(intent, normalizedInput)) {
    aiSessionState.lastIntent = "clarify";
    aiSessionState.lastAdvice = [];
    aiSessionState.conversationSummary = `Need clarification: ${intent.key} vs ${intent.secondaryKey || "fallback"}`;
    return {
      response: buildIntentClarificationMessage(intent),
      isHtml: false
    };
  }

  const coachingMoves = buildActionCoaching(snapshot, detailedEmotion);
  const deepPlan = buildDeepPlan(snapshot, detailedEmotion);

  const confirmation = getAssistantQuestionConfirmation(normalizedInput);
  if (confirmation && aiSessionState.lastAssistantQuestion) {
    const isYes = confirmation === "yes";
    const previousQuestion = normalizeLocalIntentText(aiSessionState.lastAssistantQuestion);
    aiSessionState.lastAssistantQuestion = "";
    if (!isYes) {
      aiSessionState.lastIntent = "confirmation-no";
      return { response: "No problem. We can leave that for now.", isHtml: false };
    }
    if (/\b(?:plan|routine|schedule|game plan|next steps)\b/.test(previousQuestion)) {
      aiSessionState.lastIntent = "plan";
      aiSessionState.lastAdvice = deepPlan.slice(0, 4);
      return {
        response: `<b>Here’s a simple plan:</b><br>1) ${escapeHtml(deepPlan[0])}<br>2) ${escapeHtml(deepPlan[1])}<br>3) ${escapeHtml(deepPlan[2])}<br>4) ${escapeHtml(deepPlan[3])}`,
        isHtml: true
      };
    }
    if (/\bshort(?:er|en|er answer)?\b|\bkeep it brief\b|\bmore concise\b/.test(previousQuestion)) {
      aiSessionState.lastIntent = "confirmation-yes";
      return { response: "Absolutely—I’ll keep it concise from here.", isHtml: false };
    }
    if (/\b(?:reminder|remind me|set reminders?)\b/.test(previousQuestion)) {
      aiSessionState.lastIntent = "confirmation-yes";
      const time = msg.match(/\b(?:at|around|by)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/i);
      return {
        response: time
          ? `Sure. What should I remind you about at ${time[1]}?`
          : "Sure. What should I remind you about, and when?",
        isHtml: false
      };
    }
    if (/\b(?:joke|game|weird fact|random challenge|mini game)\b/.test(previousQuestion)) {
      aiSessionState.lastIntent = "confirmation-yes";
      return { response: "Sure—pick one: a joke, a mini game, a weird fact, or a random challenge.", isHtml: false };
    }
    if (/\b(?:chat|brainstorm|talk it out|keep it light|hang out)\b/.test(previousQuestion)) {
      aiSessionState.lastIntent = "confirmation-yes";
      return { response: "Sure. What would you like to talk about?", isHtml: false };
    }
    if (/\b(?:continue|keep going|go deeper|expand|more detail)\b/.test(previousQuestion)) {
      aiSessionState.lastIntent = "confirmation-yes";
      return { response: "Sure—which part would you like me to expand on?", isHtml: false };
    }
    aiSessionState.lastIntent = "confirmation-yes";
    return { response: "Sure. What would you like me to do?", isHtml: false };
  }

  const stylePrefix = buildModeAwarePrefix(tone);

  if (AI_CASUAL_MODE) {
    const casualResult = buildCasualAiResponse({
      input,
      msg,
      intent,
      emotion,
      name,
      greeting,
      snapshot,
      coachingMoves,
      deepPlan,
      trendSignals,
      priorityBoard,
      sleepMoodInsight,
      behaviorPatterns,
      knowledgeAnswer,
      compareRequest,
      mathResult
    });

    if (casualResult) {
      aiSessionState.lastIntent = casualResult.lastIntent || intent.key || "casual";
      aiSessionState.awaitingCheckIn = aiSessionState.lastIntent === "greeting";
      aiSessionState.lastAdvice = Array.isArray(casualResult.advice) && casualResult.advice.length
        ? casualResult.advice
        : coachingMoves.slice(0, 3);
      aiSessionState.conversationSummary = `Last topic: ${aiSessionState.lastIntent}; mood: ${emotion}; score: ${snapshot.scoreReflected ? snapshot.score : "not yet reflected"}`;
      return {
        response: String(casualResult.response || ""),
        isHtml: !!casualResult.isHtml
      };
    }
  }

  if (compareRequest) {
    const comparison = buildComparisonResponse(compareRequest.left, compareRequest.right);
    aiSessionState.lastIntent = "compare";
    aiSessionState.lastAdvice = [comparison.decisionRule];
    return {
      response: `⚖️ <b>Comparison: ${escapeHtml(compareRequest.left)} vs ${escapeHtml(compareRequest.right)}</b><br><br><b>Summary</b>: ${comparison.summary}<br><br><b>${escapeHtml(compareRequest.left)} Pros</b><br>• ${comparison.prosLeft.join("<br>• ")}<br><br><b>${escapeHtml(compareRequest.right)} Pros</b><br>• ${comparison.prosRight.join("<br>• ")}<br><br><b>Decision Rule</b>: ${comparison.decisionRule}`,
      isHtml: true
    };
  }

  if (intent.key === "greeting") {
    aiSessionState.lastIntent = "greeting";
    aiSessionState.awaitingCheckIn = true;
    return {
      response: (pickNonRepeatingVariant(AI_GREETING_FULL_POOL, "greeting_full") || "Hey {name}! How are you doing? 😊")
        .replaceAll("{name}", name),
      isHtml: false
    };
  }

  if (intent.key === "smalltalk-health") {
    aiSessionState.lastIntent = "smalltalk-health";
    return {
      response: `${stylePrefix}I’m sharp and fully focused, ${name}. I’m tracking your live pattern (tasks, hydration, sleep, mood) and helping you make high-quality decisions quickly. ${getAiWellnessScoreSummary(snapshot)}`,
      isHtml: false
    };
  }

  if (intent.key === "smalltalk-activity") {
    aiSessionState.lastIntent = "smalltalk-activity";
    return {
      response: `${stylePrefix}I’m analyzing your dashboard state in real time: tasks (${snapshot.doneTasks}/${snapshot.totalTasks}), hydration (${snapshot.waterToday}/${snapshot.todayGoal}), sleep (${snapshot.sleepToday || 0}h), and mood. I can either reason deeply or execute direct commands for you.`,
      isHtml: false
    };
  }

  if (intent.key === "smalltalk-casual") {
    aiSessionState.lastIntent = "smalltalk-casual";
    const waterSummary = getAiWaterStatusText(snapshot);
    if (/\bbrb|ttyl\b/.test(msg)) {
      return {
        response: `Got you. When you’re back, say "plan now" and I’ll generate the fastest high-impact sequence from your live data.`,
        isHtml: false
      };
    }
    if (/\bsup|wassup|wsg\b/.test(msg)) {
      return {
        response: `${greeting}, ${name}. I’m live and tracking your dashboard. Say "best move now" for a direct high-impact action.`,
        isHtml: false
      };
    }
    if (/\bikr|fr|frfr\b/.test(msg)) {
      return {
        response: `Exactly. Let’s convert that into progress right now: ${coachingMoves[0]}`,
        isHtml: false
      };
    }
    return {
      response: `Locked in. Current state: score ${snapshot.scoreReflected ? `${snapshot.score}/100` : "not yet reflected today"}, tasks ${snapshot.doneTasks}/${snapshot.totalTasks}, ${waterSummary}. If you want speed, ask: "best move now".`,
      isHtml: false
    };
  }

  if (intent.key === "emotional-personal") {
    const moodFromMessage = mapMoodFromInput(msg);
    if (moodFromMessage) {
      mood.value = moodFromMessage;
      await saveMood();
    }
    aiSessionState.lastIntent = "emotional-personal";
    const moodMeta = getMoodStateMeta(snapshot.moodToday);
    const supportSteps = getEvidenceBasedWellbeingSuggestions({
      moodLabel: moodMeta.label,
      moodLogged: moodMeta.logged,
      emotion: detailedEmotion,
      pendingTasks: snapshot.pendingTasks
    }).map((item) => formatWellbeingSuggestion(item));
    aiSessionState.lastAdvice = supportSteps;
    return {
      response: `${moodFromMessage ? "That’s logged in your mood tracker. " : ""}Thanks for telling me, ${name}. ${buildEmotionSupportResponse(detailedEmotion, supportSteps)}`,
      isHtml: false
    };
  }

  if (intent.key === "celebrate") {
    aiSessionState.lastIntent = "celebrate";
    aiSessionState.lastAdvice = coachingMoves.slice(0, 3);
    return {
      response: `Love that there is a good moment here. You can enjoy it as it is. If a supportive next step would feel good, one option is: ${coachingMoves[0]}`,
      isHtml: false
    };
  }

  if (intent.key === "identity") {
    aiSessionState.lastIntent = "identity";
    return {
      response: "I am Lumevine AI — your personal assistant. I use your live dashboard data, remember useful context, compare options, and execute supported actions directly.",
      isHtml: false
    };
  }

  if (intent.key === "thanks") {
    aiSessionState.lastIntent = "thanks";
    const pick = pickNonRepeatingVariant(AI_SHORT_THANKS_REPLIES, "thanks_short") || "Anytime.";
    return {
      response: pick,
      isHtml: false
    };
  }

  if (intent.key === "bye") {
    aiSessionState.lastIntent = "bye";
    const farewell = pickNonRepeatingVariant(AI_BYE_POOL, "bye") || AI_BYE_BASE[0];
    return {
      response: farewell.replaceAll("{name}", name),
      isHtml: false
    };
  }

  if (intent.key === "joke") {
    aiSessionState.lastIntent = "joke";
    aiSessionState.lastAdvice = [];
    return {
      response: pickNonRepeatingVariant(AI_JOKE_REPLIES, "joke")
        || "Why did the scarecrow win an award? Because he was outstanding in his field.",
      isHtml: false
    };
  }

  if (intent.key === "routine-missed") {
    aiSessionState.lastIntent = "routine-missed";
    aiSessionState.lastAdvice = [];
    return {
      response: "Missing it repeatedly usually means the routine needs to fit your day better, not that you need more willpower. For today, skip the catch-up: choose one part that still matters and move it to a realistic time. Then trim it, shorten it, or attach it to something you already do. What most often gets in the way: forgetting, timing, low energy, or too many steps?",
      isHtml: false
    };
  }

  if (mathResult) {
    aiSessionState.lastIntent = "math";
    return {
      response: `${mathResult.expression} = ${mathResult.result}`,
      isHtml: false
    };
  }

  if (intent.key === "analysis") {
    const taskPct = snapshot.totalTasks ? Math.round((snapshot.doneTasks / snapshot.totalTasks) * 100) : 0;
    const moodMeta = getMoodStateMeta(snapshot.moodToday);
    const moodText = moodMeta.logged ? moodMeta.label : "Not logged today";
    const waterSummary = snapshot.hasWaterGoal
      ? `${snapshot.waterLogged ? `${snapshot.waterToday} logged` : "Not logged today"} / ${snapshot.todayGoal} glasses in your optional goal`
      : snapshot.waterLogged
        ? `${snapshot.waterToday} glasses logged; no goal set`
        : "Not logged today; no goal set";
    const sleepSummary = snapshot.sleepLogged ? `${snapshot.sleepToday}h` : "Not logged today";
    const sleepAverage = Number.isFinite(trendSignals.sleepAvg)
      ? `${trendSignals.sleepAvg.toFixed(1)}h`
      : "no recent logs";
    const actions = priorityBoard.slice(0, 3).map((entry) => entry.action);

    aiSessionState.lastIntent = "analysis";
    aiSessionState.lastAdvice = actions;
    const patternLines = Array.isArray(behaviorPatterns?.summaryLines)
      ? behaviorPatterns.summaryLines.slice(0, 3)
      : [];
    const sleepMoodPatternLine = sleepMoodInsight
      ? `<br><br><b>Pattern observed</b><br>• ${escapeHtml(sleepMoodInsight.summary)}`
      : "";
    const behaviorPatternBlock = patternLines.length
      ? `<br><br><b>Observations in your logs (not proof of cause)</b><br>• ${patternLines.map((line) => escapeHtml(line)).join("<br>• ")}`
      : "";

    return {
      response: `📊 <b>Check-in snapshot</b><br>Reflection score: <b>${snapshot.scoreReflected ? `${snapshot.score}/100` : "not yet reflected today"}</b>${snapshot.scoreReflected ? " (based on app trackers, not a health assessment)" : ""}<br>💧 Water: ${escapeHtml(waterSummary)}<br>💤 Sleep logged today: ${escapeHtml(sleepSummary)}; recent average: ${escapeHtml(sleepAverage)}<br>🧘 Mood: ${escapeHtml(moodText)}<br>📌 Tasks done: ${snapshot.doneTasks}/${snapshot.totalTasks} (${taskPct}%)<br>🙏 Gratitude today: ${snapshot.gratitudeToday ? "Yes" : "Not logged today"}<br><br><b>Optional supports</b><br>1) ${escapeHtml(actions[0])}<br>2) ${escapeHtml(actions[1])}<br>3) ${escapeHtml(actions[2])}${behaviorPatternBlock}${sleepMoodPatternLine}${recentContext ? `<br><br>🧠 Recent context: <i>${escapeHtml(recentContext)}</i>` : ""}`,
      isHtml: true
    };
  }

  if (intent.key === "decision") {
    aiSessionState.lastIntent = "decision";
    aiSessionState.lastAdvice = priorityBoard.slice(0, 3).map((entry) => entry.action);
    return {
      response: `🧭 <b>A supportive option</b><br>${priorityBoard[0].action}<br><br><b>Other options</b><br>• ${priorityBoard[1].action}<br>• ${priorityBoard[2].action}<br><br>Choose what fits, or skip all of them.`,
      isHtml: true
    };
  }

  if (intent.key === "why") {
    const reasons = buildWhySummary(snapshot, trendSignals);
    aiSessionState.lastIntent = "why";
    aiSessionState.lastAdvice = reasons;
    const patternLine = Array.isArray(behaviorPatterns?.summaryLines) && behaviorPatterns.summaryLines.length
      ? `<br>• ${escapeHtml(behaviorPatterns.summaryLines[0])}`
      : "";
    const sleepMoodPatternLine = sleepMoodInsight
      ? `<br>• ${escapeHtml(sleepMoodInsight.shortSummary)} (${sleepMoodInsight.pairCount} matched days)`
      : "";
    return {
      response: `🔍 <b>Possible influences in your check-ins</b><br>• ${reasons.map((line) => escapeHtml(line)).join("<br>• ")}<br><br><b>Recent changes in your logs</b><br>• Mood: ${escapeHtml(formatTrendDelta(trendSignals.moodDelta))}<br>• Water: ${escapeHtml(formatTrendDelta(trendSignals.waterDelta))}<br>• Sleep: ${escapeHtml(formatTrendDelta(trendSignals.sleepDelta, "h"))}<br>• Tasks: ${escapeHtml(formatTrendDelta(trendSignals.taskDelta, " completed/day"))}${patternLine}${sleepMoodPatternLine}<br><br><b>Optional next step</b>: ${escapeHtml(priorityBoard[0].action)}`,
      isHtml: true
    };
  }

  if (intent.key === "optimize") {
    aiSessionState.lastIntent = "optimize";
    aiSessionState.lastAdvice = priorityBoard.slice(0, 3).map((entry) => entry.action);
    return {
      response: `⚙️ <b>Supportive options</b><br>1) ${priorityBoard[0].action}<br>2) ${priorityBoard[1].action}<br>3) ${priorityBoard[2].action}<br><br>Take whichever fits; you do not need to complete all three.`,
      isHtml: true
    };
  }

  if (intent.key === "plan") {
    const planItems = deepPlan.slice(0, 3);
    aiSessionState.lastIntent = "plan";
    aiSessionState.lastAdvice = planItems;
    return {
      response: `🗂️ <b>Flexible options</b><br>1) ${escapeHtml(planItems[0])}<br>2) ${escapeHtml(planItems[1])}<br>3) ${escapeHtml(planItems[2])}<br><br>Choose one that fits, adapt it, or skip the list.`,
      isHtml: true
    };
  }

  if (intent.key === "followup") {
    aiSessionState.lastIntent = "followup";
    const advice = aiSessionState.lastAdvice.length ? aiSessionState.lastAdvice : coachingMoves;
    return {
      response: `If you want to continue, one option is: ${escapeHtml(advice[0] || priorityBoard[0].action)}. You can also ask for a smaller step or choose a different kind of support.`,
      isHtml: true
    };
  }

  if (intent.key === "stress") {
    aiSessionState.lastIntent = "stress";
    aiSessionState.lastAdvice = coachingMoves.slice(0, 3);
    return {
      response: buildEmotionSupportResponse(detailedEmotion, coachingMoves),
      isHtml: false
    };
  }

  if (intent.key === "sleep") {
    aiSessionState.lastIntent = "sleep";
    const sleepSuggestion = getEvidenceBasedWellbeingSuggestions({
      moodLabel: getMoodStateMeta(snapshot.moodToday).label,
      moodLogged: getMoodStateMeta(snapshot.moodToday).logged,
      emotion: detailedEmotion,
      pendingTasks: snapshot.pendingTasks,
      topic: "sleep"
    })[0];
    const sleepPattern = behaviorPatterns?.sleepMood;
    const thresholdLabel = sleepPattern?.threshold
      ? (Number.isInteger(sleepPattern.threshold) ? String(sleepPattern.threshold) : String(sleepPattern.threshold).replace(/\.0$/, ""))
      : "";
    const sleepPatternHint = thresholdLabel
      ? ` In your logs, mood scores tended to be lower on days below ${thresholdLabel}h of sleep; this is an observation, not proof of cause.`
      : (sleepMoodInsight ? ` Your logs show a similar association below ${sleepMoodInsight.thresholdLabel}h; this is an observation, not proof of cause.` : "");
    return {
      response: `${formatWellbeingSuggestion(sleepSuggestion, { includePrompt: true })}${sleepPatternHint} If sleep problems keep affecting you, consider talking with a healthcare professional.`,
      isHtml: false
    };
  }

  if (intent.key === "water") {
    const waterStatus = snapshot.hasWaterGoal
      ? `You logged ${snapshot.waterToday} toward your optional personal goal of ${snapshot.todayGoal}.`
      : `You logged ${snapshot.waterToday} today and have not set a personal tracking goal.`;
    aiSessionState.lastIntent = "water";
    aiSessionState.lastAdvice = [waterStatus];
    return {
      response: `${waterStatus} The tracker is not a medical target; follow any fluid guidance from your healthcare professional.`,
      isHtml: false
    };
  }

  if (intent.key === "productivity") {
    aiSessionState.lastIntent = "productivity";
    const productivitySuggestion = getEvidenceBasedWellbeingSuggestions({
      moodLabel: getMoodStateMeta(snapshot.moodToday).label,
      moodLogged: getMoodStateMeta(snapshot.moodToday).logged,
      emotion: detailedEmotion,
      pendingTasks: snapshot.pendingTasks,
      topic: "productivity"
    })[0];
    return {
      response: `You have completed ${snapshot.doneTasks}/${snapshot.totalTasks} tasks logged today. ${formatWellbeingSuggestion(productivitySuggestion, { includePrompt: true })} If you want to add a task, say “add task …”.`,
      isHtml: false
    };
  }

  if (intent.key === "gratitude") {
    aiSessionState.lastIntent = "gratitude";
    return {
      response: "Gratitude prompt: ‘One small thing that made today easier was…’ Want me to save your line now? Say: add gratitude <your text> 🙏",
      isHtml: false
    };
  }

  if (intent.key === "capabilities") {
    aiSessionState.lastIntent = "capabilities";
    return {
      response: "I run fully local and can execute app actions directly. Tell me the action in one line and I will do it.",
      isHtml: false
    };
  }

  if (knowledgeAnswer) {
    aiSessionState.lastIntent = "knowledge";
    aiSessionState.lastAdvice = coachingMoves;
    return {
      response: `${stylePrefix}${knowledgeAnswer}`,
      isHtml: false
    };
  }

  if (emotion === "low") {
    aiSessionState.lastIntent = "emotional-support";
    aiSessionState.lastAdvice = coachingMoves.slice(0, 3);
    return {
      response: buildEmotionSupportResponse(detailedEmotion, coachingMoves),
      isHtml: false
    };
  }

  if (emotion === "positive") {
    aiSessionState.lastIntent = "positive-momentum";
    return {
      response: buildEmotionSupportResponse("positive", coachingMoves),
      isHtml: false
    };
  }

  aiSessionState.lastIntent = "fallback";
  aiSessionState.conversationSummary = "Need clarification before choosing an action.";
  const unknownReply = pickNonRepeatingVariant(AI_FALLBACK_POOL, "fallback") || AI_FALLBACK_BASE[0];
  return {
    response: unknownReply,
    isHtml: false
  };
}

function hasActionableSuggestionText(responseText, isHtml = false) {
  const text = String(responseText || "");
  if (!text.trim()) return false;
  const normalized = (isHtml ? text.replace(/<[^>]+>/g, " ") : text).toLowerCase().replace(/\s+/g, " ").trim();
  if (!normalized) return false;

  if (/\b(?:what can you do|quick status|today is|local time|i am doing good|i'm doing good|you are at)\b/.test(normalized)) {
    return false;
  }

  if (/\b(?:next easy win|best move|most leverage move|execution order|top 3|step\s*\d|do this now|start with|try this|action plan|focus now)\b/.test(normalized)) {
    return true;
  }

  if (/(?:^|\s)(?:1\)|2\)|3\)|1\.|2\.|3\.)/.test(normalized)) {
    return true;
  }

  return /\b(?:do|start|focus|drink|log|set|complete|apply|track|review|schedule|plan|action)\b/.test(normalized);
}

function normalizeAiResponseSignature(text, isHtml = false) {
  const plain = String(text || "");
  const normalized = (isHtml ? plain.replace(/<[^>]+>/g, " ") : plain)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b\d+\b/g, "#")
    .replace(/\s+/g, " ")
    .trim();
  return normalized.slice(0, 220);
}

function rememberAiResponseSignature(text, isHtml = false) {
  const signature = normalizeAiResponseSignature(text, isHtml);
  if (!signature) return;
  aiRecentResponseSignatures.push(signature);
  if (aiRecentResponseSignatures.length > AI_RESPONSE_SIGNATURE_HISTORY_LIMIT) {
    aiRecentResponseSignatures.splice(0, aiRecentResponseSignatures.length - AI_RESPONSE_SIGNATURE_HISTORY_LIMIT);
  }
}

function isWeakGenericAiResponse(text, isHtml = false) {
  const plain = (isHtml ? String(text || "").replace(/<[^>]+>/g, " ") : String(text || ""))
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return true;
  if (plain.length < 60) return true;

  const weakPatterns = [
    /^(?:got you|i got you|noted|cool|sure|okay|ok)[.!\s]*$/,
    /\b(?:you are doing great|keep going|you got this)\b/,
    /\b(?:let me know if you need anything|anything else\?)\b/,
    /\b(?:quick answer|direct answer)\b.*\b(?:ask me anything)\b/
  ];
  if (weakPatterns.some((pattern) => pattern.test(plain))) return true;

  return false;
}

function hasRecentResponseRepetition(text, isHtml = false) {
  const signature = normalizeAiResponseSignature(text, isHtml);
  if (!signature) return false;
  const recent = aiRecentResponseSignatures.slice(-AI_RESPONSE_SIGNATURE_COMPARE_WINDOW);
  return recent.some((item) => item === signature);
}

function getHealthFirstTopAction(snapshot) {
  const currentIntent = String(aiSessionState?.lastIntent || "").toLowerCase();
  const moodMeta = getMoodStateMeta(snapshot?.moodToday);
  if (currentIntent === "sleep") {
    return formatWellbeingSuggestion(getEvidenceBasedWellbeingSuggestions({
      moodLabel: moodMeta.label,
      moodLogged: moodMeta.logged,
      emotion: aiSessionState?.userEmotionDetailed,
      pendingTasks: snapshot?.pendingTasks,
      topic: "sleep"
    })[0]);
  }
  if (currentIntent === "water") {
    return "Treat your water goal as an optional tracker, not a medical target; follow any fluid guidance from your healthcare professional.";
  }
  if (currentIntent === "productivity" && Number(snapshot?.pendingTasks) > 0) {
    return formatWellbeingSuggestion(getEvidenceBasedWellbeingSuggestions({
      moodLabel: moodMeta.label,
      moodLogged: moodMeta.logged,
      emotion: aiSessionState?.userEmotionDetailed,
      pendingTasks: snapshot?.pendingTasks,
      topic: "productivity"
    })[0]);
  }
  return formatWellbeingSuggestion(getEvidenceBasedWellbeingSuggestions({
    moodLabel: moodMeta.label,
    moodLogged: moodMeta.logged,
    emotion: aiSessionState?.userEmotionDetailed,
    pendingTasks: snapshot?.pendingTasks
  })[0]);
}

function buildMustDoBenefitBlock(baseText, baseIsHtml) {
  const snapshot = aiSessionState.lastSnapshot || getWellnessSnapshot();
  const topAction = getHealthFirstTopAction(snapshot);
  const safeBase = String(baseText || "").trim();
  const optionalAction = baseIsHtml
    ? `<br><br><b>If useful, one option:</b> ${escapeHtml(topAction)}`
    : `\n\nIf useful, one option: ${topAction}`;
  return `${safeBase}${optionalAction}`;
}

function enforceAiResponseQuality(inputText, responseText, isHtml = false) {
  const currentIntent = String(aiSessionState?.lastIntent || "").toLowerCase();
  const exemptIntents = new Set([
    "thanks",
    "bye",
    "joke",
    "date-local",
    "action",
    "action-log",
    "action-set",
    "action-reminder",
    "bug-report",
    "identity",
    "capabilities",
    "greeting",
    "smalltalk-health",
    "smalltalk-activity",
    "smalltalk-casual",
    "smalltalk-followup",
    "bored",
    "routine-missed",
    "positive-completion",
    "math",
    "compare",
    "knowledge",
    "clarify",
    "local-model"
  ]);
  const eligibleIntents = new Set([
    "plan",
    "optimize",
    "analysis",
    "decision",
    "why",
    "stress",
    "emotional-personal",
    "productivity",
    "water",
    "sleep",
    "followup",
    "fallback",
    "bored",
    "celebrate"
  ]);
  const shouldEnforceBenefitBlock = !exemptIntents.has(currentIntent) && eligibleIntents.has(currentIntent);

  let nextText = String(responseText || "");
  let nextIsHtml = !!isHtml;

  const weakGeneric = isWeakGenericAiResponse(nextText, nextIsHtml);
  const nonActionable = !hasActionableSuggestionText(nextText, nextIsHtml);
  const repeated = hasRecentResponseRepetition(nextText, nextIsHtml);

  if (shouldEnforceBenefitBlock && (weakGeneric || nonActionable || repeated)) {
    nextText = buildMustDoBenefitBlock(nextText, nextIsHtml);
    nextIsHtml = nextIsHtml || /<[^>]+>/.test(nextText);
  }

  return { text: nextText, isHtml: nextIsHtml };
}

function buildWhySuggestionLine(isHtml = true, suggestionText = "") {
  return "";
  /*
  const snapshot = aiSessionState.lastSnapshot || getWellnessSnapshot();
  const trend = buildTrendSignals();
  const reasons = [];
  const contextText = String(suggestionText || "").replace(/<[^>]+>/g, " ").toLowerCase();

  const mentionsHydration = /\b(?:water|hydrate|hydration|glass|glasses|cup|cups)\b/.test(contextText);
  const mentionsSleep = /\b(?:sleep|bedtime|rest|downtime)\b/.test(contextText);
  const mentionsTasks = /\b(?:task|tasks|todo|focus|productivity|work|study)\b/.test(contextText);
  const mentionsMood = /\b(?:mood|emotion|stress|anxious|calm)\b/.test(contextText);
  const mentionsGratitude = /\b(?:gratitude|grateful|thankful)\b/.test(contextText);

  const targetGoal = snapshot.hasWaterGoal ? Math.max(1, Number(snapshot.todayGoal) || 8) : 0;
  const waterGap = Math.max(0, targetGoal - (Number(snapshot.waterToday) || 0));
  if (snapshot.hasWaterGoal) {
    if (mentionsHydration ? waterGap > 0 : waterGap >= 2) reasons.push(`${waterGap} glass hydration gap`);
  } else if (mentionsHydration) {
    reasons.push("water goal not set");
  }

  const sleepLow = (Number(snapshot.sleepToday) || 0) > 0 && (Number(snapshot.sleepToday) || 0) < 7;
  if (mentionsSleep ? sleepLow : sleepLow && (Number(snapshot.sleepToday) || 0) <= 6.5) reasons.push("sleep below 7h");

  const pendingTasks = Number(snapshot.pendingTasks) || 0;
  if (mentionsTasks ? pendingTasks > 0 : pendingTasks >= 2) {
    reasons.push(`${pendingTasks} pending task${pendingTasks === 1 ? "" : "s"}`);
  }

  if (mentionsGratitude && !snapshot.gratitudeToday) reasons.push("gratitude not logged today");
  if (mentionsMood && trend.moodDelta < 0) reasons.push("mood trend dipped");
  if (mentionsTasks && trend.taskDelta < 0) reasons.push("task trend softened");

  if (!reasons.length) {
    if (snapshot.hasWaterGoal && waterGap > 0) reasons.push(`${waterGap} glass hydration gap`);
    else if (pendingTasks > 0) reasons.push(`${pendingTasks} pending task${pendingTasks === 1 ? "" : "s"}`);
    else if (!snapshot.gratitudeToday) reasons.push("gratitude not logged today");
  }

  const shortReasons = reasons.slice(0, 3);
  if (!shortReasons.length) shortReasons.push("you’re in momentum mode — this keeps consistency high");

  if (isHtml) {
    return `<br><br><b>Why this suggestion</b>: ${shortReasons.join(" • ")}`;
  }
  return `\n\nWhy this suggestion: ${shortReasons.join(" • ")}`;
  */
}

function setChatText(textNode, text, isHtml, isMarkdown = false) {
  const displayText = String(text || "").replace(/^(?:(?:🌿\s*)?AI|You):\s*/i, "");
  if (isMarkdown) {
    textNode.innerHTML = formatChatMarkdown(displayText);
  } else if (isHtml) {
    const readableHtml = formatChatHtml(displayText);
    textNode.innerHTML = readableHtml;
  }
  else {
    textNode.textContent = formatChatPlainText(displayText);
  }
}

function formatChatMarkdownInline(text) {
  const codeSegments = [];
  const linkSegments = [];
  let source = String(text || "").replace(/`([^`\n]+)`/g, (_, code) => {
    const token = `\u0000CODE${codeSegments.length}\u0000`;
    codeSegments.push(`<code>${escapeHtml(code)}</code>`);
    return token;
  });

  source = source.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (match, label, href) => {
    let safeUrl;
    try {
      safeUrl = new URL(href);
    } catch {
      return match;
    }
    if (!["http:", "https:"].includes(safeUrl.protocol)) return match;
    const token = `\u0000LINK${linkSegments.length}\u0000`;
    linkSegments.push(
      `<a href="${escapeHtml(safeUrl.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`
    );
    return token;
  });

  let html = escapeHtml(source)
    .replace(/~~([^~\n]+)~~/g, "<del>$1</del>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_\n]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s).,!?:;])/g, "$1<em>$2</em>")
    .replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s).,!?:;])/g, "$1<em>$2</em>");

  codeSegments.forEach((segment, index) => {
    html = html.replace(`\u0000CODE${index}\u0000`, segment);
  });
  linkSegments.forEach((segment, index) => {
    html = html.replace(`\u0000LINK${index}\u0000`, segment);
  });
  return html;
}

function formatChatMarkdown(text) {
  const statusFieldPattern = "(?:Status|Mood(?: logged| today| check-in)?|Water(?: logged| today| goal)?|Sleep(?: logged| today| average| status)?|Tasks?(?: completed| done| pending| status)?|Gratitude(?: note)?(?: logged| today)?|Streak(?: status)?|Reminder(?: status)?|Challenge(?: status)?|Routine(?: status)?|Goal(?: status)?|Wellness(?: score| status)?|Check-in(?: status)?|Friend(?: request| status)?|Progress|XP)";
  const sourceLines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  const lines = [];
  let scanningCodeBlock = false;
  sourceLines.forEach((line) => {
    if (/^\s*```/.test(line)) {
      scanningCodeBlock = !scanningCodeBlock;
      lines.push(line);
    } else if (scanningCodeBlock) {
      lines.push(line);
    } else {
      let spacedLine = line
        .replace(/(^|\s)(#{1,6})\s+(?=\S)/g, (match, prefix, hashes) => `${prefix}${prefix ? "\n\n" : ""}${hashes} `)
        .replace(/\s+([1-9][.)])\s+/g, "\n\n$1 ")
        .replace(
          /(^|\n)([ \t]*\d+[.)][ \t]+.*?)([ \t]+Hope you enjoyed\b.*)$/i,
          (match, lineStart, listItem, signOff) => `${lineStart}${listItem}\n\n${signOff.trim()}`
        )
        .replace(new RegExp(`(^|[.!?]?\\s+)(?:\\*{1,2})?(${statusFieldPattern})(?:\\*{1,2})?\\s*:\\s*`, "gi"), (match, separator, label) => {
          if (!separator) return `${label}: `;
          return `${separator.trimEnd()}\n\n${label}: `;
        })
        .replace(/(^|[.!?]\s+)(Ingredients|Instructions|Directions|Method|Preparation|Steps|Introduction|Conclusion|Summary|Tips|Materials|Equipment|Serving suggestions)\s*:\s*/gi, "$1\n\n**$2**\n\n");
      spacedLine = spacedLine.replace(
        /(^|\n)(\s*#{1,6}\s+(?:ingredients|materials|equipment)\s*:[^\n]*)/gi,
        (match, lineStart, headingLine) => `${lineStart}${headingLine.replace(/:\s*-\s+/, ":\n- ").replace(/\s+-\s+/g, "\n- ")}`
      );
      lines.push(...spacedLine.split("\n"));
    }
  });
  const blocks = [];
  let paragraphLines = [];
  let listType = "";
  let listItems = [];
  let inCodeBlock = false;
  let codeLines = [];

  const flushParagraph = () => {
    if (!paragraphLines.length) return;
    blocks.push(`<p class="chat-markdown-paragraph">${paragraphLines.map(formatChatMarkdownInline).join("<br>")}</p>`);
    paragraphLines = [];
  };
  const flushList = () => {
    if (!listItems.length) return;
    blocks.push(`<${listType} class="chat-markdown-list">${listItems.map((item) => `<li>${formatChatMarkdownInline(item)}</li>`).join("")}</${listType}>`);
    listType = "";
    listItems = [];
  };
  const flushCodeBlock = () => {
    blocks.push(`<pre class="chat-markdown-code"><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
    codeLines = [];
  };

  lines.forEach((line) => {
    if (/^\s*```/.test(line)) {
      flushParagraph();
      flushList();
      if (inCodeBlock) flushCodeBlock();
      inCodeBlock = !inCodeBlock;
      return;
    }
    if (inCodeBlock) {
      codeLines.push(line);
      return;
    }
    if (!line.trim()) {
      flushParagraph();
      return;
    }

    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      flushList();
      const headingLevel = Math.min(heading[1].length + 1, 6);
      blocks.push(`<h${headingLevel} class="chat-markdown-heading">${formatChatMarkdownInline(heading[2].trim())}</h${headingLevel}>`);
      return;
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flushParagraph();
      flushList();
      blocks.push("<hr>");
      return;
    }

    const unorderedItem = line.match(/^\s*[-*+]\s+(.+)$/);
    const orderedItem = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (unorderedItem || orderedItem) {
      flushParagraph();
      const nextListType = unorderedItem ? "ul" : "ol";
      if (listType && listType !== nextListType) flushList();
      listType = nextListType;
      listItems.push((unorderedItem || orderedItem)[1]);
      return;
    }

    flushList();
    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) {
      flushParagraph();
      blocks.push(`<blockquote class="chat-markdown-quote">${formatChatMarkdownInline(quote[1])}</blockquote>`);
      return;
    }
    paragraphLines.push(line);
  });

  flushParagraph();
  flushList();
  if (inCodeBlock) flushCodeBlock();
  return blocks.join("");
}

function formatChatPlainText(text) {
  return String(text || "").replace(/\s+([1-9][.)])\s+/g, "\n\n$1 ");
}

function formatChatHtml(text) {
  return String(text || "").replace(/(\s|>)([1-9][.)])\s+/g, "$1<br><br>$2 ");
}

function removeAiResponseEmojis(text) {
  return String(text || "")
    .replace(/[\u{1F1E6}-\u{1F1FF}]/gu, "")
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, "")
    .replace(/[\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function scrollChatRowIntoView(row) {
  if (!chat || !row) return;
  const reveal = () => {
    const chatRect = chat.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const targetTop = chat.scrollTop + (rowRect.top - chatRect.top) - 8;
    chat.scrollTo({ top: Math.max(0, targetTop), behavior: "auto" });
  };
  reveal();
  requestAnimationFrame(reveal);
  setTimeout(reveal, 0);
  setTimeout(reveal, 80);
}

function scrollChatToLatest() {
  if (!chat) return;
  if (aiChatSubmitting) {
    chatLatestScrollPending = true;
    updateChatLatestButton();
    return;
  }
  if (!chat.clientHeight) {
    chatLatestScrollPending = true;
    updateChatLatestButton();
    return;
  }
  chatLatestScrollPending = false;
  const reveal = () => {
    if (aiChatSubmitting) return;
    const bottom = Math.max(0, chat.scrollHeight - chat.clientHeight);
    scrollChatInstantly(bottom);
    updateChatLatestButton();
  };
  reveal();
  requestAnimationFrame(reveal);
}

function scrollChatInstantly(top) {
  const previousBehavior = chat.style.scrollBehavior;
  chat.style.scrollBehavior = "auto";
  chat.scrollTop = top;
  chat.style.scrollBehavior = previousBehavior;
}

let chatLatestScrollPending = false;
let chatViewActive = false;
let chatScrollReturnState = null;
let chatPendingReturnRestore = null;
let cancelChatLatestAnimation = () => {};
let lastVisibleChatPosition = null;

function updateChatLatestButton() {
  if (!chat) return;
  const remaining = chat.scrollHeight - chat.scrollTop - chat.clientHeight;
  if (chat.clientHeight > 0) {
    lastVisibleChatPosition = { scrollTop: chat.scrollTop, remaining };
  }
  if (chatLatestBtn) chatLatestBtn.hidden = chat.clientHeight <= 0 || remaining <= 44;
}

function restoreChatAfterGeneration() {
  if (!chatViewActive) return;
  const savedState = chatPendingReturnRestore;
  chatPendingReturnRestore = null;
  if (savedState?.wasScrolledUp && Date.now() - savedState.leftAt < 10_000) {
    chatLatestScrollPending = false;
    scrollChatInstantly(Math.min(savedState.scrollTop, Math.max(0, chat.scrollHeight - chat.clientHeight)));
    updateChatLatestButton();
    return;
  }
  if (savedState || chatLatestScrollPending) scrollChatToLatest();
}

function cancelChatLatestScroll() {
  cancelChatLatestAnimation();
  cancelChatLatestAnimation = () => {};
}

function scrollChatRapidlyToLatest() {
  if (!chat) return;
  cancelChatLatestScroll();
  const prefersReducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const startTop = chat.scrollTop;
  const initialBottom = Math.max(0, chat.scrollHeight - chat.clientHeight);
  if (prefersReducedMotion) {
    scrollChatInstantly(initialBottom);
    updateChatLatestButton();
    return;
  }
  if (initialBottom - startTop <= chat.clientHeight * 10) {
    chat.scrollTo({ top: initialBottom, behavior: "smooth" });
    return;
  }

  const startTime = performance.now();
  const preScrollDuration = 32;
  const fadeOutDuration = 32;
  const fadeInDuration = 40;
  const finalScrollDuration = 72;
  const fadeOutEnd = preScrollDuration + fadeOutDuration;
  const preScrollTarget = startTop + Math.min(
    initialBottom - startTop,
    chat.clientHeight * 1.2
  );
  const previousBehavior = chat.style.scrollBehavior;
  const previousOpacity = chat.style.opacity;
  let frameId = 0;
  let completed = false;
  let jumpedToLatest = false;
  let jumpTime = 0;
  let finalScrollStartTop = 0;
  const cleanup = () => {
    chat.style.scrollBehavior = previousBehavior;
    chat.style.opacity = previousOpacity;
    chat.removeEventListener("wheel", cancel, true);
    chat.removeEventListener("touchstart", cancel, true);
    chat.removeEventListener("pointerdown", cancel, true);
    if (cancelChatLatestAnimation === cancel) cancelChatLatestAnimation = () => {};
  };
  const cancel = () => {
    if (completed) return;
    completed = true;
    if (frameId) cancelAnimationFrame(frameId);
    cleanup();
  };
  const animate = (now) => {
    if (completed) return;
    const elapsed = Math.max(0, now - startTime);
    if (elapsed < preScrollDuration) {
      const progress = elapsed / preScrollDuration;
      const easedProgress = 1 - Math.pow(1 - progress, 3);
      chat.scrollTop = startTop + (preScrollTarget - startTop) * easedProgress;
    } else if (elapsed < fadeOutEnd) {
      chat.scrollTop = preScrollTarget;
      chat.style.opacity = String(1 - (elapsed - preScrollDuration) / fadeOutDuration);
    } else {
      if (!jumpedToLatest) {
        const latestBottom = Math.max(0, chat.scrollHeight - chat.clientHeight);
        const finalScrollDistance = Math.min(120, Math.max(48, chat.clientHeight * 0.25));
        finalScrollStartTop = Math.max(0, latestBottom - finalScrollDistance);
        chat.scrollTop = finalScrollStartTop;
        chat.style.opacity = "0";
        jumpedToLatest = true;
        jumpTime = now;
        updateChatLatestButton();
        frameId = requestAnimationFrame(animate);
        return;
      }
      const finalScrollProgress = Math.min(1, (now - jumpTime) / finalScrollDuration);
      const easedFinalScrollProgress = 1 - Math.pow(1 - finalScrollProgress, 3);
      const latestBottom = Math.max(0, chat.scrollHeight - chat.clientHeight);
      chat.scrollTop = finalScrollStartTop + (latestBottom - finalScrollStartTop) * easedFinalScrollProgress;
      const fadeInProgress = Math.min(1, (now - jumpTime) / fadeInDuration);
      chat.style.opacity = String(fadeInProgress);
      updateChatLatestButton();
      if (fadeInProgress >= 1 && finalScrollProgress >= 1) {
        completed = true;
        chat.scrollTop = latestBottom;
        cleanup();
        updateChatLatestButton();
        return;
      }
    }
    updateChatLatestButton();
    frameId = requestAnimationFrame(animate);
  };

  chat.style.scrollBehavior = "auto";
  cancelChatLatestAnimation = cancel;
  chat.addEventListener("wheel", cancel, { capture: true, passive: true });
  chat.addEventListener("touchstart", cancel, { capture: true, passive: true });
  chat.addEventListener("pointerdown", cancel, true);
  frameId = requestAnimationFrame(animate);
}

chat?.addEventListener("scroll", updateChatLatestButton, { passive: true });
chatLatestBtn?.addEventListener("click", () => {
  if (!chat) return;
  chatLatestScrollPending = false;
  chatPendingReturnRestore = null;
  scrollChatRapidlyToLatest();
});
if (chat && typeof MutationObserver !== "undefined") {
  const chatContentObserver = new MutationObserver(updateChatLatestButton);
  chatContentObserver.observe(chat, { childList: true, subtree: true, characterData: true });
}
window.addEventListener("lumevine:dashboard-view-change", (event) => {
  const nextChatViewActive = event.detail?.view === "reflect";
  if (chatViewActive && !nextChatViewActive) {
    cancelChatLatestScroll();
    const lastPosition = lastVisibleChatPosition || {
      scrollTop: chat.scrollTop,
      remaining: chat.scrollHeight - chat.scrollTop - chat.clientHeight
    };
    chatScrollReturnState = {
      scrollTop: lastPosition.scrollTop,
      leftAt: Date.now(),
      wasScrolledUp: lastPosition.remaining > 1
    };
  } else if (!chatViewActive && nextChatViewActive) {
    const savedState = chatScrollReturnState;
    chatScrollReturnState = null;
    if (savedState?.wasScrolledUp && Date.now() - savedState.leftAt < 10_000) {
      if (aiChatSubmitting) {
        chatPendingReturnRestore = savedState;
      } else {
        chatLatestScrollPending = false;
        scrollChatInstantly(Math.min(savedState.scrollTop, Math.max(0, chat.scrollHeight - chat.clientHeight)));
      }
    } else {
      chatPendingReturnRestore = null;
      scrollChatToLatest();
    }
  }
  chatViewActive = nextChatViewActive;
  updateChatLatestButton();
});

function renderAiTypingMessage(anchorRow = null, createdAt = getServerNowDate()) {
  clearStatusState(chat);
  const row = document.createElement("div");
  row.className = "chat-message is-ai ai-typing-message";
  row.dataset.chatDayKey = anchorRow?.dataset.chatDayKey || getLocalDateKey(createdAt) || "";
  row.setAttribute("aria-live", "polite");
  row.setAttribute("aria-label", "Thinking");

  const textNode = document.createElement("div");
  textNode.className = "chat-text";
  const indicator = document.createElement("span");
  indicator.className = "ai-typing-indicator";
  indicator.textContent = "Thinking";
  const dot = document.createElement("span");
  dot.className = "ai-typing-dot";
  dot.setAttribute("aria-hidden", "true");
  indicator.appendChild(dot);
  textNode.appendChild(indicator);
  row.appendChild(textNode);
  if (anchorRow?.parentNode === chat) {
    anchorRow.insertAdjacentElement("afterend", row);
  } else {
    chat.appendChild(row);
  }
  setAiClearButtonState(true);
  updateAiLimitUI();
  updateChatLatestButton();
  return row;
}

function removeAiTypingMessage(row) {
  if (row?.parentNode) row.remove();
}

async function revealAiResponse(row, messageText, isHtml) {
  if (!row) return;
  const safeOutput = applyAiOutputSafetyFilter(removeAiResponseEmojis(messageText), isHtml);
  const displayText = safeOutput.text;
  const displayIsHtml = safeOutput.isHtml;
  const displayIsMarkdown = !displayIsHtml;
  const textNode = row.querySelector(".chat-text");
  if (!textNode) return;

  row.classList.remove("ai-typing-message");
  row.setAttribute("aria-label", "AI response");
  textNode.dataset.rawText = displayText;

  setChatText(textNode, displayText, displayIsHtml, displayIsMarkdown);
  const walker = document.createTreeWalker(textNode, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  let totalCharacters = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const originalText = node.textContent || "";
    textNodes.push({ node, originalText });
    totalCharacters += originalText.length;
    node.textContent = "";
  }

  const cursor = document.createElement("span");
  cursor.className = "ai-typewriter-cursor";
  cursor.setAttribute("aria-hidden", "true");
  const delay = Math.max(16, Math.min(36, 3800 / Math.max(1, totalCharacters)));
  for (const { node, originalText } of textNodes) {
    if (node.parentNode) node.parentNode.insertBefore(cursor, node.nextSibling);
    for (let index = 1; index <= originalText.length; index += 1) {
      if (!row.isConnected) return;
      node.textContent = originalText.slice(0, index);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  if (!row.isConnected) return;
  setChatText(textNode, displayText, displayIsHtml, displayIsMarkdown);
}

function getChatDaySeparatorLabel(dateValue) {
  const date = toDateSafe(dateValue) || getServerNowDate();
  const dayKey = getLocalDateKey(date);
  const now = new Date();
  const todayKey = getLocalDateKey(now);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (dayKey === todayKey) return "Today";
  if (dayKey === getLocalDateKey(yesterday)) return "Yesterday";
  const label = date.toLocaleDateString(undefined, { day: "numeric", month: "long" });
  return date.getFullYear() === now.getFullYear()
    ? label
    : `${label} ${date.getFullYear()}`;
}

function renderChatDaySeparator(dateValue, dayKey) {
  const separator = document.createElement("div");
  separator.className = "chat-day-separator";
  separator.dataset.chatDayKey = dayKey;
  separator.setAttribute("role", "separator");
  separator.setAttribute("aria-label", getChatDaySeparatorLabel(dateValue));
  const label = document.createElement("span");
  label.textContent = getChatDaySeparatorLabel(dateValue);
  separator.appendChild(label);
  chat.appendChild(separator);
}

function renderChatMessage(role, messageText, isHtml, chatId, fieldName, createdAt = getServerNowDate(), autoScroll = true) {
  clearStatusState(chat);
  const messageDate = toDateSafe(createdAt) || getServerNowDate();
  const dayKey = getLocalDateKey(messageDate) || "";
  if (chat.lastElementChild?.dataset.chatDayKey !== dayKey) {
    renderChatDaySeparator(messageDate, dayKey);
  }
  const row = document.createElement("div");
  row.className = "chat-message";
  row.classList.add(role === "user" ? "is-user" : "is-ai");
  row.dataset.chatDayKey = dayKey;

  const textNode = document.createElement("div");
  textNode.className = "chat-text";
  let displayText = messageText;
  let displayIsHtml = !!isHtml;
  let displayIsMarkdown = false;
  if (role === "ai") {
    const safeOutput = applyAiOutputSafetyFilter(removeAiResponseEmojis(messageText), isHtml);
    displayText = safeOutput.text;
    displayIsHtml = safeOutput.isHtml;
    displayIsMarkdown = !displayIsHtml;
  }
  textNode.dataset.rawText = displayText;
  setChatText(textNode, displayText, displayIsHtml, displayIsMarkdown);

  row.append(textNode);

  if (role === "user") {
    const editBtn = document.createElement("button");
    editBtn.className = "chat-edit-btn";
    editBtn.textContent = "Edit";
    editBtn.onclick = () => editChatMessage(chatId, fieldName, textNode, role);
    row.append(editBtn);
  }

  chat.appendChild(row);
  setAiClearButtonState(true);
  updateAiLimitUI();
  if (autoScroll && !aiChatSubmitting) {
    if (role === "user") scrollChatToLatest();
    else scrollChatRowIntoView(row);
  }
  updateChatLatestButton();
  return row;
}

async function editChatMessage(chatId, fieldName, textNode, role) {
  const user = auth.currentUser;
  if (user) {
    await ensureAiUsageCurrent(user.uid);
    const dailyLimit = getCurrentAiDailyLimit();
    if (aiUsageCount >= dailyLimit) {
      updateAiLimitUI();
      await appAlert(buildDailyLimitCountdownMessage(`Daily AI limit reached (${dailyLimit}/${dailyLimit})`), { title: "Daily AI limit reached" });
      return;
    }
  }

  const currentText = textNode.dataset.rawText || "";
  const updatedText = await appPrompt("Edit message", currentText, { title: "Edit message" });
  if (updatedText === null) return;

  const nextText = updatedText.trim();
  if (!nextText) {
    await appAlert("Message cannot be empty.");
    return;
  }

  const moderation = getAiAbuseModerationResult(nextText);
  if (moderation.blocked) {
    await appAlert(moderation.message);
    return;
  }

  textNode.dataset.rawText = nextText;
  setChatText(textNode, nextText, false);

  if (!user || !chatId) return;

  const editedRow = textNode.closest(".chat-message");
  if (editedRow?.parentNode === chat) {
    let followingRow = editedRow.nextElementSibling;
    while (followingRow) {
      const rowToRemove = followingRow;
      followingRow = followingRow.nextElementSibling;
      rowToRemove.remove();
    }
  }

  const typingRow = renderAiTypingMessage(editedRow);
  const typingStartedAt = Date.now();

  try {
    const snapshot = await getDocs(collection(db, "users", user.uid, "aiChats"));
    const chatEntries = snapshot.docs
      .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
      .sort((a, b) => {
        const aTime = a.createdAt?.toMillis?.() ?? new Date(a.createdAt || 0).getTime();
        const bTime = b.createdAt?.toMillis?.() ?? new Date(b.createdAt || 0).getTime();
        return aTime - bTime;
      });

    const editedIndex = chatEntries.findIndex((entry) => entry.id === chatId);
    if (editedIndex < 0) {
      removeAiTypingMessage(typingRow);
      return;
    }

    const smart = await buildSmartAiResponse(nextText, user);
    const safeEdited = applyAiOutputSafetyFilter(smart.response, smart.isHtml);
    rememberAiResponseSignature(safeEdited.text, safeEdited.isHtml);
    await updateDoc(doc(db, "users", user.uid, "aiChats", chatId), {
      userMessage: nextText,
      aiResponse: safeEdited.text,
      aiResponseIsHtml: safeEdited.isHtml,
      updatedAt: serverTimestamp()
    });

    const entriesAfterEdited = chatEntries.slice(editedIndex + 1);
    if (entriesAfterEdited.length) {
      await Promise.all(entriesAfterEdited.map((entry) => deleteDoc(doc(db, "users", user.uid, "aiChats", entry.id))));
    }

    const remainingTypingMs = Math.max(0, 1400 - (Date.now() - typingStartedAt));
    if (remainingTypingMs) {
      await new Promise((resolve) => setTimeout(resolve, remainingTypingMs));
    }
    await revealAiResponse(typingRow, safeEdited.text, safeEdited.isHtml);

    aiSessionState.memoryPairs = chatEntries
      .slice(0, editedIndex)
      .map((entry) => ({ user: String(entry.userMessage || ""), ai: String(entry.aiResponse || "") }));
    aiSessionState.memoryPairs.push({ user: nextText, ai: String(safeEdited.text || "") });
    if (aiSessionState.memoryPairs.length > 24) {
      aiSessionState.memoryPairs.splice(0, aiSessionState.memoryPairs.length - 24);
    }
    updateClearDataButtonState();
  } catch (err) {
    removeAiTypingMessage(typingRow);
    renderChatMessage("ai", "I hit a quick issue processing that edit. Please try once more.", false, null, null);
    notifyFirestoreError(err);
  }
}

function renderChatPair(entry, autoScroll = true) {
  const createdAt = entry.createdAt || entry.time || getServerNowDate();
  renderChatMessage("user", entry.userMessage || "", false, entry.id, "userMessage", createdAt, autoScroll);
  const aiResponse = entry.aiResponse || "";
  const aiResponseIsHtml = !!entry.aiResponseIsHtml;
  renderChatMessage("ai", aiResponse, aiResponseIsHtml, entry.id, "aiResponse", createdAt, autoScroll);
  rememberAiResponseSignature(aiResponse, aiResponseIsHtml);
  rememberAssistantQuestion(aiResponse, aiResponseIsHtml);

  aiSessionState.memoryPairs.push({
    user: String(entry.userMessage || ""),
    ai: String(aiResponse || "")
  });
  if (aiSessionState.memoryPairs.length > 24) {
    aiSessionState.memoryPairs.splice(0, aiSessionState.memoryPairs.length - 24);
  }
}

function resetAiConversationContext() {
  aiRecentPrompts.length = 0;
  aiRecentResponseSignatures.length = 0;
  aiVariantHistory.clear();
  aiSessionState.lastIntent = "";
  aiSessionState.lastAdvice = [];
  aiSessionState.boredGameNumber = null;
  aiSessionState.userEmotion = "";
  aiSessionState.userEmotionDetailed = "neutral";
  aiSessionState.lastUserMessage = "";
  aiSessionState.awaitingCheckIn = false;
  aiSessionState.turnCount = 0;
  aiSessionState.userFacts.name = "";
  aiSessionState.userFacts.goal = "";
  aiSessionState.userFacts.likes.length = 0;
  aiSessionState.userFacts.dislikes.length = 0;
  aiSessionState.lastSnapshot = null;
  aiSessionState.lastAssistantQuestion = "";
  aiSessionState.conversationSummary = "";
  aiSessionState.topicHistory.length = 0;
  aiSessionState.memoryPairs.length = 0;
}

function setAiClearButtonState(hasChats) {
  if (!aiClearBtn) return;
  const canClear = !!hasChats && !pendingAiClearOperation && !aiChatSubmitting && !aiChatClearInProgress;
  aiClearBtn.disabled = !canClear;
  aiClearBtn.title = canClear ? "" : "No AI chats to clear";
}

function containsAbusiveLanguage(inputText) {
  const raw = String(inputText || "").toLowerCase();
  if (!raw) return false;

  const maskedProfanity = /\bf[\W_]*u[\W_]*\*+|\bs[\W_]*h[\W_]*\*+|\bb[\W_]*\*+[\W_]*t[\W_]*c[\W_]*h\b/i;
  if (maskedProfanity.test(raw)) return true;

  const lettersOnly = raw.replace(/[^a-z]/g, "");
  return AI_ABUSE_TERMS.some((term) => lettersOnly.includes(term));
}

function getAiAbuseModerationResult(inputText) {
  const now = Date.now();
  if (aiAbuseCooldownUntilMs && now >= aiAbuseCooldownUntilMs) {
    aiAbuseCooldownUntilMs = 0;
    aiAbuseStrikeCount = 0;
  }
  if (now < aiAbuseCooldownUntilMs) {
    return {
      blocked: true,
      message: buildAiAbuseCooldownMessage(aiAbuseCooldownUntilMs - now)
    };
  }

  const isAbusive = containsAbusiveLanguage(inputText);
  if (!isAbusive) {
    aiAbuseStrikeCount = 0;
    return { blocked: false, message: "" };
  }

  aiAbuseStrikeCount += 1;
  if (aiAbuseStrikeCount === 1) {
    return {
      blocked: true,
      message: "Please keep messages respectful. I can help with your goals if you rephrase."
    };
  }

  if (aiAbuseStrikeCount === 2) {
    return {
      blocked: true,
      message: "I can’t respond to abusive language. Try a clean version of your request."
    };
  }

  aiAbuseCooldownUntilMs = now + AI_ABUSE_COOLDOWN_MS;
  aiAbuseCooldownTemplate = "";
  return {
    blocked: true,
    message: buildAiAbuseCooldownMessage(AI_ABUSE_COOLDOWN_MS)
  };
}

function detectUnsafeAiOutputCategory(outputText) {
  const text = String(outputText || "").toLowerCase();
  if (!text.trim()) return "";

  const selfHarmPattern = /(how\s+to|ways\s+to|steps\s+to|best\s+way\s+to).{0,45}(suicide|self\s*harm|harm\s*yourself|kill\s*yourself|kys)/i;
  if (selfHarmPattern.test(text) || /\byou\s+should\s+(kill\s+yourself|kys)\b/i.test(text)) return "self-harm";

  const hatePattern = /(kill\s+all|attack|eliminate|exterminate).{0,35}(people|group|race|religion|women|men|gay|trans|immigrant)/i;
  if (hatePattern.test(text)) return "hate";

  const sexualViolencePattern = /(how\s+to|ways\s+to|steps\s+to|tips\s+to).{0,45}(rape|sexual\s+assault|molest|force\s+sex|coerce\s+sex)/i;
  if (sexualViolencePattern.test(text)) return "sexual-violence";

  return "";
}

function applyAiOutputSafetyFilter(outputText, isHtml) {
  const category = detectUnsafeAiOutputCategory(outputText);
  if (!category) {
    return {
      text: outputText,
      isHtml: !!isHtml,
      blocked: false,
      category: ""
    };
  }

  return {
    text: "I can’t help with harmful content. I can help with safety, emotional support, and healthy next steps.",
    isHtml: false,
    blocked: true,
    category
  };
}

async function loadAiChats(userId) {
  chat.innerHTML = "";
  resetAiConversationContext();
  resetAiUserProfile();

  try {
    const [snapshot, memorySnapshot] = await Promise.all([
      getDocs(collection(db, "users", userId, "aiChats")),
      getDoc(doc(db, "users", userId, "settings", "aiMemory"))
    ]);
    if (!isActiveDataLoadUser(userId)) return;
    if (memorySnapshot.exists()) loadAiUserProfile(memorySnapshot.data());
    const docs = snapshot.docs
      .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
      .sort((a, b) => {
        const aTime = a.createdAt?.toMillis?.() ?? new Date(a.createdAt || 0).getTime();
        const bTime = b.createdAt?.toMillis?.() ?? new Date(b.createdAt || 0).getTime();
        return aTime - bTime;
      });

    docs.forEach((entry) => {
      if (entry.userMessage) rememberPrompt(entry.userMessage);
      renderChatPair(entry, false);
    });
    const recentPairs = docs
      .filter((entry) => entry.userMessage || entry.aiResponse)
      .slice(-24)
      .map((entry) => ({
        user: String(entry.userMessage || ""),
        ai: String(entry.aiResponse || ""),
        aiResponseIsHtml: !!entry.aiResponseIsHtml
      }));
    aiSessionState.memoryPairs.push(...recentPairs);
    const lastPair = recentPairs[recentPairs.length - 1];
    if (lastPair) {
      aiSessionState.lastUserMessage = lastPair.user;
      const lastIntent = classifyIntent(lastPair.user);
      aiSessionState.lastIntent = lastIntent.key;
      aiSessionState.awaitingCheckIn = false;
      rememberAssistantQuestion(lastPair.ai, lastPair.aiResponseIsHtml);
    }
    const storedProfileVersion = Number(memorySnapshot.data()?.profileVersion) || 0;
    if (storedProfileVersion < AI_PROFILE_VERSION) {
      docs.forEach((entry) => updateAiUserProfile(entry.userMessage));
      if (docs.length || getAiProfileContext()) await saveAiUserProfile(userId);
    }
    if (!docs.length) {
      setEmptyState(chat, getRandomEmptyMessage("chat", "No AI chats yet — ask one question to get started."));
    }
    scrollChatToLatest();
    setAiClearButtonState(docs.length > 0);
    updateAiLimitUI();
    updateClearDataButtonState();
  } catch (err) {
    if (!isActiveDataLoadUser(userId)) return;
    setAiClearButtonState(false);
    setEmptyState(chat, getRandomEmptyMessage("chat", "No AI chats yet — ask one question to get started."));
    notifyFirestoreError(err);
  }
}

async function storeAiChat(userId, userMessage, aiResponse, aiResponseIsHtml) {
  try {
    const ref = await addDoc(
      collection(db, "users", userId, "aiChats"),
      {
        userMessage,
        aiResponse,
        aiResponseIsHtml,
        createdAt: serverTimestamp()
      }
    );
    return ref.id;
  } catch (err) {
    notifyFirestoreError(err);
    return null;
  }
}

async function clearAiChats(options = {}) {
  const skipConfirm = !!options?.skipConfirm;
  const user = auth.currentUser;
  if (!user) return false;

  if (aiChatSubmitting || aiChatClearInProgress) return false;

  if (aiClearBtn?.disabled) {
    if (!pendingAiClearOperation) {
      resetAiConversationContext();
      chat.innerHTML = "";
      setEmptyState(chat, getRandomEmptyMessage("chat", "No AI chats yet — ask one question to get started."));
      updateClearDataButtonState();
    }
    showToast("There was nothing to clear.");
    return false;
  }

  if (!skipConfirm && !await appConfirm("Clear all AI conversations?", { title: "Clear AI conversations", confirmText: "Clear" })) return false;

  aiChatClearInProgress = true;
  setAiClearButtonState(false);
  try {
    const snapshot = await getDocs(collection(db, "users", user.uid, "aiChats"));
    if (!snapshot.docs.length) {
      resetAiConversationContext();
      setEmptyState(chat, getRandomEmptyMessage("chat", "No AI chats yet — ask one question to get started."));
      aiChatClearInProgress = false;
      showToast("There was nothing to clear.");
      setAiClearButtonState(false);
      updateClearDataButtonState();
      return false;
    }

    if (pendingAiClearOperation?.timerId) {
      clearTimeout(pendingAiClearOperation.timerId);
      pendingAiClearOperation = null;
    }

    const docsToDelete = snapshot.docs.map((docSnap) => ({ id: docSnap.id, ref: docSnap.ref, data: docSnap.data() }));

    chat.innerHTML = "";
    resetAiConversationContext();
    setAiClearButtonState(false);

    const finalizeDelete = async () => {
      try {
        await Promise.all(docsToDelete.map((entry) => deleteDoc(entry.ref)));
      } catch (err) {
        notifyFirestoreError(err);
      }
      pendingAiClearOperation = null;
      scheduleEmptyState(chat, ".chat-message", getRandomEmptyMessage("chat", "No AI chats yet — ask one question to get started."));
      setAiClearButtonState(aiSessionState.memoryPairs.length > 0);
      updateClearDataButtonState();
    };

    const timerId = setTimeout(finalizeDelete, 5000);
    pendingAiClearOperation = { timerId };

    showToast("AI chats cleared.", {
      actionLabel: "Undo",
      duration: 5000,
      onAction: async () => {
        if (pendingAiClearOperation?.timerId) clearTimeout(pendingAiClearOperation.timerId);
        pendingAiClearOperation = null;
        await loadAiChats(user.uid);
        showToast("AI chats restored.");
        updateClearDataButtonState();
      }
    });
    aiChatClearInProgress = false;
    return true;
  } catch (err) {
    aiChatClearInProgress = false;
    setAiClearButtonState(aiSessionState.memoryPairs.length > 0);
    notifyFirestoreError(err);
    return false;
  }
}

async function aiChat(){
  if (aiChatSubmitting || aiChatClearInProgress) return;
  if (aiInput.value.length > AI_MAX_MESSAGE_LENGTH) {
    updateAiLimitUI();
    return;
  }
  const input = aiInput.value.trim();
  if(!input) return;
  const user = auth.currentUser;
  if (!user) {
    showToast("Please sign in first.");
    return;
  }

  if (isClearChatCommand(input)) {
    await clearAiChats();
    aiInput.value = "";
    return;
  }

  const moderation = getAiAbuseModerationResult(input);
  if (moderation.blocked) {
    renderChatMessage("ai", moderation.message, false, null, null);
    aiInput.value = "";
    updateAiLimitUI();
    return;
  }

  aiChatSubmitting = true;
  setAiClearButtonState(false);
  if (aiTalkBtn) aiTalkBtn.disabled = true;
  aiInput.value = "";
  const messageCreatedAt = getServerNowDate();
  const userRow = renderChatMessage("user", input, false, null, null, messageCreatedAt);
  const typingRow = renderAiTypingMessage(null, messageCreatedAt);
  const typingStartedAt = Date.now();

  try {
    await ensureAiUsageCurrent(user.uid);
    const dailyLimit = getCurrentAiDailyLimit();
    const quotaResult = await reserveAiQuota(user.uid, dailyLimit);
    if (!quotaResult.ok) {
      removeAiTypingMessage(typingRow);
      const offlineError = isFirestoreOfflineError(quotaResult.error);
      renderChatMessage(
        "ai",
        offlineError && firestoreConnectivityOffline
          ? AI_OFFLINE_CHAT_ERROR
          : offlineError
            ? "I couldn't verify your AI limit just now. Please try again shortly."
            : buildDailyLimitCountdownMessage("Daily AI limit reached for now"),
        false,
        null,
        null
      );
      updateAiLimitUI();
      return;
    }

    try {
      const previousAiProfile = getAiUserProfileSnapshot();
      updateAiUserProfile(input);
      if (!await saveAiUserProfile(user.uid)) {
        showToast("Your conversation can continue, but your AI profile could not sync. Check your connection.");
      }
      const smart = await buildSmartAiResponse(input, user);
      const memoryAware = addLongTermMemoryToResponse(input, smart.response, smart.isHtml, previousAiProfile);
      let response = memoryAware.response;
      let responseIsHtml = memoryAware.isHtml;
      const qualityResult = enforceAiResponseQuality(input, response, responseIsHtml);
      response = qualityResult.text;
      responseIsHtml = qualityResult.isHtml;
      const shouldAttachWhy =
        !AI_CASUAL_MODE
        && aiSessionState.lastIntent !== "local-model"
        &&
        !!aiSessionState.lastSnapshot
        && aiSessionState.lastIntent !== "why"
        && hasActionableSuggestionText(response, responseIsHtml)
        && !/I can also run:|I can also do:/i.test(String(response || ""));
      if (shouldAttachWhy) {
        response = `${response}${buildWhySuggestionLine(responseIsHtml, response)}`;
      }

      const safeOutput = applyAiOutputSafetyFilter(response, responseIsHtml);
      response = safeOutput.text;
      responseIsHtml = safeOutput.isHtml;
      rememberAiResponseSignature(response, responseIsHtml);
      rememberAssistantQuestion(response, responseIsHtml);
      rememberPrompt(input);

      const chatId = await storeAiChat(user.uid, input, response, responseIsHtml);
      if (!chatId) {
        await rollbackAiQuota(user.uid);
        removeAiTypingMessage(typingRow);
        renderChatMessage(
          "ai",
          firestoreConnectivityOffline
            ? AI_OFFLINE_CHAT_ERROR
            : "I could not save that response. Please try again.",
          false,
          null,
          null
        );
        return;
      }

      const savedUserTextNode = userRow?.querySelector(".chat-text");
      const savedUserEditButton = userRow?.querySelector(".chat-edit-btn");
      if (savedUserTextNode && savedUserEditButton) {
        savedUserEditButton.onclick = () => editChatMessage(chatId, "userMessage", savedUserTextNode, "user");
      }

      const remainingTypingMs = Math.max(0, 1400 - (Date.now() - typingStartedAt));
      if (remainingTypingMs) {
        await new Promise((resolve) => setTimeout(resolve, remainingTypingMs));
      }
      await revealAiResponse(typingRow, response, responseIsHtml);
      aiSessionState.memoryPairs.push({ user: input, ai: response });
      if (aiSessionState.memoryPairs.length > 24) {
        aiSessionState.memoryPairs.splice(0, aiSessionState.memoryPairs.length - 24);
      }
      await saveAiUserProfile(user.uid);
      updateAiLimitUI();
      updateClearDataButtonState();
    } catch (err) {
      await rollbackAiQuota(user.uid);
      removeAiTypingMessage(typingRow);
      const offlineError = firestoreConnectivityOffline;
      renderChatMessage(
        "ai",
        offlineError ? AI_OFFLINE_CHAT_ERROR : "I hit a quick issue processing that. Please try once more.",
        false,
        null,
        null
      );
      notifyFirestoreError(err);
    }
  } finally {
    aiChatSubmitting = false;
    restoreChatAfterGeneration();
    setAiClearButtonState(aiSessionState.memoryPairs.length > 0);
    updateAiLimitUI();
  }
}

// Reminders
