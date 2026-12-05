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
    var tok = state.token;
    return call('bootstrap', {}, { silent: !showBusy }).then(function (d) {
      // 通信中にログアウトした場合は、届いたデータで画面を描き直さない
      if (!tok || state.token !== tok) return;
      state.data = d;
      if (isCurrentSeason()) store.set(KEY + 'cache', d); // 現在のシーズンだけ次回起動用に保存
      render();
    });
  }

  function isCurrentSeason() { return !state.data || !state.data.currentSeasonId || state.data.seasonId === state.data.currentSeasonId; }
  function seasonName() { return state.data.settings.season; }

  /** 表示するシーズンを切り替える(null なら現在のシーズン) */
  function switchSeason(id) {
    if (id && id === state.data.currentSeasonId) id = null;
    api.season = id;
    ['editGame', 'ocr', 'formDef', 'formSnapshot', 'openGame', 'memEdits'].forEach(function (k) { state.ui[k] = null; });
    closeModal();
    return refresh(true).then(function () {
      toast('「' + seasonName() + '」シーズンを表示しています');
    }).catch(function () {});
  }

  function logoutLocal() {
    api.season = null;
    state.token = null; state.data = null; state.ui = {};
    store.del(KEY + 'token'); store.del(KEY + 'cache');
    closeModal();
    busy(false);
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* 無視 */ }
    renderLogin();
  }

  /** すぐにログイン画面へ戻し、サーバー側のセッション削除は裏で行う */
  function logout() {
    var tok = state.token;
    logoutLocal();
    if (tok) api.call('logout', {}, tok).catch(function () {});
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
      var typed = f.password.value;
      call('login', { nickname: f.nickname.value, password: typed }).then(function (r) {
        state.token = r.token;
        store.set(KEY + 'token', r.token);
        state.ui.loginPassword = r.user && r.user.mustChange ? typed : null;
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

  // ---------- 初回ログイン時のパスワード変更 ----------
  function renderForceChange() {
    var d = state.data;
    var known = state.ui.loginPassword;
    document.title = 'パスワードの変更';
    $root.innerHTML =
      '<div class="login">' +
      '<div class="login-logo">🔑</div>' +
      '<h1>パスワードの変更</h1>' +
      '<p class="small center">' + esc(d.me.nickname) + ' さん、ようこそ。<br>初めてのログイン(または管理者がパスワードを再設定した)ため、ご自身のパスワードを決めてください。</p>' +
      '<form id="forceForm" class="card">' +
      (known ? '' : '<label>今のパスワード(配られたもの)<input type="password" name="old" autocomplete="current-password" required></label>') +
      '<label>新しいパスワード(6文字以上)<input type="password" name="nw" autocomplete="new-password" required minlength="6"></label>' +
      '<label>新しいパスワード(確認)<input type="password" name="nw2" autocomplete="new-password" required minlength="6"></label>' +
      '<button class="btn primary block" type="submit">変更してはじめる</button>' +
      '</form>' +
      '<p class="center"><button class="linkish" data-act="logout">ログアウト</button></p>' +
      '</div>';
    document.getElementById('forceForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target;
      if (f.nw.value !== f.nw2.value) return toast('新しいパスワードが一致しません', true);
      call('changePassword', { oldPassword: known || f.old.value, newPassword: f.nw.value }).then(function () {
        state.ui.loginPassword = null;
        toast('パスワードを変更しました');
        return refresh(true);
      }).catch(function () {});
    });
  }

  function render() {
    if (state.data && state.data.mustChange) return renderForceChange();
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
      '<div class="sub">' + ((state.data.seasons || []).length > 1
        ? '<button class="season-chip" data-act="pick-season" aria-label="シーズンを切り替え">' + esc(s.season) + ' ▾</button>'
        : esc(s.season) + 'シーズン') + ' ・ <span class="stage-badge">' + esc(C.STAGE_LABEL[s.stage]) + '</span>' +
      (api.demo ? ' ・ <span class="demo-badge">デモ</span>' : '') + '</div></div>' +
      '<button class="icon-btn" data-act="refresh" aria-label="更新">⟳</button>' +
      '<button class="icon-btn" data-act="account" aria-label="アカウント">' + esc(state.data.me.nickname.slice(0, 1)) + '</button>' +
      '<button class="logout-btn" data-act="logout-ask">ログアウト</button>' +
      '</header>' +
      '<main class="content">' + (isCurrentSeason() ? '' :
        '<div class="past-banner"><div>過去のシーズン「' + esc(s.season) + '」を表示しています' +
        (isAdmin() ? '<div class="small">管理画面での変更は、このシーズンに記録されます</div>' : '') +
        '</div><button class="btn" data-act="season-current">今シーズンに戻る</button></div>') + body + '</main>' +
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
        return { stage: g.stage, date: g.date, round: g.round, table: g.table, id: g.id, seats: g.seats.filter(function (s) { return s.teamId === id; }) };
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
    if (isMe && u.teamId) html += mySchedule(u.teamId);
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
  // ---------- 試合予定 ----------
  var WEEK = ['日', '月', '火', '水', '木', '金', '土'];
  function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function monthOf(offset) {
    var n = new Date();
    var d = new Date(n.getFullYear(), n.getMonth() + offset, 1);
    return { key: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), label: (d.getMonth() + 1) + '月' };
  }
  function fmtDay(ds) {
    var p = ds.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    return p[1] + '/' + p[2] + '(' + WEEK[d.getDay()] + ')';
  }
  function sortSchedule(list) {
    return list.slice().sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.time || '') < (b.time || '') ? -1 : (a.time || '') > (b.time || '') ? 1
        : (a.table || '') < (b.table || '') ? -1 : (a.table || '') > (b.table || '') ? 1 : (Number(a.round) || 0) - (Number(b.round) || 0);
    });
  }
  function scheduleItem(it, myTeam, admin) {
    var past = it.date < ymd(new Date());
    var label = C.gameLabel({ table: it.table, round: it.round });
    return '<div class="sch-item' + (past ? ' past' : '') + (admin ? ' clickable' : '') + '"' + (admin ? ' data-act="edit-schedule" data-id="' + it.id + '"' : '') + '>' +
      '<div class="sch-date"><div class="d">' + esc(fmtDay(it.date)) + '</div><div class="t">' + esc(it.time || '') + '</div></div>' +
      '<div class="grow"><div class="sch-head">' + esc(label || '試合') +
      (it.stage && it.stage !== 'regular' ? ' <span class="tag">' + esc(C.STAGE_LABEL[it.stage]) + '</span>' : '') +
      (past ? ' <span class="tag">終了</span>' : '') + (it.note ? ' <span class="small muted">' + esc(it.note) + '</span>' : '') + '</div>' +
      '<div class="sch-teams">' + it.teamIds.map(function (id) {
        return '<span class="sch-team' + (id === myTeam ? ' mine' : '') + '"><span class="dot" style="background:' + esc(teamColor(id)) + '"></span>' + esc(teamName(id)) + '</span>';
      }).join('') + '</div></div>' + (admin ? '<div class="chev">›</div>' : '') + '</div>';
  }
  function mySchedule(teamId) {
    var tab = state.ui.schMonth || 0;
    var months = [monthOf(0), monthOf(1)];
    var m = months[tab];
    var list = sortSchedule((state.data.schedule || []).filter(function (it) {
      return it.teamIds.indexOf(teamId) >= 0 && it.date.slice(0, 7) === m.key;
    }));
    var html = '<div class="section-title">' + esc(teamName(teamId)) + 'の試合予定</div>' +
      '<div class="seg">' + months.map(function (x, i) {
        return '<button data-act="setui" data-key="schMonth" data-val="' + i + '" class="' + (tab === i ? 'on' : '') + '">' + (i === 0 ? '今月' : '来月') + '(' + x.label + ')</button>';
      }).join('') + '</div><div class="card list">';
    html += list.length ? list.map(function (it) { return scheduleItem(it, teamId, false); }).join('')
      : '<div class="empty">' + m.label + 'の予定はありません</div>';
    return html + '</div>';
  }

  function stat(label, val) { return '<div class="stat"><div class="label">' + label + '</div><div class="val">' + val + '</div></div>'; }

  function gameRow(g, mySeat) {
    var open = state.ui.openGame === g.id;
    var head = '<div class="row clickable" data-act="toggle-game" data-id="' + g.id + '">' +
      '<div class="rank-badge r' + mySeat.rank + '">' + mySeat.rank + '</div>' +
      '<div class="grow"><div class="name">' + esc(g.date) + (C.gameLabel(g) ? ' ' + esc(C.gameLabel(g)) : '') + '</div>' +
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
        (C.gameLabel(g) ? ' ・ ' + esc(C.gameLabel(g)) : '') + (g.note ? ' ・ ' + esc(g.note) : '') +
        (isAdmin() ? '<span class="gc-actions"><a href="#/admin/input/' + g.id + '">編集</a><button data-act="del-game" data-id="' + g.id + '">削除</button></span>' : '') +
        '</div>' + gameTable(g, state.data.me.id) + '</div>';
    });
    if (games.length > limit) html += '<button class="btn block" data-act="more-games">さらに表示(残り' + (games.length - limit) + '試合)</button>';
    return html;
  }

  // ---------- 管理 ----------
  function viewAdmin(tab, arg) {
    var tabs = [['input', '結果入力'], ['schedule', '予定'], ['users', 'ユーザー'], ['members', '所属'], ['teams', 'チーム'], ['seasons', 'シーズン'], ['settings', '設定'], ['defaults', '既定値']];
    var html = '<div class="seg admin-tabs">' + tabs.map(function (t) {
      return '<a href="#/admin/' + t[0] + '" class="' + (tab === t[0] ? 'on' : '') + '">' + t[1] + '</a>';
    }).join('') + '</div>';
    if (tab === 'users') return html + adminUsers();
    if (tab === 'schedule') return html + adminSchedule();
    if (tab === 'teams') return html + adminTeams();
    if (tab === 'members') return html + adminMembers();
    if (tab === 'settings') return html + adminSettings();
    if (tab === 'defaults') return html + adminDefaults();
    if (tab === 'seasons') return html + adminSeasons();
    return html + adminInput(arg);
  }

  function adminInput(editId) {
    var d = state.data, s = d.settings;
    var g = editId ? d.games.filter(function (x) { return x.id === editId; })[0] : null;
    var def = state.ui.formDef || {};
    var stage = g ? g.stage : (def.stage || curStage());
    var html = '<form id="gameForm" class="card form">' +
      '<div class="card-title">' + (g ? '試合結果の編集' : '試合結果の入力') + '</div>' +

      '<div class="row2">' +
      '<label>ステージ<select name="stage">' + C.STAGES.map(function (x) {
        return '<option value="' + x + '"' + (x === stage ? ' selected' : '') + '>' + C.STAGE_LABEL[x] + '</option>';
      }).join('') + '</select></label>' +
      '<label>日付<input type="date" name="date" value="' + esc(g ? g.date : (def.date || today())) + '" required></label>' +
      '</div>' +
      pickRow('卓', 'table', ['A', 'B'], function (t) { return t + '卓'; }, g ? g.table : (def.table || 'A')) +
      pickRow('試合', 'round', roundOptions(g), function (n) { return '第' + n + '試合'; }, String(g ? g.round : (def.round || '1'))) +
      (g ? '' : '<label class="photo-btn"><input type="file" id="ocrFile" accept="image/*">📷 写真から選択中の卓・試合を読み取る</label>' +
      '<div id="ocrResult"></div>') +
      '<div id="seatRows"></div>' +
      '<div id="calcPreview" class="preview"></div>' +
      '<label>メモ(任意)<input name="note" maxlength="100" value="' + esc(g ? g.note : '') + '"></label>' +
      '<div class="actions">' + (g ? '<a class="btn" href="#/games">キャンセル</a>' : '') +
      '<button class="btn primary" type="submit">' + (g ? '更新する' : '登録する') + '</button></div>' +
      '<p class="small muted">点数は終局時の持ち点(供託はトップに加算)を「45200」のように入力。合計 ' + C.fmtScore(s.startScore * 4) + ' 点になる必要があります。</p>' +
      '</form>';
    state.ui.editGame = g ? JSON.parse(JSON.stringify(g)) : null;
    return html;
  }

  var ROUNDS = ['1', '2', '3'];
  function roundOptions(g) {
    var list = ROUNDS.slice();
    if (g && g.round !== '' && list.indexOf(String(g.round)) < 0) list.push(String(g.round));
    return list;
  }
  function pickRow(label, name, values, text, cur) {
    return '<div class="table-pick"><span>' + label + '</span>' + values.map(function (v) {
      return '<label class="tp"><input type="radio" name="' + name + '" value="' + esc(v) + '"' + (String(cur) === String(v) ? ' checked' : '') + '><span>' + esc(text(v)) + '</span></label>';
    }).join('') + '</div>';
  }

  function seatRowsHtml(stage, seats) {
    var d = state.data;
    var st = C.computeStandings(d.games.filter(function (x) { return !state.ui.editGame || x.id !== state.ui.editGame.id; }), d.teams, d.settings);
    var allowed = stage === 'semi' ? st.semiTeamIds : stage === 'final' ? st.finalTeamIds : d.teams.map(function (t) { return t.id; });
    var opts = function (sel) {
      return '<option value="">選手を選択</option>' + d.teams.filter(function (t) { return allowed.indexOf(t.id) >= 0; }).map(function (t) {
        var us = d.users.filter(function (u) { return u.teamId === t.id; }); // ログイン不可の人も選べる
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
    var tb = f.querySelector('[name=table]:checked');
    var rd = f.querySelector('[name=round]:checked');
    return { stage: f.stage.value, date: f.date.value, round: rd ? rd.value : '', table: tb ? tb.value : '', note: f.note.value.trim(), seats: seats };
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

  // ---------- 成績表の写真読み取り ----------
  var SEAT_INDEX = { '東': 0, '南': 1, '西': 2, '北': 3 };

  function resizeImage(file, maxSide) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        var cv = document.createElement('canvas');
        cv.width = Math.round(img.width * scale); cv.height = Math.round(img.height * scale);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        resolve({ base64: cv.toDataURL('image/jpeg', 0.85).split(',')[1], url: url });
      };
      img.onerror = function () { reject(new Error('画像を開けませんでした。JPEG か PNG の写真を選んでください')); };
      img.src = url;
    });
  }

  function selectedTR() {
    var f = document.getElementById('gameForm');
    var tb = f && f.querySelector('[name=table]:checked'), rd = f && f.querySelector('[name=round]:checked');
    return { table: tb ? tb.value : '', round: rd ? rd.value : '' };
  }

  // 写真を選んだら、読み取る範囲(1試合分の表)を選ぶ画面を開く
  function readPhoto(file) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      state.ui.photo = { id: Date.now(), url: url, img: img, crops: {} };
      openCropper();
    };
    img.onerror = function () {
      document.getElementById('ocrResult').innerHTML = '<div class="warn">⚠ 画像を開けませんでした。JPEG か PNG の写真を選んでください</div>';
    };
    img.src = url;
  }

  /** 選んでいる試合の表がありそうな位置(写真の高さに対する割合) */
  function defaultCrop(round) {
    var r = Math.min(Math.max(Number(round) || 1, 1), 3);
    var top = 0.30 + (r - 1) * 0.165;
    return { top: top, bottom: Math.min(top + 0.19, 1) };
  }

  function openCropper() {
    var ph = state.ui.photo;
    if (!ph) return;
    var sel = selectedTR();
    var c = ph.crops[sel.round] || defaultCrop(sel.round);
    state.ui.crop = { top: c.top, bottom: c.bottom };
    openModal('<div class="form cropper"><div class="card-title">読み取る範囲を選ぶ(' + esc(sel.table) + '卓 ・ 第' + esc(sel.round) + '試合)</div>' +
      '<p class="small muted">枠を<b>第' + esc(sel.round) + '試合の表</b>(チーム名〜得点の4行)に合わせてください。枠の上下の線で高さ、枠の中をドラッグで位置を変えられます。</p>' +
      '<div class="crop-wrap" id="cropWrap"><img id="cropImg" src="' + ph.url + '" alt="成績表の写真" draggable="false">' +
      '<div class="crop-box" id="cropBox"><div class="crop-h top" data-h="top"></div><span class="crop-label">第' + esc(sel.round) + '試合</span><div class="crop-h bottom" data-h="bottom"></div></div></div>' +
      '<div class="actions"><button type="button" class="btn" data-act="ocr-read-all">全体を読み取る</button>' +
      '<button type="button" class="btn" data-act="close-modal">やめる</button>' +
      '<button type="button" class="btn primary" data-act="ocr-read-crop">この範囲を読み取る</button></div>' +
      '<p class="small muted">「全体を読み取る」は3試合まとめて読みます(時間がかかり、途中で切れることがあります)。</p></div>');
    var wrap = document.getElementById('cropWrap'), box = document.getElementById('cropBox');
    var draw = function () {
      var cr = state.ui.crop;
      box.style.top = (cr.top * 100) + '%';
      box.style.height = ((cr.bottom - cr.top) * 100) + '%';
    };
    draw();
    var drag = null;
    var yOf = function (e) { var rc = wrap.getBoundingClientRect(); return Math.min(Math.max((e.clientY - rc.top) / rc.height, 0), 1); };
    wrap.addEventListener('pointerdown', function (e) {
      var h = e.target.getAttribute && e.target.getAttribute('data-h');
      var y = yOf(e), cr = state.ui.crop;
      if (h) drag = { mode: h };
      else if (y >= cr.top && y <= cr.bottom) drag = { mode: 'move', offset: y - cr.top, size: cr.bottom - cr.top };
      else { // 枠の外を押したら、そこを中心に枠を移動
        var size = cr.bottom - cr.top;
        cr.top = Math.min(Math.max(y - size / 2, 0), 1 - size); cr.bottom = cr.top + size; draw();
        drag = { mode: 'move', offset: size / 2, size: size };
      }
      wrap.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    wrap.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var y = yOf(e), cr = state.ui.crop, min = 0.05;
      if (drag.mode === 'top') cr.top = Math.min(y, cr.bottom - min);
      else if (drag.mode === 'bottom') cr.bottom = Math.max(y, cr.top + min);
      else { cr.top = Math.min(Math.max(y - drag.offset, 0), 1 - drag.size); cr.bottom = cr.top + drag.size; }
      draw();
    });
    var end = function () { drag = null; };
    wrap.addEventListener('pointerup', end);
    wrap.addEventListener('pointercancel', end);
  }

  /** 写真の一部(または全体)を JPEG にする。幅は最大 maxW */
  function cropToJpeg(img, top, bottom, maxW) {
    var sy = Math.round(top * img.naturalHeight), sh = Math.max(1, Math.round((bottom - top) * img.naturalHeight));
    var scale = Math.min(1, maxW / img.naturalWidth, maxW * 1.4 / sh);
    var cv = document.createElement('canvas');
    cv.width = Math.round(img.naturalWidth * scale); cv.height = Math.round(sh * scale);
    cv.getContext('2d').drawImage(img, 0, sy, img.naturalWidth, sh, 0, 0, cv.width, cv.height);
    var dataUrl = cv.toDataURL('image/jpeg', 0.88);
    return { base64: dataUrl.split(',')[1], dataUrl: dataUrl };
  }

  function readPhotoPart(all) {
    var ph = state.ui.photo;
    if (!ph) return;
    var sel = selectedTR();
    var cr = state.ui.crop;
    if (!all) ph.crops[sel.round] = { top: cr.top, bottom: cr.bottom }; // 同じ試合を読み直すときに使う
    var pic = all ? cropToJpeg(ph.img, 0, 1, 1600) : cropToJpeg(ph.img, cr.top, cr.bottom, 1600);
    closeModal();
    var box = document.getElementById('ocrResult');
    box.innerHTML = '<div class="ocr-wait"><div class="spinner small"></div>' +
      (all ? '用紙全体を読み取り中…(時間がかかることがあります)' : '第' + esc(sel.round) + '試合を読み取り中…') + '</div>';
    var payload = { image: pic.base64, mimeType: 'image/jpeg' };
    if (!all) { payload.mode = 'single'; payload.round = Number(sel.round); }
    api.call('readScoreImage', payload, state.token).then(function (r) {
      var games = (r.games || []).filter(function (x) { return x.columns && x.columns.length; });
      if (!games.length) throw new Error('結果を読み取れませんでした。' + (all ? '明るい場所で、用紙全体が入るように真上から撮り直してください' : '枠を表に合わせて、もう一度お試しください'));
      r.games = games;
      var o = state.ui.ocr;
      // 同じ写真の別の試合を読んだときは、読み取り結果をまとめて持っておく
      if (o && o.photoId === ph.id && !all) {
        o.data.games = o.data.games.filter(function (x) { return Number(x.round) !== Number(sel.round); }).concat(r.games);
        if (r.note) o.data.note = r.note;
        o.photoUrl = pic.dataUrl;
        o.applied = null;
      } else {
        state.ui.ocr = { data: r, photoUrl: pic.dataUrl, applied: null, photoId: ph.id, single: !all };
      }
      applyOcr();
    }).catch(function (e) {
      var msg = /Failed to fetch|NetworkError|Load failed/i.test(e.message)
        ? 'サーバーから応答がありませんでした(読み取りの時間切れか通信の切断)。' + (all ? '「全体」ではなく、範囲を選んで1試合ずつ読み取ってください' : '電波の良い場所で、もう一度お試しください')
        : e.message;
      box.innerHTML = '<div class="warn">⚠ ' + esc(msg) + '</div>' +
        (state.ui.photo ? '<button type="button" class="btn block" data-act="ocr-recrop">範囲を選び直して読み取る</button>' : '');
    });
  }

  /** 読み取り結果から、選択中の試合番号の試合を探す */
  function findOcrGame(r, round) {
    var n = Number(round);
    var g = r.games.filter(function (x) { return Number(x.round) === n; })[0];
    // 試合番号が読めなかった場合は、上から n 番目を使う
    if (!g && r.games.every(function (x) { return !x.round; })) g = r.games[n - 1];
    return g || null;
  }

  function matchTeam(name) {
    var n = C.normName(name);
    if (!n) return null;
    var exact = state.data.teams.filter(function (t) { return C.normName(t.name) === n; })[0];
    if (exact) return exact;
    var part = state.data.teams.filter(function (t) { var m = C.normName(t.name); return m.indexOf(n) >= 0 || n.indexOf(m) >= 0; });
    if (part.length === 1) return part[0];
    var m = C.matchUser(name, state.data.teams.map(function (t) { return { id: t.id, nickname: t.name }; }));
    return m ? teamById(m.user.id) : null;
  }

  /** 選択中の卓・試合番号の試合だけを入力欄に反映する */
  function applyOcr() {
    var o = state.ui.ocr, f = document.getElementById('gameForm');
    if (!o || !f) return;
    var sel = selectedTR();
    var r = o.data, game = findOcrGame(r, sel.round);
    o.applied = { table: sel.table, round: sel.round };
    o.rows = null;
    if (!game) { renderOcr(); return; }
    var bySeat = [null, null, null, null], rest = [];
    game.columns.slice(0, 4).forEach(function (c) {
      c = Object.assign({}, c);
      var idx = SEAT_INDEX[c.seat];
      if (idx !== undefined && !bySeat[idx]) bySeat[idx] = c; else rest.push(c);
    });
    var unsure = rest.length > 1; // 1人だけなら残りの席で確定できる
    for (var k = 0; k < 4; k++) if (!bySeat[k] && rest.length) { bySeat[k] = rest.shift(); bySeat[k].seatGuessed = unsure; }
    var scores = C.sheetScores(bySeat.map(function (c) { return c ? c.score : ''; }), state.data.settings.startScore);

    var used = {};
    o.rows = bySeat.map(function (c, idx) {
      var selEl = f['u' + idx];
      f['s' + idx].value = scores[idx];
      if (!c) { selEl.value = ''; return { seat: idx, missing: true }; }
      var allowedIds = Array.prototype.map.call(selEl.options, function (op) { return op.value; }).filter(Boolean);
      var team = matchTeam(c.team);
      var pool = state.data.users.filter(function (u) { return allowedIds.indexOf(u.id) >= 0 && !used[u.id]; });
      var inTeam = team ? pool.filter(function (u) { return u.teamId === team.id; }) : [];
      var m = (inTeam.length ? C.matchUser(c.name, inTeam) : null) || C.matchUser(c.name, pool);
      var reason = '', unassigned = null;
      if (m) { selEl.value = m.user.id; used[m.user.id] = true; }
      else {
        selEl.value = '';
        var other = C.matchUser(c.name, state.data.users);
        if (other && !other.user.teamId && !used[other.user.id]) {
          // 登録済みだが、このシーズンではどのチームにも所属していない
          unassigned = other; reason = '未所属';
        } else {
          reason = other && allowedIds.indexOf(other.user.id) < 0 && other.user.teamId ? esc(other.user.nickname) + 'はこのステージに出場できません'
            : other && used[other.user.id] ? '別の席と重複しています' : '該当なし';
        }
      }
      return { seat: idx, col: c, team: team, match: m, reason: reason, unassigned: unassigned, teamMismatch: m && team && m.user.teamId !== team.id, score: scores[idx] };
    });
    renderOcr();
    updatePreview();
    autoRegisterNew();
  }

  /**
   * 既定値で「未登録の選手を自動で登録する」がオンなら、該当なしの選手を登録してその席に入れる。
   * 登録できなかった選手がいれば、登録画面を開く。
   */
  function autoRegisterNew() {
    var o = state.ui.ocr;
    if (!o || !o.rows || !state.data.settings.ocrAutoRegister) return;
    var targets = o.rows.filter(function (x) { return x.col && x.col.name && x.reason === '該当なし' && !x.autoTried; });
    // 登録済みでこのシーズンに未所属の人は、読み取ったチームに所属させる(新規登録はしない)
    var assigns = o.rows.filter(function (x) { return x.unassigned && x.team && !x.autoTried; });
    if (!targets.length && !assigns.length) return;
    targets.concat(assigns).forEach(function (x) { x.autoTried = true; });
    o.auto = o.auto || [];
    o.assigned = o.assigned || [];
    var failures = [];
    o.autoStatus = [assigns.length ? '所属を設定しています(' + assigns.map(function (x) { return x.unassigned.user.nickname; }).join('、') + ')' : '',
      targets.length ? '未登録の選手(' + targets.map(function (x) { return x.col.name; }).join('、') + ')を登録しています' : ''].filter(Boolean).join(' ・ ') + '…';
    renderOcr();
    busy(true);
    var first = !assigns.length ? Promise.resolve() : api.call('saveMembers', { changes: assigns.map(function (x) {
      return { userId: x.unassigned.user.id, teamId: x.team.id };
    }) }, state.token).then(function () {
      assigns.forEach(function (x) {
        x.match = { user: Object.assign({}, x.unassigned.user, { teamId: x.team.id }), exact: x.unassigned.exact };
        x.reason = ''; x.assignedNow = true; x.unassigned = null;
        o.assigned.push(x.match.user.nickname + ' → ' + x.team.name);
      });
    }, function (err) { assigns.forEach(function (x) { x.assignError = err.message; }); });
    targets.reduce(function (p, x) {
      return p.then(function () {
        if (!x.team) { x.autoError = 'チームが読み取れませんでした'; failures.push(x); return; }
        var pw = newUserPassword();
        return api.call('saveUser', { user: { nickname: x.col.name, teamId: x.team.id, role: 'user', password: pw } }, state.token).then(function (saved) {
          x.match = { user: saved, exact: true }; x.reason = ''; x.teamMismatch = false; x.autoRegistered = true;
          o.auto.push({ name: saved.nickname, password: pw, active: saved.active });
        }, function (err) { x.autoError = err.message; failures.push(x); });
      });
    }, first).then(function () {
      busy(false);
      o.autoStatus = '';
      // 入力中の内容を残したまま、登録・所属させた選手を席に入れる
      var snap = readGameForm();
      o.rows.forEach(function (x) { if ((x.autoRegistered || x.assignedNow) && x.match) snap.seats[x.seat].userId = x.match.user.id; });
      state.ui.formSnapshot = snap;
      return refresh(false);
    }).then(function () {
      if (failures.length) {
        ocrRegister(failures[0].seat, failures[0].autoError + (failures.length > 1 ? '(ほかに' + (failures.length - 1) + '人。読み取り結果の「＋ユーザー登録」から登録できます)' : ''));
      } else if (o.auto.length || assigns.length) {
        toast([o.auto.length ? o.auto.length + '人を自動登録しました' : '', assigns.filter(function (x) { return x.assignedNow; }).length ? assigns.filter(function (x) { return x.assignedNow; }).length + '人の所属を設定しました' : ''].filter(Boolean).join('、'));
      }
    }).catch(function () { busy(false); });
  }

  function renderOcr() {
    var box = document.getElementById('ocrResult');
    var o = state.ui.ocr;
    if (!box || !o) return;
    var r = o.data, sel = selectedTR();
    var label = sel.table + '卓 ・ 第' + sel.round + '試合';
    var isApplied = o.applied && o.applied.table === sel.table && o.applied.round === sel.round;
    var found = r.games.map(function (g) { return g.round ? '第' + g.round + '試合' : '?'; }).join('・');
    var html = '<div class="ocr-box"><div class="ocr-title">' + (o.single ? '読み取った試合：' + found : '読み取った成績表：' + (r.table ? esc(r.table) + '卓' : '卓は読み取れず') + '(' + found + ')') + '</div>';
    if (r.table && sel.table && r.table !== sel.table) {
      html += '<div class="warn">⚠ 用紙は' + esc(r.table) + '卓と読み取りました。選択中は' + esc(sel.table) + '卓です。卓の選択を確認してください</div>';
    }
    var hasRound = !!findOcrGame(r, sel.round);
    if (!isApplied && !hasRound && state.ui.photo && o.photoId === state.ui.photo.id) {
      html += '<button type="button" class="btn block primary ocr-apply" data-act="ocr-recrop">同じ写真で「' + esc(label) + '」の範囲を選んで読み取る</button>';
    } else if (!isApplied) {
      html += '<button type="button" class="btn block primary ocr-apply" data-act="apply-ocr">この写真から「' + esc(label) + '」を反映</button>';
    } else if (!o.rows) {
      html += '<div class="warn">⚠ 写真に第' + esc(sel.round) + '試合が見つかりませんでした</div>';
    } else {
      html += '<div class="small"><b>' + esc(label) + '</b> を入力欄に反映しました</div>' +
        '<table class="gt ocr"><tr class="ocr-head"><td>席</td><td>チーム / 用紙の名前</td><td>→ 選手</td><td class="num">点数</td></tr>' +
        o.rows.map(function (x) {
          if (x.missing) return '<tr><td>' + C.SEAT_LABEL[x.seat] + '</td><td colspan="3" class="minus">読み取れませんでした</td></tr>';
          var who = x.match ? esc(x.match.user.nickname) + (x.autoRegistered ? ' <span class="tag admin">自動登録</span>' : x.assignedNow ? ' <span class="tag admin">所属を設定</span>' : (x.match.exact ? '' : ' <span class="tag">推定</span>')) +
            (x.teamMismatch ? ' <span class="tag off">チーム違い</span>' : '')
            : x.unassigned ? esc(x.unassigned.user.nickname) + (x.unassigned.exact ? '' : ' <span class="tag">推定</span>') +
              '<div class="small minus">このシーズンは未所属' + (x.assignError ? '(' + esc(x.assignError) + ')' : '') + '</div>' +
              '<button type="button" class="mini-btn" data-act="ocr-assign" data-i="' + x.seat + '">' + (x.team ? '＋' + esc(x.team.name) + 'に所属させる' : '＋所属を設定') + '</button>'
            : '<span class="minus">' + x.reason + '</span>' +
              (x.reason === '該当なし' && x.col.name ? ' <button type="button" class="mini-btn" data-act="ocr-register" data-i="' + x.seat + '">＋ユーザー登録</button>' : '');
          return '<tr><td>' + C.SEAT_LABEL[x.seat] + (x.col.seatGuessed ? '<span class="minus">?</span>' : '') + '</td>' +
            '<td><div class="small muted">' + esc(x.team ? x.team.name : (x.col.team || '?')) + '</div>' + esc(x.col.name) + '</td>' +
            '<td>' + who + '</td><td class="num">' + (x.score === '' ? '?' : C.fmtScore(x.score)) + '</td></tr>';
        }).join('') + '</table>' +
        (o.rows.some(function (x) { return x.col && x.col.seatGuessed; }) ? '<div class="warn">⚠ 席の〇が読み取れなかった人がいます(?印)。仮の席に入れているので、正しい席を選び直してください</div>' : '') +
        '<div class="small muted">写真と見比べて確認し、問題なければ下の「登録する」を押してください。</div>';
    }
    if (o.autoStatus) html += '<div class="ocr-auto">' + esc(o.autoStatus) + '</div>';
    if (o.assigned && o.assigned.length) {
      html += '<div class="ocr-auto"><b>所属を設定した選手</b>(' + esc(seasonName()) + 'シーズン)<br>' + o.assigned.map(esc).join('<br>') + '</div>';
    }
    if (o.auto && o.auto.length) {
      html += '<div class="ocr-auto"><b>自動登録した選手</b>(この表示を閉じるとパスワードは再表示できません)<br>' + o.auto.map(function (a) {
        return esc(a.name) + ' ・ パスワード: <b>' + esc(a.password) + '</b>' + (a.active ? '' : ' ・ ログイン不可で登録');
      }).join('<br>') + '</div>';
    }
    html += (r.note ? '<div class="small muted">メモ: ' + esc(r.note) + '</div>' : '') +
      '<div class="ocr-foot"><button type="button" class="linkish" data-act="toggle-ocr-photo">写真を表示/非表示</button>' +
      '<button type="button" class="linkish" data-act="close-ocr">読み取り結果を閉じる</button></div>' +
      '<img id="ocrPhoto" class="ocr-photo" src="' + o.photoUrl + '" alt="読み取った成績表" hidden></div>';
    box.innerHTML = html;
  }

  /** 登録済みだがこのシーズンに未所属の人を、読み取ったチーム(読めなければ編集画面で選んだチーム)に所属させる */
  function ocrAssign(seatIdx) {
    var o = state.ui.ocr;
    var row = o && o.rows && o.rows[seatIdx];
    if (!row || !row.unassigned) return;
    var user = row.unassigned.user;
    var done = function (teamId) {
      var snap = readGameForm();
      snap.seats[seatIdx].userId = user.id;
      state.ui.formSnapshot = snap;
      row.match = { user: Object.assign({}, user, { teamId: teamId }), exact: row.unassigned.exact };
      row.reason = ''; row.assignedNow = true; row.unassigned = null;
      row.teamMismatch = row.team && teamId !== row.team.id;
      o.assigned = o.assigned || [];
      o.assigned.push(user.nickname + ' → ' + teamName(teamId));
    };
    if (!row.team) {
      userForm(user, null, function (saved) { if (saved && saved.teamId) done(saved.teamId); });
      return;
    }
    call('saveMembers', { changes: [{ userId: user.id, teamId: row.team.id }] }).then(function () {
      done(row.team.id);
      toast(user.nickname + 'を' + row.team.name + 'に所属させました');
      return refresh(false);
    }).catch(function () {});
  }

  /** 写真で読めたが未登録だった人を、その場でユーザー登録する */
  function ocrRegister(seatIdx, errorMsg) {
    var o = state.ui.ocr;
    var row = o && o.rows && o.rows[seatIdx];
    if (!row || !row.col) return;
    userForm(null, { nickname: row.col.name, teamId: row.team ? row.team.id : '' }, function (saved) {
      var snap = readGameForm();
      if (saved && saved.id) {
        snap.seats[seatIdx].userId = saved.id;
        row.match = { user: saved, exact: true };
        row.reason = '';
        row.teamMismatch = row.team && saved.teamId !== row.team.id;
      }
      state.ui.formSnapshot = snap;
    });
    if (errorMsg) {
      var t = document.querySelector('#userForm .card-title');
      if (t) t.insertAdjacentHTML('afterend', '<div class="warn">⚠ 自動登録できませんでした(' + esc(C.SEAT_LABEL[seatIdx]) + '家 ・ ' + esc(row.col.name) + '): ' + esc(errorMsg) + '</div>');
    }
  }

  function adminSchedule() {
    var today = ymd(new Date());
    var all = sortSchedule(state.data.schedule || []);
    var list = state.ui.schPast ? all : all.filter(function (it) { return it.date >= today; });
    var html = '<div class="actions left"><button class="btn primary" data-act="edit-schedule" data-id="">＋ 予定を追加</button>' +
      '<button class="btn" data-act="bulk-schedule">一括登録</button></div>' +
      '<div class="meta">' + (state.ui.schPast ? '全' + all.length + '件' : '今日以降 ' + list.length + '件(全' + all.length + '件)') +
      ' ・ <button class="linkish" data-act="toggle-past-schedule">' + (state.ui.schPast ? '今日以降だけ表示' : '過去の予定も表示') + '</button></div>';
    if (!list.length) return html + '<div class="card empty">予定がありません</div>';
    var lastMonth = null;
    html += '<div class="card list">';
    list.forEach(function (it) {
      var mk = it.date.slice(0, 7);
      if (mk !== lastMonth) {
        html += '<div class="sch-month">' + Number(mk.slice(0, 4)) + '年' + Number(mk.slice(5)) + '月</div>';
        lastMonth = mk;
      }
      html += scheduleItem(it, null, true);
    });
    return html + '</div>';
  }

  function scheduleForm(it) {
    var isNew = !it;
    it = it || { date: ymd(new Date()), time: '19:00', table: 'A', round: '', stage: curStage(), teamIds: [], note: '' };
    var teamSel = function (i) {
      return '<select name="t' + i + '"><option value="">' + (i < 2 ? 'チームを選択' : '(なし)') + '</option>' + state.data.teams.map(function (t) {
        return '<option value="' + t.id + '"' + (it.teamIds[i] === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>';
      }).join('') + '</select>';
    };
    openModal('<form id="schForm" class="form"><div class="card-title">' + (isNew ? '試合予定の追加' : '試合予定の編集') + '</div>' +
      '<div class="row2"><label>日付<input type="date" name="date" required value="' + esc(it.date) + '"></label>' +
      '<label>時刻(任意)<input type="time" name="time" value="' + esc(it.time) + '"></label></div>' +
      '<div class="row2"><label>卓<select name="table"><option value="">(なし)</option>' + ['A', 'B'].map(function (t) {
        return '<option value="' + t + '"' + (it.table === t ? ' selected' : '') + '>' + t + '卓</option>';
      }).join('') + '</select></label>' +
      '<label>試合(任意)<select name="round"><option value="">(指定なし)</option>' + ['1', '2', '3'].map(function (n) {
        return '<option value="' + n + '"' + (String(it.round) === n ? ' selected' : '') + '>第' + n + '試合</option>';
      }).join('') + '</select></label></div>' +
      '<label>ステージ<select name="stage">' + C.STAGES.map(function (x) {
        return '<option value="' + x + '"' + (it.stage === x ? ' selected' : '') + '>' + C.STAGE_LABEL[x] + '</option>';
      }).join('') + '</select></label>' +
      '<label>対戦チーム</label><div class="team-grid">' + [0, 1, 2, 3].map(teamSel).join('') + '</div>' +
      '<label>メモ(任意)<input name="note" maxlength="100" value="' + esc(it.note) + '" placeholder="例: 会場〇〇"></label>' +
      '<div class="actions">' + (!isNew ? '<button type="button" class="btn danger" data-act="delete-schedule" data-id="' + it.id + '">削除</button>' : '') +
      '<button type="button" class="btn" data-act="close-modal">閉じる</button><button class="btn primary" type="submit">保存</button></div></form>');
    document.getElementById('schForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target;
      var item = { id: it.id, date: f.date.value, time: f.time.value, table: f.table.value, round: f.round.value, stage: f.stage.value,
        teamIds: [0, 1, 2, 3].map(function (i) { return f['t' + i].value; }).filter(Boolean), note: f.note.value };
      call('saveSchedule', { item: item }).then(function () { closeModal(); toast('保存しました'); return refresh(false); }).catch(function () {});
    });
  }

  function bulkScheduleForm() {
    var t = state.data.teams;
    var ex = function (i) { return t[i % t.length] ? t[i % t.length].name : 'チーム' + (i + 1); };
    openModal('<form id="bulkSchForm" class="form"><div class="card-title">試合予定の一括登録</div>' +
      '<p class="small">1行に1件、次の順にカンマかタブ区切りで入力します。Excelやスプレッドシートからコピーして貼り付けてもOKです。<br>' +
      '<b>日付, 時刻, 卓, 試合番号, チーム1, チーム2, チーム3, チーム4, メモ</b><br>時刻・卓・試合番号・メモは空欄でもかまいません。チームは名前で書きます。</p>' +
      '<label>ステージ<select name="stage">' + C.STAGES.map(function (x) {
        return '<option value="' + x + '"' + (curStage() === x ? ' selected' : '') + '>' + C.STAGE_LABEL[x] + '</option>';
      }).join('') + '</select></label>' +
      '<textarea name="csv" rows="10" placeholder="2026-12-05,19:00,A,,' + esc(ex(0)) + ',' + esc(ex(1)) + ',' + esc(ex(2)) + ',' + esc(ex(3)) + '&#10;2026-12-05,19:00,B,,' + esc(ex(4)) + ',' + esc(ex(5)) + ',' + esc(ex(6)) + ',' + esc(ex(7)) + '"></textarea>' +
      '<div class="actions"><button type="button" class="btn" data-act="close-modal">閉じる</button><button class="btn primary" type="submit">登録</button></div></form>');
    document.getElementById('bulkSchForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var stage = e.target.stage.value;
      var rows = e.target.csv.value.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean)
        .filter(function (l) { return !/^日付/.test(l); }).map(function (l) {
          var c = l.split(/\t|,/).map(function (x) { return x.trim(); });
          return { date: c[0], time: c[1], table: c[2], round: c[3], teamIds: c.slice(4, 8), note: c[8] || '', stage: stage };
        });
      if (!rows.length) return toast('入力がありません', true);
      call('bulkSchedule', { rows: rows }).then(function (r) { closeModal(); toast(r.created + '件登録しました'); return refresh(false); }).catch(function () {});
    });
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
        (u.role === 'admin' ? ' <span class="tag admin">管理者</span>' : '') + (!u.active ? ' <span class="tag off">ログイン不可</span>' : '') + (u.mustChange ? ' <span class="tag">PW変更待ち</span>' : '') + '</div>' +
        '<div class="small muted">' + esc(u.teamId ? teamName(u.teamId) : 'このシーズンは不参加') + (u.viewPast ? ' ・ 過去閲覧可' : '') + '</div></div><div class="chev">›</div></div>';
    });
    return html + '</div>';
  }

  function userForm(u, prefill, onSaved) {
    var isNew = !u;
    var st = state.data.settings;
    u = u || Object.assign({ nickname: '', teamId: '', role: 'user', active: st.newUserActive === true, viewPast: st.newUserViewPast === true }, prefill || {});
    var pw = isNew ? newUserPassword() : '';
    openModal('<form id="userForm" class="form">' +
      '<div class="card-title">' + (isNew ? 'ユーザー登録' : 'ユーザー編集') + '</div>' +
      '<label>ニックネーム<input name="nickname" maxlength="20" required value="' + esc(u.nickname) + '"></label>' +
      '<label>チーム(' + esc(seasonName()) + 'シーズン)<select name="teamId"><option value="">このシーズンは不参加</option>' + state.data.teams.map(function (t) {
        return '<option value="' + t.id + '"' + (u.teamId === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>';
      }).join('') + '</select></label>' +
      '<label>権限<select name="role"><option value="user">一般ユーザー</option><option value="admin"' + (u.role === 'admin' ? ' selected' : '') + '>管理者</option></select></label>' +
      '<label class="check"><input type="checkbox" name="active"' + (u.active ? ' checked' : '') + '> ログイン可能</label>' +
      '<p class="small muted check-note">チェックを外すと、この人はアプリにログインできなくなります。試合結果の登録や、順位表・成績への表示はそのまま続けられます。</p>' +
      '<label class="check"><input type="checkbox" name="viewPast"' + (u.viewPast ? ' checked' : '') + '> 過去シーズンの閲覧を許可</label>' +
      '<label>' + (isNew ? '初期パスワード(本人は初回ログイン時に変更します)' : (u.id === state.data.me.id ? '新しいパスワード(変更する場合のみ)' : '新しいパスワード(再設定する場合のみ。本人は次回ログイン時に変更します)')) +
      '<div class="inline"><input name="password" value="' + esc(pw) + '" autocomplete="off"><button type="button" class="btn" data-act="gen-pw">自動生成</button></div></label>' +
      '<div class="actions">' + (!isNew ? '<button type="button" class="btn danger" data-act="delete-user" data-id="' + u.id + '">削除</button>' : '') +
      '<button type="button" class="btn" data-act="close-modal">閉じる</button><button class="btn primary" type="submit">保存</button></div>' +
      '</form>');
    document.getElementById('userForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target;
      var payload = { id: u.id, nickname: f.nickname.value, teamId: f.teamId.value, role: f.role.value, active: f.active.checked, viewPast: f.viewPast.checked, password: f.password.value.trim() };
      call('saveUser', { user: payload }).then(function (saved) {
        closeModal();
        if (onSaved) onSaved(saved);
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
      '<p class="small">1行に1人、「ニックネーム,チーム名」または「ニックネーム,チーム名,パスワード」の形で入力します。パスワードを省略すると、既定値の初期パスワード(既定値が「ランダム」なら自動生成)になります。ログイン可能にするかどうかは、既定値の設定に従います。登録した人は、初回ログイン時に自分のパスワードへ変更します。Excelやスプレッドシートから2〜3列をコピーして貼り付けてもOKです。</p>' +
      '<textarea name="csv" rows="10" placeholder="たろう,' + esc(state.data.teams[0] ? state.data.teams[0].name : 'チーム1') + '&#10;はなこ,' + esc(state.data.teams[1] ? state.data.teams[1].name : 'チーム2') + ',hanako123"></textarea>' +
      '<div class="actions"><button type="button" class="btn" data-act="close-modal">閉じる</button><button class="btn primary" type="submit">登録</button></div></form>');
    document.getElementById('bulkForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var rows = e.target.csv.value.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean).map(function (l) {
        var c = l.split(/\t|,/).map(function (x) { return x.trim(); });
        return { nickname: c[0], teamName: c[1], password: c[2] || newUserPassword() };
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
    var d = state.data;
    var html = '<div class="card list">';
    d.teams.forEach(function (t) {
      var cnt = d.users.filter(function (u) { return u.teamId === t.id; }).length;
      html += '<form class="row team-edit" data-team="' + t.id + '">' +
        '<input type="color" name="color" value="' + esc(t.color) + '">' +
        '<input name="name" class="grow" maxlength="30" value="' + esc(t.name) + '">' +
        '<span class="small muted team-cnt">' + cnt + '人</span>' +
        '<button class="btn" type="submit">保存</button>' +
        '<button class="btn danger icon-del" type="button" data-act="delete-team" data-id="' + t.id + '" data-name="' + esc(t.name) + '" aria-label="このシーズンから外す">✕</button></form>';
    });
    if (!d.teams.length) html += '<div class="empty">このシーズンにはまだチームがありません</div>';
    html += '<form class="row team-edit" data-team="">' +
      '<input type="color" name="color" value="#607d8b">' +
      '<input name="name" class="grow" maxlength="30" placeholder="新しいチーム名">' +
      '<button class="btn primary" type="submit">＋追加</button></form></div>';
    var others = (d.allTeams || []).filter(function (t) { return !d.teams.some(function (x) { return x.id === t.id; }); });
    if (others.length) {
      html += '<form id="joinTeamForm" class="card form"><div class="card-title">ほかのシーズンのチームを追加</div>' +
        '<div class="inline"><select name="teamId" class="grow">' + others.map(function (t) {
          var hist = t.seasons.map(function (x) { return x.season + (x.name !== t.name ? ':' + x.name : ''); }).join('・');
          return '<option value="' + t.id + '">' + esc(t.name) + (t.seasons.length ? '(' + esc(hist) + ')' : '(どのシーズンにも未参加)') + '</option>';
        }).join('') + '</select><button class="btn primary" type="submit">追加</button></div></form>';
    }
    return '<div class="meta">「' + esc(seasonName()) + '」シーズンの参加チーム(' + d.teams.length + 'チーム)</div>' + html +
      '<p class="small muted">チーム名と色はシーズンごとです。ここで変えても、ほかのシーズンの名前・色は変わりません。' +
      '名前が変わっても同じチームとして扱います。前のシーズンにいたチームは、下の「ほかのシーズンのチームを追加」から選ぶと、同じチームとしてつながります。' +
      '✕ はこのシーズンから外すだけで、ほかのシーズンには残ります(このシーズンの試合結果や予定があるチームは外せません)。' +
      '選手の所属は「所属」タブで設定します。</p>';
  }

  /** 所属の一括設定: 表示中のシーズンで、誰がどのチームかをまとめて変える */
  function adminMembers() {
    var d = state.data;
    var edits = state.ui.memEdits || (state.ui.memEdits = {});
    var q = (state.ui.mQuery || '').toLowerCase();
    var filter = state.ui.mFilter || '';
    var cur = function (u) { return u.id in edits ? edits[u.id] : u.teamId || ''; };
    var users = d.users.filter(function (u) {
      if (q && u.nickname.toLowerCase().indexOf(q) < 0) return false;
      if (filter === '_none') return !u.teamId;
      if (filter === '_changed') return u.id in edits;
      return !filter || u.teamId === filter;
    }).sort(function (a, b) {
      var ta = teamById(a.teamId), tb = teamById(b.teamId);
      return ((ta ? ta.order : 999) - (tb ? tb.order : 999)) || a.nickname.localeCompare(b.nickname, 'ja');
    });
    var none = d.users.filter(function (u) { return !u.teamId; }).length;
    var nChanged = Object.keys(edits).length;
    var html = '<div class="meta">「' + esc(seasonName()) + '」シーズンの所属 ・ 所属あり ' + (d.users.length - none) + '人 / 未所属 ' + none + '人</div>';
    if (!d.teams.length) {
      return html + '<div class="card empty">このシーズンにはまだチームがありません。先に「チーム」タブでチームを追加するか、下の「ほかのシーズンからコピー」を使ってください。</div>' + copyMembersForm();
    }
    html += '<div class="filters"><input id="mQuery" placeholder="ニックネームで検索" value="' + esc(state.ui.mQuery || '') + '">' +
      '<select data-act="setui-select" data-key="mFilter"><option value="">全員</option>' +
      '<option value="_none"' + (filter === '_none' ? ' selected' : '') + '>未所属のみ</option>' +
      (nChanged ? '<option value="_changed"' + (filter === '_changed' ? ' selected' : '') + '>変更した人</option>' : '') +
      d.teams.map(function (t) { return '<option value="' + t.id + '"' + (filter === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') +
      '</select></div>';
    html += '<div class="mem-bar"><span id="memCount">' + (nChanged ? nChanged + '人を変更中' : '変更なし') + '</span>' +
      '<button class="btn" data-act="mem-reset"' + (nChanged ? '' : ' disabled') + '>取り消し</button>' +
      '<button class="btn primary" data-act="mem-save"' + (nChanged ? '' : ' disabled') + '>保存</button></div>';
    var opts = function (sel) {
      return '<option value="">(未所属)</option>' + d.teams.map(function (t) {
        return '<option value="' + t.id + '"' + (sel === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>';
      }).join('');
    };
    html += '<div class="card list mem-list">' + (users.length ? users.map(function (u) {
      var v = cur(u);
      return '<div class="row mem-row' + (u.id in edits ? ' changed' : '') + '" data-uid="' + u.id + '">' +
        '<div class="colorbar" style="background:' + esc(teamColor(v)) + '"></div>' +
        '<div class="grow name">' + esc(u.nickname) + (!u.active ? ' <span class="tag off">ログイン不可</span>' : '') + '</div>' +
        '<select class="mem-sel" data-uid="' + u.id + '">' + opts(v) + '</select></div>';
    }).join('') : '<div class="empty">該当する人がいません</div>') + '</div>';
    html += copyMembersForm();
    html += '<p class="small muted">スプレッドシートの「members」シートでも直接編集できます。シーズン名・ニックネーム・チーム名の3列を書けば、IDの列は次に何か保存したときに自動で入ります(メニュー「麻雀リーグ」→「参加チーム・所属シートを整える」ですぐに整えることもできます)。所属をやめるときは行を削除してください。</p>';
    return html;
  }

  function copyMembersForm() {
    var d = state.data;
    var others = d.seasons.filter(function (x) { return x.id !== d.seasonId; }).slice().reverse();
    if (!others.length) return '';
    return '<form id="copyMembersForm" class="card form"><div class="card-title">ほかのシーズンからコピー</div>' +
      '<div class="inline"><select name="from" class="grow">' + others.map(function (x) {
        return '<option value="' + esc(x.id) + '">' + esc(x.name) + 'シーズン</option>';
      }).join('') + '</select><button class="btn primary" type="submit">コピー</button></div>' +
      '<label class="check"><input type="checkbox" name="overwrite"> すでに所属がある人も上書きする</label>' +
      '<p class="small muted check-note">コピー元のシーズンでの所属を、このシーズンに写します。チームもこのシーズンの参加チームに自動で追加されます。通常は、まだ所属がない人だけに写します。</p></form>';
  }

  function seasonPicker() {
    var d = state.data;
    openModal('<div class="form"><div class="card-title">表示するシーズン</div><div class="card list">' +
      d.seasons.slice().reverse().map(function (x) {
        return '<div class="row clickable" data-act="view-season" data-id="' + esc(x.id) + '"><div class="grow"><div class="name">' + esc(x.name) + 'シーズン' +
          (x.id === d.currentSeasonId ? ' <span class="tag admin">現在</span>' : '') + (x.id === d.seasonId ? ' <span class="tag">表示中</span>' : '') + '</div>' +
          '<div class="small muted">' + esc(C.STAGE_LABEL[x.stage] || '') + ' ・ ' + x.games + '試合</div></div><div class="chev">›</div></div>';
      }).join('') + '</div><div class="actions"><button class="btn" data-act="close-modal">閉じる</button></div></div>');
  }

  function adminSeasons() {
    var d = state.data;
    var html = '<div class="card list">' + d.seasons.slice().reverse().map(function (x) {
      var cur = x.id === d.currentSeasonId, view = x.id === d.seasonId;
      return '<div class="row season-row"><div class="grow"><div class="name">' + esc(x.name) + 'シーズン' +
        (cur ? ' <span class="tag admin">現在</span>' : '') + (view ? ' <span class="tag">表示中</span>' : '') + '</div>' +
        '<div class="small muted">' + esc(C.STAGE_LABEL[x.stage] || '') + ' ・ ' + x.games + '試合</div></div>' +
        '<div class="season-actions">' + (view ? '' : '<button class="btn" data-act="view-season" data-id="' + esc(x.id) + '">表示</button>') +
        '<button class="btn" data-act="rename-season" data-id="' + esc(x.id) + '" data-name="' + esc(x.name) + '">名前変更</button>' +
        (cur ? '' : '<button class="btn" data-act="make-current" data-id="' + esc(x.id) + '" data-name="' + esc(x.name) + '">現在にする</button>') +
        (!cur && !x.games ? '<button class="btn danger" data-act="delete-season" data-id="' + esc(x.id) + '" data-name="' + esc(x.name) + '">削除</button>' : '') +
        '</div></div>';
    }).join('') + '</div>';
    html += '<form id="seasonForm" class="card form"><div class="card-title">新しいシーズンを作る</div>' +
      '<label>シーズン名<input name="name" maxlength="20" required placeholder="例: 27-28"></label>' +
      '<label>参加チームと所属のコピー元<select name="copyFrom"><option value="">コピーしない(あとで設定する)</option>' +
      d.seasons.slice().reverse().map(function (x) {
        return '<option value="' + esc(x.id) + '"' + (x.id === d.currentSeasonId ? ' selected' : '') + '>' + esc(x.name) + 'シーズン</option>';
      }).join('') + '</select></label>' +
      '<label class="check"><input type="checkbox" name="makeCurrent" checked> 作成したシーズンを「現在のシーズン」にする</label>' +
      '<p class="small muted">コピー元を選ぶと、参加チームと選手の所属、ルールを引き継ぎます。ステージはレギュラーから始まります。移籍や不参加は、作成後に「所属」タブで変更できます。試合結果と予定は引き継ぎません。コピーしなかった場合も、あとから「所属」タブでほかのシーズンからコピーできます。</p>' +
      '<div class="actions"><button class="btn primary" type="submit">作成</button></div></form>';
    return html;
  }

  /** シーズン名の変更。表示中でないシーズンも、そのシーズンを指定して保存する */
  function renameSeasonForm(id, name) {
    openModal('<form id="renameSeasonForm" class="form"><div class="card-title">シーズン名の変更</div>' +
      '<label>新しいシーズン名<input name="name" maxlength="20" required value="' + esc(name) + '"></label>' +
      '<p class="small muted">試合結果・所属・予定はそのまま引き継がれます。シーズンの一覧は名前の順に並びます。</p>' +
      '<div class="actions"><button type="button" class="btn" data-act="close-modal">閉じる</button><button class="btn primary" type="submit">保存</button></div></form>');
    var f = document.getElementById('renameSeasonForm');
    f.name.focus();
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var nn = f.name.value.trim();
      if (!nn) return;
      if (nn === name) { closeModal(); return; }
      var prev = api.season;
      api.season = id === state.data.currentSeasonId ? null : id;
      var done = function () { api.season = prev; };
      call('saveSettings', { settings: { season: nn } }).then(function () {
        done();
        closeModal();
        toast('「' + name + '」を「' + nn + '」に変更しました');
        return refresh(false);
      }, done).catch(function () {});
    });
  }

  /** 新規ユーザーの初期パスワード(既定値がランダムなら自動生成) */
  function newUserPassword() {
    var s = state.data.settings;
    return !s.defaultPasswordRandom && s.defaultPassword ? s.defaultPassword : genPassword();
  }

  function adminDefaults() {
    var s = state.data.settings;
    var rnd = s.defaultPasswordRandom !== false;
    return '<form id="defaultsForm" class="card form">' +
      '<div class="card-title">ユーザー登録の既定値</div>' +
      '<label>初期パスワード<div class="inline">' +
      '<input name="defaultPassword" autocomplete="off" maxlength="64" placeholder="6文字以上"' + (rnd ? ' disabled value=""' : ' value="' + esc(s.defaultPassword || '') + '"') + '>' +
      '<label class="check inline-check"><input type="checkbox" name="defaultPasswordRandom"' + (rnd ? ' checked' : '') + '> ランダム</label>' +
      '</div></label>' +
      '<p class="small muted check-note0">新規登録や一括登録(パスワード省略時)で使う初期パスワードです。「ランダム」がオンのときは、1人ずつ自動生成します。</p>' +
      '<label class="check"><input type="checkbox" name="newUserActive"' + (s.newUserActive ? ' checked' : '') + '> 新規ユーザーを最初から「ログイン可能」にする</label>' +
      '<label class="check"><input type="checkbox" name="newUserViewPast"' + (s.newUserViewPast ? ' checked' : '') + '> 新規ユーザーに過去シーズンの閲覧を許可する</label>' +
      '<div class="card-title" style="margin-top:14px">写真読み取り</div>' +
      '<label class="check"><input type="checkbox" name="ocrAutoRegister"' + (s.ocrAutoRegister ? ' checked' : '') + '> 未登録の選手を自動で登録する</label>' +
      '<p class="small muted check-note">写真に、まだ登録されていない名前があったときに、上の既定値(初期パスワード・ログイン可能・過去シーズン閲覧)で自動登録し、その席に入れます。チームが読み取れないなどで登録できなかった場合は、登録画面を表示します。</p>' +
      '<p class="small muted check-note">オフのときは、登録したユーザーはログインできない状態で作られます(試合結果の登録はできます)。ログインさせる人だけ、ユーザー編集でチェックを入れてください。</p>' +
      '<div class="actions"><button class="btn primary" type="submit">保存</button></div></form>';
  }

  function adminSettings() {
    var s = state.data.settings;
    var opt = function (v, cur, label) { return '<option value="' + v + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + label + '</option>'; };
    return '<form id="settingsForm" class="card form">' +
      '<div class="card-title">大会</div>' +
      '<label>大会名<input name="leagueName" value="' + esc(s.leagueName) + '"></label>' +
      '<label>シーズン名(表示中のシーズン)<input name="season" maxlength="20" value="' + esc(s.season) + '"></label>' +
      '<p class="small muted check-note0">ステージ・進出チーム数・ルールは、表示中のシーズン(' + esc(s.season) + ')だけに適用されます。大会名は全シーズン共通です。</p>' +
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
  function ask(msg, onYes, yesLabel) {
    state.ui.askFn = onYes;
    openModal('<div class="form"><div class="card-title">確認</div><p>' + esc(msg) + '</p>' +
      '<div class="actions"><button class="btn" data-act="close-modal">キャンセル</button><button class="btn danger" data-act="ask-yes">' + esc(yesLabel || '削除する') + '</button></div></div>');
  }
  function closeModal() { $modal.hidden = true; $modal.innerHTML = ''; }

  function accountMenu() {
    var me = state.data.me;
    openModal('<div class="form"><div class="card-title">' + esc(me.nickname) + '</div>' +
      '<p class="small muted">' + esc(me.teamId ? teamName(me.teamId) : 'チーム未所属') + (me.role === 'admin' ? ' ・ 管理者' : '') + '</p>' +
      (me.role === 'admin' ? '<p class="small muted">接続先サーバー: ' + esc(state.data.serverVersion || '古い版(バージョン表示なし)') +
        '<br><span style="overflow-wrap:anywhere">' + esc(cfg.API_URL || 'デモモード') + '</span></p>' : '') +
      '<form id="pwForm"><label>現在のパスワード<input type="password" name="old" autocomplete="current-password" required></label>' +
      '<label>新しいパスワード(6文字以上)<input type="password" name="nw" autocomplete="new-password" required minlength="6"></label>' +
      '<label>新しいパスワード(確認)<input type="password" name="nw2" autocomplete="new-password" required minlength="6"></label>' +
      '<p class="small muted">変更すると、この端末以外でのログインは自動的にログアウトされます。</p>' +
      '<button class="btn block" type="submit">パスワードを変更</button></form>' +
      '<div class="actions"><button class="btn danger" data-act="logout">ログアウト</button><button class="btn" data-act="close-modal">閉じる</button></div></div>');
    document.getElementById('pwForm').addEventListener('submit', function (e) {
      e.preventDefault();
      if (e.target.nw.value !== e.target.nw2.value) return toast('新しいパスワードが一致しません', true);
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
      var snap = state.ui.formSnapshot;
      state.ui.formSnapshot = null;
      if (snap && !g) {
        f.stage.value = snap.stage; f.date.value = snap.date; f.note.value = snap.note;
        ['table', 'round'].forEach(function (k) {
          var rb = f.querySelector('[name=' + k + '][value="' + snap[k] + '"]'); if (rb) rb.checked = true;
        });
      }
      var draw = function (keep) {
        var seats = keep ? readGameForm().seats : (snap && !g ? snap.seats : (g ? g.seats : []));
        document.getElementById('seatRows').innerHTML = seatRowsHtml(f.stage.value, seats);
        updatePreview();
      };
      draw(false);
      f.stage.addEventListener('change', function () { draw(true); });
      var ocrFile = document.getElementById('ocrFile');
      if (ocrFile) {
        ocrFile.addEventListener('change', function (e) {
          var file = e.target.files && e.target.files[0];
          e.target.value = '';
          if (file) readPhoto(file);
        });
        if (state.ui.ocr) renderOcr();
        // 卓・試合番号を切り替えたら、反映ボタンの表示を更新する(自動では反映しない)
        f.addEventListener('change', function (e) {
          if (e.target.name === 'table' || e.target.name === 'round') renderOcr();
        });
      }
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
            // 次の入力に引き継ぐ値
            // 卓はそのまま、試合番号は次へ(第3試合の次は第1試合)
            var nr = ROUNDS.indexOf(String(v.round));
            state.ui.formDef = { stage: v.stage, date: v.date, table: v.table,
              round: nr >= 0 ? ROUNDS[(nr + 1) % ROUNDS.length] : '1' };
            if (state.ui.ocr) state.ui.ocr.applied = null;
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
    var mq = document.getElementById('mQuery');
    if (mq) {
      mq.addEventListener('input', function () {
        state.ui.mQuery = mq.value;
        var pos = mq.selectionStart;
        render();
        var n = document.getElementById('mQuery'); n.focus(); n.setSelectionRange(pos, pos);
      });
    }
    document.querySelectorAll('.mem-sel').forEach(function (sel) {
      sel.addEventListener('change', function () {
        var u = userById(sel.dataset.uid);
        var ed = state.ui.memEdits || (state.ui.memEdits = {});
        if (sel.value === (u.teamId || '')) delete ed[u.id]; else ed[u.id] = sel.value;
        var row = sel.closest('.mem-row');
        row.classList.toggle('changed', u.id in ed);
        row.querySelector('.colorbar').style.background = teamColor(sel.value);
        var n = Object.keys(ed).length;
        document.getElementById('memCount').textContent = n ? n + '人を変更中' : '変更なし';
        document.querySelectorAll('[data-act="mem-save"],[data-act="mem-reset"]').forEach(function (b) { b.disabled = !n; });
      });
    });
    var jf = document.getElementById('joinTeamForm');
    if (jf) {
      jf.addEventListener('submit', function (e) {
        e.preventDefault();
        var t = (state.data.allTeams || []).filter(function (x) { return x.id === jf.teamId.value; })[0];
        if (!t) return;
        call('saveTeam', { team: { id: t.id, name: t.name, color: t.color } }).then(function () { toast('「' + t.name + '」を追加しました(名前・色はこのシーズンだけ変えられます)'); return refresh(false); }).catch(function () {});
      });
    }
    var cmf = document.getElementById('copyMembersForm');
    if (cmf) {
      cmf.addEventListener('submit', function (e) {
        e.preventDefault();
        var from = cmf.from.value, over = cmf.overwrite.checked;
        var name = cmf.from.options[cmf.from.selectedIndex].text;
        ask(name + 'の所属を、' + seasonName() + 'シーズンに' + (over ? 'コピーします(すでに所属がある人も上書き)' : 'コピーします(まだ所属がない人だけ)') + '。よろしいですか？', function () {
          call('copyMembers', { from: from, overwrite: over }).then(function (r) {
            state.ui.memEdits = {};
            toast(r.copied + '人をコピーしました' + (r.skipped ? '(所属済みの' + r.skipped + '人はそのまま)' : ''));
            return refresh(false);
          }).catch(function () {});
        }, 'コピーする');
      });
    }
    document.querySelectorAll('.team-edit').forEach(function (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var team = { name: form.name.value, color: form.color.value };
        if (form.dataset.team) team.id = form.dataset.team;
        call('saveTeam', { team: team })
          .then(function () { toast(team.id ? '保存しました(' + seasonName() + 'シーズンのみ)' : 'チームを追加しました'); return refresh(false); }).catch(function () {});
      });
    });
    var sform = document.getElementById('seasonForm');
    if (sform) {
      sform.addEventListener('submit', function (e) {
        e.preventDefault();
        var p = { name: sform.name.value.trim(), copyFrom: sform.copyFrom.value, makeCurrent: sform.makeCurrent.checked };
        call('createSeason', p).then(function (r) {
          toast('「' + p.name + '」シーズンを作成しました' + (p.copyFrom ? '(チーム' + r.teams + '・所属' + r.members + '人をコピー)' : ''));
          return p.makeCurrent ? switchSeason(null) : refresh(false);
        }).catch(function () {});
      });
    }
    var df = document.getElementById('defaultsForm');
    if (df) {
      df.defaultPasswordRandom.addEventListener('change', function () {
        df.defaultPassword.disabled = df.defaultPasswordRandom.checked;
        if (df.defaultPasswordRandom.checked) df.defaultPassword.value = '';
        else df.defaultPassword.focus();
      });
      df.addEventListener('submit', function (e) {
        e.preventDefault();
        var x = { defaultPasswordRandom: df.defaultPasswordRandom.checked, defaultPassword: df.defaultPassword.value.trim(), newUserActive: df.newUserActive.checked, newUserViewPast: df.newUserViewPast.checked, ocrAutoRegister: df.ocrAutoRegister.checked };
        call('saveSettings', { settings: x }).then(function () { toast('保存しました'); return refresh(false); }).catch(function () {});
      });
    }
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
      case 'logout': logout(); break;
      case 'logout-ask':
        ask('ログアウトしますか？', logout, 'ログアウト');
        break;
      case 'apply-ocr': applyOcr(); break;
      case 'ocr-recrop': openCropper(); break;
      case 'ocr-read-crop': readPhotoPart(false); break;
      case 'ocr-read-all': readPhotoPart(true); break;
      case 'ocr-register': ocrRegister(Number(el.dataset.i)); break;
      case 'ocr-assign': ocrAssign(Number(el.dataset.i)); break;
      case 'close-ocr': state.ui.ocr = null; document.getElementById('ocrResult').innerHTML = ''; break;
      case 'toggle-ocr-photo': { var ph = document.getElementById('ocrPhoto'); if (ph) ph.hidden = !ph.hidden; break; }
      case 'close-modal': closeModal(); break;
      case 'delete-team':
        ask('「' + el.dataset.name + '」を' + seasonName() + 'シーズンから外します。このシーズンでこのチームに所属している選手は「未所属」になります。ほかのシーズンのデータはそのまま残ります。よろしいですか？', function () {
          call('deleteTeam', { id: el.dataset.id }).then(function (r) {
            toast(r && r.deleted ? 'チームを削除しました(どのシーズンにも参加していないため)' : 'このシーズンから外しました');
            return refresh(false);
          }).catch(function () {});
        }, '外す');
        break;
      case 'mem-reset': state.ui.memEdits = {}; render(); break;
      case 'mem-save': {
        var ed = state.ui.memEdits || {};
        var changes = Object.keys(ed).map(function (k) { return { userId: k, teamId: ed[k] }; });
        if (!changes.length) break;
        call('saveMembers', { changes: changes }).then(function (r) {
          state.ui.memEdits = {};
          if (state.ui.mFilter === '_changed') state.ui.mFilter = '';
          toast(r.saved + '人の所属を保存しました');
          return refresh(false);
        }).catch(function () {});
        break;
      }
      case 'rename-season': renameSeasonForm(el.dataset.id, el.dataset.name); break;
      case 'pick-season': seasonPicker(); break;
      case 'season-current': switchSeason(null); break;
      case 'view-season': switchSeason(el.dataset.id); break;
      case 'make-current':
        ask('「' + el.dataset.name + '」を現在のシーズンにします。全員のアプリで最初に表示されるシーズンが変わります。よろしいですか？', function () {
          call('setCurrentSeason', { id: el.dataset.id }).then(function () { toast('現在のシーズンを変更しました'); return switchSeason(null); }).catch(function () {});
        }, '変更する');
        break;
      case 'delete-season':
        ask('シーズン「' + el.dataset.name + '」を削除します。チーム・所属・予定も削除され、元に戻せません。よろしいですか？', function () {
          call('deleteSeason', { id: el.dataset.id }).then(function () { toast('削除しました'); return refresh(false); }).catch(function () {});
        });
        break;
      case 'setui': state.ui[el.dataset.key] = el.dataset.key === 'schMonth' ? Number(el.dataset.val) : el.dataset.val; render(); break;
      case 'edit-schedule': scheduleForm(el.dataset.id ? (state.data.schedule || []).filter(function (x) { return x.id === el.dataset.id; })[0] : null); break;
      case 'bulk-schedule': bulkScheduleForm(); break;
      case 'delete-schedule':
        ask('この予定を削除します。よろしいですか？', function () {
          call('deleteSchedule', { id: el.dataset.id }).then(function () { toast('削除しました'); return refresh(false); }).catch(function () {});
        });
        break;
      case 'toggle-past-schedule': state.ui.schPast = !state.ui.schPast; render(); break;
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
        // Excel で開いたときに「= + - @」で始まる値が数式として動かないようにする
        var safeCsv = state.ui.lastBulkCsv.split('\n').map(function (line) {
          return line.split(',').map(function (c) { return /^[=+\-@]/.test(c) ? "'" + c : c; }).join(',');
        }).join('\n');
        var blob = new Blob(['﻿' + safeCsv], { type: 'text/csv' });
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
