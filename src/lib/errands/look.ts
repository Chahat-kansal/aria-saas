/**
 * ARIA-PHONE-7/8 — how Aria reads a page: everything that can be pressed or filled in, near where the page is now, with a number on it.
 * The same text runs in a remote browser, in a page of Aria's own, and in the website view of the Android app (assets/look.js; a test keeps the two the same).
 * Kept as text and not as a function: whatever packs this file may add helpers of its own, and those do not exist inside another page.
 */
export const LOOK = String.raw`(function look() {
    const clean = (t, n) => (t ?? '').replace(/\s+/g, ' ').trim().slice(0, n), H = window.innerHeight;
    document.querySelectorAll('[data-aria-n]').forEach(e => e.removeAttribute('data-aria-n'));
    // a small message or bar that floats over the page hides nothing for good: what is under it is scrolled clear before it is pressed
    const small = o => { for (let x = o; x && x !== document.body; x = x.parentElement) { const f = getComputedStyle(x).position; if (f === 'fixed' || f === 'sticky') { const b = x.getBoundingClientRect(); return b.width * b.height < innerWidth * H * 0.3; } } return false; };
    const items = [];
    // some sites keep their buttons inside a frame of their own or a closed-off part of the page. Only the website view asks for those (__ariaDeep); a frame of ANOTHER site stays closed, which is where cards and sign-ins live
    const SEL = 'a[href],button,input,select,textarea,[role=button],[role=link],[role=option],[role=combobox],[role=tab],[role=checkbox],[role=radio],[role=menuitem],[role=gridcell]', found = [], words = [], deep = (root, dx, dy, k) => {
        for (const e of root.querySelectorAll(SEL)) found.push([e, dx, dy]);
        if (!window.__ariaDeep || k > 3) return;
        for (const h of root.querySelectorAll('*')) {
            if (h.shadowRoot) { h.shadowRoot.querySelectorAll('[data-aria-n]').forEach(x => x.removeAttribute('data-aria-n')); words.push(clean(h.shadowRoot.textContent, 1500)); deep(h.shadowRoot, dx, dy, k + 1); }
            else if (h.tagName === 'IFRAME') { let d = null; try { d = h.contentDocument; } catch { d = null; } if (d && d.body) { const b = h.getBoundingClientRect(); d.querySelectorAll('[data-aria-n]').forEach(x => x.removeAttribute('data-aria-n')); words.push(clean(d.body.innerText, 2500)); deep(d, dx + b.left, dy + b.top, k + 1); } }
        }
    };
    deep(document, 0, 0, 0);
    for (const [e, dx, dy] of found) {
        if (items.length >= 90)
            break;
        const q = e.getBoundingClientRect(), r = { left: q.left + dx, top: q.top + dy, right: q.right + dx, bottom: q.bottom + dy, width: q.width, height: q.height }, i = e, home = e.getRootNode();
        if (r.width < 4 || r.height < 4 || r.bottom < -40 || r.top > H * 1.6 || r.right <= 1 || r.left > innerWidth * 2 || i.type === 'hidden' || i.disabled || getComputedStyle(e).visibility === 'hidden')
            continue;
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        // what lies under an open sheet or a banner cannot be pressed, so it is not offered
        if (cx > 0 && cy > 0 && cx < innerWidth && cy < H) { const over = (home.elementFromPoint ? home : document).elementFromPoint(cx - dx, cy - dy); if (over && !e.contains(over) && !over.contains(e) && !(i.labels && Array.from(i.labels).some(l => l.contains(over))) && !small(over)) continue; }
        const label = i.labels?.[0]?.textContent ?? (e.getAttribute('aria-labelledby') ? document.getElementById(e.getAttribute('aria-labelledby').split(' ')[0])?.textContent : ''), form = e.closest('form');
        // a box whose label only stands beside it: the words just before it are its name
        let by = ''; if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && !label && !e.getAttribute('aria-label')) for (let x = e, k = 0; x && k < 3 && !by; k++, x = x.parentElement) { const b = x.previousElementSibling, t = b && !b.querySelector('input,select,textarea,button') && !/^(INPUT|SELECT|TEXTAREA|BUTTON|SCRIPT|STYLE)$/.test(b.tagName) ? clean(b.textContent, 61) : ''; if (t.length <= 60) by = t; }
        const name = clean([e.getAttribute('aria-label'), label || by, i.placeholder, i.name, e.id, e.getAttribute('autocomplete')].filter(Boolean).join(' '), 140);
        const text = clean(e.innerText || (i.type === 'submit' || i.type === 'button' ? i.value : '') || e.getAttribute('aria-label') || e.getAttribute('title'), 160);
        if (!text && !name)
            continue;
        // a link that opens a new window would leave the page being watched
        if (e.tagName === 'A')
            e.removeAttribute('target');
        const n = items.length;
        e.setAttribute('data-aria-n', String(n));
        const field = /^(INPUT|TEXTAREA)$/.test(e.tagName) && !/^(submit|button|checkbox|radio|image|reset)$/.test(i.type);
        items.push({ n, tag: e.tagName.toLowerCase(), type: e.tagName === 'BUTTON' ? e.type : i.type ?? '', text, href: e.tagName === 'A' ? e.href : '', name, value: field && i.type !== 'password' ? clean(i.value, 80) : '', form: form?.action && typeof form.action === 'string' ? form.action : '', search: field && !form?.querySelector('input[type=password],input[autocomplete^=cc-]') && (i.type === 'search' || form?.getAttribute('role') === 'search' || e.getAttribute('role') === 'combobox' || /search|\bq\b|query|destination|where to|suburb|location/i.test(name)) });
    }
    const from = Math.max(0, window.scrollY), all = document.body?.innerText ?? '', share = document.documentElement.scrollHeight > 0 ? from / document.documentElement.scrollHeight : 0;
    return { title: clean(document.title, 160), text: all.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').slice(Math.floor(all.length * share * 0.92), Math.floor(all.length * share * 0.92) + 6500).concat(words.length ? ('\n' + words.join('\n')).slice(0, 1400) : ''), items };
})()`
