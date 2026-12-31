"use strict";
const INKS = [["Black", "#22202b"], ["Red", "#e23d32"], ["Orange", "#f59a23"], ["Yellow", "#f7d43a"], ["Green", "#2fa35a"], ["Blue", "#2b7de0"], ["Brown", "#8a5a36"], ["White", "#ffffff"]];
const BRUSHES = [["Thin", 6, 7], ["Medium", 14, 14], ["Thick", 36, 26]];
const PEOPLE = ["#ffd23f", "#ff8a7a", "#7fe3ff", "#9df08a", "#ffb2ea", "#ffb35c", "#c9d6ff", "#e8ff8a", "#66e6c8", "#ffffff"];
const page = el("page"), pen = page.getContext("2d");
let colour = 0, size = 1, view = null, ends = 0, shown = "";

// --- The page. Strokes hold x, y pairs from 0 to 1000 on both sides. ---
function draw({ c, s, p }) {
  const x = (n) => n, y = (n) => n * .75;
  pen.strokeStyle = pen.fillStyle = INKS[c][1];
  pen.lineWidth = BRUSHES[s][1];
  pen.lineCap = pen.lineJoin = "round";
  pen.beginPath();
  if (p.length === 2) { pen.arc(x(p[0]), y(p[1]), BRUSHES[s][1] / 2, 0, 7); return pen.fill(); }
  pen.moveTo(x(p[0]), y(p[1]));
  for (let i = 2; i < p.length - 2; i += 2) pen.quadraticCurveTo(x(p[i]), y(p[i + 1]), (x(p[i]) + x(p[i + 2])) / 2, (y(p[i + 1]) + y(p[i + 3])) / 2);
  pen.lineTo(x(p.at(-2)), y(p.at(-1)));
  pen.stroke();
}
function redraw() {
  pen.clearRect(0, 0, 1000, 750);
  for (const stroke of view.strokes) draw(stroke);
  if (local) draw(local);
}

// --- Drawing. The line shows at once here, and goes to the others in parts. ---
let local = null, sent = 0, sendTimer = 0;
const mayDraw = () => Room.live && view?.phase === "drawing" && view.drawer === Room.latest.me;
const spot = (e) => {
  const box = page.getBoundingClientRect();
  const on = (n) => Math.max(0, Math.min(1000, Math.round(n * 1000)));
  return [on((e.clientX - box.left) / box.width), on((e.clientY - box.top) / box.height)];
};
function flush() {
  if (!local || sent >= local.p.length) return;
  const part = local.p.slice(sent, sent + 200);
  Room.move(sent ? { type: "stroke", more: true, p: part } : { type: "stroke", colour: local.c, size: local.s, p: part });
  sent += part.length;
}
page.onpointerdown = (e) => {
  if (!mayDraw() || e.button) return;
  e.preventDefault();
  finish();
  page.setPointerCapture(e.pointerId);
  local = { c: colour, s: size, p: spot(e) };
  sent = 0;
  sendTimer = setInterval(flush, 200);
  redraw();
};
page.onpointermove = (e) => {
  if (!sendTimer) return;
  for (const one of e.getCoalescedEvents?.() ?? [e]) {
    const [x, y] = spot(one), p = local.p;
    if (Math.hypot(x - p.at(-2), (y - p.at(-1)) * .75) >= 7) p.push(x, y);
  }
  redraw();
};
function finish() {
  if (!sendTimer) return;
  clearInterval(sendTimer);
  sendTimer = 0;
  while (sent < local.p.length) flush();
}
page.onpointerup = page.onpointercancel = finish;

// --- Tools ---
const press = (group, index) => [...el(group).children].forEach((b, i) => b.setAttribute("aria-pressed", String(i === index)));
INKS.forEach(([name, value], i) => {
  const b = make("button"); b.type = "button"; b.setAttribute("aria-label", name); b.style.setProperty("--c", value);
  b.onclick = () => { colour = i; press("colours", i); };
  el("colours").append(b);
});
BRUSHES.forEach(([name, , dot], i) => {
  const b = make("button", "", make("i")); b.type = "button"; b.setAttribute("aria-label", name); b.style.setProperty("--s", dot + "px");
  b.onclick = () => { size = i; press("sizes", i); };
  el("sizes").append(b);
});
press("colours", colour); press("sizes", size);
for (const type of ["undo", "clear"]) el(type).onclick = () => { finish(); local = null; Room.move({ type }); };

el("guess").onsubmit = (e) => { e.preventDefault(); };
function guess() {
  const text = el("text").value.trim();
  if (text) Room.move({ type: "guess", text });
  el("text").value = "";
}
// Forms cannot submit in a game's frame, so listen for the button and the Enter key.
el("guess").querySelector("button").type = "button";
el("guess").querySelector("button").onclick = guess;
el("text").onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); guess(); } };
el("start").onclick = () => Room.move({ type: "start" });

function render(m) {
  const was = view;
  view = m.view;
  const { me, players } = m, drawing = view.drawer === me, playing = ["choosing", "drawing", "reveal"].includes(view.phase);
  if (was?.phase !== view.phase || was?.drawer !== view.drawer || was?.remaining !== view.remaining) ends = performance.now() + view.remaining;
  // Our own line stays until the server's copy has all of it.
  if (local && !sendTimer && (view.phase !== "drawing" || (view.strokes.at(-1)?.p.length ?? 0) >= local.p.length)) local = null;
  if (view.phase !== "drawing") { clearInterval(sendTimer); sendTimer = 0; local = null; }
  redraw();

  const name = (id) => Room.nameOf(id), artist = view.drawer && name(view.drawer);
  el("headline").textContent = view.phase === "lobby" ? (players.length < 2 ? "Waiting for another player" : "Everyone here? Start when you’re ready.")
    : view.phase === "over" ? "That’s everyone’s drawings!"
    : view.phase === "choosing" ? (drawing ? "Pick a word to draw" : `${artist} is picking a word`)
    : view.phase === "reveal" ? "The word was" : drawing ? "Draw this:" : view.word ? "You got it!" : `${artist} is drawing`;
  el("letters").textContent = view.phase === "over" || !view.letters ? "" : view.word ? view.word : "_".repeat(view.letters);

  el("tallies").hidden = view.phase !== "over";
  if (view.phase === "over") el("tallies").tBodies[0].replaceChildren(...Object.entries(view.people).map(([id, p]) => {
    const row = make("tr", ""), who = make("th", "", name(id));
    who.scope = "row";
    row.append(who, make("td", "", String(p.right)), make("td", "", String(p.drawn)));
    return row;
  }));

  const choices = drawing && view.phase === "choosing" ? view.choices : [];
  if (shown !== choices.join()) {
    shown = choices.join();
    el("choices").replaceChildren(...choices.map((word, n) => { const b = make("button", "", word); b.type = "button"; b.onclick = () => Room.move({ type: "choose", n }); return b; }));
  }
  el("choices").hidden = !choices.length;
  el("tools").hidden = !mayDraw();
  page.classList.toggle("mine", mayDraw());
  const canGuess = Room.live && view.phase === "drawing" && !drawing && !view.guessed.includes(me);
  if (canGuess && el("guess").hidden && matchMedia("(pointer: fine)").matches) setTimeout(() => el("text").focus());
  el("guess").hidden = !canGuess;
  el("start").hidden = !Room.live || playing || players.length < 2;
  el("start").textContent = view.phase === "over" ? "Play again" : "Start";
  el("feed").replaceChildren(...view.feed.toReversed().map((f) => f.text === null ? make("li", "right", `${name(f.id)} got it`)
    : make("li", f.close && f.id === me ? "close" : "", `${name(f.id)}: ${f.text}${f.close && f.id === me ? " (so close!)" : ""}`)));
}

setInterval(() => {
  const running = view && ["choosing", "drawing", "reveal"].includes(view.phase) && Room.latest.status === "live";
  const text = running ? String(Math.max(0, Math.ceil((ends - performance.now()) / 1000))) : "";
  if (el("clock").textContent !== text) el("clock").textContent = text;
}, 200);
Room.start({ min: 2, render, colour: (id, m) => PEOPLE[m.view.people[id]?.colour] });
