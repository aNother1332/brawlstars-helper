import { createHeroSearch } from './hero-search.js?v=20261129-initials';

async function loadDraft() {
  const embedded = document.documentElement.dataset.embed === "true";
  const catalogRequest = fetch("../data/catalog.json?v=20261123-rank2")
    .then(response => response.ok ? response.json() : null)
    .catch(() => null);
  const response = await fetch("./model.json?v=20261128");
  if (!response.ok) throw new Error("HTTP " + response.status);
  const [model,catalog] = await Promise.all([response.json(),catalogRequest]);
  const portraits = new Map((catalog?.heroes || []).filter(hero => hero.image.startsWith("assets/"))
    .map(hero => [hero.en.toUpperCase(),"../" + hero.image]));
  const engine = draftEngine(model);
  const element = id => document.getElementById(id);
  const zh = hero => model.heroesZh[hero];
  const modeLabels = {gemGrab:"宝石争霸", brawlBall:"乱斗足球", heist:"金库攻防", bounty:"赏金猎人", hotZone:"热区争夺", knockout:"乱斗淘汰赛"};
  const roles = {
    Artillery:["投弹手","#ffbf73"], Assassin:["刺客","#f19be7"], Controller:["控制","#97adff"],
    "Damage Dealer":["伤害输出","#ff9a89"], Marksman:["射手","#7be0e6"], Support:["辅助","#a2de95"], Tank:["坦克","#d3b7ff"],
  };
  const searchHeroes = createHeroSearch(engine.heroes,zh);
  const teamName = {mine:"我方", enemy:"敌方"};
  const other = side => side === "mine" ? "enemy" : "mine";
  const number = value => value.toLocaleString("zh-CN");
  const names = heroes => heroes.map(zh).join("、");
  const filled = items => items.filter(Boolean);
  const queue = [];
  const poolKey = "wilderness-bp-hero-pool-v1";
  const teams = ["mine","enemy"];
  const params = new URLSearchParams(location.search);
  const requestedMap = params.get("map");
  const hasMap = Object.hasOwn(model.maps, requestedMap);
  if (embedded && !hasMap) throw new Error("Map not in the model snapshot");
  const defaultMap = hasMap ? requestedMap : "Dueling Beetles";
  const blank = () => Array(3).fill(null);
  const defaultDraft = (map, first) => ({
    map, first, bans:{mine:blank(), enemy:blank()}, picks:{mine:blank(), enemy:blank()},
    slot:{phase:"bans", side:"mine", index:0}, startedPicks:false,
  });
  let state = defaultDraft(defaultMap, "mine");
  let currentMap = state.map;
  let mapEngine = engine.onMap(currentMap);
  let editingPool = false;
  let heroPool = new Set(engine.heroes);
  try {
    const saved = JSON.parse(localStorage.getItem(poolKey));
    if (Array.isArray(saved)) heroPool = new Set(saved.filter(hero => engine.heroes.includes(hero)));
  } catch {}

  function node(tag, text, className) {
    const result = document.createElement(tag);
    if (text !== undefined) result.textContent = text;
    if (className) result.className = className;
    return result;
  }

  function addPortrait(container, hero) {
    const src = portraits.get(hero);
    if (!src) return;
    const image = node("img", undefined, "draft-portrait");
    image.src = src;
    image.alt = "";
    image.loading = "lazy";
    image.addEventListener("error", () => image.remove(), {once:true});
    container.prepend(image);
  }

  for (const [mode, label] of Object.entries(modeLabels)) {
    const group = node("optgroup");
    group.label = label;
    const maps = Object.keys(model.maps).filter(map => model.maps[map] === mode)
      .sort((a,b) => model.mapsZh[a].localeCompare(model.mapsZh[b], "zh-CN"));
    for (const map of maps) group.append(new Option(model.mapsZh[map] + " · " + map, map));
    element("map").append(group);
  }
  for (const [role, [label]] of Object.entries(roles)) element("role").append(new Option(label, role));
  element("sample").textContent = number(model.sets) + " 组对局";
  element("sample-date").textContent = model.since.replaceAll("-", ".") + " 起 · " + model.days + " 天";

  const slot = (phase, side, index) => ({phase, side, index});
  const banOrder = teams.flatMap(side => [0,1,2].map(index => slot("bans",side,index)));
  function pickOrder() {
    const first = state.first;
    const second = other(first);
    return [[first,0],[second,0],[second,1],[first,1],[first,2],[second,2]].map(([side,index]) => slot("picks",side,index));
  }
  const same = (a,b) => a && b && a.phase === b.phase && a.side === b.side && a.index === b.index;
  const get = ({phase,side,index}) => state[phase][side][index];
  const allBans = () => teams.flatMap(side => filled(state.bans[side]));
  const allPicks = () => teams.flatMap(side => filled(state.picks[side]));
  const blocked = () => new Set([...allBans(), ...allPicks()]);
  const poolFor = side => side === "mine" && heroPool.size < engine.heroes.length ? heroPool : null;
  const firstEmpty = order => order.find(item => !get(item)) || null;

  function change(update) {
    queue.push(structuredClone(state));
    if (queue.length > 100) queue.shift();
    update();
    render();
  }

  function canPlace(hero) {
    if (!state.slot || get(state.slot) === hero) return false;
    if (state.slot.phase === "bans") {
      return !state.bans[state.slot.side].includes(hero) && !allPicks().includes(hero);
    }
    return !blocked().has(hero);
  }

  function place(hero) {
    if (!canPlace(hero)) return;
    change(() => {
      const {phase,side,index} = state.slot;
      state[phase][side][index] = hero;
      if (phase === "picks") state.startedPicks = true;
      const order = phase === "bans" && !state.startedPicks
        ? [...banOrder, ...pickOrder()] : pickOrder();
      state.slot = firstEmpty(order);
      element("search").value = "";
    });
  }

  function stepLabel(item) {
    return teamName[item.side] + (item.phase === "bans" ? "禁用位 " + (item.index+1) : "选人位 " + (item.index+1));
  }

  function renderBoard() {
    const order = pickOrder();
    element("teams").replaceChildren(...teams.map(side => {
      const card = node("article",undefined,"team " + side);
      const heading = node("h3",teamName[side]);
      heading.append(node("small",state.first === side ? "先选" : "后选"));
      card.append(heading);
      for (const [phase, label] of [["bans","禁用"],["picks","选人"]]) {
        const row = node("div",undefined,"slot-row");
        row.append(node("span",label));
        state[phase][side].forEach((hero,index) => {
          const item = slot(phase,side,index);
          const active = same(item,state.slot);
          const button = node("button",undefined,"slot" + (active ? " active" : "") + (hero ? " filled" : ""));
          button.type = "button";
          button.setAttribute("aria-label", stepLabel(item) + (hero ? " · " + zh(hero) + " · 清空" : " · 空"));
          button.setAttribute("aria-pressed", String(Boolean(active)));
          const step = phase === "picks" ? order.findIndex(otherItem => same(item,otherItem)) + 1 : index + 1;
          button.append(node("span",String(step).padStart(2,"0"),"slot-order"));
          if (hero) {
            button.append(node("strong",zh(hero)),node("span","×","slot-remove"));
            addPortrait(button,hero);
            button.title = "清空" + zh(hero);
          } else button.append(node("span","—"));
          button.onclick = () => {
            if (hero) change(() => { state[phase][side][index] = null; state.slot = item; });
            else { state.slot = item; render(); }
            const replacement = element("teams").querySelector('button[aria-pressed="true"]');
            replacement?.focus({preventScroll:true});
          };
          row.append(button);
        });
        card.append(row);
      }
      return card;
    }));
    const status = element("status");
    status.replaceChildren();
    if (state.slot) status.append("当前录入 ",node("strong",stepLabel(state.slot))," · 点击英雄填入");
    else status.append(node("strong","BP 已完成")," · 点击槽位可清空并重录");
    element("skip").hidden = state.slot?.phase !== "bans" || !firstEmpty(order);
    element("undo").disabled = queue.length === 0;
    element("reset").disabled = !allBans().length && !allPicks().length && !state.startedPicks && same(state.slot,banOrder[0]);
  }

  function reason(row, isBan, used, foePool, foes) {
    const hints = [];
    if (isBan) {
      if (row.threat) hints.push("防止对手抢下地图强势英雄");
      else if (row.targets.length) hints.push("保护 " + names(row.targets));
      else hints.push("限制对手的强势首选");
      if (row.overlap >= .75) hints.push("对手也可能禁用");
      return hints.join(" · ");
    }
    const beats = row.versus.filter(([,impact]) => impact > .025).sort((a,b) => b[1]-a[1]).map(([hero]) => hero);
    const partners = row.allies.filter(([,impact]) => impact > .008).sort((a,b) => b[1]-a[1]).map(([hero]) => hero);
    if (beats.length) hints.push("克制 " + names(beats.slice(0,2)));
    if (partners.length) hints.push("搭配 " + names(partners.slice(0,2)));
    if (row.protects?.length && hints.length < 2) hints.push("保护 " + names(row.protects.slice(0,2)));
    if (row.deny > 0 && hints.length < 2) hints.push("抢下对手优先选项");
    if (!hints.length) hints.push(row.terrain > 0 ? "地图适配加分" : "综合评分靠前");
    const counter = foes.length < 3 ? mapEngine.counters(row.hero,used,foePool)[0] : null;
    if (counter) hints.push("防反选 " + zh(counter));
    return hints.join(" · ");
  }

  function renderAdvice() {
    const {picks,bans,first} = state;
    const mine = filled(picks.mine), enemy = filled(picks.enemy);
    const probability = Math.round(mapEngine.win(mine,enemy) * 100);
    element("win-mine").textContent = probability + "%";
    element("win-enemy").textContent = (100 - probability) + "%";
    element("win-meter").style.width = probability + "%";
    element("win-context").textContent = mine.length + enemy.length === 6 ? "双方阵容齐全" : "按已录入阵容";
    const zone = element("recommendations");
    const plan = element("plan");
    const active = state.slot;
    const isBan = active?.phase === "bans";
    element("rec-title").textContent = active ? (isBan ? "禁用推荐" : "选人推荐") : "阵容评估";
    element("rec-side").textContent = active ? teamName[active.side] : "已完成";
    plan.hidden = true;
    zone.replaceChildren();
    if (!active) {
      zone.append(node("p","点击 BP 槽位调整阵容，重新计算推荐。","empty"));
      return;
    }

    const {side} = active;
    const foe = other(side);
    const used = blocked();
    const allies = filled(picks[side]), foes = filled(picks[foe]);
    const pool = poolFor(side), foePool = poolFor(foe);
    const advice = isBan
      ? mapEngine.bans(first === side,used,pool,foePool,bans[side].filter(hero => !hero).length,bans[foe].filter(hero => !hero).length)
      : {rows:mapEngine.picks(allies,foes,used,pool,foePool).slice(0,6),plans:[]};
    if (advice.plans.length) {
      plan.hidden = false;
      plan.textContent = "建议首抢 " + zh(advice.plans[0]) + (advice.plans[1] ? " · 备选 " + zh(advice.plans[1]) : "");
    }
    const rows = advice.rows.filter(row => canPlace(row.hero));
    if (!rows.length) {
      zone.append(node("p",pool?.size === 0 && !isBan ? "我方英雄池为空，请先勾选可用英雄。" : "本地图暂无符合条件的推荐。仍可从英雄库手动录入。","empty"));
      return;
    }
    rows.forEach((row,index) => {
      const button = node("button",undefined,"rec");
      button.type = "button";
      const label = node("span");
      label.append(node("span",zh(row.hero),"rec-name"),node("span",reason(row,isBan,used,foePool,foes),"rec-desc"));
      const rank = node("span",String(index+1),"rec-rank");
      button.append(rank,label,node("span",isBan ? "禁用" : "选入","rec-add"));
      if (portraits.has(row.hero)) {
        const art = node("span",undefined,"rec-art");
        rank.replaceWith(art);
        art.append(rank);
        addPortrait(art,row.hero);
      }
      button.onclick = () => place(row.hero);
      zone.append(button);
    });
  }

  function renderRoster() {
    const {map} = state;
    const matches = searchHeroes(element("search").value);
    const role = element("role").value;
    const sort = element("sort").value;
    const available = engine.heroes.filter(hero => (!role || model.classes[hero] === role) &&
      (!matches || matches.has(hero)));
    const byName = (a,b) => zh(a).localeCompare(zh(b),"zh-CN");
    const byUsage = (a,b) => engine.count(map,b)-engine.count(map,a) || byName(a,b);
    const order = sort === "name" ? byName : byUsage;
    available.sort((a,b) => (matches ? matches.get(b)-matches.get(a) : 0) || order(a,b));
    element("count").textContent = available.length + " / " + engine.heroes.length;
    element("pool-mode").setAttribute("aria-pressed",String(editingPool));
    element("pool-mode").textContent = editingPool ? "完成配置" : heroPool.size === engine.heroes.length ? "配置我方英雄池" : "我方英雄池 " + heroPool.size;
    element("pool-toolbar").hidden = !editingPool;
    element("pool-summary").textContent = "已选 " + heroPool.size + " 名 · 影响我方选人推荐";
    const list = element("heroes");
    list.replaceChildren();
    if (!available.length) list.append(node("p","没有匹配的英雄。","empty"));
    const forbidden = blocked();
    for (const hero of available) {
      const button = node("button",undefined,"hero");
      button.type = "button";
      if (editingPool) button.setAttribute("aria-pressed",String(heroPool.has(hero)));
      else button.disabled = !canPlace(hero);
      const [label,color] = roles[model.classes[hero]];
      button.style.setProperty("--role",color);
      const title = node("span",undefined,"hero-main");
      title.append(node("span",zh(hero),"hero-name"));
      addPortrait(title,hero);
      const sample = model.rec.byMap[hero]?.[map];
      const status = !editingPool && forbidden.has(hero) && !canPlace(hero) ? "已禁选" : label + " · " + (sample?.[0] ? "胜 " + (sample[1]*100/sample[0]).toFixed(0) + "%" : "无样本");
      button.title = zh(hero) + " · " + label + " · 地图出场 " + number(engine.count(map,hero)) + " 组";
      button.append(title,node("span",hero,"hero-en"),node("span",status,"hero-meta"));
      button.onclick = () => {
        if (!editingPool) { place(hero); return; }
        if (heroPool.has(hero)) heroPool.delete(hero);
        else heroPool.add(hero);
        savePool(false);
        button.setAttribute("aria-pressed",String(heroPool.has(hero)));
      };
      list.append(button);
    }
  }

  function savePool(redraw = true) {
    try { localStorage.setItem(poolKey,JSON.stringify([...heroPool])); } catch {}
    element("pool-summary").textContent = "已选 " + heroPool.size + " 名 · 影响我方选人推荐";
    if (redraw) renderRoster();
    renderAdvice();
  }

  function render() {
    if (currentMap !== state.map) {
      currentMap = state.map;
      mapEngine = engine.onMap(currentMap);
    }
    element("map").value = state.map;
    const mapName = embedded ? model.mapsZh[state.map] + " · " : "";
    element("map-detail").textContent = mapName + modeLabels[model.maps[state.map]] + " · " + number(Math.round(engine.mapTotals[state.map])) + " 组样本";
    document.querySelectorAll("[data-first]").forEach(button =>
      button.setAttribute("aria-pressed",String(button.dataset.first === state.first)));
    renderBoard();
    renderAdvice();
    renderRoster();
  }

  element("map").onchange = event => { const map = event.target.value; change(() => { state.map = map; }); };
  document.querySelectorAll("[data-first]").forEach(button => button.onclick = () => {
    if (state.first === button.dataset.first) return;
    change(() => { state.first = button.dataset.first; if (state.slot?.phase === "picks") state.slot = firstEmpty(pickOrder()); });
  });
  element("skip").onclick = () => change(() => { state.startedPicks = true; state.slot = firstEmpty(pickOrder()); });
  element("undo").onclick = () => { if (queue.length) { state = queue.pop(); render(); } };
  element("reset").onclick = () => change(() => {
    state = defaultDraft(state.map,state.first);
    element("heroes").scrollTop = 0;
  });
  element("search").oninput = event => { if (!event.isComposing) renderRoster(); };
  element("search").oncompositionend = renderRoster;
  element("role").onchange = renderRoster;
  element("sort").onchange = renderRoster;
  element("pool-mode").onclick = () => {
    editingPool = !editingPool;
    renderRoster();
    renderAdvice();
  };
  element("pool-all").onclick = () => { heroPool = new Set(engine.heroes); savePool(); };
  element("pool-none").onclick = () => { heroPool.clear(); savePool(); };

  render();

}

loadDraft().catch(error => {
  console.error("Could not load the draft workspace", error);
  document.getElementById("status").textContent = "BP 数据加载失败，请刷新页面重试。";
});
