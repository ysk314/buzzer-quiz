const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

// Exercise the real online RoomManager without touching production Firebase.
function setup() {
    let now = 10000, uuid = 0;
    const text = fs.readFileSync(path.join(__dirname, '../docs/js/firebase-app.js'), 'utf8');
    const source = text.slice(text.indexOf('class RoomManager {'), text.indexOf('// グローバルインスタンス'));
    const context = { database: { ref: () => ({ on() {} }) },
        firebase: { database: { ServerValue: { TIMESTAMP: { '.sv': 'timestamp' } } } },
        Date: { now: () => now }, performance: { now: () => 1000 },
        crypto: { randomUUID: () => `open-${++uuid}`, getRandomValues: arr => { arr[0] = 4294967295; return arr; } },
        setTimeout, clearTimeout, console };
    const Manager = vm.runInNewContext(source + '\nRoomManager', context);
    const manager = new Manager();
    manager.connected = true; manager.clockReady = true; manager.isHost = true;
    manager.clockAnchor = { time: now, perf: 1000 };
    let room = { roomState: 'OPEN', openId: 'first', openTimestamp: 9000, roundNumber: 1,
        rules: { answerRule: 'classic', tieWindowMs: 20 },
        players: { a: { displayName: 'A', playerState: 'READY' }, b: { displayName: 'B', playerState: 'READY' } } };
    const normalize = value => {
        if (value && value['.sv'] === 'timestamp') return now;
        if (!value || typeof value !== 'object') return value;
        for (const key of Object.keys(value)) value[key] = normalize(value[key]);
        return value;
    };
    manager.roomRef = { transaction: async update => {
        const next = update(structuredClone(room));
        if (next) room = normalize(next);
        return { committed: Boolean(next), snapshot: { val: () => room } };
    } };
    manager.currentRoom = structuredClone(room);
    return { manager, room: () => room, mutate: fn => fn(room), time: value => {
        now = value; manager.clockAnchor = { time: value, perf: 1000 };
    } };
}

test('online rejects changed eligibility and old acceptance IDs inside transaction', async () => {
    const f = setup();
    f.mutate(room => { room.players.a.playerState = 'LOCKED_PENALTY_THIS'; });
    assert.equal((await f.manager.buzz('a')).success, false);
    f.mutate(room => { room.players.a.playerState = 'READY'; room.openId = 'second'; });
    assert.equal((await f.manager.buzz('a')).success, false);
});

test('open is one atomic transition with all players ready and a fresh scheduled epoch', async () => {
    const f = setup();
    f.mutate(room => { room.players.a.playerState = 'PRESSED'; room.players.b.playerState = 'LOCKED_LOST'; });
    assert.equal((await f.manager.openBuzz()).success, true);
    assert.equal(f.room().openTimestamp, 11000);
    assert.notEqual(f.room().openId, 'first');
    assert.equal(f.room().players.a.playerState, 'READY');
    assert.equal(f.room().players.b.playerState, 'READY');
});

test('later arrival with earlier press wins; same finalization cannot draw twice', async () => {
    const f = setup();
    await f.manager.buzz('a', 990); // pressedAt 9990
    await f.manager.buzz('b', 940); // pressedAt 9940; arrives second
    assert.equal(f.room().roomState, 'OPEN');
    f.time(10360);
    await f.manager.finalizeBuzz('first');
    assert.equal(f.room().winner.playerToken, 'b');
    assert.equal(f.room().winner.tieCandidates.length, 1);
    const chosen = JSON.stringify(f.room().winner);
    await f.manager.finalizeBuzz('first');
    assert.equal(JSON.stringify(f.room().winner), chosen);
});

test('lottery chooses only the earliest press plus configured tolerance', async () => {
    const f = setup();
    await f.manager.buzz('a', 980);
    await f.manager.buzz('b', 990);
    f.time(10360);
    await f.manager.finalizeBuzz('first');
    assert.equal(f.room().winner.tieCandidates.length, 2);
    assert.equal(f.room().winner.playerToken, 'b'); // deterministic draw near 1
});

test('choice answers reject before scheduled opening, stale epochs and disconnected clients', async () => {
    const f = setup();
    f.mutate(room => { room.rules.answerRule = 'season'; room.openTimestamp = 11000; });
    assert.equal((await f.manager.submitSeasonAnswer('a', 'spring')).success, false);
    f.time(12000);
    f.mutate(room => { room.openId = 'second'; });
    assert.equal((await f.manager.submitSeasonAnswer('a', 'spring')).success, false);
    f.manager.connected = false;
    assert.equal((await f.manager.submitSeasonAnswer('a', 'spring')).success, false);
});

test('next question atomically clears previous queues and invalidates delayed votes', async () => {
    const f = setup();
    f.mutate(room => { room.supportVotes = { a: { choice: 'support' } }; room.buzzQueue = { a: {} }; });
    assert.equal((await f.manager.nextRound()).success, true);
    assert.equal(f.room().roundNumber, 2);
    assert.equal(f.room().supportVotes, null);
    assert.equal(f.room().buzzQueue, null);
    assert.notEqual(f.room().openId, 'first');
});

test('an active player can finalize if the host tab is suspended, but never before the deadline', async () => {
    const f = setup();
    f.manager.isHost = false;
    await f.manager.buzz('a');
    await f.manager.finalizeBuzz('first');
    assert.equal(f.room().roomState, 'OPEN');
    f.time(10360);
    await f.manager.finalizeBuzz('first');
    assert.equal(f.room().winner.playerToken, 'a');
});

test('zero tolerance excludes a later press and observed delay widens the next collection window', async () => {
    const f = setup();
    f.mutate(room => { room.rules.tieWindowMs = 0; });
    await f.manager.buzz('a', 800);
    await f.manager.buzz('b', 810);
    f.time(10360);
    await f.manager.finalizeBuzz('first');
    assert.equal(f.room().winner.playerToken, 'a');
    assert.equal(f.room().winner.tieCandidates.length, 1);
    f.manager.currentRoom = structuredClone(f.room());
    await f.manager.nextRound();
    assert.equal(f.room().buzzWindowMs, 450);
});
