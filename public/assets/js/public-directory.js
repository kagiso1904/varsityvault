const byId = (id) => document.getElementById(id);
const query = byId("directory-query"),
  province = byId("directory-province"),
  university = byId("directory-university");
const cardGrid = byId("directory-cards"),
  status = byId("directory-status"),
  more = byId("directory-more"),
  retry = byId("directory-retry");
const modes = [...document.querySelectorAll('input[name="directory-mode"]')];
let universities = [],
  references = [],
  limit = 12,
  requestVersion = 0;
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
    modes.find((mode) => mode.value === "programmes").checked = true;
    university.value = u.id;
    query.value = "";
    province.value = "";
    limit = 12;
    render();
    query.focus();
  });
  actions.append(button);
  const website = safeLink("Official university website", u.website);
  if (website) actions.append(website);
  card.append(actions);
  return card;
}
function createProgrammeCard(ref, u) {
  const card = element("article", null, "directory-card");
  card.append(
    element("p", u.shortName || u.name, "directory-card-kicker"),
    element("h2", ref.qualification),
    element("p", u.name, "directory-location"),
  );
  card.append(
    element(
      "span",
      ref.referenceBasis === "project_configured"
        ? "Planning reference · project-configured"
        : ref.sourceAcademicYear
          ? "Planning reference · " + ref.sourceAcademicYear + " source"
          : "Planning reference · source year not confirmed",
      "directory-evidence",
    ),
  );
  card.append(
    element(
      "p",
      "Confirm that this programme is offered for your intake, and check current requirements directly with the university.",
      "directory-note",
    ),
  );
  const actions = element("div", null, "directory-actions");
  const source = safeLink("Linked earlier source", ref.source);
  if (source) actions.append(source);
  const website = safeLink("Official university website", u.website);
  if (website) actions.append(website);
  card.append(actions);
  return card;
}
function render() {
  const mode = currentMode(),
    q = norm(query.value),
    queryTokens = q.split(/\s+/).filter(Boolean);
  byId("directory-university-label").hidden = mode !== "programmes";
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
            matchesProvince(u) &&
            (!university.value || university.value === u.id) &&
            queryTokens.every((t) =>
              (matchingText(u) + " " + norm(ref.qualification)).includes(t),
            )
          );
        });
  cardGrid.replaceChildren(
    ...rows
      .slice(0, limit)
      .map((item) =>
        mode === "universities"
          ? createUniversityCard(item)
          : createProgrammeCard(item, universityMap.get(item.universityId)),
      ),
  );
  status.textContent = rows.length
    ? "Showing " +
      Math.min(limit, rows.length) +
      " of " +
      rows.length +
      (mode === "universities" ? " universities" : " planning references")
    : "No matching results. Try a different search or clear the filters.";
  more.hidden = rows.length <= limit;
}
async function load() {
  const version = ++requestVersion;
  status.textContent = "Loading directory…";
  retry.hidden = true;
  more.hidden = true;
  try {
    const responses = await Promise.all([
      fetch("/api/universities"),
      fetch("/api/public-programmes"),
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
  limit = 12;
  render();
}
query.addEventListener("input", changed);
province.addEventListener("change", changed);
university.addEventListener("change", changed);
modes.forEach((mode) =>
  mode.addEventListener("change", () => {
    if (currentMode() === "universities") university.value = "";
    changed();
  }),
);
byId("directory-clear").addEventListener("click", () => {
  query.value = "";
  province.value = "";
  university.value = "";
  changed();
  query.focus();
});
more.addEventListener("click", () => {
  limit += 12;
  render();
});
retry.addEventListener("click", load);
load();
