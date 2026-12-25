// Drives the real site against real Supabase Auth and PostgREST. Start them first: see README.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url)
const site = 'http://localhost:8787/'
const compose = ['compose', '-f', new URL('compose.yml', import.meta.url).pathname, 'exec', '-T', 'db']
const inDb = (args, input) => execFileSync('docker', [...compose, ...args], { input, encoding: 'utf8', maxBuffer: 1e9 })
const sql = (query) => inDb(['psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=terse', '-qAt'], query).trim()

// ---------- site + the same /auth/v1 and /rest/v1 paths Supabase serves ----------
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }
const sent = []
const server = http.createServer(async (req, res) => {
  const api = req.url.match(/^\/(auth|rest)\/v1(.*)/)
  if (api) {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    sent.push(req.url + JSON.stringify(req.headers) + body)
    const { host, connection, 'content-length': _, ...headers } = req.headers
    const reply = await fetch(`http://127.0.0.1:${api[1] === 'auth' ? 9999 : 3000}${api[2]}`, {
      method: req.method, headers, body: body.length ? body : undefined, redirect: 'manual',
    })
    const out = Object.fromEntries(reply.headers)
    delete out['content-encoding']; delete out['transfer-encoding']; delete out['content-length']
    res.writeHead(reply.status, out).end(Buffer.from(await reply.arrayBuffer()))
    return
  }
  const path = new URL(req.url, site).pathname.replace(/\/$/, '/index.html').slice(1)
  try {
    let file = await readFile(new URL(path, root))
    if (path === 'index.html') file = String(file).replace(/https:\/\/[\w-]+\.supabase\.co/g, site.slice(0, -1)).replace('"demo.js"', '"vendor/supabase.js"')
    res.writeHead(200, { 'content-type': types[path.split('.').pop()] ?? 'text/plain' }).end(file)
  } catch { res.writeHead(404).end() }
}).listen(8787)

async function mailLink(to) {
  for (let i = 0; i < 50; i++) {
    const { messages } = await (await fetch(`http://127.0.0.1:8025/api/v1/search?query=to:${to}`)).json()
    if (messages.length) {
      const { HTML } = await (await fetch(`http://127.0.0.1:8025/api/v1/message/${messages[0].ID}`)).json()
      await fetch('http://127.0.0.1:8025/api/v1/messages', { method: 'DELETE' })
      return HTML.match(/href="([^"]+)"/)[1].replaceAll('&amp;', '&')
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error('no mail for ' + to)
}

const step = (name) => console.log('✓', name)
sql('drop table if exists public.entries, public.keys; drop function if exists public.delete_me; delete from auth.users;')
sql(await readFile(new URL('supabase/schema.sql', root), 'utf8'))
sql("notify pgrst, 'reload schema'")

const browser = await chromium.launch()
const problems = []
async function open(context, url = site) {
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (e) => problems.push(String(e)))
  page.on('console', (m) => { if (/Content Security Policy/.test(m.text())) problems.push(m.text()) })
  await page.goto(url)
  return page
}
const saved = (page) => page.getByText('잠가서 저장했어요').waitFor()
const opened = (page) => page.locator('#editor:enabled').waitFor()
async function login(page, email, password) {
  await page.getByRole('button', { name: '로그인', exact: true }).first().click()
  await page.locator('#email').fill(email)
  await page.locator('#password').fill(password)
  await page.locator('#auth-submit').click()
}
async function join(context, email, password) {
  let page = await open(context)
  await page.getByRole('button', { name: '시작하기' }).click()
  await page.locator('#email').fill(email)
  await page.locator('#password').fill(password)
  await page.locator('#agree').check()
  await page.locator('#auth-submit').click()
  await page.getByText('확인 메일을 보냈습니다').waitFor()
  await page.close()
  page = await open(context, await mailLink(email))
  await page.getByText('이메일을 확인했습니다').waitFor()
  await page.locator('#email').fill(email)
  await page.locator('#password').fill(password)
  await page.locator('#auth-submit').click()
  const code = await page.locator('#recovery-dialog[open] #recovery-code').textContent()
  await page.getByRole('button', { name: '적어뒀어요' }).click()
  await opened(page)
  return { page, code }
}

const secret = '아무도몰라야하는비밀이야기'
const password = '나만아는긴비밀번호'.padEnd(12, '!')
try {
  const mine = await browser.newContext({ locale: 'ko' })
  let { page, code } = await join(mine, 'minji@example.com', password)
  step('가입하고 메일을 확인하면 복구 코드를 받는다')

  await page.locator('#editor').fill(secret)
  await saved(page)
  await page.reload()
  await opened(page)
  assert.equal(await page.locator('#editor').inputValue(), secret)
  assert.match(await page.locator('#month [aria-current]').getAttribute('aria-label'), /일기 있음/)
  step('쓴 글이 저장되고 새로고침해도 남는다')

  const looks = new Set()
  for (const label of await page.locator('#designs label').all()) {
    await label.click()
    looks.add(await page.evaluate(() => getComputedStyle(document.body).backgroundColor))
  }
  assert.equal(looks.size, await page.locator('#designs label').count(), 'every design needs its own block in theme.css')
  const picked = await page.locator('#designs :checked').inputValue()
  await page.reload()
  await opened(page)
  assert.equal(await page.locator('#designs :checked').inputValue(), picked)
  assert.equal(await page.locator('html').getAttribute('data-design'), picked)
  assert.equal(await page.locator('#editor').inputValue(), secret)
  step('디자인을 고르면 바로 바뀌고 새로고침해도 남는다')

  const days = page.locator('#month button')
  const today = new Date().getDate() - 1
  const other = today === 0 ? 1 : 0
  await days.nth(other).click()
  await opened(page)
  await page.locator('#editor').fill('저장되기 전에 날짜를 바꾼 글')
  await days.nth(today).click()
  await opened(page)
  assert.equal(await page.locator('#editor').inputValue(), secret)
  await days.nth(other).click()
  await opened(page)
  assert.equal(await page.locator('#editor').inputValue(), '저장되기 전에 날짜를 바꾼 글')
  step('저장 전에 날짜를 바꿔도 글을 잃지 않는다')

  await page.route('**/rest/v1/entries*', (r) => r.abort())
  await page.locator('#editor').fill('인터넷이 끊긴 동안 쓴 글')
  await page.getByText('저장하지 못했습니다').waitFor()
  await days.nth(today).click()
  await opened(page)
  assert.equal(await page.locator('#editor').inputValue(), '인터넷이 끊긴 동안 쓴 글')
  await page.unroute('**/rest/v1/entries*')
  await saved(page)
  await page.route('**/rest/v1/entries*', (r) => r.abort())
  await days.nth(today).click()
  await page.getByText('일기를 열지 못했습니다').waitFor()
  assert.ok(await page.locator('#editor').isDisabled())
  await page.unroute('**/rest/v1/entries*')
  step('인터넷이 끊겨도 쓴 글을 지키고, 못 연 일기를 빈 글로 덮지 않는다')

  await days.nth(other).click()
  await opened(page)
  await page.locator('#editor').fill('')
  await saved(page)
  assert.equal(sql('select count(*) from public.entries'), '1')
  await page.locator('#next').click()
  await page.locator('#prev').click()
  await page.locator('#month .written').waitFor()
  step('글을 비우면 지워지고 달을 넘길 수 있다')

  // The administrator's view: every byte in the database and every byte the server received.
  const dump = inDb(['pg_dump', '-U', 'postgres', 'postgres'])
  assert.ok(dump.includes('minji@example.com'))
  for (const place of [dump, ...sent.map((s) => decodeURIComponent(s.replace(/%(?![0-9a-f]{2})/gi, '%25')))]) {
    for (const hidden of [secret, password, code, code.replaceAll('-', '')]) assert.ok(!place.includes(hidden), 'leaked: ' + hidden)
  }
  assert.throws(() => sql(`insert into public.entries select id, '2020-01-01', '${secret.repeat(5)}' from auth.users`), /violates check/)
  step('관리자가 데이터베이스 전체를 봐도 일기, 비밀번호, 복구 코드가 없다')

  const theirs = await browser.newContext({ locale: 'ko' })
  const { page: stranger } = await join(theirs, 'other@example.com', '전혀다른사람의비밀번호')
  const victim = sql("select id from auth.users where email = 'minji@example.com'")
  const attempts = await stranger.evaluate(async (victim) => {
    const token = JSON.parse(Object.entries(sessionStorage).find(([k]) => k.startsWith('sb-'))[1]).access_token
    const call = async (path, init = {}, auth = { authorization: 'Bearer ' + token }) => {
      const r = await fetch('/rest/v1/' + path, { ...init, headers: { ...auth, 'content-type': 'application/json', prefer: 'return=representation' } })
      return { status: r.status, body: await r.json() }
    }
    const body = 'A'.repeat(80)
    return {
      read: await call('entries'),
      keys: await call('keys?user_id=eq.' + victim),
      write: await call('entries', { method: 'POST', body: JSON.stringify({ user_id: victim, day: '2020-01-01', body }) }),
      change: await call('entries?user_id=eq.' + victim, { method: 'PATCH', body: JSON.stringify({ body }) }),
      remove: await call('entries?user_id=eq.' + victim, { method: 'DELETE' }),
      anonymous: await call('entries', {}, {}),
      anonymousLeave: await call('rpc/delete_me', { method: 'POST', body: '{}' }, {}),
    }
  }, victim)
  for (const name of ['read', 'keys', 'change', 'remove']) assert.deepEqual(attempts[name].body, [], name)
  for (const name of ['write', 'anonymous', 'anonymousLeave']) assert.ok([401, 403].includes(attempts[name].status), name)
  step('다른 이용자와 비회원은 남의 일기를 읽거나 바꿀 수 없다')

  await page.close()
  page = await open(mine)
  await page.getByRole('button', { name: '시작하기' }).waitFor()
  step('탭을 닫으면 다시 잠긴다')

  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await page.locator('#email').fill('minji@example.com')
  await page.getByRole('button', { name: '비밀번호를 잊었어요' }).click()
  await page.getByText('링크를 메일로 보냈습니다').waitFor()
  const link = await mailLink('minji@example.com')
  const fresh = await browser.newContext({ locale: 'ko' }) // mail apps open another browser than Instagram's
  page = await open(fresh, link)
  await page.locator('#new-password').fill('새로만든아주긴비밀번호')
  await page.locator('#recovery').fill('0000-0000-0000-0000-0000-0000-0000-0000')
  await page.locator('#reset-form button').click()
  await page.getByText('복구 코드가 맞지 않습니다').waitFor()
  await page.locator('#recovery').fill(code.toLowerCase())
  await page.locator('#reset-form button').click()
  await opened(page)
  assert.equal(await page.locator('#editor').inputValue(), secret)
  step('메일 링크만으로는 못 열고, 복구 코드가 있어야 일기가 다시 열린다')

  await page.getByRole('button', { name: '복구 코드 새로 받기' }).click()
  await page.getByRole('button', { name: '새로 만들기' }).click()
  assert.notEqual(await page.locator('#recovery-dialog[open] #recovery-code').textContent(), code)
  await page.getByRole('button', { name: '적어뒀어요' }).click()
  await page.getByRole('button', { name: '로그아웃' }).click()
  await page.getByRole('button', { name: '시작하기' }).waitFor()
  await login(page, 'minji@example.com', password)
  await page.getByText('이메일이나 비밀번호가 맞지 않습니다').waitFor()
  await page.locator('#password').fill('새로만든아주긴비밀번호')
  await page.locator('#auth-submit').click()
  await opened(page)
  step('로그아웃하고 새 비밀번호로 들어간다')

  await page.close()
  page = await open(fresh, link)
  await page.getByText('링크가 만료됐거나').waitFor()
  await page.locator('#email').fill('minji@example.com')
  await page.locator('#password').fill('새로만든아주긴비밀번호')
  await page.locator('#auth-submit').click()
  await opened(page)
  await page.getByRole('button', { name: '탈퇴하기' }).click()
  await page.getByRole('button', { name: '취소' }).click()
  assert.equal(sql('select count(*) from public.entries'), '1')
  await page.getByRole('button', { name: '탈퇴하기' }).click()
  await page.getByRole('button', { name: '모두 지우기' }).click()
  await page.getByRole('button', { name: '시작하기' }).waitFor()
  assert.equal(sql('select count(*) from public.entries'), '0')
  assert.equal(sql('select string_agg(email, \',\') from auth.users'), 'other@example.com')
  step('탈퇴하면 본인 계정과 일기만 지워진다')

  assert.deepEqual(problems, [])
} catch (error) {
  console.error(problems)
  for (const context of browser.contexts()) for (const p of context.pages()) console.error(p.url(), '|', await p.locator('#notice').textContent().catch(() => ''), '|', await p.locator('#save-status').textContent().catch(() => ''))
  throw error
} finally {
  await browser.close()
  server.close()
}
