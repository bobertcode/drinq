// drinq: look up drinks. Same Supabase project and accounts as traq and jim:
// logins (auth.users) are shared by all apps, each app keeps its own tables in
// its own schema (drinq's: supabase/schema.sql).
// This file: login, the pages and pill menu, Profile and settings.
// The drinks themselves: drinks.js (loaded first; has $, el and icon).

const CONFIG = {
  // Supabase project: Project Settings → API. The publishable key is meant to be
  // public; row level security protects the data.
  supabaseUrl: "https://kkosnacbejakusymsddf.supabase.co",
  supabaseKey: "sb_publishable_F5wIGrXsXhHEfx3zjO41xw_mfX1HTMr",
  // drinq's tables live in their own schema (Supabase → Settings → Data API →
  // Exposed schemas must list it)
  supabaseSchema: "drinq",
  // Usernames and sign-up approval are shared: traq's lists count for all apps
  membersSchema: "traq",
};

// Opened from the iPhone home screen, iOS reports a page that is shorter than
// the screen, which leaves an empty strip at the bottom. Use the real screen
// height there (--app-height in style.css). navigator.standalone is iOS only.
function fitScreen() {
  const short = Math.min(screen.width, screen.height);
  const long = Math.max(screen.width, screen.height);
  // screen.width/height don't turn with the phone; the page's width does.
  // Any other width: a split screen on iPad, which has no such strip
  const height = innerWidth === short ? long : innerWidth === long ? short : 0;
  const root = document.documentElement;
  const homeScreen = navigator.standalone === true && height > 0;
  root.classList.toggle("home-screen", homeScreen);
  if (homeScreen) root.style.setProperty("--app-height", `${height}px`);
  else root.style.removeProperty("--app-height");
}
fitScreen();
addEventListener("resize", fitScreen);

// The apps run on the same site, so the browser storage is shared: drinq's keys
// start with "drinq." to stay apart
const store = {
  get: (key) => {
    try {
      return localStorage.getItem(`drinq.${key}`);
    } catch {
      return null;
    }
  },
  set: (key, value) => {
    try {
      localStorage.setItem(`drinq.${key}`, value);
    } catch {
      // private mode / full: fine, it's only a copy
    }
  },
};

// ---------- Supabase ----------
// No custom storageKey: apps on the same site (bobertcode.github.io/traq, /jim
// and /drinq) then share the saved session, so logging in to one logs in to all.

const sb = window.supabase
  ? window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
      db: { schema: CONFIG.supabaseSchema },
    })
  : null;
const shared = () => sb.schema(CONFIG.membersSchema); // traq's tables

let user = null;
let memberStatus = null; // "approved" | "pending" | "rejected" | null
let username = null; // traq's username, if there is one
let avatarUrl = null; // and traq's profile picture
let members = null; // admins: everyone who signed up; null = not an admin
let authChecked = false;
let authMode = "login"; // "login" | "reset" | "newPassword"

// Missing table / schema not exposed yet: supabase/schema.sql hasn't been run
// (or "drinq" isn't in Exposed schemas)
const notSetUp = (error) =>
  ["42P01", "42703", "42883", "3F000", "PGRST106", "PGRST202", "PGRST204", "PGRST205"].includes(error?.code);

const withData = async (request) => {
  const { data, error } = await request;
  if (error) throw error;
  return data;
};

async function loadMemberStatus() {
  const data = await withData(shared().from("members").select("status").eq("user_id", user.id).maybeSingle());
  memberStatus = data?.status || "pending";
}

async function loadUsername() {
  const data = await withData(shared().from("profiles").select("username, avatar_url").eq("id", user.id).maybeSingle());
  avatarUrl = data?.avatar_url || null;
  username = data?.username || null;
}

async function loadMembers() {
  const admin = await withData(shared().from("admins").select("user_id").eq("user_id", user.id));
  members = admin.length ? await withData(shared().rpc("list_members")) : null;
}

const displayName = () => username || user?.email?.split("@")[0] || "there";

// ---------- Settings ----------
// Kept on this device and in the account (drinq.user_settings), so they follow
// you to other devices.

// The same colours as jim's
const ACCENTS = [
  ["sky", "Sky", "#38bdf8"],
  ["blue", "Blue", "#60a5fa"],
  ["indigo", "Indigo", "#818cf8"],
  ["violet", "Violet", "#a78bfa"],
  ["purple", "Purple", "#c084fc"],
  ["pink", "Pink", "#f472b6"],
  ["rose", "Rose", "#fb7185"],
  ["red", "Red", "#f87171"],
  ["orange", "Orange", "#fb923c"],
  ["amber", "Amber", "#fbbf24"],
  ["yellow", "Yellow", "#facc15"],
  ["lime", "Lime", "#a3e635"],
  ["green", "Green", "#4ade80"],
  ["emerald", "Emerald", "#34d399"],
  ["teal", "Teal", "#2dd4bf"],
  ["cyan", "Cyan", "#22d3ee"],
].map(([id, name, color]) => ({ id, name, color }));

const isAccent = (id) => ACCENTS.some((item) => item.id === id);
let accent = isAccent(store.get("accent")) ? store.get("accent") : "rose";
let measureUnit = store.get("unit") === "oz" ? "oz" : "ml";

function renderSettings() {
  const { name, color } = ACCENTS.find((item) => item.id === accent);
  document.documentElement.style.setProperty("--accent", color);
  $("accentName").textContent = name;
  document.querySelectorAll("#swatches .swatch").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.accent === accent)));
  document.querySelectorAll("#unitSwitch [data-unit]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.unit === measureUnit)));
}

// settings: { accent, unit } (either or both)
function setPreferences(settings, { save = true } = {}) {
  if (isAccent(settings.accent)) accent = settings.accent;
  if (settings.unit === "ml" || settings.unit === "oz") measureUnit = settings.unit;
  store.set("accent", accent);
  store.set("unit", measureUnit);
  renderSettings();
  renderDrink(); // drinks.js: the open drink's measures
  if (save) saveSettings();
}

async function loadSettings() {
  const { data, error } = await sb.from("user_settings").select("settings").eq("user_id", user.id).maybeSingle();
  if (error) {
    if (!notSetUp(error)) console.error(error);
    return;
  }
  if (data?.settings) setPreferences(data.settings, { save: false });
}

async function saveSettings() {
  if (!user || !sb) return;
  const { error } = await sb
    .from("user_settings")
    .upsert({ user_id: user.id, settings: { accent, unit: measureUnit }, updated_at: new Date().toISOString() });
  if (error && !notSetUp(error)) console.error(error);
}

$("swatches").replaceChildren(
  ...ACCENTS.map((item) => {
    const button = el(
      "button",
      { type: "button", className: "swatch" },
      el("span", { className: "swatch-dot", ariaHidden: "true" }),
      el("span", { className: "swatch-name", textContent: item.name }),
    );
    button.dataset.accent = item.id;
    button.style.setProperty("--swatch", item.color);
    button.addEventListener("click", () => {
      setPreferences({ accent: item.id });
      // Let the ring show on the new colour, then close
      setTimeout(() => $("colourDialog").close(), 260);
    });
    return button;
  }),
);

$("openColours").addEventListener("click", () => {
  $("colourDialog").showModal();
  $("swatches").querySelector('[aria-pressed="true"]')?.focus();
});

$("unitSwitch").addEventListener("click", (event) => {
  const button = event.target.closest("[data-unit]");
  if (button) setPreferences({ unit: button.dataset.unit });
});

renderSettings();

// ---------- Auth screen ----------

function setAuthMessage(text) {
  $("authMessage").textContent = text;
}

function render() {
  const locked = !user || authMode === "newPassword";
  document.body.classList.toggle("locked", locked);
  $("authGate").hidden = !locked;
  $("app").hidden = locked;
  $("tabBar").hidden = locked;
  if (locked) document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());

  const ready = locked && authChecked && Boolean(sb);
  $("signInForm").hidden = !ready || authMode !== "login";
  $("resetForm").hidden = !ready || authMode !== "reset";
  $("newPasswordForm").hidden = !ready || authMode !== "newPassword";

  if (locked && authChecked && !sb) {
    setAuthMessage("Could not load the login. Check your connection and reload drinq.");
  }
}

function setAuthMode(mode) {
  authMode = mode;
  setAuthMessage("");
  render();
}

const appUrl = () => location.href.split("#")[0].split("?")[0];

async function withBusy(form, action) {
  const buttons = form.querySelectorAll("button");
  buttons.forEach((button) => (button.disabled = true));
  try {
    await action();
  } finally {
    buttons.forEach((button) => (button.disabled = false));
  }
}

$("signInForm").addEventListener("submit", (event) => {
  event.preventDefault();
  withBusy(event.currentTarget, async () => {
    setAuthMessage("Logging in…");
    const { error } = await sb.auth.signInWithPassword({
      email: $("emailInput").value.trim(),
      password: $("passwordInput").value,
    });
    setAuthMessage(error ? error.message : "");
    if (!error) $("passwordInput").value = "";
  });
});

$("signUpButton").addEventListener("click", () => {
  const form = $("signInForm");
  if (!form.reportValidity()) return;
  withBusy(form, async () => {
    setAuthMessage("Creating account…");
    const { data, error } = await sb.auth.signUp({
      email: $("emailInput").value.trim(),
      password: $("passwordInput").value,
      options: { emailRedirectTo: appUrl() },
    });
    if (error) setAuthMessage(error.message);
    else if (!data.session) setAuthMessage("Check your email and tap the link to finish creating your account.");
    else setAuthMessage("");
  });
});

$("forgotButton").addEventListener("click", () => {
  $("resetEmail").value = $("emailInput").value.trim();
  setAuthMode("reset");
});

$("resetBack").addEventListener("click", () => setAuthMode("login"));

$("resetForm").addEventListener("submit", (event) => {
  event.preventDefault();
  withBusy(event.currentTarget, async () => {
    const { error } = await sb.auth.resetPasswordForEmail($("resetEmail").value.trim(), { redirectTo: appUrl() });
    setAuthMessage(error ? `Could not send the email: ${error.message}` : "Check your email for a link to choose a new password.");
  });
});

$("newPasswordForm").addEventListener("submit", (event) => {
  event.preventDefault();
  withBusy(event.currentTarget, async () => {
    const { error } = await sb.auth.updateUser({ password: $("newPassword").value });
    if (error) {
      setAuthMessage(`Could not change the password: ${error.message}`);
    } else {
      $("newPassword").value = "";
      setAuthMode("login");
      route();
      showToast("Password changed.");
    }
  });
});

$("signOutButton").addEventListener("click", async () => {
  if (!confirm("Log out of drinq? This logs you out of jim and traq on this device too.")) return;
  const { error } = await sb.auth.signOut();
  if (error) showToast(error.message);
});

// ---------- Pages ----------
// The address says what is open, so the phone's back gesture and reloading work:
//   (nothing) = Drinks, #liquor/gin, #drink/negroni (a sheet over the page), #profile

const PAGES = ["drinks", "liquor", "profile"];
let currentPage = null; // "drinks", "liquor/gin" or "profile"
const scrollPositions = {};

function go(hash) {
  history.pushState({ inApp: true }, "", hash);
  route();
}

// Closes a drink or a liquor's page. Opened from a link there's nothing to go
// back to: then to the page underneath.
function goBack() {
  if (history.state?.inApp) {
    history.back();
  } else {
    history.replaceState(null, "", openDrink && currentPage?.startsWith("liquor/") ? `#${currentPage}` : location.pathname);
    route({ back: true });
  }
}

function showPage(page, back) {
  if (page === currentPage) return;
  if (currentPage) scrollPositions[currentPage] = $("app").scrollTop;
  currentPage = page;
  const [name, id] = page.split("/");
  PAGES.forEach((item) => ($(`${item}View`).hidden = item !== name));
  if (name === "liquor") renderLiquor(id); // drinks.js
  if (name === "profile") renderProfile();

  const tabs = [...document.querySelectorAll(".tab")];
  const activeTab = tabs.findIndex((tab) => tab.dataset.view === (name === "profile" ? "profile" : "drinks"));
  tabs.forEach((tab, index) => {
    tab.classList.toggle("active", index === activeTab);
    if (index === activeTab) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  });
  $("tabBar").style.setProperty("--tab-index", String(activeTab));

  $("app").scrollTop = back ? scrollPositions[page] || 0 : 0; // main scrolls, not the page (style.css)
}

async function route({ back = false } = {}) {
  if (!user) return;
  if (location.hash === "#profile") {
    hideDrink();
    showPage("profile", back);
    return;
  }
  if (!currentPage) showPage("drinks", back); // something to see while the drinks load
  await loadDrinks();
  if (!drinks || location.hash === "#profile") return;
  // Read now: it may have changed while loading
  const [kind, id] = location.hash.slice(1).split("/");
  const drink = kind === "drink" ? drinkById(id) : null;
  if (drink) {
    if (currentPage === "profile") showPage("drinks", back);
    showDrink(drink);
    return;
  }
  hideDrink();
  showPage(kind === "liquor" && liquorById(id) ? `liquor/${id}` : "drinks", back);
}

addEventListener("popstate", () => route({ back: true }));

$("tabBar").addEventListener("click", (event) => {
  const tab = event.target.closest(".tab");
  if (!tab) return;
  const target = tab.dataset.view;
  if (target === currentPage) {
    $("app").scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    return;
  }
  history.replaceState(history.state, "", target === "drinks" ? location.pathname : `#${target}`);
  route({ back: true });
});

// Sheets: the X, or a tap beside the sheet
document.querySelectorAll("dialog").forEach((dialog) => {
  dialog.addEventListener("click", (event) => {
    const box = dialog.getBoundingClientRect();
    const outside = event.target === dialog && event.detail > 0 && (event.clientY < box.top || event.clientY > box.bottom || event.clientX < box.left || event.clientX > box.right);
    if (!outside && !event.target.closest("[data-close]")) return;
    if (dialog.id === "drinkDialog") goBack();
    else dialog.close();
  });
});

// ---------- Profile ----------

function avatar() {
  const node = el("span", { className: "avatar", ariaHidden: "true" });
  const letter = () => node.replaceChildren([...displayName()][0].toLocaleUpperCase());
  // Only pictures from our own Supabase project
  if (avatarUrl?.startsWith(`${CONFIG.supabaseUrl}/`)) node.append(el("img", { alt: "", src: avatarUrl, onerror: letter }));
  else letter();
  return node;
}

function renderProfile() {
  if (!user) return;
  $("profileAvatar").replaceChildren(avatar());
  $("profileUsername").textContent = username || "Choose one";
  $("profileName").textContent = displayName();
  $("profileEmail").textContent = user.email || "";
  $("profileNote").hidden = !memberStatus || memberStatus === "approved";
  $("profileNote").textContent =
    memberStatus === "rejected"
      ? "This account wasn't approved. You can still look up every drink."
      : "Your account is waiting for approval. You can already look up every drink.";
  const waiting = members?.filter((member) => member.status === "pending").length;
  $("openSignups").hidden = !members;
  $("signupCount").textContent = waiting ? `${waiting} waiting` : "None waiting";
  checkConnection();
}

// Shows that the app really talks to Supabase, and how fast
async function checkConnection() {
  const label = $("connection");
  const started = performance.now();
  const { error } = await sb.auth.getUser();
  const ms = Math.round(performance.now() - started);
  label.classList.toggle("ok", !error);
  label.classList.toggle("bad", Boolean(error));
  label.textContent = error ? `Supabase: ${error.message}` : `Connected to Supabase · ${ms} ms`;
}

// ---------- Your username ----------

$("openUsername").addEventListener("click", () => {
  $("usernameInput").value = username || "";
  $("usernameError").textContent = "";
  $("usernameDialog").showModal();
});

$("usernameForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = $("usernameInput").value.trim();
  const problem = $("usernameError");
  if (!/^[A-Za-z0-9_.-]{2,24}$/.test(name)) {
    problem.textContent = "Use 2 to 24 letters, numbers, dots, dashes or underscores, without spaces.";
    return;
  }
  withBusy(event.currentTarget, async () => {
    const { error } = await shared().from("profiles").upsert({ id: user.id, username: name, updated_at: new Date().toISOString() });
    if (error) {
      console.error(error);
      problem.textContent = error.code === "23505" ? "That username is taken." : `Could not save it: ${error.message}`;
      return;
    }
    username = name;
    $("usernameDialog").close();
    renderProfile();
    showToast("Username saved.");
  });
});

// ---------- Sign-ups (admins) ----------

const MEMBER_STATUS = { pending: "Waiting", approved: "Approved", rejected: "No access" };

$("openSignups").addEventListener("click", () => {
  renderSignups();
  $("signupsDialog").showModal();
  refreshSignups();
});

async function refreshSignups() {
  try {
    await loadMembers();
    renderSignups();
    renderProfile();
  } catch (error) {
    console.error(error);
    showToast("Could not load the sign-ups.");
  }
}

function renderSignups() {
  const change = (member, status, message) => async () => {
    const { error } = await shared().rpc("set_member_status", { target: member.user_id, new_status: status });
    if (error) console.error(error);
    showToast(error ? "Could not change that." : message);
    await refreshSignups();
  };
  const pill = (text, onclick, strong = false) => el("button", { type: "button", className: strong ? "pill strong" : "pill", textContent: text, onclick });
  $("signupList").replaceChildren(
    ...(members || []).map((member) => {
      const name = member.username || member.email || "Unknown";
      const date = new Date(member.requested_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
      const buttons = [];
      if (member.status !== "approved") buttons.push(pill("Approve", change(member, "approved", `${name} is approved.`), true));
      if (member.status === "pending") buttons.push(pill("Decline", change(member, "rejected", `${name} was declined.`)));
      if (member.status === "approved" && member.user_id !== user.id) {
        const remove = change(member, "rejected", `${name} has no access any more.`);
        buttons.push(pill("Remove access", () => confirm(`Remove ${name}'s access to drinq, jim and traq?`) && remove()));
      }
      return el(
        "div",
        { className: "signup-row" },
        el(
          "div",
          { className: "signup-text" },
          el("strong", { textContent: member.user_id === user.id ? `${name} (you)` : name }),
          member.username ? el("span", { className: "muted small", textContent: member.email || "" }) : null,
          el("span", { className: "muted small", textContent: `${MEMBER_STATUS[member.status] || member.status} · signed up ${date}` }),
        ),
        buttons.length ? el("div", { className: "pills" }, ...buttons) : null,
      );
    }),
  );
}

// ---------- Version history (Profile → Version history) ----------
// data/changelog.json: [{ version, date, changes: [...] }], newest first.
// Each release adds its version (scripts/release.ps1).

let changelogRequest = null;

function versionEntry(entry, latest) {
  const date = entry.date ? new Date(`${entry.date}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
  return el(
    "div",
    { className: "version-entry" },
    el(
      "div",
      { className: "version-head" },
      el("span", { className: "version-name", textContent: entry.version === "unreleased" ? "Coming next" : entry.version }),
      latest && el("span", { className: "version-latest", textContent: "Latest" }),
      el("span", { className: "muted version-date", textContent: date }),
    ),
    el("ul", { className: "version-changes" }, ...(entry.changes?.length ? entry.changes : ["Small fixes"]).map((text) => el("li", { textContent: text }))),
  );
}

function renderVersionHistory() {
  changelogRequest ||= fetch("./data/changelog.json", { cache: "no-cache" })
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
    .then((entries) => {
      const firstReleased = entries.findIndex((entry) => entry.version !== "unreleased");
      $("versionList").replaceChildren(...entries.map((entry, index) => versionEntry(entry, index === firstReleased)));
    })
    .catch((error) => {
      console.error("Could not load the version history:", error);
      $("versionList").textContent = "Could not load the version history.";
      changelogRequest = null; // try again next time
    });
}

$("openVersions").addEventListener("click", () => {
  renderVersionHistory();
  $("versionDialog").showModal();
  $("versionDialog").scrollTop = 0;
});

// ---------- Toast ----------

let toastTimer;
function showToast(text) {
  const toast = $("toast");
  toast.textContent = text;
  clearTimeout(toastTimer);
  // Shown again, so it's above a sheet that opened since
  if (toast.matches(":popover-open")) toast.hidePopover();
  toast.showPopover();
  toastTimer = setTimeout(() => toast.hidePopover(), 2600);
}

// ---------- Start ----------

const RUNNING_VERSION = new URL(document.currentScript?.src || location.href).searchParams.get("v") || "";
$("appVersion").textContent = /^\d+\.\d+\.\d+$/.test(RUNNING_VERSION) ? `v${RUNNING_VERSION}` : "";

let sessionUserId = null; // the account the data below was loaded for

async function onSession(session) {
  user = session?.user || null;
  if (!user) {
    memberStatus = username = avatarUrl = members = sessionUserId = null;
    currentPage = null;
    render();
    return;
  }
  render();

  // Token refreshes also land here: load the account's data only once
  if (sessionUserId === user.id) return;
  sessionUserId = user.id;
  route();
  const results = await Promise.allSettled([loadMemberStatus(), loadUsername(), loadSettings(), loadMembers()]);
  results.filter((result) => result.status === "rejected").forEach((result) => console.error(result.reason));
  if (currentPage === "profile") renderProfile();
}

if (sb) {
  // Runs once with the saved session (INITIAL_SESSION), then on every change.
  // Supabase calls must not be awaited inside this callback, hence setTimeout.
  sb.auth.onAuthStateChange((event, session) => {
    authChecked = true;
    if (event === "PASSWORD_RECOVERY") authMode = "newPassword";
    setTimeout(() => onSession(session), 0);
  });
} else {
  authChecked = true;
  render();
}
