// Спринти й релізи: дати, прив'язка задач, закриття, історія.
//
// Базові спринти й релізи лежать у data/tasks.js. Усе, що змінюють на сайті (дати, назви, закриття,
// нові спринти й релізи), зберігається службовими рядками «meta:sprint:<id>» / «meta:release:<id>»
// там само, де й стан задач (Supabase або localStorage), тому схему бази міняти не треба.
//
// Реліз задачі: якщо її спринт входить у реліз — це реліз спринту, інакше поле task.release.
window.AgencyPlan = (ctx) => {
  "use strict";
  const { P, $, $$, esc, toast } = ctx;
  const SPRINT = "meta:sprint:", RELEASE = "meta:release:";
  const REL = "rel:"; // значення фільтра спринтів, що означає цілий реліз
  const isClosedStatus = (s) => s === "done" || s === "cancelled";

  let sprints = [], releases = [], sprintMap = {}, releaseMap = {};

  const today = () => new Date().toISOString().slice(0, 10);
  const fmtDate = (d) => (d ? new Date(d + "T00:00:00").toLocaleDateString("uk-UA", { day: "numeric", month: "short" }) : "—");
  const fmtFull = (d) => (d ? new Date(d.slice(0, 10) + "T00:00:00").toLocaleDateString("uk-UA", { day: "numeric", month: "short", year: "numeric" }) : "—");

  // ── Модель ───────────────────────────────────────────
  function merged(prefix, base) {
    const meta = ctx.readMeta();
    const ids = new Set(base.map((x) => x.id));
    Object.keys(meta).forEach((k) => { if (k.startsWith(prefix)) ids.add(k.slice(prefix.length)); });
    return [...ids].map((id) => ({ ...(base.find((x) => x.id === id) || {}), ...(meta[prefix + id] || {}), id }))
      .filter((x) => !x.removed && x.name);
  }
  function rebuild() {
    const baseSprints = (P.sprints || []).map((s) => ({ ...s, release: s.release ?? (P.releases || []).find((r) => (r.sprints || []).includes(s.id))?.id ?? "" }));
    sprints = merged(SPRINT, baseSprints).sort((a, b) => (a.start || "").localeCompare(b.start || "") || a.id.localeCompare(b.id, undefined, { numeric: true }));
    releases = merged(RELEASE, P.releases || []).map((r) => {
      const own = sprints.filter((s) => s.release === r.id);
      const starts = own.map((s) => s.start).filter(Boolean).sort(), ends = own.map((s) => s.end).filter(Boolean).sort();
      const end = r.date || ends[ends.length - 1] || "";
      return { ...r, sprints: own.map((s) => s.id), start: starts[0] || end, end, lastSprintEnd: ends[ends.length - 1] || "" };
    }).sort((a, b) => (a.end || "9999").localeCompare(b.end || "9999") || a.id.localeCompare(b.id, undefined, { numeric: true }));
    sprintMap = Object.fromEntries(sprints.map((s) => [s.id, s]));
    releaseMap = Object.fromEntries(releases.map((r) => [r.id, r]));
  }

  const sprint = (id) => sprintMap[id] || null;
  const release = (id) => releaseMap[id] || null;
  const releaseIdOf = (t) => sprint(t.sprint)?.release || t.release || "";
  const currentSprint = () => sprints.find((s) => !s.closed && s.start <= today() && today() <= s.end) || null;
  const currentRelease = () => release(currentSprint()?.release);
  const sprintLabel = (s) => `${s.name} · ${fmtDate(s.start)} – ${fmtDate(s.end)}${s === currentSprint() ? " · поточний" : ""}${s.closed ? " · закрито" : ""}`;
  const releaseLabel = (r) => `${r.id} · ${r.name} · ${fmtDate(r.end)}${r === currentRelease() ? " · поточний" : ""}${r.closed ? " · закрито" : ""}`;
  const inFilter = (t, v) => !v || (v.startsWith(REL) ? releaseIdOf(t) === v.slice(REL.length) : t.sprint === v);

  const tasksOfSprint = (id) => ctx.allTasks().filter((t) => t.sprint === id);
  const tasksOfRelease = (id) => ctx.allTasks().filter((t) => releaseIdOf(t) === id);
  const notCancelled = (list) => list.filter((t) => t.status !== "cancelled");
  const donePct = (list) => (list.length ? Math.round((list.filter((t) => t.status === "done").length / list.length) * 100) : 0);

  function state(period, list) {
    if (period.closed) return { id: "closed", name: `Закрито ${fmtDate(period.closed.at)}` };
    const open = list.filter((t) => !isClosedStatus(t.status)).length;
    if (period.start && today() < period.start) return { id: "planned", name: "Заплановано" };
    if (!period.end || today() <= period.end) return { id: "current", name: "Триває" };
    return open ? { id: "late", name: `Термін минув · незакритих ${open}` } : { id: "late", name: "Термін минув · можна закрити" };
  }

  // ── Списки для select ────────────────────────────────
  const opt = (value, label, sel) => `<option value="${esc(value)}" ${value === sel ? "selected" : ""}>${esc(label)}</option>`;
  const sprintOptions = (sel) => opt("", "— без спринту —", sel) +
    sprints.filter((s) => !s.closed || s.id === sel).map((s) => opt(s.id, sprintLabel(s) + (s.release ? " · " + s.release : ""), sel)).join("");
  const releaseOptions = (sel) => opt("", "— без релізу —", sel) +
    releases.filter((r) => !r.closed || r.id === sel).map((r) => opt(r.id, releaseLabel(r), sel)).join("");
  function filterOptions() {
    const cur = currentSprint();
    return `<option value="current">Поточний спринт${cur ? " · " + esc(cur.name) : ""}</option>
      <option value="">Усі задачі</option>
      <optgroup label="Спринти">${sprints.filter((s) => !s.closed).map((s) => `<option value="${esc(s.id)}">${esc(sprintLabel(s))}</option>`).join("")}</optgroup>
      <option value="none">Без спринту (беклог)</option>
      <option value="archive">Архів (закриті задачі)</option>`;
  }
  const releaseFilterOptions = () => `<option value="">Усі релізи</option>` +
    releases.filter((r) => !r.closed).map((r) => opt(r.id, releaseLabel(r), "")).join("") +
    (releases.some((r) => r.closed) ? `<optgroup label="Закриті (разом з архівом)">${releases.filter((r) => r.closed).map((r) => opt(r.id, releaseLabel(r), "")).join("")}</optgroup>` : "") +
    `<option value="none">Без релізу</option>`;
  // Поле «Реліз» у картці задачі: якщо спринт уже входить у реліз, реліз визначає спринт
  function bindReleaseField(sprintSelect, releaseSelect) {
    if (!sprintSelect || !releaseSelect) return;
    let own = releaseSelect.dataset.own || "";
    const sync = () => {
      const forced = sprint(sprintSelect.value)?.release || "";
      releaseSelect.disabled = !!forced;
      releaseSelect.innerHTML = releaseOptions(forced || own);
      releaseSelect.title = forced ? "Реліз визначає спринт задачі" : "";
    };
    releaseSelect.addEventListener("change", () => { own = releaseSelect.value; });
    sprintSelect.addEventListener("change", sync);
    sync();
  }

  // ── Картка спринту / релізу над дошкою ───────────────
  const progressHtml = (list) => `<div class="sp-prog"><span class="lp-num"><b>${donePct(list)}%</b> · ${list.filter((t) => t.status === "done").length}/${list.length} готово</span><div class="bar"><span style="width:${donePct(list)}%;background:#8fbf6a"></span></div></div>`;
  const action = (name, kind, id, label, cls = "") => `<button class="btn small ${cls}" type="button" data-plan="${name}" data-kind="${kind}" data-id="${esc(id)}">${label}</button>`;
  function actions(kind, p) {
    if (p.closed) return action("reopen", kind, p.id, "↺ Відкрити знову");
    return action("assign", kind, p.id, "+ Задачі") + action("edit", kind, p.id, "✎ Дати й назва") +
      action("close", kind, p.id, kind === "sprint" ? "Закрити спринт" : "Закрити реліз", "primary");
  }
  function periodCard(value) {
    const isRel = value.startsWith(REL);
    const p = isRel ? release(value.slice(REL.length)) : sprint(value);
    if (!p) return "";
    const list = notCancelled(isRel ? tasksOfRelease(p.id) : tasksOfSprint(p.id));
    const days = p.end ? Math.ceil((new Date(p.end + "T23:59:59") - new Date()) / 864e5) : null;
    const when = p.closed ? `закрито ${fmtFull(p.closed.at)}` : p.start && today() < p.start ? `почнеться ${fmtDate(p.start)}`
      : days === null ? "дату не задано" : days >= 0 ? `лишилось днів: ${days}` : "термін минув";
    return `<div class="sprint-card">
      <div class="sp-main"><b>${esc(isRel ? `Реліз ${p.id} · ${p.name}` : p.name)}</b><span class="muted">${fmtDate(p.start)} – ${fmtDate(p.end)} · ${when}</span><p>${esc(p.goal || "")}</p></div>
      ${progressHtml(list)}
      <div class="plan-actions">${actions(isRel ? "release" : "sprint", p)}</div>
    </div>`;
  }

  // ── Розділ «Спринти й релізи» ────────────────────────
  const openPeriods = new Set(); // розгорнуті списки задач переживають перемальовування
  const boardBtn = (value) => `<button class="btn ghost small" type="button" data-sprint="${esc(value)}">На дошці →</button>`;
  const stateChip = (st) => `<span class="chip pstate ${st.id}">${esc(st.name)}</span>`;
  function taskList(key, list, title, note) {
    return `<details data-period="${esc(key)}" ${openPeriods.has(key) ? "open" : ""}><summary>${title} · ${list.length}</summary>
      ${list.length ? `<ul class="kid-list">${list.sort(ctx.byPriority).map((t) => `<li data-open="${esc(t.id)}">${ctx.typeIcon(t.type)}<b>${esc(t.id)}</b><span>${esc(t.title)}</span>${ctx.prChip(t.priority)}${ctx.statusChip(t.status)}${note ? note(t) : ""}${t.assignee ? ctx.avatarImg(t.assignee, 18) : ""}</li>`).join("")}</ul>` : `<p class="empty">Задач немає</p>`}
    </details>`;
  }
  function sprintRow(s) {
    const list = notCancelled(tasksOfSprint(s.id));
    const st = state(s, list);
    return `<div class="sprint-row ${st.id}">
      <div class="sr-head">
        <div class="sp-main"><b>${esc(s.name)}</b>${stateChip(st)}<span class="muted">${fmtDate(s.start)} – ${fmtDate(s.end)}</span><p>${esc(s.goal || "")}</p></div>
        ${progressHtml(list)}${boardBtn(s.id)}
      </div>
      <div class="plan-actions">${actions("sprint", s)}</div>
      ${taskList(s.id, list, "Задачі")}
    </div>`;
  }
  function renderReleases(root) {
    const cards = releases.filter((r) => !r.closed).map((r) => {
      const list = notCancelled(tasksOfRelease(r.id));
      const st = state(r, list);
      const p0 = list.filter((t) => t.priority === "P0" && t.status !== "done").length;
      const own = r.sprints.map(sprint);
      const closed = own.filter((s) => s.closed);
      const direct = list.filter((t) => sprint(t.sprint)?.release !== r.id);
      const overrun = r.date && r.lastSprintEnd > r.date ? `<p class="warn-line">Спринти релізу закінчуються ${fmtDate(r.lastSprintEnd)}, пізніше за дату релізу.</p>` : "";
      return `<section class="card relcard ${st.id}">
        <header class="sr-head">
          <div class="sp-main"><h3>${esc(r.id)} · ${esc(r.name)}</h3>${stateChip(st)}<span class="muted">дата релізу ${fmtFull(r.end)}${r.date ? "" : " (за спринтами)"} · відкритих P0: ${p0}</span><p>${esc(r.goal || "")}</p></div>
          ${progressHtml(list)}${boardBtn(REL + r.id)}
        </header>
        <div class="plan-actions">${actions("release", r)}</div>
        ${overrun}
        ${own.filter((s) => !s.closed).map(sprintRow).join("")}
        ${direct.length ? taskList(r.id + ":direct", direct, "Задачі релізу без його спринту") : ""}
        ${closed.length ? `<p class="muted small">Закриті спринти: ${closed.map((s) => esc(s.name)).join(", ")} — <a href="#history">в історії</a></p>` : ""}
      </section>`;
    }).join("");
    const orphan = sprints.filter((s) => !s.closed && (!s.release || !release(s.release) || release(s.release).closed));
    const loose = notCancelled(ctx.allTasks()).filter((t) => !t.sprint && !releaseIdOf(t) && t.phase !== "0" && !t.archived);
    root.innerHTML = `
      <div class="view-head"><h2>Спринти й релізи</h2><p class="muted">Дати, назви й склад змінюються тут. Закритий спринт чи реліз зникає з дошки, а його задачі лишаються в <a href="#history">історії</a>.</p>
        <div class="plan-actions">${action("new", "release", "", "+ Реліз", "primary")}${action("new", "sprint", "", "+ Спринт")}</div></div>
      ${cards || `<p class="empty">Відкритих релізів немає</p>`}
      ${orphan.length ? `<section class="card relcard"><h3>Спринти без релізу</h3>${orphan.map(sprintRow).join("")}</section>` : ""}
      ${loose.length ? `<section class="card relcard"><header class="sr-head"><div class="sp-main"><h3>Без спринту й релізу</h3><span class="muted">${loose.length} задач чекають планування</span></div>${boardBtn("none")}</header></section>` : ""}`;
    bind(root);
  }

  // ── Історія ──────────────────────────────────────────
  function historyCard(kind, p) {
    const c = p.closed;
    const byId = Object.fromEntries(ctx.allTasks().map((t) => [t.id, t]));
    const pick = (ids) => (ids || []).map((id) => byId[id]).filter(Boolean);
    const done = pick(c.done), cancelled = pick(c.cancelled), moved = pick(c.moved);
    const target = kind === "sprint" ? sprint(c.to)?.name : release(c.to) && `реліз ${c.to}`;
    return `<section class="card relcard closed">
      <header class="sr-head">
        <div class="sp-main"><h3>${esc(kind === "release" ? `${p.id} · ${p.name}` : p.name)}</h3><span class="chip pstate closed">Закрито ${fmtFull(c.at)}</span>
          <span class="muted">${fmtDate(p.start)} – ${fmtDate(p.end)}${c.by ? " · закрив(ла) " + esc(c.by) : ""}${kind === "sprint" && p.release ? " · реліз " + esc(p.release) : ""}</span><p>${esc(p.goal || "")}</p></div>
        <div class="sp-prog"><span class="lp-num"><b>${done.length}</b> виконано · ${moved.length} перенесено${cancelled.length ? ` · ${cancelled.length} скасовано` : ""}</span></div>
      </header>
      <div class="plan-actions">${actions(kind, p)}</div>
      ${taskList("h:" + kind + p.id + ":done", done, "Виконані")}
      ${moved.length ? taskList("h:" + kind + p.id + ":moved", moved, `Не встигли — перенесені${target ? " → " + esc(target) : " в беклог"}`) : ""}
      ${cancelled.length ? taskList("h:" + kind + p.id + ":cancelled", cancelled, "Скасовані") : ""}
    </section>`;
  }
  function renderHistory(root) {
    const newest = (a, b) => (b.closed.at || "").localeCompare(a.closed.at || "") || (b.end || "").localeCompare(a.end || "");
    const rel = releases.filter((r) => r.closed).sort(newest), spr = sprints.filter((s) => s.closed).sort(newest);
    root.innerHTML = `
      <div class="view-head"><h2>Історія</h2><p class="muted">Закриті релізи та спринти з їхніми задачами. Клік на задачу відкриває картку.</p></div>
      <h3 class="hist-title">Релізи · ${rel.length}</h3>
      ${rel.map((r) => historyCard("release", r)).join("") || `<p class="empty">Закритих релізів ще немає</p>`}
      <h3 class="hist-title">Спринти · ${spr.length}</h3>
      ${spr.map((s) => historyCard("sprint", s)).join("") || `<p class="empty">Закритих спринтів ще немає</p>`}`;
    bind(root);
  }
  function bind(root) {
    $$("details[data-period]", root).forEach((d) => d.addEventListener("toggle", () => { if (d.open) openPeriods.add(d.dataset.period); else openPeriods.delete(d.dataset.period); }));
    $$("[data-sprint]", root).forEach((b) => b.addEventListener("click", () => ctx.showOnBoard(b.dataset.sprint)));
  }

  // ── Діалоги ──────────────────────────────────────────
  const get = (kind, id) => (kind === "sprint" ? sprint(id) : release(id));
  const write = (kind, id, patch, name) => {
    ctx.writeMeta((kind === "sprint" ? SPRINT : RELEASE) + id, patch, `${kind === "sprint" ? "Спринт" : "Реліз"}: ${name || get(kind, id)?.name || id}`);
    rebuild();
  };
  const localNote = () => (ctx.localOnly() ? `<p class="help" style="color:var(--warn)">Ви не увійшли як редактор: зміни збережуться лише в цьому браузері.</p>` : "");
  function dialog(head, title, body, okLabel) {
    const { dlg, form } = ctx.dialog();
    form.innerHTML = `
      <div class="dlg-head"><div class="id">${esc(head)}</div><h3>${esc(title)}</h3></div>
      <div class="dlg-body">${body}${localNote()}<p class="help" id="pError" style="color:var(--bad)"></p></div>
      <div class="dlg-foot"><div id="pExtra"></div><div class="right"><button class="btn" type="button" data-close>Скасувати</button>${okLabel ? `<button class="btn primary" type="button" id="pOk">${esc(okLabel)}</button>` : ""}</div></div>`;
    if (!dlg.open) dlg.showModal();
    return { dlg, form, fail: (m) => { $("#pError", form).textContent = m; } };
  }
  const finish = (dlg, message) => { dlg.close(); ctx.render(); toast(message); };

  function nextId(kind) {
    const meta = ctx.readMeta();
    if (kind === "sprint") {
      const nums = sprints.map((s) => s.id).concat(Object.keys(meta).filter((k) => k.startsWith(SPRINT)).map((k) => k.slice(SPRINT.length))).map((id) => +(/^SP-(\d+)$/.exec(id)?.[1] || 0));
      return "SP-" + (Math.max(0, ...nums) + 1);
    }
    const nums = releases.map((r) => r.id).concat(Object.keys(meta).filter((k) => k.startsWith(RELEASE)).map((k) => k.slice(RELEASE.length))).map((id) => +(/^v0\.(\d+)$/.exec(id)?.[1] || 0));
    return "v0." + (Math.max(0, ...nums) + 1);
  }
  const addDays = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

  function editDialog(kind, id) {
    const isSprint = kind === "sprint";
    const existing = id ? get(kind, id) : null;
    const key = id || nextId(kind);
    const last = sprints[sprints.length - 1];
    const start = last?.end ? addDays(last.end, 1) : today();
    const p = existing || (isSprint ? { name: `Спринт ${key.replace("SP-", "")}`, start, end: addDays(start, 13), release: currentRelease()?.id || "" } : { name: "" });
    const body = `
      <label class="field">Назва<input id="pName" value="${esc(p.name || "")}" maxlength="60"></label>
      <label class="field">Ціль<textarea id="pGoal" style="min-height:70px">${esc(p.goal || "")}</textarea></label>
      <div class="field-grid">
        ${isSprint ? `
          <label class="field">Початок<input id="pStart" type="date" value="${esc(p.start || "")}"></label>
          <label class="field">Кінець<input id="pEnd" type="date" value="${esc(p.end || "")}"></label>
          <label class="field">Реліз<select id="pRelease">${releaseOptions(p.release || "")}</select></label>` : `
          <label class="field">Дата релізу<input id="pDate" type="date" value="${esc(existing ? p.date || p.end || "" : "")}"></label>`}
      </div>
      ${isSprint ? "" : `<fieldset class="pick-list"><legend>Спринти релізу</legend>${sprints.filter((s) => !s.closed).map((s) => `<label><input type="checkbox" data-pick="${esc(s.id)}" ${existing && s.release === key ? "checked" : ""}><span>${esc(sprintLabel(s))}${s.release && s.release !== key ? ` <em class="muted">зараз у ${esc(s.release)}</em>` : ""}</span></label>`).join("") || `<p class="muted">Відкритих спринтів немає</p>`}</fieldset>`}`;
    const { dlg, form, fail } = dialog(key, existing ? (isSprint ? "Спринт: дати й назва" : "Реліз: дата, назва, спринти") : isSprint ? "Новий спринт" : "Новий реліз", body, existing ? "Зберегти" : "Створити");
    const used = existing && (isSprint ? tasksOfSprint(key).length : tasksOfRelease(key).length || existing.sprints.length);
    if (existing && !used) {
      $("#pExtra", form).innerHTML = `<button class="btn ghost danger" type="button" id="pRemove">Видалити</button>`;
      $("#pRemove", form).addEventListener("click", () => {
        if (!confirm(`Видалити ${existing.name}?`)) return;
        write(kind, key, { removed: true }, existing.name);
        finish(dlg, `${existing.name} видалено`);
      });
    }
    $("#pOk", form).addEventListener("click", () => {
      const name = $("#pName", form).value.trim();
      if (!name) return fail("Вкажіть назву");
      const patch = { name, goal: $("#pGoal", form).value.trim() };
      if (isSprint) {
        patch.start = $("#pStart", form).value; patch.end = $("#pEnd", form).value; patch.release = $("#pRelease", form).value;
        if (!patch.start || !patch.end) return fail("Вкажіть дати початку й кінця");
        if (patch.end < patch.start) return fail("Кінець раніше за початок");
      } else {
        patch.date = $("#pDate", form).value;
        if (!patch.date) return fail("Вкажіть дату релізу");
      }
      if (!existing) patch.removed = false;
      const picks = $$("[data-pick]", form).map((c) => ({ id: c.dataset.pick, on: c.checked }));
      write(kind, key, patch, name);
      picks.forEach(({ id: sid, on }) => {
        const s = sprint(sid);
        if (s && on !== (s.release === key)) write("sprint", sid, { release: on ? key : "" });
      });
      finish(dlg, `${name} збережено`);
    });
  }

  // Прив'язати задачі до спринту чи релізу (галочками)
  function assignDialog(kind, id) {
    const p = get(kind, id);
    if (!p) return;
    const mine = (t) => (kind === "sprint" ? t.sprint === id : releaseIdOf(t) === id);
    const list = ctx.allTasks().filter((t) => t.phase !== "0" && !t.archived && (!isClosedStatus(t.status) || mine(t))).sort((a, b) => mine(b) - mine(a) || ctx.byPriority(a, b));
    const where = (t) => [sprint(t.sprint)?.name, releaseIdOf(t)].filter(Boolean).join(" · ");
    // Задачу, яка в релізі через спринт цього релізу, звідси не зняти — спершу змініть спринт
    const locked = (t) => kind === "release" && sprint(t.sprint)?.release === id;
    const body = `
      <input id="pSearch" type="search" placeholder="Пошук: ID, назва, епік" aria-label="Пошук задач">
      <fieldset class="pick-list tall"><legend>Позначені задачі входять у ${esc(p.name)}</legend>${list.map((t) => `
        <label data-text="${esc(`${t.id} ${t.title} ${t.epic}`.toLowerCase())}"><input type="checkbox" data-pick="${esc(t.id)}" ${mine(t) ? "checked" : ""} ${locked(t) ? "disabled" : ""}><span><b class="mono">${esc(t.id)}</b> ${esc(t.title)} <em class="muted">${esc(t.priority || "")}${where(t) ? " · " + esc(where(t)) : ""}</em></span></label>`).join("")}</fieldset>`;
    const { dlg, form } = dialog(id, `Задачі: ${p.name}`, body, "Зберегти");
    $("#pSearch", form).addEventListener("input", (e) => {
      const q = e.target.value.trim().toLowerCase();
      $$("label[data-text]", form).forEach((l) => { l.hidden = !!q && !l.dataset.text.includes(q); });
    });
    $("#pOk", form).addEventListener("click", () => {
      let n = 0;
      $$("[data-pick]", form).forEach((c) => {
        const t = list.find((x) => x.id === c.dataset.pick);
        if (!t || c.disabled || c.checked === mine(t)) return;
        let patch;
        if (kind === "sprint") patch = c.checked ? { sprint: id } : { sprint: "" };
        // У реліз напряму: спринт іншого релізу знімаємо, бо інакше він переважить
        else patch = c.checked ? { release: id, ...(sprint(t.sprint)?.release ? { sprint: "" } : {}) } : { release: "" };
        ctx.patchTask(t.id, patch);
        n++;
      });
      finish(dlg, n ? `Оновлено задач: ${n}` : "Змін немає");
    });
  }

  function closeDialog(kind, id) {
    const p = get(kind, id);
    if (!p || p.closed) return;
    const isSprint = kind === "sprint";
    if (!isSprint) {
      const open = p.sprints.map(sprint).filter((s) => !s.closed);
      if (open.length) {
        dialog(id, `Реліз ${id} ще не можна закрити`, `<p>Спершу закрийте його спринти: <b>${open.map((s) => esc(s.name)).join(", ")}</b>. Або приберіть їх із релізу через «Дати й назва».</p>`, "");
        return;
      }
    }
    const list = isSprint ? tasksOfSprint(id) : tasksOfRelease(id);
    const done = list.filter((t) => t.status === "done"), cancelled = list.filter((t) => t.status === "cancelled");
    const rest = list.filter((t) => !isClosedStatus(t.status));
    const targets = (isSprint ? sprints : releases).filter((x) => !x.closed && x.id !== id);
    const next = targets.find((x) => (x.end || "") >= (p.end || ""))?.id || "";
    const early = p.end && today() < p.end ? `<p class="help" style="color:var(--warn)">Термін ще не минув: до ${fmtFull(p.end)}.</p>` : "";
    const body = `
      <p>Виконаних: <b>${done.length}</b>, скасованих: <b>${cancelled.length}</b> — вони підуть в архів і зникнуть з дошки. Незакритих: <b>${rest.length}</b>.</p>
      ${early}
      ${rest.length ? `<label class="field">Куди перенести незакриті<select id="pTarget">${targets.map((x) => opt(x.id, isSprint ? sprintLabel(x) : releaseLabel(x), next)).join("")}${opt("", isSprint ? "У беклог (без спринту)" : "Без релізу", next)}</select></label>
        <ul class="kid-list">${rest.sort(ctx.byPriority).map((t) => `<li><b>${esc(t.id)}</b><span>${esc(t.title)}</span>${ctx.statusChip(t.status)}</li>`).join("")}</ul>` : ""}`;
    const { dlg, form } = dialog(id, `Закрити: ${p.name}`, body, isSprint ? "Закрити спринт" : "Закрити реліз");
    $("#pOk", form).addEventListener("click", () => {
      const to = $("#pTarget", form)?.value || "";
      done.concat(cancelled).forEach((t) => { if (!t.archived) ctx.patchTask(t.id, { archived: true }); });
      rest.forEach((t) => ctx.patchTask(t.id, isSprint ? { sprint: to } : { release: to }));
      const ids = (l) => l.map((t) => t.id);
      write(kind, id, { closed: { at: today(), by: ctx.userName(), done: ids(done), cancelled: ids(cancelled), moved: ids(rest), to } });
      finish(dlg, `${p.name} закрито`);
    });
  }

  function reopen(kind, id) {
    const p = get(kind, id);
    if (!p?.closed || !confirm(`Відкрити знову ${p.name}? Його виконані задачі повернуться з архіву. Перенесені задачі лишаться там, куди їх перенесли.`)) return;
    const ids = new Set([...(p.closed.done || []), ...(p.closed.cancelled || [])]);
    ctx.allTasks().filter((t) => ids.has(t.id) && t.archived).forEach((t) => {
      // Задачі релізу, які архівував ще їхній закритий спринт, лишаються в архіві
      if (kind === "release" && sprint(t.sprint)?.closed) return;
      ctx.patchTask(t.id, { archived: false });
    });
    write(kind, id, { closed: null });
    ctx.render();
    toast(`${p.name} відкрито знову`);
  }

  function handle(button) {
    const { plan, kind, id } = button.dataset;
    if (plan === "new") editDialog(kind, "");
    else if (plan === "edit") editDialog(kind, id);
    else if (plan === "assign") assignDialog(kind, id);
    else if (plan === "close") closeDialog(kind, id);
    else if (plan === "reopen") reopen(kind, id);
  }

  rebuild();
  return {
    REL, rebuild, handle, sprint, release, releaseIdOf, currentSprint, currentRelease, sprintLabel, releaseLabel,
    sprintOptions, releaseOptions, filterOptions, releaseFilterOptions, bindReleaseField, inFilter, periodCard, renderReleases, renderHistory, fmtDate,
    get sprints() { return sprints; },
    get releases() { return releases; },
  };
};
