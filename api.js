// API クライアント: 本番(GAS) とデモ(ブラウザ内) の2種類
(function () {
  'use strict';

  // ---------- 本番: Google Apps Script ----------
  function RealApi(url) {
    this.url = url;
    this.demo = false;
  }
  RealApi.prototype.call = function (action, payload, token) {
    return fetch(this.url, {
      method: 'POST',
      // text/plain にするとプリフライトが発生せず GAS で受け取れる
      body: JSON.stringify({ action: action, payload: payload || {}, token: token || null }),
      redirect: 'follow'
    }).then(function (res) {
      if (!res.ok) throw new Error('通信エラー (' + res.status + ')');
      return res.json();
    }).then(function (j) {
      if (!j.ok) throw new Error(j.error || 'エラーが発生しました');
      return j.data;
    });
  };

  // ---------- デモ: ブラウザ内のダミーデータ ----------
  var DEMO_TEAMS = ['東風ドラゴンズ', '南場フェニックス', '西家タイガース', '北家ウルフズ', '白發クラウンズ',
    '中央レッドスターズ', '九蓮ナイツ', '国士アローズ', '清一シャークス', '七対イーグルス'];
  var COLORS = ['#e53935', '#1e88e5', '#43a047', '#fb8c00', '#8e24aa', '#00acc1', '#f4511e', '#3949ab', '#c0ca33', '#6d4c41'];
  var NICKS = ['たろう', 'はなこ', 'ケンジ', 'みさき', 'りゅう', 'あやか', 'しょう', 'まこと', 'ゆうき', 'さくら',
    'だいち', 'ひかり', 'つばさ', 'なおみ', 'こうへい', 'ちひろ', 'たける', 'みのり', 'ゆうと', 'あおい',
    'げんき', 'かなで', 'はると', 'りな', 'そうた', 'めぐみ', 'いつき', 'ことね', 'れん', 'しおり',
    'こうき', 'まゆ', 'ひろし', 'あんな', 'ゆうご', 'えみ', 'しんじ', 'のぞみ', 'かいと', 'ゆい'];

  function rng(seed) {
    return function () { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  }

  function DemoApi() {
    this.demo = true;
    var rand = rng(20261128);
    var pick = function (arr) { return arr[Math.floor(rand() * arr.length)]; };
    this.settings = {
      leagueName: '麻雀チーム対抗戦(デモ)', season: '2026-27', stage: 'semi', semiTeams: 6, finalTeams: 4,
      carryRate: 0.5, startScore: 25000, returnScore: 30000, uma: '50,10,-10,-30', tieRule: 'seat',
      requireDistinctTeams: true
    };
    this.teams = DEMO_TEAMS.map(function (n, i) { return { id: 't' + (i + 1), name: n, color: COLORS[i], order: i + 1 }; });
    var users = [{ id: 'u0', nickname: 'admin', teamId: '', role: 'admin', active: true, password: 'admin123' }];
    NICKS.forEach(function (n, i) {
      users.push({ id: 'u' + (i + 1), nickname: n, teamId: 't' + (Math.floor(i / 4) + 1), role: 'user', active: true, password: 'pass123' });
    });
    this.users = users;
    this.sessions = {};
    this.games = [];
    this.seq = 1;

    var self = this;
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
    var makeGame = function (stage, teamIds, dateIdx, round, table) {
      var ts = teamIds.slice().sort(function () { return rand() - 0.5; }).slice(0, 4);
      var seats = ts.map(function (tid) {
        var members = self.users.filter(function (u) { return u.teamId === tid; });
        return { userId: pick(members).id };
      });
      var sc = genScores();
      seats.forEach(function (s, i) { s.score = sc[i]; });
      var d = new Date(2026, 8, 15 + dateIdx);
      var date = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      self._saveGame({ id: '', stage: stage, date: date, round: round, table: table, note: '', seats: seats }, 'u0', true);
    };
    var allTeams = this.teams.map(function (t) { return t.id; });
    for (var i = 0; i < 60; i++) makeGame('regular', allTeams, Math.floor(i / 4) * 2, Math.floor(i / 2) % 2 + 1, i % 2 ? 'B' : 'A');
    // 今月・来月の毎週金曜に A卓・B卓 の予定を入れる
    this.schedule = [];
    var now = new Date(), tids = this.teams.map(function (t) { return t.id; }), k = 0;
    for (var d = new Date(now.getFullYear(), now.getMonth(), 1); d < new Date(now.getFullYear(), now.getMonth() + 2, 1); d.setDate(d.getDate() + 1)) {
      if (d.getDay() !== 5) continue;
      var ds = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      ['A', 'B'].forEach(function (tb, ti) {
        var off = (k * 3 + ti * 4) % 10;
        self.schedule.push({ id: 's' + (k * 2 + ti), date: ds, time: '19:00', table: tb, round: '', stage: 'semi',
          teamIds: [0, 1, 2, 3].map(function (n) { return tids[(off + n) % 10]; }), note: '' });
      });
      k++;
    }
    var st = Core.computeStandings(this.games, this.teams, this.settings);
    for (var j = 0; j < 8; j++) makeGame('semi', st.semiTeamIds, 70 + Math.floor(j / 2) * 2, (j % 2) + 1, 'A');
  }

  function err(msg) { return Promise.reject(new Error(msg)); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function pub(u) { return { id: u.id, nickname: u.nickname, teamId: u.teamId, role: u.role, active: u.active }; }

  DemoApi.prototype._me = function (token) {
    var id = this.sessions[token];
    var u = this.users.filter(function (x) { return x.id === id; })[0];
    if (!u || !u.active) throw new Error('ログインしてください');
    return u;
  };

  DemoApi.prototype._normSchedule = function (input) {
    var self = this;
    var date = String(input.date || '').trim().replace(/\//g, '-');
    var m = date.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!m) throw new Error('日付は 2026-12-05 の形で入力してください');
    date = m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    var time = String(input.time || '').trim();
    if (time && !/^\d{1,2}:\d{2}$/.test(time)) throw new Error('時刻は 19:00 の形で入力してください');
    if (time) time = ('0' + time).slice(-5);
    var table = String(input.table || '').trim().toUpperCase();
    if (table && ['A', 'B'].indexOf(table) < 0) throw new Error('卓は A か B を入力してください');
    var ids = (input.teamIds || []).map(function (x) { return String(x || '').trim(); }).filter(Boolean).map(function (x) {
      var t = self.teams.filter(function (tt) { return tt.id === x || tt.name === x; })[0];
      if (!t) throw new Error('チーム「' + x + '」が見つかりません');
      return t.id;
    });
    if (ids.length < 2) throw new Error('チームを2つ以上選んでください');
    if (new Set(ids).size !== ids.length) throw new Error('同じチームが重複しています');
    var round = String(input.round == null ? '' : input.round).trim();
    return { date: date, time: time, table: table, round: round === '' ? '' : Number(round), stage: input.stage || 'regular', teamIds: ids, note: String(input.note || '') };
  };

  DemoApi.prototype._saveGame = function (input, meId, skipQualCheck) {
    var self = this, settings = this.settings;
    if (!input.seats || input.seats.length !== 4) throw new Error('4人分の結果を入力してください');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.date || ''))) throw new Error('日付を入力してください');
    if (['A', 'B'].indexOf(String(input.table || '')) < 0) throw new Error('卓(A/B)を選んでください');
    var ids = [], teamIds = [], scores = [];
    input.seats.forEach(function (s, i) {
      var u = self.users.filter(function (x) { return x.id === s.userId; })[0];
      if (!u) throw new Error(Core.SEAT_LABEL[i] + '家のユーザーを選んでください');
      var sc = Number(s.score);
      if (s.score === '' || isNaN(sc) || Math.round(sc) !== sc) throw new Error('点数は整数で入力してください');
      if (sc % 100 !== 0) throw new Error('点数は100点単位で入力してください');
      ids.push(u.id); teamIds.push(u.teamId); scores.push(sc);
    });
    if (new Set(ids).size !== 4) throw new Error('同じユーザーが重複しています');
    if (teamIds.some(function (t) { return !t; })) throw new Error('チーム未所属のユーザーがいます');
    if (settings.requireDistinctTeams && new Set(teamIds).size !== 4) throw new Error('同卓の4人は別々のチームにしてください');
    var total = scores.reduce(function (a, b) { return a + b; }, 0);
    if (total !== settings.startScore * 4) throw new Error('4人の合計が ' + total + ' 点です。' + (settings.startScore * 4) + ' 点になるよう確認してください（供託はトップに加算）');
    var existing = input.id ? this.games.filter(function (g) { return g.id === input.id; })[0] : null;
    if (!skipQualCheck && input.stage !== 'regular') {
      var others = this.games.filter(function (g) { return !existing || g.id !== existing.id; });
      var st = Core.computeStandings(others, this.teams, settings);
      var allowed = input.stage === 'semi' ? st.semiTeamIds : st.finalTeamIds;
      if (teamIds.some(function (t) { return allowed.indexOf(t) < 0; })) {
        throw new Error((input.stage === 'semi' ? 'セミファイナル' : 'ファイナル') + 'に進出していないチームの選手が含まれています');
      }
    }
    if (existing) {
      existing.seats.forEach(function (s, i) { if (s.userId === ids[i]) teamIds[i] = s.teamId; });
    }
    var res = Core.calcGame(scores, settings);
    var g = existing || { id: 'g' + (this.seq++), createdAt: new Date().toISOString() };
    g.stage = input.stage; g.date = input.date;
    g.round = input.round === '' || input.round == null ? '' : Number(input.round);
    g.note = String(input.note || '');
    g.table = String(input.table);
    g.seats = ids.map(function (id, i) { return { seat: i, userId: id, teamId: teamIds[i], score: scores[i], rank: res[i].rank, point: res[i].point }; });
    g.updatedAt = new Date().toISOString(); g.updatedBy = meId;
    if (!existing) this.games.push(g);
    return clone(g);
  };

  DemoApi.prototype.call = function (action, p, token) {
    var self = this;
    p = p || {};
    return new Promise(function (resolve) { setTimeout(resolve, 150); }).then(function () {
      if (action === 'login') {
        var u = self.users.filter(function (x) { return x.nickname.toLowerCase() === String(p.nickname || '').trim().toLowerCase(); })[0];
        if (!u || !u.active || u.password !== p.password) throw new Error('ニックネームまたはパスワードが違います');
        var t = 'demo-' + Math.random().toString(36).slice(2);
        self.sessions[t] = u.id;
        return { token: t, user: pub(u) };
      }
      var me = self._me(token);
      if (action === 'logout') { delete self.sessions[token]; return true; }
      if (action === 'bootstrap') {
        return clone({ me: pub(me), settings: self.settings, teams: self.teams, users: self.users.map(pub), games: self.games, schedule: self.schedule });
      }
      if (action === 'changePassword') {
        if (me.password !== p.oldPassword) throw new Error('現在のパスワードが違います');
        if (!p.newPassword || p.newPassword.length < 6) throw new Error('パスワードは6文字以上にしてください');
        me.password = p.newPassword; return true;
      }
      if (me.role !== 'admin') throw new Error('管理者権限が必要です');
      if (action === 'readScoreImage') {
        // デモでは画像を送らず、出場できるチームのメンバーで固定の読み取り結果を作る
        var st = Core.computeStandings(self.games, self.teams, self.settings);
        var ids = (self.settings.stage === 'regular' ? self.teams.map(function (t) { return t.id; }) : self.settings.stage === 'semi' ? st.semiTeamIds : st.finalTeamIds).slice(0, 4);
        var kata = function (s) { return s.replace(/[\u3041-\u3096]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); }); };
        var sc = [[452, 318, 171, 59], [286, 391, -12, 335], [254, 223, 300, 223]];
        var seatOrder = [['東', '南', '西', '北'], ['南', '西', '北', '東'], ['西', '北', '東', '南']];
        var games = [0, 1, 2].map(function (gi) {
          return { round: gi + 1, columns: ids.map(function (tid, ci) {
            var t = self.teams.filter(function (x) { return x.id === tid; })[0];
            var mem = self.users.filter(function (u) { return u.teamId === tid; });
            var nm = mem[gi % mem.length].nickname;
            return { team: t.name, name: gi === 0 && ci === 0 ? kata(nm) : (gi === 0 && ci === 1 ? 'もりもと' : nm), seat: seatOrder[gi][ci], score: sc[gi][ci] };
          }) };
        });
        return new Promise(function (r) { setTimeout(r, 1200); }).then(function () {
          return { model: 'demo', table: 'B', note: 'デモのため、写真の内容に関係なく固定の結果を表示しています。', games: games };
        });
      }
      switch (action) {
        case 'saveGame': return self._saveGame(p.game, me.id, false);
        case 'saveSchedule': {
          var it = self._normSchedule(p.item);
          var ex2 = p.item.id ? self.schedule.filter(function (x) { return x.id === p.item.id; })[0] : null;
          it.id = ex2 ? ex2.id : 's' + Date.now();
          if (ex2) Object.assign(ex2, it); else self.schedule.push(it);
          return clone(it);
        }
        case 'deleteSchedule': self.schedule = self.schedule.filter(function (x) { return x.id !== p.id; }); return true;
        case 'bulkSchedule': {
          var errs2 = [], add2 = [];
          p.rows.forEach(function (r, i) {
            try { var v = self._normSchedule(r); v.id = 's' + Date.now() + i; add2.push(v); } catch (e) { errs2.push((i + 1) + '行目: ' + e.message); }
          });
          if (errs2.length) throw new Error(errs2.slice(0, 10).join('\n'));
          self.schedule = self.schedule.concat(add2);
          return { created: add2.length };
        }
        case 'deleteGame': self.games = self.games.filter(function (g) { return g.id !== p.id; }); return true;
        case 'saveUser': {
          var inp = p.user, nick = String(inp.nickname || '').trim();
          if (!nick || nick.length > 20) throw new Error('ニックネームは1〜20文字で入力してください');
          if (self.users.some(function (x) { return x.nickname.toLowerCase() === nick.toLowerCase() && x.id !== inp.id; })) throw new Error('そのニックネームは既に使われています');
          var ex = inp.id ? self.users.filter(function (x) { return x.id === inp.id; })[0] : null;
          if (ex && ex.id === me.id && inp.role !== 'admin') throw new Error('自分自身の管理者権限は外せません');
          if ((!ex || inp.password) && (!inp.password || inp.password.length < 6)) throw new Error('パスワードは6文字以上にしてください');
          var nu = ex || { id: 'u' + Date.now() };
          nu.nickname = nick; nu.teamId = inp.teamId || ''; nu.role = inp.role === 'admin' ? 'admin' : 'user';
          nu.active = inp.active !== false;
          if (inp.password) nu.password = inp.password;
          if (!ex) self.users.push(nu);
          return pub(nu);
        }
        case 'bulkCreateUsers': {
          var errors = [], add = [];
          var names = {};
          self.users.forEach(function (x) { names[x.nickname.toLowerCase()] = true; });
          p.rows.forEach(function (r, i) {
            var n = String(r.nickname || '').trim();
            var team = self.teams.filter(function (t) { return t.name === String(r.teamName || '').trim(); })[0];
            if (!n || n.length > 20) return errors.push((i + 1) + '行目: ニックネームが不正です');
            if (names[n.toLowerCase()]) return errors.push((i + 1) + '行目: 「' + n + '」は既に使われています');
            if (!team) return errors.push((i + 1) + '行目: チームが見つかりません');
            names[n.toLowerCase()] = true;
            add.push({ id: 'u' + Date.now() + i, nickname: n, teamId: team.id, role: 'user', active: true, password: r.password });
          });
          if (errors.length) throw new Error(errors.slice(0, 10).join('\n'));
          self.users = self.users.concat(add);
          return { created: add.length };
        }
        case 'deleteUser': {
          if (p.id === me.id) throw new Error('自分自身は削除できません');
          if (self.games.some(function (g) { return g.seats.some(function (s) { return s.userId === p.id; }); })) throw new Error('対局記録があるユーザーは削除できません。「無効」にしてください');
          self.users = self.users.filter(function (x) { return x.id !== p.id; }); return true;
        }
        case 'resetPassword': {
          if (!p.newPassword || p.newPassword.length < 6) throw new Error('パスワードは6文字以上にしてください');
          self.users.filter(function (x) { return x.id === p.id; })[0].password = p.newPassword; return true;
        }
        case 'saveTeam': {
          var t = self.teams.filter(function (x) { return x.id === p.team.id; })[0];
          var name = String(p.team.name || '').trim();
          if (!name) throw new Error('チーム名を入力してください');
          t.name = name; if (p.team.color) t.color = p.team.color; return clone(t);
        }
        case 'saveSettings': {
          var s = Object.assign({}, self.settings, p.settings);
          ['semiTeams', 'finalTeams', 'carryRate', 'startScore', 'returnScore'].forEach(function (k) { s[k] = Number(s[k]); });
          if (Core.parseUma(s.uma).length !== 4) throw new Error('順位点は「50,10,-10,-30」の形で4つ入力してください');
          self.settings = s;
          self.games.forEach(function (g) {
            var res = Core.calcGame(g.seats.map(function (x) { return x.score; }), s);
            g.seats.forEach(function (x, i) { x.rank = res[i].rank; x.point = res[i].point; });
          });
          return clone(s);
        }
      }
      throw new Error('不明な操作です');
    }).catch(function (e) { return err(e.message); });
  };

  window.createApi = function (url) { return url ? new RealApi(url) : new DemoApi(); };
})();
