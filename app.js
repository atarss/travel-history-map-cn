const MAP_BASE = './data/maps/';
const REGION_CODES = new Set([110000,120000,130000,140000,150000,210000,220000,230000,310000,320000,330000,340000,350000,360000,370000,410000,420000,430000,440000,450000,460000,500000,510000,520000,530000,540000,610000,620000,630000,640000,650000,710000,810000,820000]);
const WHOLE_REGIONS = new Set([110000,120000,310000,500000,710000,810000,820000]);
const STORAGE_KEY = 'travel-atlas-cn:v1';
const SCORE_LABELS = ['未访问', '路过', '访问', '住宿', '长居'];
let level='province', selected=null, focusedProvince='', expandedProvince='', labelsVisible=false;
let provinceFeatures=[], cityFeatures=[], records=readRecords(), resizeFrame;

const $ = selector => document.querySelector(selector);
const stage = $('#map-stage');
function normaliseRecords(raw) { return Object.fromEntries(Object.entries(raw||{}).map(([id,record])=>{ const score=Number(record?.score??(record?.visited?2:0)); return [id,{score:Number.isFinite(score)?Math.max(0,Math.min(4,score)):0}]; }).filter(([,record])=>record.score>0)); }
function readRecords() { try { return normaliseRecords(JSON.parse(localStorage.getItem(STORAGE_KEY))); } catch { return {}; } }
function save() { localStorage.setItem(STORAGE_KEY,JSON.stringify(records)); updateStats(); renderNavigator(); renderMap(); }
function featureId(feature) { return String(feature.properties.adcode); }
function provinceCode(id) { return String(id).slice(0,2)+'0000'; }
function activeFeatures() { return level==='province'?provinceFeatures:cityFeatures; }
function scoreById(id) { return Number(records[String(id)]?.score)||0; }
function scoreOf(feature) { return scoreById(featureId(feature)); }
function provinceFeature(code) { return provinceFeatures.find(feature=>featureId(feature)===String(code)); }
function provinceName(code) { return provinceFeature(code)?.properties.name||''; }

async function loadMaps() {
  const data=await fetch(`${MAP_BASE}100000_full.json`).then(response=>response.json());
  provinceFeatures=data.features.filter(feature=>REGION_CODES.has(Number(feature.properties.adcode)));
  renderNavigator(); renderMap(); updateStats();
}
async function loadCities() {
  if(cityFeatures.length)return;
  stage.innerHTML='<div class="loading">正在载入市级边界…</div>';
  const codes=[...REGION_CODES].filter(code=>!WHOLE_REGIONS.has(code));
  const maps=await Promise.all(codes.map(code=>fetch(`${MAP_BASE}${code}_full.json`).then(response=>response.json())));
  cityFeatures=[...provinceFeatures.filter(feature=>WHOLE_REGIONS.has(Number(feature.properties.adcode))),...maps.flatMap(map=>map.features)];
}

function flattenCoordinates(geometry) {
  const output=[]; const visit=item=>typeof item[0]==='number'?output.push(item):item.forEach(visit); visit(geometry.coordinates); return output;
}
function boundsFor(features,viewport) {
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  for(const feature of features) for(const [x,y] of flattenCoordinates(feature.geometry)) {
    if(y<16)continue;
    minX=Math.min(minX,x); maxX=Math.max(maxX,x); minY=Math.min(minY,y); maxY=Math.max(maxY,y);
  }
  const geographicWidth=(maxX-minX)*.79, geographicHeight=maxY-minY;
  const scale=Math.min((viewport.width-viewport.padding*2)/geographicWidth,(viewport.height-viewport.padding*2)/geographicHeight);
  const drawnWidth=geographicWidth*scale, drawnHeight=geographicHeight*scale;
  return {minX,maxY,scale,offsetX:(viewport.width-drawnWidth)/2,offsetY:(viewport.height-drawnHeight)/2};
}
function projectPoint([x,y],bounds) { return [(bounds.offsetX+(x-bounds.minX)*bounds.scale*.79).toFixed(2),(bounds.offsetY+(bounds.maxY-y)*bounds.scale).toFixed(2)]; }
function pathFor(feature,bounds) {
  const ring=points=>points.map((point,index)=>`${index?'L':'M'}${projectPoint(point,bounds).join(' ')}`).join(' ')+'Z';
  return feature.geometry.type==='Polygon'?feature.geometry.coordinates.map(ring).join(' '):feature.geometry.coordinates.flat().map(ring).join(' ');
}
function visibleFeatures() {
  if(level==='city'&&focusedProvince) return cityFeatures.filter(feature=>provinceCode(featureId(feature))===focusedProvince);
  return activeFeatures();
}
function labelFor(feature,bounds) {
  const center=feature.properties.centroid||feature.properties.center; if(!center)return '';
  const [x,y]=projectPoint(center,bounds), cityClass=level==='city'?' city-label':'';
  return `<text class="map-label${cityClass}" x="${x}" y="${y}">${feature.properties.name.replace(/(特别行政区|壮族自治区|回族自治区|维吾尔自治区|自治区|省|市)$/,'')}</text>`;
}
function renderMap() {
  if(!activeFeatures().length)return;
  const features=visibleFeatures(); if(!features.length)return;
  const viewport={width:Math.max(760,stage.clientWidth||1000),height:Math.max(500,stage.clientHeight||650),padding:34};
  const bounds=boundsFor(features,viewport);
  const paths=features.map(feature=>{ const id=featureId(feature),score=scoreOf(feature),classes=['region',`score-${score}`,selected===id?'selected':''].filter(Boolean).join(' '); return `<path class="${classes}" data-id="${id}" d="${pathFor(feature,bounds)}" tabindex="0" role="button" aria-label="${feature.properties.name}，${SCORE_LABELS[score]}，${score} 分"></path>`; }).join('');
  const outlineFeatures=level==='city'?(focusedProvince?[provinceFeature(focusedProvince)].filter(Boolean):provinceFeatures):[];
  const outlines=outlineFeatures.map(feature=>`<path class="province-outline" d="${pathFor(feature,bounds)}"></path>`).join('');
  const labels=labelsVisible?features.map(feature=>labelFor(feature,bounds)).join(''):'';
  stage.innerHTML=`<svg viewBox="0 0 ${viewport.width} ${viewport.height}" aria-label="中国${level==='province'?'省级':'市级'}行政区地图"><g>${paths}</g><g>${outlines}</g><g>${labels}</g></svg>`;
  stage.querySelectorAll('.region').forEach(element=>{ element.addEventListener('click',()=>selectRegion(element.dataset.id)); element.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();selectRegion(element.dataset.id);}}); });
}

function resetSelection() { selected=null; $('#editor-form').hidden=true; $('#editor-title').textContent='尚未选择地区'; $('#editor-description').textContent='点击地图或行政区目录开始记录。'; }
function setScorePicker(score) { document.querySelectorAll('.status-option').forEach(button=>button.classList.toggle('active',Number(button.dataset.score)===score)); }
function selectRegion(id) {
  const feature=activeFeatures().find(item=>featureId(item)===String(id)); if(!feature)return;
  selected=String(id); if(level==='city'&&!WHOLE_REGIONS.has(Number(id)))expandedProvince=provinceCode(id); $('#editor-title').textContent=feature.properties.name;
  $('#editor-description').textContent=level==='city'&&WHOLE_REGIONS.has(Number(id))?'该地区按整体记录，不再向下细分。':'选择最符合这段旅行的状态。';
  $('#editor-form').hidden=false; setScorePicker(scoreOf(feature)); renderNavigator(); renderMap();
}
function updateSelected(score) { if(!selected)return; const next=Number(score); if(next)records[selected]={score:next}; else delete records[selected]; save(); selectRegion(selected); }

function provinceSummary(code) {
  const children=cityFeatures.filter(feature=>provinceCode(featureId(feature))===String(code));
  const marked=children.filter(feature=>scoreOf(feature)>0); return {marked:marked.length,score:marked.length?Math.max(...marked.map(scoreOf)):0};
}
function makeRegionItem(feature,{directory=false,subtitle=''}={}) {
  const id=featureId(feature), score=directory&&level==='city'?provinceSummary(id).score:scoreOf(feature);
  const button=document.createElement('button'); button.type='button'; button.className=`region-item${selected===id?' active':''}${directory&&expandedProvince===id?' expanded':''}`; button.dataset.id=id; button.setAttribute('role','option');
  button.innerHTML=`<i class="region-score-dot score-${score}"></i><span>${feature.properties.name}</span>${directory?'<span class="chevron">›</span>':`<small>${subtitle||SCORE_LABELS[score]}</small>`}`;
  button.addEventListener('click',()=>{ if(directory&&level==='city'&&!WHOLE_REGIONS.has(Number(id))) toggleProvince(id); else { const parent=provinceCode(id); if(level==='city'&&!directory&&expandedProvince!==parent){expandedProvince=parent;focusedProvince=parent;$('#region-search').value='';} selectRegion(id); } }); return button;
}
function renderNavigator() {
  if(!provinceFeatures.length)return;
  const list=$('#region-list'), query=$('#region-search').value.trim().toLowerCase(); list.replaceChildren();
  $('#reset-view-button').hidden=!(level==='city'&&focusedProvince); $('#region-back-button').hidden=!(level==='city'&&expandedProvince);
  $('#navigator-title').textContent='选择地区'; $('#region-search').placeholder=level==='province'?'搜索省级地区':'搜索省或市';
  const ordered=features=>features.slice().sort((a,b)=>Number(featureId(a))-Number(featureId(b)));
  if(level==='province') {
    const matches=ordered(provinceFeatures.filter(feature=>feature.properties.name.toLowerCase().includes(query)));
    matches.forEach(feature=>list.append(makeRegionItem(feature))); if(!matches.length)list.innerHTML='<p class="region-list-empty">没有匹配的行政区</p>';
  } else if(query) {
    const provinceMatches=provinceFeatures.filter(feature=>feature.properties.name.toLowerCase().includes(query));
    const cityMatches=cityFeatures.filter(feature=>feature.properties.name.toLowerCase().includes(query));
    ordered(provinceMatches).forEach(feature=>list.append(makeRegionItem(feature,{directory:!WHOLE_REGIONS.has(Number(featureId(feature)))})));
    ordered(cityMatches).forEach(feature=>list.append(makeRegionItem(feature,{subtitle:provinceName(provinceCode(featureId(feature)))})));
    if(!provinceMatches.length&&!cityMatches.length)list.innerHTML='<p class="region-list-empty">没有匹配的行政区</p>';
  } else {
    ordered(provinceFeatures).forEach(province=>{
      const code=featureId(province), isWhole=WHOLE_REGIONS.has(Number(code)); list.append(makeRegionItem(province,{directory:!isWhole}));
      if(expandedProvince===code&&!isWhole) {
        const children=document.createElement('div'); children.className='city-children';
        ordered(cityFeatures.filter(feature=>provinceCode(featureId(feature))===code)).forEach(city=>children.append(makeRegionItem(city)));
        list.append(children);
      }
    });
  }
  requestAnimationFrame(()=>list.querySelector('.region-item.active')?.scrollIntoView({block:'nearest'}));
}
function toggleProvince(code) { const next=expandedProvince===String(code)?'':String(code); expandedProvince=next; focusedProvince=next; if(selected&&provinceCode(selected)!==next)resetSelection(); $('#region-search').value=''; renderNavigator(); renderMap(); }
function resetMapView() { focusedProvince=''; renderNavigator(); renderMap(); }
function returnToProvinceList() { focusedProvince=''; expandedProvince=''; resetSelection(); $('#region-search').value=''; renderNavigator(); renderMap(); }
function updateStats() {
  const features=activeFeatures(),count=features.filter(feature=>scoreOf(feature)>0).length,total=features.reduce((sum,feature)=>sum+scoreOf(feature),0),percent=features.length?Math.round(count/features.length*100):0;
  $('#visited-count').textContent=count; $('#visited-unit').textContent=`/ ${features.length} 个${level==='province'?'省级地区':'市级地区'}`; $('#progress-bar').style.width=`${percent}%`; $('#coverage-text').textContent=count?`已点亮 ${percent}%`:'开始点亮你的地图'; $('#total-score').textContent=total; $('#score-max').textContent=`/ ${features.length*4} 分`;
}
async function setLevel(next) {
  if(next===level)return; level=next; focusedProvince=''; expandedProvince=''; resetSelection(); $('#region-search').value='';
  document.querySelectorAll('.level-button').forEach(button=>button.classList.toggle('active',button.dataset.level===level));
  if(level==='city')await loadCities(); renderNavigator(); renderMap(); updateStats();
}
function exportRecords() { const blob=new Blob([JSON.stringify({version:1,exportedAt:new Date().toISOString(),records},null,2)],{type:'application/json'}),link=document.createElement('a'); link.href=URL.createObjectURL(blob); link.download='我的中国旅行记录.json'; link.click(); URL.revokeObjectURL(link.href); }

document.querySelectorAll('.level-button').forEach(button=>button.addEventListener('click',()=>setLevel(button.dataset.level)));
document.querySelectorAll('.status-option').forEach(button=>button.addEventListener('click',()=>updateSelected(button.dataset.score)));
$('#region-search').addEventListener('input',renderNavigator); $('#region-back-button').addEventListener('click',returnToProvinceList); $('#reset-view-button').addEventListener('click',resetMapView);
$('#label-toggle').addEventListener('change',event=>{labelsVisible=event.target.checked;renderMap();}); $('#export-button').addEventListener('click',exportRecords);
$('#import-input').addEventListener('change',async event=>{const file=event.target.files[0];if(!file)return;try{const imported=JSON.parse(await file.text());if(!imported.records||typeof imported.records!=='object')throw Error();records=normaliseRecords(imported.records);save();if(selected)selectRegion(selected);}catch{alert('这不是有效的旅行记录文件。');}event.target.value='';});
new ResizeObserver(()=>{cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(renderMap);}).observe(stage);
loadMaps().catch(()=>stage.innerHTML='<div class="loading">地图数据载入失败。请通过静态服务器打开此页面。</div>');
