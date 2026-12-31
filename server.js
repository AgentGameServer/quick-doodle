// Quick Doodle. One player draws a secret word, and the rest try to guess it. Everyone draws twice.
// Nobody wins. It counts the words each player guessed, and how many of their drawings someone guessed.

const WORDS = `anchor ant apple backpack balloon banana bandage bat beach beard bee bell bicycle bird birthday boat bone book bottle bow brain bread bridge broom bucket bus butterfly cactus cake camel camera candle car carrot castle cat caterpillar chair cheese cherry chicken chimney circus clock cloud clown coffee comb compass cookie cow crab crown cup dentist diamond dice dinosaur dog dolphin door dragon drum duck ear egg elephant envelope eye feather fence fire fish flag flower fork fountain fox frog ghost giraffe glasses glove goat grapes guitar hammer hammock hat heart hedgehog helicopter horse hospital house igloo island jellyfish kangaroo key kite knight ladder lamp leaf lemon lighthouse lightning lion lizard lobster magnet map mermaid mirror monkey moon mountain mouse mushroom nose octopus owl paintbrush panda parachute parrot peacock pear pencil penguin piano picnic pig pillow pineapple pirate pizza popcorn puzzle rabbit rainbow robot rocket rope sandwich saw scarecrow scissors shark sheep shell shoe skateboard skeleton snail snake snowman sock spider spoon squirrel star strawberry submarine suitcase sun swan sword telescope tent tiger toaster toothbrush tornado tractor train treasure tree trumpet turtle umbrella unicorn vampire volcano waterfall whale windmill witch zebra`.split(" ");
const ROUNDS = 2, CHOOSE_MS = 15_000, DRAW_MS = 80_000, REVEAL_MS = 6_000;
const MAX_POINTS = 2500, MAX_STROKES = 300, COLOURS = 8, SIZES = 3;

const plain = (text) => text.toLowerCase().replace(/[^a-z]/g, "");
const whole = (n, max) => Number.isInteger(n) && n >= 0 && n < max;

/** Whether two words are one letter apart. */
function close(a, b) {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}

function wipe(state) {
  state.strokes = [];
  state.points = 0;
}

/** The next drawing. The queue holds whose turn it still is. */
function next(state, ctx) {
  wipe(state);
  state.word = null;
  state.guessed = [];
  state.solved = false;
  state.feed = [];
  state.drawer = state.queue.shift() ?? null;
  if (!state.drawer) {
    state.phase = "over";
    return ctx.clearTimer("phase");
  }
  state.phase = "choosing";
  state.choices = [];
  while (state.choices.length < 3) {
    const word = WORDS[Math.floor(ctx.random() * WORDS.length)];
    if (!state.used.includes(word) && !state.choices.includes(word)) state.choices.push(word);
  }
  timer(state, CHOOSE_MS, ctx);
}

function timer(state, ms, ctx) {
  state.ends = ctx.now + ms;
  state.now = ctx.now;
  ctx.setTimer("phase", ms);
}

function choose(state, word, ctx) {
  state.word = word;
  state.used = [...state.used, word].slice(-100);
  state.choices = [];
  state.phase = "drawing";
  timer(state, DRAW_MS, ctx);
}

function reveal(state, ctx) {
  state.phase = "reveal";
  timer(state, REVEAL_MS, ctx);
}

const guessers = (state) => Object.keys(state.people).filter((id) => id !== state.drawer);

export default {
  api: 1,
  players: { min: 2, max: 10 },
  tickRate: 0,

  setup() {
    return { phase: "lobby", people: {}, queue: [], drawer: null, choices: [], word: null, used: [], strokes: [], points: 0, guessed: [], solved: false, feed: [], ends: 0, now: 0 };
  },

  onJoin(state, player, ctx) {
    state.now = ctx.now;
    if (state.people[player.id]) return;
    const used = Object.values(state.people).map((p) => p.colour);
    let colour = 0;
    while (used.includes(colour)) colour++;
    state.people[player.id] = { name: player.name, colour, right: 0, drawn: 0 };
    if (["choosing", "drawing", "reveal"].includes(state.phase)) state.queue.push(player.id);
  },

  onLeave(state, player, ctx) {
    state.now = ctx.now;
    delete state.people[player.id];
    state.queue = state.queue.filter((id) => id !== player.id);
    state.guessed = state.guessed.filter((id) => id !== player.id);
    if (state.phase === "lobby" || state.phase === "over") return;
    if (Object.keys(state.people).length < 2) {
      ctx.clearTimer("phase");
      state.phase = "lobby";
      state.drawer = null;
      wipe(state);
    } else if (state.drawer === player.id) next(state, ctx);
    else if (state.phase === "drawing" && guessers(state).every((id) => state.guessed.includes(id))) reveal(state, ctx);
  },

  onTimer(state, name, ctx) {
    if (state.phase === "choosing") choose(state, state.choices[0], ctx);
    else if (state.phase === "drawing") reveal(state, ctx);
    else if (state.phase === "reveal") next(state, ctx);
  },

  onMessage(state, player, msg, ctx) {
    if (!msg || typeof msg !== "object") ctx.reject("Unknown move");
    const person = state.people[player.id];
    if (!person) ctx.reject("You are not in this game");
    state.now = ctx.now;

    if (msg.type === "start") {
      if (state.phase !== "lobby" && state.phase !== "over") ctx.reject("The game is already running");
      const ids = Object.keys(state.people);
      if (ids.length < 2) ctx.reject("You need at least two players");
      for (const p of Object.values(state.people)) p.right = p.drawn = 0;
      state.queue = Array.from({ length: ROUNDS }, () => ids).flat();
      return next(state, ctx);
    }

    const drawing = state.drawer === player.id;
    if (msg.type === "choose") {
      if (state.phase !== "choosing" || !drawing) ctx.reject("It is not your turn to choose");
      if (!whole(msg.n, 3)) ctx.reject("Choose one of the three words");
      return choose(state, state.choices[msg.n], ctx);
    }

    if (["stroke", "undo", "clear"].includes(msg.type)) {
      if (state.phase !== "drawing" || !drawing) ctx.reject("It is not your turn to draw");
      if (msg.type === "clear") return wipe(state);
      if (msg.type === "undo") {
        const gone = state.strokes.pop();
        if (gone) state.points -= gone.p.length / 2;
        return;
      }
      // A stroke arrives in parts while it is drawn. `more` adds to the last one.
      const { colour, size, p, more } = msg;
      if (!Array.isArray(p) || p.length < 2 || p.length % 2 || p.length > 200 || !p.every((n) => whole(n, 1001))) ctx.reject("That stroke is not valid");
      if (state.points + p.length / 2 > MAX_POINTS || state.strokes.length >= MAX_STROKES) ctx.reject("The page is full. Undo or clear something.");
      if (more === true) {
        if (!state.strokes.length) ctx.reject("There is no stroke to add to");
        state.strokes[state.strokes.length - 1].p.push(...p);
      } else {
        if (!whole(colour, COLOURS) || !whole(size, SIZES)) ctx.reject("Unknown colour or brush");
        state.strokes.push({ c: colour, s: size, p });
      }
      state.points += p.length / 2;
      return;
    }

    if (msg.type !== "guess") ctx.reject("Unknown move");
    if (state.phase !== "drawing") ctx.reject("There is nothing to guess yet");
    if (drawing) ctx.reject("You are drawing this one");
    if (state.guessed.includes(player.id)) ctx.reject("You already guessed it");
    if (typeof msg.text !== "string" || msg.text.length > 30 || !plain(msg.text)) ctx.reject("Type a word");
    const guess = plain(msg.text);
    if (guess !== state.word) {
      // Whoever is close sees that. Nobody else does, because it would give the word away.
      state.feed = [...state.feed, { id: player.id, text: msg.text.trim(), close: close(guess, state.word) }].slice(-12);
      return;
    }
    state.guessed.push(player.id);
    person.right += 1;
    if (!state.solved) state.people[state.drawer].drawn += 1; // Once for each drawing, however many people guess it
    state.solved = true;
    state.feed = [...state.feed, { id: player.id, text: null }].slice(-12);
    if (guessers(state).every((id) => state.guessed.includes(id))) reveal(state, ctx);
  },

  view(state, player) {
    const drawing = !!player && player.id === state.drawer;
    const knows = drawing || state.phase === "reveal" || (!!player && state.guessed.includes(player.id));
    return {
      phase: state.phase, people: state.people, drawer: state.drawer, left: state.queue.length,
      choices: drawing ? state.choices : [],
      word: state.word && knows ? state.word : null,
      letters: state.word ? state.word.length : 0,
      strokes: state.strokes, guessed: state.guessed,
      // A close guess would give the word away, so only the one who made it and those who know the word see its text.
      feed: state.feed.map((f) => (f.close && !knows && f.id !== player?.id ? { id: f.id, text: "…" } : f)),
      remaining: Math.max(0, state.ends - state.now),
    };
  },
};
