const filters = [
  { id: "all", label: "All hosts" },
  { id: "local", label: "Local", kind: "host" },
  { id: "web", label: "shumi-web", kind: "project" },
  { id: "build", label: "Build server", kind: "host", remote: true },
  { id: "release", label: "release-tools", kind: "project" },
];

const sessions = [
  {
    id: "search", title: "Fix search tests", provider: "Codex", status: "Ready", tone: "ready",
    host: "local", project: "web", branch: "main", memory: "a3f2",
    prompt: "Add a regression test for search when a project has no sessions.",
    reply: "The new regression test covers the empty-project case.",
    linkedReply: {
      author: "Claude Code",
      text: "The empty state is clear and the normal results path still passes.",
    },
  },
  {
    id: "review", title: "Review release", provider: "Codex", status: "Needs input", tone: "input",
    host: "build", project: "release", branch: "release-notes", cloud: true,
    prompt: "Check the release notes against the changes in the archive.",
    reply: "The archive matches the notes. Should the installation section include a separate example for macOS?",
  },
  {
    id: "docs", title: "Update install docs", provider: "Claude Code", status: "Unread", tone: "unread",
    host: "local", project: "web", branch: "docs/install",
    prompt: "Clarify where the plugins directory belongs after extraction.",
    reply: "I updated the install guide to show the executable and plugins directory side by side.",
  },
  {
    id: "archive", title: "Check archive contents", provider: "Claude Code", status: "Working", tone: "working",
    host: "build", project: "release", branch: "main", memory: "a3f2",
    prompt: "List the files we expect in the release archive.",
    reply: "I’m checking the executable, license notices, and bundled plugins against the release manifest.",
  },
];

const demo = document.querySelector("#demo");
const hosts = document.querySelector("#host-list");
const sessionList = document.querySelector("#session-list");
const count = document.querySelector("#session-count");
const conversation = document.querySelector("#conversation");
const inbox = document.querySelector("#inbox-dialog");
const inboxList = document.querySelector("#inbox-list");
const openHandoff = document.querySelector("#open-handoff");

let activeSession = sessions[0].id;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function row(id, className) {
  const button = element("button", `list-row ${className}`);
  button.type = "button";
  button.dataset.id = id;
  return button;
}

function statusLabel(session) {
  return element("span", `status status-${session.tone}`, session.status);
}

function providerLabel(session) {
  const provider = session.linkedReply ? `${session.provider} + ${session.linkedReply.author}` : session.provider;
  return element("span", "provider", provider);
}

function sessionRow(session) {
  const button = row(session.id, "session-row");
  const meta = element("span", "session-meta");
  meta.append(statusLabel(session), providerLabel(session));
  button.append(element("span", "row-title", session.title), meta);
  if (session.memory) {
    const badge = element("span", "glyph-badge", "⧉");
    badge.title = `Linked session group ${session.memory}`;
    meta.append(badge);
  }
  if (session.cloud) {
    const cloud = element("span", "cloud-icon");
    cloud.setAttribute("role", "img");
    cloud.setAttribute("aria-label", "Collaboration on (Beta)");
    cloud.title = "Collaboration on (Beta)";
    meta.append(cloud);
  }
  return button;
}

function filterRow(filter) {
  const button = row(filter.id, `filter-row filter-${filter.kind || "all"}`);
  const icon = element("span", "filter-icon", filter.kind === "project" ? "└" : "▦");
  icon.setAttribute("aria-hidden", "true");
  button.append(icon, element("span", "", filter.label));
  if (filter.remote) button.append(element("span", "ssh-tag", "SSH"));
  return button;
}

function setSelection(list, activeId) {
  for (const button of list.querySelectorAll("button[data-id]")) {
    const selected = button.dataset.id === activeId;
    button.setAttribute("aria-pressed", String(selected));
    button.tabIndex = selected ? 0 : -1;
  }
}

function label(id) {
  return filters.find(filter => filter.id === id).label;
}

function message(author, text) {
  const block = element("div", "message");
  block.append(element("p", "message-author", author), element("p", "", text));
  return block;
}

function selectSession(id) {
  activeSession = id;
  setSelection(sessionList, id);

  const session = sessions.find(item => item.id === id);
  const header = element("div", "conversation-header");
  const meta = element("div", "conversation-meta");
  meta.append(statusLabel(session), providerLabel(session));
  header.append(
    element("h4", "", session.title),
    element("p", "", `${label(session.host)} / ${label(session.project)} · ${session.branch}`),
    meta,
  );

  const messages = element("div", "messages");
  messages.append(message("You", session.prompt), message(session.provider, session.reply));
  if (session.linkedReply) {
    const linkedMessage = message(session.linkedReply.author, session.linkedReply.text);
    linkedMessage.classList.add("message-claude");
    messages.append(linkedMessage);
  }
  conversation.replaceChildren(header, messages);
  openHandoff.hidden = !session.linkedReply;
}

function selectFilter(id, preferredSession = activeSession) {
  setSelection(hosts, id);

  const visible = sessions.filter(session => id === "all" || session.host === id || session.project === id);
  sessionList.replaceChildren(...visible.map(sessionRow));
  count.textContent = visible.length;
  selectSession(visible.find(session => session.id === preferredSession)?.id ?? visible[0].id);
}

function wireList(list, select, activateOnMove = true) {
  function getRow(event) {
    const button = event.target.closest("button[data-id]");
    return button?.parentElement === list ? button : null;
  }

  list.addEventListener("click", event => {
    const button = getRow(event);
    if (button) select(button.dataset.id);
  });

  list.addEventListener("keydown", event => {
    const directions = { ArrowDown: 1, ArrowUp: -1, j: 1, k: -1 };
    const direction = directions[event.key];
    const button = getRow(event);
    if (!button || !direction || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    event.preventDefault();
    const rows = [...list.querySelectorAll("button[data-id]")];
    const index = Math.max(0, Math.min(rows.length - 1, rows.indexOf(button) + direction));
    const next = rows[index];
    if (next === button) return;
    if (activateOnMove) select(next.dataset.id);
    next.focus();
  });
}

hosts.replaceChildren(...filters.map(filterRow));
selectFilter("all");
wireList(hosts, selectFilter);
wireList(sessionList, selectSession);

inboxList.replaceChildren(...sessions.filter(session => ["input", "unread"].includes(session.tone)).map(sessionRow));
wireList(inboxList, id => {
  inbox.close();
  selectFilter("all", id);
  sessionList.querySelector('[aria-pressed="true"]').focus();
}, false);

const shortcuts = new Map([
  ["i", [document.querySelector("#open-inbox"), inbox]],
  ["t", [document.querySelector("#open-tasks"), document.querySelector("#tasks-dialog")]],
  ["w", [document.querySelector("#open-memory"), document.querySelector("#memory-dialog")]],
  ["l", [document.querySelector("#open-collab"), document.querySelector("#collab-dialog")]],
  ["s", [openHandoff, document.querySelector("#handoff-dialog")]],
  ["?", [document.querySelector("#open-help"), document.querySelector("#help-dialog")]],
]);

for (const [button, dialog] of shortcuts.values()) {
  button.addEventListener("click", () => dialog.showModal());
}

demo.addEventListener("keydown", event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  const shortcut = shortcuts.get(event.key.toLowerCase());
  if (!shortcut || shortcut[0].hidden) return;
  event.preventDefault();
  shortcut[1].showModal();
});

document.querySelector("#demo-actions").hidden = false;
document.querySelector("#keyboard-hints").hidden = false;

const copy = document.querySelector("#copy-command");
const command = document.querySelector("#install-command");
const feedback = document.querySelector("#copy-feedback");
copy.hidden = false;

copy.addEventListener("click", async () => {
  feedback.textContent = "";
  feedback.classList.add("sr-only");
  try {
    await navigator.clipboard.writeText(command.textContent);
    copy.textContent = "Copied";
    feedback.textContent = "Install command copied.";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(command);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    copy.textContent = "Selected";
    feedback.classList.remove("sr-only");
    feedback.textContent = "Command selected. Use your usual copy shortcut.";
  }
});
