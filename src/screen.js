// A full-screen card in the start screen's own look (the warm dark, the serif title, the marigold accent), for
// the few times the game can't or shouldn't start: a phone, no WebGL 2, the graphics being reset mid-walk.
// Tiny and dependency-free: it is shown before anything heavy has loaded.
const CSS = `
#gscreen { position: fixed; inset: 0; z-index: 1000; display: grid; place-items: center; padding: 28px 18px; overflow-y: auto;
  background: #17130f; color: #fbf3e4; font-family: Inter, system-ui, sans-serif; -webkit-text-size-adjust: 100%; }
#gscreen::before { content: ''; position: fixed; inset: 0; background: url('./start-bg.jpg') center 40% / cover no-repeat; opacity: 0.35; filter: saturate(0.9) blur(2px); transform: scale(1.06); }
#gscreen::after { content: ''; position: fixed; inset: 0; background: radial-gradient(ellipse 70% 60% at 50% 45%, rgba(20,16,12,0.55), rgba(14,11,8,0.92)); }
#gscreen.dim { background: rgba(14, 11, 8, 0.72); cursor: pointer; }
#gscreen.dim::before { display: none; }
#gscreen .gs-card { position: relative; z-index: 1; max-width: 460px; width: 100%; text-align: center; }
#gscreen h1 { font: 500 clamp(44px, 12vw, 64px)/1 'Cormorant Garamond', Georgia, serif; margin: 0; letter-spacing: 0.02em; }
#gscreen .gs-sub { font: italic 500 18px 'Cormorant Garamond', Georgia, serif; color: rgba(251,243,228,0.72); margin-top: 4px; }
#gscreen .gs-pic { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 14px; margin: 22px 0 18px;
  box-shadow: 0 10px 40px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,236,200,0.12); background: #2a231b; }
#gscreen h2 { font: 600 19px/1.3 Inter, system-ui, sans-serif; margin: 0 0 8px; color: #f2b544; }
#gscreen p { font-size: 15px; line-height: 1.55; color: rgba(251,243,228,0.82); margin: 0 0 10px; }
#gscreen ul { text-align: left; font-size: 14px; line-height: 1.5; color: rgba(251,243,228,0.82); margin: 6px 0 14px; padding-left: 20px; }
#gscreen li { margin: 0 0 6px; }
#gscreen li b { color: #fbf3e4; font-weight: 600; }
#gscreen .gs-btns { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; margin-top: 16px; }
#gscreen button.gs-main, #gscreen button.gs-alt { font: 600 15px Inter, system-ui, sans-serif; height: 46px; padding: 0 22px; border-radius: 999px; cursor: pointer; border: 0; }
#gscreen button.gs-main { background: linear-gradient(180deg, #f6c35c, #e9a536); color: #2a1d0c; box-shadow: 0 6px 22px rgba(242,181,68,0.3); }
#gscreen button.gs-alt { background: rgba(255,236,200,0.1); color: #fbf3e4; box-shadow: inset 0 0 0 1px rgba(255,236,200,0.22); }
#gscreen .gs-url { font-size: 13px; color: rgba(251,243,228,0.6); margin-top: 12px; word-break: break-all; user-select: all; -webkit-user-select: all; }
#gscreen a.gs-try { display: inline-block; margin-top: 22px; font-size: 13px; color: rgba(251,243,228,0.55); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
`;

export function showScreen(html, { dim = false } = {}) {
  if (!document.getElementById('gscreen-css')) {
    const st = document.createElement('style'); st.id = 'gscreen-css'; st.textContent = CSS; document.head.append(st);
  }
  let el = document.getElementById('gscreen');
  if (!el) { el = document.createElement('div'); el.id = 'gscreen'; document.body.append(el); }
  el.className = dim ? 'dim' : '';
  el.innerHTML = `<div class="gs-card">${html}</div>`;
  return el;
}
export function hideScreen() { document.getElementById('gscreen')?.remove(); }

// the link to this page, on the clipboard (with an old-fashioned fallback where the clipboard API is missing)
export async function copyLink(url = location.href.split('#')[0]) {
  try { await navigator.clipboard.writeText(url); return true; } catch { /* fall through */ }
  try {
    const t = document.createElement('textarea'); t.value = url; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.append(t); t.select(); t.setSelectionRange(0, url.length);
    const ok = document.execCommand('copy'); t.remove(); return ok;
  } catch { return false; }
}
