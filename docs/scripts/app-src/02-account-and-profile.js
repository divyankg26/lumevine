function getCurrentSignInBackoffEmail() {
  return String(emailInput?.value || "").trim().toLowerCase();
}

function getSignInBackoffMessage(remainingMs) {
  return `Too many failed sign-in attempts. Try again in ${formatCountdownClock(remainingMs)}.`;
}

function stopSignInBackoffCountdown() {
  if (signInBackoffCooldownIntervalId) {
    clearInterval(signInBackoffCooldownIntervalId);
    signInBackoffCooldownIntervalId = null;
  }
  signInBackoffCooldownEmail = "";
}

function updateSignInBackoffCountdown() {
  const lockedEmail = String(signInBackoffCooldownEmail || "").trim().toLowerCase();
  if (!lockedEmail || authMode !== "signin") {
    if (authModalErrorKind === "signin_backoff") hideAuthModalError();
    else stopSignInBackoffCountdown();
    return;
  }

  const currentEmail = getCurrentSignInBackoffEmail();
  if (currentEmail !== lockedEmail) {
    if (authModalErrorKind === "signin_backoff") hideAuthModalError();
    else stopSignInBackoffCountdown();
    return;
  }

  const remainingMs = getAuthBackoffRemainingMs("signin", lockedEmail);
  if (remainingMs <= 0) {
    if (authModalErrorKind === "signin_backoff") hideAuthModalError();
    else stopSignInBackoffCountdown();
    return;
  }

  showAuthModalError(getSignInBackoffMessage(remainingMs), "signin_backoff");
}

function startSignInBackoffCountdown(email, remainingMs = 0) {
  const lockedEmail = String(email || "").trim().toLowerCase();
  if (!lockedEmail) {
    stopSignInBackoffCountdown();
    return;
  }

  const safeRemaining = Math.max(0, Number(remainingMs) || getAuthBackoffRemainingMs("signin", lockedEmail));
  if (safeRemaining <= 0) {
    stopSignInBackoffCountdown();
    return;
  }

  signInBackoffCooldownEmail = lockedEmail;
  updateSignInBackoffCountdown();
  if (!signInBackoffCooldownIntervalId) {
    signInBackoffCooldownIntervalId = setInterval(updateSignInBackoffCountdown, 1000);
  }
}

function registerAuthBackoffFailure(scope, identifier) {
  const now = Date.now();
  const state = readAuthBackoffState(scope, identifier);
  const nextFailCount = Math.max(0, Number(state.failCount) || 0) + 1;
  let lockUntilMs = 0;

  const normalizedScope = String(scope || "").toLowerCase();
  const failThreshold = normalizedScope === "signin"
    ? AUTH_SIGNIN_BACKOFF_FAIL_THRESHOLD
    : AUTH_BACKOFF_FAIL_THRESHOLD;

  if (nextFailCount >= failThreshold) {
    const exponent = nextFailCount - failThreshold;
    const lockMs = Math.min(AUTH_BACKOFF_MAX_MS, AUTH_BACKOFF_BASE_MS * (2 ** exponent));
    lockUntilMs = now + lockMs;
  }

  writeAuthBackoffState(scope, identifier, { failCount: nextFailCount, lockUntilMs });
  return {
    failCount: nextFailCount,
    remainingMs: Math.max(0, lockUntilMs - now)
  };
}

let verificationEmailSentForGate = false;
let verificationEmailSending = false;
let verificationStatusChecking = false;
let emailVerificationGateUserId = "";
let emailVerificationResultActionKind = "";

function setEmailVerificationGateButtonState() {
  if (!emailVerificationSendButton) return;
  if (verificationCooldownRemaining > 0) {
    emailVerificationSendButton.disabled = true;
    emailVerificationSendButton.innerText = `Resend Verification Email (${verificationCooldownRemaining}s)`;
    return;
  }
  emailVerificationSendButton.disabled = verificationEmailSending;
  emailVerificationSendButton.innerText = verificationEmailSending
    ? "Sending Verification Email…"
    : verificationEmailSentForGate
      ? "Resend Verification Email"
      : "Send Verification Email";
}

function setResendVerificationButtonState() {
  if (resendVerificationButton) {
    resendVerificationButton.style.display = authMode === "signin" ? "block" : "none";
    if (authMode === "signin") {
      if (verificationCooldownRemaining > 0) {
        resendVerificationButton.disabled = true;
        resendVerificationButton.innerText = `Resend Verification (${verificationCooldownRemaining}s)`;
      } else {
        resendVerificationButton.disabled = false;
        resendVerificationButton.innerText = "Resend Verification Email";
      }
    }
  }
  setEmailVerificationGateButtonState();
}

function startVerificationCooldown(seconds = 110) {
  verificationCooldownRemaining = Math.max(0, Number(seconds) || 0);
  setResendVerificationButtonState();
  if (verificationCooldownTimer) clearInterval(verificationCooldownTimer);
  if (verificationCooldownRemaining <= 0) return;

  verificationCooldownTimer = setInterval(() => {
    verificationCooldownRemaining = Math.max(0, verificationCooldownRemaining - 1);
    setResendVerificationButtonState();
    if (verificationCooldownRemaining <= 0) {
      clearInterval(verificationCooldownTimer);
      verificationCooldownTimer = null;
    }
  }, 1000);
}

function setEmailVerificationGateMessage(message = "", state = "info") {
  if (!emailVerificationGateStatus) return;
  emailVerificationGateStatus.innerText = String(message || "").trim();
  emailVerificationGateStatus.dataset.state = state;
  emailVerificationGateStatus.hidden = !message;
}

function showEmailVerificationResult(kind) {
  if (!emailVerificationResultModal) return;
  const resultContent = {
    verified: {
      eyebrow: "VERIFICATION COMPLETE",
      title: "Email verified",
      message: "Thanks for confirming your email. Continue to start loading your dashboard.",
      action: "Continue to Lumevine",
      actionKind: "continue"
    },
    pending: {
      eyebrow: "CHECK COMPLETE",
      title: "Email not verified yet",
      message: "We haven’t received confirmation yet. Check your inbox, Spam, or Promotions, then return here and check again. Your dashboard remains locked.",
      action: "Back to verification",
      actionKind: "return"
    },
    checkError: {
      eyebrow: "CHECK NOT COMPLETE",
      title: "Could not check verification",
      message: "We couldn’t reach the verification service. Your dashboard remains locked; check your connection and try again.",
      action: "Back to verification",
      actionKind: "return"
    },
    sendError: {
      eyebrow: "EMAIL NOT SENT",
      title: "Could not send verification email",
      message: "We couldn’t send the message right now. Your dashboard remains locked; return to verification and try again shortly.",
      action: "Back to verification",
      actionKind: "return"
    },
    setupError: {
      eyebrow: "ACCOUNT SETUP",
      title: "Could not finish setup",
      message: "Your email is verified, but we couldn’t finish setting up your account. Sign out and sign in again, or contact support if this continues.",
      action: "Back to verification",
      actionKind: "return"
    }
  };
  const result = resultContent[kind] || resultContent.checkError;
  if (emailVerificationResultIcon) {
    const verified = kind === "verified";
    emailVerificationResultIcon.innerText = verified ? "✓" : "i";
    emailVerificationResultIcon.dataset.state = verified ? "verified" : "info";
  }
  if (emailVerificationResultEyebrow) emailVerificationResultEyebrow.innerText = result.eyebrow;
  if (emailVerificationResultTitle) emailVerificationResultTitle.innerText = result.title;
  if (emailVerificationResultMessage) emailVerificationResultMessage.innerText = result.message;
  if (emailVerificationResultAction) emailVerificationResultAction.innerText = result.action;
  emailVerificationResultActionKind = result.actionKind;
  emailVerificationResultModal.style.display = "grid";
  ensureAppBackGuardState("email-verification-result", true);
}

function openEmailVerificationGate(user = auth.currentUser) {
  const activeUser = user || auth.currentUser;
  const userId = String(activeUser?.uid || "").trim();
  if (!userId || !emailVerificationGate) return false;

  if (emailVerificationGateUserId !== userId) {
    verificationEmailSending = false;
    verificationStatusChecking = false;
  }
  emailVerificationGateUserId = userId;
  const email = String(activeUser.email || "").trim().toLowerCase();
  const lastSentMs = getVerificationLastSentMs(email);
  verificationEmailSentForGate = lastSentMs > 0;
  const remainingSeconds = lastSentMs
    ? Math.max(0, Math.ceil((lastSentMs + (110 * 1000) - Date.now()) / 1000))
    : 0;
  startVerificationCooldown(remainingSeconds);

  if (signInModal) signInModal.style.display = "none";
  if (dashboard) dashboard.style.display = "none";
  hideDashboardLoadingShell();
  if (accountBtn) accountBtn.style.display = "none";
  if (emailVerificationResultModal) emailVerificationResultModal.style.display = "none";
  setEmailVerificationGateMessage("");
  setResendVerificationButtonState();
  emailVerificationGate.style.display = "grid";
  ensureAppBackGuardState("email-verification", true);
  return true;
}

async function sendVerificationEmailFromGate() {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== emailVerificationGateUserId || verificationEmailSending) return;
  if (verificationCooldownRemaining > 0) return;

  verificationEmailSending = true;
  setEmailVerificationGateMessage("");
  setEmailVerificationGateButtonState();
  try {
    const result = await sendVerificationEmailReliable(user);
    if (!result.ok) throw result.error;
    const email = String(user.email || "").trim().toLowerCase();
    markVerificationSentNow(email);
    verificationEmailSentForGate = true;
    startVerificationCooldown(110);
    setEmailVerificationGateMessage(
      `Verification email sent to ${email}. Check your Inbox, Spam, or Promotions, then select “Check Verification Status” after you verify.`,
      "success"
    );
  } catch (error) {
    structuredLog("warn", "auth.verification.send_failed", error?.message || String(error), { userId: user.uid });
    showEmailVerificationResult("sendError");
  } finally {
    verificationEmailSending = false;
    setEmailVerificationGateButtonState();
  }
}

async function checkEmailVerificationStatus() {
  const user = auth.currentUser;
  if (!user?.uid || user.uid !== emailVerificationGateUserId || verificationStatusChecking) return;

  verificationStatusChecking = true;
  if (emailVerificationCheckButton) {
    emailVerificationCheckButton.disabled = true;
    emailVerificationCheckButton.innerText = "Checking…";
  }
  setEmailVerificationGateMessage("");
  try {
    await user.reload();
    if (auth.currentUser?.uid !== emailVerificationGateUserId) return;
    if (!user.emailVerified && !isGoogleProviderUser(user)) {
      showEmailVerificationResult("pending");
      return;
    }
    if (!isGoogleProviderUser(user) && readPendingEmailSignup(user.email)) {
      try {
        await finalizePendingEmailSignupProfile(user);
      } catch (error) {
        structuredLog("error", "auth.pending_signup.finalize", error?.message || String(error), { userId: user.uid });
        showEmailVerificationResult("setupError");
        return;
      }
    }
    if (emailVerificationGate) emailVerificationGate.style.display = "none";
    showEmailVerificationResult("verified");
  } catch (error) {
    structuredLog("warn", "auth.verification.check_failed", error?.message || String(error), { userId: user.uid });
    showEmailVerificationResult("checkError");
  } finally {
    verificationStatusChecking = false;
    if (emailVerificationCheckButton) {
      emailVerificationCheckButton.disabled = false;
      emailVerificationCheckButton.innerText = "Check Verification Status";
    }
  }
}

async function handleEmailVerificationResultAction() {
  const action = emailVerificationResultActionKind;
  if (emailVerificationResultModal) emailVerificationResultModal.style.display = "none";
  emailVerificationResultActionKind = "";
  if (action !== "continue") return;

  const user = auth.currentUser;
  if (!user?.uid || (!user.emailVerified && !isGoogleProviderUser(user))) {
    openEmailVerificationGate(user);
    showEmailVerificationResult("pending");
    return;
  }
  if (emailVerificationGate) emailVerificationGate.style.display = "none";
  if (signInModal) signInModal.style.display = "none";
  showDashboardLoadingShell();
  try {
    await initializeAuthenticatedSession(user);
  } catch (error) {
    structuredLog("error", "auth.session_init", error?.message || String(error), { userId: user.uid });
    recoverAuthenticatedShell(user);
  }
  hideSplash();
}

async function signOutFromEmailVerificationGate() {
  if (emailVerificationGate) emailVerificationGate.style.display = "none";
  await signOutUser();
  if (auth.currentUser?.uid && !auth.currentUser.emailVerified && !isGoogleProviderUser(auth.currentUser)) {
    openEmailVerificationGate(auth.currentUser);
  }
}

function getAuthActionUrl() {
  return window.location.protocol === "file:"
    ? "https://lumevine-wellness.firebaseapp.com"
    : window.location.origin;
}

async function sendVerificationEmailReliable(user) {
  const actionCodeSettings = {
    url: getAuthActionUrl(),
    handleCodeInApp: false
  };

  try {
    await sendEmailVerification(user, actionCodeSettings);
    return { ok: true, mode: "custom" };
  } catch (err) {
    const code = String(err?.code || "");
    const shouldFallback = code.includes("unauthorized-continue-uri") || code.includes("invalid-continue-uri") || code.includes("unauthorized-domain");
    if (!shouldFallback) {
      return { ok: false, error: err };
    }

    try {
      await sendEmailVerification(user);
      return { ok: true, mode: "default" };
    } catch (fallbackErr) {
      return { ok: false, error: fallbackErr };
    }
  }
}

async function sendPasswordResetReliable(email) {
  const actionCodeSettings = {
    url: getAuthActionUrl(),
    handleCodeInApp: false
  };

  try {
    await sendPasswordResetEmail(auth, email, actionCodeSettings);
    return { ok: true, mode: "custom" };
  } catch (err) {
    const code = String(err?.code || "");
    const shouldFallback = code.includes("unauthorized-continue-uri") || code.includes("invalid-continue-uri") || code.includes("unauthorized-domain");
    if (!shouldFallback) {
      return { ok: false, error: err };
    }

    try {
      await sendPasswordResetEmail(auth, email);
      return { ok: true, mode: "default" };
    } catch (fallbackErr) {
      return { ok: false, error: fallbackErr };
    }
  }
}

async function queueSourceImportSecurityAlert(sourceUserId, destinationUserEmail, destinationUserId = "", dbInstance = db) {
  const sourceUid = String(sourceUserId || "").trim();
  const destUid = String(destinationUserId || "").trim();
  if (!sourceUid || !dbInstance) return { ok: false, skipped: true };

  try {
    await addDoc(collection(dbInstance, "users", sourceUid, "securityAlerts"), {
      type: IMPORT_SECURITY_ALERT_TYPE,
      destinationEmail: String(destinationUserEmail || "").trim().toLowerCase() || null,
      destinationUid: destUid || null,
      seen: false,
      createdAt: serverTimestamp()
    });
    return { ok: true };
  } catch (err) {
    console.error("Failed to queue source import security alert:", err);
    return { ok: false, error: err };
  }
}

async function showPendingImportSecurityWarnings(userId) {
  const uid = String(userId || "").trim();
  if (!uid) return;

  try {
    const snapshot = await fsGetDocs(collection(db, "users", uid, "securityAlerts"));
    const pending = (snapshot?.docs || []).filter((docSnap) => {
      const data = docSnap.data() || {};
      const isImportAlert = data.type === IMPORT_SECURITY_ALERT_TYPE && !data.seen;
      if (!isImportAlert) return false;
      
      // Skip warning if data was imported INTO the same account it was exported FROM
      const destUid = String(data.destinationUid || "").trim();
      if (destUid && destUid === uid) return false;
      
      return true;
    });

    if (!pending.length) return;

    await appAlert("⚠️ Security warning: your data snapshot was imported into another account. If this wasn't you, change your password from Account → Change Password.");

    await Promise.all(pending.map((docSnap) => fsUpdateDoc(docSnap.ref, {
      seen: true,
      seenAt: serverTimestamp()
    }).catch((err) => structuredLog('warn', 'securityAlerts.update', err?.message || String(err), { ref: docSnap.ref?.path }))));
  } catch (err) {
    console.warn("Could not load import security warnings:", err);
  }
}

function renderWelcomeGuideStep() {
  if (!welcomeGuideModal || !guideStepCounter || !guideStepTitle || !guideStepText || !guideStepTip || !guideDots || !guideNextBtn || !guidePrevBtn) return;
  const steps = getWelcomeGuideSteps();
  const total = steps.length;
  if (!total) return;
  const safeIndex = Math.max(0, Math.min(total - 1, welcomeGuideStepIndex));
  const current = steps[safeIndex];
  guideStepCounter.innerText = `Step ${safeIndex + 1}/${total}`;
  guideStepTitle.innerText = current.title;
  const guideText = formatShortcutAwareText(current.text);
  if (/<[^>]+>/.test(guideText)) guideStepText.innerHTML = guideText;
  else guideStepText.innerText = guideText;
  if (current.showShortcutList && !IS_MOBILE_DEVICE) {
    guideStepTip.style.whiteSpace = "normal";
    guideStepTip.classList.add("shortcut-mode");
    guideStepTip.innerHTML = `<div class="guide-shortcut-list">${getShortcutOverviewText()}</div>`;
  } else {
    guideStepTip.style.whiteSpace = "normal";
    guideStepTip.classList.remove("shortcut-mode");
    guideStepTip.innerText = formatShortcutAwareText(current.tip);
  }
  guidePrevBtn.disabled = safeIndex === 0;
  guideNextBtn.innerText = safeIndex === total - 1 ? "Finish" : "Next";

  guideDots.innerHTML = "";
  for (let i = 0; i < total; i += 1) {
    const dot = document.createElement("span");
    dot.className = `welcome-guide-dot${i === safeIndex ? " active" : ""}`;
    guideDots.appendChild(dot);
  }
}

function openWelcomeGuide(userId = "") {
  if (!welcomeGuideModal) return;
  welcomeGuideUserId = String(userId || welcomeGuideUserId || "");
  welcomeGuideStepIndex = 0;
  renderWelcomeGuideStep();
  welcomeGuideModal.style.display = "flex";
  ensureAppBackGuardState("welcome-guide", true);
}

function closeWelcomeGuide() {
  if (!welcomeGuideModal) return;
  welcomeGuideModal.style.display = "none";
}

function isEditableElementActive() {
  const active = document.activeElement;
  if (!active) return false;
  const tagName = String(active.tagName || "").toLowerCase();
  if (tagName === "input" || tagName === "textarea" || tagName === "select") return true;
  return !!active.isContentEditable;
}

const activeShortcutKeys = new Set();
let activeShortcutLastKeyAt = 0;
let wellnessActionBoost = 0;
let crashRiskActionRelief = 0;

function resetActiveShortcutSequence() {
  activeShortcutKeys.clear();
  activeShortcutLastKeyAt = 0;
}

function getShortcutLetterFromEvent(event) {
  const code = String(event?.code || "");
  const match = code.match(/^Key([A-Z])$/);
  if (!match) return "";
  return String(match[1] || "").toLowerCase();
}

function activateCardShortcut(definition) {
  if (!dashboard || getComputedStyle(dashboard).display === "none") return;
  if (!definition) return;

  const cards = dashboard.querySelectorAll(".card");
  const card = cards[Number(definition.cardIndex)];
  if (!card) return;

  if (card.hidden && card.dataset.appView) {
    window.setDashboardView?.(card.dataset.appView, false);
  }

  if (accountPanel && accountPanel.style.display === "block") {
    closeAccountPanel();
  }

  scrollToCardWithShortcutAnimation(card);

  const firstFocusable = card.querySelector("input, textarea, select, button");
  if (firstFocusable && typeof firstFocusable.focus === "function") {
    setTimeout(() => {
      try {
        firstFocusable.focus({ preventScroll: true });
      } catch (_) {
        firstFocusable.focus();
      }
    }, 160);
  }
}

function scrollToCardWithShortcutAnimation(card, options = {}) {
  if (!card) return;
  scrollCardToViewportCenterReliably(card, options);
  if (card.classList) {
    card.classList.remove("shortcut-focus");
    void card.offsetWidth;
    card.classList.add("shortcut-focus");
    setTimeout(() => {
      try {
        card.classList.remove("shortcut-focus");
      } catch (_) {}
    }, 1250);
  }
}

function scrollCardToViewportCenterReliably(card, options = {}) {
  const target = card;
  if (!target || typeof target.getBoundingClientRect !== "function") return;

  if (dashboard && dashboard.style.display === "none") {
    if (!auth.currentUser?.uid || dashboard.classList.contains("preload-shell")) return;
    dashboard.style.display = "grid";
  }

  const repeats = Math.max(1, Number(options.repeats) || 5);
  const delayMs = Math.max(40, Number(options.delayMs) || 120);

  const runScroll = (behavior) => {
    const viewportHeight = Math.max(window.innerHeight || 0, 1);
    const targetRect = target.getBoundingClientRect();
    const absoluteTop = targetRect.top + window.scrollY;
    const desiredTop = Math.max(0, absoluteTop - ((viewportHeight - targetRect.height) / 2));
    try {
      window.scrollTo({ top: desiredTop, behavior });
    } catch (_) {
      window.scrollTo(0, desiredTop);
    }
  };

  try {
    target.scrollIntoView({ behavior: "smooth", block: "center" });
  } catch (_) {}
  runScroll("smooth");
  for (let i = 1; i < repeats; i += 1) {
    setTimeout(() => runScroll(i === repeats - 1 ? "auto" : "smooth"), i * delayMs);
  }
}

function handleGlobalShortcut(event) {
  if (!event.altKey) {
    resetActiveShortcutSequence();
    return;
  }

  const letter = getShortcutLetterFromEvent(event);
  if (!letter) return;

  // Alt + letter shortcuts should never type into focused inputs.
  event.preventDefault();
  event.stopPropagation();
  if (event.repeat) return;

  const now = Date.now();
  const sequenceTimeoutMs = 1600;
  if (now - activeShortcutLastKeyAt > sequenceTimeoutMs) {
    resetActiveShortcutSequence();
  }
  activeShortcutLastKeyAt = now;

  if (!activeShortcutKeys.has(letter)) {
    activeShortcutKeys.add(letter);
    if (activeShortcutKeys.size > 2) {
      const currentKeys = Array.from(activeShortcutKeys);
      activeShortcutKeys.clear();
      activeShortcutKeys.add(currentKeys[currentKeys.length - 2]);
      activeShortcutKeys.add(currentKeys[currentKeys.length - 1]);
    }
  }

  if (activeShortcutKeys.size < 2) return;

  const [first, second] = Array.from(activeShortcutKeys);
  const matchedShortcut = CARD_SHORTCUTS.find((def) => def.keys[0] === first && def.keys[1] === second);
  if (!matchedShortcut) return;

  event.preventDefault();
  activateCardShortcut(matchedShortcut);
  resetActiveShortcutSequence();
}

function handleGlobalShortcutKeyup(event) {
  const releasedKey = String(event.key || "").toLowerCase();
  if (releasedKey === "alt") {
    resetActiveShortcutSequence();
  }
}

document.addEventListener("keydown", handleGlobalShortcut);
document.addEventListener("keyup", handleGlobalShortcutKeyup);
window.addEventListener("blur", () => {
  resetActiveShortcutSequence();
});

renderKeyboardShortcutsBox();

async function completeWelcomeGuide() {
  if (welcomeGuideCompleting) return;
  welcomeGuideCompleting = true;
  const activeUserId = String(welcomeGuideUserId || auth.currentUser?.uid || "");
  closeWelcomeGuide();
  if (activeUserId) {
    try {
      await safeSetDoc(doc(db, "users", activeUserId, "settings", "onboarding"), {
        welcomeGuideCompleted: true,
        welcomeGuideVersion: WELCOME_GUIDE_VERSION,
        welcomeGuideCompletedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }, 'onboarding', { merge: true });
    } catch (_) {}
  }
  welcomeGuideCompleting = false;
}

async function nextWelcomeGuideStep() {
  const total = getWelcomeGuideSteps().length;
  if (welcomeGuideStepIndex >= total - 1) {
    await completeWelcomeGuide();
    return;
  }
  welcomeGuideStepIndex += 1;
  renderWelcomeGuideStep();
}

function prevWelcomeGuideStep() {
  if (welcomeGuideStepIndex <= 0) return;
  welcomeGuideStepIndex -= 1;
  renderWelcomeGuideStep();
}

async function skipWelcomeGuide() {
  await completeWelcomeGuide();
}

function openWelcomeGuideFromHelp() {
  const activeUserId = String(auth.currentUser?.uid || "").trim();
  closeAccountPanel();
  openWelcomeGuide(activeUserId);
}

function showTosError(message = "") {
  if (!tosError) return;
  tosError.innerText = String(message || "").trim();
}

function openTosModal(userId = "") {
  if (!tosModal) return;
  tosPendingUserId = String(userId || "").trim();
  showTosError("");
  if (tosReadCheckbox) {
    tosReadCheckbox.checked = false;
    tosReadCheckbox.closest(".tos-consent")?.classList.remove("needs-attention");
  }
  if (tosAgreeBtn) tosAgreeBtn.disabled = false;
  // Keep the terms gate separate from dashboard loading.
  if (signInModal) signInModal.style.display = "none";
  hideDashboardLoadingShell();
  tosModal.style.display = "flex";
  ensureAppBackGuardState("tos-gate", true);
}

function closeTosModal(force = false) {
  if (!tosModal) return;
  if (!force) return;
  tosModal.style.display = "none";
  ensureAppBackGuardState("tos-gate", false);
}

function resolveTosPendingWaiters(value) {
  const waiters = Array.isArray(tosResolvePendingQueue)
    ? [...tosResolvePendingQueue]
    : [];
  tosResolvePendingQueue = [];
  waiters.forEach((resolve) => {
    try {
      if (typeof resolve === "function") resolve(value);
    } catch (_) {}
  });
}

async function acceptTosAgreement() {
  const userId = String(tosPendingUserId || auth.currentUser?.uid || "").trim();
  if (!userId) {
    showTosError("Your session expired. Please sign in again.");
    return;
  }

  if (!tosReadCheckbox?.checked) {
    showTosError("Please check the box to confirm that you have read the Terms of Service.");
    tosReadCheckbox?.closest(".tos-consent")?.classList.add("needs-attention");
    tosReadCheckbox?.focus();
    return;
  }

  if (tosAgreeBtn) tosAgreeBtn.disabled = true;
  showTosError("");

  let retries = 0;
  const maxRetries = 2;

  async function attemptSave() {
    try {
      const activeUser = auth.currentUser;
      if (!activeUser?.uid || String(activeUser.uid) !== userId) {
        const authRaceErr = new Error("Auth session is not ready.");
        authRaceErr.code = "unauthenticated";
        throw authRaceErr;
      }

      await safeSetDoc(doc(db, "users", userId, "settings", "onboarding"), {
        tosAccepted: true,
        tosAcceptedAt: serverTimestamp(),
        tosVersion: TOS_VERSION,
        updatedAt: serverTimestamp()
      }, 'onboarding', { merge: true });

      closeTosModal(true);
      tosPendingUserId = "";
      resolveTosPendingWaiters(true);
      return true;
    } catch (err) {
      const authCode = String(err?.code || "").toLowerCase();
      const authRace = authCode.includes("unauthenticated") || authCode.includes("auth/");
      if (isFirestorePermissionDeniedError(err) || authRace) {
        if (retries < maxRetries) {
          retries++;
          await new Promise(r => setTimeout(r, 350 * retries));
          return await attemptSave();
        }
        showTosError(authRace ? "Session refresh issue. Please tap Agree again." : "Permission issue. Contact support if this persists.");
      } else if (err?.code === "unavailable" || err?.code === "failed-precondition") {
        showTosError("Connection issue. Please try again.");
      } else {
        notifyFirestoreError(err);
        showTosError("Could not save agreement. Please try again.");
      }
      return false;
    }
  }

  await attemptSave();
  if (tosAgreeBtn) tosAgreeBtn.disabled = false;
}

async function ensureTosAccepted(userId) {
  const activeUserId = String(userId || "").trim();
  if (!activeUserId) return false;
  
  // Guard: ensure auth state is stable before reading
  if (!auth.currentUser?.uid) {
    structuredLog('warn', 'tos.auth_check', 'User logged out during TOS check');
    return false;
  }

  try {
    const snap = await fsGetDoc(doc(db, "users", activeUserId, "settings", "onboarding"), 'onboarding', { silentPermissionDenied: true });
    const data = snap.exists ? (snap.data || {}) : {};
    const accepted = data.tosAccepted === true;
    const acceptedVersion = String(data.tosVersion || "").trim();
    if (accepted && acceptedVersion === String(TOS_VERSION)) return true;
  } catch (err) {
    structuredLog('warn', 'tos.read', err?.message || String(err), { userId: activeUserId });
    // If onboarding read fails, keep gate visible and require explicit agree action.
  }

  openTosModal(activeUserId);
  return await new Promise((resolve) => {
    tosResolvePendingQueue.push(resolve);
  });
}

function openReportRedirectConfirm() {
  if (!reportRedirectConfirmModal) return;
  reportRedirectConfirmModal.style.display = "flex";
  ensureAppBackGuardState("report-redirect-confirm", true);
}

function closeReportRedirectConfirm(event, force = false) {
  if (!reportRedirectConfirmModal) return;
  if (!force && event && event.target !== reportRedirectConfirmModal) return;
  reportRedirectConfirmModal.style.display = "none";
}

function continueReportRedirect() {
  closeReportRedirectConfirm(null, true);
  window.open("https://mail.google.com/mail/?view=cm&fs=1&to=support.lumevine@gmail.com", "_blank", "noopener,noreferrer");
}

async function maybeShowWelcomeGuide(userId) {
  const activeUserId = String(userId || "").trim();
  if (!activeUserId || !welcomeGuideModal || welcomeGuideCheckedThisSession) return;
  
  // Guard: verify auth state stability
  if (auth.currentUser?.uid !== activeUserId) {
    structuredLog('warn', 'welcome.auth_mismatch', 'Auth state changed before welcome guide');
    return;
  }
  
  welcomeGuideCheckedThisSession = true;
  welcomeGuideUserId = activeUserId;

  try {
    const snap = await fsGetDoc(doc(db, "users", activeUserId, "settings", "onboarding"), 'onboarding', { silentPermissionDenied: true });
    const data = snap.exists ? (snap.data || {}) : {};
    
    // Defensive: check if data is actually an object
    if (typeof data !== 'object' || data === null) {
      structuredLog('warn', 'welcome.data_shape', 'Onboarding data malformed', { type: typeof data });
      openWelcomeGuide(activeUserId);
      return;
    }
    
    const savedGuideVersion = Number(data.welcomeGuideVersion) || 0;
    if (!data.welcomeGuideCompleted || savedGuideVersion < WELCOME_GUIDE_VERSION) {
      const weeklySnap = await fsGetDoc(doc(db, "users", activeUserId, "settings", "weeklyTargets"), 'weeklyTargets');

      if (!weeklySnap.exists) {
        await fsSetDoc(doc(db, "users", activeUserId, "settings", "weeklyTargets"), {
          waterGoal: 0,
          sleepTarget: 8,
          taskTarget: 5,
          updatedAt: serverTimestamp()
        }, 'weeklyTargets', { merge: true });
      }

      openWelcomeGuide(activeUserId);
    }
  } catch (err) {
    structuredLog('warn', 'welcome.init', err?.message || String(err), { userId: activeUserId });
    openWelcomeGuide(activeUserId);
  }
}

async function ensureThemeSelection(userId) {
  const activeUserId = String(userId || "").trim();
  if (!activeUserId) return;
  const selectionRevision = themeSelectionRevision;
  const storedTheme = getStoredTheme(activeUserId);
  if (storedTheme && selectionRevision === themeSelectionRevision) {
    applyTheme(storedTheme, activeUserId);
  }

  try {
    const profileSnap = await fsGetDoc(doc(db, "users", activeUserId, "settings", "profile"), "profile");
    if (
      selectionRevision !== themeSelectionRevision
      || (auth.currentUser?.uid && auth.currentUser.uid !== activeUserId)
    ) return;
    const savedTheme = normalizeTheme(profileSnap.exists ? profileSnap.data?.theme : "");
    if (savedTheme) {
      applyTheme(savedTheme, activeUserId);
      return;
    }
  } catch (err) {
    structuredLog("warn", "theme.read", err?.message || String(err), { userId: activeUserId });
  }

  if (
    selectionRevision !== themeSelectionRevision
    || (auth.currentUser?.uid && auth.currentUser.uid !== activeUserId)
  ) return;
  await openThemeSetupModal(activeUserId);
}

function toggleAuth(){
  stopSignInBackoffCountdown();
  if (authMode === "signin") ensureAppBackGuardState("auth-signup", true);
  authMode=authMode==="signin"?"signup":"signin";
  authEmailProviderCheckSequence += 1;
  if (authEmailProviderCheckTimer) {
    clearTimeout(authEmailProviderCheckTimer);
    authEmailProviderCheckTimer = null;
  }
  if (usernameLiveCheckTimer) {
    clearTimeout(usernameLiveCheckTimer);
    usernameLiveCheckTimer = null;
  }
  usernameLiveCheckSequence += 1;
  const title=document.getElementById("modalTitle");
  const button=document.getElementById("actionButton");
  const toggleText=document.getElementById("toggleText");
  hideAuthModalError();
  if(authMode==="signup"){
    title.innerText="Create a Lumevine Account 🌟";
    button.innerText="Sign Up";
    googleAuthButton.innerText = "Continue with Google";
    toggleText.innerText="Already have an account? Sign In";
    usernameInput.style.display = "block";
    if (displayNameInput) displayNameInput.style.display = "block";
    if (resetPasswordButton) resetPasswordButton.style.display = "none";
    setPageTitle("signup");
  } else {
    title.innerText="Welcome to Lumevine 🌟";
    button.innerText="Sign In";
    googleAuthButton.innerText = "Continue with Google";
    toggleText.innerText="Don't have an account? Sign Up";
    usernameInput.style.display = "none";
    if (resetPasswordButton) resetPasswordButton.style.display = "block";
    if (displayNameInput) {
      displayNameInput.style.display = "none";
      displayNameInput.value = "";
    }
    setPageTitle("signin");
  }
  setResendVerificationButtonState();
}

async function resendVerificationEmailFromModal() {
  const email = emailInput.value.trim().toLowerCase();
  const password = passwordInput.value.trim();
  const error = document.getElementById("signInError");
  error.style.display = "none";

  if (verificationCooldownRemaining > 0) return;

  if (!email || !password) {
    error.style.display = "block";
    error.style.color = "#ff6b6b";
    error.innerText = "Enter email and password to resend verification.";
    return;
  }

  const emailValidation = validateEmailFormat(email);
  if (!emailValidation.ok) {
    error.style.display = "block";
    error.style.color = "#ff6b6b";
    error.innerText = emailValidation.message;
    return;
  }

  try {
    showAuthModalError("Hang on, resending verification email...", "auth_progress", "#9fd0ff");
    const credential = await signInWithEmailAndPassword(auth, email, password);
    await credential.user.reload();

    if (credential.user.emailVerified) {
      error.style.display = "block";
      error.style.color = "#7CFFB2";
      error.innerText = "This email is already verified. You can sign in now.";
      await signOut(auth);
      return;
    }

    const verifyResult = await sendVerificationEmailReliable(credential.user);
    await signOut(auth);

    if (!verifyResult.ok) {
      throw verifyResult.error;
    }

    markVerificationSentNow(email);
    startVerificationCooldown(110);
    error.style.display = "block";
    error.style.color = "#7CFFB2";
    error.innerText = "Verification email resent. It may take up to 10 minutes; check Inbox/Spam/Promotions.";
  } catch (err) {
    error.style.display = "block";
    error.style.color = "#ff6b6b";
    error.innerText = err?.message || "Could not resend verification email.";
  } finally {
    clearAuthProgressMessage();
  }
}

async function finalizePendingEmailSignupProfile(user) {
  const activeUser = user || auth.currentUser;
  const email = String(activeUser?.email || "").trim().toLowerCase();
  if (!activeUser?.uid || !email || !activeUser.emailVerified) return false;

  const pending = readPendingEmailSignup(email);
  if (!pending) return false;

  const usernameValidation = validateSignupUsername(pending.username || "");
  const displayValidation = validateSignupDisplayName(pending.displayName || "");
  if (!usernameValidation.ok || !displayValidation.ok) {
    throw new Error("Your saved signup details are no longer valid. Please contact support before continuing.");
  }

  const usernameExact = getCaseSensitiveUsernameInputValue(pending.username || "") || usernameValidation.normalized;
  const displayName = normalizeDisplayNameValue(displayValidation.normalized);
  const existing = await resolveUserDirectoryByUsername(usernameExact, {
    forceRefresh: true,
    preferServer: true
  });
  if (existing?.uid && existing.uid !== activeUser.uid) {
    const suggestions = await getAvailableUsernameSuggestions(usernameExact);
    throw new Error(`That username was claimed while your email was being verified. ${getUsernameTakenMessage(suggestions)}`);
  }

  await claimUsernameDirectoryEntry(activeUser.uid, usernameExact, email, displayName);
  await updateProfile(activeUser, { displayName });
  const displayNameChangeAppliedAtMs = getServerNowDate().getTime();
  await safeSetDoc(doc(db, "users", activeUser.uid, "settings", "profile"), {
    googleIdentitySetupCompleted: false,
    username: usernameExact,
    name: usernameExact,
    displayName,
    displayNameDashboardChangedAt: new Date(),
    displayNameDashboardChangedAtMs: displayNameChangeAppliedAtMs,
    displayNameDashboardCooldownUntilMs: displayNameChangeAppliedAtMs + DISPLAY_NAME_EDIT_COOLDOWN_MS,
    updatedAt: serverTimestamp()
  }, "profile", { merge: true });
  await upsertUserDirectoryProfile(activeUser, {
    username: usernameExact,
    displayName
  });
  cacheAccountUsername(activeUser.uid, usernameExact);
  clearPendingEmailSignup(email);
  return true;
}

async function handleAuth() {
  const username = usernameInput.value.trim();
  const displayNameRaw = String(displayNameInput?.value || "").trim();
  let usernameKey = normalizeUsernameForDirectoryKey(username);
  const email = emailInput.value.trim().toLowerCase();
  const password = passwordInput.value.trim();
  const error = document.getElementById("signInError");
  let startedSignupAuthFlow = false;

  if (!email || !password) {
    showAuthModalError("Email and password are required!", "credentials");
    return;
  }

  const emailValidation = validateEmailFormat(email);
  if (!emailValidation.ok) {
    showAuthModalError(emailValidation.message, "credentials");
    return;
  }

  if (authMode === "signup") {
    const validation = validateSignupUsername(username);
    if (!validation.ok) {
      showAuthModalError(validation.message, "username");
      return;
    }
    const displayValidation = validateSignupDisplayName(displayNameRaw);
    if (!displayValidation.ok) {
      showAuthModalError(displayValidation.message, "display_name");
      return;
    }
    usernameKey = normalizeUsernameForDirectoryKey(username);
  }

  const signupDisplayName = normalizeDisplayNameValue(displayNameRaw);
  const usernameExact = getCaseSensitiveUsernameInputValue(username);

  if (authMode === "signin") {
    const remaining = getAuthBackoffRemainingMs("signin", email);
    if (remaining > 0) {
      startSignInBackoffCountdown(email, remaining);
      return;
    }
  }

  try {
    showAuthModalError(
      authMode === "signup" ? "Hang on, signing up..." : "Hang on, signing in...",
      "auth_progress",
      "#9fd0ff"
    );
    if (authMode === "signup") {
      try {
        const usernameExists = await usernameExistsLiveInFirestore(usernameKey);
        if (usernameExists) {
          const suggestions = await getAvailableUsernameSuggestions(usernameExact);
          showAuthModalError(getUsernameTakenMessage(suggestions), "username_exists");
          return;
        }
      } catch (lookupErr) {
        showAuthModalError(
          isFirestorePermissionDeniedError(lookupErr)
            ? "We could not verify username availability because the username registry is unavailable. No account was created; try again shortly."
            : (lookupErr?.message || "Could not verify username right now.")
        );
        return;
      }

      signupFlowInProgress = true;
      suppressUnverifiedSigninPromptUntilMs = Date.now() + (2 * 60 * 1000);
      startedSignupAuthFlow = true;
      const userCredential = await createUserWithEmailAndPassword(auth, email, password);
      const verifyResult = await sendVerificationEmailReliable(userCredential.user);
      savePendingEmailSignup(email, {
        username: usernameExact,
        displayName: signupDisplayName
      });

      await signOut(auth);
      authMode = "signin";
      setResendVerificationButtonState();
      const title = document.getElementById("modalTitle");
      const button = document.getElementById("actionButton");
      const toggleText = document.getElementById("toggleText");
      title.innerText = "Welcome to Lumevine 🌟";
      button.innerText = "Sign In";
      googleAuthButton.innerText = "Continue with Google";
      toggleText.innerText = "Don't have an account? Sign Up";
      usernameInput.style.display = "none";
      if (resetPasswordButton) resetPasswordButton.style.display = "block";
      if (displayNameInput) {
        displayNameInput.style.display = "none";
        displayNameInput.value = "";
      }
      setPageTitle("signin");

      clearAuthProgressMessage();
      authModalErrorKind = "";
      error.style.display = "block";
      error.style.color = verifyResult.ok ? "#7CFFB2" : "#ff6b6b";
      error.innerText = verifyResult.ok
        ? "Account created, but your profile will not be activated until you verify your email. Check Inbox/Spam/Promotions, then sign in."
        : `Account created but not activated: verification email failed: ${verifyResult.error?.message || "Use Resend Verification Email and try again."}`;
      if (verifyResult.ok) {
        markVerificationSentNow(email);
        startVerificationCooldown(110);
      }
      return;
    } else {
      markPendingRequestLoginAlertForNextSessionStart();
      const signInMethods = await fetchSignInMethodsForEmail(auth, email).catch(() => []);
      if (signInMethods.includes("google.com") && !signInMethods.includes("password")) {
        clearPendingRequestLoginAlertFlag();
        error.style.display = "block";
        error.style.color = "#ff6b6b";
        error.innerText = "This email uses Google sign-in. Use Google login instead of a password.";
        return;
      }
      const credential = await signInWithEmailAndPassword(auth, email, password);
      await credential.user.reload();
      clearAuthBackoffState("signin", email);
      const skipEmailVerificationGate = isGoogleProviderUser(credential.user);

      if (!credential.user.emailVerified && !skipEmailVerificationGate) {
        clearPendingRequestLoginAlertFlag();
        openEmailVerificationGate(credential.user);
        hideSplash();
        return;
      }
      if (credential.user.emailVerified && !skipEmailVerificationGate) {
        try {
          await finalizePendingEmailSignupProfile(credential.user);
        } catch (profileErr) {
          await signOut(auth);
          clearPendingRequestLoginAlertFlag();
          showAuthModalError(profileErr?.message || "Your verified profile could not be activated. Please try again.");
          return;
        }
      }
    }
  } catch (err) {
    if (authMode === "signin") {
      clearPendingRequestLoginAlertFlag();
    }
    const code = String(err?.code || "");
    const credentialError = code === "auth/invalid-credential"
      || code === "auth/user-not-found"
      || code === "auth/wrong-password"
      || code === "auth/invalid-email";

    if (authMode === "signin" && credentialError) {
      const googleOnlyEmail = await isGoogleOnlySignInEmail(email);
      if (googleOnlyEmail) {
        showAuthModalError("This email was signed up with Google. Choose Continue with Google to proceed.", "credentials");
        return;
      }
    }

    if (authMode === "signin") {
      const authFailure = credentialError || code === "auth/too-many-requests";

      if (authFailure) {
        const backoff = registerAuthBackoffFailure("signin", email);
        if (backoff.remainingMs > 0) {
          startSignInBackoffCountdown(email, backoff.remainingMs);
          return;
        }
      }
    }

    if (credentialError) {
      showAuthModalError("The email or password you entered is incorrect.", "credentials");
      return;
    }

    if (authMode === "signup" && code === "auth/email-already-in-use") {
      showAuthModalError("Email already exists. Sign in instead or use a different email.", "credentials");
      return;
    }

    if (authMode === "signup" && code === "auth/weak-password") {
      showAuthModalError("Password must be at least 6 characters.", "credentials");
      return;
    }

    showAuthModalError(err?.message || "Could not sign in right now.");
  } finally {
    if (startedSignupAuthFlow) {
      signupFlowInProgress = false;
    }
  }
}

async function signOutUser() {
  const shouldSignOut = await appConfirm("Sign out of your account now?");
  if (!shouldSignOut) return;

  const signingOutUserId = String(auth.currentUser?.uid || lastAuthenticatedUserId || "").trim();
  closeAccountPanel();
  closeAddFriendModal(null, true);
  const pendingToastId = showPendingToast("Hang on, signing out...");
  try {
    await signOut(auth);
    if (signingOutUserId) {
      lastAuthenticatedUserId = "";
    }
  } catch (_) {
    showToast("Could not sign out right now.");
  } finally {
    clearPendingToast(pendingToastId);
  }
}

function isLocalhostGoogleAuthBlocked() {
  const host = String(window.location.hostname || "").toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

async function handleGoogleAuth() {
  const error = document.getElementById("signInError");
  error.style.display = "none";
  if (authModalErrorKind === "auth_progress") hideAuthModalError();

  if (window.location.protocol === "file:" || isLocalhostGoogleAuthBlocked()) {
    clearPendingRequestLoginAlertFlag();
    showAuthModalError(
      "Google sign-in is disabled on local preview. Use email/password here, or test Google auth on the hosted site.",
      "credentials"
    );
    return;
  }

  try {
    markPendingRequestLoginAlertForNextSessionStart();
    await signInWithPopup(auth, googleProvider);
  } catch (err) {
    clearPendingRequestLoginAlertFlag();
    const errCode = String(err?.code || "").toLowerCase();
    if (errCode === "auth/popup-closed-by-user" || errCode === "auth/cancelled-popup-request") {
      hideAuthModalError();
      return;
    }
    const currentHost = window.location.hostname || "unknown-host";
    const isUnauthorizedDomain = (err?.code || "").includes("unauthorized-domain");
    error.style.display = "block";
    error.innerText = isUnauthorizedDomain
      ? "This domain is not authorized for sign-in. Ask the app administrator to authorize '" + currentHost + "', then reload."
      : (err.message || "Google authentication failed.");
  }
}

async function sendResetPasswordEmail() {
  const email = emailInput.value.trim().toLowerCase();
  const error = document.getElementById("signInError");
  error.style.display = "none";

  if (!email) {
    error.style.display = "block";
    error.style.color = "#ff6b6b";
    error.innerText = "Enter your email first, then tap Reset Password.";
    return;
  }

  const emailValidation = validateEmailFormat(email);
  if (!emailValidation.ok) {
    error.style.display = "block";
    error.style.color = "#ff6b6b";
    error.innerText = emailValidation.message;
    return;
  }

  try {
    showAuthModalError("Hang on, sending reset password email...", "auth_progress", "#9fd0ff");
    const methods = await fetchSignInMethodsForEmail(auth, email);
    if (methods.includes("google.com") && !methods.includes("password")) {
      error.style.display = "block";
      error.style.color = "#ff6b6b";
      error.innerText = "This email uses Google sign-in. Use Google login (no password to reset).";
      return;
    }

    const resetResult = await sendPasswordResetReliable(email);
    if (!resetResult.ok) {
      throw resetResult.error;
    }
    error.style.display = "block";
    error.style.color = "#7CFFB2";
    error.innerText = "Password reset email sent. Check Inbox/Spam/Promotions.";
  } catch (err) {
    error.style.display = "block";
    error.style.color = "#ff6b6b";
    error.innerText = err?.message || "Could not send reset email.";
    console.error("Reset password error:", err?.code || err);
  } finally {
    clearAuthProgressMessage();
  }
}

async function sendAccountResetPasswordEmail() {
  const user = auth.currentUser;
  if (!user) {
    showToast("Please sign in first.");
    return;
  }

  const cooldownRemaining = accountPasswordResetCooldownUntilMs - getServerNowDate().getTime();
  if (cooldownRemaining > 0) {
    showToast(`Please wait ${formatCountdownClock(cooldownRemaining)} before sending another reset email.`);
    applyAccountPasswordResetCooldownUI(cooldownRemaining);
    return;
  }

  const email = (user.email || accountEmail?.innerText || "").trim().toLowerCase();
  if (!email || email === "-") {
    if (accountResetPasswordStatus) {
      accountResetPasswordStatus.innerText = "No email was found for this account.";
      accountResetPasswordStatus.style.color = "#ff6b6b";
    }
    showToast("No email found for this account.");
    return;
  }

  let pendingToastId = 0;
  try {
    if (accountResetPasswordStatus) {
      accountResetPasswordStatus.innerText = "Sending a password reset email...";
      accountResetPasswordStatus.style.color = "#9fd0ff";
    }
    pendingToastId = showPendingToast("Hang on, sending reset password email...");
    const methods = await fetchSignInMethodsForEmail(auth, email);
    if (methods.includes("google.com") && !methods.includes("password")) {
      clearPendingToast(pendingToastId);
      pendingToastId = 0;
      if (accountResetPasswordStatus) {
        accountResetPasswordStatus.innerText = "This account uses Google sign-in; no password reset email is needed.";
        accountResetPasswordStatus.style.color = "#ffcc80";
      }
      showToast("This account uses Google sign-in, so no password reset is needed.");
      return;
    }

    const resetResult = await sendPasswordResetReliable(email);
    if (!resetResult.ok) {
      throw resetResult.error;
    }
    startAccountPasswordResetCooldown(PASSWORD_RESET_COOLDOWN_MS);
    clearPendingToast(pendingToastId);
    pendingToastId = 0;
    if (accountResetPasswordStatus) {
      accountResetPasswordStatus.innerText = `Sent to ${email}. Check your inbox, spam, or promotions folder.`;
      accountResetPasswordStatus.style.color = "#7CFFB2";
    }
    showToast(`Password reset email sent to ${email}.`);
  } catch (err) {
    console.error("Account reset password error:", err?.code || err);
    clearPendingToast(pendingToastId);
    pendingToastId = 0;
    if (accountResetPasswordStatus) {
      accountResetPasswordStatus.innerText = err?.message || "Could not send the password reset email.";
      accountResetPasswordStatus.style.color = "#ff6b6b";
    }
    showToast(err?.message || "Could not send reset email.");
  } finally {
    clearPendingToast(pendingToastId);
  }
}

async function editAccountDisplayName() {
  const user = auth.currentUser;
  if (!user?.uid) {
    showToast("Please sign in first.");
    return;
  }

  const cooldownRemaining = Math.max(0, displayNameEditCooldownUntilMs - getServerNowDate().getTime());
  if (cooldownRemaining > 0) {
    setAccountDisplayNameError(`Display name can be changed again in ${formatDisplayNameCooldownClock(cooldownRemaining)}.`);
    return;
  }

  const cooldownCheck = getDisplayNameEditCooldownRemainingFromProfile(user.uid, true);

  const currentDisplayName = normalizeDisplayNameValue(accountDisplayName?.innerText || user.displayName || "")
    || "";
  let nextDisplayName = "";
  let promptSeed = currentDisplayName;
  while (true) {
    const nextRaw = await appPrompt(
      "Enter display name (1-20 chars; letters, numbers, spaces, underscores, dashes).",
      promptSeed,
      { title: "Edit display name", confirmText: "Save" }
    );
    if (nextRaw === null) return;

    const refreshedCooldownRemaining = await cooldownCheck;
    if (refreshedCooldownRemaining > 0) {
      startDisplayNameEditCooldown(refreshedCooldownRemaining);
      setAccountDisplayNameError(`Display name can be changed again in ${formatDisplayNameCooldownClock(refreshedCooldownRemaining)}.`);
      return;
    }

    const nextTrimmed = String(nextRaw || "").trim();
    if (!nextTrimmed) {
      await appAlert("Display name is required.");
      promptSeed = "";
      continue;
    }

    const validation = validateSignupDisplayName(nextTrimmed);
    if (!validation.ok) {
      await appAlert(validation.message || "Invalid display name.");
      promptSeed = nextTrimmed;
      continue;
    }

    nextDisplayName = validation.normalized || normalizeDisplayNameValue(nextTrimmed);
    if (!nextDisplayName) {
      await appAlert("Display name is required.");
      promptSeed = nextTrimmed;
      continue;
    }
    break;
  }

  if (nextDisplayName === currentDisplayName) {
    showToast("Display name is unchanged.");
    return;
  }

  try {
    await updateProfile(user, { displayName: nextDisplayName });
    if (accountDisplayName) accountDisplayName.innerText = nextDisplayName;
    setAccountDisplayNameError("");

    const cooldownUntilMs = getServerNowDate().getTime() + DISPLAY_NAME_EDIT_COOLDOWN_MS;
    startDisplayNameEditCooldown(DISPLAY_NAME_EDIT_COOLDOWN_MS);

    await upsertUserDirectoryProfile(user, {
      displayName: nextDisplayName
    });

    await safeSetDoc(doc(db, "users", user.uid, "settings", "profile"), {
      displayName: nextDisplayName,
      displayNameDashboardChangedAt: serverTimestamp(),
      displayNameDashboardChangedAtMs: getServerNowDate().getTime(),
      displayNameDashboardCooldownUntilMs: cooldownUntilMs,
      updatedAt: serverTimestamp()
    }, 'profile', { merge: true });

    const socialProfile = buildUserSocialProfileSnapshot(user);
    await Promise.allSettled([
      safeSetDoc(doc(db, "users", user.uid, "social", "profile"), {
        ...socialProfile,
        updatedAt: serverTimestamp()
      }, null, { merge: true }),
      syncSocialProfileToFriendQueue(user, socialProfile),
      syncSocialProfileToFriendsMirror(user, socialProfile)
    ]);

    await Promise.allSettled([
      loadFriendRequests(user.uid),
      loadSentFriendRequests(user.uid),
      loadFriendsInsights(user.uid)
    ]);

    showToast("Display name updated.");
  } catch (err) {
    notifyFirestoreError(err);
  }
}

function setAddFriendError(message = "") {
  if (!addFriendError) return;
  addFriendError.innerText = String(message || "");
  addFriendError.style.display = message ? "block" : "none";
}

function setAddFriendBusy(isBusy) {
  addFriendSubmitting = !!isBusy;
  if (addFriendConfirmBtn) {
    addFriendConfirmBtn.disabled = !!isBusy;
    addFriendConfirmBtn.innerText = isBusy ? "Sending..." : "Send Request";
  }
  if (addFriendCancelBtn) addFriendCancelBtn.disabled = !!isBusy;
  if (addFriendEmailInput) addFriendEmailInput.disabled = !!isBusy;
}

function closeAddFriendModal(event, force = false) {
  if (event?.target && event.target !== addFriendModal) return;
  if (addFriendSubmitting && !force) return;
  if (addFriendModal) addFriendModal.style.display = "none";
  setAddFriendError("");
}

function startAddFriendRequest() {
  const user = auth.currentUser;
  if (!user) {
    showToast("Please sign in first.");
    return;
  }
  if (addFriendModal) addFriendModal.style.display = "flex";
  ensureAppBackGuardState("add-friend", true);
  setAddFriendBusy(false);
  setAddFriendError("");
  if (addFriendEmailInput) {
    addFriendEmailInput.value = "";
    addFriendEmailInput.focus();
  }
}

function setReverseFriendRequestPromptBusy(isBusy, activeAction = "") {
  reverseFriendRequestPromptBusy = !!isBusy;
  if (!reverseFriendRequestPreview) return;
  const actionButtons = reverseFriendRequestPreview.querySelectorAll("button[data-reverse-request-action]");
  actionButtons.forEach((button) => {
    const buttonAction = String(button.dataset.reverseRequestAction || "");
    button.disabled = !!isBusy;
    button.textContent = isBusy && buttonAction === activeAction
      ? (activeAction === "accept" ? "Accepting..." : "Declining...")
      : (buttonAction === "accept" ? "Accept" : "Decline");
  });
}

function closeReverseFriendRequestModal(event, force = false, result = "dismiss") {
  if (event?.target && event.target !== reverseFriendRequestModal) return;
  if (reverseFriendRequestPromptBusy && !force) return;
  if (reverseFriendRequestModal) reverseFriendRequestModal.style.display = "none";
  if (reverseFriendRequestPreview) reverseFriendRequestPreview.innerHTML = "";
  setReverseFriendRequestPromptBusy(false);

  if (typeof reverseFriendRequestPromptResolver === "function") {
    const resolver = reverseFriendRequestPromptResolver;
    reverseFriendRequestPromptResolver = null;
    resolver(String(result || "dismiss"));
  }
}

async function openReverseFriendRequestPrompt(requestEntry) {
  const entry = requestEntry && typeof requestEntry === "object" ? requestEntry : null;
  if (!entry?.fromUid) return "dismiss";

  // Hide Add Friend overlay so app background remains visible behind this prompt.
  if (addFriendModal) addFriendModal.style.display = "none";

  if (!reverseFriendRequestModal || !reverseFriendRequestPreview) {
    const fallbackSenderName = getFriendDisplayName({
      uid: entry.fromUid,
      email: entry.fromEmail,
      name: entry.fromName
    }, "Friend");
    const shouldAcceptNow = await appConfirm(`${fallbackSenderName} has already sent you a friend request. Accept it now?`);
    if (shouldAcceptNow) {
      return await respondToFriendRequest(entry, "accept") ? "accept" : "dismiss";
    }
    return "dismiss";
  }

  if (typeof reverseFriendRequestPromptResolver === "function") {
    closeReverseFriendRequestModal(null, true, "dismiss");
  }

  return new Promise((resolve) => {
    reverseFriendRequestPromptResolver = resolve;
    setReverseFriendRequestPromptBusy(false);

    const senderName = escapeHtml(getFriendDisplayName({
      displayName: entry.fromDisplayName,
      uid: entry.fromUid,
      email: entry.fromEmail,
      name: entry.fromName
    }, "Friend"));
    const senderHandle = escapeHtml(formatUsernameHandle(entry.fromUsername, entry.fromEmail));

    const row = document.createElement("div");
    row.className = "friend-row";
    row.innerHTML = `<strong>${senderName}</strong><small>${senderHandle}</small><small>Pending friend request</small>`;

    const actions = document.createElement("div");
    actions.className = "friend-actions";

    const acceptBtn = document.createElement("button");
    acceptBtn.type = "button";
    acceptBtn.innerText = "Accept";
    acceptBtn.setAttribute("data-reverse-request-action", "accept");
    acceptBtn.onclick = async (event) => {
      event.stopPropagation();
      if (reverseFriendRequestPromptBusy) return;
      setReverseFriendRequestPromptBusy(true, "accept");
      const succeeded = await respondToFriendRequest(entry, "accept");
      if (succeeded) closeReverseFriendRequestModal(null, true, "accept");
      else setReverseFriendRequestPromptBusy(false);
    };

    const declineBtn = document.createElement("button");
    declineBtn.type = "button";
    declineBtn.className = "import-transfer-cancel";
    declineBtn.innerText = "Decline";
    declineBtn.setAttribute("data-reverse-request-action", "decline");
    declineBtn.onclick = async (event) => {
      event.stopPropagation();
      if (reverseFriendRequestPromptBusy) return;
      setReverseFriendRequestPromptBusy(true, "decline");
      const succeeded = await respondToFriendRequest(entry, "decline");
      if (succeeded) closeReverseFriendRequestModal(null, true, "decline");
      else setReverseFriendRequestPromptBusy(false);
    };

    actions.append(acceptBtn, declineBtn);
    row.append(actions);

    reverseFriendRequestPreview.innerHTML = "";
    reverseFriendRequestPreview.appendChild(row);
    reverseFriendRequestModal.style.display = "flex";
  });
}

async function getActiveFriendCount(userId, userEmail = "") {
  const safeUserId = String(userId || "").trim();
  const safeUserEmail = String(userEmail || "").trim().toLowerCase();
  if (!safeUserId) return 0;

  const acceptedFriends = new Set();
  try {
    const friendsSnap = await getDocs(collection(db, "users", safeUserId, "friends"));
    friendsSnap.docs.forEach((docSnap) => {
      const data = docSnap.data() || {};
      const status = String(data.status || "accepted").trim().toLowerCase();
      const friendUid = String(data.friendUid || docSnap.id || "").trim();
      if (status === "accepted" && friendUid) {
        acceptedFriends.add(friendUid);
      }
    });
  } catch (_) {}

  const queueAccepted = new Set();
  const unfriendedFriendUids = new Set();
  try {
    const [sentQueueSnap, receivedQueueSnap, receivedByEmailSnap] = await Promise.all([
      getDocs(query(collection(db, "friendRequestsQueue"), where("fromUid", "==", safeUserId))),
      getDocs(query(collection(db, "friendRequestsQueue"), where("toUid", "==", safeUserId))),
      safeUserEmail
        ? getDocs(query(collection(db, "friendRequestsQueue"), where("toEmail", "==", safeUserEmail)))
        : Promise.resolve({ docs: [] })
    ]);

    [...sentQueueSnap.docs, ...receivedQueueSnap.docs, ...receivedByEmailSnap.docs].forEach((docSnap) => {
      const data = docSnap.data() || {};
      const fromUid = String(data.fromUid || "").trim();
      const toUid = String(data.toUid || "").trim();
      const status = String(data.status || "").trim().toLowerCase();
      const isSender = fromUid === safeUserId;
      const friendUid = isSender ? toUid : fromUid;
      if (!friendUid) return;

      if (status === "unfriended") {
        unfriendedFriendUids.add(friendUid);
        return;
      }
      if (status === "accepted") {
        queueAccepted.add(friendUid);
      }
    });
  } catch (_) {}

  queueAccepted.forEach((friendUid) => {
    if (!unfriendedFriendUids.has(friendUid)) acceptedFriends.add(friendUid);
  });
  unfriendedFriendUids.forEach((friendUid) => acceptedFriends.delete(friendUid));

  return acceptedFriends.size;
}

function getMoodStateMeta(moodValue) {
  const moodText = String(moodValue || "").toLowerCase();
  if (!moodText) {
    return {
      logged: false,
      label: "Not logged",
      score: 0,
      wellnessFactor: 0,
      crashRisk: 0,
      burnoutBoost: 0,
      riskReason: ""
    };
  }

  if (/�|\bangry\b|\bfurious\b|\brage\b|\bmad\b/.test(moodText)) {
    return {
      logged: true,
      label: "Angry",
      score: 1,
      wellnessFactor: 0.08,
      crashRisk: 40,
      burnoutBoost: 18,
      riskReason: "Anger spike detected"
    };
  }

  if (/😔|\bsad\b|\blow\b|\bdown\b|\bdepressed\b|\bdrained\b|\btired\b/.test(moodText)) {
    return {
      logged: true,
      label: "Low",
      score: 2,
      wellnessFactor: 0.3,
      crashRisk: 24,
      burnoutBoost: 10,
      riskReason: "Low mood detected"
    };
  }

  if (/😣|\bstressed\b|\bstress\b|\boverwhelmed\b|\banxious\b|\banxiety\b/.test(moodText)) {
    return {
      logged: true,
      label: "Stressed",
      score: 3,
      wellnessFactor: 0.18,
      crashRisk: 32,
      burnoutBoost: 14,
      riskReason: "Stress spike detected"
    };
  }

  if (/😐|\bneutral\b|\bnuetral\b|\bok\b|\bokay\b|\bmeh\b/.test(moodText)) {
    return {
      logged: true,
      label: "Neutral",
      score: 4,
      wellnessFactor: 0.65,
      crashRisk: 10,
      burnoutBoost: 4,
      riskReason: ""
    };
  }

  if (/😊|\bhappy\b|\bgood\b|\bgreat\b|\bawesome\b|\bfine\b|\benergized\b|\bpumped\b/.test(moodText)) {
    return {
      logged: true,
      label: "Happy",
      score: 5,
      wellnessFactor: 1,
      crashRisk: 0,
      burnoutBoost: 0,
      riskReason: ""
    };
  }

  if (/🤩|\bexcited\b|\bthrilledl\b|\belated\b|\bovejoyed\b|\bstoked\b|\beuphoricl\b/.test(moodText)) {
    return {
      logged: true,
      label: "Excited",
      score: 6,
      wellnessFactor: 1.2,
      crashRisk: -2,
      burnoutBoost: -3,
      riskReason: ""
    };
  }

  return {
    logged: true,
    label: "Unrecognized",
    score: 0,
    wellnessFactor: 0,
    crashRisk: 0,
    burnoutBoost: 0,
    riskReason: ""
  };
}

function getMoodWellnessFactorFromScore(scoreValue) {
  const score = Number(scoreValue) || 0;
  if (score >= 5.5) return 1.2;
  if (score >= 4.5) return 1;
  if (score >= 3.5) return 0.65;
  if (score >= 2.5) return 0.18;
  if (score >= 1.5) return 0.3;
  if (score > 0) return 0.08;
  return 0;
}

function getMoodLabelFromScore(scoreValue) {
  const score = Number(scoreValue) || 0;
  if (score >= 5.5) return "Excited";
  if (score >= 4.5) return "Happy";
  if (score >= 3.5) return "Neutral";
  if (score >= 2.5) return "Stressed";
  if (score >= 1.5) return "Low";
  if (score > 0) return "Angry";
  return "Not enough data";
}

function isEmailLike(value) {
  const text = String(value || "").trim();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text);
}

function normalizeUsernameCandidate(nameValue, relatedEmail = "") {
  const text = String(nameValue || "").trim();
  if (!text) return "";
  if (isEmailLike(text)) return "";

  const emailLocal = String(relatedEmail || "").trim().toLowerCase().split("@")[0] || "";
  if (emailLocal && text.toLowerCase() === emailLocal) return "";
  return text;
}

function normalizeDisplayNameValue(displayNameValue) {
  const text = String(displayNameValue || "").trim().replace(/\s+/g, " ");
  if (!text) return "";
  const sliced = text.slice(0, 20);
  const allowedPattern = /^[A-Za-z0-9 _-]+$/;
  if (!allowedPattern.test(sliced)) return "";
  if (/[_-]{3,}/.test(sliced)) return "";
  return sliced;
}

function getEmailLocalIdentity(emailValue) {
  const safeEmail = String(emailValue || "").trim().toLowerCase();
  if (!safeEmail.includes("@")) return "";
  return normalizeUsernameForLookup(safeEmail.split("@")[0] || "");
}

function getNormalizedUsernameIdentity(usernameValue, emailValue = "") {
  const fromUsername = normalizeUsernameForLookup(usernameValue);
  if (fromUsername) return fromUsername;
  return getEmailLocalIdentity(emailValue);
}

function formatUsernameHandle(usernameValue, emailValue = "") {
  const normalized = getNormalizedUsernameIdentity(usernameValue, emailValue);
  return normalized ? `@${normalized}` : "@friend";
}

function getSafeUsernameForAuthenticatedUser(user, usernameCandidate = "", emailCandidate = "") {
  const safeEmail = String(emailCandidate || user?.email || "").trim().toLowerCase();
  const normalizedCandidate = normalizeUsernameForLookup(usernameCandidate);
  const providerIds = Array.isArray(user?.providerData)
    ? user.providerData.map((entry) => String(entry?.providerId || "").trim().toLowerCase())
    : [];
  const isGoogleAccount = providerIds.includes("google.com");
  const emailLocalIdentity = getEmailLocalIdentity(safeEmail);

  if (normalizedCandidate && !(isGoogleAccount && emailLocalIdentity && normalizedCandidate === emailLocalIdentity)) {
    return normalizedCandidate;
  }

  if (isGoogleAccount) {
    return buildUsernameSeedFromDisplayName(user?.displayName) || "user";
  }

  return emailLocalIdentity || "user";
}

function normalizeUsernameForLookup(usernameValue) {
  const raw = String(usernameValue || "").trim();
  if (!raw) return "";
  const withoutAt = raw.startsWith("@") ? raw.slice(1) : raw;
  // Dots are deprecated in usernames; normalize legacy dotted usernames to dotless.
  return withoutAt
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/\./g, "")
    .replace(/[^a-z0-9_-]/g, "")
    .trim();
}

function getCaseSensitiveUsernameInputValue(usernameValue) {
  const raw = String(usernameValue || "").trim();
  if (!raw) return "";
  const withoutAt = raw.startsWith("@") ? raw.slice(1) : raw;
  return withoutAt.trim();
}

function buildUsernameSeedFromDisplayName(displayNameValue) {
  const raw = String(displayNameValue || "").trim().toLowerCase();
  if (!raw) return "";
  const withoutSpaces = raw.replace(/\s+/g, "");
  const allowedOnly = withoutSpaces.replace(/[^a-z0-9_-]/g, "");
  return normalizeUsernameForLookup(allowedOnly).slice(0, 20);
}

function buildUsernameCandidate(baseUsername, suffix = "") {
  const base = normalizeUsernameForLookup(baseUsername) || "user";
  const safeSuffix = normalizeUsernameForLookup(suffix);
  const maxBaseLength = Math.max(1, 20 - safeSuffix.length);
  const clippedBase = base.slice(0, maxBaseLength);
  return normalizeUsernameForLookup(`${clippedBase}${safeSuffix}`).slice(0, 20);
}

function buildUsernameClaimCandidateList(preferredUsername) {
  const base = normalizeUsernameForLookup(preferredUsername) || "user";
  const candidates = [];
  const seen = new Set();
  const pushCandidate = (value) => {
    const normalized = normalizeUsernameForLookup(value);
    if (!normalized || !isValidUsernameKey(normalized) || seen.has(normalized)) return;
    seen.add(normalized);
    candidates.push(normalized);
  };

  pushCandidate(base);
  for (let index = 1; index <= 80; index += 1) {
    pushCandidate(buildUsernameCandidate(base, String(index)));
    pushCandidate(buildUsernameCandidate(base, `_${index}`));
    pushCandidate(buildUsernameCandidate(base, `-${index}`));
  }
  return candidates;
}

function buildStableUidUsernameFingerprint(userId) {
  const cleaned = String(userId || "").toLowerCase().replace(/[^a-z0-9_-]/g, "");
  if (!cleaned) return "";
  if (cleaned.length <= 12) return cleaned;
  return `${cleaned.slice(0, 6)}${cleaned.slice(-6)}`;
}

async function claimUsernameWithFallback(options = {}) {
  const safeUserId = String(options.userId || "").trim();
  const safeEmail = String(options.email || "").trim().toLowerCase();
  const safeDisplayName = normalizeDisplayNameValue(options.displayName || "") || "User";
  const preferredUsernameExact = getCaseSensitiveUsernameInputValue(options.preferredUsername || "");
  const preferredUsername = normalizeUsernameForLookup(preferredUsernameExact);
  const allowSuffixFallback = !!options.allowSuffixFallback;
  if (!safeUserId) throw new Error("INVALID_USERNAME");

  const baseUsername = preferredUsername || "user";
  const fallbackCandidates = allowSuffixFallback
    ? buildUsernameClaimCandidateList(baseUsername)
    : [];
  const candidates = [
    preferredUsernameExact || baseUsername,
    ...fallbackCandidates.filter((candidate) => candidate !== baseUsername)
  ];
  if (!allowSuffixFallback) candidates.splice(1);

  if (allowSuffixFallback) {
    const seen = new Set(candidates);
    const pushCandidate = (value) => {
      const normalized = normalizeUsernameForLookup(value);
      if (!normalized || seen.has(normalized)) return;
      seen.add(normalized);
      candidates.push(normalized);
    };

    const uidFingerprint = buildStableUidUsernameFingerprint(safeUserId);
    if (uidFingerprint) {
      pushCandidate(buildUsernameCandidate(baseUsername, `_${uidFingerprint}`));
      pushCandidate(buildUsernameCandidate(baseUsername, `-${uidFingerprint}`));
      pushCandidate(buildUsernameCandidate(baseUsername, uidFingerprint));
      pushCandidate(buildUsernameCandidate("user", uidFingerprint));
    }

    // Extra entropy tail to avoid collisions even in very high-occupancy namespaces.
    for (let index = 0; index < 200; index += 1) {
      const entropy = (Date.now() + index).toString(36).slice(-4);
      pushCandidate(buildUsernameCandidate(baseUsername, `_${entropy}`));
      pushCandidate(buildUsernameCandidate(baseUsername, `${entropy}`));
    }
  }

  let lastTakenError = null;
  for (const candidate of candidates) {
    try {
      const claimed = await claimUsernameDirectoryEntry(safeUserId, candidate, safeEmail, safeDisplayName);
      return claimed;
    } catch (err) {
      const errCode = String(err?.message || "");
      if (errCode === "USERNAME_TAKEN") {
        lastTakenError = err;
        continue;
      }
      throw err;
    }
  }

  throw (lastTakenError || new Error("USERNAME_TAKEN"));
}

async function resolveUserDirectoryByUsername(usernameValue, options = {}) {
  const rawInput = String(usernameValue || "").trim();
  const inputValidation = validateSignupUsername(rawInput);
  if (!inputValidation.ok) return null;
  const rawWithoutAt = rawInput.startsWith("@") ? rawInput.slice(1).trim() : rawInput;
  const usernameKey = normalizeUsernameForDirectoryKey(rawInput);
  const forceRefresh = !!options?.forceRefresh;
  const preferServer = !!options?.preferServer;
  if (!usernameKey) return null;

  const cached = forceRefresh ? null : usernameDirectoryCache.get(usernameKey);
  if (cached && String(cached.uid || "").trim()) {
    return cached;
  }

  const buildResolved = (dataLike, fallbackUsername = usernameKey) => {
    const data = dataLike || {};
    const email = String(data.email || "").trim().toLowerCase();
    const uid = String(data.uid || "").trim();
    if (!uid) return null;
    const rawUsername = getCaseSensitiveUsernameInputValue(data.username || data.name || fallbackUsername);
    const storedUsername = validateSignupUsername(rawUsername);
    const normalizedUsername = storedUsername.ok
      ? storedUsername.normalized
      : (validateSignupUsername(fallbackUsername).normalized || fallbackUsername);
    const displayName = normalizeDisplayNameValue(data.displayName)
      || normalizeDisplayNameValue(data.name)
      || normalizedUsername;
    return {
      uid,
      email,
      name: normalizedUsername,
      username: normalizedUsername,
      usernameExact: storedUsername.ok ? rawUsername : normalizedUsername,
      displayName
    };
  };

  let resolved = null;
  let permissionDeniedSeen = false;
  try {
    const usernameRef = doc(db, "usernameDirectory", usernameKey);
    const usernameSnap = preferServer
      ? await getDocWithFreshFallback(usernameRef)
      : await getDoc(usernameRef);
    if (usernameSnap.exists()) {
      const usernameData = usernameSnap.data() || {};
      resolved = buildResolved(usernameData, usernameKey);

      if (!resolved) {
        const fallbackEmail = String(usernameData.email || "").trim().toLowerCase();
        if (fallbackEmail) {
          try {
            const directoryRef = doc(db, "userDirectory", fallbackEmail);
            const directorySnap = preferServer
              ? await getDocWithFreshFallback(directoryRef)
              : await getDoc(directoryRef);
            if (directorySnap.exists()) {
              const directoryData = directorySnap.data() || {};
              const fallbackUid = String(directoryData.uid || "").trim();
              if (fallbackUid) {
                resolved = {
                  uid: fallbackUid,
                  email: fallbackEmail,
                  name: usernameKey,
                  username: usernameKey,
                  usernameExact: getCaseSensitiveUsernameInputValue(usernameData.username || usernameData.name || usernameKey) || usernameKey,
                  displayName: normalizeDisplayNameValue(usernameData.displayName)
                    || normalizeDisplayNameValue(usernameData.name)
                    || usernameKey
                };
              }
            }
          } catch (err) {
            if (isFirestorePermissionDeniedError(err) && auth.currentUser?.uid) permissionDeniedSeen = true;
          }
        }
      }
    }

    if (!resolved) {
      try {
        const usernameFieldQuery = query(
          collection(db, "usernameDirectory"),
          where("username", "==", usernameKey)
        );
        const usernameFieldSnap = preferServer
          ? await getDocsWithFreshFallback(usernameFieldQuery)
          : await getDocs(usernameFieldQuery);
        for (const docSnap of usernameFieldSnap.docs) {
          const candidate = buildResolved(docSnap.data() || {}, usernameKey);
          if (candidate) {
            resolved = candidate;
            break;
          }
        }
      } catch (err) {
        if (isFirestorePermissionDeniedError(err) && auth.currentUser?.uid) permissionDeniedSeen = true;
      }
    }

    if (!resolved) {
      try {
        const userDirectoryNameQuery = query(
          collection(db, "userDirectory"),
          where("name", "==", usernameKey)
        );
        const userDirectoryNameSnap = preferServer
          ? await getDocsWithFreshFallback(userDirectoryNameQuery)
          : await getDocs(userDirectoryNameQuery);
        for (const docSnap of userDirectoryNameSnap.docs) {
          const data = docSnap.data() || {};
          const uid = String(data.uid || "").trim();
          const email = String(data.email || docSnap.id || "").trim().toLowerCase();
          if (!uid) continue;
          resolved = {
            uid,
            email,
            name: usernameKey,
            username: usernameKey,
            usernameExact: getCaseSensitiveUsernameInputValue(data.username || data.name || rawWithoutAt || usernameKey) || usernameKey,
            displayName: normalizeDisplayNameValue(data.displayName)
              || normalizeDisplayNameValue(data.name)
              || usernameKey
          };
          break;
        }
      } catch (err) {
        if (isFirestorePermissionDeniedError(err) && auth.currentUser?.uid) permissionDeniedSeen = true;
      }
    }

    // Legacy case-preserving fallback for older rows.
    if (!resolved && rawWithoutAt && rawWithoutAt !== usernameKey) {
      try {
        const userDirectoryRawNameQuery = query(
          collection(db, "userDirectory"),
          where("name", "==", rawWithoutAt)
        );
        const userDirectoryRawNameSnap = preferServer
          ? await getDocsWithFreshFallback(userDirectoryRawNameQuery)
          : await getDocs(userDirectoryRawNameQuery);
        for (const docSnap of userDirectoryRawNameSnap.docs) {
          const data = docSnap.data() || {};
          const uid = String(data.uid || "").trim();
          const email = String(data.email || docSnap.id || "").trim().toLowerCase();
          if (!uid) continue;
          resolved = {
            uid,
            email,
            name: usernameKey,
            username: usernameKey,
            usernameExact: getCaseSensitiveUsernameInputValue(data.username || data.name || rawWithoutAt || usernameKey) || usernameKey,
            displayName: normalizeDisplayNameValue(data.displayName)
              || normalizeDisplayNameValue(data.name)
              || rawWithoutAt
          };
          break;
        }
      } catch (err) {
        if (isFirestorePermissionDeniedError(err) && auth.currentUser?.uid) permissionDeniedSeen = true;
      }
    }

    // Last resort for old mixed-case userDirectory rows.
    if (!resolved && forceRefresh) {
      try {
        const allDirectorySnap = preferServer
          ? await getDocsWithFreshFallback(collection(db, "userDirectory"))
          : await fsGetDocs(collection(db, "userDirectory"), 'userDirectory');
        for (const docSnap of allDirectorySnap.docs) {
          const data = docSnap.data() || {};
          const uid = String(data.uid || "").trim();
          const email = String(data.email || docSnap.id || "").trim().toLowerCase();
          if (!uid) continue;

          const storedUsername = getCaseSensitiveUsernameInputValue(data.username || data.name || "");
          if (
            normalizeUsernameForDirectoryKey(storedUsername) !== usernameKey
            && normalizeUsernameForDirectoryKey(email.split("@")[0] || "") !== usernameKey
          ) continue;

          resolved = {
            uid,
            email,
            name: usernameKey,
            username: usernameKey,
            usernameExact: getCaseSensitiveUsernameInputValue(data.username || data.name || rawWithoutAt || usernameKey) || usernameKey,
            displayName: normalizeDisplayNameValue(data.displayName)
              || normalizeDisplayNameValue(data.name)
              || usernameKey
          };
          break;
        }
      } catch (err) {
        if (isFirestorePermissionDeniedError(err) && auth.currentUser?.uid) permissionDeniedSeen = true;
      }
    }

    if (!resolved && forceRefresh) {
      try {
        const allUsernameSnap = preferServer
          ? await getDocsWithFreshFallback(collection(db, "usernameDirectory"))
          : await getDocs(collection(db, "usernameDirectory"));
        for (const docSnap of allUsernameSnap.docs) {
          const data = docSnap.data() || {};
          const candidateKeys = [data.username, data.name, docSnap.id]
            .map((candidate) => normalizeUsernameForDirectoryKey(candidate || ""));
          if (!candidateKeys.includes(usernameKey)) continue;
          const candidate = buildResolved(data, usernameKey);
          if (candidate) {
            resolved = candidate;
            break;
          }
        }
      } catch (err) {
        if (isFirestorePermissionDeniedError(err) && auth.currentUser?.uid) permissionDeniedSeen = true;
      }
    }
  } catch (err) {
    if (isFirestorePermissionDeniedError(err)) {
      throw err;
    }
    resolved = null;
  }

  if (!resolved && permissionDeniedSeen) {
    const permissionErr = new Error("Missing or insufficient permissions.");
    permissionErr.code = "permission-denied";
    throw permissionErr;
  }

  if (resolved && String(resolved.uid || "").trim()) {
    if (!String(resolved.usernameExact || "").trim()) {
      resolved.usernameExact = getCaseSensitiveUsernameInputValue(resolved.username || resolved.name || "")
        || String(resolved.username || resolved.name || "");
    }
    // Self-heal for current session: alias normalized key to resolved legacy profile.
    usernameDirectoryCache.set(usernameKey, resolved);
  } else {
    usernameDirectoryCache.delete(usernameKey);
  }
  return resolved;
}

async function claimUsernameDirectoryEntry(userId, usernameValue, emailValue, displayNameValue) {
  const safeUserId = String(userId || "").trim();
  const usernameValidation = validateSignupUsername(usernameValue);
  const usernameKey = normalizeUsernameForDirectoryKey(usernameValue);
  const safeEmail = String(emailValue || "").trim().toLowerCase();
  const safeUsername = getCaseSensitiveUsernameInputValue(usernameValue) || usernameKey;
  const safeDisplayName = normalizeDisplayNameValue(displayNameValue) || safeUsername;
  if (!safeUserId || !usernameKey || !usernameValidation.ok || !isValidUsernameKey(usernameKey)) {
    throw new Error("INVALID_USERNAME");
  }

  const usernameRef = doc(db, "usernameDirectory", usernameKey);
  await runTransaction(db, async (transaction) => {
    const usernameSnap = await transaction.get(usernameRef);
    const existingData = usernameSnap.exists() ? (usernameSnap.data() || {}) : null;
    const existingUid = String(existingData?.uid || "").trim();
    if (existingUid && existingUid !== safeUserId) {
      throw new Error("USERNAME_TAKEN");
    }

    transaction.set(usernameRef, {
      uid: safeUserId,
      email: safeEmail,
      name: safeUsername,
      username: safeUsername,
      displayName: safeDisplayName,
      createdAt: existingData?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp()
    }, { merge: true });
  });

  usernameDirectoryCache.set(usernameKey, {
    uid: safeUserId,
    email: safeEmail,
    name: safeUsername,
    username: safeUsername,
    usernameExact: safeUsername,
    displayName: safeDisplayName
  });

  try {
    const ownedUsernameSnap = await getDocs(query(
      collection(db, "usernameDirectory"),
      where("uid", "==", safeUserId)
    ));
    const sameEmailSnap = safeEmail
      ? await getDocs(query(
        collection(db, "usernameDirectory"),
        where("email", "==", safeEmail)
      ))
      : { docs: [] };

    const staleByUid = ownedUsernameSnap.docs.filter((docSnap) => String(docSnap.id || "") !== usernameKey);
    const staleByEmail = (sameEmailSnap.docs || []).filter((docSnap) => String(docSnap.id || "") !== usernameKey);
    const staleMap = new Map();
    [...staleByUid, ...staleByEmail].forEach((docSnap) => {
      const key = String(docSnap.id || "").trim();
      if (key && !staleMap.has(key)) staleMap.set(key, docSnap);
    });
    const staleEntries = [...staleMap.values()];
    if (staleEntries.length) {
      await Promise.all(staleEntries.map((docSnap) => {
        const staleKey = String(docSnap.id || "").trim();
        if (staleKey) usernameDirectoryCache.delete(staleKey);
        return deleteDoc(docSnap.ref);
      }));
    }
  } catch (_) {
    // Best-effort cleanup. If Firestore rules block deletes, the active username claim still remains valid.
  }

  return usernameKey;
}

function getFriendDisplayName(profileLike, fallbackName = "") {
  const safeEmail = String(profileLike?.email || "").trim().toLowerCase();
  const normalizedDisplayName = normalizeDisplayNameValue(profileLike?.displayName);
  const isGenericDisplayName = /^(friend|unknown|your friend|user)$/i.test(String(normalizedDisplayName || "").trim());
  const normalizedProfileName = normalizeUsernameCandidate(profileLike?.name, safeEmail);
  const isGenericProfileName = /^(friend|unknown|your friend|user)$/i.test(String(normalizedProfileName || "").trim());
  const normalizedFallback = normalizeUsernameCandidate(fallbackName, safeEmail);
  const isGenericFallback = /^(friend|unknown|your friend|user)$/i.test(String(normalizedFallback || "").trim());
  const preferred = (isGenericDisplayName ? "" : normalizedDisplayName)
    || (isGenericProfileName ? "" : normalizedProfileName)
    || (isGenericFallback ? "" : normalizedFallback);
  if (preferred) return preferred;

  const emailLocal = safeEmail.split("@")[0] || "";
  if (emailLocal) return `@${emailLocal}`;

  const uid = String(profileLike?.uid || "").trim();
  if (uid) return `Friend ${uid.slice(0, 6)}`;
  return "Friend";
}

async function resolveUsernameFromDirectoryEmail(emailValue) {
  const identity = await resolveDirectoryIdentityByEmail(emailValue);
  return String(identity?.username || "");
}

async function resolveDirectoryIdentityByEmail(emailValue) {
  const safeEmail = String(emailValue || "").trim().toLowerCase();
  if (!safeEmail) {
    return { username: "", displayName: "" };
  }
  if (userDirectoryIdentityCache.has(safeEmail)) {
    return userDirectoryIdentityCache.get(safeEmail) || { username: "", displayName: "" };
  }

  let identity = { username: "", displayName: "" };
  try {
    const directoryRes = await fsGetDoc(doc(db, "userDirectory", safeEmail), 'userDirectory');
    if (directoryRes.exists) {
      const data = directoryRes.data || {};
      const resolvedUsername = getNormalizedUsernameIdentity(data.username || data.name, safeEmail);
      const resolvedDisplayName = normalizeDisplayNameValue(data.displayName)
        || normalizeDisplayNameValue(data.name)
        || resolvedUsername;
      identity = {
        username: resolvedUsername,
        displayName: resolvedDisplayName
      };
    }
  } catch (_) {
    identity = { username: "", displayName: "" };
  }

  userDirectoryNameCache.set(safeEmail, identity.username || "");
  userDirectoryIdentityCache.set(safeEmail, identity);
  return identity;
}

function calculateWellnessScoreValue() {
  const todayKey = getTodayKey();
  const waterToday = getTodayWater();
  const effectiveWaterGoal = waterGoal > 0 ? waterGoal : 8;
  const waterRatio = Math.min(1, waterToday / effectiveWaterGoal);
  const waterPoints = Math.round(waterRatio * 30);

  const sleepToday = getTodaySleep();
  const sleepRatio = Math.min(1, sleepToday / 8);
  const sleepPoints = Math.round(sleepRatio * 25);

  const moodToday = getTodayMood();
  const moodFactor = Number(getMoodStateMeta(moodToday).wellnessFactor) || 0;
  const moodPoints = Math.round(moodFactor * 20);

  const taskScoreCounts = getWellnessTaskScoreCounts();
  const totalTasks = taskScoreCounts.totalTasks;
  const doneTasks = taskScoreCounts.doneTasks;
  const taskRatio = totalTasks ? doneTasks / totalTasks : 0;
  const taskPoints = Math.round(taskRatio * 15);

  const hasGratitudeToday = gratitudeEntries.some((entry) => dateToKey(entry.time) === todayKey);
  const gratitudePoints = hasGratitudeToday ? 10 : 0;
  const challengePoints = dailyChallengeCompleted ? 10 : 0;

  return Math.max(0, Math.min(100, waterPoints + sleepPoints + moodPoints + taskPoints + gratitudePoints + challengePoints));
}

function calculateWellnessScoreFromMetrics(metrics = {}) {
  const waterToday = Math.max(0, Number(metrics?.waterToday) || 0);
  const sleepToday = Math.max(0, Number(metrics?.sleepToday) || 0);
  const moodToday = String(metrics?.moodToday || "");
  const tasksToday = Math.max(0, Number(metrics?.tasksToday) || 0);
  const gratitudeToday = Math.max(0, Number(metrics?.gratitudeToday) || 0);
  const dailyChallengeCompletedToday = Math.max(0, Number(metrics?.dailyChallengeCompletedToday) || 0);

  const hasSignal = waterToday > 0
    || sleepToday > 0
    || !!moodToday
    || tasksToday > 0
    || gratitudeToday > 0
    || dailyChallengeCompletedToday > 0;
  if (!hasSignal) return null;

  const waterPoints = Math.round(Math.min(1, waterToday / 8) * 30);
  const sleepPoints = Math.round(Math.min(1, sleepToday / 8) * 25);

  const moodFactor = Number(getMoodStateMeta(moodToday).wellnessFactor) || 0;
  const moodPoints = Math.round(moodFactor * 20);

  const taskPoints = tasksToday > 0 ? 15 : 0;

  const gratitudePoints = gratitudeToday > 0 ? 10 : 0;
  const challengePoints = dailyChallengeCompletedToday > 0 ? 10 : 0;

  return Math.max(0, Math.min(100, waterPoints + sleepPoints + moodPoints + taskPoints + gratitudePoints + challengePoints));
}

function buildUserSocialProfileSnapshot(user = auth.currentUser) {
  const activeUser = user || auth.currentUser;
  const email = String(activeUser?.email || "").trim().toLowerCase();
  const username = getSafeUsernameForAuthenticatedUser(activeUser, accountName?.innerText || "", email);
  const providerIds = Array.isArray(activeUser?.providerData)
    ? activeUser.providerData.map((entry) => String(entry?.providerId || "").trim().toLowerCase())
    : [];
  const hasPasswordAccount = providerIds.includes("password");
  const cachedIdentity = accountIdentityCache.get(String(activeUser?.uid || "").trim());
  const displayName = (hasPasswordAccount
    ? normalizeDisplayNameValue(cachedIdentity?.displayName)
      || normalizeDisplayNameValue(accountDisplayName?.innerText || "")
    : normalizeDisplayNameValue(activeUser?.displayName))
    || normalizeDisplayNameValue(accountDisplayName?.innerText || "")
    || username;
  const uid = String(activeUser?.uid || "").trim();

  const maps = buildPatternMetricMaps(1);
  const todayKey = getTodayKey();
  const tasksToday = Number(maps.tasksDoneByDay.get(todayKey)) || 0;
  const sleepToday = Number(getTodaySleep()) || Number(maps.sleepByDay.get(todayKey)) || 0;
  const waterToday = getTodayWater();
  const gratitudeToday = getTodayGratitudeCount();
  const dailyChallengeCompletedToday = dailyChallengeCompleted ? 1 : 0;
  const moodToday = getTodayMood();
  const wellnessScoreToday = calculateWellnessScoreValue();

  return {
    uid,
    email,
    name: displayName,
    username,
    displayName,
    metrics: {
      tasksToday,
      waterToday,
      sleepToday,
      moodToday,
      gratitudeToday,
      dailyChallengeCompletedToday,
      wellnessScoreToday
    },
    generatedAtMs: Date.now()
  };
}

function buildFriendMotivationLine(friendProfile, myProfile) {
  const friendName = getFriendDisplayName(friendProfile, "Your friend");
  const friendMetrics = friendProfile?.metrics || {};
  const myMetrics = myProfile?.metrics || {};

  const friendMood = moodToScore(String(friendMetrics.moodToday || ""));
  const myMood = moodToScore(String(myMetrics.moodToday || ""));
  const friendSleep = Number(friendMetrics.sleepToday) || 0;
  const mySleep = Number(myMetrics.sleepToday) || 0;
  const friendWater = Number(friendMetrics.waterToday) || 0;
  const myWater = Number(myMetrics.waterToday) || 0;
  const friendTasksToday = Number(friendMetrics.tasksToday) || 0;
  const myTasksToday = Number(myMetrics.tasksToday) || 0;

  if (friendMood > 0 || myMood > 0) {
    return `Today — Mood: You ${myMood > 0 ? getMoodLabelFromScore(myMood) : "not logged"}; ${friendName} ${friendMood > 0 ? getMoodLabelFromScore(friendMood) : "not logged"}.`;
  }
  if (friendSleep > 0 || mySleep > 0) {
    return `Today — Sleep: You ${mySleep > 0 ? `${mySleep.toFixed(1)}h` : "not logged"}; ${friendName} ${friendSleep > 0 ? `${friendSleep.toFixed(1)}h` : "not logged"}.`;
  }
  if (friendWater > 0 || myWater > 0) {
    return `Today — Water: You ${myWater > 0 ? `${myWater} cups` : "not logged"}; ${friendName} ${friendWater > 0 ? `${friendWater} cups` : "not logged"}.`;
  }
  if (friendTasksToday > 0 || myTasksToday > 0) {
    return `Today — Tasks: You ${myTasksToday > 0 ? myTasksToday : "not logged"}; ${friendName} ${friendTasksToday > 0 ? friendTasksToday : "not logged"}.`;
  }
  return `No check-ins with ${friendName} yet today.`;
}

function pickBestFriendMetric(profileRows, metricKey, todayMetricKey = "") {
  if (!Array.isArray(profileRows) || !profileRows.length) return null;
  const hasTodaySignal = !!todayMetricKey && profileRows.some((profile) => (Number(profile?.metrics?.[todayMetricKey]) || 0) > 0);
  const selectedMetricKey = hasTodaySignal ? todayMetricKey : metricKey;
  let best = null;
  profileRows.forEach((profile) => {
    const value = Number(profile?.metrics?.[selectedMetricKey]) || 0;
    if (!best || value > best.value) {
      best = {
        profile,
        value,
        selectedMetricKey
      };
    }
  });
  return best;
}

function formatFriendDelta(delta, digits = 1) {
  return Math.abs(Number(delta) || 0).toFixed(digits);
}

function getComparisonFriendProfiles(profileRows, maxCount = MAX_FRIENDS) {
  if (!Array.isArray(profileRows) || !profileRows.length) return [];
  const unique = [];
  const seen = new Set();
  profileRows.forEach((profile, index) => {
    const uid = String(profile?.uid || "").trim();
    const email = String(profile?.email || "").trim().toLowerCase();
    const key = uid || email || `row_${index}`;
    if (!key || seen.has(key)) return;
    seen.add(key);
    unique.push(profile);
  });
  return unique.slice(0, Math.max(1, Number(maxCount) || 5));
}

function buildNumericFriendComparisonText({
  friends,
  myValue,
  unit,
  digits = 1,
  noDataMessage = "no comparison data yet"
}) {
  const compareFriends = Array.isArray(friends) ? friends : [];
  const allValues = [Number(myValue) || 0, ...compareFriends.map((entry) => Number(entry.value) || 0)];
  const hasAnyData = allValues.some((value) => value > 0);
  if (!hasAnyData) {
    return `${noDataMessage}.`;
  }

  const formatCount = (value, labels) => {
    const safe = Number(value) || 0;
    if (safe <= 0) return "Not logged";
    const formattedValue = digits <= 0 ? `${Math.round(safe)}` : safe.toFixed(digits);
    const label = safe === 1 ? labels.one : labels.other;
    return `${formattedValue} ${label}`;
  };

  const summaries = [
    `You: ${formatCount(myValue, unit)}`,
    ...compareFriends.map((entry) => `${entry.name}: ${formatCount(entry.value, unit)}`)
  ];
  return `Today — ${summaries.join(" · ")}.`;
}

function renderFriendMetricCardInsights() {
  if (!taskFriendInsight && !waterFriendInsight && !sleepFriendInsight && !moodFriendInsight && !gratitudeFriendInsight && !dailyChallengeFriendInsight && !wellnessFriendInsight) return;
  const user = auth.currentUser;
  if (!user) {
    if (taskFriendInsight) taskFriendInsight.innerText = "";
    if (waterFriendInsight) waterFriendInsight.innerText = "";
    if (sleepFriendInsight) sleepFriendInsight.innerText = "";
    if (moodFriendInsight) moodFriendInsight.innerText = "";
    if (gratitudeFriendInsight) gratitudeFriendInsight.innerText = "";
    if (dailyChallengeFriendInsight) dailyChallengeFriendInsight.innerText = "";
    if (wellnessFriendInsight) wellnessFriendInsight.innerText = "";
    return;
  }

  if (!Array.isArray(friendInsightProfiles) || !friendInsightProfiles.length) {
    if (taskFriendInsight) taskFriendInsight.innerText = "Add a friend to compare today's task check-ins.";
    if (waterFriendInsight) waterFriendInsight.innerText = "Add a friend to compare today's water check-ins.";
    if (sleepFriendInsight) sleepFriendInsight.innerText = "Add a friend to compare today's sleep check-ins.";
    if (moodFriendInsight) moodFriendInsight.innerText = "Add a friend to compare today's mood check-ins.";
    if (gratitudeFriendInsight) gratitudeFriendInsight.innerText = "Add a friend to compare today's gratitude notes.";
    if (dailyChallengeFriendInsight) dailyChallengeFriendInsight.innerText = "Add a friend to compare today's challenge check-ins.";
    if (wellnessFriendInsight) wellnessFriendInsight.innerText = "Add a friend to compare today's wellness scores.";
    return;
  }

  const myProfile = buildUserSocialProfileSnapshot(user);
  const myMetrics = myProfile?.metrics || {};

  const compareProfiles = getComparisonFriendProfiles(friendInsightProfiles, MAX_FRIENDS);
  if (!compareProfiles.length) {
    if (taskFriendInsight) taskFriendInsight.innerText = "Add a friend to compare today's task check-ins.";
    if (waterFriendInsight) waterFriendInsight.innerText = "Add a friend to compare today's water check-ins.";
    if (sleepFriendInsight) sleepFriendInsight.innerText = "Add a friend to compare today's sleep check-ins.";
    if (moodFriendInsight) moodFriendInsight.innerText = "Add a friend to compare today's mood check-ins.";
    if (gratitudeFriendInsight) gratitudeFriendInsight.innerText = "Add a friend to compare today's gratitude notes.";
    if (dailyChallengeFriendInsight) dailyChallengeFriendInsight.innerText = "Add a friend to compare today's challenge check-ins.";
    if (wellnessFriendInsight) wellnessFriendInsight.innerText = "Add a friend to compare today's wellness scores.";
    return;
  }

  const friendNames = compareProfiles.map((profile) => getFriendDisplayName(profile, "Friend"));
  if (taskFriendInsight) {
    const myToday = Number(myMetrics.tasksToday) || 0;
    const taskFriends = compareProfiles.map((profile, index) => ({
      name: friendNames[index],
      value: Number(profile?.metrics?.tasksToday) || 0
    }));
    taskFriendInsight.innerText = buildNumericFriendComparisonText({
      friends: taskFriends,
      myValue: myToday,
      unit: { one: "task", other: "tasks" },
      digits: 0,
      noDataMessage: "No task check-ins yet today"
    });
  }

  if (waterFriendInsight) {
    const myToday = Number(myMetrics.waterToday) || 0;
    const waterFriends = compareProfiles.map((profile, index) => ({
      name: friendNames[index],
      value: Number(profile?.metrics?.waterToday) || 0
    }));
    waterFriendInsight.innerText = buildNumericFriendComparisonText({
      friends: waterFriends,
      myValue: myToday,
      unit: { one: "cup of water", other: "cups of water" },
      digits: 0,
      noDataMessage: "No water check-ins yet today"
    });
  }

  if (sleepFriendInsight) {
    const myToday = Number(myMetrics.sleepToday) || 0;
    const sleepUnit = { one: "hour of sleep", other: "hours of sleep" };
    const sleepFriends = compareProfiles.map((profile, index) => ({
      name: friendNames[index],
      value: Number(profile?.metrics?.sleepToday) || 0
    }));
    const myValue = myToday;
    sleepFriendInsight.innerText = buildNumericFriendComparisonText({
      friends: sleepFriends,
      myValue,
      unit: sleepUnit,
      digits: 1,
      noDataMessage: "No sleep check-ins yet today"
    });
  }

  if (moodFriendInsight) {
    const scoreFromMetrics = (metrics) => moodToScore(String(metrics?.moodToday || ""));

    const moodRows = compareProfiles.map((profile, index) => ({
      name: friendNames[index],
      value: scoreFromMetrics(profile?.metrics || {})
    }));

    const myValue = scoreFromMetrics(myMetrics);

    const availableMoodRows = moodRows.filter((entry) => (Number(entry.value) || 0) > 0);
    if (!availableMoodRows.length && !(Number(myValue) > 0)) {
      moodFriendInsight.innerText = "No mood check-ins yet today. Every mood is welcome.";
    } else {
      const myMoodLabel = Number(myValue) > 0 ? getMoodLabelFromScore(myValue) : "Not logged";
      const yourMoodLine = `You: ${myMoodLabel}`;

      const friendSummary = availableMoodRows.length
        ? moodRows.map((entry) => `${entry.name}: ${Number(entry.value) > 0 ? getMoodLabelFromScore(entry.value) : "not logged"}`).join(" · ")
        : "No mood check-ins from friends yet today";

      moodFriendInsight.innerText = `Today — ${yourMoodLine} · ${friendSummary}.`;
    }
  }

  if (gratitudeFriendInsight) {
    const gratitudeRows = compareProfiles.map((profile, index) => ({
      name: friendNames[index],
      count: Math.max(0, Number(profile?.metrics?.gratitudeToday) || 0)
    }));
    const myCount = Math.max(0, Number(myMetrics.gratitudeToday) || 0);
    const allCounts = [myCount, ...gratitudeRows.map((entry) => entry.count)];
    const hasAnyData = allCounts.some((value) => value > 0);

    if (!hasAnyData) {
      gratitudeFriendInsight.innerText = "No gratitude notes today. Add one only if you want to.";
    } else {
      const friendSummary = gratitudeRows
        .map((entry) => `${entry.name}: ${entry.count > 0 ? `${entry.count} note${entry.count === 1 ? "" : "s"}` : "Not logged"}`)
        .join(" · ");

      gratitudeFriendInsight.innerText = `Today — You: ${myCount} note${myCount === 1 ? "" : "s"} · ${friendSummary}.`;
    }
  }

  if (dailyChallengeFriendInsight) {
    const myCompleted = (Number(myMetrics.dailyChallengeCompletedToday) || 0) > 0;
    const challengeRows = compareProfiles.map((profile, index) => ({
      name: friendNames[index],
      completed: (Number(profile?.metrics?.dailyChallengeCompletedToday) || 0) > 0
    }));
    const friendStatuses = challengeRows
      .map((entry) => `${entry.name}: ${entry.completed ? "completed" : "not completed"}`)
      .join(" · ");
    dailyChallengeFriendInsight.innerText = `Today's challenge — You: ${myCompleted ? "completed" : "not completed"} · ${friendStatuses}.`;
  }

  if (wellnessFriendInsight) {
    const wellnessFriendsWithSync = compareProfiles.map((profile, index) => {
      const metrics = profile?.metrics || {};
      const hasLiveWellness = Object.prototype.hasOwnProperty.call(metrics, "wellnessScoreToday");
      const directValue = Number(metrics?.wellnessScoreToday);
      const derivedValue = calculateWellnessScoreFromMetrics(metrics);
      const effectiveValue = (derivedValue !== null && hasLiveWellness && Number.isFinite(directValue))
        ? directValue
        : derivedValue;
      return {
        name: friendNames[index],
        value: Number.isFinite(effectiveValue)
          ? Math.max(0, Math.min(100, Math.round(effectiveValue)))
          : null
      };
    });

    const myHasLiveWellness = Object.prototype.hasOwnProperty.call(myMetrics, "wellnessScoreToday");
    const myRawWellness = Number(myMetrics.wellnessScoreToday);
    const myDerivedWellness = calculateWellnessScoreFromMetrics(myMetrics);
    const myValue = (myDerivedWellness !== null && myHasLiveWellness && Number.isFinite(myRawWellness))
      ? Math.max(0, Math.min(100, Math.round(myRawWellness)))
      : myDerivedWellness;

    if (myValue === null && wellnessFriendsWithSync.every((entry) => entry.value === null)) {
      wellnessFriendInsight.innerText = `Today — ${wellnessFriendsWithSync.map((entry) => `${entry.name}: Not logged`).join(" · ")}.`;
      return;
    }

    let comparisonText = buildNumericFriendComparisonText({
      friends: wellnessFriendsWithSync,
      myValue,
      unit: { one: "wellness point", other: "wellness points" },
      digits: 0,
      noDataMessage: "There are no wellness check-ins to show yet"
    });

    wellnessFriendInsight.innerText = comparisonText;
  }
}

function setFriendRequestRowBusy(row, isBusy, activeAction = "") {
  if (!row) return;
  row.setAttribute("aria-busy", String(isBusy));
  row.querySelectorAll(".friend-actions button[data-friend-request-action]").forEach((button) => {
    const buttonAction = String(button.dataset.friendRequestAction || "");
    button.disabled = isBusy;
    button.textContent = isBusy && buttonAction === activeAction
      ? (activeAction === "accept" ? "Accepting..." : "Declining...")
      : (buttonAction === "accept" ? "Accept" : "Decline");
  });
}

function renderFriendRequests(rows) {
  const safeRows = Array.isArray(rows) ? rows : [];

  const accountOpen = !!(accountPanel && accountPanel.style.display === "block");
  if (acknowledgeFriendRequestsOnNextRender || accountOpen) {
    safeRows.forEach((entry) => {
      const key = buildFriendRequestSeenKey(entry);
      if (!seenFriendRequestKeys.has(key)) seenFriendRequestKeys.add(key);
    });
    acknowledgeFriendRequestsOnNextRender = false;
  }

  const unseenCount = safeRows.filter((entry) => !seenFriendRequestKeys.has(buildFriendRequestSeenKey(entry))).length;
  if (accountBtn) accountBtn.classList.toggle("has-pending-request", unseenCount > 0 && !accountOpen);
  if (!friendRequestsList) return;
  if (!safeRows.length) {
    friendRequestsList.innerHTML = `<div class="friend-row"><small>No pending requests yet.</small></div>`;
    return;
  }

  friendRequestsList.innerHTML = "";
  safeRows.forEach((entry) => {
    const row = document.createElement("div");
    row.className = "friend-row";
    row.dataset.requestKey = `${String(entry?.source || "legacy")}:${String(entry?.requestId || entry?.id || entry?.fromUid || "")}`;
    const senderDisplayName = escapeHtml(getFriendDisplayName({
      displayName: entry.fromDisplayName,
      name: entry.fromName,
      email: entry.fromEmail,
      uid: entry.fromUid
    }, "Unknown"));
    const senderHandle = escapeHtml(formatUsernameHandle(entry.fromUsername, entry.fromEmail));
    row.innerHTML = `<strong>${senderDisplayName}</strong><small>${senderHandle}</small><small>Pending friend request</small>`;

    const actions = document.createElement("div");
    actions.className = "friend-actions";

    const acceptBtn = document.createElement("button");
    acceptBtn.type = "button";
    acceptBtn.innerText = "Accept";
    acceptBtn.dataset.friendRequestAction = "accept";
    acceptBtn.onclick = (event) => {
      event.stopPropagation();
      void respondToFriendRequest(entry, "accept");
    };

    const declineBtn = document.createElement("button");
    declineBtn.type = "button";
    declineBtn.className = "import-transfer-cancel";
    declineBtn.innerText = "Decline";
    declineBtn.dataset.friendRequestAction = "decline";
    declineBtn.onclick = (event) => {
      event.stopPropagation();
      void respondToFriendRequest(entry, "decline");
    };

    actions.append(acceptBtn, declineBtn);
    row.append(actions);
    const activeAction = friendRequestActionsInFlight.get(row.dataset.requestKey);
    if (activeAction) {
      setFriendRequestRowBusy(row, true, activeAction);
    }
    friendRequestsList.appendChild(row);
  });
}

function renderFriendsInsights(rows, myProfile) {
  if (!friendsInsightsList) return;
  if (!rows.length) {
    friendsInsightsList.innerHTML = `<div class="friend-row"><small>No friends yet. Add a friend to see each other's check-ins for today.</small></div>`;
    return;
  }

  friendsInsightsList.innerHTML = "";
  rows.forEach((entry) => {
    const profile = entry.profile || {};
    const metrics = profile.metrics || {};
    const friendName = escapeHtml(getFriendDisplayName({
      ...profile,
      uid: profile.uid || entry.friendUid,
      email: profile.email || entry.friendEmail,
      name: profile.name || entry.friendName
    }, "Friend"));
    const latestMoodMeta = getMoodStateMeta(metrics.moodToday);
    const latestMoodText = escapeHtml(latestMoodMeta.logged ? latestMoodMeta.label : "Not logged");
    const motivation = escapeHtml(buildFriendMotivationLine(profile, myProfile));
    const tasksToday = Number(metrics.tasksToday) || 0;
    const waterToday = Number(metrics.waterToday) || 0;
    const sleepToday = Number(metrics.sleepToday) || 0;
    const tasksText = tasksToday > 0 ? String(tasksToday) : "Not logged";
    const waterText = waterToday > 0 ? `${waterToday} cups` : "Not logged";
    const sleepText = sleepToday > 0 ? `${sleepToday.toFixed(1)}h` : "Not logged";

    const row = document.createElement("div");
    row.className = "friend-row";
    row.innerHTML = `
      <strong>${friendName}</strong>
      <small>Tasks today: ${tasksText} • Water today: ${waterText}</small>
      <small>Sleep today: ${sleepText} • Mood today: ${latestMoodText}</small>
      <small>${motivation}</small>
    `;
    friendsInsightsList.appendChild(row);
  });
}

function renderCurrentFriends(rows) {
  if (!currentFriendsList) return;
  const allRows = Array.isArray(rows) ? rows : [];
  currentFriendsRows = allRows;
  const visibleRows = allRows.filter((entry) => (
    !friendRequestAcceptingUids.has(String(entry?.friendUid || "").trim())
  ));
  if (!visibleRows.length) {
    hasCurrentFriends = false;
    currentFriendsList.innerHTML = `<div class="friend-row"><small>No friends linked yet.</small></div>`;
    return;
  }

  hasCurrentFriends = true;
  currentFriendsList.innerHTML = "";
  visibleRows.forEach((entry) => {
    const row = document.createElement("div");
    row.className = "friend-row";
    row.dataset.requestKey = `sent:${String(entry?.id || "")}`;
    const friendDisplayName = escapeHtml(getFriendDisplayName({
      displayName: entry.friendDisplayName,
      uid: entry.friendUid,
      email: entry.friendEmail,
      name: entry.friendName
    }, "Friend"));
    const friendHandle = escapeHtml(formatUsernameHandle(entry.friendUsername, entry.friendEmail));
    row.innerHTML = `<strong>${friendDisplayName}</strong><small>${friendHandle}</small><small>Connected Friend</small>`;

    const actions = document.createElement("div");
    actions.className = "friend-actions";

    const unfriendBtn = document.createElement("button");
    unfriendBtn.className = "import-transfer-cancel";
    unfriendBtn.innerText = "Unfriend";
    unfriendBtn.onclick = async () => {
      const confirmText = `Remove ${friendDisplayName.replace(/&amp;/g, "&")} from your friends list?`;
      if (!await appConfirm(confirmText, { title: "Remove friend", confirmText: "Remove" })) return;
      await unfriendByUid(String(entry.friendUid || ""));
    };

    actions.appendChild(unfriendBtn);
    row.append(actions);
    currentFriendsList.appendChild(row);
  });
}

function formatRequestExpiryLabel(entry) {
  const createdMs = Number(entry?.createdAtMs)
    || getOptionalTimestampMs(entry?.createdAt)
    || Number(entry?.updatedAtMs)
    || getOptionalTimestampMs(entry?.updatedAt)
    || getServerNowDate().getTime();
  const remainingMs = Math.max(0, (createdMs + FRIEND_REQUEST_EXPIRY_MS) - getServerNowDate().getTime());
  const hours = Math.ceil(remainingMs / (60 * 60 * 1000));
  if (hours <= 24) return `${hours} ${hours === 1 ? "hour" : "hours"}`;
  const days = Math.ceil(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"}`;
}

function stopSentRequestExpiryTicker() {
  if (!sentRequestExpiryTicker) return;
  clearInterval(sentRequestExpiryTicker);
  sentRequestExpiryTicker = null;
}

function refreshSentRequestExpiryLabels() {
  if (!sentRequestsList) return;
  const expiryEls = sentRequestsList.querySelectorAll(".sent-request-expiry[data-created-ms]");
  if (!expiryEls.length) {
    stopSentRequestExpiryTicker();
    return;
  }

  expiryEls.forEach((el) => {
    const createdMs = Number(el.getAttribute("data-created-ms")) || getServerNowDate().getTime();
    el.textContent = formatRequestExpiryLabel({ createdAtMs: createdMs });
  });
}

function ensureSentRequestExpiryTicker() {
  if (sentRequestExpiryTicker) return;
  sentRequestExpiryTicker = setInterval(() => {
    refreshSentRequestExpiryLabels();
  }, 60 * 1000);
}

function getFriendRequestActorKey(uidValue, emailValue) {
  const uid = cleanTextValue(uidValue);
  if (uid) return `uid:${uid}`;
  const email = cleanLowerTextValue(emailValue);
  return email ? `email:${email}` : "";
}

function cleanTextValue(value) {
  if (value == null) return "";
  return String(value).trim();
}

function cleanLowerTextValue(value) {
  return cleanTextValue(value).toLowerCase();
}

function normalizeFriendRequestStatusValue(value, fallback = "pending") {
  const status = cleanLowerTextValue(value);
  if (!status) return fallback;
  return isTerminalFriendRequestStatus(status) || status === "pending"
    ? status
    : fallback;
}

function getFriendRequestTimestampMs(entry = {}) {
  const candidates = [
    entry.updatedAtMs,
    entry.createdAtMs,
    entry.updatedAt,
    entry.respondedAt,
    entry.cancelledAt,
    entry.expiredAt,
    entry.createdAt
  ];
  for (const candidate of candidates) {
    const milliseconds = getOptionalTimestampMs(candidate);
    if (Number.isFinite(milliseconds) && milliseconds > 0) return milliseconds;
  }
  return 0;
}

function getFriendRequestLookupKeys(uidValue, emailValue) {
  const keys = [];
  const uid = cleanTextValue(uidValue);
  const email = cleanLowerTextValue(emailValue);
  if (uid) keys.push(`uid:${uid}`);
  if (email) keys.push(`email:${email}`);
  return [...new Set(keys)];
}

function getFriendRequestQueueDocIds(senderUid, uidValue, emailValue) {
  const senderId = cleanTextValue(senderUid);
  if (!senderId) return [];
  const targetKeys = [];
  const uid = cleanTextValue(uidValue);
  const email = cleanLowerTextValue(emailValue);
  if (uid) targetKeys.push(uid);
  if (email) targetKeys.push(`email_${encodeURIComponent(email)}`);
  return [...new Set(targetKeys)].map((key) => `${senderId}__${key}`);
}

function isTerminalFriendRequestStatus(statusValue) {
  const status = String(statusValue || "").trim().toLowerCase();
  return status === "accepted"
    || status === "declined"
    || status === "cancelled"
    || status === "expired"
    || status === "unfriended";
}

function renderSentFriendRequests(rows) {
  if (!sentRequestsList) return;
  if (!rows.length) {
    stopSentRequestExpiryTicker();
    sentRequestsList.innerHTML = `<div class="friend-row"><small>No pending sent requests.</small></div>`;
    return;
  }

  sentRequestsList.innerHTML = "";
  rows.forEach((entry) => {
    const row = document.createElement("div");
    row.className = "friend-row";
    const friendDisplayName = escapeHtml(getFriendDisplayName({
      displayName: entry.toDisplayName,
      uid: entry.toUid,
      email: entry.toEmail,
      name: entry.toName
    }, "Friend"));
    const friendHandle = escapeHtml(formatUsernameHandle(entry.toUsername, entry.toEmail));
    const createdMs = getFriendRequestTimestampMs(entry) || getServerNowDate().getTime();
    const expiry = escapeHtml(formatRequestExpiryLabel({ createdAtMs: createdMs }));
    row.innerHTML = `<strong>${friendDisplayName}</strong><small>${friendHandle}</small><small>Pending request • Expires in <span class="sent-request-expiry" data-created-ms="${createdMs}">${expiry}</span></small>`;

    const actions = document.createElement("div");
    actions.className = "friend-actions";

    const cancelBtn = document.createElement("button");
    cancelBtn.className = "import-transfer-cancel";
    cancelBtn.innerText = "Cancel Request";
    cancelBtn.onclick = async () => {
      if (!await appConfirm(`Cancel request to ${friendDisplayName.replace(/&amp;/g, "&")}?`, { title: "Cancel friend request", confirmText: "Cancel request" })) return;
      await cancelSentFriendRequest(entry);
    };

    actions.appendChild(cancelBtn);
    row.append(actions);
    sentRequestsList.appendChild(row);
  });

  refreshSentRequestExpiryLabels();
  ensureSentRequestExpiryTicker();
}

async function loadSentFriendRequests(userId) {
  if (!sentRequestsList || !userId) return;

  try {
    const userEmail = String(auth.currentUser?.email || "").trim().toLowerCase();
    let queueRows = [];
    try {
      const queueSnap = await getDocs(query(collection(db, "friendRequestsQueue"), where("fromUid", "==", userId)));
      queueRows = queueSnap.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }));
    } catch (err) {
      structuredLog('warn', 'friends.sent.queueRead', err?.message || String(err), { userId, userEmail });
      queueRows = [];
    }
    const queueStatusByTarget = new Map();
    queueRows.forEach((entry) => {
      const targetKeys = getFriendRequestLookupKeys(entry.toUid, entry.toEmail);
      const status = normalizeFriendRequestStatusValue(entry.status);
      const requestNonce = cleanTextValue(entry.requestNonce);
      const updatedAtMs = getFriendRequestTimestampMs(entry);

      targetKeys.forEach((key) => {
        const existing = queueStatusByTarget.get(key);
        if (!existing || updatedAtMs >= Number(existing.updatedAtMs || 0)) {
          queueStatusByTarget.set(key, { status, updatedAtMs, requestNonce });
        }
      });
    });

    const snap = await getDocs(collection(db, "users", userId, "friendRequestsSent"));
    const nowMs = getServerNowDate().getTime();
    const expiryUpdates = [];
    const statusSyncUpdates = [];
    const nonceBackfillUpdates = [];
    let rows = snap.docs
      .map((docSnap) => ({ ref: docSnap.ref, id: docSnap.id, ...docSnap.data() }))
      .map((entry) => {
        const pending = normalizeFriendRequestStatusValue(entry.status) === "pending";
        const existingNonce = cleanTextValue(entry.requestNonce);
        if (!pending || existingNonce) return entry;

        const fallbackNonce = `legacy_${cleanTextValue(entry.id || "request")}_${Date.now().toString(36)}`;
        const toUid = cleanTextValue(entry.toUid);
        const toEmail = cleanLowerTextValue(entry.toEmail);
        nonceBackfillUpdates.push(setDoc(entry.ref, {
          requestNonce: fallbackNonce
        }, { merge: true }).catch(() => {}));

        const queueTargets = [
          ...(toUid ? [{ lookupKey: `uid:${toUid}`, queueId: `${userId}__${toUid}` }] : []),
          ...(toEmail ? [{
            lookupKey: `email:${toEmail}`,
            queueId: `${userId}__email_${encodeURIComponent(toEmail)}`
          }] : [])
        ];
        queueTargets.forEach(({ lookupKey, queueId }) => {
          const queueStatusEntry = queueStatusByTarget.get(lookupKey);
          if (!queueStatusEntry || queueStatusEntry.status !== "pending" || queueStatusEntry.requestNonce) return;
          nonceBackfillUpdates.push(setDoc(doc(db, "friendRequestsQueue", queueId), {
            requestNonce: fallbackNonce,
            queueId,
            targetKey: queueId.split("__").slice(1).join("__")
          }, { merge: true }).catch(() => {}));
          queueStatusByTarget.set(lookupKey, {
            ...queueStatusEntry,
            requestNonce: fallbackNonce
          });
        });

        return { ...entry, requestNonce: fallbackNonce };
      })
      .filter((entry) => {
        const pending = normalizeFriendRequestStatusValue(entry.status) === "pending";
        if (!pending) return false;

        const toUid = cleanTextValue(entry.toUid);
        const toEmail = cleanLowerTextValue(entry.toEmail);
        const queueCandidates = [
          ...getFriendRequestLookupKeys(toUid, toEmail).map((key) => queueStatusByTarget.get(key) || null)
        ].filter(Boolean);
        queueCandidates.sort((a, b) => Number(b?.updatedAtMs || 0) - Number(a?.updatedAtMs || 0));
        const queueStatusEntry = queueCandidates[0] || null;
        const queueStatus = normalizeFriendRequestStatusValue(queueStatusEntry?.status, "");
        const sentRequestNonce = cleanTextValue(entry.requestNonce);
        const queueRequestNonce = cleanTextValue(queueStatusEntry?.requestNonce);
        const nonceMismatch = !!sentRequestNonce && !!queueRequestNonce && sentRequestNonce !== queueRequestNonce;
        const missingQueueNonceForKnownSent = !!sentRequestNonce && !queueRequestNonce;
        const terminalQueueStatus = isTerminalFriendRequestStatus(queueStatus);
        if (nonceMismatch) {
          // A stale request must not expire or overwrite the newer queue relationship.
          const queueUpdatedAtMs = Number(queueStatusEntry?.updatedAtMs) || 0;
          const sentUpdatedAtMs = getFriendRequestTimestampMs(entry);
          const newerQueueRequest = queueUpdatedAtMs > 0
            && sentUpdatedAtMs > 0
            && queueUpdatedAtMs >= sentUpdatedAtMs;
          if (newerQueueRequest) {
            const supersededAtMs = Date.now();
            statusSyncUpdates.push(setDoc(entry.ref, {
              status: "cancelled",
              cancelledAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
              updatedAtMs: supersededAtMs
            }, { merge: true }).catch((err) => structuredLog('warn', 'friends.sent.superseded', err?.message || String(err), { userId })));
            return false;
          }
          if (isFriendRequestExpired(entry, nowMs)) {
            const expiredAtMs = Date.now();
            expiryUpdates.push(setDoc(entry.ref, {
              status: "expired",
              expiredAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
              updatedAtMs: expiredAtMs,
              requestNonce: sentRequestNonce
            }, { merge: true }).catch((err) => structuredLog('warn', 'friends.sent.stale_expiry', err?.message || String(err), { userId })));
            return false;
          }
          return true;
        }
        if (missingQueueNonceForKnownSent) {
          const queueUpdatedAtMs = Number(queueStatusEntry?.updatedAtMs) || 0;
          const sentUpdatedAtMs = getFriendRequestTimestampMs(entry);
          const newerTerminalQueue = terminalQueueStatus
            && queueUpdatedAtMs > 0
            && sentUpdatedAtMs > 0
            && queueUpdatedAtMs >= sentUpdatedAtMs;
          if (newerTerminalQueue) {
            statusSyncUpdates.push(setDoc(entry.ref, {
              status: queueStatus,
              updatedAt: serverTimestamp(),
              updatedAtMs: Date.now()
            }, { merge: true }).catch((err) => structuredLog('warn', 'friends.sent.terminal_without_nonce', err?.message || String(err), { userId })));
            return false;
          }
          if (isFriendRequestExpired(entry, nowMs)) {
            const expiredAtMs = Date.now();
            expiryUpdates.push(setDoc(entry.ref, {
              status: "expired",
              expiredAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
              updatedAtMs: expiredAtMs,
              requestNonce: sentRequestNonce
            }, { merge: true }).catch((err) => structuredLog('warn', 'friends.sent.stale_expiry', err?.message || String(err), { userId })));
            return false;
          }
          return true;
        }
        if (terminalQueueStatus) {
          statusSyncUpdates.push(setDoc(entry.ref, {
            status: queueStatus,
            updatedAt: serverTimestamp(),
            updatedAtMs: Date.now()
          }, { merge: true }).catch(() => {}));
          return false;
        }

        const expired = isFriendRequestExpired(entry, nowMs);
        if (expired) {
          const requestNonce = cleanTextValue(entry.requestNonce);
          expiryUpdates.push(setDoc(entry.ref, {
            status: "expired",
            expiredAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            updatedAtMs: Date.now(),
            ...(requestNonce ? { requestNonce } : {})
          }, { merge: true }).catch((err) => structuredLog('warn', 'friends.sent.expiry', err?.message || String(err), { userId })));

          const queueTargets = [
            ...(toUid ? [{ lookupKey: `uid:${toUid}`, queueId: `${userId}__${toUid}` }] : []),
            ...(toEmail ? [{
              lookupKey: `email:${toEmail}`,
              queueId: `${userId}__email_${encodeURIComponent(toEmail)}`
            }] : [])
          ];
          queueTargets.forEach(({ lookupKey, queueId }) => {
            const queueStatusEntry = queueStatusByTarget.get(lookupKey);
            if (
              !queueStatusEntry
              || queueStatusEntry.status !== "pending"
              || queueStatusEntry.requestNonce !== requestNonce
            ) return;
            expiryUpdates.push(setDoc(doc(db, "friendRequestsQueue", queueId), {
              status: "expired",
              expiredAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
              updatedAtMs: Date.now(),
              requestNonce,
              queueId,
              targetKey: queueId.split("__").slice(1).join("__")
            }, { merge: true }).catch((err) => structuredLog('warn', 'friends.sent.queueExpiry', err?.message || String(err), { userId, queueId })));
          });
        }
        return !expired;
      })
      .sort((a, b) => {
        const aMs = getOptionalTimestampMs(a.createdAt) || 0;
        const bMs = getOptionalTimestampMs(b.createdAt) || 0;
        return bMs - aMs;
      });
    await Promise.all([...expiryUpdates, ...statusSyncUpdates, ...nonceBackfillUpdates]);

    const emailSet = [...new Set(rows
      .map((entry) => String(entry.toEmail || "").trim().toLowerCase())
      .filter(Boolean))];
    const toEmailIdentityMap = new Map();
    await Promise.all(emailSet.map(async (email) => {
      const identity = await resolveDirectoryIdentityByEmail(email);
      toEmailIdentityMap.set(email, identity || { username: "", displayName: "" });
    }));

    rows = rows.map((entry) => {
      const toEmail = String(entry.toEmail || "").trim().toLowerCase();
      const identity = toEmailIdentityMap.get(toEmail) || { username: "", displayName: "" };
      const toUsername = getNormalizedUsernameIdentity(
        entry.toUsername || entry?.toProfile?.username || identity.username,
        toEmail
      ) || identity.username
        || getEmailLocalIdentity(toEmail);
      const toDisplayName = normalizeDisplayNameValue(entry.toDisplayName)
        || normalizeDisplayNameValue(entry?.toProfile?.displayName)
        || normalizeDisplayNameValue(entry.toName)
        || identity.displayName
        || (toEmail === userEmail ? "You" : "")
        || toUsername
        || "Friend";
      return {
        ...entry,
        toEmail,
        toUsername,
        toDisplayName,
        toName: toDisplayName
      };
    });

    renderSentFriendRequests(rows);
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function cancelSentFriendRequest(entry) {
  const user = auth.currentUser;
  if (!user?.uid) return;

  const entryId = cleanTextValue(entry?.id);
  const toUid = cleanTextValue(entry?.toUid);
  const toEmail = cleanLowerTextValue(entry?.toEmail);
  if (!entryId) return;
  const actionKey = `sent:${entryId}:cancel`;
  if (friendRequestActionsInFlight.has(actionKey)) return;
  friendRequestActionsInFlight.set(actionKey, "cancel");
  const requestRow = Array.from(sentRequestsList?.querySelectorAll(".friend-row[data-request-key]") || [])
    .find((row) => row.dataset.requestKey === `sent:${entryId}`);
  requestRow?.remove();

  try {
    const requestNonce = cleanTextValue(entry?.requestNonce);
    await setDoc(doc(db, "users", user.uid, "friendRequestsSent", entryId), {
      status: "cancelled",
      cancelledAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedAtMs: Date.now(),
      ...(requestNonce ? { requestNonce } : {})
    }, { merge: true });

    const queueKeys = [];
    if (toUid) queueKeys.push(toUid);
    if (toEmail) queueKeys.push(`email_${encodeURIComponent(toEmail)}`);
    const uniqueKeys = [...new Set(queueKeys)];
    await Promise.all(uniqueKeys.map((key) => {
      const queueId = `${user.uid}__${key}`;
      return setDoc(doc(db, "friendRequestsQueue", queueId), {
        status: "cancelled",
        cancelledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedAtMs: Date.now(),
        ...(requestNonce ? { requestNonce } : {}),
        queueId,
        targetKey: key
      }, { merge: true }).catch(() => {});
    }));

    if (toUid) {
      await setDoc(doc(db, "users", toUid, "friendRequests", user.uid), {
        status: "cancelled",
        cancelledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedAtMs: Date.now(),
        ...(requestNonce ? { requestNonce } : {})
      }, { merge: true }).catch(() => {});
    }

    showToast("Sent request cancelled.");
    await loadSentFriendRequests(user.uid);
    await loadFriendRequests(user.uid);
  } catch (err) {
    notifyFirestoreError(err);
    await loadSentFriendRequests(user.uid).catch(() => {});
  } finally {
    friendRequestActionsInFlight.delete(actionKey);
  }
}

async function unfriendByUid(friendUid) {
  const user = auth.currentUser;
  const safeFriendUid = String(friendUid || "").trim();
  if (!user?.uid || !safeFriendUid) return;

  try {
    const userEmail = String(user.email || "").trim().toLowerCase();
    let friendEmail = "";
    try {
      const myFriendRes = await fsGetDoc(doc(db, "users", user.uid, "friends", safeFriendUid), 'friend');
      if (myFriendRes.exists) {
        friendEmail = String(myFriendRes.data?.friendEmail || "").trim().toLowerCase();
      }
    } catch (_) {
      friendEmail = "";
    }

    // Persistent local block so background self-heal/history recovery cannot resurrect this friendship.
    await fsSetDoc(doc(db, "users", user.uid, "friendUnfriended", safeFriendUid), {
      friendUid: safeFriendUid,
      status: "unfriended",
      unfriendedBy: user.uid,
      unfriendedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    }, 'friendUnfriended', { merge: true }).catch((err) => structuredLog('warn', 'friend.unfriend.local', err?.message || String(err)));

    // Best-effort remote block so reverse-side recovery also stays blocked.
    await setDoc(doc(db, "users", safeFriendUid, "friendUnfriended", user.uid), {
      friendUid: user.uid,
      status: "unfriended",
      unfriendedBy: user.uid,
      unfriendedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    }, { merge: true }).catch(() => {});

    // Local safety mark: if delete is blocked/transient, this keeps it hidden from accepted-only views.
    await fsSetDoc(doc(db, "users", user.uid, "friends", safeFriendUid), {
      status: "unfriended",
      unfriendedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    }, 'friend', { merge: true }).catch((err) => structuredLog('warn', 'friend.unfriend.mark', err?.message || String(err)));

    await fsDeleteDoc(doc(db, "users", user.uid, "friends", safeFriendUid), { silent: true }).catch((err) => structuredLog('warn', 'friend.delete.local', err?.message || String(err)));
    await fsDeleteDoc(doc(db, "users", safeFriendUid, "friends", user.uid), { silent: true }).catch((err) => structuredLog('warn', 'friend.delete.remote', err?.message || String(err)));

    const sentDocsSnap = await fsGetDocs(collection(db, "users", user.uid, "friendRequestsSent"), 'friendRequestsSent');
    const sentUpdates = [];
    sentDocsSnap.docs.forEach((docSnap) => {
      const data = docSnap.data() || {};
      const sameUid = String(data.toUid || "") === safeFriendUid;
      const sameEmail = friendEmail && String(data.toEmail || "").trim().toLowerCase() === friendEmail;
      if (!sameUid && !sameEmail) return;
      sentUpdates.push(setDoc(docSnap.ref, {
        status: "unfriended",
        unfriendedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }, { merge: true }).catch(() => {}));
    });
    await Promise.all(sentUpdates);

    await setDoc(doc(db, "users", user.uid, "friendRequests", safeFriendUid), {
      status: "unfriended",
      unfriendedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    }, { merge: true }).catch(() => {});

    await setDoc(doc(db, "users", user.uid, "friendRequestDecisions", safeFriendUid), {
      fromUid: safeFriendUid,
      status: "unfriended",
      updatedAt: serverTimestamp()
    }, { merge: true }).catch(() => {});

    // Mark queue relationship entries as unfriended on both directions when available.
    const [myToFriendQueue, friendToMeQueue, friendToMeByEmailQueue] = await Promise.all([
      getDocs(query(
        collection(db, "friendRequestsQueue"),
        where("fromUid", "==", user.uid)
      )),
      getDocs(query(
        collection(db, "friendRequestsQueue"),
        where("toUid", "==", user.uid)
      )),
      userEmail
        ? getDocs(query(
          collection(db, "friendRequestsQueue"),
          where("toEmail", "==", userEmail)
        ))
        : Promise.resolve({ docs: [] })
    ]);

    const queueUpdates = [];
    myToFriendQueue.docs.forEach((docSnap) => {
      const data = docSnap.data() || {};
      const sameUid = String(data.toUid || "") === safeFriendUid;
      const sameEmail = !!friendEmail && String(data.toEmail || "").trim().toLowerCase() === friendEmail;
      if (sameUid || sameEmail) {
        queueUpdates.push(setDoc(docSnap.ref, {
          status: "unfriended",
          unfriendedBy: user.uid,
          updatedAt: serverTimestamp()
        }, { merge: true }).catch(() => {}));
      }
    });
    friendToMeQueue.docs.forEach((docSnap) => {
      const data = docSnap.data() || {};
      if (String(data.fromUid || "") === safeFriendUid) {
        queueUpdates.push(setDoc(docSnap.ref, {
          status: "unfriended",
          unfriendedBy: user.uid,
          updatedAt: serverTimestamp()
        }, { merge: true }).catch(() => {}));
      }
    });
    friendToMeByEmailQueue.docs.forEach((docSnap) => {
      const data = docSnap.data() || {};
      if (String(data.fromUid || "") === safeFriendUid) {
        queueUpdates.push(setDoc(docSnap.ref, {
          status: "unfriended",
          unfriendedBy: user.uid,
          updatedAt: serverTimestamp()
        }, { merge: true }).catch(() => {}));
      }
    });
    await Promise.all(queueUpdates.map((promise) => promise.catch(() => {})));

    showToast("Friend removed.");
    await loadSentFriendRequests(user.uid);
    await loadFriendRequests(user.uid);
    await loadFriendsInsights(user.uid);
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function markFriendshipUnfriendedForAccountClear(user, friendUid, options = {}) {
  const userId = String(user?.uid || "").trim();
  const safeFriendUid = String(friendUid || "").trim();
  if (!userId || !safeFriendUid || safeFriendUid === userId) return;

  const userEmail = String(user?.email || "").trim().toLowerCase();
  let friendEmail = String(options.friendEmail || "").trim().toLowerCase();
  if (!friendEmail) {
    try {
      const myFriendRes = await fsGetDoc(doc(db, "users", userId, "friends", safeFriendUid), 'friend');
      if (myFriendRes.exists) {
        friendEmail = String(myFriendRes.data?.friendEmail || "").trim().toLowerCase();
      }
    } catch (_) {
      friendEmail = "";
    }
  }

  const unfriendedPayload = {
    status: "unfriended",
    unfriendedBy: userId,
    unfriendedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  await Promise.allSettled([
    fsSetDoc(doc(db, "users", userId, "friendUnfriended", safeFriendUid), {
      friendUid: safeFriendUid,
      ...unfriendedPayload
    }, 'friendUnfriended', { merge: true }),
    setDoc(doc(db, "users", safeFriendUid, "friendUnfriended", userId), {
      friendUid: userId,
      ...unfriendedPayload
    }, { merge: true }).catch(() => {}),
    fsSetDoc(doc(db, "users", userId, "friends", safeFriendUid), unfriendedPayload, 'friend', { merge: true }),
    setDoc(doc(db, "users", safeFriendUid, "friends", userId), unfriendedPayload, { merge: true }).catch(() => {})
  ]);

  await Promise.allSettled([
    fsDeleteDoc(doc(db, "users", userId, "friends", safeFriendUid), { silent: true }),
    fsDeleteDoc(doc(db, "users", safeFriendUid, "friends", userId), { silent: true })
  ]);

  const queueQueries = [
    getDocs(query(collection(db, "friendRequestsQueue"), where("fromUid", "==", userId))),
    getDocs(query(collection(db, "friendRequestsQueue"), where("toUid", "==", userId))),
    getDocs(query(collection(db, "friendRequestsQueue"), where("fromUid", "==", safeFriendUid))),
    getDocs(query(collection(db, "friendRequestsQueue"), where("toUid", "==", safeFriendUid)))
  ];
  if (userEmail) queueQueries.push(getDocs(query(collection(db, "friendRequestsQueue"), where("toEmail", "==", userEmail))));
  if (friendEmail) queueQueries.push(getDocs(query(collection(db, "friendRequestsQueue"), where("toEmail", "==", friendEmail))));

  const requestCollectionReads = [
    getDocs(collection(db, "users", userId, "friendRequestsSent")),
    getDocs(collection(db, "users", userId, "friendRequests")),
    getDocs(collection(db, "users", safeFriendUid, "friendRequestsSent")),
    getDocs(collection(db, "users", safeFriendUid, "friendRequests"))
  ];

  const [queueResults, requestResults] = await Promise.all([
    Promise.allSettled(queueQueries),
    Promise.allSettled(requestCollectionReads)
  ]);

  const queueDocs = queueResults
    .filter((result) => result.status === "fulfilled")
    .flatMap((result) => result.value.docs || []);
  const queueUpdates = [];
  const seenQueueDocIds = new Set();
  const queueTombstoneDocIds = new Set();
  const queueTombstoneDocId = `${userId}__${safeFriendUid}`;
  const queueUpdatedAtMs = Date.now();
  await setDoc(doc(db, "friendRequestsQueue", queueTombstoneDocId), {
    fromUid: userId,
    fromEmail: userEmail,
    toUid: safeFriendUid,
    ...(friendEmail ? { toEmail: friendEmail } : {}),
    status: "unfriended",
    unfriendedBy: userId,
    unfriendedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedAtMs: queueUpdatedAtMs,
    queueId: queueTombstoneDocId,
    targetKey: safeFriendUid
  }, { merge: true });
  queueTombstoneDocIds.add(queueTombstoneDocId);
  queueDocs.forEach((docSnap) => {
    const queueId = String(docSnap.id || "");
    if (queueId && seenQueueDocIds.has(queueId)) return;
    if (queueId) seenQueueDocIds.add(queueId);
    const data = docSnap.data() || {};
    const fromUid = String(data.fromUid || "").trim();
    const toUid = String(data.toUid || "").trim();
    const toEmail = String(data.toEmail || "").trim().toLowerCase();
    const matchesPair =
      (fromUid === userId && toUid === safeFriendUid)
      || (fromUid === safeFriendUid && toUid === userId)
      || (fromUid === userId && friendEmail && toEmail === friendEmail)
      || (fromUid === safeFriendUid && userEmail && toEmail === userEmail);
    if (!matchesPair) return;
    queueTombstoneDocIds.add(queueId);
    queueUpdates.push(setDoc(docSnap.ref, {
      status: "unfriended",
      unfriendedBy: userId,
      unfriendedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedAtMs: queueUpdatedAtMs
    }, { merge: true }));
  });
  const queueUpdateResults = await Promise.allSettled(queueUpdates);
  queueUpdateResults.forEach((result) => {
    if (result.status === "rejected") {
      structuredLog('warn', 'clearAll.friend.queue_tombstone', result.reason?.message || String(result.reason), {
        userId,
        friendUid: safeFriendUid
      });
    }
  });

  const requestDocs = requestResults
    .filter((result) => result.status === "fulfilled")
    .flatMap((result) => result.value.docs || []);
  const requestDeletes = [];
  requestDocs.forEach((docSnap) => {
    const data = docSnap.data() || {};
    const fromUid = String(data.fromUid || "").trim();
    const toUid = String(data.toUid || "").trim();
    const fromEmail = String(data.fromEmail || "").trim().toLowerCase();
    const toEmail = String(data.toEmail || "").trim().toLowerCase();
    const docId = String(docSnap.id || "").trim();
    const ownerMatch = String(docSnap.ref?.path || "").match(/users\/([^/]+)\//);
    const ownerUid = String(ownerMatch?.[1] || "").trim();
    const matchesPair =
      (fromUid === userId && (toUid === safeFriendUid || docId === safeFriendUid || (friendEmail && toEmail === friendEmail)))
      || (fromUid === safeFriendUid && (toUid === userId || docId === userId || (userEmail && toEmail === userEmail)))
      || (ownerUid === userId && docId === safeFriendUid)
      || (ownerUid === safeFriendUid && docId === userId)
      || (userEmail && friendEmail && (
        (fromEmail === userEmail && toEmail === friendEmail)
        || (fromEmail === friendEmail && toEmail === userEmail)
      ));
    if (!matchesPair) return;
    requestDeletes.push(fsDeleteDoc(docSnap.ref, { silent: true }));
  });

  await Promise.allSettled([
    ...requestDeletes,
    fsSetDoc(doc(db, "users", userId, "friendRequestDecisions", safeFriendUid), {
      fromUid: safeFriendUid,
      status: "unfriended",
      unfriendedBy: userId,
      updatedAt: serverTimestamp()
    }, 'friendRequestDecisions', { merge: true }),
    setDoc(doc(db, "users", safeFriendUid, "friendRequestDecisions", userId), {
      fromUid: userId,
      status: "unfriended",
      unfriendedBy: userId,
      updatedAt: serverTimestamp()
    }, { merge: true }).catch(() => {})
  ]);
  return [...queueTombstoneDocIds];
}

async function upsertUserDirectoryProfile(user, options = {}) {
  if (!user?.uid) return;
  const safeEmail = String(user.email || "").trim().toLowerCase();
  const emailLocalIdentity = getEmailLocalIdentity(safeEmail);
  const providerIds = Array.isArray(user.providerData)
    ? user.providerData.map((entry) => String(entry?.providerId || "").trim().toLowerCase())
    : [];
  const isGoogleAccount = providerIds.includes("google.com");

  let existingProfileData = {};
  try {
    const existingProfileRes = await fsGetDoc(doc(db, "users", user.uid, "settings", "profile"), 'profile', { silentPermissionDenied: true });
    if (existingProfileRes.exists) {
      existingProfileData = existingProfileRes.data || {};
    }
  } catch (_) {
    existingProfileData = {};
  }

  let existingUsernameFromDirectory = "";
  let existingDisplayNameFromDirectory = "";
  if (!normalizeUsernameCandidate(existingProfileData.username, safeEmail)
    && !normalizeUsernameCandidate(existingProfileData.name, safeEmail)) {
    try {
      const usernameByUidSnap = await fsGetDocs(query(
        collection(db, "usernameDirectory"),
        where("uid", "==", user.uid)
      ), null, { silentPermissionDenied: true });
      const firstMatch = [...(usernameByUidSnap?.docs || [])]
        .sort((left, right) => String(left.id || "").localeCompare(String(right.id || "")))[0];
      if (firstMatch) {
        const usernameData = firstMatch.data() || {};
        existingUsernameFromDirectory = getCaseSensitiveUsernameInputValue(
          usernameData.name || usernameData.username || firstMatch.id
        );
        existingDisplayNameFromDirectory = normalizeDisplayNameValue(usernameData.displayName);
      }
    } catch (_) {
      existingUsernameFromDirectory = "";
      existingDisplayNameFromDirectory = "";
    }
  }

  const isEmailLocalUsername = (value) => {
    const normalized = getNormalizedUsernameIdentity(value, safeEmail);
    return !!normalized && !!emailLocalIdentity && normalized === emailLocalIdentity;
  };

  const optionUsernameRaw = getNormalizedUsernameIdentity(options?.username, safeEmail);
  const optionUsernameLegacyRaw = String(options?.username || "").trim();
  const optionUsernameHadDot = optionUsernameLegacyRaw.includes(".");
  const existingProfileUsernameLegacyRaw = String(existingProfileData.username || existingProfileData.name || "").trim();
  const existingProfileUsernameHadDot = existingProfileUsernameLegacyRaw.includes(".");
  const existingDirectoryUsernameLegacyRaw = String(existingUsernameFromDirectory || "").trim();
  const existingDirectoryUsernameHadDot = existingDirectoryUsernameLegacyRaw.includes(".");
  const existingProfileUsernameRaw = getNormalizedUsernameIdentity(existingProfileData.username || existingProfileData.name, safeEmail);
  const existingDirectoryUsernameRaw = getNormalizedUsernameIdentity(existingUsernameFromDirectory, safeEmail);

  const optionUsername = (isGoogleAccount && isEmailLocalUsername(optionUsernameRaw)) ? "" : optionUsernameRaw;
  const existingProfileUsername = (isGoogleAccount && isEmailLocalUsername(existingProfileUsernameRaw)) ? "" : existingProfileUsernameRaw;
  const existingDirectoryUsername = (isGoogleAccount && isEmailLocalUsername(existingDirectoryUsernameRaw)) ? "" : existingDirectoryUsernameRaw;

  const googleNameSeed = isGoogleAccount ? buildUsernameSeedFromDisplayName(user.displayName) : "";

  const safeUsername = optionUsername
    || existingProfileUsername
    || existingDirectoryUsername
    || googleNameSeed
    || (!isGoogleAccount ? getEmailLocalIdentity(safeEmail) : "")
    || "user";
  const safeUsernameDisplay = [
    options?.username,
    existingProfileData.username,
    existingProfileData.name,
    existingUsernameFromDirectory
  ].map(getCaseSensitiveUsernameInputValue).find((candidate) => (
    validateSignupUsername(candidate).ok
    && getNormalizedUsernameIdentity(candidate, safeEmail) === safeUsername
  )) || safeUsername;
  const legacyDotMigration = optionUsernameHadDot || existingProfileUsernameHadDot || existingDirectoryUsernameHadDot;

  const safeDisplayName = normalizeDisplayNameValue(options?.displayName)
    || normalizeDisplayNameValue(existingProfileData.displayName)
    || existingDisplayNameFromDirectory
    || normalizeDisplayNameValue(user.displayName)
    || safeUsername;

  const profilePayload = {
    uid: user.uid,
    email: safeEmail,
    name: safeUsernameDisplay,
    username: safeUsernameDisplay,
    displayName: safeDisplayName,
    updatedAt: serverTimestamp()
  };

  try {
    await setDoc(doc(db, "users", user.uid, "settings", "profile"), profilePayload, { merge: true });
  } catch (err) {
    notifyFirestoreError(err);
    return;
  }

  if (safeEmail) {
    try {
      await setDoc(doc(db, "userDirectory", safeEmail), profilePayload, { merge: true });
    } catch (_) {
      // Non-critical sync path; avoid surfacing global crash alert for directory mirror failures.
    }
  }

  try {
    const claimedUsername = await claimUsernameWithFallback({
      userId: user.uid,
      email: safeEmail,
      displayName: safeDisplayName,
      preferredUsername: safeUsernameDisplay,
      allowSuffixFallback: (isGoogleAccount && !!googleNameSeed) || legacyDotMigration
    });

    if (claimedUsername && claimedUsername !== safeUsername) {
      const mergedProfilePayload = {
        ...profilePayload,
        name: claimedUsername,
        username: claimedUsername,
        updatedAt: serverTimestamp()
      };
      await setDoc(doc(db, "users", user.uid, "settings", "profile"), mergedProfilePayload, { merge: true });
      if (safeEmail) {
        await setDoc(doc(db, "userDirectory", safeEmail), mergedProfilePayload, { merge: true }).catch((err) => structuredLog('warn', 'profile.directory', err?.message || String(err)));
      }
    }
  } catch (claimErr) {
    const claimCode = String(claimErr?.message || "");
    if (claimCode === "USERNAME_TAKEN" || isFirestorePermissionDeniedError(claimErr)) {
      // Keep app usable when username claim cannot be refreshed in background sync.
      return;
    }
    notifyFirestoreError(claimErr);
  }
}

async function loadFriendRequests(userId, showLoginAlert = false) {
  if (!friendRequestsList || !userId) return;
  // Guard: avoid attempting to read another user's private friendRequests
  const currentUid = auth.currentUser?.uid || null;
  if (!currentUid || String(currentUid) !== String(userId)) {
    structuredLog('warn', 'loadFriendRequests.auth_mismatch', 'Refusing to load friendRequests for a different user', { targetUserId: userId, currentUid });
    return;
  }

  try {
    const nowMs = getServerNowDate().getTime();
    const userEmail = String(auth.currentUser?.email || "").trim().toLowerCase();

    const legacySnap = await safeGetDocs(collection(db, "users", userId, "friendRequests"));
    const legacyRawRows = legacySnap.docs
      .map((docSnap) => ({ ref: docSnap.ref, id: docSnap.id, ...docSnap.data() }));

    const queueTerminalStatusByActorKey = new Map();
    let queueRows = [];
    try {
      const [queueByUid, queueByEmail] = await Promise.all([
        safeGetDocs(query(
          collection(db, "friendRequestsQueue"),
          where("toUid", "==", userId)
        )).catch(() => ({ docs: [] })),
        userEmail
          ? safeGetDocs(query(
            collection(db, "friendRequestsQueue"),
            where("toEmail", "==", userEmail)
          )).catch(() => ({ docs: [] }))
          : Promise.resolve({ docs: [] })
      ]);

      const queueAddressedRows = [...queueByUid.docs, ...queueByEmail.docs]
        .map((docSnap) => ({ ref: docSnap.ref, id: docSnap.id, ...docSnap.data() }))
        .filter((entry) => {
          const toUid = String(entry.toUid || "");
          const toEmail = String(entry.toEmail || "").trim().toLowerCase();
          const addressedToMe = toUid === userId || (userEmail && toEmail === userEmail);
          return addressedToMe;
        });

      const latestQueueStatusByActorKey = new Map();
      queueAddressedRows.forEach((entry) => {
        const actorKey = getFriendRequestActorKey(entry.fromUid, entry.fromEmail);
        if (!actorKey) return;
        const status = String(entry.status || "pending").trim().toLowerCase();
        const updatedAtMs = Number(entry.updatedAtMs)
          || Number(entry.createdAtMs)
          || getOptionalTimestampMs(entry.updatedAt)
          || getOptionalTimestampMs(entry.respondedAt)
          || getOptionalTimestampMs(entry.cancelledAt)
          || getOptionalTimestampMs(entry.expiredAt)
          || getOptionalTimestampMs(entry.createdAt)
          || 0;
        const existing = latestQueueStatusByActorKey.get(actorKey);
        if (!existing || updatedAtMs >= Number(existing.updatedAtMs || 0)) {
          latestQueueStatusByActorKey.set(actorKey, { status, updatedAtMs });
        }
      });

      latestQueueStatusByActorKey.forEach((entry, actorKey) => {
        if (isTerminalFriendRequestStatus(entry.status)) {
          queueTerminalStatusByActorKey.set(actorKey, entry.status);
        }
      });

      queueRows = queueAddressedRows
        .filter((entry) => {
          const pending = !!entry.fromUid && String(entry.status || "pending") === "pending";
          if (!pending) return false;
          return !isFriendRequestExpired(entry, nowMs);
        })
        .map((entry) => ({
          ...entry,
          source: "queue",
          requestId: String(entry.id || "")
        }));
    } catch (_) {
      queueRows = [];
    }

    const legacyExpiryUpdates = [];
    const legacyTerminalSyncUpdates = [];
    const legacyRows = legacyRawRows
      .filter((entry) => {
        const pending = String(entry.status || "pending") === "pending" && !!entry.fromUid;
        if (!pending) return false;

        const actorKey = getFriendRequestActorKey(entry.fromUid, entry.fromEmail);
        const queueTerminalStatus = actorKey ? String(queueTerminalStatusByActorKey.get(actorKey) || "") : "";
        if (queueTerminalStatus) {
          legacyTerminalSyncUpdates.push(setDoc(entry.ref, {
            status: queueTerminalStatus,
            updatedAt: serverTimestamp()
          }, { merge: true }).catch((err) => structuredLog('warn', 'legacy.sync', err?.message || String(err))));
          return false;
        }

        const expired = isFriendRequestExpired(entry, nowMs);
        if (expired) {
          legacyExpiryUpdates.push(setDoc(entry.ref, {
            status: "expired",
            expiredAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          }, { merge: true }).catch((err) => structuredLog('warn', 'legacy.expiry', err?.message || String(err))));
        }
        return !expired;
      })
      .map((entry) => ({
        ...entry,
        source: "legacy",
        requestId: String(entry.id || entry.fromUid || "")
      }));
    await Promise.all([...legacyExpiryUpdates, ...legacyTerminalSyncUpdates]);

    let sentFeedRows = [];
    try {
      const [sentByUidSnap, sentByEmailSnap] = await Promise.all([
        safeGetDocs(query(
          collectionGroup(db, "friendRequestsSent"),
          where("toUid", "==", userId)
        )),
        userEmail
          ? safeGetDocs(query(
            collectionGroup(db, "friendRequestsSent"),
            where("toEmail", "==", userEmail)
          ))
          : Promise.resolve({ docs: [] })
      ]);

      sentFeedRows = [...sentByUidSnap.docs, ...sentByEmailSnap.docs]
        .map((docSnap) => {
          const data = docSnap.data() || {};
          const parentUid = docSnap.ref?.parent?.parent?.id || "";
          return {
            id: docSnap.id,
            ref: docSnap.ref,
            ...data,
            fromUid: String(data.fromUid || parentUid || ""),
            fromEmail: String(data.fromEmail || ""),
            fromName: String(data.fromName || data.fromEmail || "Friend"),
            toUid: String(data.toUid || userId),
            toEmail: String(data.toEmail || "").trim().toLowerCase(),
            status: String(data.status || "pending"),
            source: "sentFeed",
            requestId: String(docSnap.id || "")
          };
        })
        .filter((entry) => {
          const matchesUser = entry.toUid === userId || (userEmail && entry.toEmail === userEmail);
          const pending = !!entry.fromUid && entry.status === "pending" && !!matchesUser;
          if (!pending) return false;

          const actorKey = getFriendRequestActorKey(entry.fromUid, entry.fromEmail);
          if (actorKey && queueTerminalStatusByActorKey.has(actorKey)) return false;

          return !isFriendRequestExpired(entry, nowMs);
        });
    } catch (_) {
      sentFeedRows = [];
    }

    const seen = new Set();
    let rows = [...legacyRows, ...queueRows, ...sentFeedRows]
      .filter((entry) => {
        const actorKey = getFriendRequestActorKey(entry.fromUid, entry.fromEmail)
          || `${String(entry.fromUid || "")}|${String(entry.fromEmail || "").trim().toLowerCase()}`;
        const key = actorKey;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => {
        const aMs = getOptionalTimestampMs(a.createdAt) || 0;
        const bMs = getOptionalTimestampMs(b.createdAt) || 0;
        return bMs - aMs;
      });

    const fromEmails = [...new Set(rows
      .map((entry) => String(entry.fromEmail || "").trim().toLowerCase())
      .filter(Boolean))];
    const fromEmailIdentityMap = new Map();
    await Promise.all(fromEmails.map(async (email) => {
      const identity = await resolveDirectoryIdentityByEmail(email);
      fromEmailIdentityMap.set(email, identity || { username: "", displayName: "" });
    }));

    rows = rows.map((entry) => {
      const fromEmail = String(entry.fromEmail || "").trim().toLowerCase();
      const identity = fromEmailIdentityMap.get(fromEmail) || { username: "", displayName: "" };
      const fromUsername = getNormalizedUsernameIdentity(
        entry.fromUsername || entry?.fromProfile?.username || identity.username,
        fromEmail
      ) || identity.username
        || getEmailLocalIdentity(fromEmail);
      const fromDisplayName = normalizeDisplayNameValue(entry.fromDisplayName)
        || normalizeDisplayNameValue(entry?.fromProfile?.displayName)
        || normalizeDisplayNameValue(entry.fromName)
        || identity.displayName
        || fromUsername
        || "Friend";
      return {
        ...entry,
        fromEmail,
        fromUsername,
        fromDisplayName,
        fromName: fromDisplayName
      };
    });

    await loadSeenFriendRequestKeysForUser(userId);
    const pendingKeys = new Set(rows.map((entry) => buildFriendRequestSeenKey(entry)));
    let seenSetChanged = false;

    [...seenFriendRequestKeys].forEach((key) => {
      if (!pendingKeys.has(key)) {
        seenFriendRequestKeys.delete(key);
        seenSetChanged = true;
      }
    });

    if (acknowledgeFriendRequestsOnNextRender || (accountPanel && accountPanel.style.display === "block")) {
      rows.forEach((entry) => {
        const key = buildFriendRequestSeenKey(entry);
        if (!seenFriendRequestKeys.has(key)) {
          seenFriendRequestKeys.add(key);
          seenSetChanged = true;
        }
      });
      acknowledgeFriendRequestsOnNextRender = false;
    }

    if (seenSetChanged) {
      await persistSeenFriendRequestKeysForUser(userId);
    }

    renderFriendRequests(rows);
    if (!rows.length && pendingFriendRequestLoginAlertUserId === userId) {
      pendingFriendRequestLoginAlertUserId = "";
    }
    if (rows.length && showLoginAlert && !friendRequestLoginAlertShown) {
      const dashboardReady = dashboard
        && dashboard.style.display !== "none"
        && !dashboard.classList.contains("preload-shell");
      if (!dashboardReady) {
        pendingFriendRequestLoginAlertUserId = userId;
        return;
      }
      pendingFriendRequestLoginAlertUserId = "";
      friendRequestLoginAlertShown = true;
      await appAlert("", {
        title: "Friend requests",
        eyebrow: "NEW ACTIVITY",
        sections: [
          {
            label: `${rows.length} pending friend request${rows.length === 1 ? "" : "s"}`,
            text: "Waiting for your response."
          },
          {
            label: "Review them",
            text: "Open Account > Friends > Friend Requests to accept or decline."
          }
        ]
      });
    }
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function loadFriendsInsights(userId) {
  if (!userId) return;

  try {
    const myProfile = buildUserSocialProfileSnapshot(auth.currentUser);
    const userEmail = String(auth.currentUser?.email || "").trim().toLowerCase();
    const profileFreshnessMs = (profile) => Number(profile?.generatedAtMs) || 0;
    const profileSignalScore = (profile) => {
      const metrics = profile?.metrics || {};
      return (Number(metrics.tasksToday) || 0)
        + (Number(metrics.waterToday) || 0)
        + (Number(metrics.sleepToday) || 0)
        + (Number(metrics.gratitudeToday) || 0)
        + (Number(metrics.dailyChallengeCompletedToday) || 0)
        + (Number(metrics.wellnessScoreToday) || 0)
        + (moodToScore(String(metrics.moodToday || "")) || 0);
    };
    const pickBetterSharedProfile = (currentProfile, candidateProfile) => {
      const current = currentProfile && typeof currentProfile === "object" ? currentProfile : null;
      const candidate = candidateProfile && typeof candidateProfile === "object" ? candidateProfile : null;
      if (!current) return candidate;
      if (!candidate) return current;

      const currentFreshness = profileFreshnessMs(current);
      const candidateFreshness = profileFreshnessMs(candidate);
      if (candidateFreshness > currentFreshness) return candidate;
      if (currentFreshness > candidateFreshness) return current;

      const currentSignal = profileSignalScore(current);
      const candidateSignal = profileSignalScore(candidate);
      if (candidateSignal > currentSignal) return candidate;
      return current;
    };
    let locallyUnfriendedFriendUids = new Set();
    try {
      const unfriendedSnap = await fsGetDocs(collection(db, "users", userId, "friendUnfriended"), 'friendUnfriended');
      locallyUnfriendedFriendUids = new Set(
        unfriendedSnap.docs
          .map((docSnap) => ({ id: docSnap.id, ...(docSnap.data() || {}) }))
          .filter((entry) => String(entry.status || "unfriended").trim().toLowerCase() === "unfriended")
          .map((entry) => String(entry.friendUid || entry.id || "").trim())
          .filter(Boolean)
      );
    } catch (_) {
      locallyUnfriendedFriendUids = new Set();
    }

    const friendsSnap = await getDocs(collection(db, "users", userId, "friends"));
    const persistedFriends = friendsSnap.docs
      .map((docSnap) => {
        const data = docSnap.data() || {};
        return {
          id: docSnap.id,
          ...data,
          friendUid: String(data.friendUid || docSnap.id || "").trim(),
          friendEmail: String(data.friendEmail || "").trim().toLowerCase(),
          friendName: String(data.friendName || "").trim()
        };
      });
    persistedFriends.forEach((entry) => {
      const uid = String(entry.friendUid || "").trim();
      const status = String(entry.status || "accepted").trim().toLowerCase();
      if (uid && status === "accepted" && locallyUnfriendedFriendUids.has(uid)) {
        locallyUnfriendedFriendUids.delete(uid);
      }
    });
    let friends = persistedFriends
      .filter((entry) => String(entry.status || "accepted") === "accepted" && !!entry.friendUid)
      .filter((entry) => !locallyUnfriendedFriendUids.has(String(entry.friendUid || "").trim()));

    // Clean up resurrected local docs that were re-added by stale remote self-heal/history flows.
    if (locallyUnfriendedFriendUids.size) {
      await Promise.all([...locallyUnfriendedFriendUids].map((blockedUid) => {
        if (!blockedUid) return Promise.resolve();
        return fsDeleteDoc(doc(db, "users", userId, "friends", blockedUid), { silent: true }).catch((err) => structuredLog('warn', 'cleanup.unfriended', err?.message || String(err)));
      }));
    }

    const persistedFriendUids = new Set(friends.map((entry) => String(entry.friendUid || "")).filter(Boolean));

    // Self-heal one-sided friendships: if I have an accepted friend doc,
    // try to ensure the reciprocal accepted doc also exists.
    const resolvedMyUsername = normalizeUsernameForLookup(await resolveUsernameFromDirectoryEmail(userEmail));
    const myUsername = resolvedMyUsername
      || getSafeUsernameForAuthenticatedUser(auth.currentUser, accountName?.innerText || "", userEmail);
    const myDisplayName = normalizeDisplayNameValue(accountDisplayName?.innerText || "")
      || normalizeDisplayNameValue(auth.currentUser?.displayName)
      || myUsername;
    await Promise.all(friends.map((entry) => {
      const friendUid = String(entry.friendUid || "").trim();
      if (!friendUid || friendUid === userId) return Promise.resolve();
      return fsSetDoc(doc(db, "users", friendUid, "friends", userId), {
        friendUid: userId,
        friendEmail: userEmail,
        friendName: myDisplayName,
        friendUsername: myUsername,
        friendDisplayName: myDisplayName,
        status: "accepted",
        updatedAt: serverTimestamp()
      }, 'friend', { merge: true, silentPermissionDenied: true }).catch(() => {});
    }));

    let queueFriends = [];
    const latestQueueProfileByFriendUid = new Map();
    const unfriendedFriendUids = new Set(locallyUnfriendedFriendUids);
    try {
      const [sentAcceptedSnap, receivedAcceptedSnap, receivedAcceptedByEmailSnap] = await Promise.all([
        getDocs(query(
          collection(db, "friendRequestsQueue"),
          where("fromUid", "==", userId)
        )),
        getDocs(query(
          collection(db, "friendRequestsQueue"),
          where("toUid", "==", userId)
        )),
        userEmail
          ? getDocs(query(
            collection(db, "friendRequestsQueue"),
            where("toEmail", "==", userEmail)
          ))
          : Promise.resolve({ docs: [] })
      ]);

      const queueRelationshipRowsRaw = [...sentAcceptedSnap.docs, ...receivedAcceptedSnap.docs, ...receivedAcceptedByEmailSnap.docs]
        .map((docSnap) => docSnap.data() || {})
        .map((entry) => {
          const isSender = String(entry.fromUid || "") === userId;
          const friendUid = String(isSender ? entry.toUid : entry.fromUid || "");
          const status = String(entry.status || "").trim().toLowerCase();
          const sharedProfileRaw = isSender ? (entry.toProfile || null) : (entry.fromProfile || null);
          const sharedMetricsRaw = sharedProfileRaw?.metrics && typeof sharedProfileRaw.metrics === "object"
            ? sharedProfileRaw.metrics
            : {};
          const sharedProfile = sharedProfileRaw && typeof sharedProfileRaw === "object"
            ? {
              uid: String(sharedProfileRaw.uid || friendUid || ""),
              email: String(sharedProfileRaw.email || (isSender ? entry.toEmail : entry.fromEmail) || "").trim().toLowerCase(),
              username: getNormalizedUsernameIdentity(sharedProfileRaw.username || sharedProfileRaw.name, String(sharedProfileRaw.email || (isSender ? entry.toEmail : entry.fromEmail) || "").trim().toLowerCase()),
              displayName: normalizeDisplayNameValue(sharedProfileRaw.displayName || sharedProfileRaw.name),
              name: String(sharedProfileRaw.name || "").trim(),
              metrics: {
                tasksToday: Number(sharedMetricsRaw.tasksToday) || 0,
                waterToday: Number(sharedMetricsRaw.waterToday) || 0,
                sleepToday: Number(sharedMetricsRaw.sleepToday) || 0,
                moodToday: String(sharedMetricsRaw.moodToday || ""),
                gratitudeToday: Number(sharedMetricsRaw.gratitudeToday) || 0,
                dailyChallengeCompletedToday: Number(sharedMetricsRaw.dailyChallengeCompletedToday) || 0,
                ...(Object.prototype.hasOwnProperty.call(sharedMetricsRaw, "wellnessScoreToday")
                  ? { wellnessScoreToday: Number(sharedMetricsRaw.wellnessScoreToday) || 0 }
                  : {}),
              },
              generatedAtMs: Number(sharedProfileRaw.generatedAtMs) || Date.now()
            }
            : null;
          const updatedAtMs = getOptionalTimestampMs(entry.updatedAt)
            || getOptionalTimestampMs(entry.respondedAt)
            || getOptionalTimestampMs(entry.createdAt)
            || 0;
          return {
            ...entry,
            friendUid,
            status,
            sharedProfile,
            updatedAtMs,
            friendEmail: String(isSender ? entry.toEmail : entry.fromEmail || "").trim().toLowerCase(),
            friendName: String(isSender ? (entry.toName || entry.toEmail || "Friend") : (entry.fromName || entry.fromEmail || "Friend")),
            friendUsername: String(isSender ? (entry.toUsername || "") : (entry.fromUsername || "")).trim(),
            friendDisplayName: String(isSender ? (entry.toDisplayName || "") : (entry.fromDisplayName || "")).trim()
          };
        })
        .filter((entry) => !!entry.friendUid || !!entry.friendEmail);

      const queueRelationshipRows = await Promise.all(queueRelationshipRowsRaw.map(async (entry) => {
        if (entry.friendUid) return entry;
        const friendEmail = String(entry.friendEmail || "").trim().toLowerCase();
        if (!friendEmail) return entry;

        try {
          const directoryRes = await fsGetDoc(doc(db, "userDirectory", friendEmail), 'userDirectory');
          if (!directoryRes.exists) return entry;
          const resolvedUid = String(directoryRes.data?.uid || "").trim();
          if (!resolvedUid) return entry;
          return { ...entry, friendUid: resolvedUid };
        } catch (_) {
          return entry;
        }
      }));

      const latestQueueStatusByFriendUid = new Map();
      queueRelationshipRows.forEach((entry) => {
        const friendUid = String(entry.friendUid || "");
        if (!friendUid) return;
        const existing = latestQueueStatusByFriendUid.get(friendUid);
        if (!existing || Number(entry.updatedAtMs) >= Number(existing.updatedAtMs)) {
          latestQueueStatusByFriendUid.set(friendUid, entry);
        }

        const hasProfile = entry.sharedProfile && typeof entry.sharedProfile === "object";
        if (hasProfile) {
          const existingProfileEntry = latestQueueProfileByFriendUid.get(friendUid);
          const mergedProfile = pickBetterSharedProfile(existingProfileEntry?.sharedProfile || null, entry.sharedProfile);
          if (!existingProfileEntry || mergedProfile !== existingProfileEntry.sharedProfile) {
            latestQueueProfileByFriendUid.set(friendUid, {
              sharedProfile: mergedProfile,
              updatedAtMs: Math.max(
                Number(entry.updatedAtMs || 0),
                Number(existingProfileEntry?.updatedAtMs || 0)
              )
            });
          }
        }
      });

      [...latestQueueStatusByFriendUid.values()].forEach((entry) => {
        if (entry.status === "unfriended") {
          unfriendedFriendUids.add(String(entry.friendUid || ""));
        }
      });

      latestQueueStatusByFriendUid.forEach((entry, friendUid) => {
        if (entry.status !== "unfriended") return;
        friends = friends.filter((friend) => String(friend.friendUid || "").trim() !== friendUid);
        persistedFriendUids.delete(friendUid);
      });

      queueFriends = [...latestQueueStatusByFriendUid.values()]
        .filter((entry) => entry.status === "accepted")
        .map((entry) => ({
          friendUid: String(entry.friendUid || ""),
          friendEmail: String(entry.friendEmail || "").trim().toLowerCase(),
          friendName: String(entry.friendName || "Friend"),
          friendUsername: String(entry.friendUsername || "").trim(),
          friendDisplayName: String(entry.friendDisplayName || "").trim(),
          status: "accepted",
          sharedProfile: pickBetterSharedProfile(
            entry.sharedProfile || null,
            latestQueueProfileByFriendUid.get(String(entry.friendUid || ""))?.sharedProfile || null
          )
        }))
        .filter((entry) => {
          const uid = String(entry.friendUid || "");
          if (!uid) return false;
          return !unfriendedFriendUids.has(uid);
        });
    } catch (_) {
      queueFriends = [];
    }

    // If accepted relationships are visible in queue but missing in persistent friends docs,
    // backfill them so friendships remain after sign-out/sign-in cycles.
    const queueOnlyAccepted = queueFriends.filter((entry) => {
      const uid = String(entry.friendUid || "");
      return !!uid && !persistedFriendUids.has(uid);
    });
    if (queueOnlyAccepted.length) {
      await Promise.all(queueOnlyAccepted.map((entry) => {
        const friendUid = String(entry.friendUid || "").trim();
        if (!friendUid) return Promise.resolve();
        const fallbackName = getFriendDisplayName({
          uid: friendUid,
          email: String(entry.friendEmail || "").trim().toLowerCase(),
          name: String(entry.friendName || "").trim()
        }, "Friend");
        return fsSetDoc(doc(db, "users", userId, "friends", friendUid), {
          friendUid,
          friendEmail: String(entry.friendEmail || "").trim().toLowerCase(),
          friendName: fallbackName,
          friendUsername: getNormalizedUsernameIdentity(entry.friendUsername || fallbackName, entry.friendEmail),
          friendDisplayName: normalizeDisplayNameValue(entry.friendDisplayName || fallbackName) || fallbackName,
          status: "accepted",
          updatedAt: serverTimestamp()
        }, 'friend', { merge: true, silentPermissionDenied: true }).catch(() => {});
      }));
      queueOnlyAccepted.forEach((entry) => {
        const uid = String(entry.friendUid || "").trim();
        if (uid) persistedFriendUids.add(uid);
      });
    }

    // Recovery path: if cross-user friend mirror write failed earlier,
    // reconstruct active friends from accepted request history.
    let historicalAcceptedFriends = [];
    try {
      const [inboxSnap, sentSnap] = await Promise.all([
        getDocs(collection(db, "users", userId, "friendRequests")),
        getDocs(collection(db, "users", userId, "friendRequestsSent"))
      ]);

      const fromInbox = inboxSnap.docs
        .map((docSnap) => ({ id: docSnap.id, ...(docSnap.data() || {}) }))
        .filter((entry) => String(entry.status || "").trim().toLowerCase() === "accepted")
        .map((entry) => ({
          friendUid: String(entry.fromUid || entry.id || "").trim(),
          friendEmail: String(entry.fromEmail || "").trim().toLowerCase(),
          friendName: String(entry.fromName || "").trim(),
          friendUsername: String(entry.fromUsername || "").trim(),
          friendDisplayName: String(entry.fromDisplayName || "").trim(),
          status: "accepted"
        }));

      const fromSent = sentSnap.docs
        .map((docSnap) => ({ id: docSnap.id, ...(docSnap.data() || {}) }))
        .filter((entry) => String(entry.status || "").trim().toLowerCase() === "accepted")
        .map((entry) => ({
          friendUid: String(entry.toUid || "").trim(),
          friendEmail: String(entry.toEmail || "").trim().toLowerCase(),
          friendName: String(entry.toName || "").trim(),
          friendUsername: String(entry.toUsername || "").trim(),
          friendDisplayName: String(entry.toDisplayName || "").trim(),
          status: "accepted"
        }));

      const deduped = new Map();
      [...fromInbox, ...fromSent].forEach((entry) => {
        const friendUid = String(entry.friendUid || "").trim();
        if (!friendUid || unfriendedFriendUids.has(friendUid)) return;
        if (!deduped.has(friendUid)) deduped.set(friendUid, entry);
      });
      historicalAcceptedFriends = [...deduped.values()];
    } catch (_) {
      historicalAcceptedFriends = [];
    }

    const historicalOnlyAccepted = historicalAcceptedFriends.filter((entry) => {
      const uid = String(entry.friendUid || "").trim();
      return !!uid && !persistedFriendUids.has(uid) && !unfriendedFriendUids.has(uid);
    });
    if (historicalOnlyAccepted.length) {
      await Promise.all(historicalOnlyAccepted.map((entry) => {
        const friendUid = String(entry.friendUid || "").trim();
        if (!friendUid) return Promise.resolve();
        const fallbackName = getFriendDisplayName({
          uid: friendUid,
          email: String(entry.friendEmail || "").trim().toLowerCase(),
          name: String(entry.friendName || "").trim()
        }, "Friend");
        return fsSetDoc(doc(db, "users", userId, "friends", friendUid), {
          friendUid,
          friendEmail: String(entry.friendEmail || "").trim().toLowerCase(),
          friendName: fallbackName,
          friendUsername: getNormalizedUsernameIdentity(entry.friendUsername || fallbackName, entry.friendEmail),
          friendDisplayName: normalizeDisplayNameValue(entry.friendDisplayName || fallbackName) || fallbackName,
          status: "accepted",
          updatedAt: serverTimestamp()
        }, 'friend', { merge: true, silentPermissionDenied: true }).catch(() => {});
      }));

      historicalOnlyAccepted.forEach((entry) => {
        const uid = String(entry.friendUid || "").trim();
        if (!uid) return;
        persistedFriendUids.add(uid);
        friends.push({
          friendUid: uid,
          friendEmail: String(entry.friendEmail || "").trim().toLowerCase(),
          friendName: String(entry.friendName || "").trim(),
          friendUsername: String(entry.friendUsername || "").trim(),
          friendDisplayName: String(entry.friendDisplayName || "").trim(),
          status: "accepted"
        });
      });
    }

    const mergedByFriendUid = new Map();
    [...queueFriends, ...friends].forEach((entry) => {
      if (!entry?.friendUid) return;
      const key = String(entry.friendUid);
      const queueProfile = latestQueueProfileByFriendUid.get(key)?.sharedProfile || null;
      const existing = mergedByFriendUid.get(key);
      if (!existing) {
        mergedByFriendUid.set(key, {
          ...entry,
          sharedProfile: pickBetterSharedProfile(entry.sharedProfile || null, queueProfile)
        });
        return;
      }
      mergedByFriendUid.set(key, {
        ...existing,
        ...entry,
        friendEmail: String(entry.friendEmail || existing.friendEmail || ""),
        friendName: String(entry.friendName || existing.friendName || ""),
        friendUsername: String(entry.friendUsername || existing.friendUsername || ""),
        friendDisplayName: String(entry.friendDisplayName || existing.friendDisplayName || ""),
        sharedProfile: pickBetterSharedProfile(
          pickBetterSharedProfile(existing.sharedProfile || null, entry.sharedProfile || null),
          queueProfile
        )
      });
    });
    const mergedFriends = [...mergedByFriendUid.values()];

    if (!mergedFriends.length) {
      friendInsightProfiles = [];
      renderFriendMetricCardInsights();
      renderCurrentFriends([]);
      renderFriendsInsights([], myProfile);
      return;
    }

    const enriched = await Promise.all(mergedFriends.map(async (entry) => {
      let profile = entry.sharedProfile || null;
      const hasLiveWellnessMetric = (candidateProfile) => {
        const metrics = candidateProfile?.metrics;
        return !!metrics
          && typeof metrics === "object"
          && Object.prototype.hasOwnProperty.call(metrics, "wellnessScoreToday");
      };

      // Always check remote social profile and choose the fresher signal source.
      // This prevents stale sharedProfile rows from hiding recent mood updates.
      try {
        const profileRef = doc(db, "users", entry.friendUid, "social", "profile");
        let profileSnap = null;
        try {
          profileSnap = await getDocFromServer(profileRef);
        } catch (_) {
          profileSnap = await getDoc(profileRef).catch(() => null);
        }

        if (profileSnap?.exists && profileSnap.exists()) {
          const remoteProfile = profileSnap.data() || null;
          if (!profile) {
            profile = remoteProfile;
          } else {
            const localHasWellness = hasLiveWellnessMetric(profile);
            const remoteHasWellness = hasLiveWellnessMetric(remoteProfile);
            const localFreshness = Number(profile?.generatedAtMs) || 0;
            const remoteFreshness = Number(remoteProfile?.generatedAtMs) || 0;
            const localSignal = profileSignalScore(profile);
            const remoteSignal = profileSignalScore(remoteProfile);

            if (
              (remoteHasWellness && !localHasWellness)
              || remoteFreshness > localFreshness
              || (remoteFreshness === localFreshness && remoteSignal > localSignal)
            ) {
              profile = remoteProfile;
            }
          }
        }
      } catch (_) {
        // Keep existing shared profile if remote read fails.
      }

      const friendEmail = String(entry.friendEmail || profile?.email || "").trim().toLowerCase();
      const directoryIdentity = await resolveDirectoryIdentityByEmail(friendEmail);
      const resolvedFriendUsername = getNormalizedUsernameIdentity(
        profile?.username || entry.friendUsername || entry.friendName,
        friendEmail
      ) || directoryIdentity.username || "friend";
      const resolvedFriendDisplayName = normalizeDisplayNameValue(profile?.displayName)
        || normalizeDisplayNameValue(entry.friendDisplayName)
        || normalizeDisplayNameValue(profile?.name)
        || normalizeDisplayNameValue(entry.friendName)
        || directoryIdentity.displayName
        || resolvedFriendUsername
        || "Friend";

      if (!profile) {
        profile = {
          uid: entry.friendUid,
          email: friendEmail || entry.friendEmail || "",
          name: resolvedFriendDisplayName,
          username: resolvedFriendUsername,
          displayName: resolvedFriendDisplayName,
          metrics: {
            tasksToday: 0,
            waterToday: 0,
            sleepToday: 0,
            moodToday: "",
            gratitudeToday: 0,
            dailyChallengeCompletedToday: 0,
          }
        };
      } else {
        profile = {
          ...profile,
          email: friendEmail || String(profile.email || "").trim().toLowerCase(),
          name: resolvedFriendDisplayName,
          username: resolvedFriendUsername,
          displayName: resolvedFriendDisplayName
        };
      }

      return {
        ...entry,
        friendUsername: resolvedFriendUsername,
        friendDisplayName: resolvedFriendDisplayName,
        profile
      };
    }));

    renderCurrentFriends(enriched.map((entry) => ({
      friendUid: String(entry.friendUid || entry.profile?.uid || ""),
      friendEmail: String(entry.profile?.email || entry.friendEmail || "").trim().toLowerCase(),
      friendUsername: getNormalizedUsernameIdentity(
        entry.friendUsername || entry.profile?.username || entry.friendName,
        entry.profile?.email || entry.friendEmail
      ),
      friendDisplayName: normalizeDisplayNameValue(entry.friendDisplayName || entry.profile?.displayName || entry.profile?.name || entry.friendName),
      friendName: getFriendDisplayName({
        displayName: entry.profile?.displayName || entry.friendDisplayName,
        uid: entry.profile?.uid || entry.friendUid,
        email: entry.profile?.email || entry.friendEmail,
        name: entry.profile?.name || entry.friendName
      }, "Friend")
    })));

    friendInsightProfiles = enriched.map((entry) => ({
      ...(entry.profile || {}),
      uid: String(entry?.profile?.uid || entry?.friendUid || ""),
      email: String(entry?.profile?.email || entry?.friendEmail || "").trim().toLowerCase(),
      username: getNormalizedUsernameIdentity(entry?.profile?.username || entry?.friendUsername || entry?.profile?.name, entry?.profile?.email || entry?.friendEmail),
      displayName: normalizeDisplayNameValue(entry?.profile?.displayName || entry?.friendDisplayName || entry?.profile?.name),
      name: getFriendDisplayName({
        displayName: entry?.profile?.displayName || entry?.friendDisplayName,
        uid: entry?.profile?.uid || entry?.friendUid,
        email: entry?.profile?.email || entry?.friendEmail,
        name: entry?.profile?.name || entry?.friendName
      }, "Friend")
    }));
    renderFriendMetricCardInsights();
    renderFriendsInsights(enriched, myProfile);
  } catch (err) {
    notifyFirestoreError(err);
  }
}

async function submitAddFriendRequest() {
  if (addFriendSubmitting) return;
  const user = auth.currentUser;
  if (!user) {
    setAddFriendError("Please sign in first.");
    return;
  }

  const targetUsernameInput = String(addFriendEmailInput?.value || "").trim();
  const targetUsernameValidation = validateSignupUsername(targetUsernameInput);
  const targetUsernameKey = normalizeUsernameForDirectoryKey(targetUsernameInput);
  const senderEmail = String(user.email || "").trim().toLowerCase();
  if (!targetUsernameInput) {
    setAddFriendError("Friend username is required.");
    return;
  }
  if (!targetUsernameValidation.ok || !targetUsernameKey) {
    setAddFriendError("Enter a valid username (letters, numbers, underscores, dashes; 1-20 chars).");
    return;
  }

  const knownOwnUsernames = [
    readCachedAccountUsername(user.uid),
    normalizeUsernameForDirectoryKey(accountName?.innerText || ""),
    normalizeUsernameForDirectoryKey(user.displayName || "")
  ].filter(Boolean);
  if (knownOwnUsernames.includes(targetUsernameKey)) {
    setAddFriendError("You cannot send a friend request to yourself.");
    return;
  }

  setAddFriendBusy(true);
  setAddFriendError("");
  try {
    const currentFriendCount = await getActiveFriendCount(user.uid, senderEmail);
    if (currentFriendCount >= MAX_FRIENDS) {
      setAddFriendError(`You can only have ${MAX_FRIENDS} friends. Unfriend someone first to add a new friend.`);
      return;
    }

    let targetUid = "";
    let targetName = "Friend";
    let targetUsername = targetUsernameKey;
    let targetDisplayName = "Friend";
    let targetEmail = "";
    const targetDirectory = await resolveUserDirectoryByUsername(targetUsernameKey, {
      forceRefresh: true,
      preferServer: true
    });
    if (targetDirectory) {
      targetUid = String(targetDirectory.uid || "").trim();
      targetEmail = String(targetDirectory.email || "").trim().toLowerCase();
      targetUsername = targetDirectory.usernameExact
        || getCaseSensitiveUsernameInputValue(targetDirectory.username || targetDirectory.name || targetUsernameKey)
        || targetUsernameKey;
      targetDisplayName = normalizeDisplayNameValue(targetDirectory.displayName)
        || normalizeDisplayNameValue(targetDirectory.name)
        || targetUsername
        || "Friend";
      targetName = targetDisplayName;

      // Best-effort session self-heal: keep alias cache warm for legacy usernames.
      usernameDirectoryCache.set(targetUsernameKey, {
        uid: targetUid,
        email: targetEmail,
        name: targetUsername,
        username: targetUsername,
        displayName: targetDisplayName
      });
    }

    if (!targetUid) {
      setAddFriendError("No account found with this username. Ask them to sign up first.");
      return;
    }

    if (targetUid === user.uid) {
      setAddFriendError("You cannot send a friend request to yourself.");
      return;
    }

    const sentByMeSnap = await fsGetDocs(collection(db, "users", user.uid, "friendRequestsSent"), 'friendRequestsSent');
    let alreadyPendingToEmail = false;
    let activePendingSentCount = 0;
    const sentExpiryUpdates = [];
    const sentStatusSyncUpdates = [];

    const queueStatusByTarget = new Map();
    try {
      const queueSnap = await getDocs(query(collection(db, "friendRequestsQueue"), where("fromUid", "==", user.uid)));
      queueSnap.docs.forEach((docSnap) => {
        const entry = docSnap.data() || {};
        const toUid = String(entry.toUid || "").trim();
        const toEmail = String(entry.toEmail || "").trim().toLowerCase();
        const status = String(entry.status || "").trim().toLowerCase();
        const updatedAtMs = Number(entry.updatedAtMs)
          || Number(entry.createdAtMs)
          || getOptionalTimestampMs(entry.updatedAt)
          || getOptionalTimestampMs(entry.respondedAt)
          || getOptionalTimestampMs(entry.cancelledAt)
          || getOptionalTimestampMs(entry.expiredAt)
          || getOptionalTimestampMs(entry.createdAt)
          || 0;

        const keys = [];
        if (toUid) keys.push(`uid:${toUid}`);
        if (toEmail) keys.push(`email:${toEmail}`);
        keys.forEach((key) => {
          const existing = queueStatusByTarget.get(key);
          if (!existing || updatedAtMs >= Number(existing.updatedAtMs || 0)) {
            queueStatusByTarget.set(key, { status, updatedAtMs });
          }
        });
      });
    } catch (_) {}

    sentByMeSnap.docs.forEach((docSnap) => {
      const data = docSnap.data() || {};
      const pending = String(data.status || "pending") === "pending";
      if (!pending) return;

      const toUid = cleanTextValue(data.toUid);
      const toEmail = cleanLowerTextValue(data.toEmail);
      const queueCandidates = getFriendRequestLookupKeys(toUid, toEmail)
        .map((key) => queueStatusByTarget.get(key) || null)
        .filter(Boolean);
      queueCandidates.sort((a, b) => Number(b?.updatedAtMs || 0) - Number(a?.updatedAtMs || 0));
      const queueStatusEntry = queueCandidates[0] || null;
      const queueStatus = normalizeFriendRequestStatusValue(queueStatusEntry?.status, "");
      const queueStatusUpdatedAtMs = getFriendRequestTimestampMs(queueStatusEntry || {});
      const sentUpdatedAtMs = getFriendRequestTimestampMs(data);
      const terminalQueueStatus = isTerminalFriendRequestStatus(queueStatus);
      if (terminalQueueStatus && queueStatusUpdatedAtMs > 0 && queueStatusUpdatedAtMs >= sentUpdatedAtMs) {
        sentStatusSyncUpdates.push(setDoc(docSnap.ref, {
          status: queueStatus,
          updatedAt: serverTimestamp(),
          updatedAtMs: Date.now()
        }, { merge: true }).catch(() => {}));
        return;
      }

      if (isFriendRequestExpired(data)) {
        sentExpiryUpdates.push(setDoc(docSnap.ref, {
          status: "expired",
          expiredAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedAtMs: Date.now()
        }, { merge: true }).catch(() => {}));
        return;
      }

      activePendingSentCount += 1;
      if (toUid === targetUid || (targetEmail && toEmail === targetEmail)) alreadyPendingToEmail = true;
    });
    await Promise.all([...sentExpiryUpdates, ...sentStatusSyncUpdates]);

    if (activePendingSentCount >= MAX_PENDING_SENT_REQUESTS) {
      setAddFriendError(`You can only have ${MAX_PENDING_SENT_REQUESTS} pending sent requests. Wait for one to be accepted/declined/cancelled/expired first.`);
      return;
    }

    if (alreadyPendingToEmail) {
      setAddFriendError("Request already sent and pending.");
      return;
    }

    if (targetUid) {
      const localUnfriendedRes = await fsGetDoc(doc(db, "users", user.uid, "friendUnfriended", targetUid), 'friendUnfriended').catch(() => ({ exists: false, data: null }));
      const localUnfriendedStatus = String(localUnfriendedRes.data?.status || "").trim().toLowerCase();
      const locallyUnfriended = !!localUnfriendedRes.exists && localUnfriendedStatus === "unfriended";

      const existingFriend = await fsGetDoc(doc(db, "users", user.uid, "friends", targetUid), 'friend');
      if (existingFriend.exists) {
        const existingFriendData = existingFriend.data || {};
        const existingFriendStatus = String(existingFriendData.status || "accepted").trim().toLowerCase();
        const queueStatusByUid = String(queueStatusByTarget.get(`uid:${targetUid}`)?.status || "").trim().toLowerCase();
        const queueStatusByEmail = targetEmail
          ? String(queueStatusByTarget.get(`email:${targetEmail}`)?.status || "").trim().toLowerCase()
          : "";
        const queueStatus = queueStatusByUid || queueStatusByEmail;

        const activeFriendByDoc = existingFriendStatus === "accepted";
        const queueMarkedUnfriended = queueStatus === "unfriended";
        if (activeFriendByDoc && !queueMarkedUnfriended && !locallyUnfriended) {
          await loadFriendsInsights(user.uid);
          closeAddFriendModal(null, true);
          showToast("You are already friends with this account.");
          return;
        }
      }
    }

    if (targetUid) {
      const reverseRequestRes = await fsGetDoc(doc(db, "users", user.uid, "friendRequests", targetUid), 'friendRequest');
      const reverseData = reverseRequestRes.exists ? (reverseRequestRes.data || {}) : null;
      if (reverseData && String(reverseData.status || "") === "pending" && !isFriendRequestExpired(reverseData)) {
        const reverseAction = await openReverseFriendRequestPrompt({
          ...reverseData,
          fromUid: targetUid,
          source: "legacy",
          requestId: targetUid,
          fromEmail: reverseData.fromEmail || targetEmail,
          fromName: reverseData.fromName || targetName
        });
        if (reverseAction === "accept" || reverseAction === "decline") {
          closeAddFriendModal(null, true);
          return;
        }
        return;
      }
      if (reverseData && String(reverseData.status || "") === "pending" && isFriendRequestExpired(reverseData)) {
        await setDoc(doc(db, "users", user.uid, "friendRequests", targetUid), {
          status: "expired",
          expiredAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        }, { merge: true }).catch(() => {});
      }
    }

    if (targetUid) {
      try {
        const senderEmailLower = String(user.email || "").trim().toLowerCase();
        const [reverseQueueByUid, reverseQueueByEmail] = await Promise.all([
          getDocs(query(
            collection(db, "friendRequestsQueue"),
            where("toUid", "==", user.uid)
          )),
          senderEmailLower
            ? getDocs(query(
              collection(db, "friendRequestsQueue"),
              where("toEmail", "==", senderEmailLower)
            ))
            : Promise.resolve({ docs: [] })
        ]);
        const reversePendingEntry = [...reverseQueueByUid.docs, ...reverseQueueByEmail.docs]
          .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
          .find((data) => {
            const fromUidMatches = String(data.fromUid || "") === targetUid;
            const pending = String(data.status || "pending") === "pending" && !isFriendRequestExpired(data);
            return fromUidMatches && pending;
          });
        if (reversePendingEntry) {
          const reverseAction = await openReverseFriendRequestPrompt({
            ...reversePendingEntry,
            fromUid: String(reversePendingEntry.fromUid || targetUid),
            fromEmail: reversePendingEntry.fromEmail || targetEmail,
            fromName: reversePendingEntry.fromName || targetName,
            source: "queue",
            requestId: String(reversePendingEntry.id || "")
          });
          if (reverseAction === "accept" || reverseAction === "decline") {
            closeAddFriendModal(null, true);
            return;
          }
          return;
        }
        const hasReversePending = [...reverseQueueByUid.docs, ...reverseQueueByEmail.docs].some((docSnap) => {
          const data = docSnap.data() || {};
          const fromUidMatches = String(data.fromUid || "") === targetUid;
          const pending = String(data.status || "pending") === "pending" && !isFriendRequestExpired(data);
          return fromUidMatches && pending;
        });
        if (hasReversePending) {
          setAddFriendError("This user has already sent you a request. Open Friend Requests to accept or decline it.");
          return;
        }
      } catch (_) {}
    }

    const resolvedFromUsername = normalizeUsernameForLookup(await resolveUsernameFromDirectoryEmail(senderEmail));
    const fromUsername = resolvedFromUsername
      || getSafeUsernameForAuthenticatedUser(user, accountName?.innerText || "", senderEmail);
    const fromDisplayName = normalizeDisplayNameValue(accountDisplayName?.innerText || "")
      || normalizeDisplayNameValue(user.displayName)
      || fromUsername;
    const fromName = fromDisplayName;
    const fromProfileSnapshot = buildUserSocialProfileSnapshot(user);
    const requestNowMs = Date.now();
    const requestNonce = `${user.uid}_${requestNowMs}_${Math.random().toString(36).slice(2, 8)}`;
    const requestPayload = {
      fromUid: user.uid,
      fromEmail: senderEmail,
      fromName,
      fromUsername,
      fromDisplayName,
      fromProfile: fromProfileSnapshot,
      toUid: targetUid,
      toEmail: targetEmail,
      toName: targetName,
      toUsername: targetUsername,
      toDisplayName: targetDisplayName,
      status: "pending",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdAtMs: requestNowMs,
      updatedAtMs: requestNowMs,
      requestNonce
    };


    const incomingRef = targetUid ? doc(db, "users", targetUid, "friendRequests", user.uid) : null;
    if (incomingRef) {
      try {
        const incomingSnap = await getDoc(incomingRef);
        if (incomingSnap.exists() && String(incomingSnap.data()?.status || "") === "pending") {
          setAddFriendError("Request already sent and pending.");
          return;
        }
      } catch (_) {}
    }

    const sentRequestDocId = targetUid || `email_${targetEmail}`;
    const sentRequestRef = doc(db, "users", user.uid, "friendRequestsSent", sentRequestDocId);

    await setDoc(sentRequestRef, {
      ...requestPayload,
      status: "pending",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdAtMs: requestNowMs,
      updatedAtMs: requestNowMs
    }, { merge: true });

    let deliveredToInbox = false;
    let queuedFallback = false;

    const queueKeys = [];
    if (targetUid) queueKeys.push(targetUid);
    if (targetEmail) queueKeys.push(`email_${encodeURIComponent(targetEmail)}`);
    const uniqueQueueKeys = [...new Set(queueKeys)];
    if (uniqueQueueKeys.length) {
      const queueResults = await Promise.allSettled(uniqueQueueKeys.map((key) => {
        const queueId = `${user.uid}__${key}`;
        return setDoc(doc(db, "friendRequestsQueue", queueId), {
          ...requestPayload,
          queueId,
          delivery: "queued",
          targetKey: key,
          updatedAt: serverTimestamp(),
          updatedAtMs: requestNowMs,
          createdAtMs: requestNowMs
        }, { merge: true });
      }));
      queuedFallback = queueResults.some((result) => result.status === "fulfilled");
    }

    try {
      if (incomingRef) {
        await setDoc(incomingRef, {
          ...requestPayload,
          updatedAtMs: requestNowMs,
          createdAtMs: requestNowMs
        }, { merge: true });
        deliveredToInbox = true;
      }
    } catch (err) {
      const code = String(err?.code || "");
      const permissionDenied = code.includes("permission-denied") || code.includes("unauthenticated");
      if (!permissionDenied) throw err;
    }

    if (!deliveredToInbox && !queuedFallback) {
      await setDoc(sentRequestRef, {
        status: "cancelled",
        cancelledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedAtMs: Date.now(),
        deliveryError: "firestore-rules-blocked"
      }, { merge: true }).catch(() => deleteDoc(sentRequestRef).catch(() => {}));
      setAddFriendError("Friend request was not sent. Firestore rules currently block both receiver delivery and the shared friendRequestsQueue path.");
      await loadSentFriendRequests(user.uid).catch(() => {});
      return;
    }

    closeAddFriendModal(null, true);
    await loadSentFriendRequests(user.uid);
    showToast(deliveredToInbox
      ? "Friend request sent. They will see it in-app on next login."
      : "Friend request queued in-app. They will see it on next login.");
  } catch (err) {
    notifyFirestoreError(err);
    setAddFriendError(
      isFirestorePermissionDeniedError(err)
        ? "Friend lookup is blocked by Firestore rules. Allow signed-in users to read usernameDirectory."
        : (err?.message || "Could not send friend request right now.")
    );
  } finally {
    setAddFriendBusy(false);
  }
}

