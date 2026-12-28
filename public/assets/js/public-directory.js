const byId = (id) => document.getElementById(id);
const query = byId("directory-query"),
  province = byId("directory-province"),
  university = byId("directory-university"),
  route = byId("directory-route");
const cardGrid = byId("directory-cards"),
  status = byId("directory-status"),
  more = byId("directory-more"),
  retry = byId("directory-retry");
const modes = [...document.querySelectorAll('input[name="directory-mode"]')];
let universities = [],
  references = [],
  limit = 12,
  requestVersion = 0,
  sharedReferenceKey = null;
const shortlist = new Map();
const norm = (value) =>
  String(value ?? "")
    .toLocaleLowerCase("en-ZA")
    .trim();
const cmp = (a, b) => a.localeCompare(b, "en-ZA");

const element = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
function safeLink(label, value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const link = element("a", label, "directory-link");
    link.href = url.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  } catch {
    return null;
  }
}
function option(value, label) {
  const node = element("option", label);
  node.value = value;
  return node;
}
const currentMode = () => modes.find((x) => x.checked)?.value || "universities";
function matchesProvince(u) {
  return (
    !province.value || u.locations.some((l) => l.province === province.value)
  );
}
function matchingText(u) {
  return norm(
    [
      u.name,
      u.shortName,
      ...u.cities,
      ...u.locations.map((l) => l.province),
    ].join(" "),
  );
}

function createUniversityCard(u) {
  const card = element("article", null, "directory-card");
  card.append(
    element("p", u.shortName || "University profile", "directory-card-kicker"),
    element("h2", u.name),
  );
  const locationText = u.locations.length
    ? u.locations.map((l) => l.city + " · " + l.province).join(" / ")
    : "Check university website for campus locations.";
  card.append(element("p", locationText, "directory-location"));
  const count = references.filter((r) => r.universityId === u.id).length;
  card.append(
    element(
      "p",
      count + " bundled programme reference" + (count === 1 ? "" : "s"),
      "directory-count",
    ),
  );
  const actions = element("div", null, "directory-actions");
  const button = element("button", "View programme references", "secondary");
  button.type = "button";
  button.addEventListener("click", () => {
    clearSharedReference();
    modes.find((mode) => mode.value === "programmes").checked = true;
    university.value = u.id;
    query.value = "";
    province.value = "";
    route.value = "";
    limit = 12;
    render();
    query.focus();
  });
  actions.append(button);
  appendUniversityLinks(actions, u);
  card.append(actions);
  return card;
}
function referenceKey(ref) {
  return ref.universityId + "|" + (ref.programmeCode || ref.qualification);
}
function referenceHref(ref) {
  // Only public catalogue reference identifiers enter the fragment. Search
  // text, academic marks, account IDs and other personal data never do.
  return (
    "/universities.html#programme=" + encodeURIComponent(referenceKey(ref))
  );
}
function clearSharedReference() {
  sharedReferenceKey = null;
  if (location.hash.startsWith("#programme="))
    history.replaceState(null, "", location.pathname + location.search);
}
function readSharedReference() {
  const hash = location.hash;
  sharedReferenceKey = null;
  if (!hash.startsWith("#programme=")) return;
  let key;
  try {
    key = decodeURIComponent(hash.slice("#programme=".length));
  } catch {
    return;
  }
  // Unknown, malformed or retired references do not become catalogue entries.
  const match = references.find((ref) => referenceKey(ref) === key);
  if (!match) return;
  sharedReferenceKey = key;
  modes.find((mode) => mode.value === "programmes").checked = true;
  university.value = match.universityId;
  query.value = "";
  province.value = "";
  route.value = "";
  limit = 12;
}
function evidenceText(ref) {
  if (ref.referenceBasis === "official_programme_page")
    return "Official programme page · intake unconfirmed";
  if (ref.referenceBasis === "project_configured")
    return "Planning reference · project-configured";
  return ref.sourceAcademicYear
    ? "Planning reference · " + ref.sourceAcademicYear + " source"
    : "Planning reference · source year not confirmed";
}
function routeText(ref) {
  return ref.entryRoute === "tertiary_progression"
    ? "Tertiary progression · no NSC APS"
    : "NSC school-leaver route";
}
function programmeFacts(ref) {
  const fields = [];
  if (ref.programmeCode) fields.push(["Programme code", ref.programmeCode]);
  if (ref.nqfLevel) fields.push(["Qualification level", "NQF " + ref.nqfLevel]);
  if (ref.credits) fields.push(["Credits", String(ref.credits)]);
  if (ref.durationYears)
    fields.push([
      "Published duration",
      ref.durationYears + (ref.durationYears === 1 ? " year" : " years"),
    ]);
  if (ref.deliveryCampus)
    fields.push(["Published delivery site", ref.deliveryCampus]);
  if (ref.sourceCheckedDate)
    fields.push(["Programme page checked", ref.sourceCheckedDate]);
  return fields;
}
function appendFacts(card, ref) {
  const facts = programmeFacts(ref);
  if (!facts.length) return;
  const list = element("dl", null, "directory-facts");
  for (const [name, value] of facts)
    list.append(element("dt", name), element("dd", value));
  card.append(list);
}
function appendUniversityLinks(actions, u, alreadyLinked = null) {
  const evidence = u.applicationInformationEvidence;
  const label =
    evidence === "homepage_application_link"
      ? "Find Apply on the official homepage"
      : evidence === "indexed_official_page"
        ? "Official application information (indexed page)"
        : "Official application information";
  const application = safeLink(label, u.applicationInformation);
  if (application && application.href !== alreadyLinked)
    actions.append(application);
  const site = safeLink("Official university website", u.website);
  if (site && site.href !== application?.href && site.href !== alreadyLinked)
    actions.append(site);
  const guide = u.earlierApplicationGuide;
  if (guide) {
    const olderGuide = safeLink(
      "Earlier official " + guide.year + " application guide (PDF)",
      guide.url,
    );
    if (olderGuide) {
      actions.append(
        olderGuide,
        element(
          "p",
          guide.scope +
            ". Earlier reference only; verify the current application process and dates with the university.",
          "directory-note",
        ),
      );
    }
  }
  if (evidence === "official_page_unconfirmed")
    actions.append(
      element(
        "p",
        "Dedicated application page not independently confirmed; start with the university website.",
        "directory-note",
      ),
    );
  else if (evidence === "indexed_official_page")
    actions.append(
      element(
        "p",
        "Official page located in search; verify that the link and current instructions are available.",
        "directory-note",
      ),
    );
}
function sourceActions(ref, u) {
  const actions = element("div", null, "directory-actions");
  const source = safeLink(
    ref.referenceBasis === "official_programme_page"
      ? "Official programme information"
      : "Linked earlier source",
    ref.source,
  );
  if (source) actions.append(source);
  appendUniversityLinks(actions, u, source?.href);
  const share = element("a", "Open shareable reference", "directory-link");
  share.href = referenceHref(ref);
  share.setAttribute(
    "aria-label",
    "Open shareable reference — " + ref.qualification,
  );
  actions.append(share);
  return actions;
}
function focusShortlist() {
  const heading = byId("directory-plan-title");
  heading.focus({ preventScroll: true });
  byId("directory-plan").scrollIntoView({
    block: "start",
    behavior: "instant",
  });
}
function setShortlistButton(button, ref) {
  const selected = shortlist.has(referenceKey(ref));
  button.textContent = selected
    ? "Remove from shortlist"
    : shortlist.size >= 3
      ? "Shortlist full — review options"
      : "Add to shortlist";
  button.setAttribute(
    "aria-label",
    button.textContent + " — " + ref.qualification,
  );
  button.setAttribute("aria-pressed", String(selected));
  const jump = button.parentElement?.querySelector(".directory-shortlist-jump");
  if (jump) {
    jump.hidden = !selected;
    jump.textContent = "View shortlist (" + shortlist.size + " of 3)";
  }
}
function refreshShortlistButtons() {
  cardGrid.querySelectorAll("button[data-shortlist-key]").forEach((button) => {
    const ref = references.find(
      (r) => referenceKey(r) === button.dataset.shortlistKey,
    );
    if (ref) setShortlistButton(button, ref);
  });
}
function toggleShortlist(ref, u, button) {
  const key = referenceKey(ref);
  if (shortlist.has(key)) shortlist.delete(key);
  else if (shortlist.size >= 3) {
    byId("directory-plan-status").textContent =
      "You have selected three programmes. Remove one before adding another.";
    focusShortlist();
    return;
  } else shortlist.set(key, { ref, u });
  if (button) setShortlistButton(button, ref);
  renderShortlist();
  refreshShortlistButtons();
}
function renderShortlist() {
  const plan = byId("directory-plan"),
    cards = byId("directory-plan-cards");
  plan.hidden = currentMode() !== "programmes" && !shortlist.size;
  byId("directory-plan-status").textContent = shortlist.size
    ? shortlist.size +
      " of 3 programmes selected. " +
      (shortlist.size < 2
        ? "Add one more to compare."
        : "Review the sources and verify the current intake.")
    : "No programmes selected. Add a programme below to start.";
  byId("directory-plan-clear").disabled = !shortlist.size;
  byId("directory-download").disabled = !shortlist.size;
  cards.replaceChildren(
    ...[...shortlist.values()].map(({ ref, u }) => {
      const card = element("article", null, "directory-plan-card");
      card.append(
        element("p", u.shortName || u.name, "directory-card-kicker"),
        element("h3", ref.qualification),
        element("p", routeText(ref), "directory-location"),
        element("p", evidenceText(ref), "directory-evidence"),
      );
      appendFacts(card, ref);
      card.append(
        element(
          "p",
          ref.summary ||
            "Check programme-specific requirements, campus and study mode with the university.",
          "directory-note",
        ),
      );
      const actions = sourceActions(ref, u);
      const remove = element("button", "Remove from shortlist", "secondary");
      remove.type = "button";
      remove.setAttribute(
        "aria-label",
        "Remove from shortlist — " + ref.qualification,
      );
      remove.addEventListener("click", () => {
        toggleShortlist(ref, u);
        if (shortlist.size) byId("directory-plan-clear").focus();
        else query.focus();
      });
      actions.prepend(remove);
      card.append(actions);
      return card;
    }),
  );
}
function createProgrammeCard(ref, u) {
  const card = element("article", null, "directory-card");
  card.append(
    element("p", u.shortName || u.name, "directory-card-kicker"),
    element("h2", ref.qualification),
    element("p", u.name, "directory-location"),
    element("span", evidenceText(ref), "directory-evidence"),
    element("p", routeText(ref), "directory-location"),
  );
  appendFacts(card, ref);
  card.append(
    element(
      "p",
      ref.summary ||
        "Confirm that this programme is offered for your intake, and check current requirements directly with the university.",
      "directory-note",
    ),
  );
  const actions = sourceActions(ref, u);
  const button = element("button", null, "secondary");
  button.type = "button";
  button.dataset.shortlistKey = referenceKey(ref);
  const jump = element(
    "button",
    "View shortlist",
    "secondary directory-shortlist-jump",
  );
  jump.type = "button";
  jump.hidden = true;
  jump.addEventListener("click", focusShortlist);
  button.addEventListener("click", () => toggleShortlist(ref, u, button));
  actions.prepend(button, jump);
  setShortlistButton(button, ref);
  card.append(actions);
  return card;
}
function downloadShortlist() {
  const lines = [
    "VARSITY VAULT — PUBLIC PROGRAMME PLANNING CHECKLIST",
    "Not an admission result or submission. Confirm the intended intake directly with each university.",
    "No personal academic results or identities are included.",
    "",
  ];
  for (const { ref, u } of shortlist.values()) {
    lines.push(
      ref.qualification + " — " + u.name,
      routeText(ref),
      evidenceText(ref),
      ...programmeFacts(ref).map(([name, value]) => name + ": " + value),
    );
    lines.push(
      "Varsity Vault public reference: " +
        new URL(referenceHref(ref), location.origin).href,
    );
    if (ref.source) lines.push("Programme source: " + ref.source);
    if (u.applicationInformation)
      lines.push(
        "Application information: " + u.applicationInformation,
        "Link evidence: " +
          (u.applicationInformationEvidence === "opened_official_page"
            ? "official page retrieved"
            : u.applicationInformationEvidence === "indexed_official_page"
              ? "official indexed page — check availability"
              : "official homepage Apply link") +
          " (checked " +
          u.applicationInformationChecked +
          ")",
      );
    if (u.earlierApplicationGuide) {
      const guide = u.earlierApplicationGuide;
      lines.push(
        "Earlier official application guide (" + guide.year + "): " + guide.url,
        guide.scope +
          ". Verify the current instructions and dates; this guide is not the current portal.",
      );
    }
    if (u.website) lines.push("Official university: " + u.website);
    lines.push(
      "[ ] Confirm current intake, entry conditions and application deadline.",
      "[ ] Confirm delivery site, study mode, required documents and official submission portal.",
      "[ ] Ask the university about funding and any additional selection steps.",
      "",
    );
  }
  const url = URL.createObjectURL(
    new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }),
  );
  const link = element("a");
  link.href = url;
  link.download = "varsity-vault-programme-checklist.txt";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function render() {
  const mode = currentMode(),
    q = norm(query.value),
    queryTokens = q.split(/\s+/).filter(Boolean);
  byId("directory-university-label").hidden = mode !== "programmes";
  byId("directory-route-label").hidden = mode !== "programmes";
  query.placeholder =
    mode === "programmes"
      ? "E.g. engineering or Walter Sisulu"
      : "E.g. WSU or Pretoria";
  const universityMap = new Map(universities.map((u) => [u.id, u]));
  const rows =
    mode === "universities"
      ? universities.filter(
          (u) =>
            matchesProvince(u) &&
            queryTokens.every((t) => matchingText(u).includes(t)),
        )
      : references.filter((ref) => {
          const u = universityMap.get(ref.universityId);
          return (
            u &&
            (!sharedReferenceKey || referenceKey(ref) === sharedReferenceKey) &&
            matchesProvince(u) &&
            (!university.value || university.value === u.id) &&
            (!route.value || route.value === ref.entryRoute) &&
            queryTokens.every((t) =>
              (
                matchingText(u) +
                " " +
                norm(
                  [
                    ref.qualification,
                    ref.programmeCode,
                    ref.searchKeywords,
                    ref.deliveryCampus,
                  ]
                    .filter(Boolean)
                    .join(" "),
                )
              ).includes(t),
            )
          );
        });
  if (q) {
    const rank = (item) => {
      if (mode === "universities") {
        if ([norm(item.name), norm(item.shortName)].includes(q)) return 0;
        if (norm(item.name).startsWith(q)) return 1;
        return 2;
      }
      if ([norm(item.programmeCode), norm(item.qualification)].includes(q))
        return 0;
      if (norm(item.qualification).startsWith(q)) return 1;
      return 2;
    };
    rows.sort((a, b) => rank(a) - rank(b));
  }
  cardGrid.replaceChildren(
    ...rows
      .slice(0, limit)
      .map((item) =>
        mode === "universities"
          ? createUniversityCard(item)
          : createProgrammeCard(item, universityMap.get(item.universityId)),
      ),
  );
  const sharedHint = byId("directory-shared-notice");
  sharedHint.hidden = !location.hash.startsWith("#programme=");
  sharedHint.textContent = sharedReferenceKey
    ? "Viewing one shareable public reference. Copy the address from your browser to share it, or clear filters to browse all programmes."
    : "This shared reference is no longer available. Browse the current catalogue or clear filters.";
  status.textContent = rows.length
    ? "Showing " +
      Math.min(limit, rows.length) +
      " of " +
      rows.length +
      (mode === "universities" ? " universities" : " planning references")
    : "No matching results. Try a different search or clear the filters.";
  more.hidden = rows.length <= limit;
  renderShortlist();
}
async function load() {
  const version = ++requestVersion;
  status.textContent = "Loading directory…";
  retry.hidden = true;
  more.hidden = true;
  try {
    const responses = await Promise.all([
      fetch(
        document.body.dataset.directoryData === "static"
          ? "/data/universities.json"
          : "/api/universities",
      ),
      fetch(
        document.body.dataset.directoryData === "static"
          ? "/data/programmes.json"
          : "/api/public-programmes",
      ),
    ]);
    if (responses.some((r) => !r.ok)) throw new Error("Directory unavailable");
    const [directory, programmes] = await Promise.all(
      responses.map((r) => r.json()),
    );
    if (version !== requestVersion) return;
    universities = directory.universities.sort((a, b) => cmp(a.name, b.name));
    references = programmes.references.sort((a, b) =>
      cmp(a.qualification, b.qualification),
    );
    byId("directory-total").textContent = String(directory.count);
    province.replaceChildren(
      option("", "All provinces"),
      ...[
        ...new Set(
          universities.flatMap((u) => u.locations.map((l) => l.province)),
        ),
      ]
        .sort(cmp)
        .map((p) => option(p, p)),
    );
    university.replaceChildren(
      option("", "All universities"),
      ...universities.map((u) => option(u.id, u.name)),
    );
    limit = 12;
    readSharedReference();
    render();
    window.lucide?.createIcons();
  } catch {
    if (version !== requestVersion) return;
    cardGrid.replaceChildren();
    status.textContent =
      "The public directory could not load. Please retry or visit the help centre.";
    retry.hidden = false;
  }
}
function changed() {
  clearSharedReference();
  limit = 12;
  render();
}
query.addEventListener("input", changed);
province.addEventListener("change", changed);
university.addEventListener("change", changed);
route.addEventListener("change", changed);
modes.forEach((mode) =>
  mode.addEventListener("change", () => {
    if (currentMode() === "universities") {
      university.value = "";
      route.value = "";
    }
    changed();
  }),
);
byId("directory-clear").addEventListener("click", () => {
  query.value = "";
  province.value = "";
  university.value = "";
  route.value = "";
  changed();
  query.focus();
});
more.addEventListener("click", () => {
  limit += 12;
  render();
});
retry.addEventListener("click", load);
window.addEventListener("hashchange", () => {
  readSharedReference();
  render();
});
byId("directory-plan-clear").addEventListener("click", () => {
  shortlist.clear();
  renderShortlist();
  refreshShortlistButtons();
  query.focus();
});
byId("directory-download").addEventListener("click", downloadShortlist);
load();
