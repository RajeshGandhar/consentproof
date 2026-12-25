/** Local stand-ins for vendor services. Scripts here are written for this project; they only imitate the public snippet's calls. */
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

const FBEVENTS = `(function(){var f=window.fbq;if(!f||f.live)return;var q=f.queue||[],id,ud={};
function rnd(){return Math.floor(Math.random()*1e10)}
var m=document.cookie.match(/_fbp=([^;]+)/),fbp=m?m[1]:'fb.1.'+Date.now()+'.'+rnd();document.cookie='_fbp='+fbp+';path=/;max-age=7776000';
function hash(s){return crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)).then(function(b){return Array.from(new Uint8Array(b)).map(function(x){return x.toString(16).padStart(2,'0')}).join('')})}
function send(ev,cd){Promise.all(Object.keys(ud).map(function(k){return hash(String(ud[k]).trim().toLowerCase()).then(function(h){return 'ud['+k+']='+h})})).then(function(u){
 var s='https://www.facebook.com/tr/?id='+id+'&ev='+encodeURIComponent(ev)+'&dl='+encodeURIComponent(location.href)+'&fbp='+fbp+(u.length?'&'+u.join('&'):'')+(cd?'&cd='+encodeURIComponent(JSON.stringify(cd)):'');new Image().src=s})}
function run(a){a=[].slice.call(a);if(a[0]==='init'){id=a[1];ud=a[2]||{}}else if(a[0]==='track'||a[0]==='trackCustom')send(a[1],a[2])}
f.live=true;f.callMethod=function(){run(arguments)};q.splice(0).forEach(run)})();`;

const GTAG = `(function(){var dl=window.dataLayer=window.dataLayer||[],id,uid;var m=document.cookie.match(/_ga=([^;]+)/),cid=m?m[1].replace('GA1.1.',''):Math.floor(Math.random()*2147483647)+'.'+Math.floor(Date.now()/1000);
document.cookie='_ga=GA1.1.'+cid+';path=/;max-age=7776000';
function send(en,p){fetch('https://www.google-analytics.com/g/collect?v=2&tid='+id+'&cid='+cid+(uid?'&uid='+encodeURIComponent(uid):'')+'&en='+en+'&dl='+encodeURIComponent(location.href)+Object.keys(p||{}).map(function(k){return '&ep.'+k+'='+encodeURIComponent(p[k])}).join(''),{method:'POST',keepalive:true,mode:'no-cors'})}
function run(a){if(a[0]==='config'){id=a[1];if(a[2]&&a[2].user_id)uid=a[2].user_id;send('page_view')}else if(a[0]==='event')send(a[1],a[2])}
var push=dl.push.bind(dl);dl.slice().forEach(run);dl.push=function(a){push(a);run(a)}})();`;

/** @param {{url:string, method:string, headers:Record<string,string>}} f */
export function fakeReply(f) {
  const u = new URL(f.url), js = (/** @type {string} */ s) => ({ status: 200, type: 'text/javascript', body: Buffer.from(s) });
  if (u.hostname === 'connect.facebook.net') return js(FBEVENTS);
  if (u.hostname === 'www.googletagmanager.com' && u.pathname.startsWith('/gtag')) return js(GTAG);
  if (u.hostname === 'www.facebook.com' && u.pathname.startsWith('/tr')) return { status: 200, type: 'image/gif', body: GIF };
  const dest = f.headers['sec-fetch-dest'];
  if (dest === 'script' || /\.js$/.test(u.pathname)) return js('/* local fake */');
  if (dest === 'style' || /\.css$|^\/css/.test(u.pathname)) return { status: 200, type: 'text/css', body: Buffer.from('/* local fake */') };
  if (dest === 'image') return { status: 200, type: 'image/gif', body: GIF };
  if (dest === 'iframe' || dest === 'document') return { status: 200, type: 'text/html', body: Buffer.from('<!doctype html><title>local fake</title>') };
  return { status: 200, type: 'application/json', body: Buffer.from('{"success":true,"status":"success","id":"fake"}') };
}
