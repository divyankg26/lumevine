async function respondToFriendRequest(requestEntry, action) {
  const user = auth.currentUser;
  const entry = typeof requestEntry === "object" && requestEntry ? requestEntry : null;
  const fromUid = typeof requestEntry === "string"
    ? requestEntry
    : String(entry?.fromUid || "");
  const source = typeof requestEntry === "string"
    ? "legacy"
    : String(entry?.source || "legacy");
  const requestId = typeof requestEntry === "string"
    ? fromUid
    : String(entry?.requestId || entry?.id || fromUid);

  if (!user?.uid || !fromUid) return false;
  const actionKey = `${source}:${requestId}`;
  if (friendRequestActionsInFlight.has(actionKey)) return false;
  const accepted = action === "accept";
  friendRequestActionsInFlight.set(actionKey, action);
  if (accepted) {
    friendRequestAcceptingUids.add(fromUid);
    renderCurrentFriends(currentFriendsRows);
  }
  const requestRow = Array.from(friendRequestsList?.querySelectorAll(".friend-row[data-request-key]") || [])
    .find((row) => row.dataset.requestKey === `${source}:${requestId}`);
  setFriendRequestRowBusy(requestRow, true, accepted ? "accept" : "decline");
  try {
    const requestRef = source === "queue"
      ? doc(db, "friendRequestsQueue", requestId)
      : source === "sentFeed"
        ? doc(db, "users", fromUid, "friendRequestsSent", requestId)
      : doc(db, "users", user.uid, "friendRequests", fromUid);
    let requestData = entry || {};
    if (source !== "sentFeed") {
      const requestSnap = await getDoc(requestRef);
      if (!requestSnap.exists()) {
        await loadFriendRequests(user.uid);
        return false;
      }
      requestData = requestSnap.data() || {};
    }

    if (accepted) {
      const currentFriendCount = await getActiveFriendCount(user.uid, user.email || "");
      if (currentFriendCount >= MAX_FRIENDS) {
        showToast(`Failed to accept. You have hit your friend list limit (${MAX_FRIENDS}).`);
        return false;
      }

      const senderEmailForLimitCheck = String(requestData.fromEmail || "").trim().toLowerCase();
      const senderFriendCount = await getActiveFriendCount(fromUid, senderEmailForLimitCheck);
      if (senderFriendCount >= MAX_FRIENDS) {
        let senderUsernameForLimit = getNormalizedUsernameIdentity(
          requestData.fromUsername || requestData?.fromProfile?.username || "",
          senderEmailForLimitCheck
        );
        if (!senderUsernameForLimit && senderEmailForLimitCheck) {
          senderUsernameForLimit = normalizeUsernameForLookup(await resolveUsernameFromDirectoryEmail(senderEmailForLimitCheck));
        }
        senderUsernameForLimit = normalizeUsernameForLookup(senderUsernameForLimit) || "friend";
        showToast(`Failed to accept. @${senderUsernameForLimit} has hit their friend list limit (${MAX_FRIENDS}).`);
        return false;
      }

      const userEmail = String(user.email || "").trim().toLowerCase();
      const resolvedMyUsername = normalizeUsernameForLookup(await resolveUsernameFromDirectoryEmail(userEmail));
      const myUsername = resolvedMyUsername
        || getSafeUsernameForAuthenticatedUser(user, accountName?.innerText || "", userEmail);
      const myDisplayName = normalizeDisplayNameValue(accountDisplayName?.innerText || "")
        || normalizeDisplayNameValue(user.displayName)
        || myUsername;
      const myProfileSnapshot = buildUserSocialProfileSnapshot(user);
      const friendEmail = String(requestData.fromEmail || "").trim().toLowerCase();
      const friendUsername = getNormalizedUsernameIdentity(
        requestData.fromUsername || requestData?.fromProfile?.username || requestData.fromName,
        friendEmail
      ) || await resolveUsernameFromDirectoryEmail(friendEmail)
        || getEmailLocalIdentity(friendEmail)
        || "friend";
      const friendDisplayName = normalizeDisplayNameValue(requestData.fromDisplayName)
        || normalizeDisplayNameValue(requestData?.fromProfile?.displayName)
        || normalizeDisplayNameValue(requestData.fromName)
        || friendUsername;
      const friendName = friendDisplayName;
      const senderProfileSnapshot = (requestData?.fromProfile && typeof requestData.fromProfile === "object")
        ? {
          ...requestData.fromProfile,
          uid: String(requestData.fromProfile.uid || fromUid || "").trim(),
          email: String(requestData.fromProfile.email || friendEmail || "").trim().toLowerCase(),
          username: getNormalizedUsernameIdentity(requestData.fromProfile.username || friendUsername, friendEmail) || friendUsername,
          displayName: normalizeDisplayNameValue(requestData.fromProfile.displayName) || friendDisplayName,
          name: getFriendDisplayName({
            displayName: requestData.fromProfile.displayName || friendDisplayName,
            uid: String(requestData.fromProfile.uid || fromUid || "").trim(),
            email: String(requestData.fromProfile.email || friendEmail || "").trim().toLowerCase(),
            name: String(requestData.fromProfile.name || friendName || "")
          }, "Friend")
        }
        : {
          uid: fromUid,
          email: friendEmail,
          username: friendUsername,
          displayName: friendDisplayName,
          name: friendName,
          metrics: {
            tasksToday: 0,
            waterToday: 0,
            sleepToday: 0,
            moodToday: "",
            gratitudeToday: 0,
            dailyChallengeCompletedToday: 0
          },
          generatedAtMs: Date.now()
        };

      await setDoc(doc(db, "users", user.uid, "friends", fromUid), {
        friendUid: fromUid,
        friendEmail,
        friendName,
        friendUsername,
        friendDisplayName,
        sharedProfile: senderProfileSnapshot,
        status: "accepted",
        since: serverTimestamp(),
        updatedAt: serverTimestamp()
      }, { merge: true });

      await setDoc(doc(db, "users", fromUid, "friends", user.uid), {
        friendUid: user.uid,
        friendEmail: String(user.email || "").trim().toLowerCase(),
        friendName: myDisplayName,
        friendUsername: myUsername,
        friendDisplayName: myDisplayName,
        sharedProfile: myProfileSnapshot,
        status: "accepted",
        since: serverTimestamp(),
        updatedAt: serverTimestamp()
      }, { merge: true }).catch(() => {});

      requestData.fromProfile = senderProfileSnapshot;
      requestData.toProfile = myProfileSnapshot;

      // Explicit accept re-opens this relationship after a previous unfriend block.
      await deleteDoc(doc(db, "users", user.uid, "friendUnfriended", fromUid)).catch(() => {});
      await deleteDoc(doc(db, "users", fromUid, "friendUnfriended", user.uid)).catch(() => {});
      await setDoc(doc(db, "users", user.uid, "friendUnfriended", fromUid), {
        status: "accepted",
        updatedAt: serverTimestamp()
      }, { merge: true }).catch(() => {});
      await setDoc(doc(db, "users", fromUid, "friendUnfriended", user.uid), {
        status: "accepted",
        updatedAt: serverTimestamp()
      }, { merge: true }).catch(() => {});
    }

    const senderEmail = String(requestData.fromEmail || "").trim().toLowerCase();
    const senderUsername = getNormalizedUsernameIdentity(
      requestData.fromUsername || requestData?.fromProfile?.username || requestData.fromName,
      senderEmail
    ) || getEmailLocalIdentity(senderEmail)
      || "friend";
    const senderDisplayName = normalizeDisplayNameValue(requestData.fromDisplayName)
      || normalizeDisplayNameValue(requestData?.fromProfile?.displayName)
      || normalizeDisplayNameValue(requestData.fromName)
      || senderUsername;
    const senderName = senderDisplayName;
    const recipientEmail = String(user.email || requestData.toEmail || "").trim().toLowerCase();
    const recipientCandidateUsername = normalizeUsernameForLookup(accountName?.innerText || requestData.toUsername || requestData.toName);
    const resolvedRecipientUsername = normalizeUsernameForLookup(await resolveUsernameFromDirectoryEmail(recipientEmail));
    const recipientUsername = resolvedRecipientUsername
      || getSafeUsernameForAuthenticatedUser(user, recipientCandidateUsername, recipientEmail);
    const recipientDisplayName = normalizeDisplayNameValue(accountDisplayName?.innerText || "")
      || normalizeDisplayNameValue(user.displayName)
      || normalizeDisplayNameValue(requestData.toDisplayName)
      || normalizeDisplayNameValue(requestData.toName)
      || recipientUsername;
    const recipientName = recipientDisplayName;
    const queueToUid = cleanTextValue(requestData.toUid || user.uid);
    const queueToEmail = cleanLowerTextValue(requestData.toEmail || recipientEmail);
    const queueMutablePayload = {
      fromUid,
      fromEmail: senderEmail,
      fromName: senderName,
      fromUsername: senderUsername,
      fromDisplayName: senderDisplayName,
      fromProfile: requestData.fromProfile || null,
      toUid: queueToUid,
      toEmail: queueToEmail,
      toName: recipientName,
      toUsername: recipientUsername,
      toDisplayName: recipientDisplayName,
      toProfile: requestData.toProfile || null,
      status: accepted ? "accepted" : "declined",
      respondedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedAtMs: Date.now(),
      requestNonce: cleanTextValue(requestData.requestNonce)
    };
    const queueIds = getFriendRequestQueueDocIds(fromUid, queueToUid, queueToEmail);
    try {
      await Promise.all(queueIds.map((queueId) => {
        return setDoc(doc(db, "friendRequestsQueue", queueId), {
          ...queueMutablePayload,
          queueId,
          targetKey: queueId.split("__").slice(1).join("__")
        }, { merge: true }).catch(() => {});
      }));
    } catch (err) {
      structuredLog('warn', 'friend.queue.update_failed', err?.message || String(err), {
        fromUid,
        queueToUid,
        queueToEmail
      });
    }

    await setDoc(requestRef, {
      status: accepted ? "accepted" : "declined",
      respondedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedAtMs: Date.now()
    }, { merge: true });

    await setDoc(doc(db, "users", user.uid, "friendRequestDecisions", fromUid), {
      fromUid,
      status: accepted ? "accepted" : "declined",
      respondedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedAtMs: Date.now()
    }, { merge: true }).catch(() => {});

    await setDoc(doc(db, "users", user.uid, "friendRequests", fromUid), {
      status: accepted ? "accepted" : "declined",
      respondedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedAtMs: Date.now()
    }, { merge: true }).catch(() => {});

    // Ensure sender-side sent doc reflects the terminal status via deterministic doc id.
    try {
      const senderToUid = cleanTextValue(queueToUid || requestData.toUid || user.uid);
      const senderToEmail = cleanLowerTextValue(queueToEmail || requestData.toEmail || recipientEmail);
      const senderSentDocId = senderToUid || (senderToEmail ? `email_${encodeURIComponent(senderToEmail)}` : "");
      if (senderSentDocId) {
        await setDoc(doc(db, "users", fromUid, "friendRequestsSent", senderSentDocId), {
          status: accepted ? "accepted" : "declined",
          respondedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedAtMs: Date.now()
        }, { merge: true }).catch(() => {});
      }
    } catch (_) {}

    // Ensure sender-side pending list clears regardless of sent doc ID strategy.
    const recipientEmailForSenderSync = recipientEmail;
    try {
      const senderSentSnap = await getDocs(collection(db, "users", fromUid, "friendRequestsSent"));
      const senderUpdates = [];
      senderSentSnap.docs.forEach((docSnap) => {
        const data = docSnap.data() || {};
        const toUidMatches = cleanTextValue(data.toUid) === user.uid;
        const toEmailMatches = recipientEmailForSenderSync && cleanLowerTextValue(data.toEmail) === recipientEmailForSenderSync;
        if (!toUidMatches && !toEmailMatches) return;

        senderUpdates.push(setDoc(docSnap.ref, {
          status: accepted ? "accepted" : "declined",
          respondedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedAtMs: Date.now()
        }, { merge: true }).catch(() => {}));
      });
      await Promise.all(senderUpdates);
    } catch (_) {}

    await loadFriendRequests(user.uid);
    await loadSentFriendRequests(user.uid);
    await loadFriendsInsights(user.uid);
    showToast(accepted ? "Friend request accepted." : "Friend request declined.");
    return true;
  } catch (err) {
    await loadFriendRequests(user.uid).catch(() => {});
    notifyFirestoreError(err);
    return false;
  } finally {
    friendRequestActionsInFlight.delete(actionKey);
    if (accepted) {
      friendRequestAcceptingUids.delete(fromUid);
      if (auth.currentUser?.uid === user.uid) {
        renderCurrentFriends(currentFriendsRows);
      }
    }
    const currentRequestRow = Array.from(friendRequestsList?.querySelectorAll(".friend-row[data-request-key]") || [])
      .find((row) => row.dataset.requestKey === `${source}:${requestId}`);
    setFriendRequestRowBusy(currentRequestRow || requestRow, false);
  }
}

// ---------- DASHBOARD JS ----------
const moodHistory=[],waterHistory=[],sleepHistory=[];
const moodEntryIds=[];
const moodDates=[];
const waterDates=[];
const sleepDates=[];
const musicSessionDates=[];
const musicSessionDayKeys = new Set();
const taskEntries=[];
let wellnessTaskCompletionCache = {
  dateKey: "",
  completedTaskIds: []
};
const gratitudeEntries=[];
const rescueEvents=[];
let activeCrashRescue = null;
const habitQuests=[];
const burnoutRecoveryPlan=[];
let burnoutPlanActive=false;
const burnoutRecoveryCompletedSteps=new Set();
const WELLNESS_ACTION_STATE_TTL_MS = 2 * 60 * 60 * 1000;
let activeCrashRescueExpiryTimeoutId = null;
let burnoutPlanExpiryTimeoutId = null;

const CRASH_RESCUE_PROTOCOLS = [
  {
    title: "Quick reset",
    focus: "Take a minute to pause, then choose one small next step.",
    steps: [
      "Take six slow breaths, making each exhale a little longer.",
      "Relax your shoulders and look away from the screen for a moment.",
      "Have a glass of water if you feel like one.",
      "Choose one small thing you can finish in ten minutes.",
      "Check in with yourself again when you’re ready."
    ]
  },
  {
    title: "Clear your head",
    focus: "Notice what’s around you and pick one thing you can do next.",
    steps: [
      "Notice five things you can see and three things you can feel.",
      "Take a slow breath and let your shoulders drop.",
      "Write down one thing you’d like to get done next.",
      "Spend a few minutes getting started on it.",
      "Pause and see how you’re feeling."
    ]
  },
  {
    title: "A gentler pace",
    focus: "Make the next step small enough to feel manageable.",
    steps: [
      "Get comfortable and take three unhurried breaths.",
      "If you haven’t eaten or had a drink in a while, grab something simple.",
      "Pick a task and make the first step take two minutes or less.",
      "Give it a few minutes; it doesn’t need to be perfect.",
      "Take a break and check in with yourself."
    ]
  },
  {
    title: "When it feels like a lot",
    focus: "Get everything out of your head, then choose just one thing.",
    steps: [
      "Write down what’s been taking up your attention.",
      "Pick one item you’d like to make a little progress on today.",
      "Leave the rest for later; you don’t have to solve everything now.",
      "Spend a few minutes on the one you picked.",
      "Pause and see what would feel useful next."
    ]
  },
  {
    title: "Take a pause",
    focus: "Give yourself a little space before responding or deciding.",
    steps: [
      "If you can, step away from what’s frustrating you for a moment.",
      "Take six steady breaths at a pace that feels comfortable.",
      "Think about what would help keep the situation from getting harder.",
      "Get a drink, take a short walk, or tidy one small thing.",
      "When you’re ready, decide what you want to do next."
    ]
  },
  {
    title: "One small win",
    focus: "Do one small thing to make the day feel a bit more manageable.",
    steps: [
      "Clear one small spot or close a tab you don’t need.",
      "Take a few slow breaths and get comfortable.",
      "Choose one task you can finish or make progress on quickly.",
      "Give it a few minutes, then stop if you need to.",
      "Take a moment to notice that you got started."
    ]
  }
];

const BURNOUT_RADAR_PLAN_POOLS = {
  high: [
    {
      focus: "Make room to recover",
      reason: "Your recent check-ins suggest a gentler pace may feel supportive.",
      steps: [
        "If it feels useful, pause adding tasks and choose just one thing to finish or set aside.",
        "Take a screen break for a few minutes, stretch, or simply look away from your device.",
        "Choose one small action that could make the rest of the day feel easier.",
        "Consider moving one optional task to another time."
      ]
    },
    {
      focus: "Take things one step at a time",
      reason: "A little more breathing room may help you find a comfortable pace.",
      steps: [
        "If you want, choose one task that feels most useful to focus on.",
        "Give yourself permission to leave optional tasks for later.",
        "Try a brief pause, a few comfortable breaths, or a change of scene if that suits you.",
        "Jot down anything you would like to return to another time."
      ]
    },
    {
      focus: "Keep the next step small",
      reason: "Your recent activity looks full; a smaller next step may feel more manageable.",
      steps: [
        "Break one bigger task into a short first step.",
        "Consider rescheduling one thing that does not need attention today.",
        "Take a short walk, stretch, or screen break if that sounds helpful.",
        "Make a quick note of what is done and what can wait."
      ]
    }
  ],
  moderate: [
    {
      focus: "Make today a little lighter",
      reason: "Your check-ins suggest that a simpler plan may help you keep a comfortable rhythm.",
      steps: [
        "Choose one useful task and make its first step smaller.",
        "Take a short movement or screen break before your next task.",
        "Consider moving one non-urgent item to another time.",
        "Note what you finished and what you can pick up later."
      ]
    },
    {
      focus: "Choose a finishable step",
      reason: "A clear, manageable next step may feel better than adding more to your plate.",
      steps: [
        "Pick one task you would like to make progress on.",
        "Try a short focus block with a clear stopping point.",
        "Choose a small enjoyable activity or contact someone supportive if that feels useful.",
        "Consider saving one less-urgent task for later."
      ]
    },
    {
      focus: "Give one thing your attention",
      reason: "Focusing on one thing at a time may help make the day feel less busy.",
      steps: [
        "Close or set aside one tab or app you do not need right now.",
        "Group a few small tasks into one brief block, if helpful.",
        "Take a moment to stretch or settle before continuing.",
        "Choose what comes next when you are ready."
      ]
    }
  ],
  low: [
    {
      focus: "Keep steady",
      reason: "Your recent check-ins look steady. A simple, repeatable pace can help you keep that balance.",
      steps: [
        "Keep working in one-task blocks instead of multitasking.",
        "Take a short screen break before fatigue builds.",
        "Close the day with a simple done/waiting list."
      ]
    },
    {
      focus: "Maintain buffer",
      reason: "Your recent check-ins suggest you may have room to keep a comfortable rhythm.",
      steps: [
        "Finish one useful task before adding another.",
        "Take a comfortable movement or screen break between work blocks, if useful.",
        "Leave one small recovery gap before bedtime."
      ]
    },
    {
      focus: "Protect momentum",
      reason: "Your signals look stable. Keep the plan repeatable and calm.",
      steps: [
        "Do one visible task in a single focused block.",
        "Check in with your energy and move or pause non-urgent work if needed.",
        "End with one clear next step for tomorrow."
      ]
    }
  ]
};

const BURNOUT_RECOVERY_FALLBACK_PLANS = [
  {
    label: "reset and simplify",
    steps: [
      "Choose one priority task and cut it in half.",
      "Take a 3-minute no-screen reset: breathe slow, drop shoulders.",
      "Close the loop with a done/waiting/tomorrow note."
    ]
  },
  {
    label: "ground and move",
    steps: [
      "Notice whether you need rest, a quieter space, or support before adding another task.",
      "If comfortable and accessible, try a short walk, stretch, or another gentle movement.",
      "Choose one small next step or decide that a task can wait."
    ]
  },
  {
    label: "focus and finish",
    steps: [
      "Set a 15-minute timer and work on one single task.",
      "Clear one small distraction (tab, notification, or message).",
      "End with one clear next step for later today."
    ]
  },
  {
    label: "lower pressure",
    steps: [
      "Remove one non-urgent task from today.",
      "If it feels comfortable, take a few slow breaths; stop if focusing on breathing feels worse.",
      "Do one tiny win and stop when it is done."
    ]
  }
];

const aiRecentPrompts=[];
const aiRecentResponseSignatures=[];
const aiVariantHistory = new Map();
const aiSessionState = {
  lastIntent: "",
  lastAdvice: [],
  boredGameNumber: null,
  userEmotion: "",
  userEmotionDetailed: "neutral",
  lastUserMessage: "",
  awaitingCheckIn: false,
  turnCount: 0,
  userFacts: {
    name: "",
    goal: "",
    likes: [],
    dislikes: []
  },
  lastSnapshot: null,
  lastAssistantQuestion: "",
  conversationSummary: "",
  topicHistory: [],
  memoryPairs: []
};
const aiUserProfile = {
  preferredNames: [],
  goals: [],
  recurringStruggles: [],
  preferences: [],
  interests: [],
  lifeContext: [],
  rememberedFacts: [],
  progressNotes: [],
  lastTopics: [],
  updatedAt: ""
};

const AI_PROFILE_VERSION = 4;
const AI_PROFILE_FIELDS = [
  "preferredNames",
  "goals",
  "recurringStruggles",
  "preferences",
  "interests",
  "lifeContext",
  "rememberedFacts",
  "progressNotes",
  "lastTopics"
];
const AI_PROFILE_ITEM_LIMITS = {
  preferredNames: 1,
  goals: 24,
  recurringStruggles: 24,
  preferences: 24,
  interests: 24,
  lifeContext: 24,
  rememberedFacts: 30,
  progressNotes: 30,
  lastTopics: 12
};

function normalizeAiProfileValue(value) {
  const normalized = String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?]+$/, "");
  const firstCharacter = Array.from(normalized)[0];
  return firstCharacter
    ? `${firstCharacter.toUpperCase()}${normalized.slice(firstCharacter.length)}`
    : "";
}

function addAiProfileItem(list, value, limit = 24) {
  const normalized = normalizeAiProfileValue(value);
  if (!normalized || normalized.length < 3) return;
  const existingIndex = list.findIndex((entry) => entry.toLowerCase() === normalized.toLowerCase());
  if (existingIndex >= 0) list.splice(existingIndex, 1);
  list.push(normalized.slice(0, 180));
  while (list.length > limit) list.shift();
}

function updateAiUserProfile(inputText) {
  const rawText = String(inputText || "").replace(/\s+/g, " ").trim();
  const rememberMatch = rawText.match(/^(?:please\s+)?remember(?:\s+that)?\s*[:,-]?\s*(.+)$/i);
  const text = String(rememberMatch?.[1] || rawText).trim();
  const lower = text.toLowerCase();
  if (!text || (!rememberMatch && /^(?:what|who|when|where|why|how|can you|could you|do you|did you|tell me|show me)\b/i.test(text))) return;
  const isCorrection = /^(?:actually|correction|to clarify|update)\b/i.test(text);
  let capturedProfileDetail = false;

  const nameMatch = text.match(/(?:my name is|call me|you can call me|please call me|i am called|i'm called|i go by|my preferred name is|i prefer to be called)\s+(.+)/i);
  const preferredName = normalizeAiProfileValue(nameMatch?.[1])
    .replace(/\s+(?:from now on|please|instead)$/i, "")
    .replace(/[,;:]+$/, "")
    .trim();
  if (nameMatch && isValidLearnedName(preferredName)) {
    if (isCorrection || aiUserProfile.preferredNames.length) aiUserProfile.preferredNames.length = 0;
    addAiProfileItem(aiUserProfile.preferredNames, preferredName, AI_PROFILE_ITEM_LIMITS.preferredNames);
    capturedProfileDetail = true;
  }

  const goalMatch = text.match(/(?:my goal is(?: to)?|i want to|i'm trying to|i am trying to|i plan to|i'd like to)\s+(.+)/i);
  if (isCorrection && goalMatch) aiUserProfile.goals.length = 0;
  if (goalMatch?.[1] && goalMatch[1].length < 180) {
    addAiProfileItem(aiUserProfile.goals, goalMatch[1]);
    capturedProfileDetail = true;
  }

  const struggleMatch = text.match(/(?:i keep|i often|i struggle (?:to|with)|i'm struggling (?:to|with)|i am struggling (?:to|with)|i can't stick to|i cannot stick to|i missed|i keep missing)\s+(.+)/i);
  if (isCorrection && struggleMatch) aiUserProfile.recurringStruggles.length = 0;
  if (struggleMatch?.[1] && struggleMatch[1].length < 180) {
    addAiProfileItem(aiUserProfile.recurringStruggles, text);
    capturedProfileDetail = true;
  }

  const preferenceMatch = text.match(/(?:i like|i love|i prefer(?! to be called)|i don't like|i do not like|i hate)\s+(.+)/i);
  if (isCorrection && preferenceMatch) aiUserProfile.preferences.length = 0;
  if (preferenceMatch?.[1] && preferenceMatch[1].length < 160) {
    addAiProfileItem(aiUserProfile.preferences, preferenceMatch[1]);
    capturedProfileDetail = true;
  }

  const interestMatch = text.match(/(?:i enjoy|i'm interested in|i am interested in|i'm into|i am into|my hobbies include)\s+(.+)/i);
  if (isCorrection && interestMatch) aiUserProfile.interests.length = 0;
  if (interestMatch?.[1] && interestMatch[1].length < 180) {
    addAiProfileItem(aiUserProfile.interests, interestMatch[1]);
    capturedProfileDetail = true;
  }

  const lifeContextMatch = text.match(/(?:(?:i am|i'm) (?:a student|a parent|a caregiver|a teacher|a nurse|a developer|a freelancer)|i work (?:nights|days|full time|part time)|i study|my schedule is)\b[\s\S]*/i);
  if (isCorrection && lifeContextMatch) aiUserProfile.lifeContext.length = 0;
  if (lifeContextMatch && text.length < 180) {
    addAiProfileItem(aiUserProfile.lifeContext, text);
    capturedProfileDetail = true;
  }

  if (rememberMatch && !capturedProfileDetail) {
    if (isCorrection) aiUserProfile.rememberedFacts.length = 0;
    addAiProfileItem(aiUserProfile.rememberedFacts, text, AI_PROFILE_ITEM_LIMITS.rememberedFacts);
    capturedProfileDetail = true;
  }

  if (/\b(?:managed|improved|better|progress|succeeded|completed|stuck with|did it)\b/.test(lower)) {
    addAiProfileItem(aiUserProfile.progressNotes, text, AI_PROFILE_ITEM_LIMITS.progressNotes);
    capturedProfileDetail = true;
  }

  const topic = classifyIntent(text)?.key;
  if (topic && topic !== "fallback") addAiProfileItem(aiUserProfile.lastTopics, topic, AI_PROFILE_ITEM_LIMITS.lastTopics);
  if (capturedProfileDetail || (topic && topic !== "fallback")) {
    aiUserProfile.updatedAt = getServerNowDate().toISOString();
  }
}

function resetAiUserProfile() {
  AI_PROFILE_FIELDS.forEach((key) => {
    aiUserProfile[key].length = 0;
  });
  aiUserProfile.updatedAt = "";
}

async function saveAiUserProfile(userId) {
  if (!userId) return false;
  try {
    const profile = Object.fromEntries(
      AI_PROFILE_FIELDS.map((key) => [key, [...aiUserProfile[key]]])
    );
    await setDoc(doc(db, "users", userId, "settings", "aiMemory"), {
      profileVersion: AI_PROFILE_VERSION,
      profile,
      ...profile,
      updatedAt: serverTimestamp()
    }, { merge: true });
    return true;
  } catch (err) {
    structuredLog("warn", "ai.memory.save", err?.message || String(err), { userId });
    return false;
  }
}

function loadAiUserProfile(data = {}) {
  resetAiUserProfile();
  const profile = data?.profile && typeof data.profile === "object" ? data.profile : data;
  AI_PROFILE_FIELDS.forEach((key) => {
    const values = Array.isArray(profile?.[key]) ? profile[key] : [];
    values.forEach((value) => addAiProfileItem(aiUserProfile[key], value, AI_PROFILE_ITEM_LIMITS[key]));
  });
  const updatedAt = data?.updatedAt;
  aiUserProfile.updatedAt = updatedAt?.toDate?.()?.toISOString?.()
    || (typeof updatedAt === "string" ? updatedAt : "");
}

function getAiProfileContext() {
  const parts = [];
  if (aiUserProfile.preferredNames.length) parts.push(`preferred name: ${aiUserProfile.preferredNames[aiUserProfile.preferredNames.length - 1]}`);
  if (aiUserProfile.goals.length) parts.push(`goals: ${aiUserProfile.goals.slice(-3).join("; ")}`);
  if (aiUserProfile.recurringStruggles.length) parts.push(`recurring difficulties: ${aiUserProfile.recurringStruggles.slice(-3).join("; ")}`);
  if (aiUserProfile.preferences.length) parts.push(`preferences: ${aiUserProfile.preferences.slice(-3).join("; ")}`);
  if (aiUserProfile.interests.length) parts.push(`interests: ${aiUserProfile.interests.slice(-3).join("; ")}`);
  if (aiUserProfile.lifeContext.length) parts.push(`life context: ${aiUserProfile.lifeContext.slice(-3).join("; ")}`);
  if (aiUserProfile.rememberedFacts.length) parts.push(`explicitly remembered facts: ${aiUserProfile.rememberedFacts.slice(-3).join("; ")}`);
  if (aiUserProfile.progressNotes.length) parts.push(`recent progress: ${aiUserProfile.progressNotes.slice(-3).join("; ")}`);
  return parts.join(" | ");
}

function getAiUserProfileSnapshot() {
  return Object.fromEntries(
    AI_PROFILE_FIELDS.map((key) => [key, [...aiUserProfile[key]]])
  );
}

function rephraseAiProfileValueForUser(value) {
  const addressedToUser = String(value || "").replace(
    /(^|[.!?;]\s*)(I\s+am|I’m|I'm|Im|I\s+have|I’ve|I've|Ive|I\s+had|I\s+will|I’ll|I'll|Ill|I\s+can(?:not)?|I\s+can't|I\s+cannot|I\s+don't|I\s+do\s+not|I\s+like|I\s+love|I\s+prefer|I\s+enjoy|I\s+work|I\s+study|I\s+live|I\s+want|I\s+need|I\s+keep|I\s+often|I\s+struggle(?:\s+to|\s+with)?|I\s+missed|I\s+managed|I\s+improved|I\s+completed|I\s+succeeded)\b/gi,
    (match, boundary, phrase) => {
      const normalized = phrase.toLowerCase().replace(/[’']/g, "'");
      const replacements = {
        "i am": "You are",
        "i'm": "You're",
        im: "You're",
        "i have": "You have",
        "i've": "You've",
        ive: "You've",
        "i had": "You had",
        "i will": "You will",
        "i'll": "You'll",
        ill: "You'll",
        "i can": "You can",
        "i cannot": "You cannot",
        "i can't": "You can't",
        "i don't": "You don't",
        "i do not": "You do not",
        "i like": "You like",
        "i love": "You love",
        "i prefer": "You prefer",
        "i enjoy": "You enjoy",
        "i work": "You work",
        "i study": "You study",
        "i live": "You live",
        "i want": "You want",
        "i need": "You need",
        "i keep": "You keep",
        "i often": "You often",
        "i struggle": "You struggle",
        "i struggle to": "You struggle to",
        "i struggle with": "You struggle with",
        "i missed": "You missed",
        "i managed": "You managed",
        "i improved": "You improved",
        "i completed": "You completed",
        "i succeeded": "You succeeded"
      };
      return `${boundary}${replacements[normalized] || phrase}`;
    }
  );
  return addressedToUser.replace(/\bmy\b/gi, (pronoun) =>
    pronoun[0] === pronoun[0].toUpperCase() ? "Your" : "your"
  );
}

function buildAiUserProfileSummary(user) {
  const sections = [
    ["Preferred name", aiUserProfile.preferredNames],
    ["Goals", aiUserProfile.goals],
    ["Challenges you’ve mentioned", aiUserProfile.recurringStruggles],
    ["Preferences", aiUserProfile.preferences],
    ["Interests", aiUserProfile.interests],
    ["Useful context", aiUserProfile.lifeContext],
    ["Other details you asked me to remember", aiUserProfile.rememberedFacts],
    ["Progress you’ve shared", aiUserProfile.progressNotes],
    ["Recent conversation topics", aiUserProfile.lastTopics.map((topic) => topic.replaceAll("-", " "))]
  ].filter(([, values]) => values.length);
  const displayName = getPreferredAiDisplayName(user);
  if (displayName && !aiUserProfile.preferredNames.length) sections.unshift(["Name", [displayName]]);

  if (!sections.length) {
    return "I don’t have much personal context saved yet. As you share your goals, preferences, interests, routines, or challenges, I can remember the useful details and tailor suggestions to you.";
  }

  const list = sections.map(([label, values]) =>
    `<li><strong>${escapeHtml(label)}:</strong> ${values.map((value) => escapeHtml(rephraseAiProfileValueForUser(value))).join("; ")}</li>`
  ).join("");
  return `Here’s what I currently remember from what you’ve shared:<ul>${list}</ul><p>This is a summary of saved conversation details, not assumptions about you. If something is outdated, start your correction with “Actually…”. Clear removes conversation history and resets chat context, but keeps this saved AI memory.</p>`;
}

function openAiProfileEditor() {
  if (!auth.currentUser) {
    showToast("Sign in to edit your saved AI memory.");
    return;
  }
  if (!aiProfileEditorModal) return;
  aiProfileEditorModal.querySelectorAll("[data-ai-profile-field]").forEach((input) => {
    const field = input.dataset.aiProfileField;
    input.value = Array.isArray(aiUserProfile[field]) ? aiUserProfile[field].join("\n") : "";
  });
  aiProfileEditorModal.style.display = "flex";
  aiProfileEditorModal.setAttribute("aria-hidden", "false");
  aiProfileEditorModal.querySelector("[data-ai-profile-field]")?.focus();
}

function closeAiProfileEditor() {
  if (!aiProfileEditorModal) return;
  aiProfileEditorModal.style.display = "none";
  aiProfileEditorModal.setAttribute("aria-hidden", "true");
}

async function saveAiProfileEdits() {
  const user = auth.currentUser;
  if (!user || !aiProfileEditorModal) {
    showToast("Sign in to edit your saved AI memory.");
    return;
  }

  const inputs = [...aiProfileEditorModal.querySelectorAll("[data-ai-profile-field]")];
  const editedValues = Object.fromEntries(inputs.map((input) => [
    input.dataset.aiProfileField,
    input.value.split(/\r?\n/).map((value) => value.trim()).filter(Boolean)
  ]));
  if ((editedValues.preferredNames || []).length > AI_PROFILE_ITEM_LIMITS.preferredNames) {
    showToast("Enter one preferred name, or leave it blank to remove it.");
    return;
  }

  const previousProfile = getAiUserProfileSnapshot();
  AI_PROFILE_FIELDS.forEach((field) => {
    aiUserProfile[field].length = 0;
    (editedValues[field] || []).forEach((value) => {
      addAiProfileItem(aiUserProfile[field], value, AI_PROFILE_ITEM_LIMITS[field]);
    });
  });
  aiUserProfile.updatedAt = getServerNowDate().toISOString();
  if (aiProfileEditorSaveBtn) aiProfileEditorSaveBtn.disabled = true;
  const saved = await saveAiUserProfile(user.uid);
  if (aiProfileEditorSaveBtn) aiProfileEditorSaveBtn.disabled = false;
  if (!saved) {
    loadAiUserProfile({ profile: previousProfile });
    showToast("Your memory edits could not be saved. Check your connection and try again.");
    return;
  }

  showToast("AI memory saved. You can continue editing or close when you’re done.");
}

function isAiUserProfileQuestion(inputText) {
  return /\bwhat\s+(?:do|did)\s+you\s+(?:know|remember)\s+about\s+me\b|\bwhat\s+have\s+you\s+learned\s+about\s+me\b|\bwhat\s+can\s+you\s+tell\s+me\s+about\s+myself\b|\bshow\s+me\s+my\s+profile\b/i
    .test(String(inputText || ""));
}

function getAiUserProfileQuestionCategory(inputText) {
  const text = String(inputText || "").trim();
  if (!/\b(?:what|who|which|tell me|show me|remind me|recall|remember|do i|am i|have i|did i|can you)\b/i.test(text)) return null;

  const categories = [
    {
      keys: ["preferredNames"],
      label: "preferred name",
      responseLabel: "name",
      matches: /\b(?:name|preferred name|what to call me)\b/i
    },
    {
      keys: ["goals"],
      label: "goal",
      responseLabel: "goals",
      matches: /\b(?:goals?|ambitions?|aspirations?|dreams?)\b|\bwhat\s+(?:do|would|did)\s+i\s+(?:want|hope|plan|wish)\s+to\s+(?:become|achieve|accomplish|do)\b|\bwhat\s+do\s+i\s+want\s+(?:in|from)\s+(?:my\s+)?life\b|\bwhat\s+am\s+i\s+(?:working|aiming|trying)\s+(?:towards?|for|to\s+achieve)\b/i
    },
    {
      keys: ["recurringStruggles"],
      label: "challenges",
      responseLabel: "challenges",
      matches: /\b(?:challenges?|difficulties|struggles?|obstacles?|what(?:'s|\s+is)\s+hard\s+for\s+me|what\s+do\s+i\s+struggle\s+with)\b/i
    },
    {
      keys: ["interests", "preferences"],
      label: "interests or preferences",
      responseLabel: "interests and preferences",
      matches: /\b(?:interests?|hobbies|what\s+am\s+i\s+interested\s+in|what\s+am\s+i\s+into|what\s+do\s+i\s+enjoy(?:\s+doing)?|what\s+do\s+i\s+like\s+doing)\b/i
    },
    {
      keys: ["preferences"],
      label: "preferences",
      responseLabel: "preferences",
      matches: /\bpreferences?\b|\bwhat\s+do\s+i\s+(?:like|love|prefer|dislike|hate)\b/i
    },
    {
      keys: ["lifeContext"],
      label: "useful context",
      responseLabel: "useful context",
      matches: /\b(?:context|schedule|work|study|studies|family|background|living situation)\b|\bwhat\s+do\s+you\s+know\s+about\s+my\s+(?:life|work|schedule|studies|family)\b/i
    },
    {
      keys: ["rememberedFacts"],
      label: "details you asked me to remember",
      responseLabel: "details you asked me to remember",
      matches: /\b(?:remembered facts?|details? you (?:asked|told) me to remember|(?:what\s+did\s+i|what\s+do\s+you\s+know\s+about\s+what\s+i)\s+ask(?:ed)?\s+you\s+to\s+remember)\b/i
    },
    {
      keys: ["progressNotes"],
      label: "progress",
      responseLabel: "progress",
      matches: /\b(?:progress|accomplishments?|successes|what\s+have\s+i\s+(?:achieved|accomplished|completed|improved))\b/i
    },
    {
      keys: ["lastTopics"],
      label: "recent conversation topics",
      responseLabel: "recent conversation topics",
      matches: /\b(?:topics?|conversations?|what\s+have\s+we\s+(?:talked|discussed)\s+about)\b/i
    }
  ];
  return categories.find((category) => category.matches.test(text)) || null;
}

function buildAiUserProfileCategoryAnswer(category, user) {
  const values = [...new Set(category.keys.flatMap((key) => aiUserProfile[key] || []))];
  if (category.keys.includes("preferredNames") && !values.length) {
    const displayName = getPreferredAiDisplayName(user);
    if (displayName) values.push(displayName);
  }
  if (category.keys.includes("lastTopics")) {
    values.forEach((value, index) => {
      values[index] = value.replaceAll("-", " ");
    });
  }
  if (!values.length) {
    return `I don’t have any ${category.label} saved yet. You can tell me about it, or add it in Account → Personalization → Edit AI Memory.`;
  }
  const label = category.responseLabel;
  const details = values.map((value) => `<li>${escapeHtml(rephraseAiProfileValueForUser(value))}</li>`).join("");
  return `Here’s what I currently have saved about your ${label}:<ul>${details}</ul>`;
}

function isProfileDetailRelevantToMessage(value, message) {
  const detail = normalizeLocalIntentText(value);
  const normalizedMessage = normalizeLocalIntentText(message);
  if (!detail || !normalizedMessage) return false;
  if (normalizedMessage.includes(detail)) return true;
  const detailWords = detail.split(/\s+/).filter((word) => word.length >= 4);
  return detailWords.some((word) => new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(normalizedMessage));
}

function addLongTermMemoryToResponse(inputText, response, isHtml, previousProfile = null) {
  const text = String(inputText || "").toLowerCase();
  if (["routine-missed", "local-model"].includes(aiSessionState.lastIntent)) return { response, isHtml };
  const hasProgress = /\b(?:managed|improved|better|progress|succeeded|completed|stuck with|did it)\b/.test(text);
  const hasDifficulty = /\b(?:miss(?:ed|ing)?|failed|failing|struggle|hard|difficult|can't stick|cannot stick)\b/.test(text);
  const asksForSuggestion = /\b(?:advice|plan|routine|help|should|how|suggest|recommend|idea|what can i)\b/.test(text);
  if (!asksForSuggestion && !hasProgress && !hasDifficulty) {
    return { response, isHtml };
  }

  let memoryLine = "";
  const previousStruggles = previousProfile?.recurringStruggles || [];
  const currentInput = normalizeAiProfileValue(inputText).toLowerCase();
  const latestStruggle = aiUserProfile.recurringStruggles.find((item) => item.toLowerCase() === currentInput)
    || [...previousStruggles].reverse().find((item) => isProfileDetailRelevantToMessage(item, inputText))
    || [...aiUserProfile.recurringStruggles].reverse().find((item) => isProfileDetailRelevantToMessage(item, inputText));
  const latestGoal = aiUserProfile.goals[aiUserProfile.goals.length - 1];
  const latestPreference = aiUserProfile.preferences[aiUserProfile.preferences.length - 1];
  const latestInterest = aiUserProfile.interests[aiUserProfile.interests.length - 1];
  const latestLifeContext = aiUserProfile.lifeContext[aiUserProfile.lifeContext.length - 1];
  const latestProgress = aiUserProfile.progressNotes[aiUserProfile.progressNotes.length - 1];
  if (
    hasProgress
    && previousStruggles.some((item) => isProfileDetailRelevantToMessage(item, inputText))
    && latestProgress
    && isProfileDetailRelevantToMessage(latestProgress, inputText)
  ) {
    memoryLine = `You’ve mentioned “${latestStruggle}” before, and you’ve now shared “${latestProgress}.” That’s meaningful progress; let’s build on what worked.`;
  } else if (hasDifficulty && latestStruggle && isProfileDetailRelevantToMessage(latestStruggle, inputText)) {
    const alreadyKnown = previousStruggles.some((item) => item.toLowerCase() === latestStruggle.toLowerCase());
    memoryLine = alreadyKnown
      ? `You’ve mentioned “${latestStruggle}” before, so I’ll keep this next step small and realistic.`
      : `You mentioned “${latestStruggle},” so I’ll keep this next step small and realistic.`;
  } else if (asksForSuggestion && latestGoal && isProfileDetailRelevantToMessage(latestGoal, inputText)) {
    memoryLine = `Since you’re working toward “${latestGoal},” I’ll shape this suggestion around that goal.`;
  } else if (asksForSuggestion && latestPreference && isProfileDetailRelevantToMessage(latestPreference, inputText)) {
    memoryLine = `I’ll keep your preference for “${latestPreference}” in mind while suggesting a next step.`;
  } else if (asksForSuggestion && latestInterest && isProfileDetailRelevantToMessage(latestInterest, inputText)) {
    memoryLine = `Since you enjoy “${latestInterest},” I’ll use that as a starting point for this suggestion.`;
  } else if (asksForSuggestion && latestLifeContext && isProfileDetailRelevantToMessage(latestLifeContext, inputText)) {
    memoryLine = `I’ll take your schedule and circumstances (“${latestLifeContext}”) into account as I suggest a next step.`;
  } else if (
    asksForSuggestion
    && aiUserProfile.rememberedFacts.some((fact) => isProfileDetailRelevantToMessage(fact, inputText))
  ) {
    const rememberedFact = [...aiUserProfile.rememberedFacts].reverse()
      .find((fact) => isProfileDetailRelevantToMessage(fact, inputText));
    if (rememberedFact) memoryLine = `I’ll keep in mind what you asked me to remember: “${rememberedFact}.”`;
  }
  if (!memoryLine || String(response || "").includes(memoryLine)) return { response, isHtml };
  return {
    response: isHtml
      ? `<p>${escapeHtml(memoryLine)}</p>${response}`
      : `${memoryLine}\n\n${response}`,
    isHtml
  };
}
const AI_MODE_PRESETS = {
  balanced: { depth: 2, style: "balanced" },
  coach: { depth: 3, style: "coach" },
  strict: { depth: 3, style: "strict" },
  creative: { depth: 3, style: "creative" },
  ultra: { depth: 4, style: "ultra" }
};
let aiReasoningMode = "ultra";
const AI_CASUAL_MODE = false;
const AI_CLARIFY_INTENT_THRESHOLD = 0.68;
const AI_COMMAND_HELP_LINE = "I can help with logging tasks, water, mood, sleep, reminders, and quick account actions.";
const AI_RESPONSE_VARIANT_MIN = 100;
const AI_RESPONSE_VARIANT_MAX = 150;
const AI_RESPONSE_REPEAT_HISTORY_LIMIT = 120;
const AI_RESPONSE_SIGNATURE_HISTORY_LIMIT = 150;
const AI_RESPONSE_SIGNATURE_COMPARE_WINDOW = 80;
const challengeDates=[];
let dailyChallengeCompleted=false;
let currentChallengeText="";
let currentChallengeDateKey="";
let challengeWatcherInterval=null;
let friendInsightsWatcherIntervalId = null;
let friendRealtimeUnsubscribers = [];
let friendRealtimeRefreshTimerId = null;
let friendRealtimeRefreshInFlight = false;
let friendRealtimeRefreshQueued = false;
let seenFriendRequestKeys = new Set();
let acknowledgeFriendRequestsOnNextRender = false;
let seenFriendRequestKeysLoadedForUid = "";
let seenFriendRequestKeysLoadingForUid = "";
let seenFriendRequestKeysLoadPromise = null;
let dailyChallengeResetTimeoutId = null;
let weeklyGraphResetTimeoutId = null;
let weeklyGraphCountdownIntervalId = null;
let startupResetCountdownIntervalId = null;
let insightsPersistTimer=null;
let waterGoalResetTimeoutId = null;
let sleepDailyResetTimeoutId = null;
let moodDailyResetTimeoutId = null;
let insightMetricIndex = 0;
let questDateKey = "";
const HABIT_QUEST_XP_TARGET = 100;
const HABIT_QUEST_XP_REWARD = 25;
const HABIT_QUEST_XP_MAX = HABIT_QUEST_XP_TARGET + HABIT_QUEST_XP_REWARD;
let questXp = 0;
let questRecoveryBonusDateKey = "";
let questRecoveryBonusClaimed = false;
let questRecoveryBonusAwardInFlight = false;
let questShieldLastUsedDateKey = "";
let burnoutRadarWarningActive = false;
let burnoutRadarDataReady = false;
let burnoutRadarCalculatedDateKey = "";
let questShieldAvailable = false;
let questStreakCount = 0;
let questLastStreakDateKey = "";
let questWeekStartKey = "";
let weeklyQuestUsedIds = [];
let questCompletedDateKeys = [];
let dailyQuestResetTimeoutId = null;
let dailySystemResetTimeoutId = null;
let dailySystemResetWatcherIntervalId = null;
let dailySystemResetInFlight = false;
let dailySystemResetKey = "";
let weeklyTargets = {
  waterGoal: 0,
  sleepTarget: 8,
  taskTarget: 5
};
const userTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "local";
const FIRESTORE_CRASH_MESSAGE = "Something went wrong. Please try again later.";
const FIRESTORE_OFFLINE_MESSAGE = "Firestore could not reach its server, so this action couldn't sync. We've switched to Offline AI—the built-in assistant can still help with supported tasks. Your ONNX AI will reload in the background once Firestore connectivity is restored. You can keep going with Offline AI in the meantime.";
const AI_DAILY_LIMIT = 20;
const AI_MAX_MESSAGE_LENGTH = 1200;
const MOOD_DAILY_LIMIT = 20;
const REMINDER_DAILY_LIMIT = 30;
const TASK_DAILY_LIMIT = 50;
const GRATITUDE_DAILY_LIMIT = 30;
const WATER_DAILY_LIMIT = 40;
const WATER_MAX_GLASSES_PER_ENTRY = 10;
const MAX_FRIENDS = 10;
const MAX_PENDING_SENT_REQUESTS = 10;
const FRIEND_REQUEST_EXPIRY_MS = 3 * 24 * 60 * 60 * 1000;
const REMINDER_MAX_MINUTES = 525600;
const REMINDER_MAX_TEXT_LENGTH = 140;
const SLEEP_DAILY_LIMIT = 8;
const MAX_REMINDER_ENTRIES = 500;
const MAX_TASK_ENTRIES = 1500;
const MAX_GRATITUDE_ENTRIES = 1200;
const MAX_WATER_ENTRIES = 1500;
const MAX_SLEEP_ENTRIES = 800;
const MAX_MOOD_ENTRIES = 1200;
const SERVER_CLOCK_RESYNC_MS = 5 * 60 * 1000;
let aiUsageDateKeyGMT = "";
let aiUsageCount = 0;
let aiUsageStateLoaded = false;
let dailyUsageDateKey = "";
let moodDailyUsageCount = 0;
let taskDailyUsageCount = 0;
let sleepDailyUsageCount = 0;
let waterDailyUsageCount = 0;
let reminderDailyUsageCount = 0;
let gratitudeDailyUsageCount = 0;
let dailyUsageLoaded = false;
let serverTimeOffsetMs = 0;
let serverTimeSyncedAt = 0;
let limitCountdownInterval = null;
let lastFirestoreErrorAlertAt = 0;
let lastOfflineActionToastAt = 0;
let firestoreOfflineAlertShown = false;
let firestoreOfflineAlertNeedsRecovery = false;
let persistedBarGraphs = null;
let persistedBehaviorPatterns = null;
const reminderIntervals = new Map();
let uxToastTimer = null;
let uxToastActionHandler = null;
let pendingToastCounter = 0;
let activePendingToastId = 0;
let activePendingToastShownAtMs = 0;
let pendingAiClearOperation = null;
let pendingWaterClearOperation = null;
let bedtimeReminderTimeoutId = null;
let bedtimeReminderTargetAtMs = 0;
let bedtimeReminderLastTriggeredKey = "";
let bedtimeSettings = {
  timeText: "",
  enabled: false
};
let bedtimeInputTouchedSinceSync = false;
let bedtimeAllowUnchangedResubmit = false;
let bedtimeSubmitting = false;
let aiChatSubmitting = false;
let aiChatClearInProgress = false;
let aiAbuseStrikeCount = 0;
let aiAbuseCooldownUntilMs = 0;
let aiAbuseCooldownIntervalId = null;
let aiAbuseCooldownTemplate = "";
let reminderSubmitting = false;
let taskSubmitting = false;
let moodSubmitting = false;
let moodLoadSequence = 0;
let waterSubmitting = false;
let sleepSubmitting = false;
let gratitudeSubmitting = false;
let gratitudeLoadSequence = 0;
let importTransferSubmitting = false;
let addFriendSubmitting = false;
let importBackoffCooldownEmail = "";
let importBackoffCooldownIntervalId = null;
let friendRequestLoginAlertShown = false;
let pendingFriendRequestLoginAlertUserId = "";
const friendRequestAcceptingUids = new Set();
let currentFriendsRows = [];
let friendInsightProfiles = [];
let hasCurrentFriends = false;
let lastFriendQueueProfileSyncAt = 0;
let pendingFriendProfileSyncTimer = null;
let pendingFriendProfileSnapshot = null;
let sentRequestExpiryTicker = null;
let reminderAudioDuckRestoreTimer = null;
let reminderDuckedMediaEntries = [];
let reverseFriendRequestPromptResolver = null;
let reverseFriendRequestPromptBusy = false;
const userDirectoryNameCache = new Map();
const userDirectoryIdentityCache = new Map();
const usernameDirectoryCache = new Map();
let exportCooldownUntilMs = 0;
let exportCooldownIntervalId = null;
let isExportingData = false;
let exportInProgressLabel = "Preparing export…";
let displayNameEditCooldownUntilMs = 0;
let displayNameEditCooldownIntervalId = null;
let accountPasswordResetCooldownUntilMs = 0;
let accountPasswordResetCooldownIntervalId = null;

function buildFriendRequestSeenKey(entry) {
  const source = entry && typeof entry === "object" ? entry : {};
  const requestId = String(source.requestId || source.id || "").trim();
  if (requestId) return `id:${requestId}`;
  const uid = String(source.fromUid || "").trim();
  const email = String(source.fromEmail || "").trim().toLowerCase();
  const createdAtMs = Number(source.createdAtMs) || getOptionalTimestampMs(source.createdAt) || 0;
  return `actor:${uid}|${email}|${createdAtMs}`;
}

async function loadSeenFriendRequestKeysForUser(userId) {
  const safeUid = String(userId || "").trim();
  if (!safeUid) {
    seenFriendRequestKeys = new Set();
    seenFriendRequestKeysLoadedForUid = "";
    seenFriendRequestKeysLoadingForUid = "";
    seenFriendRequestKeysLoadPromise = null;
    return;
  }
  if (seenFriendRequestKeysLoadedForUid === safeUid) return;
  if (seenFriendRequestKeysLoadingForUid === safeUid && seenFriendRequestKeysLoadPromise) {
    await seenFriendRequestKeysLoadPromise;
    return;
  }

  seenFriendRequestKeysLoadingForUid = safeUid;
  seenFriendRequestKeysLoadPromise = (async () => {
    const loadedKeys = new Set();
    try {
      const seenRes = await fsGetDoc(doc(db, "users", safeUid, "settings", "friendRequestDot"), 'friendRequestDot');
      if (seenRes.exists) {
        const parsed = seenRes.data?.seenKeys;
        if (Array.isArray(parsed)) {
          parsed.forEach((key) => {
            const safeKey = String(key || "").trim();
            if (safeKey) loadedKeys.add(safeKey);
          });
        }
      }
    } catch (_) {}

    if (seenFriendRequestKeysLoadingForUid === safeUid) {
      seenFriendRequestKeys = loadedKeys;
      seenFriendRequestKeysLoadedForUid = safeUid;
      seenFriendRequestKeysLoadingForUid = "";
      seenFriendRequestKeysLoadPromise = null;
    }
  })();

  await seenFriendRequestKeysLoadPromise;
}

async function persistSeenFriendRequestKeysForUser(userId) {
  const safeUid = String(userId || "").trim();
  if (!safeUid) return;
  try {
    const seenKeys = [...seenFriendRequestKeys].slice(-300);
    await setDoc(doc(db, "users", safeUid, "settings", "friendRequestDot"), {
      seenKeys,
      updatedAt: serverTimestamp()
    }, { merge: true });
  } catch (_) {}
}

const DISPLAY_NAME_EDIT_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
const REMINDER_AUDIO_DUCK_FACTOR = 0.2;
const REMINDER_AUDIO_DUCK_DEFAULT_MS = 2600;
const REMINDER_ALERT_REPEAT_COUNT = 1;
const REMINDER_ALERT_REPEAT_GAP_MS = 700;

const AI_ABUSE_COOLDOWN_MS = 2 * 60 * 1000;
const AI_ABUSE_TERMS = ["fuck", "fuk", "fucc", "shit", "bitch", "asshole", "bastard", "motherfucker", "niga", "fucker"];

function getDefaultDailyRoutineState() {
  return {
    entries: [],
    source: "",
    poolId: "",
    preferences: {}
  };
}

let dailyRoutineState = getDefaultDailyRoutineState();
let routineEditorMode = "add";
let routineEditorStep = 0;
let routinePendingActivity = null;
let routinePendingExistingActivity = null;

const DAILY_ROUTINE_ACTIVITIES = [
  "Wake up", "Morning routine", "Get ready", "Shower", "Breakfast",
  "Workout", "Walking", "Stretching", "Yoga", "Meditation", "Reading",
  "Study", "Deep work", "Meal break", "Hydration break", "Journaling",
  "Creative time", "Outdoor break", "Tidy up", "Family time", "Chores",
  "Commute", "Planning", "Wind down"
];

const DAILY_ROUTINE_STARTER_POOL = [
  {
    id: "steady-start",
    entries: [
      { startHour: 7.5, endHour: 8, label: "Easy start", action: "Start at a pace that suits you and notice what you need today." },
      { startHour: 8.5, endHour: 9, label: "Gentle movement", action: "If it feels comfortable, walk, stretch, or choose another accessible movement." },
      { startHour: 9.5, endHour: 10.5, label: "Focus block", action: "Work on one meaningful task, then decide whether to continue or pause." },
      { startHour: 12.5, endHour: 13, label: "Meal break", action: "Take a meal break if it fits your routine, with a few minutes away from screens." },
      { startHour: 17.5, endHour: 18, label: "Reset", action: "Choose a comfortable change of pace, such as a short walk, stretch, or quiet pause." },
      { startHour: 21, endHour: 21.5, label: "Wind down", action: "Choose a calm wind-down that works for you; you can leave tomorrow's planning for later." }
    ]
  },
  {
    id: "balanced-day",
    entries: [
      { startHour: 8, endHour: 8.5, label: "Morning check-in", action: "Notice your energy and choose one realistic priority, if that would help." },
      { startHour: 9, endHour: 10, label: "Priority work", action: "Give your most meaningful task a focused first block." },
      { startHour: 11.5, endHour: 11.75, label: "Short pause", action: "Rest your eyes, move a little if comfortable, or take a quiet break." },
      { startHour: 14, endHour: 14.5, label: "Movement", action: "If it feels comfortable, try a walk, stretch, or another accessible movement." },
      { startHour: 18, endHour: 18.25, label: "Daily review", action: "Notice what helped today and what can wait until another time." },
      { startHour: 21.5, endHour: 22, label: "Evening reset", action: "Choose a calm wind-down that works with your usual sleep schedule." }
    ]
  },
  {
    id: "gentle-momentum",
    entries: [
      { startHour: 8.5, endHour: 9, label: "Easy start", action: "Ease into the day with a calming activity that suits you." },
      { startHour: 9.5, endHour: 10, label: "Plan the day", action: "Write down one essential task and one optional task." },
      { startHour: 10.5, endHour: 11.25, label: "Focus block", action: "Work on one meaningful task, then take a pause when useful." },
      { startHour: 13, endHour: 13.5, label: "Recharge", action: "Take a screen-free pause, or have a meal if it fits your routine." },
      { startHour: 16, endHour: 16.5, label: "Movement break", action: "If comfortable and accessible, take a short walk or stretch." },
      { startHour: 20.5, endHour: 21, label: "Close out", action: "Put away one thing and make tomorrow's start easier." }
    ]
  }
];

const DAILY_ROUTINE_ACTIVITY_ACTIONS = {
  "wake up": "Get up at a pace that feels comfortable and begin your morning routine.",
  "wake-up": "Get up at a pace that feels comfortable and begin your morning routine.",
  "morning routine": "Take care of the morning steps that help you feel ready for the day.",
  "get ready": "Get ready for the day at a pace that feels comfortable.",
  shower: "Take a shower if it fits your routine.",
  workout: "Do a short workout at a pace that feels sustainable.",
  walking: "Take a walk at a comfortable pace.",
  stretching: "Spend a few minutes stretching gently.",
  yoga: "Do a short, comfortable yoga session.",
  meditation: "Take a few quiet minutes to focus on your breathing.",
  reading: "Read a few pages without distractions.",
  study: "Study one topic in a focused block, then take a short break.",
  "deep work": "Work on one important task with notifications off.",
  "meal break": "Pause for a meal and a few minutes away from screens.",
  "hydration break": "Take a brief pause; drink if you are thirsty and it is right for you.",
  journaling: "Write a few lines about how the day is going.",
  "creative time": "Spend a little time making or practicing something you enjoy.",
  breakfast: "Have breakfast and ease into the day.",
  snacks: "Have a snack and check in with your energy.",
  snack: "Have a snack and check in with your energy.",
  lunch: "Have lunch and take a proper pause.",
  dinner: "Have dinner and begin winding down.",
  "outdoor break": "Step outside for fresh air and a change of scene.",
  "tidy up": "Tidy one small area to make your space feel calmer.",
  "family time": "Spend a little focused time with someone you care about.",
  chores: "Complete one small household task, then stop.",
  commute: "Leave enough time to travel without rushing.",
  planning: "Choose one priority and make its first step clear.",
  "wind down": "Dim the lights and make space for a steady night of sleep."
};

function getDailyRoutineActivityAction(label) {
  const normalizedLabel = String(label || "")
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/g, "");
  const knownAction = DAILY_ROUTINE_ACTIVITY_ACTIONS[normalizedLabel];
  if (knownAction) return knownAction;
  if (/\bwake(?:\s+up)?\b/.test(normalizedLabel)) {
    return "Get up at a pace that feels comfortable and begin your morning routine.";
  }
  return `Make time for ${normalizedLabel} in a way that feels comfortable.`;
}

const SUCCESS_CHEERS = [
  "Nice work — momentum is building.",
  "Great consistency today.",
  "Solid progress — keep going.",
  "Good job, you’re on track.",
  "Small step done, big win later."
];

const APP_BOOT_MESSAGE_SEED = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const bootStableMessageChoices = new Map();

function getBootStablePoolIndex(pool, key = "default") {
  const list = Array.isArray(pool) ? pool : [];
  if (!list.length) return 0;

  const cacheKey = `${key}|${list.length}`;
  if (bootStableMessageChoices.has(cacheKey)) {
    return bootStableMessageChoices.get(cacheKey);
  }

  const seed = `${APP_BOOT_MESSAGE_SEED}|${key}`;
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = ((hash * 31) + seed.charCodeAt(index)) % 2147483647;
  }

  const poolIndex = Math.abs(hash) % list.length;
  bootStableMessageChoices.set(cacheKey, poolIndex);
  return poolIndex;
}

function pickBootStablePoolItem(pool, key = "default", fallback = null) {
  const list = Array.isArray(pool) ? pool : [];
  if (!list.length) return fallback;
  return list[getBootStablePoolIndex(list, key)] || fallback;
}

function getRandomCheer() {
  const index = Math.floor(Math.random() * SUCCESS_CHEERS.length);
  return SUCCESS_CHEERS[index] || "Nice work.";
}

function showToast(message, options = {}) {
  if (!uxToast || !uxToastText) return;

  const duration = Math.max(1200, Number(options.duration) || 2600);
  uxToastText.innerText = polishGeneratedMessage(message);

  if (uxToastTimer) {
    clearTimeout(uxToastTimer);
    uxToastTimer = null;
  }

  uxToastActionHandler = typeof options.onAction === "function" ? options.onAction : null;
  if (uxToastAction) {
    if (options.actionLabel && uxToastActionHandler) {
      uxToastAction.style.display = "inline-flex";
      uxToastAction.innerText = String(options.actionLabel);
    } else {
      uxToastAction.style.display = "none";
      uxToastAction.innerText = "";
    }
  }

  uxToast.style.display = "flex";
  uxToastTimer = setTimeout(() => {
    hideToast();
  }, duration);
}

function hideToast() {
  if (!uxToast) return;
  uxToast.style.display = "none";
  if (uxToastTimer) {
    clearTimeout(uxToastTimer);
    uxToastTimer = null;
  }
  uxToastActionHandler = null;
  if (uxToastAction) {
    uxToastAction.style.display = "none";
    uxToastAction.innerText = "";
  }
}

function showPendingToast(message) {
  pendingToastCounter += 1;
  activePendingToastId = pendingToastCounter;
  activePendingToastShownAtMs = Date.now();
  showToast(message, { duration: 600000 });
  return activePendingToastId;
}

function clearPendingToast(pendingId) {
  if (!pendingId) return;
  if (activePendingToastId !== pendingId) return;

  const minVisibleMs = 900;
  const elapsedMs = Date.now() - Number(activePendingToastShownAtMs || 0);
  const waitMs = Math.max(0, minVisibleMs - elapsedMs);

  const finalize = () => {
    if (activePendingToastId !== pendingId) return;
    activePendingToastId = 0;
    activePendingToastShownAtMs = 0;
    hideToast();
  };

  if (waitMs > 0) {
    setTimeout(finalize, waitMs);
    return;
  }
  finalize();
}

if (uxToastAction) {
  uxToastAction.onclick = () => {
    if (typeof uxToastActionHandler === "function") {
      const handler = uxToastActionHandler;
      uxToastActionHandler = null;
      handler();
    }
    hideToast();
  };
}

if (wellnessMusicFrame) {
  let userStartedMusic = false;

  const logMusicSessionIntent = async () => {
    const user = auth.currentUser;
    if (!user?.uid) return;
    const dayKey = getTodayKey();
    if (!dayKey || musicSessionDayKeys.has(dayKey)) return;

    musicSessionDayKeys.add(dayKey);
    musicSessionDates.push(getServerNowDate());
    updateWeeklyReview();

    try {
      await setDoc(doc(db, "users", user.uid, "musicSessions", dayKey), {
        dayKey,
        played: true,
        time: serverTimestamp(),
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (_) {}
  };

  const onUserMusicIntent = () => {
    if (userStartedMusic) return;
    userStartedMusic = true;
    void logMusicSessionIntent();
  };

  wellnessMusicFrame.addEventListener("pointerdown", onUserMusicIntent, { passive: true });
  wellnessMusicFrame.addEventListener("focus", onUserMusicIntent);
}

function setEmptyState(containerEl, message) {
  if (!containerEl) return;
  containerEl.innerHTML = `<div class="status-empty">${message}</div>`;
}

const EMPTY_STATE_MESSAGE_POOLS = {
  chat: [
    "Your conversation space is here whenever you would like to talk.",
    "Bring a question or thought whenever it feels helpful.",
    "This space is ready whenever you are.",
    "Start with whatever is on your mind.",
    "Your next conversation can begin whenever you like."
  ],
  reminders: [
    "No reminders here yet. Add one if something would be useful to remember.",
    "Your reminder space is clear for now.",
    "Set a gentle reminder whenever it would help.",
    "Nothing scheduled yet; you can add a reminder at any time.",
    "Leave this space empty or add a small nudge, whichever feels right."
  ],
  tasks: [
    "Your list is clear for now. Add a task whenever you are ready.",
    "No tasks here yet, and that is okay.",
    "Add a small next step if it would help.",
    "This list can stay simple; add something only when you need to.",
    "Nothing on your list right now. You can return whenever you like."
  ],
  mood: [
    "No mood notes yet. Check in whenever you feel ready.",
    "Your mood space is clear for now.",
    "Every feeling is welcome here, whenever you want to note one.",
    "A mood check-in is here when it feels right.",
    "No mood notes today. There is no rush to add one."
  ],
  gratitude: [
    "No gratitude notes yet. Write one if something comes to mind.",
    "Your gratitude space is clear for now.",
    "A word or quiet thought is enough, whenever you feel like writing.",
    "Nothing noted today. There is no need to search for the perfect words.",
    "Leave a small note if it feels meaningful."
  ],
  quests: [
    "Your next small steps will appear after a check-in.",
    "Your journey is taking shape; check back after a few more moments.",
    "Your next steps will appear here when they are ready.",
    "There is nothing to do here just yet. Take your time.",
    "Check in whenever you feel ready to begin."
  ]
};

function getRandomEmptyMessage(kind, fallback) {
  const pool = EMPTY_STATE_MESSAGE_POOLS[kind];
  if (!Array.isArray(pool) || pool.length === 0) return fallback;
  return pickBootStablePoolItem(pool, `empty:${kind}`, fallback);
}

function setLoadingState(containerEl, message = "Loading...") {
  if (!containerEl) return;
  containerEl.innerHTML = `<div class="status-loading">${message}</div>`;
}

function clearStatusState(containerEl) {
  if (!containerEl) return;
  const placeholders = containerEl.querySelectorAll(".status-empty, .status-loading");
  placeholders.forEach((node) => node.remove());
}

function scheduleEmptyState(containerEl, itemSelector, message, delayMs = 220) {
  if (!containerEl) return;
  setTimeout(() => {
    if (!containerEl || !containerEl.isConnected) return;
    if (containerEl.querySelector(".status-loading")) return;
    if (containerEl.querySelector(itemSelector)) return;
    setEmptyState(containerEl, message);
  }, Math.max(0, Number(delayMs) || 0));
}

function setInitialLoadingStates() {
  setLoadingState(chat, "Loading your AI conversations...");
  setLoadingState(reminders, "Loading reminders...");
  setLoadingState(taskList, "Loading tasks...");
  setLoadingState(moodLogs, "Loading mood logs...");
  setLoadingState(gratitudeLogs, "Loading gratitude notes...");
  if (questListEl) setLoadingState(questListEl, "Preparing today’s habit quests...");
}

function isActiveDataLoadUser(userId) {
  return String(auth.currentUser?.uid || "") === String(userId || "");
}

function hasAnyClearableData() {
  const hasAiChats = !!chat?.querySelector?.(".chat-message");
  const hasReminders = !!reminders?.querySelector?.(".item-row");
  const hasTasks = taskEntries.length > 0 || !!taskList?.querySelector?.(".item-row");
  const hasMoods = moodHistory.length > 0 || !!moodLogs?.querySelector?.(".mood-item");
  const hasWaterLogs = waterHistory.length > 0;
  const hasSleepLogs = sleepHistory.length > 0;
  const hasGratitudeLogs = gratitudeEntries.length > 0 || !!gratitudeLogs?.querySelector?.(".item-row");
  const hasChallengeHistory = challengeDates.length > 0;
  const hasRescueHistory = rescueEvents.length > 0;
  const hasQuestProgress = questXp > 0 || questStreakCount > 0 || !!questShieldAvailable || (questCompletedDateKeys || []).length > 0;
  const hasWaterGoal = (Number(waterGoal) || 0) > 0;
  const hasFriends = hasCurrentFriends;
  const hasCustomSpotifyPlaylist = currentSpotifyPlaylistId !== DEFAULT_SPOTIFY_PLAYLIST_ID;

  return !!(
    hasAiChats ||
    hasReminders ||
    hasTasks ||
    hasMoods ||
    hasWaterLogs ||
    hasSleepLogs ||
    hasGratitudeLogs ||
    hasChallengeHistory ||
    hasRescueHistory ||
    hasQuestProgress ||
    hasWaterGoal ||
    hasFriends ||
    hasCustomSpotifyPlaylist
  );
}

function updateClearDataButtonState() {
  if (!clearDataBtn) return;
  const hasData = hasAnyClearableData();
  clearDataBtn.disabled = !hasData;
  clearDataBtn.title = hasData ? "" : "No data to clear";
}

function isFirestoreOfflineError(err) {
  const code = String(err?.code || "").toLowerCase();
  const message = String(err?.message || err || "").toLowerCase();
  const status = Number(err?.status || err?.statusCode || err?.customData?.httpStatus);
  if (status === 400 || /\b(?:http(?: status)?[: ]*)?400\b/.test(message)) return false;
  return code === "unavailable"
    || code.endsWith("/unavailable")
    || code === "deadline-exceeded"
    || code.endsWith("/deadline-exceeded");
}

function resetFirestoreOfflineAlert() {
  if (!firestoreOfflineAlertNeedsRecovery) return;
  firestoreOfflineAlertShown = false;
  firestoreOfflineAlertNeedsRecovery = false;
}

function showOfflineActionToast(state = "offline") {
  const now = Date.now();
  if (now - lastOfflineActionToastAt < 2500) return;
  lastOfflineActionToastAt = now;
  const message = state === "pending"
    ? "Connection dropped while saving. Keep Lumevine open and check if your change saved after reconnecting."
    : state === "failed"
      ? "Connection unavailable. Your recent change may not have saved; check before trying again."
      : "You're offline. This change may not save; reconnect and check before retrying.";
  showToast(message, { duration: 6500 });
}

function notifyFirestoreError(err, alreadyLogged = false, options = {}) {
  if (!alreadyLogged) console.error("Firestore operation failed:", err);
  const authUser = auth?.currentUser || null;
  if (!authUser && isFirestorePermissionDeniedError(err)) {
    // Ignore post-signout auth races that surface as permission-denied.
    return;
  }
  const looksOffline = isFirestoreOfflineError(err);
  if (looksOffline && !options.offlineVerified && !options.connectivityProbeFailed) {
    if (!firestoreConnectivityOffline) scheduleFirestoreConnectivityProbe(0, err);
    return;
  }
  const isOfflineError = looksOffline && options.offlineVerified === true;
  const isOfflineActionError = looksOffline && (options.offlineVerified || options.connectivityProbeFailed);
  if (isOfflineError) activateLocalAiOfflineMode();
  if (isOfflineError && options.suppressOfflineAlert) return;
  if (isOfflineError && firestoreOfflineAlertShown) return;
  if (isOfflineActionError) {
    if (isOfflineError) {
      firestoreOfflineAlertShown = true;
      firestoreOfflineAlertNeedsRecovery = true;
    }
    showOfflineActionToast(firestoreWritesInFlight > 0 ? "pending" : "failed");
    lastFirestoreErrorAlertAt = Date.now();
    return;
  }
  const now = Date.now();
  if (isOfflineError || now - lastFirestoreErrorAlertAt > 4000) {
    if (isOfflineError) {
      firestoreOfflineAlertShown = true;
      firestoreOfflineAlertNeedsRecovery = true;
    }
    void appAlert(FIRESTORE_CRASH_MESSAGE, { title: "Something went wrong" });
    lastFirestoreErrorAlertAt = now;
  }
}

function isFirestorePermissionDeniedError(err) {
  const code = String(err?.code || "").toLowerCase();
  const message = String(err?.message || "").toLowerCase();
  return code.includes("permission-denied")
    || code.includes("unauthenticated")
    || message.includes("missing or insufficient permissions");
}

function isFirestoreInternalAssertionError(err) {
  const message = String(err?.message || "").toLowerCase();
  return message.includes("internal assertion failed") || message.includes("unexpected state");
}

async function safeGetDocs(refOrQuery) {
  try {
    return await getDocs(refOrQuery);
  } catch (err) {
    if (!isFirestoreInternalAssertionError(err)) throw err;
    return await getDocsFromServer(refOrQuery);
  }
}

function dateToKey(dateValue) {
  const date = toDateSafe(dateValue);
  if (!date) return null;
  if (Number.isNaN(date.getTime())) return null;
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatCountdownClock(milliseconds) {
  const safeMs = Math.max(0, Number(milliseconds) || 0);
  const totalSeconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatDisplayNameCooldownClock(milliseconds) {
  const safeMs = Math.max(0, Number(milliseconds) || 0);
  const totalSeconds = Math.floor(safeMs / 1000);
  if (totalSeconds >= 86400) {
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    return `${days}d ${hours}h ${String(minutes).padStart(2, "0")}m`;
  }
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${hours}h ${minutes}m ${seconds}s`;
}

function getDailyResetCountdownText() {
  return formatCountdownClock(getMillisecondsUntilNextMidnight());
}

function buildDailyLimitCountdownMessage(baseText) {
  return `${baseText}. Resets in ${getDailyResetCountdownText()}.`;
}

function getAiAbuseCooldownRemainingMs() {
  return Math.max(0, Number(aiAbuseCooldownUntilMs || 0) - Date.now());
}

function buildAiAbuseCooldownMessage(remainingMs = getAiAbuseCooldownRemainingMs()) {
  const remaining = formatCountdownClock(remainingMs);
  aiAbuseCooldownTemplate = aiAbuseCooldownTemplate || pickNonRepeatingVariant(AI_ABUSE_COOLDOWN_POOL, "abuse_cooldown")
    || AI_ABUSE_COOLDOWN_BASE[0];
  return aiAbuseCooldownTemplate.replaceAll("{remaining}", remaining);
}

function stopAiAbuseCooldownTicker() {
  if (aiAbuseCooldownIntervalId) {
    clearInterval(aiAbuseCooldownIntervalId);
    aiAbuseCooldownIntervalId = null;
  }
}

function ensureAiAbuseCooldownTicker() {
  if (aiAbuseCooldownIntervalId) return;
  aiAbuseCooldownIntervalId = setInterval(() => {
    const remaining = getAiAbuseCooldownRemainingMs();
    if (remaining <= 0) {
      aiAbuseCooldownUntilMs = 0;
      aiAbuseStrikeCount = 0;
      aiAbuseCooldownTemplate = "";
      stopAiAbuseCooldownTicker();
    }
    updateAiLimitUI();
  }, 1000);
}

function updateLimitCountdownNote(noteEl) {
  if (!noteEl) return;
  const baseMessage = noteEl.dataset.baseMessage || "";
  if (!baseMessage) return;
  noteEl.innerText = buildDailyLimitCountdownMessage(baseMessage);
}

function ensureLimitCountdownTicker() {
  if (limitCountdownInterval) return;
  limitCountdownInterval = setInterval(() => {
    const notes = document.querySelectorAll(".limit-note.show[data-live-countdown='1']");
    notes.forEach((noteEl) => updateLimitCountdownNote(noteEl));
  }, 1000);
}

function applyLimitState(noteEl, controls, limited, message) {
  if (noteEl) {
    if (limited) {
      const needsLiveCountdown = /Resets in countdown\.?$/i.test(message || "");
      if (needsLiveCountdown) {
        noteEl.dataset.liveCountdown = "1";
        noteEl.dataset.baseMessage = String(message || "").replace(/\s*Resets in countdown\.?$/i, "").trim();
        updateLimitCountdownNote(noteEl);
        ensureLimitCountdownTicker();
      } else {
        noteEl.innerText = message || "";
        delete noteEl.dataset.liveCountdown;
        delete noteEl.dataset.baseMessage;
      }
    } else {
      noteEl.innerText = "";
      delete noteEl.dataset.liveCountdown;
      delete noteEl.dataset.baseMessage;
    }
    noteEl.classList.toggle("show", !!limited);
  }
  (controls || []).forEach((control) => {
    if (!control) return;
    control.disabled = !!limited;
  });
}

function countTodayFromDates(dateValues) {
  const todayKey = getTodayKey();
  return (dateValues || []).reduce((count, value) => {
    return dateToKey(value) === todayKey ? count + 1 : count;
  }, 0);
}

function getMoodDailyCount() {
  const logsCount = countMoodEntriesForDate(getTodayKey());
  return Math.max(logsCount, moodDailyUsageCount);
}

function getTaskDailyCount() {
  const todayKey = getTodayKey();
  const logsCount = taskEntries.reduce((total, entry) => (dateToKey(entry.time) === todayKey ? total + 1 : total), 0);
  return Math.max(logsCount, taskDailyUsageCount);
}

function getSleepDailyCount() {
  const logsCount = countTodayFromDates(sleepDates);
  return Math.max(logsCount, sleepDailyUsageCount);
}

function getWaterDailyCount() {
  const logsCount = countTodayFromDates(waterDates);
  return Math.max(logsCount, waterDailyUsageCount);
}

function countTodayRemindersFromDocs(reminderDocs) {
  const todayKey = getTodayKey();
  return (reminderDocs || []).reduce((total, docSnap) => {
    const data = typeof docSnap.data === "function" ? docSnap.data() : docSnap;
    const dateValue = toDateSafe(data.createdAt)
      || (Number(data.targetAtMs) ? new Date(Number(data.targetAtMs)) : null)
      || getServerNowDate();
    return dateToKey(dateValue) === todayKey ? total + 1 : total;
  }, 0);
}

function getGratitudeDailyCount() {
  const todayKey = getTodayKey();
  const logsCount = gratitudeEntries.reduce((total, entry) => (dateToKey(entry.time) === todayKey ? total + 1 : total), 0);
  return Math.max(logsCount, gratitudeDailyUsageCount);
}

function setRemoveButtonsDisabled(containerEl, disabled) {
  if (!containerEl) return;
  const buttons = containerEl.querySelectorAll(".remove-entry-btn");
  buttons.forEach((button) => {
    button.disabled = !!disabled;
  });
}

function updateMoodLimitUI() {
  const count = getMoodDailyCount();
  const limited = count >= MOOD_DAILY_LIMIT;
  applyLimitState(moodLimitError, [mood, moodSaveBtn], limited, `You’ve reached today’s mood log limit (${MOOD_DAILY_LIMIT}/day). Resets in countdown.`);
  setRemoveButtonsDisabled(moodLogs, limited);
}

function updateTaskLimitUI() {
  const count = getTaskDailyCount();
  const limited = count >= TASK_DAILY_LIMIT;
  applyLimitState(taskLimitError, [task, taskAddBtn], limited, `You’ve reached today’s task limit (${TASK_DAILY_LIMIT}/day). Resets in countdown.`);
  setRemoveButtonsDisabled(taskList, limited);
}

function updateGratitudeLimitUI() {
  const count = getGratitudeDailyCount();
  const limited = count >= GRATITUDE_DAILY_LIMIT;
  applyLimitState(gratitudeLimitError, [gratitudeInput, gratitudeSaveBtn], limited, `You’ve reached today’s gratitude limit (${GRATITUDE_DAILY_LIMIT}/day). Resets in countdown.`);
  setRemoveButtonsDisabled(gratitudeLogs, limited);
}

function updateWaterLimitUI() {
  const count = getWaterDailyCount();
  const limited = count >= WATER_DAILY_LIMIT;
  applyLimitState(waterLimitError, [waterInput, waterTrackBtn], limited, `You’ve reached today’s water log limit (${WATER_DAILY_LIMIT}/day). Resets in countdown.`);
}

function updateSleepLimitUI() {
  const count = getSleepDailyCount();
  const limited = count >= SLEEP_DAILY_LIMIT;
  applyLimitState(sleepLimitError, [sleepInput, sleepSaveBtn], limited, `You’ve reached today’s sleep log limit (${SLEEP_DAILY_LIMIT}/day). Resets in countdown.`);
}

function updateAiLimitUI() {
  const dailyLimit = getCurrentAiDailyLimit();
  const limited = aiUsageCount >= dailyLimit;
  const messageTooLong = String(aiInput?.value || "").length > AI_MAX_MESSAGE_LENGTH;
  applyLimitState(aiLimitError, [aiInput, aiTalkBtn], limited, `Daily AI limit reached (${dailyLimit}/${dailyLimit}). Resets in countdown.`);

  const abuseCooldownRemainingMs = getAiAbuseCooldownRemainingMs();
  const abuseBlocked = abuseCooldownRemainingMs > 0;
  if (abuseBlocked) {
    ensureAiAbuseCooldownTicker();
    if (aiLimitError) {
      aiLimitError.innerText = buildAiAbuseCooldownMessage(abuseCooldownRemainingMs);
      aiLimitError.classList.add("show");
      delete aiLimitError.dataset.liveCountdown;
      delete aiLimitError.dataset.baseMessage;
    }
    if (aiTalkBtn) {
      aiTalkBtn.disabled = true;
      aiTalkBtn.title = `Temporarily paused (${formatCountdownClock(abuseCooldownRemainingMs)})`;
    }
  } else {
    stopAiAbuseCooldownTicker();
    if (aiTalkBtn && !limited) aiTalkBtn.title = "";
  }

  if (messageTooLong) {
    if (aiLimitError) {
      aiLimitError.innerText = `Message too long. Keep it under ${AI_MAX_MESSAGE_LENGTH} characters.`;
      aiLimitError.classList.add("show");
      delete aiLimitError.dataset.liveCountdown;
      delete aiLimitError.dataset.baseMessage;
    }
    if (aiTalkBtn) {
      aiTalkBtn.disabled = true;
      aiTalkBtn.title = `Message limit: ${AI_MAX_MESSAGE_LENGTH} characters`;
    }
  }

  const editButtons = chat?.querySelectorAll?.(".chat-edit-btn") || [];
  editButtons.forEach((button) => {
    button.disabled = !!limited;
    if (limited) button.title = "AI daily limit reached";
    else button.removeAttribute("title");
  });
}

function getCurrentAiDailyLimit() {
  return AI_DAILY_LIMIT;
}

async function updateReminderLimitUI(userId) {
  if (!userId) {
    applyLimitState(reminderLimitError, [reminderText, reminderMinutes, reminderUnit, reminderSetBtn], false, "");
    setRemoveButtonsDisabled(reminders, false);
    return;
  }

  try {
    const snapshot = await getDocs(collection(db, "users", userId, "reminders"));
    const count = Math.max(countTodayRemindersFromDocs(snapshot.docs), reminderDailyUsageCount);

    const limited = count >= REMINDER_DAILY_LIMIT;
    applyLimitState(reminderLimitError, [reminderText, reminderMinutes, reminderUnit, reminderSetBtn], limited, `You’ve reached today’s reminder limit (${REMINDER_DAILY_LIMIT}/day). Resets in countdown.`);
    setRemoveButtonsDisabled(reminders, limited);
  } catch (err) {
    notifyFirestoreError(err);
  }
}

function resetAllLimitUIs() {
  stopAiAbuseCooldownTicker();
  applyLimitState(aiLimitError, [aiInput, aiTalkBtn], false, "");
  applyLimitState(reminderLimitError, [reminderText, reminderMinutes, reminderUnit, reminderSetBtn], false, "");
  applyLimitState(taskLimitError, [task, taskAddBtn], false, "");
  applyLimitState(moodLimitError, [mood, moodSaveBtn], false, "");
  applyLimitState(waterLimitError, [waterInput, waterTrackBtn], false, "");
  applyLimitState(sleepLimitError, [sleepInput, sleepSaveBtn], false, "");
  applyLimitState(gratitudeLimitError, [gratitudeInput, gratitudeSaveBtn], false, "");
  setRemoveButtonsDisabled(reminders, false);
  setRemoveButtonsDisabled(taskList, false);
  setRemoveButtonsDisabled(moodLogs, false);
  setRemoveButtonsDisabled(gratitudeLogs, false);
}

function calcStreak(dateValues) {
  const daySet = new Set(
    dateValues
      .map((value) => dateToKey(value))
      .filter(Boolean)
  );

  let streak = 0;
  const today = getServerNowDate();
  today.setUTCHours(0, 0, 0, 0);
  if (!daySet.has(dateToKey(today))) {
    today.setUTCDate(today.getUTCDate() - 1);
  }

  while (true) {
    const dayKey = dateToKey(today);
    if (!daySet.has(dayKey)) break;
    streak++;
    today.setUTCDate(today.getUTCDate() - 1);
  }

  return streak;
}

function calcDailyChallengeStreak() {
  const completedDays = new Set(
    challengeDates
      .map((value) => dateToKey(value))
      .filter(Boolean)
  );
  const anchor = getServerNowDate();
  anchor.setUTCHours(0, 0, 0, 0);
  if (!completedDays.has(dateToKey(anchor))) {
    anchor.setUTCDate(anchor.getUTCDate() - 1);
  }

  let streak = 0;
  while (completedDays.has(dateToKey(anchor))) {
    streak += 1;
    anchor.setUTCDate(anchor.getUTCDate() - 1);
  }
  return streak;
}

function setInsightBar(element, percent) {
  const bounded = Math.max(0, Math.min(100, percent));
  element.style.width = `${bounded}%`;
}

function getCurrentWeekDates() {
  const now = getServerNowDate();
  const currentDayIndex = now.getUTCDay();
  const sunday = new Date(now);
  sunday.setUTCDate(now.getUTCDate() - currentDayIndex);
  sunday.setUTCHours(0, 0, 0, 0);

  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(sunday);
    day.setUTCDate(sunday.getUTCDate() + index);
    return day;
  });
}

function moodToScore(value) {
  return Number(getMoodStateMeta(value).score) || 0;
}

function buildMoodAverageByDayMap(dayKeys = null) {
  const daySet = dayKeys instanceof Set
    ? dayKeys
    : (Array.isArray(dayKeys) ? new Set(dayKeys) : null);

  const buckets = new Map();
  getCountedMoodEntries().forEach((entry) => {
    const key = dateToKey(entry.time);
    if (!key || (daySet && !daySet.has(key))) return;
    const score = moodToScore(entry.mood);
    if (!score) return;
    const bucket = buckets.get(key) || { sum: 0, count: 0 };
    bucket.sum += score;
    bucket.count += 1;
    buckets.set(key, bucket);
  });

  const averages = new Map();
  buckets.forEach((bucket, key) => {
    if (!bucket?.count) return;
    averages.set(key, Number((bucket.sum / bucket.count).toFixed(2)));
  });
  return averages;
}

function getInsightSeries(metricType) {
  const days = getCurrentWeekDates();
  const labels = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  if (metricType === "tasks") {
    const values = days.map((day) => {
      const dayKey = dateToKey(day);
      const dayTasks = taskEntries.filter((entry) => (
        !isTaskScheduledForFutureDate(entry) && getTaskDateKey(entry) === dayKey
      ));
      if (!dayTasks.length) return 0;
      const completedCount = dayTasks.filter((entry) => !!entry.completed).length;
      return Math.round((completedCount / dayTasks.length) * 100);
    });
    return { labels, values, maxValue: 100 };
  }

  if (metricType === "sleep") {
    const values = days.map((day) => {
      const dayKey = dateToKey(day);
      let latest = 0;
      sleepHistory.forEach((value, index) => {
        if (dateToKey(sleepDates[index]) === dayKey) latest = Number(value) || latest;
      });
      return Number(latest.toFixed(1));
    });
    return { labels, values, maxValue: 12 };
  }

  if (metricType === "mood") {
    const moodByDay = buildMoodAverageByDayMap(days.map((day) => dateToKey(day)).filter(Boolean));
    const values = days.map((day) => {
      const dayKey = dateToKey(day);
      return Number(moodByDay.get(dayKey)) || 0;
    });
    return { labels, values, maxValue: 3 };
  }

  const values = days.map((day) => {
    const dayKey = dateToKey(day);
    return getWaterTotalForDate(dayKey);
  });
  const waterScaleMax = Math.max(8, ...values.map((value) => Number(value) || 0));
  return { labels, values, maxValue: waterScaleMax };
}

function getCurrentWeekRangeKeys() {
  const weekDates = getCurrentWeekDates();
  return {
    weekStartKey: dateToKey(weekDates[0]) || getTodayKey(),
    weekEndKey: dateToKey(weekDates[weekDates.length - 1]) || getTodayKey()
  };
}

function getSeriesWithPersistedFallback(metricName, computedSeries, weekRange) {
  const baseSeries = computedSeries && !Array.isArray(computedSeries)
    ? computedSeries
    : { labels: [], values: [], maxValue: 0 };

  const computedValues = Array.isArray(baseSeries.values) ? baseSeries.values : [];
  const hasComputedSignal = computedValues.some((value) => Math.abs(Number(value) || 0) > 0);
  if (hasComputedSignal) return baseSeries;

  const persisted = persistedBarGraphs;
  if (!persisted || persisted.weekStartKey !== weekRange.weekStartKey || persisted.weekEndKey !== weekRange.weekEndKey) {
    return baseSeries;
  }

  const metricPayload = persisted?.[metricName];
  if (!metricPayload || !Array.isArray(metricPayload.values)) return baseSeries;

  return {
    labels: Array.isArray(persisted.labels) ? persisted.labels : (Array.isArray(baseSeries.labels) ? baseSeries.labels : []),
    values: metricPayload.values,
    maxValue: Number(metricPayload.maxValue) || Number(baseSeries.maxValue) || 0
  };
}

function renderInsightMetricView(payload) {
  if (insightMetricTitle) insightMetricTitle.innerText = payload.title;
  if (insightMetricLabel) insightMetricLabel.innerText = payload.label;
  if (insightTaskTopLabel) insightTaskTopLabel.innerText = payload.progressLabel;
  if (insightTaskProgress) insightTaskProgress.hidden = false;
  if (insightTaskTopBar) setInsightBar(insightTaskTopBar, payload.progressPercent);
  if (insightAxisLayer && insightBarLayer && insightBarLabelLayer && insightLineGraph) {
    const seriesPayload = payload.series && !Array.isArray(payload.series)
      ? payload.series
      : { labels: [], values: Array.isArray(payload.series) ? payload.series : [], maxValue: 0 };
    const labels = Array.isArray(seriesPayload.labels) && seriesPayload.labels.length ? seriesPayload.labels : ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const sourceValues = Array.isArray(seriesPayload.values) ? seriesPayload.values : [];
    const values = sourceValues.length ? sourceValues : new Array(labels.length).fill(0);

    const yAxisX = 52;
    const chartRightPadding = 20;
    const chartTop = 16;
    const chartBottom = 150;
    const labelY = 172;
    const valueOffset = 6;
    const chartHeight = Math.max(1, chartBottom - chartTop);
    const providedMax = Math.max(0, Number(seriesPayload.maxValue) || 0);
    const rawMaxValue = Math.max(1, providedMax, ...values.map((value) => Number(value) || 0));
    const yMaxValue = rawMaxValue <= 5 ? 5 : Math.ceil(rawMaxValue / 5) * 5;
    const usableWidth = Math.max(520, 82 * labels.length);
    const graphWidth = Math.max(640, yAxisX + usableWidth + chartRightPadding);
    const viewBoxHeight = 188;
    const barAreaWidth = Math.max(1, graphWidth - yAxisX - chartRightPadding);
    const slotWidth = barAreaWidth / labels.length;
    const barWidth = Math.min(28, Math.max(14, slotWidth * 0.38));

    if (insightGraphTrack) {
      insightGraphTrack.style.width = `${graphWidth}px`;
      insightGraphTrack.style.minWidth = `${graphWidth}px`;
    }
    insightLineGraph.style.width = "100%";
    insightLineGraph.style.minWidth = "100%";
    insightLineGraph.setAttribute("viewBox", `0 0 ${graphWidth} ${viewBoxHeight}`);

    insightAxisLayer.innerHTML = "";
    insightBarLayer.innerHTML = "";
    insightBarLabelLayer.innerHTML = "";

    const yTicks = 5;
    for (let tick = 0; tick <= yTicks; tick += 1) {
      const ratio = tick / yTicks;
      const y = chartBottom - (ratio * chartHeight);
      const tickValue = Math.round(yMaxValue * ratio);

      const tickLabel = document.createElementNS("http://www.w3.org/2000/svg", "text");
      tickLabel.setAttribute("x", (yAxisX - 8).toFixed(2));
      tickLabel.setAttribute("y", (y + 3).toFixed(2));
      tickLabel.setAttribute("text-anchor", "end");
      tickLabel.setAttribute("class", "insight-tick-label");
      tickLabel.textContent = String(tickValue);
      insightAxisLayer.appendChild(tickLabel);
    }

    const yAxis = document.createElementNS("http://www.w3.org/2000/svg", "line");
    yAxis.setAttribute("x1", yAxisX.toFixed(2));
    yAxis.setAttribute("y1", chartTop.toFixed(2));
    yAxis.setAttribute("x2", yAxisX.toFixed(2));
    yAxis.setAttribute("y2", chartBottom.toFixed(2));
    yAxis.setAttribute("class", "insight-axis-line");
    insightAxisLayer.appendChild(yAxis);

    const xAxis = document.createElementNS("http://www.w3.org/2000/svg", "line");
    xAxis.setAttribute("x1", yAxisX.toFixed(2));
    xAxis.setAttribute("y1", chartBottom.toFixed(2));
    xAxis.setAttribute("x2", (graphWidth - chartRightPadding).toFixed(2));
    xAxis.setAttribute("y2", chartBottom.toFixed(2));
    xAxis.setAttribute("class", "insight-axis-line");
    insightAxisLayer.appendChild(xAxis);

    values.forEach((rawValue, index) => {
      const value = Math.max(0, Number(rawValue) || 0);
      const normalized = Math.max(0, Math.min(1, value / yMaxValue));
      const barHeight = normalized > 0 ? Math.max(3, normalized * chartHeight) : 0;
      const slotStart = yAxisX + (index * slotWidth);
      const x = slotStart + ((slotWidth - barWidth) / 2);
      const y = chartBottom - barHeight;

      const bar = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      bar.setAttribute("x", x.toFixed(2));
      bar.setAttribute("y", y.toFixed(2));
      bar.setAttribute("width", barWidth.toFixed(2));
      bar.setAttribute("height", barHeight.toFixed(2));
      bar.setAttribute("rx", "6");
      bar.setAttribute("ry", "6");
      bar.setAttribute("class", "insight-column");
      insightBarLayer.appendChild(bar);

      const valueLabel = document.createElementNS("http://www.w3.org/2000/svg", "text");
      valueLabel.setAttribute("x", (x + (barWidth / 2)).toFixed(2));
      valueLabel.setAttribute("y", (Math.max(chartTop, y - valueOffset)).toFixed(2));
      valueLabel.setAttribute("class", "insight-bar-value");
      valueLabel.textContent = Number.isInteger(value) ? String(value) : value.toFixed(1);
      insightBarLabelLayer.appendChild(valueLabel);

      const dayLabel = document.createElementNS("http://www.w3.org/2000/svg", "text");
      dayLabel.setAttribute("x", (x + (barWidth / 2)).toFixed(2));
      dayLabel.setAttribute("y", labelY.toFixed(2));
      dayLabel.setAttribute("class", "insight-bar-label");
      dayLabel.textContent = labels[index] || "";
      insightBarLabelLayer.appendChild(dayLabel);
    });

    if (insightGraphScroll) {
      insightGraphScroll.scrollLeft = 0;
    }
  }
}

function nextInsightMetric() {
  insightMetricIndex = (insightMetricIndex + 1) % 4;
  updateInsights();
}

function dateKeyToDate(dateKey) {
  if (!dateKey || typeof dateKey !== "string") return null;
  const [year, month, day] = dateKey.split("-").map(Number);
  if (!year || !month || !day) return null;
  const parsed = new Date(year, month - 1, day, 12, 0, 0, 0);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toDateSafe(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const viaToDate = value?.toDate?.();
  if (viaToDate instanceof Date && !Number.isNaN(viaToDate.getTime())) return viaToDate;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

async function trimCollectionToMaxEntries(userId, collectionName, maxEntries, getEntryTimeMs) {
  if (!userId || !collectionName || !maxEntries) return;

  try {
    const snapshot = await getDocs(collection(db, "users", userId, collectionName));
    const docs = snapshot.docs.map((docSnap) => {
      const payload = { id: docSnap.id, ...docSnap.data() };
      const ms = Number(getEntryTimeMs(payload)) || 0;
      return { ...payload, _ms: ms };
    });

    if (docs.length <= maxEntries) return;

    docs.sort((a, b) => a._ms - b._ms);
    const toDelete = docs.slice(0, docs.length - maxEntries);
    await Promise.all(toDelete.map((entry) => deleteDoc(doc(db, "users", userId, collectionName, entry.id))));
  } catch (err) {
    notifyFirestoreError(err);
  }
}

function isInRange(dateValue, startDate, endDate) {
  const parsed = toDateSafe(dateValue);
  if (!parsed) return false;
  return parsed >= startDate && parsed <= endDate;
}

function getWeekRanges() {
  const now = getServerNowDate();
  const currentStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
  currentStart.setUTCDate(currentStart.getUTCDate() - currentStart.getUTCDay());

  const currentEnd = new Date(currentStart);
  currentEnd.setUTCDate(currentStart.getUTCDate() + 6);
  currentEnd.setUTCHours(23, 59, 59, 999);

  const previousStart = new Date(currentStart);
  previousStart.setUTCDate(currentStart.getUTCDate() - 7);
  previousStart.setUTCHours(0, 0, 0, 0);

  const previousEnd = new Date(previousStart);
  previousEnd.setUTCDate(previousStart.getUTCDate() + 6);
  previousEnd.setUTCHours(23, 59, 59, 999);

  return {
    currentStart,
    currentEnd,
    previousStart,
    previousEnd
  };
}

function computeWeekMetrics(startDate, endDate) {
  const dayKeys = buildWeekDayKeys(startDate, 7);
  const moodByDay = buildMoodAverageByDayMap(new Set(dayKeys));
  const sleepDayKeys = new Set();
  const moodDailyValues = dayKeys
    .map((key) => Number(moodByDay.get(key)) || 0)
    .filter((value) => value > 0);

  let sleepSum = 0;
  let sleepCount = 0;
  sleepHistory.forEach((entry, index) => {
    const sleepDate = sleepDates[index];
    if (!isInRange(sleepDate, startDate, endDate)) return;
    sleepSum += Number(entry) || 0;
    sleepCount += 1;
    const dayKey = dateToKey(sleepDate);
    if (dayKey) sleepDayKeys.add(dayKey);
  });

  const waterByDay = new Map();
  waterHistory.forEach((entry, index) => {
    const waterDate = waterDates[index];
    if (!isInRange(waterDate, startDate, endDate)) return;
    const dayKey = dateToKey(waterDate);
    if (!dayKey) return;
    waterByDay.set(dayKey, Number(entry) || 0);
  });

  const tasksInPeriod = taskEntries.filter((entry) => (
    !isTaskScheduledForFutureDate(entry)
    && isInRange(getTaskAnalyticsDate(entry), startDate, endDate)
  ));
  const completedInPeriod = tasksInPeriod.filter((entry) => !!entry.completed).length;
  const taskDayKeys = new Set(tasksInPeriod.map((entry) => getTaskDateKey(entry)).filter(Boolean));

  const rescuesInPeriod = rescueEvents.filter((entry) => isInRange(entry.time, startDate, endDate)).length;
  const rescueDayKeys = new Set(rescueEvents
    .filter((entry) => isInRange(entry.time, startDate, endDate))
    .map((entry) => dateToKey(entry.time))
    .filter(Boolean));

  return {
    moodScore: moodDailyValues.length ? safeAvg(moodDailyValues) : 0,
    sleepAvg: sleepCount ? sleepSum / sleepCount : 0,
    waterDailyAvg: waterByDay.size ? [...waterByDay.values()].reduce((a, b) => a + b, 0) / 7 : 0,
    taskCompletion: tasksInPeriod.length ? completedInPeriod / tasksInPeriod.length : 0,
    rescues: rescuesInPeriod,
    taskCount: tasksInPeriod.length,
    moodDays: moodDailyValues.length,
    sleepDays: sleepDayKeys.size,
    waterDays: waterByDay.size,
    taskDays: taskDayKeys.size,
    rescueDays: rescueDayKeys.size
  };
}

function setListItems(listElement, items, fallbackText) {
  if (!listElement) return;
  if (!items.length) {
    listElement.innerHTML = `<li>${fallbackText}</li>`;
    return;
  }
  listElement.innerHTML = items.map((item) => `<li>${item}</li>`).join("");
}

function renderWeeklyTargets() {
  if (!weeklyTargetsDisplay) return;
  weeklyTargetsDisplay.innerText = `Your intentions: Water ${weeklyTargets.waterGoal || "-"} glasses/day • Sleep ${weeklyTargets.sleepTarget || "-"} hrs • Tasks ${weeklyTargets.taskTarget || "-"}/day`;
}

function buildWeekDayKeys(startDate, totalDays = 7) {
  const keys = [];
  const cursor = new Date(startDate);
  cursor.setUTCHours(0, 0, 0, 0);
  for (let index = 0; index < totalDays; index += 1) {
    const dayKey = dateToKey(cursor);
    if (dayKey) keys.push(dayKey);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return keys;
}

function renderWeeklyGoalScorecard(currentStart, currentEnd) {
  if (!weeklyGoalScorecard) return;

  const dayKeys = buildWeekDayKeys(currentStart, 7);
  if (!dayKeys.length) {
    setListItems(weeklyGoalScorecard, [], "Your weekly check-in snapshot will appear here as entries come in.");
    return;
  }

  const waterByDay = new Map();
  waterHistory.forEach((entry, index) => {
    const waterDate = waterDates[index];
    if (!isInRange(waterDate, currentStart, currentEnd)) return;
    const dayKey = dateToKey(waterDate);
    if (!dayKey) return;
    waterByDay.set(dayKey, Number(entry) || 0);
  });

  const sleepByDay = new Map();
  sleepHistory.forEach((entry, index) => {
    const sleepDate = sleepDates[index];
    if (!isInRange(sleepDate, currentStart, currentEnd)) return;
    const dayKey = dateToKey(sleepDate);
    if (!dayKey) return;
    sleepByDay.set(dayKey, Number(entry) || 0);
  });

  const tasksDoneByDay = new Map();
  taskEntries.forEach((entry) => {
    if (isTaskScheduledForFutureDate(entry)) return;
    const taskDate = getTaskAnalyticsDate(entry);
    if (!isInRange(taskDate, currentStart, currentEnd)) return;
    if (!entry.completed) return;
    const dayKey = getTaskDateKey(entry);
    if (!dayKey) return;
    tasksDoneByDay.set(dayKey, (tasksDoneByDay.get(dayKey) || 0) + 1);
  });

  const waterTarget = Number(weeklyTargets.waterGoal) > 0
    ? Number(weeklyTargets.waterGoal)
    : 0;
  const sleepTarget = Math.max(1, Number(weeklyTargets.sleepTarget) || 8);
  const taskTarget = Math.max(1, Number(weeklyTargets.taskTarget) || 5);

  const hydrationHits = waterTarget > 0
    ? dayKeys.filter((key) => (Number(waterByDay.get(key)) || 0) >= waterTarget).length
    : null;
  const sleepHits = dayKeys.filter((key) => (Number(sleepByDay.get(key)) || 0) >= sleepTarget).length;
  const taskHits = dayKeys.filter((key) => (Number(tasksDoneByDay.get(key)) || 0) >= taskTarget).length;

  const totalDays = dayKeys.length;
  const scoreItems = [
    hydrationHits === null
      ? "Hydration: no personal goal set yet; your check-ins can stay flexible."
      : `Hydration goal: met on ${hydrationHits} of ${totalDays} days (${Math.round((hydrationHits / totalDays) * 100)}%) · ${waterTarget} glasses per day.`,
    `Sleep goal: met on ${sleepHits} of ${totalDays} days (${Math.round((sleepHits / totalDays) * 100)}%) · ${sleepTarget} hours per night.`,
    `Task goal: met on ${taskHits} of ${totalDays} days (${Math.round((taskHits / totalDays) * 100)}%) · ${taskTarget} tasks per day.`
  ];

  setListItems(weeklyGoalScorecard, scoreItems, "Your weekly check-in snapshot will appear here as entries come in.");
}

function updateWeeklyReview() {
  const user = auth.currentUser;
  if (!user) return;

  const { currentStart, currentEnd, previousStart, previousEnd } = getWeekRanges();
  const current = computeWeekMetrics(currentStart, currentEnd);
  const previous = computeWeekMetrics(previousStart, previousEnd);

  if (weeklyRange) {
    const startLabelDate = dateKeyToDate(dateToKey(currentStart)) || currentStart;
    const endLabelDate = dateKeyToDate(dateToKey(currentEnd)) || currentEnd;
    const dateFormat = new Intl.DateTimeFormat(undefined, {
      day: "2-digit",
      month: "2-digit",
      year: "numeric"
    });
    weeklyRange.innerText = `A gentle look at ${dateFormat.format(startLabelDate)} – ${dateFormat.format(endLabelDate)}`;
  }

  const improved = [];
  const hasEnoughCurrentDays = (metricDays) => Number(metricDays) >= 3;
  if (hasEnoughCurrentDays(current.sleepDays) && current.sleepAvg > previous.sleepAvg + 0.2) improved.push(`Sleep check-ins averaged ${current.sleepAvg.toFixed(1)} hours this week.`);
  if (hasEnoughCurrentDays(current.waterDays) && current.waterDailyAvg > previous.waterDailyAvg + 0.4) improved.push(`Hydration check-ins averaged ${current.waterDailyAvg.toFixed(1)} glasses/day.`);
  if (hasEnoughCurrentDays(current.taskDays) && current.taskCompletion > previous.taskCompletion + 0.08) improved.push(`You completed ${Math.round(current.taskCompletion * 100)}% of logged tasks this week.`);
  if (hasEnoughCurrentDays(current.moodDays) && current.moodScore > previous.moodScore + 0.15) improved.push("Your mood check-ins were a little brighter this week.");
  if (hasEnoughCurrentDays(current.rescueDays) && current.rescues < previous.rescues) improved.push("You used fewer reset checklists than last week.");

  const dropped = [];
  if (hasEnoughCurrentDays(current.sleepDays) && current.sleepAvg < previous.sleepAvg - 0.2) dropped.push(`Sleep check-ins averaged ${current.sleepAvg.toFixed(1)} hours this week, a little less than last week.`);
  if (hasEnoughCurrentDays(current.waterDays) && current.waterDailyAvg < previous.waterDailyAvg - 0.4) dropped.push(`Hydration check-ins averaged ${current.waterDailyAvg.toFixed(1)} glasses/day, a little less than last week.`);
  if (hasEnoughCurrentDays(current.taskDays) && current.taskCompletion < previous.taskCompletion - 0.08) dropped.push(`You completed ${Math.round(current.taskCompletion * 100)}% of logged tasks this week; your pace may simply have shifted.`);
  if (hasEnoughCurrentDays(current.moodDays) && current.moodScore < previous.moodScore - 0.15) dropped.push("Your mood check-ins felt a little heavier this week.");
  if (hasEnoughCurrentDays(current.rescueDays) && current.rescues > previous.rescues) dropped.push("You used more reset checklists this week; notice whether anything would help you feel supported.");

  const actions = [];
  if (hasEnoughCurrentDays(current.sleepDays) && current.sleepAvg < previous.sleepAvg - 0.2) {
    const sleepSuggestion = getEvidenceBasedWellbeingSuggestions({ topic: "sleep" })[0];
    actions.push(formatWellbeingSuggestion(sleepSuggestion));
  }
  if (hasEnoughCurrentDays(current.taskDays) && current.taskCompletion < previous.taskCompletion - 0.08) {
    const taskSuggestion = getEvidenceBasedWellbeingSuggestions({ topic: "tasks" })[0];
    actions.push(formatWellbeingSuggestion(taskSuggestion));
  }
  if (hasEnoughCurrentDays(current.moodDays) && current.moodScore < 2) {
    const moodSuggestion = getEvidenceBasedWellbeingSuggestions({
      moodLabel: "Low",
      moodLogged: true
    })[0];
    actions.push(formatWellbeingSuggestion(moodSuggestion));
  }

  const patternInsights = [];
  const behaviorPatterns = buildBehaviorPatternMemoryFromLocal(30);

  if (behaviorPatterns?.waterMood && (behaviorPatterns.waterMood.highCount >= 2) && (behaviorPatterns.waterMood.lowCount >= 2)) {
    const hydrationHigher = Number(behaviorPatterns.waterMood.highAvg) >= Number(behaviorPatterns.waterMood.lowAvg);
    patternInsights.push(
      hydrationHigher
        ? "In these entries, mood check-ins were a little higher on days with more water logged."
        : "In these entries, mood check-ins were a little higher on days with less water logged."
    );
  } else {
    patternInsights.push("A few more days of mood and water notes may help this pattern take shape.");
  }

  if (behaviorPatterns?.sleepMood && (behaviorPatterns.sleepMood.highCount >= 2) && (behaviorPatterns.sleepMood.lowCount >= 2)) {
    const sleepHigher = Number(behaviorPatterns.sleepMood.highAvg) >= Number(behaviorPatterns.sleepMood.lowAvg);
    patternInsights.push(
      sleepHigher
        ? "In these entries, mood check-ins were a little higher on days with more sleep logged."
        : "In these entries, mood check-ins were a little higher on days with less sleep logged."
    );
  } else {
    patternInsights.push("A few more days of mood and sleep notes may help this pattern take shape.");
  }

  {
    const moodByDay = buildMoodAverageByDayMap(new Set(getRecentDayKeys(30)));
    const completedTasksByDay = new Map();
    taskEntries.forEach((entry) => {
      if (!entry?.completed) return;
      const key = dateToKey(entry.completedAt || entry.time);
      if (!key) return;
      completedTasksByDay.set(key, (completedTasksByDay.get(key) || 0) + 1);
    });
    const moodOnTaskDays = [];
    const moodOnOtherDays = [];
    moodByDay.forEach((moodAvg, dayKey) => {
      const value = Number(moodAvg) || 0;
      if (value <= 0) return;
      if ((completedTasksByDay.get(dayKey) || 0) > 0) moodOnTaskDays.push(value);
      else moodOnOtherDays.push(value);
    });
    if (moodOnTaskDays.length >= 2 && moodOnOtherDays.length >= 2) {
      const taskDayMood = safeAvg(moodOnTaskDays);
      const otherDayMood = safeAvg(moodOnOtherDays);
      patternInsights.push(
        taskDayMood >= otherDayMood
          ? "Mood check-ins tended to be a little higher on days when you completed a task; this is an observation, not a cause."
          : "Mood check-ins tended to be a little lower on days when you completed a task; this is an observation, not a cause."
      );
    } else {
      patternInsights.push("A few more mood and routine notes may help show whether your daily rhythm feels different on task days.");
    }
  }

  {
    const musicDayKeys = new Set([...musicSessionDayKeys]);
    const moodByDay = buildMoodAverageByDayMap(new Set(getRecentDayKeys(30)));
    const moodWithMusic = [];
    const moodWithoutMusic = [];

    moodByDay.forEach((moodAvg, dayKey) => {
      const value = Number(moodAvg) || 0;
      if (value <= 0) return;
      if (musicDayKeys.has(dayKey)) moodWithMusic.push(value);
      else moodWithoutMusic.push(value);
    });

    if (moodWithMusic.length >= 2 && moodWithoutMusic.length >= 2) {
      const withMusicAvg = safeAvg(moodWithMusic);
      const withoutMusicAvg = safeAvg(moodWithoutMusic);
      const improvesWithMusic = withMusicAvg >= withoutMusicAvg;
      patternInsights.push(
        improvesWithMusic
          ? "Mood check-ins tended to be higher on days when you listened to music."
          : "Mood check-ins tended to be lower on days when you listened to music."
      );
    } else {
      patternInsights.push("A few more music sessions may help this mood pattern take shape.");
    }
  }

  setListItems(weeklyImproved, improved, "Your week is still taking shape. Check back when a few more moments are logged.");
  setListItems(weeklyDropped, dropped, "Nothing stands out as a dip this week. Your pace can vary from day to day.");
  setListItems(weeklyActions, actions.slice(0, 3), "Choose one small intention for next week, or wait until you feel ready.");
  const patternSummary = patternInsights.length
    ? [...patternInsights.slice(0, 3), "These are gentle patterns in your notes, not proof that one habit caused another."]
    : [];
  setListItems(weeklyPatternInsights, patternSummary, "Mood patterns will appear as more check-ins are logged.");
  renderWeeklyGoalScorecard(currentStart, currentEnd);
  renderWeeklyTargets();
}

function getWeeklyRecapItems(list, filter = () => true) {
  if (!list) return [];
  return Array.from(list.querySelectorAll("li"))
    .map((item) => item.textContent.trim())
    .filter((text) => text && filter(text));
}

function renderWeeklyRecapList(list, items, fallback) {
  if (!list) return;
  list.replaceChildren();
  const content = items.length ? items : [fallback];
  content.forEach((text) => {
    const item = document.createElement("li");
    item.textContent = text;
    list.appendChild(item);
  });
}

function markWeeklyHelpRecapSeen(userId) {
  const safeUserId = String(userId || "").trim();
  if (!safeUserId) return;
  const weekKey = dateToKey(getWeekRanges().currentStart);
  if (!weekKey) return;
  try {
    localStorage.setItem(`lumevine.weeklyHelpRecapSeen.v1.${safeUserId}`, weekKey);
  } catch (err) {
    structuredLog("warn", "weekly.recap.seen", err?.message || String(err));
  }
}

function maybeShowWeeklyHelpRecap(userId) {
  const safeUserId = String(userId || "").trim();
  if (
    !safeUserId
    || auth.currentUser?.uid !== safeUserId
    || welcomeGuideModal?.style.display === "flex"
  ) return;
  const modal = document.getElementById("weeklyHelpRecapModal");
  if (!modal || modal.style.display === "flex") return;

  const { currentStart, currentEnd, previousStart, previousEnd } = getWeekRanges();
  const weekKey = dateToKey(currentStart);
  if (!weekKey) return;
  try {
    if (localStorage.getItem(`lumevine.weeklyHelpRecapSeen.v1.${safeUserId}`) === weekKey) return;
  } catch (err) {
    structuredLog("warn", "weekly.recap.seen_read", err?.message || String(err));
  }

  const metrics = [
    computeWeekMetrics(currentStart, currentEnd),
    computeWeekMetrics(previousStart, previousEnd)
  ];
  const hasRecentEntries = metrics.some((week) => (
    week.moodDays + week.sleepDays + week.waterDays + week.taskDays + week.rescueDays > 0
  ));
  if (!hasRecentEntries) return;
  openWeeklyHelpRecapModal();
}

function openWeeklyHelpRecapModal() {
  const modal = document.getElementById("weeklyHelpRecapModal");
  if (!modal) return;

  const supportive = [
    ...getWeeklyRecapItems(weeklyImproved, (text) => !text.startsWith("Your week is still taking shape")),
    ...getWeeklyRecapItems(progressMilestones, (text) => text.startsWith("✅"))
  ];
  const patterns = getWeeklyRecapItems(weeklyPatternInsights, (text) => (
    !/^(A few more|These are gentle patterns|Mood patterns will appear)/i.test(text)
  ));

  const range = document.getElementById("weeklyHelpRecapRange");
  if (range) {
    range.textContent = weeklyRange?.textContent?.trim() || "A gentle look at your recent check-ins.";
  }
  renderWeeklyRecapList(
    document.getElementById("weeklyHelpRecapSupportive"),
    supportive,
    "No single change stood out this week. You can still notice what felt supportive to you."
  );
  renderWeeklyRecapList(
    document.getElementById("weeklyHelpRecapPatterns"),
    patterns,
    "Your notes are still taking shape. Keep only the check-ins that feel useful to you."
  );
  modal.style.display = "flex";
  modal.setAttribute("aria-hidden", "false");
  markWeeklyHelpRecapSeen(auth.currentUser?.uid);
  modal.querySelector("button[aria-label='Close weekly recap']")?.focus();
}

function closeWeeklyHelpRecapModal(event) {
  const modal = document.getElementById("weeklyHelpRecapModal");
  if (!modal || (event && event.target !== modal)) return;
  modal.style.display = "none";
  modal.setAttribute("aria-hidden", "true");
  document.querySelector(".weekly-recap-open-btn")?.focus();
}

async function loadWeeklyTargets(userId) {
  weeklyTargets = { waterGoal: 0, sleepTarget: 8, taskTarget: 5 };
  try {
    const snap = await fsGetDoc(doc(db, "users", userId, "settings", "weeklyTargets"), 'weeklyTargets');
    if (snap.exists) {
      const data = snap.data || {};
      weeklyTargets = {
        waterGoal: Number(data.waterGoal) || 0,
        sleepTarget: Number(data.sleepTarget) || 8,
        taskTarget: Number(data.taskTarget) || 5
      };
    }
  } catch (err) {
    notifyFirestoreError(err);
  }
  renderWeeklyTargets();
  updateWeeklyReview();
}

function renderCrashRescuePlan() {
  if (activeCrashRescue && dateToKey(activeCrashRescue.time) !== getTodayKey()) {
    activeCrashRescue = null;
    clearActiveCrashRescueExpiry();
  }
  if (!crashRescuePlan) return;
  crashRescuePlan.innerHTML = "";
  const hasActiveRescue = !!(activeCrashRescue && !activeCrashRescue.completed);
  if (crashRescueStartBtn) {
    crashRescueStartBtn.disabled = hasActiveRescue;
    crashRescueStartBtn.setAttribute("aria-disabled", String(hasActiveRescue));
    crashRescueStartBtn.title = hasActiveRescue ? "Finish the current reset checklist first." : "";
  }
  if (!activeCrashRescue || activeCrashRescue.completed) return;

  const done = new Set(activeCrashRescue.completedSteps || []);
  const orderedSteps = activeCrashRescue.steps
    .map((text, index) => ({ text, index, completed: done.has(index) }))
    .sort((left, right) => Number(left.completed) - Number(right.completed));

  orderedSteps.forEach(({ text, index, completed }) => {
    const item = document.createElement("li");
    item.className = completed ? "crash-step is-complete" : "crash-step";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "crash-step-toggle";
    toggle.setAttribute("aria-label", completed ? `Mark ${text} incomplete` : `Mark ${text} complete`);
    toggle.setAttribute("aria-pressed", String(completed));
    toggle.disabled = activeCrashRescue.updating === true;
    toggle.textContent = completed ? "✓" : "";
    toggle.addEventListener("click", () => {
      void toggleCrashRescueStep(index);
    });

    const label = document.createElement("span");
    label.className = "crash-step-label";
    label.textContent = text;
    item.append(toggle, label);
    crashRescuePlan.appendChild(item);
  });
}

function clearActiveCrashRescueExpiry() {
  if (activeCrashRescueExpiryTimeoutId !== null) {
    clearTimeout(activeCrashRescueExpiryTimeoutId);
    activeCrashRescueExpiryTimeoutId = null;
  }
}

function scheduleActiveCrashRescueExpiry() {
  clearActiveCrashRescueExpiry();
  if (!activeCrashRescue || activeCrashRescue.completed) return;
  const rescueId = activeCrashRescue.id;
  activeCrashRescueExpiryTimeoutId = setTimeout(() => {
    activeCrashRescueExpiryTimeoutId = null;
    if (activeCrashRescue?.id !== rescueId) return;
    if (dateToKey(activeCrashRescue.time) !== getTodayKey()) activeCrashRescue = null;
    renderCrashRescuePlan();
    if (activeCrashRescue?.id === rescueId) scheduleActiveCrashRescueExpiry();
  }, getMillisecondsUntilNextMidnight());
}

function clearBurnoutPlanExpiry() {
  if (burnoutPlanExpiryTimeoutId !== null) {
    clearTimeout(burnoutPlanExpiryTimeoutId);
    burnoutPlanExpiryTimeoutId = null;
  }
}

function scheduleBurnoutPlanExpiry() {
  clearBurnoutPlanExpiry();
  burnoutPlanExpiryTimeoutId = setTimeout(() => {
    burnoutPlanExpiryTimeoutId = null;
    if (!burnoutPlanActive) return;
    burnoutPlanActive = false;
    burnoutRecoveryCompletedSteps.clear();
    updateBurnoutRadarUI();
  }, WELLNESS_ACTION_STATE_TTL_MS);
}

async function toggleCrashRescueStep(stepIndex) {
  const user = auth.currentUser;
  const rescue = activeCrashRescue;
  if (!user || !rescue || rescue.completed || rescue.updating || !Number.isInteger(stepIndex)) return;

  const previouslyCompletedSteps = [...rescue.completedSteps];
  rescue.updating = true;
  rescue.completedSteps = rescue.completedSteps.includes(stepIndex)
    ? rescue.completedSteps.filter((index) => index !== stepIndex)
    : [...rescue.completedSteps, stepIndex];
  rescue.completed = rescue.completedSteps.length === rescue.steps.length;
  renderCrashRescuePlan();

  try {
    await updateDoc(doc(db, "users", user.uid, "rescueEvents", rescue.id), {
      completedSteps: rescue.completedSteps,
      completed: rescue.completed
    });
    rescue.updating = false;
    renderCrashRescuePlan();
    if (rescue.completed) {
      clearActiveCrashRescueExpiry();
      activeCrashRescue = null;
      renderCrashRescuePlan();
      showToast("All done. Your reset checklist is clear.");
    }
  } catch (err) {
    rescue.completedSteps = previouslyCompletedSteps;
    rescue.completed = false;
    rescue.updating = false;
    renderCrashRescuePlan();
    notifyFirestoreError(err);
  }
}

async function loadRescueEvents(userId) {
  rescueEvents.length = 0;
  activeCrashRescue = null;
  clearActiveCrashRescueExpiry();
  try {
    const snap = await getDocs(collection(db, "users", userId, "rescueEvents"));
    snap.docs.forEach((docSnap) => {
      const data = docSnap.data();
      const time = toDateSafe(data.time);
      if (!time) return;
      rescueEvents.push({
        id: docSnap.id,
        time,
        level: data.level || "",
        protocol: data.protocol || "",
        steps: Array.isArray(data.steps)
          ? data.steps.filter((step) => typeof step === "string").map(stripLegacyGuidanceAttribution)
          : [],
        completedSteps: Array.isArray(data.completedSteps)
          ? data.completedSteps.filter((index) => Number.isInteger(index))
          : [],
        completed: data.completed === true
      });
    });
    activeCrashRescue = [...rescueEvents]
      .filter((entry) => (
        entry.steps.length
        && !entry.completed
        && dateToKey(entry.time) === getTodayKey()
      ))
      .sort((left, right) => right.time.getTime() - left.time.getTime())[0] || null;
    scheduleActiveCrashRescueExpiry();
  } catch (err) {
    notifyFirestoreError(err);
  }
  renderCrashRescuePlan();
  updateWeeklyReview();
  updateClearDataButtonState();
}

async function loadMusicSessions(userId) {
  musicSessionDates.length = 0;
  musicSessionDayKeys.clear();
  if (!userId) {
    updateWeeklyReview();
    return;
  }

  try {
    const snapshot = await getDocs(collection(db, "users", userId, "musicSessions"));
    const docs = snapshot.docs
      .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
      .sort((a, b) => {
        const aTime = getOptionalTimestampMs(a.time) || 0;
        const bTime = getOptionalTimestampMs(b.time) || 0;
        return aTime - bTime;
      });

    docs.forEach((entry) => {
      const dayKey = String(entry.dayKey || entry.id || "").trim();
      if (!dayKey) return;
      musicSessionDayKeys.add(dayKey);
      const playedAt = toDateSafe(entry.time) || dateKeyToDate(dayKey) || getServerNowDate();
      musicSessionDates.push(playedAt);
    });
  } catch (err) {
    notifyFirestoreError(err);
  }

  updateWeeklyReview();
}

async function setNextWeekTargets() {
  const user = auth.currentUser;
  if (!user) {
    showToast("Please sign in first.");
    return;
  }

  const { currentStart, currentEnd } = getWeekRanges();
  const current = computeWeekMetrics(currentStart, currentEnd);
  const waterGoalTarget = Math.max(8, Math.min(16, Math.round(current.waterDailyAvg || 8) + 1));
  const sleepTarget = Math.max(7, Math.min(9, Math.round(((current.sleepAvg || 7) + 0.5) * 2) / 2));
  const taskTarget = Math.max(3, Math.min(10, Math.round((current.taskCount / 7) || 4)));

  weeklyTargets = {
    waterGoal: waterGoalTarget,
    sleepTarget,
    taskTarget
  };

  try {
    await setDoc(doc(db, "users", user.uid, "settings", "weeklyTargets"), {
      ...weeklyTargets,
      updatedAt: serverTimestamp()
    }, { merge: true });

    waterGoal = waterGoalTarget;
    waterGoalInput.value = String(waterGoalTarget);
    await setDoc(doc(db, "users", user.uid, "settings", "water"), {
      goal: waterGoalTarget,
      goalDateKey: getTodayKey()
    }, { merge: true });

    updateWaterProgress();
    updateWeeklyReview();
    showToast(`Targets set: Water ${waterGoalTarget}, Sleep ${sleepTarget}h, Tasks ${taskTarget}/day.`);
  } catch (err) {
    notifyFirestoreError(err);
  }
}

const QUEST_LIBRARY = [
  { id: "sleep60_1", text: "Log at least 6 hours of sleep today.", type: "recovery", requirement: { kind: "sleep", min: 6 } },
  { id: "sleep60_2", text: "Hit a 6-hour sleep minimum tonight.", type: "recovery", requirement: { kind: "sleep", min: 6 } },
  { id: "sleep65_1", text: "Log at least 6.5 hours of sleep today.", type: "recovery", requirement: { kind: "sleep", min: 6.5 } },
  { id: "sleep65_2", text: "Get to 6.5+ hours of rest today.", type: "recovery", requirement: { kind: "sleep", min: 6.5 } },
  { id: "sleep70_1", text: "Log at least 7 hours of sleep today.", type: "recovery", requirement: { kind: "sleep", min: 7 } },
  { id: "sleep70_2", text: "Reach a full 7 hours of sleep today.", type: "recovery", requirement: { kind: "sleep", min: 7 } },
  { id: "sleep75_1", text: "Log at least 7.5 hours of sleep today.", type: "recovery", requirement: { kind: "sleep", min: 7.5 } },
  { id: "sleep75_2", text: "Aim for 7.5+ sleep hours today.", type: "recovery", requirement: { kind: "sleep", min: 7.5 } },
  { id: "sleep80_1", text: "Log at least 8 hours of sleep today.", type: "recovery", requirement: { kind: "sleep", min: 8 } },
  { id: "sleep80_2", text: "Sleep 8 hours today for full recovery.", type: "recovery", requirement: { kind: "sleep", min: 8 } },
  { id: "sleep85_1", text: "Log at least 8.5 hours of sleep today.", type: "recovery", requirement: { kind: "sleep", min: 8.5 } },
  { id: "sleep85_2", text: "Stretch sleep to 8.5 hours today.", type: "recovery", requirement: { kind: "sleep", min: 8.5 } },
  { id: "sleep90_1", text: "Log at least 9 hours of sleep today.", type: "recovery", requirement: { kind: "sleep", min: 9 } },
  { id: "sleep90_2", text: "Reach 9 sleep hours today.", type: "recovery", requirement: { kind: "sleep", min: 9 } },
  { id: "sleep60_3", text: "Record six hours of sleep or more today.", type: "recovery", requirement: { kind: "sleep", min: 6 } },
  { id: "sleep70_3", text: "Log seven hours of rest for recovery.", type: "recovery", requirement: { kind: "sleep", min: 7 } },
  { id: "sleep80_3", text: "Track eight hours of sleep today.", type: "recovery", requirement: { kind: "sleep", min: 8 } },
  { id: "sleep85_3", text: "Give yourself at least 8.5 hours of rest.", type: "recovery", requirement: { kind: "sleep", min: 8.5 } },

  { id: "water5_1", text: "Log at least 5 glasses of water today.", type: "hydration", requirement: { kind: "water", min: 5 } },
  { id: "water5_2", text: "Drink and log 5 glasses today.", type: "hydration", requirement: { kind: "water", min: 5 } },
  { id: "water6_1", text: "Log at least 6 glasses of water today.", type: "hydration", requirement: { kind: "water", min: 6 } },
  { id: "water6_2", text: "Hit 6 glasses of water today.", type: "hydration", requirement: { kind: "water", min: 6 } },
  { id: "water7_1", text: "Log at least 7 glasses of water today.", type: "hydration", requirement: { kind: "water", min: 7 } },
  { id: "water7_2", text: "Reach 7 glasses of water today.", type: "hydration", requirement: { kind: "water", min: 7 } },
  { id: "water8_1", text: "Log at least 8 glasses of water today.", type: "hydration", requirement: { kind: "water", min: 8 } },
  { id: "water8_2", text: "Get to 8 glasses of water today.", type: "hydration", requirement: { kind: "water", min: 8 } },
  { id: "water9_1", text: "Log at least 9 glasses of water today.", type: "hydration", requirement: { kind: "water", min: 9 } },
  { id: "water9_2", text: "Push hydration to 9 glasses today.", type: "hydration", requirement: { kind: "water", min: 9 } },
  { id: "water10_1", text: "Log at least 10 glasses of water today.", type: "hydration", requirement: { kind: "water", min: 10 } },
  { id: "water10_2", text: "Complete a 10-glass hydration day.", type: "hydration", requirement: { kind: "water", min: 10 } },
  { id: "water4_1", text: "Log four glasses of water today.", type: "hydration", requirement: { kind: "water", min: 4 } },
  { id: "water7_3", text: "Track seven glasses of water before day-end.", type: "hydration", requirement: { kind: "water", min: 7 } },
  { id: "water8_3", text: "Reach eight logged glasses of water today.", type: "hydration", requirement: { kind: "water", min: 8 } },
  { id: "water10_3", text: "Log ten glasses to meet today's hydration quest.", type: "hydration", requirement: { kind: "water", min: 10 } },

  { id: "mood_1", text: "Log your mood at least once today.", type: "mind", requirement: { kind: "mood" } },
  { id: "mood_2", text: "Check in with your mood today.", type: "mind", requirement: { kind: "mood" } },
  { id: "mood_3", text: "Record one mood entry for today.", type: "mind", requirement: { kind: "mood" } },
  { id: "mood_4", text: "Track your emotional state once today.", type: "mind", requirement: { kind: "mood" } },
  { id: "mood_5", text: "Pause for a mood check-in and log it.", type: "mind", requirement: { kind: "mood" } },
  { id: "mood_6", text: "Add one mood entry to today's log.", type: "mind", requirement: { kind: "mood" } },
  { id: "mood_7", text: "Notice how you feel and record it today.", type: "mind", requirement: { kind: "mood" } },

  { id: "grat1_1", text: "Write one gratitude note today.", type: "mind", requirement: { kind: "gratitude", min: 1 } },
  { id: "grat1_2", text: "Capture 1 gratitude win today.", type: "mind", requirement: { kind: "gratitude", min: 1 } },
  { id: "grat2_1", text: "Write two gratitude notes today.", type: "mind", requirement: { kind: "gratitude", min: 2 } },
  { id: "grat2_2", text: "List 2 things you are thankful for today.", type: "mind", requirement: { kind: "gratitude", min: 2 } },
  { id: "grat3_1", text: "Write three gratitude notes today.", type: "mind", requirement: { kind: "gratitude", min: 3 } },
  { id: "grat3_2", text: "Log 3 gratitude moments today.", type: "mind", requirement: { kind: "gratitude", min: 3 } },
  { id: "grat4_1", text: "Write four gratitude notes today.", type: "mind", requirement: { kind: "gratitude", min: 4 } },
  { id: "grat4_2", text: "Complete 4 gratitude entries today.", type: "mind", requirement: { kind: "gratitude", min: 4 } },
  { id: "grat5_1", text: "Write five gratitude notes today.", type: "mind", requirement: { kind: "gratitude", min: 5 } },
  { id: "grat5_2", text: "Log 5 gratitude points today.", type: "mind", requirement: { kind: "gratitude", min: 5 } },
  { id: "grat6_1", text: "Write six gratitude notes today.", type: "mind", requirement: { kind: "gratitude", min: 6 } },
  { id: "grat6_2", text: "Hit 6 gratitude entries today.", type: "mind", requirement: { kind: "gratitude", min: 6 } },
  { id: "grat1_3", text: "Log one thing you appreciate today.", type: "mind", requirement: { kind: "gratitude", min: 1 } },
  { id: "grat2_3", text: "Write down two gratitude notes today.", type: "mind", requirement: { kind: "gratitude", min: 2 } },
  { id: "grat3_3", text: "Record three things you are grateful for.", type: "mind", requirement: { kind: "gratitude", min: 3 } },
  { id: "grat4_3", text: "Add four gratitude moments to your journal.", type: "mind", requirement: { kind: "gratitude", min: 4 } },
  { id: "grat5_3", text: "Write five gratitude notes in today's log.", type: "mind", requirement: { kind: "gratitude", min: 5 } },

  { id: "task1_1", text: "Complete all your tasks today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task1_2", text: "Finish all your tasks today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task2_1", text: "Wrap up all your tasks today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task2_2", text: "Clear your full task list today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task3_1", text: "Complete all pending tasks today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task3_2", text: "Close every task on your list today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task4_1", text: "Complete all your tasks today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task4_2", text: "Finish all your tasks before day-end.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task5_1", text: "Complete all your tasks today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task5_2", text: "Get every task done today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task6_1", text: "Complete all your tasks today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task6_2", text: "Clear all unfinished tasks today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task7_1", text: "Complete all your tasks today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task7_2", text: "Finish your complete task list today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task8_1", text: "Complete all your tasks today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task8_2", text: "Complete every open task today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task9_1", text: "Complete all your tasks today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task9_2", text: "End the day with all tasks completed.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task10_1", text: "Complete all your tasks today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task10_2", text: "Finish all tasks on your plate today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task11_1", text: "Finish every open task on your list.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task11_2", text: "Complete your remaining tasks and log the progress.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task12_1", text: "Clear all pending tasks from your list today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task12_2", text: "Close out every task you have today.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task13_1", text: "Finish today's task list, one item at a time.", type: "focus", requirement: { kind: "tasksAll" } },
  { id: "task13_2", text: "Complete every task still open today.", type: "focus", requirement: { kind: "tasksAll" } },

];

function getQuestWeekStartKeySunday(dateValue = getServerNowDate()) {
  const date = toDateSafe(dateValue) || getServerNowDate();
  const sunday = new Date(date);
  sunday.setUTCHours(0, 0, 0, 0);
  sunday.setUTCDate(sunday.getUTCDate() - sunday.getUTCDay());
  return dateToKey(sunday) || getTodayKey();
}

function getQuestWeekDatesSundayStart() {
  const startKey = getQuestWeekStartKeySunday();
  const startDate = dateKeyToDate(startKey) || getServerNowDate();
  startDate.setUTCHours(0, 0, 0, 0);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(startDate);
    date.setUTCDate(startDate.getUTCDate() + index);
    return date;
  });
}

function pickRandomQuests(pool, count) {
  const shuffled = [...pool];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
  }
  return shuffled.slice(0, count);
}

function getHabitQuestSemanticKey(quest = {}) {
  const requirement = quest && typeof quest.requirement === "object" && quest.requirement
    ? quest.requirement
    : {};
  let kind = String(requirement.kind || "").trim().toLowerCase();

  if (!kind) {
    const baseId = String(quest.baseId || quest.id || "").toLowerCase();
    if (baseId.startsWith("water")) kind = "water";
    else if (baseId.startsWith("sleep")) kind = "sleep";
    else if (baseId.startsWith("grat")) kind = "gratitude";
    else if (baseId.startsWith("mood")) kind = "mood";
    else if (baseId.startsWith("task")) kind = "tasksall";
    else if (baseId.startsWith("challenge")) kind = "challenge";
    else if (baseId.startsWith("rescue")) kind = "rescue";
    else kind = String(quest.type || "general").trim().toLowerCase();
  }

  kind = kind.replace(/\s+/g, "");
  if (kind === "selfreport") return `selfreport:${String(quest.baseId || quest.id || "").toLowerCase()}`;
  if (kind === "taskscompleted" || kind === "tasksall") return "tasks";
  if (["water", "sleep", "gratitude", "rescue", "mood", "challenge"].includes(kind)) return kind;
  return kind || "general";
}

function pickUniqueAdaptiveQuestItems(pool, count) {
  const selected = [];
  const seenKeys = new Set();

  pickRandomQuests(pool, pool.length).forEach((item) => {
    const key = getHabitQuestSemanticKey(item);
    if (seenKeys.has(key) || selected.length >= count) return;
    seenKeys.add(key);
    selected.push(item);
  });

  return selected;
}

function createHabitQuestEntry(item, todayKey, index, completed = false) {
  return {
    id: `${item.id}-${todayKey}-${index + 1}`,
    baseId: item.id,
    text: item.text,
    type: item.type,
    requirement: item.requirement || null,
    prompt: item.prompt || "",
    completed: !!completed
  };
}

function getAdaptiveWellbeingQuestPool() {
  const moodMeta = getMoodStateMeta(getTodayMood());
  return getWellbeingSuggestionOptions({
    moodLabel: moodMeta.label,
    moodLogged: moodMeta.logged,
    pendingTasks: getTodayTaskEntries().filter((entry) => !entry?.completed).length
  }).map((suggestion, index) => ({
    id: `optional-wellbeing-${index + 1}`,
    text: `Optional: ${suggestion.action}`,
    type: "wellbeing",
    prompt: suggestion.prompt,
    requirement: { kind: "selfReport" }
  }));
}

function generateAdaptiveQuests(todayKey = getTodayKey()) {
  const weekStartKey = getQuestWeekStartKeySunday();
  if (questWeekStartKey !== weekStartKey) {
    questWeekStartKey = weekStartKey;
    weeklyQuestUsedIds = [];
    questCompletedDateKeys = [];
  }

  const selected = pickUniqueAdaptiveQuestItems(getAdaptiveWellbeingQuestPool(), 4)
    .map((item, index) => createHabitQuestEntry(item, todayKey, index));

  habitQuests.length = 0;
  selected.forEach((quest) => habitQuests.push(quest));
}

function renderQuestWeekStreak() {
  if (!questWeekStreakDays) return;

  const weekDates = getQuestWeekDatesSundayStart();
  const labels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const completedSet = new Set((questCompletedDateKeys || []).filter(Boolean));
  const todayKey = getTodayKey();

  questWeekStreakDays.innerHTML = "";

  weekDates.forEach((date, index) => {
    const key = dateToKey(date);

    const label = document.createElement("div");
    label.className = "challenge-streak-day";
    if (key === todayKey) label.classList.add("today");
    const weekday = document.createElement("span");
    weekday.className = "challenge-streak-weekday";
    weekday.innerText = labels[index] || "";
    label.appendChild(weekday);
    const circle = document.createElement("span");
    circle.className = "challenge-streak-circle";
    circle.setAttribute("aria-label", `${labels[index]} ${date.getUTCDate()}${key === todayKey ? ", today" : ""}${completedSet.has(key) ? ", progress completed" : ""}`);
    circle.title = `${labels[index]}, ${date.toLocaleDateString(undefined, { month: "long", day: "numeric", timeZone: "UTC" })}${key === todayKey ? " (Today)" : ""}`;
    if (key === todayKey) circle.classList.add("today");
    const dateLabel = document.createElement("span");
    dateLabel.className = "challenge-streak-circle-date";
    dateLabel.innerText = String(date.getUTCDate());
    circle.appendChild(dateLabel);
    if (completedSet.has(key)) {
      circle.classList.add("filled");
    }
    label.appendChild(circle);
    if (key === todayKey) {
      const todayLabel = document.createElement("span");
      todayLabel.className = "challenge-streak-today";
      todayLabel.innerText = "Today";
      label.appendChild(todayLabel);
    }
    questWeekStreakDays.appendChild(label);
  });
}

function renderHabitQuestUI() {
  const progressPercent = Math.max(0, Math.min(HABIT_QUEST_XP_TARGET, questXp));
  const bonusXp = Math.max(0, questXp - HABIT_QUEST_XP_TARGET);
  if (questXpEl) {
    const bonusLabel = bonusXp > 0 ? ` · +${bonusXp} bonus XP` : "";
    questXpEl.innerText = `Progress ${progressPercent}/${HABIT_QUEST_XP_TARGET}${bonusLabel}`;
  }
  updateQuestRecoveryBonusUI();
  if (questStreakEl) questStreakEl.innerText = questStreakCount > 0
    ? `A rhythm of ${questStreakCount} ${questStreakCount === 1 ? "day" : "days"}`
    : `${habitQuests.filter((entry) => entry.completed).length} of ${habitQuests.length || 4} steps completed today`;
  if (questProgressFill) {
    questProgressFill.style.width = `${progressPercent}%`;
    questProgressFill.parentElement?.setAttribute("aria-valuenow", String(progressPercent));
  }
  if (questShieldEl) {
    questShieldEl.innerText = questShieldAvailable
      ? "A missed day is covered if you need it. You can pause anytime."
      : questShieldLastUsedDateKey === getTodayKey()
        ? "Your break was covered. Your check-ins are still here."
        : "Streaks are optional. Reach 100 progress for support with one missed day, or pause anytime.";
  }
  if (questProgressHintEl) {
    questProgressHintEl.innerText = progressPercent >= 100
      ? "That’s enough for today. You can leave the rest for another time."
      : "Try another small step only if it feels helpful.";
  }
  renderQuestWeekStreak();

  if (!questListEl) return;
  questListEl.innerHTML = "";

  if (!habitQuests.length) {
    questListEl.innerHTML = "<li class=\"quest-item\"><span class=\"quest-text\">Your next small steps will appear after a check-in.</span></li>";
    return;
  }

  habitQuests.forEach((quest, index) => {
    const item = document.createElement("li");
    item.className = "quest-item";

    const text = document.createElement("span");
    text.className = `quest-text${quest.completed ? " quest-done" : ""}`;
    text.textContent = quest.text;

    const button = document.createElement("button");
    button.textContent = quest.completed ? "Done" : "Try this";
    button.disabled = !!quest.completed;
    button.onclick = () => completeHabitQuest(index);

    item.append(text, button);
    questListEl.appendChild(item);
  });
}

function updateQuestRecoveryBonusUI() {
  if (!questRecoveryBonusEl) return;
  if (questRecoveryBonusClaimed && questRecoveryBonusDateKey === getTodayKey()) {
    questRecoveryBonusEl.innerText = `Your optional check-in earned ${HABIT_QUEST_XP_REWARD} bonus XP today.`;
    questRecoveryBonusEl.classList.add("is-earned");
  } else if (burnoutRadarWarningActive) {
    questRecoveryBonusEl.innerText = "Optional: Take a small step that feels supportive, or leave this for another time.";
    questRecoveryBonusEl.classList.remove("is-earned");
  } else {
    questRecoveryBonusEl.innerText = "Optional: Take a small step that feels supportive, or leave this for another time.";
    questRecoveryBonusEl.classList.remove("is-earned");
  }
}

function isBurnoutRecoveryBonusEligible() {
  return burnoutRadarDataReady
    && burnoutRadarWarningActive
    && burnoutRadarCalculatedDateKey === getTodayKey();
}

async function saveHabitQuestState(userId) {
  if (!userId) return;
  try {
    await setDoc(doc(db, "users", userId, "settings", "habitQuest"), {
      dateKey: questDateKey,
      weekStartKey: questWeekStartKey,
      xp: questXp,
      recoveryBonusDateKey: questRecoveryBonusDateKey,
      recoveryBonusClaimed: questRecoveryBonusClaimed,
      shield: questShieldAvailable,
      shieldLastUsedDateKey: questShieldLastUsedDateKey,
      streakCount: questStreakCount,
      lastStreakDateKey: questLastStreakDateKey,
      weeklyQuestUsedIds,
      completedDateKeys: questCompletedDateKeys,
      quests: habitQuests,
      updatedAt: serverTimestamp()
    }, { merge: true });
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function awardBurnoutRecoveryBonus(userId, warningWasActive) {
  const todayKey = getTodayKey();
  if (!userId || !warningWasActive || questRecoveryBonusAwardInFlight) return;
  if (questRecoveryBonusClaimed && questRecoveryBonusDateKey === todayKey) return;

  questRecoveryBonusAwardInFlight = true;
  questRecoveryBonusDateKey = todayKey;
  questRecoveryBonusClaimed = true;
  const wasComplete = questXp >= HABIT_QUEST_XP_TARGET;
  questXp = Math.min(HABIT_QUEST_XP_MAX, questXp + HABIT_QUEST_XP_REWARD);
  const reachedMilestone = !wasComplete && questXp >= HABIT_QUEST_XP_TARGET;
  if (reachedMilestone) {
    markQuestProgressMilestone(todayKey);
  }
  renderHabitQuestUI();
  try {
    await saveHabitQuestState(userId);
    showToast(`You earned ${HABIT_QUEST_XP_REWARD} bonus XP for your Habit Journey.`);
  } finally {
    questRecoveryBonusAwardInFlight = false;
  }
}

function markQuestProgressMilestone(todayKey = getTodayKey()) {
  if (questCompletedDateKeys.includes(todayKey)) return false;
  questCompletedDateKeys.push(todayKey);
  questShieldAvailable = true;
  awardQuestStreakForToday(todayKey);
  while (questCompletedDateKeys.length > 7) questCompletedDateKeys.shift();
  return true;
}

function dayDiffFromKeys(fromKey, toKey) {
  if (!fromKey || !toKey) return Infinity;
  const fromDate = new Date(`${fromKey}T00:00:00.000Z`);
  const toDate = new Date(`${toKey}T00:00:00.000Z`);
  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) return Infinity;
  return Math.floor((toDate.getTime() - fromDate.getTime()) / 86400000);
}

function normalizeQuestStreakForToday(todayKey = getTodayKey()) {
  let changed = false;
  const currentWeekStart = getQuestWeekStartKeySunday();
  if (questWeekStartKey !== currentWeekStart) {
    questWeekStartKey = currentWeekStart;
    weeklyQuestUsedIds = [];
    questCompletedDateKeys = [];
    changed = true;
  }

  if (!questLastStreakDateKey) {
    if (questStreakCount !== 0) {
      questStreakCount = 0;
      changed = true;
    }
    return changed;
  }
  const diff = dayDiffFromKeys(questLastStreakDateKey, todayKey);
  if (diff === 2 && questShieldAvailable) {
    questShieldAvailable = false;
    questShieldLastUsedDateKey = todayKey;
    const lastStreakDate = new Date(`${questLastStreakDateKey}T00:00:00.000Z`);
    lastStreakDate.setUTCDate(lastStreakDate.getUTCDate() + 1);
    questLastStreakDateKey = dateToKey(lastStreakDate);
    changed = true;
  } else if (diff > 1 || diff < 0) {
    if (questStreakCount !== 0) {
      questStreakCount = 0;
      changed = true;
    }
  }
  return changed;
}

function awardQuestStreakForToday(todayKey = getTodayKey()) {
  if (questLastStreakDateKey === todayKey) return false;
  const diff = dayDiffFromKeys(questLastStreakDateKey, todayKey);
  if (diff === 1) {
    questStreakCount += 1;
  } else {
    questStreakCount = 1;
  }
  questLastStreakDateKey = todayKey;
  return true;
}

async function loadHabitQuest(userId) {
  questDateKey = getTodayKey();
  const currentWeekStart = getQuestWeekStartKeySunday();
  let questStateNeedsSave = false;

  try {
    const snap = await fsGetDoc(doc(db, "users", userId, "settings", "habitQuest"), 'habitQuest');
    if (snap.exists) {
      const data = snap.data;
      questXp = Math.min(HABIT_QUEST_XP_MAX, Math.max(0, Number(data.xp) || 0));
      questRecoveryBonusDateKey = String(data.recoveryBonusDateKey || "");
      questRecoveryBonusClaimed = questRecoveryBonusDateKey === questDateKey && !!data.recoveryBonusClaimed;
      questShieldAvailable = !!data.shield;
      questShieldLastUsedDateKey = String(data.shieldLastUsedDateKey || "");
      questStreakCount = Math.max(0, Number(data.streakCount) || 0);
      questLastStreakDateKey = String(data.lastStreakDateKey || "");
      questWeekStartKey = String(data.weekStartKey || "");
      weeklyQuestUsedIds = Array.isArray(data.weeklyQuestUsedIds) ? data.weeklyQuestUsedIds.map((id) => String(id || "")).filter(Boolean) : [];
      questCompletedDateKeys = Array.isArray(data.completedDateKeys) ? data.completedDateKeys.map((key) => String(key || "")).filter(Boolean) : [];

      if (questWeekStartKey !== currentWeekStart) {
        questWeekStartKey = currentWeekStart;
        weeklyQuestUsedIds = [];
        questCompletedDateKeys = [];
        questStateNeedsSave = true;
      }

      questStateNeedsSave = normalizeQuestStreakForToday(questDateKey) || questStateNeedsSave;

      if (data.dateKey === questDateKey && Array.isArray(data.quests) && data.quests.length >= 4) {
        const loadedQuests = [];
        const seenKeys = new Set();

        data.quests.forEach((quest) => {
          const normalizedQuest = {
            id: String(quest.id || ""),
            baseId: String(quest.baseId || String(quest.id || "").split("-")[0] || ""),
            text: String(quest.text || "Daily quest"),
            type: String(quest.type || "general"),
            requirement: quest.requirement || null,
            prompt: String(quest.prompt || ""),
            completed: !!quest.completed
          };
          const key = getHabitQuestSemanticKey(normalizedQuest);
          if (key.startsWith("rescue:") || key === "challenge") return;
          if (!normalizedQuest.completed && ["water", "sleep", "gratitude", "mood", "tasks"].includes(key)) return;
          if (seenKeys.has(key) || loadedQuests.length >= 4) return;
          seenKeys.add(key);
          loadedQuests.push(normalizedQuest);
        });

        const replacementPool = getAdaptiveWellbeingQuestPool()
          .filter((item) => !seenKeys.has(getHabitQuestSemanticKey(item)));
        pickUniqueAdaptiveQuestItems(replacementPool, Math.max(0, 4 - loadedQuests.length))
          .forEach((item, index) => {
            loadedQuests.push(createHabitQuestEntry(item, questDateKey, loadedQuests.length + index));
          });

        if (loadedQuests.length >= 4) {
          habitQuests.length = 0;
          loadedQuests.slice(0, 4).forEach((quest) => habitQuests.push(quest));
          if (habitQuests.every((quest) => quest.completed)) {
            questXp = Math.max(HABIT_QUEST_XP_TARGET, questXp);
          }
          if (loadedQuests.length !== data.quests.length || data.quests.some((quest, index) => {
            return getHabitQuestSemanticKey(quest) !== getHabitQuestSemanticKey(loadedQuests[index]);
          })) {
            await saveHabitQuestState(userId);
          }
        } else {
          questXp = 0;
          questRecoveryBonusDateKey = "";
          questRecoveryBonusClaimed = false;
          generateAdaptiveQuests(questDateKey);
          await saveHabitQuestState(userId);
        }
      } else {
        questXp = 0;
        questRecoveryBonusDateKey = "";
        questRecoveryBonusClaimed = false;
        generateAdaptiveQuests(questDateKey);
        await saveHabitQuestState(userId);
      }
    } else {
      questXp = 0;
      questRecoveryBonusDateKey = "";
      questRecoveryBonusClaimed = false;
      questShieldAvailable = false;
      questShieldLastUsedDateKey = "";
      questStreakCount = 0;
      questLastStreakDateKey = "";
      questWeekStartKey = currentWeekStart;
      weeklyQuestUsedIds = [];
      questCompletedDateKeys = [];
      generateAdaptiveQuests(questDateKey);
      await saveHabitQuestState(userId);
    }
    if (questStateNeedsSave) await saveHabitQuestState(userId);
  } catch (err) {
    notifyFirestoreError(err);
  }

  renderHabitQuestUI();
}

function getTodayCompletedTaskCount() {
  const todayKey = getTodayKey();
  const completedActiveTasks = taskEntries.filter((entry) => (
    !!entry.completed
    && !isTaskScheduledForFutureDate(entry)
    && dateToKey(entry.completedAt || entry.time) === todayKey
  )).length;
  const deletedCompletedTasks = wellnessTaskCompletionCache.dateKey === todayKey
    ? getWellnessTaskCacheGhostIds().length
    : 0;
  return completedActiveTasks + deletedCompletedTasks;
}

function getTodayRescueCount() {
  const todayKey = getTodayKey();
  return rescueEvents.filter((entry) => !!entry.completed && dateToKey(entry.time) === todayKey).length;
}

function getTodayGratitudeCount() {
  const todayKey = getTodayKey();
  return gratitudeEntries.filter((entry) => dateToKey(entry.time) === todayKey).length;
}

function validateHabitQuestCompletion(quest) {
  const questId = String(quest?.id || "").split("-")[0];
  const baseId = String(quest?.baseId || "");
  const canonicalQuest = QUEST_LIBRARY.find((entry) => entry.id === questId)
    || QUEST_LIBRARY.find((entry) => entry.id === baseId);
  const requirement = canonicalQuest?.requirement || quest?.requirement || null;
  const snapshot = getWellnessSnapshot();

  if (requirement?.kind === "selfReport") return { valid: true };

  if (!requirement?.kind) {
    const baseId = String(quest?.id || "").split("-")[0];
    if (baseId === "water" || baseId === "water8") {
      const min = baseId === "water8" ? 8 : snapshot.todayGoal;
      if (snapshot.waterToday < min) return { valid: false, message: `Log at least ${min} glasses first (current: ${snapshot.waterToday}).` };
      return { valid: true };
    }
    if (baseId === "sleep") {
      if (snapshot.sleepToday < 7) return { valid: false, message: `Log at least 7 hours sleep first (current: ${snapshot.sleepToday}).` };
      return { valid: true };
    }
    if (baseId === "mood") {
      if (!snapshot.moodToday) return { valid: false, message: "Log your mood first." };
      return { valid: true };
    }
    if (baseId === "gratitude") {
      const count = getTodayGratitudeCount();
      if (count < 1) return { valid: false, message: `Add a gratitude note first (current: ${count}).` };
      return { valid: true };
    }
    if (baseId === "task" || baseId === "tasks2") {
      const min = baseId === "tasks2" ? 2 : 1;
      const completed = getTodayCompletedTaskCount();
      if (completed < min) return { valid: false, message: `Complete at least ${min} task${min > 1 ? "s" : ""} first (current: ${completed}).` };
      return { valid: true };
    }
    if (baseId === "challenge") {
      if (!dailyChallengeCompleted || currentChallengeDateKey !== getTodayKey()) {
        return { valid: false, message: "Complete today’s daily challenge first." };
      }
      return { valid: true };
    }
    if (baseId === "rescue") {
      const rescues = getTodayRescueCount();
      if (rescues < 1) return { valid: false, message: `Run mood crash rescue first (current: ${rescues}).` };
      return { valid: true };
    }
    return { valid: false, message: "This quest cannot be verified yet. Refresh to get a measurable quest." };
  }

  if (requirement.kind === "water") {
    const min = Math.max(1, Number(requirement.min) || 1);
    if (snapshot.waterToday < min) return { valid: false, message: `Log at least ${min} glasses first (current: ${snapshot.waterToday}).` };
    return { valid: true };
  }
  if (requirement.kind === "sleep") {
    const min = Math.max(1, Number(requirement.min) || 7);
    if (snapshot.sleepToday < min) return { valid: false, message: `Log at least ${min} hours sleep first (current: ${snapshot.sleepToday}).` };
    return { valid: true };
  }
  if (requirement.kind === "mood") {
    if (!snapshot.moodToday) return { valid: false, message: "Log your mood first." };
    return { valid: true };
  }
  if (requirement.kind === "gratitude") {
    const min = Math.max(1, Number(requirement.min) || 1);
    const count = getTodayGratitudeCount();
    if (count < min) return { valid: false, message: `Add at least ${min} gratitude note${min > 1 ? "s" : ""} first (current: ${count}).` };
    return { valid: true };
  }
  if (requirement.kind === "tasksCompleted") {
    const min = Math.max(1, Number(requirement.min) || 1);
    const completed = getTodayCompletedTaskCount();
    if (completed < min) return { valid: false, message: `Complete at least ${min} task${min > 1 ? "s" : ""} first (current: ${completed}).` };
    return { valid: true };
  }
  if (requirement.kind === "tasksAll") {
    const pending = Math.max(0, Number(snapshot.pendingTasks) || 0);
    const completedToday = getTodayCompletedTaskCount();
    if (completedToday < 1) {
      return { valid: false, message: "Complete at least one task today before finishing this quest." };
    }
    if (pending > 0) {
      return { valid: false, message: `Complete all your tasks first (${pending} still pending).` };
    }
    return { valid: true };
  }
  if (requirement.kind === "challenge") {
    if (!dailyChallengeCompleted || currentChallengeDateKey !== getTodayKey()) {
      return { valid: false, message: "Complete today’s daily challenge first." };
    }
    return { valid: true };
  }
  if (requirement.kind === "rescue") {
    const min = Math.max(1, Number(requirement.min) || 1);
    const rescues = getTodayRescueCount();
    if (rescues < min) return { valid: false, message: `Run mood crash rescue at least ${min} time${min > 1 ? "s" : ""} first (current: ${rescues}).` };
    return { valid: true };
  }

  return { valid: false, message: "This quest requirement is not trackable yet." };
}

async function completeHabitQuest(index) {
  const user = auth.currentUser;
  if (!user) return;
  const quest = habitQuests[index];
  if (!quest || quest.completed) return;

  const validation = validateHabitQuestCompletion(quest);
  if (!validation.valid) {
    await appAlert(validation.message, { title: "Quest not complete" });
    return;
  }

  quest.completed = true;
  const wasComplete = questXp >= HABIT_QUEST_XP_TARGET;
  questXp = Math.min(HABIT_QUEST_XP_MAX, questXp + HABIT_QUEST_XP_REWARD);
  const reachedMilestone = !wasComplete && questXp >= HABIT_QUEST_XP_TARGET;
  if (reachedMilestone) {
    markQuestProgressMilestone(getTodayKey());
  }
  renderHabitQuestUI();

  await saveHabitQuestState(user.uid);
  updateInsights();
}

function ensureHabitQuestCurrent() {
  const todayKey = getTodayKey();
  const currentWeekStart = getQuestWeekStartKeySunday();
  if (questWeekStartKey !== currentWeekStart) {
    questWeekStartKey = currentWeekStart;
    weeklyQuestUsedIds = [];
    questCompletedDateKeys = [];
  }

  if (!questDateKey) {
    questDateKey = todayKey;
    if (!habitQuests.length) generateAdaptiveQuests(todayKey);
    renderHabitQuestUI();
    return;
  }

  if (questDateKey !== todayKey) {
    questDateKey = todayKey;
    normalizeQuestStreakForToday(todayKey);
    questXp = 0;
    questRecoveryBonusDateKey = "";
    questRecoveryBonusClaimed = false;
    generateAdaptiveQuests(todayKey);
    const user = auth.currentUser;
    if (user) saveHabitQuestState(user.uid);
  }

  renderHabitQuestUI();
}

function getPoolIndex(pool, seedValue = "") {
  const list = Array.isArray(pool) ? pool : [];
  if (!list.length) return 0;
  const seed = String(seedValue || Date.now());
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = ((hash * 31) + seed.charCodeAt(index)) % 2147483647;
  }
  return Math.abs(hash) % list.length;
}

function pickPoolItem(pool, seedValue = "") {
  const list = Array.isArray(pool) ? pool : [];
  return list[getPoolIndex(list, seedValue)] || list[0] || null;
}

function renderBurnoutRecoveryPlan(options = {}) {
  if (!burnoutScheduleEl) return;
  const interactive = options.interactive ?? burnoutPlanActive;
  if (!interactive) {
    burnoutScheduleEl.classList.remove("is-checklist");
    burnoutScheduleEl.replaceChildren();
    return;
  }
  const rows = [...burnoutRecoveryPlan].sort((a, b) => {
    const aDone = burnoutRecoveryCompletedSteps.has(a);
    const bDone = burnoutRecoveryCompletedSteps.has(b);
    if (aDone !== bDone) return aDone ? 1 : -1;
    return burnoutRecoveryPlan.indexOf(a) - burnoutRecoveryPlan.indexOf(b);
  });

  burnoutScheduleEl.classList.add("is-checklist");
  burnoutScheduleEl.replaceChildren();
  rows.forEach((item) => {
    const li = document.createElement("li");
    const done = burnoutRecoveryCompletedSteps.has(item);
    li.className = "burnout-step-row";

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "burnout-step-toggle";
    toggleBtn.textContent = done ? "✅" : "⬜";
    toggleBtn.title = done ? "Mark recovery step pending" : "Mark recovery step done";
    toggleBtn.onclick = () => {
      if (burnoutRecoveryCompletedSteps.has(item)) burnoutRecoveryCompletedSteps.delete(item);
      else burnoutRecoveryCompletedSteps.add(item);
      renderBurnoutRecoveryPlan({ interactive: true });
    };

    const text = document.createElement("span");
    text.className = `burnout-step-text${done ? " is-done" : ""}`;
    text.textContent = item;

    li.append(toggleBtn, text);
    burnoutScheduleEl.appendChild(li);
  });
  if (burnoutPlanActive && burnoutRecoveryPlan.length) {
    const allDone = burnoutRecoveryPlan.every((step) => burnoutRecoveryCompletedSteps.has(step));
    if (allDone) {
      showToast("Your recovery plan is complete. Take a moment to notice what you did.");
      burnoutPlanActive = false;
      clearBurnoutPlanExpiry();
      burnoutRecoveryCompletedSteps.clear();
      updateBurnoutRadarUI();
    }
  }
}

function updateBurnoutRadarUI() {
  clearBurnoutPlanExpiry();
  if (!burnoutRadarDataReady) {
    burnoutRadarWarningActive = false;
    burnoutRadarCalculatedDateKey = "";
    updateQuestRecoveryBonusUI();
    if (burnoutRiskEl) burnoutRiskEl.innerText = "Waiting for check-ins";
    if (burnoutWindowEl) burnoutWindowEl.innerText = "Your reflection will appear here";
    if (burnoutReasonEl) burnoutReasonEl.innerText = "Once your wellness data has loaded, you’ll see a gentle reflection based on your recent check-ins.";
    if (burnoutScheduleEl) burnoutScheduleEl.innerHTML = "";
    return;
  }

  const crash = getCrashRiskSnapshot();
  const moodMeta = getMoodStateMeta(getTodayMood());

  const rescueLast3Days = rescueEvents.filter((entry) => {
    const time = toDateSafe(entry.time);
    if (!time) return false;
    const threshold = getServerNowDate();
    threshold.setUTCDate(threshold.getUTCDate() - 3);
    return time >= threshold;
  }).length;

  let forecast = Math.round(crash.risk * 0.75);
  if (moodMeta.logged) forecast += Number(moodMeta.burnoutBoost) || 0;
  if (rescueLast3Days >= 2) forecast += 12;
  if (sleepHistory.length > 1) {
    const recent = Number(sleepHistory[sleepHistory.length - 1]) || 0;
    const prev = Number(sleepHistory[sleepHistory.length - 2]) || 0;
    if (recent < prev - 1) forecast += 8;
  }
  forecast = Math.max(0, Math.min(100, forecast));

  const level = forecast >= 75
    ? "Extra support may help"
    : forecast >= 50
      ? "Consider a gentler pace"
      : "Steady";
  burnoutRadarWarningActive = forecast >= 50;
  burnoutRadarCalculatedDateKey = getTodayKey();
  updateQuestRecoveryBonusUI();
  const pendingTasks = getTodayTaskEntries().filter((entry) => !entry?.completed).length;
  const suggestions = getEvidenceBasedWellbeingSuggestions({
    moodLabel: moodMeta.label,
    moodLogged: moodMeta.logged,
    pendingTasks
  });
  const planFocus = moodMeta.logged && ["Low", "Angry", "Stressed"].includes(moodMeta.label)
    ? "Choose a supportive step"
    : pendingTasks >= 3
      ? "Make room in the list"
      : "Keep the next step manageable";
  const reason = "Optional ideas based on general wellbeing guidance and your check-ins—not a diagnosis or a prediction.";

  burnoutPlanActive = false;
  burnoutRecoveryCompletedSteps.clear();
  burnoutRecoveryPlan.length = 0;
  burnoutRecoveryPlan.push(...suggestions.slice(0, 3).map((suggestion) => formatWellbeingSuggestion(suggestion)));

  if (burnoutRiskEl) burnoutRiskEl.innerText = `${forecast}/100`;
  if (burnoutWindowEl) burnoutWindowEl.innerText = `${level} • ${planFocus}`;
  if (burnoutReasonEl) burnoutReasonEl.innerText = reason;
  renderBurnoutRecoveryPlan({ interactive: false });
}

async function applyRecoverySchedule() {
  const user = auth.currentUser;
  if (!user) {
    showToast("Sign in to create a gentle recovery plan.");
    return;
  }

  if (!burnoutRecoveryPlan.length) updateBurnoutRadarUI();
  const activePlan = burnoutRecoveryPlan.length
    ? [...burnoutRecoveryPlan]
    : getEvidenceBasedWellbeingSuggestions({
        moodLabel: getMoodStateMeta(getTodayMood()).label,
        moodLogged: getMoodStateMeta(getTodayMood()).logged,
        pendingTasks: getTodayTaskEntries().filter((entry) => !entry?.completed).length
    }).slice(0, 3).map((suggestion) => formatWellbeingSuggestion(suggestion));

  wellnessActionBoost = Math.min(20, (Number(wellnessActionBoost) || 0) + 2);
  crashRiskActionRelief = Math.min(30, (Number(crashRiskActionRelief) || 0) + 4);
  updateWellnessScore();
  updateCrashPreventionUI();

  burnoutRecoveryPlan.length = 0;
  burnoutRecoveryPlan.push(...activePlan);
  burnoutRecoveryCompletedSteps.clear();
  burnoutPlanActive = true;
  scheduleBurnoutPlanExpiry();
  if (burnoutWindowEl) burnoutWindowEl.innerText = "Your plan • One step at a time";
  if (burnoutReasonEl) burnoutReasonEl.innerText = "Take whichever steps feel useful, at a pace that works for you. No reminders were created.";
  renderBurnoutRecoveryPlan({ interactive: true });
}

function pickChallengeForDate(dateKey) {
  const pool = getTimeAwareChallengePool();
  if (!pool.length) return "";
  const categories = getDailyChallengeCategories().filter((category) => (
    pool.some((challenge) => getDailyChallengeCategory(challenge) === category)
  ));
  if (!categories.length) return pool[0];
  const dayNumber = Math.floor(Date.parse(`${dateKey}T00:00:00.000Z`) / 86400000);
  const rotationDay = Number.isFinite(dayNumber) ? dayNumber : 0;
  const categoryIndex = ((rotationDay % categories.length) + categories.length) % categories.length;
  const category = categories[categoryIndex];
  const categoryPool = pool.filter((challenge) => getDailyChallengeCategory(challenge) === category);
  const categoryCycle = Math.floor(rotationDay / categories.length);
  const challengeIndex = ((categoryCycle % categoryPool.length) + categoryPool.length) % categoryPool.length;
  return categoryPool[challengeIndex] || pool[0];
}

async function syncSocialProfileToFriendQueue(user, socialProfile) {
  const userId = String(user?.uid || "").trim();
  const userEmail = String(user?.email || "").trim().toLowerCase();
  if (!userId || !socialProfile || typeof socialProfile !== "object") return;

  const safeProfile = {
    uid: String(socialProfile.uid || userId),
    email: String(socialProfile.email || user?.email || "").trim().toLowerCase(),
    username: getNormalizedUsernameIdentity(socialProfile.username || socialProfile.name, String(socialProfile.email || user?.email || "").trim().toLowerCase()),
    displayName: normalizeDisplayNameValue(socialProfile.displayName || socialProfile.name),
    name: getFriendDisplayName({
      displayName: String(socialProfile.displayName || ""),
      uid: String(socialProfile.uid || userId),
      email: String(socialProfile.email || user?.email || "").trim().toLowerCase(),
      name: String(socialProfile.name || "")
    }, "User"),
    metrics: {
      tasksToday: Number(socialProfile?.metrics?.tasksToday) || 0,
      waterToday: Number(socialProfile?.metrics?.waterToday) || 0,
      sleepToday: Number(socialProfile?.metrics?.sleepToday) || 0,
      moodToday: String(socialProfile?.metrics?.moodToday || ""),
      gratitudeToday: Number(socialProfile?.metrics?.gratitudeToday) || 0,
      dailyChallengeCompletedToday: Number(socialProfile?.metrics?.dailyChallengeCompletedToday) || 0,
      wellnessScoreToday: Number(socialProfile?.metrics?.wellnessScoreToday) || 0
    },
    generatedAtMs: Number(socialProfile.generatedAtMs) || Date.now(),
    updatedAtMs: Date.now()
  };

  try {
    const [fromSnap, toSnap, toEmailSnap] = await Promise.all([
      getDocs(query(collection(db, "friendRequestsQueue"), where("fromUid", "==", userId))),
      getDocs(query(collection(db, "friendRequestsQueue"), where("toUid", "==", userId))),
      userEmail
        ? getDocs(query(collection(db, "friendRequestsQueue"), where("toEmail", "==", userEmail)))
        : Promise.resolve({ docs: [] })
    ]);

    const updates = [];
    fromSnap.docs.forEach((docSnap) => {
      updates.push(fsSetDoc(docSnap.ref, {
        fromName: safeProfile.name,
        fromUsername: safeProfile.username,
        fromDisplayName: safeProfile.displayName || safeProfile.name,
        fromProfile: safeProfile,
        updatedAt: serverTimestamp()
      }, 'friendRequestsQueue', { merge: true, silentPermissionDenied: true }).catch(() => {}));
    });
    toSnap.docs.forEach((docSnap) => {
      updates.push(fsSetDoc(docSnap.ref, {
        toName: safeProfile.name,
        toUsername: safeProfile.username,
        toDisplayName: safeProfile.displayName || safeProfile.name,
        toProfile: safeProfile,
        updatedAt: serverTimestamp()
      }, 'friendRequestsQueue', { merge: true, silentPermissionDenied: true }).catch(() => {}));
    });
    toEmailSnap.docs.forEach((docSnap) => {
      updates.push(fsSetDoc(docSnap.ref, {
        toName: safeProfile.name,
        toUsername: safeProfile.username,
        toDisplayName: safeProfile.displayName || safeProfile.name,
        toProfile: safeProfile,
        updatedAt: serverTimestamp()
      }, 'friendRequestsQueue', { merge: true, silentPermissionDenied: true }).catch(() => {}));
    });

    await Promise.all(updates);
  } catch (_) {}
}

async function syncSocialProfileToFriendsMirror(user, socialProfile) {
  const userId = String(user?.uid || "").trim();
  const userEmail = String(user?.email || "").trim().toLowerCase();
  if (!userId || !socialProfile || typeof socialProfile !== "object") return;

  const safeProfile = {
    uid: String(socialProfile.uid || userId),
    email: String(socialProfile.email || user?.email || "").trim().toLowerCase(),
    username: getNormalizedUsernameIdentity(socialProfile.username || socialProfile.name, String(socialProfile.email || user?.email || "").trim().toLowerCase()),
    displayName: normalizeDisplayNameValue(socialProfile.displayName || socialProfile.name),
    name: getFriendDisplayName({
      displayName: String(socialProfile.displayName || ""),
      uid: String(socialProfile.uid || userId),
      email: String(socialProfile.email || user?.email || "").trim().toLowerCase(),
      name: String(socialProfile.name || "")
    }, "User"),
    metrics: {
      tasksToday: Number(socialProfile?.metrics?.tasksToday) || 0,
      waterToday: Number(socialProfile?.metrics?.waterToday) || 0,
      sleepToday: Number(socialProfile?.metrics?.sleepToday) || 0,
      moodToday: String(socialProfile?.metrics?.moodToday || ""),
      gratitudeToday: Number(socialProfile?.metrics?.gratitudeToday) || 0,
      dailyChallengeCompletedToday: Number(socialProfile?.metrics?.dailyChallengeCompletedToday) || 0,
      wellnessScoreToday: Number(socialProfile?.metrics?.wellnessScoreToday) || 0
    },
    generatedAtMs: Number(socialProfile.generatedAtMs) || Date.now(),
    updatedAtMs: Date.now()
  };

  try {
    const friendsSnap = await getDocs(collection(db, "users", userId, "friends"));
    const updates = [];
    friendsSnap.docs.forEach((docSnap) => {
      const data = docSnap.data() || {};
      const friendUid = String(data.friendUid || docSnap.id || "").trim();
      const status = String(data.status || "accepted").trim().toLowerCase();
      if (!friendUid || status !== "accepted") return;

      updates.push(fsSetDoc(doc(db, "users", friendUid, "friends", userId), {
        friendUid: userId,
        friendEmail: userEmail,
        friendName: safeProfile.name,
        friendUsername: safeProfile.username,
        friendDisplayName: safeProfile.displayName || safeProfile.name,
        status: "accepted",
        sharedProfile: safeProfile,
        updatedAt: serverTimestamp()
      }, 'friend', { merge: true, silentPermissionDenied: true }).catch(() => {}));
    });

    await Promise.all(updates);
  } catch (_) {}
}

async function forceSyncFriendProfileFromLocalSnapshot(user) {
  const userId = String(user?.uid || "").trim();
  if (!userId) return;

  const socialProfile = buildUserSocialProfileSnapshot(user);
  if (!socialProfile || typeof socialProfile !== "object") return;

  try {
    await Promise.allSettled([
      setDoc(doc(db, "users", userId, "social", "profile"), {
        ...socialProfile,
        updatedAt: serverTimestamp()
      }, { merge: true }),
      syncSocialProfileToFriendQueue(user, socialProfile),
      syncSocialProfileToFriendsMirror(user, socialProfile)
    ]);
    lastFriendQueueProfileSyncAt = Date.now();
  } catch (_) {}
}

async function syncFriendProfileSnapshotNow(user, socialProfile) {
  if (!user || !socialProfile || typeof socialProfile !== "object") return;
  lastFriendQueueProfileSyncAt = Date.now();
  await Promise.allSettled([
    syncSocialProfileToFriendQueue(user, socialProfile),
    syncSocialProfileToFriendsMirror(user, socialProfile)
  ]);
}

function queueFriendProfileSnapshotSync(user, socialProfile) {
  if (!user || !socialProfile || typeof socialProfile !== "object") return;
  pendingFriendProfileSnapshot = socialProfile;

  const nowMs = Date.now();
  const waitMs = Math.max(0, 12000 - (nowMs - lastFriendQueueProfileSyncAt));

  if (pendingFriendProfileSyncTimer) {
    clearTimeout(pendingFriendProfileSyncTimer);
    pendingFriendProfileSyncTimer = null;
  }

  if (waitMs === 0) {
    const snapshotToSync = pendingFriendProfileSnapshot;
    pendingFriendProfileSnapshot = null;
    void syncFriendProfileSnapshotNow(user, snapshotToSync);
    return;
  }

  pendingFriendProfileSyncTimer = setTimeout(() => {
    pendingFriendProfileSyncTimer = null;
    const snapshotToSync = pendingFriendProfileSnapshot;
    pendingFriendProfileSnapshot = null;
    if (!snapshotToSync) return;
    void syncFriendProfileSnapshotNow(user, snapshotToSync);
  }, waitMs);
}

function queueInsightsPersist(payload) {
  if (insightsPersistTimer) clearTimeout(insightsPersistTimer);
  insightsPersistTimer = setTimeout(async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      if (payload?.barGraphs) {
        persistedBarGraphs = payload.barGraphs;
      }
      if (payload?.patternMemory) {
        persistedBehaviorPatterns = payload.patternMemory;
      }

      await setDoc(doc(db, "users", user.uid, "insights", "current"), {
        ...payload,
        updatedAt: serverTimestamp()
      }, { merge: true });

      if (payload?.barGraphs) {
        await setDoc(doc(db, "users", user.uid, "insights", "barGraphs"), {
          ...payload.barGraphs,
          updatedAt: serverTimestamp()
        }, { merge: true });
      }

      if (payload.dailyRoutine && typeof payload.dailyRoutine === "object") {
        const importedRoutine = normalizeDailyRoutineState(payload.dailyRoutine);
        if (importedRoutine.entries.length) {
          await setDoc(doc(db, "users", user.uid, "settings", "dailyRoutine"), {
            ...importedRoutine,
            updatedAt: serverTimestamp()
          }, { merge: true });
        }
      }

      if (payload?.socialProfile) {
        await setDoc(doc(db, "users", user.uid, "social", "profile"), {
          ...payload.socialProfile,
          updatedAt: serverTimestamp()
        }, { merge: true });
        queueFriendProfileSnapshotSync(user, payload.socialProfile);
      }
    } catch (err) {
      notifyFirestoreError(err);
    }
  }, 350);
}

async function loadPersistedBarGraphs(userId) {
  if (!userId) return;

  try {
    const barGraphsSnap = await fsGetDoc(doc(db, "users", userId, "insights", "barGraphs"), 'barGraphs');
    if (barGraphsSnap.exists) {
      persistedBarGraphs = barGraphsSnap.data || null;
    } else {
      persistedBarGraphs = null;
    }

    const currentSnap = await fsGetDoc(doc(db, "users", userId, "insights", "current"), 'current');
    const currentData = currentSnap.exists ? currentSnap.data : null;
    if (!persistedBarGraphs) persistedBarGraphs = currentData?.barGraphs || null;
    persistedBehaviorPatterns = currentData?.patternMemory || null;
  } catch (err) {
    notifyFirestoreError(err);
  }
}

function getTodayKey() {
  const now = getServerNowDate();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const day = String(now.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getTodayKeyGMT() {
  return getTodayKey();
}

function getServerNowDate() {
  return new Date(Date.now() + serverTimeOffsetMs);
}

async function syncServerClock(userId) {
  if (!userId) return;

  try {
    const clockRef = doc(db, "users", userId, "settings", "timeSync");
    const clientNow = Date.now();
    await setDoc(clockRef, {
      clientNow,
      serverNow: serverTimestamp(),
      updatedAt: serverTimestamp()
    }, { merge: true });

    const snapshot = await fsGetDoc(clockRef, 'timeSync');
    if (!snapshot.exists) return;
    const data = snapshot.data || {};
    const serverNowDate = toDateSafe(data.serverNow);
    const clientNowAtWrite = Number(data.clientNow) || clientNow;
    if (!serverNowDate) return;

    serverTimeOffsetMs = serverNowDate.getTime() - clientNowAtWrite;
    serverTimeSyncedAt = Date.now();
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function ensureServerClockCurrent(userId) {
  if (!serverTimeSyncedAt || (Date.now() - serverTimeSyncedAt) > SERVER_CLOCK_RESYNC_MS) {
    await syncServerClock(userId);
  }
}

async function saveAiUsage(userId) {
  try {
    await setDoc(doc(db, "users", userId, "settings", "aiUsage"), {
      dateKeyLocal: aiUsageDateKeyGMT,
      dateKeyGMT: aiUsageDateKeyGMT,
      count: aiUsageCount,
      updatedAt: serverTimestamp()
    }, { merge: true });
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function saveDailyUsage(userId) {
  try {
    await setDoc(doc(db, "users", userId, "settings", "dailyUsage"), {
      dateKey: dailyUsageDateKey,
      moodCount: Number(moodDailyUsageCount) || 0,
      taskCount: Number(taskDailyUsageCount) || 0,
      sleepCount: Number(sleepDailyUsageCount) || 0,
      waterCount: Number(waterDailyUsageCount) || 0,
      reminderCount: Number(reminderDailyUsageCount) || 0,
      gratitudeCount: Number(gratitudeDailyUsageCount) || 0,
      updatedAt: serverTimestamp()
    }, { merge: true });
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function loadDailyUsage(userId) {
  dailyUsageLoaded = false;
  dailyUsageDateKey = getTodayKey();
  moodDailyUsageCount = 0;
  taskDailyUsageCount = 0;
  sleepDailyUsageCount = 0;
  waterDailyUsageCount = 0;
  reminderDailyUsageCount = 0;
  gratitudeDailyUsageCount = 0;

  try {
    const res = await fsGetDoc(doc(db, "users", userId, "settings", "dailyUsage"), 'dailyUsage');
    if (res.exists) {
      const data = res.data || {};
      if (data.dateKey === dailyUsageDateKey) {
        moodDailyUsageCount = Number(data.moodCount) || 0;
        taskDailyUsageCount = Number(data.taskCount) || 0;
        sleepDailyUsageCount = Number(data.sleepCount) || 0;
        waterDailyUsageCount = Number(data.waterCount) || 0;
        reminderDailyUsageCount = Number(data.reminderCount) || 0;
        gratitudeDailyUsageCount = Number(data.gratitudeCount) || 0;
      } else {
        await saveDailyUsage(userId);
      }
    } else {
      await saveDailyUsage(userId);
    }
  } catch (err) {
    notifyFirestoreError(err);
  } finally {
    dailyUsageLoaded = true;
    updateMoodLimitUI();
    updateTaskLimitUI();
    updateSleepLimitUI();
    updateWaterLimitUI();
    updateGratitudeLimitUI();
    await updateReminderLimitUI(userId);
  }
}

async function ensureDailyUsageCurrent(userId, options = {}) {
  await ensureServerClockCurrent(userId);

  if (!dailyUsageLoaded) {
    await loadDailyUsage(userId);
  }

  const todayKey = getTodayKey();
  if (dailyUsageDateKey !== todayKey) {
    dailyUsageDateKey = todayKey;
    moodDailyUsageCount = 0;
    taskDailyUsageCount = 0;
    sleepDailyUsageCount = 0;
    waterDailyUsageCount = 0;
    reminderDailyUsageCount = 0;
    gratitudeDailyUsageCount = 0;
    await saveDailyUsage(userId);
  }

  updateMoodLimitUI();
  updateTaskLimitUI();
  updateSleepLimitUI();
  updateWaterLimitUI();
  updateGratitudeLimitUI();
  if (!options.skipReminderRefresh) {
    await updateReminderLimitUI(userId);
  }
}

async function ensureWaterDayCurrent(userId, todayKey = getTodayKey()) {
  if (!userId) return;
  await ensureServerClockCurrent(userId);

  try {
    const waterRef = doc(db, "users", userId, "settings", "water");
    const waterSettingsSnap = await fsGetDoc(waterRef, 'water');

    if (!waterSettingsSnap.exists) {
      await setDoc(waterRef, {
        goal: 0,
        goalDateKey: todayKey,
        lastResetDateKey: todayKey
      }, { merge: true });
      return;
    }

    const settings = waterSettingsSnap.data || {};
    const savedGoal = Number(settings.goal) || 0;
    const goalDateKey = String(settings.goalDateKey || "");
    const lastResetDateKey = String(settings.lastResetDateKey || "");

    let shouldReset = false;
    if (lastResetDateKey && lastResetDateKey !== todayKey) {
      shouldReset = true;
    }
    if (!shouldReset && savedGoal > 0 && goalDateKey && goalDateKey !== todayKey) {
      shouldReset = true;
    }

    if (shouldReset) {
      await resetWaterDayData(userId, todayKey);
      return;
    }

    const patch = {};
    if (!goalDateKey) patch.goalDateKey = todayKey;
    if (!lastResetDateKey) patch.lastResetDateKey = todayKey;
    if (Object.keys(patch).length) {
      await setDoc(waterRef, patch, { merge: true });
    }
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function ensureDailyChallengeCurrent(userId, todayKey = getTodayKey()) {
  if (!userId) return;

  const activeBeforeRead = auth.currentUser;
  if (!activeBeforeRead || activeBeforeRead.uid !== userId) return;

  try {
    const challengeRef = doc(db, "users", userId, "settings", "dailyChallenge");
    const challengeSnap = await fsGetDoc(challengeRef, 'dailyChallenge');

    const activeBeforeWrite = auth.currentUser;
    if (!activeBeforeWrite || activeBeforeWrite.uid !== userId) return;

    const currentChallenge = String(challengeSnap.data?.challenge || "");
    const currentDateKey = String(challengeSnap.data?.dateKey || "");
    const currentSettings = challengeSnap.data || {};
    const completedToday = currentDateKey === todayKey && !!currentSettings.completed;
    const currentPoolChallenge = Number(currentSettings.poolVersion) === DAILY_CHALLENGE_POOL_VERSION
      && getDailyChallenges().includes(currentChallenge);
    if (
      currentDateKey === todayKey
      && (completedToday || (currentPoolChallenge && isChallengeTimeAppropriate(currentChallenge)))
    ) return;

    const nextChallenge = completedToday ? currentChallenge : pickChallengeForDate(todayKey);
    await safeSetDoc(challengeRef, {
      challenge: nextChallenge,
      category: getDailyChallengeCategory(nextChallenge),
      completed: completedToday,
      dateKey: todayKey,
      poolVersion: DAILY_CHALLENGE_POOL_VERSION,
      timeZone: userTimeZone,
      updatedAt: serverTimestamp()
    }, 'dailyChallenge', { merge: true });
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function ensureDateBoundResetCatchup(userId) {
  if (!userId) return;

  await ensureDailyUsageCurrent(userId, { skipReminderRefresh: true });
  await Promise.allSettled([
    ensureWaterDayCurrent(userId),
    ensureDailyChallengeCurrent(userId),
    ensureSleepDayCurrent(userId),
    ensureTaskDayCurrent(userId)
  ]);
}

