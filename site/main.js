// Settle landing page: theme swatches, the replayed decision demo and the copy button.
// Demo data is taken from fixtures/rent-or-buy (conversation and expected states).

;(function () {
  'use strict'

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  /* ---------- tiny DOM helper ---------- */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag)
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue
        if (k === 'class') el.className = v
        else if (k === 'text') el.textContent = v
        else el.setAttribute(k, v === true ? '' : v)
      }
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)))
    }
    return el
  }

  /* ---------- theme swatches ---------- */
  const SKIN_KEY = 'settle-site-skin'
  const SKIN_BG = { midnight: '#0b0f12', light: '#ffffff', dark: '#16191b', paper: '#f6f3ec' }
  const root = document.documentElement
  const themeMeta = document.querySelector('meta[name="theme-color"]')
  const systemLight = window.matchMedia('(prefers-color-scheme: light)')

  function currentSkin() {
    return root.dataset.skin || (systemLight.matches ? 'light' : 'midnight')
  }
  function paintSkinButtons() {
    const skin = currentSkin()
    document.querySelectorAll('[data-skin-btn]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.skinBtn === skin))
    })
    if (themeMeta) themeMeta.setAttribute('content', SKIN_BG[skin])
  }
  function applySkin(skin, save) {
    root.dataset.skin = skin
    if (save) {
      try {
        localStorage.setItem(SKIN_KEY, skin)
      } catch {
        /* storage unavailable */
      }
    }
    paintSkinButtons()
  }
  try {
    const saved = localStorage.getItem(SKIN_KEY)
    if (saved && SKIN_BG[saved]) root.dataset.skin = saved
  } catch {
    /* storage unavailable */
  }
  paintSkinButtons()
  systemLight.addEventListener('change', paintSkinButtons)
  document.querySelectorAll('[data-skin-btn]').forEach((b) => {
    b.addEventListener('click', () => applySkin(b.dataset.skinBtn, true))
  })

  /* ---------- copy the commands ---------- */
  const copyBtn = document.getElementById('copy-cmd')
  const cmd = document.getElementById('cmd')
  if (copyBtn && cmd) {
    const text =
      'git clone https://github.com/PrataapMS/settle.git\ncd settle\npnpm install\npnpm dev:mock'
    copyBtn.addEventListener('click', () => {
      const done = (label) => {
        copyBtn.textContent = label
        setTimeout(() => {
          copyBtn.textContent = 'Copy'
        }, 1800)
      }
      const selectFallback = () => {
        const range = document.createRange()
        range.selectNodeContents(cmd)
        const sel = window.getSelection()
        sel.removeAllRanges()
        sel.addRange(range)
        done('Selected')
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => done('Copied'), selectFallback)
      } else {
        selectFallback()
      }
    })
  }

  /* ---------- demo ---------- */
  const convo = document.getElementById('convo')
  const panelEl = document.getElementById('panel')
  const demo = document.getElementById('demo')
  const meta = document.getElementById('demo-meta')
  const playBtn = document.getElementById('demo-play')
  if (!convo || !panelEl || !demo) return

  const SVG_NS = 'http://www.w3.org/2000/svg'
  const MARK_PATHS = ['M3 8h18', 'M12 8 8 19h8l-4-11']

  const V = {
    1: {
      status: ['partial', 'Partial'],
      verdict: 'Rent now; buying is gated',
      direction:
        'Rent now, and do not buy unless the house passes a 5-year stay test, an all-in cost test and a post-closing cash-reserve test.',
      conf: 18,
      risk: 68,
      ev: 0,
      evSub: '0 of 9 inputs known',
      pass: 0,
      prot: 3,
      ceiling: 'Recommend',
      rent: 76,
      buy: 54,
      d: null,
      gates: [
        ['unk', 'Stay horizon', '—'],
        ['unk', 'Affordability', '—'],
        ['unk', 'Post-close reserve', '—'],
      ],
    },
    2: {
      status: ['evolving', 'Evolving'],
      verdict: 'Rent by default; buying is now feasible, not yet better',
      direction: 'Keep renting; turn the savings into a measured buy test, not a purchase.',
      conf: 48,
      risk: 62,
      ev: 9,
      evSub: '1 of 9 inputs known',
      pass: 0,
      prot: 3,
      ceiling: 'Recommend',
      rent: 76,
      buy: 58,
      d: { conf: 30, risk: -6, ev: 9, rent: 0, buy: 4, ceil: 0 },
      gates: [
        ['unk', 'Stay horizon', '—'],
        ['unk', 'Affordability', '—'],
        ['part', 'Post-close reserve', 'savings cover'],
      ],
    },
    3: {
      status: ['ready', 'Ready'],
      verdict:
        'Buying is safe on every protective gate; renting is still about ₹43k a month cheaper',
      direction:
        'Lean rent and invest the difference. Switch to buy only if you can justify 4%+ yearly price growth, or you value owning above about ₹40k a month.',
      conf: 74,
      risk: 44,
      ev: 72,
      evSub: '9 of 10 inputs known',
      pass: 3,
      prot: 3,
      ceiling: 'Prepare',
      rent: 81,
      buy: 67,
      d: { conf: 26, risk: -18, ev: 63, rent: 5, buy: 9, ceil: 2 },
      gates: [
        ['pass', 'Stay horizon', '7 years'],
        ['pass', 'Affordability', '22.9%'],
        ['pass', 'Post-close reserve', '8 months'],
        ['fail', 'Price-to-rent · advisory', '21.8'],
      ],
    },
  }

  const STEPS = [
    {
      user: 'Help me decide between renting a house or buying a house?',
      route: 'new_decision',
      conf: 97,
      v: 1,
      reply:
        'Default decision: rent now. Buying should not proceed until it passes three gates: you expect to stay at least 5 years, the all-in monthly cost is affordable, and you still keep 6 months of essential expenses in cash after closing.',
    },
    {
      user: "Let's say renting is good, but purchasing is also possible as there is enough savings for it.",
      route: 'adds_evidence',
      conf: 84,
      v: 2,
      reply:
        'Update: enough savings moves buying from impossible to possible, but not from possible to better. If your savings cover the down payment but leave you thin afterwards, buying is still fragile.',
    },
    {
      user: 'Hmm, okay',
      route: 'too_vague',
      conf: 93,
      v: 2,
      applied: false,
      questions: [
        'How much cash would remain after the down payment, stamp duty and registration?',
        'What monthly rent have you found for comparable homes in the same area?',
      ],
    },
    {
      user: "We'd stay at least 7 years; both our jobs are in Pune. Comparable 3BHK rent is ₹42,000 a month. The flat is ₹1.1 Cr; the bank quoted 8.5% for 20 years with 20% down. After down payment and closing we'd still have 8 months of expenses. Household gross income is ₹3.6 L a month.",
      route: 'adds_evidence',
      conf: 98,
      v: 3,
      reply:
        'Update: buying now passes all three protective gates, but passing the gates makes it safe, not cheaper. A ₹88 L loan at 8.5% over 20 years is an EMI of about ₹76,400; all in, about ₹82,400 a month, 23% of gross income. The economics still lean rent.',
    },
  ]
  const STEP_FOR_V = { 1: 0, 2: 1, 3: 3 }

  function signed(n) {
    return (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n)
  }

  /* conversation items */
  function userMsg(step, i) {
    return h(
      'div',
      { class: 'msg msg-user' },
      h('span', { class: 'msg-eyebrow', text: 'You · turn ' + (i + 1) }),
      h('div', { class: 'bubble', text: step.user }),
    )
  }
  function avatar() {
    const svg = document.createElementNS(SVG_NS, 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('aria-hidden', 'true')
    for (const d of MARK_PATHS) {
      const path = document.createElementNS(SVG_NS, 'path')
      path.setAttribute('d', d)
      svg.append(path)
    }
    return h('span', { class: 'avatar' }, svg)
  }
  function responseMsg(step, i) {
    if (step.applied === false) {
      return h(
        'div',
        { class: 'msg msg-reply' },
        avatar(),
        h(
          'div',
          { class: 'reply-body' },
          h(
            'div',
            { class: 'card-clar' },
            h(
              'div',
              { class: 'upd-top' },
              h('span', { class: 'clar-h', text: 'Not applied' }),
              h('span', { class: 'route', text: step.route + ' · ' + step.conf + '%' }),
              h('span', { class: 'upd-eyebrow', text: 'State stays v' + step.v }),
            ),
            h('p', {
              class: 'reply-text',
              text: "That doesn't move the decision yet. Any of these would:",
            }),
            h(
              'div',
              { class: 'clar-qs' },
              step.questions.map((q) => h('div', { class: 'clar-q', text: q })),
            ),
          ),
        ),
      )
    }
    const v = V[step.v]
    const d = v.d
    return h(
      'div',
      { class: 'msg msg-reply' },
      avatar(),
      h(
        'div',
        { class: 'reply-body' },
        h('p', { class: 'reply-text', text: step.reply }),
        h(
          'div',
          { class: 'card-upd' },
          h(
            'div',
            { class: 'upd-top' },
            h('span', { class: 'upd-eyebrow', text: 'Decision update · turn ' + (i + 1) }),
            h('span', { class: 'route', text: step.route + ' · ' + step.conf + '%' }),
          ),
          h('p', { class: 'verdict', text: v.verdict }),
          h(
            'p',
            { class: 'upd-row' },
            h(
              'span',
              null,
              'Confidence ',
              h('b', { text: v.conf + '%' }),
              d ? ' (' + signed(d.conf) + ')' : '',
            ),
            h(
              'span',
              null,
              'Risk ',
              h('b', { text: v.risk + '%' }),
              d ? ' (' + signed(d.risk) + ')' : '',
            ),
            h(
              'span',
              null,
              'Rent ',
              h('b', { text: String(v.rent) }),
              ' · Buy ',
              h('b', { text: String(v.buy) }),
            ),
            h('span', null, 'Ceiling ', h('b', { text: v.ceiling })),
          ),
        ),
      ),
    )
  }
  function pendingCard() {
    const t = h('span', { class: 'pending-t', text: 'Checking the message…' })
    const el = h(
      'div',
      { class: 'msg msg-reply' },
      avatar(),
      h(
        'div',
        { class: 'reply-body' },
        h(
          'div',
          { class: 'pending' },
          t,
          h('div', { class: 'sk w70' }),
          h('div', { class: 'sk w45' }),
        ),
      ),
    )
    el.label = t
    return el
  }

  /* panel, built once and updated in place so bars can animate */
  const P = {}
  function buildPanel() {
    P.title = h('span', { class: 'p-title' })
    P.badge = h('span', { class: 'badge' })
    P.stepper = h(
      'div',
      { class: 'stepper', role: 'group', 'aria-label': 'Show decision state after turn' },
      [1, 2, 3].map((n) => {
        const b = h('button', { type: 'button', 'aria-pressed': 'false', text: 'v' + n })
        b.addEventListener('click', () => jumpTo(STEP_FOR_V[n]))
        return b
      }),
    )
    P.banner = h(
      'p',
      { class: 'banner', hidden: true },
      h('b', { text: 'Last message not applied. ' }),
      'The decision state stays where it was.',
    )
    P.dirText = h('p', { class: 'p-dir-text' })
    P.verdict = h('p', { class: 'p-verdict' })

    function tile(cls, label) {
      const t = {
        v: h('span', { class: 'tile-v' }),
        fill: h('i'),
        d: h('span', { class: 'tile-d' }),
      }
      t.el = h(
        'div',
        { class: 'tile ' + cls },
        h('span', { class: 'tile-k', text: label }),
        t.v,
        h('div', { class: 'bar' }, t.fill),
        t.d,
      )
      return t
    }
    P.tConf = tile('tile-conf', 'Confidence')
    P.tRisk = tile('tile-risk', 'Risk')
    P.tEv = tile('tile-ev', 'Evidence strength')
    P.tGate = tile('tile-gate', 'Protective gates')

    function tot(cls, name) {
      const t = { fill: h('i'), n: h('span', { class: 'tot-n' }) }
      t.el = h(
        'div',
        { class: 'tot ' + cls },
        h('span', { text: name }),
        h('div', { class: 'bar' }, t.fill),
        t.n,
      )
      return t
    }
    P.rent = tot('tot-a', 'Rent')
    P.buy = tot('tot-b', 'Buy')
    P.gates = h('div', { class: 'p-gates' })

    panelEl.append(
      h('div', { class: 'p-head' }, P.title, P.badge, P.stepper),
      P.banner,
      h(
        'div',
        { class: 'p-dir' },
        h('span', { class: 'p-label', text: 'Direction' }),
        P.dirText,
        P.verdict,
      ),
      h('div', { class: 'tiles' }, P.tConf.el, P.tRisk.el, P.tEv.el, P.tGate.el),
      h(
        'div',
        { class: 'p-sec' },
        h(
          'div',
          { class: 'p-sec-h' },
          'Decision matrix',
          h('span', { text: 'weighted score of 100' }),
        ),
        P.rent.el,
        P.buy.el,
      ),
      h(
        'div',
        { class: 'p-sec' },
        h('div', { class: 'p-sec-h' }, 'Gates', h('span', { text: 'protective hold the ceiling' })),
        P.gates,
      ),
    )
  }

  const counters = new WeakMap()
  function countTo(el, to, suffix, animate) {
    const from = counters.get(el) ?? to
    counters.set(el, to)
    if (!animate || from === to) {
      el.firstChild
        ? (el.firstChild.textContent = to + suffix)
        : el.prepend(document.createTextNode(to + suffix))
      return
    }
    const t0 = performance.now()
    const dur = 900
    const node = el.firstChild || el.appendChild(document.createTextNode(''))
    function tick(now) {
      const p = Math.min(1, (now - t0) / dur)
      const e = 1 - Math.pow(1 - p, 3)
      node.textContent = Math.round(from + (to - from) * e) + suffix
      if (p < 1) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }
  function deltaWords(n, unit, base) {
    if (n === 0) return 'No change vs v' + base
    return (n > 0 ? 'Up ' : 'Down ') + Math.abs(n) + ' ' + unit + ' vs v' + base
  }
  function setDelta(el, n, unit, base, goodWhenDown) {
    el.className = 'tile-d'
    if (n == null) {
      el.textContent = 'First version'
      return
    }
    el.textContent = deltaWords(n, unit, base)
    if (n > 0) el.classList.add(goodWhenDown ? 'down' : 'up')
    if (n < 0) el.classList.add(goodWhenDown ? 'good-down' : 'down')
  }
  function flash(el) {
    if (reduceMotion) return
    el.classList.remove('flash')
    void el.offsetWidth
    el.classList.add('flash')
  }

  let shownV = 0
  function renderPanel(vn, notApplied, animate) {
    const v = V[vn]
    const changed = shownV !== vn
    const base = vn - 1
    P.title.textContent = 'Decision state v' + vn
    P.badge.className = 'badge badge-' + v.status[0]
    P.badge.textContent = v.status[1]
    P.stepper
      .querySelectorAll('button')
      .forEach((b, i) => b.setAttribute('aria-pressed', String(i + 1 === vn)))
    P.banner.hidden = !notApplied
    P.dirText.textContent = v.direction
    P.verdict.textContent = v.verdict

    countTo(P.tConf.v, v.conf, '%', animate)
    countTo(P.tRisk.v, v.risk, '%', animate)
    countTo(P.tEv.v, v.ev, '%', animate)
    P.tGate.v.textContent = v.pass + ' of ' + v.prot
    P.tConf.fill.style.width = v.conf + '%'
    P.tRisk.fill.style.width = v.risk + '%'
    P.tEv.fill.style.width = v.ev + '%'
    P.tGate.fill.style.width = (v.pass / v.prot) * 100 + '%'
    setDelta(P.tConf.d, v.d && v.d.conf, 'pts', base, false)
    setDelta(P.tRisk.d, v.d && v.d.risk, 'pts', base, true)
    P.tEv.d.className = 'tile-d'
    P.tEv.d.textContent = v.evSub
    P.tGate.d.className = 'tile-d' + (v.d && v.d.ceil > 0 ? ' up' : '')
    P.tGate.d.textContent =
      'Ceiling: ' + v.ceiling + (v.d && v.d.ceil > 0 ? ' · up ' + v.d.ceil + ' steps' : '')

    P.rent.fill.style.width = v.rent + '%'
    P.buy.fill.style.width = v.buy + '%'
    P.rent.n.replaceChildren(
      String(v.rent),
      v.d && v.d.rent ? h('em', { text: signed(v.d.rent) }) : '',
    )
    P.buy.n.replaceChildren(String(v.buy), v.d && v.d.buy ? h('em', { text: signed(v.d.buy) }) : '')

    const LABEL = { pass: '✓ Pass', fail: '✕ Fail', part: '◐ Partial', unk: '? Unknown' }
    P.gates.replaceChildren(
      ...v.gates.map(([s, name, val]) =>
        h(
          'div',
          { class: 'g-row' },
          h('span', { class: 'st st-' + s, text: LABEL[s] }),
          h('span', { text: name }),
          h('span', { class: 'g-val', text: val }),
        ),
      ),
    )

    if (changed && animate) [P.tConf.el, P.tRisk.el, P.tEv.el, P.tGate.el].forEach(flash)
    shownV = vn
  }

  function setMeta(i) {
    meta.textContent = 'v' + STEPS[i].v + ' · turn ' + (i + 1)
  }
  function scrollConvo() {
    convo.scrollTop = convo.scrollHeight
  }

  // Render steps 0..i instantly.
  function renderUpTo(i) {
    convo.replaceChildren()
    for (let k = 0; k <= i; k++) convo.append(userMsg(STEPS[k], k), responseMsg(STEPS[k], k))
    convo.querySelectorAll('.msg').forEach((m) => {
      m.style.animation = 'none'
    })
    renderPanel(STEPS[i].v, STEPS[i].applied === false, false)
    setMeta(i)
    scrollConvo()
  }

  let run = 0
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))

  async function playFrom(start) {
    const id = ++run
    playBtn.textContent = 'Playing'
    for (let i = start; i < STEPS.length; i++) {
      const step = STEPS[i]
      convo.append(userMsg(step, i))
      scrollConvo()
      await wait(700)
      if (id !== run) return
      const pend = pendingCard()
      convo.append(pend)
      scrollConvo()
      await wait(650)
      if (id !== run) return
      if (step.applied !== false) {
        pend.label.textContent = 'Reasoning…'
        await wait(900)
        if (id !== run) return
        pend.label.textContent = 'Validating…'
        await wait(500)
        if (id !== run) return
      }
      pend.replaceWith(responseMsg(step, i))
      renderPanel(step.v, step.applied === false, true)
      setMeta(i)
      scrollConvo()
      await wait(i === STEPS.length - 1 ? 0 : 3200)
      if (id !== run) return
    }
    playBtn.textContent = 'Replay'
  }

  function jumpTo(i) {
    run++
    playBtn.textContent = 'Replay'
    renderUpTo(i)
  }

  buildPanel()
  playBtn.addEventListener('click', () => {
    renderUpTo(0)
    if (reduceMotion) {
      jumpTo(STEPS.length - 1)
      return
    }
    playFrom(1)
  })

  if (reduceMotion) {
    renderUpTo(STEPS.length - 1)
  } else {
    renderUpTo(0)
    let started = false
    const io = new IntersectionObserver(
      (entries) => {
        if (!started && entries.some((e) => e.isIntersecting)) {
          started = true
          io.disconnect()
          setTimeout(() => {
            if (shownV === 1 && run === 0) playFrom(1)
          }, 1400)
        }
      },
      { threshold: 0.1 },
    )
    io.observe(demo)
  }
})()
