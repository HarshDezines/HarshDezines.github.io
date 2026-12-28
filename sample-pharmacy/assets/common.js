const $=i=>document.getElementById(i),esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
// Medicine types: key, Hindi, English, words that give the type away in a name or pack
const TYPES=[['tablet','टैबलेट','Tablet',/\b(tab|tabs|tablets?)\b/i],['capsule','कैप्सूल','Capsule',/\b(cap|caps|capsules?)\b/i],['syrup','सिरप','Syrup',/\b(syp|syr|syrup|suspension|susp)\b/i],['drops','ड्रॉप्स','Drops',/\bdrops?\b/i],['cream','क्रीम, मलहम','Cream, ointment',/\b(cream|crm|oint|ointment|gel|lotion)\b/i],['injection','इंजेक्शन','Injection',/\b(inj|injection|vial|ampoule|amp)\b/i],['inhaler','इनहेलर','Inhaler',/\b(inhaler|rotacaps?|respules?|puffs)\b/i],['powder','पाउडर, सैशे','Powder, sachet',/\b(powder|sachets?|granules)\b/i],['device','उपकरण, पट्टी','Device, dressing',/\b(monitor|thermometer|strips?|bandage|cotton|syringe|mask|gauze|glucometer|machine)\b/i],['other','अन्य','Other',null]];
const guess=(n,p='')=>{for(const s of[n,p]){const t=TYPES.find(t=>t[3]&&t[3].test(s.replace(/(\d)([a-z])/gi,'$1 $2')));if(t)return t[0]}return'other'};
const W={hi:{},en:{}};const words=o=>{for(const k in o){W.hi[k]=o[k][0];W.en[k]=o[k][1]}};
let lang='hi';try{lang=localStorage.getItem('lang')=='en'?'en':'hi'}catch(e){}
const w=(k,...a)=>{const v=W[lang][k]??k;return typeof v=='function'?v(...a):v};
const typeName=k=>{const t=TYPES.find(t=>t[0]==k)||TYPES.at(-1);return t[lang=='hi'?1:2]};
const niceDate=d=>{const m=/^(\d{4})-(\d\d)-(\d\d)$/.exec(d||'');return m?+m[3]+' '+(lang=='hi'?'जनवरी फ़रवरी मार्च अप्रैल मई जून जुलाई अगस्त सितंबर अक्टूबर नवंबर दिसंबर':'January February March April May June July August September October November December').split(' ')[m[2]-1]+' '+m[1]:''};
const onLang=[];
const setLang=l=>{lang=l;try{localStorage.setItem('lang',l)}catch(e){}document.documentElement.lang=l;document.querySelectorAll('[data-t]').forEach(e=>e.textContent=w(e.dataset.t));document.querySelectorAll('[data-ph]').forEach(e=>{e.placeholder=w(e.dataset.ph);e.setAttribute('aria-label',w(e.dataset.ph))});document.querySelectorAll('[data-lang]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.lang==l));onLang.forEach(f=>f())};
document.addEventListener('click',e=>{const b=e.target.closest('[data-lang]');if(b)setLang(b.dataset.lang)});
