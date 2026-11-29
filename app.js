// 麻雀チーム対抗戦 — 画面
(function () {
  'use strict';

  var C = window.Core;
  var cfg = window.APP_CONFIG || {};
  var api = window.createApi(cfg.API_URL);
  var $root = document.getElementById('app');
  var $modal = document.getElementById('modal');
  var $toast = document.getElementById('toast');
  var $loading = document.getElementById('loading');

  var state = { token: null, data: null, ui: {} };

  // ---------- 保存領域 (使えない環境でも動くように) ----------
  var store = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 無視 */ } },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) { /* 無視 */ } }
  };
  var KEY = api.demo ? 'mjl_demo_' : 'mjl_';

  // ---------- ユーティリティ ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function teamById(id) { return (state.data.teams || []).filter(function (t) { return t.id === id; })[0]; }
  function userById(id) { return (state.data.users || []).filter(function (u) { return u.id === id; })[0]; }
  function teamName(id) { var t = teamById(id); return t ? t.name : '—'; }
  function teamColor(id) { var t = teamById(id); return t ? t.color : '#9e9e9e'; }
  function nick(id) { var u = userById(id); return u ? u.nickname : '(削除済み)'; }
  function isAdmin() { return state.data && state.data.me.role === 'admin'; }
  function ptClass(x) { return x > 0 ? 'plus' : (x < 0 ? 'minus' : ''); }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function genPassword() {
    var chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    var a = new Uint32Array(8);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (x) { return chars[x % chars.length]; }).join('');
  }
  function curStage() {
    var s = state.data.settings.stage;
    return s === 'done' ? 'final' : s;
  }
  function sortedGames() { return state.data.games.slice().sort(C.cmpGame); }

  function toast(msg, isErr) {
    $toast.textContent = msg;
    $toast.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { $toast.className = 'toast'; }, isErr ? 5000 : 2500);
  }
  function busy(on) { $loading.hidden = !on; }

  function call(action, payload, opts) {
    opts = opts || {};
    if (!opts.silent) busy(true);
    return api.call(action, payload, state.token).then(function (d) {
      busy(false); return d;
    }, function (e) {
      busy(false);
      if (/ログイン/.test(e.message) && action !== 'login') { logoutLocal(); }
      toast(e.message, true);
      throw e;
    });
  }

  // ---------- 起動 ----------
  function start() {
    state.token = store.get(KEY + 'token');
    var cached = store.get(KEY + 'cache');
    if (state.token && cached) { state.data = cached; render(); }
    if (state.token) refresh(!cached).catch(function () { if (!state.data) renderLogin(); });
    else renderLogin();
    window.addEventListener('hashchange', function () { closeModal(); if (state.data) render(); window.scrollTo(0, 0); });
  }

  function refresh(showBusy) {
    return call('bootstrap', {}, { silent: !showBusy }).then(function (d) {
      state.data = d;
      store.set(KEY + 'cache', d);
      render();
    });
  }

  function logoutLocal() {
    state.token = null; state.data = null;
    store.del(KEY + 'token'); store.del(KEY + 'cache');
    closeModal();
    renderLogin();
  }

  // ---------- ログイン ----------
  function renderLogin() {
    document.title = 'ログイン';
    $root.innerHTML =
      '<div class="login">' +
      '<div class="login-logo">🀄</div>' +
      '<h1>麻雀チーム対抗戦</h1>' +
      (api.demo ? '<div class="demo-note">デモモードです(データはブラウザ内だけ、再読み込みで元に戻ります)<br>管理者: <b>admin</b> / <b>admin123</b><br>一般ユーザー: <b>たろう</b> / <b>pass123</b></div>' : '') +
      '<form id="loginForm" class="card">' +
      '<label>ニックネーム<input name="nickname" autocomplete="username" required></label>' +
      '<label>パスワード<input name="password" type="password" autocomplete="current-password" required></label>' +
      '<button class="btn primary block" type="submit">ログイン</button>' +
      '</form>' +
      '<p class="muted small center">パスワードを忘れた場合は管理者に連絡してください</p>' +
      '</div>';
    document.getElementById('loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target;
      call('login', { nickname: f.nickname.value, password: f.password.value }).then(function (r) {
        state.token = r.token;
        store.set(KEY + 'token', r.token);
        location.hash = '#/standings';
        return refresh(true);
      }).catch(function () {});
    });
  }

  // ---------- レイアウト ----------
  function route() {
    var h = location.hash.replace(/^#\/?/, '');
    var parts = h.split('/');
    return { name: parts[0] || 'standings', a: parts[1], b: parts[2] };
  }

  function render() {
    var r = route();
    var s = state.data.settings;
    if (r.name === 'admin' && !isAdmin()) r = { name: 'standings' };
    document.title = s.leagueName;
    var body;
    switch (r.name) {
      case 'players': body = viewPlayers(); break;
      case 'me': body = viewPlayer(state.data.me.id, true); break;
      case 'player': body = viewPlayer(r.a, false); break;
      case 'team': body = viewTeam(r.a); break;
      case 'games': body = viewGames(); break;
      case 'admin': body = viewAdmin(r.a || 'input', r.b); break;
      default: r.name = 'standings'; body = viewStandings();
    }
    var nav = [
      ['standings', '🏆', '順位'], ['players', '👥', '個人'], ['me', '📊', '成績'], ['games', '🀄', '試合']
    ];
    if (isAdmin()) nav.push(['admin', '⚙️', '管理']);
    var active = { player: 'players', team: 'standings' }[r.name] || r.name;
    $root.innerHTML =
      '<header class="topbar">' +
      '<div class="title"><div class="league">' + esc(s.leagueName) + '</div>' +
      '<div class="sub">' + esc(s.season) + ' ・ <span class="stage-badge">' + esc(C.STAGE_LABEL[s.stage]) + '</span>' +
      (api.demo ? ' ・ <span class="demo-badge">デモ</span>' : '') + '</div></div>' +
      '<button class="icon-btn" data-act="refresh" aria-label="更新">⟳</button>' +
      '<button class="icon-btn" data-act="account" aria-label="アカウント">' + esc(state.data.me.nickname.slice(0, 1)) + '</button>' +
      '</header>' +
      '<main class="content">' + body + '</main>' +
      '<nav class="bottomnav">' + nav.map(function (n) {
        return '<a href="#/' + n[0] + '" class="' + (active === n[0] ? 'on' : '') + '"><span>' + n[1] + '</span>' + n[2] + '</a>';
      }).join('') + '</nav>';
    afterRender(r);
  }

  function stageTabs(sel, key, includeAll) {
    var list = C.STAGES.slice();
    if (includeAll) list.push('all');
    return '<div class="seg">' + list.map(function (s) {
      var label = s === 'all' ? '通算' : (s === 'regular' ? 'レギュラー' : s === 'semi' ? 'セミ' : 'ファイナル');
      return '<button data-act="setui" data-key="' + key + '" data-val="' + s + '" class="' + (sel === s ? 'on' : '') + '">' + label + '</button>';
    }).join('') + '</div>';
  }

  // ---------- チーム順位 ----------
  function viewStandings() {
    var d = state.data, s = d.settings;
    var stage = state.ui.standStage || curStage();
    var st = C.computeStandings(d.games, d.teams, s);
    var rows = st[stage];
    var reached = C.STAGES.indexOf(stage) <= C.STAGES.indexOf(curStage()) || s.stage === 'done';
    var border = stage === 'regular' ? Number(s.semiTeams) : stage === 'semi' ? Number(s.finalTeams) : 0;
    var nGames = d.games.filter(function (g) { return g.stage === stage; }).length;
    var myTeam = d.me.teamId;

    var html = stageTabs(stage, 'standStage');
    html += '<div class="meta">' + C.STAGE_LABEL[stage] + ' ・ ' + nGames + '試合消化' +
      (stage !== 'regular' ? ' ・ 前ステージのポイントを' + (Number(s.carryRate) * 100) + '%持ち越し' : '') + '</div>';
    if (!reached) html += '<div class="notice">まだ' + C.STAGE_LABEL[stage] + 'は始まっていません。現時点の順位で進出チームを表示しています(暫定)</div>';

    html += '<div class="card list standings">';
    rows.forEach(function (r, i) {
      var t = teamById(r.teamId);
      var prev = i > 0 ? rows[i - 1].pt : null;
      var diff = prev === null ? '' : 'ー' + Math.abs(Math.round((prev - r.pt) * 100) / 100).toFixed(1);
      var champion = stage === 'final' && s.stage === 'done' && i === 0;
      html += '<a class="row team-row' + (r.teamId === myTeam ? ' mine' : '') + '" href="#/team/' + r.teamId + '">' +
        '<div class="rank r' + r.rank + '">' + (champion ? '👑' : r.rank) + '</div>' +
        '<div class="colorbar" style="background:' + esc(t.color) + '"></div>' +
        '<div class="grow"><div class="name">' + esc(t.name) + '</div>' +
        '<div class="small muted">' + r.games + '試合' +
        (stage !== 'regular' ? ' ・ 持越 ' + C.fmtPt(r.carry) + ' / 今ステージ ' + C.fmtPt(r.stagePt) : '') + '</div></div>' +
        '<div class="right"><div class="pt ' + ptClass(r.pt) + '">' + C.fmtPt(r.pt) + '</div>' +
        '<div class="small muted">' + diff + '</div></div></a>';
      if (border && i === border - 1 && rows.length > border) {
        html += '<div class="borderline"><span>' + (stage === 'regular' ? 'セミファイナル進出ライン' : 'ファイナル進出ライン') + '</span></div>';
      }
    });
    html += '</div>';
    if (stage === 'regular' && d.teams.length > Number(s.semiTeams)) {
      html += '<p class="muted small">上位' + s.semiTeams + 'チームがセミファイナル、さらに上位' + s.finalTeams + 'チームがファイナルに進出します。</p>';
    }
    return html;
  }

  // ---------- チーム詳細 ----------
  function viewTeam(id) {
    var t = teamById(id);
    if (!t) return '<div class="notice">チームが見つかりません</div>';
    var stage = state.ui.teamStage || 'all';
    var games = state.data.games;
    var members = state.data.users.filter(function (u) { return u.teamId === id; });
    // 移籍した選手の過去記録も含める
    var extra = {};
    games.forEach(function (g) { g.seats.forEach(function (s) { if (s.teamId === id) extra[s.userId] = true; }); });
    Object.keys(extra).forEach(function (uid) {
      if (!members.some(function (m) { return m.id === uid; })) { var u = userById(uid); if (u) members.push(u); }
    });
    var teamGames = games.filter(function (g) { return g.seats.some(function (s) { return s.teamId === id; }); });
    var rows = members.map(function (u) {
      var sub = teamGames.map(function (g) {
        return { stage: g.stage, date: g.date, round: g.round, id: g.id, seats: g.seats.filter(function (s) { return s.teamId === id; }) };
      });
      return { user: u, stats: C.playerStats(u.id, sub, stage) };
    }).sort(function (a, b) { return b.stats.pt - a.stats.pt; });
    var total = rows.reduce(function (a, r) { return a + r.stats.pt; }, 0);

    var html = '<a class="back" href="#/standings">‹ 順位表</a>';
    html += '<div class="team-head" style="border-color:' + esc(t.color) + '"><div class="name">' + esc(t.name) + '</div>' +
      '<div class="pt ' + ptClass(total) + '">' + C.fmtPt(Math.round(total * 10) / 10) + '</div>' +
      '<div class="small muted">' + (stage === 'all' ? '全ステージの獲得ポイント合計(持ち越し除く)' : C.STAGE_LABEL[stage] + 'の獲得ポイント') + '</div></div>';
    html += stageTabs(stage, 'teamStage', true);
    html += '<div class="card list">';
    if (!rows.length) html += '<div class="empty">所属メンバーがいません</div>';
    rows.forEach(function (r) {
      var s = r.stats;
      html += '<a class="row" href="#/player/' + r.user.id + '"><div class="grow"><div class="name">' + esc(r.user.nickname) +
        (r.user.teamId !== id ? ' <span class="tag">移籍</span>' : '') + '</div>' +
        '<div class="small muted">' + s.games + '試合 ・ 平均着順 ' + (s.games ? s.avgRank.toFixed(2) : '-') + ' ・ トップ率 ' + (s.games ? C.pct(s.topRate) : '-') + '</div></div>' +
        '<div class="pt ' + ptClass(s.pt) + '">' + C.fmtPt(s.pt) + '</div></a>';
    });
    html += '</div>';
    return html;
  }

  // ---------- 個人ランキング ----------
  function viewPlayers() {
    var stage = state.ui.plStage || 'regular';
    var sort = state.ui.plSort || 'pt';
    var team = state.ui.plTeam || '';
    var list = C.playerRanking(state.data.users, state.data.games, stage);
    if (team) list = list.filter(function (x) { return x.user.teamId === team; });
    var key = {
      pt: function (x) { return x.stats.pt; }, avgRank: function (x) { return -x.stats.avgRank; },
      topRate: function (x) { return x.stats.topRate; }, lastAvoidRate: function (x) { return x.stats.lastAvoidRate; },
      games: function (x) { return x.stats.games; }
    }[sort];
    list.sort(function (a, b) { return key(b) - key(a) || b.stats.pt - a.stats.pt; });

    var html = stageTabs(stage, 'plStage', true);
    html += '<div class="filters"><select data-act="setui-select" data-key="plSort">' +
      [['pt', 'ポイント順'], ['avgRank', '平均着順順'], ['topRate', 'トップ率順'], ['lastAvoidRate', 'ラス回避率順'], ['games', '試合数順']].map(function (o) {
        return '<option value="' + o[0] + '"' + (sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select>' +
      '<select data-act="setui-select" data-key="plTeam"><option value="">全チーム</option>' +
      state.data.teams.map(function (t) { return '<option value="' + t.id + '"' + (team === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') +
      '</select></div>';
    html += '<div class="card list">';
    if (!list.length) html += '<div class="empty">まだ試合がありません</div>';
    list.forEach(function (x, i) {
      var s = x.stats, mine = x.user.id === state.data.me.id;
      var val = sort === 'pt' || sort === 'games' ? C.fmtPt(s.pt)
        : sort === 'avgRank' ? s.avgRank.toFixed(2) : C.pct(sort === 'topRate' ? s.topRate : s.lastAvoidRate);
      html += '<a class="row' + (mine ? ' mine' : '') + '" href="#/player/' + x.user.id + '">' +
        '<div class="rank">' + (i + 1) + '</div>' +
        '<div class="colorbar" style="background:' + esc(teamColor(x.user.teamId)) + '"></div>' +
        '<div class="grow"><div class="name">' + esc(x.user.nickname) + '</div>' +
        '<div class="small muted">' + esc(teamName(x.user.teamId)) + ' ・ ' + s.games + '試合 ・ ' +
        s.ranks.join('-') + '</div></div>' +
        '<div class="pt ' + (sort === 'pt' || sort === 'games' ? ptClass(s.pt) : '') + '">' + val + '</div></a>';
    });
    html += '</div>';
    return html;
  }

  // ---------- 個人成績 ----------
  function viewPlayer(id, isMe) {
    var u = userById(id);
    if (!u) return '<div class="notice">ユーザーが見つかりません</div>';
    var stage = state.ui.meStage || 'all';
    var s = C.playerStats(id, state.data.games, stage);
    var html = isMe ? '' : '<a class="back" href="#/players">‹ 個人ランキング</a>';
    html += '<div class="profile"><div class="avatar" style="background:' + esc(teamColor(u.teamId)) + '">' + esc(u.nickname.slice(0, 1)) + '</div>' +
      '<div><div class="name">' + esc(u.nickname) + (isMe ? ' <span class="small muted">(あなた)</span>' : '') + '</div>' +
      '<div class="small muted">' + (u.teamId ? '<a href="#/team/' + u.teamId + '">' + esc(teamName(u.teamId)) + '</a>' : 'チーム未所属') + '</div></div></div>';
    html += stageTabs(stage, 'meStage', true);
    if (!s.games) {
      return html + '<div class="card empty">' + (stage === 'all' ? 'まだ対戦記録がありません' : 'このステージの対戦記録はありません') + '</div>';
    }
    html += '<div class="stats-grid">' +
      stat('ポイント', '<span class="' + ptClass(s.pt) + '">' + C.fmtPt(s.pt) + '</span>') +
      stat('試合数', s.games) +
      stat('平均着順', s.avgRank.toFixed(2)) +
      stat('平均pt', C.fmtPt(s.avgPt)) +
      stat('トップ率', C.pct(s.topRate)) +
      stat('連対率', C.pct(s.rentaiRate)) +
      stat('ラス回避率', C.pct(s.lastAvoidRate)) +
      stat('平均素点', C.fmtScore(s.avgScore)) +
      stat('最高素点', C.fmtScore(s.maxScore)) +
      '</div>';
    html += '<div class="card"><div class="card-title">着順分布</div><div class="rankbar">' +
      s.ranks.map(function (n, i) {
        var w = s.games ? n / s.games * 100 : 0;
        return '<div class="seg-r r' + (i + 1) + '" style="width:' + w + '%">' + (w >= 10 ? (i + 1) + '着' : '') + '</div>';
      }).join('') + '</div>' +
      '<div class="rank-legend">' + s.ranks.map(function (n, i) { return '<span>' + (i + 1) + '着 <b>' + n + '</b>回</span>'; }).join('') + '</div></div>';

    html += '<div class="section-title">対戦履歴</div><div class="card list">';
    s.history.forEach(function (h) {
      html += gameRow(h.game, h.seat);
    });
    html += '</div>';
    return html;
  }
  function stat(label, val) { return '<div class="stat"><div class="label">' + label + '</div><div class="val">' + val + '</div></div>'; }

  function gameRow(g, mySeat) {
    var open = state.ui.openGame === g.id;
    var head = '<div class="row clickable" data-act="toggle-game" data-id="' + g.id + '">' +
      '<div class="rank-badge r' + mySeat.rank + '">' + mySeat.rank + '</div>' +
      '<div class="grow"><div class="name">' + esc(g.date) + (g.round !== '' ? ' 第' + g.round + '試合' : '') + '</div>' +
      '<div class="small muted">' + C.STAGE_LABEL[g.stage] + ' ・ ' + C.SEAT_LABEL[mySeat.seat] + '家 ・ ' + C.fmtScore(mySeat.score) + '点</div></div>' +
      '<div class="pt ' + ptClass(mySeat.point) + '">' + C.fmtPt(mySeat.point) + '</div></div>';
    return head + (open ? '<div class="game-detail">' + gameTable(g, mySeat.userId) + '</div>' : '');
  }

  function gameTable(g, highlight) {
    var seats = g.seats.slice().sort(function (a, b) { return a.rank - b.rank || a.seat - b.seat; });
    return '<table class="gt">' + seats.map(function (s) {
      return '<tr class="' + (s.userId === highlight ? 'mine' : '') + '"><td class="rk r' + s.rank + '">' + s.rank + '</td>' +
        '<td><span class="dot" style="background:' + esc(teamColor(s.teamId)) + '"></span>' + esc(nick(s.userId)) +
        '<div class="small muted">' + C.SEAT_LABEL[s.seat] + ' ・ ' + esc(teamName(s.teamId)) + '</div></td>' +
        '<td class="num">' + C.fmtScore(s.score) + '</td><td class="num pt ' + ptClass(s.point) + '">' + C.fmtPt(s.point) + '</td></tr>';
    }).join('') + '</table>';
  }

  // ---------- 試合結果一覧 ----------
  function viewGames() {
    var stage = state.ui.gStage || 'all';
    var team = state.ui.gTeam || '';
    var limit = state.ui.gLimit || 30;
    var games = sortedGames().reverse().filter(function (g) {
      return (stage === 'all' || g.stage === stage) && (!team || g.seats.some(function (s) { return s.teamId === team; }));
    });
    var html = stageTabs(stage, 'gStage', true);
    html += '<div class="filters"><select data-act="setui-select" data-key="gTeam"><option value="">全チーム</option>' +
      state.data.teams.map(function (t) { return '<option value="' + t.id + '"' + (team === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') +
      '</select>' + (isAdmin() ? '<a class="btn primary" href="#/admin/input">＋ 結果入力</a>' : '') + '</div>';
    if (!games.length) return html + '<div class="card empty">試合がありません</div>';
    var lastDate = null;
    games.slice(0, limit).forEach(function (g) {
      if (g.date !== lastDate) { html += '<div class="section-title">' + esc(g.date) + '</div>'; lastDate = g.date; }
      html += '<div class="card game-card"><div class="gc-head">' + C.STAGE_LABEL[g.stage] +
        (g.round !== '' ? ' ・ 第' + g.round + '試合' : '') + (g.note ? ' ・ ' + esc(g.note) : '') +
        (isAdmin() ? '<span class="gc-actions"><a href="#/admin/input/' + g.id + '">編集</a><button data-act="del-game" data-id="' + g.id + '">削除</button></span>' : '') +
        '</div>' + gameTable(g, state.data.me.id) + '</div>';
    });
    if (games.length > limit) html += '<button class="btn block" data-act="more-games">さらに表示(残り' + (games.length - limit) + '試合)</button>';
    return html;
  }

  // ---------- 管理 ----------
  function viewAdmin(tab, arg) {
    var tabs = [['input', '結果入力'], ['users', 'ユーザー'], ['teams', 'チーム'], ['settings', '設定']];
    var html = '<div class="seg">' + tabs.map(function (t) {
      return '<a href="#/admin/' + t[0] + '" class="' + (tab === t[0] ? 'on' : '') + '">' + t[1] + '</a>';
    }).join('') + '</div>';
    if (tab === 'users') return html + adminUsers();
    if (tab === 'teams') return html + adminTeams();
    if (tab === 'settings') return html + adminSettings();
    return html + adminInput(arg);
  }

  function adminInput(editId) {
    var d = state.data, s = d.settings;
    var g = editId ? d.games.filter(function (x) { return x.id === editId; })[0] : null;
    var stage = g ? g.stage : curStage();
    var html = '<form id="gameForm" class="card form">' +
      '<div class="card-title">' + (g ? '試合結果の編集' : '試合結果の入力') + '</div>' +
      '<div class="row3">' +
      '<label>ステージ<select name="stage">' + C.STAGES.map(function (x) {
        return '<option value="' + x + '"' + (x === stage ? ' selected' : '') + '>' + C.STAGE_LABEL[x] + '</option>';
      }).join('') + '</select></label>' +
      '<label>日付<input type="date" name="date" value="' + esc(g ? g.date : today()) + '" required></label>' +
      '<label>試合番号<input name="round" inputmode="numeric" placeholder="例: 1" value="' + esc(g ? g.round : '') + '"></label>' +
      '</div><div id="seatRows"></div>' +
      '<div id="calcPreview" class="preview"></div>' +
      '<label>メモ(任意)<input name="note" maxlength="100" value="' + esc(g ? g.note : '') + '"></label>' +
      '<div class="actions">' + (g ? '<a class="btn" href="#/games">キャンセル</a>' : '') +
      '<button class="btn primary" type="submit">' + (g ? '更新する' : '登録する') + '</button></div>' +
      '<p class="small muted">点数は終局時の持ち点(供託はトップに加算)を100点単位で入力。合計 ' + C.fmtScore(s.startScore * 4) + ' 点になる必要があります。</p>' +
      '</form>';
    state.ui.editGame = g ? JSON.parse(JSON.stringify(g)) : null;
    return html;
  }

  function seatRowsHtml(stage, seats) {
    var d = state.data;
    var st = C.computeStandings(d.games.filter(function (x) { return !state.ui.editGame || x.id !== state.ui.editGame.id; }), d.teams, d.settings);
    var allowed = stage === 'semi' ? st.semiTeamIds : stage === 'final' ? st.finalTeamIds : d.teams.map(function (t) { return t.id; });
    var opts = function (sel) {
      return '<option value="">選手を選択</option>' + d.teams.filter(function (t) { return allowed.indexOf(t.id) >= 0; }).map(function (t) {
        var us = d.users.filter(function (u) { return u.teamId === t.id && (u.active || u.id === sel); });
        return '<optgroup label="' + esc(t.name) + '">' + us.map(function (u) {
          return '<option value="' + u.id + '"' + (u.id === sel ? ' selected' : '') + '>' + esc(u.nickname) + '</option>';
        }).join('') + '</optgroup>';
      }).join('');
    };
    return [0, 1, 2, 3].map(function (i) {
      var s = seats[i] || {};
      return '<div class="seat-row"><div class="seat">' + C.SEAT_LABEL[i] + '</div>' +
        '<select name="u' + i + '" class="grow">' + opts(s.userId) + '</select>' +
        '<button type="button" class="pm" data-act="toggle-sign" data-i="' + i + '" aria-label="符号を切り替え">±</button>' +
        '<input name="s' + i + '" class="score" inputmode="numeric" placeholder="点数" value="' + (s.score === undefined || s.score === '' ? '' : s.score) + '"></div>';
    }).join('');
  }

  function readGameForm() {
    var f = document.getElementById('gameForm');
    var seats = [0, 1, 2, 3].map(function (i) {
      var raw = String(f['s' + i].value).replace(/[,，\s]/g, '').replace(/[－ー−]/g, '-');
      raw = raw.replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
      return { userId: f['u' + i].value, score: raw === '' || raw === '-' ? '' : Number(raw) };
    });
    return { stage: f.stage.value, date: f.date.value, round: f.round.value.trim(), note: f.note.value.trim(), seats: seats };
  }

  function updatePreview() {
    var f = document.getElementById('gameForm');
    if (!f) return;
    var s = state.data.settings;
    var v = readGameForm();
    var filled = v.seats.filter(function (x) { return x.score !== '' && !isNaN(x.score); });
    var total = filled.reduce(function (a, x) { return a + x.score; }, 0);
    var need = s.startScore * 4;
    var warn = [];
    var ids = v.seats.map(function (x) { return x.userId; }).filter(Boolean);
    if (new Set(ids).size !== ids.length) warn.push('同じ選手が重複しています');
    var teams = ids.map(function (id) { var u = userById(id); return u && u.teamId; });
    if (s.requireDistinctTeams && new Set(teams).size !== teams.length) warn.push('同じチームの選手が同卓しています');
    if (filled.some(function (x) { return x.score % 100 !== 0; })) warn.push('100点単位で入力してください');
    var html = '<div class="sum ' + (filled.length === 4 && total === need ? 'ok' : '') + '">合計 ' + C.fmtScore(total) + ' / ' + C.fmtScore(need) +
      (filled.length === 4 && total !== need ? ' (差 ' + (total - need > 0 ? '+' : '') + C.fmtScore(total - need) + ')' : '') + '</div>';
    if (filled.length === 4 && total === need) {
      var res = C.calcGame(v.seats.map(function (x) { return x.score; }), s);
      html += '<table class="gt">' + res.map(function (r, i) { return { r: r, i: i }; }).sort(function (a, b) { return a.r.rank - b.r.rank || a.i - b.i; }).map(function (x) {
        var uid = v.seats[x.i].userId;
        return '<tr><td class="rk r' + x.r.rank + '">' + x.r.rank + '</td><td>' + C.SEAT_LABEL[x.i] + ' ' + (uid ? esc(nick(uid)) : '未選択') +
          '</td><td class="num">' + C.fmtScore(v.seats[x.i].score) + '</td><td class="num pt ' + ptClass(x.r.point) + '">' + C.fmtPt(x.r.point) + '</td></tr>';
      }).join('') + '</table>';
    }
    if (warn.length) html += '<div class="warn">⚠ ' + warn.map(esc).join('<br>⚠ ') + '</div>';
    document.getElementById('calcPreview').innerHTML = html;
  }

  function adminUsers() {
    var q = (state.ui.uQuery || '').toLowerCase();
    var team = state.ui.uTeam || '';
    var users = state.data.users.filter(function (u) {
      return (!q || u.nickname.toLowerCase().indexOf(q) >= 0) && (!team || (team === '_none' ? !u.teamId : u.teamId === team));
    }).sort(function (a, b) {
      var ta = teamById(a.teamId), tb = teamById(b.teamId);
      return ((ta ? ta.order : 99) - (tb ? tb.order : 99)) || a.nickname.localeCompare(b.nickname, 'ja');
    });
    var html = '<div class="filters">' +
      '<input id="uQuery" placeholder="ニックネームで検索" value="' + esc(state.ui.uQuery || '') + '">' +
      '<select data-act="setui-select" data-key="uTeam"><option value="">全チーム</option>' +
      state.data.teams.map(function (t) { return '<option value="' + t.id + '"' + (team === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') +
      '<option value="_none"' + (team === '_none' ? ' selected' : '') + '>未所属</option></select></div>' +
      '<div class="actions left"><button class="btn primary" data-act="edit-user" data-id="">＋ 新規登録</button>' +
      '<button class="btn" data-act="bulk-users">一括登録</button></div>' +
      '<div class="meta">' + users.length + '人 / 全' + state.data.users.length + '人</div><div class="card list">';
    users.forEach(function (u) {
      html += '<div class="row clickable" data-act="edit-user" data-id="' + u.id + '">' +
        '<div class="colorbar" style="background:' + esc(teamColor(u.teamId)) + '"></div>' +
        '<div class="grow"><div class="name">' + esc(u.nickname) +
        (u.role === 'admin' ? ' <span class="tag admin">管理者</span>' : '') + (!u.active ? ' <span class="tag off">無効</span>' : '') + '</div>' +
        '<div class="small muted">' + esc(u.teamId ? teamName(u.teamId) : '未所属') + '</div></div><div class="chev">›</div></div>';
    });
    return html + '</div>';
  }

  function userForm(u) {
    var isNew = !u;
    u = u || { nickname: '', teamId: '', role: 'user', active: true };
    var pw = isNew ? genPassword() : '';
    openModal('<form id="userForm" class="form">' +
      '<div class="card-title">' + (isNew ? 'ユーザー登録' : 'ユーザー編集') + '</div>' +
      '<label>ニックネーム<input name="nickname" maxlength="20" required value="' + esc(u.nickname) + '"></label>' +
      '<label>チーム<select name="teamId"><option value="">未所属</option>' + state.data.teams.map(function (t) {
        return '<option value="' + t.id + '"' + (u.teamId === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>';
      }).join('') + '</select></label>' +
      '<label>権限<select name="role"><option value="user">一般ユーザー</option><option value="admin"' + (u.role === 'admin' ? ' selected' : '') + '>管理者</option></select></label>' +
      '<label class="check"><input type="checkbox" name="active"' + (u.active ? ' checked' : '') + '> 有効(チェックを外すとログイン不可)</label>' +
      '<label>' + (isNew ? '初期パスワード' : '新しいパスワード(変更する場合のみ)') +
      '<div class="inline"><input name="password" value="' + esc(pw) + '" autocomplete="off"><button type="button" class="btn" data-act="gen-pw">自動生成</button></div></label>' +
      '<div class="actions">' + (!isNew ? '<button type="button" class="btn danger" data-act="delete-user" data-id="' + u.id + '">削除</button>' : '') +
      '<button type="button" class="btn" data-act="close-modal">閉じる</button><button class="btn primary" type="submit">保存</button></div>' +
      '</form>');
    document.getElementById('userForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target;
      var payload = { id: u.id, nickname: f.nickname.value, teamId: f.teamId.value, role: f.role.value, active: f.active.checked, password: f.password.value.trim() };
      call('saveUser', { user: payload }).then(function () {
        closeModal();
        if (payload.password) {
          openModal('<div class="form"><div class="card-title">保存しました</div><p>本人に次の情報を伝えてください。</p>' +
            '<div class="cred">ニックネーム: <b>' + esc(payload.nickname) + '</b><br>パスワード: <b>' + esc(payload.password) + '</b></div>' +
            '<div class="actions"><button class="btn primary" data-act="close-modal">OK</button></div></div>');
        } else toast('保存しました');
        return refresh(false);
      }).catch(function () {});
    });
  }

  function bulkForm() {
    openModal('<form id="bulkForm" class="form"><div class="card-title">ユーザー一括登録</div>' +
      '<p class="small">1行に1人、「ニックネーム,チーム名」または「ニックネーム,チーム名,パスワード」の形で入力します。パスワードを省略すると自動生成します。Excelやスプレッドシートから2〜3列をコピーして貼り付けてもOKです。</p>' +
      '<textarea name="csv" rows="10" placeholder="たろう,' + esc(state.data.teams[0] ? state.data.teams[0].name : 'チーム1') + '&#10;はなこ,' + esc(state.data.teams[1] ? state.data.teams[1].name : 'チーム2') + ',hanako123"></textarea>' +
      '<div class="actions"><button type="button" class="btn" data-act="close-modal">閉じる</button><button class="btn primary" type="submit">登録</button></div></form>');
    document.getElementById('bulkForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var rows = e.target.csv.value.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean).map(function (l) {
        var c = l.split(/\t|,/).map(function (x) { return x.trim(); });
        return { nickname: c[0], teamName: c[1], password: c[2] || genPassword() };
      });
      if (!rows.length) return toast('入力がありません', true);
      call('bulkCreateUsers', { rows: rows }).then(function (r) {
        var csv = 'ニックネーム,チーム,パスワード\n' + rows.map(function (x) { return [x.nickname, x.teamName, x.password].join(','); }).join('\n');
        state.ui.lastBulkCsv = csv;
        openModal('<div class="form"><div class="card-title">' + r.created + '人を登録しました</div>' +
          '<p class="small">ログイン情報です。この画面を閉じるとパスワードは再表示できません。保存してから閉じてください。</p>' +
          '<textarea rows="10" readonly>' + esc(csv) + '</textarea>' +
          '<div class="actions"><button class="btn" data-act="copy-bulk">コピー</button><button class="btn" data-act="download-bulk">CSV保存</button>' +
          '<button class="btn primary" data-act="close-modal">閉じる</button></div></div>');
        return refresh(false);
      }).catch(function () {});
    });
  }

  function adminTeams() {
    var html = '<div class="card list">';
    state.data.teams.forEach(function (t) {
      html += '<form class="row team-edit" data-team="' + t.id + '">' +
        '<input type="color" name="color" value="' + esc(t.color) + '">' +
        '<input name="name" class="grow" maxlength="30" value="' + esc(t.name) + '">' +
        '<button class="btn" type="submit">保存</button></form>';
    });
    return html + '</div><p class="small muted">チーム数は10で固定です。所属メンバーの変更は「ユーザー」タブから行います。</p>';
  }

  function adminSettings() {
    var s = state.data.settings;
    var opt = function (v, cur, label) { return '<option value="' + v + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + label + '</option>'; };
    return '<form id="settingsForm" class="card form">' +
      '<div class="card-title">大会</div>' +
      '<label>大会名<input name="leagueName" value="' + esc(s.leagueName) + '"></label>' +
      '<label>シーズン<input name="season" value="' + esc(s.season) + '"></label>' +
      '<label>現在のステージ<select name="stage">' + opt('regular', s.stage, 'レギュラーシーズン') + opt('semi', s.stage, 'セミファイナル') +
      opt('final', s.stage, 'ファイナル') + opt('done', s.stage, '全日程終了') + '</select></label>' +
      '<div class="row3"><label>セミ進出<input name="semiTeams" inputmode="numeric" value="' + s.semiTeams + '"></label>' +
      '<label>ファイナル進出<input name="finalTeams" inputmode="numeric" value="' + s.finalTeams + '"></label>' +
      '<label>持ち越し率<input name="carryRate" inputmode="decimal" value="' + s.carryRate + '"></label></div>' +
      '<div class="card-title">ルール(Mリーグ準拠)</div>' +
      '<div class="row3"><label>持ち点<input name="startScore" inputmode="numeric" value="' + s.startScore + '"></label>' +
      '<label>返し<input name="returnScore" inputmode="numeric" value="' + s.returnScore + '"></label>' +
      '<label>順位点(オカ込)<input name="uma" value="' + esc(s.uma) + '"></label></div>' +
      '<label>同点のとき<select name="tieRule">' + opt('seat', s.tieRule, '起家に近い方が上位') + opt('split', s.tieRule, '順位点を等分') + '</select></label>' +
      '<label class="check"><input type="checkbox" name="requireDistinctTeams"' + (s.requireDistinctTeams ? ' checked' : '') + '> 同卓の4人は別チームに限る</label>' +
      '<p class="small muted">順位点・返し・同点ルールを変えると、登録済みの全試合のポイントを再計算します。</p>' +
      '<div class="actions"><button class="btn primary" type="submit">保存</button></div></form>';
  }

  // ---------- モーダル ----------
  function openModal(html) {
    $modal.innerHTML = '<div class="sheet">' + html + '</div>';
    $modal.hidden = false;
  }
  function ask(msg, onYes) {
    state.ui.askFn = onYes;
    openModal('<div class="form"><div class="card-title">確認</div><p>' + esc(msg) + '</p>' +
      '<div class="actions"><button class="btn" data-act="close-modal">キャンセル</button><button class="btn danger" data-act="ask-yes">削除する</button></div></div>');
  }
  function closeModal() { $modal.hidden = true; $modal.innerHTML = ''; }

  function accountMenu() {
    var me = state.data.me;
    openModal('<div class="form"><div class="card-title">' + esc(me.nickname) + '</div>' +
      '<p class="small muted">' + esc(me.teamId ? teamName(me.teamId) : 'チーム未所属') + (me.role === 'admin' ? ' ・ 管理者' : '') + '</p>' +
      '<form id="pwForm"><label>現在のパスワード<input type="password" name="old" autocomplete="current-password" required></label>' +
      '<label>新しいパスワード(6文字以上)<input type="password" name="nw" autocomplete="new-password" required minlength="6"></label>' +
      '<button class="btn block" type="submit">パスワードを変更</button></form>' +
      '<div class="actions"><button class="btn danger" data-act="logout">ログアウト</button><button class="btn" data-act="close-modal">閉じる</button></div></div>');
    document.getElementById('pwForm').addEventListener('submit', function (e) {
      e.preventDefault();
      call('changePassword', { oldPassword: e.target.old.value, newPassword: e.target.nw.value }).then(function () {
        closeModal(); toast('パスワードを変更しました');
      }).catch(function () {});
    });
  }

  // ---------- イベント ----------
  function afterRender(r) {
    if (r.name === 'admin' && (r.a || 'input') === 'input') {
      var f = document.getElementById('gameForm');
      var g = state.ui.editGame;
      var draw = function (keep) {
        var seats = keep ? readGameForm().seats : (g ? g.seats : []);
        document.getElementById('seatRows').innerHTML = seatRowsHtml(f.stage.value, seats);
        updatePreview();
      };
      draw(false);
      f.stage.addEventListener('change', function () { draw(true); });
      f.addEventListener('input', updatePreview);
      f.addEventListener('change', updatePreview);
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var v = readGameForm();
        v.id = g ? g.id : '';
        call('saveGame', { game: v }).then(function () {
          toast(g ? '更新しました' : '登録しました');
          if (g) location.hash = '#/games';
          else {
            state.ui.editGame = null;
            [0, 1, 2, 3].forEach(function (i) { f['s' + i].value = ''; f['u' + i].value = ''; });
            f.note.value = '';
            if (f.round.value && /^\d+$/.test(f.round.value)) f.round.value = Number(f.round.value) + 1;
            updatePreview();
          }
          return refresh(false);
        }).catch(function () {});
      });
    }
    var uq = document.getElementById('uQuery');
    if (uq) {
      uq.addEventListener('input', function () {
        state.ui.uQuery = uq.value;
        var pos = uq.selectionStart;
        render();
        var n = document.getElementById('uQuery'); n.focus(); n.setSelectionRange(pos, pos);
      });
    }
    document.querySelectorAll('.team-edit').forEach(function (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        call('saveTeam', { team: { id: form.dataset.team, name: form.name.value, color: form.color.value } })
          .then(function () { toast('保存しました'); return refresh(false); }).catch(function () {});
      });
    });
    var sf = document.getElementById('settingsForm');
    if (sf) {
      sf.addEventListener('submit', function (e) {
        e.preventDefault();
        var x = {};
        ['leagueName', 'season', 'stage', 'semiTeams', 'finalTeams', 'carryRate', 'startScore', 'returnScore', 'uma', 'tieRule'].forEach(function (k) { x[k] = sf[k].value; });
        x.requireDistinctTeams = sf.requireDistinctTeams.checked;
        call('saveSettings', { settings: x }).then(function () { toast('保存しました'); return refresh(false); }).catch(function () {});
      });
    }
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el) {
      if (e.target === $modal) closeModal();
      return;
    }
    var act = el.dataset.act;
    if (el.tagName === 'SELECT') return;
    switch (act) {
      case 'refresh': refresh(true).then(function () { toast('最新の状態にしました'); }).catch(function () {}); break;
      case 'account': accountMenu(); break;
      case 'logout': call('logout', {}).catch(function () {}).then(logoutLocal); break;
      case 'close-modal': closeModal(); break;
      case 'setui': state.ui[el.dataset.key] = el.dataset.val; render(); break;
      case 'toggle-game': state.ui.openGame = state.ui.openGame === el.dataset.id ? null : el.dataset.id; render(); break;
      case 'more-games': state.ui.gLimit = (state.ui.gLimit || 30) + 30; render(); break;
      case 'del-game':
        ask('この試合結果を削除します。元に戻せません。よろしいですか？', function () {
          call('deleteGame', { id: el.dataset.id }).then(function () { toast('削除しました'); return refresh(false); }).catch(function () {});
        });
        break;
      case 'toggle-sign': {
        var inp = document.querySelector('[name="s' + el.dataset.i + '"]');
        inp.value = inp.value.indexOf('-') === 0 ? inp.value.slice(1) : '-' + inp.value;
        updatePreview(); break;
      }
      case 'edit-user': userForm(el.dataset.id ? userById(el.dataset.id) : null); break;
      case 'bulk-users': bulkForm(); break;
      case 'gen-pw': document.querySelector('#userForm [name=password]').value = genPassword(); break;
      case 'delete-user':
        ask('このユーザーを削除します。元に戻せません。よろしいですか？', function () {
          call('deleteUser', { id: el.dataset.id }).then(function () { closeModal(); toast('削除しました'); return refresh(false); }).catch(function () {});
        });
        break;
      case 'ask-yes': { var fn = state.ui.askFn; state.ui.askFn = null; closeModal(); if (fn) fn(); break; }
      case 'copy-bulk':
        if (navigator.clipboard) navigator.clipboard.writeText(state.ui.lastBulkCsv).then(function () { toast('コピーしました'); }, function () { toast('コピーできませんでした', true); });
        break;
      case 'download-bulk': {
        var blob = new Blob(['﻿' + state.ui.lastBulkCsv], { type: 'text/csv' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = 'users.csv'; a.click();
        break;
      }
    }
  });

  document.addEventListener('change', function (e) {
    var el = e.target;
    if (el.dataset && el.dataset.act === 'setui-select') { state.ui[el.dataset.key] = el.value; render(); }
  });

  // ---------- PWA ----------
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }

  start();
})();
