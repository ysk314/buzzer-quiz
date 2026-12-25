const assert = require('node:assert/strict');
const test = require('node:test');

const roomManager = require('../roomManager');
const gameLogic = require('../gameLogic');

function createOpenRoom() {
    const { roomCode } = roomManager.createRoom();
    const first = roomManager.joinPlayer(roomCode, 'first-token', 'First', 'socket-1');
    const second = roomManager.joinPlayer(roomCode, 'second-token', 'Second', 'socket-2');
    for (let i = 0; i < 3; i++) {
        roomManager.recordClockSync(roomCode, first.playerToken, { rtt: 12, offset: 100000 });
        roomManager.recordClockSync(roomCode, second.playerToken, { rtt: 12, offset: 100000 });
    }
    assert.equal(gameLogic.openBuzz(roomCode), true);
    const room = roomManager.getRoom(roomCode);
    room.openTimestamp = Date.now() - 1000;
    return { roomCode, room, offset: 100000 };
}

test('client press time decides the winner even when packets arrive in the opposite order', () => {
    const { roomCode, room, offset } = createOpenRoom();
    const openOnClientClock = room.openTimestamp - offset;

    const firstResult = gameLogic.queueBuzz(roomCode, 'first-token', openOnClientClock + 120, room.openId);
    const secondResult = gameLogic.queueBuzz(roomCode, 'second-token', openOnClientClock + 40, room.openId);
    const winner = gameLogic.finalizeBuzz(roomCode, room.openId);

    assert.equal(firstResult.success, true);
    assert.equal(secondResult.success, true);
    assert.equal(winner.playerToken, 'second-token');
    assert.equal(winner.timingSource, 'client');
    assert.equal(winner.reactionTime, 40);
});

test('presses before the scheduled open time are rejected', () => {
    const { roomCode, room, offset } = createOpenRoom();
    const openOnClientClock = room.openTimestamp - offset;

    const result = gameLogic.queueBuzz(roomCode, 'first-token', openOnClientClock - 120, room.openId);

    assert.equal(result.success, false);
    assert.equal(result.error, 'EARLY_PRESS');
});

test('rejoin candidates only include offline players', () => {
    const { roomCode } = roomManager.createRoom();
    roomManager.joinPlayer(roomCode, 'online-token', 'Online', 'socket-online');
    roomManager.joinPlayer(roomCode, 'offline-token', 'Offline', 'socket-offline');
    roomManager.disconnectPlayer(roomCode, 'socket-offline');

    const candidates = roomManager.getRejoinCandidates(roomCode);

    assert.deepEqual(candidates.map(player => player.playerToken), ['offline-token']);
    assert.equal(candidates[0].displayName, 'Offline');
});

test('true/false mode scores all answers and disables normal buzzes', () => {
    const { roomCode } = roomManager.createRoom();
    const room = roomManager.getRoom(roomCode);
    room.rules.answerRule = 'trueFalse';
    room.rules.correctPoints = 1;
    room.rules.wrongPoints = 1;
    room.rules.penaltyType = 'thisRound';
    roomManager.joinPlayer(roomCode, 'circle-token', 'Circle', 'socket-circle');
    roomManager.joinPlayer(roomCode, 'cross-token', 'Cross', 'socket-cross');

    assert.equal(gameLogic.openBuzz(roomCode), true);
    room.openTimestamp = Date.now() - 1000;
    for (const token of ['circle-token', 'cross-token']) for (let i = 0; i < 3; i++) roomManager.recordClockSync(roomCode, token, { rtt: 10, offset: 100000 });
    assert.equal(gameLogic.queueBuzz(roomCode, 'circle-token').success, false);
    assert.equal(gameLogic.submitTrueFalseAnswer(roomCode, 'circle-token', 'circle', room.openId).success, true);
    assert.equal(gameLogic.submitTrueFalseAnswer(roomCode, 'cross-token', 'cross', room.openId).success, true);
    assert.equal(gameLogic.judgeTrueFalse(roomCode, 'circle'), true);

    const circle = roomManager.getPlayer(roomCode, 'circle-token');
    const cross = roomManager.getPlayer(roomCode, 'cross-token');
    assert.equal(circle.score, 1);
    assert.equal(circle.playerState, 'READY');
    assert.equal(cross.score, 0);
    assert.equal(cross.playerState, 'LOCKED_PENALTY_THIS');
    assert.equal(room.roomState, 'WAITING');
    assert.equal(room.lastJudgement, 'circle');
});

test('reload discards old clock origins and waits for three fresh samples', () => {
    const { roomCode, room } = createOpenRoom();
    const token = 'first-token';
    roomManager.rejoinPlayer(roomCode, token, 'reloaded-socket');
    const player = roomManager.getPlayer(roomCode, token);
    assert.equal(roomManager.clockOffset(player), null);
    const offset = Date.now() - 100;
    assert.equal(gameLogic.queueBuzz(roomCode, token, 100, room.openId).error, 'CLOCK_NOT_READY');
    for (let i = 0; i < 2; i++) roomManager.recordClockSync(roomCode, token, { rtt: 10, offset });
    assert.equal(roomManager.clockOffset(player), null);
    roomManager.recordClockSync(roomCode, token, { rtt: 10, offset });
    assert.equal(roomManager.clockOffset(player), offset);
    assert.equal(gameLogic.queueBuzz(roomCode, token, Date.now() - offset, room.openId).success, true);
});

test('expired clock samples cannot authorize timed answers', () => {
    const { roomCode, room } = createOpenRoom();
    const player = roomManager.getPlayer(roomCode, 'first-token');
    player.lastClockSyncAt = Date.now() - 16000;
    assert.equal(gameLogic.queueBuzz(roomCode, 'first-token', 100, room.openId).error, 'CLOCK_NOT_READY');
    roomManager.recordClockSync(roomCode, 'first-token', { rtt: 10, offset: 500 });
    assert.equal(player.clockOffsetSamples.length, 1);
});

test('old presses cannot be backdated across a long still-open question', () => {
    const { roomCode, room, offset } = createOpenRoom();
    room.openTimestamp = Date.now() - 10000;
    const result = gameLogic.queueBuzz(roomCode, 'first-token', Date.now() - offset - 2000, room.openId);
    assert.equal(result.error, 'PRESS_TOO_OLD');
});

test('old question packets and stale finalization callbacks cannot affect the next open', () => {
    const { roomCode, room, offset } = createOpenRoom();
    const oldOpenId = room.openId;
    gameLogic.nextRound(roomCode);
    assert.notEqual(room.openId, oldOpenId);
    room.openTimestamp = Date.now() - 1000;
    assert.equal(gameLogic.queueBuzz(roomCode, 'first-token', room.openTimestamp - offset + 100, oldOpenId).error, 'STALE_ROUND');
    assert.equal(gameLogic.queueBuzz(roomCode, 'first-token', room.openTimestamp - offset + 100, room.openId).success, true);
    assert.equal(gameLogic.finalizeBuzz(roomCode, oldOpenId), null);
    assert.equal(room.roomState, 'OPEN');
    assert.equal(gameLogic.finalizeBuzz(roomCode, room.openId).playerToken, 'first-token');
    assert.equal(gameLogic.finalizeBuzz(roomCode, room.openId), null);
    const judgedId = room.openId;
    gameLogic.undo(roomCode);
    assert.notEqual(room.openId, judgedId);
});

test('choice answers reject both premature and previous-question submissions', () => {
    for (const mode of ['trueFalse', 'seasonal']) {
        const { roomCode, room } = createOpenRoom();
        room.rules.answerRule = mode;
        const submit = mode === 'trueFalse' ? gameLogic.submitTrueFalseAnswer : gameLogic.submitSeasonAnswer;
        const answer = mode === 'trueFalse' ? 'circle' : 'newyear';
        room.openTimestamp = Date.now() + 1000;
        assert.equal(submit(roomCode, 'first-token', answer, room.openId).error, 'NOT_OPEN_YET');
        const oldOpenId = room.openId;
        gameLogic.nextRound(roomCode);
        room.openTimestamp = Date.now() - 1000;
        assert.equal(submit(roomCode, 'first-token', answer, oldOpenId).error, 'STALE_ROUND');
        assert.equal(submit(roomCode, 'first-token', answer, room.openId).success, true);
    }
});

test('collection window adapts to measured jitter but is capped at 500ms', () => {
    const { roomCode } = createOpenRoom();
    assert.equal(gameLogic.collectionWindow(roomCode), 180);
    roomManager.recordClockSync(roomCode, 'first-token', { rtt: 180, offset: 100000 });
    assert.ok(gameLogic.collectionWindow(roomCode) > 180);
    roomManager.recordClockSync(roomCode, 'first-token', { rtt: 1200, offset: 100000 });
    assert.equal(gameLogic.collectionWindow(roomCode), 500);
});

test('lottery includes only presses inside the earliest press tie window and finalizes once', () => {
    const { roomCode, room, offset } = createOpenRoom();
    roomManager.joinPlayer(roomCode, 'third-token', 'Third', 'socket-3');
    for (let i = 0; i < 3; i++) roomManager.recordClockSync(roomCode, 'third-token', { rtt: 12, offset });
    room.rules.tieWindowMs = 20;
    const open = room.openTimestamp - offset;
    gameLogic.queueBuzz(roomCode, 'first-token', open + 40, room.openId);
    gameLogic.queueBuzz(roomCode, 'second-token', open + 55, room.openId);
    gameLogic.queueBuzz(roomCode, 'third-token', open + 65, room.openId);
    const winner = gameLogic.finalizeBuzz(roomCode, room.openId);
    assert.deepEqual(winner.tieCandidates.map(p => p.playerToken), ['first-token', 'second-token']);
    assert.ok(['first-token', 'second-token'].includes(winner.playerToken));
    assert.equal(gameLogic.finalizeBuzz(roomCode, room.openId), null);
    assert.equal(room.winner, winner);
});

test('zero tie window permits exact equal timestamps only', () => {
    const { roomCode, room, offset } = createOpenRoom();
    room.rules.tieWindowMs = 0;
    const open = room.openTimestamp - offset;
    gameLogic.queueBuzz(roomCode, 'first-token', open + 40, room.openId);
    gameLogic.queueBuzz(roomCode, 'second-token', open + 41, room.openId);
    assert.deepEqual(gameLogic.finalizeBuzz(roomCode, room.openId).tieCandidates.map(p => p.playerToken), ['first-token']);
    gameLogic.openBuzz(roomCode);
    room.openTimestamp = Date.now() - 1000;
    const nextOpen = room.openTimestamp - offset;
    gameLogic.queueBuzz(roomCode, 'first-token', nextOpen + 40, room.openId);
    gameLogic.queueBuzz(roomCode, 'second-token', nextOpen + 40, room.openId);
    assert.equal(gameLogic.finalizeBuzz(roomCode, room.openId).tieCandidates.length, 2);
});

test('support votes keep the locked open epoch but reject previous-question votes', () => {
    const { roomCode, room, offset } = createOpenRoom();
    room.rules.answerRule = 'support';
    const openId = room.openId;
    gameLogic.queueBuzz(roomCode, 'first-token', room.openTimestamp - offset + 100, openId);
    gameLogic.finalizeBuzz(roomCode, openId);
    assert.equal(gameLogic.castSupportVote(roomCode, 'second-token', 'support', openId), true);
    gameLogic.nextRound(roomCode);
    room.openTimestamp = Date.now() - 1000;
    gameLogic.queueBuzz(roomCode, 'first-token', room.openTimestamp - offset + 100, room.openId);
    gameLogic.finalizeBuzz(roomCode, room.openId);
    assert.equal(gameLogic.castSupportVote(roomCode, 'second-token', 'support', openId), false);
});

test('undo restores game state without restoring a previous connection clock', () => {
    const { roomCode, room } = createOpenRoom();
    gameLogic.nextRound(roomCode);
    roomManager.rejoinPlayer(roomCode, 'first-token', 'new-page');
    for (let i = 0; i < 3; i++) roomManager.recordClockSync(roomCode, 'first-token', { rtt: 10, offset: 200000 });
    assert.equal(gameLogic.undo(roomCode), true);
    const player = roomManager.getPlayer(roomCode, 'first-token');
    assert.equal(player.socketId, 'new-page');
    assert.equal(roomManager.clockOffset(player), 200000);
});
