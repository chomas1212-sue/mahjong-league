// 麻雀チーム対抗戦 — 計算ロジック(Mリーグ準拠)
(function (root) {
  'use strict';

  var STAGES = ['regular', 'semi', 'final'];
  var STAGE_LABEL = { regular: 'レギュラー', semi: 'セミファイナル', final: 'ファイナル', done: '全日程終了' };
  var SEAT_LABEL = ['東', '南', '西', '北'];

  function parseUma(str) {
    return String(str).split(',').map(function (x) { return Number(x.trim()); })
      .filter(function (x) { return !isNaN(x); });
  }

  /** scores: 起家(東)から順の持ち点。返り値 [{rank, point}] */
  function calcGame(scores, settings) {
    var uma = parseUma(settings.uma);
    var ret = Number(settings.returnScore);
    var order = [0, 1, 2, 3].sort(function (a, b) {
      if (scores[b] !== scores[a]) return scores[b] - scores[a];
      return a - b; // 同点は起家に近い方が上位
    });
    var rank = [];
    order.forEach(function (seat, i) { rank[seat] = i + 1; });
    var umaOf = [];
    if (settings.tieRule === 'split') {
      var i = 0;
      while (i < 4) {
        var j = i;
        while (j + 1 < 4 && scores[order[j + 1]] === scores[order[i]]) j++;
        var sum = 0, k;
        for (k = i; k <= j; k++) sum += uma[k] * 10;
        for (k = i; k <= j; k++) { umaOf[order[k]] = sum / (j - i + 1); rank[order[k]] = i + 1; }
        i = j + 1;
      }
    } else {
      order.forEach(function (seat, idx) { umaOf[seat] = uma[idx] * 10; });
    }
    return scores.map(function (s, seat) {
      var tenths = (s - ret) / 100 + umaOf[seat];
      return { rank: rank[seat], point: Math.round(tenths) / 10 };
    });
  }

  function r1(x) { return Math.round(x * 10) / 10; }
  function r2(x) { return Math.round(x * 100) / 100; }

  /** チーム順位表(ポイント持ち越しあり) */
  function computeStandings(games, teams, settings) {
    var rate = Number(settings.carryRate);
    var pts = {}, cnt = {};
    STAGES.forEach(function (s) { pts[s] = {}; cnt[s] = {}; teams.forEach(function (t) { pts[s][t.id] = 0; cnt[s][t.id] = 0; }); });
    games.forEach(function (g) {
      if (!pts[g.stage]) return;
      g.seats.forEach(function (s) {
        if (pts[g.stage][s.teamId] === undefined) return;
        pts[g.stage][s.teamId] = r1(pts[g.stage][s.teamId] + s.point);
        cnt[g.stage][s.teamId]++;
      });
    });
    var teamOrder = {};
    teams.forEach(function (t, i) { teamOrder[t.id] = i; });
    function sortBy(ids, score) {
      return ids.slice().sort(function (a, b) { return (score[b] - score[a]) || (teamOrder[a] - teamOrder[b]); });
    }

    var regIds = sortBy(teams.map(function (t) { return t.id; }), pts.regular);
    var regular = regIds.map(function (id, i) {
      return { teamId: id, rank: i + 1, carry: 0, stagePt: pts.regular[id], pt: pts.regular[id], games: cnt.regular[id] };
    });

    var semiIds = regIds.slice(0, Number(settings.semiTeams));
    var semiTotal = {};
    semiIds.forEach(function (id) { semiTotal[id] = r2(pts.regular[id] * rate + pts.semi[id]); });
    var semiSorted = sortBy(semiIds, semiTotal);
    var semi = semiSorted.map(function (id, i) {
      return { teamId: id, rank: i + 1, carry: r2(pts.regular[id] * rate), stagePt: pts.semi[id], pt: semiTotal[id], games: cnt.semi[id] };
    });

    var finalIds = semiSorted.slice(0, Number(settings.finalTeams));
    var finalTotal = {};
    finalIds.forEach(function (id) { finalTotal[id] = r2(semiTotal[id] * rate + pts.final[id]); });
    var final = sortBy(finalIds, finalTotal).map(function (id, i) {
      return { teamId: id, rank: i + 1, carry: r2(semiTotal[id] * rate), stagePt: pts.final[id], pt: finalTotal[id], games: cnt.final[id] };
    });

    return { regular: regular, semi: semi, final: final, semiTeamIds: semiIds, finalTeamIds: finalIds };
  }

  /** 個人成績 stage: 'regular' | 'semi' | 'final' | 'all' */
  function playerStats(userId, games, stage) {
    var st = { games: 0, pt: 0, ranks: [0, 0, 0, 0], scoreSum: 0, maxScore: null, history: [] };
    games.forEach(function (g) {
      if (stage !== 'all' && g.stage !== stage) return;
      var me = null;
      g.seats.forEach(function (s) { if (s.userId === userId) me = s; });
      if (!me) return;
      st.games++;
      st.pt = r1(st.pt + me.point);
      st.ranks[me.rank - 1]++;
      st.scoreSum += me.score;
      if (st.maxScore === null || me.score > st.maxScore) st.maxScore = me.score;
      st.history.push({ game: g, seat: me });
    });
    var n = st.games;
    st.avgPt = n ? r2(st.pt / n) : 0;
    st.avgRank = n ? r2((st.ranks[0] + st.ranks[1] * 2 + st.ranks[2] * 3 + st.ranks[3] * 4) / n) : 0;
    st.topRate = n ? st.ranks[0] / n : 0;
    st.rentaiRate = n ? (st.ranks[0] + st.ranks[1]) / n : 0;
    st.lastAvoidRate = n ? 1 - st.ranks[3] / n : 0;
    st.avgScore = n ? Math.round(st.scoreSum / n) : 0;
    st.history.sort(function (a, b) { return cmpGame(b.game, a.game); });
    return st;
  }

  function cmpGame(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    var sa = STAGES.indexOf(a.stage), sb = STAGES.indexOf(b.stage);
    if (sa !== sb) return sa - sb;
    if ((a.table || '') !== (b.table || '')) return (a.table || '') < (b.table || '') ? -1 : 1;
    var ra = a.round === '' ? 0 : Number(a.round), rb = b.round === '' ? 0 : Number(b.round);
    if (ra !== rb) return ra - rb;
    return String(a.createdAt || a.id) < String(b.createdAt || b.id) ? -1 : 1;
  }

  /** 個人ランキング */
  function playerRanking(users, games, stage) {
    return users.filter(function (u) { return u.teamId; }).map(function (u) {
      var s = playerStats(u.id, games, stage);
      return { user: u, stats: s };
    }).filter(function (x) { return x.stats.games > 0; })
      .sort(function (a, b) { return b.stats.pt - a.stats.pt; });
  }

  function fmtPt(x) {
    if (x === null || x === undefined || isNaN(x)) return '-';
    var v = Math.abs(x);
    var s = (Math.round(v * 10) === v * 10) ? v.toFixed(1) : v.toFixed(2);
    if (Number(s) === 0) return '0.0';
    return (x < 0 ? '▲' : '+') + s;
  }

  /** 名前の表記ゆれを吸収する(全角半角・カタカナ/ひらがな・空白・記号) */
  function normName(s) {
    s = String(s || '');
    if (s.normalize) s = s.normalize('NFKC');
    s = s.toLowerCase().replace(/[\s・.。、,'"`ー\-_]/g, '');
    return s.replace(/[\u30a1-\u30f6]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); });
  }
  function editDistance(a, b) {
    var d = [], i, j;
    for (i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (j = 0; j <= b.length; j++) d[0][j] = j;
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    return d[a.length][b.length];
  }
  /** 読み取った名前に最も近いユーザーを返す。{user, exact} または null */
  function matchUser(name, users) {
    var n = normName(name);
    if (!n) return null;
    var best = null, bestD = Infinity;
    users.forEach(function (u) {
      var m = normName(u.nickname);
      var d = m === n ? 0 : editDistance(n, m);
      if (d > 0 && (m.indexOf(n) >= 0 || n.indexOf(m) >= 0)) d = Math.min(d, 0.5);
      if (d < bestD) { bestD = d; best = u; }
    });
    if (!best) return null;
    // 短い名前の取り違えを防ぐため、3文字以下は完全一致か部分一致のみ
    var limit = Math.floor(Math.max(n.length, normName(best.nickname).length) / 4);
    if (bestD === 0.5) limit = Math.max(limit, 0.5);
    if (bestD > limit) return null;
    return { user: best, exact: bestD === 0 };
  }

  /**
   * 成績表の得点(100点単位で書かれている想定)を持ち点に直す。
   * 合計が持ち点×4÷100 なら100倍、持ち点×4 ならそのまま、それ以外は数字の大きさで判断。
   */
  function sheetScores(raw, startScore) {
    var nums = raw.map(function (x) { return (x === '' || x === null || x === undefined || isNaN(x)) ? null : Number(x); });
    var valid = nums.filter(function (x) { return x !== null; });
    var sum = valid.reduce(function (a, b) { return a + b; }, 0);
    var full = startScore * 4;
    var x100;
    if (valid.length === 4 && sum === full / 100) x100 = true;
    else if (valid.length === 4 && sum === full) x100 = false;
    else x100 = valid.every(function (x) { return Math.abs(x) < 2000; });
    return nums.map(function (x) { return x === null ? '' : (x100 ? x * 100 : x); });
  }

  /** 「A卓 ・ 第1試合」のような試合の表示名 */
  function gameLabel(g) {
    var parts = [];
    if (g.table) parts.push(g.table + '卓');
    if (g.round !== '' && g.round != null) parts.push('第' + g.round + '試合');
    return parts.join(' ・ ');
  }

  function fmtScore(x) { return Number(x).toLocaleString('ja-JP'); }
  function pct(x) { return (x * 100).toFixed(1) + '%'; }

  var api = {
    STAGES: STAGES, STAGE_LABEL: STAGE_LABEL, SEAT_LABEL: SEAT_LABEL,
    parseUma: parseUma, calcGame: calcGame, computeStandings: computeStandings,
    playerStats: playerStats, playerRanking: playerRanking, cmpGame: cmpGame,
    gameLabel: gameLabel, matchUser: matchUser, sheetScores: sheetScores, normName: normName, fmtPt: fmtPt, fmtScore: fmtScore, pct: pct
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Core = api;
})(typeof window !== 'undefined' ? window : globalThis);
