'use strict';
/* Compatibility for older Android WebView engines. No remote dependencies. */
(function () {
  'use strict';
  function define(target, name, value) {
    if (typeof target[name] !== 'function') Object.defineProperty(target, name, { configurable: true, writable: true, value: value });
  }
  define(Object, 'entries', function (obj) { return Object.keys(obj).map(function (key) { return [key, obj[key]]; }); });
  define(Object, 'values', function (obj) { return Object.keys(obj).map(function (key) { return obj[key]; }); });
  define(Array.prototype, 'flatMap', function (fn, ctx) {
    var result = []; this.forEach(function (value, index, arr) { var mapped = fn.call(ctx, value, index, arr); if (Array.isArray(mapped)) mapped.forEach(function (item) { result.push(item); }); else result.push(mapped); }); return result;
  });
  define(Array.prototype, 'includes', function (value, from) { var len=this.length, i=Number(from)||0; i=i<0?Math.max(0,len+Math.ceil(i)):Math.floor(i); for(;i<len;i++) if(this[i]===value||(this[i]!==this[i]&&value!==value))return true; return false; });
  define(String.prototype, 'padStart', function (length, fill) { var s=String(this); fill=fill===undefined?' ':String(fill); if(!fill||s.length>=length)return s; var prefix=''; while(prefix.length<length-s.length)prefix+=fill; return prefix.slice(0,length-s.length)+s; });
  if (typeof Blob !== 'undefined') define(Blob.prototype, 'text', function () { var blob=this; return new Promise(function(resolve,reject){ var reader=new FileReader();reader.onload=function(){resolve(String(reader.result));};reader.onerror=function(){reject(reader.error);};reader.readAsText(blob); }); });
  if(typeof Element!=='undefined') define(Element.prototype,'prepend',function(node){this.insertBefore(node,this.firstChild);});
  var dialogs=document.querySelectorAll('dialog');
  for(var i=0;i<dialogs.length;i++) (function(d){
    if(typeof d.showModal==='function'&&typeof d.close==='function')return;
    var backdrop=document.createElement('div');backdrop.className='legacy-dialog-backdrop';backdrop.hidden=true;document.body.appendChild(backdrop);
    d.classList.add('legacy-dialog');d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');
    var oldFocus=null;
    if(!('open' in d))Object.defineProperty(d,'open',{get:function(){return d.hasAttribute('open');}});
    d.showModal=function(){if(d.open)return;oldFocus=document.activeElement;d.setAttribute('open','');backdrop.hidden=false;d.setAttribute('tabindex','-1');d.focus();};
    d.close=function(){if(!d.open)return;d.removeAttribute('open');backdrop.hidden=true;d.dispatchEvent(new Event('close'));if(oldFocus&&oldFocus.focus)oldFocus.focus();};
    d.addEventListener('keydown',function(e){if(e.key==='Escape'||e.keyCode===27){e.preventDefault();var ev=new Event('cancel',{cancelable:true});if(d.dispatchEvent(ev))d.close();}});
  })(dialogs[i]);
})();

/* Mi Mundo TEA — offline welcome and voice visualization. ES2015 for older WebViews. */
const R33 = (() => {
  const STEP_MS = 20;
  const MAX_WAV = 32 * 1024 * 1024;

  function envelope(rms) {
    if (!rms.length) throw new Error('Empty speech audio');
    const audible = rms.filter(x => x >= 100).sort((a, b) => a - b);
    const ref = Math.max(600, audible[Math.floor((audible.length - 1) * .90)] || 0);
    const floor = Math.max(100, ref * .045);
    return rms.map(x => x < floor ? '0' : String(Math.max(1, Math.round(9 * Math.pow(Math.min(1, (x - floor) / ref), .63))))).join('');
  }

  // WAV from Windows' local speech engine: scan the RIFF chunks, not a fixed header.
  function wavTrack(bytes) {
    if (bytes.length > MAX_WAV || bytes.length < 44) throw new Error('Invalid speech size');
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const id = (offset, value) => v.getUint32(offset, false) === value;
    if (!id(0, 0x52494646) || !id(8, 0x57415645)) throw new Error('Invalid WAV');
    let fmt = -1, data = -1, dataSize = 0;
    for (let p = 12; p + 8 <= v.byteLength;) {
      const n = v.getUint32(p + 4, true), at = p + 8;
      if (n > v.byteLength - at) throw new Error('Incomplete WAV');
      if (id(p, 0x666d7420) && n >= 16) fmt = at;
      if (id(p, 0x64617461)) { data = at; dataSize = n; }
      if (fmt >= 0 && data >= 0) break;
      p = at + n + (n & 1);
    }
    if (fmt < 0 || data < 0) throw new Error('Missing WAV chunks');
    const codec = v.getUint16(fmt, true), channels = v.getUint16(fmt + 2, true);
    const rate = v.getUint32(fmt + 4, true), stride = v.getUint16(fmt + 12, true);
    const bits = v.getUint16(fmt + 14, true), width = bits / 8;
    if (rate < 8000 || rate > 192000 || channels < 1 || channels > 2 || stride !== channels * width ||
        !((codec === 1 && (bits === 8 || bits === 16)) || (codec === 3 && bits === 32))) throw new Error('Unsupported PCM');
    const end = data + dataSize, window = Math.max(1, Math.round(rate * STEP_MS / 1000));
    const rms = [];
    while (data + stride <= end) {
      let sum = 0, count = 0;
      for (let n = 0; n < window && data + stride <= end; n++, data += stride) {
        for (let c = 0; c < channels; c++) {
          const p = data + c * width;
          let s = codec === 3 ? v.getFloat32(p, true) * 32768 : bits === 16 ? v.getInt16(p, true) : (v.getUint8(p) - 128) * 256;
          if (!Number.isFinite(s)) s = 0;
          sum += s * s; count++;
        }
      }
      rms.push(Math.sqrt(sum / count));
    }
    return {stepMs: STEP_MS, frames: envelope(rms), scale: 9};
  }

  function bankTrack(bank, file) {
    const frames = bank && bank.clips && bank.clips[file];
    return typeof frames === 'string' && (bank.stepMs === STEP_MS || bank.stepMs === 40)
      ? {frames, stepMs: bank.stepMs, scale: bank.scale === 9 ? 9 : 3} : null;
  }

  function position(track, timeMs) {
    if (!(timeMs >= 0)) return 0;
    const p = timeMs / track.stepMs, i = Math.floor(p);
    const a = +track.frames.charAt(i) || 0, b = +track.frames.charAt(i + 1) || 0;
    // Blend neighboring values inside voiced audio; don't smear into real silence.
    return ((a && b) ? a + (b - a) * (p - i) : a) / track.scale;
  }

  function wordCue(text, start, length, rate) {
    if (!Number.isInteger(start) || start < 0 || start >= text.length) return null;
    const tail = text.slice(start, start + (length > 0 ? Math.min(60, length) : 60));
    const word = (tail.match(/^[\s¡¿"']*([0-9A-Za-zÀ-ÿ]+)/) || [])[1];
    if (!word) return null;
    const normalized = word.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const vowel = (normalized.match(/[aeiou]/) || [''])[0];
    return {
      pose: /[ou]/.test(vowel) ? 1 : /[ei]/.test(vowel) ? 3 : vowel === 'a' ? 2 : 4,
      duration: Math.max(70, Math.min(205, (78 + Math.min(word.length, 10) * 11) / rate))
    };
  }

  // Original vector artwork. The traces are static geometry; only a few light
  // segments move, so there is no video, canvas timer or network dependency.
  const outline = 'M56 151C35 132 40 105 63 88C63 69 79 53 103 57C109 35 132 26 153 34C169 14 197 16 216 31C239 19 266 30 276 51C301 43 324 58 328 80C352 78 369 96 371 115C397 129 406 150 399 173C405 192 392 213 373 222C367 244 345 252 324 245C310 263 288 265 267 255C254 255 245 261 241 275L237 291L224 305L208 305L198 294L198 280C197 263 197 263 185 252C161 253 140 244 132 226C102 229 84 213 76 195C57 191 47 173 56 151Z';
  const pcb = [];
  function parallel(count, route){for(let i=0;i<count;i++)pcb.push(route(i))}
  parallel(7,i=>[[51+i*3,145+i*4],[72+i*4,145+i*4],[117+i*4,100+i*4],[139+i*5,100+i*4],[166+i*5,73+i*4],[166+i*5,34+i*2]]);
  parallel(6,i=>[[65+i*2,139+i*9],[94+i*2,139+i*9],[125+i*3,170+i*9],[150+i*5,170+i*9],[173+i*5,193+i*9]]);
  parallel(6,i=>[[79+i*9,92-i*6],[79+i*9,115-i*6],[107+i*9,143-i*6],[128+i*10,143-i*6],[155+i*10,170-i*6]]);
  parallel(6,i=>[[188+i*9,38+(i%3)*7],[188+i*9,92+i*4],[216+i*9,120+i*4],[216+i*9,164+i*4],[243+i*9,191+i*4],[283+i*9,191+i*4],[308+i*9,216+i*4]]);
  parallel(6,i=>[[276+i*9,62+i*4],[276+i*9,107+i*5],[314+i*5,145+i*5],[385+i*2,145+i*5]]);
  parallel(6,i=>[[332+i*5,95+i*8],[332+i*5,114+i*8],[353+i*5,135+i*8],[391,135+i*8]]);
  parallel(6,i=>[[206+i*5,289-i*2],[206+i*5,252-i*7],[192+i*5,238-i*7],[192+i*5,193-i*6],[172+i*5,173-i*6],[172+i*5,124-i*6]]);
  parallel(5,i=>[[226+i*5,280-i*4],[241+i*7,265-i*4],[241+i*7,244-i*4],[252+i*7,233-i*4],[292+i*7,233-i*4],[312+i*7,213-i*4],[367+i*4,213-i*4]]);
  parallel(4,i=>[[128+i*7,213+i*3],[146+i*7,231+i*3],[175+i*4,231+i*3],[192+i*4,248+i*3]]);
  parallel(4,i=>[[260+i*8,57+i*5],[260+i*8,107+i*5],[285+i*7,132+i*5],[296+i*7,132+i*5],[318+i*7,154+i*5],[356+i*6,154+i*5]]);

  const pcbD = route => 'M' + route.map(p=>p.join(' ')).join('L');
  const wires = pcb.map((p,i)=>`<path d="${pcbD(p)}" opacity="${[.48,.77,.61,.87][i%4]}"/>`).join('');
  const endpoints = pcb.map((route,i)=>{
    const points = [route[0],route[route.length-1]];
    return points.map(([x,y],j)=>`<circle cx="${x}" cy="${y}" r="${i%3===j?6.6:4.6}" fill="url(#r35Dot)"/><circle cx="${x}" cy="${y}" r="${i%3===j?2:1.48}" fill="${i%3===j?'#e1f6ff':'#91d2ff'}"/>`).join('');
  }).join('');
  const active = [1,6,10,16,21,24,30,34,39,43,49,53].map((n,i)=>
    `<path class="r35-signal" d="${pcbD(pcb[n])}" pathLength="100" stroke-dasharray="23 77" stroke-dashoffset="${14+i*6}" style="animation-delay:-${(i*.83+.3).toFixed(2)}s;animation-duration:${(3.2+(i%4)*.65).toFixed(2)}s"/>`
  ).join('');
  const brain = `<g class="r35-brain" transform="translate(51 1) scale(.94)">
    <ellipse class="r35-aura" cx="223" cy="151" rx="209" ry="157" fill="url(#r35Aura)"/>
    <path d="${outline}" fill="none" stroke="#3086ff" stroke-width="14" opacity=".09"/>
    <path d="${outline}" fill="url(#r35Fill)" stroke="url(#r35Trace)" stroke-width="1.65"/>
    <g clip-path="url(#r35Clip)">
      <rect x="40" y="16" width="370" height="299" fill="url(#r35Grid)"/>
      <g fill="none" stroke="url(#r35Trace)" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">${wires}</g>
      <g fill="none" stroke="#d3f4ff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round">${active}</g>
      <g>${endpoints}</g>
    </g>
    <path d="${outline}" fill="none" stroke="#70adff" stroke-width=".9" opacity=".64"/>
  </g>`;

  // R41: exact approved frame, including interlaced blue and gold orbits.
  // The upper artwork moves continuously; the lower infinity stays fixed.
  const art = `<svg id="r35WelcomeArt" class="r33-splash-art r40-neural-art" viewBox="0 0 620 621" width="620" height="621" preserveAspectRatio="xMidYMid meet" role="img" aria-labelledby="r33ArtTitle" xmlns:xlink="http://www.w3.org/1999/xlink">
    <title id="r33ArtTitle">@@ALT@@</title>
    <defs>
      <image id="r41NeuralPhoto" width="620" height="621" xlink:href="./media/3f66735154b5d3472ea4.png"/>
      <linearGradient id="r41MaskY" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="white"/><stop offset=".755" stop-color="white"/><stop offset=".766" stop-color="black"/><stop offset="1" stop-color="black"/></linearGradient>
      <mask id="r41FadeY" maskUnits="userSpaceOnUse" x="0" y="0" width="620" height="621"><rect width="620" height="621" fill="url(#r41MaskY)"/></mask>
    </defs>
    <use xlink:href="#r41NeuralPhoto"/>
    <g mask="url(#r41FadeY)"><g class="r36-brain-motion" transform="translate(310 255) scale(1.08) translate(-310 -255)"><use xlink:href="#r41NeuralPhoto"/></g></g>
  </svg>`;
  let motionFrame = 0, motionTime = 0, motionLast = 0;
  // SVG attributes avoid CSS transform-origin differences across Android WebViews.
  function animateBrain(now) {
    motionFrame = 0;
    const el = document.querySelector('#r36WelcomeDialog[open] .r33-splash');
    if (!el || el.classList.contains('r33-still') || document.hidden) { motionLast = 0; return; }
    motionTime += motionLast ? Math.min(80, now-motionLast) : 0; motionLast = now;
    const gentle = Boolean(reduced && reduced.matches);
    const a = motionTime * Math.PI * 2 / (gentle ? 12500 : 7500);
    const x = (gentle?4:17)*Math.sin(a), y = (gentle?1.5:5)*Math.cos(a), r = (gentle?.25:1.1)*Math.sin(a), sx = 1.08;
    const brain = el.querySelector('.r36-brain-motion');
    if (brain) brain.setAttribute('transform', 'translate('+x.toFixed(2)+' '+y.toFixed(2)+') translate(310 255) rotate('+r.toFixed(2)+') scale('+sx.toFixed(3)+' '+sx.toFixed(3)+') translate(-310 -255)');
    motionFrame = requestAnimationFrame(animateBrain);
  }
  function startMotion() { if (!motionFrame) motionFrame=requestAnimationFrame(animateBrain); }
  function stopMotion() { if(motionFrame)cancelAnimationFrame(motionFrame); motionFrame=0; motionLast=0; }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopMotion();else startMotion();});
  let paused = false;
  const reduced = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const motionIcon = `<svg aria-hidden="true" viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path class="r33-icon-pause" d="M7 5v10m6-10v10"/><path class="r33-icon-play" d="m7 4 8 6-8 6z"/></svg>`;

  function motionCaption(en, os, still) {
    if(still)return en ? 'Resume animation' : 'Reanudar animación';
    return en ? 'Pause animation' : 'Pausar animación';
  }

  function motionState(el) {
    const os = Boolean(reduced && reduced.matches);
    const still = paused;
    const button = el.querySelector('[data-r33-motion]');
    const en = el.lang === 'en';
    el.classList.toggle('r33-still', still);
    button.disabled = false;
    button.setAttribute('aria-pressed', String(still));
    if(still)stopMotion();else startMotion();
    button.querySelector('span').textContent = motionCaption(en,os,still);
  }

  function updateSplash() {
    const el = document.querySelector('.r33-splash');
    if (el) motionState(el);
  }
  if (reduced) {
    const preferenceChanged=()=>updateSplash();
    if (reduced.addEventListener) reduced.addEventListener('change', preferenceChanged);
    else if (reduced.addListener) reduced.addListener(preferenceChanged);
  }
  document.addEventListener('click', e => {
    const button = e.target instanceof Element && e.target.closest('[data-r33-motion]');
    if (!button || button.disabled) return;
    paused = !paused;
    updateSplash();
  });

  function splash(lang) {
    paused=false; motionTime=0; motionLast=0;
    const en = lang === 'en';
    const alt = en ? 'A luminous brain with interlaced blue and golden orbits above a blue infinity symbol.'
      : 'Un cerebro luminoso con órbitas azules y doradas entrelazadas sobre un símbolo del infinito azul.';
    const os = Boolean(reduced && reduced.matches);
    const still = paused;
    return `<section class="r33-splash${still ? ' r33-still' : ''}" lang="${en ? 'en' : 'es'}" aria-labelledby="r33Welcome" data-r30-preserve>
      <div class="r33-splash-copy">
        <p class="r33-access-kicker"><span aria-hidden="true"></span>${en ? 'DESIGNED FOR EVERY CHILD' : 'UN ESPACIO PARA TODAS LAS INFANCIAS'}</p>
        <h1 id="r33Welcome">${en ? 'You belong here, <em>just as you are.</em>' : 'Aquí caben todas <em>las formas de ser.</em>'}</h1>
        <p class="r33-splash-intro">${en ? 'Play, learn and communicate your way, at your own pace.' : 'Juega, aprende y comunícate a tu manera, a tu ritmo.'}</p>
        <div class="r34-welcome-actions">
          <button type="button" class="r33-splash-toggle r34-welcome-voice" data-r34-welcome>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9v6h4l5 4V5L7 9H3zM16 9a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/></svg>
            <span>${en ? 'Hear the welcome' : 'Escuchar bienvenida'}</span>
          </button>
          <button type="button" class="r33-splash-toggle" data-r33-motion aria-controls="r35WelcomeArt" aria-pressed="${still}">${motionIcon}<span>${motionCaption(en,os,still)}</span></button>
        </div>
        <button type="button" class="r36-continue" data-r36-close autofocus>${en ? 'Continue' : 'Continuar'} <span aria-hidden="true">→</span></button>
      </div>
      <div class="r49-art-frame">${art.replace('@@ALT@@', alt)}</div>
    </section>`;
  }
  return {bankTrack, position, wavTrack, wordCue, splash, updateSplash, stopMotion};
})();

'use strict';
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try {
            step(generator.next(value));
        }
        catch (e) {
            reject(e);
        } }
        function rejected(value) { try {
            step(generator["throw"](value));
        }
        catch (e) {
            reject(e);
        } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var _a, _b, _c;
const R30_EN = { "Mi mundo, mi manera": "My world, my way", "Un espacio para crecer": "A place to grow", "a tu ritmo.": "at your own pace.", "¿Quién va a utilizar la aplicación?": "Who will use the app?", "Acceso niño": "Child access", "Acceso padre / cuidador": "Parent / caregiver access", "Acceso profesional": "Professional access", "Comunicación, rutinas, emociones y juegos.": "Communication, routines, emotions and games.", "Perfiles, configuración y permisos.": "Profiles, settings and permissions.", "Actividades, materiales e informes del perfil autorizado.": "Activities, materials and reports for the authorized profile.", "Entrar a mi mundo": "Enter my world", "Entrar como padre": "Enter as parent", "Entrar como profesional": "Enter as professional", "El acceso infantil no requiere PIN. Los accesos de adultos están protegidos por PIN local.": "Child access does not require a PIN. Adult access is protected by a local PIN.", "Niño": "Child", "Padre / cuidador": "Parent / caregiver", "Profesional": "Professional", "Mi perfil": "My profile", "Cambiar acceso": "Switch access", "Acceso": "Access", "Saltar al contenido": "Skip to content", "Navegación principal": "Main navigation", "Navegación móvil": "Mobile navigation", "Espacio tranquilo": "Quiet space", "MI ESPACIO": "MY SPACE", "Inicio": "Home", "Quiero decir": "I want to say", "Comunicar": "Communicate", "Rutinas": "Routines", "Emociones": "Emotions", "Calma": "Calm", "Aprender": "Learn", "Números": "Numbers", "Letras": "Letters", "Historias": "Stories", "Pictogramas 3D": "3D pictograms", "¡Hola!": "Hello!", "Un espacio para comunicarte, aprender y sentirte bien.": "A place to communicate, learn and feel good.", "Mi asistente": "My assistant", "Abrir asistente virtual": "Open virtual assistant", "¿Qué te gustaría hacer hoy?": "What would you like to do today?", "Acceso de padres y profesionales": "Parent and professional access", "Una imagen, una frase completa.": "One picture, one complete sentence.", "Expresa lo que necesitas o piensas.": "Express what you need or think.", "Mis números (0–100)": "My numbers (0–100)", "Toca y escucha los números.": "Tap and listen to numbers.", "Mis letras (A–Z)": "My letters (A–Z)", "Escucha el abecedario.": "Listen to the alphabet.", "Mi rutina": "My routine", "Un paso a la vez.": "One step at a time.", "Mis emociones": "My emotions", "Mi espacio tranquilo": "My quiet space", "Aprender jugando": "Learn through play", "Mis historias": "My stories", "Historias visuales": "Visual stories", "Quiero comunicar": "I want to communicate", "COMUNICACIÓN": "COMMUNICATION", "Mi voz": "My voice", "Elige palabras. Puedes hablar, pedir ayuda o decir que no.": "Choose words. You can speak, ask for help or say no.", "Una imagen, una frase": "One picture, one sentence", "Voz automática": "Automatic speech", "Escucha cada palabra sin presionar Hablar.": "Listen to each word without pressing Speak.", "Mi frase": "My sentence", "Palabras": "Words", "Volver a las palabras": "Back to words", "Ver números del 0 al 100": "See numbers from 0 to 100", "Detener": "Stop", "Hablar": "Speak", "Borrar": "Delete last", "Limpiar": "Clear", "Palabras de mi frase": "Words in my sentence", "Toca una imagen para comenzar.": "Tap a picture to begin.", "Imágenes del comunicador": "Communication pictures", "Buscar palabra": "Find a word", "Ej. agua": "e.g. water", "Ej. 25": "e.g. 25", "Tamaño de imágenes": "Picture size", "Normal": "Normal", "Grande": "Large", "Extra grande": "Extra large", "Todo": "All", "Expresarme": "Express myself", "Necesidades": "Needs", "Comida": "Food", "Personas y lugares": "People and places", "Actividades": "Activities", "Mis imágenes": "My pictures", "Mis fotos": "My photos", "Números del 0 al 100": "Numbers from 0 to 100", "No hay palabras para mostrar.": "No words to display.", "Yo": "I", "Quiero": "Want", "No quiero": "I don't want", "Sí": "Yes", "No": "No", "Ayuda": "Help", "Otra vez": "Again", "Esperar": "Wait", "Parar": "Stop", "Mi turno": "My turn", "Eso": "That", "No entiendo": "I don't understand", "Hola": "Hello", "Gracias": "Thank you", "Escúchame": "Listen to me", "Me gusta": "I like it", "No me gusta": "I don't like it", "Elegir": "Choose", "Agua": "Water", "Tengo hambre": "I'm hungry", "Baño": "Bathroom", "Descansar": "Rest", "Tengo frío": "I'm cold", "Tengo calor": "I'm hot", "Me duele": "It hurts", "Silencio": "Quiet", "Un abrazo": "A hug", "Espacio": "Space", "Audífonos": "Headphones", "Lavar dientes": "Brush teeth", "Lavar manos": "Wash hands", "Ducha": "Shower", "Necesito a un adulto": "I need an adult", "Manzana": "Apple", "Plátano": "Banana", "Pan": "Bread", "Leche": "Milk", "Arroz": "Rice", "Pollo": "Chicken", "Sopa": "Soup", "Fideos": "Noodles", "Zanahoria": "Carrot", "Jugo": "Juice", "Huevo": "Egg", "Frutilla": "Strawberry", "Casa": "Home", "Colegio": "School", "Mamá": "Mom", "Papá": "Dad", "Cuidador": "Caregiver", "Profe": "Teacher", "Amigo": "Friend", "Tienda": "Store", "Parque": "Park", "Bus": "Bus", "Centro de salud": "Health center", "Jugar": "Play", "Leer": "Read", "Dibujar": "Draw", "Música": "Music", "Caminar": "Walk", "Construir": "Build", "Ver un video": "Watch a video", "Pelota": "Ball", "Rompecabezas": "Puzzle", "Dormir": "Sleep", "Preparar mochila": "Pack backpack", "Feliz": "Happy", "Triste": "Sad", "Enojado": "Angry", "Preocupado": "Worried", "Asustado": "Scared", "Tranquilo": "Calm", "Abrumado": "Overwhelmed", "Confundido": "Confused", "Cansado": "Tired", "No sé": "I don't know", "MI VOZ": "MY VOICE", "Toca una imagen. Escucha tu mensaje.": "Tap a picture. Listen to your message.", "¿Qué quieres decir?": "What do you want to say?", "Repetir": "Repeat", "Crear frase": "Build a sentence", "Temas de comunicación": "Communication topics", "Lo más importante": "Most important", "Anterior": "Previous", "Siguiente": "Next", "Un adulto puede añadir fotos y mensajes personalizados desde su panel.": "An adult can add photos and personalized messages from their panel.", "Pedir": "Ask for something", "Sentir": "Feelings", "Cuerpo": "Body", "Personas": "People", "Conversar": "Conversation", "Descanso": "Break", "Dolor": "Pain", "Bien": "Good", "Mal": "Not well", "Fruta": "Fruit", "Otra comida": "Other food", "Juguete": "Toy", "Cuento": "Story", "Más": "More", "Alegría": "Joy", "Tristeza": "Sadness", "Enojo": "Anger", "Miedo": "Fear", "Preocupación": "Worry", "Cansancio": "Tiredness", "Confusión": "Confusion", "Entusiasmo": "Excitement", "Molestia": "Discomfort", "Cabeza": "Head", "Dientes": "Teeth", "Oído": "Ear", "Panza": "Tummy", "Mano": "Hand", "Pie": "Foot", "Enfermedad": "Illness", "Frío": "Cold", "Calor": "Heat", "Náuseas": "Nausea", "Herida": "Injury", "Médico": "Doctor", "Luz": "Light", "No tocar": "Don't touch", "Abrazo": "Hug", "Mi objeto": "My object", "Pausa": "Break", "Salir": "Leave", "Lugar tranquilo": "Quiet place", "Compañía": "Company", "Tiempo": "Time", "Abuela": "Grandma", "Abuelo": "Grandpa", "Profesor": "Teacher", "Amigos": "Friends", "¿Qué?": "What?", "¿Dónde?": "Where?", "¿Cuándo?": "When?", "Contar": "Tell", "Adiós": "Goodbye", "Manos": "Hands", "Ropa": "Clothes", "Mochila": "Backpack", "Pasear": "Go for a walk", "Auto": "Car", "Tablet": "Tablet", "Quiero tomar agua.": "I want to drink water.", "Tengo hambre. Quiero comer.": "I'm hungry. I want to eat.", "Necesito ir al baño.": "I need to use the bathroom.", "Necesito ayuda.": "I need help.", "Quiero parar.": "I want to stop.", "Necesito descansar.": "I need to rest.", "Me duele algo.": "Something hurts.", "Necesito silencio.": "I need quiet.", "Me siento bien.": "I feel good.", "No me siento bien.": "I don't feel well.", "Quiero tomar leche.": "I want to drink milk.", "Quiero comer fruta.": "I want to eat fruit.", "Quiero comer pan.": "I want to eat bread.", "Quiero otra comida.": "I want different food.", "Quiero mi juguete.": "I want my toy.", "Quiero jugar con la pelota.": "I want to play with the ball.", "Quiero leer un cuento.": "I want to read a story.", "Quiero escuchar música.": "I want to listen to music.", "Quiero dibujar.": "I want to draw.", "Quiero ir al parque.": "I want to go to the park.", "Quiero jugar.": "I want to play.", "Quiero más.": "I want more.", "Me siento feliz.": "I feel happy.", "Me siento triste.": "I feel sad.", "Siento enojo.": "I feel angry.", "Tengo miedo.": "I'm scared.", "Algo me preocupa.": "Something worries me.", "Siento calma.": "I feel calm.", "Tengo sueño.": "I'm sleepy.", "Me siento confundido o confundida.": "I feel confused.", "Estoy muy feliz por esto.": "I'm very happy about this.", "Algo me molesta.": "Something bothers me.", "Me siento bien, como siempre.": "I feel fine, as usual.", "No sé cómo me siento.": "I don't know how I feel.", "Me duele la cabeza.": "My head hurts.", "Me duele un diente.": "My tooth hurts.", "Me duele el oído.": "My ear hurts.", "Me duele la guatita.": "My tummy hurts.", "Me duele la mano.": "My hand hurts.", "Me duele el pie.": "My foot hurts.", "Siento ganas de vomitar.": "I feel like throwing up.", "Tengo una herida.": "I have an injury.", "Necesito ayuda de un profesional de salud.": "I need help from a health professional.", "Necesito menos ruido.": "I need less noise.", "Quiero mis audífonos.": "I want my headphones.", "Necesito menos luz.": "I need less light.", "Necesito más espacio.": "I need more space.", "No quiero que me toquen.": "I don't want to be touched.", "Quiero un abrazo.": "I want a hug.", "Quiero mi objeto favorito.": "I want my favorite object.", "Necesito una pausa.": "I need a break.", "Quiero salir de aquí.": "I want to leave here.", "Quiero ir a un lugar tranquilo.": "I want to go somewhere quiet.", "Quiero que alguien esté conmigo.": "I want someone to stay with me.", "Necesito más tiempo.": "I need more time.", "Quiero estar con mamá.": "I want to be with Mom.", "Quiero estar con papá.": "I want to be with Dad.", "Quiero estar con mi abuela.": "I want to be with Grandma.", "Quiero estar con mi abuelo.": "I want to be with Grandpa.", "Necesito a la persona que me cuida.": "I need my caregiver.", "Necesito hablar con mi profesor o profesora.": "I need to talk to my teacher.", "Quiero hablar con mi profesional.": "I want to talk to my professional.", "Quiero estar con mis amigos.": "I want to be with my friends.", "Quiero ir a casa.": "I want to go home.", "Quiero ir al colegio.": "I want to go to school.", "Me gusta esto.": "I like this.", "No me gusta esto.": "I don't like this.", "No quiero hacer esto.": "I don't want to do this.", "Quiero que lo repitas.": "I want you to repeat it.", "¿Qué es eso?": "What is that?", "¿Dónde está?": "Where is it?", "¿Cuándo será?": "When will it happen?", "Quiero mi turno.": "I want my turn.", "Quiero contarte algo.": "I want to tell you something.", "Hasta luego.": "See you later.", "Quiero lavarme los dientes.": "I want to brush my teeth.", "Necesito lavarme las manos.": "I need to wash my hands.", "Quiero bañarme.": "I want to take a bath.", "Quiero cambiarme de ropa.": "I want to change my clothes.", "Necesito mi mochila.": "I need my backpack.", "Quiero ir a dormir.": "I want to go to sleep.", "Quiero aprender.": "I want to learn.", "Quiero salir a pasear.": "I want to go for a walk.", "Quiero ir en auto.": "I want to go by car.", "Quiero usar mi tablet.": "I want to use my tablet.", "AUTONOMÍA": "INDEPENDENCE", "Mis rutinas": "My routines", "Elige una actividad y avanza cuando estés listo.": "Choose an activity and move on when you're ready.", "Mi mañana": "My morning", "Antes de dormir": "Before bed", "Lavar mis manos": "Wash my hands", "Levantarme": "Get up", "Ir al baño": "Go to the bathroom", "Lavar mis dientes": "Brush my teeth", "Vestirme": "Get dressed", "Desayunar": "Eat breakfast", "Preparar mi mochila": "Pack my backpack", "Guardar mis cosas": "Put my things away", "Bañarme": "Take a bath", "Ponerme el pijama": "Put on pajamas", "Elegir un cuento": "Choose a story", "Ir a la cama": "Go to bed", "Mojar mis manos": "Wet my hands", "Usar jabón": "Use soap", "Frotar mis manos": "Rub my hands", "Enjuagar": "Rinse", "Secar mis manos": "Dry my hands", "Marcar": "Mark done", "Ya terminé": "I'm done", "Volver a empezar": "Start over", "EXPRESIÓN": "EXPRESSION", "¿Cómo me siento?": "How do I feel?", "No hay respuestas correctas o incorrectas. También puedes elegir «No sé».": "There are no right or wrong answers. You can also choose “I don't know”.", "¿Qué necesito ahora?": "What do I need now?", "PAUSA SENSORIAL": "SENSORY BREAK", "Elige lo que te ayude. No tienes que hacer ningún ejercicio.": "Choose what helps you. You don't have to do any exercise.", "Temporizador visual": "Visual timer", "Una pausa sin alarmas ni sonidos.": "A break without alarms or sounds.", "Iniciar": "Start", "Pausar": "Pause", "Respiración": "Breathing", "Respiración guiada": "Guided breathing", "Inhala": "Breathe in", "Exhala": "Breathe out", "APRENDIZAJE": "LEARNING", "Mis números": "My numbers", "Mis letras": "My letters", "Toca cualquier número para escuchar cómo se dice en español.": "Tap any number to hear its name in English.", "Toca una letra para escuchar su nombre en español.": "Tap a letter to hear its name in English.", "Grupo de números": "Number group", "ACTIVIDADES": "ACTIVITIES", "Sin cronómetro, sin castigos y sin comparaciones.": "No timer, no punishment, no comparisons.", "Toca y escucha": "Tap and listen", "Explora imágenes sin preguntas": "Explore pictures without questions", "Asocia imagen y palabra": "Match picture and word", "Reconocer objetos": "Recognize objects", "Contar objetos": "Count objects", "Números del 1 al 5 con voz": "Numbers 1 to 5 with speech", "Completar patrones": "Complete patterns", "ANTICIPACIÓN": "PREPARATION", "Conoce situaciones nuevas antes de vivirlas.": "Learn about new situations before they happen.", "Visitar al médico": "Visit the doctor", "Un cambio de actividad": "A change of activity", "Ir a la tienda": "Go to the store", "Hoy iremos a una consulta.": "Today we will go to an appointment.", "Llegaremos y quizá debamos esperar.": "We will arrive and may need to wait.", "Un profesional nos explicará qué hará.": "A professional will explain what they will do.", "Puedo pedir una pausa o decir si algo me incomoda.": "I can ask for a break or say if something bothers me.", "Después podremos volver a casa.": "Then we can go home.", "Estoy haciendo una actividad.": "I'm doing an activity.", "Me avisarán antes de cambiar.": "They will tell me before we change.", "Puedo mirar qué viene después.": "I can see what comes next.", "Puedo pedir ayuda o más tiempo.": "I can ask for help or more time.", "Haré la siguiente actividad a mi ritmo.": "I will do the next activity at my own pace.", "Iremos a comprar algunas cosas.": "We will go shopping for some things.", "Puedo llevar mis audífonos si quiero.": "I can bring my headphones if I want.", "Miraremos la lista de compras.": "We will look at the shopping list.", "Quizá tengamos que esperar.": "We may have to wait.", "Terminaremos y volveremos a casa.": "We will finish and go home.", "Escuchar": "Listen", "Volver": "Back", "Cerrar": "Close", "Guardar": "Save", "Cancelar": "Cancel", "Confirmar": "Confirm", "Nuevo": "New", "Renombrar": "Rename", "Eliminar": "Delete", "Editar": "Edit", "Crear": "Create", "Panel profesional": "Professional panel", "Panel de padres y cuidadores": "Parent and caregiver panel", "ACCESO PADRE / CUIDADOR": "PARENT / CAREGIVER ACCESS", "ACCESO PROFESIONAL": "PROFESSIONAL ACCESS", "Perfiles de este dispositivo": "Profiles on this device", "Preferencias de accesibilidad": "Accessibility preferences", "Comunicador personalizado": "Personalized communicator", "Rutinas e historias": "Routines and stories", "Registros e informes": "Usage records and reports", "Privacidad y respaldo": "Privacy and backup", "Privacidad y respaldos": "Privacy and backups", "Perfil autorizado": "Authorized profile", "Cambiar PIN": "Change PIN", "Nombre o apodo": "Name or nickname", "Nombre": "Name", "Nuevo perfil": "New profile", "Renombrar perfil": "Rename profile", "Añadir imagen": "Add picture", "Editar imagen": "Edit picture", "Palabra o frase": "Word or sentence", "Símbolo (emoji o texto corto)": "Symbol (emoji or short text)", "Fotografía opcional": "Optional photo", "Guardar preferencias": "Save preferences", "Exportar informe CSV": "Export CSV report", "Exportar copia JSON": "Export JSON backup", "Restaurar copia": "Restore backup", "Tema": "Theme", "Tamaño de texto": "Text size", "Velocidad": "Speed", "Tono": "Pitch", "Volumen de voz": "Voice volume", "Estilo de voz": "Voice style", "Voz cercana y tranquila": "Friendly, calm voice", "Voz en español": "Voice in English", "Automática · voz masculina": "Automatic · male voice", "Escuchar muestra": "Listen to sample", "Actualizar voces": "Refresh voices", "Reducir animaciones": "Reduce animations", "Cálida · infancia": "Warm · childhood", "Cercana · edad escolar": "Friendly · school age", "Natural · preadolescencia": "Natural · preteen", "Suave · menos estímulos": "Gentle · less stimulation", "Personalizada": "Custom", "Biblioteca de pictogramas": "Pictogram library", "Actualizar biblioteca": "Refresh library", "Desactivar biblioteca": "Disable library", "Habilitar todos los pictogramas": "Enable all pictograms", "Deshabilitar acceso completo": "Disable full access", "Todas las categorías": "All categories", "Categoría de biblioteca": "Library category", "Buscar pictograma": "Find a pictogram", "Texto de la tarjeta": "Card text", "Guardar imagen": "Save picture", "Créditos de imágenes": "Image credits", "Confirmo el uso no comercial de estos recursos.": "I confirm the non-commercial use of these resources.", "No hay coincidencias. Prueba otra palabra.": "No matches. Try another word.", "Buscando imágenes…": "Searching for pictures…", "Buscando videos…": "Searching for videos…", "Buscar": "Search", "Buscar música": "Search music", "Buscar más resultados": "Find more results", "Volver a buscar música": "Search for music again", "Reproducir": "Play", "No disponible": "Unavailable", "Piano": "Piano", "Música suave": "Gentle music", "Naturaleza": "Nature", "Canciones infantiles": "Children's songs", "Melodía local": "Local melody", "Videos para mi espacio tranquilo": "Videos for my quiet space", "Música y videos": "Music and videos", "Manual de uso y configuración": "User and settings guide", "Buscar en el manual": "Search the guide", "Ej. voz, biblioteca, música, PIN": "E.g. voice, library, music, PIN", "Contacto y aportes": "Contact & support", "Contacto y aportes voluntarios": "Contact & voluntary support", "Contacto para adultos": "Adult contact", "WhatsApp, contacto y aportes voluntarios": "WhatsApp, contact and voluntary support", "Correo electrónico": "Email", "Sitio web · conocer mi trabajo": "Website · see my work", "Consultar por un aporte voluntario": "Ask about a voluntary contribution", "Abre WhatsApp, sin enviar automáticamente": "Opens WhatsApp without sending automatically", "Ver datos de contacto": "View contact details", "Ingresa el PIN del padre o cuidador para abrir los enlaces de contacto.": "Enter the parent or caregiver PIN to open contact links.", "PIN incorrecto.": "Incorrect PIN.", "Mi Mundo TEA · Comunicación, aprendizaje y autonomía": "Mi Mundo TEA · Communication, learning and independence", "Desarrollado por Servicios Alejandro Silva Eirl": "Developed by Servicios Alejandro Silva Eirl", "TU GUÍA VIRTUAL": "YOUR VIRTUAL GUIDE", "TU COMPAÑERO DIGITAL": "YOUR DIGITAL COMPANION", "Hola, soy Mi Mundo TEA": "Hello, I'm Mi Mundo TEA", "Podemos aprender y comunicarnos juntos. Tú eliges.": "We can learn and communicate together. You choose.", "Listo para explicar": "Ready to explain", "Imagen fija": "Still image", "Activar movimiento": "Enable movement", "Detener voz": "Stop voice", "Tema de ayuda": "Help topic", "Volver al módulo": "Back to activity", "Puedes cerrar la ayuda en cualquier momento. Mi Mundo TEA solo habla cuando la solicitas.": "You can close help at any time. Mi Mundo TEA only speaks when you ask.", "¿Qué necesitas?": "What do you need?", "Elige una imagen o escribe una pregunta. La ayuda funciona sin internet.": "Choose a picture or type a question. Help works offline.", "Repetir respuesta": "Repeat answer", "Ir a la actividad": "Go to activity", "Todos los pictogramas": "All pictograms", "Ver y escuchar": "See and listen", "No encontramos ese objeto. Prueba otra palabra.": "We couldn't find that object. Try another word.", "Libro": "Book", "Cama": "Bed", "Lápiz": "Pencil", "Jabón": "Soap", "Cepillo de dientes": "Toothbrush", "Perro": "Dog", "Gato": "Cat", "Sol": "Sun", "Pez": "Fish", "Árbol": "Tree", "Luna": "Moon", "Estrella": "Star", "Azul": "Blue", "Verde": "Green", "Necesito": "I need", "Mi comunicador": "My communicator", "Una rutina paso a paso": "A step-by-step routine", "Asociar imágenes y palabras": "Match pictures and words", "Leer una historia": "Read a story", "Perfiles infantiles": "Child profiles", "Permisos profesionales": "Professional permissions", "Cuéntame cómo te sientes.": "Tell me how you feel.", "Descansa a tu manera.": "Rest your way.", "Actividades a tu ritmo.": "Activities at your own pace.", "Conoce lo que puede pasar.": "Learn what may happen.", "Gira, explora y escucha objetos.": "Rotate, explore and listen to objects.", "El agua está dentro del vaso. Puedes beber cuando tengas sed.": "Water is inside the glass. You can drink when you are thirsty.", "Es una fruta. Tiene piel, pulpa y un tallo.": "It is a fruit. It has skin, flesh and a stem.", "Quiero una manzana.": "I want an apple.", "Es redonda. Puedes hacerla rodar y jugar con ella.": "It is round. You can roll it and play with it.", "El jabón y el agua ayudan a limpiar las manos.": "Soap and water help clean your hands.", "Tiene un mango y cerdas. Sirve para limpiar los dientes.": "It has a handle and bristles. It helps clean your teeth.", "Tiene páginas. Puedes abrirlo para leer o mirar imágenes.": "It has pages. You can open it to read or look at pictures.", "Es un lugar donde podemos vivir. Tiene techo, puerta y ventanas.": "It is a place where we can live. It has a roof, a door and windows.", "La cama tiene colchón y almohada. Sirve para descansar.": "A bed has a mattress and pillow. It is for resting.", "La leche es una bebida. Este es un envase de leche.": "Milk is a drink. This is a container of milk.", "Es un alimento. Puedes pedir un trozo de pan.": "It is food. You can ask for a piece of bread.", "Sirve para dibujar o escribir. Tiene una punta.": "It is for drawing or writing. It has a point.", "Este es un inodoro. Puedes pedir ir al baño.": "This is a toilet. You can ask to go to the bathroom.", "Cubren los oídos. Pueden ayudar a reducir algunos ruidos.": "They cover your ears. They can help reduce some noises.", "Tiene compartimentos para llevar materiales.": "It has compartments for carrying things.", "Puedes decir: Quiero tomar agua.": "You can say: I want to drink water.", "Toca o muestra el pictograma de agua.": "Tap or show the water picture.", "Di: Quiero tomar agua.": "Say: I want to drink water.", "Pide ayuda a un adulto si la necesitas.": "Ask an adult for help if you need it.", "Puedes decir: Tengo hambre.": "You can say: I'm hungry.", "Muestra la imagen de comida.": "Show the food picture.", "Di: Tengo hambre.": "Say: I'm hungry.", "Elige lo que quieres comer con tu cuidador.": "Choose what you want to eat with your caregiver.", "Puedes decir: Necesito ir al baño.": "You can say: I need to use the bathroom.", "Muestra el pictograma del baño.": "Show the bathroom picture.", "Di: Necesito ir al baño.": "Say: I need to use the bathroom.", "Pide ayuda si la necesitas.": "Ask for help if you need it.", "Puedes pedir un descanso.": "You can ask for a break.", "Di: Necesito descansar.": "Say: I need to rest.", "Elige un lugar tranquilo con tu cuidador.": "Choose a quiet place with your caregiver.", "Puedes volver cuando quieras.": "You can come back whenever you want.", "Puedes pedir ayuda a un adulto de confianza.": "You can ask a trusted adult for help.", "Di: Necesito ayuda.": "Say: I need help.", "Muestra dónde te duele o qué necesitas.": "Show where it hurts or what you need.", "Busca a un adulto de confianza.": "Find a trusted adult.", "Puedes pedir un lugar con menos estímulos.": "You can ask for a place with less stimulation.", "Di: Necesito una pausa.": "Say: I need a break.", "Si quieres, busca un lugar tranquilo con tu cuidador.": "If you want, find a quiet place with your caregiver.", "Puedes volver cuando estés listo o lista.": "You can come back when you are ready.", "Puedes mostrar cómo te sientes. Todas las emociones son válidas.": "You can show how you feel. All emotions are valid.", "Abre Mis emociones.": "Open My emotions.", "Elige la imagen que más se parece a cómo te sientes.": "Choose the picture that best matches how you feel.", "Puedes compartirla o guardarla para ti.": "You can share it or keep it to yourself.", "Puedes seguir una actividad paso a paso.": "You can follow an activity step by step.", "Abre Mi rutina.": "Open My routine.", "Elige una actividad.": "Choose an activity.", "Avanza cuando tú quieras.": "Move on whenever you want.", "Podemos explorar imágenes juntos.": "We can explore pictures together.", "Elige un pictograma.": "Choose a pictogram.", "Escucha su explicación.": "Listen to its explanation.", "Gíralo para verlo de otros lados.": "Rotate it to see other sides.", "Puedes formar una frase con imágenes.": "You can build a sentence with pictures.", "Elige las imágenes que quieras.": "Choose the pictures you want.", "Revisa tu frase.": "Check your sentence.", "Toca Hablar para escucharla.": "Tap Speak to hear it.", "Puedes decir que no. No tienes que aceptar algo que no quieres.": "You can say no. You don't have to accept something you don't want.", "Abre Quiero decir.": "Open I want to say.", "Elige No o No quiero.": "Choose No or I don't want.", "Pide ayuda a un adulto de confianza si la necesitas.": "Ask a trusted adult for help if you need it.", "No estoy segura de lo que necesitas. Puedes elegir una imagen o pedir ayuda a una persona de confianza.": "I'm not sure what you need. You can choose a picture or ask a trusted person for help.", "Elige una imagen que muestre lo que necesitas.": "Choose a picture that shows what you need.", "También puedes pedir ayuda.": "You can also ask for help.", "¡Hola! Soy Mi Mundo TEA. Estoy aquí para acompañarte. ¿Quieres hablar, jugar o descansar? Tú eliges. Vamos a tu ritmo.": "Hello! I'm Mi Mundo TEA. I'm here with you. Would you like to talk, play or rest? You choose. Let's go at your pace.", "Toca una sola imagen y escucharás una frase completa. Puedes pedir agua, decir cómo te sientes, señalar dónde te duele, pedir una pausa o decir que no. Elige un tema para ver otras imágenes. Repetir dice lo último otra vez y Detener para la voz. Tú decides qué comunicar.": "Tap one picture to hear a complete sentence. You can ask for water, say how you feel, show where it hurts, ask for a break or say no. Choose a topic for more pictures. Repeat says the last message again and Stop stops the voice. You decide what to communicate.", "Toca una imagen para añadir una palabra a tu frase. Si activas voz automática, escucharás cada palabra al tocarla. Pulsa Hablar para escuchar toda la frase. Borrar quita la última palabra y Limpiar quita todas. El botón Números te permite elegir números del cero al cien. Puedes decir que no, pedir ayuda o hacer una pausa.": "Tap a picture to add a word to your sentence. With automatic speech on, you hear each word as you tap. Press Speak to hear the whole sentence. Delete last removes the last word and Clear removes all words. Numbers lets you choose numbers from zero to one hundred. You can say no, ask for help or take a break.", "Toca una letra del abecedario para escuchar su nombre. Cada tarjeta muestra la letra mayúscula y minúscula. Puedes elegir el tamaño de las letras y detener la voz cuando quieras.": "Tap a letter to hear its name. Each card shows the uppercase and lowercase letter. You can choose letter size and stop the voice whenever you want.", "Toca un número y escucharás su nombre. Puedes cambiar el grupo de números para ver desde el cero hasta el cien. Usa Anteriores o Siguientes para avanzar. Si quieres, puedes practicar contando manzanas.": "Tap a number to hear its name. Change the number group to see zero through one hundred. Use Previous or Next to move between groups. You can practice counting apples if you want.", "Elige una rutina. Mira las imágenes y lee o escucha cada paso. Pulsa el botón del altavoz para escucharlo. Marca un paso cuando lo hayas hecho. Puedes avanzar a tu ritmo o pedir ayuda.": "Choose a routine. Look at the pictures and read or listen to each step. Press the speaker to hear it. Mark each step when you finish. Go at your own pace or ask for help.", "Mira los pasos de esta rutina. Puedes escuchar cada uno tocando su altavoz. Cuando termines un paso, toca Marcar. Si quieres, puedes volver a empezar. No hay prisa.": "Look at the steps in this routine. Tap the speaker to hear each step. When you finish a step, tap Mark done. You can start over if you want. There is no rush.", "Cuéntame, ¿cómo te sientes hoy? Toca una imagen que se parezca a lo que sientes. Si no sabes, está bien. Puedes pedir silencio, ayuda, compañía o una pausa. Todas las emociones son válidas.": "How do you feel today? Tap a picture that matches how you feel. It's okay if you don't know. You can ask for quiet, help, company or a break. All emotions are valid.", "Este es un lugar para hacer una pausa. Puedes elegir cuánto tiempo quieres descansar o comenzar una guía suave de respiración. Si no te apetece, no tienes que hacerlo. Puedes detener la guía cuando quieras y cambiar los colores.": "This is a place to take a break. Choose how long to rest or start a gentle breathing guide. You don't have to do it if you don't want to. Stop the guide whenever you want and change the colors.", "Toca cualquier imagen para escuchar su nombre. Puedes repetir todas las veces que quieras. No hay preguntas ni respuestas incorrectas.": "Tap any picture to hear its name. Repeat as often as you want. There are no questions or wrong answers.", "Elige una actividad. Puedes unir imágenes y palabras, contar objetos o completar patrones. No hay cronómetro ni castigos. Puedes intentar otra vez, escuchar números y letras o volver cuando quieras.": "Choose an activity. Match pictures and words, count objects or complete patterns. There is no timer or punishment. Try again, listen to numbers and letters or go back whenever you want.", "Mira o escucha la pregunta. Toca la imagen que corresponda a la palabra. Si quieres probar otra respuesta, puedes hacerlo. Cuando estés listo, pasa a la siguiente actividad.": "Look at or listen to the question. Tap the picture that matches the word. You can try another answer. When you're ready, move to the next activity.", "Mira las manzanas y cuéntalas una a una. Toca el número que corresponda. Escucharás el nombre del número. Puedes intentar otra vez si quieres.": "Look at the apples and count them one by one. Tap the matching number. You will hear its name. You can try again if you want.", "Mira las imágenes de izquierda a derecha. Busca cuáles se repiten. Toca la imagen que creas que sigue. Puedes volver a intentarlo o salir de la actividad.": "Look at the pictures from left to right. Find the repeating pattern. Tap the picture you think comes next. Try again or leave the activity.", "Elige una historia para conocer lo que puede pasar en una situación. Mira las imágenes, pulsa Escuchar para oír la escena y Siguiente para continuar. Puedes volver atrás o descansar.": "Choose a story to learn what may happen in a situation. Look at the pictures, press Listen to hear the scene and Next to continue. You can go back or take a break.", "Mira esta escena. Pulsa Escuchar si quieres oír el texto. Usa Anterior o Siguiente para recorrer la historia a tu ritmo. Puedes cerrar la historia cuando quieras.": "Look at this scene. Press Listen to hear the text if you want. Use Previous or Next to go through the story at your own pace. Close the story whenever you want.", "Aquí puedes crear y elegir perfiles, ajustar la accesibilidad, personalizar imágenes, rutinas e historias, y consultar los registros de uso. También puedes autorizar a un profesional con un PIN independiente. Selecciona un tema de ayuda para conocer los pasos.": "Create and choose profiles, adjust accessibility, personalize pictures, routines and stories, and view usage records. You can also authorize a professional with a separate PIN. Choose a help topic for instructions.", "Aquí puedes personalizar el comunicador, las rutinas, las historias y las preferencias del perfil autorizado. Puedes consultar y exportar registros de uso. Los permisos, perfiles y respaldos los administra el padre o cuidador. Selecciona un tema para conocer los pasos.": "Personalize the communicator, routines, stories and settings of the authorized profile. View and export usage records. Parents or caregivers manage permissions, profiles and backups. Choose a topic for instructions.", "En Perfiles de este dispositivo, selecciona el perfil activo. Pulsa Nuevo para crear otro perfil o Renombrar para cambiar su nombre. Eliminar borra los datos de ese perfil, por lo que conviene respaldarlos primero.": "In Profiles on this device, choose the active profile. Press New to create another or Rename to change its name. Delete removes that profile's data, so make a backup first.", "En Acceso profesional, selecciona el perfil que quieres compartir en este dispositivo. Crea un PIN profesional distinto al tuyo, confírmalo y guarda. Puedes revocar este acceso cuando quieras.": "In Professional access, choose the profile to share on this device. Create a professional PIN different from yours, confirm it and save. Revoke access whenever you want.", "Elige el tema, el tamaño de texto e imágenes, la velocidad y el tono de voz. Puedes reducir las animaciones y activar la lectura al tocar imágenes. Pulsa Guardar preferencias y utiliza Probar voz para comprobarla.": "Choose the theme, text and picture sizes, speech speed and pitch. Reduce animations and enable speech on picture taps. Press Save preferences and try the voice sample.", "Pulsa Añadir imagen. Escribe una palabra o frase, elige un símbolo o añade una fotografía propia y guarda. También puedes editar o eliminar tus imágenes y seleccionar el vocabulario visible.": "Press Add picture. Enter a word or sentence, choose a symbol or add your own photo, and save. You can edit or delete pictures and select visible vocabulary.", "Pulsa Crear en Rutinas o Historias visuales. Escribe un nombre y añade los pasos, uno por línea, con un símbolo, una barra vertical y su texto. Guarda el contenido. También puedes editar los materiales existentes.": "Press Create in Routines or Visual stories. Enter a name and add steps, one per line, with a symbol, a vertical bar and its text. Save. You can edit existing materials.", "Los registros muestran frases reproducidas, rutinas finalizadas y actividades resueltas durante los últimos siete días. Pulsa Exportar informe CSV para guardar los registros. No son evaluaciones clínicas.": "Records show spoken sentences, completed routines and activities over the last seven days. Press Export CSV report to save the records. They are not clinical assessments.", "Pulsa Exportar copia JSON para guardar un respaldo local de los perfiles y materiales. Puedes restaurarlo desde el mismo panel. Guarda el archivo en un lugar seguro, porque no está cifrado y puede contener información personal.": "Press Export JSON backup to save profiles and materials locally. Restore it from the same panel. Store the file securely because it is not encrypted and may contain personal information.", "Elige un objeto. Puedes girarlo y escuchar su explicación.": "Choose an object. Rotate it and listen to its explanation.", "Toca una imagen para escuchar su nombre.": "Tap a picture to hear its name.", "Cuenta las manzanas. Elige un número.": "Count the apples. Choose a number.", "Mira las imágenes. Elige la que sigue.": "Look at the pictures. Choose what comes next.", "Terminaste. Puedes descansar.": "You're done. You can rest.", "Cuando termines, toca Ya terminé.": "When you finish, tap I'm done.", "Mira esta escena. Toca Escuchar si quieres.": "Look at this scene. Tap Listen if you want.", "Elige lo que quieres hacer.": "Choose what you want to do.", "Toca una imagen para decir lo que necesitas.": "Tap a picture to say what you need.", "Toca una imagen. Puedes decir lo que quieras.": "Tap a picture. You can say what you want.", "Elige una rutina. Vamos a tu ritmo.": "Choose a routine. Let's go at your pace.", "Cuéntame, ¿cómo te sientes hoy? Toca una imagen.": "How do you feel today? Tap a picture.", "Puedes descansar. Tú eliges.": "You can rest. You choose.", "Elige una actividad o toca y escucha.": "Choose an activity or tap and listen.", "Toca un número para escucharlo.": "Tap a number to hear it.", "Toca una letra para escucharla.": "Tap a letter to hear it.", "Elige una historia.": "Choose a story.", "Estoy aquí si necesitas ayuda.": "I'm here if you need help.", "Ayuda de Mi Mundo TEA": "Mi Mundo TEA help", "Decir necesito ayuda": "Say I need help", "Preguntar a Mi Mundo TEA": "Ask Mi Mundo TEA", "¡Hola! Soy Mi Mundo TEA. Estoy aquí para ayudarte. Vamos a tu ritmo. Tú eliges.": "Hello! I'm Mi Mundo TEA. I'm here to help. Let's go at your pace. You choose.", "Hola, soy Mi Mundo TEA. Si quieres comunicarte, jugar o ver tus rutinas, elige Acceso niño. Los padres y cuidadores entran por Acceso padre. Los profesionales entran con su cuenta y aceptan la vinculación del cuidador.": "Hello, I'm Mi Mundo TEA. To communicate, play or see your routines, choose Child access. Parents and caregivers use Parent access. Professionals sign in with their own account and accept the caregiver invitation.", "La voz no está disponible en este dispositivo.": "Speech is not available on this device.", "No se pudo iniciar la voz.": "Could not start speech.", "No se pudo reproducir la voz. Revisa las voces del dispositivo.": "Could not play speech. Check device voices.", "Mi Mundo TEA es un proyecto de apoyo a la comunicación y autonomía. Su uso no exige pagos. Si deseas colaborar de manera voluntaria con su mantenimiento y el desarrollo de nuevas herramientas, puedes contactar al desarrollador. No hay monto mínimo ni ventajas por aportar.": "Mi Mundo TEA supports communication and independence. It is free to use. If you would like to voluntarily support maintenance and new tools, contact the developer. There is no minimum contribution or special benefit for contributing.", "Los enlaces abren servicios externos. No se envían datos del perfil ni se solicita información bancaria dentro de la app. Los aportes no conceden derechos sobre recursos de terceros.": "Links open external services. Profile data is not sent and the app does not ask for banking information. Contributions do not grant rights to third-party resources.", "a tu ritmo": "at your own pace", "Comunicación, rutinas, emociones y juegos": "Communication, routines, emotions and games", "Perfiles, configuración y permisos": "Profiles, settings and permissions", "Actividades, materiales e informes del perfil autorizado": "Activities, materials and reports for the authorized profile", "El acceso infantil no requiere PIN. Los accesos de adultos están protegidos por PIN local": "Child access does not require a PIN. Adult access is protected by a local PIN", "Un espacio para comunicarte, aprender y sentirte bien": "A place to communicate, learn and feel good", "Una imagen, una frase completa": "One picture, one complete sentence", "Expresa lo que necesitas o piensas": "Express what you need or think", "Toca y escucha los números": "Tap and listen to numbers", "Escucha el abecedario": "Listen to the alphabet", "Un paso a la vez": "One step at a time", "Elige palabras. Puedes hablar, pedir ayuda o decir que no": "Choose words. You can speak, ask for help or say no", "Escucha cada palabra sin presionar Hablar": "Listen to each word without pressing Speak", "Toca una imagen para comenzar": "Tap a picture to begin", "No hay palabras para mostrar": "No words to display", "Toca una imagen. Escucha tu mensaje": "Tap a picture. Listen to your message", "Un adulto puede añadir fotos y mensajes personalizados desde su panel": "An adult can add photos and personalized messages from their panel", "Quiero tomar agua": "I want to drink water", "Tengo hambre. Quiero comer": "I'm hungry. I want to eat", "Necesito ir al baño": "I need to use the bathroom", "Necesito ayuda": "I need help", "Quiero parar": "I want to stop", "Necesito descansar": "I need to rest", "Me duele algo": "Something hurts", "Necesito silencio": "I need quiet", "Me siento bien": "I feel good", "No me siento bien": "I don't feel well", "Quiero tomar leche": "I want to drink milk", "Quiero comer fruta": "I want to eat fruit", "Quiero comer pan": "I want to eat bread", "Quiero otra comida": "I want different food", "Quiero mi juguete": "I want my toy", "Quiero jugar con la pelota": "I want to play with the ball", "Quiero leer un cuento": "I want to read a story", "Quiero escuchar música": "I want to listen to music", "Quiero dibujar": "I want to draw", "Quiero ir al parque": "I want to go to the park", "Quiero jugar": "I want to play", "Quiero más": "I want more", "Me siento feliz": "I feel happy", "Me siento triste": "I feel sad", "Siento enojo": "I feel angry", "Tengo miedo": "I'm scared", "Algo me preocupa": "Something worries me", "Siento calma": "I feel calm", "Tengo sueño": "I'm sleepy", "Me siento confundido o confundida": "I feel confused", "Estoy muy feliz por esto": "I'm very happy about this", "Algo me molesta": "Something bothers me", "Me siento bien, como siempre": "I feel fine, as usual", "No sé cómo me siento": "I don't know how I feel", "Me duele la cabeza": "My head hurts", "Me duele un diente": "My tooth hurts", "Me duele el oído": "My ear hurts", "Me duele la guatita": "My tummy hurts", "Me duele la mano": "My hand hurts", "Me duele el pie": "My foot hurts", "Siento ganas de vomitar": "I feel like throwing up", "Tengo una herida": "I have an injury", "Necesito ayuda de un profesional de salud": "I need help from a health professional", "Necesito menos ruido": "I need less noise", "Quiero mis audífonos": "I want my headphones", "Necesito menos luz": "I need less light", "Necesito más espacio": "I need more space", "No quiero que me toquen": "I don't want to be touched", "Quiero un abrazo": "I want a hug", "Quiero mi objeto favorito": "I want my favorite object", "Necesito una pausa": "I need a break", "Quiero salir de aquí": "I want to leave here", "Quiero ir a un lugar tranquilo": "I want to go somewhere quiet", "Quiero que alguien esté conmigo": "I want someone to stay with me", "Necesito más tiempo": "I need more time", "Quiero estar con mamá": "I want to be with Mom", "Quiero estar con papá": "I want to be with Dad", "Quiero estar con mi abuela": "I want to be with Grandma", "Quiero estar con mi abuelo": "I want to be with Grandpa", "Necesito a la persona que me cuida": "I need my caregiver", "Necesito hablar con mi profesor o profesora": "I need to talk to my teacher", "Quiero hablar con mi profesional": "I want to talk to my professional", "Quiero estar con mis amigos": "I want to be with my friends", "Quiero ir a casa": "I want to go home", "Quiero ir al colegio": "I want to go to school", "Me gusta esto": "I like this", "No me gusta esto": "I don't like this", "No quiero hacer esto": "I don't want to do this", "Quiero que lo repitas": "I want you to repeat it", "Quiero mi turno": "I want my turn", "Quiero contarte algo": "I want to tell you something", "Hasta luego": "See you later", "Quiero lavarme los dientes": "I want to brush my teeth", "Necesito lavarme las manos": "I need to wash my hands", "Quiero bañarme": "I want to take a bath", "Quiero cambiarme de ropa": "I want to change my clothes", "Necesito mi mochila": "I need my backpack", "Quiero ir a dormir": "I want to go to sleep", "Quiero aprender": "I want to learn", "Quiero salir a pasear": "I want to go for a walk", "Quiero ir en auto": "I want to go by car", "Quiero usar mi tablet": "I want to use my tablet", "Elige una actividad y avanza cuando estés listo": "Choose an activity and move on when you're ready", "No hay respuestas correctas o incorrectas. También puedes elegir «No sé»": "There are no right or wrong answers. You can also choose “I don't know”", "Elige lo que te ayude. No tienes que hacer ningún ejercicio": "Choose what helps you. You don't have to do any exercise", "Una pausa sin alarmas ni sonidos": "A break without alarms or sounds", "Toca cualquier número para escuchar cómo se dice en español": "Tap any number to hear its name in English", "Toca una letra para escuchar su nombre en español": "Tap a letter to hear its name in English", "Sin cronómetro, sin castigos y sin comparaciones": "No timer, no punishment, no comparisons", "Conoce situaciones nuevas antes de vivirlas": "Learn about new situations before they happen", "Hoy iremos a una consulta": "Today we will go to an appointment", "Llegaremos y quizá debamos esperar": "We will arrive and may need to wait", "Un profesional nos explicará qué hará": "A professional will explain what they will do", "Puedo pedir una pausa o decir si algo me incomoda": "I can ask for a break or say if something bothers me", "Después podremos volver a casa": "Then we can go home", "Estoy haciendo una actividad": "I'm doing an activity", "Me avisarán antes de cambiar": "They will tell me before we change", "Puedo mirar qué viene después": "I can see what comes next", "Puedo pedir ayuda o más tiempo": "I can ask for help or more time", "Haré la siguiente actividad a mi ritmo": "I will do the next activity at my own pace", "Iremos a comprar algunas cosas": "We will go shopping for some things", "Puedo llevar mis audífonos si quiero": "I can bring my headphones if I want", "Miraremos la lista de compras": "We will look at the shopping list", "Quizá tengamos que esperar": "We may have to wait", "Terminaremos y volveremos a casa": "We will finish and go home", "Confirmo el uso no comercial de estos recursos": "I confirm the non-commercial use of these resources", "No hay coincidencias. Prueba otra palabra": "No matches. Try another word", "Ingresa el PIN del padre o cuidador para abrir los enlaces de contacto": "Enter the parent or caregiver PIN to open contact links", "PIN incorrecto": "Incorrect PIN", "Podemos aprender y comunicarnos juntos. Tú eliges": "We can learn and communicate together. You choose", "Puedes cerrar la ayuda en cualquier momento. Mi Mundo TEA solo habla cuando la solicitas": "You can close help at any time. Mi Mundo TEA only speaks when you ask", "Elige una imagen o escribe una pregunta. La ayuda funciona sin internet": "Choose a picture or type a question. Help works offline", "No encontramos ese objeto. Prueba otra palabra": "We couldn't find that object. Try another word", "Cuéntame cómo te sientes": "Tell me how you feel", "Descansa a tu manera": "Rest your way", "Actividades a tu ritmo": "Activities at your own pace", "Conoce lo que puede pasar": "Learn what may happen", "Gira, explora y escucha objetos": "Rotate, explore and listen to objects", "El agua está dentro del vaso. Puedes beber cuando tengas sed": "Water is inside the glass. You can drink when you are thirsty", "Es una fruta. Tiene piel, pulpa y un tallo": "It is a fruit. It has skin, flesh and a stem", "Quiero una manzana": "I want an apple", "Es redonda. Puedes hacerla rodar y jugar con ella": "It is round. You can roll it and play with it", "El jabón y el agua ayudan a limpiar las manos": "Soap and water help clean your hands", "Tiene un mango y cerdas. Sirve para limpiar los dientes": "It has a handle and bristles. It helps clean your teeth", "Tiene páginas. Puedes abrirlo para leer o mirar imágenes": "It has pages. You can open it to read or look at pictures", "Es un lugar donde podemos vivir. Tiene techo, puerta y ventanas": "It is a place where we can live. It has a roof, a door and windows", "La cama tiene colchón y almohada. Sirve para descansar": "A bed has a mattress and pillow. It is for resting", "La leche es una bebida. Este es un envase de leche": "Milk is a drink. This is a container of milk", "Es un alimento. Puedes pedir un trozo de pan": "It is food. You can ask for a piece of bread", "Sirve para dibujar o escribir. Tiene una punta": "It is for drawing or writing. It has a point", "Este es un inodoro. Puedes pedir ir al baño": "This is a toilet. You can ask to go to the bathroom", "Cubren los oídos. Pueden ayudar a reducir algunos ruidos": "They cover your ears. They can help reduce some noises", "Tiene compartimentos para llevar materiales": "It has compartments for carrying things", "Puedes decir: Quiero tomar agua": "You can say: I want to drink water", "Toca o muestra el pictograma de agua": "Tap or show the water picture", "Di: Quiero tomar agua": "Say: I want to drink water", "Pide ayuda a un adulto si la necesitas": "Ask an adult for help if you need it", "Puedes decir: Tengo hambre": "You can say: I'm hungry", "Muestra la imagen de comida": "Show the food picture", "Di: Tengo hambre": "Say: I'm hungry", "Elige lo que quieres comer con tu cuidador": "Choose what you want to eat with your caregiver", "Puedes decir: Necesito ir al baño": "You can say: I need to use the bathroom", "Muestra el pictograma del baño": "Show the bathroom picture", "Di: Necesito ir al baño": "Say: I need to use the bathroom", "Pide ayuda si la necesitas": "Ask for help if you need it", "Puedes pedir un descanso": "You can ask for a break", "Di: Necesito descansar": "Say: I need to rest", "Elige un lugar tranquilo con tu cuidador": "Choose a quiet place with your caregiver", "Puedes volver cuando quieras": "You can come back whenever you want", "Puedes pedir ayuda a un adulto de confianza": "You can ask a trusted adult for help", "Di: Necesito ayuda": "Say: I need help", "Muestra dónde te duele o qué necesitas": "Show where it hurts or what you need", "Busca a un adulto de confianza": "Find a trusted adult", "Puedes pedir un lugar con menos estímulos": "You can ask for a place with less stimulation", "Di: Necesito una pausa": "Say: I need a break", "Si quieres, busca un lugar tranquilo con tu cuidador": "If you want, find a quiet place with your caregiver", "Puedes volver cuando estés listo o lista": "You can come back when you are ready", "Puedes mostrar cómo te sientes. Todas las emociones son válidas": "You can show how you feel. All emotions are valid", "Abre Mis emociones": "Open My emotions", "Elige la imagen que más se parece a cómo te sientes": "Choose the picture that best matches how you feel", "Puedes compartirla o guardarla para ti": "You can share it or keep it to yourself", "Puedes seguir una actividad paso a paso": "You can follow an activity step by step", "Abre Mi rutina": "Open My routine", "Elige una actividad": "Choose an activity", "Avanza cuando tú quieras": "Move on whenever you want", "Podemos explorar imágenes juntos": "We can explore pictures together", "Elige un pictograma": "Choose a pictogram", "Escucha su explicación": "Listen to its explanation", "Gíralo para verlo de otros lados": "Rotate it to see other sides", "Puedes formar una frase con imágenes": "You can build a sentence with pictures", "Elige las imágenes que quieras": "Choose the pictures you want", "Revisa tu frase": "Check your sentence", "Toca Hablar para escucharla": "Tap Speak to hear it", "Puedes decir que no. No tienes que aceptar algo que no quieres": "You can say no. You don't have to accept something you don't want", "Abre Quiero decir": "Open I want to say", "Elige No o No quiero": "Choose No or I don't want", "Pide ayuda a un adulto de confianza si la necesitas": "Ask a trusted adult for help if you need it", "No estoy segura de lo que necesitas. Puedes elegir una imagen o pedir ayuda a una persona de confianza": "I'm not sure what you need. You can choose a picture or ask a trusted person for help", "Elige una imagen que muestre lo que necesitas": "Choose a picture that shows what you need", "También puedes pedir ayuda": "You can also ask for help", "¡Hola! Soy Mi Mundo TEA. Estoy aquí para acompañarte. ¿Quieres hablar, jugar o descansar? Tú eliges. Vamos a tu ritmo": "Hello! I'm Mi Mundo TEA. I'm here with you. Would you like to talk, play or rest? You choose. Let's go at your pace", "Toca una sola imagen y escucharás una frase completa. Puedes pedir agua, decir cómo te sientes, señalar dónde te duele, pedir una pausa o decir que no. Elige un tema para ver otras imágenes. Repetir dice lo último otra vez y Detener para la voz. Tú decides qué comunicar": "Tap one picture to hear a complete sentence. You can ask for water, say how you feel, show where it hurts, ask for a break or say no. Choose a topic for more pictures. Repeat says the last message again and Stop stops the voice. You decide what to communicate", "Toca una imagen para añadir una palabra a tu frase. Si activas voz automática, escucharás cada palabra al tocarla. Pulsa Hablar para escuchar toda la frase. Borrar quita la última palabra y Limpiar quita todas. El botón Números te permite elegir números del cero al cien. Puedes decir que no, pedir ayuda o hacer una pausa": "Tap a picture to add a word to your sentence. With automatic speech on, you hear each word as you tap. Press Speak to hear the whole sentence. Delete last removes the last word and Clear removes all words. Numbers lets you choose numbers from zero to one hundred. You can say no, ask for help or take a break", "Toca una letra del abecedario para escuchar su nombre. Cada tarjeta muestra la letra mayúscula y minúscula. Puedes elegir el tamaño de las letras y detener la voz cuando quieras": "Tap a letter to hear its name. Each card shows the uppercase and lowercase letter. You can choose letter size and stop the voice whenever you want", "Toca un número y escucharás su nombre. Puedes cambiar el grupo de números para ver desde el cero hasta el cien. Usa Anteriores o Siguientes para avanzar. Si quieres, puedes practicar contando manzanas": "Tap a number to hear its name. Change the number group to see zero through one hundred. Use Previous or Next to move between groups. You can practice counting apples if you want", "Elige una rutina. Mira las imágenes y lee o escucha cada paso. Pulsa el botón del altavoz para escucharlo. Marca un paso cuando lo hayas hecho. Puedes avanzar a tu ritmo o pedir ayuda": "Choose a routine. Look at the pictures and read or listen to each step. Press the speaker to hear it. Mark each step when you finish. Go at your own pace or ask for help", "Mira los pasos de esta rutina. Puedes escuchar cada uno tocando su altavoz. Cuando termines un paso, toca Marcar. Si quieres, puedes volver a empezar. No hay prisa": "Look at the steps in this routine. Tap the speaker to hear each step. When you finish a step, tap Mark done. You can start over if you want. There is no rush", "Cuéntame, ¿cómo te sientes hoy? Toca una imagen que se parezca a lo que sientes. Si no sabes, está bien. Puedes pedir silencio, ayuda, compañía o una pausa. Todas las emociones son válidas": "How do you feel today? Tap a picture that matches how you feel. It's okay if you don't know. You can ask for quiet, help, company or a break. All emotions are valid", "Este es un lugar para hacer una pausa. Puedes elegir cuánto tiempo quieres descansar o comenzar una guía suave de respiración. Si no te apetece, no tienes que hacerlo. Puedes detener la guía cuando quieras y cambiar los colores": "This is a place to take a break. Choose how long to rest or start a gentle breathing guide. You don't have to do it if you don't want to. Stop the guide whenever you want and change the colors", "Toca cualquier imagen para escuchar su nombre. Puedes repetir todas las veces que quieras. No hay preguntas ni respuestas incorrectas": "Tap any picture to hear its name. Repeat as often as you want. There are no questions or wrong answers", "Elige una actividad. Puedes unir imágenes y palabras, contar objetos o completar patrones. No hay cronómetro ni castigos. Puedes intentar otra vez, escuchar números y letras o volver cuando quieras": "Choose an activity. Match pictures and words, count objects or complete patterns. There is no timer or punishment. Try again, listen to numbers and letters or go back whenever you want", "Mira o escucha la pregunta. Toca la imagen que corresponda a la palabra. Si quieres probar otra respuesta, puedes hacerlo. Cuando estés listo, pasa a la siguiente actividad": "Look at or listen to the question. Tap the picture that matches the word. You can try another answer. When you're ready, move to the next activity", "Mira las manzanas y cuéntalas una a una. Toca el número que corresponda. Escucharás el nombre del número. Puedes intentar otra vez si quieres": "Look at the apples and count them one by one. Tap the matching number. You will hear its name. You can try again if you want", "Mira las imágenes de izquierda a derecha. Busca cuáles se repiten. Toca la imagen que creas que sigue. Puedes volver a intentarlo o salir de la actividad": "Look at the pictures from left to right. Find the repeating pattern. Tap the picture you think comes next. Try again or leave the activity", "Elige una historia para conocer lo que puede pasar en una situación. Mira las imágenes, pulsa Escuchar para oír la escena y Siguiente para continuar. Puedes volver atrás o descansar": "Choose a story to learn what may happen in a situation. Look at the pictures, press Listen to hear the scene and Next to continue. You can go back or take a break", "Mira esta escena. Pulsa Escuchar si quieres oír el texto. Usa Anterior o Siguiente para recorrer la historia a tu ritmo. Puedes cerrar la historia cuando quieras": "Look at this scene. Press Listen to hear the text if you want. Use Previous or Next to go through the story at your own pace. Close the story whenever you want", "Aquí puedes crear y elegir perfiles, ajustar la accesibilidad, personalizar imágenes, rutinas e historias, y consultar los registros de uso. También puedes autorizar a un profesional con un PIN independiente. Selecciona un tema de ayuda para conocer los pasos": "Create and choose profiles, adjust accessibility, personalize pictures, routines and stories, and view usage records. You can also authorize a professional with a separate PIN. Choose a help topic for instructions", "Aquí puedes personalizar el comunicador, las rutinas, las historias y las preferencias del perfil autorizado. Puedes consultar y exportar registros de uso. Los permisos, perfiles y respaldos los administra el padre o cuidador. Selecciona un tema para conocer los pasos": "Personalize the communicator, routines, stories and settings of the authorized profile. View and export usage records. Parents or caregivers manage permissions, profiles and backups. Choose a topic for instructions", "En Perfiles de este dispositivo, selecciona el perfil activo. Pulsa Nuevo para crear otro perfil o Renombrar para cambiar su nombre. Eliminar borra los datos de ese perfil, por lo que conviene respaldarlos primero": "In Profiles on this device, choose the active profile. Press New to create another or Rename to change its name. Delete removes that profile's data, so make a backup first", "En Acceso profesional, selecciona el perfil que quieres compartir en este dispositivo. Crea un PIN profesional distinto al tuyo, confírmalo y guarda. Puedes revocar este acceso cuando quieras": "In Professional access, choose the profile to share on this device. Create a professional PIN different from yours, confirm it and save. Revoke access whenever you want", "Elige el tema, el tamaño de texto e imágenes, la velocidad y el tono de voz. Puedes reducir las animaciones y activar la lectura al tocar imágenes. Pulsa Guardar preferencias y utiliza Probar voz para comprobarla": "Choose the theme, text and picture sizes, speech speed and pitch. Reduce animations and enable speech on picture taps. Press Save preferences and try the voice sample", "Pulsa Añadir imagen. Escribe una palabra o frase, elige un símbolo o añade una fotografía propia y guarda. También puedes editar o eliminar tus imágenes y seleccionar el vocabulario visible": "Press Add picture. Enter a word or sentence, choose a symbol or add your own photo, and save. You can edit or delete pictures and select visible vocabulary", "Pulsa Crear en Rutinas o Historias visuales. Escribe un nombre y añade los pasos, uno por línea, con un símbolo, una barra vertical y su texto. Guarda el contenido. También puedes editar los materiales existentes": "Press Create in Routines or Visual stories. Enter a name and add steps, one per line, with a symbol, a vertical bar and its text. Save. You can edit existing materials", "Los registros muestran frases reproducidas, rutinas finalizadas y actividades resueltas durante los últimos siete días. Pulsa Exportar informe CSV para guardar los registros. No son evaluaciones clínicas": "Records show spoken sentences, completed routines and activities over the last seven days. Press Export CSV report to save the records. They are not clinical assessments", "Pulsa Exportar copia JSON para guardar un respaldo local de los perfiles y materiales. Puedes restaurarlo desde el mismo panel. Guarda el archivo en un lugar seguro, porque no está cifrado y puede contener información personal": "Press Export JSON backup to save profiles and materials locally. Restore it from the same panel. Store the file securely because it is not encrypted and may contain personal information", "Elige un objeto. Puedes girarlo y escuchar su explicación": "Choose an object. Rotate it and listen to its explanation", "Toca una imagen para escuchar su nombre": "Tap a picture to hear its name", "Cuenta las manzanas. Elige un número": "Count the apples. Choose a number", "Mira las imágenes. Elige la que sigue": "Look at the pictures. Choose what comes next", "Terminaste. Puedes descansar": "You're done. You can rest", "Cuando termines, toca Ya terminé": "When you finish, tap I'm done", "Mira esta escena. Toca Escuchar si quieres": "Look at this scene. Tap Listen if you want", "Elige lo que quieres hacer": "Choose what you want to do", "Toca una imagen para decir lo que necesitas": "Tap a picture to say what you need", "Toca una imagen. Puedes decir lo que quieras": "Tap a picture. You can say what you want", "Elige una rutina. Vamos a tu ritmo": "Choose a routine. Let's go at your pace", "Cuéntame, ¿cómo te sientes hoy? Toca una imagen": "How do you feel today? Tap a picture", "Puedes descansar. Tú eliges": "You can rest. You choose", "Elige una actividad o toca y escucha": "Choose an activity or tap and listen", "Toca un número para escucharlo": "Tap a number to hear it", "Toca una letra para escucharla": "Tap a letter to hear it", "Elige una historia": "Choose a story", "Estoy aquí si necesitas ayuda": "I'm here if you need help", "¡Hola! Soy Mi Mundo TEA. Estoy aquí para ayudarte. Vamos a tu ritmo. Tú eliges": "Hello! I'm Mi Mundo TEA. I'm here to help. Let's go at your pace. You choose", "Hola, soy Mi Mundo TEA. Si quieres comunicarte, jugar o ver tus rutinas, elige Acceso niño. Los padres y cuidadores entran por Acceso padre. Los profesionales pueden entrar con su PIN si el padre les ha dado permiso": "Hello, I'm Mi Mundo TEA. To communicate, play or see your routines, choose Child access. Parents and caregivers use Parent access. Professionals can enter with their PIN if the parent has given permission", "La voz no está disponible en este dispositivo": "Speech is not available on this device", "No se pudo iniciar la voz": "Could not start speech", "No se pudo reproducir la voz. Revisa las voces del dispositivo": "Could not play speech. Check your device voices", "Mi Mundo TEA es un proyecto de apoyo a la comunicación y autonomía. Su uso no exige pagos. Si deseas colaborar de manera voluntaria con su mantenimiento y el desarrollo de nuevas herramientas, puedes contactar al desarrollador. No hay monto mínimo ni ventajas por aportar": "Mi Mundo TEA supports communication and independence. It is free to use. If you would like to voluntarily support maintenance and new tools, contact the developer. There is no minimum contribution or special benefit for contributing", "Los enlaces abren servicios externos. No se envían datos del perfil ni se solicita información bancaria dentro de la app. Los aportes no conceden derechos sobre recursos de terceros": "Links open external services. Profile data is not sent and the app does not ask for banking information. Contributions do not grant rights to third-party resources", "Abecedario en español": "English alphabet (with Spanish Ñ)", "Acompañamiento de Mi Mundo TEA": "Mi Mundo TEA guidance", "Actividades resueltas": "Completed activities", "Administra los perfiles, permisos y preferencias del entorno infantil.": "Manage child profiles, permissions and preferences.", "Agrega fotografías propias o símbolos. Las expresiones esenciales se mantienen disponibles.": "Add your own photos or symbols. Essential expressions remain available.", "Alto contraste": "High contrast", "Borrar registros": "Delete records", "Busca en tus canciones guardadas. La conexión en línea requiere configurar el servicio una sola vez.": "Search your saved songs. Online search requires one-time service setup.", "Busca una canción o música": "Find a song or music", "Buscar en YouTube": "Search YouTube", "Buscar videos en el catálogo (adultos)": "Search video catalog (adults)", "Claro neutro": "Light neutral", "Comenzar": "Begin", "Comunicador, emociones, rutinas, historias y juegos. Se guarda por perfil.": "Communication, emotions, routines, stories and games. Saved per profile.", "Condiciones de YouTube": "YouTube terms", "Conexión privada preconfigurada. Actívala únicamente después de asociar el servicio a un proyecto API propio de Mi Mundo TEA y notificar a Google que la app está dirigida a niños. No envía nombres ni perfiles.": "Private connection preconfigured. Activate only after associating the service with Mi Mundo TEA's own API project and notifying Google that the app is child-directed. It does not send names or profiles.", "Confirmar PIN profesional": "Confirm professional PIN", "Confirmo que el servicio está configurado para Mi Mundo TEA": "I confirm the service is configured for Mi Mundo TEA", "Contar manzanas": "Count apples", "Contenido de YouTube · necesita internet. Puede mostrar publicidad y recomendaciones. La música no se inicia sola.": "YouTube content · internet required. May display ads and recommendations. Music does not start on its own.", "Del 0 al 100": "From 0 to 100", "Deshabilitar reproductor": "Disable player", "Detener sonidos": "Stop sounds", "El niño puede pedir ayuda, escuchar la instrucción o detener la voz en cualquier momento.": "The child can ask for help, listen to instructions or stop speech at any time.", "El tablero no guarda el contenido de los mensajes directos. Usa la copia impresa si el dispositivo no está disponible.": "The board does not save the content of direct messages. Use a printed copy if the device is unavailable.", "Elige un objeto, escúchalo y míralo desde diferentes lados.": "Choose an object, listen to it and view it from different sides.", "Encuentra lo que sigue": "Find what comes next", "Enlace individual de YouTube o ID": "Individual YouTube link or ID", "Escucha lo que te gusta, a tu ritmo.": "Listen to what you like, at your own pace.", "Escuchar letras": "Listen to letters", "Escuchar números": "Listen to numbers", "Exportar tablero para imprimir": "Export board for printing", "Frases reproducidas": "Spoken sentences", "Guardar video": "Save video", "Habilitar acceso": "Enable access", "La búsqueda en línea está disponible directamente para el niño después de configurar el servicio una vez. No requiere aprobar cada canción; YouTube puede presentar anuncios, recomendaciones y enlaces propios. Supervisa su reproducción.": "Online search is available directly to the child after one-time service setup. Individual songs do not require approval; YouTube may display ads, recommendations and links. Supervise playback.", "La voz se activa automáticamente en esta actividad.": "Speech is automatic in this activity.", "Las 27 letras del abecedario, incluida la Ñ. La voz es automática.": "English letter names, with the Spanish Ñ included as an extra. Speech is automatic.", "Leer cada palabra al tocarla": "Read each word when tapped", "Leer instrucciones breves al entrar a una actividad": "Read brief instructions when entering an activity", "Los perfiles y fotografías permanecen en este dispositivo. La aplicación utiliza cuentas verificadas y no tiene publicidad propia ni cámaras. Los servicios externos de música y pictogramas requieren conexión y aplican sus propias condiciones; YouTube puede mostrar publicidad. El respaldo contiene información personal sin cifrar: guárdalo en un lugar seguro. Las voces dependen de las opciones del sistema operativo.": "Profiles and photos stay on this device. The app has no ads of its own, accounts or cameras. External music and pictogram services require internet and have their own terms; YouTube may show ads. Backups contain unencrypted personal information: store securely. Voices depend on operating system options.", "Los resultados externos no están revisados individualmente. Supervisa al niño; el filtro de búsqueda no garantiza contenido apto.": "External results are not reviewed individually. Supervise the child; search filters do not guarantee appropriate content.", "MI MUNDO VISUAL": "MY VISUAL WORLD", "Melodía suave · sin internet": "Gentle melody · offline", "Mensajes completos con un toque. Las imágenes personalizadas del perfil aparecen en Mis fotos. Escribe una frase completa al añadir cada foto.": "Complete messages with one tap. Custom profile pictures appear in My photos. Write a complete sentence when adding each photo.", "Mi música": "My music", "Mi selección": "My selection", "Mi selección local": "My local selection", "MiMundo TEA 1.0.13 R30 · Apoyo a la comunicación y autonomía; no es una herramienta diagnóstica ni reemplaza acompañamiento profesional.": "MiMundo TEA 1.0.13 R30 · Supports communication and independence; not a diagnostic tool or substitute for professional support.", "Modo oscuro": "Dark mode", "Modo sencillo: menos opciones y rutinas de un paso": "Simple mode: fewer options and one-step routines", "Multicolor": "Multicolor", "Multicolor suave": "Soft multicolor", "Muy grande": "Very large", "No habilitado. Asigna un perfil y un PIN independiente para el profesional.": "Not enabled. Assign a profile and a separate PIN for the professional.", "No hay videos guardados todavía.": "No saved videos yet.", "Nombre para el niño": "Name for the child", "Oscuro": "Dark", "PIN profesional": "Professional PIN", "Perfil activo": "Active profile", "Preferencias rápidas": "Quick preferences", "Privacidad de Google": "Google privacy", "Puedes escucharla o detenerla cuando quieras.": "Listen or stop whenever you want.", "Registro de uso · últimos 7 días": "Usage records · last 7 days", "Reiniciar": "Reset", "Respirar a mi ritmo": "Breathe at my pace", "Rutinas finalizadas": "Completed routines", "Salir del panel": "Exit panel", "Seleccionar vocabulario visible": "Select visible vocabulary", "Si te resulta cómodo, puedes seguir una guía suave. Deténla cuando quieras.": "If it feels comfortable, follow a gentle guide. Stop whenever you want.", "Siguiente →": "Next →", "Siguientes →": "Next →", "← Anteriores": "← Previous", "Sin animaciones": "No animations", "Sin movimiento hasta que lo elijas.": "No movement until you choose it.", "Son registros de uso, no resultados clínicos. Las emociones y el contenido de las frases no se guardan.": "These are usage records, not clinical results. Emotions and sentence contents are not saved.", "Tablero visual · Quiero decir": "Visual board · I want to say", "Tamaño de imágenes de los módulos": "Module picture size", "Tamaño del texto": "Text size", "Tarjetas por página en Quiero decir": "Cards per page in I want to say", "Una pausa": "A break", "¿Quieres practicar contando objetos?": "Would you like to practice counting objects?", "12 tarjetas": "12 cards", "6 tarjetas · menos estímulos": "6 cards · less stimulation", "Explicando…": "Explaining…", "Explicación finalizada": "Explanation finished", "Voz no disponible. Puedes leer el texto.": "Speech unavailable. You can read the text.", "Explicación enviada a la voz del dispositivo": "Explanation sent to the device voice", "Preparando la voz…": "Preparing speech…", "Cerrar ayuda": "Close help", "Buscar objetos": "Find objects", "Girar a la izquierda": "Rotate left", "Girar a la derecha": "Rotate right", "Escuchar explicación": "Listen to explanation", "Acceso del niño a toda la biblioteca": "Child access to the full library", "Acceso profesional no habilitado.": "Professional access is not enabled.", "Acepto reemplazar los datos locales.": "I agree to replace the local data.", "Actualiza el servicio de búsqueda a la versión 1.3.4 para comprobar la reproducción de los videos.": "Update the search service to version 1.3.4 to check video playback.", "Aún no hay historias.": "No stories yet.", "Aún no hay rutinas.": "No routines yet.", "Biblioteca desactivada. Las tarjetas personalizadas guardadas anteriormente se conservan.": "Library disabled. Previously saved custom cards are kept.", "Busca música en YouTube o en tus favoritos.": "Search YouTube or your favorite music.", "Busca palabras de uso cotidiano. Las imágenes seleccionadas se guardan en este dispositivo y se pueden utilizar sin conexión.": "Search for everyday words. Selected pictures are saved on this device and can be used offline.", "Búsquedas rápidas": "Quick searches", "Categoría": "Category", "Catálogo completo deshabilitado para este perfil. Las tarjetas guardadas siguen disponibles.": "Full catalog disabled for this profile. Saved cards remain available.", "Catálogo completo en español. Activa una vez la biblioteca para consultar todas las imágenes automáticamente. Las tarjetas básicas se preparan para uso sin conexión.": "Full catalog in your selected language. Enable the library once to browse all pictures automatically. Basic cards are prepared for offline use.", "Catálogo inválido": "Invalid catalog", "Catálogo vacío": "Empty catalog", "Configura primero el proyecto de conexión de Mi Mundo TEA.": "Set up the Mi Mundo TEA connection first.", "Confirma el uso no comercial para continuar.": "Confirm noncommercial use to continue.", "Confirma primero las condiciones de uso.": "Confirm the terms of use first.", "Confirmo que usaré estos recursos para fines no comerciales.": "I confirm that I will use these resources for noncommercial purposes.", "Consultando catálogo completo…": "Loading the full catalog…", "Crea un PIN de 4 a 8 dígitos para proteger la configuración local.": "Create a 4 to 8 digit PIN to protect local settings.", "Créditos y licencias de imágenes": "Image credits and licenses", "EXPLORA EN 3D": "EXPLORE IN 3D", "El padre o cuidador debe habilitar este acceso desde su panel y asignar un perfil infantil.": "The parent or caregiver must enable this access in their panel and assign a child profile.", "El perfil admite hasta 150 imágenes personalizadas.": "The profile supports up to 150 custom pictures.", "El profesional ya no podrá entrar con su PIN.": "The professional will no longer be able to sign in with their PIN.", "Elige cualquier imagen. No hay preguntas.": "Choose any picture. There are no questions.", "Elige cuando estés listo.": "Choose when you are ready.", "Elige otra opción.": "Choose another option.", "Escribe aquí": "Type here", "Escribe el texto de la tarjeta.": "Enter the card text.", "Escribe un enlace válido y un nombre.": "Enter a valid link and a name.", "Escribe un nombre propio y guarda el video para revisarlo.": "Enter a name and save the video for review.", "Escribe un nombre.": "Enter a name.", "Escribe una palabra.": "Enter a word.", "Escuchar instrucción": "Listen to instruction", "Esta tarjeta ya está guardada.": "This card is already saved.", "Esta versión de la canción no admite reproducción aquí.": "This version of the song cannot play here.", "Este video no admite reproducción aquí. Elige otro.": "This video cannot play here. Choose another one.", "Este video ya no está disponible.": "This video is no longer available.", "Formato de catálogo no reconocido": "Unrecognized catalog format", "Formato de respaldo no compatible.": "Unsupported backup format.", "Guardando imagen para usar sin conexión…": "Saving picture for offline use…", "Habilita todas las tarjetas aptas para niños en este perfil, sin guardarlas una por una. El catálogo se consulta por páginas.": "Enable all child-appropriate cards for this profile without saving them one by one. Browse the catalog by page.", "Habilitado en este perfil:": "Enabled for this profile:", "Habilitado para": "Enabled for", "Imagen guardada en el comunicador y en Quiero decir. Disponible sin conexión.": "Picture saved in Communicate and I want to say. Available offline.", "Imagen inválida.": "Invalid picture.", "Imagen no válida": "Invalid picture", "Ingresa 1 a 30 pasos válidos (máximo 300 caracteres por paso).": "Enter 1 to 30 valid steps (up to 300 characters each).", "Ingresa tu PIN personal.": "Enter your personal PIN.", "Instala o activa una voz masculina local en español en los ajustes del dispositivo.": "Enable a local male Spanish voice in device settings.", "La biblioteca no está habilitada.": "The library is not enabled.", "La búsqueda funciona en HTML portátil, pero YouTube necesita identificar el origen para reproducir. Abre INICIAR_WEB.bat desde la carpeta del ZIP o utiliza la app Android o Windows. No necesitas cambiar la clave.": "Search works in portable HTML, but YouTube requires an identified origin for playback. Open INICIAR_WEB.bat from the ZIP folder or use the Android or Windows app. You do not need to change the key.", "La foto se reduce de tamaño y se guarda localmente.": "The photo is resized and saved locally.", "La frase tiene 30 palabras. Puedes borrarla o limpiarla.": "The sentence has 30 words. You can delete a word or clear it.", "Las palabras esenciales no se pueden ocultar.": "Essential words cannot be hidden.", "Lo que puedo decir": "What I can say", "Los PIN no coinciden.": "The PINs do not match.", "Mi tablero de comunicación": "My communication board", "Máximo 100 elementos.": "Maximum 100 items.", "Máximo 150 imágenes personalizadas.": "Maximum 150 custom pictures.", "Máximo 150 videos por perfil.": "Maximum 150 videos per profile.", "Máximo 30 perfiles locales.": "Maximum 30 local profiles.", "Música instrumental suave": "Gentle instrumental music", "No hay espacio para este respaldo. Los datos actuales no se reemplazaron.": "Not enough space for this backup. Current data has not been replaced.", "No hay espacio suficiente. Elimina imágenes que no uses.": "Not enough space. Delete pictures you no longer use.", "No hay videos compatibles en esta página. Prueba otra búsqueda o la página siguiente.": "No compatible videos on this page. Try another search or the next page.", "No se detectó una voz masculina local en español. Instálala en los ajustes del equipo.": "No local male Spanish voice was found. Install one in device settings.", "No se encontraron imágenes. Prueba otra palabra.": "No pictures found. Try another word.", "No se pudo abrir el enlace. Puedes copiar los datos de contacto.": "The link could not be opened. You can copy the contact details.", "No se pudo abrir el reproductor. Vuelve a intentar.": "The player could not open. Try again.", "No se pudo cargar el catálogo. Comprueba internet o el espacio local. Las tarjetas existentes siguen disponibles.": "The catalog could not be loaded. Check internet access or local storage. Existing cards remain available.", "No se pudo completar la operación.": "The operation could not be completed.", "No se pudo conectar con YouTube. Comprueba internet o vuelve a intentarlo. Puedes usar tu selección guardada.": "Could not connect to YouTube. Check internet or try again. You can use your saved selection.", "No se pudo consultar la biblioteca. Revisa la conexión e inténtalo otra vez. Tus imágenes guardadas siguen disponibles.": "Could not access the library. Check your connection and try again. Saved pictures remain available.", "No se pudo descargar la imagen. Intenta nuevamente.": "Could not download the picture. Try again.", "No se pudo exportar.": "Could not export.", "No se pudo guardar la configuración.": "Could not save settings.", "No se pudo guardar. El almacenamiento puede estar lleno. Exporta una copia.": "Could not save. Storage may be full. Export a backup.", "No se pudo leer la imagen.": "Could not read the picture.", "No se pudo recuperar el catálogo guardado.": "Could not restore the saved catalog.", "No se puede guardar la autorización en este dispositivo.": "Permission could not be saved on this device.", "No se reproduce · elegir otro": "Cannot play · choose another", "PIN no válido.": "Invalid PIN.", "Perfil inválido.": "Invalid profile.", "Perfil no válido.": "Invalid profile.", "Preparando biblioteca básica:": "Preparing the basic library:", "Página": "Page", "Reemplazará todos los perfiles locales. El PIN de padre se conserva; el acceso profesional se revoca y debe habilitarse nuevamente.": "This will replace all local profiles. The parent PIN is kept; professional access is revoked and must be enabled again.", "Reproductor de música": "Music player", "Resultados de YouTube": "YouTube results", "Revisa el PIN y su confirmación.": "Check the PIN and confirmation.", "Revisa el contenido antes de habilitarlo.": "Review content before enabling it.", "Revisa el nuevo PIN.": "Check the new PIN.", "Se comprobarán las voces locales del equipo.": "Local device voices will be checked.", "Se eliminará del perfil activo.": "It will be removed from the active profile.", "Se eliminarán los registros de uso de este perfil.": "Usage records for this profile will be deleted.", "Se eliminarán sus datos locales. Esta acción no se puede deshacer.": "Its local data will be deleted. This cannot be undone.", "Se omitió este video durante esta sesión.": "This video was skipped for this session.", "Se quitará del comunicador de este perfil.": "It will be removed from this profile's communicator.", "Selecciona un respaldo de hasta 10 MB.": "Select a backup up to 10 MB.", "Selecciona una voz y escucha la muestra.": "Select a voice and listen to a sample.", "Señala una imagen para expresar lo que quieres decir. Abre este archivo en el navegador y usa Imprimir.": "Point to a picture to express what you want to say. Open this file in your browser and choose Print.", "Siguiente página": "Next page", "Sin conexión al catálogo. Usando el índice guardado.": "Catalog offline. Using the saved index.", "Solo se envían las palabras de búsqueda al proveedor. No escribas nombres, datos privados ni información del niño.": "Only search words are sent to the provider. Do not enter names, private data or information about the child.", "Terminó la pausa.": "The break is over.", "Tiempo de espera agotado": "Request timed out", "Tipo de actividad": "Activity type", "Tu padre o cuidador desactivó el reproductor.": "Your parent or caregiver disabled the player.", "Usa un PIN diferente al del padre.": "Use a PIN different from the parent's PIN.", "Usa un PIN diferente al profesional.": "Use a PIN different from the professional's PIN.", "Usa una imagen PNG, JPEG o WebP de hasta 12 MB.": "Use a PNG, JPEG or WebP picture up to 12 MB.", "Ver todos los pasos": "See all steps", "Video de YouTube": "YouTube video", "Video guardado. Revísalo antes de habilitar la biblioteca.": "Video saved. Review it before enabling the library.", "Voz guardada (no disponible en este equipo)": "Saved voice (unavailable on this device)", "Movimiento reducido por el dispositivo": "Motion reduced by device settings", "levantar la mano": "raise my hand", "lista de compras": "shopping list", "un perfil eliminado": "a deleted profile", "Cuándo": "When", "Cuándo será": "When will it be", "Cuántas manzanas hay": "How many apples are there", "Círculo azul": "Blue circle", "Círculo verde": "Green circle", "Dónde": "Where", "Dónde está": "Where is it", "Qué": "What", "Qué es eso": "What is that", "Qué imagen sigue": "Which picture comes next", "¿Qué quieres escuchar?": "What would you like to listen to?", "← Todas las rutinas": "← All routines", "← Todos los pictogramas": "← All pictograms", "✓ Terminaste la rutina.": "✓ You finished the routine.", "✓ Terminaste la rutina. ¡Bien hecho!": "✓ You finished the routine. Well done!", "✓ Ya terminé": "✓ I'm done", "✓ ¡Lo encontraste!": "✓ You found it!", "💡 Muéstrame una pista": "💡 Show me a hint", "🔊 Escuchar explicación": "🔊 Listen to explanation", "🔊 Voz automática": "🔊 Automatic speech", "🗣️ Una imagen, una frase": "🗣️ One picture, one sentence", "Voz masculina latinoamericana integrada": "Built-in Latin American male voice", "Voz neuronal masculina integrada": "Built-in male neural voice", "Voz masculina en español e inglés. Las locuciones integradas se preparan durante la compilación. Para textos nuevos se utiliza una voz masculina local del idioma elegido, si está disponible.": "Male voices in Spanish and English. Built-in speech clips are prepared during compilation. For new text, a local male voice in the selected language is used if available.", "Probar voz del idioma": "Test selected language voice", "No se encontró una voz local compatible para este texto.": "No compatible local voice was found for this text.", "Preparar voces": "Prepare voices", "Guía de Mi Mundo TEA": "Mi Mundo TEA guide", "Disponible sin internet.": "Available offline.", "Escribe una escena por línea. Formato: emoji | texto. Ejemplo: 🪥 | Lavar mis dientes": "Enter one scene per line. Format: emoji | text. Example: 🪥 | Brush my teeth", "Hola, soy Mi Mundo T E A. si quieres comunicarte, jugar o ver tus rutinas, elige acceso niño. los padres y cuidadores entran por acceso padre. los profesionales pueden entrar con su pin si el padre les ha dado permiso.": "Hello, I am Mi Mundo T E A. To communicate, play or see your routines, choose child access. Parents and caregivers choose parent access. Professionals sign in with their own account and accept the caregiver invitation.", "Hay uno manzanas.": "There is one apple.", "Hay dos manzanas.": "There are two apples.", "Hay tres manzanas.": "There are three apples.", "Hay cuatro manzanas.": "There are four apples.", "Hay cinco manzanas.": "There are five apples.", "Pictogramas: Sergio Palao · ARASAAC (https://arasaac.org) · Gobierno de Aragón · CC BY-NC-SA 4.0.": "Pictograms: Sergio Palao · ARASAAC (https://arasaac.org) · Government of Aragón · CC BY-NC-SA 4.0.", "Toca una imagen.": "Tap a picture.", "Soy Mi Mundo T E A.": "I am Mi Mundo TEA.", "Estoy aquí para acompañarte.": "I am here to support you.", "¿Quieres hablar, jugar o descansar?": "Would you like to talk, play or rest?", "Tú eliges.": "You choose.", "Vamos a tu ritmo.": "Let's go at your pace.", "Estoy aquí para ayudarte.": "I am here to help.", "El agua está dentro del vaso.": "The water is inside the glass.", "Puedes beber cuando tengas sed.": "You can drink when you are thirsty.", "Es redonda.": "It is round.", "Puedes hacerla rodar y jugar con ella.": "You can roll it and play with it.", "Tiene un mango y cerdas.": "It has a handle and bristles.", "Sirve para limpiar los dientes.": "It helps clean your teeth.", "Tiene páginas.": "It has pages.", "Puedes abrirlo para leer o mirar imágenes.": "You can open it to read or look at pictures.", "La cama tiene colchón y almohada.": "The bed has a mattress and a pillow.", "Sirve para descansar.": "It is for resting.", "Es un alimento.": "It is food.", "Puedes pedir un trozo de pan.": "You can ask for a piece of bread.", "Sirve para dibujar o escribir.": "It is used for drawing or writing.", "Tiene una punta.": "It has a point.", "Este es un inodoro.": "This is a toilet.", "Puedes pedir ir al baño.": "You can ask to use the bathroom.", "Cubren los oídos.": "They cover your ears.", "Pueden ayudar a reducir algunos ruidos.": "They can help reduce some sounds.", "Puedes mostrar cómo te sientes.": "You can show how you feel.", "Todas las emociones son válidas.": "All emotions are valid.", "Puedes decir que no.": "You can say no.", "No tienes que aceptar algo que no quieres.": "You do not have to accept something you do not want.", "No estoy segura de lo que necesitas.": "I'm not sure what you need.", "Puedes elegir una imagen o pedir ayuda a una persona de confianza.": "You can choose a picture or ask a trusted person for help.", "Apoyo a la comunicación y autonomía; no es una herramienta diagnóstica ni reemplaza acompañamiento profesional.": "Supports communication and independence; not a diagnostic tool or a substitute for professional support.", "Mi Mundo T E A · Comunicación, aprendizaje y autonomía": "Mi Mundo TEA · Communication, learning and independence", "Hola, soy Mi Mundo T E A": "Hello, I'm Mi Mundo TEA", "Puedes cerrar la ayuda en cualquier momento. Mi Mundo T E A solo habla cuando la solicitas.": "You can close help at any time. Mi Mundo TEA only speaks when you ask.", "¡Hola! Soy Mi Mundo T E A. Estoy aquí para acompañarte. ¿Quieres hablar, jugar o descansar? Tú eliges. Vamos a tu ritmo.": "Hello! I'm Mi Mundo TEA. I'm here with you. Would you like to talk, play or rest? You choose. Let's go at your pace.", "Ayuda de Mi Mundo T E A": "Mi Mundo TEA help", "Preguntar a Mi Mundo T E A": "Ask Mi Mundo TEA", "¡Hola! Soy Mi Mundo T E A. Estoy aquí para ayudarte. Vamos a tu ritmo. Tú eliges.": "Hello! I'm Mi Mundo TEA. I'm here to help. Let's go at your pace. You choose.", "Hola, soy Mi Mundo T E A. Si quieres comunicarte, jugar o ver tus rutinas, elige Acceso niño. Los padres y cuidadores entran por Acceso padre. Los profesionales entran con su cuenta y aceptan la vinculación del cuidador.": "Hello, I'm Mi Mundo TEA. To communicate, play or see your routines, choose Child access. Parents and caregivers use Parent access. Professionals sign in with their own account and accept the caregiver invitation.", "Mi Mundo T E A es un proyecto de apoyo a la comunicación y autonomía. Su uso no exige pagos. Si deseas colaborar de manera voluntaria con su mantenimiento y el desarrollo de nuevas herramientas, puedes contactar al desarrollador. No hay monto mínimo ni ventajas por aportar.": "Mi Mundo TEA supports communication and independence. It is free to use. If you would like to voluntarily support maintenance and new tools, contact the developer. There is no minimum contribution or special benefit for contributing.", "Puedes cerrar la ayuda en cualquier momento. Mi Mundo T E A solo habla cuando la solicitas": "You can close help at any time. Mi Mundo TEA only speaks when you ask", "¡Hola! Soy Mi Mundo T E A. Estoy aquí para acompañarte. ¿Quieres hablar, jugar o descansar? Tú eliges. Vamos a tu ritmo": "Hello! I'm Mi Mundo TEA. I'm here with you. Would you like to talk, play or rest? You choose. Let's go at your pace", "¡Hola! Soy Mi Mundo T E A. Estoy aquí para ayudarte. Vamos a tu ritmo. Tú eliges": "Hello! I'm Mi Mundo TEA. I'm here to help. Let's go at your pace. You choose", "Hola, soy Mi Mundo T E A. Si quieres comunicarte, jugar o ver tus rutinas, elige Acceso niño. Los padres y cuidadores entran por Acceso padre. Los profesionales pueden entrar con su PIN si el padre les ha dado permiso": "Hello, I'm Mi Mundo TEA. To communicate, play or see your routines, choose Child access. Parents and caregivers use Parent access. Professionals can enter with their PIN if the parent has given permission", "Mi Mundo T E A es un proyecto de apoyo a la comunicación y autonomía. Su uso no exige pagos. Si deseas colaborar de manera voluntaria con su mantenimiento y el desarrollo de nuevas herramientas, puedes contactar al desarrollador. No hay monto mínimo ni ventajas por aportar": "Mi Mundo TEA supports communication and independence. It is free to use. If you would like to voluntarily support maintenance and new tools, contact the developer. There is no minimum contribution or special benefit for contributing", "Acompañamiento de Mi Mundo T E A": "Mi Mundo TEA guidance", "Conexión privada preconfigurada. Actívala únicamente después de asociar el servicio a un proyecto API propio de Mi Mundo T E A y notificar a Google que la app está dirigida a niños. No envía nombres ni perfiles.": "Private connection preconfigured. Activate only after associating the service with Mi Mundo TEA's own API project and notifying Google that the app is child-directed. It does not send names or profiles.", "Confirmo que el servicio está configurado para Mi Mundo T E A": "I confirm the service is configured for Mi Mundo TEA", "Configura primero el proyecto de conexión de Mi Mundo T E A.": "Set up the Mi Mundo TEA connection first.", "Guía de Mi Mundo T E A": "Mi Mundo TEA guide", "No estoy seguro de lo que necesitas. Puedes elegir una imagen o pedir ayuda a una persona de confianza.": "I'm not sure what you need. You can choose a picture or ask a trusted person for help.", "No estoy seguro de lo que necesitas. Puedes elegir una imagen o pedir ayuda a una persona de confianza": "I'm not sure what you need. You can choose a picture or ask a trusted person for help", "No estoy seguro de lo que necesitas.": "I'm not sure what you need.", "Busca auto. toca una imagen.": "Find car. Tap a picture.", "Busca auto. Toca una imagen.": "Find car. Tap a picture.", "Busca auto. toca una imagen": "Find car. Tap a picture.", "Busca casa. toca una imagen.": "Find home. Tap a picture.", "Busca casa. Toca una imagen.": "Find home. Tap a picture.", "Busca casa. toca una imagen": "Find home. Tap a picture.", "Busca gato. toca una imagen.": "Find cat. Tap a picture.", "Busca gato. Toca una imagen.": "Find cat. Tap a picture.", "Busca gato. toca una imagen": "Find cat. Tap a picture.", "Busca manzana. toca una imagen.": "Find apple. Tap a picture.", "Busca manzana. Toca una imagen.": "Find apple. Tap a picture.", "Busca manzana. toca una imagen": "Find apple. Tap a picture.", "Busca pelota. toca una imagen.": "Find ball. Tap a picture.", "Busca pelota. Toca una imagen.": "Find ball. Tap a picture.", "Busca pelota. toca una imagen": "Find ball. Tap a picture.", "Busca perro. toca una imagen.": "Find dog. Tap a picture.", "Busca perro. Toca una imagen.": "Find dog. Tap a picture.", "Busca perro. toca una imagen": "Find dog. Tap a picture.", "Busca pez. toca una imagen.": "Find fish. Tap a picture.", "Busca pez. Toca una imagen.": "Find fish. Tap a picture.", "Busca pez. toca una imagen": "Find fish. Tap a picture.", "Busca plátano. toca una imagen.": "Find banana. Tap a picture.", "Busca plátano. Toca una imagen.": "Find banana. Tap a picture.", "Busca plátano. toca una imagen": "Find banana. Tap a picture.", "Busca sol. toca una imagen.": "Find sun. Tap a picture.", "Busca sol. Toca una imagen.": "Find sun. Tap a picture.", "Busca sol. toca una imagen": "Find sun. Tap a picture.", "Busca árbol. toca una imagen.": "Find tree. Tap a picture.", "Busca árbol. Toca una imagen.": "Find tree. Tap a picture.", "Busca árbol. toca una imagen": "Find tree. Tap a picture." };
const R30_MANUAL_EN = [
    ["01 · Getting started", "Register a caregiver or professional account with your email and password. Verify your email using the six-digit code. Caregivers can open the child space or their panel. Switch access signs out. Professionals sign in with their own account and accept received invitations."],
    ["02 · I want to say", "Tap a picture to speak a complete message. Choose a category and page if needed, then Repeat or Stop. You can say no, ask for help or request a break. There is no requirement to speak or answer correctly."],
    ["03 · Communicate", "Select pictures to build a sentence. Speak reads it aloud, Delete last removes the last word and Clear empties it. Automatic speech reads each word. Find words using search, categories or Numbers. Scroll through the pictures."],
    ["04 · Learn, numbers and letters", "Choose matching, exploration, counting or pattern activities. Tap and listen to pictures. Repeat or skip without punishment. Numbers covers 0–100; tap letters to hear their names."],
    ["05 · Routines and visual stories", "Choose a routine and listen to or read each step. Mark completed steps. Stories prepare for situations. Use Previous, Listen and Next at your own pace. Activities are optional."],
    ["06 · Emotions and quiet space", "Choose an emotion or need, including I don't know. In Calm, choose a break, optional guided breathing or music. Press Stop to finish. If the child expresses pain or discomfort, consult a caregiver and, as appropriate, a professional."],
    ["07 · Music and video search", "In My quiet space, search for a song or select Piano, Gentle music, Nature or Children's songs. Press Play. The local melody works offline. YouTube needs internet and initial adult configuration; it may show ads or recommendations. Codes 101 and 150 indicate embedding restrictions: select another version. On Windows use INICIAR_WINDOWS.bat or the compiled app, not the portable HTML, for YouTube."],
    ["08 · Virtual assistant and 3D pictograms", "Tap the avatar for module instructions. The local assistant responds to predefined requests and offers activities. It is not a diagnostic service or unlimited conversational AI. Stop silences it; choose Still image for less motion. Select a 3D object to rotate it and hear its explanation."],
    ["09 · Profiles and permissions", "Caregivers create, rename or select local profiles. Under Professional links, invite a professional using their verified email, choose a profile and a non-sensitive alias. The professional accepts from their own account. You can revoke the link and share non-sensitive materials. Photos and full records are not synchronized. Back up before deleting a local profile."],
    ["10 · Accessibility and speech", "Choose theme, text and picture sizes, cards per page, simple mode, spoken instructions, rate, pitch and volume. Reduce animations if needed, then Save preferences. Choose Español or English at the top to change the built-in vocabulary and voice language. The language choice is saved on this device. Both languages have built-in male speech clips after compilation. New custom words may require a compatible local male TTS voice. Listen to the sample first. Custom content is not automatically translated."],
    ["11 · Pictogram library and photos", "In Personalized communicator, add a picture or symbol with its word or sentence. Edit, delete or choose visible vocabulary. Open the Pictogram library, review and accept terms, synchronize and enable all pictograms for the profile. The child finds it in Communicate. Saved pictures and metadata can be used offline; new images and language metadata require internet. Third-party attribution and non-commercial licensing remain in force."],
    ["12 · Configure routines and stories", "In the adult panel, choose Create or Edit under Routines or Visual stories. Enter a name and each step or scene on one line with a symbol, a vertical bar and the text. Save and check from child access. Add photos through the personalized communicator."],
    ["13 · Configure music", "In the parent panel, open Videos for my quiet space. Enable playback for the profile and add a named individual link or save search results. For online search, review and confirm the child-app service configuration. Individual approval is not needed for every result. Do not publish private credentials."],
    ["14 · Records, privacy and backup", "The panel counts spoken sentences, completed routines and activities in the last seven days; these are not clinical assessments. Export a CSV if needed. Export a JSON backup and keep it safe; it contains unencrypted personal information. Restoring replaces data after confirmation. Profile data stays on the device. Do not share sensitive information over WhatsApp or email."],
    ["15 · Offline use and troubleshooting", "Sign-in and professional links need internet. After signing in, local activities, the basic communicator and this guide can work offline. Videos and new pictures need internet. If speech is unavailable, check volume and preferences. Back up before reinstalling. Contact from child space requires returning to adult access. Contributions are voluntary."]
];
// R30: local interface language, original content and identifiers are never rewritten.
const R30_LANG_KEY = 'mimundo-ui-language-r30';
let r30Lang = 'es';
try {
    if (localStorage.getItem(R30_LANG_KEY) === 'en')
        r30Lang = 'en';
}
catch (_d) { }
const r30Norm = s => String(s).trim().normalize('NFC').replace(/\s+/g, ' ').toLowerCase();
const r30Dict = new Map(Object.entries(R30_EN).map(([k, v]) => [r30Norm(k), v]));
function r30Text(value) {
    if (r30Lang !== 'en' || typeof value !== 'string' || !value.trim())
        return value;
    const t = value.trim(), key = r30Norm(t);
    let result = Object.prototype.hasOwnProperty.call(R30_EN, t) ? R30_EN[t] : r30Dict.get(key);
    if (result === undefined) {
        const plain = key.replace(/^[¡¿]+|[.!?]+$/g, '');
        result = r30Dict.get(plain);
        if (result !== undefined && /[.!?]$/.test(t) && !/[.!?]$/.test(result))
            result += t.slice(-1);
    }
    if (result === undefined) {
        const prefix = t.match(/^([\s▶🔊🗣️📖■⌫←→🤚💬123]+\s+)(.+)$/u);
        if (prefix) {
            const v = r30Text(prefix[2]);
            if (v !== prefix[2])
                result = prefix[1] + v;
        }
    }
    if (result === undefined) {
        const m = t.match(/^(\d+) al (\d+)$/);
        if (m)
            result = m[1] + ' to ' + m[2];
    }
    if (result === undefined) {
        const m = t.match(/^Escuchar letra (.+)$/);
        if (m)
            result = 'Listen to letter ' + m[1];
    }
    if (result === undefined) {
        const m = t.match(/^¡Hola, (.+)!$/);
        if (m)
            result = 'Hello, ' + m[1] + '!';
    }
    if (result === undefined) {
        const m = t.match(/^(\d+) (temas|pasos|escenas|imágenes)$/);
        if (m)
            result = m[1] + ' ' + ({ temas: 'topics', pasos: 'steps', escenas: 'scenes', imágenes: 'pictures' }[m[2]]);
    }
    if (result === undefined) {
        const m = t.match(/^(Busca|Cuál es|Sigue|Me siento|Necesito|Hay) (.+?)([.!?]?)$/i);
        if (m) {
            const v = r30Text(m[2]);
            if (v !== m[2])
                result = ({ busca: 'Find', 'cuál es': 'Which is', sigue: 'Next is', 'me siento': 'I feel', necesito: 'I need', hay: 'There are' }[r30Norm(m[1])]) + ' ' + v.toLowerCase() + m[3];
        }
    }
    if (result === undefined) {
        const patterns = [[/^(\d+) imágenes · Página (\d+) de (\d+)$/i, '$1 pictures · Page $2 of $3'], [/^(\d+) registros en el índice · (\d+) imágenes básicas disponibles sin conexión\.$/i, '$1 indexed items · $2 basic pictures available offline.'], [/^(\d+) registros cargados\. Preparando imágenes básicas…$/i, '$1 items loaded. Preparing basic pictures…'], [/^Preparando biblioteca básica: (\d+) imágenes guardadas…$/i, 'Preparing basic library: $1 pictures saved…'], [/^(\d+) registros · (\d+) imágenes básicas descargadas\. Las demás se consultan en línea\.$/i, '$1 items · $2 basic pictures downloaded. Remaining pictures are available online.'], [/^Habilitado en este perfil: (\d+) pictogramas aptos del catálogo\. Los demás quedan filtrados\. Las imágenes no descargadas necesitan internet\.$/i, 'Enabled for this profile: $1 child-appropriate pictograms. Other items are filtered out. Pictures not downloaded require internet.'], [/^Habilitado para (.+)$/i, 'Enabled for $1'], [/^Guía de Mi Mundo TEA · (.+)\. Disponible sin internet\.$/i, 'Mi Mundo TEA guide · $1. Available offline.'], [/^MI MUNDO · (.+)$/i, 'MY WORLD · $1'], [/^MiMundo TEA (.+) · Apoyo a la comunicación y autonomía; no es una herramienta diagnóstica ni reemplaza acompañamiento profesional\.$/i, 'MiMundo TEA $1 · Supports communication and independence; not a diagnostic tool or a substitute for professional support.'], [/^(\d+) (?:voces locales en español disponibles\. Escucha una muestra antes de guardar\.)$/i, '$1 local Spanish voices available. Listen to a sample before saving.']];
        for (const [rx, repl] of patterns) {
            if (rx.test(t)) {
                result = t.replace(rx, repl);
                break;
            }
        }
    }
    if (result === undefined) {
        const sentences = t.match(/[^.!?]+[.!?]+|[^.!?]+$/g);
        if (sentences && sentences.length > 1) {
            const vals = sentences.map(x => r30Text(x.trim()));
            if (vals.some((v, i) => v !== sentences[i].trim()))
                result = vals.join(' ');
        }
    }
    return result === undefined ? value : value.replace(t, result);
}
// R31 offline built-in speech for prepared Windows and Web packages.
const R31_INDEX = { "en": { "hug": "628fecb264d2e97260acac7da9be7651.wav", "overwhelmed": "8a175349bfeda3ebf22b222cc6553dfb.wav", "grandma": "ba8d3e6a2d8b5ed67ba21927de648785.wav", "grandpa": "1eb4d6a000efefe9aadbb4910424c708.wav", "goodbye": "82e35a63ceba37e9646434c5dd412ea5.wav", "water": "0f4168490e38b8447e11ba4bd656aa11.wav", "joy": "b113405b6f9114b2abac7676f6868df3.wav", "something bothers me": "e3b476a0d443625266c284b2538bd01c.wav", "something worries me": "7ccbe215b96b603c8c771cc2e2a77e26.wav", "friend": "cde48537ca2c28084ff560826d0e6388.wav", "friends": "2e4b9cc2428beb7bff6a56c14d7304e4.wav", "learn": "6a8da52e920664ef15b3c36c0edb24e2.wav", "create and choose profiles, adjust accessibility, personalize pictures, routines and stories, and view usage records. you can also authorize a professional with a separate pin. choose a help topic for instructions": "983e7794723b3d7064072669a797ecf6.wav", "personalize the communicator, routines, stories and settings of the authorized profile. view and export usage records. parents or caregivers manage permissions, profiles and backups. choose a topic for instructions": "3e74ee5b4d63bbf8761a011249a4a324.wav", "rice": "209f76418ece7c936b65ff4777a578d8.wav", "scared": "67f711e800796d61251f3532c3a1d341.wav", "headphones": "86d6e84ef9a21b74c964a209d4ee7ace.wav", "car": "2b2961a431b23c9007efe270c1d7eb79.wav", "help": "106a5842fc5fce6f663176285ed1516d.wav", "blue": "16477688c0e00699c6cfa4497a3612d7.wav", "take a bath": "1f9db9199b32bcecf4f88c8e196e8280.wav", "bathroom": "3486577cd905f87072a2d812114b5c5c.wav", "good": "770e607624d689265ca6c44884d0807d.wav", "bus": "04e027e4990a203f4899f7e87c2d5ff6.wav", "find car": "edb4af39a3c61de1352df120b3903d35.wav", "find car. tap a picture": "d2c0dac0962375ac014948feb1149c87.wav", "find home": "d4a251de64825400f10d146e4be3a641.wav", "find home. tap a picture": "327780b1c5744104319abc5f078b31df.wav", "find cat": "621fe43ff91ed3341ded567b8161c821.wav", "find cat. tap a picture": "eefa63526b727d520cce04be82e73f2d.wav", "find apple": "810697c597b4d4cf96917f27d1ff4f13.wav", "find apple. tap a picture": "81180625fe9b19ff84c9aa0daf1e8dcf.wav", "find ball": "735d616abee9694977ab853c99f43bda.wav", "find ball. tap a picture": "45e1de03282c35338af21dc58dd159f1.wav", "find dog": "dcec207a98fa4eb022c05d49f0b3e479.wav", "find dog. tap a picture": "b657a12735306a9bdceb7d9f5ba6f93c.wav", "find fish": "8e47f6625eecc23940e9a8c26d215f1e.wav", "find fish. tap a picture": "cfb133abc6f6f977931300edf3cd691f.wav", "find banana": "78dbc639f9698d862633f6458623d8fc.wav", "find banana. tap a picture": "a1ae391c708a0314362991540e3a76e5.wav", "find sun": "fdce940a963a108295f28f89bb3834a3.wav", "find sun. tap a picture": "9ce51b8eea7fa5c06761c32046156984.wav", "find tree": "0e40efefab2fd87ffc55010fd9711007.wav", "find tree. tap a picture": "c24dffe8a1405e666a53ee18c17e84eb.wav", "head": "9f2e6d33a3717ee826353a404ba4618d.wav", "calm": "2b4b2eadf7b2aece598d2f2ad4637361.wav", "heat": "5a2a0ed9aa3ab7d82b53e8209b13bf59.wav", "walk": "7a6c4fac6c5cd7209ee2eecd9d6ad367.wav", "tired": "c405760daf9bc32b76f4a57e9c823c39.wav", "tiredness": "8b2bdeeb3bcc92fa0371527c959edff7.wav", "home": "4ea140588150773ce3aace786aeef7f4.wav", "fourteen": "fef8f41cdcd2038663b027a0cfbe252d.wav", "health center": "59550dd6c6ce7012cc4a305cbadff374.wav", "toothbrush": "8d8d7dbe6559acfc6bb4c0e3dcb953af.wav", "zero": "f9194e73f9e9459e3450ea10a179cdf7.wav", "one hundred": "a86a6a017586300cf9c2bc4fdd5719fa.wav", "five": "222b0bd51fcef7e65c2e62db2ed65457.wav", "fifty": "f8d807ee15e983f8d185132ffb0e55d3.wav", "fifty-five": "25102b4dfe05dd1147d2a880397381c5.wav", "fifty-four": "7da3c4346e002f6e4d91f2c172a7327b.wav", "fifty-two": "7236b63e2db57bdacf5811cfcdae1dc3.wav", "fifty-nine": "69193cd7186a2a5007618d70c3955bb7.wav", "fifty-eight": "dcf2928126cc81654419f5630bff5533.wav", "fifty-six": "ee41e5464eec8ff24d9a82a5689815df.wav", "fifty-seven": "d376c3658fc44e8f979b58c72900a52d.wav", "fifty-three": "6382cd3f5ae1290b15d80770521a4b54.wav", "fifty-one": "76bcec87152dfcadf1cc15c359ccb272.wav", "school": "d64debd942d7dc26a851231583b1721f.wav", "food": "c1f026582fe6e8cb620d0c85a72fe421.wav", "company": "f168ccdd91548c5a8c871bd4b9b757c5.wav", "confused": "f1937e8bf25a4b8c9e6aa45da3a80b92.wav", "confusion": "32c870923fced53850ca46019948ffac.wav", "build": "44575cf5b28512d75644bf54a517dcef.wav", "tell": "879915cfdc2cb4852ed05241911d8de5.wav", "when you finish, tap i'm done": "2b36417420dfa5b5c6bc8a48a91eca7f.wav", "forty": "9cee2304bd633d42c35db17c1427a273.wav", "forty-five": "ce8cdef089ac0a9fae647a44ba8290c8.wav", "forty-four": "9a56bd594d932dd5158d0a2e9f1472f6.wav", "forty-two": "5cc47001f7c1334db3c568ddbb1c8ee5.wav", "forty-nine": "0f09c0097e477bcbcb551eb3c8964ec3.wav", "forty-eight": "2b8de4d500ddf4efa6aede01cc89479f.wav", "forty-six": "17b42cc951ba20e8758efe6a97b12417.wav", "forty-seven": "11d5b531ae2c26851935572e3713ae3c.wav", "forty-three": "fbcb14038f6be3f66ff6e6604d1f9c99.wav", "forty-one": "074ec9ddfe4408e61a4101f7f27bfaff.wav", "four": "04efaf080f5a3e74e1c29d1ca6a48569.wav", "count the apples. choose a number": "8644a1d00ebd1b8cab246805ca2f021c.wav", "story": "c478361e6869af25970682a2c53967ad.wav", "caregiver": "32857aa2e65d7a406aeb3c7fe3829d61.wav", "which is car": "2e1d69647e79f965c8925211b6b94ca2.wav", "which is home": "82f34d3c0fac6d35313721383ec0ca79.wav", "which is cat": "7d95158ee440c3bd62f195f2fb7dac33.wav", "which is apple": "12ba0c90315ca816b72f6c9e11e1fc30.wav", "which is ball": "0f07eedd89394245b30aa913c5e35e86.wav", "which is dog": "1be8d71b4750591de7753c3a1215c7d4.wav", "which is fish": "6908ddc3cdd385aeb853a02d42a71aa3.wav", "which is banana": "01f93bc17467317e66214715f87dc075.wav", "which is sun": "b6979b2f1e78012219c17c35131f8be4.wav", "which is tree": "725721696b81b63690df2f5f27bdde74.wav", "when": "15eaa75240aed625be3e142205df3adb.wav", "when will it be": "9f88f52cd623f41848d5eb1f40f71a22.wav", "how many apples are there": "ebb954bee6e9a14c9197565c6dec73a0.wav", "blue circle": "7de1d19ed90a3ea4ea89dbd0150a3bc8.wav", "green circle": "6de97b7a6b568be7d27304d622651540.wav", "eat breakfast": "9f90695031eb6faf2b501d30b2a210d1.wav", "rest": "2e09d5210db8417757b0f875c276d0cb.wav", "break": "14ebe56a5008e7c251101e9e1fdbe281.wav", "then we can go home": "297974baa081775f5db9dfd5d5bac622.wav", "draw": "50f7becde477bb509c7704de62c34924.wav", "nineteen": "cde4e100efd26f5b02fb484e30db9277.wav", "eighteen": "34357b18abddea1874221b1f062f80fe.wav", "seventeen": "2c5abdef2a0eacb49f5115991a9331e8.wav", "sixteen": "f2ce341fdaa67727bbdc88e3f7f19dc5.wav", "teeth": "c9349dabb6a092747a12efa704308b39.wav", "ten": "e4432baa90819aaef51d2a7f8e148bf7.wav", "twelve": "d1a749ad879b6c07e1f356b260ba81f9.wav", "pain": "5c78c8e7160e76ba9b6c41f74247bb7b.wav", "sleep": "0afa5bb5d5f1787945e555e91474675b.wav", "two": "3fc4ccfe745870e2c0d99f71f30ff065.wav", "shower": "528159b45697166be9a6bc3cf325f423.wav", "where": "b48111c10c65fc119368edafb19f9745.wav", "where is it": "cee257fd7d7339d56a957733813d0248.wav", "choose": "725fed9d1ae909982052ec4fe91a5a14.wav", "choose a story": "bef7a4709de87c37b4372657d7429178.wav", "choose the theme, text and picture sizes, speech speed and pitch. reduce animations and enable speech on picture taps. press save preferences and try the voice sample": "d2b308b79d2fd138e50c99a283e5266d.wav", "choose what you want to do": "5b131709e7950b2c5cb0f8c32f08b0c1.wav", "choose an activity or tap and listen": "7ad6f84cbcb229646a414dbf569f802e.wav", "choose an activity. match pictures and words, count objects or complete patterns. there is no timer or punishment. try again, listen to numbers and letters or go back whenever you want": "db8d62ae6a9b43ea6b40758214fa99a9.wav", "choose a story to learn what may happen in a situation. look at the pictures, press listen to hear the scene and next to continue. you can go back or take a break": "b0dccab610347d2da40c25b508dd0080.wav", "how do you feel today? tap a picture that matches how you feel. it's okay if you don't know. you can ask for quiet, help, company or a break. all emotions are valid": "9422416a22d5a84948a86d797f312c63.wav", "choose a routine. look at the pictures and read or listen to each step. press the speaker to hear it. mark each step when you finish. go at your own pace or ask for help": "032f13d320a6d8ac1df8d4a11c0a41f7.wav", "choose a routine. let's go at your pace": "a5256c396dba4c45361742b2079c6b29.wav", "in professional access, choose the profile to share on this device. create a professional pin different from yours, confirm it and save. revoke access whenever you want": "c8bbee31593474e934f02d47ac18d220.wav", "in profiles on this device, choose the active profile. press new to create another or rename to change its name. delete removes that profile's data, so make a backup first": "0b871ce6241295e6e94b8d48b07a717e.wav", "illness": "6f4f1b1c9d25ee4a551eb95752207421.wav", "rinse": "7d535f27315c57ec3942c1af6056addc.wav", "angry": "0a96f1960786d85f9e1270916fbb2922.wav", "anger": "d4cc56aa47e0b5c789d492c0b1363ec4.wav", "excitement": "80f5846485aa518c92418bc7b0f2afe8.wav", "listen to me": "ccf2de04bfee865b2a79bb714f06e6b1.wav", "that": "8e7fc0236af43df9340685fc16f1efe3.wav", "space": "3f49dbbfe051cb20cc038923424fedf8.wav", "wait": "716ecabb45ac6a88a049398fde2d3d52.wav", "this is a place to take a break. choose how long to rest or start a gentle breathing guide. you don't have to do it if you don't want to. stop the guide whenever you want and change the colors": "b03f04a8c2dec18250849a4332afd1b7.wav", "i'm here if you need help": "4b99d93dd43d197c3ffeae6a1aed76cc.wav", "i'm doing an activity": "7edc64abb008e89f0db4191de1830afc.wav", "i'm very happy about this": "c0042465cc3db4c8606bcc3fac2fa0e0.wav", "star": "525eca1d5089dbdcbb6700d910c5e0bc.wav", "happy": "489f719cadf919094ddb38e7654de153.wav", "noodles": "838f8d9acc45bd36e3213c47c3222e64.wav", "rub my hands": "5ad9d35b76a2942d8c42a95a0e70b579.wav", "fruit": "9209526aaa61b0709dbb838e14686a26.wav", "strawberry": "5e737f891db1175442a39fde73e51d78.wav", "cold": "e272deecde720ffc773d7a6a81adabbc.wav", "cat": "77af778b51abd4a3c51c5ddd97204a9c.wav", "thank you": "844347e54f00c4b97fe4736909730faa.wav", "put my things away": "0e0944d0be41ca103e9c6880f1368a00.wav", "i will do the next activity at my own pace": "1b54168e3366a346b1ac90f47fc0d76e.wav", "see you later": "21d30fe6e987931b350fc2dce734c079.wav", "there are five apples": "fd8a4e0b6ec9531b0a55375d41aea508.wav", "there are four apples": "a70dbb446183ae034f9b3ef59b13a31c.wav", "there are two apples": "0c384d76bfef6620fb02d2ad4a30bc8a.wav", "there are three apples": "ffd81c6689534673e05b21c015d24532.wav", "there is one apple": "81216984d9599e69dabad516072d3daf.wav", "injury": "a945a02a044c3286e670d0ffff0cd9e8.wav", "hello": "2cf24dba5fb0a30e26e83b2ac5b9e29e.wav", "hello! i'm mi mundo tea. i'm here with you. would you like to talk, play or rest? you choose. let's go at your pace": "8471f9f461c60a55e2ae22ece159ec94.wav", "hello! i'm mi mundo tea. i'm here to help. let's go at your pace. you choose": "105d14960032d9910af0b85029d6860c.wav", "hello, i am mi mundo t e a. to communicate, play or see your routines, choose child access. parents and caregivers choose parent access. professionals can enter with their pin if the parent has given permission": "1a20dcbde97fc9185c11341f09de9c2f.wav", "today we will go to an appointment": "d32e52dd7a436f2099bee20e4e844f27.wav", "egg": "34707c3f40dfa20c3902b807b627d420.wav", "go to bed": "108b0bd76496457e4e7793e5a01deace.wav", "go to the bathroom": "72ab8f492515897c4aa29d895d08f6d1.wav", "we will go shopping for some things": "76f10c4d15b02b4d04d6fb321bc5e546.wav", "soap": "736bc2d4e0945110e88f7808a4a4d38d.wav", "play": "aba4cc9b8af82df5d4efaade764d6a77.wav", "juice": "a5ad895656074bb12930374348bf9034.wav", "toy": "0f53133ce57ca8e8937bb4b1c15a33ef.wav", "brush teeth": "f650584c87a08021e205cc5a314ec8ad.wav", "wash hands": "8ba8eaf2e0cc09db504772f2446a5b0f.wav", "brush my teeth": "2c3c1bdb0dc4319126be6c41b2db9313.wav", "milk": "8825e76530f87ff5c737b3254c6936bc.wav", "read": "3316348dbadfb7b11c7c2ea235949419.wav", "get up": "4553dee862f05c9fe2faf567ad7091c2.wav", "we will arrive and may need to wait": "ce61e6fd43f566b61582615b230e4e82.wav", "records show spoken sentences, completed routines and activities over the last seven days. press export csv report to save the records. they are not clinical assessments": "116b92c5d994dcd4441548cbc6ead726.wav", "quiet place": "c63c9f498f72724246722de7606f3d8d.wav", "moon": "9e78b43ea00edcac8299e0cc8df7f6f9.wav", "light": "99a7026172d42714d0293e5598ec1c8e.wav", "not well": "6af9908b20e4200c3dd7d520fe49dc5b.wav", "mom": "bcb9dae6ea88dbf28c262998e6661ec6.wav", "hand": "1b001706a418bdfca35361355c643b79.wav", "hands": "45a229d57d35d935b67ce83a69f03535.wav", "apple": "3a7bd3e2360a3d29eea436fcfb7e44c7.wav", "they will tell me before we change": "e7efd91174c6fad695f5fadc7e8152fc.wav", "it hurts": "db312358292839057b7cd3e39c1ce1cb.wav", "something hurts": "a53c15829002a92012a618f5b6e28283.wav", "my ear hurts": "7ba7bd13dd3e631159506e2615e493fe.wav", "my foot hurts": "97b9daf9ba8300ed0663d14e4fa09a41.wav", "my head hurts": "1f6024282bb8d142cc6e3e10d605cab6.wav", "my tummy hurts": "c340e59d19dbf81a3b4d73b225a8d4b8.wav", "my hand hurts": "77c776a2a3b056ccb085b8206fcb0cc7.wav", "my tooth hurts": "68b33a52327a6cf18e086b276fe307a3.wav", "i like it": "4ba7a4c7b0cf99cbbcbf9dd833ce719f.wav", "i like this": "5cdcfe18e90d80360f8ba9660af8ccdb.wav", "i feel overwhelmed": "6af72405c4c2d4f88b91a3334933d21e.wav", "i feel scared": "ab1f483cfdc39ff44c589343c94b3c86.wav", "i feel good": "64273f2959b109b55a597bab39c635ce.wav", "i feel fine, as usual": "d7911c4695d79c98ae8615e2f26b47d7.wav", "i feel tired": "7ffcb02579db7d8dfc166b1abf111def.wav", "i feel confused": "74f0872e70bf84eb1094bf4262b0b270.wav", "i feel angry": "6602cca070ee0163f88eacd7ae99462c.wav", "i feel happy": "625bb2d36c6c851cb9637e14cf5b8a6d.wav", "i feel i don't know": "eb5079e79bbbab1b7a38647007de3d56.wav", "i feel worried": "61754fc729fd967168324bb382c08596.wav", "i feel calm": "d4f37ec74b7a10cfe8033f44989a9564.wav", "i feel sad": "3ea43b24671be4077b1797327d1012f5.wav", "my object": "17d3eb873fe4b1aac4f9d2505aefbb5b.wav", "my turn": "2dd5f993b9e6383204a72ffb9b9ac233.wav", "fear": "58d54e7c7553ce1fd758e8710a6a249e.wav", "look at this scene. press listen to hear the text if you want. use previous or next to go through the story at your own pace. close the story whenever you want": "7fffa30d68b7034b85477a69cde1310e.wav", "look at this scene. tap listen if you want": "7ea8e9fb5bb7cd2d0335284b8d908417.wav", "look at the pictures from left to right. find the repeating pattern. tap the picture you think comes next. try again or leave the activity": "e33ce5b5eb357a5875ff3a11c8b4412d.wav", "look at the pictures. choose what comes next": "e7d090b51df49d728a13608eb5d1267c.wav", "look at the apples and count them one by one. tap the matching number. you will hear its name. you can try again if you want": "13c9a45e2835989ad5f615e9ca402f36.wav", "look at the steps in this routine. tap the speaker to hear each step. when you finish a step, tap mark done. you can start over if you want. there is no rush": "d3d13e57475faf0bf1e8cc681eb30ac8.wav", "look at or listen to the question. tap the picture that matches the word. you can try another answer. when you're ready, move to the next activity": "4726286c21193d9f81bca0a9cf6d8617.wav", "we will look at the shopping list": "1265eb6b65e2d86964aeb1a9d7c6d7a1.wav", "backpack": "5f00368a6ad231c3c439c4f6bc33c270.wav", "wet my hands": "2b218b75d30d455d4f31a1dc599af68c.wav", "discomfort": "4577e0d592336abb88978517c2d732e1.wav", "more": "187897ce0afcf20b50ba2b37dca84a95.wav", "doctor": "72f4be89d6ebab1496e21e38bcd7c8ca.wav", "music": "80f189984e5ca70287d13342f6daa0db.wav", "i need": "4f315e32ba86536ef18092f1fd6007d9.wav", "i need my caregiver": "b11134c02963295592e74dc90135b7d8.wav", "i need an adult": "1581e3f65d51061d42629bf45f399c1d.wav", "i need overwhelmed": "3036fa29196184c158aa58241e8b68ff.wav", "i need water": "d49dcfe2579e5649ea332d0562f869c5.wav", "i need friend": "cb58801fd79877e0fdf41afa568cf28d.wav", "i need rice": "0ba0cb33cdfb67792d506c2a4cd65c3b.wav", "i need scared": "450066965a69f133a7db4adaa93a263b.wav", "i need headphones": "1dd10ec38f84ec6c523f1318ed1fd772.wav", "i need help": "43a90b978e74d21b263aaeea5a6079f0.wav", "i need help from a health professional": "3319e78884eaa51f44a8808291624756.wav", "i need bathroom": "c83a3e4614a7f61c8a145cb652a0b572.wav", "i need bus": "cf588fba9e3bff4c0e4fdada8654b6cb.wav", "i need walk": "464637c81316ddad744050ca187bc796.wav", "i need tired": "8b9bff430bdda70a116d5bc5aff265dc.wav", "i need home": "293fab3d8a70f29240cfb9d38255faab.wav", "i need health center": "3f3dd6918f966ead2b1db280972374a9.wav", "i need school": "73aa507dd350468e056623bacf8f2f37.wav", "i need confused": "9dae5ceeed67334fa1d66de8396dc30a.wav", "i need build": "4ee86471cb06c0043ce7d23550d4da9a.wav", "i need caregiver": "c9229b2bb92c8b4eb068e048fe20401a.wav", "i need to rest": "3e993852d228f3972b7d0593dcf0f1c2.wav", "i need draw": "c74a1ef92ec0d060dc819afec2497274.wav", "i need sleep": "30a30fe733bcdf619ce18307f1583e71.wav", "i need shower": "a49eabf6003cf48baed8b3ec75f990cb.wav", "i need choose": "6f7dc8a88a9a2248f793ebeaa871bae4.wav", "i need angry": "78a111e12a9a96e33e8f13679d98ae63.wav", "i need listen to me": "0d85ada6f46e8d443e0e5e63d0b3d2e5.wav", "i need that": "c798306962d3ae9c783dad834a70e139.wav", "i need space": "686ccade38358e3af311845d7e131869.wav", "i need wait": "3e2aa222bf11f45d02ec641694d97f80.wav", "i need happy": "aed484c7919641b6167d15ba45cbebc7.wav", "i need noodles": "67738cc76758d992bcec54b84df43908.wav", "i need strawberry": "9cd6ef6ec94c783252fe5fc7021d4036.wav", "i need thank you": "01aeaf9143d341c89c346fdd04321261.wav", "i need to talk to my teacher": "4cac1969367d0f39e0120ea06ee08e9e.wav", "i need hello": "cddd00dcb919925c60ee6a160d45bcb0.wav", "i need egg": "68f74f7c41e288ae7eb74ecedf54a4e9.wav", "i need to use the bathroom": "dab1a0a4671c9921d5195ad1e87fc917.wav", "i need play": "4bf301278ecbea4a07a509567c969afe.wav", "i need juice": "341570f57a944c5fcfecb591643f782f.wav", "i need brush teeth": "819609f8a4ae76c0a195f602446c5c90.wav", "i need wash hands": "0eb1b5591dd82743bc11666c75ffdce6.wav", "i need to wash my hands": "e6f8a71a804f93f4fd5b6ee770ab1ca2.wav", "i need milk": "2439278c0b84cd16cdc95323b0726d5f.wav", "i need read": "a1223990745551c66e62fbf05bdcb17f.wav", "i need mom": "b96c983e13a73e5badac64c1608447fd.wav", "i need apple": "ecca8fab95f204373506ddd467fbea8a.wav", "i need it hurts": "892deb7a3bdb3ca841e58e537c53d0ba.wav", "i need i like it": "d49709f720ecf24470a3b1dfd81f1a30.wav", "i need less light": "99cf67561e409f4f78a1a2bb57df680f.wav", "i need less noise": "6c99e1763659d9d513d9a5ace18d1a4c.wav", "i need my backpack": "8f3565709ddedbc0e7072cfd7fad6e23.wav", "i need my turn": "5ceed5220227507a18bfcbad17c0aa09.wav", "i need more space": "62ab35401181ee7378e687e5b0357196.wav", "i need more time": "d6fca8324e0f26723f8b4ae1d926541f.wav", "i need music": "8b57765731b78ca61bf1556fc5809872.wav", "i need i need an adult": "4efa7e1b640ad5c5a370d46ff1dd8b27.wav", "i need no": "ab7da14888e04ee9d68ca60532cf815f.wav", "i need i don't understand": "331e05e995852ec73571fef9988d9ca9.wav", "i need i don't like it": "5489c4d3bc8ff2b5bdb1f22d326f6015.wav", "i need i don't want": "7c2a8b78923c82b285b9024b4e620de7.wav", "i need i don't know": "b50c17ccc2dd3858f856e32b52f908c4.wav", "i need again": "a37d406a36ca6bd3b0240a0cdcb8fc8c.wav", "i need bread": "2f74250ef9c760c3adaa9f2c1f3b92d5.wav", "i need dad": "7af8689603e8e5a7672233d7e75dac38.wav", "i need stop": "57c8cb440602514d27117b82229105ca.wav", "i need park": "6345f5bcf1b5b5dec33699b5d01b754e.wav", "i need ball": "3e2dc6de4a6e01781613e31f1d78d1bc.wav", "i need banana": "e003d4c7e4bd03bd6e944c2d9fddebeb.wav", "i need chicken": "14988419fb4a6b026cf6480bfb024b74.wav", "i need worried": "1c2147fb753168506b5ef20094ac9911.wav", "i need pack backpack": "a9b289159574c828a718dede0a05c7d9.wav", "i need teacher": "f3efc0ad3ef571a88761da4c7845950d.wav", "i need professional": "948d6def3fd20a77078bf1561e8f48b7.wav", "i need want": "84e738acc54e943249e3f5daa87528c4.wav", "i need puzzle": "fb8d760f556d21b1d77f681ca992c223.wav", "i need quiet": "13904014585972245810432fb73786d0.wav", "i need soup": "1b1075ed75ef6cf167b7eaf1156e5046.wav", "i need yes": "7a5ce587c9709e56083e9771df9421f1.wav", "i need i'm hot": "ba360f2b6230f04e0d3e825d8676b80e.wav", "i need i'm cold": "dbfda216c5fd15a5499392de64b583f1.wav", "i need i'm hungry": "6005e8ee02bf1b9a69bbda351b3c101a.wav", "i need store": "302b2551eb644897299dd6ca64297027.wav", "i need calm": "f30cfd15d6134c1b9f16c6aaf4985107.wav", "i need sad": "8f076b7e63b12f2373f93a8c24bcc3e6.wav", "i need a hug": "1e1a54f9861372c99a22df03178bc6d7.wav", "i need a break": "d30c6a1dd6ab1014ea7bcc104cce97e8.wav", "i need watch a video": "cf85ee547b3cc121cf28b097b1530d67.wav", "i need i": "84e29557e3ad36e7189efda2eded9bca.wav", "i need carrot": "f50b6a7630f3b9cbb9d4fdf25529755b.wav", "no": "9390298f3fb0c5b160498935d79cb139.wav", "i don't understand": "663fd7336f9e84982b483b5d65b1f73d.wav", "i don't like it": "3025092de6ae64d9f622551a38e2acd0.wav", "i don't like this": "8a1b7ac4adb6fa89a7001a81dcac652c.wav", "i don't feel well": "03130196ae620ccc4c7500258bab42aa.wav", "i don't want": "7e3f668bb286d71fbb46e42ffe187b1f.wav", "i don't want to do this": "a10a4295f8a185089dbecbfe52d28487.wav", "i don't want to be touched": "ca11f0d853f81f36ebe1e89a54d09c58.wav", "i don't know": "8c3741770509aec656040d3b1ab46874.wav", "i don't know how i feel": "bc909ff8207a558a089c78cea41b2704.wav", "don't touch": "e009a5cea51739900b71d9a8dc1a0f2a.wav", "normal": "317b32c143692b9939c197f6a5df54f9.wav", "ninety": "521c74a4d5824aba60ce4abaf48f951b.wav", "ninety-five": "8562e935d3b8eada5f154391a5961f73.wav", "ninety-four": "17901bab2d97cd9441f0117bb1a1e6eb.wav", "ninety-two": "1a79274e8f293b9f4ca8df63ee61082a.wav", "ninety-nine": "1a2516bbaf9cadd817767941b6052529.wav", "ninety-eight": "60e6dda7a5e4d3feb6fd44b718aa7ca6.wav", "ninety-six": "1ceeaf17724b226cb92a064c8a383748.wav", "ninety-seven": "0bdb23f9e3ec9716585dc29659fdea34.wav", "ninety-three": "2acfc7ff419567ca7f7ca875695e7694.wav", "ninety-one": "009a3a2549a055d82ea0759766662a2b.wav", "nine": "edcd8e701a2df0cd66a39bae6aa156cf.wav", "nausea": "e31040de4051bb5c21170eea8d3690ac.wav", "eighty": "0dbc3407a7080e3d39871b66208636c0.wav", "eighty-five": "d4e7456af46346bfef67db6df21b7cdf.wav", "eighty-four": "c3dc190dd3a7a2dcc680c6141df1a3ae.wav", "eighty-two": "e80f294b0b49da7c5fbabd551c1ba7e4.wav", "eighty-nine": "5c64a2202314baab1f45d92ae53f1ddf.wav", "eighty-eight": "1bbfc0a4505334f42d6fd6c9b6bd214e.wav", "eighty-six": "964899f3dfc0b81ac24ad23b1b7e6911.wav", "eighty-seven": "16898b9b85031d781f89411a8f74b1bb.wav", "eighty-three": "dbcb538af2923c58c9564c9606671147.wav", "eighty-one": "ad5070bcac4c45755b7f9af141de7770.wav", "eight": "c195d2d8756234367242ba7616c5c603.wav", "eleven": "e979074ebd5633a7263aa48c4b7dea05.wav", "other food": "0e8c67243988707eeb5b9f75f6a7fb48.wav", "again": "b4c9e14061c2fd453b36700e3b0da008.wav", "ear": "3c6a36b640fceaa873f040d65c13e1a8.wav", "bread": "985604c2b60243122c24d4e18363e643.wav", "tummy": "5b2a737d0d8813452b79e35ea71186a4.wav", "dad": "6fe8ecbc1deafa51c2ecf088cf364eba.wav", "stop": "6c45cb72a36e63d522aa54ed8adbd7a2.wav", "park": "4d3971de62245c94cd3dd8d4d3a72b8f.wav", "go for a walk": "813c81b081d1d3e026198c79c69f72c5.wav", "ball": "e9de08263f4ad49131d3dd1dc28694d2.wav", "dog": "cd6357efdd966de8c0cb2f876cc89ec7.wav", "fish": "b474a99a2705e23cf905a484ec6d14ef.wav", "foot": "22e4f6912a6980d6fd59e0c540924740.wav", "banana": "b493d48364afe44d11c0165cf470a416.wav", "chicken": "811eb81b9d11d65a36c53c3ebdb738ee.wav", "put on pajamas": "c647a342d6b3f78648925872ab08cec3.wav", "worry": "6de2f53e03e93dffb34ac0c77302d661.wav", "worried": "13d9ead0ef6e1b24eacabb65db1c00f4.wav", "pack my backpack": "6670212dd58c90ae2b02dc230114b9c8.wav", "pack backpack": "72cdb4cf2c04eda2876afe0006e4cb18.wav", "teacher": "1057a9604e04b274da5a4de0c8f4b486.wav", "professional": "cd340d1a5c4151dea2fb7e52ab3f27ae.wav", "you can rest. you choose": "81db7a6212b5effbc66b5cb302cb5a36.wav", "i can bring my headphones if i want": "70ff7dc3d2547438f0e3be6e6f7e6abf.wav", "i can see what comes next": "a8905bf0bab63d71230e74d86233a535.wav", "i can ask for help or more time": "4e6324513a37562e08676c94f58a1a4d.wav", "i can ask for a break or say if something bothers me": "543349c2d3c617ce0aece21fd9d24aa8.wav", "press add picture. enter a word or sentence, choose a symbol or add your own photo, and save. you can edit or delete pictures and select visible vocabulary": "004abc5b9d7d7a44f343a86bb200725a.wav", "press create in routines or visual stories. enter a name and add steps, one per line, with a symbol, a vertical bar and its text. save. you can edit existing materials": "1ed3d0b82015a61ea2d115da441b874b.wav", "press export json backup to save profiles and materials locally. restore it from the same panel. store the file securely because it is not encrypted and may contain personal information": "f771a96ee27ae7da3f92bcd541fbb110.wav", "want": "8656aa55d393b032b7f05fd40daac127.wav", "i want to learn": "c9c4e55524b2e21f9cf99b17f756b82a.wav", "i want to take a bath": "b6173e5e6a74dd5933042462dfba610d.wav", "i want to change my clothes": "7c36dfe5caf78ebd316699ba61f0c2c1.wav", "i want to eat fruit": "4497906533f0d06136dceb77b4ed30df.wav", "i want to eat bread": "0d9cd846a1b893e39045f74c6e89a925.wav", "i want to tell you something": "9f9495d8c46d0285e8562181f7043b33.wav", "i want to draw": "075a334692d4747e787340a1fdca5ca4.wav", "i want to listen to music": "b92197bb25f404eb1b140287b202d89b.wav", "i want to be with mom": "c6c33eb34fa6568f0663a4946adced97.wav", "i want to be with grandma": "93fa5fa3f4ee4dd0b87176362c5c51f6.wav", "i want to be with grandpa": "b3251508c07272b78be411ad282a11cf.wav", "i want to be with my friends": "9164f8173a278946527066c1cfc1327f.wav", "i want to be with dad": "ae9b53d9d2e0e76a25cb9c8469a9009e.wav", "i want to talk to my professional": "fb0fe2102c0362346ac7643cafa8c016.wav", "i want to go home": "692d928f02bb86747d64c7ee006c1e16.wav", "i want to go to sleep": "6d29c7580dafe128fec1a228238818bd.wav", "i want to go somewhere quiet": "3277096b2a4960a7328add2c75703c35.wav", "i want to go to school": "92eeb9d24f98ba6c581c565f1295e03f.wav", "i want to go to the park": "2132965b58c407266bfaf03c4cc9c10e.wav", "i want to go by car": "cef6f73625b1ff876e98d24f3c150926.wav", "i want to play": "a421af166984d8cc68e3827244223c0d.wav", "i want to play with the ball": "0f518d70d1ef146bdf61e1ac7f70b13b.wav", "i want to brush my teeth": "46add852c9e05672042acd1c57b65385.wav", "i want to read a story": "016a62d77355dc1b4c914b0f8863cb6a.wav", "i want my toy": "1b21f2b1b81bb0887322c070291fbd71.wav", "i want my favorite object": "af57d6144b271de8a44acfc16d97d193.wav", "i want my turn": "145d6aa122c18fe056f5465946d04077.wav", "i want my headphones": "8451ac381682853f86a216ad9429d7b4.wav", "i want more": "9530ee74efcd12e57c8aa3f7e799e580.wav", "i want different food": "1574e89670b0bbe198f7645adf7f9202.wav", "i want to stop": "f66c22d7f18464f67309c11f1e7ed392.wav", "i want someone to stay with me": "a99ebd658fdb625930978f80ac6bd81c.wav", "i want you to repeat it": "2b94bfc744ad38e4d4c6a4bc7bae0468.wav", "i want to go for a walk": "f7cf4a62a6c47d1a8f14e8bd3cc8b378.wav", "i want to leave here": "03d318c92cbdad5a2f87fb9d7f776485.wav", "i want to drink water": "b59a7da83ede38925a3037398d82c64e.wav", "i want to drink milk": "b028c7b71c443a12292efa4b8c4dfc1a.wav", "i want a hug": "89f8981d0ba94982995694843bfd21c0.wav", "i want to use my tablet": "c9e489618150250d63d1d3c9d2e09659.wav", "fifteen": "c463967e5708cab7f980855e14042ddb.wav", "we may have to wait": "83cb088791516aea8a571a474df465e9.wav", "what": "749ab2c0d06c42ae3b841b79e79875f0.wav", "what is that": "f361e382ea9c24043ff5b2d898e54673.wav", "which picture comes next": "766721e4fd5da65116a4366e423e6689.wav", "puzzle": "d4fba09b856cc0aa0f2b643f7d9ca20d.wav", "clothes": "5c5f9b87778cfb103aa03ec2585398e9.wav", "leave": "af193190b8d3cd14103e20e900378a2b.wav", "dry my hands": "b8d92495455cbb77f11a75569362f40e.wav", "six": "44778d82365e4af681c40d5f0eef5cf6.wav", "sixty": "df41164e151227b31ca29bb188c93692.wav", "sixty-five": "4a8692d5b7e3e44b72ebc426057195ad.wav", "sixty-four": "bf9d197ad7d4b10e1255c39ad28f2de4.wav", "sixty-two": "e904d40a691e0c6933c64be1495f958b.wav", "sixty-nine": "db3a6068f1db764890c4ffd1bfd269ec.wav", "sixty-eight": "783524f5ac6e509bab2085ef2edeccd7.wav", "sixty-six": "f63dbf1efd6c5528a7f6cc52a946866c.wav", "sixty-seven": "07943fed3e1566002674d1ad7ca0f98c.wav", "sixty-three": "e2a062cc5c47b49e0f5f6dd04487f206.wav", "sixty-one": "ccfe4766f5350c509044b9490631cafe.wav", "seventy": "ab0e4b1a7839571e0278fdb4c49d6ea6.wav", "seventy-five": "4dc2e8075c6ca129d6ef765adf85c2b1.wav", "seventy-four": "392e02f565ae68d1e61dd2f7b5badb1c.wav", "seventy-two": "84c4b20b93e46de6286cb00de7718e6b.wav", "seventy-nine": "14493e55e60afebb38dc14eeedf008ed.wav", "seventy-eight": "1377c1880450ce752900c1b3d96816c7.wav", "seventy-six": "3ba5ea68a8ebcb016994436e016a4096.wav", "seventy-seven": "cffdc28faeaacdb62054169af76cb5cf.wav", "seventy-three": "9b9c69560bb2afcd428daa92029892e4.wav", "seventy-one": "f02086f9f5f571c6612b59cf6f0b13c5.wav", "i feel like throwing up": "4797314e2c11ed1418b4012f39397934.wav", "seven": "3ba8d02b16fd2a01c1a8ba1a1f036d7c.wav", "next is toothbrush": "f353b232592c6787d0d97acd23abd671.wav", "next is blue circle": "894081fabf0745b5a07e2bb160a95d1c.wav", "next is green circle": "81d5600ad65fb6873137a9b2cde22d73.wav", "next is star": "6a9f862620f73a2002047a9d1b15acb2.wav", "next is soap": "debbcba83d37ba22991fbf5a41b3d2e0.wav", "next is moon": "a21ad5060b2ada92fff9996d7960b11d.wav", "next is apple": "3c41af91441d35dfc16a5c5e9bf1c1f3.wav", "next is banana": "5b191121d7afea3455a4f8b884a9a24b.wav", "next is sun": "0afef10c55a350d5b80e715bb59f8ea9.wav", "quiet": "008f0747f4e27c8462baa991a538025b.wav", "sun": "27756f050e14a1cb1c1ee867f0eace9e.wav", "soup": "9014fac8184d7ba9e1dcd80b8c1e1aa2.wav", "yes": "8a798890fe93817163b10b5f7bd2ca4d.wav", "tablet": "5bed85bd69a5502a8f645a58a05e979f.wav", "i'm hot": "b82b98f452f362f7fb3ab87aff464136.wav", "i'm cold": "2c39dfd5b730b20088115cf5319609c2.wav", "i'm hungry": "23086e6a088974d42d0195bbf89d9669.wav", "i'm hungry. i want to eat": "04d821c47d19412555bcb69cb225d55a.wav", "i'm scared": "9322e815ac998804d781924ef3c70230.wav", "i'm sleepy": "7f85ce5719f048435609426f57057e53.wav", "i have an injury": "1dd166f8e1adcb2be310a56b1ef4e4ef.wav", "we will finish and go home": "9ccee1d1b9bf6bfbd55098af1e622eb5.wav", "you're done. you can rest": "f346b1e722767282a1175acd16aabbcf.wav", "time": "336074805fc853987abe6f7fe3ad97a6.wav", "store": "824d80d71985f082a26997a8db88b5d1.wav", "tap any picture to hear its name. repeat as often as you want. there are no questions or wrong answers": "358a2b57c2e280bcc0845f1d16155e12.wav", "how do you feel today? tap a picture": "6265bdfcc86883d659eea259d929f354.wav", "tap a number to hear it": "be5ecc1e0d391758578750279c7c7380.wav", "tap a number to hear its name. change the number group to see zero through one hundred. use previous or next to move between groups. you can practice counting apples if you want": "1aa025a37b69030e4cc0fcdbcb7ec6b1.wav", "tap a picture to add a word to your sentence. with automatic speech on, you hear each word as you tap. press speak to hear the whole sentence. delete last removes the last word and clear removes all words. numbers lets you choose numbers from zero to one hundred. you can say no, ask for help or take a break": "3b990a7ae322258855dc00cebb4159f3.wav", "tap a picture to say what you need": "627fa6e3d19e0a243b6e5eff2e2062db.wav", "tap a picture to hear its name": "177b2983fecf7a973aafce384d30ba17.wav", "tap a picture. you can say what you want": "61deb3e915d20bc756ad2bd846fc07a3.wav", "tap a letter to hear its name. each card shows the uppercase and lowercase letter. you can choose letter size and stop the voice whenever you want": "58c1dbfffbd83d7d08d7b4faa70d283b.wav", "tap a letter to hear it": "320a3c854351be564edf304aff9959e3.wav", "tap one picture to hear a complete sentence. you can ask for water, say how you feel, show where it hurts, ask for a break or say no. choose a topic for more pictures. repeat says the last message again and stop stops the voice. you decide what to communicate": "5988c4bc78d7a8b858c5e3c6be163956.wav", "thirteen": "9ecc81f0a4b6dfb0c30e78370c42a1e0.wav", "thirty": "aca5fb59db69e5dffeda36ff0bd65205.wav", "thirty-five": "49fa6fb4bad941129d1d8e6295f5b445.wav", "thirty-four": "ee9764b6b1336f7b046f7c31532959f2.wav", "thirty-two": "7a78c7548928535f30e6d416cf6f76f1.wav", "thirty-nine": "c19e6b18f754bbe86e4d71c1302e3c1e.wav", "thirty-eight": "518ce854e4d7f5ddf3284b51d87275df.wav", "thirty-six": "56d89c668162fb9522a72b4c663623b4.wav", "thirty-seven": "ee0d8e38580a98fe0a5a1dc778d661ac.wav", "thirty-three": "3c218b98f1bf8af2c73c5da1000a371b.wav", "thirty-one": "dfa5c4c47fb2f357b611055d92c7d8d4.wav", "three": "8b5b9db0c13db24256c829aa364aa90c.wav", "sad": "45c9a6614fccd4f9592d8283a4f25bff.wav", "sadness": "614bb7aa0bf33fa1e4e22c4e74106b6c.wav", "a hug": "3d8cb051f8409c523a3cd0b0a8345567.wav", "a professional will explain what they will do": "7a80e246d1cf05466780986358abae2a.wav", "one": "7692c3ad3540bb803c020b3aee66cd88.wav", "use soap": "6873ace346910fe22e852c0f3510ce3d.wav", "twenty": "7c2c4df740f720b0c861920dc27692c4.wav", "twenty-five": "ac3164d59c69763998f2025f92e779bc.wav", "twenty-four": "1bcbce780ddd2273f8122a21985ce6e2.wav", "twenty-two": "2a8daa7aac7ad553161dbdf7a7d45335.wav", "twenty-nine": "a0d9676cc598d86ed76923c12a0cbcc1.wav", "twenty-eight": "96c2a834618977416df81a5244aa0499.wav", "twenty-seven": "412866d80035f66f36c8f5d448949679.wav", "twenty-six": "60b7d1f7ad4248fb74006f50c1149c99.wav", "twenty-three": "328e51fcaeaf1d92364b43c3da86914b.wav", "twenty-one": "a69edb489f4eb7f23d85766e3f60af83.wav", "watch a video": "ae21bba4ab72b0872c7ce096e293073c.wav", "green": "ba4788b226aa8dc2e6dc74248bb9f618.wav", "get dressed": "1d8dc9c2e4fefd76e97f1893a76b01f8.wav", "i": "de7d1b721a1e0632b7cf04edf5032c8e.wav", "carrot": "b96482290a873ee9875236c0b4455988.wav", "tree": "dc9c5edb8b2d479e697b4b0b8ab874f3.wav", "water. the water is inside the glass. you can drink when you are thirsty": "d0c250d739d3709cd5a52f8460e3c6e7.wav", "apple. es una fruta. tiene piel, pulpa y un tallo": "5959f206b53a99218f5788b38cf3ba65.wav", "i want an apple": "f16a0ff7fdad38297481a1fe0060c521.wav", "ball. it is round. you can roll it and play with it": "dce1ce7d3d30aaccaa0cf9803ca690a5.wav", "soap. soap and water help clean your hands": "0dd443d0daea22e6f0eeedde1f7a082f.wav", "toothbrush. it has a handle and bristles. it helps clean your teeth": "29d66aa1b70bfffb4ff15518012be2ed.wav", "book": "92719fe0cf8cd51592af31ee8a5736d7.wav", "book. it has pages. you can open it to read or look at pictures": "61b8ac68ff08188a350565a1f019453c.wav", "home. es un lugar donde podemos vivir. tiene techo, puerta y ventanas": "1ba504f1cdc2ffe84000bc81c12f7586.wav", "bed": "c5052532c2206140dfdc3b0d756cce08.wav", "bed. the bed has a mattress and a pillow. it is for resting": "b3c8110c7aae21a02fb3a00c0e24a060.wav", "milk. la leche es una bebida. este es un envase de leche": "a7f0c2b12fca45d73587b64f761490d5.wav", "bread. it is food. you can ask for a piece of bread": "7f440f101214110594763972d015882f.wav", "pencil": "13809668fb436386706f67dcb052ed58.wav", "pencil. it is used for drawing or writing. it has a point": "197d0e55ed3638a9eea2f9f95f935484.wav", "bathroom. this is a toilet. you can ask to use the bathroom": "e7abcf81f26a11cba3ef264d85270202.wav", "headphones. they cover your ears. they can help reduce some sounds": "0ece8f3352c459f938b1779f5487774d.wav", "backpack. it has compartments for carrying things": "9043b4668d9754cd557004021df19c4b.wav", "you can say: i want to drink water. tap or show the water picture. say: i want to drink water. ask an adult for help if you need it": "430ae728ac3e0fe7e0b028aa18c5c35c.wav", "you can say: i'm hungry. show the food picture. say: i'm hungry. choose what you want to eat with your caregiver": "31d45a220e86c66ad9e6b310c43eeab3.wav", "you can say: i need to use the bathroom. show the bathroom picture. say: i need to use the bathroom. ask for help if you need it": "105bcabc1bacbd254076f6d7356eb9d5.wav", "you can ask for a break. say: i need to rest. choose a quiet place with your caregiver. you can come back whenever you want": "43f447ddcf97e0ac979f790c4aca5a7e.wav", "you can ask a trusted adult for help. say: i need help. show where it hurts or what you need. find a trusted adult": "7bd088ef348834ca76bc531a195ac5ee.wav", "you can ask for a place with less stimulation. say: i need a break. if you want, find a quiet place with your caregiver. you can come back when you are ready": "313474e203ff0c758e7046b838968290.wav", "you can show how you feel. all emotions are valid. open my emotions. choose the picture that best matches how you feel. you can share it or keep it to yourself": "8f8aa59bbced8e0f04e07543a037758d.wav", "you can follow an activity step by step. open my routine. choose an activity. move on whenever you want": "0c33d4d7261d8088923b25278c955bb3.wav", "we can explore pictures together. choose a pictogram. listen to its explanation. rotate it to see other sides": "484dfe72e05b270786508b3e3471c1fb.wav", "you can build a sentence with pictures. choose the pictures you want. check your sentence. tap speak to hear it": "23d69f8ca384e6626873cbbabc1eb737.wav", "you can say no. you do not have to accept something you do not want. open i want to say. choose no or i don't want. ask a trusted adult for help if you need it": "6a4360f21295a59aa7428ff140b4398a.wav", "i'm not sure what you need. you can choose a picture or ask a trusted person for help. choose a picture that shows what you need. you can also ask for help": "48dfa034e6808b70ba2540ea19571226.wav", "choose an object. rotate it and listen to its explanation": "835835a307dc728efae4d6dd2c3cdf37.wav", "a": "ca978112ca1bbdcafac231b39a23dc4d.wav", "b": "3e23e8160039594a33894f6564e1b134.wav", "c": "2e7d2c03a9507ae265ecf5b5356885a5.wav", "d": "18ac3e7343f016890c510e93f9352611.wav", "e": "3f79bb7b435b05321651daefd374cdc6.wav", "f": "252f10c83610ebca1a059c0bae8255eb.wav", "g": "cd0aa9856147b6c5b4ff2b7dfee5da20.wav", "h": "aaa9402664f1a41f40ebbc52c9993eb6.wav", "j": "189f40034be7a199f1fa9891668ee3ab.wav", "k": "8254c329a92850f6d539dd376f4816ee.wav", "l": "acac86c0e609ca906f632b0e2dacccb2.wav", "m": "62c66a7a5dd70c3146618063c344e531.wav", "n": "1b16b1df538ba12dc3f97edbb85caa70.wav", "o": "65c74c15a686187bb6bbf9958f494fc6.wav", "p": "148de9c5a7a44d19e56cd9ae1a554bf6.wav", "q": "8e35c2cd3bf6641bdb0e2050b76932cb.wav", "r": "454349e422f05297191ead13e21d3db5.wav", "s": "043a718774c572bd8a25adbeb1bfcd5c.wav", "t": "e3b98a4da31a127d4bde6e43033f66ba.wav", "u": "0bfe935e70c321c7ca3afc75ce0d0ca2.wav", "v": "4c94485e0c21ae6c41ce1dfe7b6bface.wav", "w": "50e721e49c013f00c62cf59f2163542a.wav", "x": "2d711642b726b04401627ca9fbac32f5.wav", "y": "a1fce4363854ff888cff4b8e7875d600.wav", "z": "594e519ae499312b29433b7dd8a97ff0.wav", "spanish letter enye": "091c3d1c1d9fd34b5fe06f3806c05049.wav", "getting started. choose child access to use activities without a pin. parents or caregivers create a 4–8 digit pin on first entry. switch access returns to the start screen. professionals need a separate pin and an authorized profile": "0ccd67634dcecbac42233c64e6351592.wav", "i want to say. tap a picture to speak a complete message. choose a category and page if needed, then repeat or stop. you can say no, ask for help or request a break. there is no requirement to speak or answer correctly": "f7796eb2fc3c75a45bd5aea993b7fed0.wav", "communicate. select pictures to build a sentence. speak reads it aloud, delete last removes the last word and clear empties it. automatic speech reads each word. find words using search, categories or numbers. scroll through the pictures": "82cf0f9a9d703a45dbc546cf383e3884.wav", "learn, numbers and letters. choose matching, exploration, counting or pattern activities. tap and listen to pictures. repeat or skip without punishment. numbers covers 0–100; tap letters to hear their names": "efca96841c81d6b0799eb2e6ff1d925c.wav", "routines and visual stories. choose a routine and listen to or read each step. mark completed steps. stories prepare for situations. use previous, listen and next at your own pace. activities are optional": "13ab5c966c2c3554318abff52d9e9d76.wav", "emotions and quiet space. choose an emotion or need, including i don't know. in calm, choose a break, optional guided breathing or music. press stop to finish. if the child expresses pain or discomfort, consult a caregiver and, as appropriate, a professional": "337f9168299049f97b846a541e54a920.wav", "music and video search. in my quiet space, search for a song or select piano, gentle music, nature or children's songs. press play. the local melody works offline. youtube needs internet and initial adult configuration; it may show ads or recommendations. codes 101 and 150 indicate embedding restrictions: select another version. on windows use iniciar_windows.bat or the compiled app, not the portable html, for youtube": "c4e7fd4e77b9379cf9b72e7faf401840.wav", "virtual assistant and 3d pictograms. tap the avatar for module instructions. the local assistant responds to predefined requests and offers activities. it is not a diagnostic service or unlimited conversational ai. stop silences it; choose still image for less motion. select a 3d object to rotate it and hear its explanation": "208dd48bac05c27447cfeab670488ddf.wav", "profiles and permissions. in parent / caregiver access, create, rename or select a profile. each profile has its own preferences and materials. change pin protects adult access. assign a separate professional pin and profile or revoke access. deleting a profile deletes its local data; back it up first": "814c45cc2f220c1eb931a649c8f13f1c.wav", "accessibility and speech. choose theme, text and picture sizes, cards per page, simple mode, spoken instructions, rate, pitch and volume. reduce animations if needed, then save preferences. choose español or english at the top to change the built-in vocabulary and voice language. the language choice is saved on this device. both languages have built-in male speech clips after compilation. new custom words may require a compatible local male tts voice. listen to the sample first. custom content is not automatically translated": "aa74249bb9e0a8e3837581a293a2246d.wav", "pictogram library and photos. in personalized communicator, add a picture or symbol with its word or sentence. edit, delete or choose visible vocabulary. open the pictogram library, review and accept terms, synchronize and enable all pictograms for the profile. the child finds it in communicate. saved pictures and metadata can be used offline; new images and language metadata require internet. third-party attribution and non-commercial licensing remain in force": "8924188b473e6003b7eaf01141b1dd13.wav", "configure routines and stories. in the adult panel, choose create or edit under routines or visual stories. enter a name and each step or scene on one line with a symbol, a vertical bar and the text. save and check from child access. add photos through the personalized communicator": "0a16a9d061b81d08759c998807ef8ab2.wav", "configure music. in the parent panel, open videos for my quiet space. enable playback for the profile and add a named individual link or save search results. for online search, review and confirm the child-app service configuration. individual approval is not needed for every result. do not publish private credentials": "89b77cf4c60c91862d8b6f8fd9512e04.wav", "records, privacy and backup. the panel counts spoken sentences, completed routines and activities in the last seven days; these are not clinical assessments. export a csv if needed. export a json backup and keep it safe; it contains unencrypted personal information. restoring replaces data after confirmation. profile data stays on the device. do not share sensitive information over whatsapp or email": "8f44d1d67e9c26abefa1bd4047e4995f.wav", "offline use and troubleshooting. local activities, the basic communicator and this guide work offline. video searches and new pictograms need internet. if speech is unavailable, check volume, installed local male voices and preferences. if search fails, check internet and service configuration. resynchronize the catalog from the adult panel if needed. back up before reinstalling. the floating green contact button stays at the lower right. it opens contact information from the initial screen; child access protects external links with the adult pin. contributions are voluntary": "15aba1679b0262fd5322aa863f4777f5.wav", "getting started. register a caregiver or professional account with your email and password. verify your email using the six-digit code. caregivers can open the child space or their panel. switch access signs out. professionals sign in with their own account and accept received invitations": "c53f47099a9845ded606f9e1aebcab59.wav", "profiles and permissions. caregivers create, rename or select local profiles. under professional links, invite a professional using their verified email, choose a profile and a non-sensitive alias. the professional accepts from their own account. you can revoke the link and share non-sensitive materials. photos and full records are not synchronized. back up before deleting a local profile": "fd6fd8b0544d3bf888e783cf385b04c9.wav", "offline use and troubleshooting. sign-in and professional links need internet. after signing in, local activities, the basic communicator and this guide can work offline. videos and new pictures need internet. if speech is unavailable, check volume and preferences. back up before reinstalling. contact from child space requires returning to adult access. contributions are voluntary": "b0a91af96740ea0d85d3b1025a3913d3.wav" }, "es": { "a": "ca978112ca1bbdcafac231b39a23dc4d.mp3", "abrazo": "9920126113f5a3f5ba476a72ea2e84c8.mp3", "abrumado": "8612dc374148431736cd951f929273b4.mp3", "abuela": "58c8652ae5f8325bb5399e5575493369.mp3", "abuelo": "a0e195ed183e85c07549b1bc1071d0b7.mp3", "adiós": "b21b0777c65acdf92b7c279595c43cfe.mp3", "agua": "5f1da0912e1756518e5f198da382dc5b.mp3", "alegría": "115ad0ee397392761cf8cc64e62b9042.mp3", "algo me molesta": "215b37ae4c7c0bd1630fc8f40fb50d26.mp3", "algo me preocupa": "6f859e0faa35aca3a48a33aa7e4fdcbd.mp3", "amigo": "a29bb351ab7025926eb34a77f0485a0f.mp3", "amigos": "e9d40c6f0f6c7eac9b714480e274f053.mp3", "aprender": "bb4eb4cc8136c3c49ceae76858ed805e.mp3", "aquí puedes crear y elegir perfiles, ajustar la accesibilidad, personalizar imágenes, rutinas e historias, y consultar los registros de uso. también puedes autorizar a un profesional con un pin independiente. selecciona un tema de ayuda para conocer los pasos": "c64b9b593ab24df625cd8ec531a54b2c.mp3", "aquí puedes personalizar el comunicador, las rutinas, las historias y las preferencias del perfil autorizado. puedes consultar y exportar registros de uso. los permisos, perfiles y respaldos los administra el padre o cuidador. selecciona un tema para conocer los pasos": "31e838faf408f3cc88ee49eb9e04e6ca.mp3", "arroz": "b4441a9b8bc3f080c6d54df86210ad25.mp3", "asustado": "8891413f50a1a2dea17512b10ab70535.mp3", "audífonos": "f71c458c5f02e83eac38d88f954bf37c.mp3", "auto": "929260ad9b9ea9fe0f3553dd964f4ff3.mp3", "ayuda": "4c733765f4514d54876ef0fa8d4c1430.mp3", "azul": "a4bd1d3a69aa0ea6ffb1298c8c26be4b.mp3", "bañarme": "3d78b585ebe5bf96ca4bfaf5c4b21101.mp3", "baño": "cffd67ea70b28aef89275fc774988d92.mp3", "be": "46599c5bb5c33101f80cea8438e22280.mp3", "bien": "48b3f8392fb766ae5aa762acd11fd9d1.mp3", "bus": "04e027e4990a203f4899f7e87c2d5ff6.mp3", "busca auto": "f505d878dee2383ce2858547dd90d625.mp3", "busca auto. toca una imagen": "8dc48d9978c6ef51fa5be1dcae19fc86.mp3", "busca casa": "37016e1a18632201bf94ba50e41b0bf2.mp3", "busca casa. toca una imagen": "66c350fd32afe4a8d64407533a051aa6.mp3", "busca gato": "44572a51acc075821933a3c4f993e6ee.mp3", "busca gato. toca una imagen": "dc128d161ff6bf1dd80a37402ba33586.mp3", "busca manzana": "fc0e8991eff1955151a8869a413601d9.mp3", "busca manzana. toca una imagen": "e4c8b4e6c5efa0e6bf24d25eb28604b1.mp3", "busca pelota": "595d50420e3c2b250b2374f5da230716.mp3", "busca pelota. toca una imagen": "1cc4118ae079369b3653804fb6c210ec.mp3", "busca perro": "819405bbf29390bdb29486b9ec08db7e.mp3", "busca perro. toca una imagen": "045a060e0ac6839094cd62f905685663.mp3", "busca pez": "460cd38f1e82f12a84c6a3260e1bc8cb.mp3", "busca pez. toca una imagen": "4a28d29dd27a65742b19ee65bd73607c.mp3", "busca plátano": "b4da3ff4e77e6864b377dc9f64ca7c54.mp3", "busca plátano. toca una imagen": "1f5dfdf2b8b86e51a72ac780b463b5c7.mp3", "busca sol": "d1e0b8ba38c1d6d6529a72624e6bdbe6.mp3", "busca sol. toca una imagen": "8e13e7f412cbeb3e68a6f08ce3e4b6b6.mp3", "busca árbol": "9fce1ea3af8a9b751178e561dcb35747.mp3", "busca árbol. toca una imagen": "00598fdc1f4155379baad51da9b6430e.mp3", "cabeza": "f5cbe7d88182a4b8e400f96b06128921.mp3", "calma": "be347369814497891c9076311513cc14.mp3", "calor": "bd1eec4a7ddbfb4986c3357047038d3b.mp3", "caminar": "efb62f29e81e401a96f7228fa28387aa.mp3", "cansado": "2dff4688ecda59713bcaa95620ae1cce.mp3", "cansancio": "ff78be6d7e9c9f264d71698168eb74c9.mp3", "casa": "b3813027ed2150ec3449f0716cf53c5d.mp3", "catorce": "a47e8406c4853ec437bdd2cb6d4c3418.mp3", "ce": "e64c826b6b33f307cecf54ff843c5f97.mp3", "centro de salud": "6308a4e5d6b5fe5acdbe07671b4050ab.mp3", "cepillo de dientes": "75e11bb184b9fb33b0d811d396243a62.mp3", "cero": "976393f9a9d6098bc0381cbadef78ba4.mp3", "cien": "05a3aa49f90d0ff8220eff9fe530a499.mp3", "cinco": "216e1e3f8fed804bf3c16a8f9dac7d25.mp3", "cincuenta": "4a09b38890b1ec2cffd6e1563d9ade9a.mp3", "cincuenta y cinco": "ebde19f5e595d082dd1455f2d13124aa.mp3", "cincuenta y cuatro": "9cf23a201d4f95f3084ab0e62bf48c50.mp3", "cincuenta y dos": "565eed150f371ebbbbdd20c84646cae9.mp3", "cincuenta y nueve": "b324cb01fb6a45609a341ccf4809ce0b.mp3", "cincuenta y ocho": "55059e8b0fae2dd8f71503773cd07919.mp3", "cincuenta y seis": "02877524b3e95fc9eb0647e59bbdded5.mp3", "cincuenta y siete": "ff347640f936cf952f5910c8671b2281.mp3", "cincuenta y tres": "55bb4a7e318dfab1d997c1697132b827.mp3", "cincuenta y uno": "204c99161e69d90b65d8528c912fb255.mp3", "colegio": "36eff028d6e1be2de409b72463fab438.mp3", "comida": "41824414be8e66e4c1774b2819cefa24.mp3", "compañía": "705ac929228b69e92a833d995ee5701e.mp3", "confundido": "53f49647a8b7e71cb32260cdfed1224c.mp3", "confusión": "e08fc93a48b9c51caf016f0e47e316a4.mp3", "construir": "3f1147684ec86e9c690e4c0a1bcfdb79.mp3", "contar": "b47aed6ab5c0a78c2c71afce8f3c4989.mp3", "cu": "e67be79550661604d9b9c646911c80d7.mp3", "cuando termines, toca ya terminé": "8037bd170a7614d156d63a6dd8b51e60.mp3", "cuarenta": "5827ef592b8bbca5da488d95a960f651.mp3", "cuarenta y cinco": "a7cef477f72622a4ecbf57d0a3cbcd97.mp3", "cuarenta y cuatro": "454575537ad9995b0d2a7176d283e2d1.mp3", "cuarenta y dos": "3b8d0a4154b48923515ff9bbe759b475.mp3", "cuarenta y nueve": "cfd358ce31012b4e629d68f33c9a209c.mp3", "cuarenta y ocho": "387c7d52aeff62e21f5430e7b06b302a.mp3", "cuarenta y seis": "8d9073fb7dbda394a6cd95c9315dd5f8.mp3", "cuarenta y siete": "4775a1a1d26629df71a947eebdac1d0d.mp3", "cuarenta y tres": "ac115b0ef4aa4c50fe5d2e114b54522e.mp3", "cuarenta y uno": "50d296827f13785a60c8216a3b7be26e.mp3", "cuatro": "0b701c8a16939e2de83ebd55cb55edda.mp3", "cuenta las manzanas. elige un número": "b4909fb73e93109ce5101349852547e7.mp3", "cuento": "46dfd5f9ec2ff4445da8d60366cf0af7.mp3", "cuidador": "2610b6f43a979ada23ec20b03e2ac501.mp3", "cuál es auto": "3dcac7f91d11d9af54fa53c12fc051e9.mp3", "cuál es casa": "8dbafcc232ab1d1979065715b8accf1a.mp3", "cuál es gato": "9f1a36bbb94a59b03e61734bd9e18a25.mp3", "cuál es manzana": "7518269666b8dec4704b54420ec54c27.mp3", "cuál es pelota": "3b45ab7576f3bf8bd9b88bd34c1acd66.mp3", "cuál es perro": "2bdd2aa0b0b16d73b85a3773d7b9b555.mp3", "cuál es pez": "ba8f07fa1211634ced5ab6043e4f01b9.mp3", "cuál es plátano": "0bbb1c9ff0515ddc4f6ce706b01ecf1c.mp3", "cuál es sol": "f6af7db1c2c46fb58052f6137f2d0ad8.mp3", "cuál es árbol": "c1652f619d7fed0280e6fd3b5fc861de.mp3", "cuándo": "e311c57df6c9a04224fb76546ae75747.mp3", "cuándo será": "7c13208ad265b8b462b102a1ac25501a.mp3", "cuántas manzanas hay": "43301b22b8bc0743dcb170bdfbd69d83.mp3", "círculo azul": "f2341f6a95a072cc31adeb9ee4c9ce59.mp3", "círculo verde": "56795f1b16776994cb1619d3ab68ca43.mp3", "de": "959a45d44e6fcf58361ed004681556fe.mp3", "desayunar": "43cda2170cacc8c6b2b4577513ff4019.mp3", "descansar": "2afc85ae1b2534d1d95cbd62f31ca3e9.mp3", "descanso": "93c64c3e55b2a12a5c007cdc2f5e0440.mp3", "después podremos volver a casa": "b4ba2bfcedccbcb8a57ab762b67f631d.mp3", "dibujar": "417ef4ef281af8888754a2e728c49cb4.mp3", "diecinueve": "accb35887ee6139a365a54332c1f3d38.mp3", "dieciocho": "7a500642411a9243873449ac9de4dae1.mp3", "diecisiete": "88d8f449e67e20228fdf7befed377831.mp3", "dieciséis": "b2feac371be845d30660e65264bbff0d.mp3", "dientes": "3d22a85412c7502bcca562a5d067c7df.mp3", "diez": "c1f77d7c22934f662d4662284db67fc9.mp3", "doble u": "942b7f36bce143882e60b9a9a6566573.mp3", "doce": "dfc34170bbee650ffaaeb9cf8e0e0da2.mp3", "dolor": "67f047db155161e99851908ba03fe13c.mp3", "dormir": "931bd8c8cce91233f8f400429565359c.mp3", "dos": "c1299854f2b209632ab22aeb848c24c2.mp3", "ducha": "185d3736f5f44209d8559dc732af6fdb.mp3", "dónde": "cd8781997b308c1653a2388f6a9f9d26.mp3", "dónde está": "b7c68616c035f5b7fe4c8fb2cbe3e9c7.mp3", "e": "3f79bb7b435b05321651daefd374cdc6.mp3", "efe": "5912f971aff11a05f773554b9977e1fb.mp3", "ele": "0b883aa10f7af56fcb4f60d1a2153960.mp3", "elegir": "c995ad229fe63ff4c0bbc4f248d60351.mp3", "elegir un cuento": "dcdec83f152761b796bd1b1ab41e1e6f.mp3", "elige el tema, el tamaño de texto e imágenes, la velocidad y el tono de voz. puedes reducir las animaciones y activar la lectura al tocar imágenes. pulsa guardar preferencias y utiliza probar voz para comprobarla": "26c1dcbea36342844978656e21eda98d.mp3", "elige lo que quieres hacer": "91e111b731f92b416c800ac22992c66c.mp3", "elige una actividad o toca y escucha": "43f279e4f63a039f729acc30d17f077f.mp3", "elige una actividad. puedes unir imágenes y palabras, contar objetos o completar patrones. no hay cronómetro ni castigos. puedes intentar otra vez, escuchar números y letras o volver cuando quieras": "2da2df1a3ee722a39af4682f2875798c.mp3", "elige una historia": "2d73a3c059594c1a030c43a2ef16e2ac.mp3", "elige una historia para conocer lo que puede pasar en una situación. mira las imágenes, pulsa escuchar para oír la escena y siguiente para continuar. puedes volver atrás o descansar": "39fb52df017b82611b28ce115c938efe.mp3", "elige una rutina. mira las imágenes y lee o escucha cada paso. pulsa el botón del altavoz para escucharlo. marca un paso cuando lo hayas hecho. puedes avanzar a tu ritmo o pedir ayuda": "1edd0a594e4b4dd8a0d0debb4743a644.mp3", "elige una rutina. vamos a tu ritmo": "f85448087c0f7042d430a34ba67e9ffc.mp3", "eme": "16087f74f4961fc3ad93902b33a1f7da.mp3", "en acceso profesional, selecciona el perfil que quieres compartir en este dispositivo. crea un pin profesional distinto al tuyo, confírmalo y guarda. puedes revocar este acceso cuando quieras": "a48884bcabcfe294ee6c5a84e395ff8d.mp3", "en perfiles de este dispositivo, selecciona el perfil activo. pulsa nuevo para crear otro perfil o renombrar para cambiar su nombre. eliminar borra los datos de ese perfil, por lo que conviene respaldarlos primero": "05acdfd09c9968155f9ace39f2351451.mp3", "ene": "bfa2700b7775420c42356aa0265e9e4c.mp3", "enfermedad": "d7f22f9d74e5249e9abeede1b53371d5.mp3", "enjuagar": "6e8e843992f6d91bbe9612125fedb7d0.mp3", "enojado": "be0c8a4bffd0dcb8f303ec1aa7cc64a5.mp3", "enojo": "70a77629ae79ae1e9b98642391ae0d23.mp3", "entusiasmo": "847629717a3a42641864e55c2e71bf07.mp3", "equis": "9c292e28b7848fa42a9b687392f1d4ad.mp3", "erre": "b460e051097d1caccd8f998d997f5966.mp3", "escúchame": "e5fa74afd7afeeb962e0c81c8e9af887.mp3", "ese": "b7505a8df3abe93104339b2aa2634006.mp3", "eso": "f45140f001d5fb767ec485571d508164.mp3", "espacio": "8f557ad09cfa3a289e35b2bdb3cf1490.mp3", "esperar": "94fb6938513e538064b3a59ff54f38f0.mp3", "este es un lugar para hacer una pausa. puedes elegir cuánto tiempo quieres descansar o comenzar una guía suave de respiración. si no te apetece, no tienes que hacerlo. puedes detener la guía cuando quieras y cambiar los colores": "badc74a295c8f43bd480aaa76eccd8fc.mp3", "estoy aquí si necesitas ayuda": "b8600ad1df2e71c40feb070bc34e4101.mp3", "estoy haciendo una actividad": "37fcfebdca9b6d3212f7574d42bd65ac.mp3", "estoy muy feliz por esto": "6a11b0e64f96c3926cf7065774571661.mp3", "estrella": "d9078313c20e82941879e10262ab7a76.mp3", "eñe": "147b3dfd323a8c315bf0896fc35260a4.mp3", "feliz": "9f1bd57ca82c64dfa1a10af78cfc5878.mp3", "fideos": "a427c12804003492296e296cec302371.mp3", "frotar mis manos": "160ee7c826ee94cc5f25a679adaec448.mp3", "fruta": "842eac58c5ac51e1b6234eb92f4aabeb.mp3", "frutilla": "e15e80d35fc5baa57939307d7729ad8f.mp3", "frío": "fa54a38a73dc2dab3cc55b09d4509a81.mp3", "gato": "d4e8973e04e657a4c6166748380356dc.mp3", "ge": "309d20864f274b097f64106ec08fde76.mp3", "gracias": "3f8852329b04047a5b9593853bc97213.mp3", "guardar mis cosas": "a155d0096d9a60064c0ee6a27adf80e4.mp3", "hache": "60854daa53590ed6f8e73aec85bed476.mp3", "haré la siguiente actividad a mi ritmo": "2c9f9fd771d0a594336ee170212ad4b7.mp3", "hasta luego": "6c60d59c508e4e14ec2f1cbf75010f72.mp3", "hay cinco manzanas": "2b635159ad43323c490b25fa86662e64.mp3", "hay cuatro manzanas": "e5ec4f2422a00b55a0ebde5d52bb54a5.mp3", "hay dos manzanas": "fde3a8a17d3a6a946804c66bdbfa23ca.mp3", "hay tres manzanas": "01aaf9cb05470c4e5c31e64263546dc0.mp3", "hay uno manzanas": "dc865860b03f09acef782a188dd61de7.mp3", "herida": "9b1b9fa810d22d7fe29bbc99e6692630.mp3", "hola": "b221d9dbb083a7f33428d7c2a3c3198a.mp3", "hola, soy mi mundo tea. si quieres comunicarte, jugar o ver tus rutinas, elige acceso niño. los padres y cuidadores entran por acceso padre. los profesionales pueden entrar con su pin si el padre les ha dado permiso": "81d558013ad1cadbe2f0960af8597092.mp3", "hoy iremos a una consulta": "f0a73464bb4fa1d022a690314f880a27.mp3", "huevo": "31a12dd0e5d25e7f13074bbec9ba54a3.mp3", "i": "de7d1b721a1e0632b7cf04edf5032c8e.mp3", "ir a la cama": "1790283e1128ac95028e31371a7e32c6.mp3", "ir al baño": "b29462882b731c00d67b25f7f8563e28.mp3", "iremos a comprar algunas cosas": "53db3caa86215ed799eb860e257470f5.mp3", "jabón": "31942b62c1a1b94edcb97d872998c63f.mp3", "jota": "31b8c81b6ecf97202ae03f3359947937.mp3", "jugar": "b9f58376bf3b360a72c181652f43bb02.mp3", "jugo": "e3e327cadce54ab9da6b05db42d2c985.mp3", "juguete": "f3db42f8423f579fffa27a04cee73c8d.mp3", "ka": "3ebb1c99b12b77463e97c3a0f206e4fd.mp3", "lavar dientes": "9ba2b96c10be3364269c5648eaf0a43c.mp3", "lavar manos": "844e7600c37d51a3ff793024c1c54359.mp3", "lavar mis dientes": "786d5143b85493e333c92370614e417c.mp3", "leche": "25e4131c13c551a812b85ded0192b048.mp3", "leer": "f13f8e16a9f744f064a650c627756ef2.mp3", "levantarme": "9b5b99c654b1338fbd95938017cfda73.mp3", "llegaremos y quizá debamos esperar": "8f4dc46b35f24ae6a8f6d6ec1760b857.mp3", "los registros muestran frases reproducidas, rutinas finalizadas y actividades resueltas durante los últimos siete días. pulsa exportar informe csv para guardar los registros. no son evaluaciones clínicas": "a7d7ef68ff69c160d7397ada3eac4057.mp3", "lugar tranquilo": "a1c4eb5f6a4b23c2063d196f6101a95b.mp3", "luna": "970ec274ca867815174ebe4eff192820.mp3", "luz": "c6ce5f796115921afe158021f045e7c6.mp3", "mal": "66cf042eb95cec13662628b0bb006e32.mp3", "mamá": "162e30509e0bc5781b970e81573f3b88.mp3", "mano": "3ebf7a087f79ad7fb361e356b99d3f4a.mp3", "manos": "d95c8210b109abc961869bd98f4096ad.mp3", "manzana": "5795b07249101ff3a8efedbebc7d4d12.mp3", "me avisarán antes de cambiar": "3551b8f23aadc28051b9b0197c2f8c65.mp3", "me duele": "161d6b774d3ecac5881bac78e586ebf1.mp3", "me duele algo": "aca392dbbbdcc8df75ee92a0fb66bb2d.mp3", "me duele el oído": "006db680e70f91a298c6f46fa10ba166.mp3", "me duele el pie": "4ead1348d2ea05c67cded0eb9ed8a520.mp3", "me duele la cabeza": "1f1e8bb53ccaf435cd3792140e425335.mp3", "me duele la guatita": "94ba2fac6765effff5c5e790c902af84.mp3", "me duele la mano": "fc3849028b2425836d5a708216aa2a38.mp3", "me duele un diente": "380f69895c9320d8686252e82a7866f5.mp3", "me gusta": "7bf13806330334b3db67bdd3466e82d6.mp3", "me gusta esto": "ce378034359bca9b6c143f610c3299ec.mp3", "me siento abrumado": "2874fc3b432d6fe883c358d955b07244.mp3", "me siento asustado": "5c32238fa61c0f88104f9f8c4d1831c6.mp3", "me siento bien": "154289a501f2d597c0bd8f1dfaab4047.mp3", "me siento bien, como siempre": "02d82ef9a105eaa6473c8d66e61b69df.mp3", "me siento cansado": "dda592267f8dbab7ae934739ff3d57d2.mp3", "me siento confundido": "4848e1f60cdc4ff217a163dc7a04549f.mp3", "me siento confundido o confundida": "cb317dd572e0f7cb5508e68abce50599.mp3", "me siento enojado": "3dfa9b5c564bb2c92665c190f12df175.mp3", "me siento feliz": "7ac6e8bd636250e2dc4998d4cd585036.mp3", "me siento no sé": "830206967149329332d560f908516233.mp3", "me siento preocupado": "b49360f97b12fa0a3c115fa37505b894.mp3", "me siento tranquilo": "c456693f77623305f7129c3b2b78db83.mp3", "me siento triste": "ed6127848e895774430a833716b8a179.mp3", "mi objeto": "02e602d0c050a2826ff66e13581a5af4.mp3", "mi turno": "45a0135f2db3be6b1a9b8cc5cdef978b.mp3", "miedo": "6f7ac65f01441174e3c04591e3457ccf.mp3", "mira esta escena. pulsa escuchar si quieres oír el texto. usa anterior o siguiente para recorrer la historia a tu ritmo. puedes cerrar la historia cuando quieras": "ef9f5c46f6894a00022abfe884537c1f.mp3", "mira esta escena. toca escuchar si quieres": "0a3d5130a6211aea36a4ab5cd9a0613f.mp3", "mira las imágenes de izquierda a derecha. busca cuáles se repiten. toca la imagen que creas que sigue. puedes volver a intentarlo o salir de la actividad": "d296d679dd00a3c736ca1f05a85d2769.mp3", "mira las imágenes. elige la que sigue": "ad969e2c389e93e0bcb351a6460ae054.mp3", "mira las manzanas y cuéntalas una a una. toca el número que corresponda. escucharás el nombre del número. puedes intentar otra vez si quieres": "c89f9187336b7b8fbf57e667f42d83d6.mp3", "mira los pasos de esta rutina. puedes escuchar cada uno tocando su altavoz. cuando termines un paso, toca marcar. si quieres, puedes volver a empezar. no hay prisa": "b7a5ede9e8f84281aa7eeebb6f8abf21.mp3", "mira o escucha la pregunta. toca la imagen que corresponda a la palabra. si quieres probar otra respuesta, puedes hacerlo. cuando estés listo, pasa a la siguiente actividad": "a6e5db251c9facbf558fbb587e0614c5.mp3", "miraremos la lista de compras": "75729b671934ee37e895fddc4cbe56d1.mp3", "mochila": "a4f6433a1b183ba0774b86095184ba1d.mp3", "mojar mis manos": "569c134c1b274c1990fadc0a3b11d266.mp3", "molestia": "389d2b6d9db2c4801b83e694fb974d00.mp3", "más": "5abe317bcd483e94dfa81fc1e58f7674.mp3", "médico": "44f298fd2581e17e312dc7d0d046e9e1.mp3", "música": "88752b6636eab970ac131f6f942ae52c.mp3", "necesito": "8dc394c8c7b64a65ae71a6a5c7c1c0d3.mp3", "necesito a la persona que me cuida": "2e615bdb134f23a5c9261a27b5d08295.mp3", "necesito a un adulto": "2d1af21cbe24393acaef48192f5ff187.mp3", "necesito abrumado": "ae7d513d38b12b8e17ed4c7b8c6530a4.mp3", "necesito agua": "ac9dfe3781738300c2e0455534289ad9.mp3", "necesito amigo": "a716f3323678c6d16750ed6b6a6b992f.mp3", "necesito arroz": "faa92453beb674ff769f669b31d800af.mp3", "necesito asustado": "fd147ca6e086cf38140851ee661fa4a0.mp3", "necesito audífonos": "cf79b41be3b9de9ca6aa332ceb483720.mp3", "necesito ayuda": "56ac4c69290833386d2edd3425d07018.mp3", "necesito ayuda de un profesional de salud": "236694f8d98ad79de508df881a68d53c.mp3", "necesito baño": "cbe7354c2ce74f59e6dc6b7011663a81.mp3", "necesito bus": "524015bc42b1d602aa222ee7e67f4bd7.mp3", "necesito caminar": "a81ef1eae2c9660be3a35c451f3cd643.mp3", "necesito cansado": "5250472bee75f1e56e4500ed8e5f867a.mp3", "necesito casa": "09f003e700473a78d36abf2fd49b1fef.mp3", "necesito centro de salud": "308116835e3090c09f10ecf6b6abb8e2.mp3", "necesito colegio": "32ac2ed17445b415b3d7902ebb9baf4f.mp3", "necesito confundido": "5024109e4f57d44349f1193894a2502d.mp3", "necesito construir": "3ab77921ef39914e02a94fafe484ade5.mp3", "necesito cuidador": "50b0a1fc5119a217e20a3a5d3dad7f66.mp3", "necesito descansar": "72c7d6ab7cda0d89f82f1796f5958d00.mp3", "necesito dibujar": "6bbdbe09a49ab5d5aa3e26919d66f4c5.mp3", "necesito dormir": "66a633178506dcbd2c184f98f85655a2.mp3", "necesito ducha": "1a543cad430c910ce73aa7840e2c2360.mp3", "necesito elegir": "9778d4d1cd8dc1bbb03feaa789462c10.mp3", "necesito enojado": "11fc5cb8e92678ecffa2b9d48cb940da.mp3", "necesito escúchame": "945af1b15f0fff5a8b00073ff0a4f389.mp3", "necesito eso": "bce7e453b0f53843051fc5cb35c440d8.mp3", "necesito espacio": "2601722f987825b87cb0a46e41e312d8.mp3", "necesito esperar": "384a9a1f0667c2c0ac68b77e08ecb097.mp3", "necesito feliz": "d3ec7123969b29c17f966bf7b372995b.mp3", "necesito fideos": "f299a4fd49e4f09f52d1ad91f67fa035.mp3", "necesito frutilla": "828b355815fad31fb384c83ae3b002c4.mp3", "necesito gracias": "3b761f0afb23e338199a588cc4bcbe1d.mp3", "necesito hablar con mi profesor o profesora": "09a052864dd655cfd19ec9bb4dd132b4.mp3", "necesito hola": "39834a19e2e351a64cc38b0159b0b80d.mp3", "necesito huevo": "0b657b392fc04cb7713b82ecc14a5dc9.mp3", "necesito ir al baño": "7e60c17cea156ecc134e237c26b7268f.mp3", "necesito jugar": "7fae14264abd8227304928f6d493cf89.mp3", "necesito jugo": "6487dfb62126079d49eee982732d1969.mp3", "necesito lavar dientes": "7c045431666ee95caafc3eb99c2a60dd.mp3", "necesito lavar manos": "135392774be0528260f6970cc523e16e.mp3", "necesito lavarme las manos": "e5628ca3d85a7d08337ceb08abf2ff61.mp3", "necesito leche": "b913b9bbb01a8b62bbd68791fbb41949.mp3", "necesito leer": "1bd6cec2663557bd8a56ada7acc979c8.mp3", "necesito mamá": "7116f5609e1d02400e39f74130a91010.mp3", "necesito manzana": "9eb617406c69bd992162c8298c89283c.mp3", "necesito me duele": "efde4e12442281baf2735d0c83c7250c.mp3", "necesito me gusta": "2bd912ff08dd30ae714c8d3372fc6d7c.mp3", "necesito menos luz": "8c0026ddba1cd3a8d029da2a3f9e5bee.mp3", "necesito menos ruido": "f60c20eab47b9091654f5d5cb5107be2.mp3", "necesito mi mochila": "d64138a68ba9700bbe4f56cfcd3b23ca.mp3", "necesito mi turno": "0601a137b9c3c3b802954a1ec99314fb.mp3", "necesito más espacio": "d6d5b1c4f28a183c6965b4025b4c6678.mp3", "necesito más tiempo": "ceedfd779d4dde650aaad3ade32a2eae.mp3", "necesito música": "ecbda3c6b4fc524512fdbb2907bfaf47.mp3", "necesito necesito a un adulto": "1ad2abe48d3b4e48ecffffd9c6e6f17a.mp3", "necesito no": "f9c95d7d00c3b4d3cb124a12d310a744.mp3", "necesito no entiendo": "f9b944044777d153270c73c352e34199.mp3", "necesito no me gusta": "7836f2d1c7377dc164b5139c3ee171bf.mp3", "necesito no quiero": "4084f87fd657f5399e1643d4317b6c99.mp3", "necesito no sé": "442eca9d401091000a0e42832da1111e.mp3", "necesito otra vez": "d750ef37f23243c6934c5e372a552c01.mp3", "necesito pan": "a5f4c3770895bdded3b72cfae6dc0dd9.mp3", "necesito papá": "d27ffe771c4b65152c5b78a6418ef581.mp3", "necesito parar": "2e052ac05ddaa3fe935f4e12d385f869.mp3", "necesito parque": "257a627bcd8164c4eabb301c2a57e10f.mp3", "necesito pelota": "bcac14f04848ccf1c9ba592ab829843f.mp3", "necesito plátano": "f3005ef41943b49476019644b1d911b4.mp3", "necesito pollo": "9ef68454c38ab39fc7ed60607677af47.mp3", "necesito preocupado": "e1dbbe9681af13099577857a01221784.mp3", "necesito preparar mochila": "aa1bc493155ffcb9f1dce5ded76c870b.mp3", "necesito profe": "60c4ca624ccebae529dd9f9178c8c35c.mp3", "necesito profesional": "347eb216ffdcc9dce316b693a7076f86.mp3", "necesito quiero": "70c8a157387a91c1c6d7378d84bd7ddb.mp3", "necesito rompecabezas": "b548395e4fae233d997714b4db4e33d7.mp3", "necesito silencio": "b3abb3d535eecb8bebf1df3c2eac1173.mp3", "necesito sopa": "d6d89485207782d7f3e99edecd4fe1b9.mp3", "necesito sí": "520c879d6ade69c2f5f835ae6700bf81.mp3", "necesito tengo calor": "4b8705fc28ff2ba5bc969245629c33b2.mp3", "necesito tengo frío": "8a382d4fabd22681bc3549e0fcf991a0.mp3", "necesito tengo hambre": "de481dae00fdd40e5bf7c00050922b5e.mp3", "necesito tienda": "947e7984cd04e29afab16f2c471277cd.mp3", "necesito tranquilo": "3a353d927ea0275a4daa1e92685347ba.mp3", "necesito triste": "2c4e7f70dd12f13cc73fe2b0a7647be3.mp3", "necesito un abrazo": "3a9bf29de903dfa8d318ae1ae2d8e529.mp3", "necesito una pausa": "3f262a8d8d5f8e4b1bb596db5ba34a2b.mp3", "necesito ver un video": "b43ec69ba0e94b46dae838d98bb1308b.mp3", "necesito yo": "e15d0e84a956a1fd1e5a5852d72afa74.mp3", "necesito zanahoria": "d5b0b44b220c0ec87f77f2b956744381.mp3", "no": "9390298f3fb0c5b160498935d79cb139.mp3", "no entiendo": "d17a951feab2b56ac707d25e4cbcf0c8.mp3", "no me gusta": "b5f88dde76746352a234927240e4c088.mp3", "no me gusta esto": "43da5e4967c050f5bcddb424be834762.mp3", "no me siento bien": "80427ce8b50c25b9a7de3d063c81967f.mp3", "no quiero": "933e14978fa6da37db45ff5b6682fe94.mp3", "no quiero hacer esto": "94813811e2bd476ee2f49b3d3f6c82b6.mp3", "no quiero que me toquen": "88b80f03fc0c7e0e630967e0d88ebb48.mp3", "no sé": "c4b3f00913d57515458b242bafa20372.mp3", "no sé cómo me siento": "cbd6be0000ffe5d80868f6b2aa043752.mp3", "no tocar": "15d18b2c7f931334442bb7a751f0b290.mp3", "normal": "317b32c143692b9939c197f6a5df54f9.mp3", "noventa": "f83f490a662bc98de43df1ecc9c2edb4.mp3", "noventa y cinco": "4b2a7313f38bfd79d316678ca0034757.mp3", "noventa y cuatro": "20867f04e29d180a077fa07d0109ce2e.mp3", "noventa y dos": "485a98ba1cef5e9c0d27c1af3461b98f.mp3", "noventa y nueve": "1e83b634d8c16e5d1cae5e0259fc43e0.mp3", "noventa y ocho": "08765d2241fdab65af0dbf488a84fc4e.mp3", "noventa y seis": "c7566da39b0330334e8c0d14eb7024cb.mp3", "noventa y siete": "114b7baa18da3d0b5fbef0124ee4f95d.mp3", "noventa y tres": "05a758591c93097fb816c5ed6d4c591e.mp3", "noventa y uno": "e9204b7c5c0c1ef5818cc5d86e9bfd58.mp3", "nueve": "2dd0926fc0ec5469943b4a81e86f0591.mp3", "náuseas": "2433bac23544755efa18bc7f79300538.mp3", "o": "65c74c15a686187bb6bbf9958f494fc6.mp3", "ochenta": "2d00be65c1610d8506b296e1132a788c.mp3", "ochenta y cinco": "53930ea39e914aaf8ac78ff530a6e14e.mp3", "ochenta y cuatro": "ff4189bb7673fa906e30a47e216a9a7a.mp3", "ochenta y dos": "fd2fc6b2d307802deb5f20b41f8e36bf.mp3", "ochenta y nueve": "8731721b4bd98fcc126471f0b5a353b2.mp3", "ochenta y ocho": "d6bb6cb98b23748e928cf3312acba64d.mp3", "ochenta y seis": "216e2063b1d03bb34245421cb718121d.mp3", "ochenta y siete": "656ad847a1cc8a8a3f9bba5cc1de4da6.mp3", "ochenta y tres": "2b6a724577704a3e38cc5ddbd7215f9c.mp3", "ochenta y uno": "3964afc255457c1b60fcd5db406d4339.mp3", "ocho": "7812878c847f514aed095f61523aa4b7.mp3", "once": "200651a8b2d5912f692db89468a7d47d.mp3", "otra comida": "662b48b6cee780523e878c51bf75b08d.mp3", "otra vez": "c027ba19198b839613df97ce2d28db5d.mp3", "oído": "1c0e6c4a335eb8a85dfc7d8f7f1e3892.mp3", "pan": "00e37ffae0562ab6818d8f4f97457ac5.mp3", "panza": "e7ec931fcec58250527c7b846121e7c3.mp3", "papá": "d193df4aee9d84244465a2ce9f72ba2f.mp3", "parar": "d1fbff47348c179df17f7ada7f04ff36.mp3", "parque": "e2a4e102d12915205a0d90098b6e4f57.mp3", "pasear": "1591ab4c33a338b0aafbaabf1b266665.mp3", "pausa": "a04f890b2c4261ad71c35941e8012251.mp3", "pe": "cdf69b25a417e25753dc086819d2cdfd.mp3", "pelota": "962f4bfe003208a933d81273002b7fb0.mp3", "perro": "8fc9c94f022d84cf039b70ae22bc1047.mp3", "pez": "472353467f2c5636fd2dfe9f6cbb2520.mp3", "pie": "558211ed72b2d6967037419dff6f1e7c.mp3", "plátano": "98dbeafb3db615805710fade54fde2dd.mp3", "pollo": "359ee8d482d3cac0fdffb2b83df30b9a.mp3", "ponerme el pijama": "1bf7d021bb8c34190ceec9ae89cf54cf.mp3", "preocupación": "0bfefb5f4c23aad339047d878a459e74.mp3", "preocupado": "ee9565a5657317549463e5cfaeaf369c.mp3", "preparar mi mochila": "413b3d2a2bdf5beed47e3a8d79668749.mp3", "preparar mochila": "548a5f656b3725501feec923a603b59a.mp3", "profe": "fc6813d2478879a9d51bb108f28c9ac3.mp3", "profesional": "24afe47d0bd302ae42643c5848d99b68.mp3", "profesor": "48a8d9ca65d4ffed5d24d09cde13ef76.mp3", "puedes descansar. tú eliges": "863c297dd1db3f9c0eb094b43bc5a8b0.mp3", "puedo llevar mis audífonos si quiero": "de4b4931ceb340b7a1394a8b3c959ebe.mp3", "puedo mirar qué viene después": "1d209af05cb019abfdada27d6b823905.mp3", "puedo pedir ayuda o más tiempo": "8d81ef58f0717aabda16521b9a6f8f02.mp3", "puedo pedir una pausa o decir si algo me incomoda": "0f1d706a6e44649b6b090b846aa93629.mp3", "pulsa añadir imagen. escribe una palabra o frase, elige un símbolo o añade una fotografía propia y guarda. también puedes editar o eliminar tus imágenes y seleccionar el vocabulario visible": "6d261c81e37681467e24864403bc693b.mp3", "pulsa crear en rutinas o historias visuales. escribe un nombre y añade los pasos, uno por línea, con un símbolo, una barra vertical y su texto. guarda el contenido. también puedes editar los materiales existentes": "ea838e1b5677e1ea583770949c09f7c2.mp3", "pulsa exportar copia json para guardar un respaldo local de los perfiles y materiales. puedes restaurarlo desde el mismo panel. guarda el archivo en un lugar seguro, porque no está cifrado y puede contener información personal": "0619b865b987064bbfb9ea45c37e9c67.mp3", "quiero": "2812cc950d0421064367e6bd605b9c0e.mp3", "quiero aprender": "d445432c7c1ce6f5db3513ce6fe64582.mp3", "quiero bañarme": "09b699fb5fc99fc2251f7f85ee6c0340.mp3", "quiero cambiarme de ropa": "9ae14a36547da0d16ca5cfd04488e429.mp3", "quiero comer fruta": "0645b6b269eb04c3975807e682b332fe.mp3", "quiero comer pan": "44d1e17b51776e0ebeb60ed971985439.mp3", "quiero contarte algo": "39412ee207a0d6f04a6309683ecf9bb7.mp3", "quiero dibujar": "e76547ab9edf1db3272a91dba3c0176f.mp3", "quiero escuchar música": "8ec5b91b7eab0e1990b542afa3267190.mp3", "quiero estar con mamá": "7c6ab00f6fc147333158ad5a2bc58615.mp3", "quiero estar con mi abuela": "646d7574cc495cd906cac30abef155ba.mp3", "quiero estar con mi abuelo": "2db76833fcd28636065312011ecf615c.mp3", "quiero estar con mis amigos": "27198cfae0d5986c192ce06841aa4294.mp3", "quiero estar con papá": "4f0c7e5cdbf922a7a49c7b002df0e855.mp3", "quiero hablar con mi profesional": "704a1b736d36ab6ebf90e28214463591.mp3", "quiero ir a casa": "e73f641210eb8e8c29a924cba2e247e6.mp3", "quiero ir a dormir": "b80c8911f6875fa85936590c9675c0fe.mp3", "quiero ir a un lugar tranquilo": "4e1634537d2ee070f796ef2fddb63e0a.mp3", "quiero ir al colegio": "1488a6342e823d8b2aedf711c620bc3d.mp3", "quiero ir al parque": "d975a43cb17a3f56826270ba247a10db.mp3", "quiero ir en auto": "e2e4128189b8c050ded7d9fda974b123.mp3", "quiero jugar": "f03d546b970dcbc32e33fd7d9f40f2f1.mp3", "quiero jugar con la pelota": "4ca6208ac789e67a65fe4015a4ca7482.mp3", "quiero lavarme los dientes": "7f5569dcd90c62bcd2c919d9388a6edb.mp3", "quiero leer un cuento": "8c2f1ad954b6f3e3c64722ff6b3e68a2.mp3", "quiero mi juguete": "2b3f836b955316c0b4c9a64b32e82688.mp3", "quiero mi objeto favorito": "36944cb41d6bd6fc782ec6540753a853.mp3", "quiero mi turno": "1396937c53783271087697793b4afe53.mp3", "quiero mis audífonos": "97ec7100861e58a8879e62dfc907c07f.mp3", "quiero más": "1d4e31c0eb79a55bfad33c034ab2eee2.mp3", "quiero otra comida": "fe0d1410d2e4d5d9884ba021ca5d1478.mp3", "quiero parar": "8cd5fc1420d5a34a42c50cb309e71fda.mp3", "quiero que alguien esté conmigo": "c12f9427eaafe4615a603b91d0e7bd14.mp3", "quiero que lo repitas": "b621c424a81df9bcd95b2810acf104bd.mp3", "quiero salir a pasear": "effb2dfc036580c78bc2d902919b04c5.mp3", "quiero salir de aquí": "84e25b58c3a6df869c30c86ae939239a.mp3", "quiero tomar agua": "99f25ce1cce8e0ff01f74078270b829f.mp3", "quiero tomar leche": "f4ea9755a247c682cd066006e156ecdf.mp3", "quiero un abrazo": "242b411feeec7c9aabce553b082b32a0.mp3", "quiero usar mi tablet": "9556f26b29ba8535e97c736bd0d78b8d.mp3", "quince": "4f67642c07d4c8a3e42a4d92f7bf5e5b.mp3", "quizá tengamos que esperar": "d8350a53b027077503bdd3591650b3ba.mp3", "qué": "9030c4df6adca92b958024427282eb11.mp3", "qué es eso": "edad33db66264a1a71784051df9413aa.mp3", "qué imagen sigue": "0ba46497bd94d53cafaa7246457f3b03.mp3", "rompecabezas": "d7d02112fc462326e069c2d2d44dc92c.mp3", "ropa": "019e93ad37dd96e897826b772ab81aab.mp3", "salir": "045c42e8a7f1075d37e2457ad893a8e9.mp3", "secar mis manos": "9445086a86022e317d350628a719cd4e.mp3", "seis": "061b38e441371bac176d2a077e2bfa86.mp3", "sesenta": "6a1637820b5c5f7a54b15d0aee42b587.mp3", "sesenta y cinco": "44a277ee7bdef71e58ebaafad0884667.mp3", "sesenta y cuatro": "4b1de40942b9361adc7563d403e5ead5.mp3", "sesenta y dos": "11eb4925a37fbae2877ef9b82cd2b65c.mp3", "sesenta y nueve": "59e85a0eb2f39714a8683a1362b9937c.mp3", "sesenta y ocho": "ebd967ac3273063960ade8c376bffd54.mp3", "sesenta y seis": "e504e7eb8d44e3bb23ab3641d203c0cd.mp3", "sesenta y siete": "6e3a8e768421452c901a57e46af9d570.mp3", "sesenta y tres": "90c7873ee1e62bf232ac84b803500c1d.mp3", "sesenta y uno": "0c89c50ff464b782ba01fef800ca7121.mp3", "setenta": "9285ffb018cf8974f366c3f86075f4b9.mp3", "setenta y cinco": "768fc9293b7084dc522293f70976e260.mp3", "setenta y cuatro": "10d6a5618cbaef7c994801c9de01b1b0.mp3", "setenta y dos": "da9d91c9d737e8a3a8c102dddc16a9af.mp3", "setenta y nueve": "3f4c2c4c94061adc0b4467748c40ec33.mp3", "setenta y ocho": "d4e3e6bdd73ef7aada8772077a2e9821.mp3", "setenta y seis": "70cdb29edbf198215bbf7f4482db2199.mp3", "setenta y siete": "0f1db156207159ad1ea9390f67f42275.mp3", "setenta y tres": "48077d12a30a5d253bd388f31ccbd7c6.mp3", "setenta y uno": "34dafbd3937cdee671d89110261f3d1d.mp3", "siento calma": "2f70992e7588e36891fe1174f608506f.mp3", "siento enojo": "985fb6d17bd1c73059235398dd6d4753.mp3", "siento ganas de vomitar": "bdecb02e59885bb1962511054037fe97.mp3", "siete": "f9d87cb66982bc5c845950284b7c97b0.mp3", "sigue cepillo de dientes": "9721f6f802995aa9fcd0bf4f262807af.mp3", "sigue círculo azul": "39970f69e14f612aace0d9bfe5e03b29.mp3", "sigue círculo verde": "063c7e274368468b1e8bf6d6896e97e5.mp3", "sigue estrella": "310c409f5724f09360684f673feb2dce.mp3", "sigue jabón": "9e7cf016a14e91e214bd48d91b44d316.mp3", "sigue luna": "f87eecfce7f34ef8d841e26b347dc7d0.mp3", "sigue manzana": "f1cb2930fc07e5472789645066e6fd56.mp3", "sigue plátano": "d52776f5f8d834970e871b7156f1723d.mp3", "sigue sol": "a1a68ec07e13560fbd751362522d6afa.mp3", "silencio": "23b24bb802ef20ba1c1556e747f03d43.mp3", "sol": "8db59feb4d217f26c79d6e76eea6ff80.mp3", "sopa": "7a0027aa3ef9af67ee7f99f1d8123405.mp3", "sí": "4f87498b67d58967fc51a193a9f1ceb8.mp3", "tablet": "5bed85bd69a5502a8f645a58a05e979f.mp3", "te": "2d6c9a90dd38f6852515274cde41a8cd.mp3", "tengo calor": "98ddff87f804e03d69a62e16c9e246bf.mp3", "tengo frío": "1f19ee16f52b318327075300ff9b3da9.mp3", "tengo hambre": "87eeb5c84a74c2134fe86c01bbabef27.mp3", "tengo hambre. quiero comer": "fbd5d90ac2a24bf7beb496874c7cf24d.mp3", "tengo miedo": "dc55cb20cdf2f8847b8d92d4005f626e.mp3", "tengo sueño": "26dcbc4f42d4ceb53d5b233cad5102e8.mp3", "tengo una herida": "7be74c2a59076db9da3a55b0fcca8718.mp3", "terminaremos y volveremos a casa": "e777f638cbc3fb98ca833ad757952a1c.mp3", "terminaste. puedes descansar": "5cd34c28ad209450bb7a8425b9180a78.mp3", "tiempo": "666a9f67617f9f9ac26efc6fa809e7da.mp3", "tienda": "cb0d84d0f039ebde08c41bba0ca8be2b.mp3", "toca cualquier imagen para escuchar su nombre. puedes repetir todas las veces que quieras. no hay preguntas ni respuestas incorrectas": "b96df1431fef38b74954109dcd03bb5c.mp3", "toca un número para escucharlo": "fb07ff7ecff681c0f4552d4cb485a59a.mp3", "toca un número y escucharás su nombre. puedes cambiar el grupo de números para ver desde el cero hasta el cien. usa anteriores o siguientes para avanzar. si quieres, puedes practicar contando manzanas": "05c711b70512eee15fb6377d5d17f0d5.mp3", "toca una imagen para añadir una palabra a tu frase. si activas voz automática, escucharás cada palabra al tocarla. pulsa hablar para escuchar toda la frase. borrar quita la última palabra y limpiar quita todas. el botón números te permite elegir números del cero al cien. puedes decir que no, pedir ayuda o hacer una pausa": "8ba32e093815e343bff9ceec45abeefd.mp3", "toca una imagen para decir lo que necesitas": "4bdad3addedf0f68dfb2b22aec25e0a8.mp3", "toca una imagen para escuchar su nombre": "fb305d37097642fb76b6f52d32f0c43d.mp3", "toca una imagen. puedes decir lo que quieras": "a1464822641eea8c639c12df169d52e3.mp3", "toca una letra del abecedario para escuchar su nombre. cada tarjeta muestra la letra mayúscula y minúscula. puedes elegir el tamaño de las letras y detener la voz cuando quieras": "5ed7ab9ec1ff2892a81338c57fe22c38.mp3", "toca una letra para escucharla": "a179b907aeede7355db642578e22da27.mp3", "toca una sola imagen y escucharás una frase completa. puedes pedir agua, decir cómo te sientes, señalar dónde te duele, pedir una pausa o decir que no. elige un tema para ver otras imágenes. repetir dice lo último otra vez y detener para la voz. tú decides qué comunicar": "24778add1fed816756b0c31bb1426596.mp3", "tranquilo": "cbc7a5cc3f33617daa910674aae53f5f.mp3", "trece": "26cc870d309a374cfe6554ea8a098431.mp3", "treinta": "37468ef39d5f6389e06e8ced0fec2608.mp3", "treinta y cinco": "f4c85bda8189e82b1ed57317dc7e22a0.mp3", "treinta y cuatro": "218520200611e0f66eb27e88ae68c49f.mp3", "treinta y dos": "e8226f347f8ab510e36e5d6b48c79119.mp3", "treinta y nueve": "bdd1743042f5bf149d334e627675d090.mp3", "treinta y ocho": "c959da7570a5f33fb6e97c47c9a7d4fe.mp3", "treinta y seis": "ec6bb9d7384fc22043ac17421a21d444.mp3", "treinta y siete": "2c093290e717c7facfc530d34ce21cd4.mp3", "treinta y tres": "146694126c81d5f47f3f2d46a7089bb0.mp3", "treinta y uno": "1025b7249174771d4ee08f04517a8ac1.mp3", "tres": "3d5f1d095f03cbeab065f280e5c42801.mp3", "triste": "a3a9ad788c10e245eb4559e82173efe9.mp3", "tristeza": "422279124fb3d6cb74af6e01807bb64c.mp3", "u": "0bfe935e70c321c7ca3afc75ce0d0ca2.mp3", "un abrazo": "3e90537f678bbd0f91d7389aa5bc25a5.mp3", "un profesional nos explicará qué hará": "f47245d708e5b024bad7b6139c5d250b.mp3", "uno": "bf0ec3694e122e067d9964a38ec7d841.mp3", "usar jabón": "02c78c08e7f2592b651536b0ae094e63.mp3", "uve": "338c38dc7d07ba9ce807c97b5709dc2c.mp3", "veinte": "5a60571c09061e48dbe67a84d665d7f2.mp3", "veinticinco": "55e09a1eb09ba208503a9d5bb723c808.mp3", "veinticuatro": "27c4b1dca9cc1574bf510e34203be47e.mp3", "veintidós": "4a4e7c3c54586478896b28eb589ba684.mp3", "veintinueve": "8a4995f7a585be00809ee148215d44ca.mp3", "veintiocho": "985d330be6489f2195fde8595efc0461.mp3", "veintisiete": "3a9fbf3edc3e5c233d86b9b0e4fee447.mp3", "veintiséis": "8c4059233f47405832caae63c1ad9d1f.mp3", "veintitrés": "325f308135f39da4ce2ca36a0dccf199.mp3", "veintiuno": "22bcd7432ffcd022a258643231b738af.mp3", "ver un video": "1847f8ceea2de25f183b7df03c785e8f.mp3", "verde": "ec061fafb777f2943027f2deb3c17961.mp3", "vestirme": "b0b9894f2b58ec61ebb29c6231dfb920.mp3", "ye": "ee425df98582637bac95ed97cbf450c5.mp3", "yo": "e9058ab198f6908f702111b0c0fb5b36.mp3", "zanahoria": "3817abcffcb4e957fe9cf60aca926711.mp3", "zeta": "5cc10d9143b2cff082cf5fb373073b13.mp3", "árbol": "a7a42630ce1932dd5af4582a92cfab76.mp3", "hola! soy mi mundo tea. estoy aquí para acompañarte. ¿quieres hablar, jugar o descansar? tú eliges. vamos a tu ritmo": "44568919a28bbf8820a2fb36dc8a4a85.mp3", "hola! soy mi mundo tea. estoy aquí para ayudarte. vamos a tu ritmo. tú eliges": "ab3ffd5cd4f8f9e2815930eb4e8ef882.mp3", "cuéntame, ¿cómo te sientes hoy? toca una imagen que se parezca a lo que sientes. si no sabes, está bien. puedes pedir silencio, ayuda, compañía o una pausa. todas las emociones son válidas": "de592e05b02e72d3615bcd80c31cf7dd.mp3", "cuéntame, ¿cómo te sientes hoy? toca una imagen": "ad5262d81c954a0be2a18e8478f935f5.mp3", "agua. el agua está dentro del vaso. puedes beber cuando tengas sed": "f113bd366ac08accd306becbce9a5ebd.mp3", "manzana. es una fruta. tiene piel, pulpa y un tallo": "fb4151ba397d4142ae87cf1a54a125e0.mp3", "quiero una manzana": "bcb2852923b3d804b729f8e2f3852b1e.mp3", "pelota. es redonda. puedes hacerla rodar y jugar con ella": "3a6a720cbdabfe855cf28de23f1580d8.mp3", "jabón. el jabón y el agua ayudan a limpiar las manos": "ed057b9513d65a14997b3dee4f46c853.mp3", "cepillo de dientes. tiene un mango y cerdas. sirve para limpiar los dientes": "bbd741f840de25b04f768631d2570c1a.mp3", "libro": "4a1e8c16a9623653b40b46e3f682afba.mp3", "libro. tiene páginas. puedes abrirlo para leer o mirar imágenes": "d40c720c4be1e10bf46504f152d5a5d4.mp3", "casa. es un lugar donde podemos vivir. tiene techo, puerta y ventanas": "9115bfebba446fbf818df1c5c81b3bc2.mp3", "cama": "8edc043893ee77fefff06d2e43a34e59.mp3", "cama. la cama tiene colchón y almohada. sirve para descansar": "60f5599b24323a17464064673d83a03d.mp3", "leche. la leche es una bebida. este es un envase de leche": "3568de09e38c8802c2cc0a9e19d6f379.mp3", "pan. es un alimento. puedes pedir un trozo de pan": "7d60ccfaedc63bab02331f4b48459c4c.mp3", "lápiz": "0d9f83bf96aff3eb0d3d67089c118a93.mp3", "lápiz. sirve para dibujar o escribir. tiene una punta": "dbce34afcb6eaf0e91d719a7fd8d3721.mp3", "baño. este es un inodoro. puedes pedir ir al baño": "bc79ffbef1c7088f1f2a00c5ce74bf83.mp3", "audífonos. cubren los oídos. pueden ayudar a reducir algunos ruidos": "0c5028302f65e6becb5d8da5da7dc8a3.mp3", "mochila. tiene compartimentos para llevar materiales": "ea04f633929804de62cdd705ab1592ea.mp3", "puedes decir: quiero tomar agua. toca o muestra el pictograma de agua. di: quiero tomar agua. pide ayuda a un adulto si la necesitas": "ccd4601032fd35ccd2d6dc46089f872c.mp3", "puedes decir: tengo hambre. muestra la imagen de comida. di: tengo hambre. elige lo que quieres comer con tu cuidador": "5240052b6b39f0f83d474ee857486349.mp3", "puedes decir: necesito ir al baño. muestra el pictograma del baño. di: necesito ir al baño. pide ayuda si la necesitas": "a0b7f1155a53223e502bcea3620604d8.mp3", "puedes pedir un descanso. di: necesito descansar. elige un lugar tranquilo con tu cuidador. puedes volver cuando quieras": "129552118e28efdb3ea75eea82696947.mp3", "puedes pedir ayuda a un adulto de confianza. di: necesito ayuda. muestra dónde te duele o qué necesitas. busca a un adulto de confianza": "8a5ae108eb4da2c37651b0827239c403.mp3", "puedes pedir un lugar con menos estímulos. di: necesito una pausa. si quieres, busca un lugar tranquilo con tu cuidador. puedes volver cuando estés listo o lista": "0d0b75c4863a7099128c914d19a2857c.mp3", "puedes mostrar cómo te sientes. todas las emociones son válidas. abre mis emociones. elige la imagen que más se parece a cómo te sientes. puedes compartirla o guardarla para ti": "e3b4886388c87c7828afde18c374e06e.mp3", "puedes seguir una actividad paso a paso. abre mi rutina. elige una actividad. avanza cuando tú quieras": "2ef163596a42af1c0bde82fa486de476.mp3", "podemos explorar imágenes juntos. elige un pictograma. escucha su explicación. gíralo para verlo de otros lados": "14d45594e4a8a14b3e0d353075cd3483.mp3", "puedes formar una frase con imágenes. elige las imágenes que quieras. revisa tu frase. toca hablar para escucharla": "d91eac1acd34e5c1e3f167c262d8b620.mp3", "puedes decir que no. no tienes que aceptar algo que no quieres. abre quiero decir. elige no o no quiero. pide ayuda a un adulto de confianza si la necesitas": "8046f86a16263f89a4f8a1ab003c3d5c.mp3", "no estoy segura de lo que necesitas. puedes elegir una imagen o pedir ayuda a una persona de confianza. elige una imagen que muestre lo que necesitas. también puedes pedir ayuda": "f05c9db1dfe9f70360afa691856919df.mp3", "elige un objeto. puedes girarlo y escuchar su explicación": "770b581693734f7ee7aff9e34fa6b0bc.mp3", "primeros pasos. en la pantalla inicial elige acceso niño para usar las actividades sin pin. el padre o cuidador crea un pin de 4 a 8 dígitos en su primer ingreso. usa cambiar acceso para volver a la pantalla inicial. el profesional necesita un pin distinto y un perfil previamente autorizado por el padre": "51c7b232a2b6cccc4f3c3ea9eddc01c0.wav", "quiero decir. toca una sola imagen para reproducir un mensaje completo. elige una categoría, pasa de página si corresponde y utiliza repetir o detener. puedes decir que no, pedir ayuda o una pausa. el niño no tiene que hablar ni acertar para utilizar el comunicador": "edeb833128823e9e0a587adfdd51d88f.wav", "comunicar. selecciona las imágenes para construir una frase. hablar reproduce el mensaje completo; borrar quita la última palabra y limpiar vacía la frase. activa voz automática si quieres escuchar cada palabra. usa buscar palabra, las categorías o números para localizar tarjetas. desplaza la zona de imágenes para ver más": "b795fb45633130b2d3c14f044560d552.wav", "aprender, números y letras. en aprender elige una actividad de asociación, exploración, conteo o patrones. toca y escucha las imágenes. puedes repetir o saltar actividades sin castigos. en mis números, recorre del 0 al 100; en mis letras, toca una letra para escucharla": "fcdc65288144020e337c338f7d7a54c2.wav", "mi rutina e historias visuales. elige una rutina y escucha o lee los pasos. marca cada paso cuando esté terminado. las historias visuales anticipan situaciones: usa anterior, escuchar y siguiente para avanzar a tu ritmo. no es obligatorio completar las actividades": "60059e9f4ebccc63dbdf74349e72463d.wav", "mis emociones y mi espacio tranquilo. selecciona una emoción o una necesidad, incluso no sé. en calma puedes elegir una pausa, una respiración guiada opcional o música. pulsa detener para terminar. si el niño expresa dolor o malestar, consulta con su cuidador y, cuando corresponda, con un profesional": "abe959564ffe6f737030d9e8ae429514.wav", "música y búsqueda de videos. en mi espacio tranquilo, busca por nombre de canción o elige piano, música suave, naturaleza o canciones infantiles. pulsa reproducir. la melodía local funciona sin internet. youtube requiere internet y configuración inicial por un adulto; puede mostrar anuncios y recomendaciones. si aparece el código 101 o 150, el titular restringe la reproducción integrada: elige otra versión de la canción. en windows usa iniciar_windows.bat o la aplicación compilada; no abras el html portátil para reproducir youtube": "cccc9cb603e04959c21fad7b2e2a1363.wav", "asistente virtual y pictogramas 3d. pulsa el avatar para recibir instrucciones sobre el módulo. el asistente local responde a solicitudes previstas y ofrece accesos a actividades; no es un servicio de diagnóstico ni una ia conversacional ilimitada. usa detener para silenciar y la opción de imagen fija si prefieres menos movimiento. en pictogramas 3d selecciona un objeto para girarlo y escuchar su explicación": "6e6c8d19052cb70ab9d67f80cedad90c.wav", "perfiles y permisos. desde acceso padre / cuidador, crea, renombra o selecciona un perfil. cada perfil conserva sus propias preferencias y materiales. cambiar pin protege el acceso adulto. en acceso profesional asigna un perfil y un pin independiente; puedes revocarlo. eliminar un perfil borra sus datos locales: realiza una copia antes": "99a15a16308af04bed19d62d4af72c1d.wav", "accesibilidad y voz. en preferencias de accesibilidad elige tema, tamaño de texto e imágenes, tarjetas por página, modo sencillo, lectura de instrucciones, velocidad, tono y volumen. activa reducir animaciones para evitar movimiento innecesario. pulsa guardar preferencias. prueba la voz masculina con escuchar muestra; los dos idiomas incluyen locuciones masculinas preparadas durante la compilación; los textos nuevos requieren una voz local compatible si no están en el banco": "6837fdf732caf871262d66f89bb93cc3.wav", "biblioteca de pictogramas y fotos. en comunicador personalizado, usa añadir imagen para agregar una foto o símbolo y su palabra o frase. edita, elimina o selecciona el vocabulario visible. abre biblioteca de pictogramas, revisa y acepta las condiciones de uso, sincroniza el catálogo y pulsa habilitar todos los pictogramas en el perfil. después el niño encuentra la biblioteca en comunicar. el índice y las imágenes guardadas pueden consultarse sin internet; las imágenes no descargadas requieren conexión. los recursos externos conservan su atribución y licencia no comercial": "9106d686113ed44b20dc8737eba9eb36.wav", "configurar rutinas e historias. en el panel adulto, elige crear o editar en rutinas o historias visuales. escribe un nombre y cada paso o escena en una línea, con un símbolo, una barra vertical y el texto. guarda y verifica el resultado desde el acceso infantil. puedes añadir fotos del entorno en el comunicador personalizado": "e74b71404f3ef520a6c94911fea0971f.wav", "configurar música. en el panel de padres, entra en videos para mi espacio tranquilo. habilita el reproductor para el perfil, agrega un enlace individual con su nombre o guarda resultados del catálogo. para habilitar la búsqueda en línea, revisa la configuración del servicio de aplicaciones infantiles y confirma la opción correspondiente. no es necesario aprobar cada resultado de búsqueda. no se deben publicar claves privadas": "4d5f9e4ee823a8a6d5adaab79c9ada3c.wav", "registros, privacidad y respaldo. el panel muestra recuentos de frases reproducidas, rutinas finalizadas y actividades de los últimos siete días; no son una evaluación clínica. exporta el informe csv si lo necesitas. desde privacidad y respaldo exporta una copia json y guárdala en un lugar protegido; contiene información personal sin cifrar. restaurar copia reemplaza datos conforme a la confirmación de la app. los datos del perfil permanecen en el dispositivo. evita compartir información sensible por whatsapp o correo": "1b7cf0126fcda79fb3035fb599c30f49.wav", "sin conexión y solución de problemas. las actividades locales, el comunicador básico y el manual no necesitan internet. la búsqueda de videos y las imágenes nuevas sí. si no hay voz, revisa volumen, voz masculina instalada y preferencias. si la búsqueda falla, revisa internet y la configuración del servicio. si el catálogo no carga, vuelve a sincronizar desde el panel adulto. guarda una copia antes de reinstalar. el manual está disponible desde el acceso inicial y el panel adulto. el botón flotante verde de whatsapp y contacto está en la esquina inferior derecha de todas las pantallas, por encima de la navegación. en el acceso inicial abre los datos directamente. en el perfil infantil, protege los enlaces mediante el pin del adulto. los aportes son siempre voluntarios": "ff7e6485917d0f70166864ec4f271b89.wav", "primeros pasos. registra una cuenta de cuidador o profesional con tu correo y contraseña. verifica tu correo con el código de seis dígitos. el cuidador puede abrir el espacio infantil o su panel. cambiar acceso cierra la sesión. el profesional entra con su propia cuenta y acepta las vinculaciones recibidas": "487aed423e3aa5b4f488a1784e7f600f.wav", "perfiles y permisos. el cuidador crea, renombra o selecciona perfiles locales. en vinculaciones profesionales invita al profesional por su correo verificado, elige el perfil y un alias sin datos sensibles. el profesional acepta desde su cuenta. puedes revocar el vínculo y compartir material no sensible. las fotos y registros completos no se sincronizan. eliminar un perfil borra sus datos locales; realiza una copia antes": "bcfa9af9e817d1fa38f9d196e6dbec85.wav", "sin conexión y solución de problemas. el inicio de sesión y las vinculaciones requieren internet. después de entrar, las actividades locales, el comunicador básico y el manual pueden utilizarse sin conexión. los videos y las imágenes nuevas requieren internet. si no hay voz, revisa volumen y preferencias. guarda una copia antes de reinstalar. el contacto desde el espacio infantil requiere volver al acceso adulto. los aportes son voluntarios": "27876994f3a6db09d99ffe37bb2036ca.wav" } };
let r31Audio = null, r31AudioGen = 0;
let r33Mode = 'still', r33Mouth = 0, r33Pose = 0, r33Frame = 0, r33Url = '', r33WordTimer = 0, r33SpeechText = '', r33Rate = 1, r33Utterance = null;
function r33Live(token) { return String(token) === String(guideToken) && Boolean(guideSpeechTarget) && (guideSpeechTarget !== 'guide' || $('#guideDialog').open) && (guideSpeechTarget !== 'welcome' || $('#r36WelcomeDialog').open) && (guideSpeechTarget !== 'manual' || ($('#modal').open && !!$('.r26-manual'))); }
function r33SetMouth(level, pose = 0) {
    const next = Math.max(0, Math.min(1, Number(level) || 0));
    const changed = pose !== r33Pose || Math.round(next * 40) !== Math.round(r33Mouth * 40);
    r33Mouth = next;
    r33Pose = pose;
    if (changed && guideSpeechActive && motionAllowed() && !document.hidden)
        r33PaintMouth(r33Mouth, r33Pose);
}
function r33ClearMouth() { clearTimeout(r33WordTimer); r33WordTimer = 0; r33Mouth = 0; r33Pose = 0; r33PaintMouth(0, 0); }
function r31Stop() {
    r31AudioGen++;
    cancelAnimationFrame(r33Frame);
    r33Frame = 0;
    const audio = r31Audio;
    r31Audio = null;
    if (audio) {
        audio.onended = audio.onplaying = audio.onpause = audio.onwaiting = audio.onseeking = audio.onseeked = audio.onerror = null;
        try {
            audio.pause();
        }
        catch (err) { }
    }
    if (r33Url) {
        URL.revokeObjectURL(r33Url);
        r33Url = '';
    }
}
function r31BankReady() { return window.R31_PACKAGED === true; }
function r31Norm(t) { return String(t).normalize('NFC').toLowerCase().trim().replace(/\s+/g, ' ').replace(/^[ .!?¿¡,;:]+|[ .!?¿¡,;:]+$/g, ''); }
function r31Clips(text, language) {
    const idx = R31_INDEX[language], k = r31Norm(text), lookup = x => Object.prototype.hasOwnProperty.call(idx, x) ? idx[x] : '';
    const exact = lookup(k);
    if (exact)
        return [exact];
    const words = k.split(' '), out = [];
    if (words.length > 120)
        return [];
    for (let i = 0; i < words.length;) {
        let found = '', next = i;
        for (let j = words.length; j > i; j--) {
            const f = lookup(r31Norm(words.slice(i, j).join(' ')));
            if (f) {
                found = f;
                next = j;
                break;
            }
        }
        if (!found)
            return [];
        out.push(found);
        i = next;
    }
    return out;
}
function r33PlayClips(parts, token, s, speed = 1, objectUrl = '', fallback = null) {
    r31Stop();
    r33Url = objectUrl;
    const gen = r31AudioGen;
    let index = 0, hasSpoken = false;
    function next() {
        if (gen !== r31AudioGen || !r33Live(token))
            return;
        if (index >= parts.length) {
            r31Stop();
            guideVoiceState(token, 'end');
            return;
        }
        const part = parts[index++], track = part.track, audio = new Audio(part.url);
        r31Audio = audio;
        audio.preload = 'auto';
        audio.volume = s.voiceVolume;
        audio.playbackRate = speed;
        let buffering = true;
        const active = () => gen === r31AudioGen && r31Audio === audio && r33Live(token);
        function tick() {
            if (!active() || buffering || audio.paused || audio.ended || audio.seeking || !track)
                return;
            const clock = audio.currentTime * 1000;
            r33SetMouth(R33.position(track, clock));
            r33Frame = requestAnimationFrame(tick);
        }
        function playing() {
            if (!active() || audio.paused || audio.ended || audio.seeking)
                return;
            buffering = false;
            hasSpoken = true;
            if (r33Mode !== (track ? 'clock' : 'still'))
                guideVoiceState(token, track ? 'sync' : 'fallback');
            if (!guideSpeechActive)
                guideVoiceState(token, 'start');
            cancelAnimationFrame(r33Frame);
            r33Frame = 0;
            if (track)
                tick();
        }
        function pause(state) {
            if (!active())
                return;
            buffering = true;
            cancelAnimationFrame(r33Frame);
            r33Frame = 0;
            guideVoiceState(token, state);
        }
        function fail() {
            if (!active())
                return;
            r31Stop();
            if (fallback && !hasSpoken) {
                fallback();
                return;
            }
            guideVoiceState(token, 'error');
            toast(r30Lang === 'en' ? 'Could not play the voice. Try again.' : 'No se pudo reproducir la voz. Vuelve a intentarlo.');
        }
        audio.onplaying = playing;
        audio.onwaiting = () => pause('buffering');
        audio.onpause = () => {
            if (!audio.ended)
                pause('pause');
        };
        audio.onseeking = () => pause('buffering');
        audio.onseeked = () => {
            if (audio.readyState >= 2)
                playing();
        };
        audio.onended = () => {
            if (!active())
                return;
            cancelAnimationFrame(r33Frame);
            r33Frame = 0;
            r33ClearMouth();
            next();
        };
        audio.onerror = fail;
        try {
            const promise = audio.play();
            if (promise)
                promise.catch(fail);
        }
        catch (err) {
            fail();
        }
    }
    next();
}
function r31Play(text, token, s) {
    const native = window.AndroidVoice;
    const lang = r30Lang;
    if (!r31BankReady() || (native && typeof native.speakLocalized === 'function') || (s.voiceId && s.voiceId !== 'mimundo-web-' + lang))
        return false;
    const clips = r31Clips(text, lang);
    if (!clips.length)
        return false;
    const banks = window.R33_LIPS || window.R32_LIPS;
    const parts = clips.map(name => { const file = name.replace(/\.mp3$/, '.wav'); return { url: 'voice-web/' + lang + '/' + file, track: R33.bankTrack(banks && banks[lang], file) }; });
    r33PlayClips(parts, token, s, Math.max(.82, Math.min(1.21, s.rate / .95)), '', () => r33SpeakDevice(text, token, s, lang));
    return true;
}
function r30VoiceLang() { return r30Lang === 'en' ? 'en-US' : 'es-CL'; }
function r30Number(n) {
    const small = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
    if (n < 20)
        return small[n];
    if (n === 100)
        return 'one hundred';
    return ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'][Math.floor(n / 10)] + (n % 10 ? '-' + small[n % 10] : '');
}
function r30Letter(i) { return r30Lang === 'en' ? (alphabet[i] === 'Ñ' ? 'Spanish letter enye' : alphabet[i]) : letterNames[i]; }
function r30VoiceUnavailable(token) {
    if (token !== null)
        guideVoiceState(token, 'error');
    toast('No local male English voice is installed. Install an offline English male text-to-speech voice in your device settings.');
}
function r33BrowserSpeak(text, token, s, lang) {
    if (!r33Live(token))
        return;
    const voices = browserVoices(), selected = voices.find(v => v.voiceURI === s.voiceId) || voices[0], engine = window.speechSynthesis;
    if (!selected || !engine || typeof window.SpeechSynthesisUtterance !== 'function') {
        if (lang === 'en') {
            r30VoiceUnavailable(token);
            return;
        }
        guideVoiceState(token, 'error');
        toast('Instala una voz masculina local en español o utiliza la versión con voz integrada.');
        return;
    }
    try {
        engine.cancel();
        const u = new SpeechSynthesisUtterance(text);
        r33Utterance = u;
        const valid = () => r33Utterance === u && r33Live(token);
        u.lang = selected.lang;
        u.voice = selected;
        u.rate = s.rate;
        u.pitch = s.pitch;
        u.volume = s.voiceVolume;
        u.onstart = () => {
            if (valid()) {
                guideVoiceState(token, 'boundary');
                guideVoiceState(token, 'start');
            }
        };
        u.onboundary = e => {
            if (valid() && (!e.name || e.name === 'word'))
                guideVoiceState(token, 'word:' + e.charIndex + ':' + (e.charLength || 0));
        };
        u.onpause = () => {
            if (valid())
                guideVoiceState(token, 'pause');
        };
        u.onresume = () => {
            if (valid())
                guideVoiceState(token, 'start');
        };
        u.onend = () => {
            if (valid()) {
                r33Utterance = null;
                guideVoiceState(token, 'end');
            }
        };
        u.onerror = e => {
            if (!valid())
                return;
            r33Utterance = null;
            if (e.error === 'interrupted' || e.error === 'canceled') {
                guideVoiceState(token, 'end');
                return;
            }
            guideVoiceState(token, 'error');
            toast(lang === 'en' ? 'Could not play the local voice.' : 'No se pudo reproducir la voz del dispositivo.');
        };
        engine.speak(u);
    }
    catch (err) {
        r33Utterance = null;
        guideVoiceState(token, 'error');
    }
}
function r33SpeakDevice(text, token, s, lang) {
    if (!r33Live(token))
        return;
    const native = window.AndroidVoice;
    const voice = s.voiceId.indexOf('mimundo-web-') === 0 ? '' : s.voiceId;
    try {
        if (native && typeof native.speakLocalized === 'function') {
            native.speakLocalized(text, s.rate, s.pitch, s.voiceVolume, voice, String(token), lang);
            return;
        }
        const webVoice = voice && browserVoices().some(v => v.voiceURI === voice);
        if (native && typeof native.renderVoice === 'function' && !webVoice) {
            native.renderVoice(text, s.rate, s.pitch, voice, lang).then(b64 => {
                if (!r33Live(token))
                    return;
                if (typeof b64 !== 'string' || !b64 || b64.length > 45 * 1024 * 1024) {
                    r33BrowserSpeak(text, token, s, lang);
                    return;
                }
                const raw = atob(b64), bytes = new Uint8Array(raw.length);
                for (let i = 0; i < raw.length; i++)
                    bytes[i] = raw.charCodeAt(i);
                const track = R33.wavTrack(bytes);
                if (!r33Live(token))
                    return;
                const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
                r33PlayClips([{ url, track }], token, s, 1, url, () => r33BrowserSpeak(text, token, s, lang));
            }).catch(() => r33BrowserSpeak(text, token, s, lang));
            return;
        }
        if (native && lang === 'es' && typeof native.speakStyled === 'function' && typeof native.renderVoice !== 'function') {
            native.speakStyled(text, s.rate, s.pitch, s.voiceVolume, voice, String(token));
            return;
        }
    }
    catch (err) { }
    r33BrowserSpeak(text, token, s, lang);
}
const r30Original = new WeakMap(), r30Attrs = new WeakMap();
function r30Node(n) {
    if (n.nodeType === 3) {
        if (!n.parentElement || n.parentElement.closest('script,style,textarea,[data-r30-preserve]'))
            return;
        let old = r30Original.get(n);
        if (!old || n.data !== old.last)
            old = { raw: n.data, last: n.data };
        const v = r30Text(old.raw);
        old.last = v;
        r30Original.set(n, old);
        if (v !== n.data)
            n.data = v;
        return;
    }
    if (n.nodeType !== 1 && n.nodeType !== 9 && n.nodeType !== 11)
        return;
    if (n.nodeType === 1) {
        if (n.matches('script,style,textarea,[data-r30-preserve]') || n.closest('[data-r30-preserve]'))
            return;
        if (n.tagName === 'OPTION' && !n.hasAttribute('value'))
            n.setAttribute('value', n.value);
        let map = r30Attrs.get(n) || {};
        for (const a of ['title', 'aria-label', 'placeholder', 'alt']) {
            const v = n.getAttribute(a);
            if (v === null)
                continue;
            let rec = map[a];
            if (!rec || rec.last !== v)
                rec = { raw: v, last: v };
            const tr = r30Text(rec.raw);
            rec.last = tr;
            map[a] = rec;
            if (tr !== v)
                n.setAttribute(a, tr);
        }
        r30Attrs.set(n, map);
    }
    for (const c of n.childNodes)
        r30Node(c);
}
let r30CatalogEn = new Map(), r30CatalogLoading = false;
function r30CatalogWord(x) { var _a; return r30Lang === 'en' ? (((_a = r30CatalogEn.get(x.id)) === null || _a === void 0 ? void 0 : _a.word) || r30Text(x.word)) : x.word; }
function r30CatalogMatches(x, term) { var _a; return !term || x.words.some(w => r14Norm(w).includes(term)) || r14Norm(r30CatalogWord(x)).includes(term) || (r30Lang === 'en' && (((_a = r30CatalogEn.get(x.id)) === null || _a === void 0 ? void 0 : _a.words) || []).some(w => r14Norm(w).includes(term))); }
function r30CatalogLoad() {
    return __awaiter(this, void 0, void 0, function* () {
        if (r30Lang !== 'en' || !r14Allowed() || r30CatalogLoading || r30CatalogEn.size)
            return;
        r30CatalogLoading = true;
        try {
            let data = yield r14Read('index-en-r30').catch(() => null);
            if (!Array.isArray(data) || !data.length) {
                const response = yield fetch('https://api.arasaac.org/v1/pictograms/all/en', { credentials: 'omit', referrerPolicy: 'no-referrer' });
                if (!response.ok)
                    throw Error('Catalog');
                data = r14Clean(yield response.json());
                yield r14Store('index-en-r30', data).catch(() => { });
            }
            r30CatalogEn = new Map(data.map(x => [x.id, x]));
            if (r30Lang === 'en') {
                if (screen === 'talk' && cat === R17_CAT)
                    r17Refresh();
                if (adult && $('#catalogForm'))
                    r14Filter();
            }
        }
        catch (_a) { }
        finally {
            r30CatalogLoading = false;
        }
    });
}
function r30SetLanguage(lang) {
    if (!['es', 'en'].includes(lang) || lang === r30Lang)
        return;
    silence();
    if ($('#modal').open)
        closeModal();
    if ($('#guideDialog').open)
        closeGuide();
    r30Lang = lang;
    phrase = phrase.map(w => {
        if (!w.catalogId)
            return w;
        const entry = r14Index.find(x => x.id === w.catalogId);
        return entry ? Object.assign(Object.assign({}, w), { word: r30CatalogWord(entry) }) : w;
    });
    try {
        localStorage.setItem(R30_LANG_KEY, lang);
    }
    catch (_a) { }
    document.documentElement.lang = r30VoiceLang();
    render();
    r30Node(document.body);
    refreshNativeVoices();
    r30CatalogLoad();
}
const R34_SAMPLE = '¡Hola! Soy Mi Mundo TEA. Estoy aquí para ayudarte. Vamos a tu ritmo. Tú eliges.';
// Match the recording in the English bank, including the initialism as spoken.
const R34_ACCESS_EN = 'Hello, I am Mi Mundo T E A. To communicate, play or see your routines, choose child access. Parents and caregivers choose parent access. Professionals sign in with their own account and accept the caregiver invitation.';
function r34SpeakSample() { speak(R34_SAMPLE, null, null, 'sample'); }
function r38SpeakWelcome() { silence(); guideSpeechTarget = 'welcome'; speak(R34_SAMPLE, guideToken, null, 'sample'); }
function r30Init() {
    for (let n = 0; n <= 100; n++)
        r30Dict.set(r30Norm(numberName(n)), r30Number(n));
    document.documentElement.lang = r30VoiceLang();
    const sel = $('#r30Language');
    sel.value = r30Lang;
    sel.addEventListener('change', () => r30SetLanguage(sel.value));
    const sample = $('#r31VoiceTest');
    if (sample)
        sample.addEventListener('click', r34SpeakSample);
    document.addEventListener('click', e => {
        if (e.target instanceof Element && e.target.closest('[data-r34-welcome]'))
            r38SpeakWelcome();
    });
    const observer = new MutationObserver(changes => {
        for (const m of changes) {
            if (m.type === 'characterData' || m.type === 'attributes')
                r30Node(m.target);
            else
                for (const n of m.addedNodes)
                    r30Node(n);
        }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title', 'aria-label', 'placeholder', 'alt'] });
    r30Node(document.body);
    r30CatalogLoad();
}
// Biblioteca visual: acceso directo, únicamente por petición explícita de un adulto.
const CATALOG_CREDIT = 'Pictogramas: Sergio Palao · ARASAAC (https://arasaac.org) · Gobierno de Aragón · CC BY-NC-SA 4.0.';
let catalogEpoch = 0, catalogResults = [], catalogPage = 0, catalogBusy = false;
function catalogActive(epoch, profileId) { return adult && screen === 'adult' && P().id === profileId && $('#modal').open && !!$('#catalogForm') && epoch === catalogEpoch; }
function catalogOpenLegacy() {
    if (!adult || screen !== 'adult')
        return;
    catalogEpoch++;
    catalogResults = [];
    catalogPage = 0;
    catalogBusy = false;
    modal('Biblioteca de pictogramas', `<form id="catalogForm" class="stack"><p>Busca palabras de uso cotidiano. Las imágenes seleccionadas se guardan en este dispositivo y se pueden utilizar sin conexión.</p><p class="muted">Solo se envían las palabras de búsqueda al proveedor. No escribas nombres, datos privados ni información del niño.</p><label class="check"><input type="checkbox" id="catalogConsent" required> Confirmo que usaré estos recursos para fines no comerciales.</label><label>Buscar pictograma<input name="term" type="search" required maxlength="60" placeholder="Ej. agua"></label><button type="submit" class="primary">Buscar</button><div class="catalog-shortcuts">${['agua', 'comer', 'baño', 'dormir', 'feliz', 'ayuda', 'lavar manos'].map(t => `<button type="button" data-act="catalog-quick" data-id="${esc(t)}" class="outline small">${esc(t)}</button>`).join('')}</div></form><p id="catalogStatus" role="status" aria-live="polite"></p><div id="catalogResults" class="catalog-results"></div><div id="catalogPages" class="actions"></div><p class="muted catalog-credit">${esc(CATALOG_CREDIT)} Uso comercial sujeto a autorización escrita.</p>`);
}
function catalogImage(id) { return `https://static.arasaac.org/pictograms/${id}/${id}_300.png`; }
function catalogFetch(url, kind) {
    return __awaiter(this, void 0, void 0, function* () {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        let timeout;
        const request = () => __awaiter(this, void 0, void 0, function* () {
            const response = yield fetch(url, Object.assign({ credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' }, (controller ? { signal: controller.signal } : {})));
            if (!response.ok) {
                const e = Error('Respuesta ' + response.status);
                e.status = response.status;
                throw e;
            }
            if (kind === 'json')
                return response.json();
            const blob = yield response.blob();
            if (blob.type !== 'image/png' || blob.size > 2000000)
                throw Error('Imagen no válida');
            return blob;
        });
        try {
            return yield Promise.race([request(), new Promise((_, reject) => {
                    timeout = setTimeout(() => {
                        if (controller)
                            controller.abort();
                        reject(Error('Tiempo de espera agotado'));
                    }, 12000);
                })]);
        }
        finally {
            clearTimeout(timeout);
        }
    });
}
function catalogSearch(term) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        if (!adult || !((_a = $('#catalogConsent')) === null || _a === void 0 ? void 0 : _a.checked)) {
            if ($('#catalogStatus'))
                $('#catalogStatus').textContent = 'Confirma el uso no comercial para continuar.';
            return;
        }
        term = String(term || '').trim().slice(0, 60);
        if (!term)
            return;
        const epoch = ++catalogEpoch, pid = P().id;
        catalogBusy = false;
        catalogResults = [];
        catalogPage = 0;
        $('#catalogResults').innerHTML = '';
        $('#catalogPages').innerHTML = '';
        $('#catalogStatus').textContent = 'Buscando imágenes…';
        try {
            let data;
            for (const base of ['v1', 'api']) {
                try {
                    data = yield catalogFetch(`https://api.arasaac.org/${base}/pictograms/es/search/${encodeURIComponent(term)}`, 'json');
                    break;
                }
                catch (e) {
                    if (base === 'api')
                        throw e;
                    if (e.status && e.status !== 404 && e.status !== 410)
                        throw e;
                }
            }
            if (!catalogActive(epoch, pid))
                return;
            if (!Array.isArray(data))
                throw Error('Catálogo inválido');
            const seen = new Set();
            catalogResults = data.filter(x => x && Number.isSafeInteger(x._id) && x._id > 0 && !x.sex && !x.violence && !seen.has(x._id) && seen.add(x._id)).map(x => { var _a, _b, _c, _d; return ({ id: x._id, word: String(((_b = (_a = x.keywords) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.keyword) || ((_d = (_c = x.keywords) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.word) || term).slice(0, 80) }); });
            catalogDraw();
        }
        catch (e) {
            if (catalogActive(epoch, pid))
                $('#catalogStatus').textContent = 'No se pudo consultar la biblioteca. Revisa la conexión e inténtalo otra vez. Tus imágenes guardadas siguen disponibles.';
        }
    });
}
function catalogDraw() { const size = 18, n = Math.max(1, Math.ceil(catalogResults.length / size)); catalogPage = Math.max(0, Math.min(n - 1, catalogPage)); $('#catalogStatus').textContent = catalogResults.length ? `${catalogResults.length} imágenes · Página ${catalogPage + 1} de ${n}` : 'No se encontraron imágenes. Prueba otra palabra.'; $('#catalogResults').innerHTML = catalogResults.slice(catalogPage * size, (catalogPage + 1) * size).map(x => `<div class="catalog-item"><img src="${esc(r14CachedById(x.id) || catalogImage(x.id))}" alt="${esc(r30CatalogWord(x))}" loading="lazy" referrerpolicy="no-referrer"><strong>${esc(r30CatalogWord(x))}</strong><label>Texto de la tarjeta<input id="catalog-label-${x.id}" maxlength="80" value="${esc(r30CatalogWord(x))}"></label>${btn('Guardar imagen', 'catalog-save', `data-id="${x.id}"`, 'primary')}</div>`).join(''); $('#catalogPages').innerHTML = n > 1 ? btn('Anterior', 'catalog-page', `data-id="prev" ${catalogPage === 0 ? 'disabled' : ''}`, 'outline') + btn('Siguiente', 'catalog-page', `data-id="next" ${catalogPage === n - 1 ? 'disabled' : ''}`, 'outline') : ''; }
function catalogSave(id) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b;
        if (!adult || !((_a = $('#catalogConsent')) === null || _a === void 0 ? void 0 : _a.checked) || catalogBusy)
            return;
        const x = catalogResults.find(x => x.id === Number(id));
        if (!x)
            return;
        const p = P(), epoch = catalogEpoch, word = (((_b = $('#catalog-label-' + id)) === null || _b === void 0 ? void 0 : _b.value) || '').trim();
        if (!word) {
            $('#catalogStatus').textContent = 'Escribe el texto de la tarjeta.';
            return;
        }
        if (p.custom.length >= 150) {
            $('#catalogStatus').textContent = 'El perfil admite hasta 150 imágenes personalizadas.';
            return;
        }
        if (p.custom.some(w => w.catalogId === x.id && w.word === word)) {
            $('#catalogStatus').textContent = 'Esta tarjeta ya está guardada.';
            return;
        }
        catalogBusy = true;
        $('#catalogStatus').textContent = 'Guardando imagen para usar sin conexión…';
        try {
            const cached = r14CachedById(x.id);
            const photo = cached || (yield resizePhoto(yield catalogFetch(catalogImage(x.id), 'image')));
            if (!catalogActive(epoch, p.id) || !$('#catalogConsent').checked)
                return;
            const w = { id: uid(), cat: 'Mis imágenes', word, icon: '🖼️', photo, catalogId: x.id };
            p.custom.push(w);
            if (!save()) {
                p.custom.pop();
                $('#catalogStatus').textContent = 'No hay espacio suficiente. Elimina imágenes que no uses.';
                return;
            }
            $('#catalogStatus').textContent = 'Imagen guardada en el comunicador y en Quiero decir. Disponible sin conexión.';
        }
        catch (e) {
            if (catalogActive(epoch, p.id))
                $('#catalogStatus').textContent = 'No se pudo descargar la imagen. Intenta nuevamente.';
        }
        finally {
            if (epoch === catalogEpoch)
                catalogBusy = false;
        }
    });
}
function catalogAction(a, b) {
    if (!adult || screen !== 'adult')
        return;
    if (a === 'catalog-open') {
        r14Open();
        return;
    }
    if (!$('#catalogForm') || !$('#modal').open)
        return;
    if (a === 'catalog-quick') {
        if (!$('#catalogConsent').checked) {
            $('#catalogStatus').textContent = 'Confirma el uso no comercial para continuar.';
            return;
        }
        $('#catalogForm').elements.term.value = b.dataset.id;
        catalogSearch(b.dataset.id);
    }
    else if (a === 'catalog-page') {
        catalogPage += b.dataset.id === 'next' ? 1 : -1;
        catalogDraw();
    }
    else if (a === 'catalog-save')
        catalogSave(b.dataset.id);
}
document.addEventListener('submit', e => {
    if (e.target.id === 'catalogForm') {
        e.preventDefault();
        r14Query = e.target.elements.term.value;
        r14Filter();
    }
});
// R14: full metadata index, device-local storage, curated automatic basic vocabulary.
const R14_PREF = 'mimundo-visual-r14';
let r14Index = [], r14Images = {}, r14DbPromise = null, r14Running = false, r14Ready = false, r14Group = '', r14Query = '', r14Status = '';
function r14Norm(v) { return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }
function r14Allowed() {
    try {
        return localStorage.getItem(R14_PREF) === 'yes';
    }
    catch (_a) {
        return false;
    }
}
function r14Db() {
    if (!r14DbPromise)
        r14DbPromise = new Promise((resolve, reject) => { const q = indexedDB.open('mimundo-visual-catalog', 1); q.onupgradeneeded = () => q.result.createObjectStore('cache'); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error); });
    return r14DbPromise;
}
function r14Store(key, value) {
    return __awaiter(this, void 0, void 0, function* () { const db = yield r14Db(); return new Promise((resolve, reject) => { const tx = db.transaction('cache', 'readwrite'); tx.objectStore('cache').put(value, key); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); }); });
}
function r14Read(key) {
    return __awaiter(this, void 0, void 0, function* () { const db = yield r14Db(); return new Promise((resolve, reject) => { const q = db.transaction('cache', 'readonly').objectStore('cache').get(key); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error); }); });
}
function r14Clean(data) {
    if (!Array.isArray(data))
        throw Error('Formato de catálogo no reconocido');
    let seen = new Set();
    return data.filter(x => x && Number.isSafeInteger(x._id) && x._id > 0 && !seen.has(x._id) && seen.add(x._id)).map(x => { var _a, _b, _c, _d; return ({ id: x._id, word: String(((_b = (_a = x.keywords) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.keyword) || ((_d = (_c = x.keywords) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.word) || '').slice(0, 80), words: (x.keywords || []).map(k => String(k.keyword || k.word || '').slice(0, 80)).filter(Boolean), tags: (Array.isArray(x.categories) ? x.categories : []).map(String), restricted: !!(x.sex || x.violence) }); }).filter(x => x.word);
}
function r14Safe(x) { return !x.restricted && !/\b(sexo|sexual|pornografia|violacion|suicidio|arma|drogas|violencia)\b/.test(r14Norm(x.words.join(' ') + ' ' + x.tags.join(' '))); }
function r14Display() {
    if (!$('#catalogForm') || !$('#modal').open)
        return;
    const group = $('#r14Group');
    if (group) {
        const tags = [...new Set(r14Index.filter(r14Safe).flatMap(x => x.tags))].sort((a, b) => a.localeCompare(b, 'es'));
        group.innerHTML = '<option value="">Todas las categorías</option>' + tags.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
        group.value = r14Group;
    }
    r14Filter();
    r17Status();
    const info = $('#r14Info');
    if (info)
        info.textContent = r14Status || `${r14Index.length} registros en el índice · ${Object.keys(r14Images).length} imágenes básicas disponibles sin conexión.`;
}
function r14Filter() {
    var _a;
    if (!$('#catalogForm') || !((_a = $('#catalogConsent')) === null || _a === void 0 ? void 0 : _a.checked))
        return;
    r30CatalogLoad();
    let term = r14Norm(r14Query);
    catalogResults = r14Index.filter(x => r14Safe(x) && (!r14Group || x.tags.includes(r14Group)) && r30CatalogMatches(x, term));
    catalogPage = 0;
    catalogDraw();
}
function r14Open() {
    if (!adult || screen !== 'adult')
        return;
    catalogEpoch++;
    catalogBusy = false;
    r14Query = '';
    r14Group = '';
    modal('Biblioteca de pictogramas', `<form id="catalogForm" class="stack"><p>Catálogo completo en español. Activa una vez la biblioteca para consultar todas las imágenes automáticamente. Las tarjetas básicas se preparan para uso sin conexión.</p><label class="check"><input type="checkbox" id="catalogConsent" ${r14Allowed() ? 'checked' : ''}> Confirmo el uso no comercial de estos recursos.</label><div class="actions">${btn('Actualizar biblioteca', 'r14-sync', '', 'primary')}${btn('Desactivar biblioteca', 'r14-disable', '', 'outline')}</div><p id="r14Info" role="status" aria-live="polite"></p>${role === 'parent' ? `<section class="panel"><h3>Acceso del niño a toda la biblioteca</h3><p>Habilita todas las tarjetas aptas para niños en este perfil, sin guardarlas una por una. El catálogo se consulta por páginas.</p><div class="actions">${btn('Habilitar todos los pictogramas', 'r17-enable', 'type="button"', 'primary')}${btn('Deshabilitar acceso completo', 'r17-disable', 'type="button"', 'outline')}</div><p id="r17AccessStatus" role="status"></p></section>` : ''}<label>Buscar palabra<input name="term" type="search" maxlength="60" placeholder="Agua, comer, casa…"></label><label>Categoría<select id="r14Group"><option value="">Todas las categorías</option></select></label><button type="submit" class="primary">Buscar</button></form><p id="catalogStatus" role="status"></p><div id="catalogResults" class="catalog-results"></div><div id="catalogPages" class="actions"></div><p class="muted">${esc(CATALOG_CREDIT)} Uso comercial sujeto a autorización escrita. Solo se consulta el catálogo general; no se envían perfiles ni palabras del niño.</p>`);
    r17Status();
    if (r14Allowed()) {
        r14Display();
        if (!r14Index.length || !Object.keys(r14Images).length)
            r14Sync();
    }
}
function r14Full() {
    return __awaiter(this, void 0, void 0, function* () {
        const ctl = typeof AbortController === 'function' ? new AbortController() : null;
        let timer = setTimeout(() => ctl === null || ctl === void 0 ? void 0 : ctl.abort(), 90000);
        try {
            const res = yield fetch('https://api.arasaac.org/v1/pictograms/all/es', Object.assign({ credentials: 'omit', referrerPolicy: 'no-referrer' }, (ctl ? { signal: ctl.signal } : {})));
            if (!res.ok)
                throw Error('HTTP ' + res.status);
            return r14Clean(yield res.json());
        }
        finally {
            clearTimeout(timer);
        }
    });
}
const R14_BASIC = 'agua|comer|comida|baño|ayuda|parar|descanso|descansar|dolor|silencio|sí|no|bien|mal|leche|fruta|pan|juguete|pelota|cuento|música|dibujar|parque|jugar|más|alegría|tristeza|enojo|miedo|calma|cansancio|cabeza|dientes|oído|mano|pie|frío|calor|médico|mamá|papá|abuela|abuelo|casa|colegio|hola|gracias|manzana|plátano|arroz|pollo|sopa|lavar manos|dormir|feliz|triste|enojado|asustado|tranquilo|audífonos|ducha|vestirse|desayunar|mochila'.split('|');
function r14Sync() {
    return __awaiter(this, void 0, void 0, function* () {
        if (!adult || !r14Allowed() || r14Running)
            return;
        r14Running = true;
        try {
            r14Status = 'Consultando catálogo completo…';
            r14Display();
            try {
                const index = yield r14Full();
                if (!r14Allowed())
                    return;
                if (!index.length)
                    throw Error('Catálogo vacío');
                r14Index = index;
                if (role === 'child' && screen === 'talk' && r17Enabled())
                    render();
                yield r14Store('index', index);
                r14Status = `${index.length} registros cargados. Preparando imágenes básicas…`;
                r14Display();
            }
            catch (e) {
                if (!r14Index.length)
                    throw e;
                r14Status = 'Sin conexión al catálogo. Usando el índice guardado.';
                r14Display();
            }
            const exact = new Map();
            for (const x of r14Index.filter(r14Safe)) {
                for (const w of x.words) {
                    const k = r14Norm(w);
                    if (!exact.has(k))
                        exact.set(k, x);
                }
            }
            let pending = R14_BASIC.map(word => [r14Norm(word), exact.get(r14Norm(word))]).filter(([k, x]) => x && !r14Images[k]);
            let done = 0;
            const workers = Array.from({ length: 3 }, () => __awaiter(this, void 0, void 0, function* () {
                while (pending.length && r14Allowed()) {
                    const [k, x] = pending.shift();
                    try {
                        const photo = yield resizePhoto(yield catalogFetch(catalogImage(x.id), 'image'));
                        if (!r14Allowed())
                            return;
                        const value = { id: x.id, photo };
                        yield r14Store('image:' + k, value);
                        r14Images[k] = value;
                    }
                    catch (_a) { }
                    done++;
                    if (done % 4 === 0) {
                        r14Status = `Preparando biblioteca básica: ${Object.keys(r14Images).length} imágenes guardadas…`;
                        if ($('#r14Info'))
                            $('#r14Info').textContent = r14Status;
                    }
                }
            }));
            yield Promise.all(workers);
            r14Status = `${r14Index.length} registros · ${Object.keys(r14Images).length} imágenes básicas descargadas. Las demás se consultan en línea.`;
            if ($('#r14Info'))
                $('#r14Info').textContent = r14Status;
        }
        catch (e) {
            r14Status = 'No se pudo cargar el catálogo. Comprueba internet o el espacio local. Las tarjetas existentes siguen disponibles.';
            if ($('#r14Info'))
                $('#r14Info').textContent = r14Status;
        }
        finally {
            r14Running = false;
        }
    });
}
function r14Init() {
    return __awaiter(this, void 0, void 0, function* () {
        if (!r14Allowed())
            return;
        try {
            r14Index = (yield r14Read('index')) || [];
            for (const word of R14_BASIC) {
                const k = r14Norm(word), v = yield r14Read('image:' + k);
                if (v)
                    r14Images[k] = v;
            }
            r14Ready = true;
            if (role === 'child' && ['talk', 'direct', 'learn', 'routine', 'emotion'].includes(screen))
                render();
            if (adult && $('#catalogForm'))
                r14Display();
        }
        catch (_a) {
            r14Status = 'No se pudo recuperar el catálogo guardado.';
        }
    });
}
function r14CachedById(id) { const item = Object.values(r14Images).find(v => v.id === id); return item ? item.photo : null; }
function r14Photo(word) { return r14Allowed() ? r14Images[r14Norm(word)] || null : null; }
// R17: explicit per-profile access to the entire child-safe catalogue, without copying thousands of cards to localStorage.
const R17_CAT = 'Biblioteca de pictogramas';
let r17Page = 0, r17Group = '', r17Cache = new Map();
function r17Key() { return 'mimundo-catalog-all:' + P().id; }
function r17Enabled() {
    try {
        return r14Allowed() && localStorage.getItem(r17Key()) === 'yes';
    }
    catch (_a) {
        return false;
    }
}
function r17Set(enabled) {
    var _a;
    if (role !== 'parent' || !adult)
        return;
    if (enabled && !((_a = $('#catalogConsent')) === null || _a === void 0 ? void 0 : _a.checked)) {
        $('#r17AccessStatus').textContent = 'Confirma primero las condiciones de uso.';
        return;
    }
    try {
        if (enabled) {
            localStorage.setItem(R14_PREF, 'yes');
            localStorage.setItem(r17Key(), 'yes');
        }
        else
            localStorage.removeItem(r17Key());
    }
    catch (_b) {
        toast('No se pudo guardar la configuración.');
        return;
    }
    r17Status();
    if (enabled && !r14Index.length)
        r14Sync();
}
function r17Status() {
    const el = $('#r17AccessStatus');
    if (el)
        el.textContent = r17Enabled() ? `Habilitado en este perfil: ${r14Index.filter(r14Safe).length} pictogramas aptos del catálogo. Los demás quedan filtrados. Las imágenes no descargadas necesitan internet.` : 'Catálogo completo deshabilitado para este perfil. Las tarjetas guardadas siguen disponibles.';
    const b = $('[data-act="r17-enable"]');
    if (b)
        b.disabled = r17Enabled();
    const d = $('[data-act="r17-disable"]');
    if (d)
        d.disabled = !r17Enabled();
}
function r17Matches() { const q = r14Norm(query); return r14Index.filter(x => r14Safe(x) && (!r17Group || x.tags.includes(r17Group)) && r30CatalogMatches(x, q)); }
function r17Word(x) { return { id: 'library-' + x.id, cat: R17_CAT, word: r30CatalogWord(x), icon: '🖼️', catalogId: x.id, photo: r17Cache.get(x.id) || r14CachedById(x.id) || '' }; }
function r17Image(w) { const src = w.photo || r17Cache.get(w.catalogId) || catalogImage(w.catalogId); return `<img data-library-id="${w.catalogId}" src="${esc(src)}" alt="${esc(w.word)}" loading="lazy" decoding="async" referrerpolicy="no-referrer"><small class="catalog-attribution" title="${esc(CATALOG_CREDIT)}">Sergio Palao · ARASAAC · CC BY-NC-SA</small>`; }
function r17Board() {
    if (!r17Enabled())
        return '<p>La biblioteca no está habilitada.</p>';
    const list = r17Matches(), size = 24, pages = Math.max(1, Math.ceil(list.length / size));
    r17Page = Math.max(0, Math.min(r17Page, pages - 1));
    return `<p class="muted" role="status">${list.length} imágenes · Página ${r17Page + 1} de ${pages}. Las imágenes sin guardar requieren internet.</p><div class="r17-grid">${wordTiles(list.slice(r17Page * size, (r17Page + 1) * size).map(r17Word))}</div><div class="actions r17-pages">${btn('← Anterior', 'r17-page', 'data-id="prev" ' + (!r17Page ? 'disabled' : ''), 'outline')}${btn('Siguiente →', 'r17-page', 'data-id="next" ' + (r17Page >= pages - 1 ? 'disabled' : ''), 'primary')}</div><p class="muted">${esc(CATALOG_CREDIT)}</p>`;
}
function r17Tools() { const tags = [...new Set(r14Index.filter(r14Safe).flatMap(x => x.tags))].sort((a, b) => a.localeCompare(b, 'es')); return `<label>Categoría de biblioteca<select id="r17ChildGroup"><option value="">Todas las categorías</option>${tags.map(t => `<option value="${esc(t)}" ${r17Group === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`; }
function r17Hydrate() {
    return __awaiter(this, void 0, void 0, function* () {
        if (role !== 'child' || screen !== 'talk' || cat !== R17_CAT || !r17Enabled())
            return;
        const imgs = [...document.querySelectorAll('#wordBoard img[data-library-id]')];
        yield Promise.all(imgs.map((el) => __awaiter(this, void 0, void 0, function* () {
            const id = Number(el.dataset.libraryId);
            try {
                const photo = yield r14Read('all-image:' + id);
                if (photo && r17Enabled() && el.isConnected) {
                    r17Cache.set(id, photo);
                    el.src = photo;
                }
            }
            catch (_a) { }
        })));
    });
}
function r17Remember(w) {
    return __awaiter(this, void 0, void 0, function* () {
        if (w.photo || !r17Enabled())
            return;
        try {
            let photo = yield r14Read('all-image:' + w.catalogId);
            if (!photo) {
                photo = yield resizePhoto(yield catalogFetch(catalogImage(w.catalogId), 'image'));
                if (!r17Enabled())
                    return;
                yield r14Store('all-image:' + w.catalogId, photo);
            }
            if (!r17Enabled())
                return;
            r17Cache.set(w.catalogId, photo);
            w.photo = photo;
            if (screen === 'talk' && role === 'child' && phrase.includes(w))
                refreshPhrase();
        }
        catch (_a) { }
    });
}
function r17Refresh() {
    r30CatalogLoad();
    const board = $('#wordBoard');
    if (board) {
        board.innerHTML = r17Board();
        r17Hydrate();
    }
}
function r14Action(a) {
    if (!adult || !$('#catalogForm'))
        return;
    if (a === 'r14-sync') {
        if (!$('#catalogConsent').checked) {
            $('#r14Info').textContent = 'Confirma primero las condiciones de uso.';
            return;
        }
        try {
            localStorage.setItem(R14_PREF, 'yes');
        }
        catch (_a) {
            $('#r14Info').textContent = 'No se puede guardar la autorización en este dispositivo.';
            return;
        }
        r14Sync();
    }
    else if (a === 'r14-disable') {
        try {
            localStorage.removeItem(R14_PREF);
            if (role === 'parent')
                localStorage.removeItem(r17Key());
        }
        catch (_b) { }
        $('#catalogConsent').checked = false;
        catalogEpoch++;
        catalogResults = [];
        $('#catalogResults').innerHTML = '';
        $('#catalogPages').innerHTML = '';
        $('#catalogStatus').textContent = 'Biblioteca desactivada. Las tarjetas personalizadas guardadas anteriormente se conservan.';
        $('#r14Info').textContent = '';
        r17Status();
    }
}
document.addEventListener('change', e => {if(e.target.id==='r53Category'){cat=e.target.value;query='';r17Page=0;r17Group='';render();}});
document.addEventListener('change', e => {
    if (!adult || !$('#catalogForm'))
        return;
    if (e.target.id === 'catalogConsent') {
        if (e.target.checked) {
            try {
                localStorage.setItem(R14_PREF, 'yes');
            }
            catch (_a) {
                return;
            }
            r14Sync();
        }
        else
            r14Action('r14-disable');
    }
    if (e.target.id === 'r14Group') {
        r14Group = e.target.value;
        r14Filter();
    }
});
// R26: manual local, autoría y aportes voluntarios. No se transmiten datos del perfil.
const R26_AUTHOR = 'Desarrollado por Servicios Alejandro Silva Eirl';
const R26_LINKS = Object.freeze({ whatsapp: 'https://wa.me/56968613559', email: 'mailto:serviciosinformaticosas@gmail.com', web: 'https://serviciosinformaticosas.cl/', aporte: 'https://wa.me/56968613559?text=Hola%2C%20quisiera%20hacer%20un%20aporte%20voluntario%20a%20Mi%20Mundo%20TEA.' });
const R26_MANUAL = [
    ['01 · Primeros pasos', "Registra una cuenta de cuidador o profesional con tu correo y contraseña. Verifica tu correo con el código de seis dígitos. El cuidador puede abrir el espacio infantil o su panel. Cambiar acceso cierra la sesión. El profesional entra con su propia cuenta y acepta las vinculaciones recibidas."],
    ['02 · Quiero decir', 'Toca una sola imagen para reproducir un mensaje completo. Elige una categoría, pasa de página si corresponde y utiliza Repetir o Detener. Puedes decir que no, pedir ayuda o una pausa. El niño no tiene que hablar ni acertar para utilizar el comunicador.'],
    ['03 · Comunicar', 'Selecciona las imágenes para construir una frase. Hablar reproduce el mensaje completo; Borrar quita la última palabra y Limpiar vacía la frase. Activa Voz automática si quieres escuchar cada palabra. Usa Buscar palabra, las categorías o Números para localizar tarjetas. Desplaza la zona de imágenes para ver más.'],
    ['04 · Aprender, números y letras', 'En Aprender elige una actividad de asociación, exploración, conteo o patrones. Toca y escucha las imágenes. Puedes repetir o saltar actividades sin castigos. En Mis números, recorre del 0 al 100; en Mis letras, toca una letra para escucharla.'],
    ['05 · Mi rutina e historias visuales', 'Elige una rutina y escucha o lee los pasos. Marca cada paso cuando esté terminado. Las historias visuales anticipan situaciones: usa Anterior, Escuchar y Siguiente para avanzar a tu ritmo. No es obligatorio completar las actividades.'],
    ['06 · Mis emociones y mi espacio tranquilo', 'Selecciona una emoción o una necesidad, incluso No sé. En Calma puedes elegir una pausa, una respiración guiada opcional o música. Pulsa Detener para terminar. Si el niño expresa dolor o malestar, consulta con su cuidador y, cuando corresponda, con un profesional.'],
    ['07 · Música y búsqueda de videos', 'En Mi espacio tranquilo, busca por nombre de canción o elige Piano, Música suave, Naturaleza o Canciones infantiles. Pulsa Reproducir. La melodía local funciona sin internet. YouTube requiere internet y configuración inicial por un adulto; puede mostrar anuncios y recomendaciones. Si aparece el código 101 o 150, el titular restringe la reproducción integrada: elige otra versión de la canción. En Windows usa INICIAR_WINDOWS.bat o la aplicación compilada; no abras el HTML portátil para reproducir YouTube.'],
    ['08 · Asistente virtual y pictogramas 3D', 'Pulsa el avatar para recibir instrucciones sobre el módulo. El asistente local responde a solicitudes previstas y ofrece accesos a actividades; no es un servicio de diagnóstico ni una IA conversacional ilimitada. Usa Detener para silenciar y la opción de imagen fija si prefieres menos movimiento. En Pictogramas 3D selecciona un objeto para girarlo y escuchar su explicación.'],
    ['09 · Perfiles y permisos', "El cuidador crea, renombra o selecciona perfiles locales. En Vinculaciones profesionales invita al profesional por su correo verificado, elige el perfil y un alias sin datos sensibles. El profesional acepta desde su cuenta. Puedes revocar el vínculo y compartir material no sensible. Las fotos y registros completos no se sincronizan. Eliminar un perfil borra sus datos locales; realiza una copia antes."],
    ['10 · Accesibilidad y voz', 'En Preferencias de accesibilidad elige tema, tamaño de texto e imágenes, tarjetas por página, modo sencillo, lectura de instrucciones, velocidad, tono y volumen. Activa Reducir animaciones para evitar movimiento innecesario. Pulsa Guardar preferencias. Prueba la voz masculina con Escuchar muestra; Los dos idiomas incluyen locuciones masculinas preparadas durante la compilación; los textos nuevos requieren una voz local compatible si no están en el banco.'],
    ['11 · Biblioteca de pictogramas y fotos', 'En Comunicador personalizado, usa Añadir imagen para agregar una foto o símbolo y su palabra o frase. Edita, elimina o selecciona el vocabulario visible. Abre Biblioteca de pictogramas, revisa y acepta las condiciones de uso, sincroniza el catálogo y pulsa Habilitar todos los pictogramas en el perfil. Después el niño encuentra la biblioteca en Comunicar. El índice y las imágenes guardadas pueden consultarse sin internet; las imágenes no descargadas requieren conexión. Los recursos externos conservan su atribución y licencia no comercial.'],
    ['12 · Configurar rutinas e historias', 'En el panel adulto, elige Crear o Editar en Rutinas o Historias visuales. Escribe un nombre y cada paso o escena en una línea, con un símbolo, una barra vertical y el texto. Guarda y verifica el resultado desde el acceso infantil. Puedes añadir fotos del entorno en el comunicador personalizado.'],
    ['13 · Configurar música', 'En el panel de padres, entra en Videos para mi espacio tranquilo. Habilita el reproductor para el perfil, agrega un enlace individual con su nombre o guarda resultados del catálogo. Para habilitar la búsqueda en línea, revisa la configuración del servicio de aplicaciones infantiles y confirma la opción correspondiente. No es necesario aprobar cada resultado de búsqueda. No se deben publicar claves privadas.'],
    ['14 · Registros, privacidad y respaldo', 'El panel muestra recuentos de frases reproducidas, rutinas finalizadas y actividades de los últimos siete días; no son una evaluación clínica. Exporta el informe CSV si lo necesitas. Desde Privacidad y respaldo exporta una copia JSON y guárdala en un lugar protegido; contiene información personal sin cifrar. Restaurar copia reemplaza datos conforme a la confirmación de la app. Los datos del perfil permanecen en el dispositivo. Evita compartir información sensible por WhatsApp o correo.'],
    ['15 · Sin conexión y solución de problemas', "El inicio de sesión y las vinculaciones requieren internet. Después de entrar, las actividades locales, el comunicador básico y el manual pueden utilizarse sin conexión. Los videos y las imágenes nuevas requieren internet. Si no hay voz, revisa volumen y preferencias. Guarda una copia antes de reinstalar. El contacto desde el espacio infantil requiere volver al acceso adulto. Los aportes son voluntarios."]
];
let r39ManualTopic = -1;
function r39ManualText(i) { const topics = r30Lang === 'en' ? R30_MANUAL_EN : R26_MANUAL; const [title, body] = topics[i]; return title.replace(/^\d+\s*·\s*/, '') + '. ' + body; }
function r39ManualState(status) {
    const en = r30Lang === 'en', active = r39ManualTopic;
    const terminal = ['end', 'error', 'sent', 'stop'].includes(status);
    document.querySelectorAll('[data-r39-read]').forEach(b => { const selected = Number(b.dataset.r39Read) === active; b.setAttribute('aria-pressed', String(selected && !terminal)); });
    document.querySelectorAll('[data-r39-stop]').forEach(b => b.disabled = terminal || Number(b.dataset.r39Stop) !== active);
    const label = $('#r39ManualStatus');
    if (label)
        label.textContent = ({ waiting: en ? 'Preparing voice…' : 'Preparando voz…', start: en ? 'Reading section…' : 'Leyendo apartado…', buffering: en ? 'Waiting for audio…' : 'Esperando audio…', pause: en ? 'Voice paused' : 'Voz en pausa', end: en ? 'Reading finished' : 'Lectura finalizada', error: en ? 'Voice unavailable. Check the device voice settings.' : 'Voz no disponible. Revisa la configuración de voz del equipo.', sent: en ? 'Sent to device voice' : 'Enviado a la voz del dispositivo', stop: en ? 'Reading stopped' : 'Lectura detenida' })[status] || '';
    if (terminal)
        r39ManualTopic = -1;
}
function r26Manual() { const en = r30Lang === 'en', topics = en ? R30_MANUAL_EN : R26_MANUAL; modal(en ? 'User and setup manual' : 'Manual de uso y configuración', `<div class="r26-manual" data-r30-preserve lang="${en ? 'en' : 'es'}"><p>${en ? 'Mi Mundo TEA guide' : 'Guía de Mi Mundo TEA'} · ${esc(VERSION)}. ${en ? 'Available offline.' : 'Disponible sin internet.'}</p><label for="r26ManualSearch">${en ? 'Search the manual' : 'Buscar en el manual'}</label><input id="r26ManualSearch" type="search" placeholder="${en ? 'E.g. voice, library, music, PIN' : 'Ej. voz, biblioteca, música, PIN'}" autocomplete="off"><p id="r39ManualStatus" role="status" aria-live="polite">${en ? 'Choose a section to read aloud.' : 'Elige un apartado para escucharlo.'}</p><p id="r26ManualCount" class="muted" role="status">${topics.length} ${en ? 'topics' : 'temas'}</p><div id="r26ManualTopics">${topics.map(([t, d], i) => `<details class="r26-topic" data-topic="${i}"><summary>${esc(t)}</summary><p>${esc(d)}</p><div class="r39-manual-actions"><button type="button" class="primary" data-r39-read="${i}" aria-pressed="false" aria-label="${esc((en ? 'Read aloud: ' : 'Escuchar: ') + t)}">🔊 ${en ? 'Read aloud' : 'Escuchar apartado'}</button><button type="button" class="outline" data-r39-stop="${i}" disabled>■ ${en ? 'Stop' : 'Detener'}</button></div></details>`).join('')}</div><p class="muted">${esc(R26_AUTHOR)}</p></div>`); }
document.addEventListener('click', e => {
    const b = e.target instanceof Element && e.target.closest('[data-r39-read],[data-r39-stop]');
    if (!b || !$('#modal').open || !b.closest('.r26-manual'))
        return;
    if (b.hasAttribute('data-r39-stop')) {
        if (guideSpeechTarget === 'manual')
            silence();
        return;
    }
    const i = Number(b.dataset.r39Read);
    if (!Number.isInteger(i) || i < 0 || i >= R26_MANUAL.length)
        return;
    silence();
    r39ManualTopic = i;
    guideSpeechTarget = 'manual';
    speak(r39ManualText(i), guideToken, Object.assign(Object.assign({}, P().settings), { voiceId: '' }));
});
document.addEventListener('toggle', e => {
    if (e.target.matches && e.target.matches('#r26ManualTopics details') && !e.target.open && r39ManualTopic === Number(e.target.dataset.topic) && guideSpeechTarget === 'manual')
        silence();
}, true);
function r26Contact() {
    if (!r28CanContact())
        return;
    modal('Contacto y aportes voluntarios', `<div class="r26-contact"><p><strong>${esc(R26_AUTHOR)}</strong></p><p>Mi Mundo TEA es un proyecto de apoyo a la comunicación y autonomía. Su uso no exige pagos. Si deseas colaborar de manera voluntaria con su mantenimiento y el desarrollo de nuevas herramientas, puedes contactar al desarrollador. No hay monto mínimo ni ventajas por aportar.</p><div class="r26-contact-grid"><button type="button" class="outline" data-r26-link="whatsapp"><strong>WhatsApp</strong><small>+56 9 6861 3559</small></button><button type="button" class="outline" data-r26-link="email"><strong>Correo electrónico</strong><small>serviciosinformaticosas@gmail.com</small></button><button type="button" class="outline" data-r26-link="web"><strong>Sitio web · conocer mi trabajo</strong><small>serviciosinformaticosas.cl</small></button><button type="button" class="primary" data-r26-link="aporte"><strong>Consultar por un aporte voluntario</strong><small>Abre WhatsApp, sin enviar automáticamente</small></button></div><p class="muted">Los enlaces abren servicios externos. No se envían datos del perfil ni se solicita información bancaria dentro de la app. Los aportes no conceden derechos sobre recursos de terceros.</p></div>`);
}
// R28: persistent visible contact, no adult mode required on the public access screen.
let r28ContactAuthorized = false;
function r28CanContact() { return adult || screen === 'access' || (r28ContactAuthorized && role === 'child' && $('#modal').open); }
function r27UpdatePosition() { const bottom = $('#bottom'); const offset = bottom && getComputedStyle(bottom).display !== 'none' ? Math.ceil(bottom.getBoundingClientRect().height) : 0; document.documentElement.style.setProperty('--r27-nav', offset + 'px'); }
function r27Mount() {
    const b = $('#r27Contact');
    if (!b)
        return;
    r28ContactAuthorized = false;
    b.hidden = false;
    b.classList.toggle('r27-child', role === 'child');
    b.querySelector('.r27-label').textContent = 'Contacto y aportes';
    b.setAttribute('aria-label', role === 'child' ? 'Contacto para adultos' : 'WhatsApp, contacto y aportes voluntarios');
    document.body.classList.add('r27-contact-visible');
    r27UpdatePosition();
}
function r27Open() {
    if (r28CanContact()) {
        r26Contact();
        return;
    }
    if (role !== 'child')
        return;
    if (r48Workspace()) {
        r51OpenGear();
        return;
    }
    if (!state.pin)
        return;
    modal('Contacto para adultos', `<p>Ingresa el PIN del padre o cuidador para abrir los enlaces de contacto.</p><form id="r28ContactForm" class="stack"><label>PIN<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" required autocomplete="off"></label><p id="r28ContactError" role="alert" class="muted"></p><button type="submit" class="primary">Ver datos de contacto</button></form>`);
}
window.addEventListener('resize', r27UpdatePosition);
document.addEventListener('click', e => {
    if (e.target.closest('#r27Contact'))
        r27Open();
});
document.addEventListener('submit', e => {
    if (e.target.id !== 'r28ContactForm')
        return;
    e.preventDefault();
    if (role !== 'child' || !state.pin || pinHash(new FormData(e.target).get('pin')) !== state.pin) {
        $('#r28ContactError').textContent = 'PIN incorrecto.';
        return;
    }
    r28ContactAuthorized = true;
    r26Contact();
});
document.addEventListener('close', e => {
    if (e.target.id === 'modal')
        r28ContactAuthorized = false;
}, true);
function r26Mount() {
    const main = $('#main');
    if (!main)
        return;
    if (r42Session && r42Session.user) {
        if (screen==='home'||(screen==='access'&&r52AccountPage==='home')||(screen==='adult'&&r52AdultPage==='home')) {
            const signature=document.createElement('footer');signature.className='r52-signature';signature.textContent=R26_AUTHOR+' · Mi Mundo TEA';main.append(signature);
        }
        return;
    }
    if (screen === 'access' || screen === 'home' || (screen === 'adult' && adult)) {
        const panel = document.createElement('section');
        panel.className = 'r26-help';
        panel.innerHTML = `<div><strong>${esc(R26_AUTHOR)}</strong><small>Mi Mundo TEA · Comunicación, aprendizaje y autonomía</small></div>${screen === 'home' ? '' : `<div class="r26-help-actions"><button type="button" class="outline" data-r26="manual">📖 Manual de uso y configuración</button><button type="button" class="outline" data-r26="contact">Contacto y aportes voluntarios</button></div><div class="r28-public-contact"><button type="button" data-r26-link="whatsapp">WhatsApp · +56 9 6861 3559</button><button type="button" data-r26-link="email">serviciosinformaticosas@gmail.com</button><button type="button" data-r26-link="web">serviciosinformaticosas.cl</button></div>`}`;
        if (screen === 'adult')
            main.prepend(panel);
        else
            main.append(panel);
    }
}
document.addEventListener('click', e => {
    var _a;
    const b = e.target.closest('button[data-r26],button[data-r26-link]');
    if (!b)
        return;
    const a = b.dataset.r26;
    if (a === 'manual' && (screen === 'access' || adult))
        r26Manual();
    else if (a === 'contact' && r28CanContact())
        r26Contact();
    else if (r28CanContact() && b.dataset.r26Link) {
        const k = b.dataset.r26Link, u = Object.prototype.hasOwnProperty.call(R26_LINKS, k) ? R26_LINKS[k] : '';
        if (!u)
            return;
        try {
            if (typeof ((_a = window.AndroidVoice) === null || _a === void 0 ? void 0 : _a.openContact) === 'function')
                window.AndroidVoice.openContact(k);
            else
                window.open(u, '_blank', 'noopener,noreferrer');
        }
        catch (_b) {
            toast('No se pudo abrir el enlace. Puedes copiar los datos de contacto.');
        }
    }
});
document.addEventListener('input', e => {
    if (e.target.id !== 'r26ManualSearch')
        return;
    const q = String(e.target.value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    let count = 0;
    document.querySelectorAll('#r26ManualTopics details').forEach(el => {
        const text = el.textContent.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        el.hidden = !!q && !text.includes(q);
        if (!el.hidden)
            count++;
        else if (guideSpeechTarget === 'manual' && r39ManualTopic === Number(el.dataset.topic))
            silence();
    });
    $('#r26ManualCount').textContent = count ? count + (r30Lang === 'en' ? ' topics' : ' temas') : (r30Lang === 'en' ? 'No matches. Try another word.' : 'No hay coincidencias. Prueba otra palabra.');
});
const VERSION = '1.0.13 R54', KEY = 'mimundo-tea-v1', $ = s => document.querySelector(s), esc = v => String(v !== null && v !== void 0 ? v : '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])), uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8), today = () => new Date().toLocaleDateString('en-CA'), clone = x => JSON.parse(JSON.stringify(x));
const groups = { 'Expresarme': '👤|Yo;💬|Quiero;🙅|No quiero;✅|Sí;❌|No;🤚|Ayuda;🔁|Otra vez;⏳|Esperar;🛑|Parar;🙋|Mi turno;👉|Eso;❓|No entiendo;👋|Hola;🙏|Gracias;🗣️|Escúchame;👍|Me gusta;👎|No me gusta;🆓|Elegir', 'Necesidades': '💧|Agua;🍽️|Tengo hambre;🚽|Baño;😴|Descansar;🧥|Tengo frío;☀️|Tengo calor;🩹|Me duele;🔇|Silencio;🫂|Un abrazo;🧍|Espacio;🎧|Audífonos;🪥|Lavar dientes;🧼|Lavar manos;🛁|Ducha;💊|Necesito a un adulto', 'Comida': '🍎|Manzana;🍌|Plátano;🍞|Pan;🥛|Leche;🍚|Arroz;🍗|Pollo;🥣|Sopa;🍝|Fideos;🥕|Zanahoria;🧃|Jugo;🥚|Huevo;🍓|Frutilla', 'Personas y lugares': '🏠|Casa;🏫|Colegio;👩|Mamá;👨|Papá;🧑|Cuidador;👩‍🏫|Profe;🧑‍⚕️|Profesional;🧒|Amigo;🛒|Tienda;🌳|Parque;🚌|Bus;🏥|Centro de salud', 'Actividades': '🎮|Jugar;📚|Leer;🎨|Dibujar;🎵|Música;🚶|Caminar;🧱|Construir;📺|Ver un video;⚽|Pelota;🧩|Rompecabezas;🛏️|Dormir;🎒|Preparar mochila', 'Emociones': '😊|Feliz;😢|Triste;😠|Enojado;😟|Preocupado;😨|Asustado;😌|Tranquilo;😵‍💫|Abrumado;😕|Confundido;😴|Cansado;🤔|No sé' };

// R53: curated offline visual vocabulary. Prior IDs remain stable.
const R53_VOCAB = [["Expresarme","Más","More","➕","./media/pictogramas-r53/8fef33129bdf.png"],["Expresarme","Menos","Less","➖","./media/pictogramas-r53/93efa117f2ac.png"],["Expresarme","Terminé","I am finished","🏁","./media/pictogramas-r53/ced6d25b2ea9.png"],["Expresarme","Muéstrame","Show me","👀","./media/pictogramas-r53/204ee80699c1.png"],["Expresarme","Repítelo","Repeat it","🔄","./media/pictogramas-r53/284eda1f6155.png"],["Expresarme","Por favor","Please","🙏","./media/pictogramas-r53/8beaec626d1b.png"],["Expresarme","Perdón","Sorry","😔","./media/pictogramas-r53/e0ee7626996e.png"],["Expresarme","Hasta luego","See you later","👋","./media/pictogramas-r53/1d0452e3d194.png"],["Expresarme","No me toques","Don't touch me","✋","./media/pictogramas-r53/8ed6be95defe.png"],["Necesidades","Necesito una pausa","I need a break","⏸️","./media/pictogramas-r53/01776da75a54.png"],["Necesidades","Necesito ayuda","I need help","🙋","./media/pictogramas-r53/1a6c71d5d75c.png"],["Necesidades","Tengo sed","I am thirsty","🥤","./media/pictogramas-r53/b3c36287e794.png"],["Necesidades","Tengo sueño","I am sleepy","😴","./media/pictogramas-r53/ea684c8a5948.png"],["Necesidades","Quiero estar solo","I want to be alone","🧍","./media/pictogramas-r53/08c9e2468f74.png"],["Necesidades","Quiero compañía","I want company","🫂","./media/pictogramas-r53/f2c2da38e535.png"],["Necesidades","Menos ruido","Less noise","🔉","./media/pictogramas-r53/306ed5120c06.png"],["Necesidades","Menos luz","Less light","🔅","./media/pictogramas-r53/19658533fb77.png"],["Necesidades","Necesito tiempo","I need time","⏳","./media/pictogramas-r53/08d2d5a8a022.png"],["Comida","Pera","Pear","🍐","./media/pictogramas-r53/b811c9362dc6.png"],["Comida","Naranja","Orange","🍊","./media/pictogramas-r53/87297a3ec022.png"],["Comida","Uvas","Grapes","🍇","./media/pictogramas-r53/1b5b252cdbcb.png"],["Comida","Sandía","Watermelon","🍉","./media/pictogramas-r53/7abe98f461e7.png"],["Comida","Durazno","Peach","🍑","./media/pictogramas-r53/14cb6e7b568c.png"],["Comida","Piña","Pineapple","🍍","./media/pictogramas-r53/1f0c608f8594.png"],["Comida","Tomate","Tomato","🍅","./media/pictogramas-r53/c85a24c00066.png"],["Comida","Palta","Avocado","🥑","./media/pictogramas-r53/4d87fafcb9b0.png"],["Comida","Papa","Potato","🥔","./media/pictogramas-r53/7f2761212289.png"],["Comida","Lechuga","Lettuce","🥬","./media/pictogramas-r53/cc1b5cf18d0c.png"],["Comida","Brócoli","Broccoli","🥦","./media/pictogramas-r53/fdb257c01467.png"],["Comida","Queso","Cheese","🧀","./media/pictogramas-r53/82c8ceb21a7d.png"],["Comida","Pescado","Fish","🐟","./media/pictogramas-r53/486681b31566.png"],["Comida","Carne","Meat","🥩","./media/pictogramas-r53/1f5d1996c873.png"],["Comida","Ensalada","Salad","🥗","./media/pictogramas-r53/80d8ad62acbe.png"],["Comida","Yogur","Yogurt","🥛","./media/pictogramas-r53/yogur.png"],["Comida","Galleta","Cookie","🍪","./media/pictogramas-r53/a12fa479d0e8.png"],["Comida","Helado","Ice cream","🍦","./media/pictogramas-r53/4ae06d613416.png"],["Comida","Sándwich","Sandwich","🥪","./media/pictogramas-r53/14e1785ac9c7.png"],["Comida","Cereal","Cereal","🥣","./media/pictogramas-r53/d8afb983bd87.png"],["Personas y lugares","Abuela","Grandma","👵","./media/pictogramas-r53/4f31c8023a57.png"],["Personas y lugares","Abuelo","Grandpa","👴","./media/pictogramas-r53/fe1422d69352.png"],["Personas y lugares","Hermana","Sister","👧","./media/pictogramas-r53/8fee5afa8d10.png"],["Personas y lugares","Hermano","Brother","👦","./media/pictogramas-r53/f6d0cf5c5c32.png"],["Personas y lugares","Dentista","Dentist","🦷","./media/pictogramas-r53/dentista.png"],["Personas y lugares","Biblioteca","Library","📚","./media/pictogramas-r53/cf2a963052c2.png"],["Personas y lugares","Playa","Beach","🏖️","./media/pictogramas-r53/2b4009a89ef7.png"],["Personas y lugares","Supermercado","Supermarket","🛒","./media/pictogramas-r53/009222903f3b.png"],["Personas y lugares","Farmacia","Pharmacy","🏥","./media/pictogramas-r53/farmacia.png"],["Personas y lugares","Hospital","Hospital","🏥","./media/pictogramas-r53/a8c80691f390.png"],["Personas y lugares","Cocina","Kitchen","🍳","./media/pictogramas-r53/adb779f981d3.png"],["Personas y lugares","Dormitorio","Bedroom","🛏️","./media/pictogramas-r53/840c98535195.png"],["Personas y lugares","Comedor","Dining room","🍽️","./media/pictogramas-r53/08569379ea79.png"],["Actividades","Cantar","Sing","🎤","./media/pictogramas-r53/37ed7c96b161.png"],["Actividades","Bailar","Dance","💃","./media/pictogramas-r53/8ca1ae5f12be.png"],["Actividades","Pintar","Paint","🎨","./media/pictogramas-r53/dbb0dbc0aaa2.png"],["Actividades","Correr","Run","🏃","./media/pictogramas-r53/dd505500a295.png"],["Actividades","Saltar","Jump","🤸","./media/pictogramas-r53/6bf24e70b8ab.png"],["Actividades","Nadar","Swim","🏊","./media/pictogramas-r53/b33d6cb9c1e7.png"],["Actividades","Bicicleta","Bicycle","🚲","./media/pictogramas-r53/26687195b6c9.png"],["Actividades","Hacer ejercicio","Exercise","🏃","./media/pictogramas-r53/dd505500a295.png"],["Actividades","Cocinar","Cook","🍳","./media/pictogramas-r53/adb779f981d3.png"],["Actividades","Regar plantas","Water plants","🪴","./media/pictogramas-r53/3e6bafde8e4a.png"],["Actividades","Armar bloques","Build blocks","🧱","./media/pictogramas-r53/905989c9fa50.png"],["Actividades","Escuchar un cuento","Listen to a story","📖","./media/pictogramas-r53/4cb948bc5d20.png"],["Actividades","Sacar fotos","Take photos","📷","./media/pictogramas-r53/6a8fe57e59ba.png"],["Actividades","Jugar con títeres","Play with puppets","🧸","./media/pictogramas-r53/0c89747d22f9.png"],["Emociones","Sorprendido","Surprised","😮","./media/pictogramas-r53/e96a869203b5.png"],["Emociones","Aburrido","Bored","😑","./media/pictogramas-r53/34a3a557f5e2.png"],["Emociones","Orgulloso","Proud","😊","./media/pictogramas-r53/08081c499cde.png"],["Emociones","Nervioso","Nervous","😬","./media/pictogramas-r53/84f9978af2ea.png"],["Emociones","Frustrado","Frustrated","😣","./media/pictogramas-r53/ccf3bd136b57.png"],["Emociones","Contento","Happy","😄","./media/pictogramas-r53/250304ed0859.png"],["Emociones","Incómodo","Uncomfortable","😖","./media/pictogramas-r53/85bf43cc1aca.png"],["Emociones","Entusiasmado","Excited","🤩","./media/pictogramas-r53/bdbfd7e5861b.png"],["Emociones","Tímido","Shy","😳","./media/pictogramas-r53/7781462f4207.png"],["Salud y cuerpo","Cabeza","Head","🙂","./media/pictogramas-r53/d06f1525f791.png"],["Salud y cuerpo","Ojos","Eyes","👀","./media/pictogramas-r53/204ee80699c1.png"],["Salud y cuerpo","Nariz","Nose","👃","./media/pictogramas-r53/094fcf559a1e.png"],["Salud y cuerpo","Boca","Mouth","👄","./media/pictogramas-r53/54a120ae2c2c.png"],["Salud y cuerpo","Dientes","Teeth","🦷","./media/pictogramas-r53/abf039c12e2f.png"],["Salud y cuerpo","Oreja","Ear","👂","./media/pictogramas-r53/cfd09ad64324.png"],["Salud y cuerpo","Brazo","Arm","💪","./media/pictogramas-r53/c5b4d4877f80.png"],["Salud y cuerpo","Mano","Hand","✋","./media/pictogramas-r53/8ed6be95defe.png"],["Salud y cuerpo","Pierna","Leg","🦵","./media/pictogramas-r53/ad1b51bdb68a.png"],["Salud y cuerpo","Pie","Foot","🦶","./media/pictogramas-r53/c7d62db3b90a.png"],["Salud y cuerpo","Guatita","Tummy","🫃","./media/pictogramas-r53/barriga.png"],["Salud y cuerpo","Fiebre","Fever","🤒","./media/pictogramas-r53/d0c34a2ad5d0.png"],["Salud y cuerpo","Tos","Cough","😷","./media/pictogramas-r53/bf2125f6891d.png"],["Salud y cuerpo","Mareo","Dizzy","😵‍💫","./media/pictogramas-r53/51272004bec6.png"],["Salud y cuerpo","Náuseas","Nausea","🤢","./media/pictogramas-r53/5899f9e38471.png"],["Salud y cuerpo","Herida","Injury","🩹","./media/pictogramas-r53/974371e40e85.png"],["Salud y cuerpo","Picazón","Itching","✋","./media/pictogramas-r53/picazon.png"],["Salud y cuerpo","Termómetro","Thermometer","🌡️","./media/pictogramas-r53/df1e1247d920.png"],["Higiene y ropa","Jabón","Soap","🧼","./media/pictogramas-r53/cd8a326f7f7d.png"],["Higiene y ropa","Toalla","Towel","🧻","./media/pictogramas-r53/toalla.png"],["Higiene y ropa","Papel higiénico","Toilet paper","🧻","./media/pictogramas-r53/e67a793dc97f.png"],["Higiene y ropa","Cepillo de dientes","Toothbrush","🪥","./media/pictogramas-r53/e874413a6d47.png"],["Higiene y ropa","Pasta dental","Toothpaste","🪥","./media/pictogramas-r53/pasta.png"],["Higiene y ropa","Peinarme","Comb my hair","🪮","./media/pictogramas-r53/711f80cfe84f.png"],["Higiene y ropa","Polera","T-shirt","👕","./media/pictogramas-r53/496155a44d9e.png"],["Higiene y ropa","Pantalón","Pants","👖","./media/pictogramas-r53/b233eecb1a85.png"],["Higiene y ropa","Calcetines","Socks","🧦","./media/pictogramas-r53/e0a299eb6952.png"],["Higiene y ropa","Zapatos","Shoes","👟","./media/pictogramas-r53/abd4b74f9576.png"],["Higiene y ropa","Chaqueta","Jacket","🧥","./media/pictogramas-r53/dca5bb7ea510.png"],["Higiene y ropa","Vestido","Dress","👗","./media/pictogramas-r53/3cce350d1423.png"],["Higiene y ropa","Gorro","Hat","🧢","./media/pictogramas-r53/3dc8d6ece031.png"],["Higiene y ropa","Guantes","Gloves","🧤","./media/pictogramas-r53/11323c74d608.png"],["Higiene y ropa","Bufanda","Scarf","🧣","./media/pictogramas-r53/9abb19ba81a4.png"],["Escuela y objetos","Cuaderno","Notebook","📓","./media/pictogramas-r53/1f30f34d0f21.png"],["Escuela y objetos","Lápiz","Pencil","✏️","./media/pictogramas-r53/dc31579458dd.png"],["Escuela y objetos","Goma de borrar","Eraser","✏️","./media/pictogramas-r53/goma.png"],["Escuela y objetos","Tijeras","Scissors","✂️","./media/pictogramas-r53/ed0abe3d02b7.png"],["Escuela y objetos","Regla","Ruler","📏","./media/pictogramas-r53/0637007dd210.png"],["Escuela y objetos","Libro","Book","📕","./media/pictogramas-r53/bca7b921822b.png"],["Escuela y objetos","Mochila","Backpack","🎒","./media/pictogramas-r53/b9e7fccc58b9.png"],["Escuela y objetos","Mesa","Table","🪑","./media/pictogramas-r53/mesa.png"],["Escuela y objetos","Silla","Chair","🪑","./media/pictogramas-r53/5d1e2ba4e4c4.png"],["Escuela y objetos","Computador","Computer","💻","./media/pictogramas-r53/60f0ce838e81.png"],["Escuela y objetos","Tablet","Tablet","📱","./media/pictogramas-r53/2566561f81db.png"],["Escuela y objetos","Reloj","Clock","🕒","./media/pictogramas-r53/1489afc464ef.png"],["Escuela y objetos","Recreo","Recess","🛝","./media/pictogramas-r53/d3e2237e165b.png"],["Escuela y objetos","Leer instrucciones","Read instructions","📄","./media/pictogramas-r53/8bec5de10eca.png"],["Animales","Perro","Dog","🐕","./media/pictogramas-r53/445ead5a34e3.png"],["Animales","Gato","Cat","🐈","./media/pictogramas-r53/65607de0a69a.png"],["Animales","Conejo","Rabbit","🐇","./media/pictogramas-r53/752e7e3dce8f.png"],["Animales","Caballo","Horse","🐎","./media/pictogramas-r53/c7a83d0e3254.png"],["Animales","Vaca","Cow","🐄","./media/pictogramas-r53/5cea88d1bd0d.png"],["Animales","Cerdo","Pig","🐖","./media/pictogramas-r53/88a2e12c9558.png"],["Animales","Oveja","Sheep","🐑","./media/pictogramas-r53/64624a6d0743.png"],["Animales","Gallina","Hen","🐔","./media/pictogramas-r53/cf242b71826d.png"],["Animales","Pato","Duck","🦆","./media/pictogramas-r53/d7a5c5e0d1d9.png"],["Animales","Pájaro","Bird","🐦","./media/pictogramas-r53/3842632e9dd7.png"],["Animales","Tortuga","Turtle","🐢","./media/pictogramas-r53/0fa5e17dd77b.png"],["Animales","Mariposa","Butterfly","🦋","./media/pictogramas-r53/13e92f89127c.png"],["Animales","Pez","Fish","🐠","./media/pictogramas-r53/ffd1b3bcf559.png"],["Animales","Delfín","Dolphin","🐬","./media/pictogramas-r53/6c75c961b16b.png"],["Transporte y clima","Auto","Car","🚗","./media/pictogramas-r53/3a3fbeedf9e3.png"],["Transporte y clima","Metro","Subway","🚇","./media/pictogramas-r53/2c12b1e991d9.png"],["Transporte y clima","Tren","Train","🚆","./media/pictogramas-r53/2dcb74782981.png"],["Transporte y clima","Avión","Airplane","✈️","./media/pictogramas-r53/185beb968bd1.png"],["Transporte y clima","Barco","Boat","⛵","./media/pictogramas-r53/31c70f82bb22.png"],["Transporte y clima","Ambulancia","Ambulance","🚑","./media/pictogramas-r53/fd48b5bf8a4a.png"],["Transporte y clima","Semáforo","Traffic light","🚦","./media/pictogramas-r53/34b8a886f470.png"],["Transporte y clima","Sol","Sun","☀️","./media/pictogramas-r53/41cd5656ea02.png"],["Transporte y clima","Lluvia","Rain","🌧️","./media/pictogramas-r53/3255a4cc14c4.png"],["Transporte y clima","Nubes","Clouds","☁️","./media/pictogramas-r53/f1b5db116315.png"],["Transporte y clima","Viento","Wind","💨","./media/pictogramas-r53/b779f0e5cbb3.png"],["Transporte y clima","Nieve","Snow","❄️","./media/pictogramas-r53/97677bc9e08a.png"],["Transporte y clima","Paraguas","Umbrella","☂️","./media/pictogramas-r53/bb2d5dcd78d0.png"]];
const R53_PICS = Object.create(null);
for(const [category,word,english,icon,picture] of R53_VOCAB){groups[category]=(groups[category]?groups[category]+';':'')+icon+'|'+word;R53_PICS[word]=picture;r30Dict.set(r30Norm(word),english);}
for(const [es,en] of [["Salud y cuerpo", "Health and body"], ["Higiene y ropa", "Hygiene and clothes"], ["Escuela y objetos", "School and objects"], ["Animales", "Animals"], ["Transporte y clima", "Transport and weather"], ["Categoría de palabras", "Word category"]]){r30Dict.set(r30Norm(es),en);}
const numberName = n => {
    const small = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
    if (!Number.isInteger(n) || n < 0 || n > 100)
        return '';
    if (n < 30)
        return small[n];
    if (n === 100)
        return 'cien';
    const tens = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
    return tens[Math.floor(n / 10)] + (n % 10 ? ' y ' + small[n % 10] : '');
};
groups['Números'] = Array.from({ length: 101 }, (_, n) => `${n}|${numberName(n)}`).join(';');
const alphabet = Array.from('ABCDEFGHIJKLMNÑOPQRSTUVWXYZ');
const letterNames = ['a', 'be', 'ce', 'de', 'e', 'efe', 'ge', 'hache', 'i', 'jota', 'ka', 'ele', 'eme', 'ene', 'eñe', 'o', 'pe', 'cu', 'erre', 'ese', 'te', 'u', 'uve', 'doble u', 'equis', 'ye', 'zeta'];
const colorIndex = n => Number(n) % 5;
const builtin = Object.entries(groups).flatMap(([cat, s]) => s.split(';').map((v, i) => { const [icon, word] = v.split('|'); return { id: cat + '-' + i, cat, icon, word }; }));
const routineDefaults = [{ id: 'morning', name: 'Mi mañana', steps: [['🛏️', 'Levantarme'], ['🚽', 'Ir al baño'], ['🪥', 'Lavar mis dientes'], ['👕', 'Vestirme'], ['🍞', 'Desayunar'], ['🎒', 'Preparar mi mochila']] }, { id: 'night', name: 'Antes de dormir', steps: [['🧸', 'Guardar mis cosas'], ['🛁', 'Bañarme'], ['🪥', 'Lavar mis dientes'], ['👕', 'Ponerme el pijama'], ['📖', 'Elegir un cuento'], ['🛏️', 'Ir a la cama']] }, { id: 'hands', name: 'Lavar mis manos', steps: [['🚰', 'Mojar mis manos'], ['🧼', 'Usar jabón'], ['🤲', 'Frotar mis manos'], ['💧', 'Enjuagar'], ['🧻', 'Secar mis manos']] }];
const storyDefaults = [{ id: 'doctor', name: 'Visitar al médico', steps: [['📅', 'Hoy iremos a una consulta.'], ['🏥', 'Llegaremos y quizá debamos esperar.'], ['🧑‍⚕️', 'Un profesional nos explicará qué hará.'], ['🤚', 'Puedo pedir una pausa o decir si algo me incomoda.'], ['🏠', 'Después podremos volver a casa.']] }, { id: 'school', name: 'Un cambio de actividad', steps: [['📚', 'Estoy haciendo una actividad.'], ['⏳', 'Me avisarán antes de cambiar.'], ['🧩', 'Puedo mirar qué viene después.'], ['🤚', 'Puedo pedir ayuda o más tiempo.'], ['🌿', 'Haré la siguiente actividad a mi ritmo.']] }, { id: 'shop', name: 'Ir a la tienda', steps: [['🛒', 'Iremos a comprar algunas cosas.'], ['🎧', 'Puedo llevar mis audífonos si quiero.'], ['📝', 'Miraremos la lista de compras.'], ['⏳', 'Quizá tengamos que esperar.'], ['🏠', 'Terminaremos y volveremos a casa.']] }];
function profile(name = 'Mi perfil') { return { id: uid(), name, custom: [], routines: clone(routineDefaults), stories: clone(storyDefaults), done: {}, events: [], settings: { theme: 'soft', imageSize: 'large', large: true, reduce: true, avatarMotion: true, rate: 0.95, pitch: 1, voiceVolume: 0.8, voiceStyle: 'warm', voiceId: '', tapSpeech: true, directSize: 6, assistSimple: true, assistVoice: false, scale: 1, hidden: [] } }; }
function fresh() { let p = profile(); return { version: 1, active: p.id, profiles: [p], pin: null }; }
// R42 account UI. Included before the application's first render.
const R42_ENDPOINT = 'https://script.google.com/macros/s/AKfycbzQz-afBxC93Zxz77t4phSrJHs7dskmr5rOFwSpZ1LjqNwbsuvwX-OSJuS94C21oRFh/exec'; // Set the deployed /exec URL here, then rebuild. No secrets in client.
const R51_SESSION_KEY = KEY + ':session:r51';
let r51Restoring = false;
let r52AccountPage='home', r52AdultPage='home', r52UsersReady=false, r52LinksReady=false, r52PageLoading=false, r52PageError='', r52LoadSerial=0;
function r52Reset(){r52AccountPage='home';r52AdultPage='home';r52UsersReady=false;r52LinksReady=false;r52PageLoading=false;r52PageError='';r52LoadSerial++;}
function r52NeedsData(){return r42Session && r42Session.user && screen==='access' && ((['users','messages'].includes(r52AccountPage)&&!r52UsersReady)||(r52AccountPage==='links'&&!r52LinksReady));}
function r52FetchPage(force=false){
 const session=r42Session, page=r52AccountPage;
 if(!session||!session.user||screen!=='access'||(!force&&!r52NeedsData()))return;
 if(!['users','messages','links'].includes(page))return;
 const serial=++r52LoadSerial; r52PageLoading=true;r52PageError='';
 render();
 r42Refresh().catch(e=>{if(serial===r52LoadSerial&&session===r42Session)r52PageError=r42Error(e.message);}).finally(()=>{if(serial!==r52LoadSerial||session!==r42Session)return;r52PageLoading=false;if(screen==='access'&&page===r52AccountPage)render();});
}
function r52OpenPage(page){
 if(!r42Session||!r42Session.user)return;
 const u=r42Session.user;if(['users','messages'].includes(page)&&u.role!=='admin')return;
 r52LoadSerial++;r52PageLoading=false;r52PageError='';r52AccountPage=page;
 if(role!==null){silence();save();role=null;adult=false;screen='access';resetSelection();}
 render();window.scrollTo(0,0);r52FetchPage();
}
function r52Card(label,desc,icon,attrs){return `<button type="button" class="r52-card" ${attrs}><span class="r52-icon" aria-hidden="true">${icon}</span><span class="r52-card-copy"><strong>${label}</strong><small>${desc}</small></span><span class="r52-chevron" aria-hidden="true">›</span></button>`;}
function r52PageHeader(title,back='account'){return `<div class="r52-page-head"><button type="button" class="outline r52-back" ${back==='adult'?'data-r52-adult="home"':'data-r52-page="home"'}>‹ ${r42T('Inicio','Home')}</button><h1>${title}</h1></div>`;}

let r42Session = null, r42Data = null, r42Mode = 'login', r42Email = '', r42Status = '', r42Busy = false, r42AdminUsers = [], r42Epoch = 0;
function r42T(es, en) { return r30Lang === 'en' ? en : es; }
function r42Url() { return R42_ENDPOINT; }
function r42Error(code) { return ({ AUTH: r42T('Sesión vencida. Ingresa nuevamente.', 'Session expired. Sign in again.'), LOGIN: r42T('Credenciales incorrectas o correo sin verificar.', 'Wrong credentials or unverified email.'), EXISTS: r42T('Ya existe este registro.', 'This record already exists.'), CODE: r42T('Código incorrecto, vencido o agotado.', 'Invalid, expired or exhausted code.'), RATE: r42T('Demasiados intentos. Intenta más tarde.', 'Too many attempts. Try later.'), PRO: r42T('El profesional debe tener una cuenta activa y verificada.', 'The professional needs an active, verified account.'), MAIL_QUOTA: r42T('Cuota de correo agotada.', 'Email quota exhausted.'), FORBIDDEN: r42T('Acceso no autorizado.', 'Access denied.'), SETUP: r42T('Servidor sin configurar.', 'Server not configured.'), NETWORK: r42T('No se pudo conectar. Si abres el HTML local, usa INICIAR_WEB.bat.', 'Could not connect. For local HTML, use INICIAR_WEB.bat.'), UPSTREAM: r42T('Google Apps Script no respondió. Comprueba la implementación y tu conexión.', 'Google Apps Script did not respond. Check deployment and connection.'), DEPLOY: r42T('Google devolvió una página o error de acceso. Comprueba que la aplicación web esté publicada para Cualquier persona.', 'Google returned a page or access error. Check that the web app is deployed for Anyone.'), TIMEOUT: r42T('El servidor tardó demasiado. Comprueba su estado antes de reenviar.', 'The server took too long. Check its status before resending.'), PASSWORD: r42T('Contraseña de 12 a 128 caracteres.', 'Password must contain 12 to 128 characters.'), CRYPTO: r42T('Se requiere un navegador seguro y actualizado.', 'A current, secure browser is required.') })[code] || r42T('No se pudo completar la operación. Revisa los datos y el servidor.', 'Could not complete the operation. Check data and server.'); }
function r42Proof(email, password) {
    return __awaiter(this, void 0, void 0, function* () {
        if (typeof password !== 'string' || password.length < 12 || password.length > 128)
            throw Error('PASSWORD');
        if (!window.crypto || !crypto.subtle || !window.TextEncoder)
            throw Error('CRYPTO');
        const enc = new TextEncoder(), key = yield crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
        const bits = yield crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('MiMundoTEA/R42/' + email.trim().toLowerCase()), iterations: 600000 }, key, 256);
        return Array.from(new Uint8Array(bits), x => x.toString(16).padStart(2, '0')).join('');
    });
}
function r42Api(action_1) {
    return __awaiter(this, arguments, void 0, function* (action, p = {}) {
        const url = r42Url();
        if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url))
            throw Error('SETUP');
        const requestSession = r42Session;
        const body = JSON.stringify(Object.assign(Object.assign({}, p), { action, token: requestSession ? requestSession.token : undefined, lang: r30Lang }));
        let data;
        if (location.origin === 'http://127.0.0.1:8765') {
            try {
                const response = yield fetch('/api/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, credentials: 'same-origin', cache: 'no-store' });
                data = yield response.json();
            }
            catch (e) {
                throw Error('NETWORK');
            }
        }
        else if (window.AndroidVoice && typeof window.AndroidVoice.accountRequest === 'function') {
            try {
                data = yield window.AndroidVoice.accountRequest(body);
            }
            catch (e) {
                throw Error('NETWORK');
            }
        }
        else {
            let response;
            const ctl = typeof AbortController === 'function' ? new AbortController() : null;
            const timer = ctl ? setTimeout(() => ctl.abort(), 45000) : null;
            try {
                response = yield fetch(url, Object.assign({ method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body, credentials: 'omit', redirect: 'follow', cache: 'no-store' }, (ctl ? { signal: ctl.signal } : {})));
            }
            catch (e) {
                throw Error(e && e.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK');
            }
            finally {
                if (timer)
                    clearTimeout(timer);
            }
            try {
                data = yield response.json();
            }
            catch (e) {
                throw Error('DEPLOY');
            }
        }
        if (!data || typeof data.ok !== 'boolean')
            throw Error('DEPLOY');
        if (!data.ok) {
            if (data.error === 'AUTH' && requestSession && requestSession === r42Session) {
                r42Lock(false);
                render();
            }
            throw Error(data.error || 'SERVER');
        }
        return data;
    });
}
function r42Lock(remote = true) {
    const old = r42Session;
    if (old && remote)
        r42Api('logout').catch(() => { });
    r51ClearSession();
    r52Reset();
    r42Epoch++;
    r42Session = null;
    r42Data = null;
    r42AdminUsers = [];
    r42Mode = 'login';
    r42Email = '';
    r42Status = '';
    state = fresh();
    role = null;
    adult = false;
    screen = 'access';
    pendingRole = null;
    previousProfile = null;
    resetSelection();
}
function r51ClearSession() { try {
    localStorage.removeItem(R51_SESSION_KEY);
}
catch (_) { } }
function r51StoredToken() { try {
    const token = localStorage.getItem(R51_SESSION_KEY);
    return /^[a-f0-9]{64}$/.test(token || '') ? token : null;
}
catch (_) {
    return null;
} }
function r51Remember() { if (r42Session)
    try {
        localStorage.setItem(R51_SESSION_KEY, r42Session.token);
    }
    catch (_) { } }
function r51ValidUser(u) { return !!u && typeof u.id === 'string' && u.status === 'active' && ['caregiver', 'professional', 'admin'].includes(u.role); }
function r51Landing() {
    if (!r42Session || !r51ValidUser(r42Session.user))
        return;
    r52Reset();
    role = r42Session.user.role === 'caregiver' ? 'child' : null;
    adult = false;
    screen = role === 'child' ? 'home' : 'access';
    pendingRole = null;
    previousProfile = null;
    resetSelection();
}
function r51Restore() {
    return __awaiter(this, void 0, void 0, function* () {
        const token = r51StoredToken();
        if (!token || r51Restoring || r42Session || r42Busy)
            return;
        r51Restoring = true;
        r42Status = r42T('Restaurando tu sesión…', 'Restoring your session…');
        render();
        const candidate = { token, user: null };
        r42Session = candidate;
        try {
            const d = yield r42Api('me');
            if (r42Session !== candidate || !r51ValidUser(d.user))
                throw Error('AUTH');
            candidate.user = d.user;
            r42Load(d.user);
            r51Landing();
            r42Status = '';
            r51Remember();

        }
        catch (e) {
            if (r42Session === candidate) {
                r42Session = null;
                r42Data = null;
                r42AdminUsers = [];
                role = null;
                adult = false;
                screen = 'access';
                state = fresh();
            }
            if (e.message === 'AUTH')
                r51ClearSession();
            r42Status = r42Error(e.message);
        }
        finally {
            r51Restoring = false;
            render();
        }
    });
}
function r48Workspace(user = r42Session === null || r42Session === void 0 ? void 0 : r42Session.user) { return !!user && ['caregiver', 'admin'].includes(user.role); }
function r48Admin() { return !!r42Session && !!r42Session.user && r42Session.user.role === 'admin'; }
function r42Load(user) {
    state = fresh();
    if (r48Workspace(user)) {
        try {
            const v = JSON.parse(localStorage.getItem(KEY + ':' + user.id));
            if (v && Array.isArray(v.profiles) && v.profiles.length)
                state = v;
        }
        catch (_a) { }
        delete state.professionalPin;
        delete state.professionalProfile;
        state.pin = null;
    }
}
function r42Save() {
    if (!r48Workspace())
        return true;
    try {
        localStorage.setItem(KEY + ':' + r42Session.user.id, JSON.stringify(state));
        return true;
    }
    catch (_a) {
        toast(r42T('No se pudo guardar el perfil local.', 'Could not save the local profile.'));
        return false;
    }
}
function r42Btn(label, action, id = '') { return `<button type="button" class="outline" data-r42-action="${action}" data-id="${esc(id)}">${label}</button>`; }
function r42Field(label, name, type = 'text', val = '', extra = '') { return `<label>${label}<input name="${name}" type="${type}" value="${esc(val)}" required ${extra}></label>`; }
function r42Form(action, inner, button) { return `<form class="stack r42-form" data-r42-form="${action}">${inner}<button class="primary" type="submit" ${r42Busy ? 'disabled' : ''}>${button}</button></form>`; }
function r42Role() { return `<label>${r42T('Tipo de cuenta', 'Account type')}<select name="role"><option value="caregiver">${r42T('Cuidador', 'Caregiver')}</option><option value="professional">${r42T('Profesional', 'Professional')}</option></select></label>`; }
function r42Auth() {
    const t = r42T, em = r42Field(t('Correo electrónico', 'Email'), 'email', 'email', r42Email, 'autocomplete="email" maxlength="160"'), pw = r42Field(t('Contraseña (mínimo 12 caracteres)', 'Password (at least 12 characters)'), 'password', 'password', '', 'minlength="12" maxlength="128" autocomplete="' + (r42Mode === 'login' ? 'current-password' : 'new-password') + '"'), code = r42Field(t('Código de 6 dígitos', '6-digit code'), 'code', 'text', '', 'inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"');
    let f = '';
    if (r42Mode === 'register')
        f = r42Form('register', r42Field(t('Nombre', 'Name'), 'name', 'text', '', 'maxlength="100"') + em + r42Role() + pw, t('Registrarme', 'Register'));
    else if (r42Mode === 'verify')
        f = `<p>${t('Si tu cuenta está pendiente (incluido el administrador), solicita un código por correo y después crea tu contraseña.', 'If your account is pending (including the administrator), request an email code and then set your password.')}</p>` + r42Form('resend', em, t('Enviar / reenviar código', 'Send / resend code')) + r42Form('verify', em + code + pw, t('Activar cuenta y contraseña', 'Activate account and password'));
    else if (r42Mode === 'reset')
        f = r42Form('resetStart', em, t('Enviar código', 'Send code')) + r42Form('resetFinish', em + code + pw, t('Cambiar contraseña', 'Change password'));
    else
        f = r42Form('login', em + pw, t('Ingresar', 'Sign in'));
    return `<section class="panel r42-panel r44-auth"><div class="r44-version">MI MUNDO TEA · R52</div><h1>${t('Acceso a Mi Mundo TEA', 'Sign in to Mi Mundo TEA')}</h1><p>${t('Para usar la aplicación, inicia sesión con tu propia cuenta o regístrate como cuidador o profesional.', 'To use the app, sign in with your own account or register as a caregiver or professional.')}</p><div class="r44-auth-tabs" role="group" aria-label="${t('Acceso o registro', 'Sign in or register')}"><button type="button" data-r42-action="login" aria-pressed="${r42Mode === 'login'}" class="${r42Mode === 'login' ? 'primary' : 'outline'}">${t('Iniciar sesión', 'Sign in')}</button><button type="button" data-r42-action="register" aria-pressed="${r42Mode === 'register'}" class="${r42Mode === 'register' ? 'primary' : 'outline'}">${t('Crear usuario', 'Create account')}</button></div><h2>${({ login: t('Iniciar sesión', 'Sign in'), register: t('Registro de cuidador o profesional', 'Caregiver or professional registration'), verify: t('Verificar correo electrónico', 'Verify email'), reset: t('Recuperar contraseña', 'Reset password') })[r42Mode]}</h2>${!r42Url() ? `<p role="alert">${t('Servidor sin configurar.', 'Server not configured.')}</p>` : ''}${f}<div class="actions r42-actions">${r42Btn(t('Activar cuenta / administrador', 'Activate account / administrator'), 'verify')}${r42Btn(t('Recuperar contraseña', 'Reset password'), 'reset')}</div></section>`;
}
function r42Links() { const t = r42T, u = r42Session.user, links = r42Data ? r42Data.links : []; return `<section class="panel r42-panel"><h2>${t('Vinculaciones profesionales', 'Professional links')}</h2>${u.role === 'caregiver' ? r42Form('invite', r42Field(t('Correo del profesional', 'Professional email'), 'email', 'email', '', 'maxlength="160"') + `<label>${t('Perfil infantil local', 'Local child profile')}<select name="profile">${state.profiles.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>` + r42Field(t('Alias compartido (sin datos sensibles)', 'Shared alias (no sensitive data)'), 'alias', 'text', '', 'maxlength="80"') + `<label class="check"><input type="checkbox" required name="consent">${t('Autorizo compartir el alias y vincular al profesional.', 'I authorize sharing the alias and linking this professional.')}</label>`, t('Invitar profesional', 'Invite professional')) : ''}${links.length ? links.map(l => `<article class="r42-item"><strong>${esc(l.alias)}</strong><p>${esc(l.other ? l.other.name + ' · ' + l.other.email : '—')}</p><p>${l.status === 'active' ? t('Vinculado', 'Linked') : t('Pendiente de aceptación', 'Awaiting acceptance')}</p><div class="actions r42-actions">${u.role === 'professional' && l.status === 'pending' ? r42Btn(t('Aceptar', 'Accept'), 'accept', l.id) : ''}${r42Btn(t('Revocar vínculo', 'Revoke link'), 'revoke', l.id)}</div>${l.status === 'active' && u.role === 'caregiver' ? r42Form('share', `<input type="hidden" name="id" value="${esc(l.id)}"><label>${t('Material compartido (opcional, sin información clínica, fotos ni datos identificativos)', 'Shared material (optional, no clinical or identifying data or photos)')}<textarea name="materials" maxlength="10000">${esc(l.materials || '')}</textarea></label>`, t('Guardar material compartido', 'Save shared material')) : ''}${l.status === 'active' && u.role === 'professional' ? `<h3>${t('Perfil autorizado · material compartido', 'Authorized profile · shared material')}</h3><p class="r42-material">${esc(l.materials || t('El cuidador aún no ha compartido material.', 'The caregiver has not shared material yet.'))}</p>` : ''}</article>`).join('') : `<p>${t('Sin vinculaciones.', 'No links.')}</p>`}</section>`; }
function r42Admin() { const t = r42T; return `<section id="r48-management" class="panel r42-panel"><h2>${t('Administración de usuarios', 'User administration')}</h2>${r42Form('adminCreate', r42Field(t('Nombre', 'Name'), 'name', 'text', '', 'maxlength="100"') + r42Field(t('Correo', 'Email'), 'email', 'email', '', 'maxlength="160"') + r42Role() + r42Field(t('Contraseña temporal', 'Temporary password'), 'password', 'password', '', 'minlength="12" maxlength="128" autocomplete="new-password"'), t('Crear usuario y enviar código', 'Create user and send code'))}${r42AdminUsers.map(u => `<article class="r42-item"><strong>${esc(u.email)}</strong><p>${esc(u.role)} · ${esc(u.status)}</p>${u.role !== 'admin' ? r42Form('adminEdit', `<input type="hidden" name="id" value="${esc(u.id)}">` + r42Field(t('Nombre', 'Name'), 'name', 'text', u.name, 'maxlength="100"') + `<label>${t('Estado', 'Status')}<select name="status">${['pending', 'active', 'disabled'].map(x => `<option value="${x}" ${x === u.status ? 'selected' : ''}>${x}</option>`).join('')}</select></label>`, t('Guardar cambios', 'Save changes')) + r42Btn(t('Eliminar cuenta', 'Delete account'), 'adminDelete', u.id) : ''}</article>`).join('')}</section><section class="panel r42-panel"><h2>${t('Enviar notificación', 'Send notification')}</h2><p>${t('Envía un aviso a una cuenta activa o a todas. Aparecerá en su campanita.', 'Send a notice to one active account or everyone. It will appear in their notification bell.')}</p>${r42Form('message', `<label>${t('Destinatario', 'Recipient')}<select name="to"><option value="all">${t('Todos los usuarios', 'All users')}</option>${r42AdminUsers.filter(u => u.status === 'active').map(u => `<option value="${esc(u.id)}">${esc(u.name)} · ${esc(u.email)}</option>`).join('')}</select></label><label>${t('Mensaje', 'Message')}<textarea required name="text" maxlength="2000"></textarea></label>`, t('Enviar', 'Send'))}</section>`; }
function r42LegacyForm() {
    try {
        if (localStorage.getItem(KEY + ':' + r42Session.user.id))
            return '';
        const old = JSON.parse(localStorage.getItem(KEY));
        if (!old || !old.pin)
            return '';
        return r42Form('migrate', r42Field(r42T('PIN antiguo de R41', 'Previous R41 PIN'), 'oldpin', 'password', '', 'inputmode="numeric" maxlength="8"'), r42T('Importar mis perfiles locales anteriores', 'Import my previous local profiles'));
    }
    catch (_a) {
        return '';
    }
}
function r42Migrate(pin) {
    if ((r42Session === null || r42Session === void 0 ? void 0 : r42Session.user.role) !== 'caregiver' || localStorage.getItem(KEY + ':' + r42Session.user.id))
        throw Error('FORBIDDEN');
    const old = JSON.parse(localStorage.getItem(KEY));
    if (!old || !old.pin || pinHash(pin) !== old.pin || !Array.isArray(old.profiles) || !old.profiles.length)
        throw Error('LOGIN');
    state = old;
    state.pin = null;
    delete state.professionalPin;
    delete state.professionalProfile;
    if (!r42Save())
        throw Error('SERVER');
}
function r42Account() {
 const t=r42T,u=r42Session.user, name=esc(u.name), roleLabel=({admin:t('Administrador','Administrator'),caregiver:t('Cuidador','Caregiver'),professional:t('Profesional','Professional')})[u.role];
 if(r52AccountPage==='home'){
 const cards=[];
 if(r48Workspace(u))cards.push(r52Card(t('Espacio infantil','Child space'),t('Comunicar, aprender y jugar','Communicate, learn and play'),'⌂','data-r42-action="child"'));
 if(r48Workspace(u))cards.push(r52Card(t('Panel del cuidador','Caregiver panel'),t('Perfiles y preferencias','Profiles and preferences'),'⚙','data-r42-action="parent"'));
 if(u.role==='admin'){
 cards.push(r52Card(t('Panel profesional','Professional panel'),t('Materiales y registros de uso','Materials and usage records'),'✚','data-r42-action="professional"'));
 cards.push(r52Card(t('Usuarios','Users'),t('Crear y administrar cuentas','Create and manage accounts'),'♙','data-r52-page="users"'));
 cards.push(r52Card(t('Enviar mensajes','Send messages'),t('Avisos individuales o masivos','Individual or general notices'),'✉','data-r52-page="messages"'));
 }else cards.push(r52Card(t('Vinculaciones','Professional links'),t('Gestionar materiales compartidos','Manage shared materials'),'↔','data-r52-page="links"'));
 return `<section class="r52-hero"><div class="r52-eyebrow">${roleLabel} · MI MUNDO TEA</div><h1>${t('Hola','Hello')}, ${name}</h1><p>${t('Elige un espacio para comenzar.','Choose a space to begin.')}</p></section><section class="r52-dashboard" aria-label="${t('Módulos','Modules')}">${cards.join('')}</section>`;
 }
 if(r52AccountPage==='account')return r52PageHeader(t('Mi cuenta','My account'))+`<section class="panel r42-panel"><h2>${name}</h2><p>${esc(u.email)} · ${roleLabel}</p>${u.role==='caregiver'?r42LegacyForm():''}<p>${t('Tu sesión se mantiene hasta que expire o decidas cerrarla.','Your session stays active until it expires or you sign out.')}</p></section>`;
 const title=r52AccountPage==='users'?t('Administrar usuarios','Manage users'):r52AccountPage==='messages'?t('Enviar notificación','Send notification'):t('Vinculaciones profesionales','Professional links');
 const header=r52PageHeader(title);
 if(r52PageLoading||r52NeedsData())return header+`<section class="panel r42-panel" role="status">${r52PageError?esc(r52PageError)+' '+r42Btn(t('Reintentar','Retry'),'refresh'):t('Cargando datos de este módulo…','Loading this module…')}</section>`;
 if(r52PageError)return header+`<section class="panel r42-panel" role="status">${esc(r52PageError)} ${r42Btn(t('Reintentar','Retry'),'refresh')}</section>`;
 if(r52AccountPage==='links')return header+r42Links();
 if(u.role!=='admin')return header;
 const tmp=document.createElement('template');tmp.innerHTML=r42Admin();
 const panel=tmp.content.children[r52AccountPage==='users'?0:1];
 if(r52AccountPage==='users'){
 const form=panel.querySelector('form');const create=document.createElement('details');create.className='r52-disclosure';create.innerHTML=`<summary>${t('Crear nuevo usuario','Create new user')}</summary>`;form.before(create);create.append(form);
 const entries=Array.from(panel.querySelectorAll('article.r42-item'));
 for(const entry of entries){const detail=document.createElement('details');detail.className='r52-disclosure r52-user';const summary=document.createElement('summary');summary.textContent=entry.querySelector('strong').textContent;detail.dataset.search=(entry.textContent+' '+(entry.querySelector('[name="name"]')?.value||'')).toLowerCase();entry.replaceWith(detail);detail.append(summary,entry);}
 const search=document.createElement('label');search.className='r52-search';search.innerHTML=`${t('Buscar usuario','Find user')}<input id="r52UserSearch" type="search" placeholder="${t('Correo o nombre','Email or name')}">`;create.after(search);
 }
 return header+panel.outerHTML;
}
function r42Access() { const logged=r42Session&&r42Session.user; return `<div data-r30-preserve class="r42-access r52-access"><div class="r42-top" ${logged&&!r42Status?'hidden':''}>${logged?'':'<button type="button" class="outline" data-r36-open>'+r42T('Ver bienvenida','See welcome')+'</button>'}<p id="r42status" role="status">${esc(r42Status)}</p></div>${r51Restoring?'<section class="panel r42-panel" role="status">'+r42T('Comprobando tu sesión guardada…','Checking your saved session…')+'</section>':logged?r42Account():r42Auth()+(r51StoredToken()?r42Btn(r42T('Reintentar sesión guardada','Retry saved session'),'restore'):'')}</div>`;}
function r42Refresh(){return __awaiter(this,void 0,void 0,function*(){
 const session=r42Session,page=r52AccountPage;if(!session||!session.user)return;
 if(session.user.role==='admin'&&['users','messages'].includes(page)){const x=yield r42Api('adminList');if(r42Session===session){r42AdminUsers=x.users;r52UsersReady=true;}}
 else if(page==='links'){const d=yield r42Api('dashboard');if(r42Session===session){r42Data=d;r52LinksReady=true;}}
 });}
function r42Run(fn) {
    return __awaiter(this, void 0, void 0, function* () {
        if (r42Busy)
            return;
        r42Busy = true;
        const epoch = r42Epoch;
        let b = document.querySelectorAll('.r42-access button,.r42-access input,.r42-access select,.r42-access textarea');
        b.forEach(x => x.disabled = true);
        const indicator=$('#r42status');if(indicator){indicator.parentElement.hidden=false;indicator.textContent=r42T('Conectando…','Connecting…');}
        try {
            yield fn();
        }
        catch (e) {
            if (epoch === r42Epoch || !r42Session)
                r42Status = r42Error(e.message);
        }
        finally {
            r42Busy = false;
            render();
        }
    });
}
function r42Install() {
    document.addEventListener('submit', e => {
        const f = e.target;
        if (!f.matches('[data-r42-form]'))
            return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const p = Object.fromEntries(new FormData(f));
        const a = f.dataset.r42Form;
        r42Run(() => __awaiter(this, void 0, void 0, function* () {
            if (a === 'migrate') {
                yield r42Api('me');
                r42Migrate(p.oldpin);
                r42Status = r42T('Perfiles importados en este dispositivo.', 'Profiles imported on this device.');
                return;
            }
            if (p.email) {
                p.email = p.email.trim().toLowerCase();
                r42Email = p.email;
            }
            if (p.password) {
                p.proof = yield r42Proof(p.email, p.password);
                delete p.password;
            }
            if (a === 'share' && !p.materials)
                p.materials = null;
            if (a === 'message' && p.to === 'all' && !confirm(r42T('¿Enviar esta notificación a todos los usuarios activos?', 'Send this notification to all active users?')))
                return;
            const d = yield r42Api(a, p);
            r42Status = a === 'message' ? r42T('Notificación enviada.', 'Notification sent.') : r42T('Operación realizada.', 'Operation completed.');
            if (a === 'login') {
                if (!d.user || d.user.status !== 'active' || !['caregiver', 'professional', 'admin'].includes(d.user.role) || !(/^[a-f0-9]{64}$/).test(d.token || ''))
                    throw Error('LOGIN');
                r42Session = { token: d.token, user: d.user };
                r42Epoch++;
                r51Remember();
                r42Load(d.user);
                r42Email = '';
                r51Landing();
                r42Status = '';

                if (r42Session && window.r51Splash)
                    setTimeout(() => { if (r42Session && r42Session.user)
                        window.r51Splash(true); }, 0);
            }
            else if (a === 'register' || a === 'resend') {
                r42Mode = 'verify';
                r42Status = r42T('Revisa tu correo para obtener el código.', 'Check your email for the code.');
            }
            else if (a === 'verify' || a === 'resetFinish') {
                r42Mode = 'login';
            }
            else if (a === 'resetStart') {
                r42Status = r42T('Si la cuenta existe, recibirás un código.', 'If the account exists, you will receive a code.');
            }
            else if (r42Session)
                yield r42Refresh();
        }));
    }, true);
    document.addEventListener('click', e => {
        var _a, _b;
        const b = e.target.closest('[data-r42-action]');
        if (!b)
            return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const a = b.dataset.r42Action;
        if (a === 'welcome') {
            (_a = document.querySelector('[data-r36-open]')) === null || _a === void 0 ? void 0 : _a.click();
            return;
        }
        if (['login', 'register', 'verify', 'reset'].includes(a)) {
            if (r42Session)
                return;
            r42Mode = a;
            r42Status = '';
            render();
            $('#main').scrollTop = 0;
            window.scrollTo(0, 0);
            return;
        }
        if (a === 'restore') {
            r51Restore();
            return;
        }
        if (a === 'logout') {
            exitAccess();
            return;
        }
        if (a === 'refresh') {
            r52FetchPage(true);
            return;
        }
        if (a === 'management' && r48Admin()) {
            (_b = document.querySelector('#r48-management')) === null || _b === void 0 ? void 0 : _b.scrollIntoView({ behavior: 'smooth', block: 'start' });
            return;
        }
        if (['parent','child','professional'].includes(a)) {
            if(!r48Workspace()||(a==='professional'&&!r48Admin()))return;
            r52LoadSerial++;r52PageLoading=false;r52AdultPage='home';
            role=a;adult=a!=='child';pendingRole=null;resetSelection();
            navigate(adult?'adult':'home');
            r44Check();
            return;
        }
        if (['accept', 'revoke', 'adminDelete'].includes(a)) {
            if (a !== 'accept' && !confirm(r42T('¿Confirmar esta acción?', 'Confirm this action?')))
                return;
            r42Run(() => __awaiter(this, void 0, void 0, function* () { yield r42Api(a, { id: b.dataset.id }); yield r42Refresh(); }));
        }
    }, true);
    // A caregiver panel or child session returns to the login screen (not an unlocked adult account).
    document.addEventListener('click', e => {
        const b = e.target.closest('[data-act="access-role"],[data-act="pin-change"],[data-act="professional-revoke"]');
        if (b) {
            e.preventDefault();
            e.stopImmediatePropagation();
        }
    }, true);
}
let state = fresh();
let role = null, pendingRole = null, previousProfile = null;
const roleNames = { child: 'Niño', parent: 'Padre / cuidador', professional: 'Profesional' };
let numberPage = 0, homeMore = false, routineAll = false, photoPage = 0;
let screen = 'access', cat = 'Todo', query = '', phrase = [], adult = false, selectedRoutine = null, selectedStory = null, storyIndex = 0, game = null, timer = { duration: 120, end: 0, left: 120, running: false }, breathing = false, breathStart = 0, noticeTimeout, formMode = null;
const P = () => state.profiles.find(p => p.id === state.active) || state.profiles[0];
function save() { return r42Save(); }
function toast(t) { const n = $('#notice'); n.textContent = t; n.classList.add('show'); clearTimeout(noticeTimeout); noticeTimeout = setTimeout(() => n.classList.remove('show'), 3300); }
function log(kind, value = '') { const p = P(); p.events.push({ kind, value, at: new Date().toISOString() }); p.events = p.events.slice(-1000); save(); }
const voiceStyles = { warm: { label: 'Cálida · infancia', rate: .95, pitch: 1, voiceVolume: .8 }, clear: { label: 'Cercana · edad escolar', rate: .95, pitch: 1.01, voiceVolume: .8 }, youth: { label: 'Natural · preadolescencia', rate: 1, pitch: 1, voiceVolume: .85 }, quiet: { label: 'Suave · menos estímulos', rate: .78, pitch: 1, voiceVolume: .55 }, custom: { label: 'Personalizada' } };
const voiceRates = [.65, .78, .85, .88, .95, 1, 1.15], voicePitches = [.8, .95, 1, 1.01, 1.04, 1.1, 1.2], voiceVolumes = [.4, .55, .65, .8, .85, 1];
function voiceSettings(s = {}) { const style = Object.prototype.hasOwnProperty.call(voiceStyles, s.voiceStyle) ? s.voiceStyle : 'warm'; const v = voiceStyles[style]; return { voiceStyle: style, voiceGender: 'male', voiceId: s.voiceGender === 'male' && typeof s.voiceId === 'string' ? s.voiceId.slice(0, 300) : '', rate: voiceRates.includes(s.rate) && s.voiceStyle ? s.rate : v.rate || .88, pitch: voicePitches.includes(s.pitch) && s.voiceStyle ? s.pitch : v.pitch || 1.04, voiceVolume: voiceVolumes.includes(s.voiceVolume) ? s.voiceVolume : v.voiceVolume || .8 }; }
for (const p of state.profiles) {
    if (!p.settings.voiceStyle && (p.settings.rate !== .85 || p.settings.pitch !== 1))
        p.settings.voiceStyle = 'custom';
    Object.assign(p.settings, voiceSettings(p.settings));
}
let nativeVoices = [], nativeLoading = false;
function maleVoice(v) { const g = String(v.gender || '').toLowerCase(); return g === 'male' || (!g || g === 'unknown' || g === 'notset') && /\b(male|masculin[oa]|hombre|jorge|diego|juan|pablo|carlos|raul|raúl|alvaro|álvaro|andres|andrés|javier|miguel|antonio|ricardo|rodrigo|mateo|alejandro|enrique|fernando|claude|davefx|gonzalo|felipe|pedro|david|mark|daniel|james|john|george|alex|fred|tom|oliver|matthew|brian|guy|ryan|aaron)\b/i.test(String(v.name || '')); }
function voiceRank(v) { const lang = String(v.lang || '').replace(/_/g, '-').toLowerCase(), name = String(v.name || ''); return (maleVoice(v) ? 1000 : 0) + (/natural|neural|premium|enhanced|mejorada|alta calidad/i.test(name) ? 100 : 0) + (Number(v.quality) || 0) / 10 + (lang === 'es-cl' ? 18 : lang === 'es-mx' ? 12 : lang === 'es-us' ? 10 : lang === 'es-es' ? 5 : 0) + (v.default ? 2 : 0); }
function browserVoices() { var _a; return (((_a = window.speechSynthesis) === null || _a === void 0 ? void 0 : _a.getVoices()) || []).filter(v => String(v.lang).toLowerCase().split(/[-_]/)[0] === r30Lang && v.localService === true && maleVoice(v)).sort((a, b) => voiceRank(b) - voiceRank(a)); }
function availableVoices() {
    var _a;
    const list = window.AndroidVoice ? nativeVoices.filter(v => String(v.lang).toLowerCase().split(/[-_]/)[0] === r30Lang) : browserVoices().map(v => ({ id: v.voiceURI, name: v.name, lang: v.lang, quality: 0, gender: v.gender || '' }));
    if (r31BankReady() && typeof ((_a = window.AndroidVoice) === null || _a === void 0 ? void 0 : _a.speakLocalized) !== 'function')
        list.unshift({ id: 'mimundo-web-' + r30Lang, name: r30Lang === 'en' ? 'Built-in male English neural voice' : 'Voz masculina latinoamericana integrada', lang: r30VoiceLang(), gender: 'male' });
    return list;
}
function voiceOptions(s) { const list = availableVoices(), id = voiceSettings(s).voiceId; return '<option value="" ' + (!id ? 'selected' : '') + '>Automática · voz masculina</option>' + list.map(v => `<option value="${esc(v.id)}" ${id === v.id ? 'selected' : ''}>${esc(v.name)} · ${esc(v.lang)}</option>`).join('') + (id && !list.some(v => v.id === id) ? `<option value="${esc(id)}" selected>Voz guardada (no disponible en este equipo)</option>` : ''); }
function refreshVoiceOptions() {
    const sel = $('#voiceChoice');
    if (!sel)
        return;
    const selected = sel.value;
    sel.innerHTML = voiceOptions(Object.assign(Object.assign({}, P().settings), { voiceGender: 'male', voiceId: selected }));
    const status = $('#voiceAvailability');
    if (status)
        status.textContent = r30Lang === 'en' ? (availableVoices().length ? `${availableVoices().length} male English voices available. Listen before saving.` : 'Built-in English speech is prepared when compiling; new text needs a compatible local voice.') : availableVoices().length ? `${availableVoices().length} voces locales en español disponibles. Escucha una muestra antes de guardar.` : 'No se detectó una voz masculina local en español. Instálala en los ajustes del equipo.';
}
function refreshNativeVoices() {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        if (nativeLoading || typeof ((_a = window.AndroidVoice) === null || _a === void 0 ? void 0 : _a.listVoices) !== 'function')
            return;
        nativeLoading = true;
        try {
            const raw = yield window.AndroidVoice.listVoices();
            const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
            if (Array.isArray(data))
                nativeVoices = data.filter(v => v && typeof v.id === 'string' && typeof v.name === 'string' && (/^(es|en)(?:[-_]|$)/i.test(v.lang)) && maleVoice(v)).sort((a, b) => voiceRank(b) - voiceRank(a));
            refreshVoiceOptions();
        }
        catch (_b) { }
        finally {
            nativeLoading = false;
        }
    });
}
window.mimundoVoicesReady = () => refreshNativeVoices();
(_b = (_a = window.speechSynthesis) === null || _a === void 0 ? void 0 : _a.addEventListener) === null || _b === void 0 ? void 0 : _b.call(_a, 'voiceschanged', refreshVoiceOptions);
function voiceFields(s) { const v = voiceSettings(s); return `<div class="voice-comfort"><h3>Voz cercana y tranquila</h3><p class="muted">${r30Text('Voz masculina en español e inglés. Las locuciones integradas se preparan durante la compilación. Para textos nuevos se utiliza una voz masculina local del idioma elegido, si está disponible.')}</p><label>Estilo de voz<select name="voiceStyle">${Object.entries(voiceStyles).map(([id, x]) => `<option value="${id}" ${v.voiceStyle === id ? 'selected' : ''}>${x.label}</option>`).join('')}</select></label><label>${r30Lang === 'en' ? 'Voice in English' : 'Voz en español'}<select id="voiceChoice" name="voiceId">${voiceOptions(v)}</select></label><small class="muted" id="voiceAvailability">${availableVoices().length ? 'Selecciona una voz y escucha la muestra.' : 'Se comprobarán las voces locales del equipo.'}</small><div class="formgrid"><label>Velocidad<select name="rate">${voiceRates.map(x => `<option value="${x}" ${v.rate === x ? 'selected' : ''}>${Math.round(x * 100)} %</option>`).join('')}</select></label><label>Tono<select name="pitch">${voicePitches.map(x => `<option value="${x}" ${v.pitch === x ? 'selected' : ''}>${Math.round(x * 100)} %</option>`).join('')}</select></label><label>Volumen de voz<select name="voiceVolume">${voiceVolumes.map(x => `<option value="${x}" ${v.voiceVolume === x ? 'selected' : ''}>${Math.round(x * 100)} %</option>`).join('')}</select></label></div><div class="actions">${btn('🔊 Escuchar muestra', 'test-voice', 'type="button"', 'outline')}${btn('Actualizar voces', 'refresh-voices', 'type="button"', 'outline')}${btn('■ Detener', 'silence', 'type="button"', 'outline')}</div></div>`; }
function readVoiceForm(f) { const d = new FormData(f); return voiceSettings({ voiceGender: 'male', voiceStyle: d.get('voiceStyle'), voiceId: d.get('voiceId'), rate: +d.get('rate'), pitch: +d.get('pitch'), voiceVolume: +d.get('voiceVolume') }); }
function speak(text, token = null, override = null, intro = '') {
    if (!text)
        return;
    if (token === null) {
        silence();
        guideSpeechTarget = $('#guideDialog').open ? 'guide' : 'voice';
        token = guideToken;
    }
    if (!r33Live(token))
        return;
    const s = voiceSettings(override || P().settings), lang = r30Lang;
    r33SpeechText = lang === 'en' && guideSpeechTarget !== 'manual' ? (intro === 'access' ? R34_ACCESS_EN : r30Text(text)) : text;
    r33Rate = s.rate;
    r33Mode = 'still';
    guideVoiceState(token, 'waiting');
    const native = window.AndroidVoice;
    if (intro && native && typeof native.speakIntro === 'function') {
        try {
            native.speakIntro(intro, r33SpeechText, s.rate, s.pitch, s.voiceVolume, String(token), lang);
            return;
        }
        catch (err) { /* Older or unavailable bridge: use the ordinary speech path. */ }
    }
    if (!r31Play(r33SpeechText, token, s))
        r33SpeakDevice(r33SpeechText, token, s, lang);
}
function silence() {
    guideStopState();
    r31Stop();
    r33Utterance = null;
    try {
        if (window.AndroidVoice && typeof window.AndroidVoice.stop === 'function')
            window.AndroidVoice.stop();
    }
    catch (err) { }
    try {
        if (window.speechSynthesis)
            window.speechSynthesis.cancel();
    }
    catch (err) { }
}
const nav = [['home', '⌂', 'Inicio'], ['direct', '🗣️', 'Quiero decir'], ['talk', '💬', 'Comunicar'], ['routine', '📅', 'Rutinas'], ['emotion', '😊', 'Emociones'], ['calm', '☾', 'Calma'], ['learn', '🧩', 'Aprender'], ['numbers', '🔢', 'Números'], ['letters', '🔤', 'Letras'], ['stories', '📖', 'Historias'], ['pictograms', '◈', 'Pictogramas 3D']];
const modules = [['direct', '🗣️', 'Quiero decir', 'Una imagen, una frase completa.', '#e3edff'], ['talk', '💬', 'Quiero comunicar', 'Expresa lo que necesitas o piensas.', '#e1eefb'], ['numbers', '🔢', 'Mis números (0–100)', 'Toca y escucha los números.', '#e0e9fb'], ['letters', '🔤', 'Mis letras (A–Z)', 'Escucha el abecedario.', '#fce8c8'], ['routine', '📅', 'Mi rutina', 'Un paso a la vez.', '#e3f0db'], ['emotion', '😊', 'Mis emociones', 'Cuéntame cómo te sientes.', '#fff0cf'], ['calm', '🌿', 'Mi espacio tranquilo', 'Descansa a tu manera.', '#dcefe9'], ['learn', '🧩', 'Aprender jugando', 'Actividades a tu ritmo.', '#eee5fa'], ['stories', '📖', 'Historias visuales', 'Conoce lo que puede pasar.', '#fce7dd'], ['pictograms', '◈', 'Pictogramas 3D', 'Gira, explora y escucha objetos.', '#dce8fa']];
const REAL_PHOTOS = ["./media/65a18ae6a6b3ee32764b.jpg", "./media/8c7b54c1628a4c6252ba.jpg", "./media/daf1db441654d52df87d.jpg", "./media/6e79b7cd37e62ab2a4f5.jpg", "./media/169a3d4f70a2f0c2ac3e.jpg", "./media/b50a166eeb95045455cf.jpg", "./media/3d211ca3145c6199317b.jpg", "./media/fa13951d5b3312383f39.jpg", "./media/1cb16440876b95680be1.jpg", "./media/d1c5b73ebb3bffd5dc8b.jpg", "./media/482fe5065068788e2fb2.jpg", "./media/2d3a6ede0d503950a264.jpg", "./media/60e84aec9a2b8eaa6bcb.jpg", "./media/8fcf4b9ec0ad37913c73.jpg", "./media/14de40aaa1cc5b6892ae.jpg", "./media/77b75a76ba5705b41cb2.jpg", "./media/58ce28113742b9913a5e.jpg", "./media/1bb29bd1ded931587425.jpg", "./media/35864fc292451a011f17.jpg", "./media/6f85660bde6d668269f8.jpg", "./media/0522586518f4090e8285.jpg", "./media/43a400696257eb013a0e.jpg", "./media/36573f6fb68e7dea3641.jpg", "./media/f54286303c7c65afa17b.jpg", "./media/49f7e49aa0221bb68577.jpg", "./media/626b6eecbd296ab6157c.jpg", "./media/63d4f113b64b3fa51294.jpg", "./media/ada9ee761b01a73d6390.jpg", "./media/8093c7d71d4f08641fb6.jpg", "./media/612ddaf0bdacf3c9be7b.jpg", "./media/910cdc8359824bb6d7a4.jpg", "./media/26070fc7a69ea655a777.jpg", "./media/dae3d6d35568990abad3.jpg", "./media/cd67528486ab102b0993.jpg", "./media/ab688f1cc483243a4055.jpg", "./media/12c15ac974e63bcabb7b.jpg", "./media/1fb1b5fed7c3f346589c.jpg", "./media/25db85b2e26fdff169f9.jpg", "./media/aedfad191f4aae0ee447.jpg", "./media/9f37649823455e341ccd.jpg", "./media/e511277c7be7ff1f9e58.jpg", "./media/e7a8bd3f5c42dcabac83.jpg", "./media/d84ec936729a39ec0ce0.jpg", "./media/46ef1bfb1f89fd1cfabd.jpg", "./media/8dc4b39f2ba4ecc08269.jpg", "./media/7ad2141e42bbccc96272.jpg", "./media/765427305a20d0c0df96.jpg", "./media/0986e84f64326cb5cc63.jpg", "./media/422a0267a213a5b51cf1.jpg", "./media/5ea264aeff6b07f2031a.jpg", "./media/29d68eb1538eee983549.jpg", "./media/224f502c6d355157e9c9.jpg", "./media/47e16f529ef1c4acb5b6.jpg", "./media/32737e981bec0a1fc24f.jpg", "./media/23e7a3864b92a183eb4a.jpg", "./media/7393cdd5f8f31bb713e7.jpg", "./media/401116e0a877312230ea.jpg", "./media/8008d5c6b0ffbbd64319.jpg", "./media/10095c58d33b9b92ee70.jpg", "./media/6e7984751fe733cc7799.jpg", "./media/e6cee13518e30b121acc.jpg", "./media/c71a7191eeca82bd00e5.jpg", "./media/6b310c6fdc94511636fb.jpg", "./media/422408b540fd2046c55f.jpg", "./media/368fa39bd2e69916fede.jpg", "./media/de04397f2f36122b447d.jpg", "./media/d1ac817cbb38c953a2d4.jpg", "./media/2dbf9e944a5662487edb.jpg", "./media/18fd97afe2b30927fd2e.jpg", "./media/38e1a27013d8dfb21058.jpg", "./media/ed23024446c4c3218dd5.jpg", "./media/a9bb619e215983d50f3a.jpg", "./media/2fefe4dec8dc9ee774ff.jpg", "./media/ed4ac179ffffc8f1c1ee.jpg", "./media/ea3c727f8188c79ed893.jpg", "./media/25ccc5eedf1dd3589c02.jpg", "./media/d63ba019eaba85d1595c.jpg", "./media/2d81f22163ac4ee7c157.jpg", "./media/660c1ef71d239a67edeb.jpg", "./media/7b167e484a719ab0109a.jpg", "./media/12d08bca6f839bc13978.jpg", "./media/fa60a20af2d68bc75900.jpg", "./media/c5e2b1f1fb33395971ad.jpg", "./media/ad34f1aa5f8132d4c0ae.jpg", "./media/5ddb5cfe2b6edfe751d6.jpg", "./media/e87cf2ded29b7c234235.jpg", "./media/27afa2a2c6ec52de28e9.jpg", "./media/62f493d79a99c597bdf6.jpg", "./media/79e68c9172c5916ad5a2.jpg", "./media/62e32c62dc270aeee6a5.jpg", "./media/082ae54935f457cb8bd9.jpg", "./media/900c2500798b5ee5fbcb.jpg", "./media/4125acd8f5be820a0df1.jpg", "./media/500afdc82cc6fdb62937.jpg", "./media/117ba8d39c123179a5f8.jpg", "./media/72414ccaf1b1bdfaed1b.jpg", "./media/da96d5b0948cd2a86209.jpg", "./media/198b8d5e0e8020d11870.jpg", "./media/eb2b72ee348f0e3cca58.jpg", "./media/f4b619a5e08eaa24f562.jpg", "./media/c93bff793df888bde395.jpg", "./media/a08ee71b20ccaae6ccdf.jpg", "./media/b87ab2dbfa578ab16fb9.jpg", "./media/6c6528bfdf135244b1c3.jpg", "./media/9b8631d20dd0b76a639a.jpg", "./media/100a2b4eb6513ebb74d8.jpg", "./media/d76528f3bfa814c7de27.jpg", "./media/5b51ec336ea63f7b2c91.jpg", "./media/e2fabe83c4bf024be9ce.jpg", "./media/631cd646c2b016d4d979.jpg", "./media/9cc096f2460696498c93.jpg", "./media/6ae81f60b43ce566ff20.jpg", "./media/0c377763c2365e5adca5.jpg", "./media/26073007344b742ece93.jpg", "./media/643c429a686987a08b1f.jpg", "./media/de66a523e0333118ed47.jpg", "./media/1446c51ca72e641677da.jpg", "./media/669b086b6e90f1da9288.jpg", "./media/58482f929cc8a552003e.jpg", "./media/0a678d0c86b71c66cd58.jpg", "./media/9c7509caaf3dd3b2b900.jpg", "./media/1e8e6c51c6de2fd14c6b.jpg", "./media/ef177a0c6b16acb7f4cb.jpg", "./media/5fe6eb4a26bc36aa340c.jpg", "./media/4a2b5e67aae9575e04a6.jpg", "./media/0494e10f09348f2491eb.jpg", "./media/01d09bbacb1a17bc16c2.jpg", "./media/7fe08b8680fd0a8c3c59.jpg", "./media/d4d375abade5382670d3.jpg", "./media/ee929213bccaea9fc710.jpg", "./media/657b186544bc513ded74.jpg", "./media/f67b779488f702bca14a.jpg", "./media/e29100516459f5574b1c.jpg", "./media/c1d5b05450fb6093b019.jpg", "./media/43e8eb3368783c299f79.jpg", "./media/9bbe0959497a1fcd8b8f.jpg", "./media/89ec0e71b57a066102f1.jpg", "./media/89e2aff0c6b01c2105ee.jpg", "./media/0e95c3bb38348e42ba79.jpg", "./media/df5b403285fa22a099e5.jpg", "./media/611e00b6cc9b248f8a8e.jpg", "./media/fa17bd2689b4e2dd8df9.jpg", "./media/f37a424b42cb5fbaeb12.jpg", "./media/b2f8bdeae4bef1e75540.jpg"];
const REAL_PHOTO_MAP = { "agua": 0, "leche": 1, "manzana": 2, "fruta": 2, "plátano": 3, "pan": 4, "arroz": 5, "pollo": 6, "sopa": 7, "otra comida": 7, "fideos": 8, "zanahoria": 9, "jugo": 10, "huevo": 11, "yo": 12, "quiero": 13, "no quiero": 14, "no tocar": 14, "sí": 15, "me gusta": 15, "no": 16, "ayuda": 17, "mi turno": 18, "esperar": 19, "tiempo": 19, "parar": 20, "pausa": 20, "levantar la mano": 21, "eso": 22, "no entiendo": 23, "hola": 24, "gracias": 25, "escúchame": 26, "no me gusta": 28, "otra vez": 29, "contar": 30, "¿qué?": 30, "¿dónde?": 31, "¿cuándo?": 32, "adiós": 33, "salir": 33, "compañía": 34, "más": 35, "feliz": 36, "alegría": 36, "bien": 36, "triste": 37, "tristeza": 37, "enojado": 38, "enojo": 38, "preocupado": 39, "preocupación": 39, "asustado": 40, "miedo": 40, "tranquilo": 41, "calma": 41, "abrumado": 42, "confundido": 43, "confusión": 43, "cansado": 44, "cansancio": 44, "no sé": 45, "entusiasmo": 46, "molestia": 47, "tengo hambre": 48, "comida": 48, "baño": 49, "ir al baño": 49, "descanso": 50, "descansar": 50, "tengo frío": 51, "frío": 51, "tengo calor": 52, "calor": 52, "me duele": 53, "dolor": 53, "silencio": 54, "un abrazo": 55, "abrazo": 55, "espacio": 56, "audífonos": 57, "lavar dientes": 58, "lavar mis dientes": 58, "lavar manos": 59, "manos": 59, "lavar mis manos": 59, "jugar": 60, "leer": 61, "cuento": 61, "elegir un cuento": 61, "dibujar": 62, "música": 63, "caminar": 64, "pasear": 64, "construir": 65, "ver un video": 66, "pelota": 67, "rompecabezas": 68, "dormir": 69, "ir a la cama": 69, "mochila": 70, "ducha": 71, "bañarme": 71, "cabeza": 72, "dientes": 73, "oído": 74, "panza": 75, "mano": 76, "pie": 77, "enfermedad": 78, "mal": 78, "náuseas": 79, "herida": 80, "luz": 81, "normal": 82, "casa": 84, "colegio": 85, "mamá": 86, "papá": 87, "cuidador": 88, "necesito a un adulto": 88, "profe": 89, "profesor": 89, "profesional": 90, "médico": 90, "amigo": 91, "amigos": 91, "tienda": 92, "parque": 93, "bus": 94, "centro de salud": 95, "levantarme": 96, "vestirme": 97, "ropa": 97, "desayunar": 98, "preparar mochila": 99, "preparar mi mochila": 99, "guardar mis cosas": 100, "ponerme el pijama": 101, "mojar mis manos": 104, "enjuagar": 104, "usar jabón": 105, "frotar mis manos": 106, "secar mis manos": 107, "frutilla": 108, "perro": 109, "auto": 110, "sol": 111, "gato": 112, "pez": 113, "árbol": 114, "luna": 115, "estrella": 116, "azul": 117, "verde": 118, "cepillo de dientes": 119, "abuela": 120, "abuelo": 121, "estudiante": 122, "juguete": 123, "mi objeto": 123, "lugar tranquilo": 124, "tablet": 126, "lista de compras": 128, "visitar al médico": 129, "esperar consulta": 130, "aprender": 131, "asociar": 133, "pedir ayuda": 134, "manualidades": 135, "comprar": 136, "pagar": 137, "ir al colegio": 138, "despedirse": 139, "números": 140, "letras": 141, "explorar": 142, "patrones": 143, "elegir": 29 };
const LEARN_PHOTO_WORDS = ["Manzana", "Perro", "Auto", "Sol", "Casa", "Gato", "Plátano", "Pelota", "Pez", "Árbol", "Agua", "Leche", "Pan", "Arroz", "Pollo", "Sopa", "Fideos", "Zanahoria", "Jugo", "Huevo", "Frutilla", "Mochila", "Juguete", "Cepillo de dientes", "Audífonos", "Tablet", "Bus", "Colegio", "Parque", "Luna", "Estrella", "Azul", "Verde"];
function realPhoto(word) { const i = REAL_PHOTO_MAP[String(word || '').trim().toLowerCase()]; return Number.isInteger(i) ? REAL_PHOTOS[i] : ''; }
const btn = (label, act, extra = '', cls = '') => `<button class="${cls}" data-act="${act}" ${extra}>${label}</button>`, go = (label, target, cls = '') => `<button class="${cls}" data-go="${target}">${label}</button>`, heading = (tag, title, desc = '') => `<div class="eyebrow">${tag}</div><h1>${title}</h1>${desc ? `<p>${desc}</p>` : ''}`, image = item => {
    var _a;
    if (((_a = item.id) === null || _a === void 0 ? void 0 : _a.startsWith('library-')) && r17Enabled())
        return r17Image(item);
    const auto = r14Photo(item.word);
    const src = item.photo && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(item.photo) ? item.photo : ((auto === null || auto === void 0 ? void 0 : auto.photo) || realPhoto(item.word) || R53_PICS[item.word]);
    return src ? `<img alt="" src="${esc(src)}" loading="lazy" decoding="async">${(item.catalogId || (!item.photo && auto)) ? `<small class="catalog-attribution" title="${esc(CATALOG_CREDIT)}">Sergio Palao · ARASAAC · CC BY-NC-SA</small>` : ''}` : `<span class="emoji" aria-hidden="true">${esc(item.icon || '✳')}</span>`;
};
const imageSizes = [['normal', 'Normal'], ['large', 'Grande'], ['xl', 'Extra grande']];
const imageSize = s => imageSizes.some(([v]) => v === s.imageSize) ? s.imageSize : (s.large ? 'xl' : 'large');
const sizeOptions = s => imageSizes.map(([v, t]) => `<option value="${v}" ${imageSize(s) === v ? 'selected' : ''}>${t}</option>`).join('');
function applySettings() { let s = P().settings; document.body.dataset.imageSize = imageSize(s); document.body.className = [s.theme === 'dark' ? 'dark' : s.theme === 'contrast' ? 'contrast' : s.theme === 'neutral' ? 'neutral' : 'color-tea', imageSize(s) !== 'normal' ? 'large' : '', s.reduce ? 'reduce' : '', screen === 'talk' && role === 'child' ? 'talk-mode' : ''].join(' '); document.documentElement.style.setProperty('--scale', s.scale || 1); $('#profileBadge').textContent = P().name; }
function exitAccess() {
    if ($('#guideDialog').open)
        closeGuide();
    if ($('#modal').open)
        closeModal();
    if (role === 'professional' && previousProfile && state.profiles.some(p => p.id === previousProfile))
        state.active = previousProfile;
    previousProfile = null;
    pendingRole = null;
    role = null;
    adult = false;
    screen = 'access';
    breathing = false;
    timer = { duration: 120, end: 0, left: 120, running: false };
    resetSelection();
    save();
    r42Lock();
    render();
    window.scrollTo(0, 0);
}
function r51AccountView() {
    if (!r42Session || !r42Session.user)
        return;
    if ($('#guideDialog').open)
        closeGuide();
    if ($('#modal').open)
        closeModal();
    silence();
    save();
    role = null;
    adult = false;
    screen = 'access';
    pendingRole = null;
    previousProfile = null;
    breathing = false;
    resetSelection();
    r52OpenPage('home');
}
function r48Return() {
    if (!r42Session || !r42Session.user)
        return;
    if (role === 'parent' && r42Session.user.role === 'caregiver') {
        enterChild();
        return;
    }
    r51AccountView();
}
function enterChild() {
    if (!r48Workspace())
        return;
    role = 'child';
    adult = false;
    pendingRole = null;
    resetSelection();
    navigate('home');
}
function navigate(to) {
    if (to !== 'access' && !r48Workspace())
        return;
    if ($('#guideDialog').open)
        closeGuide();
    if (to === 'access') {
        r48Return();
        return;
    }
    if (!role)
        return;
    if (to === 'adult' && !adult)
        return;
    if (adult && to !== 'adult')
        return;
    if (!adult && to === 'adult')
        return;
    if (screen === to && to === 'talk')
        return;
    captureTalkPosition();
    if (screen === 'calm' && to !== 'calm')
        breathing = false;
    if (screen !== to)
        silence();
    screen = to;
    render();
    if (to !== 'talk')
        window.scrollTo(0, 0);
    $('#main').focus({ preventScroll: true });
    autoAssist();
}
const menuIcons = { home: '<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-6h6v6"/>', direct: '<path d="M20 11a8 8 0 0 1-8 8H4l2-4a8 8 0 1 1 14-4Z"/><path d="M10 8v6m4-4v2"/>', talk: '<path d="M4 4h16v13H9l-5 4z"/><path d="M8 9h8m-8 4h5"/>', numbers: '<path d="M9 3 6 21M18 3l-3 18M3 9h18M2 15h18"/>', letters: '<path d="m3 20 7-16 7 16M6 14h8m4-4h4m-2 0v10"/>', routine: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5"/>', emotion: '<circle cx="12" cy="12" r="9"/><path d="M8 10h.01m8 0h.01M8 14q4 5 8 0"/>', calm: '<path d="M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z"/><path d="M17 3v4m-2-2h4"/>', learn: '<path d="m3 9 9-5 9 5-9 5zM6 11v6q6 5 12 0v-6m3-2v7"/>', stories: '<path d="M12 6Q7 3 3 5v14q5-2 9 1 4-3 9-1V5q-4-2-9 1Zm0 0v14"/>', child: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>', parent: '<circle cx="8" cy="7" r="3"/><circle cx="17" cy="9" r="3"/><path d="M2 20v-2a6 6 0 0 1 12 0v2m2-5a5 5 0 0 1 6 5"/>', professional: '<rect x="3" y="7" width="18" height="14" rx="3"/><path d="M8 7V4h8v3M12 11v6m-3-3h6"/>' };
function menuIcon(id) {
    if (id === 'pictograms')
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 2 22 7.5v9L12 22 2 16.5v-9Z M2 7.5l10 5.5 10-5.5 M12 13v9"/></svg>';
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${menuIcons[id] || menuIcons.home}</svg>`;
}
function accessView() { return r42Access(); }
function render() {
    if (!r48Workspace()) {
        role = null;
        adult = false;
        screen = 'access';
    }
    if (!role) {
        adult = false;
        screen = 'access';
    }
    document.body.classList.toggle('r44-locked', !r42Session);
    r18Stop();
    if (r18Req)
        r18Req.abort();
    r19Remote = [];
    r19Profile = '';
    captureTalkPosition();
    applySettings();
    mountHeaderAvatar();
    document.body.classList.toggle('r44-locked', !r42Session || !r42Session.user);
    document.body.classList.toggle('r51-signed', !!r42Session && !!r42Session.user);
    document.body.classList.toggle('r51-account-mode', !!r42Session && !!r42Session.user && screen === 'access');
    document.body.classList.toggle('home-mode', screen === 'home');
    document.body.classList.toggle('access-mode', !role);
    document.body.classList.toggle('adult-mode', adult);
    $('#roleBadge').textContent = role ? (r48Admin() ? r42T('Administrador', 'Administrator') + ' · ' + roleNames[role] : roleNames[role]) : '';
    $('#brandSubtitle').textContent = role ? roleNames[role] : r42Session && r42Session.user ? ({ admin: r42T('Administrador', 'Administrator'), professional: r42T('Profesional', 'Professional'), caregiver: r42T('Cuidador', 'Caregiver') })[r42Session.user.role] : 'Mi mundo, mi manera';
    $('#profileBadge').hidden = !role;
    $('#switchAccess').hidden = !role;
    r51GearSync();
    $('#switchAccess').setAttribute('aria-label', r48Admin() ? r42T('Volver al panel administrador', 'Return to admin dashboard') : r42T('Cambiar acceso', 'Switch access'));
    $('#switchAccess').title = $('#switchAccess').getAttribute('aria-label');
    $('#calmAccess').hidden = role !== 'child';
    $('#sidebar').innerHTML = role ? '<div class="navlabel">MI ESPACIO</div>' + nav.map(([id, ico, t]) => `<button data-go="${id}" class="${screen === id ? 'active' : ''}" ${screen === id ? 'aria-current="page"' : ''}><span aria-hidden="true">${menuIcon(id)}</span><span>${t}</span></button>`).join('') + '<div class="navlabel" style="margin-top:28px">MI MUNDO · ' + VERSION + '</div>' : '';
    $('#bottom').innerHTML = role ? nav.filter(x => ['home', 'talk', 'routine', 'learn'].includes(x[0])).map(([id, ico, t]) => `<button data-go="${id}" class="${screen === id ? 'active' : ''}" ${screen === id ? 'aria-current="page"' : ''}><span aria-hidden="true">${menuIcon(id)}</span><span>${t}</span></button>`).join('') : '';
    const views = { access: accessView, home, talk, direct: directView, routine, emotion, calm, learn, numbers, letters, stories, pictograms: r12Pictograms, adult: adultView };
    $('#main').innerHTML = (views[screen] || accessView)();
    r26Mount();
    r27Mount();
    if (role === 'professional' && screen === 'adult') {
        for (const el of document.querySelectorAll('[data-parent-only]'))
            el.remove();
    }
    if (screen === 'adult' && $('#settingsForm')) {
        refreshVoiceOptions();
        refreshNativeVoices();
    }
    if (screen === 'calm')
        updateClock();
    if (role === 'child')
        mountAssist();
    if (screen === 'talk' && role === 'child') {
        observeTalkLayout();
        restoreTalkPosition();
        r17Hydrate();
    }
    else {
        disconnectTalkLayout();
        renderedTalkKey = null;
        $('#main').scrollTop = 0;
    }
    if (typeof window.r50Sync === 'function')
        window.r50Sync();
}
function home() { const featured = ['talk', 'learn', 'emotion', 'routine', 'calm', 'direct']; return `<section class="r18-home"><div class="r18-welcome"><img class="r18-logo" src="${R18_LOGO}" alt="Mi Mundo TEA"><div><span class="r18-eyebrow">MI MUNDO, MI MANERA</span><h1>${P().name === 'Mi perfil' ? '¡Hola!' : `¡Hola, ${esc(P().name)}!`}</h1><p>Un espacio para comunicarte, aprender y sentirte bien.</p></div><button data-act="guide-open" class="r18-guide" aria-label="Abrir asistente virtual">${guideAvatar()}<span>Mi asistente</span></button></div><div class="r18-sectionhead"><h2>¿Qué te gustaría hacer hoy?</h2></div><div class="r18-home-grid">${[...featured, ...modules.map(m => m[0]).filter(id => !featured.includes(id))].map((id, i) => { const m = modules.find(m => m[0] === id); return `<button data-go="${id}" class="r18-tile r18-tone-${i % 6}"><span class="r18-tile-art">${r12HomeArt(id)}</span><strong>${esc(id === 'talk' ? 'Comunicar' : id === 'learn' ? 'Aprender' : m[2])}</strong><small>${esc(m[3])}</small></button>`; }).join('')}</div><div id="homeAssistSlot"></div></section>`; }
function allWords() { return [...builtin, ...P().custom].filter(x => !P().settings.hidden.includes(x.id)); }
function phraseMarkup() { return phrase.length ? phrase.map(w => `<span class="phraseitem">${image(w)}${esc(w.word)}</span>`).join('') : '<span class="phraseempty">Toca una imagen para comenzar.</span>'; }
function refreshPhrase() {
    const strip = $('.phrasepanel .phrase');
    if (!strip)
        return;
    strip.innerHTML = phraseMarkup();
    for (const a of ['say', 'back', 'clear']) {
        $(`.phrasepanel [data-act="${a}"]`).disabled = !phrase.length;
    }
    strip.scrollLeft = strip.scrollWidth;
}
function talk() {
    let cats = ['Todo', ...Object.keys(groups).filter(c => c !== 'Números'), 'Mis imágenes', ...(r17Enabled() ? [R17_CAT] : [])];
    if (cat === R17_CAT && !r17Enabled())
        cat = 'Todo';
    let words = allWords().filter(w => (cat === 'Todo' || w.cat === cat) && ((w.word.toLowerCase().includes(query.toLowerCase()) || r30Text(w.word).toLowerCase().includes(query.toLowerCase())) || (w.cat === 'Números' && w.icon.includes(query.trim()))));
    return `<div class="talk-dock"><div class="talk-heading">${heading('COMUNICACIÓN', 'Mi voz', 'Elige palabras. Puedes hablar, pedir ayuda o decir que no.')}${go('🗣️ Una imagen, una frase', 'direct', 'outline direct-link')}</div><div class="panel phrasepanel"><label class="voice-toggle"><input id="tapSpeechToggle" type="checkbox" ${P().settings.tapSpeech ? 'checked' : ''}><span><strong>🔊 Voz automática</strong><small>Escucha cada palabra sin presionar Hablar.</small></span></label><div class="sectionhead"><h2>Mi frase</h2><div class="phrase-shortcuts">${btn(cat === 'Números' ? '💬 Palabras' : '123 Números', 'category', `data-id="${cat === 'Números' ? 'Todo' : 'Números'}" aria-label="${cat === 'Números' ? 'Volver a las palabras' : 'Ver números del 0 al 100'}"`, 'small number-shortcut')}${btn('■ Detener', 'silence', '', 'small outline')}</div></div><div class="phrase" tabindex="0" role="region" aria-label="Palabras de mi frase" aria-live="polite">${phraseMarkup()}</div><div class="actions">${btn('▶ Hablar', 'say', phrase.length ? '' : 'disabled', 'primary')}${btn('⌫ Borrar', 'back', phrase.length ? '' : 'disabled', 'outline')}${btn('Limpiar', 'clear', phrase.length ? '' : 'disabled', 'outline')}</div></div></div><div class="talk-scroll" role="region" aria-label="Imágenes del comunicador" tabindex="0"><div class="formgrid board-tools"><label>Buscar palabra<input id="wordSearch" type="search" placeholder="${cat === 'Números' ? 'Ej. 25' : 'Ej. agua'}" value="${esc(query)}"></label><label>Tamaño de imágenes<select id="childImageSize">${sizeOptions(P().settings)}</select></label></div><label class="r53-category" ${cat === 'Números' ? 'hidden' : ''}>Categoría de palabras<select id="r53Category">${cats.map(c=>`<option value="${esc(c)}" ${cat===c?'selected':''}>${esc(c)}</option>`).join('')}</select></label><div class="chips r53-chips" ${cat === 'Números' ? 'hidden' : ''}>${cats.map(c => btn(esc(c), 'category', `data-id="${esc(c)}" aria-pressed="${cat === c}"`, cat === c ? 'active' : '')).join('')}</div>${cat === 'Números' ? '<h2 class="number-heading">Números del 0 al 100</h2>' : ''}${cat === R17_CAT ? r17Tools() : ''}<div id="wordBoard" class="${cat === R17_CAT ? 'r17-board' : 'board'}">${cat === R17_CAT ? r17Board() : wordTiles(words)}</div></div>`;
}
function wordTiles(words) { return words.length ? words.map(w => `<button class="pic ${w.cat === 'Números' ? 'numbercard' : ''}" ${w.cat === 'Números' ? `data-tone="${colorIndex(w.icon)}"` : ''} data-act="word" data-id="${esc(w.id)}">${w.cat === 'Números' ? `<span class="emoji numberdigit" aria-hidden="true">${esc(w.icon)}</span>` : image(w)}<span class="word">${esc(w.word)}</span></button>`).join('') : '<p>No hay palabras para mostrar.</p>'; }
// Tablero de mensajes directos: frases originales, imágenes mediante emoji local y fotos del perfil.
const directSets = [["Inicio", "⭐", [["💧", "Agua", "Quiero tomar agua."], ["🍽️", "Comida", "Tengo hambre. Quiero comer."], ["🚽", "Baño", "Necesito ir al baño."], ["🤚", "Ayuda", "Necesito ayuda."], ["🛑", "Parar", "Quiero parar."], ["😴", "Descanso", "Necesito descansar."], ["🩹", "Dolor", "Me duele algo."], ["🔇", "Silencio", "Necesito silencio."], ["✅", "Sí", "Sí."], ["❌", "No", "No."], ["😊", "Bien", "Me siento bien."], ["😟", "Mal", "No me siento bien."]]], ["Pedir", "🍎", [["🥛", "Leche", "Quiero tomar leche."], ["🍎", "Fruta", "Quiero comer fruta."], ["🍞", "Pan", "Quiero comer pan."], ["🥣", "Otra comida", "Quiero otra comida."], ["🧸", "Juguete", "Quiero mi juguete."], ["⚽", "Pelota", "Quiero jugar con la pelota."], ["📖", "Cuento", "Quiero leer un cuento."], ["🎵", "Música", "Quiero escuchar música."], ["🖍️", "Dibujar", "Quiero dibujar."], ["🛝", "Parque", "Quiero ir al parque."], ["🧩", "Jugar", "Quiero jugar."], ["➕", "Más", "Quiero más."]]], ["Sentir", "😊", [["😊", "Alegría", "Me siento feliz."], ["😢", "Tristeza", "Me siento triste."], ["😠", "Enojo", "Siento enojo."], ["😨", "Miedo", "Tengo miedo."], ["😟", "Preocupación", "Algo me preocupa."], ["😌", "Calma", "Siento calma."], ["😴", "Cansancio", "Tengo sueño."], ["😵‍💫", "Confusión", "Me siento confundido o confundida."], ["🤩", "Entusiasmo", "Estoy muy feliz por esto."], ["😣", "Molestia", "Algo me molesta."], ["😐", "Normal", "Me siento bien, como siempre."], ["❓", "No sé", "No sé cómo me siento."]]], ["Cuerpo", "🩹", [["🤕", "Cabeza", "Me duele la cabeza."], ["🦷", "Dientes", "Me duele un diente."], ["👂", "Oído", "Me duele el oído."], ["🩹", "Panza", "Me duele la guatita."], ["✋", "Mano", "Me duele la mano."], ["🦶", "Pie", "Me duele el pie."], ["🤒", "Enfermedad", "No me siento bien."], ["🥶", "Frío", "Tengo frío."], ["🥵", "Calor", "Tengo calor."], ["🤢", "Náuseas", "Siento ganas de vomitar."], ["🩹", "Herida", "Tengo una herida."], ["🧑‍⚕️", "Médico", "Necesito ayuda de un profesional de salud."]]], ["Calma", "🌿", [["🔇", "Silencio", "Necesito menos ruido."], ["🎧", "Audífonos", "Quiero mis audífonos."], ["💡", "Luz", "Necesito menos luz."], ["🧍", "Espacio", "Necesito más espacio."], ["🛑", "No tocar", "No quiero que me toquen."], ["🫂", "Abrazo", "Quiero un abrazo."], ["🧸", "Mi objeto", "Quiero mi objeto favorito."], ["⏸️", "Pausa", "Necesito una pausa."], ["🚪", "Salir", "Quiero salir de aquí."], ["🏡", "Lugar tranquilo", "Quiero ir a un lugar tranquilo."], ["🤝", "Compañía", "Quiero que alguien esté conmigo."], ["⌛", "Tiempo", "Necesito más tiempo."]]], ["Personas", "👪", [["👩", "Mamá", "Quiero estar con mamá."], ["👨", "Papá", "Quiero estar con papá."], ["👵", "Abuela", "Quiero estar con mi abuela."], ["👴", "Abuelo", "Quiero estar con mi abuelo."], ["🧑", "Cuidador", "Necesito a la persona que me cuida."], ["🧑‍🏫", "Profesor", "Necesito hablar con mi profesor o profesora."], ["🧑‍⚕️", "Profesional", "Quiero hablar con mi profesional."], ["🧒", "Amigos", "Quiero estar con mis amigos."], ["🏠", "Casa", "Quiero ir a casa."], ["🏫", "Colegio", "Quiero ir al colegio."]]], ["Conversar", "💬", [["👋", "Hola", "Hola."], ["🙏", "Gracias", "Gracias."], ["👍", "Me gusta", "Me gusta esto."], ["👎", "No me gusta", "No me gusta esto."], ["🙅", "No quiero", "No quiero hacer esto."], ["🔁", "Otra vez", "Quiero que lo repitas."], ["❔", "¿Qué?", "¿Qué es eso?"], ["📍", "¿Dónde?", "¿Dónde está?"], ["🕒", "¿Cuándo?", "¿Cuándo será?"], ["🙋", "Mi turno", "Quiero mi turno."], ["💬", "Contar", "Quiero contarte algo."], ["👋", "Adiós", "Hasta luego."]]], ["Actividades", "📅", [["🪥", "Dientes", "Quiero lavarme los dientes."], ["🧼", "Manos", "Necesito lavarme las manos."], ["🛁", "Ducha", "Quiero bañarme."], ["👕", "Ropa", "Quiero cambiarme de ropa."], ["🎒", "Mochila", "Necesito mi mochila."], ["🛏️", "Dormir", "Quiero ir a dormir."], ["📚", "Aprender", "Quiero aprender."], ["🚶", "Pasear", "Quiero salir a pasear."], ["🚗", "Auto", "Quiero ir en auto."], ["📱", "Tablet", "Quiero usar mi tablet."]]]];
let directCat = 'Inicio', directPage = 0, directLast = null;
const directCards = directSets.flatMap(([cat, icon, cards]) => cards.map(([icon, word, message], i) => ({ id: `direct-${cat}-${i}`, cat, icon, word, message })));
const directCategories = [...directSets.map(([cat, icon]) => [cat, icon]), ['Mis fotos', '📷']];
const directSize = () => P().settings.directSize === 6 ? 6 : 12;
function directItems() { return directCat === 'Mis fotos' ? P().custom.filter(w => !P().settings.hidden.includes(w.id)).map(w => (Object.assign(Object.assign({}, w), { id: 'photo-' + w.id, message: w.word }))) : directCards.filter(w => w.cat === directCat); }
function directImage(w) {
    if (w.cat === 'Actividades' && w.word === 'Dientes')
        return image(Object.assign(Object.assign({}, w), { word: 'Lavar dientes' }));
    if (w.photo || r14Photo(w.word) || realPhoto(w.word))
        return image(w);
    if (w.cat === 'Cuerpo' && ['Cabeza', 'Dientes', 'Oído', 'Panza', 'Mano', 'Pie'].includes(w.word)) {
        const target = { Cabeza: [50, 20], Dientes: [50, 28], Oído: [65, 20], Panza: [50, 53], Mano: [18, 57], Pie: [62, 91] }[w.word];
        return `<svg class="direct-drawing" viewBox="0 0 100 100" aria-hidden="true"><g fill="#f3d7bd" stroke="#35445c" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"><circle cx="50" cy="20" r="14"/><path d="M35 35 Q50 30 65 35 L82 54 76 62 65 50 65 68 69 91 57 91 50 70 43 91 31 91 35 68 35 50 24 62 18 54Z"/></g><circle cx="${target[0]}" cy="${target[1]}" r="9" fill="#fce3e8" stroke="#a52d48" stroke-width="3"/><path d="M${target[0] - 3} ${target[1]}h6m-3 -3v6" stroke="#a52d48" stroke-width="2" stroke-linecap="round"/></svg>`;
    }
    return image(w);
}
function directView() { const items = directItems(), size = directSize(), pages = Math.max(1, Math.ceil(items.length / size)); directPage = Math.max(0, Math.min(directPage, pages - 1)); return `<div class="direct-head">${heading('MI VOZ', 'Quiero decir', 'Toca una imagen. Escucha tu mensaje.')}</div><section class="panel direct-status"><div id="directMessage" role="status" aria-live="polite">${directLast ? esc(directLast.message) : '¿Qué quieres decir?'}</div><div class="actions">${btn('🔊 Repetir', 'direct-repeat', directLast ? '' : 'disabled', 'primary')}${btn('■ Detener', 'silence', '', 'outline')}${go('Crear frase', 'talk', 'outline')}</div></section><div class="direct-tabs" aria-label="Temas de comunicación">${directCategories.map(([c, i]) => btn(`<span aria-hidden="true">${i}</span><span>${esc(c)}</span>`, 'direct-cat', `data-id="${esc(c)}" aria-pressed="${c === directCat}"`, c === directCat ? 'active' : 'outline')).join('')}</div><div class="sectionhead direct-caption"><h2>${esc(directCat === 'Inicio' ? 'Lo más importante' : directCat)}</h2>${pages > 1 ? `<span>${directPage + 1} / ${pages}</span>` : ''}</div><div class="board direct-board">${items.slice(directPage * size, (directPage + 1) * size).map((w, i) => `<button class="pic direct-card" data-tone="${colorIndex(i)}" data-act="direct-say" data-id="${esc(w.id)}" aria-label="${esc(w.message)}" aria-pressed="${(directLast === null || directLast === void 0 ? void 0 : directLast.id) === w.id}">${directImage(w)}<span class="word">${esc(w.word)}</span><small>${esc(w.message)}</small></button>`).join('') || '<p>Un adulto puede añadir fotos y mensajes personalizados desde su panel.</p>'}</div>${pages > 1 ? `<div class="actions direct-pages">${btn('← Anterior', 'direct-page', 'data-id="prev" ' + (directPage === 0 ? 'disabled' : ''), 'outline')}${btn('Siguiente →', 'direct-page', 'data-id="next" ' + (directPage === pages - 1 ? 'disabled' : ''), 'primary')}</div>` : ''}`; }
function directSpeak(w) {
    directLast = w;
    speak(w.message);
    $('#directMessage').textContent = w.message;
    const repeat = $('[data-act=direct-repeat]');
    if (repeat)
        repeat.disabled = false;
    document.querySelectorAll('.direct-card').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.id === w.id)));
}
function directPrint() { const cards = [...directCards, ...P().custom.filter(w => !P().settings.hidden.includes(w.id)).map(w => (Object.assign(Object.assign({}, w), { cat: 'Mis fotos', message: w.word })))]; const html = '<!doctype html><html lang="es"><meta charset="utf-8"><title>MiMundo TEA – tablero visual</title><style>body{font-family:system-ui,sans-serif;color:#202e45;margin:20px}section{break-before:page}section:first-of-type{break-before:auto}.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.card{border:2px solid #7890a9;border-radius:12px;text-align:center;padding:12px;break-inside:avoid}.emoji{font-size:48px}.card img,.card svg{width:70px;height:70px;object-fit:contain}.card strong,.card small{display:block}h2{margin-top:10px}@media print{body{margin:0}}</style><h1>Mi tablero de comunicación</h1><p>Señala una imagen para expresar lo que quieres decir. Abre este archivo en el navegador y usa Imprimir.</p>' + directCategories.map(([cat]) => `<section><h2>${esc(cat)}</h2><div class="cards">${cards.filter(w => w.cat === cat).map(w => `<div class="card">${directImage(w)}<strong>${esc(w.word)}</strong><small>${esc(w.message)}</small></div>`).join('')}</div></section>`).join('') + (cards.some(w => w.catalogId || r14Photo(w.word)) ? '<p>' + esc(CATALOG_CREDIT) + '</p>' : '') + '</html>'; download('MiMundo-tablero-visual.html', html, 'text/html'); }
function routine() {
    var _a;
    const r = P().routines.find(x => x.id === selectedRoutine);
    if (!r)
        return heading('AUTONOMÍA', 'Mis rutinas', 'Elige una actividad y avanza cuando estés listo.') + `<div class="grid">${P().routines.map(x => { var _a; return `<button class="tile" data-act="routine-open" data-id="${esc(x.id)}"><span class="symbol">${esc(((_a = x.steps[0]) === null || _a === void 0 ? void 0 : _a[0]) || '📅')}</span><strong>${esc(x.name)}</strong><small>${x.steps.length} pasos</small></button>`; }).join('') || '<p>Aún no hay rutinas.</p>'}</div>`;
    let done = ((_a = P().done[today()]) === null || _a === void 0 ? void 0 : _a[r.id]) || [];
    if (simpleAssist() && !routineAll)
        return guidedRoutine(r, done);
    return btn('← Todas las rutinas', 'routine-back', '', 'outline') + `<div style="margin-top:16px">${heading('MI RUTINA', esc(r.name), `${done.length} de ${r.steps.length} pasos marcados`)}</div><div class="progress" role="progressbar" aria-label="Pasos marcados" aria-valuemin="0" aria-valuemax="${r.steps.length}" aria-valuenow="${done.length}"><span style="width:${100 * done.length / r.steps.length}%"></span></div>${r.steps.map(([e, t], i) => `<div class="step ${done.includes(i) ? 'done' : ''}"><span class="routine-photo">${image(photoFor(t) || { icon: e, word: t })}</span><div class="steptext"><strong>${i + 1}. ${esc(t)}</strong></div>${btn('🔊', 'routine-say', `data-index="${i}" aria-label="Escuchar ${esc(t)}"`, 'outline')}${btn(done.includes(i) ? '✓ Hecho' : 'Marcar', 'routine-toggle', `data-index="${i}" aria-pressed="${done.includes(i)}"`, done.includes(i) ? 'outline' : 'primary')}</div>`).join('')}<div class="actions">${btn('Volver a empezar', 'routine-reset', '', 'outline')}${done.length === r.steps.length ? '<span role="status">✓ Terminaste la rutina. ¡Bien hecho!</span>' : ''}</div>`;
}
function emotion() { return heading('EXPRESIÓN', '¿Cómo me siento?', 'No hay respuestas correctas o incorrectas. También puedes elegir «No sé».') + `<div class="board">${builtin.filter(x => x.cat === 'Emociones').map(w => `<button class="pic" data-act="emotion" data-id="${esc(w.id)}">${image(w)}<span>${esc(w.word)}</span></button>`).join('')}</div><div class="panel"><h2>¿Qué necesito ahora?</h2><div class="board">${[['🤚', 'Ayuda'], ['🔇', 'Silencio'], ['🎧', 'Audífonos'], ['🧍', 'Espacio'], ['🫂', 'Compañía'], ['⏳', 'Una pausa']].map(([e, t]) => btn(`<span class="emoji">${e}</span><span>${t}</span>`, 'need', `data-id="${t}"`, 'pic')).join('')}</div></div>`; }
function calmBase() { return heading('PAUSA SENSORIAL', 'Mi espacio tranquilo', 'Elige lo que te ayude. No tienes que hacer ningún ejercicio.') + `<div class="split"><div class="panel center"><h2>Temporizador visual</h2><p>Una pausa sin alarmas ni sonidos.</p><div class="chips" style="justify-content:center">${[60, 120, 300, 600].map(s => btn(`${s / 60} min`, 'timer-set', `data-id="${s}"`, timer.duration === s ? 'active' : '')).join('')}</div><div class="timer" id="clock" aria-label="Tiempo restante">--:--</div><div class="progress"><span id="timeBar"></span></div><div class="actions" style="justify-content:center">${btn(timer.running ? 'Pausar' : 'Iniciar', 'timer-toggle', '', 'primary')}${btn('Reiniciar', 'timer-reset', '', 'outline')}</div></div><div class="panel center"><h2>Respirar a mi ritmo</h2><p>Si te resulta cómodo, puedes seguir una guía suave. Deténla cuando quieras.</p><div class="breath" id="breathBall" aria-hidden="true">☾</div><p id="breathLabel">Sin movimiento hasta que lo elijas.</p>${btn(breathing ? 'Detener' : 'Comenzar', 'breath', '', 'primary')}</div></div><div class="panel"><h2>Preferencias rápidas</h2><div class="actions r54-quick">${btn('Modo oscuro', 'quick-theme', `data-id="dark" aria-pressed="${P().settings.theme === 'dark'}"`, 'outline')}${btn('Multicolor', 'quick-theme', `data-id="soft" aria-pressed="${P().settings.theme === 'soft'}"`, 'outline')}${btn('Claro neutro', 'quick-theme', `data-id="neutral" aria-pressed="${P().settings.theme === 'neutral'}"`, 'outline')}${btn('Sin animaciones', 'quick-reduce', `aria-pressed="${P().settings.reduce}"`, 'outline')}${btn('Detener sonidos', 'silence', '', 'outline')}</div></div>`; }
const pairs = [['🍎', 'Manzana'], ['🐶', 'Perro'], ['🚗', 'Auto'], ['🌞', 'Sol'], ['🏠', 'Casa'], ['🐱', 'Gato'], ['🍌', 'Plátano'], ['⚽', 'Pelota'], ['🐟', 'Pez'], ['🌳', 'Árbol']];
const shuffle = a => {
    a = [...a];
    for (let i = a.length - 1; i > 0; i--) {
        let j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
};
function newGame(kind, round = 0) {
    if (kind === 'match') {
        let [target, ...others] = shuffle(pairs);
        return { kind, round, target, opts: shuffle([target, ...others.slice(0, 2)]), answer: null };
    }
    if (kind === 'count') {
        let n = 1 + Math.floor(Math.random() * 5);
        return { kind, round, n, opts: shuffle([n, ...shuffle([1, 2, 3, 4, 5].filter(v => v !== n)).slice(0, 2)]), answer: null };
    }
    let seq = shuffle([['🪥', '🧼'], ['🍎', '🍌'], ['🔵', '🟢'], ['🌞', '🌙']])[0];
    return { kind, round, seq, opts: shuffle([...seq, '⭐']), answer: null };
}
function numbers() { const start = numberPage === 0 ? 0 : numberPage * 10 + 1, end = numberPage === 0 ? 10 : Math.min(100, start + 9); return heading('APRENDIZAJE', 'Mis números', 'Toca cualquier número para escuchar cómo se dice en español.') + `<div class="panel"><div class="formgrid board-tools"><label>Grupo de números<select id="numberRange">${Array.from({ length: 10 }, (_, i) => `<option value="${i}" ${numberPage === i ? 'selected' : ''}>${i === 0 ? '0 al 10' : `${i * 10 + 1} al ${i * 10 + 10}`}</option>`).join('')}</select></label><label>Tamaño de imágenes<select id="childImageSize">${sizeOptions(P().settings)}</select></label></div><div class="actions number-actions">${btn('← Anteriores', 'number-prev', numberPage === 0 ? 'disabled' : '', 'outline')}${btn('Siguientes →', 'number-next', numberPage === 9 ? 'disabled' : '', 'outline')}${btn('■ Detener', 'silence', '', 'outline')}</div><p class="muted">La voz se activa automáticamente en esta actividad.</p></div><div class="board numberboard">${Array.from({ length: end - start + 1 }, (_, i) => { const n = start + i; return `<button class="pic numbercard" data-tone="${colorIndex(n)}" data-act="number-say" data-id="${n}" aria-label="Escuchar ${numberName(n)}"><span class="emoji numberdigit" aria-hidden="true">${n}</span><span class="word">${numberName(n)}</span><span class="numbersound" aria-hidden="true">🔊</span></button>`; }).join('')}</div><div class="panel"><p>¿Quieres practicar contando objetos?</p>${btn('Contar manzanas', 'count-open', '', 'primary')}</div>`; }
function letters() { return heading('APRENDIZAJE', 'Mis letras', 'Toca una letra para escuchar su nombre en español.') + `<div class="panel"><div class="formgrid board-tools"><label>Tamaño de imágenes<select id="childImageSize">${sizeOptions(P().settings)}</select></label><div class="actions">${btn('■ Detener', 'silence', '', 'outline')}</div></div><p class="muted">Las 27 letras del abecedario, incluida la Ñ. La voz es automática.</p></div><div class="board letterboard">${alphabet.map((l, i) => `<button class="pic lettercard" data-tone="${colorIndex(i)}" data-act="letter-say" data-id="${i}" aria-label="Escuchar letra ${l}"><span class="emoji letterdigit" aria-hidden="true">${l} <span class="letterlower">${l.toLowerCase()}</span></span><span class="word">${r30Letter(i)}</span><span class="numbersound" aria-hidden="true">🔊</span></button>`).join('')}</div>`; }
function learn() {
    if ((game === null || game === void 0 ? void 0 : game.kind) === 'explore')
        return exploreView();
    if (!game)
        return heading('ACTIVIDADES', 'Aprender jugando', 'Sin cronómetro, sin castigos y sin comparaciones.') + `<div class="grid">${[['explore', '📷', 'Toca y escucha', 'Explora imágenes sin preguntas'], ['match', '🧩', 'Asocia imagen y palabra', 'Reconocer objetos'], ['count', '🍎', 'Contar objetos', 'Números del 1 al 5 con voz'], ['sequence', '🔁', 'Completar patrones', 'Encuentra lo que sigue'], ['numbers', '🔢', 'Escuchar números', 'Del 0 al 100'], ['letters', '🔤', 'Escuchar letras', 'Abecedario en español']].map(([id, e, t, d]) => `<button class="tile" ${['numbers', 'letters'].includes(id) ? `data-go="${id}"` : `data-act="game-start" data-id="${id}"`}><span class="symbol">${e}</span><strong>${t}</strong><small>${d}</small></button>`).join('')}</div>`;
    let g = game, prompt = g.kind === 'match' ? `¿Cuál es ${esc(g.target[1].toLowerCase())}?` : g.kind === 'count' ? '¿Cuántas manzanas hay?' : '¿Qué imagen sigue?';
    let correct = g.kind === 'match' ? g.target[0] : g.kind === 'count' ? String(g.n) : g.seq[0];
    return btn('← Actividades', 'game-exit', '', 'outline') + `<div class="panel center"><div class="eyebrow">ACTIVIDAD ${g.round + 1}</div><h1>${prompt}</h1>${g.kind === 'count' ? `<div class="storypic gamepic" aria-label="${g.n} manzanas">${'🍎 '.repeat(g.n)}</div>` : g.kind === 'sequence' ? `<div class="storypic gamepic">${g.seq.join(' ')} ${g.seq.join(' ')} ❔</div>` : ''}<div class="grid">${g.opts.map(o => { let v = Array.isArray(o) ? o[0] : String(o); return btn(g.kind === 'match' ? learningImage(o) : esc(v), 'game-answer', `data-id="${esc(v)}" ${g.answer === correct ? 'disabled' : ''}`, 'bigchoice outline' + (g.kind === 'count' ? ' count-choice' : '')); }).join('')}</div><p role="status" style="margin-top:15px">${g.answer === null ? 'Elige cuando estés listo.' : g.answer === correct ? '✓ ¡Lo encontraste!' : 'Puedes volver a intentarlo.'}</p><div class="actions" style="justify-content:center">${btn('Escuchar instrucción', 'game-say', '', 'outline')}${g.answer !== correct ? btn('💡 Muéstrame una pista', 'game-hint', '', 'outline') : ''}${btn(g.answer === correct ? 'Siguiente' : 'Saltar', 'game-next', '', 'primary')}</div></div>`;
}
function stories() {
    let s = P().stories.find(x => x.id === selectedStory);
    if (!s)
        return heading('ANTICIPACIÓN', 'Mis historias', 'Conoce situaciones nuevas antes de vivirlas.') + `<div class="grid">${P().stories.map(x => { var _a; return `<button class="tile" data-act="story-open" data-id="${esc(x.id)}"><span class="symbol">${esc(((_a = x.steps[0]) === null || _a === void 0 ? void 0 : _a[0]) || '📖')}</span><strong>${esc(x.name)}</strong><small>${x.steps.length} escenas</small></button>`; }).join('') || '<p>Aún no hay historias.</p>'}</div>`;
    let [e, t] = s.steps[storyIndex];
    return btn('← Historias', 'story-back', '', 'outline') + `<div class="panel center"><div class="eyebrow">${esc(s.name)} · ${storyIndex + 1} / ${s.steps.length}</div><div class="storypic">${photoFor(t) ? image(photoFor(t)) : esc(e)}</div><h1>${esc(t)}</h1><div class="progress"><span style="width:${100 * (storyIndex + 1) / s.steps.length}%"></span></div><div class="actions" style="justify-content:center">${btn('Anterior', 'story-prev', storyIndex ? '' : 'disabled', 'outline')}${btn('🔊 Escuchar', 'story-say', '', 'outline')}${btn(storyIndex === s.steps.length - 1 ? 'Terminar' : 'Siguiente', 'story-next', '', 'primary')}</div></div>`;
}
function modal(title, body) {
    if (guideSpeechTarget === 'manual')
        silence();
    $('#modalBody').innerHTML = `<div class="sectionhead"><h2 id="modalTitle">${esc(title)}</h2>${btn('✕', 'modal-close', 'aria-label="Cerrar"', 'outline small')}</div>${body}`;
    if (!$('#modal').open)
        $('#modal').showModal();
}
function gate(which) { exitAccess(); r42Status = r42T('Ingresa con tu cuenta de adulto.', 'Sign in with your adult account.'); render(); }
function professionalAccess() { return '<div class="panel" data-r30-preserve><h2>' + r42T('Vinculaciones', 'Links') + '</h2><p>' + r42T('Vincula profesionales desde el panel de tu cuenta después de ingresar.', 'Link professionals from your account dashboard after signing in.') + '</p></div>'; }
function adultViewBase() {
    if (!adult)
        return '';
    let p = P(), s = p.settings, week = Date.now() - 7 * 86400000, ev = p.events.filter(x => Date.parse(x.at) > week), metric = (k) => ev.filter(e => e.kind === k).length;
    return heading(role === 'professional' ? 'ACCESO PROFESIONAL' : 'ACCESO PADRE / CUIDADOR', role === 'professional' ? 'Panel profesional' : 'Panel de padres y cuidadores', role === 'professional' ? 'Perfil autorizado: ' + esc(p.name) + '. Personaliza materiales y consulta registros de uso.' : 'Administra los perfiles, permisos y preferencias del entorno infantil.') + `<div class="actions">${btn('Salir del panel', 'adult-exit', '', 'primary')}</div><div class="panel" data-parent-only><h2>Perfiles de este dispositivo</h2><div class="listrow"><label style="flex:1">Perfil activo<select id="activeProfile">${state.profiles.map(x => `<option value="${esc(x.id)}" ${x.id === p.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>${btn('Nuevo', 'profile-add', '', 'outline')}${btn('Renombrar', 'profile-edit', '', 'outline')}${btn('Eliminar', 'profile-delete', state.profiles.length === 1 ? 'disabled' : '', 'danger')}</div></div>${role === 'parent' ? professionalAccess() : ''}<div class="panel"><h2>Tablero visual · Quiero decir</h2><p>Mensajes completos con un toque. Las imágenes personalizadas del perfil aparecen en Mis fotos. Escribe una frase completa al añadir cada foto.</p>${btn('Exportar tablero para imprimir', 'direct-print', '', 'outline')}<p class="muted">El tablero no guarda el contenido de los mensajes directos. Usa la copia impresa si el dispositivo no está disponible.</p></div><div class="panel"><h2>Preferencias de accesibilidad</h2><form id="settingsForm" class="stack"><div class="assist-settings"><h3>Acompañamiento de Mi Mundo TEA</h3><label class="check"><input type="checkbox" name="assistSimple" ${simpleAssist() ? 'checked' : ''}> Modo sencillo: menos opciones y rutinas de un paso</label><label class="check"><input type="checkbox" name="assistVoice" ${s.assistVoice === true ? 'checked' : ''}> Leer instrucciones breves al entrar a una actividad</label><p class="muted">El niño puede pedir ayuda, escuchar la instrucción o detener la voz en cualquier momento.</p></div><label>Tarjetas por página en Quiero decir<select name="directSize"><option value="12" ${s.directSize !== 6 ? 'selected' : ''}>12 tarjetas</option><option value="6" ${s.directSize === 6 ? 'selected' : ''}>6 tarjetas · menos estímulos</option></select></label><div class="formgrid"><label>Tema<select name="theme">${[['soft', 'Multicolor suave'], ['neutral', 'Claro neutro'], ['dark', 'Oscuro'], ['contrast', 'Alto contraste']].map(([v, t]) => `<option value="${v}" ${s.theme === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label>Tamaño del texto<select name="scale">${[1, 1.15, 1.3].map(v => `<option value="${v}" ${s.scale === v ? 'selected' : ''}>${v === 1 ? 'Normal' : v === 1.15 ? 'Grande' : 'Muy grande'}</option>`).join('')}</select></label></div>${voiceFields(s)}<label>Tamaño de imágenes de los módulos<select name="imageSize">${sizeOptions(s)}</select><small class="muted">Comunicador, emociones, rutinas, historias y juegos. Se guarda por perfil.</small></label><label class="check"><input type="checkbox" name="reduce" ${s.reduce ? 'checked' : ''}> Reducir animaciones</label><label class="check"><input type="checkbox" name="tapSpeech" ${s.tapSpeech ? 'checked' : ''}> Leer cada palabra al tocarla</label><div class="actions"><button class="primary" type="submit">Guardar preferencias</button></div></form></div><div class="panel"><div class="sectionhead"><h2>Comunicador personalizado</h2>${btn('Añadir imagen', 'word-add', '', 'primary')}${btn('Biblioteca de pictogramas', 'catalog-open', '', 'outline')}</div><p>Agrega fotografías propias o símbolos. Las expresiones esenciales se mantienen disponibles.</p>${p.custom.some(w => w.catalogId) ? `<details class="catalog-legal"><summary>Créditos y licencias de imágenes</summary><p>${esc(CATALOG_CREDIT)}</p></details>` : ''}${p.custom.map(w => `<div class="listrow"><span>${esc(w.icon)} ${esc(w.word)}${w.catalogId ? ' · Biblioteca' : ''}</span>${btn('Editar', 'word-edit', `data-id="${esc(w.id)}"`, 'outline small')}${btn('Eliminar', 'word-delete', `data-id="${esc(w.id)}"`, 'danger small')}</div>`).join('')}${btn('Seleccionar vocabulario visible', 'word-visibility', '', 'outline')}</div><div class="split">${[['routines', 'Rutinas'], ['stories', 'Historias visuales']].map(([k, t]) => `<div class="panel"><div class="sectionhead"><h2>${t}</h2>${btn('Crear', 'sequence-edit', `data-kind="${k}"`, 'primary')}</div>${p[k].map(r => `<div class="listrow"><span>${esc(r.name)} <small class="muted">(${r.steps.length})</small></span>${btn('Editar', 'sequence-edit', `data-kind="${k}" data-id="${esc(r.id)}"`, 'outline small')}${btn('Eliminar', 'sequence-delete', `data-kind="${k}" data-id="${esc(r.id)}"`, 'danger small')}</div>`).join('')}</div>`).join('')}</div><div class="panel"><h2>Registro de uso · últimos 7 días</h2><div class="grid">${[['phrase', 'Frases reproducidas'], ['routine', 'Rutinas finalizadas'], ['activity', 'Actividades resueltas']].map(([k, t]) => `<div><div class="metric">${metric(k)}</div><div class="muted">${t}</div></div>`).join('')}</div><p style="margin-top:16px">Son registros de uso, no resultados clínicos. Las emociones y el contenido de las frases no se guardan.</p><div class="actions">${btn('Exportar informe CSV', 'report', '', 'outline')}<span data-parent-only>${btn('Borrar registros', 'logs-clear', '', 'danger')}</span></div></div><div class="panel" data-parent-only><h2>Privacidad y respaldo</h2><p class="privacy">Los perfiles y fotografías permanecen en este dispositivo. La aplicación utiliza cuentas verificadas y no tiene publicidad propia ni cámaras. Los servicios externos de música y pictogramas requieren conexión y aplican sus propias condiciones; YouTube puede mostrar publicidad. El respaldo contiene información personal sin cifrar: guárdalo en un lugar seguro. Las voces dependen de las opciones del sistema operativo.</p><div class="actions">${btn('Exportar copia JSON', 'backup', '', 'outline')}${btn('Restaurar copia', 'restore', '', 'outline')}</div><p class="muted" style="margin-top:12px">MiMundo TEA ${VERSION} · Apoyo a la comunicación y autonomía; no es una herramienta diagnóstica ni reemplaza acompañamiento profesional.</p></div>`;
}
function err(t) {
    let e = $('#formError') || $('#professionalError');
    if (e)
        e.textContent = t;
    else
        toast(t);
}
function closeModal() {
    if (guideSpeechTarget === 'manual')
        silence();
    const wasCatalog = !!$('#catalogForm') && $('#modal').open;
    catalogEpoch++;
    $('#modal').close();
    if (wasCatalog && adult && screen === 'adult')
        render();
}
function confirmAction(title, message, fn) { modal(title, `<p>${esc(message)}</p><div class="actions">${btn('Cancelar', 'modal-close', '', 'outline')}<button class="danger" id="confirmYes">Confirmar</button></div>`); $('#confirmYes').onclick = () => { closeModal(); fn(); render(); }; }
function pinHash(pin) {
    let h = 2166136261;
    for (let c of 'mimundo-local:' + pin) {
        h ^= c.charCodeAt(0);
        h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
}
function profileModal(edit) { modal(edit ? 'Renombrar perfil' : 'Nuevo perfil', `<form id="profileForm" class="stack"><label>Nombre o apodo<input name="name" maxlength="40" required value="${edit ? esc(P().name) : ''}" autocomplete="off"></label><button type="submit" class="primary">Guardar</button></form>`); formMode = { edit }; }
function wordModal(id) { let w = P().custom.find(x => x.id === id); modal(w ? 'Editar imagen' : 'Añadir imagen', `<form id="wordForm" class="stack"><label>Palabra o frase<input name="word" maxlength="80" required value="${esc((w === null || w === void 0 ? void 0 : w.word) || '')}"></label><label>Símbolo (emoji o texto corto)<input name="icon" maxlength="12" value="${esc((w === null || w === void 0 ? void 0 : w.icon) || '⭐')}"></label><label>Fotografía opcional<input name="photo" type="file" accept="image/png,image/jpeg,image/webp"></label>${(w === null || w === void 0 ? void 0 : w.photo) ? '<label class="check"><input name="remove" type="checkbox"> Quitar foto actual</label>' : ''}<p class="muted">La foto se reduce de tamaño y se guarda localmente.</p><div id="formError" role="alert"></div><button class="primary" type="submit">Guardar</button></form>`); formMode = { id }; }
function sequenceModal(kind, id) { let r = P()[kind].find(x => x.id === id); modal(r ? 'Editar contenido' : 'Crear contenido', `<form id="sequenceForm" class="stack"><label>Nombre<input name="name" required maxlength="80" value="${esc((r === null || r === void 0 ? void 0 : r.name) || '')}"></label><p class="muted">Escribe una escena por línea. Formato: emoji | texto. Ejemplo: 🪥 | Lavar mis dientes</p><label>Pasos o escenas<textarea name="steps" rows="8" required maxlength="4000">${esc(((r === null || r === void 0 ? void 0 : r.steps) || []).map(s => s.join(' | ')).join('\n'))}</textarea></label><div id="formError" role="alert"></div><button class="primary" type="submit">Guardar</button></form>`); formMode = { kind, id }; }
function download(name, content, type) {
    var _a;
    try {
        if ((_a = window.AndroidVoice) === null || _a === void 0 ? void 0 : _a.exportFile) {
            AndroidVoice.exportFile(name, content, type);
            return;
        }
        const blob = new Blob([content], { type }), url = URL.createObjectURL(blob), a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    catch (_b) {
        toast('No se pudo exportar.');
    }
}
function csvCell(v) {
    let s = String(v !== null && v !== void 0 ? v : '');
    if (/^[=+@\-\t\r]/.test(s))
        s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
}
function validateBackup(d) {
    if (!d || d.version !== 1 || !Array.isArray(d.profiles) || d.profiles.length < 1 || d.profiles.length > 30)
        throw Error('Formato de respaldo no compatible.');
    const str = (s, n) => typeof s === 'string' && s.length > 0 && s.length <= n, safeId = s => str(s, 100) && /^[a-zA-Z0-9_-]+$/.test(s) && !['__proto__', 'constructor', 'prototype'].includes(s), seqs = a => Array.isArray(a) && a.length <= 100 && a.every(r => r && safeId(r.id) && str(r.name, 80) && Array.isArray(r.steps) && r.steps.length > 0 && r.steps.length <= 30 && r.steps.every(s => Array.isArray(s) && s.length === 2 && str(s[0], 24) && str(s[1], 300)));
    let ids = new Set();
    let ps = d.profiles.map(x => {
        if (!x || !safeId(x.id) || ids.has(x.id) || !str(x.name, 40) || !seqs(x.routines) || !seqs(x.stories) || !Array.isArray(x.custom) || x.custom.length > 150)
            throw Error('Perfil inválido.');
        ids.add(x.id);
        let p = profile(x.name);
        p.id = x.id;
        p.routines = x.routines;
        p.stories = x.stories;
        p.custom = x.custom.map(w => {
            if (!w || !safeId(w.id) || !str(w.word, 80) || !str(w.icon, 24) || (w.photo && (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(w.photo) || w.photo.length > 250000)))
                throw Error('Imagen inválida.');
            return Object.assign({ id: w.id, word: w.word, icon: w.icon, cat: 'Mis imágenes', photo: w.photo || '' }, (Number.isSafeInteger(w.catalogId) && w.catalogId > 0 ? { catalogId: w.catalogId } : {}));
        });
        let s = x.settings || {};
        p.settings = Object.assign(Object.assign({ theme: ['soft', 'neutral', 'dark', 'contrast'].includes(s.theme) ? s.theme : 'soft', imageSize: imageSize(s), large: imageSize(s) !== 'normal', reduce: s.reduce !== false, avatarMotion: typeof s.avatarMotion === 'boolean' ? s.avatarMotion : s.reduce === false, tapSpeech: !!s.tapSpeech, directSize: s.directSize === 6 ? 6 : 12, assistSimple: s.assistSimple !== false, assistVoice: s.assistVoice === true }, voiceSettings(!s.voiceStyle && (s.rate !== undefined && s.rate !== .85 || s.pitch !== undefined && s.pitch !== 1) ? Object.assign(Object.assign({}, s), { voiceStyle: 'custom' }) : s)), { scale: [1, 1.15, 1.3].includes(s.scale) ? s.scale : 1, hidden: Array.isArray(s.hidden) ? s.hidden.filter(h => str(h, 100) && !essential(h)).slice(0, 150) : [] });
        p.calmVideos = Array.isArray(x.calmVideos) ? x.calmVideos.filter(v => v && r18Id.test(v.id) && typeof v.label === 'string').slice(0, 150).map(v => ({ id: v.id, label: v.label.slice(0, 80) })) : [];
        p.settings.calmMedia = s.calmMedia !== false;
        p.settings.calmChildSearch = s.calmChildSearch !== false;
        p.settings.calmSearchReady = false;
        p.done = {};
        for (let [date, entries] of Object.entries(x.done || {}).slice(-90)) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !entries || typeof entries !== 'object')
                continue;
            p.done[date] = {};
            for (let r of p.routines) {
                if (Array.isArray(entries[r.id]))
                    p.done[date][r.id] = [...new Set(entries[r.id].filter(i => Number.isInteger(i) && i >= 0 && i < r.steps.length))];
            }
        }
        p.events = Array.isArray(x.events) ? x.events.filter(e => e && ['phrase', 'routine', 'activity', 'story'].includes(e.kind) && Number.isFinite(Date.parse(e.at))).slice(-1000).map(e => ({ kind: e.kind, at: e.at, value: '' })) : [];
        return p;
    });
    return { version: 1, profiles: ps, active: ids.has(d.active) ? d.active : ps[0].id, pin: state.pin, professionalPin: null, professionalProfile: null };
}
const essential = id => { let w = builtin.find(x => x.id === id); return w && ['Ayuda', 'No', 'Sí', 'No quiero', 'Parar', 'Agua', 'Baño', 'Me duele', 'Silencio'].includes(w.word); };
function resizePhoto(file) {
    return new Promise((resolve, reject) => {
        if (!file)
            return resolve('');
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024)
            return reject(Error('Usa una imagen PNG, JPEG o WebP de hasta 12 MB.'));
        let im = new Image(), url = URL.createObjectURL(file);
        im.onload = () => {
            try {
                let r = Math.min(1, 320 / Math.max(im.width, im.height)), c = document.createElement('canvas');
                c.width = Math.max(1, Math.round(im.width * r));
                c.height = Math.max(1, Math.round(im.height * r));
                let ctx = c.getContext('2d');
                ctx.fillStyle = '#fff';
                ctx.fillRect(0, 0, c.width, c.height);
                ctx.drawImage(im, 0, 0, c.width, c.height);
                resolve(c.toDataURL('image/jpeg', .75));
            }
            catch (e) {
                reject(e);
            }
            finally {
                URL.revokeObjectURL(url);
            }
        };
        im.onerror = () => { URL.revokeObjectURL(url); reject(Error('No se pudo leer la imagen.')); };
        im.src = url;
    });
}
function updateClock() {
    if (timer.running) {
        timer.left = Math.max(0, Math.ceil((timer.end - Date.now()) / 1000));
        if (timer.left === 0) {
            timer.running = false;
            if (screen === 'calm') {
                let b = $('[data-act="timer-toggle"]');
                if (b)
                    b.textContent = 'Iniciar';
                toast('Terminó la pausa.');
            }
        }
    }
    let c = $('#clock');
    if (c) {
        c.textContent = `${Math.floor(timer.left / 60)}:${String(timer.left % 60).padStart(2, '0')}`;
        $('#timeBar').style.width = (100 * timer.left / timer.duration) + '%';
    }
    let b = $('#breathBall'), l = $('#breathLabel');
    if (b && l && breathing) {
        let inhale = Math.floor((Date.now() - breathStart) / 4000) % 2 === 0;
        b.className = 'breath ' + (inhale ? 'in' : 'out');
        l.textContent = inhale ? 'Inhala suavemente' : 'Exhala suavemente';
    }
    else if (b) {
        b.className = 'breath';
    }
}
setInterval(updateClock, 250);
function resetSelection() { r17Page = 0; r17Group = ''; r17Cache.clear(); r12Selected = ''; r12Filter = ''; r12AskResult = null; talkPositions.clear(); renderedTalkKey = null; homeMore = false; routineAll = false; photoPage = 0; directCat = 'Inicio'; directPage = 0; directLast = null; numberPage = 0; phrase = []; selectedRoutine = null; selectedStory = null; game = null; cat = 'Todo'; query = ''; silence(); }
function action(a, b) {
    var _a, _b, _c;
    var _d, _e, _f;
    if (!r42Session && !['guide-open', 'guide-repeat', 'guide-stop', 'guide-close', 'guide-motion', 'switch-access'].includes(a))
        return;
    if (a === 'r17-enable' || a === 'r17-disable') {
        r17Set(a === 'r17-enable');
        return;
    }
    if (a === 'r17-page') {
        if (role === 'child' && screen === 'talk' && cat === R17_CAT && r17Enabled()) {
            r17Page += b.dataset.id === 'next' ? 1 : -1;
            r17Refresh();
            $('#wordBoard').scrollIntoView({ block: 'start' });
        }
        return;
    }
    if (a.indexOf('r14-') === 0) {
        r14Action(a);
        return;
    }
    if (a.indexOf('catalog-') === 0) {
        catalogAction(a, b);
        return;
    }
    if (a.indexOf('r12-') === 0) {
        r12Action(a, b);
        return;
    }
    let id = b.dataset.id, idx = Number(b.dataset.index), p = P(), r = p.routines.find(x => x.id === selectedRoutine), s = p.stories.find(x => x.id === selectedStory);
    if (role !== 'parent' && ['profile-add', 'profile-edit', 'profile-delete', 'pin-change', 'professional-revoke', 'logs-clear', 'backup', 'restore'].includes(a))
        return;
    if (['profile-add', 'profile-edit', 'profile-delete', 'pin-change', 'word-add', 'word-edit', 'word-delete', 'word-visibility', 'sequence-edit', 'sequence-delete', 'report', 'logs-clear', 'backup', 'restore', 'test-voice'].includes(a) && !adult)
        return;
    switch (a) {
        case 'direct-cat':
            if (role === 'child' && screen === 'direct' && directCategories.some(([c]) => c === id)) {
                directCat = id;
                directPage = 0;
                render();
                $('#main').focus({ preventScroll: true });
            }
            break;
        case 'direct-page':
            if (role === 'child' && screen === 'direct') {
                directPage += id === 'next' ? 1 : -1;
                render();
                window.scrollTo(0, 0);
            }
            break;
        case 'direct-say':
            if (role === 'child' && screen === 'direct') {
                const w = directItems().find(w => w.id === id);
                if (w)
                    directSpeak(w);
            }
            break;
        case 'direct-repeat':
            if (role === 'child' && screen === 'direct' && directLast)
                speak(directLast.message);
            break;
        case 'direct-print':
            if (adult)
                directPrint();
            break;
        case 'home-more':
            if (role === 'child' && screen === 'home') {
                homeMore = !homeMore;
                render();
            }
            break;
        case 'assist-say':
            if (role === 'child')
                playAssist();
            break;
        case 'assist-help':
            if (role === 'child')
                speak('Necesito ayuda.');
            break;
        case 'assist-pause':
            if (role === 'child') {
                silence();
                navigate('calm');
            }
            break;
        case 'routine-list':
            if (role === 'child' && screen === 'routine') {
                routineAll = !routineAll;
                render();
            }
            break;
        case 'game-hint':
            if (role === 'child' && screen === 'learn' && game && game.kind !== 'explore') {
                const correct = game.kind === 'match' ? game.target[0] : game.kind === 'count' ? String(game.n) : game.seq[0];
                const el = [...document.querySelectorAll('[data-act=game-answer]')].find(el => el.dataset.id === correct);
                if (el) {
                    el.classList.add('assist-hint');
                    el.focus({ preventScroll: true });
                }
                speak(game.kind === 'match' ? 'Busca ' + game.target[1] : game.kind === 'count' ? 'Hay ' + numberName(game.n) + ' manzanas.' : 'Sigue ' + patternName(correct));
            }
            break;
        case 'explore-say':
            if (role === 'child' && screen === 'learn' && (game === null || game === void 0 ? void 0 : game.kind) === 'explore') {
                const w = exploreItems().find(x => x.id === id);
                if (w) {
                    speak(w.word);
                    $('#exploreMessage').textContent = w.word;
                    document.querySelectorAll('[data-act=explore-say]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.id === id)));
                }
            }
            break;
        case 'explore-page':
            if (role === 'child' && screen === 'learn' && (game === null || game === void 0 ? void 0 : game.kind) === 'explore') {
                photoPage += id === 'next' ? 1 : -1;
                render();
            }
            break;
        case 'guide-motion':
            toggleGuideMotion();
            break;
        case 'guide-open':
            openGuide();
            break;
        case 'guide-repeat':
            playGuide();
            break;
        case 'guide-stop':
            silence();
            r15ScheduleIdle();
            break;
        case 'guide-close':
            closeGuide();
            break;
        case 'access-role':
            if (role)
                return;
            if (id === 'child')
                enterChild();
            else
                gate(id);
            break;
        case 'switch-access':
            r48Return();
            break;
        case 'professional-revoke':
            confirmAction('Revocar acceso profesional', 'El profesional ya no podrá entrar con su PIN.', () => { state.professionalPin = null; state.professionalProfile = null; save(); });
            break;
        case 'quiet':
            navigate('calm');
            break;
        case 'modal-close':
            closeModal();
            break;
        case 'adult-exit':
            r48Return();
            break;
        case 'silence':
            silence();
            break;
        case 'category':
            cat = id;
            query = '';
            r17Page = 0;
            r17Group = '';
            render();
            break;
        case 'word': {
            let w = allWords().find(x => x.id === id);
            if (!w && (id === null || id === void 0 ? void 0 : id.startsWith('library-')) && role === 'child' && screen === 'talk' && cat === R17_CAT && r17Enabled()) {
                const x = r14Index.find(x => x.id === Number(id.slice(8)) && r14Safe(x));
                if (x) {
                    w = r17Word(x);
                    r17Remember(w);
                }
            }
            if (w) {
                if (phrase.length < 30)
                    phrase.push(w);
                else if (!p.settings.tapSpeech)
                    toast('La frase tiene 30 palabras. Puedes borrarla o limpiarla.');
                if (p.settings.tapSpeech)
                    speak(w.word);
                refreshPhrase();
            }
            break;
        }
        case 'say':
            if (phrase.length) {
                speak(phrase.map(w => r30Text(w.word)).join(' '));
                log('phrase');
            }
            break;
        case 'back':
            phrase.pop();
            refreshPhrase();
            break;
        case 'clear':
            phrase = [];
            refreshPhrase();
            break;
        case 'routine-open':
            selectedRoutine = id;
            routineAll = false;
            navigate('routine');
            break;
        case 'routine-back':
            selectedRoutine = null;
            routineAll = false;
            render();
            autoAssist();
            break;
        case 'routine-say':
            if (r === null || r === void 0 ? void 0 : r.steps[idx])
                speak(r.steps[idx][1]);
            break;
        case 'routine-toggle':
            if (r && r.steps[idx]) {
                let d = (_a = (_d = p.done)[_e = today()]) !== null && _a !== void 0 ? _a : (_d[_e] = {});
                let v = (_b = d[_f = r.id]) !== null && _b !== void 0 ? _b : (d[_f] = []);
                let prev = v.length;
                if (v.includes(idx))
                    v.splice(v.indexOf(idx), 1);
                else
                    v.push(idx);
                if (prev !== r.steps.length && v.length === r.steps.length)
                    log('routine');
                let dates = Object.keys(p.done).sort();
                for (let old of dates.slice(0, -90))
                    delete p.done[old];
                save();
                render();
                autoAssist();
            }
            break;
        case 'routine-reset':
            if (r) {
                if (p.done[today()])
                    delete p.done[today()][r.id];
                save();
                render();
            }
            break;
        case 'emotion': {
            let w = builtin.find(x => x.id === id);
            if (w) {
                speak(w.word === 'No sé' ? 'No sé cómo me siento' : `Me siento ${w.word.toLowerCase()}`);
                toast(`Elegiste: ${w.word}`);
            }
            break;
        }
        case 'need':
            speak('Necesito ' + id.toLowerCase());
            toast('Elegiste: ' + id);
            break;
        case 'timer-set':
            timer = { duration: +id, left: +id, end: 0, running: false };
            render();
            break;
        case 'timer-toggle':
            if (timer.running) {
                timer.running = false;
                timer.left = Math.max(0, Math.ceil((timer.end - Date.now()) / 1000));
            }
            else {
                if (!timer.left)
                    timer.left = timer.duration;
                timer.end = Date.now() + timer.left * 1000;
                timer.running = true;
            }
            render();
            break;
        case 'timer-reset':
            timer.left = timer.duration;
            timer.running = false;
            render();
            break;
        case 'breath':
            breathing = !breathing;
            breathStart = Date.now();
            render();
            break;
        case 'quick-theme':
            p.settings.theme = id;
            save();
            render();
            break;
        case 'quick-reduce':
            p.settings.reduce = !p.settings.reduce;
            save();
            render();
            break;
        case 'letter-say': {
            const i = Number(id);
            if (role === 'child' && screen === 'letters' && Number.isInteger(i) && letterNames[i])
                speak(r30Letter(i));
            break;
        }
        case 'number-say': {
            const n = Number(id);
            if (role === 'child' && screen === 'numbers' && numberName(n))
                speak(numberName(n));
            break;
        }
        case 'number-prev':
            if (screen === 'numbers' && numberPage > 0) {
                numberPage--;
                render();
            }
            break;
        case 'number-next':
            if (screen === 'numbers' && numberPage < 9) {
                numberPage++;
                render();
            }
            break;
        case 'count-open':
            game = newGame('count');
            navigate('learn');
            break;
        case 'game-start':
            if (role === 'child' && screen === 'learn') {
                game = id === 'explore' ? { kind: 'explore' } : newGame(id);
                photoPage = 0;
                render();
                autoAssist();
            }
            break;
        case 'game-exit':
            game = null;
            render();
            autoAssist();
            break;
        case 'game-answer':
            if (game) {
                let correct = game.kind === 'match' ? game.target[0] : game.kind === 'count' ? String(game.n) : game.seq[0];
                if (game.answer !== correct) {
                    if (game.kind === 'count')
                        speak(numberName(Number(id)));
                    else if (game.kind === 'match')
                        speak(((_c = game.opts.find(o => o[0] === id)) === null || _c === void 0 ? void 0 : _c[1]) || '');
                    else
                        speak(patternName(id));
                    game.answer = id;
                    if (id === correct)
                        log('activity');
                    render();
                }
            }
            break;
        case 'game-next':
            if (game) {
                game = newGame(game.kind, game.round + 1);
                render();
                autoAssist();
            }
            break;
        case 'game-say':
            if (game)
                speak(game.kind === 'match' ? `¿Cuál es ${game.target[1]}?` : game.kind === 'count' ? '¿Cuántas manzanas hay?' : '¿Qué imagen sigue?');
            break;
        case 'story-open':
            selectedStory = id;
            storyIndex = 0;
            render();
            break;
        case 'story-back':
            selectedStory = null;
            render();
            break;
        case 'story-prev':
            storyIndex = Math.max(0, storyIndex - 1);
            render();
            break;
        case 'story-say':
            if (s)
                speak(s.steps[storyIndex][1]);
            break;
        case 'story-next':
            if (s) {
                if (storyIndex === s.steps.length - 1) {
                    log('story');
                    selectedStory = null;
                }
                else
                    storyIndex++;
                render();
            }
            break;
        case 'profile-add':
            if (state.profiles.length >= 30)
                toast('Máximo 30 perfiles locales.');
            else
                profileModal(false);
            break;
        case 'profile-edit':
            profileModal(true);
            break;
        case 'profile-delete':
            if (state.profiles.length > 1)
                confirmAction('Eliminar perfil', 'Se eliminarán sus datos locales. Esta acción no se puede deshacer.', () => {
                    state.profiles = state.profiles.filter(x => x.id !== p.id);
                    if (state.professionalProfile === p.id) {
                        state.professionalProfile = null;
                        state.professionalPin = null;
                    }
                    state.active = state.profiles[0].id;
                    resetSelection();
                    save();
                });
            break;
        case 'pin-change':
            modal('Cambiar PIN', `<form id="pinForm" class="stack"><label>PIN actual<input name="old" type="password" inputmode="numeric" required></label><label>PIN nuevo<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" required></label><label>Confirmar<input name="confirm" type="password" inputmode="numeric" required></label><div id="formError" role="alert"></div><button class="primary" type="submit">Guardar PIN</button></form>`);
            break;
        case 'word-add':
            if (p.custom.length >= 150)
                toast('Máximo 150 imágenes personalizadas.');
            else
                wordModal();
            break;
        case 'word-edit':
            wordModal(id);
            break;
        case 'word-delete':
            confirmAction('Eliminar imagen', 'Se quitará del comunicador de este perfil.', () => { p.custom = p.custom.filter(x => x.id !== id); phrase = phrase.filter(x => x.id !== id); save(); });
            break;
        case 'word-visibility':
            modal('Vocabulario visible', `<form id="visibilityForm" class="stack"><p class="muted">Las palabras esenciales no se pueden ocultar.</p>${[...builtin, ...p.custom].map(w => `<label class="check"><input type="checkbox" name="visible" value="${esc(w.id)}" ${!p.settings.hidden.includes(w.id) ? 'checked' : ''} ${essential(w.id) ? 'disabled' : ''}> ${esc(w.icon)} ${esc(w.word)}</label>`).join('')}<button class="primary" type="submit">Guardar</button></form>`);
            break;
        case 'sequence-edit':
            sequenceModal(b.dataset.kind, id);
            break;
        case 'sequence-delete': {
            let k = b.dataset.kind;
            confirmAction('Eliminar contenido', 'Se eliminará del perfil activo.', () => {
                p[k] = p[k].filter(x => x.id !== id);
                if (k === 'routines') {
                    for (let d of Object.values(p.done))
                        delete d[id];
                    selectedRoutine = null;
                }
                else
                    selectedStory = null;
                save();
            });
            break;
        }
        case 'test-voice': {
            const f = $('#settingsForm');
            if (adult && f)
                speak('¡Hola! Soy Mi Mundo TEA. Estoy aquí para ayudarte. Vamos a tu ritmo. Tú eliges.', null, readVoiceForm(f));
            break;
        }
        case 'refresh-voices':
            if (adult) {
                refreshVoiceOptions();
                refreshNativeVoices();
            }
            break;
        case 'logs-clear':
            confirmAction('Borrar registro', 'Se eliminarán los registros de uso de este perfil.', () => { p.events = []; save(); });
            break;
        case 'report': {
            let labels = { phrase: 'Frase reproducida', routine: 'Rutina finalizada', activity: 'Actividad resuelta', story: 'Historia finalizada' };
            let rows = [['Fecha', 'Tipo de actividad'], ...p.events.map(e => [e.at, labels[e.kind] || 'Actividad'])];
            download('mimundo-informe.csv', '\uFEFF' + rows.map(row => row.map(csvCell).join(';')).join('\r\n'), 'text/csv');
            break;
        }
        case 'backup': {
            let d = clone(state);
            delete d.pin;
            delete d.professionalPin;
            delete d.professionalProfile;
            if (d.profiles.some(p => p.custom.some(w => w.catalogId)))
                d.imageCredits = CATALOG_CREDIT;
            download('mimundo-respaldo.json', JSON.stringify(d, null, 2), 'application/json');
            break;
        }
        case 'restore':
            modal('Restaurar respaldo', `<p>Reemplazará todos los perfiles locales. El PIN de padre se conserva; el acceso profesional se revoca y debe habilitarse nuevamente.</p><form id="restoreForm" class="stack"><label>Seleccionar respaldo JSON<input name="file" type="file" accept=".json,application/json" required></label><label class="check"><input type="checkbox" required> Acepto reemplazar los datos locales.</label><div id="formError" role="alert"></div><button class="danger" type="submit">Restaurar</button></form>`);
            break;
    }
}
// Avoid native pointer-focus scrolling a visible card or dock control. Keyboard focus remains native.
document.addEventListener('mousedown', e => {
    if (screen === 'talk' && role === 'child' && e.button === 0) {
        const b = e.target.closest('#main button:not(:disabled)');
        if (b) {
            e.preventDefault();
            b.focus({ preventScroll: true });
        }
    }
});
document.addEventListener('click', e => {
    let b = e.target.closest('button');
    if (!b || b.disabled)
        return;
    if (b.dataset.go)
        navigate(b.dataset.go);
    else if (b.dataset.act)
        action(b.dataset.act, b);
});
document.addEventListener('change', e => {
    if (e.target.id === 'r17ChildGroup' && role === 'child' && r17Enabled()) {
        r17Group = e.target.value;
        r17Page = 0;
        r17Refresh();
    }
});
document.addEventListener('input', e => {
    if (e.target.id === 'wordSearch') {
        captureTalkPosition();
        query = e.target.value;
        if (cat === R17_CAT) {
            r17Page = 0;
            r17Refresh();
            return;
        }
        $('#wordBoard').innerHTML = wordTiles(allWords().filter(w => (cat === 'Todo' || w.cat === cat) && ((w.word.toLowerCase().includes(query.toLowerCase()) || r30Text(w.word).toLowerCase().includes(query.toLowerCase())) || (w.cat === 'Números' && w.icon.includes(query.trim())))));
        restoreTalkPosition();
    }
});
document.addEventListener('change', e => {
    var _a;
    if (adult && e.target.closest('#settingsForm')) {
        const f = e.target.form;
        if (e.target.name === 'voiceStyle' && e.target.value !== 'custom') {
            const v = voiceStyles[e.target.value];
            for (const key of ['rate', 'pitch', 'voiceVolume'])
                f.elements[key].value = String(v[key]);
            return;
        }
        if (['rate', 'pitch', 'voiceVolume'].includes(e.target.name)) {
            f.elements.voiceStyle.value = 'custom';
            return;
        }
    }
    if (e.target.id === 'guideTopic' && $('#guideDialog').open) {
        silence();
        guideTopic = e.target.value;
        renderGuide();
        playGuide();
        return;
    }
    if (e.target.id === 'numberRange' && role === 'child' && screen === 'numbers') {
        let n = Number(e.target.value);
        if (Number.isInteger(n) && n >= 0 && n <= 9) {
            numberPage = n;
            render();
            (_a = $('#numberRange')) === null || _a === void 0 ? void 0 : _a.focus();
        }
        return;
    }
    if (e.target.id === 'childImageSize' && role === 'child' && imageSizes.some(([v]) => v === e.target.value)) {
        P().settings.imageSize = e.target.value;
        P().settings.large = e.target.value !== 'normal';
        save();
        applySettings();
        fitTalkViewport();
        return;
    }
    if (e.target.id === 'tapSpeechToggle' && role === 'child') {
        P().settings.tapSpeech = e.target.checked;
        save();
        if (!e.target.checked)
            silence();
        return;
    }
    if (e.target.id === 'activeProfile' && role === 'parent') {
        state.active = e.target.value;
        resetSelection();
        save();
        render();
    }
});
document.addEventListener('submit', (e) => __awaiter(void 0, void 0, void 0, function* () {
    e.preventDefault();
    let f = e.target, d = new FormData(f), p = P();
    try {
        if (f.id === 'gateForm') {
            return;
            if (role || !['parent', 'professional'].includes(pendingRole))
                return;
            let pin = d.get('pin'), pro = pendingRole === 'professional', hash = pinHash(pin), expected = pro ? state.professionalPin : state.pin;
            if (!/^\d{4,8}$/.test(pin))
                return err('PIN no válido.');
            if (pro && (!expected || !state.profiles.some(x => x.id === state.professionalProfile)))
                return err('Acceso profesional no habilitado.');
            if (expected && expected !== hash)
                return err('PIN incorrecto.');
            if (!expected) {
                if (pin !== d.get('confirm'))
                    return err('Los PIN no coinciden.');
                state.pin = hash;
                save();
            }
            role = pendingRole;
            pendingRole = null;
            if (pro) {
                previousProfile = state.active;
                state.active = state.professionalProfile;
                resetSelection();
            }
            adult = true;
            const contactRequested = f.dataset.r27Contact === 'yes';
            closeModal();
            navigate('adult');
            if (contactRequested)
                r26Contact();
            return;
        }
        if (!adult)
            return;
        if (role !== 'parent' && ['pinForm', 'professionalForm', 'profileForm', 'restoreForm'].includes(f.id))
            return;
        switch (f.id) {
            case 'professionalForm': {
                let pin = d.get('pin'), id = d.get('profile');
                if (!/^\d{4,8}$/.test(pin) || pin !== d.get('confirm'))
                    return err('Revisa el PIN y su confirmación.');
                if (pinHash(pin) === state.pin)
                    return err('Usa un PIN diferente al del padre.');
                if (!state.profiles.some(x => x.id === id))
                    return err('Perfil no válido.');
                state.professionalPin = pinHash(pin);
                state.professionalProfile = id;
                break;
            }
            case 'pinForm':
                if (pinHash(d.get('old')) !== state.pin)
                    return err('PIN actual incorrecto.');
                if (!/^\d{4,8}$/.test(d.get('pin')) || d.get('pin') !== d.get('confirm'))
                    return err('Revisa el nuevo PIN.');
                if (pinHash(d.get('pin')) === state.professionalPin)
                    return err('Usa un PIN diferente al profesional.');
                state.pin = pinHash(d.get('pin'));
                break;
            case 'profileForm': {
                let name = d.get('name').trim();
                if (!name)
                    return err('Escribe un nombre.');
                if (formMode.edit)
                    p.name = name;
                else {
                    let q = profile(name);
                    state.profiles.push(q);
                    state.active = q.id;
                    resetSelection();
                }
                break;
            }
            case 'settingsForm':
                Object.assign(p.settings, Object.assign(Object.assign({ theme: d.get('theme'), scale: +d.get('scale') }, readVoiceForm(f)), { imageSize: imageSizes.some(([v]) => v === d.get('imageSize')) ? d.get('imageSize') : 'large', large: d.get('imageSize') !== 'normal', reduce: d.has('reduce'), tapSpeech: d.has('tapSpeech'), directSize: d.get('directSize') === '6' ? 6 : 12, assistSimple: d.has('assistSimple'), assistVoice: d.has('assistVoice') }));
                break;
            case 'wordForm': {
                let word = d.get('word').trim();
                if (!word)
                    return err('Escribe una palabra.');
                let w = p.custom.find(x => x.id === formMode.id), file = d.get('photo');
                let photo = (file === null || file === void 0 ? void 0 : file.size) ? yield resizePhoto(file) : d.has('remove') ? '' : (w === null || w === void 0 ? void 0 : w.photo) || '';
                let v = { id: (w === null || w === void 0 ? void 0 : w.id) || uid(), cat: 'Mis imágenes', word, icon: d.get('icon').trim() || '⭐', photo, catalogId: !(file === null || file === void 0 ? void 0 : file.size) && !d.has('remove') ? w === null || w === void 0 ? void 0 : w.catalogId : undefined };
                if (w)
                    Object.assign(w, v);
                else
                    p.custom.push(v);
                break;
            }
            case 'visibilityForm': {
                let visible = d.getAll('visible');
                p.settings.hidden = [...builtin, ...p.custom].filter(w => !essential(w.id) && !visible.includes(w.id)).map(w => w.id);
                phrase = phrase.filter(w => !p.settings.hidden.includes(w.id));
                break;
            }
            case 'sequenceForm': {
                let k = formMode.kind, steps = d.get('steps').split('\n').map(x => x.trim()).filter(Boolean).map(x => { let i = x.indexOf('|'); return i < 0 ? ['⭐', x] : [x.slice(0, i).trim() || '⭐', x.slice(i + 1).trim()]; });
                let name = d.get('name').trim();
                if (!name || !steps.length || steps.length > 30 || steps.some(s => s[0].length > 24 || !s[1] || s[1].length > 300))
                    return err('Ingresa 1 a 30 pasos válidos (máximo 300 caracteres por paso).');
                let r = p[k].find(x => x.id === formMode.id);
                if (r) {
                    r.name = name;
                    r.steps = steps;
                    if (k === 'routines')
                        for (let day of Object.values(p.done))
                            delete day[r.id];
                }
                else {
                    if (p[k].length >= 100)
                        return err('Máximo 100 elementos.');
                    p[k].push({ id: uid(), name, steps });
                }
                selectedRoutine = null;
                selectedStory = null;
                break;
            }
            case 'restoreForm': {
                let file = d.get('file');
                if (!(file === null || file === void 0 ? void 0 : file.size) || file.size > 10 * 1024 * 1024)
                    return err('Selecciona un respaldo de hasta 10 MB.');
                let next = validateBackup(JSON.parse(yield file.text()));
                try {
                    localStorage.setItem(KEY, JSON.stringify(next));
                }
                catch (_a) {
                    return err('No hay espacio para este respaldo. Los datos actuales no se reemplazaron.');
                }
                state = next;
                resetSelection();
                break;
            }
            default: return;
        }
        let saved = save();
        if ($('#modal').open)
            closeModal();
        render();
        if (saved)
            toast('Cambios guardados.');
    }
    catch (ex) {
        err(ex.message || 'No se pudo completar la operación.');
    }
}));
window.addEventListener('pagehide', silence);
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        if ($('#guideDialog').open)
            closeGuide();
        // R51: backgrounding pauses speech only; the validated session stays active.
    }
});
// Mi Mundo TEA: contextual help, no network requests or recording. Explicit user activation only.
const guideLibrary = {
    access: ['Elegir acceso', 'Hola, soy Mi Mundo TEA. Si quieres comunicarte, jugar o ver tus rutinas, elige acceso niño. Los padres y cuidadores entran por acceso padre. Los profesionales entran con su cuenta y aceptan la vinculación del cuidador.'],
    direct: ['Quiero decir', 'Toca una sola imagen y escucharás una frase completa. Puedes pedir agua, decir cómo te sientes, señalar dónde te duele, pedir una pausa o decir que no. Elige un tema para ver otras imágenes. Repetir dice lo último otra vez y Detener para la voz. Tú decides qué comunicar.'],
    home: ['Inicio', '¡Hola! Soy Mi Mundo TEA. Estoy aquí para acompañarte. ¿Quieres hablar, jugar o descansar? Tú eliges. Vamos a tu ritmo.'],
    talk: ['Mi comunicador', 'Toca una imagen para añadir una palabra a tu frase. Si activas voz automática, escucharás cada palabra al tocarla. Pulsa Hablar para escuchar toda la frase. Borrar quita la última palabra y Limpiar quita todas. El botón Números te permite elegir números del cero al cien. Puedes decir que no, pedir ayuda o hacer una pausa.'],
    letters: ['Mis letras', 'Toca una letra del abecedario para escuchar su nombre. Cada tarjeta muestra la letra mayúscula y minúscula. Puedes elegir el tamaño de las letras y detener la voz cuando quieras.'],
    numbers: ['Mis números', 'Toca un número y escucharás su nombre. Puedes cambiar el grupo de números para ver desde el cero hasta el cien. Usa Anteriores o Siguientes para avanzar. Si quieres, puedes practicar contando manzanas.'],
    routine: ['Mis rutinas', 'Elige una rutina. Mira las imágenes y lee o escucha cada paso. Pulsa el botón del altavoz para escucharlo. Marca un paso cuando lo hayas hecho. Puedes avanzar a tu ritmo o pedir ayuda.'],
    routineStep: ['Una rutina paso a paso', 'Mira los pasos de esta rutina. Puedes escuchar cada uno tocando su altavoz. Cuando termines un paso, toca Marcar. Si quieres, puedes volver a empezar. No hay prisa.'],
    emotion: ['Mis emociones', 'Cuéntame, ¿cómo te sientes hoy? Toca una imagen que se parezca a lo que sientes. Si no sabes, está bien. Puedes pedir silencio, ayuda, compañía o una pausa. Todas las emociones son válidas.'],
    calm: ['Mi espacio tranquilo', 'Este es un lugar para hacer una pausa. Puedes elegir cuánto tiempo quieres descansar o comenzar una guía suave de respiración. Si no te apetece, no tienes que hacerlo. Puedes detener la guía cuando quieras y cambiar los colores.'],
    explore: ['Toca y escucha', 'Toca cualquier imagen para escuchar su nombre. Puedes repetir todas las veces que quieras. No hay preguntas ni respuestas incorrectas.'],
    learn: ['Aprender jugando', 'Elige una actividad. Puedes unir imágenes y palabras, contar objetos o completar patrones. No hay cronómetro ni castigos. Puedes intentar otra vez, escuchar números y letras o volver cuando quieras.'],
    match: ['Asociar imágenes y palabras', 'Mira o escucha la pregunta. Toca la imagen que corresponda a la palabra. Si quieres probar otra respuesta, puedes hacerlo. Cuando estés listo, pasa a la siguiente actividad.'],
    count: ['Contar objetos', 'Mira las manzanas y cuéntalas una a una. Toca el número que corresponda. Escucharás el nombre del número. Puedes intentar otra vez si quieres.'],
    sequence: ['Completar patrones', 'Mira las imágenes de izquierda a derecha. Busca cuáles se repiten. Toca la imagen que creas que sigue. Puedes volver a intentarlo o salir de la actividad.'],
    stories: ['Historias visuales', 'Elige una historia para conocer lo que puede pasar en una situación. Mira las imágenes, pulsa Escuchar para oír la escena y Siguiente para continuar. Puedes volver atrás o descansar.'],
    storyStep: ['Leer una historia', 'Mira esta escena. Pulsa Escuchar si quieres oír el texto. Usa Anterior o Siguiente para recorrer la historia a tu ritmo. Puedes cerrar la historia cuando quieras.'],
    parent: ['Panel de padres y cuidadores', 'Aquí puedes crear y elegir perfiles, ajustar la accesibilidad, personalizar imágenes, rutinas e historias, y consultar los registros de uso. También puedes autorizar a un profesional con un PIN independiente. Selecciona un tema de ayuda para conocer los pasos.'],
    professional: ['Panel profesional', 'Aquí puedes personalizar el comunicador, las rutinas, las historias y las preferencias del perfil autorizado. Puedes consultar y exportar registros de uso. Los permisos, perfiles y respaldos los administra el padre o cuidador. Selecciona un tema para conocer los pasos.'],
    profiles: ['Perfiles infantiles', 'En Perfiles de este dispositivo, selecciona el perfil activo. Pulsa Nuevo para crear otro perfil o Renombrar para cambiar su nombre. Eliminar borra los datos de ese perfil, por lo que conviene respaldarlos primero.'],
    permissions: ['Permisos profesionales', 'En Acceso profesional, selecciona el perfil que quieres compartir en este dispositivo. Crea un PIN profesional distinto al tuyo, confírmalo y guarda. Puedes revocar este acceso cuando quieras.'],
    accessibility: ['Preferencias de accesibilidad', 'Elige el tema, el tamaño de texto e imágenes, la velocidad y el tono de voz. Puedes reducir las animaciones y activar la lectura al tocar imágenes. Pulsa Guardar preferencias y utiliza Probar voz para comprobarla.'],
    vocabulary: ['Comunicador personalizado', 'Pulsa Añadir imagen. Escribe una palabra o frase, elige un símbolo o añade una fotografía propia y guarda. También puedes editar o eliminar tus imágenes y seleccionar el vocabulario visible.'],
    materials: ['Rutinas e historias', 'Pulsa Crear en Rutinas o Historias visuales. Escribe un nombre y añade los pasos, uno por línea, con un símbolo, una barra vertical y su texto. Guarda el contenido. También puedes editar los materiales existentes.'],
    reports: ['Registros e informes', 'Los registros muestran frases reproducidas, rutinas finalizadas y actividades resueltas durante los últimos siete días. Pulsa Exportar informe CSV para guardar los registros. No son evaluaciones clínicas.'],
    backups: ['Privacidad y respaldos', 'Pulsa Exportar copia JSON para guardar un respaldo local de los perfiles y materiales. Puedes restaurarlo desde el mismo panel. Guarda el archivo en un lugar seguro, porque no está cifrado y puede contener información personal.']
};
let guideTopic = 'access', guideToken = 0;
function currentGuide() {
    if (screen === 'adult')
        return role === 'parent' ? 'parent' : 'professional';
    if (screen === 'routine' && selectedRoutine)
        return 'routineStep';
    if (screen === 'stories' && selectedStory)
        return 'storyStep';
    if (screen === 'learn' && game)
        return game.kind;
    return guideLibrary[screen] ? screen : 'home';
}
function guideTopics() { return role === 'parent' ? ['parent', 'profiles', 'permissions', 'accessibility', 'vocabulary', 'materials', 'reports', 'backups'] : role === 'professional' ? ['professional', 'accessibility', 'vocabulary', 'materials', 'reports'] : [currentGuide()]; }
// Locally embedded 3D-rendered frames. R33 composites only the mouth during speech.
const GUIDE_FRAMES = ["./media/76267adb3915969e6772.jpg", "./media/f2fd34b7befd9fe6addc.jpg", "./media/7322502ee9765148be4a.jpg", "./media/5de4a83d33bd965a04dc.jpg", "./media/1b510d7a74a9128f1e35.jpg", "./media/39fccce366a05cfb33b7.jpg"];
const R15_FRAMES = GUIDE_FRAMES.concat(["./media/60db3bde917c477433ce.jpg", "./media/490b8962e82f80fc1c41.jpg", "./media/c1a1400db9a0661ec12e.jpg", "./media/98330a717b567e5ab0bb.jpg", "./media/b303c07e77f4215d8a50.jpg", "./media/aec4c04b5983825f81df.jpg", "./media/6b3b850f5dca3a056bc8.jpg", "./media/e3a4f9dced1e871ec244.jpg", "./media/7093850db51bc2429377.jpg", "./media/7321048330730b92ea3f.jpg", "./media/9bea6e3bbce9c5530bf0.jpg", "./media/baa07b9dcf54fecb7968.jpg", "./media/6edd2224f5757725062e.jpg", "./media/fbc5d1e0561cba60d4f5.jpg", "./media/2c6ff117a7aa91a225ea.jpg", "./media/aec4c04b5983825f81df.jpg", "./media/b303c07e77f4215d8a50.jpg", "./media/98330a717b567e5ab0bb.jpg", "./media/c1a1400db9a0661ec12e.jpg", "./media/490b8962e82f80fc1c41.jpg", "./media/60db3bde917c477433ce.jpg", "./media/a08a0f683a1245b8cf76.jpg", "./media/97a01cfaca9d85dec6fb.jpg", "./media/ea8a258750dc7f6c66f6.jpg", "./media/ea8a258750dc7f6c66f6.jpg", "./media/97a01cfaca9d85dec6fb.jpg", "./media/a08a0f683a1245b8cf76.jpg", "./media/2c6ff117a7aa91a225ea.jpg", "./media/fbc5d1e0561cba60d4f5.jpg", "./media/6edd2224f5757725062e.jpg", "./media/31b9813d53251951e3ea.jpg", "./media/d0142592dcae79a7ef0a.jpg", "./media/ab6b798772741a4a94b9.jpg", "./media/57d9b9e2d4298b181389.jpg", "./media/195a64cf26ddf22752f9.jpg", "./media/e15efc304eb883019714.jpg"]);
const R15_TRANSITIONS = { "0-1": [6, 7, 8, 1], "1-2": [9, 10, 11, 2], "2-3": [12, 13, 14, 3], "3-4": [15, 16, 17, 4], "4-0": [18, 19, 20, 0], "2-1": [21, 22, 23, 1], "1-0": [24, 25, 26, 0], "0-5": [27, 28, 29, 5], "5-0": [30, 31, 32, 0], "0-4": [33, 34, 35, 4], "4-2": [36, 37, 38, 2], "2-0": [39, 40, 41, 0] };
let guideSpeechTarget = '', guideSpeechActive = false, r15IdleTimer = null, r15Prepared = false, r15Cache = [];
const r33LipLayers = !window.AndroidVoice && Boolean(window.CSS && CSS.supports('clip-path', 'inset(56% 27% 22% 27% round 38%)'));
function r15Sequence(keys) {
    let result = [];
    for (let i = 1; i < keys.length; i++)
        result = result.concat(R15_TRANSITIONS[keys[i - 1] + '-' + keys[i]] || [keys[i]]);
    return result;
}
function r15Prepare() {
    if (r15Prepared)
        return;
    r15Prepared = true;
    const warm=()=>[0,1,2,3,4,5,27,28,29,30,31,32].forEach(i=>{const im=new Image();im.src=R15_FRAMES[i];r15Cache.push(im);});
    if(window.requestIdleCallback)requestIdleCallback(warm,{timeout:3500});else setTimeout(warm,1200);
    if (r33LipLayers)
        for (let i = 1; i <= 4; i++)
            document.documentElement.style.setProperty('--r33-pose' + i, 'url("' + R15_FRAMES[i] + '")');
}
function r15CancelIdle() {
    if (r15IdleTimer !== null)
        clearTimeout(r15IdleTimer);
    r15IdleTimer = null;
}
function r15Paint(index, modalOnly = false) {
    const imgs = modalOnly ? Array.from(document.querySelectorAll('#guideDialog .avatar-3d')) : activeAvatars();
    imgs.forEach(img => {
        if (img.getAttribute('src') !== R15_FRAMES[index])
            img.setAttribute('src', R15_FRAMES[index]);
    });
}
function r15CanIdle() { return motionAllowed() && !document.hidden && !guideSpeechActive && $('#guideDialog').open; }
function r15ScheduleIdle() {
    r15CancelIdle();
    if (!r15CanIdle())
        return;
    r15Prepare();
    r15IdleTimer = setTimeout(() => {
        if (!r15CanIdle()) {
            r15IdleTimer = null;
            return;
        }
        let sequence = r15Sequence([0, 5, 0]), i = 0;
        function blink() {
            if (!r15CanIdle()) {
                r15IdleTimer = null;
                return;
            }
            if (i >= sequence.length) {
                r15Paint(0, true);
                r15ScheduleIdle();
                return;
            }
            r15Paint(sequence[i++], true);
            r15IdleTimer = setTimeout(blink, 42);
        }
        blink();
    }, 3200 + Math.random() * 2300);
}
function motionAllowed() {
    const settings = P().settings;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
        return false;
    if (typeof settings.avatarMotion === 'boolean')
        return settings.avatarMotion;
    return !settings.reduce;
}
function guideAvatar() { return `<span class="r33-avatar-box" aria-hidden="true"><img class="lumi-avatar avatar-3d" src="${GUIDE_FRAMES[0]}" alt="" aria-hidden="true" width="240" height="240">${r33LipLayers ? [1, 2, 3, 4].map(n => `<i class="r33-mouth-layer" data-pose="${n}"></i>`).join('') : ''}</span>`; }
function motionControl() { const enabled = motionAllowed(); return `<button type="button" data-act="guide-motion" class="outline small guide-motion-toggle" aria-pressed="${enabled}" ${window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'disabled title="Movimiento reducido por el dispositivo"' : ''}>${enabled ? 'Imagen fija' : 'Activar movimiento'}</button>`; }
function resetAvatarMotion() {
    r15CancelIdle();
    r33PaintMouth(0, 0);
    document.querySelectorAll('.avatar-3d').forEach(img => {
        if (img.getAttribute('src') !== GUIDE_FRAMES[0])
            img.setAttribute('src', GUIDE_FRAMES[0]);
    });
}
function mountHeaderAvatar() {
    const el = $('#guideAccess');
    if (!el.querySelector('.avatar-3d'))
        el.innerHTML = '<span class="avatar-orbit">' + guideAvatar() + '</span>';
    if (!el.parentElement.querySelector('.r33-access-brand'))
        el.insertAdjacentHTML('beforebegin', '<span class="r33-access-brand" data-r30-preserve><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M5 5v4l4 4v6m3-14v5l3 3v6m4-14v5l-3 3" stroke-linecap="round"/><circle cx="5" cy="4" r="1.6"/><circle cx="12" cy="4" r="1.6"/><circle cx="19" cy="4" r="1.6"/><circle cx="9" cy="20" r="1.6"/><circle cx="15" cy="20" r="1.6"/></svg><span class="r33-brand-es">Elige tu acceso</span><span class="r33-brand-en">Choose your access</span></span>');
    r15Prepare();
    document.body.classList.toggle('avatar-motion-enabled', motionAllowed());
}
function activeAvatars() {
    const imgs = Array.from(document.querySelectorAll('#guideAccess .avatar-3d,.r18-guide .avatar-3d,#r36WelcomeDialog .avatar-3d'));
    if (guideSpeechTarget === 'guide') {
        const modal = $('#guideDialog .avatar-3d');
        if (modal)
            imgs.push(modal);
    }
    return imgs;
}
function r33PaintMouth(amount, pose) {
    const strength = Math.round(amount * 40) / 40;
    const imgs = strength ? activeAvatars() : Array.from(document.querySelectorAll('.r33-avatar-box .avatar-3d'));
    const resolved = pose || (strength < .57 ? 4 : 2);
    const weights = [0, 0, 0, 0, 0];
    if (pose)
        weights[pose] = strength;
    else if (strength < .56)
        weights[4] = strength / .56;
    else {
        weights[4] = 1;
        weights[2] = (strength - .56) / .44;
    }
    imgs.forEach(img => {
        if (!r33LipLayers) {
            const src = GUIDE_FRAMES[strength ? resolved : 0];
            if (img.getAttribute('src') !== src)
                img.src = src;
            return;
        }
        const box = img.parentElement;
        if (strength)
            box.setAttribute('data-mouth', pose ? 'word' : 'audio');
        else
            box.removeAttribute('data-mouth');
        box.querySelectorAll('.r33-mouth-layer').forEach(layer => {
            const opacity = String(Math.round(weights[+layer.dataset.pose] * 100) / 100);
            if (layer.style.opacity !== opacity)
                layer.style.opacity = opacity;
        });
    });
}
function refreshAvatarMotion() {
    resetAvatarMotion();
    if (!motionAllowed() || document.hidden)
        return;
    if (!guideSpeechActive) {
        r15ScheduleIdle();
        return;
    }
    r33PaintMouth(r33Mouth, r33Pose);
}
function toggleGuideMotion() { P().settings.avatarMotion = !motionAllowed(); save(); document.querySelectorAll('[data-act=guide-motion]').forEach(control => { control.setAttribute('aria-pressed', String(motionAllowed())); control.textContent = motionAllowed() ? 'Imagen fija' : 'Activar movimiento'; }); mountHeaderAvatar(); refreshAvatarMotion(); }
document.addEventListener('visibilitychange', () => {
    if (document.hidden)
        resetAvatarMotion();
    else
        refreshAvatarMotion();
});
if (window.matchMedia) {
    const r33MotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const r33MotionChanged = () => { mountHeaderAvatar(); refreshAvatarMotion(); };
    if (r33MotionQuery.addEventListener)
        r33MotionQuery.addEventListener('change', r33MotionChanged);
    else if (r33MotionQuery.addListener)
        r33MotionQuery.addListener(r33MotionChanged);
}
function renderGuide() {
    const topics = guideTopics();
    if (!topics.includes(guideTopic))
        guideTopic = topics[0];
    const [title, description] = guideLibrary[guideTopic];
    $('#guideBody').innerHTML = `<div class="sectionhead"><div><div class="eyebrow">TU GUÍA VIRTUAL</div><h2 id="guideTitle">Mi Mundo TEA · ${esc(title)}</h2></div>${btn('✕', 'guide-close', 'aria-label="Cerrar ayuda"', 'outline small')}</div><div class="guide-intro r15-studio"><div class="r15-stage"><div class="r15-portrait">${guideAvatar()}</div><div class="r15-stage-caption"><span class="r15-status-dot"></span> <span>Mi Mundo TEA</span><span class="r15-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span></div></div><div class="guide-bubble"><div class="r15-kicker">TU COMPAÑERO DIGITAL</div><strong>Hola, soy Mi Mundo TEA</strong><p>Podemos aprender y comunicarnos juntos. Tú eliges.</p><span id="guideVoiceStatus" role="status">Listo para explicar</span><div class="r15-movement">${motionControl()}${btn('■ Detener voz', 'guide-stop', '', 'outline small')}</div></div></div>${topics.length > 1 ? `<label>Tema de ayuda<select id="guideTopic">${topics.map(k => `<option value="${k}" ${k === guideTopic ? 'selected' : ''}>${esc(guideLibrary[k][0])}</option>`).join('')}</select></label>` : ''}${role === 'child' ? r12GuidePanel() : ''}<p class="guide-text" id="guideText">${esc(description)}</p><div class="actions guide-actions">${btn('🔊 Repetir', 'guide-repeat', '', 'primary')}${btn('Volver al módulo', 'guide-close', '', 'outline')}</div><p class="muted guide-note">Puedes cerrar la ayuda en cualquier momento. Mi Mundo TEA solo habla cuando la solicitas.</p>`;
}
function guideVoiceState(token, status) {
    if (!r33Live(token))
        return;
    if (status === 'sync' || status === 'boundary' || status === 'fallback') {
        r33Mode = status === 'sync' ? 'clock' : status === 'boundary' ? 'boundary' : 'still';
        r33ClearMouth();
        return;
    }
    if (/^lip:(?:[0-9]|10)$/.test(status) || /^mouth:[0-3]$/.test(status)) {
        if (guideSpeechActive && r33Mode === 'clock')
            r33SetMouth(status.indexOf('lip:') === 0 ? Number(status.slice(4)) / 10 : Number(status.slice(6)) / 3);
        return;
    }
    const word = /^word:(\d+):(\d+)$/.exec(status);
    if (word) {
        if (!guideSpeechActive || r33Mode !== 'boundary')
            return;
        const cue = R33.wordCue(r33SpeechText, +word[1], +word[2], r33Rate);
        if (!cue)
            return;
        clearTimeout(r33WordTimer);
        r33SetMouth(.92, cue.pose);
        r33WordTimer = setTimeout(() => {
            if (r33Live(token))
                r33ClearMouth();
        }, cue.duration);
        return;
    }
    if (!['start', 'end', 'error', 'pause', 'buffering', 'waiting', 'sent'].includes(status))
        return;
    const d = $('#guideDialog'), speaking = status === 'start';
    if (!speaking)
        r33ClearMouth();
    guideSpeechActive = speaking;
    const welcome = $('.r38-welcome-guide');
    if (welcome && guideSpeechTarget === 'welcome') {
        welcome.classList.toggle('guide-speaking', speaking);
        const label = $('#r38WelcomeVoice');
        if (label)
            label.textContent = speaking ? (r30Lang === 'en' ? 'Speaking…' : 'Hablando…') : status === 'error' ? (r30Lang === 'en' ? 'Voice unavailable' : 'Voz no disponible') : status === 'waiting' ? (r30Lang === 'en' ? 'Preparing voice…' : 'Preparando voz…') : (r30Lang === 'en' ? 'Your virtual guide' : 'Tu asistente virtual');
    }
    $('#guideAccess').classList.toggle('guide-speaking', speaking);
    d.classList.toggle('guide-speaking', speaking && guideSpeechTarget === 'guide');
    const strip = $('.assist-strip');
    if (strip)
        strip.classList.toggle('guide-speaking', speaking && guideSpeechTarget === 'assist');
    refreshAvatarMotion();
    const label = $('#guideVoiceStatus');
    if (label && guideSpeechTarget === 'guide') {
        const en = r30Lang === 'en';
        label.textContent = ({ start: en ? 'Speaking…' : 'Explicando…', end: en ? 'Explanation finished' : 'Explicación finalizada',
            error: en ? 'Voice unavailable. You can read the text.' : 'Voz no disponible. Puedes leer el texto.',
            pause: en ? 'Voice paused' : 'Voz en pausa', buffering: en ? 'Waiting for audio…' : 'Esperando el audio…',
            waiting: en ? 'Preparing voice…' : 'Preparando la voz…', sent: en ? 'Sent to the device voice' : 'Explicación enviada a la voz del dispositivo' })[status];
    }
    if (guideSpeechTarget === 'manual')
        r39ManualState(status);
    if (status === 'end' || status === 'error' || status === 'sent') {
        guideSpeechTarget = '';
        r33SpeechText = '';
        r33Mode = 'still';
    }
}
function guideStopState() {
    if (guideSpeechTarget === 'manual')
        r39ManualState('stop');
    const welcome = $('.r38-welcome-guide');
    if (welcome) {
        welcome.classList.remove('guide-speaking');
        const label = $('#r38WelcomeVoice');
        if (label)
            label.textContent = r30Lang === 'en' ? 'Your virtual guide' : 'Tu asistente virtual';
    }
    guideToken++;
    guideSpeechActive = false;
    guideSpeechTarget = '';
    r33Mode = 'still';
    r33SpeechText = '';
    r33ClearMouth();
    resetAvatarMotion();
    $('#guideAccess').classList.remove('guide-speaking');
    const d = $('#guideDialog');
    if (d) {
        d.classList.remove('guide-speaking');
        if ($('#guideVoiceStatus'))
            $('#guideVoiceStatus').textContent = r30Lang === 'en' ? 'Voice stopped' : 'Voz detenida';
    }
    const strip = $('.assist-strip');
    if (strip)
        strip.classList.remove('guide-speaking');
}
function playGuide() {
    if (!$('#guideDialog').open)
        return;
    silence();
    guideSpeechTarget = 'guide';
    const token = guideToken;
    const intro = guideTopic === 'access' || guideTopic === 'home' ? guideTopic : '';
    speak(guideLibrary[guideTopic][1], token, P().settings, intro);
}
function playAssist() {
    const intro = screen === 'home' ? 'home-hint' : '';
    if (!$('.assist-strip')) {
        speak(assistText(), null, null, intro);
        return;
    }
    silence();
    guideSpeechTarget = 'assist';
    speak(assistText(), guideToken, P().settings, intro);
}
function openGuide() {
    r12AskResult = null;
    if ($('#modal').open || $('#guideDialog').open)
        return;
    guideTopic = currentGuide();
    renderGuide();
    $('#guideDialog').showModal();
    playGuide();
    if (!guideSpeechActive)
        r15ScheduleIdle();
}
function closeGuide() {
    silence();
    if ($('#guideDialog').open)
        $('#guideDialog').close();
    r15CancelIdle();
    $('#guideAccess').focus({ preventScroll: true });
}
$('#guideDialog').addEventListener('cancel', e => { e.preventDefault(); closeGuide(); });
window.mimundoGuideVoice = (token, status) => guideVoiceState(token, status);
// 1.0.9: accessible, optional guidance. No automated assessment or monitoring.
function simpleAssist() { return P().settings.assistSimple !== false; }
function patternName(v) { return ({ '🪥': 'cepillo de dientes', '🧼': 'jabón', '🍎': 'manzana', '🍌': 'plátano', '🔵': 'círculo azul', '🟢': 'círculo verde', '🌞': 'sol', '🌙': 'luna', '⭐': 'estrella' })[v] || 'imagen'; }
function photoFor(word) { const own = P().custom.find(w => w.photo && w.word.trim().toLowerCase() === word.toLowerCase() && !P().settings.hidden.includes(w.id)); const auto = r14Photo(word); return own || (auto ? { word, photo: auto.photo, catalogId: auto.id } : undefined); }
function learningImage(pair) { return image(photoFor(pair[1]) || { word: pair[1], icon: pair[0] }); }
function exploreItems() { const photos = P().custom.filter(w => w.photo && !P().settings.hidden.includes(w.id)); return [...photos.map(w => (Object.assign(Object.assign({}, w), { id: 'explore-photo-' + w.id }))), ...LEARN_PHOTO_WORDS.filter(word => !photoFor(word)).map((word, i) => ({ id: 'explore-real-' + i, icon: '📷', word }))]; }
function exploreView() { const items = exploreItems(), size = 6, pages = Math.max(1, Math.ceil(items.length / size)); photoPage = Math.max(0, Math.min(photoPage, pages - 1)); return btn('← Actividades', 'game-exit', '', 'outline') + heading('APRENDER', 'Toca y escucha', 'Elige cualquier imagen. No hay preguntas.') + `<div class="panel explore-status" id="exploreMessage" role="status">¿Qué quieres escuchar?</div><div class="board explore-board">${items.slice(photoPage * size, (photoPage + 1) * size).map(w => `<button class="pic" data-act="explore-say" data-id="${esc(w.id)}" aria-pressed="false">${image(w)}<strong>${esc(w.word)}</strong><span aria-hidden="true">🔊</span></button>`).join('')}</div>${pages > 1 ? `<div class="actions">${btn('← Anterior', 'explore-page', 'data-id="prev" ' + (photoPage === 0 ? 'disabled' : ''), 'outline')}<span>${photoPage + 1} / ${pages}</span>${btn('Siguiente →', 'explore-page', 'data-id="next" ' + (photoPage === pages - 1 ? 'disabled' : ''), 'primary')}</div>` : ''}`; }
function guidedRoutine(r, done) { const i = r.steps.findIndex((_, j) => !done.includes(j)), step = r.steps[i]; return btn('← Todas las rutinas', 'routine-back', '', 'outline') + heading('MI RUTINA', esc(r.name), `${done.length} de ${r.steps.length} pasos`) + `<div class="progress" role="progressbar" aria-label="Pasos completados" aria-valuemin="0" aria-valuemax="${r.steps.length}" aria-valuenow="${done.length}"><span style="width:${100 * done.length / r.steps.length}%"></span></div><section class="panel guided-step center">${step ? `<div class="eyebrow">PASO ${i + 1} DE ${r.steps.length}</div><div class="guided-picture">${image(photoFor(step[1]) || { icon: step[0], word: step[1] })}</div><h2>${esc(step[1])}</h2><div class="actions">${btn('🔊 Escuchar', 'routine-say', `data-index="${i}"`, 'outline')}${btn('✓ Ya terminé', 'routine-toggle', `data-index="${i}"`, 'primary')}</div>${r.steps[i + 1] ? `<p class="muted">Después: ${esc(r.steps[i + 1][1])}</p>` : ''}` : '<h2>✓ Terminaste la rutina.</h2><p>Puedes descansar o elegir otra actividad.</p>' + go('Ir a inicio', 'home', 'primary')}</section><div class="actions">${btn('Ver todos los pasos', 'routine-list', '', 'outline')}${btn('Volver a empezar', 'routine-reset', '', 'outline')}</div>`; }
function assistText() {
    var _a;
    if (screen === 'pictograms')
        return 'Elige un objeto. Puedes girarlo y escuchar su explicación.';
    if (screen === 'learn' && game) {
        if (game.kind === 'explore')
            return 'Toca una imagen para escuchar su nombre.';
        if (game.kind === 'match')
            return 'Busca ' + game.target[1] + '. Toca una imagen.';
        if (game.kind === 'count')
            return 'Cuenta las manzanas. Elige un número.';
        return 'Mira las imágenes. Elige la que sigue.';
    }
    if (screen === 'routine' && selectedRoutine) {
        const r = P().routines.find(x => x.id === selectedRoutine);
        if (r) {
            const done = ((_a = P().done[today()]) === null || _a === void 0 ? void 0 : _a[r.id]) || [];
            const i = r.steps.findIndex((_, j) => !done.includes(j));
            return i < 0 ? 'Terminaste. Puedes descansar.' : r.steps[i][1] + '. Cuando termines, toca Ya terminé.';
        }
    }
    if (screen === 'stories' && selectedStory)
        return 'Mira esta escena. Toca Escuchar si quieres.';
    return ({ home: 'Elige lo que quieres hacer.', direct: 'Toca una imagen para decir lo que necesitas.', talk: 'Toca una imagen. Puedes decir lo que quieras.', routine: 'Elige una rutina. Vamos a tu ritmo.', emotion: 'Cuéntame, ¿cómo te sientes hoy? Toca una imagen.', calm: 'Puedes descansar. Tú eliges.', learn: 'Elige una actividad o toca y escucha.', numbers: 'Toca un número para escucharlo.', letters: 'Toca una letra para escucharla.', stories: 'Elige una historia.' })[screen] || 'Estoy aquí si necesitas ayuda.';
}
function mountAssist() {
    const main = $('#main');
    if (!main || screen === 'access' || screen === 'adult')
        return;
    const strip = document.createElement('section');
    strip.className = 'assist-strip';
    strip.setAttribute('aria-label', 'Ayuda de Mi Mundo TEA');
    strip.innerHTML = `<div class="assist-content"><strong>Mi Mundo TEA</strong><span>${esc(assistText())}</span></div><div class="assist-actions">${btn('🔊 Escuchar', 'assist-say', '', 'outline')}${btn('🤚 Ayuda', 'assist-help', 'aria-label="Decir necesito ayuda"', 'outline')}${btn('■', 'silence', 'aria-label="Detener voz"', 'outline')}</div>`;
    if (screen === 'talk') {
        const scroll = $('.talk-scroll');
        if (scroll)
            scroll.prepend(strip);
    }
    else if (screen === 'home' && $('#homeAssistSlot')) {
        $('#homeAssistSlot').appendChild(strip);
        strip.querySelector('.assist-actions').innerHTML = btn('Preguntar a Mi Mundo TEA', 'r12-guide', '', 'primary') + btn('🔊 Escuchar', 'assist-say', '', 'outline') + btn('■', 'silence', 'aria-label="Detener voz"', 'outline') + motionControl();
    }
    else
        main.prepend(strip);
}
// Stable vertical scroll owner: main. No switching between nested scroll areas.
const talkPositions = new Map();
let renderedTalkKey = null, talkObserver = null;
function talkKey() { return JSON.stringify([state.active, cat, query]); }
function captureTalkPosition() {
    if (renderedTalkKey !== null && $('.talk-dock'))
        talkPositions.set(renderedTalkKey, $('#main').scrollTop);
}
function restoreTalkPosition() { renderedTalkKey = talkKey(); $('#main').scrollTop = talkPositions.get(renderedTalkKey) || 0; }
function fitTalkViewport() {
    if (screen !== 'talk' || role !== 'child')
        return;
    const main = $('#main'), dock = $('.talk-dock');
    if (!dock)
        return;
    const height = Math.ceil(dock.getBoundingClientRect().height);
    const compact = main.clientHeight - height < 140;
    main.classList.toggle('talk-compact', compact);
    main.style.setProperty('--dock-height', compact ? '0px' : height + 'px');
}
function disconnectTalkLayout() {
    if (talkObserver) {
        talkObserver.disconnect();
        talkObserver = null;
    }
    const main = $('#main');
    main.classList.remove('talk-compact');
    main.style.removeProperty('--dock-height');
}
function observeTalkLayout() {
    disconnectTalkLayout();
    fitTalkViewport();
    if (typeof ResizeObserver !== 'undefined') {
        talkObserver = new ResizeObserver(fitTalkViewport);
        talkObserver.observe($('#main'));
        talkObserver.observe($('.talk-dock'));
    }
}
window.addEventListener('resize', fitTalkViewport);
(_c = window.visualViewport) === null || _c === void 0 ? void 0 : _c.addEventListener('resize', fitTalkViewport);
function autoAssist() {
    if (role === 'child' && P().settings.assistVoice === true && screen !== 'calm')
        playAssist();
}
// R12: local 3D pictogram engine. Orthographic mesh renderer, no network or WebGL.
const R12_MODELS = {};
function r12Mesh(build) {
    const f = [];
    const add = (v, c) => f.push({ v, c });
    const box = (x, y, z, a, b, d, c) => { const v = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(p => [x + p[0] * a / 2, y + p[1] * b / 2, z + p[2] * d / 2]); [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]].forEach(q => add(q.map(i => v[i]), c)); };
    const lathe = (x, y, z, profile, c, n = 16, sz = 1) => {
        for (let j = 0; j < profile.length - 1; j++)
            for (let i = 0; i < n; i++) {
                const point = (k, t) => [x + profile[k][0] * Math.cos(t), y + profile[k][1], z + profile[k][0] * Math.sin(t) * sz];
                let a = i * 2 * Math.PI / n, b = (i + 1) * 2 * Math.PI / n;
                add([point(j, a), point(j, b), point(j + 1, b), point(j + 1, a)], c);
            }
    };
    const ball = (x, y, z, rx, ry, rz, c) => lathe(x, y, z, Array.from({ length: 11 }, (_, i) => [rx * Math.sin(Math.PI * i / 10), -ry * Math.cos(Math.PI * i / 10)]), c, 16, rz / rx);
    const cyl = (x, y, z, r, h, c, r2 = r) => lathe(x, y, z, [[0, -h / 2], [r, -h / 2], [r2, h / 2], [0, h / 2]], c);
    build({ add, box, ball, cyl, lathe });
    return f;
}
function r12Model(id, title, desc, phrase, build) { R12_MODELS[id] = { id, title, desc, phrase, mesh: r12Mesh(build) }; }
r12Model('agua', 'Agua', 'El agua está dentro del vaso. Puedes beber cuando tengas sed.', 'Quiero tomar agua.', ({ lathe, cyl }) => { lathe(0, 0, 0, [[0, -.75], [.48, -.75], [.64, .75], [.52, .75], [.39, -.6], [0, -.6]], '#a3d8ed'); cyl(0, -.12, 0, .42, .92, '#349bd2', .54); lathe(0, 0, 0, [[.52, .75], [.64, .75], [.64, .69], [.52, .69]], '#e2f8ff'); });
r12Model('manzana', 'Manzana', 'Es una fruta. Tiene piel, pulpa y un tallo.', 'Quiero una manzana.', ({ ball, cyl }) => { ball(-.16, -.04, 0, .64, .69, .63, '#e84e57'); ball(.17, -.04, 0, .64, .69, .63, '#e84e57'); cyl(0, .72, 0, .065, .32, '#785134'); ball(.28, .78, 0, .28, .075, .15, '#459d61'); });
r12Model('pelota', 'Pelota', 'Es redonda. Puedes hacerla rodar y jugar con ella.', 'Quiero jugar con la pelota.', ({ lathe }) => {
    const p = Array.from({ length: 11 }, (_, i) => [.78 * Math.sin(Math.PI * i / 10), -.78 * Math.cos(Math.PI * i / 10)]);
    for (let i = 0; i < 10; i++)
        lathe(0, 0, 0, p.slice(i, i + 2), ['#eb824b', '#f4bc5d', '#f6d46f', '#6a9cda', '#6a9cda'][Math.floor(i / 2)], 20);
});
r12Model('jabon', 'Jabón', 'El jabón y el agua ayudan a limpiar las manos.', 'Necesito lavarme las manos.', ({ box, ball }) => { box(0, -.15, 0, 1.25, .46, .8, '#79b9e4'); ball(0, .08, 0, .63, .22, .4, '#a8d8ef'); ball(-.36, .46, 0, .16, .16, .16, '#ceeaff'); ball(.23, .64, .1, .12, .12, .12, '#e3f4ff'); });
r12Model('cepillo', 'Cepillo de dientes', 'Tiene un mango y cerdas. Sirve para limpiar los dientes.', 'Quiero lavarme los dientes.', ({ box, ball }) => {
    box(0, -.25, 0, .22, 1.25, .23, '#4489c8');
    ball(0, -.82, 0, .11, .14, .115, '#4489c8');
    box(0, .55, 0, .32, .49, .2, '#447eb3');
    for (let x of [-.1, 0, .1])
        for (let y of [.42, .55, .68])
            box(x, y, .18, .065, .085, .23, '#eaf6ff');
});
r12Model('libro', 'Libro', 'Tiene páginas. Puedes abrirlo para leer o mirar imágenes.', 'Quiero leer un cuento.', ({ box }) => { box(0, 0, 0, 1.15, 1.45, .28, '#7f64bd'); box(.07, 0, .02, 1.02, 1.32, .22, '#fff5dc'); box(0, 0, .17, 1.18, 1.49, .09, '#9176d0'); box(0, 0, -.17, 1.18, 1.49, .09, '#7955b3'); box(-.57, 0, 0, .13, 1.49, .39, '#67479a'); box(.04, .19, .23, .69, .38, .025, '#ffe3a0'); });
r12Model('casa', 'Casa', 'Es un lugar donde podemos vivir. Tiene techo, puerta y ventanas.', 'Quiero ir a casa.', ({ box, add }) => { box(0, -.27, 0, 1.25, 1.05, 1, '#eecf98'); const a = [-.76, .25, -.65], b = [.76, .25, -.65], c = [0, .98, -.65], d = [-.76, .25, .65], e = [.76, .25, .65], f = [0, .98, .65]; [[a, b, c], [d, f, e], [a, d, f, c], [b, c, f, e], [a, b, e, d]].forEach(v => add(v, '#d16b65')); box(0, -.52, .52, .32, .56, .05, '#946644'); box(-.42, -.12, .53, .24, .28, .06, '#80b8db'); box(.42, -.12, .53, .24, .28, .06, '#80b8db'); });
r12Model('cama', 'Cama', 'La cama tiene colchón y almohada. Sirve para descansar.', 'Necesito descansar.', ({ box, ball }) => {
    box(0, -.43, 0, 1.12, .32, 1.6, '#b58b64');
    box(0, -.12, 0, 1.08, .3, 1.54, '#f4f0e5');
    box(0, .03, .25, 1.1, .13, 1.03, '#75b7b1');
    box(0, -.05, -.82, 1.18, .88, .13, '#bd9671');
    ball(0, .11, -.55, .43, .16, .25, '#ffffff');
    for (let x of [-.43, .43])
        for (let z of [-.65, .65])
            box(x, -.68, z, .13, .27, .13, '#8a674a');
});
r12Model('leche', 'Leche', 'La leche es una bebida. Este es un envase de leche.', 'Quiero tomar leche.', ({ box, cyl }) => { box(0, -.12, 0, .76, 1.38, .64, '#f5f5e9'); box(0, .07, .33, .77, .51, .025, '#6ea3d4'); box(0, .57, 0, .76, .15, .64, '#90b9dc'); cyl(0, .73, 0, .19, .18, '#487ab1'); });
r12Model('pan', 'Pan', 'Es un alimento. Puedes pedir un trozo de pan.', 'Quiero comer pan.', ({ ball, box }) => {
    ball(0, 0, 0, .72, .48, .58, '#c88542');
    ball(0, .1, .02, .68, .43, .55, '#dfa65d');
    for (let x of [-.33, 0, .33])
        box(x, .44, 0, .07, .045, .5, '#f3cf95');
});
r12Model('lapiz', 'Lápiz', 'Sirve para dibujar o escribir. Tiene una punta.', 'Quiero dibujar.', ({ lathe, cyl }) => { lathe(0, 0, 0, [[0, -.94], [.16, -.6], [.16, .68], [0, .68]], '#f4c14d', 8); lathe(0, 0, 0, [[0, -.94], [.16, -.6]], '#dbb080', 8); lathe(0, 0, 0, [[0, -.94], [.045, -.84]], '#454a55', 8); cyl(0, .72, 0, .16, .13, '#b4bbc3'); cyl(0, .85, 0, .16, .16, '#e994a6'); });
r12Model('bano', 'Baño', 'Este es un inodoro. Puedes pedir ir al baño.', 'Necesito ir al baño.', ({ box, ball, lathe, cyl }) => { box(0, .24, -.47, .76, 1.1, .44, '#e4edf1'); box(0, .82, -.47, .82, .1, .49, '#f8fbfc'); ball(0, -.18, .14, .47, .43, .62, '#e9f0f2'); cyl(0, -.62, .05, .28, .4, '#dbe5ea'); lathe(0, .16, .14, [[.3, 0], [.47, 0], [.47, .09], [.3, .09], [.3, 0]], '#ffffff', 20, 1.3); ball(0, .14, .14, .29, .035, .39, '#91b8c8'); });
r12Model('audifonos', 'Audífonos', 'Cubren los oídos. Pueden ayudar a reducir algunos ruidos.', 'Quiero mis audífonos.', ({ box, ball }) => {
    for (let i = 0; i < 17; i++) {
        let t = Math.PI * i / 16;
        ball(.62 * Math.cos(t), .09 + .66 * Math.sin(t), 0, .105, .105, .15, '#6576b4');
    }
    for (let x of [-.62, .62]) {
        box(x, -.17, 0, .15, .49, .34, '#6576b4');
        ball(x, -.35, 0, .21, .34, .32, '#394a78');
        ball(x * .81, -.35, 0, .12, .28, .26, '#99a8d2');
    }
});
r12Model('mochila', 'Mochila', 'Tiene compartimentos para llevar materiales.', 'Necesito mi mochila.', ({ box, ball }) => {
    ball(0, .03, 0, .55, .72, .35, '#5b9cc7');
    box(0, -.12, 0, .98, .83, .59, '#5b9cc7');
    ball(0, -.32, .34, .39, .3, .15, '#98c4de');
    box(0, .78, 0, .33, .11, .12, '#456f9b');
    for (let x of [-.38, .38])
        box(x, -.03, -.39, .14, .95, .13, '#456f9b');
});
const r12Aliases = { 'agua': 'agua', 'manzana': 'manzana', 'pelota': 'pelota', 'jabon': 'jabon', 'lavar manos': 'jabon', 'manos': 'jabon', 'cepillo de dientes': 'cepillo', 'lavar dientes': 'cepillo', 'libro': 'libro', 'cuento': 'libro', 'leer': 'libro', 'casa': 'casa', 'cama': 'cama', 'descanso': 'cama', 'descansar': 'cama', 'dormir': 'cama', 'leche': 'leche', 'pan': 'pan', 'lapiz': 'lapiz', 'dibujar': 'lapiz', 'bano': 'bano', 'audifonos': 'audifonos', 'mochila': 'mochila', 'preparar mochila': 'mochila' };
function r12Norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }
function r12Find(s) { return R12_MODELS[r12Aliases[r12Norm(s)]]; }
const r12Cache = {};
function r12Svg(m, angle = .48, tilt = .29) { const co = Math.cos(angle), si = Math.sin(angle), ct = Math.cos(tilt), st = Math.sin(tilt); const rot = p => { let x = p[0] * co + p[2] * si, z = -p[0] * si + p[2] * co; return [x, p[1] * ct - z * st, p[1] * st + z * ct]; }; const polys = m.mesh.map(f => { const v = f.v.map(rot), a = v[0], b = v[1], c = v[2], u = b.map((q, i) => q - a[i]), w = c.map((q, i) => q - a[i]); const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], len = Math.hypot(...n) || 1; let light = .72 + .28 * Math.abs((-.35 * n[0] + .65 * n[1] + .67 * n[2]) / len), rgb = [1, 3, 5].map(i => Math.min(255, Math.round(parseInt(f.c.slice(i, i + 2), 16) * light))); return { z: v.reduce((s, p) => s + p[2], 0) / v.length, fill: `rgb(${rgb.join(',')})`, p: v.map(p => `${(80 + p[0] * 65).toFixed(1)},${(78 - p[1] * 65).toFixed(1)}`).join(' ') }; }).sort((a, b) => a.z - b.z); return `<svg class="r12-object" viewBox="0 0 160 160" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><ellipse cx="80" cy="139" rx="47" ry="9" fill="#465770" opacity=".12"/>${polys.map(p => `<polygon points="${p.p}" fill="${p.fill}" stroke="${p.fill}" stroke-width=".5"/>`).join('')}</svg>`; }
function r12Thumb(m) { return r12Cache[m.id] || (r12Cache[m.id] = r12Svg(m)); }
let r12Selected = '', r12Angle = .48, r12Tilt = .29, r12Filter = '', r12AskResult = null;
function r12Pictograms() {
    const items = Object.values(R12_MODELS).filter(m => !r12Filter || (r12Norm(m.title + ' ' + m.desc).includes(r12Norm(r12Filter)) || r12Norm(r30Text(m.title) + ' ' + r30Text(m.desc)).includes(r12Norm(r12Filter))));
    const m = R12_MODELS[r12Selected];
    if (m)
        return `${btn('← Todos los pictogramas', 'r12-back', '', 'outline')}<div class="r12-detail"><section class="r12-stage" aria-label="Modelo tridimensional de ${esc(m.title)}"><div id="r12Model" tabindex="0" role="img" aria-label="${esc(m.title)}. Usa flechas o botones para girar.">${r12Svg(m, r12Angle, r12Tilt)}</div><div class="r12-turn">${btn('← Girar', 'r12-rotate', 'data-id="-1"', 'outline')}${btn('Centrar', 'r12-rotate', 'data-id="0"', 'outline')}${btn('Girar →', 'r12-rotate', 'data-id="1"', 'outline')}</div></section><section class="panel r12-info"><div class="eyebrow">EXPLORA EN 3D</div><h1>${esc(m.title)}</h1><p>${esc(m.desc)}</p><button class="primary" data-act="r12-explain">🔊 Escuchar explicación</button><div class="r12-phrase"><strong>Lo que puedo decir</strong><p>${esc(m.phrase)}</p><button class="outline" data-act="r12-phrase">🔊 Decir esta frase</button></div></section></div>`;
    return heading('MI MUNDO VISUAL', 'Pictogramas 3D', 'Elige un objeto, escúchalo y míralo desde diferentes lados.') + `<label class="r12-search">Buscar pictograma<input id="r12Search" type="search" value="${esc(r12Filter)}" placeholder="Ej. agua, casa o pelota"></label><div class="r12-gallery" id="r12Gallery">${r12Cards(items)}</div>`;
}
function r12Cards(items) { return items.length ? items.map(m => `<button class="r12-pic" data-act="r12-model" data-id="${m.id}"><span class="r12-visual">${r12Thumb(m)}</span><strong>${esc(m.title)}</strong><small>Ver y escuchar</small></button>`).join('') : '<p>No encontramos ese objeto. Prueba otra palabra.</p>'; }
function r12Draw() {
    let m = R12_MODELS[r12Selected], el = $('#r12Model');
    if (m && el)
        el.innerHTML = r12Svg(m, r12Angle, r12Tilt);
}
const r12Intents = [
    ['agua', 'agua|sed|beber|tomar agua', 'Puedes decir: Quiero tomar agua.', 'direct', ['Toca o muestra el pictograma de agua.', 'Di: Quiero tomar agua.', 'Pide ayuda a un adulto si la necesitas.']],
    ['comida', 'hambre|comer|comida|alimento', 'Puedes decir: Tengo hambre.', 'direct', ['Muestra la imagen de comida.', 'Di: Tengo hambre.', 'Elige lo que quieres comer con tu cuidador.']],
    ['bano', 'bano|inodoro|pipi|caca', 'Puedes decir: Necesito ir al baño.', 'direct', ['Muestra el pictograma del baño.', 'Di: Necesito ir al baño.', 'Pide ayuda si la necesitas.']],
    ['descanso', 'descansar|descanso|dormir|sueno|cansado|cansada', 'Puedes pedir un descanso.', 'calm', ['Di: Necesito descansar.', 'Elige un lugar tranquilo con tu cuidador.', 'Puedes volver cuando quieras.']],
    ['ayuda', 'ayuda|duele|dolor|herida|enfermo|enferma|lastime|mal', 'Puedes pedir ayuda a un adulto de confianza.', 'direct', ['Di: Necesito ayuda.', 'Muestra dónde te duele o qué necesitas.', 'Busca a un adulto de confianza.']],
    ['calma', 'ruido|silencio|calma|abruma|tranquilo|tranquila|miedo|asustado|asustada', 'Puedes pedir un lugar con menos estímulos.', 'calm', ['Di: Necesito una pausa.', 'Si quieres, busca un lugar tranquilo con tu cuidador.', 'Puedes volver cuando estés listo o lista.']],
    ['emociones', 'triste|feliz|enojado|enojada|emocion|emociones|siento|sentir', 'Puedes mostrar cómo te sientes. Todas las emociones son válidas.', 'emotion', ['Abre Mis emociones.', 'Elige la imagen que más se parece a cómo te sientes.', 'Puedes compartirla o guardarla para ti.']],
    ['rutina', 'rutina|dientes|manos|lavar|ducha|vestir', 'Puedes seguir una actividad paso a paso.', 'routine', ['Abre Mi rutina.', 'Elige una actividad.', 'Avanza cuando tú quieras.']],
    ['aprender', 'aprender|jugar|pictograma|pictogramas|objeto|objetos', 'Podemos explorar imágenes juntos.', 'pictograms', ['Elige un pictograma.', 'Escucha su explicación.', 'Gíralo para verlo de otros lados.']],
    ['comunicar', 'comunicar|hablar|frase|decir', 'Puedes formar una frase con imágenes.', 'talk', ['Elige las imágenes que quieras.', 'Revisa tu frase.', 'Toca Hablar para escucharla.']]
];
const r12Negative = ['negativo', '', 'Puedes decir que no. No tienes que aceptar algo que no quieres.', 'direct', ['Abre Quiero decir.', 'Elige No o No quiero.', 'Pide ayuda a un adulto de confianza si la necesitas.']];
function r12Reply(s) {
    let q = r12Norm(s);
    if (r30Lang === 'en') {
        if (/\b(don t want|do not want|don t like|do not like)\b/.test(q))
            return r12Negative;
        const intents = [['agua', 'water|thirsty|drink'], ['comida', 'hungry|food|eat'], ['bano', 'toilet|bathroom|pee'], ['descanso', 'rest|sleep|tired'], ['ayuda', 'help|hurt|pain|injury|sick'], ['calma', 'noise|quiet|scared|overwhelmed|calm'], ['emociones', 'sad|happy|angry|feel|emotion'], ['rutina', 'routine|teeth|hands|wash'], ['aprender', 'learn|play|picture|object'], ['comunicar', 'communicate|speak|sentence|say']];
        const hit = intents.find(([k, words]) => words.split('|').some(w => (' ' + q + ' ').includes(' ' + w + ' ')));
        if (hit)
            return r12Intents.find(x => x[0] === hit[0]);
    }
    if (/\b(no quiero|no me gusta|no necesito)\b/.test(q))
        return r12Negative;
    let hit = r12Intents.find(r => r[1].split('|').some(k => (' ' + q + ' ').includes(' ' + k + ' ')));
    return hit || ['otro', '', 'No estoy segura de lo que necesitas. Puedes elegir una imagen o pedir ayuda a una persona de confianza.', 'direct', ['Elige una imagen que muestre lo que necesitas.', 'También puedes pedir ayuda.']];
}
function r12Ask(s) {
    if (role !== 'child' || !$('#guideDialog').open)
        return;
    if (!String(s || '').trim())
        return;
    r12AskResult = r12Reply(s);
    r12RenderReply();
    r12SpeakReply();
}
function r12RenderReply() {
    let r = r12AskResult, out = $('#r12Reply');
    if (!r || !out)
        return;
    let m = R12_MODELS[r[0]] || R12_MODELS[r[0] === 'descanso' ? 'cama' : ''];
    out.innerHTML = `<div class="r12-answer">${m ? `<span class="r12-answer-pic">${r12Thumb(m)}</span>` : ''}<div><strong>${esc(r[2])}</strong><ol>${r[4].map(t => `<li>${esc(t)}</li>`).join('')}</ol></div></div><div class="actions">${btn('🔊 Repetir respuesta', 'r12-reply-say', '', 'outline')}${btn('Ir a la actividad', 'r12-open-target', '', 'primary')}</div>`;
}
function r12SpeakReply() {
    if (!r12AskResult)
        return;
    silence();
    guideSpeechTarget = 'guide';
    guideVoiceState(guideToken, 'waiting');
    speak(r12AskResult[2] + ' ' + r12AskResult[4].join(' '), guideToken, P().settings);
}
function r12GuidePanel() { return `<section class="r12-chat"><h3>¿Qué necesitas?</h3><p>Elige una imagen o escribe una pregunta. La ayuda funciona sin internet.</p><div class="r12-quick">${[['agua', 'Agua'], ['bano', 'Baño'], ['comida', 'Comida'], ['descanso', 'Descanso'], ['ayuda', 'Ayuda'], ['emociones', 'Emociones']].map(([k, t]) => `<button data-act="r12-ask" data-id="${k}" class="outline">${R12_MODELS[k] ? r12Thumb(R12_MODELS[k]) : `<span aria-hidden="true">${({ comida: '🍽️', descanso: '🛏️', ayuda: '🤚', emociones: '😊' })[k]}</span>`}${t}</button>`).join('')}</div><div class="r12-ask-row"><label class="r12-ask-label">Escribe aquí<input id="r12Question" maxlength="160" placeholder="Ej. Quiero agua" autocomplete="off"></label><button class="primary" data-act="r12-send">Preguntar <span aria-hidden="true">→</span></button></div><div id="r12Reply" role="status" aria-live="polite"></div></section>`; }
function r12Action(a, b) {
    var _a;
    if (role !== 'child')
        return;
    let id = b.dataset.id, m = R12_MODELS[r12Selected];
    switch (a) {
        case 'r12-model':
            if (screen !== 'pictograms' || !R12_MODELS[id])
                return;
            r12Selected = id;
            r12Angle = .48;
            r12Tilt = .29;
            render();
            speak(R12_MODELS[id].title);
            break;
        case 'r12-back':
            r12Selected = '';
            render();
            break;
        case 'r12-rotate':
            if (!m || screen !== 'pictograms')
                return;
            r12Angle = id === '0' ? .48 : r12Angle + Number(id) * .5;
            r12Tilt = .29;
            r12Draw();
            break;
        case 'r12-explain':
            if (m)
                speak(m.title + '. ' + m.desc);
            break;
        case 'r12-phrase':
            if (m)
                speak(m.phrase);
            break;
        case 'r12-ask':
            r12Ask(id === 'bano' ? 'baño' : id === 'descanso' ? 'descansar' : id);
            break;
        case 'r12-send':
            r12Ask((_a = $('#r12Question')) === null || _a === void 0 ? void 0 : _a.value);
            break;
        case 'r12-reply-say':
            r12SpeakReply();
            break;
        case 'r12-open-target':
            if (r12AskResult) {
                let t = r12AskResult[3];
                closeGuide();
                if (t === 'direct') {
                    directCat = 'Inicio';
                    directPage = 0;
                }
                navigate(t);
            }
            break;
        case 'r12-guide':
            openGuide();
            break;
    }
}
document.addEventListener('keydown', e => {
    if (e.target.id === 'r12Question' && e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        r12Ask(e.target.value);
    }
});
if (window.matchMedia) {
    const pref = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => { mountHeaderAvatar(); document.querySelectorAll('[data-act=guide-motion]').forEach(b => { b.disabled = pref.matches; b.setAttribute('aria-pressed', String(motionAllowed())); b.textContent = motionAllowed() ? 'Imagen fija' : 'Activar movimiento'; }); refreshAvatarMotion(); };
    if (pref.addEventListener)
        pref.addEventListener('change', sync);
    else if (pref.addListener)
        pref.addListener(sync);
}
document.addEventListener('input', e => {
    if (e.target.id === 'r12Search') {
        r12Filter = e.target.value;
        $('#r12Gallery').innerHTML = r12Cards(Object.values(R12_MODELS).filter(m => (r12Norm(m.title + ' ' + m.desc).includes(r12Norm(r12Filter)) || r12Norm(r30Text(m.title) + ' ' + r30Text(m.desc)).includes(r12Norm(r12Filter)))));
    }
});
document.addEventListener('keydown', e => {
    if (e.target.id === 'r12Question' && e.key === 'Enter') {
        e.preventDefault();
        r12Ask(e.target.value);
    }
    if (e.target.id === 'r12Model' && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
            r12Angle += e.key === 'ArrowLeft' ? -.25 : .25;
        else
            r12Tilt = Math.max(-.8, Math.min(.8, r12Tilt + (e.key === 'ArrowUp' ? .15 : -.15)));
        r12Draw();
    }
});
let r12Drag = null;
document.addEventListener('pointerdown', e => {
    let el = e.target.closest('#r12Model');
    if (el) {
        r12Drag = { x: e.clientX, y: e.clientY, el };
        if (el.setPointerCapture)
            el.setPointerCapture(e.pointerId);
    }
});
document.addEventListener('pointermove', e => {
    if (!r12Drag)
        return;
    r12Angle += (e.clientX - r12Drag.x) * .013;
    r12Tilt = Math.max(-.8, Math.min(.8, r12Tilt + (e.clientY - r12Drag.y) * .01));
    r12Drag.x = e.clientX;
    r12Drag.y = e.clientY;
    r12Draw();
});
for (const ev of ['pointerup', 'pointercancel'])
    document.addEventListener(ev, () => { r12Drag = null; });
guideLibrary.pictograms = ['Pictogramas 3D', 'Elige un objeto. Puedes girarlo y escuchar su explicación.'];
function r12HomeArt(id) { let m = R12_MODELS[({ direct: 'agua', talk: 'libro', routine: 'mochila', emotion: '', calm: 'audifonos', learn: 'pelota', numbers: '', letters: 'lapiz', stories: 'libro', pictograms: 'casa' })[id]]; return m ? r12Thumb(m) : menuIcon(id); }
const R18_LOGO = "./media/ba0145bc3c8c8d2bc35b.webp";
// R18 - adapted from TV-ALE search protocol; no automatic tracking or remote playback.
const r18Connection = { "url": "https://script.google.com/macros/s/AKfycbxJ3623E2v93_7L2GFP6jrSsPlEHOANll9IVTZ2wrecrDAX9BB9XWfYwldi9a3OLVUp/exec", "secret": "0d06fa73f9674db6baaff6b9fc66b11d2cbf1e4eb480434c9e5af04ec5ceb780" };
const r18Id = /^[A-Za-z0-9_-]{11}$/;
let r18Results = [], r18Next = '', r18Query = '', r18Busy = false, r18Req = null, r18Page = 1;
function r18Extract(value) {
    value = String(value || '').trim();
    if (r18Id.test(value))
        return value;
    try {
        const u = new URL(value);
        if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.port)
            return '';
        const p = u.pathname.split('/');
        let id = u.hostname === 'youtu.be' ? p[1] : ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(u.hostname) ? (u.pathname === '/watch' ? u.searchParams.get('v') : ['embed', 'shorts', 'live'].includes(p[1]) ? p[2] : '') : '';
        return r18Id.test(id || '') ? id : '';
    }
    catch (_a) {
        return '';
    }
}
function r18List() { return Array.isArray(P().calmVideos) ? P().calmVideos.filter(v => v && r18Id.test(v.id) && typeof v.label === 'string').slice(0, 150) : []; }
function r18Adult() { return role === 'parent' && adult && screen === 'adult'; }
function r18Stop() {
    var _a, _b;
    r25Active = null;
    const local = $('#r19LocalAudio');
    if (local) {
        local.pause();
        local.currentTime = 0;
    }
    const f = $('#r18Player');
    if (f)
        f.replaceChildren();
    try {
        (_b = (_a = window.AndroidVoice) === null || _a === void 0 ? void 0 : _a.closeVideo) === null || _b === void 0 ? void 0 : _b.call(_a);
    }
    catch (_c) { }
}
function r18Allowed() { return P().settings.calmMedia !== false; }
function r19Child() { return role === 'child' && screen === 'calm' && r18Allowed(); }
function r19Online() { return r19Child() && P().settings.calmSearchReady === true; }
function r19CanSearch() { return P().settings.calmSearchReady === true && (r18Adult() || r19Online()); }
function r19Fold(v) { return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
let r19Remote = [], r19Profile = '';
function r18Cards(items, adultMode = false) { return items.length ? `<div class="r18-media-grid">${items.map(v => `<article class="r18-video-card"><div class="r18-video-art" aria-hidden="true">▶</div><strong>${esc(v.label)}</strong><div class="actions"><button type="button" data-r18="play" data-video="${v.id}" class="primary" ${r22Rejected.has(v.id) ? 'disabled' : ''}>${r22Rejected.has(v.id) ? 'No disponible' : adultMode ? 'Revisar video' : '▶ Reproducir'}</button>${adultMode ? `<button type="button" data-r18="remove" data-video="${v.id}" class="outline">Quitar</button>` : ''}</div></article>`).join('')}</div>` : '<p>No hay videos guardados todavía.</p>'; }
const R19_MELODY = "data:audio/mpeg;base64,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VVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/82TE9B6kOUwMCYYMVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/82TEfAAAA0gAAAAAVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/82TEfAAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU=";
function r18Media() { return `<section class="panel r18-media r19-music"><div class="r18-media-heading"><span class="r18-media-mark" aria-hidden="true">♫</span><div><h2>Mi música</h2><p>Escucha lo que te gusta, a tu ritmo.</p></div></div>${r18Allowed() ? `<form id="r19ChildSearch" class="r19-search"><label for="r19Q">Busca una canción o música</label><div class="r19-search-row"><input id="r19Q" name="q" type="search" maxlength="100" placeholder="Ej. piano, canciones, lluvia" autocomplete="off"><button type="submit" class="primary">Buscar</button></div></form><div class="r19-presets" aria-label="Búsquedas rápidas">${['Piano', 'Música suave', 'Naturaleza', 'Canciones infantiles'].map(q => `<button type="button" class="outline" data-r18="preset" data-query="${q}">${q}</button>`).join('')}</div><div id="r18Player" aria-live="polite"></div><div class="r19-offline"><strong>Melodía suave · sin internet</strong><audio id="r19LocalAudio" controls loop preload="none" src="${R19_MELODY}"></audio><small>Puedes escucharla o detenerla cuando quieras.</small></div><div id="r18Status" role="status">${r19Online() ? 'Busca música en YouTube o en tus favoritos.' : 'Busca en tus canciones guardadas. La conexión en línea requiere configurar el servicio una sola vez.'}</div><div id="r18Results"></div><h3>Mi selección</h3><div id="r19Saved">${r18Cards(r18List())}</div>` : '<p>Tu padre o cuidador desactivó el reproductor.</p><div id="r18Player"></div>'}<small>Contenido de YouTube · necesita internet. Puede mostrar publicidad y recomendaciones. La música no se inicia sola.</small></section>`; }
function r19Local(q) {
    const h = $('#r19Saved');
    if (h)
        h.innerHTML = r18Cards(r18List().filter(v => r19Fold(v.label).includes(r19Fold(q))));
}
function r19Search(q) {
    var _a;
    if (!r19Child())
        return;
    q = String(q || '').trim().slice(0, 100);
    r19Local(q);
    if (!q) {
        (_a = $('#r18Results')) === null || _a === void 0 ? void 0 : _a.replaceChildren();
        return;
    }
    if (!r19Online())
        return;
    r18Query = q;
    r18Page = 1;
    return r18SearchVideos(q);
}
function r18ParentMedia() { return `<section class="panel r18-media" data-parent-only><h2>Videos para mi espacio tranquilo</h2><p>La búsqueda en línea está disponible directamente para el niño después de configurar el servicio una vez. No requiere aprobar cada canción; YouTube puede presentar anuncios, recomendaciones y enlaces propios. Supervisa su reproducción.</p><p><a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">Condiciones de YouTube</a> · <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Privacidad de Google</a></p><div class="actions"><button type="button" class="${r18Allowed() ? 'outline' : 'primary'}" data-r18="toggle">${r18Allowed() ? 'Deshabilitar reproductor' : 'Habilitar reproductor'}</button></div><form id="r18Add" class="stack"><label>Enlace individual de YouTube o ID<input name="url" maxlength="300" required placeholder="https://www.youtube.com/watch?v=…"></label><label>Nombre para el niño<input name="label" maxlength="80" required placeholder="Música suave"></label><button type="submit" class="primary">Guardar video</button></form><details class="r18-connection"><summary>Buscar videos en el catálogo (adultos)</summary><p>Conexión privada preconfigurada. Actívala únicamente después de asociar el servicio a un proyecto API propio de Mi Mundo TEA y notificar a Google que la app está dirigida a niños. No envía nombres ni perfiles.</p><label><input type="checkbox" id="r18Consent" ${P().settings.calmSearchReady === true ? 'checked' : ''}> Confirmo que el servicio está configurado para Mi Mundo TEA</label><p>Los resultados externos no están revisados individualmente. Supervisa al niño; el filtro de búsqueda no garantiza contenido apto.</p><form id="r18Search" class="stack"><label>Buscar en YouTube<input name="q" maxlength="120" required placeholder="Música instrumental suave"></label><button class="primary" type="submit">Buscar</button></form><div id="r18Status" role="status"></div><div id="r18Results"></div></details><h3>Mi selección local</h3>${r18Cards(r18List(), true)}<div id="r18Player"></div></section>`; }
function r18Play(id) {
    var _a;
    if (r22Rejected.has(id))
        return toast('Este video no admite reproducción aquí. Elige otro.');
    if (!r18Id.test(id) || !((r18Adult() && r18List().some(v => v.id === id)) || (role === 'child' && screen === 'calm' && r18Allowed() && (r18List().some(v => v.id === id) || (r19Online() && r19Profile === P().id && r19Remote.some(v => v.id === id))))))
        return;
    silence();
    r18Stop();
    r25Active = { id, profile: P().id };
    if (typeof ((_a = window.AndroidVoice) === null || _a === void 0 ? void 0 : _a.openVideo) === 'function') {
        try {
            window.AndroidVoice.openVideo(id);
        }
        catch (e) {
            toast("No se pudo abrir el reproductor. Vuelve a intentar.");
        }
        return;
    }
    const host = $('#r18Player');
    if (!host)
        return;
    if (location.protocol === 'file:') {
        host.innerHTML = '<p>La búsqueda funciona en HTML portátil, pero YouTube necesita identificar el origen para reproducir. Abre INICIAR_WEB.bat desde la carpeta del ZIP o utiliza la app Android o Windows. No necesitas cambiar la clave.</p>';
        return;
    }
    const wrap = document.createElement('div');
    wrap.className = 'r18-player r20-player';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Cerrar video';
    close.className = 'outline';
    close.dataset.r18 = 'stop';
    const frame = document.createElement('iframe');
    frame.title = 'Reproductor de música';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
    frame.allowFullscreen = true;
    frame.dataset.video = id;
    frame.src = './video-player.html?v=' + encodeURIComponent(id);
    const skip = document.createElement("button");
    skip.type = "button";
    skip.className = "outline";
    skip.textContent = "No se reproduce · elegir otro";
    skip.addEventListener("click", () => r25Unavailable(id, 0));
    wrap.append(close, skip, frame);
    host.append(wrap);
    wrap.scrollIntoView({ block: 'nearest' });
}
const r22Rejected = new Set();
let r25Active = null;
function r21Playable(items) { const seen = new Set(); return items.filter(v => { var _a, _b, _c, _d, _e, _f, _g; return v && v.compatibilidad_verificada === true && v.embeddable === true && v.region === 'CL' && v.embeddable !== false && v.embeddable !== 'false' && ((_a = v.status) === null || _a === void 0 ? void 0 : _a.embeddable) !== false && ((_b = v.status) === null || _b === void 0 ? void 0 : _b.privacyStatus) !== 'private' && ((_c = v.status) === null || _c === void 0 ? void 0 : _c.uploadStatus) !== 'deleted' && ((_d = v.status) === null || _d === void 0 ? void 0 : _d.uploadStatus) !== 'rejected' && ((_e = v.status) === null || _e === void 0 ? void 0 : _e.uploadStatus) !== 'failed' && ((_g = (_f = v.contentDetails) === null || _f === void 0 ? void 0 : _f.contentRating) === null || _g === void 0 ? void 0 : _g.ytRating) !== 'ytAgeRestricted'; }).map(v => { var _a, _b, _c, _d, _e; return ({ id: (_c = (_a = v.video_id) !== null && _a !== void 0 ? _a : (_b = v.id) === null || _b === void 0 ? void 0 : _b.videoId) !== null && _c !== void 0 ? _c : v.id, title: String(v.titulo || v.title || ((_d = v.snippet) === null || _d === void 0 ? void 0 : _d.title) || 'Video de YouTube').slice(0, 200), channel: String(v.canal || ((_e = v.snippet) === null || _e === void 0 ? void 0 : _e.channelTitle) || '').slice(0, 100) }); }).filter(v => r18Id.test(v.id) && !r22Rejected.has(v.id) && !seen.has(v.id) && seen.add(v.id)); }
function r18SearchVideos(q_1) {
    return __awaiter(this, arguments, void 0, function* (q, token = '') {
        if (!r19CanSearch())
            return toast('Configura primero el proyecto de conexión de Mi Mundo TEA.');
        if (r18Busy)
            return;
        const child = r19Child();
        const status = $('#r18Status'), results = $('#r18Results'), profileId = P().id;
        if (!status || !results)
            return;
        r18Busy = true;
        const controller = new AbortController();
        r18Req = controller;
        const timeout = setTimeout(() => controller.abort(), 25000);
        status.textContent = 'Buscando videos…';
        results.replaceChildren();
        try {
            const response = yield fetch(r18Connection.url, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify({ action: 'buscar', secret: r18Connection.secret, q: q, limit: 12, page_token: token, safeSearch: 'strict', type: 'video', videoEmbeddable: 'true', videoSyndicated: 'true', regionCode: 'CL', relevanceLanguage: r30Lang }), signal: controller.signal });
            if (!response.ok)
                throw Error('HTTP');
            const data = yield response.json();
            if ((data === null || data === void 0 ? void 0 : data.ok) !== true || !Array.isArray(data.items))
                throw Error('API');
            if (!r19CanSearch() || child !== r19Child() || P().id !== profileId || !status.isConnected)
                return;
            if (data.compatibilidad_verificada !== true || data.safe_search !== 'strict') {
                status.textContent = 'Actualiza el servicio de búsqueda a la versión 1.3.4 para comprobar la reproducción de los videos.';
                r18Results = [];
                r19Remote = [];
                r18Next = '';
                return;
            }
            r18Results = r21Playable(data.items);
            if (child) {
                r19Remote = r18Results.slice();
                r19Profile = profileId;
            }
            r18Next = typeof data.next_page_token === 'string' ? data.next_page_token.slice(0, 512) : '';
            status.textContent = r18Results.length ? `Página ${r18Page} · ${child ? 'Resultados de YouTube' : 'Revisa el contenido antes de habilitarlo.'}` : 'No hay videos compatibles en esta página. Prueba otra búsqueda o la página siguiente.';
            results.innerHTML = r18Results.map(v => `<div class="r18-result"><div><strong>${esc(v.title)}</strong><small>${esc(v.channel)}</small></div><button type="button" class="outline" data-r18="${child ? 'play' : 'choose'}" data-video="${v.id}">${child ? '▶ Reproducir' : 'Seleccionar'}</button></div>`).join('') + (r18Next ? '<button type="button" data-r18="next" class="outline">Siguiente página</button>' : '');
        }
        catch (_a) {
            if (status.isConnected)
                status.textContent = 'No se pudo conectar con YouTube. Comprueba internet o vuelve a intentarlo. Puedes usar tu selección guardada.';
        }
        finally {
            clearTimeout(timeout);
            r18Busy = false;
            r18Req = null;
        }
    });
}
document.addEventListener('click', e => {
    const b = e.target.closest('button[data-r18]');
    if (!b)
        return;
    const a = b.dataset.r18, id = b.dataset.video;
    if (a === 'stop') {
        r18Stop();
        return;
    }
    if (a === 'play') {
        r18Play(id);
        return;
    }
    if (a === 'preset' && r19Child()) {
        const q = $('#r19Q');
        q.value = b.dataset.query;
        r25MusicAction(b, () => r19Search(q.value));
        return;
    }
    if (a === 'next' && r19CanSearch() && r18Next) {
        r18Page++;
        r25MusicAction(b, () => r18SearchVideos(r18Query, r18Next));
        return;
    }
    if (!r18Adult())
        return;
    if (a === 'toggle') {
        P().settings.calmMedia = !r18Allowed();
        save();
        render();
        return;
    }
    if (a === 'remove') {
        P().calmVideos = r18List().filter(v => v.id !== id);
        save();
        render();
        return;
    }
    if (a === 'choose') {
        if (!r18Results.some(v => v.id === id))
            return;
        const f = $('#r18Add');
        f.elements.url.value = 'https://www.youtube.com/watch?v=' + id;
        f.elements.label.value = '';
        f.elements.label.focus();
        f.scrollIntoView({ block: 'center' });
        toast('Escribe un nombre propio y guarda el video para revisarlo.');
        return;
    }
    if (a === 'next' && r18Next) {
        r18Page++;
        r18SearchVideos(r18Query, r18Next);
    }
});
document.addEventListener('play', e => {
    var _a, _b;
    if (e.target.id === 'r19LocalAudio') {
        silence();
        const f = $('#r18Player');
        if (f)
            f.replaceChildren();
        try {
            (_b = (_a = window.AndroidVoice) === null || _a === void 0 ? void 0 : _a.closeVideo) === null || _b === void 0 ? void 0 : _b.call(_a);
        }
        catch (_c) { }
    }
}, true);
document.addEventListener('input', e => {
    if (e.target.id === 'r19Q' && r19Child())
        r19Local(e.target.value);
});
document.addEventListener('change', e => {
    var _a;
    if (e.target.id === 'r19ChildOnline' && r18Adult()) {
        P().settings.calmChildSearch = e.target.checked;
        save();
        return;
    }
    if (e.target.id === 'r18Consent' && r18Adult()) {
        P().settings.calmSearchReady = e.target.checked;
        save();
        if (!e.target.checked) {
            r18Req === null || r18Req === void 0 ? void 0 : r18Req.abort();
            (_a = $('#r18Results')) === null || _a === void 0 ? void 0 : _a.replaceChildren();
        }
    }
});
document.addEventListener('submit', e => {
    const f = e.target;
    if (f.id === 'r19ChildSearch' && r19Child()) {
        e.preventDefault();
        r25MusicAction(e.submitter || f.querySelector('button[type=submit]'), () => r19Search(new FormData(f).get('q')));
        return;
    }
    if (!r18Adult() || !['r18Add', 'r18Search'].includes(f.id))
        return;
    e.preventDefault();
    const data = new FormData(f);
    if (f.id === 'r18Add') {
        const id = r18Extract(data.get('url')), label = String(data.get('label') || '').trim().slice(0, 80);
        if (!id || !label)
            return toast('Escribe un enlace válido y un nombre.');
        const list = r18List().filter(v => v.id !== id);
        if (list.length >= 150)
            return toast('Máximo 150 videos por perfil.');
        P().calmVideos = [...list, { id, label }];
        save();
        render();
        toast('Video guardado. Revísalo antes de habilitar la biblioteca.');
    }
    else {
        r18Query = String(data.get('q') || '').trim();
        if (r18Query.length < 2)
            return toast('Escribe al menos dos letras.');
        r18Page = 1;
        r25MusicAction(e.submitter || f.querySelector('button[type=submit]'), () => r18SearchVideos(r18Query));
    }
});
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        r18Stop();
        r18Req === null || r18Req === void 0 ? void 0 : r18Req.abort();
    }
});
window.addEventListener('pagehide', r18Stop);
function calm() { const base = calmBase(), at = base.indexOf('<div class="split">'); return at < 0 ? base + r18Media() : base.slice(0, at) + r18Media() + base.slice(at); }
function adultView(){
 const t=r42T,pro=role==='professional';
 const groups=[['profiles','Perfiles','Seleccionar o gestionar perfiles','♙'],['links','Vinculaciones','Conectar con profesionales','↔'],['board','Tablero visual','Comunicación e impresión','▦'],['preferences','Accesibilidad','Voz, imágenes y preferencias','⚙'],['words','Comunicador','Fotos y pictogramas','▤'],['sequences','Rutinas e historias','Actividades y secuencias','☷'],['usage','Registro de uso','Consultar y exportar registros','▥'],['privacy','Privacidad y respaldo','Copias y restauración','◇'],['media','Espacio tranquilo','Configurar videos y música','♫']];
 const english=[['Profiles','Select or manage profiles'],['Links','Connect with professionals'],['Visual board','Communication and printing'],['Accessibility','Voice, pictures and preferences'],['Communicator','Photos and pictograms'],['Routines and stories','Activities and sequences'],['Usage records','Review and export records'],['Privacy and backup','Back up and restore'],['Quiet space','Configure videos and music']];
 const allowed=groups.filter(g=>!pro||!['profiles','links','privacy','media'].includes(g[0]));
 if(r52AdultPage==='home'||!allowed.some(g=>g[0]===r52AdultPage))return `<section class="r52-hero"><div class="r52-eyebrow">${t('AJUSTES','SETTINGS')}</div><h1>${pro?t('Panel profesional','Professional panel'):t('Panel del cuidador','Caregiver panel')}</h1><p>${t('Selecciona una categoría para gestionar el entorno infantil.','Choose a category to manage the child workspace.')}</p><button type="button" class="r52-return outline" data-act="adult-exit">‹ ${t('Volver','Back')}</button></section><section class="r52-dashboard">${allowed.map(g=>{const e=english[groups.indexOf(g)];return r52Card(t(g[1],e[0]),t(g[2],e[1]),g[3],`data-r52-adult="${g[0]}"`)}).join('')}</section>`;
 const g=groups.find(g=>g[0]===r52AdultPage),e=english[groups.indexOf(g)];
 if(g[0]==='links')return r52PageHeader(t(g[1],e[0]),'adult')+`<section class="panel"><p>${t('Gestiona las vinculaciones desde tu cuenta.','Manage links from your account.')}</p><button type="button" class="primary" data-r52-page="links">${t('Abrir vinculaciones','Open links')}</button></section>`;
 if(g[0]==='media')return r52PageHeader(t(g[1],e[0]),'adult')+(r18Adult()?r18ParentMedia():'');
 const temp=document.createElement('template');temp.innerHTML=adultViewBase();
 const match={profiles:'Perfiles de este dispositivo',board:'Tablero visual',preferences:'Preferencias de accesibilidad',words:'Comunicador personalizado',usage:'Registro de uso',privacy:'Privacidad y respaldo'};
 const panel=Array.from(temp.content.children).find(x=>g[0]==='sequences'?x.classList.contains('split'):x.classList.contains('panel')&&x.querySelector('h2')?.textContent.startsWith(match[g[0]]));
 return r52PageHeader(t(g[1],e[0]),'adult')+(panel?panel.outerHTML:'');
}
let r44Checking = false;
function r44Check() {
    return __awaiter(this, void 0, void 0, function* () {
        if (!r42Session || !r42Session.user || document.hidden || r51Restoring || r44Checking || r42Busy)
            return;
        const session = r42Session;
        r44Checking = true;
        try {
            const d = yield r42Api('me');
            if (r42Session === session && (!d.user || d.user.status !== 'active' || d.user.id !== session.user.id || d.user.role !== session.user.role)) {
                r42Lock();
                render();
            }
        }
        catch (e) {
            if (e.message === 'AUTH' && r42Session === session) {
                r42Lock(false);
                render();
            }
        }
        finally {
            r44Checking = false;
        }
    });
}
setInterval(r44Check, 60000);
document.addEventListener('visibilitychange', () => {
    if (!document.hidden)
        r44Check();
});
window.mimundoNativeMessage = msg => toast(String(msg));
window.mimundoBack = () => {
    if ($('#r36WelcomeDialog').open) {
        $('#r36WelcomeDialog').close();
        return true;
    }
    if ($('#guideDialog').open) {
        closeGuide();
        return true;
    }
    if ($('#modal').open) {
        closeModal();
        return true;
    }
    if ($('#r51GearDialog').open) {
        $('#r51GearDialog').close();
        return true;
    }
    if ($('#r50Inbox') && $('#r50Inbox').open) {
        $('#r50Inbox').close();
        return true;
    }
    if (screen === 'adult') {
        r48Return();
        return true;
    }
    if (screen === 'home' || screen === 'access')
        return false;
    if (role === 'child' && screen !== 'home') {
        navigate('home');
        return true;
    }
    return false;
};
// R51: one responsive settings menu, keeping actual authorization on the server.
function r51GearSync() {
    const b = $('#r51Gear');
    if (!b)
        return;
    b.hidden = !r42Session || !r42Session.user;
    const brand = $('.top .brand');
    if (brand)
        brand.dataset.go = role === 'child' ? 'home' : 'access';
    b.title = r42T('Ajustes y cuenta', 'Settings and account');
    b.setAttribute('aria-label', b.title);
    if (b.hidden && $('#r51GearDialog').open)
        $('#r51GearDialog').close();
}
function r51OpenGear() {
    if (!r42Session || !r42Session.user)
        return;
    const u = r42Session.user, t = r42T, d = $('#r51GearDialog');
    if (d.open)
        return;
    const row = (label, action, icon) => `<button type="button" class="outline r51-option" data-r51-option="${action}"><span aria-hidden="true">${icon}</span><strong>${label}</strong></button>`;
    d.innerHTML = `<div class="r51-gear-head"><h2 id="r51GearTitle">${t('Ajustes y cuenta', 'Settings and account')}</h2><button type="button" class="outline" data-r51-option="close" aria-label="${t('Cerrar', 'Close')}">✕</button></div><p class="r51-account-label">${esc(u.name)} · ${esc(({ caregiver: t('Cuidador', 'Caregiver'), professional: t('Profesional', 'Professional'), admin: t('Administrador', 'Administrator') })[u.role])}</p><div class="r51-options">${row(t('Inicio','Home'),'home','⌂')}${u.role==='caregiver'?row(t('Vinculaciones','Links'),'links','↔'):''}${r48Workspace(u) ? row(t('Espacio infantil', 'Child space'), 'child', '⌂') + row(t('Ajustes del cuidador', 'Caregiver settings'), 'parent', '⚙') : ''}${u.role === 'admin' ? row(t('Panel profesional', 'Professional panel'), 'professional', '✚') + row(t('Usuarios', 'Users'), 'management', '▤') + row(t('Enviar mensajes','Send messages'),'send','✉') : ''}${row(u.role === 'professional' ? t('Vinculaciones y materiales', 'Links and materials') : t('Mi cuenta', 'My account'), 'account', '●')}${row(t('Notificaciones', 'Notifications'), 'inbox', '♧')}${row(t('Manual de uso','User manual'),'manual','▤')}${row(t('Contacto y aportes', 'Contact and contributions'), 'contact', '♡')}${row(t('Ver bienvenida', 'See welcome'), 'splash', '✦')}${row(t('Actualizar datos', 'Refresh data'), 'refresh', '↻')}${row(t('Cerrar sesión', 'Sign out'), 'logout', '↪')}</div><div class="r51-lang"><label>${t('Idioma', 'Language')}<select id="r51Language"><option value="es">Español</option><option value="en">English</option></select></label><button type="button" class="outline" data-r51-option="voice">${t('Probar voz', 'Test voice')}</button></div><p class="muted">${t('Las opciones corresponden a tu cuenta. Cierra sesión si compartes el dispositivo.', 'Options depend on your account. Sign out on shared devices.')}</p>`;
    const lang = d.querySelector('#r51Language');
    lang.value = r30Lang;
    lang.onchange = () => { d.close(); $('#r30Language').value = lang.value; r30SetLanguage(lang.value); };
    d.showModal();
}
function r51InstallGear() {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'r51Gear';
    b.className = 'outline';
    b.hidden = true;
    b.setAttribute('aria-haspopup', 'dialog');
    b.setAttribute('data-r30-preserve', '');
    b.innerHTML = '<svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/><path d="m10 2-.6 2.5-2 .9-2.3-1.2-2.4 2.4L4 9l-.9 2L1 11.5v3L3.5 15l1 2-1.2 2.3 2.4 2.4L8 20.4l2 .9.5 2.2h3l.6-2.5 2-.9 2.3 1.2 2.4-2.4L19.5 17l.9-2 2.6-.5v-3l-2.5-.6-.9-2 1.2-2.3-2.4-2.4L16 5.4l-2-.9L13.5 2Z"/></svg>';
    $('.topright').append(b);
    b.onclick = r51OpenGear;
    const d = document.createElement('dialog');
    d.id = 'r51GearDialog';
    d.setAttribute('aria-labelledby', 'r51GearTitle');
    d.setAttribute('data-r30-preserve', '');
    document.body.append(d);
    d.addEventListener('click', e => {
        const button = e.target.closest('[data-r51-option]');
        if (!button)
            return;
        const a = button.dataset.r51Option;
        if (a === 'voice') {
            r34SpeakSample();
            return;
        }
        d.close();
        if (!r42Session || !r42Session.user || a === 'close')
            return;
        if (a === 'logout') {
            if (confirm(r42T('¿Cerrar tu sesión?', 'Sign out?')))
                exitAccess();
            return;
        }
        if(a==='home'||a==='links'){if(a==='home'&&r42Session.user.role==='caregiver'){enterChild();}else r52OpenPage(a);return;}
        if (a==='account'||a==='management'||a==='send'){
            r52OpenPage(a==='management'?'users':a==='send'?'messages':r42Session.user.role==='professional'?'links':'account');return;
        }
        if(a==='refresh'){r52FetchPage(true);r44Check();return;}
        if (a==='manual'){r26Manual();return;}
        if (a === 'contact') {
            if (role === 'child')
                r51AccountView();
            r26Contact();
            return;
        }
        if (a === 'splash') {
            if (window.r51Splash)
                window.r51Splash(false);
            return;
        }
        if (a === 'inbox') {
            if (window.r51OpenInbox)
                window.r51OpenInbox();
            return;
        }
        if (['child', 'parent', 'professional'].includes(a)) {
            const temp = document.createElement('button');
            temp.hidden = true;
            temp.dataset.r42Action = a;
            document.body.append(temp);
            temp.click();
            temp.remove();
        }
    });
    d.addEventListener('close', () => { if (!b.hidden)
        b.focus(); });
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-r52-page],[data-r52-adult]');if(!b)return;e.preventDefault();e.stopImmediatePropagation();if(b.dataset.r52Page){r52OpenPage(b.dataset.r52Page);return;}if(adult&&r48Workspace()){r52AdultPage=b.dataset.r52Adult;render();window.scrollTo(0,0);}},true);
document.addEventListener('input',e=>{if(e.target.id==='r52UserSearch'){const q=e.target.value.toLowerCase().trim();document.querySelectorAll('.r52-user').forEach(x=>x.hidden=!x.dataset.search.includes(q));}});
r51InstallGear();
r42Install();
save();
render();
if (window.AndroidVoice && typeof window.AndroidVoice.startupReady === 'function')
    window.AndroidVoice.startupReady();
refreshNativeVoices();
if (!window.AndroidVoice && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol))
    navigator.serviceWorker.register('./sw.js').catch(() => { });
r14Init();
function r25Unavailable(id, code) {
    if (!r25Active || r25Active.id !== id || r25Active.profile !== P().id || !r18Id.test(id) || !(r19Child() || r18Adult()))
        return;
    r22Rejected.add(id);
    r18Results = r18Results.filter(v => v.id !== id);
    r19Remote = r19Remote.filter(v => v.id !== id);
    r18Stop();
    document.querySelectorAll('[data-video="' + id + '"]').forEach(b => {
        if (b.dataset.r18 === 'play' || b.dataset.r18 === 'choose') {
            b.disabled = true;
            b.textContent = 'No disponible';
        }
    });
    const host = $('#r18Player');
    const status = $('#r18Status');
    const msg = code === 150 || code === 101 ? 'Esta versión de la canción no admite reproducción aquí.' : code === 100 ? 'Este video ya no está disponible.' : 'Se omitió este video durante esta sesión.';
    if (status)
        status.textContent = msg + ' Elige otra opción.';
    if (!host)
        return;
    const notice = document.createElement('section');
    notice.className = 'panel r25-recovery';
    notice.setAttribute('role', 'status');
    const text = document.createElement('p');
    text.textContent = msg;
    notice.append(text);
    if (r19Child()) {
        const alternatives = r19Remote.filter(v => !r22Rejected.has(v.id)).slice(0, 3);
        for (const v of alternatives) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'outline';
            b.dataset.r18 = 'play';
            b.dataset.video = v.id;
            b.textContent = '▶ ' + v.title;
            notice.append(b);
        }
    }
    if (r18Next && r19CanSearch()) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'primary';
        b.dataset.r18 = 'next';
        b.textContent = 'Buscar más resultados';
        b.addEventListener('click', () => notice.remove(), { once: true });
        notice.append(b);
    }
    if (r19Child()) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'outline';
        b.textContent = 'Volver a buscar música';
        b.addEventListener('click', () => { var _a; notice.remove(); (_a = $('#r19Q')) === null || _a === void 0 ? void 0 : _a.focus(); });
        notice.append(b);
    }
    host.append(notice);
}
window.mimundoVideoUnavailable = (id) => r25Unavailable(id, 0);
window.addEventListener('message', e => {
    const frame = $('#r18Player iframe');
    const d = e.data;
    if (!frame || e.source !== frame.contentWindow || e.origin !== location.origin || !d || d.type !== 'mimundo-video-unavailable' || d.id !== frame.dataset.video || ![100, 101, 150].includes(d.code))
        return;
    r25Unavailable(d.id, d.code);
});
// R24: tactile feedback for all app buttons; real busy state for asynchronous actions.
(function r24Feedback() {
    const states = new WeakMap();
    let trigger = null, pressed = null;
    const get = b => {
        let s = states.get(b);
        if (!s) {
            s = { timer: 0, pending: 0, flash: false };
            states.set(b, s);
        }
        return s;
    };
    function buttonOf(target) { return target instanceof Element ? target.closest('button') : null; }
    function available(b) { return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && !b.closest('#r19ChildSearch,#r18Search,.r19-presets') && !['preset', 'next'].includes(b.dataset.r18); }
    function paint(b, s) {
        if ((s.flash || s.pending) && getComputedStyle(b).position === 'static')
            b.classList.add('r24-position');
        b.classList.toggle('r24-feedback', s.flash || s.pending > 0);
        b.classList.toggle('r24-loading', s.pending > 0);
        if (s.pending)
            b.setAttribute('aria-busy', 'true');
        else
            b.removeAttribute('aria-busy');
        if (!s.flash && !s.pending)
            b.classList.remove('r24-position');
    }
    function flash(b) {
        if (!available(b))
            return;
        const s = get(b);
        clearTimeout(s.timer);
        s.flash = true;
        paint(b, s);
        s.timer = setTimeout(() => { s.flash = false; paint(b, s); }, 320);
    }
    function context(b) {
        trigger = b;
        setTimeout(() => {
            if (trigger === b)
                trigger = null;
        }, 0);
    }
    function release() {
        if (pressed) {
            pressed.classList.remove('r24-pressed');
            pressed = null;
        }
    }
    document.addEventListener('pointerdown', e => {
        const b = buttonOf(e.target);
        if (e.button !== 0 || !available(b))
            return;
        release();
        pressed = b;
        b.classList.add('r24-pressed');
    }, true);
    for (const type of ['pointerup', 'pointercancel'])
        document.addEventListener(type, release, true);
    window.addEventListener('blur', release);
    document.addEventListener('click', e => {
        const b = buttonOf(e.target);
        if (!available(b))
            return;
        context(b);
        flash(b);
        // Navigation replaces its DOM. Give the surviving matching navigation control feedback too.
        const go = b.dataset.go;
        if (go)
            setTimeout(() => {
                if (b.isConnected)
                    return;
                const next = Array.from(document.querySelectorAll('button[data-go][aria-current="page"]')).find(x => x.dataset.go === go && x.getClientRects().length);
                if (next)
                    flash(next);
            });
    }, true);
    document.addEventListener('submit', e => {
        const b = e.submitter || e.target.querySelector('button[type="submit"],button:not([type])');
        if (available(b)) {
            context(b);
            flash(b);
        }
    }, true);
    function track(fn) {
        return function (...args) {
            const b = trigger;
            const s = available(b) ? get(b) : null;
            if (s) {
                s.pending++;
                paint(b, s);
            }
            function finish() {
                if (s) {
                    s.pending = Math.max(0, s.pending - 1);
                    paint(b, s);
                }
            }
            try {
                const value = fn.apply(this, args);
                if (value && typeof value.then === 'function')
                    return value.then(v => { finish(); return v; }, err => { finish(); throw err; });
                finish();
                return value;
            }
            catch (err) {
                finish();
                throw err;
            }
        };
    }
    // Music uses its own explicit feedback; never wrap its search function.
    catalogSearch = track(catalogSearch);
    catalogSave = track(catalogSave);
    r14Sync = track(r14Sync);
})();
// R25: music search feedback is independent from global click/submit effects.
const r25MusicStates = new WeakMap();
function r25MusicAction(button, action) {
    if (!button)
        return action();
    const count = (r25MusicStates.get(button) || 0) + 1;
    r25MusicStates.set(button, count);
    const finish = () => {
        const n = Math.max(0, (r25MusicStates.get(button) || 1) - 1);
        r25MusicStates.set(button, n);
        if (!n) {
            button.classList.remove('r24-feedback', 'r24-loading', 'r25-music-busy');
            button.removeAttribute('aria-busy');
        }
    };
    let result;
    try {
        result = action();
    }
    catch (err) {
        finish();
        throw err;
    }
    if (result && typeof result.then === 'function') {
        button.classList.add('r24-feedback', 'r24-loading', 'r25-music-busy');
        button.setAttribute('aria-busy', 'true');
        return Promise.resolve(result).then(value => { finish(); return value; }, err => { finish(); throw err; });
    }
    finish();
    return result;
}
$('#modal').addEventListener('close', () => {
    if (guideSpeechTarget === 'manual')
        silence();
});
r30Init();
// R36: one modal per app launch; reopen explicitly without changing profiles.
(function initWelcome() {
    const dialog = $('#r36WelcomeDialog');
    let returnFocus = null, autoTimer = 0;
    function show(automatic = false) {
        if (dialog.open)
            return;
        returnFocus = document.activeElement;
        dialog.innerHTML = R33.splash(r30Lang);
        if (!r42Session)
            dialog.querySelector('[data-r36-close]').insertAdjacentHTML('afterend', '<button type="button" class="r33-splash-toggle r44-welcome-register" data-r44-register>' + r42T('Crear usuario', 'Create account') + '</button>');
        dialog.querySelector('.r34-welcome-actions').insertAdjacentHTML('beforebegin', '<div class="r38-welcome-guide">' + guideAvatar() + '<span id="r38WelcomeVoice" role="status">' + (r30Lang === 'en' ? 'Your virtual guide' : 'Tu asistente virtual') + '</span></div>');
        dialog.classList.toggle('r51-auto-splash', automatic);
        dialog.showModal();
        R33.updateSplash();
        if (automatic)
            autoTimer = setTimeout(close, 1150);
        document.body.classList.add('r36-modal-open');
        const next = dialog.querySelector('[data-r36-close]');
        if (next)
            next.focus();
    }
    function close() {
        if (dialog.open)
            dialog.close();
    }
    dialog.addEventListener('close', () => {
        clearTimeout(autoTimer);
        autoTimer = 0;
        dialog.classList.remove('r51-auto-splash');
        R33.stopMotion();
        silence();
        document.body.classList.remove('r36-modal-open');
        dialog.innerHTML = '';
        const next = returnFocus && returnFocus.matches('[data-r36-open]') && returnFocus.isConnected ? returnFocus : document.querySelector('.r44-auth-tabs [aria-pressed="true"]');
        if (next)
            next.focus();
    });
    dialog.addEventListener('click', e => {
        if (e.target instanceof Element && e.target.closest('[data-r44-register]')) {
            if (!r42Session) {
                r42Mode = 'register';
                r42Status = '';
                render();
            }
            close();
            return;
        }
        if (e.target instanceof Element && e.target.closest('[data-r36-close]'))
            close();
    });
    dialog.addEventListener('keydown', e => {
        if (e.key !== 'Tab')
            return;
        const buttons = Array.from(dialog.querySelectorAll('button:not([disabled])'));
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
        }
        else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    });
    document.addEventListener('click', e => {
        if (e.target instanceof Element && e.target.closest('[data-r36-open]'))
            show();
    });
    window.r51Splash = show;
})();
// R50: server-backed adult notification inbox; no private content in OS notification.
(() => {
    const bell = document.createElement('button');
    bell.type = 'button';
    bell.id = 'r50Bell';
    bell.hidden = true;
    bell.className = 'outline r50-bell';
    bell.setAttribute('data-r30-preserve', '');
    bell.setAttribute('aria-haspopup', 'dialog');
    bell.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" stroke-linecap="round" stroke-linejoin="round"/></svg><span id="r50Count" hidden></span>';
    document.querySelector('.topright').prepend(bell);
    const dlg = document.createElement('dialog');
    dlg.id = 'r50Inbox';
    dlg.setAttribute('aria-labelledby', 'r50Title');
    dlg.setAttribute('data-r30-preserve', '');
    document.body.appendChild(dlg);
    let owner = null, inbox = null, error = '', busy = false, lastPoll = 0, known = 0, initialized = false;
    const eligible = () => !!r42Session && !!r42Session.user && !r51Restoring;
    const t = (a, b) => r42T(a, b);
    function sync() {
        const current = eligible() ? r42Session : null;
        if (owner !== current) {
            owner = current;
            inbox = null;
            error = '';
            known = 0;
            initialized = false;
            lastPoll = current ? Date.now()-17000 : 0;
            if (dlg.open)
                dlg.close();
            dlg.replaceChildren();
        }
        bell.hidden = !current;
        const count = inbox ? inbox.unread : 0;
        const badge = bell.querySelector('#r50Count');
        badge.hidden = !count;
        badge.textContent = count > 99 ? '99+' : String(count);
        bell.setAttribute('aria-label', t('Notificaciones', 'Notifications') + (count ? ' (' + count + ')' : ''));
        bell.title = bell.getAttribute('aria-label');
        if (current && (!lastPoll || Date.now() - lastPoll >= 20000))
            poll();
    }
    function el(tag, text, cls) {
        const e = document.createElement(tag);
        if (text !== undefined)
            e.textContent = text;
        if (cls)
            e.className = cls;
        return e;
    }
    function button(text, fn) { const b = el('button', text, 'outline'); b.type = 'button'; b.onclick = fn; return b; }
    function display() {
        if (!dlg.open || !eligible())
            return;
        dlg.replaceChildren();
        const head = el('div', undefined, 'r50-head');
        const h = el('h2', t('Notificaciones', 'Notifications'));
        h.id = 'r50Title';
        head.append(h, button(t('Cerrar', 'Close'), () => dlg.close()));
        dlg.append(head);
        const status = el('p', error || (inbox ? t(inbox.unread + ' sin leer', inbox.unread + ' unread') : t('Consultando mensajes…', 'Checking messages…')), 'r50-status');
        status.setAttribute('role', 'status');
        dlg.append(status);
        const actions = el('div', undefined, 'r50-actions');
        const refresh = button(t('Actualizar', 'Refresh'), () => poll(true));
        refresh.disabled = busy;
        actions.append(refresh);
        const mark = button(t('Marcar todos como leídos', 'Mark all as read'), () => markRead());
        mark.disabled = busy || !inbox || !inbox.unread;
        actions.append(mark);
        dlg.append(actions);
        const list = el('div', undefined, 'r50-list');
        if (inbox && !inbox.messages.length)
            list.append(el('p', t('No tienes mensajes.', 'No messages.')));
        for (const m of inbox ? inbox.messages : []) {
            const card = el('article', undefined, 'r50-message' + (m.read ? '' : ' r50-unread'));
            card.append(el('strong', m.to === 'all' ? t('Aviso general', 'General notice') : t('Mensaje del administrador', 'Administrator message')), el('small', new Date(m.at).toLocaleString(r30Lang === 'en' ? 'en-US' : 'es-CL')), el('p', m.text));
            if (!m.read)
                card.append(el('small', t('Sin leer', 'Unread'), 'r50-new'));
            list.append(card);
        }
        dlg.append(list);
    }
    function poll() {
        return __awaiter(this, arguments, void 0, function* (force = false) {
            if (!eligible() || document.hidden || busy || r42Busy || (!force && lastPoll && Date.now() - lastPoll < 20000))
                return;
            const session = r42Session;
            lastPoll = Date.now();
            busy = true;
            try {
                const d = yield r42Api('inbox');
                if (session !== r42Session || !eligible() || owner !== session)
                    return;
                if (!Array.isArray(d.messages) || !Number.isInteger(d.unread))
                    throw Error('SERVER');
                inbox = d;
                error = '';
                const newest = d.messages.length ? d.messages[0].at : 0;
                if (initialized && newest > known && d.unread > 0) {
                    toast(t('Tienes una nueva notificación.', 'You have a new notification.'));
                }
                known = Math.max(known, newest);
                initialized = true;
            }
            catch (e) {
                if (session === r42Session)
                    error = e.message === 'ACTION' ? t('Actualiza el servidor de cuentas a R50 para habilitar las notificaciones.', 'Update the accounts server to R50 to enable notifications.') : t('No se pudo actualizar. Reintenta.', 'Could not refresh. Try again.');
            }
            finally {
                busy = false;
                sync();
                display();
            }
        });
    }
    function markRead() {
        return __awaiter(this, void 0, void 0, function* () {
            if (busy || !inbox || !eligible())
                return;
            const session = r42Session;
            busy = true;
            try {
                const d = yield r42Api('inboxRead', { through: inbox.latest });
                if (session === r42Session && owner === session && eligible()) {
                    inbox = d;
                    error = '';
                }
            }
            catch (e) {
                if (session === r42Session)
                    error = t('No se pudo marcar como leído.', 'Could not mark as read.');
            }
            finally {
                busy = false;
                sync();
                display();
            }
        });
    }
    bell.onclick = () => {
        if (!eligible() || dlg.open)
            return;
        dlg.showModal();
        display();
        poll(true);
    };
    window.r51OpenInbox = bell.onclick;
    dlg.addEventListener('close', () => {
        if (!bell.hidden)
            bell.focus();
    });
    window.r50Sync = sync;
    setInterval(sync, 1000);
    window.addEventListener('focus', () => { sync(); poll(true); });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
            sync();
            poll(true);
        }
    });
    sync();
})();
// R51: validate a saved session on relaunch without re-entering a password.
r51Restore();
