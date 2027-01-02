let reminderQuietHours = { enabled: false, startTime: "22:00", endTime: "08:00" };
const reminderScheduleReconciliations = new Map();
let reminderQuietHoursStatusTimeoutId = null;
const REMINDER_RELEASE_GAP_MS = 1000;
const REMINDER_RELEASE_BATCH_WINDOW_MS = 200;
const reminderReleaseQueue = [];
const queuedReminderReleaseIds = new Set();
let reminderReleaseTimerId = null;
let reminderLastReleaseAtMs = 0;
let reminderReleaseSequence = 0;
let reminderReleaseBlockedId = "";
const reminderAlertModal = document.getElementById("reminderAlertModal");
const reminderAlertTitle = document.getElementById("reminderAlertTitle");
const reminderAlertMessage = document.getElementById("reminderAlertMessage");
const reminderAlertSnoozeBtn = document.getElementById("reminderAlertSnoozeBtn");
const reminderAlertDismissBtn = document.getElementById("reminderAlertDismissBtn");
const reminderAlertQueue = [];
const queuedReminderAlertIds = new Set();
let activeReminderAlert = null;
let reminderAlertReturnFocus = null;

function presentNextReminderAlert() {
  if (activeReminderAlert || !reminderAlertQueue.length || !reminderAlertModal) return;
  activeReminderAlert = reminderAlertQueue.shift();
  reminderAlertTitle.textContent = "A reminder is due";
  reminderAlertMessage.textContent = activeReminderAlert.text;
  reminderAlertSnoozeBtn.disabled = false;
  reminderAlertSnoozeBtn.textContent = "Snooze 10 min";
  reminderAlertModal.style.display = "flex";
  reminderAlertModal.setAttribute("aria-hidden", "false");
  reminderAlertSnoozeBtn.focus({ preventScroll: true });
}

function showReminderAlert(reminderId, reminderTextValue, onSnooze) {
  const alertId = String(reminderId || `reminder-${Date.now()}-${reminderAlertQueue.length}`);
  if (queuedReminderAlertIds.has(alertId)) return;
  if (!reminderAlertQueue.length && !activeReminderAlert) {
    reminderAlertReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  queuedReminderAlertIds.add(alertId);
  reminderAlertQueue.push({
    id: alertId,
    text: String(reminderTextValue || "").trim() || "Time's up.",
    onSnooze
  });
  presentNextReminderAlert();
}

function finishActiveReminderAlert(dismissed = true) {
  if (!activeReminderAlert) return;
  const finishedAlert = activeReminderAlert;
  activeReminderAlert = null;
  queuedReminderAlertIds.delete(finishedAlert.id);
  reminderAlertModal.style.display = "none";
  reminderAlertModal.setAttribute("aria-hidden", "true");
  if (dismissed && reminderReleaseBlockedId === finishedAlert.id) {
    reminderReleaseBlockedId = "";
  }
  if (reminderAlertQueue.length) {
    queueMicrotask(presentNextReminderAlert);
  } else {
    const returnFocus = reminderAlertReturnFocus;
    reminderAlertReturnFocus = null;
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  }
  if (!reminderReleaseBlockedId) {
    scheduleReminderRelease(Math.max(0, REMINDER_RELEASE_GAP_MS - (Date.now() - reminderLastReleaseAtMs)));
  }
}

function scheduleReminderRelease(delayMs) {
  if (reminderReleaseTimerId || !reminderReleaseQueue.length) return;
  reminderReleaseTimerId = setTimeout(() => {
    reminderReleaseTimerId = null;
    if (!reminderReleaseQueue.length) return;
    const gapRemainingMs = REMINDER_RELEASE_GAP_MS - (Date.now() - reminderLastReleaseAtMs);
    if (gapRemainingMs > 0) {
      scheduleReminderRelease(gapRemainingMs);
      return;
    }

    reminderReleaseQueue.sort((a, b) => a.addedAtMs - b.addedAtMs || a.sequence - b.sequence);
    const releasableIndex = reminderReleaseQueue.findIndex((queued) => (
      !queued.waitForDismissal
      || !reminderReleaseBlockedId
      || queued.id === reminderReleaseBlockedId
    ));
    if (releasableIndex < 0) return;
    const [nextRelease] = reminderReleaseQueue.splice(releasableIndex, 1);
    queuedReminderReleaseIds.delete(nextRelease.id);
    if (nextRelease.waitForDismissal) reminderReleaseBlockedId = nextRelease.id;
    reminderLastReleaseAtMs = Date.now();
    try {
      nextRelease.release();
    } catch (err) {
      if (reminderReleaseBlockedId === nextRelease.id && activeReminderAlert?.id !== nextRelease.id) {
        reminderReleaseBlockedId = "";
      }
      structuredLog("error", "reminders.release", err?.message || String(err), { reminderId: nextRelease.id });
    }
    if (reminderReleaseQueue.length) scheduleReminderRelease(REMINDER_RELEASE_GAP_MS);
  }, Math.max(0, delayMs));
}

function queueReminderRelease(entry, release, options = {}) {
  const reminderId = String(entry?.id || "");
  if (!reminderId || queuedReminderReleaseIds.has(reminderId)) return;
  queuedReminderReleaseIds.add(reminderId);
  reminderReleaseQueue.push({
    id: reminderId,
    addedAtMs: getReminderSortMs(entry),
    sequence: reminderReleaseSequence++,
    waitForDismissal: options.waitForDismissal === true,
    release
  });
  scheduleReminderRelease(
    reminderReleaseQueue.length === 1 && !reminderLastReleaseAtMs
      ? REMINDER_RELEASE_BATCH_WINDOW_MS
      : Math.max(0, REMINDER_RELEASE_GAP_MS - (Date.now() - reminderLastReleaseAtMs))
  );
}

function cancelQueuedReminderRelease(reminderId) {
  const normalizedId = String(reminderId || "");
  if (!normalizedId) return;
  queuedReminderReleaseIds.delete(normalizedId);
  for (let index = reminderReleaseQueue.length - 1; index >= 0; index -= 1) {
    if (reminderReleaseQueue[index].id === normalizedId) reminderReleaseQueue.splice(index, 1);
  }
  if (!reminderReleaseQueue.length && reminderReleaseTimerId) {
    clearTimeout(reminderReleaseTimerId);
    reminderReleaseTimerId = null;
  }
  if (reminderReleaseBlockedId === normalizedId && activeReminderAlert?.id !== normalizedId) {
    reminderReleaseBlockedId = "";
    scheduleReminderRelease(0);
  }
}

async function snoozeActiveReminderAlert() {
  if (!activeReminderAlert || typeof activeReminderAlert.onSnooze !== "function") return;
  reminderAlertSnoozeBtn.disabled = true;
  reminderAlertSnoozeBtn.textContent = "Snoozing…";
  try {
    if (await activeReminderAlert.onSnooze()) {
      finishActiveReminderAlert(false);
      return;
    }
  } catch (err) {
    structuredLog("error", "reminders.alert.snooze", err?.message || String(err));
    notifyFirestoreError(err);
  }
  reminderAlertSnoozeBtn.disabled = false;
  reminderAlertSnoozeBtn.textContent = "Snooze 10 min";
}

reminderAlertSnoozeBtn?.addEventListener("click", () => void snoozeActiveReminderAlert());
reminderAlertDismissBtn?.addEventListener("click", finishActiveReminderAlert);
reminderAlertModal?.addEventListener("click", (event) => {
  if (event.target === reminderAlertModal) finishActiveReminderAlert();
});
reminderAlertModal?.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    finishActiveReminderAlert();
  } else if (event.key === "Tab") {
    if (event.shiftKey && document.activeElement === reminderAlertSnoozeBtn) {
      event.preventDefault();
      reminderAlertDismissBtn.focus();
    } else if (!event.shiftKey && document.activeElement === reminderAlertDismissBtn) {
      event.preventDefault();
      reminderAlertSnoozeBtn.focus();
    }
  }
});

function clearReminderTimer(reminderId) {
  const timerId = reminderIntervals.get(reminderId);
  if (timerId) {
    clearInterval(timerId);
    clearTimeout(timerId);
    reminderIntervals.delete(reminderId);
  }
}

function clearAllReminderTimers() {
  reminderIntervals.forEach((timerId) => clearInterval(timerId));
  reminderIntervals.forEach((timerId) => clearTimeout(timerId));
  reminderIntervals.clear();
  reminderScheduleReconciliations.clear();
  reminderReleaseQueue.length = 0;
  queuedReminderReleaseIds.clear();
  if (reminderReleaseTimerId) {
    clearTimeout(reminderReleaseTimerId);
    reminderReleaseTimerId = null;
  }
  reminderLastReleaseAtMs = 0;
  reminderReleaseSequence = 0;
  reminderAlertQueue.length = 0;
  queuedReminderAlertIds.clear();
  if (activeReminderAlert) finishActiveReminderAlert();
  reminderReleaseBlockedId = "";
  if (reminderQuietHoursStatusTimeoutId) {
    clearTimeout(reminderQuietHoursStatusTimeoutId);
    reminderQuietHoursStatusTimeoutId = null;
  }
}

function isValidReminderQuietTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ""));
}

function getReminderQuietTimeValue(period) {
  return document.getElementById(`reminderQuietHours${period}Time`)?.value || "";
}

function setReminderQuietTimeValue(period, value) {
  const timeInput = document.getElementById(`reminderQuietHours${period}Time`);
  if (timeInput) {
    timeInput.value = value || "00:00";
    if (isValidReminderQuietTime(timeInput.value)) timeInput.dataset.lastValidValue = timeInput.value;
  }
}

setReminderQuietTimeValue("Start", reminderQuietHours.startTime);
setReminderQuietTimeValue("End", reminderQuietHours.endTime);

function getReminderQuietHoursEndAt(now = new Date()) {
  if (!reminderQuietHours.enabled) return null;
  const { startTime, endTime } = reminderQuietHours;
  if (!isValidReminderQuietTime(startTime) || !isValidReminderQuietTime(endTime) || startTime === endTime) return null;

  const [startHour, startMinute] = startTime.split(":").map(Number);
  const [endHour, endMinute] = endTime.split(":").map(Number);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const startMinutes = startHour * 60 + startMinute;
  const endMinutes = endHour * 60 + endMinute;
  const crossesMidnight = startMinutes > endMinutes;
  const isQuiet = crossesMidnight
    ? currentMinutes >= startMinutes || currentMinutes < endMinutes
    : currentMinutes >= startMinutes && currentMinutes < endMinutes;
  if (!isQuiet) return null;

  const endAt = new Date(now);
  endAt.setHours(endHour, endMinute, 0, 0);
  if ((crossesMidnight && currentMinutes >= startMinutes) || endAt.getTime() <= now.getTime()) {
    endAt.setDate(endAt.getDate() + 1);
  }
  return endAt;
}

function formatReminderClock(date) {
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function scheduleReminderQuietHoursStatusUpdate() {
  if (reminderQuietHoursStatusTimeoutId) {
    clearTimeout(reminderQuietHoursStatusTimeoutId);
    reminderQuietHoursStatusTimeoutId = null;
  }
  if (!reminderQuietHours.enabled || !isValidReminderQuietTime(reminderQuietHours.startTime)
    || !isValidReminderQuietTime(reminderQuietHours.endTime)
    || reminderQuietHours.startTime === reminderQuietHours.endTime) return;

  const now = new Date();
  const activeUntil = getReminderQuietHoursEndAt(now);
  let nextBoundary = activeUntil;
  if (!nextBoundary) {
    const [startHour, startMinute] = reminderQuietHours.startTime.split(":").map(Number);
    nextBoundary = new Date(now);
    nextBoundary.setHours(startHour, startMinute, 0, 0);
    if (nextBoundary.getTime() <= now.getTime()) nextBoundary.setDate(nextBoundary.getDate() + 1);
  }

  reminderQuietHoursStatusTimeoutId = setTimeout(() => {
    const status = document.getElementById("reminderQuietHoursStatus");
    if (status?.dataset.state === "saved" || status?.dataset.state === "quiet") {
      renderReminderQuietHoursStatus(false);
    } else {
      scheduleReminderQuietHoursStatusUpdate();
    }
  }, Math.max(0, nextBoundary.getTime() - now.getTime() + 50));
}

function renderReminderQuietHoursStatus(syncTimeInputs = true, statusOverride = "", statusState = "") {
  const enabledInput = document.getElementById("reminderQuietHoursEnabled");
  const status = document.getElementById("reminderQuietHoursStatus");
  if (enabledInput) enabledInput.checked = reminderQuietHours.enabled;
  if (syncTimeInputs) {
    setReminderQuietTimeValue("Start", reminderQuietHours.startTime);
    setReminderQuietTimeValue("End", reminderQuietHours.endTime);
  }
  if (status) {
    const quietHoursActive = !!getReminderQuietHoursEndAt();
    const currentStartTime = getReminderQuietTimeValue("Start");
    const currentEndTime = getReminderQuietTimeValue("End");
    const hasUnsavedTimeChanges = currentStartTime !== reminderQuietHours.startTime
      || currentEndTime !== reminderQuietHours.endTime;
    const state = statusState || (
      statusOverride
        ? "error"
        : hasUnsavedTimeChanges
          ? "unsaved"
          : quietHoursActive
            ? "quiet"
            : "saved"
    );
    status.dataset.state = state;
    status.textContent = statusOverride || (
      hasUnsavedTimeChanges
        ? "Unsaved changes"
        : reminderQuietHours.enabled
          ? `Quiet hours ${quietHoursActive ? "active" : "on"} · ${reminderQuietHours.startTime}–${reminderQuietHours.endTime}`
          : "Quiet hours off"
    );
  }
  scheduleReminderQuietHoursStatusUpdate();
}

function getReminderQuietHoursDraftKey(userId) {
  return `lumevine_reminder_quiet_hours_draft_${String(userId || "").trim()}`;
}

function readReminderQuietHoursDraft(userId) {
  if (!userId) return null;
  try {
    const rawDraft = localStorage.getItem(getReminderQuietHoursDraftKey(userId));
    if (!rawDraft) return null;
    const draft = JSON.parse(rawDraft);
    if (
      !isValidReminderQuietTime(draft.startTime)
      || !isValidReminderQuietTime(draft.endTime)
    ) return null;
    return { startTime: draft.startTime, endTime: draft.endTime };
  } catch (err) {
    structuredLog("warn", "reminders.quiet_hours.draft.read", err?.message || String(err), { userId });
    return null;
  }
}

function saveReminderQuietHoursDraft() {
  const userId = auth.currentUser?.uid;
  const startTime = getReminderQuietTimeValue("Start");
  const endTime = getReminderQuietTimeValue("End");
  if (!userId || !isValidReminderQuietTime(startTime) || !isValidReminderQuietTime(endTime)) return;
  try {
    localStorage.setItem(
      getReminderQuietHoursDraftKey(userId),
      JSON.stringify({ startTime, endTime })
    );
  } catch (err) {
    structuredLog("warn", "reminders.quiet_hours.draft.write", err?.message || String(err), { userId });
  }
}

function clearReminderQuietHoursDraft(userId) {
  if (!userId) return;
  try {
    localStorage.removeItem(getReminderQuietHoursDraftKey(userId));
  } catch (err) {
    structuredLog("warn", "reminders.quiet_hours.draft.clear", err?.message || String(err), { userId });
  }
}

function discardReminderQuietHoursDraft() {
  const userId = auth.currentUser?.uid;
  if (!userId) return;
  clearReminderQuietHoursDraft(userId);
  setReminderQuietTimeValue("Start", reminderQuietHours.startTime);
  setReminderQuietTimeValue("End", reminderQuietHours.endTime);
  renderReminderQuietHoursStatus();
}

async function loadReminderQuietHours(userId) {
  reminderQuietHours = { enabled: false, startTime: "22:00", endTime: "08:00" };
  renderReminderQuietHoursStatus();
  try {
    const snapshot = await fsGetDoc(doc(db, "users", userId, "settings", "reminderQuietHours"), "reminderQuietHours");
    if (!isActiveDataLoadUser(userId)) return;
    const data = snapshot.exists ? snapshot.data || {} : {};
    const startTime = isValidReminderQuietTime(data.startTime) ? data.startTime : "22:00";
    const endTime = isValidReminderQuietTime(data.endTime) ? data.endTime : "08:00";
    reminderQuietHours = {
      enabled: data.enabled === true && startTime !== endTime,
      startTime,
      endTime
    };
    const draft = readReminderQuietHoursDraft(userId);
    if (draft) {
      setReminderQuietTimeValue("Start", draft.startTime);
      setReminderQuietTimeValue("End", draft.endTime);
      renderReminderQuietHoursStatus(false);
    } else {
      renderReminderQuietHoursStatus();
    }
  } catch (err) {
    if (!isActiveDataLoadUser(userId)) return;
    notifyFirestoreError(err);
  }
}

async function setReminderQuietHoursEnabled(enabled) {
  const user = auth.currentUser;
  if (!user) {
    renderReminderQuietHoursStatus(false);
    showToast("Please sign in to change Quiet Hours.");
    return;
  }
  if (enabled && reminderQuietHours.startTime === reminderQuietHours.endTime) {
    renderReminderQuietHoursStatus(false, "Choose two different times before enabling Quiet Hours.", "error");
    return;
  }

  const previousEnabled = reminderQuietHours.enabled;
  const nextEnabled = enabled === true;
  reminderQuietHours = { ...reminderQuietHours, enabled: nextEnabled };
  const enabledInput = document.getElementById("reminderQuietHoursEnabled");
  if (enabledInput) enabledInput.disabled = true;
  renderReminderQuietHoursStatus(
    false,
    "Saving Quiet Hours…",
    "saving"
  );
  reminderScheduleReconciliations.forEach((reconcile) => reconcile());
  try {
    await fsSetDoc(
      doc(db, "users", user.uid, "settings", "reminderQuietHours"),
      { enabled: nextEnabled, updatedAt: serverTimestamp() },
      "reminderQuietHours",
      { merge: true }
    );
    if (auth.currentUser?.uid === user.uid) renderReminderQuietHoursStatus(false);
  } catch (err) {
    if (auth.currentUser?.uid === user.uid) {
      reminderQuietHours = { ...reminderQuietHours, enabled: previousEnabled };
      renderReminderQuietHoursStatus(false, "Could not update. Previous setting restored.", "error");
      reminderScheduleReconciliations.forEach((reconcile) => reconcile());
      notifyFirestoreError(err);
    }
  } finally {
    if (enabledInput) enabledInput.disabled = false;
  }
}

async function saveReminderQuietHours() {
  const user = auth.currentUser;
  if (!user) {
    showToast("Please sign in first.");
    return;
  }
  const startTime = getReminderQuietTimeValue("Start");
  const endTime = getReminderQuietTimeValue("End");
  if (!isValidReminderQuietTime(startTime) || !isValidReminderQuietTime(endTime) || startTime === endTime) {
    renderReminderQuietHoursStatus(false, "Choose two different times in 24-hour HH:MM format.", "error");
    return;
  }

  renderReminderQuietHoursStatus(false, "Saving time window…", "saving");
  try {
    await fsSetDoc(
      doc(db, "users", user.uid, "settings", "reminderQuietHours"),
      { startTime, endTime, updatedAt: serverTimestamp() },
      "reminderQuietHours",
      { merge: true }
    );
    if (auth.currentUser?.uid !== user.uid) return;
    reminderQuietHours = { ...reminderQuietHours, startTime, endTime };
    clearReminderQuietHoursDraft(user.uid);
    renderReminderQuietHoursStatus();
    reminderScheduleReconciliations.forEach((reconcile) => reconcile());
  } catch (err) {
    if (auth.currentUser?.uid === user.uid) {
      renderReminderQuietHoursStatus(false, "Could not save. Previous schedule is still active.", "error");
      notifyFirestoreError(err);
    }
  }
}

document.getElementById("reminderQuietHoursEnabled")?.addEventListener("change", (event) => {
  void setReminderQuietHoursEnabled(event.currentTarget.checked);
});

["Start", "End"].forEach((period) => {
  const input = document.getElementById(`reminderQuietHours${period}Time`);
  if (!input) return;
  let activeSegment = "hour";
  let editDigits = "";
  if (!input.dataset.lastValidValue) {
    input.dataset.lastValidValue = isValidReminderQuietTime(input.value) ? input.value : "00:00";
  }

  const selectSegment = (segment) => {
    activeSegment = segment;
    editDigits = "";
    const start = segment === "hour" ? 0 : 3;
    input.setSelectionRange(start, start + 2);
  };
  const getSegmentValue = (segment) => {
    const [hour, minute] = input.value.split(":");
    return segment === "hour" ? hour : minute;
  };
  const setSegmentValue = (segment, value) => {
    const [hour, minute] = input.value.split(":");
    input.value = segment === "hour" ? `${value}:${minute}` : `${hour}:${value}`;
    input.dataset.lastValidValue = input.value;
    saveReminderQuietHoursDraft();
    renderReminderQuietHoursStatus(false);
  };
  const normalizePastedValue = (value) => {
    const match = /^(\d{1,2}):([0-5]\d)$/.exec(value.trim());
    if (!match || Number(match[1]) > 23) return "";
    return `${match[1].padStart(2, "0")}:${match[2]}`;
  };

  input.addEventListener("focus", () => selectSegment("hour"));
  input.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    const bounds = input.getBoundingClientRect();
    const style = getComputedStyle(input);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (context) context.font = style.font;
    const hourAndSeparatorWidth = context?.measureText("00:").width || bounds.width / 2;
    const leftPadding = Number.parseFloat(style.paddingLeft) || 0;
    const segment = event.clientX - bounds.left - leftPadding >= hourAndSeparatorWidth ? "minute" : "hour";
    input.focus({ preventScroll: true });
    selectSegment(segment);
  });
  input.addEventListener("keydown", (event) => {
    const segment = (input.selectionStart || 0) >= 3 ? "minute" : activeSegment;
    const maxValue = segment === "hour" ? 23 : 59;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      selectSegment(activeSegment);
      return;
    }
    if (/^\d$/.test(event.key)) {
      event.preventDefault();
      activeSegment = segment;
      editDigits = `${editDigits}${event.key}`.slice(-2);
      let nextValue = Number(editDigits);
      if (nextValue > maxValue) {
        editDigits = event.key;
        nextValue = Number(event.key);
      }
      setSegmentValue(segment, String(nextValue).padStart(2, "0"));
      if (editDigits.length === 2) {
        if (segment === "hour") {
          selectSegment("minute");
        } else {
          editDigits = "";
          input.setSelectionRange(3, 5);
        }
      } else {
        input.setSelectionRange(segment === "hour" ? 0 : 3, segment === "hour" ? 2 : 5);
      }
      return;
    }

    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      editDigits = "";
      const currentValue = Number(getSegmentValue(segment));
      const delta = event.key === "ArrowUp" ? 1 : -1;
      setSegmentValue(segment, String((currentValue + delta + maxValue + 1) % (maxValue + 1)).padStart(2, "0"));
      selectSegment(segment);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      selectSegment(event.key === "ArrowLeft" ? "hour" : "minute");
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      selectSegment(event.key === "Home" ? "hour" : "minute");
    } else if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      editDigits = "";
      setSegmentValue(segment, "00");
      selectSegment(segment);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
    }
  });
  input.addEventListener("input", () => {
    const normalized = normalizePastedValue(input.value);
    if (!normalized) {
      input.value = input.dataset.lastValidValue || "00:00";
      selectSegment(activeSegment);
      return;
    }
    input.value = normalized;
    input.dataset.lastValidValue = normalized;
    editDigits = "";
    saveReminderQuietHoursDraft();
    renderReminderQuietHoursStatus(false);
  });
  input.addEventListener("paste", (event) => {
    const normalized = normalizePastedValue(event.clipboardData?.getData("text/plain") || "");
    if (!normalized) return;
    event.preventDefault();
    input.value = normalized;
    input.dataset.lastValidValue = normalized;
    editDigits = "";
    saveReminderQuietHoursDraft();
    renderReminderQuietHoursStatus(false);
  });
  input.addEventListener("blur", () => {
    input.value = isValidReminderQuietTime(input.value) ? input.value : input.dataset.lastValidValue || "00:00";
    input.dataset.lastValidValue = input.value;
    editDigits = "";
    saveReminderQuietHoursDraft();
    renderReminderQuietHoursStatus(false);
  });
});

function getReminderSortMs(entry) {
  const createdMs = toDateSafe(entry?.createdAt)?.getTime?.()
    || toDateSafe(entry?.time)?.getTime?.()
    || 0;
  if (createdMs) return createdMs;
  return Number(entry?.targetAtMs) || 0;
}

function formatReminderDurationFromSeconds(totalSeconds) {
  let remaining = Math.max(0, Math.ceil(Number(totalSeconds) || 0));
  if (!remaining) return "0 sec";

  const units = [
    { label: "year", seconds: 365 * 24 * 60 * 60 },
    { label: "month", seconds: 30 * 24 * 60 * 60 },
    { label: "week", seconds: 7 * 24 * 60 * 60 },
    { label: "day", seconds: 24 * 60 * 60 },
    { label: "hr", seconds: 60 * 60 },
    { label: "min", seconds: 60 },
    { label: "sec", seconds: 1 }
  ];

  const parts = [];
  for (const unit of units) {
    if (remaining < unit.seconds) continue;
    const value = Math.floor(remaining / unit.seconds);
    remaining -= value * unit.seconds;
    const suffix = value === 1 ? "" : "s";
    parts.push(`${value} ${unit.label}${suffix}`);
    if (parts.length >= 2) break;
  }

  return parts.length ? parts.join(" ") : "0 sec";
}

function formatReminderDurationFromMinutes(totalMinutes) {
  const safeMinutes = Math.max(0, Number(totalMinutes) || 0);
  return formatReminderDurationFromSeconds(safeMinutes * 60);
}

async function deleteReminderFromAi(userId, query) {
  try {
    const snapshot = await getDocs(collection(db, "users", userId, "reminders"));
    const remindersList = snapshot.docs
      .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
      .sort((a, b) => getReminderSortMs(b) - getReminderSortMs(a));

    if (!remindersList.length) {
      return { ok: false, message: "No reminders found." };
    }

    const trimmedQuery = (query || "").trim();
    let targetReminder = null;

    if (!trimmedQuery) {
      targetReminder = remindersList[0];
    } else if (/^\d+$/.test(trimmedQuery)) {
      const index = Number(trimmedQuery) - 1;
      if (index >= 0 && index < remindersList.length) {
        targetReminder = remindersList[index];
      }
    }

    if (!targetReminder && trimmedQuery) {
      const lowered = trimmedQuery.toLowerCase();
      targetReminder = remindersList.find((entry) => (entry.text || "").toLowerCase().includes(lowered));
    }

    if (!targetReminder) {
      return { ok: false, message: `No reminder matched \"${trimmedQuery}\".` };
    }

    await fsDeleteDoc(doc(db, "users", userId, "reminders", targetReminder.id));
    clearReminderTimer(targetReminder.id);
    await loadReminders(userId);

    return { ok: true, entry: targetReminder };
  } catch (err) {
    notifyFirestoreError(err);
    return { ok: false, message: "Could not delete reminder right now." };
  }
}

function renderReminder(entry, options = {}) {
  const insertAtTop = options.insertAtTop !== false;
  clearStatusState(reminders);
  const li = document.createElement("li");
  li.className = "item-row";

  const label = document.createElement("span");
  label.className = "item-text";
  let reminderTextValue = entry.text || "Reminder";
  const reminderMinutes = Number(entry.minutes) || 0;
  let targetAtMs = Number(entry.targetAtMs) || (getServerNowDate().getTime() + reminderMinutes * 60000);
  let scheduledForAtMs = Number(entry.scheduledForAtMs) || targetAtMs;
  let allowDuringQuietHours = entry.allowDuringQuietHours === true;
  entry.scheduledForAtMs = scheduledForAtMs;
  entry.allowDuringQuietHours = allowDuringQuietHours;
  let secondsRemaining = 0;
  let quietHoursDeferred = entry.quietHoursDeferred === true;
  let quietHoursSnoozeDeferred = quietHoursDeferred && entry.quietHoursSnoozeDeferred === true;
  let shouldPlayOnDue = targetAtMs > getServerNowDate().getTime() || quietHoursDeferred;

  const reminderContent = document.createElement("div");
  reminderContent.className = "reminder-content";
  const actions = document.createElement("div");
  actions.className = "item-actions";
  const quietHoursOption = document.createElement("label");
  quietHoursOption.className = "reminder-quiet-allow";
  quietHoursOption.hidden = true;
  const quietHoursCheckbox = document.createElement("input");
  quietHoursCheckbox.type = "checkbox";
  quietHoursCheckbox.checked = allowDuringQuietHours;
  const quietHoursOptionText = document.createElement("span");
  quietHoursOptionText.textContent = "Allow this reminder during Quiet Hours";
  quietHoursOption.append(quietHoursCheckbox, quietHoursOptionText);

  function renderQuietHoursOption() {
    const nowMs = getServerNowDate().getTime();
    const fallsInQuietHours = !!getReminderQuietHoursEndAt(new Date(scheduledForAtMs));
    quietHoursOption.hidden = !fallsInQuietHours
      || entry.completed === true
      || (targetAtMs <= nowMs && !quietHoursDeferred && !shouldPlayOnDue);
    quietHoursCheckbox.checked = allowDuringQuietHours;
  }

  quietHoursCheckbox.addEventListener("change", () => {
    const user = auth.currentUser;
    if (!user || !entry.id) {
      quietHoursCheckbox.checked = allowDuringQuietHours;
      showToast("Please sign in to change this reminder.");
      return;
    }
    const previousValue = allowDuringQuietHours;
    allowDuringQuietHours = quietHoursCheckbox.checked;
    entry.allowDuringQuietHours = allowDuringQuietHours;
    renderQuietHoursOption();
    reconcileReminderSchedule();
    void fsUpdateDoc(doc(db, "users", user.uid, "reminders", entry.id), {
      allowDuringQuietHours
    }, "reminders").catch((err) => {
      allowDuringQuietHours = previousValue;
      entry.allowDuringQuietHours = previousValue;
      quietHoursCheckbox.checked = previousValue;
      reconcileReminderSchedule();
      notifyFirestoreError(err);
    });
  });

  const editBtn = document.createElement("button");
  editBtn.textContent = "✏️";
  editBtn.onclick = async () => {
    const nextText = await appPrompt("Edit reminder", reminderTextValue, { title: "Edit reminder" });
    if (!nextText || !nextText.trim()) return;

    const user = auth.currentUser;
    const trimmedText = nextText.trim();

    if (user && entry.id) {
      try {
        await fsUpdateDoc(doc(db, "users", user.uid, "reminders", entry.id), {
          text: trimmedText
        }, 'reminders');
      } catch (err) {
        notifyFirestoreError(err);
        return;
      }
    }

    reminderTextValue = trimmedText;
    entry.text = trimmedText;
    renderReminderLabel();
  };

  const deleteBtn = document.createElement("button");
  deleteBtn.className = "remove-entry-btn";
  deleteBtn.textContent = "🗑️";
  deleteBtn.onclick = async () => {
    if (!await appConfirm(`Delete reminder "${reminderTextValue}"?`, { title: "Delete reminder", confirmText: "Delete" })) return;
    const user = auth.currentUser;
    clearReminderTimer(entry.id);
    reminderScheduleReconciliations.delete(entry.id);
    cancelQueuedReminderRelease(entry.id);

    if (user && entry.id) {
      try {
        await fsDeleteDoc(doc(db, "users", user.uid, "reminders", entry.id));
        await updateReminderLimitUI(user.uid);
      } catch (err) {
        notifyFirestoreError(err);
      }
    }
    li.remove();
    scheduleEmptyState(reminders, ".item-row", getRandomEmptyMessage("reminders", "No reminders here yet. Add one if something would be useful to remember."));
    updateClearDataButtonState();

    if (user) {
      await updateReminderLimitUI(user.uid);
    }
  };

  const setLabelText = (secondsLeft) => {
    if (secondsLeft <= 0) {
      label.textContent = `• ${reminderTextValue} – Time's up!`;
      return;
    }
    label.textContent = `• ${reminderTextValue} – ${formatReminderDurationFromSeconds(secondsLeft)} left`;
  };

  function renderReminderLabel() {
    if (quietHoursDeferred) {
      const deferralReason = quietHoursSnoozeDeferred
        ? "(snooze delayed due to quiet hours)"
        : "(quiet hours)";
      label.textContent = `• ${reminderTextValue} – ${formatReminderDurationFromSeconds(secondsRemaining)} left ${deferralReason}`;
      return;
    }
    setLabelText(secondsRemaining);
  }

  function updateQuietDeferralState(nextTargetAtMs, isDeferred, snoozeDeferred = false) {
    const nowMs = getServerNowDate().getTime();
    const nextMinutes = Math.max(0, Math.ceil((nextTargetAtMs - nowMs) / 60000));
    const targetChanged = Math.abs(targetAtMs - nextTargetAtMs) >= 1000;
    const nextSnoozeDeferred = isDeferred && snoozeDeferred === true;
    const deferralChanged = entry.quietHoursDeferred !== isDeferred
      || entry.quietHoursSnoozeDeferred !== nextSnoozeDeferred;
    targetAtMs = nextTargetAtMs;
    entry.targetAtMs = nextTargetAtMs;
    entry.minutes = nextMinutes;
    entry.quietHoursDeferred = isDeferred;
    entry.quietHoursSnoozeDeferred = nextSnoozeDeferred;
    quietHoursDeferred = isDeferred;
    quietHoursSnoozeDeferred = nextSnoozeDeferred;
    if (!entry.id || (!targetChanged && !deferralChanged)) return;
    const user = auth.currentUser;
    if (!user) return;
    void fsUpdateDoc(doc(db, "users", user.uid, "reminders", entry.id), {
      targetAtMs: nextTargetAtMs,
      minutes: nextMinutes,
      scheduledForAtMs,
      quietHoursDeferred: isDeferred,
      quietHoursSnoozeDeferred: nextSnoozeDeferred
    }, "reminders").catch((err) => notifyFirestoreError(err));
  }

  function reconcileReminderSchedule() {
    if (entry.id) clearReminderTimer(entry.id);
    const wasQuietHoursDeferred = quietHoursDeferred;
    renderQuietHoursOption();
    if (quietHoursDeferred) {
      const quietEnd = allowDuringQuietHours
        ? null
        : getReminderQuietHoursEndAt(new Date(scheduledForAtMs));
      const nowMs = getServerNowDate().getTime();
      if (quietEnd && quietEnd.getTime() > nowMs) {
        updateQuietDeferralState(quietEnd.getTime(), true, quietHoursSnoozeDeferred);
      } else {
        shouldPlayOnDue = true;
        updateQuietDeferralState(Math.max(scheduledForAtMs, nowMs), false, false);
      }
    }
    secondsRemaining = Math.max(0, Math.ceil((targetAtMs - getServerNowDate().getTime()) / 1000));
    if (secondsRemaining > 0) {
      renderReminderLabel();
      const timer = setInterval(() => {
        secondsRemaining = Math.max(0, Math.ceil((targetAtMs - getServerNowDate().getTime()) / 1000));
        if (secondsRemaining <= 0) {
          reconcileReminderSchedule();
          return;
        }
        renderReminderLabel();
      }, 1000);
      if (entry.id) reminderIntervals.set(entry.id, timer);
      return;
    }

    const quietEnd = getReminderQuietHoursEndAt();
    if (quietEnd && shouldPlayOnDue && !allowDuringQuietHours) {
      updateQuietDeferralState(quietEnd.getTime(), true, false);
      secondsRemaining = Math.max(0, Math.ceil((targetAtMs - getServerNowDate().getTime()) / 1000));
      renderReminderLabel();
      const timer = setInterval(() => {
        secondsRemaining = Math.max(0, Math.ceil((targetAtMs - getServerNowDate().getTime()) / 1000));
        if (secondsRemaining <= 0) {
          reconcileReminderSchedule();
          return;
        }
        renderReminderLabel();
      }, 1000);
      if (entry.id) reminderIntervals.set(entry.id, timer);
      return;
    }

    const shouldPlayDeferredReminder = quietHoursDeferred || shouldPlayOnDue;
    quietHoursDeferred = false;
    quietHoursSnoozeDeferred = false;
    shouldPlayOnDue = false;
    secondsRemaining = 0;
    renderReminderLabel();
    renderQuietHoursOption();
    if (shouldPlayDeferredReminder) {
      if (entry.quietHoursDeferred === true) updateQuietDeferralState(targetAtMs, false, false);
      queueReminderRelease(entry, () => {
        void playReminderChimeWithAudioDucking(reminderTextValue, entry.id, snoozeReminder);
      }, { waitForDismissal: wasQuietHoursDeferred });
    }
  }

  async function snoozeReminder() {
    const user = auth.currentUser;
    if (!user || !entry.id) return false;
    const nowMs = getServerNowDate().getTime();
    const snoozeTargetAtMs = nowMs + 10 * 60 * 1000;
    const quietEndAtSnooze = getReminderQuietHoursEndAt(new Date(snoozeTargetAtMs));
    const snoozeDelayed = !allowDuringQuietHours && !!quietEndAtSnooze;
    const nextTargetAtMs = snoozeDelayed ? quietEndAtSnooze.getTime() : snoozeTargetAtMs;
    const nextMinutes = Math.max(1, Math.ceil((nextTargetAtMs - nowMs) / 60000));
    try {
      await fsUpdateDoc(doc(db, "users", user.uid, "reminders", entry.id), {
        targetAtMs: nextTargetAtMs,
        scheduledForAtMs: snoozeTargetAtMs,
        minutes: nextMinutes,
        quietHoursDeferred: snoozeDelayed,
        quietHoursSnoozeDeferred: snoozeDelayed
      }, "reminders");
      if (auth.currentUser?.uid !== user.uid) return false;
      targetAtMs = nextTargetAtMs;
      scheduledForAtMs = snoozeTargetAtMs;
      entry.targetAtMs = nextTargetAtMs;
      entry.scheduledForAtMs = snoozeTargetAtMs;
      entry.minutes = nextMinutes;
      entry.quietHoursDeferred = snoozeDelayed;
      entry.quietHoursSnoozeDeferred = snoozeDelayed;
      quietHoursDeferred = snoozeDelayed;
      quietHoursSnoozeDeferred = snoozeDelayed;
      shouldPlayOnDue = true;
      reconcileReminderSchedule();
      return true;
    } catch (err) {
      notifyFirestoreError(err);
      return false;
    }
  }

  if (entry.id) reminderScheduleReconciliations.set(entry.id, reconcileReminderSchedule);
  reconcileReminderSchedule();

  reminderContent.append(label, quietHoursOption);
  actions.append(editBtn, deleteBtn);
  li.append(reminderContent, actions);
  if (insertAtTop && reminders.firstChild) {
    reminders.insertBefore(li, reminders.firstChild);
  } else {
    reminders.appendChild(li);
  }
}

async function loadReminders(userId) {
  reminders.innerHTML = "";
  clearAllReminderTimers();
  await loadReminderQuietHours(userId);

  try {
    const snapshot = await getDocs(collection(db, "users", userId, "reminders"));
    if (!isActiveDataLoadUser(userId)) return;
    const docs = snapshot.docs
      .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
      .sort((a, b) => getReminderSortMs(b) - getReminderSortMs(a));

    docs.forEach((entry) => renderReminder(entry, { insertAtTop: false }));
    if (!docs.length) {
      setEmptyState(reminders, getRandomEmptyMessage("reminders", "No reminders here yet. Add one if something would be useful to remember."));
    }
    await updateReminderLimitUI(userId);
    updateClearDataButtonState();
  } catch (err) {
    if (!isActiveDataLoadUser(userId)) return;
    setEmptyState(reminders, getRandomEmptyMessage("reminders", "No reminders here yet. Add one if something would be useful to remember."));
    notifyFirestoreError(err);
  }
}

async function addReminder() {
  if (reminderSubmitting) return;
  const user = auth.currentUser;
  if (!user) {
    showToast("Please sign in first.");
    return;
  }

  const t = reminderText.value.trim();
  const rawAmount = getReminderAmountInputValue();
  const rawUnit = String(reminderUnit?.value || "minute");
  const m = parseDurationToMinutes(rawAmount, rawUnit);
  clearReminderInputError();
  if (!t) return;
  if (rawAmount < 1 || m <= 0) {
    setReminderInputError("Reminder time must be at least 1 unit.");
    showToast("Reminder time must be at least 1 unit.");
    return;
  }

  if (t.length > REMINDER_MAX_TEXT_LENGTH) {
    showToast(`Reminder text is too long. Maximum is ${REMINDER_MAX_TEXT_LENGTH} characters.`);
    return;
  }

  if (m > REMINDER_MAX_MINUTES) {
    showToast(`Reminder time is too high. Maximum is ${formatReminderDurationFromMinutes(REMINDER_MAX_MINUTES)}.`);
    return;
  }

  reminderSubmitting = true;
  if (reminderSetBtn) reminderSetBtn.disabled = true;
  reminderText.value = "";
  if (reminderMinutes) reminderMinutes.value = "";
  let reminderSaved = false;

  try {
    await ensureDailyUsageCurrent(user.uid, { skipReminderRefresh: true });

    const quotaResult = await reserveDailyQuota(user.uid, "reminderCount", REMINDER_DAILY_LIMIT);
    if (!quotaResult.ok) {
      if (!reminderText.value) reminderText.value = t;
      if (reminderMinutes && !reminderMinutes.value) reminderMinutes.value = String(rawAmount);
      if (quotaResult.error) {
        await updateReminderLimitUI(user.uid);
        return;
      }
      showToast(buildDailyLimitCountdownMessage(`You’ve reached today’s reminder limit (${REMINDER_DAILY_LIMIT}/day)`));
      await updateReminderLimitUI(user.uid);
      return;
    }

    const targetAtMs = getServerNowDate().getTime() + (m * 60 * 1000);

    try {
      const ref = await addDoc(collection(db, "users", user.uid, "reminders"), {
        text: t,
        minutes: m,
        amount: Number(rawAmount),
        unit: normalizeReminderUnitValue(rawUnit),
        targetAtMs,
        scheduledForAtMs: targetAtMs,
        allowDuringQuietHours: false,
        createdAt: serverTimestamp()
      });
      reminderSaved = true;

      renderReminder({
        id: ref.id,
        text: t,
        minutes: m,
        targetAtMs,
        scheduledForAtMs: targetAtMs,
        allowDuringQuietHours: false
      }, { insertAtTop: true });
      const reminderMsg = pickNonRepeatingVariant(AI_REMINDER_ADDED_POOL, 'reminder_set')
        .replaceAll('{text}', t)
        .replaceAll('{minutes}', formatReminderAmountAndUnit(rawAmount, rawUnit))
        .replaceAll('{unit}', normalizeReminderUnitValue(rawUnit));
      showToast(reminderMsg);
      await trimCollectionToMaxEntries(user.uid, "reminders", MAX_REMINDER_ENTRIES, (entry) => {
        return Number(entry.targetAtMs) || toDateSafe(entry.createdAt)?.getTime?.() || 0;
      });
      await updateReminderLimitUI(user.uid);
      updateClearDataButtonState();
    } catch (err) {
      if (!reminderSaved) {
        if (!reminderText.value) reminderText.value = t;
        if (reminderMinutes && !reminderMinutes.value) reminderMinutes.value = String(rawAmount);
        await rollbackDailyQuota(user.uid, "reminderCount");
      }
      notifyFirestoreError(err);
    }
  } catch (err) {
    if (!reminderSaved) {
      if (!reminderText.value) reminderText.value = t;
      if (reminderMinutes && !reminderMinutes.value) reminderMinutes.value = String(rawAmount);
    }
    notifyFirestoreError(err);
  } finally {
    reminderSubmitting = false;
    await updateReminderLimitUI(user.uid);
  }
}

// Tasks
const TASK_SCHEDULE_MAX_DAYS_AHEAD = 2;
let taskScheduleRolloverTimerId = null;

function getLocalDateKey(dateValue) {
  const date = toDateSafe(dateValue);
  if (!date || Number.isNaN(date.getTime())) return null;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeTaskScheduleDateKey(value) {
  const match = String(value || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day, 12);
  return parsed.getFullYear() === year
    && parsed.getMonth() === month - 1
    && parsed.getDate() === day
    ? `${match[1]}-${match[2]}-${match[3]}`
    : null;
}

function getTaskScheduledDateKey(entry) {
  return normalizeTaskScheduleDateKey(entry?.scheduledDateKey);
}

function getTaskDateKey(entry) {
  return getTaskScheduledDateKey(entry) || dateToKey(entry?.time);
}

function getTaskAnalyticsDate(entry) {
  const taskDateKey = getTaskDateKey(entry);
  if (!taskDateKey) return toDateSafe(entry?.time);
  const [year, month, day] = taskDateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function isTaskScheduledForFutureDate(entry, todayKey = getLocalDateKey(new Date())) {
  const scheduledDateKey = getTaskScheduledDateKey(entry);
  return !!scheduledDateKey && !!todayKey && scheduledDateKey > todayKey;
}

function getTaskEntriesAvailableToday() {
  return taskEntries.filter((entry) => !isTaskScheduledForFutureDate(entry));
}

function getTaskScheduleChoices() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Array.from({ length: TASK_SCHEDULE_MAX_DAYS_AHEAD }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() + index + 1);
    return {
      date,
      dateKey: getLocalDateKey(date),
      offset: index + 1
    };
  });
}

function getTaskScheduleDateLabel(dateKey) {
  const scheduledDateKey = normalizeTaskScheduleDateKey(dateKey);
  if (!scheduledDateKey) return "Scheduled";
  const todayKey = getLocalDateKey(new Date());
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowKey = getLocalDateKey(tomorrow);
  if (scheduledDateKey === todayKey) return "Today";
  if (scheduledDateKey === tomorrowKey) return "Tomorrow";
  const [year, month, day] = scheduledDateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12);
  return date.toLocaleDateString(undefined, { weekday: "long" });
}

function getVisibleTaskEntries() {
  const todayKey = getTodayKey();
  return taskEntries.filter((entry) => {
    if (getTaskScheduledDateKey(entry)) return true;
    const taskDateKey = dateToKey(entry?.time);
    return taskDateKey === todayKey || !taskDateKey;
  });
}

function scheduleTaskScheduleRollover() {
  if (taskScheduleRolloverTimerId) clearTimeout(taskScheduleRolloverTimerId);
  const now = new Date();
  const nextMidnight = new Date(now);
  nextMidnight.setHours(24, 0, 0, 100);
  taskScheduleRolloverTimerId = setTimeout(() => {
    renderTaskList();
    updateInsights();
    updateWellnessScore();
    updateTaskLimitUI();
    scheduleTaskScheduleRollover();
  }, Math.max(1000, nextMidnight.getTime() - now.getTime()));
}

function renderTaskScheduleChoices(taskText) {
  const modal = document.getElementById("taskScheduleModal");
  const summary = document.getElementById("taskScheduleSummary");
  const tomorrowDate = document.getElementById("taskScheduleTomorrowDate");
  const followingLabel = document.getElementById("taskScheduleFollowingLabel");
  const followingDate = document.getElementById("taskScheduleFollowingDate");
  const choices = getTaskScheduleChoices();
  if (!modal || choices.length !== TASK_SCHEDULE_MAX_DAYS_AHEAD) return false;

  const [tomorrow, following] = choices;
  const dateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
  if (summary) {
    summary.textContent = `"${taskText}" will appear in light grey and stay out of today's task counts until its scheduled day.`;
  }
  if (tomorrowDate) tomorrowDate.textContent = dateFormat.format(tomorrow.date);
  if (followingLabel) {
    followingLabel.textContent = following.date.toLocaleDateString(undefined, { weekday: "long" });
  }
  if (followingDate) followingDate.textContent = dateFormat.format(following.date);
  const options = modal.querySelectorAll('input[name="taskScheduleDate"]');
  options.forEach((option, index) => {
    option.value = choices[index].dateKey;
    option.checked = index === 0;
  });
  return true;
}

function openTaskScheduleModal() {
  if (taskSubmitting) return;
  const taskText = String(task?.value || "").trim();
  if (!taskText) {
    showToast("Add a task first, then choose when to schedule it.");
    task?.focus();
    return;
  }
  const modal = document.getElementById("taskScheduleModal");
  if (!modal || !renderTaskScheduleChoices(taskText)) return;
  modal.style.display = "flex";
  modal.setAttribute("aria-hidden", "false");
  schedulePopupScrollLockSync();
  modal.querySelector('input[name="taskScheduleDate"]')?.focus({ preventScroll: true });
}

function closeTaskScheduleModal(event) {
  const modal = document.getElementById("taskScheduleModal");
  if (!modal || (event && event.target !== modal)) return;
  modal.style.display = "none";
  modal.setAttribute("aria-hidden", "true");
  schedulePopupScrollLockSync();
  document.getElementById("taskScheduleBtn")?.focus({ preventScroll: true });
}

async function confirmTaskSchedule() {
  const modal = document.getElementById("taskScheduleModal");
  const selectedDateKey = normalizeTaskScheduleDateKey(
    modal?.querySelector('input[name="taskScheduleDate"]:checked')?.value
  );
  const allowedDateKeys = new Set(getTaskScheduleChoices().map((choice) => choice.dateKey));
  if (!selectedDateKey || !allowedDateKeys.has(selectedDateKey)) {
    showToast("Choose one of the available days to schedule this task.");
    return;
  }
  if (!String(task?.value || "").trim()) {
    closeTaskScheduleModal();
    showToast("Add a task first, then choose when to schedule it.");
    task?.focus();
    return;
  }
  closeTaskScheduleModal();
  try {
    await addTask({ scheduledDateKey: selectedDateKey });
  } catch (err) {
    notifyFirestoreError(err);
  }
}

document.getElementById("taskScheduleModal")?.addEventListener("keydown", (event) => {
  const modal = event.currentTarget;
  if (event.key === "Escape") {
    event.preventDefault();
    closeTaskScheduleModal();
    return;
  }
  if (event.key !== "Tab") return;
  const focusable = Array.from(modal.querySelectorAll('button:not(:disabled), input:not(:disabled)'))
    .filter((element) => element.getClientRects().length > 0);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});

function getTaskSortTimestamp(entry) {
  const completedAtMs = toDateSafe(entry?.completedAt)?.getTime?.() || 0;
  const createdAtMs = toDateSafe(entry?.time)?.getTime?.() || 0;
  return completedAtMs || createdAtMs || 0;
}

function sortTasksForDisplay(entries = []) {
  return [...entries].sort((a, b) => {
    const aUpcoming = isTaskScheduledForFutureDate(a);
    const bUpcoming = isTaskScheduledForFutureDate(b);
    if (aUpcoming !== bUpcoming) return aUpcoming ? 1 : -1;
    if (aUpcoming && bUpcoming) {
      const dateDifference = String(getTaskScheduledDateKey(a) || "")
        .localeCompare(String(getTaskScheduledDateKey(b) || ""));
      if (dateDifference) return dateDifference;
    }
    const aCompleted = !!a?.completed;
    const bCompleted = !!b?.completed;
    if (aCompleted !== bCompleted) return aCompleted ? 1 : -1;
    return getTaskSortTimestamp(b) - getTaskSortTimestamp(a);
  });
}

function getTodayTaskEntries() {
  const todayKey = getTodayKey();
  const localTodayKey = getLocalDateKey(new Date());
  return taskEntries.filter((entry) => {
    const scheduledDateKey = getTaskScheduledDateKey(entry);
    if (scheduledDateKey) return !!localTodayKey && scheduledDateKey <= localTodayKey;
    const taskDateKey = dateToKey(entry?.time);
    return taskDateKey === todayKey || !taskDateKey;
  });
}

function renderTaskList() {
  if (!taskList) return;
  taskList.innerHTML = "";
  const sortedTasks = sortTasksForDisplay(getVisibleTaskEntries());
  if (!sortedTasks.length) {
    setEmptyState(taskList, "Your list is clear for now. Add a task whenever you are ready.");
    return;
  }
  sortedTasks.forEach((entry) => renderTask(entry, { insertAtTop: false }));
}

function renderTask(entry, options = {}) {
  const insertAtTop = options.insertAtTop !== false;
  clearStatusState(taskList);
  const li = document.createElement("li");
  li.className = "item-row";
  li.dataset.taskId = String(entry.id || "");
  const isPending = String(entry.id || "").startsWith("pending-");
  const scheduledDateKey = getTaskScheduledDateKey(entry);
  const isUpcoming = isTaskScheduledForFutureDate(entry);
  if (isUpcoming) li.classList.add("task-scheduled-upcoming");
  const span = document.createElement("span");
  span.className = "item-text";
  const scheduleLabels = [
    entry.scheduleLabel,
    scheduledDateKey ? getTaskScheduleDateLabel(scheduledDateKey) : ""
  ].filter(Boolean);
  const taskText = entry.text || "Task";
  span.textContent = scheduleLabels.length
    ? `${taskText} · ${scheduleLabels.join(" · ")}`
    : taskText;
  if (scheduleLabels.length) span.title = `Scheduled for ${scheduleLabels.join(", ")}`;
  if (entry.completed) span.classList.add("task-done");

  const actions = document.createElement("div");
  actions.className = "item-actions";

  const toggleBtn = document.createElement("button");
  toggleBtn.textContent = entry.completed ? "✅" : "⬜";
  toggleBtn.title = isUpcoming ? `Available ${getTaskScheduleDateLabel(scheduledDateKey)}` : "Toggle complete";
  toggleBtn.setAttribute("aria-label", toggleBtn.title);
  toggleBtn.disabled = isPending || isUpcoming;
  toggleBtn.onclick = async () => {
    const previousCompleted = entry.completed;
    const previousCompletedAt = entry.completedAt;
    const recoveryBonusEligible = !entry.completed && isBurnoutRecoveryBonusEligible();
    entry.completed = !entry.completed;
    entry.completedAt = entry.completed ? getServerNowDate() : null;
    span.classList.toggle("task-done", entry.completed);
    toggleBtn.textContent = entry.completed ? "✅" : "⬜";

    const listIndex = taskEntries.findIndex((taskItem) => taskItem.id === entry.id);
    if (listIndex >= 0) {
      taskEntries[listIndex].completed = entry.completed;
      taskEntries[listIndex].completedAt = entry.completedAt;
    }
    renderTaskList();
    updateInsights();

    const user = auth.currentUser;
    if (!user || !entry.id) return;
    try {
      await fsUpdateDoc(doc(db, "users", user.uid, "tasks", entry.id), {
        completed: entry.completed,
        completedAt: entry.completed ? serverTimestamp() : null
      }, 'tasks');
    } catch (err) {
      entry.completed = previousCompleted;
      entry.completedAt = previousCompletedAt;
      const currentIndex = taskEntries.findIndex((taskItem) => taskItem.id === entry.id);
      if (currentIndex >= 0) {
        taskEntries[currentIndex].completed = previousCompleted;
        taskEntries[currentIndex].completedAt = previousCompletedAt;
      }
      renderTaskList();
      updateInsights();
      updateWellnessScore();
      updateCrashPreventionUI();
      notifyFirestoreError(err);
      return;
    }

    try {
      if (entry.completed) {
        await rememberCompletedTaskForWellness(user.uid, entry.id);
        await awardBurnoutRecoveryBonus(user.uid, recoveryBonusEligible);
      } else {
        await forgetCompletedTaskForWellness(user.uid, entry.id);
      }
      updateWellnessScore();
      updateCrashPreventionUI();
    } catch (err) {
      notifyFirestoreError(err);
    }
  };

  const editBtn = document.createElement("button");
  editBtn.textContent = "✏️";
  editBtn.disabled = isPending;
  editBtn.onclick = async () => {
    const newText = await appPrompt("Edit task", entry.text, { title: "Edit task" });
    if (!newText || !newText.trim()) return;
    const previousText = entry.text;
    entry.text = newText.trim();
    span.textContent = scheduleLabels.length
      ? `${entry.text} · ${scheduleLabels.join(" · ")}`
      : entry.text;

    const user = auth.currentUser;
    if (!user || !entry.id) return;
    try {
      await fsUpdateDoc(doc(db, "users", user.uid, "tasks", entry.id), { text: newText.trim() }, 'tasks');
    } catch (err) {
      entry.text = previousText;
      span.textContent = scheduleLabels.length
        ? `${entry.text} · ${scheduleLabels.join(" · ")}`
        : entry.text;
      notifyFirestoreError(err);
    }
  };

  const deleteBtn = document.createElement("button");
  deleteBtn.classList.add("remove-entry-btn");
  deleteBtn.textContent = "🗑️";
  deleteBtn.disabled = isPending;
  deleteBtn.onclick = async () => {
    if (!await appConfirm(`Delete task "${entry.text || "Task"}"?`, { title: "Delete task", confirmText: "Delete" })) return;
    const user = auth.currentUser;
    if (!user || !entry.id) {
      const fallbackIndex = taskEntries.findIndex((taskItem) => taskItem.id === entry.id);
      if (fallbackIndex >= 0) taskEntries.splice(fallbackIndex, 1);
      renderTaskList();
      updateInsights();
      updateTaskLimitUI();
      return;
    }
    try {
      if (entry.completed) {
        await rememberCompletedTaskForWellness(user.uid, entry.id);
      }
      await fsDeleteDoc(doc(db, "users", user.uid, "tasks", entry.id));
      const listIndex = taskEntries.findIndex((taskItem) => taskItem.id === entry.id);
      if (listIndex >= 0) taskEntries.splice(listIndex, 1);
      renderTaskList();
      updateInsights();
      updateWellnessScore();
      updateCrashPreventionUI();
      updateTaskLimitUI();
    } catch (err) {
      notifyFirestoreError(err);
    }
  };

  actions.append(toggleBtn, editBtn, deleteBtn);
  li.append(span, actions);
  if (insertAtTop && taskList.firstChild) {
    taskList.insertBefore(li, taskList.firstChild);
  } else {
    taskList.appendChild(li);
  }
}

async function loadTasks(userId) {
  taskList.innerHTML = "";
  taskEntries.length = 0;
  try {
    await loadWellnessTaskCompletionCache(userId);
    const snapshot = await getDocs(collection(db, "users", userId, "tasks"));
    if (!isActiveDataLoadUser(userId)) return;
    const docs = snapshot.docs
      .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
      .sort((a, b) => {
        const aTime = a.time?.toMillis?.() ?? new Date(a.time || 0).getTime();
        const bTime = b.time?.toMillis?.() ?? new Date(b.time || 0).getTime();
        return bTime - aTime;
      });
    docs.forEach((entry) => {
      const scheduledDateKey = normalizeTaskScheduleDateKey(entry.scheduledDateKey);
      const normalized = {
        ...entry,
        ...(scheduledDateKey ? { scheduledDateKey } : {}),
        completed: !!entry.completed,
        completedAt: toDateSafe(entry.completedAt)
      };
      if (!scheduledDateKey) delete normalized.scheduledDateKey;
      taskEntries.push(normalized);
    });

    const activeTaskIds = new Set(taskEntries.map((entry) => String(entry.id || "").trim()).filter(Boolean));
    const activeCompletedIds = new Set(
      taskEntries
        .filter((entry) => !!entry.completed)
        .map((entry) => String(entry.id || "").trim())
        .filter(Boolean)
    );
    const reconciledIds = [...new Set(
      wellnessTaskCompletionCache.completedTaskIds.filter((id) => !activeTaskIds.has(id) || activeCompletedIds.has(id))
    )];
    if (reconciledIds.join("|") !== wellnessTaskCompletionCache.completedTaskIds.join("|")) {
      wellnessTaskCompletionCache.completedTaskIds = reconciledIds;
      await saveWellnessTaskCompletionCache(userId);
    }

    renderTaskList();
    scheduleTaskScheduleRollover();
    updateTaskLimitUI();
    updateInsights();
    updateWellnessScore();
  } catch (err) {
    if (!isActiveDataLoadUser(userId)) return;
    setEmptyState(taskList, getRandomEmptyMessage("tasks", "Your list is clear for now. Add a task whenever you are ready."));
    notifyFirestoreError(err);
  }
}

async function addTask(options = {}){
  if (taskSubmitting) return;
  const user = auth.currentUser;
  if (!user) {
    showToast("Please sign in first.");
    return;
  }

  const t=task.value.trim();
  if(!t)return;
  const schedule = options?.schedule || null;
  const requestedScheduleDateKey = options?.scheduledDateKey == null
    ? null
    : normalizeTaskScheduleDateKey(options.scheduledDateKey);
  const allowedScheduleDateKeys = new Set(getTaskScheduleChoices().map((choice) => choice.dateKey));
  if (options?.scheduledDateKey != null
    && (!requestedScheduleDateKey || !allowedScheduleDateKeys.has(requestedScheduleDateKey))) {
    showToast("Tasks can only be scheduled for one of the next two days.");
    return;
  }

  taskSubmitting = true;
  if (taskAddBtn) taskAddBtn.disabled = true;
  const optimisticTask = {
    id: `pending-${Date.now()}`,
    text: t,
    completed: false,
    completedAt: null,
    time: getServerNowDate(),
    ...(schedule ? {
      scheduledStartAtMs: schedule.startAtMs,
      scheduledEndAtMs: schedule.endAtMs,
      scheduleLabel: schedule.label
    } : {}),
    ...(requestedScheduleDateKey ? { scheduledDateKey: requestedScheduleDateKey } : {})
  };
  const removeOptimisticTask = () => {
    const optimisticIndex = taskEntries.indexOf(optimisticTask);
    if (optimisticIndex >= 0) taskEntries.splice(optimisticIndex, 1);
    renderTaskList();
    updateInsights();
    updateWellnessScore();
  };
  task.value = "";
  taskEntries.push(optimisticTask);
  renderTaskList();
  updateInsights();
  updateWellnessScore();
  showToast("Saving task...", { duration: 600000 });

  let taskSaved = false;
  try {
    await ensureDailyUsageCurrent(user.uid, { skipReminderRefresh: true });

    const quotaResult = await reserveDailyQuota(user.uid, "taskCount", TASK_DAILY_LIMIT);
    if (!quotaResult.ok) {
      removeOptimisticTask();
      if (!task.value) task.value = t;
      if (quotaResult.error) {
        updateTaskLimitUI();
        return;
      }
      showToast(buildDailyLimitCountdownMessage(`You’ve reached today’s task limit (${TASK_DAILY_LIMIT}/day)`));
      updateTaskLimitUI();
      return;
    }

    let ref;
    try {
      ref = await addDoc(collection(db, "users", user.uid, "tasks"), {
        text: t,
        completed: false,
        completedAt: null,
        time: serverTimestamp(),
        ...(schedule ? {
          scheduledStartAtMs: schedule.startAtMs,
          scheduledEndAtMs: schedule.endAtMs,
          scheduleLabel: schedule.label
        } : {}),
        ...(requestedScheduleDateKey ? { scheduledDateKey: requestedScheduleDateKey } : {})
      });
      taskSaved = true;
    } catch (err) {
      removeOptimisticTask();
      if (!task.value) task.value = t;
      await rollbackDailyQuota(user.uid, "taskCount");
      notifyFirestoreError(err);
      return;
    }

    optimisticTask.id = ref.id;
    renderTaskList();
    scheduleTaskScheduleRollover();
    const taskMsg = pickNonRepeatingVariant(AI_TASK_ADDED_POOL, 'task_added').replaceAll('{task}', t);
    showToast(taskMsg);
    updateInsights();
    updateWellnessScore();
    try {
      await trimCollectionToMaxEntries(user.uid, "tasks", MAX_TASK_ENTRIES, (entry) => toDateSafe(entry.time)?.getTime?.() || 0);
    } catch (err) {
      notifyFirestoreError(err);
    }
    updateTaskLimitUI();
  } catch (err) {
    if (!taskSaved) {
      removeOptimisticTask();
      if (!task.value) task.value = t;
    }
    notifyFirestoreError(err);
  } finally {
    taskSubmitting = false;
    updateTaskLimitUI();
  }
}

// Finance
function calculateFinance(){
  const cost = Math.max(0, parseFloat(gCost.value) || 0);
  const months = Math.max(1, parseFloat(gMonths.value) || 1);
  const buf = Math.max(0, parseFloat(buffer.value) || 0);
  const currency = FINANCE_CURRENCY_OPTIONS[gCurrency?.value] || FINANCE_CURRENCY_OPTIONS.usd;

  const baseTotal = cost * months;
  const bufferAmount = baseTotal * (buf / 100);
  const total = baseTotal + bufferAmount;
  const monthly = total / months;
  const weekly = monthly / 4.345;
  const daily = monthly / 30.437;
  const weeklyBase = cost / 4.345;
  const shoppingTrips = Math.max(1, Math.round(months * 4.345));

  financeResult.innerHTML = `
    <span class="finance-result-total">Plan total <strong>${currency.symbol}${total.toFixed(0)}</strong> <small>over ${months} month${months === 1 ? "" : "s"}</small></span>
    <span>Monthly <strong>${currency.symbol}${monthly.toFixed(0)}</strong></span>
    <span>Weekly target <strong>${currency.symbol}${weekly.toFixed(0)}</strong></span>
    <span>Daily guide <strong>${currency.symbol}${daily.toFixed(0)}</strong></span>
    <span>About <strong>${currency.symbol}${weeklyBase.toFixed(0)}</strong> per shop before buffer</span>
    <span>${buf > 0 ? `Buffer (${buf}%) <strong>${currency.symbol}${bufferAmount.toFixed(0)}</strong>` : "No flexible buffer added."}</span>
    <span><strong>${shoppingTrips}</strong> weekly shopping trips across the plan</span>
  `;
}

function getSpotifyPlaylistEmbedUrl(playlistId) {
  const safePlaylistId = String(playlistId || DEFAULT_SPOTIFY_PLAYLIST_ID).trim();
  return `https://open.spotify.com/embed/playlist/${encodeURIComponent(safePlaylistId)}?utm_source=generator&theme=0`;
}

function updateSpotifyPlaylistUI() {
  const resetButton = document.getElementById("spotifyPlaylistResetBtn");
  const saveButton = document.getElementById("spotifyPlaylistSaveBtn");
  const status = document.getElementById("spotifyPlaylistStatus");
  const isDefault = currentSpotifyPlaylistId === DEFAULT_SPOTIFY_PLAYLIST_ID;
  if (resetButton) resetButton.disabled = isDefault || spotifyPlaylistSaveInFlight;
  if (saveButton) saveButton.disabled = spotifyPlaylistSaveInFlight;
  if (status) {
    status.textContent = spotifyPlaylistLoadMessage || (isDefault
      ? "Playing Mood Booster by Spotify."
      : "Playing your saved Spotify playlist.");
  }
}

function setSpotifyPlaylistLoadMessage(message = "") {
  spotifyPlaylistLoadMessage = String(message || "");
  updateSpotifyPlaylistUI();
}

function setSpotifyPlaylistId(playlistId) {
  currentSpotifyPlaylistId = String(playlistId || DEFAULT_SPOTIFY_PLAYLIST_ID).trim()
    || DEFAULT_SPOTIFY_PLAYLIST_ID;
  const frame = document.getElementById("wellnessMusicFrame");
  if (frame) frame.src = getSpotifyPlaylistEmbedUrl(currentSpotifyPlaylistId);
  updateSpotifyPlaylistUI();
  updateClearDataButtonState();
}

function parseSpotifyPlaylistId(value) {
  const input = String(value || "").trim();
  if (/^[A-Za-z0-9]{22}$/.test(input)) return input;
  const uriMatch = input.match(/^spotify:playlist:([A-Za-z0-9]{22})$/i);
  if (uriMatch) return uriMatch[1];

  try {
    const url = new URL(input);
    if (url.hostname !== "open.spotify.com") return "";
    const segments = url.pathname.split("/").filter(Boolean);
    const playlistIndex = segments.indexOf("playlist");
    const playlistId = playlistIndex >= 0 ? segments[playlistIndex + 1] : "";
    return /^[A-Za-z0-9]{22}$/.test(playlistId || "") ? playlistId : "";
  } catch (_) {
    return "";
  }
}

function setSpotifyPlaylistError(message = "") {
  const error = document.getElementById("spotifyPlaylistError");
  if (!error) return;
  error.textContent = String(message || "");
  error.hidden = !message;
  error.style.display = message ? "block" : "none";
}

async function loadSpotifyPlaylist(userId) {
  const safeUserId = String(userId || "").trim();
  if (!safeUserId) return;
  const pendingSave = spotifyPlaylistSaveCompletion;
  if (spotifyPlaylistSaveInFlight && spotifyPlaylistSaveUserId === safeUserId && pendingSave) {
    void pendingSave.then(() => {
      if (auth.currentUser?.uid === safeUserId) void loadSpotifyPlaylist(safeUserId);
    });
    return;
  }
  if (auth.currentUser?.uid !== safeUserId) return;
  const requestSequence = ++spotifyPlaylistLoadSequence;
  setSpotifyPlaylistLoadMessage("Checking your saved playlist…");
  setSpotifyPlaylistId(DEFAULT_SPOTIFY_PLAYLIST_ID);

  try {
    const settingRef = doc(db, "users", safeUserId, "settings", "spotifyPlaylist");
    let settingSnapshot = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        settingSnapshot = await getDocFromServer(settingRef);
        break;
      } catch (err) {
        const code = String(err?.code || "").toLowerCase();
        const canRetry = ["unavailable", "deadline-exceeded", "unauthenticated", "network-request-failed"]
          .some((retryableCode) => code.includes(retryableCode));
        if (!canRetry || attempt === 2) throw err;
        await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
        if (requestSequence !== spotifyPlaylistLoadSequence || auth.currentUser?.uid !== safeUserId) return;
      }
    }
    if (
      requestSequence !== spotifyPlaylistLoadSequence
      || auth.currentUser?.uid !== safeUserId
    ) return;
    if (!settingSnapshot?.exists()) {
      structuredLog("warn", "spotify.playlist.not_found", "No saved playlist setting exists for this account", { userId: safeUserId });
      setSpotifyPlaylistLoadMessage("No custom playlist is saved to this account.");
      return;
    }

    const settingData = settingSnapshot.data();
    const validation = validateSchema("spotifyPlaylist", settingData);
    if (!validation.ok) {
      structuredLog("warn", "spotify.playlist.invalid_document", validation.errors.join("; "), { userId: safeUserId });
    }
    const playlistId = parseSpotifyPlaylistId(settingData?.playlistId);
    if (!playlistId) {
      structuredLog("warn", "spotify.playlist.invalid_saved_value", "Saved playlist setting is not a valid Spotify playlist ID", { userId: safeUserId });
      setSpotifyPlaylistLoadMessage("The saved playlist setting is invalid. Save the playlist again.");
      showToast("Your saved Spotify playlist could not be opened. Check the playlist link and save it again.");
      return;
    }
    setSpotifyPlaylistLoadMessage("");
    setSpotifyPlaylistId(playlistId);
  } catch (err) {
    if (requestSequence !== spotifyPlaylistLoadSequence || auth.currentUser?.uid !== safeUserId) return;
    structuredLog("warn", "spotify.playlist.load", err?.message || String(err), { userId: safeUserId });
    setSpotifyPlaylistLoadMessage("Could not load your saved playlist from Firebase.");
    showToast("Your Spotify playlist could not be loaded from your account. Check your connection and try again.");
  }
}

function openSpotifyPlaylistModal() {
  if (!auth.currentUser?.uid) {
    showToast("Please sign in to save a Spotify playlist.");
    return;
  }
  const modal = document.getElementById("spotifyPlaylistModal");
  const input = document.getElementById("spotifyPlaylistInput");
  if (!modal) return;
  setSpotifyPlaylistError("");
  if (input) input.value = "";
  modal.style.display = "flex";
  modal.setAttribute("aria-hidden", "false");
  input?.focus();
}

function closeSpotifyPlaylistModal(event, force = false) {
  const modal = document.getElementById("spotifyPlaylistModal");
  if (!modal || (!force && event && event.target !== modal)) return;
  modal.style.display = "none";
  modal.setAttribute("aria-hidden", "true");
  setSpotifyPlaylistError("");
}

async function saveSpotifyPlaylist() {
  if (spotifyPlaylistSaveInFlight) return;
  const user = auth.currentUser;
  if (!user?.uid) {
    setSpotifyPlaylistError("Please sign in before saving a playlist.");
    return;
  }

  const input = document.getElementById("spotifyPlaylistInput");
  const playlistId = parseSpotifyPlaylistId(input?.value);
  if (!playlistId) {
    setSpotifyPlaylistError("Enter a Spotify playlist link, playlist URI, or 22-character playlist ID.");
    input?.focus();
    return;
  }

  const saveButton = document.getElementById("spotifyPlaylistSaveBtn");
  let resolveSaveCompletion;
  const saveCompletion = new Promise((resolve) => {
    resolveSaveCompletion = resolve;
  });
  spotifyPlaylistSaveCompletion = saveCompletion;
  spotifyPlaylistSaveUserId = user.uid;
  spotifyPlaylistLoadSequence += 1;
  spotifyPlaylistSaveInFlight = true;
  if (saveButton) saveButton.disabled = true;
  updateSpotifyPlaylistUI();
  setSpotifyPlaylistError("");
  try {
    const playlistSettingRef = doc(db, "users", user.uid, "settings", "spotifyPlaylist");
    await setDoc(playlistSettingRef, {
      playlistId,
      updatedAt: serverTimestamp()
    }, { merge: true });
    if (auth.currentUser?.uid !== user.uid) return;
    const savedSnapshot = await getDocFromServer(playlistSettingRef);
    if (auth.currentUser?.uid !== user.uid) return;
    const savedPlaylistId = savedSnapshot.exists()
      ? parseSpotifyPlaylistId(savedSnapshot.data()?.playlistId)
      : "";
    if (savedPlaylistId !== playlistId) {
      throw new Error("Spotify playlist setting did not match the saved value.");
    }
    setSpotifyPlaylistLoadMessage("");
    setSpotifyPlaylistId(savedPlaylistId);
    closeSpotifyPlaylistModal(null, true);
    showToast("Your Spotify playlist is saved to your account.");
  } catch (err) {
    structuredLog("error", "spotify.playlist.save", err?.message || String(err), { userId: user.uid });
    setSpotifyPlaylistLoadMessage("Playlist save could not be confirmed in Firebase.");
    setSpotifyPlaylistError("The playlist could not be confirmed in your account. Check your connection and try again.");
  } finally {
    spotifyPlaylistSaveInFlight = false;
    resolveSaveCompletion();
    if (spotifyPlaylistSaveCompletion === saveCompletion) {
      spotifyPlaylistSaveCompletion = null;
      spotifyPlaylistSaveUserId = "";
    }
    if (saveButton) saveButton.disabled = false;
    updateSpotifyPlaylistUI();
  }
}

document.getElementById("spotifyPlaylistInput")?.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  void saveSpotifyPlaylist();
});

async function resetSpotifyPlaylist() {
  if (spotifyPlaylistSaveInFlight) return;
  const user = auth.currentUser;
  if (!user?.uid) {
    showToast("Please sign in to manage your playlist.");
    return;
  }
  if (currentSpotifyPlaylistId === DEFAULT_SPOTIFY_PLAYLIST_ID) {
    showToast("Mood Booster by Spotify is already selected.");
    return;
  }

  const playlistToRestore = currentSpotifyPlaylistId;
  const confirmed = await appConfirm(
    "This replaces your custom playlist with Mood Booster by Spotify. You can undo the reset from the confirmation message.",
    { title: "Reset custom playlist?", confirmText: "Reset playlist" }
  );
  if (!confirmed) return;
  if (auth.currentUser?.uid !== user.uid) return;
  if (spotifyPlaylistSaveInFlight || currentSpotifyPlaylistId !== playlistToRestore) {
    showToast("Your playlist changed before it could be reset. Try again.");
    return;
  }

  const write = beginSpotifyPlaylistWrite(user.uid);
  try {
    const playlistSettingRef = doc(db, "users", user.uid, "settings", "spotifyPlaylist");
    await fsDeleteDoc(playlistSettingRef);
    if (auth.currentUser?.uid !== user.uid) return;
    const resetSnapshot = await getDocFromServer(playlistSettingRef);
    if (auth.currentUser?.uid !== user.uid) return;
    if (resetSnapshot.exists()) throw new Error("Spotify playlist reset did not persist.");
    setSpotifyPlaylistId(DEFAULT_SPOTIFY_PLAYLIST_ID);
    showToast("Your playlist was reset to Lumevine’s default.", {
      duration: 8000,
      actionLabel: "Undo",
      onAction: () => {
        void undoSpotifyPlaylistReset(user.uid, playlistToRestore);
      }
    });
  } catch (err) {
    structuredLog("error", "spotify.playlist.reset", err?.message || String(err), { userId: user.uid });
    showToast("Your playlist could not be reset. Please try again.");
  } finally {
    finishSpotifyPlaylistWrite(write);
  }
}

function beginSpotifyPlaylistWrite(userId) {
  let resolve;
  const completion = new Promise((resolvePromise) => {
    resolve = resolvePromise;
  });
  spotifyPlaylistSaveCompletion = completion;
  spotifyPlaylistSaveUserId = userId;
  spotifyPlaylistSaveInFlight = true;
  spotifyPlaylistLoadSequence += 1;
  updateSpotifyPlaylistUI();
  return { completion, resolve };
}

function finishSpotifyPlaylistWrite(write) {
  spotifyPlaylistSaveInFlight = false;
  write.resolve();
  if (spotifyPlaylistSaveCompletion === write.completion) {
    spotifyPlaylistSaveCompletion = null;
    spotifyPlaylistSaveUserId = "";
  }
  updateSpotifyPlaylistUI();
}

async function undoSpotifyPlaylistReset(userId, playlistId) {
  const safePlaylistId = parseSpotifyPlaylistId(playlistId);
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== userId) {
    showToast("Sign in to the same account to undo this playlist reset.");
    return;
  }
  if (!safePlaylistId || safePlaylistId === DEFAULT_SPOTIFY_PLAYLIST_ID) {
    showToast("The previous playlist could not be restored.");
    return;
  }
  if (spotifyPlaylistSaveInFlight || currentSpotifyPlaylistId !== DEFAULT_SPOTIFY_PLAYLIST_ID) {
    showToast("Your playlist has changed since the reset, so Undo was not applied.");
    return;
  }

  const write = beginSpotifyPlaylistWrite(userId);
  try {
    const playlistSettingRef = doc(db, "users", userId, "settings", "spotifyPlaylist");
    const currentSnapshot = await getDocFromServer(playlistSettingRef);
    if (auth.currentUser?.uid !== userId) return;
    const currentSavedPlaylistId = currentSnapshot.exists()
      ? parseSpotifyPlaylistId(currentSnapshot.data()?.playlistId)
      : DEFAULT_SPOTIFY_PLAYLIST_ID;
    if (currentSavedPlaylistId !== DEFAULT_SPOTIFY_PLAYLIST_ID) {
      showToast("Your playlist changed on another device, so Undo was not applied.");
      return;
    }

    await setDoc(playlistSettingRef, {
      playlistId: safePlaylistId,
      updatedAt: serverTimestamp()
    }, { merge: true });
    if (auth.currentUser?.uid !== userId) return;
    const restoredSnapshot = await getDocFromServer(playlistSettingRef);
    if (auth.currentUser?.uid !== userId) return;
    const restoredPlaylistId = restoredSnapshot.exists()
      ? parseSpotifyPlaylistId(restoredSnapshot.data()?.playlistId)
      : "";
    if (restoredPlaylistId !== safePlaylistId) {
      throw new Error("The previous Spotify playlist could not be confirmed.");
    }
    setSpotifyPlaylistLoadMessage("");
    setSpotifyPlaylistId(restoredPlaylistId);
    showToast("Your previous Spotify playlist was restored.");
  } catch (err) {
    structuredLog("error", "spotify.playlist.undo_reset", err?.message || String(err), { userId });
    showToast("Your previous playlist could not be restored. Please try again.");
  } finally {
    finishSpotifyPlaylistWrite(write);
  }
}

// Mood
function getCountedMoodEntries() {
  const latestMoodByDay = new Map();
  const countedEntries = [];

  moodHistory.forEach((value, index) => {
    const moodValue = String(value || "").trim();
    const time = moodDates[index];
    const dayKey = dateToKey(time);
    if (!moodValue || !dayKey) return;

    if (latestMoodByDay.get(dayKey) !== moodValue) {
      countedEntries.push({ mood: moodValue, time, index });
    }
    latestMoodByDay.set(dayKey, moodValue);
  });

  return countedEntries;
}

function countMoodEntriesForDate(dayKey = getTodayKey()) {
  return getCountedMoodEntries().reduce((count, entry) => (
    dateToKey(entry.time) === dayKey ? count + 1 : count
  ), 0);
}

function getDisplayMoodLabel(moodValue) {
  return String(moodValue || "")
    .replace(/^[\s\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]+/u, "")
    .trim();
}

function renderMoodLog(entry, options = {}) {
  clearStatusState(moodLogs);
  const moodRow = document.createElement("div");
  moodRow.className = "mood-item";
  moodRow.dataset.moodId = String(entry.id || "");
  if (options.animate) moodRow.classList.add("mood-item-enter");

  const moodLabel = document.createElement("span");
  const rawTime = entry.time?.toDate?.() ?? new Date(entry.time || getServerNowDate().getTime());
  const moodTime = rawTime.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  moodLabel.textContent = `${moodTime} - ${getDisplayMoodLabel(entry.mood)}`;

  const removeBtn = document.createElement("button");
  removeBtn.type = "button";
  removeBtn.className = "mood-remove remove-entry-btn";
  const removeIcon = document.createElement("span");
  removeIcon.className = "mood-remove-icon";
  removeIcon.setAttribute("aria-hidden", "true");
  removeIcon.textContent = "🗑️";
  removeBtn.append(removeIcon);
  removeBtn.setAttribute("aria-label", "Remove mood entry");
  removeBtn.title = "Remove mood entry";
  removeBtn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    deleteMoodLog(moodRow.dataset.moodId);
  });

  moodRow.append(moodLabel, removeBtn);
  moodLogs.insertBefore(moodRow, moodLogs.firstChild);
}

function waitForMoodRowAnimation(row, animationName, durationMs) {
  if (!row) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      row.removeEventListener("animationend", onAnimationEnd);
      resolve();
    };
    const onAnimationEnd = (event) => {
      if (event.animationName === animationName) finish();
    };
    row.addEventListener("animationend", onAnimationEnd);
    setTimeout(finish, durationMs + 40);
  });
}

async function deleteMoodLog(moodId) {
  const user = auth.currentUser;
  const safeMoodId = String(moodId || "").trim();
  if (!user || !safeMoodId) return;

  const moodRow = Array.from(moodLogs?.querySelectorAll(".mood-item") || [])
    .find((row) => row.dataset.moodId === safeMoodId);
  const removeBtn = moodRow?.querySelector(".mood-remove");
  if (removeBtn?.disabled) return;
  if (removeBtn) {
    removeBtn.disabled = true;
    removeBtn.setAttribute("aria-label", "Removing mood entry");
    removeBtn.title = "Removing mood entry";
  }
  moodRow?.classList.add("mood-item-deleting");
  moodLoadSequence += 1;

  try {
    const moodRef = doc(db, "users", user.uid, "moods", safeMoodId);
    await fsDeleteDoc(moodRef);
    const deletedSnapshot = await getDocFromServer(moodRef);
    if (deletedSnapshot.exists()) {
      throw new Error("Mood entry deletion could not be confirmed.");
    }
    if (auth.currentUser?.uid !== user.uid) return;

    moodLoadSequence += 1;
    const moodIndex = moodEntryIds.indexOf(safeMoodId);
    if (moodIndex >= 0) {
      moodEntryIds.splice(moodIndex, 1);
      moodHistory.splice(moodIndex, 1);
      moodDates.splice(moodIndex, 1);
    }
    const removalAnimation = moodRow
      ? (() => {
        moodRow.classList.remove("mood-item-deleting");
        moodRow.classList.add("mood-item-removing");
        return waitForMoodRowAnimation(moodRow, "mood-item-removing", 180);
      })()
      : Promise.resolve();
    await removalAnimation;
    moodRow?.remove();
    if (!moodLogs?.querySelector(".mood-item")) {
      setEmptyState(moodLogs, getRandomEmptyMessage("mood", "No mood logs yet — one check-in is enough to start."));
    }
    updateMoodLimitUI();
    updateInsights();
    updateDashboardFocus();
  } catch (err) {
    if (moodRow) {
      moodRow.classList.remove("mood-item-deleting");
      if (removeBtn) {
        removeBtn.disabled = false;
        removeBtn.setAttribute("aria-label", "Remove mood entry");
        removeBtn.title = "Remove mood entry";
      }
    }
    notifyFirestoreError(err);
  }
}

async function loadMoods(userId) {
  const loadSequence = ++moodLoadSequence;
  moodLogs.innerHTML = "";
  moodHistory.length = 0;
  moodEntryIds.length = 0;
  moodDates.length = 0;

  try {
    const snapshot = await getDocs(collection(db, "users", userId, "moods"));
    if (loadSequence !== moodLoadSequence || !isActiveDataLoadUser(userId)) return;
    const docs = snapshot.docs
      .map((docSnap) => ({ ...docSnap.data(), id: docSnap.id }))
      .sort((a, b) => {
        const aTime = a.time?.toMillis?.() ?? new Date(a.time || 0).getTime();
        const bTime = b.time?.toMillis?.() ?? new Date(b.time || 0).getTime();
        return aTime - bTime;
      });

    const todayKey = getTodayKey();
    let renderedCount = 0;
    docs.forEach((entry) => {
      moodHistory.push(entry.mood);
      moodEntryIds.push(String(entry.id || ""));
      const moodTime = entry.time?.toDate?.() ?? new Date(entry.time || getServerNowDate().getTime());
      moodDates.push(moodTime);
      if (dateToKey(moodTime) === todayKey) {
        renderMoodLog({ ...entry, time: moodTime });
        renderedCount += 1;
      }
    });
    if (!renderedCount) {
      setEmptyState(moodLogs, getRandomEmptyMessage("mood", "No mood logs yet — one check-in is enough to start."));
    }
    updateMoodLimitUI();
    updateInsights();
  } catch (err) {
    if (loadSequence !== moodLoadSequence || !isActiveDataLoadUser(userId)) return;
    setEmptyState(moodLogs, getRandomEmptyMessage("mood", "No mood logs yet — one check-in is enough to start."));
    notifyFirestoreError(err);
  }
}

async function saveMood() {
  if (moodSubmitting) return;
  const user = auth.currentUser;
  if (!user) {
    showToast("Please sign in first.");
    return;
  }

  const moodValue = String(mood?.value || "").trim();
  if (!moodValue) {
    showToast("Please select a mood first.");
    return;
  }

  const todayKey = getTodayKey();
  let latestMoodValue = "";
  for (let index = moodDates.length - 1; index >= 0; index -= 1) {
    if (dateToKey(moodDates[index]) !== todayKey) continue;
    latestMoodValue = String(moodHistory[index] || "").trim();
    break;
  }
  const isRepeatedMood = moodValue === latestMoodValue;

  moodSubmitting = true;
  if (moodSaveBtn) moodSaveBtn.disabled = true;

  const optimisticMoodId = `pending-${Date.now()}`;
  const optimisticMoodTime = getServerNowDate();
  moodHistory.push(moodValue);
  moodEntryIds.push(optimisticMoodId);
  moodDates.push(optimisticMoodTime);
  renderMoodLog({ id: optimisticMoodId, mood: moodValue, time: optimisticMoodTime }, { animate: true });
  updateInsights();
  updateDashboardFocus();
  showToast("Saving mood check-in...", { duration: 600000 });

  let moodQuotaReserved = false;
  try {
    await ensureDailyUsageCurrent(user.uid, { skipReminderRefresh: true });

    if (!isRepeatedMood) {
      const quotaResult = await reserveDailyQuota(user.uid, "moodCount", MOOD_DAILY_LIMIT);
      if (!quotaResult.ok) {
        moodHistory.pop();
        moodDates.pop();
        await loadMoods(user.uid);
        if (quotaResult.error) {
          updateMoodLimitUI();
          return;
        }
        showToast(buildDailyLimitCountdownMessage(`You’ve reached today’s mood log limit (${MOOD_DAILY_LIMIT}/day)`));
        updateMoodLimitUI();
        return;
      }
      moodQuotaReserved = true;
    }

    try {
      const moodRef = await addDoc(
        collection(db, "users", user.uid, "moods"),
        {
          mood: moodValue,
          uid: user.uid,
          email: user.email || null,
          time: serverTimestamp()
        }
      );

      const optimisticMoodRow = Array.from(moodLogs?.querySelectorAll(".mood-item") || [])
        .find((row) => row.dataset.moodId === optimisticMoodId);
      if (optimisticMoodRow) optimisticMoodRow.dataset.moodId = moodRef.id;
      const optimisticMoodIndex = moodEntryIds.indexOf(optimisticMoodId);
      if (optimisticMoodIndex >= 0) moodEntryIds[optimisticMoodIndex] = moodRef.id;
      const moodMsg = `Mood logged: ${getDisplayMoodLabel(moodValue)}.`;
      showToast(moodMsg);
      updateInsights();
      await trimCollectionToMaxEntries(user.uid, "moods", MAX_MOOD_ENTRIES, (entry) => toDateSafe(entry.time)?.getTime?.() || 0);
      updateMoodLimitUI();
    } catch (err) {
      moodHistory.pop();
      moodDates.pop();
      await loadMoods(user.uid);
      if (moodQuotaReserved) await rollbackDailyQuota(user.uid, "moodCount");
      notifyFirestoreError(err);
    }
  } catch (err) {
    const optimisticMoodIndex = moodEntryIds.indexOf(optimisticMoodId);
    if (optimisticMoodIndex >= 0) {
      moodHistory.splice(optimisticMoodIndex, 1);
      moodEntryIds.splice(optimisticMoodIndex, 1);
      moodDates.splice(optimisticMoodIndex, 1);
    }
    Array.from(moodLogs?.querySelectorAll(".mood-item") || [])
      .find((row) => row.dataset.moodId === optimisticMoodId)
      ?.remove();
    if (!moodLogs?.querySelector(".mood-item")) {
      setEmptyState(moodLogs, getRandomEmptyMessage("mood", "No mood logs yet — one check-in is enough to start."));
    }
    updateInsights();
    updateDashboardFocus();
    notifyFirestoreError(err);
  } finally {
    moodSubmitting = false;
    updateMoodLimitUI();
  }
}

// Water
let waterGoal=0;
function updateWaterProgress() {
  const todayKey = getTodayKey();
  const todayTotal = getWaterTotalForDate(todayKey);
  if (waterGoal > 0) {
    const percent = Math.round((todayTotal / waterGoal) * 100);
    waterProgress.innerText = `${todayTotal}/${waterGoal} (${percent}%)`;
  } else {
    waterProgress.innerText = todayTotal > 0
      ? `${todayTotal} glass${todayTotal === 1 ? "" : "es"} logged • Set a daily goal to see progress.`
      : "Set a daily goal to track water progress.";
  }
  updateWaterClearButtonState();
  updateInsights();
  updateWellnessScore();
}

function updateWaterClearButtonState() {
  if (!waterClearBtn) return;
  const hasWaterLogs = waterHistory.length > 0 || waterDates.length > 0;
  const hasGoal = (Number(waterGoal) || 0) > 0;
  waterClearBtn.disabled = !(hasWaterLogs || hasGoal);
}

async function setWaterGoal(){
  const user = auth.currentUser;
  const previousGoal = waterGoal;
  const previousInputValue = waterGoalInput.value;
  const nextGoal = +waterGoalInput.value || 0;
  waterGoal = nextGoal;
  waterGoalInput.value = nextGoal > 0 ? String(nextGoal) : "";
  updateWaterProgress();
  showToast(nextGoal > 0 ? `Setting water goal to ${nextGoal} glasses...` : "Clearing water goal...", { duration: 600000 });
  if (!user?.uid) {
    showToast(nextGoal > 0 ? `Water goal set to ${nextGoal} glasses.` : "Water goal cleared.");
    return;
  }
  try {
    await ensureServerClockCurrent(user.uid);
    const todayKey = getTodayKey();
    await fsSetDoc(doc(db, "users", user.uid, "settings", "water"), {
      goal: nextGoal,
      goalDateKey: todayKey,
      lastResetDateKey: todayKey
    }, 'water', { merge: true });
    showToast(nextGoal > 0 ? `Water goal set to ${nextGoal} glasses.` : "Water goal cleared.");
    await appAlert(nextGoal > 0 ? `Water goal set to ${nextGoal} glasses.` : "Water goal cleared.", { title: "Water goal updated" });
  } catch (err) {
    waterGoal = previousGoal;
    waterGoalInput.value = previousGoal > 0 ? String(previousGoal) : previousInputValue;
    updateWaterProgress();
    notifyFirestoreError(err);
  }
}

async function loadWaterData(userId) {
  waterHistory.length = 0;
  waterDates.length = 0;

  try {
    await ensureServerClockCurrent(userId);
    const todayKey = getTodayKey();
    let shouldResetDayData = false;
    const waterSettings = await fsGetDoc(doc(db, "users", userId, "settings", "water"), 'water');
    if (waterSettings.exists) {
      const settings = waterSettings.data || {};
      const savedGoal = Number(settings.goal) || 0;
      const goalDateKey = settings.goalDateKey || null;
      const lastResetDateKey = settings.lastResetDateKey || null;

      if (lastResetDateKey && lastResetDateKey !== todayKey) {
        shouldResetDayData = true;
      } else if (!lastResetDateKey) {
        await fsSetDoc(doc(db, "users", userId, "settings", "water"), {
          lastResetDateKey: todayKey
        }, 'water', { merge: true });
      }

      if (!shouldResetDayData && savedGoal > 0 && goalDateKey && goalDateKey !== todayKey) {
        shouldResetDayData = true;
      }

      if (shouldResetDayData) {
        await resetWaterDayData(userId, todayKey);
        waterGoal = 0;
      } else {
        waterGoal = savedGoal;
      }
    } else {
      waterGoal = 0;
      await fsSetDoc(doc(db, "users", userId, "settings", "water"), {
        goal: 0,
        goalDateKey: todayKey,
        lastResetDateKey: todayKey
      }, 'water', { merge: true });
    }
    waterGoalInput.value = waterGoal || "";

    const snapshot = await getDocs(collection(db, "users", userId, "waterIntake"));
    const docs = snapshot.docs
      .map((docSnap) => docSnap.data())
      .sort((a, b) => {
        const aTime = a.time?.toMillis?.() ?? new Date(a.time || 0).getTime();
        const bTime = b.time?.toMillis?.() ?? new Date(b.time || 0).getTime();
        return aTime - bTime;
      });

    docs.forEach((entry) => {
      if (entry.glasses) {
        waterHistory.push(entry.glasses);
        const waterTime = entry.time?.toDate?.() ?? new Date(entry.time || getServerNowDate().getTime());
        waterDates.push(waterTime);
      }
    });

    updateWaterLimitUI();
    updateWaterProgress();
    updateWaterClearButtonState();
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function saveWater() {
  if (waterSubmitting) return;
  const user = auth.currentUser;
  if (!user) {
    showToast("Please sign in first.");
    return;
  }

  const rawWater = String(waterInput?.value || "").trim();
  if (!rawWater) return;
  const v = Number(rawWater);
  if (!Number.isFinite(v) || v <= 0) {
    showToast("Water amount must be greater than 0.");
    return;
  }
  if (v > WATER_MAX_GLASSES_PER_ENTRY) {
    showToast(`You can log a maximum of ${WATER_MAX_GLASSES_PER_ENTRY} glasses at once.`);
    return;
  }
  const recoveryBonusEligible = v >= 1 && isBurnoutRecoveryBonusEligible();

  waterSubmitting = true;
  if (waterTrackBtn) waterTrackBtn.disabled = true;
  waterInput.value = "";

  const previousTodayWater = getTodayWater();
  const optimisticWaterTime = getServerNowDate();
  waterHistory.push(v);
  waterDates.push(optimisticWaterTime);
  updateWaterProgress();
  showToast("Saving water check-in...", { duration: 600000 });
  let waterLogSaved = false;
  const rollbackOptimisticWater = () => {
    const optimisticIndex = waterDates.indexOf(optimisticWaterTime);
    if (optimisticIndex >= 0) {
      waterDates.splice(optimisticIndex, 1);
      waterHistory.splice(optimisticIndex, 1);
    }
    updateWaterProgress();
  };

  try {
    await ensureDailyUsageCurrent(user.uid, { skipReminderRefresh: true });

    const quotaResult = await reserveDailyQuota(user.uid, "waterCount", WATER_DAILY_LIMIT);
    if (!quotaResult.ok) {
      rollbackOptimisticWater();
      if (!waterInput.value) waterInput.value = rawWater;
      if (quotaResult.error) {
        updateWaterLimitUI();
        return;
      }
      showToast(buildDailyLimitCountdownMessage(`You’ve reached today’s water log limit (${WATER_DAILY_LIMIT}/day)`));
      updateWaterLimitUI();
      return;
    }

    try {
      await addDoc(collection(db, "users", user.uid, "waterIntake"), {
        glasses: v,
        time: serverTimestamp()
      });
      waterLogSaved = true;
      updateWaterProgress();

      const target = Number(waterGoal) || 0;
      if (target > 0 && previousTodayWater < target && v >= target) {
        await appAlert("Water goal complete!", { title: "Nice work" });
      }

      const latestWater = Number(v).toFixed(1);
      const waterMsg = pickNonRepeatingVariant(AI_WATER_LOGGED_POOL, 'water_logged')
        .replaceAll('{amount}', String(v))
        .replaceAll('{total}', String(latestWater));
      showToast(waterMsg);
      await trimCollectionToMaxEntries(user.uid, "waterIntake", MAX_WATER_ENTRIES, (entry) => toDateSafe(entry.time)?.getTime?.() || 0);
      updateWaterLimitUI();
    } catch (err) {
      if (!waterLogSaved) {
        rollbackOptimisticWater();
        if (!waterInput.value) waterInput.value = rawWater;
        await rollbackDailyQuota(user.uid, "waterCount");
      }
      notifyFirestoreError(err);
    }
    if (waterLogSaved && v >= 1) {
      await awardBurnoutRecoveryBonus(user.uid, recoveryBonusEligible);
    }
  } catch (err) {
    if (!waterLogSaved) {
      rollbackOptimisticWater();
      if (!waterInput.value) waterInput.value = rawWater;
    }
    notifyFirestoreError(err);
  } finally {
    waterSubmitting = false;
    updateWaterLimitUI();
  }
}

async function clearWaterData() {
  const user = auth.currentUser;
  if (!user) {
    showToast("Please sign in first.");
    return;
  }

  const confirmed = await appConfirm("Clear your current water intake and goal?", { title: "Clear water data", confirmText: "Clear" });
  if (!confirmed) return;

  if (pendingWaterClearOperation?.timerId) {
    clearTimeout(pendingWaterClearOperation.timerId);
    pendingWaterClearOperation = null;
  }

  const previousHistory = [...waterHistory];
  const previousDates = [...waterDates];
  const previousGoal = Number(waterGoal) || 0;

  waterHistory.length = 0;
  waterDates.length = 0;
  waterGoal = 0;
  waterGoalInput.value = "";
  waterInput.value = "";
  updateWaterProgress();
  updateWaterLimitUI();
  updateWaterClearButtonState();

  const finalizeDelete = async () => {
    try {
      const intakeSnapshot = await getDocs(collection(db, "users", user.uid, "waterIntake"));
      await Promise.all(intakeSnapshot.docs.map((docSnap) => deleteDoc(docSnap.ref)));
      await fsSetDoc(doc(db, "users", user.uid, "settings", "water"), {
        goal: 0,
        goalDateKey: getTodayKey(),
        lastResetDateKey: getTodayKey()
      }, 'water', { merge: true });
    } catch (err) {
      notifyFirestoreError(err);
    }
    pendingWaterClearOperation = null;
  };

  pendingWaterClearOperation = {
    timerId: setTimeout(finalizeDelete, 5000)
  };

  showToast("Water data cleared.", {
    actionLabel: "Undo",
    duration: 5000,
    onAction: async () => {
      if (pendingWaterClearOperation?.timerId) clearTimeout(pendingWaterClearOperation.timerId);
      pendingWaterClearOperation = null;

      waterHistory.length = 0;
      waterDates.length = 0;
      previousHistory.forEach((value) => waterHistory.push(value));
      previousDates.forEach((value) => waterDates.push(value));
      waterGoal = previousGoal;
      waterGoalInput.value = previousGoal ? String(previousGoal) : "";
      waterInput.value = "";
      updateWaterProgress();
      updateWaterLimitUI();
      updateWaterClearButtonState();

      if (previousHistory.length) {
        try {
          const intakeSnapshot = await getDocs(collection(db, "users", user.uid, "waterIntake"));
          await Promise.all(intakeSnapshot.docs.map((docSnap) => deleteDoc(docSnap.ref)));
          for (let i = 0; i < previousHistory.length; i += 1) {
            await addDoc(collection(db, "users", user.uid, "waterIntake"), {
              glasses: Number(previousHistory[i]) || 0,
              time: previousDates[i] || getServerNowDate()
            });
          }
          await fsSetDoc(doc(db, "users", user.uid, "settings", "water"), {
            goal: previousGoal,
            goalDateKey: getTodayKey(),
            lastResetDateKey: getTodayKey()
          }, 'water', { merge: true });
        } catch (err) {
          notifyFirestoreError(err);
        }
      }

      showToast("Water data restored.");
    }
  });
}

// Sleep
function normalizeBedtimeMeridiem(value) {
  const raw = String(value || "").trim().toUpperCase();
  if (raw === "AM" || raw === "PM") return raw;
  return "";
}

function normalizeBedtimeTimeText(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";

  const filtered = raw.replace(/[^\d:]/g, "");
  const firstColonIndex = filtered.indexOf(":");

  const normalizeMinutePart = (valuePart) => {
    const digits = String(valuePart || "").replace(/\D/g, "").slice(0, 2);
    if (digits.length <= 1) return digits;
    if (Number(digits[0]) > 5) return digits[0];
    return digits;
  };

  const normalizeHourPart = (valuePart) => {
    const digits = String(valuePart || "").replace(/\D/g, "").slice(0, 2);
    if (digits.length <= 1) return digits;
    if (Number(digits[0]) > 2) return digits[0];
    if (Number(digits[0]) === 2 && Number(digits[1]) > 3) return digits[0];
    return digits;
  };

  if (firstColonIndex !== -1) {
    const hourPart = normalizeHourPart(filtered.slice(0, firstColonIndex));
    if (!hourPart) return "";
    const minutePart = normalizeMinutePart(filtered.slice(firstColonIndex + 1));
    return minutePart.length ? `${hourPart}:${minutePart}` : `${hourPart}:`;
  }

  const digits = filtered.replace(/\D/g, "").slice(0, 4);
  if (!digits) return "";
  if (digits.length === 1) return digits;
  if (digits.length === 2) {
    return normalizeHourPart(digits);
  }

  const firstTwo = digits.slice(0, 2);
  const normalizedFirstTwo = normalizeHourPart(firstTwo);
  const useTwoDigitHour = normalizedFirstTwo.length === 2;
  const hourPart = useTwoDigitHour ? normalizedFirstTwo : normalizeHourPart(digits[0]);
  const minuteSource = useTwoDigitHour ? digits.slice(2) : digits.slice(1, 3);

  const minutePart = normalizeMinutePart(minuteSource);
  return minutePart.length ? `${hourPart}:${minutePart}` : `${hourPart}:`;
}

function formatBedtimeInputAsYouType(input) {
  if (!input) return;
  const raw = String(input.value || "");
  const formatted = normalizeBedtimeTimeText(raw);
  if (formatted === raw) return;

  const selectionStart = Number.isInteger(input.selectionStart) ? input.selectionStart : raw.length;
  const digitsBeforeCaret = raw.slice(0, selectionStart).replace(/\D/g, "").length;
  input.value = formatted;

  if (typeof input.setSelectionRange !== "function") return;
  let nextCaret = 0;
  let seenDigits = 0;
  while (nextCaret < formatted.length && seenDigits < digitsBeforeCaret) {
    if (/\d/.test(formatted[nextCaret])) seenDigits += 1;
    nextCaret += 1;
  }
  input.setSelectionRange(nextCaret, nextCaret);
}

function parseBedtimeInput(timeText, meridiemValue = "") {
  const safeTime = normalizeBedtimeTimeText(timeText);
  const legacyMeridiem = normalizeBedtimeMeridiem(meridiemValue);
  const match = safeTime.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) {
    return { ok: false, message: "Use bedtime format HH:MM (24h), for example 21:30." };
  }

  let hour = Number(match[1]);
  const minute = Number(match[2]);

  // Legacy migration support: convert stored/input 12h values when AM/PM exists.
  if (legacyMeridiem && Number.isInteger(hour) && hour >= 1 && hour <= 12) {
    hour = (hour % 12) + (legacyMeridiem === "PM" ? 12 : 0);
  }

  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    return { ok: false, message: "Bedtime hour must be between 00 and 23." };
  }
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
    return { ok: false, message: "Bedtime minutes must be between 00 and 59." };
  }

  const formattedTime = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  return {
    ok: true,
    hour,
    minute,
    formattedTime,
    label: formattedTime
  };
}

function setBedtimeInputError(message = "") {
  if (!bedtimeInputError) return;
  const text = String(message || "").trim();
  bedtimeInputError.innerText = text;
  bedtimeInputError.classList.toggle("show", !!text);
  if (text) bedtimeInputError.dataset.bedtimeAlreadySet = "0";
  else delete bedtimeInputError.dataset.bedtimeAlreadySet;
}

function setBedtimeAlreadySetMessage(label) {
  if (!bedtimeInputError) return;
  bedtimeInputError.innerText = `Bed time is already set for ${label}.`;
  bedtimeInputError.classList.add("show");
  bedtimeInputError.dataset.bedtimeAlreadySet = "1";
}

function clearBedtimeAlreadySetMessage() {
  if (!bedtimeInputError) return;
  if (bedtimeInputError.dataset.bedtimeAlreadySet !== "1") return;
  bedtimeInputError.innerText = "";
  bedtimeInputError.classList.remove("show");
  delete bedtimeInputError.dataset.bedtimeAlreadySet;
}

function updateBedtimeSetButtonState() {
  if (!bedtimeSetBtn) return;

  if (bedtimeSubmitting) {
    bedtimeSetBtn.disabled = true;
    bedtimeSetBtn.title = "Saving bedtime reminder.";
    return;
  }

  bedtimeSetBtn.disabled = false;
  bedtimeSetBtn.title = "";
  const timeText = String(bedtimeTimeInput?.value || "").trim();
  const currentParsed = parseBedtimeInput(timeText);

  if (!currentParsed.ok) {
    clearBedtimeAlreadySetMessage();
    return;
  }

  const storedParsed = parseBedtimeInput(bedtimeSettings?.timeText || "");
  const hasStoredBedtime = !!bedtimeSettings?.enabled && storedParsed.ok;
  const unchanged = hasStoredBedtime
    && currentParsed.formattedTime === storedParsed.formattedTime;

  if (unchanged) {
    if (bedtimeInputTouchedSinceSync) {
      setBedtimeAlreadySetMessage(storedParsed.label);
    }
    return;
  }

  clearBedtimeAlreadySetMessage();
  bedtimeSetBtn.disabled = false;
  bedtimeSetBtn.title = "";
}

function closeBedtimeReminderModal(event, force = false) {
  if (event?.target && event.target !== bedtimeReminderModal) return;
  if (bedtimeReminderModal && (force || bedtimeReminderModal.style.display === "flex")) {
    bedtimeReminderModal.style.display = "none";
  }
}

function openBedtimeReminderModal() {
  if (!bedtimeReminderModal || !bedtimeReminderPreview) return;
  const label = bedtimeSettings?.timeText
    ? bedtimeSettings.timeText
    : "your scheduled bedtime";
  const bedtimeMessages = [
    "It is time for bed. Start your wind-down routine now.",
    "Bedtime is approaching. Let's get you ready for quality sleep.",
    "Your bedtime reminder: time to wind down and rest.",
    "Sleep time is here. Prepare your mind and body for rest.",
    "It's bed time. Time to step away and recharge.",
    "Your scheduled bedtime. Close work and relax now."
  ];
  const randomMessage = bedtimeMessages[Math.floor(Math.random() * bedtimeMessages.length)];
  bedtimeReminderPreview.innerHTML = `
    <div class="friend-row">
      <strong>${escapeHtml(label)}</strong>
      <small>${randomMessage}</small>
    </div>
  `;
  bedtimeAllowUnchangedResubmit = true;
  updateBedtimeSetButtonState();
  bedtimeReminderModal.style.display = "flex";
  ensureAppBackGuardState("bedtime-reminder", true);
}

function clearBedtimeReminderSchedule() {
  if (bedtimeReminderTimeoutId) {
    clearTimeout(bedtimeReminderTimeoutId);
    bedtimeReminderTimeoutId = null;
  }
  bedtimeReminderTargetAtMs = 0;
}

function triggerBedtimeReminderIfDue() {
  if (!bedtimeSettings?.enabled || !bedtimeReminderTargetAtMs) return false;
  if (getServerNowDate().getTime() < bedtimeReminderTargetAtMs) return false;

  const parsed = parseBedtimeInput(bedtimeSettings.timeText);
  if (!parsed.ok) {
    clearBedtimeReminderSchedule();
    return false;
  }
  const triggerKey = `${dateToKey(new Date(bedtimeReminderTargetAtMs)) || "today"}_${parsed.label}`;
  if (bedtimeReminderLastTriggeredKey === triggerKey) {
    clearBedtimeReminderSchedule();
    return false;
  }

  bedtimeReminderLastTriggeredKey = triggerKey;
  clearBedtimeReminderSchedule();
  openBedtimeReminderModal();
  void autoClearBedtimeAfterReminderTrigger(auth.currentUser?.uid || "");
  return true;
}

async function autoClearBedtimeAfterReminderTrigger(userId = "") {
  const activeUserId = String(userId || auth.currentUser?.uid || "").trim();

  bedtimeSettings = { timeText: "", enabled: false };
  bedtimeInputTouchedSinceSync = false;
  bedtimeAllowUnchangedResubmit = false;
  clearBedtimeReminderSchedule();
  if (bedtimeTimeInput) bedtimeTimeInput.value = "";
  setBedtimeInputError("");
  updateBedtimeSetButtonState();

  if (!activeUserId) return;

  try {
    await fsSetDoc(doc(db, "users", activeUserId, "settings", "sleep"), {
      bedtimeEnabled: false,
      bedtimeTime: "",
      bedtimeMeridiem: "",
      updatedAt: serverTimestamp(),
      updatedAtMs: Date.now()
    }, 'sleep', { merge: true });
  } catch (err) {
    notifyFirestoreError(err);
  }
}

function scheduleBedtimeReminder() {
  clearBedtimeReminderSchedule();
  if (!bedtimeSettings?.enabled) return;

  const parsed = parseBedtimeInput(bedtimeSettings.timeText);
  if (!parsed.ok) return;

  const now = getServerNowDate();
  const target = new Date(now);
  target.setHours(parsed.hour, parsed.minute, 0, 0);
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }

  bedtimeReminderTargetAtMs = target.getTime();
  const delayMs = Math.max(1000, bedtimeReminderTargetAtMs - now.getTime());
  bedtimeReminderTimeoutId = setTimeout(() => {
    bedtimeReminderTimeoutId = null;
    if (!triggerBedtimeReminderIfDue()) scheduleBedtimeReminder();
  }, delayMs);
}

function reconcileBedtimeReminderOnReturn() {
  if (document.visibilityState === "hidden" && !document.hasFocus()) return;
  if (triggerBedtimeReminderIfDue()) return;
  if (bedtimeSettings?.enabled && !bedtimeReminderTimeoutId) scheduleBedtimeReminder();
}

document.addEventListener("visibilitychange", reconcileBedtimeReminderOnReturn);
window.addEventListener("focus", reconcileBedtimeReminderOnReturn);
window.addEventListener("pageshow", reconcileBedtimeReminderOnReturn);

async function loadBedtimeSettings(userId) {
  bedtimeSettings = { timeText: "", enabled: false };
  bedtimeReminderLastTriggeredKey = "";
  bedtimeInputTouchedSinceSync = false;
  bedtimeAllowUnchangedResubmit = false;
  if (bedtimeTimeInput) bedtimeTimeInput.value = "";
  setBedtimeInputError("");
  updateBedtimeSetButtonState();
  closeBedtimeReminderModal(null, true);
  clearBedtimeReminderSchedule();

  if (!userId) return;
  
  // Guard: verify auth state
  if (!auth.currentUser?.uid) {
    structuredLog('warn', 'bedtime.auth_check', 'User not authenticated');
    return;
  }

  await ensureSleepDayCurrent(userId);

  try {
    const snap = await fsGetDoc(doc(db, "users", userId, "settings", "sleep"), 'sleep');
    if (!snap.exists) return;

    const data = snap.data || {};
    if (typeof data !== 'object' || data === null) {
      structuredLog('warn', 'bedtime.data_shape', 'Sleep settings malformed');
      return;
    }
    
    const parsed = parseBedtimeInput(data.bedtimeTime || "", data.bedtimeMeridiem || "");
    if (!parsed.ok || data.bedtimeEnabled === false) return;

    bedtimeSettings = {
      timeText: parsed.formattedTime,
      enabled: true
    };

    if (bedtimeTimeInput) bedtimeTimeInput.value = "";
    bedtimeInputTouchedSinceSync = false;
    bedtimeAllowUnchangedResubmit = false;
    scheduleBedtimeReminder();
    updateBedtimeSetButtonState();
  } catch (err) {
    notifyFirestoreError(err);
    updateBedtimeSetButtonState();
  }
}

async function setBedtimeReminder(timeOverride = "", meridiemOverride = "") {
  const user = auth.currentUser;
  if (!user?.uid) {
    showToast("Please sign in first.");
    return { ok: false, message: "Please sign in first." };
  }
  if (bedtimeSubmitting) {
    return { ok: false, message: "Bed time reminder is already being saved." };
  }

  const timeText = String(timeOverride || bedtimeTimeInput?.value || "").trim();
  const parsed = parseBedtimeInput(timeText, meridiemOverride || "");
  if (!parsed.ok) {
    setBedtimeInputError(parsed.message);
    updateBedtimeSetButtonState();
    return { ok: false, message: parsed.message };
  }

  setBedtimeInputError("");

  const previousSettings = { ...bedtimeSettings };
  const previousTriggeredKey = bedtimeReminderLastTriggeredKey;
  const previousInputTouched = bedtimeInputTouchedSinceSync;
  const previousAllowUnchangedResubmit = bedtimeAllowUnchangedResubmit;
  bedtimeSubmitting = true;
  bedtimeSettings = {
    timeText: parsed.formattedTime,
    enabled: true
  };
  if (bedtimeTimeInput) bedtimeTimeInput.value = "";
  bedtimeReminderLastTriggeredKey = "";
  bedtimeInputTouchedSinceSync = false;
  bedtimeAllowUnchangedResubmit = false;
  scheduleBedtimeReminder();
  updateBedtimeSetButtonState();
  showToast(`Bed time set for ${parsed.label}.`);

  try {
    await fsSetDoc(doc(db, "users", user.uid, "settings", "sleep"), {
      bedtimeEnabled: true,
      bedtimeTime: parsed.formattedTime,
      bedtimeMeridiem: "",
      lastResetDateKey: getTodayKey(),
      updatedAt: serverTimestamp(),
      updatedAtMs: Date.now()
    }, 'sleep', { merge: true });

    return { ok: true, label: parsed.label };
  } catch (err) {
    if (String(auth.currentUser?.uid || "") === user.uid) {
      bedtimeSettings = previousSettings;
      bedtimeReminderLastTriggeredKey = previousTriggeredKey;
      bedtimeInputTouchedSinceSync = previousInputTouched;
      bedtimeAllowUnchangedResubmit = previousAllowUnchangedResubmit;
      clearBedtimeReminderSchedule();
      scheduleBedtimeReminder();
      if (bedtimeTimeInput && !bedtimeTimeInput.value) {
        bedtimeTimeInput.value = timeText;
      }
    }
    notifyFirestoreError(err);
    showToast("Could not save bed time right now.");
    return { ok: false, message: "Could not save bed time right now." };
  } finally {
    bedtimeSubmitting = false;
    updateBedtimeSetButtonState();
  }
}

async function loadSleepData(userId) {
  sleepHistory.length = 0;
  sleepDates.length = 0;
  sleepResult.innerText = "";

  try {
    const snapshot = await getDocs(collection(db, "users", userId, "sleepLogs"));
    const docs = snapshot.docs
      .map((docSnap) => docSnap.data())
      .sort((a, b) => {
        const aTime = a.time?.toMillis?.() ?? new Date(a.time || 0).getTime();
        const bTime = b.time?.toMillis?.() ?? new Date(b.time || 0).getTime();
        return aTime - bTime;
      });

    docs.forEach((entry) => {
      if (entry.hours) {
        sleepHistory.push(entry.hours);
        const sleepTime = entry.time?.toDate?.() ?? new Date(entry.time || getServerNowDate().getTime());
        sleepDates.push(sleepTime);
      }
    });

    const todayKey = getTodayKey();
    let latestTodaySleep = 0;
    for (let index = sleepHistory.length - 1; index >= 0; index -= 1) {
      const key = dateToKey(sleepDates[index]);
      if (key === todayKey) {
        latestTodaySleep = Number(sleepHistory[index]) || 0;
        break;
      }
    }

    if (latestTodaySleep > 0) {
      sleepResult.innerText = `${latestTodaySleep} hrs 💤`;
    }
    updateSleepLimitUI();
    updateInsights();
    updateDashboardFocus();
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function saveSleep(){
  if (sleepSubmitting) return;
  const user = auth.currentUser;
  if (!user) {
    showToast("Please sign in first.");
    return;
  }

  const rawSleep = String(sleepInput?.value || "").trim();
  if (!rawSleep) return;
  const hours = Number(rawSleep);
  if (!Number.isFinite(hours) || hours <= 0) {
    showToast("Sleep hours must be greater than 0.");
    return;
  }

  sleepSubmitting = true;
  if (sleepSaveBtn) sleepSaveBtn.disabled = true;
  sleepInput.value = "";

  const optimisticSleepIndex = sleepHistory.length;
  sleepHistory.push(hours);
  sleepDates.push(getServerNowDate());
  sleepResult.innerText = `${hours} hrs 💤`;
  updateInsights();
  updateDashboardFocus();
  showToast("Saving sleep check-in...", { duration: 600000 });
  let sleepLogSaved = false;

  try {
    await ensureDailyUsageCurrent(user.uid, { skipReminderRefresh: true });

    const quotaResult = await reserveDailyQuota(user.uid, "sleepCount", SLEEP_DAILY_LIMIT);
    if (!quotaResult.ok) {
      sleepHistory.splice(optimisticSleepIndex, 1);
      sleepDates.splice(optimisticSleepIndex, 1);
      await loadSleepData(user.uid);
      if (!sleepInput.value) sleepInput.value = rawSleep;
      if (quotaResult.error) {
        updateSleepLimitUI();
        return;
      }
      showToast(buildDailyLimitCountdownMessage(`You’ve reached today’s sleep log limit (${SLEEP_DAILY_LIMIT}/day)`));
      updateSleepLimitUI();
      return;
    }

    try {
      await addDoc(collection(db, "users", user.uid, "sleepLogs"), {
        hours,
        time: serverTimestamp()
      });
      sleepLogSaved = true;
      showToast(`Sleep logged. ${getRandomCheer()}`);
      await trimCollectionToMaxEntries(user.uid, "sleepLogs", MAX_SLEEP_ENTRIES, (entry) => toDateSafe(entry.time)?.getTime?.() || 0);
      updateSleepLimitUI();
    } catch (err) {
      if (!sleepLogSaved) {
        sleepHistory.splice(optimisticSleepIndex, 1);
        sleepDates.splice(optimisticSleepIndex, 1);
        await loadSleepData(user.uid);
        if (!sleepInput.value) sleepInput.value = rawSleep;
        await rollbackDailyQuota(user.uid, "sleepCount");
      }
      notifyFirestoreError(err);
    }
  } catch (err) {
    if (!sleepLogSaved) {
      sleepHistory.splice(optimisticSleepIndex, 1);
      sleepDates.splice(optimisticSleepIndex, 1);
      if (!sleepInput.value) sleepInput.value = rawSleep;
      const latestTodaySleep = getTodaySleep();
      sleepResult.innerText = latestTodaySleep ? `${latestTodaySleep} hrs 💤` : "";
      updateInsights();
      updateDashboardFocus();
    }
    notifyFirestoreError(err);
  } finally {
    sleepSubmitting = false;
    updateSleepLimitUI();
  }
}

async function clearSleepData() {
  const user = auth.currentUser;
  if (!user?.uid) {
    showToast("Please sign in first.");
    return;
  }

  const shouldClear = await appConfirm("Clear all sleep logs and reset your bed time reminder?", { title: "Clear sleep data", confirmText: "Clear" });
  if (!shouldClear) return;

  // Reset local UI/state first so fields clear even if network cleanup fails.
  sleepHistory.length = 0;
  sleepDates.length = 0;
  if (sleepInput) sleepInput.value = "";
  if (sleepResult) sleepResult.innerText = "";

  bedtimeSettings = { timeText: "", enabled: false };
  bedtimeReminderLastTriggeredKey = "";
  bedtimeInputTouchedSinceSync = false;
  bedtimeAllowUnchangedResubmit = false;
  clearBedtimeReminderSchedule();
  closeBedtimeReminderModal(null, true);
  if (bedtimeTimeInput) bedtimeTimeInput.value = "";
  setBedtimeInputError("");
  updateBedtimeSetButtonState();
  updateSleepLimitUI();
  updateInsights();
  updateDashboardFocus();

  try {
    await Promise.allSettled([
      clearUserCollection(user.uid, "sleepLogs"),
      fsDeleteDoc(doc(db, "users", user.uid, "settings", "sleep"), { silent: true })
    ]);
    showToast("Sleep logs and bed time reminder cleared.");
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function clearBedtimeData() {
  const user = auth.currentUser;
  if (!user?.uid) {
    showToast("Please sign in first.");
    return;
  }

  const shouldClear = await appConfirm("Clear your bed time reminder?", { title: "Clear bed time reminder", confirmText: "Clear" });
  if (!shouldClear) return;

  bedtimeSettings = { timeText: "", enabled: false };
  bedtimeReminderLastTriggeredKey = "";
  bedtimeInputTouchedSinceSync = false;
  bedtimeAllowUnchangedResubmit = false;
  clearBedtimeReminderSchedule();
  closeBedtimeReminderModal(null, true);
  if (bedtimeTimeInput) bedtimeTimeInput.value = "";
  setBedtimeInputError("");
  updateBedtimeSetButtonState();

  try {
    await fsSetDoc(doc(db, "users", user.uid, "settings", "sleep"), {
      bedtimeEnabled: false,
      bedtimeTime: "",
      bedtimeMeridiem: "",
      updatedAt: serverTimestamp(),
      updatedAtMs: Date.now()
    }, 'sleep', { merge: true });
    showToast("Bed time reminder cleared.");
  } catch (err) {
    notifyFirestoreError(err);
  }
}

// Quotes
const focusSprintTaskInput = document.getElementById("focusSprintTask");
const focusSprintDurationSelect = document.getElementById("focusSprintDuration");
const focusSprintClock = document.getElementById("focusSprintClock");
const focusSprintProgress = document.getElementById("focusSprintProgress");
const focusSprintProgressFill = document.getElementById("focusSprintProgressFill");
const focusSprintStatus = document.getElementById("focusSprintStatus");
const focusSprintStartBtn = document.getElementById("focusSprintStartBtn");
const focusSprintPauseBtn = document.getElementById("focusSprintPauseBtn");
const focusSprintEndBtn = document.getElementById("focusSprintEndBtn");
const FOCUS_SPRINT_DURATION_OPTIONS = new Set([5, 10, 15, 25, 30, 40, 60]);
let focusSprintDurationMs = 10 * 60 * 1000;
let focusSprintRemainingMs = focusSprintDurationMs;
let focusSprintEndsAt = 0;
let focusSprintTimerId = null;
let focusSprintState = "idle";

function getFocusSprintMinutes() {
  const minutes = Number(focusSprintDurationSelect?.value);
  return FOCUS_SPRINT_DURATION_OPTIONS.has(minutes) ? minutes : 10;
}

function formatFocusSprintTime(milliseconds) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function renderFocusSprint() {
  if (!focusSprintClock) return;
  const totalMs = Math.max(1, focusSprintDurationMs);
  const remainingMs = Math.min(totalMs, Math.max(0, focusSprintRemainingMs));
  const progress = Math.round(((totalMs - remainingMs) / totalMs) * 100);
  const minutes = Math.floor(remainingMs / 60000);
  const seconds = Math.floor((remainingMs % 60000) / 1000);
  focusSprintClock.textContent = formatFocusSprintTime(remainingMs);
  focusSprintClock.setAttribute("aria-label", `${minutes} minutes ${seconds} seconds remaining`);
  if (focusSprintProgress) focusSprintProgress.setAttribute("aria-valuenow", String(progress));
  if (focusSprintProgressFill) focusSprintProgressFill.style.width = `${progress}%`;

  const isActive = focusSprintState === "running" || focusSprintState === "paused";
  if (focusSprintDurationSelect) focusSprintDurationSelect.disabled = isActive;
  if (focusSprintTaskInput) focusSprintTaskInput.disabled = isActive;
  if (focusSprintStartBtn) {
    focusSprintStartBtn.hidden = isActive;
    focusSprintStartBtn.textContent = focusSprintState === "complete"
      ? "Start another sprint"
      : `Start ${getFocusSprintMinutes()}-minute sprint`;
  }
  if (focusSprintPauseBtn) {
    focusSprintPauseBtn.hidden = !isActive;
    focusSprintPauseBtn.textContent = focusSprintState === "paused" ? "Resume" : "Pause";
  }
  if (focusSprintEndBtn) focusSprintEndBtn.hidden = !isActive;
}

function stopFocusSprintTimer() {
  if (focusSprintTimerId !== null) {
    clearInterval(focusSprintTimerId);
    focusSprintTimerId = null;
  }
}

function updateFocusSprintTimer() {
  if (focusSprintState !== "running") return;
  focusSprintRemainingMs = Math.max(0, focusSprintEndsAt - Date.now());
  if (focusSprintRemainingMs <= 0) {
    stopFocusSprintTimer();
    focusSprintState = "complete";
    if (focusSprintStatus) focusSprintStatus.textContent = "Sprint complete. Take a breath and notice what you did.";
  }
  renderFocusSprint();
}

function startFocusSprint() {
  if (focusSprintState === "running" || focusSprintState === "paused") return;
  const minutes = getFocusSprintMinutes();
  focusSprintDurationMs = minutes * 60 * 1000;
  focusSprintRemainingMs = focusSprintDurationMs;
  focusSprintEndsAt = Date.now() + focusSprintRemainingMs;
  focusSprintState = "running";
  stopFocusSprintTimer();
  focusSprintTimerId = setInterval(updateFocusSprintTimer, 1000);
  const task = String(focusSprintTaskInput?.value || "").trim();
  if (focusSprintStatus) {
    focusSprintStatus.textContent = task
      ? `A ${minutes}-minute block for “${task}”. Pause or stop whenever you need.`
      : `Your ${minutes}-minute sprint is underway. Pause or stop whenever you need.`;
  }
  renderFocusSprint();
}

function toggleFocusSprintPause() {
  if (focusSprintState === "running") {
    focusSprintRemainingMs = Math.max(0, focusSprintEndsAt - Date.now());
    stopFocusSprintTimer();
    focusSprintState = "paused";
    if (focusSprintStatus) focusSprintStatus.textContent = "Paused. Resume whenever you feel ready.";
  } else if (focusSprintState === "paused") {
    if (focusSprintRemainingMs <= 0) {
      focusSprintState = "complete";
      if (focusSprintStatus) focusSprintStatus.textContent = "Sprint complete. Take a breath and notice what you did.";
    } else {
      focusSprintEndsAt = Date.now() + focusSprintRemainingMs;
      focusSprintState = "running";
      focusSprintTimerId = setInterval(updateFocusSprintTimer, 1000);
      if (focusSprintStatus) focusSprintStatus.textContent = "Back to your focus sprint. Pause or stop whenever you need.";
    }
  }
  renderFocusSprint();
}

function endFocusSprint() {
  if (focusSprintState !== "running" && focusSprintState !== "paused") return;
  stopFocusSprintTimer();
  focusSprintState = "idle";
  focusSprintDurationMs = getFocusSprintMinutes() * 60 * 1000;
  focusSprintRemainingMs = focusSprintDurationMs;
  if (focusSprintStatus) focusSprintStatus.textContent = "Sprint ended. You can change the time block and start again whenever you like.";
  renderFocusSprint();
}

focusSprintDurationSelect?.addEventListener("change", () => {
  focusSprintState = "idle";
  focusSprintDurationMs = getFocusSprintMinutes() * 60 * 1000;
  focusSprintRemainingMs = focusSprintDurationMs;
  if (focusSprintStatus) focusSprintStatus.textContent = "Choose one small thing, then start when you feel ready.";
  renderFocusSprint();
});
focusSprintStartBtn?.addEventListener("click", startFocusSprint);
focusSprintPauseBtn?.addEventListener("click", toggleFocusSprintPause);
focusSprintEndBtn?.addEventListener("click", endFocusSprint);
document.addEventListener("visibilitychange", () => {
  if (focusSprintState === "running") updateFocusSprintTimer();
});
renderFocusSprint();

const quotes=[
  "The future depends on what you do today. - Mahatma Gandhi",
  "It always seems impossible until it's done. - Nelson Mandela",
  "Well done is better than well said. - Benjamin Franklin",
  "Action is the foundational key to all success. - Pablo Picasso",
  "Start where you are. Use what you have. Do what you can. - Arthur Ashe",
  "Success is the sum of small efforts, repeated day in and day out. - Robert Collier",
  "The secret of getting ahead is getting started. - Mark Twain",
  "What we think, we become. - Buddha",
  "Quality is not an act, it is a habit. - Aristotle",
  "Do what you can, with what you have, where you are. - Theodore Roosevelt",
  "The best way out is always through. - Robert Frost",
  "Great things are done by a series of small things brought together. - Vincent van Gogh",
  "He who has a why to live can bear almost any how. - Friedrich Nietzsche",
  "The only way to do great work is to love what you do. - Steve Jobs",
  "In the middle of difficulty lies opportunity. - Albert Einstein",
  "Courage is resistance to fear, mastery of fear, not absence of fear. - Mark Twain",
  "Believe you can and you're halfway there. - Theodore Roosevelt",
  "If you are going through hell, keep going. - Winston Churchill",
  "The harder I work, the luckier I get. - Samuel Goldwyn",
  "Energy and persistence conquer all things. - Benjamin Franklin",
  "Success is not final, failure is not fatal: it is the courage to continue that counts. - Winston Churchill",
  "Our greatest glory is not in never falling, but in rising every time we fall. - Confucius",
  "Discipline is the bridge between goals and accomplishment. - Jim Rohn",
  "Do not wait to strike till the iron is hot; but make it hot by striking. - William Butler Yeats",
  "The journey of a thousand miles begins with one step. - Lao Tzu",
  "You miss 100% of the shots you don't take. - Wayne Gretzky",
  "If opportunity doesn't knock, build a door. - Milton Berle",
  "Knowing is not enough; we must apply. Willing is not enough; we must do. - Johann Wolfgang von Goethe",
  "Fortune favors the bold. - Virgil",
  "Do one thing every day that scares you. - Eleanor Roosevelt",
  "Good name in man and woman, dear my lord, is the immediate jewel of their souls. - William Shakespeare, Othello",
  "Our doubts are traitors, and make us lose the good we oft might win, by fearing to attempt. - William Shakespeare, Measure for Measure",
  "Wisely and slow; they stumble that run fast. - William Shakespeare, Romeo and Juliet",
  "We know what we are, but know not what we may be. - William Shakespeare, Hamlet",
  "Sweet are the uses of adversity. - William Shakespeare, As You Like It",
  "No legacy is so rich as honesty. - William Shakespeare, All's Well That Ends Well",
  "Nothing will come of nothing. - William Shakespeare, King Lear",
  "Our remedies oft in ourselves do lie. - William Shakespeare, All's Well That Ends Well",
  "The fault, dear Brutus, is not in our stars, but in ourselves. - William Shakespeare, Julius Caesar",
  "Things won are done; joy's soul lies in the doing. - William Shakespeare, Troilus and Cressida",
  "Strong reasons make strong actions. - William Shakespeare, King John",
  "Better three hours too soon than a minute too late. - William Shakespeare, The Merry Wives of Windsor",
  "How far that little candle throws his beams! So shines a good deed in a naughty world. - William Shakespeare, The Merchant of Venice",
  "Love all, trust a few, do wrong to none. - William Shakespeare, All's Well That Ends Well",
  "Be not afraid of greatness. - William Shakespeare, Twelfth Night",
  "Give every man thy ear, but few thy voice. - William Shakespeare, Hamlet",
  "The better part of valor is discretion. - William Shakespeare, Henry IV, Part 1",
  "The web of our life is of a mingled yarn, good and ill together. - William Shakespeare, All's Well That Ends Well",
  "There is nothing either good or bad, but thinking makes it so. - William Shakespeare, Hamlet",
  "What is past is prologue. - William Shakespeare, The Tempest",
  "The readiness is all. - William Shakespeare, Hamlet",
  "All things are ready, if our mind be so. - William Shakespeare, Henry V",
  "No profit grows where is no pleasure ta'en. - William Shakespeare, The Taming of the Shrew",
  "How poor are they that have not patience! - William Shakespeare, Othello",
  "The robbed that smiles steals something from the thief. - William Shakespeare, Othello",
  "If music be the food of love, play on. - William Shakespeare, Twelfth Night",
  "Action is eloquence. - William Shakespeare, Coriolanus",
  "Brevity is the soul of wit. - William Shakespeare, Hamlet",
  "We burn daylight. - William Shakespeare, Romeo and Juliet",
  "The quality of mercy is not strained. - William Shakespeare, The Merchant of Venice",
  "Lost time is never found again. - Benjamin Franklin",
  "Diligence is the mother of good luck. - Benjamin Franklin",
  "An investment in knowledge pays the best interest. - Benjamin Franklin",
  "There are no gains without pains. - Benjamin Franklin",
  "Little strokes fell great oaks. - Benjamin Franklin",
  "He that can have patience can have what he will. - Benjamin Franklin",
  "He that is good for making excuses is seldom good for anything else. - Benjamin Franklin",
  "Never leave that till tomorrow which you can do today. - Benjamin Franklin",
  "Early to bed and early to rise makes a man healthy, wealthy, and wise. - Benjamin Franklin",
  "The doors of wisdom are never shut. - Benjamin Franklin",
  "If you would be loved, love and be lovable. - Benjamin Franklin",
  "When the well is dry, we know the worth of water. - Benjamin Franklin",
  "An ounce of prevention is worth a pound of cure. - Benjamin Franklin",
  "Employ thy time well, if thou meanest to gain leisure. - Benjamin Franklin",
  "The eye of the master will do more work than both his hands. - Benjamin Franklin",
  "Beware of little expenses; a small leak will sink a great ship. - Benjamin Franklin",
  "The cat in gloves catches no mice. - Benjamin Franklin",
  "God helps them that help themselves. - Benjamin Franklin",
  "A penny saved is a penny earned. - Benjamin Franklin",
  "He that rises late must trot all day. - Benjamin Franklin",
  "A life of leisure and a life of laziness are two things. - Benjamin Franklin",
  "Go confidently in the direction of your dreams; live the life you have imagined. - Henry David Thoreau",
  "Things do not change; we change. - Henry David Thoreau",
  "Simplify, simplify. - Henry David Thoreau",
  "Our life is frittered away by detail. Simplify, simplify. - Henry David Thoreau",
  "The price of anything is the amount of life you exchange for it. - Henry David Thoreau",
  "If you have built castles in the air, your work need not be lost; now put foundations under them. - Henry David Thoreau",
  "The mass of men lead lives of quiet desperation. - Henry David Thoreau",
  "Rather than love, than money, than fame, give me truth. - Henry David Thoreau",
  "What old people say you cannot do, you try and find you can. - Henry David Thoreau",
  "I know of no more encouraging fact than the unquestionable ability of man to elevate his life by conscious endeavor. - Henry David Thoreau",
  "As if you could kill time without injuring eternity. - Henry David Thoreau",
  "I wanted to live deep and suck out all the marrow of life. - Henry David Thoreau",
  "You must live in the present, launch yourself on every wave, find your eternity in each moment. - Henry David Thoreau",
  "The only obligation which I have a right to assume is to do at any time what I think right. - Henry David Thoreau",
  "A foolish consistency is the hobgoblin of little minds. - Ralph Waldo Emerson",
  "To be great is to be misunderstood. - Ralph Waldo Emerson",
  "Trust thyself: every heart vibrates to that iron string. - Ralph Waldo Emerson",
  "Nothing can bring you peace but yourself. - Ralph Waldo Emerson",
  "Nothing great was ever achieved without enthusiasm. - Ralph Waldo Emerson",
  "The first wealth is health. - Ralph Waldo Emerson",
  "The reward of a thing well done is to have done it. - Ralph Waldo Emerson",
  "Write it on your heart that every day is the best day in the year. - Ralph Waldo Emerson",
  "Every artist was first an amateur. - Ralph Waldo Emerson",
  "The years teach much which the days never know. - Ralph Waldo Emerson",
  "The only way to have a friend is to be one. - Ralph Waldo Emerson",
  "Adopt the pace of nature: her secret is patience. - Ralph Waldo Emerson",
  "A house divided against itself cannot stand. - Abraham Lincoln",
  "Those who deny freedom to others deserve it not for themselves. - Abraham Lincoln",
  "The dogmas of the quiet past are inadequate to the stormy present. - Abraham Lincoln",
  "With malice toward none; with charity for all. - Abraham Lincoln",
  "I do the very best I know how—the very best I can; and I mean to keep on doing so until the end. - Abraham Lincoln",
  "Let us have faith that right makes might, and in that faith, let us, to the end, dare to do our duty as we understand it. - Abraham Lincoln",
  "If there is no struggle, there is no progress. - Frederick Douglass",
  "Power concedes nothing without a demand. It never did and it never will. - Frederick Douglass",
  "I would unite with anybody to do right and with nobody to do wrong. - Frederick Douglass",
  "Knowledge makes a man unfit to be a slave. - Frederick Douglass",
  "The limits of tyrants are prescribed by the endurance of those whom they oppress. - Frederick Douglass",
  "I exist as I am, that is enough. - Walt Whitman",
  "Resist much, obey little. - Walt Whitman",
  "Do I contradict myself? Very well then I contradict myself; I am large, I contain multitudes. - Walt Whitman",
  "To me, every hour of the light and dark is a miracle. - Walt Whitman",
  "Nothing is ever really lost, or can be lost. - Walt Whitman",
  "The powerful play goes on, and you may contribute a verse. - Walt Whitman",
  "I sound my barbaric yawp over the roofs of the world. - Walt Whitman",
  "If I can stop one heart from breaking, I shall not live in vain. - Emily Dickinson",
  "Hope is the thing with feathers that perches in the soul. - Emily Dickinson",
  "Forever is composed of nows. - Emily Dickinson",
  "I dwell in Possibility. - Emily Dickinson",
  "Not knowing when the dawn will come, I open every door. - Emily Dickinson",
  "Success is counted sweetest by those who ne'er succeed. - Emily Dickinson",
  "Tell all the truth but tell it slant. - Emily Dickinson",
  "A word is dead when it is said, some say; I say it just begins to live that day. - Emily Dickinson",
  "The miserable have no other medicine but only hope. - William Shakespeare, Measure for Measure",
  "A fool thinks himself to be wise, but a wise man knows himself to be a fool. - William Shakespeare, As You Like It",
  "There is no darkness but ignorance. - William Shakespeare, Twelfth Night",
  "Some are born great, some achieve greatness, and some have greatness thrust upon them. - William Shakespeare, Twelfth Night",
  "We are such stuff as dreams are made on. - William Shakespeare, The Tempest",
  "Love looks not with the eyes, but with the mind. - William Shakespeare, A Midsummer Night's Dream",
  "The course of true love never did run smooth. - William Shakespeare, A Midsummer Night's Dream",
  "Things base and vile, holding no quantity, love can transpose to form and dignity. - William Shakespeare, A Midsummer Night's Dream",
  "One today is worth two tomorrows. - Benjamin Franklin",
  "The sleeping fox catches no poultry. - Benjamin Franklin",
  "He that waits upon fortune is never sure of a dinner. - Benjamin Franklin",
  "Experience keeps a dear school, but fools will learn in no other. - Benjamin Franklin",
  "Nothing is at last sacred but the integrity of your own mind. - Ralph Waldo Emerson",
  "Insist on yourself; never imitate. - Ralph Waldo Emerson",
  "The creation of a thousand forests is in one acorn. - Ralph Waldo Emerson",
  "The universe is wider than our views of it. - Henry David Thoreau",
  "I went to the woods because I wished to live deliberately. - Henry David Thoreau",
  "We never know how high we are till we are called to rise. - Emily Dickinson",
  "Afoot and light-hearted I take to the open road. - Walt Whitman",
  "I celebrate myself, and sing myself. - Walt Whitman",
  "All truths wait in all things. - Walt Whitman"
];
const sourcedQuotes = [
  { text: "We do not have a very short time assigned to us, but we lose a great deal of it.", author: "Seneca", source: "On the Shortness of Life", url: "https://www.gutenberg.org/ebooks/64576" },
  { text: "Look within; within is the fountain of all good.", author: "Marcus Aurelius", source: "Meditations", url: "https://www.gutenberg.org/ebooks/2680" },
  { text: "I went to the woods because I wished to live deliberately.", author: "Henry David Thoreau", source: "Walden", url: "https://www.gutenberg.org/ebooks/205" },
  { text: "I do not wish them to have power over men; but over themselves.", author: "Mary Wollstonecraft", source: "A Vindication of the Rights of Woman", url: "https://www.gutenberg.org/ebooks/3420" },
  { text: "I am no bird; and no net ensnares me.", author: "Charlotte Brontë", source: "Jane Eyre", url: "https://www.gutenberg.org/ebooks/1260" },
  { text: "I'm not afraid of storms, for I'm learning how to sail my ship.", author: "Louisa May Alcott", source: "Little Women", url: "https://www.gutenberg.org/ebooks/514" }
];
const quoteEntries = [
  ...quotes.map((quote) => {
    const sourced = sourcedQuotes.find(({ text, author }) => quote === `${text} - ${author}`);
    return { quote, source: sourced?.source || "", url: sourced?.url || "" };
  }),
  ...sourcedQuotes
    .filter(({ text, author }) => !quotes.includes(`${text} - ${author}`))
    .map(({ text, author, source, url }) => ({ quote: `${text} - ${author}`, source, url }))
];
const QUOTE_HISTORY_STORAGE_KEY = "lumevineRecentQuoteHistoryV1";
const QUOTE_REPEAT_HISTORY_LIMIT = 150;
let recentQuoteIndexes = [];

function loadRecentQuoteIndexes() {
  if (recentQuoteIndexes.length) return recentQuoteIndexes;
  try {
    const parsed = JSON.parse(localStorage.getItem(QUOTE_HISTORY_STORAGE_KEY) || "[]");
    recentQuoteIndexes = Array.isArray(parsed)
      ? parsed.map((value) => Number(value)).filter((value) => Number.isInteger(value))
      : [];
  } catch (_) {
    recentQuoteIndexes = [];
  }
  return recentQuoteIndexes;
}

function saveRecentQuoteIndexes() {
  try {
    localStorage.setItem(QUOTE_HISTORY_STORAGE_KEY, JSON.stringify(recentQuoteIndexes));
  } catch (_) {}
}

function pickNonRepeatingQuote() {
  if (!quoteEntries.length) return null;
  const validHistory = loadRecentQuoteIndexes().filter((index) => index >= 0 && index < quoteEntries.length);
  const avoidCount = Math.min(QUOTE_REPEAT_HISTORY_LIMIT, Math.max(0, quoteEntries.length - 1));
  const recent = avoidCount > 0 ? validHistory.slice(-avoidCount) : [];
  const candidates = quoteEntries
    .map((entry, index) => ({ entry, index }))
    .filter((entry) => !recent.includes(entry.index));
  const source = candidates.length ? candidates : quoteEntries.map((entry, index) => ({ entry, index }));
  const picked = source[Math.floor(Math.random() * source.length)] || source[0];
  recentQuoteIndexes = [...validHistory, picked.index].slice(-Math.max(1, avoidCount));
  saveRecentQuoteIndexes();
  return picked.entry || null;
}

function newQuote(){
  const entry = pickNonRepeatingQuote();
  if (!quoteDisplay || !entry) return;
  const rawQuote = entry.quote;
  const splitIndex = rawQuote.lastIndexOf(" - ");
  const quoteText = splitIndex < 0 ? rawQuote : rawQuote.slice(0, splitIndex).trim();
  const authorText = splitIndex < 0 ? "" : rawQuote.slice(splitIndex + 3).trim();
  const text = document.createElement("span");
  text.className = "quote-text";
  text.textContent = `“${quoteText}”`;
  quoteDisplay.replaceChildren(text);

  if (authorText || entry.source) {
    const attribution = document.createElement("span");
    attribution.className = "quote-attribution";
    if (authorText) attribution.append(document.createTextNode(`— ${authorText}`));
    if (entry.source && entry.url) {
      const sourceLink = document.createElement("a");
      sourceLink.className = "quote-source-link";
      sourceLink.href = entry.url;
      sourceLink.target = "_blank";
      sourceLink.rel = "noopener noreferrer";
      sourceLink.textContent = `Source: ${entry.source}`;
      attribution.append(sourceLink);
    }
    quoteDisplay.appendChild(attribution);
  }
}
newQuote();

// Gratitude
function renderGratitude(entry) {
  clearStatusState(gratitudeLogs);
  const row = document.createElement("div");
  row.className = "item-row";
  row.dataset.gratitudeId = String(entry.id || "");
  const rawTime = entry.time?.toDate?.() ?? new Date(entry.time || getServerNowDate().getTime());

  const label = document.createElement("span");
  label.className = "item-text";
  label.textContent = `${rawTime.toLocaleTimeString()} - ${entry.text}`;

  const actions = document.createElement("div");
  actions.className = "item-actions";

  const editBtn = document.createElement("button");
  editBtn.textContent = "✏️";
  editBtn.onclick = async () => {
    const nextText = await appPrompt("Edit gratitude", entry.text || "", { title: "Edit gratitude" });
    if (!nextText || !nextText.trim()) return;

    const user = auth.currentUser;
    if (!user || !entry.id) return;

    try {
      await fsUpdateDoc(doc(db, "users", user.uid, "gratitudeLogs", entry.id), {
        text: nextText.trim()
      }, 'gratitudeLogs');
      entry.text = nextText.trim();
      label.textContent = `${rawTime.toLocaleTimeString()} - ${entry.text}`;
      const listIndex = gratitudeEntries.findIndex((item) => item.id === entry.id);
      if (listIndex >= 0) gratitudeEntries[listIndex].text = entry.text;
      updateInsights();
    } catch (err) {
      notifyFirestoreError(err);
    }
  };

  const deleteBtn = document.createElement("button");
  deleteBtn.classList.add("remove-entry-btn");
  deleteBtn.textContent = "🗑️";
  deleteBtn.onclick = async () => {
    const user = auth.currentUser;
    if (!user || !entry.id) {
      const fallbackIndex = gratitudeEntries.findIndex((item) => item.id === entry.id);
      if (fallbackIndex >= 0) gratitudeEntries.splice(fallbackIndex, 1);
      updateInsights();
      row.remove();
      scheduleEmptyState(gratitudeLogs, ".item-row", getRandomEmptyMessage("gratitude", "No gratitude notes yet — add one small win from today."));
      return;
    }

    try {
      await fsDeleteDoc(doc(db, "users", user.uid, "gratitudeLogs", entry.id));
      const listIndex = gratitudeEntries.findIndex((item) => item.id === entry.id);
      if (listIndex >= 0) gratitudeEntries.splice(listIndex, 1);
      updateInsights();
      updateGratitudeLimitUI();
      row.remove();
      scheduleEmptyState(gratitudeLogs, ".item-row", getRandomEmptyMessage("gratitude", "No gratitude notes yet — add one small win from today."));
    } catch (err) {
      notifyFirestoreError(err);
    }
  };

  actions.append(editBtn, deleteBtn);
  row.append(label, actions);
  gratitudeLogs.appendChild(row);
}

async function loadGratitude(userId) {
  const loadSequence = ++gratitudeLoadSequence;

  try {
    const snapshot = await getDocs(collection(db, "users", userId, "gratitudeLogs"));
    if (loadSequence !== gratitudeLoadSequence || !isActiveDataLoadUser(userId)) return;
    const docs = snapshot.docs
      .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
      .sort((a, b) => {
        const aTime = a.time?.toMillis?.() ?? new Date(a.time || 0).getTime();
        const bTime = b.time?.toMillis?.() ?? new Date(b.time || 0).getTime();
        return aTime - bTime;
      });

    const todayKey = getTodayKey();
    let renderedCount = 0;
    gratitudeLogs.replaceChildren();
    gratitudeEntries.length = 0;
    docs.forEach((entry) => {
      const rawTime = entry.time?.toDate?.() ?? new Date(entry.time || getServerNowDate().getTime());
      gratitudeEntries.push({ ...entry, time: rawTime });
      if (dateToKey(rawTime) === todayKey) {
        renderGratitude({ ...entry, time: rawTime });
        renderedCount += 1;
      }
    });
    if (!renderedCount) {
      setEmptyState(gratitudeLogs, getRandomEmptyMessage("gratitude", "No gratitude notes yet — add one small win from today."));
    }
    updateGratitudeLimitUI();
    updateInsights();
  } catch (err) {
    if (loadSequence !== gratitudeLoadSequence || !isActiveDataLoadUser(userId)) return;
    if (!gratitudeEntries.length) {
      setEmptyState(gratitudeLogs, getRandomEmptyMessage("gratitude", "No gratitude notes yet — add one small win from today."));
    }
    notifyFirestoreError(err);
  }
}

async function saveGratitude(){
  if (gratitudeSubmitting) return;
  const user = auth.currentUser;
  if (!user) {
    showToast("Please sign in first.");
    return;
  }

  const t=gratitudeInput.value.trim();
  if(!t)return;

  gratitudeSubmitting = true;
  if (gratitudeSaveBtn) gratitudeSaveBtn.disabled = true;

  const optimisticGratitude = {
    id: `pending-${Date.now()}`,
    text: t,
    time: getServerNowDate()
  };
  gratitudeEntries.push(optimisticGratitude);
  renderGratitude(optimisticGratitude);
  updateInsights();
  gratitudeInput.value = "";
  showToast("Saving gratitude note...", { duration: 600000 });

  try {
    await ensureDailyUsageCurrent(user.uid);

    const quotaResult = await reserveDailyQuota(user.uid, "gratitudeCount", GRATITUDE_DAILY_LIMIT);
    if (!quotaResult.ok) {
      await loadGratitude(user.uid);
      if (!gratitudeInput.value) gratitudeInput.value = t;
      if (quotaResult.error) {
        updateGratitudeLimitUI();
        return;
      }
      showToast(buildDailyLimitCountdownMessage(`You’ve reached today’s gratitude limit (${GRATITUDE_DAILY_LIMIT}/day)`));
      updateGratitudeLimitUI();
      return;
    }

    let ref;
    try {
      ref = await addDoc(collection(db, "users", user.uid, "gratitudeLogs"), {
        text: t,
        time: serverTimestamp()
      });
    } catch (err) {
      await loadGratitude(user.uid);
      if (!gratitudeInput.value) gratitudeInput.value = t;
      await rollbackDailyQuota(user.uid, "gratitudeCount");
      notifyFirestoreError(err);
      return;
    }

    const optimisticRow = Array.from(gratitudeLogs?.querySelectorAll(".item-row") || [])
      .find((row) => row.dataset.gratitudeId === optimisticGratitude.id);
    if (optimisticRow) optimisticRow.dataset.gratitudeId = ref.id;
    optimisticGratitude.id = ref.id;
    showToast(`Gratitude saved. ${getRandomCheer()}`);
    updateInsights();
    try {
      await trimCollectionToMaxEntries(user.uid, "gratitudeLogs", MAX_GRATITUDE_ENTRIES, (entryItem) => toDateSafe(entryItem.time)?.getTime?.() || 0);
    } catch (err) {
      await loadGratitude(user.uid);
      notifyFirestoreError(err);
    }
    updateGratitudeLimitUI();
  } catch (err) {
    await loadGratitude(user.uid);
    if (!gratitudeInput.value) gratitudeInput.value = t;
    notifyFirestoreError(err);
  } finally {
    gratitudeSubmitting = false;
    updateGratitudeLimitUI();
  }
}

const EXPORT_SNAPSHOT_DOC_ID = "dataSnapshot";
const EXPORT_SNAPSHOT_CHUNK_SIZE = 700000;
const EXPORT_COOLDOWN_MS = 5 * 60 * 1000;
const PASSWORD_RESET_COOLDOWN_MS = 2 * 60 * 1000;
const EXPORT_TARGET_COLLECTIONS = ["moods", "tasks", "waterIntake", "sleepLogs", "musicSessions", "gratitudeLogs", "aiChats", "challengeHistory", "rescueEvents", "reminders"];

function getOptionalTimestampMs(value) {
  if (!value) return null;

  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }

  if (typeof value === "string" || typeof value === "number") {
    const asDate = new Date(value);
    const ms = asDate.getTime();
    return Number.isFinite(ms) ? ms : null;
  }

  if (typeof value === "object") {
    if (typeof value.toMillis === "function") {
      const ms = value.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof value.seconds === "number") {
      return (value.seconds * 1000) + Math.floor((value.nanoseconds || 0) / 1e6);
    }
    if (typeof value._seconds === "number") {
      return (value._seconds * 1000) + Math.floor((value._nanoseconds || 0) / 1e6);
    }
  }

  return null;
}

function isFriendRequestExpired(entry, nowMs = getServerNowDate().getTime()) {
  const createdMs = Number(entry?.createdAtMs)
    || Number(entry?.updatedAtMs)
    || getOptionalTimestampMs(entry?.createdAt)
    || getOptionalTimestampMs(entry?.updatedAt)
    || getOptionalTimestampMs(entry?.time)
    || 0;
  if (!createdMs) return false;
  return (nowMs - createdMs) > FRIEND_REQUEST_EXPIRY_MS;
}

function applyExportCooldownUI(remainingMs) {
  if (!exportDataBtn) return;
  const safeRemaining = Math.max(0, Number(remainingMs) || 0);
  const coolingDown = safeRemaining > 0;
  exportDataBtn.disabled = coolingDown || isExportingData;
  exportDataBtn.innerText = isExportingData
    ? exportInProgressLabel
    : coolingDown
      ? `Export in ${formatCountdownClock(safeRemaining)}`
      : "Export My Data";
  exportDataBtn.title = isExportingData
    ? "Preparing your secure backup"
    : coolingDown
      ? "Export cooldown active"
      : "";
  exportDataBtn.setAttribute("aria-busy", String(isExportingData));
}

function stopExportCooldownTicker() {
  if (exportCooldownIntervalId) {
    clearInterval(exportCooldownIntervalId);
    exportCooldownIntervalId = null;
  }
}

function updateExportCooldownTicker() {
  const remaining = exportCooldownUntilMs - getServerNowDate().getTime();
  if (remaining <= 0) {
    exportCooldownUntilMs = 0;
    stopExportCooldownTicker();
    applyExportCooldownUI(0);
    return;
  }
  applyExportCooldownUI(remaining);
}

function startExportCooldown(remainingMs) {
  const safeRemaining = Math.max(0, Number(remainingMs) || 0);
  if (safeRemaining <= 0) {
    exportCooldownUntilMs = 0;
    stopExportCooldownTicker();
    applyExportCooldownUI(0);
    return;
  }

  exportCooldownUntilMs = getServerNowDate().getTime() + safeRemaining;
  updateExportCooldownTicker();
  if (!exportCooldownIntervalId) {
    exportCooldownIntervalId = setInterval(updateExportCooldownTicker, 1000);
  }
}

function applyDisplayNameEditCooldownUI(remainingMs) {
  if (!editDisplayNameBtn) return;
  const safeRemaining = Math.max(0, Number(remainingMs) || 0);
  const coolingDown = safeRemaining > 0;
  editDisplayNameBtn.disabled = coolingDown;
  editDisplayNameBtn.innerText = coolingDown
    ? `Edit Display Name in ${formatDisplayNameCooldownClock(safeRemaining)}`
    : "Edit Display Name";
  editDisplayNameBtn.title = coolingDown ? "Display name edit cooldown active" : "";
}

function stopDisplayNameEditCooldownTicker() {
  if (!displayNameEditCooldownIntervalId) return;
  clearInterval(displayNameEditCooldownIntervalId);
  displayNameEditCooldownIntervalId = null;
}

function updateDisplayNameEditCooldownTicker() {
  const remaining = displayNameEditCooldownUntilMs - getServerNowDate().getTime();
  if (remaining <= 0) {
    displayNameEditCooldownUntilMs = 0;
    stopDisplayNameEditCooldownTicker();
    applyDisplayNameEditCooldownUI(0);
    return;
  }
  applyDisplayNameEditCooldownUI(remaining);
}

function startDisplayNameEditCooldown(remainingMs) {
  const safeRemaining = Math.max(0, Number(remainingMs) || 0);
  if (safeRemaining <= 0) {
    displayNameEditCooldownUntilMs = 0;
    stopDisplayNameEditCooldownTicker();
    applyDisplayNameEditCooldownUI(0);
    return;
  }

  displayNameEditCooldownUntilMs = getServerNowDate().getTime() + safeRemaining;
  updateDisplayNameEditCooldownTicker();
  if (!displayNameEditCooldownIntervalId) {
    displayNameEditCooldownIntervalId = setInterval(updateDisplayNameEditCooldownTicker, 1000);
  }
}

function applyAccountPasswordResetCooldownUI(remainingMs) {
  if (!accountResetPasswordBtn) return;
  const safeRemaining = Math.max(0, Number(remainingMs) || 0);
  const coolingDown = safeRemaining > 0;
  accountResetPasswordBtn.disabled = coolingDown;
  accountResetPasswordBtn.innerText = coolingDown
    ? `Change Password in ${formatCountdownClock(safeRemaining)}`
    : "Change Password";
  accountResetPasswordBtn.title = coolingDown ? "Password reset cooldown active" : "";
}

function stopAccountPasswordResetCooldownTicker() {
  if (!accountPasswordResetCooldownIntervalId) return;
  clearInterval(accountPasswordResetCooldownIntervalId);
  accountPasswordResetCooldownIntervalId = null;
}

function updateAccountPasswordResetCooldownTicker() {
  const remaining = accountPasswordResetCooldownUntilMs - getServerNowDate().getTime();
  if (remaining <= 0) {
    accountPasswordResetCooldownUntilMs = 0;
    stopAccountPasswordResetCooldownTicker();
    applyAccountPasswordResetCooldownUI(0);
    return;
  }
  applyAccountPasswordResetCooldownUI(remaining);
}

function startAccountPasswordResetCooldown(remainingMs) {
  const safeRemaining = Math.max(0, Number(remainingMs) || 0);
  if (safeRemaining <= 0) {
    accountPasswordResetCooldownUntilMs = 0;
    stopAccountPasswordResetCooldownTicker();
    applyAccountPasswordResetCooldownUI(0);
    return;
  }

  accountPasswordResetCooldownUntilMs = getServerNowDate().getTime() + safeRemaining;
  updateAccountPasswordResetCooldownTicker();
  if (!accountPasswordResetCooldownIntervalId) {
    accountPasswordResetCooldownIntervalId = setInterval(updateAccountPasswordResetCooldownTicker, 1000);
  }
}

function getDisplayNameCooldownUntilFromProfileData(profileData = {}) {
  const explicitCooldownUntil = Math.max(
    0,
    Number(profileData.displayNameDashboardCooldownUntilMs)
    || getOptionalTimestampMs(profileData.displayNameDashboardCooldownUntil)
    || 0
  );

  const changedAtMs = Math.max(
    0,
    Number(profileData.displayNameDashboardChangedAtMs)
    || getOptionalTimestampMs(profileData.displayNameDashboardChangedAt)
    || 0
  );

  const derivedCooldownUntil = changedAtMs > 0
    ? (changedAtMs + DISPLAY_NAME_EDIT_COOLDOWN_MS)
    : 0;

  return Math.max(explicitCooldownUntil, derivedCooldownUntil);
}

async function getDisplayNameEditCooldownRemainingFromProfile(userId, forceFresh = false) {
  const safeUid = String(userId || "").trim();
  if (!safeUid) return 0;

  try {
    const profileRef = doc(db, "users", safeUid, "settings", "profile");
    const profileSnap = forceFresh ? await getDocWithFreshFallback(profileRef) : await getDoc(profileRef);
    if (!profileSnap.exists()) return 0;
    const profileData = profileSnap.data() || {};
    const cooldownUntilMs = getDisplayNameCooldownUntilFromProfileData(profileData);
    if (!cooldownUntilMs) return 0;
    return Math.max(0, cooldownUntilMs - getServerNowDate().getTime());
  } catch (_) {
    return 0;
  }
}

async function refreshDisplayNameEditCooldownState(userId) {
  if (!userId) {
    startDisplayNameEditCooldown(0);
    return;
  }

  try {
    const remaining = await getDisplayNameEditCooldownRemainingFromProfile(userId, false);
    startDisplayNameEditCooldown(remaining);
  } catch (_) {
    startDisplayNameEditCooldown(0);
  }
}

async function refreshExportCooldownState(userId) {
  if (!userId) {
    startExportCooldown(0);
    return;
  }
  
  // Guard: verify auth state
  if (!auth.currentUser?.uid) {
    structuredLog('warn', 'export.auth_check', 'User not authenticated during export cooldown check');
    startExportCooldown(0);
    return;
  }

  try {
    const snapshotMetaRef = doc(db, "users", userId, "settings", EXPORT_SNAPSHOT_DOC_ID);
    const snapshotMeta = await fsGetDoc(snapshotMetaRef, 'exportSnapshot');
    if (!snapshotMeta.exists) {
      startExportCooldown(0);
      return;
    }

    const meta = snapshotMeta.data || {};
    if (typeof meta !== 'object' || meta === null) {
      structuredLog('warn', 'export.cooldown_data', 'Export metadata malformed');
      startExportCooldown(0);
      return;
    }
    
    const lastExportMs = getOptionalTimestampMs(meta.exportedAt) ?? getOptionalTimestampMs(meta.updatedAt);
    if (!lastExportMs) {
      startExportCooldown(0);
      return;
    }

    const elapsed = getServerNowDate().getTime() - lastExportMs;
    const remaining = EXPORT_COOLDOWN_MS - elapsed;
    startExportCooldown(remaining);
  } catch (err) {
    structuredLog('warn', 'export.cooldown', err?.message || String(err), { userId });
    startExportCooldown(0);
  }
}

function toSnapshotRows(snapshot) {
  return snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }));
}

function splitSnapshotChunks(serialized) {
  const chunks = [];
  for (let index = 0; index < serialized.length; index += EXPORT_SNAPSHOT_CHUNK_SIZE) {
    chunks.push(serialized.slice(index, index + EXPORT_SNAPSHOT_CHUNK_SIZE));
  }
  return chunks.length ? chunks : ["{}"];
}

async function buildExportPayloadForUser(userId, userMeta = {}, dbInstance = db) {
  const profileSnap = await fsGetDoc(doc(dbInstance, "users", userId, "settings", "profile"), "profile");
  const spotifyPlaylistSnap = await fsGetDoc(doc(dbInstance, "users", userId, "settings", "spotifyPlaylist"), "spotifyPlaylist");
  const waterSettingsSnap = await fsGetDoc(doc(dbInstance, "users", userId, "settings", "water"), 'water');
  const sleepSettingsSnap = await fsGetDoc(doc(dbInstance, "users", userId, "settings", "sleep"), 'sleep');
  const dailyRoutineSnap = await fsGetDoc(doc(dbInstance, "users", userId, "settings", "dailyRoutine"), 'dailyRoutine');
  const minimumDayPlanSnap = await fsGetDoc(doc(dbInstance, "users", userId, "settings", "minimumDayPlan"), 'minimumDayPlan');
  const reminderQuietHoursSnap = await fsGetDoc(doc(dbInstance, "users", userId, "settings", "reminderQuietHours"), 'reminderQuietHours');
  const dailyChallengeSnap = await fsGetDoc(doc(dbInstance, "users", userId, "settings", "dailyChallenge"), 'dailyChallenge');
  const weeklyTargetsSnap = await fsGetDoc(doc(dbInstance, "users", userId, "settings", "weeklyTargets"), 'weeklyTargets');
  const habitQuestSnap = await fsGetDoc(doc(dbInstance, "users", userId, "settings", "habitQuest"), 'habitQuest');
  const insightsSnap = await fsGetDoc(doc(dbInstance, "users", userId, "insights", "current"), 'insightsCurrent');
  const insightsBarGraphsSnap = await fsGetDoc(doc(dbInstance, "users", userId, "insights", "barGraphs"), 'insightsBarGraphs');

  const [
    moodsSnap,
    tasksSnap,
    waterSnap,
    sleepSnap,
    musicSessionsSnap,
    gratitudeSnap,
    aiSnap,
    challengeHistorySnap,
    rescueEventsSnap,
    remindersSnap
  ] = await Promise.all([
    getDocs(collection(dbInstance, "users", userId, "moods")),
    getDocs(collection(dbInstance, "users", userId, "tasks")),
    getDocs(collection(dbInstance, "users", userId, "waterIntake")),
    getDocs(collection(dbInstance, "users", userId, "sleepLogs")),
    getDocs(collection(dbInstance, "users", userId, "musicSessions")),
    getDocs(collection(dbInstance, "users", userId, "gratitudeLogs")),
    getDocs(collection(dbInstance, "users", userId, "aiChats")),
    getDocs(collection(dbInstance, "users", userId, "challengeHistory")),
    getDocs(collection(dbInstance, "users", userId, "rescueEvents")),
    getDocs(collection(dbInstance, "users", userId, "reminders"))
  ]);

  return {
    exportedAt: getServerNowDate().toISOString(),
    user: {
      uid: userMeta.uid || userId,
      email: userMeta.email || null,
      name: userMeta.name || null
    },
    theme: normalizeTheme(profileSnap.exists ? profileSnap.data?.theme : ""),
    spotifyPlaylist: spotifyPlaylistSnap.exists ? spotifyPlaylistSnap.data : null,
    waterSettings: waterSettingsSnap.exists ? waterSettingsSnap.data : null,
    sleepSettings: sleepSettingsSnap.exists ? sleepSettingsSnap.data : null,
    dailyRoutine: dailyRoutineSnap.exists ? dailyRoutineSnap.data : null,
    minimumDayPlan: minimumDayPlanSnap.exists ? minimumDayPlanSnap.data : null,
    reminderQuietHours: reminderQuietHoursSnap.exists ? reminderQuietHoursSnap.data : null,
    dailyChallengeSettings: dailyChallengeSnap.exists ? dailyChallengeSnap.data : null,
    weeklyTargets: weeklyTargetsSnap.exists ? weeklyTargetsSnap.data : null,
    habitQuest: habitQuestSnap.exists ? habitQuestSnap.data : null,
    insightsCurrent: insightsSnap.exists ? insightsSnap.data : null,
    insightsBarGraphs: insightsBarGraphsSnap.exists ? insightsBarGraphsSnap.data : null,
    moods: toSnapshotRows(moodsSnap),
    tasks: toSnapshotRows(tasksSnap),
    waterIntake: toSnapshotRows(waterSnap),
    sleepLogs: toSnapshotRows(sleepSnap),
    musicSessions: toSnapshotRows(musicSessionsSnap),
    gratitudeLogs: toSnapshotRows(gratitudeSnap),
    aiChats: toSnapshotRows(aiSnap),
    challengeHistory: toSnapshotRows(challengeHistorySnap),
    rescueEvents: toSnapshotRows(rescueEventsSnap),
    reminders: toSnapshotRows(remindersSnap)
  };
}

async function replaceUserSnapshotInFirebase(userId, payload, dbInstance = db) {
  const snapshotDocRef = doc(dbInstance, "users", userId, "settings", EXPORT_SNAPSHOT_DOC_ID);
  const chunksRef = collection(snapshotDocRef, "chunks");

  const existingChunkSnap = await getDocs(chunksRef);
  await Promise.all(existingChunkSnap.docs.map((docSnap) => deleteDoc(docSnap.ref)));

  const serialized = JSON.stringify(payload || {});
  const chunks = splitSnapshotChunks(serialized);

  await Promise.all(chunks.map((chunk, index) => setDoc(doc(chunksRef, String(index).padStart(4, "0")), {
    index,
    chunk,
    updatedAt: serverTimestamp()
  }, { merge: true })));

  await setDoc(snapshotDocRef, {
    schemaVersion: 1,
    chunkCount: chunks.length,
    exportedAt: payload?.exportedAt || getServerNowDate().toISOString(),
    updatedAt: serverTimestamp()
  }, { merge: true });
}

async function readUserSnapshotFromFirebase(userId, dbInstance = db) {
  const snapshotDocRef = doc(dbInstance, "users", userId, "settings", EXPORT_SNAPSHOT_DOC_ID);
  const snapshotMeta = await getDoc(snapshotDocRef);
  if (!snapshotMeta.exists()) return null;

  const chunksSnap = await getDocs(collection(snapshotDocRef, "chunks"));
  if (!chunksSnap.size) {
    const legacyPayload = snapshotMeta.data()?.payload;
    return legacyPayload && typeof legacyPayload === "object" ? legacyPayload : null;
  }

  const ordered = chunksSnap.docs
    .map((docSnap) => ({
      index: Number(docSnap.data()?.index) || 0,
      chunk: String(docSnap.data()?.chunk || "")
    }))
    .sort((a, b) => a.index - b.index);

  const serialized = ordered.map((item) => item.chunk).join("");
  if (!serialized.trim()) return null;
  return JSON.parse(serialized);
}

async function exportAllData() {
  if (isExportingData) return;
  const user = auth.currentUser;
  if (!user) {
    showToast("Please sign in first.");
    return;
  }

  try {
    const localRemaining = exportCooldownUntilMs - getServerNowDate().getTime();
    if (localRemaining > 0) {
      showToast(`Export cooldown active. Try again in ${formatCountdownClock(localRemaining)}.`);
      return;
    }

    isExportingData = true;
    exportInProgressLabel = "Preparing export…";
    applyExportCooldownUI(0);

    const snapshotMetaRef = doc(db, "users", user.uid, "settings", EXPORT_SNAPSHOT_DOC_ID);
    const snapshotMeta = await getDoc(snapshotMetaRef);
    if (snapshotMeta.exists()) {
      const meta = snapshotMeta.data() || {};
      const lastExportMs = getOptionalTimestampMs(meta.exportedAt) ?? getOptionalTimestampMs(meta.updatedAt);
      if (lastExportMs) {
        const elapsed = getServerNowDate().getTime() - lastExportMs;
        const remaining = EXPORT_COOLDOWN_MS - elapsed;
        if (remaining > 0) {
          startExportCooldown(remaining);
          showToast(`Export cooldown active. Try again in ${formatCountdownClock(remaining)}.`);
          return;
        }
      }
    }

    const payload = await buildExportPayloadForUser(user.uid, {
      uid: user.uid,
      email: user.email || null,
      name: user.displayName || null
    }, db);
    exportInProgressLabel = "Saving backup…";
    applyExportCooldownUI(0);
    await replaceUserSnapshotInFirebase(user.uid, payload, db);
    startExportCooldown(EXPORT_COOLDOWN_MS);
    showToast("Cloud backup saved. Your previous backup was replaced.");
  } catch (err) {
    notifyFirestoreError(err);
  } finally {
    isExportingData = false;
    updateExportCooldownTicker();
  }
}

function normalizeExportTime(value) {
  if (!value) return getServerNowDate();

  if (typeof value === "string" || typeof value === "number") {
    const asDate = new Date(value);
    if (!Number.isNaN(asDate.getTime())) return asDate;
  }

  if (typeof value === "object") {
    if (typeof value.seconds === "number") {
      return new Date((value.seconds * 1000) + Math.floor((value.nanoseconds || 0) / 1e6));
    }
    if (typeof value._seconds === "number") {
      return new Date((value._seconds * 1000) + Math.floor((value._nanoseconds || 0) / 1e6));
    }
  }

  const fallback = new Date(value);
  if (!Number.isNaN(fallback.getTime())) return fallback;
  return getServerNowDate();
}

function setImportTransferError(message = "") {
  const isBackoffMessage = String(message || "").includes("Too many failed import attempts");
  if (!isBackoffMessage) stopImportBackoffCooldownTicker();
  if (!importTransferError) return;
  importTransferError.innerText = message || "";
  importTransferError.style.display = message ? "block" : "none";
}

function stopImportBackoffCooldownTicker() {
  if (importBackoffCooldownIntervalId) {
    clearInterval(importBackoffCooldownIntervalId);
    importBackoffCooldownIntervalId = null;
  }
  importBackoffCooldownEmail = "";
}

function updateImportBackoffCooldownTicker() {
  const sourceEmail = String(importBackoffCooldownEmail || "").trim();
  if (!sourceEmail || importTransferModal?.style?.display !== "flex") {
    stopImportBackoffCooldownTicker();
    return;
  }

  const remainingMs = getAuthBackoffRemainingMs("import", sourceEmail);
  if (remainingMs <= 0) {
    stopImportBackoffCooldownTicker();
    setImportTransferError("");
    return;
  }

  setImportTransferError(`Too many failed import attempts. Try again in ${formatCountdownClock(remainingMs)}.`);
}

function startImportBackoffCooldownTicker(sourceEmail, remainingMs = 0) {
  const normalizedEmail = String(sourceEmail || "").trim();
  if (!normalizedEmail) {
    stopImportBackoffCooldownTicker();
    return;
  }

  const currentRemaining = getAuthBackoffRemainingMs("import", normalizedEmail);
  const safeRemaining = Math.max(Number(remainingMs) || 0, currentRemaining);
  if (safeRemaining <= 0) {
    stopImportBackoffCooldownTicker();
    setImportTransferError("");
    return;
  }

  importBackoffCooldownEmail = normalizedEmail;
  setImportTransferError(`Too many failed import attempts. Try again in ${formatCountdownClock(safeRemaining)}.`);
  if (!importBackoffCooldownIntervalId) {
    importBackoffCooldownIntervalId = setInterval(updateImportBackoffCooldownTicker, 1000);
  }
}

function setImportTransferBusy(isBusy) {
  importTransferSubmitting = !!isBusy;
  if (importTransferConfirmBtn) {
    importTransferConfirmBtn.disabled = !!isBusy;
    importTransferConfirmBtn.innerText = isBusy ? "Importing..." : "Import";
  }
  if (importTransferCancelBtn) {
    importTransferCancelBtn.disabled = !!isBusy;
  }
  if (importSourceEmailInput) importSourceEmailInput.disabled = !!isBusy;
  if (importSourcePasswordInput) importSourcePasswordInput.disabled = !!isBusy;
}

function closeImportTransferModal(event, force = false) {
  if (event?.target && event.target !== importTransferModal) return;
  if (importTransferSubmitting && !force) return;
  if (importTransferModal) importTransferModal.style.display = "none";
  setImportTransferError("");
}

function startImportData() {
  const destinationUser = auth.currentUser;
  if (!destinationUser) {
    showToast("Please sign in first.");
    return;
  }
  if (importTransferModal) importTransferModal.style.display = "flex";
  ensureAppBackGuardState("import-modal", true);
  setImportTransferBusy(false);
  setImportTransferError("");
  if (importSourceEmailInput) {
    importSourceEmailInput.value = "";
    importSourceEmailInput.focus();
  }
  if (importSourcePasswordInput) importSourcePasswordInput.value = "";
}

async function submitImportTransfer() {
  if (importTransferSubmitting) return;

  const destinationUser = auth.currentUser;
  if (!destinationUser) {
    setImportTransferError("Please sign in first.");
    return;
  }

  const sourceEmail = String(importSourceEmailInput?.value || "").trim();
  const sourcePassword = String(importSourcePasswordInput?.value || "");
  if (!sourceEmail) {
    setImportTransferError("Source email is required.");
    return;
  }
  if (!sourcePassword) {
    setImportTransferError("Source password is required.");
    return;
  }

  const importBackoffRemaining = getAuthBackoffRemainingMs("import", sourceEmail);
  if (importBackoffRemaining > 0) {
    startImportBackoffCooldownTicker(sourceEmail, importBackoffRemaining);
    if (importSourcePasswordInput) importSourcePasswordInput.focus();
    return;
  }

  const confirmed = await appConfirm(`Warning: current data will be replaced with the backup from ${sourceEmail}. Continue?`, { title: "Replace current data", confirmText: "Replace data" });
  if (!confirmed) return;

  setImportTransferBusy(true);
  setImportTransferError("");

  let payload = null;
  let sourceUserId = "";
  let stage = "auth";
  const { transferAuth, transferDb } = getTransferClients();

  try {
    await signInWithEmailAndPassword(transferAuth, sourceEmail, sourcePassword);
    const sourceUser = transferAuth.currentUser;
    if (!sourceUser) {
      setImportTransferError("Could not authenticate source account.");
      return;
    }

    clearAuthBackoffState("import", sourceEmail);
    sourceUserId = String(sourceUser.uid || "").trim();

    payload = await readUserSnapshotFromFirebase(sourceUser.uid, transferDb);
    if (!payload) {
      setImportTransferError("No export backup found in source account. Export there first.");
      return;
    }
    stage = "import";
    const importSummary = await applyImportPayloadToCurrentUser(destinationUser, payload);
    const alertResult = await queueSourceImportSecurityAlert(sourceUserId, destinationUser.email || "", destinationUser.uid || "", transferDb);
    closeImportTransferModal(null, true);
    if (!alertResult?.ok) {
      showToast("Import complete. Source account warning could not be saved.");
    } else if (!importSummary.hasCoreData) {
      showToast("Import completed. Source account will see a security warning on next login.");
    } else {
      showToast("Data import complete. Source account will see a security warning on next login.");
    }
  } catch (err) {
    if (stage === "auth") {
      const code = String(err?.code || "");
      if (
        code === "auth/invalid-credential"
        || code === "auth/user-not-found"
        || code === "auth/wrong-password"
        || code === "auth/invalid-email"
      ) {
        const backoff = registerAuthBackoffFailure("import", sourceEmail);
        if (backoff.remainingMs > 0) {
          startImportBackoffCooldownTicker(sourceEmail, backoff.remainingMs);
        } else {
          setImportTransferError("Incorrect email or password.");
        }
        if (importSourcePasswordInput) importSourcePasswordInput.value = "";
      } else {
        setImportTransferError("Could not verify source account. Please try again.");
        notifyFirestoreError(err);
      }
    } else {
      setImportTransferError("Import failed. Please try again.");
      notifyFirestoreError(err);
    }
  } finally {
    try {
      if (transferAuth.currentUser) await signOut(transferAuth);
    } catch (_) {}
    setImportTransferBusy(false);
    if (stage === "auth" && importTransferModal?.style?.display === "flex" && importSourcePasswordInput) {
      importSourcePasswordInput.focus();
    }
  }
}

async function clearUserCollection(userId, collectionName) {
  const snapshot = await getDocs(collection(db, "users", userId, collectionName));
  await Promise.all(snapshot.docs.map((docSnap) => deleteDoc(docSnap.ref)));
}

async function applyImportPayloadToCurrentUser(user, payload) {
  if (!user || !payload || typeof payload !== "object") {
    return { hasCoreData: false };
  }

  await Promise.all(EXPORT_TARGET_COLLECTIONS.map((name) => clearUserCollection(user.uid, name)));
  await deleteDoc(doc(db, "users", user.uid, "settings", "water")).catch((err) => structuredLog('warn', 'import.delete.water', err?.message || String(err)));
  await deleteDoc(doc(db, "users", user.uid, "settings", "spotifyPlaylist"));
  clearReminderQuietHoursDraft(user.uid);
  await deleteDoc(doc(db, "users", user.uid, "settings", "sleep")).catch((err) => structuredLog('warn', 'import.delete.sleep', err?.message || String(err)));
  await deleteDoc(doc(db, "users", user.uid, "settings", "dailyChallenge")).catch((err) => structuredLog('warn', 'import.delete.challenge', err?.message || String(err)));
  await deleteDoc(doc(db, "users", user.uid, "settings", "weeklyTargets")).catch((err) => structuredLog('warn', 'import.delete.weekly', err?.message || String(err)));
  await deleteDoc(doc(db, "users", user.uid, "settings", "habitQuest")).catch((err) => structuredLog('warn', 'import.delete.quest', err?.message || String(err)));
  await deleteDoc(doc(db, "users", user.uid, "settings", "dailyRoutine")).catch((err) => structuredLog('warn', 'import.delete.routine', err?.message || String(err)));
  await deleteDoc(doc(db, "users", user.uid, "settings", "minimumDayPlan")).catch((err) => structuredLog('warn', 'import.delete.minimumDay', err?.message || String(err)));
  await deleteDoc(doc(db, "users", user.uid, "settings", "reminderQuietHours")).catch((err) => structuredLog('warn', 'import.delete.reminderQuietHours', err?.message || String(err)));
  await deleteDoc(doc(db, "users", user.uid, "insights", "current")).catch((err) => structuredLog('warn', 'import.delete.current', err?.message || String(err)));
  await deleteDoc(doc(db, "users", user.uid, "insights", "barGraphs")).catch((err) => structuredLog('warn', 'import.delete.graphs', err?.message || String(err)));
  persistedBarGraphs = null;
  persistedBehaviorPatterns = null;

  const importedTheme = normalizeTheme(payload.theme);
  if (importedTheme) {
    await setDoc(doc(db, "users", user.uid, "settings", "profile"), {
      theme: importedTheme,
      updatedAt: serverTimestamp()
    }, { merge: true });
    applyTheme(importedTheme, user.uid);
  }

  const importedSpotifyPlaylistId = parseSpotifyPlaylistId(payload.spotifyPlaylist?.playlistId);
  if (importedSpotifyPlaylistId) {
    await setDoc(doc(db, "users", user.uid, "settings", "spotifyPlaylist"), {
      playlistId: importedSpotifyPlaylistId,
      updatedAt: normalizeExportTime(payload.spotifyPlaylist?.updatedAt) || serverTimestamp()
    }, { merge: true });
  }

  const moods = Array.isArray(payload.moods) ? payload.moods : [];
  const tasks = Array.isArray(payload.tasks) ? payload.tasks : [];
  const waterIntake = Array.isArray(payload.waterIntake) ? payload.waterIntake : [];
  const sleepLogs = Array.isArray(payload.sleepLogs) ? payload.sleepLogs : [];
  const musicSessionsPayload = Array.isArray(payload.musicSessions) ? payload.musicSessions : [];
  const gratitudeLogs = Array.isArray(payload.gratitudeLogs) ? payload.gratitudeLogs : [];
  const aiChats = Array.isArray(payload.aiChats) ? payload.aiChats : [];
  const challengeHistory = Array.isArray(payload.challengeHistory) ? payload.challengeHistory : [];
  const rescueEventsPayload = Array.isArray(payload.rescueEvents) ? payload.rescueEvents : [];
  const remindersPayload = Array.isArray(payload.reminders) ? payload.reminders : [];

  await Promise.all(moods.map((entry) => addDoc(collection(db, "users", user.uid, "moods"), {
    mood: entry.mood || "",
    uid: user.uid,
    email: user.email || null,
    time: normalizeExportTime(entry.time)
  })));

  await Promise.all(tasks.map((entry) => {
    const scheduledDateKey = normalizeTaskScheduleDateKey(entry.scheduledDateKey);
    return addDoc(collection(db, "users", user.uid, "tasks"), {
      text: entry.text || "",
      completed: !!entry.completed,
      completedAt: entry.completedAt ? normalizeExportTime(entry.completedAt) : null,
      time: normalizeExportTime(entry.time),
      ...(scheduledDateKey ? { scheduledDateKey } : {})
    });
  }));

  await Promise.all(waterIntake.map((entry) => addDoc(collection(db, "users", user.uid, "waterIntake"), {
    glasses: Number(entry.glasses) || 0,
    time: normalizeExportTime(entry.time)
  })));

  await Promise.all(sleepLogs.map((entry) => addDoc(collection(db, "users", user.uid, "sleepLogs"), {
    hours: Number(entry.hours) || 0,
    time: normalizeExportTime(entry.time)
  })));

  await Promise.all(musicSessionsPayload.map((entry) => {
    const dayKey = String(entry.dayKey || entry.id || dateToKey(normalizeExportTime(entry.time)) || "").trim();
    if (!dayKey) return Promise.resolve();
    return setDoc(doc(db, "users", user.uid, "musicSessions", dayKey), {
      dayKey,
      played: entry.played !== false,
      time: normalizeExportTime(entry.time || entry.updatedAt),
      updatedAt: normalizeExportTime(entry.updatedAt || entry.time)
    }, { merge: true });
  }));

  await Promise.all(gratitudeLogs.map((entry) => addDoc(collection(db, "users", user.uid, "gratitudeLogs"), {
    text: entry.text || "",
    time: normalizeExportTime(entry.time)
  })));

  await Promise.all(aiChats.map((entry) => addDoc(collection(db, "users", user.uid, "aiChats"), {
    userMessage: entry.userMessage || "",
    aiResponse: entry.aiResponse || "",
    aiResponseIsHtml: !!entry.aiResponseIsHtml,
    createdAt: normalizeExportTime(entry.createdAt)
  })));

  await Promise.all(challengeHistory.map((entry) => {
    const dateKey = entry.dateKey || (typeof entry.id === "string" ? entry.id : "");
    if (!dateKey) return Promise.resolve();
    return setDoc(doc(db, "users", user.uid, "challengeHistory", dateKey), {
      completed: !!entry.completed,
      challenge: entry.challenge || "",
      dateKey,
      updatedAt: normalizeExportTime(entry.updatedAt || entry.time)
    }, { merge: true });
  }));

  await Promise.all(rescueEventsPayload.map((entry) => addDoc(collection(db, "users", user.uid, "rescueEvents"), {
    level: entry.level || "",
    reason: entry.reason || "",
    time: normalizeExportTime(entry.time || entry.createdAt || entry.updatedAt)
  })));

  await Promise.all(remindersPayload.map((entry) => {
    const minutes = Math.max(0, Number(entry.minutes) || 0);
    const targetAtMs = Number(entry.targetAtMs) || (getServerNowDate().getTime() + (minutes * 60000));
    return addDoc(collection(db, "users", user.uid, "reminders"), {
      text: entry.text || "",
      minutes,
      targetAtMs,
      scheduledForAtMs: Number(entry.scheduledForAtMs) || targetAtMs,
      createdAt: normalizeExportTime(entry.createdAt || entry.time),
      completed: !!entry.completed,
      completedAt: entry.completedAt ? normalizeExportTime(entry.completedAt) : null,
      allowDuringQuietHours: entry.allowDuringQuietHours === true,
      quietHoursDeferred: entry.quietHoursDeferred === true,
      quietHoursSnoozeDeferred: entry.quietHoursSnoozeDeferred === true
    });
  }));

  if (payload.waterSettings && typeof payload.waterSettings.goal !== "undefined") {
    await setDoc(doc(db, "users", user.uid, "settings", "water"), {
      goal: Number(payload.waterSettings.goal) || 0
    }, { merge: true });
  }

  if (payload.sleepSettings && typeof payload.sleepSettings === "object") {
    await setDoc(doc(db, "users", user.uid, "settings", "sleep"), {
      bedtimeEnabled: !!payload.sleepSettings.bedtimeEnabled,
      bedtimeTime: String(payload.sleepSettings.bedtimeTime || ""),
      bedtimeMeridiem: ""
    }, { merge: true });
  }

  if (payload.minimumDayPlan && typeof payload.minimumDayPlan === "object") {
    const dateKey = String(payload.minimumDayPlan.dateKey || "");
    const energy = String(payload.minimumDayPlan.energy || "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey) && MINIMUM_DAY_ENERGY_LEVELS.has(energy)) {
      const template = getMinimumDayPlanTemplate(user.uid, dateKey, energy, payload.minimumDayPlan.templateId);
      await setDoc(doc(db, "users", user.uid, "settings", "minimumDayPlan"), {
        dateKey,
        energy,
        templateId: template?.id || "",
        updatedAt: normalizeExportTime(payload.minimumDayPlan.updatedAt)
      }, { merge: true });
    }
  }

  if (payload.reminderQuietHours && typeof payload.reminderQuietHours === "object") {
    const startTime = isValidReminderQuietTime(payload.reminderQuietHours.startTime)
      ? payload.reminderQuietHours.startTime
      : "22:00";
    const endTime = isValidReminderQuietTime(payload.reminderQuietHours.endTime)
      ? payload.reminderQuietHours.endTime
      : "08:00";
    await setDoc(doc(db, "users", user.uid, "settings", "reminderQuietHours"), {
      enabled: payload.reminderQuietHours.enabled === true && startTime !== endTime,
      startTime,
      endTime,
      updatedAt: normalizeExportTime(payload.reminderQuietHours.updatedAt)
    }, { merge: true });
  }

  if (payload.dailyChallengeSettings) {
    await setDoc(doc(db, "users", user.uid, "settings", "dailyChallenge"), {
      challenge: payload.dailyChallengeSettings.challenge || "",
      category: payload.dailyChallengeSettings.category || "",
      completed: !!payload.dailyChallengeSettings.completed,
      dateKey: payload.dailyChallengeSettings.dateKey || getTodayKey(),
      poolVersion: Number(payload.dailyChallengeSettings.poolVersion) || 0,
      updatedAt: normalizeExportTime(payload.dailyChallengeSettings.updatedAt)
    }, { merge: true });
  }

  if (payload.weeklyTargets) {
    await setDoc(doc(db, "users", user.uid, "settings", "weeklyTargets"), {
      waterGoal: Number(payload.weeklyTargets.waterGoal) || 0,
      sleepTarget: Number(payload.weeklyTargets.sleepTarget) || 8,
      taskTarget: Number(payload.weeklyTargets.taskTarget) || 5,
      updatedAt: normalizeExportTime(payload.weeklyTargets.updatedAt)
    }, { merge: true });
  }

  if (payload.habitQuest) {
    await setDoc(doc(db, "users", user.uid, "settings", "habitQuest"), {
      dateKey: payload.habitQuest.dateKey || getTodayKey(),
      xp: Number(payload.habitQuest.xp) || 0,
      level: Number(payload.habitQuest.level) || 1,
      shield: !!payload.habitQuest.shield,
      quests: Array.isArray(payload.habitQuest.quests) ? payload.habitQuest.quests : [],
      updatedAt: normalizeExportTime(payload.habitQuest.updatedAt)
    }, { merge: true });
  }

  if (payload.insightsCurrent) {
    await setDoc(doc(db, "users", user.uid, "insights", "current"), {
      ...payload.insightsCurrent,
      updatedAt: normalizeExportTime(payload.insightsCurrent.updatedAt)
    }, { merge: true });
  }

  if (payload.insightsBarGraphs) {
    await setDoc(doc(db, "users", user.uid, "insights", "barGraphs"), {
      ...payload.insightsBarGraphs,
      updatedAt: normalizeExportTime(payload.insightsBarGraphs.updatedAt)
    }, { merge: true });
    persistedBarGraphs = payload.insightsBarGraphs;
  }

  await Promise.all([
    loadDailyChallenge(user.uid),
    loadDailyUsage(user.uid),
    loadMoods(user.uid),
    loadAiChats(user.uid),
    loadTasks(user.uid),
    loadReminders(user.uid),
    loadWeeklyTargets(user.uid),
    loadRescueEvents(user.uid),
    loadHabitQuest(user.uid),
    loadDailyRoutine(user.uid),
    loadMinimumDayPlan(user.uid),
    loadWaterData(user.uid),
    loadSleepData(user.uid),
    loadMusicSessions(user.uid),
    loadBedtimeSettings(user.uid),
    loadGratitude(user.uid)
  ]);

  const hasCoreData = moods.length || tasks.length || gratitudeLogs.length || remindersPayload.length;
  return { hasCoreData: !!hasCoreData };
}

function importDataFileChange(event) {
  if (event?.target) event.target.value = "";
  showToast("File import is deprecated. Use Import Data and source account email/password.");
}

// Daily Challenge
const DAILY_CHALLENGE_POOL_VERSION = 2;
const DAILY_CHALLENGE_POOL = [
  { action: "Choose a bedtime wind-down that feels realistic for tonight, even if it is only a few minutes.", category: "sleep" },
  { action: "Make one small adjustment to your sleep space for comfort, such as light, sound, or temperature.", category: "sleep" },
  { action: "Set aside a note with anything you want to remember tomorrow, then let it wait until morning.", category: "sleep" },
  { action: "Pick a quiet activity to help mark the end of your day, if that sounds helpful.", category: "sleep" },
  { action: "If it suits your schedule, choose a roughly similar time to begin winding down tonight.", category: "sleep" },
  { action: "Put a device somewhere less distracting before bed, if that would make resting easier.", category: "sleep" },
  { action: "Prepare one small thing for tomorrow so you can leave it off your mind tonight.", category: "sleep" },
  { action: "If you wake during the night, try a calm, low-light activity until you feel ready to rest again.", category: "sleep" },
  { action: "Move in a way that feels accessible today: a walk, a stretch, a few steps, or a change of position.", category: "movement" },
  { action: "Take a short, comfortable walk if it fits your body and surroundings today.", category: "movement" },
  { action: "After sitting for a while, change position or gently move your shoulders if that feels good.", category: "movement" },
  { action: "Choose a seated movement or stretch that feels comfortable, or skip movement if rest fits better.", category: "movement" },
  { action: "Put on a song and move in any way you enjoy, or simply listen and let that count.", category: "movement" },
  { action: "Add a little movement to something already in your day, if it is comfortable and practical.", category: "movement" },
  { action: "Try a few gentle hand or wrist movements, or give them a rest if that feels better.", category: "movement" },
  { action: "Pick a movement break that matches your energy rather than aiming for a particular amount.", category: "movement" },
  { action: "Pause and name a few things you can see, hear, and feel around you.", category: "mindfulReset" },
  { action: "Notice the support beneath you for a moment, without needing to change how you feel.", category: "mindfulReset" },
  { action: "If comfortable, take a few unforced breaths and stop if focusing on breathing feels unpleasant.", category: "mindfulReset" },
  { action: "Look at one nearby object and notice its color, shape, and texture.", category: "mindfulReset" },
  { action: "Let your hands rest and notice whether your jaw or shoulders can soften on their own.", category: "mindfulReset" },
  { action: "Listen for one nearby sound and one farther away, if that feels comfortable.", category: "mindfulReset" },
  { action: "Take a brief pause to notice what you need in this moment: a break, a next step, or support.", category: "mindfulReset" },
  { action: "Touch a familiar object and notice its texture for a moment, if that feels grounding.", category: "mindfulReset" },
  { action: "Write down one worry and decide whether there is a small next step or nothing to solve right now.", category: "stressSkills" },
  { action: "Take a short pause from a stressful task or conversation if you have the option.", category: "stressSkills" },
  { action: "Choose one non-urgent demand that can wait, if your situation allows.", category: "stressSkills" },
  { action: "Silence one nonessential notification for a while, if that would give you more breathing room.", category: "stressSkills" },
  { action: "If something feels overwhelming, name just the next manageable step -- or choose to pause.", category: "stressSkills" },
  { action: "Make a little space between commitments if your schedule allows it.", category: "stressSkills" },
  { action: "Pick a calming activity that already works for you, rather than trying to solve everything at once.", category: "stressSkills" },
  { action: "If you want help with something difficult, think of one person or service you could reach out to.", category: "stressSkills" },
  { action: "Choose one priority for the next hour and let other tasks wait for now, if possible.", category: "planning" },
  { action: "Break one task into a first step small enough to begin, then decide whether to continue.", category: "planning" },
  { action: "Set a stopping point for one task before you start it.", category: "planning" },
  { action: "Pair one small task with a routine you already do, so it has a natural cue.", category: "planning" },
  { action: "Check whether one task has a real deadline or is simply taking up space on the list.", category: "planning" },
  { action: "Decide whether one task needs a full solution today or only a first decision.", category: "planning" },
  { action: "Choose a realistic amount of time for a task, with permission to stop when it is up.", category: "planning" },
  { action: "Before your next transition, take a moment to decide what matters most and what can wait.", category: "planning" },
  { action: "Ask someone a question about an interest they enjoy, and listen without needing to solve anything.", category: "connection" },
  { action: "Share one small thing about your day with someone you trust, if you feel like it.", category: "connection" },
  { action: "Ask someone you trust for one specific kind of support, if you would welcome help.", category: "connection" },
  { action: "Invite someone to share a brief activity you both enjoy, with no pressure if they are busy.", category: "connection" },
  { action: "Spend a few minutes with a pet or another living thing you enjoy being around.", category: "connection" },
  { action: "Offer a kind greeting or a moment of attention to someone you encounter today.", category: "connection" },
  { action: "Think of a person you have not checked in with lately; a message is optional.", category: "connection" },
  { action: "If you need company, consider a low-pressure way to be around people today.", category: "connection" },
  { action: "Spend a few minutes on a hobby you enjoy, without needing to finish anything.", category: "playAndCreativity" },
  { action: "Try a small puzzle or game without keeping score.", category: "playAndCreativity" },
  { action: "Listen to one song you enjoy without multitasking, or simply let it play in the background.", category: "playAndCreativity" },
  { action: "Do one small creative thing, such as sketching, writing, cooking, or arranging something.", category: "playAndCreativity" },
  { action: "Arrange a few everyday objects in a way that looks pleasing to you.", category: "playAndCreativity" },
  { action: "Try a tiny playful experiment, such as a new recipe idea, a doodle, or a different route.", category: "playAndCreativity" },
  { action: "Pick something enjoyable that fits your energy today, even if you only do it briefly.", category: "playAndCreativity" },
  { action: "Make or explore something for the pleasure of it, with no need to share or keep it.", category: "playAndCreativity" },
  { action: "Notice one way the sky, a plant, or the weather looks different from the last time you paid attention.", category: "outsideAndLight" },
  { action: "Spend a few minutes near a plant, tree, garden, or other part of nature if accessible.", category: "outsideAndLight" },
  { action: "Notice the weather or changing light from wherever you are comfortable.", category: "outsideAndLight" },
  { action: "If practical, get some daylight at a time that works for your routine.", category: "outsideAndLight" },
  { action: "Choose a comfortable outdoor spot for a short pause, or bring a natural object into view.", category: "outsideAndLight" },
  { action: "Take a different route through a familiar place and notice one new detail.", category: "outsideAndLight" },
  { action: "Let your eyes rest on something distant for a moment, indoors or outside.", category: "outsideAndLight" },
  { action: "If you have access to a green space, spend a few quiet minutes there at your own pace.", category: "outsideAndLight" },
  { action: "Describe a mistake or unfinished task in neutral words, without turning it into a label about yourself.", category: "selfKindness" },
  { action: "Acknowledge one need you have today without comparing it to anyone else's.", category: "selfKindness" },
  { action: "Give yourself permission to leave one task unfinished if it is safe and reasonable.", category: "selfKindness" },
  { action: "Leave a short pause between two activities instead of immediately filling it.", category: "selfKindness" },
  { action: "If you have been pushing hard, pause and choose whether rest or a smaller step would help.", category: "selfKindness" },
  { action: "Remind yourself that a difficult moment does not define the whole day.", category: "selfKindness" },
  { action: "Notice one expectation you could make gentler or more realistic today.", category: "selfKindness" },
  { action: "Let one small thing be good enough rather than perfect.", category: "selfKindness" },
  { action: "Offer a specific thank-you to someone whose effort you noticed, if you would like to.", category: "gratitudeAndMeaning" },
  { action: "Notice one ordinary moment that felt pleasant, useful, or peaceful.", category: "gratitudeAndMeaning" },
  { action: "Think of something you value and one small way it showed up today.", category: "gratitudeAndMeaning" },
  { action: "Recall a person, place, or activity that has helped you feel grounded before.", category: "gratitudeAndMeaning" },
  { action: "Name one quality you used today, however small, such as patience or persistence.", category: "gratitudeAndMeaning" },
  { action: "Save a memory from today in a word, photo, or note if you would like to.", category: "gratitudeAndMeaning" },
  { action: "Notice one thing that made a routine moment a little easier.", category: "gratitudeAndMeaning" },
  { action: "Choose a small action that reflects something you care about.", category: "gratitudeAndMeaning" },
  { action: "Choose one purpose for your next time online, then stop when that purpose feels complete.", category: "digitalWellbeing" },
  { action: "Choose one time today to check messages rather than responding to every alert.", category: "digitalWellbeing" },
  { action: "Move one distracting app off your home screen for the rest of the day, if useful.", category: "digitalWellbeing" },
  { action: "Put your device aside during one activity you want to be present for.", category: "digitalWellbeing" },
  { action: "Unfollow, mute, or hide one online source that leaves you feeling worse, if you choose.", category: "digitalWellbeing" },
  { action: "Notice how a digital activity is affecting you and switch activities if you want.", category: "digitalWellbeing" },
  { action: "Set a gentle endpoint for one scrolling session, with no need to make it perfect.", category: "digitalWellbeing" },
  { action: "Use a device feature that supports your comfort, such as lower brightness or quiet mode.", category: "digitalWellbeing" },
  { action: "Make one small space more personal with a photo, color, or object you already like.", category: "homeAndEnvironment" },
  { action: "Make one area easier to navigate by moving a small obstacle, if needed.", category: "homeAndEnvironment" },
  { action: "Choose a spot where you can sit comfortably for your next break.", category: "homeAndEnvironment" },
  { action: "Move a seat, cushion, or blanket to a place that feels more comfortable.", category: "homeAndEnvironment" },
  { action: "Tend to a plant or do a small household task at a pace you choose.", category: "homeAndEnvironment" },
  { action: "Put away or set out one item that would make your next activity easier.", category: "homeAndEnvironment" },
  { action: "Make one small area feel more welcoming using something you already have.", category: "homeAndEnvironment" },
  { action: "Choose a quieter or more comfortable place for one activity if that is available.", category: "homeAndEnvironment" },
  { action: "Have a drink that suits you and your circumstances, if you are thirsty.", category: "nourishmentAndHydration" },
  { action: "Choose a familiar snack or meal that feels manageable for you today.", category: "nourishmentAndHydration" },
  { action: "If you are preparing food, make one step easier by using a familiar option.", category: "nourishmentAndHydration" },
  { action: "Pause during a meal or snack and notice what you enjoy about it.", category: "nourishmentAndHydration" },
  { action: "Keep a drink within reach if that makes it easier to remember when you want one.", category: "nourishmentAndHydration" },
  { action: "Choose a food or drink that works for your needs, preferences, and access today.", category: "nourishmentAndHydration" },
  { action: "Make your next meal simpler by preparing one ingredient or setting out one item.", category: "nourishmentAndHydration" },
  { action: "If food or hydration feels difficult to manage, consider asking someone you trust for practical support.", category: "nourishmentAndHydration" }
];

function getDailyChallenges() {
  return DAILY_CHALLENGE_POOL.map(({ action }) => action);
}

function getDailyChallengeCategories() {
  return [...new Set(DAILY_CHALLENGE_POOL.map(({ category }) => category))];
}

function getDailyChallengeCategory(challengeText = "") {
  return DAILY_CHALLENGE_POOL.find(({ action }) => action === String(challengeText || ""))?.category || "";
}

function renderDailyChallengeText(challenge) {
  if (!dailyChallengeElement) return;
  const action = String(challenge || "")
    .split(/\n\nGeneral guidance:\s*/i, 1)[0]
    .replace(/^Optional:\s*/i, "")
    .trim();
  dailyChallengeElement.replaceChildren();

  const actionElement = document.createElement("span");
  actionElement.className = "daily-challenge-action";
  actionElement.textContent = action;
  dailyChallengeElement.appendChild(actionElement);
}

function isChallengeTimeAppropriate(challengeText = "", now = getServerNowDate()) {
  const text = String(challengeText || "").toLowerCase();
  if (!text) return true;

  // A challenge with a same-day deadline should not remain active after that deadline.
  if (/\bbefore noon\b/.test(text)) return now.getUTCHours() < 12;
  return true;
}

function getTimeAwareChallengePool(excludeText = "") {
  const dailyChallenges = getDailyChallenges();
  const eligible = dailyChallenges.filter((entry) => (
    String(entry || "") !== String(excludeText || "")
    && isChallengeTimeAppropriate(entry)
  ));
  return eligible.length ? eligible : dailyChallenges.filter((entry) => String(entry || "") !== String(excludeText || ""));
}

function pickFreshDailyChallengeText(excludeText = "") {
  const excludedCategory = getDailyChallengeCategory(excludeText);
  const pool = getTimeAwareChallengePool(excludeText).filter((challenge) => (
    !excludedCategory || getDailyChallengeCategory(challenge) !== excludedCategory
  ));
  const index = Math.floor(Math.random() * pool.length);
  return pool[index] || pickChallengeForDate(getTodayKey());
}

async function assignFreshDailyChallenge(userId, excludeText = "") {
  const todayKey = getTodayKey();
  const challenge = pickFreshDailyChallengeText(excludeText);

  currentChallengeDateKey = todayKey;
  currentChallengeText = challenge;
  dailyChallengeCompleted = false;
  renderDailyChallengeText(challenge);
  challengeResultElement.innerText = "";
  updateChallengeCompleteButtonState();

  if (userId) {
    try {
      await setDoc(doc(db, "users", userId, "settings", "dailyChallenge"), {
        challenge,
        category: getDailyChallengeCategory(challenge),
        completed: false,
        dateKey: todayKey,
        poolVersion: DAILY_CHALLENGE_POOL_VERSION,
        timeZone: userTimeZone,
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (err) {
      notifyFirestoreError(err);
    }
  }

  updateInsights();
}

// ---------- Function to pick a random daily challenge ----------
function pickDailyChallenge() {
  const todayKey = getTodayKey();
  const challenge = pickChallengeForDate(todayKey);
  currentChallengeDateKey = todayKey;
  currentChallengeText = challenge;
  renderDailyChallengeText(challenge);
  challengeResultElement.innerText = "";
  dailyChallengeCompleted = false;
  updateChallengeCompleteButtonState();
  updateInsights();
}

function updateChallengeCompleteButtonState() {
  if (!challengeCompleteBtn) return;
  challengeCompleteBtn.disabled = !!dailyChallengeCompleted;
  challengeCompleteBtn.innerText = dailyChallengeCompleted ? "Done for Today" : "I Did This";
}

async function saveDailyChallengeState() {
  const user = auth.currentUser;
  if (!user) return;

  const todayKey = getTodayKey();
  try {
    await setDoc(doc(db, "users", user.uid, "settings", "dailyChallenge"), {
      challenge: currentChallengeText,
      category: getDailyChallengeCategory(currentChallengeText),
      completed: dailyChallengeCompleted,
      dateKey: todayKey,
      poolVersion: DAILY_CHALLENGE_POOL_VERSION,
      timeZone: userTimeZone,
      updatedAt: serverTimestamp()
    }, { merge: true });

    if (dailyChallengeCompleted) {
      await setDoc(doc(db, "users", user.uid, "challengeHistory", todayKey), {
        completed: true,
        challenge: currentChallengeText,
        category: getDailyChallengeCategory(currentChallengeText),
        dateKey: todayKey,
        updatedAt: serverTimestamp()
      }, { merge: true });
    }
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function loadDailyChallenge(userId) {
  const todayKey = getTodayKey();
  challengeDates.length = 0;

  try {
    const [challengeSettingsSnap, historySnap] = await Promise.all([
      getDoc(doc(db, "users", userId, "settings", "dailyChallenge")),
      getDocs(collection(db, "users", userId, "challengeHistory"))
    ]);

    historySnap.docs.forEach((docSnap) => {
      const data = docSnap.data();
      if (!data.completed) return;
      const key = data.dateKey || docSnap.id;
      const parsed = dateKeyToDate(key);
      if (parsed) challengeDates.push(parsed);
    });

    let challenge = pickChallengeForDate(todayKey);
    let completed = false;

    if (challengeSettingsSnap.exists()) {
      const settings = challengeSettingsSnap.data();
      if (settings.dateKey === todayKey) {
        const savedChallenge = String(settings.challenge || "");
        const isCurrentGuidance = getDailyChallenges().includes(savedChallenge);
        const currentPoolVersion = Number(settings.poolVersion) === DAILY_CHALLENGE_POOL_VERSION;
        if (settings.completed || (currentPoolVersion && isCurrentGuidance && isChallengeTimeAppropriate(savedChallenge))) {
          challenge = savedChallenge || challenge;
          completed = !!settings.completed;
        }
      }
    }

    currentChallengeDateKey = todayKey;
    currentChallengeText = challenge;
    dailyChallengeCompleted = completed;
    renderDailyChallengeText(challenge);
    challengeResultElement.innerText = completed ? "✅ Done for today. Let that be enough." : "";
    updateChallengeCompleteButtonState();

    if (completed) {
      const parsedToday = dateKeyToDate(todayKey);
      if (parsedToday && !challengeDates.some((date) => dateToKey(date) === todayKey)) {
        challengeDates.push(parsedToday);
      }
    }

    await saveDailyChallengeState();
    updateInsights();
  } catch (err) {
    notifyFirestoreError(err);
    pickDailyChallenge();
  }
}

// Initialize daily challenge on page load
pickDailyChallenge();
updateSpotifyPlaylistUI();

// Complete challenge function
async function completeChallenge() {
  if (dailyChallengeCompleted) {
    challengeResultElement.innerText = "✅ This invitation is already marked done for today.";
    updateChallengeCompleteButtonState();
    return;
  }

  dailyChallengeCompleted = true;
  const todayKey = getTodayKey();
  const parsedToday = dateKeyToDate(todayKey);
  if (parsedToday && !challengeDates.some((date) => dateToKey(date) === todayKey)) {
    challengeDates.push(parsedToday);
  }

  challengeResultElement.innerText = "✅ Done for today. Let that be enough.";
  updateChallengeCompleteButtonState();
  updateInsights();
  await saveDailyChallengeState();
}

Object.assign(window, {
  handleAuth,
  resendVerificationEmailFromModal,
  openEmailVerificationGate,
  sendVerificationEmailFromGate,
  checkEmailVerificationStatus,
  handleEmailVerificationResultAction,
  signOutFromEmailVerificationGate,
  toggleAuth,
  toggleAccountPanel,
  closeAccountPanel,
  clearAllAccountData,
  runCrashRescueFlow,
  openWellnessScoreInfoModal,
  closeWellnessScoreInfoModal,
  focusDashboardCard,
  setNextWeekTargets,
  openWeeklyHelpRecapModal,
  closeWeeklyHelpRecapModal,
  selectMinimumDayEnergy,
  cycleMinimumDayPlan,
  applyRecoverySchedule,
  nextInsightMetric,
  signOutUser,
  aiChat,
  clearAiChats,
  addReminder,
  saveReminderQuietHours,
  addTask,
  openTaskScheduleModal,
  closeTaskScheduleModal,
  confirmTaskSchedule,
  calculateFinance,
  saveMood,
  openSpotifyPlaylistModal,
  closeSpotifyPlaylistModal,
  saveSpotifyPlaylist,
  resetSpotifyPlaylist,
  setWaterGoal,
  saveWater,
  clearWaterData,
  saveSleep,
  clearSleepData,
  clearBedtimeData,
  setBedtimeReminder,
  closeBedtimeReminderModal,
  newQuote,
  saveGratitude,
  completeChallenge,
  exportAllData,
  startImportData,
  closeImportTransferModal,
  submitImportTransfer,
  startAddFriendRequest,
  closeAddFriendModal,
  closeReverseFriendRequestModal,
  submitAddFriendRequest,
  importDataFileChange,
  prevWelcomeGuideStep,
  nextWelcomeGuideStep,
  skipWelcomeGuide,
  openWelcomeGuideFromHelp,
  acceptTosAgreement,
  openReportRedirectConfirm,
  closeReportRedirectConfirm,
  continueReportRedirect,
  handleGoogleAuth,
  submitGoogleIdentitySetup,
  cancelGoogleIdentitySetup,
  sendResetPasswordEmail,
  sendAccountResetPasswordEmail,
  editAccountDisplayName,
  generateDailyRoutine,
  openDailyRoutineStartTimeModal,
  closeDailyRoutineStartTimeModal,
  handleDailyRoutineStartTimeChange,
  saveDailyRoutineStartTime,
  openDailyRoutineDeleteModal,
  closeDailyRoutineDeleteModal,
  deleteDailyRoutineActivity,
  openDailyRoutineEditor,
  closeDailyRoutineEditor,
  advanceDailyRoutineEditor,
  goToPreviousDailyRoutineEditorStep,
  closeDailyRoutineCustomActivity,
  confirmDailyRoutineCustomActivity,
  clearDailyRoutine
});



})().catch((err) => {
  console.error("Lumevine failed to start:", err);
  const splash = document.getElementById("splash");
  if (splash) {
    splash.classList.add("hide");
    setTimeout(() => splash.remove(), 1000);
  }
  const signInModal = document.getElementById("signInModal");
  if (signInModal) signInModal.style.display = "flex";
});
