// ============================================================
// CONFIG
// ============================================================
const TYPE_LIST = ["normal","fire","water","electric","grass","ice","fighting","poison","ground",
  "flying","psychic","bug","rock","ghost","dragon","dark","steel","fairy"];

const VERSION_GROUP_ORDER = [
  "red-blue","yellow","gold-silver","crystal","ruby-sapphire","emerald",
  "firered-leafgreen","diamond-pearl","platinum","heartgold-soulsilver",
  "black-white","black-2-white-2","x-y","omega-ruby-alpha-sapphire",
  "sun-moon","ultra-sun-ultra-moon","lets-go-pikachu-lets-go-eevee",
  "sword-shield","brilliant-diamond-shining-pearl","legends-arceus","scarlet-violet"
];

const GENERATION_MAP = {
  1: "red-blue", 2: "gold-silver", 3: "ruby-sapphire", 4: "diamond-pearl",
  5: "black-white", 6: "x-y", 7: "sun-moon", 8: "sword-shield", 9: "scarlet-violet"
};

const VERSION_GROUP_DISPLAY = {
  "red-blue": "Red and Blue", "yellow": "Yellow", "gold-silver": "Gold and Silver",
  "crystal": "Crystal", "ruby-sapphire": "Ruby and Sapphire", "emerald": "Emerald",
  "firered-leafgreen": "FireRed and LeafGreen", "diamond-pearl": "Diamond and Pearl",
  "platinum": "Platinum", "heartgold-soulsilver": "HeartGold and SoulSilver",
  "black-white": "Black and White", "black-2-white-2": "Black 2 and White 2",
  "x-y": "X and Y", "omega-ruby-alpha-sapphire": "Omega Ruby and Alpha Sapphire",
  "sun-moon": "Sun and Moon", "ultra-sun-ultra-moon": "Ultra Sun and Ultra Moon",
  "lets-go-pikachu-lets-go-eevee": "Let's Go Pikachu and Let's Go Eevee",
  "sword-shield": "Sword and Shield", "brilliant-diamond-shining-pearl": "Brilliant Diamond and Shining Pearl",
  "legends-arceus": "Legends: Arceus", "scarlet-violet": "Scarlet and Violet"
};

const NUMBER_WORDS = { one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9 };

// ============================================================
// STATE
// ============================================================
const state = {
  allPokemonNames: [],   
  allMoveNames: [],      
  typeChartCache: {},
  pokemonDataCache: {},
  recentSearches: [],
  wakeModeEnabled: false,
  isAwake: false,        // Two-stage state flag tracking if assistant is actively listening for an intent
  dexDataReady: false
};

// ============================================================
// DOM REFS
// ============================================================
const el = {
  idleState: document.getElementById('idleState'),
  statsResult: document.getElementById('statsResult'),
  moveCheckResult: document.getElementById('moveCheckResult'),
  moveListResult: document.getElementById('moveListResult'),
  moveInfoResult: document.getElementById('moveInfoResult'),
  errorMsg: document.getElementById('errorMsg'),
  micBtn: document.getElementById('micBtn'),
  textInput: document.getElementById('textInput'),
  statusLine: document.getElementById('statusLine'),
  led: document.getElementById('led'),
  history: document.getElementById('history'),
  wakeToggle: document.getElementById('wakeToggle'),
  handsFreeLabel: document.getElementById('handsFreeLabel'),
  unsupported: document.getElementById('unsupported')
};

function setStatus(msg){ el.statusLine.textContent = msg || '\u00A0'; }

function showPanel(panel){
  el.idleState.style.display = 'none';
  [el.statsResult, el.moveCheckResult, el.moveListResult, el.moveInfoResult, el.errorMsg].forEach(p => {
    if(p) p.classList.remove('show');
  });
  if(panel) panel.classList.add('show');
}
function showIdle(){
  el.idleState.style.display = 'flex';
  [el.statsResult, el.moveCheckResult, el.moveListResult, el.moveInfoResult, el.errorMsg].forEach(p => {
    if(p) p.classList.remove('show');
  });
}
function showError(msg){
  showPanel(el.errorMsg);
  el.errorMsg.textContent = msg;
}

// ============================================================
// STARTUP
// ============================================================
async function init(){
  setStatus('loading dex data...');
  try{
    const [pokeRes, moveRes] = await Promise.all([
      fetch('https://pokeapi.co/api/v2/pokemon?limit=2000'),
      fetch('https://pokeapi.co/api/v2/move?limit=1500')
    ]);
    const pokeData = await pokeRes.json();
    const moveData = await moveRes.json();
    state.allPokemonNames = pokeData.results.map(p => p.name);
    state.allMoveNames = moveData.results.map(m => m.name);
    state.dexDataReady = true;
    setStatus('ready');
  }catch(e){
    setStatus('dex data failed to load');
  }
}
init();

// ============================================================
// FUZZY MATCHING (Levenshtein distance)
// ============================================================
function levenshtein(a, b){
  const m = a.length, n = b.length;
  if(m === 0) return n;
  if(n === 0) return m;
  const dp = Array.from({length: m+1}, () => new Array(n+1).fill(0));
  for(let i=0;i<=m;i++) dp[i][0]=i;
  for(let j=0;j<=n;j++) dp[0][j]=j;
  for(let i=1;i<=m;i++){
    for(let j=1;j<=n;j++){
      const cost = a[i-1] === b[j-1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i-1][j] + 1, dp[i][j-1] + 1, dp[i-1][j-1] + cost);
    }
  }
  return dp[m][n];
}

function fuzzyMatch(input, list){
  if(!input) return input;
  if(!list || list.length === 0) return input;
  if(list.includes(input)) return input; 

  let best = null;
  let bestDist = Infinity;
  const maxAllowed = Math.max(1, Math.floor(input.length / 3));

  for(const candidate of list){
    if(Math.abs(candidate.length - input.length) > maxAllowed + 2) continue;
    const dist = levenshtein(input, candidate);
    if(dist < bestDist){
      bestDist = dist;
      best = candidate;
    }
    if(bestDist === 0) break;
  }
  return (best !== null && bestDist <= maxAllowed) ? best : input;
}

function normalizeToSlug(text){
  let clean = text.toLowerCase().trim();
  
  // Clean up space intervals when user spells a word explicitly (e.g., "S N O M" -> "snom")
  if (/^([a-z]\s)+[a-z]$/.test(clean)) {
    clean = clean.replace(/\s+/g, '');
  }
  
  return clean.replace(/['".,!?]/g, '').replace(/\s+/g, '-');
}

function resolvePokemonName(raw){
  const slug = normalizeToSlug(raw);
  return fuzzyMatch(slug, state.allPokemonNames);
}
function resolveMoveName(raw){
  const slug = normalizeToSlug(raw);
  return fuzzyMatch(slug, state.allMoveNames);
}

// ============================================================
// INTENT PARSING
// ============================================================
function extractGeneration(text){
  let m = text.match(/gen(?:eration)?\s*(\d)/);
  if(m) return parseInt(m[1], 10);
  for(const word in NUMBER_WORDS){
    if(new RegExp('gen(?:eration)?\\s+' + word + '\\b').test(text)){
      return NUMBER_WORDS[word];
    }
  }
  return null;
}

function extractMethod(text){
  if(/\btm\b|\btms\b|\bmachine\b|\bhm\b|\btechnical machine\b/.test(text)) return 'machine';
  if(/\begg\b|\bbreeding\b/.test(text)) return 'egg';
  if(/\btutor\b/.test(text)) return 'tutor';
  if(/\blevel[\s-]?up\b|\bleveling\b|\bby level\b/.test(text)) return 'level-up';
  return null;
}

function parseIntent(raw){
  const text = raw.toLowerCase().trim();

  // "can/does X learn Y"
  let m = text.match(/(?:can|does|will)\s+(.+?)\s+learn\s+(.+)/);
  if(m){
    let pokemon = m[1].trim();
    let rest = m[2].replace(/\?$/, '').trim();
    const method = extractMethod(rest);
    rest = rest
      .replace(/\b(by|via|through)\b/g, '')
      .replace(/\btm\b|\btms\b|\bmachine\b|\bhm\b|\btechnical machine\b/g, '')
      .replace(/\begg\b|\bbreeding\b/g, '')
      .replace(/\btutor\b/g, '')
      .replace(/\blevel[\s-]?up\b|\bleveling\b|\blevel\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return { type: 'move-check', pokemon, move: rest, method };
  }

  // "X's moves"
  if(/\bmoves?\b/.test(text)){
    const generation = extractGeneration(text);
    const method = extractMethod(text) || 'level-up';
    let pokemon = text
      .replace(/^(what|show me|tell me|list|pull up|give me)\s+/, '')
      .replace(/what moves (can|does)\s+/, '')
      .replace(/\bmoves?\b/g, '')
      .replace(/\b(can|does|learn|in|for)\b/g, '')
      .replace(/gen(?:eration)?\s*\d/g, '')
      .replace(/\btm\b|\btms\b|\bmachine\b|\bhm\b/g, '')
      .replace(/\begg\b|\bbreeding\b/g, '')
      .replace(/\btutor\b/g, '')
      .replace(/\blevel[\s-]?up\b|\bleveling\b/g, '')
      .replace(/'s\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return { type: 'move-list', pokemon, generation, method };
  }

  if (text.includes('ability') || text.includes('abilities')) {
    let cleanAbility = text
      .replace(/^(which|what|show me|list|who has|has the|have the)\s+/, '')
      .replace(/\babilities\b|\bability\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return { type: 'ability-search', ability: normalizeToSlug(cleanAbility) };
  }

  if (text.includes('can learn') || text.includes('learns')) {
    let cleanTarget = text
      .replace(/^(what|which|who|show me the|list the)\s+/, '')
      .replace(/\b(pokemon|can learn|learns|learn)\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
      
    const moveSlug = resolveMoveName(cleanTarget);
    const normalized = normalizeToSlug(cleanTarget);
    
    if (!state.allMoveNames.includes(moveSlug) && normalized.length > 0) {
      return { type: 'ability-search', ability: normalized };
    }
    return { type: 'reverse-move-search', move: moveSlug };
  }

  // PRIORITY SELECTION: Validate if query maps to a verified Pokemon candidate first
  let pokemonClean = text;
  const fillers = [
    "what are ", "what is ", "what's ", "tell me about ", "look up ",
    "search for ", "search ", "show me ", "pull up ", "find ",
    "'s weaknesses", "'s stats", "'s abilities", "'s type",
    " weaknesses", " stats", " abilities", " info", " pokemon", " pokémon",
    "the "
  ];
  fillers.forEach(f => { pokemonClean = pokemonClean.split(f).join(''); });
  pokemonClean = pokemonClean.trim();

  const verifiedPokemon = resolvePokemonName(pokemonClean);
  if (state.allPokemonNames.includes(verifiedPokemon)) {
    return { type: 'stats', pokemon: verifiedPokemon };
  }

  // Standalone move fallback configuration
  const possibleMove = resolveMoveName(text);
  if (state.allMoveNames.includes(possibleMove) && !text.includes("moves")) {
    return { type: 'move-info', move: possibleMove };
  }

  return { type: 'stats', pokemon: pokemonClean };
}

// ============================================================
// DISPATCH
// ============================================================
function handleQuery(rawText){
  if(!rawText || !rawText.trim()) return;
  const intent = parseIntent(rawText);
  if(intent.type === 'move-check'){
    checkMoveLearnable(intent.pokemon, intent.move, intent.method);
  } else if(intent.type === 'move-list'){
    listMoves(intent.pokemon, intent.generation, intent.method);
  } else if(intent.type === 'move-info'){
    showMoveInfo(intent.move);
  } else if(intent.type === 'ability-search'){
    listPokemonWithAbility(intent.ability);
  } else if(intent.type === 'reverse-move-search'){
    listPokemonWithMove(intent.move);
  } else {
    showStats(intent.pokemon);
  }
}

// ============================================================
// DATA FETCH HELPERS
// ============================================================
async function getPokemonData(nameSlug){
  if(state.pokemonDataCache[nameSlug]) return state.pokemonDataCache[nameSlug];
  const res = await fetch('https://pokeapi.co/api/v2/pokemon/' + encodeURIComponent(nameSlug));
  if(!res.ok) throw new Error('not found');
  const data = await res.json();
  state.pokemonDataCache[nameSlug] = data;
  return data;
}

async function getEffectiveness(types){
  const multipliers = {};
  TYPE_LIST.forEach(t => multipliers[t] = 1);
  for(const t of types){
    if(!state.typeChartCache[t]){
      const res = await fetch('https://pokeapi.co/api/v2/type/' + t);
      state.typeChartCache[t] = await res.json();
    }
    const dr = state.typeChartCache[t].damage_relations;
    dr.double_damage_from.forEach(x => multipliers[x.name] *= 2);
    dr.half_damage_from.forEach(x => multipliers[x.name] *= 0.5);
    dr.no_damage_from.forEach(x => multipliers[x.name] *= 0);
  }
  return multipliers;
}

// ============================================================
// STATS LOOKUP
// ============================================================
async function showStats(rawQuery){
  const name = resolvePokemonName(rawQuery);
  if(!name){ return; }
  setStatus('scanning: ' + name + '...');
  el.led.classList.add('live');
  try{
    const data = await getPokemonData(name);
    const types = data.types.map(t => t.type.name);
    const chart = await getEffectiveness(types);
    await fetchEvolutionChain(data.species.url);
    renderStats(data, chart);
    speakStatsSummary(data, chart);
    addToHistory(data.name);
    setStatus('scan complete');
  }catch(e){
    showError('NO DATA FOUND FOR "' + rawQuery.toUpperCase() + '"');
    setStatus('scan failed');
  }finally{
    el.led.classList.remove('live');
  }
}

function renderStats(data, chart){
  document.getElementById('pName').textContent = data.name.replace(/-/g, ' ');
  document.getElementById('pId').textContent = '#' + String(data.id).padStart(3, '0');
  document.getElementById('pSprite').src =
    (data.sprites.front_default || '');

  const typesEl = document.getElementById('pTypes');
  typesEl.innerHTML = '';
  data.types.forEach(t => {
    const badge = document.createElement('span');
    badge.className = 'type-badge';
    badge.textContent = t.type.name;
    typesEl.appendChild(badge);
  });

  const statsEl = document.getElementById('pStats');
  statsEl.innerHTML = '';
  const statLabels = { hp:'HP', attack:'ATK', defense:'DEF', 'special-attack':'SP.A', 'special-defense':'SP.D', speed:'SPD' };
  let total = 0;
  data.stats.forEach(s => {
    const label = statLabels[s.stat.name] || s.stat.name;
    const val = s.base_stat;
    total += val;
    const pct = Math.min(100, Math.round((val/255)*100));
    const row = document.createElement('div');
    row.className = 'stat-row';
    row.innerHTML =
      '<span class="stat-name">' + label + '</span>' +
      '<span class="stat-bar-track"><span class="stat-bar-fill" style="width:' + pct + '%"></span></span>' +
      '<span class="stat-val">' + val + '</span>';
    statsEl.appendChild(row);
  });
  document.getElementById('pBST').textContent = total;

  const weakEl = document.getElementById('pWeak');
  weakEl.innerHTML = '';
  const weaknesses = Object.entries(chart).filter(([,m]) => m > 1).sort((a,b) => b[1]-a[1]);
  if(weaknesses.length === 0){
    weakEl.innerHTML = '<span class="weak-badge" style="opacity:.6;background:none;">none notable</span>';
  }
  weaknesses.forEach(([type, mult]) => {
    const b = document.createElement('span');
    b.className = 'weak-badge' + (mult >= 4 ? ' x4' : '');
    b.textContent = type + ' \u00D7' + mult;
    weakEl.appendChild(b);
  });

  const abilEl = document.getElementById('pAbilities');
  abilEl.innerHTML = '';
  data.abilities.forEach(a => {
    const b = document.createElement('span');
    b.className = 'ability-badge';
    b.textContent = a.ability.name.replace(/-/g,' ') + (a.is_hidden ? ' (hidden)' : '');
    abilEl.appendChild(b);
  });

  showPanel(el.statsResult);
}

function speakStatsSummary(data, chart){
  if(!('speechSynthesis' in window)) return;
  const name = data.name.replace(/-/g, ' ');
  const types = data.types.map(t => t.type.name).join(' and ');
  const weaknesses = Object.entries(chart).filter(([,m]) => m > 1).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([t])=>t);
  let text = name + '. ' + types + ' type.';
  if(weaknesses.length) text += ' Weak to ' + weaknesses.join(', ') + '.';
  speak(text);
}

async function fetchEvolutionChain(pokemonSpeciesUrl) {
  try {
    const speciesRes = await fetch(pokemonSpeciesUrl);
    const speciesData = await speciesRes.json();
    const chainRes = await fetch(speciesData.evolution_chain.url);
    const chainData = await chainRes.json();
    
    const evoContainer = document.getElementById('pEvolutions');
    evoContainer.innerHTML = '';
    const stages = [];
    
    function traverse(node, stageIndex = 0) {
      if (!node) return;
      if (!stages[stageIndex]) stages[stageIndex] = [];
      
      let detailsText = '';
      if (node.evolution_details && node.evolution_details[0]) {
        const details = node.evolution_details[0];
        if (details.min_level) detailsText = `Lv.${details.min_level}`;
        else if (details.item) detailsText = details.item.name.replace(/-/g, ' ');
        else if (details.trigger) detailsText = details.trigger.name.replace(/-/g, ' ');
      }
      
      stages[stageIndex].push({
        name: node.species.name.replace(/-/g, ' '),
        trigger: detailsText
      });
      
      if (node.evolves_to && node.evolves_to.length > 0) {
        node.evolves_to.forEach(child => traverse(child, stageIndex + 1));
      }
    }
    
    traverse(chainData.chain);
    renderEvoChainUI(stages, evoContainer);
  } catch(e) {
    document.getElementById('pEvolutions').textContent = "Evolution data offline.";
  }
}

function renderEvoChainUI(stages, container) {
  stages.forEach((stage, idx) => {
    if (idx > 0) {
      const arrow = document.createElement('div');
      arrow.style.color = 'var(--muted)';
      arrow.style.fontSize = '12px';
      arrow.textContent = '➔';
      container.appendChild(arrow);
    }
    
    const stageBlock = document.createElement('div');
    stageBlock.className = 'evo-stage-block';
    
    if (stage.length > 3) {
      stageBlock.style.display = 'grid';
      stageBlock.style.gridTemplateColumns = 'repeat(2, 1fr)';
      stageBlock.style.gap = '6px';
      container.style.flexDirection = 'column'; 
      container.style.alignItems = 'stretch';
    } else {
      container.style.flexDirection = 'row';
      container.style.alignItems = 'center';
    }
    
    stage.forEach(pokemon => {
      const card = document.createElement('div');
      card.className = 'evo-node-card';
      card.textContent = pokemon.name;
      
      if (pokemon.trigger) {
        const triggerSpan = document.createElement('span');
        triggerSpan.className = 'evo-trigger-label';
        triggerSpan.textContent = pokemon.trigger;
        card.appendChild(triggerSpan);
      }
      stageBlock.appendChild(card);
    });
    container.appendChild(stageBlock);
  });
}

// ============================================================
// REVERSE REQUISITIONS
// ============================================================
async function listPokemonWithAbility(abilitySlug) {
  setStatus('scanning ability pools...');
  el.led.classList.add('live');
  try {
    const res = await fetch('https://pokeapi.co/api/v2/ability/' + abilitySlug);
    if(!res.ok) throw new Error();
    const data = await res.json();
    
    document.getElementById('mlName').textContent = data.name.replace(/-/g, ' ');
    document.getElementById('mlMeta').textContent = "Ability Group";
    document.getElementById('mlSectionLabel').textContent = `Users (${data.pokemon.length})`;
    
    const tableEl = document.getElementById('mlTable');
    tableEl.innerHTML = '';
    
    data.pokemon.forEach(p => {
      const row = document.createElement('div');
      row.className = 'move-row no-level';
      row.style.cursor = 'pointer';
      row.innerHTML = `<span class="mv-name" style="color:var(--phosphor)">${p.pokemon.name.replace(/-/g, ' ')}</span>` + 
                      `<span class="mv-type" style="text-align:right;">${p.is_hidden ? 'hidden' : 'standard'}</span>`;
      row.onclick = () => showStats(p.pokemon.name);
      tableEl.appendChild(row);
    });
    
    showPanel(el.moveListResult);
    speak(`There are ${data.pokemon.length} pokemon with the ability ${data.name.replace(/-/g, ' ')}.`);
    setStatus('scan complete');
  } catch(e) {
    showError(`ABILITY "${abilitySlug.toUpperCase()}" NOT FOUND`);
    setStatus('scan failed');
  } finally {
    el.led.classList.remove('live');
  }
}

async function listPokemonWithMove(moveSlug) {
  setStatus('scanning move mastery...');
  el.led.classList.add('live');
  try {
    const res = await fetch('https://pokeapi.co/api/v2/move/' + moveSlug);
    if(!res.ok) throw new Error();
    const data = await res.json();
    
    document.getElementById('mlName').textContent = data.name.replace(/-/g, ' ');
    document.getElementById('mlMeta').textContent = "Move Compatibility";
    document.getElementById('mlSectionLabel').textContent = `Compatible (${data.learned_by_pokemon.length})`;
    
    const tableEl = document.getElementById('mlTable');
    tableEl.innerHTML = '';
    const visibleList = data.learned_by_pokemon.slice(0, 60);
    
    visibleList.forEach(p => {
      const row = document.createElement('div');
      row.className = 'move-row no-level';
      row.style.cursor = 'pointer';
      row.innerHTML = `<span class="mv-name" style="color:var(--phosphor)">${p.name.replace(/-/g, ' ')}</span>`;
      row.onclick = () => showStats(p.name);
      tableEl.appendChild(row);
    });
    
    if(data.learned_by_pokemon.length > 60) {
      const footer = document.createElement('div');
      footer.className = 'detail-line';
      footer.style.textAlign = 'center';
      footer.style.fontSize = '9px';
      footer.textContent = `...and ${data.learned_by_pokemon.length - 60} others.`;
      tableEl.appendChild(footer);
    }
    
    showPanel(el.moveListResult);
    speak(`Found compatible matches for ${data.name.replace(/-/g, ' ')}.`);
    setStatus('scan complete');
  } catch(e) {
    showError(`MOVE NOT TARGETABLE`);
    setStatus('scan failed');
  } finally {
    el.led.classList.remove('live');
  }
}

// ============================================================
// MOVE CHECK
// ============================================================
async function checkMoveLearnable(rawPokemon, rawMove, method){
  const pokemonName = resolvePokemonName(rawPokemon);
  const moveName = resolveMoveName(rawMove);
  if(!pokemonName || !moveName){
    showError('COULD NOT PARSE THAT QUESTION');
    return;
  }
  setStatus('checking...');
  el.led.classList.add('live');
  try{
    const data = await getPokemonData(pokemonName);
    const moveEntry = data.moves.find(m => m.move.name === moveName);
    const verdictEl = document.getElementById('moveVerdict');
    const detailEl = document.getElementById('moveDetail');
    const prettyPokemon = pokemonName.replace(/-/g,' ');
    const prettyMove = moveName.replace(/-/g,' ');

    if(!moveEntry){
      verdictEl.textContent = 'NO';
      verdictEl.className = 'verdict no';
      detailEl.textContent = prettyPokemon + ' cannot learn ' + prettyMove + ' in any game.';
      speak('No. ' + prettyPokemon + ' cannot learn ' + prettyMove + '.');
    } else {
      const details = moveEntry.version_group_details;
      const methodsPresent = [...new Set(details.map(d => d.move_learn_method.name))];

      if(method){
        const matches = details.filter(d => d.move_learn_method.name === method);
        if(matches.length > 0){
          const games = [...new Set(matches.map(d => VERSION_GROUP_DISPLAY[d.version_group.name] || d.version_group.name))];
          verdictEl.textContent = 'YES';
          verdictEl.className = 'verdict yes';
          detailEl.textContent = prettyPokemon + ' can learn ' + prettyMove + ' via ' + methodLabel(method) + ' in: ' + games.slice(0,4).join(', ') + '.';
          speak('Yes. ' + prettyPokemon + ' can learn ' + prettyMove + ' by ' + methodLabel(method) + '.');
        } else {
          verdictEl.textContent = 'NO';
          verdictEl.className = 'verdict no';
          const altText = methodsPresent.length ? ' It can still learn it via ' + methodsPresent.map(methodLabel).join(', ') + '.' : '';
          detailEl.textContent = prettyPokemon + ' cannot learn ' + prettyMove + ' via ' + methodLabel(method) + '.' + altText;
          speak('No. ' + prettyPokemon + ' cannot learn ' + prettyMove + ' by ' + methodLabel(method) + '.');
        }
      } else {
        verdictEl.textContent = 'YES';
        verdictEl.className = 'verdict yes';
        detailEl.textContent = prettyPokemon + ' can learn ' + prettyMove + ' via: ' + methodsPresent.map(methodLabel).join(', ') + '.';
        speak('Yes. ' + prettyPokemon + ' can learn ' + prettyMove + ' via ' + methodsPresent.map(methodLabel).join(', ') + '.');
      }
    }
    showPanel(el.moveCheckResult);
    addToHistory(pokemonName);
    setStatus('scan complete');
  }catch(e){
    showError('NO DATA FOUND FOR "' + rawPokemon.toUpperCase() + '"');
    setStatus('scan failed');
  }finally{
    el.led.classList.remove('live');
  }
}

function methodLabel(method){
  return { 'machine':'TM', 'level-up':'level-up', 'egg':'egg move', 'tutor':'move tutor' }[method] || method;
}

// ============================================================
// MOVE LISTS
// ============================================================
function getMovesForVersionGroup(movesArray, vgSlug, method){
  const entries = [];
  movesArray.forEach(mv => {
    mv.version_group_details.forEach(vgd => {
      if(vgd.version_group.name === vgSlug && vgd.move_learn_method.name === method){
        entries.push({ name: mv.move.name, level: vgd.level_learned_at });
      }
    });
  });
  return entries;
}

function resolveVersionGroupWithFallback(movesArray, startSlug, method){
  let idx = VERSION_GROUP_ORDER.indexOf(startSlug);
  if(idx === -1) idx = VERSION_GROUP_ORDER.length - 1;
  for(let i = idx; i >= 0; i--){
    const slug = VERSION_GROUP_ORDER[i];
    const entries = getMovesForVersionGroup(movesArray, slug, method);
    if(entries.length > 0) return { versionGroup: slug, entries };
  }
  return { versionGroup: startSlug, entries: [] };
}

async function getMoveDetailsCache(moveName) {
  if(!state.moveDetailsCache) state.moveDetailsCache = {};
  if(state.moveDetailsCache[moveName]) return state.moveDetailsCache[moveName];
  try {
    const res = await fetch('https://pokeapi.co/api/v2/move/' + moveName);
    const data = await res.json();
    state.moveDetailsCache[moveName] = { type: data.type.name, power: data.power || '---', damage_class: data.damage_class.name };
    return state.moveDetailsCache[moveName];
  } catch(e) {
    return { type: '???', power: '---', damage_class: '???' };
  }
}

async function listMoves(rawPokemon, generation, method){
  const pokemonName = resolvePokemonName(rawPokemon);
  if(!pokemonName){
    showError('COULD NOT FIGURE OUT POKÉMON');
    return;
  }
  setStatus('pulling movelist...');
  el.led.classList.add('live');
  try{
    const data = await getPokemonData(pokemonName);
    const startSlug = generation ? (GENERATION_MAP[generation] || VERSION_GROUP_ORDER[VERSION_GROUP_ORDER.length-1]) : VERSION_GROUP_ORDER[VERSION_GROUP_ORDER.length-1];
    const { versionGroup, entries } = resolveVersionGroupWithFallback(data.moves, startSlug, method);

    if(method === 'level-up'){
      entries.sort((a,b) => a.level - b.level);
    } else {
      entries.sort((a,b) => a.name.localeCompare(b.name));
    }

    document.getElementById('mlName').textContent = pokemonName.replace(/-/g,' ');
    document.getElementById('mlMeta').textContent = VERSION_GROUP_DISPLAY[versionGroup] || versionGroup;
    document.getElementById('mlSectionLabel').textContent = methodLabel(method) + ' Moves (' + entries.length + ')';

    const tableEl = document.getElementById('mlTable');
    tableEl.innerHTML = '';
    
    if(entries.length === 0){
      tableEl.innerHTML = '<div class="detail-line">No moves found for this method/game.</div>';
    } else {
      for (const entry of entries) {
        const details = await getMoveDetailsCache(entry.name);
        const row = document.createElement('div');
        row.className = 'move-row' + (method === 'level-up' ? '' : ' no-level');
        const lvlSpan = method === 'level-up' ? '<span class="lvl">Lv' + entry.level + '</span>' : '';
        row.innerHTML = lvlSpan + 
          '<span class="mv-name">' + entry.name.replace(/-/g,' ') + '</span>' +
          '<span class="mv-type">' + details.type + '</span>' +
          '<span class="mv-cat">' + details.damage_class.slice(0,3) + '</span>' +
          '<span class="mv-power">' + details.power + '</span>';
        tableEl.appendChild(row);
      }
    }

    showPanel(el.moveListResult);
    speak('Here are the moves.');
    addToHistory(pokemonName);
    setStatus('scan complete');
  }catch(e){
    showError('NO DATA FOUND');
    setStatus('scan failed');
  }finally{
    el.led.classList.remove('live');
  }
}

// ============================================================
// MOVE INFO VIEW
// ============================================================
async function showMoveInfo(moveSlug) {
  setStatus('analyzing move...');
  el.led.classList.add('live');
  try {
    const res = await fetch('https://pokeapi.co/api/v2/move/' + moveSlug);
    const data = await res.json();
    
    document.getElementById('miName').textContent = data.name.replace(/-/g, ' ');
    document.getElementById('miType').textContent = data.type.name.toUpperCase();
    document.getElementById('miPower').textContent = data.power || '---';
    document.getElementById('miPP').textContent = data.pp || '---';
    document.getElementById('miClass').textContent = data.damage_class.name;
    
    const englishDesc = data.effect_entries.find(e => e.language.name === 'en');
    const descText = englishDesc ? englishDesc.short_effect : "No description available.";
    document.getElementById('miDesc').textContent = descText;
    
    showPanel(el.moveInfoResult);
    speak(data.name.replace(/-/g, ' ') + '. ' + descText);
    setStatus('analysis clear');
  } catch(e) {
    showError('MOVE INFRASTRUCTURE FAILURE');
  } finally {
    el.led.classList.remove('live');
  }
}

// ============================================================
// SPEECH OUTPUT
// ============================================================
function speak(text){
  if(!('speechSynthesis' in window)) return;
  if (typeof text !== 'string') return;

  const utter = new SpeechSynthesisUtterance(text);
  const voices = window.speechSynthesis.getVoices();
  const preferredVoice = voices.find(voice => voice.name.toLowerCase().includes('google us english'));
  
  if(preferredVoice) utter.voice = preferredVoice;
  utter.rate = 1.05;
  utter.pitch = 1.1;
  
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utter);
}

if (typeof speechSynthesis !== 'undefined' && speechSynthesis.onvoiceschanged !== undefined) {
  speechSynthesis.onvoiceschanged = speak;
}

// ============================================================
// HISTORY
// ============================================================
function addToHistory(name){
  state.recentSearches = state.recentSearches.filter(n => n !== name);
  state.recentSearches.unshift(name);
  state.recentSearches = state.recentSearches.slice(0, 6);
  renderHistory();
}
function renderHistory(){
  el.history.innerHTML = '';
  state.recentSearches.forEach(name => {
    const btn = document.createElement('button');
    btn.textContent = name.replace(/-/g,' ');
    btn.onclick = () => showStats(name);
    el.history.appendChild(btn);
  });
}

// ============================================================
// SPEECH RECOGNITION (TWO-STAGE STATE ASSISTANT ARCHITECTURE)
// ============================================================
const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let listening = false;
let handsFreeTimer = null;

// Multi-phrase trigger dictionary containing requested single syllables and phonetic buffers
const WAKE_WORDS = ['pokedex', 'poke dex', 'pokédex', 'dex', 'decks', 'text'];
const TIMEOUT_WINDOW = 4500; // Generous 4.5s smart assistant response container

if(SpeechRecognitionAPI){
  recognition = new SpeechRecognitionAPI();
  recognition.lang = 'en-US';
  recognition.interimResults = true; 
  recognition.maxAlternatives = 1;

  recognition.onstart = () => {
    listening = true;
    el.micBtn.classList.add('listening');
    if(!state.wakeModeEnabled) setStatus('listening...');
  };

  recognition.onend = () => {
    listening = false;
    el.micBtn.classList.remove('listening');
    if(state.wakeModeEnabled){
      setTimeout(() => { try{ recognition.start(); }catch(e){} }, 100);
    }
  };

  recognition.onerror = (e) => {
    if(e.error === 'not-allowed') {
      setStatus('mic permission denied');
      state.wakeModeEnabled = false;
      el.wakeToggle.checked = false;
    }
  };

  recognition.onresult = (e) => {
    let interimTranscript = '';
    let finalTranscript = '';

    for (let i = e.resultIndex; i < e.results.length; ++i) {
      if (e.results[i].isFinal) finalTranscript += e.results[i][0].transcript;
      else interimTranscript += e.results[i][0].transcript;
    }

    const currentHearing = (finalTranscript || interimTranscript).toLowerCase().trim();
    if (!currentHearing) return;

    if (state.wakeModeEnabled) {
      // 1. If already awake, process whatever command comes next
      if (state.isAwake) {
        if (finalTranscript && finalTranscript.trim().length > 0) {
          // Double check to make sure the wake word didn't bleed into the command string
          let commandText = finalTranscript.toLowerCase().trim();
          WAKE_WORDS.forEach(w => {
            if (commandText.startsWith(w)) {
              commandText = commandText.replace(w, '').trim();
            }
          });

          if (commandText.length > 0) {
            clearTimeout(handsFreeTimer);
            state.isAwake = false;
            el.led.classList.remove('live');
            el.led.classList.add('armed');
            setStatus('processing command...');
            handleQuery(commandText);
          }
        }
        return;
      }

      // 2. If resting/armed, check if a wake word was spoken
      const foundWake = WAKE_WORDS.find(w => currentHearing.includes(w));
      if (foundWake) {
        // Splitting checks if you muttered the command right after the wake word in one single breath
        const parts = currentHearing.split(foundWake);
        const trailingCommand = parts[parts.length - 1].trim();
        
        if (trailingCommand.length > 0) {
          if (finalTranscript) {
            setStatus('heard: "' + trailingCommand + '"');
            handleQuery(trailingCommand);
          }
        } else {
          // WOKE UP HAPPILY: This opens the 4.5 second window and safely STOPS execution 
          // so it waits for your next sentence instead of scanning nothing.
          state.isAwake = true;
          el.led.classList.remove('armed');
          el.led.classList.add('live'); 
          setStatus('listening... ask a question');
          
          // Clear any background texts from the engine so they don't pollute your upcoming question
          finalTranscript = '';
          interimTranscript = '';

          clearTimeout(handsFreeTimer);
          handsFreeTimer = setTimeout(() => {
            state.isAwake = false;
            el.led.classList.remove('live');
            el.led.classList.add('armed');
            setStatus('hands-free armed (timed out)');
          }, TIMEOUT_WINDOW);
        }
      }
    } else {
      // Standard Manual Push Button Sequence
      if (finalTranscript) {
        setStatus('heard: "' + finalTranscript + '"');
        handleQuery(finalTranscript);
        recognition.stop();
      }
    }
  };

  el.micBtn.addEventListener('click', () => {
    if(state.wakeModeEnabled) return; 
    if(listening){ recognition.stop(); return; }
    try{ recognition.start(); }catch(e){}
  });

  el.wakeToggle.addEventListener('change', (e) => {
    state.wakeModeEnabled = e.target.checked;
    state.isAwake = false;
    if(state.wakeModeEnabled){
      recognition.continuous = true;
      el.micBtn.disabled = true;
      el.led.classList.add('armed');
      el.handsFreeLabel.textContent = 'Hands-free active — say "Dex" or "Pok\u00e9dex"';
      setStatus('hands-free armed...');
      try{ recognition.start(); }catch(err){}
    } else {
      recognition.continuous = false;
      el.micBtn.disabled = false;
      el.led.classList.remove('armed');
      el.led.classList.remove('live');
      el.handsFreeLabel.textContent = 'Hands-free — say "Dex" to activate';
      setStatus('hands-free off');
      try{ recognition.stop(); }catch(err){}
    }
  });
} else {
  el.unsupported.style.display = 'block';
  el.micBtn.disabled = true;
  el.wakeToggle.disabled = true;
}

el.textInput.addEventListener('keydown', (e) => {
  if(e.key === 'Enter' && el.textInput.value.trim()){
    handleQuery(el.textInput.value.trim());
    el.textInput.value = '';
  }
});

showIdle();