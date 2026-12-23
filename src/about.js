// The About panel: what the game is, who made it, the privacy note, credits and licences, and a feedback form
// (posted to /api/feedback). Opened from a link on the start card and an "About" button in the bottom bar.
// Self-contained: it adds its own markup and styles, in the look of the Settings panel.
import { tele } from './telemetry.js';

// ---- EDIT ME: who made it, and how to reach them (leave CONTACT empty to hide the line) ----
const MADE_BY = 'Made by a solo developer.';
const CONTACT = ''; // e.g. 'hello@example.com' — shown as a mailto link

const css = `
#about { position: fixed; inset: 0; display: none; place-items: center; background: rgba(10, 8, 6, 0.6); backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px); z-index: 30; padding: 24px; }
#about.show { display: grid; }
#about .ab-card { width: min(620px, 94vw); max-height: 88vh; overflow-y: auto; border-radius: 18px; padding: 18px 22px 20px; background: rgba(24, 19, 14, 0.95); border: 1px solid rgba(255,255,255,0.14); color: var(--ink); box-shadow: 0 20px 60px rgba(0,0,0,0.45); font: 400 13.5px/1.6 Inter, system-ui, sans-serif; text-align: left; text-shadow: none; }
#about .ab-head { display: flex; align-items: center; margin-bottom: 6px; }
#about .ab-title { font-family: 'Cormorant Garamond', serif; font-size: 26px; color: var(--accent); }
#about .ab-close { margin-left: auto; background: rgba(255,255,255,0.1); border: 0; color: var(--ink); width: 28px; height: 28px; border-radius: 99px; cursor: pointer; }
#about h3 { font: 500 11px Inter, sans-serif; letter-spacing: 0.12em; text-transform: uppercase; color: var(--accent); margin: 16px 0 4px; padding-top: 12px; border-top: 1px solid rgba(255,255,255,0.08); }
#about p { margin: 4px 0; color: var(--muted); }
#about p.lead { font-family: 'Cormorant Garamond', serif; font-style: italic; font-size: 19px; color: var(--ink); line-height: 1.45; }
#about a { color: var(--accent); }
#about ul { margin: 4px 0; padding-left: 18px; color: var(--muted); }
#about textarea, #about input { width: 100%; box-sizing: border-box; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.14); border-radius: 10px; color: var(--ink); font: 13px Inter, sans-serif; padding: 8px 10px; margin-top: 6px; }
#about textarea { min-height: 84px; resize: vertical; }
#about textarea:focus, #about input:focus { outline: none; border-color: rgba(242, 181, 68, 0.6); }
#about .ab-row { display: flex; align-items: center; gap: 10px; margin-top: 10px; }
#about .ab-send { background: var(--accent); color: #2a1d0c; border: 0; border-radius: 999px; padding: 8px 18px; font: 600 12.5px Inter, sans-serif; cursor: pointer; }
#about .ab-send:disabled { opacity: 0.5; cursor: default; }
#about .ab-msg { color: var(--muted); font-size: 12.5px; }
#about small { color: var(--muted); font-size: 11.5px; }
.about-link { margin-top: 18px; }
.about-link button { background: none; border: 0; color: var(--muted); font: 12px Inter, sans-serif; letter-spacing: 0.04em; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: rgba(251, 243, 228, 0.3); }
.about-link button:hover { color: var(--ink); }
`;

const html = `
<div class="ab-card" role="dialog" aria-modal="true" aria-labelledby="ab-title">
  <div class="ab-head"><span class="ab-title" id="ab-title">About Marigold Vale</span><button class="ab-close" title="Close (Esc)" aria-label="Close">✕</button></div>
  <p class="lead">A peaceful country village to wander in your browser: steam trains in the hills, canal country, street cricket, tea at the stall, and postcards hidden all around the vale.</p>
  <p>Marigold Vale, a village game, is made for a desktop or laptop computer with a keyboard and mouse. It is free, with no download and no account; nothing about your walk is saved. All places and names in it are made up.</p>
  <p>${MADE_BY}${CONTACT ? ` Contact: <a href="mailto:${CONTACT}">${CONTACT}</a>` : ''}</p>

  <h3>Feedback</h3>
  <p>Found a bug, got stuck, or loved something? Tell us.</p>
  <form class="ab-form">
    <textarea name="message" maxlength="3000" placeholder="What happened, or what would you like to see?" required></textarea>
    <input name="contact" maxlength="200" placeholder="Email or handle, if you'd like a reply (optional)" autocomplete="off" />
    <div class="ab-row"><button class="ab-send" type="submit">Send</button><span class="ab-msg" aria-live="polite"></span></div>
  </form>

  <h3>Privacy</h3>
  <p>We log anonymous gameplay and device stats to make the game better: no cookies, no accounts, no personal data, and no IP addresses stored. Each visit gets a random number that lives only in this tab's memory and is forgotten when you close it.</p>
  <ul>
    <li>Where: country, region, city and time zone, worked out by our host (Cloudflare) from your connection. The address itself is never saved.</li>
    <li>Device: browser and operating system (name and version only), screen size, language, graphics card, processor cores, memory and connection type.</li>
    <li>Play: how long loading took, frame rate, time spent in each vehicle and place, which activities you tried, and any errors.</li>
    <li>How you arrived: the name of the site that linked here, and any campaign tag in the link.</li>
  </ul>
  <p>If you send feedback, we keep your message, the contact you chose to give (if any) and where in the game you were. Your settings (picture quality, mouse) are kept in your own browser only. If your browser sends Do Not Track or Global Privacy Control, no stats are sent at all. The page's fonts are served by Google Fonts.</p>

  <h3>Credits</h3>
  <ul>
    <li>Built with <a href="https://threejs.org" target="_blank" rel="noopener">three.js</a> (MIT licence) and Vite.</li>
    <li>Fonts: Cormorant Garamond and Inter, both under the SIL Open Font License 1.1.</li>
    <li>Every sound (birds, trains, rain, bells, engines) is synthesised in code as you play: there are no recordings.</li>
  </ul>
  <p><small>Build ${tele.build}</small></p>
</div>`;

const style = document.createElement('style');
style.textContent = css;
document.head.append(style);
const el = document.createElement('div');
el.id = 'about';
el.innerHTML = html;
document.body.append(el);

const form = el.querySelector('.ab-form'), msg = el.querySelector('.ab-msg'), sendBtn = el.querySelector('.ab-send');
let from = 'start';

export function toggleAbout(v) {
  const on = v ?? !el.classList.contains('show');
  el.classList.toggle('show', on);
  if (on) {
    from = document.body.classList.contains('started') ? 'game' : 'start';
    if (document.pointerLockElement) document.exitPointerLock();
    tele.count('about open');
  } else document.activeElement?.blur?.();
}

// keys typed here belong to the form, not the game; clicks don't reach the game either
el.addEventListener('keydown', (e) => { if (e.code === 'Escape') toggleAbout(false); e.stopPropagation(); });
el.addEventListener('keyup', (e) => e.stopPropagation());
for (const ev of ['mousedown', 'pointerdown', 'click', 'wheel']) el.addEventListener(ev, (e) => e.stopPropagation());
el.addEventListener('click', (e) => { if (e.target === el) toggleAbout(false); });
el.querySelector('.ab-close').addEventListener('click', () => toggleAbout(false));
// Escape while the panel is open but nothing in it has focus
addEventListener('keydown', (e) => { if (e.code === 'Escape' && el.classList.contains('show')) { toggleAbout(false); e.stopImmediatePropagation(); } }, true);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const message = form.message.value.trim(), contact = form.contact.value.trim();
  if (message.length < 2) { msg.textContent = 'Write a few words first.'; return; }
  sendBtn.disabled = true; msg.textContent = 'Sending…';
  const ok = await tele.feedback(message, contact || undefined, from);
  sendBtn.disabled = false;
  if (ok) { form.reset(); msg.textContent = 'Thank you! Your note is on its way.'; } else msg.textContent = "Sorry, that didn't go through. Please try again in a moment.";
});

// the way in: a quiet link under the keys on the start card, and a button in the bottom bar
{
  const link = document.createElement('div');
  link.className = 'about-link';
  link.innerHTML = '<button type="button">About · Privacy · Feedback</button>';
  link.querySelector('button').addEventListener('click', (e) => { e.stopPropagation(); toggleAbout(true); });
  document.querySelector('#overlay .card')?.append(link);
  const btn = document.createElement('button');
  btn.id = 'aboutbtn'; btn.title = 'About Marigold Vale, privacy and feedback'; btn.textContent = 'ⓘ About';
  btn.addEventListener('click', (e) => { e.stopPropagation(); toggleAbout(); btn.blur(); });
  for (const ev of ['mousedown', 'pointerdown']) btn.addEventListener(ev, (e) => e.stopPropagation());
  document.querySelector('#hud .btns')?.append(btn);
}
