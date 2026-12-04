// Settle landing page: Engine view, "Under the hood" panels, the weights playground,
// the hero star field, the replayed decision demo, theme swatches and the copy button.
// Demo and playground numbers come from fixtures/rent-or-buy (conversation and expected states).

;(function () {
  'use strict'

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const root = document.documentElement

  function store(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key)
      localStorage.setItem(key, value)
    } catch {
      /* storage unavailable */
    }
    return null
  }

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
  const SKIN_BG = { midnight: '#070b0e', light: '#ffffff', dark: '#121517', paper: '#f6f3ec' }
  const themeMeta = document.querySelector('meta[name="theme-color"]')
  const skinListeners = []
  function currentSkin() {
    return root.dataset.skin || 'midnight'
  }
  function paintSkins() {
    const skin = currentSkin()
    document.querySelectorAll('[data-skin-btn]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.skinBtn === skin))
    })
    if (themeMeta) themeMeta.setAttribute('content', SKIN_BG[skin])
    skinListeners.forEach((fn) => fn())
  }
  const savedSkin = store(SKIN_KEY)
  if (savedSkin && SKIN_BG[savedSkin] && savedSkin !== 'midnight') root.dataset.skin = savedSkin
  document.querySelectorAll('[data-skin-btn]').forEach((b) => {
    b.addEventListener('click', () => {
      const skin = b.dataset.skinBtn
      if (skin === 'midnight') delete root.dataset.skin
      else root.dataset.skin = skin
      store(SKIN_KEY, skin)
      paintSkins()
    })
  })
  paintSkins()

  /* ---------- "Under the hood" panels and Engine view ---------- */
  const GLYPHS = '▓▒░<>/\\_=+*#01'
  function decode(el) {
    if (!el || reduceMotion) return
    const text = el.dataset.text || el.textContent
    el.dataset.text = text
    const t0 = performance.now()
    const dur = 420
    function tick(now) {
      const p = Math.min(1, (now - t0) / dur)
      const solid = Math.floor(text.length * p)
      let out = text.slice(0, solid)
      for (let i = solid; i < text.length; i++) {
        out += text[i] === ' ' ? ' ' : GLYPHS[(i * 7 + Math.floor(now / 40)) % GLYPHS.length]
      }
      el.textContent = out
      if (p < 1) requestAnimationFrame(tick)
      else el.textContent = text
    }
    requestAnimationFrame(tick)
  }

  const engButtons = Array.from(document.querySelectorAll('.eng-btn'))
  function setPanel(btn, open) {
    const panel = document.getElementById(btn.getAttribute('aria-controls'))
    if (!panel) return
    const wasOpen = !panel.hidden
    btn.setAttribute('aria-expanded', String(open))
    panel.hidden = !open
    if (open && !wasOpen) decode(panel.querySelector('.eng-title'))
  }
  engButtons.forEach((btn) => {
    btn.addEventListener('click', () => setPanel(btn, btn.getAttribute('aria-expanded') !== 'true'))
  })

  const XRAY_KEY = 'settle-site-engine-view'
  const xray = document.getElementById('xray')
  function setXray(on, save) {
    root.classList.toggle('xray', on)
    if (xray) xray.setAttribute('aria-checked', String(on))
    engButtons.forEach((b) => setPanel(b, on))
    if (save) store(XRAY_KEY, on ? 'on' : 'off')
  }
  if (xray)
    xray.addEventListener('click', () =>
      setXray(xray.getAttribute('aria-checked') !== 'true', true),
    )
  if (store(XRAY_KEY) === 'on') setXray(true, false)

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

  /* ---------- weights playground (scores from v3 of the fixture) ---------- */
  const CRITERIA = [
    { id: 'horizon', label: "How long you'll stay", w: 25, rent: 4, buy: 4 },
    { id: 'cost', label: 'Monthly cost', w: 25, rent: 4, buy: 2 },
    { id: 'cash', label: 'Cash left over', w: 20, rent: 5, buy: 4 },
    { id: 'move', label: 'Freedom to move', w: 15, rent: 5, buy: 2 },
    { id: 'own', label: 'Owning your home', w: 15, rent: 2, buy: 5 },
  ]
  const slidersEl = document.getElementById('sliders')
  if (slidersEl) {
    const outputs = {}
    CRITERIA.forEach((c) => {
      const id = 'w-' + c.id
      const input = h('input', {
        type: 'range',
        id,
        min: '0',
        max: '50',
        step: '1',
        value: String(c.w),
      })
      const out = h('output', { for: id, text: String(c.w) })
      outputs[c.id] = out
      input.addEventListener('input', () => {
        c.w = Number(input.value)
        out.textContent = input.value
        updateScores()
      })
      slidersEl.append(
        h('div', { class: 'sl' }, h('label', { for: id, text: c.label }), input, out),
      )
    })

    // Scale raw slider values to whole weights that add up to exactly 100 (largest remainder).
    function scaled() {
      const raw = CRITERIA.map((c) => c.w)
      const sum = raw.reduce((a, b) => a + b, 0)
      if (sum === 0) return CRITERIA.map(() => 20)
      const exact = raw.map((w) => (w * 100) / sum)
      const base = exact.map(Math.floor)
      let left = 100 - base.reduce((a, b) => a + b, 0)
      exact
        .map((x, i) => [x - Math.floor(x), i])
        .sort((a, b) => b[0] - a[0])
        .forEach(([, i]) => {
          if (left > 0) {
            base[i] += 1
            left -= 1
          }
        })
      return base
    }
    const barRent = document.getElementById('bar-rent')
    const barBuy = document.getElementById('bar-buy')
    const nRent = document.getElementById('n-rent')
    const nBuy = document.getElementById('n-buy')
    const note = document.getElementById('sb-note')
    const calc = document.getElementById('calc-live')
    function updateScores() {
      const w = scaled()
      const total = (key) => Math.round(CRITERIA.reduce((s, c, i) => s + w[i] * c[key], 0) / 5)
      const rent = total('rent')
      const buy = total('buy')
      nRent.textContent = String(rent)
      nBuy.textContent = String(buy)
      barRent.style.width = rent + '%'
      barBuy.style.width = buy + '%'
      const gap = Math.abs(rent - buy)
      note.textContent =
        gap === 0
          ? "It's a tie. Time for more facts."
          : (rent > buy ? 'Rent' : 'Buy') +
            ' leads by ' +
            gap +
            (gap === 1 ? ' point.' : ' points.')
      if (calc) {
        const terms = (key) => CRITERIA.map((c, i) => w[i] + '×' + c[key]).join(' + ')
        calc.textContent =
          'weights = ' +
          w.join(' · ') +
          '   (sum 100)\n' +
          'Rent = round((' +
          terms('rent') +
          ') ÷ 5) = ' +
          rent +
          '\n' +
          'Buy  = round((' +
          terms('buy') +
          ') ÷ 5) = ' +
          buy
      }
    }
    updateScores()
  }

  /* ---------- hero star field ---------- */
  const canvas = document.getElementById('field')
  if (canvas && canvas.getContext) {
    const ctx = canvas.getContext('2d')
    let color = '107, 201, 202'
    let W = 0
    let H = 0
    let pts = []
    let running = false
    let seed = 7
    const rand = () => {
      seed = (seed * 16807) % 2147483647
      return (seed - 1) / 2147483646
    }
    function readColor() {
      const c = getComputedStyle(root).getPropertyValue('--primary').trim()
      const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c)
      if (m) color = [m[1], m[2], m[3]].map((x) => parseInt(x, 16)).join(', ')
    }
    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      W = canvas.clientWidth
      H = canvas.clientHeight
      canvas.width = W * dpr
      canvas.height = H * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      seed = 7
      const n = Math.min(110, Math.round((W * H) / 13000))
      pts = Array.from({ length: n }, () => ({
        x: rand() * W,
        y: rand() * H,
        vx: (rand() - 0.5) * 0.25,
        vy: (rand() - 0.5) * 0.25,
        r: rand() * 1.4 + 0.4,
        p: rand() * Math.PI * 2,
      }))
    }
    function draw(t) {
      ctx.clearRect(0, 0, W, H)
      const LINK = 130
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i]
        for (let j = i + 1; j < pts.length; j++) {
          const b = pts[j]
          const dx = a.x - b.x
          const dy = a.y - b.y
          const d = Math.hypot(dx, dy)
          if (d < LINK) {
            ctx.strokeStyle = 'rgba(' + color + ', ' + (0.18 * (1 - d / LINK)).toFixed(3) + ')'
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.moveTo(a.x, a.y)
            ctx.lineTo(b.x, b.y)
            ctx.stroke()
          }
        }
      }
      for (const a of pts) {
        const tw = 0.55 + 0.45 * Math.sin(t / 900 + a.p)
        ctx.fillStyle = 'rgba(' + color + ', ' + (0.35 + 0.5 * tw).toFixed(3) + ')'
        ctx.beginPath()
        ctx.arc(a.x, a.y, a.r * (a.r > 1.5 ? 1.4 : 1), 0, Math.PI * 2)
        ctx.fill()
      }
    }
    function step(t) {
      if (!running) return
      for (const a of pts) {
        a.x += a.vx
        a.y += a.vy
        if (a.x < -10) a.x = W + 10
        if (a.x > W + 10) a.x = -10
        if (a.y < -10) a.y = H + 10
        if (a.y > H + 10) a.y = -10
      }
      draw(t)
      requestAnimationFrame(step)
    }
    readColor()
    resize()
    draw(0)
    skinListeners.push(() => {
      readColor()
      if (!running) draw(0)
    })
    window.addEventListener('resize', () => {
      resize()
      if (!running) draw(0)
    })
    if (!reduceMotion) {
      new IntersectionObserver((entries) => {
        const visible = entries.some((e) => e.isIntersecting)
        if (visible && !running) {
          running = true
          requestAnimationFrame(step)
        } else if (!visible) {
          running = false
        }
      }).observe(canvas)
    }
  }

  /* ---------- the replayed decision ---------- */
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
      status: ['partial', 'Getting started'],
      verdict: 'Rent now; buying is gated',
      direction:
        "Rent for now. Don't buy unless you'll stay 5+ years, can afford the full monthly cost, and still have 6 months of savings after buying.",
      conf: 18,
      risk: 68,
      ev: 0,
      evSub: '0 of 9 facts known',
      pass: 0,
      prot: 3,
      ceiling: 'Recommend',
      rent: 76,
      buy: 54,
      d: null,
      gates: [
        ['unk', 'Staying 5+ years', 'not known'],
        ['unk', 'Affordable monthly', 'not known'],
        ['unk', 'Savings left after', 'not known'],
      ],
    },
    2: {
      status: ['evolving', 'Taking shape'],
      verdict: 'Rent by default; buying is now possible, not yet better',
      direction:
        'Keep renting for now. Your savings make buying possible, so test it properly before committing.',
      conf: 48,
      risk: 62,
      ev: 9,
      evSub: '1 of 9 facts known',
      pass: 0,
      prot: 3,
      ceiling: 'Recommend',
      rent: 76,
      buy: 58,
      d: { conf: 30, risk: -6, rent: 0, buy: 4, ceil: 0 },
      gates: [
        ['unk', 'Staying 5+ years', 'not known'],
        ['unk', 'Affordable monthly', 'not known'],
        ['part', 'Savings left after', 'partly known'],
      ],
    },
    3: {
      status: ['ready', 'Clear'],
      verdict: 'Buying is safe on every check, but renting is still about ₹43k a month cheaper',
      direction:
        'Lean rent and invest the difference. Switch to buy only if you expect prices to grow 4%+ a year, or owning is worth over ₹40k a month to you.',
      conf: 74,
      risk: 44,
      ev: 72,
      evSub: '9 of 10 facts known',
      pass: 3,
      prot: 3,
      ceiling: 'Help you prepare',
      rent: 81,
      buy: 67,
      d: { conf: 26, risk: -18, rent: 5, buy: 9, ceil: 2 },
      gates: [
        ['pass', 'Staying 5+ years', '7 years'],
        ['pass', 'Affordable monthly', '23% of income'],
        ['pass', 'Savings left after', '8 months'],
        ['fail', 'Price vs rent (advice only)', '21.8'],
      ],
    },
  }

  const STEPS = [
    {
      user: 'Help me decide between renting a house or buying a house?',
      label: 'New decision',
      conf: 97,
      v: 1,
      reply:
        "Start with renting. Buying should wait until it passes three checks: you'll stay at least 5 years, the full monthly cost is affordable, and you'll still have 6 months of savings after buying.",
    },
    {
      user: "Let's say renting is good, but purchasing is also possible as there is enough savings for it.",
      label: 'New facts',
      conf: 84,
      v: 2,
      reply:
        "Enough savings makes buying possible, but not yet better. If buying would leave you with thin savings, it's still risky.",
    },
    {
      user: 'Hmm, okay',
      label: 'Too vague',
      conf: 93,
      v: 2,
      applied: false,
      questions: [
        'How much cash would you have left after the down payment and fees?',
        "What's the monthly rent for similar homes nearby?",
      ],
    },
    {
      user: "We'd stay at least 7 years; both our jobs are in Pune. Comparable 3BHK rent is ₹42,000 a month. The flat is ₹1.1 Cr; the bank quoted 8.5% for 20 years with 20% down. After down payment and closing we'd still have 8 months of expenses. Household gross income is ₹3.6 L a month.",
      label: 'New facts',
      conf: 98,
      v: 3,
      reply:
        "Buying now passes all three safety checks. Safe, but not cheaper: the loan payment is about ₹76,400 a month, about ₹82,400 with upkeep. That's 23% of your income, well within limits. On cost alone, renting still wins.",
    },
  ]
  const STEP_FOR_V = { 1: 0, 2: 1, 3: 3 }
  const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n)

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
  function userMsg(step, i) {
    return h(
      'div',
      { class: 'msg msg-user' },
      h('span', { class: 'msg-eyebrow', text: 'You · message ' + (i + 1) }),
      h('div', { class: 'bubble', text: step.user }),
    )
  }
  function responseMsg(step) {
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
              h('span', { class: 'clar-h', text: 'Nothing changed' }),
              h('span', { class: 'route', text: step.label + ' · ' + step.conf + '% sure' }),
              h('span', { class: 'upd-eyebrow', text: 'Still v' + step.v }),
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
            h('span', { class: 'upd-eyebrow', text: 'Updated to v' + step.v }),
            h('span', { class: 'route', text: step.label + ' · ' + step.conf + '% sure' }),
          ),
          h('p', { class: 'verdict', text: v.verdict }),
          h(
            'p',
            { class: 'upd-row' },
            h(
              'span',
              null,
              'How sure ',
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

  const P = {}
  function buildPanel() {
    P.title = h('span', { class: 'p-title' })
    P.badge = h('span', { class: 'badge' })
    P.stepper = h(
      'div',
      { class: 'stepper', role: 'group', 'aria-label': 'Show the decision after each update' },
      [1, 2, 3].map((n) => {
        const b = h('button', { type: 'button', 'aria-pressed': 'false', text: 'v' + n })
        b.addEventListener('click', () => jumpTo(STEP_FOR_V[n]))
        return b
      }),
    )
    P.banner = h(
      'p',
      { class: 'banner', hidden: true },
      h('b', { text: 'Last message changed nothing. ' }),
      'The picture stays as it was.',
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
    P.tConf = tile('tile-conf', 'How sure')
    P.tRisk = tile('tile-risk', 'Risk')
    P.tEv = tile('tile-ev', 'Facts known')
    P.tGate = tile('tile-gate', 'Safety checks passed')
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
        h('span', { class: 'p-label', text: 'Where it leans' }),
        P.dirText,
        P.verdict,
      ),
      h('div', { class: 'tiles' }, P.tConf.el, P.tRisk.el, P.tEv.el, P.tGate.el),
      h(
        'div',
        { class: 'p-sec' },
        h('div', { class: 'p-sec-h' }, 'Overall score', h('span', { text: 'out of 100' })),
        P.rent.el,
        P.buy.el,
      ),
      h(
        'div',
        { class: 'p-sec' },
        h('div', { class: 'p-sec-h' }, 'Safety checks', h('span', { text: 'before buying' })),
        P.gates,
      ),
    )
  }

  const counters = new WeakMap()
  function countTo(el, to, suffix, animate) {
    const from = counters.has(el) ? counters.get(el) : to
    counters.set(el, to)
    if (!animate || from === to) {
      el.textContent = to + suffix
      return
    }
    const t0 = performance.now()
    function tick(now) {
      const p = Math.min(1, (now - t0) / 900)
      const e = 1 - Math.pow(1 - p, 3)
      el.textContent = Math.round(from + (to - from) * e) + suffix
      if (p < 1) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }
  function setDelta(el, n, base, goodWhenDown) {
    el.className = 'tile-d'
    if (n == null) {
      el.textContent = 'First look'
      return
    }
    el.textContent =
      n === 0
        ? 'No change since v' + base
        : (n > 0 ? 'Up ' : 'Down ') + Math.abs(n) + ' since v' + base
    if (n !== 0) el.classList.add(n > 0 !== goodWhenDown ? 'up' : 'down')
  }
  function flash(el) {
    if (reduceMotion) return
    el.classList.remove('flash')
    void el.offsetWidth
    el.classList.add('flash')
  }

  let shownV = 0
  const LABEL = { pass: '✓ Pass', fail: '✕ Fail', part: '◐ Partly', unk: '? Unknown' }
  function renderPanel(vn, notApplied, animate) {
    const v = V[vn]
    const changed = shownV !== vn
    P.title.textContent = 'Decision v' + vn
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
    setDelta(P.tConf.d, v.d && v.d.conf, vn - 1, false)
    setDelta(P.tRisk.d, v.d && v.d.risk, vn - 1, true)
    P.tEv.d.className = 'tile-d'
    P.tEv.d.textContent = v.evSub
    P.tGate.d.className = 'tile-d' + (v.d && v.d.ceil > 0 ? ' up' : '')
    P.tGate.d.textContent = 'Settle can: ' + v.ceiling.toLowerCase()
    P.rent.fill.style.width = v.rent + '%'
    P.buy.fill.style.width = v.buy + '%'
    P.rent.n.replaceChildren(
      String(v.rent),
      v.d && v.d.rent ? h('em', { text: signed(v.d.rent) }) : '',
    )
    P.buy.n.replaceChildren(String(v.buy), v.d && v.d.buy ? h('em', { text: signed(v.d.buy) }) : '')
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
    meta.textContent = 'v' + STEPS[i].v + ' · message ' + (i + 1)
  }
  function scrollConvo() {
    convo.scrollTop = convo.scrollHeight
  }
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
        pend.label.textContent = 'Thinking…'
        await wait(900)
        if (id !== run) return
        pend.label.textContent = 'Checking the answer…'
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
    if (reduceMotion) {
      jumpTo(STEPS.length - 1)
      return
    }
    renderUpTo(0)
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
          }, 900)
        }
      },
      { threshold: 0.2 },
    )
    io.observe(demo)
  }
})()
