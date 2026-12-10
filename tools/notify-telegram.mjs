// Reports a release on Telegram. Run by GitHub Actions (release.yml); never part of the app build.
//
//   node tools/notify-telegram.mjs
//
// Needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID; without them it prints the message and exits.
// Reads TAG, VERIFY_RESULT, RELEASE_RESULT, DEPLOY_RESULT, DEPLOYS, PRERELEASE, SITE_URL, RUN_URL,
// GITHUB_SERVER_URL and GITHUB_REPOSITORY.
/* global fetch, AbortSignal */
import { execFileSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

const TELEGRAM_LIMIT = 4096
const MAX_BULLETS = 8
const ATTEMPTS = 4
const RETRY_DELAY_MS = 10_000
const REQUEST_TIMEOUT_MS = 30_000

const env = (name, fallback = '') => process.env[name] || fallback
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const escapeHtml = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const link = (url, label) => `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>`

function bulletList(items) {
  const shown = items.slice(0, MAX_BULLETS).map((item) => `• ${escapeHtml(item)}`)
  if (items.length > MAX_BULLETS) shown.push(`• and ${items.length - MAX_BULLETS} more`)
  return shown.join('\n')
}

/** The newest version tag below this one, or undefined for the first release. */
function previousTag(tag) {
  return git('tag', '--list', 'v[0-9]*', '--merged', 'HEAD', '--sort=-v:refname')
    .split('\n')
    .find((t) => t && t !== tag)
}

function failed(result) {
  return result === 'cancelled' ? 'was cancelled' : 'failed'
}

function message() {
  const tag = env('TAG', 'v0.0.0')
  const verify = env('VERIFY_RESULT', 'success')
  const release = env('RELEASE_RESULT', 'success')
  const deploy = env('DEPLOY_RESULT', 'skipped')
  const deploys = env('DEPLOYS') === 'true'
  const prerelease = env('PRERELEASE') === 'true'
  const runUrl = env('RUN_URL')
  const siteUrl = env('SITE_URL')
  const repoUrl =
    env('GITHUB_SERVER_URL') && env('GITHUB_REPOSITORY')
      ? `${env('GITHUB_SERVER_URL')}/${env('GITHUB_REPOSITORY')}`
      : ''
  const name = `<b>Settle ${escapeHtml(tag)}</b>`

  if (verify !== 'success' || release !== 'success') {
    const stage = verify !== 'success' ? 'verification' : 'GitHub Release'
    const lines = [
      `❌ ${name} release ${failed(verify !== 'success' ? verify : release)} at ${stage}`,
      '',
      'No GitHub Release was published and nothing was deployed.',
    ]
    if (runUrl) lines.push('', link(runUrl, 'Open the workflow run'))
    return lines.join('\n')
  }

  let headline = `🏷️ ${name} released${prerelease ? ' (pre-release)' : ''}`
  let status = ''
  if (deploys && deploy === 'success') {
    headline = `🚀 ${name} is live`
  } else if (deploys) {
    status = `⚠️ Released, but the production deploy ${failed(deploy)}. Production still serves the previous version.`
  } else {
    status = 'Patch release: nothing was deployed.'
  }

  const since = previousTag(tag)
  const commits = git('log', '--no-merges', '--format=%s', since ? `${since}..HEAD` : '-1')
    .split('\n')
    .filter(Boolean)
  const lines = [headline, '']
  if (since) {
    const count = commits.length === 1 ? '1 commit' : `${commits.length} commits`
    lines.push(`${count} since ${escapeHtml(since)}:`)
  }
  lines.push(bulletList(commits))
  if (status) lines.push('', status)

  const links = []
  if (siteUrl && deploys && deploy === 'success') links.push(link(siteUrl, 'Open Settle'))
  if (repoUrl) links.push(link(`${repoUrl}/releases/tag/${tag}`, 'Release notes'))
  if (repoUrl && since) links.push(link(`${repoUrl}/compare/${since}...${tag}`, 'Changes'))
  if (runUrl && deploys && deploy !== 'success') links.push(link(runUrl, 'Workflow run'))
  if (links.length) lines.push('', links.join(' · '))
  return lines.join('\n')
}

async function send(text) {
  // Tolerate stray whitespace and a pasted "bot" prefix (it belongs in the URL, not the token).
  const token = env('TELEGRAM_BOT_TOKEN')
    .trim()
    .replace(/^bot(?=\d)/, '')
  const chatId = env('TELEGRAM_CHAT_ID').trim()
  if (!token || !chatId) {
    console.warn('TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is not set; skipping the notification.')
    console.info(text)
    return
  }
  // Describe a malformed secret without printing it; Telegram only answers 404 for these.
  if (!/^\d+:[\w-]+$/.test(token)) {
    throw new Error(
      'TELEGRAM_BOT_TOKEN is not a bot token: expected "<digits>:<letters>" as BotFather shows it ' +
        `(got ${token.length} characters, ${token.includes(':') ? 'with' : 'no'} colon).`,
    )
  }
  if (!/^(-?\d+|@\w+)$/.test(chatId)) {
    throw new Error(
      `TELEGRAM_CHAT_ID is not a chat ID: expected a number such as 123456789 (got ${chatId.length} characters).`,
    )
  }
  // Telegram rejects messages over 4096 characters. Cut on a line break so no HTML tag is split.
  let body = text
  if (body.length > TELEGRAM_LIMIT) {
    body = body.slice(0, TELEGRAM_LIMIT - 20)
    body = `${body.slice(0, body.lastIndexOf('\n'))}\n…`
  }
  const payload = JSON.stringify({
    chat_id: chatId,
    text: body,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  })
  // Telegram sometimes answers 429 or 5xx; those are worth retrying.
  for (let attempt = 1; ; attempt++) {
    let failure
    let retryable = true
    let waitMs = RETRY_DELAY_MS * attempt
    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      if (response.ok) {
        console.info('Sent to Telegram.')
        return
      }
      const reply = await response.text()
      failure = `${response.status} ${reply}`
      retryable = response.status === 429 || response.status >= 500
      const retryAfter = Number(/"retry_after":\s*(\d+)/.exec(reply)?.[1])
      if (retryAfter > 0) waitMs = retryAfter * 1000
    } catch (error) {
      // Never echo the request URL: it contains the token.
      failure = error instanceof Error ? error.name : 'request error'
    }
    if (!retryable || attempt >= ATTEMPTS) {
      throw new Error(`Telegram sendMessage failed: ${failure}`)
    }
    console.warn(`Telegram attempt ${attempt} failed (${failure}); retrying.`)
    await sleep(waitMs)
  }
}

await send(message())
