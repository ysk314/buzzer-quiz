const rooms = require('./roomManager');
const { randomUUID, randomInt } = require('crypto');

const FAIRNESS_WINDOW_MS = 180;
const OPEN_DELAY_MS = 1000;
const EARLY_PRESS_GRACE_MS = 80;
const FUTURE_PRESS_GRACE_MS = 250;
const MAX_PRESS_LAG_MS = 1500;

function snapshot(room) {
    return JSON.parse(JSON.stringify({
        roundNumber: room.roundNumber,
        roomState: room.roomState,
        openTimestamp: room.openTimestamp,
        lastJudgement: room.lastJudgement,
        winner: room.winner,
        supportVotes: room.supportVotes,
        trueFalseAnswers: room.trueFalseAnswers || {},
        seasonAnswers: room.seasonAnswers || {},
        rules: room.rules,
        teams: room.teams || {},
        players: Array.from(room.players.entries()).map(([token, player]) => [token, { ...player }])
    }));
}

function save(room) {
    room.history.push(snapshot(room));
    if (room.history.length > 10) room.history.shift();
}

function resetForOpen(room, clearPenalties) {
    if (room.buzzTimer) clearTimeout(room.buzzTimer);
    room.buzzTimer = null;
    room.openId = randomUUID();
    room.roomState = 'OPEN';
    room.openTimestamp = Date.now() + OPEN_DELAY_MS;
    room.lastJudgement = null;
    room.winner = null;
    room.pendingBuzzes = [];
    room.supportVotes = {};
    room.trueFalseAnswers = {};
    room.seasonAnswers = {};
    for (const player of room.players.values()) {
        if (clearPenalties) {
            player.playerState = 'READY';
            player.penaltyNextRound = false;
        } else if (player.playerState === 'PRESSED' || player.playerState === 'LOCKED_LOST') {
            player.playerState = 'READY';
        }
    }
}

function openBuzz(roomCode, clearPenalties = true) {
    const room = rooms.getRoom(roomCode);
    if (!room || !['WAITING', 'LOCKED', 'OPEN'].includes(room.roomState)) return false;
    save(room);
    resetForOpen(room, clearPenalties);
    return true;
}

function queueBuzz(roomCode, token, clientPressedAt = null, openId) {
    const room = rooms.getRoom(roomCode);
    const player = rooms.getPlayer(roomCode, token);
    if (!room || ['trueFalse', 'seasonal'].includes(room.rules.answerRule) || !player || room.roomState !== 'OPEN' || player.playerState !== 'READY') {
        return { success: false };
    }
    if (openId !== room.openId) return { success: false, error: 'STALE_ROUND' };
    if (!Number.isFinite(clientPressedAt)) return { success: false, error: 'INVALID_TIME' };
    if (rooms.clockOffset(player) === null) return { success: false, error: 'CLOCK_NOT_READY' };
    const receivedAt = Date.now();
    if (receivedAt < room.openTimestamp - EARLY_PRESS_GRACE_MS) {
        return { success: false, error: 'NOT_OPEN_YET' };
    }
    const offset = rooms.clockOffset(player);
    let adjustedAt = receivedAt - rooms.bestRtt(player) / 2;
    let timingSource = 'rtt';
    if (offset !== null && Number.isFinite(clientPressedAt)) {
        adjustedAt = clientPressedAt + offset;
        timingSource = 'client';
    }
    if (adjustedAt < room.openTimestamp - EARLY_PRESS_GRACE_MS) {
        return { success: false, error: 'EARLY_PRESS' };
    }
    if (adjustedAt > receivedAt + FUTURE_PRESS_GRACE_MS) {
        return { success: false, error: 'INVALID_TIME' };
    }
    if (receivedAt - adjustedAt > MAX_PRESS_LAG_MS) return { success: false, error: 'PRESS_TOO_OLD' };
    player.playerState = 'PRESSED';
    room.pendingBuzzes.push({ token, receivedAt, adjustedAt, timingSource });
    return { success: true, shouldSchedule: room.pendingBuzzes.length === 1 };
}

function submitTrueFalseAnswer(roomCode, token, answer, openId) {
    const room = rooms.getRoom(roomCode);
    const player = rooms.getPlayer(roomCode, token);
    if (!room || room.rules.answerRule !== 'trueFalse' || room.roomState !== 'OPEN') return { success: false };
    if (!player || player.playerState !== 'READY') return { success: false };
    if (openId !== room.openId) return { success: false, error: 'STALE_ROUND' };
    if (Date.now() < room.openTimestamp) return { success: false, error: 'NOT_OPEN_YET' };
    if (rooms.clockOffset(player) === null) return { success: false, error: 'CLOCK_NOT_READY' };
    if (answer !== 'circle' && answer !== 'cross') return { success: false };
    room.trueFalseAnswers ||= {};
    if (room.trueFalseAnswers[token]) return { success: false, error: 'ALREADY_ANSWERED' };
    room.trueFalseAnswers[token] = { answer, answeredAt: Date.now() };
    player.playerState = 'PRESSED';
    return { success: true };
}

function submitSeasonAnswer(roomCode, token, answer, openId) {
    const room = rooms.getRoom(roomCode);
    const player = rooms.getPlayer(roomCode, token);
    const seasons = ['spring', 'summer', 'autumn', 'winter', 'newyear'];
    if (!room || room.rules.answerRule !== 'seasonal' || room.roomState !== 'OPEN') return { success: false };
    if (!player || player.playerState !== 'READY') return { success: false };
    if (openId !== room.openId) return { success: false, error: 'STALE_ROUND' };
    if (Date.now() < room.openTimestamp) return { success: false, error: 'NOT_OPEN_YET' };
    if (rooms.clockOffset(player) === null) return { success: false, error: 'CLOCK_NOT_READY' };
    if (!seasons.includes(answer)) return { success: false };
    room.seasonAnswers ||= {};
    if (room.seasonAnswers[token]) return { success: false, error: 'ALREADY_ANSWERED' };
    room.seasonAnswers[token] = { answer, answeredAt: Date.now() };
    player.playerState = 'PRESSED';
    return { success: true };
}

function finalizeBuzz(roomCode, openId) {
    const room = rooms.getRoom(roomCode);
    if (!room || room.roomState !== 'OPEN' || !room.pendingBuzzes.length) return null;
    if (openId !== room.openId) return null;
    room.pendingBuzzes.sort((a, b) => a.adjustedAt - b.adjustedAt || a.receivedAt - b.receivedAt);
    const tieWindowMs = [0, 10, 20, 50].includes(room.rules.tieWindowMs) ? room.rules.tieWindowMs : 20;
    const earliest = room.pendingBuzzes[0].adjustedAt;
    const candidates = room.pendingBuzzes.filter(buzz => buzz.adjustedAt <= earliest + tieWindowMs);
    const winningBuzz = candidates.length > 1 ? candidates[randomInt(candidates.length)] : candidates[0];
    const player = room.players.get(winningBuzz.token);
    room.roomState = 'LOCKED';
    room.winner = {
        playerToken: player.playerToken,
        displayName: player.displayName,
        reactionTime: Math.max(0, Math.round(winningBuzz.adjustedAt - room.openTimestamp)),
        timingSource: winningBuzz.timingSource
    };
    room.winner.tieWindowMs = tieWindowMs;
    room.winner.tieCandidates = candidates.map(buzz => ({ playerToken: buzz.token, displayName: room.players.get(buzz.token).displayName }));
    room.supportVotes = {};
    for (const [token, target] of room.players) {
        if (token !== player.playerToken && target.playerState === 'READY') target.playerState = 'LOCKED_LOST';
    }
    room.pendingBuzzes = [];
    return room.winner;
}

function castSupportVote(roomCode, token, choice, openId) {
    const room = rooms.getRoom(roomCode);
    const player = rooms.getPlayer(roomCode, token);
    if (!room || room.rules.answerRule !== 'support' || room.roomState !== 'LOCKED' || !room.winner) return false;
    if (openId !== room.openId) return false;
    if (!player || token === room.winner.playerToken || room.supportVotes[token]) return false;
    if (player.playerState === 'LOCKED_PENALTY_THIS' || player.playerState === 'LOCKED_PENALTY_NEXT') return false;
    if (choice !== 'support' && choice !== 'oppose') return false;
    room.supportVotes[token] = { choice };
    return true;
}

function judge(roomCode, result) {
    const room = rooms.getRoom(roomCode);
    if (!room || room.roomState !== 'LOCKED' || !room.winner || !['correct', 'wrong'].includes(result)) return false;
    save(room);
    const winner = room.players.get(room.winner.playerToken);
    const supportRule = room.rules.answerRule === 'support';
    const addPoints = (player, points) => {
        const current = player.individualScore !== undefined ? player.individualScore : (player.score || 0);
        player.individualScore = current + points;
        player.score = player.individualScore;
        if (room.rules.teamMode && player.teamId && room.teams?.[player.teamId]) {
            room.teams[player.teamId].score = (room.teams[player.teamId].score || 0) + points;
        }
    };
    const subtractPoints = (player, points) => {
        const current = player.individualScore !== undefined ? player.individualScore : (player.score || 0);
        let nextScore = current - points;
        if (!room.rules.allowNegative && nextScore < room.rules.minScore) nextScore = room.rules.minScore;
        const delta = nextScore - current;
        player.individualScore = nextScore;
        player.score = nextScore;
        if (room.rules.teamMode && player.teamId && room.teams?.[player.teamId]) {
            let teamScore = (room.teams[player.teamId].score || 0) + delta;
            if (!room.rules.allowNegative && teamScore < room.rules.minScore) teamScore = room.rules.minScore;
            room.teams[player.teamId].score = teamScore;
        }
    };
    if (result === 'correct') {
        room.lastJudgement = 'correct';
        addPoints(winner, supportRule ? 2 : room.rules.correctPoints);
        if (supportRule) {
            for (const [token, vote] of Object.entries(room.supportVotes)) {
                if (vote.choice === 'support') addPoints(room.players.get(token), 1);
            }
        }
        room.roomState = 'WAITING';
        for (const player of room.players.values()) player.playerState = 'READY';
    } else {
        room.lastJudgement = 'wrong';
        subtractPoints(winner, room.rules.wrongPoints);
        if (room.rules.penaltyType === 'thisRound') winner.playerState = 'LOCKED_PENALTY_THIS';
        if (room.rules.penaltyType === 'nextRound') {
            winner.playerState = 'LOCKED_PENALTY_THIS';
            winner.penaltyNextRound = true;
        }
        if (supportRule) {
            for (const [token, vote] of Object.entries(room.supportVotes)) {
                if (vote.choice === 'support') room.players.get(token).playerState = 'LOCKED_PENALTY_THIS';
            }
        }
        room.roomState = 'LOCKED';
        room.winner = null;
    }
    room.supportVotes = {};
    return true;
}

function judgeTrueFalse(roomCode, correctAnswer) {
    const room = rooms.getRoom(roomCode);
    if (!room || room.rules.answerRule !== 'trueFalse' || room.roomState !== 'OPEN') return false;
    if (correctAnswer !== 'circle' && correctAnswer !== 'cross') return false;
    save(room);
    const addPoints = (player, points) => {
        const current = player.individualScore !== undefined ? player.individualScore : (player.score || 0);
        player.individualScore = current + points;
        player.score = player.individualScore;
        if (room.rules.teamMode && player.teamId && room.teams?.[player.teamId]) {
            room.teams[player.teamId].score = (room.teams[player.teamId].score || 0) + points;
        }
    };
    const subtractPoints = (player, points) => {
        const current = player.individualScore !== undefined ? player.individualScore : (player.score || 0);
        let nextScore = current - points;
        if (!room.rules.allowNegative && nextScore < room.rules.minScore) nextScore = room.rules.minScore;
        const delta = nextScore - current;
        player.individualScore = nextScore;
        player.score = nextScore;
        if (room.rules.teamMode && player.teamId && room.teams?.[player.teamId]) {
            let teamScore = (room.teams[player.teamId].score || 0) + delta;
            if (!room.rules.allowNegative && teamScore < room.rules.minScore) teamScore = room.rules.minScore;
            room.teams[player.teamId].score = teamScore;
        }
    };

    for (const [token, player] of room.players) {
        if (player.playerState === 'LOCKED_PENALTY_THIS' || player.playerState === 'LOCKED_PENALTY_NEXT') continue;
        const answer = room.trueFalseAnswers?.[token]?.answer;
        if (answer === correctAnswer) {
            addPoints(player, room.rules.correctPoints);
            player.playerState = 'READY';
        } else {
            subtractPoints(player, room.rules.wrongPoints);
            if (room.rules.penaltyType === 'nextRound') {
                player.playerState = 'LOCKED_PENALTY_THIS';
                player.penaltyNextRound = true;
            } else if (room.rules.penaltyType === 'thisRound') {
                player.playerState = 'LOCKED_PENALTY_THIS';
            } else {
                player.playerState = 'READY';
            }
        }
    }

    room.roomState = 'WAITING';
    room.lastJudgement = correctAnswer === 'circle' ? 'circle' : 'cross';
    room.winner = null;
    room.pendingBuzzes = [];
    room.supportVotes = {};
    room.trueFalseAnswers = {};
    return true;
}

function judgeSeason(roomCode, correctAnswer) {
    const room = rooms.getRoom(roomCode);
    const seasons = ['spring', 'summer', 'autumn', 'winter', 'newyear'];
    if (!room || room.rules.answerRule !== 'seasonal' || room.roomState !== 'OPEN' || !seasons.includes(correctAnswer)) return false;
    save(room);
    const addPoints = (player, points) => {
        const current = player.individualScore !== undefined ? player.individualScore : (player.score || 0);
        player.individualScore = current + points;
        player.score = player.individualScore;
        if (room.rules.teamMode && player.teamId && room.teams?.[player.teamId]) {
            room.teams[player.teamId].score = (room.teams[player.teamId].score || 0) + points;
        }
    };
    const subtractPoints = (player, points) => {
        const current = player.individualScore !== undefined ? player.individualScore : (player.score || 0);
        let nextScore = current - points;
        if (!room.rules.allowNegative && nextScore < room.rules.minScore) nextScore = room.rules.minScore;
        const delta = nextScore - current;
        player.individualScore = nextScore;
        player.score = nextScore;
        if (room.rules.teamMode && player.teamId && room.teams?.[player.teamId]) {
            let teamScore = (room.teams[player.teamId].score || 0) + delta;
            if (!room.rules.allowNegative && teamScore < room.rules.minScore) teamScore = room.rules.minScore;
            room.teams[player.teamId].score = teamScore;
        }
    };

    for (const [token, player] of room.players) {
        if (player.playerState === 'LOCKED_PENALTY_THIS' || player.playerState === 'LOCKED_PENALTY_NEXT') continue;
        const answer = room.seasonAnswers?.[token]?.answer;
        if (answer === correctAnswer) {
            addPoints(player, room.rules.correctPoints);
            player.playerState = 'READY';
        } else {
            subtractPoints(player, room.rules.wrongPoints);
            if (room.rules.penaltyType === 'nextRound') {
                player.playerState = 'LOCKED_PENALTY_THIS';
                player.penaltyNextRound = true;
            } else if (room.rules.penaltyType === 'thisRound') {
                player.playerState = 'LOCKED_PENALTY_THIS';
            } else {
                player.playerState = 'READY';
            }
        }
    }

    room.roomState = 'WAITING';
    room.lastJudgement = correctAnswer;
    room.winner = null;
    room.pendingBuzzes = [];
    room.supportVotes = {};
    room.trueFalseAnswers = {};
    room.seasonAnswers = {};
    return true;
}

function nextRound(roomCode) {
    const room = rooms.getRoom(roomCode);
    if (!room || room.roomState === 'FINISHED') return false;
    save(room);
    room.roundNumber += 1;
    resetForOpen(room, false);
    room.lastJudgement = null;
    for (const player of room.players.values()) {
        if (player.penaltyNextRound) {
            player.playerState = 'LOCKED_PENALTY_THIS';
            player.penaltyNextRound = false;
        } else {
            player.playerState = 'READY';
        }
    }
    return true;
}

function undo(roomCode) {
    const room = rooms.getRoom(roomCode);
    const previous = room?.history.pop();
    if (!room || !previous) return false;
    if (room.buzzTimer) clearTimeout(room.buzzTimer);
    room.openId = randomUUID();
    room.roundNumber = previous.roundNumber;
    room.roomState = previous.roomState;
    room.openTimestamp = previous.openTimestamp;
    room.lastJudgement = previous.lastJudgement || null;
    room.winner = previous.winner;
    room.supportVotes = previous.supportVotes || {};
    room.trueFalseAnswers = previous.trueFalseAnswers || {};
    room.seasonAnswers = previous.seasonAnswers || {};
    room.rules = previous.rules || room.rules;
    room.teams = previous.teams || {};
    const livePlayers = room.players;
    room.players = new Map(previous.players.map(([token, player]) => {
        const live = livePlayers.get(token);
        if (live) for (const key of ['socketId', 'connectionStatus', 'rttSamples', 'clockOffsetSamples', 'lastClockSyncAt']) player[key] = live[key];
        return [token, player];
    }));
    room.pendingBuzzes = [];
    room.buzzTimer = null;
    return true;
}

function finishGame(roomCode) {
    const room = rooms.getRoom(roomCode);
    if (!room) return false;
    if (room.buzzTimer) clearTimeout(room.buzzTimer);
    save(room);
    room.roomState = 'FINISHED';
    room.lastJudgement = null;
    room.winner = null;
    room.pendingBuzzes = [];
    room.supportVotes = {};
    room.trueFalseAnswers = {};
    room.seasonAnswers = {};
    return true;
}

function collectionWindow(roomCode) {
    const room = rooms.getRoom(roomCode);
    const budgets = Array.from(room?.players.values() || []).filter(p => p.connectionStatus === 'online').map(p => {
        const samples = p.rttSamples || [];
        if (!samples.length) return FAIRNESS_WINDOW_MS;
        return Math.max(...samples) / 2 + Math.max(...samples) - Math.min(...samples) + 60;
    });
    return Math.round(Math.min(500, Math.max(FAIRNESS_WINDOW_MS, ...budgets)));
}

module.exports = { FAIRNESS_WINDOW_MS, OPEN_DELAY_MS, collectionWindow, openBuzz, queueBuzz, submitTrueFalseAnswer, submitSeasonAnswer, finalizeBuzz, castSupportVote, judge, judgeTrueFalse, judgeSeason, nextRound, undo, finishGame };
