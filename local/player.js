const socket = io();
const params = new URLSearchParams(location.search);
let roomCode = params.get('room')?.toUpperCase() || localStorage.getItem('buzzer_local_room') || '';
let token = localStorage.getItem('buzzer_local_token');
let displayName = localStorage.getItem('buzzer_local_name') || '';
let room;
let previousScore = 0;
let namesData;
let previousState;
let previousWinner;
let pingTimerId = null;
let openRefreshTimerId = null;
let clockOffset = null;
let clockSamples = [];
let lastRoomReceivedAt = null;
let rejoinCandidates = [];
let lastTrueFalseAnswer = null;
let lastSeasonAnswer = null;
let authenticated = false;
let clockReady = false;
let syncGeneration = 0;
let pendingAction = null;
let lastClockSampleAt = null;
const seasonLabels = { spring: '春', summer: '夏', autumn: '秋', winter: '冬', newyear: '新年' };

const el = id => document.getElementById(id);
el('room').value = roomCode;

fetch('/assets/data/names.json')
    .then(response => response.json())
    .then(data => { namesData = data; })
    .catch(() => { namesData = { modifiers: [''], characters: ['Player'] }; });

el('room').addEventListener('input', event => {
    event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
});

el('checkRoomButton').onclick = () => {
    roomCode = el('room').value.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(roomCode)) return alert('ルームコードは6文字です');
    localStorage.setItem('buzzer_local_room', roomCode);
    loadRejoinCandidates(showNameSelection);
};

function showNameSelection() {
    el('roomCodeSection').classList.add('hidden');
    el('nameSection').classList.remove('hidden');
    const savedCandidate = token && displayName
        ? [{ playerToken: token, displayName, saved: true }]
        : [];
    const candidatesByToken = new Map([...savedCandidate, ...rejoinCandidates].map(player => [player.playerToken, player]));
    const candidates = Array.from(candidatesByToken.values());
    if (candidates.length) {
        el('reconnectHint').className = 'mb-md';
        el('reconnectHint').innerHTML = `
            <p class="text-secondary mb-sm">復帰する名前を選ぶか、新しい名前で参加してください。</p>
            <div class="name-options mb-md">
                ${candidates.map(player => `
                    <button class="name-option" data-rejoin-token="${escapeHtml(player.playerToken)}" data-rejoin-name="${escapeHtml(player.displayName)}">
                        ${escapeHtml(player.displayName)}で復帰${player.saved ? '（この端末）' : ''}
                    </button>
                `).join('')}
            </div>
            <button class="btn btn-secondary" id="newPlayerButton" style="width:100%;">別の名前で新しく参加</button>
        `;
        el('reconnectHint').querySelectorAll('[data-rejoin-token]').forEach(button => {
            button.onclick = () => {
                token = button.dataset.rejoinToken;
                joinAs(button.dataset.rejoinName, { reconnect: true, fallbackToNameSelection: true });
            };
        });
        el('newPlayerButton').onclick = () => {
            token = null;
            generateNameOptions();
        };
    } else {
        el('reconnectHint').classList.add('hidden');
        el('reconnectHint').innerHTML = '';
    }
    generateNameOptions();
}

function loadRejoinCandidates(callback) {
    socket.emit('rejoinCandidates', { roomCode }, result => {
        if (!result?.success) {
            alert('ルームが見つかりません');
            return;
        }
        rejoinCandidates = result.players || [];
        callback();
    });
}

function generateNameOptions() {
    if (!namesData) {
        setTimeout(generateNameOptions, 100);
        return;
    }
    const names = Array.from({ length: 5 }, () => {
        const modifier = namesData.modifiers[Math.floor(Math.random() * namesData.modifiers.length)];
        const character = namesData.characters[Math.floor(Math.random() * namesData.characters.length)];
        return `${modifier}${character}`;
    });
    el('nameOptions').innerHTML = names.map(name =>
        `<button class="name-option" data-name="${escapeHtml(name)}">${escapeHtml(name)}</button>`).join('');
    el('nameOptions').querySelectorAll('.name-option').forEach(button => {
        button.onclick = () => joinAs(button.dataset.name);
    });
}

el('shuffleNamesButton').onclick = generateNameOptions;

function joinAs(name, options = {}) {
    if (!socket.connected) return;
    displayName = name;
    const eventName = options.reconnect ? 'rejoinRoom' : 'joinRoom';
    const payload = options.reconnect ? { roomCode, token } : { roomCode, token: null, displayName };
    socket.emit(eventName, payload, result => {
        if (!result.success) {
            if (options.fallbackToNameSelection) {
                token = null;
                localStorage.removeItem('buzzer_local_token');
                localStorage.removeItem('buzzer_local_name');
                showNameSelection();
                return;
            }
            alert('ルームが見つかりません');
            return;
        }
        token = result.token;
        roomCode = result.room.roomCode || roomCode;
        localStorage.setItem('buzzer_local_token', token);
        localStorage.setItem('buzzer_local_name', result.player.displayName);
        localStorage.setItem('buzzer_local_room', roomCode);
        displayName = result.player.displayName;
        authenticated = true;
        el('join').classList.add('hidden');
        el('play').classList.remove('hidden');
        el('me').textContent = displayName;
        render(result.room);
        startPing();
    });
}

function startPing() {
    if (pingTimerId) return;
    syncClock();
    setTimeout(syncClock, 120);
    setTimeout(syncClock, 300);
    pingTimerId = setInterval(() => {
        syncClock();
    }, 2000);
}

function syncClock() {
    if (!roomCode || !token || !socket.connected || !authenticated) return;
    if (lastClockSampleAt !== null && performance.now() - lastClockSampleAt > 15000) {
        clockSamples = [];
        clockOffset = null;
        clockReady = false;
    }
    const generation = syncGeneration;
    const clientSentAt = performance.now();
    socket.emit('timeSync', { roomCode, token, clientSentAt }, response => {
        if (!response?.success || generation !== syncGeneration || !socket.connected) return;
        const clientReceivedAt = performance.now();
        const rtt = clientReceivedAt - clientSentAt;
        const clientMidpoint = (clientSentAt + clientReceivedAt) / 2;
        const serverMidpoint = (response.serverReceivedAt + response.serverSentAt) / 2;
        const offset = serverMidpoint - clientMidpoint;
        if (!Number.isFinite(rtt) || !Number.isFinite(offset)) return;
        lastClockSampleAt = performance.now();
        clockSamples.push({ rtt, offset });
        if (clockSamples.length > 8) clockSamples.shift();
        const sortedByRtt = [...clockSamples].sort((a, b) => a.rtt - b.rtt);
        const bestSamples = sortedByRtt.slice(0, Math.min(4, sortedByRtt.length));
        const sortedOffsets = bestSamples.map(sample => sample.offset).sort((a, b) => a - b);
        clockOffset = sortedOffsets[Math.floor(sortedOffsets.length / 2)];
        socket.emit('clockSync', { roomCode, token, rtt, offset: clockOffset }, result => {
            if (generation !== syncGeneration || !socket.connected || !result?.success) return;
            clockReady = clockSamples.length >= 3;
            if (room) render(room);
        });
        if (room?.roomState === 'OPEN') render(room);
    });
}

function estimatedServerNow() {
    if (clockOffset !== null) return performance.now() + clockOffset;
    if (room?.serverTime && lastRoomReceivedAt !== null) return room.serverTime + (performance.now() - lastRoomReceivedAt);
    return Date.now();
}

socket.on('connect', () => {
    const savedName = localStorage.getItem('buzzer_local_name');
    const savedRoom = localStorage.getItem('buzzer_local_room');
    if (!token || !savedName || !savedRoom) return;
    if (el('play').classList.contains('hidden')) return;
    roomCode = params.get('room')?.toUpperCase() || savedRoom;
    displayName = savedName;
    el('room').value = roomCode;
    joinAs(displayName, { reconnect: true, fallbackToNameSelection: false });
});

socket.on('disconnect', () => {
    authenticated = false;
    clockReady = false;
    clockOffset = null;
    clockSamples = [];
    lastClockSampleAt = null;
    syncGeneration += 1;
    pendingAction = null;
    clearInterval(pingTimerId);
    pingTimerId = null;
    if (room) render(room);
    if (!el('play').classList.contains('hidden')) el('status').textContent = '接続が切れました。再接続中...';
});
document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    syncClock();
    setTimeout(syncClock, 120);
    setTimeout(syncClock, 300);
});

el('exit').onclick = () => {
    if (confirm('退出しますか？')) {
        localStorage.removeItem('buzzer_local_token');
        localStorage.removeItem('buzzer_local_name');
        socket.disconnect();
        location.href = 'index.html';
    }
};

function playSound(name) {
    const sound = new Audio(`/assets/sounds/${name}.mp3`);
    sound.play().catch(() => {});
}

function showResult(correct, answerText = '') {
    el('resultIcon').textContent = answerText ? (correct ? answerText : '×') : (correct ? '○' : '×');
    el('resultText').textContent = correct ? '正解！' : '不正解...';
    el('resultIcon').style.color = correct ? 'var(--correct)' : 'var(--wrong)';
    el('resultOverlay').classList.toggle('is-wrong', !correct);
    el('resultOverlay').classList.remove('hidden');
    setTimeout(() => el('resultOverlay').classList.add('hidden'), 1500);
}

function sendGameAction(event, payload, callback) {
    if (!socket.connected || !authenticated || pendingAction || !room?.openId) return;
    if (event !== 'supportVote' && (!clockReady || lastClockSampleAt === null || performance.now() - lastClockSampleAt > 15000)) return;
    const request = { openId: room.openId };
    pendingAction = request;
    render(room);
    socket.timeout(3500).emit(event, { roomCode, token, openId: request.openId, ...payload }, (error, result) => {
        if (pendingAction === request) pendingAction = null;
        if (room?.openId !== request.openId) return;
        if (room) render(room);
        callback?.(error ? { success: false, error: 'NETWORK_TIMEOUT' } : result);
    });
}

function pressBuzzer(event) {
    if (el('buzzer').disabled) return;
    const now = performance.now();
    let pressedAt = event.timeStamp;
    if (pressedAt > 1e12) pressedAt -= performance.timeOrigin;
    if (!Number.isFinite(pressedAt)) pressedAt = now;
    if (pressedAt < 0 || pressedAt > now + 250) return;
    sendGameAction('buzz', { clientPressedAt: pressedAt }, result => {
        if (!result?.success) el('status').textContent = '回答を受け付けられませんでした。通信状態を確認してください';
    });
}
el('buzzer').addEventListener('pointerdown', event => {
    if (event.isPrimary && event.button === 0) pressBuzzer(event);
});
el('buzzer').addEventListener('click', event => {
    if (event.detail === 0) pressBuzzer(event);
});
document.querySelectorAll('[data-answer]').forEach(button => button.onclick = () => sendGameAction('trueFalseAnswer', {
    answer: button.dataset.answer
}, result => {
    if (result?.success) {
        lastTrueFalseAnswer = button.dataset.answer;
        el('trueFalseStatus').textContent = `${button.dataset.answer === 'circle' ? '○' : '×'}で回答しました`;
        document.querySelectorAll('[data-answer]').forEach(answerButton => answerButton.disabled = true);
    } else {
        el('trueFalseStatus').textContent = '回答を受け付けられませんでした';
    }
}));
document.querySelectorAll('[data-season-answer]').forEach(button => button.onclick = () => sendGameAction('seasonAnswer', {
    answer: button.dataset.seasonAnswer
}, result => {
    if (result?.success) {
        lastSeasonAnswer = button.dataset.seasonAnswer;
        el('seasonStatus').textContent = `${seasonLabels[lastSeasonAnswer]}で回答しました`;
        document.querySelectorAll('[data-season-answer]').forEach(answerButton => answerButton.disabled = true);
    } else {
        el('seasonStatus').textContent = '回答を受け付けられませんでした';
    }
}));
document.querySelectorAll('[data-vote]').forEach(button => button.onclick = () => sendGameAction('supportVote', {
    choice: button.dataset.vote
}, result => {
    if (!result?.success) el('voteStatus').textContent = '投票を受け付けられませんでした';
}));
socket.on('roomUpdate', render);

function render(nextRoom) {
    if (!nextRoom || !token) return;
    const freshServerUpdate = nextRoom !== room;
    room = nextRoom;
    if (lastClockSampleAt === null || performance.now() - lastClockSampleAt > 15000) clockReady = false;
    if (pendingAction && pendingAction.openId !== room.openId) pendingAction = null;
    if (freshServerUpdate || lastRoomReceivedAt === null) lastRoomReceivedAt = performance.now();
    const me = room.players.find(player => player.playerToken === token);
    if (!me) return;
    const myScore = scoreOf(me);
    el('score').textContent = myScore;
    el('individualScore').textContent = myScore;
    renderTeamStatus(me);
    const trueFalseMode = room.rules?.answerRule === 'trueFalse';
    const seasonMode = room.rules?.answerRule === 'seasonal';
    const myTrueFalseAnswerBeforeJudgement = room.trueFalseAnswers?.[token]?.answer;
    if (myTrueFalseAnswerBeforeJudgement) lastTrueFalseAnswer = myTrueFalseAnswerBeforeJudgement;
    if (previousState === 'OPEN' && room.roomState === 'WAITING' && (room.lastJudgement === 'circle' || room.lastJudgement === 'cross')) {
        const correct = lastTrueFalseAnswer === room.lastJudgement;
        showResult(correct);
        playSound(correct ? 'correct' : 'wrong');
        lastTrueFalseAnswer = null;
    }
    if (previousState === 'OPEN' && room.roomState === 'WAITING' && Object.prototype.hasOwnProperty.call(seasonLabels, room.lastJudgement)) {
        const correct = lastSeasonAnswer === room.lastJudgement;
        showResult(correct, seasonLabels[room.lastJudgement]);
        playSound(correct ? 'correct' : 'wrong');
        lastSeasonAnswer = null;
    }
    // サーバーは正解後も winner を残すため、正解は lastJudgement で見分ける
    const judgedCorrect = room.roomState === 'WAITING' && room.lastJudgement === 'correct';
    if (previousState === 'LOCKED' && previousWinner === token && (!room.winner || judgedCorrect)) {
        const correct = judgedCorrect || myScore > previousScore;
        showResult(correct);
        playSound(correct ? 'correct' : 'wrong');
    }
    if (previousState === 'OPEN' && room.roomState === 'LOCKED' && room.winner) playSound('buzz');
    el('round').textContent = `第${room.roundNumber}問`;
    const winner = room.roomState === 'LOCKED' ? room.winner : null;
    const msUntilOpen = room.openTimestamp ? room.openTimestamp - estimatedServerNow() : 0;
    const ready = socket.connected && authenticated && clockReady && Boolean(room.openId) && !pendingAction;
    const scheduledOpenReady = ready && room.roomState === 'OPEN' && msUntilOpen <= 0;
    const canBuzz = !trueFalseMode && !seasonMode && scheduledOpenReady && me.playerState === 'READY';
    const canAnswerTrueFalse = trueFalseMode && scheduledOpenReady && me.playerState === 'READY';
    const canAnswerSeason = seasonMode && scheduledOpenReady && me.playerState === 'READY';
    el('buzzer').disabled = !canBuzz;
    el('buzzer').textContent = canBuzz ? 'PUSH!' : (me.playerState === 'LOCKED_PENALTY_THIS' ? 'お休み' : 'WAIT');
    el('status').className = 'local-status';
    el('status').textContent = room.roomState === 'FINISHED' ? 'お疲れ様でした！' : room.roomState === 'OPEN' ? (msUntilOpen > 0 ? '開始準備中…' : (trueFalseMode ? (canAnswerTrueFalse ? '○か×を選んでください' : '回答済みです') : seasonMode ? (canAnswerSeason ? '春・夏・秋・冬・新年から選んでください' : '回答済みです') : (canBuzz ? '早押しスタート！' : '回答できません'))) :
        winner ? (winner.playerToken === token ? '先着！判定を待っています' : '他の人が先着しました') :
        (room.pending ? '早押し判定中…' : '待機中');
    if (!socket.connected || !authenticated) el('status').textContent = '再接続中…';
    else if (!clockReady) el('status').textContent = '開始準備中… 時刻を同期しています';
    else if (pendingAction) el('status').textContent = '回答を送信中…';
    if (!room.openId) el('status').textContent = 'ホスト側のアプリ更新を待っています';
    scheduleOpenRefresh(msUntilOpen);
    if (canBuzz || canAnswerTrueFalse || canAnswerSeason) el('status').classList.add('open');
    if (winner?.playerToken === token) el('status').classList.add('winner');
    if (me.playerState === 'LOCKED_PENALTY_THIS') el('status').classList.add('locked');
    el('buzzer').classList.toggle('pressed', me.playerState === 'PRESSED');
    el('buzzer').classList.toggle('winner', winner?.playerToken === token);
    el('buzzer').classList.toggle('locked', !canBuzz && !winner);
    el('buzzer').classList.toggle('hidden', room.roomState === 'FINISHED');
    el('buzzer').classList.toggle('hidden', trueFalseMode || seasonMode || room.roomState === 'FINISHED');
    el('trueFalsePanel').classList.toggle('hidden', !trueFalseMode || room.roomState !== 'OPEN' || msUntilOpen > 0 || me.playerState === 'LOCKED_PENALTY_THIS' || me.playerState === 'LOCKED_PENALTY_NEXT');
    el('seasonPanel').classList.toggle('hidden', !seasonMode || room.roomState !== 'OPEN' || msUntilOpen > 0 || me.playerState === 'LOCKED_PENALTY_THIS' || me.playerState === 'LOCKED_PENALTY_NEXT');
    const myTrueFalseAnswer = room.trueFalseAnswers?.[token]?.answer;
    if (trueFalseMode && room.roomState === 'OPEN') {
        el('trueFalseStatus').textContent = myTrueFalseAnswer ? `${myTrueFalseAnswer === 'circle' ? '○' : '×'}で回答しました` : 'ホストの判定を待ちます';
        document.querySelectorAll('[data-answer]').forEach(button => {
            button.disabled = !scheduledOpenReady || Boolean(myTrueFalseAnswer) || me.playerState !== 'READY';
            button.classList.toggle('chosen', button.dataset.answer === myTrueFalseAnswer);
        });
    }
    const mySeasonAnswer = room.seasonAnswers?.[token]?.answer;
    if (mySeasonAnswer) lastSeasonAnswer = mySeasonAnswer;
    if (seasonMode && room.roomState === 'OPEN') {
        el('seasonStatus').textContent = mySeasonAnswer ? `${seasonLabels[mySeasonAnswer]}で回答しました` : 'ホストの判定を待ちます';
        document.querySelectorAll('[data-season-answer]').forEach(button => {
            button.disabled = !scheduledOpenReady || Boolean(mySeasonAnswer) || me.playerState !== 'READY';
            button.classList.toggle('chosen', button.dataset.seasonAnswer === mySeasonAnswer);
        });
    }
    el('finishText').classList.toggle('hidden', room.roomState !== 'FINISHED');
    const vote = room.supportVotes?.[token];
    const isPenaltyLocked = me.playerState === 'LOCKED_PENALTY_THIS' || me.playerState === 'LOCKED_PENALTY_NEXT';
    const canVote = room.rules.answerRule === 'support' && room.roomState === 'LOCKED' && winner && winner.playerToken !== token && !isPenaltyLocked;
    el('vote').classList.toggle('hidden', !canVote);
    if (canVote) {
        el('answerer').textContent = winner.displayName;
        el('voteStatus').textContent = vote ? (vote.choice === 'support' ? '○を選びました' : '×を選びました') : '正解なら○に+1pt。不正解なら○を選んだ人は当問ロックです。';
        document.querySelectorAll('[data-vote]').forEach(button => {
            button.disabled = Boolean(vote) || !socket.connected || !authenticated || Boolean(pendingAction);
            button.classList.toggle('chosen', button.dataset.vote === vote?.choice);
        });
    }
    renderRanking();
    previousScore = myScore;
    previousState = room.roomState;
    previousWinner = winner?.playerToken;
}

function scheduleOpenRefresh(msUntilOpen) {
    if (openRefreshTimerId) {
        clearTimeout(openRefreshTimerId);
        openRefreshTimerId = null;
    }
    if (room?.roomState !== 'OPEN' || msUntilOpen <= 0) return;
    openRefreshTimerId = setTimeout(() => {
        openRefreshTimerId = null;
        if (room?.roomState === 'OPEN') render(room);
    }, Math.min(1000, Math.max(10, msUntilOpen + 5)));
}

function renderTeamStatus(me) {
    const team = room.rules?.teamMode && me.teamId ? room.teams?.[me.teamId] : null;
    el('soloScoreBlock').classList.toggle('hidden', Boolean(team));
    el('teamScoreBlock').classList.toggle('hidden', !team);
    el('myTeamBadge').classList.toggle('hidden', !team);
    if (!team) return;
    el('myTeamName').textContent = team.teamName || 'チーム';
    el('myTeamName').style.setProperty('--team-color', team.color || 'var(--sun)');
    el('teamScore').textContent = team.score || 0;
    el('myTeamBadge').textContent = team.teamName || 'チーム';
    el('myTeamBadge').style.setProperty('--team-color', team.color || 'var(--sun)');
}

function renderRanking() {
    el('ranking').innerHTML = [...room.players].sort((a, b) => scoreOf(b) - scoreOf(a)).slice(0, 5).map((player, index) => {
        const medal = index === 0 ? 'gold' : index === 1 ? 'silver' : index === 2 ? 'bronze' : '';
        return `<div class="ranking-item ${player.playerToken === token ? 'highlight' : ''}"><span class="ranking-rank ${medal}">${index + 1}</span><span class="ranking-name">${escapeHtml(player.displayName)}</span><span class="ranking-score">${scoreOf(player)}pt</span></div>`;
    }).join('');

    const teams = Object.values(room.teams || {});
    if (!room.rules?.teamMode) {
        el('teamRanking').innerHTML = '<p class="text-muted">チーム戦なし</p>';
        return;
    }
    if (!teams.length) {
        el('teamRanking').innerHTML = '<p class="text-muted">チーム未作成です</p>';
        return;
    }
    const playersByToken = Object.fromEntries(room.players.map(player => [player.playerToken, player]));
    el('teamRanking').innerHTML = teams.sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 5).map((team, index) => {
        const members = (team.members || []).map(memberToken => playersByToken[memberToken]).filter(Boolean);
        const memberList = members.map(player => `<span class="team-member-chip">${escapeHtml(player.displayName)} ${scoreOf(player)}pt</span>`).join('');
        return `
            <div class="ranking-item team-ranking-item">
                <div class="team-ranking-header" style="--team-color:${team.color || 'var(--sun)'};">
                    <span class="ranking-rank">${index + 1}</span>
                    <span class="team-name">${escapeHtml(team.teamName || 'チーム')}</span>
                    <span class="team-score">${team.score || 0}pt</span>
                </div>
                <div class="team-member-chips">${memberList || '<span class="text-muted">メンバーなし</span>'}</div>
            </div>
        `;
    }).join('');
}

function scoreOf(player) {
    return player?.individualScore !== undefined ? player.individualScore : (player?.score || 0);
}

function escapeHtml(value) {
    const div = document.createElement('div');
    div.textContent = value;
    return div.innerHTML;
}
