// ==========================================================
// SEEMYDRIVER EYES: the blinking, looking-around eyeballs, everywhere.
//  - Any element whose only content is the 👀 emoji becomes the live eyes
//    (header logos, badges, banners, pop-ups, even ones added later).
//  - Installed home-screen app: white splash screen with the big blinking logo on open.
// Add one line to any page:  <script src="/js/smd-eyes.js?v=1"></script>
// ==========================================================
(function () {
  'use strict';
  if (window.__smdEyes) return;
  window.__smdEyes = true;

  var EMOJI = '👀';
  var n = 0;
  var reduce = false;
  try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

  // ---------- styles (once) ----------
  var css = document.createElement('style');
  css.id = 'smd-eyes-css';
  css.textContent =
    '.smd-eyes{display:inline-block;width:1.7em;height:1.17em;vertical-align:-0.2em;overflow:visible}' +
    '.smd-eyes .smd-pupils{animation:smdLook 7s ease-in-out infinite}' +
    '.smd-eyes .smd-lid{transform-box:fill-box;transform-origin:50% 0;transform:scaleY(0);animation:smdBlink 5s infinite}' +
    '@keyframes smdLook{0%,12%{transform:translate(0,0)}20%,34%{transform:translate(-3px,0)}44%,58%{transform:translate(3px,0)}66%,74%{transform:translate(1.5px,2px)}84%,100%{transform:translate(0,0)}}' +
    '@keyframes smdBlink{0%,88%{transform:scaleY(0)}90.5%{transform:scaleY(1)}93%{transform:scaleY(0)}95%{transform:scaleY(1)}97.5%,100%{transform:scaleY(0)}}' +
    '@media (prefers-reduced-motion:reduce){.smd-eyes .smd-pupils,.smd-eyes .smd-lid{animation:none}}' +
    '#smd-splash{position:fixed;inset:0;z-index:2147483000;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;transition:opacity .45s ease}' +
    '#smd-splash.out{opacity:0;pointer-events:none}' +
    '#smd-splash .smd-splash-logo{width:132px;height:132px;filter:drop-shadow(0 14px 30px rgba(245,158,11,.45));animation:smdPop .6s cubic-bezier(.2,1.4,.4,1) both}' +
    '#smd-splash .smd-splash-name{font:900 34px/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:-.02em;color:#0b0d12;animation:smdUp .6s .15s ease both}' +
    '#smd-splash .smd-splash-name span{color:#f59e0b}' +
    '@keyframes smdPop{from{transform:scale(.6);opacity:0}to{transform:scale(1);opacity:1}}' +
    '@keyframes smdUp{from{transform:translateY(10px);opacity:0}to{transform:none;opacity:1}}';
  (document.head || document.documentElement).appendChild(css);

  // the eyelids take the colour of whatever is behind the eyes (yellow logo square, dark badge...)
  function bgBehind(el) {
    for (var p = el; p && p !== document.documentElement; p = p.parentElement) {
      var c = getComputedStyle(p).backgroundColor;
      if (c && c !== 'transparent' && !/rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)/.test(c)) return c;
    }
    return '#f59e0b';
  }

  // two eyes, viewBox 40 x 28
  function eyesSVG(lid) {
    var id = 'smdE' + (++n);
    var eye = function (cx, k) {
      return '<g clip-path="url(#' + id + k + ')">' +
        '<ellipse cx="' + cx + '" cy="14" rx="8.6" ry="11.6" fill="#fff"/>' +
        '<g class="smd-pupils"><circle cx="' + cx + '" cy="15.6" r="4.5" fill="#0b0d12"/><circle cx="' + (cx + 1.6) + '" cy="13.6" r="1.35" fill="#fff"/></g>' +
        '<rect class="smd-lid" x="' + (cx - 9.5) + '" y="1.5" width="19" height="25" fill="' + lid + '"/></g>' +
        '<ellipse cx="' + cx + '" cy="14" rx="8.6" ry="11.6" fill="none" stroke="#0b0d12" stroke-width="2"/>';
    };
    return '<svg class="smd-eyes" viewBox="0 0 40 28" aria-hidden="true"><defs>' +
      '<clipPath id="' + id + 'L"><ellipse cx="10.5" cy="14" rx="8.6" ry="11.6"/></clipPath>' +
      '<clipPath id="' + id + 'R"><ellipse cx="29.5" cy="14" rx="8.6" ry="11.6"/></clipPath></defs>' +
      eye(10.5, 'L') + eye(29.5, 'R') + '</svg>';
  }

  // the full logo: yellow rounded square + eyes (used on the splash)
  function logoSVG() {
    return '<svg class="smd-eyes smd-splash-logo" viewBox="0 0 64 64" aria-label="SeeMyDriver">' +
      '<defs><linearGradient id="smdSpG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fde68a"/><stop offset=".5" stop-color="#fbbf24"/><stop offset="1" stop-color="#f59e0b"/></linearGradient></defs>' +
      '<rect x="2" y="2" width="60" height="60" rx="16" fill="url(#smdSpG)"/>' +
      '<g transform="translate(7 16) scale(1.25)">' + eyesSVG('#f9b81b').replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '') + '</g></svg>';
  }

  // ---------- swap every 👀 for live eyes ----------
  function isEyes(el) {
    if (!el || el.nodeType !== 1 || el.__smdEyed) return false;
    if (/^(SCRIPT|STYLE|TEXTAREA|INPUT|OPTION|TITLE|SVG)$/i.test(el.tagName)) return false;
    if (el.children.length) return false;
    return (el.textContent || '').trim() === EMOJI;
  }
  function swap(el) {
    el.__smdEyed = true;
    el.innerHTML = eyesSVG(bgBehind(el));
    if (el.getAttribute('aria-label') == null) el.setAttribute('aria-label', 'SeeMyDriver');
  }
  function scan(root) {
    if (!root || !root.querySelectorAll) return;
    if (isEyes(root)) swap(root);
    var all = root.querySelectorAll('span,div,i,b,strong,em,a,button,p,h1,h2,h3,h4,label,td');
    for (var i = 0; i < all.length; i++) if (isEyes(all[i])) swap(all[i]);
  }
  function start() {
    scan(document.body);
    new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        if (m.type === 'characterData') { var p = m.target.parentElement; if (p && isEyes(p)) swap(p); continue; }
        for (var j = 0; j < m.addedNodes.length; j++) {
          var nd = m.addedNodes[j];
          if (nd.nodeType === 1) scan(nd);
          else if (nd.nodeType === 3 && nd.parentElement && isEyes(nd.parentElement)) swap(nd.parentElement);
        }
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  // ---------- splash for the installed app ----------
  function standalone() {
    try {
      if (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches) return true;
      if (window.navigator.standalone === true) return true;
      if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) return true;
    } catch (e) {}
    return false;
  }
  function splash() {
    var path = location.pathname.replace(/\/+$/, '');
    var home = path === '' || /\/(www\/)?index\.html$/.test(path);
    if (!home || !standalone() || document.documentElement.classList.contains('smd-cust')) return;
    try { if (sessionStorage.getItem('smd_splash')) return; sessionStorage.setItem('smd_splash', '1'); } catch (e) {}
    var s = document.createElement('div');
    s.id = 'smd-splash';
    s.innerHTML = logoSVG() + '<div class="smd-splash-name">See<span>MyDriver</span></div>';
    document.body.appendChild(s);
    var bye = function () { s.classList.add('out'); setTimeout(function () { s.remove(); }, 500); };
    setTimeout(bye, reduce ? 600 : 1900);
    s.addEventListener('click', bye);
  }

  function boot() { try { splash(); } catch (e) {} try { start(); } catch (e) {} }
  if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot);
  window.SMDEyes = { svg: eyesSVG, logo: logoSVG, scan: scan };
})();
