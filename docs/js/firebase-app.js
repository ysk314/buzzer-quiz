// Firebase設定（speedbottun プロジェクト）

const firebaseConfig = {
    apiKey: "AIzaSyDYG4inoWVhzdW2wrqL0LtR8HwEAIyEzCQ",
    authDomain: "speedbottun.firebaseapp.com",
    databaseURL: "https://speedbottun-default-rtdb.firebaseio.com",
    projectId: "speedbottun",
    storageBucket: "speedbottun.firebasestorage.app",
    messagingSenderId: "867697396230",
    appId: "1:867697396230:web:17be5e915c05ada9ccd187"
};

// Firebase初期化（複数回の初期化を防止）
if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}
const database = firebase.database();

// 匿名ログイン（安全な実装）
function setupFirebaseAuth() {
    if (typeof firebase === 'undefined' || !firebase.auth) {
        console.warn('Firebase Auth が読み込まれていません。再度試みます...');
        setTimeout(setupFirebaseAuth, 100);
        return;
    }
    
    firebase.auth().onAuthStateChanged((user) => {
        if (!user) {
            firebase.auth().signInAnonymously().catch((error) => {
                console.error('匿名ログインエラー:', error);
            });
        } else {
            console.log('✅ ログイン済み:', user.uid);
        }
    });
}

// DOM読み込み後に認証を設定
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupFirebaseAuth);
} else {
    setupFirebaseAuth();
}

// アプリバージョン
const APP_VERSION = 'v1.7.0';
window.APP_VERSION = APP_VERSION; // グローバルスコープで使用可能

let appInitialized = false;

document.addEventListener('DOMContentLoaded', () => {
    // フッター追加
    const footer = document.createElement('footer');
    footer.style.textAlign = 'center';
    footer.style.padding = '20px';
    footer.style.opacity = '0.6';
    footer.style.fontSize = '0.8rem';
    footer.style.marginTop = 'auto';
    footer.innerHTML = `Buzzer Quiz App ${window.APP_VERSION}`;

    // 特定のコンテナがあればそこに追加、なければbody末尾
    const container = document.querySelector('.host-container, .player-container, .setup-card, .join-card');
    if (container) {
        // containerがflex columnの場合、最後に追加すれば下にくる
        container.appendChild(footer);
    } else {
        document.body.appendChild(footer);
    }
    
    appInitialized = true;
});

// ユーティリティ関数
function generateRoomCode() {
    // 6桁の数字
    return Math.floor(100000 + Math.random() * 900000).toString();
}

function generatePin() {
    return Math.floor(1000 + Math.random() * 9000).toString();
}

function generateToken() {
    return 'player_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
}

// デフォルトルール
const DEFAULT_RULES = {
    penaltyType: 'thisRound',
    correctPoints: 1,
    wrongPoints: 0,
    minScore: 0,
    allowNegative: false,
    wrongAction: 'reopen',
    answerRule: 'classic',
    teamMode: false,
    numTeams: 2,
    tieWindowMs: 20
};

const TEAM_NAMES = [
    'サンダー', 'フェニックス', 'オーロラ', 'テンペスト', 'グリフォン', 'ノヴァ', 'コスモス', 'ルミナス',
    'アトラス', 'ゼファー', 'ブリザード', 'エクリプス', 'ストーム', 'ブレイズ', 'タイタン', 'セイバー',
    'ヴァイパー', 'ファルコン', 'ドラゴン', 'ユニコーン', 'ミラージュ', 'ステラ', 'プラズマ', 'ラディアント',
    'オリオン', 'リゲル', 'シリウス', 'ベガ', 'アルタイル', 'カノープス', 'カペラ', 'ポラリス',
    'レグルス', 'スピカ', 'アンタレス', 'アルデバラン', 'ベテルギウス', 'アークティック', 'フレイム', 'ガーネット',
    'サファイア', 'エメラルド', 'トパーズ', 'ルビー', 'オブシディアン', 'アメジスト', 'クォーツ', 'アクア',
    'コバルト', 'シトリン', 'オニキス', 'パール', 'コメット', 'メテオ', 'ギャラクシー', 'ネビュラ',
    'ボルテックス', 'インフェルノ', 'サイクロン', 'マグマ', 'グレイシャー', 'モンスーン', 'ハリケーン', 'タイフーン',
    'エレメント', 'エーテル', 'オメガ', 'アルファ', 'シグマ', 'カイ', 'ラムダ', 'デルタ',
    'プロトン', 'ニュートロン', 'クエーサー', 'パルサー', 'メサ', 'アストラ', 'アリア', 'カリバー',
    'ランサー', 'レイダー', 'ジャガー', 'パンサー', 'リンクス', 'ウルフ', 'フォックス', 'ホーク',
    'バイソン', 'レイヴン', 'リオン', 'グリズリー', 'コヨーテ', 'ハスキー', 'クーガー', 'レオパード',
    'エンバー', 'ブリーズ', 'ドリフト', 'グリット', 'ブロッサム', 'ブリッジ', 'プラネット', 'ソニック',
    'ハーモニー', 'フロンティア', 'サーガ', 'クエスト', 'レジェンド', 'ライジング', 'エヴォルブ', 'ユニティ'
];

function shuffleArray(items) {
    const arr = items.slice();
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

function pickTeamNames(count) {
    const pool = shuffleArray(TEAM_NAMES);
    if (pool.length >= count) {
        return pool.slice(0, count);
    }
    const names = pool.slice();
    while (names.length < count) {
        names.push(`チーム${names.length + 1}`);
    }
    return names;
}

function generateTeamColors(count) {
    const colors = [];
    if (count <= 0) return colors;
    for (let i = 0; i < count; i++) {
        const hue = Math.round((360 / count) * i);
        colors.push(`hsl(${hue}, 70%, 55%)`);
    }
    return colors;
}

// ルーム管理クラス
class RoomManager {
    constructor() {
        this.roomCode = null;
        this.roomRef = null;
        this.listeners = [];
        this.connected = false;
        this.clockReady = false;
        this.isHost = false;
        this.currentRoom = null;
        this.finalizeTimer = null;
        this.clockAnchor = null;
        this.connectionGeneration = 0;
        database.ref('.info/connected').on('value', snapshot => {
            this.connected = snapshot.val() === true;
            this.connectionGeneration += 1;
            this.clockReady = false;
            if (this.connected) database.ref('.info/serverTimeOffset').once('value').then(offset => {
                if (this.connected) this.setClockOffset(offset.val());
            });
            if (this.currentRoom) this.notifyRoom?.(this.currentRoom);
        });
        database.ref('.info/serverTimeOffset').on('value', snapshot => {
            if (this.connected) this.setClockOffset(snapshot.val());
        });
    }

    setClockOffset(offset) {
        if (!Number.isFinite(offset)) return;
        this.clockAnchor = { time: Date.now() + offset, perf: performance.now() };
        this.clockReady = true;
        if (this.currentRoom) this.notifyRoom?.(this.currentRoom);
        this.scheduleFinalize(this.currentRoom);
    }

    serverNow(eventTime = performance.now()) {
        if (!this.clockAnchor) return NaN;
        return this.clockAnchor.time + eventTime - this.clockAnchor.perf;
    }

    newOpenId() { return crypto.randomUUID(); }

    collectionWindow(room) {
        const delays = Object.values(room?.players || {}).map(p => Number(p.timingDelayMs) || 0);
        return Math.max(350, Math.min(1000, Math.ceil(Math.max(0, ...delays) * 2 + 50)));
    }

    canSubmit(openId = this.currentRoom?.openId) {
        return this.connected && this.clockReady && Boolean(openId);
    }

    // ルーム作成
    async createRoom() {
        let code;
        let exists = true;

        // ユニークなコードを生成
        while (exists) {
            code = generateRoomCode();
            const snapshot = await database.ref(`rooms/${code}`).once('value');
            exists = snapshot.exists();
        }

        const pin = generatePin();
        const room = {
            roomCode: code,
            hostPin: pin,
            rules: DEFAULT_RULES,
            roundNumber: 1,
            roomState: 'WAITING',
            canAdvance: false,
            openTimestamp: null,
            winner: null,
            trueFalseAnswers: {},
            seasonAnswers: {},
            players: {},
            teams: {},
            createdAt: firebase.database.ServerValue.TIMESTAMP
        };

        await database.ref(`rooms/${code}`).set(room);
        this.roomCode = code;
        this.roomRef = database.ref(`rooms/${code}`);

        return { roomCode: code, pin };
    }

    // ルーム参加
    async joinRoom(roomCode) {
        const snapshot = await database.ref(`rooms/${roomCode}`).once('value');
        if (!snapshot.exists()) {
            throw new Error('ROOM_NOT_FOUND');
        }

        this.roomCode = roomCode;
        this.roomRef = database.ref(`rooms/${roomCode}`);
        return snapshot.val();
    }

    // ホスト認証
    async verifyPin(roomCode, pin) {
        const snapshot = await database.ref(`rooms/${roomCode}/hostPin`).once('value');
        this.isHost = snapshot.val() === pin;
        return this.isHost;
    }

    // プレイヤー追加
    async addPlayer(playerToken, displayName) {
        const playerRef = this.roomRef.child(`players/${playerToken}`);
        const snapshot = await playerRef.once('value');

        if (snapshot.exists()) {
            // 再接続
            await playerRef.update({
                connectionStatus: 'online',
                lastSeen: firebase.database.ServerValue.TIMESTAMP
            });
            return snapshot.val();
        }

        // 新規参加 - 同名チェック
        const playersSnapshot = await this.roomRef.child('players').once('value');
        const players = playersSnapshot.val() || {};
        const existingNames = Object.values(players).map(p => p.displayName);

        let finalName = displayName;
        let counter = 2;
        while (existingNames.includes(finalName)) {
            finalName = `${displayName}#${counter}`;
            counter++;
        }

        const player = {
            playerToken,
            displayName: finalName,
            score: 0,
            individualScore: 0,
            teamId: null,
            playerState: 'READY',
            penaltyNextRound: false,
            connectionStatus: 'online',
            lastSeen: firebase.database.ServerValue.TIMESTAMP
        };

        await playerRef.set(player);
        return player;
    }

    // 保存済みの名前で、オフラインになっている同一参加者へ復帰
    async reconnectPlayerByName(displayName) {
        const normalizedName = (displayName || '').trim();
        if (!normalizedName) return null;

        const playersSnapshot = await this.roomRef.child('players').once('value');
        const players = playersSnapshot.val() || {};
        const entry = Object.entries(players).find(([, player]) =>
            player.displayName === normalizedName && player.connectionStatus === 'offline'
        );
        if (!entry) return null;

        const [token, player] = entry;
        await this.roomRef.child(`players/${token}`).update({
            connectionStatus: 'online',
            lastSeen: firebase.database.ServerValue.TIMESTAMP
        });
        return { token, player: { ...player, playerToken: token, connectionStatus: 'online' } };
    }

    async getRejoinCandidates() {
        const playersSnapshot = await this.roomRef.child('players').once('value');
        const players = playersSnapshot.val() || {};
        return Object.entries(players)
            .filter(([, player]) => player.connectionStatus === 'offline')
            .map(([token, player]) => ({
                playerToken: token,
                displayName: player.displayName,
                score: player.score,
                individualScore: player.individualScore,
                teamId: player.teamId
            }));
    }

    async reconnectPlayer(playerToken) {
        const playerRef = this.roomRef.child(`players/${playerToken}`);
        const snapshot = await playerRef.once('value');
        if (!snapshot.exists()) return null;
        const player = snapshot.val();
        await playerRef.update({
            connectionStatus: 'online',
            lastSeen: firebase.database.ServerValue.TIMESTAMP
        });
        return { ...player, playerToken, connectionStatus: 'online' };
    }

    // プレイヤー切断
    async disconnectPlayer(playerToken) {
        await this.roomRef.child(`players/${playerToken}`).update({
            connectionStatus: 'offline',
            lastSeen: firebase.database.ServerValue.TIMESTAMP
        });
    }

    // ルーム状態監視
    onRoomUpdate(callback) {
        this.notifyRoom = callback;
        const listener = this.roomRef.on('value', (snapshot) => {
            const room = snapshot.val();
            this.currentRoom = room;
            callback(room);
            this.scheduleFinalize(room);
        });
        this.listeners.push({ ref: this.roomRef, event: 'value', listener });
    }

    // 早押し解放
    async openBuzz(forceClearPenalty = true) {
        if (!this.canSubmit('host')) return { success: false };
        const expectedId = this.currentRoom?.openId;
        const openId = this.newOpenId(), startsAt = this.serverNow() + 1000;
        const result = await this.roomRef.transaction(room => {
            if (!room || room.openId !== expectedId || room.roomState === 'FINISHED') return;
            Object.assign(room, { roomState: 'OPEN', openId, openTimestamp: startsAt,
                canAdvance: false, winner: null, buzzQueue: null, pendingSince: null,
                supportVotes: null, trueFalseAnswers: null, seasonAnswers: null });
            room.buzzWindowMs = this.collectionWindow(room);
            for (const p of Object.values(room.players || {})) {
                if (forceClearPenalty) { p.playerState = 'READY'; p.penaltyNextRound = false; }
                else if (['PRESSED', 'LOCKED_LOST'].includes(p.playerState)) p.playerState = 'READY';
            }
            return room;
        });
        return { success: result.committed };
    }

    // チーム作成（ホスト操作）
    async createTeams(requestedTeams) {
        const roomSnapshot = await this.roomRef.once('value');
        const room = roomSnapshot.val();
        if (!room) return { success: false, error: 'ROOM_NOT_FOUND' };

        const players = room.players || {};
        const playerTokens = Object.keys(players);
        const playerCount = playerTokens.length;
        const maxTeams = Math.floor(playerCount / 2);

        if (playerCount < 4 || maxTeams < 2) {
            return { success: false, error: 'NOT_ENOUGH_PLAYERS' };
        }

        let teamCount = parseInt(requestedTeams, 10);
        if (!teamCount || Number.isNaN(teamCount)) {
            teamCount = room.rules && room.rules.numTeams ? room.rules.numTeams : 2;
        }
        teamCount = Math.max(2, Math.min(teamCount, maxTeams));

        const teamIds = [];
        const teamNames = pickTeamNames(teamCount);
        const teamColors = generateTeamColors(teamCount);
        const teams = {};
        for (let i = 0; i < teamCount; i++) {
            const teamId = `team_${i + 1}`;
            teamIds.push(teamId);
            teams[teamId] = {
                teamId,
                teamName: teamNames[i],
                score: 0,
                members: [],
                color: teamColors[i]
            };
        }

        const shuffledPlayers = shuffleArray(playerTokens);
        const updates = {
            teams,
            'rules/teamMode': true,
            'rules/numTeams': teamCount
        };

        const teamScores = {};
        teamIds.forEach((teamId) => {
            teamScores[teamId] = 0;
        });

        shuffledPlayers.forEach((token, idx) => {
            const teamId = teamIds[idx % teamCount];
            const individualScore = players[token].individualScore !== undefined
                ? players[token].individualScore
                : (players[token].score || 0);

            teams[teamId].members.push(token);
            teamScores[teamId] += individualScore;

            updates[`players/${token}/teamId`] = teamId;
            updates[`players/${token}/individualScore`] = individualScore;
            updates[`players/${token}/score`] = individualScore;
        });

        teamIds.forEach((teamId) => {
            teams[teamId].score = teamScores[teamId];
        });

        await this.roomRef.update(updates);
        return { success: true, teamCount };
    }

    // 早押し
    async buzz(playerToken, eventTime = performance.now()) {
        const openId = this.currentRoom?.openId;
        const generation = this.connectionGeneration;
        const pressedAt = this.serverNow(eventTime);
        if (!this.canSubmit(openId) || !Number.isFinite(pressedAt)) return { success: false, error: 'NOT_READY' };
        const result = await this.roomRef.transaction(data => {
            if (!this.connected || generation !== this.connectionGeneration || !data || data.openId !== openId || data.roomState !== 'OPEN' || data.winner) return;
            if (['trueFalse', 'season'].includes(data.rules?.answerRule)) return;
            const player = data.players?.[playerToken];
            if (!player || player.playerState !== 'READY' || pressedAt < data.openTimestamp) return;
            if (pressedAt > this.serverNow() + 80 || this.serverNow() - pressedAt > 1500) return;
            if (Number.isFinite(data.pendingSince) && this.serverNow() > data.pendingSince + (data.buzzWindowMs || 350)) return;
            data.buzzQueue ||= {};
            if (data.buzzQueue[playerToken]) return;
            data.buzzQueue[playerToken] = { pressedAt, receivedAt: firebase.database.ServerValue.TIMESTAMP };
            data.pendingSince ||= firebase.database.ServerValue.TIMESTAMP;
            player.playerState = 'PRESSED';
            return data;
        }, undefined, false);
        return { success: result.committed };
    }

    scheduleFinalize(room) {
        clearTimeout(this.finalizeTimer);
        if (!this.connected || !this.clockReady || room?.roomState !== 'OPEN' || !Number.isFinite(room.pendingSince)) return;
        const openId = room.openId;
        this.finalizeTimer = setTimeout(() => {
            this.finalizeBuzz(openId).catch(console.error);
        }, Math.max(0, room.pendingSince + (room.buzzWindowMs || 350) - this.serverNow()) + (this.isHost ? 10 : 260));
    }

    async finalizeBuzz(openId) {
        if (!this.canSubmit(openId)) return;
        // Keep the random draw stable across transaction retries.
        const draw = crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
        return this.roomRef.transaction(room => {
            if (!this.connected || !room || room.openId !== openId || room.roomState !== 'OPEN' || room.winner) return;
            const windowMs = room.buzzWindowMs || 350;
            if (!Number.isFinite(room.pendingSince) || this.serverNow() < room.pendingSince + windowMs) return;
            const candidates = Object.entries(room.buzzQueue || {}).filter(([token, q]) =>
                room.players?.[token]?.playerState === 'PRESSED' && Number.isFinite(q.receivedAt) &&
                Number.isFinite(q.pressedAt) && q.pressedAt >= room.openTimestamp &&
                q.receivedAt <= room.pendingSince + windowMs && q.pressedAt <= q.receivedAt + 80 &&
                q.receivedAt - q.pressedAt <= 1500
            ).sort((a, b) => a[1].pressedAt - b[1].pressedAt || a[0].localeCompare(b[0]));
            if (!candidates.length) {
                for (const token of Object.keys(room.buzzQueue || {})) {
                    if (room.players?.[token]?.playerState === 'PRESSED') room.players[token].playerState = 'READY';
                }
                room.buzzQueue = null; room.pendingSince = null;
                return room;
            }
            const width = Math.max(0, Math.min(50, Number(room.rules?.tieWindowMs ?? 20) || 0));
            const tied = candidates.filter(([, q]) => q.pressedAt - candidates[0][1].pressedAt <= width);
            const [token, press] = tied[Math.floor(draw * tied.length)];
            for (const [t, q] of candidates) room.players[t].timingDelayMs = Math.max(0, q.receivedAt - q.pressedAt);
            room.winner = { playerToken: token, displayName: room.players[token].displayName,
                reactionTime: Math.max(0, Math.round(press.pressedAt - room.openTimestamp)),
                timingSource: 'client', tieWindowMs: width,
                tieCandidates: tied.map(([t]) => ({ playerToken: t, displayName: room.players[t].displayName })) };
            room.roomState = 'LOCKED'; room.supportVotes = null;
            for (const [t, player] of Object.entries(room.players)) {
                if (t !== token && ['READY', 'PRESSED'].includes(player.playerState)) player.playerState = 'LOCKED_LOST';
            }
            room.buzzQueue = null; room.pendingSince = null;
            return room;
        }, undefined, false);
    }

    async submitTrueFalseAnswer(playerToken, answer) {
        const openId = this.currentRoom?.openId;
        const generation = this.connectionGeneration;
        if (!this.canSubmit(openId)) return { success: false, error: 'NOT_READY' };
        if (answer !== 'circle' && answer !== 'cross') {
            return { success: false, error: 'INVALID_ANSWER' };
        }

        const result = await this.roomRef.transaction((data) => {
            if (!data || data.roomState !== 'OPEN' || !data.players || !data.players[playerToken]) return;
            if (!this.connected || generation !== this.connectionGeneration || data.openId !== openId || this.serverNow() < data.openTimestamp || data.rules?.answerRule !== 'trueFalse') return;
            const player = data.players[playerToken];
            if (player.playerState !== 'READY') return;
            data.trueFalseAnswers = data.trueFalseAnswers || {};
            if (data.trueFalseAnswers[playerToken]) return;
            data.trueFalseAnswers[playerToken] = {
                answer,
                answeredAt: firebase.database.ServerValue.TIMESTAMP
            };
            player.playerState = 'PRESSED';
            return data;
        });

        return result.committed
            ? { success: true }
            : { success: false, error: 'ANSWER_CLOSED_OR_ALREADY_ANSWERED' };
    }

    async submitSeasonAnswer(playerToken, answer) {
        const openId = this.currentRoom?.openId;
        const generation = this.connectionGeneration;
        if (!this.canSubmit(openId)) return { success: false, error: 'NOT_READY' };
        if (!['spring', 'summer', 'autumn', 'winter', 'newYear'].includes(answer)) {
            return { success: false, error: 'INVALID_ANSWER' };
        }
        const result = await this.roomRef.transaction((data) => {
            if (!data || data.roomState !== 'OPEN' || !data.players || !data.players[playerToken]) return;
            if (!this.connected || generation !== this.connectionGeneration || data.openId !== openId || this.serverNow() < data.openTimestamp || data.rules?.answerRule !== 'season') return;
            const player = data.players[playerToken];
            if (player.playerState !== 'READY') return;
            data.seasonAnswers = data.seasonAnswers || {};
            if (data.seasonAnswers[playerToken]) return;
            data.seasonAnswers[playerToken] = {
                answer,
                answeredAt: firebase.database.ServerValue.TIMESTAMP
            };
            player.playerState = 'PRESSED';
            return data;
        });
        return result.committed
            ? { success: true }
            : { success: false, error: 'ANSWER_CLOSED_OR_ALREADY_ANSWERED' };
    }

    // 回答への支持投票（回答者自身は投票不可、1人1票）
    async castSupportVote(playerToken, choice) {
        const openId = this.currentRoom?.openId;
        const generation = this.connectionGeneration;
        if (!this.canSubmit(openId)) return { success: false, error: 'NOT_READY' };
        if (choice !== 'support' && choice !== 'oppose') {
            return { success: false, error: 'INVALID_CHOICE' };
        }

        const result = await this.roomRef.transaction((data) => {
            if (!data || data.roomState !== 'LOCKED' || !data.winner || !data.players) return;
            if (!this.connected || generation !== this.connectionGeneration || data.openId !== openId || data.rules?.answerRule !== 'support') return;
            if (data.winner.playerToken === playerToken || !data.players[playerToken]) return;
            const playerState = data.players[playerToken].playerState;
            if (playerState === 'LOCKED_PENALTY_THIS' || playerState === 'LOCKED_PENALTY_NEXT') return;
            data.supportVotes = data.supportVotes || {};
            if (data.supportVotes[playerToken]) return;
            data.supportVotes[playerToken] = { choice };
            return data;
        });

        return result.committed
            ? { success: true }
            : { success: false, error: 'VOTING_CLOSED_OR_ALREADY_VOTED' };
    }

    // 判定と支持投票の集計を同じトランザクションで確定する。
    async judge(result) {
        const openId = this.currentRoom?.openId;
        if (!this.canSubmit(openId)) return { success: false };
        if (result !== 'correct' && result !== 'wrong') {
            return { success: false, error: 'INVALID_RESULT' };
        }

        const transaction = await this.roomRef.transaction((room) => {
            if (!room || room.openId !== openId || room.roomState !== 'LOCKED' || !room.winner || !room.players) return;

            room.backup = JSON.parse(JSON.stringify({
                players: room.players,
                teams: room.teams || null,
                roomState: room.roomState,
                roundNumber: room.roundNumber,
                winner: room.winner,
                canAdvance: room.canAdvance || false,
                supportVotes: room.supportVotes || null,
                trueFalseAnswers: room.trueFalseAnswers || null,
                seasonAnswers: room.seasonAnswers || null
            }));

            const winnerToken = room.winner.playerToken;
            const winner = room.players[winnerToken];
            const rules = room.rules || DEFAULT_RULES;
            if (!winner) return;

            const addPoints = (token, points) => {
                const target = room.players[token];
                const current = target.individualScore !== undefined ? target.individualScore : (target.score || 0);
                target.individualScore = current + points;
                target.score = target.individualScore;
                if (rules.teamMode && target.teamId && room.teams && room.teams[target.teamId]) {
                    room.teams[target.teamId].score = (room.teams[target.teamId].score || 0) + points;
                }
            };

            const isSupportRule = rules.answerRule === 'support';

            if (result === 'correct') {
                addPoints(winnerToken, isSupportRule ? 2 : rules.correctPoints);
                if (isSupportRule) {
                    Object.entries(room.supportVotes || {}).forEach(([token, vote]) => {
                        if (token !== winnerToken && room.players[token] && vote.choice === 'support') {
                            addPoints(token, 1);
                        }
                    });
                }
                room.roomState = 'WAITING';
                room.canAdvance = true;
                room.winner = null;
                Object.values(room.players).forEach((target) => { target.playerState = 'READY'; });
            } else {
                let newScore = (winner.individualScore !== undefined ? winner.individualScore : (winner.score || 0)) - rules.wrongPoints;
                if (!rules.allowNegative && newScore < rules.minScore) newScore = rules.minScore;
                winner.individualScore = newScore;
                winner.score = newScore;
                if (rules.teamMode && winner.teamId && room.teams && room.teams[winner.teamId]) {
                    let teamScore = (room.teams[winner.teamId].score || 0) - rules.wrongPoints;
                    if (!rules.allowNegative && teamScore < rules.minScore) teamScore = rules.minScore;
                    room.teams[winner.teamId].score = teamScore;
                }
                room.canAdvance = true;
                if (rules.penaltyType === 'thisRound') winner.playerState = 'LOCKED_PENALTY_THIS';
                if (rules.penaltyType === 'nextRound') {
                    winner.playerState = 'LOCKED_PENALTY_THIS';
                    winner.penaltyNextRound = true;
                }
                if (isSupportRule) {
                    Object.entries(room.supportVotes || {}).forEach(([token, vote]) => {
                        if (token !== winnerToken && room.players[token] && vote.choice === 'support') {
                            room.players[token].playerState = 'LOCKED_PENALTY_THIS';
                        }
                    });
                }
                room.roomState = 'LOCKED';
                room.winner = null;
            }

            room.supportVotes = null;
            room.trueFalseAnswers = null;
            room.seasonAnswers = null;
            return room;
        });

        return transaction.committed ? { success: true } : { success: false, error: 'INVALID_STATE' };
    }

    async judgeTrueFalse(correctAnswer) {
        return this.judgeSelection(correctAnswer, 'trueFalse');
    }

    async judgeSeason(correctAnswer) {
        return this.judgeSelection(correctAnswer, 'season');
    }

    async judgeSelection(correctAnswer, answerRule) {
        const openId = this.currentRoom?.openId;
        if (!this.canSubmit(openId)) return { success: false };
        const validAnswers = answerRule === 'season'
            ? ['spring', 'summer', 'autumn', 'winter', 'newYear']
            : ['circle', 'cross'];
        if (!validAnswers.includes(correctAnswer)) {
            return { success: false, error: 'INVALID_ANSWER' };
        }

        const transaction = await this.roomRef.transaction((room) => {
            if (!room || room.openId !== openId || room.roomState !== 'OPEN' || !room.players || this.serverNow() < room.openTimestamp) return;
            const rules = room.rules || DEFAULT_RULES;
            if (rules.answerRule !== answerRule) return;
            const answersKey = answerRule === 'season' ? 'seasonAnswers' : 'trueFalseAnswers';

            room.backup = JSON.parse(JSON.stringify({
                players: room.players,
                teams: room.teams || null,
                roomState: room.roomState,
                roundNumber: room.roundNumber,
                winner: room.winner || null,
                canAdvance: room.canAdvance || false,
                trueFalseAnswers: room.trueFalseAnswers || null,
                seasonAnswers: room.seasonAnswers || null
            }));

            const addPoints = (token, points) => {
                const target = room.players[token];
                const current = target.individualScore !== undefined ? target.individualScore : (target.score || 0);
                target.individualScore = current + points;
                target.score = target.individualScore;
                if (rules.teamMode && target.teamId && room.teams && room.teams[target.teamId]) {
                    room.teams[target.teamId].score = (room.teams[target.teamId].score || 0) + points;
                }
            };

            const subtractPoints = (token, points) => {
                const target = room.players[token];
                const current = target.individualScore !== undefined ? target.individualScore : (target.score || 0);
                let nextScore = current - points;
                if (!rules.allowNegative && nextScore < rules.minScore) nextScore = rules.minScore;
                const delta = nextScore - current;
                target.individualScore = nextScore;
                target.score = nextScore;
                if (rules.teamMode && target.teamId && room.teams && room.teams[target.teamId]) {
                    let teamScore = (room.teams[target.teamId].score || 0) + delta;
                    if (!rules.allowNegative && teamScore < rules.minScore) teamScore = rules.minScore;
                    room.teams[target.teamId].score = teamScore;
                }
            };

            Object.entries(room.players).forEach(([token, player]) => {
                if (player.playerState === 'LOCKED_PENALTY_THIS' || player.playerState === 'LOCKED_PENALTY_NEXT') return;
                const answer = room[answersKey]?.[token]?.answer;
                if (answer === correctAnswer) {
                    addPoints(token, rules.correctPoints);
                    player.playerState = 'READY';
                } else {
                    subtractPoints(token, rules.wrongPoints);
                    if (rules.penaltyType === 'nextRound') {
                        player.playerState = 'LOCKED_PENALTY_THIS';
                        player.penaltyNextRound = true;
                    } else if (rules.penaltyType === 'thisRound') {
                        player.playerState = 'LOCKED_PENALTY_THIS';
                    } else {
                        player.playerState = 'READY';
                    }
                }
            });

            room.roomState = 'WAITING';
            room.canAdvance = true;
            room.lastJudgement = correctAnswer;
            room.winner = null;
            room.supportVotes = null;
            room.trueFalseAnswers = null;
            room.seasonAnswers = null;
            return room;
        });

        return transaction.committed ? { success: true } : { success: false, error: 'INVALID_STATE' };
    }

    // Undo and next-question transitions rotate the acceptance ID atomically.
    async restoreBackup() {
        if (!this.canSubmit('host')) return { success: false };
        const expectedId = this.currentRoom?.openId;
        const openId = this.newOpenId(), startsAt = this.serverNow() + 1000;
        const result = await this.roomRef.transaction(room => {
            if (!room?.backup || room.openId !== expectedId) return;
            const backup = room.backup;
            Object.assign(room, {
                players: backup.players, teams: backup.teams || null,
                roomState: backup.roomState, roundNumber: backup.roundNumber,
                winner: backup.winner || null, canAdvance: backup.canAdvance || false,
                supportVotes: backup.supportVotes || null,
                trueFalseAnswers: backup.trueFalseAnswers || null,
                seasonAnswers: backup.seasonAnswers || null,
                openId, openTimestamp: startsAt, buzzQueue: null, pendingSince: null,
                lastJudgement: null, backup: null
            });
            room.buzzWindowMs = this.collectionWindow(room);
            if (room.roomState === 'LOCKED' && room.winner) {
                room.roomState = 'OPEN'; room.winner = null; room.supportVotes = null;
                for (const player of Object.values(room.players || {})) {
                    if (['PRESSED', 'LOCKED_LOST'].includes(player.playerState)) player.playerState = 'READY';
                }
            }
            return room;
        }, undefined, false);
        return { success: result.committed };
    }

    async nextRound() {
        if (!this.canSubmit('host')) return { success: false };
        const expectedId = this.currentRoom?.openId;
        const openId = this.newOpenId(), startsAt = this.serverNow() + 1000;
        const result = await this.roomRef.transaction(room => {
            if (!room || room.openId !== expectedId || room.roomState === 'FINISHED') return;
            room.backup = JSON.parse(JSON.stringify({
                players: room.players || {}, teams: room.teams || null,
                roomState: room.roomState, roundNumber: room.roundNumber,
                winner: room.winner || null, canAdvance: room.canAdvance || false,
                supportVotes: room.supportVotes || null,
                trueFalseAnswers: room.trueFalseAnswers || null,
                seasonAnswers: room.seasonAnswers || null
            }));
            Object.assign(room, {
                roundNumber: (room.roundNumber || 1) + 1, roomState: 'OPEN',
                canAdvance: false, openId, openTimestamp: startsAt, winner: null,
                buzzQueue: null, pendingSince: null, supportVotes: null,
                trueFalseAnswers: null, seasonAnswers: null, lastJudgement: null
            });
            for (const player of Object.values(room.players || {})) {
                player.playerState = player.penaltyNextRound ? 'LOCKED_PENALTY_THIS' : 'READY';
                player.penaltyNextRound = false;
            }
            room.buzzWindowMs = this.collectionWindow(room);
            return room;
        }, undefined, false);
        return { success: result.committed, roundNumber: result.snapshot?.val()?.roundNumber };
    }

    // ルール更新
    async updateRules(newRules) {
        await this.roomRef.child('rules').update(newRules);
    }

    // ゲーム終了
    async finishGame() {
        await this.roomRef.update({
            roomState: 'FINISHED',
            canAdvance: false,
            winner: null,
            trueFalseAnswers: null,
            seasonAnswers: null
        });
    }

    // クリーンアップ
    cleanup() {
        clearTimeout(this.finalizeTimer);
        this.currentRoom = null;
        this.notifyRoom = null;
        this.listeners.forEach(({ ref, event, listener }) => {
            ref.off(event, listener);
        });
        this.listeners = [];
    }
}

// グローバルインスタンス
const roomManager = new RoomManager();window.roomManager = roomManager; // グローバルに割り当て
