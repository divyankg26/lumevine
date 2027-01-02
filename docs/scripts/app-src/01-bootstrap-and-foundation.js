// Generated from scripts/app-src by build-app.mjs; edit the source fragments and rebuild.
// Keep the wellness score info popup usable even before Firebase finishes loading.
(() => {
  function getWellnessScoreMetaFallback(scoreValue = 0, calculated = true) {
    if (!calculated) {
      return {
        score: null,
        category: "Not Yet Reflected",
        status: "Your reflection will take shape after a check-in."
      };
    }
    const score = Math.max(0, Math.min(100, Math.round(Number(scoreValue) || 0)));
    if (score === 100) return { score, category: "Fully Supported", status: "All tracked supports are in place today" };
    if (score >= 80) return { score, category: "Well Supported", status: "Several supportive parts of today are in place" };
    if (score >= 60) return { score, category: "Steady", status: "Some steady supports are in place today" };
    if (score >= 40) return { score, category: "Taking Shape", status: "Today is beginning to take shape" };
    if (score >= 20) return { score, category: "Getting Started", status: "A gentle starting point for today" };
    return { score, category: "Getting Started", status: "A gentle starting point for today" };
  }

  window.openWellnessScoreInfoModal = function openWellnessScoreInfoModalFallback() {
    const modal = document.getElementById("wellnessScoreInfoModal");
    if (!modal) return;

    const scoreEl = document.getElementById("wellnessScore");
    const statusEl = document.getElementById("wellnessStatus");
    const categoryEl = document.getElementById("wellnessInfoCategory");
    const scoreLineEl = document.getElementById("wellnessInfoScore");
    const statusLineEl = document.getElementById("wellnessInfoStatus");
    const calculated = scoreEl?.dataset?.calculated !== "false";
    const score = calculated ? (Number(scoreEl?.dataset?.score) || 0) : null;
    const meta = getWellnessScoreMetaFallback(score, calculated);
    const status = scoreEl?.dataset?.status || statusEl?.textContent?.trim() || meta.status;

    if (categoryEl) categoryEl.innerText = meta.category;
    if (scoreLineEl) scoreLineEl.innerText = calculated ? `Score: ${meta.score}/100` : "Score: Waiting for today’s first log";
    if (statusLineEl) statusLineEl.innerText = `Status: ${status}`;
    modal.style.display = "flex";
  };

  window.closeWellnessScoreInfoModal = function closeWellnessScoreInfoModalFallback(event) {
    const modal = document.getElementById("wellnessScoreInfoModal");
    if (event && event.currentTarget === modal && event.target !== modal) return;
    if (modal) modal.style.display = "none";
  };
})();

window.setInterval(() => {
  if (typeof console.clear === "function") console.clear();
}, 5 * 60 * 1000);

// Firebase imports are loaded dynamically so the split app can run as a classic script.
(async () => {
"use strict";

const firebaseAppModule = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js");
const firestoreModule = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js");
const authModule = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js");

const { initializeApp, getApps } = firebaseAppModule;
const { getFirestore, collection, collectionGroup, addDoc: firestoreAddDoc, getDocs, getDocsFromServer, serverTimestamp, deleteDoc: firestoreDeleteDoc, doc, updateDoc: firestoreUpdateDoc, setDoc: firestoreSetDoc, getDoc, getDocFromServer, runTransaction: firestoreRunTransaction, query, where, onSnapshot } = firestoreModule;
const { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, onAuthStateChanged, signOut, sendEmailVerification, sendPasswordResetEmail, fetchSignInMethodsForEmail, deleteUser, updateProfile, EmailAuthProvider, linkWithCredential, GoogleAuthProvider, signInWithPopup } = authModule;

let firestoreWritesInFlight = 0;

function trackFirestoreWrite(write) {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    showOfflineActionToast("offline");
  }

  firestoreWritesInFlight += 1;
  let writePromise;
  try {
    writePromise = write();
  } catch (err) {
    firestoreWritesInFlight = Math.max(0, firestoreWritesInFlight - 1);
    throw err;
  }
  return Promise.resolve(writePromise).finally(() => {
    firestoreWritesInFlight = Math.max(0, firestoreWritesInFlight - 1);
  });
}

function addDoc(...args) {
  return trackFirestoreWrite(() => firestoreAddDoc(...args));
}

function setDoc(...args) {
  return trackFirestoreWrite(() => firestoreSetDoc(...args));
}

function updateDoc(...args) {
  return trackFirestoreWrite(() => firestoreUpdateDoc(...args));
}

function deleteDoc(...args) {
  return trackFirestoreWrite(() => firestoreDeleteDoc(...args));
}

function runTransaction(...args) {
  return trackFirestoreWrite(() => firestoreRunTransaction(...args));
}

window.addEventListener("offline", () => {
  if (firestoreWritesInFlight > 0) showOfflineActionToast("pending");
});

// Firebase Config
const firebaseConfig = {
  apiKey: "AIzaSyDcY5jwzhQFJhoPQX69emeqykcK_C1UYmk",
  authDomain: "lumevine-wellness.firebaseapp.com",
  projectId: "lumevine-wellness",
  storageBucket: "lumevine-wellness.firebasestorage.app",
  messagingSenderId: "727413601145",
  appId: "1:727413601145:web:b78f9764c602fffa6435a8",
  measurementId: "G-VQLJHHJ0ZB"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
let db;
db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: "select_account"
});

const TRANSFER_APP_NAME = "lumevine-transfer";
let transferAuth = null;
let transferDb = null;
const IMPORT_SECURITY_ALERT_TYPE = "source_snapshot_imported";
const PENDING_REQUEST_LOGIN_ALERT_FLAG_KEY = "lumevine_pending_request_login_alert";
const DEFAULT_SPOTIFY_PLAYLIST_ID = "37i9dQZF1DX3rxVfibe1L0";
let currentSpotifyPlaylistId = DEFAULT_SPOTIFY_PLAYLIST_ID;
let spotifyPlaylistLoadSequence = 0;
let spotifyPlaylistLoadMessage = "";
let spotifyPlaylistSaveInFlight = false;
let spotifyPlaylistSaveCompletion = null;
let spotifyPlaylistSaveUserId = "";

let pendingRequestLoginAlertArmedMemory = false;

function markPendingRequestLoginAlertForNextSessionStart() {
  pendingRequestLoginAlertArmedMemory = true;
  try {
    sessionStorage.setItem(PENDING_REQUEST_LOGIN_ALERT_FLAG_KEY, "1");
  } catch (_) {}
}

function consumePendingRequestLoginAlertFlag() {
  let armed = pendingRequestLoginAlertArmedMemory;
  pendingRequestLoginAlertArmedMemory = false;
  try {
    if (sessionStorage.getItem(PENDING_REQUEST_LOGIN_ALERT_FLAG_KEY) === "1") {
      armed = true;
      sessionStorage.removeItem(PENDING_REQUEST_LOGIN_ALERT_FLAG_KEY);
    }
  } catch (_) {}
  return armed;
}

function clearPendingRequestLoginAlertFlag() {
  pendingRequestLoginAlertArmedMemory = false;
  try {
    sessionStorage.removeItem(PENDING_REQUEST_LOGIN_ALERT_FLAG_KEY);
  } catch (_) {}
}

// ---------- Firestore schema validators & safe wrappers ----------
const FIRESTORE_SCHEMAS = {
  profile: {
    required: ["googleIdentitySetupCompleted","updatedAt"],
    types: {
      googleIdentitySetupCompleted: 'boolean',
      googleIdentitySetupCompletedAt: 'timestamp',
      lastSignInAt: 'timestamp',
      lastSignInAtMs: 'number',
      googleLegacyPasswordRequired: 'boolean',
      googleImportPasswordEnabled: 'boolean',
      theme: 'string',
      googleImportPasswordEnabledAt: 'timestamp',
      displayNameDashboardChangedAt: 'timestamp',
      displayNameDashboardChangedAtMs: 'number',
      displayNameDashboardCooldownUntilMs: 'number',
      updatedAt: 'timestamp'
    }
  },
  onboarding: {
    types: {
      welcomeGuideCompleted: 'boolean',
      welcomeGuideVersion: 'number',
      welcomeGuideCompletedAt: 'timestamp',
      updatedAt: 'timestamp'
    }
  },
  dailyUsage: {
    types: {
      dateKey: 'string',
      moodCount: 'number',
      taskCount: 'number',
      sleepCount: 'number',
      waterCount: 'number',
      reminderCount: 'number',
      gratitudeCount: 'number',
      updatedAt: 'timestamp'
    }
  },
  aiUsage: {
    types: {
      dateKeyLocal: 'string',
      dateKeyGMT: 'string',
      count: 'number',
      updatedAt: 'timestamp'
    }
  },
  dailyChallenge: {
    types: {
      challenge: 'string',
      completed: 'boolean',
      dateKey: 'string',
      timeZone: 'string',
      updatedAt: 'timestamp'
    }
  },
  wellnessTaskCache: {
    types: {
      dateKey: 'string',
      completedTaskIds: 'array',
      updatedAt: 'timestamp'
    }
  },
  moods: {
    types: {
      mood: 'string',
      uid: 'string',
      email: 'string',
      time: 'timestamp'
    }
  },
  tasks: {
    types: {
      text: 'string',
      completed: 'boolean',
      completedAt: 'timestamp',
      time: 'timestamp',
      scheduledStartAtMs: 'number',
      scheduledEndAtMs: 'number',
      scheduleLabel: 'string',
      scheduledDateKey: 'string'
    }
  },
  reminders: {
    types: {
      text: 'string',
      minutes: 'number',
      targetAtMs: 'number',
      createdAt: 'timestamp',
      scheduledForAtMs: 'number',
      allowDuringQuietHours: 'boolean',
      quietHoursDeferred: 'boolean',
      quietHoursSnoozeDeferred: 'boolean'
    }
  },
  gratitudeLogs: {
    types: {
      text: 'string',
      time: 'timestamp'
    }
  },
  waterIntake: {
    types: {
      glasses: 'number',
      time: 'timestamp'
    }
  },
  sleepLogs: {
    types: {
      hours: 'number',
      time: 'timestamp'
    }
  },
  friend: {
    types: {
      friendUid: 'string',
      friendEmail: 'string',
      status: 'string',
      since: 'timestamp',
      connectedAt: 'timestamp',
      unfriendedAt: 'timestamp',
      updatedAt: 'timestamp',
      updatedAtMs: 'number'
    }
  },
  friendUnfriended: {
    types: {
      friendUid: 'string',
      status: 'string',
      unfriendedBy: 'string',
      unfriendedAt: 'timestamp',
      updatedAt: 'timestamp'
    }
  },
  friendRequest: {
    types: {
      fromUid: 'string',
      fromEmail: 'string',
      fromName: 'string',
      fromUsername: 'string',
      fromDisplayName: 'string',
      toUid: 'string',
      toEmail: 'string',
      toName: 'string',
      toUsername: 'string',
      toDisplayName: 'string',
      status: 'string',
      createdAt: 'timestamp',
      updatedAt: 'timestamp',
      respondedAt: 'timestamp',
      cancelledAt: 'timestamp',
      expiredAt: 'timestamp',
      unfriendedAt: 'timestamp',
      createdAtMs: 'number',
      updatedAtMs: 'number',
      requestNonce: 'string'
    }
  },
  friendRequestsSent: {
    types: {
      fromUid: 'string',
      fromEmail: 'string',
      fromName: 'string',
      fromUsername: 'string',
      fromDisplayName: 'string',
      toUid: 'string',
      toEmail: 'string',
      toName: 'string',
      toUsername: 'string',
      toDisplayName: 'string',
      status: 'string',
      createdAt: 'timestamp',
      updatedAt: 'timestamp',
      respondedAt: 'timestamp',
      cancelledAt: 'timestamp',
      expiredAt: 'timestamp',
      unfriendedAt: 'timestamp',
      createdAtMs: 'number',
      updatedAtMs: 'number',
      requestNonce: 'string'
    }
  },
  friendRequestsQueue: {
    types: {
      fromUid: 'string',
      fromEmail: 'string',
      fromName: 'string',
      fromUsername: 'string',
      fromDisplayName: 'string',
      toUid: 'string',
      toEmail: 'string',
      toName: 'string',
      toUsername: 'string',
      toDisplayName: 'string',
      status: 'string',
      delivery: 'string',
      queueId: 'string',
      targetKey: 'string',
      requestNonce: 'string',
      createdAt: 'timestamp',
      updatedAt: 'timestamp',
      respondedAt: 'timestamp',
      cancelledAt: 'timestamp',
      expiredAt: 'timestamp',
      unfriendedAt: 'timestamp',
      unfriendedBy: 'string',
      createdAtMs: 'number',
      updatedAtMs: 'number'
    }
  },
  friendRequestDecisions: {
    types: {
      fromUid: 'string',
      status: 'string',
      unfriendedBy: 'string',
      respondedAt: 'timestamp',
      updatedAt: 'timestamp',
      updatedAtMs: 'number'
    }
  },
  friendRequestDot: {
    types: {
      seenKeys: 'array',
      updatedAt: 'timestamp'
    }
  },
  securityAlerts: {
    types: {
      type: 'string',
      seen: 'boolean',
      seenAt: 'timestamp',
      destinationUid: 'string',
      createdAt: 'timestamp'
    }
  },
  userDirectory: {
    types: {
      uid: 'string',
      email: 'string',
      username: 'string',
      name: 'string',
      displayName: 'string',
      updatedAt: 'timestamp'
    }
  },
  usernameDirectory: {
    types: {
      uid: 'string',
      email: 'string',
      username: 'string',
      name: 'string',
      displayName: 'string',
      updatedAt: 'timestamp'
    }
  },
  water: {
    types: {
      goal: 'number',
      goalDateKey: 'string',
      lastResetDateKey: 'string',
      updatedAt: 'timestamp'
    }
  },
  spotifyPlaylist: {
    types: {
      playlistId: 'string',
      updatedAt: 'timestamp'
    }
  },
  weeklyTargets: {
    types: {
      waterGoal: 'number',
      sleepTarget: 'number',
      taskTarget: 'number',
      updatedAt: 'timestamp'
    }
  },
  habitQuest: {
    types: {
      xp: 'number',
      shield: 'boolean',
      streakCount: 'number',
      lastStreakDateKey: 'string',
      weekStartKey: 'string',
      weeklyQuestUsedIds: 'array',
      completedDateKeys: 'array',
      dateKey: 'string',
      quests: 'array',
      updatedAt: 'timestamp'
    }
  },
  dailyRoutine: {
    types: {
      source: 'string',
      poolId: 'string',
      entries: 'array',
      preferences: 'object',
      updatedAt: 'timestamp'
    }
  },
  timeSync: {
    types: {
      clientNow: 'number',
      serverNow: 'timestamp',
      updatedAt: 'timestamp',
      lastSignInAt: 'timestamp',
      lastSignInAtMs: 'number'
    }
  },
  barGraphs: {
    types: {
      updatedAt: 'timestamp'
    }
  },
  current: {
    types: {
      updatedAt: 'timestamp'
    }
  }
};

function isTimestampLike(v){
  if (!v) return false;
  if (v instanceof Date) return true;
  if (typeof v === 'number') return true;
  if (typeof v === 'object') {
    if (v._methodName === 'serverTimestamp') return true;
    return ('seconds' in v) || ('_seconds' in v) || ('_nanoseconds' in v);
  }
  return false;
}

function validateSchema(schemaName, obj = {}){
  const schema = FIRESTORE_SCHEMAS[schemaName];
  const errors = [];
  if (!schema) return { ok: true, errors: [], data: obj };
  const types = schema.types || {};
  for(const key of Object.keys(obj)){
    const expected = types[key];
    if (!expected) continue;
    const val = obj[key];
    if (val === null || val === undefined) continue;
    switch(expected){
      case 'string': if (typeof val !== 'string') errors.push(`${key} expected string`); break;
      case 'number': if (typeof val !== 'number') errors.push(`${key} expected number`); break;
      case 'boolean': if (typeof val !== 'boolean') errors.push(`${key} expected boolean`); break;
      case 'timestamp': if (!isTimestampLike(val)) errors.push(`${key} expected timestamp-like`); break;
      default: break;
    }
  }
  const required = schema.required || [];
  for(const r of required){ if (!(r in obj)) errors.push(`missing required ${r}`); }
  return { ok: errors.length === 0, errors, data: obj };
}

class FirestoreValidationError extends Error { constructor(schema, errors){ super(`Schema validation failed for ${schema}: ${errors.join('; ')}`); this.name = 'FirestoreValidationError'; this.schema = schema; this.errors = errors; }}

async function safeGetDoc(ref, schemaName){
  const snap = await getDoc(ref);
  if (!snap.exists()) return { exists:false, data:null, snap };
  const data = snap.data();
  const v = validateSchema(schemaName, data);
  if (!v.ok) console.warn('Firestore read validation failed', schemaName, v.errors, ref.path);
  return { exists:true, data:v.data, snap, validation:v };
}

async function safeSetDoc(ref, data, schemaName, options){
  if (schemaName){
    const v = validateSchema(schemaName, data);
    if (!v.ok) throw new FirestoreValidationError(schemaName, v.errors);
  }
  return await setDoc(ref, data, options || {});
}

async function safeUpdateDoc(ref, data, schemaName){
  if (schemaName){
    const v = validateSchema(schemaName, data);
    if (!v.ok) throw new FirestoreValidationError(schemaName, v.errors);
  }
  return await updateDoc(ref, data);
}

// ---------- Error categorization framework ----------
// Classify errors as critical (require immediate attention) vs recoverable (can retry/skip)
function categorizeError(err) {
  const msg = String(err?.message || err || "").toLowerCase();
  const code = err?.code || "";
  
  // Critical errors - require user attention and cannot be silently handled
  const criticalPatterns = [
    /permission-denied/, /unauthenticated/, /invalid-api-key/,
    /quota-exceeded/, /resource-exhausted/, /internal/
  ];
  
  // Recoverable errors - can retry or skip gracefully
  const recoverablePatterns = [
    /network|timeout|unavailable|not-found|failed-precondition/
  ];
  
  const isCritical = criticalPatterns.some(p => p.test(msg) || p.test(code));
  const isRecoverable = recoverablePatterns.some(p => p.test(msg) || p.test(code));
  
  return {
    isCritical: isCritical || (!isRecoverable && msg.includes('error')),
    isRecoverable: isRecoverable || msg.includes('timeout') || msg.includes('network'),
    errorType: isCritical ? 'CRITICAL' : isRecoverable ? 'RECOVERABLE' : 'UNKNOWN',
    code: code || 'unknown_error'
  };
}

// Helper: log and categorize error, optionally notify user
function handleFirestoreError(err, operationCode, context = {}) {
  const category = categorizeError(err);
  const logLevel = category.isCritical ? 'error' : 'warn';
  
  structuredLog(logLevel, operationCode, err?.message || String(err), {
    ...context,
    errorType: category.errorType,
    errorCode: category.code
  });
  
  if (category.isCritical && context.userId) {
    // Notify user of critical errors - these need attention
    const msg = 'A critical error occurred. Please try again or contact support.';
    notifyFirestoreError(msg, true);
  }
  
  return category;
}

// ---------- Structured logging + centralized Firestore access wrappers ----------
function structuredLog(level, code, message, meta = {}){
  try {
    const entry = {
      ts: new Date().toISOString(),
      level: String(level || "info").toLowerCase(),
      code: String(code || ""),
      message: String(message || ""),
      meta
    };
    if (entry.level === 'info') return;

    if (entry.level === 'error') console.error('LOG', entry);
    else if (entry.level === 'warn') console.warn('LOG', entry);
  } catch (_) {}
}

async function fsGetDoc(ref, schemaName = null, options = {}){
  try{
    const res = await safeGetDoc(ref, schemaName);
    structuredLog('info', 'fs.get', 'read', { path: ref.path, schema: schemaName, exists: !!res.exists, uid: auth.currentUser?.uid || null });
    return res;
  } catch (err){
    const stack = (new Error()).stack;
    const meta = { path: ref?.path, schema: schemaName, uid: auth.currentUser?.uid || null, stack };
    if (options?.silentPermissionDenied && isFirestorePermissionDeniedError(err)) {
      structuredLog('warn', 'fs.get.permission_denied.silent', err?.message || String(err), meta);
      throw err;
    }
    structuredLog('error', 'fs.get.error', err?.message || String(err), meta);
    notifyFirestoreError(err, true);
    throw err;
  }
}

async function fsGetDocs(q, schemaName = null, options = {}){
  try{
    const snap = await getDocs(q);
    structuredLog('info', 'fs.getDocs', 'query', { size: snap.size });
    return snap;
  } catch(err){
    if (options?.silentPermissionDenied && isFirestorePermissionDeniedError(err)) {
      structuredLog('warn', 'fs.getDocs.permission_denied.silent', err?.message || String(err));
      throw err;
    }
    structuredLog('error', 'fs.getDocs.error', err?.message || String(err));
    notifyFirestoreError(err, true);
    throw err;
  }
}

async function fsSetDoc(ref, data, schemaName = null, options = {}){
  const setOptions = { ...(options || {}) };
  const silentPermissionDenied = !!setOptions.silentPermissionDenied || !!setOptions.silent;
  delete setOptions.silentPermissionDenied;
  delete setOptions.silent;

  try{
    const res = await safeSetDoc(ref, data, schemaName, setOptions);
    structuredLog('info', 'fs.set', 'write', { path: ref.path, schema: schemaName, uid: auth.currentUser?.uid || null });
    return res;
  } catch(err){
    const meta = { path: ref?.path, schema: schemaName, uid: auth.currentUser?.uid || null };
    if (silentPermissionDenied && isFirestorePermissionDeniedError(err)) {
      return null;
    }
    const stack = (new Error()).stack;
    structuredLog('error', 'fs.set.error', err?.message || String(err), { ...meta, stack });
    notifyFirestoreError(err, true);
    throw err;
  }
}

async function fsUpdateDoc(ref, data, schemaName = null){
  try{
    const res = await safeUpdateDoc(ref, data, schemaName);
    structuredLog('info', 'fs.update', 'update', { path: ref.path, schema: schemaName });
    return res;
  } catch(err){
    structuredLog('error', 'fs.update.error', err?.message || String(err), { path: ref?.path, schema: schemaName, data });
    notifyFirestoreError(err, true);
    throw err;
  }
}

async function fsRunTransaction(dbInstance, updateFn){
  try{
    const result = await runTransaction(dbInstance, async (tx) => {
      return await updateFn(tx);
    });
    structuredLog('info', 'fs.tx', 'transaction_success');
    return result;
  } catch(err){
    structuredLog('error', 'fs.tx.error', err?.message || String(err));
    notifyFirestoreError(err, true);
    throw err;
  }
}

async function fsDeleteDoc(ref, options = {}){
  const silent = !!options?.silent;
  try{
    const res = await deleteDoc(ref);
    structuredLog('info', 'fs.delete', 'delete', { path: ref.path });
    return res;
  } catch(err){
    if (silent && isFirestorePermissionDeniedError(err)) {
      structuredLog('warn', 'fs.delete.silent', err?.message || String(err), { path: ref?.path });
      return null;
    }
    structuredLog('error', 'fs.delete.error', err?.message || String(err), { path: ref?.path });
    notifyFirestoreError(err, true);
    throw err;
  }
}

// ========== SERVICE LAYER ==========
// Clear separation of concerns with namespaced service objects
// This structure enables future modularization into separate files
//
// SERVICE LAYER ARCHITECTURE:
// ├── MigrationService: Data normalization, versioning, schema migrations
// ├── AuthService: Auth flows, TOS, Google identity setup
// ├── ProfileService: Profile data, directory entries, settings
// ├── FriendService: Friend requests, connections, relationships
// └── DataService: Import/export, snapshots, data transfers
//
// USAGE PATTERNS:
// 1. UI handlers call service methods: await FriendService.addFriend(username)
// 2. Services wrap operations with LoadingStateManager.withLoading()
// 3. Services use handleFirestoreError() for consistent error handling
// 4. Services return { ok, error } or boolean for status
// 5. UI components handle empty/error states via UIStateHelpers
//
// MIGRATION PATH TO MODULES:
// When moving to module system (webpack/vite), extract each service
// into its own file (services/authService.js, services/friendService.js, etc.)
// and import as ES6 modules. The structure is already in place.

// ---------- MIGRATION SERVICE ----------
// Handles data normalization, versioning, and schema migrations
const MigrationService = {
  async migrate(userId) {
    if (!userId) return false;
    try {
      const res = await getDoc(ref, schemaName);
      structuredLog('info', 'migration.service', 'user_migration_complete', { userId });
      return true;
    } catch (err) {
      handleFirestoreError(err, 'migration.service.error', { userId });
      return false;
    }
  }
};

// ---------- PROFILE SERVICE ----------
// Handles user profile data, directory entries, and settings management
const ProfileService = {
  async updateProfile(userId, profileData) {
    if (!userId || !profileData) return false;
    try {
      await LoadingStateManager.withLoading(`profile_update_${userId}`, 'profile', async () => {
        await updateProfileData(userId, profileData);
      });
      structuredLog('info', 'profile.service', 'profile_updated', { userId });
      return true;
    } catch (err) {
      handleFirestoreError(err, 'profile.service.update', { userId });
      return false;
    }
  },
  
  async loadWeeklyTargets(userId) {
    if (!userId) return null;
    try {
      return await LoadingStateManager.withLoading(`targets_load_${userId}`, 'profile', async () => {
        await loadWeeklyTargets(userId);
        return weeklyTargets;
      });
    } catch (err) {
      handleFirestoreError(err, 'profile.service.targets', { userId });
      return null;
    }
  }
};

// ---------- AUTH SERVICE ----------
// Handles authentication flows, TOS, and Google identity setup
const AuthService = {
  async ensureTosAccepted(userId) {
    if (!userId) return false;
    try {
      const accepted = await ensureTosAccepted(userId);
      structuredLog('info', 'auth.service', 'tos_check', { userId, accepted });
      return accepted;
    } catch (err) {
      handleFirestoreError(err, 'auth.service.tos', { userId });
      return false;
    }
  },
  
  async setupGoogleIdentity(user) {
    if (!user?.uid) return false;
    try {
      return await LoadingStateManager.withLoading(`google_setup_${user.uid}`, 'profile', async () => {
        await ensureGoogleIdentitySetupIfNeeded(user);
        return true;
      });
    } catch (err) {
      handleFirestoreError(err, 'auth.service.google_setup', { userId: user.uid });
      return false;
    }
  },
  
  async initializeSession(user) {
    if (!user?.uid) return false;
    try {
      await initializeAuthenticatedSession(user);
      structuredLog('info', 'auth.service', 'session_init', { userId: user.uid });
      return true;
    } catch (err) {
      handleFirestoreError(err, 'auth.service.init', { userId: user.uid });
      return false;
    }
  }
};

// ---------- FRIEND SERVICE ----------
// Handles friend requests, connections, and friend relationship management
const FriendService = {
  async addFriend(username) {
    if (!username) return { ok: false, error: 'Username required' };
    try {
      return await LoadingStateManager.withLoading(`friend_add_${username}`, 'friend', async () => {
        return await addFriendByUsername(username);
      });
    } catch (err) {
      handleFirestoreError(err, 'friend.service.add', { username });
      return { ok: false, error: err?.message || 'Failed to add friend' };
    }
  },
  
  async respondToRequest(requesterId, accept = true) {
    if (!requesterId) return false;
    try {
      return await LoadingStateManager.withLoading(`friend_respond_${requesterId}`, 'friend', async () => {
        accept ? await acceptFriendRequest(requesterId) : await declineFriendRequest(requesterId);
        return true;
      });
    } catch (err) {
      handleFirestoreError(err, 'friend.service.respond', { requesterId, accept });
      return false;
    }
  },
  
  async unfriend(friendUid) {
    if (!friendUid) return false;
    try {
      return await LoadingStateManager.withLoading(`friend_remove_${friendUid}`, 'friend', async () => {
        await unfriendByUid(friendUid);
        return true;
      });
    } catch (err) {
      handleFirestoreError(err, 'friend.service.unfriend', { friendUid });
      return false;
    }
  },
  
  async loadFriendsData(userId) {
    if (!userId) return false;
    try {
      return await LoadingStateManager.withLoading(`friends_load_${userId}`, 'friend', async () => {
        await loadFriendsInsights(userId);
        return true;
      });
    } catch (err) {
      handleFirestoreError(err, 'friend.service.load', { userId });
      return false;
    }
  }
};

// ---------- DATA IMPORT/EXPORT SERVICE ----------
// Handles data snapshots, imports, and exports
const DataService = {
  async buildExport(userId) {
    if (!userId) return null;
    try {
      return await LoadingStateManager.withLoading(`data_export_${userId}`, 'import', async () => {
        return await buildExportPayloadForUser(userId);
      });
    } catch (err) {
      handleFirestoreError(err, 'data.service.export', { userId });
      return null;
    }
  },
  
  async importSnapshot(userId, data) {
    if (!userId || !data) return false;
    try {
      return await LoadingStateManager.withLoading(`data_import_${userId}`, 'import', async () => {
        return await importSnapshot(userId, data);
      });
    } catch (err) {
      handleFirestoreError(err, 'data.service.import', { userId });
      return false;
    }
  }
};

// ---------- Data normalization & migration system ----------
function normalizeTimestamp(value){
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'number') return new Date(value);
  if (typeof value === 'object' && ('seconds' in value || '_seconds' in value)) {
    const secs = value.seconds || value._seconds || 0;
    return new Date(secs * 1000);
  }
  return null;
}

function ensureTimestamp(value){
  if (!value) return serverTimestamp();
  if (value instanceof Date) return value;
  if (typeof value === 'number') return value;
  if (typeof value === 'object' && ('seconds' in value || '_seconds' in value)) return value;
  return serverTimestamp();
}

async function migrateUserDocument(userId){
  if (!userId) return;
  const docPath = `users/${userId}/settings/migrationVersion`;
  const versionRef = doc(db, docPath);
  
  try {
    const versionRes = await fsGetDoc(versionRef, null);
    if (versionRes.exists && (versionRes.data?.version >= 2)) return;
  } catch (_) {
    // Version doc doesn't exist or error reading it - proceed with migration
  }

  structuredLog('info', 'migration.start', 'Starting user data normalization', { userId });

  try {
    // Migrate profile
    try {
      const profileRef = doc(db, `users/${userId}/settings/profile`);
      const profileRes = await fsGetDoc(profileRef, 'profile');
      if (profileRes.exists) {
        const data = profileRes.data || {};
        const normalized = {
          ...data,
          googleIdentitySetupCompleted: !!data.googleIdentitySetupCompleted,
          googleIdentitySetupCompletedAt: data.googleIdentitySetupCompletedAt ? ensureTimestamp(data.googleIdentitySetupCompletedAt) : null,
          googleLegacyPasswordRequired: !!data.googleLegacyPasswordRequired,
          googleImportPasswordEnabled: !!data.googleImportPasswordEnabled,
          googleImportPasswordEnabledAt: data.googleImportPasswordEnabledAt ? ensureTimestamp(data.googleImportPasswordEnabledAt) : null,
          displayNameDashboardChangedAt: data.displayNameDashboardChangedAt ? ensureTimestamp(data.displayNameDashboardChangedAt) : null,
          displayNameDashboardChangedAtMs: Number(data.displayNameDashboardChangedAtMs) || 0,
          displayNameDashboardCooldownUntilMs: Number(data.displayNameDashboardCooldownUntilMs) || 0,
          updatedAt: ensureTimestamp(data.updatedAt),
          version: 2
        };
        await fsSetDoc(profileRef, normalized, 'profile', { merge: true });
        structuredLog('info', 'migration.profile', 'Profile normalized', { userId });
      }
    } catch (err) {
      structuredLog('warn', 'migration.profile.error', err?.message || String(err), { userId });
    }

    // Migrate onboarding
    try {
      const onboardingRef = doc(db, `users/${userId}/settings/onboarding`);
      const onboardingRes = await fsGetDoc(onboardingRef, 'onboarding');
      if (onboardingRes.exists) {
        const data = onboardingRes.data || {};
        const normalized = {
          ...data,
          welcomeGuideCompleted: !!data.welcomeGuideCompleted,
          welcomeGuideVersion: Number(data.welcomeGuideVersion) || 1,
          welcomeGuideCompletedAt: data.welcomeGuideCompletedAt ? ensureTimestamp(data.welcomeGuideCompletedAt) : null,
          tosAccepted: !!data.tosAccepted,
          tosAcceptedAt: data.tosAcceptedAt ? ensureTimestamp(data.tosAcceptedAt) : null,
          updatedAt: ensureTimestamp(data.updatedAt),
          version: 2
        };
        await fsSetDoc(onboardingRef, normalized, 'onboarding', { merge: true });
        structuredLog('info', 'migration.onboarding', 'Onboarding normalized', { userId });
      }
    } catch (err) {
      structuredLog('warn', 'migration.onboarding.error', err?.message || String(err), { userId });
    }

    // Migrate water settings
    try {
      const waterRef = doc(db, `users/${userId}/settings/water`);
      const waterRes = await fsGetDoc(waterRef, 'water');
      if (waterRes.exists) {
        const data = waterRes.data || {};
        const normalized = {
          goal: Number(data.goal) || 0,
          goalDateKey: String(data.goalDateKey || ""),
          lastResetDateKey: String(data.lastResetDateKey || ""),
          updatedAt: ensureTimestamp(data.updatedAt),
          version: 2
        };
        await fsSetDoc(waterRef, normalized, 'water', { merge: true });
      }
    } catch (err) {
      structuredLog('warn', 'migration.water.error', err?.message || String(err));
    }

    // Migrate weeklyTargets
    try {
      const weeklyRef = doc(db, `users/${userId}/settings/weeklyTargets`);
      const weeklyRes = await fsGetDoc(weeklyRef, 'weeklyTargets');
      if (weeklyRes.exists) {
        const data = weeklyRes.data || {};
        const normalized = {
          waterGoal: Number(data.waterGoal) || 0,
          sleepTarget: Number(data.sleepTarget) || 8,
          taskTarget: Number(data.taskTarget) || 5,
          updatedAt: ensureTimestamp(data.updatedAt),
          version: 2
        };
        await fsSetDoc(weeklyRef, normalized, 'weeklyTargets', { merge: true });
      }
    } catch (err) {
      structuredLog('warn', 'migration.weeklyTargets.error', err?.message || String(err));
    }

    // Mark migration as complete
    await fsSetDoc(versionRef, { version: 2, migratedAt: serverTimestamp() }, null, { merge: true });
    structuredLog('info', 'migration.complete', 'User data normalization complete', { userId });
  } catch (err) {
    structuredLog('error', 'migration.fatal', err?.message || String(err), { userId });
  }
}

function getTransferClients() {
  let transferApp = getApps().find((entry) => entry.name === TRANSFER_APP_NAME);
  if (!transferApp) {
    transferApp = initializeApp(firebaseConfig, TRANSFER_APP_NAME);
  }
  if (!transferAuth) transferAuth = getAuth(transferApp);
  if (!transferDb) transferDb = getFirestore(transferApp);
  return { transferAuth, transferDb };
}

// ---------- DOM REFERENCES ----------
const emailInput = document.getElementById("emailInput");
const passwordInput = document.getElementById("passwordInput");
const passwordVisibilityBtn = document.getElementById("passwordVisibilityBtn");
const usernameInput = document.getElementById("usernameInput");
const displayNameInput = document.getElementById("displayNameInput");
const googleIdentityModal = document.getElementById("googleIdentityModal");
const googleIdentityTitle = document.getElementById("googleIdentityTitle");
const googleIdentityNote = document.getElementById("googleIdentityNote");
const googleIdentityUsernameInput = document.getElementById("googleIdentityUsernameInput");
const googleIdentityDisplayNameInput = document.getElementById("googleIdentityDisplayNameInput");
const googleIdentityPasswordInput = document.getElementById("googleIdentityPasswordInput");
const googleIdentityPasswordVisibilityBtn = document.getElementById("googleIdentityPasswordVisibilityBtn");
const googleIdentitySaveBtn = document.getElementById("googleIdentitySaveBtn");
const googleIdentityError = document.getElementById("googleIdentityError");
const googleAuthButton = document.getElementById("googleAuthButton");
const resetPasswordButton = document.getElementById("resetPasswordButton");
const resendVerificationButton = document.getElementById("resendVerificationButton");
const emailVerificationGate = document.getElementById("emailVerificationGate");
const emailVerificationGateStatus = document.getElementById("emailVerificationGateStatus");
const emailVerificationSendButton = document.getElementById("emailVerificationSendButton");
const emailVerificationCheckButton = document.getElementById("emailVerificationCheckButton");
const emailVerificationResultModal = document.getElementById("emailVerificationResultModal");
const emailVerificationResultIcon = document.getElementById("emailVerificationResultIcon");
const emailVerificationResultEyebrow = document.getElementById("emailVerificationResultEyebrow");
const emailVerificationResultTitle = document.getElementById("emailVerificationResultTitle");
const emailVerificationResultMessage = document.getElementById("emailVerificationResultMessage");
const emailVerificationResultAction = document.getElementById("emailVerificationResultAction");
const splash = document.getElementById("splash");
const signInModal = document.getElementById("signInModal");
const dashboard = document.querySelector(".dashboard");
const accountBtn = document.getElementById("accountBtn");
const accountOverlay = document.getElementById("accountOverlay");
const accountPanel = document.getElementById("accountPanel");
const ACCOUNT_SHORTCUT_COLLAPSE_DELAY_MS = 600;
let accountShortcutsCollapseTimeoutId = null;
let keyboardShortcutsExpanded = false;
const accountTabButtons = Array.from(document.querySelectorAll(".account-tab-btn"));
const accountTabPanels = Array.from(document.querySelectorAll(".account-tab-panel"));
const friendsTabBtn = accountTabButtons.find((buttonEl) => String(buttonEl?.dataset?.accountTab || "").trim().toLowerCase() === "friends") || null;
const accountIdentityCache = new Map();
const accountIdentitySyncInFlight = new Map();
const ACCOUNT_USERNAME_CACHE_PREFIX = "lumevine_account_username:";
const themeSetupModal = document.getElementById("themeSetupModal");
const themeSetupOptions = document.getElementById("themeSetupOptions");
const accountThemeOptions = document.getElementById("accountThemeOptions");
const reportRedirectConfirmModal = document.getElementById("reportRedirectConfirmModal");
const importTransferModal = document.getElementById("importTransferModal");
const importSourceEmailInput = document.getElementById("importSourceEmail");
const importSourcePasswordInput = document.getElementById("importSourcePassword");
const importTransferError = document.getElementById("importTransferError");
const importTransferConfirmBtn = document.getElementById("importTransferConfirmBtn");
const importTransferCancelBtn = document.getElementById("importTransferCancelBtn");
const exportDataBtn = document.getElementById("exportDataBtn");
const addFriendModal = document.getElementById("addFriendModal");
const addFriendEmailInput = document.getElementById("addFriendEmail");
const addFriendError = document.getElementById("addFriendError");
const addFriendConfirmBtn = document.getElementById("addFriendConfirmBtn");
const addFriendCancelBtn = document.getElementById("addFriendCancelBtn");
const addFriendsBtn = document.getElementById("addFriendsBtn");
const reverseFriendRequestModal = document.getElementById("reverseFriendRequestModal");
const reverseFriendRequestPreview = document.getElementById("reverseFriendRequestPreview");
const appDialogModal = document.getElementById("appDialogModal");
const appDialogTitle = document.getElementById("appDialogTitle");
const appDialogEyebrow = document.getElementById("appDialogEyebrow");
const appDialogMessage = document.getElementById("appDialogMessage");
const appDialogInput = document.getElementById("appDialogInput");
const appDialogCancelBtn = document.getElementById("appDialogCancelBtn");
const appDialogConfirmBtn = document.getElementById("appDialogConfirmBtn");
const aiProfileEditorModal = document.getElementById("aiProfileEditorModal");
const aiProfileEditorSaveBtn = document.getElementById("aiProfileEditorSaveBtn");
const aiProfileEditorCancelBtn = document.getElementById("aiProfileEditorCancelBtn");
const editAiMemoryBtn = document.getElementById("editAiMemoryBtn");
const friendRequestsList = document.getElementById("friendRequestsList");
const sentRequestsList = document.getElementById("sentRequestsList");
const currentFriendsList = document.getElementById("currentFriendsList");
const keyboardShortcutsBox = document.getElementById("keyboardShortcutsBox");
const keyboardShortcutsSubtitle = document.getElementById("keyboardShortcutsSubtitle");
const keyboardShortcutsList = document.getElementById("keyboardShortcutsList");
const keyboardShortcutsToggleBtn = document.getElementById("keyboardShortcutsToggleBtn");
const friendsInsightsList = document.getElementById("friendsInsightsList");
const welcomeGuideModal = document.getElementById("welcomeGuideModal");
const tosModal = document.getElementById("tosModal");
const tosAgreeBtn = document.getElementById("tosAgreeBtn");
const tosError = document.getElementById("tosError");
const tosReadCheckbox = document.getElementById("tosReadCheckbox");
tosReadCheckbox?.addEventListener("change", () => {
  if (!tosReadCheckbox.checked) return;
  tosReadCheckbox.closest(".tos-consent")?.classList.remove("needs-attention");
  showTosError("");
});
const guideStepCounter = document.getElementById("guideStepCounter");
const guideStepTitle = document.getElementById("guideStepTitle");
const guideStepText = document.getElementById("guideStepText");
const guideStepTip = document.getElementById("guideStepTip");
const guideDots = document.getElementById("guideDots");
const guidePrevBtn = document.getElementById("guidePrevBtn");

const LUMEVINE_THEMES = {
  orchid: {
    label: "Orchid",
    description: "Reflect",
    swatch: "radial-gradient(circle at 16% 18%,rgba(241,122,203,.88),transparent 58%),radial-gradient(circle at 88% 78%,rgba(120,223,255,.82),transparent 58%),linear-gradient(128deg,#362149 0%,#412151 47%,#234d66 100%)",
    browserTint: "#E9DDED"
  },
  mist: {
    label: "Mist",
    description: "Restore",
    swatch: "radial-gradient(circle at 16% 18%,rgba(183,216,255,.95),transparent 58%),radial-gradient(circle at 88% 78%,rgba(121,221,215,.88),transparent 58%),linear-gradient(128deg,#25446b 0%,#23495e 50%,#24676a 100%)",
    browserTint: "#10284A"
  },
  moss: {
    label: "Moss",
    description: "Ground",
    swatch: "radial-gradient(circle at 16% 18%,rgba(181,230,208,.88),transparent 58%),radial-gradient(circle at 88% 78%,rgba(131,201,174,.85),transparent 58%),linear-gradient(128deg,#345f58 0%,#316253 50%,#477964 100%)",
    browserTint: "#173B36"
  }
};
const LEGACY_THEME_ALIASES = {
  burgundy: "orchid",
  glacier: "mist",
  nature: "moss"
};
const DEFAULT_THEME = "orchid";
let themeSetupUserId = "";
let themeSetupResolve = null;
let themeSetupPromise = null;
let themeSelectionInProgress = false;
let themeSelectionRevision = 0;

function normalizeTheme(theme) {
  const requestedTheme = String(theme || "").trim().toLowerCase();
  const normalized = LEGACY_THEME_ALIASES[requestedTheme] || requestedTheme;
  return Object.prototype.hasOwnProperty.call(LUMEVINE_THEMES, normalized) ? normalized : "";
}

function getThemeStorageKey(userId) {
  return `lumevine_theme_${String(userId || "").trim()}`;
}

function applyTheme(theme, userId = "", options = {}) {
  const normalized = normalizeTheme(theme) || DEFAULT_THEME;
  const persist = options.persist !== false;
  const updateChoices = options.updateChoices !== false;
  document.documentElement.dataset.theme = normalized;
  const browserTint = LUMEVINE_THEMES[normalized].browserTint;
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    meta.setAttribute("content", browserTint);
  });
  document.querySelector('meta[name="msapplication-navbutton-color"]')
    ?.setAttribute("content", browserTint);
  if (persist) {
    try {
      localStorage.setItem("lumevine_theme_last", normalized);
      if (userId) localStorage.setItem(getThemeStorageKey(userId), normalized);
    } catch (_) {}
  }
  if (updateChoices) {
    document.querySelectorAll(".theme-choice").forEach((choice) => {
      choice.classList.toggle("selected", choice.dataset.theme === normalized);
      choice.setAttribute("aria-checked", choice.dataset.theme === normalized ? "true" : "false");
    });
  }
  return normalized;
}

function getStoredTheme(userId) {
  try {
    const key = userId ? getThemeStorageKey(userId) : "lumevine_theme_last";
    return normalizeTheme(localStorage.getItem(key));
  } catch (_) {
    return "";
  }
}

function showThemeToast(message) {
  if (!uxToast || !uxToastText) return;
  showToast(message, { duration: 8000 });
  uxToastText.innerText = String(message || "");
  uxToast.setAttribute("aria-live", "polite");
  uxToast.style.setProperty("display", "flex", "important");
}

function canPreviewInitialThemeOnDesktop() {
  if (IS_MOBILE_DEVICE) return false;
  return !!window.matchMedia?.("(hover: hover) and (pointer: fine)")?.matches;
}

function previewInitialTheme(theme) {
  if (!canPreviewInitialThemeOnDesktop()) return;
  if (themeSelectionInProgress) return;
  if (!themeSetupResolve || themeSetupModal?.style?.display !== "flex") return;
  const normalized = normalizeTheme(theme);
  if (!normalized) return;
  applyTheme(normalized, "", { persist: false, updateChoices: false });
}

function renderThemeChoices(container) {
  if (!container) return;
  container.innerHTML = Object.entries(LUMEVINE_THEMES).map(([themeKey, theme]) => `
    <button type="button" class="theme-choice" data-theme="${themeKey}" role="radio" aria-label="${theme.label}">
      <span class="theme-choice-swatch" style="background:${theme.swatch}"></span>
      <span class="theme-choice-label">${theme.label}</span>
      <span class="theme-choice-description">${theme.description}</span>
    </button>
  `).join("");
}

function closeThemeSetupModal(event, force = false) {
  if (!themeSetupModal || (!force && event && event.target !== themeSetupModal)) return;
  if (themeSetupResolve) return;
  themeSetupModal.style.display = "none";
}

async function selectTheme(theme, options = {}) {
  const normalized = normalizeTheme(theme);
  if (!normalized || themeSelectionInProgress) return false;
  const isSetupSelection = themeSetupModal?.style?.display === "flex";
  const userId = String(
    options.userId
      || (isSetupSelection ? themeSetupUserId : "")
      || auth.currentUser?.uid
      || ""
  ).trim();
  if (!userId) return false;

  themeSelectionInProgress = true;
  themeSelectionRevision += 1;
  const choiceContainer = isSetupSelection ? themeSetupOptions : accountThemeOptions;
  const choices = Array.from(choiceContainer?.querySelectorAll(".theme-choice") || []);
  choices.forEach((choice) => { choice.disabled = true; });
  applyTheme(normalized, userId);
  try {
    const activeProviderIds = Array.isArray(auth.currentUser?.providerData)
      ? auth.currentUser.providerData.map((entry) => String(entry?.providerId || "").trim().toLowerCase())
      : [];
    await safeSetDoc(doc(db, "users", userId, "settings", "profile"), {
      theme: normalized,
      googleIdentitySetupCompleted: activeProviderIds.includes("google.com"),
      updatedAt: serverTimestamp()
    }, "profile", { merge: true });
  } catch (err) {
    structuredLog("warn", "theme.save", err?.message || String(err), { userId, theme: normalized });
    if (!options.silent) showThemeToast("Theme applied on this device, but could not sync to your account.");
    return true;
  } finally {
    if (auth.currentUser?.uid === userId || themeSetupUserId === userId) {
      applyTheme(normalized, userId);
    }
    choices.forEach((choice) => { choice.disabled = false; });
    themeSelectionInProgress = false;
    if (isSetupSelection && themeSetupResolve) {
      const resolve = themeSetupResolve;
      themeSetupResolve = null;
      themeSetupPromise = null;
      themeSetupModal.style.display = "none";
      resolve(true);
    }
  }
  if (!options.silent) showThemeToast(`${LUMEVINE_THEMES[normalized].label} theme applied.`);
  return true;
}

function openThemeSetupModal(userId = "") {
  if (!themeSetupModal) return Promise.resolve(false);
  if (themeSetupPromise) return themeSetupPromise;
  themeSetupUserId = String(userId || auth.currentUser?.uid || "").trim();
  hideDashboardLoadingShell();
  themeSetupModal.style.display = "flex";
  ensureAppBackGuardState("theme-setup", true);
  themeSetupPromise = new Promise((resolve) => {
    themeSetupResolve = resolve;
  });
  return themeSetupPromise;
}

function bindThemeChoiceEvents(container, options = {}) {
  const previewOnHover = options.previewOnHover === true;
  if (previewOnHover) {
    const previewChoice = (event) => {
      const choice = event.target.closest(".theme-choice");
      if (!choice || !container?.contains(choice)) return;
      previewInitialTheme(choice.dataset.theme);
    };
    container?.addEventListener("pointerover", previewChoice);
    container?.addEventListener("focusin", previewChoice);
  }
  container?.addEventListener("click", (event) => {
    const choice = event.target.closest(".theme-choice");
    if (!choice) return;
    const userId = container === themeSetupOptions
      ? themeSetupUserId
      : auth.currentUser?.uid || themeSetupUserId;
    void selectTheme(choice.dataset.theme, { userId });
  });
}

renderThemeChoices(themeSetupOptions);
renderThemeChoices(accountThemeOptions);
bindThemeChoiceEvents(themeSetupOptions, { previewOnHover: true });
bindThemeChoiceEvents(accountThemeOptions);
applyTheme(getStoredTheme(""));
const guideNextBtn = document.getElementById("guideNextBtn");
const crashRiskValue = document.getElementById("crashRiskValue");
const crashRiskFill = document.getElementById("crashRiskFill");
const crashRiskLevel = document.getElementById("crashRiskLevel");
const crashRiskReason = document.getElementById("crashRiskReason");
const crashRescueStartBtn = document.querySelector(".crash-rescue-btn");
const crashRescuePlan = document.getElementById("crashRescuePlan");
const weeklyRange = document.getElementById("weeklyRange");
const weeklyImproved = document.getElementById("weeklyImproved");
const weeklyDropped = document.getElementById("weeklyDropped");
const weeklyActions = document.getElementById("weeklyActions");
const weeklyPatternInsights = document.getElementById("weeklyPatternInsights");
const weeklyGoalScorecard = document.getElementById("weeklyGoalScorecard");
const progressMilestones = document.getElementById("progressMilestones");
const weeklyTargetsDisplay = document.getElementById("weeklyTargetsDisplay");
const questXpEl = document.getElementById("questXp");
const questRecoveryBonusEl = document.getElementById("questRecoveryBonus");
const questStreakEl = document.getElementById("questStreak");
const questWeekStreakDays = document.getElementById("questWeekStreakDays");
const questProgressFill = document.getElementById("questProgressFill");
const questShieldEl = document.getElementById("questShield");
const questProgressHintEl = document.getElementById("questProgressHint");
const questListEl = document.getElementById("questList");
const burnoutRiskEl = document.getElementById("burnoutRisk");
const burnoutWindowEl = document.getElementById("burnoutWindow");
const burnoutReasonEl = document.getElementById("burnoutReason");
const burnoutScheduleEl = document.getElementById("burnoutSchedule");
const accountName = document.getElementById("accountName");
const accountDisplayName = document.getElementById("accountDisplayName");
const accountDisplayNameError = document.getElementById("accountDisplayNameError");
const editDisplayNameBtn = document.getElementById("editDisplayNameBtn");
const accountEmail = document.getElementById("accountEmail");
const accountResetPasswordStatus = document.getElementById("accountResetPasswordStatus");
const accountUid = document.getElementById("accountUid");
const clearDataBtn = document.getElementById("clearDataBtn");
const signOutBtn = document.getElementById("signOutBtn");
const chat = document.getElementById("chat");
const chatLatestBtn = document.getElementById("chatLatestBtn");
const aiInput = document.getElementById("aiInput");
const aiTalkBtn = document.getElementById("aiTalkBtn");
const aiClearBtn = document.getElementById("aiClearBtn");
const aiLimitError = document.getElementById("aiLimitError");
const reminderText = document.getElementById("reminderText");
const reminderMinutes = document.getElementById("reminderMinutes");
const reminderUnit = document.getElementById("reminderUnit");
const reminderSetBtn = document.getElementById("reminderSetBtn");
const reminderLimitError = document.getElementById("reminderLimitError");
const reminders = document.getElementById("reminders");
const task = document.getElementById("task");
const taskAddBtn = document.getElementById("taskAddBtn");
const taskLimitError = document.getElementById("taskLimitError");
const taskResetCountdown = document.getElementById("taskResetCountdown");
const taskFriendInsight = document.getElementById("taskFriendInsight");
const taskList = document.getElementById("taskList");
const gCost = document.getElementById("gCost");
const gCurrency = document.getElementById("gCurrency");
const gMonths = document.getElementById("gMonths");
const buffer = document.getElementById("buffer");
const financeResult = document.getElementById("financeResult");
const mood = document.getElementById("mood");
const moodSaveBtn = document.getElementById("moodSaveBtn");
const moodLimitError = document.getElementById("moodLimitError");
const moodResetCountdown = document.getElementById("moodResetCountdown");
const moodFriendInsight = document.getElementById("moodFriendInsight");
const moodLogs = document.getElementById("moodLogs");
const waterGoalInput = document.getElementById("waterGoalInput");
const waterInput = document.getElementById("waterInput");
const waterTrackBtn = document.getElementById("waterTrackBtn");
const waterLimitError = document.getElementById("waterLimitError");
const waterFriendInsight = document.getElementById("waterFriendInsight");
const waterProgress = document.getElementById("waterProgress");
const waterClearBtn = document.getElementById("waterClearBtn");
const waterGoalResetCountdown = document.getElementById("waterGoalResetCountdown");
const sleepInput = document.getElementById("sleepInput");
const sleepSaveBtn = document.getElementById("sleepSaveBtn");
const bedtimeTimeInput = document.getElementById("bedtimeTimeInput");
const bedtimeSetBtn = document.getElementById("bedtimeSetBtn");
const bedtimeInputError = document.getElementById("bedtimeInputError");
const dailyRoutineEditorModal = document.getElementById("dailyRoutineEditorModal");
const dailyRoutineEditorTitle = document.getElementById("dailyRoutineEditorTitle");
const dailyRoutineStepCounter = document.getElementById("dailyRoutineStepCounter");
const dailyRoutineActivityStep = document.getElementById("dailyRoutineActivityStep");
const dailyRoutineTimeStep = document.getElementById("dailyRoutineTimeStep");
const dailyRoutineActivityHint = document.getElementById("dailyRoutineActivityHint");
const dailyRoutineTimeHint = document.getElementById("dailyRoutineTimeHint");
const dailyRoutineActivitySelect = document.getElementById("dailyRoutineActivitySelect");
const dailyRoutineTimeSelect = document.getElementById("dailyRoutineTimeSelect");
const dailyRoutineTimeInput = document.getElementById("dailyRoutineTimeInput");
const dailyRoutineEditorError = document.getElementById("dailyRoutineEditorError");
const dailyRoutineEditorDots = document.getElementById("dailyRoutineEditorDots");
const dailyRoutineEditorPreviousBtn = document.getElementById("dailyRoutineEditorPreviousBtn");
const dailyRoutineEditorNextBtn = document.getElementById("dailyRoutineEditorNextBtn");
const dailyRoutineCustomActivityModal = document.getElementById("dailyRoutineCustomActivityModal");
const dailyRoutineCustomInput = document.getElementById("dailyRoutineCustomInput");
const dailyRoutineCustomError = document.getElementById("dailyRoutineCustomError");
const sleepResetCountdown = document.getElementById("sleepResetCountdown");
const sleepLimitError = document.getElementById("sleepLimitError");
const sleepFriendInsight = document.getElementById("sleepFriendInsight");
const sleepResult = document.getElementById("sleepResult");
const bedtimeReminderModal = document.getElementById("bedtimeReminderModal");
const bedtimeReminderPreview = document.getElementById("bedtimeReminderPreview");
const wellnessMusicFrame = document.getElementById("wellnessMusicFrame");
const quoteDisplay = document.getElementById("quoteDisplay");
const gratitudeInput = document.getElementById("gratitudeInput");
const gratitudeSaveBtn = document.getElementById("gratitudeSaveBtn");
const gratitudeResetCountdown = document.getElementById("gratitudeResetCountdown");
const gratitudeLimitError = document.getElementById("gratitudeLimitError");
const gratitudeLogs = document.getElementById("gratitudeLogs");
const gratitudeFriendInsight = document.getElementById("gratitudeFriendInsight");
const dailyChallengeElement = document.getElementById("dailyChallenge");
const challengeResultElement = document.getElementById("challengeResult");
const challengeCompleteBtn = document.getElementById("challengeCompleteBtn");
const dailyChallengeResetCountdown = document.getElementById("dailyChallengeResetCountdown");
const dailyChallengeFriendInsight = document.getElementById("dailyChallengeFriendInsight");
const wellnessScoreEl = document.getElementById("wellnessScore");
const wellnessStatusEl = document.getElementById("wellnessStatus");
const wellnessScoreInfoModal = document.getElementById("wellnessScoreInfoModal");
const wellnessInfoCategory = document.getElementById("wellnessInfoCategory");
const wellnessInfoScore = document.getElementById("wellnessInfoScore");
const wellnessInfoStatus = document.getElementById("wellnessInfoStatus");
const wellnessScoreResetCountdown = document.getElementById("wellnessScoreResetCountdown");
const wellnessReassuranceEl = document.getElementById("wellnessReassurance");
const wellnessDoNowEl = document.getElementById("wellnessDoNow");
const wellnessFriendInsight = document.getElementById("wellnessFriendInsight");
const dayProgressEl = document.getElementById("dayProgress");
const dayProgressBarEl = document.getElementById("dayProgressBar");
const dayProgressFillEl = document.getElementById("dayProgressFill");
const dayProgressValueEl = document.getElementById("dayProgressValue");
const dayProgressStatusEl = document.getElementById("dayProgressStatus");
const dayProgressNoteEl = document.getElementById("dayProgressNote");
const todayFocusStateEl = document.getElementById("todayFocusState");
const todayFocusPromptEl = document.getElementById("todayFocusPrompt");
const todayFocusActionEl = document.getElementById("todayFocusAction");
const todayFocusMoodEl = document.getElementById("todayFocusMood");
const todayFocusSleepEl = document.getElementById("todayFocusSleep");
const todayFocusWaterEl = document.getElementById("todayFocusWater");
const todayFocusTasksEl = document.getElementById("todayFocusTasks");
const todayFocusPrioritiesEl = document.getElementById("todayFocusPriorities");
const insightsCard = document.getElementById("insightsCard");
const dashboardLoadingMessage = document.getElementById("dashboardLoadingMessage");
const insightTaskProgress = document.getElementById("insightTaskProgress");
const insightTaskTopLabel = document.getElementById("insightTaskTopLabel");
const insightTaskTopBar = document.getElementById("insightTaskTopBar");
const insightMetricTitle = document.getElementById("insightMetricTitle");
const insightMetricLabel = document.getElementById("insightMetricLabel");
const insightWeeklyResetCountdown = document.getElementById("insightWeeklyResetCountdown");
const insightLineGraph = document.getElementById("insightLineGraph");
const insightAxisLayer = document.getElementById("insightAxisLayer");
const insightBarLayer = document.getElementById("insightBarLayer");
const insightBarLabelLayer = document.getElementById("insightBarLabelLayer");
const insightGraphTrack = document.getElementById("insightGraphTrack");
const insightGraphScroll = document.getElementById("insightGraphScroll");
const uxToast = document.getElementById("uxToast");
const uxToastText = document.getElementById("uxToastText");
const uxToastAction = document.getElementById("uxToastAction");
const clearDataLock = document.getElementById("clearDataLock");
let clearDataLockActive = false;
let clearDataLockInertState = [];
let clearDataLockPreviousFocus = null;
let dashboardLoadingMessageTimer = null;
let dashboardLoadingMessageSequenceActive = false;
let clearAllDataInProgress = false;
let dashboardLoadingMessageIndex = 0;
const dashboardLoadingMessages = [
  { text: "Getting your dashboard ready", durationMs: 2400 },
  { text: "Gathering your check-ins", durationMs: 3400 },
  { text: "Finding a gentle focus for today", durationMs: 4300 },
  { text: "Arranging your routines and reflections", durationMs: 5600 },
  { text: "Adding the finishing touches" }
];

function stopDashboardLoadingMessageSequence() {
  if (dashboardLoadingMessageTimer) {
    clearTimeout(dashboardLoadingMessageTimer);
    dashboardLoadingMessageTimer = null;
  }
  dashboardLoadingMessageSequenceActive = false;
  dashboardLoadingMessageIndex = 0;
}

function advanceDashboardLoadingMessageSequence() {
  if (
    !dashboardLoadingMessageSequenceActive
    || !dashboard?.classList.contains("preload-shell")
    || getComputedStyle(dashboard).display === "none"
  ) {
    stopDashboardLoadingMessageSequence();
    return;
  }

  const currentMessage = dashboardLoadingMessages[dashboardLoadingMessageIndex];
  if (!currentMessage || dashboardLoadingMessageIndex >= dashboardLoadingMessages.length - 1) return;
  dashboardLoadingMessageTimer = setTimeout(() => {
    dashboardLoadingMessageTimer = null;
    dashboardLoadingMessageIndex += 1;
    dashboardLoadingMessage.textContent = dashboardLoadingMessages[dashboardLoadingMessageIndex].text;
    advanceDashboardLoadingMessageSequence();
  }, currentMessage.durationMs);
}

function syncDashboardLoadingMessage() {
  if (!dashboardLoadingMessage) return;
  const isLoading = dashboard?.classList.contains("preload-shell")
    && getComputedStyle(dashboard).display !== "none";
  document.documentElement.classList.toggle("dashboard-loading-active", isLoading);
  if (!isLoading) {
    stopDashboardLoadingMessageSequence();
    return;
  }
  if (dashboardLoadingMessageSequenceActive) return;

  dashboardLoadingMessageSequenceActive = true;
  dashboardLoadingMessageIndex = 0;
  dashboardLoadingMessage.textContent = dashboardLoadingMessages[0].text;
  advanceDashboardLoadingMessageSequence();
}

if (dashboard && dashboardLoadingMessage) {
  new MutationObserver(syncDashboardLoadingMessage).observe(dashboard, {
    attributes: true,
    attributeFilter: ["class", "style"]
  });
  syncDashboardLoadingMessage();
}
const dailyRoutineList = document.getElementById("dailyRoutineList");
const dailyRoutineMeta = document.getElementById("dailyRoutineMeta");
const dailyRoutineGenerateBtn = document.getElementById("dailyRoutineGenerateBtn");
const dailyRoutineAddBtn = document.getElementById("dailyRoutineAddBtn");
const dailyRoutineReplaceBtn = document.getElementById("dailyRoutineReplaceBtn");
const dailyRoutineClearBtn = document.getElementById("dailyRoutineClearBtn");
const dailyRoutineStartTimeBtn = document.getElementById("dailyRoutineStartTimeBtn");
const dailyRoutineStartTimeSelect = document.getElementById("dailyRoutineStartTimeSelect");
const dailyRoutineStartTimeModal = document.getElementById("dailyRoutineStartTimeModal");
const dailyRoutineDeleteBtn = document.getElementById("dailyRoutineDeleteBtn");
const dailyRoutineDeleteModal = document.getElementById("dailyRoutineDeleteModal");
const dailyRoutineDeleteSelect = document.getElementById("dailyRoutineDeleteSelect");
const dailyRoutineDeleteError = document.getElementById("dailyRoutineDeleteError");
const startupBehaviorMemory = document.getElementById("startupBehaviorMemory");

const appDialogQueue = [];
let activeAppDialog = null;
let appDialogClosing = false;
let appDialogCloseTimer = null;

function showAppDialog(message, options = {}) {
  const type = ["alert", "confirm", "prompt"].includes(options.type) ? options.type : "alert";
  return new Promise((resolve) => {
    const sections = Array.isArray(options.sections)
      ? options.sections
        .filter((section) => section && typeof section === "object")
        .map((section) => ({
          label: String(section.label || ""),
          text: String(section.text || "")
        }))
      : [];
    appDialogQueue.push({
      message: String(message ?? ""),
      initialMessage: String(message ?? ""),
      title: String(options.title || (type === "confirm" ? "Please confirm" : type === "prompt" ? "Enter a value" : "Notice")),
      eyebrow: String(options.eyebrow || ""),
      variant: options.variant === "destructive" ? "destructive" : "",
      sections,
      type,
      defaultValue: String(options.defaultValue ?? ""),
      inputFormat: options.inputFormat === "bedtime" ? "bedtime" : "",
      confirmText: String(options.confirmText || (type === "confirm" ? "Continue" : type === "prompt" ? "Save" : "OK")),
      cancelText: String(options.cancelText || "Cancel"),
      resolve
    });
    presentNextAppDialog();
  });
}

function presentNextAppDialog() {
  if (activeAppDialog || appDialogClosing || !appDialogQueue.length || !appDialogModal) return;
  activeAppDialog = appDialogQueue.shift();
  appDialogTitle.textContent = activeAppDialog.title;
  appDialogModal.dataset.variant = activeAppDialog.variant;
  appDialogModal.classList.toggle("is-structured", activeAppDialog.sections.length > 0 || !!activeAppDialog.eyebrow);
  appDialogEyebrow.textContent = activeAppDialog.eyebrow;
  appDialogEyebrow.hidden = !activeAppDialog.eyebrow;
  appDialogMessage.replaceChildren();
  appDialogMessage.classList.toggle("has-sections", activeAppDialog.sections.length > 0);
  if (activeAppDialog.sections.length) {
    activeAppDialog.sections.forEach(({ label, text }) => {
      const section = document.createElement("p");
      section.className = "app-dialog-section";
      if (label) {
        const heading = document.createElement("strong");
        heading.textContent = label;
        section.appendChild(heading);
      }
      if (text) {
        const detail = document.createElement("span");
        detail.className = "app-dialog-section-text";
        detail.textContent = text;
        section.appendChild(detail);
      }
      appDialogMessage.appendChild(section);
    });
  } else {
    appDialogMessage.textContent = activeAppDialog.message;
  }
  appDialogConfirmBtn.classList.toggle("app-dialog-confirm-destructive", activeAppDialog.variant === "destructive");
  appDialogInput.type = "text";
  appDialogInput.value = activeAppDialog.defaultValue;
  appDialogInput.placeholder = activeAppDialog.inputFormat === "bedtime" ? "HH:MM (24-hour)" : "";
  if (activeAppDialog.inputFormat === "bedtime") {
    appDialogInput.maxLength = 5;
  } else {
    appDialogInput.removeAttribute("maxlength");
  }
  appDialogModal.classList.remove("is-closing");
  appDialogInput.hidden = activeAppDialog.type !== "prompt";
  appDialogCancelBtn.hidden = activeAppDialog.type === "alert";
  appDialogCancelBtn.textContent = activeAppDialog.cancelText;
  appDialogConfirmBtn.textContent = activeAppDialog.confirmText;
  appDialogModal.style.display = "flex";
  appDialogModal.setAttribute("aria-hidden", "false");
  ensureAppBackGuardState("app-dialog", true);
  (activeAppDialog.type === "prompt" ? appDialogInput : appDialogConfirmBtn).focus();
}

function finishAppDialogClose() {
  if (!appDialogClosing) return;
  if (appDialogCloseTimer) {
    clearTimeout(appDialogCloseTimer);
    appDialogCloseTimer = null;
  }
  appDialogClosing = false;
  appDialogModal.classList.remove("is-closing");
  appDialogModal.style.display = "none";
  queueMicrotask(presentNextAppDialog);
}

function closeAppDialog(confirmed = false) {
  if (!activeAppDialog) return false;
  const dialog = activeAppDialog;
  let promptValue = appDialogInput.value;
  if (confirmed && dialog.type === "prompt" && dialog.inputFormat === "bedtime") {
    const match = promptValue.trim().match(/^(\d{1,2}):(\d{2})$/);
    const hour = match ? Number(match[1]) : NaN;
    const minute = match ? Number(match[2]) : NaN;
    if (!match || hour > 23 || minute > 59) {
      appDialogMessage.textContent = "Enter a valid 24-hour time from 00:00 to 23:59.";
      appDialogInput.focus();
      return false;
    }
    const parsed = parseBedtimeInput(promptValue);
    if (!parsed.ok) {
      appDialogMessage.textContent = parsed.message;
      appDialogInput.focus();
      return false;
    }
    promptValue = parsed.formattedTime;
  }
  const result = dialog.type === "prompt"
    ? (confirmed ? promptValue : null)
    : dialog.type === "confirm" ? !!confirmed : true;
  activeAppDialog = null;
  appDialogClosing = true;
  appDialogModal.classList.add("is-closing");
  appDialogModal.setAttribute("aria-hidden", "true");
  dialog.resolve(result);
  appDialogCloseTimer = setTimeout(finishAppDialogClose, 240);
  return true;
}

function appDialogKeydown(event) {
  if (!activeAppDialog) return;
  if (event.key === "Escape") {
    event.preventDefault();
    closeAppDialog(false);
  } else if (event.key === "Enter" && activeAppDialog.type !== "alert") {
    event.preventDefault();
    closeAppDialog(true);
  }
}

function appAlert(message, options = {}) {
  return showAppDialog(message, { ...options, type: "alert" });
}

function appConfirm(message, options = {}) {
  return showAppDialog(message, { ...options, type: "confirm" });
}

function appPrompt(message, defaultValue = "", options = {}) {
  return showAppDialog(message, { ...options, type: "prompt", defaultValue });
}

let popupScrollLockActive = false;
let popupScrollLockScrollY = 0;
let popupScrollLockSyncQueued = false;
const popupScrollLockSelector = '[id$="Modal"], [id$="modal"], [aria-modal="true"], #emailVerificationGate, #accountOverlay, #clearDataLock';

function syncPopupScrollLock() {
  const shouldLock = Array.from(document.querySelectorAll(popupScrollLockSelector))
    .some((popup) => popup.getClientRects().length > 0
      && getComputedStyle(popup).visibility !== "hidden"
      && popup.getAttribute("aria-hidden") !== "true");
  if (!document.body) return;
  const bodyLocked = document.body.classList.contains("popup-scroll-locked");
  const rootLocked = document.documentElement.classList.contains("popup-scroll-locked");
  if (shouldLock === popupScrollLockActive && bodyLocked === shouldLock && rootLocked === shouldLock) return;
  popupScrollLockActive = shouldLock;
  if (shouldLock) {
    if (!bodyLocked && !rootLocked) popupScrollLockScrollY = window.scrollY;
    document.body.style.setProperty("--app-popup-scroll-lock-top", `-${popupScrollLockScrollY}px`);
    document.documentElement.classList.add("popup-scroll-locked");
    document.body.classList.add("popup-scroll-locked");
    return;
  }
  const rootStyle = document.documentElement.style;
  const previousScrollBehavior = rootStyle.getPropertyValue("scroll-behavior");
  const previousScrollBehaviorPriority = rootStyle.getPropertyPriority("scroll-behavior");
  rootStyle.setProperty("scroll-behavior", "auto", "important");
  document.documentElement.classList.remove("popup-scroll-locked");
  document.body.classList.remove("popup-scroll-locked");
  document.body.style.removeProperty("--app-popup-scroll-lock-top");
  window.scrollTo(0, popupScrollLockScrollY);
  if (previousScrollBehavior) {
    rootStyle.setProperty("scroll-behavior", previousScrollBehavior, previousScrollBehaviorPriority);
  } else {
    rootStyle.removeProperty("scroll-behavior");
  }
}

function schedulePopupScrollLockSync() {
  if (popupScrollLockSyncQueued) return;
  popupScrollLockSyncQueued = true;
  queueMicrotask(() => {
    popupScrollLockSyncQueued = false;
    syncPopupScrollLock();
  });
}

function reconcilePopupScrollLockBeforeGesture() {
  if (
    !document.body?.classList.contains("popup-scroll-locked")
    && !document.documentElement.classList.contains("popup-scroll-locked")
  ) return;
  syncPopupScrollLock();
}

new MutationObserver(schedulePopupScrollLockSync).observe(document.documentElement, {
  subtree: true,
  childList: true,
  attributes: true,
  attributeFilter: ["class", "style", "hidden", "aria-hidden"]
});
document.addEventListener("touchstart", reconcilePopupScrollLockBeforeGesture, { capture: true, passive: true });
document.addEventListener("wheel", reconcilePopupScrollLockBeforeGesture, { capture: true, passive: true });
schedulePopupScrollLockSync();

appDialogConfirmBtn?.addEventListener("click", () => closeAppDialog(true));
appDialogCancelBtn?.addEventListener("click", () => closeAppDialog(false));
appDialogModal?.addEventListener("keydown", appDialogKeydown);
appDialogModal?.addEventListener("animationend", (event) => {
  if (event.target === appDialogModal && event.animationName === "appDialogBackdropOut") {
    finishAppDialogClose();
  }
});
appDialogInput?.addEventListener("input", () => {
  if (activeAppDialog?.inputFormat !== "bedtime") return;
  appDialogMessage.textContent = activeAppDialog.initialMessage;
  const raw = appDialogInput.value;
  if (!/^\d*:?[\d]*$/.test(raw)) return;
  const digits = raw.replace(":", "");
  if (digits.length > 4) return;
  if (raw.includes(":")) return;
  if (digits.length === 3) {
    const firstTwo = Number(digits.slice(0, 2));
    appDialogInput.value = firstTwo <= 23
      ? `${digits.slice(0, 2)}:${digits.slice(2)}`
      : `${digits.slice(0, 1)}:${digits.slice(1)}`;
  } else if (digits.length === 4) {
    appDialogInput.value = `${digits.slice(0, 2)}:${digits.slice(2)}`;
  }
});
appDialogModal?.addEventListener("click", (event) => {
  if (event.target === appDialogModal) closeAppDialog(false);
});
aiProfileEditorSaveBtn?.addEventListener("click", saveAiProfileEdits);
aiProfileEditorCancelBtn?.addEventListener("click", closeAiProfileEditor);
editAiMemoryBtn?.addEventListener("click", openAiProfileEditor);
aiProfileEditorModal?.addEventListener("click", (event) => {
  if (event.target === aiProfileEditorModal) closeAiProfileEditor();
});
aiProfileEditorModal?.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    closeAiProfileEditor();
  }
});
dailyRoutineStartTimeSelect?.addEventListener("change", () => {
  handleDailyRoutineStartTimeChange().catch((err) => {
    structuredLog("error", "dailyRoutine.startTime", err?.message || String(err));
    renderDailyRoutine();
    showToast("Could not update the routine start time. Please try again.");
  });
});
dailyRoutineStartTimeModal?.addEventListener("click", (event) => {
  if (event.target === dailyRoutineStartTimeModal) closeDailyRoutineStartTimeModal();
});
dailyRoutineDeleteModal?.addEventListener("click", (event) => {
  if (event.target === dailyRoutineDeleteModal) closeDailyRoutineDeleteModal();
});

// ---------- SPLASH + AUTH CHECK ----------
document.documentElement.classList.add("splash-active");
document.body.classList.add("splash-active");
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
let splashRemoved = false;
let splashRemovedAtMs = 0;
let dashboardLoadingShellRequested = false;
let dashboardLoadingShellDelayTimer = null;
const DASHBOARD_LOADING_AFTER_SPLASH_DELAY_MS = 500;
let appBackGuardInitialized = false;
let welcomeBackThisSession = false;

function hasAppBackGuardState() {
  return !!(history?.state && history.state.__novaBackGuard === true);
}

function ensureAppBackGuardState(reason = "guard", forcePush = false) {
  try {
    if (!forcePush && hasAppBackGuardState()) return;
    history.pushState({
      ...(history.state && typeof history.state === "object" ? history.state : {}),
      __novaBackGuard: true,
      reason,
      ts: Date.now()
    }, "", location.href);
  } catch (_) {}
}

function closeTopLayerForSystemBack() {
  if (activeAppDialog) {
    closeAppDialog(false);
    return true;
  }

  const weeklyHelpRecapModal = document.getElementById("weeklyHelpRecapModal");
  if (weeklyHelpRecapModal && weeklyHelpRecapModal.style.display === "flex") {
    closeWeeklyHelpRecapModal();
    return true;
  }

  if (aiProfileEditorModal && aiProfileEditorModal.style.display === "flex") {
    return true;
  }

  if (isEditableElementActive()) {
    const active = document.activeElement;
    if (active && typeof active.blur === "function") active.blur();
    return true;
  }

  if (welcomeGuideModal && welcomeGuideModal.style.display === "flex") {
    closeWelcomeGuide();
    return true;
  }

  if (themeSetupModal && themeSetupModal.style.display === "flex" && !themeSetupResolve) {
    closeThemeSetupModal(null, true);
    return true;
  }

  if (reverseFriendRequestModal && reverseFriendRequestModal.style.display === "flex") {
    closeReverseFriendRequestModal(null, true, "dismiss");
    return true;
  }

  if (addFriendModal && addFriendModal.style.display === "flex") {
    closeAddFriendModal(null, true);
    return true;
  }

  if (importTransferModal && importTransferModal.style.display === "flex") {
    closeImportTransferModal(null, true);
    return true;
  }

  if (bedtimeReminderModal && bedtimeReminderModal.style.display === "flex") {
    closeBedtimeReminderModal(null, true);
    return true;
  }

  if (googleIdentityModal && googleIdentityModal.style.display === "flex") {
    closeGoogleIdentitySetupModal();
    return true;
  }

  if (reportRedirectConfirmModal && reportRedirectConfirmModal.style.display === "flex") {
    closeReportRedirectConfirm(null, true);
    return true;
  }

  if (tosModal && tosModal.style.display === "flex") {
    return true;
  }

  if (accountPanel && accountPanel.style.display === "block") {
    closeAccountPanel();
    return true;
  }

  if (signInModal && signInModal.style.display === "flex" && authMode === "signup") {
    toggleAuth();
    return true;
  }

  return false;
}

function initializeUniversalBackHandling() {
  if (appBackGuardInitialized) return;
  appBackGuardInitialized = true;

  ensureAppBackGuardState("init");

  window.addEventListener("popstate", () => {
    const consumed = closeTopLayerForSystemBack();
    if (consumed) ensureAppBackGuardState("consumed");
  });

  document.addEventListener("focusin", () => {
    if (!isEditableElementActive()) return;
    ensureAppBackGuardState("input-focus");
  });
}

function hideSplash() {
  if (splashRemoved || !splash) return;
  splash.classList.add("hide");
  setTimeout(() => {
    if (!splashRemoved) {
      splash.remove();
      splashRemoved = true;
      splashRemovedAtMs = Date.now();
      document.body.classList.remove("splash-active");
      document.documentElement.classList.remove("splash-active");
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      scheduleDashboardLoadingShellDisplay();
    }
  }, 1000);
}

function updateAccountButtonScrollState() {
  if (!accountBtn) return;
  const isScrolled = window.scrollY > 18;
  accountBtn.classList.toggle("account-btn-scrolled", isScrolled);
}

window.addEventListener("scroll", updateAccountButtonScrollState, { passive: true });
window.addEventListener("resize", updateAccountButtonScrollState);
updateAccountButtonScrollState();

function toggleAccountPanel() {
  if (!accountPanel || !accountOverlay) return;
  const isOpen = accountPanel.style.display === "block";
  if (isOpen) {
    closeAccountPanel();
    return;
  }

  if (accountShortcutsCollapseTimeoutId) {
    clearTimeout(accountShortcutsCollapseTimeoutId);
    accountShortcutsCollapseTimeoutId = null;
  }
  accountPanel.style.display = "block";
  accountOverlay.style.display = "block";
  ensureAppBackGuardState("account-panel", true);
  setAccountTab("general");
  accountPanel.scrollTop = 0;
  const user = auth.currentUser;
  if (user?.uid) {
    loadFriendRequests(user.uid);
    loadSentFriendRequests(user.uid);
    loadFriendsInsights(user.uid);
  }
}

function closeAccountPanel() {
  if (!accountPanel || !accountOverlay) return;
  if (accountPanel.style.display === "block") {
    discardReminderQuietHoursDraft();
    if (accountShortcutsCollapseTimeoutId) clearTimeout(accountShortcutsCollapseTimeoutId);
    accountShortcutsCollapseTimeoutId = setTimeout(() => {
      accountShortcutsCollapseTimeoutId = null;
      keyboardShortcutsExpanded = false;
      renderKeyboardShortcutsBox();
    }, ACCOUNT_SHORTCUT_COLLAPSE_DELAY_MS);
  }
  accountPanel.style.display = "none";
  accountOverlay.style.display = "none";
  accountPanel.scrollTop = 0;
}

function setAccountTab(tabKey = "general") {
  const safeTab = String(tabKey || "general").trim().toLowerCase();
  accountTabButtons.forEach((buttonEl) => {
    const buttonTab = String(buttonEl?.dataset?.accountTab || "").trim().toLowerCase();
    buttonEl.classList.toggle("active", buttonTab === safeTab);
  });
  accountTabPanels.forEach((panelEl) => {
    const panelTab = String(panelEl?.dataset?.accountPanel || "").trim().toLowerCase();
    panelEl.classList.toggle("active", panelTab === safeTab);
  });

  if (safeTab === "friends") {
    const user = auth.currentUser;
    if (user?.uid) loadFriendRequests(user.uid);
  }
}

if (accountTabButtons.length) {
  accountTabButtons.forEach((buttonEl) => {
    buttonEl.addEventListener("click", () => {
      setAccountTab(buttonEl?.dataset?.accountTab || "general");
    });
  });
}

function setAccountDisplayNameError(message = "") {
  if (!accountDisplayNameError) return;
  const text = String(message || "").trim();
  accountDisplayNameError.innerText = text;
  accountDisplayNameError.style.display = text ? "block" : "none";
}

function readCachedAccountUsername(userId) {
  const safeUserId = String(userId || "").trim();
  if (!safeUserId) return "";
  try {
    const cachedUsername = String(localStorage.getItem(`${ACCOUNT_USERNAME_CACHE_PREFIX}${safeUserId}`) || "").trim();
    return validateSignupUsername(cachedUsername).ok ? cachedUsername : "";
  } catch (err) {
    structuredLog("warn", "profile.username.cache.read", err?.message || String(err), { userId: safeUserId });
    return "";
  }
}

function cacheAccountUsername(userId, username) {
  const safeUserId = String(userId || "").trim();
  const safeUsername = String(username || "").trim();
  if (!safeUserId || !validateSignupUsername(safeUsername).ok) return;
  try {
    localStorage.setItem(`${ACCOUNT_USERNAME_CACHE_PREFIX}${safeUserId}`, safeUsername);
  } catch (err) {
    structuredLog("warn", "profile.username.cache.write", err?.message || String(err), { userId: safeUserId });
  }
}

function updateAccountPanel(user) {
  if (!user) {
    if (accountName) accountName.innerText = "-";
    if (accountDisplayName) accountDisplayName.innerText = "-";
    setAccountDisplayNameError("");
    if (accountEmail) accountEmail.innerText = "-";
    if (accountUid) accountUid.innerText = "-";
    if (clearDataBtn) {
      clearDataBtn.disabled = true;
      clearDataBtn.title = "No data to clear";
    }
    applyAccountPasswordResetCooldownUI(0);
    return;
  }

  const providerIds = Array.isArray(user.providerData)
    ? user.providerData.map((entry) => String(entry?.providerId || "").trim().toLowerCase())
    : [];
  const isGoogleAccount = providerIds.includes("google.com");
  const hasPasswordAccount = providerIds.includes("password");
  const uid = String(user.uid || "");
  const cachedIdentity = accountIdentityCache.get(uid);
  const storedUsername = readCachedAccountUsername(uid);
  const fallbackName = (isGoogleAccount && !hasPasswordAccount
    ? (buildUsernameSeedFromDisplayName(user.displayName) || "user")
    : ((user.email || "").split("@")[0] || "User"));
  const rawDisplayName = String(
    hasPasswordAccount
      ? (cachedIdentity?.displayName || accountDisplayName?.innerText || fallbackName)
      : (user.displayName || "")
  ).trim();
  if (accountName) accountName.innerText = cachedIdentity?.username || storedUsername || fallbackName;
  if (accountDisplayName) {
    accountDisplayName.innerText = cachedIdentity?.displayName
      || (hasPasswordAccount ? fallbackName : normalizeDisplayNameValue(rawDisplayName))
      || fallbackName;
  }
  if (accountEmail) accountEmail.innerText = user.email || "Not available";
  if (accountUid) accountUid.innerText = user.uid || "Not available";
  updateAccountPasswordResetCooldownTicker();
  setAccountDisplayNameError("");

  void syncAccountIdentityFromProfile(user);
}

function syncAccountIdentityFromProfile(user) {
  const activeUid = String(user?.uid || "").trim();
  if (!activeUid) return Promise.resolve();
  if (accountIdentityCache.has(activeUid)) return Promise.resolve();
  const existingSync = accountIdentitySyncInFlight.get(activeUid);
  if (existingSync) return existingSync;

  const syncPromise = loadAccountIdentityFromProfile(user).finally(() => {
    if (accountIdentitySyncInFlight.get(activeUid) === syncPromise) {
      accountIdentitySyncInFlight.delete(activeUid);
    }
  });
  accountIdentitySyncInFlight.set(activeUid, syncPromise);
  return syncPromise;
}

async function loadAccountIdentityFromProfile(user) {
  const activeUid = String(user?.uid || "").trim();
  if (!activeUid) return;

  const safeEmail = String(user?.email || "").trim().toLowerCase();
  const providerIds = Array.isArray(user?.providerData)
    ? user.providerData.map((entry) => String(entry?.providerId || "").trim().toLowerCase())
    : [];
  const isGoogleAccount = providerIds.includes("google.com");
  const emailLocalIdentity = getEmailLocalIdentity(safeEmail);
  const googleSeed = buildUsernameSeedFromDisplayName(user?.displayName) || "user";
  const storedUsername = readCachedAccountUsername(activeUid);
  let profileData = {};
  let usernameResolvedFromProfile = false;
  const normalizeResolvedUsername = (value) => {
    const normalized = normalizeUsernameForLookup(value);
    if (isGoogleAccount && emailLocalIdentity && normalized === emailLocalIdentity) return "";
    return normalized;
  };
  let usernameValue = storedUsername || (isGoogleAccount ? googleSeed : "user");
  let displayNameValue = normalizeDisplayNameValue(user?.displayName) || usernameValue;
  let hasLegacyInvalidDisplayName = false;

  try {
    const profileRes = await fsGetDoc(doc(db, "users", activeUid, "settings", "profile"), 'profile');
    if (profileRes.exists) {
      profileData = profileRes.data || {};
      const profileDisplayRaw = String(profileData.displayName || "").trim();
      if (profileDisplayRaw && !validateSignupDisplayName(profileDisplayRaw).ok) {
        hasLegacyInvalidDisplayName = true;
      }
      const profileUsernameRaw = getCaseSensitiveUsernameInputValue(profileData.username || profileData.name || "");
      const profileUsernameValue = normalizeResolvedUsername(profileUsernameRaw);
      if (profileUsernameValue) {
        usernameValue = validateSignupUsername(profileUsernameRaw).ok
          ? profileUsernameRaw
          : profileUsernameValue;
        usernameResolvedFromProfile = true;
      }
      displayNameValue = normalizeDisplayNameValue(profileData.displayName)
        || normalizeDisplayNameValue(user?.displayName)
        || usernameValue;
    }

    // Prefer the profile value; directory query order is not stable when legacy duplicate claims exist.
    const usernameByUidSnap = await fsGetDocs(query(
      collection(db, "usernameDirectory"),
      where("uid", "==", activeUid)
    ));
    const ownedUsernameDocs = [...(usernameByUidSnap?.docs || [])]
      .sort((left, right) => String(left.id || "").localeCompare(String(right.id || "")));
    const profileUsernameRaw = getCaseSensitiveUsernameInputValue(profileData.username || profileData.name || "");
    const profileUsername = validateSignupUsername(profileUsernameRaw).ok
      ? normalizeResolvedUsername(profileUsernameRaw)
      : "";
    const canonicalDoc = ownedUsernameDocs.find((docSnap) => {
      return normalizeResolvedUsername(docSnap?.id || "") === profileUsername;
    }) || ownedUsernameDocs.find((docSnap) => !!normalizeResolvedUsername(docSnap?.id || ""));
    let canonicalUsername = profileUsername || normalizeResolvedUsername(canonicalDoc?.id || "");
    if (canonicalUsername) {
      const canonicalData = canonicalDoc?.data?.() || {};
      const canonicalUsernameRaw = getCaseSensitiveUsernameInputValue(
        canonicalData.name || canonicalData.username || canonicalDoc?.id || ""
      );
      usernameValue = validateSignupUsername(canonicalUsernameRaw).ok
        && normalizeResolvedUsername(canonicalUsernameRaw) === canonicalUsername
        ? canonicalUsernameRaw
        : canonicalUsername;
      usernameResolvedFromProfile = true;
    }
    const canonicalData = canonicalDoc?.data?.() || {};
    let legacyIdentityData = {};
    if (safeEmail) {
      const legacyIdentitySnap = await fsGetDoc(doc(db, "userDirectory", safeEmail), 'userDirectory');
      if (legacyIdentitySnap.exists) legacyIdentityData = legacyIdentitySnap.data || {};
    }
    const canonicalWithoutSeparators = canonicalUsername.replace(/[-_]/g, "");
    const recoverableUsername = [
      storedUsername,
      profileData.username,
      profileData.name,
      legacyIdentityData.username,
      legacyIdentityData.name,
      canonicalData.username,
      canonicalData.name
    ].map(getCaseSensitiveUsernameInputValue).find((candidate) => {
      const normalized = normalizeResolvedUsername(candidate);
      return /[-_]/.test(candidate)
        && isValidUsernameKey(normalized)
        && normalized.replace(/[-_]/g, "") === canonicalWithoutSeparators;
    });

    const profileUsernameIsClaimed = ownedUsernameDocs.some((docSnap) => {
      return normalizeResolvedUsername(docSnap?.id || "") === profileUsername;
    });
    const usernameToRestore = recoverableUsername
      || (profileUsername && /[-_]/.test(profileUsernameRaw) && !profileUsernameIsClaimed
        ? profileUsernameRaw
        : "");
    const usernameToRestoreIsClaimed = ownedUsernameDocs.some((docSnap) => {
      return normalizeResolvedUsername(docSnap?.id || "") === normalizeResolvedUsername(usernameToRestore);
    });
    if (usernameToRestore && (
      usernameToRestore.toLowerCase() !== canonicalUsername
      || !usernameToRestoreIsClaimed
    )) {
      try {
        await claimUsernameDirectoryEntry(activeUid, usernameToRestore, safeEmail, displayNameValue);
        canonicalUsername = normalizeResolvedUsername(usernameToRestore);
        const repairedProfile = {
          username: usernameToRestore,
          name: usernameToRestore,
          updatedAt: serverTimestamp()
        };
        await setDoc(doc(db, "users", activeUid, "settings", "profile"), repairedProfile, { merge: true });
        if (safeEmail) {
          await setDoc(doc(db, "userDirectory", safeEmail), repairedProfile, { merge: true });
        }
        usernameResolvedFromProfile = true;
      } catch (err) {
        structuredLog('warn', 'profile.username.recovery', err?.message || String(err), { userId: activeUid });
      }
    }

    if (canonicalUsername) {
      const canonicalUsernameRaw = usernameToRestore || getCaseSensitiveUsernameInputValue(
        canonicalData.name || canonicalData.username || canonicalDoc?.id || ""
      );
      usernameValue = validateSignupUsername(canonicalUsernameRaw).ok
        && normalizeResolvedUsername(canonicalUsernameRaw) === canonicalUsername
        ? canonicalUsernameRaw
        : canonicalUsername;
    }
  } catch (err) {
    structuredLog('warn', 'profile.identity.sync', err?.message || String(err), { userId: activeUid });
  }

  const stillActive = String(auth.currentUser?.uid || "").trim() === activeUid;
  if (!stillActive) return;

  if (usernameResolvedFromProfile || (storedUsername && storedUsername !== emailLocalIdentity)) {
    accountIdentityCache.set(activeUid, { username: usernameValue, displayName: displayNameValue });
    cacheAccountUsername(activeUid, usernameValue);
  }
  if (accountName) accountName.innerText = usernameValue || storedUsername || "user";
  if (accountDisplayName) accountDisplayName.innerText = displayNameValue;
  setAccountDisplayNameError(hasLegacyInvalidDisplayName
    ? "Legacy display name contains unsupported symbols. Edit Display Name to fix it."
    : "");
}

const ACCOUNT_MODAL_LAYER_SELECTOR = [
  ".app-dialog-modal",
  "#aiProfileEditorModal",
  "#dailyRoutineEditorModal",
  "#dailyRoutineCustomActivityModal",
  "#dailyRoutineStartTimeModal",
  "#dailyRoutineDeleteModal",
  "#spotifyPlaylistModal",
  "#reportRedirectConfirmModal",
  "#importTransferModal",
  "#addFriendModal",
  "#reverseFriendRequestModal",
  "#bedtimeReminderModal",
  "#themeSetupModal",
  "#welcomeGuideModal",
  "#tosModal",
  "#wellnessScoreInfoModal",
  "#signInModal",
  "#googleIdentityModal"
].join(",");

function isAccountModalInteraction(target) {
  return target instanceof Element && !!target.closest(ACCOUNT_MODAL_LAYER_SELECTOR);
}

document.addEventListener("click", (event) => {
  if (!accountPanel || !accountBtn) return;
  if (isAccountModalInteraction(event.target)) return;
  const clickedInside = accountPanel.contains(event.target) || accountBtn.contains(event.target);
  if (!clickedInside) closeAccountPanel();
});

const handleArrowKeyScroll = (event) => {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  if (isEditableElementActive()) return;
  const direction = event.key === "ArrowDown" ? 1 : -1;
  const delta = Math.max(120, Math.round(window.innerHeight * 0.12));
  event.preventDefault();
  window.scrollBy({ top: direction * delta, left: 0, behavior: "smooth" });
};

window.addEventListener("keydown", handleArrowKeyScroll, { capture: true });

document.addEventListener("keydown", (event) => {
  handleArrowKeyScroll(event);
  if (event.key !== "Escape") return;
  if (event.defaultPrevented || isAccountModalInteraction(event.target)) return;
  closeAccountPanel();
  closeAddFriendModal();
  if (welcomeGuideModal && welcomeGuideModal.style.display === "flex") {
    closeWelcomeGuide();
  }
});

if (aiInput) {
  aiInput.addEventListener("input", () => {
    updateAiLimitUI();
  });
  aiInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    if (aiInput.value.length > AI_MAX_MESSAGE_LENGTH) return;
    void aiChat();
  });
}

if (gratitudeInput) {
  gratitudeInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    void saveGratitude();
  });
}

if (waterGoalInput) {
  waterGoalInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    void setWaterGoal();
  });
}

if (waterInput) {
  waterInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    void saveWater();
  });
}

if (task) {
  task.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    void addTask();
  });
}

if (sleepInput) {
  sleepInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    void saveSleep();
  });
}

if (addFriendEmailInput) {
  addFriendEmailInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    void submitAddFriendRequest();
  });
}

if (reminderText || reminderMinutes) {
  [reminderText, reminderMinutes].forEach((input) => {
    input?.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      void addReminder();
    });
  });
}

function getReminderAmountInputValue() {
  if (!reminderMinutes) return 0;
  const rawValue = String(reminderMinutes.value || "").trim();
  if (!rawValue) return 0;
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed)) return 0;
  return parsed;
}

const FINANCE_CURRENCY_OPTIONS = {
  usd: { label: "USD", symbol: "$" },
  eur: { label: "EUR", symbol: "€" },
  inr: { label: "INR", symbol: "₹" },
  gbp: { label: "GBP", symbol: "£" },
  jpy: { label: "JPY", symbol: "¥" },
  cad: { label: "CAD", symbol: "$" },
  aud: { label: "AUD", symbol: "$" },
  cny: { label: "CNY", symbol: "¥" }
};
const FINANCE_CURRENCY_STORAGE_KEY = "lumevine.financeCurrency";

function initializeFinanceCurrency() {
  if (!gCurrency) return;
  let selected = "usd";
  try {
    const saved = String(localStorage.getItem(FINANCE_CURRENCY_STORAGE_KEY) || "").trim().toLowerCase();
    if (saved && Object.prototype.hasOwnProperty.call(FINANCE_CURRENCY_OPTIONS, saved)) {
      selected = saved;
    }
  } catch (_) {}
  gCurrency.value = selected;
  gCurrency.addEventListener("change", () => {
    const nextValue = String(gCurrency.value || "").trim().toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(FINANCE_CURRENCY_OPTIONS, nextValue)) return;
    try {
      localStorage.setItem(FINANCE_CURRENCY_STORAGE_KEY, nextValue);
    } catch (_) {}
    if (financeResult?.innerText) calculateFinance();
  });
}

initializeFinanceCurrency();

function setReminderInputError(message = "") {
  if (!reminderLimitError) return;
  if (reminderLimitError.dataset.liveCountdown === "1") return;
  const text = String(message || "").trim();
  reminderLimitError.innerText = text;
  reminderLimitError.classList.toggle("show", !!text);
  if (text) reminderLimitError.dataset.reminderInputError = "1";
  else delete reminderLimitError.dataset.reminderInputError;
}

function clearReminderInputError() {
  if (!reminderLimitError) return;
  if (reminderLimitError.dataset.liveCountdown === "1") return;
  if (reminderLimitError.dataset.reminderInputError !== "1") return;
  reminderLimitError.innerText = "";
  reminderLimitError.classList.remove("show");
  delete reminderLimitError.dataset.reminderInputError;
}

if (reminderMinutes) {
  reminderMinutes.addEventListener("input", clearReminderInputError);
}
if (reminderText) {
  reminderText.addEventListener("input", clearReminderInputError);
}
if (reminderUnit) {
  reminderUnit.addEventListener("change", clearReminderInputError);
}

if (bedtimeTimeInput) {
  bedtimeTimeInput.addEventListener("input", () => {
    formatBedtimeInputAsYouType(bedtimeTimeInput);
    bedtimeInputTouchedSinceSync = true;
    if (bedtimeInputError) {
      bedtimeInputError.innerText = "";
      bedtimeInputError.classList.remove("show");
    }
    updateBedtimeSetButtonState();
  });

  bedtimeTimeInput.addEventListener("blur", () => {
    const parsed = parseBedtimeInput(bedtimeTimeInput.value || "");
    if (parsed.ok) bedtimeTimeInput.value = parsed.formattedTime;
  });

  bedtimeTimeInput.addEventListener("keydown", async (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const parsed = parseBedtimeInput(bedtimeTimeInput.value || "");
    if (!parsed.ok) {
      bedtimeInputTouchedSinceSync = true;
      setBedtimeInputError(parsed.message);
      updateBedtimeSetButtonState();
      return;
    }
    if (bedtimeSetBtn?.disabled) return;
    await setBedtimeReminder();
  });
}

function preventClearDataLockKeyboardInteraction(event) {
  if (!clearDataLockActive) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}

function setClearDataLock(active) {
  if (!clearDataLock || Boolean(active) === clearDataLockActive) return;

  if (active) {
    clearDataLockPreviousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    clearDataLock.hidden = false;
    clearDataLock.setAttribute("aria-hidden", "false");
    clearDataLockActive = true;
    clearDataLockInertState = [];
    Array.from(document.body.children).forEach((element) => {
      if (element === clearDataLock) return;
      clearDataLockInertState.push({ element, inert: element.inert });
      element.inert = true;
    });
    document.documentElement.classList.add("clear-data-locked");
    document.body.classList.add("clear-data-locked");
    document.addEventListener("keydown", preventClearDataLockKeyboardInteraction, true);
    clearDataLock.focus({ preventScroll: true });
    return;
  }

  clearDataLockActive = false;
  document.removeEventListener("keydown", preventClearDataLockKeyboardInteraction, true);
  clearDataLockInertState.forEach(({ element, inert }) => {
    if (element.isConnected) element.inert = inert;
  });
  clearDataLockInertState = [];
  document.documentElement.classList.remove("clear-data-locked");
  document.body.classList.remove("clear-data-locked");
  clearDataLock.hidden = true;
  clearDataLock.setAttribute("aria-hidden", "true");
  const previousFocus = clearDataLockPreviousFocus;
  clearDataLockPreviousFocus = null;
  if (previousFocus?.isConnected
    && !previousFocus.closest("[inert]")
    && previousFocus.getClientRects().length) {
    previousFocus.focus({ preventScroll: true });
  }
}

async function clearAllAccountData() {
  const user = auth.currentUser;
  if (!user) {
    await appAlert("Please sign in first.");
    return;
  }
  if (clearAllDataInProgress) {
    showToast("Data clearing is already in progress.");
    return;
  }

  clearAllDataInProgress = true;
  try {
    const warningOne = await appConfirm("", {
      title: "Review before clearing",
      eyebrow: "SECURE DATA CLEAR · STEP 1 OF 3",
      confirmText: "Continue",
      cancelText: "Keep my data",
      variant: "destructive",
      sections: [
        {
          label: "This action cannot be undone.",
          text: "Review what will be removed before continuing. We recommend exporting a copy from Account → General first."
        },
        {
          label: "Will be deleted",
          text: "Your logs, routines, reminders, AI chats and saved AI memory, Spotify playlist, challenges, insights, streaks, friends, and friend requests."
        },
        {
          label: "Will be kept",
          text: "Your account stays signed in. Daily usage limits are not reset."
        }
      ]
    });
    if (!warningOne) return;

    const warningTwo = await appConfirm("", {
      title: "Permanently clear your data?",
      eyebrow: "CONFIRMATION · STEP 2 OF 3",
      confirmText: "Clear all data",
      cancelText: "Cancel",
      variant: "destructive",
      sections: [
        {
          label: "One more confirmation.",
          text: "Your app data, saved Spotify playlist, and social links will be permanently deleted and cannot be restored."
        },
        {
          label: "Your account remains active.",
          text: "You will stay signed in, and your daily usage limits will be preserved."
        }
      ]
    });
    if (!warningTwo) return;

    const typedConfirmation = await appPrompt(
      "Type \"delete\" exactly in lowercase to permanently clear your data.",
      "",
      {
        title: "Type \"delete\" to confirm",
        eyebrow: "FINAL CONFIRMATION · STEP 3 OF 3",
        confirmText: "Delete all data",
        cancelText: "Cancel",
        variant: "destructive"
      }
    );
    if (typedConfirmation !== "delete") {
      if (typedConfirmation !== null) {
        await appAlert("Confirmation did not match. Your data was not cleared.");
      }
      return;
    }
    if (aiChatSubmitting || aiChatClearInProgress) {
      showToast("Wait for the AI conversation to finish before clearing all data.");
      return;
    }
    aiChatClearInProgress = true;

    if (clearDataBtn) clearDataBtn.disabled = true;
    setClearDataLock(true);
    const previousChallengeText = String(currentChallengeText || "");
    await syncServerClock(user.uid);
    clearAllReminderTimers();

    const aiUsageRef = doc(db, "users", user.uid, "settings", "aiUsage");
    const dailyUsageRef = doc(db, "users", user.uid, "settings", "dailyUsage");
    let preservedAiUsage = null;
    let preservedDailyUsage = null;
    try {
      const aiUsageRes = await fsGetDoc(aiUsageRef, 'aiUsage');
      preservedAiUsage = aiUsageRes.exists ? aiUsageRes.data : null;
    } catch (err) {
      structuredLog('warn', 'clearAll.aiUsage.read', err?.message || String(err), { uid: user?.uid });
      preservedAiUsage = null;
    }
    try {
      const dailyUsageRes = await fsGetDoc(dailyUsageRef, 'dailyUsage');
      preservedDailyUsage = dailyUsageRes.exists ? dailyUsageRes.data : null;
    } catch (err) {
      structuredLog('warn', 'clearAll.dailyUsage.read', err?.message || String(err), { uid: user?.uid });
      preservedDailyUsage = null;
    }

    const todayKey = getTodayKey();
    let remindersTodayCount = 0;
    try {
      const remindersSnap = await fsGetDocs(collection(db, "users", user.uid, "reminders"));
      remindersTodayCount = countTodayRemindersFromDocs((remindersSnap?.docs||[]));
    } catch (err) {
      structuredLog('warn', 'clearAll.reminders.read', err?.message || String(err), { uid: user?.uid });
      remindersTodayCount = 0;
    }
    const moodTodayCount = countMoodEntriesForDate(todayKey);
    const taskTodayCount = taskEntries.reduce((total, entry) => (dateToKey(entry.time) === todayKey ? total + 1 : total), 0);
    const sleepTodayCount = countTodayFromDates(sleepDates);
    const waterTodayCount = countTodayFromDates(waterDates);
    const gratitudeTodayCount = gratitudeEntries.reduce((total, entry) => (dateToKey(entry.time) === todayKey ? total + 1 : total), 0);

    let friendIds = [];
    const relationshipFriendIds = new Set();
    const friendEmailByUid = new Map();
    let sentRequestTargetIds = [];
    let incomingRequestSourceIds = [];
    let queueRequestDocIds = [];
    const friendTombstoneQueueDocIds = new Set();
    const userEmail = String(user.email || "").trim().toLowerCase();
    try {
      const friendsSnap = await fsGetDocs(collection(db, "users", user.uid, "friends"), 'friend');
      friendsSnap.docs.forEach((docSnap) => {
        const data = docSnap.data() || {};
        const friendUid = String(data.friendUid || docSnap.id || "").trim();
        const friendEmail = String(data.friendEmail || "").trim().toLowerCase();
        if (!friendUid) return;
        relationshipFriendIds.add(friendUid);
        if (friendEmail) friendEmailByUid.set(friendUid, friendEmail);
      });
      friendIds = [...relationshipFriendIds];
    } catch (_) {
      friendIds = [];
    }

    try {
      const sentSnap = await fsGetDocs(collection(db, "users", user.uid, "friendRequestsSent"));
      sentRequestTargetIds = (sentSnap?.docs || [])
        .map((docSnap) => {
          const data = docSnap.data() || {};
          const toUid = String(data.toUid || docSnap.id || "").trim();
          const toEmail = String(data.toEmail || "").trim().toLowerCase();
          if (toUid) relationshipFriendIds.add(toUid);
          if (toUid && toEmail) friendEmailByUid.set(toUid, toEmail);
          return toUid;
        })
        .filter(Boolean);
    } catch (err) {
      structuredLog('warn', 'friends.sent.load', err?.message || String(err), { uid: user?.uid });
      sentRequestTargetIds = [];
    }

    try {
      const incomingSnap = await fsGetDocs(collection(db, "users", user.uid, "friendRequests"));
      incomingRequestSourceIds = (incomingSnap?.docs || [])
        .map((docSnap) => {
          const data = docSnap.data() || {};
          const fromUid = String(data.fromUid || docSnap.id || "").trim();
          const fromEmail = String(data.fromEmail || "").trim().toLowerCase();
          if (fromUid) relationshipFriendIds.add(fromUid);
          if (fromUid && fromEmail) friendEmailByUid.set(fromUid, fromEmail);
          return fromUid;
        })
        .filter(Boolean);
    } catch (err) {
      structuredLog('warn', 'friends.incoming.load', err?.message || String(err), { uid: user?.uid });
      incomingRequestSourceIds = [];
    }

    try {
      const queueQueries = [
        safeGetDocs(query(collection(db, "friendRequestsQueue"), where("fromUid", "==", user.uid))).catch(() => ({ docs: [] })),
        safeGetDocs(query(collection(db, "friendRequestsQueue"), where("toUid", "==", user.uid))).catch(() => ({ docs: [] }))
      ];
      if (userEmail) {
        queueQueries.push(
          safeGetDocs(query(collection(db, "friendRequestsQueue"), where("toEmail", "==", userEmail))).catch(() => ({ docs: [] }))
        );
      }
      const queueSnapshots = await Promise.all(queueQueries);
      queueSnapshots.forEach((snap) => {
        (snap?.docs || []).forEach((docSnap) => {
          const data = docSnap.data() || {};
          const fromUid = String(data.fromUid || "").trim();
          const toUid = String(data.toUid || "").trim();
          const fromEmail = String(data.fromEmail || "").trim().toLowerCase();
          const toEmail = String(data.toEmail || "").trim().toLowerCase();
          const friendUid = fromUid === user.uid ? toUid : fromUid;
          const friendEmail = fromUid === user.uid ? toEmail : fromEmail;
          if (friendUid) relationshipFriendIds.add(friendUid);
          if (friendUid && friendEmail) friendEmailByUid.set(friendUid, friendEmail);
        });
      });
      queueRequestDocIds = [...new Set([
        ...queueSnapshots.flatMap((snap) => snap.docs.map((docSnap) => String(docSnap.id || "")))
      ].filter(Boolean))];
    } catch (_) {
      queueRequestDocIds = [];
    }
    friendIds = [...relationshipFriendIds].filter((friendUid) => friendUid && friendUid !== user.uid);

    if (friendIds.length) {
      const friendshipClearResults = await Promise.allSettled(friendIds.map((friendUid) => {
        return markFriendshipUnfriendedForAccountClear(user, friendUid, {
          friendEmail: friendEmailByUid.get(friendUid) || ""
        });
      }));
      const failedFriendshipClear = friendshipClearResults.find((result) => result.status === "rejected");
      if (failedFriendshipClear) throw failedFriendshipClear.reason;
      friendshipClearResults.forEach((result) => {
        result.value.forEach((queueDocId) => friendTombstoneQueueDocIds.add(queueDocId));
      });
    }

    const targetCollections = [
      "moods",
      "tasks",
      "waterIntake",
      "sleepLogs",
      "musicSessions",
      "gratitudeLogs",
      "aiChats",
      "reminders",
      "challengeHistory",
      "rescueEvents",
      "friends",
      "friendRequests",
      "friendRequestsSent",
      "friendRequestDecisions"
    ];

    await Promise.all(targetCollections.map((name) => clearUserCollection(user.uid, name)));
    await fsDeleteDoc(doc(db, "users", user.uid, "settings", "sleep")).catch((err) => structuredLog('warn', 'fs.delete.silent', err?.message || String(err), { path: `users/${user?.uid}/settings/sleep` }));
    await fsDeleteDoc(doc(db, "users", user.uid, "settings", "water")).catch((err) => structuredLog('warn', 'fs.delete.silent', err?.message || String(err), { path: `users/${user?.uid}/settings/water` }));
    await fsDeleteDoc(doc(db, "users", user.uid, "settings", "dailyChallenge")).catch((err) => structuredLog('warn', 'fs.delete.silent', err?.message || String(err), { path: `users/${user?.uid}/settings/dailyChallenge` }));
    await fsDeleteDoc(doc(db, "users", user.uid, "settings", "wellnessTaskCache")).catch((err) => structuredLog('warn', 'fs.delete.silent', err?.message || String(err), { path: `users/${user?.uid}/settings/wellnessTaskCache` }));
    await fsDeleteDoc(doc(db, "users", user.uid, "settings", "weeklyTargets")).catch((err) => structuredLog('warn', 'fs.delete.silent', err?.message || String(err), { path: `users/${user?.uid}/settings/weeklyTargets` }));
    await fsDeleteDoc(doc(db, "users", user.uid, "settings", "habitQuest")).catch((err) => structuredLog('warn', 'fs.delete.silent', err?.message || String(err), { path: `users/${user?.uid}/settings/habitQuest` }));
    await fsDeleteDoc(doc(db, "users", user.uid, "settings", "startupPack")).catch((err) => structuredLog('warn', 'fs.delete.silent', err?.message || String(err), { path: `users/${user?.uid}/settings/startupPack` }));
    await fsDeleteDoc(doc(db, "users", user.uid, "settings", "dailyRoutine")).catch((err) => structuredLog('warn', 'fs.delete.silent', err?.message || String(err), { path: `users/${user?.uid}/settings/dailyRoutine` }));
    await fsDeleteDoc(doc(db, "users", user.uid, "settings", "minimumDayPlan")).catch((err) => structuredLog('warn', 'fs.delete.silent', err?.message || String(err), { path: `users/${user?.uid}/settings/minimumDayPlan` }));
    await fsDeleteDoc(doc(db, "users", user.uid, "settings", "reminderQuietHours")).catch((err) => structuredLog('warn', 'fs.delete.silent', err?.message || String(err), { path: `users/${user?.uid}/settings/reminderQuietHours` }));
    clearReminderQuietHoursDraft(user.uid);
    await fsDeleteDoc(doc(db, "users", user.uid, "settings", "aiMemory"));
    await fsDeleteDoc(doc(db, "users", user.uid, "settings", "spotifyPlaylist"));
    await fsDeleteDoc(doc(db, "users", user.uid, "settings", "startupUsage")).catch((err) => structuredLog('warn', 'fs.delete.silent', err?.message || String(err), { path: `users/${user?.uid}/settings/startupUsage` }));
    await fsDeleteDoc(doc(db, "users", user.uid, "insights", "barGraphs")).catch((err) => structuredLog('warn', 'fs.delete.silent', err?.message || String(err), { path: `users/${user?.uid}/insights/barGraphs` }));
    await fsDeleteDoc(doc(db, "users", user.uid, "social", "profile")).catch((err) => structuredLog('warn', 'fs.delete.silent', err?.message || String(err), { path: `users/${user?.uid}/social/profile` }));
    persistedBarGraphs = null;
    persistedBehaviorPatterns = null;

    if (friendIds.length) {
      await Promise.all(friendIds.map((friendUid) => {
        return fsDeleteDoc(doc(db, "users", friendUid, "friends", user.uid), { silent: true }).catch((err) => structuredLog('warn', 'clearAll.delete.friend', err?.message || String(err)));
      }));
    }

    if (sentRequestTargetIds.length) {
      await Promise.all(sentRequestTargetIds.map((targetUid) => {
        return fsDeleteDoc(doc(db, "users", targetUid, "friendRequests", user.uid), { silent: true }).catch((err) => structuredLog('warn', 'clearAll.delete.sent', err?.message || String(err)));
      }));
    }

    if (incomingRequestSourceIds.length) {
      await Promise.all(incomingRequestSourceIds.map((sourceUid) => {
        return fsDeleteDoc(doc(db, "users", sourceUid, "friendRequestsSent", user.uid), { silent: true }).catch((err) => structuredLog('warn', 'clearAll.delete.incoming', err?.message || String(err)));
      }));
    }

    if (queueRequestDocIds.length) {
      await Promise.all(queueRequestDocIds.map((requestId) => {
        if (friendTombstoneQueueDocIds.has(requestId)) return Promise.resolve();
        return fsDeleteDoc(doc(db, "friendRequestsQueue", requestId), { silent: true }).catch((err) => structuredLog('warn', 'clearAll.delete.queue', err?.message || String(err)));
      }));
    }

    if (preservedAiUsage && Number.isFinite(Number(preservedAiUsage.count))) {
      await safeSetDoc(aiUsageRef, {
        dateKeyLocal: preservedAiUsage.dateKeyLocal || preservedAiUsage.dateKeyGMT || getTodayKeyGMT(),
        dateKeyGMT: preservedAiUsage.dateKeyGMT || preservedAiUsage.dateKeyLocal || getTodayKeyGMT(),
        count: Number(preservedAiUsage.count) || 0,
        updatedAt: Date.now()
      }, 'aiUsage', { merge: true });
    }
    const preservedDateKey = preservedDailyUsage?.dateKey || "";
    const preservedMoodCount = preservedDateKey === todayKey ? (Number(preservedDailyUsage?.moodCount) || 0) : 0;
    const preservedTaskCount = preservedDateKey === todayKey ? (Number(preservedDailyUsage?.taskCount) || 0) : 0;
    const preservedSleepCount = preservedDateKey === todayKey ? (Number(preservedDailyUsage?.sleepCount) || 0) : 0;
    const preservedWaterCount = preservedDateKey === todayKey ? (Number(preservedDailyUsage?.waterCount) || 0) : 0;
    const preservedReminderCount = preservedDateKey === todayKey ? (Number(preservedDailyUsage?.reminderCount) || 0) : 0;
    const preservedGratitudeCount = preservedDateKey === todayKey ? (Number(preservedDailyUsage?.gratitudeCount) || 0) : 0;

    await safeSetDoc(dailyUsageRef, {
      dateKey: todayKey,
      moodCount: Math.max(preservedMoodCount, moodTodayCount),
      taskCount: Math.max(preservedTaskCount, taskTodayCount),
      sleepCount: Math.max(preservedSleepCount, sleepTodayCount),
      waterCount: Math.max(preservedWaterCount, waterTodayCount),
      reminderCount: Math.max(preservedReminderCount, remindersTodayCount),
      gratitudeCount: Math.max(preservedGratitudeCount, gratitudeTodayCount),
      updatedAt: Date.now()
    }, 'dailyUsage', { merge: true });

    moodLogs.innerHTML = "";
    chat.innerHTML = "";
    resetAiUserProfile();
    resetAiConversationContext();
    taskList.innerHTML = "";
    reminders.innerHTML = "";
    moodLoadSequence += 1;
    gratitudeLoadSequence += 1;
    gratitudeLogs.innerHTML = "";
    if (friendRequestsList) friendRequestsList.innerHTML = "";
    if (sentRequestsList) sentRequestsList.innerHTML = "";
    if (currentFriendsList) currentFriendsList.innerHTML = "";
    if (friendsInsightsList) friendsInsightsList.innerHTML = "";
    friendInsightProfiles = [];
    renderFriendMetricCardInsights();
    waterProgress.innerText = "";
    sleepResult.innerText = "";
    bedtimeSettings = { timeText: "", enabled: false };
    bedtimeReminderLastTriggeredKey = "";
    bedtimeInputTouchedSinceSync = false;
    bedtimeAllowUnchangedResubmit = false;
    if (bedtimeReminderTimeoutId) {
      clearTimeout(bedtimeReminderTimeoutId);
      bedtimeReminderTimeoutId = null;
    }
    if (bedtimeTimeInput) bedtimeTimeInput.value = "";
    if (bedtimeInputError) {
      bedtimeInputError.innerText = "";
      bedtimeInputError.classList.remove("show");
    }
    spotifyPlaylistLoadSequence += 1;
    setSpotifyPlaylistId(DEFAULT_SPOTIFY_PLAYLIST_ID);
    setSpotifyPlaylistLoadMessage("");
    closeSpotifyPlaylistModal(null, true);
    if (bedtimeReminderModal) bedtimeReminderModal.style.display = "none";
    challengeResultElement.innerText = "";
    waterGoalInput.value = "";
    waterInput.value = "";
    sleepInput.value = "";
    task.value = "";
    reminderText.value = "";
    reminderMinutes.value = "";
    gratitudeInput.value = "";

    moodHistory.length = 0;
    moodEntryIds.length = 0;
    waterHistory.length = 0;
    sleepHistory.length = 0;
    moodDates.length = 0;
    waterDates.length = 0;
    sleepDates.length = 0;
    taskEntries.length = 0;
    resetLocalWellnessTaskCompletionCache(getTodayKey());
    gratitudeEntries.length = 0;
    challengeDates.length = 0;
    aiRecentPrompts.length = 0;
    aiRecentResponseSignatures.length = 0;
    aiVariantHistory.clear();
    habitQuests.length = 0;
    burnoutRecoveryPlan.length = 0;
    wellnessActionBoost = 0;
    crashRiskActionRelief = 0;
    dailyChallengeCompleted = false;
    currentChallengeText = "";
    currentChallengeDateKey = "";
    questDateKey = "";
    questXp = 0;
    questRecoveryBonusDateKey = "";
    questRecoveryBonusClaimed = false;
    questRecoveryBonusAwardInFlight = false;
    burnoutRadarWarningActive = false;
    burnoutRadarDataReady = false;
    burnoutRadarCalculatedDateKey = "";
    questShieldAvailable = false;
    questShieldLastUsedDateKey = "";
    waterGoal = 0;

    await Promise.all([
      assignFreshDailyChallenge(user.uid, previousChallengeText),
      loadDailyUsage(user.uid),
      loadMoods(user.uid),
      loadAiUsage(user.uid),
      loadAiChats(user.uid),
      loadTasks(user.uid),
      loadReminders(user.uid),
      loadWaterData(user.uid),
      loadSpotifyPlaylist(user.uid),
      loadSleepData(user.uid),
      loadBedtimeSettings(user.uid),
      loadGratitude(user.uid),
      loadWeeklyTargets(user.uid),
      loadRescueEvents(user.uid),
      loadHabitQuest(user.uid),
      loadDailyRoutine(user.uid),
      loadMinimumDayPlan(user.uid)
    ]);

    resetAiUserProfile();
    resetAiConversationContext();
    renderStartupBehaviorMemory();
    burnoutRadarDataReady = true;
    updateBurnoutRadarUI();
    updateClearDataButtonState();
    updateCrashPreventionUI();

    setClearDataLock(false);
    closeAccountPanel();
    await appAlert("✅ All account data cleared. You are still signed in.");
  } catch (err) {
    setClearDataLock(false);
    notifyFirestoreError(err);
  } finally {
    setClearDataLock(false);
    aiChatClearInProgress = false;
    clearAllDataInProgress = false;
    updateClearDataButtonState();
  }
}

const SPLASH_MIN_VISIBLE_MS = 2000;
const splashBootStartedAtMs = Date.now();

function getRemainingSplashDelayMs() {
  return Math.max(0, SPLASH_MIN_VISIBLE_MS - (Date.now() - splashBootStartedAtMs));
}

try {
  onAuthStateChanged(auth, (user) => {
    authStateChangeSequence += 1;
    const currentAuthSequence = authStateChangeSequence;
    if (authStateDelayTimer) {
      clearTimeout(authStateDelayTimer);
      authStateDelayTimer = null;
    }
    const splashDelayMs = getRemainingSplashDelayMs();
    authStateDelayTimer = setTimeout(async () => {
      authStateDelayTimer = null;
      if (currentAuthSequence !== authStateChangeSequence) return;
      if (user) {
        if (signupFlowInProgress) {
          hideDashboardLoadingShell();
          hideSplash();
          return;
        }
        if (!user.emailVerified && !isGoogleProviderUser(user)) {
          await user.reload().catch((err) => structuredLog('warn', 'auth.reload.1', err?.message || String(err)));
          const suppressUnverifiedPrompt = Date.now() < Number(suppressUnverifiedSigninPromptUntilMs || 0);
          if (suppressUnverifiedPrompt) {
            hideDashboardLoadingShell();
            hideSplash();
            return;
          }
          if (!user.emailVerified && !isGoogleProviderUser(user)) {
            openEmailVerificationGate(user);
            hideSplash();
            return;
          }
        }

        if (lastAuthenticatedUserId && lastAuthenticatedUserId !== user.uid) {
          setSpotifyPlaylistId(DEFAULT_SPOTIFY_PLAYLIST_ID);
          setSpotifyPlaylistLoadMessage("");
        }
        if (signInModal) signInModal.style.display = "none";
        showDashboardLoadingShell();
        if (user.emailVerified && !isGoogleProviderUser(user) && readPendingEmailSignup(user.email)) {
          try {
            await finalizePendingEmailSignupProfile(user);
          } catch (err) {
            structuredLog("error", "auth.pending_signup.finalize", err?.message || String(err), { userId: user.uid });
            const profileError = document.getElementById("signInError");
            if (profileError) {
              profileError.style.display = "block";
              profileError.style.color = "#ff6b6b";
              profileError.innerText = err?.message || "Your verified profile could not be activated.";
            }
            await signOut(auth);
            hideDashboardLoadingShell();
            hideSplash();
            return;
          }
        }

        const googleIdentityReady = await ensureGoogleIdentitySetupIfNeeded(user);
        if (!googleIdentityReady) {
          hideDashboardLoadingShell();
          hideSplash();
          return;
        }
        if (currentAuthSequence !== authStateChangeSequence) return;

        try {
          await initializeAuthenticatedSession(user);
        } catch (err) {
          structuredLog('error', 'auth.session_init', err?.message || String(err), { userId: user.uid });
          recoverAuthenticatedShell(user);
        }
        hideSplash();
      } else {
        if (emailVerificationGate) emailVerificationGate.style.display = "none";
        if (emailVerificationResultModal) emailVerificationResultModal.style.display = "none";
        emailVerificationGateUserId = "";
        verificationEmailSentForGate = false;
        hideDashboardLoadingShell();
        hideSplash();
        authenticatedSessionInitializationUserId = "";
        authenticatedSessionInitializationPromise = null;
        if (lastAuthenticatedUserId) {
          lastAuthenticatedUserId = "";
          authenticatedShellReadyAtMs = 0;
        }
        if (tosPendingUserId) {
          // Keep the terms gate visible without starting dashboard loading.
          if (signInModal) signInModal.style.display = "none";
          if (dashboard) dashboard.style.display = "none";
          return;
        }
        // Only close TOS modal if it's not in a pending acceptance state
        closeTosModal(true);
        resolveTosPendingWaiters(false);
        showTosError("");
        stopDailyChallengeWatcher();
        stopFriendInsightsWatcher();
        clearDailyChallengeResetSchedule();
        clearDailyQuestResetSchedule();
        clearDailySystemResetSchedule();
        clearMinimumDayPlanResetSchedule();
        clearWeeklyGraphResetSchedule();
        stopWeeklyGraphResetCountdown();
        stopStartupResetCountdown();
        startExportCooldown(0);
        startDisplayNameEditCooldown(0);
        startVerificationCooldown(0);
        startAccountPasswordResetCooldown(0);
        clearWaterGoalResetSchedule();
        clearSleepDailyResetSchedule();
        clearMoodDailyResetSchedule();
        clearBedtimeReminderSchedule();
        closeBedtimeReminderModal(null, true);
        stopFirestoreConnectivityMonitor();
        spotifyPlaylistLoadSequence += 1;
        setSpotifyPlaylistId(DEFAULT_SPOTIFY_PLAYLIST_ID);
        setSpotifyPlaylistLoadMessage("");
        closeSpotifyPlaylistModal(null, true);
        bedtimeSettings = { timeText: "", enabled: false };
        bedtimeReminderLastTriggeredKey = "";
        bedtimeInputTouchedSinceSync = false;
        bedtimeAllowUnchangedResubmit = false;
        wellnessActionBoost = 0;
        crashRiskActionRelief = 0;
        if (pendingFriendProfileSyncTimer) {
          clearTimeout(pendingFriendProfileSyncTimer);
          pendingFriendProfileSyncTimer = null;
        }
        pendingFriendProfileSnapshot = null;
        closeAccountPanel();
        closeAddFriendModal(null, true);
        closeGoogleIdentitySetupModal();
        googleIdentitySetupFinalizingUserId = "";
        friendRequestLoginAlertShown = false;
        pendingFriendRequestLoginAlertUserId = "";
        clearPendingRequestLoginAlertFlag();
        updateAccountPanel(null);
        signInModal.style.display = "flex";
        setPageTitle("signin");
        dashboard.style.display = "none";
        dashboard.classList.add("preload-shell");
        accountBtn.style.display = "none";
        moodLogs.innerHTML = "";
        chat.innerHTML = "";
        moodLoadSequence += 1;
        setAiClearButtonState(false);
        taskList.innerHTML = "";
        reminders.innerHTML = "";
        gratitudeLoadSequence += 1;
        gratitudeLogs.innerHTML = "";
        clearAllReminderTimers();
        waterProgress.innerText = "";
        sleepResult.innerText = "";
        if (bedtimeTimeInput) bedtimeTimeInput.value = "";
        setBedtimeInputError("");
        setWellnessScorePendingDisplay();
        if (crashRiskValue) crashRiskValue.innerText = "0/100";
        if (crashRiskFill) crashRiskFill.style.width = "0%";
        if (crashRiskLevel) crashRiskLevel.innerText = "Steady";
        if (crashRiskReason) crashRiskReason.innerText = "Your check-in summary will appear after you log something.";
        activeCrashRescue = null;
        renderCrashRescuePlan();
        rescueEvents.length = 0;
        habitQuests.length = 0;
        burnoutRecoveryPlan.length = 0;
        questDateKey = "";
        questXp = 0;
        questRecoveryBonusDateKey = "";
        questRecoveryBonusClaimed = false;
        questRecoveryBonusAwardInFlight = false;
        burnoutRadarWarningActive = false;
        burnoutRadarDataReady = false;
        burnoutRadarCalculatedDateKey = "";
        questShieldAvailable = false;
        questStreakCount = 0;
        questLastStreakDateKey = "";
        questWeekStartKey = "";
        weeklyQuestUsedIds = [];
        questCompletedDateKeys = [];
        weeklyTargets = { waterGoal: 0, sleepTarget: 8, taskTarget: 5 };
        dailyRoutineState = getDefaultDailyRoutineState();
        renderDailyRoutine();
        renderStartupBehaviorMemory();
        if (weeklyRange) weeklyRange.innerText = "A gentle look at the past 7 days";
        if (weeklyTargetsDisplay) weeklyTargetsDisplay.innerText = "Your intentions: Water -, Sleep -, Tasks -";
        if (weeklyImproved) weeklyImproved.innerHTML = "";
        if (weeklyDropped) weeklyDropped.innerHTML = "";
        if (weeklyActions) weeklyActions.innerHTML = "";
        if (weeklyPatternInsights) weeklyPatternInsights.innerHTML = "";
        if (weeklyGoalScorecard) weeklyGoalScorecard.innerHTML = "";
        if (progressMilestones) progressMilestones.innerHTML = "";
        if (questXpEl) questXpEl.innerText = "Progress 0/100";
        updateQuestRecoveryBonusUI();
        if (questStreakEl) questStreakEl.innerText = "Your pace is welcome";
        if (questProgressFill) questProgressFill.style.width = "0%";
        if (questShieldEl) questShieldEl.innerText = "Streaks are optional. You can pause anytime.";
        if (questListEl) questListEl.innerHTML = "";
        closeWelcomeGuide();
        welcomeGuideStepIndex = 0;
        welcomeGuideUserId = "";
        welcomeGuideCheckedThisSession = false;
        if (burnoutRiskEl) burnoutRiskEl.innerText = "Waiting for check-ins";
        if (burnoutWindowEl) burnoutWindowEl.innerText = "Your reflection will appear here";
        if (burnoutReasonEl) burnoutReasonEl.innerText = "Your recent check-ins will shape a gentle reflection here.";
        if (burnoutScheduleEl) burnoutScheduleEl.innerHTML = "";
        challengeResultElement.innerText = "";
        moodHistory.length = 0;
        moodEntryIds.length = 0;
        waterHistory.length = 0;
        sleepHistory.length = 0;
        musicSessionDates.length = 0;
        moodDates.length = 0;
        waterDates.length = 0;
        sleepDates.length = 0;
        musicSessionDayKeys.clear();
        taskEntries.length = 0;
        gratitudeEntries.length = 0;
        challengeDates.length = 0;
        if (friendRequestsList) friendRequestsList.innerHTML = "";
        if (sentRequestsList) sentRequestsList.innerHTML = "";
        if (currentFriendsList) currentFriendsList.innerHTML = "";
        if (friendsInsightsList) friendsInsightsList.innerHTML = "";
        if (accountBtn) accountBtn.classList.remove("has-pending-request");
        seenFriendRequestKeys = new Set();
        acknowledgeFriendRequestsOnNextRender = false;
        seenFriendRequestKeysLoadedForUid = "";
        seenFriendRequestKeysLoadingForUid = "";
        seenFriendRequestKeysLoadPromise = null;
        friendInsightProfiles = [];
        renderFriendMetricCardInsights();
        dailyChallengeCompleted = false;
        currentChallengeDateKey = "";
        persistedBarGraphs = null;
        persistedBehaviorPatterns = null;
        waterGoal = 0;
        aiUsageDateKeyGMT = "";
        aiUsageCount = 0;
        aiUsageStateLoaded = false;
        aiAbuseStrikeCount = 0;
        aiAbuseCooldownUntilMs = 0;
        aiAbuseCooldownTemplate = "";
        stopAiAbuseCooldownTicker();
        dailyUsageDateKey = "";
        moodDailyUsageCount = 0;
        taskDailyUsageCount = 0;
        sleepDailyUsageCount = 0;
        waterDailyUsageCount = 0;
        reminderDailyUsageCount = 0;
        gratitudeDailyUsageCount = 0;
        dailyUsageLoaded = false;
        waterGoalInput.value = "";
        resetAllLimitUIs();
        updateClearDataButtonState();
      }
    }, splashDelayMs);
  });
} catch (_) {
  const splashDelayMs = getRemainingSplashDelayMs();
  setTimeout(() => {
    hideSplash();
    signInModal.style.display = "flex";
    setPageTitle("signin");
    dashboard.style.display = "none";
    dashboard.classList.add("preload-shell");
    accountBtn.style.display = "none";
    setAiClearButtonState(false);
    startExportCooldown(0);
    startDisplayNameEditCooldown(0);
    closeAccountPanel();
    updateAccountPanel(null);
  }, splashDelayMs);
}

setTimeout(hideSplash, 2000);
initializeUniversalBackHandling();

// ---------- SIGN-IN / SIGN-UP ----------
let authMode="signin";
let authModalErrorKind = "";
let signupFlowInProgress = false;
let suppressUnverifiedSigninPromptUntilMs = 0;
let usernameLiveCheckTimer = null;
let usernameLiveCheckSequence = 0;
let googleIdentitySetupInProgress = false;
let googleIdentitySetupUserId = "";
let googleIdentityPasswordOnlyMode = false;
let googleIdentityRequirePassword = false;
let googleIdentitySetupFinalizingUserId = "";
const GOOGLE_IDENTITY_STRICT_ENFORCED = false;
const GOOGLE_IDENTITY_LOCAL_COMPLETION_PREFIX = "lumevine_google_identity_complete_";
const PENDING_EMAIL_SIGNUP_PREFIX = "lumevine_pending_email_signup_";
let googleIdentityUsernameLiveCheckTimer = null;
let googleIdentityUsernameLiveCheckSequence = 0;

function getPendingEmailSignupStorageKey(email) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  return normalizedEmail ? `${PENDING_EMAIL_SIGNUP_PREFIX}${normalizedEmail}` : "";
}

function savePendingEmailSignup(email, data) {
  const key = getPendingEmailSignupStorageKey(email);
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify({
      username: String(data?.username || "").trim(),
      displayName: String(data?.displayName || "").trim(),
      createdAtMs: Date.now()
    }));
  } catch (err) {
    structuredLog("warn", "auth.pending_signup.write", err?.message || String(err));
  }
}

function readPendingEmailSignup(email) {
  const key = getPendingEmailSignupStorageKey(email);
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (err) {
    structuredLog("warn", "auth.pending_signup.read", err?.message || String(err));
    return null;
  }
}

function clearPendingEmailSignup(email) {
  const key = getPendingEmailSignupStorageKey(email);
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch (err) {
    structuredLog("warn", "auth.pending_signup.clear", err?.message || String(err));
  }
}
let authEmailProviderCheckTimer = null;
let authEmailProviderCheckSequence = 0;
let signInBackoffCooldownEmail = "";
let signInBackoffCooldownIntervalId = null;

function showAuthModalError(message, kind = "generic", color = "#ff6b6b") {
  const error = document.getElementById("signInError");
  if (!error) return;
  const nextKind = String(kind || "generic");
  if (nextKind !== "signin_backoff") stopSignInBackoffCountdown();
  authModalErrorKind = nextKind;
  error.style.display = "block";
  error.style.color = color;
  error.innerText = String(message || "Something went wrong.");
}

function hideAuthModalError() {
  const error = document.getElementById("signInError");
  stopSignInBackoffCountdown();
  if (!error) return;
  authModalErrorKind = "";
  error.style.display = "none";
  error.innerText = "";
}

function clearAuthProgressMessage() {
  if (authModalErrorKind === "auth_progress") {
    hideAuthModalError();
  }
}

function clearAuthModalErrorOnInput(fieldName) {
  const field = String(fieldName || "");
  const error = document.getElementById("signInError");
  if (!error || error.style.display === "none") return;

  if (authModalErrorKind === "username_exists") {
    if (field === "username") hideAuthModalError();
    return;
  }

  if (authModalErrorKind === "signin_backoff") {
    if (field === "email") hideAuthModalError();
    return;
  }

  if (authModalErrorKind === "credentials") {
    if (field === "email" || field === "password") hideAuthModalError();
    return;
  }

  hideAuthModalError();
}

function canOverrideAuthUsernameMessage() {
  return !authModalErrorKind
    || authModalErrorKind === "username"
    || authModalErrorKind === "username_exists"
    || authModalErrorKind === "username_check"
    || authModalErrorKind === "username_available";
}

function canOverrideAuthDisplayNameMessage() {
  return !authModalErrorKind
    || authModalErrorKind === "display_name"
    || authModalErrorKind === "display_name_valid";
}

function validateSignupUsername(usernameValue) {
  const raw = String(usernameValue || "").trim();
  const candidate = raw.startsWith("@") ? raw.slice(1).trim() : raw;
  if (!raw) {
    return { ok: false, message: "Username is required for sign up!", normalized: "" };
  }

  if (candidate.length < 1 || candidate.length > 20) {
    return { ok: false, message: "Username must be 1-20 characters.", normalized: "" };
  }

  if (candidate.includes(" ")) {
    return { ok: false, message: "Spaces are not allowed in username.", normalized: "" };
  }

  const allowedPattern = /^[A-Za-z0-9_-]+$/;
  if (!allowedPattern.test(candidate)) {
    return { ok: false, message: "Username can only use letters, numbers, underscores, and dashes.", normalized: "" };
  }

  return { ok: true, message: "", normalized: normalizeUsernameForLookup(candidate) };
}

function validateSignupDisplayName(displayNameValue) {
  const raw = String(displayNameValue || "").trim().replace(/\s+/g, " ");
  if (!raw) {
    return { ok: false, message: "Display name is required for sign up!", normalized: "" };
  }

  if (raw.length < 1 || raw.length > 20) {
    return { ok: false, message: "Display name must be 1-20 characters.", normalized: "" };
  }

  const allowedPattern = /^[A-Za-z0-9 _-]+$/;
  if (!allowedPattern.test(raw)) {
    return { ok: false, message: "Display name can only use letters, numbers, spaces, underscores, and dashes.", normalized: "" };
  }

  if (/[_-]{3,}/.test(raw)) {
    return { ok: false, message: "Display name cannot contain long symbol runs.", normalized: "" };
  }

  const normalizedKey = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
  const reservedNames = new Set(["admin", "administrator", "owner", "support", "system", "lumevine", "mod", "moderator"]);
  if (reservedNames.has(normalizedKey)) {
    return { ok: false, message: "That display name is reserved. Choose another one.", normalized: "" };
  }

  return { ok: true, message: "", normalized: raw };
}

function validateEmailFormat(emailValue) {
  const raw = String(emailValue || "").trim().toLowerCase();
  if (!raw) return { ok: false, message: "Email is required." };
  if (/\s/.test(raw)) return { ok: false, message: "Email cannot contain spaces." };
  if (raw.length < 5 || raw.length > 254) return { ok: false, message: "Email must be between 5 and 254 characters." };
  if (/\.\./.test(raw)) return { ok: false, message: "Email cannot contain consecutive dots." };
  const parts = raw.split("@");
  if (parts.length !== 2) return { ok: false, message: "Email must contain a single @ character." };
  const [local, domain] = parts;
  if (!local || !domain) return { ok: false, message: "Email local and domain parts cannot be empty." };
  if (local.length > 64) return { ok: false, message: "Email local part is too long." };
  if (domain.length > 255) return { ok: false, message: "Email domain is too long." };
  // Basic character checks
  if (!/^[^\s@]+$/.test(local)) return { ok: false, message: "Email local part contains invalid characters." };
  if (!/^[A-Za-z0-9.-]+$/.test(domain)) return { ok: false, message: "Email domain contains invalid characters." };
  if (domain.indexOf('.') === -1) return { ok: false, message: "Email domain must contain a dot (e.g. example.com)." };
  return { ok: true, normalized: raw, message: "" };
}

function isValidUsernameKey(usernameKey) {
  const value = String(usernameKey || "").trim();
  return /^[A-Za-z0-9_-]{1,20}$/.test(value);
}

function normalizeUsernameForDirectoryKey(usernameValue) {
  const raw = String(usernameValue || "").trim();
  if (!raw) return "";
  const withoutAt = raw.startsWith("@") ? raw.slice(1) : raw;
  return withoutAt
    .replace(/\s+/g, "")
    .replace(/\./g, "")
    .replace(/[^A-Za-z0-9_-]/g, "")
    .slice(0, 20);
}

async function getDocWithFreshFallback(ref) {
  try {
    return await getDocFromServer(ref);
  } catch (err) {
    const code = String(err?.code || "").toLowerCase();
    const fallbackAllowed = code.includes("unavailable")
      || code.includes("deadline-exceeded")
      || code.includes("failed-precondition");
    if (!fallbackAllowed) throw err;
    return getDoc(ref);
  }
}

async function getDocsWithFreshFallback(q) {
  try {
    return await getDocsFromServer(q);
  } catch (err) {
    const code = String(err?.code || "").toLowerCase();
    const fallbackAllowed = code.includes("unavailable")
      || code.includes("deadline-exceeded")
      || code.includes("failed-precondition");
    if (!fallbackAllowed) throw err;
    return getDocs(q);
  }
}

async function usernameExistsLiveInFirestore(usernameValue) {
  const usernameKey = normalizeUsernameForDirectoryKey(usernameValue);
  if (!usernameKey || !isValidUsernameKey(usernameKey)) return false;
  const snapshot = await getDocWithFreshFallback(doc(db, "usernameDirectory", usernameKey));
  return snapshot.exists();
}

async function getAvailableUsernameSuggestions(usernameValue, limit = 3) {
  const usernameKey = normalizeUsernameForDirectoryKey(usernameValue);
  if (!usernameKey) return [];

  const candidates = [];
  for (let number = 1; number <= 10; number += 1) {
    for (const suffix of [String(number), `_${number}`, `-${number}`]) {
      const base = usernameKey.slice(0, 20 - suffix.length);
      const candidate = `${base}${suffix}`;
      if (candidate !== usernameKey && !candidates.includes(candidate)) candidates.push(candidate);
    }
  }

  const availability = await Promise.all(candidates.map(async (candidate) => ({
    candidate,
    available: !(await usernameExistsLiveInFirestore(candidate))
  })));
  return availability.filter((entry) => entry.available).slice(0, limit).map((entry) => entry.candidate);
}

function getUsernameTakenMessage(suggestions) {
  const available = Array.isArray(suggestions) ? suggestions : [];
  return available.length
    ? `This username is taken. Available options: ${available.join(", ")}.`
    : "This username is taken. Try adding a number, underscore, or dash.";
}

function scheduleLiveUsernameAvailabilityCheck() {
  if (usernameLiveCheckTimer) {
    clearTimeout(usernameLiveCheckTimer);
    usernameLiveCheckTimer = null;
  }

  const localSeq = ++usernameLiveCheckSequence;
  usernameLiveCheckTimer = setTimeout(async () => {
    if (authMode !== "signup") return;
    const validation = validateSignupUsername(usernameInput?.value || "");
    if (!validation.ok) {
      const hasAnyText = String(usernameInput?.value || "").trim().length > 0;
      if (hasAnyText && canOverrideAuthUsernameMessage()) {
        showAuthModalError(validation.message, "username");
      }
      return;
    }
    const usernameKey = normalizeUsernameForDirectoryKey(usernameInput?.value || "");
    if (!usernameKey) return;

    if (canOverrideAuthUsernameMessage()) {
      showAuthModalError("Checking username...", "username_check", "#9fd0ff");
    }

    try {
      const exists = await usernameExistsLiveInFirestore(usernameKey);
      if (localSeq !== usernameLiveCheckSequence || authMode !== "signup") return;

      if (exists) {
        const suggestions = await getAvailableUsernameSuggestions(usernameKey);
        if (localSeq !== usernameLiveCheckSequence || authMode !== "signup") return;
        if (canOverrideAuthUsernameMessage()) {
          showAuthModalError(getUsernameTakenMessage(suggestions), "username_exists");
        }
      } else if (canOverrideAuthUsernameMessage()) {
        showAuthModalError("Username is available.", "username_available", "#7CFFB2");
      }
    } catch (err) {
      if (localSeq !== usernameLiveCheckSequence || authMode !== "signup") return;
      if (canOverrideAuthUsernameMessage()) {
        showAuthModalError(err?.message || "Could not verify username right now.", "username_check");
      }
    }
  }, 320);
}

if (emailInput) {
  emailInput.addEventListener("input", () => {
    clearAuthModalErrorOnInput("email");
    scheduleAuthEmailProviderCheck();
  });
}
if (passwordInput) {
  passwordInput.addEventListener("input", () => clearAuthModalErrorOnInput("password"));
}
if (usernameInput) {
  usernameInput.addEventListener("input", () => {
    clearAuthModalErrorOnInput("username");
    if (authMode === "signup") {
      scheduleLiveUsernameAvailabilityCheck();
    }
  });
}
if (displayNameInput) {
  displayNameInput.addEventListener("input", () => {
    clearAuthModalErrorOnInput("display_name");
    if (authMode !== "signup") return;
    const raw = String(displayNameInput.value || "").trim();
    if (!raw) return;
    const validation = validateSignupDisplayName(raw);
    if (!validation.ok) {
      showAuthModalError(validation.message, "display_name");
      return;
    }
    if (canOverrideAuthDisplayNameMessage()) {
      showAuthModalError("Display name looks good.", "display_name_valid", "#7CFFB2");
    }
  });
}

function shouldSubmitAuthOnEnter(event) {
  if (!signInModal || signInModal.style.display !== "flex") return false;
  if (event.key !== "Enter") return false;
  if (event.shiftKey || event.ctrlKey || event.metaKey || event.isComposing) return false;
  return true;
}

function bindAuthEnterSubmit(inputEl) {
  if (!inputEl) return;
  inputEl.addEventListener("keydown", (event) => {
    if (!shouldSubmitAuthOnEnter(event)) return;
    event.preventDefault();
    void handleAuth();
  });
}

bindAuthEnterSubmit(emailInput);
bindAuthEnterSubmit(passwordInput);
bindAuthEnterSubmit(usernameInput);
bindAuthEnterSubmit(displayNameInput);

const PAGE_TITLES = {
  dashboard: "Lumevine - Dashboard",
  signup: "Lumevine - Sign Up",
  signin: "Lumevine - Sign In"
};

function setPageTitle(view = "signin") {
  const normalizedView = String(view || "signin").toLowerCase();
  const safeKey = Object.prototype.hasOwnProperty.call(PAGE_TITLES, normalizedView)
    ? normalizedView
    : "signin";
  const titleText = PAGE_TITLES[safeKey];
  document.title = titleText;
  const titleEl = document.getElementById("appPageTitle") || document.querySelector("head > title");
  if (titleEl) titleEl.textContent = titleText;
}

setPageTitle("signin");

function isGoogleProviderUser(user) {
  const providerIds = Array.isArray(user?.providerData)
    ? user.providerData.map((entry) => String(entry?.providerId || "").trim().toLowerCase())
    : [];
  return providerIds.includes("google.com");
}

function hasPasswordProviderLinked(user) {
  const providerIds = Array.isArray(user?.providerData)
    ? user.providerData.map((entry) => String(entry?.providerId || "").trim().toLowerCase())
    : [];
  return providerIds.includes("password");
}

async function isGoogleOnlySignInEmail(email) {
  const safeEmail = String(email || "").trim().toLowerCase();
  if (!safeEmail) return false;
  try {
    const methods = await fetchSignInMethodsForEmail(auth, safeEmail);
    return methods.includes("google.com") && !methods.includes("password");
  } catch (_) {
    return false;
  }
}

function scheduleAuthEmailProviderCheck() {
  if (authEmailProviderCheckTimer) {
    clearTimeout(authEmailProviderCheckTimer);
    authEmailProviderCheckTimer = null;
  }

  const localSeq = ++authEmailProviderCheckSequence;
  authEmailProviderCheckTimer = setTimeout(async () => {
    if (localSeq !== authEmailProviderCheckSequence) return;
    if (authMode !== "signin") return;

    const email = String(emailInput?.value || "").trim().toLowerCase();
    if (!email || !email.includes("@")) return;

    const googleOnly = await isGoogleOnlySignInEmail(email);
    if (localSeq !== authEmailProviderCheckSequence || authMode !== "signin") return;
    if (!googleOnly) return;

    showAuthModalError(
      "This email was signed up with Google. Choose Continue with Google to proceed.",
      "credentials",
      "#ffb37a"
    );
  }, 260);
}

function showGoogleIdentityError(message, color = "#ff6b6b") {
  if (!googleIdentityError) return;
  googleIdentityError.style.display = "block";
  googleIdentityError.style.color = color;
  googleIdentityError.innerText = String(message || "Please review your details and try again.");
}

function hideGoogleIdentityError() {
  if (!googleIdentityError) return;
  googleIdentityError.style.display = "none";
  googleIdentityError.innerText = "";
}

function closeGoogleIdentitySetupModal() {
  if (googleIdentityModal) googleIdentityModal.style.display = "none";
  hideGoogleIdentityError();
  if (googleIdentityUsernameLiveCheckTimer) {
    clearTimeout(googleIdentityUsernameLiveCheckTimer);
    googleIdentityUsernameLiveCheckTimer = null;
  }

  googleIdentityUsernameLiveCheckSequence += 1;
  if (googleIdentityUsernameInput) googleIdentityUsernameInput.value = "";
  if (googleIdentityDisplayNameInput) googleIdentityDisplayNameInput.value = "";
  if (googleIdentityPasswordInput) googleIdentityPasswordInput.value = "";
  setPasswordVisibility(googleIdentityPasswordInput, googleIdentityPasswordVisibilityBtn, false);
  if (googleIdentityUsernameInput) googleIdentityUsernameInput.style.display = "block";
  if (googleIdentityDisplayNameInput) googleIdentityDisplayNameInput.style.display = "block";
  if (googleIdentityPasswordInput) googleIdentityPasswordInput.style.display = "block";
  if (googleIdentityTitle) googleIdentityTitle.innerText = "Set Your Profile";
  if (googleIdentityNote) {
    googleIdentityNote.innerText = "Choose your username and display name.";
  }
  googleIdentityPasswordOnlyMode = false;
  googleIdentityRequirePassword = false;
  googleIdentitySetupInProgress = false;
  googleIdentitySetupUserId = "";
}

function setPasswordVisibility(input, button, visible) {
  if (!input || !button) return;
  const isVisible = !!visible;
  input.type = isVisible ? "text" : "password";
  button.innerHTML = isVisible
    ? '<svg class="password-visibility-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A10.7 10.7 0 0 1 12 5c5.2 0 8.7 4.2 9.8 7a10.7 10.7 0 0 1-3.1 4.5M6.3 6.3C3.9 7.8 2.5 10 2.2 12c.5 1.8 1.8 3.8 4 5.4A10.7 10.7 0 0 0 12 19c1.1 0 2.2-.2 3.2-.5"/></svg>'
    : '<svg class="password-visibility-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.2 12C3.3 8.8 6.8 5 12 5s8.7 3.8 9.8 7c-1.1 3.2-4.6 7-9.8 7S3.3 15.2 2.2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  button.setAttribute("aria-label", isVisible ? "Hide password" : "Show password");
  button.setAttribute("aria-pressed", isVisible ? "true" : "false");
}

function bindPasswordVisibility(input, button) {
  if (!input || !button) return;
  setPasswordVisibility(input, button, false);
  button.addEventListener("click", () => {
    setPasswordVisibility(input, button, input.type === "password");
  });
}

bindPasswordVisibility(passwordInput, passwordVisibilityBtn);
bindPasswordVisibility(googleIdentityPasswordInput, googleIdentityPasswordVisibilityBtn);

function getGoogleIdentityLocalCompletionKey(userId) {
  const safeUserId = String(userId || "").trim();
  return safeUserId ? `${GOOGLE_IDENTITY_LOCAL_COMPLETION_PREFIX}${safeUserId}` : "";
}

function hasLocalGoogleIdentityCompletion(userId) {
  const key = getGoogleIdentityLocalCompletionKey(userId);
  if (!key) return false;
  try {
    return localStorage.getItem(key) === "1";
  } catch (_) {
    return false;
  }
}

function rememberLocalGoogleIdentityCompletion(userId) {
  const key = getGoogleIdentityLocalCompletionKey(userId);
  if (!key) return;
  try {
    localStorage.setItem(key, "1");
  } catch (_) {}
}

function scheduleGoogleIdentityUsernameAvailabilityCheck() {
  if (googleIdentityUsernameLiveCheckTimer) {
    clearTimeout(googleIdentityUsernameLiveCheckTimer);
    googleIdentityUsernameLiveCheckTimer = null;
  }

  const localSeq = ++googleIdentityUsernameLiveCheckSequence;
  googleIdentityUsernameLiveCheckTimer = setTimeout(async () => {
    if (!googleIdentitySetupInProgress || !googleIdentityModal || googleIdentityModal.style.display !== "flex") return;
    const validation = validateSignupUsername(googleIdentityUsernameInput?.value || "");
    const hasAnyText = String(googleIdentityUsernameInput?.value || "").trim().length > 0;
    if (!validation.ok) {
      if (hasAnyText) {
        showGoogleIdentityError(validation.message);
      } else {
        hideGoogleIdentityError();
      }
      return;
    }

    const usernameKey = normalizeUsernameForDirectoryKey(googleIdentityUsernameInput?.value || "");
    if (!usernameKey) return;
    showGoogleIdentityError("Checking username...", "#9fd0ff");

    try {
      const exists = await usernameExistsLiveInFirestore(usernameKey);
      if (localSeq !== googleIdentityUsernameLiveCheckSequence || !googleIdentitySetupInProgress) return;

      if (!exists) {
        showGoogleIdentityError("Username is available.", "#7CFFB2");
        return;
      }

      const activeUid = String(auth.currentUser?.uid || "").trim();
      const resolvedUsername = await resolveUserDirectoryByUsername(usernameKey, {
        preferServer: true
      }).catch(() => null);
      if (localSeq !== googleIdentityUsernameLiveCheckSequence || !googleIdentitySetupInProgress) return;

      const ownerUid = String(resolvedUsername?.uid || "").trim();
      if (ownerUid && activeUid && ownerUid === activeUid) {
        showGoogleIdentityError("Username is available.", "#7CFFB2");
        return;
      }

      const suggestions = await getAvailableUsernameSuggestions(usernameKey);
      if (localSeq !== googleIdentityUsernameLiveCheckSequence || !googleIdentitySetupInProgress) return;
      showGoogleIdentityError(getUsernameTakenMessage(suggestions));
    } catch (err) {
      if (localSeq !== googleIdentityUsernameLiveCheckSequence || !googleIdentitySetupInProgress) return;
      showGoogleIdentityError(err?.message || "Could not verify username right now.");
    }
  }, 320);
}

function openGoogleIdentitySetupModal(user, defaults = {}) {
  const activeUserId = String(user?.uid || "").trim();
  if (!googleIdentityModal || !activeUserId) return;
  hideDashboardLoadingShell();
  const forceFullSetup = GOOGLE_IDENTITY_STRICT_ENFORCED || !!defaults?.forceFullSetup;
  const passwordOnly = forceFullSetup ? false : !!defaults?.passwordOnly;
  googleIdentityPasswordOnlyMode = passwordOnly;
  googleIdentityRequirePassword = forceFullSetup ? true : (passwordOnly || !!defaults?.requirePassword);
  if (googleIdentityUsernameInput) googleIdentityUsernameInput.value = "";
  if (googleIdentityDisplayNameInput) googleIdentityDisplayNameInput.value = "";
  if (googleIdentityPasswordInput) googleIdentityPasswordInput.value = "";
  setPasswordVisibility(googleIdentityPasswordInput, googleIdentityPasswordVisibilityBtn, false);
  if (googleIdentityUsernameInput) googleIdentityUsernameInput.style.display = passwordOnly ? "none" : "block";
  if (googleIdentityDisplayNameInput) googleIdentityDisplayNameInput.style.display = passwordOnly ? "none" : "block";
  if (googleIdentityPasswordInput) googleIdentityPasswordInput.style.display = "block";
  if (googleIdentityTitle) {
    googleIdentityTitle.innerText = forceFullSetup ? "Confirm Your Profile" : (passwordOnly ? "Set Account Password" : "Set Your Profile");
  }
  if (googleIdentityNote) {
    googleIdentityNote.innerText = forceFullSetup
      ? "For security, type username, display name, and password to continue."
      : passwordOnly
      ? "Set a password below to continue."
      : "Choose your username and display name, then set a password to continue.";
  }
  hideGoogleIdentityError();
  googleIdentityModal.style.display = "flex";
  ensureAppBackGuardState("google-identity", true);
  signInModal.style.display = "none";
  googleIdentitySetupInProgress = true;
  googleIdentitySetupUserId = activeUserId;
  scheduleGoogleIdentityUsernameAvailabilityCheck();
}

async function ensureGoogleIdentitySetupIfNeeded(user) {
  const activeUserId = String(user?.uid || "").trim();
  if (!activeUserId) return true;
  if (!isGoogleProviderUser(user)) return true;

  if (googleIdentitySetupFinalizingUserId === activeUserId) {
    return false;
  }

  if (googleIdentitySetupInProgress && googleIdentitySetupUserId === activeUserId) {
    return false;
  }

  const localCompletion = hasLocalGoogleIdentityCompletion(activeUserId);
  let profileData = {};
  let profileReadSucceeded = false;
  try {
    const profileRes = await fsGetDoc(doc(db, "users", activeUserId, "settings", "profile"), 'profile', { silentPermissionDenied: true });
    profileReadSucceeded = true;
    if (profileRes.exists) {
      profileData = profileRes.data || {};
    }
  } catch (_) {
    profileData = {};
  }

  if (googleIdentitySetupFinalizingUserId === activeUserId) {
    return false;
  }

  const hasPasswordProvider = hasPasswordProviderLinked(user);
  const setupCompleted = profileData.googleIdentitySetupCompleted === true;
  const profileUsername = normalizeUsernameForLookup(profileData.username || profileData.name || "");
  const profileDisplayName = normalizeDisplayNameValue(profileData.displayName || "");
  const hasProfileIdentity = !!profileUsername && !!profileDisplayName;
  const hasExistingEmailPasswordProfile = hasPasswordProvider && hasProfileIdentity;
  const isIdentityFullyConfigured = setupCompleted && hasPasswordProvider && hasProfileIdentity;
  const cachedUsername = readCachedAccountUsername(activeUserId);
  const hasOfflineCompletionEvidence = hasPasswordProvider
    && !!normalizeDisplayNameValue(user?.displayName || "")
    && !!cachedUsername;

  if (isIdentityFullyConfigured || hasExistingEmailPasswordProfile) {
    rememberLocalGoogleIdentityCompletion(activeUserId);
    return true;
  }

  if ((!profileReadSucceeded || navigator.onLine === false)
    && (localCompletion || hasOfflineCompletionEvidence)) {
    rememberLocalGoogleIdentityCompletion(activeUserId);
    return true;
  }

  if (GOOGLE_IDENTITY_STRICT_ENFORCED) {
    openGoogleIdentitySetupModal(user, {
      username: "",
      displayName: "",
      passwordOnly: false,
      requirePassword: true,
      forceFullSetup: true
    });
    return false;
  }

  openGoogleIdentitySetupModal(user, {
    username: "",
    displayName: "",
    passwordOnly: false,
    requirePassword: true,
    forceFullSetup: true
  });
  return false;
}

const DASHBOARD_STARTUP_DATA_TIMEOUT_MS = 15000;
let authenticatedSessionInitializationUserId = "";
let authenticatedSessionInitializationPromise = null;

function showDashboardStillLoading(sessionUserId) {
  const activeUser = auth.currentUser;
  if (!activeUser?.uid || activeUser.uid !== sessionUserId) return;
  dashboard?.classList.add("preload-shell");
  syncDashboardLoadingMessage();
}

function scheduleDashboardLoadingShellDisplay() {
  if (
    !dashboardLoadingShellRequested
    || !dashboard
    || !splashRemovedAtMs
    || dashboardLoadingShellDelayTimer
  ) return;
  if (signInModal && window.getComputedStyle(signInModal).display !== "none") {
    dashboardLoadingShellDelayTimer = setTimeout(() => {
      dashboardLoadingShellDelayTimer = null;
      scheduleDashboardLoadingShellDisplay();
    }, 50);
    return;
  }
  const delayMs = Math.max(
    0,
    splashRemovedAtMs + DASHBOARD_LOADING_AFTER_SPLASH_DELAY_MS - Date.now()
  );
  dashboardLoadingShellDelayTimer = setTimeout(() => {
    dashboardLoadingShellDelayTimer = null;
    if (!dashboardLoadingShellRequested || !dashboard.classList.contains("preload-shell")) return;
    if (signInModal && window.getComputedStyle(signInModal).display !== "none") {
      scheduleDashboardLoadingShellDisplay();
      return;
    }
    dashboard.style.display = "grid";
    syncDashboardLoadingMessage();
  }, delayMs);
}

function showDashboardLoadingShell() {
  if (!dashboard) return;
  const isNewLoadingCycle = !dashboardLoadingShellRequested;
  dashboardLoadingShellRequested = true;
  if (isNewLoadingCycle) {
    resetDashboardLoadingProgress();
    dashboard.classList.add("preload-shell");
  }
  if (dashboardLoadingShellDelayTimer) {
    clearTimeout(dashboardLoadingShellDelayTimer);
    dashboardLoadingShellDelayTimer = null;
  }
  if (accountBtn) accountBtn.style.display = "none";
  if (signInModal && window.getComputedStyle(signInModal).display !== "none") {
    dashboard.style.display = "none";
    scheduleDashboardLoadingShellDisplay();
    return;
  }
  if (
    !splashRemovedAtMs
    || Date.now() < splashRemovedAtMs + DASHBOARD_LOADING_AFTER_SPLASH_DELAY_MS
  ) {
    dashboard.style.display = "none";
    scheduleDashboardLoadingShellDisplay();
    return;
  }
  if (dashboardLoadingShellDelayTimer) {
    clearTimeout(dashboardLoadingShellDelayTimer);
    dashboardLoadingShellDelayTimer = null;
  }
  dashboard.style.display = "grid";
  syncDashboardLoadingMessage();
}

function hideDashboardLoadingShell() {
  dashboardLoadingShellRequested = false;
  if (dashboardLoadingShellDelayTimer) {
    clearTimeout(dashboardLoadingShellDelayTimer);
    dashboardLoadingShellDelayTimer = null;
  }
  if (dashboard) dashboard.style.display = "none";
  if (accountBtn) accountBtn.style.display = "none";
}

function recoverAuthenticatedShell(user) {
  const activeUserId = String(user?.uid || '').trim();
  if (!activeUserId || auth.currentUser?.uid !== activeUserId) return;
  if (!isGoogleProviderUser(user) && !user.emailVerified) {
    openEmailVerificationGate(user);
    return;
  }
  if (signInModal) signInModal.style.display = 'none';
  showDashboardLoadingShell();
  if (accountBtn) accountBtn.style.display = 'block';
  setPageTitle('dashboard');
  updateAccountPanel(user);
  setInitialLoadingStates();
  showDashboardStillLoading(activeUserId);
}

function recoverIfAuthenticatedShellIsStuck(reason, error) {
  const user = auth.currentUser;
  const dashboardIsPreloading = dashboard?.style?.display === 'none'
    || dashboard?.classList?.contains('preload-shell');
  const intentionalGateOpen = tosModal?.style?.display === 'flex'
    || themeSetupModal?.style?.display === 'flex'
    || googleIdentityModal?.style?.display === 'flex'
    || emailVerificationGate?.style?.display === 'grid'
    || emailVerificationResultModal?.style?.display === 'grid';
  if (!user?.uid || !dashboardIsPreloading || intentionalGateOpen) return;
  structuredLog('error', reason, error?.message || String(error || 'Startup failure'), { userId: user.uid });
  recoverAuthenticatedShell(user);
  hideSplash();
}

window.addEventListener('unhandledrejection', (event) => {
  recoverIfAuthenticatedShellIsStuck('startup.unhandled_rejection', event.reason);
});

window.addEventListener('error', (event) => {
  recoverIfAuthenticatedShellIsStuck('startup.runtime_error', event.error || event.message);
});

function initializeAuthenticatedSession(user) {
  const sessionUserId = String(user?.uid || "").trim();
  if (!sessionUserId) return Promise.resolve();
  if (
    authenticatedSessionInitializationUserId === sessionUserId
    && authenticatedSessionInitializationPromise
  ) return authenticatedSessionInitializationPromise;

  authenticatedSessionInitializationUserId = sessionUserId;
  const initializationPromise = initializeAuthenticatedSessionCore(user);
  const sessionReadyPromise = initializationPromise.then((result) => result?.dataReadyPromise);
  authenticatedSessionInitializationPromise = sessionReadyPromise;
  sessionReadyPromise.finally(() => {
    if (authenticatedSessionInitializationPromise !== sessionReadyPromise) return;
    authenticatedSessionInitializationUserId = "";
    authenticatedSessionInitializationPromise = null;
  }).catch(() => {});
  return initializationPromise;
}

async function initializeAuthenticatedSessionCore(user) {
  const sessionUserId = String(user?.uid || "").trim();
  if (!sessionUserId) return;
  if (!isGoogleProviderUser(user) && !user.emailVerified) {
    structuredLog("warn", "auth.session_unverified", "Blocked unverified email session", { userId: sessionUserId });
    openEmailVerificationGate(user);
    return;
  }
  startFirestoreConnectivityMonitor(sessionUserId);
  lastAuthenticatedUserId = sessionUserId;
  clearAuthProgressMessage();

  if (signInModal) signInModal.style.display = "none";

  const tosAccepted = await ensureTosAccepted(sessionUserId);
  const activeUserAfterTos = auth.currentUser;
  if (!tosAccepted || !activeUserAfterTos?.uid || activeUserAfterTos.uid !== sessionUserId) {
    return;
  }

  await ensureThemeSelection(sessionUserId).catch((err) => structuredLog('warn', 'theme.setup', err?.message || String(err)));
  const activeUserAfterSetup = auth.currentUser;
  if (!activeUserAfterSetup?.uid || activeUserAfterSetup.uid !== sessionUserId) return;

  burnoutRadarDataReady = false;
  burnoutRadarCalculatedDateKey = "";
  burnoutRadarWarningActive = false;
  updateBurnoutRadarUI();
  showDashboardLoadingShell();
  accountBtn.style.display = "none";
  setPageTitle("dashboard");
  accountBtn.style.display = "block";
  authenticatedShellReadyAtMs = Date.now();
  closeAccountPanel();
  closeGoogleIdentitySetupModal();
  updateAccountPanel(user);
  signInModal.style.display = "none";
  setInitialLoadingStates();
  updateClearDataButtonState();
  // Record last sign-in timestamp on the existing writable `timeSync` settings doc.
  const welcomeBackCheckPromise = (async function writeLastSignInSafe() {
    welcomeBackThisSession = false;
    try {
      const timeSyncRef = doc(db, "users", user.uid, "settings", "timeSync");
      try {
        const previousSignIn = await fsGetDoc(timeSyncRef, "timeSync");
        const previousSignInAtMs = Number(previousSignIn.data?.lastSignInAtMs) || 0;
        const awayForMs = getServerNowDate().getTime() - previousSignInAtMs;
        if (previousSignIn.exists && previousSignInAtMs > 0 && awayForMs >= 3 * 24 * 60 * 60 * 1000) {
          welcomeBackThisSession = true;
          updateDashboardFocus();
        }
      } catch (readErr) {
        structuredLog('warn', 'auth.lastSignIn.read', readErr?.message || String(readErr));
      }
      await fsSetDoc(timeSyncRef, {
        clientNow: Date.now(),
        serverNow: serverTimestamp(),
        lastSignInAt: serverTimestamp(),
        lastSignInAtMs: getServerNowDate().getTime(),
        updatedAt: serverTimestamp()
      }, 'timeSync', { merge: true });
    } catch (err) {
      structuredLog('warn', 'auth.lastSignIn.write', err?.message || String(err));
    }
  })();
  const activeUserAfterShell = auth.currentUser;
  if (!activeUserAfterShell?.uid || activeUserAfterShell.uid !== sessionUserId) {
    dashboard.classList.add("preload-shell");
    dashboard.style.display = "none";
    return;
  }

  updateClearDataButtonState();
  const sessionPrepPromise = Promise.allSettled([
    migrateUserDocument(user.uid),
    syncServerClock(user.uid),
    refreshExportCooldownState(user.uid),
    refreshDisplayNameEditCooldownState(user.uid),
    upsertUserDirectoryProfile(user),
    loadPersistedBarGraphs(user.uid)
  ]);
  const resetCatchupPromise = ensureDateBoundResetCatchup(user.uid);
  void Promise.allSettled([sessionPrepPromise, resetCatchupPromise]).then(() => {
    const activeUser = auth.currentUser;
    if (!activeUser?.uid || activeUser.uid !== user.uid) return;
    updateAccountPanel(activeUser);
  }).catch((err) => structuredLog('warn', 'session.prep', err?.message || String(err)));
  const burnoutRadarDataLoadPromises = [
    loadDailyChallenge(user.uid),
    loadMoods(user.uid),
    loadTasks(user.uid),
    loadRescueEvents(user.uid),
    loadWaterData(user.uid),
    loadSleepData(user.uid),
    loadGratitude(user.uid)
  ];
  const initialDataLoadPromises = [
    ...burnoutRadarDataLoadPromises,
    loadDailyUsage(user.uid),
    loadAiUsage(user.uid),
    loadAiChats(user.uid),
    loadReminders(user.uid),
    loadWeeklyTargets(user.uid),
    loadHabitQuest(user.uid),
    loadDailyRoutine(user.uid),
    loadMinimumDayPlan(user.uid),
    loadMusicSessions(user.uid),
    loadSpotifyPlaylist(user.uid),
    loadBedtimeSettings(user.uid),
    loadFriendsInsights(user.uid)
  ];
  void Promise.allSettled(burnoutRadarDataLoadPromises).then((results) => {
    const activeUser = auth.currentUser;
    if (!activeUser?.uid || activeUser.uid !== user.uid) return;
    burnoutRadarDataReady = results.every((result) => result.status === "fulfilled");
    updateBurnoutRadarUI();
  });
  const shouldShowPendingRequestLoginAlert = consumePendingRequestLoginAlertFlag();
  friendRequestLoginAlertShown = false;
  pendingFriendRequestLoginAlertUserId = "";
  loadFriendRequests(user.uid, shouldShowPendingRequestLoginAlert);
  loadSentFriendRequests(user.uid);
  showPendingImportSecurityWarnings(user.uid);
  startDailyChallengeWatcher();
  scheduleDailyChallengeReset(user.uid);
  scheduleDailyQuestReset(user.uid);
  scheduleDailySystemReset(user.uid);
  startWeeklyGraphResetCountdown();
  startStartupResetCountdown();
  scheduleWeeklyGraphReset(user.uid);
  scheduleWaterGoalReset(user.uid);
  scheduleSleepDailyReset(user.uid);
  scheduleMoodDailyReset(user.uid);
  const initialDataLoadPromise = Promise.allSettled(initialDataLoadPromises);
  const dataReadyPromise = (async () => {
    let startupTimeoutId = null;
    const startupDataTimedOut = await Promise.race([
      initialDataLoadPromise.then(() => false),
      new Promise((resolve) => {
        startupTimeoutId = setTimeout(
          () => resolve(true),
          DASHBOARD_STARTUP_DATA_TIMEOUT_MS
        );
      })
    ]);
    if (startupTimeoutId) clearTimeout(startupTimeoutId);

    const activeUser = auth.currentUser;
    if (!activeUser?.uid || activeUser.uid !== user.uid) return;
    if (startupDataTimedOut) {
      structuredLog(
        "warn",
        "dashboard.startup_data_timeout",
        "Dashboard startup continued before all data loads completed",
        { userId: user.uid, timeoutMs: DASHBOARD_STARTUP_DATA_TIMEOUT_MS }
      );
    }

    renderStartupBehaviorMemory();
    const localAiStartupStartedAtMs = Date.now();
    const localAiStartupDeadlineAtMs = localAiStartupStartedAtMs + 2500;
    const localAiStartupPromise = initializeLocalAiModel();
    await Promise.race([
      localAiStartupPromise,
      new Promise((resolve) => setTimeout(
        resolve,
        Math.max(0, localAiStartupDeadlineAtMs - Date.now())
      ))
    ]);
    const aiLoadingMinimumRemainingMs = Math.max(
      0,
      1200 - (Date.now() - localAiStartupStartedAtMs)
    );
    if (aiLoadingMinimumRemainingMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, aiLoadingMinimumRemainingMs));
    }
    completeDashboardLoadingProgress();
    await new Promise((resolve) => setTimeout(resolve, 450));
    if (auth.currentUser?.uid !== user.uid) return;
    dashboard.style.display = "grid";
    dashboard.classList.remove("preload-shell");
    if (pendingFriendRequestLoginAlertUserId === user.uid) {
      pendingFriendRequestLoginAlertUserId = "";
      requestAnimationFrame(() => {
        const activeUser = auth.currentUser;
        if (
          activeUser?.uid === user.uid
          && dashboard.style.display !== "none"
          && !dashboard.classList.contains("preload-shell")
        ) {
          void loadFriendRequests(user.uid, true);
        }
      });
    }
    scrollChatToLatest();
    updateCrashPreventionUI();
    startFriendInsightsWatcher(activeUser.uid);

    void forceSyncFriendProfileFromLocalSnapshot(activeUser)
      .then(() => {
        if (auth.currentUser?.uid !== user.uid) return;
        return loadFriendsInsights(activeUser.uid);
      })
      .catch((err) => {
        structuredLog("warn", "dashboard.friend_sync", err?.message || String(err), {
          userId: user.uid
        });
      });

    void localAiStartupPromise
      .then(() => {
        if (auth.currentUser?.uid === user.uid) notifyLocalAiFallbackIfNeeded();
      })
      .catch((err) => {
        structuredLog("warn", "dashboard.ai_initialization", err?.message || String(err), {
          userId: user.uid
        });
        if (auth.currentUser?.uid === user.uid) notifyLocalAiFallbackIfNeeded();
      });
  })().catch((err) => {
    structuredLog("warn", "initialLoad.error", err?.message || String(err), {
      userId: user.uid
    });
    if (auth.currentUser?.uid === user.uid) {
      dashboard.style.display = "grid";
      dashboard.classList.remove("preload-shell");
    }
  });
  await maybeShowWelcomeGuide(user.uid).catch((err) => structuredLog('warn', 'welcome.guide', err?.message || String(err)));
  void Promise.all([dataReadyPromise, initialDataLoadPromise, welcomeBackCheckPromise]).then(() => {
    if (auth.currentUser?.uid !== user.uid) return;
    updateWeeklyReview();
    updateDashboardFocus();
    maybeShowWeeklyHelpRecap(user.uid);
  }).catch((err) => structuredLog("warn", "dashboard.post_load_refresh", err?.message || String(err), {
    userId: user.uid
  }));
  return { dataReadyPromise };
}

async function submitGoogleIdentitySetup() {
  const user = auth.currentUser;
  if (!user?.uid) {
    showGoogleIdentityError("Your session expired. Please sign in again.");
    return;
  }

  const usernameRaw = String(googleIdentityUsernameInput?.value || "").trim();
  const displayNameRaw = String(googleIdentityDisplayNameInput?.value || "").trim();
  const googlePasswordRaw = String(googleIdentityPasswordInput?.value || "");
  const hasPasswordProvider = hasPasswordProviderLinked(user);
  const requireFullProfileFields = GOOGLE_IDENTITY_STRICT_ENFORCED || !googleIdentityPasswordOnlyMode;
  const requiresTypedPassword = GOOGLE_IDENTITY_STRICT_ENFORCED || googleIdentityRequirePassword;
  const needsPasswordSetup = googleIdentityRequirePassword && !hasPasswordProvider;
  if (requiresTypedPassword && googlePasswordRaw.length < 6) {
    showGoogleIdentityError("Set a password with at least 6 characters.");
    return;
  }

  const usernameValidation = requireFullProfileFields
    ? validateSignupUsername(usernameRaw)
    : { ok: true, normalized: "" };
  if (!usernameValidation.ok) {
    showGoogleIdentityError(usernameValidation.message);
    return;
  }

  const displayValidation = requireFullProfileFields
    ? validateSignupDisplayName(displayNameRaw)
    : { ok: true, normalized: "" };
  if (!displayValidation.ok) {
    showGoogleIdentityError(displayValidation.message);
    return;
  }

  const usernameKey = usernameValidation.normalized;
  const usernameExact = getCaseSensitiveUsernameInputValue(usernameRaw) || usernameKey;
  const normalizedDisplayName = requireFullProfileFields
    ? normalizeDisplayNameValue(displayValidation.normalized)
    : normalizeDisplayNameValue(user.displayName || "");
  if (requireFullProfileFields && (!usernameKey || !normalizedDisplayName)) {
    showGoogleIdentityError("Please enter valid profile details.");
    return;
  }

  if (googleIdentitySaveBtn) googleIdentitySaveBtn.disabled = true;
  hideGoogleIdentityError();
  googleIdentitySetupFinalizingUserId = user.uid;
  const resetFinalizationLock = () => {
    googleIdentitySetupFinalizingUserId = "";
  };

  try {
    if (requireFullProfileFields) {
      try {
        const usernameExists = await usernameExistsLiveInFirestore(usernameExact);
        if (usernameExists) {
          const suggestions = await getAvailableUsernameSuggestions(usernameExact);
          const resolvedUsername = await resolveUserDirectoryByUsername(usernameExact, {
            forceRefresh: true,
            preferServer: true
          }).catch(() => null);
          if (resolvedUsername?.uid && resolvedUsername.uid !== user.uid) {
            resetFinalizationLock();
            showGoogleIdentityError(getUsernameTakenMessage(suggestions));
            return;
          }
        }
      } catch (lookupErr) {
        showGoogleIdentityError(
          isFirestorePermissionDeniedError(lookupErr)
            ? "We could not verify username availability because the username registry is unavailable. Nothing was saved; try again shortly."
            : (lookupErr?.message || "Could not verify username right now.")
        );
        resetFinalizationLock();
        return;
      }
    }

    const safeEmail = String(user.email || "").trim().toLowerCase();
    if (!safeEmail) {
      resetFinalizationLock();
      showGoogleIdentityError("Could not read your Google account email. Sign out and try again.");
      return;
    }

    let passwordLinkedNow = hasPasswordProvider;
    if (needsPasswordSetup) {
      const credential = EmailAuthProvider.credential(safeEmail, googlePasswordRaw);
      try {
        await linkWithCredential(user, credential);
        passwordLinkedNow = true;
      } catch (linkErr) {
        const linkCode = String(linkErr?.code || "");
        if (linkCode !== "auth/provider-already-linked") {
          throw linkErr;
        }
        passwordLinkedNow = true;
      }

      // Confirm provider linkage so setup cannot finish in a half-saved state.
      await user.reload().catch((err) => structuredLog('warn', 'auth.reload.2', err?.message || String(err)));
      passwordLinkedNow = hasPasswordProviderLinked(auth.currentUser || user) || passwordLinkedNow;
      if (!passwordLinkedNow) {
        resetFinalizationLock();
        showGoogleIdentityError("Password setup could not be confirmed. Please try again.");
        return;
      }
    }

    const displayNameChangeAppliedAtMs = getServerNowDate().getTime();
    if (requireFullProfileFields) {
      await claimUsernameDirectoryEntry(user.uid, usernameExact, safeEmail, normalizedDisplayName);
      await updateProfile(user, { displayName: normalizedDisplayName });
      await upsertUserDirectoryProfile(user, {
        username: usernameExact,
        displayName: normalizedDisplayName
      });
    }

    const hasPasswordAfterSetup = hasPasswordProviderLinked(auth.currentUser || user) || passwordLinkedNow;

    if (googleIdentityRequirePassword && !hasPasswordAfterSetup) {
      resetFinalizationLock();
      showGoogleIdentityError("Password is required. Please set it to continue.");
      return;
    }

    await safeSetDoc(doc(db, "users", user.uid, "settings", "profile"), {
      googleIdentitySetupCompleted: true,
      googleIdentitySetupCompletedAt: serverTimestamp(),
      googleLegacyPasswordRequired: false,
      googleImportPasswordEnabled: hasPasswordAfterSetup,
      googleImportPasswordEnabledAt: hasPasswordAfterSetup ? serverTimestamp() : null,
      ...(requireFullProfileFields ? {
        displayNameDashboardChangedAt: serverTimestamp(),
        displayNameDashboardChangedAtMs: displayNameChangeAppliedAtMs,
        displayNameDashboardCooldownUntilMs: displayNameChangeAppliedAtMs + DISPLAY_NAME_EDIT_COOLDOWN_MS
      } : {}),
      updatedAt: serverTimestamp()
    }, 'profile', { merge: true });

    // Verify the profile write succeeded before proceeding
    let verifyAttempts = 0;
    let profileSaveVerified = false;
    while (verifyAttempts < 3 && !profileSaveVerified) {
      try {
        const verifyRes = await fsGetDoc(doc(db, "users", user.uid, "settings", "profile"), 'profile');
        if (verifyRes.exists && (verifyRes.data?.googleIdentitySetupCompleted === true)) {
          profileSaveVerified = true;
          break;
        }
      } catch (_) {}
      if (!profileSaveVerified) {
        verifyAttempts++;
        if (verifyAttempts < 3) {
          await new Promise(r => setTimeout(r, 200 * verifyAttempts));
        }
      }
    }

    if (!profileSaveVerified) {
      resetFinalizationLock();
      showGoogleIdentityError("Profile save could not be verified. Please try again.");
      return;
    }

    if (requireFullProfileFields) {
      cacheAccountUsername(user.uid, usernameExact);
    }
    rememberLocalGoogleIdentityCompletion(user.uid);
    await user.reload().catch((err) => structuredLog('warn', 'auth.reload.3', err?.message || String(err)));
    await initializeAuthenticatedSession(user);
  } catch (err) {
    googleIdentitySetupFinalizingUserId = "";
    const claimCode = String(err?.message || "");
    if (claimCode === "USERNAME_TAKEN") {
      const suggestions = await getAvailableUsernameSuggestions(usernameExact);
      showGoogleIdentityError(getUsernameTakenMessage(suggestions));
      return;
    }
    if (err?.code === "auth/weak-password") {
      showGoogleIdentityError("Password must be at least 6 characters.");
      return;
    }
    if (isFirestorePermissionDeniedError(err)) {
      showGoogleIdentityError("Identity setup is blocked by Firestore rules. Allow writes to usernameDirectory/profile and try again.");
      return;
    }
    showGoogleIdentityError(err?.message || "Could not save your profile right now.");
  } finally {
    if (googleIdentitySaveBtn) googleIdentitySaveBtn.disabled = false;
  }
}

async function cancelGoogleIdentitySetup() {
  closeGoogleIdentitySetupModal();
  await signOut(auth).catch((err) => structuredLog('warn', 'auth.signout.1', err?.message || String(err)));
}

if (googleIdentityUsernameInput) {
  googleIdentityUsernameInput.addEventListener("input", () => {
    scheduleGoogleIdentityUsernameAvailabilityCheck();
  });
}
if (googleIdentityDisplayNameInput) {
  googleIdentityDisplayNameInput.addEventListener("input", () => hideGoogleIdentityError());
}
if (googleIdentityPasswordInput) {
  googleIdentityPasswordInput.addEventListener("input", () => hideGoogleIdentityError());
}

let verificationCooldownTimer = null;
let verificationCooldownRemaining = 0;
const AUTH_BACKOFF_FAIL_THRESHOLD = 3;
const AUTH_SIGNIN_BACKOFF_FAIL_THRESHOLD = 7;
const AUTH_BACKOFF_BASE_MS = 15 * 1000;
const AUTH_BACKOFF_MAX_MS = 10 * 60 * 1000;
const AUTH_BACKOFF_STORAGE_PREFIX = "lumevine_auth_backoff_";
const DEVICE_INFO_SOURCE = String(
  navigator.userAgentData?.platform
  || navigator.platform
  || navigator.userAgent
  || ""
).toLowerCase();
const IS_MAC_OS = /mac/i.test(DEVICE_INFO_SOURCE);
const IS_MOBILE_DEVICE = (() => {
  const mobileUa = /(android|iphone|ipad|ipod|mobile|phone|windows\s+phone)/i.test(String(navigator.userAgent || ""));
  const hasTouch = Number(navigator.maxTouchPoints || 0) > 1;
  const narrowScreen = typeof window !== "undefined"
    ? (window.matchMedia?.("(max-width: 900px)")?.matches || Math.min(window.innerWidth, window.innerHeight) <= 900)
    : false;
  return mobileUa || (hasTouch && narrowScreen);
})();
document.documentElement.classList.toggle("mobile-device", IS_MOBILE_DEVICE);
const SHORTCUT_MOD_LABEL = IS_MAC_OS ? "Option" : "Alt";
const CARD_SHORTCUTS = [
  { cardIndex: 0, keys: ["t", "d"], label: "Today’s Focus" },
  { cardIndex: 1, keys: ["a", "i"], label: "AI Companion" },
  { cardIndex: 2, keys: ["g", "r"], label: "Gentle Reminders" },
  { cardIndex: 3, keys: ["t", "f"], label: "Tasks & Focus" },
  { cardIndex: 4, keys: ["s", "r"], label: "Sleep & Rest" },
  { cardIndex: 5, keys: ["m", "c"], label: "Mood Check-in" },
  { cardIndex: 6, keys: ["h", "y"], label: "Hydration" },
  { cardIndex: 7, keys: ["g", "p"], label: "Grocery Planning" },
  { cardIndex: 8, keys: ["m", "u"], label: "Music for a Moment" },
  { cardIndex: 9, keys: ["f", "s"], label: "Focus Sprint" },
  { cardIndex: 10, keys: ["w", "c"], label: "Words to Carry With You" },
  { cardIndex: 11, keys: ["g", "j"], label: "Gratitude Journal" },
  { cardIndex: 12, keys: ["s", "d"], label: "A Small Daily Invitation" },
  { cardIndex: 13, keys: ["t", "w"], label: "Today’s Wellness Reflection" },
  { cardIndex: 14, keys: ["m", "r"], label: "Mood & Recovery" },
  { cardIndex: 15, keys: ["w", "a"], label: "Weekly Reflection + AI Coach" },
  { cardIndex: 16, keys: ["h", "j"], label: "Habit Journey" },
  { cardIndex: 17, keys: ["r", "o"], label: "Recovery Outlook" },
  { cardIndex: 18, keys: ["p", "a"], label: "Patterns & Progress" },
  { cardIndex: 19, keys: ["d", "r"], label: "Daily Routine" },
  { cardIndex: 20, keys: ["v", "d"], label: "Minimum Viable Day" },
  { cardIndex: 21, keys: ["y", "p"], label: "Your Patterns" }
];
let welcomeGuideStepIndex = 0;
let welcomeGuideUserId = "";
let welcomeGuideCheckedThisSession = false;
let welcomeGuideCompleting = false;
const friendRequestActionsInFlight = new Map();
const WELCOME_GUIDE_VERSION = 4;
const TOS_VERSION = "2026-05-14";

// ---------- Loading state manager for UI feedback ----------
const LoadingStateManager = {
  activeOperations: new Map(), // { operationId: { startTime, type, context } }
  
  start(operationId, type = 'default', context = {}) {
    this.activeOperations.set(operationId, {
      startTime: Date.now(),
      type,
      context
    });
    this.updateUI();
  },
  
  end(operationId) {
    this.activeOperations.delete(operationId);
    this.updateUI();
  },
  
  isLoading(operationId = null) {
    if (operationId) return this.activeOperations.has(operationId);
    return this.activeOperations.size > 0;
  },
  
  getActive() {
    return Array.from(this.activeOperations.entries()).map(([id, data]) => ({ id, ...data }));
  },
  
  updateUI() {
    const isLoading = this.isLoading();
    const operations = this.getActive();
    
    // Show/hide loading indicators based on operation types
    const friendOps = operations.filter(op => op.type === 'friend');
    const profileOps = operations.filter(op => op.type === 'profile');
    const importOps = operations.filter(op => op.type === 'import');
    const aiOps = operations.filter(op => op.type === 'ai');
    
    // Wire to UI elements (update specific sections based on operation type)
    if (friendOps.length) {
      // Show loading in friends section
      if (friendsList) friendsList.style.opacity = '0.6';
    } else {
      if (friendsList) friendsList.style.opacity = '1';
    }
    
    if (profileOps.length) {
      // Show loading in profile section
      if (profileDataContainer) profileDataContainer.style.opacity = '0.6';
    } else {
      if (profileDataContainer) profileDataContainer.style.opacity = '1';
    }
  },
  
  // Helper: wrap async operations with auto start/end
  async withLoading(operationId, type, fn) {
    try {
      this.start(operationId, type);
      return await fn();
    } finally {
      this.end(operationId);
    }
  }
};

// ---------- UI State helpers for empty/error/loading states ----------
const UIStateHelpers = {
  // Render empty state in a container
  showEmpty(container, message = 'No data available') {
    if (!container) return;
    container.innerHTML = `<div style="text-align:center; padding:20px; opacity:0.6;"><small>${escapeHtml(message)}</small></div>`;
  },
  
  // Render error state in a container
  showError(container, message = 'An error occurred') {
    if (!container) return;
    container.innerHTML = `<div style="text-align:center; padding:20px; color:#ff6b6b;"><small>⚠️ ${escapeHtml(message)}</small></div>`;
  },
  
  // Render loading state in a container
  showLoading(container) {
    if (!container) return;
    container.innerHTML = `<div style="text-align:center; padding:20px;"><small>Loading...</small></div>`;
  },
  
  // Clear container (for rendering actual data)
  clear(container) {
    if (!container) return;
    container.innerHTML = '';
  },
  
  // Generic render with state management
  render(container, data, renderFn, { emptyMessage = 'No data', errorOnNull = false } = {}) {
    if (!container) return;
    
    if (!data) {
      if (errorOnNull) {
        this.showError(container, 'Failed to load data');
      } else {
        this.showEmpty(container, emptyMessage);
      }
      return;
    }
    
    if (Array.isArray(data) && data.length === 0) {
      this.showEmpty(container, emptyMessage);
      return;
    }
    
    this.clear(container);
    try {
      renderFn(container, data);
    } catch (err) {
      structuredLog('warn', 'ui.render', err?.message || String(err));
      this.showError(container, 'Error rendering data');
    }
  }
};

let tosResolvePendingQueue = [];
let tosPendingUserId = "";
let authStateChangeSequence = 0;
let authStateDelayTimer = null;
let lastAuthenticatedUserId = "";
let authenticatedShellReadyAtMs = 0;

setInterval(() => {
  const user = auth.currentUser;
  if (!user?.uid || !authenticatedShellReadyAtMs || lastAuthenticatedUserId !== user.uid) return;
  if (!isGoogleProviderUser(user) && !user.emailVerified) {
    openEmailVerificationGate(user);
    return;
  }
  const intentionalGateOpen = tosModal?.style?.display === 'flex'
    || themeSetupModal?.style?.display === 'flex'
    || googleIdentityModal?.style?.display === 'flex'
    || emailVerificationGate?.style?.display === 'grid'
    || emailVerificationResultModal?.style?.display === 'grid';
  if (intentionalGateOpen) return;
  const shellMissing = dashboard?.style?.display === 'none'
    || accountBtn?.style?.display === 'none';
  if (shellMissing) {
    recoverAuthenticatedShell(user);
    hideSplash();
  }
}, 2000);

const WELCOME_GUIDE_STEPS = [
  {
    title: "Find your way around",
    text: "Use Today, Check-in, Planning, Reflect, and More to move between the parts of Lumevine. On a small screen, the section navigation moves to the bottom.",
    tip: "You can switch sections without losing your place in the day."
  },
  {
    title: "Check in when it helps",
    text: "Record mood, sleep, water, or gratitude in Check-in, and add a task whenever you want. Use only the trackers that feel useful to you.",
    tip: "Check-ins update as you save them; you do not need to fill every card or keep a perfect streak."
  },
  {
    title: "Plan at your own pace",
    text: "Planning brings tasks, Focus Sprint, and your editable Daily Routine together. You can schedule a task for tomorrow or the following day; it stays out of today’s list until its scheduled date.",
    tip: "On Today, Minimum Viable Day can offer a small plan that fits your energy. Change or skip any suggestion."
  },
  {
    title: "Set reminders on your terms",
    text: "Reminders are in-app alerts. Quiet Hours are in Account → Personalization; a reminder due during that window waits until it ends unless you allow that reminder through.",
    tip: "When several reminders are waiting, dismiss each alert to release the next one."
  },
  {
    title: "Talk with AI Companion",
    text: "Chat with the on-device model when it is ready, or use the built-in Offline AI for supported actions such as logging a check-in. Recognized arithmetic is calculated locally and shared with the on-device model.",
    tip: "Clear removes chat history but keeps saved AI Memory. Review or edit that memory in Account → Personalization."
  },
  {
    title: "Reflect without turning it into a grade",
    text: "Reflect brings together your patterns, progress, and weekly observations. These summaries describe logged information; they are not medical assessments or proof that one habit caused another.",
    tip: "Your own experience matters more than any score or trend."
  },
  {
    title: "Make the app yours and manage data",
    text: "Account → Personalization includes themes, Quiet Hours, and AI Memory. Account → General has export, import, and Clear All Data.",
    tip: "Clear All Data removes saved app data, including AI Memory. Clearing AI chats alone keeps that memory. Export first if you want a backup."
  },
  {
    title: "Shortcuts and getting help",
    text: "On a computer, use the shortcuts below to jump to cards. Reopen this guide from Account → Help, read the <a href=\"https://lumevine.runs-at.dev/faq/\" target=\"_blank\" rel=\"noopener noreferrer\">FAQ</a>, or <a href=\"https://mail.google.com/mail/?view=cm&amp;fs=1&amp;to=support.lumevine@gmail.com\" target=\"_blank\" rel=\"noopener noreferrer\">contact support</a>.",
    tip: "You can reopen this guide anytime from Account → Help.",
    showShortcutList: true
  }
];

function getWelcomeGuideSteps() {
  return WELCOME_GUIDE_STEPS;
}

function formatShortcutAwareText(text = "") {
  return String(text || "")
    .replaceAll("{shortcut_mod}", SHORTCUT_MOD_LABEL);
}

function getShortcutDisplay(def) {
  const keys = Array.isArray(def?.keys) ? def.keys : [];
  const first = String(keys[0] || "").toUpperCase();
  const second = String(keys[1] || "").toUpperCase();
  return `${SHORTCUT_MOD_LABEL} + ${first} + ${second}`;
}

function getShortcutOverviewText() {
  return CARD_SHORTCUTS
    .map((def) => {
      const keys = Array.isArray(def?.keys) ? def.keys : [];
      const first = escapeHtml(String(keys[0] || "").toUpperCase());
      const second = escapeHtml(String(keys[1] || "").toUpperCase());
      const mod = escapeHtml(SHORTCUT_MOD_LABEL);
      const label = escapeHtml(String(def?.label || "Card"));
      return `
        <div class="guide-shortcut-item">
          <div class="guide-shortcut-keys">
            <span class="guide-shortcut-key">${mod}</span>
            <span class="guide-shortcut-key">${first}</span>
            <span class="guide-shortcut-key">${second}</span>
          </div>
          <div class="guide-shortcut-label">${label}</div>
        </div>
      `;
    })
    .join("");
}

function toggleKeyboardShortcutsVisibility() {
  keyboardShortcutsExpanded = !keyboardShortcutsExpanded;
  renderKeyboardShortcutsBox();
}

if (keyboardShortcutsToggleBtn) {
  keyboardShortcutsToggleBtn.addEventListener("click", () => {
    toggleKeyboardShortcutsVisibility();
  });
}

function renderKeyboardShortcutsBox() {
  if (keyboardShortcutsBox) {
    keyboardShortcutsBox.style.display = IS_MOBILE_DEVICE ? "none" : "block";
  }
  if (IS_MOBILE_DEVICE) return;

  if (keyboardShortcutsSubtitle) {
    keyboardShortcutsSubtitle.innerText = `Showing ${IS_MAC_OS ? "macOS" : "Windows/Linux"} shortcuts for this device. Hold ${SHORTCUT_MOD_LABEL}, then press the two letters.`;
  }
  if (!keyboardShortcutsList) return;
  const visibleShortcuts = keyboardShortcutsExpanded ? CARD_SHORTCUTS : CARD_SHORTCUTS.slice(0, 3);
  keyboardShortcutsList.innerHTML = visibleShortcuts.map((def) => `
    <div class="friend-row">
      <strong>${getShortcutDisplay(def)}</strong>
      <small>Jump to ${def.label}.</small>
    </div>
  `).join("");

  if (keyboardShortcutsToggleBtn) {
    const canExpand = CARD_SHORTCUTS.length > 3;
    keyboardShortcutsToggleBtn.style.display = canExpand ? "block" : "none";
    keyboardShortcutsToggleBtn.innerText = keyboardShortcutsExpanded ? "Hide shortcuts" : "Show all shortcuts";
  }
}

function getVerificationSentStorageKey(email) {
  return `lumevine_verification_sent_${String(email || "").toLowerCase()}`;
}

function getVerificationLastSentMs(email) {
  try {
    const raw = localStorage.getItem(getVerificationSentStorageKey(email));
    const value = Number(raw);
    return Number.isFinite(value) ? value : 0;
  } catch (_) {
    return 0;
  }
}

function markVerificationSentNow(email) {
  try {
    localStorage.setItem(getVerificationSentStorageKey(email), String(Date.now()));
  } catch (_) {}
}

function getAuthBackoffStorageKey(scope, identifier) {
  return `${AUTH_BACKOFF_STORAGE_PREFIX}${String(scope || "global").toLowerCase()}_${String(identifier || "").toLowerCase().trim()}`;
}

function readAuthBackoffState(scope, identifier) {
  const defaultState = { failCount: 0, lockUntilMs: 0 };
  const key = getAuthBackoffStorageKey(scope, identifier);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return defaultState;
    const parsed = JSON.parse(raw);
    const failCount = Math.max(0, Number(parsed?.failCount) || 0);
    const lockUntilMs = Math.max(0, Number(parsed?.lockUntilMs) || 0);
    return { failCount, lockUntilMs };
  } catch (_) {
    return defaultState;
  }
}

function writeAuthBackoffState(scope, identifier, state) {
  const key = getAuthBackoffStorageKey(scope, identifier);
  try {
    localStorage.setItem(key, JSON.stringify({
      failCount: Math.max(0, Number(state?.failCount) || 0),
      lockUntilMs: Math.max(0, Number(state?.lockUntilMs) || 0)
    }));
  } catch (_) {}
}

function clearAuthBackoffState(scope, identifier) {
  const key = getAuthBackoffStorageKey(scope, identifier);
  try {
    localStorage.removeItem(key);
  } catch (_) {}
  const normalizedScope = String(scope || "").toLowerCase();
  const normalizedIdentifier = String(identifier || "").toLowerCase().trim();
  if (normalizedScope === "signin" && normalizedIdentifier === signInBackoffCooldownEmail) {
    stopSignInBackoffCountdown();
  }
}

function getAuthBackoffRemainingMs(scope, identifier) {
  const state = readAuthBackoffState(scope, identifier);
  const normalizedScope = String(scope || "").toLowerCase();
  const failThreshold = normalizedScope === "signin"
    ? AUTH_SIGNIN_BACKOFF_FAIL_THRESHOLD
    : AUTH_BACKOFF_FAIL_THRESHOLD;
  if ((Number(state.failCount) || 0) < failThreshold) return 0;
  return Math.max(0, state.lockUntilMs - Date.now());
}

