// DOGSKIN Voice - the screens of the Android app. GPL-3.0.
// Everything real happens in DogskinActivity.java: DS.call(name, json) asks for something, app.init / app.got / app.chat bring the answer.
const NONE=[0,0,0,0,0,0,60,0,0,0,0,0,250,0,100];
// the value on the screen -> where the app keeps it: b yes/no, n number, or the words of a list
const K={output:['ds_output','n',100],v_near:['ds_vol_near','n',100],v_world:['ds_vol_world','n',100],v_group:['ds_vol_group','n',100],v_call:['ds_vol_call','n',100],
 level:['ds_level','b',1],duck:['ds_duck','b',1],speaker:['ds_speaker_full','b',1],bass:['ds_bass','n',0],speech:['ds_speech','n',0],treble:['ds_treble','n',0],spatial:['ds_spatial','b',1],width:['ds_width','n',100],balance:['ds_balance','n',0],
 boost:['inputVolume','n',100],talk:['audioInputMethod',['voiceActivity','ptt','continuous'],0],thr:['vadThreshold','n',50],noise:['ds_noise',['0','-15','-25','-35','-45'],2],echo:['ds_echo','b',1],agc:['ds_agc','b',1],hp:['ds_highpass','b',1],gate:['ds_gate','n',0],
 float:['ds_mic_button','b',1],fsize:['ds_mic_button_size','n',52],falpha:['ds_mic_button_alpha','n',100],fxOn:['ds_fx_on','b',0],quick:['ds_fx_quick','b',1],
 awake:['stay_awake','b',0],notify:['chatNotify','b',1],readout:['useTts','b',1],half:['half_duplex','b',0],tcp:['forceTcp','b',0],again:['autoReconnect','b',1],rate:['input_bitrate',[24000,40000,72000],1]};
const S={page:'home',tab:'hear',name:'',all:false,more:false,fx:[...NONE],my:{},names:{},pins:[],people:{},servers:[],srv:-1,certs:[],cert:-1,chat:[],unread:0};
for(const k in K)S[k]=K[k][2];
let N={conn:0,try:{s:0}},U=[],FLOAT=true,VERSION='';
var app={};
{
const main=document.getElementById('app'),nav=document.getElementById('nav'),over=document.getElementById('over'),$=q=>main.querySelector(q);
const call=(n,o)=>{try{DS.call(n,JSON.stringify(o||{}))}catch(e){console.log('no app: '+n)}};
const put=(...ks)=>{const o={};for(const k of ks){if(k==='fx')o.ds_fx=S.fx.join(',');else if(k==='name')o.ds_name=S.name;else{const t=K[k][1];o[K[k][0]]=t==='b'?!!S[k]:t==='n'?S[k]:t[S[k]]}}call('set',o)};
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const P={room:'<path d="M4 11v3M8 7v11M12 4v16M16 8v9M20 11v3"/>',voice:'<path d="M4 5c5 2 11 2 16 0v7c0 5-4 8-8 8s-8-3-8-8V5ZM8 10.5h2M14 10.5h2M9 15c2 1.5 4 1.5 6 0"/>',mix:'<path d="M5 20v-7M5 9V4M12 20v-5M12 11V4M19 20v-9M19 7V4M2.5 13h5M9.5 11h5M16.5 7h5"/>',more:'<path d="M4 7h16M4 12h16M4 17h16"/>',
 mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>',micoff:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M4 3l16 18"/>',ear:'<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',earoff:'<path d="M4 15v-3a8 8 0 0 1 16 0v3M4 3l16 18"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',
 out:'<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/>',play:'<path d="M8 5v14l11-7Z"/>',rec:'<circle cx="12" cy="12" r="7" fill="currentColor"/>',stop:'<rect x="6" y="6" width="12" height="12" rx="2"/>',pick:'<path d="M4 12h3l2-6 4 12 3-8 1 2h3"/>',back:'<path d="M15 5l-7 7 7 7"/>',go:'<path d="M9 5l7 7-7 7"/>',plus:'<path d="M12 5v14M5 12h14"/>',trash:'<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',srv:'<rect x="4" y="4" width="16" height="7" rx="2"/><rect x="4" y="13" width="16" height="7" rx="2"/><path d="M8 7.5h.01M8 16.5h.01"/>',chat:'<path d="M4 5h16v11H10l-5 4v-4H4Z"/>',key:'<circle cx="8" cy="14" r="4"/><path d="M11 11l8-8M16 6l3 3"/>',gear:'<circle cx="12" cy="12" r="3.5"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M18.4 5.6l-2.2 2.2M7.8 16.2l-2.2 2.2"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',send:'<path d="M4 12 20 4l-5 16-4-7Z"/>',edit:'<path d="M4 20l1-5L16 4l4 4L9 19Z"/>',ok:'<path d="M5 13l4 4L19 7"/>'};
const ic=(n,s=26)=>`<svg class="i" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`,mask=(id,s)=>`<img src="m/${id}.webp" width="${s}" height="${s}" alt="" draggable="false">`;
const same=(a,b)=>a.every((v,i)=>v===b[i]),voice=()=>VOICES.find(v=>same(v[2],S.fx)),vid=()=>voice()?.[0]||'normal',vname=()=>!S.fxOn||same(S.fx,NONE)?'เสียงเดิม':voice()?.[1]||'ปรับเอง';
const QK=()=>[...[1,2,3].filter(n=>S.my[n]).map(n=>({p:n,n:S.names[n]||'ชุด '+n,v:S.my[n]})),...S.pins.map(i=>VOICES.find(v=>v[0]===i)).filter(Boolean).map(v=>({p:v[0],n:v[1],v:v[2]}))].slice(0,8),face=(p,s)=>typeof p==='number'?`<span class="num">${p}</span>`:mask(p,s),now=()=>S.fxOn?S.fx:NONE,
quickTiles=(a,s)=>[{p:'normal',n:'เสียงเดิม',v:NONE},...QK()].map(q=>`<button data-a="${a}:${q.p}" aria-pressed="${same(q.v,now())}">${face(q.p,s)}${esc(q.n)}</button>`).join(''),
quickSec=()=>{const v=voice(),in_=v&&S.pins.includes(v[0]),n=QK().length;return `<div class="sec"><h2>เปลี่ยนเสียงกลางเกม</h2>${tg('quick','ปุ่มเปลี่ยนเสียงใต้ปุ่มไมค์ลอย','แตะแล้วเลือกเสียง เปลี่ยนทันทีไม่ต้องออกจากเกม')}${S.quick?(n?`<div class="qk">${quickTiles('q',40)}</div>`:'<p>ยังไม่มีเสียงในปุ่ม เลือกเสียงด้านบนแล้วกดเพิ่ม หรือบันทึกชุดของฉันไว้ ปุ่มจะขึ้นเอง</p>')+(!v?'<p>เสียงที่ปรับเอง ให้บันทึกลงชุดของฉันด้านล่าง แล้วจะขึ้นในปุ่มเอง</p>':v[0]==='normal'?'':in_?`<button class="btn" data-a="unpin:${v[0]}">เอา${v[1]}ออกจากปุ่มลอย</button>`:n>=8?'<p>เต็มแล้ว ใส่ได้ 8 เสียง เอาบางเสียงออกก่อน</p>':`<button class="btn y" data-a="pin:${v[0]}">เพิ่ม${v[1]}ลงปุ่มลอย</button>`):''}</div>`},
mySec=()=>`<div class="sec"><h2>ชุดของฉัน</h2>${[1,2,3].map(n=>`<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="btn ${S.my[n]?'y':''}" data-a="use:${n}">${S.my[n]?esc(S.names[n]||'ใช้ชุด '+n):'ชุด '+n+' ว่าง'}</button><button class="btn" data-a="save:${n}">${S.my[n]?'บันทึกทับ':'บันทึกลงชุด '+n}</button></div>`).join('')}<p>ปรับจนชอบแล้วบันทึก ชุดที่บันทึกจะขึ้นในปุ่มลอยให้เอง</p></div>`;
// ------------------------------------------------------------ parts
const pc=v=>v+'%',sg=v=>(v>0?'+':'')+v,am=v=>v?String(v):'ปิด';
const FMT={output:pc,v_near:pc,v_world:pc,v_group:pc,v_call:pc,width:pc,boost:pc,falpha:pc,bass:sg,speech:sg,treble:sg,thr:String,fsize:String,gate:am,balance:v=>Math.abs(v)<4?'กลาง':v<0?'ซ้าย '+-v:'ขวา '+v,noise:v=>['ปิด','เบา','ปานกลาง','แรง','แรงมาก'][v]};
const FX=[['เสียงสูง - ต่ำ',0,-24,24,v=>v?sg(v/2):'เดิม'],['ขนาดตัว',1,-100,100,v=>v?(v>0?'ใหญ่ ':'เล็ก ')+Math.abs(v):'เดิม'],['หุ่นยนต์',2,0,100,am],['กระซิบ',3,0,100,am],['เสียงสั่น',4,0,100,am],['หลายคนพร้อมกัน',10,0,100,am],['เสียงโลหะ',5,0,100,am],['ความถี่เสียงโลหะ',6,20,400,v=>v+' Hz'],['เสียงแตก',7,0,100,am],['เกมเก่า',8,0,100,am],['เสียงก้อง (Echo)',11,0,100,am],['เสียงก้องห่างกัน',12,80,600,v=>v+' ms'],['ห้องใหญ่ (Reverb)',13,0,100,am],['ความดัง',14,50,200,pc]];
const fmt=(k,v)=>k.startsWith('fx:')?FX.find(f=>f[1]==k.slice(3))[4](v):k.startsWith('who:')?(v?v+'%':'ปิดเสียง'):FMT[k](v);
const val=k=>k.startsWith('fx:')?S.fx[k.slice(3)]:k.startsWith('who:')?S.people[k.slice(4)]??100:S[k];
const rng=(k,l,a,b)=>{const v=val(k);return `<input type="range" aria-label="${esc(l)}" data-k="${esc(k)}" min="${a}" max="${b}" value="${v}" aria-valuetext="${fmt(k,v)}" style="--v:${(v-a)/(b-a)*100}%">`};
const sl=(k,l,a,b)=>`<div class="sl"><div><span>${esc(l)}</span><output>${fmt(k,val(k))}</output></div>${rng(k,l,a,b)}</div>`;
const fad=(k,l,b)=>`<label><output>${fmt(k,val(k))}</output><span class="v">${rng(k,l,0,b)}</span>${l}</label>`;
const tg=(k,l,d)=>`<button class="tg" role="switch" aria-checked="${!!S[k]}" data-t="${k}"><div><b>${l}</b>${d?`<small>${d}</small>`:''}</div><span class="sw"></span></button>`;
const ch=(a,list,on)=>`<div class="ch">${list.map((l,i)=>`<button data-a="${a}:${i}" aria-pressed="${i===on}">${l}</button>`).join('')}</div>`;
const row=(a,i,b,s,r)=>`<button class="row" data-a="${a}">${ic(i)}<div><b>${esc(b)}</b>${s?`<small>${esc(s)}</small>`:''}</div>${r??ic('go',20)}</button>`;
const top=(t,b='more',r='')=>`<div class="top"><button data-a="go:${b}" aria-label="กลับ">${ic('back')}</button><h1>${t}</h1>${r}</div>`;
const head=(t,s)=>`<div class="head low"><h1>${t}</h1><div class="soft">${s||''}</div></div>`;
const reset=k=>`<div class="sec"><button class="btn" data-a="reset:${k}">คืนค่าเริ่มต้นหน้านี้</button></div>`;
const SV=()=>S.servers.find(s=>s.i===S.srv)||S.servers[0],IN=()=>N.conn===2,heard=u=>u.h==='all'||u.h==='call'||u.h==='world'||u.h==='group'||u.h==='near'&&u.d<=u.r;
// ------------------------------------------------------------ pages
const PG={
home:()=>IN()?PG.room():N.conn===3&&N.again?PG.lost():(s=>`<div class="hero"><img src="ahome.webp" alt="โลโก้ DOGSKIN กับหมาขาวดำผูกผ้าพันคอแดง"></div><form class="join" id="jf">
<button type="button" class="srv" data-a="${s?'go:servers':'srv+'}"><div><b>${s?'เซิร์ฟเวอร์ '+esc(s.n):'ยังไม่มีเซิร์ฟเวอร์'}</b><small>${s?esc(s.a)+' พอร์ต '+s.p:'<span class="gold">แตะเพื่อใส่ IP และพอร์ต</span>'}</small></div>${ic(s?'go':'plus',22)}</button>
<label class="field">ชื่อ Xbox ของเรา<input type="text" id="nm" value="${esc(S.name)}" placeholder="เหมือนชื่อในเกมทุกตัว" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="40" enterkeyhint="go"></label>
<button class="btn r" style="min-height:64px;font-size:21px" id="jb"></button></form>`)(SV()),
lost:()=>`<div class="hero"><img src="ahome.webp" alt="โลโก้ DOGSKIN"></div><div class="join"><h2>หลุดจากห้อง กำลังต่อใหม่</h2><p class="soft">ตรวจเน็ตของเรา พอเน็ตกลับมาจะเข้าห้องให้เอง</p><button class="btn" data-a="leave2">หยุดต่อ</button></div>`,
room:()=>`<div class="head"><h1>ใกล้ตัวเรา</h1><div class="soft" id="cnt"></div><button class="leave" data-a="leave">${ic('out',20)}ออกจากห้อง</button><img src="dogbust.webp" alt=""></div>
<div id="tip"></div><div class="scroll"><div class="who" id="who"></div></div>
<div class="ms" id="ms"></div>
<div class="dock"><button class="sd" id="df" data-a="deaf"></button><button class="mic" id="mc"></button><button class="sd" data-a="go:voice" id="vc"></button></div>`,
voice:()=>`<div class="now">${mask(S.fxOn?vid():'normal',104)}<div style="flex:1"><p>เพื่อนได้ยินเสียง</p><h1 class="gold">${vname()}</h1></div></div>
<div class="scroll"><div class="sec" style="padding-top:0">${tg('fxOn','ใช้ตอนคุยจริง','ปิดไว้ เพื่อนจะได้ยินเสียงเดิมของเรา')}</div>
<div class="g">${VOICES.slice(0,S.all?99:12).map(v=>`<button data-a="v:${v[0]}" aria-pressed="${same(v[2],S.fx)}">${mask(v[0],48)}${v[1]}</button>`).join('')}</div>
<div class="sec">${S.all?'':`<button class="btn" data-a="all">ดูครบทั้ง 22 เสียง</button>`}</div>
${quickSec()}
<div class="sec"><h2>ปรับเสียงเอง</h2>${FX.slice(0,2).map(f=>sl('fx:'+f[1],f[0],f[2],f[3])).join('')}
${S.more?FX.slice(2).map(f=>sl('fx:'+f[1],f[0],f[2],f[3])).join('')+'<h2>เสียงเหมือนผ่าน</h2>'+ch('band',['ไม่มี','วิทยุ','โทรศัพท์','ใต้น้ำ','โทรโข่ง'],S.fx[9]):`<button class="btn" data-a="more">เอฟเฟกต์ทั้งหมด</button>`}</div>
${mySec()}${reset('voice')}</div>
<div class="try"><button class="btn" id="rec" data-a="rec"></button><button class="btn r" id="try" data-a="try"></button></div>`,
mix:()=>head('ปรับเสียง',{hear:'เสียงที่เราได้ยิน',tone:'โทนและทิศทางเสียงเพื่อน',mic:'เสียงเราที่ส่งไปหาเพื่อน'}[S.tab])+`<div class="tabs" role="tablist">${[['hear','ได้ยิน'],['tone','โทน'],['mic','ไมค์']].map(t=>`<button role="tab" aria-selected="${t[0]===S.tab}" data-a="tab:${t[0]}">${t[1]}</button>`).join('')}</div><div class="scroll">${TAB[S.tab]()}</div>`,
more:()=>head('อื่นๆ',IN()?'อยู่ในห้อง ชื่อ '+esc(N.me?N.me.n:S.name):'ยังไม่ได้เข้าห้อง')+`<div class="scroll">${row('go:servers','srv','เซิร์ฟเวอร์',SV()?SV().n:'ยังไม่ได้ใส่')}${row('go:chat','chat','แชต',S.unread?S.unread+' ข้อความใหม่':'พิมพ์คุยกับคนในห้อง')}${row('go:certs','key','ใบรับรองของเรา','บัตรประจำตัวของเครื่องนี้')}${row('go:settings','gear','ตั้งค่าแอป','หน้าจอ แจ้งเตือน เน็ต')}${row('go:about','info','เกี่ยวกับแอป','เวอร์ชัน '+esc(VERSION))}</div>`,
servers:()=>top('เซิร์ฟเวอร์',IN()?'more':'home',`<button data-a="srv+" aria-label="เพิ่มเซิร์ฟเวอร์">${ic('plus')}</button>`)+`<div class="scroll">${S.servers.map(s=>`<div style="display:flex;align-items:center">${row('srv:'+s.i,'srv',s.n,s.a+' พอร์ต '+s.p,s===SV()?`<span class="gold">${ic('ok')}</span>`:'')}<button data-a="srvx:${s.i}" aria-label="แก้ไข ${esc(s.n)}" style="width:56px;height:56px;display:grid;place-items:center;flex:none">${ic('edit',22)}</button></div>`).join('')||'<p class="empty">ยังไม่มีเซิร์ฟเวอร์ กดเครื่องหมายบวกด้านบนเพื่อใส่ IP และพอร์ต</p>'}</div>`,
chat:()=>top('แชต')+`<div class="scroll" id="cs"><div class="msgs" id="cm"></div></div><form class="say" id="cf"><input type="text" id="ct" placeholder="${IN()?'พิมพ์ข้อความ':'เข้าห้องก่อนถึงส่งได้'}" aria-label="ข้อความ" autocomplete="off" maxlength="500"><button class="btn r" aria-label="ส่ง">${ic('send')}</button></form>`,
certs:()=>top('ใบรับรองของเรา')+`<div class="scroll"><div class="sec"><p>เซิร์ฟเวอร์ใช้ใบรับรองจำว่าเป็นเรา ถ้าเปลี่ยนใบ ต้องพิมพ์ /dogskin:voice ในเกมอีกครั้ง</p></div>${S.certs.map(c=>row('cert:'+c.i,'key',c.n,c.i===S.cert?'กำลังใช้':'แตะเพื่อเลือก',c.i===S.cert?`<span class="gold">${ic('ok')}</span>`:'')).join('')||'<p class="empty">ยังไม่มีใบรับรอง</p>'}<div class="sec"><button class="btn" data-a="cert+">สร้างใบใหม่</button><button class="btn" data-a="open:certIn">นำเข้าจากไฟล์</button><button class="btn" data-a="open:certOut">สำรองเป็นไฟล์</button></div></div>`,
settings:()=>top('ตั้งค่าแอป')+`<div class="scroll"><div class="sec">${tg('awake','ไม่ให้จอดับ','ตอนเปิดแอปนี้อยู่')}${tg('notify','แจ้งเตือนข้อความ','มีข้อความใหม่ในแชต')}${tg('readout','อ่านข้อความออกเสียง','ใช้เสียงของมือถือ')}${tg('again','หลุดแล้วต่อใหม่เอง','ลองเข้าห้องให้อีกครั้ง')}${tg('half','พูดทีละคน','ปิดเสียงเพื่อนตอนเรากำลังพูด')}${tg('tcp','ใช้ TCP','เปิดเฉพาะตอนเน็ตเข้าไม่ได้ เสียงจะช้าลง มีผลตอนเข้าห้องครั้งหน้า')}</div><div class="sec"><h2>คุณภาพเสียงที่ส่ง</h2>${ch('rate',['ประหยัดเน็ต','ปกติ','ชัดสุด'],S.rate)}</div><div style="margin-top:14px">${row('open:settings','gear','ตั้งค่าขั้นสูง','ปุ่มกดพูด Tor ภาษา และอื่นๆ')}${row('open:old','room','หน้าจอแบบเก่า','ดูห้องย่อยและรายชื่อเซิร์ฟสาธารณะ')}</div><div class="sec"><button class="btn" data-a="wipe">รีเซ็ตแอปทั้งหมด</button></div></div>`,
credits:()=>top('เครดิตและกติกา','about')+`<div class="scroll"><div class="sec"><h2>ซอฟต์แวร์ที่ใช้</h2><p>แอปนี้ดัดแปลงจาก Mumla และ Humla (GPL v3) โดย Daniel Lublin, Andrew Comminos และผู้ร่วมพัฒนา</p><p>บางส่วนดัดแปลงจาก VoiceCraft (GPL v3) โดย SineVector241, Miniontoby และผู้ร่วมพัฒนา</p><p>เสียงผ่าน Mumble (BSD-3) โดย The Mumble Developers</p><p>ตัดเสียงรบกวนด้วย RNNoise (BSD-3) โดย Mozilla, Jean-Marc Valin, Xiph.Org Foundation, Mark Borgerding</p><p>รูปเสียงจาก Fluent Emoji (MIT) โดย Microsoft ตัวหนังสือ Kanit และ Sarabun (SIL OFL 1.1) โดย Cadson Demak และ Suppakit Chalermlarp</p></div><div class="sec"><h2>สัญญาอนุญาต</h2><p>แอปนี้เป็นซอฟต์แวร์เสรีตาม GNU GPL เวอร์ชัน 3 ใช้ แก้ไข และแจกต่อได้ตามเงื่อนไขของสัญญา ไม่มีการรับประกันใดๆ อ่านฉบับเต็มได้ที่ gnu.org/licenses/gpl-3.0 ซอร์สโค้ดอยู่ที่เดียวกับที่โหลดแอปนี้ หรือขอได้ฟรีจากผู้ดูแล</p><p>ชื่อและโลโก้ DOGSKIN เป็นของทีม DOGSKIN งานที่ดัดแปลงต้องใช้ชื่ออื่น</p></div><div class="sec"><h2>กติกาเสียง</h2><p>ห้ามด่า คุกคาม เหยียด หรือพูดลามก</p><p>ห้ามเปิดเพลงหรือเสียงดังรบกวนคนอื่น</p><p>จะไลฟ์หรืออัดเสียงที่มีคนอื่นพูด ต้องบอกคนที่อยู่ด้วยก่อน</p><p>ทำผิด แอดมินเตะหรือแบนออกจากห้องเสียงได้</p></div><div class="sec"><h2>ข้อมูลที่ระบบใช้</h2><p>ชื่อ Xbox ตำแหน่ง ทิศที่หัน และมิติในเกม ใช้คำนวณว่าใครได้ยินใคร ใช้แบบสดๆ ไม่เก็บย้อนหลัง</p><p>สถานะไมค์ วงไมค์ กลุ่มเสียง ระดับเสียง และสภาพรอบตัว เช่น ห้อง ถ้ำ ใต้น้ำ ค่าที่ตั้งเองเก็บไว้ในโลกเกม</p><p>ไม่อัดเสียง ปุ่มลองฟังเก็บเสียงไว้ในเครื่องชั่วคราว ออกจากหน้านั้นแล้วหายไป ไม่ขายหรือส่งข้อมูลให้ใคร เสียงผ่านเซิร์ฟเวอร์เสียงไปถึงคนที่ได้ยินเท่านั้น</p><p>เซิร์ฟเวอร์เสียงจดการเข้าออก (ชื่อและ IP) ไว้แก้ปัญหาและกันคนป่วน อยากให้ลบติดต่อผู้ดูแลได้</p></div><div class="sec"><p>ไม่ใช่ผลิตภัณฑ์ทางการของ Minecraft ไม่ได้รับการรับรองหรือเกี่ยวข้องกับ Mojang หรือ Microsoft</p><button class="btn" data-a="open:contact">ติดต่อผู้ดูแลทาง Discord</button></div></div>`,
about:()=>top('เกี่ยวกับแอป')+`<div class="scroll"><div class="sec" style="align-items:center;text-align:center;gap:6px"><div style="height:390px;width:100%;border-radius:24px;background:url(ahome.webp) 50% 100%/cover" role="img" aria-label="โลโก้ DOGSKIN"></div><h2 style="font-size:26px;margin-top:10px">DOGSKIN Voice</h2><p>เวอร์ชัน ${esc(VERSION)}</p></div><div class="sec"><p>พูดคุยตามระยะใน Minecraft Bedrock ยิ่งเดินใกล้ยิ่งได้ยินชัด</p><button class="btn" data-a="go:credits">เครดิตและกติกา</button></div></div>`};
const TAB={
hear:()=>`<div class="sec"><h2>โหมดสำเร็จรูป</h2>${ch('mode',['ปกติ','ลำโพงมือถือ','หูฟัง','เสียงชัด','กลางคืน'],mode())}</div><div class="sec"><h2>ความดัง</h2><div class="mixer">${fad('output','ทุกคน',500)}${fad('v_near','ใกล้ๆ',300)}${fad('v_world','ไมค์โลก',300)}${fad('v_group','ไมค์กลุ่ม',300)}${fad('v_call','ผลึก',300)}</div></div><div class="sec">${tg('level','ช่วยคนพูดเบา','คนที่ไมค์เบาจะดังขึ้นเท่าคนอื่นเอง')}${tg('duck','ลดเสียงเกมตอนมีคนพูด','เสียงเพื่อนจะไม่จมเสียงเกม')}${tg('speaker','เต็มลำโพงเมื่อไม่ใส่หูฟัง','เสียงไม่ติดอยู่ข้างเดียว')}</div>${reset('hear')}`,
tone:()=>`<div class="sec"><h2>โทนเสียงเพื่อน</h2>${sl('bass','ทุ้ม',-12,12)}${sl('speech','เสียงพูด',-12,12)}${sl('treble','แหลม',-12,12)}<p>ฟังไม่ชัด ลองเพิ่มเสียงพูด เสียงบาดหู ลองลดแหลม</p></div><div class="sec"><h2>ซ้าย - ขวา</h2>${tg('spatial','เสียง 3D','ได้ยินจากทิศที่เพื่อนยืนอยู่ ใส่หูฟังชัดสุด')}${sl('width','ความกว้างของเสียง 3D',0,130)}${sl('balance','สมดุลซ้ายขวา',-100,100)}</div><div class="sec"><h2>ทีละคน</h2>${U.length?U.map(u=>sl('who:'+u.k,u.n,0,300)).join('')+'<p>มีผลเฉพาะเครื่องนี้ 0% คือไม่ได้ยินคนนั้น</p>':'<p>เข้าห้องก่อน ชื่อเพื่อนจะขึ้นให้ปรับตรงนี้</p>'}</div>${reset('tone')}`,
mic:()=>`<div class="sec"><h2>ความดังไมค์</h2>${sl('boost','ความแรงไมค์',0,200)}<div class="meter" role="img" aria-label="ระดับเสียง"><i id="mt"></i><b id="ml" style="left:${S.thr}%"></b></div><p>แถบขยับตอนอยู่ในห้องหรือตอนอัด ขีดขาวคือดังเกินนี้ไมค์ถึงเปิด</p><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><button class="btn" id="rec" data-a="rec"></button><button class="btn r" id="try" data-a="try"></button></div></div><div class="sec"><h2>วิธีพูด</h2>${ch('talk',['พูดแล้วเปิดเอง','กดเพื่อพูด','เปิดตลอด'],S.talk)}${S.talk?`<p>${S.talk===1?'กดปุ่มไมค์ค้างไว้แล้วพูด ปล่อยแล้วหยุด':'ส่งเสียงตลอดเวลา กินเน็ตกว่า และเพื่อนได้ยินเสียงรอบตัวเรา'}</p>`:sl('thr','ดังแค่ไหนไมค์ถึงเปิด',0,100)+'<p>คำแรกหาย ให้ลดลง ไมค์เปิดเองตอนไม่ได้พูด ให้เพิ่มขึ้น</p>'}</div><div class="sec"><h2>ทำให้เสียงสะอาด</h2>${sl('noise','ตัดเสียงรบกวน',0,4)}${tg('echo','ตัดเสียงสะท้อนจากลำโพง','เพื่อนจะไม่ได้ยินเสียงตัวเองย้อนกลับ')}${tg('agc','ปรับระดับไมค์อัตโนมัติ','พูดเบาก็ดังขึ้น พูดดังก็ไม่แตก')}${tg('hp','ตัดเสียงลมและพัดลม','ตัดเสียงทุ้ม เสียงกระแทกโต๊ะ')}${sl('gate','ประตูเสียง',0,100)}</div><div class="sec"><h2>ปุ่มไมค์ลอย</h2>${tg('float','แสดงปุ่มลอยบนเกม','แตะเพื่อปิดหรือเปิดไมค์ ลากไปวางตรงไหนก็ได้')}${S.float?`${FLOAT?'':`<button class="btn y" data-a="overlay">อนุญาตให้แสดงทับเกมก่อน</button>`}<div class="scene" id="sc"><button id="fb" tabindex="-1" aria-hidden="true"></button>${S.quick&&QK().length?`<button id="vb" class="vb" tabindex="-1" aria-hidden="true"></button>`:''}</div><p>ปุ่มเล็กใต้ปุ่มไมค์ใช้เปลี่ยนเสียง เลือกเสียงที่จะใส่ได้ในหน้าเปลี่ยนเสียง</p>${sl('fsize','ขนาด',36,96)}${sl('falpha','ความชัด',20,100)}`:''}</div>${reset('mic')}`};
const MK=['output','bass','speech','treble','width','spatial','level','speaker'],MODES=[[100,0,0,0,100,1,1,1],[200,-4,4,1,100,1,1,1],[100,1,0,1,115,1,1,0],[130,-4,6,3,100,1,1,1],[60,-6,2,-2,80,1,1,1]],mode=()=>MODES.findIndex(m=>m.every((v,i)=>+S[MK[i]]===v));
const RS={hear:['output','v_near','v_world','v_group','v_call','level','duck','speaker'],tone:['bass','speech','treble','spatial','width','balance','people'],mic:['boost','talk','thr','noise','echo','agc','hp','gate','float','fsize','falpha'],voice:['fx','fxOn']};
// ------------------------------------------------------------ show
function showTry(){const t=N.try||{s:0},a=document.getElementById('try'),b=document.getElementById('rec');
  if(a){a.innerHTML=t.s===2?ic('stop',24)+'หยุด':ic('play',24)+(S.page==='voice'?'ฟังเสียงนี้':'ฟัง');a.style.opacity=t.r||t.s===2?1:.5}
  if(b){b.innerHTML=t.s===1?ic('stop',24)+'พูดเลย '+(t.left||5):`<span style="color:#FF6A5E;display:flex">${ic('rec',24)}</span>`+(t.r?'อัดใหม่':'อัดเสียง');b.classList.toggle('y',t.s===1)}
  const m=document.getElementById('mt');if(m)m.style.transform=`scaleX(${(t.m||0)/100})`}
const pageName=()=>S.page==='mix'&&S.tab==='mic'?'mic':S.page;
let bodyKey='';
function draw(keepAt){
  const sc0=$('.scroll'),at=keepAt&&sc0?sc0.scrollTop:0;main.innerHTML=PG[S.page]();bodyKey=key();if(!keepAt){main.classList.remove('in');void main.offsetWidth;main.classList.add('in')}
  const sc=$('.scroll');if(at&&sc)sc.scrollTop=at;
  const cur={home:'home',voice:'voice',mix:'mix'}[S.page]||'more';
  nav.innerHTML=[['home','room','ห้องเสียง'],['voice','voice','เปลี่ยนเสียง'],['mix','mix','ปรับเสียง'],['more','more','อื่นๆ']].map(n=>`<button data-a="go:${n[0]}" ${n[0]===cur?'aria-current="page"':''}><span>${ic(n[1],24)}${n[0]==='more'&&S.unread?'<i></i>':''}</span>${n[2]}</button>`).join('');
  showTry();if(S.page==='chat')msgs();if(S.page==='home'){if(IN()){order=[];people();micShow();wireMic()}else joinShow()}if($('#sc'))floatBtn();
}
const key=()=>S.page==='home'?'home'+(IN()?2:N.conn===3&&N.again?3:0):S.page+(S.page==='more'||S.page==='chat'||S.page==='servers'?IN():'');
function go(p){if(!['voice','mix'].includes(p)||p!==S.page)call('try',{do:['voice','mix'].includes(p)?'stop':'forget'});S.page=p;if(p==='chat')S.unread=0;draw();call('page',{p:pageName()})}
let tt;function toast(t){const e=document.getElementById('toast');e.textContent=t;e.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>e.classList.remove('on'),2600)}
let last,onClose=null;function sheet(h,closed){last=document.activeElement;if(last&&last.blur)last.blur();onClose=closed||null;over.innerHTML=`<button class="dim" data-a="close" aria-label="ปิด"></button><div class="sheet" role="dialog" aria-modal="true">${h}</div>`;over.classList.add('on')}
function close(){if(!over.classList.contains('on'))return;const c=onClose;onClose=null;over.innerHTML='';over.classList.remove('on');who=null;if(c)c()}
function joinShow(){const b=$('#jb');if(!b)return;const w=N.conn===1||wait;b.disabled=w&&N.conn!==1;b.style.opacity=1;const t=N.conn===1?'<span class="spin"></span>กำลังเข้าห้อง แตะเพื่อยกเลิก':w?'<span class="spin"></span>กำลังเข้าห้อง':'เข้าห้องเสียง';if(b._x!==t){b._x=t;b.innerHTML=t}}
// ------------------------------------------------------------ room
let order=[],sorted=0;
function people(){
  const box=$('#who');if(!box)return;const now=Date.now();
  if(now-sorted>2500||!order.length){sorted=now; // near ones first; not all the time, or a finger hits the wrong one
    const w=u=>heard(u)?(u.h==='near'?u.d:u.h==='all'?0:-1):u.h==='near'?1000+u.d:5000;order=[...U].sort((a,b)=>w(a)-w(b)||a.n.localeCompare(b.n)).map(u=>u.i)}
  const list=[...order.map(i=>U.find(u=>u.i===i)).filter(Boolean),...U.filter(u=>!order.includes(u.i))];
  if(!list.length){if(!box.querySelector('.empty'))box.innerHTML='<p class="empty">ยังไม่มีเพื่อนในห้อง ชวนมาคุยกันได้เลย</p>'}
  else{const e=box.querySelector('.empty');if(e)e.remove()}
  for(const e of[...box.querySelectorAll('.p')])if(!list.some(u=>u.i==e.dataset.i))e.remove();
  list.forEach((u,n)=>{
    let e=box.querySelector(`[data-i="${u.i}"]`);
    if(!e){e=document.createElement('button');e.className='p';e.dataset.i=u.i;e.dataset.a='who:'+u.i;e.innerHTML=`<span class="f"></span><b></b><span class="w" aria-hidden="true" hidden>${'<i></i>'.repeat(7)}</span><span class="d"></span>`}
    if(box.children[n]!==e)box.insertBefore(e,box.children[n]||null);
    const g=heard(u)&&u.v>0,t=u.t&&g&&!u.q;
    e.classList.toggle('t',t);e.classList.toggle('far',!g);const b=e.querySelector('b');if(b.textContent!==u.n)b.textContent=u.n;
    e.querySelector('.f').style.transform=`scaleX(${g&&!u.q?u.h==='near'?Math.max(.06,1-u.d/Math.max(1,u.r)):1:0})`;e.querySelector('.w').hidden=!t;
    const d=e.querySelector('.d'),x=u.v===0?'<small>เราปิดเสียงไว้</small>':u.q||u.h==='off'?'<small>ปิดไมค์อยู่</small>':u.h==='call'?'<small>คุยผ่านผลึก</small>':u.h==='world'?'<small>ไมค์โลก</small>':u.h==='group'?'<small>ไมค์กลุ่ม</small>':u.h==='all'?'<small>ได้ยินปกติ</small>':u.h==='near'?(heard(u)?`${u.d} <small>บล็อก</small>`:`<small>ไกลเกินไป ${u.d} บล็อก</small>`):'<small>ไม่ได้ยินตอนนี้</small>';
    if(d._x!==x){d._x=x;d.innerHTML=x}});
  $('#cnt').textContent=U.length?'ได้ยิน '+U.filter(u=>heard(u)&&!u.q&&u.v>0&&u.h!=='off').length+' จาก '+U.length+' คน':'อยู่คนเดียว';
  const tip={noGame:'เซิร์ฟเกมยังไม่ส่งตำแหน่งมา ตอนนี้ทุกคนได้ยินกันเท่ากัน',notInGame:'เข้าเกมด้วยชื่อ '+(N.me?N.me.n:'')+' ก่อน เสียงถึงจะดังตามระยะ',otherDevice:'ชื่อนี้เคยใช้กับเครื่องอื่น ถ้าเป็นคุณ พิมพ์ /dogskin:voice ในเกมหนึ่งครั้ง'}[N.game]||(N.game&&N.game!=='ok'?'ยังไม่ได้ข้อมูลจากเกม เสียงจะดังเท่ากันทุกคน':'');
  const e=$('#tip');if(e._x!==tip){e._x=tip;e.innerHTML=tip?`<div class="tip">${ic('info',22)}<span>${esc(tip)}</span></div>`:''}
}
let hold=false;
function micShow(){
  const m=$('#mc'),e=N.me;if(m&&e){
  const off=e.off||e.game||e.server,ptt=S.talk===1,on=ptt?hold:!off,c='mic'+(on||ptt&&!e.game&&!e.server?'':' off')+(e.talk&&!off||hold?' live':'');
  if(m.className!==c)m.className=c;const i=off&&!ptt||e.game?'micoff':'mic';if(m._i!==i){m._i=i;m.innerHTML=ic(i,52)}m.setAttribute('aria-label',ptt?'กดค้างเพื่อพูด':off?'เปิดไมค์':'ปิดไมค์');
  const md=['','ไมค์ใกล้ตัว','ไมค์โลก','ไมค์กลุ่ม'][e.mode]||'ไมค์เปิดอยู่';
  const t=e.deaf?'<span class="gold">ปิดหูอยู่ ไม่ได้ยินใคร</span>':e.server?'<span class="gold">แอดมินปิดไมค์เราไว้</span>':e.game?'<span class="gold">ไมค์ในเกมปิดอยู่ หยิบไมค์ในเกมขึ้นมา</span>':ptt?(hold?'<span class="gold">กำลังส่งเสียง</span>':'กดค้างเพื่อพูด'):e.off?'<span class="gold">ไมค์ปิดอยู่ เพื่อนไม่ได้ยินเรา</span>':e.talk?'<span class="gold">กำลังพูด</span>':md;
  const q=$('#ms');if(q._x!==t){q._x=t;q.innerHTML=t}
  const d=$('#df'),dk=String(e.deaf);if(d._x!==dk){d._x=dk;d.className='sd'+(e.deaf?' on':'');d.innerHTML=`<span>${ic(e.deaf?'earoff':'ear',28)}</span>${e.deaf?'เปิดหู':'ปิดหู'}`}
  const v=$('#vc'),vk=vname();if(v._x!==vk){v._x=vk;v.innerHTML=`<span>${vk==='เสียงเดิม'?ic('voice',28):mask(vid(),42)}</span>${vk}`}}
  const b=$('#fb');if(b)b.innerHTML=ic('mic',S.fsize*.55);
}
function wireMic(){const m=$('#mc');const end=()=>{if(hold){hold=false;call('hold',{on:false});micShow()}};
  m.onpointerdown=e=>{if(S.talk===1){hold=!(N.me&&N.me.game);call('tick');call('hold',{on:true});try{m.setPointerCapture(e.pointerId)}catch(x){}micShow()}};m.onpointerup=m.onpointercancel=m.onlostpointercapture=end;m.oncontextmenu=e=>e.preventDefault();
  m.onclick=()=>{if(S.talk===1)return;if(N.me&&N.me.game&&!N.me.off)toast('ไมค์ในเกมปิดอยู่ หยิบไมค์ในเกมขึ้นมาก่อน');else{call('tick');call('mic');if(N.me){N.me.off=!N.me.off;micShow()}}}}
function floatBtn(){const b=$('#fb');b.style.cssText=`width:${S.fsize}px;height:${S.fsize}px;opacity:${S.falpha/100};left:calc((100% - ${S.fsize}px)*.9);top:calc((100% - ${S.fsize}px)*.3)`;b.innerHTML=ic('mic',S.fsize*.55);const v=$('#vb');if(v){const z=Math.round(Math.max(34,S.fsize*.72));v.style.cssText=`width:${z}px;height:${z}px;opacity:${S.falpha/100};left:calc((100% - ${S.fsize}px)*.9 + ${(S.fsize-z)/2}px);top:calc((100% - ${S.fsize}px)*.3 + ${S.fsize+6}px)`;const q=QK().find(q=>same(q.v,now()));v.innerHTML=face(S.fxOn?(q?q.p:vid()):'normal',z*.7)}}
// ------------------------------------------------------------ chat
function msgs(){const m=$('#cm');if(!m)return;m.innerHTML=S.chat.length?S.chat.map(c=>c.n===undefined?`<div class="m sys">${esc(c.x)}</div>`:`<div class="m ${c.me?'me':''}">${c.me?'':`<b>${esc(c.n)}</b>`}${esc(c.x)}</div>`).join(''):`<div class="m sys">${IN()?'ยังไม่มีข้อความ':'เข้าห้องก่อน แล้วค่อยคุยกัน'}</div>`;const s=$('#cs');s.scrollTop=s.scrollHeight}
// ------------------------------------------------------------ servers, joining
let wait=false,waitT;const waiting=w=>{wait=w;clearTimeout(waitT);if(w)waitT=setTimeout(()=>{wait=false;joinShow()},20000);joinShow()};
function join(pw){if(N.conn===1){waiting(false);return call('leave')}const s=SV(),n=S.name.trim();
  if(!s)return form('เพิ่มเซิร์ฟเวอร์');
  if(!n){toast('ใส่ชื่อ Xbox ก่อน');const e=$('#nm');if(e)e.focus();return}
  S.name=n;if(document.activeElement)document.activeElement.blur();waiting(true);const o={i:s.i,n};if(pw!==undefined)o.w=pw;call('join',o)}
let ed=null,who=null;
function form(t,s){ed=s&&s.i!==undefined?s:null;sheet(`<h2>${t}</h2><form id="sf" novalidate style="display:contents"><label class="field">ชื่อเซิร์ฟ<input type="text" id="s1" value="${esc(s&&s.n||'')}" placeholder="ตั้งอะไรก็ได้" maxlength="24" autocomplete="off"></label><div style="display:grid;grid-template-columns:minmax(0,1fr) 118px;gap:10px"><label class="field">IP address<input type="text" id="s2" value="${esc(s&&s.a||'')}" placeholder="123.45.67.89" maxlength="80" inputmode="url" autocapitalize="off" spellcheck="false" autocomplete="off"></label><label class="field">พอร์ต<input type="text" id="s3" value="${s&&s.p||64738}" maxlength="5" inputmode="numeric" autocomplete="off"></label></div><label class="field">รหัสผ่านเซิร์ฟ<input type="password" id="s4" value="${ed?'':esc(s&&s.w||'')}" placeholder="${ed&&ed.w?'ตั้งไว้แล้ว พิมพ์ใหม่เพื่อเปลี่ยน':'ไม่มีก็เว้นว่าง'}" maxlength="60" autocomplete="off"></label><p id="se" class="gold" role="alert" hidden></p><button class="btn r">บันทึก</button></form>${ed?`<button class="btn" data-a="srvdel">${ic('trash',22)}ลบเซิร์ฟนี้</button>`:''}`)}
function saveForm(){const q=i=>document.getElementById(i),bad=(t,i)=>{q('se').textContent=t;q('se').hidden=false;q(i).focus()};let a=q('s2').value.trim().replace(/^mumble:\/\//i,'').replace(/\/.*$/,''),p=q('s3').value.trim();
  const m=a.match(/^([^:]+):(\d+)$/);if(m){a=m[1];p=m[2]} // pasted as ip:port
  if(!/^(\d{1,3}(\.\d{1,3}){3}|([a-z0-9-]+\.)+[a-z0-9-]*[a-z][a-z0-9-]*)$/i.test(a)||/^[\d.]+$/.test(a)&&a.split('.').some(n=>n>255))return bad('IP ไม่ถูก ต้องเป็นเลข 4 ชุดคั่นด้วยจุด หรือชื่อโดเมน','s2');
  if(!/^\d+$/.test(p)||p<1||p>65535)return bad('พอร์ตต้องเป็นเลข 1 ถึง 65535','s3');
  const o={i:ed?ed.i:-1,n:q('s1').value.trim()||a,a,p:+p,u:S.name};if(!ed||q('s4').value)o.w=q('s4').value;call('server',o);close();toast('บันทึกเซิร์ฟแล้ว')}
const WHY={WrongUserPW:'รหัสผ่านไม่ถูก',WrongServerPW:'รหัสผ่านไม่ถูก',UsernameInUse:'ชื่อนี้มีคนใช้อยู่ในห้อง',InvalidUsername:'ชื่อนี้ใช้ไม่ได้',ServerFull:'ห้องเต็มแล้ว',NoCertificate:'เซิร์ฟนี้ต้องมีใบรับรอง',AuthenticatorFail:'เซิร์ฟตรวจชื่อไม่ได้',WrongVersion:'แอปกับเซิร์ฟคนละเวอร์ชัน',net:'ต่อเซิร์ฟไม่ได้',kick:'โดนเชิญออกจากห้อง',ban:'โดนแบนจากเซิร์ฟนี้',other:'เข้าห้องไม่ได้'},
 DO={UsernameInUse:'ถ้าเพิ่งหลุด รอสักครู่แล้วเข้าใหม่ หรือดูว่าเปิดค้างอยู่เครื่องอื่นไหม',InvalidUsername:'พิมพ์ให้เหมือนชื่อ Xbox ในเกมทุกตัว',ServerFull:'รอให้มีคนออกก่อน แล้วลองใหม่',net:'ตรวจเน็ต IP และพอร์ต ถ้าถูกแล้ว เซิร์ฟเสียงอาจปิดอยู่',NoCertificate:'สร้างได้ที่ อื่นๆ แล้วเข้า ใบรับรองของเรา'};
let errShown='';
function showError(e){const k=JSON.stringify(e);if(errShown===k)return;errShown=k;waiting(false);
  const pw=e.kind==='WrongServerPW'||e.kind==='WrongUserPW';
  sheet(`<h2>${WHY[e.kind]||WHY.other}</h2>${DO[e.kind]?`<p class="soft">${DO[e.kind]}</p>`:''}${e.text&&!pw?`<p class="print">${esc(e.text)}</p>`:''}${pw?`<form id="pf" style="display:contents"><label class="field">รหัสผ่านเซิร์ฟ<input type="password" id="pw" maxlength="60" autocomplete="off"></label><button class="btn r">เข้าห้อง</button></form>`:'<button class="btn r" data-a="close">เข้าใจแล้ว</button>'}`,()=>call('seen'))}
// ------------------------------------------------------------ what the buttons do
const pick=(v,play)=>{S.fx=[...v];S.fxOn=same(v,NONE)?0:1;put('fx','fxOn');draw(true);if(play&&N.try&&N.try.r&&N.try.s!==1)call('try',{do:'play'})};
let playAfter=false;
const A={
go,close,leave:()=>sheet(`<h2>ออกจากห้องเสียงไหม</h2><p class="soft">เพื่อนจะไม่ได้ยินเรา จนกว่าจะเข้าใหม่</p><button class="btn r" data-a="leave2">ออกจากห้อง</button><button class="btn" data-a="close">อยู่ต่อ</button>`),leave2:()=>{close();call('leave');S.page='home'},
deaf:()=>{call('tick');call('deaf')},
who:i=>{const u=U.find(q=>q.i==i);if(!u)return;sheet(`<h2>${esc(u.n)}</h2><p class="soft">${u.q||u.h==='off'?'ปิดไมค์อยู่':{group:'คุยผ่านไมค์กลุ่ม ได้ยินทุกระยะ',world:'คุยผ่านไมค์โลก ได้ยินทั้งเซิร์ฟ',call:'คุยผ่านผลึก ได้ยินทุกระยะ',all:'ได้ยินปกติ',no:'ตอนนี้ไม่ได้ยินกัน',near:heard(u)?'ห่างจากเรา '+u.d+' บล็อก':'อยู่ไกลเกินระยะเสียง'}[u.h]}</p>${sl('who:'+u.k,'ความดังของคนนี้',0,300)}<button class="btn" data-a="mute">${u.v===0?'เปิดเสียงคนนี้':'ปิดเสียงคนนี้'}</button><button class="btn r" data-a="close">เสร็จแล้ว</button><p class="soft">มีผลเฉพาะเครื่องเรา</p>`);who=u.k},
mute:()=>{const k=who,u=U.find(q=>q.k===k);if(!u)return close();const v=u.v===0?100:0;S.people[k]=u.v=v;call('person',{k,v});close();people();toast((v?'เปิดเสียง ':'ปิดเสียง ')+u.n+' แล้ว')},
v:id=>pick(VOICES.find(v=>v[0]===id)[2],true),all:()=>{S.all=true;draw(true)},more:()=>{S.more=true;draw(true)},band:i=>{const v=[...S.fx];v[9]=+i;pick(v,true)},
use:n=>S.my[n]?pick(S.my[n],true):toast('ยังไม่ได้บันทึกชุดนี้'),save:n=>{sheet(`<h2>บันทึกลงชุด ${n}</h2><form id="nf" data-n="${n}" style="display:contents"><label class="field">ชื่อชุด<input type="text" id="sn" value="${esc(S.names[n]||'')}" placeholder="ชุด ${n}" maxlength="12" autocomplete="off"></label><button class="btn r">บันทึก</button></form>${S.my[n]?`<button class="btn" data-a="drop:${n}">${ic('trash',22)}ลบชุดนี้</button>`:''}`)},
q:p=>pick(p==='normal'?NONE:S.my[p]||VOICES.find(v=>v[0]===p)[2],true),pin:i=>{S.pins=[...S.pins.filter(q=>q!==i),i];call('set',{ds_fx_pins:S.pins.join(',')});draw(true);toast('เพิ่มลงปุ่มลอยแล้ว')},unpin:i=>{S.pins=S.pins.filter(q=>q!==i);call('set',{ds_fx_pins:S.pins.join(',')});draw(true)},
drop:n=>{delete S.my[n];delete S.names[n];call('reset',{keys:['ds_fx_my'+n,'ds_fx_my'+n+'_name']});close();draw(true);toast('ลบชุด '+n+' แล้ว')},
rec:()=>{if(N.try.s===1){playAfter=true;call('try',{do:'stop'})}else{playAfter=true;call('try',{do:'record'})}},
try:()=>{if(N.try.s===2)call('try',{do:'stop'});else if(N.try.r&&N.try.s===0)call('try',{do:S.page==='voice'?'play':'playSent'});else if(N.try.s!==1)toast('กดอัดเสียงก่อน แล้วพูดอะไรก็ได้')},
tab:t=>{S.tab=t;call('try',{do:'stop'});draw();call('page',{p:pageName()})},mode:i=>{MK.forEach((k,j)=>S[k]=MODES[i][j]);put(...MK);draw(true)},talk:i=>{S.talk=+i;put('talk');draw(true)},rate:i=>{S.rate=+i;put('rate');draw(true)},
reset:k=>{const ks=RS[k].filter(q=>K[q]);for(const q of ks)S[q]=K[q][2];const names=ks.map(q=>K[q][0]);if(RS[k].includes('fx')){S.fx=[...NONE];names.push('ds_fx')}if(RS[k].includes('people')){S.people={};names.push('ds_people')}call('reset',{keys:names});draw(true);toast('คืนค่าเริ่มต้นแล้ว')},
'srv+':()=>form('เพิ่มเซิร์ฟเวอร์'),srv:i=>{if(IN()&&+i!==SV().i)return toast('ออกจากห้องก่อน ถึงเปลี่ยนเซิร์ฟได้');S.srv=+i;call('serverPick',{i:+i});go(IN()?'servers':'home')},srvx:i=>form('แก้ไขเซิร์ฟเวอร์',S.servers.find(s=>s.i==i)),srvdel:()=>{call('serverDelete',{i:ed.i});close()},
cert:i=>{i=+i;const c=S.certs.find(q=>q.i===i);if(i===S.cert)return;sheet(`<h2>ใบรับรองนี้</h2><p class="soft">${esc(c.n)}</p><button class="btn r" data-a="certuse:${i}">ใช้ใบนี้</button><button class="btn" data-a="certdel:${i}">${ic('trash',22)}ลบใบนี้</button>`)},certuse:i=>{call('cert',{i:+i});close();toast(IN()?'มีผลตอนเข้าห้องครั้งหน้า':'เปลี่ยนใบรับรองแล้ว')},certdel:i=>{call('certDelete',{i:+i});close()},'cert+':()=>call('certNew'),
open:p=>call('open',{p}),overlay:()=>call('floatAsk'),trust:()=>{onClose=null;close();waiting(true);call('trust')},
wipe:()=>sheet('<h2>รีเซ็ตแอปทั้งหมดไหม</h2><p class="soft">การตั้งค่า เซิร์ฟเวอร์ และใบรับรองจะหายหมด แล้วแอปจะปิด เปิดใหม่จะเหมือนเพิ่งลง</p><button class="btn r" data-a="wipe2">ลบทั้งหมด</button><button class="btn" data-a="close">ไม่ลบ</button>'),wipe2:()=>call('wipe')};
const stage=document.getElementById('stage');
stage.addEventListener('click',e=>{const b=e.target.closest('[data-a],[data-t]');if(!b||b.disabled)return;
  if(b.dataset.t){const k=b.dataset.t;S[k]=S[k]?0:1;b.setAttribute('aria-checked',!!S[k]);put(k);if(k==='float'&&S[k])call('floatAsk');if(k==='float'||k==='fxOn'||k==='quick')draw(true);return}
  const s=b.dataset.a,i=s.indexOf(':');A[i<0?s:s.slice(0,i)](i<0?'':s.slice(i+1))});
// these restart the microphone: told once, when the finger leaves the slider
const LATE=['boost','thr'];
let todo=new Set(),frame=0;const soon=k=>{todo.add(k);if(!frame)frame=setTimeout(()=>{frame=0;const t=[...todo];todo.clear();const p=t.filter(q=>!q.startsWith('who:'));if(p.length)put(...p);for(const q of t)if(q.startsWith('who:'))call('person',{k:q.slice(4),v:S.people[q.slice(4)]})},60)};
stage.addEventListener('input',e=>{const t=e.target,k=t.dataset.k;if(!k){if(t.id==='nm')S.name=t.value;return}
  const v=+t.value;if(k.startsWith('fx:')){const was=S.fxOn;S.fx[k.slice(3)]=v;S.fxOn=same(S.fx,NONE)?0:1;soon('fx');if(was!==S.fxOn)soon('fxOn');const n=$('.now');if(n){n.querySelector('h1').textContent=vname();n.querySelector('img').src='m/'+(S.fxOn?vid():'normal')+'.webp'}const f=$('[data-t=fxOn]');if(f)f.setAttribute('aria-checked',!!S.fxOn);main.querySelectorAll('.g button').forEach(b=>b.setAttribute('aria-pressed',same(VOICES.find(q=>'v:'+q[0]===b.dataset.a)[2],S.fx)))}
  else if(k.startsWith('who:')){const w=k.slice(4);S.people[w]=v;const u=U.find(q=>q.k===w);if(u)u.v=v;soon(k)}else{S[k]=v;if(!LATE.includes(k))soon(k)}
  t.style.setProperty('--v',(v-t.min)/(t.max-t.min)*100+'%');t.setAttribute('aria-valuetext',fmt(k,v));(t.closest('.sl')||t.closest('label')).querySelector('output').textContent=fmt(k,v);
  if(k==='thr')$('#ml').style.left=v+'%';if(k==='fsize'||k==='falpha')floatBtn();
  main.querySelectorAll('[data-a^="mode:"]').forEach((b,i)=>b.setAttribute('aria-pressed',i===mode()))});
stage.addEventListener('change',e=>{const k=e.target.dataset.k;if(LATE.includes(k))put(k);if(e.target.id==='nm')put('name');if(k&&k.startsWith('fx:')&&N.try.r&&N.try.s===0)setTimeout(()=>call('try',{do:'play'}),90)});
stage.addEventListener('submit',e=>{e.preventDefault();const id=e.target.id;
  if(id==='nf'){const n=+e.target.dataset.n,t=document.getElementById('sn').value.trim();S.my[n]=[...S.fx];S.names[n]=t;call('set',{['ds_fx_my'+n]:S.fx.join(','),['ds_fx_my'+n+'_name']:t});close();draw(true);toast('บันทึก '+(t||'ชุด '+n)+' แล้ว');return}
  if(id==='jf')return join();
  if(id==='pf'){const w=document.getElementById('pw').value;onClose=null;close();call('seen');errShown='';return join(w)}
  if(id==='cf'){const t=document.getElementById('ct'),v=t.value.trim();if(!v)return;if(!IN())return toast('เข้าห้องก่อนถึงส่งได้');call('say',{x:v});t.value='';return}
  if(id==='sf')saveForm()});
addEventListener('resize',()=>{const e=document.activeElement;if(e&&e.tagName==='INPUT'&&e.type!=='range')setTimeout(()=>e.scrollIntoView({block:'center'}),60)});
// ------------------------------------------------------------ from the app
const fxOf=t=>{const v=String(t||'').split(',').map(Number);return NONE.map((n,i)=>Number.isFinite(v[i])&&t?v[i]:n)};
app.init=d=>{const o=d.set||{};
  for(const k in K){const[q,t,def]=K[k],v=o[q];if(v===undefined)S[k]=def;else if(t==='b')S[k]=v?1:0;else if(t==='n')S[k]=Number(v);else{let i=t.indexOf(t.every(x=>typeof x==='number')?Number(v):String(v));if(i<0)i=t.every(x=>!isNaN(x))?t.reduce((b,x,j)=>Math.abs(x-v)<Math.abs(t[b]-v)?j:b,0):def;S[k]=i}}
  S.fx=fxOf(o.ds_fx);S.my={};S.names={};for(const n of[1,2,3])if(o['ds_fx_my'+n]){S.my[n]=fxOf(o['ds_fx_my'+n]);S.names[n]=o['ds_fx_my'+n+'_name']||''}S.pins=String(o.ds_fx_pins||'').split(',').filter(i=>VOICES.some(v=>v[0]===i));
  S.servers=d.servers||[];S.srv=d.server;S.certs=d.certs||[];S.cert=d.cert;VERSION=d.version||'';FLOAT=d.float!==false;
  if(o.ds_name)S.name=o.ds_name;else if(!S.name&&SV()&&SV().u)S.name=SV().u;
  if(!(document.activeElement&&document.activeElement.id==='nm'))draw(true)};
app.got=n=>{const was=N.conn,tw=N.try||{s:0};N=n;U=n.users||(n.conn===2?U:[]);for(const u of U)S.people[u.k]=u.v;
  if(n.conn===2&&was!==2){wait=false;document.getElementById('toast').classList.remove('on');errShown='';close();S.page='home'}if(was===2&&n.conn===0)toast('ออกจากห้องแล้ว');if(n.conn===3&&!n.again||n.conn===1)wait=false;
  if(n.conn!==2){hold=false;if(was===2)S.unread=0}
  if(n.err&&!n.again&&!over.querySelector('#tr'))showError(n.err);if(!n.err)errShown='';
  if(key()!==bodyKey)draw(was===n.conn);else if(S.page==='home'){if(IN()){people();micShow()}else joinShow()}
  showTry();
  if(tw.s===1&&n.try.s===0&&playAfter){playAfter=false;if(n.try.r)call('try',{do:S.page==='voice'?'play':'playSent'});else toast('ไม่ได้ยินเสียงจากไมค์ ลองใหม่อีกครั้ง')}};
let total=0;
app.chat=d=>{const old=total;total=d.total;S.chat=d.all;if(S.page==='chat')return msgs();
  if(d.total<=old){if(!d.total)S.unread=0;return}const fresh=d.all.slice(-(d.total-old)).filter(c=>c.n!==undefined&&!c.me);if(!fresh.length||!IN())return;S.unread+=fresh.length;const f=fresh[fresh.length-1];toast(f.n+': '+f.x.slice(0,90));
  if(S.page==='more')draw(true);else{const i=nav.querySelector('[data-a="go:more"] span');if(i&&!i.querySelector('i'))i.insertAdjacentHTML('beforeend','<i></i>')}};
app.trust=d=>{waiting(false);sheet(`<h2 id="tr">${d.changed?'ใบรับรองของเซิร์ฟเปลี่ยนไป':'เข้าเซิร์ฟนี้ครั้งแรก'}</h2><p class="soft">${d.changed?'ถ้าแอดมินไม่ได้บอกว่าเพิ่งลงเซิร์ฟใหม่ อย่าเพิ่งเชื่อ อาจมีคนปลอมเป็นเซิร์ฟนี้':'เซิร์ฟเสียงใช้ใบรับรองที่ทำเอง ถ้า IP นี้ได้มาจากแอดมินของเรา กดเชื่อถือได้เลย'}</p><p>${esc(d.host||'')}</p><p class="print">${esc(d.print||'')}</p><button class="btn r" data-a="trust">เชื่อถือและเข้าห้อง</button><button class="btn" data-a="close">ไม่เข้า</button>`,()=>call('leave'))};
app.link=d=>{if(IN())return toast('ออกจากห้องก่อน แล้วเปิดลิงก์ใหม่');if(d.u)S.name=d.u.replace(/_/g,' ');S.page='home';draw();const s=S.servers.find(q=>q.a===d.a&&q.p===d.p);if(s){S.srv=s.i;call('serverPick',{i:s.i});toast('เลือกเซิร์ฟ '+s.n+' แล้ว')}else form('เพิ่มเซิร์ฟจากลิงก์',{n:d.n,a:d.a,p:d.p,w:d.w})};
app.failed=()=>waiting(false);
app.back=()=>{if(over.classList.contains('on')){close();return true}if(S.page==='credits'){go('about');return true}if(['servers','chat','certs','settings','about'].includes(S.page)){go(S.page==='servers'&&!IN()?'home':'more');return true}if(S.page!=='home'){go('home');return true}return false};
draw();call('ready');
}
