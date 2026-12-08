// ============================================================
// Secret City Game — Main Logic (v9)
// ============================================================

const $ = (id) => document.getElementById(id);

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  $(id).classList.add('active');
}
function generateCode() {
  let code = '';
  for (let i = 0; i < 6; i++) code += Math.floor(Math.random() * 10);
  return code;
}

// ============================================================
// ANSWER TABLE
// ============================================================
const QUESTION_ANSWERS = {
  "Is there a hotel?": { 1: "No, there isn't.", 2: "Yes, there is.", 3: "No, there isn't.", 4: "Yes, there is.", 5: "Yes, there is.", 6: "No, there isn't." },
  "Is there a bakery?":  { 1: "Yes, there is.",    2: "No, there isn't.",  3: "Yes, there is.",    4: "No, there isn't.",  5: "Yes, there is.",    6: "No, there isn't."  },
  "Is there a school?": { 1: "No, there isn't.", 2: "No, there isn't.", 3: "Yes, there is.", 4: "Yes, there is.", 5: "No, there isn't.", 6: "Yes, there is." },
  "Are there pyramids?": { 1: "No, there aren't.", 2: "Yes, there are.", 3: "Yes, there are.", 4: "No, there aren't.", 5: "No, there aren't.", 6: "Yes, there are." },
  "Are there people?":   { 1: "Yes, there are.",   2: "No, there aren't.", 3: "No, there aren't.", 4: "No, there aren't.", 5: "Yes, there are.",   6: "Yes, there are."    },
  "Are there flowers?": { 1: "Yes, there are.", 2: "Yes, there are.", 3: "No, there aren't.", 4: "Yes, there are.", 5: "Yes, there are.", 6: "No, there aren't." }
};

// ============================================================
// TOAST + SOUND
// ============================================================
let audioCtx = null;
function playSound(type) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    if (type === 'success') {
      osc.frequency.setValueAtTime(523, audioCtx.currentTime);
      osc.frequency.setValueAtTime(659, audioCtx.currentTime + 0.1);
      osc.frequency.setValueAtTime(784, audioCtx.currentTime + 0.2);
    } else if (type === 'error') {
      osc.frequency.setValueAtTime(300, audioCtx.currentTime);
      osc.frequency.setValueAtTime(200, audioCtx.currentTime + 0.15);
    } else {
      osc.frequency.setValueAtTime(440, audioCtx.currentTime);
      osc.frequency.setValueAtTime(550, audioCtx.currentTime + 0.1);
    }
    gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.4);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.4);
  } catch (e) {}
}
function showToast(msg, type = 'info', playSoundType = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = 'toast ' + type;
  toast.textContent = msg;
  container.appendChild(toast);
  playSound(playSoundType);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.3s';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// ---------- State ----------
let currentRole = null;
let myName = null;
let myCode = null;
let gameRef = null;
let listenerRef = null;
let teacherGameCode = null;
let myPlayerId = null;

let eliminatedRooms = new Set();
let guessedRooms = new Set();
let liveGameState = null;
let currentTeacherView = 'dashboard';

let lastRound = null;
let lastQuestionActive = false;
let lastPhase = null;
let lastPhaseNum = 0;

let chatOpen = false;

// === Optimizations: cache hashes ===
let lastChatHash = '';
let lastLeaderboardHash = '';
let lastMarksHash = '';
let lastTeacherRoundHash = '';
let lastStudentRoundHash = '';

// === Chat unread tracking ===
let lastSeenChatIndex = 0;

// === Bot tracking ===
let botGuessTimeout = null;

// ============================================================
// LOGIN
// ============================================================
$('btn-role-teacher').onclick = () => {
  $('form-teacher').classList.remove('hidden');
  $('form-student').classList.add('hidden');
};
$('btn-role-student').onclick = () => {
  $('form-student').classList.remove('hidden');
  $('form-teacher').classList.add('hidden');
};
$('btn-teacher-login').onclick = () => {
  const name = $('teacher-name').value.trim();
  if (!name) return alert('Enter your name');
  myName = name;
  currentRole = 'teacher';
  showScreen('screen-teacher');
  initTeacherScreen();
};
$('btn-student-join').onclick = () => {
  const name = $('student-name').value.trim();
  const code = $('game-code').value.trim();
  const err = $('login-error');
  err.classList.add('hidden');
  if (!name) { err.textContent = 'Enter your name'; err.classList.remove('hidden'); return; }
  if (!/^\d{6}$/.test(code)) { err.textContent = 'Code must be 6 digits'; err.classList.remove('hidden'); return; }
  gameRef = db.ref('games/' + code);
  gameRef.once('value').then(snap => {
    if (!snap.exists()) {
      err.textContent = 'Game code not found';
      err.classList.remove('hidden');
      return;
    }
    myName = name;
    myCode = code;
    currentRole = 'student';
    
    const pidKey = 'pid_' + code;
    const playerId = sessionStorage.getItem(pidKey) ||
      ('p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
    sessionStorage.setItem(pidKey, playerId);
    gameRef.child('players/' + playerId).update({ id: playerId, name: name, joinedAt: Date.now() });
    
    sessionStorage.setItem('playerId', playerId);
    showScreen('screen-student');
    $('student-name-display').textContent = name;
    initStudentScreen();
  }).catch(e => {
    err.textContent = 'Error: ' + e.message;
    err.classList.remove('hidden');
  });
};

// ============================================================
// TEACHER
// ============================================================
function initTeacherScreen() {
  if (listenerRef) { listenerRef.off(); listenerRef = null; }
  const savedCode = localStorage.getItem('teacherGameCode');
  const savedName = localStorage.getItem('teacherName');
  if (savedCode && savedName === myName) {
    db.ref('games/' + savedCode).once('value').then(snap => {
      if (snap.exists()) {
        teacherGameCode = savedCode;
        gameRef = db.ref('games/' + savedCode);
        renderTeacherGame();
        showToast('Resumed your game - code ' + savedCode, 'info', 'info');
      } else { createNewGame(); }
    }).catch(() => createNewGame());
  } else { createNewGame(); }
}

function createNewGame() {
  const code = generateCode();

  if (listenerRef) { listenerRef.off(); listenerRef = null; }

  teacherGameCode = code;
  gameRef = db.ref('games/' + code);
  gameRef.set({
    teacher: myName,
    status: 'active',
    createdAt: Date.now(),
    players: {},
    currentRound: null,
    roundNumber: 0,
    scores: {},
    chat: [],
    settings: { questionTime: 10, maxQuestions: 8 }
  }).then(() => {
    localStorage.setItem('teacherGameCode', code);
    localStorage.setItem('teacherName', myName);
    renderTeacherGame();
    showToast('🎉 New game created!', 'success', 'success');
  });
}

document.querySelectorAll('.teacher-nav .nav-btn').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.teacher-nav .nav-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentTeacherView = btn.dataset.view;
    updateTeacherViews();
  };
});
function updateTeacherViews() {
  document.querySelectorAll('.teacher-view').forEach(v => v.classList.add('hidden'));
  const target = $('teacher-view-' + currentTeacherView);
  if (target) target.classList.remove('hidden');
}

// Settings Modal
$('btn-settings').onclick = () => {
  $('settings-modal').classList.remove('hidden');
};
$('btn-close-settings').onclick = () => {
  $('settings-modal').classList.add('hidden');
};
$('settings-modal').onclick = (e) => {
  if (e.target.id === 'settings-modal') $('settings-modal').classList.add('hidden');
};

// New Game
$('btn-new-game').onclick = () => {
  if (!confirm('Create a new game? The current one will be deleted.')) return;
  if (listenerRef) { listenerRef.off(); listenerRef = null; }
  const oldCode = teacherGameCode;
  const startFresh = () => { teacherGameCode = null; gameRef = null; localStorage.removeItem('teacherGameCode'); createNewGame(); };
  if (oldCode) db.ref('games/' + oldCode).remove().then(startFresh).catch(startFresh); else startFresh();
};

// Copy code button
$('btn-copy-code').onclick = () => {
  if (!teacherGameCode) return;
  const codeText = teacherGameCode;
  const done = () => {
    const btn = $('btn-copy-code');
    btn.textContent = '✅';
    showToast('📋 Code copied!', 'success', 'success');
    setTimeout(() => { btn.textContent = '📋'; }, 1500);
  };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(codeText).then(done).catch(() => {
      const ta = document.createElement('textarea');
      ta.value = codeText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      done();
    });
  } else {
    const ta = document.createElement('textarea');
    ta.value = codeText;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    done();
  }
};

// End Game
$('btn-close-game').onclick = () => {
  if (!teacherGameCode) return;
  if (!confirm('End this game and delete all data? Students will lose access. This cannot be undone.')) return;

  const codeToDelete = teacherGameCode;

  if (listenerRef) { listenerRef.off(); listenerRef = null; }

  db.ref('games/' + codeToDelete).remove().then(() => {
    gameRef = null;
    teacherGameCode = null;
    localStorage.removeItem('teacherGameCode');
    localStorage.removeItem('teacherName');
    
    liveGameState = null;
    lastChatHash = '';
    lastLeaderboardHash = '';
    lastMarksHash = '';
    lastTeacherRoundHash = '';
    lastStudentRoundHash = '';
    lastSeenChatIndex = 0;
    lastRound = null;
    lastQuestionActive = false;
    lastPhase = null;
    lastPhaseNum = 0;

    $('teacher-game').classList.add('hidden');
    $('teacher-no-game').classList.remove('hidden');
    $('btn-close-game').classList.add('hidden');
    $('chat-fab').classList.add('hidden');
    closeChat();
    updateChatBadge([]);
    showToast('🚪 Game ended. All data deleted.', 'info', 'info');
  }).catch(err => {
    showToast('❌ Error deleting game: ' + err.message, 'error', 'error');
  });
};

$('btn-save-settings').onclick = () => {
  if (!teacherGameCode) return alert('Create a game first');
  const qt = parseInt($('setting-time').value) || 10;
  const mq = parseInt($('setting-maxq').value) || 8;
  gameRef.child('settings').set({ questionTime: qt, maxQuestions: mq });
  showToast('💾 Settings saved!', 'info', 'info');
  $('settings-modal').classList.add('hidden');
};

function renderTeacherGame() {
  $('teacher-no-game').classList.add('hidden');
  $('teacher-game').classList.remove('hidden');
  $('game-code-display').textContent = teacherGameCode;
  $('btn-close-game').classList.remove('hidden');
  updateTeacherViews();
  $('chat-fab').classList.remove('hidden');
  if (listenerRef) listenerRef.off();
  listenerRef = gameRef;
  gameRef.on('value', snap => {
    const game = snap.val();
    if (!game) {
      $('teacher-game').classList.add('hidden');
      $('teacher-no-game').classList.remove('hidden');
      $('btn-close-game').classList.add('hidden');
      $('chat-fab').classList.add('hidden');
      closeChat();
      return;
    }
    liveGameState = game;
    updateTeacherUI(game);
  });
}

function updateTeacherUI(game) {
  const playersArr = game.players ? Object.entries(game.players).map(([id, p]) => ({ id, ...p })) : [];
  $('player-count').textContent = 'Players: ' + playersArr.length;

  const waitingFull = $('teacher-waiting-full');
  waitingFull.innerHTML = '';
  if (playersArr.length === 0) {
    waitingFull.innerHTML = '<li>No players yet</li>';
  } else {
    playersArr.forEach(p => {
      const li = document.createElement('li');
      li.textContent = `${p.name} — Visitor: ${p.playedDetective ? '✅' : '❌'} | Guide: ${p.playedKeeper ? '✅' : '❌'}`;
      waitingFull.appendChild(li);
    });
  }

  if (game.settings) {
    $('setting-time').value = game.settings.questionTime || 10;
    $('setting-maxq').value = game.settings.maxQuestions || 8;
  }

  const chatHash = JSON.stringify(game.chat || []);
  if (chatHash !== lastChatHash) {
    lastChatHash = chatHash;
    renderChat(game);
  } else {
    updateChatBadge(game.chat || []);
  }

  const round = game.currentRound;
  
  // --- Chat Controls Logic ---
  if (round) {
    const chat = game.chat || [];
    const lastMsg = chat[chat.length - 1];
    const hasPendingQuestion = lastMsg && lastMsg.type === 'question';
    
    if (hasPendingQuestion) {
      $('chat-question-select').disabled = true;
      $('btn-send-question').classList.add('hidden');
      $('btn-send-answer').classList.remove('hidden');
    } else {
      $('chat-question-select').disabled = false;
      $('btn-send-answer').classList.add('hidden');
      
      if (!round.questionActive) {
        $('btn-send-question').classList.remove('hidden');
        $('btn-send-question').disabled = $('chat-question-select').value === '';
        $('chat-timer-display').textContent = '--s';
      }
    }
  }
  // ---------------------------

  if (!round) {
    $('round-info').textContent = 'No active round. Click "Start Round".';
    $('teacher-question-count').textContent = '0 / 0';
    $('teacher-timer').textContent = '--';
    $('teacher-secret-img').style.display = 'none';
    $('teacher-secret-zoom').style.display = 'none';
    $('teacher-secret-placeholder').textContent = '—';
    $('teacher-secret-placeholder').style.display = 'block';
    $('teacher-detective-rooms').innerHTML = '';
    $('teacher-det-guess').textContent = '—';
    $('teacher-keeper-img').style.display = 'none';
    $('teacher-keeper-zoom').style.display = 'none';
    $('teacher-keeper-placeholder').textContent = '—';
    const lbHash = JSON.stringify(game.scores || {});
    if (lbHash !== lastLeaderboardHash) {
      lastLeaderboardHash = lbHash;
      renderLeaderboard(game, 'leaderboard-body');
    }
    updateSmartButton();
    return;
  }

  const detectiveName = playersArr.find(p => p.id === round.detective)?.name || round.detective;
  const keeperName = playersArr.find(p => p.id === round.keeper)?.name || round.keeper;

  const roundHash = `${game.roundNumber}|${round.phaseNum}|${round.phase}|${round.detective}|${round.keeper}|${round.secretRoom}|${round.questionsAsked}|${round.maxQuestions}`;
  if (roundHash !== lastTeacherRoundHash) {
    lastTeacherRoundHash = roundHash;
    $('round-info').innerHTML = `
      <strong>Round #${game.roundNumber || 0} — Phase ${round.phaseNum || 1} / 2</strong><br>
      <strong>Visitor:</strong> ${detectiveName}<br>
      <strong>Guide:</strong> ${keeperName}<br>
      <strong>Status:</strong> ${round.phase === 'guessing' ? 'Guessing' : round.phase === 'ended' ? 'Phase ended' : 'Asking questions'}
    `;
    $('teacher-question-count').textContent =
      `${(round.questionsAsked || 0)} / ${(round.maxQuestions || 8)}`;

    const secretImg = $('teacher-secret-img');
    const secretZoom = $('teacher-secret-zoom');
    const secretPlaceholder = $('teacher-secret-placeholder');
    if (round.secretRoom) {
      secretImg.src = `images/city${round.secretRoom}.jpg`;
      secretImg.style.display = 'block';
      secretImg.onclick = () => openLightbox(secretImg.src);
      secretZoom.style.display = 'flex';
      secretZoom.onclick = () => openLightbox(secretImg.src);
      secretPlaceholder.style.display = 'none';
    } else {
      secretImg.style.display = 'none';
      secretZoom.style.display = 'none';
      secretPlaceholder.style.display = 'block';
      secretPlaceholder.textContent = '—';
    }

    $('teacher-keeper-name').textContent = keeperName;
    if (round.secretRoom) {
      $('teacher-keeper-img').src = `images/city${round.secretRoom}.jpg`;
      $('teacher-keeper-img').style.display = 'block';
      $('teacher-keeper-img').onclick = () => openLightbox(`images/city${round.secretRoom}.jpg`);
      $('teacher-keeper-zoom').style.display = 'flex';
      $('teacher-keeper-zoom').onclick = () => openLightbox(`images/city${round.secretRoom}.jpg`);
      $('teacher-keeper-placeholder').style.display = 'none';
    }
  }

  const marksHash = JSON.stringify(round.marks || {});
  if (marksHash !== lastMarksHash) {
    lastMarksHash = marksHash;
    $('teacher-det-name').textContent = detectiveName;
    renderTeacherDetectiveRooms(round);
  }

  const lbHash = JSON.stringify(game.scores || {});
  if (lbHash !== lastLeaderboardHash) {
    lastLeaderboardHash = lbHash;
    renderLeaderboard(game, 'leaderboard-body');
  }

  updateSmartButton();
  checkForEvents(game);
  checkBotGuess(game);
  updateCountdown();
}

function renderTeacherDetectiveRooms(round) {
  const grid = $('teacher-detective-rooms');
  const marks = round.marks || {};
  grid.innerHTML = '';
  for (let i = 1; i <= 6; i++) {
    const div = document.createElement('div');
    div.className = 'room';
    const m = marks[i];
    if (m === 'x') div.classList.add('marked');
    if (m === 'check') div.classList.add('guessed');
    div.innerHTML = `
      <div class="room-img-wrap">
        <img src="images/city${i}.jpg" alt="City ${i}" onerror="this.style.display='none'">
      </div>
      <div class="room-num">${i} ${m === 'x' ? '❌' : m === 'check' ? '✅' : ''}</div>
    `;
    grid.appendChild(div);
  }
  const guessed = Object.entries(marks).filter(([k, v]) => v === 'check').map(([k]) => k);
  $('teacher-det-guess').textContent = guessed.length ? `City ${guessed.join(', ')}` : '—';
}

// ---------- Countdown ----------
let countdownInterval = null;
function updateCountdown() {
  if (countdownInterval) return;
  countdownInterval = setInterval(() => {
    if (!gameRef) return;
    gameRef.child('currentRound').once('value').then(snap => {
      const round = snap.val();
      if (!round) {
        if ($('teacher-timer')) $('teacher-timer').textContent = '--';
        if ($('student-timer')) $('student-timer').textContent = '--';
        if ($('chat-timer-display')) $('chat-timer-display').textContent = '--s';
        return;
      }
      if (round.questionActive && round.questionEndsAt) {
        const remaining = Math.max(0, Math.ceil((round.questionEndsAt - Date.now()) / 1000));
        if ($('teacher-timer')) $('teacher-timer').textContent = remaining;
        if ($('student-timer')) $('student-timer').textContent = remaining;
        if ($('chat-timer-display')) $('chat-timer-display').textContent = remaining + 's';

        if (remaining === 0 && !round.questionExpired) {
          finalizeQuestion();
        }
      } else {
        if ($('teacher-timer')) $('teacher-timer').textContent = '--';
        if ($('student-timer')) $('student-timer').textContent = '--';
        if ($('chat-timer-display')) $('chat-timer-display').textContent = '--s';
      }
    });
  }, 1000);
}

// ============================================================
// SMART BUTTON
// ============================================================
function updateSmartButton() {
  const btn = $('btn-smart-action');
  if (!btn) return;
  const game = liveGameState;
  if (!game) { btn.textContent = '▶ Start Round'; btn.className = 'btn btn-primary'; btn.disabled = false; return; }

  const round = game.currentRound;
  if (!round || round.phase === 'ended') {
    btn.textContent = '▶ Start Round';
    btn.className = 'btn btn-primary';
    btn.disabled = false;
  } else {
    btn.textContent = '🎮 Round in Progress (Use Chat)';
    btn.className = 'btn btn-secondary';
    btn.disabled = true;
  }
}

let smartButtonLocked = false;

function unlockSmartButton() {
  smartButtonLocked = false;
  const btn = $('btn-smart-action');
  if (btn) btn.disabled = false;
}

$('btn-smart-action').onclick = () => {
  if (smartButtonLocked) return;
  if (!teacherGameCode) return alert('Create a game first');
  smartButtonLocked = true;
  const btn = $('btn-smart-action');
  if (btn) btn.disabled = true;

  gameRef.once('value').then(snap => {
    const game = snap.val();
    if (!game) { unlockSmartButton(); return; }
    const round = game.currentRound;
    if (!round || round.phase === 'ended') { startNewRound(); return; }
  }).catch(() => unlockSmartButton());
};

function startNewRound() {
  gameRef.once('value').then(snap => {
    const game = snap.val();
    const playersArr = game.players
      ? Object.entries(game.players).map(([id, p]) => ({ id, ...p }))
      : [];
    
    const available = playersArr.filter(p => !(p.playedDetective && p.playedKeeper));
    let shuffled = available.sort(() => Math.random() - 0.5);
    
    let p1 = shuffled[0];
    let p2 = shuffled[1];
    
    if (available.length === 1) {
      p1 = shuffled[0];
      p2 = { id: 'bot_player', name: '🤖 Bot', playedDetective: false, playedKeeper: false };
    } else if (available.length === 0) {
      alert('All students have played both roles!');
      unlockSmartButton();
      return;
    }

    let detective, keeper;
    if (p1.playedDetective && !p1.playedKeeper) { detective = p2; keeper = p1; }
    else if (p2.playedDetective && !p2.playedKeeper) { detective = p1; keeper = p2; }
    else { detective = p1; keeper = p2; }

    const secretRoom = Math.floor(Math.random() * 6) + 1;
    const roundNum = (game.roundNumber || 0) + 1;
    const settings = game.settings || { questionTime: 10, maxQuestions: 8 };

    gameRef.child('currentRound').set({
      detective: detective.id,
      keeper: keeper.id,
      secretRoom: secretRoom,
      questionsAsked: 0,
      maxQuestions: settings.maxQuestions,
      questionTime: settings.questionTime,
      questionActive: false,
      questionStartedAt: 0,
      questionEndsAt: 0,
      questionExpired: false,
      totalQuestionTime: 0,
      phase: 'asking',
      phaseNum: 1,
      attempts: 0,
      marks: {}
    });
    gameRef.child('roundNumber').set(roundNum);
    gameRef.child('players/' + detective.id + '/playedDetective').set(true);
    gameRef.child('players/' + keeper.id + '/playedKeeper').set(true);
    
    if (detective.id === 'bot_player') {
      gameRef.child('players/bot_player').set({ id: 'bot_player', name: '🤖 Bot', playedDetective: true, playedKeeper: false });
    }
    if (keeper.id === 'bot_player') {
      gameRef.child('players/bot_player').set({ id: 'bot_player', name: '🤖 Bot', playedDetective: false, playedKeeper: true });
    }

    gameRef.child('chat').set([]);
    lastMarksHash = '';
    lastChatHash = '';
    lastTeacherRoundHash = '';
    lastStudentRoundHash = '';
    lastSeenChatIndex = 0;
    $('chat-question-select').value = '';
    $('chat-question-select').disabled = false;
    $('btn-send-question').classList.remove('hidden');
    $('btn-send-question').disabled = true;
    $('btn-send-answer').classList.add('hidden');
    updateChatBadge([]);
    if (botGuessTimeout) { clearTimeout(botGuessTimeout); botGuessTimeout = null; }
    unlockSmartButton();
    showToast('🎮 New round started!', 'success', 'success');
  }).catch(() => unlockSmartButton());
}

// ============================================================
// CHAT (Popup)
// ============================================================
function openChat() {
  chatOpen = true;
  $('chat-popup').classList.remove('hidden');
  lastSeenChatIndex = (liveGameState?.chat || []).length;
  updateChatBadge(liveGameState?.chat || []);
}
function closeChat() {
  chatOpen = false;
  $('chat-popup').classList.add('hidden');
}
$('chat-fab').onclick = () => {
  if (chatOpen) closeChat(); else openChat();
};
$('chat-close').onclick = closeChat;

function updateChatBadge(chat) {
  const badge = $('chat-badge');
  if (!badge) return;
  if (chat.length < lastSeenChatIndex) lastSeenChatIndex = 0;

  const unread = Math.max(0, chat.length - lastSeenChatIndex);
  if (unread > 0 && !chatOpen) {
    badge.textContent = unread > 99 ? '99+' : unread;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

function renderChat(game) {
  const container = $('chat-messages');
  if (!container) return;
  const chat = game.chat || [];

  if (chat.length < lastSeenChatIndex) lastSeenChatIndex = 0;

  container.innerHTML = '';
  if (chat.length === 0) {
    container.innerHTML = '<p class="chat-empty">No clues yet.</p>';
  } else {
    chat.forEach(m => {
      const div = document.createElement('div');
      if (m.type === 'question') {
        div.className = 'chat-bubble chat-bubble-q';
        div.innerHTML = `<div class="chat-author">🔍 ${m.authorName || 'Visitor'}</div><div class="chat-text">${m.text}</div>`;
      } else {
        div.className = 'chat-bubble chat-bubble-a';
        div.innerHTML = `<div class="chat-author">🤫 ${m.authorName || 'Guide'}</div><div class="chat-text">${m.text}</div>`;
      }
      container.appendChild(div);
    });
  }
  container.scrollTop = container.scrollHeight;

  if (currentRole === 'teacher') {
    $('chat-teacher-controls').classList.remove('hidden');
  } else {
    $('chat-teacher-controls').classList.add('hidden');
  }

  if (chatOpen) {
    lastSeenChatIndex = chat.length;
  }
  updateChatBadge(chat);
}

// المؤقت يبدأ بمجرد ما يفتح القائمة
$('chat-question-select').onmousedown = () => {
  if (!liveGameState?.currentRound?.questionActive) {
    startQuestion();
  }
};

// بمجرد اختيار السؤال، الوقت يقف فوراً والزرار يتفعل
$('chat-question-select').onchange = (e) => {
  const q = e.target.value;
  if (q) {
    finalizeQuestion();
    $('btn-send-question').disabled = false;
  } else {
    $('btn-send-question').disabled = true;
  }
};

// دالة بدء المؤقت
function startQuestion() {
  gameRef.once('value').then(snap => {
    const game = snap.val();
    const round = game.currentRound;
    if (!round || round.phase === 'ended') return;
    if (round.questionActive) return;

    const duration = round.questionTime || 10;
    const startAt = Date.now();
    
    gameRef.child('currentRound').update({
      questionActive: true,
      questionStartedAt: startAt,
      questionEndsAt: startAt + duration * 1000,
      questionExpired: false
    });
    showToast('⏱ Timer started!', 'info', 'info');
  });
}

// دالة إنهاء المؤقت
function finalizeQuestion() {
  return gameRef.child('currentRound').once('value').then(snap => {
    const round = snap.val();
    if (!round || !round.questionActive) return Promise.resolve();
    
    const elapsed = round.questionStartedAt
      ? Math.round((Date.now() - round.questionStartedAt) / 1000)
      : (round.questionTime || 10);
      
    return gameRef.child('currentRound').update({
      questionActive: false,
      questionExpired: true,
      questionStartedAt: 0,
      questionEndsAt: 0,
      totalQuestionTime: (round.totalQuestionTime || 0) + elapsed,
      questionsAsked: (round.questionsAsked || 0) + 1
    });
  });
}

// إرسال السؤال (بيسجل السؤال بس، عشان الوقت اتقفل خلاص في onchange)
$('btn-send-question').onclick = () => {
  if (!teacherGameCode) return;
  const q = $('chat-question-select').value;
  if (!q) return alert('Choose a question first');
  
  const game = liveGameState;
  const round = game.currentRound;
  if (!round) return alert('Start a round first');
  const players = game.players || {};
  const detectiveName = players[round.detective]?.name || 'Visitor';

  $('chat-question-select').disabled = true;
  $('btn-send-question').disabled = true;
  $('btn-send-question').classList.add('hidden');
  $('btn-send-answer').classList.remove('hidden');
  $('btn-send-answer').disabled = false;

  gameRef.child('chat').transaction(chat => {
    if (!chat) chat = [];
    chat.push({
      type: 'question',
      text: q,
      authorName: detectiveName,
      timestamp: Date.now()
    });
    return chat;
  }).then(() => {
    showToast('📤 Question sent!', 'success', 'success');
  });
};

// إرسال الإجابة
$('btn-send-answer').onclick = () => {
  if (!teacherGameCode) return;
  const game = liveGameState;
  const round = game.currentRound;
  if (!round) return alert('Start a round first');
  const players = game.players || {};
  const keeperName = players[round.keeper]?.name || 'Guide';

  const chat = game.chat || [];
  let lastQuestion = '';
  for(let i = chat.length - 1; i >= 0; i--) {
    if (chat[i].type === 'question') {
      lastQuestion = chat[i].text;
      break;
    }
  }

  const cityNum = round.secretRoom;
  const answer = QUESTION_ANSWERS[lastQuestion]?.[cityNum] || '?';

  $('btn-send-answer').disabled = true;
  $('btn-send-answer').classList.add('hidden');
  $('btn-send-question').classList.remove('hidden');
  $('chat-question-select').value = '';
  $('chat-question-select').disabled = false;
  $('chat-timer-display').textContent = '--s';

  gameRef.child('chat').transaction(chat => {
    if (!chat) chat = [];
    chat.push({
      type: 'answer',
      text: answer,
      authorName: keeperName,
      timestamp: Date.now()
    });
    return chat;
  }).then(() => {
    showToast('📤 Answer sent!', 'success', 'success');
  });
};

// دالة فحص البوت
function checkBotGuess(game) {
  const round = game.currentRound;
  if (!round || round.phase === 'ended' || round.detective !== 'bot_player') {
    return;
  }
  if (round.attempts > 0) return;

  const questionsAsked = round.questionsAsked || 0;
  
  if (questionsAsked >= 2 && !botGuessTimeout) {
    botGuessTimeout = setTimeout(() => {
      botGuessTimeout = null;
      
      gameRef.once('value').then(snap => {
        const currentGame = snap.val();
        const currentRound = currentGame?.currentRound;
        if (!currentRound || currentRound.phase === 'ended' || currentRound.detective !== 'bot_player' || currentRound.attempts > 0) return;

        const randomCity = Math.floor(Math.random() * 6) + 1;
        const attempts = (currentRound.attempts || 0) + 1;
        
        gameRef.child('currentRound/attempts').set(attempts);
        gameRef.child('currentRound/marks/' + randomCity).set('check');

        gameRef.child('chat').transaction(chat => {
          if (!chat) chat = [];
          chat.push({
            type: 'question',
            text: `I think the secret city is City ${randomCity}!`,
            authorName: '🤖 Bot',
            timestamp: Date.now()
          });
          return chat;
        });

        if (randomCity === currentRound.secretRoom) {
          endPhase(currentGame, currentRound, `🤖 Bot guessed correctly! It was City ${randomCity}.`);
        } else if (attempts >= 2) {
          endPhase(currentGame, currentRound, `🤖 Bot guessed wrong twice. The city was City ${currentRound.secretRoom}.`);
        } else {
          showToast('🤖 Bot guessed wrong! One attempt left.', 'error', 'error');
        }
      });
    }, 1000);
  }
}

// ============================================================
// STUDENT
// ============================================================
function initStudentScreen() {
  myPlayerId = sessionStorage.getItem('playerId');
  gameRef = db.ref('games/' + myCode);
  $('chat-fab').classList.remove('hidden');
  if (listenerRef) listenerRef.off();
  listenerRef = gameRef;
  gameRef.on('value', snap => {
    const game = snap.val();
    if (!game) {
      $('student-game').classList.add('hidden');
      $('student-waiting').classList.remove('hidden');
      $('waiting-players').textContent = 'The game has ended.';
      $('waiting-spectator-area').classList.add('hidden');
      $('chat-fab').classList.add('hidden');
      closeChat();
      return;
    }
    liveGameState = game;
    updateStudentUI(game);
  });
  updateCountdown();
}

function updateStudentUI(game) {
  const round = game.currentRound;
  const players = game.players ? Object.entries(game.players).map(([id, p]) => ({ id, ...p })) : [];
  const statusbar = $('student-statusbar');

  const chatHash = JSON.stringify(game.chat || []);
  if (chatHash !== lastChatHash) {
    lastChatHash = chatHash;
    renderChat(game);
  } else {
    updateChatBadge(game.chat || []);
  }

  if (!round) {
    statusbar.classList.add('hidden');
    $('student-waiting').classList.remove('hidden');
    $('student-game').classList.add('hidden');
    $('student-result').classList.add('hidden');
    $('waiting-players').textContent = `${players.length} player(s) in lobby`;
    $('waiting-spectator-area').classList.add('hidden');
    return;
  }

  const amDetective = round.detective === myPlayerId;
  const amKeeper = round.keeper === myPlayerId;
  const detName = players.find(p => p.id === round.detective)?.name || '?';
  const keepName = players.find(p => p.id === round.keeper)?.name || '?';

  statusbar.classList.remove('hidden');
  $('student-question-count').textContent =
    `${round.questionsAsked || 0} / ${round.maxQuestions || 8}`;
  $('student-playing-names').textContent = `🔍 ${detName} | 🤫 ${keepName}`;

  $('student-game').classList.add('hidden');
  $('detective-area').classList.add('hidden');
  $('keeper-area').classList.add('hidden');
  $('spectator-area').classList.add('hidden');

  if (round.phase === 'ended') {
    $('student-waiting').classList.add('hidden');
    $('student-game').classList.remove('hidden');
    $('student-role-title').textContent = '✅ Phase Ended';
    $('student-role-desc').textContent = `The secret city was City ${round.secretRoom}. Waiting for the next phase...`;
    checkForEvents(game);
    return;
  }

  if (!amDetective && !amKeeper) {
    $('student-waiting').classList.remove('hidden');
    $('waiting-spectator-area').classList.remove('hidden');
    $('spect-detective-2').textContent = detName;
    $('spect-keeper-2').textContent = keepName;
    const marksHash = JSON.stringify(round.marks || {});
    if (marksHash !== lastMarksHash) {
      lastMarksHash = marksHash;
      renderSpectatorRooms($('waiting-detective-rooms'), round);
      const guessed = Object.entries(round.marks || {}).filter(([k, v]) => v === 'check').map(([k]) => k);
      $('waiting-det-guess').textContent = guessed.length ? `City ${guessed.join(', ')}` : '—';
    }
    checkForEvents(game);
    return;
  }

  $('student-waiting').classList.add('hidden');
  $('student-game').classList.remove('hidden');

  const outOfQuestions = (round.questionsAsked || 0) >= (round.maxQuestions || 8);
  if (amDetective) {
    $('student-role-title').textContent = '🔍 You are the Visitor';
    if (outOfQuestions) {
      $('student-role-desc').textContent = '⏰ You have used all your questions. Guess the Secret City now!';
    } else if (round.phase === 'guessing') {
      $('student-role-desc').textContent = 'Guess the Secret City now!';
    } else {
      $('student-role-desc').textContent = 'Find the Secret City! Mark impossible cities with ❌, mark ONE with ✅, then Confirm.';
    }
    $('detective-area').classList.remove('hidden');
    const marksHash = JSON.stringify(round.marks || {});
    if (marksHash !== lastMarksHash) {
      lastMarksHash = marksHash;
      renderRoomsGrid($('rooms-grid'), true);
    }
  } else if (amKeeper) {
    $('student-role-title').textContent = '🤫 You are the Guide';
    $('student-role-desc').textContent = 'Your secret city is shown below. Answer the Visitor\'s questions.';
    $('keeper-area').classList.remove('hidden');
    const keeperImg = $('keeper-secret-img');
    const keeperZoom = $('keeper-secret-zoom');
    keeperImg.src = `images/city${round.secretRoom}.jpg`;
    keeperImg.style.display = 'block';
    keeperImg.onclick = () => openLightbox(keeperImg.src);
    keeperZoom.style.display = 'flex';
    keeperZoom.onclick = () => openLightbox(keeperImg.src);
    $('keeper-secret-placeholder').style.display = 'none';
  }

  const confirmBtn = $('btn-confirm-guess');
  if (confirmBtn) confirmBtn.disabled = guessedRooms.size !== 1 || round.phase === 'ended';
  checkForEvents(game);
}

function renderSpectatorRooms(grid, round) {
  const marks = round.marks || {};
  grid.innerHTML = '';
  for (let i = 1; i <= 6; i++) {
    const div = document.createElement('div');
    div.className = 'room';
    const m = marks[i];
    if (m === 'x') div.classList.add('marked');
    if (m === 'check') div.classList.add('guessed');
    div.innerHTML = `
      <div class="room-img-wrap">
        <img src="images/city${i}.jpg" alt="City ${i}" onerror="this.style.display='none'">
        <span class="zoom-btn" data-zoom="${i}">🔍</span>
      </div>
      <div class="room-num">${i} ${m === 'x' ? '❌' : m === 'check' ? '✅' : ''}</div>
    `;
    div.querySelector('.zoom-btn').onclick = (e) => {
      e.stopPropagation();
      openLightbox(`images/city${i}.jpg`);
    };
    div.querySelector('img').onclick = (e) => {
      e.stopPropagation();
      openLightbox(`images/city${i}.jpg`);
    };
    grid.appendChild(div);
  }
}

function renderRoomsGrid(grid, interactive) {
  grid.innerHTML = '';
  for (let i = 1; i <= 6; i++) {
    const div = document.createElement('div');
    div.className = 'room';
    div.dataset.room = i;
    let overlay = '';
    if (interactive) {
      const isElim = eliminatedRooms.has(i);
      const isGuess = guessedRooms.has(i);
      if (isElim) div.classList.add('marked');
      if (isGuess) div.classList.add('guessed');
      overlay = `
        <div class="room-actions">
          <button class="act-btn act-x ${isElim?'active':''}" data-act="x" data-room="${i}">❌</button>
          <button class="act-btn act-check ${isGuess?'active':''}" data-act="check" data-room="${i}">✅</button>
        </div>
      `;
    }
    div.innerHTML = `
      <div class="room-img-wrap">
        <img src="images/city${i}.jpg" alt="City ${i}" onerror="this.style.display='none'">
        <span class="zoom-btn" data-zoom="${i}">🔍</span>
      </div>
      <div class="room-num">${i}</div>
      ${overlay}
    `;
    div.querySelector('.zoom-btn').onclick = (e) => {
      e.stopPropagation();
      openLightbox(`images/city${i}.jpg`);
    };
    div.querySelector('img').onclick = (e) => {
      e.stopPropagation();
      openLightbox(`images/city${i}.jpg`);
    };
    if (interactive) {
      div.querySelector('.act-x').onclick = (e) => {
        e.stopPropagation();
        const marks = liveGameState?.currentRound?.marks || {};
        if (marks[i] === 'x') {
          gameRef.child('currentRound/marks/' + i).remove();
          eliminatedRooms.delete(i);
        } else {
          gameRef.child('currentRound/marks/' + i).set('x');
          eliminatedRooms.add(i);
        }
        renderRoomsGrid(grid, true);
      };
      div.querySelector('.act-check').onclick = (e) => {
        e.stopPropagation();
        const marks = liveGameState?.currentRound?.marks || {};
        if (marks[i] === 'check') {
          gameRef.child('currentRound/marks/' + i).remove();
          guessedRooms.delete(i);
        } else {
          gameRef.child('currentRound/marks/' + i).set('check');
          guessedRooms.add(i);
        }
        renderRoomsGrid(grid, true);
      };
    }
    grid.appendChild(div);
  }
  const confirmBtn = $('btn-confirm-guess');
  if (confirmBtn) confirmBtn.disabled = guessedRooms.size !== 1;
}

$('btn-confirm-guess').onclick = () => {
  if (guessedRooms.size !== 1) {
    alert('Mark exactly ONE city with ✅ before confirming.');
    return;
  }
  const selected = [...guessedRooms][0];
  gameRef.once('value').then(snap => {
    const game = snap.val();
    const round = game.currentRound;
    if (!round || round.phase === 'ended') {
      alert('This phase has already ended.');
      return;
    }
    const correct = round.secretRoom === selected;
    const attempts = (round.attempts || 0) + 1;
    gameRef.child('currentRound/attempts').set(attempts);

    if (correct) {
      saveScore(game, round.detective, round.questionsAsked, attempts, round.totalQuestionTime, true);
      endPhase(game, round, `🎉 Correct! It was City ${selected}.`);
    } else if (attempts >= 2) {
      saveScore(game, round.detective, null, attempts, round.totalQuestionTime, false);
      endPhase(game, round, `❌ Wrong twice. The city was City ${round.secretRoom}. You're out of ranking for this phase.`);
    } else {
      showStudentResult(false, `❌ Wrong! One attempt left.`);
      showToast('❌ Wrong guess! One attempt left.', 'error', 'error');
      guessedRooms.clear();
      renderRoomsGrid($('rooms-grid'), true);
    }
  });
};

function endPhase(game, round, message) {
  if (botGuessTimeout) { clearTimeout(botGuessTimeout); botGuessTimeout = null; }
  
  const phaseNum = round.phaseNum || 1;
  if (phaseNum === 1) {
    const newSecret = Math.floor(Math.random() * 6) + 1;
    gameRef.child('currentRound').update({
      detective: round.keeper,
      keeper: round.detective,
      secretRoom: newSecret,
      questionsAsked: 0,
      questionActive: false,
      questionStartedAt: 0,
      questionEndsAt: 0,
      questionExpired: false,
      totalQuestionTime: 0,
      phase: 'asking',
      phaseNum: 2,
      attempts: 0,
      marks: {}
    }).then(() => {
      gameRef.child('players/' + round.detective + '/playedKeeper').set(true);
      gameRef.child('players/' + round.keeper + '/playedDetective').set(true);
      gameRef.child('chat').set([]);
      lastMarksHash = '';
      lastChatHash = '';
      lastTeacherRoundHash = '';
      lastStudentRoundHash = '';
      lastSeenChatIndex = 0;
      $('chat-question-select').value = '';
      $('chat-question-select').disabled = false;
      $('btn-send-question').classList.remove('hidden');
      $('btn-send-question').disabled = true;
      $('btn-send-answer').classList.add('hidden');
      updateChatBadge([]);
      showStudentResult(true, message + ' Phase 2 starting — roles swapped!');
      showToast(message + ' — Phase 2 starting!', 'success', 'success');
    });
  } else {
    gameRef.child('currentRound/phase').set('ended');
    showStudentResult(true, message + ' Round complete. Waiting for teacher to start a new round.');
    showToast(message + ' — Round complete!', 'success', 'success');
  }
}

function saveScore(game, playerId, questions, attempts, totalTime, isCorrect) {
  if (playerId === 'bot_player') return; 

  const scores = game.scores || {};
  const phaseNum = game.currentRound?.phaseNum || 1;
  const key = playerId + '_round' + (game.roundNumber || 0) + '_phase' + phaseNum;
  scores[key] = {
    playerId,
    questions: questions || 0,
    attempts,
    correct: isCorrect,
    round: game.roundNumber || 0,
    phase: phaseNum,
    totalTime: totalTime || 0
  };
  gameRef.child('scores').set(scores);
}

function showStudentResult(success, text) {
  $('student-result').classList.remove('hidden');
  $('result-title').textContent = success ? '✅' : '❌';
  $('result-text').textContent = text;
}

function checkForEvents(game) {
  const round = game.currentRound;
  if (!round) { lastRound = null; return; }
  if (!lastRound) {
    lastPhase = round.phase;
    lastPhaseNum = round.phaseNum || 1;
    lastQuestionActive = round.questionActive;
    lastRound = round;
    return;
  }
  if (round.questionActive && !lastQuestionActive) {
    showToast('⏱ Question started!', 'info', 'info');
  }
  if (!round.questionActive && lastQuestionActive && round.questionExpired) {
    showToast('⏰ Time is up! Question counted.', 'error', 'error');
  }
  lastQuestionActive = round.questionActive;
  if (round.phase === 'ended' && lastPhase !== 'ended') {
    showToast('✅ Phase ended!', 'success', 'success');
  }
  if ((round.phaseNum || 1) !== lastPhaseNum && round.phase !== 'ended') {
    showToast('🔄 Phase ' + round.phaseNum + ' starting — roles swapped!', 'info', 'info');
  }
  lastPhase = round.phase;
  lastPhaseNum = round.phaseNum || 1;
  lastRound = round;
}

// ============================================================
// LIGHTBOX
// ============================================================
function openLightbox(src) {
  $('lightbox-img').src = src;
  $('lightbox').classList.remove('hidden');
}
$('lightbox').onclick = () => {
  $('lightbox').classList.add('hidden');
};

// ============================================================
// LEADERBOARD
// ============================================================
function renderLeaderboard(game, tbodyId) {
  const tbody = $(tbodyId);
  if (!tbody) return;
  tbody.innerHTML = '';
  const scores = game.scores ? Object.values(game.scores) : [];

  const players = game.players || {};
  const playerData = {};
  Object.keys(players).forEach(id => {
    if (id === 'bot_player') return; 
    
    playerData[id] = {
      id,
      name: players[id].name || id,
      questions: 0,
      totalTime: 0,
      bestAttempts: 3,
      hasCorrect: false,
      played: false
    };
  });

  scores.forEach(s => {
    if (s.playerId === 'bot_player') return; 
    if (!playerData[s.playerId]) {
      playerData[s.playerId] = {
        id: s.playerId,
        name: players[s.playerId]?.name || s.playerId,
        questions: 0,
        totalTime: 0,
        bestAttempts: 3,
        hasCorrect: false,
        played: false
      };
    }
    const d = playerData[s.playerId];
    d.played = true;
    if (s.correct) {
      d.hasCorrect = true;
      d.questions += s.questions;
      d.totalTime += (s.totalTime || 0);
      d.bestAttempts = Math.min(d.bestAttempts, s.attempts);
    }
  });

  const firstTry = [];
  const secondTry = [];
  const failed = [];
  const notPlayed = [];

  Object.values(playerData).forEach(d => {
    if (!d.played) {
      notPlayed.push(d);
    } else if (!d.hasCorrect) {
      failed.push(d);
    } else if (d.bestAttempts === 1) {
      firstTry.push(d);
    } else {
      secondTry.push(d);
    }
  });

  const sortFn = (a, b) => {
    if (a.questions !== b.questions) return a.questions - b.questions;
    if (a.totalTime !== b.totalTime) return a.totalTime - b.totalTime;
    return 0;
  };
  firstTry.sort(sortFn);
  secondTry.sort(sortFn);
  notPlayed.sort((a, b) => a.name.localeCompare(b.name));

  const addRow = (rank, item, statusText) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${rank}</td>
      <td>${item.name}</td>
      <td>${item.questions}</td>
      <td>${item.totalTime}s</td>
      <td>${statusText}</td>
    `;
    tbody.appendChild(tr);
  };

  let rank = 1;
  firstTry.forEach((item, idx) => {
    if (idx > 0) {
      const prev = firstTry[idx - 1];
      if (prev.questions !== item.questions || prev.totalTime !== item.totalTime) {
        rank = idx + 1;
      }
    } else {
      rank = 1;
    }
    addRow(rank, item, '✅ First try');
  });

  secondTry.forEach((item, idx) => {
    const r = firstTry.length + idx + 1;
    addRow(r, item, '⚠️ Second try');
  });

  failed.forEach(item => {
    addRow('—', item, '❌ Failed');
  });

  notPlayed.forEach(item => {
    addRow('—', item, '⏳ Not played');
  });

  if (Object.keys(playerData).length === 0) {
    tbody.innerHTML = '<tr><td colspan="5">No players yet</td></tr>';
  }
}
