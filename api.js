// API クライアント: 本番(GAS) とデモ(ブラウザ内で本物の Code.gs を動かす)
(function () {
  'use strict';

  // ---------- 本番: Google Apps Script ----------
  function RealApi(url) {
    this.url = url;
    this.demo = false;
    this.season = null; // 表示中のシーズン(null なら現在のシーズン)
  }
  RealApi.prototype.call = function (action, payload, token) {
    if (!this.url) return Promise.reject(new Error('サーバーの URL が設定されていません(config.js の API_URL を確認してください)'));
    return fetch(this.url, {
      method: 'POST',
      // text/plain にするとプリフライトが発生せず GAS で受け取れる
      body: JSON.stringify({ action: action, payload: payload || {}, token: token || null, season: this.season || null }),
      redirect: 'follow'
    }).then(function (res) {
      if (!res.ok) throw new Error('通信エラー (' + res.status + ')');
      return res.json();
    }).then(function (j) {
      if (!j.ok) throw new Error(j.error || 'エラーが発生しました');
      return j.data;
    });
  };

  // ---------- デモ: 本物の Code.gs をブラウザ内の模擬環境で動かす ----------
  var DEMO_TEAMS = ['東風ドラゴンズ', '南場フェニックス', '西家タイガース', '北家ウルフズ', '白發クラウンズ',
    '中央レッドスターズ', '九蓮ナイツ', '国士アローズ', '清一シャークス', '七対イーグルス'];
  var NICKS = ['たろう', 'はなこ', 'ケンジ', 'みさき', 'りゅう', 'あやか', 'しょう', 'まこと', 'ゆうき', 'さくら',
    'だいち', 'ひかり', 'つばさ', 'なおみ', 'こうへい', 'ちひろ', 'たける', 'みのり', 'ゆうと', 'あおい',
    'げんき', 'かなで', 'はると', 'りな', 'そうた', 'めぐみ', 'いつき', 'ことね', 'れん', 'しおり',
    'こうき', 'まゆ', 'ひろし', 'あんな', 'ゆうご', 'えみ', 'しんじ', 'のぞみ', 'かいと', 'ゆい'];

  function rng(seed) {
    return function () { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  }
  function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  function DemoApi() {
    this.demo = true;
    this.season = null;
    var self = this;
    // 写真読み取り(Gemini)の代わりに、表示中シーズンのメンバーで読み取り結果を作る
    this.env = window.GasMock.createGasBackend(window.GAS_SOURCE, { fetch: function (url, o) { return self._fakeGemini(); } });
    this._seed();
  }

  DemoApi.prototype._post = function (action, payload, token, season) {
    var r = this.env.post(action, payload, token, season);
    if (!r.ok) throw new Error('デモデータの作成に失敗しました: ' + action + ' ' + r.error);
    return r.data;
  };

  DemoApi.prototype._seed = function () {
    var env = this.env, self = this;
    var rand = rng(20261128);
    var pick = function (arr) { return arr[Math.floor(rand() * arr.length)]; };
    env.fns.initialSetup();
    var pw = env.logs.filter(function (x) { return /パスワード:/.test(x); })[0].match(/パスワード: (\w+)/)[1];
    var A = this._post('login', { nickname: 'admin', password: pw }).token;
    this._post('changePassword', { oldPassword: pw, newPassword: 'admin123' }, A);
    // 最初のシーズンを「25-26」(過去)にして、全日程終了まで入れる
    var s1 = this._post('bootstrap', {}, A).seasonId;
    this._post('saveSettings', { settings: { leagueName: '麻雀チーム対抗戦(デモ)', season: '25-26', newUserActive: true } }, A, s1);
    var teams = this._post('bootstrap', {}, A, s1).teams;
    teams.forEach(function (t, i) { self._post('saveTeam', { team: { id: t.id, name: DEMO_TEAMS[i] } }, A, s1); });
    this._post('bulkCreateUsers', { rows: NICKS.map(function (n, i) { return { nickname: n, teamName: DEMO_TEAMS[Math.floor(i / 4)], password: 'pass123' }; }) }, A, s1);
    // デモでは、たろう / pass123 ですぐ試せるよう、初回のパスワード変更を省く
    var ush = env.sheets.users._s.data, mc = ush[0].indexOf('mustChange');
    ush.slice(1).forEach(function (row) { row[mc] = false; });

    var genScores = function () {
      var s = [25000, 25000, 25000, 25000];
      var amounts = [1000, 1300, 2000, 2600, 3900, 5200, 7700, 8000, 12000, 18000];
      var hands = 8 + Math.floor(rand() * 8);
      for (var h = 0; h < hands; h++) {
        var w = Math.floor(rand() * 4), l = Math.floor(rand() * 4);
        if (w === l) continue;
        var a = pick(amounts);
        s[w] += a; s[l] -= a;
      }
      return s;
    };
    var play = function (sid, stage, teamIds, date, round, table) {
      var b = self._lastBoot;
      var ts = teamIds.slice().sort(function () { return rand() - 0.5; }).slice(0, 4);
      var sc = genScores();
      var seats = ts.map(function (tid, i) {
        var mem = b.users.filter(function (u) { return u.teamId === tid; });
        return { userId: pick(mem).id, score: sc[i] };
      });
      self._post('saveGame', { game: { stage: stage, date: date, round: round, table: table, seats: seats } }, A, sid);
    };
    var season = function (sid, plan, startDate) {
      self._lastBoot = self._post('bootstrap', {}, A, sid);
      var all = self._lastBoot.teams.map(function (t) { return t.id; });
      var d0 = new Date(startDate);
      var day = function (k) { var d = new Date(d0); d.setDate(d.getDate() + k * 7); return ymd(d); };
      var k = 0;
      plan.forEach(function (p) {
        if (p.stage !== 'regular') self._post('saveSettings', { settings: { stage: p.stage } }, A, sid);
        var st = Core.computeStandings(self._post('bootstrap', {}, A, sid).games, self._lastBoot.teams, self._post('bootstrap', {}, A, sid).settings);
        var ids = p.stage === 'regular' ? all : p.stage === 'semi' ? st.semiTeamIds : st.finalTeamIds;
        for (var i = 0; i < p.games; i++) play(sid, p.stage, ids, day(k + Math.floor(i / 6)), (i % 3) + 1, i % 6 < 3 ? 'A' : 'B');
        k += Math.ceil(p.games / 6);
      });
    };
    season(s1, [{ stage: 'regular', games: 36 }, { stage: 'semi', games: 6 }, { stage: 'final', games: 6 }], '2025-10-03');
    this._post('saveSettings', { settings: { stage: 'done' } }, A, s1);

    // 今シーズン「26-27」: 前シーズンからチーム・所属をコピーし、1人移籍
    var s2 = this._post('createSeason', { name: '26-27', copyFrom: s1, makeCurrent: true }, A).id;
    var b2 = this._post('bootstrap', {}, A, s2);
    var kenji = b2.users.filter(function (u) { return u.nickname === 'ケンジ'; })[0];
    this._post('saveUser', { user: { id: kenji.id, nickname: 'ケンジ', teamId: b2.teams[9].id, role: 'user', active: true, viewPast: false } }, A, s2);
    // はなこ には過去シーズンの閲覧を許可
    var hanako = b2.users.filter(function (u) { return u.nickname === 'はなこ'; })[0];
    this._post('saveUser', { user: { id: hanako.id, nickname: 'はなこ', teamId: hanako.teamId, role: 'user', active: true, viewPast: true } }, A, s2);
    season(s2, [{ stage: 'regular', games: 48 }, { stage: 'semi', games: 6 }], '2026-09-18');

    // 今月・来月の毎週金曜に A卓・B卓 の予定
    var tids = b2.teams.map(function (t) { return t.id; });
    var now = new Date(), rows = [], n = 0;
    for (var d = new Date(now.getFullYear(), now.getMonth(), 1); d < new Date(now.getFullYear(), now.getMonth() + 2, 1); d.setDate(d.getDate() + 1)) {
      if (d.getDay() !== 5) continue;
      ['A', 'B'].forEach(function (tb, ti) {
        var off = (n * 3 + ti * 4) % 10;
        rows.push({ date: ymd(d), time: '19:30', table: tb, round: '', stage: 'semi',
          teamIds: [0, 1, 2, 3].map(function (x) { return tids[(off + x) % 10]; }) });
      });
      n++;
    }
    this._post('bulkSchedule', { rows: rows }, A, s2);
    this._post('saveSettings', { settings: { newUserActive: false } }, A, s2);
    this._post('logout', {}, A);
  };

  /** 写真読み取りのデモ用: 表示中シーズンの出場チームから、成績表1枚分(3試合)の読み取り結果を作る */
  DemoApi.prototype._fakeGemini = function () {
    var ctx = this.env.fns.getSeasonCtx_(this.season || '');
    var users = this.env.fns.readAll_('users');
    var gs = this.env.fns.readAll_('games').filter(function (g) { return String(g.season) === ctx.id; }).map(function (g) {
      return { stage: g.stage, seats: [0, 1, 2, 3].map(function (i) { return { teamId: g['s' + i + 'Team'], point: Number(g['s' + i + 'Point']) }; }) };
    });
    var st = Core.computeStandings(gs, ctx.teams.map(function (t) { return { id: t.id }; }), ctx.settings);
    var stage = ctx.settings.stage;
    var ids = stage === 'semi' ? st.semiTeamIds : stage === 'final' || stage === 'done' ? st.finalTeamIds : ctx.teams.map(function (t) { return t.id; });
    ids = ids.slice(0, 4);
    var kata = function (s) { return s.replace(/[ぁ-ゖ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); }); };
    var sc = [[452, 318, 171, 59], [286, 391, -12, 335], [254, 223, 300, 223]];
    var seatOrder = [['東', '南', '西', '北'], ['南', '西', '北', '東'], ['西', '北', '東', '南']];
    var games = [0, 1, 2].map(function (gi) {
      return { round: gi + 1, columns: ids.map(function (tid, ci) {
        var t = ctx.teams.filter(function (x) { return x.id === tid; })[0];
        var mem = users.filter(function (u) { return ctx.members[u.id] === tid; });
        var nm = mem.length ? String(mem[gi % mem.length].nickname) : '?';
        if (gi === 0 && ci === 0) nm = kata(nm);
        if (gi === 0 && ci === 1) nm = 'もりもと'; // 未登録の名前の例
        return { team: t ? String(t.name) : '?', name: nm, seat: seatOrder[gi][ci], score: sc[gi][ci] };
      }) };
    });
    var text = JSON.stringify({ table: 'B', games: games, note: 'デモのため、写真の内容に関係なく固定の結果を表示しています。' });
    return { code: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: text }] } }] }) };
  };

  DemoApi.prototype.call = function (action, payload, token) {
    var self = this;
    if (action === 'readScoreImage') this.env.props.GEMINI_API_KEY = 'demo';
    return new Promise(function (r) { setTimeout(r, action === 'readScoreImage' ? 1200 : 120); }).then(function () {
      var r = self.env.post(action, payload, token, self.season);
      if (!r.ok) throw new Error(r.error);
      return r.data;
    });
  };

  window.createApi = function (url) {
    if (!url && window.GasMock && window.GAS_SOURCE) return new DemoApi();
    return new RealApi(url);
  };
})();
