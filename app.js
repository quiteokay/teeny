/* Teeny: admin for tinyschemes.com. Everything is saved as commits to quiteokay/tinyschemes via the GitHub API. */
(function () {
  "use strict";
  var OWNER = "quiteokay", REPO = "tinyschemes", BRANCH = "main";
  var TEST = window.TEENY_TEST || null;            // local test harness only
  var SITE = TEST ? TEST.site : "https://tinyschemes.com/";
  var TRIP = "christmasiest/";
  var GH = "https://github.com/" + OWNER + "/" + REPO;
  var R = "/repos/" + OWNER + "/" + REPO;
  var TOKEN_URL = "https://github.com/settings/personal-access-tokens/new?name=Teeny&description=Teeny%20admin%20for%20tinyschemes.com&target_name=" + OWNER + "&contents=write";

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var app = $("#app");
  var S = { files: [], times: {}, live: null, prev: null, G: {}, commits: [], fileLimit: 120, fileQ: "" };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k) || ""; if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return ""; } }
  var token = TEST ? "test" : store("teeny.token");

  var toastT;
  function toast(msg, bad) {
    var t = $("#toast"); t.textContent = msg; t.className = "show" + (bad ? " bad" : "");
    clearTimeout(toastT); toastT = setTimeout(function () { t.className = ""; }, bad ? 6000 : 3200);
  }

  /* ---------- GitHub API ---------- */
  function gh(path, opt) {
    opt = opt || {};
    if (TEST) return TEST.gh(path, opt);
    var h = { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    if (opt.body) h["Content-Type"] = "application/json";
    return fetch("https://api.github.com" + path, { method: opt.method || "GET", headers: h, cache: "no-store", body: opt.body ? JSON.stringify(opt.body) : undefined })
      .then(function (r) {
        if (r.ok) return r.status === 204 ? null : r.json();
        return r.json().catch(function () { return {}; }).then(function (j) {
          var e = new Error((j && j.message) || r.statusText || "Request failed"); e.status = r.status; throw e;
        });
      });
  }
  function encPath(p) { return p.split("/").map(encodeURIComponent).join("/"); }
  function b64utf8(b) { var bin = atob(b.replace(/\s/g, "")); var u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new TextDecoder().decode(u); }
  function getFile(path) {
    return gh(R + "/contents/" + encPath(path) + "?ref=" + BRANCH).then(function (j) {
      if (j.content) return { text: b64utf8(j.content), sha: j.sha };
      return gh(R + "/git/blobs/" + j.sha).then(function (b) { return { text: b64utf8(b.content), sha: j.sha }; });   // files over 1 MB
    });
  }
  // One commit with several files: blobs go into a new tree on top of the branch head.
  function commitFiles(files, message) {
    var head;
    return gh(R + "/git/ref/heads/" + BRANCH).then(function (ref) {
      head = ref.object.sha; return gh(R + "/git/commits/" + head);
    }).then(function (c) {
      return gh(R + "/git/trees", { method: "POST", body: { base_tree: c.tree.sha, tree: files.map(function (f) { return { path: f.path, mode: "100644", type: "blob", content: f.content }; }) } });
    }).then(function (t) {
      return gh(R + "/git/commits", { method: "POST", body: { message: message, tree: t.sha, parents: [head] } });
    }).then(function (nc) {
      return gh(R + "/git/refs/heads/" + BRANCH, { method: "PATCH", body: { sha: nc.sha } }).then(function () { return nc; });
    });
  }

  /* ---------- helpers ---------- */
  function getAt(o, p) { for (var i = 0; i < p.length; i++) { if (o == null) return undefined; o = o[p[i]]; } return o; }
  function setAt(o, p, v) { for (var i = 0; i < p.length - 1; i++) o = o[p[i]]; o[p[p.length - 1]] = v; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function siteUrl(path) { return SITE + path.replace(/(^|\/)index\.html$/, "$1"); }
  function ghBlob(path) { return GH + "/blob/" + BRANCH + "/" + encPath(path); }
  function ghEdit(path) { return GH + "/edit/" + BRANCH + "/" + encPath(path); }
  function has(path) { return S.paths && S.paths.has(path); }
  function size(n) { return n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + " KB" : (n / 1048576).toFixed(1) + " MB"; }
  function rel(iso) {
    var d = new Date(iso), s = (Date.now() - d) / 1000;
    if (s < 60) return "just now"; if (s < 3600) return Math.floor(s / 60) + "m ago"; if (s < 86400) return Math.floor(s / 3600) + "h ago";
    if (s < 86400 * 7) return Math.floor(s / 86400) + "d ago";
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
  }
  function timeTag(path) { var t = S.times[path]; return '<time data-p="' + esc(path) + '"' + (t ? ' title="' + esc(new Date(t).toLocaleString()) + '"' : "") + ">" + (t ? rel(t) : "…") + "</time>"; }
  function pragueNow() { return new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Prague", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date()); }
  function dayNum(date) { return +String(date).slice(8, 10); }
  function fmtDate(date) { var d = new Date(date + "T12:00:00"); return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }); }
  function gameId(src) { return String(src || "").replace(/^.*\//, "").replace(/\.html.*$/, ""); }
  function gamesOnDays(json) {
    var m = {};
    (json.days || []).forEach(function (d) {
      (d.games || []).forEach(function (g) { var id = gameId(g.src); if (id) m[id] = { date: d.date, card: g }; });
      if (typeof d.game === "string" && d.game) m[d.game] = m[d.game] || { date: d.date, card: null };
    });
    return m;
  }
  function parseG(html) {   // the games hub's list: "id": ["emoji", "Title", key, suffix, "Place", ...]
    var G = {}, re = /"([a-z0-9-]+)":\s*\["([^"]*)",\s*"([^"]*)",\s*"[^"]*",\s*"[^"]*",\s*"([^"]*)"/g, m;
    while ((m = re.exec(html || ""))) G[m[1]] = { emoji: m[2], title: m[3], place: m[4] };
    return G;
  }
  function placeName(json, id) { var p = (json.places || []).filter(function (x) { return x.id === id; })[0]; return p ? p.flag + " " + p.name : id || ""; }
  function confirmBox(title, html, okLabel, danger) {
    return new Promise(function (res) {
      var d = document.createElement("dialog");
      d.innerHTML = "<h3>" + esc(title) + "</h3><div>" + html + '</div><div class="actions"><button data-v="0">Cancel</button><button data-v="1" class="' + (danger ? "berry" : "primary") + '">' + esc(okLabel) + "</button></div>";
      document.body.appendChild(d);
      d.addEventListener("click", function (e) { var b = e.target.closest("button[data-v]"); if (b) { d.close(); res(b.dataset.v === "1"); } });
      d.addEventListener("cancel", function () { res(false); });
      d.addEventListener("close", function () { setTimeout(function () { d.remove(); }, 0); });
      d.showModal();
    });
  }

  /* ---------- sign in ---------- */
  function showSignIn(msg) {
    $("#signout").hidden = true; $("#refresh").hidden = true;
    app.innerHTML =
      '<div class="signin card"><h1>Hi, this is Teeny</h1>' +
      '<p class="muted">Teeny edits tinyschemes.com by saving straight to your GitHub repo. It needs a GitHub token that can only touch <b>' + OWNER + "/" + REPO + "</b>. You do this once on each device.</p>" +
      "<ol><li><a href=\"" + TOKEN_URL + '" target="_blank" rel="noopener">Open GitHub\'s new token page</a> (you may need to sign in with your passkey).</li>' +
      "<li>Under <b>Repository access</b>, choose <b>Only select repositories</b> → <b>" + REPO + "</b>.</li>" +
      "<li>Under <b>Permissions → Repository</b>, set <b>Contents</b> to <b>Read and write</b>.</li>" +
      "<li>Click <b>Generate token</b>, copy it, and paste it here.</li></ol>" +
      (msg ? '<p class="err">' + esc(msg) + "</p>" : "") +
      '<form id="tokform"><input id="tok" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_…" required>' +
      '<button class="primary" type="submit">Sign in</button></form>' +
      '<p class="muted small">The token is stored only in this browser. “Sign out” deletes it, and you can revoke it any time in GitHub settings.</p></div>';
    $("#tokform").addEventListener("submit", function (e) {
      e.preventDefault();
      token = $("#tok").value.trim(); if (!token) return;
      gh(R).then(function () { store("teeny.token", token); load(); })
        .catch(function (err) { token = ""; showSignIn(err.status === 401 ? "GitHub didn't accept that token." : err.status === 404 ? "That token can't see " + OWNER + "/" + REPO + ". Check the repository access setting." : "Couldn't reach GitHub: " + err.message); });
    });
  }

  /* ---------- load ---------- */
  function load() {
    $("#signout").hidden = !!TEST; $("#refresh").hidden = false;
    app.innerHTML = '<p class="loading">Loading from GitHub…</p>';
    return Promise.all([
      gh(R + "/git/trees/" + BRANCH + "?recursive=1"),
      getFile(TRIP + "trip.json"),
      getFile(TRIP + "trip-preview.json"),
      getFile(TRIP + "games/index.html").catch(function () { return { text: "" }; }),
      gh(R + "/commits?sha=" + BRANCH + "&per_page=8").catch(function () { return []; })
    ]).then(function (r) {
      S.files = r[0].tree.filter(function (x) { return x.type === "blob"; });
      S.paths = new Set(S.files.map(function (f) { return f.path; }));
      S.live = { json: JSON.parse(r[1].text), sha: r[1].sha };
      S.prev = { json: JSON.parse(r[2].text), sha: r[2].sha };
      S.G = parseG(r[3].text);
      S.commits = r[4];
      render();
      loadTimes();
    }).catch(function (err) {
      if (err.status === 401) { store("teeny.token", null); token = ""; showSignIn("Your token expired or was revoked. Make a new one."); }
      else app.innerHTML = '<div class="card signin"><h1>Couldn\'t load</h1><p>' + esc(err.message) + '</p><button class="primary" id="retry">Try again</button></div>', $("#retry").onclick = load;
    });
  }

  // Last-modified time of each file, from git history (GraphQL, many paths per query).
  function loadTimes() {
    var paths = S.files.map(function (f) { return f.path; }).filter(function (p) {
      return !/^christmasiest\/photos\//.test(p) && !/^christmasiest\/d(-preview)?\/dec\d+\//.test(p);
    });
    paths.push(TRIP + "photos");
    var batches = [];
    for (var i = 0; i < paths.length; i += 60) batches.push(paths.slice(i, i + 60));
    var run = function (k) {
      if (k >= batches.length) return Promise.resolve();
      var b = batches[k];
      var q = "query{repository(owner:" + JSON.stringify(OWNER) + ",name:" + JSON.stringify(REPO) + "){object(expression:" + JSON.stringify(BRANCH) + "){...on Commit{" +
        b.map(function (p, j) { return "f" + j + ":history(first:1,path:" + JSON.stringify(p) + "){nodes{committedDate}}"; }).join(" ") + "}}}}";
      return gh("/graphql", { method: "POST", body: { query: q } }).then(function (res) {
        var o = res && res.data && res.data.repository && res.data.repository.object;
        if (o) b.forEach(function (p, j) { var n = o["f" + j] && o["f" + j].nodes[0]; if (n) S.times[p] = n.committedDate; });
        paintTimes();
        return run(k + 1);
      });
    };
    run(0).then(function () {
      var g = $("#games-sec"); if (g) g.outerHTML = gamesSec();
      sizeMinis();
    }).catch(function () { paintTimes(); });
  }
  function paintTimes() {
    document.querySelectorAll("time[data-p]").forEach(function (el) {
      var t = S.times[el.dataset.p]; if (t) { el.textContent = rel(t); el.title = new Date(t).toLocaleString(); } else if (el.textContent === "…") el.textContent = "";
    });
  }

  /* ---------- dashboard ---------- */
  function tripDiff(live, prev) {
    var L = {}, out = { added: [], changed: [], removed: [], newGames: [], other: [] };
    (live.days || []).forEach(function (d) { L[d.date] = d; });
    (prev.days || []).forEach(function (d) {
      if (!L[d.date]) out.added.push(d); else if (JSON.stringify(L[d.date]) !== JSON.stringify(d)) out.changed.push(d);
      delete L[d.date];
    });
    Object.keys(L).forEach(function (k) { out.removed.push(L[k]); });
    var lg = gamesOnDays(live), pg = gamesOnDays(prev);
    Object.keys(pg).forEach(function (id) { if (!lg[id]) out.newGames.push(id); });
    Object.keys(prev).forEach(function (k) { if (["days", "version", "updated", "updatedAt"].indexOf(k) < 0 && JSON.stringify(prev[k]) !== JSON.stringify(live[k])) out.other.push(k); });
    out.any = out.added.length + out.changed.length + out.removed.length + out.other.length > 0;
    return out;
  }
  function diffList(df) {
    var li = [];
    df.added.forEach(function (d) { li.push("<li><b>New day:</b> " + fmtDate(d.date) + " · " + esc(d.title) + "</li>"); });
    df.changed.forEach(function (d) { li.push("<li><b>Changed:</b> " + fmtDate(d.date) + " · " + esc(d.title) + "</li>"); });
    df.removed.forEach(function (d) { li.push("<li><b>Removed:</b> " + fmtDate(d.date) + " · " + esc(d.title) + "</li>"); });
    df.newGames.forEach(function (id) { li.push("<li><b>New game:</b> " + esc((S.G[id] && S.G[id].title) || id) + "</li>"); });
    if (df.other.length) li.push("<li><b>Also changed:</b> " + esc(df.other.join(", ")) + "</li>");
    return "<ul>" + li.join("") + "</ul>";
  }

  function render() {
    var L = S.live.json, P = S.prev.json, df = tripDiff(L, P);
    app.innerHTML =
      '<section class="card status">' +
        '<div class="head"><h2>' + esc(P.title || "Christmasiest") + '</h2>' + (df.any ? '<span class="pill stage">Staging is ahead of live</span>' : '<span class="pill live">Staging matches live</span>') + "</div>" +
        '<div class="vers">' +
          '<div class="ver"><b>Live</b><div class="v">v' + esc(L.version) + '</div><div class="muted small">' + esc(L.updated || "") + ' Prague time</div><a href="' + SITE + TRIP + '" target="_blank" rel="noopener">Open live ↗</a></div>' +
          '<div class="ver"><b>Staging</b><div class="v">v' + esc(P.version) + '</div><div class="muted small">' + esc(P.updated || "") + ' Prague time</div><a href="' + SITE + TRIP + 'preview.html" target="_blank" rel="noopener">Open staging ↗</a></div>' +
        "</div>" +
        (df.any ? '<div class="diff"><b>Waiting to go live:</b>' + diffList(df) + "</div>" : "") +
        '<div class="actions"><button class="primary" data-act="edit">✏️ Edit staging</button><button class="berry" data-act="promote"' + (df.any ? "" : " disabled") + '>🚀 Promote to live</button></div>' +
      "</section>" +
      activitySec() + sitesSec() + gamesSec() + daysSec() + photosSec() + filesSec();
    sizeMinis();
  }

  function activitySec() {
    if (!S.commits.length) return "";
    return '<section><h2>Recent changes</h2><div class="card activity">' + S.commits.map(function (c) {
      var m = c.commit.message.split("\n")[0];
      return '<div class="act"><a class="m" href="' + esc(c.html_url) + '" target="_blank" rel="noopener" title="' + esc(m) + '">' + esc(m) + '</a><span class="muted small">' + rel(c.commit.committer.date) + "</span></div>";
    }).join("") + "</div></section>";
  }

  function mini(url) { return '<div class="mini"><iframe src="' + esc(url) + '" loading="lazy" tabindex="-1" scrolling="no" sandbox="allow-scripts allow-same-origin" aria-hidden="true"></iframe></div>'; }
  function sizeMinis() {
    document.querySelectorAll(".mini").forEach(function (m) {
      var f = m.querySelector("iframe"); if (!f) return;
      var fit = function () { var w = m.clientWidth, h = m.clientHeight; if (!w) return; var s = Math.max(w / 390, h / 640); f.style.transform = "scale(" + s + ")"; };
      fit(); if (window.ResizeObserver && !m._ro) { m._ro = new ResizeObserver(fit); m._ro.observe(m); }
    });
  }
  function sitesSec() {
    var list = [
      ["Home", "index.html"], ["Christmasiest (live)", TRIP + "index.html"], ["Christmasiest (staging)", TRIP + "preview.html"],
      ["Games hub", TRIP + "games/index.html"], ["Songzy", "songzy/index.html"]
    ].filter(function (x) { return has(x[1]); });
    return '<section><h2>Pages <span class="n">' + list.length + '</span></h2><p class="hint">Live miniatures of each page. Tap one to open it.</p><div class="sites">' + list.map(function (x) {
      return '<a class="site card" href="' + esc(siteUrl(x[1])) + '" target="_blank" rel="noopener">' + mini(siteUrl(x[1])) +
        '<div><div class="t">' + esc(x[0]) + '</div><div class="u">/' + esc(siteUrl(x[1]).slice(SITE.length)) + '</div><div class="muted small">' + timeTag(x[1]) + "</div></div></a>";
    }).join("") + "</div></section>";
  }

  function gamesSec() {
    var dir = TRIP + "staging/", lg = gamesOnDays(S.live.json), pg = gamesOnDays(S.prev.json);
    var ids = S.files.filter(function (f) { return f.path.indexOf(dir) === 0 && /^[^/]+\.html$/.test(f.path.slice(dir.length)); }).map(function (f) { return f.path.slice(dir.length, -5); });
    ids.sort(function (a, b) {
      var ta = S.times[dir + a + ".html"] || "", tb = S.times[dir + b + ".html"] || "";
      return ta !== tb ? (tb > ta ? 1 : -1) : a.localeCompare(b);
    });
    return '<section id="games-sec"><h2>Games <span class="n">' + ids.length + '</span></h2><p class="hint">Every game file in <code>christmasiest/staging/</code>, most recently changed first.</p><div class="games">' + ids.map(function (id) {
      var path = dir + id + ".html", meta = S.G[id] || {}, onP = pg[id], onL = lg[id], card = (onP && onP.card) || (onL && onL.card) || {};
      var title = card.title || meta.title || id.replace(/-/g, " "), emoji = card.emoji || meta.emoji || "🎮";
      var status = onL ? '<span class="pill live">Live · ' + fmtDate(onL.date) + "</span>" : onP ? '<span class="pill stage">Staging · ' + fmtDate(onP.date) + "</span>" : '<span class="pill">Not on a day yet</span>';
      var thumb = card.photo ? '<img src="' + esc(SITE + TRIP + card.photo) + '" loading="lazy" alt="">' : mini(SITE + path + "?embed=1");
      return '<div class="card game"><div class="thumb">' + thumb + '<span class="emo">' + esc(emoji) + "</span></div>" +
        '<div class="body"><div class="name">' + esc(title) + "</div>" +
        '<div class="meta">' + status + (meta.place ? "<span>" + esc(meta.place) + "</span>" : "") + "<span>" + timeTag(path) + "</span></div>" +
        '<div class="links"><a href="' + esc(SITE + path) + '" target="_blank" rel="noopener">▶ Play</a><a href="' + esc(ghBlob(path)) + '" target="_blank" rel="noopener">Code</a><a href="' + esc(ghEdit(path)) + '" target="_blank" rel="noopener">Edit code</a></div></div></div>';
    }).join("") + "</div></section>";
  }

  function daysSec() {
    var L = {}; (S.live.json.days || []).forEach(function (d) { L[d.date] = d; });
    var days = (S.prev.json.days || []).slice().reverse();
    return '<section><h2>Days <span class="n">' + days.length + '</span></h2><p class="hint">From staging, newest first, with each day\'s share card.</p><div class="days">' + days.map(function (d) {
      var n = dayNum(d.date), live = L[d.date];
      var img = has(TRIP + "d/dec" + n + ".jpg") && live ? TRIP + "d/dec" + n + ".jpg" : has(TRIP + "d-preview/dec" + n + ".jpg") ? TRIP + "d-preview/dec" + n + ".jpg" : "";
      var st = !live ? '<span class="pill stage">Staging only</span>' : JSON.stringify(live) !== JSON.stringify(d) ? '<span class="pill changed">Edited in staging</span>' : '<span class="pill live">Live</span>';
      var games = (d.games || []).map(function (g) { return g.emoji || "🎮"; }).join(" ");
      return '<div class="card day">' + (img ? '<a href="' + esc(SITE + img) + '" target="_blank" rel="noopener"><img src="' + esc(SITE + img) + '" loading="lazy" alt=""></a>' : '<div class="mini" style="aspect-ratio:1200/630"></div>') +
        '<div><div class="dt">' + fmtDate(d.date) + " · " + esc(placeName(S.prev.json, d.place)) + "</div>" +
        '<div class="ti">' + esc(d.title) + "</div>" +
        '<div class="dmeta">' + st + '<span class="muted">' + (d.photos || []).length + " photos" + (games ? " · " + games : "") + "</span></div>" +
        '<div class="links"><a href="#" data-act="edit" data-day="dec' + n + '">✏️ Edit</a>' +
        (live ? '<a href="' + SITE + TRIP + "#dec" + n + '" target="_blank" rel="noopener">Live ↗</a>' : "") +
        '<a href="' + SITE + TRIP + "preview.html#dec" + n + '" target="_blank" rel="noopener">Staging ↗</a>' +
        (live && has(TRIP + "d/dec" + n + "/index.html") ? '<a href="' + SITE + TRIP + "d/dec" + n + '/" target="_blank" rel="noopener">Share page ↗</a>' : "") +
        "</div></div></div>";
    }).join("") + "</div></section>";
  }

  function photosSec() {
    var days = (S.prev.json.days || []).filter(function (d) { return (d.photos || []).length; }).reverse();
    var total = days.reduce(function (a, d) { return a + d.photos.length; }, 0);
    var all = S.files.filter(function (f) { return /^christmasiest\/photos\/[^/]+$/.test(f.path); }).length;
    return '<section><h2>Photos <span class="n">' + total + " on days · " + all + ' files</span></h2><details class="photos"><summary>Show photos by day · folder updated ' + timeTag(TRIP + "photos") + '</summary><div class="pgrid">' +
      days.map(function (d) {
        return "<h4>" + fmtDate(d.date) + " · " + esc(d.title) + "</h4>" + d.photos.map(function (p) {
          return '<a href="' + esc(SITE + TRIP + p.src) + '" target="_blank" rel="noopener" title="' + esc(p.caption || "") + '"><img src="' + esc(SITE + TRIP + (p.thumb || p.src)) + '" loading="lazy" alt="' + esc(p.caption || "") + '"></a>';
        }).join("");
      }).join("") + "</div></details></section>";
  }

  var ICON = { html: "🌐", js: "📜", css: "🎨", json: "🧾", py: "🐍", sh: "⚙️", ttf: "🔤", webmanifest: "📱", ico: "⭐", md: "📝", txt: "📝" };
  function filesSec() {
    return '<section id="files-sec"><h2>All files <span class="n">' + S.files.length + '</span></h2><input class="filter" id="ffilter" type="search" placeholder="Filter files (e.g. staging, .json, dec12)" value="' + esc(S.fileQ) + '"><div id="flist">' + fileRows() + "</div></section>";
  }
  function fileRows() {
    var q = S.fileQ.toLowerCase();
    var list = S.files.filter(function (f) { return !q || f.path.toLowerCase().indexOf(q) >= 0; });
    var shown = list.slice(0, S.fileLimit);
    return '<div class="card files">' + (shown.length ? shown.map(function (f) {
      var ext = (f.path.match(/\.([a-z0-9]+)$/i) || [, ""])[1].toLowerCase(), img = /^(png|jpe?g|gif|webp|svg)$/.test(ext);
      var ic = img ? '<img src="' + esc(SITE + f.path) + '" loading="lazy" alt="">' : ICON[ext] || "📄";
      var t = S.times[f.path];
      return '<div class="file"><div class="ic">' + ic + '</div><div class="p"><a href="' + esc(siteUrl(f.path)) + '" target="_blank" rel="noopener">' + esc(f.path) + '</a><div class="links" style="margin:2px 0 0;font-size:12px"><a href="' + esc(ghBlob(f.path)) + '" target="_blank" rel="noopener">GitHub</a>' + (img ? "" : '<a href="' + esc(ghEdit(f.path)) + '" target="_blank" rel="noopener">Edit code</a>') + "</div></div>" +
        '<div class="r">' + size(f.size || 0) + "<br>" + (t ? '<time title="' + esc(new Date(t).toLocaleString()) + '">' + rel(t) + "</time>" : "") + "</div></div>";
    }).join("") : '<div class="file"><div></div><div class="muted">No files match.</div></div>') + "</div>" +
      (list.length > shown.length ? '<div class="more"><button data-act="more">Show more (' + (list.length - shown.length) + " left)</button></div>" : "");
  }

  /* ---------- editor ---------- */
  // Runs inside the sandboxed preview frame (no access to Teeny or its token). Serves the draft JSON to the page and makes matching text editable.
  function editorShim() {
    var DRAFT = window.__TEENY_DRAFT;
    function mk() { var m = {}; return { getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; }, clear: function () { m = {}; }, key: function (i) { return Object.keys(m)[i] || null; }, get length() { return Object.keys(m).length; } }; }
    ["localStorage", "sessionStorage"].forEach(function (n) { try { window[n].getItem("x"); } catch (e) { try { Object.defineProperty(window, n, { value: mk(), configurable: true }); } catch (e2) {} } });
    var of = window.fetch.bind(window);
    window.fetch = function (u, o) {
      var s = typeof u === "string" ? u : (u && u.url) || String(u);
      if (/trip-preview\.json/.test(s)) return Promise.resolve(new Response(JSON.stringify(DRAFT), { status: 200, headers: { "Content-Type": "application/json" } }));
      return of(u, o);
    };
    try { history.replaceState = history.pushState = function () {}; } catch (e) {}
    // The preview runs in a sandbox, so images the page draws into canvas/WebGL must be fetched with CORS (GitHub Pages allows it).
    try { var OI = window.Image; window.Image = function (w, h) { var i = new OI(w, h); i.crossOrigin = "anonymous"; return i; }; window.Image.prototype = OI.prototype; } catch (e) {}

    var SKIPK = { src: 1, thumb: 1, photo: 1, share: 1, date: 1, place: 1, id: 1, game: 1, flag: 1, since: 1, dates: 1, version: 1, updated: 1, emoji: 1 };
    var idx = new Map();
    function norm(s) { return String(s).replace(/\s+/g, " ").trim(); }
    function add(k, v) { if (!k || k.length < 3) return; var a = idx.get(k); if (!a) idx.set(k, (a = [])); a.push(v); }
    (function walk(o, path) {
      if (typeof o === "string") {
        if (SKIPK[path[path.length - 1]]) return;
        if (/^(https?:|photos\/|staging\/|d\/)/.test(o) || /\.(jpe?g|png|webp|gif|html|json|svg)(\?|#|$)/i.test(o)) return;
        add(norm(o), { path: path });
        var ps = o.split(/\n\s*\n/); if (ps.length > 1) ps.forEach(function (p, i) { add(norm(p), { path: path, para: i }); });
        return;
      }
      if (Array.isArray(o)) o.forEach(function (x, i) { walk(x, path.concat(i)); });
      else if (o && typeof o === "object") Object.keys(o).forEach(function (k) { if (k !== "rail") walk(o[k], path.concat(k)); });
    })(DRAFT, []);

    function get(p) { var o = DRAFT; for (var i = 0; i < p.length; i++) o = o[p[i]]; return o; }
    function set(p, v) { var o = DRAFT; for (var i = 0; i < p.length - 1; i++) o = o[p[i]]; o[p[p.length - 1]] = v; }
    var refs = new WeakMap(), on = false, bound = 0, tm;
    var CE = (function () { var d = document.createElement("div"); try { d.contentEditable = "plaintext-only"; } catch (e) {} return d.contentEditable === "plaintext-only" ? "plaintext-only" : "true"; })();
    var SKIPTAG = { SCRIPT: 1, STYLE: 1, IFRAME: 1, NOSCRIPT: 1, TEMPLATE: 1, CANVAS: 1, INPUT: 1, TEXTAREA: 1, SELECT: 1, OPTION: 1, BUTTON: 1 };
    function scan() {
      if (!document.body) return;
      var all = document.body.getElementsByTagName("*");
      for (var i = 0; i < all.length; i++) {
        var el = all[i];
        if (SKIPTAG[el.tagName] || el.hasAttribute("data-teeny") || el.namespaceURI !== "http://www.w3.org/1999/xhtml") continue;
        var t = el.textContent; if (!t || t.length < 3 || t.length > 8000) continue;
        var nt = norm(t), r = idx.get(nt); if (!r) continue;
        if (el.closest("[data-teeny], .leaflet-container")) continue;
        var deeper = false; for (var c = el.firstElementChild; c; c = c.nextElementSibling) if (norm(c.textContent) === nt) { deeper = true; break; }
        if (deeper) continue;
        el.setAttribute("data-teeny", ""); refs.set(el, r); bound++;
        if (on) el.contentEditable = CE;
      }
    }
    function setMode(v) {
      on = v; document.documentElement.toggleAttribute("data-teeny-on", v);
      document.querySelectorAll("[data-teeny]").forEach(function (el) { if (v) el.contentEditable = CE; else { el.removeAttribute("contenteditable"); el.blur(); } });
    }
    function editableFrom(t) { return on && t && t.closest ? t.closest("[data-teeny]") : null; }
    document.addEventListener("input", function (e) {
      var el = editableFrom(e.target); if (!el) return;
      var val = el.innerText.replace(/\u00a0/g, " ").trim();
      (refs.get(el) || []).forEach(function (ref) {
        var nv = val;
        if (ref.para != null) { var ps = String(get(ref.path)).split(/\n\s*\n/); ps[ref.para] = val; nv = ps.join("\n\n"); }
        set(ref.path, nv);
        parent.postMessage({ teeny: "edit", path: ref.path, value: nv }, "*");
      });
      el.setAttribute("data-teeny-changed", "");
    }, true);
    ["click", "mousedown", "pointerdown", "touchstart"].forEach(function (ev) {
      document.addEventListener(ev, function (e) { if (editableFrom(e.target)) { e.stopPropagation(); if (ev === "click") e.preventDefault(); } }, true);
    });
    document.addEventListener("keydown", function (e) {
      var el = editableFrom(e.target); if (!el) return;
      e.stopPropagation();
      if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); el.blur(); }
    }, true);
    document.addEventListener("paste", function (e) {
      var el = editableFrom(e.target); if (!el || CE === "plaintext-only") return;
      e.preventDefault(); document.execCommand("insertText", false, (e.clipboardData || window.clipboardData).getData("text/plain").replace(/\s*\n\s*/g, " "));
    }, true);
    addEventListener("message", function (e) {
      if (e.source !== parent) return; var d = e.data || {};
      if (d.teeny === "mode") setMode(!!d.on);
      if (d.teeny === "go" && d.hash) { location.hash = d.hash; }
    });
    var st = document.createElement("style");
    st.textContent = "[data-teeny-on] [data-teeny]{outline:2px dashed rgba(192,138,43,.8)!important;outline-offset:2px;border-radius:4px;cursor:text!important;-webkit-user-select:text!important;user-select:text!important}" +
      "[data-teeny-on] [data-teeny]:focus{outline:2px solid #a8322d!important;background:rgba(255,236,190,.35)}" +
      "[data-teeny-changed]{box-shadow:inset 0 -3px 0 rgba(168,50,45,.55)}";
    document.addEventListener("DOMContentLoaded", function () {
      document.head.appendChild(st); scan();
      new MutationObserver(function () { clearTimeout(tm); tm = setTimeout(scan, 250); }).observe(document.body, { childList: true, subtree: true });
    });
    addEventListener("load", function () { setTimeout(function () { scan(); parent.postMessage({ teeny: "ready", bound: bound }, "*"); }, 600); });
  }

  var ED = null;
  function openEditor(hash) {
    var shell = document.createElement("div");
    shell.className = "editor";
    shell.innerHTML =
      '<div class="ebar"><button data-ed="close">← Done</button><span class="title">Staging</span>' +
      '<span class="toggle"><button data-ed="view">👀 Browse</button><button data-ed="edit" class="on">✏️ Edit text</button></span>' +
      '<span class="grow"></span><span class="count">Loading…</span>' +
      '<button data-ed="discard" hidden>Discard</button><button class="primary" data-ed="save" disabled>Save to staging</button></div>' +
      '<div class="eframe"></div>' +
      '<div class="ehelp">In <b>Edit text</b>, tap any outlined text to change it. Switch to <b>Browse</b> to open days, menus and games like normal. Saving updates staging only; Promote makes it live.</div>';
    document.body.appendChild(shell);
    document.body.style.overflow = "hidden";
    try { history.pushState({ teenyEditor: 1 }, ""); } catch (e) {}
    ED = { shell: shell, edits: new Map(), hash: hash || "", mode: true };
    shell.addEventListener("click", edClick);
    loadEditorFrame();
  }
  function loadEditorFrame() {
    var shell = ED.shell;
    $(".count", shell).textContent = "Loading…";
    Promise.all([getFile(TRIP + "trip-preview.json"), getFile(TRIP + "preview.html")]).then(function (r) {
      ED.base = JSON.parse(r[0].text); ED.sha = r[0].sha; ED.draft = clone(ED.base); ED.edits = new Map();
      var data = JSON.stringify(ED.draft).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
      var inject = '<base href="' + SITE + TRIP + '"><script>window.__TEENY_DRAFT=' + data + ";<\/script><script>(" + editorShim.toString() + ")();<\/script>";
      var html = r[1].text.replace(/<head[^>]*>/i, function (m) { return m + inject; });
      if (TEST && TEST.rewriteHtml) html = TEST.rewriteHtml(html);
      if (ED.hash) html = html.replace(/<\/body>/i, "<script>location.hash=" + JSON.stringify(ED.hash) + ";<\/script></body>");
      var f = document.createElement("iframe");
      f.setAttribute("sandbox", "allow-scripts allow-popups allow-forms allow-modals allow-popups-to-escape-sandbox");
      f.title = "Staging preview";
      f.srcdoc = html;
      var box = $(".eframe", shell); box.innerHTML = ""; box.appendChild(f);
      ED.frame = f;
      updateCount();
    }).catch(function (err) { toast("Couldn't open the editor: " + err.message, true); closeEditor(true); });
  }
  function updateCount() {
    if (!ED) return;
    var n = ED.edits.size, c = $(".count", ED.shell);
    c.textContent = n ? n + " unsaved change" + (n === 1 ? "" : "s") : ED.ready != null ? ED.ready + " editable bits" : "";
    c.classList.toggle("dirty", n > 0);
    $('[data-ed="save"]', ED.shell).disabled = !n;
    $('[data-ed="discard"]', ED.shell).hidden = !n;
  }
  addEventListener("message", function (e) {
    if (!ED || !ED.frame || e.source !== ED.frame.contentWindow) return;
    var d = e.data || {};
    if (d.teeny === "ready") { ED.ready = d.bound; ED.frame.contentWindow.postMessage({ teeny: "mode", on: ED.mode }, "*"); updateCount(); }
    if (d.teeny === "edit" && Array.isArray(d.path)) {
      var k = JSON.stringify(d.path), from = getAt(ED.base, d.path);
      if (typeof from !== "string") return;
      setAt(ED.draft, d.path, d.value);
      if (d.value === from) ED.edits.delete(k); else ED.edits.set(k, { path: d.path, from: from, to: d.value });
      updateCount();
    }
  });
  function edClick(e) {
    var b = e.target.closest("[data-ed]"); if (!b) return;
    var a = b.dataset.ed;
    if (a === "view" || a === "edit") {
      ED.mode = a === "edit";
      $('[data-ed="view"]', ED.shell).classList.toggle("on", !ED.mode); $('[data-ed="edit"]', ED.shell).classList.toggle("on", ED.mode);
      if (ED.frame) ED.frame.contentWindow.postMessage({ teeny: "mode", on: ED.mode }, "*");
    }
    if (a === "close") closeEditor();
    if (a === "discard") confirmBox("Discard changes?", "<p>Your " + ED.edits.size + " unsaved change(s) will be lost.</p>", "Discard", true).then(function (ok) { if (ok) { ED.ready = null; loadEditorFrame(); } });
    if (a === "save") saveStaging(b);
  }
  function closeEditor(force, fromPop) {
    if (!ED) return;
    if (!force && ED.edits.size) {
      return confirmBox("Leave without saving?", "<p>You have " + ED.edits.size + " unsaved change(s).</p>", "Leave", true).then(function (ok) {
        if (ok) closeEditor(true, fromPop); else if (fromPop) { try { history.pushState({ teenyEditor: 1 }, ""); } catch (e) {} }
      });
    }
    ED.shell.remove(); ED = null; document.body.style.overflow = "";
    if (!fromPop) { try { if (history.state && history.state.teenyEditor) history.back(); } catch (e) {} }
  }
  addEventListener("popstate", function () { if (ED) closeEditor(false, true); });

  function stagingVersion(liveVer, cur) {   // same rule as staging_bump.py: <live version>.<staging build>
    cur = String(cur || ""); var base = "", n = 0;
    if (cur.split(".").length === 3) { var i = cur.lastIndexOf("."); base = cur.slice(0, i); n = parseInt(cur.slice(i + 1), 10) || 0; }
    n = base === liveVer ? n + 1 : 1;
    return liveVer + "." + (n < 10 ? "0" : "") + n;
  }
  function stampPage(html, ver) { return html.replace(/var PAGE_VER = "[^"]*";/, 'var PAGE_VER = "' + ver + '";'); }

  function saveStaging(btn) {
    if (!ED || !ED.edits.size) return;
    btn.disabled = true; btn.textContent = "Saving…";
    var edits = Array.from(ED.edits.values());
    Promise.all([getFile(TRIP + "trip-preview.json"), getFile(TRIP + "trip.json"), getFile(TRIP + "preview.html")]).then(function (r) {
      var json = JSON.parse(r[0].text), live = JSON.parse(r[1].text), conflicts = [];
      edits.forEach(function (ed) { var cur = getAt(json, ed.path); if (cur !== ed.from && cur !== ed.to) conflicts.push(ed); });
      var go = conflicts.length ? confirmBox("Staging changed elsewhere", "<p>" + conflicts.length + " of the bits you edited were also changed since you opened the editor (maybe from your laptop). Keep your versions?</p><ul>" +
        conflicts.map(function (c) { return "<li>" + esc(String(getAt(json, c.path)).slice(0, 80)) + "</li>"; }).join("") + "</ul>", "Use mine", true) : Promise.resolve(true);
      return go.then(function (ok) {
        if (!ok) throw new Error("cancelled");
        edits.forEach(function (ed) { if (getAt(json, ed.path) !== undefined) setAt(json, ed.path, ed.to); });
        json.version = stagingVersion(String(live.version), json.version);
        json.updated = pragueNow(); if ("updatedAt" in json) json.updatedAt = new Date().toISOString().replace(/\.\d+Z$/, "Z");
        var n = edits.length;
        return commitFiles([
          { path: TRIP + "trip-preview.json", content: JSON.stringify(json, null, 2) },
          { path: TRIP + "preview.html", content: stampPage(r[2].text, json.version) }
        ], "Teeny: edit staging text (" + n + " change" + (n === 1 ? "" : "s") + "), staging v" + json.version + " [teeny]").then(function () { return json; });
      });
    }).then(function (json) {
      toast("Saved to staging · v" + json.version);
      S.prev.json = json;
      ED.base = clone(json); ED.edits = new Map(); updateCount();
      btn.textContent = "Save to staging";
      setTimeout(function () { if (!ED) load(); }, 0);
    }).catch(function (err) {
      btn.disabled = false; btn.textContent = "Save to staging";
      if (err.message !== "cancelled") toast("Save failed: " + err.message, true);
    });
  }

  function promote(btn) {
    btn.disabled = true;
    Promise.all([getFile(TRIP + "trip.json"), getFile(TRIP + "trip-preview.json"), getFile(TRIP + "preview.html")]).then(function (r) {
      var live = JSON.parse(r[0].text), prev = JSON.parse(r[1].text), df = tripDiff(live, prev);
      var n = Math.round(parseFloat(live.version) * 100) + 1, ver = (n / 100).toFixed(2);
      if (!df.any) { toast("Staging already matches live."); return; }
      return confirmBox("Promote staging to live?", "<p>Live goes from <b>v" + esc(live.version) + "</b> to <b>v" + ver + "</b>, with:</p>" + diffList(df) +
        '<p class="muted small">Share cards for the days rebuild automatically a minute or two later.</p>', "Promote", true).then(function (ok) {
        if (!ok) return;
        var out = clone(prev); out.version = ver; out.updated = pragueNow(); if ("updatedAt" in live || "updatedAt" in out) out.updatedAt = new Date().toISOString().replace(/\.\d+Z$/, "Z");
        var page = r[2].text   // same edits as promote_html.sh
          .replace(/trip-preview\.json/g, "trip.json").replace("PREVIEW · ", "").replace("· Staging v", "· v")
          .replace("manifest-preview.webmanifest", "manifest.webmanifest").replace('web-app-title" content="Staging"', 'web-app-title" content="Christmasiest"');
        return commitFiles([
          { path: TRIP + "trip.json", content: JSON.stringify(out, null, 2) },
          { path: TRIP + "index.html", content: stampPage(page, ver) }
        ], "Teeny: promote staging v" + prev.version + " to live v" + ver + " [teeny]").then(function () {
          toast("Live is now v" + ver + ". GitHub Pages updates in about a minute.");
          return load();
        });
      });
    }).catch(function (err) { toast("Promote failed: " + err.message, true); }).then(function () { if (btn.isConnected) btn.disabled = false; });
  }

  /* ---------- events ---------- */
  app.addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]"); if (!b) return;
    var a = b.dataset.act;
    if (a === "edit") { e.preventDefault(); openEditor(b.dataset.day); }
    if (a === "promote") promote(b);
    if (a === "more") { S.fileLimit += 200; $("#flist").innerHTML = fileRows(); }
  });
  app.addEventListener("input", function (e) {
    if (e.target.id === "ffilter") { S.fileQ = e.target.value; S.fileLimit = 120; $("#flist").innerHTML = fileRows(); }
  });
  $("#refresh").addEventListener("click", function () { S.times = {}; load(); });
  $("#signout").addEventListener("click", function () {
    confirmBox("Sign out?", "<p>This deletes the token from this browser. You can also revoke it in GitHub settings.</p>", "Sign out", true).then(function (ok) {
      if (ok) { store("teeny.token", null); token = ""; showSignIn(); }
    });
  });

  if (token) load(); else showSignIn();
})();
