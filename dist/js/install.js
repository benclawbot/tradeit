(()=>{'use strict';
const d=document,button=d.getElementById('pwa-install'),sheet=d.getElementById('pwa-sheet'),native=d.getElementById('pwa-native'),steps=d.getElementById('pwa-steps');
const fr=(navigator.language||'').toLowerCase().startsWith('fr'),ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),android=/Android/i.test(navigator.userAgent);
const c=(en,f)=>fr?f:en,installed=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
button.textContent=c('Install','Installer');button.hidden=installed();
try{if(matchMedia('(max-width:760px)').matches){for(const x of ['side','tools'])if(localStorage.getItem('tradeit.'+x)===null)localStorage.setItem('tradeit.'+x,'0')}}catch{}
let event;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();event=e;native.hidden=false});
window.addEventListener('appinstalled',()=>{event=null;button.hidden=true;sheet.close()});
button.onclick=()=>{
d.getElementById('pwa-title').textContent=c('Install TradeIt','Installer TradeIt');
d.getElementById('pwa-close').ariaLabel=c('Close','Fermer');
d.getElementById('pwa-lead').textContent=c('Keep charts one tap away on your home screen. Updating prices requires an internet connection.','Gardez vos graphiques sur votre écran d’accueil. Une connexion est nécessaire pour actualiser les cours.');
const lines=ios?[c('Open this site in Safari, then tap Share.','Ouvrez ce site dans Safari, puis touchez Partager.'),c('Choose Add to Home Screen. Turn on Open as Web App if shown, then tap Add.','Choisissez Sur l’écran d’accueil. Activez Ouvrir comme app web si l’option s’affiche, puis touchez Ajouter.')]:android?[c('Open this site in Chrome and tap the ⋮ menu.','Ouvrez ce site dans Chrome et touchez le menu ⋮.'),c('Choose Install app or Add to Home screen.','Choisissez Installer l’application ou Ajouter à l’écran d’accueil.')]:[c('In Chrome or Edge, look for the install icon in the address bar or the browser menu.','Dans Chrome ou Edge, cherchez l’icône d’installation dans la barre d’adresse ou le menu.'),c('In Safari on Mac, choose File → Add to Dock.','Dans Safari sur Mac, choisissez Fichier → Ajouter au Dock.')];
steps.replaceChildren(...lines.map(t=>Object.assign(d.createElement('li'),{textContent:t})));native.hidden=!event;native.textContent=c('Install app','Installer l’application');sheet.showModal()};
native.onclick=async()=>{const e=event;if(!e)return;event=null;native.hidden=true;try{await e.prompt();await e.userChoice}catch{}};
d.getElementById('pwa-close').onclick=()=>sheet.close();sheet.onclick=e=>{if(e.target===sheet){const r=sheet.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)sheet.close()}};
if('serviceWorker'in navigator&&window.isSecureContext)window.addEventListener('load',()=>{navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{})});
})();
