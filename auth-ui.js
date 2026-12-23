(() => {
  const dialog = document.getElementById("authDialog");
  const openButton = document.getElementById("accountButton");
  if (!dialog || !openButton) return;

  const $ = id => document.getElementById(id);
  const form = $("authForm");
  const email = $("authEmail");
  const password = $("authPassword");
  const message = $("authMessage");
  const loginTab = $("authLoginTab");
  const signupTab = $("authSignupTab");
  const signedOut = $("authSignedOut");
  const signedIn = $("authSignedIn");
  const accountEmail = $("authAccountEmail");
  let mode = "login";

  function showMessage(text, isError = false) {
    message.textContent = text;
    message.classList.toggle("error", isError);
  }
  function setMode(nextMode) {
    mode = nextMode;
    const signup = mode === "signup";
    loginTab.classList.toggle("active", !signup);
    signupTab.classList.toggle("active", signup);
    $("authTitle").textContent = signup ? "Create your account" : "Welcome back";
    $("authSubmit").textContent = signup ? "Create account" : "Sign in";
    $("authPasswordHint").textContent = signup
      ? "Use at least 12 characters. Your password is handled by the authentication service."
      : "Use your platform account password.";
    password.autocomplete = signup ? "new-password" : "current-password";
    password.minLength = signup ? 12 : 1;
    showMessage("");
  }
  async function refreshAccount() {
    try {
      const response = await fetch("/api/v1/auth/me", { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) {
        openButton.textContent = "Sign in";
        signedOut.hidden = false;
        signedIn.hidden = true;
        return null;
      }
      const result = await response.json();
      if (!result.account?.emailVerified) throw new Error("Account not verified");
      openButton.textContent = "Account";
      accountEmail.textContent = "Signed in as " + result.account.email;
      signedOut.hidden = true;
      signedIn.hidden = false;
      return result.account;
    } catch {
      openButton.textContent = "Sign in";
      signedOut.hidden = false;
      signedIn.hidden = true;
      return null;
    }
  }

  openButton.addEventListener("click", async () => {
    await refreshAccount();
    if (!dialog.open) dialog.showModal();
  });
  $("authClose").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", event => {
    if (event.target === dialog) dialog.close();
  });
  loginTab.addEventListener("click", () => setMode("login"));
  signupTab.addEventListener("click", () => setMode("signup"));
  $("authGoogle").addEventListener("click", () => {
    window.location.assign("/api/v1/auth/google");
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const endpoint = mode === "signup" ? "/api/v1/auth/signup" : "/api/v1/auth/login";
    const submit = $("authSubmit");
    submit.disabled = true;
    submit.textContent = mode === "signup" ? "Creating account…" : "Signing in…";
    showMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.value.trim(), password: password.value })
      });
      const result = await response.json().catch(() => ({}));
      if (mode === "signup" && response.status === 202) {
        password.value = "";
        showMessage(result.message || "Check your inbox for a verification link. You must verify your email before signing in.");
      } else if (!response.ok) {
        showMessage(result.error?.message || "We couldn't complete that request. Please try again.", true);
      } else {
        password.value = "";
        await refreshAccount();
        showMessage("You're signed in.");
        window.setTimeout(() => dialog.close(), 500);
      }
    } catch {
      showMessage("The account service is temporarily unavailable. Please try again.", true);
    } finally {
      submit.disabled = false;
      submit.textContent = mode === "signup" ? "Create account" : "Sign in";
    }
  });

  $("authLogout").addEventListener("click", async () => {
    try {
      const response = await fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" });
      if (!response.ok) throw new Error("Sign out failed");
      await refreshAccount();
      setMode("login");
      showMessage("You have been signed out.");
    } catch {
      showMessage("We couldn't sign you out. Please try again.", true);
    }
  });

  const params = new URLSearchParams(window.location.search);
  const authResult = params.get("auth");
  if (authResult === "verified" || authResult === "google") {
    window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
    dialog.showModal();
  }
  refreshAccount().then(account => {
    if (!account) return;
    if (authResult === "verified") accountEmail.textContent = "Email verified. Signed in as " + account.email;
    if (authResult === "google") accountEmail.textContent = "Signed in with Google as " + account.email;
  });
})();
