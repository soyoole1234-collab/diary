import * as c from './crypto.js'

const $ = (id) => document.getElementById(id)
const setting = (name) => document.querySelector(`meta[name="${name}"]`).content
const here = location.origin + location.pathname
// Read before createClient, which clears the link's hash.
const link = new URLSearchParams(location.hash.slice(1))

const db = supabase.createClient(setting('supabase-url'), setting('supabase-key'), {
  auth: {
    storage: sessionStorage, // closing the tab locks the diary
    flowType: 'implicit', // mail links open outside Instagram's in-app browser, where PKCE would fail
  },
})

let dataKey

// ---------- 공통 ----------

const must = ({ data, error }) => {
  if (error) throw error
  return data
}

const messages = {
  invalid_credentials: '이메일이나 비밀번호가 맞지 않습니다.',
  email_not_confirmed: '메일함에서 가입 확인 링크를 먼저 눌러주세요.',
  over_email_send_rate_limit: '메일을 너무 자주 보냈습니다. 잠시 뒤 다시 시도하세요.',
  over_request_rate_limit: '시도가 너무 많았습니다. 잠시 뒤 다시 시도하세요.',
}
const notify = (text) => { $('notice').textContent = text }

function show(id) {
  for (const main of document.querySelectorAll('main')) main.hidden = main.id !== id
  $('designs').hidden = id !== 'landing' && id !== 'diary'
  notify('')
}

// Runs a button or form action once at a time and turns failures into a message.
async function run(control, action) {
  control.disabled = true
  notify('')
  try {
    await action()
  } catch (error) {
    console.error(error)
    notify(error.friendly ?? messages[error.code] ?? '문제가 생겼습니다. 인터넷 연결을 확인하고 다시 시도하세요.')
  } finally {
    control.disabled = false
  }
}
const friendly = (text) => Object.assign(new Error(text), { friendly: text })
const onClick = (element, action) => element.addEventListener('click', () => run(element, action))
const onSubmit = (form, action) => form.addEventListener('submit', (event) => {
  event.preventDefault()
  run(event.submitter ?? form.querySelector('button'), action)
})

function ask(text, yes) {
  $('ask-text').textContent = text
  $('ask-yes').textContent = yes
  $('ask').returnValue = ''
  $('ask').showModal()
  return new Promise((done) => $('ask').addEventListener('close', () => done($('ask').returnValue === 'yes'), { once: true }))
}

function showRecoveryCode(code) {
  $('recovery-code').textContent = code
  $('recovery-dialog').showModal()
}
onClick($('copy'), async () => {
  await navigator.clipboard.writeText($('recovery-code').textContent)
  $('copy').textContent = '복사했어요'
})

// ---------- 디자인 ----------

// shortcut: the choice stays on this device, save it with the account if people want it on every device
const { design } = $('designs').elements
design.value = document.documentElement.dataset.design
$('designs').addEventListener('change', () => {
  localStorage.design = document.documentElement.dataset.design = design.value
})

// ---------- 로그인과 가입 ----------

let mode
function showAuth(next) {
  mode = next
  const signup = mode === 'signup'
  show('auth')
  $('auth-title').textContent = signup ? '다이어리 시작하기' : '로그인'
  $('auth-submit').textContent = signup ? '가입하기' : '로그인'
  $('auth-switch').textContent = signup ? '이미 가입했어요' : '처음이에요'
  $('password').autocomplete = signup ? 'new-password' : 'current-password'
  $('password').minLength = signup ? 10 : 0 // the server never sees the password, so only this page can check it
  $('agree').required = signup
  for (const el of document.querySelectorAll('.signup-only')) el.hidden = !signup
  for (const el of document.querySelectorAll('.login-only')) el.hidden = signup
  $('email').focus()
}
for (const button of document.querySelectorAll('[data-auth]')) button.addEventListener('click', () => showAuth(button.dataset.auth))
$('auth-switch').addEventListener('click', () => showAuth(mode === 'signup' ? 'login' : 'signup'))

async function unlock(raw) {
  sessionStorage.diaryKey = c.toBase64(raw)
  dataKey = await c.importKey(raw)
  history.replaceState(null, '', here)
  await openDiary()
}

async function enter(passwordKey) {
  const row = must(await db.from('keys').select().maybeSingle())
  if (row) {
    const raw = await c.decrypt(passwordKey, row.by_password).catch(() => {
      throw friendly('이 비밀번호로는 일기를 열 수 없습니다. "비밀번호를 잊었어요"를 눌러 복구 코드로 다시 여세요.')
    })
    return unlock(raw)
  }
  const raw = c.randomBytes(32)
  const code = c.newRecoveryCode()
  must(await db.from('keys').insert({
    by_password: await c.encrypt(passwordKey, raw),
    by_recovery: await c.encrypt(await c.fromRecoveryCode(code), raw),
  }))
  showRecoveryCode(code) // first, so a later network error cannot hide it
  await unlock(raw)
}

onSubmit($('auth-form'), async () => {
  const email = $('email').value.trim()
  const { login, key } = await c.fromPassword(email, $('password').value)
  if (mode === 'signup') {
    const { session } = must(await db.auth.signUp({ email, password: login, options: { emailRedirectTo: here } }))
    if (!session) {
      showAuth('login')
      return notify('확인 메일을 보냈습니다. 메일의 링크를 누른 뒤 로그인하세요. 이미 가입한 주소라면 바로 로그인하면 됩니다.')
    }
  } else {
    must(await db.auth.signInWithPassword({ email, password: login }))
  }
  $('password').value = ''
  await enter(key)
})

onClick($('forgot'), async () => {
  if (!$('email').reportValidity()) return
  must(await db.auth.resetPasswordForEmail($('email').value.trim(), { redirectTo: here }))
  notify('비밀번호를 바꾸는 링크를 메일로 보냈습니다. 복구 코드를 준비하세요.')
})

onSubmit($('reset-form'), async () => {
  const { user } = must(await db.auth.getUser())
  const { login, key } = await c.fromPassword(user.email, $('new-password').value)
  const row = must(await db.from('keys').select().maybeSingle())
  if (row) {
    const raw = await c.decrypt(await c.fromRecoveryCode($('recovery').value), row.by_recovery).catch(() => {
      throw friendly('복구 코드가 맞지 않습니다. 32자리를 다시 확인하세요.')
    })
    must(await db.from('keys').update({ by_password: await c.encrypt(key, raw) }).eq('user_id', user.id))
  }
  const { error } = await db.auth.updateUser({ password: login })
  if (error && error.code !== 'same_password') throw error
  await enter(key)
})

for (const button of document.querySelectorAll('[data-leave]')) onClick(button, async () => {
  if (!(await ask('계정과 모든 일기를 지웁니다. 되돌릴 수 없습니다. 같은 이메일로 새로 가입할 수는 있습니다.', '모두 지우기'))) return
  must(await db.rpc('delete_me'))
  leave()
})

function leave() {
  dirty = false
  sessionStorage.clear()
  location.replace(here)
}

// ---------- 달력 ----------

const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const longDate = new Intl.DateTimeFormat('ko', { month: 'long', day: 'numeric', weekday: 'long' })
const now = new Date()
const today = iso(now.getFullYear(), now.getMonth(), now.getDate())

function drawMonth(box, y, m, written, selected) {
  const color = (weekday) => ({ 0: ' sun', 6: ' sat' })[weekday] ?? ''
  const cells = [...'일월화수목금토'].map((name, i) => Object.assign(document.createElement('span'), { textContent: name, className: 'weekday' + color(i) }))
  for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
    const cell = document.createElement('button')
    const date = iso(y, m, d)
    const weekday = new Date(y, m, d).getDay()
    cell.type = 'button'
    cell.dataset.day = date
    cell.className = (d === 1 ? 'starts-' + weekday : '') + color(weekday)
    cell.append(Object.assign(document.createElement('span'), { textContent: d }))
    cell.classList.toggle('written', written.has(date))
    cell.ariaLabel = longDate.format(new Date(y, m, d)) + (written.has(date) ? ', 일기 있음' : '')
    if (date === today) cell.ariaCurrent = 'date'
    cell.ariaPressed = String(date === selected)
    cells.push(cell)
  }
  box.replaceChildren(...cells)
}
const monthTitle = (y, m) => `${y}년 ${m + 1}월`

let year = now.getFullYear(), month = now.getMonth(), day = today
let written = new Set()

function draw() {
  $('month-title').textContent = monthTitle(year, month)
  drawMonth($('month'), year, month, written, day)
}

async function openMonth() {
  const y = year, m = month
  draw()
  const rows = must(await db.from('entries').select('day').gte('day', iso(y, m, 1)).lte('day', iso(y, m, new Date(y, m + 1, 0).getDate())))
  if (y !== year || m !== month) return
  written = new Set(rows.map((row) => row.day))
  draw()
}

function turn(step) {
  const first = new Date(year, month + step, 1)
  year = first.getFullYear()
  month = first.getMonth()
  written = new Set()
  return openMonth()
}
$('prev').addEventListener('click', () => run($('prev'), () => turn(-1)))
$('next').addEventListener('click', () => run($('next'), () => turn(1)))
$('month').addEventListener('click', (event) => {
  const cell = event.target.closest('[data-day]')
  if (cell) openDay(cell.dataset.day)
})

// ---------- 쓰기 ----------

const editor = $('editor')
const status = (text) => { $('save-status').textContent = text }
let dirty = false // true until the text on screen is stored
let timer
let queue = Promise.resolve()

// shortcut: two devices editing the same day keep only the last save, add a version check if users report lost text
function save() {
  return queue = queue.then(async () => {
    clearTimeout(timer)
    if (!dirty) return true
    const text = editor.value
    status('저장하는 중')
    try {
      if (text.trim()) must(await db.from('entries').upsert({ day, body: await c.encryptText(dataKey, text) }))
      else must(await db.from('entries').delete().eq('day', day))
    } catch (error) {
      console.error(error)
      status('저장하지 못했습니다. 이 창을 닫지 마세요. 곧 다시 저장합니다.')
      timer = setTimeout(save, 5000)
      return false
    }
    dirty = editor.value !== text
    if (!dirty) status('잠가서 저장했어요')
    if (written.has(day) !== Boolean(text.trim())) {
      text.trim() ? written.add(day) : written.delete(day)
      draw()
    }
    return true
  })
}

async function openDay(next) {
  const wasLocked = editor.disabled
  editor.disabled = true // no typing while the previous day is being stored
  if (!(await save())) {
    editor.disabled = wasLocked
    return
  }
  day = next
  editor.value = ''
  status('여는 중')
  $('day-title').textContent = longDate.format(new Date(day + 'T00:00'))
  draw()
  try {
    const row = must(await db.from('entries').select('body').eq('day', next).maybeSingle())
    const text = row ? await c.decryptText(dataKey, row.body) : ''
    if (day !== next) return
    editor.value = text
    editor.disabled = false // stays locked on failure, so a blank page never overwrites a stored one
    status('')
  } catch (error) {
    console.error(error)
    if (day === next) status('일기를 열지 못했습니다. 인터넷 연결을 확인하고 날짜를 다시 누르세요.')
  }
}

async function openDiary() {
  show('diary')
  await Promise.all([openMonth(), openDay(day)])
}

editor.addEventListener('input', () => {
  dirty = true
  status('쓰는 중')
  clearTimeout(timer)
  timer = setTimeout(save, 800)
})
document.addEventListener('visibilitychange', () => { if (document.hidden && dirty) save() })
addEventListener('beforeunload', (event) => { if (dirty) event.preventDefault() })

onClick($('logout'), async () => {
  if (!(await save()) && !(await ask('아직 저장하지 못한 글이 있습니다. 로그아웃하면 사라집니다.', '로그아웃'))) return
  await db.auth.signOut({ scope: 'local' })
  leave()
})

onClick($('new-recovery'), async () => {
  if (!(await ask('새 복구 코드를 만들면 예전 코드는 쓸 수 없습니다.', '새로 만들기'))) return
  const code = c.newRecoveryCode()
  const { user } = must(await db.auth.getUser())
  const raw = c.fromBase64(sessionStorage.diaryKey)
  must(await db.from('keys').update({ by_recovery: await c.encrypt(await c.fromRecoveryCode(code), raw) }).eq('user_id', user.id))
  showRecoveryCode(code)
})

// ---------- 시작 ----------

const { data: { session } } = await db.auth.getSession()
if (session && link.get('type') === 'recovery') {
  show('reset')
} else if (session && sessionStorage.diaryKey) {
  run($('logout'), async () => unlock(c.fromBase64(sessionStorage.diaryKey)))
} else {
  // A confirmation link signs in without the password, and only the password can open the diary.
  if (session) await db.auth.signOut({ scope: 'local' })
  if (link.has('error')) {
    showAuth('login')
    notify('링크가 만료됐거나 이미 쓴 링크입니다. 로그인하거나 메일을 다시 받으세요.')
  } else if (link.get('type') === 'signup') {
    showAuth('login')
    notify('이메일을 확인했습니다. 가입할 때 만든 비밀번호로 로그인하세요.')
  } else {
    show('landing')
    $('preview-title').textContent = monthTitle(year, month)
    drawMonth($('preview'), year, month, new Set([2, 3, 6, 9, 10, 14, 17, 21, 22].map((d) => iso(year, month, d))), today)
  }
}
