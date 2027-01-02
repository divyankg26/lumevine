async function loadAiUsage(userId) {
  aiUsageStateLoaded = false;
  aiUsageDateKeyGMT = getTodayKeyGMT();
  aiUsageCount = 0;

  try {
    const res = await fsGetDoc(doc(db, "users", userId, "settings", "aiUsage"), 'aiUsage');
    if (res.exists) {
      const data = res.data || {};
      const storedDayKey = data.dateKeyLocal || data.dateKeyGMT || "";
      if (storedDayKey === aiUsageDateKeyGMT) {
        aiUsageCount = Number(data.count) || 0;
      } else {
        aiUsageCount = 0;
        await saveAiUsage(userId);
      }
    } else {
      await saveAiUsage(userId);
    }
  } catch (err) {
    notifyFirestoreError(err);
  } finally {
    aiUsageStateLoaded = true;
    updateAiLimitUI();
  }
}

async function ensureAiUsageCurrent(userId) {
  await ensureServerClockCurrent(userId);

  if (!aiUsageStateLoaded) {
    await loadAiUsage(userId);
  }

  const todayKeyGMT = getTodayKeyGMT();
  if (aiUsageDateKeyGMT !== todayKeyGMT) {
    aiUsageDateKeyGMT = todayKeyGMT;
    aiUsageCount = 0;
    await saveAiUsage(userId);
  }
  updateAiLimitUI();
}

function getDailyUsageCountersFromRaw(rawData = {}, todayKey = getTodayKey()) {
  const sameDay = String(rawData?.dateKey || "") === todayKey;
  return {
    dateKey: todayKey,
    moodCount: sameDay ? Math.max(0, Number(rawData?.moodCount) || 0) : 0,
    taskCount: sameDay ? Math.max(0, Number(rawData?.taskCount) || 0) : 0,
    sleepCount: sameDay ? Math.max(0, Number(rawData?.sleepCount) || 0) : 0,
    waterCount: sameDay ? Math.max(0, Number(rawData?.waterCount) || 0) : 0,
    reminderCount: sameDay ? Math.max(0, Number(rawData?.reminderCount) || 0) : 0,
    gratitudeCount: sameDay ? Math.max(0, Number(rawData?.gratitudeCount) || 0) : 0
  };
}

function syncDailyUsageLocalsFromCounters(counters) {
  dailyUsageDateKey = String(counters?.dateKey || getTodayKey());
  moodDailyUsageCount = Math.max(0, Number(counters?.moodCount) || 0);
  taskDailyUsageCount = Math.max(0, Number(counters?.taskCount) || 0);
  sleepDailyUsageCount = Math.max(0, Number(counters?.sleepCount) || 0);
  waterDailyUsageCount = Math.max(0, Number(counters?.waterCount) || 0);
  reminderDailyUsageCount = Math.max(0, Number(counters?.reminderCount) || 0);
  gratitudeDailyUsageCount = Math.max(0, Number(counters?.gratitudeCount) || 0);
  dailyUsageLoaded = true;
}

async function reserveDailyQuota(userId, quotaField, limit) {
  if (!userId || !quotaField || !Number.isFinite(limit)) {
    return { ok: false, count: 0 };
  }

  const todayKey = getTodayKey();
  const usageRef = doc(db, "users", userId, "settings", "dailyUsage");

  try {
    const result = await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(usageRef);
      const counters = getDailyUsageCountersFromRaw(snapshot.exists() ? snapshot.data() : {}, todayKey);
      const current = Math.max(0, Number(counters[quotaField]) || 0);
      if (current >= limit) {
        return { ok: false, counters, count: current };
      }

      counters[quotaField] = current + 1;
      transaction.set(usageRef, {
        ...counters,
        updatedAt: serverTimestamp()
      }, { merge: true });

      return { ok: true, counters, count: counters[quotaField] };
    });

    if (result?.counters) syncDailyUsageLocalsFromCounters(result.counters);
    return result || { ok: false, count: 0 };
  } catch (err) {
    notifyFirestoreError(err);
    return { ok: false, count: 0, error: err };
  }
}

async function rollbackDailyQuota(userId, quotaField) {
  if (!userId || !quotaField) return;

  const todayKey = getTodayKey();
  const usageRef = doc(db, "users", userId, "settings", "dailyUsage");

  try {
    const result = await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(usageRef);
      if (!snapshot.exists()) return null;

      const counters = getDailyUsageCountersFromRaw(snapshot.data(), todayKey);
      const current = Math.max(0, Number(counters[quotaField]) || 0);
      if (current <= 0) return counters;

      counters[quotaField] = current - 1;
      transaction.set(usageRef, {
        ...counters,
        updatedAt: serverTimestamp()
      }, { merge: true });

      return counters;
    });

    if (result) syncDailyUsageLocalsFromCounters(result);
  } catch (_) {}
}

async function reserveAiQuota(userId, limit) {
  if (!userId || !Number.isFinite(limit)) return { ok: false, count: 0 };

  const todayKey = getTodayKeyGMT();
  const usageRef = doc(db, "users", userId, "settings", "aiUsage");

  try {
    const result = await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(usageRef);
      const data = snapshot.exists() ? (snapshot.data() || {}) : {};
      const storedDayKey = String(data.dateKeyLocal || data.dateKeyGMT || "");
      let count = storedDayKey === todayKey ? Math.max(0, Number(data.count) || 0) : 0;

      if (count >= limit) {
        return { ok: false, count };
      }

      count += 1;
      transaction.set(usageRef, {
        dateKeyLocal: todayKey,
        dateKeyGMT: todayKey,
        count,
        updatedAt: serverTimestamp()
      }, { merge: true });

      return { ok: true, count };
    });

    if (result) {
      aiUsageDateKeyGMT = todayKey;
      aiUsageCount = Math.max(0, Number(result.count) || 0);
      aiUsageStateLoaded = true;
      updateAiLimitUI();
    }

    return result || { ok: false, count: 0 };
  } catch (err) {
    notifyFirestoreError(err);
    return { ok: false, count: 0, error: err };
  }
}

async function rollbackAiQuota(userId) {
  if (!userId) return;

  const todayKey = getTodayKeyGMT();
  const usageRef = doc(db, "users", userId, "settings", "aiUsage");

  try {
    const result = await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(usageRef);
      if (!snapshot.exists()) return null;

      const data = snapshot.data() || {};
      const storedDayKey = String(data.dateKeyLocal || data.dateKeyGMT || "");
      let count = storedDayKey === todayKey ? Math.max(0, Number(data.count) || 0) : 0;
      if (count <= 0) return { count: 0 };

      count -= 1;
      transaction.set(usageRef, {
        dateKeyLocal: todayKey,
        dateKeyGMT: todayKey,
        count,
        updatedAt: serverTimestamp()
      }, { merge: true });

      return { count };
    });

    if (result) {
      aiUsageDateKeyGMT = todayKey;
      aiUsageCount = Math.max(0, Number(result.count) || 0);
      aiUsageStateLoaded = true;
      updateAiLimitUI();
    }
  } catch (_) {}
}

function startDailyChallengeWatcher() {
  if (challengeWatcherInterval) clearInterval(challengeWatcherInterval);
  challengeWatcherInterval = setInterval(async () => {
    const user = auth.currentUser;
    if (!user) return;
    const todayKey = getTodayKey();
    if (todayKey !== currentChallengeDateKey || !isChallengeTimeAppropriate(currentChallengeText)) {
      await loadDailyChallenge(user.uid);
    }
  }, 30000);
}

function stopDailyChallengeWatcher() {
  if (challengeWatcherInterval) {
    clearInterval(challengeWatcherInterval);
    challengeWatcherInterval = null;
  }
}

function startFriendInsightsWatcher(userId) {
  stopFriendInsightsWatcher();
  const targetUid = String(userId || "").trim();
  if (!targetUid) return;

  const queueRealtimeRefresh = () => {
    if (friendRealtimeRefreshTimerId) {
      clearTimeout(friendRealtimeRefreshTimerId);
      friendRealtimeRefreshTimerId = null;
    }

    friendRealtimeRefreshTimerId = setTimeout(async () => {
      friendRealtimeRefreshTimerId = null;
      const activeUser = auth.currentUser;
      if (!activeUser || activeUser.uid !== targetUid) {
        stopFriendInsightsWatcher();
        return;
      }

      if (friendRealtimeRefreshInFlight) {
        friendRealtimeRefreshQueued = true;
        return;
      }

      friendRealtimeRefreshInFlight = true;
      try {
        await Promise.all([
          loadFriendRequests(targetUid),
          loadSentFriendRequests(targetUid),
          loadFriendsInsights(targetUid)
        ]);
      } finally {
        friendRealtimeRefreshInFlight = false;
        if (friendRealtimeRefreshQueued) {
          friendRealtimeRefreshQueued = false;
          queueRealtimeRefresh();
        }
      }
    }, 220);
  };

  const queueRef = collection(db, "friendRequestsQueue");
  const activeEmail = String(auth.currentUser?.email || "").trim().toLowerCase();

  friendRealtimeUnsubscribers.push(
    onSnapshot(collection(db, "users", targetUid, "friendRequests"), queueRealtimeRefresh),
    onSnapshot(collection(db, "users", targetUid, "friendRequestsSent"), queueRealtimeRefresh),
    onSnapshot(collection(db, "users", targetUid, "friends"), queueRealtimeRefresh),
    onSnapshot(query(queueRef, where("toUid", "==", targetUid)), queueRealtimeRefresh),
    onSnapshot(query(queueRef, where("fromUid", "==", targetUid)), queueRealtimeRefresh)
  );

  if (activeEmail) {
    friendRealtimeUnsubscribers.push(
      onSnapshot(query(queueRef, where("toEmail", "==", activeEmail)), queueRealtimeRefresh)
    );
  }

  queueRealtimeRefresh();

  friendInsightsWatcherIntervalId = setInterval(async () => {
    const activeUser = auth.currentUser;
    if (!activeUser || activeUser.uid !== targetUid) {
      stopFriendInsightsWatcher();
      return;
    }
    queueRealtimeRefresh();
  }, 30000);
}

function stopFriendInsightsWatcher() {
  if (friendRealtimeRefreshTimerId) {
    clearTimeout(friendRealtimeRefreshTimerId);
    friendRealtimeRefreshTimerId = null;
  }
  friendRealtimeRefreshInFlight = false;
  friendRealtimeRefreshQueued = false;
  if (friendRealtimeUnsubscribers.length) {
    friendRealtimeUnsubscribers.forEach((unsubscribe) => {
      try {
        if (typeof unsubscribe === "function") unsubscribe();
      } catch (_) {}
    });
    friendRealtimeUnsubscribers = [];
  }
  if (friendInsightsWatcherIntervalId) {
    clearInterval(friendInsightsWatcherIntervalId);
    friendInsightsWatcherIntervalId = null;
  }
}

function clearDailyQuestResetSchedule() {
  if (dailyQuestResetTimeoutId) {
    clearTimeout(dailyQuestResetTimeoutId);
    dailyQuestResetTimeoutId = null;
  }
}

function clearDailySystemResetSchedule() {
  if (dailySystemResetTimeoutId) {
    clearTimeout(dailySystemResetTimeoutId);
    dailySystemResetTimeoutId = null;
  }
  if (dailySystemResetWatcherIntervalId) {
    clearInterval(dailySystemResetWatcherIntervalId);
    dailySystemResetWatcherIntervalId = null;
  }
  dailySystemResetInFlight = false;
}

function scheduleDailyQuestReset(userId) {
  clearDailyQuestResetSchedule();

  const runReset = async () => {
    const activeUser = auth.currentUser;
    if (!activeUser || activeUser.uid !== userId) {
      scheduleDailyQuestReset(userId);
      return;
    }

    await loadHabitQuest(userId);
    scheduleDailyQuestReset(userId);
  };

  dailyQuestResetTimeoutId = setTimeout(runReset, getMillisecondsUntilNextMidnight());
}

async function runDailySystemReset(userId, options = {}) {
  if (!userId || dailySystemResetInFlight) return;
  dailySystemResetInFlight = true;
  try {
    await ensureServerClockCurrent(userId);
    const todayKey = getTodayKey();
    if (!options.force && dailySystemResetKey === todayKey) return;
    const utcDayChanged = !!dailySystemResetKey && dailySystemResetKey !== todayKey;
    dailySystemResetKey = todayKey;
    if (utcDayChanged) renderCrashRescuePlan();
    await Promise.allSettled([
      ensureDailyUsageCurrent(userId),
      ensureAiUsageCurrent(userId),
      ensureWaterDayCurrent(userId, todayKey),
      ensureDailyChallengeCurrent(userId, todayKey),
      ...(utcDayChanged ? [resetTaskDayData(userId)] : [])
    ]);

    await Promise.allSettled([
      loadMoods(userId),
      loadSleepData(userId),
      loadWaterData(userId),
      loadGratitude(userId)
    ]);

    updateWellnessScore();
    updateCrashPreventionUI();
    updateInsights();
  } finally {
    dailySystemResetInFlight = false;
  }
}

async function scheduleDailySystemReset(userId) {
  clearDailySystemResetSchedule();
  if (!userId) return;

  await ensureServerClockCurrent(userId);
  dailySystemResetKey = getTodayKey();

  const runReset = async () => {
    const activeUser = auth.currentUser;
    if (!activeUser || activeUser.uid !== userId) {
      scheduleDailySystemReset(userId);
      return;
    }

    await runDailySystemReset(userId, { force: true });
    scheduleDailySystemReset(userId);
  };

  dailySystemResetTimeoutId = setTimeout(runReset, getMillisecondsUntilNextMidnight());
  dailySystemResetWatcherIntervalId = setInterval(() => {
    const activeUser = auth.currentUser;
    if (!activeUser || activeUser.uid !== userId) return;
    void runDailySystemReset(userId);
  }, 60000);
}

function reconcileDailyResetOnReturn() {
  const userId = String(auth.currentUser?.uid || "").trim();
  if (!userId || (document.visibilityState === "hidden" && !document.hasFocus())) return;
  resetMinimumDayPlanForUtcDay(userId);
  void runDailySystemReset(userId);
}

document.addEventListener("visibilitychange", reconcileDailyResetOnReturn);
window.addEventListener("focus", reconcileDailyResetOnReturn);
window.addEventListener("pageshow", reconcileDailyResetOnReturn);

function clearDailyChallengeResetSchedule() {
  if (dailyChallengeResetTimeoutId) {
    clearTimeout(dailyChallengeResetTimeoutId);
    dailyChallengeResetTimeoutId = null;
  }
}

function scheduleDailyChallengeReset(userId) {
  clearDailyChallengeResetSchedule();

  const runReset = async () => {
    const activeUser = auth.currentUser;
    if (!activeUser || activeUser.uid !== userId) {
      scheduleDailyChallengeReset(userId);
      return;
    }

    await loadDailyChallenge(userId);
    scheduleDailyChallengeReset(userId);
  };

  dailyChallengeResetTimeoutId = setTimeout(runReset, getMillisecondsUntilNextMidnight());
}

function clearWaterGoalResetSchedule() {
  if (waterGoalResetTimeoutId) {
    clearTimeout(waterGoalResetTimeoutId);
    waterGoalResetTimeoutId = null;
  }
}

function clearSleepDailyResetSchedule() {
  if (sleepDailyResetTimeoutId) {
    clearTimeout(sleepDailyResetTimeoutId);
    sleepDailyResetTimeoutId = null;
  }
}

function clearMoodDailyResetSchedule() {
  if (moodDailyResetTimeoutId) {
    clearTimeout(moodDailyResetTimeoutId);
    moodDailyResetTimeoutId = null;
  }
}

function getMillisecondsUntilNextMidnight() {
  const now = getServerNowDate();
  const nextMidnight = new Date(now);
  nextMidnight.setUTCHours(24, 0, 0, 0);
  return Math.max(1, nextMidnight.getTime() - now.getTime());
}

function getMillisecondsUntilNextSundayMidnight() {
  const now = getServerNowDate();
  const nextSunday = new Date(now);
  nextSunday.setUTCHours(0, 0, 0, 0);
  const day = nextSunday.getUTCDay();
  const daysUntilSunday = day === 0 ? 7 : (7 - day);
  nextSunday.setUTCDate(nextSunday.getUTCDate() + daysUntilSunday);
  return Math.max(1, nextSunday.getTime() - now.getTime());
}

function formatWeeklyResetCountdown(milliseconds) {
  const safeMs = Math.max(0, Number(milliseconds) || 0);
  const totalSeconds = Math.floor(safeMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (safeMs >= 86400000) {
    return `${days}d ${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m`;
  }
  const totalHours = Math.floor(totalSeconds / 3600);
  return `${String(totalHours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
}

function updateWeeklyGraphResetCountdownNote() {
  if (!insightWeeklyResetCountdown) return;
  const remaining = getMillisecondsUntilNextSundayMidnight();
  insightWeeklyResetCountdown.innerText = `Weekly bar graph reset in ${formatWeeklyResetCountdown(remaining)}`;
}

function updateStartupResetCountdownNotes() {
  if (waterGoalResetCountdown) {
    const dailyRemaining = getMillisecondsUntilNextMidnight();
    waterGoalResetCountdown.innerText = `Water + goal reset in ${formatCountdownClock(dailyRemaining)}`;
  }

  if (sleepResetCountdown) {
    const dailyRemaining = getMillisecondsUntilNextMidnight();
    sleepResetCountdown.innerText = `Sleep reset in ${formatCountdownClock(dailyRemaining)}`;
  }

  if (moodResetCountdown) {
    const dailyRemaining = getMillisecondsUntilNextMidnight();
    moodResetCountdown.innerText = `Mood reset in ${formatCountdownClock(dailyRemaining)}`;
  }

  if (taskResetCountdown) {
    const dailyRemaining = getMillisecondsUntilNextMidnight();
    taskResetCountdown.innerText = `Tasks reset in ${formatCountdownClock(dailyRemaining)}`;
  }

  if (gratitudeResetCountdown) {
    const dailyRemaining = getMillisecondsUntilNextMidnight();
    gratitudeResetCountdown.innerText = `Gratitude reset in ${formatCountdownClock(dailyRemaining)}`;
  }

  if (dailyChallengeResetCountdown) {
    const dailyRemaining = getMillisecondsUntilNextMidnight();
    dailyChallengeResetCountdown.innerText = `Daily challenge reset in ${formatCountdownClock(dailyRemaining)}`;
  }

  if (wellnessScoreResetCountdown) {
    const dailyRemaining = getMillisecondsUntilNextMidnight();
    wellnessScoreResetCountdown.innerText = `Daily wellness score reset in ${formatCountdownClock(dailyRemaining)}`;
  }

}

function startStartupResetCountdown() {
  stopStartupResetCountdown();
  updateStartupResetCountdownNotes();
  startupResetCountdownIntervalId = setInterval(updateStartupResetCountdownNotes, 1000);
}

function stopStartupResetCountdown() {
  if (startupResetCountdownIntervalId) {
    clearInterval(startupResetCountdownIntervalId);
    startupResetCountdownIntervalId = null;
  }
  if (waterGoalResetCountdown) waterGoalResetCountdown.innerText = "";
  if (sleepResetCountdown) sleepResetCountdown.innerText = "";
  if (moodResetCountdown) moodResetCountdown.innerText = "";
  if (taskResetCountdown) taskResetCountdown.innerText = "";
  if (gratitudeResetCountdown) gratitudeResetCountdown.innerText = "";
  if (dailyChallengeResetCountdown) dailyChallengeResetCountdown.innerText = "";
  if (wellnessScoreResetCountdown) wellnessScoreResetCountdown.innerText = "";
}

function startWeeklyGraphResetCountdown() {
  stopWeeklyGraphResetCountdown();
  updateWeeklyGraphResetCountdownNote();
  weeklyGraphCountdownIntervalId = setInterval(updateWeeklyGraphResetCountdownNote, 1000);
}

function stopWeeklyGraphResetCountdown() {
  if (weeklyGraphCountdownIntervalId) {
    clearInterval(weeklyGraphCountdownIntervalId);
    weeklyGraphCountdownIntervalId = null;
  }
  if (insightWeeklyResetCountdown) {
    insightWeeklyResetCountdown.innerText = "";
  }
}

function clearWeeklyGraphResetSchedule() {
  if (weeklyGraphResetTimeoutId) {
    clearTimeout(weeklyGraphResetTimeoutId);
    weeklyGraphResetTimeoutId = null;
  }
}

async function resetWeeklyBarGraphData(userId) {
  const weekRange = getCurrentWeekRangeKeys();
  const labels = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const zeroBarGraphs = {
    weekStartKey: weekRange.weekStartKey,
    weekEndKey: weekRange.weekEndKey,
    labels,
    tasks: { values: [0, 0, 0, 0, 0, 0, 0], maxValue: 100 },
    sleep: { values: [0, 0, 0, 0, 0, 0, 0], maxValue: 12 },
    water: { values: [0, 0, 0, 0, 0, 0, 0], maxValue: 8 },
    mood: { values: [0, 0, 0, 0, 0, 0, 0], maxValue: 3 }
  };

  persistedBarGraphs = zeroBarGraphs;

  try {
    await Promise.all([
      setDoc(doc(db, "users", userId, "insights", "barGraphs"), {
        ...zeroBarGraphs,
        updatedAt: serverTimestamp()
      }, { merge: true }),
      setDoc(doc(db, "users", userId, "insights", "current"), {
        barGraphs: zeroBarGraphs,
        updatedAt: serverTimestamp()
      }, { merge: true })
    ]);
  } catch (err) {
    notifyFirestoreError(err);
  }

  updateInsights();
}

function scheduleWeeklyGraphReset(userId) {
  clearWeeklyGraphResetSchedule();

  const runReset = async () => {
    const activeUser = auth.currentUser;
    if (!activeUser || activeUser.uid !== userId) {
      scheduleWeeklyGraphReset(userId);
      return;
    }

    await resetWeeklyBarGraphData(userId);
    scheduleWeeklyGraphReset(userId);
  };

  weeklyGraphResetTimeoutId = setTimeout(runReset, getMillisecondsUntilNextSundayMidnight());
}

async function resetWaterDayData(userId, dateKey = getTodayKey()) {
  try {
    await setDoc(doc(db, "users", userId, "settings", "water"), {
      goal: 0,
      goalDateKey: dateKey,
      lastResetDateKey: dateKey
    }, { merge: true });

    const activeUser = auth.currentUser;
    if (activeUser && activeUser.uid === userId) {
      waterHistory.length = 0;
      waterDates.length = 0;
      waterGoal = 0;
      waterGoalInput.value = "";
      waterInput.value = "";
      updateWaterProgress();
      updateWaterLimitUI();
      updateWaterClearButtonState();
    }
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function scheduleWaterGoalReset(userId) {
  clearWaterGoalResetSchedule();
  if (!userId) return;
  await ensureServerClockCurrent(userId);

  const runReset = async () => {
    const activeUser = auth.currentUser;
    if (!activeUser || activeUser.uid !== userId) {
      scheduleWaterGoalReset(userId);
      return;
    }

    await ensureServerClockCurrent(userId);
    await resetWaterDayData(userId, getTodayKey());

    scheduleWaterGoalReset(userId);
  };

  waterGoalResetTimeoutId = setTimeout(runReset, getMillisecondsUntilNextMidnight());
}

async function resetSleepDayData(userId) {
  const activeUser = auth.currentUser;
  if (!activeUser || activeUser.uid !== userId) return;
  sleepInput.value = "";
  sleepResult.innerText = "";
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
    await fsSetDoc(doc(db, "users", userId, "settings", "sleep"), {
      bedtimeEnabled: false,
      bedtimeTime: "",
      bedtimeMeridiem: "",
      lastResetDateKey: getTodayKey(),
      updatedAt: serverTimestamp(),
      updatedAtMs: Date.now()
    }, 'sleep', { merge: true });
  } catch (err) {
    notifyFirestoreError(err);
  }

  await loadSleepData(userId);
}

async function ensureSleepDayCurrent(userId) {
  if (!userId || !auth.currentUser?.uid || auth.currentUser.uid !== userId) return;
  try {
    const sleepRef = doc(db, "users", userId, "settings", "sleep");
    const snapshot = await fsGetDoc(sleepRef, 'sleep');
    if (!snapshot.exists) return;
    const data = snapshot.data || {};
    const todayKey = getTodayKey();
    const lastResetDateKey = String(data.lastResetDateKey || "");
    if (lastResetDateKey && lastResetDateKey !== todayKey) {
      await resetSleepDayData(userId);
      return;
    }
    if (!lastResetDateKey) {
      await fsSetDoc(sleepRef, { lastResetDateKey: todayKey }, 'sleep', { merge: true });
    }
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function scheduleSleepDailyReset(userId) {
  clearSleepDailyResetSchedule();
  if (!userId) return;
  await ensureServerClockCurrent(userId);
  if (!auth.currentUser?.uid || auth.currentUser.uid !== userId) return;

  const runReset = async () => {
    const activeUser = auth.currentUser;
    if (!activeUser || activeUser.uid !== userId) {
      scheduleSleepDailyReset(userId);
      return;
    }

    await ensureServerClockCurrent(userId);
    await resetSleepDayData(userId);
    scheduleSleepDailyReset(userId);
  };

  sleepDailyResetTimeoutId = setTimeout(runReset, getMillisecondsUntilNextMidnight());
}

async function resetMoodDayData(userId) {
  const activeUser = auth.currentUser;
  if (!activeUser || activeUser.uid !== userId) return;
  await loadMoods(userId);
}

function scheduleMoodDailyReset(userId) {
  clearMoodDailyResetSchedule();

  const runReset = async () => {
    const activeUser = auth.currentUser;
    if (!activeUser || activeUser.uid !== userId) {
      scheduleMoodDailyReset(userId);
      return;
    }

    await resetMoodDayData(userId);
    scheduleMoodDailyReset(userId);
  };

  moodDailyResetTimeoutId = setTimeout(runReset, getMillisecondsUntilNextMidnight());
}

async function resetTaskDayData(userId) {
  const activeUser = auth.currentUser;
  if (!activeUser || activeUser.uid !== userId) return;
  await resetWellnessTaskCompletionCache(userId, getTodayKey());
  await Promise.allSettled([
    loadTasks(userId),
    ensureDailyUsageCurrent(userId, { skipReminderRefresh: true })
  ]);
  updateTaskLimitUI();
}

async function ensureTaskDayCurrent(userId) {
  if (!userId || !auth.currentUser?.uid || auth.currentUser.uid !== userId) return;
  await loadWellnessTaskCompletionCache(userId);
  updateTaskLimitUI();
}

function getWellnessScoreMeta(scoreValue = 0) {
  const score = Math.max(0, Math.min(100, Math.round(Number(scoreValue) || 0)));
  if (score === 100) return { score, category: "Fully Supported", status: "All tracked supports are in place today" };
  if (score >= 80) return { score, category: "Well Supported", status: "Several supportive parts of today are in place" };
  if (score >= 60) return { score, category: "Steady", status: "Some steady supports are in place today" };
  if (score >= 40) return { score, category: "Taking Shape", status: "Today is beginning to take shape" };
  if (score >= 20) return { score, category: "Getting Started", status: "A gentle starting point for today" };
  return { score, category: "Getting Started", status: "A gentle starting point for today" };
}

function hasWellnessScoreInputToday(todayKey = getTodayKey()) {
  const hasWaterToday = waterDates.some((entry) => dateToKey(entry) === todayKey);
  const hasSleepToday = sleepDates.some((entry) => dateToKey(entry) === todayKey);
  const hasMoodToday = moodDates.some((entry) => dateToKey(entry) === todayKey);
  const hasGratitudeToday = gratitudeEntries.some((entry) => dateToKey(entry.time) === todayKey);
  const localTodayKey = getLocalDateKey(new Date());
  const hasTaskActivityToday = getTodayTaskEntries().some((entry) => (
    dateToKey(entry.time) === todayKey
    || dateToKey(entry.completedAt) === todayKey
    || getTaskScheduledDateKey(entry) === localTodayKey
  ));
  return hasWaterToday
    || hasSleepToday
    || hasMoodToday
    || hasGratitudeToday
    || hasTaskActivityToday
    || (wellnessTaskCompletionCache.dateKey === todayKey && wellnessTaskCompletionCache.completedTaskIds.length > 0)
    || !!dailyChallengeCompleted;
}

function setWellnessScorePendingDisplay(suggestions = getEvidenceBasedWellbeingSuggestions(), options = {}) {
  if (wellnessScoreEl) {
    wellnessScoreEl.innerText = "Not Yet Reflected";
    wellnessScoreEl.dataset.score = "";
    wellnessScoreEl.dataset.status = "Waiting";
    wellnessScoreEl.dataset.calculated = "false";
  }
  if (wellnessStatusEl) {
    wellnessStatusEl.innerText = "Your reflection will take shape after a check-in.";
  }
  if (wellnessReassuranceEl) {
    wellnessReassuranceEl.innerText = "You don’t need a high score right now. Today’s reflection can take shape across the day, slowly and steadily.";
  }
  renderWellnessCardSuggestions(suggestions, options);
  return { score: null, category: "Not Yet Reflected", status: "Waiting", calculated: false };
}

function setWellnessScoreDisplay(scoreValue = 0) {
  if (!wellnessScoreEl || !wellnessStatusEl) return getWellnessScoreMeta(scoreValue);
  const meta = getWellnessScoreMeta(scoreValue);
  wellnessScoreEl.innerText = meta.category;
  wellnessScoreEl.dataset.score = String(meta.score);
  wellnessScoreEl.dataset.status = meta.status;
  wellnessScoreEl.dataset.calculated = "true";
  wellnessStatusEl.innerText = meta.status;
  return meta;
}

function openWellnessScoreInfoModal() {
  if (!wellnessScoreInfoModal) return;
  const calculated = wellnessScoreEl?.dataset?.calculated !== "false";
  const score = calculated ? (Number(wellnessScoreEl?.dataset?.score) || calculateWellnessScoreValue()) : null;
  const meta = calculated ? getWellnessScoreMeta(score) : { category: "Not Yet Reflected", score: null, status: "Waiting" };
  const status = String(wellnessScoreEl?.dataset?.status || wellnessStatusEl?.innerText || meta.status || "Waiting");
  if (wellnessInfoCategory) wellnessInfoCategory.innerText = meta.category;
  if (wellnessInfoScore) wellnessInfoScore.innerText = calculated ? `Score: ${meta.score}/100` : "Score: Waiting for a check-in";
  if (wellnessInfoStatus) wellnessInfoStatus.innerText = calculated
    ? `Status: ${status}`
    : "Status: Your reflection will take shape after a check-in.";
  wellnessScoreInfoModal.style.display = "flex";
}

function closeWellnessScoreInfoModal(event) {
  if (event && event.currentTarget === wellnessScoreInfoModal && event.target !== wellnessScoreInfoModal) return;
  if (wellnessScoreInfoModal) wellnessScoreInfoModal.style.display = "none";
}

function getEvidenceBasedWellbeingSuggestions({
  moodLabel = "",
  moodLogged = false,
  emotion = "",
  pendingTasks = 0,
  topic = ""
} = {}) {
  const normalize = (value) => String(value || "").trim().toLowerCase();
  const currentEmotion = normalize(emotion);
  const loggedMood = normalize(moodLabel);
  const focus = normalize(topic);
  const moodSignal = currentEmotion && currentEmotion !== "neutral"
    ? currentEmotion
    : moodLogged
      ? loggedMood
      : "";
  const taskCount = Math.max(0, Number(pendingTasks) || 0);
  const makeSuggestion = (action, state, prompt, sourceKey, type = "") => ({
    action,
    state,
    prompt,
    source: sourceKey,
    type
  });
  let recommendations;

  if (focus === "sleep") {
    recommendations = [
      makeSuggestion(
        "For tonight, choose one habit that fits: keep a regular sleep schedule, make your room quiet and relaxing, or put devices away at least 30 minutes before bed.",
        "One sleep habit, if useful",
        "These are general sleep habits, not a judgment about how much sleep you need.",
        "sleep"
      ),
      makeSuggestion(
        "If your usual schedule works for you, try to keep a similar wind-down and wake time.",
        "Keep your rhythm",
        "A consistent schedule can be one supportive sleep habit.",
        "sleep"
      ),
      makeSuggestion(
        "Make your sleep space as quiet and relaxing as you reasonably can.",
        "Make the space comfortable",
        "A quiet, relaxing sleep environment can make winding down easier.",
        "sleep"
      ),
      makeSuggestion(
        "If thoughts are keeping you alert, write down a reminder for tomorrow and set it aside.",
        "Set tomorrow aside",
        "A brief note can help you leave planning for another time.",
        "nhs"
      ),
      makeSuggestion(
        "Choose a quiet, low-key activity that feels pleasant as you get ready for bed.",
        "Choose a calm wind-down",
        "Pick something that feels comfortable; there is no single routine everyone needs.",
        "sleep"
      ),
      makeSuggestion(
        "Adjust one part of your sleep space for comfort, such as light, sound, or temperature.",
        "Make one comfort change",
        "Small changes to your environment are optional and can fit your circumstances.",
        "sleep"
      ),
      makeSuggestion(
        "If evening device use gets in the way of winding down, set a device aside a little before bed if practical.",
        "Make room to wind down",
        "Choose a change that works with your evening, rather than a strict rule.",
        "sleep"
      ),
      makeSuggestion(
        "If your schedule has shifted, choose one realistic adjustment rather than aiming for a perfect routine.",
        "Keep the rhythm realistic",
        "Small, sustainable changes can be easier to fit into everyday life.",
        "nhs"
      )
    ];
  } else if (focus === "productivity" || focus === "tasks" || focus === "focus") {
    recommendations = [
      makeSuggestion(
        "Choose one task that matters to you, define its smallest useful first step, and decide when you will pause.",
        "One manageable step",
        "Choosing a realistic priority can make a task feel more manageable; a list is not a measure of your well-being.",
        "selfCare",
        "tasks"
      ),
      makeSuggestion(
        "If the list feels heavy, identify what can wait or whether someone can help with one part.",
        "Make room in the list",
        "Setting priorities or asking for support are both options.",
        "selfCare",
        "tasks"
      ),
      makeSuggestion(
        "If you have been sitting and movement feels comfortable and accessible, take a short movement break.",
        "A movement break, if it fits",
        "Movement can be adapted to your circumstances, and a short pause is optional.",
        "movement"
      ),
      makeSuggestion(
        "Write down the tasks on your mind, then mark one that can wait.",
        "Sort the list gently",
        "You can adjust the list as your day changes.",
        "selfCare",
        "tasks"
      ),
      makeSuggestion(
        "If a task feels unclear, ask for one detail or kind of help that would make starting easier.",
        "Ask for clarity",
        "Getting support is one option when you feel stuck.",
        "nhs",
        "tasks"
      ),
      makeSuggestion(
        "Choose a task that fits the time and energy you have, and give yourself permission to stop.",
        "Match the task to your capacity",
        "A manageable stopping point can keep a task flexible.",
        "selfCare",
        "tasks"
      ),
      makeSuggestion(
        "If you have several priorities, choose the one that matters most to you today.",
        "Choose what matters today",
        "Your priorities can change; there is no need to finish everything at once.",
        "nhs",
        "tasks"
      ),
      makeSuggestion(
        "Make one task easier by gathering what you need or removing one small obstacle.",
        "Make starting simpler",
        "A small adjustment may be enough to help you begin.",
        "selfCare",
        "tasks"
      )
    ];
  } else if (focus === "movement" || focus === "exercise") {
    recommendations = [
      makeSuggestion(
        "If movement feels comfortable and accessible, choose a short walk, stretch, or another activity that suits you.",
        "Move in a way that fits",
        "Movement can be adapted to your circumstances; you do not need to hit a target right now.",
        "movement"
      ),
      makeSuggestion(
        "Pick an activity you enjoy and make it as brief or gentle as you like.",
        "Keep it enjoyable",
        "Enjoyment and adapting activity to your abilities can help make movement more approachable.",
        "movement"
      ),
      makeSuggestion(
        "Rest or choose a different kind of support if movement does not feel right today.",
        "Rest is an option too",
        "General activity guidance should be adapted to your health, abilities, and circumstances.",
        "movement"
      ),
      makeSuggestion(
        "Try a seated stretch or another comfortable movement, if that suits your body.",
        "Choose an accessible option",
        "Movement can be adapted to your abilities and surroundings.",
        "movement"
      ),
      makeSuggestion(
        "If it fits your day, add a little movement to something you already do, such as walking around your space.",
        "Fit movement into your day",
        "Small amounts of movement can count; no target is required.",
        "movement"
      ),
      makeSuggestion(
        "Put on a song you enjoy and move, stretch, or simply listen.",
        "Move or listen",
        "Enjoyment matters more than following a particular exercise.",
        "nhs"
      ),
      makeSuggestion(
        "Invite someone to join you for a comfortable walk or another activity you both enjoy, if you want company.",
        "Share an activity",
        "Connection can make an activity feel more inviting, but going alone is fine too.",
        "nhs"
      ),
      makeSuggestion(
        "Pause and notice whether movement, rest, or another kind of support fits best right now.",
        "Check what feels right",
        "You can change your mind or stop at any point.",
        "selfCare"
      )
    ];
  } else if (focus === "enjoyment" || focus === "connection") {
    recommendations = [
      makeSuggestion(
        "Choose one small enjoyable or meaningful activity, or send a low-pressure message to someone you trust.",
        "A little enjoyment or connection",
        "Enjoyable activities and supportive social connection are options, not obligations.",
        "selfCare"
      ),
      makeSuggestion(
        "Make it easy to start: listen to one song, spend a few minutes on a hobby, or step outside if that suits you.",
        "Keep it small",
        "A personally enjoyable activity is an option, not something you have to complete.",
        "selfCare"
      ),
      makeSuggestion(
        "If tasks feel like too much, choose what can wait and leave one non-urgent thing for later.",
        "Ease the load",
        "Setting realistic priorities can help leave room for what matters to you.",
        "selfCare",
        "tasks"
      ),
      makeSuggestion(
        "Spend a few minutes on a hobby or interest without needing to finish anything.",
        "Make room for an interest",
        "An activity can be enjoyable even when it stays small.",
        "nhs"
      ),
      makeSuggestion(
        "Send a brief, low-pressure message to someone you would like to hear from.",
        "Reach out simply",
        "Connection can be a short exchange; you do not need to have a big conversation.",
        "nhs"
      ),
      makeSuggestion(
        "Choose a small creative activity, such as sketching, writing, or arranging something.",
        "Try something creative",
        "Choose an activity that suits your energy and interests.",
        "selfCare"
      ),
      makeSuggestion(
        "Notice one thing in your surroundings that you find pleasant or interesting.",
        "Notice something around you",
        "A brief pause can be enough; there is nothing to achieve.",
        "nhs"
      ),
      makeSuggestion(
        "If it feels meaningful, do one small kind thing for yourself or someone else.",
        "Choose a small kindness",
        "Keep it within what feels comfortable for you.",
        "nhs"
      )
    ];
  } else if (focus === "stress" || ["stressed", "anxious", "angry", "overwhelmed"].includes(moodSignal)) {
    const stressActivities = [
      makeSuggestion("If comfortable, try one minute of slow, unforced breathing; switch approaches if focusing on your breath feels uncomfortable.", "A moment to settle", "Relaxation techniques are optional and do not work the same way for everyone.", "relaxation"),
      makeSuggestion("Name five things you can see, then notice one sound and one physical sensation around you.", "Reconnect with the present", "Grounding is an optional way to direct attention to your surroundings.", "relaxation"),
      makeSuggestion("Soften your jaw and hands, and let your shoulders rest where they feel comfortable.", "Release some tension", "Relaxation practices can include noticing and easing muscle tension.", "relaxation"),
      makeSuggestion("Write down what is weighing on you and mark one part you can influence today, if any.", "Separate what you can act on", "A brief note can help distinguish what is actionable from what can wait.", "selfCare", "tasks"),
      makeSuggestion("If possible, take a brief pause away from the immediate stressor before deciding what comes next.", "Create a little space", "Taking time for supportive activities is part of general self-care guidance.", "selfCare"),
      makeSuggestion("Choose one non-urgent task that can wait, and give yourself permission to revisit it later.", "Make room in the list", "Leaving something for later is an option when your day allows.", "selfCare", "tasks"),
      makeSuggestion("Ask someone you trust for one specific kind of help or company.", "Reach for support", "Supportive social connection can be part of caring for your mental health.", "selfCare"),
      makeSuggestion("If it feels right, take a short walk or do a comfortable stretch, adapting movement to your abilities.", "Move in a way that fits", "Choose movement that feels accessible and comfortable for you.", "movement"),
      makeSuggestion("Silence one nonessential notification or close one source of extra input for a while.", "Lower the noise", "Choosing supportive surroundings is one option in general self-care.", "selfCare"),
      makeSuggestion("Listen to one song without doing another task at the same time.", "Take a small pause", "A personally enjoyable activity can be a low-pressure pause.", "nhs"),
      makeSuggestion("Spend a few minutes on a hands-on activity you enjoy, such as drawing, cooking, or a small hobby.", "Choose something absorbing", "Personally enjoyable activities can be part of general self-care.", "selfCare"),
      makeSuggestion("Shrink the next task to one small first step, then pause and decide whether to continue.", "Make starting easier", "Choose a step that feels realistic for your energy and time.", "selfCare", "tasks"),
      makeSuggestion("Look outside or step outdoors if accessible, and notice a few details in your surroundings.", "Change your surroundings", "A brief change of setting may feel supportive; choose what works for you.", "selfCare"),
      makeSuggestion("Leave a small buffer before your next commitment, if your schedule allows.", "Give yourself some room", "Setting realistic priorities can include making space between demands.", "selfCare", "tasks"),
      makeSuggestion("Try a guided relaxation or mindfulness audio if that feels comfortable; stop if it does not suit you.", "Use a guide if helpful", "Relaxation techniques are optional and may not suit everyone.", "relaxation"),
      makeSuggestion("Gently tense and release your hands once or twice, only if that feels comfortable.", "Try a brief muscle reset", "Some relaxation approaches use gentle tensing and releasing of muscles.", "relaxation"),
      makeSuggestion("Write one priority for the next hour and leave the rest of the list for later.", "Choose one priority", "A short priority list can leave room to adjust as the day changes.", "selfCare", "tasks"),
      makeSuggestion("If possible, move to a quieter spot or reduce one source of noise around you.", "Find a calmer setting", "Choosing a supportive environment is one optional self-care step.", "selfCare"),
      makeSuggestion("Choose a kind, realistic sentence to tell yourself, such as 'I can take one step at a time.'", "Try a steadier perspective", "Self-care can include choosing supportive ways to respond to stress.", "selfCare"),
      makeSuggestion("If appropriate, set a gentle boundary around one non-urgent request or interruption.", "Protect a little focus", "A small boundary may help protect time for a priority or a break.", "selfCare", "tasks"),
      makeSuggestion("Pause screen use briefly and focus your eyes on something farther away.", "Take a screen pause", "A short pause is an optional way to change pace and attention.", "selfCare"),
      makeSuggestion("Notice where you feel tension without needing to change or judge it right away.", "Check in without pressure", "Relaxation techniques can involve noticing the body's response.", "relaxation"),
      makeSuggestion("Reset one small part of your space, such as putting away a single item.", "Make one small reset", "A small, realistic change is enough; there is no need to do more.", "nhs"),
      makeSuggestion("If you have the flexibility, pause planning and do one enjoyable thing for a few minutes.", "Step out of planning mode", "Enjoyable activities are one option in general self-care guidance.", "selfCare"),
      makeSuggestion("Press your feet gently into the floor and notice the support beneath you, if that feels comfortable.", "Notice what supports you", "You can stop or choose another grounding approach at any time.", "relaxation"),
      makeSuggestion("Choose one non-urgent decision to postpone until you have more space to think.", "Give a decision more time", "Not every decision needs to be made immediately.", "nhs", "tasks"),
      makeSuggestion("Write a short note about what you need next, such as quiet, company, or a pause.", "Name what might help", "A simple check-in can help you choose your own kind of support.", "selfCare"),
      makeSuggestion("If possible, step away from a screen or busy space for a brief change of pace.", "Change the input", "A small environmental change is optional; choose what feels comfortable.", "nhs"),
      makeSuggestion("Read a few lines of something familiar or enjoyable, if you want a quiet pause.", "Take a quiet pause", "A short enjoyable activity can be enough.", "nhs"),
      makeSuggestion("Let someone you trust know you are having a difficult moment, even if you do not need advice.", "Ask for company", "Support can mean being heard, not necessarily solving the problem.", "selfCare"),
      makeSuggestion("Choose one small part of your surroundings to make more comfortable.", "Adjust your space", "A supportive environment can look different for everyone.", "nhs"),
      makeSuggestion("If it feels useful, set a gentle stopping point for your next task before you begin.", "Choose a stopping point", "A clear limit can help keep a task manageable.", "selfCare", "tasks"),
      makeSuggestion("Notice one thing you have already handled today, without needing to rate it.", "Acknowledge your effort", "Progress does not need to be measured to count.", "nhs"),
      makeSuggestion("If focusing on your breath is uncomfortable, try noticing colors or sounds around you instead.", "Choose another anchor", "You can choose a grounding approach that feels comfortable, or skip it.", "relaxation"),
      makeSuggestion("Give yourself a few minutes to do nothing in particular, if your schedule allows.", "Leave a little open space", "Resting is a valid option; there is no task to complete.", "selfCare"),
      makeSuggestion("Pick one small source of comfort, such as a familiar song or a comfortable seat.", "Choose a comfort", "A personally comforting choice can be small and simple.", "nhs")
    ];
    const dayNumber = Math.floor(Date.parse(`${getTodayKey()}T00:00:00.000Z`) / 86400000);
    const groupCount = Math.ceil(stressActivities.length / 3);
    const groupIndex = ((dayNumber % groupCount) + groupCount) % groupCount;
    const startIndex = groupIndex * 3;
    recommendations = stressActivities.slice(startIndex, startIndex + 3);
  } else if (["sad", "low", "lonely"].includes(moodSignal)) {
    recommendations = [
      makeSuggestion(
        "Choose one small enjoyable or meaningful activity, or send a low-pressure message to someone you trust.",
        "Gentle support",
        "Enjoyable activities and supportive social connection are options, not obligations.",
        "selfCare"
      ),
      makeSuggestion(
        "Make it easy to start: listen to one song, spend a few minutes on a hobby, or step outside if that suits you.",
        "Keep it small",
        "A small, personally enjoyable activity is an option, not something you have to complete.",
        "selfCare"
      ),
      makeSuggestion(
        "If tasks feel like too much, choose what can wait and leave one non-urgent thing for later.",
        "Ease the load",
        "Leaving something for later can be a reasonable choice.",
        "selfCare",
        "tasks"
      ),
      makeSuggestion(
        "Let someone you trust know that today feels hard, if sharing would help.",
        "Reach out at your pace",
        "You can ask simply for company or someone to listen.",
        "nhs"
      ),
      makeSuggestion(
        "Choose a familiar activity that feels comforting, even if you only spend a little time on it.",
        "Return to something familiar",
        "A small activity can be enough; there is nothing to finish.",
        "nhs"
      ),
      makeSuggestion(
        "If being around others feels helpful, spend a little time with someone supportive.",
        "Choose supportive company",
        "Connection can be low-pressure and on your terms.",
        "selfCare"
      ),
      makeSuggestion(
        "Set aside one expectation for today that does not need your attention right now.",
        "Lower one expectation",
        "It is reasonable to focus on what matters most in this moment.",
        "nhs",
        "tasks"
      ),
      makeSuggestion(
        "Try a small practical action that would make the next hour easier, or choose rest instead.",
        "Make the next hour gentler",
        "You can choose between a small action and a pause.",
        "selfCare",
        "tasks"
      )
    ];
  } else if (["drained", "tired"].includes(moodSignal)) {
    recommendations = [
      makeSuggestion(
        "If possible, take a pause or move one non-urgent demand. If you need to continue, choose a small first step with a clear stopping point.",
        "Make room to recover",
        "A pause or a smaller goal may fit better than pushing through every task.",
        "selfCare",
        "tasks"
      ),
      makeSuggestion(
        "Notice whether rest, a quieter setting, or a change of pace would fit your needs right now.",
        "Check what would help",
        "This is an optional check-in, not a generic target or assessment.",
        "selfCare"
      ),
      makeSuggestion(
        "If tiredness or sleep trouble keeps affecting daily life, consider discussing it with a healthcare professional.",
        "Support is available",
        "A wellness app cannot assess persistent sleep or health concerns.",
        "sleep"
      ),
      makeSuggestion(
        "If you can, lower one demand or move it to a time when you may have more energy.",
        "Reduce one demand",
        "Adjusting plans is an option when your circumstances allow.",
        "nhs",
        "tasks"
      ),
      makeSuggestion(
        "Choose a low-effort task or leave non-urgent tasks for later.",
        "Match the task to your energy",
        "You do not need to complete everything today.",
        "selfCare",
        "tasks"
      ),
      makeSuggestion(
        "Take a quiet pause and check whether you need rest, support, or a change of pace.",
        "Pause and check in",
        "There is no need to force a particular response.",
        "nhs"
      ),
      makeSuggestion(
        "If a short, comfortable stretch feels right, try one; resting is also okay.",
        "Choose movement or rest",
        "Adapt movement to your abilities and how you feel today.",
        "movement"
      ),
      makeSuggestion(
        "If tiredness is unusual or worrying, consider asking a healthcare professional for advice.",
        "Consider getting support",
        "Only a qualified professional can help assess ongoing or concerning tiredness.",
        "sleep"
      )
    ];
  } else if (["positive", "happy", "good", "great", "energized"].includes(moodSignal)) {
    recommendations = [
      makeSuggestion(
        "If you want, spend a few minutes on something you enjoy or share the moment with someone. You do not need to turn a good moment into more work.",
        "Enjoy what is working",
        "Enjoyable activities and supportive connection are options, not obligations.",
        "selfCare"
      ),
      makeSuggestion(
        "Keep one part of your day that is already working, and leave room to rest.",
        "Keep a comfortable rhythm",
        "There is no need to add more just because you feel okay.",
        "selfCare"
      ),
      makeSuggestion(
        "If movement feels comfortable, choose a few minutes of walking, stretching, or another accessible activity.",
        "Move if it fits",
        "Movement can be adapted to what feels comfortable and accessible for you.",
        "movement"
      ),
      makeSuggestion(
        "Share something that went well with someone you trust, if you feel like connecting.",
        "Share a good moment",
        "Connection is optional and can be as brief as you like.",
        "nhs"
      ),
      makeSuggestion(
        "Enjoy a part of your day that is already working without adding another goal.",
        "Let good be enough",
        "There is no need to turn a positive moment into more work.",
        "nhs"
      ),
      makeSuggestion(
        "Spend a few minutes with a hobby or interest you have been meaning to return to.",
        "Revisit an interest",
        "Choose something for enjoyment, not completion.",
        "selfCare"
      ),
      makeSuggestion(
        "Notice what is helping today and consider keeping that part of your routine.",
        "Keep what works",
        "You can keep, change, or drop routines as your needs shift.",
        "nhs"
      ),
      makeSuggestion(
        "If you have energy for it, offer a small kindness to yourself or someone else.",
        "Share a little kindness",
        "Keep the gesture comfortable and realistic.",
        "selfCare"
      )
    ];
  } else if (taskCount >= 3) {
    recommendations = [
      makeSuggestion(
        "If your list feels heavy, choose what truly needs attention today and decide what can wait.",
        "Make space in the list",
        "A task list is not a measure of your well-being; you can choose what matters or what can wait.",
        "selfCare",
        "tasks"
      ),
      makeSuggestion(
        "Pick one manageable first step, then pause and decide whether to continue.",
        "One step is enough",
        "A task list is a set of options, not a measure of your well-being.",
        "selfCare",
        "tasks"
      ),
      makeSuggestion(
        "If you have been sitting and movement feels comfortable, try a few minutes of walking, stretching, or another accessible movement.",
        "Take a movement break",
        "A small amount of comfortable movement can count; no target is required.",
        "movement"
      ),
      makeSuggestion(
        "Pick one thing that truly needs attention today and set a realistic stopping point.",
        "Choose a priority and a limit",
        "You can make another plan later; today does not have to hold everything.",
        "nhs",
        "tasks"
      ),
      makeSuggestion(
        "Ask whether one task can be simplified, shared, or moved to another day.",
        "Make the list more workable",
        "Adjusting a plan is a valid way to respond to a full day.",
        "selfCare",
        "tasks"
      ),
      makeSuggestion(
        "Start with the item that feels easiest to move forward, if choosing a starting point would help.",
        "Choose an easier entry point",
        "The first task does not have to be the most important one.",
        "nhs",
        "tasks"
      ),
      makeSuggestion(
        "Write down what can wait so you do not have to keep holding it in mind.",
        "Set aside what can wait",
        "Your plan can stay flexible as the day changes.",
        "selfCare",
        "tasks"
      ),
      makeSuggestion(
        "If you are stuck, ask someone for a quick check-in or help with one part.",
        "Get a little support",
        "Support can be specific and small.",
        "nhs",
        "tasks"
      )
    ];
  } else if (!moodLogged) {
    recommendations = [
      makeSuggestion(
        "Choose what fits today: rest, movement, connection, or one small practical step. You do not need to log anything first.",
        "Start with what you need",
        "This is optional, not a prompt to fill in missing data. Choose activities and support that work for you.",
        "selfCare"
      ),
      makeSuggestion(
        "If you have been sitting and movement feels comfortable, try a few minutes of walking, stretching, or another accessible movement.",
        "Move if it fits",
        "A small amount of comfortable movement can count; no target is required.",
        "movement"
      ),
      makeSuggestion(
        "Choose a small enjoyable activity or reach out to someone supportive if connection would feel good.",
        "Choose what feels supportive",
        "Enjoyable activities and supportive connection are options, not obligations.",
        "selfCare"
      ),
      makeSuggestion(
        "Take a moment to notice what you need most right now: quiet, company, movement, or a pause.",
        "Check what you need",
        "You can choose what fits without logging anything first.",
        "nhs"
      ),
      makeSuggestion(
        "If a small practical task would help, choose one that can be paused easily.",
        "Try one flexible task",
        "A task can be small and optional, not another requirement.",
        "selfCare",
        "tasks"
      ),
      makeSuggestion(
        "Listen to a song, look outside, or do another small thing you already enjoy.",
        "Choose a small comfort",
        "A familiar enjoyable activity can be enough.",
        "nhs"
      ),
      makeSuggestion(
        "If movement feels comfortable, try a gentle change of position or a short walk.",
        "Move only if it suits you",
        "Choose an accessible option or rest instead.",
        "movement"
      ),
      makeSuggestion(
        "Send someone a short message or spend a few quiet minutes on your own, whichever feels better.",
        "Choose connection or quiet",
        "Both connection and time alone can be valid choices.",
        "nhs"
      )
    ];
  } else {
    recommendations = [
      makeSuggestion(
        "If you have been sitting and movement feels comfortable, try a few minutes of walking, stretching, or another accessible movement.",
        "Move if it fits",
        "A small amount of comfortable movement can count; no target is required.",
        "movement"
      ),
      makeSuggestion(
        "Choose a small enjoyable activity or reach out to someone supportive if connection would feel good.",
        "A moment for enjoyment or connection",
        "Enjoyable activities and supportive connection are options, not obligations.",
        "selfCare"
      ),
      makeSuggestion(
        "If an open task is weighing on you, choose one small next step or decide what can wait.",
        "Keep it manageable",
        "A task list is a set of options, not a measure of your well-being.",
        "selfCare",
        taskCount ? "tasks" : ""
      ),
      makeSuggestion(
        "Choose a brief, enjoyable activity that asks nothing more of you.",
        "Make room for enjoyment",
        "A small pause can be enough.",
        "nhs"
      ),
      makeSuggestion(
        "If you want company, send a low-pressure message to someone you trust.",
        "Connect at your pace",
        "You can keep connection simple and on your terms.",
        "selfCare"
      ),
      makeSuggestion(
        "Take a comfortable movement break if it suits you, or stay where you are and rest.",
        "Movement or rest",
        "There is no single right choice for everyone.",
        "movement"
      ),
      makeSuggestion(
        "Notice one thing that feels manageable and leave the rest open for now.",
        "Keep the next step flexible",
        "Your needs may change as the day goes on.",
        "nhs"
      ),
      makeSuggestion(
        "If you have a task in mind, decide whether to start, simplify, or postpone it.",
        "Choose what to do with the task",
        "Each option is valid depending on what matters today.",
        "selfCare",
        taskCount ? "tasks" : ""
      )
    ];
  }

  return recommendations;
}

const TODAY_FOCUS_GENTLE_IDEAS = [
  {
    action: "Keep one part of your day simple, and leave the rest flexible.",
    state: "Keep it flexible",
    prompt: "You do not need to add more just because you have room."
  },
  {
    action: "Take a few minutes for something familiar that you enjoy, without needing to finish it.",
    state: "Make room for enjoyment",
    prompt: "A small amount of time can be enough."
  },
  {
    action: "If you need one, choose a comfortable drink or snack that suits you.",
    state: "Choose what feels good",
    prompt: "There is no target or rule to meet."
  },
  {
    action: "Take a short pause between activities, if your day allows.",
    state: "Leave a little space",
    prompt: "The pause does not need to be productive."
  },
  {
    action: "Make one small part of your space more comfortable, if that would help.",
    state: "Adjust your space",
    prompt: "A small change is enough; you can also leave it as it is."
  },
  {
    action: "Put on a familiar song, or enjoy a little quiet—whichever feels better.",
    state: "Choose a sound or some quiet",
    prompt: "There is no one right way to take a pause."
  },
  {
    action: "If it suits you, step outside or look through a window and notice what is there.",
    state: "Notice your surroundings",
    prompt: "You can keep this brief and accessible."
  },
  {
    action: "Give yourself extra time to switch between activities, if you can.",
    state: "Take transitions gently",
    prompt: "You do not have to move at anyone else's pace."
  },
  {
    action: "Reach out to someone supportive, or enjoy some quiet if that is what you need.",
    state: "Choose connection or quiet",
    prompt: "Both are valid ways to care for yourself."
  },
  {
    action: "Choose a low-effort activity you enjoy, and stop whenever you have had enough.",
    state: "Keep it comfortable",
    prompt: "There is nothing you need to complete."
  },
  {
    action: "Notice one thing that has gone okay today, without turning it into a goal.",
    state: "Notice what is going okay",
    prompt: "It does not need to be anything big."
  },
  {
    action: "Let one non-urgent expectation wait if your day would feel easier that way.",
    state: "Make room for yourself",
    prompt: "Changing the plan is allowed."
  },
  {
    action: "Try a brief stretch or comfortable change of position, or choose rest instead.",
    state: "Move or rest",
    prompt: "Choose what feels accessible for you today."
  },
  {
    action: "Set aside a few minutes without needing to use them for anything.",
    state: "Leave a little open space",
    prompt: "Rest does not need to be earned."
  },
  {
    action: "Do one familiar part of your routine at a gentler pace, if you like.",
    state: "Keep a familiar rhythm",
    prompt: "You can keep, change, or skip the routine."
  },
  {
    action: "Choose between a small practical step and a pause—either is a valid choice.",
    state: "Choose what fits",
    prompt: "You can decide again later if your needs change."
  },
  {
    action: "Put something you may need within easy reach, if that would make the next part easier.",
    state: "Make the next part easier",
    prompt: "A small bit of preparation is plenty."
  },
  {
    action: "Spend a few minutes on something creative or hands-on, just for the experience.",
    state: "Try something creative",
    prompt: "It does not need to become a project."
  },
  {
    action: "Take a brief break from one source of extra noise or screen input, if you can.",
    state: "Lower the input",
    prompt: "A small pause is optional; choose what works for you."
  },
  {
    action: "If it feels comfortable, take a short walk or move in another way that suits you.",
    state: "Move in your own way",
    prompt: "Movement can be adapted, and rest is fine too."
  },
  {
    action: "Choose one thing you would like to make easier for yourself today.",
    state: "Make one thing easier",
    prompt: "It can be a small adjustment or asking someone for help."
  },
  {
    action: "Spend a little time with something that feels comforting or familiar.",
    state: "Choose a comfort",
    prompt: "A brief moment can be enough."
  },
  {
    action: "If your schedule allows, leave a little breathing room before your next commitment.",
    state: "Leave some breathing room",
    prompt: "You do not have to fill every available minute."
  },
  {
    action: "Take a moment to check whether you would prefer company, quiet, movement, or rest.",
    state: "Check what you need",
    prompt: "You can choose one small thing, or do nothing for now."
  }
];

const TODAY_FOCUS_PENDING_TASK_IDEAS = [
  {
    action: "If you would like, you could finish one pending task today—or just take its first small step.",
    state: "One task, if it helps",
    prompt: "It is also okay to leave it for later."
  },
  {
    action: "Would finishing one pending task make today a little easier? You could start whenever you feel ready.",
    state: "Choose a task if you want",
    prompt: "There is no need to do the whole list."
  },
  {
    action: "If you have room for it, choose one pending task and work on it at a comfortable pace.",
    state: "A manageable task",
    prompt: "You can pause, simplify it, or postpone it."
  },
  {
    action: "You could pick the pending task that feels easiest to move forward, if you would like.",
    state: "Start where it feels easiest",
    prompt: "A few minutes is enough for now."
  },
  {
    action: "If finishing something would feel satisfying, choose one pending task to try.",
    state: "One small finish, if useful",
    prompt: "You do not have to finish it today."
  }
];

const todayFocusSuggestionOrders = new Map();

function getRandomizedTodayFocusSuggestions(suggestions) {
  const key = JSON.stringify(suggestions.map(({ action, prompt, type = "" }) => [action, prompt, type]));
  if (!todayFocusSuggestionOrders.has(key)) {
    const shuffled = [...suggestions];
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
    }
    todayFocusSuggestionOrders.set(key, shuffled);
  }
  return todayFocusSuggestionOrders.get(key) || suggestions;
}

function formatWellbeingSuggestion(suggestion, { includePrompt = false } = {}) {
  if (!suggestion) return "";
  const parts = [String(suggestion.action || "").trim()];
  if (includePrompt && suggestion.prompt) parts.push(String(suggestion.prompt).trim());
  return parts.filter(Boolean).join(" ");
}

function stripLegacyGuidanceAttribution(value) {
  return String(value || "")
    .replace(/\s*General guidance:\s*[^.\n]*\.?\s*$/i, "")
    .trim();
}

function renderWellbeingSuggestionDetails(target, suggestion) {
  if (!target || !suggestion) return;
  target.replaceChildren(document.createTextNode(`${suggestion.prompt || ""} `));
}

const WELLNESS_SUGGESTION_ROTATION_MS = 90000;
let wellnessCardSuggestionTimeoutId = null;
let wellnessCardSuggestionOptions = [];
let wellnessCardSuggestionKey = "";
let wellnessCardSuggestionIndex = 0;
let wellnessReflectionLogSignature = null;

function scheduleWellnessCardSuggestionRotation() {
  if (wellnessCardSuggestionTimeoutId !== null || wellnessCardSuggestionOptions.length < 2) return;
  wellnessCardSuggestionTimeoutId = window.setTimeout(() => {
    wellnessCardSuggestionTimeoutId = null;
    if (document.visibilityState === "hidden") {
      scheduleWellnessCardSuggestionRotation();
      return;
    }
    renderWellnessCardSuggestions(wellnessCardSuggestionOptions, { rotate: true });
  }, WELLNESS_SUGGESTION_ROTATION_MS);
}

function renderWellnessCardSuggestions(suggestions, { rotate = false } = {}) {
  const options = (Array.isArray(suggestions) ? suggestions : [])
    .filter((suggestion) => String(suggestion?.action || "").trim());
  if (!options.length) {
    if (wellnessCardSuggestionTimeoutId !== null) {
      window.clearTimeout(wellnessCardSuggestionTimeoutId);
      wellnessCardSuggestionTimeoutId = null;
    }
    wellnessCardSuggestionOptions = [];
    wellnessCardSuggestionKey = "";
    if (wellnessDoNowEl) wellnessDoNowEl.replaceChildren();
    return;
  }

  const previousAction = wellnessCardSuggestionOptions[wellnessCardSuggestionIndex]?.action || "";
  const nextKey = options.map((suggestion) => suggestion.action).join("\n");
  if (nextKey !== wellnessCardSuggestionKey) {
    wellnessCardSuggestionIndex = 0;
    if (rotate && options.length > 1 && options[0].action === previousAction) {
      wellnessCardSuggestionIndex = 1;
    }
    wellnessCardSuggestionKey = nextKey;
  } else if (rotate && options.length > 1) {
    wellnessCardSuggestionIndex = (wellnessCardSuggestionIndex + 1) % options.length;
  }
  wellnessCardSuggestionOptions = options;

  const suggestion = options[wellnessCardSuggestionIndex] || options[0];
  if (wellnessDoNowEl) {
    wellnessDoNowEl.replaceChildren();
    const heading = document.createElement("b");
    heading.textContent = "A GENTLE NEXT STEP: ";
    const action = document.createElement("span");
    action.textContent = suggestion.action;
    wellnessDoNowEl.append(heading, action);
  }
  scheduleWellnessCardSuggestionRotation();
}

function getWellnessReflectionLogSignature(todayKey, moodToday, waterToday, sleepToday) {
  const countToday = (dates) => dates.filter((date) => dateToKey(date) === todayKey).length;
  const taskState = getTodayTaskEntries()
    .map((entry) => `${entry.id || ""}:${entry.completed ? 1 : 0}:${dateToKey(entry.completedAt) || ""}`)
    .sort();
  return JSON.stringify({
    todayKey,
    moodToday,
    moodLogs: countMoodEntriesForDate(todayKey),
    waterToday,
    waterLogs: countToday(waterDates),
    sleepToday,
    sleepLogs: countToday(sleepDates),
    gratitudeLogs: gratitudeEntries.filter((entry) => dateToKey(entry.time) === todayKey).length,
    taskState,
    dailyChallengeCompleted
  });
}

function getWellbeingSuggestionOptions({
  moodLabel = "",
  moodLogged = false,
  emotion = "",
  pendingTasks = 0
} = {}) {
  const candidates = [
    ...getEvidenceBasedWellbeingSuggestions({ moodLabel, moodLogged, emotion, pendingTasks }),
    ...getEvidenceBasedWellbeingSuggestions({ topic: "tasks" }),
    ...getEvidenceBasedWellbeingSuggestions({ topic: "movement" }),
    ...getEvidenceBasedWellbeingSuggestions({ topic: "enjoyment" }),
    ...getEvidenceBasedWellbeingSuggestions({ topic: "sleep" })
  ];
  const seenActions = new Set();
  return candidates.filter((suggestion) => {
    const key = String(suggestion.action || "").trim().toLowerCase();
    if (!key || seenActions.has(key)) return false;
    seenActions.add(key);
    return true;
  });
}

function focusDashboardCard(cardType) {
  const targets = { mood, tasks: task, water: waterInput, sleep: sleepInput };
  const target = targets[cardType];
  const card = target?.closest(".card");
  if (!card) return;
  if (card.hidden && card.dataset.appView) {
    window.setDashboardView?.(card.dataset.appView, false);
  }
  card.scrollIntoView({ behavior: "smooth", block: "center" });
  window.setTimeout(() => target?.focus(), 350);
}

function getDayProgressDetails({ moodLogged, sleepLogged, hasWaterGoal, waterToday, waterGoalValue, totalTasks, doneTasks }) {
  const signals = [
    { complete: moodLogged ? 1 : 0, weight: 1 },
    { complete: sleepLogged ? 1 : 0, weight: 1 }
  ];
  const trackedParts = ["mood", "sleep"];
  if (hasWaterGoal && waterGoalValue > 0) {
    signals.push({
      complete: Math.min(1, Math.max(0, Number(waterToday) || 0) / waterGoalValue),
      weight: 1
    });
    trackedParts.push("water goal");
  }
  if (totalTasks > 0) {
    const safeTotalTasks = Math.max(0, Number(totalTasks) || 0);
    const safeDoneTasks = Math.min(safeTotalTasks, Math.max(0, Number(doneTasks) || 0));
    signals.push({
      complete: safeDoneTasks / safeTotalTasks,
      weight: 1
    });
    trackedParts.push(`${safeDoneTasks}/${safeTotalTasks} planned task${safeTotalTasks === 1 ? "" : "s"}`);
  }

  const percent = Math.round(
    signals.reduce((sum, signal) => sum + signal.complete * signal.weight, 0)
      / signals.reduce((sum, signal) => sum + signal.weight, 0) * 100
  );
  const progressState = percent >= 100
    ? { key: "complete", status: "Tracked check-ins are in place" }
    : percent >= 70
      ? { key: "steady", status: "A steady rhythm is taking shape" }
      : percent >= 35
        ? { key: "taking-shape", status: "Taking shape, one step at a time" }
        : { key: "starting", status: "A gentle start" };
  const trackedSummary = trackedParts.length > 2
    ? `${trackedParts.slice(0, -1).join(", ")}, and ${trackedParts[trackedParts.length - 1]}`
    : trackedParts.join(" and ");

  return {
    percent,
    ...progressState,
    note: `Tracked areas: ${trackedSummary}. Each area is weighted equally.${hasWaterGoal ? "" : " Water isn't included because no goal is set."} This is a snapshot, not a score.`
  };
}

function renderDayProgress(details) {
  if (!dayProgressEl || !dayProgressBarEl || !dayProgressFillEl) return;
  const { percent, key, status, note } = details;
  dayProgressEl.dataset.progressState = key;
  dayProgressFillEl.style.width = `${percent}%`;
  dayProgressBarEl.setAttribute("aria-valuenow", String(percent));
  dayProgressBarEl.setAttribute("aria-valuetext", `${percent}% — ${status}`);
  if (dayProgressValueEl) dayProgressValueEl.textContent = `${percent}%`;
  if (dayProgressStatusEl) dayProgressStatusEl.textContent = status;
  if (dayProgressNoteEl) dayProgressNoteEl.textContent = note;
}

let minimumDayPlan = { userId: "", dateKey: "", energy: "", templateId: "" };
let minimumDayPlanResetTimeoutId = null;
const MINIMUM_DAY_ENERGY_LEVELS = new Set(["low", "some", "more"]);

function clearMinimumDayPlanResetSchedule() {
  if (!minimumDayPlanResetTimeoutId) return;
  clearTimeout(minimumDayPlanResetTimeoutId);
  minimumDayPlanResetTimeoutId = null;
}

function resetMinimumDayPlanForUtcDay(userId) {
  if (minimumDayPlan.userId !== userId || minimumDayPlan.dateKey === getTodayKey()) return;
  minimumDayPlan = { userId, dateKey: getTodayKey(), energy: "", templateId: "" };
  renderMinimumDayPlan();
}

function scheduleMinimumDayPlanReset(userId) {
  clearMinimumDayPlanResetSchedule();
  if (!userId) return;

  minimumDayPlanResetTimeoutId = setTimeout(() => {
    if (auth.currentUser?.uid !== userId) {
      clearMinimumDayPlanResetSchedule();
      return;
    }
    resetMinimumDayPlanForUtcDay(userId);
    scheduleMinimumDayPlanReset(userId);
  }, getMillisecondsUntilNextMidnight());
}

const MINIMUM_DAY_PLAN_TEMPLATES = {
  low: [
    {
      id: "comfort-show",
      title: "Settle in with something comforting",
      duration: "20 min",
      steps: [
        { time: "3 min", text: "Find a comfortable spot and bring a drink you enjoy. If you feel hungry, add an easy snack like fruit, toast, or yogurt." },
        { time: "12 min", text: "Put on a familiar, comforting show or a light video, or choose something gentle to listen to. Let this be restful, not another thing to finish." },
        { time: "5 min", text: "Stay with it, stretch, or keep resting. When you feel ready, you can decide what would help next." }
      ]
    },
    {
      id: "easy-refreshment",
      title: "A small, easy refresh",
      duration: "15 min",
      steps: [
        { time: "3 min", text: "Choose something easy to drink—water, tea, or juice. If food sounds good, pick a simple snack you already have." },
        { time: "8 min", text: "Settle somewhere calm with a favorite song, a familiar episode, or a few pages of something light. Choose whichever feels easiest." },
        { time: "4 min", text: "Take your time. You can have a little more, keep resting, or leave the next decision until later." }
      ]
    },
    {
      id: "soft-landing",
      title: "Make the next few minutes softer",
      duration: "20 min",
      steps: [
        { time: "3 min", text: "Put on something comfortable or grab a blanket. Bring water or a warm drink if you would like one." },
        { time: "12 min", text: "Choose a low-effort comfort: watch something familiar, listen to an audiobook or playlist, or simply rest with your eyes closed." },
        { time: "5 min", text: "Check in with yourself. A snack, another drink, or more quiet time are all fine; there is no need to plan the whole day now." }
      ]
    }
  ],
  some: [
    {
      id: "task-sprint",
      title: "Finish one useful piece",
      duration: "25 min",
      steps: [
        { time: "3 min", text: "Pick one thing that would make today easier: answer a message, finish a small section of work, or take care of an appointment." },
        { time: "17 min", task: true, text: "Work on “{task}”. Choose a visible finish line, like sending the reply or completing one section.", noTaskText: "Send one reply, complete one small work section, or book one appointment. Choose just one." },
        { time: "5 min", text: "Save or send what you have. If it is unfinished, note the next step and let that be enough for now." }
      ]
    },
    {
      id: "everyday-reset",
      title: "Make one part of home feel easier",
      duration: "20 min",
      steps: [
        { time: "2 min", text: "Choose one: load the dishes, start a laundry cycle, or clear the surface you use most." },
        { time: "13 min", text: "Do only that one job. You can wash the dishes you need, get one load going, or clear enough space to use the surface again." },
        { time: "5 min", text: "Put away what you used and stop there. The rest can wait." }
      ]
    },
    {
      id: "out-and-about",
      title: "A short change of scene",
      duration: "25 min",
      steps: [
        { time: "3 min", text: "Put on shoes and choose an easy nearby route, a quiet outdoor spot, or one quick errand you already need to do." },
        { time: "17 min", text: "Take a relaxed walk, sit outside for a little while, or finish that one errand. Keep the pace comfortable." },
        { time: "5 min", text: "Head back or settle in. Have a drink if you want, then choose whether to continue or call it done." }
      ]
    }
  ],
  more: [
    {
      id: "workout",
      title: "Move with a bit of purpose",
      duration: "35 min",
      steps: [
        { time: "5 min", text: "Warm up with a brisk walk and a few easy shoulder, hip, and ankle movements." },
        { time: "22 min", text: "Choose a route for a brisk walk, a short bodyweight circuit, a bike ride, or your usual workout. Keep the effort comfortable and stop if anything hurts." },
        { time: "8 min", text: "Slow down, stretch only if it feels good, and have some water while you catch your breath." }
      ]
    },
    {
      id: "deep-work",
      title: "Make progress on one priority",
      duration: "45 min",
      steps: [
        { time: "5 min", text: "Choose one priority. Open the document, materials, or tools you need, and set aside distractions for this block." },
        { time: "30 min", task: true, text: "Work on “{task}”. Aim for a clear milestone: draft one section, finish one problem, or prepare the next deliverable.", noTaskText: "Draft one section, finish one problem, or prepare a deliverable for a project that matters to you." },
        { time: "10 min", text: "Save or send the result. Write down exactly where to restart next time, then take a proper pause." }
      ]
    },
    {
      id: "life-admin",
      title: "Get a few practical things handled",
      duration: "40 min",
      steps: [
        { time: "5 min", text: "Pick up to three specific jobs: reply to a message, book an appointment, pay a bill that is due, or sort one form." },
        { time: "25 min", task: true, text: "Start with “{task}”. Finish it if it is short; otherwise, complete one concrete part and note what remains.", noTaskText: "Work through the small jobs you picked, one at a time. Leave anything complicated for another session." },
        { time: "10 min", text: "Check what is finished, note any follow-up, and close the pages or messages you no longer need." }
      ]
    }
  ]
};

function getMinimumDayPlanTemplate(userId, dateKey, energy, preferredTemplateId = "") {
  const templates = MINIMUM_DAY_PLAN_TEMPLATES[energy] || [];
  if (!templates.length) return null;
  const preferred = templates.find((template) => template.id === preferredTemplateId);
  if (preferred) return preferred;
  if (energy === "more") return templates[0];

  const seed = `${userId}:${dateKey}:${energy}`;
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }
  return templates[hash % templates.length];
}

function renderMinimumDayPlan() {
  const summary = document.getElementById("minimumDayPlanSummary");
  const actionsList = document.getElementById("minimumDayPlanActions");
  const planContent = document.getElementById("minimumDayPlanContent");
  const emptyState = document.getElementById("minimumDayEmptyState");
  const planTitle = document.getElementById("minimumDayPlanTitle");
  const planDuration = document.getElementById("minimumDayPlanDuration");
  if (!summary || !actionsList || !planContent || !emptyState || !planTitle || !planDuration) return;

  const todayKey = getTodayKey();
  const selectedEnergy = minimumDayPlan.dateKey === todayKey ? minimumDayPlan.energy : "";
  const tryAnotherButton = document.getElementById("minimumDayTryAnotherBtn");
  if (tryAnotherButton) tryAnotherButton.hidden = !selectedEnergy;
  const energyPicker = document.querySelector(".minimum-day-energy");
  if (energyPicker) {
    if (selectedEnergy) energyPicker.dataset.selectedEnergy = selectedEnergy;
    else delete energyPicker.dataset.selectedEnergy;
  }
  document.querySelectorAll("[data-energy-option]").forEach((option) => {
    const input = option.querySelector('input[type="radio"]');
    if (input) input.checked = option.dataset.energyOption === selectedEnergy;
  });

  actionsList.replaceChildren();
  if (!selectedEnergy) {
    planContent.hidden = true;
    emptyState.hidden = false;
    return;
  }

  const template = getMinimumDayPlanTemplate(
    minimumDayPlan.userId,
    todayKey,
    selectedEnergy,
    minimumDayPlan.templateId
  );
  if (!template) return;
  planContent.hidden = false;
  emptyState.hidden = true;
  const pendingTasks = getTodayTaskEntries()
    .filter((entry) => !entry?.completed && String(entry?.text || "").trim())
    .map((entry) => String(entry.text).trim());
  planTitle.textContent = template.title;
  planDuration.textContent = `${template.duration} suggested`;
  summary.textContent = "Start with any step that helps. The order and timing are flexible.";
  template.steps.forEach((step) => {
    const item = document.createElement("li");
    item.className = "minimum-day-step";
    const time = document.createElement("span");
    time.className = "minimum-day-step-time";
    time.textContent = step.time;
    const text = document.createElement("span");
    text.className = "minimum-day-step-copy";
    const taskIndex = Number.isInteger(step.taskIndex) ? step.taskIndex : 0;
    const task = pendingTasks[taskIndex] || pendingTasks[0];
    if (step.task) {
      const shortTask = task && task.length > 72 ? `${task.slice(0, 69).trimEnd()}…` : task;
      text.textContent = shortTask
        ? step.text.replace("{task}", `“${shortTask}”`)
        : step.noTaskText;
    } else {
      text.textContent = step.text;
    }
    item.append(time, text);
    actionsList.appendChild(item);
  });
}

async function loadMinimumDayPlan(userId) {
  scheduleMinimumDayPlanReset(userId);
  minimumDayPlan = { userId, dateKey: getTodayKey(), energy: "", templateId: "" };
  try {
    const snapshot = await fsGetDoc(doc(db, "users", userId, "settings", "minimumDayPlan"), "minimumDayPlan");
    if (!isActiveDataLoadUser(userId)) return;
    const data = snapshot.exists ? snapshot.data || {} : {};
    if (data.dateKey === getTodayKey() && MINIMUM_DAY_ENERGY_LEVELS.has(data.energy)) {
      const template = getMinimumDayPlanTemplate(userId, data.dateKey, data.energy, data.templateId);
      minimumDayPlan = { userId, dateKey: data.dateKey, energy: data.energy, templateId: template?.id || "" };
      if (template && data.templateId !== template.id) {
        void fsSetDoc(
          doc(db, "users", userId, "settings", "minimumDayPlan"),
          { templateId: template.id, updatedAt: serverTimestamp() },
          "minimumDayPlan",
          { merge: true }
        ).catch((err) => notifyFirestoreError(err));
      }
    }
    renderMinimumDayPlan();
  } catch (err) {
    if (!isActiveDataLoadUser(userId)) return;
    notifyFirestoreError(err);
  }
}

async function selectMinimumDayEnergy(energy) {
  const user = auth.currentUser;
  if (!user || !MINIMUM_DAY_ENERGY_LEVELS.has(energy)) return;

  const previousPlan = minimumDayPlan;
  const dateKey = getTodayKey();
  const template = getMinimumDayPlanTemplate(user.uid, dateKey, energy);
  const nextPlan = { userId: user.uid, dateKey, energy, templateId: template?.id || "" };
  minimumDayPlan = nextPlan;
  renderMinimumDayPlan();
  try {
    await fsSetDoc(
      doc(db, "users", user.uid, "settings", "minimumDayPlan"),
      { dateKey: nextPlan.dateKey, energy, templateId: nextPlan.templateId, updatedAt: serverTimestamp() },
      "minimumDayPlan",
      { merge: true }
    );
  } catch (err) {
    if (auth.currentUser?.uid === user.uid) {
      minimumDayPlan = previousPlan;
      renderMinimumDayPlan();
    }
    notifyFirestoreError(err);
  }
}

async function cycleMinimumDayPlan() {
  const user = auth.currentUser;
  const todayKey = getTodayKey();
  const energy = minimumDayPlan.dateKey === todayKey ? minimumDayPlan.energy : "";
  const templates = MINIMUM_DAY_PLAN_TEMPLATES[energy] || [];
  if (!user || !templates.length) return;

  const currentIndex = Math.max(0, templates.findIndex((template) => template.id === minimumDayPlan.templateId));
  const nextTemplate = templates[(currentIndex + 1) % templates.length];
  const previousPlan = minimumDayPlan;
  const nextPlan = { userId: user.uid, dateKey: todayKey, energy, templateId: nextTemplate.id };
  minimumDayPlan = nextPlan;
  renderMinimumDayPlan();
  try {
    await fsSetDoc(
      doc(db, "users", user.uid, "settings", "minimumDayPlan"),
      { dateKey: todayKey, energy, templateId: nextTemplate.id, updatedAt: serverTimestamp() },
      "minimumDayPlan",
      { merge: true }
    );
  } catch (err) {
    if (auth.currentUser?.uid === user.uid) {
      minimumDayPlan = previousPlan;
      renderMinimumDayPlan();
    }
    notifyFirestoreError(err);
  }
}

function updateDashboardFocus() {
  if (!todayFocusActionEl) return;
  const todayKey = getTodayKey();
  const waterToday = getTodayWater();
  const hasWaterGoal = waterGoal > 0;
  const effectiveWaterGoal = hasWaterGoal ? waterGoal : 0;
  const moodToday = moodHistory.reduce((lastMood, value, index) => (
    dateToKey(moodDates[index]) === todayKey ? value : lastMood
  ), "");
  const moodMeta = getMoodStateMeta(moodToday);
  const sleepToday = sleepHistory.reduce((lastValue, value, index) => (
    dateToKey(sleepDates[index]) === todayKey ? value : lastValue
  ), 0);
  const todayTasks = getTodayTaskEntries();
  const taskCounts = {
    totalTasks: todayTasks.length,
    doneTasks: todayTasks.filter((entry) => !!entry.completed).length
  };
  const pendingCount = todayTasks.filter((entry) => !entry.completed).length;
  renderDayProgress(getDayProgressDetails({
    moodLogged: moodMeta.logged,
    sleepLogged: sleepToday > 0,
    hasWaterGoal,
    waterToday,
    waterGoalValue: effectiveWaterGoal,
    totalTasks: taskCounts.totalTasks,
    doneTasks: taskCounts.doneTasks
  }));

  if (todayFocusMoodEl) todayFocusMoodEl.innerText = moodMeta.logged ? moodMeta.label : "Not logged";
  if (todayFocusSleepEl) todayFocusSleepEl.innerText = sleepToday > 0 ? `${Number(sleepToday).toFixed(1)}h` : "Not logged";
  if (todayFocusWaterEl) {
    const waterAmount = Number(waterToday) || 0;
    const formattedWater = Number.isInteger(waterAmount) ? String(waterAmount) : waterAmount.toFixed(1);
    todayFocusWaterEl.innerText = waterAmount > 0
      ? hasWaterGoal ? `${formattedWater}/${effectiveWaterGoal} glasses` : `${formattedWater} glasses`
      : "Not logged";
  }
  if (todayFocusTasksEl) todayFocusTasksEl.innerText = `${taskCounts.doneTasks}/${taskCounts.totalTasks}`;

  const suggestions = getEvidenceBasedWellbeingSuggestions({
    moodLabel: moodMeta.label,
    moodLogged: moodMeta.logged,
    pendingTasks: pendingCount
  }).filter((suggestion) => suggestion.type !== "tasks");
  const randomizedIdeas = getRandomizedTodayFocusSuggestions([
    ...suggestions,
    ...TODAY_FOCUS_GENTLE_IDEAS
  ]);
  let visibleIdeas = randomizedIdeas.slice(0, 3);
  if (pendingCount > 0) {
    const [taskIdea] = getRandomizedTodayFocusSuggestions(TODAY_FOCUS_PENDING_TASK_IDEAS);
    visibleIdeas = [{ ...taskIdea, type: "tasks" }, ...visibleIdeas.slice(0, 2)];
  }
  const focusCopy = visibleIdeas[0];

  todayFocusActionEl.innerText = focusCopy.action;
  if (todayFocusStateEl) todayFocusStateEl.innerText = focusCopy.state;
  renderWellbeingSuggestionDetails(todayFocusPromptEl, focusCopy);
  if (welcomeBackThisSession && todayFocusPromptEl) {
    todayFocusPromptEl.textContent = "Welcome back. No catching up needed—pick up where you are and take the next step that feels right.";
  }
  const button = todayFocusActionEl.closest(".dashboard-focus-checkin")?.querySelector(".dashboard-focus-button");
  if (button) {
    button.hidden = !focusCopy.type;
    if (focusCopy.type) {
      button.innerText = focusCopy.type === "mood" ? "Open mood check-in" : "View today’s tasks";
      button.setAttribute("onclick", `focusDashboardCard('${focusCopy.type}')`);
    }
  }

  if (todayFocusPrioritiesEl) {
    todayFocusPrioritiesEl.replaceChildren();
    visibleIdeas.slice(1, 3).forEach((suggestion) => {
      const item = document.createElement("li");
      const action = document.createElement("span");
      action.textContent = suggestion.action;
      const details = document.createElement("small");
      details.className = "wellness-guidance-note";
      renderWellbeingSuggestionDetails(details, suggestion);
      item.append(action, details);
      todayFocusPrioritiesEl.appendChild(item);
    });
  }
  renderMinimumDayPlan();
}

function updateWellnessScore() {
  updateDashboardFocus();
  const todayKey = getTodayKey();
  const waterToday = getTodayWater();
  const effectiveWaterGoal = waterGoal > 0 ? waterGoal : 8;
  const waterRatio = Math.min(1, waterToday / effectiveWaterGoal);
  const waterPoints = Math.round(waterRatio * 30);

  const sleepToday = sleepHistory.reduce((lastValue, value, index) => {
    const dateKey = dateToKey(sleepDates[index]);
    return dateKey === todayKey ? value : lastValue;
  }, 0);
  const sleepRatio = Math.min(1, sleepToday / 8);
  const sleepPoints = Math.round(sleepRatio * 25);

  const moodToday = moodHistory.reduce((lastMood, value, index) => {
    const dateKey = dateToKey(moodDates[index]);
    return dateKey === todayKey ? value : lastMood;
  }, "");
  const moodMeta = getMoodStateMeta(moodToday);
  const moodFactor = Number(moodMeta.wellnessFactor) || 0;
  const moodPoints = Math.round(moodFactor * 20);

  const taskScoreCounts = getWellnessTaskScoreCounts();
  const totalTasks = taskScoreCounts.totalTasks;
  const doneTasks = taskScoreCounts.doneTasks;
  const taskRatio = totalTasks ? doneTasks / totalTasks : 0;
  const taskPoints = Math.round(taskRatio * 15);

  const hasGratitudeToday = gratitudeEntries.some((entry) => dateToKey(entry.time) === todayKey);
  const gratitudePoints = hasGratitudeToday ? 10 : 0;
  const challengePoints = dailyChallengeCompleted ? 10 : 0;

  const actionBoost = Math.max(0, Number(wellnessActionBoost) || 0);
  const totalScore = Math.max(0, Math.min(100, waterPoints + sleepPoints + moodPoints + taskPoints + gratitudePoints + challengePoints + actionBoost));
  const pendingCount = getTodayTaskEntries().filter((entry) => !entry.completed).length;
  const suggestions = getEvidenceBasedWellbeingSuggestions({
    moodLabel: moodMeta.label,
    moodLogged: moodMeta.logged,
    pendingTasks: pendingCount
  });
  const logSignature = getWellnessReflectionLogSignature(todayKey, moodToday, waterToday, sleepToday);
  const rotateForNewLog = wellnessReflectionLogSignature !== null
    && logSignature !== wellnessReflectionLogSignature;
  wellnessReflectionLogSignature = logSignature;
  const hasScoreInputToday = hasWellnessScoreInputToday(todayKey);

  if (!hasScoreInputToday) {
    setWellnessScorePendingDisplay(suggestions, { rotate: rotateForNewLog });
    return;
  }

  setWellnessScoreDisplay(totalScore);
  if (wellnessReassuranceEl) {
    wellnessReassuranceEl.innerText = "You don’t need a high score right now. Today’s reflection can take shape across the day, slowly and steadily.";
  }

  renderWellnessCardSuggestions(suggestions, { rotate: rotateForNewLog });
}

const UNLOGGED_WATER_RISK_POINTS = 12;

function getCrashRiskSnapshot() {
  const todayKey = getTodayKey();

  const waterToday = getTodayWater();
  const hasWaterLoggedToday = waterDates.some((entry) => dateToKey(entry) === todayKey);
  const hasCustomWaterGoal = Number(waterGoal) > 0;
  const effectiveWaterGoal = waterGoal > 0 ? waterGoal : 8;
  const waterRatio = Math.min(1, waterToday / effectiveWaterGoal);

  const sleepToday = sleepHistory.reduce((lastValue, value, index) => {
    const dateKey = dateToKey(sleepDates[index]);
    return dateKey === todayKey ? value : lastValue;
  }, 0);
  const hasSleepLoggedToday = sleepDates.some((entry) => dateToKey(entry) === todayKey);

  const moodToday = moodHistory.reduce((lastMood, value, index) => {
    const dateKey = dateToKey(moodDates[index]);
    return dateKey === todayKey ? value : lastMood;
  }, "");
  const moodMeta = getMoodStateMeta(moodToday);

  const availableTasks = getTaskEntriesAvailableToday();
  const totalTasks = availableTasks.length;
  const doneTasks = availableTasks.filter((entry) => !!entry.completed).length;
  const pendingTasks = Math.max(0, totalTasks - doneTasks);
  const pendingRatio = totalTasks ? Math.max(0, pendingTasks / totalTasks) : 0;
  const gratitudeToday = gratitudeEntries.some((entry) => dateToKey(entry.time) === todayKey);
  const hasNonTaskLogToday = hasWaterLoggedToday
    || hasSleepLoggedToday
    || moodMeta.logged
    || gratitudeToday
    || dailyChallengeCompleted;

  if (!hasNonTaskLogToday) {
    return {
      risk: 0,
      level: "Low Risk",
      reasons: ["Log your first entries to generate risk analysis."],
      waterToday,
      sleepToday,
      waterRatio,
      hasWaterLoggedToday,
      hasSleepLoggedToday,
      moodLabel: moodMeta.label,
      hasMoodLoggedToday: moodMeta.logged,
      wellnessScore: calculateWellnessScoreValue(),
      hasNonTaskLogToday: false
    };
  }

  let risk = 0;
  const reasons = [];

  if (!hasSleepLoggedToday) {
    risk += 8;
    reasons.push("Sleep not logged yet");
  } else if (sleepToday < 6) {
    risk += 30;
    reasons.push("Very low sleep");
  } else if (sleepToday < 7) {
    risk += 16;
    reasons.push("Sleep slightly below recovery zone");
  }

  if (!hasWaterLoggedToday) {
    risk += UNLOGGED_WATER_RISK_POINTS;
    reasons.push("Water not logged yet");
  } else {
    const hydrationRisk = Math.round((1 - waterRatio) * 25);
    risk += hydrationRisk;
    if (hydrationRisk >= 10) {
      reasons.push(hasCustomWaterGoal ? "Hydration below target" : "Hydration low today");
    }
  }

  if (!moodMeta.logged) {
    risk += 14;
    reasons.push("Mood not logged yet");
  } else {
    risk += Number(moodMeta.crashRisk) || 0;
    if (moodMeta.riskReason) reasons.push(moodMeta.riskReason);
  }

  const taskRisk = Math.round(pendingRatio * 20);
  risk += taskRisk;
  if (pendingTasks >= 4 && taskRisk >= 10) reasons.push("Too many pending tasks");

  if (!gratitudeToday) risk += 6;
  if (!dailyChallengeCompleted) risk += 4;

  const wellnessScore = calculateWellnessScoreValue();
  if (wellnessScore < 50) {
    risk += 10;
    reasons.push("Wellness score currently low");
  }

  const relief = Math.max(0, Number(crashRiskActionRelief) || 0);
  risk = Math.max(0, Math.min(100, risk - relief));
  const level = risk >= 70 ? "High Risk" : risk >= 45 ? "Medium Risk" : "Low Risk";

  return {
    risk,
    level,
    reasons,
    waterToday,
    sleepToday,
    waterRatio,
    hasWaterLoggedToday,
    hasSleepLoggedToday,
    moodLabel: moodMeta.label,
    hasMoodLoggedToday: moodMeta.logged,
    wellnessScore,
    hasNonTaskLogToday: true
  };
}

function updateCrashPreventionUI() {
  if (!crashRiskValue || !crashRiskLevel || !crashRiskReason) return;
  if (document.body.classList.contains("splash-active")) return;
  const snapshot = getCrashRiskSnapshot();
  crashRiskValue.innerText = `${snapshot.risk}/100`;
  crashRiskLevel.innerText = snapshot.risk >= 70
    ? "Extra care"
    : snapshot.risk >= 45
      ? "Take it gently"
      : "Steady";
  if (crashRiskFill) {
    crashRiskFill.style.width = `${snapshot.risk}%`;
    crashRiskFill.classList.remove("is-low", "is-mid", "is-high", "is-critical");
    if (snapshot.risk >= 75) crashRiskFill.classList.add("is-critical");
    else if (snapshot.risk >= 55) crashRiskFill.classList.add("is-high");
    else if (snapshot.risk >= 30) crashRiskFill.classList.add("is-mid");
    else crashRiskFill.classList.add("is-low");
  }
  const calmReasons = {
    "Log your first entries to generate risk analysis.": "Your check-in summary will appear after you log something.",
    "Sleep not logged yet": "No sleep check-in yet.",
    "Very low sleep": "Your sleep check-in suggests some extra rest may help.",
    "Sleep slightly below recovery zone": "Sleep was a little below the usual recovery range.",
    "Water not logged yet": "No hydration check-in yet.",
    "Hydration below target": "Hydration is a little below your target.",
    "Hydration low today": "A little extra hydration may feel helpful.",
    "Mood not logged yet": "No mood check-in yet.",
    "Anger spike detected": "You noted feeling angry.",
    "Low mood detected": "You noted feeling low.",
    "Stress spike detected": "You noted feeling stressed.",
    "Too many pending tasks": "You have several open tasks.",
    "Wellness score currently low": "Some recent check-ins may need a little care."
  };
  crashRiskReason.innerText = calmReasons[snapshot.reasons[0]] || "A gentle reflection based on your check-ins. Take things one step at a time.";
}

function renderProgressMilestones() {
  if (!progressMilestones) return;

  const currentScore = calculateWellnessScoreValue();
  const completedTasks = getTaskEntriesAvailableToday().filter((entry) => !!entry.completed).length;
  const moodStreak = calcStreak(moodDates);
  const waterStreak = calcStreak(waterDates);
  const gratitudeStreak = calcStreak(gratitudeEntries.map((entry) => entry.time));
  const challengeStreak = calcDailyChallengeStreak();

  const unlocked = [];
  if (moodStreak >= 3) unlocked.push(`✅ Mood Streak unlocked (${moodStreak} days).`);
  if (waterStreak >= 3) unlocked.push(`✅ Hydration Streak unlocked (${waterStreak} days).`);
  if (gratitudeStreak >= 3) unlocked.push(`✅ Gratitude Streak unlocked (${gratitudeStreak} days).`);
  if (challengeStreak >= 3) unlocked.push(`✅ Challenge Streak unlocked (${challengeStreak} days).`);
  if (completedTasks >= 25) unlocked.push(`✅ Productivity Milestone unlocked (${completedTasks} tasks completed).`);
  if (currentScore >= 80) unlocked.push(`✅ Wellness Milestone unlocked (score ${currentScore}/100).`);

  if (unlocked.length) {
    setListItems(progressMilestones, unlocked.slice(0, 5), "");
    return;
  }

  const upcoming = [
  `Mood notes: ${Math.max(0, 3 - moodStreak)} more day(s) can help you notice a rhythm, whenever you feel like checking in.`,
  `Hydration notes: ${Math.max(0, 3 - waterStreak)} more day(s) can help a pattern take shape, with no need to log every day.`,
  `Task notes: ${Math.max(0, 25 - completedTasks)} more completed task(s) until the next marker, whenever you get there.`,
    `Wellness reflection: ${Math.max(0, 80 - currentScore)} points to the next marker; there is no rush.`
  ];

  setListItems(progressMilestones, upcoming, "Milestones will appear over time, at your own pace.");
}

async function runCrashRescueFlow(options = {}) {
  const showAlert = options.showAlert !== false;
  const user = auth.currentUser;
  if (!user) {
    if (showAlert) await appAlert("Please sign in first.");
    return { ok: false, message: "Please sign in first." };
  }

  const snapshot = getCrashRiskSnapshot();
  const moodMeta = getMoodStateMeta(getTodayMood());
  const pendingTasks = getTodayTaskEntries().filter((entry) => !entry?.completed).length;
  const suggestions = getEvidenceBasedWellbeingSuggestions({
    moodLabel: moodMeta.label,
    moodLogged: moodMeta.logged,
    pendingTasks
  });
  const protocol = {
    title: "A flexible reset",
    focus: "Choose any one optional step, or skip the plan if none of these fits.",
    steps: suggestions.slice(0, 3).map((suggestion) => formatWellbeingSuggestion(suggestion))
  };
  const steps = protocol.steps;

  try {
    const rescueReason = moodMeta.logged
      ? `User-reported mood: ${moodMeta.label}`
      : pendingTasks >= 3
        ? "Several open tasks"
        : "User-selected reset";
    const rescueRef = await addDoc(collection(db, "users", user.uid, "rescueEvents"), {
      level: snapshot.level,
      reason: rescueReason,
      protocol: protocol.title,
      steps,
      completedSteps: [],
      completed: false,
      time: serverTimestamp()
    });
    activeCrashRescue = {
      id: rescueRef.id,
      time: getServerNowDate(),
      level: snapshot.level,
      protocol: protocol.title,
      steps: [...steps],
      completedSteps: [],
      completed: false
    };
    rescueEvents.push(activeCrashRescue);
    scheduleActiveCrashRescueExpiry();
    renderCrashRescuePlan();

    wellnessActionBoost = Math.min(20, (Number(wellnessActionBoost) || 0) + 2);
    updateWellnessScore();
    updateCrashPreventionUI();
    updateWeeklyReview();
    if (showAlert) {
      await appAlert(`${protocol.title} is ready. Pick any step that feels manageable and take it from there.`, { title: "Quick reset ready" });
    }
    return {
      ok: true,
      level: snapshot.level,
      reason: rescueReason,
      title: protocol.title,
      focus: protocol.focus,
      steps
    };
  } catch (err) {
    notifyFirestoreError(err);
    return { ok: false, message: "Could not start rescue right now." };
  }
}

function updateInsights() {
  ensureHabitQuestCurrent();
  const moodStreak = calcStreak(moodDates);
  const waterStreak = calcStreak(waterDates);
  const gratitudeStreak = calcStreak(gratitudeEntries.map((entry) => entry.time));
  const challengeStreak = calcDailyChallengeStreak();

  const availableTasks = getTaskEntriesAvailableToday();
  const totalTasks = availableTasks.length;
  const doneTasks = availableTasks.filter((entry) => !!entry.completed).length;
  const taskCompletion = totalTasks ? Math.round((doneTasks / totalTasks) * 100) : 0;
  const todayTasks = getTodayTaskEntries();
  const doneTodayTasks = todayTasks.filter((entry) => !!entry.completed).length;
  const todayTaskCompletion = todayTasks.length
    ? Math.round((doneTodayTasks / todayTasks.length) * 100)
    : 0;

  const avgSleep = sleepHistory.length
    ? sleepHistory.reduce((a, b) => a + b, 0) / sleepHistory.length
    : 0;
  const sleepPercent = Math.round(Math.min(100, (avgSleep / 8) * 100));

  const todayWaterTotal = getWaterTotalForDate(getTodayKey());
  const waterPercent = waterGoal > 0
    ? Math.min(100, Math.round((todayWaterTotal / waterGoal) * 100))
    : 0;

  const weekRange = getCurrentWeekRangeKeys();
  const taskSeries = getSeriesWithPersistedFallback("tasks", getInsightSeries("tasks"), weekRange);
  const sleepSeries = getSeriesWithPersistedFallback("sleep", getInsightSeries("sleep"), weekRange);
  const waterSeries = getSeriesWithPersistedFallback("water", getInsightSeries("water"), weekRange);
  const moodSeries = getSeriesWithPersistedFallback("mood", getInsightSeries("mood"), weekRange);
  const moodValuesForWeek = Array.isArray(moodSeries?.values)
    ? moodSeries.values.map((value) => Number(value) || 0).filter((value) => value > 0)
    : [];
  const weeklyMoodAvgScore = safeAvg(moodValuesForWeek);
  const hasWeeklyMoodLogs = moodValuesForWeek.length > 0;
  const moodWeeklyLabel = hasWeeklyMoodLogs
    ? getMoodLabelFromScore(weeklyMoodAvgScore)
    : "Not logged";
  const moodPercent = hasWeeklyMoodLogs
    ? Math.max(0, Math.min(100, Math.round((weeklyMoodAvgScore / 3) * 100)))
    : 0;

  const taskValues = Array.isArray(taskSeries?.values) ? taskSeries.values.map((value) => Number(value) || 0) : [];
  const taskLabels = Array.isArray(taskSeries?.labels) ? taskSeries.labels : [];
  let bestTaskIndex = -1;
  let bestTaskValue = -1;
  taskValues.forEach((value, index) => {
    if (value > bestTaskValue) {
      bestTaskValue = value;
      bestTaskIndex = index;
    }
  });
  const bestProductivityLabel = bestTaskValue > 0
    ? `Best productivity day: ${taskLabels[bestTaskIndex] || "-"} (${Math.round(bestTaskValue)}% completion)`
    : "Task check-in summary: waiting for entries";

  const sleepValues = Array.isArray(sleepSeries?.values)
    ? sleepSeries.values.map((value) => Number(value) || 0).filter((value) => value > 0)
    : [];
  const weeklySleepAvg = safeAvg(sleepValues);
  const weeklySleepLabel = `Average sleep this week: ${weeklySleepAvg.toFixed(1)} hrs`;

  const { currentStart, currentEnd, previousStart, previousEnd } = getWeekRanges();
  const currentWeekMetrics = computeWeekMetrics(currentStart, currentEnd);
  const previousWeekMetrics = computeWeekMetrics(previousStart, previousEnd);
  const moodChangePct = previousWeekMetrics.moodScore > 0
    ? ((currentWeekMetrics.moodScore - previousWeekMetrics.moodScore) / previousWeekMetrics.moodScore) * 100
    : (currentWeekMetrics.moodScore > 0 ? 100 : 0);
  const roundedMoodChange = Math.round(moodChangePct);
  const moodChangeLabel = previousWeekMetrics.moodScore > 0
    ? `Mood ${roundedMoodChange >= 0 ? "improving" : "down"}: ${roundedMoodChange >= 0 ? "+" : ""}${roundedMoodChange}% vs last week`
    : (hasWeeklyMoodLogs
      ? `Mood check-ins leaned ${moodWeeklyLabel.toLowerCase()} this week`
      : "Mood check-ins this week: no entries yet");

  const metricViews = [
    {
      title: "Task Rhythm",
      label: bestProductivityLabel,
      percent: taskCompletion,
      progressLabel: todayTasks.length
        ? `Today's tasks: ${doneTodayTasks}/${todayTasks.length} completed`
        : "No tasks added today",
      progressPercent: todayTaskCompletion,
      series: taskSeries
    },
    {
      title: "Sleep Trend",
      label: weeklySleepLabel,
      percent: sleepPercent,
      progressLabel: `This week's average: ${weeklySleepAvg.toFixed(1)}/8 hrs`,
      progressPercent: Math.min(100, Math.round((weeklySleepAvg / 8) * 100)),
      series: sleepSeries
    },
    {
      title: "Water Intake Trend",
      label: waterGoal > 0
        ? `Today’s hydration: ${todayWaterTotal}/${waterGoal} glasses (${waterPercent}% of goal)`
        : "Today’s hydration: no goal set yet",
      percent: waterPercent,
      progressLabel: waterGoal > 0
        ? `Today's water: ${todayWaterTotal}/${waterGoal} glasses`
        : "Set a water goal to track today's progress",
      progressPercent: waterPercent,
      series: waterSeries
    },
    {
      title: "Mood Trend",
      label: moodChangeLabel,
      percent: moodPercent,
      progressLabel: hasWeeklyMoodLogs
        ? `This week's mood average: ${weeklyMoodAvgScore.toFixed(1)}/3`
        : "No mood check-ins this week",
      progressPercent: moodPercent,
      series: moodSeries
    }
  ];

  if (insightMetricIndex < 0 || insightMetricIndex >= metricViews.length) insightMetricIndex = 0;
  renderInsightMetricView(metricViews[insightMetricIndex]);

  updateWellnessScore();
  renderFriendMetricCardInsights();
  if (moodFriendInsight && !String(moodFriendInsight.innerText || "").trim()) {
    moodFriendInsight.innerText = "Optional shared mood reflections can appear here if you choose to connect with a friend.";
  }
  updateCrashPreventionUI();
  updateBurnoutRadarUI();
  updateWeeklyReview();
  renderProgressMilestones();

  const weekStartKey = weekRange.weekStartKey;
  const weekEndKey = weekRange.weekEndKey;
  const currentScore = calculateWellnessScoreValue();
  const patternMemory = buildBehaviorPatternMemoryFromLocal(35);
  const socialProfile = buildUserSocialProfileSnapshot(auth.currentUser);
  queueInsightsPersist({
    moodStreak,
    waterStreak,
    gratitudeStreak,
    challengeStreak,
    taskCompletion,
    avgSleep: Number(avgSleep.toFixed(1)),
    waterGoalProgress: waterPercent,
    wellnessScore: currentScore,
    wellnessStatus: wellnessStatusEl.innerText || "A gentle place to begin",
    dailyChallengeCompleted,
    dailyChallenge: currentChallengeText || "",
    patternMemory,
    socialProfile,
    barGraphs: {
      weekStartKey,
      weekEndKey,
      labels: Array.isArray(taskSeries?.labels) ? taskSeries.labels : [],
      tasks: {
        values: Array.isArray(taskSeries?.values) ? taskSeries.values : [],
        maxValue: Number(taskSeries?.maxValue) || 100
      },
      sleep: {
        values: Array.isArray(sleepSeries?.values) ? sleepSeries.values : [],
        maxValue: Number(sleepSeries?.maxValue) || 12
      },
      water: {
        values: Array.isArray(waterSeries?.values) ? waterSeries.values : [],
        maxValue: Number(waterSeries?.maxValue) || 8
      },
      mood: {
        values: Array.isArray(moodSeries?.values) ? moodSeries.values : [],
        maxValue: Number(moodSeries?.maxValue) || 3
      }
    }
  });

  renderStartupBehaviorMemory();
  updateClearDataButtonState();
}

function normalizeDailyRoutineState(input) {
  const source = input && typeof input === "object" ? input : {};
  const entries = (Array.isArray(source.entries) ? source.entries : [])
    .map((entry, index) => {
      const label = String(entry?.label || "").trim().slice(0, 64);
      const action = stripLegacyGuidanceAttribution(entry?.action).slice(0, 240);
      const startHour = Number(entry?.startHour);
      const endHour = Number(entry?.endHour);
      if (!label || !Number.isFinite(startHour) || startHour < 0 || startHour >= 24
        || !Number.isFinite(endHour) || endHour <= startHour || endHour > startHour + 24) return null;
      return {
        id: String(entry?.id || `daily-routine-${index}-${Math.round(startHour * 60)}`),
        label,
        action,
        startHour,
        endHour
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.startHour - right.startHour);
  return {
    entries,
    source: String(source.source || ""),
    poolId: String(source.poolId || ""),
    preferences: source.preferences && typeof source.preferences === "object" && !Array.isArray(source.preferences)
      ? source.preferences
      : {}
  };
}

function buildCurrentRoutineSuggestion(now = new Date()) {
  const entries = Array.isArray(dailyRoutineState?.entries) ? dailyRoutineState.entries : [];
  const currentMinute = now.getHours() * 60 + now.getMinutes();
  const localTime = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const moodMeta = getMoodStateMeta(getTodayMood());
  const pendingTasks = getTodayTaskEntries().filter((entry) => !entry?.completed).length;
  const optionalWellbeingSuggestion = getEvidenceBasedWellbeingSuggestions({
    moodLabel: moodMeta.label,
    moodLogged: moodMeta.logged,
    pendingTasks
  })[0];
  const activeEntry = entries.find((entry) => {
    const startMinute = Math.round(Number(entry.startHour) * 60);
    const endMinute = Math.round(Number(entry.endHour) * 60);
    return (currentMinute >= startMinute && currentMinute < Math.min(endMinute, 1440))
      || (endMinute > 1440 && currentMinute < endMinute - 1440);
  });

  if (activeEntry) {
    const action = String(activeEntry.action || "").trim();
    const endTime = formatRoutineHour(activeEntry.endHour, "24");
    const activity = action ? ` It suggests: ${action}` : "";
    return `It’s ${localTime} where you are, and your routine has ${activeEntry.label} planned now${endTime ? ` until ${endTime}` : ""}.${activity} If that still fits, you could follow it; it’s also okay to adjust or take a break.`;
  }

  const nextEntry = entries
    .map((entry) => ({
      entry,
      startMinute: Math.round(Number(entry.startHour) * 60)
    }))
    .filter((item) => item.startMinute > currentMinute)
    .sort((left, right) => left.startMinute - right.startMinute)[0];

  if (nextEntry) {
    const startTime = formatRoutineHour(nextEntry.entry.startHour, "24");
    return `It’s ${localTime} where you are. Your routine leaves this time open; the next planned activity is ${nextEntry.entry.label} today at ${startTime}. If you want a wellbeing step for the gap: ${formatWellbeingSuggestion(optionalWellbeingSuggestion, { includePrompt: true })} You can also leave the gap open—there’s no need to fill every minute.`;
  }

  if (entries.length) {
    return `It’s ${localTime} where you are. Nothing else is scheduled in your routine today. If you want a wellbeing step: ${formatWellbeingSuggestion(optionalWellbeingSuggestion, { includePrompt: true })} It’s completely fine to rest or leave the rest of the day unplanned.`;
  }

  return `It’s ${localTime} where you are, and I don’t see a saved routine with something scheduled now. If a concrete wellbeing step would help: ${formatWellbeingSuggestion(optionalWellbeingSuggestion, { includePrompt: true })} You can also decide later—there’s no need to make a plan unless you want one.`;
}

async function loadDailyRoutine(userId) {
  dailyRoutineState = getDefaultDailyRoutineState();
  if (!userId) {
    renderDailyRoutine();
    return;
  }

  try {
    const snapshot = await fsGetDoc(doc(db, "users", userId, "settings", "dailyRoutine"), "dailyRoutine");
    if (snapshot.exists) dailyRoutineState = normalizeDailyRoutineState(snapshot.data || {});
  } catch (err) {
    notifyFirestoreError(err);
  }
  renderDailyRoutine();
}

async function saveDailyRoutine(userId, nextState) {
  const normalized = normalizeDailyRoutineState(nextState);
  await fsSetDoc(doc(db, "users", userId, "settings", "dailyRoutine"), {
    ...normalized,
    updatedAt: serverTimestamp()
  }, "dailyRoutine", { merge: true });
  dailyRoutineState = normalized;
  renderDailyRoutine();
}

function renderDailyRoutine() {
  if (!dailyRoutineList) return;
  const entries = dailyRoutineState.entries;
  syncDailyRoutineStartTimeControls();
  if (!entries.length) {
    dailyRoutineList.innerHTML = "<li>Shape a routine whenever you are ready; it can be simple and flexible.</li>";
  } else {
    const orderedEntries = [...entries].sort((left, right) => left.startHour - right.startHour);
    dailyRoutineList.innerHTML = orderedEntries.map((entry) => `
      <li class="daily-routine-item">
        <strong>${formatRoutineHour(entry.startHour, "24")}–${formatRoutineHour(entry.endHour, "24")} · ${escapeHtml(entry.label)}</strong>
        <span>${escapeHtml(entry.action)}</span>
      </li>
    `).join("");
  }

  if (dailyRoutineMeta) {
    if (!entries.length) {
      dailyRoutineMeta.innerText = "Your routine is saved to your account and stays here after refresh.";
    } else if (dailyRoutineState.source === "personalized") {
      dailyRoutineMeta.innerText = "Personalized using your routine preferences, task history, mood check-ins, and sleep patterns.";
    } else if (dailyRoutineState.source === "starter") {
      dailyRoutineMeta.innerText = "A starter routine is ready while your check-in history is still growing. Shape or regenerate it whenever you like.";
    } else {
      dailyRoutineMeta.innerText = "Your routine is saved to your account and stays here after refresh.";
    }
  }
  const configuredStart = Number(dailyRoutineState.preferences?.startHour);
  const routineStart = Number.isFinite(configuredStart) && configuredStart >= 0 && configuredStart < 24
    ? configuredStart
    : entries[0]?.startHour ?? 7;
  if (dailyRoutineStartTimeBtn) {
    dailyRoutineStartTimeBtn.innerText = `Start Time · ${formatRoutineTimeValue(routineStart)}`;
  }
  if (dailyRoutineReplaceBtn) dailyRoutineReplaceBtn.disabled = !entries.length;
  if (dailyRoutineClearBtn) dailyRoutineClearBtn.disabled = !entries.length;
  if (dailyRoutineDeleteBtn) dailyRoutineDeleteBtn.disabled = !entries.length;
}

function syncDailyRoutineStartTimeControls() {
  if (!dailyRoutineStartTimeSelect) return;
  const entries = dailyRoutineState.entries;
  const configuredStart = Number(dailyRoutineState.preferences?.startHour);
  const currentStart = Number.isFinite(configuredStart) && configuredStart >= 0 && configuredStart < 24
    ? configuredStart
    : entries[0]?.startHour ?? 7;
  const selectedTime = formatRoutineTimeValue(currentStart);
  populateDailyRoutineTimeOptions("", dailyRoutineStartTimeSelect, false, () => false, "Custom time…");
  if (!dailyRoutineStartTimeSelect.querySelector(`option[value="${selectedTime}"]`)) {
    dailyRoutineStartTimeSelect.insertBefore(
      new Option(selectedTime, selectedTime),
      dailyRoutineStartTimeSelect.options[dailyRoutineStartTimeSelect.options.length - 1]
    );
  }
  dailyRoutineStartTimeSelect.value = selectedTime;
  Array.from(dailyRoutineStartTimeSelect.options).forEach((option) => {
    if (option.value !== "__custom__") option.textContent = option.value;
  });
}

async function handleDailyRoutineStartTimeChange() {
  if (!dailyRoutineStartTimeSelect) return;
  if (dailyRoutineStartTimeSelect.value === "__custom__") {
    closeDailyRoutineStartTimeModal();
    const customTime = await appPrompt(
      "Enter the routine start time in 24-hour HH:MM format.",
      "",
      { title: "Custom routine start time", confirmText: "Save", inputFormat: "bedtime" }
    );
    if (customTime === null) {
      renderDailyRoutine();
      return;
    }
    await saveDailyRoutineStartTime(customTime);
    return;
  }
  if (await saveDailyRoutineStartTime(dailyRoutineStartTimeSelect.value)) closeDailyRoutineStartTimeModal();
}

function openDailyRoutineStartTimeModal() {
  if (!dailyRoutineStartTimeModal) return;
  syncDailyRoutineStartTimeControls();
  dailyRoutineStartTimeModal.style.display = "flex";
  dailyRoutineStartTimeModal.setAttribute("aria-hidden", "false");
  dailyRoutineStartTimeSelect?.focus();
}

function closeDailyRoutineStartTimeModal() {
  if (!dailyRoutineStartTimeModal) return;
  dailyRoutineStartTimeModal.style.display = "none";
  dailyRoutineStartTimeModal.setAttribute("aria-hidden", "true");
  renderDailyRoutine();
}

function openDailyRoutineDeleteModal() {
  if (!dailyRoutineDeleteModal || !dailyRoutineDeleteSelect) return;
  dailyRoutineDeleteSelect.replaceChildren(new Option("Choose an activity", ""));
  dailyRoutineState.entries.forEach((entry) => {
    const duration = `${formatRoutineHour(entry.startHour, "24")}–${formatRoutineHour(entry.endHour, "24")}`;
    dailyRoutineDeleteSelect.add(new Option(`${duration} · ${entry.label}`, entry.id));
  });
  if (dailyRoutineDeleteError) dailyRoutineDeleteError.innerText = "";
  dailyRoutineDeleteModal.style.display = "flex";
  dailyRoutineDeleteModal.setAttribute("aria-hidden", "false");
  dailyRoutineDeleteSelect.focus();
}

function closeDailyRoutineDeleteModal() {
  if (!dailyRoutineDeleteModal) return;
  dailyRoutineDeleteModal.style.display = "none";
  dailyRoutineDeleteModal.setAttribute("aria-hidden", "true");
  if (dailyRoutineDeleteError) dailyRoutineDeleteError.innerText = "";
  if (dailyRoutineDeleteSelect) dailyRoutineDeleteSelect.value = "";
}

async function deleteDailyRoutineActivity() {
  const user = auth.currentUser;
  const entryId = String(dailyRoutineDeleteSelect?.value || "");
  if (!user) {
    showToast("Please sign in first.");
    return;
  }
  if (!entryId) {
    if (dailyRoutineDeleteError) dailyRoutineDeleteError.innerText = "Choose an activity to delete.";
    return;
  }
  const nextEntries = dailyRoutineState.entries.filter((entry) => entry.id !== entryId);
  if (nextEntries.length === dailyRoutineState.entries.length) {
    if (dailyRoutineDeleteError) dailyRoutineDeleteError.innerText = "That activity is no longer in your routine. Reopen this menu and choose another.";
    return;
  }
  try {
    await saveDailyRoutine(user.uid, {
      ...dailyRoutineState,
      entries: nextEntries,
      source: "custom"
    });
    closeDailyRoutineDeleteModal();
    showToast("Activity deleted. Its time is now unallocated.");
  } catch (err) {
    structuredLog("error", "dailyRoutine.deleteActivity", err?.message || String(err), { userId: user.uid });
    if (dailyRoutineDeleteError) dailyRoutineDeleteError.innerText = "The activity could not be deleted. Please try again.";
  }
}

async function saveDailyRoutineStartTime(timeText) {
  const strictTimeText = String(timeText ?? "").trim();
  if (!/^\d{2}:\d{2}$/.test(strictTimeText)) {
    await appAlert(
      "Enter the time in 24-hour HH:MM format, from 00:00 to 23:59. Do not use AM or PM.",
      { title: "Invalid start time" }
    );
    renderDailyRoutine();
    return false;
  }
  const parsed = parseBedtimeInput(strictTimeText);
  if (!parsed.ok) {
    await appAlert(parsed.message, { title: "Invalid start time" });
    renderDailyRoutine();
    return false;
  }
  const startHour = parsed.hour + parsed.minute / 60;
  const user = auth.currentUser;
  if (!user) {
    renderDailyRoutine();
    showToast("Please sign in first.");
    return false;
  }
  try {
    const entries = dailyRoutineState.entries;
    let nextEntries = entries;
    if (entries.length) {
      const configuredStart = Number(dailyRoutineState.preferences?.startHour);
      const previousStart = Number.isFinite(configuredStart) && configuredStart >= 0 && configuredStart < 24
        ? configuredStart
        : entries[0].startHour;
      const shift = startHour - previousStart;
      nextEntries = entries.map((entry) => {
        const duration = entry.endHour - entry.startHour;
        const shiftedStart = ((entry.startHour + shift) % 24 + 24) % 24;
        return { ...entry, startHour: shiftedStart, endHour: shiftedStart + duration };
      });
    }
    await saveDailyRoutine(user.uid, {
      ...dailyRoutineState,
      entries: nextEntries,
      preferences: {
        ...dailyRoutineState.preferences,
        startHour,
        startCustomized: true,
        timeFormat: "24"
      }
    });
    showToast("Routine start time saved.");
    return true;
  } catch (err) {
    notifyFirestoreError(err);
    renderDailyRoutine();
    showToast("Could not save the routine start time. Please try again.");
    return false;
  }
}

function hasRoutineHistoryData() {
  return getTaskEntriesAvailableToday().length > 0
    || moodDates.length > 0
    || sleepDates.length > 0;
}

function getDailyRoutinePlanningWindow(preferences = {}, now = new Date()) {
  const currentHour = now.getHours() + now.getMinutes() / 60;
  const configuredStart = Number(preferences.startHour);
  const preferredStart = preferences.startCustomized
    && Number.isFinite(configuredStart)
    && configuredStart >= 4
    && configuredStart < 12
    ? configuredStart
    : 7.5;
  const startHour = preferredStart;
  const schedulingStartHour = Math.max(currentHour, startHour);
  let bedtimeSnapshot = "";
  let bedtimeHour = null;

  if (bedtimeSettings.enabled && bedtimeSettings.timeText) {
    const bedtime = parseBedtimeInput(bedtimeSettings.timeText);
    if (bedtime.ok) {
      bedtimeSnapshot = bedtime.formattedTime;
      const parsedHour = bedtime.hour + bedtime.minute / 60;
      if (parsedHour > startHour) bedtimeHour = parsedHour;
    }
  }

  const configuredEnd = Number(preferences.endHour);
  const preferredEnd = preferences.endCustomized
    && Number.isFinite(configuredEnd)
    && configuredEnd > 0
    && configuredEnd <= 24
    ? configuredEnd
    : 22;
  const endHour = Math.max(startHour, bedtimeHour ?? preferredEnd);
  const remainingHours = Math.max(0, endHour - startHour);
  const availableHoursToday = Math.max(0, endHour - schedulingStartHour);
  const headroomHours = Math.min(1.5, remainingHours * 0.2);
  const taskHeadroomHours = Math.min(1.5, availableHoursToday * 0.2);

  return {
    currentHour,
    startHour,
    schedulingStartHour,
    endHour,
    bedtimeHour,
    bedtimeSnapshot,
    remainingHours,
    availableHoursToday,
    headroomHours,
    taskHeadroomHours,
    scheduleCutoff: endHour - headroomHours
  };
}

function buildDataPersonalizedRoutine() {
  const snapshot = getWellnessSnapshot();
  const trends = buildTrendSignals();
  const sleepNeedsProtection = trends.sleepDelta < -0.35;
  const moodNeedsReset = trends.moodDelta < -0.25
    || /\b(low|stressed|angry|sad|anxious|overwhelmed)\b/i.test(String(snapshot.moodToday || ""));
  const preferences = dailyRoutineState.preferences || {};
  const planning = getDailyRoutinePlanningWindow(preferences);
  const startHour = planning.startHour;
  const entries = [];
  const append = (start, duration, label, action) => {
    entries.push({
      id: `daily-routine-${Date.now()}-${entries.length}`,
      label,
      action,
      startHour: start,
      endHour: start + duration
    });
    return start + duration;
  };
  let cursor = startHour;
  const appendIfFits = (duration, label, action, earliestHour = cursor) => {
    const start = Math.max(cursor, startHour, earliestHour);
    if (start + duration > planning.scheduleCutoff) return false;
    cursor = append(start, duration, label, action);
    return true;
  };

  const pendingTasks = getTodayTaskEntries()
    .filter((entry) => !entry?.completed && String(entry?.text || "").trim())
    .sort((left, right) => getTaskSortTimestamp(left) - getTaskSortTimestamp(right));
  const taskSuggestion = getEvidenceBasedWellbeingSuggestions({ topic: "tasks" })[0];
  const movementSuggestion = getEvidenceBasedWellbeingSuggestions({ topic: "movement" })[0];
  const sleepSuggestion = getEvidenceBasedWellbeingSuggestions({ topic: "sleep" })[0];
  const moodMeta = getMoodStateMeta(snapshot.moodToday);
  const moodSupportSuggestion = getEvidenceBasedWellbeingSuggestions({
    moodLabel: moodMeta.label,
    moodLogged: moodMeta.logged,
    pendingTasks: pendingTasks.length
  })[0];
  const estimatedTaskHours = 1;
  const taskBlockCount = Math.min(
    pendingTasks.length,
    4,
    Math.floor(Math.max(0, planning.availableHoursToday - planning.taskHeadroomHours) / estimatedTaskHours)
  );
  if (planning.remainingHours >= 1) {
    appendIfFits(0.25, "Ease into the morning", "Take a moment to notice what would help, then choose a comfortable pace.");
  }

  if (planning.currentHour >= 11 && planning.currentHour < 14
    && (!taskBlockCount || planning.remainingHours >= 3)) {
    appendIfFits(0.5, "Meal or rest break", "Take a meal or rest break if it fits your day; this time can stay flexible.");
  }

  let scheduledTaskCount = 0;
  for (let index = 0; index < taskBlockCount; index += 1) {
    const taskName = String(pendingTasks[index].text).trim().replace(/\s+/g, " ");
    if (!appendIfFits(
      0.75,
      `Task focus: ${taskName.slice(0, 72)}`,
      `Work on the first step of "${taskName.slice(0, 140)}", then decide whether to continue or pause.`,
      planning.schedulingStartHour
    )) break;
    scheduledTaskCount += 1;
    if (index < taskBlockCount - 1) {
      appendIfFits(0.25, "Pause", "Rest your eyes or choose a comfortable change of pace before deciding what comes next.");
    }
  }

  if (!pendingTasks.length) {
    appendIfFits(0.5, "Optional focus time", `If a task would help, ${formatWellbeingSuggestion(taskSuggestion)} This block can also stay open.`);
  } else if (scheduledTaskCount > 0 && pendingTasks.length > scheduledTaskCount) {
    appendIfFits(
      0.25,
      "Leave room for the rest",
      `There are ${pendingTasks.length - scheduledTaskCount} other pending task${pendingTasks.length - scheduledTaskCount === 1 ? "" : "s"}. Choose one only if it fits, or leave them for later.`
    );
  }

  if (moodNeedsReset) {
    appendIfFits(0.25, "Supportive pause", formatWellbeingSuggestion(moodSupportSuggestion));
  }

  const completedActivityTask = taskEntries
    .filter((entry) => entry?.completed
      && (dateToKey(entry?.completedAt) || dateToKey(entry?.time)) === getTodayKey()
      && String(entry?.text || "").trim())
    .map((entry) => String(entry.text).trim())
    .find((text) => /\b(walk|run|workout|exercise|yoga|stretch|cycle|swim|dance|meditat)\b/i.test(text));
  const existingActivity = (Array.isArray(preferences.activities) ? preferences.activities : [])
    .map((activity) => String(activity || "").trim())
    .find(Boolean);
  const activityName = existingActivity || (completedActivityTask
    ? completedActivityTask.slice(0, 60)
    : (trends.taskDelta < 0 || sleepNeedsProtection ? "Easy walk and stretch" : "Movement break"));
  const activityAction = completedActivityTask
    ? `Repeat an activity you have completed before if you want to: ${completedActivityTask.slice(0, 100)}. Keep it comfortable.`
    : formatWellbeingSuggestion(movementSuggestion);
  appendIfFits(0.5, activityName, activityAction, cursor + 0.25);
  appendIfFits(
    0.5,
    "Personal time",
    formatWellbeingSuggestion(getEvidenceBasedWellbeingSuggestions({ topic: "enjoyment" })[0]),
    cursor + 0.25
  );
  appendIfFits(
    0.75,
    "Evening pause",
    "Make room for a meal, connection, or quiet time in whatever way fits your evening.",
    Math.max(cursor + 0.25, 18)
  );
  appendIfFits(0.25, "Close out", "If it would help, note one thing for tomorrow and let the rest wait.", cursor + 0.25);

  if (planning.bedtimeHour !== null) {
    append(
      planning.bedtimeHour,
      0.75,
      "Wind down for bed",
      sleepNeedsProtection
        ? `${formatWellbeingSuggestion(sleepSuggestion)} If sleep trouble persists, consider getting professional advice.`
        : `${formatWellbeingSuggestion(sleepSuggestion)} This block is optional.`
    );
  } else {
    const defaultWindDownStart = planning.remainingHours < 1
      ? planning.startHour
      : Math.max(cursor + 0.25, Math.min(21, planning.endHour - 0.75));
    const defaultWindDownDuration = Math.min(0.75, Math.max(0, planning.endHour - defaultWindDownStart));
    if (defaultWindDownDuration > 0) {
      append(
        defaultWindDownStart,
        defaultWindDownDuration,
        "Wind down for bed",
        sleepNeedsProtection
          ? `${formatWellbeingSuggestion(sleepSuggestion)} If sleep trouble persists, consider getting professional advice.`
          : `${formatWellbeingSuggestion(sleepSuggestion)} This block is optional.`
      );
    }
  }

  return {
    entries,
    source: "personalized",
    poolId: "",
    preferences: {
      ...preferences,
      startHour,
      endHour: planning.endHour,
      bedtimeReminderSnapshot: planning.bedtimeSnapshot,
      timeFormat: "24"
    }
  };
}

function buildStarterDailyRoutine() {
  const choices = DAILY_ROUTINE_STARTER_POOL.filter((routine) => routine.id !== dailyRoutineState.poolId);
  const pool = choices.length ? choices : DAILY_ROUTINE_STARTER_POOL;
  const selected = pool[Math.floor(Math.random() * pool.length)];
  const preferences = dailyRoutineState.preferences || {};
  const planning = getDailyRoutinePlanningWindow(preferences);
  const startHour = planning.startHour;
  const shift = preferences.startCustomized
    ? startHour - selected.entries[0].startHour
    : 0;
  const moodMeta = getMoodStateMeta(getTodayMood());
  const pendingTasks = getTodayTaskEntries().filter((entry) => !entry?.completed).length;
  const routineSuggestions = {
    tasks: getEvidenceBasedWellbeingSuggestions({ topic: "tasks" })[0],
    movement: getEvidenceBasedWellbeingSuggestions({ topic: "movement" })[0],
    sleep: getEvidenceBasedWellbeingSuggestions({ topic: "sleep" })[0],
    general: getEvidenceBasedWellbeingSuggestions({
      moodLabel: moodMeta.label,
      moodLogged: moodMeta.logged,
      pendingTasks
    })[0]
  };
  let entries = selected.entries.map((entry, index) => {
      const shiftedStart = ((entry.startHour + shift) % 24 + 24) % 24;
      const duration = entry.endHour - entry.startHour;
      const description = `${entry.label} ${entry.action}`.toLowerCase();
      const suggestion = /\b(?:focus|task|study|work|priority)\b/.test(description)
        ? routineSuggestions.tasks
        : /\b(?:movement|walk|stretch|workout|yoga)\b/.test(description)
          ? routineSuggestions.movement
          : /\b(?:wind down|sleep|bed)\b/.test(description)
            ? routineSuggestions.sleep
            : /\b(?:pause|reset|recharge)\b/.test(description)
              ? routineSuggestions.general
              : null;
      return {
        ...entry,
        id: `starter-${selected.id}-${index}`,
        startHour: shiftedStart,
        endHour: shiftedStart + duration,
        action: suggestion ? formatWellbeingSuggestion(suggestion) : entry.action
      };
    })
    .filter((entry) => entry.startHour >= startHour
      && entry.startHour < 24
      && entry.endHour <= planning.endHour);

  if (planning.bedtimeHour !== null) {
    entries = entries.filter((entry) => !/\b(?:wind down|evening reset)\b/i.test(entry.label));
    entries = entries.filter((entry) => entry.endHour <= planning.bedtimeHour);
    entries.push({
      id: `starter-${selected.id}-bedtime`,
      label: "Wind down for bed",
      action: formatWellbeingSuggestion(routineSuggestions.sleep),
      startHour: planning.bedtimeHour,
      endHour: planning.bedtimeHour + 0.75
    });
  } else if (!entries.some((entry) => /\b(?:wind down|bed)\b/i.test(entry.label))) {
    const windDownStart = Math.max(startHour, Math.min(21, planning.endHour - 0.75));
    const duration = Math.min(0.75, Math.max(0, planning.endHour - windDownStart));
    if (duration > 0) {
      entries.push({
        id: `starter-${selected.id}-wind-down`,
        label: "Wind down for bed",
        action: formatWellbeingSuggestion(routineSuggestions.sleep),
        startHour: windDownStart,
        endHour: windDownStart + duration
      });
    }
  }
  entries.sort((left, right) => left.startHour - right.startHour);

  return {
    entries,
    source: "starter",
    poolId: selected.id,
    preferences: {
      ...preferences,
      startHour: entries[0]?.startHour ?? startHour,
      endHour: planning.endHour,
      bedtimeReminderSnapshot: planning.bedtimeSnapshot,
      timeFormat: "24"
    }
  };
}

async function generateDailyRoutine() {
  const user = auth.currentUser;
  if (!user) {
    showToast("Please sign in first.");
    return false;
  }

  try {
    const previousState = normalizeDailyRoutineState({
      ...dailyRoutineState,
      preferences: { ...(dailyRoutineState.preferences || {}) }
    });
    const nextState = hasRoutineHistoryData()
      ? buildDataPersonalizedRoutine()
      : buildStarterDailyRoutine();
    await saveDailyRoutine(user.uid, nextState);
    const generatedStateSnapshot = dailyRoutineState;
    const message = nextState.source === "personalized"
      ? "A routine based on your wellness data is ready."
      : "A starter routine is ready. Generate again for another option.";
    showToast(message, {
      duration: 8000,
      actionLabel: "Undo",
      onAction: async () => {
        if (auth.currentUser?.uid !== user.uid || dailyRoutineState !== generatedStateSnapshot) {
          showToast("Your routine has changed, so the generated routine was not undone.");
          return;
        }
        try {
          await saveDailyRoutine(user.uid, previousState);
          showToast("Generated routine undone.");
        } catch (err) {
          structuredLog("error", "dailyRoutine.generate.undo", err?.message || String(err), { userId: user.uid });
          showToast("The previous routine could not be restored. Please try again.");
        }
      }
    });
    return true;
  } catch (err) {
    structuredLog("error", "dailyRoutine.generate", err?.message || String(err), { userId: user.uid });
    showToast("Your routine could not be saved. Please try again.");
    return false;
  }
}

function setRoutineEditorError(message = "") {
  if (!dailyRoutineEditorError) return;
  dailyRoutineEditorError.innerText = String(message || "");
  dailyRoutineEditorError.style.display = message ? "block" : "none";
}

function setRoutineCustomError(message = "") {
  if (!dailyRoutineCustomError) return;
  dailyRoutineCustomError.innerText = String(message || "");
  dailyRoutineCustomError.style.display = message ? "block" : "none";
}

function renderRoutineEditorStep() {
  const isActivityStep = routineEditorMode === "add"
    ? routineEditorStep === 0
    : routineEditorStep < 2;
  const stepCount = routineEditorMode === "replace" ? 3 : 2;
  const activityHeading = dailyRoutineActivityStep?.querySelector("h3");
  if (activityHeading) {
    activityHeading.innerText = routineEditorMode === "add"
      ? "Choose an activity"
      : routineEditorStep === 0 ? "Choose an activity to replace" : "Choose a replacement activity";
  }
  if (dailyRoutineActivityStep) dailyRoutineActivityStep.hidden = !isActivityStep;
  if (dailyRoutineTimeStep) dailyRoutineTimeStep.hidden = isActivityStep;
  if (dailyRoutineTimeHint) {
    dailyRoutineTimeHint.innerText = "Choose an available one-hour slot or enter a range like 7:30-8:30 or 730-830. Occupied times are unavailable.";
  }
  if (dailyRoutineStepCounter) dailyRoutineStepCounter.innerText = `Step ${routineEditorStep + 1}/${stepCount}`;
  if (dailyRoutineEditorPreviousBtn) {
    dailyRoutineEditorPreviousBtn.disabled = routineEditorStep === 0;
  }
  if (dailyRoutineEditorNextBtn) {
    dailyRoutineEditorNextBtn.innerText = routineEditorMode === "replace" && routineEditorStep === 1
      ? "Next"
      : routineEditorStep === stepCount - 1 ? "Finish" : "Next";
  }

  if (dailyRoutineEditorDots) {
    dailyRoutineEditorDots.innerHTML = Array.from({ length: stepCount }, (_, step) =>
      `<span class="welcome-guide-dot${step === routineEditorStep ? " active" : ""}"></span>`
    ).join("");
  }
}

function goToPreviousDailyRoutineEditorStep() {
  if (routineEditorStep <= 0) return;

  if (routineEditorMode === "replace" && routineEditorStep === 1) {
    dailyRoutineActivitySelect?.replaceChildren(new Option("Choose an activity", ""));
    dailyRoutineState.entries.forEach((entry) => {
      const time = `${formatRoutineHour(entry.startHour, "24")}–${formatRoutineHour(entry.endHour, "24")}`;
      dailyRoutineActivitySelect?.add(new Option(`${time} · ${entry.label}`, entry.id));
    });
    if (dailyRoutineActivityHint) {
      dailyRoutineActivityHint.innerText = "Choose the activity in your current routine that you want to replace.";
    }
    routinePendingActivity = null;
    routineEditorStep = 0;
    setRoutineEditorError("");
    renderRoutineEditorStep();
    dailyRoutineActivitySelect?.focus();
    return;
  }

  routineEditorStep -= 1;
  setRoutineEditorError("");
  renderRoutineEditorStep();
  (routineEditorStep === 0 ? dailyRoutineActivitySelect : dailyRoutineTimeSelect)?.focus();
}

function openDailyRoutineEditor(mode = "add") {
  if (!dailyRoutineEditorModal || !dailyRoutineActivitySelect) return;
  routineEditorMode = mode === "replace" ? "replace" : "add";
  if (routineEditorMode === "replace" && !dailyRoutineState.entries.length) {
    showToast("Generate a routine before replacing an activity.");
    return;
  }
  routineEditorStep = 0;
  routinePendingActivity = null;
  routinePendingExistingActivity = null;
  setRoutineEditorError("");
  if (dailyRoutineEditorTitle) {
    dailyRoutineEditorTitle.innerText = routineEditorMode === "replace" ? "Replace routine activity" : "Add to your routine";
  }
  if (dailyRoutineActivityHint) {
    dailyRoutineActivityHint.innerText = routineEditorMode === "replace"
      ? "Choose the activity in your current routine that you want to replace."
      : "Choose a basic activity, or create a custom one.";
  }

  dailyRoutineActivitySelect.replaceChildren(new Option("Choose an activity", ""));
  if (routineEditorMode === "replace") {
    dailyRoutineState.entries.forEach((entry) => {
      const time = `${formatRoutineHour(entry.startHour, "24")}–${formatRoutineHour(entry.endHour, "24")}`;
      dailyRoutineActivitySelect.add(new Option(`${time} · ${entry.label}`, entry.id));
    });
  }
  if (routineEditorMode === "add") {
    DAILY_ROUTINE_ACTIVITIES.forEach((activity) => dailyRoutineActivitySelect.add(new Option(activity, activity)));
    dailyRoutineActivitySelect.add(new Option("Custom activity…", "__custom__"));
  }

  populateDailyRoutineTimeOptions();
  if (dailyRoutineTimeInput) {
    dailyRoutineTimeInput.value = "";
    dailyRoutineTimeInput.hidden = true;
  }
  renderRoutineEditorStep();
  dailyRoutineEditorModal.style.display = "flex";
}

function formatRoutineTimeValue(hourValue) {
  const totalMinutes = Math.round((Number(hourValue) || 0) * 60);
  const hour = Math.floor(totalMinutes / 60);
  const minute = totalMinutes % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function normalizeRoutineTimeRangeText(value) {
  const raw = String(value || "").replace(/[^\d:-]/g, "").slice(0, 11);
  if (!raw.includes("-")) return normalizeBedtimeTimeText(raw);
  const [startText, endText, ...extra] = raw.split("-");
  if (extra.length) return raw;
  return `${normalizeBedtimeTimeText(startText)}-${normalizeBedtimeTimeText(endText)}`;
}

function parseRoutineTimeRange(value) {
  const range = normalizeRoutineTimeRangeText(String(value || "").trim());
  const match = range.match(/^(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/);
  if (!match) {
    return { ok: false, message: "Enter a range such as 7:30-8:30 or 730-830." };
  }
  const start = parseBedtimeInput(match[1]);
  const end = parseBedtimeInput(match[2]);
  if (!start.ok) return start;
  if (!end.ok) return end;
  const startMinutes = start.hour * 60 + start.minute;
  let endMinutes = end.hour * 60 + end.minute;
  if (endMinutes <= startMinutes) endMinutes += 24 * 60;
  const durationMinutes = endMinutes - startMinutes;
  if (durationMinutes <= 0 || durationMinutes >= 24 * 60) {
    return { ok: false, message: "The end time must be later than the start time and within 24 hours." };
  }
  return {
    ok: true,
    startHour: startMinutes / 60,
    duration: durationMinutes / 60
  };
}

function populateDailyRoutineTimeOptions(
  selectedTime = "",
  selectElement = dailyRoutineTimeSelect,
  showTimeRange = true,
  isTimeDisabled = () => false,
  customOptionLabel = "Custom duration…"
) {
  if (!selectElement) return;
  selectElement.replaceChildren();
  for (let hour = 0; hour < 24; hour += 1) {
    const nextHour = (hour + 1) % 24;
    const startLabel = `${String(hour).padStart(2, "0")}:00`;
    const endLabel = `${String(nextHour).padStart(2, "0")}:00`;
    const time = `${String(hour).padStart(2, "0")}:00`;
    const option = new Option(showTimeRange ? `${startLabel}–${endLabel}` : startLabel, time);
    option.disabled = isTimeDisabled(hour);
    if (option.disabled) option.textContent += " · In use";
    selectElement.add(option);
  }
  selectElement.add(new Option(customOptionLabel, "__custom__"));
  selectElement.value = selectedTime || "09:00";
}

function closeDailyRoutineEditor(event) {
  if (!dailyRoutineEditorModal || (event && event.target !== dailyRoutineEditorModal)) return;
  dailyRoutineEditorModal.style.display = "none";
  if (dailyRoutineCustomActivityModal) dailyRoutineCustomActivityModal.style.display = "none";
  setRoutineEditorError("");
}

function closeDailyRoutineCustomActivity(event) {
  if (!dailyRoutineCustomActivityModal || (event && event.target !== dailyRoutineCustomActivityModal)) return;
  dailyRoutineCustomActivityModal.style.display = "none";
  setRoutineCustomError("");
  if (dailyRoutineCustomInput) dailyRoutineCustomInput.value = "";
  if (dailyRoutineActivitySelect?.value === "__custom__") dailyRoutineActivitySelect.value = "";
}

function confirmDailyRoutineCustomActivity() {
  const label = String(dailyRoutineCustomInput?.value || "").trim().replace(/\s+/g, " ");
  if (!label) {
    setRoutineCustomError("Enter a name for the custom activity.");
    return;
  }
  const optionValue = `custom-${Date.now()}`;
  dailyRoutineActivitySelect?.add(new Option(label, optionValue));
  if (dailyRoutineActivitySelect) dailyRoutineActivitySelect.value = optionValue;
  closeDailyRoutineCustomActivity();
}

function getDailyRoutineActivityFromSelection() {
  const selectedValue = String(dailyRoutineActivitySelect?.value || "");
  if (!selectedValue) return null;
  if (routineEditorMode === "replace" && routineEditorStep === 0) {
    const existing = dailyRoutineState.entries.find((entry) => entry.id === selectedValue);
    return existing ? { ...existing } : null;
  }
  const label = dailyRoutineActivitySelect?.selectedOptions?.[0]?.textContent?.trim() || "";
  if (!label || selectedValue === "__custom__") return null;
  return {
    id: `daily-routine-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    label,
    action: getDailyRoutineActivityAction(label),
    startHour: 9,
    endHour: 10
  };
}

function dailyRoutineTimeConflicts(startHour, duration, excludedEntryId = "") {
  const start = startHour * 60;
  const end = start + duration * 60;
  return dailyRoutineState.entries.some((entry) => {
    if (excludedEntryId && entry.id === excludedEntryId) return false;
    const entryStart = entry.startHour * 60;
    const entryEnd = entry.endHour * 60;
    return [-1440, 0, 1440].some((offset) => (
      start < entryEnd + offset && entryStart + offset < end
    ));
  });
}

function populateRoutineActivityTimeOptions(startHour, duration, excludedEntryId = "") {
  const selectedTime = formatRoutineTimeValue(startHour);
  const selectedHour = Number(selectedTime.slice(0, 2));
  const selectedMinute = Number(selectedTime.slice(3, 5));
  const selectedValue = selectedMinute === 0 ? selectedTime : "__custom__";
  populateDailyRoutineTimeOptions(
    selectedValue,
    dailyRoutineTimeSelect,
    true,
    (hour) => dailyRoutineTimeConflicts(hour, duration, excludedEntryId),
    "Custom duration…"
  );
  if (selectedMinute !== 0 && dailyRoutineTimeInput) dailyRoutineTimeInput.value = "";
  if (dailyRoutineTimeSelect?.value === selectedTime
    && dailyRoutineTimeSelect.selectedOptions[0]?.disabled) {
    const firstAvailable = Array.from(dailyRoutineTimeSelect.options)
      .find((option) => !option.disabled && option.value !== "__custom__");
    dailyRoutineTimeSelect.value = firstAvailable?.value || "__custom__";
  }
  return selectedHour;
}

async function advanceDailyRoutineEditor() {
  if (routineEditorMode === "replace" && routineEditorStep === 0) {
    const selectedExisting = getDailyRoutineActivityFromSelection();
    if (!selectedExisting) {
      setRoutineEditorError("Choose an activity from your routine to replace.");
      return;
    }
    routinePendingExistingActivity = selectedExisting;
    dailyRoutineActivitySelect.replaceChildren(new Option("Choose a replacement activity", ""));
    DAILY_ROUTINE_ACTIVITIES.forEach((activity) => dailyRoutineActivitySelect.add(new Option(activity, activity)));
    dailyRoutineActivitySelect.add(new Option("Custom activity…", "__custom__"));
    if (dailyRoutineActivityHint) {
      dailyRoutineActivityHint.innerText = `Choose what to replace “${selectedExisting.label}” with, or add a custom activity.`;
    }
    routineEditorStep = 1;
    setRoutineEditorError("");
    renderRoutineEditorStep();
    dailyRoutineActivitySelect.focus();
    return;
  }

  if ((routineEditorMode === "add" && routineEditorStep === 0)
    || (routineEditorMode === "replace" && routineEditorStep === 1)) {
    const selected = getDailyRoutineActivityFromSelection();
    if (!selected) {
      setRoutineEditorError("Choose an activity to continue.");
      return;
    }
    if (routineEditorMode === "replace") {
      if (!routinePendingExistingActivity) {
        setRoutineEditorError("Choose the routine activity you want to replace first.");
        return;
      }
      const shouldReschedule = await appConfirm(
        `Would you like to choose a new duration for “${selected.label}”?`,
        { title: "Change duration?", confirmText: "Choose a duration", cancelText: "Keep current duration" }
      );
      const replacement = {
        ...selected,
        id: routinePendingExistingActivity.id,
        startHour: routinePendingExistingActivity.startHour,
        endHour: routinePendingExistingActivity.endHour
      };
      if (!shouldReschedule) {
        const nextEntries = dailyRoutineState.entries.map((entry) =>
          entry.id === routinePendingExistingActivity.id ? replacement : entry
        );
        await saveDailyRoutineEditorEntries(nextEntries);
        return;
      }
      routinePendingActivity = {
        ...replacement,
        existingId: routinePendingExistingActivity.id
      };
      if (dailyRoutineTimeInput) {
        populateRoutineActivityTimeOptions(
          routinePendingExistingActivity.startHour,
          1,
          routinePendingExistingActivity.id
        );
        dailyRoutineTimeInput.value = dailyRoutineTimeSelect?.value === "__custom__"
          ? ""
          : formatRoutineTimeValue(routinePendingExistingActivity.startHour);
        dailyRoutineTimeInput.hidden = dailyRoutineTimeSelect?.value !== "__custom__";
      }
      routineEditorStep = 2;
      setRoutineEditorError("");
      renderRoutineEditorStep();
      (dailyRoutineTimeInput?.hidden ? dailyRoutineTimeSelect : dailyRoutineTimeInput)?.focus();
      return;
    }
    routinePendingActivity = selected;
    if (dailyRoutineTimeInput) {
      const currentStart = selected.existingId ? selected.startHour : 9;
      populateRoutineActivityTimeOptions(currentStart, 1, selected.existingId || "");
      if (dailyRoutineTimeSelect?.value === "__custom__") dailyRoutineTimeInput.value = "";
      else dailyRoutineTimeInput.value = formatRoutineTimeValue(currentStart);
      dailyRoutineTimeInput.hidden = dailyRoutineTimeSelect?.value !== "__custom__";
    }
    setRoutineEditorError("");
    routineEditorStep = 1;
    renderRoutineEditorStep();
    (dailyRoutineTimeInput?.hidden ? dailyRoutineTimeSelect : dailyRoutineTimeInput)?.focus();
    return;
  }

  if (!routinePendingActivity) {
    setRoutineEditorError("Choose an activity before setting its duration.");
    return;
  }

  const selectedTime = String(dailyRoutineTimeSelect?.value || "");
  let startHour;
  let duration;
  if (selectedTime === "__custom__") {
    const normalizedRange = normalizeRoutineTimeRangeText(dailyRoutineTimeInput?.value || "");
    if (dailyRoutineTimeInput) dailyRoutineTimeInput.value = normalizedRange;
    const parsedRange = parseRoutineTimeRange(normalizedRange);
    if (!parsedRange.ok) {
      setRoutineEditorError(parsedRange.message);
      return;
    }
    startHour = parsedRange.startHour;
    duration = parsedRange.duration;
  } else {
    const parsed = parseBedtimeInput(selectedTime);
    if (!parsed.ok) {
      setRoutineEditorError(parsed.message);
      return;
    }
    startHour = parsed.hour + parsed.minute / 60;
    duration = 1;
  }
  if (dailyRoutineTimeConflicts(startHour, duration, routinePendingActivity.existingId || "")) {
    setRoutineEditorError("That duration overlaps another activity in your routine. Choose a different duration.");
    return;
  }
  const updatedActivity = {
    id: routinePendingActivity.existingId || routinePendingActivity.id,
    label: routinePendingActivity.label,
    action: routinePendingActivity.action,
    startHour,
    endHour: startHour + duration
  };
  const nextEntries = routineEditorMode === "replace"
    ? dailyRoutineState.entries.map((entry) => entry.id === routinePendingActivity.existingId ? updatedActivity : entry)
    : [...dailyRoutineState.entries, updatedActivity];
  await saveDailyRoutineEditorEntries(nextEntries);
}

async function saveDailyRoutineEditorEntries(entries) {
  const nextState = {
    ...dailyRoutineState,
    entries: entries.sort((left, right) => left.startHour - right.startHour),
    source: "custom"
  };
  const user = auth.currentUser;
  if (!user) {
    showToast("Please sign in first.");
    return;
  }
  try {
    await saveDailyRoutine(user.uid, nextState);
    closeDailyRoutineEditor();
    showToast(routineEditorMode === "replace"
      ? "Routine activity replaced."
      : "Activity added to your routine.");
  } catch (err) {
    setRoutineEditorError("Your routine could not be saved. Please try again.");
  }
}

async function clearDailyRoutine() {
  const user = auth.currentUser;
  if (!user) {
    showToast("Please sign in first.");
    return;
  }
  if (!dailyRoutineState.entries.length) return;
  if (!await appConfirm("Clear your routine from all of your signed-in devices?", { title: "Clear routine", confirmText: "Clear routine" })) return;

  try {
    await fsDeleteDoc(doc(db, "users", user.uid, "settings", "dailyRoutine"));
    dailyRoutineState = getDefaultDailyRoutineState();
    renderDailyRoutine();
    showToast("Routine cleared.");
  } catch (err) {
    showToast("Your routine could not be cleared. Please try again.");
  }
}

if (dailyRoutineActivitySelect) {
  dailyRoutineActivitySelect.addEventListener("change", () => {
    setRoutineEditorError("");
    if ((routineEditorMode === "add" || routineEditorMode === "replace")
      && dailyRoutineActivitySelect.value === "__custom__") {
      setRoutineCustomError("");
      if (dailyRoutineCustomInput) dailyRoutineCustomInput.value = "";
      if (dailyRoutineCustomActivityModal) dailyRoutineCustomActivityModal.style.display = "flex";
      dailyRoutineCustomInput?.focus();
    }
  });
}

if (dailyRoutineTimeInput) {
  dailyRoutineTimeInput.addEventListener("input", () => {
    setRoutineEditorError("");
    const parsed = parseRoutineTimeRange(dailyRoutineTimeInput.value);
    if (!parsed.ok || !routinePendingActivity) return;
    if (dailyRoutineTimeConflicts(parsed.startHour, parsed.duration, routinePendingActivity.existingId || "")) {
      setRoutineEditorError("That duration overlaps another activity in your routine. Choose a different duration.");
    }
  });
  dailyRoutineTimeInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    advanceDailyRoutineEditor();
  });
}

if (dailyRoutineTimeSelect) {
  dailyRoutineTimeSelect.addEventListener("change", () => {
    const useCustomTime = dailyRoutineTimeSelect.value === "__custom__";
    dailyRoutineTimeInput.hidden = !useCustomTime;
    if (useCustomTime) {
      dailyRoutineTimeInput.value = "";
      dailyRoutineTimeInput.focus();
    } else if (dailyRoutineTimeSelect.value) {
      dailyRoutineTimeInput.value = dailyRoutineTimeSelect.value;
    }
    setRoutineEditorError("");
  });
}

if (dailyRoutineCustomInput) {
  dailyRoutineCustomInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    confirmDailyRoutineCustomActivity();
  });
}

function renderStartupBehaviorMemory() {
  if (!startupBehaviorMemory) return;
  const todayKey = getTodayKey();
  const todayDate = dateKeyToDate(todayKey) || getServerNowDate();
  const dayKeys = [];
  for (let offset = 13; offset >= 0; offset -= 1) {
    const day = new Date(todayDate);
    day.setUTCDate(todayDate.getUTCDate() - offset);
    const key = dateToKey(day);
    if (key) dayKeys.push(key);
  }

  const moodByDay = buildMoodAverageByDayMap(dayKeys);

  const waterByDay = new Map();
  waterHistory.forEach((entry, index) => {
    const key = dateToKey(waterDates[index]);
    if (!key || !dayKeys.includes(key)) return;
    waterByDay.set(key, Number(entry) || 0);
  });

  const sleepByDay = new Map();
  sleepHistory.forEach((entry, index) => {
    const key = dateToKey(sleepDates[index]);
    if (!key || !dayKeys.includes(key)) return;
    sleepByDay.set(key, Number(entry) || 0);
  });

  const tasksDoneByDay = new Map();
  taskEntries.forEach((entry) => {
    if (isTaskScheduledForFutureDate(entry)) return;
    if (!entry?.completed) return;
    const key = dateToKey(entry.completedAt || entry.time);
    if (!key || !dayKeys.includes(key)) return;
    tasksDoneByDay.set(key, (tasksDoneByDay.get(key) || 0) + 1);
  });

  const memories = [];
  const activeDays = dayKeys.filter((key) => moodByDay.has(key) || waterByDay.has(key) || sleepByDay.has(key) || tasksDoneByDay.has(key));
  memories.push(
    activeDays.length
      ? `You checked in on ${activeDays.length} of the last 14 days.`
      : "You have not logged anything in the last 14 days yet."
  );

  const sleepMoodPairCount = dayKeys.filter((key) => sleepByDay.has(key) && moodByDay.has(key)).length;
  if (sleepMoodPairCount > 0) {
    memories.push(`You logged both sleep and mood on ${sleepMoodPairCount} day${sleepMoodPairCount === 1 ? "" : "s"}.`);
  }

  const waterTaskPairCount = dayKeys.filter((key) => waterByDay.has(key) && (Number(tasksDoneByDay.get(key)) || 0) > 0).length;
  if (waterTaskPairCount > 0) {
    memories.push(`You logged water and completed tasks on the same day${waterTaskPairCount === 1 ? "" : "s"} ${waterTaskPairCount === 1 ? "once" : `${waterTaskPairCount} times`}.`);
  }

  let mostCompleteKey = "";
  let mostCompleteSignalCount = 0;
  dayKeys.forEach((key) => {
    const signalCount = [
      moodByDay.has(key),
      sleepByDay.has(key),
      waterByDay.has(key),
      (Number(tasksDoneByDay.get(key)) || 0) > 0
    ].filter(Boolean).length;
    if (signalCount && signalCount >= mostCompleteSignalCount) {
      mostCompleteSignalCount = signalCount;
      mostCompleteKey = key;
    }
  });
  if (mostCompleteKey) {
    const loggedSignals = [];
    if (moodByDay.has(mostCompleteKey)) loggedSignals.push("a mood check-in");
    if (sleepByDay.has(mostCompleteKey)) loggedSignals.push(`${Number(sleepByDay.get(mostCompleteKey)).toFixed(1).replace(/\.0$/, "")}h sleep`);
    if (waterByDay.has(mostCompleteKey)) loggedSignals.push(`${Number(waterByDay.get(mostCompleteKey))} glasses of water`);
    const tasksDone = Number(tasksDoneByDay.get(mostCompleteKey)) || 0;
    if (tasksDone > 0) loggedSignals.push(`${tasksDone} task${tasksDone === 1 ? "" : "s"} completed`);
    memories.push(`Your fullest check-in was ${mostCompleteKey}: ${loggedSignals.join(", ")}.`);
  }

  if (!activeDays.length) {
    memories.length = 0;
    memories.push("Your recent logs are still taking shape. A few check-ins can help these patterns become clearer over time.");
  }

  startupBehaviorMemory.innerHTML = memories.slice(0, 5).map((item) => `<li>${escapeHtml(item)}</li>`).join("");
}

// AI Companion
function escapeHtml(text) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function getUserName(user) {
  const displayName = getPreferredAiDisplayName(user);
  if (displayName) return sanitizeAiAddressName(displayName, "there");
  return "there";
}

function getPreferredAiDisplayName(user) {
  const savedPreferredName = aiUserProfile.preferredNames[aiUserProfile.preferredNames.length - 1];
  if (savedPreferredName) return savedPreferredName;
  const accountPanelDisplayName = normalizeDisplayNameValue(accountDisplayName?.innerText || "");
  if (accountPanelDisplayName && accountPanelDisplayName !== "-") return accountPanelDisplayName;

  const profileDisplayName = normalizeDisplayNameValue(user?.displayName || "");
  if (profileDisplayName) return profileDisplayName;
  return "";
}

function isClearChatCommand(inputText) {
  const text = String(inputText || "")
    .trim()
    .toLowerCase()
    .replace(/[!?.,;:]+$/g, "");
  if (!text) return false;

  const hasNegatedClear = /\b(?:do\s*not|don't|dont|never)\b[\s\S]*\b(?:clear|delete|wipe|reset|remove)\b[\s\S]*\b(?:chat|conversation)s?\b/.test(text);
  if (hasNegatedClear) return false;

  const clearChatIntent = /\b(?:clear|delete|wipe|reset|remove)\b[\s\S]*\b(?:the\s+)?(?:ai\s+)?chat(?:s)?\b/.test(text)
    || /\b(?:clear|delete|wipe|reset|remove)\b[\s\S]*\b(?:my\s+)?conversation(?:s)?\b/.test(text)
    || /\bclear\b[\s\S]*\bthe\s+chat\b/.test(text);

  return clearChatIntent;
}

const AI_TYPO_FUZZY_KEYWORDS = [
  "thank", "thanks", "appreciate",
  "hello", "hey", "hi", "play", "music", "song", "songs", "spotify", "playlist",
  "task", "tasks", "todo", "todos", "add", "create", "new", "log", "save", "track",
  "reminder", "remind", "water", "hydrate", "hydration", "sleep", "bedtime", "downtime",
  "mood", "happy", "neutral", "low", "gratitude", "grateful", "thankful", "analyze",
  "summary", "summarize", "delete", "remove", "clear", "reset", "memory", "remember",
  "name", "plan", "focus", "productivity", "study", "work", "complete", "reopen",
  "finish", "help", "commands", "date", "time", "today", "stress", "anxious", "angry",
  "update", "edit", "rename", "setting", "settings"
];

function applyTokenCasePattern(sourceToken, replacementToken) {
  if (!sourceToken) return replacementToken;
  if (sourceToken === sourceToken.toUpperCase()) return replacementToken.toUpperCase();
  if (sourceToken[0] === sourceToken[0].toUpperCase()) {
    return replacementToken.charAt(0).toUpperCase() + replacementToken.slice(1);
  }
  return replacementToken;
}

function boundedLevenshteinDistance(a, b, maxDistance) {
  if (a === b) return 0;
  const aLen = a.length;
  const bLen = b.length;
  if (!aLen) return bLen;
  if (!bLen) return aLen;
  if (Math.abs(aLen - bLen) > maxDistance) return maxDistance + 1;

  const prev = new Array(bLen + 1);
  const curr = new Array(bLen + 1);

  for (let j = 0; j <= bLen; j += 1) prev[j] = j;

  for (let i = 1; i <= aLen; i += 1) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= bLen; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost
      );
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > maxDistance) return maxDistance + 1;
    for (let j = 0; j <= bLen; j += 1) prev[j] = curr[j];
  }

  return prev[bLen];
}

function fuzzyCorrectAiToken(token) {
  const lower = String(token || "").toLowerCase();
  if (!lower || lower.length < 6 || lower.length > 24) return "";
  if (/\d/.test(lower)) return "";

  const maxDistance = 1;
  let bestMatch = "";
  let bestDistance = maxDistance + 1;

  for (let index = 0; index < AI_TYPO_FUZZY_KEYWORDS.length; index += 1) {
    const keyword = AI_TYPO_FUZZY_KEYWORDS[index];
    if (Math.abs(keyword.length - lower.length) > maxDistance) continue;
    const distance = boundedLevenshteinDistance(lower, keyword, maxDistance);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestMatch = keyword;
      if (distance === 1) break;
    }
  }

  if (!bestMatch || bestDistance > maxDistance) return "";
  return bestMatch;
}

function normalizeTyposForAi(text) {
  const map = {
    analize: "analyze",
    analyz: "analyze",
    anlyze: "analyze",
    sumarize: "summarize",
    summrize: "summarize",
    delet: "delete",
    delte: "delete",
    delee: "delete",
    deltet: "delete",
    rember: "remember",
    remembr: "remember",
    remeber: "remember",
    remidner: "reminder",
    remnder: "reminder",
    happi: "happy",
    happyness: "happiness",
    sadnes: "sadness",
    stres: "stress",
    strees: "stress",
    angy: "angry",
    anxios: "anxious",
    gratitute: "gratitude",
    gratefull: "grateful",
    procastination: "procrastination",
    prodctivity: "productivity",
    produtivity: "productivity",
    watre: "water",
    hyration: "hydration",
    dehydratd: "dehydrated",
    slep: "sleep",
    sllep: "sleep",
    sleeep: "sleep",
    musc: "music",
    msuic: "music",
    blay: "play",
    helo: "hello",
    hellow: "hello",
    thank: "thanks",
    thanks: "thanks",
    thankss: "thanks",
    thanx: "thanks",
    thnks: "thanks",
    becuase: "because",
    dont: "don't",
    cant: "can't",
    wont: "won't"
  };

  return String(text || "").replace(/\b[a-z]{3,}\b/gi, (token) => {
    const lower = token.toLowerCase();
    if (AI_TYPO_PRESERVED_CONVERSATION_WORDS.has(lower)) return token;
    const deStretched = lower.replace(/([a-z])\1{2,}/g, "$1$1");
    if (AI_TYPO_PRESERVED_CONVERSATION_WORDS.has(deStretched)) {
      return applyTokenCasePattern(token, deStretched);
    }
    if (deStretched !== lower && AI_TYPO_FUZZY_KEYWORDS.includes(deStretched)) {
      return applyTokenCasePattern(token, deStretched);
    }

    // Preserve gratitude intent tokens; never fuzzy-map these to task/productivity words.
    if (/^(?:thank|thanks+|thankyou|thx|ty|tysm|appreciate)$/.test(lower)) {
      return applyTokenCasePattern(token, "thanks");
    }

    const direct = map[lower] || map[deStretched];
    if (direct) return applyTokenCasePattern(token, direct);

    const fuzzy = fuzzyCorrectAiToken(deStretched);
    if (fuzzy && fuzzy !== lower) return applyTokenCasePattern(token, fuzzy);

    return token;
  });
}

function shouldSkipAiTypoNormalizationForPlannerInput(inputText) {
  const lower = String(inputText || "").trim().toLowerCase();
  if (!lower) return false;

  return /^(?:add|create|new|log)\s+(?:a\s+)?(?:(?:productivity|work|study)\s+)?(?:task|todo)\b/.test(lower)
    || /^(?:task|todo)\s*[:\-]/.test(lower)
    || /^(?:i\s+(?:need|have|want|plan)\s+to|need\s+to|todo\s*[:\-]?|to\s*do\s*[:\-]?)/.test(lower)
    || /^(?:remind\s+me|set\s+(?:a\s+)?reminder|add\s+reminder|create\s+reminder|reminder\s*[:\-]?|in\s+\d+(?:\.\d+)?\s*(?:s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|mon|mons|month|months)\s+(?:remind\s+me(?:\s+to)?|set\s+(?:a\s+)?reminder(?:\s+to)?))/i.test(lower);
}

function rememberPrompt(promptText) {
  if (!promptText) return;
  aiRecentPrompts.push(promptText);
  if (aiRecentPrompts.length > 6) aiRecentPrompts.shift();
}

function pickNonRepeatingVariant(pool, key = "default") {
  const list = Array.isArray(pool) ? pool.filter(Boolean) : [];
  if (!list.length) return "";
  if (list.length === 1) return list[0];

  const history = Array.isArray(aiVariantHistory.get(key))
    ? aiVariantHistory.get(key)
    : [];
  const avoidCount = list.length >= AI_RESPONSE_VARIANT_MIN
    ? Math.min(list.length - 1, Math.ceil(list.length * 0.6), AI_RESPONSE_REPEAT_HISTORY_LIMIT)
    : Math.min(list.length - 1, 3);
  const recent = history.slice(-avoidCount);

  const candidates = list
    .map((value, index) => ({ value, index }))
    .filter((entry) => !recent.includes(entry.index));
  const source = candidates.length ? candidates : list.map((value, index) => ({ value, index }));
  const picked = source[Math.floor(Math.random() * source.length)] || source[0];
  const historyLimit = list.length >= AI_RESPONSE_VARIANT_MIN
    ? Math.min(AI_RESPONSE_REPEAT_HISTORY_LIMIT, Math.max(8, list.length - 1))
    : 8;
  const nextHistory = [...history, picked.index].slice(-historyLimit);
  aiVariantHistory.set(key, nextHistory);
  return picked.value;
}

function pickNonRepeatingPoolIndex(poolLength, key = "default") {
  const length = Math.max(0, Number(poolLength) || 0);
  if (length <= 1) return 0;

  const history = Array.isArray(aiVariantHistory.get(key))
    ? aiVariantHistory.get(key)
    : [];
  const avoidCount = length >= AI_RESPONSE_VARIANT_MIN
    ? Math.min(length - 1, Math.ceil(length * 0.6), AI_RESPONSE_REPEAT_HISTORY_LIMIT)
    : Math.min(length - 1, 3);
  const recent = history.slice(-avoidCount);

  const candidates = Array.from({ length }, (_, index) => index)
    .filter((index) => !recent.includes(index));
  const source = candidates.length ? candidates : Array.from({ length }, (_, index) => index);
  const picked = source[Math.floor(Math.random() * source.length)] ?? 0;
  const historyLimit = length >= AI_RESPONSE_VARIANT_MIN
    ? Math.min(AI_RESPONSE_REPEAT_HISTORY_LIMIT, Math.max(8, length - 1))
    : 8;
  const nextHistory = [...history, picked].slice(-historyLimit);
  aiVariantHistory.set(key, nextHistory);
  return picked;
}

function pickNonRepeatingPoolItem(pool, key = "default") {
  const list = Array.isArray(pool) ? pool.filter(Boolean) : [];
  if (!list.length) return null;
  const index = pickNonRepeatingPoolIndex(list.length, key);
  return list[index] || list[0] || null;
}

const AI_NAME_BLACKLIST = new Set([
  "stressed", "stress", "anxious", "anxiety", "overwhelmed", "sad", "depressed", "down", "angry", "frustrated", "tired", "drained", "burnt", "burnout", "hopeless", "empty", "lost", "confused", "low", "meh", "fine", "good", "okay", "ok",
  "hey", "hi", "hello", "hiya", "yo", "hola", "sup", "wassup", "wsg", "thanks", "thank", "please", "there"
]);

function isValidLearnedName(rawValue) {
  const value = String(rawValue || "").trim().toLowerCase();
  if (!value) return false;
  if (value.length < 2 || value.length > 24) return false;
  if (AI_NAME_BLACKLIST.has(value)) return false;
  if (/\b(?:stressed|sad|anxious|angry|overwhelmed|tired|drained|depressed|confused|low|meh)\b/.test(value)) return false;
  const parts = value.split(/\s+/).filter(Boolean);
  if (parts.length > 3) return false;
  return /^[a-z][a-z\s'\-]+$/.test(value);
}

function pushTopicHistory(topic) {
  if (!topic) return;
  aiSessionState.topicHistory.push(topic);
  if (aiSessionState.topicHistory.length > 12) aiSessionState.topicHistory.shift();
}

function tokenizeText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function jaccardSimilarity(a, b) {
  const aSet = new Set(tokenizeText(a));
  const bSet = new Set(tokenizeText(b));
  if (!aSet.size || !bSet.size) return 0;
  let intersection = 0;
  aSet.forEach((token) => {
    if (bSet.has(token)) intersection += 1;
  });
  const union = new Set([...aSet, ...bSet]).size;
  return union ? intersection / union : 0;
}

function rememberUserFact(type, value) {
  if (!value) return;

  if (type === "name") {
    return;
  }

  if (type === "goal") {
    aiSessionState.userFacts.goal = value.trim();
    return;
  }

  if (type === "likes") {
    const normalized = value.trim().toLowerCase();
    if (!normalized) return;
    if (!aiSessionState.userFacts.likes.includes(normalized)) {
      aiSessionState.userFacts.likes.push(normalized);
      if (aiSessionState.userFacts.likes.length > 8) aiSessionState.userFacts.likes.shift();
    }
    return;
  }

  if (type === "dislikes") {
    const normalized = value.trim().toLowerCase();
    if (!normalized) return;
    if (!aiSessionState.userFacts.dislikes.includes(normalized)) {
      aiSessionState.userFacts.dislikes.push(normalized);
      if (aiSessionState.userFacts.dislikes.length > 8) aiSessionState.userFacts.dislikes.shift();
    }
  }
}

function learnFromUserInput(input) {
  const text = String(input || "").trim();
  if (!text) return;

  const nameMatch = text.match(/(?:my name is|call me|i am called|i'm called)\s+([a-z][a-z\s'-]{1,24})/i);
  if (nameMatch?.[1] && isValidLearnedName(nameMatch[1])) {
    rememberUserFact("name", nameMatch[1]);
  }

  const goalMatch = text.match(/(?:my goal is|i want to|i need to|i plan to)\s+(.+)/i);
  if (goalMatch?.[1] && goalMatch[1].length < 120) {
    rememberUserFact("goal", goalMatch[1]);
  }

  const likeMatch = text.match(/(?:i like|i love)\s+(.+)/i);
  if (likeMatch?.[1] && likeMatch[1].length < 80) {
    rememberUserFact("likes", likeMatch[1]);
  }

  const dislikeMatch = text.match(/(?:i dislike|i hate|i don't like)\s+(.+)/i);
  if (dislikeMatch?.[1] && dislikeMatch[1].length < 80) {
    rememberUserFact("dislikes", dislikeMatch[1]);
  }
}

function buildUserContextLabel(defaultName) {
  aiSessionState.userFacts.name = "";
  return defaultName || "there";
}

function sanitizeAiAddressName(nameValue, fallback = "there") {
  const candidate = String(nameValue || "").trim();
  if (!candidate) return fallback;
  if (!isValidLearnedName(candidate)) return fallback;
  return candidate;
}

function rememberAssistantQuestion(responseText, isHtml = false) {
  const plain = isHtml
    ? String(responseText || "").replace(/<[^>]+>/g, " ")
    : String(responseText || "");
  const questionParts = plain.match(/[^.!?]*\?/g) || [];
  aiSessionState.lastAssistantQuestion = String(questionParts[questionParts.length - 1] || "").trim();
}

function calculateExpressionFromText(text) {
  const raw = String(text || "").trim().replace(/,/g, "");
  if (!raw) return null;

  const commandMatch = raw.match(/^(?:calculate|calc|solve|compute|what(?:'s|\s+is)|how\s+much\s+is)\s+(.+?)\s*\??$/i);
  let expression = commandMatch?.[1]?.trim() || raw;
  if (/\b(?:algebra|calculus|derivative|integral|equation|solve\s+for|x\s*=)\b/i.test(expression)) return null;

  expression = expression
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/\bpercent(?:age)?\b/gi, "%")
    .replace(/\bof\b/gi, "*")
    .replace(/\bx\b/gi, "*");
  expression = expression.replace(/(\d+(?:\.\d+)?)\s*%/g, "($1/100)").trim();

  const hasMathShape = /\d/.test(expression) && /[+\-*/%()]/.test(expression);
  const isPlainNumber = /^\d+(?:\.\d+)?$/.test(expression);
  if (!hasMathShape && !isPlainNumber) return null;
  if (!/^[\d+\-*/().%\s]+$/.test(expression)) return null;

  try {
    const result = Function(`"use strict"; return (${expression});`)();
    if (typeof result !== "number" || !Number.isFinite(result)) return null;
    return { expression, result };
  } catch (_) {
    return null;
  }
}

function normalizeLocalIntentText(input) {
  const raw = String(input || "");
  const source = (shouldSkipAiTypoNormalizationForPlannerInput(raw) ? raw : normalizeTyposForAi(raw)).toLowerCase();
  return source
    .replace(/\bu\b/g, "you")
    .replace(/\bur\b/g, "your")
    .replace(/\bidk\b/g, "i do not know")
    .replace(/\bik\b/g, "i know")
    .replace(/\bikr\b/g, "i know right")
    .replace(/\bwanna\b/g, "want to")
    .replace(/\bgonna\b/g, "going to")
    .replace(/\bim\b/g, "i am")
    .replace(/\bpls\b|\bplz\b/g, "please")
    .replace(/[!?.,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const AI_TYPO_PRESERVED_CONVERSATION_WORDS = new Set([
  "good", "well", "fine", "great", "okay", "ok", "alright",
  "amazing", "awesome", "fantastic", "happy", "positive", "better",
  "bad", "rough", "awful", "terrible", "sad", "low", "stressed",
  "anxious", "overwhelmed", "busy", "tired", "meh", "things", "everything",
  "sounds", "rather"
]);

function isGreetingMessage(input) {
  return /^(?:hi|hello|hey|yo|hola|hiya|howdy)\b/.test(normalizeLocalIntentText(input));
}

function assistantQuestionInvitesCheckIn(question) {
  const text = normalizeLocalIntentText(question);
  return /\bhow\s+(?:have you been|have things been|are you (?:doing|feeling)|are things|is your day going|was your day|did your day go|has your day been|is everything going)\b|\bhow['’]s\s+(?:your (?:day|week|weekend)|everything|it|life)\b|\bwhat(?:['’]s|\s+is)\s+(?:new|up)\s+with you\b/i.test(text);
}

function isCurrentRoutineQuestion(input) {
  const text = normalizeLocalIntentText(input);
  const patterns = [
    /\bwhat\s+(?:should|could)\s+i\s+(?:be\s+)?(?:doing|do)\s+(?:right\s+)?(?:now|currently|at\s+the\s+moment)\b/,
    /\bwhat\s+(?:should|could)\s+i\s+(?:be\s+)?(?:doing|do)(?:\s+(?:today|next))?\s*$/,
    /\bwhat\s+am\s+i\s+(?:supposed|meant)\s+to\s+(?:be\s+)?(?:doing|do)(?:\s+(?:right\s+)?(?:now|today|currently|at\s+the\s+moment))?\b/,
    /\bwhat\s+do\s+i\s+need\s+to\s+do(?:\s+(?:right\s+)?(?:now|today|next|currently|at\s+the\s+moment))?\s*$/,
    /\bwhat\s+do\s+you\s+think\s+i\s+should\s+(?:be\s+)?(?:doing|do)\s+(?:right\s+)?(?:now|currently|at\s+the\s+moment)\b/,
    /\bwhat(?:['’]s|\s+is)\s+next\s*$/,
    /\bwhat\s+now\s*$/,
    /\bwhat(?:['’]s|\s+is)\s+(?:my\s+)?next\s+(?:routine\s+)?(?:activity|block|item|step|thing)\b/,
    /\bwhat(?:['’]s|\s+is)\s+(?:next|coming\s+up)\s+in\s+my\s+(?:routine|schedule)\b/,
    /\bwhat(?:['’]s|\s+is)\s+(?:on|in)\s+(?:my|the|today['’]s)\s+(?:daily\s+)?(?:routine|schedule|agenda)\b/,
    /\bwhat(?:['’]s|\s+is)\s+(?:scheduled|planned)\s+(?:for\s+me\s+)?(?:now|right\s+now|today|currently|at\s+the\s+moment)\b/,
    /\bdo\s+i\s+have\s+anything\s+(?:scheduled|planned)\s+(?:now|today|currently|at\s+the\s+moment)\b/,
    /\bwhat\s+(?:should|can)\s+i\s+do\s+next\b/,
    /\bwhat\s+am\s+i\s+doing\s+next\b/,
    /\bwhat(?:['’]s|\s+is)\s+the\s+plan\s+for\s+(?:now|today)\b/,
    /\bwhen\s+is\s+my\s+next\s+(?:routine\s+)?(?:activity|block)\b/
  ];
  return patterns.some((pattern) => pattern.test(text));
}

function assistantQuestionInvitesOpenSharing(question) {
  const text = normalizeLocalIntentText(question);
  return /\bwhat happened next\b|\btell me more\b|\bwhat(?:['’]s|\s+is)\s+on your mind\b|\bwhat would you like to talk about\b|\bwhere do you want to take this\b|\bwhat(?:['’]s|\s+has)\s+been going well\b|\bwhat part\b|\bhow did that make you feel\b|\btalk it out\b|\bkeep it light\b|\bresume\b[\s\S]{0,40}\badjust\b|\badjust\b[\s\S]{0,40}\bresume\b|\b(?:reminder|remind me|set reminders?)\b/i.test(text);
}

function getAssistantQuestionConfirmation(input) {
  const answer = normalizeLocalIntentText(input);
  const positive = /^(?:yes|yeah|yep|yup|sure|okay|ok|please do|do it|go ahead|go for it|absolutely|definitely|sounds good|sounds great|that sounds good|that would be great|that['’]d be great|works for me|let['’]s do that|i would|i['’]d love to|why not|sure thing)(?: please| thanks)?$/;
  const positiveWithTime = /^(?:yes|yeah|yep|yup|sure|okay|ok)\s+(?:at|around|by)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?$/;
  const negative = /^(?:no|nope|nah|not now|not right now|maybe later|maybe another time|not really|rather not|i['’]d rather not|i don['’]t think so|no thanks|no thank you)$/;
  if (positive.test(answer) || positiveWithTime.test(answer)) return "yes";
  if (negative.test(answer)) return "no";
  return "";
}

function buildOpenSharingReply(input, question = "") {
  const text = normalizeLocalIntentText(input);
  const prompt = normalizeLocalIntentText(question);
  if (/\btalk it out\b[\s\S]{0,36}\bkeep it light\b/.test(prompt)) {
    if (/\bkeep it light\b/.test(text)) {
      return "Sure—we can keep it light. Want a joke, a weird fact, or a random question?";
    }
    if (/\btalk it out\b/.test(text)) {
      return "Of course. What’s been on your mind?";
    }
  }
  if (/\bresume\b[\s\S]{0,40}\badjust\b|\badjust\b[\s\S]{0,40}\bresume\b/.test(prompt)) {
    if (/\bresume\b|\bcontinue\b/.test(text)) {
      return "Okay. Pick up with the next routine activity that still fits your day.";
    }
    if (/\badjust\b|\bchange\b/.test(text)) {
      return "Sure. Which part of the routine would you like to change?";
    }
  }
  if (/\b(?:reminder|remind me|set reminders?)\b/.test(prompt)) {
    return /\b(?:at|around|by)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b|\b\d{1,2}:\d{2}\b/i.test(text)
      ? "What should I remind you about?"
      : "What time would you like the reminder?";
  }
  if (/\b(?:fired|lost my job|breakup|broke up|accident|hospital|passed away|died|argument|fight|failed|rejected)\b/.test(text)
    || /\b(?:bad|rough|awful|terrible|sad|stressed|anxious|overwhelmed|scared|lonely|frustrated|disappointed|worried)\b/.test(text)) {
    return "That sounds like a lot to deal with. What part of it is weighing on you most?";
  }
  if (/\b(?:promoted|passed|won|celebrat|excited|great|good news|happy|proud|succeeded)\b/.test(text)) {
    return "That sounds like a meaningful moment. What part of it feels best to you?";
  }
  return "Thanks for sharing that with me. What feels most important about it to you?";
}

const LOCAL_INTENT_TEMPLATES = {
  greeting: ["hi", "hello", "hey there"],
  "smalltalk-casual": ["lol", "sup", "wassup", "bro", "ikr"],
  "smalltalk-health": ["how are you", "how you doing"],
  "smalltalk-activity": ["what are you doing", "what are you up to"],
  "date-local": ["what day is it", "what date is it", "today date", "today day", "what time is it"],
  bored: ["i am bored", "nothing to do"],
  celebrate: ["lets go", "yay"],
  "emotional-personal": ["i feel stuck", "i feel low", "i feel anxious"],
  analysis: ["analyze my progress", "give me a summary", "find my patterns"],
  plan: ["make me a plan", "what should i do today"],
  decision: ["which option is better", "help me decide"],
  why: ["why this", "what caused this"],
  optimize: ["optimize this", "improve faster"],
  stress: ["i am stressed", "i am overwhelmed"],
  sleep: ["sleep advice", "sleep help"],
  water: ["water check", "hydration check"],
  productivity: ["productivity help", "focus task"],
  gratitude: ["gratitude prompt"],
  capabilities: ["what can you do", "help commands"],
  followup: ["do it", "that one", "next step", "continue"],
  joke: ["tell a joke", "make me laugh"],
  thanks: ["thanks", "thank you"],
  bye: ["bye", "see you"]
};

function getTemplateIntentScore(msg, intentKey) {
  const templates = LOCAL_INTENT_TEMPLATES[intentKey] || [];
  return templates.reduce((best, phrase) => Math.max(best, jaccardSimilarity(msg, phrase)), 0);
}

function detectEmotionFromText(text) {
  const detailed = detectDetailedEmotionFromText(text);
  if (detailed === "positive") return "positive";
  if (detailed === "neutral") return "neutral";
  return "low";
}

function detectDetailedEmotionFromText(text) {
  const normalized = normalizeLocalIntentText(text);
  if (/\b(angry|anger|furious|rage|mad|irritated)\b/.test(normalized)) return "angry";
  if (/\b(anxious|anxiety|panic|nervous|worried|fear|scared)\b/.test(normalized)) return "anxious";
  if (/\b(overwhelm|overwhelmed|too much|cannot handle|out of control)\b/.test(normalized)) return "overwhelmed";
  if (/\b(stress|stressed|pressure|tense)\b/.test(normalized)) return "stressed";
  if (/\b(sad|sadness|down|depressed|hopeless|lonely|empty)\b/.test(normalized)) return "sad";
  if (/\b(tired|drained|exhausted|burnout|burned out|fatigue|meh|numb|worthless)\b/.test(normalized)) return "drained";
  if (/\b(good|great|awesome|amazing|happy|happiness|motivated|energized|fine|yay|let'?s\s*go|woo+|nice|pumped)\b/.test(normalized)) return "positive";
  return "neutral";
}

function parseRoutineActivityAdjustment(inputText, routine = {}) {
  const text = normalizeLocalIntentText(inputText);
  const knownActivities = [
    ["yoga", "Yoga"], ["dance", "Dance"], ["sing(?:ing)?", "Singing"],
    ["swim(?:ming)?", "Swimming"], ["trek(?:king)?", "Trekking"],
    ["cycl(?:e|ing|ed)", "Cycling"], ["bik(?:e|ing)", "Biking"],
    ["run(?:ning)?", "Running"], ["walk(?:ing)?", "Walking"],
    ["stretch(?:ing)?", "Stretching"], ["meditat(?:e|ion|ing)", "Meditation"],
    ["read(?:ing)?", "Reading"], ["draw(?:ing)?", "Drawing"],
    ["paint(?:ing)?", "Painting"], ["guitar", "Guitar practice"],
    ["basketball", "Basketball"], ["football", "Football"],
    ["badminton", "Badminton"], ["tennis", "Tennis"]
  ];
  const previousActivities = Array.isArray(routine.activities) ? routine.activities : [];
  let activity = previousActivities
    .slice()
    .sort((left, right) => String(right).length - String(left).length)
    .find((candidate) => text.includes(String(candidate).toLowerCase())) || "";

  if (!activity) {
    const known = knownActivities.find(([pattern]) => new RegExp(`\\b${pattern}\\b`, "i").test(text));
    if (known) activity = known[1];
  }
  if (!activity) {
    const customTarget = text.match(/\b(?:add|include|with|make|want(?:\s+to)?(?:\s+(?:do|practice))?)\s+(.+?)\s+(?:from|to|at|in)\b/i);
    if (customTarget?.[1]) {
      activity = customTarget[1]
        .replace(/\b(?:a|an|some|activity|activities|my|the)\b/gi, "")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/\b\w/g, (letter) => letter.toUpperCase());
    }
  }
  if (!activity) return null;

  let startHour = null;
  let endHour = null;
  const explicitRange = parseTaskTiming(inputText);
  if (explicitRange) {
    const startDate = new Date(explicitRange.startAtMs);
    const endDate = new Date(explicitRange.endAtMs);
    startHour = startDate.getHours() + (startDate.getMinutes() / 60);
    endHour = endDate.getHours() + (endDate.getMinutes() / 60);
  }

  const dayPart = text.match(/\b(morning|afternoon|noon|evening|night)\b/);
  if (dayPart && !explicitRange) {
    const dayPartHours = {
      morning: 8,
      noon: 12,
      afternoon: 14,
      evening: 18,
      night: 21
    };
    startHour = dayPartHours[dayPart[1]];
    endHour = startHour + 1;
  }

  if (startHour === null) {
    const singleTime = text.match(/\b(?:to|at)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/);
    if (singleTime) {
      let hour = Number(singleTime[1]);
      if (singleTime[3] === "pm" && hour < 12) hour += 12;
      if (singleTime[3] === "am" && hour === 12) hour = 0;
      startHour = hour + (Number(singleTime[2]) || 0) / 60;
      endHour = startHour + 1;
    }
  }

  if (startHour === null) return null;
  return {
    activity,
    startHour,
    endHour: endHour || startHour + 1
  };
}

function parseFixedRoutineBlock(inputText) {
  const source = String(inputText || "").trim();
  const match = source.match(/\b(?:i\s+)?(?:already\s+)?(?:have|got|there\s+is|there's)\s+(.+?)\s+(?:from|between)\b/i);
  const pendingMatch = source.match(/\b(?:i\s+)?(?:already\s+)?(?:have|got|there\s+is|there's)\s+(.+?)(?:\s+in\s+(?:my\s+)?routine)?$/i);
  const range = parseTaskTiming(source);
  const rawLabel = match?.[1] || pendingMatch?.[1] || "";
  const label = rawLabel
    .replace(/\b(?:a|an|the|some|fixed|block|activity|class|routine)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
  if (!label) return null;
  if (!range) return { label, needsTiming: true };
  const startDate = new Date(range.startAtMs);
  const endDate = new Date(range.endAtMs);
  return {
    label,
    startHour: startDate.getHours() + (startDate.getMinutes() / 60),
    endHour: endDate.getHours() + (endDate.getMinutes() / 60),
    needsTiming: false
  };
}

function parseRoutinePreferences(inputText, previousRoutine = null) {
  const text = normalizeLocalIntentText(inputText)
    .replace(/\b(\d{1,2})\s+(\d{2})(?=\s*(?:am|pm|to|and|until|-|–|$))/g, "$1:$2");
  const timingText = String(inputText || "")
    .trim()
    .toLowerCase()
    .replace(/\b(\d{1,2})\s+(\d{2})(?=\s*(?:am|pm|to|and|until|-|–|$))/g, "$1:$2");
  const previous = previousRoutine && typeof previousRoutine === "object" ? previousRoutine : {};
  const preferences = {
    startHour: Number.isFinite(Number(previous.startHour)) ? Number(previous.startHour) : 8,
    startCustomized: !!previous.startCustomized,
    endHour: Number.isFinite(Number(previous.endHour)) ? Number(previous.endHour) : 22,
    endCustomized: !!previous.endCustomized,
    timeFormat: previous.timeFormat === "24" ? "24" : "12",
    focus: String(previous.focus || "balanced").trim().toLowerCase(),
    duration: String(previous.duration || "full").trim().toLowerCase(),
    include: Array.isArray(previous.include) ? [...previous.include] : [],
    activities: Array.isArray(previous.activities)
      ? [...previous.activities]
      : (Array.isArray(previous.include) ? previous.include.filter((item) => !["movement", "reset"].includes(item)) : []),
    activitySchedules: previous.activitySchedules && typeof previous.activitySchedules === "object"
      ? { ...previous.activitySchedules }
      : {},
    fixedBlocks: Array.isArray(previous.fixedBlocks) ? [...previous.fixedBlocks] : [],
    pendingFixedBlock: previous.pendingFixedBlock && typeof previous.pendingFixedBlock === "object"
      ? { ...previous.pendingFixedBlock }
      : null,
    exclude: Array.isArray(previous.exclude) ? [...previous.exclude] : [],
    schoolStart: Number.isFinite(Number(previous.schoolStart)) ? Number(previous.schoolStart) : null,
    schoolEnd: Number.isFinite(Number(previous.schoolEnd)) ? Number(previous.schoolEnd) : null,
    needsSchoolTimes: !!previous.needsSchoolTimes
  };

  const parseHour = (hourText, meridiem = "") => {
    let hour = Number(hourText);
    if (meridiem === "pm" && hour < 12) hour += 12;
    if (meridiem === "am" && hour === 12) hour = 0;
    return hour >= 0 && hour <= 23 ? hour : null;
  };

  const schoolMentioned = /\b(?:school|class(?:es)?)\b/.test(text);
  const schoolTimes = [...timingText.matchAll(/\b(\d{1,2})(?::\d{2})?\s*(am|pm)?\b/g)]
    .map((match) => parseHour(match[1], match[2] || ""))
    .filter((hour) => hour !== null);
  if ((schoolMentioned || previous.needsSchoolTimes) && schoolTimes.length >= 2) {
    preferences.schoolStart = schoolTimes[0];
    preferences.schoolEnd = schoolTimes[1];
    preferences.needsSchoolTimes = false;
  }

  const normalizedTimingText = timingText.replace(/\b(\d{1,2})\s+(\d{2})(?=\s*(?:am|pm|to|and|until|-|–|$))/g, "$1:$2");
  if (/\b(?:24\s*hour|24h|24\s*hr|military)\b/.test(text)) preferences.timeFormat = "24";
  if (/\b(?:12\s*hour|12h|12\s*hr|standard)\b/.test(text)) preferences.timeFormat = "12";
  const timeMatch = normalizedTimingText.match(/\b(?:start|wake(?:\s+up)?|begin)\s+(?:(?:at|from)\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/);
  if (timeMatch) {
    let hour = Number(timeMatch[1]);
    const meridiem = timeMatch[3];
    if (meridiem === "pm" && hour < 12) hour += 12;
    if (meridiem === "am" && hour === 12) hour = 0;
    if (hour >= 0 && hour <= 23) {
      preferences.startHour = hour;
      preferences.startCustomized = true;
    }
  }

  const endMatch = normalizedTimingText.match(/\b(?:end|finish|sleep|bed(?:time)?)\s+(?:(?:at|from)\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/);
  if (endMatch) {
    let hour = Number(endMatch[1]);
    const meridiem = endMatch[3];
    if (meridiem === "pm" && hour < 12) hour += 12;
    if (meridiem === "am" && hour === 12) hour = 0;
    if (hour >= 0 && hour <= 23) {
      preferences.endHour = hour;
      preferences.endCustomized = true;
    }
  }

  const continueUntilMatch = normalizedTimingText.match(/\b(?:until|till|through|up\s+to)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/);
  if (continueUntilMatch) {
    let hour = Number(continueUntilMatch[1]);
    if (continueUntilMatch[3] === "pm" && hour < 12) hour += 12;
    if (continueUntilMatch[3] === "am" && hour === 12) hour = 0;
    if (hour >= 0 && hour <= 23) {
      preferences.endHour = hour;
      preferences.endCustomized = true;
    }
  }

  if (/\b(short|quick|brief|busy|little time|15 minute|20 minute|30 minute)\b/.test(text)) preferences.duration = "short";
  if (/\b(long|detailed|thorough|relaxed|full day|whole day)\b/.test(text)) preferences.duration = "full";
  if (/\b(later|delay|push back)\b/.test(text)) {
    preferences.startHour = Math.min(22, preferences.startHour + 1);
    preferences.startCustomized = true;
  }
  if (/\b(earlier|move up|start sooner)\b/.test(text)) {
    preferences.startHour = Math.max(5, preferences.startHour - 1);
    preferences.startCustomized = true;
  }
  if (/\b(study|school|exam|learn|revision)\b/.test(text)) preferences.focus = "study";
  if (/\b(work|project|deep work|career)\b/.test(text)) preferences.focus = "work";
  if (/\b(exercise|workout|gym|fitness|movement|walk)\b/.test(text)) preferences.include.push("movement");
  if (/\b(meditat|mindful|breath|calm)\b/.test(text)) preferences.include.push("reset");

  const activityPatterns = [
    ["yoga", "Yoga"], ["dance", "Dance"], ["sing(?:ing)?", "Singing"],
    ["swim(?:ming)?", "Swimming"], ["trek(?:king)?", "Trekking"],
    ["cycl(?:e|ing|ed)", "Cycling"], ["bik(?:e|ing)", "Biking"],
    ["run(?:ning)?", "Running"], ["walk(?:ing)?", "Walking"],
    ["stretch(?:ing)?", "Stretching"], ["meditat(?:e|ion|ing)", "Meditation"],
    ["read(?:ing)?", "Reading"], ["draw(?:ing)?", "Drawing"],
    ["paint(?:ing)?", "Painting"], ["music", "Music practice"],
    ["guitar", "Guitar practice"], ["basketball", "Basketball"],
    ["football", "Football"], ["badminton", "Badminton"], ["tennis", "Tennis"]
  ];
  const activityNames = new Map();
  preferences.activities.forEach((name) => {
    const rawName = String(name || "").trim();
    const knownMatch = activityPatterns.find(([pattern]) => new RegExp(`^${pattern}(?:\\s|[:\\d]|$)`, "i").test(rawName));
    const normalizedName = knownMatch ? knownMatch[1] : rawName;
    const key = normalizedName.toLowerCase();
    if (key && !activityNames.has(key)) activityNames.set(key, knownMatch ? knownMatch[1] : rawName);
  });
  activityPatterns.forEach(([pattern, label]) => {
    if (new RegExp(`\\b${pattern}\\b`, "i").test(text)) activityNames.set(label.toLowerCase(), label);
  });

  const customActivityMatch = text.match(/\b(?:add|include|put|fit|schedule|with|want(?:\s+to)?(?:\s+(?:do|practice))?|do|practice)\s+(.+?)(?:\s+(?:in|into|to)\s+(?:my\s+)?routine\b|$)/i);
  if (customActivityMatch?.[1]) {
    const customText = customActivityMatch[1]
      .replace(/\s+(?:from|between)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s+(?:to|and|-|until)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/i, "")
      .replace(/\s+(?:to|at|in)\s+(?:morning|afternoon|noon|evening|night|\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/i, "")
      .trim();
    const knownActivityCount = activityPatterns.reduce((count, [pattern]) => (
      new RegExp(`\\b${pattern}\\b`, "i").test(customText) ? count + 1 : count
    ), 0);
    const hasSeparators = /,|\band\b|&|\+/.test(customText);
    const startsWithKnownActivity = activityPatterns.some(([pattern]) => new RegExp(`^${pattern}(?:\\s|[:\\d]|$)`, "i").test(customText));
    if (startsWithKnownActivity || (knownActivityCount > 1 && !hasSeparators)) {
      preferences.activities = [...activityNames.values()];
    } else {
      customText
      .replace(/\b(?:a|an|some|activity|activities)\b/gi, "")
      .split(/\s*(?:,|\band\b|&|\+)\s*/i)
      .map((item) => item.trim())
      .filter((item) => item && item.length <= 40)
      .forEach((item) => activityNames.set(item.toLowerCase(), item.replace(/\b\w/g, (letter) => letter.toUpperCase())));
    }
  }
  preferences.activities = [...activityNames.values()]
    .filter((name) => !["movement", "reset", "school"].includes(String(name).toLowerCase()));
  const replacementMatch = text.match(/\b(?:replace|swap)\s+(.+?)\s+(?:with|by)\s+(.+?)(?:\s+in\s+(?:my\s+)?routine)?$/i);
  if (replacementMatch) {
    const oldName = replacementMatch[1].trim().toLowerCase();
    const newName = replacementMatch[2].trim()
      .replace(/\b(?:a|an|the|activity)\b/gi, "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
    const oldActivity = preferences.activities.find((name) => String(name).toLowerCase() === oldName)
      || preferences.activities.find((name) => String(name).toLowerCase().includes(oldName));
    if (oldActivity && newName) {
      const oldKey = String(oldActivity).toLowerCase();
      const newKey = newName.toLowerCase();
      const oldIndex = preferences.activities.findIndex((name) => String(name).toLowerCase() === oldKey);
      const oldSchedule = preferences.activitySchedules[oldKey] || {
        startHour: preferences.startHour + 6 + oldIndex,
        endHour: preferences.startHour + 7 + oldIndex
      };
      preferences.activities = preferences.activities.filter((name) => String(name).toLowerCase() !== oldKey);
      preferences.activities.push(newName);
      preferences.activitySchedules[newKey] = oldSchedule;
      delete preferences.activitySchedules[oldKey];
    }
  }
  const activityAdjustment = parseRoutineActivityAdjustment(inputText, preferences);
  if (activityAdjustment) {
    if (!preferences.activities.some((name) => String(name).toLowerCase() === activityAdjustment.activity.toLowerCase())) {
      preferences.activities.push(activityAdjustment.activity);
    }
    preferences.activitySchedules[activityAdjustment.activity.toLowerCase()] = {
      startHour: activityAdjustment.startHour,
      endHour: activityAdjustment.endHour
    };
  }
  let fixedBlock = parseFixedRoutineBlock(inputText);
  if (!fixedBlock && preferences.pendingFixedBlock && parseTaskTiming(inputText)) {
    const range = parseTaskTiming(inputText);
    const startDate = new Date(range.startAtMs);
    const endDate = new Date(range.endAtMs);
    fixedBlock = {
      label: preferences.pendingFixedBlock.label,
      startHour: startDate.getHours() + (startDate.getMinutes() / 60),
      endHour: endDate.getHours() + (endDate.getMinutes() / 60),
      needsTiming: false
    };
  }
  if (fixedBlock?.needsTiming) {
    preferences.pendingFixedBlock = { label: fixedBlock.label, needsTiming: true };
  } else if (fixedBlock) {
    const blockKey = fixedBlock.label.toLowerCase();
    preferences.fixedBlocks = preferences.fixedBlocks
      .filter((block) => String(block.label || "").toLowerCase() !== blockKey);
    if (!/^(?:school|class|classes)$/i.test(fixedBlock.label)) {
      preferences.fixedBlocks.push(fixedBlock);
    }
    preferences.pendingFixedBlock = null;
  }
  if (/\b(no|without|skip|remove|avoid)\s+(?:any\s+)?(exercise|workout|gym|movement|meditation|reset|breaks?|water|tasks?)\b/.test(text)) {
    const excluded = text.match(/\b(?:no|without|skip|remove|avoid)\s+(?:any\s+)?(exercise|workout|gym|movement|meditation|reset|breaks?|water|tasks?)\b/)?.[1];
    if (excluded) preferences.exclude.push(excluded.replace(/workout|gym/, "movement").replace(/meditation/, "reset").replace(/breaks?/, "break"));
  }

  preferences.include = [...new Set(preferences.include)];
  preferences.exclude = [...new Set(preferences.exclude)];
  return preferences;
}

function formatRoutineHour(hour, timeFormat = "12") {
  const totalMinutes = Math.round((((Number(hour) % 24) + 24) % 24) * 60);
  const normalizedHour = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  if (timeFormat === "24") return `${String(normalizedHour).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  const suffix = normalizedHour >= 12 ? "PM" : "AM";
  const displayHour = normalizedHour % 12 || 12;
  return `${displayHour}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

function lowerFirstAiVariantText(text) {
  const safeText = String(text || "").trim();
  if (!safeText) return "";
  return safeText.charAt(0).toLowerCase() + safeText.slice(1);
}

function stripLeadingStatusIcon(text) {
  return String(text || "").replace(/^\s*[^\w\s{]+(?:\s+)?/u, "").trim();
}

function getGeneratedMessagePayload(text) {
  let next = stripLeadingStatusIcon(text);
  next = next
    .replace(/^(?:mood\s+(?:logged|saved|recorded|noted|update|log)|checked\s+in|saved|noted|task\s+recorded|reminder\s+(?:set|scheduled|queued|added)|hydration\s+(?:recorded|update)|water\s+logged)\s*:\s*/i, "")
    .replace(/^(?:all\s+set|done|confirmed|locked\s+in)\s*[—:-]\s*/i, "")
    .trim();
  return next || stripLeadingStatusIcon(text);
}

function hasMeaningfulSentenceBody(text) {
  const value = stripLeadingStatusIcon(text)
    .replace(/\{[^}]+\}/g, "value")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim();
  return value.split(/\s+/).filter(Boolean).length >= 3;
}

function appendActionFollowUp(text, followUp) {
  const base = polishGeneratedMessage(text);
  const extra = polishGeneratedMessage(followUp);
  if (!base) return extra;
  if (!extra) return base;
  return `${base} ${extra}`;
}

function capitalizeSentenceStarts(text) {
  let next = String(text || "");
  next = next.replace(/(^|[.!?]\s+|<br>\s*|<\/?b>\s*)([a-z])/g, (match, prefix, letter) => `${prefix}${letter.toUpperCase()}`);
  next = next.replace(/(^|\s)(i)(?=\s|['’]|$)/g, (match, prefix) => `${prefix}I`);
  return next;
}

